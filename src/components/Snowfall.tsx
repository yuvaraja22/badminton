import type { CSSProperties } from 'react';
import { cn } from '../lib/cn';
import { toggleSnowTheme, useThemePref } from '../lib/theme';

type FlakeKind = 'crystal' | 'asterisk' | 'gem';

interface FlakeSpec {
  id: number;
  kind: FlakeKind;
  xPct: number;
  restYPct: number;
  size: number;
  opacity: number;
  fallSec: number;
  fallDelaySec: number;
  swayPx: number;
  swaySec: number;
  swayDelaySec: number;
  spinSec: number;
  spinDelaySec: number;
  ccw: boolean;
  desktopOnly: boolean;
}

/** Deterministic pseudo-random helper in [0, 1) so flake layout stays pure and clump-free. */
function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function buildFlakes(count: number): readonly FlakeSpec[] {
  const flakes: FlakeSpec[] = [];
  for (let i = 0; i < count; i++) {
    const r1 = hash01(i * 7 + 1);
    const r2 = hash01(i * 7 + 2);
    const r3 = hash01(i * 7 + 3);
    const r4 = hash01(i * 7 + 4);
    const r5 = hash01(i * 7 + 5);

    // Three depth layers: distant faint asterisks, mid-ground crystals, and nearer crisp snowflakes.
    const tier = i % 3;
    const kind: FlakeKind = tier === 0 ? 'asterisk' : tier === 1 ? (i % 6 === 1 ? 'gem' : 'crystal') : i % 4 === 2 ? 'gem' : 'crystal';

    const size = tier === 0 ? 7 + r1 * 2.5 : tier === 1 ? 10.5 + r1 * 2.5 : 13.5 + r1 * 3;
    const opacity = tier === 0 ? 0.28 + r2 * 0.14 : tier === 1 ? 0.48 + r2 * 0.16 : 0.64 + r2 * 0.18;
    const fallSec = tier === 0 ? 20 + r3 * 7 : tier === 1 ? 14.5 + r3 * 5.5 : 10.5 + r3 * 4.5;
    const swayPx = tier === 0 ? 14 + r4 * 8 : tier === 1 ? 20 + r4 * 12 : 26 + r4 * 14;
    const swaySec = tier === 0 ? 6.2 + r5 * 2.8 : tier === 1 ? 5.0 + r5 * 2.4 : 4.2 + r5 * 2.0;
    const spinSec = 18 + r2 * 18;

    // Stratified horizontal spacing with subtle jitter avoids both gridlines and empty gaps.
    const xPct = ((i + 0.2 + r1 * 0.6) / count) * 94 + 3;
    // Golden-ratio vertical phase spreads flakes evenly across the screen immediately at t = 0.
    const phase = (i * 0.61803398875 + r3 * 0.12) % 1;

    flakes.push({
      id: i,
      kind,
      xPct: Number(xPct.toFixed(2)),
      restYPct: Number((phase * 86 + 6).toFixed(2)),
      size: Number(size.toFixed(1)),
      opacity: Number(opacity.toFixed(2)),
      fallSec: Number(fallSec.toFixed(2)),
      fallDelaySec: Number((-phase * fallSec).toFixed(2)),
      swayPx: Number(swayPx.toFixed(1)),
      swaySec: Number(swaySec.toFixed(2)),
      swayDelaySec: Number((-r4 * swaySec).toFixed(2)),
      spinSec: Number(spinSec.toFixed(2)),
      spinDelaySec: Number((-r5 * spinSec).toFixed(2)),
      ccw: i % 2 === 1,
      // Half the flakes render on sm+ only so mobile screens keep the same airy density.
      desktopOnly: i % 2 === 1,
    });
  }
  return flakes;
}

const FLAKES = buildFlakes(34);

/** Classic 6-branched winter crystal with crisp chevrons on each arm. */
function CrystalFlake({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {[0, 60, 120].map((deg) => (
        <g key={deg} transform={deg ? `rotate(${deg} 12 12)` : undefined}>
          <path d="M12 2.4V21.6M9.5 4.4L12 6.7L14.5 4.4M9.5 19.6L12 17.3L14.5 19.6" />
        </g>
      ))}
    </svg>
  );
}

