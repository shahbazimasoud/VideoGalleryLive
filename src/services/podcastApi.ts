import { getAuthToken } from './httpAuth';

function getAuthHeaders(): Record<string, string> {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface PodcastSettingsDto {
  storagePath?: string;
  maxFileSizeMb?: number;
  allowedExtensions: string[];
  publicPodcastEnabled: boolean;
  publicSectionTitle: string;
  publicSectionSubtitle: string;
  allowAnonymousDownload: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PodcastCategoryDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  ownerDepartment: string;
  parentId?: string | null;
  featuredEpisodeId?: string | null;
  visibility: 'public' | 'internal';
  coverUrl?: string;
  sortOrder: number;
  episodeCount?: number;
  createdBy?: string;
  hasAccess?: boolean;
  isOwned?: boolean;
  canUpload?: boolean;
  canCreateSubcategory?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PodcastEpisodeDto {
  id: string;
  title: string;
  description: string;
  hostName: string;
  episodeNumber: number | null;
  seasonNumber: number | null;
  categoryId: string | null;
  categoryName: string;
  categorySlug: string;
  ownerDepartment: string;
  tags: string[];
  hasAudio: boolean;
  hasCover: boolean;
  streamUrl: string;
  coverUrl: string;
  downloadUrl: string;
  originalFilename: string;
  fileSize: number;
  mimeType: string;
  extension: string;
  durationSeconds: number;
  status: 'draft' | 'published';
  visibility: 'public' | 'internal' | 'private';
  featured: boolean;
  categoryFeatured?: boolean;
  allowDownload: boolean;
  allowShare: boolean;
  playsCount: number;
  likesCount: number;
  sharesCount: number;
  downloadsCount: number;
  listenSecondsTotal: number;
  uploadedBy: string;
  uploadedByName: string;
  uploadedByUsername: string;
  createdAt: string;
  updatedAt: string;
  canEdit?: boolean;
  canDelete?: boolean;
}

export interface PodcastPermissionsDto {
  isSuperAdmin: boolean;
  canViewPodcasts: boolean;
  canUploadPodcasts: boolean;
  canEditPodcasts: boolean;
  canDeletePodcasts: boolean;
  canCreateCategories?: boolean;
  canManageCategories: boolean;
  canManageSettings: boolean;
  canFeatureHome: boolean;
  canViewReports?: boolean;
  canViewAnalytics?: boolean;
  canGoLivePodcasts?: boolean;
  canManageLivePodcasts?: boolean;
  categoryScope: 'all' | 'specific';
  allowedCategoryIds: string[];
  ownedCategoryIds?: string[];
  effectiveAllowedCategoryIds: string[];
}

export interface PodcastStorageHealth {
  ok: boolean;
  exists: boolean;
  writable: boolean;
  resolvedPath: string;
  created?: boolean;
  diskTotalBytes?: number;
  diskFreeBytes?: number;
  diskUsedBytes?: number;
  error?: string;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as any)?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchPublicPodcastBootstrap(): Promise<{
  success: boolean;
  settings: PodcastSettingsDto;
  categories: PodcastCategoryDto[];
  featuredEpisode: PodcastEpisodeDto | null;
  popularTags: { tag: string; count: number }[];
  totalEpisodes: number;
  likedEpisodeIds?: string[];
}> {
  const res = await fetch('/api/podcasts/public/bootstrap', {
    headers: { ...getAuthHeaders() },
  });
  return parseJson(res);
}

export async function fetchPublicPodcastEpisodes(params?: {
  categoryId?: string;
  search?: string;
  tag?: string;
  sort?: 'newest' | 'popular' | 'duration';
}): Promise<{ success: boolean; episodes: PodcastEpisodeDto[] }> {
  const qs = new URLSearchParams();
  if (params?.categoryId && params.categoryId !== 'all') qs.set('categoryId', params.categoryId);
  if (params?.search) qs.set('search', params.search);
  if (params?.tag) qs.set('tag', params.tag);
  if (params?.sort) qs.set('sort', params.sort);
  const res = await fetch(`/api/podcasts/public/episodes${qs.toString() ? `?${qs}` : ''}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson(res);
}

export async function fetchPublicPodcastEpisode(id: string): Promise<{
  success: boolean;
  episode: PodcastEpisodeDto;
}> {
  const res = await fetch(`/api/podcasts/public/episodes/${encodeURIComponent(id)}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson(res);
}

export async function trackPodcastPlay(id: string): Promise<{ playsCount?: number }> {
  const res = await fetch(`/api/podcasts/public/episodes/${encodeURIComponent(id)}/play`, {
    method: 'POST',
    headers: { ...getAuthHeaders() },
  });
  return res.json().catch(() => ({}));
}

const LIKED_STORAGE_KEY = 'vg_podcast_liked_ids';
const CLIENT_ID_STORAGE_KEY = 'vg_podcast_client_id';

export function getPodcastClientId(): string {
  if (typeof window === 'undefined') return '';
  try {
    let cid = window.localStorage.getItem(CLIENT_ID_STORAGE_KEY) || '';
    if (!cid) {
      cid = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, cid);
    }
    return cid;
  } catch {
    return '';
  }
}

export function getStoredLikedPodcastIds(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = JSON.parse(window.localStorage.getItem(LIKED_STORAGE_KEY) || '{}');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const out: Record<string, boolean> = {};
      Object.entries(raw).forEach(([k, v]) => {
        if (v) out[k] = true;
      });
      return out;
    }
  } catch {}
  return {};
}

