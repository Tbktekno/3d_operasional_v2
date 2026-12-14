import type { GeoPoi } from './konaweGeoData';
import defaultLandmarkData from './konaweLandmarksDefault.json';

export type LandmarkBuildingType = 'mill' | 'warehouse' | 'office' | 'bulog';

export interface KonaweBuildingLandmark {
  label: string;
  buildingType: LandmarkBuildingType;
  lat: number;
  lon: number;
}

export const INITIAL_LOCKED_LANDMARK_LABELS: string[] = Array.isArray(
  defaultLandmarkData.lockedLabels
)
  ? [...defaultLandmarkData.lockedLabels]
  : [];

export const INITIAL_LANDMARK_UPDATED_AT: string =
  typeof defaultLandmarkData.updatedAt === 'string'
    ? defaultLandmarkData.updatedAt
    : '2026-12-13T00:00:00.000Z';

export const KONAWE_LANDMARKS: KonaweBuildingLandmark[] = (
  defaultLandmarkData.landmarks as Array<{
    label: string;
    buildingType: string;
    lat: number;
    lon: number;
  }>
).map((lm) => ({
  label: lm.label,
  buildingType:
    lm.buildingType === 'office' || lm.buildingType === 'warehouse' || lm.buildingType === 'bulog'
      ? lm.buildingType
      : 'mill',
  lat: lm.lat,
  lon: lm.lon,
}));

export function landmarkToGeoPoi(lm: KonaweBuildingLandmark): GeoPoi {
  return {
    label: lm.label,
    kind:
      lm.buildingType === 'office'
        ? 'building-office'
        : lm.buildingType === 'warehouse'
        ? 'building-warehouse'
        : lm.buildingType === 'bulog'
        ? 'building-bulog'
        : 'building-mill',
    lat: lm.lat,
    lon: lm.lon,
    ele: 38,
  };
}
