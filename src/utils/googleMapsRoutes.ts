import type { KonaweBuildingLandmark } from '../data/konaweLandmarks';
import type { RoadFeature } from '../data/konaweRoads';
import { latLonToWorldXZ } from './geoProjection';
import type { WorldPoint } from './landmarkRouting';

export type GoogleTravelMode = 'DRIVING' | 'WALKING';

export const GMP_ATTRIBUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

// Service Specific Terms §20.3: Routes API lat/lng polylines may be cached temporarily for up to 30 consecutive calendar days.
const GOOGLE_ROUTE_CACHE_KEY = 'konawe_gmp_routes_v1';
const ROUTE_CACHE_TTL_MS = 29 * 24 * 60 * 60 * 1000; // 29 days (< 30 days)

export interface LandmarkPairMetric {
  originLabel: string;
  destinationLabel: string;
  originCoordsKey: string;
  destinationCoordsKey: string;
  travelMode: GoogleTravelMode;
  condition: string;
  distanceMeters: number | null;
  durationMillis: number | null;
}

export interface GoogleRoutePathResult {
  originLabel: string;
  destinationLabel: string;
  travelMode: GoogleTravelMode;
  distanceMeters: number;
  durationMillis: number;
  pathLatLng: Array<{ lat: number; lon: number }>;
  worldPoints: WorldPoint[];
}

interface StoredGoogleRouteEntry {
  originLabel: string;
  destinationLabel: string;
  originCoordsKey: string;
  destinationCoordsKey: string;
  travelMode: GoogleTravelMode;
  distanceMeters: number;
  durationMillis: number;
  pathLatLng: Array<{ lat: number; lon: number }>;
  expiresAt: number;
}

export function landmarkCoordsKey(lat: number, lon: number): string {
  return `${lat.toFixed(6)},${lon.toFixed(6)}`;
}

export function pairCacheKey(
  originLabel: string,
  originLat: number,
  originLon: number,
  destLabel: string,
  destLat: number,
  destLon: number,
  travelMode: GoogleTravelMode
): string {
  return `${originLabel}@${landmarkCoordsKey(originLat, originLon)}->${destLabel}@${landmarkCoordsKey(
    destLat,
    destLon
  )}:${travelMode}`;
}

export function originRowRequestKey(
  origin: KonaweBuildingLandmark,
  destinations: KonaweBuildingLandmark[],
  travelMode: GoogleTravelMode
): string {
  const destSig = destinations
    .map((d) => `${d.label}@${landmarkCoordsKey(d.lat, d.lon)}`)
    .join('|');
  return `ROW:${origin.label}@${landmarkCoordsKey(origin.lat, origin.lon)}:${travelMode}:${destSig}`;
}

