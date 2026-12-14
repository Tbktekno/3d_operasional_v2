import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Car,
  Clock,
  Download,
  Footprints,
  Loader2,
  MapPin,
  RefreshCw,
  Route,
  Search,
  Table,
  X,
} from 'lucide-react';
import type { KonaweBuildingLandmark } from '../data/konaweLandmarks';
import {
  formatGoogleDistance,
  formatGoogleDuration,
  getCachedPairMetric,
  type GoogleRoutePathResult,
  type GoogleTravelMode,
  type LandmarkPairMetric,
} from '../utils/googleMapsRoutes';

interface LandmarkDistancePanelProps {
  open: boolean;
  onClose: () => void;
  landmarks: KonaweBuildingLandmark[];
  originLabel: string | null;
  destinationLabel: string | null;
  travelMode: GoogleTravelMode;
  onChangeOrigin: (label: string) => void;
  onSelectDestination: (label: string | null) => void;
  onChangeTravelMode: (mode: GoogleTravelMode) => void;
  metricsFromOrigin: Record<string, LandmarkPairMetric>;
  activeRoutePath: GoogleRoutePathResult | null;
  loadingMatrix: boolean;
  loadingRoutePath: boolean;
  matrixError: string | null;
  onRetryMatrix: () => void;
  routeMatrixFallbackActive: boolean;
  onComputeAllForOrigin: () => void;
  originComputeProgress: { done: number; total: number } | null;
  fullMatrixLoading: boolean;
  fullMatrixProgress: { done: number; total: number } | null;
  fullMatrixVersion: number;
  onComputeFullMatrix: () => void;
  onFocusPairOnMap: (originLabel: string, destLabel: string) => void;
}

type SortKey = 'duration' | 'distance' | 'name';
type PanelTab = 'list' | 'matrix';

function getBuildingTypeLabel(t: KonaweBuildingLandmark['buildingType']): string {
  if (t === 'office') return 'Kantor';
  if (t === 'bulog') return 'Gudang Bulog';
  if (t === 'warehouse') return 'Gudang';
  return 'Pabrik Padi';
}

