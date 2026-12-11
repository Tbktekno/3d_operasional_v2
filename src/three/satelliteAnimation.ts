import * as THREE from 'three';
import { GOOGLE_EARTH_SOURCE } from '../data/konaweGeoData';
import { latLonToWorldXZ } from '../utils/geoProjection';

export type AnimationPresetId = 'flythrough' | 'reveal2d3d' | 'orbit360';

export interface AnimationPresetMeta {
  id: AnimationPresetId;
  label: string;
  durationSec: number;
}

export const ANIMATION_PRESETS: Record<AnimationPresetId, AnimationPresetMeta> = {
  flythrough: {
    id: 'flythrough',
    label: 'Terbang Lintas',
    durationSec: 24,
  },
  reveal2d3d: {
    id: 'reveal2d3d',
    label: 'Reveal 2D ke 3D',
    durationSec: 14,
  },
  orbit360: {
    id: 'orbit360',
    label: 'Orbit 360°',
    durationSec: 18,
  },
};

export interface AnimationPlaybackState {
  playing: boolean;
  preset: AnimationPresetId;
  progress: number; // 0..1
  speed: number; // 0.5 | 1 | 2
  shotLabel: string;
}

interface KeyframeSpec {
  t: number;
  lat: number;
  lon: number;
  distanceKm: number;
  headingDeg: number;
  pitchDeg: number; // elevation angle above horizon (90 = top-down 2D nadir)
  fovDeg: number;
  sunAzimuthDeg: number;
  label: string;
}

const FLYTHROUGH_KEYS: KeyframeSpec[] = [
  {
    t: 0.0,
    lat: GOOGLE_EARTH_SOURCE.centerLat,
    lon: GOOGLE_EARTH_SOURCE.centerLon,
    distanceKm: 98,
    headingDeg: 0,
    pitchDeg: 85,
    fovDeg: 34,
    sunAzimuthDeg: 215,
    label: 'Tampak Atas Satelit 2D',
  },
  {
    t: 0.18,
    lat: -3.81705,
    lon: 122.04453,
    distanceKm: 36,
    headingDeg: 325,
    pitchDeg: 32,
    fovDeg: 36,
    sunAzimuthDeg: 230,
    label: 'Transisi 3D Target Konawe',
  },
  {
    t: 0.36,
    lat: -3.85323,
    lon: 122.04392,
    distanceKm: 11.5,
    headingDeg: 352,
    pitchDeg: 27,
    fovDeg: 38,
    sunAzimuthDeg: 248,
    label: 'Kota Unaaha',
  },
  {
    t: 0.54,
    lat: -3.7916,
    lon: 121.9708,
    distanceKm: 13.5,
    headingDeg: 38,
    pitchDeg: 30,
    fovDeg: 37,
    sunAzimuthDeg: 265,
    label: 'Bendungan Ameroro',
  },
  {
    t: 0.72,
    lat: -3.9135,
    lon: 122.3622,
    distanceKm: 22,
    headingDeg: 295,
    pitchDeg: 28,
    fovDeg: 38,
    sunAzimuthDeg: 285,
    label: 'Morosi & Pesisir Timur',
  },
  {
    t: 0.87,
    lat: -3.9045,
    lon: 122.5835,
    distanceKm: 15,
    headingDeg: 255,
    pitchDeg: 26,
    fovDeg: 37,
    sunAzimuthDeg: 305,
    label: 'Pantai Toronipa',
  },
  {
    t: 1.0,
    lat: GOOGLE_EARTH_SOURCE.centerLat,
    lon: GOOGLE_EARTH_SOURCE.centerLon,
    distanceKm: 84,
    headingDeg: 325,
    pitchDeg: 45,
    fovDeg: 35,
    sunAzimuthDeg: 325,
    label: 'Panorama Kabupaten Konawe',
  },
];

