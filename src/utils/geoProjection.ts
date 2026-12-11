import {
  GOOGLE_EARTH_SOURCE,
  KONAWE_BOUNDARY_POLYGONS,
  KONAWE_DEM_GRID,
  KONAWE_POIS,
  KONAWEHA_RIVER_PATH,
} from '../data/konaweGeoData';

export const ORIGIN_LAT = GOOGLE_EARTH_SOURCE.centerLat;
export const ORIGIN_LON = GOOGLE_EARTH_SOURCE.centerLon;

const DEG_TO_RAD = Math.PI / 180;
export const KM_PER_DEG_LAT = 110.574;
export const KM_PER_DEG_LON = 111.320 * Math.cos(ORIGIN_LAT * DEG_TO_RAD);

/**
 * Converts WGS84 (lat, lon) to Three.js world XZ coordinates (1 unit = 1 km).
 * +X = East, -Z = North, +Z = South.
 */
export function latLonToWorldXZ(lat: number, lon: number): { x: number; z: number } {
  const x = (lon - ORIGIN_LON) * KM_PER_DEG_LON;
  const z = -(lat - ORIGIN_LAT) * KM_PER_DEG_LAT;
  return { x, z };
}

/**
 * Converts Three.js world XZ coordinates (1 unit = 1 km) back to WGS84 (lat, lon).
 */
export function worldXZToLatLon(x: number, z: number): { lat: number; lon: number } {
  const lon = ORIGIN_LON + x / KM_PER_DEG_LON;
  const lat = ORIGIN_LAT - z / KM_PER_DEG_LAT;
  return { lat, lon };
}

/**
 * Bilinearly samples the Copernicus 90m DEM grid (meters above sea level).
 */
export function sampleDemElevation(lat: number, lon: number): number {
  const { minLon, maxLon, minLat, maxLat, cols, rows, elevations } = KONAWE_DEM_GRID;
  const uNorm = Math.max(0, Math.min(1, (lon - minLon) / (maxLon - minLon)));
  const vNorm = Math.max(0, Math.min(1, (lat - minLat) / (maxLat - minLat)));

  const u = uNorm * (cols - 1);
  const v = vNorm * (rows - 1);

  const c0 = Math.floor(u);
  const r0 = Math.floor(v);
  const c1 = Math.min(cols - 1, c0 + 1);
  const r1 = Math.min(rows - 1, r0 + 1);

  const tx = u - c0;
  const ty = v - r0;

  const e00 = elevations[r0 * cols + c0];
  const e10 = elevations[r0 * cols + c1];
  const e01 = elevations[r1 * cols + c0];
  const e11 = elevations[r1 * cols + c1];

  const top = e00 * (1 - tx) + e10 * tx;
  const bottom = e01 * (1 - tx) + e11 * tx;
  return top * (1 - ty) + bottom * ty;
}

/**
 * Evaluates terrain Y height in Three.js units at a given (x, z) and vertical exaggeration.
 */
export function groundHeightAt(x: number, z: number, exaggeration: number): number {
  const { lat, lon } = worldXZToLatLon(x, z);
  const elevM = sampleDemElevation(lat, lon);
  return (elevM / 1000) * exaggeration;
}

/**
 * Point-in-polygon check (ray casting) against Kabupaten Konawe MultiPolygon boundary.
 */
export function isPointInPolygonRing(lon: number, lat: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isPointInKonawe(lon: number, lat: number): boolean {
  for (const ring of KONAWE_BOUNDARY_POLYGONS) {
    if (isPointInPolygonRing(lon, lat, ring)) return true;
  }
  return false;
}

/**
 * Converts WGS84 Lat/Lon to UTM Zone 51S (EPSG:32751) Easting and Northing in meters.
 */
export function latLonToUtm51S(lat: number, lon: number): { easting: number; northing: number; zone: string } {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;
  const ePrime2 = e2 / (1 - e2);
  const k0 = 0.9996;
  const lon0 = 123.0 * DEG_TO_RAD; // Central meridian of UTM Zone 51 is 123° E

  const phi = lat * DEG_TO_RAD;
  const lam = lon * DEG_TO_RAD;

  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const tanPhi = Math.tan(phi);

  const N = a / Math.sqrt(1 - e2 * sinPhi * sinPhi);
  const T = tanPhi * tanPhi;
  const C = ePrime2 * cosPhi * cosPhi;
  const A = cosPhi * (lam - lon0);

  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * phi));

  const easting =
    500000 +
    k0 *
      N *
      (A +
        ((1 - T + C) * Math.pow(A, 3)) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ePrime2) * Math.pow(A, 5)) / 120);

  let northing =
    k0 *
    (M +
      N *
        tanPhi *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ePrime2) * Math.pow(A, 6)) / 720));

  if (lat < 0) northing += 10000000;

  return {
    easting: Math.round(easting),
    northing: Math.round(northing),
    zone: '51S',
  };
}

