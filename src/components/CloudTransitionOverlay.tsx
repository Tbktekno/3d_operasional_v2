import React, { memo, useEffect, useRef, useState } from 'react';

export type CloudTransitionPhase = 'idle' | 'closing' | 'covered' | 'opening';

interface CloudTransitionOverlayProps {
  active: boolean;
  transitionKey: number;
  onFullyCovered: () => void;
  onComplete: () => void;
}

interface PuffSpec {
  cx: number;
  cy: number;
  r: number;
  shade?: string;
}

function easeInOutQuart(t: number): number {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function seeded(i: number, salt: number): number {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// Dense smaller cloud puffs anchored to the leading edge of horizontal bank (1600 x 620)
function buildHorizontalBankPuffs(isTop: boolean): {
  shadows: PuffSpec[];
  mids: PuffSpec[];
  highlights: PuffSpec[];
} {
  const shadows: PuffSpec[] = [];
  const mids: PuffSpec[] = [];
  const highlights: PuffSpec[] = [];

  // Primary leading scalloped ridge (44 smaller puffs across x=0..1600)
  const edgeCount = 44;
  for (let i = 0; i < edgeCount; i++) {
    const t = i / (edgeCount - 1);
    const cx = t * 1600 + (seeded(i, isTop ? 1 : 11) - 0.5) * 20;
    const wave =
      Math.sin(t * Math.PI * 6.5 + (isTop ? 0.3 : 1.9)) * 34 +
      Math.cos(t * Math.PI * 13.0) * 15;
    const baseY = isTop ? 492 + wave : 128 - wave;
    const r = 34 + seeded(i, isTop ? 2 : 12) * 26;

    shadows.push({
      cx: cx + (seeded(i, 21) - 0.5) * 8,
      cy: baseY + (isTop ? 12 : -11),
      r: r + 7,
      shade: isTop ? '#cbd5e1' : '#dbeafe',
    });
    mids.push({
      cx,
      cy: baseY,
      r,
      shade: '#f8fafc',
    });
    highlights.push({
      cx: cx - 4,
      cy: baseY + (isTop ? -9 : 9),
      r: r * 0.8,
      shade: '#ffffff',
    });
  }

  // Mid-band overlapping smaller puffs for lush cotton texture
  const midCount = 36;
  for (let i = 0; i < midCount; i++) {
    const t = i / (midCount - 1);
    const cx = t * 1600 + (seeded(i, isTop ? 3 : 13) - 0.5) * 30;
    const baseY = isTop
      ? 355 + seeded(i, 31) * 115
      : 265 - seeded(i, 32) * 115;
    const r = 38 + seeded(i, isTop ? 4 : 14) * 32;

    shadows.push({
      cx: cx + 3,
      cy: baseY + (isTop ? 10 : -9),
      r: r + 4,
      shade: '#e2e8f0',
    });
    highlights.push({
      cx,
      cy: baseY,
      r,
      shade: '#ffffff',
    });
  }

  // Deep interior smaller puffs so the whole bank feels soft and full
  const deepCount = 30;
  for (let i = 0; i < deepCount; i++) {
    const t = i / (deepCount - 1);
    const cx = t * 1600 + (seeded(i, isTop ? 7 : 17) - 0.5) * 36;
    const baseY = isTop
      ? 220 + seeded(i, 33) * 120
      : 400 - seeded(i, 34) * 120;
    const r = 42 + seeded(i, isTop ? 8 : 18) * 34;

    shadows.push({
      cx,
      cy: baseY + (isTop ? 8 : -8),
      r: r + 4,
      shade: '#e2e8f0',
    });
    highlights.push({
      cx,
      cy: baseY,
      r,
      shade: '#ffffff',
    });
  }

  return { shadows, mids, highlights };
}

// Dense smaller cloud puffs anchored to the leading edge of vertical bank (900 x 900)
function buildVerticalBankPuffs(isLeft: boolean): {
  shadows: PuffSpec[];
  mids: PuffSpec[];
  highlights: PuffSpec[];
} {
  const shadows: PuffSpec[] = [];
  const mids: PuffSpec[] = [];
  const highlights: PuffSpec[] = [];

  // Primary leading scalloped ridge (38 smaller puffs across y=0..900)
  const edgeCount = 38;
  for (let i = 0; i < edgeCount; i++) {
    const t = i / (edgeCount - 1);
    const cy = t * 900 + (seeded(i, isLeft ? 41 : 51) - 0.5) * 18;
    const wave =
      Math.sin(t * Math.PI * 5.5 + (isLeft ? 0.6 : 2.3)) * 40 +
      Math.cos(t * Math.PI * 11.0) * 16;
    const baseX = isLeft ? 768 + wave : 132 - wave;
    const r = 32 + seeded(i, isLeft ? 42 : 52) * 26;

    shadows.push({
      cx: baseX + (isLeft ? 12 : -12),
      cy: cy + 7,
      r: r + 7,
      shade: '#cbd5e1',
    });
    mids.push({
      cx: baseX,
      cy,
      r,
      shade: '#f8fafc',
    });
    highlights.push({
      cx: baseX + (isLeft ? -8 : 8),
      cy: cy - 5,
      r: r * 0.82,
      shade: '#ffffff',
    });
  }

  // Secondary interior overlapping puffs
  const midCount = 32;
  for (let i = 0; i < midCount; i++) {
    const t = i / (midCount - 1);
    const cy = t * 900 + (seeded(i, isLeft ? 43 : 53) - 0.5) * 24;
    const baseX = isLeft
      ? 585 + seeded(i, 61) * 145
      : 315 - seeded(i, 62) * 145;
    const r = 36 + seeded(i, isLeft ? 44 : 54) * 30;

    shadows.push({
      cx: baseX + (isLeft ? 9 : -9),
      cy: cy + 7,
      r: r + 4,
      shade: '#e2e8f0',
    });
    highlights.push({
      cx: baseX,
      cy,
      r,
      shade: '#ffffff',
    });
  }

  // Deep interior puffs
  const deepCount = 26;
  for (let i = 0; i < deepCount; i++) {
    const t = i / (deepCount - 1);
    const cy = t * 900 + (seeded(i, isLeft ? 47 : 57) - 0.5) * 28;
    const baseX = isLeft
      ? 360 + seeded(i, 63) * 195
      : 540 - seeded(i, 64) * 195;
    const r = 42 + seeded(i, isLeft ? 48 : 58) * 32;

    shadows.push({
      cx: baseX + (isLeft ? 8 : -8),
      cy: cy + 6,
      r: r + 4,
      shade: '#e2e8f0',
    });
    highlights.push({
      cx: baseX,
      cy,
      r,
      shade: '#ffffff',
    });
  }

  return { shadows, mids, highlights };
}

const TOP_PUFFS = buildHorizontalBankPuffs(true);
const BOTTOM_PUFFS = buildHorizontalBankPuffs(false);
const LEFT_PUFFS = buildVerticalBankPuffs(true);
const RIGHT_PUFFS = buildVerticalBankPuffs(false);

interface StaticBankLayersProps {
  mistSealRef: React.RefObject<HTMLDivElement | null>;
  topBankRef: React.RefObject<HTMLDivElement | null>;
  bottomBankRef: React.RefObject<HTMLDivElement | null>;
  leftBankRef: React.RefObject<HTMLDivElement | null>;
  rightBankRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * Memoized static SVG cloud banks so animation runs directly via GPU CSS transforms
 * on DOM refs with zero React re-renders per frame.
 */
const StaticCloudBanks = memo<StaticBankLayersProps>(
  ({ mistSealRef, topBankRef, bottomBankRef, leftBankRef, rightBankRef }) => (
    <>
      {/* Soft luminous cloud-mist veil sealing the center smoothly */}
      <div
        ref={mistSealRef}
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, #ffffff 0%, #f8fafc 58%, #f1f5f9 100%)',
          opacity: 0,
          willChange: 'opacity',
        }}
      />

      {/* Top Cloud Bank */}
      <div
        ref={topBankRef}
        className="absolute -top-[10%] -left-[12%] h-[76%] w-[124%]"
        style={{
          transform: 'translate3d(0, -110%, 0) scale(0.95)',
          opacity: 0,
          willChange: 'transform, opacity',
        }}
      >
        <svg
          viewBox="0 0 1600 620"
          preserveAspectRatio="xMidYMax slice"
          className="h-full w-full"
        >
          <defs>
            <linearGradient id="cocCloudTopSmooth" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="76%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#e2e8f0" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="1600" height="480" fill="url(#cocCloudTopSmooth)" />
          <g opacity="0.78">
            {TOP_PUFFS.shadows.map((puff, idx) => (
              <circle
                key={`ts-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#cbd5e1'}
              />
            ))}
          </g>
          <g>
            {TOP_PUFFS.mids.map((puff, idx) => (
              <circle
                key={`tm-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#f8fafc'}
              />
            ))}
          </g>
          <g>
            {TOP_PUFFS.highlights.map((puff, idx) => (
              <circle
                key={`th-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#ffffff'}
              />
            ))}
          </g>
        </svg>
      </div>

      {/* Bottom Cloud Bank */}
      <div
        ref={bottomBankRef}
        className="absolute -bottom-[10%] -left-[12%] h-[76%] w-[124%]"
        style={{
          transform: 'translate3d(0, 110%, 0) scale(0.95)',
          opacity: 0,
          willChange: 'transform, opacity',
        }}
      >
        <svg
          viewBox="0 0 1600 620"
          preserveAspectRatio="xMidYMin slice"
          className="h-full w-full"
        >
          <defs>
            <linearGradient id="cocCloudBottomSmooth" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#e2e8f0" />
              <stop offset="35%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#ffffff" />
            </linearGradient>
          </defs>
          <rect x="0" y="140" width="1600" height="480" fill="url(#cocCloudBottomSmooth)" />
          <g opacity="0.78">
            {BOTTOM_PUFFS.shadows.map((puff, idx) => (
              <circle
                key={`bs-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#dbeafe'}
              />
            ))}
          </g>
          <g>
            {BOTTOM_PUFFS.mids.map((puff, idx) => (
              <circle
                key={`bm-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#f8fafc'}
              />
            ))}
          </g>
          <g>
            {BOTTOM_PUFFS.highlights.map((puff, idx) => (
              <circle
                key={`bh-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#ffffff'}
              />
            ))}
          </g>
        </svg>
      </div>

      {/* Left Foreground Billowing Cloud Bank */}
      <div
        ref={leftBankRef}
        className="absolute -top-[10%] -left-[10%] h-[120%] w-[74%]"
        style={{
          transform: 'translate3d(-110%, 0, 0) scale(0.94)',
          opacity: 0,
          willChange: 'transform, opacity',
        }}
      >
        <div
          className="absolute inset-y-0 left-0 w-[68%]"
          style={{
            background: 'linear-gradient(90deg, #ffffff 0%, #f8fafc 85%, #e2e8f0 100%)',
          }}
        />
        <svg
          viewBox="0 0 900 900"
          preserveAspectRatio="xMaxYMid slice"
          className="relative h-full w-full"
        >
          <defs>
            <linearGradient id="cocCloudLeftSmooth" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="74%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#e2e8f0" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="760" height="900" fill="url(#cocCloudLeftSmooth)" />
          <g opacity="0.8">
            {LEFT_PUFFS.shadows.map((puff, idx) => (
              <circle
                key={`ls-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#cbd5e1'}
              />
            ))}
          </g>
          <g>
            {LEFT_PUFFS.mids.map((puff, idx) => (
              <circle
                key={`lm-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#f8fafc'}
              />
            ))}
          </g>
          <g>
            {LEFT_PUFFS.highlights.map((puff, idx) => (
              <circle
                key={`lh-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#ffffff'}
              />
            ))}
          </g>
        </svg>
      </div>

      {/* Right Foreground Billowing Cloud Bank */}
      <div
        ref={rightBankRef}
        className="absolute -top-[10%] -right-[10%] h-[120%] w-[74%]"
        style={{
          transform: 'translate3d(110%, 0, 0) scale(0.94)',
          opacity: 0,
          willChange: 'transform, opacity',
        }}
      >
        <div
          className="absolute inset-y-0 right-0 w-[68%]"
          style={{
            background: 'linear-gradient(270deg, #ffffff 0%, #f8fafc 85%, #e2e8f0 100%)',
          }}
        />
        <svg
          viewBox="0 0 900 900"
          preserveAspectRatio="xMinYMid slice"
          className="relative h-full w-full"
        >
          <defs>
            <linearGradient id="cocCloudRightSmooth" x1="1" y1="0" x2="0" y2="0">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="74%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#e2e8f0" />
            </linearGradient>
          </defs>
          <rect x="140" y="0" width="760" height="900" fill="url(#cocCloudRightSmooth)" />
          <g opacity="0.8">
            {RIGHT_PUFFS.shadows.map((puff, idx) => (
              <circle
                key={`rs-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#cbd5e1'}
              />
            ))}
          </g>
          <g>
            {RIGHT_PUFFS.mids.map((puff, idx) => (
              <circle
                key={`rm-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#f8fafc'}
              />
            ))}
          </g>
          <g>
            {RIGHT_PUFFS.highlights.map((puff, idx) => (
              <circle
                key={`rh-${idx}`}
                cx={puff.cx}
                cy={puff.cy}
                r={puff.r}
                fill={puff.shade || '#ffffff'}
              />
            ))}
          </g>
        </svg>
      </div>
    </>
  )
);

StaticCloudBanks.displayName = 'StaticCloudBanks';

/**
 * Full-screen Clash of Clans-style billowing cloud transition overlay.
 * Four cohesive banks of dense smaller cloud puffs glide smoothly from all edges
 * via zero-re-render GPU transforms until sealing the screen, then part smoothly.
 */
export const CloudTransitionOverlay: React.FC<CloudTransitionOverlayProps> = ({
  active,
  transitionKey,
  onFullyCovered,
  onComplete,
}) => {
  const [visible, setVisible] = useState(false);
  const callbacksRef = useRef({ onFullyCovered, onComplete });
  callbacksRef.current = { onFullyCovered, onComplete };

  const mistSealRef = useRef<HTMLDivElement | null>(null);
  const topBankRef = useRef<HTMLDivElement | null>(null);
  const bottomBankRef = useRef<HTMLDivElement | null>(null);
  const leftBankRef = useRef<HTMLDivElement | null>(null);
  const rightBankRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }

    setVisible(true);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const closeDurationMs = reducedMotion ? 200 : 820;
    const holdDurationMs = reducedMotion ? 100 : 170;
    const openDurationMs = reducedMotion ? 220 : 880;

    let rafId = 0;
    let holdTimer = 0;
    let cancelled = false;
    let coveredFired = false;

    const applyProgress = (p: number) => {
      const clamped = Math.max(0, Math.min(1, p));
      const pHoriz = easeInOutSine(Math.min(1, clamped * 1.04));
      const pVert = easeInOutSine(Math.max(0, Math.min(1, clamped * 0.96 + 0.04 * clamped)));

      const leftOffsetPct = -108 * (1 - pHoriz);
      const rightOffsetPct = 108 * (1 - pHoriz);
      const topOffsetPct = -108 * (1 - pVert);
      const bottomOffsetPct = 108 * (1 - pVert);

      const bankOpacity = Math.min(1, clamped / 0.14);
      const mistRaw = Math.max(0, Math.min(1, (clamped - 0.5) / 0.38));
      const mistOpacity = easeInOutSine(mistRaw);

      if (mistSealRef.current) {
        mistSealRef.current.style.opacity = mistOpacity.toFixed(3);
      }
      if (topBankRef.current) {
        const driftX = -2.2 * (1 - pVert);
        const scale = 0.95 + clamped * 0.08;
        topBankRef.current.style.transform = `translate3d(${driftX.toFixed(
          2
        )}%, ${topOffsetPct.toFixed(2)}%, 0) scale(${scale.toFixed(4)})`;
        topBankRef.current.style.opacity = bankOpacity.toFixed(3);
      }
      if (bottomBankRef.current) {
        const driftX = 2.2 * (1 - pVert);
        const scale = 0.95 + clamped * 0.08;
        bottomBankRef.current.style.transform = `translate3d(${driftX.toFixed(
          2
        )}%, ${bottomOffsetPct.toFixed(2)}%, 0) scale(${scale.toFixed(4)})`;
        bottomBankRef.current.style.opacity = bankOpacity.toFixed(3);
      }
      if (leftBankRef.current) {
        const driftY = -1.8 * (1 - pHoriz);
        const scale = 0.94 + clamped * 0.09;
        leftBankRef.current.style.transform = `translate3d(${leftOffsetPct.toFixed(
          2
        )}%, ${driftY.toFixed(2)}%, 0) scale(${scale.toFixed(4)})`;
        leftBankRef.current.style.opacity = bankOpacity.toFixed(3);
      }
      if (rightBankRef.current) {
        const driftY = 1.8 * (1 - pHoriz);
        const scale = 0.94 + clamped * 0.09;
        rightBankRef.current.style.transform = `translate3d(${rightOffsetPct.toFixed(
          2
        )}%, ${driftY.toFixed(2)}%, 0) scale(${scale.toFixed(4)})`;
        rightBankRef.current.style.opacity = bankOpacity.toFixed(3);
      }
    };

    const startTime = performance.now();
    applyProgress(0);

    const runOpen = (openStartMs: number) => {
      if (cancelled) return;
      const tickOpen = (now: number) => {
        if (cancelled) return;
        const raw = Math.min(1, (now - openStartMs) / openDurationMs);
        const eased = easeInOutQuart(raw);
        applyProgress(1 - eased);

        if (raw < 1) {
          rafId = requestAnimationFrame(tickOpen);
        } else {
          applyProgress(0);
          setVisible(false);
          callbacksRef.current.onComplete();
        }
      };
      rafId = requestAnimationFrame(tickOpen);
    };

    const tickClose = (now: number) => {
      if (cancelled) return;
      const raw = Math.min(1, (now - startTime) / closeDurationMs);
      const eased = easeInOutQuart(raw);
      applyProgress(eased);

      if (raw < 1) {
        rafId = requestAnimationFrame(tickClose);
      } else {
        applyProgress(1);
        if (!coveredFired) {
          coveredFired = true;
          callbacksRef.current.onFullyCovered();
        }
        holdTimer = window.setTimeout(() => {
          runOpen(performance.now());
        }, holdDurationMs);
      }
    };

    rafId = requestAnimationFrame(tickClose);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(holdTimer);
    };
  }, [active, transitionKey]);

  if (!active && !visible) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-[900] overflow-hidden select-none"
      aria-hidden="true"
    >
      <StaticCloudBanks
        mistSealRef={mistSealRef}
        topBankRef={topBankRef}
        bottomBankRef={bottomBankRef}
        leftBankRef={leftBankRef}
        rightBankRef={rightBankRef}
      />
    </div>
  );
};
