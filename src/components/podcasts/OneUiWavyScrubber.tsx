import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatAudioTime } from '../../services/podcastApi';

interface OneUiWavyScrubberProps {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  onSeek: (seconds: number) => void;
  isLightMode?: boolean;
  variant?: 'full' | 'mini';
  accentColor?: string;
}

/**
 * Samsung One UI 9.5 / Expressive Wavy Media Scrubber
 * - Played segment renders a fluid animated sine wave while playing
 *   and gracefully flattens into a calm straight line when paused.
 * - Unplayed segment renders a subtle rounded hairline track.
 * - Sculptural vertical capsule thumb with hover/drag timestamp tooltip.
 * - Forced LTR progression for natural audio timeline scrubbing.
 */
export const OneUiWavyScrubber: React.FC<OneUiWavyScrubberProps> = ({
  currentTime,
  duration,
  isPlaying,
  onSeek,
  isLightMode = false,
  variant = 'full',
  accentColor,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(variant === 'mini' ? 240 : 420);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const [phase, setPhase] = useState(0);
  const [ampFactor, setAmpFactor] = useState(isPlaying ? 1 : 0);

  const height = variant === 'mini' ? 28 : 42;
  const centerY = height / 2;
  const baseHalf = variant === 'mini' ? 2.4 : 3.2;
  const baseBottomY = centerY + baseHalf;
  const maxAmp = variant === 'mini' ? 7.2 : 11.5;
  const wavelength = variant === 'mini' ? 22 : 30;
  const thumbW = variant === 'mini' ? 4 : 6;
  const thumbH = variant === 'mini' ? 18 : 26;
  const padX = variant === 'mini' ? 5 : 8;

  const activeAccent = accentColor || (isLightMode ? '#e11d48' : '#fb7185');
  const activeAccentMid = isLightMode ? '#c026d3' : '#e879f9';
  const activeAccentEnd = isLightMode ? '#7c3aed' : '#a78bfa';
  const secondaryStart = isLightMode ? '#6366f1' : '#38bdf8';
  const secondaryMid = isLightMode ? '#a855f7' : '#c084fc';
  const secondaryEnd = isLightMode ? '#ec4899' : '#f472b6';
  const unplayedFill = isLightMode ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.18)';

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const baseRatio = safeDuration > 0 ? Math.min(1, Math.max(0, currentTime / safeDuration)) : 0;
  const displayRatio = dragRatio !== null ? dragRatio : baseRatio;

  const gradId = useMemo(
    () => `oneui-wave-grad-${variant}-${Math.random().toString(36).slice(2, 7)}`,
    [variant]
  );

  const secondaryGradId = useMemo(
    () => `oneui-wave-sec-${variant}-${Math.random().toString(36).slice(2, 7)}`,
    [variant]
  );

  const highlightGradId = useMemo(
    () => `oneui-wave-hi-${variant}-${Math.random().toString(36).slice(2, 7)}`,
    [variant]
  );

  // Measure responsive width
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10) setWidth(rect.width);
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Animate wave phase + smooth amplitude morph (flat solid bar when paused, organic dual filled waves when playing)
  const ampRef = useRef(ampFactor);
  ampRef.current = ampFactor;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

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

  const usableWidth = Math.max(12, width - padX * 2);
  const thumbX = padX + displayRatio * usableWidth;

  // Build two irregular multi-harmonic filled wave paths:
  // 1) Primary wave: organic varying crest heights & spacing
  // 2) Secondary wave: shifted harmonics & speed so it dynamically rises outside AND dips inside the primary wave
  const { primaryFill, primaryCrest, secondaryFill, secondaryCrest } = useMemo(() => {
    const startX = padX;
    const endX = Math.max(startX, thumbX - thumbW * 0.6);
    const span = endX - startX;
    const baseTopY = centerY - baseHalf;
    if (span <= 1.5) {
      return { primaryFill: '', primaryCrest: '', secondaryFill: '', secondaryCrest: '' };
    }

    const r = Math.min(baseHalf, span / 2);
    const amp = maxAmp * ampFactor;

    if (amp < 0.08) {
      const y1 = baseTopY.toFixed(2);
      const y2 = baseBottomY.toFixed(2);
      const flatPath = [
        `M ${(startX + r).toFixed(2)} ${y1}`,
        `L ${endX.toFixed(2)} ${y1}`,
        `L ${endX.toFixed(2)} ${y2}`,
        `L ${(startX + r).toFixed(2)} ${y2}`,
        `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${startX.toFixed(2)} ${centerY.toFixed(2)}`,
        `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${(startX + r).toFixed(2)} ${y1}`,
        'Z',
      ].join(' ');
      return {
        primaryFill: flatPath,
        primaryCrest: `M ${(startX + r).toFixed(2)} ${y1} L ${endX.toFixed(2)} ${y1}`,
        secondaryFill: '',
        secondaryCrest: '',
      };
    }

    const step = 2;
    const fBase = (Math.PI * 2) / wavelength;
    const pPts: string[] = [];
    const sPts: string[] = [];

    for (let dx = 0; dx <= span; dx += step) {
      const x = startX + dx;
      const edgeStart = Math.min(1, dx / 14);
      const edgeEnd = Math.min(1, (span - dx) / 16);
      const taper = edgeStart * edgeEnd;

      // Non-uniform primary wave: combine 3 incommensurate harmonics + slow breathing envelope
      const pRaw =
        0.50 * (0.5 + 0.5 * Math.sin(x * fBase * 0.92 - phase * 1.05)) +
        0.30 * (0.5 + 0.5 * Math.sin(x * fBase * 1.67 + phase * 0.62 + 1.4)) +
        0.20 * (0.5 + 0.5 * Math.sin(x * fBase * 0.41 - phase * 0.37 + 2.8));
      // Add subtle dynamic spike/dip modulation along position so consecutive crests are never equal
      const pMod = 0.55 + 0.55 * (0.5 + 0.5 * Math.sin(x * fBase * 0.27 + phase * 0.44));
      const pHeight = amp * Math.min(1.15, pRaw * pMod) * taper;
      const py = Math.max(2, baseTopY - pHeight);
      pPts.push(`${dx === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${py.toFixed(2)}`);

      // Secondary crossing wave: deliberately different frequencies/drift so it emerges OUTSIDE & sinks INSIDE
      const sRaw =
        0.46 * (0.5 + 0.5 * Math.sin(x * fBase * 1.28 - phase * 1.38 + 2.1)) +
        0.34 * (0.5 + 0.5 * Math.sin(x * fBase * 0.59 + phase * 0.84 + 0.7)) +
        0.20 * (0.5 + 0.5 * Math.sin(x * fBase * 2.13 - phase * 0.52 + 4.0));
      const sMod = 0.42 + 0.78 * (0.5 + 0.5 * Math.sin(x * fBase * 0.33 - phase * 0.58 + 1.9));
      const sHeight = amp * Math.min(1.22, sRaw * sMod) * taper;
      const sy = Math.max(1.5, baseTopY - sHeight);
      sPts.push(`${dx === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${sy.toFixed(2)}`);
    }

    pPts.push(`L ${endX.toFixed(2)} ${baseTopY.toFixed(2)}`);
    sPts.push(`L ${endX.toFixed(2)} ${baseTopY.toFixed(2)}`);

    const closeWave = (crestStr: string) =>
      [
        crestStr,
        `L ${endX.toFixed(2)} ${baseBottomY.toFixed(2)}`,
        `L ${(startX + r).toFixed(2)} ${baseBottomY.toFixed(2)}`,
        `Q ${startX.toFixed(2)} ${baseBottomY.toFixed(2)} ${startX.toFixed(2)} ${centerY.toFixed(2)}`,
        `Q ${startX.toFixed(2)} ${baseTopY.toFixed(2)} ${startX.toFixed(2)} ${baseTopY.toFixed(2)}`,
        'Z',
      ].join(' ');

    const pCrest = pPts.join(' ');
    const sCrest = sPts.join(' ');
    return {
      primaryFill: closeWave(pCrest),
      primaryCrest: pCrest,
      secondaryFill: closeWave(sCrest),
      secondaryCrest: sCrest,
    };
  }, [padX, thumbX, thumbW, centerY, baseHalf, baseBottomY, maxAmp, ampFactor, wavelength, phase]);

  const unplayedStartX = Math.min(padX + usableWidth, thumbX + thumbW * 0.9);
  const unplayedEndX = padX + usableWidth;

  const getRatioFromClientX = (clientX: number): number => {
    const el = containerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const rel = (clientX - rect.left - padX) / Math.max(1, rect.width - padX * 2);
    return Math.min(1, Math.max(0, rel));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (safeDuration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ratio = getRatioFromClientX(e.clientX);
    setDragRatio(ratio);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ratio = getRatioFromClientX(e.clientX);
    setHoverRatio(ratio);
    if (dragRatio !== null) {
      setDragRatio(ratio);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRatio !== null) {
      const ratio = getRatioFromClientX(e.clientX);
      setDragRatio(null);
      if (safeDuration > 0) {
        onSeek(ratio * safeDuration);
      }
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (safeDuration <= 0) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onSeek(Math.min(safeDuration, currentTime + 5));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onSeek(Math.max(0, currentTime - 5));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSeek(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSeek(safeDuration);
    }
  };

  const previewRatio = dragRatio !== null ? dragRatio : hoverRatio;
  const previewLeftPct = previewRatio !== null ? Math.min(96, Math.max(4, previewRatio * 100)) : 0;

  return (
    <div
      ref={containerRef}
      dir="ltr"
      role="slider"
      tabIndex={0}
      aria-label="Podcast timeline"
      aria-valuemin={0}
      aria-valuemax={Math.round(safeDuration)}
      aria-valuenow={Math.round(displayRatio * safeDuration)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDragRatio(null)}
      onPointerLeave={() => {
        if (dragRatio === null) setHoverRatio(null);
      }}
      onKeyDown={handleKeyDown}
      className={`relative w-full select-none touch-none cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60 rounded-lg ${
        variant === 'mini' ? 'h-[28px]' : 'h-[42px]'
      }`}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full overflow-visible block"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={activeAccent} />
            <stop offset="55%" stopColor={activeAccentMid} />
            <stop offset="100%" stopColor={activeAccentEnd} />
          </linearGradient>
          <linearGradient id={secondaryGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={secondaryStart} />
            <stop offset="50%" stopColor={secondaryMid} />
            <stop offset="100%" stopColor={secondaryEnd} />
          </linearGradient>
          <linearGradient id={highlightGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.55)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </linearGradient>
        </defs>

        {/* Unplayed rounded pill track aligned to baseline */}
        {unplayedEndX > unplayedStartX && (
          <rect
            x={unplayedStartX}
            y={centerY - baseHalf}
            width={Math.max(0, unplayedEndX - unplayedStartX)}
            height={baseHalf * 2}
            rx={baseHalf}
            fill={unplayedFill}
          />
        )}

        {/* Dual Organic Interleaving Filled Waves */}
        {displayRatio > 0.002 && primaryFill && (
          <g
            style={{
              filter:
                isPlaying || dragRatio !== null
                  ? `drop-shadow(0 0 ${variant === 'mini' ? 4 : 7}px rgba(244, 63, 94, 0.38))`
                  : 'none',
            }}
          >
            {/* Secondary wave behind/emerging outside primary crests */}
            {secondaryFill && (
              <path
                d={secondaryFill}
                fill={`url(#${secondaryGradId})`}
                fillOpacity={isLightMode ? 0.58 : 0.62}
              />
            )}

            {/* Primary solid filled organic wave */}
            <path
              d={primaryFill}
              fill={`url(#${gradId})`}
              fillOpacity={secondaryFill ? (isLightMode ? 0.82 : 0.84) : 1}
            />

            {/* Soft top sheen inside primary wave */}
            <path
              d={primaryFill}
              fill={`url(#${highlightGradId})`}
              opacity={isLightMode ? 0.22 : 0.28}
            />

            {/* Crisp contour lines so the crossing inner/outer wave reads unmistakably */}
            {secondaryCrest && (
              <path
                d={secondaryCrest}
                fill="none"
                stroke={`url(#${secondaryGradId})`}
                strokeWidth={variant === 'mini' ? 1.15 : 1.5}
                strokeOpacity={0.88}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {primaryCrest && (
              <path
                d={primaryCrest}
                fill="none"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth={variant === 'mini' ? 0.8 : 1.1}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </g>
        )}

        {/* Sculptural vertical pill thumb (Samsung One UI style) */}
        <rect
          x={thumbX - thumbW / 2}
          y={centerY - (hoverRatio !== null || dragRatio !== null ? thumbH + 3 : thumbH) / 2}
          width={hoverRatio !== null || dragRatio !== null ? thumbW + 1.5 : thumbW}
          height={hoverRatio !== null || dragRatio !== null ? thumbH + 3 : thumbH}
          rx={thumbW}
          fill={isLightMode ? '#0f172a' : '#ffffff'}
          className="transition-all duration-150"
          style={{
            filter: isLightMode
              ? 'drop-shadow(0 2px 4px rgba(15, 23, 42, 0.25))'
              : 'drop-shadow(0 0 8px rgba(255, 255, 255, 0.55))',
          }}
        />
      </svg>

      {/* Hover / Drag floating time tooltip */}
      {previewRatio !== null && safeDuration > 0 && (
        <div
          style={{ left: `${previewLeftPct}%` }}
          className={`pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded-md text-[10px] font-mono tabular-nums whitespace-nowrap shadow-lg border ${
            isLightMode
              ? 'bg-slate-900 text-white border-slate-800'
              : 'bg-white text-slate-950 border-white/80 font-semibold'
          }`}
        >
          {formatAudioTime(previewRatio * safeDuration)}
        </div>
      )}
    </div>
  );
};
