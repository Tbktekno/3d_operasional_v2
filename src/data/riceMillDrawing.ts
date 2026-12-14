/**
 * Rice Mill (Pabrik Penggilingan Padi) landmark proportions.
 *
 * Single source of truth for both renderers:
 *  - 2D Leaflet marker (src/components/LeafletMapView.tsx)
 *  - 3D cartoon building (src/three/KonaweViewport.tsx)
 *
 * Coordinates are authored in "drawing units" on a 28 x 28 grid — the exact
 * canvas of the 2D landmark icon. The 3D viewport converts these units to
 * world units (1 world unit = 1 km) so the 3D model and the 2D icon always
 * share the same silhouette and proportions.
 *
 * Silhouette (front elevation, drawing units):
 *   - husk-burner chimney with two steam puffs on the left
 *   - cream hulling hall with a terracotta gable roof + ridge monitor
 *   - diagonal grain auger chute linking the monitor to the paddy silo
 *   - tall metallic paddy silo with a golden conical cap on the right
 *   - green fascia board, loading bay door with roller slats, stacked sacks
 */

export interface RiceMillDrawingRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const RICE_MILL_VIEW_SIZE = 28;

export const RICE_MILL_DRAWING = {
  /** Ground line of the front elevation (bottom of the concrete plinth). */
  baselineY: 24.2,

  /** Concrete yard plinth the whole complex stands on. */
  plinth: { x: 2.6, y: 21.8, w: 22.6, h: 2.4 },

  /** Cream hulling hall walls. */
  hall: { x: 2.6, y: 12.6, w: 16.4, h: 11.4 },

  /** Terracotta gable roof: left eave -> ridge apex -> right eave. */
  roof: { left: 1.8, eaveY: 13.0, apexX: 10.7, apexY: 7.8, right: 19.6 },

  /** Raised ridge monitor / skylight straddling the roof line. */
  monitor: { x: 8.2, y: 6.8, w: 5.6, h: 2.4 },

  /** Forest-green fascia board with the mill signboard. */
  sign: { x: 4.4, y: 13.6, w: 12.8, h: 2.6 },

  /** Slim green awning above the loading bay. */
  awning: { x: 5.2, y: 16.4, w: 8.0, h: 0.9 },

  /** Loading bay roller door. */
  door: { x: 5.6, y: 17.2, w: 7.2, h: 6.6 },

  /** Horizontal roller-shirt slat lines on the loading door. */
  doorSlatYs: [19.3, 21.4],

  /** Metallic paddy storage silo + golden conical cap. */
  silo: {
    x: 19.0,
    y: 10.2,
    w: 6.2,
    h: 13.8,
    cap: { left: 18.2, baseY: 10.5, apexX: 22.1, apexY: 5.8, right: 26.0 },
  },

  /** Husk-burner chimney with an amber safety band near the top. */
  chimney: { x: 4.0, y: 4.2, w: 2.8, h: 7.6, bandY: 5.3, bandH: 1.5 },

  /** Steam puffs above the chimney. */
  steam: [
    { x: 5.2, y: 2.6, r: 1.4 },
    { x: 7.4, y: 1.8, r: 1.1 },
  ],

  /** Diagonal grain auger chute from the ridge monitor to the silo. */
  chute: { x1: 14.5, y1: 8.8, x2: 21.5, y2: 11.2 },

  /** Stacked golden paddy sacks beside the loading bay. */
  sacks: [
    { x: 15.8, y: 21.9, rx: 1.7, ry: 1.1 },
    { x: 15.8, y: 20.2, rx: 1.4, ry: 0.95 },
  ],
} as const;

export const RICE_MILL_WORLD = {
  /** Overall plinth footprint width in world units (1 unit = 1 km). */
  footprintWidth: 1.02,

  /** Depth (Z) of each volumetric part, world units. */
  depth: { plinth: 0.7, hall: 0.5, roof: 0.58, monitor: 0.16 },

  /** Z offsets that give the complex a believable front/back layout. */
  zOffset: { chimney: -0.12, silo: -0.1, chute: -0.06, sacks: 0.275 },
} as const;

/** Horizontal centre of the drawing plinth (the icon's anchor line). */
export const RICE_MILL_DRAWING_CENTER_X =
  RICE_MILL_DRAWING.plinth.x + RICE_MILL_DRAWING.plinth.w / 2;

/** Drawing-unit -> world-unit scale derived from the shared footprint width. */
export const RICE_MILL_DRAWING_TO_WORLD =
  RICE_MILL_WORLD.footprintWidth / RICE_MILL_DRAWING.plinth.w;

/** Converts a drawing X (0..28) to a world X centred on the plinth. */
export function riceMillDrawingToWorldX(drawX: number): number {
  return (drawX - RICE_MILL_DRAWING_CENTER_X) * RICE_MILL_DRAWING_TO_WORLD;
}

/** Converts a drawing Y (0..28, downwards) to a world Y (upwards, ground = 0). */
export function riceMillDrawingToWorldY(drawY: number): number {
  return (RICE_MILL_DRAWING.baselineY - drawY) * RICE_MILL_DRAWING_TO_WORLD;
}
