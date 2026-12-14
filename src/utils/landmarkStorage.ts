import {
  INITIAL_LANDMARK_UPDATED_AT,
  INITIAL_LOCKED_LANDMARK_LABELS,
  KONAWE_LANDMARKS,
  type KonaweBuildingLandmark,
} from '../data/konaweLandmarks';

export const LANDMARK_POSITIONS_KEY = 'konawe_landmark_positions_v1';
export const LANDMARK_LOCKED_KEY = 'konawe_landmark_locked_v1';
export const LANDMARK_DEFAULT_SNAPSHOT_KEY = 'konawe_landmark_default_v1';

export type LandmarkPositionMap = Record<string, { lat: number; lon: number }>;

export interface LandmarkDefaultSnapshot {
  updatedAt: string;
  lockedLabels: string[];
  landmarks: KonaweBuildingLandmark[];
}

export function loadSavedLandmarkPositions(): LandmarkPositionMap {
  try {
    const raw = localStorage.getItem(LANDMARK_POSITIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed as LandmarkPositionMap;
      }
    }
    const defRaw = localStorage.getItem(LANDMARK_DEFAULT_SNAPSHOT_KEY);
    if (defRaw) {
      const snap = JSON.parse(defRaw) as Partial<LandmarkDefaultSnapshot>;
      if (Array.isArray(snap.landmarks)) {
        const map: LandmarkPositionMap = {};
        for (const lm of snap.landmarks) {
          if (lm && typeof lm.label === 'string' && Number.isFinite(lm.lat) && Number.isFinite(lm.lon)) {
            map[lm.label] = { lat: lm.lat, lon: lm.lon };
          }
        }
        return map;
      }
    }
    return {};
  } catch {
    return {};
  }
}

