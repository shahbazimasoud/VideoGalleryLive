import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarClock,
  X,
  Loader2,
  Globe,
  Lock,
  ImagePlus,
  Trash2,
  Bell,
  Radio,
  Headphones,
  AlertTriangle,
} from 'lucide-react';
import {
  fetchLiveChannels,
  LiveChannelOption,
  LiveStreamDto,
  LiveStreamKind,
  LiveStreamVisibility,
  scheduleLiveStreamApi,
} from '../../services/liveApi';
import { useScrollLock } from '../../utils/useScrollLock';

interface ScheduleLiveModalProps {
  open: boolean;
  kind: LiveStreamKind;
  isLightMode: boolean;
  isRtl: boolean;
  isEn: boolean;
  defaultCategoryId?: string;
  onClose: () => void;
  onScheduled: (stream: LiveStreamDto) => void;
}

function defaultFutureLocalInput(minutesAhead = 60): string {
  const d = new Date(Date.now() + minutesAhead * 60_000);
  d.setSeconds(0, 0);
  const offsetMs = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
}

function compressCover(file: File, isEn: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      return reject(new Error(isEn ? 'Only JPG, PNG or WebP images are allowed.' : 'فقط تصاویر JPG، PNG یا WebP مجاز است.'));
    }
    if (file.size > 6 * 1024 * 1024) {
      return reject(new Error(isEn ? 'Image must be under 6 MB.' : 'حجم تصویر باید کمتر از ۶ مگابایت باشد.'));
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 960;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const r = Math.min(maxDim / width, maxDim / height);
            width = Math.max(1, Math.round(width * r));
            height = Math.max(1, Math.round(height * r));
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error(isEn ? 'Cannot process image.' : 'پردازش تصویر ممکن نیست.'));
          ctx.drawImage(img, 0, 0, width, height);
          let q = 0.82;
          let out = canvas.toDataURL('image/jpeg', q);
          while (out.length > 235_000 && q > 0.42) {
            q -= 0.1;
            out = canvas.toDataURL('image/jpeg', q);
          }
          resolve(out);
        } catch {
          reject(new Error(isEn ? 'Failed to prepare cover.' : 'خطا در آماده‌سازی کاور.'));
        }
      };
      img.onerror = () => reject(new Error(isEn ? 'Invalid image file.' : 'فایل تصویر نامعتبر است.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error(isEn ? 'Failed to read image.' : 'خطا در خواندن فایل.'));
    reader.readAsDataURL(file);
  });
}

