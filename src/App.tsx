import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { ControlDock, type AppViewMode } from './components/ControlDock';
import { LandmarkDistancePanel } from './components/LandmarkDistancePanel';
import { LeafletMapView } from './components/LeafletMapView';
import {
  GOOGLE_EARTH_SOURCE,
  KONAWE_BOUNDARY_POLYGONS,
  type GeoPoi,
} from './data/konaweGeoData';
import {
  KONAWE_LANDMARKS,
  landmarkToGeoPoi,
  type KonaweBuildingLandmark,
} from './data/konaweLandmarks';
import { type RoadFeature } from './data/konaweRoads';
import type { LeafletBasemapId } from './three/leafletTileBridge';
import {
  KonaweViewport,
  type CameraFlyRequest,
  type CameraTelemetry,
  type HoverTelemetry,
  type LayerVisibility,
  type MeasurePoint,
  type SharedCameraView,
} from './three/KonaweViewport';
import {
  buildGoogleNetworkRoadFeatures,
  clearLatchedError,
  computeLandmarkSpanningEdges,
  fetchGoogleFullMatrix,
  fetchGoogleLandmarkAsphaltNetwork,
  fetchGoogleMatrixFromOrigin,
  fetchGoogleRouteBetweenLandmarks,
  getCachedMetricsForOrigin,
  getCachedRoutePath,
  getLatchedError,
  isRouteMatrixUnsupported,
  landmarkCoordsKey,
  originRowRequestKey,
  type GoogleRoutePathResult,
  type GoogleTravelMode,
  type LandmarkPairMetric,
} from './utils/googleMapsRoutes';
import { buildCartoonCarFleet, compileCartoonRoads } from './utils/roadTraffic';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();
const LANDMARK_POSITIONS_KEY = 'konawe_landmark_positions_v1';
const EMPTY_LOCKED_LABELS: string[] = [];

type LandmarkPositionMap = Record<string, { lat: number; lon: number }>;

function loadSavedLandmarkPositions(): LandmarkPositionMap {
  try {
    const raw = localStorage.getItem(LANDMARK_POSITIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as LandmarkPositionMap) : {};
  } catch {
    return {};
  }
}

const CARDINAL_DIRS = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'] as const;

function getCardinalLabel(headingDeg: number): string {
  const norm = ((headingDeg % 360) + 360) % 360;
  return CARDINAL_DIRS[Math.round(norm / 45) % 8];
}

interface GoogleRoutesControllerProps {
  landmarks: KonaweBuildingLandmark[];
  originLabel: string | null;
  destinationLabel: string | null;
  travelMode: GoogleTravelMode;
  shouldFetchMatrix: boolean;
  retryNonce: number;
  fullMatrixTriggerRef: React.MutableRefObject<(() => void) | null>;
  computeAllOriginTriggerRef: React.MutableRefObject<(() => void) | null>;
  onMatrixMetrics: (metrics: Record<string, LandmarkPairMetric>) => void;
  onMatrixLoading: (loading: boolean) => void;
  onMatrixError: (msg: string | null) => void;
  onOriginComputeProgress: (progress: { done: number; total: number } | null) => void;
  onFallbackModeChange: (active: boolean) => void;
  onRoutePath: (route: GoogleRoutePathResult | null) => void;
  onRouteLoading: (loading: boolean) => void;
  onFullMatrixLoading: (loading: boolean) => void;
  onFullMatrixProgress: (progress: { done: number; total: number } | null) => void;
  onFullMatrixComplete: () => void;
  onAsphaltRoadsUpdate: (roads: RoadFeature[]) => void;
  onAsphaltProgress: (progress: { done: number; total: number } | null) => void;
}

