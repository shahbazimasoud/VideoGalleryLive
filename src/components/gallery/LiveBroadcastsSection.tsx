import React, { useEffect, useState } from 'react';
import {
  Radio,
  Users,
  Heart,
  Clock,
  Smartphone,
  Laptop,
  Play,
  Headphones,
  Download,
  Lock,
  Bell,
  BellRing,
  CalendarClock,
  Loader2,
} from 'lucide-react';
import { formatLiveDuration, LiveStreamDto } from '../../services/liveApi';
import {
  formatLiveCountdown,
  formatScheduledDateTime,
  getStoredLiveReminderIds,
  toggleLiveReminderWithWebPush,
} from '../../utils/liveReminders';
import { CircularPodcastVisualizer } from '../podcasts/PodcastAudioVisuals';

interface LiveBroadcastsSectionProps {
  mode: 'shelf' | 'full';
  streams: LiveStreamDto[];
  isEn: boolean;
  isLightMode: boolean;
  canGoLive?: boolean;
  canGoLivePodcast?: boolean;
  channelTitle?: string;
  shelfKind?: 'all' | 'video' | 'podcast';
  onSelectStream: (stream: LiveStreamDto) => void;
  onOpenGoLive?: () => void;
  onOpenGoLivePodcast?: () => void;
  onViewAllLive?: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const LiveBroadcastsSection: React.FC<LiveBroadcastsSectionProps> = ({
  mode,
  streams,
  isEn,
  isLightMode,
  canGoLive = false,
  canGoLivePodcast = false,
  channelTitle,
  shelfKind = 'all',
  onSelectStream,
  onOpenGoLive,
  onOpenGoLivePodcast,
  onViewAllLive,
  onNotify,
}) => {
  const [remindedIds, setRemindedIds] = useState<string[]>(() =>
    typeof window !== 'undefined' ? getStoredLiveReminderIds() : []
  );
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [reminderCounts, setReminderCounts] = useState<Record<string, number>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const hasAnyScheduled = streams.some((s) => s.status === 'scheduled');
  useEffect(() => {
    if (!hasAnyScheduled) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasAnyScheduled]);

  const handleToggleReminder = async (
    e: React.MouseEvent,
    stream: LiveStreamDto
  ) => {
    e.stopPropagation();
    if (remindingId) return;
    const isReminded = remindedIds.includes(stream.id);
    setRemindingId(stream.id);
    try {
      const res = await toggleLiveReminderWithWebPush(stream.id, isReminded, isEn);
      setRemindedIds(getStoredLiveReminderIds());
      if (typeof res.remindersCount === 'number') {
        setReminderCounts((prev) => ({ ...prev, [stream.id]: res.remindersCount! }));
      }
      onNotify?.(res.mode === 'webpush' ? (res.reminded ? 'success' : 'info') : 'info', res.message);
    } catch (err: any) {
      onNotify?.(
        'error',
        err?.message ||
          (isEn ? 'Could not update reminder.' : 'خطا در ثبت یادآور پخش زنده.')
      );
    } finally {
      setRemindingId(null);
    }
  };

  const getReminderCount = (stream: LiveStreamDto) =>
    reminderCounts[stream.id] !== undefined
      ? reminderCounts[stream.id]
      : stream.remindersCount || 0;

  const scopedStreams =
    shelfKind === 'podcast'
      ? streams.filter((s) => s.streamKind === 'podcast')
      : shelfKind === 'video'
      ? streams.filter((s) => s.streamKind !== 'podcast')
      : streams;

  const videoStreams = streams.filter((s) => s.streamKind !== 'podcast');
  const podcastStreams = streams.filter((s) => s.streamKind === 'podcast');

  const activeVideoStreams = videoStreams.filter((s) => s.status === 'live');
  const scheduledVideoStreams = videoStreams
    .filter((s) => s.status === 'scheduled')
    .sort(
      (a, b) =>
        (Date.parse(a.scheduledFor || '') || Infinity) -
        (Date.parse(b.scheduledFor || '') || Infinity)
    );
  const endedVideoStreams = videoStreams.filter((s) => s.status === 'ended');

  const activePodcastStreams = podcastStreams.filter((s) => s.status === 'live');
  const scheduledPodcastStreams = podcastStreams
    .filter((s) => s.status === 'scheduled')
    .sort(
      (a, b) =>
        (Date.parse(a.scheduledFor || '') || Infinity) -
        (Date.parse(b.scheduledFor || '') || Infinity)
    );
  const endedPodcastStreams = podcastStreams.filter((s) => s.status === 'ended');

  const activeShelfStreams = scopedStreams.filter((s) => s.status === 'live');
  const scheduledShelfStreams = scopedStreams
    .filter((s) => s.status === 'scheduled')
    .sort(
      (a, b) =>
        (Date.parse(a.scheduledFor || '') || Infinity) -
        (Date.parse(b.scheduledFor || '') || Infinity)
    );
  const upcomingAndLiveShelf = [...activeShelfStreams, ...scheduledShelfStreams];
  const totalActiveCount = activeVideoStreams.length + activePodcastStreams.length;
  const totalScheduledCount = scheduledVideoStreams.length + scheduledPodcastStreams.length;

  if (mode === 'shelf' && upcomingAndLiveShelf.length === 0) {
    return null;
  }

  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';
  const subtleDivider = isLightMode ? 'border-slate-200' : 'border-white/10';

  const renderVideoCard = (stream: LiveStreamDto) => {
    const isLive = stream.status === 'live';
    const cardSurface = isLightMode
      ? 'bg-white border-slate-200 hover:border-rose-400/80 shadow-sm hover:shadow-md'
      : 'bg-[#12151e] border-white/10 hover:border-rose-500/50 shadow-sm';

    return (
      <button
        key={stream.id}
        type="button"
        onClick={() => onSelectStream(stream)}
        className={`group text-start rounded-2xl border overflow-hidden transition-all duration-200 cursor-pointer flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${cardSurface}`}
      >
        <div className="live-player-ui relative aspect-video w-full bg-zinc-950 overflow-hidden">
          {stream.previewImageDataUrl ? (
            <img
              src={stream.previewImageDataUrl}
              alt={stream.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-rose-950 via-zinc-950 to-slate-950 flex flex-col items-center justify-center gap-2">
              <Radio className={`w-9 h-9 ${isLive ? 'text-rose-400 animate-pulse' : 'text-zinc-500'}`} />
              <span className="text-[11px] font-medium text-white/75 line-clamp-1 px-4">
                {stream.categoryName}
              </span>
            </div>
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/25 pointer-events-none" />

          <div className="absolute top-2.5 start-2.5 flex items-center gap-2 text-[11px] font-bold text-white">
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-600 shadow">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                <span>{isEn ? 'Live' : 'پخش زنده'}</span>
              </span>
            ) : stream.hasRecording ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-black/70 text-emerald-300 backdrop-blur-sm">
                <Play className="w-2.5 h-2.5 fill-current" />
                <span>{isEn ? 'Video Replay' : 'بازپخش ویدیو'}</span>
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-black/65 text-zinc-200 font-medium">
                {isEn ? 'Ended' : 'پایان‌یافته'}
              </span>
            )}
          </div>

          <div className="absolute top-2.5 end-2.5 text-white/85 flex items-center gap-1.5">
            {stream.visibility === 'internal' && <Lock className="w-3.5 h-3.5 text-amber-300" />}
            {stream.deviceType === 'mobile' ? (
              <Smartphone className="w-3.5 h-3.5" />
            ) : (
              <Laptop className="w-3.5 h-3.5" />
            )}
          </div>

          <div className="absolute bottom-2.5 start-3 end-3 flex items-center justify-between text-white text-[11px] font-medium tabular-nums">
            <span className="inline-flex items-center gap-1">
              {isLive ? (
                <>
                  <Users className="w-3.5 h-3.5 text-rose-400" />
                  <span>{stream.viewerCount}</span>
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5 text-white/80" />
                  <span>{formatLiveDuration(stream.durationSeconds)}</span>
                </>
              )}
            </span>
            <span className="inline-flex items-center gap-1">
              <Heart className="w-3.5 h-3.5 text-rose-400" />
              <span>{stream.likesCount}</span>
            </span>
          </div>

          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
            <span className="w-12 h-12 rounded-full bg-rose-600/90 text-white flex items-center justify-center shadow-lg">
              <Play className="w-5 h-5 fill-current ms-0.5" />
            </span>
          </div>
        </div>

        <div className="p-3.5 space-y-1.5 flex-1 flex flex-col">
          <h3 className="text-sm font-bold line-clamp-2 group-hover:text-rose-500 transition-colors">
            {stream.title}
          </h3>
          <div className={`text-xs flex items-center gap-1.5 mt-auto pt-0.5 truncate ${mutedText}`}>
            <span className="truncate">{stream.hostFullName}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate font-medium text-rose-500/90">{stream.categoryName}</span>
          </div>
          {!isLive && (
            <div className={`text-[11px] tabular-nums ${mutedText}`}>
              {isEn ? `Peak ${stream.peakViewers} viewers` : `اوج ${stream.peakViewers} بیننده`}
            </div>
          )}
        </div>
      </button>
    );
  };

  /**
   * Audio-Native Circular Orb Card for Live & Recorded Podcast Broadcasts
   * Distinct silhouette from 16:9 video cards with animated radial equalizer + circular slider ring.
   */
  const renderPodcastCard = (stream: LiveStreamDto) => {
    const isLive = stream.status === 'live';
    const hasAudioReplay = !isLive && Boolean(stream.hasRecording);

    const cardSurface = isLightMode
      ? 'bg-white border-slate-200 hover:border-violet-400 shadow-sm hover:shadow-lg'
      : 'bg-[#121022] border-white/10 hover:border-violet-400/50 shadow-sm hover:shadow-[0_14px_40px_rgba(76,29,149,0.22)]';

    return (
      <button
        key={stream.id}
        type="button"
        onClick={() => onSelectStream(stream)}
        className={`group text-start rounded-3xl border overflow-hidden transition-all duration-200 cursor-pointer flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${cardSurface}`}
      >
        {/* Acoustic Circular Dial Stage */}
        <div className="podcast-stage-ui relative w-full py-6 px-4 flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#1f1340] via-[#151029] to-[#0b0d18]">
          {stream.previewImageDataUrl && (
            <img
              src={stream.previewImageDataUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110 pointer-events-none"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 inset-x-0 mx-auto w-44 h-44 rounded-full bg-violet-500/20 blur-3xl"
          />

          {/* Top quiet indicator line */}
          <div className="absolute top-3 start-3.5 end-3.5 flex items-center justify-between text-[11px] font-semibold text-white/90">
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 text-fuchsia-200">
                <span className="w-2 h-2 rounded-full bg-violet-400 animate-pulse" />
                <span>{isEn ? 'Live Audio' : 'پخش زنده صوتی'}</span>
              </span>
            ) : hasAudioReplay ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <Headphones className="w-3.5 h-3.5" />
                <span>{isEn ? 'Audio Replay' : 'بازپخش صوتی'}</span>
              </span>
            ) : (
              <span className="text-white/60 font-medium">{isEn ? 'Ended' : 'پایان‌یافته'}</span>
            )}

            <span className="inline-flex items-center gap-1.5 text-white/75 tabular-nums">
              {stream.visibility === 'internal' && <Lock className="w-3 h-3 text-amber-300" />}
              {isLive ? (
                <>
                  <Users className="w-3.5 h-3.5 text-violet-300" />
                  <span>{stream.viewerCount}</span>
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5 text-white/65" />
                  <span>{formatLiveDuration(stream.durationSeconds)}</span>
                </>
              )}
            </span>
          </div>

          {/* Animated Circular Equalizer & Orbital Slider */}
          <div className="relative z-10 mt-3 mb-1 transition-transform duration-300 group-hover:scale-[1.04]">
            <CircularPodcastVisualizer
              title={stream.title}
              coverUrl={stream.previewImageDataUrl}
              mode={isLive ? 'live' : 'card'}
              isActive={isLive}
              progress={hasAudioReplay ? 1 : 0}
              sizePx={164}
              centerAction={
                <span
                  className={`w-11 h-11 rounded-full flex items-center justify-center text-white shadow-lg transition-all duration-200 ${
                    isLive
                      ? 'bg-violet-600/85 opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100'
                      : 'bg-violet-600/85 opacity-85 group-hover:opacity-100 group-hover:scale-105'
                  }`}
                >
                  {isLive ? (
                    <Headphones className="w-5 h-5" />
                  ) : (
                    <Play className="w-5 h-5 fill-current ms-0.5" />
                  )}
                </span>
              }
            />
          </div>
        </div>

        {/* Clean Unboxed Audio Metadata Footer */}
        <div className="p-4 space-y-2 flex-1 flex flex-col">
          <h3 className="text-sm font-bold leading-snug line-clamp-2 group-hover:text-violet-500 transition-colors">
            {stream.title}
          </h3>

          <div className={`text-xs flex items-center gap-1.5 flex-wrap ${mutedText}`}>
            <span className="truncate max-w-[140px]">{stream.hostFullName}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate font-medium text-violet-500/90">{stream.categoryName}</span>
          </div>

          <div
            className={`mt-auto pt-2.5 border-t flex items-center justify-between gap-2 text-[11px] tabular-nums ${subtleDivider} ${mutedText}`}
          >
            {hasAudioReplay ? (
              <span className="inline-flex items-center gap-1 font-medium text-violet-500/90">
                <Download className="w-3 h-3" />
                <span>MP3 · M4A · WAV</span>
              </span>
            ) : isLive ? (
              <span className="inline-flex items-center gap-1">
                <span>
                  {isEn ? `${stream.viewerCount} listening` : `${stream.viewerCount} شنونده آنلاین`}
                </span>
              </span>
            ) : (
              <span>
                {isEn ? `Peak ${stream.peakViewers} listeners` : `اوج ${stream.peakViewers} شنونده`}
              </span>
            )}

            <span className="inline-flex items-center gap-1 shrink-0">
              <Heart className="w-3 h-3 text-rose-400" />
              <span>{stream.likesCount}</span>
            </span>
          </div>
        </div>
      </button>
    );
  };

  const renderScheduledCard = (stream: LiveStreamDto) => {
    const isPod = stream.streamKind === 'podcast';
    const isReminded = remindedIds.includes(stream.id);
    const isBusy = remindingId === stream.id;
    const count = getReminderCount(stream);
    const countdown = formatLiveCountdown(stream.scheduledFor, nowMs, isEn);

    const cardSurface = isLightMode
      ? isPod
        ? 'bg-white border-violet-200 hover:border-violet-400 shadow-sm hover:shadow-md'
        : 'bg-white border-amber-200 hover:border-amber-400 shadow-sm hover:shadow-md'
      : isPod
      ? 'bg-[#121022] border-violet-500/30 hover:border-violet-400/60 shadow-sm'
      : 'bg-[#14131c] border-amber-500/25 hover:border-amber-400/60 shadow-sm';

    return (
      <div
        key={stream.id}
        role="button"
        tabIndex={0}
        onClick={() => onSelectStream(stream)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectStream(stream);
          }
        }}
        className={`group text-start rounded-2xl border overflow-hidden transition-all duration-200 cursor-pointer flex flex-col focus-visible:outline-none focus-visible:ring-2 ${
          isPod ? 'focus-visible:ring-violet-500 rounded-3xl' : 'focus-visible:ring-amber-500'
        } ${cardSurface}`}
      >
        <div
          className={`relative w-full overflow-hidden flex flex-col items-center justify-center ${
            isPod
              ? 'podcast-stage-ui py-6 px-4 bg-gradient-to-br from-[#231545] via-[#17112b] to-[#0b0d18]'
              : 'live-player-ui aspect-video bg-gradient-to-br from-amber-950/90 via-zinc-950 to-slate-950'
          }`}
        >
          {stream.previewImageDataUrl && (
            <img
              src={stream.previewImageDataUrl}
              alt={stream.title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-35 group-hover:scale-[1.03] transition-transform duration-300"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/30 pointer-events-none" />

          <div className="absolute top-2.5 start-2.5 end-2.5 flex items-center justify-between gap-2 text-[11px] font-bold text-white z-10">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full shadow ${
                isPod ? 'bg-violet-600/95' : 'bg-amber-500 text-slate-950'
              }`}
            >
              <CalendarClock className="w-3 h-3" />
              <span>{isEn ? 'Coming Soon' : 'به‌زودی'}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-white/85">
              {stream.visibility === 'internal' && <Lock className="w-3.5 h-3.5 text-amber-300" />}
              {isPod ? <Headphones className="w-3.5 h-3.5 text-violet-200" /> : <Radio className="w-3.5 h-3.5 text-amber-300" />}
            </span>
          </div>

          <div className="relative z-10 flex flex-col items-center text-center gap-1.5 px-3 py-2 text-white">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-white/75">
              {countdown.isDue
                ? isEn ? 'Any moment now' : 'آماده شروع'
                : isEn ? 'Starts in' : 'شمارش معکوس تا شروع'}
            </span>
            <span
              dir="ltr"
              className="font-mono text-lg sm:text-xl font-black tracking-tight tabular-nums drop-shadow"
            >
              {countdown.label}
            </span>
            <span className="text-[11px] text-white/80 font-medium">
              {formatScheduledDateTime(stream.scheduledFor, isEn)}
            </span>
          </div>
        </div>

        <div className="p-3.5 space-y-2.5 flex-1 flex flex-col">
          <div className="space-y-1">
            <h3
              className={`text-sm font-bold line-clamp-2 transition-colors ${
                isPod ? 'group-hover:text-violet-500' : 'group-hover:text-amber-500'
              }`}
            >
              {stream.title}
            </h3>
            <div className={`text-xs flex items-center gap-1.5 truncate ${mutedText}`}>
              <span className="truncate">{stream.hostFullName}</span>
              <span aria-hidden="true">·</span>
              <span
                className={`truncate font-medium ${
                  isPod ? 'text-violet-500/90' : 'text-amber-500/90'
                }`}
              >
                {stream.categoryName}
              </span>
            </div>
          </div>

          <div
            className={`mt-auto pt-2.5 border-t flex items-center justify-between gap-2 ${subtleDivider}`}
          >
            <button
              type="button"
              disabled={isBusy}
              onClick={(e) => void handleToggleReminder(e, stream)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer disabled:opacity-60 ${
                isReminded
                  ? isPod
                    ? 'bg-violet-600 text-white hover:bg-violet-500'
                    : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : isLightMode
                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                  : 'bg-white/10 hover:bg-white/15 text-white'
              }`}
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isReminded ? (
                <BellRing className="w-3.5 h-3.5" />
              ) : (
                <Bell className="w-3.5 h-3.5" />
              )}
              <span>
                {isReminded
                  ? isEn ? 'Reminded' : 'یادآور فعال'
                  : isEn ? 'Remind me' : 'یادآوری کن'}
              </span>
            </button>

            <span className={`text-[11px] tabular-nums inline-flex items-center gap-1 ${mutedText}`}>
              <Bell className="w-3 h-3" />
              <span>{count.toLocaleString(isEn ? 'en-US' : 'fa-IR')}</span>
            </span>
          </div>
        </div>
      </div>
    );
  };

