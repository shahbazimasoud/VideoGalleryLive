import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Upload,
  Film,
  CheckCircle2,
  AlertCircle,
  Trash2,
  ImagePlus,
  Loader2,
  StopCircle,
} from 'lucide-react';
import { ModalHeaderControls } from '../common/ModalHeaderControls';
import { FieldInfoTooltip } from '../common/FieldInfoTooltip';
import { VideoCategoryItem, VideoGalleryPermissions } from '../../types';
import {
  extractVideoMetadataAndThumbnail,
  formatDuration,
  formatFileSize,
  formatResolution,
  notifyLocalVideoPublished,
  uploadCorporateVideoStreaming,
} from '../../services/galleryApi';
import { buildOrderedCategoryList, formatIndentedCategoryLabel } from './categoryTree';

interface QueueItem {
  localId: string;
  file: File;
  title: string;
  description: string;
  categoryId: string;
  tagsInput: string;
  department: string;
  speaker: string;
  visibility: 'public' | 'internal' | 'private';
  draft: boolean;
  featured: boolean;
  allowDownload: boolean;
  allowShare: boolean;
  allowLike: boolean;
  durationSeconds: number;
  width: number;
  height: number;
  thumbnailBlob: Blob | null;
  previewDataUrl: string | null;
  status: 'ready' | 'analyzing' | 'uploading' | 'done' | 'error' | 'canceled';
  progress: number;
  loadedBytes: number;
  error?: string;
}

interface GalleryUploadModalProps {
  isOpen: boolean;
  initialFiles?: File[];
  categories: VideoCategoryItem[];
  defaultCategoryId?: string;
  lockedCategoryId?: string;
  allowedExtensions?: string[];
  maxFileSizeMb?: number;
  permissions: VideoGalleryPermissions | null;
  isLightMode: boolean;
  isRtl: boolean;
  isEn: boolean;
  onClose: () => void;
  onUploaded: () => void;
}

