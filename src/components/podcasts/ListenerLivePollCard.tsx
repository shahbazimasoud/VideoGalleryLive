import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Radio,
  CheckCircle2,
  Lock,
  ChevronDown,
  ChevronUp,
  Trophy,
  Loader2,
  AlertTriangle,
  EyeOff,
} from 'lucide-react';
import { LivePollDto } from '../../services/liveApi';

interface ListenerLivePollCardProps {
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
  polls: LivePollDto[];
  isStreamLive: boolean;
  votingOptionKey?: string | null;
  pollError?: string | null;
  onVote: (pollId: string, optionId: string) => void;
}

export const ListenerLivePollCard: React.FC<ListenerLivePollCardProps> = ({
  isLightMode,
  isEn,
  isRtl,
  polls,
  isStreamLive,
  votingOptionKey = null,
  pollError = null,
  onVote,
}) => {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const lastActivePollIdRef = useRef<string | null>(null);

  const activePoll = useMemo(() => polls.find((p) => p.status === 'active') || null, [polls]);
  const closedPolls = useMemo(() => polls.filter((p) => p.status === 'closed'), [polls]);
  const featuredPoll = activePoll || closedPolls[0] || null;
  const olderClosedPolls = activePoll ? closedPolls : closedPolls.slice(1);

  // Automatically expand whenever the host launches a brand-new active poll
  useEffect(() => {
    const nextId = activePoll?.id || null;
    if (nextId && nextId !== lastActivePollIdRef.current) {
      setCollapsed(false);
    }
    lastActivePollIdRef.current = nextId;
  }, [activePoll?.id]);

  if (!featuredPoll) return null;

  const formatNum = (n: number) => (isEn ? n.toLocaleString('en-US') : n.toLocaleString('fa-IR'));
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  const cardShellCls =
    featuredPoll.status === 'active'
      ? isLightMode
        ? 'bg-gradient-to-br from-violet-50 via-white to-fuchsia-50/60 border-violet-300 text-slate-900'
        : 'bg-gradient-to-br from-violet-950/50 via-[#121626] to-fuchsia-950/30 border-violet-500/40 text-zinc-100'
      : isLightMode
      ? 'bg-white border-slate-200 text-slate-900'
      : 'bg-white/[0.03] border-white/10 text-zinc-100';

  const renderPoll = (poll: LivePollDto, compact = false) => {
    const isActive = poll.status === 'active' && isStreamLive;
    const hasVoted = Boolean(poll.myOptionId);
    const isResultsHidden = isActive && (poll.resultsHidden === true || poll.showResultsLive === false);
    const showResults = !isResultsHidden && (!isActive || hasVoted);
    const maxVotes = poll.options.reduce((m, o) => Math.max(m, o.votes), 0);
    const hasWinner = maxVotes > 0;

    return (
      <div
        key={poll.id}
        className={
          compact
            ? `rounded-xl border p-2.5 space-y-2 ${
                isLightMode ? 'bg-white border-slate-200' : 'bg-slate-950/60 border-white/10'
              }`
            : 'space-y-2.5'
        }
      >
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {isActive ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-600 text-white text-[10px] font-bold">
                  <Radio className="w-2.5 h-2.5 animate-pulse" />
                  <span>{isEn ? 'LIVE POLL' : 'نظرسنجی زنده'}</span>
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                    isLightMode
                      ? 'bg-slate-100 border-slate-200 text-slate-600'
                      : 'bg-white/5 border-white/10 text-zinc-400'
                  }`}
                >
                  <Lock className="w-2.5 h-2.5" />
                  <span>{isEn ? 'Poll Closed' : 'نظرسنجی بسته شد'}</span>
                </span>
              )}
              <span className={`text-[11px] font-semibold tabular-nums ${mutedText}`}>
                {formatNum(poll.totalVotes)} {isEn ? (poll.totalVotes === 1 ? 'vote' : 'votes') : 'رأی'}
              </span>
              {isResultsHidden && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                    isLightMode
                      ? 'bg-amber-50 border-amber-200 text-amber-700'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}
                >
                  <EyeOff className="w-2.5 h-2.5" />
                  <span>{isEn ? 'Results on close' : 'نتایج پس از بستن'}</span>
                </span>
              )}
              {hasVoted && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 text-[10px] font-bold">
                  <CheckCircle2 className="w-2.5 h-2.5" />
                  <span>{isEn ? 'Voted' : 'رأی ثبت شد'}</span>
                </span>
              )}
            </div>
            <h4 className={`${compact ? 'text-xs' : 'text-sm'} font-extrabold leading-snug break-words`}>
              {poll.question}
            </h4>
          </div>
          {!compact && (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition cursor-pointer ${
                isLightMode
                  ? 'border-slate-200 text-slate-500 hover:bg-slate-100'
                  : 'border-white/10 text-zinc-400 hover:bg-white/10'
              }`}
              aria-label={collapsed ? (isEn ? 'Expand poll' : 'نمایش نظرسنجی') : isEn ? 'Collapse poll' : 'جمع کردن نظرسنجی'}
            >
              {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            </button>
          )}
        </div>

        {(compact || !collapsed) && (
          <div className="space-y-1.5">
            {poll.options.map((opt) => {
              const isMine = poll.myOptionId === opt.id;
              const isLeading = showResults && hasWinner && opt.votes === maxVotes;
              const isBusy = votingOptionKey === `${poll.id}:${opt.id}`;

              if (!hasVoted && isActive) {
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(votingOptionKey)}
                    onClick={() => onVote(poll.id, opt.id)}
                    className={`w-full text-start px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-60 ${
                      isLightMode
                        ? 'bg-white border-slate-200 hover:border-violet-500 hover:bg-violet-50 text-slate-900'
                        : 'bg-slate-950/60 border-white/10 hover:border-violet-400 hover:bg-violet-500/15 text-zinc-100'
                    }`}
                  >
                    <span className="min-w-0 truncate">{opt.text}</span>
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-500 shrink-0" />
                    ) : (
                      <span
                        className={`w-4 h-4 rounded-full border shrink-0 ${
                          isLightMode ? 'border-slate-300' : 'border-white/25'
                        }`}
                      />
                    )}
                  </button>
                );
              }

              if (isResultsHidden && hasVoted) {
                return (
                  <div
                    key={opt.id}
                    className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                      isMine
                        ? isLightMode
                          ? 'border-violet-500 bg-violet-50/70 text-slate-900'
                          : 'border-violet-400/70 bg-violet-500/15 text-zinc-100'
                        : isLightMode
                        ? 'border-slate-200 bg-slate-50/70 text-slate-600'
                        : 'border-white/10 bg-white/[0.03] text-zinc-400'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 font-semibold">
                      {isMine && <CheckCircle2 className="w-3.5 h-3.5 text-violet-500 shrink-0" />}
                      <span className="truncate">{opt.text}</span>
                    </span>
                    {isMine && (
                      <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-bold shrink-0">
                        {isEn ? 'Your vote' : 'رأی شما'}
                      </span>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={opt.id}
                  className={`relative overflow-hidden rounded-xl border px-3 py-2 ${
                    isMine
                      ? isLightMode
                        ? 'border-violet-500 bg-violet-50/60'
                        : 'border-violet-400/70 bg-violet-500/15'
                      : isLeading
                      ? isLightMode
                        ? 'border-emerald-300 bg-emerald-50/50'
                        : 'border-emerald-500/35 bg-emerald-500/10'
                      : isLightMode
                      ? 'border-slate-200 bg-slate-50/80'
                      : 'border-white/10 bg-white/[0.03]'
                  }`}
                >
                  <div
                    className={`absolute inset-y-0 start-0 transition-[width] duration-500 ease-out ${
                      isMine
                        ? isLightMode
                          ? 'bg-violet-500/20'
                          : 'bg-violet-500/35'
                        : isLeading
                        ? isLightMode
                          ? 'bg-emerald-500/15'
                          : 'bg-emerald-500/25'
                        : isLightMode
                        ? 'bg-slate-300/45'
                        : 'bg-white/10'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, opt.percentage))}%` }}
                  />
                  <div className="relative flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 min-w-0 font-semibold">
                      {!isActive && isLeading ? (
                        <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      ) : isMine ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                      ) : null}
                      <span className="truncate">{opt.text}</span>
                      {isMine && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-bold shrink-0">
                          {isEn ? 'You' : 'رأی شما'}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums font-bold flex items-center gap-1.5">
                      <span className={`text-[10px] font-normal ${mutedText}`}>
                        ({formatNum(opt.votes)})
                      </span>
                      <span>{formatNum(opt.percentage)}%</span>
                    </span>
                  </div>
                </div>
              );
            })}
            {!compact && isActive && !hasVoted && (
              <p className={`text-[10px] pt-0.5 ${mutedText}`}>
                {isResultsHidden
                  ? isEn
                    ? 'Tap an option to vote. Percentages will be revealed once the host closes the poll.'
                    : 'برای ثبت رأی روی یکی از گزینه‌ها بزنید. درصد نتایج پس از بستن نظرسنجی نمایش داده می‌شود.'
                  : isEn
                  ? 'Tap an option to cast your vote and see live results instantly.'
                  : 'برای ثبت رأی و دیدن نتیجه لحظه‌ای روی یکی از گزینه‌ها بزنید.'}
              </p>
            )}
            {!compact && isActive && hasVoted && isResultsHidden && (
              <div
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-medium flex items-center gap-1.5 ${
                  isLightMode
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                }`}
              >
                <EyeOff className="w-3 h-3 shrink-0" />
                <span>
                  {isEn
                    ? 'Your vote is saved. Results will appear here once the host closes this poll.'
                    : 'رأی شما ثبت شد. نتایج و درصدها پس از بستن نظرسنجی توسط میزبان نمایش داده می‌شود.'}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className={`rounded-2xl border p-3.5 space-y-2.5 shadow-sm ${cardShellCls}`}>
      <div className="flex items-center gap-2 sr-only">
        <BarChart3 className="w-4 h-4" />
        <span>{isEn ? 'Live Poll' : 'نظرسنجی لحظه‌ای'}</span>
      </div>

      {pollError && (
        <div className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500 text-[11px] font-medium flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{pollError}</span>
        </div>
      )}

      {renderPoll(featuredPoll, false)}

      {!collapsed && olderClosedPolls.length > 0 && (
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition cursor-pointer ${
              isLightMode
                ? 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:bg-white/[0.06]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <BarChart3 className="w-3 h-3 text-violet-500" />
              <span>
                {isEn
                  ? `Previous polls (${formatNum(olderClosedPolls.length)})`
                  : `نتایج نظرسنجی‌های قبلی (${formatNum(olderClosedPolls.length)})`}
              </span>
            </span>
            {historyOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {historyOpen && (
            <div className="space-y-2 max-h-56 overflow-y-auto overscroll-contain pe-0.5">
              {olderClosedPolls.map((p) => renderPoll(p, true))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