/**
 * Great-circle Haversine distance in kilometers between two WGS84 points.
 */
export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0;
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export interface ParsedGoogleEarthParams {
  lat: number;
  lon: number;
  altitudeM: number;
  distanceM: number;
  fovDeg: number;
  headingDeg: number;
  tiltDeg: number;
  rollDeg: number;
  imageryDate?: string;
}

/**
 * Parses Google Earth Web URLs like:
 * https://earth.google.com/web/search/.../@-3.81705074,122.04452659,25.40977619a,60480.33533514d,35y,325.33421964h,0t,0r/data=...
 */
export function parseGoogleEarthUrl(url: string): ParsedGoogleEarthParams | null {
  const atMatch = url.match(
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)a,(-?\d+(?:\.\d+)?)d,(-?\d+(?:\.\d+)?)y,(-?\d+(?:\.\d+)?)h,(-?\d+(?:\.\d+)?)t,(-?\d+(?:\.\d+)?)r/i
  );
  if (!atMatch) return null;

  const dateMatch = url.match(/20\d{2}-\d{2}-\d{2}/);
  return {
    lat: parseFloat(atMatch[1]),
    lon: parseFloat(atMatch[2]),
    altitudeM: parseFloat(atMatch[3]),
    distanceM: parseFloat(atMatch[4]),
    fovDeg: parseFloat(atMatch[5]),
    headingDeg: parseFloat(atMatch[6]),
    tiltDeg: parseFloat(atMatch[7]),
    rollDeg: parseFloat(atMatch[8]),
    imageryDate: dateMatch ? dateMatch[0] : undefined,
  };
}

/**
 * Parses GeoJSON, KML <coordinates>, or plain text "lon,lat" / "lat,lon" coordinate lines
 * into normalized [lon, lat][][] polygon rings.
 */
