import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  KONAWE_POIS,
  type GeoPoi,
} from '../data/konaweGeoData';
import {
  landmarkToGeoPoi,
  type KonaweBuildingLandmark,
  type LandmarkBuildingType,
} from '../data/konaweLandmarks';
import { type RoadFeature } from '../data/konaweRoads';
import {
  buildLeafletInvertedMaskLatLngs,
  computePolygonsBbox,
  kmPerPxToLeafletZoom,
  LEAFLET_BASEMAPS,
  leafletZoomToKmPerPx,
  type LeafletBasemapId,
} from '../three/leafletTileBridge';
import type {
  CameraFlyRequest,
  CameraTelemetry,
  HoverTelemetry,
  LayerVisibility,
  MeasurePoint,
  SharedCameraView,
} from '../three/KonaweViewport';
import { isPointInKonawe, latLonToUtm51S } from '../utils/geoProjection';
import {
  buildCartoonCarFleet,
  compileCartoonRoads,
  getLiveTrunkHalfWidthKm,
  getRoadClassScale,
  sampleCartoonCarPose,
  type CartoonCarAgent,
  type CompiledCartoonRoad,
  type SampledCarPose,
} from '../utils/roadTraffic';

import {
  formatGoogleDistance,
  formatGoogleDuration,
  type GoogleRoutePathResult,
  type LandmarkPairMetric,
} from '../utils/googleMapsRoutes';

interface LeafletMapViewProps {
  basemapId: LeafletBasemapId;
  boundaryPolygons: [number, number][][];
  layers: LayerVisibility;
  initialView: SharedCameraView;
  flyRequest: CameraFlyRequest | null;
  measureMode: boolean;
  measurePoints: MeasurePoint[];
  landmarks: KonaweBuildingLandmark[];
  googleNetworkRoads: RoadFeature[];
  showAsphaltRoads?: boolean;
  landmarksLocked: boolean;
  lockedLandmarkLabels: string[];
  customPolygons: [number, number][][];
  selectedPoi: GeoPoi | null;
  googleOriginLabel?: string | null;
  googleDestinationLabel?: string | null;
  googleMetricsFromOrigin?: Record<string, LandmarkPairMetric>;
  activeGoogleRoutePath?: GoogleRoutePathResult | null;
  onHoverTelemetry: (data: HoverTelemetry | null) => void;
  onSelectPoi: (poi: GeoPoi | null) => void;
  onAddMeasurePoint: (pt: Omit<MeasurePoint, 'id'>) => void;
  onMoveLandmark: (label: string, lat: number, lon: number) => void;
  onCameraUpdate?: (telemetry: CameraTelemetry) => void;
}

const METERS_PER_CSS_PX = 0.0254 / 96;

function distanceKmToLeafletZoom(distanceKm: number, lat: number, viewportH: number, fovDeg: number): number {
  const visibleHeightKm = 2 * distanceKm * Math.tan((fovDeg * Math.PI) / 360);
  const kmPerPx = visibleHeightKm / Math.max(1, viewportH);
  return kmPerPxToLeafletZoom(kmPerPx, lat);
}

function buildCartoonCarDivIcon(colorHex: string, initialBearingDeg: number): L.DivIcon {
  return L.divIcon({
    className: 'cartoon-car-marker',
    iconSize: [16, 22],
    iconAnchor: [8, 11],
    html: `<div class="car-rotator" style="width:16px;height:22px;display:flex;align-items:center;justify-content:center;transform:rotate(${initialBearingDeg.toFixed(
      1
    )}deg);will-change:transform;">
      <svg width="13" height="20" viewBox="0 0 18 28" xmlns="http://www.w3.org/2000/svg">
        <!-- Rear cargo container box -->
        <rect x="2.1" y="9.2" width="13.8" height="17" rx="1.8" fill="#f8fafc" stroke="#0f172a" stroke-width="2.1"/>
        <rect x="4" y="11" width="10" height="13.4" rx="0.8" fill="#e2e8f0"/>
        <!-- Front truck cab -->
        <rect x="2.6" y="1.8" width="12.8" height="8" rx="2.6" fill="${colorHex}" stroke="#0f172a" stroke-width="2.1"/>
        <rect x="4.3" y="3.4" width="9.4" height="3.2" rx="1.1" fill="#bae6fd" stroke="#0f172a" stroke-width="1.2"/>
        <!-- Headlights & tail lights -->
        <circle cx="4.8" cy="2.6" r="1.1" fill="#fef08a"/>
        <circle cx="13.2" cy="2.6" r="1.1" fill="#fef08a"/>
        <rect x="3.8" y="25.2" width="2.8" height="1.4" rx="0.5" fill="#ef4444"/>
        <rect x="11.4" y="25.2" width="2.8" height="1.4" rx="0.5" fill="#ef4444"/>
      </svg>
    </div>`,
  });
}