export function setStoredLikedPodcastIds(map: Record<string, boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LIKED_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

const PODCAST_PROGRESS_KEY = 'vg_podcast_progress';
const MAX_PODCAST_PROGRESS_ENTRIES = 300;
const PODCAST_VOLUME_KEY = 'vg_podcast_volume';
const PODCAST_MUTED_KEY = 'vg_podcast_muted';
const PODCAST_PLAYBACK_RATE_KEY = 'vg_podcast_playback_rate';
const PODCAST_REPEAT_MODE_KEY = 'vg_podcast_repeat_mode';
const PODCAST_SHUFFLE_KEY = 'vg_podcast_shuffle';

export interface PodcastProgressEntry {
  currentTime: number;
  duration: number;
  percent: number;
  updatedAt: number;
}

export function getPodcastProgressMap(): Record<string, PodcastProgressEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = JSON.parse(window.localStorage.getItem(PODCAST_PROGRESS_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return raw as Record<string, PodcastProgressEntry>;
  } catch {
    return {};
  }
}

export function getPodcastEpisodeProgress(episodeId: string): PodcastProgressEntry | null {
  if (!episodeId) return null;
  const entry = getPodcastProgressMap()[episodeId];
  if (!entry || !Number.isFinite(entry.currentTime) || entry.currentTime < 1) return null;
  return entry;
}

export function savePodcastEpisodeProgress(
  episodeId: string,
  currentTime: number,
  duration: number
): PodcastProgressEntry | null {
  if (typeof window === 'undefined' || !episodeId) return null;
  if (!Number.isFinite(currentTime) || currentTime < 1) return null;
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const isCompleted =
    safeDuration > 0 && (currentTime / safeDuration >= 0.96 || safeDuration - currentTime <= 2);
  const percent =
    safeDuration > 0
      ? isCompleted
        ? 100
        : Math.max(1, Math.min(99, Math.round((currentTime / safeDuration) * 100)))
      : 0;

  const entry: PodcastProgressEntry = {
    currentTime: isCompleted && safeDuration > 0 ? safeDuration : currentTime,
    duration: safeDuration,
    percent,
    updatedAt: Date.now(),
  };

  try {
    const map = getPodcastProgressMap();
    map[episodeId] = entry;
    const keys = Object.keys(map);
    if (keys.length > MAX_PODCAST_PROGRESS_ENTRIES) {
      const sorted = keys.sort((a, b) => (map[b]?.updatedAt || 0) - (map[a]?.updatedAt || 0));
      const trimmed: Record<string, PodcastProgressEntry> = {};
      for (const k of sorted.slice(0, MAX_PODCAST_PROGRESS_ENTRIES)) {
        trimmed[k] = map[k];
      }
      window.localStorage.setItem(PODCAST_PROGRESS_KEY, JSON.stringify(trimmed));
    } else {
      window.localStorage.setItem(PODCAST_PROGRESS_KEY, JSON.stringify(map));
    }
    window.dispatchEvent(new CustomEvent('vg:podcast-progress-updated', { detail: { episodeId, entry } }));
  } catch {}
  return entry;
}

export function clearPodcastEpisodeProgress(episodeId: string): void {
  if (typeof window === 'undefined' || !episodeId) return;
  try {
    const map = getPodcastProgressMap();
    if (!(episodeId in map)) return;
    delete map[episodeId];
    window.localStorage.setItem(PODCAST_PROGRESS_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('vg:podcast-progress-updated', { detail: { episodeId, entry: null } }));
  } catch {}
}

export function getStoredPodcastVolume(): { volume: number; isMuted: boolean } {
  if (typeof window === 'undefined') return { volume: 0.95, isMuted: false };
  try {
    const rawVol = window.localStorage.getItem(PODCAST_VOLUME_KEY);
    const parsedVol = rawVol !== null ? Number(rawVol) : 0.95;
    const volume = Number.isFinite(parsedVol) ? Math.min(1, Math.max(0, parsedVol)) : 0.95;
    const isMuted = window.localStorage.getItem(PODCAST_MUTED_KEY) === '1';
    return { volume, isMuted };
  } catch {
    return { volume: 0.95, isMuted: false };
  }
}

export function setStoredPodcastVolume(volume: number, isMuted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 0.95));
    window.localStorage.setItem(PODCAST_VOLUME_KEY, String(clamped));
    window.localStorage.setItem(PODCAST_MUTED_KEY, isMuted ? '1' : '0');
  } catch {}
}

