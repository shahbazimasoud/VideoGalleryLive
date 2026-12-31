import React, { useEffect, useId, useMemo, useState } from 'react';
import { Play } from 'lucide-react';

interface NetworkSocketLoaderProps {
  isEn?: boolean;
  isLightMode?: boolean;
  message?: string;
  subMessage?: string;
  compact?: boolean;
  fullScreen?: boolean;
}

declare global {
  interface Window {
    __VG_LOADER_EPOCH__?: number;
  }
}

const SVG_SIZE = 160;
const CENTER = SVG_SIZE / 2;
const BASE_RADIUS = 48;
const DISC_SIZE = 86;
const SAMPLES = 128;
const MAX_WAVE_AMP = 21;
const WAVE_SPEED = 3.2;

function getSharedPhase(): number {
  if (typeof window === 'undefined') return 0;
  if (typeof window.__VG_LOADER_EPOCH__ !== 'number') {
    window.__VG_LOADER_EPOCH__ = Date.now();
  }
  return (((Date.now() - window.__VG_LOADER_EPOCH__) / 1000) * WAVE_SPEED) % (Math.PI * 200);
}

function buildWavePaths(phase: number): {
  primaryFill: string;
  primaryContour: string;
  secondaryFill: string;
  secondaryContour: string;
} {
  const pPoints: string[] = [];
  const sPoints: string[] = [];
  const innerPoints: string[] = [];

  for (let i = 0; i < SAMPLES; i++) {
    const theta = (i / SAMPLES) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    // Dual integer-harmonic closed polar waves matching CircularWaveOrb.tsx
    const pRaw =
      0.5 * (0.5 + 0.5 * Math.sin(theta * 5 - phase * 1.1)) +
      0.3 * (0.5 + 0.5 * Math.sin(theta * 9 + phase * 0.7 + 1.4)) +
      0.2 * (0.5 + 0.5 * Math.sin(theta * 3 - phase * 0.4 + 2.8));
    const pMod = 0.58 + 0.52 * (0.5 + 0.5 * Math.sin(theta * 2 + phase * 0.45));
    const pR = Math.min(CENTER - 2.0, BASE_RADIUS + MAX_WAVE_AMP * Math.min(1.18, pRaw * pMod));
    pPoints.push(`${i === 0 ? 'M' : 'L'} ${(CENTER + pR * cos).toFixed(2)} ${(CENTER + pR * sin).toFixed(2)}`);

    const sRaw =
      0.46 * (0.5 + 0.5 * Math.sin(theta * 7 - phase * 1.35 + 2.1)) +
      0.34 * (0.5 + 0.5 * Math.sin(theta * 4 + phase * 0.85 + 0.7)) +
      0.2 * (0.5 + 0.5 * Math.sin(theta * 11 - phase * 0.55 + 4.0));
    const sMod = 0.45 + 0.75 * (0.5 + 0.5 * Math.sin(theta * 3 - phase * 0.58 + 1.9));
    const sR = Math.min(CENTER - 1.6, BASE_RADIUS + MAX_WAVE_AMP * Math.min(1.24, sRaw * sMod));
    sPoints.push(`${i === 0 ? 'M' : 'L'} ${(CENTER + sR * cos).toFixed(2)} ${(CENTER + sR * sin).toFixed(2)}`);

    const ix = CENTER + (BASE_RADIUS - 2.6) * cos;
    const iy = CENTER + (BASE_RADIUS - 2.6) * sin;
    innerPoints.push(`${i === 0 ? 'M' : 'L'} ${ix.toFixed(2)} ${iy.toFixed(2)}`);
  }

  const pClosed = `${pPoints.join(' ')} Z`;
  const sClosed = `${sPoints.join(' ')} Z`;
  const innerClosed = `${innerPoints.join(' ')} Z`;

  return {
    primaryFill: `${pClosed} ${innerClosed}`,
    primaryContour: pClosed,
    secondaryFill: `${sClosed} ${innerClosed}`,
    secondaryContour: sClosed,
  };
}

function detectIsLightMode(): boolean {
  if (typeof document !== 'undefined') {
    const boot = document.documentElement.getAttribute('data-boot-theme');
    if (document.documentElement.classList.contains('theme-light')) return true;
    if (document.documentElement.classList.contains('light')) return true;
    if (document.documentElement.classList.contains('dark')) return false;
    if (boot === 'light') return true;
    if (boot === 'dark') return false;
  }
  if (typeof window !== 'undefined') {
    try {
      const mode = localStorage.getItem('theme_mode');
      const panel = localStorage.getItem('panel_theme');
      if (mode === 'dark' || (panel && panel !== 'light')) return false;
      return true;
    } catch {
      return true;
    }
  }
  return true;
}

