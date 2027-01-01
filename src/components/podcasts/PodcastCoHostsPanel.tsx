import React from 'react';
import {
  Mic,
  MicOff,
  UserPlus,
  UserMinus,
  Check,
  X,
  Hand,
  Radio,
  Users,
  Volume2,
  ShieldCheck,
} from 'lucide-react';
import { CoHostDto, RoomListenerDto } from '../../services/liveApi';

interface PodcastCoHostsPanelProps {
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
  cohosts: CoHostDto[];
  listeners: RoomListenerDto[];
  guestGains: Record<string, number>;
  onApprove: (viewerId: string) => void;
  onDecline: (viewerId: string) => void;
  onInvite: (viewerId: string) => void;
  onToggleMute: (viewerId: string, muted: boolean) => void;
  onRemove: (viewerId: string) => void;
  onChangeGain: (viewerId: string, gain: number) => void;
}

export const PodcastCoHostsPanel: React.FC<PodcastCoHostsPanelProps> = ({
  isLightMode,
  isEn,
  isRtl,
  cohosts,
  listeners,
  guestGains,
  onApprove,
  onDecline,
  onInvite,
  onToggleMute,
  onRemove,
  onChangeGain,
}) => {
  const onAir = cohosts.filter((c) => c.status === 'on_air');
  const requested = cohosts.filter((c) => c.status === 'requested');
  const invited = cohosts.filter((c) => c.status === 'invited');
  const cohostIds = new Set(cohosts.map((c) => c.viewerId));
  const invitableListeners = listeners.filter((l) => !cohostIds.has(l.viewerId));

  const cardCls = isLightMode
    ? 'bg-slate-50/90 border-slate-200 text-slate-900'
    : 'bg-white/[0.03] border-white/10 text-zinc-100';
  const rowCls = isLightMode
    ? 'bg-white border-slate-200'
    : 'bg-slate-950/60 border-white/10';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className={`rounded-2xl border p-3.5 space-y-3 ${cardCls}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              onAir.length > 0
                ? 'bg-emerald-600 text-white shadow-sm'
                : requested.length > 0
                ? 'bg-amber-500 text-white animate-pulse'
                : isLightMode
                ? 'bg-violet-100 text-violet-600'
                : 'bg-violet-500/20 text-violet-300'
            }`}
          >
            <Users className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold truncate">
                {isEn ? 'Co-Hosts & Guest Mic' : 'چندگوینده و دعوت مهمان روی خط'}
              </span>
              {requested.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[9px] font-bold">
                  {requested.length} {isEn ? 'req' : 'درخواست'}
                </span>
              )}
            </div>
            <p className={`text-[10px] truncate ${mutedText}`}>
              {isEn
                ? `${onAir.length}/4 guests on air · Host controls approval & mute`
                : `${onAir.length} از ۴ مهمان روی خط · تایید و قطع میکروفون با میزبان`}
            </p>
          </div>
        </div>
      </div>

      {/* Pending Requests */}
      {requested.length > 0 && (
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-500">
            <Hand className="w-3 h-3" />
            <span>{isEn ? 'Requests to Speak' : 'درخواست‌های صحبت'}</span>
          </div>
          {requested.map((req) => (
            <div
              key={req.viewerId}
              className={`rounded-xl border border-amber-500/35 px-2.5 py-2 flex items-center justify-between gap-2 ${rowCls}`}
            >
              <div className="min-w-0 flex items-center gap-1.5">
                <span className="text-xs font-bold truncate">{req.displayName}</span>
                {req.isAuthenticated && (
                  <ShieldCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onApprove(req.viewerId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  <span>{isEn ? 'Bring On' : 'تایید'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDecline(req.viewerId)}
                  className="w-6 h-6 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-500 hover:text-white flex items-center justify-center cursor-pointer"
                  title={isEn ? 'Decline' : 'رد درخواست'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* On-Air Guests */}
      {onAir.length > 0 && (
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-500">
            <Radio className="w-3 h-3 animate-pulse" />
            <span>{isEn ? 'On-Air Guests' : 'مهمانان روی خط'}</span>
          </div>
          {onAir.map((g) => {
            const gain = guestGains[g.viewerId] ?? 1.0;
            const effectivelyMuted = g.mutedByHost || g.selfMuted;
            return (
              <div
                key={g.viewerId}
                className={`rounded-xl border border-emerald-500/35 p-2.5 space-y-2 ${rowCls}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                        effectivelyMuted
                          ? 'bg-rose-500/20 text-rose-500'
                          : 'bg-emerald-500/20 text-emerald-500'
                      }`}
                    >
                      {effectivelyMuted ? (
                        <MicOff className="w-3.5 h-3.5" />
                      ) : (
                        <Mic className="w-3.5 h-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 leading-tight">
                      <div className="text-xs font-bold truncate flex items-center gap-1">
                        <span>{g.displayName}</span>
                        {g.isAuthenticated && (
                          <ShieldCheck className="w-3 h-3 text-sky-500 shrink-0" />
                        )}
                      </div>
                      <div className={`text-[9px] ${mutedText}`}>
                        {g.mutedByHost
                          ? isEn ? 'Muted by host' : 'بی‌صدا توسط میزبان'
                          : g.selfMuted
                          ? isEn ? 'Self-muted' : 'میکروفون مهمان بسته است'
                          : isEn ? 'Live on mic' : 'در حال صحبت روی خط'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleMute(g.viewerId, !g.mutedByHost)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition ${
                        g.mutedByHost
                          ? 'bg-emerald-600/15 hover:bg-emerald-600 text-emerald-500 hover:text-white'
                          : 'bg-amber-500/15 hover:bg-amber-600 text-amber-500 hover:text-white'
                      }`}
                      title={
                        g.mutedByHost
                          ? isEn ? 'Unmute guest' : 'وصل میکروفون مهمان'
                          : isEn ? 'Mute guest' : 'قطع میکروفون مهمان'
                      }
                    >
                      {g.mutedByHost ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
                      <span>{g.mutedByHost ? (isEn ? 'Unmute' : 'وصل') : isEn ? 'Mute' : 'بی‌صدا'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(g.viewerId)}
                      className="w-6 h-6 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-500 hover:text-white flex items-center justify-center cursor-pointer"
                      title={isEn ? 'Remove guest from stage' : 'خارج کردن مهمان از خط'}
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[10px]">
                  <Volume2 className="w-3 h-3 text-emerald-500 shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={150}
                    value={Math.round(gain * 100)}
                    onChange={(e) => onChangeGain(g.viewerId, Number(e.target.value) / 100)}
                    className="flex-1 accent-emerald-600 cursor-pointer"
                  />
                  <span className={`font-mono tabular-nums w-8 text-end ${mutedText}`} dir="ltr">
                    {Math.round(gain * 100)}%
                  </span>
                </label>
              </div>
            );
          })}
        </div>
      )}

      {/* Sent Invites */}
      {invited.length > 0 && (
        <div className="space-y-1.5">
          <div className={`text-[10px] font-bold ${mutedText}`}>
            {isEn ? 'Waiting for Guest Response' : 'در انتظار پذیرش دعوت'}
          </div>
          {invited.map((inv) => (
            <div
              key={inv.viewerId}
              className={`rounded-xl border border-dashed px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs ${rowCls}`}
            >
              <span className="truncate font-semibold">{inv.displayName}</span>
              <button
                type="button"
                onClick={() => onRemove(inv.viewerId)}
                className="text-[10px] text-rose-500 hover:underline cursor-pointer shrink-0"
              >
                {isEn ? 'Cancel' : 'لغو دعوت'}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Invite from connected listeners */}
      <div className="space-y-1.5 pt-1">
        <div className={`text-[10px] font-bold flex items-center justify-between ${mutedText}`}>
          <span>{isEn ? 'Connected Listeners' : 'شنوندگان متصل'}</span>
          <span className="font-mono tabular-nums">{invitableListeners.length}</span>
        </div>
        {invitableListeners.length === 0 ? (
          <div className={`text-[11px] py-2 text-center rounded-xl border border-dashed ${isLightMode ? 'border-slate-200' : 'border-white/10'} ${mutedText}`}>
            {isEn
              ? 'No other listeners waiting to be invited.'
              : 'شنونده دیگری برای دعوت در اتاق نیست.'}
          </div>
        ) : (
          <div className="max-h-32 overflow-y-auto space-y-1">
            {invitableListeners.map((l) => (
              <div
                key={l.viewerId}
                className={`rounded-xl border px-2.5 py-1.5 flex items-center justify-between gap-2 ${rowCls}`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-semibold truncate">{l.displayName}</span>
                  {l.isAuthenticated && (
                    <ShieldCheck className="w-3 h-3 text-sky-500 shrink-0" />
                  )}
                </div>
                <button
                  type="button"
                  disabled={onAir.length >= 4}
                  onClick={() => onInvite(l.viewerId)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-600/15 hover:bg-violet-600 text-violet-500 hover:text-white text-[10px] font-bold cursor-pointer disabled:opacity-40 transition shrink-0"
                >
                  <UserPlus className="w-3 h-3" />
                  <span>{isEn ? 'Invite' : 'دعوت'}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
