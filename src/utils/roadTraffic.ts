import { KONAWE_CARTOON_ROADS, type RoadFeature } from '../data/konaweRoads';
import { latLonToWorldXZ, worldXZToLatLon } from './geoProjection';

export interface RoadWorldPoint {
  x: number;
  z: number;
  cumKm: number;
}

export interface RoadJunctionLink {
  roadIndex: number;
  enterProgressKm: number;
  enterDirection: 1 | -1;
}

export interface CompiledCartoonRoad {
  feature: RoadFeature;
  points: RoadWorldPoint[];
  totalKm: number;
  widthKm: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  startLinks: RoadJunctionLink[];
  endLinks: RoadJunctionLink[];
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
  stepCount: number;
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
    case 'motorway':
    case 'trunk':
      return 1.0;
    case 'primary':
      return 0.84;
    case 'secondary':
      return 0.72;
    case 'tertiary':
      return 0.62;
    case 'residential':
    case 'unclassified':
    case 'living_street':
      return 0.5;
    case 'service':
      return 0.42;
    case 'track':
      return 0.38;
    case 'path':
    case 'footway':
    case 'pedestrian':
    case 'cycleway':
      return 0.34;
    default:
      return 0.46;
  }
}

export function getLiveTrunkHalfWidthKm(kmPerPx: number): number {
  return Math.max(0.0055, Math.min(0.145, kmPerPx * 3.1));
}

function getRoadWidthKm(highway: string): number {
  return 0.22 * getRoadClassScale(highway);
}