export const ScheduleLiveModal: React.FC<ScheduleLiveModalProps> = ({
  open,
  kind,
  isLightMode,
  isRtl,
  isEn,
  defaultCategoryId,
  onClose,
  onScheduled,
}) => {
  const isPodcast = kind === 'podcast';
  const [channels, setChannels] = useState<LiveChannelOption[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState(() => defaultFutureLocalInput(60));
  const [leadMinutes, setLeadMinutes] = useState(15);
  const [visibility, setVisibility] = useState<LiveStreamVisibility>('public');
  const [showOnHome, setShowOnHome] = useState(true);
  const [allowGuestRequests, setAllowGuestRequests] = useState(true);
  const [coverDataUrl, setCoverDataUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTitle('');
    setDescription('');
    setScheduledLocal(defaultFutureLocalInput(60));
    setLeadMinutes(15);
    setVisibility('public');
    setShowOnHome(true);
    setAllowGuestRequests(true);
    setCoverDataUrl(null);
    setLoadingChannels(true);
    fetchLiveChannels(kind)
      .then((res) => {
        const list = res.channels || [];
        setChannels(list);
        if (defaultCategoryId && list.some((c) => c.id === defaultCategoryId)) {
          setCategoryId(defaultCategoryId);
        } else if (list.length > 0) {
          setCategoryId(list[0].id);
        } else {
          setCategoryId('');
        }
      })
      .catch((err: any) => {
        setError(err?.message || (isEn ? 'Failed to load channels.' : 'خطا در دریافت کانال‌ها.'));
      })
      .finally(() => setLoadingChannels(false));
  }, [defaultCategoryId, isEn, kind, open]);

  useScrollLock(open);

  if (!open || typeof document === 'undefined') return null;

  const handleCoverPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const url = await compressCover(file, isEn);
      setCoverDataUrl(url);
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Cover upload failed.' : 'بارگذاری کاور ناموفق بود.'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError(isEn ? 'Title is required.' : 'عنوان پخش الزامی است.');
      return;
    }
    if (!categoryId) {
      setError(isEn ? 'Please choose a channel.' : 'لطفاً یک کانال انتخاب کنید.');
      return;
    }
    const ms = new Date(scheduledLocal).getTime();
    if (!Number.isFinite(ms) || ms < Date.now() + 60_000) {
      setError(
        isEn
          ? 'Please pick a future date and time (at least 1 minute ahead).'
          : 'لطفاً تاریخ و ساعتی در آینده (حداقل ۱ دقیقه بعد) انتخاب کنید.'
      );
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await scheduleLiveStreamApi({
        streamKind: kind,
        title: title.trim(),
        description: description.trim(),
        categoryId,
        visibility,
        showOnHome,
        ...(isPodcast ? { allowGuestRequests } : {}),
        previewImageDataUrl: coverDataUrl,
        scheduledFor: new Date(ms).toISOString(),
        reminderLeadMinutes: leadMinutes,
      });
      onScheduled(res.stream);
      onClose();
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Failed to schedule broadcast.' : 'خطا در زمان‌بندی پخش زنده.'));
    } finally {
      setSaving(false);
    }
  };

  const surfaceCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#10131c] border-white/10 text-zinc-100';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-violet-500'
    : 'bg-slate-950/70 border-white/15 text-white focus:border-violet-500';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  return createPortal(
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[10600] flex items-center justify-center p-3 bg-black/75 backdrop-blur-sm overscroll-contain"
    >
      <div className={`w-full max-w-lg rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[92vh] ${surfaceCls}`}>
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${
            isLightMode ? 'border-slate-200 bg-slate-50/70' : 'border-white/10 bg-white/[0.02]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl text-white flex items-center justify-center ${
                isPodcast ? 'bg-violet-600' : 'bg-rose-600'
              }`}
            >
              <CalendarClock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold">
                {isPodcast
                  ? isEn
                    ? 'Schedule Live Podcast'
                    : 'زمان‌بندی پخش زنده پادکست'
                  : isEn
                  ? 'Schedule Video Live'
                  : 'زمان‌بندی پخش زنده ویدیویی'}
              </h2>
              <p className={`text-[11px] ${mutedText}`}>
                {isEn
                  ? 'Viewers see a countdown card and can enable Web Push reminders'
                  : 'کارت «به‌زودی» با شمارش معکوس و دکمه «یادآوری کن» در صفحه اصلی نمایش داده می‌شود'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ${
              isLightMode ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-white/10 text-zinc-300'
            }`}
            aria-label={isEn ? 'Close' : 'بستن'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 overflow-y-auto overscroll-contain space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className={`text-xs font-semibold block ${mutedText}`}>
              {isEn ? 'Broadcast Title' : 'عنوان برنامه'} *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={140}
              placeholder={
                isPodcast
                  ? isEn ? 'e.g. Friday Tech Talk Live' : 'مثلاً: گفت‌وگوی زنده جمعه شب'
                  : isEn ? 'e.g. Live Product Launch' : 'مثلاً: وبینار معرفی محصول'
              }
              className={`w-full h-10 px-3.5 rounded-xl border text-xs sm:text-sm focus:outline-none ${inputCls}`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className={`text-xs font-semibold block ${mutedText}`}>
                {isEn ? 'Channel' : 'کانال'} *
              </label>
              {loadingChannels ? (
                <div className={`h-10 rounded-xl border px-3 flex items-center gap-2 text-xs ${inputCls}`}>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{isEn ? 'Loading...' : 'در حال بارگذاری...'}</span>
                </div>
              ) : (
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                >
                  {channels.length === 0 ? (
                    <option value="">{isEn ? 'No allowed channels' : 'کانال مجازی وجود ندارد'}</option>
                  ) : (
                    channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))
                  )}
                </select>
              )}
            </div>

            <div className="space-y-1.5">
              <label className={`text-xs font-semibold block ${mutedText}`}>
                {isEn ? 'Visibility' : 'سطح دسترسی'}
              </label>
              <div className={`grid grid-cols-2 p-1 rounded-xl border ${isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.03] border-white/10'}`}>
                <button
                  type="button"
                  onClick={() => setVisibility('public')}
                  className={`h-8 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
                    visibility === 'public'
                      ? isPodcast ? 'bg-violet-600 text-white' : 'bg-rose-600 text-white'
                      : mutedText
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Public' : 'عمومی'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVisibility('internal')}
                  className={`h-8 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
                    visibility === 'internal' ? 'bg-amber-600 text-white' : mutedText
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Internal' : 'داخلی'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className={`text-xs font-semibold block ${mutedText}`}>
                {isEn ? 'Start Date & Time' : 'تاریخ و ساعت شروع'} *
              </label>
              <input
                type="datetime-local"
                dir="ltr"
                value={scheduledLocal}
                min={defaultFutureLocalInput(2)}
                onChange={(e) => setScheduledLocal(e.target.value)}
                className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
              />
            </div>

            <div className="space-y-1.5">
              <label className={`text-xs font-semibold flex items-center gap-1 ${mutedText}`}>
                <Bell className="w-3.5 h-3.5" />
                <span>{isEn ? 'Notify Before Start' : 'زمان ارسال اعلان یادآوری'}</span>
              </label>
              <select
                value={leadMinutes}
                onChange={(e) => setLeadMinutes(Number(e.target.value))}
                className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
              >
                <option value={5}>{isEn ? '5 minutes before' : '۵ دقیقه قبل از شروع'}</option>
                <option value={15}>{isEn ? '15 minutes before' : '۱۵ دقیقه قبل از شروع'}</option>
                <option value={30}>{isEn ? '30 minutes before' : '۳۰ دقیقه قبل از شروع'}</option>
                <option value={60}>{isEn ? '1 hour before' : '۱ ساعت قبل از شروع'}</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className={`text-xs font-semibold block ${mutedText}`}>
              {isEn ? 'Description (Optional)' : 'توضیحات (اختیاری)'}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
              placeholder={isEn ? 'What will you cover in this upcoming session?' : 'موضوع یا برنامه این پخش زنده آینده...'}
              className={`w-full p-3 rounded-xl border text-xs focus:outline-none resize-none ${inputCls}`}
            />
          </div>

          {/* Cover & Homepage toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {coverDataUrl ? (
                <div className="relative w-16 h-11 rounded-lg overflow-hidden border border-white/15">
                  <img src={coverDataUrl} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setCoverDataUrl(null)}
                    className="absolute top-0.5 end-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${inputCls}`}
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{coverDataUrl ? (isEn ? 'Change Cover' : 'تغییر کاور') : isEn ? 'Add Cover' : 'تصویر کاور'}</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => void handleCoverPick(e)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={showOnHome}
                  onChange={(e) => setShowOnHome(e.target.checked)}
                  className={`w-4 h-4 rounded ${isPodcast ? 'accent-violet-600' : 'accent-rose-600'}`}
                />
                <span>{isEn ? 'Show on Homepage' : 'نمایش در صفحه اصلی'}</span>
              </label>
              {isPodcast && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowGuestRequests}
                    onChange={(e) => setAllowGuestRequests(e.target.checked)}
                    className="w-4 h-4 rounded accent-violet-600"
                  />
                  <span>{isEn ? 'Allow Guest Mic Requests' : 'مجوز درخواست میکروفون'}</span>
                </label>
              )}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${inputCls}`}
            >
              {isEn ? 'Cancel' : 'انصراف'}
            </button>
            <button
              type="submit"
              disabled={saving || channels.length === 0 || !title.trim()}
              className={`inline-flex items-center gap-2 px-5 py-2 rounded-xl text-white text-xs font-bold shadow cursor-pointer disabled:opacity-50 ${
                isPodcast ? 'bg-violet-600 hover:bg-violet-500' : 'bg-rose-600 hover:bg-rose-500'
              }`}
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPodcast ? (
                <Headphones className="w-4 h-4" />
              ) : (
                <Radio className="w-4 h-4" />
              )}
              <span>{isEn ? 'Save Schedule' : 'ثبت زمان‌بندی'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