export function formatGoogleDistance(meters: number | null | undefined): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(2)} km` : `${km.toFixed(1)} km`;
}

export function formatGoogleDuration(durationMillis: number | null | undefined): string {
  if (durationMillis == null || !Number.isFinite(durationMillis)) return '—';
  const totalSec = Math.max(0, Math.round(durationMillis / 1000));
  if (totalSec < 60) return `${totalSec} dtk`;
  const totalMin = Math.round(totalSec / 60);
  if (totalMin < 60) return `${totalMin} mnt`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins === 0 ? `${hours} jam` : `${hours} j ${mins} mnt`;
}

export function isGoogleQuotaError(err: unknown): boolean {
  if (!err) return false;
  const obj = err as { status?: unknown; code?: unknown; message?: unknown };
  const statusStr = String(obj.status ?? '');
  const codeStr = String(obj.code ?? '');
  const msgStr = err instanceof Error ? err.message : String(obj.message ?? err);
  const combined = `${statusStr} ${codeStr} ${msgStr}`;
  return (
    combined.includes('OVER_QUERY_LIMIT') ||
    combined.includes('RESOURCE_EXHAUSTED') ||
    combined.includes('QuotaExceeded') ||
    combined.includes('429')
  );
}

export function isGooglePermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  const obj = err as { status?: unknown; code?: unknown; message?: unknown };
  const statusStr = String(obj.status ?? '');
  const codeStr = String(obj.code ?? '');
  const msgStr = err instanceof Error ? err.message : String(obj.message ?? err);
  const combined = `${statusStr} ${codeStr} ${msgStr}`;
  return (
    combined.includes('PERMISSION_DENIED') ||
    combined.includes('ACCESS_DENIED') ||
    combined.includes('Permission denied') ||
    combined.includes('API_KEY_SERVICE_BLOCKED')
  );
}

export function checkAndDispatchQuotaError(err: unknown): boolean {
  if (isGoogleQuotaError(err)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}

export function formatGoogleErrorMessage(err: unknown): string {
  if (isGoogleQuotaError(err)) {
    return 'Kuota Google Maps API tercapai (429 / OVER_QUERY_LIMIT).';
  }
  if (isGooglePermissionDeniedError(err)) {
    return 'Layanan Routes API belum diizinkan pada API key ini (PERMISSION_DENIED).';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Gagal mengambil data rute dari Google Maps.';
}

// Session-scoped in-memory caches and latches (shared across component mounts)
const pairMetricStore = new Map<string, LandmarkPairMetric>();
const rowCompletedSet = new Set<string>();
const failedRequestErrors = new Map<string, string>();
const inFlightMatrixRequests = new Map<string, Promise<LandmarkPairMetric[]>>();

const routePathStore = new Map<string, GoogleRoutePathResult>();
const failedRouteErrors = new Map<string, string>();
const inFlightRouteRequests = new Map<string, Promise<GoogleRoutePathResult | null>>();

function hydrateRouteCacheFromStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(GOOGLE_ROUTE_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, StoredGoogleRouteEntry>;
    if (!parsed || typeof parsed !== 'object') return;

    const now = Date.now();
    let pruned = false;
    const validEntries: Record<string, StoredGoogleRouteEntry> = {};

    for (const [key, entry] of Object.entries(parsed)) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.expiresAt !== 'number' ||
        entry.expiresAt <= now ||
        !Array.isArray(entry.pathLatLng) ||
        entry.pathLatLng.length < 2
      ) {
        pruned = true;
        continue;
      }
      validEntries[key] = entry;
      const worldPoints = entry.pathLatLng.map((p) => latLonToWorldXZ(p.lat, p.lon));
      routePathStore.set(key, {
        originLabel: entry.originLabel,
        destinationLabel: entry.destinationLabel,
        travelMode: entry.travelMode,
        distanceMeters: entry.distanceMeters,
        durationMillis: entry.durationMillis,
        pathLatLng: entry.pathLatLng,
        worldPoints,
      });
      if (!pairMetricStore.has(key)) {
        pairMetricStore.set(key, {
          originLabel: entry.originLabel,
          destinationLabel: entry.destinationLabel,
          originCoordsKey: entry.originCoordsKey,
          destinationCoordsKey: entry.destinationCoordsKey,
          travelMode: entry.travelMode,
          condition: 'ROUTE_EXISTS',
          distanceMeters: entry.distanceMeters,
          durationMillis: entry.durationMillis,
        });
      }
    }

    if (pruned) {
      window.localStorage.setItem(GOOGLE_ROUTE_CACHE_KEY, JSON.stringify(validEntries));
    }
  } catch {
    // Ignore storage read/parse errors
  }
}

function persistRouteResultToStorage(
  key: string,
  originCoordsKey: string,
  destinationCoordsKey: string,
  result: GoogleRoutePathResult
): void {
  if (typeof window === 'undefined' || !window.localStorage || result.pathLatLng.length < 2) return;
  try {
    const raw = window.localStorage.getItem(GOOGLE_ROUTE_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, StoredGoogleRouteEntry>) : {};
    const store: Record<string, StoredGoogleRouteEntry> =
      parsed && typeof parsed === 'object' ? { ...parsed } : {};

    const now = Date.now();
    for (const k of Object.keys(store)) {
      if (!store[k] || typeof store[k].expiresAt !== 'number' || store[k].expiresAt <= now) {
        delete store[k];
      }
    }

    store[key] = {
      originLabel: result.originLabel,
      destinationLabel: result.destinationLabel,
      originCoordsKey,
      destinationCoordsKey,
      travelMode: result.travelMode,
      distanceMeters: result.distanceMeters,
      durationMillis: result.durationMillis,
      pathLatLng: result.pathLatLng,
      expiresAt: now + ROUTE_CACHE_TTL_MS,
    };

    window.localStorage.setItem(GOOGLE_ROUTE_CACHE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

hydrateRouteCacheFromStorage();

// Tracks whether RouteMatrix.computeRouteMatrix returned PERMISSION_DENIED (e.g., Maps Demo Key),
// so subsequent lookups seamlessly use Route.computeRoutes without repeating PERMISSION_DENIED calls.
let routeMatrixUnsupported = false;

export function isRouteMatrixUnsupported(): boolean {
  return routeMatrixUnsupported;
}

function approxDistSq(a: KonaweBuildingLandmark, b: KonaweBuildingLandmark): number {
  const dLat = a.lat - b.lat;
  const dLon = (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180);
  return dLat * dLat + dLon * dLon;
}

export function getCachedMetricsForOrigin(
  origin: KonaweBuildingLandmark,
  destinations: KonaweBuildingLandmark[],
  travelMode: GoogleTravelMode
): Record<string, LandmarkPairMetric> {
  const result: Record<string, LandmarkPairMetric> = {};
  for (const dest of destinations) {
    const key = pairCacheKey(
      origin.label,
      origin.lat,
      origin.lon,
      dest.label,
      dest.lat,
      dest.lon,
      travelMode
    );
    const hit = pairMetricStore.get(key);
    if (hit) {
      result[dest.label] = hit;
    }
  }
  return result;
}

export function getCachedPairMetric(
  origin: KonaweBuildingLandmark,
  dest: KonaweBuildingLandmark,
  travelMode: GoogleTravelMode
): LandmarkPairMetric | null {
  const key = pairCacheKey(
    origin.label,
    origin.lat,
    origin.lon,
    dest.label,
    dest.lat,
    dest.lon,
    travelMode
  );
  return pairMetricStore.get(key) ?? null;
}

export function getCachedRoutePath(
  origin: KonaweBuildingLandmark,
  dest: KonaweBuildingLandmark,
  travelMode: GoogleTravelMode
): GoogleRoutePathResult | null {
  const key = pairCacheKey(
    origin.label,
    origin.lat,
    origin.lon,
    dest.label,
    dest.lat,
    dest.lon,
    travelMode
  );
  return routePathStore.get(key) ?? null;
}

export function hasRowCompleted(rowKey: string): boolean {
  return rowCompletedSet.has(rowKey);
}

export function getLatchedError(keyPrefix: string): string | null {
  if (failedRequestErrors.has(keyPrefix)) {
    return failedRequestErrors.get(keyPrefix) ?? null;
  }
  for (const [k, msg] of failedRequestErrors.entries()) {
    if (k.startsWith(`${keyPrefix}:`)) return msg;
  }
  return null;
}

export function clearLatchedError(keyPrefix: string): void {
  failedRequestErrors.delete(keyPrefix);
  for (const k of Array.from(failedRequestErrors.keys())) {
    if (k.startsWith(`${keyPrefix}:`)) {
      failedRequestErrors.delete(k);
    }
  }
}

export interface FetchMatrixOptions {
  /** In Route.computeRoutes fallback mode (Demo Key), computes all missing pairs for the origin instead of only the nearest candidates. */
  computeAllForOrigin?: boolean;
  /** Number of closest uncached landmarks to auto-fetch via Route.computeRoutes when RouteMatrix is unavailable. Defaults to 5. */
  maxFallbackAutoCount?: number;
  onFallbackProgress?: (done: number, total: number) => void;
}

function collectCachedOrPlaceholderOriginMetrics(
  origin: KonaweBuildingLandmark,
  destinations: KonaweBuildingLandmark[],
  travelMode: GoogleTravelMode
): LandmarkPairMetric[] {
  return destinations
    .map((dest) => {
      if (dest.label === origin.label) {
        return {
          originLabel: origin.label,
          destinationLabel: dest.label,
          originCoordsKey: landmarkCoordsKey(origin.lat, origin.lon),
          destinationCoordsKey: landmarkCoordsKey(dest.lat, dest.lon),
          travelMode,
          condition: 'ROUTE_EXISTS',
          distanceMeters: 0,
          durationMillis: 0,
        };
      }
      return (
        pairMetricStore.get(
          pairCacheKey(origin.label, origin.lat, origin.lon, dest.label, dest.lat, dest.lon, travelMode)
        ) ?? null
      );
    })
    .filter((item): item is LandmarkPairMetric => item !== null);
}

/**
 * Fetches real Google Maps distances and travel times from one landmark origin
 * to destination landmarks. Uses RouteMatrix.computeRouteMatrix when permitted by the API key,
 * and seamlessly falls back to Route.computeRoutes (Demo Key compatible) if RouteMatrix returns PERMISSION_DENIED.
 */
export async function fetchGoogleMatrixFromOrigin(
  routesLib: google.maps.RoutesLibrary,
  origin: KonaweBuildingLandmark,
  destinations: KonaweBuildingLandmark[],
  travelMode: GoogleTravelMode,
  unitMetric: google.maps.UnitSystem,
  options?: FetchMatrixOptions
): Promise<LandmarkPairMetric[]> {
  const computeAll = Boolean(options?.computeAllForOrigin);
  const maxAuto = options?.maxFallbackAutoCount ?? 5;
  const reqKey = `${originRowRequestKey(origin, destinations, travelMode)}:${computeAll ? 'ALL' : `TOP${maxAuto}`}`;

  if (failedRequestErrors.has(reqKey)) {
    throw new Error(failedRequestErrors.get(reqKey));
  }

  // Return immediately from session cache if all destinations for this origin & coordinates exist
  const missingDests = destinations.filter((dest) => {
    if (dest.label === origin.label) return false;
    const pk = pairCacheKey(
      origin.label,
      origin.lat,
      origin.lon,
      dest.label,
      dest.lat,
      dest.lon,
      travelMode
    );
    return !pairMetricStore.has(pk);
  });

  if (missingDests.length === 0) {
    rowCompletedSet.add(reqKey);
    return collectCachedOrPlaceholderOriginMetrics(origin, destinations, travelMode);
  }

  const existingInFlight = inFlightMatrixRequests.get(reqKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async (): Promise<LandmarkPairMetric[]> => {
    // 1. Try RouteMatrix.computeRouteMatrix if not previously denied
    if (!routeMatrixUnsupported) {
      try {
        const request: google.maps.routes.ComputeRouteMatrixRequest = {
          origins: [{ lat: origin.lat, lng: origin.lon }],
          destinations: missingDests.map((d) => ({ lat: d.lat, lng: d.lon })),
          travelMode,
          units: unitMetric,
          fields: ['distanceMeters', 'durationMillis', 'condition'],
          internalUsageAttributionIds: [GMP_ATTRIBUTION_ID],
        };

        const { matrix } = await routesLib.RouteMatrix.computeRouteMatrix(request);
        const rowItems = matrix?.rows?.[0]?.items ?? [];

        missingDests.forEach((dest, idx) => {
          const item = rowItems[idx];
          const metric: LandmarkPairMetric = {
            originLabel: origin.label,
            destinationLabel: dest.label,
            originCoordsKey: landmarkCoordsKey(origin.lat, origin.lon),
            destinationCoordsKey: landmarkCoordsKey(dest.lat, dest.lon),
            travelMode,
            condition: item?.condition ?? 'ROUTE_NOT_FOUND',
            distanceMeters: item?.condition === 'ROUTE_EXISTS' ? item.distanceMeters ?? null : null,
            durationMillis: item?.condition === 'ROUTE_EXISTS' ? item.durationMillis ?? null : null,
          };
          const pk = pairCacheKey(
            origin.label,
            origin.lat,
            origin.lon,
            dest.label,
            dest.lat,
            dest.lon,
            travelMode
          );
          pairMetricStore.set(pk, metric);
        });

        rowCompletedSet.add(reqKey);
        failedRequestErrors.delete(reqKey);

        return collectCachedOrPlaceholderOriginMetrics(origin, destinations, travelMode);
      } catch (err) {
        if (isGooglePermissionDeniedError(err)) {
          // Demo Keys exclude RouteMatrix (`computeRouteMatrix`) and only enable `computeRoutes`.
          // Latch this so we never repeatedly call RouteMatrix, and fall through to Route.computeRoutes.
          routeMatrixUnsupported = true;
        } else {
          checkAndDispatchQuotaError(err);
          const msg = formatGoogleErrorMessage(err);
          failedRequestErrors.set(reqKey, msg);
          throw new Error(msg);
        }
      }
    }

    // 2. Fallback: Route.computeRoutes (supported on Maps Demo Key)
    // Select either all missing destinations (explicit user request) or strictly the top-K
    // closest destinations overall that are not yet cached (strictly idempotent across re-renders).
    const sortedOverall = destinations
      .filter((d) => d.label !== origin.label)
      .sort((a, b) => approxDistSq(origin, a) - approxDistSq(origin, b));
    const candidatePool = computeAll ? sortedOverall : sortedOverall.slice(0, maxAuto);
    const targets = candidatePool.filter((dest) => {
      const pk = pairCacheKey(
        origin.label,
        origin.lat,
        origin.lon,
        dest.label,
        dest.lat,
        dest.lon,
        travelMode
      );
      return !pairMetricStore.has(pk);
    });

    if (targets.length === 0) {
      failedRequestErrors.delete(reqKey);
      return collectCachedOrPlaceholderOriginMetrics(origin, destinations, travelMode);
    }

    const total = targets.length;
    let completed = 0;
    let cursor = 0;
    let abortedError: unknown = null;

    options?.onFallbackProgress?.(0, total);

    const worker = async () => {
      while (!abortedError) {
        const idx = cursor++;
        if (idx >= total) break;
        const dest = targets[idx];
        try {
          const routeRes = await fetchGoogleRouteBetweenLandmarks(
            routesLib,
            origin,
            dest,
            travelMode,
            unitMetric
          );
          if (!routeRes) {
            const pk = pairCacheKey(
              origin.label,
              origin.lat,
              origin.lon,
              dest.label,
              dest.lat,
              dest.lon,
              travelMode
            );
            pairMetricStore.set(pk, {
              originLabel: origin.label,
              destinationLabel: dest.label,
              originCoordsKey: landmarkCoordsKey(origin.lat, origin.lon),
              destinationCoordsKey: landmarkCoordsKey(dest.lat, dest.lon),
              travelMode,
              condition: 'ROUTE_NOT_FOUND',
              distanceMeters: null,
              durationMillis: null,
            });
          }
        } catch (err) {
          abortedError = err;
          break;
        } finally {
          completed++;
          options?.onFallbackProgress?.(completed, total);
        }
      }
    };

    const concurrency = Math.min(3, Math.max(1, total));
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    if (abortedError) {
      checkAndDispatchQuotaError(abortedError);
      const anyFetched = collectCachedOrPlaceholderOriginMetrics(origin, destinations, travelMode).some(
        (m) => m.destinationLabel !== origin.label
      );
      if (!anyFetched) {
        const msg = formatGoogleErrorMessage(abortedError);
        failedRequestErrors.set(reqKey, msg);
        throw new Error(msg);
      }
    }

    failedRequestErrors.delete(reqKey);
    return collectCachedOrPlaceholderOriginMetrics(origin, destinations, travelMode);
  })();

  inFlightMatrixRequests.set(reqKey, promise);
  try {
    return await promise;
  } finally {
    inFlightMatrixRequests.delete(reqKey);
  }
}

/**
 * Computes the complete N x N landmark matrix in batched requests (<= 625 elements per request)
 * using RouteMatrix.computeRouteMatrix. Requires RouteMatrix permission on the API key.
 */
export async function fetchGoogleFullMatrix(
  routesLib: google.maps.RoutesLibrary,
  landmarks: KonaweBuildingLandmark[],
  travelMode: GoogleTravelMode,
  unitMetric: google.maps.UnitSystem,
  onBatchProgress?: (completedOrigins: number, totalOrigins: number) => void
): Promise<number> {
  if (routeMatrixUnsupported) {
    throw new Error(
      'Demo Key hanya mendukung Compute Routes per pasangan/asal (RouteMatrix butuh akun billing Google Cloud).'
    );
  }

  const n = landmarks.length;
  if (n === 0) return 0;

  // Determine which origins still have uncached pairs
  const pendingOrigins = landmarks.filter((orig) =>
    landmarks.some((dest) => {
      if (orig.label === dest.label) return false;
      const pk = pairCacheKey(
        orig.label,
        orig.lat,
        orig.lon,
        dest.label,
        dest.lat,
        dest.lon,
        travelMode
      );
      return !pairMetricStore.has(pk);
    })
  );

  if (pendingOrigins.length === 0) {
    onBatchProgress?.(n, n);
    return n * n;
  }

  // Respect RouteMatrix 625-element limit per request (e.g. floor(580 / 34) = 17 origins per batch)
  const maxOriginsPerBatch = Math.max(1, Math.min(17, Math.floor(600 / Math.max(1, n))));
  let processedOrigins = n - pendingOrigins.length;
  onBatchProgress?.(processedOrigins, n);

  for (let start = 0; start < pendingOrigins.length; start += maxOriginsPerBatch) {
    const batchOrigins = pendingOrigins.slice(start, start + maxOriginsPerBatch);

    try {
      const request: google.maps.routes.ComputeRouteMatrixRequest = {
        origins: batchOrigins.map((o) => ({ lat: o.lat, lng: o.lon })),
        destinations: landmarks.map((d) => ({ lat: d.lat, lng: d.lon })),
        travelMode,
        units: unitMetric,
        fields: ['distanceMeters', 'durationMillis', 'condition'],
        internalUsageAttributionIds: [GMP_ATTRIBUTION_ID],
      };

      const { matrix } = await routesLib.RouteMatrix.computeRouteMatrix(request);
      const rows = matrix?.rows ?? [];

      batchOrigins.forEach((orig, oIdx) => {
        const items = rows[oIdx]?.items ?? [];
        landmarks.forEach((dest, dIdx) => {
          if (orig.label === dest.label) return;
          const item = items[dIdx];
          const pk = pairCacheKey(
            orig.label,
            orig.lat,
            orig.lon,
            dest.label,
            dest.lat,
            dest.lon,
            travelMode
          );
          pairMetricStore.set(pk, {
            originLabel: orig.label,
            destinationLabel: dest.label,
            originCoordsKey: landmarkCoordsKey(orig.lat, orig.lon),
            destinationCoordsKey: landmarkCoordsKey(dest.lat, dest.lon),
            travelMode,
            condition: item?.condition ?? 'ROUTE_NOT_FOUND',
            distanceMeters: item?.condition === 'ROUTE_EXISTS' ? item.distanceMeters ?? null : null,
            durationMillis: item?.condition === 'ROUTE_EXISTS' ? item.durationMillis ?? null : null,
          });
        });
        rowCompletedSet.add(originRowRequestKey(orig, landmarks, travelMode));
      });

      processedOrigins += batchOrigins.length;
      onBatchProgress?.(processedOrigins, n);
    } catch (err) {
      if (isGooglePermissionDeniedError(err)) {
        routeMatrixUnsupported = true;
      }
      checkAndDispatchQuotaError(err);
      throw new Error(formatGoogleErrorMessage(err));
    }
  }

  return n * n;
}

/**
 * Computes the detailed road path, distance, and travel time between two landmarks
 * using Google Maps Route.computeRoutes.
 */
export async function fetchGoogleRouteBetweenLandmarks(
  routesLib: google.maps.RoutesLibrary,
  origin: KonaweBuildingLandmark,
  destination: KonaweBuildingLandmark,
  travelMode: GoogleTravelMode,
  unitMetric: google.maps.UnitSystem
): Promise<GoogleRoutePathResult | null> {
  const key = pairCacheKey(
    origin.label,
    origin.lat,
    origin.lon,
    destination.label,
    destination.lat,
    destination.lon,
    travelMode
  );

  const cached = routePathStore.get(key);
  if (cached) return cached;

  if (failedRouteErrors.has(key)) {
    throw new Error(failedRouteErrors.get(key));
  }

  const inFlight = inFlightRouteRequests.get(key);
  if (inFlight) return inFlight;

  const promise = (async (): Promise<GoogleRoutePathResult | null> => {
    try {
      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: origin.lat, lng: origin.lon },
        destination: { lat: destination.lat, lng: destination.lon },
        travelMode,
        units: unitMetric,
        fields: ['path', 'distanceMeters', 'durationMillis'],
        internalUsageAttributionIds: [GMP_ATTRIBUTION_ID],
      };

      const { routes } = await routesLib.Route.computeRoutes(request);
      if (!routes || routes.length === 0) {
        return null;
      }

      const primary = routes[0];
      const rawPath = primary.path ?? [];
      const pathLatLng = rawPath.map((pt) => {
        const lat = typeof (pt as unknown as { lat: unknown }).lat === 'function'
          ? (pt as unknown as { lat: () => number }).lat()
          : pt.lat;
        const lon = typeof (pt as unknown as { lng: unknown }).lng === 'function'
          ? (pt as unknown as { lng: () => number }).lng()
          : pt.lng;
        return { lat, lon };
      });
      const worldPoints: WorldPoint[] = pathLatLng.map((p) => latLonToWorldXZ(p.lat, p.lon));

      const distanceMeters = primary.distanceMeters ?? 0;
      const durationMillis = primary.durationMillis ?? 0;

      const result: GoogleRoutePathResult = {
        originLabel: origin.label,
        destinationLabel: destination.label,
        travelMode,
        distanceMeters,
        durationMillis,
        pathLatLng,
        worldPoints,
      };

      const originCoords = landmarkCoordsKey(origin.lat, origin.lon);
      const destCoords = landmarkCoordsKey(destination.lat, destination.lon);

      routePathStore.set(key, result);
      // Also update pair metric cache with exact Route.computeRoutes figures
      pairMetricStore.set(key, {
        originLabel: origin.label,
        destinationLabel: destination.label,
        originCoordsKey: originCoords,
        destinationCoordsKey: destCoords,
        travelMode,
        condition: 'ROUTE_EXISTS',
        distanceMeters,
        durationMillis,
      });
      persistRouteResultToStorage(key, originCoords, destCoords, result);
      failedRouteErrors.delete(key);

      return result;
    } catch (err) {
      checkAndDispatchQuotaError(err);
      const msg = formatGoogleErrorMessage(err);
      failedRouteErrors.set(key, msg);
      throw new Error(msg);
    } finally {
      inFlightRouteRequests.delete(key);
    }
  })();

  inFlightRouteRequests.set(key, promise);
  return promise;
}

/**
 * Computes a Minimum Spanning Tree (Prim's algorithm) connecting all landmarks
 * in N - 1 undirected edges (33 edges for 34 landmarks).
 */
export function computeLandmarkSpanningEdges(
  landmarks: KonaweBuildingLandmark[]
): Array<[KonaweBuildingLandmark, KonaweBuildingLandmark]> {
  const n = landmarks.length;
  if (n < 2) return [];

  const inTree = new Array<boolean>(n).fill(false);
  const minDistSq = new Array<number>(n).fill(Infinity);
  const parent = new Array<number>(n).fill(-1);

  minDistSq[0] = 0;
  const edges: Array<[KonaweBuildingLandmark, KonaweBuildingLandmark]> = [];

  for (let step = 0; step < n; step++) {
    let u = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      if (!inTree[i] && minDistSq[i] < bestD) {
        bestD = minDistSq[i];
        u = i;
      }
    }
    if (u === -1) break;
    inTree[u] = true;

    if (parent[u] !== -1) {
      edges.push([landmarks[parent[u]], landmarks[u]]);
    }

    for (let v = 0; v < n; v++) {
      if (inTree[v]) continue;
      const d = approxDistSq(landmarks[u], landmarks[v]);
      if (d < minDistSq[v]) {
        minDistSq[v] = d;
        parent[v] = u;
      }
    }
  }

  return edges;
}

function normalizeGooglePathToCoords(
  origin: KonaweBuildingLandmark,
  dest: KonaweBuildingLandmark,
  pathLatLng: Array<{ lat: number; lon: number }>
): [number, number][] {
  const coords: [number, number][] = [];
  for (const pt of pathLatLng) {
    if (!Number.isFinite(pt.lon) || !Number.isFinite(pt.lat)) continue;
    const prev = coords[coords.length - 1];
    if (prev && Math.abs(prev[0] - pt.lon) < 1e-6 && Math.abs(prev[1] - pt.lat) < 1e-6) {
      continue;
    }
    coords.push([pt.lon, pt.lat]);
  }

  if (coords.length === 0) {
    return [
      [origin.lon, origin.lat],
      [dest.lon, dest.lat],
    ];
  }

  const first = coords[0];
  if (Math.hypot(first[0] - origin.lon, first[1] - origin.lat) > 0.00004) {
    coords.unshift([origin.lon, origin.lat]);
  }
  const last = coords[coords.length - 1];
  if (Math.hypot(last[0] - dest.lon, last[1] - dest.lat) > 0.00004) {
    coords.push([dest.lon, dest.lat]);
  }

  return coords;
}

function undirectedPairSig(aLabel: string, bLabel: string): string {
  return aLabel < bLabel ? `${aLabel}::${bLabel}` : `${bLabel}::${aLabel}`;
}

/**
 * Converts all cached Google Maps DRIVING routes connecting the current landmarks
 * (all spanning MST edges + any additional user-inspected pairs) into asphalt RoadFeature items.
 */
export function buildGoogleNetworkRoadFeatures(
  landmarks: KonaweBuildingLandmark[],
  mstEdges: Array<[KonaweBuildingLandmark, KonaweBuildingLandmark]>
): RoadFeature[] {
  const roads: RoadFeature[] = [];
  const seenUndirectedPairs = new Set<string>();
  const byLabel = new Map(landmarks.map((l) => [l.label, l]));

  mstEdges.forEach(([orig, dest], idx) => {
    const sig = undirectedPairSig(orig.label, dest.label);
    const forward = getCachedRoutePath(orig, dest, 'DRIVING');
    const reverse = !forward ? getCachedRoutePath(dest, orig, 'DRIVING') : null;
    const route = forward ?? reverse;
    if (!route || route.pathLatLng.length < 2) return;

    seenUndirectedPairs.add(sig);
    const routeOrigin = forward ? orig : dest;
    const routeDest = forward ? dest : orig;
    roads.push({
      id: `gmaps-mst-${idx}-${orig.label}`,
      name: `${orig.label} → ${dest.label}`,
      highway: 'trunk',
      coords: normalizeGooglePathToCoords(routeOrigin, routeDest, route.pathLatLng),
    });
  });

  // Also render any extra DRIVING landmark-to-landmark routes fetched in this session/cache
  let extraIdx = 0;
  for (const route of routePathStore.values()) {
    if (route.travelMode !== 'DRIVING' || route.pathLatLng.length < 2) continue;
    const orig = byLabel.get(route.originLabel);
    const dest = byLabel.get(route.destinationLabel);
    if (!orig || !dest || orig.label === dest.label) continue;

    // Only include routes matching current landmark coordinates
    const expectedKey = pairCacheKey(
      orig.label,
      orig.lat,
      orig.lon,
      dest.label,
      dest.lat,
      dest.lon,
      'DRIVING'
    );
    if (routePathStore.get(expectedKey) !== route) continue;

    const sig = undirectedPairSig(orig.label, dest.label);
    if (seenUndirectedPairs.has(sig)) continue;
    seenUndirectedPairs.add(sig);

    roads.push({
      id: `gmaps-extra-${extraIdx++}`,
      name: `${orig.label} → ${dest.label}`,
      highway: 'primary',
      coords: normalizeGooglePathToCoords(orig, dest, route.pathLatLng),
    });
  }

  return roads;
}

export interface FetchAsphaltNetworkOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, roads: RoadFeature[]) => void;
}

/**
 * Fetches Google Maps DRIVING routes along the Minimum Spanning Tree connecting all landmarks
 * and emits progressive asphalt RoadFeature arrays as segments arrive.
 */
export async function fetchGoogleLandmarkAsphaltNetwork(
  routesLib: google.maps.RoutesLibrary,
  landmarks: KonaweBuildingLandmark[],
  unitMetric: google.maps.UnitSystem,
  options?: FetchAsphaltNetworkOptions
): Promise<RoadFeature[]> {
  const mstEdges = computeLandmarkSpanningEdges(landmarks);
  const total = mstEdges.length;

  const missingEdges: Array<[KonaweBuildingLandmark, KonaweBuildingLandmark]> = [];
  for (const [orig, dest] of mstEdges) {
    const cached = getCachedRoutePath(orig, dest, 'DRIVING') ?? getCachedRoutePath(dest, orig, 'DRIVING');
    if (!cached) {
      missingEdges.push([orig, dest]);
    }
  }

  let done = total - missingEdges.length;
  let latestRoads = buildGoogleNetworkRoadFeatures(landmarks, mstEdges);
  options?.onProgress?.(done, total, latestRoads);

  if (missingEdges.length === 0 || options?.signal?.aborted) {
    return latestRoads;
  }

  let cursor = 0;
  let fatalError: unknown = null;

  const worker = async () => {
    while (!fatalError && !options?.signal?.aborted) {
      const idx = cursor++;
      if (idx >= missingEdges.length) break;
      const [orig, dest] = missingEdges[idx];

      try {
        await fetchGoogleRouteBetweenLandmarks(routesLib, orig, dest, 'DRIVING', unitMetric);
      } catch (err) {
        if (isGoogleQuotaError(err) || isGooglePermissionDeniedError(err)) {
          fatalError = err;
          break;
        }
        // Non-fatal single-edge route lookup failure: skip this edge so remaining landmarks still connect
      } finally {
        done++;
        if (!options?.signal?.aborted) {
          latestRoads = buildGoogleNetworkRoadFeatures(landmarks, mstEdges);
          options?.onProgress?.(done, total, latestRoads);
        }
      }
    }
  };

  const concurrency = Math.min(3, Math.max(1, missingEdges.length));
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (fatalError && !options?.signal?.aborted) {
    throw fatalError;
  }

  return latestRoads;
}

