import React, { useCallback, useEffect, useState } from 'react';
import {
  HardDrive,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Save,
  Headphones,
  Globe,
  RefreshCw,
  SlidersHorizontal,
  ShieldCheck,
} from 'lucide-react';
import {
  PodcastSettingsDto,
  PodcastStorageHealth,
  fetchPodcastSettings,
  savePodcastSettings,
  testPodcastStoragePath,
} from '../../services/podcastApi';
import { formatFileSize } from '../../services/galleryApi';
import { useLanguage } from '../../i18n';
import { AppToast, AppToastMessage } from '../common/AppToast';

interface PodcastSettingsViewProps {
  isLightMode: boolean;
  onOpenPodcasts?: () => void;
  onOpenPublicGallery?: () => void;
}

export const PodcastSettingsView: React.FC<PodcastSettingsViewProps> = ({
  isLightMode,
  onOpenPodcasts,
  onOpenPublicGallery,
}) => {
  const { isRtl, isEn } = useLanguage();
  const [form, setForm] = useState<PodcastSettingsDto | null>(null);
  const [extInput, setExtInput] = useState('');
  const [health, setHealth] = useState<PodcastStorageHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [testingPath, setTestingPath] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<AppToastMessage | null>(null);

  const showToast = (type: AppToastMessage['type'], text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback((p) => (p?.text === text ? null : p)), 4500);
  };

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchPodcastSettings();
      setForm(res.settings);
      setExtInput((res.settings.allowedExtensions || []).join(', '));
      setHealth(res.health);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to load podcast settings.' : 'خطا در خواندن تنظیمات پادکست'),
      });
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleTestPath = async (createIfMissing = false) => {
    if (!form?.storagePath?.trim()) {
      showToast('error', isEn ? 'Enter a directory path first.' : 'ابتدا مسیر پوشه روی سرور را وارد کنید.');
      return;
    }
    setTestingPath(true);
    try {
      const res = await testPodcastStoragePath(form.storagePath, createIfMissing);
      setHealth(res.result);
      if (res.result.writable) {
        showToast(
          'success',
          res.result.created
            ? isEn ? 'Directory created and writable.' : 'پوشه پادکست ایجاد شد و دسترسی نوشتن تایید شد.'
            : isEn ? 'Directory exists and writable.' : 'مسیر موجود است و دسترسی خواندن و نوشتن تایید شد.'
        );
      } else if (res.result.error) {
        showToast('error', res.result.error);
      }
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Path check failed.' : 'خطا در بررسی مسیر'));
    } finally {
      setTestingPath(false);
    }
  };

  const handleSave = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const allowedExtensions = extInput
        .split(/[,،\s]+/)
        .map((e) => e.replace(/^\./, '').toLowerCase().trim())
        .filter(Boolean);
      const res = await savePodcastSettings({ ...form, allowedExtensions });
      setForm(res.settings);
      setExtInput((res.settings.allowedExtensions || []).join(', '));
      setHealth(res.health);
      showToast('success', isEn ? 'Podcast settings saved.' : 'تنظیمات پادکست و مسیر ذخیره‌سازی سرور ذخیره شد.');
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to save settings.' : 'خطا در ذخیره تنظیمات'));
    } finally {
      setSaving(false);
    }
  };

  const surfaceCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#0e121a] border-white/10 text-slate-100';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-fuchsia-600'
    : 'bg-slate-950/60 border-white/10 text-slate-100 focus:border-fuchsia-500';
  const mutedCls = isLightMode ? 'text-slate-600' : 'text-slate-400';

  const diskPercent =
    health?.diskTotalBytes && health.diskTotalBytes > 0
      ? Math.min(100, Math.round(((health.diskUsedBytes || 0) / health.diskTotalBytes) * 100))
      : 0;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6 max-w-7xl mx-auto px-2 sm:px-4 py-3 pb-28 animate-fadeIn">
      <AppToast toast={feedback} onDismiss={() => setFeedback(null)} isLightMode={isLightMode} isRtl={isRtl} />

      {/* Header Card */}
      <div
        className={`flex flex-col gap-3 p-4 sm:p-5 rounded-2xl border shadow-xl backdrop-blur-xl ${
          isLightMode
            ? 'bg-gradient-to-r from-white via-fuchsia-50/70 to-rose-50/40 border-slate-200'
            : 'bg-gradient-to-r from-slate-900/90 via-fuchsia-950/40 to-slate-900/90 border-white/10'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="p-3 rounded-2xl bg-gradient-to-tr from-fuchsia-600 to-rose-500 text-white shadow-lg shadow-fuchsia-600/35 shrink-0">
            <SlidersHorizontal className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-base sm:text-lg font-bold tracking-tight">
              {isEn ? 'Podcast Settings' : 'تنظیمات پادکست'}
            </h1>
            <p className={`text-xs mt-1 max-w-3xl leading-relaxed ${mutedCls}`}>
              {isEn
                ? 'Configure the server audio storage directory, upload size limits, supported audio formats, and homepage podcast section display.'
                : 'مدیریت مسیر پیش‌فرض ذخیره‌سازی فایل‌های صوتی و کاورها روی سرور، سقف حجم آپلود، فرمت‌های مجاز و تنظیمات نمایش بخش پادکست در صفحه اصلی.'}
            </p>
          </div>
        </div>

        <div className={`flex flex-wrap items-center gap-2 pt-3 border-t ${isLightMode ? 'border-slate-200/80' : 'border-white/10'}`}>
          {onOpenPublicGallery && (
            <button
              type="button"
              onClick={onOpenPublicGallery}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
                isLightMode ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50' : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isEn ? 'Public Portal' : 'صفحه عمومی'}</span>
            </button>
          )}
          {onOpenPodcasts && (
            <button
              type="button"
              onClick={onOpenPodcasts}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
                isLightMode ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50' : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" />
              <span>{isEn ? 'Manage Podcasts' : 'مدیریت پادکست‌ها'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadSettings()}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
              isLightMode ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50' : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className={`rounded-2xl border p-12 flex items-center justify-center gap-2 text-xs ${surfaceCls}`}>
          <Loader2 className="w-5 h-5 animate-spin text-fuchsia-500" />
          <span>{isEn ? 'Loading settings...' : 'در حال بارگذاری تنظیمات پادکست...'}</span>
        </div>
      ) : form ? (
        <div className="space-y-6">
          {/* Card 1: Storage Path */}
          <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 shadow-lg ${surfaceCls}`}>
            <div className="flex items-start gap-3">
              <div className={`p-2.5 rounded-xl border shrink-0 ${isLightMode ? 'bg-fuchsia-50 border-fuchsia-200 text-fuchsia-700' : 'bg-fuchsia-500/10 border-fuchsia-500/30 text-fuchsia-300'}`}>
                <HardDrive className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {isEn ? 'Server Audio & Cover Storage Path' : 'مسیر ذخیره‌سازی فایل‌های صوتی و کاور روی سرور'}
                </h2>
                <p className={`text-xs mt-1 ${mutedCls}`}>
                  {isEn
                    ? 'Audio episodes are stored in show folders and covers inside a covers/ subfolder under this directory.'
                    : 'فایل‌های صوتی در پوشه هر کانال و تصاویر کاور در زیرپوشه covers داخل این مسیر ذخیره می‌شوند.'}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                dir="ltr"
                value={form.storagePath || ''}
                onChange={(e) => setForm({ ...form, storagePath: e.target.value })}
                className={`flex-1 px-3.5 py-2.5 rounded-xl border text-xs font-mono outline-none ${inputCls}`}
              />
              <button
                type="button"
                disabled={testingPath}
                onClick={() => void handleTestPath(false)}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold border transition cursor-pointer whitespace-nowrap ${
                  isLightMode ? 'bg-slate-50 border-slate-300 hover:bg-slate-100' : 'bg-white/5 border-white/15 hover:bg-white/10'
                }`}
              >
                {testingPath ? <Loader2 className="w-4 h-4 animate-spin" /> : isEn ? 'Test Path' : 'بررسی مسیر'}
              </button>
              <button
                type="button"
                disabled={testingPath}
                onClick={() => void handleTestPath(true)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-fuchsia-600 hover:bg-fuchsia-500 text-white transition cursor-pointer whitespace-nowrap"
              >
                {isEn ? 'Create & Verify' : 'ایجاد و تایید'}
              </button>
            </div>

            {health && (
              <div className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                health.writable
                  ? isLightMode ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : isLightMode ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}>
                <div className="flex items-center gap-2 font-semibold">
                  {health.writable ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                  <span>{health.writable ? (isEn ? 'Path is ready and writable' : 'مسیر فعال و قابل نوشتن است') : health.error || (isEn ? 'Path issue' : 'خطا در مسیر')}</span>
                </div>
                {health.diskTotalBytes ? (
                  <div className="space-y-1">
                    <div className="flex justify-between font-mono text-[11px] opacity-85">
                      <span>{isEn ? 'Used' : 'فضای مصرف‌شده'}: {formatFileSize(health.diskUsedBytes || 0)}</span>
                      <span>{isEn ? 'Free' : 'آزاد'}: {formatFileSize(health.diskFreeBytes || 0)}</span>
                    </div>
                    <div className="h-2 rounded-full bg-black/15 overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${diskPercent}%` }} />
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {/* Card 2: Upload Policies */}
          <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 shadow-lg ${surfaceCls}`}>
            <div className="flex items-start gap-3">
              <div className={`p-2.5 rounded-xl border shrink-0 ${isLightMode ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300'}`}>
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {isEn ? 'Upload Limits & Audio Formats' : 'محدودیت حجم و فرمت‌های مجاز صوتی'}
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">{isEn ? 'Max File Size (MB)' : 'حداکثر حجم فایل (مگابایت)'}</label>
                <input
                  type="number"
                  min={5}
                  max={4096}
                  value={form.maxFileSizeMb || 512}
                  onChange={(e) => setForm({ ...form, maxFileSizeMb: Number(e.target.value) })}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">{isEn ? 'Allowed Audio Extensions' : 'فرمت‌های مجاز صوتی'}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={extInput}
                  onChange={(e) => setExtInput(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
                />
              </div>
            </div>
          </div>

          {/* Card 3: Homepage Section Settings */}
          <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 shadow-lg ${surfaceCls}`}>
            <div className="flex items-start gap-3">
              <div className={`p-2.5 rounded-xl border shrink-0 ${isLightMode ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {isEn ? 'Public Podcast Section Settings' : 'تنظیمات بخش عمومی پادکست‌ها در صفحه اصلی'}
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">{isEn ? 'Section Title' : 'عنوان بخش پادکست‌ها'}</label>
                <input
                  type="text"
                  maxLength={120}
                  value={form.publicSectionTitle}
                  onChange={(e) => setForm({ ...form, publicSectionTitle: e.target.value })}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs outline-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">{isEn ? 'Section Subtitle' : 'توضیح کوتاه بخش پادکست‌ها'}</label>
                <input
                  type="text"
                  maxLength={300}
                  value={form.publicSectionSubtitle}
                  onChange={(e) => setForm({ ...form, publicSectionSubtitle: e.target.value })}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs outline-none ${inputCls}`}
                />
              </div>
            </div>

            <div className="space-y-3 pt-1 text-xs">
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.publicPodcastEnabled}
                  onChange={(e) => setForm({ ...form, publicPodcastEnabled: e.target.checked })}
                />
                <span>
                  {isEn
                    ? 'Show corporate podcasts section on the public homepage'
                    : 'نمایش بخش پادکست‌های سازمانی در صفحه اصلی سایت'}
                </span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.allowAnonymousDownload}
                  onChange={(e) => setForm({ ...form, allowAnonymousDownload: e.target.checked })}
                />
                <span>
                  {isEn
                    ? 'Allow guests (unauthenticated visitors) to download podcast audio files'
                    : 'اجازه دانلود فایل‌های صوتی پادکست به کاربران مهمان (بدون ورود)'}
                </span>
              </label>
            </div>

            <div className={`flex justify-end pt-4 border-t ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-fuchsia-600 to-rose-600 hover:brightness-110 text-white transition cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{isEn ? 'Save Podcast Settings' : 'ذخیره تنظیمات پادکست'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