const REVEAL_KEYS: KeyframeSpec[] = [
  {
    t: 0.0,
    lat: -3.835,
    lon: 122.06,
    distanceKm: 92,
    headingDeg: 0,
    pitchDeg: 86,
    fovDeg: 34,
    sunAzimuthDeg: 210,
    label: 'Peta Datar Satelit 2D',
  },
  {
    t: 0.35,
    lat: -3.845,
    lon: 122.05,
    distanceKm: 28,
    headingDeg: 340,
    pitchDeg: 38,
    fovDeg: 36,
    sunAzimuthDeg: 235,
    label: 'Turun ke Sudut Udara',
  },
  {
    t: 0.72,
    lat: -3.85323,
    lon: 122.04392,
    distanceKm: 13,
    headingDeg: 18,
    pitchDeg: 24,
    fovDeg: 38,
    sunAzimuthDeg: 260,
    label: 'Sapuan Lembah Unaaha',
  },
  {
    t: 1.0,
    lat: -3.81705,
    lon: 122.04453,
    distanceKm: 44,
    headingDeg: 45,
    pitchDeg: 34,
    fovDeg: 35,
    sunAzimuthDeg: 285,
    label: 'Tarik Mundur Panorama',
  },
];

function keyframeToWorld(k: KeyframeSpec): { cam: THREE.Vector3; target: THREE.Vector3 } {
  const { x, z } = latLonToWorldXZ(k.lat, k.lon);
  const hRad = THREE.MathUtils.degToRad(k.headingDeg);
  const pRad = THREE.MathUtils.degToRad(Math.max(10, Math.min(89, k.pitchDeg)));
  const cam = new THREE.Vector3(
    x - Math.sin(hRad) * Math.cos(pRad) * k.distanceKm,
    Math.sin(pRad) * k.distanceKm,
    z + Math.cos(hRad) * Math.cos(pRad) * k.distanceKm
  );
  const target = new THREE.Vector3(x, 0, z);
  return { cam, target };
}

function buildSplineRig(keys: KeyframeSpec[]) {
  const camPts: THREE.Vector3[] = [];
  const tgtPts: THREE.Vector3[] = [];
  for (const k of keys) {
    const { cam, target } = keyframeToWorld(k);
    camPts.push(cam);
    tgtPts.push(target);
  }
  return {
    keys,
    camCurve: new THREE.CatmullRomCurve3(camPts, false, 'centripetal', 0.5),
    targetCurve: new THREE.CatmullRomCurve3(tgtPts, false, 'centripetal', 0.5),
  };
}

const FLYTHROUGH_RIG = buildSplineRig(FLYTHROUGH_KEYS);
const REVEAL_RIG = buildSplineRig(REVEAL_KEYS);

function smoothstep01(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

function interpolateScalarTracks(
  keys: KeyframeSpec[],
  t: number
): { fov: number; sunAzimuthDeg: number; label: string } {
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (clamped >= a.t && clamped <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const localT = smoothstep01((clamped - a.t) / span);
      return {
        fov: THREE.MathUtils.lerp(a.fovDeg, b.fovDeg, localT),
        sunAzimuthDeg: THREE.MathUtils.lerp(a.sunAzimuthDeg, b.sunAzimuthDeg, localT),
        label: localT < 0.6 ? a.label : b.label,
      };
    }
  }
  const last = keys[keys.length - 1];
  return { fov: last.fovDeg, sunAzimuthDeg: last.sunAzimuthDeg, label: last.label };
}

export interface EvaluatedCameraFrame {
  fov: number;
  sunAzimuthDeg: number;
  shotLabel: string;
}

/**
 * Evaluates a Catmull-Rom spline camera frame directly into caller-owned
 * Vector3 buffers (zero per-frame GC allocations).
 */
