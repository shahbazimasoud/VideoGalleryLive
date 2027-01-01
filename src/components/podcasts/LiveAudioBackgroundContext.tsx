import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  Headphones,
  Maximize2,
  X,
  Play,
  Pause,
  Volume2,
  VolumeX,
  RotateCcw,
  RotateCw,
  Users,
} from 'lucide-react';
import { formatLiveDuration, LiveStreamDto } from '../../services/liveApi';
import { usePodcastPlayer } from './PodcastPlayerContext';
import {
  LiveAudioControlHandle,
  LiveAudioPlaybackSnapshot,
  LiveStreamViewerModal,
} from '../gallery/LiveStreamViewerModal';

interface LiveAudioSession {
  stream: LiveStreamDto;
  minimized: boolean;
}

interface LiveAudioBackgroundContextValue {
  session: LiveAudioSession | null;
  snapshot: LiveAudioPlaybackSnapshot | null;
  isOpen: boolean;
  isMinimized: boolean;
  activeStreamId: string | null;
  openLivePodcast: (stream: LiveStreamDto, startMinimized?: boolean) => void;
  minimizeLivePodcast: () => void;
  restoreLivePodcast: () => void;
  closeLivePodcast: () => void;
  togglePlayOrMute: () => void;
  toggleMute: () => void;
  skipBy: (deltaSeconds: number) => void;
  _setSnapshot: (snap: LiveAudioPlaybackSnapshot | null) => void;
  _publishLevels: (levels: number[] | null) => void;
  _subscribeLevels: (cb: (levels: number[] | null) => void) => () => void;
  _controlRef: React.MutableRefObject<LiveAudioControlHandle | null>;
}

const LiveAudioBackgroundContext = createContext<LiveAudioBackgroundContextValue | null>(null);