function buildCartoonBuildingDivIcon(
  bType: LandmarkBuildingType,
  isSelected: boolean,
  pxSize: number
): L.DivIcon {
  const roofColor = bType === 'office' ? '#10b981' : bType === 'warehouse' ? '#0284c7' : '#ea580c';
  const accentColor = bType === 'office' ? '#1e293b' : bType === 'warehouse' ? '#f59e0b' : '#facc15';
  const strokeColor = isSelected ? '#10b981' : '#0f172a';
  const siloSvg =
    bType === 'mill'
      ? `<rect x="17" y="8" width="4.5" height="12" rx="1" fill="#e2e8f0" stroke="#0f172a" stroke-width="1.5"/>
         <polygon points="16.5,8 19.25,4.5 22,8" fill="#facc15" stroke="#0f172a" stroke-width="1.3"/>`
      : '';

  return L.divIcon({
    className: 'cartoon-building-marker',
    iconSize: [pxSize, pxSize],
    iconAnchor: [pxSize / 2, pxSize * 0.86],
    html: `<div class="bldg-scaler" style="width:${pxSize}px;height:${pxSize}px;display:flex;align-items:center;justify-content:center;">
      <svg width="${pxSize}" height="${pxSize}" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        ${siloSvg}
        <rect x="3.5" y="10" width="${bType === 'mill' ? '13.5' : '17'}" height="10.5" rx="1.5" fill="#fffbeb" stroke="${strokeColor}" stroke-width="1.9"/>
        <polygon points="2.2,10.5 ${bType === 'mill' ? '10.25' : '12'},3.8 ${bType === 'mill' ? '18.2' : '21.8'},10.5" fill="${roofColor}" stroke="${strokeColor}" stroke-width="1.8" stroke-linejoin="round"/>
        <rect x="${bType === 'mill' ? '8' : '9.5'}" y="14.5" width="${bType === 'warehouse' ? '5' : '4'}" height="6" rx="0.8" fill="${accentColor}" stroke="#0f172a" stroke-width="1.3"/>
      </svg>
    </div>`,
  });
}

