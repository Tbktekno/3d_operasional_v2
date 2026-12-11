import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Film,
  Pause,
  Play,
  RotateCcw,
  Square,
} from 'lucide-react';
import {
  ANIMATION_PRESETS,
  type AnimationPlaybackState,
  type AnimationPresetId,
} from '../three/satelliteAnimation';
import type { AppViewMode } from './ControlDock';

interface AnimationDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  viewMode: AppViewMode;
  animationState: AnimationPlaybackState;
  onTogglePlay: () => void;
  onSelectPreset: (preset: AnimationPresetId) => void;
  onSeek: (progress: number) => void;
  onChangeSpeed: (speed: number) => void;
  onReset: () => void;
  canRecordVideo: boolean;
  isRecordingVideo: boolean;
  onToggleRecordVideo: () => void;
}

export const AnimationDock: React.FC<AnimationDockProps> = ({
  collapsed,
  onToggleCollapse,
  viewMode,
  animationState,
  onTogglePlay,
  onSelectPreset,
  onSeek,
  onChangeSpeed,
  onReset,
  canRecordVideo,
  isRecordingVideo,
  onToggleRecordVideo,
}) => {
  const presetMeta = ANIMATION_PRESETS[animationState.preset];
  const currentSec = animationState.progress * presetMeta.durationSec;

  return (
    <section
      aria-label="Dock Kontrol Animasi Peta"
      className={`pointer-events-none fixed bottom-4 left-1/2 z-[500] w-[min(780px,94vw)] -translate-x-1/2 transition-transform duration-300 ease-out ${
        collapsed ? 'translate-y-[calc(100%-30px)]' : 'translate-y-0'
      }`}
    >
      {/* Independent Animation Dock Collapse Handle */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="pointer-events-auto flex items-center gap-1.5 rounded-t-lg border border-b-0 border-white/12 bg-[#0e161f]/95 px-4 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap"
          title="Pintasan keyboard: H"
        >
          {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          <span>{collapsed ? 'Tampilkan Dock Animasi (H)' : 'Sembunyikan Dock Animasi (H)'}</span>
        </button>
      </div>

      {/* Animation Sequencer Body */}
      <div className="pointer-events-auto rounded-xl border border-white/12 bg-[#0e161f]/95 p-3.5 shadow-2xl space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onTogglePlay}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                animationState.playing
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              }`}
            >
              {animationState.playing ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>Jeda Animasi</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Putar Animasi</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onReset}
              className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
              title="Ulangi animasi dari awal"
              aria-label="Ulangi animasi dari awal"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            {/* Camera Sequence Presets */}
            <div className="flex items-center gap-1 rounded-lg bg-[#080d13] p-1">
              {(['flythrough', 'reveal2d3d', 'orbit360'] as const).map((pId) => (
                <button
                  key={pId}
                  type="button"
                  onClick={() => onSelectPreset(pId)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    animationState.preset === pId
                      ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-500/40'
                      : 'text-slate-400 hover:text-slate-100 border border-transparent'
                  }`}
                >
                  {ANIMATION_PRESETS[pId].label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Playback Speed Multiplier */}
            <div className="flex items-center gap-0.5 rounded-lg bg-[#080d13] p-0.5">
              {[0.5, 1, 2].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onChangeSpeed(spd)}
                  className={`rounded px-2 py-0.5 font-mono-tabular text-[11px] transition-colors whitespace-nowrap ${
                    animationState.speed === spd
                      ? 'bg-slate-200 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            {viewMode === '3d' && canRecordVideo && (
              <button
                type="button"
                onClick={onToggleRecordVideo}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isRecordingVideo
                    ? 'border-rose-400 bg-rose-500 text-white'
                    : 'border-white/12 bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                {isRecordingVideo ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    <span>Simpan Video</span>
                  </>
                ) : (
                  <>
                    <Film className="h-3.5 w-3.5" />
                    <span>Rekam WebM</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Timeline Scrubber & Live Shot Label */}
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(animationState.progress * 1000)}
            onChange={(e) => onSeek(Number(e.target.value) / 1000)}
            aria-label="Timeline animasi peta"
            className="h-1.5 flex-1 cursor-pointer accent-emerald-400 bg-slate-800 rounded-lg"
          />
          <span className="font-mono-tabular text-[11px] text-slate-300 whitespace-nowrap">
            {currentSec.toFixed(1)}s / {presetMeta.durationSec}s
          </span>
          <span className="hidden sm:inline text-[11px] text-emerald-300 truncate max-w-[200px]">
            {animationState.shotLabel}
          </span>
        </div>
      </div>
    </section>
  );
};
