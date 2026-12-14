import type { KonaweBuildingLandmark } from '../../data/konaweLandmarks';
import { createKompleks3D, type Kompleks3DInstance } from './gudang_srg_pemda';

/**
 * Detail-page registry for warehouse complexes.
 *
 * Every warehouse landmark can own a hand-built 3D complex. The map keeps its
 * lightweight marker, while clicking the marker opens the dedicated scene
 * registered here. Warehouses without an entry keep the generic landscape
 * fallback so the page never breaks when a new landmark is added.
 */

export interface WarehousePlotArea {
  /** Width of the existing landmark footprint on the east-west axis (metres). */
  widthM: number;
  /** Depth of the existing landmark footprint on the north-south axis (metres). */
  depthM: number;
  /** How the footprint was measured, shown on the scene info card. */
  reference: string;
}

export interface WarehouseSceneBuildContext {
  maxAnisotropy: number;
  isSoftwareGl: boolean;
}

export interface WarehouseSceneDefinition {
  /** Stable id for the registered scene. */
  id: string;
  /** Exact `label` from `KONAWE_LANDMARKS` that opens this scene. */
  landmarkLabel: string;
  /** Human-friendly complex name. */
  displayName: string;
  /** Short category shown under the title. */
  category: string;
  /** One-paragraph description for the info panel. */
  description: string;
  /** Existing landmark footprint, used to size the ground plot and 3D complex. */
  area: WarehousePlotArea;
  /**
   * Share of the plot footprint the modelled complex may occupy (0..1).
   * Keeps a visible yard margin around the buildings, like the real parcel.
   */
  plotFill: number;
  /** Rotation of the complex in radians around the Y axis. */
  rotationY: number;
  /**
   * Optional placement offset in metres from the plot centre. Used when the
   * real compound sits off-centre inside its parcel (e.g. warehouse on the
   * west edge with the loading yard on the east).
   */
  offsetX?: number;
  offsetZ?: number;
  /**
   * Main gate position in the complex's own units. The page aligns the
   * driveway with this point so the entrance never misses the access road.
   */
  entrance?: { x: number; z: number };
  /** Builds a fresh disposable complex instance for the scene. */
  build: (context: WarehouseSceneBuildContext) => Kompleks3DInstance;
}

export const WAREHOUSE_SCENE_DEFINITIONS: WarehouseSceneDefinition[] = [
  {
    id: 'srg-pemda-konawe',
    landmarkLabel: 'SRG PEMDA KONAWE',
    displayName: 'Kompleks SRG Pemda Konawe',
    category: 'Gudang Beras · Bulog',
    description:
      'Kompleks penyimpanan gabah dan beras milik pemerintah daerah: gudang utama, lantai jemur padi, rumah dinas, paviliun timbang, gerbang, serta truk pengangkut.',
    area: {
      widthM: 92,
      depthM: 62,
      reference: 'Footprint landmark pada citra satelit Esri World Imagery (zoom 18)',
    },
    plotFill: 0.88,
    rotationY: 0,
    offsetX: -7,
    offsetZ: 0,
    entrance: { x: 2.25, z: 22.9 },
    build: ({ maxAnisotropy, isSoftwareGl }) =>
      createKompleks3D({
        maxAnisotropy,
        isSoftwareGl,
        includeOuterGround: false,
        initialGateOpen: true,
        initialDoorsOpen: false,
        initialPaddyVisible: true,
      }),
  },
];

const normalizeLandmarkLabel = (label: string): string => label.trim().toUpperCase();

const DEFINITIONS_BY_LABEL = new Map(
  WAREHOUSE_SCENE_DEFINITIONS.map((definition) => [
    normalizeLandmarkLabel(definition.landmarkLabel),
    definition,
  ]),
);

export function getWarehouseSceneDefinition(
  landmark: Pick<KonaweBuildingLandmark, 'label'> | string | null | undefined,
): WarehouseSceneDefinition | null {
  if (!landmark) return null;
  const label = typeof landmark === 'string' ? landmark : landmark.label;
  return DEFINITIONS_BY_LABEL.get(normalizeLandmarkLabel(label)) ?? null;
}

export function getWarehousePlotAreaM2(area: WarehousePlotArea): number {
  return area.widthM * area.depthM;
}

export function formatMeters(value: number): string {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(value);
}