export type StoredPodcastRepeatMode = 'off' | 'one' | 'all';

export interface StoredPodcastPlaybackPrefs {
  playbackRate: number;
  repeatMode: StoredPodcastRepeatMode;
  isShuffled: boolean;
}

export function getStoredPodcastPlaybackPrefs(): StoredPodcastPlaybackPrefs {
  if (typeof window === 'undefined') {
    return { playbackRate: 1, repeatMode: 'off', isShuffled: false };
  }
  try {
    const rawRate = window.localStorage.getItem(PODCAST_PLAYBACK_RATE_KEY);
    const parsedRate = rawRate !== null ? Number(rawRate) : 1;
    const playbackRate = Number.isFinite(parsedRate)
      ? Math.min(2.5, Math.max(0.5, parsedRate))
      : 1;

    const rawRepeat = window.localStorage.getItem(PODCAST_REPEAT_MODE_KEY);
    const repeatMode: StoredPodcastRepeatMode =
      rawRepeat === 'one' || rawRepeat === 'all' || rawRepeat === 'off' ? rawRepeat : 'off';

    const isShuffled = window.localStorage.getItem(PODCAST_SHUFFLE_KEY) === '1';

    return { playbackRate, repeatMode, isShuffled };
  } catch {
    return { playbackRate: 1, repeatMode: 'off', isShuffled: false };
  }
}

export function setStoredPodcastPlaybackPrefs(prefs: StoredPodcastPlaybackPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    const clampedRate = Math.min(
      2.5,
      Math.max(0.5, Number.isFinite(prefs.playbackRate) ? prefs.playbackRate : 1)
    );
    const safeRepeat: StoredPodcastRepeatMode =
      prefs.repeatMode === 'one' || prefs.repeatMode === 'all' ? prefs.repeatMode : 'off';
    window.localStorage.setItem(PODCAST_PLAYBACK_RATE_KEY, String(clampedRate));
    window.localStorage.setItem(PODCAST_REPEAT_MODE_KEY, safeRepeat);
    window.localStorage.setItem(PODCAST_SHUFFLE_KEY, prefs.isShuffled ? '1' : '0');
  } catch {}
}

export async function trackPodcastLike(
  id: string,
  action: 'like' | 'unlike' | 'toggle' = 'toggle'
): Promise<{ likesCount?: number; liked?: boolean }> {
  const res = await fetch(`/api/podcasts/public/episodes/${encodeURIComponent(id)}/like`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ action, clientId: getPodcastClientId() }),
  });
  return res.json().catch(() => ({}));
}

export async function trackPodcastShare(id: string): Promise<{ sharesCount?: number }> {
  const res = await fetch(`/api/podcasts/public/episodes/${encodeURIComponent(id)}/share`, {
    method: 'POST',
    headers: { ...getAuthHeaders() },
  });
  return res.json().catch(() => ({}));
}

export function trackPodcastListen(id: string, seconds: number, useBeacon = false): void {
  const sec = Math.round(seconds);
  if (!Number.isFinite(sec) || sec < 1) return;
  const url = `/api/podcasts/public/episodes/${encodeURIComponent(id)}/listen`;
  const body = JSON.stringify({ seconds: Math.min(120, sec) });
  if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      navigator.sendBeacon(url, blob);
      return;
    } catch {}
  }
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body,
    keepalive: true,
  }).catch(() => {});
}

