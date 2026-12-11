import L from 'leaflet';
import * as THREE from 'three';

export type LeafletBasemapId = 'osm' | 'satellite';

export interface TileLayerSpec {
  urlTemplate: string;
  subdomains?: string[];
  getTileUrl: (z: number, x: number, y: number) => string;
}

export interface BasemapSpec {
  id: LeafletBasemapId;
  label: string;
  attribution: string;
  layers: TileLayerSpec[];
}

export const LEAFLET_BASEMAPS: Record<LeafletBasemapId, BasemapSpec> = {
  osm: {
    id: 'osm',
    label: 'Jalan OSM',
    attribution: '&copy; OpenStreetMap contributors',
    layers: [
      {
        urlTemplate: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        subdomains: ['a', 'b', 'c'],
        getTileUrl: (z, x, y) => {
          const sub = ['a', 'b', 'c'][(x + y) % 3];
          return `https://${sub}.tile.openstreetmap.org/${z}/${x}/${y}.png`;
        },
      },
    ],
  },
  satellite: {
    id: 'satellite',
    label: 'Satelit Murni',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
    layers: [
      {
        urlTemplate:
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        getTileUrl: (z, x, y) =>
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
      },
    ],
  },
};

// Shared in-memory tile image cache so zooming/panning reuses already loaded tiles instantly
const tileImageCache = new Map<string, HTMLImageElement>();
const MAX_CACHED_TILES = 450;

function loadCachedTile(url: string): Promise<HTMLImageElement | null> {
  const existing = tileImageCache.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (tileImageCache.size >= MAX_CACHED_TILES) {
        const oldestKey = tileImageCache.keys().next().value;
        if (oldestKey) tileImageCache.delete(oldestKey);
      }
      tileImageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export interface StitchedTileAtlas {
  texture: THREE.CanvasTexture;
  zoom: number;
  txMin: number;
  tyMin: number;
  canvasWidth: number;
  canvasHeight: number;
  cancel: () => void;
}

export interface DynamicTilePatch {
  texture: THREE.CanvasTexture;
  zoom: number;
  txMin: number;
  txMax: number;
  tyMin: number;
  tyMax: number;
  cancel: () => void;
}

/**
 * Computes the bounding box [minLon, minLat, maxLon, maxLat] for an array of [lon, lat] rings.
 */
export function computePolygonsBbox(polygons: [number, number][][]): {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
} {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  for (const ring of polygons) {
    for (const [lon, lat] of ring) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }

  if (!Number.isFinite(minLon)) {
    return { minLon: 121.35, minLat: -4.14, maxLon: 122.83, maxLat: -2.88 };
  }
  return { minLon, minLat, maxLon, maxLat };
}

/**
 * Computes equivalent Leaflet zoom level from ground km/pixel at a given latitude.
 */
export function kmPerPxToLeafletZoom(kmPerPx: number, lat: number): number {
  const metersPerPx = Math.max(0.15, kmPerPx * 1000);
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const z = Math.log2((40075016.686 * cosLat) / (256 * metersPerPx));
  return Math.max(9, Math.min(17, Math.round(z)));
}

/**
 * Computes ground km/pixel from a Leaflet zoom level and latitude.
 */
export function leafletZoomToKmPerPx(zoom: number, lat: number): number {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  return (40075016.686 * cosLat) / Math.pow(2, zoom + 8) / 1000;
}

/**
 * Base overview atlas stitched across the full polygon bounding box (zoom ~10).
 */
export function createLeafletTileAtlasTexture(
  basemapId: LeafletBasemapId,
  polygons: [number, number][][],
  maxAnisotropy: number,
  onTileLoaded: () => void
): StitchedTileAtlas {
  const bbox = computePolygonsBbox(polygons);

  let chosenZoom = 10;
  for (let z = 12; z >= 8; z--) {
    const sw = L.CRS.EPSG3857.latLngToPoint(L.latLng(bbox.minLat, bbox.minLon), z);
    const ne = L.CRS.EPSG3857.latLngToPoint(L.latLng(bbox.maxLat, bbox.maxLon), z);
    const tx0 = Math.floor(sw.x / 256);
    const tx1 = Math.floor(ne.x / 256);
    const ty0 = Math.floor(ne.y / 256);
    const ty1 = Math.floor(sw.y / 256);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= 36) {
      chosenZoom = z;
      break;
    }
  }

  const swPt = L.CRS.EPSG3857.latLngToPoint(L.latLng(bbox.minLat, bbox.minLon), chosenZoom);
  const nePt = L.CRS.EPSG3857.latLngToPoint(L.latLng(bbox.maxLat, bbox.maxLon), chosenZoom);

  const txMin = Math.floor(swPt.x / 256);
  const txMax = Math.floor(nePt.x / 256);
  const tyMin = Math.floor(nePt.y / 256);
  const tyMax = Math.floor(swPt.y / 256);

  const cols = txMax - txMin + 1;
  const rows = tyMax - tyMin + 1;
  const canvasWidth = cols * 256;
  const canvasHeight = rows * 256;

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = basemapId === 'osm' ? '#b8ebb0' : '#7ac792';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  let cancelled = false;
  const spec = LEAFLET_BASEMAPS[basemapId];
  const nTiles = Math.pow(2, chosenZoom);

  // Draw stacked layers per tile cell with bright cartoon color grading
  for (let ty = tyMin; ty <= tyMax; ty++) {
    for (let tx = txMin; tx <= txMax; tx++) {
      const wrappedX = ((tx % nTiles) + nTiles) % nTiles;
      const dx = (tx - txMin) * 256;
      const dy = (ty - tyMin) * 256;

      Promise.all(spec.layers.map((layer) => loadCachedTile(layer.getTileUrl(chosenZoom, wrappedX, ty)))).then(
        (imgs) => {
          if (cancelled) return;
          ctx.save();
          ctx.filter =
            basemapId === 'osm'
              ? 'saturate(1.75) contrast(1.12) brightness(1.06)'
              : 'saturate(1.6) contrast(1.16) brightness(1.08)';
          imgs.forEach((img) => {
            if (img) ctx.drawImage(img, dx, dy, 256, 256);
          });
          ctx.restore();
          texture.needsUpdate = true;
          onTileLoaded();
        }
      );
    }
  }

  return {
    texture,
    zoom: chosenZoom,
    txMin,
    tyMin,
    canvasWidth,
    canvasHeight,
    cancel: () => {
      cancelled = true;
    },
  };
}

