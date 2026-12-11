import type { KonaweBuildingLandmark } from '../data/konaweLandmarks';
import { KONAWE_CARTOON_ROADS, type RoadFeature } from '../data/konaweRoads';
import { latLonToWorldXZ, worldXZToLatLon } from './geoProjection';

export interface WorldPoint {
  x: number;
  z: number;
}

export interface LandmarkRouteInfo {
  label: string;
  /** Polyline [lon, lat][] from landmark building to its optimal road junction */
  accessCoords: [number, number][];
  /** World XZ points for the access road */
  accessWorldPoints: WorldPoint[];
  /** Length of the new access connector road in km */
  accessDistKm: number;
  /** Full optimal Dijkstra path [lon, lat][] from landmark to nearest Jalan Arteri Utama (trunk) */
  optimalMainRouteCoords: [number, number][];
  /** Full optimal route world XZ points */
  optimalMainRouteWorldPoints: WorldPoint[];
  /** Total optimal travel distance (access + road network) to trunk road in km */
  optimalMainRouteDistKm: number;
  /** Name/class of the road where the landmark connects */
  entryRoadName: string;
  entryHighway: string;
  /** Name of the reached main trunk road */
  targetTrunkName: string;
}

interface GraphEdge {
  to: number;
  distKm: number;
  cost: number;
  highway: string;
  roadName: string;
}

interface GraphNode {
  id: number;
  x: number;
  z: number;
  lon: number;
  lat: number;
  isTrunk: boolean;
  trunkName: string;
  edges: GraphEdge[];
}

interface RoadSegmentRef {
  roadIndex: number;
  roadId: string;
  roadName: string;
  highway: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  nodeA: number;
  nodeB: number;
  lenKm: number;
}

interface RoadNetworkGraph {
  nodes: GraphNode[];
  segments: RoadSegmentRef[];
}

function highwayCostMultiplier(highway: string): number {
  switch (highway) {
    case 'trunk':
      return 1.0;
    case 'primary':
      return 1.06;
    case 'secondary':
      return 1.14;
    case 'tertiary':
      return 1.24;
    default:
      return 1.3;
  }
}

function projectPointToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { x: number; z: number; t: number; dist: number } {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-10) {
    return { x: ax, z: az, t: 0, dist: Math.hypot(px - ax, pz - az) };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const x = ax + t * abx;
  const z = az + t * abz;
  return { x, z, t, dist: Math.hypot(px - x, pz - z) };
}

/**
 * Builds a single connected topological graph from KONAWE_CARTOON_ROADS,
 * splitting segments at T-junctions and bridging tiny disconnected stubs.
 */
