import {
  VideoCategoryItem,
  VideoGalleryItemDto,
  VideoGalleryPermissions,
  VideoGallerySettings,
} from '../types';
import { getAuthToken } from './httpAuth';

export interface PublicGalleryBootstrap {
  settings: VideoGallerySettings;
  authenticated: boolean;
  categories: VideoCategoryItem[];
  featuredVideo: VideoGalleryItemDto | null;
  totalVideos: number;
  totalViews: number;
  popularTags: { tag: string; count: number }[];
}

export interface StoragePathTestResult {
  valid: boolean;
  exists: boolean;
  writable: boolean;
  created: boolean;
  resolvedPath: string;
  error?: string;
  diskTotalBytes?: number;
  diskFreeBytes?: number;
  diskUsedBytes?: number;
  usedByGalleryBytes?: number;
  fileCount?: number;
}

export interface GalleryOverviewStats {
  totalVideos: number;
  publishedVideos: number;
  draftVideos: number;
  featuredVideos: number;
  totalCategories: number;
  totalViews: number;
  totalLikes: number;
  totalSizeBytes: number;
}

export interface GalleryRbacSubjects {
  localGroups: { id: string; name: string; color: string; memberCount: number; type: string }[];
  adGroups: { id: string; name: string; type: string }[];
  users: { id: string; username: string; fullName: string; role: string; groupIds: string[] }[];
  policies: any[];
}

function authHeaders(json = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (json) headers['Content-Type'] = 'application/json';
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

async function parseJson<T = any>(res: Response): Promise<T> {
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(res.ok ? 'پاسخ نامعتبر از سرور دریافت شد.' : `خطای سرور (${res.status})`);
  }
  if (!res.ok || data?.success === false) {
    throw new Error(data?.error || `خطا در ارتباط با سرور (${res.status})`);
  }
  return data as T;
}

// ---------- Public Gallery ----------

export async function fetchPublicGalleryBootstrap(): Promise<PublicGalleryBootstrap> {
  const res = await fetch('/api/gallery/public/bootstrap', { headers: authHeaders(false) });
  return parseJson<PublicGalleryBootstrap>(res);
}

export async function fetchPublicVideos(params: {
  search?: string;
  categoryId?: string;
  tag?: string;
  sort?: string;
  page?: number;
  limit?: number;
  offset?: number;
}): Promise<{
  videos: VideoGalleryItemDto[];
  categoryFeaturedVideo?: VideoGalleryItemDto | null;
  total: number;
  page: number;
  limit: number;
  offset?: number;
}> {
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.categoryId) qs.set('categoryId', params.categoryId);
  if (params.tag) qs.set('tag', params.tag);
  if (params.sort) qs.set('sort', params.sort);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (typeof params.offset === 'number' && params.offset >= 0) qs.set('offset', String(params.offset));
  const res = await fetch(`/api/gallery/public/videos?${qs.toString()}`, { headers: authHeaders(false) });
  return parseJson(res);
}

export async function fetchPublicVideoDetail(
  videoId: string
): Promise<{ video: VideoGalleryItemDto; related: VideoGalleryItemDto[] }> {
  const res = await fetch(`/api/gallery/public/videos/${encodeURIComponent(videoId)}`, {
    headers: authHeaders(false),
  });
  return parseJson(res);
}

export async function trackVideoView(videoId: string): Promise<{ viewsCount: number }> {
  const res = await fetch(`/api/gallery/public/videos/${encodeURIComponent(videoId)}/view`, {
    method: 'POST',
    headers: authHeaders(true),
  });
  return parseJson(res);
}

export async function toggleVideoLike(
  videoId: string,
  action: 'like' | 'unlike' = 'like'
): Promise<{ likesCount: number }> {
  const res = await fetch(`/api/gallery/public/videos/${encodeURIComponent(videoId)}/like`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ action }),
  });
  return parseJson(res);
}