export const GalleryUploadModal: React.FC<GalleryUploadModalProps> = ({
  isOpen,
  initialFiles,
  categories,
  defaultCategoryId,
  lockedCategoryId,
  allowedExtensions = ['mp4', 'webm', 'mov', 'm4v', 'ogg', 'mkv'],
  maxFileSizeMb = 2048,
  permissions,
  isLightMode,
  isRtl,
  isEn,
  onClose,
  onUploaded,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortMapRef = useRef<Map<string, () => void>>(new Map());
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  const orderedUploadable = buildOrderedCategoryList(categories).filter(
    ({ category: c }) =>
      permissions?.isSuperAdmin || c.canUpload || permissions?.canUploadToCategoryIds.includes(c.id)
  );
  const uploadableCategories = orderedUploadable.map((n) => n.category);

  const targetLockedCat = lockedCategoryId
    ? uploadableCategories.find((c) => c.id === lockedCategoryId) || null
    : null;

  const fallbackCatId =
    targetLockedCat?.id ||
    (defaultCategoryId && uploadableCategories.some((c) => c.id === defaultCategoryId) && defaultCategoryId) ||
    uploadableCategories[0]?.id ||
    '';

  const appendFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    const newItems: QueueItem[] = incoming.map((file) => {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const extOk = allowedExtensions.includes(ext);
      const sizeOk = file.size <= maxFileSizeMb * 1024 * 1024;
      const baseTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const catObj = uploadableCategories.find((c) => c.id === fallbackCatId);

      return {
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        title: baseTitle || file.name,
        description: '',
        categoryId: fallbackCatId,
        tagsInput: '',
        department: catObj?.ownerDepartment || '',
        speaker: '',
        visibility: catObj?.visibility || 'public',
        draft: false,
        featured: false,
        allowDownload: true,
        allowShare: true,
        allowLike: true,
        durationSeconds: 0,
        width: 0,
        height: 0,
        thumbnailBlob: null,
        previewDataUrl: null,
        status: !extOk ? 'error' : !sizeOk ? 'error' : 'analyzing',
        progress: 0,
        loadedBytes: 0,
        error: !extOk
          ? isEn
            ? `Unsupported format (.${ext}). Allowed: ${allowedExtensions.join(', ')}`
            : `فرمت .${ext} مجاز نیست. فرمت‌های مجاز: ${allowedExtensions.join(', ')}`
          : !sizeOk
          ? isEn
            ? `Exceeds max size (${maxFileSizeMb} MB)`
            : `حجم فایل بیش از سقف مجاز (${maxFileSizeMb} MB) است.`
          : undefined,
      };
    });

    setQueue((prev) => [...prev, ...newItems]);

    // Extract video metadata & auto-thumbnail in background for valid files
    newItems.forEach((item) => {
      if (item.status !== 'analyzing') return;
      extractVideoMetadataAndThumbnail(item.file)
        .then((meta) => {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId && q.status === 'analyzing'
                ? {
                    ...q,
                    status: 'ready',
                    durationSeconds: meta.durationSeconds,
                    width: meta.width,
                    height: meta.height,
                    thumbnailBlob: meta.thumbnailBlob,
                    previewDataUrl: meta.previewDataUrl,
                  }
                : q
            )
          );
        })
        .catch(() => {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId && q.status === 'analyzing' ? { ...q, status: 'ready' } : q
            )
          );
        });
    });
  };

  useEffect(() => {
    if (isOpen && initialFiles && initialFiles.length > 0) {
      appendFiles(initialFiles);
    }
    if (!isOpen) {
      abortMapRef.current.forEach((fn) => {
        try { fn(); } catch {}
      });
      abortMapRef.current.clear();
      setQueue([]);
      setIsBatchRunning(false);
      setIsMaximized(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const updateItem = (localId: string, patch: Partial<QueueItem>) => {
    setQueue((prev) => prev.map((q) => (q.localId === localId ? { ...q, ...patch } : q)));
  };

  const removeItem = (localId: string) => {
    const abortFn = abortMapRef.current.get(localId);
    if (abortFn) {
      try { abortFn(); } catch {}
      abortMapRef.current.delete(localId);
    }
    setQueue((prev) => prev.filter((q) => q.localId !== localId));
  };

  const handleCustomThumb = (localId: string, file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateItem(localId, {
        thumbnailBlob: file,
        previewDataUrl: typeof reader.result === 'string' ? reader.result : null,
      });
    };
    reader.readAsDataURL(file);
  };

  const startUploadQueue = async () => {
    const readyItems = queue.filter((q) => (q.status === 'ready' || q.status === 'analyzing') && Boolean(q.categoryId));
    if (readyItems.length === 0) return;

    setIsBatchRunning(true);
    let anySucceeded = false;

    for (const item of readyItems) {
      updateItem(item.localId, { status: 'uploading', progress: 0, error: undefined });
      const tags = item.tagsInput
        .split(/[,،]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      try {
        const uploaded = await uploadCorporateVideoStreaming({
          file: item.file,
          title: item.title.trim() || item.file.name,
          description: item.description.trim(),
          categoryId: item.categoryId,
          tags,
          department: item.department.trim(),
          speaker: item.speaker.trim(),
          visibility: item.visibility,
          draft: item.draft,
          featured: item.featured,
          allowDownload: item.allowDownload,
          allowShare: item.allowShare,
          allowLike: item.allowLike,
          durationSeconds: item.durationSeconds,
          width: item.width,
          height: item.height,
          thumbnailBlob: item.thumbnailBlob,
          onProgress: (percent, loadedBytes) => {
            updateItem(item.localId, { progress: percent, loadedBytes });
          },
          onRegisterAbort: (abortFn) => {
            abortMapRef.current.set(item.localId, abortFn);
          },
        });
        abortMapRef.current.delete(item.localId);
        updateItem(item.localId, { status: 'done', progress: 100 });
        if (!item.draft && item.visibility !== 'private' && item.categoryId && uploaded?.id) {
          notifyLocalVideoPublished(item.categoryId, uploaded.id);
        }
        anySucceeded = true;
      } catch (err: any) {
        abortMapRef.current.delete(item.localId);
        const msg = err?.message || 'خطا در آپلود ویدیو';
        updateItem(item.localId, {
          status: msg.includes('لغو') ? 'canceled' : 'error',
          error: msg,
        });
      }
    }

    setIsBatchRunning(false);
    if (anySucceeded) {
      onUploaded();
    }
  };

  const readyCount = queue.filter((q) => q.status === 'ready' || q.status === 'analyzing').length;
  const doneCount = queue.filter((q) => q.status === 'done').length;

  if (typeof document === 'undefined') return null;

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
          <div className="min-w-0">
            <h2 className="text-base font-bold">
              {targetLockedCat
                ? isEn
                  ? `Upload to: ${targetLockedCat.name}`
                  : `آپلود ویدیو در «${targetLockedCat.name}»`
                : isEn
                ? 'Upload Videos'
                : 'آپلود ویدیوهای سازمانی'}
            </h2>
            <p className={`text-xs mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isEn
                ? `Drag and drop files · Allowed: ${allowedExtensions.join(', ')} · Max ${maxFileSizeMb} MB`
                : `فایل‌ها را بکشید و اینجا رها کنید · فرمت‌های مجاز: ${allowedExtensions.join(', ')} · سقف حجم: ${maxFileSizeMb} مگابایت`}
            </p>
            {targetLockedCat?.effectiveStoragePath && (
              <p className={`text-[11px] mt-1 font-mono ${isLightMode ? 'text-blue-700' : 'text-blue-300'}`} dir="ltr">
                {targetLockedCat.effectiveStoragePath}
              </p>
            )}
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
          {/* Drag & Drop Zone */}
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
            className={`rounded-2xl border-2 border-dashed p-8 text-center transition cursor-pointer ${
              isDragging
                ? 'border-blue-500 bg-blue-500/10'
                : isLightMode
                ? 'border-slate-300 bg-slate-50 hover:border-blue-400 hover:bg-blue-50/40'
                : 'border-white/15 bg-white/[0.02] hover:border-blue-400/60 hover:bg-white/[0.04]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={allowedExtensions.map((e) => `.${e}`).join(',')}
              onChange={(e) => {
                if (e.target.files) appendFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <Upload className={`w-8 h-8 mx-auto mb-3 ${isDragging ? 'text-blue-500' : 'text-slate-400'}`} />
            <div className="text-sm font-semibold">
              {isEn
                ? 'Drop video files here or click to browse'
                : 'ویدیوها را بکشید و اینجا رها کنید یا برای انتخاب کلیک کنید'}
            </div>
            <div className={`text-xs mt-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isEn
                ? 'MP4 and WebM play natively in all browsers. Thumbnails are captured automatically.'
                : 'پخش مستقیم در مرورگر روی MP4 و WebM بهترین سازگاری را دارد. کاور ویدیو به‌صورت خودکار ساخته می‌شود.'}
            </div>
          </div>

          {/* Queue items */}
          {queue.length > 0 && (
            <div className="space-y-4">
              {queue.map((item) => (
                <div
                  key={item.localId}
                  className={`rounded-2xl border p-4 space-y-4 ${
                    item.status === 'done'
                      ? isLightMode
                        ? 'bg-emerald-50/60 border-emerald-200'
                        : 'bg-emerald-500/5 border-emerald-500/30'
                      : item.status === 'error'
                      ? isLightMode
                        ? 'bg-rose-50/60 border-rose-200'
                        : 'bg-rose-500/5 border-rose-500/30'
                      : isLightMode
                      ? 'bg-white border-slate-200'
                      : 'bg-white/[0.02] border-white/10'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row gap-4">
                    {/* Thumbnail preview */}
                    <div className="relative w-full sm:w-44 aspect-video rounded-xl overflow-hidden bg-slate-900 shrink-0 group">
                      {item.previewDataUrl ? (
                        <img src={item.previewDataUrl} alt={item.title} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-500">
                          {item.status === 'analyzing' ? (
                            <Loader2 className="w-6 h-6 animate-spin" />
                          ) : (
                            <Film className="w-7 h-7" />
                          )}
                        </div>
                      )}
                      {item.durationSeconds > 0 && (
                        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono tabular-nums">
                          {formatDuration(item.durationSeconds)}
                        </span>
                      )}
                      {item.status !== 'uploading' && item.status !== 'done' && (
                        <label
                          className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1.5 text-[11px] font-medium text-white cursor-pointer"
                          title={isEn ? 'Change cover image' : 'تغییر تصویر کاور'}
                        >
                          <ImagePlus className="w-4 h-4" />
                          <span>{isEn ? 'Cover' : 'تغییر کاور'}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => handleCustomThumb(item.localId, e.target.files?.[0])}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>

                    {/* Metadata form */}
                    <div className="flex-1 min-w-0 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 text-xs text-slate-500 truncate tabular-nums">
                          {item.file.name} · {formatFileSize(item.file.size)}
                          {item.width > 0 && item.height > 0 ? ` · ${formatResolution(item.width, item.height)}` : ''}
                        </div>
                        {item.status === 'uploading' ? (
                          <button
                            type="button"
                            onClick={() => abortMapRef.current.get(item.localId)?.()}
                            className="inline-flex items-center gap-1 text-xs text-rose-500 hover:text-rose-400 cursor-pointer shrink-0"
                          >
                            <StopCircle className="w-4 h-4" />
                            <span>{isEn ? 'Cancel' : 'لغو'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => removeItem(item.localId)}
                            className="p-1 text-slate-400 hover:text-rose-500 transition cursor-pointer shrink-0"
                            aria-label={isEn ? 'Remove' : 'حذف از صف'}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          disabled={item.status === 'uploading' || item.status === 'done'}
                          value={item.title}
                          onChange={(e) => updateItem(item.localId, { title: e.target.value })}
                          placeholder={isEn ? 'Video title' : 'عنوان ویدیو'}
                          className={`px-3 py-2 rounded-lg border text-xs outline-none ${
                            isLightMode
                              ? 'bg-white border-slate-300 text-slate-900 focus:border-blue-600'
                              : 'bg-black/40 border-white/10 text-white focus:border-blue-500'
                          }`}
                        />

                        <select
                          disabled={item.status === 'uploading' || item.status === 'done' || Boolean(targetLockedCat)}
                          value={item.categoryId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            const chosen = uploadableCategories.find((c) => c.id === nextId);
                            updateItem(item.localId, {
                              categoryId: nextId,
                              department: item.department || chosen?.ownerDepartment || '',
                            });
                          }}
                          className={`px-3 py-2 rounded-lg border text-xs outline-none cursor-pointer disabled:opacity-70 ${
                            isLightMode
                              ? 'bg-white border-slate-300 text-slate-900'
                              : 'bg-black/40 border-white/10 text-white'
                          }`}
                        >
                          {orderedUploadable.map(({ category: c, depth }) => (
                            <option key={c.id} value={c.id}>
                              {formatIndentedCategoryLabel(c.name, depth)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <textarea
                        rows={2}
                        disabled={item.status === 'uploading' || item.status === 'done'}
                        value={item.description}
                        onChange={(e) => updateItem(item.localId, { description: e.target.value })}
                        placeholder={isEn ? 'Short description...' : 'توضیحات ویدیو...'}
                        className={`w-full px-3 py-2 rounded-lg border text-xs outline-none resize-none ${
                          isLightMode
                            ? 'bg-white border-slate-300 text-slate-900 focus:border-blue-600'
                            : 'bg-black/40 border-white/10 text-white focus:border-blue-500'
                        }`}
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <input
                          type="text"
                          disabled={item.status === 'uploading' || item.status === 'done'}
                          value={item.tagsInput}
                          onChange={(e) => updateItem(item.localId, { tagsInput: e.target.value })}
                          placeholder={isEn ? 'Tags (comma separated)' : 'تگ‌ها (با ویرگول جدا کنید)'}
                          className={`px-3 py-1.5 rounded-lg border text-xs outline-none ${
                            isLightMode
                              ? 'bg-white border-slate-300 text-slate-900'
                              : 'bg-black/40 border-white/10 text-white'
                          }`}
                        />
                        <input
                          type="text"
                          disabled={item.status === 'uploading' || item.status === 'done'}
                          value={item.department}
                          onChange={(e) => updateItem(item.localId, { department: e.target.value })}
                          placeholder={isEn ? 'Department / Unit' : 'واحد سازمانی (مثلاً منابع انسانی)'}
                          className={`px-3 py-1.5 rounded-lg border text-xs outline-none ${
                            isLightMode
                              ? 'bg-white border-slate-300 text-slate-900'
                              : 'bg-black/40 border-white/10 text-white'
                          }`}
                        />
                        <input
                          type="text"
                          disabled={item.status === 'uploading' || item.status === 'done'}
                          value={item.speaker}
                          onChange={(e) => updateItem(item.localId, { speaker: e.target.value })}
                          placeholder={isEn ? 'Presenter / Speaker' : 'ارائه‌دهنده / مدرس'}
                          className={`px-3 py-1.5 rounded-lg border text-xs outline-none ${
                            isLightMode
                              ? 'bg-white border-slate-300 text-slate-900'
                              : 'bg-black/40 border-white/10 text-white'
                          }`}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-xs pt-0.5">
                        <div className="inline-flex items-center gap-1.5">
                          <select
                            disabled={item.status === 'uploading' || item.status === 'done'}
                            value={item.visibility}
                            onChange={(e) =>
                              updateItem(item.localId, {
                                visibility:
                                  e.target.value === 'private'
                                    ? 'private'
                                    : e.target.value === 'internal'
                                    ? 'internal'
                                    : 'public',
                              })
                            }
                            className={`px-2 py-1 rounded border text-xs outline-none ${
                              isLightMode
                                ? 'bg-white border-slate-300 text-slate-800'
                                : 'bg-black/40 border-white/10 text-slate-200'
                            }`}
                          >
                            <option value="public">{isEn ? 'Public (Everyone)' : 'عمومی (صفحه اصلی سازمان)'}</option>
                            <option value="internal">{isEn ? 'Internal (Signed-in only)' : 'داخلی (فقط کاربران لاگین‌شده)'}</option>
                            <option value="private">{isEn ? 'Only Me (Private)' : 'فقط خودم (خصوصی)'}</option>
                          </select>
                          <FieldInfoTooltip
                            title={isEn ? 'Video Visibility' : 'سطح نمایش ویدیو'}
                            whatIsIt={
                              isEn
                                ? 'Defines who can see and play this video across the corporate portal.'
                                : 'تعیین می‌کند چه کاربرانی مجاز به مشاهده و پخش این ویدیو هستند.'
                            }
                            whyNeeded={
                              isEn
                                ? 'Prevents sensitive or personal draft recordings from appearing on the public homepage.'
                                : 'از نمایش ناخواسته ویدیوهای داخلی یا خصوصی روی صفحه عمومی سازمان جلوگیری می‌کند.'
                            }
                            example={
                              isEn
                                ? 'Public: everyone · Internal: logged-in staff · Only Me: uploader & super admin.'
                                : 'عمومی: همه بازدیدکنندگان · داخلی: کاربران لاگین‌شده · فقط خودم: فقط آپلودکننده و سوپرادمین.'
                            }
                            isLightMode={isLightMode}
                            isEn={isEn}
                          />
                        </div>

                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            disabled={item.status === 'uploading' || item.status === 'done'}
                            checked={item.draft}
                            onChange={(e) => updateItem(item.localId, { draft: e.target.checked })}
                          />
                          <span>{isEn ? 'Save as Draft' : 'ذخیره به عنوان پیش‌نویس'}</span>
                        </label>

                        {permissions?.isSuperAdmin && (
                          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              disabled={item.status === 'uploading' || item.status === 'done'}
                              checked={item.featured}
                              onChange={(e) => updateItem(item.localId, { featured: e.target.checked })}
                            />
                            <span>{isEn ? 'Feature on Homepage' : 'نمایش ویژه در صفحه اصلی'}</span>
                          </label>
                        )}
                      </div>

                      {/* Per-video Interaction Permissions */}
                      <div
                        className={`flex flex-wrap items-center gap-4 text-xs pt-2 border-t ${
                          isLightMode ? 'border-slate-100 text-slate-700' : 'border-white/5 text-slate-300'
                        }`}
                      >
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            disabled={item.status === 'uploading' || item.status === 'done'}
                            checked={item.allowDownload}
                            onChange={(e) => updateItem(item.localId, { allowDownload: e.target.checked })}
                          />
                          <span>{isEn ? 'Allow Download' : 'اجازه دانلود'}</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            disabled={item.status === 'uploading' || item.status === 'done'}
                            checked={item.allowShare}
                            onChange={(e) => updateItem(item.localId, { allowShare: e.target.checked })}
                          />
                          <span>{isEn ? 'Allow Share' : 'اجازه اشتراک‌گذاری'}</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            disabled={item.status === 'uploading' || item.status === 'done'}
                            checked={item.allowLike}
                            onChange={(e) => updateItem(item.localId, { allowLike: e.target.checked })}
                          />
                          <span>{isEn ? 'Allow Like' : 'اجازه لایک'}</span>
                        </label>
                        <FieldInfoTooltip
                          title={isEn ? 'Viewer Permissions' : 'مجوزهای تعامل بیننده'}
                          whatIsIt={
                            isEn
                              ? 'Controls whether viewers can download, share, or like this specific video.'
                              : 'تعیین می‌کند بینندگان اجازه دانلود فایل، کپی لینک اشتراک یا پسندیدن این ویدیو را داشته باشند.'
                          }
                          whyNeeded={
                            isEn
                              ? 'Allows restricting confidential or view-only training videos from being downloaded or reshared.'
                              : 'برای ویدیوهای آموزشی یا محرمانه‌ای که فقط باید به‌صورت آنلاین پخش شوند کاربرد دارد.'
                          }
                          example={
                            isEn
                              ? 'Disable Download to keep videos streaming-only in the browser.'
                              : 'با خاموش کردن گزینه اجازه دانلود، دکمه و مسیر دانلود برای کاربران مسدود می‌شود.'
                          }
                          isLightMode={isLightMode}
                          isEn={isEn}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Progress / Status row */}
                  {item.status === 'uploading' && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="text-blue-500 font-medium">
                          {isEn ? 'Uploading to server...' : 'در حال آپلود روی سرور...'}
                        </span>
                        <span className="font-mono">
                          {formatFileSize(item.loadedBytes)} / {formatFileSize(item.file.size)} ({item.progress}%)
                        </span>
                      </div>
                      <div className={`h-2 rounded-full overflow-hidden ${isLightMode ? 'bg-slate-200' : 'bg-white/10'}`}>
                        <div
                          className="h-full bg-blue-600 transition-all duration-150"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {item.status === 'done' && (
                    <div className="flex items-center gap-2 text-xs text-emerald-500 font-medium">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isEn ? 'Uploaded successfully' : 'آپلود با موفقیت انجام شد'}</span>
                    </div>
                  )}

                  {(item.status === 'error' || item.status === 'canceled') && (
                    <div className="flex items-center gap-2 text-xs text-rose-500">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{item.error}</span>
                    </div>
                  )}
                </div>
              ))}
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
                : `${doneCount} آپلود شده · ${readyCount} آماده ارسال`
              : isEn
              ? 'No files selected'
              : 'فایلی انتخاب نشده است'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBatchRunning}
              onClick={onClose}
              className={`px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-40 ${
                isLightMode
                  ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'border-white/15 text-slate-200 hover:bg-white/5'
              }`}
            >
              {doneCount > 0 && readyCount === 0 ? (isEn ? 'Done' : 'بستن') : isEn ? 'Cancel' : 'انصراف'}
            </button>
            <button
              type="button"
              disabled={readyCount === 0 || isBatchRunning}
              onClick={startUploadQueue}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer disabled:opacity-50"
            >
              {isBatchRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>
                {isBatchRunning
                  ? isEn
                    ? 'Uploading...'
                    : 'در حال آپلود...'
                  : isEn
                  ? `Start Upload (${readyCount})`
                  : `شروع آپلود (${readyCount})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