function buildRoadNetworkGraph(roads: RoadFeature[]): RoadNetworkGraph {
  const nodes: GraphNode[] = [];
  const nodeGrid = new Map<string, number>();

  const getOrCreateNode = (x: number, z: number): number => {
    const key = `${Math.round(x * 500)},${Math.round(z * 500)}`; // 2m bucket
    const existing = nodeGrid.get(key);
    if (existing !== undefined) return existing;
    const { lat, lon } = worldXZToLatLon(x, z);
    const id = nodes.length;
    nodes.push({
      id,
      x,
      z,
      lon,
      lat,
      isTrunk: false,
      trunkName: '',
      edges: [],
    });
    nodeGrid.set(key, id);
    return id;
  };

  interface RawPoly {
    roadIndex: number;
    roadId: string;
    roadName: string;
    highway: string;
    pts: WorldPoint[];
    nodeIds: number[];
  }

  const polys: RawPoly[] = [];
  roads.forEach((r, roadIndex) => {
    if (r.coords.length < 2) return;
    const pts: WorldPoint[] = [];
    const nodeIds: number[] = [];
    for (const [lon, lat] of r.coords) {
      const { x, z } = latLonToWorldXZ(lat, lon);
      const nid = getOrCreateNode(x, z);
      if (nodeIds.length === 0 || nodeIds[nodeIds.length - 1] !== nid) {
        pts.push({ x: nodes[nid].x, z: nodes[nid].z });
        nodeIds.push(nid);
      }
      if (r.highway === 'trunk') {
        nodes[nid].isTrunk = true;
        if (!nodes[nid].trunkName) nodes[nid].trunkName = r.name;
      }
    }
    if (nodeIds.length >= 2) {
      polys.push({
        roadIndex,
        roadId: r.id,
        roadName: r.name,
        highway: r.highway,
        pts,
        nodeIds,
      });
    }
  });

  // Collect splits along segments where endpoints of other polylines snap onto segment interiors (within 60m)
  const segSplits = new Map<string, Array<{ t: number; nodeId: number }>>();
  const endpointIds = new Set<number>();
  for (const p of polys) {
    endpointIds.add(p.nodeIds[0]);
    endpointIds.add(p.nodeIds[p.nodeIds.length - 1]);
  }

  for (const epId of endpointIds) {
    const ep = nodes[epId];
    let bestKey = '';
    let bestT = 0;
    let bestDist = 0.06; // 60 meters threshold

    for (let pi = 0; pi < polys.length; pi++) {
      const poly = polys[pi];
      for (let si = 0; si < poly.nodeIds.length - 1; si++) {
        const na = poly.nodeIds[si];
        const nb = poly.nodeIds[si + 1];
        if (na === epId || nb === epId) continue;
        const a = nodes[na];
        const b = nodes[nb];
        const proj = projectPointToSegment(ep.x, ep.z, a.x, a.z, b.x, b.z);
        if (proj.dist < bestDist) {
          bestDist = proj.dist;
          bestKey = `${pi}:${si}`;
          bestT = proj.t;
        }
      }
    }

    if (bestKey) {
      if (!segSplits.has(bestKey)) segSplits.set(bestKey, []);
      segSplits.get(bestKey)!.push({ t: bestT, nodeId: epId });
    }
  }

  const segments: RoadSegmentRef[] = [];
  const addEdge = (aId: number, bId: number, highway: string, roadName: string, roadIndex: number, roadId: string) => {
    if (aId === bId) return;
    const a = nodes[aId];
    const b = nodes[bId];
    const distKm = Math.hypot(b.x - a.x, b.z - a.z);
    if (distKm < 1e-6) return;
    const cost = distKm * highwayCostMultiplier(highway);
    a.edges.push({ to: bId, distKm, cost, highway, roadName });
    b.edges.push({ to: aId, distKm, cost, highway, roadName });
    if (highway === 'trunk') {
      a.isTrunk = true;
      b.isTrunk = true;
      if (!a.trunkName) a.trunkName = roadName;
      if (!b.trunkName) b.trunkName = roadName;
    }
    segments.push({
      roadIndex,
      roadId,
      roadName,
      highway,
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      nodeA: aId,
      nodeB: bId,
      lenKm: distKm,
    });
  };

  for (let pi = 0; pi < polys.length; pi++) {
    const poly = polys[pi];
    for (let si = 0; si < poly.nodeIds.length - 1; si++) {
      const na = poly.nodeIds[si];
      const nb = poly.nodeIds[si + 1];
      const splits = segSplits.get(`${pi}:${si}`);
      if (!splits || splits.length === 0) {
        addEdge(na, nb, poly.highway, poly.roadName, poly.roadIndex, poly.roadId);
      } else {
        const ordered = [...splits].sort((u, v) => u.t - v.t);
        let prevId = na;
        for (const sp of ordered) {
          addEdge(prevId, sp.nodeId, poly.highway, poly.roadName, poly.roadIndex, poly.roadId);
          prevId = sp.nodeId;
        }
        addEdge(prevId, nb, poly.highway, poly.roadName, poly.roadIndex, poly.roadId);
      }
    }
  }

  // Ensure single connected component by linking any isolated road loops/stubs via closest node pair
  const compId = new Int32Array(nodes.length).fill(-1);
  let numComps = 0;
  for (let i = 0; i < nodes.length; i++) {
    if (compId[i] !== -1) continue;
    const queue = [i];
    compId[i] = numComps;
    while (queue.length > 0) {
      const u = queue.shift()!;
      for (const e of nodes[u].edges) {
        if (compId[e.to] === -1) {
          compId[e.to] = numComps;
          queue.push(e.to);
        }
      }
    }
    numComps++;
  }

  if (numComps > 1) {
    // Find main component (the one containing trunk nodes)
    let mainComp = 0;
    for (const n of nodes) {
      if (n.isTrunk) {
        mainComp = compId[n.id];
        break;
      }
    }

    const connectedComps = new Set<number>([mainComp]);
    while (connectedComps.size < numComps) {
      let bestU = -1;
      let bestV = -1;
      let bestD = Infinity;

      for (let i = 0; i < nodes.length; i++) {
        if (!connectedComps.has(compId[i])) continue;
        for (let j = 0; j < nodes.length; j++) {
          if (connectedComps.has(compId[j])) continue;
          const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z);
          if (d < bestD) {
            bestD = d;
            bestU = i;
            bestV = j;
          }
        }
      }

      if (bestU !== -1 && bestV !== -1) {
        addEdge(bestU, bestV, 'tertiary', 'Jalan Penghubung Jaringan', -1, 'bridge-connector');
        connectedComps.add(compId[bestV]);
      } else {
        break;
      }
    }
  }

  return { nodes, segments };
}