export async function trackVideoShare(
  videoId: string,
  channel: 'gallery' | 'watch' | 'native' | 'copy' = 'copy'
): Promise<{ sharesCount: number }> {
  const res = await fetch(`/api/gallery/public/videos/${encodeURIComponent(videoId)}/share`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ channel }),
  });
  return parseJson(res);
}

export function trackVideoWatchTime(videoId: string, secondsDelta: number, useBeacon = false): void {
  const clamped = Math.round(Math.max(0, Math.min(120, Number(secondsDelta) || 0)));
  if (!videoId || clamped < 1) return;
  const url = `/api/gallery/public/videos/${encodeURIComponent(videoId)}/watch`;
  const payload = JSON.stringify({ secondsDelta: clamped });
  try {
    if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'text/plain' });
      if (navigator.sendBeacon(url, blob)) return;
    }
    void fetch(url, {
      method: 'POST',
      headers: authHeaders(true),
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

// ---------- Web Push Category Subscriptions ----------

const SUBSCRIBED_CATS_KEY = 'vg_subscribed_cats';
const NOTIF_FALLBACK_CATS_KEY = 'vg_notif_fallback_cats';
const SEEN_VIDEO_IDS_KEY = 'vg_seen_video_ids';

export async function fetchPushVapidPublicKey(): Promise<string> {
  const res = await fetch('/api/gallery/public/push-vapid-key', { headers: authHeaders(false) });
  const data = await parseJson<{ publicKey: string }>(res);
  return data.publicKey;
}

export async function subscribeCategoryPush(
  categoryId: string,
  subscription: PushSubscriptionJSON
): Promise<{ subscriberCount: number }> {
  const res = await fetch(`/api/gallery/public/categories/${encodeURIComponent(categoryId)}/subscribe`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(subscription),
  });
  return parseJson(res);
}

export async function unsubscribeCategoryPush(
  categoryId: string,
  endpoint: string
): Promise<{ subscriberCount: number }> {
  const res = await fetch(`/api/gallery/public/categories/${encodeURIComponent(categoryId)}/unsubscribe`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ endpoint }),
  });
  return parseJson(res);
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getStoredSubscribedCategoryIds(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SUBSCRIBED_CATS_KEY) || '[]');
    return Array.isArray(raw) ? raw.map(String) : [];
  } catch {
    return [];
  }
}

export function setStoredSubscribedCategoryId(categoryId: string, subscribed: boolean): string[] {
  const set = new Set(getStoredSubscribedCategoryIds());
  if (subscribed) set.add(categoryId);
  else set.delete(categoryId);
  const next = Array.from(set);
  try {
    localStorage.setItem(SUBSCRIBED_CATS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function getStoredFallbackCategoryIds(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(NOTIF_FALLBACK_CATS_KEY) || '[]');
    return Array.isArray(raw) ? raw.map(String) : [];
  } catch {
    return [];
  }
}

export function setStoredFallbackCategoryId(categoryId: string, enabled: boolean): string[] {
  const set = new Set(getStoredFallbackCategoryIds());
  if (enabled) set.add(categoryId);
  else set.delete(categoryId);
  const next = Array.from(set);
  try {
    localStorage.setItem(NOTIF_FALLBACK_CATS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function getStoredSeenVideoIds(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_VIDEO_IDS_KEY) || '[]');
    return Array.isArray(raw) ? raw.map(String) : [];
  } catch {
    return [];
  }
}

export function addStoredSeenVideoIds(ids: string[]): string[] {
  const merged = Array.from(new Set([...getStoredSeenVideoIds(), ...ids.filter(Boolean)]));
  const capped = merged.slice(-250);
  try {
    localStorage.setItem(SEEN_VIDEO_IDS_KEY, JSON.stringify(capped));
  } catch {}
  return capped;
}

export function notifyNotificationSubscriptionsChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('vg:notif-subs-changed'));
  } catch {}
}

export function notifyLocalVideoPublished(categoryId: string | null | undefined, videoId: string): void {
  if (typeof window === 'undefined' || !videoId) return;
  try {
    window.dispatchEvent(new CustomEvent('vg:video-published', { detail: { categoryId: categoryId || null, videoId } }));
  } catch {}
}