function buildRoadJunctionGraph(compiled: CompiledCartoonRoad[]) {
  if (compiled.length === 0) return;

  // Spatial hash for road endpoints (0.1 km cell)
  const CELL = 0.1;
  const epGrid = new Map<string, Array<{ roadIndex: number; isEnd: boolean; x: number; z: number }>>();
  const addEp = (roadIndex: number, isEnd: boolean, x: number, z: number) => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    const key = `${cx},${cz}`;
    let arr = epGrid.get(key);
    if (!arr) {
      arr = [];
      epGrid.set(key, arr);
    }
    arr.push({ roadIndex, isEnd, x, z });
  };

  for (let i = 0; i < compiled.length; i++) {
    const pts = compiled[i].points;
    addEp(i, false, pts[0].x, pts[0].z);
    addEp(i, true, pts[pts.length - 1].x, pts[pts.length - 1].z);
  }

  const MAX_EP_DIST_SQ = 0.032 * 0.032; // 32m junction snap

  const collectEndpointLinks = (roadIdx: number, isEnd: boolean, px: number, pz: number): RoadJunctionLink[] => {
    const cx = Math.floor(px / CELL);
    const cz = Math.floor(pz / CELL);
    const links: RoadJunctionLink[] = [];
    const seenRoads = new Set<number>();

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = epGrid.get(`${cx + dx},${cz + dz}`);
        if (!bucket) continue;
        for (const cand of bucket) {
          if (cand.roadIndex === roadIdx) continue;
          if (seenRoads.has(cand.roadIndex)) continue;
          const dSq = (cand.x - px) * (cand.x - px) + (cand.z - pz) * (cand.z - pz);
          if (dSq <= MAX_EP_DIST_SQ) {
            seenRoads.add(cand.roadIndex);
            const targetRoad = compiled[cand.roadIndex];
            links.push({
              roadIndex: cand.roadIndex,
              enterProgressKm: cand.isEnd ? targetRoad.totalKm : 0,
              enterDirection: cand.isEnd ? -1 : 1,
            });
          }
        }
      }
    }
    return links;
  };

  for (let i = 0; i < compiled.length; i++) {
    const r = compiled[i];
    const pStart = r.points[0];
    const pEnd = r.points[r.points.length - 1];
    r.startLinks = collectEndpointLinks(i, false, pStart.x, pStart.z);
    r.endLinks = collectEndpointLinks(i, true, pEnd.x, pEnd.z);
  }

  // Spatial hash of road segments (0.25 km cell) for T-junction snaps (where a side street/footpath meets mid-road)
  const SEG_CELL = 0.25;
  const segGrid = new Map<string, number[]>();
  for (let i = 0; i < compiled.length; i++) {
    const r = compiled[i];
    const x0 = Math.floor((r.minX - 0.04) / SEG_CELL);
    const x1 = Math.floor((r.maxX + 0.04) / SEG_CELL);
    const z0 = Math.floor((r.minZ - 0.04) / SEG_CELL);
    const z1 = Math.floor((r.maxZ + 0.04) / SEG_CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx},${cz}`;
        let list = segGrid.get(key);
        if (!list) {
          list = [];
          segGrid.set(key, list);
        }
        list.push(i);
      }
    }
  }

  const MAX_TJUNC_DIST_SQ = 0.032 * 0.032;

  const snapTJunction = (roadIdx: number, isEnd: boolean, px: number, pz: number, outLinks: RoadJunctionLink[]) => {
    if (outLinks.length > 0) return;
    const cx = Math.floor(px / SEG_CELL);
    const cz = Math.floor(pz / SEG_CELL);
    let bestRoad = -1;
    let bestProgress = 0;
    let bestDistSq = MAX_TJUNC_DIST_SQ;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const candRoads = segGrid.get(`${cx + dx},${cz + dz}`);
        if (!candRoads) continue;
        for (const candIdx of candRoads) {
          if (candIdx === roadIdx) continue;
          const cand = compiled[candIdx];
          if (px < cand.minX - 0.04 || px > cand.maxX + 0.04 || pz < cand.minZ - 0.04 || pz > cand.maxZ + 0.04) {
            continue;
          }
          const pts = cand.points;
          for (let j = 0; j < pts.length - 1; j++) {
            const a = pts[j];
            const b = pts[j + 1];
            const abx = b.x - a.x;
            const abz = b.z - a.z;
            const lenSq = abx * abx + abz * abz;
            if (lenSq < 1e-8) continue;
            const t = Math.max(0, Math.min(1, ((px - a.x) * abx + (pz - a.z) * abz) / lenSq));
            const qx = a.x + t * abx;
            const qz = a.z + t * abz;
            const dSq = (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestRoad = candIdx;
              bestProgress = a.cumKm + t * (b.cumKm - a.cumKm);
            }
          }
        }
      }
    }

    if (bestRoad >= 0) {
      const target = compiled[bestRoad];
      const enterDir: 1 | -1 = bestProgress > target.totalKm * 0.5 ? -1 : 1;
      outLinks.push({
        roadIndex: bestRoad,
        enterProgressKm: bestProgress,
        enterDirection: enterDir,
      });
      // Bidirectional reverse link when another truck enters from that T-junction region
      const reverseEnterProgress = isEnd ? compiled[roadIdx].totalKm : 0;
      const reverseEnterDir: 1 | -1 = isEnd ? -1 : 1;
      if (bestProgress < 0.05) {
        target.startLinks.push({
          roadIndex: roadIdx,
          enterProgressKm: reverseEnterProgress,
          enterDirection: reverseEnterDir,
        });
      } else if (bestProgress > target.totalKm - 0.05) {
        target.endLinks.push({
          roadIndex: roadIdx,
          enterProgressKm: reverseEnterProgress,
          enterDirection: reverseEnterDir,
        });
      }
    }
  };

  for (let i = 0; i < compiled.length; i++) {
    const r = compiled[i];
    const pStart = r.points[0];
    const pEnd = r.points[r.points.length - 1];
    snapTJunction(i, false, pStart.x, pStart.z, r.startLinks);
    snapTJunction(i, true, pEnd.x, pEnd.z, r.endLinks);
  }
}

export function compileCartoonRoads(roads: RoadFeature[] = KONAWE_CARTOON_ROADS): CompiledCartoonRoad[] {
  const compiled: CompiledCartoonRoad[] = [];

  for (const feature of roads) {
    if (feature.coords.length < 2) continue;
    const points: RoadWorldPoint[] = [];
    let cumKm = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < feature.coords.length; i++) {
      const [lon, lat] = feature.coords[i];
      const { x, z } = latLonToWorldXZ(lat, lon);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      if (i > 0) {
        const prev = points[i - 1];
        cumKm += Math.hypot(x - prev.x, z - prev.z);
      }
      points.push({ x, z, cumKm });
    }

    if (cumKm > 0.015) {
      compiled.push({
        feature,
        points,
        totalKm: cumKm,
        widthKm: getRoadWidthKm(feature.highway),
        minX,
        maxX,
        minZ,
        maxZ,
        startLinks: [],
        endLinks: [],
      });
    }
  }

  buildRoadJunctionGraph(compiled);
  return compiled;
}

function baseTruckSpeedForHighway(highway: string): number {
  switch (highway) {
    case 'motorway':
    case 'trunk':
      return 0.32;
    case 'primary':
      return 0.28;
    case 'secondary':
      return 0.25;
    case 'tertiary':
      return 0.22;
    case 'residential':
    case 'unclassified':
    case 'living_street':
      return 0.18;
    case 'service':
      return 0.16;
    case 'track':
      return 0.14;
    default:
      return 0.12;
  }
}

/**
 * Generates 20 slow-moving animated cartoon trucks distributed across ALL road categories
 * (highways, village residential roads, service lanes, tracks, and footpaths).
 */
export function buildCartoonCarFleet(
  compiledRoads: CompiledCartoonRoad[],
  maxUnits = 20
): CartoonCarAgent[] {
  if (compiledRoads.length === 0 || maxUnits <= 0) return [];

  const buckets: Array<{ test: (hw: string) => boolean; quota: number }> = [
    { test: (hw) => hw === 'trunk' || hw === 'motorway', quota: 4 },
    { test: (hw) => hw === 'primary' || hw === 'secondary', quota: 3 },
    { test: (hw) => hw === 'tertiary', quota: 3 },
    { test: (hw) => hw === 'residential' || hw === 'unclassified' || hw === 'living_street' || hw === 'service', quota: 5 },
    { test: (hw) => hw === 'track' || hw === 'path' || hw === 'footway' || hw === 'pedestrian' || hw === 'cycleway', quota: 5 },
  ];

  const chosenIndices: number[] = [];
  const usedSet = new Set<number>();

  for (const bucket of buckets) {
    const candidates = compiledRoads
      .map((r, idx) => ({ idx, len: r.totalKm, conn: r.startLinks.length + r.endLinks.length }))
      .filter((item) => bucket.test(compiledRoads[item.idx].feature.highway))
      .sort((a, b) => (b.conn > 0 ? 1 : 0) - (a.conn > 0 ? 1 : 0) || b.len - a.len);

    if (candidates.length === 0) continue;
    const take = Math.min(bucket.quota, candidates.length, maxUnits - chosenIndices.length);
    const poolSize = Math.min(candidates.length, Math.max(take * 4, 20));

    for (let k = 0; k < take; k++) {
      const pickPos = Math.floor((k * poolSize) / take);
      const picked = candidates[pickPos];
      if (picked && !usedSet.has(picked.idx)) {
        usedSet.add(picked.idx);
        chosenIndices.push(picked.idx);
      }
    }
  }

  // Fill any remaining slots up to maxUnits from longest connected roads
  if (chosenIndices.length < maxUnits) {
    const fallback = compiledRoads
      .map((r, idx) => ({ idx, len: r.totalKm }))
      .sort((a, b) => b.len - a.len);
    for (const cand of fallback) {
      if (chosenIndices.length >= maxUnits) break;
      if (!usedSet.has(cand.idx)) {
        usedSet.add(cand.idx);
        chosenIndices.push(cand.idx);
      }
    }
  }

  const fleet: CartoonCarAgent[] = [];
  for (let carId = 0; carId < chosenIndices.length && fleet.length < maxUnits; carId++) {
    const roadIndex = chosenIndices[carId];
    const road = compiledRoads[roadIndex];
    const classScale = getRoadClassScale(road.feature.highway);
    const palette = CARTOON_CAR_COLORS[carId % CARTOON_CAR_COLORS.length];
    const direction: 1 | -1 = carId % 2 === 0 ? 1 : -1;
    const progressKm = ((0.25 + ((carId * 37) % 10) * 0.06) % 1) * road.totalKm;
    const speedJitter = 0.88 + ((carId * 7) % 5) * 0.06;

    fleet.push({
      id: carId,
      roadIndex,
      progressKm,
      speedKmPerSec: baseTruckSpeedForHighway(road.feature.highway) * speedJitter,
      direction,
      laneOffsetKm: road.widthKm * (classScale >= 0.6 ? 0.24 : 0.14),
      colorHex: palette.hex,
      colorNum: palette.num,
      scale: 0.78 + classScale * 0.28,
      bobPhase: carId * 1.37,
      stepCount: 0,
    });
  }

  return fleet;
}

/**
 * Advances a truck along its current road and seamlessly transitions at road junctions
 * onto connected streets, tracks, and footpaths (or reverses cleanly at dead-ends).
 */
export function advanceCartoonCar(
  car: CartoonCarAgent,
  compiledRoads: CompiledCartoonRoad[],
  dt: number
): CompiledCartoonRoad | undefined {
  let road = compiledRoads[car.roadIndex];
  if (!road) return undefined;

  const speedJitter = 0.9 + ((car.id * 7) % 5) * 0.05;
  const speed = baseTruckSpeedForHighway(road.feature.highway) * speedJitter;
  car.progressKm += car.direction * speed * dt;

  if (car.progressKm > road.totalKm) {
    const overshoot = car.progressKm - road.totalKm;
    const links = road.endLinks;
    if (links.length > 0) {
      const nextLink = links[(car.id + car.stepCount) % links.length];
      car.stepCount++;
      car.roadIndex = nextLink.roadIndex;
      car.direction = nextLink.enterDirection;
      road = compiledRoads[car.roadIndex];
      const clampedOver = Math.min(overshoot, road.totalKm * 0.5);
      car.progressKm =
        car.direction === 1
          ? Math.min(road.totalKm, nextLink.enterProgressKm + clampedOver)
          : Math.max(0, nextLink.enterProgressKm - clampedOver);
    } else {
      car.direction = -1;
      car.progressKm = Math.max(0, road.totalKm - overshoot);
    }
  } else if (car.progressKm < 0) {
    const overshoot = -car.progressKm;
    const links = road.startLinks;
    if (links.length > 0) {
      const nextLink = links[(car.id + car.stepCount) % links.length];
      car.stepCount++;
      car.roadIndex = nextLink.roadIndex;
      car.direction = nextLink.enterDirection;
      road = compiledRoads[car.roadIndex];
      const clampedOver = Math.min(overshoot, road.totalKm * 0.5);
      car.progressKm =
        car.direction === 1
          ? Math.min(road.totalKm, nextLink.enterProgressKm + clampedOver)
          : Math.max(0, nextLink.enterProgressKm - clampedOver);
    } else {
      car.direction = 1;
      car.progressKm = Math.min(road.totalKm, overshoot);
    }
  }

  return road;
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
  const clampedDist = Math.max(0, Math.min(total, progressKm));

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

  const yawRad = Math.atan2(-tz, tx);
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
    // Fast AABB cull
    const pad = Math.min(1.5, Math.sqrt(minSq));
    if (x < road.minX - pad || x > road.maxX + pad || z < road.minZ - pad || z > road.maxZ + pad) {
      continue;
    }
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
