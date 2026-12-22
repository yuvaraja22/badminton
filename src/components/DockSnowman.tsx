import { useEffect, useRef, useState } from 'react';
import { useThemePref } from '../lib/theme';

type SnowmanPhase = 'walking' | 'drop' | 'reach' | 'lift' | 'settle';

interface AnimationState {
  phase: SnowmanPhase;
  /** Seconds elapsed in the current phase (or walk cycle). */
  phaseTime: number;
  walkClock: number;
  /** Horizontal center x inside the dock bar (px). */
  x: number;
  /** 1 = walking right, -1 = walking left. */
  dir: 1 | -1;
  /** Dock bar width in px. */
  trackWidth: number;
}

const EDGE_INSET = 30;
const WALK_SPEED = 24; // px/s — unhurried cozy waddle
const DROP_DUR = 0.68;
const REACH_DUR = 0.44;
const LIFT_DUR = 0.62;
const SETTLE_DUR = 0.36;

// Geometry constants in the SVG's 44×48 viewBox (base rests at y=46.7).
const HEAD_REST_X = 18.5;
const HEAD_REST_Y = 25.0; // 16.5 + 25.0 + 5.2 radius = 46.7 (flush with dock rim)
const HEAD_REST_ROT = 104;

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function easeInOut(t: number): number {
  const u = clamp01(t);
  return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeOutBack(t: number): number {
  const u = clamp01(t) - 1;
  const c1 = 1.7;
  const c3 = c1 + 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface FramePose {
  bodyY: number;
  bodyLean: number;
  bodyScaleY: number;
  headX: number;
  headY: number;
  headRot: number;
  leftArmRot: number;
  rightArmRot: number;
  scarfWag: number;
  surprised: boolean;
}

/** Pure pose evaluator for a given animation phase & timestamp so every transition connects smoothly. */
function evaluatePose(state: AnimationState, reducedMotion: boolean): FramePose {
  if (state.phase === 'walking') {
    if (reducedMotion) {
      return {
        bodyY: 0,
        bodyLean: 0,
        bodyScaleY: 1,
        headX: 0,
        headY: 0,
        headRot: 0,
        leftArmRot: 0,
        rightArmRot: 0,
        scarfWag: 0,
        surprised: false,
      };
    }
    const w = state.walkClock * 6.8;
    const step = Math.sin(w);
    const hop = Math.abs(step);
    return {
      bodyY: -hop * 2.1,
      bodyLean: step * 5.2,
      bodyScaleY: 1 + (hop - 0.5) * 0.03,
      headX: 0,
      headY: -hop * 0.35,
      headRot: Math.sin(w - 0.5) * 2.8,
      leftArmRot: step * 14,
      rightArmRot: -step * 14,
      scarfWag: Math.sin(w * 1.15 - 0.6) * 7,
      surprised: false,
    };
  }

  if (state.phase === 'drop') {
    const t = clamp01(state.phaseTime / DROP_DUR);
    if (t < 0.66) {
      // Parabolic pop off shoulders and tumble down onto the dock rim.
      const u = t / 0.66;
      const headX = lerp(0, HEAD_REST_X - 2.2, easeOutCubic(u));
      // Start with a little upward pop (-6px) then accelerate down under gravity to HEAD_REST_Y.
      const headY = -6 * Math.sin(u * Math.PI * 0.65) + HEAD_REST_Y * u * u;
      const headRot = lerp(0, HEAD_REST_ROT - 12, u);
      const jolt = Math.sin(Math.min(1, u * 2.2) * Math.PI);
      return {
        bodyY: jolt * 1.4,
        bodyLean: -jolt * 9,
        bodyScaleY: 1 - jolt * 0.08,
        headX,
        headY,
        headRot,
        leftArmRot: lerp(0, 52, easeOutCubic(Math.min(1, u * 1.8))),
        rightArmRot: lerp(0, -62, easeOutCubic(Math.min(1, u * 1.8))),
        scarfWag: -10 * jolt,
        surprised: true,
      };
    }
    // Small cushioned snowy bounce and settle on the bar.
    const u = (t - 0.66) / 0.34;
    const bounce = Math.sin(u * Math.PI) * (1 - u * 0.35);
    return {
      bodyY: 0,
      bodyLean: lerp(-2, 4, easeInOut(u)),
      bodyScaleY: 1,
      headX: lerp(HEAD_REST_X - 2.2, HEAD_REST_X, easeOutCubic(u)),
      headY: HEAD_REST_Y - bounce * 4.2,
      headRot: lerp(HEAD_REST_ROT - 12, HEAD_REST_ROT, easeOutCubic(u)),
      leftArmRot: lerp(52, 68, easeInOut(u)),
      rightArmRot: lerp(-62, -26, easeInOut(u)),
      scarfWag: 4 * bounce,
      surprised: true,
    };
  }

  if (state.phase === 'reach') {
    // Lean down over the bar and reach both twig arms forward to scoop up the head.
    const u = easeInOut(state.phaseTime / REACH_DUR);
    return {
      bodyY: lerp(0, 2.2, u),
      bodyLean: lerp(4, 24, u),
      bodyScaleY: lerp(1, 0.96, u),
      headX: HEAD_REST_X,
      headY: HEAD_REST_Y,
      headRot: HEAD_REST_ROT,
      leftArmRot: lerp(68, 168, u),
      rightArmRot: lerp(-26, 54, u),
      scarfWag: lerp(0, -10, u),
      surprised: true,
    };
  }

  if (state.phase === 'lift') {
    // Scoop the head in an upward arc while straightening posture and uprighting the head.
    const u = easeInOut(state.phaseTime / LIFT_DUR);
    const arcLift = Math.sin(u * Math.PI);
    const headX = lerp(HEAD_REST_X, 0, u) + arcLift * 3.5;
    const headY = lerp(HEAD_REST_Y, -3.5, u) - arcLift * 5.0;
    const headRot = lerp(HEAD_REST_ROT, 0, easeOutCubic(u));
    return {
      bodyY: lerp(2.2, -0.8, u),
      bodyLean: lerp(24, -2, u),
      bodyScaleY: lerp(0.96, 1.03, u),
      headX,
      headY,
      headRot,
      // Both arms lift together to cradle the head back onto his shoulders.
      leftArmRot: lerp(168, 105, u),
      rightArmRot: lerp(54, -54, u),
      scarfWag: lerp(-10, 4, u),
      surprised: u < 0.55,
    };
  }

  // 'settle': head plops snugly back on neck, happy little squish & pat, then back to walking.
  const u = clamp01(state.phaseTime / SETTLE_DUR);
  const dropIn = easeOutBack(Math.min(1, u * 1.65));
  const squish = Math.sin(Math.min(1, u * 1.4) * Math.PI) * 0.08;
  const armRelax = easeInOut(Math.max(0, (u - 0.25) / 0.75));
  return {
    bodyY: squish * 8,
    bodyLean: lerp(-2, 0, u),
    bodyScaleY: 1 - squish,
    headX: 0,
    headY: lerp(-3.5, 0, dropIn),
    headRot: 0,
    leftArmRot: lerp(105, 0, armRelax),
    rightArmRot: lerp(-54, 0, armRelax),
    scarfWag: lerp(4, 0, u),
    surprised: false,
  };
}

function SnowmanWalker() {
  const trackRef = useRef<HTMLDivElement>(null);
  const moverRef = useRef<HTMLButtonElement>(null);
  const flipRef = useRef<SVGGElement>(null);
  const bodyRef = useRef<SVGGElement>(null);
  const headRef = useRef<SVGGElement>(null);
  const leftArmRef = useRef<SVGGElement>(null);
  const rightArmRef = useRef<SVGGElement>(null);
  const scarfTailRef = useRef<SVGPathElement>(null);
  const eyesNormalRef = useRef<SVGGElement>(null);
  const eyesShockRef = useRef<SVGGElement>(null);

  const [busy, setBusy] = useState(false);

  const animRef = useRef<AnimationState>({
    phase: 'walking',
    phaseTime: 0,
    walkClock: 0,
    x: 96,
    dir: 1,
    trackWidth: 360,
  });

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let reduced = mq?.matches ?? false;
    const onMotionChange = () => {
      reduced = mq?.matches ?? false;
    };
    mq?.addEventListener('change', onMotionChange);

    const syncWidth = () => {
      const w = track.clientWidth || 360;
      const st = animRef.current;
      st.trackWidth = w;
      const minX = EDGE_INSET;
      const maxX = Math.max(minX, w - EDGE_INSET);
      st.x = Math.min(maxX, Math.max(minX, st.x));
    };
    syncWidth();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncWidth) : null;
    ro?.observe(track);

    let rafId = 0;
    let lastTs = performance.now();

    const applyPose = () => {
      const st = animRef.current;
      const pose = evaluatePose(st, reduced);

      if (moverRef.current) {
        moverRef.current.style.transform = `translate3d(${(st.x - 22).toFixed(2)}px, 0, 0)`;
      }
      if (flipRef.current) {
        flipRef.current.setAttribute('transform', st.dir === 1 ? '' : 'translate(44 0) scale(-1 1)');
      }
      if (bodyRef.current) {
        bodyRef.current.setAttribute(
          'transform',
          `translate(22 45) translate(0 ${pose.bodyY.toFixed(2)}) rotate(${pose.bodyLean.toFixed(2)}) scale(1 ${pose.bodyScaleY.toFixed(3)}) translate(-22 -45)`,
        );
      }
      if (headRef.current) {
        headRef.current.setAttribute(
          'transform',
          `translate(${pose.headX.toFixed(2)} ${pose.headY.toFixed(2)}) rotate(${pose.headRot.toFixed(2)} 22 16.5)`,
        );
      }
      if (leftArmRef.current) {
        leftArmRef.current.setAttribute('transform', `rotate(${pose.leftArmRot.toFixed(2)} 16.8 26)`);
      }
      if (rightArmRef.current) {
        rightArmRef.current.setAttribute('transform', `rotate(${pose.rightArmRot.toFixed(2)} 27.2 26)`);
      }
      if (scarfTailRef.current) {
        scarfTailRef.current.setAttribute('transform', `rotate(${pose.scarfWag.toFixed(2)} 17 21.5)`);
      }
      if (eyesNormalRef.current && eyesShockRef.current) {
        eyesNormalRef.current.style.display = pose.surprised ? 'none' : '';
        eyesShockRef.current.style.display = pose.surprised ? '' : 'none';
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const st = animRef.current;
      if (st.phase === 'walking') {
        if (!reduced) {
          st.walkClock += dt;
          const minX = EDGE_INSET;
          const maxX = Math.max(minX, st.trackWidth - EDGE_INSET);
          st.x += st.dir * WALK_SPEED * dt;
          if (st.x >= maxX) {
            st.x = maxX;
            st.dir = -1;
          } else if (st.x <= minX) {
            st.x = minX;
            st.dir = 1;
          }
        }
      } else {
        st.phaseTime += dt;
        if (st.phase === 'drop' && st.phaseTime >= DROP_DUR) {
          st.phase = 'reach';
          st.phaseTime = 0;
        } else if (st.phase === 'reach' && st.phaseTime >= REACH_DUR) {
          st.phase = 'lift';
          st.phaseTime = 0;
        } else if (st.phase === 'lift' && st.phaseTime >= LIFT_DUR) {
          st.phase = 'settle';
          st.phaseTime = 0;
        } else if (st.phase === 'settle' && st.phaseTime >= SETTLE_DUR) {
          st.phase = 'walking';
          st.phaseTime = 0;
          setBusy(false);
        }
      }

      applyPose();
      rafId = requestAnimationFrame(tick);
    };

    applyPose();
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      mq?.removeEventListener('change', onMotionChange);
    };
  }, []);

  const handleTouch = () => {
    const st = animRef.current;
    if (st.phase !== 'walking') return;
    // If near the edge he's facing, turn inward so the fallen head lands cleanly on the bar.
    const margin = EDGE_INSET + 26;
    if (st.dir === 1 && st.x > st.trackWidth - margin) st.dir = -1;
    else if (st.dir === -1 && st.x < margin) st.dir = 1;

    st.phase = 'drop';
    st.phaseTime = 0;
    setBusy(true);
  };

  return (
    <div
      ref={trackRef}
      data-snowman="active"
      className="pointer-events-none absolute inset-x-0 bottom-[calc(100%-3px)] h-12 overflow-visible select-none"
    >
      <button
        ref={moverRef}
        type="button"
        onClick={handleTouch}
        data-snowman-state={busy ? 'recovering' : 'walking'}
        aria-label="Snowman walking on navigation bar. Tap to knock off his head."
        title="Tap the snowman!"
        className="pointer-events-auto absolute bottom-0 left-0 flex h-12 w-11 cursor-pointer items-end justify-center overflow-visible border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <svg
          width="44"
          height="48"
          viewBox="0 0 44 48"
          overflow="visible"
          className="overflow-visible drop-shadow-[0_2px_4px_rgb(17_29_48/0.22)]"
          aria-hidden="true"
        >
          <g ref={flipRef}>
            {/* Body + arms + scarf: tilts & leans when walking or bending to scoop up the head */}
            <g ref={bodyRef}>
              {/* Back twig arm */}
              <g ref={leftArmRef}>
                <path
                  d="M 16.8 26 L 9.5 23.2 M 11.8 24.1 L 10.2 21.4"
                  fill="none"
                  stroke="#6b4e38"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>

              {/* Bottom snowball */}
              <circle cx="22" cy="38.5" r="8.2" fill="#ffffff" stroke="#7f9cd8" strokeWidth="1.2" />
              <path d="M 15.6 41.2 A 7.4 7.4 0 0 0 28.4 41.2 A 8.2 8.2 0 0 1 15.6 41.2 Z" fill="#dce8fa" />

              {/* Middle torso snowball */}
              <circle cx="22" cy="27.2" r="6.2" fill="#ffffff" stroke="#7f9cd8" strokeWidth="1.15" />
              <path d="M 17.2 29.4 A 5.5 5.5 0 0 0 26.8 29.4 A 6.2 6.2 0 0 1 17.2 29.4 Z" fill="#e2ecfb" />

              {/* Coal buttons */}
              <circle cx="23.4" cy="26.1" r="0.95" fill="#13233b" />
              <circle cx="23.6" cy="29.4" r="0.95" fill="#13233b" />

              {/* Cozy winter scarf + fluttering tail */}
              <path
                ref={scarfTailRef}
                d="M 17.2 21.6 C 14.5 22.8 13.8 25.4 13.0 27.6 L 15.6 28.1 C 16.3 26.1 17.0 24.1 18.6 22.5 Z"
                fill="#d33a1c"
              />
              <rect x="16.4" y="20.4" width="11.2" height="2.7" rx="1.35" fill="#e0482b" />

              {/* Front twig arm */}
              <g ref={rightArmRef}>
                <path
                  d="M 27.2 26 L 34.4 23.4 M 31.8 24.3 L 33.4 21.5"
                  fill="none"
                  stroke="#5b412e"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            </g>

            {/* Head + top hat + carrot nose: detaches, tumbles onto the bar, then lifts back onto shoulders */}
            <g ref={headRef}>
              <circle cx="22" cy="16.5" r="5.2" fill="#ffffff" stroke="#7f9cd8" strokeWidth="1.15" />
              <path d="M 17.8 18.4 A 4.6 4.6 0 0 0 26.2 18.4 A 5.2 5.2 0 0 1 17.8 18.4 Z" fill="#e2ecfb" />

              {/* Happy walking eyes + tiny coal smile */}
              <g ref={eyesNormalRef}>
                <circle cx="21.1" cy="15.4" r="0.8" fill="#13233b" />
                <circle cx="24.5" cy="15.4" r="0.8" fill="#13233b" />
                <path d="M 21.3 18.5 Q 23.0 19.6 24.7 18.4" fill="none" stroke="#13233b" strokeWidth="0.9" strokeLinecap="round" />
              </g>

              {/* Surprised expression while tumbled off */}
              <g ref={eyesShockRef} style={{ display: 'none' }}>
                <circle cx="21.1" cy="15.3" r="1.05" fill="none" stroke="#13233b" strokeWidth="0.85" />
                <circle cx="24.5" cy="15.3" r="1.05" fill="none" stroke="#13233b" strokeWidth="0.85" />
                <circle cx="23.0" cy="18.7" r="0.95" fill="#13233b" />
              </g>

              {/* Carrot nose pointing forward */}
              <path d="M 23.4 16.3 L 28.9 17.1 L 23.4 17.9 Z" fill="#f97316" />

              {/* Alpine-navy top hat with icy-sky band */}
              <rect x="16.2" y="10.8" width="11.6" height="1.8" rx="0.9" fill="#13233b" />
              <rect x="18.2" y="5.7" width="7.6" height="5.5" rx="1.1" fill="#1b3d6e" />
              <rect x="18.2" y="9.1" width="7.6" height="1.5" fill="#90d5ff" />
            </g>
          </g>
        </svg>
      </button>
    </div>
  );
}

/** Shows the interactive walking snowman atop the floating bottom dock when Snow theme is active. */
export function DockSnowman() {
  const [pref] = useThemePref();
  if (pref !== 'snow') return null;
  return <SnowmanWalker />;
}
