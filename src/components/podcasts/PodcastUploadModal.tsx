import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Upload,
  Headphones,
  ImagePlus,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Trash2,
  StopCircle,
  CopyCheck,
  RotateCcw,
} from 'lucide-react';
import { ModalHeaderControls } from '../common/ModalHeaderControls';
import {
  PodcastCategoryDto,
  PodcastEpisodeDto,
  PodcastPermissionsDto,
  initPodcastEpisode,
  uploadPodcastAudioBinary,
  formatAudioTime,
} from '../../services/podcastApi';
import { formatFileSize } from '../../services/galleryApi';
import {
  buildOrderedPodcastCategoryList,
  formatPodcastCategoryOptionLabel,
} from './podcastCategoryTree';

interface PodcastQueueItem {
  localId: string;
  file: File;
  title: string;
  description: string;
  hostName: string;
  categoryId: string;
  seasonNumber: string;
  episodeNumber: string;
  tagsInput: string;
  status: 'published' | 'draft';
  visibility: 'public' | 'internal' | 'private';
  featured: boolean;
  categoryFeatured: boolean;
  allowDownload: boolean;
  allowShare: boolean;
  coverDataUrl: string;
  durationSeconds: number;
  uploadStatus: 'analyzing' | 'ready' | 'uploading' | 'done' | 'error' | 'canceled';
  progress: number;
  loadedBytes: number;
  error?: string;
}

interface PodcastUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploaded: (episode: PodcastEpisodeDto, count?: number) => void;
  categories: PodcastCategoryDto[];
  defaultCategoryId?: string;
  permissions: PodcastPermissionsDto | null;
  allowedExtensions?: string[];
  maxFileSizeMb?: number;
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
}

const DEFAULT_AUDIO_EXTENSIONS = ['mp3', 'm4a', 'wav', 'ogg', 'aac', 'flac', 'opus', 'webm'];

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      return reject(new Error('فقط فرمت‌های JPG، PNG یا WebP برای کاور مجاز هستند.'));
    }
    if (file.size > 5 * 1024 * 1024) {
      return reject(new Error('حجم تصویر کاور نباید بیشتر از ۵ مگابایت باشد.'));
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر'));
    reader.readAsDataURL(file);
  });
}

function detectAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      const done = (sec: number) => {
        URL.revokeObjectURL(url);
        resolve(Number.isFinite(sec) && sec > 0 ? Math.round(sec) : 0);
      };
      audio.onloadedmetadata = () => done(audio.duration);
      audio.onerror = () => done(0);
      audio.src = url;
    } catch {
      resolve(0);
    }
  });
}