/**
 * Streams high-resolution Leaflet tiles (up to zoom 17 street level) for the currently visible
 * 3D viewport center, strictly clipped inside the boundary polygons via Canvas2D ctx.clip().
 */
export function createZoomedClippedTilePatch(
  basemapId: LeafletBasemapId,
  polygons: [number, number][][],
  centerLat: number,
  centerLon: number,
  zoom: number,
  halfSpanKm: number,
  maxAnisotropy: number,
  onReadyOrUpdate: () => void
): DynamicTilePatch {
  const polyBbox = computePolygonsBbox(polygons);
  const kmPerDegLat = 110.574;
  const kmPerDegLon = 111.32 * Math.cos((centerLat * Math.PI) / 180);

  const dLat = halfSpanKm / kmPerDegLat;
  const dLon = halfSpanKm / kmPerDegLon;

  const minLat = Math.max(polyBbox.minLat, centerLat - dLat);
  const maxLat = Math.min(polyBbox.maxLat, centerLat + dLat);
  const minLon = Math.max(polyBbox.minLon, centerLon - dLon);
  const maxLon = Math.min(polyBbox.maxLon, centerLon + dLon);

  const swPt = L.CRS.EPSG3857.latLngToPoint(L.latLng(minLat, minLon), zoom);
  const nePt = L.CRS.EPSG3857.latLngToPoint(L.latLng(maxLat, maxLon), zoom);

  let txMin = Math.floor(swPt.x / 256);
  let txMax = Math.floor(nePt.x / 256);
  let tyMin = Math.floor(nePt.y / 256);
  let tyMax = Math.floor(swPt.y / 256);

  // Cap tile grid to at most 6x6 = 36 tiles around center so zooming stays instant
  const centerPt = L.CRS.EPSG3857.latLngToPoint(L.latLng(centerLat, centerLon), zoom);
  const cxTile = Math.floor(centerPt.x / 256);
  const cyTile = Math.floor(centerPt.y / 256);
  if (txMax - txMin + 1 > 6) {
    txMin = cxTile - 3;
    txMax = cxTile + 2;
  }
  if (tyMax - tyMin + 1 > 6) {
    tyMin = cyTile - 3;
    tyMax = cyTile + 2;
  }

  const cols = Math.max(1, txMax - txMin + 1);
  const rows = Math.max(1, tyMax - tyMin + 1);
  const canvasWidth = cols * 256;
  const canvasHeight = rows * 256;

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d')!;

  // Clip strictly to the active boundary polygons in EPSG:3857 pixel coordinates
  ctx.beginPath();
  for (const ring of polygons) {
    ring.forEach(([lon, lat], idx) => {
      const pt = L.CRS.EPSG3857.latLngToPoint(L.latLng(lat, lon), zoom);
      const px = pt.x - txMin * 256;
      const py = pt.y - tyMin * 256;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
  }
  ctx.clip();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;

  let cancelled = false;
  const spec = LEAFLET_BASEMAPS[basemapId];
  const nTiles = Math.pow(2, zoom);

  for (let ty = tyMin; ty <= tyMax; ty++) {
    for (let tx = txMin; tx <= txMax; tx++) {
      const wrappedX = ((tx % nTiles) + nTiles) % nTiles;
      const dx = (tx - txMin) * 256;
      const dy = (ty - tyMin) * 256;

      Promise.all(spec.layers.map((layer) => loadCachedTile(layer.getTileUrl(zoom, wrappedX, ty)))).then(
        (imgs) => {
          if (cancelled) return;
          ctx.save();
          ctx.filter =
            basemapId === 'osm'
              ? 'saturate(1.75) contrast(1.12) brightness(1.06)'
              : 'saturate(1.6) contrast(1.16) brightness(1.08)';
          imgs.forEach((img) => {
            if (img) ctx.drawImage(img, dx, dy, 256, 256);
          });
          ctx.restore();
          texture.needsUpdate = true;
          onReadyOrUpdate();
        }
      );
    }
  }

  return {
    texture,
    zoom,
    txMin,
    txMax,
    tyMin,
    tyMax,
    cancel: () => {
      cancelled = true;
    },
  };
}

/**
 * Converts a Three.js world (x, z) point into normalized Leaflet tile atlas UV (u, v).
 */
export function worldXZToAtlasUV(
  x: number,
  z: number,
  lat: number,
  lon: number,
  atlas: Pick<StitchedTileAtlas, 'zoom' | 'txMin' | 'tyMin' | 'canvasWidth' | 'canvasHeight'>
): { u: number; v: number } {
  void x;
  void z;
  const pt = L.CRS.EPSG3857.latLngToPoint(L.latLng(lat, lon), atlas.zoom);
  const u = (pt.x - atlas.txMin * 256) / atlas.canvasWidth;
  const v = 1 - (pt.y - atlas.tyMin * 256) / atlas.canvasHeight;
  return { u, v };
}

/**
 * Builds an inverted Leaflet polygon ring array ([worldOuterRing, ...holes])
 * so Leaflet masks out everything outside the boundary polygons.
 */
export function buildLeafletInvertedMaskLatLngs(polygons: [number, number][][]): L.LatLngExpression[][] {
  const worldOuter: L.LatLngExpression[] = [
    [-85, -180],
    [85, -180],
    [85, 180],
    [-85, 180],
  ];
  const holes: L.LatLngExpression[][] = polygons.map((ring) =>
    ring.map(([lon, lat]) => [lat, lon] as L.LatLngExpression)
  );
  return [worldOuter, ...holes];
}
