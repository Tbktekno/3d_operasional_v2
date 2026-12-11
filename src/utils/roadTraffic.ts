import { KONAWE_CARTOON_ROADS, type RoadFeature } from '../data/konaweRoads';
import { latLonToWorldXZ, worldXZToLatLon } from './geoProjection';

export interface RoadWorldPoint {
  x: number;
  z: number;
  cumKm: number;
}

export interface CompiledCartoonRoad {
  feature: RoadFeature;
  points: RoadWorldPoint[];
  totalKm: number;
  widthKm: number;
}

export interface CartoonCarAgent {
  id: number;
  roadIndex: number;
  progressKm: number;
  speedKmPerSec: number;
  direction: 1 | -1;
  laneOffsetKm: number;
  colorHex: string;
  colorNum: number;
  scale: number;
  bobPhase: number;
}

export interface SampledCarPose {
  x: number;
  z: number;
  tx: number;
  tz: number;
  yawRad: number;
  bearingDeg: number;
  lat: number;
  lon: number;
}

export const CARTOON_CAR_COLORS: ReadonlyArray<{ hex: string; num: number }> = [
  { hex: '#ef4444', num: 0xef4444 }, // Coral Red
  { hex: '#facc15', num: 0xfacc15 }, // Taxi Yellow
  { hex: '#38bdf8', num: 0x38bdf8 }, // Sky Blue
  { hex: '#22c55e', num: 0x22c55e }, // Mint Green
  { hex: '#fb923c', num: 0xfb923c }, // Tangerine
  { hex: '#a855f7', num: 0xa855f7 }, // Berry Purple
  { hex: '#f472b6', num: 0xf472b6 }, // Bubblegum Pink
  { hex: '#f8fafc', num: 0xf8fafc }, // Cream White
];

export function getRoadClassScale(highway: string): number {
  switch (highway) {
    case 'trunk':
      return 1.0;
    case 'primary':
      return 0.82;
    case 'secondary':
      return 0.68;
    default:
      return 0.56;
  }
}

export function getLiveTrunkHalfWidthKm(kmPerPx: number): number {
  return Math.max(0.006, Math.min(0.115, kmPerPx * 2.4));
}

function getRoadWidthKm(highway: string): number {
  return 0.22 * getRoadClassScale(highway);
}

export function compileCartoonRoads(roads: RoadFeature[] = KONAWE_CARTOON_ROADS): CompiledCartoonRoad[] {
  const compiled: CompiledCartoonRoad[] = [];

  for (const feature of roads) {
    if (feature.coords.length < 2) continue;
    const points: RoadWorldPoint[] = [];
    let cumKm = 0;

    for (let i = 0; i < feature.coords.length; i++) {
      const [lon, lat] = feature.coords[i];
      const { x, z } = latLonToWorldXZ(lat, lon);
      if (i > 0) {
        const prev = points[i - 1];
        cumKm += Math.hypot(x - prev.x, z - prev.z);
      }
      points.push({ x, z, cumKm });
    }

    if (cumKm > 0.02) {
      compiled.push({
        feature,
        points,
        totalKm: cumKm,
        widthKm: getRoadWidthKm(feature.highway),
      });
    }
  }

  return compiled;
}

/**
 * Generates up to 20 slow-moving animated cartoon trucks distributed across the Google Maps road network.
 */
