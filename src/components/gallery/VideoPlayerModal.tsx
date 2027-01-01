import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Play,
  Download,
  Share2,
  Check,
  ThumbsUp,
  Clock,
  Eye,
  Calendar,
  Building2,
  User,
  Film,
  Maximize2,
  Link2,
  ExternalLink,
  ChevronDown,
  Flag,
} from 'lucide-react';
import { ModalHeaderControls } from '../common/ModalHeaderControls';
import { ReportVideoModal } from './ReportVideoModal';
import { CinemaVideoPlayer } from './CinemaVideoPlayer';
import { VideoGalleryItemDto } from '../../types';
import {
  fetchPublicVideoDetail,
  formatDuration,
  formatFileSize,
  formatPersianDate,
  formatResolution,
  toggleVideoLike,
  trackVideoShare,
  trackVideoView,
} from '../../services/galleryApi';
import { useScrollLock } from '../../utils/useScrollLock';

interface VideoPlayerModalProps {
  video: VideoGalleryItemDto | null;
  allowDownload?: boolean;
  isRtl?: boolean;
  isEn?: boolean;
  isLightMode?: boolean;
  onClose: () => void;
  onSelectVideo: (video: VideoGalleryItemDto) => void;
  onSelectTag?: (tag: string) => void;
  onVideoUpdated?: (video: VideoGalleryItemDto) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  video,
  allowDownload = false,
  isRtl = true,
  isEn = false,
  isLightMode = false,
  onClose,
  onSelectVideo,
  onSelectTag,
  onVideoUpdated,
}) => {
  const fullscreenTriggerRef = useRef<(() => void) | null>(null);
  const [detail, setDetail] = useState<VideoGalleryItemDto | null>(video);
  const [related, setRelated] = useState<VideoGalleryItemDto[]>([]);
  const [loadingRelated, setLoadingRelated] = useState(false);
  const [copiedLink, setCopiedLink] = useState<'gallery' | 'watch' | null>(null);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const shareMenuRef = useRef<HTMLDivElement | null>(null);
  const [liked, setLiked] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [mediaError, setMediaError] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const viewTrackedRef = useRef<string | null>(null);

  useScrollLock(Boolean(video));

  useEffect(() => {
    setDetail(video);
    setMediaError(false);
    setCopiedLink(null);
    setShareMenuOpen(false);
    setPlaybackSpeed(1);
    if (!video) {
      setIsMaximized(false);
      return;
    }

    try {
      const savedLikes: string[] = JSON.parse(localStorage.getItem('vg_liked_ids') || '[]');
      setLiked(savedLikes.includes(video.id));
    } catch {
      setLiked(false);
    }

    let cancelled = false;
    setLoadingRelated(true);
    fetchPublicVideoDetail(video.id)
      .then((res) => {
        if (cancelled) return;
        setDetail(res.video);
        setRelated(res.related || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingRelated(false);
      });

    if (viewTrackedRef.current !== video.id) {
      viewTrackedRef.current = video.id;
      trackVideoView(video.id)
        .then((res) => {
          if (cancelled) return;
          setDetail((prev) => {
            if (!prev || prev.id !== video.id) return prev;
            const next = { ...prev, viewsCount: res.viewsCount };
            onVideoUpdated?.(next);
            return next;
          });
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [video?.id]);

  // Escape closes modal when not in OS fullscreen or report modal
  useEffect(() => {
    if (!video || reportOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [video, reportOpen, onClose]);

  useEffect(() => {
    if (!shareMenuOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (shareMenuRef.current && !shareMenuRef.current.contains(e.target as Node)) {
        setShareMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [shareMenuOpen]);

  if (!video || !detail) return null;

  const canDownload = Boolean(allowDownload && detail.allowDownload !== false);
  const canShare = detail.allowShare !== false;
  const canLike = detail.allowLike !== false;

  const handleCopyLink = async (mode: 'gallery' | 'watch') => {
    try {
      const url = new URL(window.location.origin + '/');
      url.searchParams.set(mode === 'watch' ? 'watch' : 'video', detail.id);
      await navigator.clipboard.writeText(url.toString());
      setCopiedLink(mode);
      setShareMenuOpen(false);
      void trackVideoShare(detail.id, mode).then((res) => {
        setDetail((prev) => {
          if (!prev || prev.id !== detail.id) return prev;
          const next = { ...prev, sharesCount: res.sharesCount };
          onVideoUpdated?.(next);
          return next;
        });
      }).catch(() => {});
      window.setTimeout(() => setCopiedLink(null), 2200);
    } catch {
      setCopiedLink(null);
    }
  };

  const handleOpenFullViewport = () => {
    void trackVideoShare(detail.id, 'watch').catch(() => {});
    const url = new URL(window.location.origin + '/');
    url.searchParams.set('watch', detail.id);
    window.location.assign(url.toString());
  };

  const handleToggleLike = async () => {
    const nextLiked = !liked;
    setLiked(nextLiked);
    try {
      const res = await toggleVideoLike(detail.id, nextLiked ? 'like' : 'unlike');
      setDetail((prev) => {
        if (!prev) return prev;
        const next = { ...prev, likesCount: res.likesCount };
        onVideoUpdated?.(next);
        return next;
      });
      const saved: string[] = JSON.parse(localStorage.getItem('vg_liked_ids') || '[]');
      const set = new Set(saved);
      if (nextLiked) set.add(detail.id);
      else set.delete(detail.id);
      localStorage.setItem('vg_liked_ids', JSON.stringify(Array.from(set)));
    } catch {
      setLiked(!nextLiked);
    }
  };

  const resolutionLabel = formatResolution(detail.width, detail.height);
  const durationLabel = formatDuration(detail.durationSeconds);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      data-modal-backdrop="true"
      className={`fixed top-0 left-0 right-0 bottom-8 z-[12000] flex transition-all duration-200 ${
        isMaximized
          ? 'p-0'
          : 'items-start justify-center overflow-y-auto overscroll-contain bg-black/85 modal-backdrop-blur p-3 sm:p-6'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={detail.title}
    >
      <div
        className={`relative flex flex-col overflow-hidden transition-all duration-200 ${
          isMaximized
            ? 'w-full h-full max-w-none max-h-full rounded-none border-none'
            : 'w-full max-w-6xl rounded-2xl border shadow-2xl my-auto'
        } ${
          isLightMode
            ? 'bg-white text-slate-900 border-slate-200'
            : 'bg-[#0b0e14] text-slate-100 border-white/10'
        }`}
      >
        {/* Top Modal Bar */}
        <div
          className={`flex items-center justify-between gap-4 px-5 py-3 border-b shrink-0 ${
            isLightMode ? 'border-slate-200 bg-slate-50/80' : 'border-white/10 bg-white/[0.02]'
          }`}
        >
          <div className="min-w-0 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate font-medium text-slate-700 dark:text-slate-200">{detail.categoryName}</span>
            {detail.department && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{detail.department}</span>
              </>
            )}
            {resolutionLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-mono">{resolutionLabel}</span>
              </>
            )}
          </div>
          <ModalHeaderControls
            onClose={onClose}
            onMaximizeToggle={() => setIsMaximized((prev) => !prev)}
            isMaximized={isMaximized}
            isLightMode={isLightMode}
            isEn={isEn}
          />
        </div>

        <div className={`grid grid-cols-1 lg:grid-cols-12 ${isMaximized ? 'flex-1 overflow-y-auto overscroll-contain' : ''}`}>
          {/* Primary Video + Details Column */}
          <div className="lg:col-span-8 flex flex-col">
            <div className="relative aspect-video bg-black w-full">
              {!mediaError ? (
                <CinemaVideoPlayer
                  video={detail}
                  isEn={isEn}
                  isRtl={isRtl}
                  liked={liked}
                  canLike={canLike}
                  canShare={canShare}
                  canDownload={canDownload}
                  playbackSpeed={playbackSpeed}
                  onChangePlaybackSpeed={setPlaybackSpeed}
                  onToggleLike={() => void handleToggleLike()}
                  onCopyLink={(mode) => void handleCopyLink(mode)}
                  onOpenReport={() => setReportOpen(true)}
                  onOpenFullViewport={handleOpenFullViewport}
                  onMediaError={() => setMediaError(true)}
                  mode="modal"
                  reportOpen={reportOpen}
                  fullscreenTriggerRef={fullscreenTriggerRef}
                />
              ) : (
                <div className="cinema-player-ui w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center" style={{ color: '#ffffff' }}>
                  <Film className="w-10 h-10 text-slate-400" />
                  <p className="text-sm font-medium" style={{ color: '#f1f5f9' }}>
                    {isEn
                      ? 'This video format could not be streamed in your browser.'
                      : 'پخش مستقیم این فایل در مرورگر امکان‌پذیر نشد (ممکن است فایل حذف شده یا فرمت آن توسط مرورگر پشتیبانی نشود).'}
                  </p>
                  {canDownload && (
                    <a
                      href={detail.downloadUrl}
                      className="px-4 py-2 rounded-lg bg-white text-xs font-semibold hover:bg-slate-200 transition"
                      style={{ color: '#0f172a' }}
                    >
                      {isEn ? 'Download file instead' : 'دانلود فایل ویدیو'}
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Metadata & Controls Bar */}
            <div className="p-5 sm:p-6 space-y-5">
              <div className="space-y-2.5">
                <h2
                  className={`text-xl sm:text-2xl font-bold leading-snug tracking-tight ${
                    isLightMode ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  {detail.title}
                </h2>
                <div
                  className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums ${
                    isLightMode ? 'text-slate-600' : 'text-slate-400'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5" />
                    {detail.viewsCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')} {isEn ? 'views' : 'بازدید'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    {formatPersianDate(detail.createdAt, isEn)}
                  </span>
                  {durationLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Clock className="w-3.5 h-3.5" />
                        {durationLabel}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{formatFileSize(detail.sizeBytes)}</span>
                </div>
              </div>

              {/* Action Strip */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 py-3.5 border-y ${
                  isLightMode ? 'border-slate-200' : 'border-white/10'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  {canLike && (
                    <button
                      type="button"
                      onClick={handleToggleLike}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                        liked
                          ? 'bg-blue-600 text-white border-blue-600'
                          : isLightMode
                          ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200'
                          : 'bg-white/5 hover:bg-white/10 text-slate-200 border-white/10'
                      }`}
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                      <span className="tabular-nums">
                        {detail.likesCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
                      </span>
                    </button>
                  )}

                  {canShare && (
                    <div className="relative" ref={shareMenuRef}>
                      <button
                        type="button"
                        onClick={() => setShareMenuOpen((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                          isLightMode
                            ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200'
                            : 'bg-white/5 hover:bg-white/10 text-slate-200 border-white/10'
                        }`}
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Share2 className="w-3.5 h-3.5" />}
                        <span>
                          {copiedLink === 'watch'
                            ? isEn
                              ? 'Watch link copied'
                              : 'لینک تمام‌صفحه کپی شد'
                            : copiedLink === 'gallery'
                            ? isEn
                              ? 'Gallery link copied'
                              : 'لینک گالری کپی شد'
                            : isEn
                            ? 'Share'
                            : 'اشتراک‌گذاری'}
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                      </button>

                      {shareMenuOpen && (
                        <div
                          className={`absolute ${isRtl ? 'right-0' : 'left-0'} bottom-full mb-2 w-64 rounded-xl border shadow-2xl p-1.5 z-50 ${
                            isLightMode
                              ? 'bg-white border-slate-200 text-slate-800'
                              : 'bg-[#121621] border-white/15 text-slate-100'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void handleCopyLink('gallery')}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition cursor-pointer text-start ${
                              isLightMode ? 'hover:bg-slate-100' : 'hover:bg-white/10'
                            }`}
                          >
                            <Share2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                            <span>{isEn ? 'Copy gallery link' : 'کپی لینک اشتراک‌گذاری در گالری'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyLink('watch')}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition cursor-pointer text-start ${
                              isLightMode ? 'hover:bg-slate-100' : 'hover:bg-white/10'
                            }`}
                          >
                            <Link2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            <span>{isEn ? 'Copy full-viewport link' : 'کپی لینک پخش تمام‌صفحه مرورگر'}</span>
                          </button>
                          <div className={`my-1 border-t ${isLightMode ? 'border-slate-200' : 'border-white/10'}`} />
                          <button
                            type="button"
                            onClick={handleOpenFullViewport}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition cursor-pointer text-start ${
                              isLightMode ? 'hover:bg-slate-100' : 'hover:bg-white/10'
                            }`}
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            <span>{isEn ? 'Open full-viewport player' : 'باز کردن در حالت تمام‌صفحه مرورگر'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {canDownload && (
                    <a
                      href={detail.downloadUrl}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition whitespace-nowrap shrink-0 ${
                        isLightMode
                          ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200'
                          : 'bg-white/5 hover:bg-white/10 text-slate-200 border-white/10'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Download' : 'دانلود'}</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => setReportOpen(true)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                      isLightMode
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                        : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/25'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Report' : 'گزارش'}</span>
                  </button>
                </div>

                {/* Playback speed selector */}
                <div className="flex items-center gap-1.5">
                  <span className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    {isEn ? 'Speed:' : 'سرعت:'}
                  </span>
                  <div
                    className={`flex items-center p-0.5 rounded-lg border ${
                      isLightMode ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'
                    }`}
                  >
                    {SPEED_OPTIONS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setPlaybackSpeed(spd)}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono tabular-nums transition cursor-pointer ${
                          playbackSpeed === spd
                            ? isLightMode
                              ? 'bg-white text-slate-900 shadow-xs font-semibold'
                              : 'bg-white/15 text-white font-semibold'
                            : isLightMode
                            ? 'text-slate-600 hover:text-slate-900'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {spd}×
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      fullscreenTriggerRef.current?.();
                    }}
                    className={`p-2 rounded-lg border transition cursor-pointer ${
                      isLightMode
                        ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                    }`}
                    title={isEn ? 'Fullscreen (F)' : 'تمام‌صفحه (F)'}
                    aria-label={isEn ? 'Fullscreen' : 'تمام‌صفحه'}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Description */}
              {detail.description ? (
                <p
                  className={`text-sm leading-7 whitespace-pre-line max-w-[75ch] ${
                    isLightMode ? 'text-slate-700' : 'text-slate-300'
                  }`}
                >
                  {detail.description}
                </p>
              ) : (
                <p className={`text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-500'}`}>
                  {isEn ? 'No description provided for this video.' : 'توضیحاتی برای این ویدیو ثبت نشده است.'}
                </p>
              )}

              {/* Speaker / Unit / Tags */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs">
                {detail.department && (
                  <span className={`inline-flex items-center gap-1.5 ${isLightMode ? 'text-slate-700' : 'text-slate-300'}`}>
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    <span>{detail.department}</span>
                  </span>
                )}
                {detail.speaker && (
                  <span className={`inline-flex items-center gap-1.5 ${isLightMode ? 'text-slate-700' : 'text-slate-300'}`}>
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>{detail.speaker}</span>
                  </span>
                )}
              </div>

              {detail.tags && detail.tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2">
                  {detail.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        onSelectTag?.(tag);
                        onClose();
                      }}
                      className={`text-xs transition cursor-pointer hover:underline underline-offset-4 ${
                        isLightMode ? 'text-blue-700 hover:text-blue-900' : 'text-blue-400 hover:text-blue-300'
                      }`}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Related Videos Column */}
          <aside
            className={`lg:col-span-4 border-t lg:border-t-0 ${
              isRtl ? 'lg:border-r' : 'lg:border-l'
            } p-5 space-y-4 ${
              isLightMode ? 'border-slate-200 bg-slate-50/60' : 'border-white/10 bg-white/[0.015]'
            }`}
          >
            <h3 className={`text-sm font-semibold ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
              {isEn ? 'Related Videos' : 'ویدیوهای مرتبط'}
            </h3>

            {loadingRelated && (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className={`h-20 rounded-xl animate-pulse ${isLightMode ? 'bg-slate-200/70' : 'bg-white/5'}`}
                  />
                ))}
              </div>
            )}

            {!loadingRelated && related.length === 0 && (
              <p className={`text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-500'}`}>
                {isEn ? 'No related videos yet.' : 'ویدیوی مرتبط دیگری در این دسته ثبت نشده است.'}
              </p>
            )}

            <div className="space-y-3">
              {related.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectVideo(item)}
                  className={`w-full flex gap-3 p-2 rounded-xl text-start transition cursor-pointer group ${
                    isLightMode ? 'hover:bg-white' : 'hover:bg-white/5'
                  }`}
                >
                  <div className="relative w-32 aspect-video rounded-lg overflow-hidden shrink-0 bg-slate-900">
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-slate-800">
                        <Play className="w-5 h-5 text-slate-400" />
                      </div>
                    )}
                    {item.durationSeconds > 0 && (
                      <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono tabular-nums">
                        {formatDuration(item.durationSeconds)}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 py-0.5 space-y-1">
                    <div
                      className={`text-xs font-semibold line-clamp-2 leading-snug ${
                        isLightMode ? 'text-slate-900' : 'text-slate-100'
                      }`}
                    >
                      {item.title}
                    </div>
                    <div className={`text-[11px] truncate ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                      {item.categoryName}
                    </div>
                    <div
                      className={`text-[11px] tabular-nums ${isLightMode ? 'text-slate-500' : 'text-slate-500'}`}
                    >
                      {item.viewsCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')} {isEn ? 'views' : 'بازدید'}
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <div className={`pt-4 border-t text-[11px] leading-relaxed ${isLightMode ? 'border-slate-200 text-slate-500' : 'border-white/10 text-slate-500'}`}>
              {isEn
                ? 'Shortcuts: Space play/pause · ←/→ seek 10s · M mute · F fullscreen · Esc close'
                : 'کلیدهای میانبر: Space پخش/توقف · پیکان چپ و راست جابه‌جایی ۱۰ ثانیه · M بی‌صدا · F تمام‌صفحه · Esc بستن'}
            </div>
          </aside>
        </div>
      </div>
      <ReportVideoModal
        open={reportOpen}
        videoId={detail.id}
        videoTitle={detail.title}
        isEn={isEn}
        isRtl={isRtl}
        isLightMode={isLightMode}
        onClose={() => setReportOpen(false)}
      />
    </div>,
    document.body
  );
};