// Admin APIs
export async function fetchAdminPodcasts(): Promise<{
  success: boolean;
  permissions: PodcastPermissionsDto;
  categories: PodcastCategoryDto[];
  episodes: PodcastEpisodeDto[];
}> {
  const res = await fetch('/api/podcasts/admin/episodes', {
    headers: { ...getAuthHeaders() },
  });
  return parseJson(res);
}

export async function fetchAdminPodcastCategories(): Promise<{
  success: boolean;
  categories: PodcastCategoryDto[];
}> {
  const res = await fetch('/api/podcasts/admin/categories', {
    headers: { ...getAuthHeaders() },
  });
  return parseJson(res);
}

export async function initPodcastEpisode(payload: {
  title: string;
  description?: string;
  hostName?: string;
  episodeNumber?: number | string | null;
  seasonNumber?: number | string | null;
  categoryId?: string | null;
  tags?: string[] | string;
  originalFilename: string;
  fileSize: number;
  durationSeconds?: number;
  status?: 'draft' | 'published';
  visibility?: 'public' | 'internal' | 'private';
  featured?: boolean;
  categoryFeatured?: boolean;
  allowDownload?: boolean;
  allowShare?: boolean;
  coverDataUrl?: string;
}): Promise<{ success: boolean; episode: PodcastEpisodeDto }> {
  const res = await fetch('/api/podcasts/admin/episodes/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export function uploadPodcastAudioBinary(
  id: string,
  file: File,
  onProgress?: (percent: number, loadedBytes: number) => void,
  onRegisterAbort?: (abortFn: () => void) => void
): Promise<{ success: boolean; episode: PodcastEpisodeDto }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/podcasts/admin/episodes/${encodeURIComponent(id)}/audio`);
    const headers = getAuthHeaders() as Record<string, string>;
    Object.entries(headers).forEach(([k, v]) => {
      if (v) xhr.setRequestHeader(k, v);
    });
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    onRegisterAbort?.(() => xhr.abort());
    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)), ev.loaded);
        }
      };
    }
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(new Error(data?.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('خطای شبکه در آپلود فایل صوتی'));
    xhr.onabort = () => reject(new Error('آپلود لغو شد.'));
    xhr.send(file);
  });
}

export async function uploadPodcastCover(
  id: string,
  coverDataUrl: string
): Promise<{ success: boolean; episode: PodcastEpisodeDto }> {
  const res = await fetch(`/api/podcasts/admin/episodes/${encodeURIComponent(id)}/cover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ coverDataUrl }),
  });
  return parseJson(res);
}

export async function updatePodcastEpisodeApi(
  id: string,
  patch: Partial<{
    title: string;
    description: string;
    hostName: string;
    episodeNumber: number | string | null;
    seasonNumber: number | string | null;
    categoryId: string | null;
    tags: string[] | string;
    durationSeconds: number;
    status: 'draft' | 'published';
    visibility: 'public' | 'internal' | 'private';
    featured: boolean;
    categoryFeatured: boolean;
    allowDownload: boolean;
    allowShare: boolean;
  }>
): Promise<{ success: boolean; episode: PodcastEpisodeDto }> {
  const res = await fetch(`/api/podcasts/admin/episodes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(patch),
  });
  return parseJson(res);
}

export async function deletePodcastEpisodeApi(id: string): Promise<{ success: boolean }> {
  const res = await fetch(`/api/podcasts/admin/episodes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { ...getAuthHeaders() },
  });
  return parseJson(res);
}

export async function createPodcastCategoryApi(payload: {
  name: string;
  slug?: string;
  description?: string;
  ownerDepartment?: string;
  parentId?: string | null;
  visibility?: 'public' | 'internal';
  sortOrder?: number;
  coverDataUrl?: string;
}): Promise<{ success: boolean; category: PodcastCategoryDto }> {
  const res = await fetch('/api/podcasts/admin/categories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updatePodcastCategoryApi(
  id: string,
  payload: Partial<{
    name: string;
    slug: string;
    description: string;
    ownerDepartment: string;
    parentId: string | null;
    visibility: 'public' | 'internal';
    sortOrder: number;
    coverDataUrl: string;
  }>
): Promise<{ success: boolean; category: PodcastCategoryDto }> {
  const res = await fetch(`/api/podcasts/admin/categories/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deletePodcastCategoryApi(id: string): Promise<{ success: boolean }> {
  const res = await fetch(`/api/podcasts/admin/categories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { ...getAuthHeaders() },
  });
  return parseJson(res);
}