// ---------- Client Watch Progress (Anonymous + Signed-in) ----------

const WATCH_PROGRESS_KEY = 'vg_watch_progress';
const MAX_WATCH_PROGRESS_ENTRIES = 300;

export interface WatchProgressEntry {
  currentTime: number;
  duration: number;
  percent: number;
  updatedAt: number;
}

export function getWatchProgressMap(): Record<string, WatchProgressEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(WATCH_PROGRESS_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return raw as Record<string, WatchProgressEntry>;
  } catch {
    return {};
  }
}

export function getVideoWatchProgress(videoId: string): WatchProgressEntry | null {
  if (!videoId) return null;
  const map = getWatchProgressMap();
  const entry = map[videoId];
  if (!entry || !Number.isFinite(entry.percent) || entry.percent <= 0) return null;
  return entry;
}

export function saveVideoWatchProgress(
  videoId: string,
  currentTime: number,
  duration: number
): WatchProgressEntry | null {
  if (typeof window === 'undefined' || !videoId) return null;
  if (!Number.isFinite(duration) || duration <= 0) return null;
  if (!Number.isFinite(currentTime) || currentTime < 1) return null;

  const isCompleted = currentTime / duration >= 0.96 || duration - currentTime <= 2;
  const percent = isCompleted
    ? 100
    : Math.max(1, Math.min(99, Math.round((currentTime / duration) * 100)));

  const entry: WatchProgressEntry = {
    currentTime: isCompleted ? duration : currentTime,
    duration,
    percent,
    updatedAt: Date.now(),
  };

  try {
    const map = getWatchProgressMap();
    map[videoId] = entry;
    const keys = Object.keys(map);
    if (keys.length > MAX_WATCH_PROGRESS_ENTRIES) {
      const sorted = keys.sort((a, b) => (map[b]?.updatedAt || 0) - (map[a]?.updatedAt || 0));
      const trimmed: Record<string, WatchProgressEntry> = {};
      for (const k of sorted.slice(0, MAX_WATCH_PROGRESS_ENTRIES)) {
        trimmed[k] = map[k];
      }
      localStorage.setItem(WATCH_PROGRESS_KEY, JSON.stringify(trimmed));
    } else {
      localStorage.setItem(WATCH_PROGRESS_KEY, JSON.stringify(map));
    }
    window.dispatchEvent(new CustomEvent('vg:progress-updated', { detail: { videoId, entry } }));
  } catch {}

  return entry;
}

// ---------- Admin Gallery ----------

export async function fetchGalleryOverview(): Promise<{
  permissions: VideoGalleryPermissions;
  stats: GalleryOverviewStats;
  uploadLimits?: { maxFileSizeMb: number; allowedExtensions: string[] };
  storage: { path: string; maxFileSizeMb: number; allowedExtensions: string[]; health: StoragePathTestResult | null } | null;
}> {
  const res = await fetch('/api/gallery/admin/overview', { headers: authHeaders(false) });
  return parseJson(res);
}

export async function fetchAdminVideos(params?: {
  search?: string;
  categoryId?: string;
  status?: string;
  visibility?: string;
  sort?: string;
}): Promise<{ permissions: VideoGalleryPermissions; videos: VideoGalleryItemDto[] }> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.categoryId) qs.set('categoryId', params.categoryId);
  if (params?.status) qs.set('status', params.status);
  if (params?.visibility) qs.set('visibility', params.visibility);
  if (params?.sort) qs.set('sort', params.sort);
  const res = await fetch(`/api/gallery/admin/videos?${qs.toString()}`, { headers: authHeaders(false) });
  return parseJson(res);
}

export async function fetchAdminCategories(): Promise<{
  permissions: VideoGalleryPermissions;
  defaultStoragePath?: string;
  categories: VideoCategoryItem[];
}> {
  const res = await fetch('/api/gallery/admin/categories', { headers: authHeaders(false) });
  return parseJson(res);
}

