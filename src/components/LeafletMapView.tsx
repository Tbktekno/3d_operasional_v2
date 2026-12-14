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
import { RICE_MILL_DRAWING, RICE_MILL_VIEW_SIZE } from '../data/riceMillDrawing';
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
  advanceCartoonCar,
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
  onFlyComplete?: (flyId: number) => void;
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

function compute2dBuildingPx(zoom: number): number {
  if (zoom <= 15) {
    return Math.round(Math.max(15, Math.min(34, 15 + ((zoom - 9) / 6) * 19)));
  }
  return Math.round(Math.min(82, 34 + ((zoom - 15) / 5) * 48));
}

function buildCartoonBuildingDivIcon(
  bType: LandmarkBuildingType,
  isSelected: boolean,
  pxSize: number
): L.DivIcon {
  const strokeColor = isSelected ? '#10b981' : '#0f172a';

  if (bType === 'bulog') {
    return L.divIcon({
      className: 'cartoon-building-marker',
      iconSize: [pxSize, pxSize],
      iconAnchor: [pxSize / 2, pxSize * 0.88],
      html: `<div class="bldg-scaler" style="width:${pxSize}px;height:${pxSize}px;display:flex;align-items:center;justify-content:center;">
        <svg width="${pxSize}" height="${pxSize}" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg">
          <!-- Roof ridge ventilator -->
          <rect x="9" y="2.4" width="10" height="2.4" rx="0.8" fill="#fb923c" stroke="${strokeColor}" stroke-width="1.3"/>
          <!-- Deep orange Bulog warehouse pitched roof -->
          <polygon points="1.6,11.6 14,4.2 26.4,11.6" fill="#c2410c" stroke="${strokeColor}" stroke-width="1.8" stroke-linejoin="round"/>
          <!-- Vibrant orange corrugated warehouse hall walls -->
          <rect x="2.8" y="11.2" width="22.4" height="12.6" rx="1.4" fill="#f97316" stroke="${strokeColor}" stroke-width="1.8"/>
          <!-- Cream concrete base plinth -->
          <rect x="2.8" y="21.4" width="22.4" height="2.6" rx="0.6" fill="#fffbeb" stroke="${strokeColor}" stroke-width="1.2"/>
          <!-- Navy & gold BULOG header fascia stripe -->
          <rect x="5.4" y="12.2" width="17.2" height="3" rx="0.6" fill="#1e3a8a" stroke="#facc15" stroke-width="0.9"/>
          <!-- Wide warehouse roll-up shutter gate -->
          <rect x="7.8" y="16.2" width="12.4" height="7.6" rx="0.8" fill="#fef3c7" stroke="${strokeColor}" stroke-width="1.4"/>
          <line x1="8.6" y1="18.3" x2="19.4" y2="18.3" stroke="#92400e" stroke-width="1"/>
          <line x1="8.6" y1="20.4" x2="19.4" y2="20.4" stroke="#92400e" stroke-width="1"/>
          <!-- Stacked rice sacks highlight -->
          <ellipse cx="22.4" cy="21.4" rx="1.6" ry="1.1" fill="#fef08a" stroke="#0f172a" stroke-width="0.9"/>
          <ellipse cx="22.4" cy="19.8" rx="1.4" ry="1" fill="#fef9c3" stroke="#0f172a" stroke-width="0.9"/>
        </svg>
      </div>`,
    });
  }

  if (bType === 'mill') {
    // Proportions come from RICE_MILL_DRAWING — the exact same drawing grid
    // drives the 3D mill model, so the 2D marker and the 3D building match.
    const D = RICE_MILL_DRAWING;
    const steamMarkup = D.steam
      .map(
        (puff, idx) =>
          `<circle cx="${puff.x}" cy="${puff.y}" r="${puff.r}" fill="${
            idx === 0 ? '#ffffff' : '#f8fafc'
          }" stroke="${strokeColor}" stroke-width="${idx === 0 ? 0.9 : 0.8}"/>`
      )
      .join('');
    const doorSlatMarkup = D.doorSlatYs
      .map(
        (slatY) =>
          `<line x1="${D.door.x + 0.8}" y1="${slatY}" x2="${
            D.door.x + D.door.w - 0.8
          }" y2="${slatY}" stroke="#94a3b8" stroke-width="1"/>`
      )
      .join('');

    return L.divIcon({
      className: 'cartoon-building-marker',
      iconSize: [pxSize, pxSize],
      iconAnchor: [pxSize / 2, pxSize * 0.88],
      html: `<div class="bldg-scaler" style="width:${pxSize}px;height:${pxSize}px;display:flex;align-items:center;justify-content:center;">
        <svg width="${pxSize}" height="${pxSize}" viewBox="0 0 ${RICE_MILL_VIEW_SIZE} ${RICE_MILL_VIEW_SIZE}" xmlns="http://www.w3.org/2000/svg">
          <!-- Steam puffs above the husk-burner chimney -->
          ${steamMarkup}
          <!-- Husk-burner chimney with amber safety band -->
          <rect x="${D.chimney.x}" y="${D.chimney.y}" width="${D.chimney.w}" height="${D.chimney.h}" rx="0.6" fill="#475569" stroke="${strokeColor}" stroke-width="1.3"/>
          <rect x="${D.chimney.x - 0.3}" y="${D.chimney.bandY}" width="${D.chimney.w + 0.6}" height="${D.chimney.bandH}" rx="0.3" fill="#f59e0b" stroke="${strokeColor}" stroke-width="0.8"/>
          <!-- Diagonal grain auger chute from ridge monitor to paddy silo -->
          <line x1="${D.chute.x1}" y1="${D.chute.y1}" x2="${D.chute.x2}" y2="${D.chute.y2}" stroke="${strokeColor}" stroke-width="2.2" stroke-linecap="round"/>
          <line x1="${D.chute.x1}" y1="${D.chute.y1}" x2="${D.chute.x2}" y2="${D.chute.y2}" stroke="#cbd5e1" stroke-width="1" stroke-linecap="round"/>
          <!-- Tall metallic paddy silo with golden conical cap -->
          <rect x="${D.silo.x}" y="${D.silo.y}" width="${D.silo.w}" height="${D.silo.h}" rx="1.2" fill="#e2e8f0" stroke="${strokeColor}" stroke-width="1.5"/>
          <line x1="${D.silo.x + 1.8}" y1="${D.silo.y + 1}" x2="${D.silo.x + 1.8}" y2="${D.silo.y + D.silo.h - 1}" stroke="#94a3b8" stroke-width="1"/>
          <polygon points="${D.silo.cap.left},${D.silo.cap.baseY} ${D.silo.cap.apexX},${D.silo.cap.apexY} ${D.silo.cap.right},${D.silo.cap.baseY}" fill="#facc15" stroke="${strokeColor}" stroke-width="1.4" stroke-linejoin="round"/>
          <!-- Factory roof monitor / skylight on the ridge -->
          <rect x="${D.monitor.x}" y="${D.monitor.y}" width="${D.monitor.w}" height="${D.monitor.h}" rx="0.6" fill="#fbbf24" stroke="${strokeColor}" stroke-width="1.2"/>
          <!-- Terracotta-amber pitched hulling hall roof -->
          <polygon points="${D.roof.left},${D.roof.eaveY} ${D.roof.apexX},${D.roof.apexY} ${D.roof.right},${D.roof.eaveY}" fill="#d97706" stroke="${strokeColor}" stroke-width="1.7" stroke-linejoin="round"/>
          <!-- Cream hulling hall walls -->
          <rect x="${D.hall.x}" y="${D.hall.y}" width="${D.hall.w}" height="${D.hall.h}" rx="1.2" fill="#fffbeb" stroke="${strokeColor}" stroke-width="1.7"/>
          <!-- Concrete yard plinth -->
          <rect x="${D.plinth.x}" y="${D.plinth.y}" width="${D.plinth.w}" height="${D.plinth.h}" rx="0.6" fill="#cbd5e1" stroke="${strokeColor}" stroke-width="1.1"/>
          <!-- Forest-green fascia board with golden trim -->
          <rect x="${D.sign.x}" y="${D.sign.y}" width="${D.sign.w}" height="${D.sign.h}" rx="0.5" fill="#15803d" stroke="#facc15" stroke-width="0.8"/>
          <!-- Slim awning above the loading bay -->
          <rect x="${D.awning.x}" y="${D.awning.y}" width="${D.awning.w}" height="${D.awning.h}" rx="0.3" fill="#15803d" stroke="${strokeColor}" stroke-width="0.8"/>
          <!-- Loading bay roller door with slats -->
          <rect x="${D.door.x}" y="${D.door.y}" width="${D.door.w}" height="${D.door.h}" rx="0.7" fill="#334155" stroke="${strokeColor}" stroke-width="1.3"/>
          ${doorSlatMarkup}
          <!-- Stacked golden paddy sacks at the loading bay -->
          <ellipse cx="${D.sacks[0].x}" cy="${D.sacks[0].y}" rx="${D.sacks[0].rx}" ry="${D.sacks[0].ry}" fill="#fde047" stroke="#0f172a" stroke-width="0.9"/>
          <ellipse cx="${D.sacks[1].x}" cy="${D.sacks[1].y}" rx="${D.sacks[1].rx}" ry="${D.sacks[1].ry}" fill="#fef08a" stroke="#0f172a" stroke-width="0.9"/>
        </svg>
      </div>`,
    });
  }

  const roofColor = bType === 'office' ? '#10b981' : '#0284c7';
  const accentColor = bType === 'office' ? '#1e293b' : '#f59e0b';

  return L.divIcon({
    className: 'cartoon-building-marker',
    iconSize: [pxSize, pxSize],
    iconAnchor: [pxSize / 2, pxSize * 0.86],
    html: `<div class="bldg-scaler" style="width:${pxSize}px;height:${pxSize}px;display:flex;align-items:center;justify-content:center;">
      <svg width="${pxSize}" height="${pxSize}" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        <rect x="3.5" y="10" width="17" height="10.5" rx="1.5" fill="#fffbeb" stroke="${strokeColor}" stroke-width="1.9"/>
        <polygon points="2.2,10.5 12,3.8 21.8,10.5" fill="${roofColor}" stroke="${strokeColor}" stroke-width="1.8" stroke-linejoin="round"/>
        <rect x="9.5" y="14.5" width="${bType === 'warehouse' ? '5' : '4'}" height="6" rx="0.8" fill="${accentColor}" stroke="#0f172a" stroke-width="1.3"/>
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
  onFlyComplete,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileGroupRef = useRef<L.LayerGroup | null>(null);
  const maskLayerRef = useRef<L.LayerGroup | null>(null);
  const roadLayerRef = useRef<L.LayerGroup | null>(null);
  const roadCanvasRendererRef = useRef<L.Canvas | null>(null);
  const roadStylesRef = useRef<Array<{ line: L.Polyline; baseW: number; isBorder: boolean; isDash: boolean }>>([]);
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
    onFlyComplete,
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
    onFlyComplete,
  };

  const get2dRoadBaseWeight = (highway: string): number => {
    switch (highway) {
      case 'motorway':
      case 'trunk':
        return 6.6;
      case 'primary':
        return 5.4;
      case 'secondary':
        return 4.5;
      case 'tertiary':
        return 3.8;
      case 'residential':
      case 'unclassified':
      case 'living_street':
        return 3.0;
      case 'service':
        return 2.5;
      case 'track':
        return 2.3;
      case 'path':
      case 'footway':
      case 'pedestrian':
      case 'cycleway':
        return 2.0;
      default:
        return 2.6;
    }
  };

  const getZoomWidthScale = (zoom: number): number => {
    if (zoom >= 15) return 1.25;
    if (zoom >= 13) return 1.0;
    if (zoom >= 11) return 0.78;
    return 0.62;
  };

  const drawGoogleAsphalt2D = (roads: RoadFeature[], visible: boolean) => {
    const map = mapRef.current;
    const roadGrp = roadLayerRef.current;
    const carGrp = carLayerRef.current;
    if (!map || !roadGrp || !carGrp) return;

    roadGrp.clearLayers();
    carGrp.clearLayers();
    roadStylesRef.current = [];
    compiledRoadsRef.current = [];
    carMarkersRef.current = [];

    if (!visible || roads.length === 0) return;

    const renderer =
      roadCanvasRendererRef.current ??
      L.canvas({
        pane: map.getPane('roadPane') ? 'roadPane' : 'overlayPane',
        padding: 0.5,
      });
    roadCanvasRendererRef.current = renderer;

    const compiledRoads = compileCartoonRoads(roads);
    compiledRoadsRef.current = compiledRoads;

    const zScale = getZoomWidthScale(map.getZoom());

    const precomputed = compiledRoads.map((road) => ({
      road,
      latLngs: road.feature.coords.map(([lon, lat]) => [lat, lon] as L.LatLngExpression),
      baseW: get2dRoadBaseWeight(road.feature.highway),
    }));

    // Pass 1: Dark outline casing (#111827) so intersections blend cleanly
    precomputed.forEach(({ latLngs, baseW }) => {
      const borderPad = baseW >= 4 ? 2.4 : 1.8;
      const line = L.polyline(latLngs, {
        renderer,
        color: '#111827',
        weight: (baseW + borderPad) * zScale,
        opacity: 0.96,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(roadGrp);
      roadStylesRef.current.push({ line, baseW: baseW + borderPad, isBorder: true, isDash: false });
    });

    // Pass 2: Bold dark gray asphalt fill (#374151) for all roads including tracks & footpaths
    precomputed.forEach(({ latLngs, baseW }) => {
      const line = L.polyline(latLngs, {
        renderer,
        color: '#374151',
        weight: baseW * zScale,
        opacity: 0.98,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(roadGrp);
      roadStylesRef.current.push({ line, baseW, isBorder: false, isDash: false });
    });

    // Pass 3: Crisp centerline dashes for trunk & primary roads
    precomputed.forEach(({ road, latLngs }) => {
      if (road.feature.highway === 'trunk' || road.feature.highway === 'primary') {
        const line = L.polyline(latLngs, {
          renderer,
          color: '#f8fafc',
          weight: 1.3 * zScale,
          opacity: 0.92,
          dashArray: '5 6',
          interactive: false,
        }).addTo(roadGrp);
        roadStylesRef.current.push({ line, baseW: 1.3, isBorder: false, isDash: true });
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
      maxZoom: 20,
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
        maxNativeZoom: basemapId === 'osm' ? 19 : 18,
        maxZoom: 20,
      }).addTo(tileGroupRef.current!);
    });

    const roadPane = map.createPane('roadPane');
    roadPane.style.zIndex = '410';
    roadPane.style.pointerEvents = 'none';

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
          const road = advanceCartoonCar(car, roads, dt);
          if (!road) continue;

          const classScale = getRoadClassScale(road.feature.highway);
          const liveLaneOffset = liveTrunkHalfKm * classScale * (classScale >= 0.6 ? 0.46 : 0.18);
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

      const bldgPx = compute2dBuildingPx(z);
      for (const lm of landmarkMarkersRef.current) {
        lm.marker.setIcon(buildCartoonBuildingDivIcon(lm.bType, lm.isSelected, bldgPx));
      }

      const rwScale = getZoomWidthScale(z);
      for (const rs of roadStylesRef.current) {
        rs.line.setStyle({ weight: rs.baseW * rwScale });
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
        maxNativeZoom: basemapId === 'osm' ? 19 : 18,
        maxZoom: 20,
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
    const bldgPx = compute2dBuildingPx(z);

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
      const isLocked = lockedLandmarkLabels.includes(lm.label);
      const isDraggable = !landmarksLocked && !isLocked;
      const marker = L.marker([lm.lat, lm.lon], {
        icon: buildCartoonBuildingDivIcon(lm.buildingType, isSelected || isGoogleOrigin || isGoogleDest, bldgPx),
        draggable: isDraggable,
      });

      if (layers.labels) {
        const baseTooltipLabel = isGoogleOrigin
          ? `${lm.label} · ASAL`
          : hasGoogleMetric
          ? `${lm.label} · ${formatGoogleDistance(gMetric.distanceMeters)} · ${formatGoogleDuration(
              gMetric.durationMillis
            )}`
          : isGoogleDest
          ? `${lm.label} · TUJUAN`
          : lm.label;
        const tooltipLabel = isLocked ? `🔒 ${baseTooltipLabel}` : baseTooltipLabel;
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
    const flyId = flyRequest.id;
    const targetZ = distanceKmToLeafletZoom(
      flyRequest.distanceKm,
      flyRequest.lat,
      el.clientHeight || window.innerHeight,
      flyRequest.fovDeg
    );

    const curCenter = map.getCenter();
    const curZ = map.getZoom();
    const alreadyAtTarget =
      Math.abs(curZ - targetZ) < 0.15 &&
      Math.abs(curCenter.lat - flyRequest.lat) < 0.00015 &&
      Math.abs(curCenter.lng - flyRequest.lon) < 0.00015;

    if (alreadyAtTarget) {
      const t = window.setTimeout(() => propsRef.current.onFlyComplete?.(flyId), 120);
      return () => window.clearTimeout(t);
    }

    let settled = false;
    const onEnd = () => {
      if (settled) return;
      settled = true;
      map.off('moveend', onEnd);
      propsRef.current.onFlyComplete?.(flyId);
    };
    map.once('moveend', onEnd);
    map.flyTo([flyRequest.lat, flyRequest.lon], targetZ, { duration: 0.85 });

    return () => {
      settled = true;
      map.off('moveend', onEnd);
    };
  }, [flyRequest]);

  return (
    <div
      ref={containerRef}
      className={`leaflet-cartoon-map h-full w-full ${measureMode ? 'cursor-crosshair' : ''}`}
    />
  );
};