export async function fetchPodcastSettings(): Promise<{
  success: boolean;
  settings: PodcastSettingsDto;
  health: PodcastStorageHealth;
}> {
  const res = await fetch('/api/podcasts/settings', {
    headers: { ...getAuthHeaders() },
  });
  return parseJson(res);
}

export async function savePodcastSettings(payload: Partial<PodcastSettingsDto>): Promise<{
  success: boolean;
  settings: PodcastSettingsDto;
  health: PodcastStorageHealth;
}> {
  const res = await fetch('/api/podcasts/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function testPodcastStoragePath(
  path: string,
  createIfMissing = false
): Promise<{ success: boolean; result: PodcastStorageHealth }> {
  const res = await fetch('/api/podcasts/settings/test-path', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ path, createIfMissing }),
  });
  return parseJson(res);
}

export function formatAudioTime(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export interface AnalyticsPodcastRow {
  episodeId: string;
  title: string;
  hostName: string;
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  durationSeconds: number;
  status: 'draft' | 'published';
  visibility: 'public' | 'internal' | 'private';
  coverUrl: string;
  hasCover: boolean;
  createdAt: string;
  uploadedByName: string;
  rangePlays: number;
  rangeLikes: number;
  rangeShares: number;
  rangeDownloads: number;
  rangeListenSeconds: number;
  allTimePlays: number;
  allTimeLikes: number;
  allTimeShares: number;
  allTimeDownloads: number;
  allTimeListenSeconds: number;
  avgListenSeconds: number;
  completionRate: number;
  engagementScore: number;
  allTimeEngagementScore: number;
  episodeDto: PodcastEpisodeDto;
}

export interface PodcastAnalyticsReport {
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
    totalPlays: number;
    prevPlays: number;
    playsDeltaPct: number | null;
    totalListenSeconds: number;
    prevListenSeconds: number;
    listenDeltaPct: number | null;
    totalLikes: number;
    prevLikes: number;
    likesDeltaPct: number | null;
    totalShares: number;
    prevShares: number;
    sharesDeltaPct: number | null;
    totalDownloads: number;
    prevDownloads: number;
    downloadsDeltaPct: number | null;
    totalEpisodes: number;
    publishedEpisodes: number;
    avgListenSecondsPerPlay: number;
    engagementRate: number;
    weeklyAvgListenSeconds: number;
    weeklyAvgPlays: number;
    peakDay: { date: string; watchSeconds: number; views: number } | null;
    peakHour: { hour: number; label: string; rangeLabel: string; listenSeconds: number; plays: number } | null;
    peakWeek: {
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
    } | null;
    allTimeTotals: {
      plays: number;
      likes: number;
      shares: number;
      downloads: number;
      listenSeconds: number;
    };
  };
  dailySeries: {
    date: string;
    views: number;
    watchSeconds: number;
    likes: number;
    shares: number;
    downloads: number;
  }[];
  weeklySeries: {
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
  }[];
  peakWeeks: {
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
  }[];
  hourlyPattern: {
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
  }[];
  watchTimeSlots: {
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
  }[];
  weekdayPattern: {
    dayIndex: number;
    watchSeconds: number;
    views: number;
    likes: number;
    shares: number;
    downloads: number;
    isPeak: boolean;
  }[];
  categoryBreakdown: {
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
  }[];
  episodes: AnalyticsPodcastRow[];
  dataMeta: {
    totalEventsInRange: number;
    hasEvents: boolean;
    hasListenEvents: boolean;
    legacyTotalsAvailable: boolean;
  };
}

export async function fetchPodcastAnalytics(params: {
  from: string;
  to: string;
  categoryId?: string;
  weekStart?: 'sat' | 'mon';
}): Promise<PodcastAnalyticsReport> {
  const qs = new URLSearchParams();
  qs.set('from', params.from);
  qs.set('to', params.to);
  if (params.categoryId && params.categoryId !== 'all') qs.set('categoryId', params.categoryId);
  qs.set('tzOffsetMinutes', String(new Date().getTimezoneOffset()));
  qs.set('weekStart', params.weekStart || 'sat');

  const res = await fetch(`/api/podcasts/admin/analytics?${qs.toString()}`, {
    headers: { ...getAuthHeaders() },
    cache: 'no-store',
  });
  return parseJson<PodcastAnalyticsReport>(res);
}