export function buildCartoonCarFleet(
  compiledRoads: CompiledCartoonRoad[],
  maxUnits = 20
): CartoonCarAgent[] {
  if (compiledRoads.length === 0 || maxUnits <= 0) return [];

  const totalNetworkKm = compiledRoads.reduce((sum, r) => sum + Math.max(0.01, r.totalKm), 0);
  const counts = compiledRoads.map((r) => Math.floor((maxUnits * r.totalKm) / totalNetworkKm));
  let assigned = counts.reduce((sum, c) => sum + c, 0);

  if (assigned < maxUnits) {
    const remainders = compiledRoads
      .map((r, idx) => ({
        idx,
        rem: (maxUnits * r.totalKm) / totalNetworkKm - counts[idx],
        len: r.totalKm,
      }))
      .sort((a, b) => b.rem - a.rem || b.len - a.len);

    let ptr = 0;
    while (assigned < maxUnits && remainders.length > 0) {
      const targetIdx = remainders[ptr % remainders.length].idx;
      counts[targetIdx]++;
      assigned++;
      ptr++;
    }
  }

  const fleet: CartoonCarAgent[] = [];
  let carId = 0;

  compiledRoads.forEach((road, roadIndex) => {
    const countOnRoad = counts[roadIndex] ?? 0;
    if (countOnRoad <= 0) return;

    const classScale = getRoadClassScale(road.feature.highway);
    const laneHalf = road.widthKm * 0.24;

    for (let i = 0; i < countOnRoad; i++) {
      const direction: 1 | -1 = (carId + i) % 2 === 0 ? 1 : -1;
      const palette = CARTOON_CAR_COLORS[(carId + roadIndex) % CARTOON_CAR_COLORS.length];
      const baseFraction = (i + 0.35 + ((roadIndex * 17 + i * 31) % 10) * 0.03) / countOnRoad;
      const progressKm = (baseFraction % 1) * road.totalKm;

      // Slow logistics truck cruising speed (km/s in 1:1 world scale)
      const baseSpeed =
        road.feature.highway === 'trunk'
          ? 0.34
          : road.feature.highway === 'primary'
          ? 0.3
          : road.feature.highway === 'secondary'
          ? 0.26
          : 0.22;
      const speedJitter = 0.88 + ((carId * 7) % 5) * 0.06;

      fleet.push({
        id: carId,
        roadIndex,
        progressKm,
        speedKmPerSec: baseSpeed * speedJitter,
        direction,
        laneOffsetKm: laneHalf,
        colorHex: palette.hex,
        colorNum: palette.num,
        scale: 0.85 + classScale * 0.25,
        bobPhase: carId * 1.37,
      });

      carId++;
    }
  });

  return fleet.slice(0, maxUnits);
}

/**
 * Zero-allocation sampler writing car world coordinates, tangent, heading yaw, and WGS84 lat/lon.
 */
export function sampleCartoonCarPose(
  road: CompiledCartoonRoad,
  progressKm: number,
  direction: 1 | -1,
  laneOffsetKm: number,
  out: SampledCarPose
): SampledCarPose {
  const pts = road.points;
  const total = road.totalKm;
  const clampedDist = ((progressKm % total) + total) % total;

  let segIdx = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    if (clampedDist <= pts[i + 1].cumKm || i === pts.length - 2) {
      segIdx = i;
      break;
    }
  }

  const p0 = pts[segIdx];
  const p1 = pts[segIdx + 1];
  const segLen = Math.max(1e-6, p1.cumKm - p0.cumKm);
  const t = Math.max(0, Math.min(1, (clampedDist - p0.cumKm) / segLen));

  const cx = p0.x + (p1.x - p0.x) * t;
  const cz = p0.z + (p1.z - p0.z) * t;

  let tx = (p1.x - p0.x) / segLen;
  let tz = (p1.z - p0.z) / segLen;
  if (direction === -1) {
    tx = -tx;
    tz = -tz;
  }

  // Left-hand traffic lane offset (facing along +T: left normal in XZ plane is (+tz, -tx))
  const lx = tz;
  const lz = -tx;

  const px = cx + lx * laneOffsetKm;
  const pz = cz + lz * laneOffsetKm;
  const { lat, lon } = worldXZToLatLon(px, pz);

  // Heading in Three.js (model faces +Z or +X; let's orient model front along +X, so rotation.y = atan2(-tz, tx))
  const yawRad = Math.atan2(-tz, tx);
  // Compass bearing in degrees clockwise from North (-Z): atan2(tx, -tz)
  const bearingDeg = (Math.atan2(tx, -tz) * 180) / Math.PI;

  out.x = px;
  out.z = pz;
  out.tx = tx;
  out.tz = tz;
  out.yawRad = yawRad;
  out.bearingDeg = bearingDeg;
  out.lat = lat;
  out.lon = lon;
  return out;
}

/**
 * Computes minimum squared distance (in km^2) from world (x, z) to any compiled road segment.
 */
export function minDistSqToCompiledRoads(x: number, z: number, roads: CompiledCartoonRoad[]): number {
  let minSq = Infinity;
  for (const road of roads) {
    const pts = road.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i].x;
      const az = pts[i].z;
      const bx = pts[i + 1].x;
      const bz = pts[i + 1].z;
      const abx = bx - ax;
      const abz = bz - az;
      const abLenSq = abx * abx + abz * abz;
      if (abLenSq < 1e-8) continue;
      const proj = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / abLenSq));
      const dx = x - (ax + proj * abx);
      const dz = z - (az + proj * abz);
      const dSq = dx * dx + dz * dz;
      if (dSq < minSq) minSq = dSq;
    }
  }
  return minSq;
}