export function loadSavedLockedLabels(): string[] {
  try {
    const raw = localStorage.getItem(LANDMARK_LOCKED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(new Set(parsed.filter((x): x is string => typeof x === 'string')));
      }
    }
    const defRaw = localStorage.getItem(LANDMARK_DEFAULT_SNAPSHOT_KEY);
    if (defRaw) {
      const snap = JSON.parse(defRaw) as Partial<LandmarkDefaultSnapshot>;
      if (Array.isArray(snap.lockedLabels)) {
        return Array.from(new Set(snap.lockedLabels.filter((x): x is string => typeof x === 'string')));
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [...INITIAL_LOCKED_LANDMARK_LABELS];
}

export function getLocalSnapshotUpdatedAt(): string {
  try {
    const defRaw = localStorage.getItem(LANDMARK_DEFAULT_SNAPSHOT_KEY);
    if (defRaw) {
      const snap = JSON.parse(defRaw) as Partial<LandmarkDefaultSnapshot>;
      if (typeof snap.updatedAt === 'string') return snap.updatedAt;
    }
  } catch {
    // Ignore
  }
  return INITIAL_LANDMARK_UPDATED_AT;
}

export function persistLiveLandmarkState(
  positions: LandmarkPositionMap,
  lockedLabels: string[]
): void {
  try {
    localStorage.setItem(LANDMARK_POSITIONS_KEY, JSON.stringify(positions));
    localStorage.setItem(LANDMARK_LOCKED_KEY, JSON.stringify(lockedLabels));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildLandmarksSnapshot(
  landmarks: KonaweBuildingLandmark[],
  lockedLabels: string[]
): LandmarkDefaultSnapshot {
  return {
    updatedAt: new Date().toISOString(),
    lockedLabels: Array.from(new Set(lockedLabels)),
    landmarks: landmarks.map((lm) => ({
      label: lm.label,
      buildingType: lm.buildingType,
      lat: Number(lm.lat.toFixed(7)),
      lon: Number(lm.lon.toFixed(7)),
    })),
  };
}

export async function saveLandmarksAsDefault(
  landmarks: KonaweBuildingLandmark[],
  lockedLabels: string[]
): Promise<{ ok: boolean; savedToServer: boolean; updatedAt: string }> {
  const snapshot = buildLandmarksSnapshot(landmarks, lockedLabels);
  const posMap: LandmarkPositionMap = {};
  for (const lm of snapshot.landmarks) {
    posMap[lm.label] = { lat: lm.lat, lon: lm.lon };
  }

  try {
    localStorage.setItem(LANDMARK_DEFAULT_SNAPSHOT_KEY, JSON.stringify(snapshot));
    localStorage.setItem(LANDMARK_POSITIONS_KEY, JSON.stringify(posMap));
    localStorage.setItem(LANDMARK_LOCKED_KEY, JSON.stringify(snapshot.lockedLabels));
  } catch {
    // Ignore storage errors
  }

  try {
    const res = await fetch('/api/landmarks-default', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    });
    if (res.ok) {
      return { ok: true, savedToServer: true, updatedAt: snapshot.updatedAt };
    }
  } catch {
    // Fallback cleanly to local persistence if backend API unavailable
  }

  return { ok: true, savedToServer: false, updatedAt: snapshot.updatedAt };
}

export async function fetchServerLandmarksDefault(): Promise<LandmarkDefaultSnapshot | null> {
  try {
    const res = await fetch('/api/landmarks-default', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<LandmarkDefaultSnapshot>;
    if (!Array.isArray(data.landmarks) || data.landmarks.length === 0) return null;
    return {
      updatedAt:
        typeof data.updatedAt === 'string' ? data.updatedAt : INITIAL_LANDMARK_UPDATED_AT,
      lockedLabels: Array.isArray(data.lockedLabels)
        ? data.lockedLabels.filter((x): x is string => typeof x === 'string')
        : [],
      landmarks: data.landmarks.map((lm) => ({
        label: lm.label,
        buildingType:
          lm.buildingType === 'office' ||
          lm.buildingType === 'warehouse' ||
          lm.buildingType === 'bulog'
            ? lm.buildingType
            : 'mill',
        lat: Number(lm.lat),
        lon: Number(lm.lon),
      })),
    };
  } catch {
    return null;
  }
}

export function formatLandmarksAsJsonString(
  landmarks: KonaweBuildingLandmark[],
  lockedLabels: string[]
): string {
  const lockedSet = new Set(lockedLabels);
  const payload = {
    updatedAt: new Date().toISOString(),
    totalLandmarks: landmarks.length,
    lockedCount: lockedLabels.length,
    lockedLabels: Array.from(lockedSet),
    landmarks: landmarks.map((lm) => ({
      label: lm.label,
      buildingType: lm.buildingType,
      lat: Number(lm.lat.toFixed(7)),
      lon: Number(lm.lon.toFixed(7)),
      locked: lockedSet.has(lm.label),
    })),
  };
  return JSON.stringify(payload, null, 2) + '\n';
}

export function formatLandmarksAsTxtString(
  landmarks: KonaweBuildingLandmark[],
  lockedLabels: string[]
): string {
  const lockedSet = new Set(lockedLabels);
  const lines: string[] = [
    '# DATA POSISI DEFAULT LANDMARK KABUPATEN KONAWE',
    `# Tanggal Simpan: ${new Date().toISOString()}`,
    `# Terkunci: ${lockedLabels.length}/${landmarks.length}`,
    '# Format: NO | NAMA_LANDMARK | TIPE | LATITUDE | LONGITUDE | STATUS',
    '',
  ];

  landmarks.forEach((lm, idx) => {
    const no = String(idx + 1).padStart(2, '0');
    const status = lockedSet.has(lm.label) ? 'TERKUNCI' : 'TERBUKA';
    lines.push(
      `${no} | ${lm.label} | ${lm.buildingType} | ${lm.lat.toFixed(7)} | ${lm.lon.toFixed(7)} | ${status}`
    );
  });

  return lines.join('\n') + '\n';
}

function triggerFileDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadLandmarksJson(
  landmarks: KonaweBuildingLandmark[],
  lockedLabels: string[]
): void {
  const content = formatLandmarksAsJsonString(landmarks, lockedLabels);
  triggerFileDownload(content, 'posisi-landmark-konawe.json', 'application/json;charset=utf-8');
}

export function downloadLandmarksTxt(
  landmarks: KonaweBuildingLandmark[],
  lockedLabels: string[]
): void {
  const content = formatLandmarksAsTxtString(landmarks, lockedLabels);
  triggerFileDownload(content, 'posisi-landmark-konawe.txt', 'text/plain;charset=utf-8');
}

export function parseLandmarksFileText(
  content: string,
  baseLandmarks: KonaweBuildingLandmark[] = KONAWE_LANDMARKS
): { positions: LandmarkPositionMap; lockedLabels: string[]; matchedCount: number } {
  const validByLabel = new Map(baseLandmarks.map((l) => [l.label, l]));
  const positions: LandmarkPositionMap = {};
  const lockedSet = new Set<string>();
  let matchedCount = 0;

  const trimmed = content.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed) as
      | Array<{ label?: string; lat?: number; lon?: number; locked?: boolean }>
      | {
          lockedLabels?: string[];
          landmarks?: Array<{ label?: string; lat?: number; lon?: number; locked?: boolean }>;
        };

    const items = Array.isArray(parsed) ? parsed : parsed.landmarks;
    if (!Array.isArray(items)) {
      throw new Error('Format JSON tidak valid.');
    }
    if (!Array.isArray(parsed) && Array.isArray(parsed.lockedLabels)) {
      for (const lbl of parsed.lockedLabels) {
        if (typeof lbl === 'string' && validByLabel.has(lbl)) {
          lockedSet.add(lbl);
        }
      }
    }
    for (const item of items) {
      if (
        item &&
        typeof item.label === 'string' &&
        validByLabel.has(item.label) &&
        typeof item.lat === 'number' &&
        Number.isFinite(item.lat) &&
        typeof item.lon === 'number' &&
        Number.isFinite(item.lon)
      ) {
        positions[item.label] = {
          lat: Number(item.lat.toFixed(7)),
          lon: Number(item.lon.toFixed(7)),
        };
        if (item.locked === true) {
          lockedSet.add(item.label);
        }
        matchedCount++;
      }
    }
    return { positions, lockedLabels: Array.from(lockedSet), matchedCount };
  }

  // Parse pipe-separated or CSV TXT format
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (line.includes('|')) {
      const parts = line.split('|').map((p) => p.trim());
      // Support: NO | NAMA | TIPE | LAT | LON | STATUS  OR  NAMA | LAT | LON | STATUS
      let label = '';
      let latStr = '';
      let lonStr = '';
      let statusStr = '';
      if (parts.length >= 5 && /^\d+$/.test(parts[0])) {
        label = parts[1];
        latStr = parts[3];
        lonStr = parts[4];
        statusStr = parts[5] ?? '';
      } else if (parts.length >= 3) {
        label = parts[0];
        latStr = parts[1];
        lonStr = parts[2];
        statusStr = parts[3] ?? '';
      }
      const lat = Number(latStr);
      const lon = Number(lonStr);
      if (label && validByLabel.has(label) && Number.isFinite(lat) && Number.isFinite(lon)) {
        positions[label] = { lat: Number(lat.toFixed(7)), lon: Number(lon.toFixed(7)) };
        if (/TERKUNCI|LOCKED|TRUE|1/i.test(statusStr)) {
          lockedSet.add(label);
        }
        matchedCount++;
      }
    }
  }

  if (matchedCount === 0) {
    throw new Error('Tidak ditemukan data koordinat landmark yang valid pada file.');
  }

  return { positions, lockedLabels: Array.from(lockedSet), matchedCount };
}