export const LiveAudioBackgroundProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { isPlaying: episodePlaying, togglePlay: toggleEpisodePlay } = usePodcastPlayer();
  const [session, setSession] = useState<LiveAudioSession | null>(null);
  const [snapshot, setSnapshot] = useState<LiveAudioPlaybackSnapshot | null>(null);
  const controlRef = useRef<LiveAudioControlHandle | null>(null);
  const levelSubsRef = useRef<Set<(levels: number[] | null) => void>>(new Set());

  const publishLevels = useCallback((levels: number[] | null) => {
    levelSubsRef.current.forEach((cb) => {
      try {
        cb(levels);
      } catch {}
    });
  }, []);

  const subscribeLevels = useCallback((cb: (levels: number[] | null) => void) => {
    levelSubsRef.current.add(cb);
    return () => {
      levelSubsRef.current.delete(cb);
    };
  }, []);

  const openLivePodcast = useCallback(
    (stream: LiveStreamDto, startMinimized = false) => {
      // Avoid overlapping regular episode playback with live podcast audio
      if (episodePlaying) {
        try {
          toggleEpisodePlay();
        } catch {}
      }
      setSession((prev) => {
        if (prev && prev.stream.id === stream.id) {
          return { stream: { ...prev.stream, ...stream }, minimized: startMinimized };
        }
        setSnapshot({
          title: stream.title,
          artist: stream.hostFullName || stream.categoryName || 'Podcast',
          album: stream.categoryName || '',
          coverUrl: stream.previewImageDataUrl || null,
          isLive: stream.status === 'live',
          isPlaying: stream.status === 'live',
          isMuted: false,
          currentTime: stream.durationSeconds || 0,
          duration: stream.durationSeconds || 0,
          viewerCount: stream.viewerCount || 0,
        });
        return { stream, minimized: startMinimized };
      });
    },
    [episodePlaying, toggleEpisodePlay]
  );

  const minimizeLivePodcast = useCallback(() => {
    setSession((prev) => (prev ? { ...prev, minimized: true } : null));
  }, []);

  const restoreLivePodcast = useCallback(() => {
    setSession((prev) => (prev ? { ...prev, minimized: false } : null));
  }, []);

  const closeLivePodcast = useCallback(() => {
    setSession(null);
    setSnapshot(null);
    controlRef.current = null;
  }, []);

  const togglePlayOrMute = useCallback(() => {
    const ctrl = controlRef.current;
    if (!ctrl) return;
    if (snapshot?.isLive) {
      ctrl.toggleMute();
    } else {
      ctrl.togglePlay();
    }
  }, [snapshot?.isLive]);

  const toggleMute = useCallback(() => {
    controlRef.current?.toggleMute();
  }, []);

  const skipBy = useCallback((deltaSeconds: number) => {
    controlRef.current?.skipBy(deltaSeconds);
  }, []);

  // Stop live podcast automatically if the user starts a regular podcast episode
  useEffect(() => {
    const onStopLive = () => {
      setSession(null);
      setSnapshot(null);
      controlRef.current = null;
    };
    window.addEventListener('vg-stop-live-audio', onStopLive);
    return () => window.removeEventListener('vg-stop-live-audio', onStopLive);
  }, []);

  // OS Lock Screen & Hardware Media Keys via Media Session API
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!session || !snapshot) {
      try {
        ms.playbackState = 'none';
        ms.setActionHandler('play', null);
        ms.setActionHandler('pause', null);
        ms.setActionHandler('seekbackward', null);
        ms.setActionHandler('seekforward', null);
        ms.setActionHandler('stop', null);
      } catch {}
      return;
    }

    try {
      ms.metadata = new MediaMetadata({
        title: snapshot.title || session.stream.title,
        artist: snapshot.artist || session.stream.hostFullName || 'Podcast',
        album: snapshot.album || session.stream.categoryName || '',
        artwork: snapshot.coverUrl ? [{ src: snapshot.coverUrl }] : [],
      });
      ms.playbackState = snapshot.isPlaying && !snapshot.isMuted ? 'playing' : 'paused';

      ms.setActionHandler('play', () => {
        const ctrl = controlRef.current;
        if (!ctrl) return;
        if (snapshot.isLive) {
          if (snapshot.isMuted) ctrl.toggleMute();
        } else if (!snapshot.isPlaying) {
          ctrl.togglePlay();
        }
      });

      ms.setActionHandler('pause', () => {
        const ctrl = controlRef.current;
        if (!ctrl) return;
        if (snapshot.isLive) {
          if (!snapshot.isMuted) ctrl.toggleMute();
        } else if (snapshot.isPlaying) {
          ctrl.togglePlay();
        }
      });

      ms.setActionHandler('stop', () => {
        closeLivePodcast();
      });

      if (!snapshot.isLive && snapshot.duration > 0) {
        ms.setActionHandler('seekbackward', () => controlRef.current?.skipBy(-15));
        ms.setActionHandler('seekforward', () => controlRef.current?.skipBy(30));
        if (typeof ms.setPositionState === 'function') {
          try {
            ms.setPositionState({
              duration: Math.max(0.1, snapshot.duration),
              playbackRate: 1,
              position: Math.max(0, Math.min(snapshot.duration, snapshot.currentTime)),
            });
          } catch {}
        }
      } else {
        ms.setActionHandler('seekbackward', null);
        ms.setActionHandler('seekforward', null);
      }
    } catch {}
  }, [closeLivePodcast, session, snapshot]);

  return (
    <LiveAudioBackgroundContext.Provider
      value={{
        session,
        snapshot,
        isOpen: Boolean(session),
        isMinimized: Boolean(session?.minimized),
        activeStreamId: session?.stream.id ?? null,
        openLivePodcast,
        minimizeLivePodcast,
        restoreLivePodcast,
        closeLivePodcast,
        togglePlayOrMute,
        toggleMute,
        skipBy,
        _setSnapshot: setSnapshot,
        _publishLevels: publishLevels,
        _subscribeLevels: subscribeLevels,
        _controlRef: controlRef,
      }}
    >
      {children}
    </LiveAudioBackgroundContext.Provider>
  );
};

export function useLiveAudioBackground(): LiveAudioBackgroundContextValue {
  const ctx = useContext(LiveAudioBackgroundContext);
  if (!ctx) {
    throw new Error('useLiveAudioBackground must be used inside LiveAudioBackgroundProvider');
  }
  return ctx;
}

interface LiveAudioFloatingHostProps {
  isAuthenticated: boolean;
  isRtl: boolean;
  isEn: boolean;
  isLightMode: boolean;
  bottomOffsetClass?: string;
}

interface MiniLiveEqualizerProps {
  isActive: boolean;
  isMuted: boolean;
  isLightMode: boolean;
  subscribeLevels: (cb: (levels: number[] | null) => void) => () => void;
}

const MINI_EQ_FALLBACK_SPECS = [
  { maxPct: 62, durMs: 740, delayMs: -120 },
  { maxPct: 92, durMs: 620, delayMs: -360 },
  { maxPct: 76, durMs: 820, delayMs: -80 },
  { maxPct: 100, durMs: 560, delayMs: -240 },
  { maxPct: 84, durMs: 700, delayMs: -410 },
  { maxPct: 96, durMs: 650, delayMs: -180 },
  { maxPct: 72, durMs: 790, delayMs: -310 },
  { maxPct: 58, durMs: 680, delayMs: -60 },
];

