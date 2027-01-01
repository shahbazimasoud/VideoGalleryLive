import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  Headphones,
  Mic,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  buildLiveReplayUrl,
  formatLiveDuration,
  PODCAST_DOWNLOAD_FORMATS,
  PodcastAudioDownloadFormat,
} from '../../services/liveApi';

const BAR_COUNT = 32;

const RADIAL_BAR_SPECS = Array.from({ length: BAR_COUNT }, (_, idx) => {
  const seed = Math.sin(idx * 1.7 + 0.4) * 0.5 + 0.5;
  const seed2 = Math.cos(idx * 2.9 + 1.1) * 0.5 + 0.5;
  return {
    angleDeg: (idx / BAR_COUNT) * 360,
    minLen: 4 + seed * 3,
    maxLen: 11 + seed * 10 + seed2 * 4,
    durationMs: 760 + Math.round(seed2 * 640),
    delayMs: -Math.round(((idx * 97) % 1200)),
  };
});

interface CircularPodcastVisualizerProps {
  title: string;
  coverUrl?: string | null;
  mode: 'live' | 'replay' | 'card' | 'idle';
  isActive: boolean;
  progress?: number; // 0..1 for replay slider ring
  sizePx?: number;
  interactiveSeek?: boolean;
  onSeekRatio?: (ratio: number) => void;
  centerAction?: React.ReactNode;
  className?: string;
}