// =========================================================
// PODCAST REPORTS
// =========================================================

export type PodcastReportReason =
  | 'broken_playback'
  | 'inappropriate'
  | 'wrong_category'
  | 'outdated'
  | 'copyright'
  | 'audio_quality'
  | 'other';

export type PodcastReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export const PODCAST_REPORT_REASON_META: Record<
  PodcastReportReason,
  { fa: string; en: string }
> = {
  broken_playback: { fa: 'خطا در پخش پادکست', en: 'Playback / loading issue' },
  inappropriate: { fa: 'محتوای نامناسب', en: 'Inappropriate content' },
  wrong_category: { fa: 'کانال یا دسته‌بندی اشتباه', en: 'Wrong channel / category' },
  outdated: { fa: 'محتوای قدیمی یا منقضی', en: 'Outdated information' },
  copyright: { fa: 'نقض حقوق مالکیت / محرمانگی', en: 'Copyright / confidentiality' },
  audio_quality: { fa: 'کیفیت نامناسب صدا', en: 'Audio quality issue' },
  other: { fa: 'سایر موارد', en: 'Other' },
};

export interface PodcastReportDto {
  id: string;
  episodeId: string;
  episodeTitle: string;
  categoryId: string | null;
  categoryName: string;
  reason: PodcastReportReason;
  description: string;
  reporterUserId: string | null;
  reporterUsername: string | null;
  reporterName: string;
  reporterIp: string;
  status: PodcastReportStatus;
  adminAction: string;
  adminNote: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  episodeExists?: boolean;
  episodeStatus?: 'published' | 'draft' | null;
  episodeVisibility?: 'public' | 'internal' | 'private' | null;
  episodeDto?: PodcastEpisodeDto | null;
  canAct?: boolean;
  canUnpublish?: boolean;
  canDeleteEpisode?: boolean;
}

export interface PodcastReportSummary {
  totalCount: number;
  openCount: number;
  reviewingCount: number;
  resolvedCount: number;
  dismissedCount: number;
}

export interface PodcastReportsStatsResponse extends PodcastReportSummary {
  success: boolean;
  canAccess: boolean;
  isSuperAdmin: boolean;
}

export async function submitPodcastReport(
  episodeId: string,
  payload: { reason: PodcastReportReason }
): Promise<{ success: boolean; report: PodcastReportDto }> {
  const res = await fetch(`/api/podcasts/public/episodes/${encodeURIComponent(episodeId)}/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ reason: payload.reason }),
  });
  return parseJson<{ success: boolean; report: PodcastReportDto }>(res);
}

export async function fetchPodcastReportsStats(): Promise<PodcastReportsStatsResponse> {
  const res = await fetch('/api/podcasts/admin/reports/stats', {
    headers: { ...getAuthHeaders() },
    cache: 'no-store',
  });
  return parseJson<PodcastReportsStatsResponse>(res);
}

export async function fetchPodcastReports(
  filters: {
    status?: string;
    categoryId?: string;
    reason?: string;
    search?: string;
  } = {}
): Promise<{
  success: boolean;
  isSuperAdmin: boolean;
  items: PodcastReportDto[];
  summary: PodcastReportSummary;
  categories: { id: string; name: string; parentId: string | null }[];
}> {
  const qs = new URLSearchParams();
  if (filters.status && filters.status !== 'all') qs.set('status', filters.status);
  if (filters.categoryId && filters.categoryId !== 'all') qs.set('categoryId', filters.categoryId);
  if (filters.reason && filters.reason !== 'all') qs.set('reason', filters.reason);
  if (filters.search && filters.search.trim()) qs.set('search', filters.search.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`/api/podcasts/admin/reports${suffix}`, {
    headers: { ...getAuthHeaders() },
    cache: 'no-store',
  });
  return parseJson(res);
}

export async function updatePodcastReportApi(
  reportId: string,
  payload: {
    status?: PodcastReportStatus;
    adminNote?: string;
    action?: 'none' | 'unpublish_episode' | 'delete_episode';
  }
): Promise<{ success: boolean; episodeDeleted?: boolean; report?: PodcastReportDto }> {
  const res = await fetch(`/api/podcasts/admin/reports/${encodeURIComponent(reportId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deletePodcastReportApi(reportId: string): Promise<{ success: boolean }> {
  const res = await fetch(`/api/podcasts/admin/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
    headers: { ...getAuthHeaders() },
  });
  return parseJson(res);
}


