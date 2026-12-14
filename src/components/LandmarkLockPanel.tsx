import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  FileJson,
  FileText,
  Lock,
  MapPin,
  Save,
  Search,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type { KonaweBuildingLandmark } from '../data/konaweLandmarks';

interface LandmarkLockPanelProps {
  open: boolean;
  onClose: () => void;
  landmarks: KonaweBuildingLandmark[];
  lockedLabels: string[];
  selectedLandmarkLabel: string | null;
  savingDefault: boolean;
  saveStatusMessage: string | null;
  onToggleLockLandmark: (label: string) => void;
  onLockAll: () => void;
  onUnlockAll: () => void;
  onSaveDefault: () => void;
  onDownloadJson: () => void;
  onDownloadTxt: () => void;
  onImportFile: (content: string) => void;
  onFocusLandmark: (lm: KonaweBuildingLandmark) => void;
}

type LockFilter = 'all' | 'locked' | 'unlocked';

function getBuildingTypeLabel(t: KonaweBuildingLandmark['buildingType']): string {
  if (t === 'office') return 'Kantor';
  if (t === 'bulog') return 'Gudang Bulog';
  if (t === 'warehouse') return 'Gudang';
  return 'Pabrik Padi';
}

export const LandmarkLockPanel: React.FC<LandmarkLockPanelProps> = ({
  open,
  onClose,
  landmarks,
  lockedLabels,
  selectedLandmarkLabel,
  savingDefault,
  saveStatusMessage,
  onToggleLockLandmark,
  onLockAll,
  onUnlockAll,
  onSaveDefault,
  onDownloadJson,
  onDownloadTxt,
  onImportFile,
  onFocusLandmark,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LockFilter>('all');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const lockedSet = useMemo(() => new Set(lockedLabels), [lockedLabels]);
  const lockedCount = lockedSet.size;
  const allLocked = landmarks.length > 0 && lockedCount >= landmarks.length;

  const filteredLandmarks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return landmarks.filter((lm) => {
      if (q && !lm.label.toLowerCase().includes(q)) return false;
      const isLocked = lockedSet.has(lm.label);
      if (filter === 'locked' && !isLocked) return false;
      if (filter === 'unlocked' && isLocked) return false;
      return true;
    });
  }, [landmarks, query, filter, lockedSet]);

  if (!open) return null;

  return (
    <aside className="pointer-events-auto fixed top-4 right-4 z-[550] flex max-h-[calc(100vh-140px)] w-[min(440px,94vw)] flex-col rounded-2xl border-2 border-slate-900 bg-[#fffdf7] shadow-[4px_4px_0_#0f172a]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b-2 border-slate-200 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Lock className="h-4 w-4 shrink-0 text-emerald-700" />
            <h2 className="truncate text-sm font-extrabold text-slate-900">
              Kunci Titik Lokasi Landmark
            </h2>
          </div>
          <p className="mt-0.5 text-[11px] font-medium text-slate-600">
            {lockedCount} dari {landmarks.length} landmark terkunci sebagai posisi tetap
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border-2 border-slate-900 bg-slate-100 p-1 text-slate-800 hover:bg-rose-200"
          aria-label="Tutup panel kunci landmark"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Bulk Lock & Default Save Controls */}
      <div className="space-y-2 border-b-2 border-slate-200 bg-amber-50/60 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={allLocked ? onUnlockAll : onLockAll}
            className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
              allLocked
                ? 'bg-amber-300 text-slate-950 hover:bg-amber-200'
                : 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
            }`}
          >
            {allLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            <span>{allLocked ? 'Buka Semua Kunci' : 'Kunci Semua Landmark'}</span>
          </button>

          <button
            type="button"
            disabled={savingDefault}
            onClick={onSaveDefault}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-slate-900 bg-sky-400 px-3 py-1.5 text-[11px] font-extrabold text-slate-950 hover:bg-sky-300 disabled:opacity-60"
            title="Simpan posisi landmark sekarang (dan status kuncinya) sebagai posisi bawaan saat aplikasi dibuka"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingDefault ? 'Menyimpan...' : 'Simpan Posisi Default'}</span>
          </button>
        </div>

        {/* JSON / TXT Export & Import Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onDownloadJson}
            className="flex flex-1 items-center justify-center gap-1 rounded-xl border-2 border-slate-900 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-900 hover:bg-emerald-100"
            title="Unduh semua posisi & status kunci landmark ke file JSON"
          >
            <FileJson className="h-3.5 w-3.5 text-emerald-700" />
            <span>Simpan JSON</span>
          </button>

          <button
            type="button"
            onClick={onDownloadTxt}
            className="flex flex-1 items-center justify-center gap-1 rounded-xl border-2 border-slate-900 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-900 hover:bg-sky-100"
            title="Unduh semua posisi & status kunci landmark ke file TXT"
          >
            <FileText className="h-3.5 w-3.5 text-blue-700" />
            <span>Simpan TXT</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-1 rounded-xl border-2 border-slate-900 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-900 hover:bg-amber-100"
            title="Muat posisi landmark dari file JSON atau TXT yang tersimpan"
          >
            <Upload className="h-3.5 w-3.5 text-amber-700" />
            <span>Muat File</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.txt,application/json,text/plain"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') {
                  onImportFile(reader.result);
                }
              };
              reader.readAsText(file);
              e.target.value = '';
            }}
          />
        </div>

        {saveStatusMessage && (
          <div className="flex items-center gap-1.5 rounded-xl border border-emerald-400 bg-emerald-100 px-2.5 py-1.5 text-[11px] font-bold text-emerald-950">
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
            <span>{saveStatusMessage}</span>
          </div>
        )}
      </div>

      {/* Search + Lock Filter Bar */}
      <div className="flex items-center gap-2 border-b-2 border-slate-200 px-4 py-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari landmark..."
            className="w-full rounded-xl border-2 border-slate-900 bg-white py-1 pr-2.5 pl-8 text-xs font-semibold text-slate-900 placeholder:text-slate-400"
          />
        </div>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as LockFilter)}
          className="rounded-xl border-2 border-slate-900 bg-white px-2 py-1 text-[11px] font-bold text-slate-900"
          aria-label="Filter status kunci landmark"
        >
          <option value="all">Semua ({landmarks.length})</option>
          <option value="locked">Terkunci ({lockedCount})</option>
          <option value="unlocked">Terbuka ({landmarks.length - lockedCount})</option>
        </select>
      </div>

      {/* Per-Landmark List */}
      <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-200">
        {filteredLandmarks.map((lm) => {
          const isLocked = lockedSet.has(lm.label);
          const isSelected = selectedLandmarkLabel === lm.label;
          return (
            <div
              key={lm.label}
              className={`flex items-center justify-between gap-2 px-4 py-2 transition-colors ${
                isSelected ? 'bg-amber-100/80' : 'hover:bg-slate-50'
              }`}
            >
              <button
                type="button"
                onClick={() => onFocusLandmark(lm)}
                className="min-w-0 flex-1 text-left"
                title="Klik untuk zoom langsung ke lokasi landmark ini"
              >
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-slate-900">{lm.label}</span>
                  <span className="shrink-0 rounded-md border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-700">
                    {getBuildingTypeLabel(lm.buildingType)}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1 font-mono-tabular text-[10px] font-semibold text-slate-600">
                  <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                  <span>
                    {lm.lat.toFixed(6)}, {lm.lon.toFixed(6)}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onToggleLockLandmark(lm.label)}
                className={`flex shrink-0 items-center gap-1 rounded-xl border-2 border-slate-900 px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  isLocked
                    ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                    : 'bg-white text-slate-800 hover:bg-amber-200'
                }`}
                title={
                  isLocked
                    ? `Buka kunci titik lokasi ${lm.label}`
                    : `Kunci titik lokasi ${lm.label} agar tidak bergeser`
                }
              >
                {isLocked ? (
                  <>
                    <Lock className="h-3 w-3" />
                    <span>Terkunci</span>
                  </>
                ) : (
                  <>
                    <Unlock className="h-3 w-3" />
                    <span>Kunci</span>
                  </>
                )}
              </button>
            </div>
          );
        })}

        {filteredLandmarks.length === 0 && (
          <div className="px-4 py-6 text-center text-xs font-semibold text-slate-500">
            Tidak ada landmark yang cocok.
          </div>
        )}
      </div>
    </aside>
  );
};