export const CircularPodcastVisualizer: React.FC<CircularPodcastVisualizerProps> = ({
  title,
  coverUrl,
  mode,
  isActive,
  progress = 0,
  sizePx = 220,
  interactiveSeek = false,
  onSeekRatio,
  centerAction,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);

  const safeProgress = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const vb = 240;
  const cx = vb / 2;
  const cy = vb / 2;
  const trackR = 82;
  const circumference = 2 * Math.PI * trackR;
  const arcDashOffset = circumference * (1 - (mode === 'live' ? 0.34 : safeProgress));

  // Knob coordinates (angle starts at 12 o'clock: -90deg)
  const knobAngleRad = (safeProgress * 360 - 90) * (Math.PI / 180);
  const knobX = cx + trackR * Math.cos(knobAngleRad);
  const knobY = cy + trackR * Math.sin(knobAngleRad);

  const computeRatioFromPointer = useCallback((clientX: number, clientY: number): number => {
    const svg = svgRef.current;
    if (!svg) return 0;
    const rect = svg.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    return Math.max(0, Math.min(1, deg / 360));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<SVGCircleElement>) => {
    if (!interactiveSeek || !onSeekRatio) return;
    e.stopPropagation();
    draggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    onSeekRatio(computeRatioFromPointer(e.clientX, e.clientY));
  };

  const handlePointerMove = (e: React.PointerEvent<SVGCircleElement>) => {
    if (!draggingRef.current || !interactiveSeek || !onSeekRatio) return;
    e.stopPropagation();
    onSeekRatio(computeRatioFromPointer(e.clientX, e.clientY));
  };

  const handlePointerUp = (e: React.PointerEvent<SVGCircleElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const innerSizePct = 51;
  const showCover = Boolean(coverUrl) && !imgFailed;

  const isAnimatingBars = isActive && (mode === 'live' || mode === 'replay' || mode === 'card');

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: sizePx, height: sizePx }}
    >
      {/* Radiating subtle acoustic wave rings */}
      {isActive && (
        <>
          <span
            aria-hidden="true"
            className="podcast-live-wave-ring pointer-events-none absolute inset-[10%] rounded-full border border-violet-400/45"
          />
          <span
            aria-hidden="true"
            className="podcast-live-wave-ring-delay pointer-events-none absolute inset-[10%] rounded-full border border-fuchsia-400/35"
          />
        </>
      )}

      {/* Radial Equalizer Ring + Circular Slider Track */}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${vb} ${vb}`}
        className="w-full h-full overflow-visible"
        aria-hidden={interactiveSeek ? undefined : true}
      >
        <defs>
          <linearGradient id={`pl-grad-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#c4b5fd" />
            <stop offset="48%" stopColor="#8b5cf6" />
            <stop offset="100%" stopColor="#ec4899" />
          </linearGradient>
          <linearGradient id={`pl-bar-${uid}`} x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#e879f9" stopOpacity="1" />
          </linearGradient>
          <filter id={`pl-glow-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Outer dashed acoustic dial ticks */}
        <circle
          cx={cx}
          cy={cy}
          r={111}
          fill="none"
          stroke="rgba(196,181,253,0.18)"
          strokeWidth="1"
          strokeDasharray="2 7"
          className={isActive ? 'podcast-live-orbit-slow' : ''}
        />

        {/* Radial frequency equalizer bars */}
        <g>
          {RADIAL_BAR_SPECS.map((bar, i) => {
            const barBaseR = 91;
            const barHeight = isAnimatingBars
              ? bar.maxLen
              : mode === 'card'
              ? bar.minLen + 1.5
              : bar.minLen;
            return (
              <g key={i} transform={`rotate(${bar.angleDeg} ${cx} ${cy})`}>
                <rect
                  x={cx - 1.65}
                  y={cy - barBaseR - barHeight}
                  width={3.3}
                  height={barHeight}
                  rx={1.65}
                  fill={`url(#pl-bar-${uid})`}
                  opacity={isAnimatingBars ? 0.92 : 0.34}
                  className={isAnimatingBars ? 'podcast-live-eq-bar' : ''}
                  style={
                    isAnimatingBars
                      ? ({
                          transformOrigin: `${cx}px ${cy - barBaseR}px`,
                          ['--eq-dur' as string]: `${bar.durationMs}ms`,
                          ['--eq-delay' as string]: `${bar.delayMs}ms`,
                        } as React.CSSProperties)
                      : undefined
                  }
                />
              </g>
            );
          })}
        </g>

        {/* Background track ring */}
        <circle
          cx={cx}
          cy={cy}
          r={trackR}
          fill="none"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={mode === 'card' ? 4 : 5}
        />

        {/* Animated circular slider arc (orbital sweep when live, seekable progress when replay) */}
        {mode === 'live' ? (
          <g className={isActive ? 'podcast-live-orbit' : ''}>
            <circle
              cx={cx}
              cy={cy}
              r={trackR}
              fill="none"
              stroke={`url(#pl-grad-${uid})`}
              strokeWidth={5}
              strokeLinecap="round"
              strokeDasharray={`${circumference * 0.32} ${circumference * 0.68}`}
              filter={`url(#pl-glow-${uid})`}
            />
            <circle
              cx={cx}
              cy={cy - trackR}
              r={4.8}
              fill="#f5d0fe"
              stroke="#6d28d9"
              strokeWidth={1.8}
            />
          </g>
        ) : (
          <g>
            <circle
              cx={cx}
              cy={cy}
              r={trackR}
              fill="none"
              stroke={`url(#pl-grad-${uid})`}
              strokeWidth={mode === 'card' ? 4 : 5.5}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={arcDashOffset}
              transform={`rotate(-90 ${cx} ${cy})`}
              filter={isActive || safeProgress > 0 ? `url(#pl-glow-${uid})` : undefined}
              style={{ transition: draggingRef.current ? 'none' : 'stroke-dashoffset 140ms linear' }}
            />
            {mode === 'replay' && (
              <circle
                cx={knobX}
                cy={knobY}
                r={interactiveSeek ? 6.5 : 4.5}
                fill="#ffffff"
                stroke="#7c3aed"
                strokeWidth={2.5}
                style={{ transition: draggingRef.current ? 'none' : 'cx 140ms linear, cy 140ms linear' }}
              />
            )}
          </g>
        )}

        {/* Transparent wide hit-ring for comfortable circular dragging/seeking */}
        {interactiveSeek && (
          <circle
            cx={cx}
            cy={cy}
            r={trackR}
            fill="none"
            stroke="transparent"
            strokeWidth={26}
            className="cursor-pointer touch-none"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
        )}
      </svg>

      {/* Circular Vinyl / Cover Art Disc */}
      <div
        className={`absolute rounded-full overflow-hidden border border-violet-300/35 shadow-[0_14px_38px_rgba(76,29,149,0.45)] flex items-center justify-center bg-gradient-to-br from-violet-900 via-[#1a1333] to-slate-950 ${
          isActive && mode === 'live' ? 'podcast-live-disc-breath' : ''
        }`}
        style={{ width: `${innerSizePct}%`, height: `${innerSizePct}%` }}
      >
        {showCover ? (
          <img
            src={coverUrl!}
            alt={title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-cover ${isActive ? 'podcast-orb-disc-spin' : ''}`}
          />
        ) : (
          <div className="relative w-full h-full flex items-center justify-center bg-gradient-to-br from-violet-700/80 via-[#211644] to-slate-950">
            {/* Subtle vinyl grooves */}
            <span className="absolute inset-[14%] rounded-full border border-white/10" aria-hidden="true" />
            <span className="absolute inset-[26%] rounded-full border border-white/[0.07]" aria-hidden="true" />
            {mode === 'live' ? (
              <Mic className="w-[34%] h-[34%] text-violet-100 drop-shadow" />
            ) : (
              <Headphones className="w-[34%] h-[34%] text-violet-100 drop-shadow" />
            )}
          </div>
        )}

        {/* Center subtle overlay scrim when custom play/pause action sits in the middle */}
        {centerAction && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/25 hover:bg-black/35 transition-colors">
            {centerAction}
          </div>
        )}
      </div>
    </div>
  );
};

export interface LiveAudioReplayHandle {
  togglePlay: () => void;
  toggleMute: () => void;
  skipBy: (deltaSeconds: number) => void;
  seekTo: (seconds: number) => void;
  getAudioElement?: () => HTMLAudioElement | null;
}

export interface LiveAudioReplaySnapshot {
  isPlaying: boolean;
  isMuted: boolean;
  currentTime: number;
  duration: number;
}

interface PodcastAudioReplayPlayerProps {
  streamId: string;
  src: string;
  title: string;
  subtitle?: string;
  coverUrl?: string | null;
  fallbackDurationSeconds?: number;
  isEn: boolean;
  controlRef?: React.MutableRefObject<LiveAudioReplayHandle | null>;
  onPlaybackSnapshot?: (snap: LiveAudioReplaySnapshot) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2];

export const PodcastAudioReplayPlayer: React.FC<PodcastAudioReplayPlayerProps> = ({
  src,
  title,
  subtitle,
  coverUrl,
  fallbackDurationSeconds = 0,
  isEn,
  controlRef,
  onPlaybackSnapshot,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(fallbackDurationSeconds || 0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [audioError, setAudioError] = useState(false);

  const effectiveDuration = duration > 0 && Number.isFinite(duration) ? duration : fallbackDurationSeconds || 0;
  const progress = effectiveDuration > 0 ? Math.min(1, currentTime / effectiveDuration) : 0;

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setAudioError(false);
    setDuration(fallbackDurationSeconds || 0);
  }, [src, fallbackDurationSeconds]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const seekToRatio = (ratio: number) => {
    const el = audioRef.current;
    const total = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : effectiveDuration;
    if (!total) return;
    const nextTime = Math.max(0, Math.min(total, ratio * total));
    setCurrentTime(nextTime);
    if (el) {
      try {
        el.currentTime = nextTime;
      } catch {}
    }
  };

  const skipBy = (delta: number) => {
    const el = audioRef.current;
    if (!el) return;
    const total = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : effectiveDuration;
    const nextTime = Math.max(0, Math.min(total || el.currentTime + Math.max(0, delta), el.currentTime + delta));
    try {
      el.currentTime = nextTime;
    } catch {}
    setCurrentTime(nextTime);
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % SPEED_OPTIONS.length;
    setSpeedIdx(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEED_OPTIONS[nextIdx];
    }
  };

  const toggleMute = () => {
    const el = audioRef.current;
    const next = !muted;
    setMuted(next);
    if (el) el.muted = next;
  };

  const handleVolumeChange = (nextVal: number) => {
    setVolume(nextVal);
    setMuted(nextVal === 0);
    if (audioRef.current) {
      audioRef.current.volume = nextVal;
      audioRef.current.muted = nextVal === 0;
    }
  };

  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = {
      togglePlay,
      toggleMute,
      skipBy,
      seekTo: (seconds: number) => {
        const el = audioRef.current;
        if (!el) return;
        const total = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : effectiveDuration;
        const nextTime = Math.max(0, total > 0 ? Math.min(total, seconds) : seconds);
        try {
          el.currentTime = nextTime;
        } catch {}
        setCurrentTime(nextTime);
      },
      getAudioElement: () => audioRef.current,
    };
    return () => {
      if (controlRef) controlRef.current = null;
    };
  });

  useEffect(() => {
    onPlaybackSnapshot?.({
      isPlaying,
      isMuted: muted,
      currentTime,
      duration: effectiveDuration,
    });
  }, [currentTime, effectiveDuration, isPlaying, muted, onPlaybackSnapshot]);

  return (
    <div className="podcast-stage-ui relative w-full h-full min-h-[300px] sm:min-h-[360px] flex flex-col items-center justify-between p-5 sm:p-6 text-white overflow-hidden bg-gradient-to-br from-[#1b1236] via-[#121022] to-[#090b14]">
      {coverUrl && (
        <img
          src={coverUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110 pointer-events-none"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -end-20 w-72 h-72 rounded-full bg-violet-600/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -start-20 w-64 h-64 rounded-full bg-fuchsia-600/15 blur-3xl"
      />

      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => setAudioError(true)}
      />

      {/* Top quiet header text */}
      <div className="relative z-10 text-center space-y-0.5 max-w-md pt-1">
        <div className="text-[11px] font-medium text-violet-200/80">
          {isEn ? 'Recorded Audio Replay' : 'بازپخش فایل صوتی ضبط‌شده'}
        </div>
        <div className="text-sm sm:text-base font-bold line-clamp-1">{title}</div>
        {subtitle && <div className="text-xs text-white/65 line-clamp-1">{subtitle}</div>}
      </div>

      {/* Central Interactive Circular Audio Slider */}
      <div className="relative z-10 flex flex-col items-center my-2">
        <CircularPodcastVisualizer
          title={title}
          coverUrl={coverUrl}
          mode="replay"
          isActive={isPlaying}
          progress={progress}
          sizePx={204}
          interactiveSeek
          onSeekRatio={seekToRatio}
          centerAction={
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? (isEn ? 'Pause' : 'توقف') : isEn ? 'Play' : 'پخش'}
              className="w-12 h-12 rounded-full bg-violet-600/90 hover:bg-violet-500 text-white shadow-xl flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ms-0.5" />
              )}
            </button>
          }
        />
        <div className="mt-1.5 text-[11px] tabular-nums text-violet-100/85 flex items-center gap-1.5">
          <span>{formatLiveDuration(currentTime)}</span>
          <span className="text-white/40">/</span>
          <span className="text-white/70">{formatLiveDuration(effectiveDuration)}</span>
        </div>
        {audioError && (
          <div className="mt-1 text-[11px] text-amber-300">
            {isEn
              ? 'Could not stream inline. Use the audio download menu below.'
              : 'امکان پخش مستقیم فراهم نشد؛ از دکمه دانلود فرمت صوتی استفاده کنید.'}
          </div>
        )}
      </div>

      {/* Bottom sleek transport bar */}
      <div className="relative z-10 w-full max-w-lg space-y-2.5">
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(progress * 1000)}
          onChange={(e) => seekToRatio(Number(e.target.value) / 1000)}
          aria-label={isEn ? 'Seek audio position' : 'جابه‌جایی در فایل صوتی'}
          className="w-full h-1.5 accent-violet-400 cursor-pointer rounded-full bg-white/15"
        />

        <div className="flex items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={cycleSpeed}
              className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold tabular-nums cursor-pointer transition-colors whitespace-nowrap"
              title={isEn ? 'Playback speed' : 'سرعت پخش'}
            >
              {SPEED_OPTIONS[speedIdx]}x
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => skipBy(-15)}
              title={isEn ? 'Back 15s' : '۱۵ ثانیه عقب'}
              aria-label={isEn ? 'Back 15 seconds' : '۱۵ ثانیه عقب'}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? (isEn ? 'Pause' : 'توقف') : isEn ? 'Play' : 'پخش'}
              className="w-10 h-10 rounded-full bg-white text-violet-950 hover:bg-violet-100 flex items-center justify-center shadow-md cursor-pointer transition-transform active:scale-95"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ms-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => skipBy(15)}
              title={isEn ? 'Forward 15s' : '۱۵ ثانیه جلو'}
              aria-label={isEn ? 'Forward 15 seconds' : '۱۵ ثانیه جلو'}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition-colors"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? (isEn ? 'Unmute' : 'باصدا') : isEn ? 'Mute' : 'بی‌صدا'}
              className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer transition-colors"
            >
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label={isEn ? 'Volume' : 'میزان صدا'}
              className="hidden sm:block w-16 h-1 accent-violet-400 cursor-pointer"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

interface AudioDownloadFormatMenuProps {
  streamId: string;
  isEn: boolean;
  isLightMode: boolean;
  recordingMime?: string | null;
  compact?: boolean;
}

export const AudioDownloadFormatMenu: React.FC<AudioDownloadFormatMenuProps> = ({
  streamId,
  isEn,
  isLightMode,
  recordingMime,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [selectedFmt, setSelectedFmt] = useState<PodcastAudioDownloadFormat>('mp3');
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const formats = useMemo(() => {
    const isMp4Source = (recordingMime || '').toLowerCase().includes('mp4');
    return PODCAST_DOWNLOAD_FORMATS.map((f) =>
      f.id === 'webm' && isMp4Source
        ? { ...f, label: 'M4A (اصلی)', descFa: 'نسخه اصلی ضبط‌شده', descEn: 'Original recording' }
        : f
    );
  }, [recordingMime]);

  const handleSelect = (fmt: PodcastAudioDownloadFormat) => {
    setSelectedFmt(fmt);
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative inline-flex items-center">
      <div className="inline-flex items-center rounded-xl overflow-hidden border border-violet-500/35 bg-violet-600/15">
        <a
          href={buildLiveReplayUrl(streamId, true, selectedFmt)}
          download={`podcast-live-${streamId}.${selectedFmt}`}
          className={`inline-flex items-center gap-1.5 ${
            compact ? 'px-3 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
          } font-bold text-violet-600 dark:text-violet-300 hover:bg-violet-600 hover:text-white transition-colors whitespace-nowrap`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>
            {isEn
              ? `Download ${selectedFmt.toUpperCase()}`
              : `دانلود صوت (${selectedFmt.toUpperCase()})`}
          </span>
        </a>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={isEn ? 'Choose audio format' : 'انتخاب فرمت صوتی'}
          className={`inline-flex items-center justify-center ${
            compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
          } border-s border-violet-500/30 text-violet-600 dark:text-violet-300 hover:bg-violet-600 hover:text-white transition-colors cursor-pointer`}
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && (
        <div
          className={`absolute bottom-full mb-2 end-0 w-60 rounded-2xl border shadow-2xl p-1.5 z-50 ${
            isLightMode
              ? 'bg-white border-slate-200 text-slate-900'
              : 'bg-[#141624] border-white/15 text-white'
          }`}
        >
          <div
            className={`px-2.5 py-1.5 text-[11px] font-semibold ${
              isLightMode ? 'text-slate-500' : 'text-zinc-400'
            }`}
          >
            {isEn ? 'Audio Download Format' : 'انتخاب فرمت دانلود صوت'}
          </div>
          {formats.map((fmt) => (
            <a
              key={fmt.id}
              href={buildLiveReplayUrl(streamId, true, fmt.id)}
              download={`podcast-live-${streamId}.${fmt.id}`}
              onClick={() => handleSelect(fmt.id)}
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                isLightMode
                  ? 'hover:bg-violet-50 text-slate-900'
                  : 'hover:bg-violet-500/20 text-white'
              }`}
            >
              <div className="min-w-0">
                <div className="font-bold font-mono">{fmt.label}</div>
                <div
                  className={`text-[10px] truncate ${
                    isLightMode ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  {isEn ? fmt.descEn : fmt.descFa}
                </div>
              </div>
              <Download className="w-3.5 h-3.5 text-violet-500 shrink-0" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
};
