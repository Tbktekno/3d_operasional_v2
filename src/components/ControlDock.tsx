import React from 'react';
import {
  Box,
  Car,
  ChevronDown,
  ChevronUp,
  Lock,
  Map as MapIcon,
  Navigation2,
  Route,
  Ruler,
  Scissors,
} from 'lucide-react';
import { LEAFLET_BASEMAPS, type LeafletBasemapId } from '../three/leafletTileBridge';
import type { LayerVisibility, MeasurePoint } from '../three/KonaweViewport';
import { haversineDistanceKm } from '../utils/geoProjection';

export type AppViewMode = '3d' | 'leaflet';

interface ControlDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  viewMode: AppViewMode;
  onChangeViewMode: (m: AppViewMode) => void;
  basemapId: LeafletBasemapId;
  onChangeBasemap: (id: LeafletBasemapId) => void;
  activeBoundaryVertexCount: number;
  activeBoundaryPolyCount: number;
  roadCount: number;
  carCount: number;
  layers: LayerVisibility;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  showAsphaltRoads: boolean;
  onToggleShowAsphaltRoads: () => void;
  showDistancePanel: boolean;
  onToggleDistancePanel: () => void;
  showLockPanel: boolean;
  onToggleLockPanel: () => void;
  lockedLandmarkCount: number;
  totalLandmarkCount: number;
  measureMode: boolean;
  onToggleMeasureMode: () => void;
  measurePoints: MeasurePoint[];
  onClearMeasure: () => void;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  collapsed,
  onToggleCollapse,
  viewMode,
  onChangeViewMode,
  basemapId,
  onChangeBasemap,
  activeBoundaryVertexCount,
  activeBoundaryPolyCount,
  roadCount,
  carCount,
  layers,
  onToggleLayer,
  showAsphaltRoads,
  onToggleShowAsphaltRoads,
  showDistancePanel,
  onToggleDistancePanel,
  showLockPanel,
  onToggleLockPanel,
  lockedLandmarkCount,
  totalLandmarkCount,
  measureMode,
  onToggleMeasureMode,
  measurePoints,
  onClearMeasure,
}) => {
  let totalDistanceKm = 0;
  for (let i = 0; i < measurePoints.length - 1; i++) {
    totalDistanceKm += haversineDistanceKm(
      measurePoints[i].lat,
      measurePoints[i].lon,
      measurePoints[i + 1].lat,
      measurePoints[i + 1].lon
    );
  }

  return (
    <div
      className={`pointer-events-none fixed bottom-4 left-1/2 z-[500] w-[min(960px,95vw)] -translate-x-1/2 transition-transform duration-300 ease-out ${
        collapsed ? 'translate-y-[calc(100%-32px)]' : 'translate-y-0'
      }`}
    >
      {/* Collapse / Expand Handle */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="pointer-events-auto flex items-center gap-1.5 rounded-t-xl border-2 border-b-0 border-slate-900 bg-[#fffdf7] px-4 py-1 text-[11px] font-bold text-slate-900 hover:bg-amber-200 transition-colors whitespace-nowrap"
          title="Pintasan keyboard: H"
        >
          {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          <span>{collapsed ? 'Tampilkan Kontrol (H)' : 'Sembunyikan Kontrol (H)'}</span>
        </button>
      </div>

      {/* Main Cartoon Comic-Card Dock Container */}
      <div className="pointer-events-auto rounded-2xl border-2 border-slate-900 bg-[#fffdf7] p-3.5 shadow-[4px_4px_0_#0f172a] space-y-2.5">
        {/* Top Row: View Mode Switcher + Basemap + Measure */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b-2 border-slate-200 pb-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Synchronized 3D View vs Leaflet 2D Switcher */}
            <div className="flex items-center gap-1 rounded-xl bg-sky-100 p-1 border-2 border-slate-900">
              <button
                type="button"
                onClick={() => onChangeViewMode('3d')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === '3d'
                    ? 'bg-amber-400 text-slate-950 border border-slate-900'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                <Box className="h-3.5 w-3.5" />
                <span>3D View</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeViewMode('leaflet')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'leaflet'
                    ? 'bg-amber-400 text-slate-950 border border-slate-900'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" />
                <span>Leaflet 2D</span>
              </button>
            </div>

            {/* Leaflet Basemap Selector */}
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 border-2 border-slate-900">
              {(['osm', 'satellite'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeBasemap(id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    basemapId === id
                      ? 'bg-emerald-400 text-slate-950 border border-slate-900'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {LEAFLET_BASEMAPS[id].label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {measurePoints.length > 0 && (
              <span className="font-mono-tabular text-xs font-bold text-rose-600 whitespace-nowrap">
                {measurePoints.length} titik
                {measurePoints.length >= 2 && ` · ${totalDistanceKm.toFixed(2)} km`}
              </span>
            )}
            <button
              type="button"
              onClick={onToggleMeasureMode}
              className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                measureMode
                  ? 'bg-rose-400 text-slate-950'
                  : 'bg-slate-100 text-slate-900 hover:bg-amber-200'
              }`}
            >
              <Ruler className="h-3.5 w-3.5" />
              <span>{measureMode ? 'Klik Peta (Ukur)' : 'Ukur Jarak'}</span>
            </button>
            {measurePoints.length > 0 && (
              <button
                type="button"
                onClick={onClearMeasure}
                className="rounded-xl border-2 border-slate-900 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-rose-100 whitespace-nowrap shrink-0"
              >
                Hapus
              </button>
            )}
          </div>
        </div>

        {/* Bottom Row: Active Map Overlays + Road Car Count & Clipped Polygon Count */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'pois', label: 'Penanda Kecamatan' },
                { key: 'landmarks', label: 'Landmark Bangunan' },
              ] as const
            ).map((item) => {
              const active = layers[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onToggleLayer(item.key)}
                  className={`rounded-xl border-2 border-slate-900 px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={onToggleShowAsphaltRoads}
              title="Tampilkan penegasan jalan peta Leaflet (abu-abu gelap)"
              className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                showAsphaltRoads
                  ? 'bg-gray-700 text-white hover:bg-gray-600'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              <Route className="h-3.5 w-3.5" />
              <span>Jalan Peta</span>
            </button>

            <button
              type="button"
              onClick={onToggleDistancePanel}
              title="Lihat jarak dan waktu tempuh antar-landmark dari Google Maps"
              className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                showDistancePanel
                  ? 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                  : 'bg-slate-100 text-slate-800 hover:bg-sky-100'
              }`}
            >
              <Navigation2 className="h-3.5 w-3.5" />
              <span>Jarak Google Maps</span>
            </button>

            <button
              type="button"
              onClick={onToggleLockPanel}
              title="Kunci titik lokasi tiap landmark, simpan sebagai posisi default, atau ekspor JSON/TXT"
              className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                showLockPanel
                  ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                  : 'bg-slate-100 text-slate-800 hover:bg-emerald-100'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{`Kunci Titik (${lockedLandmarkCount}/${totalLandmarkCount})`}</span>
            </button>

            <div className="flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-amber-100 px-2.5 py-1 text-xs font-bold text-slate-900 whitespace-nowrap">
              <Car className="h-3.5 w-3.5 text-rose-600" />
              <span>{`${carCount} truk di ${roadCount} ruas jalan`}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
            <Scissors className="h-3.5 w-3.5 text-emerald-600" />
            <span className="font-mono-tabular">
              {activeBoundaryPolyCount} poligon · {activeBoundaryVertexCount} simpul
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