  if (mode === 'shelf') {
    const isPodcastShelf = shelfKind === 'podcast';
    return (
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {isPodcastShelf ? (
              <Headphones className="w-5 h-5 text-violet-500 shrink-0" />
            ) : (
              <Radio className="w-5 h-5 text-rose-500 shrink-0" />
            )}
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
              {isPodcastShelf
                ? channelTitle
                  ? isEn
                    ? `Live Podcast in ${channelTitle}`
                    : `پخش زنده پادکست در «${channelTitle}»`
                  : isEn
                  ? 'Live Podcasts Now'
                  : 'پادکست‌های در حال پخش زنده'
                : channelTitle
                ? isEn
                  ? `Live in ${channelTitle}`
                  : `پخش زنده در «${channelTitle}»`
                : isEn
                ? 'Live Now'
                : 'هم‌اکنون در حال پخش زنده'}
            </h2>
            <span className={`text-xs font-semibold tabular-nums ${mutedText}`}>
              {activeShelfStreams.length > 0 && scheduledShelfStreams.length > 0
                ? isEn
                  ? `· ${activeShelfStreams.length} live · ${scheduledShelfStreams.length} upcoming`
                  : `· ${activeShelfStreams.length} زنده · ${scheduledShelfStreams.length} به‌زودی`
                : activeShelfStreams.length > 0
                ? isEn
                  ? `· ${activeShelfStreams.length} live`
                  : `· ${activeShelfStreams.length} زنده`
                : isEn
                ? `· ${scheduledShelfStreams.length} upcoming`
                : `· ${scheduledShelfStreams.length} به‌زودی`}
            </span>
          </div>
          {onViewAllLive && (
            <button
              type="button"
              onClick={onViewAllLive}
              className={`text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                isPodcastShelf
                  ? 'text-violet-500 hover:text-violet-400'
                  : 'text-rose-500 hover:text-rose-400'
              }`}
            >
              {isEn ? 'View all' : 'مشاهده همه'}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {upcomingAndLiveShelf.slice(0, 4).map((s) =>
            s.status === 'scheduled'
              ? renderScheduledCard(s)
              : s.streamKind === 'podcast'
              ? renderPodcastCard(s)
              : renderVideoCard(s)
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-12">
      {/* Clean Editorial Header (Zero Pill Soup) */}
      <div
        className={`rounded-3xl border p-5 sm:p-7 flex flex-wrap items-center justify-between gap-5 ${
          isLightMode
            ? 'bg-gradient-to-br from-white via-slate-50 to-violet-50/60 border-slate-200'
            : 'bg-gradient-to-br from-[#161327] via-[#10131e] to-[#1a111a] border-white/10'
        }`}
      >
        <div className="space-y-1.5 max-w-2xl">
          <div className={`text-xs font-medium flex items-center gap-2 ${mutedText}`}>
            <span>{isEn ? 'Live Studio' : 'استودیوی پخش زنده'}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {totalActiveCount > 0 || totalScheduledCount > 0
                ? isEn
                  ? `${totalActiveCount} live · ${totalScheduledCount} upcoming`
                  : `${totalActiveCount} زنده · ${totalScheduledCount} زمان‌بندی‌شده`
                : isEn
                ? 'Video & Audio channels'
                : 'ویدیویی و صوتی (پادکست)'}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            {isEn ? 'Live Broadcasts' : 'پخش‌های زنده'}
          </h1>
          <p className={`text-xs sm:text-sm leading-relaxed ${mutedText}`}>
            {isEn
              ? 'Watch live video broadcasts or tune into interactive circular audio podcast sessions with multi-format audio replay downloads.'
              : 'پخش‌های زنده ویدیویی را تماشا کنید یا در بخش اختصاصی پادکست‌ها به صورت زنده و تعاملی بشنوید و با فرمت صوتی دلخواه دانلود کنید.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {canGoLive && onOpenGoLive && (
            <button
              type="button"
              onClick={onOpenGoLive}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Radio className="w-4 h-4" />
              <span>{isEn ? 'Go Live (Video)' : 'پخش زنده ویدیو'}</span>
            </button>
          )}
          {canGoLivePodcast && onOpenGoLivePodcast && (
            <button
              type="button"
              onClick={onOpenGoLivePodcast}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Headphones className="w-4 h-4" />
              <span>{isEn ? 'Go Live (Podcast)' : 'پخش زنده پادکست'}</span>
            </button>
          )}
        </div>
      </div>

      {/* ================= SECTION 1: PODCAST (AUDIO) LIVE BROADCASTS ================= */}
      <section className="space-y-5">
        <div className={`flex flex-wrap items-end justify-between gap-3 pb-3 border-b ${subtleDivider}`}>
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Headphones className="w-5 h-5 text-violet-500 shrink-0" />
              <span>{isEn ? 'Live Audio Podcasts' : 'پخش‌های زنده صوتی (پادکست‌ها)'}</span>
            </h2>
            <p className={`text-xs ${mutedText}`}>
              {activePodcastStreams.length > 0
                ? isEn
                  ? `${activePodcastStreams.length} live now · ${endedPodcastStreams.length} recent replays · MP3, M4A, OGG, WAV downloads`
                  : `${activePodcastStreams.length} پخش زنده فعال · ${endedPodcastStreams.length} آرشیو صوتی · دانلود با فرمت MP3، M4A، OGG و WAV`
                : isEn
                ? `${endedPodcastStreams.length} recent audio replays · Interactive circular player`
                : `${endedPodcastStreams.length} بازپخش صوتی اخیر · پلیر دایره‌ای تعاملی`}
            </p>
          </div>
          {canGoLivePodcast && onOpenGoLivePodcast && (
            <button
              type="button"
              onClick={onOpenGoLivePodcast}
              className="text-xs font-bold text-violet-500 hover:text-violet-400 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              {isEn ? '+ Start Audio Live' : '+ شروع پخش زنده صوتی'}
            </button>
          )}
        </div>

        {activePodcastStreams.length === 0 && scheduledPodcastStreams.length === 0 ? (
          <div
            className={`podcast-stage-ui relative overflow-hidden rounded-3xl border py-8 px-6 sm:px-8 flex flex-col sm:flex-row items-center gap-6 ${
              isLightMode
                ? 'border-violet-200/80 bg-gradient-to-br from-[#1d123b] via-[#141028] to-[#0b0d17]'
                : 'border-violet-500/20 bg-gradient-to-br from-[#1d123b] via-[#141028] to-[#0b0d17]'
            }`}
          >
            <CircularPodcastVisualizer
              title={isEn ? 'Live Podcast Studio' : 'استودیوی صوتی'}
              mode="idle"
              isActive={false}
              progress={0}
              sizePx={136}
            />
            <div className="text-center sm:text-start space-y-2 max-w-lg text-white">
              <div className="text-base font-extrabold">
                {isEn
                  ? 'No active live podcast right now'
                  : 'در حال حاضر پخش زنده پادکست فعالی در جریان نیست'}
              </div>
              <p className="text-xs sm:text-sm text-violet-100/75 leading-relaxed">
                {canGoLivePodcast
                  ? isEn
                    ? 'Open the live audio studio to broadcast from your microphone. Recordings are automatically saved for circular replay and downloadable in MP3, M4A, OGG, and WAV.'
                    : 'استودیوی صوتی را باز کنید تا با میکروفون پخش زنده را آغاز کنید. فایل ضبط‌شده برای بازپخش دایره‌ای ذخیره و با فرمت‌های MP3، M4A، OGG و WAV قابل دانلود خواهد بود.'
                  : isEn
                  ? 'Authorized hosts can broadcast live audio episodes here with real-time chat and multi-format downloads.'
                  : 'میزبان‌های مجاز می‌توانند برنامه‌های صوتی زنده را همراه با چت تعاملی و آرشیو صوتی چندفرمتی در این بخش پخش کنند.'}
              </p>
              {canGoLivePodcast && onOpenGoLivePodcast && (
                <button
                  type="button"
                  onClick={onOpenGoLivePodcast}
                  className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Open Audio Studio' : 'شروع پخش زنده صوتی'}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {activePodcastStreams.map(renderPodcastCard)}
            {scheduledPodcastStreams.map(renderScheduledCard)}
          </div>
        )}

        {endedPodcastStreams.length > 0 && (
          <div className="space-y-3 pt-1">
            <h3 className={`text-xs font-bold ${mutedText}`}>
              {isEn ? 'Recent Podcast Audio Replays' : 'بازپخش‌های صوتی اخیر پادکست'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {endedPodcastStreams.map(renderPodcastCard)}
            </div>
          </div>
        )}
      </section>

      {/* ================= SECTION 2: VIDEO LIVE BROADCASTS ================= */}
      <section className="space-y-5">
        <div className={`flex flex-wrap items-end justify-between gap-3 pb-3 border-b ${subtleDivider}`}>
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Radio className="w-5 h-5 text-rose-500 shrink-0" />
              <span>{isEn ? 'Video Live Broadcasts' : 'پخش‌های زنده ویدیویی'}</span>
            </h2>
            <p className={`text-xs ${mutedText}`}>
              {activeVideoStreams.length > 0
                ? isEn
                  ? `${activeVideoStreams.length} live now · ${endedVideoStreams.length} recent video sessions`
                  : `${activeVideoStreams.length} پخش زنده فعال · ${endedVideoStreams.length} پخش ویدیویی اخیر`
                : isEn
                ? `${endedVideoStreams.length} recent video sessions`
                : `${endedVideoStreams.length} پخش زنده ویدیویی اخیر`}
            </p>
          </div>
          {canGoLive && onOpenGoLive && (
            <button
              type="button"
              onClick={onOpenGoLive}
              className="text-xs font-bold text-rose-500 hover:text-rose-400 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              {isEn ? '+ Start Video Live' : '+ شروع پخش زنده ویدیویی'}
            </button>
          )}
        </div>

        {activeVideoStreams.length === 0 && scheduledVideoStreams.length === 0 ? (
          <div
            className={`rounded-2xl border border-dashed py-10 px-6 text-center space-y-2 ${
              isLightMode ? 'border-slate-300 bg-slate-50/70' : 'border-white/15 bg-white/[0.02]'
            }`}
          >
            <Radio className={`w-7 h-7 mx-auto ${mutedText}`} />
            <div className="text-sm font-bold">
              {isEn
                ? 'No active video live broadcasts right now'
                : 'در حال حاضر پخش زنده ویدیویی فعالی وجود ندارد'}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {activeVideoStreams.map(renderVideoCard)}
            {scheduledVideoStreams.map(renderScheduledCard)}
          </div>
        )}

        {endedVideoStreams.length > 0 && (
          <div className="space-y-3 pt-1">
            <h3 className={`text-xs font-bold ${mutedText}`}>
              {isEn ? 'Recent Video Live Sessions' : 'پخش‌های زنده ویدیویی اخیر'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {endedVideoStreams.map(renderVideoCard)}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
