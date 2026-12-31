import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RefreshCw, ShieldCheck, CheckCircle2, AlertCircle, ChevronsRight } from 'lucide-react';

export type LoginCaptchaMode = 'random' | 'text' | 'math' | 'sequence' | 'slider';
export type ResolvedCaptchaKind = Exclude<LoginCaptchaMode, 'random'>;

export interface CaptchaChallengeData {
  token: string;
  kind: ResolvedCaptchaKind;
  expiresInSec: number;
  imageUrl?: string;
  slider?: {
    backgroundUrl: string;
    pieceUrl: string;
    pieceY: number;
    width: number;
    height: number;
    pieceSize: number;
  };
}

interface OfflineCaptchaWidgetProps {
  isEn: boolean;
  isLight: boolean;
  refreshSignal?: number;
  /** Preview-only props used inside General Settings (requests Super Admin preview mode) */
  previewMode?: LoginCaptchaMode;
  authToken?: string | null;
  onChange?: (payload: { token: string; answer: string; ready: boolean }) => void;
}

export const OfflineCaptchaWidget: React.FC<OfflineCaptchaWidgetProps> = ({
  isEn,
  isLight,
  refreshSignal = 0,
  previewMode,
  authToken,
  onChange,
}) => {
  const [challenge, setChallenge] = useState<CaptchaChallengeData | null>(null);
  const [answer, setAnswer] = useState('');
  const [sliderX, setSliderX] = useState(0);
  const [sliderTouched, setSliderTouched] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trackRef = useRef<HTMLDivElement>(null);
  const dragOriginRef = useRef<{ startClientX: number; startOffset: number } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const fetchChallenge = useCallback(async () => {
    setLoading(true);
    setError(null);
    setAnswer('');
    setSliderX(0);
    setSliderTouched(false);
    if (onChangeRef.current) {
      onChangeRef.current({ token: '', answer: '', ready: false });
    }

    try {
      const params = new URLSearchParams();
      params.set('theme', isLight ? 'light' : 'dark');
      if (previewMode) {
        params.set('preview', '1');
        params.set('mode', previewMode);
      }
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (previewMode && authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }

      const res = await fetch(`/api/auth/captcha?${params.toString()}`, {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.challenge) {
        throw new Error(
          isEn
            ? data?.error || 'Could not load security challenge.'
            : data?.message || 'دریافت کد امنیتی ناموفق بود.'
        );
      }
      setChallenge(data.challenge);
    } catch (err: any) {
      setChallenge(null);
      setError(
        err?.message ||
          (isEn ? 'Unable to generate offline CAPTCHA.' : 'خطا در تولید کپچای آفلاین.')
      );
    } finally {
      setLoading(false);
    }
  }, [isLight, previewMode, authToken, isEn]);

  useEffect(() => {
    fetchChallenge();
  }, [fetchChallenge, refreshSignal]);

  // Propagate answer changes to parent form
  useEffect(() => {
    if (!onChangeRef.current) return;
    if (!challenge) {
      onChangeRef.current({ token: '', answer: '', ready: false });
      return;
    }
    if (challenge.kind === 'slider') {
      const rounded = String(Math.round(sliderX));
      onChangeRef.current({
        token: challenge.token,
        answer: sliderTouched ? rounded : '',
        ready: sliderTouched,
      });
    } else {
      const clean = answer.trim();
      onChangeRef.current({
        token: challenge.token,
        answer: clean,
        ready: clean.length > 0,
      });
    }
  }, [challenge, answer, sliderX, sliderTouched]);

  const maxSliderX = challenge?.slider
    ? Math.max(10, challenge.slider.width - challenge.slider.pieceSize - 4)
    : 230;

  const updateSliderFromClientX = (clientX: number) => {
    const origin = dragOriginRef.current;
    const trackEl = trackRef.current;
    if (!origin || !trackEl || !challenge?.slider) return;
    const rect = trackEl.getBoundingClientRect();
    const scale = rect.width > 0 ? challenge.slider.width / rect.width : 1;
    const delta = (clientX - origin.startClientX) * scale;
    const next = Math.max(0, Math.min(maxSliderX, origin.startOffset + delta));
    setSliderX(next);
    setSliderTouched(true);
  };

  useEffect(() => {
    if (!isDragging) return;
    const handleMove = (e: PointerEvent) => {
      updateSliderFromClientX(e.clientX);
    };
    const handleUp = () => {
      setIsDragging(false);
      dragOriginRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  });

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    dragOriginRef.current = { startClientX: e.clientX, startOffset: sliderX };
    setIsDragging(true);
    setSliderTouched(true);
  };

  const handleThumbKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = e.shiftKey ? 10 : 4;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSliderX((prev) => Math.min(maxSliderX, prev + step));
      setSliderTouched(true);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSliderX((prev) => Math.max(0, prev - step));
      setSliderTouched(true);
    }
  };

  const getChallengeMeta = () => {
    switch (challenge?.kind) {
      case 'math':
        return {
          title: isEn ? 'Solve the arithmetic check' : 'حاصل عبارت ریاضی را وارد کنید',
          placeholder: isEn ? 'e.g. 14' : 'مثلاً 14',
          inputMode: 'numeric' as const,
        };
      case 'sequence':
        return {
          title: isEn ? 'Complete the number pattern' : 'عدد جای‌خالی الگو را وارد کنید',
          placeholder: isEn ? 'Missing number' : 'عدد بعدی الگو',
          inputMode: 'numeric' as const,
        };
      case 'slider':
        return {
          title: isEn ? 'Slide the piece into the cutout' : 'قطعه پازل را روی جای خالی بکشید',
          placeholder: '',
          inputMode: 'text' as const,
        };
      default:
        return {
          title: isEn ? 'Type the characters shown' : 'کاراکترهای تصویر را وارد کنید',
          placeholder: isEn ? '5-character code' : 'کد ۵ کاراکتری',
          inputMode: 'text' as const,
        };
    }
  };

  const meta = getChallengeMeta();
  const sliderPct = maxSliderX > 0 ? Math.max(0, Math.min(100, (sliderX / maxSliderX) * 100)) : 0;

  return (
    <div
      className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
        isLight
          ? 'bg-slate-50/90 border-slate-300 text-slate-900'
          : 'bg-slate-950/65 border-white/12 text-slate-100'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldCheck
            className={`w-3.5 h-3.5 shrink-0 ${isLight ? 'text-indigo-600' : 'text-cyan-400'}`}
          />
          <span
            className={`text-[11px] font-semibold truncate ${
              isLight ? 'text-slate-800' : 'text-slate-200'
            }`}
          >
            {meta.title}
          </span>
        </div>

        <button
          type="button"
          onClick={fetchChallenge}
          disabled={loading}
          title={isEn ? 'Load a new challenge' : 'دریافت چالش جدید'}
          aria-label={isEn ? 'Load a new challenge' : 'دریافت چالش جدید'}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-medium transition cursor-pointer disabled:opacity-50 shrink-0 ${
            isLight
              ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              : 'bg-white/[0.06] border-white/10 text-slate-300 hover:bg-white/[0.12] hover:text-white'
          }`}
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>{isEn ? 'New' : 'جدید'}</span>
        </button>
      </div>

      {/* Error State */}
      {error && (
        <div
          className={`p-2 rounded-lg border text-[11px] flex items-center gap-1.5 ${
            isLight
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{error}</span>
        </div>
      )}

      {/* Loading Placeholder */}
      {loading && !challenge && (
        <div
          className={`h-16 rounded-lg animate-pulse ${
            isLight ? 'bg-slate-200/80' : 'bg-white/[0.06]'
          }`}
        />
      )}

      {/* Image Challenge Models: text / math / sequence */}
      {challenge && challenge.kind !== 'slider' && challenge.imageUrl && (
        <div className="space-y-2">
          <div
            className={`relative rounded-lg border overflow-hidden flex items-center justify-center ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900/80 border-white/10'
            }`}
          >
            <img
              src={challenge.imageUrl}
              alt={isEn ? 'Offline security verification challenge' : 'کد امنیتی آفلاین'}
              draggable={false}
              className="w-full max-w-[248px] h-16 object-contain select-none"
            />
          </div>

          <input
            type="text"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder={meta.placeholder}
            inputMode={meta.inputMode}
            autoComplete="off"
            spellCheck={false}
            dir="ltr"
            aria-label={meta.title}
            className={`w-full rounded-lg py-2 px-3 text-xs font-mono tracking-wider text-center transition focus:outline-none ${
              isLight
                ? 'bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600'
                : 'bg-slate-900/80 border border-white/12 text-white placeholder-slate-500 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400'
            }`}
            required={!previewMode}
          />
        </div>
      )}

      {/* Interactive Puzzle Slider Model */}
      {challenge && challenge.kind === 'slider' && challenge.slider && (
        <div className="space-y-2" dir="ltr">
          <div
            ref={trackRef}
            className={`relative w-full max-w-[280px] mx-auto rounded-lg overflow-hidden border select-none ${
              isLight ? 'border-slate-300 bg-slate-200' : 'border-white/15 bg-slate-900'
            }`}
            style={{ aspectRatio: `${challenge.slider.width} / ${challenge.slider.height}` }}
          >
            <img
              src={challenge.slider.backgroundUrl}
              alt={isEn ? 'Puzzle slider verification background' : 'پس‌زمینه پازل امنیتی'}
              draggable={false}
              className="w-full h-full object-cover pointer-events-none select-none block"
            />
            <img
              src={challenge.slider.pieceUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="absolute pointer-events-none select-none"
              style={{
                width: `${((challenge.slider.pieceSize + 8) / challenge.slider.width) * 100}%`,
                top: `${(challenge.slider.pieceY / challenge.slider.height) * 100}%`,
                left: `${(sliderX / challenge.slider.width) * 100}%`,
              }}
            />
          </div>

          <div
            className={`relative h-9 max-w-[280px] mx-auto rounded-lg border flex items-center select-none overflow-hidden ${
              isLight
                ? 'bg-white border-slate-300'
                : 'bg-slate-900/90 border-white/12'
            }`}
          >
            {/* Active fill */}
            <div
              className={`absolute inset-y-0 left-0 transition-colors ${
                sliderTouched
                  ? isLight
                    ? 'bg-indigo-100'
                    : 'bg-cyan-500/20'
                  : 'bg-transparent'
              }`}
              style={{ width: `calc(${sliderPct}% + 18px)` }}
            />

            {/* Hint text */}
            <span
              className={`w-full text-center text-[10px] font-medium pointer-events-none select-none transition-opacity ${
                sliderTouched ? 'opacity-30' : 'opacity-80'
              } ${isLight ? 'text-slate-600' : 'text-slate-400'}`}
            >
              {sliderTouched ? (
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  {isEn ? 'Position ready' : 'موقعیت تنظیم شد'}
                </span>
              ) : isEn ? (
                'Drag slider to align'
              ) : (
                'برای هم‌ترازی به راست بکشید'
              )}
            </span>

            {/* Draggable handle */}
            <button
              type="button"
              onPointerDown={handleThumbPointerDown}
              onKeyDown={handleThumbKeyDown}
              aria-label={isEn ? 'Drag to align puzzle piece' : 'کشیدن برای تنظیم قطعه پازل'}
              aria-valuemin={0}
              aria-valuemax={Math.round(maxSliderX)}
              aria-valuenow={Math.round(sliderX)}
              role="slider"
              className={`absolute top-0.5 bottom-0.5 w-9 rounded-md border flex items-center justify-center shadow-sm cursor-grab active:cursor-grabbing touch-none transition-colors ${
                isDragging
                  ? 'bg-indigo-600 border-indigo-400 text-white'
                  : isLight
                  ? 'bg-slate-900 border-slate-800 text-white hover:bg-indigo-600 hover:border-indigo-600'
                  : 'bg-cyan-500/90 border-cyan-300 text-slate-950 hover:bg-cyan-400'
              }`}
              style={{ left: `calc(${(sliderPct / 100).toFixed(4)} * (100% - 40px) + 2px)` }}
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