let cachedGraph: RoadNetworkGraph | null = null;
function getRoadNetworkGraph(): RoadNetworkGraph {
  if (!cachedGraph) {
    cachedGraph = buildRoadNetworkGraph(KONAWE_CARTOON_ROADS);
  }
  return cachedGraph;
}

/**
 * Runs Dijkstra from a temporary entry point attached to `entrySeg` until reaching any `trunk` node.
 */
function findShortestPathToTrunk(
  graph: RoadNetworkGraph,
  jx: number,
  jz: number,
  entrySeg: RoadSegmentRef
): { pathPoints: WorldPoint[]; distKm: number; trunkName: string } {
  const nCount = graph.nodes.length;
  const dist = new Float64Array(nCount).fill(Infinity);
  const realDist = new Float64Array(nCount).fill(Infinity);
  const prev = new Int32Array(nCount).fill(-1);
  const visited = new Uint8Array(nCount);

  // If entry segment itself is already trunk, zero road travel needed!
  if (entrySeg.highway === 'trunk') {
    return {
      pathPoints: [{ x: jx, z: jz }],
      distKm: 0,
      trunkName: entrySeg.roadName,
    };
  }

  // Min-heap priority queue: [cost, nodeId]
  const heap: Array<[number, number]> = [];
  const pushHeap = (cost: number, id: number) => {
    heap.push([cost, id]);
    let idx = heap.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (heap[parent][0] <= heap[idx][0]) break;
      const tmp = heap[parent];
      heap[parent] = heap[idx];
      heap[idx] = tmp;
      idx = parent;
    }
  };
  const popHeap = (): [number, number] | undefined => {
    if (heap.length === 0) return undefined;
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let idx = 0;
      const len = heap.length;
      while (true) {
        let smallest = idx;
        const left = 2 * idx + 1;
        const right = 2 * idx + 2;
        if (left < len && heap[left][0] < heap[smallest][0]) smallest = left;
        if (right < len && heap[right][0] < heap[smallest][0]) smallest = right;
        if (smallest === idx) break;
        const tmp = heap[idx];
        heap[idx] = heap[smallest];
        heap[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  };

  const mult = highwayCostMultiplier(entrySeg.highway);
  const seedNode = (nid: number) => {
    const n = graph.nodes[nid];
    const d = Math.hypot(n.x - jx, n.z - jz);
    const c = d * mult;
    if (c < dist[nid]) {
      dist[nid] = c;
      realDist[nid] = d;
      pushHeap(c, nid);
    }
  };
  seedNode(entrySeg.nodeA);
  seedNode(entrySeg.nodeB);

  let targetId = -1;
  while (heap.length > 0) {
    const item = popHeap()!;
    const u = item[1];
    if (visited[u]) continue;
    visited[u] = 1;

    if (graph.nodes[u].isTrunk) {
      targetId = u;
      break;
    }

    for (const edge of graph.nodes[u].edges) {
      if (visited[edge.to]) continue;
      const alt = dist[u] + edge.cost;
      if (alt < dist[edge.to]) {
        dist[edge.to] = alt;
        realDist[edge.to] = realDist[u] + edge.distKm;
        prev[edge.to] = u;
        pushHeap(alt, edge.to);
      }
    }
  }

  if (targetId === -1) {
    return {
      pathPoints: [{ x: jx, z: jz }],
      distKm: 0,
      trunkName: entrySeg.roadName,
    };
  }

  const revNodes: number[] = [];
  let cur = targetId;
  while (cur !== -1) {
    revNodes.push(cur);
    cur = prev[cur];
  }
  revNodes.reverse();

  const pathPoints: WorldPoint[] = [{ x: jx, z: jz }];
  for (const nid of revNodes) {
    const n = graph.nodes[nid];
    const last = pathPoints[pathPoints.length - 1];
    if (Math.hypot(n.x - last.x, n.z - last.z) > 1e-4) {
      pathPoints.push({ x: n.x, z: n.z });
    }
  }

  return {
    pathPoints,
    distKm: realDist[targetId],
    trunkName: graph.nodes[targetId].trunkName || 'Jalan Arteri Nasional',
  };
}

interface FeederSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Distance from point B (closer to road) all the way to the road network */
  bDistToRoad: number;
  /** Chain of world points from B to the road network */
  bChainToRoad: WorldPoint[];
  entrySeg: RoadSegmentRef;
  entryPoint: WorldPoint;
}