export async function createGalleryCategory(payload: Partial<VideoCategoryItem>): Promise<{ category: VideoCategoryItem }> {
  const res = await fetch('/api/gallery/admin/categories', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateGalleryCategory(
  id: string,
  payload: Partial<VideoCategoryItem>
): Promise<{ category: VideoCategoryItem }> {
  const res = await fetch(`/api/gallery/admin/categories/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteGalleryCategory(id: string, moveToCategoryId?: string | null): Promise<{ movedVideos: number }> {
  const qs = moveToCategoryId ? `?moveTo=${encodeURIComponent(moveToCategoryId)}` : '';
  const res = await fetch(`/api/gallery/admin/categories/${encodeURIComponent(id)}${qs}`, {
    method: 'DELETE',
    headers: authHeaders(false),
  });
  return parseJson(res);
}

export async function updateGalleryVideo(
  id: string,
  payload: Partial<{
    title: string;
    description: string;
    categoryId: string | null;
    tags: string[];
    department: string;
    speaker: string;
    visibility: 'public' | 'internal' | 'private';
    status: 'published' | 'draft';
    featured: boolean;
    categoryFeatured: boolean;
    allowDownload: boolean;
    allowShare: boolean;
    allowLike: boolean;
  }>
): Promise<{ video: VideoGalleryItemDto }> {
  const res = await fetch(`/api/gallery/admin/videos/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function bulkUpdateGalleryVideos(payload: {
  videoIds: string[];
  action: 'update' | 'delete';
  patch?: Partial<{
    visibility: 'public' | 'internal' | 'private';
    status: 'published' | 'draft';
    featured: boolean;
    categoryId: string | null;
    allowDownload: boolean;
    allowShare: boolean;
    allowLike: boolean;
  }>;
}): Promise<{ processedCount: number; skippedCount: number; errors: string[] }> {
  const res = await fetch('/api/gallery/admin/videos/bulk', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteGalleryVideo(id: string): Promise<void> {
  const res = await fetch(`/api/gallery/admin/videos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(false),
  });
  await parseJson(res);
}

export async function uploadVideoThumbnailBlob(videoId: string, blob: Blob): Promise<{ thumbnailUrl: string }> {
  const headers = authHeaders(false);
  headers['Content-Type'] = blob.type || 'image/jpeg';
  const res = await fetch(`/api/gallery/admin/videos/${encodeURIComponent(videoId)}/thumbnail`, {
    method: 'POST',
    headers,
    body: blob,
  });
  return parseJson(res);
}

export async function fetchGalleryRbacSubjects(): Promise<GalleryRbacSubjects> {
  const res = await fetch('/api/gallery/admin/subjects', { headers: authHeaders(false) });
  return parseJson(res);
}

export async function fetchGallerySettings(): Promise<{
  settings: VideoGallerySettings;
  health: StoragePathTestResult;
}> {
  const res = await fetch('/api/gallery/settings', { headers: authHeaders(false) });
  return parseJson(res);
}

export async function saveGallerySettings(payload: Partial<VideoGallerySettings>): Promise<{
  settings: VideoGallerySettings;
  health: StoragePathTestResult;
}> {
  const res = await fetch('/api/gallery/settings', {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function testGalleryStoragePath(
  storagePath: string,
  createIfMissing = false
): Promise<{ result: StoragePathTestResult }> {
  const res = await fetch('/api/gallery/settings/test-path', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ storagePath, createIfMissing }),
  });
  return parseJson(res);
}

// ---------- Client-side Streaming Upload + Auto-Thumbnail ----------

export interface ExtractedVideoMeta {
  durationSeconds: number;
  width: number;
  height: number;
  thumbnailBlob: Blob | null;
  previewDataUrl: string | null;
}

export async function extractVideoMetadataAndThumbnail(file: File): Promise<ExtractedVideoMeta> {
  return new Promise((resolve) => {
    const fallback: ExtractedVideoMeta = {
      durationSeconds: 0,
      width: 0,
      height: 0,
      thumbnailBlob: null,
      previewDataUrl: null,
    };

    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let finished = false;
    const finish = (meta: ExtractedVideoMeta) => {
      if (finished) return;
      finished = true;
      try {
        video.src = '';
        video.load();
      } catch {}
      URL.revokeObjectURL(url);
      resolve(meta);
    };

    const timeout = window.setTimeout(() => finish(fallback), 8000);

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      const targetTime = duration > 2 ? Math.min(duration * 0.15, 10) : Math.min(duration / 2, 0.5);

      const capture = () => {
        try {
          if (!width || !height) {
            window.clearTimeout(timeout);
            return finish({ durationSeconds: duration, width, height, thumbnailBlob: null, previewDataUrl: null });
          }
          const maxW = 960;
          const scale = width > maxW ? maxW / width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            window.clearTimeout(timeout);
            return finish({ durationSeconds: duration, width, height, thumbnailBlob: null, previewDataUrl: null });
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const previewDataUrl = canvas.toDataURL('image/jpeg', 0.82);
          canvas.toBlob(
            (blob) => {
              window.clearTimeout(timeout);
              finish({ durationSeconds: duration, width, height, thumbnailBlob: blob, previewDataUrl });
            },
            'image/jpeg',
            0.84
          );
        } catch {
          window.clearTimeout(timeout);
          finish({ durationSeconds: duration, width, height, thumbnailBlob: null, previewDataUrl: null });
        }
      };

      video.onseeked = capture;
      try {
        video.currentTime = targetTime;
      } catch {
        capture();
      }
    };

    video.onerror = () => {
      window.clearTimeout(timeout);
      finish(fallback);
    };

    video.src = url;
  });
}

export interface StreamingUploadOptions {
  file: File;
  title: string;
  description: string;
  categoryId: string | null;
  tags: string[];
  department: string;
  speaker: string;
  visibility: 'public' | 'internal' | 'private';
  draft?: boolean;
  featured?: boolean;
  allowDownload?: boolean;
  allowShare?: boolean;
  allowLike?: boolean;
  durationSeconds?: number;
  width?: number;
  height?: number;
  thumbnailBlob?: Blob | null;
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void;
  onRegisterAbort?: (abortFn: () => void) => void;
}

export async function uploadCorporateVideoStreaming(
  opts: StreamingUploadOptions
): Promise<VideoGalleryItemDto> {
  // 1. Initialize record & validate RBAC on server before sending video bytes
  const initRes = await fetch('/api/gallery/admin/videos/init', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({
      filename: opts.file.name,
      sizeBytes: opts.file.size,
      title: opts.title,
      description: opts.description,
      categoryId: opts.categoryId,
      tags: opts.tags,
      department: opts.department,
      speaker: opts.speaker,
      visibility: opts.visibility,
      featured: Boolean(opts.featured),
      allowDownload: opts.allowDownload !== false,
      allowShare: opts.allowShare !== false,
      allowLike: opts.allowLike !== false,
      durationSeconds: opts.durationSeconds || 0,
      width: opts.width || 0,
      height: opts.height || 0,
    }),
  });
  const initData = await parseJson<{ videoId: string; uploadUrl: string; thumbnailUrl: string }>(initRes);

  // 2. Stream raw binary file via XMLHttpRequest for real upload progress & abort support
  const finalVideo = await new Promise<VideoGalleryItemDto>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const qs = opts.draft ? '?draft=true' : '';
    xhr.open('PUT', `${initData.uploadUrl}${qs}`, true);
    const token = getAuthToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', opts.file.type || 'application/octet-stream');

    if (opts.onRegisterAbort) {
      opts.onRegisterAbort(() => xhr.abort());
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && opts.onProgress) {
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        opts.onProgress(pct, ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && data?.success) {
          opts.onProgress?.(100, opts.file.size, opts.file.size);
          resolve(data.video);
        } else {
          reject(new Error(data?.error || `خطای آپلود (${xhr.status})`));
        }
      } catch {
        reject(new Error(`خطای آپلود (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('ارتباط با سرور در حین آپلود قطع شد.'));
    xhr.onabort = () => reject(new Error('آپلود توسط کاربر لغو شد.'));
    xhr.send(opts.file);
  });

  // 3. Upload auto-captured or custom thumbnail poster (best effort)
  if (opts.thumbnailBlob) {
    try {
      const thumbRes = await uploadVideoThumbnailBlob(initData.videoId, opts.thumbnailBlob);
      finalVideo.thumbnailUrl = thumbRes.thumbnailUrl;
      finalVideo.hasThumbnail = true;
    } catch {
      // keep video uploaded even if poster fails
    }
  }

  return finalVideo;
}

// ---------- Formatting Helpers ----------

export function formatDuration(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatPersianDate(iso: string, isEn = false): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(isEn ? 'en-US' : 'fa-IR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(d);
  } catch {
    return d.toLocaleDateString();
  }
}

export function formatResolution(width: number, height: number): string {
  if (!width || !height) return '';
  if (height >= 2160) return '4K';
  if (height >= 1440) return '2K';
  if (height >= 1080) return '1080p';
  if (height >= 720) return '720p';
  if (height >= 480) return '480p';
  return `${width}×${height}`;
}

// ============================================================
// Video Reports API (Public Submit + Admin / Super Admin Review)
// ============================================================

export type VideoReportReason =
  | 'broken_playback'
  | 'inappropriate'
  | 'wrong_category'
  | 'outdated'
  | 'copyright'
  | 'audio_quality'
  | 'other';

export type VideoReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export const VIDEO_REPORT_REASON_META: Record<
  VideoReportReason,
  { fa: string; en: string }
> = {
  broken_playback: { fa: 'خطا در پخش ویدیو', en: 'Playback / loading issue' },
  inappropriate: { fa: 'محتوای نامناسب', en: 'Inappropriate content' },
  wrong_category: { fa: 'دسته‌بندی اشتباه', en: 'Wrong category' },
  outdated: { fa: 'محتوای قدیمی یا منقضی', en: 'Outdated information' },
  copyright: { fa: 'نقض حقوق مالکیت / محرمانگی', en: 'Copyright / confidentiality' },
  audio_quality: { fa: 'کیفیت نامناسب صدا یا تصویر', en: 'Audio / video quality' },
  other: { fa: 'سایر موارد', en: 'Other' },
};

export interface VideoReportDto {
  id: string;
  videoId: string;
  videoTitle: string;
  categoryId: string | null;
  categoryName: string;
  reason: VideoReportReason;
  description: string;
  reporterUserId: string | null;
  reporterUsername: string | null;
  reporterName: string;
  reporterIp: string;
  status: VideoReportStatus;
  adminAction: string;
  adminNote: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  videoExists?: boolean;
  videoStatus?: 'published' | 'draft' | 'uploading' | null;
  videoVisibility?: 'public' | 'internal' | 'private' | null;
  videoDto?: VideoGalleryItemDto | null;
  canAct?: boolean;
  canUnpublish?: boolean;
  canDeleteVideo?: boolean;
}

export interface VideoReportSummary {
  totalCount: number;
  openCount: number;
  reviewingCount: number;
  resolvedCount: number;
  dismissedCount: number;
}

export interface VideoReportsStatsResponse extends VideoReportSummary {
  success: boolean;
  canAccess: boolean;
  isSuperAdmin: boolean;
}

export async function submitVideoReport(
  videoId: string,
  payload: { reason: VideoReportReason }
): Promise<{ success: boolean; report: VideoReportDto }> {
  const res = await fetch(`/api/gallery/public/videos/${encodeURIComponent(videoId)}/report`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ reason: payload.reason }),
  });
  const json = await parseJson<any>(res);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `HTTP ${res.status}`);
  }
  return json;
}

