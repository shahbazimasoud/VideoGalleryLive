import React from 'react';
import { Radio, Users, Heart, Clock, Eye, Smartphone, Laptop, Play, Headphones, Mic } from 'lucide-react';
import { formatLiveDuration, LiveStreamDto } from '../../services/liveApi';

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
}) => {
  const scopedStreams =
    shelfKind === 'podcast'
      ? streams.filter((s) => s.streamKind === 'podcast')
      : shelfKind === 'video'
      ? streams.filter((s) => s.streamKind !== 'podcast')
      : streams;

  const videoStreams = streams.filter((s) => s.streamKind !== 'podcast');
  const podcastStreams = streams.filter((s) => s.streamKind === 'podcast');

  const activeVideoStreams = videoStreams.filter((s) => s.status === 'live');
  const endedVideoStreams = videoStreams.filter((s) => s.status === 'ended');

  const activePodcastStreams = podcastStreams.filter((s) => s.status === 'live');
  const endedPodcastStreams = podcastStreams.filter((s) => s.status === 'ended');

  const activeShelfStreams = scopedStreams.filter((s) => s.status === 'live');
  const totalActiveCount = activeVideoStreams.length + activePodcastStreams.length;

  if (mode === 'shelf' && activeShelfStreams.length === 0) {
    return null;
  }

  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  const renderCard = (stream: LiveStreamDto) => {
    const isLive = stream.status === 'live';
    const isPodcast = stream.streamKind === 'podcast';
    const cardBg = isLightMode
      ? `bg-white border-slate-200 ${isPodcast ? 'hover:border-violet-400' : 'hover:border-rose-400'}`
      : `bg-[#141720] border-white/10 ${isPodcast ? 'hover:border-violet-500/60' : 'hover:border-rose-500/60'}`;

    return (
      <button
        key={stream.id}
        type="button"
        onClick={() => onSelectStream(stream)}
        className={`group text-start rounded-2xl border overflow-hidden transition shadow-sm hover:shadow-md cursor-pointer flex flex-col ${cardBg}`}
      >
        <div className="live-player-ui relative aspect-video w-full bg-zinc-950 overflow-hidden">
          {stream.previewImageDataUrl ? (
            <img
              src={stream.previewImageDataUrl}
              alt={stream.title}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
          ) : isPodcast ? (
            <div className="w-full h-full bg-gradient-to-br from-violet-900 via-[#151226] to-slate-950 flex flex-col items-center justify-center gap-2">
              <Headphones className={`w-9 h-9 ${isLive ? 'text-violet-300 animate-pulse' : 'text-zinc-500'}`} />
              <span className="text-[11px] font-medium text-white/75 line-clamp-1 px-4">
                {stream.categoryName}
              </span>
            </div>
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-rose-900 via-zinc-950 to-slate-950 flex flex-col items-center justify-center gap-2">
              <Radio className={`w-9 h-9 ${isLive ? 'text-rose-400 animate-pulse' : 'text-zinc-500'}`} />
              <span className="text-[11px] font-medium text-white/75 line-clamp-1 px-4">
                {stream.categoryName}
              </span>
            </div>
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25 pointer-events-none" />

          {/* Live / Ended badge */}
          <div className="absolute top-2.5 start-2.5 flex items-center gap-1.5 flex-wrap">
            {isLive ? (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-white text-[10px] font-bold shadow ${
                  isPodcast ? 'bg-violet-600' : 'bg-rose-600'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                <span>
                  {isPodcast
                    ? isEn ? 'LIVE AUDIO' : 'پادکست زنده'
                    : isEn ? 'LIVE' : 'پخش زنده'}
                </span>
              </span>
            ) : stream.hasRecording ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600/90 text-white text-[10px] font-bold shadow">
                <Play className="w-2.5 h-2.5 fill-current" />
                <span>
                  {isPodcast
                    ? isEn ? 'Audio Replay' : 'صوت ضبط‌شده'
                    : isEn ? 'Replay' : 'ویدیو ضبط‌شده'}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/70 text-zinc-200 text-[10px] font-semibold">
                {isEn ? 'Ended' : 'پایان‌یافته'}
              </span>
            )}
            {stream.visibility === 'internal' && (
              <span className="px-2 py-0.5 rounded-full bg-black/65 text-amber-300 text-[10px] font-semibold">
                {isEn ? 'Internal' : 'داخلی'}
              </span>
            )}
          </div>

          {/* Type / Device indicator */}
          <div className="absolute top-2.5 end-2.5 w-6 h-6 rounded-full bg-black/60 text-white/90 flex items-center justify-center backdrop-blur-sm">
            {isPodcast ? (
              <Mic className="w-3.5 h-3.5 text-violet-300" />
            ) : stream.deviceType === 'mobile' ? (
              <Smartphone className="w-3.5 h-3.5" />
            ) : (
              <Laptop className="w-3.5 h-3.5" />
            )}
          </div>

          {/* Bottom live viewer/listener count / duration */}
          <div className="absolute bottom-2 start-2.5 end-2.5 flex items-center justify-between text-white text-[11px] font-semibold tabular-nums">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm">
              {isLive ? (
                <>
                  <Users className={`w-3 h-3 ${isPodcast ? 'text-violet-300' : 'text-rose-400'}`} />
                  <span>{stream.viewerCount}</span>
                </>
              ) : (
                <>
                  <Clock className="w-3 h-3 text-zinc-300" />
                  <span>{formatLiveDuration(stream.durationSeconds)}</span>
                </>
              )}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm">
              <Heart className="w-3 h-3 text-rose-400" />
              <span>{stream.likesCount}</span>
            </span>
          </div>

          {/* Play hover indicator */}
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <span
              className={`w-12 h-12 rounded-full text-white flex items-center justify-center shadow-lg ${
                isPodcast ? 'bg-violet-600/90' : 'bg-rose-600/90'
              }`}
            >
              {isPodcast ? <Headphones className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current ms-0.5" />}
            </span>
          </div>
        </div>

        <div className="p-3 space-y-1 flex-1 flex flex-col">
          <h3
            className={`text-sm font-bold line-clamp-2 transition-colors ${
              isPodcast ? 'group-hover:text-violet-500' : 'group-hover:text-rose-500'
            }`}
          >
            {stream.title}
          </h3>
          <div className={`text-xs flex items-center justify-between gap-2 mt-auto pt-1 ${mutedText}`}>
            <span className="truncate">{stream.hostFullName}</span>
            <span
              className={`truncate shrink-0 text-[11px] font-medium ${
                isPodcast ? 'text-violet-500/90' : 'text-rose-500/90'
              }`}
            >
              {stream.categoryName}
            </span>
          </div>
          {!isLive && (
            <div className={`text-[10px] inline-flex items-center gap-2 pt-0.5 tabular-nums ${mutedText}`}>
              <span className="inline-flex items-center gap-1">
                <Eye className="w-3 h-3" />
                {isPodcast
                  ? isEn ? `Peak ${stream.peakViewers}` : `اوج ${stream.peakViewers} شنونده`
                  : isEn ? `Peak ${stream.peakViewers}` : `اوج ${stream.peakViewers} بیننده`}
              </span>
            </div>
          )}
        </div>
      </button>
    );
  };

  if (mode === 'shelf') {
    const isPodcastShelf = shelfKind === 'podcast';
    return (
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full animate-pulse ${
                isPodcastShelf ? 'bg-violet-600' : 'bg-rose-600'
              }`}
            />
            <h2 className="text-base sm:text-lg font-bold">
              {isPodcastShelf
                ? channelTitle
                  ? isEn ? `Live Podcast in ${channelTitle}` : `پخش زنده پادکست در «${channelTitle}»`
                  : isEn ? 'Live Podcasts Now' : 'پادکست‌های در حال پخش زنده'
                : channelTitle
                ? isEn ? `Live in ${channelTitle}` : `پخش زنده در «${channelTitle}»`
                : isEn ? 'Live Now' : 'هم‌اکنون در حال پخش زنده'}
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                isPodcastShelf ? 'bg-violet-600/15 text-violet-500' : 'bg-rose-600/15 text-rose-500'
              }`}
            >
              {activeShelfStreams.length}
            </span>
          </div>
          {onViewAllLive && (
            <button
              type="button"
              onClick={onViewAllLive}
              className={`text-xs font-semibold cursor-pointer ${
                isPodcastShelf ? 'text-violet-500 hover:text-violet-400' : 'text-rose-500 hover:text-rose-400'
              }`}
            >
              {isEn ? 'View all' : 'مشاهده همه'}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {activeShelfStreams.slice(0, 4).map(renderCard)}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-10">
      {/* Header Banner */}
      <div
        className={`rounded-2xl border p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 ${
          isLightMode
            ? 'bg-gradient-to-r from-rose-50 via-white to-violet-50 border-slate-200'
            : 'bg-gradient-to-r from-rose-950/35 via-[#12151e] to-violet-950/35 border-white/10'
        }`}
      >
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-rose-600 to-violet-600 text-white flex items-center justify-center shadow-lg shadow-rose-600/20 shrink-0">
            <Radio className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-extrabold">
                {isEn ? 'Live Broadcasts' : 'پخش‌های زنده'}
              </h1>
              {totalActiveCount > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-xs font-bold tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  <span>
                    {isEn ? `${totalActiveCount} Live` : `${totalActiveCount} زنده`}
                  </span>
                </span>
              )}
            </div>
            <p className={`text-xs sm:text-sm max-w-2xl ${mutedText}`}>
              {isEn
                ? 'Watch live video channels and listen to live podcast broadcasts in separate sections.'
                : 'پخش‌های زنده ویدیویی و صوتی (پادکست‌ها) در بخش‌های مجزا'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canGoLive && onOpenGoLive && (
            <button
              type="button"
              onClick={onOpenGoLive}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold shadow-lg shadow-rose-600/25 transition cursor-pointer"
            >
              <Radio className="w-4 h-4" />
              <span>{isEn ? 'Go Live (Video)' : 'پخش زنده ویدیو'}</span>
            </button>
          )}
          {canGoLivePodcast && onOpenGoLivePodcast && (
            <button
              type="button"
              onClick={onOpenGoLivePodcast}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-violet-600 hover:bg-violet-500 text-white text-xs sm:text-sm font-bold shadow-lg shadow-violet-600/25 transition cursor-pointer"
            >
              <Headphones className="w-4 h-4" />
              <span>{isEn ? 'Go Live (Podcast)' : 'پخش زنده پادکست'}</span>
            </button>
          )}
        </div>
      </div>

      {/* ================= SECTION 1: VIDEO LIVE BROADCASTS ================= */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-rose-500/20">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
              <Radio className={`w-4 h-4 ${activeVideoStreams.length > 0 ? 'animate-pulse' : ''}`} />
            </span>
            <div>
              <h2 className="text-base font-extrabold flex items-center gap-2">
                <span>{isEn ? 'Video Live Broadcasts' : 'پخش‌های زنده ویدیویی'}</span>
                {activeVideoStreams.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                    {isEn ? `${activeVideoStreams.length} Live` : `${activeVideoStreams.length} زنده`}
                  </span>
                )}
              </h2>
            </div>
          </div>
          {canGoLive && onOpenGoLive && (
            <button
              type="button"
              onClick={onOpenGoLive}
              className="text-xs font-semibold text-rose-500 hover:text-rose-400 cursor-pointer"
            >
              {isEn ? '+ Start Video Live' : '+ شروع لایو ویدیویی'}
            </button>
          )}
        </div>

        {activeVideoStreams.length === 0 ? (
          <div
            className={`rounded-2xl border border-dashed py-10 px-6 text-center space-y-2 ${
              isLightMode ? 'border-slate-300 bg-slate-50/70' : 'border-white/15 bg-white/[0.02]'
            }`}
          >
            <Radio className={`w-8 h-8 mx-auto ${mutedText}`} />
            <div className="text-sm font-bold">
              {isEn ? 'No active video live broadcasts right now' : 'در حال حاضر پخش زنده ویدیویی فعالی وجود ندارد'}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {activeVideoStreams.map(renderCard)}
          </div>
        )}

        {endedVideoStreams.length > 0 && (
          <div className="space-y-3 pt-2">
            <h3 className={`text-xs font-bold uppercase tracking-wide ${mutedText}`}>
              {isEn ? 'Recent Video Live Sessions' : 'پخش‌های زنده ویدیویی اخیر'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {endedVideoStreams.map(renderCard)}
            </div>
          </div>
        )}
      </section>

      {/* ================= SECTION 2: PODCAST (AUDIO) LIVE BROADCASTS ================= */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-violet-500/25">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-violet-500/15 text-violet-500 flex items-center justify-center shrink-0">
              <Headphones className={`w-4 h-4 ${activePodcastStreams.length > 0 ? 'animate-pulse' : ''}`} />
            </span>
            <div>
              <h2 className="text-base font-extrabold flex items-center gap-2">
                <span>{isEn ? 'Podcast Live Broadcasts (Audio)' : 'پخش‌های زنده پادکست (صوتی)'}</span>
                {activePodcastStreams.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-violet-600 text-white text-[10px] font-bold tabular-nums">
                    {isEn ? `${activePodcastStreams.length} Live` : `${activePodcastStreams.length} زنده`}
                  </span>
                )}
              </h2>
            </div>
          </div>
          {canGoLivePodcast && onOpenGoLivePodcast && (
            <button
              type="button"
              onClick={onOpenGoLivePodcast}
              className="text-xs font-semibold text-violet-500 hover:text-violet-400 cursor-pointer"
            >
              {isEn ? '+ Start Podcast Live' : '+ شروع لایو پادکست'}
            </button>
          )}
        </div>

        {activePodcastStreams.length === 0 ? (
          <div
            className={`rounded-2xl border border-dashed py-10 px-6 text-center space-y-2 ${
              isLightMode ? 'border-violet-200 bg-violet-50/40' : 'border-violet-500/20 bg-violet-950/10'
            }`}
          >
            <Headphones className={`w-8 h-8 mx-auto ${mutedText}`} />
            <div className="text-sm font-bold">
              {isEn ? 'No active podcast live broadcasts right now' : 'در حال حاضر پخش زنده پادکست فعالی وجود ندارد'}
            </div>
            <p className={`text-xs max-w-md mx-auto ${mutedText}`}>
              {canGoLivePodcast
                ? isEn
                  ? 'Tap "Go Live (Podcast)" to start a live audio broadcast.'
                  : 'با زدن دکمه «پخش زنده پادکست» می‌توانید با میکروفون در کانال پادکست خود پخش زنده صوتی شروع کنید.'
                : isEn
                ? 'Authorized hosts can broadcast live audio episodes here.'
                : 'میزبان‌های دارای مجوز می‌توانند پخش زنده صوتی پادکست را از اینجا یا پنل مدیریت شروع کنند.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {activePodcastStreams.map(renderCard)}
          </div>
        )}

        {endedPodcastStreams.length > 0 && (
          <div className="space-y-3 pt-2">
            <h3 className={`text-xs font-bold uppercase tracking-wide ${mutedText}`}>
              {isEn ? 'Recent Podcast Live Sessions' : 'پخش‌های زنده پادکست اخیر'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {endedPodcastStreams.map(renderCard)}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