export const LandmarkDistancePanel: React.FC<LandmarkDistancePanelProps> = ({
  open,
  onClose,
  landmarks,
  originLabel,
  destinationLabel,
  travelMode,
  onChangeOrigin,
  onSelectDestination,
  onChangeTravelMode,
  metricsFromOrigin,
  activeRoutePath,
  loadingMatrix,
  loadingRoutePath,
  matrixError,
  onRetryMatrix,
  routeMatrixFallbackActive,
  onComputeAllForOrigin,
  originComputeProgress,
  fullMatrixLoading,
  fullMatrixProgress,
  fullMatrixVersion,
  onComputeFullMatrix,
  onFocusPairOnMap,
}) => {
  const [tab, setTab] = useState<PanelTab>('list');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('duration');

  const activeOrigin = useMemo(
    () => landmarks.find((l) => l.label === originLabel) ?? landmarks[0] ?? null,
    [landmarks, originLabel]
  );

  const destinationRows = useMemo(() => {
    if (!activeOrigin) return [];
    const q = query.trim().toLowerCase();
    const list = landmarks
      .filter((l) => l.label !== activeOrigin.label)
      .filter((l) => !q || l.label.toLowerCase().includes(q))
      .map((dest) => {
        const metric = metricsFromOrigin[dest.label] ?? null;
        return { dest, metric };
      });

    list.sort((a, b) => {
      if (sortBy === 'name') {
        return a.dest.label.localeCompare(b.dest.label);
      }
      if (sortBy === 'distance') {
        const da = a.metric?.distanceMeters ?? Number.POSITIVE_INFINITY;
        const db = b.metric?.distanceMeters ?? Number.POSITIVE_INFINITY;
        if (da !== db) return da - db;
        return a.dest.label.localeCompare(b.dest.label);
      }
      const ta = a.metric?.durationMillis ?? Number.POSITIVE_INFINITY;
      const tb = b.metric?.durationMillis ?? Number.POSITIVE_INFINITY;
      if (ta !== tb) return ta - tb;
      return a.dest.label.localeCompare(b.dest.label);
    });

    return list;
  }, [activeOrigin, landmarks, metricsFromOrigin, query, sortBy]);

  const nearestSummary = useMemo(() => {
    let best: { destLabel: string; distanceMeters: number; durationMillis: number } | null = null;
    for (const row of destinationRows) {
      const m = row.metric;
      if (!m || m.distanceMeters == null || m.durationMillis == null) continue;
      if (!best || m.durationMillis < best.durationMillis) {
        best = {
          destLabel: row.dest.label,
          distanceMeters: m.distanceMeters,
          durationMillis: m.durationMillis,
        };
      }
    }
    return best;
  }, [destinationRows]);

  const missingCountForOrigin = useMemo(() => {
    if (!activeOrigin) return 0;
    let missing = 0;
    for (const lm of landmarks) {
      if (lm.label === activeOrigin.label) continue;
      if (!metricsFromOrigin[lm.label]) missing++;
    }
    return missing;
  }, [activeOrigin, landmarks, metricsFromOrigin]);

  const matrixLookup = useMemo(() => {
    void fullMatrixVersion;
    const rows: Array<{
      origin: KonaweBuildingLandmark;
      cells: Array<LandmarkPairMetric | null>;
    }> = [];
    for (const orig of landmarks) {
      const cells = landmarks.map((dest) =>
        orig.label === dest.label ? null : getCachedPairMetric(orig, dest, travelMode)
      );
      rows.push({ origin: orig, cells });
    }
    return rows;
  }, [landmarks, travelMode, fullMatrixVersion]);

  const cachedPairCount = useMemo(() => {
    let count = 0;
    for (const row of matrixLookup) {
      for (const cell of row.cells) {
        if (cell && cell.distanceMeters != null) count++;
      }
    }
    return count;
  }, [matrixLookup]);

  const handleExportCsv = () => {
    const header = [
      'Asal',
      'Tujuan',
      'Moda',
      'Jarak (Meter)',
      'Jarak (km)',
      'Waktu Tempuh (Detik)',
      'Waktu Tempuh',
    ];
    const lines = [header.join(',')];
    for (const row of matrixLookup) {
      row.cells.forEach((cell, idx) => {
        const dest = landmarks[idx];
        if (!cell || cell.distanceMeters == null || cell.durationMillis == null) return;
        const km = (cell.distanceMeters / 1000).toFixed(2);
        const sec = Math.round(cell.durationMillis / 1000);
        lines.push(
          [
            `"${row.origin.label.replace(/"/g, '""')}"`,
            `"${dest.label.replace(/"/g, '""')}"`,
            travelMode,
            cell.distanceMeters,
            km,
            sec,
            `"${formatGoogleDuration(cell.durationMillis)}"`,
          ].join(',')
        );
      });
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `matriks-jarak-waktu-konawe-${travelMode.toLowerCase()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  return (
    <aside className="pointer-events-auto fixed top-4 right-4 z-[550] flex max-h-[calc(100vh-140px)] w-[min(440px,94vw)] flex-col rounded-2xl border-2 border-slate-900 bg-[#fffdf7] shadow-[4px_4px_0_#0f172a]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b-2 border-slate-200 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Route className="h-4 w-4 shrink-0 text-blue-600" />
            <h2 className="truncate text-sm font-extrabold text-slate-900">
              Jarak &amp; Waktu Tempuh · Google Maps
            </h2>
          </div>
          <p className="mt-0.5 text-[11px] font-medium text-slate-600">
            Data jaringan jalan riil antar {landmarks.length} landmark logistik
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border-2 border-slate-900 bg-slate-100 p-1 text-slate-800 hover:bg-rose-200"
          aria-label="Tutup panel jarak Google Maps"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Origin, Destination & Mode Controls */}
      <div className="space-y-2 border-b-2 border-slate-200 bg-amber-50/60 px-4 py-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-xl border-2 border-slate-900 bg-white p-0.5">
            <button
              type="button"
              onClick={() => onChangeTravelMode('DRIVING')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                travelMode === 'DRIVING'
                  ? 'bg-blue-500 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Car className="h-3.5 w-3.5" />
              <span>Mobil / Truk</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTravelMode('WALKING')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                travelMode === 'WALKING'
                  ? 'bg-blue-500 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Footprints className="h-3.5 w-3.5" />
              <span>Jalan Kaki</span>
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-xl border-2 border-slate-900 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setTab('list')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                tab === 'list' ? 'bg-amber-300 text-slate-950' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Daftar Tujuan
            </button>
            <button
              type="button"
              onClick={() => setTab('matrix')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                tab === 'matrix' ? 'bg-amber-300 text-slate-950' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Table className="h-3 w-3" />
              <span>Matriks</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          <label className="block">
            <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
              Landmark Asal
            </span>
            <select
              value={activeOrigin?.label ?? ''}
              onChange={(e) => onChangeOrigin(e.target.value)}
              className="w-full rounded-xl border-2 border-slate-900 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900"
            >
              {landmarks.map((lm) => (
                <option key={lm.label} value={lm.label}>
                  {lm.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
              Landmark Tujuan (Rute Peta)
            </span>
            <select
              value={destinationLabel ?? ''}
              onChange={(e) => onSelectDestination(e.target.value || null)}
              className="w-full rounded-xl border-2 border-slate-900 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900"
            >
              <option value="">-- Pilih Landmark Tujuan --</option>
              {landmarks
                .filter((lm) => lm.label !== activeOrigin?.label)
                .map((lm) => (
                  <option key={lm.label} value={lm.label}>
                    {lm.label}
                  </option>
                ))}
            </select>
          </label>
        </div>

        {/* Active Google Maps Origin -> Destination Summary Card */}
        {destinationLabel && activeOrigin && (
          <div className="flex items-center justify-between gap-2 rounded-xl border-2 border-slate-900 bg-sky-100 px-2.5 py-1.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1 text-[11px] font-extrabold text-slate-900 truncate">
                <span className="truncate">{activeOrigin.label}</span>
                <ArrowRight className="h-3 w-3 shrink-0 text-blue-700" />
                <span className="truncate text-blue-800">{destinationLabel}</span>
              </div>
              {loadingRoutePath ? (
                <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-blue-800">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Mengambil rute Google Maps...</span>
                </div>
              ) : activeRoutePath ? (
                <div className="mt-0.5 font-mono-tabular text-[11px] font-bold text-blue-900">
                  {formatGoogleDistance(activeRoutePath.distanceMeters)} ·{' '}
                  {formatGoogleDuration(activeRoutePath.durationMillis)}
                </div>
              ) : metricsFromOrigin[destinationLabel] ? (
                <div className="mt-0.5 font-mono-tabular text-[11px] font-bold text-blue-900">
                  {formatGoogleDistance(metricsFromOrigin[destinationLabel].distanceMeters)} ·{' '}
                  {formatGoogleDuration(metricsFromOrigin[destinationLabel].durationMillis)}
                </div>
              ) : null}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onFocusPairOnMap(activeOrigin.label, destinationLabel)}
                className="rounded-lg border-2 border-slate-900 bg-white px-2 py-1 text-[10px] font-bold text-slate-900 hover:bg-amber-200"
              >
                Fokus Peta
              </button>
              <button
                type="button"
                onClick={() => onSelectDestination(null)}
                className="rounded-lg border-2 border-slate-900 bg-white p-1 text-slate-700 hover:bg-rose-100"
                title="Hapus rute aktif"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Body Content */}
      {tab === 'list' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Filter + Sort Bar */}
          <div className="flex items-center gap-2 border-b-2 border-slate-200 px-4 py-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari landmark tujuan..."
                className="w-full rounded-xl border-2 border-slate-900 bg-white py-1 pr-2.5 pl-8 text-xs font-semibold text-slate-900 placeholder:text-slate-400"
              />
            </div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="rounded-xl border-2 border-slate-900 bg-white px-2 py-1 text-[11px] font-bold text-slate-900"
              title="Urutkan daftar tujuan"
            >
              <option value="duration">Tercepat</option>
              <option value="distance">Terdekat</option>
              <option value="name">Nama A-Z</option>
            </select>
          </div>

          {/* Nearest Landmark Banner */}
          {nearestSummary && !matrixError && (
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-emerald-50 px-4 py-1.5 text-[11px] font-semibold text-emerald-950">
              <span className="truncate">
                Terdekat: <strong className="font-extrabold">{nearestSummary.destLabel}</strong>
              </span>
              <span className="font-mono-tabular shrink-0 font-bold text-emerald-700">
                {formatGoogleDistance(nearestSummary.distanceMeters)} ·{' '}
                {formatGoogleDuration(nearestSummary.durationMillis)}
              </span>
            </div>
          )}

          {/* ComputeRoutes Demo Key Fallback Info + Calculate Remaining Bar */}
          {routeMatrixFallbackActive && missingCountForOrigin > 0 && !loadingMatrix && !matrixError && (
            <div className="flex items-center justify-between gap-2 border-b border-sky-200 bg-sky-50 px-4 py-1.5 text-[11px] font-semibold text-sky-900">
              <span className="min-w-0 leading-tight">
                Mode Google Routes: 5 landmark terdekat otomatis; klik baris lain untuk hitung cepat.
              </span>
              <button
                type="button"
                onClick={onComputeAllForOrigin}
                className="shrink-0 rounded-lg border-2 border-slate-900 bg-amber-300 px-2 py-1 text-[10px] font-extrabold text-slate-950 hover:bg-amber-200"
                title="Hitung jarak & waktu tempuh sisa landmark dari titik asal ini"
              >
                Hitung +{missingCountForOrigin}
              </button>
            </div>
          )}

          {/* Error or Loading Strip */}
          {matrixError && (
            <div className="flex items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-[11px] font-semibold text-rose-800">
              <span className="truncate">{matrixError}</span>
              <button
                type="button"
                onClick={onRetryMatrix}
                className="flex shrink-0 items-center gap-1 rounded-lg border-2 border-slate-900 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-900 hover:bg-amber-200"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Coba Lagi</span>
              </button>
            </div>
          )}

          {loadingMatrix && (
            <div className="flex items-center gap-2 border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs font-semibold text-sky-900">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
              <span>
                {originComputeProgress
                  ? `Menghitung rute Google Maps (${originComputeProgress.done}/${originComputeProgress.total})...`
                  : 'Menghitung jarak & waktu tempuh Google Maps...'}
              </span>
            </div>
          )}

          {/* Destination List */}
          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-200">
            {destinationRows.map(({ dest, metric }) => {
              const isDestActive = destinationLabel === dest.label;
              const hasData = metric && metric.condition === 'ROUTE_EXISTS' && metric.distanceMeters != null;
              return (
                <div
                  key={dest.label}
                  className={`flex items-center justify-between gap-2 px-4 py-2 transition-colors ${
                    isDestActive ? 'bg-sky-100/90' : 'hover:bg-amber-50/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectDestination(dest.label)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-slate-900">{dest.label}</span>
                      <span className="shrink-0 rounded-md border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-700">
                        {getBuildingTypeLabel(dest.buildingType)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono-tabular text-[11px] font-bold">
                      {hasData ? (
                        <>
                          <span className="inline-flex items-center gap-1 text-blue-700">
                            <MapPin className="h-3 w-3" />
                            {formatGoogleDistance(metric.distanceMeters)}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <Clock className="h-3 w-3" />
                            {formatGoogleDuration(metric.durationMillis)}
                          </span>
                        </>
                      ) : metric?.condition === 'ROUTE_NOT_FOUND' ? (
                        <span className="text-rose-600">Rute jalan tidak ditemukan</span>
                      ) : (
                        <span className="text-slate-500">
                          {routeMatrixFallbackActive
                            ? 'Klik untuk hitung jarak & rute Google Maps'
                            : 'Menunggu data Google Maps...'}
                        </span>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectDestination(isDestActive ? null : dest.label)}
                      className={`rounded-lg border-2 border-slate-900 px-2 py-1 text-[10px] font-bold transition-colors ${
                        isDestActive
                          ? 'bg-blue-500 text-white'
                          : 'bg-sky-100 text-slate-900 hover:bg-sky-200'
                      }`}
                      title="Tampilkan jalur rute Google Maps pada peta"
                    >
                      {isDestActive ? 'Aktif' : hasData ? 'Rute' : 'Hitung'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeOrigin(dest.label)}
                      className="rounded-lg border-2 border-slate-900 bg-white px-2 py-1 text-[10px] font-bold text-slate-800 hover:bg-amber-200"
                      title="Jadikan landmark ini sebagai titik asal"
                    >
                      Asal
                    </button>
                  </div>
                </div>
              );
            })}
            {destinationRows.length === 0 && (
              <div className="px-4 py-6 text-center text-xs font-semibold text-slate-500">
                Tidak ada landmark yang cocok dengan pencarian.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Full 34x34 Matrix Tab */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-slate-200 px-4 py-2.5 text-xs">
            {routeMatrixFallbackActive ? (
              <span className="text-[11px] font-semibold text-slate-700">
                Klik sel mana saja untuk hitung jarak &amp; waktu via Google Routes ({cachedPairCount} pasangan tersimpan).
              </span>
            ) : (
              <button
                type="button"
                disabled={fullMatrixLoading}
                onClick={onComputeFullMatrix}
                className="flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-emerald-400 px-3 py-1.5 text-[11px] font-extrabold text-slate-950 hover:bg-emerald-300 disabled:opacity-60"
              >
                {fullMatrixLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>
                      Menghitung {fullMatrixProgress?.done ?? 0}/{fullMatrixProgress?.total ?? landmarks.length}...
                    </span>
                  </>
                ) : (
                  <>
                    <Table className="h-3.5 w-3.5" />
                    <span>Hitung Matriks Penuh ({landmarks.length}×{landmarks.length})</span>
                  </>
                )}
              </button>
            )}

            {cachedPairCount > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="flex items-center gap-1 rounded-xl border-2 border-slate-900 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-900 hover:bg-amber-200"
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV ({cachedPairCount})</span>
              </button>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-auto p-2">
            <table className="border-collapse text-[10px]">
              <thead>
                <tr>
                  <th className="sticky top-0 left-0 z-20 border border-slate-300 bg-amber-100 px-2 py-1 text-left font-extrabold text-slate-900">
                    Asal \ Tujuan
                  </th>
                  {landmarks.map((dest) => (
                    <th
                      key={dest.label}
                      className="sticky top-0 z-10 max-w-[96px] truncate border border-slate-300 bg-slate-100 px-1.5 py-1 text-left font-bold text-slate-800"
                      title={dest.label}
                    >
                      {dest.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixLookup.map(({ origin, cells }) => (
                  <tr key={origin.label}>
                    <th
                      className="sticky left-0 z-10 max-w-[125px] truncate border border-slate-300 bg-slate-50 px-2 py-1 text-left font-bold text-slate-900"
                      title={origin.label}
                    >
                      {origin.label}
                    </th>
                    {cells.map((cell, cIdx) => {
                      const dest = landmarks[cIdx];
                      const isSelf = origin.label === dest.label;
                      const isSelectedPair =
                        originLabel === origin.label && destinationLabel === dest.label;
                      return (
                        <td
                          key={dest.label}
                          className={`border border-slate-200 px-1.5 py-1 font-mono-tabular whitespace-nowrap ${
                            isSelf
                              ? 'bg-slate-200 text-center text-slate-500'
                              : isSelectedPair
                              ? 'bg-sky-200 font-bold text-slate-950'
                              : cell && cell.distanceMeters != null
                              ? 'cursor-pointer bg-white hover:bg-amber-100'
                              : 'cursor-pointer bg-slate-50/50 text-slate-400 hover:bg-amber-50'
                          }`}
                          onClick={() => {
                            if (isSelf) return;
                            onChangeOrigin(origin.label);
                            onSelectDestination(dest.label);
                          }}
                          title={
                            isSelf
                              ? origin.label
                              : `${origin.label} → ${dest.label}`
                          }
                        >
                          {isSelf ? (
                            '—'
                          ) : cell && cell.distanceMeters != null ? (
                            <div>
                              <div className="font-bold text-blue-700">
                                {formatGoogleDistance(cell.distanceMeters)}
                              </div>
                              <div className="text-[9px] text-emerald-700">
                                {formatGoogleDuration(cell.durationMillis)}
                              </div>
                            </div>
                          ) : (
                            '·'
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </aside>
  );
};
