import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  Flag,
  Gauge,
  Link2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Share2,
  SlidersHorizontal,
  ThumbsUp,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { VideoGalleryItemDto } from '../../types';
import {
  getVideoWatchProgress,
  saveVideoWatchProgress,
  trackVideoWatchTime,
} from '../../services/galleryApi';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const sStr = String(s).padStart(2, '0');
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${sStr}`;
  }
  return `${m}:${sStr}`;
}

export interface CinemaVideoPlayerProps {
  video: VideoGalleryItemDto;
  isEn: boolean;
  isRtl: boolean;
  liked: boolean;
  canLike: boolean;
  canShare: boolean;
  canDownload: boolean;
  playbackSpeed: number;
  onChangePlaybackSpeed: (speed: number) => void;
  onToggleLike: () => void;
  onCopyLink: (mode: 'gallery' | 'watch') => void;
  onOpenReport: () => void;
  onOpenFullViewport?: () => void;
  onBack?: () => void;
  onMediaError: () => void;
  mode: 'modal' | 'viewport';
  reportOpen?: boolean;
  /** Optional ref exposed to parent for triggering fullscreen externally */
  fullscreenTriggerRef?: React.MutableRefObject<(() => void) | null>;
}

export const CinemaVideoPlayer: React.FC<CinemaVideoPlayerProps> = ({
  video,
  isEn,
  isRtl,
  liked,
  canLike,
  canShare,
  canDownload,
  playbackSpeed,
  onChangePlaybackSpeed,
  onToggleLike,
  onCopyLink,
  onOpenReport,
  onOpenFullViewport,
  onBack,
  onMediaError,
  mode,
  reportOpen = false,
  fullscreenTriggerRef,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const optionsRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const resumedVideoIdRef = useRef<string | null>(null);
  const lastProgressSaveRef = useRef<number>(0);
  const isSeekingRef = useRef(false);
  const watchAccumRef = useRef<{ videoId: string; lastWallMs: number | null; pendingSec: number }>({
    videoId: video.id,
    lastWallMs: null,
    pendingSec: 0,
  });

  const [controlsVisible, setControlsVisible] = useState(true);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [isOsFullscreen, setIsOsFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState(0);

  const optionsOpenRef = useRef(optionsOpen);
  optionsOpenRef.current = optionsOpen;

  const flushWatchSeconds = useCallback((vidId: string, useBeacon = false) => {
    const acc = watchAccumRef.current;
    if (acc.videoId !== vidId) return;
    if (acc.lastWallMs !== null) {
      const elapsed = Math.min(30, (Date.now() - acc.lastWallMs) / 1000);
      if (elapsed > 0) acc.pendingSec += elapsed;
      acc.lastWallMs = null;
    }
    const toSend = Math.floor(acc.pendingSec);
    if (toSend >= 1) {
      acc.pendingSec -= toSend;
      trackVideoWatchTime(vidId, toSend, useBeacon);
    }
  }, []);

  // Reset state cleanly when switching videos
  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setIsPlaying(false);
    setOptionsOpen(false);
    watchAccumRef.current = { videoId: video.id, lastWallMs: null, pendingSec: 0 };

    return () => {
      flushWatchSeconds(video.id, true);
      const el = videoRef.current;
      if (el && Number.isFinite(el.duration) && el.duration > 0) {
        saveVideoWatchProgress(video.id, el.currentTime, el.duration);
      }
    };
  }, [video.id, flushWatchSeconds]);

  // Apply playback speed
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed, video.id]);

  // Auto-fade bottom bar after inactivity while playing
  const bumpControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !optionsOpenRef.current) {
        setControlsVisible(false);
      }
    }, 3200);
  }, []);

  useEffect(() => {
    bumpControls();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [bumpControls]);

  useEffect(() => {
    if (optionsOpen) {
      setControlsVisible(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    } else {
      bumpControls();
    }
  }, [optionsOpen, bumpControls]);

  // Close options popover on outside click
  useEffect(() => {
    if (!optionsOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (optionsRef.current && target && !optionsRef.current.contains(target)) {
        setOptionsOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('touchstart', onPointerDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('touchstart', onPointerDown, true);
    };
  }, [optionsOpen]);

  // Track OS fullscreen specifically against this player wrapper
  useEffect(() => {
    const onFsChange = () => {
      setIsOsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlayPause = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    bumpControls();
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  }, [bumpControls]);

  const seekBy = useCallback(
    (delta: number) => {
      const el = videoRef.current;
      if (!el || !Number.isFinite(el.duration)) return;
      bumpControls();
      const next = Math.max(0, Math.min(el.duration, el.currentTime + delta));
      el.currentTime = next;
      setCurrentTime(next);
    },
    [bumpControls]
  );

  const toggleMute = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    bumpControls();
    if (el.muted || el.volume === 0) {
      el.muted = false;
      if (el.volume === 0) {
        el.volume = 0.7;
        setVolume(0.7);
      }
      setIsMuted(false);
    } else {
      el.muted = true;
      setIsMuted(true);
    }
  }, [bumpControls]);

  const handleVolumeChange = (nextVol: number) => {
    const el = videoRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(1, nextVol));
    el.volume = clamped;
    el.muted = clamped === 0;
    setVolume(clamped);
    setIsMuted(clamped === 0);
    bumpControls();
  };

  const toggleOsFullscreen = useCallback(() => {
    const target = containerRef.current;
    if (!target) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      target.requestFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!fullscreenTriggerRef) return;
    fullscreenTriggerRef.current = toggleOsFullscreen;
    return () => {
      fullscreenTriggerRef.current = null;
    };
  }, [fullscreenTriggerRef, toggleOsFullscreen]);

  // Unified keyboard shortcuts (Space/K, Arrows, M, F, Esc for options menu)
  useEffect(() => {
    if (reportOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'Escape') {
        if (optionsOpenRef.current) {
          e.stopPropagation();
          setOptionsOpen(false);
          return;
        }
        if (mode === 'viewport' && !document.fullscreenElement && onBack) {
          onBack();
        }
        return;
      }
      bumpControls();
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        toggleOsFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reportOpen, mode, onBack, bumpControls, togglePlayPause, seekBy, toggleMute, toggleOsFullscreen]);

  // Scrubber helpers
  const computeProgressFromClientX = (clientX: number): { pct: number; time: number } => {
    const bar = progressBarRef.current;
    if (!bar || !duration) return { pct: 0, time: 0 };
    const rect = bar.getBoundingClientRect();
    const raw = (clientX - rect.left) / Math.max(1, rect.width);
    const pct = Math.max(0, Math.min(1, raw));
    return { pct: pct * 100, time: pct * duration };
  };

  const applySeekFromClientX = (clientX: number) => {
    const el = videoRef.current;
    if (!el || !duration) return;
    const { time } = computeProgressFromClientX(clientX);
    el.currentTime = time;
    setCurrentTime(time);
  };

  const handleProgressPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    isSeekingRef.current = true;
    (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
    applySeekFromClientX(e.clientX);
    bumpControls();
  };

  const handleProgressPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { pct, time } = computeProgressFromClientX(e.clientX);
    setHoverPct(pct);
    setHoverTime(duration > 0 ? time : null);
    if (isSeekingRef.current) {
      applySeekFromClientX(e.clientX);
    }
  };

  const handleProgressPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isSeekingRef.current) {
      isSeekingRef.current = false;
      (e.currentTarget as HTMLDivElement).releasePointerCapture?.(e.pointerId);
    }
  };

  const playedPct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;
  const bufferedPct = duration > 0 ? Math.max(0, Math.min(100, (bufferedEnd / duration) * 100)) : 0;
  const showBackArrow = mode === 'viewport' && Boolean(onBack);

  return (
    <div
      ref={containerRef}
      onMouseMove={bumpControls}
      onTouchStart={bumpControls}
      className="relative w-full h-full bg-black overflow-hidden flex items-center justify-center select-none"
    >
      <video
        key={video.id}
        ref={videoRef}
        src={video.streamUrl}
        poster={video.thumbnailUrl || undefined}
        autoPlay
        playsInline
        preload="metadata"
        onClick={() => {
          if (optionsOpen) {
            setOptionsOpen(false);
            return;
          }
          togglePlayPause();
        }}
        onDoubleClick={toggleOsFullscreen}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          setDuration(Number.isFinite(el.duration) ? el.duration : 0);
          setVolume(el.volume);
          setIsMuted(el.muted);
          el.playbackRate = playbackSpeed;
          if (resumedVideoIdRef.current !== video.id) {
            resumedVideoIdRef.current = video.id;
            const saved = getVideoWatchProgress(video.id);
            if (
              saved &&
              saved.currentTime >= 2 &&
              saved.percent < 95 &&
              Number.isFinite(el.duration) &&
              el.duration > 0 &&
              saved.currentTime < el.duration - 2
            ) {
              try {
                el.currentTime = saved.currentTime;
                setCurrentTime(saved.currentTime);
              } catch {}
            }
          }
        }}
        onProgress={(e) => {
          const el = e.currentTarget;
          if (el.buffered.length > 0) {
            setBufferedEnd(el.buffered.end(el.buffered.length - 1));
          }
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (!isSeekingRef.current) {
            setCurrentTime(el.currentTime);
          }
          if (Number.isFinite(el.duration) && el.duration > 0 && el.duration !== duration) {
            setDuration(el.duration);
          }
          const now = Date.now();
          if (!el.paused && watchAccumRef.current.videoId === video.id) {
            if (watchAccumRef.current.lastWallMs !== null) {
              const elapsed = Math.min(10, (now - watchAccumRef.current.lastWallMs) / 1000);
              if (elapsed > 0) watchAccumRef.current.pendingSec += elapsed;
            }
            watchAccumRef.current.lastWallMs = now;
            if (watchAccumRef.current.pendingSec >= 15) {
              const toSend = Math.floor(watchAccumRef.current.pendingSec);
              watchAccumRef.current.pendingSec -= toSend;
              trackVideoWatchTime(video.id, toSend, false);
            }
          }
          if (now - lastProgressSaveRef.current < 1200) return;
          lastProgressSaveRef.current = now;
          saveVideoWatchProgress(video.id, el.currentTime, el.duration);
        }}
        onPlay={() => {
          setIsPlaying(true);
          bumpControls();
          if (watchAccumRef.current.videoId !== video.id) {
            watchAccumRef.current = { videoId: video.id, lastWallMs: Date.now(), pendingSec: 0 };
          } else {
            watchAccumRef.current.lastWallMs = Date.now();
          }
        }}
        onPause={(e) => {
          setIsPlaying(false);
          setControlsVisible(true);
          flushWatchSeconds(video.id, false);
          const el = e.currentTarget;
          saveVideoWatchProgress(video.id, el.currentTime, el.duration);
        }}
        onSeeked={(e) => {
          const el = e.currentTarget;
          setCurrentTime(el.currentTime);
          if (!el.paused && watchAccumRef.current.videoId === video.id) {
            watchAccumRef.current.lastWallMs = Date.now();
          }
          saveVideoWatchProgress(video.id, el.currentTime, el.duration);
        }}
        onEnded={(e) => {
          setIsPlaying(false);
          setControlsVisible(true);
          flushWatchSeconds(video.id, true);
          const el = e.currentTarget;
          saveVideoWatchProgress(video.id, el.duration, el.duration);
        }}
        onError={onMediaError}
        className="w-full h-full object-contain bg-black cursor-pointer"
      />

      {/* Unified Cinema Bottom Progress & Controls Bar (identical in Modal, Viewport & OS Fullscreen) */}
      <div
        dir="ltr"
        className={`cinema-player-ui absolute bottom-0 left-0 right-0 z-20 px-3 sm:px-5 pt-12 pb-2.5 sm:pb-3 transition-opacity duration-200 ${
          controlsVisible || !isPlaying || optionsOpen
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
        style={{
          background:
            'linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.62) 55%, rgba(0,0,0,0) 100%)',
        }}
      >
        {/* Interactive Progress / Seek Bar */}
        <div
          ref={progressBarRef}
          onPointerDown={handleProgressPointerDown}
          onPointerMove={handleProgressPointerMove}
          onPointerUp={handleProgressPointerUp}
          onPointerLeave={() => setHoverTime(null)}
          role="slider"
          aria-label={isEn ? 'Seek video' : 'جابه‌جایی زمان ویدیو'}
          aria-valuemin={0}
          aria-valuemax={Math.round(duration || 0)}
          aria-valuenow={Math.round(currentTime)}
          className="group relative h-5 flex items-center cursor-pointer touch-none mb-1"
        >
          {hoverTime !== null && (
            <div
              className="absolute -top-7 px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums pointer-events-none border border-white/15 shadow-lg -translate-x-1/2"
              style={{
                left: `${Math.max(4, Math.min(96, hoverPct))}%`,
                backgroundColor: 'rgba(10,12,18,0.94)',
                color: '#ffffff',
              }}
            >
              {formatTime(hoverTime)}
            </div>
          )}

          <div className="relative w-full h-1 group-hover:h-1.5 rounded-full bg-white/25 overflow-hidden transition-all duration-150">
            <div
              className="absolute inset-y-0 left-0 bg-white/35 rounded-full"
              style={{ width: `${bufferedPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ width: `${playedPct}%`, backgroundColor: '#f43f5e' }}
            />
          </div>

          <div
            className="absolute w-3.5 h-3.5 rounded-full shadow-md -translate-x-1/2 scale-0 group-hover:scale-100 transition-transform duration-150 pointer-events-none"
            style={{ left: `${playedPct}%`, backgroundColor: '#f43f5e', border: '2px solid #ffffff' }}
          />
        </div>

        {/* Bottom Control Row */}
        <div className="flex items-center justify-between gap-2">
          {/* Left group */}
          <div className="flex items-center gap-0.5 sm:gap-1.5 min-w-0">
            {showBackArrow && (
              <button
                type="button"
                onClick={onBack}
                className="p-2 rounded-lg hover:bg-white/15 transition cursor-pointer shrink-0"
                style={{ color: '#ffffff' }}
                title={isEn ? 'Back to Gallery (Esc)' : 'بازگشت به گالری (Esc)'}
                aria-label={isEn ? 'Back to Gallery' : 'بازگشت به گالری'}
              >
                {isRtl ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              </button>
            )}

            <button
              type="button"
              onClick={togglePlayPause}
              className="p-2 rounded-lg hover:bg-white/15 transition cursor-pointer shrink-0"
              style={{ color: '#ffffff' }}
              title={isPlaying ? (isEn ? 'Pause (Space)' : 'توقف (Space)') : isEn ? 'Play (Space)' : 'پخش (Space)'}
              aria-label={isPlaying ? (isEn ? 'Pause' : 'توقف') : isEn ? 'Play' : 'پخش'}
            >
              {isPlaying ? <Pause className="w-4.5 h-4.5 fill-current" /> : <Play className="w-4.5 h-4.5 fill-current" />}
            </button>

            <button
              type="button"
              onClick={() => seekBy(-10)}
              className="hidden sm:inline-flex p-2 rounded-lg hover:bg-white/15 transition cursor-pointer shrink-0"
              style={{ color: '#ffffff' }}
              title={isEn ? 'Back 10s' : '۱۰ ثانیه عقب'}
              aria-label={isEn ? 'Back 10 seconds' : '۱۰ ثانیه عقب'}
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => seekBy(10)}
              className="hidden sm:inline-flex p-2 rounded-lg hover:bg-white/15 transition cursor-pointer shrink-0"
              style={{ color: '#ffffff' }}
              title={isEn ? 'Forward 10s' : '۱۰ ثانیه جلو'}
              aria-label={isEn ? 'Forward 10 seconds' : '۱۰ ثانیه جلو'}
            >
              <RotateCw className="w-4 h-4" />
            </button>

            {/* Volume Control */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleMute}
                className="p-2 rounded-lg hover:bg-white/15 transition cursor-pointer"
                style={{ color: '#ffffff' }}
                title={isMuted ? (isEn ? 'Unmute (M)' : 'فعال‌سازی صدا (M)') : isEn ? 'Mute (M)' : 'بی‌صدا (M)'}
                aria-label={isMuted ? (isEn ? 'Unmute' : 'فعال‌سازی صدا') : isEn ? 'Mute' : 'بی‌صدا'}
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : volume < 0.5 ? (
                  <Volume1 className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={isMuted ? 0 : volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label={isEn ? 'Volume' : 'صدا'}
                style={{ '--vol-pct': `${Math.round((isMuted ? 0 : volume) * 100)}%` } as React.CSSProperties}
                className="vg-volume-slider hidden md:block w-16 lg:w-20"
              />
            </div>

            {/* Timestamp */}
            <span
              className="text-[11px] sm:text-xs font-mono tabular-nums px-1.5 shrink-0"
              style={{ color: '#ffffff' }}
            >
              {formatTime(currentTime)}{' '}
              <span className="cinema-muted" style={{ color: 'rgba(255,255,255,0.5)' }}>/</span>{' '}
              {formatTime(duration)}
            </span>

            {/* Title (shown in viewport/OS fullscreen on wider viewports) */}
            {(mode === 'viewport' || isOsFullscreen) && (
              <span
                dir={isRtl ? 'rtl' : 'ltr'}
                className="hidden lg:inline-block text-xs truncate max-w-[260px] xl:max-w-[380px] pl-2 border-l border-white/15 cinema-muted"
                style={{ color: 'rgba(255,255,255,0.82)' }}
                title={video.title}
              >
                {video.title}
              </span>
            )}
          </div>

          {/* Right group: Options Menu right beside Fullscreen */}
          <div className="flex items-center gap-1 shrink-0">
            <div className="relative" ref={optionsRef}>
              <button
                type="button"
                onClick={() => setOptionsOpen((prev) => !prev)}
                aria-expanded={optionsOpen}
                aria-haspopup="menu"
                title={isEn ? 'More options' : 'گزینه‌های بیشتر'}
                aria-label={isEn ? 'More options' : 'گزینه‌های بیشتر'}
                className={`relative p-2 rounded-lg transition cursor-pointer ${
                  optionsOpen ? 'bg-white/25' : 'hover:bg-white/15'
                }`}
                style={{ color: '#ffffff' }}
              >
                <SlidersHorizontal className="w-4 h-4" />
                {playbackSpeed !== 1 && (
                  <span
                    className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: '#f43f5e' }}
                  />
                )}
              </button>

              {optionsOpen && (
                <div
                  role="menu"
                  dir={isRtl ? 'rtl' : 'ltr'}
                  className={`absolute bottom-full right-0 mb-2 w-[min(17rem,calc(100vw-1.5rem))] max-h-[min(24rem,calc(100vh-6rem))] overflow-y-auto custom-scrollbar rounded-2xl border border-white/15 shadow-2xl backdrop-blur-2xl ${
                    isRtl ? 'text-right' : 'text-left'
                  }`}
                  style={{
                    backgroundColor: 'rgba(12, 14, 20, 0.96)',
                    color: '#ffffff',
                  }}
                >
                  {/* Video Metadata Header */}
                  <div className="px-3.5 py-2 border-b border-white/10">
                    <p
                      className="text-xs font-semibold truncate"
                      style={{ color: '#ffffff' }}
                      title={video.title}
                    >
                      {video.title}
                    </p>
                    <p
                      className="cinema-muted text-[10px] truncate mt-0.5 flex items-center gap-1.5"
                      style={{ color: '#cbd5e1' }}
                    >
                      <span className="cinema-muted" style={{ color: '#cbd5e1' }}>{video.categoryName}</span>
                      {video.department && (
                        <>
                          <span aria-hidden="true" className="cinema-muted" style={{ color: '#94a3b8' }}>·</span>
                          <span className="cinema-muted" style={{ color: '#cbd5e1' }}>{video.department}</span>
                        </>
                      )}
                    </p>
                  </div>

                  {/* Playback Speed Selector */}
                  <div className="px-3.5 py-2 border-b border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1.5" style={{ color: '#ffffff' }}>
                        <Gauge className="w-3.5 h-3.5" style={{ color: '#cbd5e1' }} />
                        <span style={{ color: '#ffffff' }}>{isEn ? 'Playback Speed' : 'سرعت پخش'}</span>
                      </span>
                      <span className="cinema-accent font-mono tabular-nums font-semibold" style={{ color: '#fb7185' }}>
                        {playbackSpeed}×
                      </span>
                    </div>
                    <div
                      dir="ltr"
                      className="grid grid-cols-5 gap-1 p-0.5 rounded-lg"
                      style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}
                    >
                      {SPEED_OPTIONS.map((spd) => {
                        const active = playbackSpeed === spd;
                        return (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => onChangePlaybackSpeed(spd)}
                            className="py-1 rounded-md text-[11px] font-mono tabular-nums transition cursor-pointer"
                            style={{
                              backgroundColor: active ? '#f43f5e' : 'transparent',
                              color: '#ffffff',
                              fontWeight: active ? 700 : 500,
                            }}
                          >
                            {spd}×
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Action Rows */}
                  <div className="p-1.5 space-y-0.5">
                    {canLike && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={onToggleLike}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-white/10 transition cursor-pointer ${
                          liked ? 'cinema-liked' : ''
                        }`}
                        style={{ color: liked ? '#93c5fd' : '#ffffff' }}
                      >
                        <span className="flex items-center gap-2.5">
                          <ThumbsUp
                            className={`w-3.5 h-3.5 ${liked ? 'cinema-liked fill-current' : ''}`}
                            style={{ color: liked ? '#93c5fd' : '#ffffff' }}
                          />
                          <span className={liked ? 'cinema-liked' : ''} style={{ color: liked ? '#93c5fd' : '#ffffff' }}>
                            {liked ? (isEn ? 'Liked' : 'پسندیده شده') : isEn ? 'Like' : 'پسندیدن'}
                          </span>
                        </span>
                        <span
                          className={`font-mono tabular-nums text-[11px] ${liked ? 'cinema-liked' : 'cinema-muted'}`}
                          style={{ color: liked ? '#93c5fd' : '#cbd5e1' }}
                        >
                          {video.likesCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
                        </span>
                      </button>
                    )}

                    {canShare && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOptionsOpen(false);
                            onCopyLink('gallery');
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-white/10 transition cursor-pointer"
                          style={{ color: '#ffffff' }}
                        >
                          <Share2 className="w-3.5 h-3.5" style={{ color: '#e2e8f0' }} />
                          <span style={{ color: '#ffffff' }}>
                            {isEn ? 'Copy Gallery Link' : 'کپی لینک گالری'}
                          </span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOptionsOpen(false);
                            onCopyLink('watch');
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-white/10 transition cursor-pointer"
                          style={{ color: '#ffffff' }}
                        >
                          <Link2 className="w-3.5 h-3.5" style={{ color: '#e2e8f0' }} />
                          <span style={{ color: '#ffffff' }}>
                            {isEn ? 'Copy Full-Viewport Link' : 'کپی لینک پخش تمام‌صفحه'}
                          </span>
                        </button>
                      </>
                    )}

                    {mode === 'modal' && onOpenFullViewport && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOptionsOpen(false);
                          onOpenFullViewport();
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-white/10 transition cursor-pointer"
                        style={{ color: '#ffffff' }}
                      >
                        <ExternalLink className="w-3.5 h-3.5" style={{ color: '#e2e8f0' }} />
                        <span style={{ color: '#ffffff' }}>
                          {isEn ? 'Open Full-Viewport Player' : 'باز کردن تمام‌صفحه مرورگر'}
                        </span>
                      </button>
                    )}

                    {canDownload && (
                      <a
                        href={video.downloadUrl}
                        role="menuitem"
                        onClick={() => setOptionsOpen(false)}
                        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-white/10 transition"
                        style={{ color: '#ffffff' }}
                      >
                        <Download className="w-3.5 h-3.5" style={{ color: '#e2e8f0' }} />
                        <span style={{ color: '#ffffff' }}>
                          {isEn ? 'Download Video' : 'دانلود ویدیو'}
                        </span>
                      </a>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOptionsOpen(false);
                        onOpenReport();
                      }}
                      className="cinema-danger w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-rose-500/15 transition cursor-pointer"
                      style={{ color: '#fda4af' }}
                    >
                      <Flag className="cinema-danger w-3.5 h-3.5" style={{ color: '#fda4af' }} />
                      <span className="cinema-danger" style={{ color: '#fda4af' }}>
                        {isEn ? 'Report Video' : 'گزارش مشکل یا تخلف'}
                      </span>
                    </button>
                  </div>

                  {showBackArrow && (
                    <div className="p-1.5 border-t border-white/10">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOptionsOpen(false);
                          onBack?.();
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-white/10 transition cursor-pointer"
                        style={{ color: '#ffffff' }}
                      >
                        {isRtl ? (
                          <ArrowRight className="w-3.5 h-3.5" style={{ color: '#e2e8f0' }} />
                        ) : (
                          <ArrowLeft className="w-3.5 h-3.5" style={{ color: '#e2e8f0' }} />
                        )}
                        <span style={{ color: '#ffffff' }}>
                          {isEn ? 'Back to Gallery' : 'بازگشت به گالری'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Fullscreen Toggle (Far Right) */}
            <button
              type="button"
              onClick={toggleOsFullscreen}
              className="p-2 rounded-lg hover:bg-white/15 transition cursor-pointer shrink-0"
              style={{ color: '#ffffff' }}
              title={isEn ? 'Toggle Fullscreen (F)' : 'تمام‌صفحه سیستم (F)'}
              aria-label={isEn ? 'Toggle Fullscreen' : 'تمام‌صفحه سیستم'}
            >
              {isOsFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
