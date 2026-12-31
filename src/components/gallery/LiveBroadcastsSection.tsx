import React from 'react';
import { Radio, Users, Heart, Clock, Eye, Smartphone, Laptop, Play } from 'lucide-react';
import { formatLiveDuration, LiveStreamDto } from '../../services/liveApi';

interface LiveBroadcastsSectionProps {
  mode: 'shelf' | 'full';
  streams: LiveStreamDto[];
  isEn: boolean;
  isLightMode: boolean;
  canGoLive?: boolean;
  channelTitle?: string;
  onSelectStream: (stream: LiveStreamDto) => void;
  onOpenGoLive?: () => void;
  onViewAllLive?: () => void;
}

export const LiveBroadcastsSection: React.FC<LiveBroadcastsSectionProps> = ({
  mode,
  streams,
  isEn,
  isLightMode,
  canGoLive = false,
  channelTitle,
  onSelectStream,
  onOpenGoLive,
  onViewAllLive,
}) => {
  const activeStreams = streams.filter((s) => s.status === 'live');
  const endedStreams = streams.filter((s) => s.status === 'ended');

  if (mode === 'shelf' && activeStreams.length === 0) {
    return null;
  }

  const cardBg = isLightMode
    ? 'bg-white border-slate-200 hover:border-rose-400'
    : 'bg-[#141720] border-white/10 hover:border-rose-500/60';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  const renderCard = (stream: LiveStreamDto) => {
    const isLive = stream.status === 'live';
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
          <div className="absolute top-2.5 start-2.5 flex items-center gap-1.5">
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold shadow">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                <span>{isEn ? 'LIVE' : 'پخش زنده'}</span>
              </span>
            ) : stream.hasRecording ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600/90 text-white text-[10px] font-bold shadow">
                <Play className="w-2.5 h-2.5 fill-current" />
                <span>{isEn ? 'Replay' : 'ویدیو ضبط‌شده'}</span>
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

          {/* Device indicator */}
          <div className="absolute top-2.5 end-2.5 w-6 h-6 rounded-full bg-black/60 text-white/90 flex items-center justify-center backdrop-blur-sm">
            {stream.deviceType === 'mobile' ? (
              <Smartphone className="w-3.5 h-3.5" />
            ) : (
              <Laptop className="w-3.5 h-3.5" />
            )}
          </div>

          {/* Bottom live viewer count / duration */}
          <div className="absolute bottom-2 start-2.5 end-2.5 flex items-center justify-between text-white text-[11px] font-semibold tabular-nums">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm">
              {isLive ? (
                <>
                  <Users className="w-3 h-3 text-rose-400" />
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
            <span className="w-12 h-12 rounded-full bg-rose-600/90 text-white flex items-center justify-center shadow-lg">
              <Play className="w-5 h-5 fill-current ms-0.5" />
            </span>
          </div>
        </div>

        <div className="p-3 space-y-1 flex-1 flex flex-col">
          <h3 className="text-sm font-bold line-clamp-2 group-hover:text-rose-500 transition-colors">
            {stream.title}
          </h3>
          <div className={`text-xs flex items-center justify-between gap-2 mt-auto pt-1 ${mutedText}`}>
            <span className="truncate">{stream.hostFullName}</span>
            <span className="truncate shrink-0 text-[11px] font-medium text-rose-500/90">
              {stream.categoryName}
            </span>
          </div>
          {!isLive && (
            <div className={`text-[10px] inline-flex items-center gap-2 pt-0.5 tabular-nums ${mutedText}`}>
              <span className="inline-flex items-center gap-1">
                <Eye className="w-3 h-3" />
                {isEn ? `Peak ${stream.peakViewers}` : `اوج ${stream.peakViewers} بیننده`}
              </span>
            </div>
          )}
        </div>
      </button>
    );
  };

  if (mode === 'shelf') {
    return (
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
            <h2 className="text-base sm:text-lg font-bold">
              {channelTitle
                ? isEn
                  ? `Live in ${channelTitle}`
                  : `پخش زنده در «${channelTitle}»`
                : isEn
                ? 'Live Now'
                : 'هم‌اکنون در حال پخش زنده'}
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-rose-600/15 text-rose-500 text-xs font-bold tabular-nums">
              {activeStreams.length}
            </span>
          </div>
          {onViewAllLive && (
            <button
              type="button"
              onClick={onViewAllLive}
              className="text-xs font-semibold text-rose-500 hover:text-rose-400 cursor-pointer"
            >
              {isEn ? 'View all' : 'مشاهده همه'}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {activeStreams.slice(0, 4).map(renderCard)}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div
        className={`rounded-2xl border p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 ${
          isLightMode
            ? 'bg-gradient-to-r from-rose-50 via-white to-orange-50 border-rose-200/70'
            : 'bg-gradient-to-r from-rose-950/40 via-[#12151e] to-slate-950/60 border-rose-500/20'
        }`}
      >
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-lg shadow-rose-600/30 shrink-0">
            <Radio className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-extrabold">
                {isEn ? 'Live Broadcasts' : 'پخش‌های زنده کانال‌ها'}
              </h1>
              {activeStreams.length > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-xs font-bold tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  <span>
                    {isEn ? `${activeStreams.length} Live` : `${activeStreams.length} زنده`}
                  </span>
                </span>
              )}
            </div>
            <p className={`text-xs sm:text-sm max-w-2xl ${mutedText}`}>
              {isEn
                ? 'Active and recent live broadcasts across channels.'
                : 'پخش‌های زنده فعال و اخیر کانال‌ها'}
            </p>
          </div>
        </div>

        {canGoLive && onOpenGoLive && (
          <button
            type="button"
            onClick={onOpenGoLive}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold shadow-lg shadow-rose-600/30 transition cursor-pointer shrink-0"
          >
            <Radio className="w-4 h-4" />
            <span>{isEn ? 'Go Live Now' : 'شروع پخش زنده'}</span>
          </button>
        )}
      </div>

      {/* Active Live Grid */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              activeStreams.length > 0 ? 'bg-rose-600 animate-pulse' : 'bg-zinc-500'
            }`}
          />
          <h2 className="text-base font-bold">
            {isEn ? 'On Air Right Now' : 'در حال پخش همین الان'}
          </h2>
        </div>

        {activeStreams.length === 0 ? (
          <div
            className={`rounded-2xl border border-dashed py-14 px-6 text-center space-y-3 ${
              isLightMode ? 'border-slate-300 bg-slate-50/70' : 'border-white/15 bg-white/[0.02]'
            }`}
          >
            <Radio className={`w-10 h-10 mx-auto ${mutedText}`} />
            <div className="text-sm font-bold">
              {isEn ? 'No active live broadcasts right now' : 'در حال حاضر هیچ پخش زنده‌ای فعال نیست'}
            </div>
            <p className={`text-xs max-w-md mx-auto ${mutedText}`}>
              {canGoLive
                ? isEn
                  ? 'Tap "Go Live Now" to start streaming from your mobile or laptop camera.'
                  : 'با زدن دکمه «شروع پخش زنده» می‌توانید همین الان با دوربین گوشی یا لپ‌تاپ در کانال خود لایو بگذارید.'
                : isEn
                ? 'Sign in with a broadcaster account to start a live session.'
                : 'کاربران دارای مجوز پس از ورود به پنل می‌توانند پخش زنده جدید شروع کنند.'}
            </p>
            {canGoLive && onOpenGoLive && (
              <button
                type="button"
                onClick={onOpenGoLive}
                className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                <Radio className="w-4 h-4" />
                <span>{isEn ? 'Start Live Stream' : 'شروع پخش زنده'}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {activeStreams.map(renderCard)}
          </div>
        )}
      </section>

      {/* Recent Ended Live Broadcasts */}
      {endedStreams.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-base font-bold">
            {isEn ? 'Recent Live Sessions' : 'پخش‌های زنده اخیر'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {endedStreams.map(renderCard)}
          </div>
        </section>
      )}
    </div>
  );
};
