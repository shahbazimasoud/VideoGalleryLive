import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flag, Send, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { ModalHeaderControls } from '../common/ModalHeaderControls';
import {
  submitPodcastReport,
  PODCAST_REPORT_REASON_META,
  PodcastReportReason,
} from '../../services/podcastApi';
import { useScrollLock } from '../../utils/useScrollLock';

interface ReportPodcastModalProps {
  open: boolean;
  episodeId: string;
  episodeTitle: string;
  isEn?: boolean;
  isRtl?: boolean;
  isLightMode?: boolean;
  onClose: () => void;
  onSubmitted?: () => void;
}

const REASON_OPTIONS = Object.keys(PODCAST_REPORT_REASON_META) as PodcastReportReason[];

export const ReportPodcastModal: React.FC<ReportPodcastModalProps> = ({
  open,
  episodeId,
  episodeTitle,
  isEn = false,
  isRtl = true,
  isLightMode = false,
  onClose,
  onSubmitted,
}) => {
  const [reason, setReason] = useState<PodcastReportReason>('broken_playback');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('broken_playback');
      setError(null);
      setSubmitted(false);
    }
  }, [open, episodeId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  useScrollLock(open);

  if (!open || typeof document === 'undefined') return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await submitPodcastReport(episodeId, { reason });
      setSubmitted(true);
      try {
        window.dispatchEvent(new CustomEvent('vg-podcast-reports-changed'));
      } catch {}
      onSubmitted?.();
      window.setTimeout(() => {
        onClose();
      }, 1100);
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Failed to submit report.' : 'خطا در ثبت گزارش پادکست'));
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[14000] flex items-center justify-center p-4 pb-16 bg-black/70 backdrop-blur-sm overflow-y-auto overscroll-contain"
      dir={isRtl ? 'rtl' : 'ltr'}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className={`w-full max-w-lg max-h-[92vh] overflow-y-auto overscroll-contain rounded-2xl border shadow-2xl ${
          isLightMode
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-[#101522] border-white/10 text-slate-100'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`flex items-center justify-between gap-3 px-5 py-4 border-b ${
            isLightMode ? 'border-slate-200 bg-slate-50/80' : 'border-white/10 bg-white/[0.03]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
              <Flag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">
                {isEn ? 'Report Podcast Episode' : 'گزارش مشکل یا تخلف پادکست'}
              </h3>
              <p className={`text-[11px] truncate ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {episodeTitle}
              </p>
            </div>
          </div>
          <ModalHeaderControls onClose={onClose} isLightMode={isLightMode} isEn={isEn} />
        </div>

        {submitted ? (
          <div className="p-8 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
            <div className="text-sm font-bold">
              {isEn ? 'Report submitted successfully' : 'گزارش شما با موفقیت ثبت شد'}
            </div>
            <p className={`text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isEn
                ? 'The podcast manager and super admin will review your report shortly.'
                : 'مدیر مربوطه و مدیرکل گزارش شما را در بخش گزارش‌های پادکست‌ها بررسی خواهند کرد.'}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <div className="space-y-2.5">
              <label className={`block text-xs font-semibold ${isLightMode ? 'text-slate-700' : 'text-slate-200'}`}>
                {isEn ? 'Select a reason for your report' : 'علت گزارش را انتخاب کنید'}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {REASON_OPTIONS.map((key) => {
                  const selected = reason === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setReason(key)}
                      className={`px-3 py-2.5 rounded-xl border text-xs font-medium text-start transition cursor-pointer ${
                        selected
                          ? isLightMode
                            ? 'bg-rose-50 border-rose-500 text-rose-700'
                            : 'bg-rose-500/15 border-rose-400/70 text-rose-200'
                          : isLightMode
                          ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      {isEn ? PODCAST_REPORT_REASON_META[key].en : PODCAST_REPORT_REASON_META[key].fa}
                    </button>
                  );
                })}
              </div>
              <p className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn
                  ? 'No text message is needed—simply pick one reason and submit.'
                  : 'نیازی به نوشتن متن نیست؛ فقط یکی از علت‌های بالا را انتخاب و گزارش را ثبت کنید.'}
              </p>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-inherit">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className={`px-4 py-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
                  isLightMode
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                }`}
              >
                {isEn ? 'Cancel' : 'انصراف'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-semibold transition cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{isEn ? 'Submit Report' : 'ثبت گزارش'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
};