/**
 * Compact reactive equalizer matching GoLivePodcastStudioModal bar shape & violet→fuchsia palette.
 * Uses real Web Audio AnalyserNode levels when available; falls back to the shared
 * .podcast-live-eq-bar animation when the browser lacks captureStream() on MSE/replay.
 */
const MiniLiveEqualizer: React.FC<MiniLiveEqualizerProps> = ({
  isActive,
  isMuted,
  isLightMode,
  subscribeLevels,
}) => {
  const [levels, setLevels] = useState<number[] | null>(null);

  useEffect(() => {
    return subscribeLevels(setLevels);
  }, [subscribeLevels]);

  const visualMuted = isMuted || !isActive;
  const hasRealLevels = !visualMuted && Array.isArray(levels) && levels.length > 0;
  const useCssFallback = !visualMuted && !hasRealLevels;

  const activeBarColor = isLightMode
    ? 'bg-gradient-to-t from-violet-600 to-fuchsia-400'
    : 'bg-gradient-to-t from-violet-500 to-fuchsia-300';

  return (
    <div
      dir="ltr"
      aria-hidden="true"
      className="flex items-end justify-center gap-[2.5px] h-6 shrink-0 px-0.5"
    >
      {MINI_EQ_FALLBACK_SPECS.map((spec, idx) => {
        const heightPct = visualMuted
          ? 16
          : hasRealLevels
          ? Math.round((levels![idx] ?? 0.14) * 100)
          : spec.maxPct;
        return (
          <span
            key={idx}
            className={`w-[3px] rounded-full transition-all duration-75 ${
              visualMuted ? 'bg-rose-400/40' : activeBarColor
            } ${useCssFallback ? 'podcast-live-eq-bar' : ''}`}
            style={
              useCssFallback
                ? ({
                    height: `${heightPct}%`,
                    transformOrigin: '50% 100%',
                    ['--eq-dur' as string]: `${spec.durMs}ms`,
                    ['--eq-delay' as string]: `${spec.delayMs}ms`,
                  } as React.CSSProperties)
                : { height: `${heightPct}%` }
            }
          />
        );
      })}
    </div>
  );
};