export function parsePolygonInput(raw: string): { polygons: [number, number][][]; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { polygons: [], error: 'Masukkan data GeoJSON, KML <coordinates>, atau daftar koordinat.' };
  }

  // 1. Try GeoJSON
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const rings: [number, number][][] = [];

      const extractGeom = (geom: unknown) => {
        if (!geom || typeof geom !== 'object') return;
        const g = geom as { type?: string; coordinates?: unknown; geometries?: unknown[]; geometry?: unknown; features?: unknown[] };
        if (g.type === 'Polygon' && Array.isArray(g.coordinates)) {
          const outer = g.coordinates[0];
          if (Array.isArray(outer) && outer.length >= 3) {
            rings.push(outer.map((pt: number[]) => [Number(pt[0]), Number(pt[1])]));
          }
        } else if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
          for (const poly of g.coordinates as number[][][][]) {
            if (Array.isArray(poly[0]) && poly[0].length >= 3) {
              rings.push(poly[0].map((pt: number[]) => [Number(pt[0]), Number(pt[1])]));
            }
          }
        } else if (g.type === 'LineString' && Array.isArray(g.coordinates)) {
          if (g.coordinates.length >= 3) {
            rings.push((g.coordinates as number[][]).map((pt) => [Number(pt[0]), Number(pt[1])]));
          }
        } else if (g.type === 'Feature' && g.geometry) {
          extractGeom(g.geometry);
        } else if (g.type === 'FeatureCollection' && Array.isArray(g.features)) {
          g.features.forEach(extractGeom);
        } else if (g.type === 'GeometryCollection' && Array.isArray(g.geometries)) {
          g.geometries.forEach(extractGeom);
        }
      };

      if (Array.isArray(parsed) && parsed.length >= 3 && Array.isArray(parsed[0])) {
        rings.push(
          parsed.map((pt: number[]) => {
            // Auto-detect [lat, lon] vs [lon, lat] for Sulawesi Tenggara
            if (pt[0] < 0 && pt[1] > 90) return [Number(pt[1]), Number(pt[0])];
            return [Number(pt[0]), Number(pt[1])];
          })
        );
      } else {
        extractGeom(parsed);
      }

      if (rings.length > 0) return { polygons: rings };
      return { polygons: [], error: 'GeoJSON tidak memiliki poligon koordinat yang valid.' };
    } catch {
      return { polygons: [], error: 'Format JSON/GeoJSON tidak valid.' };
    }
  }

  // 2. Try KML <coordinates>...</coordinates> or plain coordinate pairs
  const kmlMatch = trimmed.match(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/gi);
  if (kmlMatch && kmlMatch.length > 0) {
    const rings: [number, number][][] = [];
    for (const block of kmlMatch) {
      const inner = block.replace(/<\/?coordinates[^>]*>/gi, '').trim();
      const pts: [number, number][] = [];
      for (const token of inner.split(/\s+/)) {
        const parts = token.split(',').map(Number);
        if (parts.length >= 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
          pts.push([parts[0], parts[1]]);
        }
      }
      if (pts.length >= 3) rings.push(pts);
    }
    if (rings.length > 0) return { polygons: rings };
  }

  // 3. Plain coordinate lines: "lat, lon" or "lon, lat"
  const lines = trimmed.split(/[\n;]+/).map((l) => l.trim()).filter(Boolean);
  const pts: [number, number][] = [];
  for (const line of lines) {
    const parts = line.split(/[,\s]+/).map(Number);
    if (parts.length >= 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
      // Auto-detect Sulawesi coords: lat around -3..-4, lon around 121..123
      if (parts[0] < 0 && parts[1] > 90) {
        pts.push([parts[1], parts[0]]);
      } else {
        pts.push([parts[0], parts[1]]);
      }
    }
  }
  if (pts.length >= 3) {
    return { polygons: [pts] };
  }

  return {
    polygons: [],
    error: 'Minimal 3 pasangan koordinat diperlukan untuk membentuk poligon 3D.',
  };
}

/**
 * Formats decimal degrees into DMS (e.g. 3° 49' 01.4" S)
 */
export function formatDms(deg: number, isLat: boolean): string {
  const dir = isLat ? (deg >= 0 ? 'LU' : 'LS') : deg >= 0 ? 'BT' : 'BB';
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const mFloat = (abs - d) * 60;
  const m = Math.floor(mFloat);
  const s = ((mFloat - m) * 60).toFixed(1);
  return `${d}°${String(m).padStart(2, '0')}'${s.padStart(4, '0')}" ${dir}`;
}

/**
 * Exports Kabupaten Konawe boundary, Google Earth pin, river, and POIs as valid RFC 7946 GeoJSON.
 */
export function buildKonaweGeoJsonExport(customPolygons: [number, number][][] = []): string {
  const features: Record<string, unknown>[] = [
    {
      type: 'Feature',
      properties: {
        name: 'Kabupaten Konawe',
        kode_kemendagri: '74.02',
        provinsi: 'Sulawesi Tenggara',
        google_earth_center: [GOOGLE_EARTH_SOURCE.centerLon, GOOGLE_EARTH_SOURCE.centerLat],
        imagery_date: GOOGLE_EARTH_SOURCE.imageryDate,
      },
      geometry: {
        type: 'MultiPolygon',
        coordinates: KONAWE_BOUNDARY_POLYGONS.map((ring) => [ring]),
      },
    },
    {
      type: 'Feature',
      properties: {
        name: 'Sungai Konaweha',
        type: 'river',
      },
      geometry: {
        type: 'LineString',
        coordinates: KONAWEHA_RIVER_PATH,
      },
    },
    ...KONAWE_POIS.map((poi) => ({
      type: 'Feature',
      properties: {
        name: poi.label,
        kind: poi.kind,
        elevation_m: poi.ele,
      },
      geometry: {
        type: 'Point',
        coordinates: [poi.lon, poi.lat, poi.ele],
      },
    })),
  ];

  customPolygons.forEach((ring, idx) => {
    features.push({
      type: 'Feature',
      properties: {
        name: `Poligon Kustom #${idx + 1}`,
        source: 'user-import',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
    });
  });

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features,
    },
    null,
    2
  );
}