/**
 * Computes optimal connected access roads and Dijkstra main-road routes for every building landmark.
 * Uses Prim-like shared feeder optimization so nearby landmarks share an optimal spur into the
 * connected road network without redundant parallel roads or excessive detours.
 */
export function computeLandmarkRoutes(landmarks: KonaweBuildingLandmark[]): LandmarkRouteInfo[] {
  const graph = getRoadNetworkGraph();
  if (graph.segments.length === 0 || landmarks.length === 0) return [];

  interface DirectBest {
    lm: KonaweBuildingLandmark;
    index: number;
    lx: number;
    lz: number;
    jx: number;
    jz: number;
    distKm: number;
    seg: RoadSegmentRef;
  }

  // 1. Find each landmark's optimal direct projection onto KONAWE_CARTOON_ROADS
  const directList: DirectBest[] = landmarks.map((lm, index) => {
    const { x: lx, z: lz } = latLonToWorldXZ(lm.lat, lm.lon);
    let bestDist = Infinity;
    let bestX = lx;
    let bestZ = lz;
    let bestSeg = graph.segments[0];

    let bestMainDist = Infinity;
    let bestMainX = lx;
    let bestMainZ = lz;
    let bestMainSeg: RoadSegmentRef | null = null;

    for (const seg of graph.segments) {
      const proj = projectPointToSegment(lx, lz, seg.ax, seg.az, seg.bx, seg.bz);
      if (proj.dist < bestDist) {
        bestDist = proj.dist;
        bestX = proj.x;
        bestZ = proj.z;
        bestSeg = seg;
      }
      if ((seg.highway === 'trunk' || seg.highway === 'primary') && proj.dist < bestMainDist) {
        bestMainDist = proj.dist;
        bestMainX = proj.x;
        bestMainZ = proj.z;
        bestMainSeg = seg;
      }
    }

    // Prefer direct trunk/primary connection if nearly as short as a minor road
    if (bestMainSeg && bestMainDist <= bestDist * 1.15 + 0.08) {
      return {
        lm,
        index,
        lx,
        lz,
        jx: bestMainX,
        jz: bestMainZ,
        distKm: bestMainDist,
        seg: bestMainSeg,
      };
    }

    return {
      lm,
      index,
      lx,
      lz,
      jx: bestX,
      jz: bestZ,
      distKm: bestDist,
      seg: bestSeg,
    };
  });

  // 2. Connect landmarks in ascending order of distance to the road network,
  //    sharing an existing feeder spur whenever it reduces new road length without >20% detour.
  const ordered = [...directList].sort((a, b) => a.distKm - b.distKm);
  const feeders: FeederSegment[] = [];
  const resultsByIndex = new Map<number, LandmarkRouteInfo>();

  for (const item of ordered) {
    let bestChain: WorldPoint[] = [
      { x: item.lx, z: item.lz },
      { x: item.jx, z: item.jz },
    ];
    let bestAccessDist = item.distKm;
    let chosenEntrySeg = item.seg;
    let chosenEntryPt: WorldPoint = { x: item.jx, z: item.jz };
    let usedSpur = false;
    let spurDist = item.distKm;

    if (item.distKm > 0.12 && feeders.length > 0) {
      let bestSpurProjDist = Infinity;
      let bestSpurTarget: {
        x: number;
        z: number;
        feeder: FeederSegment;
        t: number;
      } | null = null;

      for (const f of feeders) {
        const proj = projectPointToSegment(item.lx, item.lz, f.ax, f.az, f.bx, f.bz);
        if (proj.dist < bestSpurProjDist) {
          bestSpurProjDist = proj.dist;
          bestSpurTarget = { x: proj.x, z: proj.z, feeder: f, t: proj.t };
        }
      }

      if (bestSpurTarget) {
        const f = bestSpurTarget.feeder;
        const segSubLen = Math.hypot(f.bx - bestSpurTarget.x, f.bz - bestSpurTarget.z);
        const totalViaSpur = bestSpurProjDist + segSubLen + f.bDistToRoad;
        // Share feeder if spur link is significantly shorter than building a duplicate road and adds <=20% detour
        if (bestSpurProjDist < item.distKm * 0.82 && totalViaSpur <= item.distKm * 1.2 + 0.05) {
          usedSpur = true;
          spurDist = bestSpurProjDist;
          bestAccessDist = totalViaSpur;
          chosenEntrySeg = f.entrySeg;
          chosenEntryPt = f.entryPoint;
          bestChain = [
            { x: item.lx, z: item.lz },
            { x: bestSpurTarget.x, z: bestSpurTarget.z },
            ...f.bChainToRoad,
          ];
        }
      }
    }

    if (!usedSpur) {
      feeders.push({
        ax: item.lx,
        az: item.lz,
        bx: item.jx,
        bz: item.jz,
        bDistToRoad: 0,
        bChainToRoad: [{ x: item.jx, z: item.jz }],
        entrySeg: item.seg,
        entryPoint: { x: item.jx, z: item.jz },
      });
    } else {
      const spurEnd = bestChain[1];
      const chainFromEnd = bestChain.slice(1);
      feeders.push({
        ax: item.lx,
        az: item.lz,
        bx: spurEnd.x,
        bz: spurEnd.z,
        bDistToRoad: bestAccessDist - spurDist,
        bChainToRoad: chainFromEnd,
        entrySeg: chosenEntrySeg,
        entryPoint: chosenEntryPt,
      });
    }

    // Deduplicate consecutive identical points in accessWorldPoints
    const cleanAccessPts: WorldPoint[] = [];
    for (const pt of bestChain) {
      const prev = cleanAccessPts[cleanAccessPts.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.z - prev.z) > 1e-4) {
        cleanAccessPts.push(pt);
      }
    }
    if (cleanAccessPts.length === 1) {
      cleanAccessPts.push({ x: item.jx, z: item.jz });
    }

    // Compute Dijkstra optimal route from the road entry point all the way to Jalan Utama (trunk)
    const trunkPath = findShortestPathToTrunk(
      graph,
      chosenEntryPt.x,
      chosenEntryPt.z,
      chosenEntrySeg
    );

    const optimalWorldPts: WorldPoint[] = [...cleanAccessPts];
    for (let k = 1; k < trunkPath.pathPoints.length; k++) {
      const pt = trunkPath.pathPoints[k];
      const prev = optimalWorldPts[optimalWorldPts.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.z - prev.z) > 1e-4) {
        optimalWorldPts.push(pt);
      }
    }

    // Compute exact access segment polyline (only the new feeder segment from landmark to its anchor)
    const immediateAccessPts = [cleanAccessPts[0], cleanAccessPts[1] ?? cleanAccessPts[0]];
    const accessCoords: [number, number][] = immediateAccessPts.map((pt) => {
      const { lat, lon } = worldXZToLatLon(pt.x, pt.z);
      return [lon, lat];
    });

    const optimalMainRouteCoords: [number, number][] = optimalWorldPts.map((pt) => {
      const { lat, lon } = worldXZToLatLon(pt.x, pt.z);
      return [lon, lat];
    });

    resultsByIndex.set(item.index, {
      label: item.lm.label,
      accessCoords,
      accessWorldPoints: immediateAccessPts,
      accessDistKm: Number(bestAccessDist.toFixed(2)),
      optimalMainRouteCoords,
      optimalMainRouteWorldPoints: optimalWorldPts,
      optimalMainRouteDistKm: Number((bestAccessDist + trunkPath.distKm).toFixed(2)),
      entryRoadName: chosenEntrySeg.roadName,
      entryHighway: chosenEntrySeg.highway,
      targetTrunkName: trunkPath.trunkName,
    });
  }

  return landmarks.map((_, idx) => resultsByIndex.get(idx)!);
}