export const LiveAudioFloatingHost: React.FC<LiveAudioFloatingHostProps> = ({
  isAuthenticated,
  isRtl,
  isEn,
  isLightMode,
  bottomOffsetClass = 'bottom-4',
}) => {
  const {
    session,
    snapshot,
    minimizeLivePodcast,
    restoreLivePodcast,
    closeLivePodcast,
    togglePlayOrMute,
    toggleMute,
    skipBy,
    _setSnapshot,
    _publishLevels,
    _subscribeLevels,
    _controlRef,
  } = useLiveAudioBackground();
  const { currentEpisode } = usePodcastPlayer();

  if (!session) return null;

  const isLive = snapshot ? snapshot.isLive : session.stream.status === 'live';
  const isPlaying = snapshot ? snapshot.isPlaying : isLive;
  const isMuted = snapshot ? snapshot.isMuted : false;
  const title = snapshot?.title || session.stream.title;
  const subtitle = [
    snapshot?.album || session.stream.categoryName,
    snapshot?.artist || session.stream.hostFullName,
  ]
    .filter(Boolean)
    .join(' · ');
  const coverUrl = snapshot?.coverUrl || session.stream.previewImageDataUrl || null;
  const duration = snapshot?.duration || 0;
  const currentTime = snapshot?.currentTime || 0;
  const progressPct = !isLive && duration > 0 ? Math.min(100, Math.round((currentTime / duration) * 100)) : 0;

  // Stack cleanly above PodcastPlayerDock if a regular episode dock is also present
  const resolvedBottom = currentEpisode ? 'bottom-24' : bottomOffsetClass;

  return (
    <>
      {/* Persistent root-mounted viewer keeps WebSocket/WebRTC/MSE/replay audio completely uninterrupted */}
      <LiveStreamViewerModal
        streamId={session.stream.id}
        initialStream={session.stream}
        isAuthenticated={isAuthenticated}
        isRtl={isRtl}
        isEn={isEn}
        isLightMode={isLightMode}
        minimized={session.minimized}
        onMinimize={minimizeLivePodcast}
        onClose={closeLivePodcast}
        onAudioSnapshotChange={_setSnapshot}
        onAudioLevelsChange={_publishLevels}
        controlRef={_controlRef}
      />

      {/* Sleek Floating Live Audio Mini-Player */}
      {session.minimized && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className={`fixed ${resolvedBottom} start-3 end-3 sm:start-auto sm:end-4 z-[10400] sm:w-[400px] max-w-[calc(100vw-1.5rem)] rounded-2xl border shadow-2xl backdrop-blur-xl overflow-hidden transition-all ${
            isLightMode
              ? 'bg-white/95 border-violet-200 text-slate-900 shadow-violet-900/15'
              : 'bg-[#121022]/95 border-violet-500/35 text-white shadow-black/50'
          }`}
        >
          {/* Thin top progress line for replay */}
          {!isLive && (
            <div className="h-1 w-full bg-violet-500/15 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}

          <div className="px-3 py-2.5 flex items-center gap-2.5">
            {/* Cover / Pulsing Audio Disc */}
            <button
              type="button"
              onClick={restoreLivePodcast}
              className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-violet-500/40 bg-gradient-to-br from-violet-600 to-fuchsia-600 flex items-center justify-center cursor-pointer group"
              title={isEn ? 'Expand live audio player' : 'باز کردن پخش‌کننده کامل'}
            >
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Headphones className="w-5 h-5 text-white" />
              )}
              {isLive && !isMuted && (
                <span className="absolute bottom-1 end-1 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#121022] animate-pulse" />
              )}
            </button>

            {/* Title & Live Status */}
            <button
              type="button"
              onClick={restoreLivePodcast}
              className="min-w-0 flex-1 text-start cursor-pointer"
            >
              <div className="flex items-center gap-1.5 mb-0.5">
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${
                    isLive
                      ? 'bg-violet-600 text-white'
                      : isLightMode
                      ? 'bg-fuchsia-100 text-fuchsia-700'
                      : 'bg-fuchsia-500/20 text-fuchsia-300'
                  }`}
                >
                  {isLive && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
                  <span>
                    {isLive
                      ? isEn ? 'LIVE' : 'زنده'
                      : isEn ? 'REPLAY' : 'بازپخش'}
                  </span>
                </span>
                {isLive && snapshot && (
                  <span className={`inline-flex items-center gap-0.5 text-[10px] tabular-nums ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                    <Users className="w-2.5 h-2.5" />
                    <span>{snapshot.viewerCount}</span>
                  </span>
                )}
                {!isLive && duration > 0 && (
                  <span className={`text-[10px] font-mono tabular-nums ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`} dir="ltr">
                    {formatLiveDuration(currentTime)} / {formatLiveDuration(duration)}
                  </span>
                )}
              </div>
              <div className="text-xs font-extrabold truncate">{title}</div>
              {subtitle && (
                <div className={`text-[10px] truncate ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                  {subtitle}
                </div>
              )}
            </button>

            {/* Compact reactive equalizer matching the live podcast studio style */}
            <MiniLiveEqualizer
              isActive={isPlaying}
              isMuted={isMuted}
              isLightMode={isLightMode}
              subscribeLevels={_subscribeLevels}
            />

            {/* Playback Controls */}
            <div className="flex items-center gap-1 shrink-0">
              {!isLive && (
                <button
                  type="button"
                  onClick={() => skipBy(-15)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    isLightMode ? 'hover:bg-slate-100 text-slate-600' : 'hover:bg-white/10 text-zinc-300'
                  }`}
                  title={isEn ? 'Back 15s' : '۱۵ ثانیه عقب'}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={isLive ? toggleMute : togglePlayOrMute}
                className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-600 hover:brightness-110 text-white flex items-center justify-center shadow-md cursor-pointer transition-transform active:scale-95"
                title={
                  isLive
                    ? isMuted
                      ? isEn ? 'Unmute' : 'وصل صدا'
                      : isEn ? 'Mute' : 'بی‌صدا'
                    : isPlaying
                    ? isEn ? 'Pause' : 'توقف'
                    : isEn ? 'Play' : 'پخش'
                }
              >
                {isLive ? (
                  isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ms-0.5" />
                )}
              </button>

              {!isLive && (
                <button
                  type="button"
                  onClick={() => skipBy(30)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    isLightMode ? 'hover:bg-slate-100 text-slate-600' : 'hover:bg-white/10 text-zinc-300'
                  }`}
                  title={isEn ? 'Forward 30s' : '۳۰ ثانیه جلو'}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={restoreLivePodcast}
                className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  isLightMode ? 'hover:bg-slate-100 text-slate-600' : 'hover:bg-white/10 text-zinc-300'
                }`}
                title={isEn ? 'Open full player' : 'باز کردن پنجره پخش'}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={closeLivePodcast}
                className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  isLightMode ? 'hover:bg-rose-50 text-slate-500 hover:text-rose-600' : 'hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300'
                }`}
                title={isEn ? 'Stop & close' : 'توقف و بستن'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