export async function fetchVideoReportsStats(): Promise<VideoReportsStatsResponse> {
  const res = await fetch('/api/gallery/admin/reports/stats', {
    headers: authHeaders(false),
    cache: 'no-store',
  });
  const json = await parseJson<any>(res);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `HTTP ${res.status}`);
  }
  return json;
}

export async function fetchVideoReports(filters: {
  status?: string;
  categoryId?: string;
  reason?: string;
  search?: string;
} = {}): Promise<{
  success: boolean;
  isSuperAdmin: boolean;
  items: VideoReportDto[];
  summary: VideoReportSummary;
  categories: { id: string; name: string; parentId: string | null }[];
}> {
  const qs = new URLSearchParams();
  if (filters.status && filters.status !== 'all') qs.set('status', filters.status);
  if (filters.categoryId && filters.categoryId !== 'all') qs.set('categoryId', filters.categoryId);
  if (filters.reason && filters.reason !== 'all') qs.set('reason', filters.reason);
  if (filters.search && filters.search.trim()) qs.set('search', filters.search.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`/api/gallery/admin/reports${suffix}`, {
    headers: authHeaders(false),
    cache: 'no-store',
  });
  const json = await parseJson<any>(res);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `HTTP ${res.status}`);
  }
  return json;
}

export async function updateVideoReportApi(
  reportId: string,
  payload: {
    status?: VideoReportStatus;
    adminNote?: string;
    action?: 'none' | 'unpublish_video' | 'delete_video';
  }
): Promise<{ success: boolean; videoDeleted?: boolean; report?: VideoReportDto }> {
  const res = await fetch(`/api/gallery/admin/reports/${encodeURIComponent(reportId)}`, {
    method: 'PATCH',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  const json = await parseJson<any>(res);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `HTTP ${res.status}`);
  }
  return json;
}