export function evaluateSatelliteCameraKeyframe(
  preset: AnimationPresetId,
  progress: number,
  outCamPos: THREE.Vector3,
  outTargetPos: THREE.Vector3
): EvaluatedCameraFrame {
  const t = Math.max(0, Math.min(1, progress));

  if (preset === 'orbit360') {
    const { x, z } = latLonToWorldXZ(
      GOOGLE_EARTH_SOURCE.centerLat,
      GOOGLE_EARTH_SOURCE.centerLon
    );
    const angle = THREE.MathUtils.degToRad(325) + t * Math.PI * 2;
    const dist = 52 + Math.sin(t * Math.PI * 2) * 8;
    const pitch = THREE.MathUtils.degToRad(32 + Math.sin(t * Math.PI * 4) * 5);

    outTargetPos.set(x, 0, z);
    outCamPos.set(
      x - Math.sin(angle) * Math.cos(pitch) * dist,
      Math.sin(pitch) * dist,
      z + Math.cos(angle) * Math.cos(pitch) * dist
    );

    const deg = Math.round(((325 + t * 360) % 360 + 360) % 360);
    return {
      fov: 35 + Math.sin(t * Math.PI * 2) * 2.5,
      sunAzimuthDeg: 210 + t * 140,
      shotLabel: `Orbit 360° (${deg}°)`,
    };
  }

  const rig = preset === 'reveal2d3d' ? REVEAL_RIG : FLYTHROUGH_RIG;
  const eased = preset === 'reveal2d3d' ? smoothstep01(t) : t;
  rig.camCurve.getPointAt(eased, outCamPos);
  rig.targetCurve.getPointAt(eased, outTargetPos);

  const scalars = interpolateScalarTracks(rig.keys, t);
  return {
    fov: scalars.fov,
    sunAzimuthDeg: scalars.sunAzimuthDeg,
    shotLabel: scalars.label,
  };
}

/**
 * Returns sampled ground points [x, z] for the flythrough path so both 3D & 2D can show subtle route context.
 */
export function getFlythroughGroundWaypoints(): Array<{ lat: number; lon: number; label: string }> {
  return FLYTHROUGH_KEYS.slice(1, -1).map((k) => ({
    lat: k.lat,
    lon: k.lon,
    label: k.label,
  }));
}

/**
 * Evaluates a synchronized 2D Leaflet center & zoom waypoint for 2D animation playback.
 */
export function evaluateLeaflet2DWaypoint(
  preset: AnimationPresetId,
  progress: number
): { lat: number; lon: number; distanceKm: number; fovDeg: number; shotLabel: string } {
  const t = Math.max(0, Math.min(1, progress));

  if (preset === 'orbit360') {
    const angle = t * Math.PI * 2;
    const lat = GOOGLE_EARTH_SOURCE.centerLat + Math.sin(angle) * 0.08;
    const lon = GOOGLE_EARTH_SOURCE.centerLon + Math.cos(angle) * 0.1;
    const deg = Math.round((t * 360) % 360);
    return {
      lat,
      lon,
      distanceKm: 56 + Math.sin(angle) * 14,
      fovDeg: 35,
      shotLabel: `Sapuan 2D (${deg}°)`,
    };
  }

  const keys = preset === 'reveal2d3d' ? REVEAL_KEYS : FLYTHROUGH_KEYS;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const localT = smoothstep01((t - a.t) / span);
      return {
        lat: THREE.MathUtils.lerp(a.lat, b.lat, localT),
        lon: THREE.MathUtils.lerp(a.lon, b.lon, localT),
        distanceKm: THREE.MathUtils.lerp(a.distanceKm, b.distanceKm, localT),
        fovDeg: THREE.MathUtils.lerp(a.fovDeg, b.fovDeg, localT),
        shotLabel: localT < 0.6 ? a.label : b.label,
      };
    }
  }
  const last = keys[keys.length - 1];
  return {
    lat: last.lat,
    lon: last.lon,
    distanceKm: last.distanceKm,
    fovDeg: last.fovDeg,
    shotLabel: last.label,
  };
}
