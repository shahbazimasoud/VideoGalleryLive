import React, { useState, useEffect } from 'react';
import { HardDrive, CheckCircle2, AlertCircle, Loader2, Save, ExternalLink } from 'lucide-react';
import { VideoGallerySettings } from '../../types';
import {
  StoragePathTestResult,
  fetchGallerySettings,
  formatFileSize,
  saveGallerySettings,
  testGalleryStoragePath,
} from '../../services/galleryApi';

interface GalleryStorageSettingsCardProps {
  isLightMode?: boolean;
  isEn?: boolean;
  onOpenGalleryTab?: () => void;
}

export const GalleryStorageSettingsCard: React.FC<GalleryStorageSettingsCardProps> = ({
  isLightMode = false,
  isEn = false,
  onOpenGalleryTab,
}) => {
  const [settings, setSettings] = useState<VideoGallerySettings | null>(null);
  const [extInput, setExtInput] = useState('');
  const [health, setHealth] = useState<StoragePathTestResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    fetchGallerySettings()
      .then((res) => {
        setSettings(res.settings);
        setExtInput((res.settings.allowedExtensions || []).join(', '));
        setHealth(res.health);
      })
      .catch((err) => setFeedback({ type: 'error', text: err?.message || 'خطا در خواندن تنظیمات گالری' }))
      .finally(() => setLoading(false));
  }, []);

  const handleTest = async (createIfMissing = false) => {
    if (!settings?.storagePath) return;
    setTesting(true);
    setFeedback(null);
    try {
      const res = await testGalleryStoragePath(settings.storagePath, createIfMissing);
      setHealth(res.result);
      if (res.result.writable) {
        setFeedback({
          type: 'success',
          text: res.result.created
            ? isEn
              ? 'Directory created and verified writable.'
              : 'پوشه روی سرور ایجاد و دسترسی نوشتن تایید شد.'
            : isEn
            ? 'Directory verified writable.'
            : 'مسیر موجود است و دسترسی خواندن و نوشتن تایید شد.',
        });
      } else {
        setFeedback({ type: 'error', text: res.result.error || 'مسیر قابل نوشتن نیست.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'خطا در بررسی مسیر' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    setFeedback(null);
    try {
      const allowedExtensions = extInput
        .split(/[,،\s]+/)
        .map((e) => e.replace(/^\./, '').toLowerCase().trim())
        .filter(Boolean);
      const res = await saveGallerySettings({ ...settings, allowedExtensions });
      setSettings(res.settings);
      setExtInput((res.settings.allowedExtensions || []).join(', '));
      setHealth(res.health);
      setFeedback({
        type: 'success',
        text: isEn ? 'Video gallery settings saved.' : 'تنظیمات مسیر سرور و گالری ویدیو ذخیره شد.',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'خطا در ذخیره تنظیمات' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className={`p-8 rounded-2xl border flex items-center justify-center gap-2 text-xs ${isLightMode ? 'bg-white border-slate-200 text-slate-600' : 'bg-slate-900/60 border-white/10 text-slate-300'}`}>
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>{isEn ? 'Loading video gallery settings...' : 'در حال بارگذاری تنظیمات گالری ویدیو...'}</span>
      </div>
    );
  }

  if (!settings) return null;

  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-blue-600'
    : 'bg-slate-950/70 border-white/10 text-slate-100 focus:border-blue-500';

  return (
    <div
      className={`rounded-2xl border p-6 space-y-5 ${
        isLightMode ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900/60 border-white/10 text-slate-100'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-xl border ${isLightMode ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-blue-500/10 border-blue-500/30 text-blue-300'}`}>
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold">
              {isEn ? 'Video Gallery Server Storage Path' : 'مسیر پیش‌فرض ذخیره‌سازی ویدیوها روی سرور'}
            </h3>
            <p className={`text-xs mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isEn
                ? 'Configure default server folder, max file size, formats, and public homepage portal.'
                : 'تعیین پوشه پیش‌فرض روی سرور، حداکثر حجم آپلود، فرمت‌های مجاز و فعال‌سازی صفحه عمومی.'}
            </p>
          </div>
        </div>
        {onOpenGalleryTab && (
          <button
            type="button"
            onClick={onOpenGalleryTab}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border cursor-pointer whitespace-nowrap shrink-0 ${
              isLightMode ? 'border-slate-300 hover:bg-slate-50' : 'border-white/15 hover:bg-white/10'
            }`}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{isEn ? 'Open Gallery' : 'مدیریت گالری'}</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? isLightMode
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : isLightMode
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold block">
            {isEn ? 'Server Storage Directory' : 'مسیر پوشه روی سرور'}
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              dir="ltr"
              value={settings.storagePath || ''}
              onChange={(e) => setSettings({ ...settings, storagePath: e.target.value })}
              placeholder="/mnt/corporate-videos"
              className={`flex-1 px-3 py-2 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
            />
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTest(false)}
              className={`px-3.5 py-2 rounded-lg text-xs border cursor-pointer whitespace-nowrap shrink-0 ${
                isLightMode ? 'border-slate-300 hover:bg-slate-50' : 'border-white/15 hover:bg-white/10'
              }`}
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isEn ? 'Test Path' : 'تست مسیر'}
            </button>
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTest(true)}
              className="px-3.5 py-2 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              {isEn ? 'Create Folder' : 'ایجاد پوشه'}
            </button>
          </div>
          {health && (
            <div className={`text-[11px] font-mono tabular-nums pt-1 ${health.writable ? 'text-emerald-500' : 'text-amber-500'}`}>
              {health.writable
                ? `${health.resolvedPath}${health.diskFreeBytes ? ` · آزاد: ${formatFileSize(health.diskFreeBytes)}` : ''}`
                : health.error}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold block">{isEn ? 'Max Size (MB)' : 'حداکثر حجم فایل (MB)'}</label>
            <input
              type="number"
              min={10}
              max={20480}
              value={settings.maxFileSizeMb || 2048}
              onChange={(e) => setSettings({ ...settings, maxFileSizeMb: Number(e.target.value) })}
              className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold block">{isEn ? 'Allowed Extensions' : 'فرمت‌های مجاز'}</label>
            <input
              type="text"
              dir="ltr"
              value={extInput}
              onChange={(e) => setExtInput(e.target.value)}
              className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
            />
          </div>
        </div>

        <div className="space-y-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.publicGalleryEnabled}
              onChange={(e) => setSettings({ ...settings, publicGalleryEnabled: e.target.checked })}
            />
            <span>
              {isEn
                ? 'Display public video gallery at site root (/) instead of login page'
                : 'نمایش گالری عمومی در صفحه اصلی سایت (/) به‌جای صفحه لاگین'}
            </span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.allowAnonymousDownload}
              onChange={(e) => setSettings({ ...settings, allowAnonymousDownload: e.target.checked })}
            />
            <span>
              {isEn
                ? 'Allow unauthenticated visitors to download video files'
                : 'اجازه دانلود فایل ویدیو به کاربران مهمان (بدون لاگین)'}
            </span>
          </label>
        </div>
      </div>

      <div className={`flex justify-end pt-3 border-t ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>{isEn ? 'Save Gallery Storage' : 'ذخیره تنظیمات گالری'}</span>
        </button>
      </div>
    </div>
  );
};