function GoogleRoutesController({
  landmarks,
  originLabel,
  destinationLabel,
  travelMode,
  shouldFetchMatrix,
  retryNonce,
  fullMatrixTriggerRef,
  computeAllOriginTriggerRef,
  onMatrixMetrics,
  onMatrixLoading,
  onMatrixError,
  onOriginComputeProgress,
  onFallbackModeChange,
  onRoutePath,
  onRouteLoading,
  onFullMatrixLoading,
  onFullMatrixProgress,
  onFullMatrixComplete,
  onAsphaltRoadsUpdate,
  onAsphaltProgress,
}: GoogleRoutesControllerProps) {
  const routesLib = useMapsLibrary('routes');
  const coreLib = useMapsLibrary('core');

  const landmarksRef = useRef(landmarks);
  landmarksRef.current = landmarks;

  const callbacksRef = useRef({
    onMatrixMetrics,
    onMatrixLoading,
    onMatrixError,
    onOriginComputeProgress,
    onFallbackModeChange,
    onRoutePath,
    onRouteLoading,
    onFullMatrixLoading,
    onFullMatrixProgress,
    onFullMatrixComplete,
    onAsphaltRoadsUpdate,
    onAsphaltProgress,
  });
  callbacksRef.current = {
    onMatrixMetrics,
    onMatrixLoading,
    onMatrixError,
    onOriginComputeProgress,
    onFallbackModeChange,
    onRoutePath,
    onRouteLoading,
    onFullMatrixLoading,
    onFullMatrixProgress,
    onFullMatrixComplete,
    onAsphaltRoadsUpdate,
    onAsphaltProgress,
  };

  const originLandmark = useMemo(
    () => landmarks.find((l) => l.label === originLabel) ?? null,
    [landmarks, originLabel]
  );
  const destLandmark = useMemo(
    () => landmarks.find((l) => l.label === destinationLabel) ?? null,
    [landmarks, destinationLabel]
  );

  const originKey = originLandmark
    ? `${originLandmark.label}@${landmarkCoordsKey(originLandmark.lat, originLandmark.lon)}`
    : '';
  const destKey = destLandmark
    ? `${destLandmark.label}@${landmarkCoordsKey(destLandmark.lat, destLandmark.lon)}`
    : '';
  const landmarksSignature = useMemo(
    () => landmarks.map((l) => `${l.label}@${landmarkCoordsKey(l.lat, l.lon)}`).join('|'),
    [landmarks]
  );

  const originKeyRef = useRef(originKey);
  originKeyRef.current = originKey;
  const travelModeRef = useRef(travelMode);
  travelModeRef.current = travelMode;

  // Build connected Minimum Spanning Tree of Google Maps DRIVING routes across all 34 landmarks
  useEffect(() => {
    const allLandmarks = landmarksRef.current;
    const mstEdges = computeLandmarkSpanningEdges(allLandmarks);
    callbacksRef.current.onAsphaltRoadsUpdate(buildGoogleNetworkRoadFeatures(allLandmarks, mstEdges));

    if (!routesLib || !coreLib || mstEdges.length === 0) {
      callbacksRef.current.onAsphaltProgress(null);
      return;
    }

    const ac = new AbortController();

    fetchGoogleLandmarkAsphaltNetwork(routesLib, allLandmarks, coreLib.UnitSystem.METRIC, {
      signal: ac.signal,
      onProgress: (done, total, roads) => {
        if (ac.signal.aborted) return;
        callbacksRef.current.onAsphaltRoadsUpdate(roads);
        callbacksRef.current.onAsphaltProgress(done < total ? { done, total } : null);
        const orig =
          allLandmarks.find(
            (l) => `${l.label}@${landmarkCoordsKey(l.lat, l.lon)}` === originKeyRef.current
          ) ?? null;
        if (orig) {
          callbacksRef.current.onMatrixMetrics(
            getCachedMetricsForOrigin(orig, allLandmarks, travelModeRef.current)
          );
        }
        callbacksRef.current.onFullMatrixComplete();
      },
    })
      .then((roads) => {
        if (ac.signal.aborted) return;
        callbacksRef.current.onAsphaltRoadsUpdate(roads);
        callbacksRef.current.onAsphaltProgress(null);
      })
      .catch((err) => {
        if (ac.signal.aborted) return;
        callbacksRef.current.onAsphaltProgress(null);
        callbacksRef.current.onMatrixError(
          err instanceof Error ? err.message : 'Gagal membangun jalan aspal dari rute Google Maps.'
        );
      });

    return () => {
      ac.abort();
    };
  }, [routesLib, coreLib, landmarksSignature, retryNonce]);

  // Sync cached matrix row + fetch uncached pairs for the active origin landmark
  useEffect(() => {
    const allLandmarks = landmarksRef.current;
    const orig = allLandmarks.find((l) => `${l.label}@${landmarkCoordsKey(l.lat, l.lon)}` === originKey) ?? null;

    if (!orig) {
      callbacksRef.current.onMatrixMetrics({});
      callbacksRef.current.onMatrixLoading(false);
      callbacksRef.current.onMatrixError(null);
      return;
    }

    const cached = getCachedMetricsForOrigin(orig, allLandmarks, travelMode);
    callbacksRef.current.onMatrixMetrics(cached);

    if (!shouldFetchMatrix || !routesLib || !coreLib) {
      callbacksRef.current.onMatrixLoading(false);
      return;
    }

    const reqKey = originRowRequestKey(orig, allLandmarks, travelMode);
    const latched = getLatchedError(reqKey);
    if (latched) {
      callbacksRef.current.onMatrixLoading(false);
      callbacksRef.current.onMatrixError(latched);
      return;
    }

    let cancelled = false;
    callbacksRef.current.onMatrixError(null);
    callbacksRef.current.onMatrixLoading(true);
    callbacksRef.current.onOriginComputeProgress(null);

    fetchGoogleMatrixFromOrigin(routesLib, orig, allLandmarks, travelMode, coreLib.UnitSystem.METRIC, {
      maxFallbackAutoCount: 5,
      onFallbackProgress: (done, total) => {
        if (!cancelled) {
          callbacksRef.current.onFallbackModeChange(isRouteMatrixUnsupported());
          callbacksRef.current.onOriginComputeProgress({ done, total });
        }
      },
    })
      .then(() => {
        if (cancelled) return;
        callbacksRef.current.onFallbackModeChange(isRouteMatrixUnsupported());
        callbacksRef.current.onMatrixMetrics(getCachedMetricsForOrigin(orig, allLandmarks, travelMode));
        callbacksRef.current.onMatrixError(null);
        callbacksRef.current.onFullMatrixComplete();
      })
      .catch((err) => {
        if (cancelled) return;
        callbacksRef.current.onFallbackModeChange(isRouteMatrixUnsupported());
        callbacksRef.current.onMatrixError(
          err instanceof Error ? err.message : 'Gagal mengambil data jarak Google Maps.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          callbacksRef.current.onMatrixLoading(false);
          callbacksRef.current.onOriginComputeProgress(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, coreLib, shouldFetchMatrix, originKey, landmarksSignature, travelMode, retryNonce]);

  // Fetch detailed Google Maps road route between active Origin -> Destination landmarks
  useEffect(() => {
    const allLandmarks = landmarksRef.current;
    const orig = allLandmarks.find((l) => `${l.label}@${landmarkCoordsKey(l.lat, l.lon)}` === originKey) ?? null;
    const dest = allLandmarks.find((l) => `${l.label}@${landmarkCoordsKey(l.lat, l.lon)}` === destKey) ?? null;

    if (!orig || !dest || orig.label === dest.label) {
      callbacksRef.current.onRoutePath(null);
      callbacksRef.current.onRouteLoading(false);
      return;
    }

    const cachedRoute = getCachedRoutePath(orig, dest, travelMode);
    if (cachedRoute) {
      callbacksRef.current.onRoutePath(cachedRoute);
      callbacksRef.current.onRouteLoading(false);
      return;
    }

    if (!routesLib || !coreLib) {
      callbacksRef.current.onRoutePath(null);
      callbacksRef.current.onRouteLoading(false);
      return;
    }

    let cancelled = false;
    callbacksRef.current.onRoutePath(null);
    callbacksRef.current.onRouteLoading(true);

    fetchGoogleRouteBetweenLandmarks(routesLib, orig, dest, travelMode, coreLib.UnitSystem.METRIC)
      .then((routeRes) => {
        if (cancelled) return;
        callbacksRef.current.onRoutePath(routeRes);
        callbacksRef.current.onMatrixMetrics(getCachedMetricsForOrigin(orig, allLandmarks, travelMode));
        callbacksRef.current.onFullMatrixComplete();
      })
      .catch((err) => {
        if (cancelled) return;
        callbacksRef.current.onMatrixError(
          err instanceof Error ? err.message : 'Gagal mengambil jalur rute Google Maps.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          callbacksRef.current.onRouteLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, coreLib, originKey, destKey, travelMode, retryNonce]);

  // Expose imperative full N x N matrix trigger for the Matrix tab button
  useEffect(() => {
    fullMatrixTriggerRef.current = () => {
      if (!routesLib || !coreLib) return;
      const allLandmarks = landmarksRef.current;
      callbacksRef.current.onFullMatrixLoading(true);
      callbacksRef.current.onMatrixError(null);
      callbacksRef.current.onFullMatrixProgress({ done: 0, total: allLandmarks.length });

      fetchGoogleFullMatrix(routesLib, allLandmarks, travelMode, coreLib.UnitSystem.METRIC, (done, total) => {
        callbacksRef.current.onFullMatrixProgress({ done, total });
      })
        .then(() => {
          const orig =
            allLandmarks.find((l) => `${l.label}@${landmarkCoordsKey(l.lat, l.lon)}` === originKey) ?? null;
          if (orig) {
            callbacksRef.current.onMatrixMetrics(getCachedMetricsForOrigin(orig, allLandmarks, travelMode));
          }
          callbacksRef.current.onFullMatrixComplete();
        })
        .catch((err) => {
          callbacksRef.current.onFallbackModeChange(isRouteMatrixUnsupported());
          callbacksRef.current.onMatrixError(
            err instanceof Error ? err.message : 'Gagal menghitung matriks penuh Google Maps.'
          );
        })
        .finally(() => {
          callbacksRef.current.onFullMatrixLoading(false);
        });
    };

    computeAllOriginTriggerRef.current = () => {
      if (!routesLib || !coreLib) return;
      const allLandmarks = landmarksRef.current;
      const orig =
        allLandmarks.find((l) => `${l.label}@${landmarkCoordsKey(l.lat, l.lon)}` === originKey) ?? null;
      if (!orig) return;

      callbacksRef.current.onMatrixError(null);
      callbacksRef.current.onMatrixLoading(true);
      callbacksRef.current.onOriginComputeProgress(null);

      fetchGoogleMatrixFromOrigin(routesLib, orig, allLandmarks, travelMode, coreLib.UnitSystem.METRIC, {
        computeAllForOrigin: true,
        onFallbackProgress: (done, total) => {
          callbacksRef.current.onOriginComputeProgress({ done, total });
          callbacksRef.current.onMatrixMetrics(getCachedMetricsForOrigin(orig, allLandmarks, travelMode));
        },
      })
        .then(() => {
          callbacksRef.current.onFallbackModeChange(isRouteMatrixUnsupported());
          callbacksRef.current.onMatrixMetrics(getCachedMetricsForOrigin(orig, allLandmarks, travelMode));
          callbacksRef.current.onFullMatrixComplete();
        })
        .catch((err) => {
          callbacksRef.current.onFallbackModeChange(isRouteMatrixUnsupported());
          callbacksRef.current.onMatrixError(
            err instanceof Error ? err.message : 'Gagal menghitung jarak sisa landmark.'
          );
        })
        .finally(() => {
          callbacksRef.current.onMatrixLoading(false);
          callbacksRef.current.onOriginComputeProgress(null);
        });
    };

    return () => {
      fullMatrixTriggerRef.current = null;
      computeAllOriginTriggerRef.current = null;
    };
  }, [routesLib, coreLib, travelMode, originKey, fullMatrixTriggerRef, computeAllOriginTriggerRef]);

  return null;
}

export default function App() {
  const [viewMode, setViewMode] = useState<AppViewMode>('3d');
  const [basemapId, setBasemapId] = useState<LeafletBasemapId>('osm');
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const [layers, setLayers] = useState<LayerVisibility>({
    pois: true,
    landmarks: true,
    labels: true,
  });

  // Draggable landmark positions (persisted locally)
  const [landmarkPositions, setLandmarkPositions] = useState<LandmarkPositionMap>(loadSavedLandmarkPositions);

  const landmarks = useMemo(
    () =>
      KONAWE_LANDMARKS.map((lm) => {
        const override = landmarkPositions[lm.label];
        return override ? { ...lm, lat: override.lat, lon: override.lon } : lm;
      }),
    [landmarkPositions]
  );

  // Connected Google Maps asphalt roads across all landmarks (seeded from 29-day cache if present)
  const [googleNetworkRoads, setGoogleNetworkRoads] = useState<RoadFeature[]>(() =>
    buildGoogleNetworkRoadFeatures(landmarks, computeLandmarkSpanningEdges(landmarks))
  );
  const [asphaltProgress, setAsphaltProgress] = useState<{ done: number; total: number } | null>(null);
  const [showAsphaltRoads, setShowAsphaltRoads] = useState(true);

  const roadTrafficSummary = useMemo(() => {
    const compiled = compileCartoonRoads(googleNetworkRoads);
    const fleet = buildCartoonCarFleet(compiled);
    return {
      roadCount: compiled.length,
      carCount: fleet.length,
    };
  }, [googleNetworkRoads]);

  // Shared camera state persisted seamlessly across 3D <-> 2D mode switches
  const sharedViewRef = useRef<SharedCameraView>({
    lat: GOOGLE_EARTH_SOURCE.centerLat,
    lon: GOOGLE_EARTH_SOURCE.centerLon,
    distanceKm: Number((GOOGLE_EARTH_SOURCE.cameraDistanceM / 1000).toFixed(1)),
    headingDeg: GOOGLE_EARTH_SOURCE.headingDeg,
    pitchDeg: 34,
    fovDeg: GOOGLE_EARTH_SOURCE.fovDeg,
  });

  const [flyRequest, setFlyRequest] = useState<CameraFlyRequest | null>(null);
  const handleNoopHoverTelemetry = useCallback((_data: HoverTelemetry | null) => {}, []);
  const [selectedPoi, setSelectedPoi] = useState<GeoPoi | null>(null);
  const [cameraHud, setCameraHud] = useState<CameraTelemetry>({
    headingDeg: Math.round(GOOGLE_EARTH_SOURCE.headingDeg),
    distanceKm: Number((GOOGLE_EARTH_SOURCE.cameraDistanceM / 1000).toFixed(1)),
    pitchDeg: 34,
    kmPerPx: 0.047,
    scaleRatio: 180000,
    centerLat: GOOGLE_EARTH_SOURCE.centerLat,
    centerLon: GOOGLE_EARTH_SOURCE.centerLon,
    leafletZoom: 10,
  });

  const [measureMode, setMeasureMode] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<MeasurePoint[]>([]);

  // Google Maps real landmark-to-landmark distance & travel time state
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [showDistancePanel, setShowDistancePanel] = useState(false);
  const [googleOriginLabel, setGoogleOriginLabel] = useState<string | null>(
    KONAWE_LANDMARKS[0]?.label ?? null
  );
  const [googleDestinationLabel, setGoogleDestinationLabel] = useState<string | null>(null);
  const [googleTravelMode, setGoogleTravelMode] = useState<GoogleTravelMode>('DRIVING');
  const [googleMetricsFromOrigin, setGoogleMetricsFromOrigin] = useState<Record<string, LandmarkPairMetric>>({});
  const [activeGoogleRoutePath, setActiveGoogleRoutePath] = useState<GoogleRoutePathResult | null>(null);
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [loadingRoutePath, setLoadingRoutePath] = useState(false);
  const [matrixError, setMatrixError] = useState<string | null>(null);
  const [matrixRetryNonce, setMatrixRetryNonce] = useState(0);
  const [fullMatrixLoading, setFullMatrixLoading] = useState(false);
  const [fullMatrixProgress, setFullMatrixProgress] = useState<{ done: number; total: number } | null>(null);
  const [fullMatrixVersion, setFullMatrixVersion] = useState(0);
  const [routeMatrixFallbackActive, setRouteMatrixFallbackActive] = useState(isRouteMatrixUnsupported);
  const [originComputeProgress, setOriginComputeProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const fullMatrixTriggerRef = useRef<(() => void) | null>(null);
  const computeAllOriginTriggerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Keep extra user-inspected DRIVING routes included in the asphalt network
  useEffect(() => {
    const mstEdges = computeLandmarkSpanningEdges(landmarks);
    setGoogleNetworkRoads(buildGoogleNetworkRoadFeatures(landmarks, mstEdges));
  }, [landmarks, activeGoogleRoutePath, fullMatrixVersion]);

  useEffect(() => {
    try {
      localStorage.setItem(LANDMARK_POSITIONS_KEY, JSON.stringify(landmarkPositions));
    } catch {
      // Ignore storage quota errors
    }
  }, [landmarkPositions]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleToggleLayer = useCallback((key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleFlyTo = useCallback((req: Omit<CameraFlyRequest, 'id'>) => {
    sharedViewRef.current = { ...req };
    setFlyRequest({ ...req, id: Date.now() + Math.random() });
  }, []);

  const handleAddMeasurePoint = useCallback((pt: Omit<MeasurePoint, 'id'>) => {
    setMeasurePoints((prev) => [...prev, { ...pt, id: `${Date.now()}-${prev.length}` }]);
  }, []);

  const handleSelectPoi = useCallback((poi: GeoPoi | null) => {
    setSelectedPoi(poi);
    if (poi && poi.kind.startsWith('building-')) {
      setGoogleOriginLabel(poi.label);
      setGoogleDestinationLabel((prev) => (prev === poi.label ? null : prev));
    }
  }, []);

  const handleChangeGoogleOrigin = useCallback((label: string) => {
    setGoogleOriginLabel(label);
    setGoogleDestinationLabel((prev) => (prev === label ? null : prev));
    const lm = landmarks.find((l) => l.label === label);
    if (lm) {
      setSelectedPoi(landmarkToGeoPoi(lm));
    }
  }, [landmarks]);

  const handleRetryGoogleMatrix = useCallback(() => {
    const orig = landmarks.find((l) => l.label === googleOriginLabel);
    if (orig) {
      clearLatchedError(originRowRequestKey(orig, landmarks, googleTravelMode));
    }
    setMatrixError(null);
    setMatrixRetryNonce((n) => n + 1);
  }, [landmarks, googleOriginLabel, googleTravelMode]);

  const handleFocusPairOnMap = useCallback(
    (origLabel: string, destLabel: string) => {
      const a = landmarks.find((l) => l.label === origLabel);
      const b = landmarks.find((l) => l.label === destLabel);
      if (!a || !b) return;
      const midLat = (a.lat + b.lat) / 2;
      const midLon = (a.lon + b.lon) / 2;
      const dLat = Math.abs(a.lat - b.lat);
      const dLon = Math.abs(a.lon - b.lon);
      const spanKm = Math.max(8, Math.hypot(dLat * 111, dLon * 111) * 2.1);
      handleFlyTo({
        lat: midLat,
        lon: midLon,
        distanceKm: Math.min(75, Number(spanKm.toFixed(1))),
        headingDeg: sharedViewRef.current.headingDeg,
        pitchDeg: sharedViewRef.current.pitchDeg,
        fovDeg: sharedViewRef.current.fovDeg,
      });
    },
    [landmarks, handleFlyTo]
  );

  const handleToggleDistancePanel = useCallback(() => {
    setShowDistancePanel((prev) => {
      const next = !prev;
      if (next) {
        setGoogleOriginLabel((curr) => {
          if (curr) return curr;
          if (selectedPoi?.kind.startsWith('building-')) return selectedPoi.label;
          return landmarks[0]?.label ?? null;
        });
      }
      return next;
    });
  }, [selectedPoi, landmarks]);

  const handleMoveLandmark = useCallback((label: string, lat: number, lon: number) => {
    setLandmarkPositions((prev) => ({
      ...prev,
      [label]: { lat, lon },
    }));
    const base = KONAWE_LANDMARKS.find((l) => l.label === label);
    if (base) {
      setSelectedPoi(landmarkToGeoPoi({ ...base, lat, lon }));
    }
  }, []);

  const handleCameraUpdate = useCallback((telemetry: CameraTelemetry) => {
    setCameraHud(telemetry);
    sharedViewRef.current = {
      lat: telemetry.centerLat,
      lon: telemetry.centerLon,
      distanceKm: telemetry.distanceKm,
      headingDeg: Number.isFinite(telemetry.headingDeg)
        ? telemetry.headingDeg
        : sharedViewRef.current.headingDeg,
      pitchDeg: telemetry.pitchDeg > 2 ? telemetry.pitchDeg : sharedViewRef.current.pitchDeg,
      fovDeg: sharedViewRef.current.fovDeg,
    };
  }, []);

  const handleChangeViewMode = useCallback((nextMode: AppViewMode) => {
    setFlyRequest(null);
    setViewMode(nextMode);
  }, []);

  const activeBoundaryVertexCount = KONAWE_BOUNDARY_POLYGONS.reduce((acc, r) => acc + r.length, 0);

  const shouldFetchMatrix = Boolean(
    showDistancePanel || (selectedPoi && selectedPoi.kind.startsWith('building-'))
  );

  const mapContent = (
    <main className="relative h-screen w-screen overflow-hidden bg-[#cbeafe]">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-[700] shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {MAPS_API_KEY && (
        <GoogleRoutesController
          landmarks={landmarks}
          originLabel={googleOriginLabel}
          destinationLabel={googleDestinationLabel}
          travelMode={googleTravelMode}
          shouldFetchMatrix={shouldFetchMatrix}
          retryNonce={matrixRetryNonce}
          fullMatrixTriggerRef={fullMatrixTriggerRef}
          computeAllOriginTriggerRef={computeAllOriginTriggerRef}
          onMatrixMetrics={setGoogleMetricsFromOrigin}
          onMatrixLoading={setLoadingMatrix}
          onMatrixError={setMatrixError}
          onOriginComputeProgress={setOriginComputeProgress}
          onFallbackModeChange={setRouteMatrixFallbackActive}
          onRoutePath={setActiveGoogleRoutePath}
          onRouteLoading={setLoadingRoutePath}
          onFullMatrixLoading={setFullMatrixLoading}
          onFullMatrixProgress={setFullMatrixProgress}
          onFullMatrixComplete={() => setFullMatrixVersion((v) => v + 1)}
          onAsphaltRoadsUpdate={setGoogleNetworkRoads}
          onAsphaltProgress={setAsphaltProgress}
        />
      )}

      {/* Synchronized Interactive Cartoon Map Stage (3D View or Leaflet 2D) */}
      {viewMode === '3d' ? (
        <KonaweViewport
          basemapId={basemapId}
          boundaryPolygons={KONAWE_BOUNDARY_POLYGONS}
          layers={layers}
          initialView={sharedViewRef.current}
          flyRequest={flyRequest}
          measureMode={measureMode}
          measurePoints={measurePoints}
          landmarks={landmarks}
          googleNetworkRoads={googleNetworkRoads}
          showAsphaltRoads={showAsphaltRoads}
          landmarksLocked={false}
          lockedLandmarkLabels={EMPTY_LOCKED_LABELS}
          customPolygons={[]}
          selectedPoi={selectedPoi}
          googleOriginLabel={googleOriginLabel}
          googleDestinationLabel={googleDestinationLabel}
          googleMetricsFromOrigin={googleMetricsFromOrigin}
          activeGoogleRoutePath={activeGoogleRoutePath}
          onHoverTelemetry={handleNoopHoverTelemetry}
          onSelectPoi={handleSelectPoi}
          onAddMeasurePoint={handleAddMeasurePoint}
          onMoveLandmark={handleMoveLandmark}
          onCameraUpdate={handleCameraUpdate}
        />
      ) : (
        <LeafletMapView
          basemapId={basemapId}
          boundaryPolygons={KONAWE_BOUNDARY_POLYGONS}
          layers={layers}
          initialView={sharedViewRef.current}
          flyRequest={flyRequest}
          measureMode={measureMode}
          measurePoints={measurePoints}
          landmarks={landmarks}
          googleNetworkRoads={googleNetworkRoads}
          showAsphaltRoads={showAsphaltRoads}
          landmarksLocked={false}
          lockedLandmarkLabels={EMPTY_LOCKED_LABELS}
          customPolygons={[]}
          selectedPoi={selectedPoi}
          googleOriginLabel={googleOriginLabel}
          googleDestinationLabel={googleDestinationLabel}
          googleMetricsFromOrigin={googleMetricsFromOrigin}
          activeGoogleRoutePath={activeGoogleRoutePath}
          onHoverTelemetry={handleNoopHoverTelemetry}
          onSelectPoi={handleSelectPoi}
          onAddMeasurePoint={handleAddMeasurePoint}
          onMoveLandmark={handleMoveLandmark}
          onCameraUpdate={handleCameraUpdate}
        />
      )}

      {/* Top-Left Compass Rose synchronized with 3D View camera heading */}
      <div className="pointer-events-none fixed top-4 left-4 z-[500]">
        <button
          type="button"
          onClick={() =>
            handleFlyTo({
              ...sharedViewRef.current,
              headingDeg: 0,
            })
          }
          title={
            viewMode === '3d'
              ? `Arah pandangan 3D: ${cameraHud.headingDeg}° (${getCardinalLabel(
                  cameraHud.headingDeg
                )}). Klik untuk hadap Utara (0°)`
              : 'Peta 2D menghadap Utara (0°)'
          }
          aria-label={`Kompas arah mata angin ${cameraHud.headingDeg} derajat ${getCardinalLabel(
            cameraHud.headingDeg
          )}`}
          className="pointer-events-auto group flex flex-col items-center gap-1 rounded-2xl border-2 border-slate-900 bg-[#fffdf7] px-2.5 py-2 shadow-[4px_4px_0_#0f172a] hover:bg-amber-50 active:translate-x-[1px] active:translate-y-[1px] active:shadow-[2px_2px_0_#0f172a] transition-colors"
        >
          {/* Fixed top camera-look indicator triangle */}
          <span
            aria-hidden="true"
            className="h-0 w-0 border-x-[5px] border-x-transparent border-t-[7px] border-t-amber-500"
          />

          {/* Rotating compass dial aligned with 3D camera heading */}
          <div className="relative h-[74px] w-[74px]">
            <svg
              viewBox="0 0 100 100"
              className="h-full w-full select-none"
              style={{ transform: `rotate(${-cameraHud.headingDeg}deg)` }}
            >
              <circle
                cx="50"
                cy="50"
                r="45"
                fill="#fefce8"
                stroke="#0f172a"
                strokeWidth="4"
              />
              <circle
                cx="50"
                cy="50"
                r="38"
                fill="none"
                stroke="#cbd5e1"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />

              {/* Degree ticks every 45° */}
              {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
                const isMajor = deg % 90 === 0;
                return (
                  <line
                    key={deg}
                    x1="50"
                    y1={isMajor ? 7 : 9}
                    x2="50"
                    y2={isMajor ? 14 : 13}
                    stroke={deg === 0 ? '#e11d48' : '#0f172a'}
                    strokeWidth={isMajor ? '2.5' : '1.5'}
                    strokeLinecap="round"
                    transform={`rotate(${deg}, 50, 50)`}
                  />
                );
              })}

              {/* 4-point compass star */}
              <polygon
                points="50,27 55.5,50 44.5,50"
                fill="#e11d48"
                stroke="#0f172a"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <polygon
                points="50,73 55.5,50 44.5,50"
                fill="#334155"
                stroke="#0f172a"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <polygon
                points="73,50 50,44.5 50,55.5"
                fill="#e2e8f0"
                stroke="#0f172a"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <polygon
                points="27,50 50,44.5 50,55.5"
                fill="#e2e8f0"
                stroke="#0f172a"
                strokeWidth="2"
                strokeLinejoin="round"
              />

              {/* Center pivot pin */}
              <circle
                cx="50"
                cy="50"
                r="5"
                fill="#f59e0b"
                stroke="#0f172a"
                strokeWidth="2.2"
              />

              {/* Upright cardinal letters orbiting with dial */}
              <text
                x="50"
                y="20"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#be123c"
                fontSize="12"
                fontWeight="900"
                transform={`rotate(${cameraHud.headingDeg}, 50, 20)`}
              >
                U
              </text>
              <text
                x="80"
                y="50"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#0f172a"
                fontSize="11.5"
                fontWeight="800"
                transform={`rotate(${cameraHud.headingDeg}, 80, 50)`}
              >
                T
              </text>
              <text
                x="50"
                y="80"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#0f172a"
                fontSize="11.5"
                fontWeight="800"
                transform={`rotate(${cameraHud.headingDeg}, 50, 80)`}
              >
                S
              </text>
              <text
                x="20"
                y="50"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#0f172a"
                fontSize="11.5"
                fontWeight="800"
                transform={`rotate(${cameraHud.headingDeg}, 20, 50)`}
              >
                B
              </text>
            </svg>
          </div>

          <div className="font-mono-tabular rounded-lg border border-slate-900 bg-amber-200 px-2 py-0.5 text-[11px] font-extrabold text-slate-950">
            {cameraHud.headingDeg}° {getCardinalLabel(cameraHud.headingDeg)}
          </div>
        </button>
      </div>

      {/* Real Google Maps Landmark-to-Landmark Distance & Travel Time Drawer */}
      <LandmarkDistancePanel
        open={showDistancePanel}
        onClose={() => setShowDistancePanel(false)}
        landmarks={landmarks}
        originLabel={googleOriginLabel}
        destinationLabel={googleDestinationLabel}
        travelMode={googleTravelMode}
        onChangeOrigin={handleChangeGoogleOrigin}
        onSelectDestination={setGoogleDestinationLabel}
        onChangeTravelMode={setGoogleTravelMode}
        metricsFromOrigin={googleMetricsFromOrigin}
        activeRoutePath={activeGoogleRoutePath}
        loadingMatrix={loadingMatrix}
        loadingRoutePath={loadingRoutePath}
        matrixError={matrixError}
        onRetryMatrix={handleRetryGoogleMatrix}
        routeMatrixFallbackActive={routeMatrixFallbackActive}
        onComputeAllForOrigin={() => computeAllOriginTriggerRef.current?.()}
        originComputeProgress={originComputeProgress}
        fullMatrixLoading={fullMatrixLoading}
        fullMatrixProgress={fullMatrixProgress}
        fullMatrixVersion={fullMatrixVersion}
        onComputeFullMatrix={() => fullMatrixTriggerRef.current?.()}
        onFocusPairOnMap={handleFocusPairOnMap}
      />

      {/* Unified Collapsible Bottom Control Dock */}
      <ControlDock
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((prev) => !prev)}
        viewMode={viewMode}
        onChangeViewMode={handleChangeViewMode}
        basemapId={basemapId}
        onChangeBasemap={setBasemapId}
        activeBoundaryVertexCount={activeBoundaryVertexCount}
        activeBoundaryPolyCount={KONAWE_BOUNDARY_POLYGONS.length}
        roadCount={roadTrafficSummary.roadCount}
        carCount={roadTrafficSummary.carCount}
        layers={layers}
        onToggleLayer={handleToggleLayer}
        showAsphaltRoads={showAsphaltRoads}
        onToggleShowAsphaltRoads={() => setShowAsphaltRoads((prev) => !prev)}
        asphaltProgress={asphaltProgress}
        showDistancePanel={showDistancePanel}
        onToggleDistancePanel={handleToggleDistancePanel}
        measureMode={measureMode}
        onToggleMeasureMode={() => setMeasureMode((prev) => !prev)}
        measurePoints={measurePoints}
        onClearMeasure={() => setMeasurePoints([])}
      />
    </main>
  );

  if (!MAPS_API_KEY) {
    return mapContent;
  }

  return (
    <APIProvider apiKey={MAPS_API_KEY} libraries={['routes', 'core']} language="id" region="ID">
      {mapContent}
    </APIProvider>
  );
}