export async function deleteVideoReportApi(reportId: string): Promise<void> {
  const res = await fetch(`/api/gallery/admin/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
    headers: authHeaders(false),
  });
  const json = await parseJson<any>(res);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `HTTP ${res.status}`);
  }
}

// ============================================================
// Video Analytics & Insights API (RBAC & Category Scoped)
// ============================================================

export interface AnalyticsDailyPoint {
  date: string;
  views: number;
  watchSeconds: number;
  likes: number;
  shares: number;
  downloads: number;
}

export interface AnalyticsWeeklyPoint {
  weekKey: string;
  weekStart: string;
  weekEnd: string;
  watchSeconds: number;
  views: number;
  likes: number;
  shares: number;
  downloads: number;
  isPeak: boolean;
  peakRank: number | null;
  vsAvgPercent: number;
  primaryMetric: 'watch' | 'views';
}

export interface AnalyticsHourlyPoint {
  hour: number;
  label: string;
  rangeLabel: string;
  watchSeconds: number;
  views: number;
  likes: number;
  shares: number;
  downloads: number;
  shareOfTotalPercent: number;
  isPeak: boolean;
}

export interface AnalyticsWatchSlotPoint {
  id: string;
  startHour: number;
  endHour: number;
  label: string;
  watchSeconds: number;
  views: number;
  likes: number;
  shares: number;
  downloads: number;
  sharePercent: number;
  isPeak: boolean;
}

export interface AnalyticsWeekdayPoint {
  dayIndex: number;
  watchSeconds: number;
  views: number;
  likes: number;
  shares: number;
  downloads: number;
  isPeak: boolean;
}

export interface AnalyticsCategoryPoint {
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  videoCount: number;
  rangeViews: number;
  rangeLikes: number;
  rangeShares: number;
  rangeDownloads: number;
  rangeWatchSeconds: number;
  allTimeViews: number;
  allTimeLikes: number;
  allTimeShares: number;
  allTimeDownloads: number;
  allTimeWatchSeconds: number;
}

export interface AnalyticsVideoRow {
  videoId: string;
  title: string;
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  durationSeconds: number;
  status: string;
  visibility: string;
  thumbnailUrl: string;
  hasThumbnail: boolean;
  createdAt: string;
  uploadedByName: string;
  rangeViews: number;
  rangeLikes: number;
  rangeShares: number;
  rangeDownloads: number;
  rangeWatchSeconds: number;
  allTimeViews: number;
  allTimeLikes: number;
  allTimeShares: number;
  allTimeDownloads: number;
  allTimeWatchSeconds: number;
  avgWatchSeconds: number;
  completionRate: number;
  engagementScore: number;
  allTimeEngagementScore: number;
  videoDto: VideoGalleryItemDto;
}

export interface VideoAnalyticsReport {
  scope: {
    isSuperAdmin: boolean;
    isAllCategories: boolean;
    selectedCategoryId: string;
    accessibleCategories: { id: string; name: string; parentId: string | null; color: string }[];
  };
  range: {
    from: string;
    to: string;
    daysCount: number;
    tzOffsetMinutes: number;
    weekStart: 'sat' | 'mon';
  };
  kpis: {
    totalViews: number;
    prevViews: number;
    viewsDeltaPct: number | null;
    totalWatchSeconds: number;
    prevWatchSeconds: number;
    watchDeltaPct: number | null;
    totalLikes: number;
    prevLikes: number;
    likesDeltaPct: number | null;
    totalShares: number;
    prevShares: number;
    sharesDeltaPct: number | null;
    totalDownloads: number;
    prevDownloads: number;
    downloadsDeltaPct: number | null;
    totalVideos: number;
    publishedVideos: number;
    avgWatchSecondsPerView: number;
    engagementRate: number;
    weeklyAvgWatchSeconds: number;
    weeklyAvgViews: number;
    peakDay: { date: string; watchSeconds: number; views: number } | null;
    peakHour: { hour: number; label: string; rangeLabel: string; watchSeconds: number; views: number } | null;
    peakWeek: AnalyticsWeeklyPoint | null;
    allTimeTotals: {
      views: number;
      likes: number;
      shares: number;
      downloads: number;
      watchSeconds: number;
    };
  };
  dailySeries: AnalyticsDailyPoint[];
  weeklySeries: AnalyticsWeeklyPoint[];
  peakWeeks: AnalyticsWeeklyPoint[];
  hourlyPattern: AnalyticsHourlyPoint[];
  watchTimeSlots: AnalyticsWatchSlotPoint[];
  weekdayPattern: AnalyticsWeekdayPoint[];
  categoryBreakdown: AnalyticsCategoryPoint[];
  videos: AnalyticsVideoRow[];
  dataMeta: {
    totalEventsInRange: number;
    hasEvents: boolean;
    hasWatchEvents: boolean;
    legacyTotalsAvailable: boolean;
  };
}

export async function fetchVideoAnalytics(params: {
  from: string;
  to: string;
  categoryId?: string;
  weekStart?: 'sat' | 'mon';
}): Promise<VideoAnalyticsReport> {
  const qs = new URLSearchParams();
  qs.set('from', params.from);
  qs.set('to', params.to);
  if (params.categoryId && params.categoryId !== 'all') qs.set('categoryId', params.categoryId);
  qs.set('tzOffsetMinutes', String(new Date().getTimezoneOffset()));
  qs.set('weekStart', params.weekStart || 'sat');

  const res = await fetch(`/api/gallery/admin/analytics?${qs.toString()}`, {
    headers: authHeaders(false),
    cache: 'no-store',
  });
  return parseJson<VideoAnalyticsReport>(res);
}

export function formatWatchDuration(seconds: number, isEn = false): string {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total === 0) return isEn ? '0m' : '۰ دقیقه';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const loc = isEn ? 'en-US' : 'fa-IR';
  if (h > 0) {
    return isEn
      ? `${h.toLocaleString(loc)}h ${m.toLocaleString(loc)}m`
      : `${h.toLocaleString(loc)} ساعت${m > 0 ? ` و ${m.toLocaleString(loc)} دقیقه` : ''}`;
  }
  if (m > 0) {
    return isEn
      ? `${m.toLocaleString(loc)}m${s > 0 && m < 5 ? ` ${s}s` : ''}`
      : `${m.toLocaleString(loc)} دقیقه${s > 0 && m < 3 ? ` و ${s.toLocaleString(loc)} ثانیه` : ''}`;
  }
  return isEn ? `${s.toLocaleString(loc)}s` : `${s.toLocaleString(loc)} ثانیه`;
}


