import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  RotateCw,
  Repeat,
  Repeat1,
  Shuffle,
  Volume1,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Minus,
  X,
  Heart,
  Share2,
  Download,
  ListMusic,
  Check,
  Loader2,
  Flag,
} from 'lucide-react';
import { formatAudioTime } from '../../services/podcastApi';
import { usePodcastPlayer } from './PodcastPlayerContext';
import { OneUiWavyScrubber } from './OneUiWavyScrubber';
import { PodcastCoverArt } from './PodcastCoverArt';
import { CircularWaveOrb } from './CircularWaveOrb';
import { HeartBurstEffect } from './HeartBurstEffect';
import { ReportPodcastModal } from './ReportPodcastModal';
import { useScrollLock } from '../../utils/useScrollLock';

interface PodcastPlayerDockProps {
  isEn: boolean;
  isRtl: boolean;
  isLightMode: boolean;
  bottomOffsetClass?: string;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export const PodcastPlayerDock: React.FC<PodcastPlayerDockProps> = ({
  isEn,
  isRtl,
  isLightMode,
  bottomOffsetClass = 'bottom-4',
}) => {
  const {
    currentEpisode,
    queue,
    queueLabel,
    isPlaying,
    isBuffering,
    isExpanded,
    isMinimized,
    currentTime,
    duration,
    playbackRate,
    volume,
    isMuted,
    repeatMode,
    isShuffled,
    canPlayNext,
    likedIds,
    playEpisode,
    togglePlay,
    seekTo,
    skipBy,
    playNext,
    playPrev,
    cycleRepeatMode,
    toggleShuffle,
    setPlaybackRate,
    setVolume,
    toggleMute,
    setExpanded,
    minimizePlayer,
    restorePlayer,
    closePlayer,
    likeCurrentEpisode,
    shareCurrentEpisode,
  } = usePodcastPlayer();

  const [showQueue, setShowQueue] = useState(false);
  const [showMiniQueue, setShowMiniQueue] = useState(false);
  const [showMiniVolume, setShowMiniVolume] = useState(false);
  const [copied, setCopied] = useState(false);
  const [heartBurstSeq, setHeartBurstSeq] = useState(0);
  const [isMinimizing, setIsMinimizing] = useState(false);
  const [isOrbExiting, setIsOrbExiting] = useState(false);
  const [isRestoringDock, setIsRestoringDock] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const miniVolumeRef = useRef<HTMLDivElement | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const restoreTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (animTimerRef.current !== null) window.clearTimeout(animTimerRef.current);
      if (restoreTimerRef.current !== null) window.clearTimeout(restoreTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showMiniVolume) return;
    const handleOutside = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest('[data-mini-volume]')) return;
      if (miniVolumeRef.current && !miniVolumeRef.current.contains(ev.target as Node)) {
        setShowMiniVolume(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setShowMiniVolume(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showMiniVolume]);

  useEffect(() => {
    setShowMiniVolume(false);
    setShowMiniQueue(false);
  }, [currentEpisode?.id]);

  useScrollLock(Boolean(currentEpisode) && isExpanded && !isMinimized);

  if (!currentEpisode) return null;

  const isCurrentLiked = Boolean(likedIds[currentEpisode.id]);

  const handleMinimize = () => {
    if (isMinimizing || isMinimized) return;
    setShowMiniQueue(false);
    setShowMiniVolume(false);
    setShowQueue(false);
    setIsRestoringDock(false);
    setIsMinimizing(true);
    if (animTimerRef.current !== null) window.clearTimeout(animTimerRef.current);
    animTimerRef.current = window.setTimeout(() => {
      animTimerRef.current = null;
      minimizePlayer();
      setIsMinimizing(false);
    }, 350);
  };

  const handleRestoreFromOrb = () => {
    if (isOrbExiting) return;
    setIsOrbExiting(true);
    if (animTimerRef.current !== null) window.clearTimeout(animTimerRef.current);
    animTimerRef.current = window.setTimeout(() => {
      animTimerRef.current = null;
      restorePlayer();
      setIsOrbExiting(false);
      setIsRestoringDock(true);
      if (restoreTimerRef.current !== null) window.clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = window.setTimeout(() => {
        restoreTimerRef.current = null;
        setIsRestoringDock(false);
      }, 380);
    }, 250);
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
  };

  const handleLike = async () => {
    if (!isCurrentLiked) {
      setHeartBurstSeq((n) => n + 1);
    }
    await likeCurrentEpisode();
  };

  const handleShare = async () => {
    const url = await shareCurrentEpisode();
    if (url) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const effectiveDur = duration > 0 ? duration : currentEpisode.durationSeconds || 0;
  const speedLabel = `${playbackRate}×`;
  const playlistTitle = queueLabel || currentEpisode.categoryName || (isEn ? 'Playlist' : 'لیست پخش');
  const effectiveVolume = isMuted ? 0 : volume;
  const volumePercent = Math.round(effectiveVolume * 100);
  const VolumeIcon = effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;

  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat;
  const repeatTitle =
    repeatMode === 'one'
      ? isEn
        ? 'Repeat: This episode (click for repeat all)'
        : 'تکرار: همین اپیزود (کلیک برای تکرار کل پادکست)'
      : repeatMode === 'all'
      ? isEn
        ? 'Repeat: Entire playlist (click to turn off)'
        : 'تکرار: کل پادکست (کلیک برای پخش یک‌باره)'
      : isEn
      ? 'Repeat: Off (click to repeat this episode)'
      : 'تکرار: خاموش — پخش یک‌باره تا انتها (کلیک برای تکرار اپیزود)';
  const shuffleTitle = isShuffled
    ? isEn
      ? 'Shuffle: On'
      : 'پخش تصادفی (شافل): روشن'
    : isEn
    ? 'Shuffle: Off'
    : 'پخش تصادفی (شافل): خاموش';
  const inactiveControlCls = isLightMode
    ? 'hover:bg-slate-100 text-slate-600'
    : 'hover:bg-white/10 text-zinc-300';
  const activeModeControlCls =
    'text-rose-500 bg-rose-500/15 hover:bg-rose-500/25';

  return (
    <>
      {/* Floating Samsung One UI 9.5 Style Mini-Player Dock */}
      {!isExpanded && !isMinimized && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className={`fixed inset-x-3 sm:inset-x-auto sm:start-1/2 sm:-translate-x-1/2 sm:rtl:translate-x-1/2 ${bottomOffsetClass} z-[180] w-auto sm:w-[min(980px,calc(100vw-2rem))] rounded-[28px] border backdrop-blur-2xl shadow-2xl transition-all duration-300 ${
            isMinimizing ? 'podcast-dock-minimizing' : isRestoringDock ? 'podcast-dock-restore' : ''
          } ${
            isLightMode
              ? 'bg-white/92 border-slate-200/90 text-slate-900 shadow-[0_20px_50px_rgba(15,23,42,0.18)]'
              : 'bg-[#161822]/90 border-white/15 text-white shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-white/5'
          }`}
        >
          {/* Floating Playlist Drawer above mini-player */}
          {showMiniQueue && (
            <div
              className={`absolute bottom-full mb-3 end-0 w-full sm:w-96 max-h-80 rounded-3xl border backdrop-blur-2xl shadow-2xl flex flex-col overflow-hidden ${
                isLightMode
                  ? 'bg-white/95 border-slate-200 text-slate-900'
                  : 'bg-[#141724]/95 border-white/15 text-white'
              }`}
            >
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0 ${
                  isLightMode ? 'border-slate-200' : 'border-white/10'
                }`}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <ListMusic className="w-4 h-4 text-rose-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{playlistTitle}</div>
                    <div className={`text-[10px] ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                      {isEn ? `${queue.length} episodes in list` : `${queue.length} اپیزود در لیست پخش`}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMiniQueue(false)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                    isLightMode ? 'hover:bg-slate-100 text-slate-600' : 'hover:bg-white/10 text-zinc-300'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto no-scrollbar p-2 space-y-1">
                {queue.map((ep, idx) => {
                  const active = ep.id === currentEpisode.id;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => playEpisode(ep, queue, false, playlistTitle)}
                      className={`w-full flex items-center gap-2.5 p-2 rounded-2xl text-start transition cursor-pointer ${
                        active
                          ? isLightMode
                            ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                            : 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-500/35'
                          : isLightMode
                          ? 'hover:bg-slate-100 text-slate-800'
                          : 'hover:bg-white/10 text-zinc-200'
                      }`}
                    >
                      <span className="text-[10px] font-mono tabular-nums w-4 text-center opacity-60 shrink-0">
                        {active && isPlaying ? '♪' : idx + 1}
                      </span>
                      <PodcastCoverArt
                        src={ep.coverUrl}
                        title={ep.title}
                        categoryName={ep.categoryName}
                        className="w-10 h-10 shrink-0"
                        roundedClass="rounded-xl"
                        iconClassName="w-4 h-4"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{ep.title}</div>
                        <div className={`text-[10px] truncate ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                          {ep.hostName || ep.categoryName || ''}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono tabular-nums opacity-70 shrink-0">
                        {formatAudioTime(ep.durationSeconds)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Subtle ambient glow strip */}
          <div className="absolute inset-0 rounded-[28px] overflow-hidden pointer-events-none">
            <div className="absolute -top-10 start-8 w-44 h-28 bg-rose-500/15 blur-2xl" />
            <div className="absolute -bottom-10 end-10 w-44 h-28 bg-violet-500/15 blur-2xl" />
          </div>

          {/* Centered circular Play/Pause puck that materializes as the dock squeezes inward */}
          {isMinimizing && (
            <div
              aria-hidden="true"
              className={`podcast-orb-ui podcast-dock-center-puck pointer-events-none absolute left-1/2 top-1/2 z-30 w-14 h-14 rounded-full overflow-hidden ring-2 shadow-xl ${
                isLightMode ? 'ring-white bg-white' : 'ring-[#161822] bg-[#161822]'
              }`}
            >
              <PodcastCoverArt
                src={currentEpisode.coverUrl}
                title={currentEpisode.title}
                categoryName={currentEpisode.categoryName}
                className="w-full h-full"
                roundedClass="rounded-full"
                hideFallbackIcon
              />
              <div className="absolute inset-0 flex items-center justify-center bg-black/42 rounded-full">
                {isBuffering ? (
                  <Loader2 className="w-5 h-5 text-white animate-spin" color="#ffffff" />
                ) : isPlaying ? (
                  <Pause className="w-5 h-5 text-white" color="#ffffff" fill="#ffffff" />
                ) : (
                  <Play className="w-5 h-5 text-white translate-x-0.5" color="#ffffff" fill="#ffffff" />
                )}
              </div>
            </div>
          )}

          <div
            className={`relative px-3.5 py-2.5 sm:px-4 sm:py-3 flex flex-col gap-1.5 ${
              isMinimizing ? 'podcast-dock-inner-fade' : ''
            }`}
          >
            <div className="flex items-center gap-3">
              {/* Cover Art — click to expand */}
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="relative w-12 h-12 rounded-2xl overflow-hidden shrink-0 shadow-md cursor-pointer group"
                title={isEn ? 'Expand player' : 'باز کردن پلیر کامل'}
              >
                <PodcastCoverArt
                  src={currentEpisode.coverUrl}
                  title={currentEpisode.title}
                  categoryName={currentEpisode.categoryName}
                  className="w-full h-full"
                  roundedClass="rounded-2xl"
                  iconClassName="w-5 h-5"
                />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition flex items-center justify-center opacity-0 group-hover:opacity-100">
                  <Maximize2 className="w-4 h-4 text-white" />
                </div>
              </button>

              {/* Title + Metadata */}
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="min-w-0 flex-1 text-start cursor-pointer"
              >
                <div className="text-xs sm:text-sm font-bold truncate leading-tight">
                  {currentEpisode.title}
                </div>
                <div className={`text-[11px] truncate mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                  <span>{currentEpisode.categoryName || (isEn ? 'Podcast' : 'پادکست')}</span>
                  {currentEpisode.hostName && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{currentEpisode.hostName}</span>
                    </>
                  )}
                </div>
              </button>

              {/* Primary Expressive Transport Controls */}
              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0" dir="ltr">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  aria-label={shuffleTitle}
                  aria-pressed={isShuffled}
                  title={shuffleTitle}
                  className={`hidden sm:inline-flex relative w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                    isShuffled ? activeModeControlCls : inactiveControlCls
                  }`}
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  {isShuffled && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-rose-500"
                    />
                  )}
                </button>

                <button
                  type="button"
                  onClick={playPrev}
                  aria-label={isEn ? 'Previous episode' : 'اپیزود قبلی'}
                  title={isEn ? 'Previous episode' : 'اپیزود قبلی'}
                  className={`inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${inactiveControlCls}`}
                >
                  <SkipBack className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(-15)}
                  title={isEn ? 'Back 15s' : '۱۵ ثانیه عقب'}
                  className={`hidden lg:inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${inactiveControlCls}`}
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? (isEn ? 'Pause' : 'توقف') : isEn ? 'Play' : 'پخش'}
                  className="w-9 h-9 sm:w-10 sm:h-10 mx-0.5 rounded-full bg-gradient-to-tr from-rose-600 to-fuchsia-600 hover:from-rose-500 hover:to-fuchsia-500 text-white shadow-lg shadow-rose-600/30 flex items-center justify-center transition active:scale-95 cursor-pointer shrink-0"
                >
                  {isBuffering ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ms-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(30)}
                  title={isEn ? 'Forward 30s' : '۳۰ ثانیه جلو'}
                  className={`hidden lg:inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${inactiveControlCls}`}
                >
                  <RotateCw className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={playNext}
                  disabled={!canPlayNext}
                  aria-label={isEn ? 'Next episode' : 'اپیزود بعدی'}
                  title={isEn ? 'Next episode' : 'اپیزود بعدی'}
                  className={`inline-flex w-8 h-8 rounded-full items-center justify-center transition shrink-0 ${
                    canPlayNext
                      ? `${inactiveControlCls} cursor-pointer`
                      : 'opacity-35 cursor-not-allowed text-zinc-400'
                  }`}
                >
                  <SkipForward className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={cycleRepeatMode}
                  aria-label={repeatTitle}
                  title={repeatTitle}
                  className={`hidden sm:inline-flex relative w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                    repeatMode !== 'off' ? activeModeControlCls : inactiveControlCls
                  }`}
                >
                  <RepeatIcon className="w-3.5 h-3.5" />
                  {repeatMode !== 'off' && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-rose-500"
                    />
                  )}
                </button>

                <span
                  aria-hidden="true"
                  className={`hidden md:block w-px h-5 mx-1 shrink-0 ${
                    isLightMode ? 'bg-slate-200' : 'bg-white/10'
                  }`}
                />

                <button
                  type="button"
                  onClick={cycleSpeed}
                  title={isEn ? 'Playback speed' : 'سرعت پخش'}
                  className={`hidden md:inline-flex items-center justify-center leading-none tabular-nums min-w-[2.5rem] h-7 px-2 rounded-full text-[10px] font-mono font-bold transition cursor-pointer shrink-0 ${
                    isLightMode
                      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                  }`}
                >
                  {speedLabel}
                </button>

                {/* Volume control: inline slider on md+, popover trigger on sm */}
                <div ref={miniVolumeRef} data-mini-volume className="relative hidden sm:flex items-center shrink-0" dir="ltr">
                  <div className="hidden md:flex items-center gap-1.5 px-1">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={isMuted || volume === 0 ? (isEn ? 'Unmute' : 'وصل صدا') : isEn ? 'Mute' : 'قطع صدا'}
                      title={
                        isMuted || volume === 0
                          ? isEn
                            ? 'Unmute'
                            : 'وصل صدا'
                          : isEn
                          ? `Volume: ${volumePercent}%`
                          : `صدا: ${volumePercent}٪`
                      }
                      className={`inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                        isMuted || volume === 0
                          ? 'text-rose-500 bg-rose-500/10 hover:bg-rose-500/20'
                          : inactiveControlCls
                      }`}
                    >
                      <VolumeIcon className="w-4 h-4" />
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={effectiveVolume}
                      onChange={(e) => setVolume(Number(e.target.value))}
                      aria-label={isEn ? 'Volume' : 'تنظیم صدا'}
                      title={`${volumePercent}%`}
                      style={{ '--vol-pct': `${volumePercent}%` } as React.CSSProperties}
                      className={`vg-volume-slider w-16 lg:w-20 ${isLightMode ? 'vg-volume-slider-light' : ''}`}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMiniQueue(false);
                      setShowMiniVolume((p) => !p);
                    }}
                    aria-label={isEn ? 'Volume' : 'تنظیم صدا'}
                    aria-expanded={showMiniVolume}
                    title={isEn ? `Volume: ${volumePercent}%` : `صدا: ${volumePercent}٪`}
                    className={`md:hidden inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                      showMiniVolume
                        ? 'bg-rose-600 text-white'
                        : isMuted || volume === 0
                        ? 'text-rose-500 bg-rose-500/10'
                        : inactiveControlCls
                    }`}
                  >
                    <VolumeIcon className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLike()}
                  aria-label={isCurrentLiked ? (isEn ? 'Remove like' : 'حذف پسند') : isEn ? 'Like episode' : 'پسندیدن اپیزود'}
                  title={isCurrentLiked ? (isEn ? 'Unlike' : 'حذف قلب') : isEn ? 'Like' : 'پسندیدن'}
                  className={`hidden sm:inline-flex relative w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 overflow-visible ${
                    isCurrentLiked
                      ? 'text-rose-500 bg-rose-500/15 hover:bg-rose-500/25'
                      : isLightMode
                      ? 'hover:bg-rose-50 text-slate-500 hover:text-rose-500'
                      : 'hover:bg-white/10 text-zinc-300 hover:text-rose-400'
                  }`}
                >
                  <HeartBurstEffect burstKey={heartBurstSeq} />
                  <Heart
                    key={`mini-h-${isCurrentLiked ? heartBurstSeq : 'off'}`}
                    className={`w-4 h-4 transition-transform ${isCurrentLiked ? 'fill-current text-rose-500' : ''} ${
                      isCurrentLiked && heartBurstSeq > 0 ? 'podcast-heart-pop' : ''
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMiniVolume(false);
                    setShowMiniQueue((p) => !p);
                  }}
                  title={isEn ? 'Playlist' : 'لیست پخش'}
                  className={`hidden sm:inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                    showMiniQueue ? 'bg-rose-600 text-white' : inactiveControlCls
                  }`}
                >
                  <ListMusic className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  aria-label={isEn ? 'Report episode' : 'گزارش مشکل یا تخلف اپیزود'}
                  title={isEn ? 'Report episode' : 'گزارش مشکل یا تخلف'}
                  className={`hidden sm:inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                    isLightMode
                      ? 'hover:bg-rose-50 text-slate-500 hover:text-rose-600'
                      : 'hover:bg-white/10 text-zinc-400 hover:text-rose-400'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMiniQueue(false);
                    setExpanded(true);
                  }}
                  title={isEn ? 'Full player' : 'پلیر کامل'}
                  className={`hidden sm:inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${inactiveControlCls}`}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleMinimize}
                  aria-label={isEn ? 'Minimize to floating corner' : 'کوچک‌کردن به گوشه صفحه'}
                  title={isEn ? 'Minimize to floating corner' : 'کوچک‌کردن به گوشه پایین چپ'}
                  className={`hidden sm:inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${inactiveControlCls}`}
                >
                  <Minus className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={closePlayer}
                  title={isEn ? 'Close player' : 'بستن پلیر'}
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                    isLightMode ? 'hover:bg-rose-50 text-slate-500 hover:text-rose-600' : 'hover:bg-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Shared Floating Volume Popover for mobile & compact tablet (< md) */}
            {showMiniVolume && (
              <div
                data-mini-volume
                dir="ltr"
                className={`md:hidden absolute bottom-full mb-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border backdrop-blur-2xl shadow-2xl ${
                  isLightMode
                    ? 'bg-white/95 border-slate-200 text-slate-900'
                    : 'bg-[#141724]/95 border-white/15 text-white'
                }`}
              >
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted || volume === 0 ? (isEn ? 'Unmute' : 'وصل صدا') : isEn ? 'Mute' : 'قطع صدا'}
                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                    isMuted || volume === 0
                      ? 'text-rose-500 bg-rose-500/15'
                      : isLightMode
                      ? 'hover:bg-slate-100 text-slate-700'
                      : 'hover:bg-white/10 text-zinc-200'
                  }`}
                >
                  <VolumeIcon className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={effectiveVolume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  aria-label={isEn ? 'Volume' : 'تنظیم صدا'}
                  style={{ '--vol-pct': `${volumePercent}%` } as React.CSSProperties}
                  className={`vg-volume-slider w-28 ${isLightMode ? 'vg-volume-slider-light' : ''}`}
                />
                <span className={`text-[10px] font-mono tabular-nums w-8 text-end shrink-0 ${isLightMode ? 'text-slate-600' : 'text-zinc-300'}`}>
                  {volumePercent}%
                </span>
              </div>
            )}

            {/* Samsung One UI 9.5 Animated Wavy Mini Scrubber */}
            <div className="flex items-center gap-2.5 px-1" dir="ltr">
              <span className={`text-[10px] font-mono tabular-nums w-9 text-end shrink-0 ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                {formatAudioTime(currentTime)}
              </span>
              <div className="flex-1 min-w-0">
                <OneUiWavyScrubber
                  currentTime={currentTime}
                  duration={effectiveDur}
                  isPlaying={isPlaying}
                  onSeek={seekTo}
                  isLightMode={isLightMode}
                  variant="mini"
                />
              </div>
              <span className={`text-[10px] font-mono tabular-nums w-9 shrink-0 ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                {formatAudioTime(effectiveDur)}
              </span>
            </div>

            {/* Compact Mobile Secondary Actions Row (shuffle, repeat, volume, like, playlist, expand) */}
            <div className="flex sm:hidden items-center justify-between px-1 pt-0.5" dir="ltr">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label={shuffleTitle}
                aria-pressed={isShuffled}
                title={shuffleTitle}
                className={`relative inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                  isShuffled ? activeModeControlCls : inactiveControlCls
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
                {isShuffled && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-rose-500"
                  />
                )}
              </button>

              <button
                type="button"
                onClick={cycleRepeatMode}
                aria-label={repeatTitle}
                title={repeatTitle}
                className={`relative inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                  repeatMode !== 'off' ? activeModeControlCls : inactiveControlCls
                }`}
              >
                <RepeatIcon className="w-3.5 h-3.5" />
                {repeatMode !== 'off' && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-rose-500"
                  />
                )}
              </button>

              <button
                type="button"
                data-mini-volume
                onClick={() => {
                  setShowMiniQueue(false);
                  setShowMiniVolume((p) => !p);
                }}
                aria-label={isEn ? 'Volume' : 'تنظیم صدا'}
                aria-expanded={showMiniVolume}
                title={isEn ? `Volume: ${volumePercent}%` : `صدا: ${volumePercent}٪`}
                className={`inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                  showMiniVolume
                    ? 'bg-rose-600 text-white'
                    : isMuted || volume === 0
                    ? 'text-rose-500 bg-rose-500/10'
                    : inactiveControlCls
                }`}
              >
                <VolumeIcon className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => void handleLike()}
                aria-label={isCurrentLiked ? (isEn ? 'Remove like' : 'حذف پسند') : isEn ? 'Like episode' : 'پسندیدن اپیزود'}
                title={isCurrentLiked ? (isEn ? 'Unlike' : 'حذف قلب') : isEn ? 'Like' : 'پسندیدن'}
                className={`relative inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 overflow-visible ${
                  isCurrentLiked
                    ? 'text-rose-500 bg-rose-500/15 hover:bg-rose-500/25'
                    : isLightMode
                    ? 'hover:bg-rose-50 text-slate-500 hover:text-rose-500'
                    : 'hover:bg-white/10 text-zinc-300 hover:text-rose-400'
                }`}
              >
                <HeartBurstEffect burstKey={heartBurstSeq} />
                <Heart
                  key={`mini-mob-h-${isCurrentLiked ? heartBurstSeq : 'off'}`}
                  className={`w-4 h-4 transition-transform ${isCurrentLiked ? 'fill-current text-rose-500' : ''} ${
                    isCurrentLiked && heartBurstSeq > 0 ? 'podcast-heart-pop' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMiniVolume(false);
                  setShowMiniQueue((p) => !p);
                }}
                title={isEn ? 'Playlist' : 'لیست پخش'}
                className={`inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${
                  showMiniQueue ? 'bg-rose-600 text-white' : inactiveControlCls
                }`}
              >
                <ListMusic className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMiniQueue(false);
                  setExpanded(true);
                }}
                title={isEn ? 'Full player' : 'پلیر کامل'}
                className={`inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${inactiveControlCls}`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleMinimize}
                aria-label={isEn ? 'Minimize to floating corner' : 'کوچک‌کردن به گوشه صفحه'}
                title={isEn ? 'Minimize to floating corner' : 'کوچک‌کردن به گوشه پایین چپ'}
                className={`inline-flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer shrink-0 ${inactiveControlCls}`}
              >
                <Minus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Expressive Now-Playing Sheet (One UI 9.5 Inspired) */}
      {isExpanded && !isMinimized && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className={`fixed inset-0 z-[260] flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-xl overscroll-contain transition-opacity duration-300 ${
            isMinimizing ? 'opacity-0 pointer-events-none' : 'animate-fadeIn'
          }`}
          onClick={() => setExpanded(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full max-w-2xl max-h-[92dvh] overflow-y-auto overscroll-contain no-scrollbar rounded-[36px] border shadow-2xl ${
              isMinimizing ? 'podcast-sheet-minimizing' : ''
            } ${
              isLightMode
                ? 'bg-white/95 border-slate-200 text-slate-900'
                : 'bg-[#11131c]/95 border-white/15 text-white'
            }`}
          >
            {/* Ambient Blurred Cover Backdrop Glow */}
            <div className="absolute inset-0 overflow-hidden rounded-[36px] pointer-events-none">
              {currentEpisode.coverUrl ? (
                <img
                  src={currentEpisode.coverUrl}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover opacity-25 blur-3xl scale-125"
                />
              ) : (
                <>
                  <div className="absolute -top-24 start-1/4 w-72 h-72 rounded-full bg-rose-500/25 blur-3xl" />
                  <div className="absolute -bottom-24 end-1/4 w-72 h-72 rounded-full bg-violet-500/25 blur-3xl" />
                </>
              )}
              <div
                className={`absolute inset-0 ${
                  isLightMode
                    ? 'bg-gradient-to-b from-white/75 via-white/88 to-white/98'
                    : 'bg-gradient-to-b from-[#11131c]/65 via-[#11131c]/82 to-[#11131c]/96'
                }`}
              />
            </div>

            <div className="relative p-5 sm:p-8 flex flex-col gap-6">
              {/* Top Bar */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
                      isLightMode ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                    title={isEn ? 'Collapse to bottom bar' : 'نمایش در نوار پایین'}
                    aria-label={isEn ? 'Collapse to bottom bar' : 'نمایش در نوار پایین'}
                  >
                    <Minimize2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleMinimize}
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
                      isLightMode ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                    title={isEn ? 'Minimize to floating corner' : 'کوچک‌کردن به گوشه پایین چپ'}
                    aria-label={isEn ? 'Minimize to floating corner' : 'کوچک‌کردن به گوشه پایین چپ'}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-center min-w-0">
                  <div className={`text-[11px] font-semibold tracking-wide ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                    {isEn ? 'NOW PLAYING' : 'در حال پخش'}
                  </div>
                  <div className="text-xs font-medium truncate">
                    {currentEpisode.categoryName || (isEn ? 'Corporate Podcast' : 'پادکست سازمانی')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closePlayer}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
                    isLightMode ? 'bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600' : 'bg-white/10 hover:bg-white/20 text-zinc-300 hover:text-white'
                  }`}
                  title={isEn ? 'Close' : 'بستن'}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Cover Art & Title */}
              <div className="flex flex-col items-center text-center gap-5">
                <div
                  className={`w-52 h-52 sm:w-64 sm:h-64 rounded-[32px] overflow-hidden shadow-2xl transition-transform duration-500 ${
                    isPlaying ? 'scale-100' : 'scale-[0.95]'
                  }`}
                >
                  <PodcastCoverArt
                    src={currentEpisode.coverUrl}
                    title={currentEpisode.title}
                    categoryName={currentEpisode.categoryName}
                    className="w-full h-full"
                    roundedClass="rounded-[32px]"
                    iconClassName="w-20 h-20"
                  />
                </div>

                <div className="max-w-lg space-y-1.5">
                  <h2 className="text-xl sm:text-2xl font-extrabold leading-snug">
                    {currentEpisode.title}
                  </h2>
                  <div className={`text-xs sm:text-sm flex flex-wrap items-center justify-center gap-1.5 ${isLightMode ? 'text-slate-600' : 'text-zinc-400'}`}>
                    {currentEpisode.hostName && <span>{currentEpisode.hostName}</span>}
                    {currentEpisode.hostName && currentEpisode.episodeNumber && <span aria-hidden="true">·</span>}
                    {currentEpisode.episodeNumber && (
                      <span>
                        {isEn
                          ? `Ep ${currentEpisode.episodeNumber}`
                          : `قسمت ${currentEpisode.episodeNumber}`}
                      </span>
                    )}
                    {(currentEpisode.hostName || currentEpisode.episodeNumber) && <span aria-hidden="true">·</span>}
                    <span>{formatAudioTime(effectiveDur)}</span>
                  </div>
                  {currentEpisode.description && (
                    <p className={`text-xs leading-relaxed line-clamp-2 pt-1 ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                      {currentEpisode.description}
                    </p>
                  )}
                </div>
              </div>

              {/* Full Samsung One UI 9.5 Animated Wavy Scrubber */}
              <div className="space-y-1.5" dir="ltr">
                <OneUiWavyScrubber
                  currentTime={currentTime}
                  duration={effectiveDur}
                  isPlaying={isPlaying}
                  onSeek={seekTo}
                  isLightMode={isLightMode}
                  variant="full"
                />
                <div className={`flex items-center justify-between text-xs font-mono tabular-nums px-1 ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                  <span>{formatAudioTime(currentTime)}</span>
                  <span>-{formatAudioTime(Math.max(0, effectiveDur - currentTime))}</span>
                </div>
              </div>

              {/* Primary Expressive Transport Controls */}
              <div className="flex items-center justify-center gap-1.5 sm:gap-3.5" dir="ltr">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  aria-label={shuffleTitle}
                  aria-pressed={isShuffled}
                  title={shuffleTitle}
                  className={`relative w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                    isShuffled ? activeModeControlCls : inactiveControlCls
                  }`}
                >
                  <Shuffle className="w-4 h-4" />
                  {isShuffled && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-rose-500"
                    />
                  )}
                </button>

                <button
                  type="button"
                  onClick={playPrev}
                  aria-label={isEn ? 'Previous episode' : 'قسمت قبلی'}
                  title={isEn ? 'Previous episode' : 'قسمت قبلی'}
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                    isLightMode ? 'hover:bg-slate-100 text-slate-700' : 'hover:bg-white/10 text-zinc-200'
                  }`}
                >
                  <SkipBack className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(-15)}
                  title={isEn ? 'Back 15s' : '۱۵ ثانیه عقب'}
                  className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                    isLightMode ? 'bg-slate-100 hover:bg-slate-200 text-slate-800' : 'bg-white/10 hover:bg-white/18 text-white'
                  }`}
                >
                  <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? (isEn ? 'Pause' : 'توقف') : isEn ? 'Play' : 'پخش'}
                  className="w-16 h-16 sm:w-[72px] sm:h-[72px] mx-0.5 rounded-full bg-gradient-to-tr from-rose-600 via-fuchsia-600 to-violet-600 hover:brightness-110 text-white shadow-2xl shadow-rose-600/35 flex items-center justify-center transition active:scale-95 cursor-pointer shrink-0"
                >
                  {isBuffering ? (
                    <Loader2 className="w-6 h-6 sm:w-7 sm:h-7 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-current" />
                  ) : (
                    <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-current ms-1" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(30)}
                  title={isEn ? 'Forward 30s' : '۳۰ ثانیه جلو'}
                  className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                    isLightMode ? 'bg-slate-100 hover:bg-slate-200 text-slate-800' : 'bg-white/10 hover:bg-white/18 text-white'
                  }`}
                >
                  <RotateCw className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <button
                  type="button"
                  onClick={playNext}
                  disabled={!canPlayNext}
                  aria-label={isEn ? 'Next episode' : 'قسمت بعدی'}
                  title={isEn ? 'Next episode' : 'قسمت بعدی'}
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center transition shrink-0 ${
                    canPlayNext
                      ? `${isLightMode ? 'hover:bg-slate-100 text-slate-700' : 'hover:bg-white/10 text-zinc-200'} cursor-pointer`
                      : 'opacity-35 cursor-not-allowed text-zinc-400'
                  }`}
                >
                  <SkipForward className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={cycleRepeatMode}
                  aria-label={repeatTitle}
                  title={repeatTitle}
                  className={`relative w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                    repeatMode !== 'off' ? activeModeControlCls : inactiveControlCls
                  }`}
                >
                  <RepeatIcon className="w-4 h-4" />
                  {repeatMode !== 'off' && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-rose-500"
                    />
                  )}
                </button>
              </div>

              {/* Speed, Volume & Quick Actions Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
                <div className="flex items-center gap-2" dir="ltr">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted || volume === 0 ? (isEn ? 'Unmute' : 'وصل صدا') : isEn ? 'Mute' : 'قطع صدا'}
                    title={isEn ? `Volume: ${volumePercent}%` : `صدا: ${volumePercent}٪`}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${
                      isMuted || volume === 0
                        ? 'text-rose-500 bg-rose-500/10 hover:bg-rose-500/20'
                        : isLightMode
                        ? 'hover:bg-slate-100 text-slate-600'
                        : 'hover:bg-white/10 text-zinc-300'
                    }`}
                  >
                    <VolumeIcon className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={effectiveVolume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    style={{ '--vol-pct': `${volumePercent}%` } as React.CSSProperties}
                    className={`vg-volume-slider w-20 sm:w-24 ${isLightMode ? 'vg-volume-slider-light' : ''}`}
                    aria-label={isEn ? 'Volume' : 'تنظیم صدا'}
                    title={`${volumePercent}%`}
                  />
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={cycleSpeed}
                    className={`inline-flex items-center justify-center leading-none tabular-nums min-w-[3rem] h-9 px-3 rounded-full text-xs font-mono font-bold transition cursor-pointer ${
                      isLightMode ? 'bg-slate-100 hover:bg-slate-200 text-slate-800' : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    {speedLabel}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleLike()}
                    title={isCurrentLiked ? (isEn ? 'Unlike' : 'حذف قلب') : isEn ? 'Like' : 'پسندیدن'}
                    className={`relative h-9 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer overflow-visible ${
                      isCurrentLiked
                        ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/30 hover:bg-rose-500'
                        : isLightMode
                        ? 'bg-slate-100 hover:bg-rose-50 text-slate-800 hover:text-rose-600'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    <HeartBurstEffect burstKey={heartBurstSeq} />
                    <Heart
                      key={`full-h-${isCurrentLiked ? heartBurstSeq : 'off'}`}
                      className={`w-3.5 h-3.5 transition-transform ${isCurrentLiked ? 'fill-current' : ''} ${
                        isCurrentLiked && heartBurstSeq > 0 ? 'podcast-heart-pop' : ''
                      }`}
                    />
                    <span className="tabular-nums">{currentEpisode.likesCount}</span>
                  </button>

                  {currentEpisode.allowShare && (
                    <button
                      type="button"
                      onClick={() => void handleShare()}
                      className={`h-9 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
                        isLightMode ? 'bg-slate-100 hover:bg-slate-200 text-slate-800' : 'bg-white/10 hover:bg-white/20 text-white'
                      }`}
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Share2 className="w-3.5 h-3.5" />}
                      <span>{copied ? (isEn ? 'Copied' : 'کپی شد') : isEn ? 'Share' : 'اشتراک'}</span>
                    </button>
                  )}

                  {currentEpisode.allowDownload && (
                    <a
                      href={currentEpisode.downloadUrl}
                      className={`h-9 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition ${
                        isLightMode ? 'bg-slate-100 hover:bg-slate-200 text-slate-800' : 'bg-white/10 hover:bg-white/20 text-white'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowQueue((p) => !p)}
                    className={`h-9 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
                      showQueue
                        ? 'bg-rose-600 text-white'
                        : isLightMode
                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    <ListMusic className="w-3.5 h-3.5" />
                    <span>{isEn ? 'List' : 'لیست'}</span>
                    <span className="tabular-nums opacity-80">({queue.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setReportOpen(true)}
                    aria-label={isEn ? 'Report episode' : 'گزارش مشکل یا تخلف اپیزود'}
                    title={isEn ? 'Report episode' : 'گزارش مشکل یا تخلف'}
                    className={`h-9 w-9 rounded-full inline-flex items-center justify-center transition cursor-pointer ${
                      isLightMode
                        ? 'bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600'
                        : 'bg-white/10 hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Channel / Sub-category Playlist Drawer */}
              {showQueue && queue.length > 0 && (
                <div className={`rounded-2xl border overflow-hidden ${
                  isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-black/35 border-white/10'
                }`}>
                  <div className={`px-3.5 py-2.5 border-b flex items-center justify-between text-xs ${
                    isLightMode ? 'border-slate-200 text-slate-700' : 'border-white/10 text-zinc-200'
                  }`}>
                    <span className="font-bold truncate inline-flex items-center gap-1.5">
                      <ListMusic className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span>{playlistTitle}</span>
                    </span>
                    <span className={`text-[10px] font-mono shrink-0 ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                      {isEn ? `${queue.length} episodes` : `${queue.length} اپیزود`}
                    </span>
                  </div>
                  <div className="p-2 max-h-60 overflow-y-auto no-scrollbar space-y-1">
                    {queue.map((ep, idx) => {
                      const active = ep.id === currentEpisode.id;
                      return (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => playEpisode(ep, queue, true, playlistTitle)}
                          className={`w-full flex items-center gap-3 p-2 rounded-xl text-start transition cursor-pointer ${
                            active
                              ? isLightMode
                                ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                                : 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-500/35'
                              : isLightMode
                              ? 'hover:bg-white text-slate-800'
                              : 'hover:bg-white/5 text-zinc-200'
                          }`}
                        >
                          <span className="text-[10px] font-mono tabular-nums w-4 text-center opacity-60 shrink-0">
                            {active && isPlaying ? '♪' : idx + 1}
                          </span>
                          <PodcastCoverArt
                            src={ep.coverUrl}
                            title={ep.title}
                            categoryName={ep.categoryName}
                            className="w-10 h-10 shrink-0"
                            roundedClass="rounded-lg"
                            iconClassName="w-4 h-4"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold truncate">{ep.title}</div>
                            <div className={`text-[10px] truncate ${isLightMode ? 'text-slate-500' : 'text-zinc-400'}`}>
                              {ep.hostName || ep.categoryName || ''}
                            </div>
                          </div>
                          <span className="text-[10px] font-mono tabular-nums opacity-70 shrink-0">
                            {formatAudioTime(ep.durationSeconds)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Minimized Floating Circular Orb (Bottom-Left) */}
      {isMinimized && (
        <CircularWaveOrb
          coverUrl={currentEpisode.coverUrl}
          title={currentEpisode.title}
          categoryName={currentEpisode.categoryName}
          currentTime={currentTime}
          duration={effectiveDur}
          isPlaying={isPlaying}
          isBuffering={isBuffering}
          isLightMode={isLightMode}
          isEn={isEn}
          isExiting={isOrbExiting}
          bottomOffsetClass={bottomOffsetClass}
          onTogglePlay={togglePlay}
          onRestore={handleRestoreFromOrb}
        />
      )}

      <ReportPodcastModal
        open={reportOpen}
        episodeId={currentEpisode.id}
        episodeTitle={currentEpisode.title}
        isEn={isEn}
        isRtl={isRtl}
        isLightMode={isLightMode}
        onClose={() => setReportOpen(false)}
      />
    </>
  );
};