export const NetworkSocketLoader: React.FC<NetworkSocketLoaderProps> = ({
  isEn = false,
  isLightMode,
  message,
  subMessage,
  compact = false,
  fullScreen = false,
}) => {
  const light = isLightMode ?? detectIsLightMode();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const primaryGradId = `vg-load-wave-pri-${uid}`;
  const secondaryGradId = `vg-load-wave-sec-${uid}`;

  // Start from the exact shared epoch phase used by index.html so handoff has zero jump
  const [phase, setPhase] = useState<number>(() => getSharedPhase());

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) return;

    let rafId = 0;
    const tick = () => {
      setPhase(getSharedPhase());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const { primaryFill, primaryContour, secondaryFill, secondaryContour } = useMemo(
    () => buildWavePaths(phase),
    [phase],
  );

  // Exact same palette tokens as CircularWaveOrb.tsx
  const primaryStart = light ? '#e11d48' : '#fb7185';
  const primaryMid = light ? '#c026d3' : '#e879f9';
  const primaryEnd = light ? '#7c3aed' : '#a78bfa';
  const secondaryStart = light ? '#6366f1' : '#38bdf8';
  const secondaryMid = light ? '#a855f7' : '#c084fc';
  const secondaryEnd = light ? '#ec4899' : '#f472b6';
  const trackStroke = light ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.18)';

  const defaultTitle = isEn ? 'Loading...' : 'در حال بارگذاری...';
  const defaultDesc = isEn
    ? 'Please wait, preparing VideoGallery...'
    : 'لطفاً شکیبا باشید، در حال آماده‌سازی گالری ویدیو...';

  const core = (
    <div
      id={fullScreen ? 'initial-loader-react' : 'network-socket-loader'}
      data-theme={light ? 'light' : 'dark'}
      className="vg-wave-loader-ui flex flex-col items-center justify-center select-none"
      dir={isEn ? 'ltr' : 'rtl'}
    >
      <div className="vg-loader-stage">
        <div className="vg-loader-aura" />

        {/* Dual Animated Organic Circular Wave Ring (matching CircularWaveOrb) */}
        <svg
          width={SVG_SIZE}
          height={SVG_SIZE}
          viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
          className="vg-loader-wave-svg"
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
          </defs>

          <g className="vg-loader-wave-group">
            <path
              d={secondaryFill}
              fill={`url(#${secondaryGradId})`}
              fillRule="evenodd"
              fillOpacity={light ? 0.54 : 0.62}
            />
            <path
              d={primaryFill}
              fill={`url(#${primaryGradId})`}
              fillRule="evenodd"
              fillOpacity={light ? 0.8 : 0.85}
            />
            <path
              d={secondaryContour}
              fill="none"
              stroke={`url(#${secondaryGradId})`}
              strokeWidth={1.6}
              strokeOpacity={0.92}
              strokeLinejoin="round"
            />
            <path
              d={primaryContour}
              fill="none"
              stroke="rgba(255,255,255,0.52)"
              strokeWidth={1.15}
              strokeLinejoin="round"
            />
          </g>

          {/* Calm base track ring */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={BASE_RADIUS}
            fill="none"
            stroke={trackStroke}
            strokeWidth={3.2}
          />
        </svg>

        {/* Central Circular Disc with pure white Play icon (both Light & Dark themes) */}
        <div
          className="vg-loader-disc"
          style={{ width: DISC_SIZE, height: DISC_SIZE }}
        >
          <div className="vg-loader-disc-bg" />
          <div className="vg-loader-disc-scrim" />
          <Play
            size={30}
            className="vg-loader-play-icon"
            color="#ffffff"
            fill="#ffffff"
            style={{ color: '#ffffff', fill: '#ffffff' }}
            aria-hidden="true"
          />
        </div>
      </div>

      {!compact && (
        <div className="flex flex-col items-center justify-center text-center">
          <div className="vg-loader-brand">
            <span className="vg-loader-dot" />
            <span>{message || defaultTitle}</span>
          </div>
          <div className="vg-loader-status">{subMessage || defaultDesc}</div>
          <div className="vg-loader-progress" aria-hidden="true" />
        </div>
      )}
    </div>
  );

  if (fullScreen) {
    return (
      <div
        className="vg-loader-fullscreen vg-wave-loader-ui"
        data-theme={light ? 'light' : 'dark'}
        dir={isEn ? 'ltr' : 'rtl'}
      >
        {core}
      </div>
    );
  }

  return core;
};
