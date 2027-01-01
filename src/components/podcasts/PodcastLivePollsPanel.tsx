import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Plus,
  Trash2,
  X,
  Lock,
  Radio,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Trophy,
  AlertTriangle,
  Eye,
  EyeOff,
} from 'lucide-react';
import { LivePollDto } from '../../services/liveApi';

interface PodcastLivePollsPanelProps {
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
  polls: LivePollDto[];
  isLive: boolean;
  pollError?: string | null;
  onClearError?: () => void;
  onCreatePoll: (question: string, options: string[], showResultsLive: boolean) => void;
  onClosePoll: (pollId: string) => void;
  onDeletePoll: (pollId: string) => void;
}

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const MAX_QUESTION_LEN = 200;
const MAX_OPTION_LEN = 80;

export const PodcastLivePollsPanel: React.FC<PodcastLivePollsPanelProps> = ({
  isLightMode,
  isEn,
  isRtl,
  polls,
  isLive,
  pollError = null,
  onClearError,
  onCreatePoll,
  onClosePoll,
  onDeletePoll,
}) => {
  const [composerOpen, setComposerOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [showResultsLive, setShowResultsLive] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const activePoll = useMemo(() => polls.find((p) => p.status === 'active') || null, [polls]);
  const closedPolls = useMemo(() => polls.filter((p) => p.status === 'closed'), [polls]);

  const cardCls = isLightMode
    ? 'bg-slate-50/90 border-slate-200 text-slate-900'
    : 'bg-white/[0.03] border-white/10 text-zinc-100';
  const innerCardCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-slate-950/60 border-white/10 text-zinc-100';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-violet-500'
    : 'bg-slate-950/70 border-white/15 text-white placeholder:text-zinc-500 focus:border-violet-500';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  const resetForm = () => {
    setQuestion('');
    setOptions(['', '']);
    setShowResultsLive(true);
    setLocalError(null);
    onClearError?.();
  };

  const handleOptionChange = (idx: number, value: string) => {
    setOptions((prev) => prev.map((opt, i) => (i === idx ? value.slice(0, MAX_OPTION_LEN) : opt)));
    if (localError) setLocalError(null);
  };

  const handleAddOption = () => {
    setOptions((prev) => (prev.length >= MAX_OPTIONS ? prev : [...prev, '']));
  };

  const handleRemoveOption = (idx: number) => {
    setOptions((prev) => (prev.length <= MIN_OPTIONS ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanQ = question.trim();
    if (cleanQ.length < 2) {
      setLocalError(
        isEn ? 'Enter a poll question (at least 2 characters).' : 'سؤال نظرسنجی باید حداقل ۲ کاراکتر باشد.'
      );
      return;
    }
    const seen = new Set<string>();
    const cleanOpts: string[] = [];
    for (const raw of options) {
      const t = raw.trim();
      if (!t) continue;
      const key = t.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleanOpts.push(t);
    }
    if (cleanOpts.length < MIN_OPTIONS) {
      setLocalError(
        isEn ? 'Add at least 2 unique options.' : 'حداقل ۲ گزینه غیرتکراری وارد کنید.'
      );
      return;
    }
    setLocalError(null);
    onClearError?.();
    onCreatePoll(cleanQ, cleanOpts, showResultsLive);
    resetForm();
    setComposerOpen(false);
  };

  const formatNum = (n: number) => (isEn ? n.toLocaleString('en-US') : n.toLocaleString('fa-IR'));

  const renderPollResults = (poll: LivePollDto, isActive: boolean) => {
    const maxVotes = poll.options.reduce((m, o) => Math.max(m, o.votes), 0);
    const hasWinner = maxVotes > 0;
    const isConfirmingDel = confirmDeleteId === poll.id;

    return (
      <div
        key={poll.id}
        className={`rounded-xl border p-3 space-y-2.5 ${
          isActive
            ? isLightMode
              ? 'bg-white border-violet-300 shadow-xs'
              : 'bg-violet-950/25 border-violet-500/35'
            : innerCardCls
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {isActive ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-600 text-white text-[9px] font-bold">
                  <Radio className="w-2.5 h-2.5 animate-pulse" />
                  <span>{isEn ? 'LIVE' : 'فعال'}</span>
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                    isLightMode
                      ? 'bg-slate-100 border-slate-200 text-slate-600'
                      : 'bg-white/5 border-white/10 text-zinc-400'
                  }`}
                >
                  <Lock className="w-2.5 h-2.5" />
                  <span>{isEn ? 'CLOSED' : 'پایان‌یافته'}</span>
                </span>
              )}
              <span className={`text-[10px] font-semibold tabular-nums ${mutedText}`}>
                {formatNum(poll.totalVotes)} {isEn ? (poll.totalVotes === 1 ? 'vote' : 'votes') : 'رأی'}
              </span>
              {isActive && (
                poll.showResultsLive === false ? (
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${
                      isLightMode
                        ? 'bg-amber-50 border-amber-200 text-amber-700'
                        : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                    }`}
                  >
                    <EyeOff className="w-2.5 h-2.5" />
                    <span>{isEn ? 'Hidden until close' : 'مخفی تا بستن'}</span>
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${
                      isLightMode
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    }`}
                  >
                    <Eye className="w-2.5 h-2.5" />
                    <span>{isEn ? 'Visible live' : 'نمایش زنده درصد'}</span>
                  </span>
                )
              )}
            </div>
            <p className="text-xs font-bold leading-snug break-words">{poll.question}</p>
          </div>
          {isLive && (
            <div className="flex items-center gap-1 shrink-0">
              {isActive && (
                <button
                  type="button"
                  onClick={() => onClosePoll(poll.id)}
                  className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition cursor-pointer ${
                    isLightMode
                      ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-700'
                      : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/30 text-amber-300'
                  }`}
                >
                  {isEn ? 'Close' : 'بستن'}
                </button>
              )}
              {isConfirmingDel ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onDeletePoll(poll.id);
                      setConfirmDeleteId(null);
                    }}
                    className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                  >
                    {isEn ? 'Delete' : 'حذف'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center cursor-pointer ${
                      isLightMode
                        ? 'border-slate-200 hover:bg-slate-100 text-slate-600'
                        : 'border-white/10 hover:bg-white/10 text-zinc-300'
                    }`}
                    aria-label={isEn ? 'Cancel delete' : 'انصراف از حذف'}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(poll.id)}
                  className={`w-6 h-6 rounded-lg flex items-center justify-center transition cursor-pointer ${
                    isLightMode
                      ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                      : 'text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10'
                  }`}
                  title={isEn ? 'Delete poll' : 'حذف نظرسنجی'}
                  aria-label={isEn ? 'Delete poll' : 'حذف نظرسنجی'}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          {poll.options.map((opt) => {
            const isLeading = hasWinner && opt.votes === maxVotes;
            return (
              <div
                key={opt.id}
                className={`relative overflow-hidden rounded-lg border px-2.5 py-1.5 ${
                  isLeading
                    ? isLightMode
                      ? 'border-violet-300 bg-violet-50/70'
                      : 'border-violet-500/40 bg-violet-500/10'
                    : isLightMode
                    ? 'border-slate-200 bg-slate-50/70'
                    : 'border-white/10 bg-white/[0.03]'
                }`}
              >
                <div
                  className={`absolute inset-y-0 start-0 transition-[width] duration-500 ease-out ${
                    isLeading
                      ? isLightMode
                        ? 'bg-violet-500/20'
                        : 'bg-violet-500/30'
                      : isLightMode
                      ? 'bg-slate-300/45'
                      : 'bg-white/10'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, opt.percentage))}%` }}
                />
                <div className="relative flex items-center justify-between gap-2 text-[11px]">
                  <span className="flex items-center gap-1.5 min-w-0 font-medium">
                    {isLeading && poll.status === 'closed' ? (
                      <Trophy className="w-3 h-3 text-amber-500 shrink-0" />
                    ) : isLeading ? (
                      <CheckCircle2 className="w-3 h-3 text-violet-500 shrink-0" />
                    ) : null}
                    <span className="truncate">{opt.text}</span>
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
        </div>
      </div>
    );
  };

  const displayError = localError || pollError;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className={`rounded-2xl border p-3.5 space-y-3 ${cardCls}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              activePoll
                ? 'bg-violet-600 text-white shadow-sm'
                : isLightMode
                ? 'bg-violet-100 text-violet-600'
                : 'bg-violet-500/20 text-violet-300'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-extrabold truncate">
                {isEn ? 'Live Poll' : 'نظرسنجی لحظه‌ای'}
              </span>
              {polls.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold tabular-nums ${
                    activePoll
                      ? 'bg-violet-600 text-white'
                      : isLightMode
                      ? 'bg-slate-200 text-slate-700'
                      : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {formatNum(polls.length)}
                </span>
              )}
            </div>
            <p className={`text-[10px] truncate ${mutedText}`}>
              {activePoll
                ? isEn
                  ? `${formatNum(activePoll.totalVotes)} live votes · results stream instantly`
                  : `${formatNum(activePoll.totalVotes)} رأی زنده · نمایش لحظه‌ای برای شنوندگان`
                : isEn
                ? 'Ask listeners a question and show live results'
                : 'وسط لایو سؤال بگذارید و نتیجه را همون‌جا ببینید'}
            </p>
          </div>
        </div>

        {isLive && (
          <button
            type="button"
            onClick={() => {
              if (composerOpen) {
                setComposerOpen(false);
                setLocalError(null);
              } else {
                setComposerOpen(true);
              }
            }}
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[10px] font-bold transition cursor-pointer ${
              composerOpen
                ? isLightMode
                  ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                  : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                : 'bg-violet-600 hover:bg-violet-500 text-white shadow-sm'
            }`}
          >
            {composerOpen ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            <span>
              {composerOpen
                ? isEn ? 'Cancel' : 'انصراف'
                : activePoll
                ? isEn ? 'New Poll' : 'سؤال جدید'
                : isEn ? 'Create Poll' : 'ساخت نظرسنجی'}
            </span>
          </button>
        )}
      </div>

      {displayError && (
        <div className="px-2.5 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-500 text-[11px] font-medium flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{displayError}</span>
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              onClearError?.();
            }}
            className="p-0.5 hover:opacity-75 cursor-pointer"
            aria-label={isEn ? 'Dismiss' : 'بستن'}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Create Poll Form */}
      {isLive && composerOpen && (
        <form onSubmit={handleSubmit} className={`rounded-xl border p-3 space-y-2.5 ${innerCardCls}`}>
          {activePoll && (
            <div
              className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-medium ${
                isLightMode
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
              }`}
            >
              {isEn
                ? 'Publishing a new poll automatically closes the current active poll.'
                : 'با انتشار نظرسنجی جدید، نظرسنجی فعال قبلی به‌صورت خودکار بسته می‌شود.'}
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] font-bold">
              <label>{isEn ? 'Question' : 'سؤال نظرسنجی'}</label>
              <span className={`tabular-nums font-normal ${mutedText}`}>
                {formatNum(question.length)}/{formatNum(MAX_QUESTION_LEN)}
              </span>
            </div>
            <input
              type="text"
              value={question}
              maxLength={MAX_QUESTION_LEN}
              onChange={(e) => {
                setQuestion(e.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder={
                isEn ? 'e.g. Which topic should we cover next?' : 'مثلاً موضوع قسمت بعدی چه باشد؟'
              }
              className={`w-full px-3 py-2 rounded-xl border text-xs outline-none transition ${inputCls}`}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span>{isEn ? `Options (${MIN_OPTIONS}–${MAX_OPTIONS})` : `گزینه‌ها (${MIN_OPTIONS} تا ${MAX_OPTIONS})`}</span>
              {options.length < MAX_OPTIONS && (
                <button
                  type="button"
                  onClick={handleAddOption}
                  className="inline-flex items-center gap-0.5 text-violet-500 hover:text-violet-400 font-bold cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{isEn ? 'Add option' : 'افزودن گزینه'}</span>
                </button>
              )}
            </div>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={opt}
                  maxLength={MAX_OPTION_LEN}
                  onChange={(e) => handleOptionChange(idx, e.target.value)}
                  placeholder={isEn ? `Option ${idx + 1}` : `گزینه ${formatNum(idx + 1)}`}
                  className={`flex-1 min-w-0 px-3 py-1.5 rounded-xl border text-xs outline-none transition ${inputCls}`}
                />
                {options.length > MIN_OPTIONS && (
                  <button
                    type="button"
                    onClick={() => handleRemoveOption(idx)}
                    className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition cursor-pointer ${
                      isLightMode
                        ? 'border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50'
                        : 'border-white/10 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10'
                    }`}
                    aria-label={isEn ? 'Remove option' : 'حذف گزینه'}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={showResultsLive}
            onClick={() => setShowResultsLive((v) => !v)}
            className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-start transition cursor-pointer ${
              showResultsLive
                ? isLightMode
                  ? 'bg-emerald-50/70 border-emerald-200 text-slate-900'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-zinc-100'
                : isLightMode
                ? 'bg-amber-50/70 border-amber-200 text-slate-900'
                : 'bg-amber-500/10 border-amber-500/30 text-zinc-100'
            }`}
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold">
                {showResultsLive ? (
                  <Eye className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
                <span>
                  {isEn
                    ? 'Show percentages to listeners live'
                    : 'نمایش درصد انتخاب‌ها برای کاربران حین رأی‌گیری'}
                </span>
              </div>
              <p className={`text-[10px] leading-relaxed ${mutedText}`}>
                {showResultsLive
                  ? isEn
                    ? 'Listeners see live percentages immediately after voting.'
                    : 'شنوندگان بلافاصله پس از رأی دادن، درصد گزینه‌ها را می‌بینند.'
                  : isEn
                  ? 'Hidden while voting — results reveal automatically once you close the poll.'
                  : 'تا زمان باز بودن نظرسنجی فقط شما نتایج را می‌بینید؛ با بستن نظرسنجی برای همه نمایش داده می‌شود.'}
              </p>
            </div>
            <span
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${
                showResultsLive
                  ? 'bg-emerald-500'
                  : isLightMode
                  ? 'bg-slate-300'
                  : 'bg-white/20'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                  showResultsLive
                    ? isRtl
                      ? '-translate-x-5'
                      : 'translate-x-5'
                    : isRtl
                    ? '-translate-x-0.5'
                    : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setComposerOpen(false);
              }}
              className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer ${
                isLightMode
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-300'
              }`}
            >
              {isEn ? 'Cancel' : 'انصراف'}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 text-white text-[11px] font-bold shadow-sm cursor-pointer"
            >
              <Radio className="w-3 h-3" />
              <span>{isEn ? 'Publish Poll Live' : 'انتشار فوری نظرسنجی'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Active Poll Live Results */}
      {activePoll ? (
        renderPollResults(activePoll, true)
      ) : !composerOpen && closedPolls.length === 0 ? (
        <div className={`text-center text-[11px] py-2 ${mutedText}`}>
          {isEn
            ? 'No polls yet. Start one during the show to engage listeners.'
            : 'هنوز نظرسنجی‌ای ثبت نشده است. وسط پخش سؤال بگذارید.'}
        </div>
      ) : null}

      {/* Previous / Closed Polls */}
      {closedPolls.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition cursor-pointer ${
              isLightMode
                ? 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:bg-white/[0.06]'
            }`}
          >
            <span>
              {isEn
                ? `Closed polls (${formatNum(closedPolls.length)})`
                : `نظرسنجی‌های قبلی (${formatNum(closedPolls.length)})`}
            </span>
            {historyOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {historyOpen && (
            <div className="space-y-2 max-h-60 overflow-y-auto overscroll-contain pe-0.5">
              {closedPolls.map((p) => renderPollResults(p, false))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
