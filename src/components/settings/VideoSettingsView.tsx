import React, { useState, useEffect, useCallback } from 'react';
import {
  HardDrive,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Save,
  Film,
  Globe,
  RefreshCw,
  SlidersHorizontal,
  ShieldCheck,
} from 'lucide-react';
import { VideoGallerySettings } from '../../types';
import {
  StoragePathTestResult,
  fetchGallerySettings,
  formatFileSize,
  saveGallerySettings,
  testGalleryStoragePath,
} from '../../services/galleryApi';
import { useLanguage } from '../../i18n';
import { FieldInfoTooltip } from '../common/FieldInfoTooltip';
import { AppToast, AppToastMessage } from '../common/AppToast';

interface VideoSettingsViewProps {
  isLightMode: boolean;
  onOpenGallery?: () => void;
  onOpenPublicGallery?: () => void;
}

export const VideoSettingsView: React.FC<VideoSettingsViewProps> = ({
  isLightMode,
  onOpenGallery,
  onOpenPublicGallery,
}) => {
  const { isRtl, isEn } = useLanguage();

  const [settingsForm, setSettingsForm] = useState<VideoGallerySettings | null>(null);
  const [extInput, setExtInput] = useState('');
  const [pathHealth, setPathHealth] = useState<StoragePathTestResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [testingPath, setTestingPath] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [feedback, setFeedback] = useState<AppToastMessage | null>(null);

  const showToast = (type: AppToastMessage['type'], text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback((prev) => (prev?.text === text ? null : prev)), 4500);
  };

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchGallerySettings();
      setSettingsForm(res.settings);
      setExtInput((res.settings.allowedExtensions || []).join(', '));
      setPathHealth(res.health);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to load video settings.' : 'خطا در خواندن تنظیمات ویدیو'),
      });
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleTestPath = async (createIfMissing = false) => {
    if (!settingsForm?.storagePath?.trim()) {
      showToast('error', isEn ? 'Enter a server directory path first.' : 'ابتدا مسیر پوشه روی سرور را وارد کنید.');
      return;
    }
    setTestingPath(true);
    try {
      const res = await testGalleryStoragePath(settingsForm.storagePath, createIfMissing);
      setPathHealth(res.result);
      if (res.result.writable) {
        showToast(
          'success',
          res.result.created
            ? isEn
              ? 'Directory created and write access verified.'
              : 'پوشه با موفقیت روی سرور ایجاد شد و دسترسی نوشتن تایید شد.'
            : isEn
            ? 'Directory exists and write access verified.'
            : 'مسیر موجود است و دسترسی خواندن و نوشتن تایید شد.'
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

  const handleSaveSettings = async () => {
    if (!settingsForm) return;
    setSavingSettings(true);
    try {
      const allowedExtensions = extInput
        .split(/[,،\s]+/)
        .map((e) => e.replace(/^\./, '').toLowerCase().trim())
        .filter(Boolean);
      const res = await saveGallerySettings({
        ...settingsForm,
        allowedExtensions,
      });
      setSettingsForm(res.settings);
      setExtInput((res.settings.allowedExtensions || []).join(', '));
      setPathHealth(res.health);
      showToast(
        'success',
        isEn ? 'Video gallery settings saved.' : 'تمام تنظیمات ویدیو و مسیر ذخیره‌سازی سرور ذخیره شد.'
      );
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to save settings.' : 'خطا در ذخیره تنظیمات'));
    } finally {
      setSavingSettings(false);
    }
  };

  const surfaceCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#0e121a] border-white/10 text-slate-100';

  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-blue-600'
    : 'bg-slate-950/60 border-white/10 text-slate-100 focus:border-blue-500';

  const diskPercent =
    pathHealth?.diskTotalBytes && pathHealth.diskTotalBytes > 0
      ? Math.min(100, Math.round(((pathHealth.diskUsedBytes || 0) / pathHealth.diskTotalBytes) * 100))
      : 0;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6 max-w-7xl mx-auto px-2 sm:px-4 py-3 animate-fadeIn">
      {/* Boxed Header Card (Rule 23: Full-width Header on Top, Controls Underneath) */}
      <div
        className={`flex flex-col gap-3 p-4 sm:p-5 rounded-2xl border shadow-xl backdrop-blur-xl ${
          isLightMode
            ? 'bg-gradient-to-r from-white via-blue-50/70 to-slate-50 border-slate-200'
            : 'bg-gradient-to-r from-slate-900/90 via-blue-950/40 to-slate-900/90 border-white/10'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0 w-full">
          <div className="p-3 rounded-2xl bg-gradient-to-tr from-blue-600 to-cyan-500 text-white shadow-[0_0_20px_rgba(37,99,235,0.45)] border border-white/20 shrink-0">
            <SlidersHorizontal className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className={`text-base sm:text-lg font-bold tracking-tight ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                {isEn ? 'Video Settings' : 'تنظیمات ویدیو'}
              </h1>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                  isLightMode
                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                    : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                }`}
              >
                {isEn ? 'Storage & Portal' : 'ذخیره‌سازی و پورتال'}
              </span>
            </div>
            <p className={`text-xs mt-1 max-w-3xl leading-relaxed ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
              {isEn
                ? 'Manage the default server storage directory, upload size limits, allowed formats, and public video portal options.'
                : 'مدیریت مسیر پیش‌فرض ذخیره‌سازی روی سرور، سقف حجم فایل، فرمت‌های مجاز و تنظیمات نمایش صفحه عمومی گالری ویدیو.'}
            </p>
          </div>
        </div>

        <div className={`flex flex-wrap items-center gap-2 pt-3 border-t ${isLightMode ? 'border-slate-200/80' : 'border-white/10'}`}>
          {onOpenPublicGallery && (
            <button
              type="button"
              onClick={onOpenPublicGallery}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer whitespace-nowrap ${
                isLightMode
                  ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                  : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isEn ? 'Public Gallery' : 'صفحه عمومی'}</span>
            </button>
          )}
          {onOpenGallery && (
            <button
              type="button"
              onClick={onOpenGallery}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer whitespace-nowrap ${
                isLightMode
                  ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                  : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>{isEn ? 'Manage Videos' : 'مدیریت گالری'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadSettings()}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer whitespace-nowrap ${
              isLightMode
                ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                : 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
            }`}
            title={isEn ? 'Refresh' : 'بروزرسانی'}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Refresh' : 'بروزرسانی'}</span>
          </button>
        </div>
      </div>

      {/* Portal Floating Toast Notification */}
      <AppToast
        toast={feedback}
        isLightMode={isLightMode}
        isRtl={isRtl}
        onDismiss={() => setFeedback(null)}
      />

      {loading && !settingsForm ? (
        <div className={`rounded-2xl border p-12 flex items-center justify-center gap-2 text-xs ${surfaceCls}`}>
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{isEn ? 'Loading video settings...' : 'در حال بارگذاری تنظیمات ویدیو...'}</span>
        </div>
      ) : settingsForm ? (
        <div className="space-y-6">
          {/* Card 1: Server Storage Path & Disk Health */}
          <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 shadow-lg ${surfaceCls}`}>
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-xl border shrink-0 ${
                  isLightMode
                    ? 'bg-blue-50 border-blue-200 text-blue-700'
                    : 'bg-blue-500/10 border-blue-500/30 text-blue-300'
                }`}
              >
                <HardDrive className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {isEn ? 'Default Server Storage Directory' : 'مسیر پیش‌فرض ذخیره‌سازی ویدیوها روی سرور'}
                </h2>
                <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                  {isEn
                    ? 'All categories and sub-categories are automatically created as nested folders inside this directory.'
                    : 'تمام دسته‌بندی‌ها و زیر دسته‌بندی‌ها به‌صورت خودکار به‌عنوان زیرپوشه داخل این مسیر ساخته و مدیریت می‌شوند.'}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <label className="flex items-center gap-1.5 text-xs font-semibold">
                <span>{isEn ? 'Server Storage Path' : 'مسیر پوشه روی سرور'}</span>
                <FieldInfoTooltip
                  title={isEn ? 'Server Storage Path' : 'مسیر پوشه روی سرور'}
                  whatIsIt={
                    isEn
                      ? 'Absolute root directory on the Linux server where uploaded video files and thumbnails are saved.'
                      : 'مسیر مطلق پوشه اصلی روی سرور لینوکس که تمام فایل‌های ویدیو و کاورها درون آن ذخیره می‌شوند.'
                  }
                  whyNeeded={
                    isEn
                      ? 'All categories and sub-categories are created as nested subfolders inside this root path.'
                      : 'تمام دسته‌بندی‌ها و زیر دسته‌بندی‌ها به‌صورت خودکار به‌عنوان زیرپوشه داخل این مسیر ایجاد می‌شوند.'
                  }
                  example={isEn ? '/mnt/corporate-videos' : '/mnt/corporate-videos یا /data/video_gallery'}
                  isLightMode={isLightMode}
                  isEn={isEn}
                />
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  dir="ltr"
                  value={settingsForm.storagePath || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, storagePath: e.target.value })}
                  placeholder="/mnt/corporate-videos"
                  className={`flex-1 px-3.5 py-2.5 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
                />
                <button
                  type="button"
                  disabled={testingPath}
                  onClick={() => void handleTestPath(false)}
                  className={`px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 ${
                    isLightMode ? 'border-slate-300 hover:bg-slate-50' : 'border-white/15 hover:bg-white/10'
                  }`}
                >
                  {testingPath ? (
                    <Loader2 className="w-4 h-4 animate-spin inline" />
                  ) : isEn ? (
                    'Test Path'
                  ) : (
                    'بررسی مسیر'
                  )}
                </button>
                <button
                  type="button"
                  disabled={testingPath}
                  onClick={() => void handleTestPath(true)}
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-white cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isEn ? 'Create if Missing' : 'ایجاد پوشه و تست نوشتن'}
                </button>
              </div>

              {pathHealth && (
                <div
                  className={`mt-2 p-4 rounded-xl border text-xs space-y-2 ${
                    pathHealth.writable
                      ? isLightMode
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                      : isLightMode
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {pathHealth.writable ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {pathHealth.writable
                        ? isEn
                          ? 'Storage directory is ready and writable'
                          : 'مسیر فعال است و دسترسی خواندن و نوشتن برقرار است'
                        : pathHealth.error || (isEn ? 'Directory not writable' : 'دسترسی نوشتن تایید نشد')}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] opacity-85 break-all" dir="ltr">
                    {pathHealth.resolvedPath}
                  </div>
                  {pathHealth.diskTotalBytes ? (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums font-mono">
                        <span>
                          {isEn ? 'Free:' : 'فضای آزاد:'} {formatFileSize(pathHealth.diskFreeBytes || 0)}
                        </span>
                        <span>
                          {isEn ? 'Gallery files:' : 'مصرف گالری:'}{' '}
                          {formatFileSize(pathHealth.usedByGalleryBytes || 0)} ({pathHealth.fileCount || 0}{' '}
                          {isEn ? 'files' : 'فایل'})
                        </span>
                        <span>
                          {isEn ? 'Total:' : 'کل دیسک:'} {formatFileSize(pathHealth.diskTotalBytes)} ({diskPercent}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-black/20 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            diskPercent >= 90 ? 'bg-rose-500' : diskPercent >= 75 ? 'bg-amber-500' : 'bg-emerald-500'
                          }`}
                          style={{ width: `${diskPercent}%` }}
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Upload Limits & Formats */}
          <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 shadow-lg ${surfaceCls}`}>
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-xl border shrink-0 ${
                  isLightMode
                    ? 'bg-cyan-50 border-cyan-200 text-cyan-700'
                    : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
                }`}
              >
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {isEn ? 'Upload Limits & Allowed Formats' : 'محدودیت آپلود و فرمت‌های مجاز'}
                </h2>
                <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                  {isEn
                    ? 'Set the maximum file size per video and accepted container extensions.'
                    : 'حداکثر حجم مجاز برای هر ویدیو و پسوندهای مجاز جهت آپلود روی سرور را مشخص کنید.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold">
                  <span>{isEn ? 'Max Video File Size (MB)' : 'حداکثر حجم هر ویدیو (مگابایت)'}</span>
                  <FieldInfoTooltip
                    title={isEn ? 'Max Video File Size' : 'حداکثر حجم هر ویدیو'}
                    whatIsIt={
                      isEn
                        ? 'Upper size limit enforced per uploaded video file.'
                        : 'سقف مجاز حجم برای آپلود هر فایل ویدیویی روی سرور.'
                    }
                    whyNeeded={
                      isEn
                        ? 'Prevents accidental saturation of disk storage or long stuck uploads.'
                        : 'از پر شدن ناگهانی فضای دیسک سرور و آپلود فایل‌های بیش‌ازحد سنگین جلوگیری می‌کند.'
                    }
                    example={isEn ? '2048 MB (2 GB)' : '2048 مگابایت (۲ گیگابایت)'}
                    isLightMode={isLightMode}
                    isEn={isEn}
                  />
                </label>
                <input
                  type="number"
                  min={10}
                  max={20480}
                  value={settingsForm.maxFileSizeMb || 2048}
                  onChange={(e) => setSettingsForm({ ...settingsForm, maxFileSizeMb: Number(e.target.value) })}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold">
                  <span>{isEn ? 'Allowed Extensions (comma separated)' : 'فرمت‌های مجاز (با ویرگول جدا کنید)'}</span>
                  <FieldInfoTooltip
                    title={isEn ? 'Allowed Extensions' : 'فرمت‌های مجاز'}
                    whatIsIt={
                      isEn
                        ? 'Whitelist of accepted video container file extensions.'
                        : 'فهرست پسوندهای مجاز فایل‌های ویدیویی برای آپلود.'
                    }
                    whyNeeded={
                      isEn
                        ? 'Blocks unsupported or potentially unsafe files and ensures reliable browser playback.'
                        : 'از آپلود فایل‌های غیرپشتیبانی‌شده یا غیرمجاز جلوگیری کرده و پخش صحیح در مرورگر را تضمین می‌کند.'
                    }
                    example="mp4, webm, mov, m4v, ogg, mkv"
                    isLightMode={isLightMode}
                    isEn={isEn}
                  />
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={extInput}
                  onChange={(e) => setExtInput(e.target.value)}
                  placeholder="mp4, webm, mov, m4v, ogg, mkv"
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
                />
              </div>
            </div>
          </div>

          {/* Card 3: Public Gallery Portal Settings */}
          <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 shadow-lg ${surfaceCls}`}>
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-xl border shrink-0 ${
                  isLightMode
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                }`}
              >
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {isEn ? 'Public Video Portal Settings' : 'تنظیمات صفحه عمومی و نمایش ویدیوها'}
                </h2>
                <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                  {isEn
                    ? 'Control the homepage title, subtitle, guest visibility, and download access.'
                    : 'عنوان و توضیح صفحه اصلی گالری، نمایش عمومی روی دامنه اصلی و دسترسی دانلود مهمان‌ها را تنظیم کنید.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">
                  {isEn ? 'Public Portal Title' : 'عنوان صفحه اصلی گالری و فوتر'}
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={settingsForm.publicGalleryTitle}
                  onChange={(e) => setSettingsForm({ ...settingsForm, publicGalleryTitle: e.target.value })}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs outline-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">
                  {isEn ? 'Public Portal Subtitle' : 'توضیح کوتاه صفحه اصلی و فوتر'}
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={settingsForm.publicGallerySubtitle}
                  onChange={(e) => setSettingsForm({ ...settingsForm, publicGallerySubtitle: e.target.value })}
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs outline-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold block">
                  {isEn ? 'Custom Footer Text (Optional)' : 'متن اختصاصی فوتر (اختیاری)'}
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={settingsForm.publicGalleryFooterText || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, publicGalleryFooterText: e.target.value })}
                  placeholder={
                    isEn
                      ? 'Leave blank to show "Title · Subtitle" in the footer'
                      : 'اگر خالی باشد، «عنوان · توضیح کوتاه» در فوتر نمایش داده می‌شود'
                  }
                  className={`w-full px-3.5 py-2.5 rounded-lg border text-xs outline-none ${inputCls}`}
                />
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] flex flex-wrap items-center gap-1.5 ${
                    isLightMode
                      ? 'bg-slate-50 border-slate-200 text-slate-600'
                      : 'bg-slate-900/50 border-white/10 text-slate-300'
                  }`}
                >
                  <span className={`font-semibold ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    {isEn ? 'Footer preview:' : 'پیش‌نمایش فوتر:'}
                  </span>
                  {(settingsForm.publicGalleryFooterText || '').trim() ? (
                    <span>{settingsForm.publicGalleryFooterText?.trim()}</span>
                  ) : (
                    <>
                      <span className="font-semibold text-current">{settingsForm.publicGalleryTitle}</span>
                      {(settingsForm.publicGallerySubtitle || '').trim() && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{settingsForm.publicGallerySubtitle}</span>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-2 text-xs">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settingsForm.publicGalleryEnabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, publicGalleryEnabled: e.target.checked })}
                  />
                  <span>
                    {isEn
                      ? 'Show public video gallery on homepage (/) instead of login screen'
                      : 'نمایش گالری عمومی در صفحه اصلی سایت (/) به‌جای صفحه لاگین برای کل سازمان'}
                  </span>
                </label>
                <FieldInfoTooltip
                  title={isEn ? 'Public Homepage' : 'صفحه اصلی عمومی'}
                  whatIsIt={
                    isEn
                      ? 'Displays public videos directly at the root URL (/) without requiring sign-in.'
                      : 'ویدیوهای عمومی را مستقیماً در آدرس اصلی (/) بدون نیاز به ورود نمایش می‌دهد.'
                  }
                  whyNeeded={
                    isEn
                      ? 'Makes training and organizational announcements instantly accessible to all employees.'
                      : 'دسترسی سریع تمام کارکنان به آموزش‌ها و اطلاعیه‌های ویدیویی سازمان را فراهم می‌کند.'
                  }
                  example={isEn ? 'Enabled for public intranet portals.' : 'برای پورتال ویدیویی عمومی سازمان فعال شود.'}
                  isLightMode={isLightMode}
                  isEn={isEn}
                />
              </div>
              <div className="flex items-center gap-2 text-xs">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settingsForm.allowAnonymousDownload}
                    onChange={(e) => setSettingsForm({ ...settingsForm, allowAnonymousDownload: e.target.checked })}
                  />
                  <span>
                    {isEn
                      ? 'Allow guests (unauthenticated visitors) to download video files'
                      : 'اجازه دانلود فایل ویدیوها به کاربران مهمان (بدون ورود به پنل)'}
                  </span>
                </label>
                <FieldInfoTooltip
                  title={isEn ? 'Anonymous Download' : 'دانلود برای مهمان'}
                  whatIsIt={
                    isEn
                      ? 'Shows the direct download button to visitors who are not logged in.'
                      : 'دکمه دانلود مستقیم فایل ویدیو را برای کاربران مهمان (بدون لاگین) فعال می‌کند.'
                  }
                  whyNeeded={
                    isEn
                      ? 'Helps keep bandwidth and distribution controlled when you only want in-browser streaming.'
                      : 'در صورت غیرفعال‌بودن، کاربران مهمان فقط امکان پخش آنلاین خواهند داشت.'
                  }
                  example={isEn ? 'Disabled for streaming-only portals.' : 'غیرفعال برای پخش آنلاین اختصاصی.'}
                  isLightMode={isLightMode}
                  isEn={isEn}
                />
              </div>
            </div>

            <div className={`flex justify-end pt-4 border-t ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveSettings()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer disabled:opacity-50"
              >
                {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{isEn ? 'Save Video Settings' : 'ذخیره تنظیمات ویدیو'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