export const LeafletMapView: React.FC<LeafletMapViewProps> = ({
  basemapId,
  boundaryPolygons,
  layers,
  initialView,
  flyRequest,
  measureMode,
  measurePoints,
  landmarks,
  googleNetworkRoads,
  showAsphaltRoads = true,
  landmarksLocked,
  lockedLandmarkLabels,
  customPolygons,
  selectedPoi,
  googleOriginLabel = null,
  googleDestinationLabel = null,
  googleMetricsFromOrigin,
  activeGoogleRoutePath = null,
  onHoverTelemetry,
  onSelectPoi,
  onAddMeasurePoint,
  onMoveLandmark,
  onCameraUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileGroupRef = useRef<L.LayerGroup | null>(null);
  const maskLayerRef = useRef<L.LayerGroup | null>(null);
  const roadLayerRef = useRef<L.LayerGroup | null>(null);
  const googleRouteLayerRef = useRef<L.LayerGroup | null>(null);
  const carLayerRef = useRef<L.LayerGroup | null>(null);
  const compiledRoadsRef = useRef<CompiledCartoonRoad[]>([]);
  const carMarkersRef = useRef<Array<{ car: CartoonCarAgent; marker: L.Marker }>>([]);
  const poiLayerRef = useRef<L.LayerGroup | null>(null);
  const poiMarkersRef = useRef<Array<{ poi: GeoPoi; marker: L.CircleMarker; isSelected: boolean }>>([]);
  const landmarkLayerRef = useRef<L.LayerGroup | null>(null);
  const landmarkMarkersRef = useRef<
    Array<{
      bType: LandmarkBuildingType;
      poi: GeoPoi;
      marker: L.Marker;
      isSelected: boolean;
    }>
  >([]);
  const customPolyLayerRef = useRef<L.LayerGroup | null>(null);
  const measureLayerRef = useRef<L.LayerGroup | null>(null);
  const isInitialBoundaryRef = useRef(true);
  const [showLandmarkLabels2D, setShowLandmarkLabels2D] = useState(false);

  const propsRef = useRef({
    measureMode,
    fovDeg: initialView.fovDeg,
    landmarks,
    googleNetworkRoads,
    showAsphaltRoads,
    selectedPoi,
    layers,
    onHoverTelemetry,
    onSelectPoi,
    onAddMeasurePoint,
    onMoveLandmark,
    onCameraUpdate,
  });
  propsRef.current = {
    measureMode,
    fovDeg: initialView.fovDeg,
    landmarks,
    googleNetworkRoads,
    showAsphaltRoads,
    selectedPoi,
    layers,
    onHoverTelemetry,
    onSelectPoi,
    onAddMeasurePoint,
    onMoveLandmark,
    onCameraUpdate,
  };

  const drawGoogleAsphalt2D = (roads: RoadFeature[], visible: boolean) => {
    const roadGrp = roadLayerRef.current;
    const carGrp = carLayerRef.current;
    if (!roadGrp || !carGrp) return;

    roadGrp.clearLayers();
    carGrp.clearLayers();
    compiledRoadsRef.current = [];
    carMarkersRef.current = [];

    if (!visible || roads.length === 0) return;

    const compiledRoads = compileCartoonRoads(roads);
    compiledRoadsRef.current = compiledRoads;

    compiledRoads.forEach((road) => {
      const latLngs: L.LatLngExpression[] = road.feature.coords.map(([lon, lat]) => [lat, lon]);
      const isTrunk = road.feature.highway === 'trunk';
      const isPrimary = road.feature.highway === 'primary';
      const isSecondary = road.feature.highway === 'secondary';
      const baseW = isTrunk ? 4.8 : isPrimary ? 3.8 : isSecondary ? 3.2 : 2.6;

      L.polyline(latLngs, {
        color: '#1e293b',
        weight: baseW + 1.8,
        opacity: 0.94,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(roadGrp);

      L.polyline(latLngs, {
        color: '#4b5563',
        weight: baseW,
        opacity: 0.96,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(roadGrp);

      if (isTrunk || isPrimary) {
        L.polyline(latLngs, {
          color: '#f8fafc',
          weight: 0.95,
          opacity: 0.88,
          dashArray: '4 6',
          interactive: false,
        }).addTo(roadGrp);
      }
    });

    const carFleet = buildCartoonCarFleet(compiledRoads, 20);
    const poseScratch: SampledCarPose = {
      x: 0,
      z: 0,
      tx: 1,
      tz: 0,
      yawRad: 0,
      bearingDeg: 0,
      lat: 0,
      lon: 0,
    };

    carMarkersRef.current = carFleet.map((car) => {
      const road = compiledRoads[car.roadIndex];
      sampleCartoonCarPose(road, car.progressKm, car.direction, car.laneOffsetKm, poseScratch);
      const marker = L.marker([poseScratch.lat, poseScratch.lon], {
        icon: buildCartoonCarDivIcon(car.colorHex, poseScratch.bearingDeg),
        interactive: false,
        keyboard: false,
      }).addTo(carGrp);
      return { car, marker };
    });
  };

  const drawGoogleRoute2D = (
    route: GoogleRoutePathResult | null,
    landmarksVisible: boolean
  ) => {
    const gGrp = googleRouteLayerRef.current;
    if (!gGrp) return;
    gGrp.clearLayers();
    if (!landmarksVisible || !route || route.pathLatLng.length < 2) return;

    const latLngs: L.LatLngExpression[] = route.pathLatLng.map((p) => [p.lat, p.lon]);
    L.polyline(latLngs, {
      color: '#1e3a8a',
      weight: 8.5,
      opacity: 0.94,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(gGrp);
    L.polyline(latLngs, {
      color: '#38bdf8',
      weight: 5,
      opacity: 0.98,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(gGrp);
    L.polyline(latLngs, {
      color: '#eff6ff',
      weight: 1.4,
      opacity: 0.9,
      dashArray: '6 8',
      interactive: false,
    }).addTo(gGrp);

    const midIdx = Math.floor(route.pathLatLng.length / 2);
    const mid = route.pathLatLng[midIdx];
    L.circleMarker([mid.lat, mid.lon], {
      radius: 5,
      color: '#1e3a8a',
      weight: 2,
      fillColor: '#38bdf8',
      fillOpacity: 1,
      interactive: false,
    })
      .bindTooltip(
        `Google Maps · ${formatGoogleDistance(route.distanceMeters)} · ${formatGoogleDuration(
          route.durationMillis
        )}`,
        {
          className: 'cartoon-poi-tooltip',
          direction: 'top',
          offset: [0, -8],
          permanent: true,
        }
      )
      .addTo(gGrp);
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const bbox = computePolygonsBbox(boundaryPolygons);
    const bounds = L.latLngBounds([bbox.minLat, bbox.minLon], [bbox.maxLat, bbox.maxLon]);

    const h = el.clientHeight || window.innerHeight;
    const startZoom = distanceKmToLeafletZoom(
      initialView.distanceKm,
      initialView.lat,
      h,
      initialView.fovDeg
    );

    const map = L.map(el, {
      center: [initialView.lat, initialView.lon],
      zoom: startZoom,
      minZoom: 8,
      maxZoom: 18,
      maxBounds: bounds.pad(0.18),
      maxBoundsViscosity: 0.9,
      zoomControl: false,
      attributionControl: true,
    });
    mapRef.current = map;

    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ position: 'bottomleft', metric: true, imperial: false, maxWidth: 160 }).addTo(map);

    tileGroupRef.current = L.layerGroup().addTo(map);
    const spec = LEAFLET_BASEMAPS[basemapId];
    spec.layers.forEach((lSpec) => {
      L.tileLayer(lSpec.urlTemplate, {
        attribution: spec.attribution,
        subdomains: lSpec.subdomains ?? [],
        crossOrigin: 'anonymous',
        maxZoom: 18,
      }).addTo(tileGroupRef.current!);
    });

    maskLayerRef.current = L.layerGroup().addTo(map);
    roadLayerRef.current = L.layerGroup().addTo(map);
    googleRouteLayerRef.current = L.layerGroup().addTo(map);
    carLayerRef.current = L.layerGroup().addTo(map);
    customPolyLayerRef.current = L.layerGroup().addTo(map);
    measureLayerRef.current = L.layerGroup().addTo(map);
    poiLayerRef.current = L.layerGroup().addTo(map);
    landmarkLayerRef.current = L.layerGroup().addTo(map);

    // Draw connected black asphalt roads aligned to Google Maps landmark-to-landmark routes
    drawGoogleAsphalt2D(propsRef.current.googleNetworkRoads, propsRef.current.showAsphaltRoads);

    const poseScratch: SampledCarPose = {
      x: 0,
      z: 0,
      tx: 1,
      tz: 0,
      yawRad: 0,
      bearingDeg: 0,
      lat: 0,
      lon: 0,
    };

    let rafId = 0;
    let lastTs = performance.now();
    let disposed = false;

    const animateCars2D = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const roads = compiledRoadsRef.current;
      const markers = carMarkersRef.current;

      if (roads.length > 0 && markers.length > 0) {
        const kmPerPx = leafletZoomToKmPerPx(map.getZoom(), map.getCenter().lat);
        const liveTrunkHalfKm = getLiveTrunkHalfWidthKm(kmPerPx);

        for (const item of markers) {
          const { car, marker } = item;
          const road = roads[car.roadIndex];
          if (!road) continue;
          car.progressKm += car.direction * car.speedKmPerSec * dt;
          if (car.progressKm > road.totalKm) car.progressKm -= road.totalKm;
          else if (car.progressKm < 0) car.progressKm += road.totalKm;

          const liveLaneOffset = liveTrunkHalfKm * getRoadClassScale(road.feature.highway) * 0.46;
          sampleCartoonCarPose(road, car.progressKm, car.direction, liveLaneOffset, poseScratch);
          marker.setLatLng([poseScratch.lat, poseScratch.lon]);
          const iconEl = marker.getElement();
          const rotator = iconEl?.querySelector('.car-rotator') as HTMLElement | null;
          if (rotator) {
            rotator.style.transform = `rotate(${poseScratch.bearingDeg.toFixed(1)}deg)`;
          }
        }
      }

      rafId = requestAnimationFrame(animateCars2D);
    };
    rafId = requestAnimationFrame(animateCars2D);

    const emitScale = () => {
      if (!propsRef.current.onCameraUpdate) return;
      const center = map.getCenter();
      const z = map.getZoom();
      setShowLandmarkLabels2D(z >= 13);
      const kmPerPx = leafletZoomToKmPerPx(z, center.lat);
      const metersPerPx = kmPerPx * 1000;
      const scaleRatio = Math.max(100, Math.round(metersPerPx / METERS_PER_CSS_PX));
      const viewH = el.clientHeight || window.innerHeight;
      const approxDistKm = Number(
        ((kmPerPx * viewH) / (2 * Math.tan((propsRef.current.fovDeg * Math.PI) / 360))).toFixed(1)
      );
      propsRef.current.onCameraUpdate({
        headingDeg: 0,
        distanceKm: approxDistKm,
        pitchDeg: 0,
        kmPerPx,
        scaleRatio,
        centerLat: center.lat,
        centerLon: center.lng,
        leafletZoom: z,
      });
    };

    const updatePoiMarkerSizes = () => {
      const z = map.getZoom();
      const zFactor = Math.max(0.65, Math.min(1.85, 0.65 + ((z - 9) / 7) * 1.2));
      const strokeScale = Math.max(0.8, Math.min(1.3, zFactor));
      for (const item of poiMarkersRef.current) {
        const baseR = item.poi.kind === 'capital' ? 8 : 6;
        item.marker.setRadius(Number((baseR * zFactor).toFixed(2)));
        item.marker.setStyle({
          weight: Number(((item.isSelected ? 3.5 : 2.5) * strokeScale).toFixed(2)),
        });
      }

      const bldgPx = Math.round(Math.max(15, Math.min(34, 15 + ((z - 9) / 7) * 19)));
      for (const lm of landmarkMarkersRef.current) {
        lm.marker.setIcon(buildCartoonBuildingDivIcon(lm.bType, lm.isSelected, bldgPx));
      }
    };

    map.on('zoom', updatePoiMarkerSizes);
    map.on('zoomend moveend', emitScale);
    emitScale();

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      const utm = latLonToUtm51S(lat, lng);
      propsRef.current.onHoverTelemetry({
        lat,
        lon: lng,
        utmE: utm.easting,
        utmN: utm.northing,
        insideKonawe: isPointInKonawe(lng, lat),
      });
    });

    map.on('mouseout', () => {
      propsRef.current.onHoverTelemetry(null);
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (propsRef.current.measureMode) {
        propsRef.current.onAddMeasurePoint({
          lat: e.latlng.lat,
          lon: e.latlng.lng,
        });
      }
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update Leaflet Basemap
  useEffect(() => {
    const map = mapRef.current;
    const grp = tileGroupRef.current;
    if (!map || !grp) return;
    grp.clearLayers();
    const spec = LEAFLET_BASEMAPS[basemapId];
    spec.layers.forEach((lSpec) => {
      const tl = L.tileLayer(lSpec.urlTemplate, {
        attribution: spec.attribution,
        subdomains: lSpec.subdomains ?? [],
        crossOrigin: 'anonymous',
        maxZoom: 18,
      });
      tl.addTo(grp);
    });
  }, [basemapId]);

  // Update Inverted Cartoon Sky-Ocean Mask
  useEffect(() => {
    const map = mapRef.current;
    const maskGrp = maskLayerRef.current;
    if (!map || !maskGrp) return;

    maskGrp.clearLayers();

    const maskLatLngs = buildLeafletInvertedMaskLatLngs(boundaryPolygons);
    L.polygon(maskLatLngs, {
      stroke: true,
      color: '#0f172a',
      weight: 2.5,
      fillColor: '#7dd3fc',
      fillOpacity: 0.94,
      interactive: false,
    }).addTo(maskGrp);

    const bbox = computePolygonsBbox(boundaryPolygons);
    const bounds = L.latLngBounds([bbox.minLat, bbox.minLon], [bbox.maxLat, bbox.maxLon]);
    map.setMaxBounds(bounds.pad(0.18));

    if (isInitialBoundaryRef.current) {
      isInitialBoundaryRef.current = false;
    } else {
      map.fitBounds(bounds, { padding: [36, 36] });
    }
  }, [boundaryPolygons]);

  // Update Cartoon POI Markers with Zoom-Adaptive Size
  useEffect(() => {
    const map = mapRef.current;
    const poiGrp = poiLayerRef.current;
    if (!map || !poiGrp) return;
    poiGrp.clearLayers();
    poiMarkersRef.current = [];
    if (!layers.pois) return;

    const z = map.getZoom();
    const zFactor = Math.max(0.65, Math.min(1.85, 0.65 + ((z - 9) / 7) * 1.2));
    const strokeScale = Math.max(0.8, Math.min(1.3, zFactor));

    KONAWE_POIS.forEach((poi) => {
      const isSelected = selectedPoi?.label === poi.label;
      const fillColor =
        poi.kind === 'capital'
          ? '#10b981'
          : poi.kind === 'coastal' || poi.kind === 'landmark'
          ? '#f43f5e'
          : '#0ea5e9';
      const baseR = poi.kind === 'capital' ? 8 : 6;

      const marker = L.circleMarker([poi.lat, poi.lon], {
        radius: Number((baseR * zFactor).toFixed(2)),
        color: isSelected ? '#ffffff' : '#0f172a',
        weight: Number(((isSelected ? 3.5 : 2.5) * strokeScale).toFixed(2)),
        fillColor,
        fillOpacity: 1,
      });

      if (layers.labels) {
        marker.bindTooltip(poi.label, {
          className: 'cartoon-poi-tooltip',
          direction: 'top',
          offset: [0, -8],
          permanent: poi.kind === 'capital' || isSelected,
        });
      }

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        propsRef.current.onSelectPoi(poi);
      });

      marker.addTo(poiGrp);
      poiMarkersRef.current.push({ poi, marker, isSelected });
    });
  }, [layers.pois, layers.labels, selectedPoi]);

  // Update Cartoon Building Landmarks with Zoom-Adaptive Size, Tooltips & Cursor Drag
  useEffect(() => {
    const map = mapRef.current;
    const lmGrp = landmarkLayerRef.current;
    if (!map || !lmGrp) return;
    lmGrp.clearLayers();
    landmarkMarkersRef.current = [];
    if (!layers.landmarks) return;

    const z = map.getZoom();
    const bldgPx = Math.round(Math.max(15, Math.min(34, 15 + ((z - 9) / 7) * 19)));

    landmarks.forEach((lm) => {
      const poi = landmarkToGeoPoi(lm);
      const isSelected = selectedPoi?.label === lm.label;
      const isGoogleOrigin = googleOriginLabel === lm.label;
      const isGoogleDest = googleDestinationLabel === lm.label;
      const gMetric = googleMetricsFromOrigin?.[lm.label];
      const hasGoogleMetric =
        !isGoogleOrigin &&
        gMetric &&
        gMetric.condition === 'ROUTE_EXISTS' &&
        gMetric.distanceMeters != null &&
        gMetric.durationMillis != null;
      const isDraggable = !landmarksLocked && !lockedLandmarkLabels.includes(lm.label);
      const marker = L.marker([lm.lat, lm.lon], {
        icon: buildCartoonBuildingDivIcon(lm.buildingType, isSelected || isGoogleOrigin || isGoogleDest, bldgPx),
        draggable: isDraggable,
      });

      if (layers.labels) {
        const tooltipLabel = isGoogleOrigin
          ? `${lm.label} · ASAL`
          : hasGoogleMetric
          ? `${lm.label} · ${formatGoogleDistance(gMetric.distanceMeters)} · ${formatGoogleDuration(
              gMetric.durationMillis
            )}`
          : isGoogleDest
          ? `${lm.label} · TUJUAN`
          : lm.label;
        marker.bindTooltip(tooltipLabel, {
          className: 'cartoon-poi-tooltip',
          direction: 'top',
          offset: [0, -Math.round(bldgPx * 0.7)],
          permanent: isSelected || isGoogleOrigin || isGoogleDest || showLandmarkLabels2D,
        });
      }

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        propsRef.current.onSelectPoi(poi);
      });

      if (isDraggable) {
        marker.on('drag', (e) => {
          const pos = (e.target as L.Marker).getLatLng();
          const utm = latLonToUtm51S(pos.lat, pos.lng);
          propsRef.current.onHoverTelemetry({
            lat: pos.lat,
            lon: pos.lng,
            utmE: utm.easting,
            utmN: utm.northing,
            insideKonawe: isPointInKonawe(pos.lng, pos.lat),
          });
        });

        marker.on('dragend', (e) => {
          const pos = (e.target as L.Marker).getLatLng();
          propsRef.current.onMoveLandmark(lm.label, pos.lat, pos.lng);
        });
      }

      marker.addTo(lmGrp);
      landmarkMarkersRef.current.push({
        bType: lm.buildingType,
        poi,
        marker,
        isSelected: isSelected || isGoogleOrigin || isGoogleDest,
      });
    });
  }, [
    landmarks,
    landmarksLocked,
    lockedLandmarkLabels,
    layers.landmarks,
    layers.labels,
    selectedPoi,
    showLandmarkLabels2D,
    googleOriginLabel,
    googleDestinationLabel,
    googleMetricsFromOrigin,
  ]);

  // Update Dynamic Google Maps Landmark-to-Landmark Asphalt Roads & Cars
  useEffect(() => {
    drawGoogleAsphalt2D(googleNetworkRoads, showAsphaltRoads);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleNetworkRoads, showAsphaltRoads]);

  // Update Active Google Maps Origin -> Destination Route Polyline
  useEffect(() => {
    drawGoogleRoute2D(activeGoogleRoutePath ?? null, layers.landmarks);
  }, [activeGoogleRoutePath, layers.landmarks]);

  // Update Custom Polygons
  useEffect(() => {
    const grp = customPolyLayerRef.current;
    if (!grp) return;
    grp.clearLayers();
    customPolygons.forEach((ring) => {
      L.polygon(
        ring.map(([lon, lat]) => [lat, lon] as L.LatLngExpression),
        {
          color: '#0f172a',
          weight: 2.5,
          fillColor: '#38bdf8',
          fillOpacity: 0.25,
        }
      ).addTo(grp);
    });
  }, [customPolygons]);

  // Update Distance Measure Line & Pins
  useEffect(() => {
    const grp = measureLayerRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (measurePoints.length === 0) return;

    const latLngs: L.LatLngExpression[] = measurePoints.map((p) => [p.lat, p.lon]);
    if (latLngs.length >= 2) {
      L.polyline(latLngs, { color: '#e11d48', weight: 4 }).addTo(grp);
    }
    measurePoints.forEach((p) => {
      L.circleMarker([p.lat, p.lon], {
        radius: 6,
        color: '#0f172a',
        weight: 2.5,
        fillColor: '#f43f5e',
        fillOpacity: 1,
      }).addTo(grp);
    });
  }, [measurePoints]);

  // Handle Camera Fly-To Requests (interactive POI jump only — NOT video animation)
  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!map || !el || !flyRequest) return;
    const targetZ = distanceKmToLeafletZoom(
      flyRequest.distanceKm,
      flyRequest.lat,
      el.clientHeight || window.innerHeight,
      flyRequest.fovDeg
    );
    map.flyTo([flyRequest.lat, flyRequest.lon], targetZ, { duration: 0.8 });
  }, [flyRequest]);

  return (
    <div
      ref={containerRef}
      className={`leaflet-cartoon-map h-full w-full ${measureMode ? 'cursor-crosshair' : ''}`}
    />
  );
};