export const PodcastUploadModal: React.FC<PodcastUploadModalProps> = ({
  isOpen,
  onClose,
  onUploaded,
  categories,
  defaultCategoryId,
  permissions,
  allowedExtensions = DEFAULT_AUDIO_EXTENSIONS,
  maxFileSizeMb = 512,
  isLightMode,
  isEn,
  isRtl,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortMapRef = useRef<Map<string, () => void>>(new Map());

  const orderedCategories = useMemo(() => buildOrderedPodcastCategoryList(categories), [categories]);

  const uploadableCategories = useMemo(() => {
    if (!permissions) return [];
    if (permissions.isSuperAdmin) return orderedCategories;
    const allowedSet = new Set(permissions.effectiveAllowedCategoryIds || []);
    const ownedSet = new Set(permissions.ownedCategoryIds || []);
    return orderedCategories.filter(({ category: c }) => {
      if (typeof c.canUpload === 'boolean') return c.canUpload;
      if (ownedSet.has(c.id)) return true;
      if (!permissions.canUploadPodcasts) return false;
      return permissions.categoryScope === 'all' || allowedSet.has(c.id);
    });
  }, [orderedCategories, permissions]);

  const hasNoUploadableChannels = !permissions?.isSuperAdmin && uploadableCategories.length === 0;

  const fallbackCatId =
    defaultCategoryId && uploadableCategories.some(({ category: c }) => c.id === defaultCategoryId)
      ? defaultCategoryId
      : uploadableCategories[0]?.category.id || '';

  const [queue, setQueue] = useState<PodcastQueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [appliedAllFeedback, setAppliedAllFeedback] = useState(false);

  const normalizedAllowedExts = useMemo(
    () => allowedExtensions.map((e) => e.toLowerCase().replace(/^\./, '')).filter(Boolean),
    [allowedExtensions]
  );

  useEffect(() => {
    if (!isOpen) {
      abortMapRef.current.forEach((fn) => {
        try {
          fn();
        } catch {}
      });
      abortMapRef.current.clear();
      setQueue([]);
      setIsDragging(false);
      setIsBatchRunning(false);
      setIsMaximized(false);
      setAppliedAllFeedback(false);
    }
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const appendFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    const newItems: PodcastQueueItem[] = incoming.map((file) => {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const isAudioMime = /^audio\//i.test(file.type);
      const extOk = normalizedAllowedExts.includes(ext) || (isAudioMime && !ext);
      const sizeOk = file.size <= maxFileSizeMb * 1024 * 1024;
      const baseTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();

      return {
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        title: baseTitle || file.name,
        description: '',
        hostName: '',
        categoryId: fallbackCatId,
        seasonNumber: '',
        episodeNumber: '',
        tagsInput: '',
        status: 'published',
        visibility: 'public',
        featured: false,
        categoryFeatured: false,
        allowDownload: true,
        allowShare: true,
        coverDataUrl: '',
        durationSeconds: 0,
        uploadStatus: !extOk ? 'error' : !sizeOk ? 'error' : 'analyzing',
        progress: 0,
        loadedBytes: 0,
        error: !extOk
          ? isEn
            ? `Unsupported format (.${ext}). Allowed: ${normalizedAllowedExts.join(', ')}`
            : `فرمت .${ext} مجاز نیست. فرمت‌های مجاز: ${normalizedAllowedExts.join(', ')}`
          : !sizeOk
          ? isEn
            ? `Exceeds max size (${maxFileSizeMb} MB)`
            : `حجم فایل بیش از سقف مجاز (${maxFileSizeMb} مگابایت) است.`
          : undefined,
      };
    });

    setQueue((prev) => [...prev, ...newItems]);

    newItems.forEach((item) => {
      if (item.uploadStatus !== 'analyzing') return;
      detectAudioDuration(item.file)
        .then((dur) => {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId && q.uploadStatus === 'analyzing'
                ? { ...q, uploadStatus: 'ready', durationSeconds: dur }
                : q
            )
          );
        })
        .catch(() => {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId && q.uploadStatus === 'analyzing'
                ? { ...q, uploadStatus: 'ready' }
                : q
            )
          );
        });
    });
  };

  const updateItem = (localId: string, patch: Partial<PodcastQueueItem>) => {
    setQueue((prev) => prev.map((q) => (q.localId === localId ? { ...q, ...patch } : q)));
  };

  const removeItem = (localId: string) => {
    const abortFn = abortMapRef.current.get(localId);
    if (abortFn) {
      try {
        abortFn();
      } catch {}
      abortMapRef.current.delete(localId);
    }
    setQueue((prev) => prev.filter((q) => q.localId !== localId));
  };

  const handleSelectCover = async (localId: string, file?: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await readImageAsDataUrl(file);
      updateItem(localId, { coverDataUrl: dataUrl });
    } catch (err: any) {
      updateItem(localId, { error: err?.message || 'خطا در انتخاب تصویر کاور' });
    }
  };

  const applyFirstToAll = () => {
    const source = queue[0];
    if (!source) return;
    setQueue((prev) =>
      prev.map((item, idx) => {
        if (idx === 0 || item.uploadStatus === 'uploading' || item.uploadStatus === 'done') return item;
        return {
          ...item,
          categoryId: source.categoryId,
          hostName: source.hostName,
          seasonNumber: source.seasonNumber,
          tagsInput: source.tagsInput,
          status: source.status,
          visibility: source.visibility,
          allowDownload: source.allowDownload,
          allowShare: source.allowShare,
          coverDataUrl: source.coverDataUrl || item.coverDataUrl,
        };
      })
    );
    setAppliedAllFeedback(true);
    window.setTimeout(() => setAppliedAllFeedback(false), 1800);
  };

  const startUploadQueue = async () => {
    const readyItems = queue.filter((q) => q.uploadStatus === 'ready' || q.uploadStatus === 'analyzing');
    if (readyItems.length === 0) return;

    setIsBatchRunning(true);
    let lastUploaded: PodcastEpisodeDto | null = null;
    let successCount = 0;

    for (const item of readyItems) {
      if (!item.title.trim()) {
        updateItem(item.localId, {
          uploadStatus: 'error',
          error: isEn ? 'Episode title is required.' : 'عنوان قسمت پادکست الزامی است.',
        });
        continue;
      }
      if (!permissions?.isSuperAdmin && !item.categoryId) {
        updateItem(item.localId, {
          uploadStatus: 'error',
          error: isEn
            ? 'Please select an authorized channel.'
            : 'انتخاب یکی از کانال‌های مجاز برای آپلود پادکست الزامی است.',
        });
        continue;
      }

      updateItem(item.localId, { uploadStatus: 'uploading', progress: 3, loadedBytes: 0, error: undefined });

      try {
        const initRes = await initPodcastEpisode({
          title: item.title.trim() || item.file.name,
          description: item.description.trim(),
          hostName: item.hostName.trim(),
          seasonNumber: item.seasonNumber ? Number(item.seasonNumber) : null,
          episodeNumber: item.episodeNumber ? Number(item.episodeNumber) : null,
          categoryId: item.categoryId || null,
          tags: item.tagsInput,
          originalFilename: item.file.name,
          fileSize: item.file.size,
          durationSeconds: item.durationSeconds,
          status: item.status,
          visibility: item.visibility,
          featured: permissions?.canFeatureHome ? item.featured : false,
          categoryFeatured: Boolean(item.categoryId && item.categoryFeatured),
          allowDownload: item.allowDownload,
          allowShare: item.allowShare,
          coverDataUrl: item.coverDataUrl || undefined,
        });

        const uploadRes = await uploadPodcastAudioBinary(
          initRes.episode.id,
          item.file,
          (pct, loaded) => {
            updateItem(item.localId, {
              progress: Math.max(5, pct),
              loadedBytes: loaded,
            });
          },
          (abortFn) => {
            abortMapRef.current.set(item.localId, abortFn);
          }
        );

        abortMapRef.current.delete(item.localId);
        updateItem(item.localId, {
          uploadStatus: 'done',
          progress: 100,
          loadedBytes: item.file.size,
        });
        lastUploaded = uploadRes.episode || initRes.episode;
        successCount += 1;
      } catch (err: any) {
        abortMapRef.current.delete(item.localId);
        const msg = err?.message || (isEn ? 'Upload failed.' : 'خطا در آپلود پادکست');
        updateItem(item.localId, {
          uploadStatus: msg.includes('لغو') ? 'canceled' : 'error',
          error: msg,
        });
      }
    }

    setIsBatchRunning(false);
    if (lastUploaded && successCount > 0) {
      onUploaded(lastUploaded, successCount);
    }
  };

  const readyCount = queue.filter((q) => q.uploadStatus === 'ready' || q.uploadStatus === 'analyzing').length;
  const doneCount = queue.filter((q) => q.uploadStatus === 'done').length;

  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-rose-500'
    : 'bg-black/40 border-white/10 text-white focus:border-rose-500';

  return createPortal(
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      data-modal-backdrop="true"
      className={`fixed top-0 left-0 right-0 bottom-8 z-[11500] flex items-center justify-center transition-all duration-200 ${
        isMaximized ? 'p-0' : 'bg-black/75 modal-backdrop-blur p-3 sm:p-6'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBatchRunning) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`flex flex-col overflow-hidden transition-all duration-200 ${
          isMaximized
            ? 'w-full h-full max-w-none max-h-full rounded-none border-none'
            : 'w-full max-w-4xl max-h-[88vh] rounded-2xl border shadow-2xl'
        } ${
          isLightMode
            ? 'bg-white text-slate-900 border-slate-200'
            : 'bg-[#0b0e14] text-slate-100 border-white/15'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between gap-3 px-5 py-4 border-b shrink-0 ${
            isLightMode ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.02]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-rose-600 to-fuchsia-600 text-white flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold truncate">
                {isEn ? 'Upload Podcast Episodes' : 'آپلود قسمت‌های جدید پادکست'}
              </h2>
              <p className={`text-xs mt-0.5 truncate ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn
                  ? `Select or drag multiple audio files · Allowed: ${normalizedAllowedExts.join(', ')} · Max ${maxFileSizeMb} MB`
                  : `چند فایل صوتی را بکشید و رها کنید یا هم‌زمان انتخاب کنید · فرمت‌ها: ${normalizedAllowedExts.join(', ')} · سقف: ${maxFileSizeMb} مگابایت`}
              </p>
            </div>
          </div>
          <ModalHeaderControls
            onClose={() => {
              if (!isBatchRunning) onClose();
            }}
            onMaximizeToggle={() => setIsMaximized((prev) => !prev)}
            isMaximized={isMaximized}
            isLightMode={isLightMode}
            isEn={isEn}
          />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 custom-scrollbar">
          {hasNoUploadableChannels && (
            <div
              className={`flex items-center gap-2.5 p-3.5 rounded-xl border text-xs ${
                isLightMode
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-500" />
              <span>
                {isEn
                  ? 'You do not have upload access to any podcast channel. Ask an administrator to assign you a channel or create your own channel first.'
                  : 'شما به هیچ کانال پادکستی برای آپلود دسترسی ندارید. لطفاً ابتدا از مدیر درخواست دسترسی کنید یا یک کانال جدید ایجاد کنید.'}
              </span>
            </div>
          )}
          {/* Multi-file Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              appendFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`rounded-2xl border-2 border-dashed p-7 text-center transition cursor-pointer ${
              isDragging
                ? 'border-rose-500 bg-rose-500/10'
                : isLightMode
                ? 'border-slate-300 bg-slate-50 hover:border-rose-400 hover:bg-rose-50/40'
                : 'border-white/15 bg-white/[0.02] hover:border-rose-400/60 hover:bg-white/[0.04]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={`audio/*,${normalizedAllowedExts.map((e) => `.${e}`).join(',')}`}
              onChange={(e) => {
                if (e.target.files) appendFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <Upload className={`w-8 h-8 mx-auto mb-2.5 ${isDragging ? 'text-rose-500' : 'text-slate-400'}`} />
            <div className="text-sm font-semibold">
              {isEn
                ? 'Drop one or more audio files here, or click to browse'
                : 'یک یا چند فایل صوتی را بکشید و اینجا رها کنید یا برای انتخاب کلیک کنید'}
            </div>
            <div className={`text-xs mt-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              MP3 · M4A · WAV · OGG · AAC · FLAC · OPUS
            </div>
          </div>

          {/* Batch helper when multiple items queued */}
          {queue.length > 1 && readyCount > 0 && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl border text-xs ${
                isLightMode
                  ? 'bg-rose-50/60 border-rose-200/80 text-slate-700'
                  : 'bg-rose-500/5 border-rose-500/20 text-slate-300'
              }`}
            >
              <span>
                {isEn
                  ? `${queue.length} episodes in queue. Need the same channel, host, season, cover, or tags?`
                  : `${queue.length.toLocaleString('fa-IR')} اپیزود در صف آپلود است. می‌خواهید تنظیمات مشترک ردیف اول روی همه اعمال شود؟`}
              </span>
              <button
                type="button"
                disabled={isBatchRunning}
                onClick={applyFirstToAll}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                  appliedAllFeedback
                    ? 'bg-emerald-600 text-white'
                    : isLightMode
                    ? 'bg-white border border-rose-300 text-rose-700 hover:bg-rose-100'
                    : 'bg-rose-500/20 border border-rose-400/40 text-rose-200 hover:bg-rose-500/30'
                }`}
              >
                <CopyCheck className="w-3.5 h-3.5" />
                <span>
                  {appliedAllFeedback
                    ? isEn
                      ? 'Applied!'
                      : 'اعمال شد!'
                    : isEn
                    ? 'Apply #1 settings to all'
                    : 'اعمال تنظیمات ردیف اول روی همه'}
                </span>
              </button>
            </div>
          )}

          {/* Queue Items */}
          {queue.length > 0 && (
            <div className="space-y-4">
              {queue.map((item, idx) => {
                const locked = item.uploadStatus === 'uploading' || item.uploadStatus === 'done';
                return (
                  <div
                    key={item.localId}
                    className={`rounded-2xl border p-4 space-y-4 ${
                      item.uploadStatus === 'done'
                        ? isLightMode
                          ? 'bg-emerald-50/60 border-emerald-200'
                          : 'bg-emerald-500/5 border-emerald-500/30'
                        : item.uploadStatus === 'error'
                        ? isLightMode
                          ? 'bg-rose-50/60 border-rose-200'
                          : 'bg-rose-500/5 border-rose-500/30'
                        : isLightMode
                        ? 'bg-white border-slate-200'
                        : 'bg-white/[0.02] border-white/10'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row gap-4">
                      {/* Square Cover Preview */}
                      <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-2xl overflow-hidden bg-slate-900 shrink-0 group mx-auto sm:mx-0">
                        {item.coverDataUrl ? (
                          <img src={item.coverDataUrl} alt={item.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1">
                            {item.uploadStatus === 'analyzing' ? (
                              <Loader2 className="w-6 h-6 animate-spin" />
                            ) : (
                              <Headphones className="w-7 h-7" />
                            )}
                            <span className="text-[10px] font-mono tabular-nums opacity-80">
                              #{idx + 1}
                            </span>
                          </div>
                        )}
                        {item.durationSeconds > 0 && (
                          <span className="absolute bottom-1.5 end-1.5 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono tabular-nums">
                            {formatAudioTime(item.durationSeconds)}
                          </span>
                        )}
                        {!locked && (
                          <label
                            className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-white cursor-pointer"
                            title={isEn ? 'Select cover image' : 'انتخاب تصویر کاور'}
                          >
                            <ImagePlus className="w-4 h-4" />
                            <span>{isEn ? 'Cover' : 'کاور'}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={(e) => {
                                void handleSelectCover(item.localId, e.target.files?.[0]);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                        )}
                        {!locked && item.coverDataUrl && (
                          <button
                            type="button"
                            onClick={() => updateItem(item.localId, { coverDataUrl: '' })}
                            title={isEn ? 'Remove cover' : 'حذف کاور'}
                            className="absolute top-1.5 start-1.5 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-rose-600 transition cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {/* Metadata Form */}
                      <div className="flex-1 min-w-0 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 text-xs text-slate-500 truncate tabular-nums">
                            <span className="font-mono font-semibold text-rose-500 me-1.5">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {item.file.name} · {formatFileSize(item.file.size)}
                            {item.durationSeconds > 0 ? ` · ${formatAudioTime(item.durationSeconds)}` : ''}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {item.uploadStatus === 'uploading' ? (
                              <button
                                type="button"
                                onClick={() => abortMapRef.current.get(item.localId)?.()}
                                className="inline-flex items-center gap-1 text-xs text-rose-500 hover:text-rose-400 cursor-pointer"
                              >
                                <StopCircle className="w-4 h-4" />
                                <span>{isEn ? 'Cancel' : 'لغو'}</span>
                              </button>
                            ) : (
                              <>
                                {(item.uploadStatus === 'error' || item.uploadStatus === 'canceled') && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateItem(item.localId, {
                                        uploadStatus: 'ready',
                                        error: undefined,
                                        progress: 0,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-amber-500 hover:bg-amber-500/10 cursor-pointer"
                                    title={isEn ? 'Retry' : 'آماده‌سازی مجدد'}
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>{isEn ? 'Retry' : 'تلاش مجدد'}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => removeItem(item.localId)}
                                  className="p-1 text-slate-400 hover:text-rose-500 transition cursor-pointer"
                                  aria-label={isEn ? 'Remove' : 'حذف از صف'}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            disabled={locked}
                            value={item.title}
                            maxLength={260}
                            onChange={(e) => updateItem(item.localId, { title: e.target.value })}
                            placeholder={isEn ? 'Episode title *' : 'عنوان قسمت پادکست *'}
                            className={`px-3 py-2 rounded-lg border text-xs outline-none ${inputCls}`}
                          />

                          <select
                            disabled={locked || hasNoUploadableChannels}
                            required={!permissions?.isSuperAdmin}
                            value={item.categoryId}
                            onChange={(e) => updateItem(item.localId, { categoryId: e.target.value })}
                            className={`px-3 py-2 rounded-lg border text-xs outline-none cursor-pointer disabled:opacity-70 ${inputCls}`}
                          >
                            {permissions?.isSuperAdmin ? (
                              <option value="">{isEn ? 'General' : 'عمومی'}</option>
                            ) : uploadableCategories.length === 0 ? (
                              <option value="">
                                {isEn ? 'No authorized channel available' : 'هیچ کانال مجازی در دسترس نیست'}
                              </option>
                            ) : null}
                            {uploadableCategories.map(({ category: c, depth }) => (
                              <option key={c.id} value={c.id}>
                                {formatPodcastCategoryOptionLabel(c.name, depth)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                          <input
                            type="text"
                            disabled={locked}
                            value={item.hostName}
                            maxLength={160}
                            onChange={(e) => updateItem(item.localId, { hostName: e.target.value })}
                            placeholder={isEn ? 'Host / Speaker' : 'گوینده / مجری'}
                            className={`sm:col-span-2 px-3 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                          />
                          <input
                            type="number"
                            min={1}
                            disabled={locked}
                            value={item.seasonNumber}
                            onChange={(e) => updateItem(item.localId, { seasonNumber: e.target.value })}
                            placeholder={isEn ? 'Season #' : 'شماره فصل'}
                            className={`px-3 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                          />
                          <input
                            type="number"
                            min={1}
                            disabled={locked}
                            value={item.episodeNumber}
                            onChange={(e) => updateItem(item.localId, { episodeNumber: e.target.value })}
                            placeholder={isEn ? 'Episode #' : 'شماره قسمت'}
                            className={`px-3 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                          />
                        </div>

                        <textarea
                          rows={2}
                          disabled={locked}
                          value={item.description}
                          maxLength={4000}
                          onChange={(e) => updateItem(item.localId, { description: e.target.value })}
                          placeholder={isEn ? 'Episode summary / show notes...' : 'توضیحات و خلاصه اپیزود...'}
                          className={`w-full px-3 py-2 rounded-lg border text-xs outline-none resize-none ${inputCls}`}
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <input
                            type="text"
                            disabled={locked}
                            value={item.tagsInput}
                            onChange={(e) => updateItem(item.localId, { tagsInput: e.target.value })}
                            placeholder={isEn ? 'Tags (comma separated)' : 'برچسب‌ها (با کاما جدا کنید)'}
                            className={`px-3 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                          />
                          <select
                            disabled={locked}
                            value={item.status}
                            onChange={(e) =>
                              updateItem(item.localId, {
                                status: e.target.value === 'draft' ? 'draft' : 'published',
                              })
                            }
                            className={`px-3 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                          >
                            <option value="published">{isEn ? 'Published' : 'منتشر شده'}</option>
                            <option value="draft">{isEn ? 'Draft' : 'پیش‌نویس'}</option>
                          </select>
                          <select
                            disabled={locked}
                            value={item.visibility}
                            onChange={(e) =>
                              updateItem(item.localId, {
                                visibility:
                                  e.target.value === 'internal'
                                    ? 'internal'
                                    : e.target.value === 'private'
                                    ? 'private'
                                    : 'public',
                              })
                            }
                            className={`px-3 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                          >
                            <option value="public">{isEn ? 'Public (Everyone)' : 'عمومی (همه)'}</option>
                            <option value="internal">{isEn ? 'Internal (Signed-in)' : 'داخلی (اعضای پنل)'}</option>
                            <option value="private">{isEn ? 'Private (Only me / Admin)' : 'خصوصی (فقط من و ادمین)'}</option>
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs pt-0.5">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              disabled={locked}
                              checked={item.allowDownload}
                              onChange={(e) => updateItem(item.localId, { allowDownload: e.target.checked })}
                            />
                            <span>{isEn ? 'Allow download' : 'اجازه دانلود'}</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              disabled={locked}
                              checked={item.allowShare}
                              onChange={(e) => updateItem(item.localId, { allowShare: e.target.checked })}
                            />
                            <span>{isEn ? 'Allow share' : 'اجازه اشتراک‌گذاری'}</span>
                          </label>
                          {Boolean(
                            item.categoryId &&
                              (permissions?.isSuperAdmin ||
                                permissions?.canManageCategories ||
                                permissions?.canEditPodcasts ||
                                permissions?.ownedCategoryIds?.includes(item.categoryId))
                          ) && (
                            <label
                              className={`inline-flex items-center gap-1.5 cursor-pointer select-none ${
                                isLightMode ? 'text-sky-600' : 'text-sky-400'
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={locked}
                                checked={item.categoryFeatured}
                                onChange={(e) => updateItem(item.localId, { categoryFeatured: e.target.checked })}
                              />
                              <span>{isEn ? 'Featured in channel' : 'اپیزود برگزیده کانال'}</span>
                            </label>
                          )}
                          {permissions?.canFeatureHome && (
                            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                disabled={locked}
                                checked={item.featured}
                                onChange={(e) => updateItem(item.localId, { featured: e.target.checked })}
                              />
                              <span>{isEn ? 'Featured on home' : 'اپیزود برگزیده صفحه اصلی'}</span>
                            </label>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Progress / Status Row */}
                    {item.uploadStatus === 'uploading' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs tabular-nums">
                          <span className="text-rose-500 font-medium">
                            {isEn ? 'Uploading to server...' : 'در حال آپلود روی سرور...'}
                          </span>
                          <span className="font-mono">
                            {formatFileSize(item.loadedBytes)} / {formatFileSize(item.file.size)} ({item.progress}%)
                          </span>
                        </div>
                        <div className={`h-2 rounded-full overflow-hidden ${isLightMode ? 'bg-slate-200' : 'bg-white/10'}`}>
                          <div
                            className="h-full bg-gradient-to-r from-rose-500 to-fuchsia-500 transition-all duration-150"
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {item.uploadStatus === 'done' && (
                      <div className="flex items-center gap-2 text-xs text-emerald-500 font-medium">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{isEn ? 'Uploaded successfully' : 'آپلود با موفقیت انجام شد'}</span>
                      </div>
                    )}

                    {(item.uploadStatus === 'error' || item.uploadStatus === 'canceled') && item.error && (
                      <div className="flex items-center gap-2 text-xs text-rose-500">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{item.error}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`flex items-center justify-between gap-3 px-5 py-3.5 border-t shrink-0 ${
            isLightMode ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.02]'
          }`}
        >
          <div className={`text-xs tabular-nums ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
            {queue.length > 0
              ? isEn
                ? `${doneCount} completed · ${readyCount} ready`
                : `${doneCount.toLocaleString('fa-IR')} آپلود شده · ${readyCount.toLocaleString('fa-IR')} آماده ارسال`
              : isEn
              ? 'No files selected'
              : 'فایلی انتخاب نشده است'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBatchRunning}
              onClick={onClose}
              className={`px-4 py-2 rounded-xl text-xs font-medium border cursor-pointer disabled:opacity-40 ${
                isLightMode
                  ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'border-white/15 text-slate-200 hover:bg-white/5'
              }`}
            >
              {doneCount > 0 && readyCount === 0 ? (isEn ? 'Done' : 'بستن') : isEn ? 'Cancel' : 'انصراف'}
            </button>
            <button
              type="button"
              disabled={readyCount === 0 || isBatchRunning || hasNoUploadableChannels}
              onClick={() => void startUploadQueue()}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-rose-600 to-fuchsia-600 hover:brightness-110 text-white transition cursor-pointer disabled:opacity-50"
            >
              {isBatchRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>
                {isBatchRunning
                  ? isEn
                    ? 'Uploading...'
                    : 'در حال آپلود...'
                  : isEn
                  ? `Start Upload (${readyCount})`
                  : `شروع آپلود (${readyCount.toLocaleString('fa-IR')})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