/** Delicate 6-spoke frost star for distant flakes and the subtle corner toggle. */
function AsteriskFlake({ size, strokeWidth = 1.7 }: { size: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round">
      {[0, 60, 120].map((deg) => (
        <path key={deg} d="M12 3.2V20.8" transform={deg ? `rotate(${deg} 12 12)` : undefined} />
      ))}
    </svg>
  );
}

/** 6-armed snowflake with a crisp inner crystal ring for visual variety. */
function GemFlake({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12,9.3 14.3,10.65 14.3,13.35 12,14.7 9.7,13.35 9.7,10.65" />
      {[0, 60, 120].map((deg) => (
        <g key={deg} transform={deg ? `rotate(${deg} 12 12)` : undefined}>
          <path d="M12 2.5V9.3M12 14.7V21.5M9.9 5L12 6.9L14.1 5M9.9 19L12 17.1L14.1 19" />
        </g>
      ))}
    </svg>
  );
}

/**
 * Renders gently falling blue snowflakes across the UI when the Snow theme is active,
 * plus a subtle circular corner toggle on tablet/desktop screens.
 */
export function Snowfall() {
  const [pref] = useThemePref();
  const active = pref === 'snow';

  return (
    <>
      {active && (
        <div
          aria-hidden="true"
          data-snowfall="active"
          className="pointer-events-none fixed inset-0 z-[60] overflow-hidden select-none"
        >
          {FLAKES.map((f) => {
            const dropStyle = {
              '--sf-x': `${f.xPct}%`,
              '--sf-rest-y': `${f.restYPct}%`,
              '--sf-fall': `${f.fallSec}s`,
              '--sf-delay': `${f.fallDelaySec}s`,
              opacity: f.opacity,
            } as CSSProperties;
            const swayStyle = {
              '--sf-sway': `${f.swayPx}px`,
              '--sf-sway-dur': `${f.swaySec}s`,
              '--sf-sway-delay': `${f.swayDelaySec}s`,
            } as CSSProperties;
            const spinStyle = {
              '--sf-spin-dur': `${f.spinSec}s`,
              '--sf-spin-delay': `${f.spinDelaySec}s`,
            } as CSSProperties;

            return (
              <span key={f.id} className={cn('snowflake-drop', f.desktopOnly && 'hidden sm:block')} style={dropStyle}>
                <span className="snowflake-sway" style={swayStyle}>
                  <span className={cn('snowflake-spin', f.ccw && 'snowflake-spin-ccw')} style={spinStyle}>
                    {f.kind === 'asterisk' ? (
                      <AsteriskFlake size={f.size} />
                    ) : f.kind === 'gem' ? (
                      <GemFlake size={f.size} />
                    ) : (
                      <CrystalFlake size={f.size} />
                    )}
                  </span>
                </span>
              </span>
            );
          })}
        </div>
      )}

      <button
        type="button"
        onClick={toggleSnowTheme}
        aria-pressed={active}
        aria-label={active ? 'Turn off snow theme' : 'Turn on snow theme'}
        title={active ? 'Turn off snow theme' : 'Snow theme'}
        className={cn(
          'fixed right-4 bottom-4 z-[45] hidden size-9 cursor-pointer items-center justify-center rounded-full border backdrop-blur-md transition sm:inline-flex',
          active
            ? 'border-[#6d8bd4]/75 bg-surface/85 text-[#5b7bc7] shadow-[0_4px_14px_-4px_rgb(44_92_197/0.28)] hover:border-[#496bc2] hover:bg-surface hover:text-[#2c5cc5]'
            : 'border-line/90 bg-surface/75 text-muted/85 shadow-sm hover:border-line hover:bg-surface hover:text-ink',
        )}
      >
        <AsteriskFlake size={16} strokeWidth={1.65} />
      </button>
    </>
  );
}
