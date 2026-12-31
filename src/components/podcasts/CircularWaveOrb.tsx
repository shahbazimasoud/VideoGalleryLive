import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { PodcastCoverArt } from './PodcastCoverArt';

interface CircularWaveOrbProps {
  coverUrl?: string | null;
  title: string;
  categoryName?: string | null;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isBuffering: boolean;
  isLightMode: boolean;
  isEn: boolean;
  isExiting?: boolean;
  bottomOffsetClass?: string;
  onTogglePlay: () => void;
  onRestore: () => void;
}

const SVG_SIZE = 96;
const CENTER = SVG_SIZE / 2;
const BASE_RADIUS = 30.5;
const DISC_SIZE = 56;
const SAMPLES = 120;
const MAX_WAVE_AMP = 12.2;
const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * BASE_RADIUS;

/**
 * Floating Circular Podcast Orb (bottom-left corner)
 * - Dual seamless closed organic polar wave rings echoing OneUiWavyScrubber
 * - Morphs smoothly down to a calm circular progress ring when paused
 * - Single click/tap: play/pause (debounced so double-click never glitches audio)
 * - Double click/tap: restore back to previous player state
 */
export const CircularWaveOrb: React.FC<CircularWaveOrbProps> = ({
  coverUrl,
  title,
  categoryName,
  currentTime,
  duration,
  isPlaying,
  isBuffering,
  isLightMode,
  isEn,
  isExiting = false,
  bottomOffsetClass = 'bottom-4',
  onTogglePlay,
  onRestore,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const primaryGradId = `orb-wave-pri-${uid}`;
  const secondaryGradId = `orb-wave-sec-${uid}`;
  const progressGradId = `orb-wave-prog-${uid}`;

  const [phase, setPhase] = useState(0);
  const [ampFactor, setAmpFactor] = useState(isPlaying ? 1 : 0);

  const ampRef = useRef(ampFactor);
  ampRef.current = ampFactor;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const clickTimerRef = useRef<number | null>(null);
  const restoredAtRef = useRef(0);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
    };
  }, []);

  // Exact same palette tokens as OneUiWavyScrubber.tsx
  const primaryStart = isLightMode ? '#e11d48' : '#fb7185';
  const primaryMid = isLightMode ? '#c026d3' : '#e879f9';
  const primaryEnd = isLightMode ? '#7c3aed' : '#a78bfa';
  const secondaryStart = isLightMode ? '#6366f1' : '#38bdf8';
  const secondaryMid = isLightMode ? '#a855f7' : '#c084fc';
  const secondaryEnd = isLightMode ? '#ec4899' : '#f472b6';
  const unplayedTrack = isLightMode ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.18)';

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const targetAmp = isPlaying && !prefersReduced ? 1 : 0;
    if (!isPlaying && Math.abs(ampRef.current - targetAmp) < 0.01) {
      if (ampRef.current !== 0) setAmpFactor(0);
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const curAmp = ampRef.current;
      const nextAmp = curAmp + (targetAmp - curAmp) * Math.min(1, dt * 7.5);
      setAmpFactor(Math.abs(targetAmp - nextAmp) < 0.01 ? targetAmp : nextAmp);

      if (isPlaying && !prefersReduced) {
        setPhase((phaseRef.current + dt * 3.8) % (Math.PI * 200));
        rafId = requestAnimationFrame(tick);
      } else if (Math.abs(targetAmp - nextAmp) >= 0.01) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const progressRatio = safeDuration > 0 ? Math.min(1, Math.max(0, currentTime / safeDuration)) : 0;
  const dashOffset = PROGRESS_CIRCUMFERENCE * (1 - progressRatio);

  // Build seamless closed dual organic wave paths using integer harmonics so theta=0 === theta=2*PI
  const { primaryFill, primaryContour, secondaryFill, secondaryContour } = useMemo(() => {
    const amp = MAX_WAVE_AMP * ampFactor;
    if (amp < 0.12) {
      return {
        primaryFill: '',
        primaryContour: '',
        secondaryFill: '',
        secondaryContour: '',
      };
    }

    const pPoints: string[] = [];
    const sPoints: string[] = [];
    const pInner: string[] = [];
    const sInner: string[] = [];

    for (let i = 0; i < SAMPLES; i++) {
      const theta = (i / SAMPLES) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      // Primary multi-harmonic organic wave
      const pRaw =
        0.5 * (0.5 + 0.5 * Math.sin(theta * 5 - phase * 1.1)) +
        0.3 * (0.5 + 0.5 * Math.sin(theta * 9 + phase * 0.7 + 1.4)) +
        0.2 * (0.5 + 0.5 * Math.sin(theta * 3 - phase * 0.4 + 2.8));
      const pMod = 0.58 + 0.52 * (0.5 + 0.5 * Math.sin(theta * 2 + phase * 0.45));
      const pR = Math.min(CENTER - 1.5, BASE_RADIUS + amp * Math.min(1.18, pRaw * pMod));
      const px = CENTER + pR * cos;
      const py = CENTER + pR * sin;
      pPoints.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`);

      // Secondary crossing wave with distinct integer harmonics & drift
      const sRaw =
        0.46 * (0.5 + 0.5 * Math.sin(theta * 7 - phase * 1.35 + 2.1)) +
        0.34 * (0.5 + 0.5 * Math.sin(theta * 4 + phase * 0.85 + 0.7)) +
        0.2 * (0.5 + 0.5 * Math.sin(theta * 11 - phase * 0.55 + 4.0));
      const sMod = 0.45 + 0.75 * (0.5 + 0.5 * Math.sin(theta * 3 - phase * 0.58 + 1.9));
      const sR = Math.min(CENTER - 1.2, BASE_RADIUS + amp * Math.min(1.24, sRaw * sMod));
      const sx = CENTER + sR * cos;
      const sy = CENTER + sR * sin;
      sPoints.push(`${i === 0 ? 'M' : 'L'} ${sx.toFixed(2)} ${sy.toFixed(2)}`);

      const baseX = CENTER + (BASE_RADIUS - 1.8) * cos;
      const baseY = CENTER + (BASE_RADIUS - 1.8) * sin;
      if (i === 0) {
        pInner.push(`M ${baseX.toFixed(2)} ${baseY.toFixed(2)}`);
        sInner.push(`M ${baseX.toFixed(2)} ${baseY.toFixed(2)}`);
      } else {
        pInner.push(`L ${baseX.toFixed(2)} ${baseY.toFixed(2)}`);
        sInner.push(`L ${baseX.toFixed(2)} ${baseY.toFixed(2)}`);
      }
    }

    const pClosed = `${pPoints.join(' ')} Z`;
    const sClosed = `${sPoints.join(' ')} Z`;
    const innerClosed = `${pInner.join(' ')} Z`;

    return {
      primaryFill: `${pClosed} ${innerClosed}`,
      primaryContour: pClosed,
      secondaryFill: `${sClosed} ${innerClosed}`,
      secondaryContour: sClosed,
    };
  }, [ampFactor, phase]);

  const triggerRestore = () => {
    restoredAtRef.current = Date.now();
    onRestore();
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      triggerRestore();
      return;
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      onTogglePlay();
    }, 230);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    if (Date.now() - restoredAtRef.current < 400) return;
    triggerRestore();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (e.shiftKey) {
        onRestore();
      } else {
        onTogglePlay();
      }
    }
  };

  const tooltip = isEn
    ? `${title} — Click: ${isPlaying ? 'Pause' : 'Play'} · Double-click: Restore player`
    : `${title} — یک کلیک: ${isPlaying ? 'توقف' : 'پخش'} · دوبار کلیک: بازگردانی پلیر`;
  const hoverHint = isEn ? 'Double-click to restore' : 'برای بازگشت دبل کلیک کنید';

  return (
    <div
      className={`podcast-orb-ui fixed left-2.5 sm:left-3 ${bottomOffsetClass} z-[190] select-none ${
        isExiting ? 'podcast-orb-exit' : 'podcast-orb-enter'
      }`}
    >
      <button
        type="button"
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
        title={tooltip}
        aria-label={tooltip}
        className="group relative flex items-center justify-center w-24 h-24 rounded-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70"
      >
        {/* Subtle low-opacity hover hint anchored flush-left so it never clips off screen */}
        <span
          dir={isEn ? 'ltr' : 'rtl'}
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-full left-0 mb-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-medium backdrop-blur-md border opacity-0 group-hover:opacity-75 group-focus-visible:opacity-75 transition-opacity duration-200 ${
            isLightMode
              ? 'bg-slate-900/75 text-white border-white/15 shadow-sm'
              : 'bg-white/12 text-white/95 border-white/15 shadow-md'
          }`}
        >
          {hoverHint}
        </span>

        {/* Dual Organic Circular Wave Ring + Progress Track */}
        <svg
          width={SVG_SIZE}
          height={SVG_SIZE}
          viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
          className="pointer-events-none absolute inset-0 w-full h-full overflow-visible block"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={primaryGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={primaryStart} />
              <stop offset="55%" stopColor={primaryMid} />
              <stop offset="100%" stopColor={primaryEnd} />
            </linearGradient>
            <linearGradient id={secondaryGradId} x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={secondaryStart} />
              <stop offset="50%" stopColor={secondaryMid} />
              <stop offset="100%" stopColor={secondaryEnd} />
            </linearGradient>
            <linearGradient id={progressGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={primaryStart} />
              <stop offset="55%" stopColor={primaryMid} />
              <stop offset="100%" stopColor={primaryEnd} />
            </linearGradient>
          </defs>

          {/* Animated Dual Filled Waves (evenodd creates crisp ring outside the cover disc) */}
          {primaryFill && (
            <g
              style={{
                filter: isPlaying
                  ? 'drop-shadow(0 0 8px rgba(244, 63, 94, 0.42))'
                  : 'none',
              }}
            >
              {secondaryFill && (
                <path
                  d={secondaryFill}
                  fill={`url(#${secondaryGradId})`}
                  fillRule="evenodd"
                  fillOpacity={isLightMode ? 0.54 : 0.62}
                />
              )}
              <path
                d={primaryFill}
                fill={`url(#${primaryGradId})`}
                fillRule="evenodd"
                fillOpacity={secondaryFill ? (isLightMode ? 0.78 : 0.84) : 0.92}
              />
              {secondaryContour && (
                <path
                  d={secondaryContour}
                  fill="none"
                  stroke={`url(#${secondaryGradId})`}
                  strokeWidth={1.25}
                  strokeOpacity={0.9}
                  strokeLinejoin="round"
                />
              )}
              {primaryContour && (
                <path
                  d={primaryContour}
                  fill="none"
                  stroke="rgba(255,255,255,0.48)"
                  strokeWidth={0.9}
                  strokeLinejoin="round"
                />
              )}
            </g>
          )}

          {/* Base calm track ring */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={BASE_RADIUS}
            fill="none"
            stroke={unplayedTrack}
            strokeWidth={2.8}
          />

          {/* Circular episode progress arc starting from 12 o'clock */}
          {progressRatio > 0.002 && (
            <circle
              cx={CENTER}
              cy={CENTER}
              r={BASE_RADIUS}
              fill="none"
              stroke={`url(#${progressGradId})`}
              strokeWidth={3.1}
              strokeLinecap="round"
              strokeDasharray={PROGRESS_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${CENTER} ${CENTER})`}
              className="transition-[stroke-dashoffset] duration-200 ease-linear"
            />
          )}
        </svg>

        {/* Central Circular Cover Disc */}
        <div
          style={{ width: DISC_SIZE, height: DISC_SIZE }}
          className={`relative rounded-full overflow-hidden shadow-xl ring-2 transition-transform duration-200 group-hover:scale-[1.04] group-active:scale-[0.95] ${
            isLightMode
              ? 'ring-white bg-white shadow-[0_10px_28px_rgba(15,23,42,0.28)]'
              : 'ring-[#161822] bg-[#161822] shadow-[0_12px_32px_rgba(0,0,0,0.68)]'
          }`}
        >
          <div
            className="w-full h-full podcast-orb-disc-spin"
            style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
          >
            <PodcastCoverArt
              src={coverUrl}
              title={title}
              categoryName={categoryName}
              className="w-full h-full"
              roundedClass="rounded-full"
              hideFallbackIcon
            />
          </div>

          {/* Always-visible Center Play / Pause / Buffering Overlay (pure white in both Light & Dark themes) */}
          <div
            className={`absolute inset-0 flex items-center justify-center rounded-full transition-colors duration-200 ${
              isBuffering || !isPlaying
                ? 'bg-black/45 group-hover:bg-black/55'
                : 'bg-black/35 group-hover:bg-black/48'
            }`}
          >
            {isBuffering ? (
              <Loader2 className="w-5 h-5 text-white animate-spin drop-shadow" color="#ffffff" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 text-white drop-shadow-md" color="#ffffff" fill="#ffffff" />
            ) : (
              <Play className="w-5 h-5 text-white translate-x-0.5 drop-shadow-md" color="#ffffff" fill="#ffffff" />
            )}
          </div>
        </div>
      </button>
    </div>
  );
};
