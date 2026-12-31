import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Film,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { ReportVideoModal } from './ReportVideoModal';
import { CinemaVideoPlayer } from './CinemaVideoPlayer';
import { VideoGalleryItemDto } from '../../types';
import {
  fetchPublicGalleryBootstrap,
  fetchPublicVideoDetail,
  toggleVideoLike,
  trackVideoShare,
  trackVideoView,
} from '../../services/galleryApi';
import { AppToast, AppToastMessage } from '../common/AppToast';

interface FullscreenSharePlayerProps {
  videoId: string;
  isAuthenticated: boolean;
  isRtl: boolean;
  isEn: boolean;
  isLightMode: boolean;
  onClose: () => void;
}

export const FullscreenSharePlayer: React.FC<FullscreenSharePlayerProps> = ({
  videoId,
  isAuthenticated,
  isRtl,
  isEn,
  isLightMode,
  onClose,
}) => {
  const viewTrackedRef = useRef<string | null>(null);
  const [video, setVideo] = useState<VideoGalleryItemDto | null>(null);
  const [allowAnonymousDownload, setAllowAnonymousDownload] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [liked, setLiked] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [toast, setToast] = useState<AppToastMessage | null>(null);

  const showToast = (type: AppToastMessage['type'], text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 3000);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setMediaError(false);
    setPlaybackSpeed(1);

    try {
      const savedLikes: string[] = JSON.parse(localStorage.getItem('vg_liked_ids') || '[]');
      setLiked(savedLikes.includes(videoId));
    } catch {
      setLiked(false);
    }

    Promise.all([
      fetchPublicVideoDetail(videoId),
      fetchPublicGalleryBootstrap().catch(() => null),
    ])
      .then(([detailRes, bootstrap]) => {
        if (cancelled) return;
        setVideo(detailRes.video);
        if (bootstrap?.settings) {
          setAllowAnonymousDownload(Boolean(bootstrap.settings.allowAnonymousDownload));
        }
        if (viewTrackedRef.current !== videoId) {
          viewTrackedRef.current = videoId;
          trackVideoView(videoId)
            .then((res) => {
              if (cancelled) return;
              setVideo((prev) => (prev ? { ...prev, viewsCount: res.viewsCount } : prev));
            })
            .catch(() => {});
        }
      })
      .catch((err: any) => {
        if (cancelled) return;
        setError(
          err?.message ||
            (isEn
              ? 'This video is unavailable or you do not have access.'
              : 'این ویدیو در دسترس نیست یا مجوز مشاهده آن را ندارید.')
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [videoId, isEn]);

  const copyShareUrl = async (mode: 'gallery' | 'watch') => {
    if (!video) return;
    try {
      const url = new URL(window.location.origin + '/');
      url.searchParams.set(mode === 'watch' ? 'watch' : 'video', video.id);
      await navigator.clipboard.writeText(url.toString());
      void trackVideoShare(video.id, mode).catch(() => {});
      showToast(
        'success',
        mode === 'watch'
          ? isEn
            ? 'Full-viewport player link copied.'
            : 'لینک پخش تمام‌صفحه مرورگر کپی شد.'
          : isEn
          ? 'Gallery video link copied.'
          : 'لینک اشتراک‌گذاری در گالری کپی شد.'
      );
    } catch {
      showToast('error', isEn ? 'Could not copy link.' : 'کپی لینک با خطا مواجه شد.');
    }
  };

  const handleToggleLike = async () => {
    if (!video || video.allowLike === false) return;
    const nextLiked = !liked;
    setLiked(nextLiked);
    try {
      const res = await toggleVideoLike(video.id, nextLiked ? 'like' : 'unlike');
      setVideo((prev) => (prev ? { ...prev, likesCount: res.likesCount } : prev));
      const saved: string[] = JSON.parse(localStorage.getItem('vg_liked_ids') || '[]');
      const set = new Set(saved);
      if (nextLiked) set.add(video.id);
      else set.delete(video.id);
      localStorage.setItem('vg_liked_ids', JSON.stringify(Array.from(set)));
    } catch (err: any) {
      setLiked(!nextLiked);
      showToast('error', err?.message || (isEn ? 'Could not update like.' : 'ثبت پسند با خطا مواجه شد.'));
    }
  };

  const canDownload = Boolean(
    video && video.allowDownload !== false && (allowAnonymousDownload || isAuthenticated)
  );
  const canShare = Boolean(video && video.allowShare !== false);
  const canLike = Boolean(video && video.allowLike !== false);

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 w-screen h-screen bg-black z-[13000] overflow-hidden flex items-center justify-center select-none"
    >
      <AppToast
        toast={toast}
        isLightMode={isLightMode}
        isRtl={isRtl}
        onDismiss={() => setToast(null)}
      />

      {loading ? (
        <div className="cinema-player-ui flex flex-col items-center gap-3" style={{ color: '#ffffff' }}>
          <Loader2 className="w-9 h-9 animate-spin text-rose-500" />
          <span className="text-xs" style={{ color: '#f8fafc' }}>
            {isEn ? 'Loading video...' : 'در حال بارگذاری ویدیو...'}
          </span>
        </div>
      ) : error || !video ? (
        <div
          className="cinema-player-ui max-w-md mx-auto px-6 py-8 rounded-2xl border border-white/10 text-center space-y-4"
          style={{ backgroundColor: 'rgba(24,24,27,0.92)', color: '#ffffff' }}
        >
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <p className="text-sm font-medium leading-relaxed" style={{ color: '#f1f5f9' }}>
            {error}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold transition cursor-pointer"
            style={{ color: '#ffffff' }}
          >
            {isRtl ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            <span style={{ color: '#ffffff' }}>{isEn ? 'Back to Gallery' : 'بازگشت به گالری'}</span>
          </button>
        </div>
      ) : mediaError ? (
        <div
          className="cinema-player-ui max-w-md mx-auto px-6 py-8 rounded-2xl border border-white/10 text-center space-y-4"
          style={{ backgroundColor: 'rgba(24,24,27,0.92)', color: '#ffffff' }}
        >
          <Film className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-sm font-medium" style={{ color: '#f1f5f9' }}>
            {isEn
              ? 'This video format could not be streamed directly in your browser.'
              : 'پخش مستقیم این فایل در مرورگر امکان‌پذیر نشد.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {canDownload && (
              <a
                href={video.downloadUrl}
                className="px-4 py-2 rounded-xl bg-white text-xs font-semibold hover:bg-slate-200 transition"
                style={{ color: '#0f172a' }}
              >
                {isEn ? 'Download Video' : 'دانلود ویدیو'}
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-white/25 text-xs font-medium hover:bg-white/10 transition cursor-pointer"
              style={{ color: '#ffffff' }}
            >
              {isEn ? 'Back to Gallery' : 'بازگشت به گالری'}
            </button>
          </div>
        </div>
      ) : (
        <CinemaVideoPlayer
          video={video}
          isEn={isEn}
          isRtl={isRtl}
          liked={liked}
          canLike={canLike}
          canShare={canShare}
          canDownload={canDownload}
          playbackSpeed={playbackSpeed}
          onChangePlaybackSpeed={setPlaybackSpeed}
          onToggleLike={() => void handleToggleLike()}
          onCopyLink={(mode) => void copyShareUrl(mode)}
          onOpenReport={() => setReportOpen(true)}
          onBack={onClose}
          onMediaError={() => setMediaError(true)}
          mode="viewport"
          reportOpen={reportOpen}
        />
      )}

      {video && (
        <ReportVideoModal
          open={reportOpen}
          videoId={video.id}
          videoTitle={video.title}
          isEn={isEn}
          isRtl={isRtl}
          isLightMode={isLightMode}
          onClose={() => setReportOpen(false)}
          onSubmitted={() =>
            showToast('success', isEn ? 'Report submitted.' : 'گزارش شما ثبت شد.')
          }
        />
      )}
    </div>
  );
};
