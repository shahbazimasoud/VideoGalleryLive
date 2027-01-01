import { getAuthToken } from './httpAuth';

export type LiveStreamStatus = 'scheduled' | 'live' | 'ended';
export type LiveStreamVisibility = 'public' | 'internal';
export type LiveStreamKind = 'video' | 'podcast';
export type LiveQualityPreset = '720p' | '480p' | '360p';

// Binary WS relay magic bytes — must match server/liveWsHub.ts
export const WS_BIN_FRAME_JPEG = 0x01;
export const WS_BIN_MSE_CHUNK = 0x02;
export const WS_BIN_MSE_INIT = 0x03;
export const WS_BIN_RECORD_CHUNK = 0x04;

export const DEFAULT_LIVE_REACTIONS: string[] = ['❤️', '👍', '🔥', '👏', '😂', '😮'];

export const PRESET_LIVE_REACTIONS: string[] = [
  '❤️', '👍', '🔥', '👏', '😂', '😮', '🎉', '😍', '🙌', '💯', '🤩', '🤔', '🙏', '😢', '👌', '🚀',
];

export interface LiveChatMessageDto {
  id: string;
  streamId: string;
  senderName: string;
  senderUserId?: string | null;
  ipAddress?: string | null;
  isHost: boolean;
  text: string;
  createdAt: string;
}

export type CoHostStatus = 'requested' | 'invited' | 'on_air';

export interface CoHostDto {
  viewerId: string;
  displayName: string;
  isAuthenticated: boolean;
  status: CoHostStatus;
  mutedByHost: boolean;
  selfMuted: boolean;
  requestedAt: number;
  updatedAt: number;
}

export interface RoomListenerDto {
  viewerId: string;
  displayName: string;
  isAuthenticated: boolean;
  joinedAt: number;
}

export interface LivePollOptionDto {
  id: string;
  text: string;
  votes: number;
  percentage: number;
}

export interface LivePollDto {
  id: string;
  streamId: string;
  question: string;
  options: LivePollOptionDto[];
  status: 'active' | 'closed';
  showResultsLive?: boolean;
  resultsHidden?: boolean;
  totalVotes: number;
  createdAt: string;
  closedAt: string | null;
  myOptionId: string | null;
}

let memoryPollVoterId: string | null = null;

export function getOrCreatePollVoterId(): string {
  if (typeof window === 'undefined') {
    if (!memoryPollVoterId) memoryPollVoterId = `pv-${Math.random().toString(36).slice(2, 12)}`;
    return memoryPollVoterId;
  }
  try {
    const key = 'vg_live_poll_voter_id';
    const existing = localStorage.getItem(key);
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
    const created = `pv-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    localStorage.setItem(key, created);
    return created;
  } catch {
    if (!memoryPollVoterId) {
      memoryPollVoterId = `pv-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    }
    return memoryPollVoterId;
  }
}

export interface LiveStreamDto {
  id: string;
  streamKind?: LiveStreamKind;
  title: string;
  description: string;
  categoryId: string;
  categoryName: string;
  categoryColor?: string;
  visibility: LiveStreamVisibility;
  showOnHome: boolean;
  status: LiveStreamStatus;
  hostUserId: string;
  hostUsername: string;
  hostFullName: string;
  allowChat: boolean;
  allowLikes: boolean;
  allowReactions: boolean;
  allowGuestRequests?: boolean;
  allowedReactions: string[];
  qualityPreset: LiveQualityPreset;
  deviceType: 'mobile' | 'desktop' | 'unknown';
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  peakViewers: number;
  viewerCount: number;
  totalViews: number;
  likesCount: number;
  commentsCount: number;
  broadcasterOnline: boolean;
  previewImageDataUrl: string | null;
  hasRecording?: boolean;
  recordingMime?: string | null;
  recordingSizeBytes?: number;
  publishedItemId?: string | null;
  publishedItemType?: 'video' | 'podcast' | null;
  publishedAt?: string | null;
  scheduledFor?: string | null;
  reminderLeadMinutes?: number;
  remindersCount?: number;
}

export interface LiveChannelOption {
  id: string;
  name: string;
  color?: string;
  parentId?: string | null;
  visibility?: string;
}

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: 'videoinput' | 'audioinput';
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

export function getLiveWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:3000/ws/live';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/live`;
}

export function detectDeviceKind(): 'mobile' | 'desktop' {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isIpadDesktop =
    navigator.platform === 'MacIntel' && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
  return isMobileUa || isIpadDesktop ? 'mobile' : 'desktop';
}

export function getQualityVideoDimensions(preset: LiveQualityPreset): {
  width: { ideal: number };
  height: { ideal: number };
  frameRate: { ideal: number; max: number };
} {
  if (preset === '360p') {
    return {
      width: { ideal: 640 },
      height: { ideal: 360 },
      frameRate: { ideal: 24, max: 30 },
    };
  }
  if (preset === '480p') {
    return {
      width: { ideal: 854 },
      height: { ideal: 480 },
      frameRate: { ideal: 24, max: 30 },
    };
  }
  return {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30, max: 30 },
  };
}

export function getMediaSupportError(isEn: boolean): string | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return isEn ? 'Media capture is unavailable.' : 'دسترسی به دوربین در این محیط ممکن نیست.';
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    if (!window.isSecureContext) {
      return isEn
        ? 'Camera & microphone access requires HTTPS (or localhost). Please open the panel over HTTPS.'
        : 'دسترسی به دوربین و میکروفون نیازمند اتصال امن HTTPS (یا localhost) است. لطفاً پنل را با آدرس https:// باز کنید.';
    }
    return isEn
      ? 'Your browser does not support camera live streaming.'
      : 'مرورگر شما از پخش زنده با دوربین پشتیبانی نمی‌کند.';
  }
  return null;
}

export async function listConnectedMediaDevices(isEn: boolean): Promise<{
  cameras: MediaDeviceOption[];
  microphones: MediaDeviceOption[];
}> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return { cameras: [], microphones: [] };
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  let camIdx = 1;
  let micIdx = 1;
  const cameras: MediaDeviceOption[] = [];
  const microphones: MediaDeviceOption[] = [];

  for (const d of devices) {
    if (d.kind === 'videoinput') {
      cameras.push({
        deviceId: d.deviceId,
        label: d.label || (isEn ? `Camera ${camIdx++}` : `دوربین ${camIdx++}`),
        kind: 'videoinput',
      });
    } else if (d.kind === 'audioinput') {
      microphones.push({
        deviceId: d.deviceId,
        label: d.label || (isEn ? `Microphone ${micIdx++}` : `میکروفون ${micIdx++}`),
        kind: 'audioinput',
      });
    }
  }
  return { cameras, microphones };
}

export function formatLiveDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

export function buildLiveShareUrl(streamId: string): string {
  if (typeof window === 'undefined') return `/?live=${encodeURIComponent(streamId)}`;
  const url = new URL(window.location.href);
  url.pathname = '/';
  url.search = '';
  url.searchParams.set('live', streamId);
  return url.toString();
}

export type PodcastAudioDownloadFormat = 'mp3' | 'm4a' | 'ogg' | 'wav' | 'webm';

export const PODCAST_DOWNLOAD_FORMATS: Array<{
  id: PodcastAudioDownloadFormat;
  label: string;
  descFa: string;
  descEn: string;
}> = [
  { id: 'mp3', label: 'MP3', descFa: 'سازگار با همه دستگاه‌ها', descEn: 'Universal · 192 kbps' },
  { id: 'm4a', label: 'M4A', descFa: 'کیفیت بالا و حجم مناسب', descEn: 'AAC · 160 kbps' },
  { id: 'ogg', label: 'OGG', descFa: 'حجم کم و شفاف', descEn: 'Vorbis · Compact' },
  { id: 'wav', label: 'WAV', descFa: 'بدون افت کیفیت', descEn: 'Lossless PCM' },
  { id: 'webm', label: 'WebM', descFa: 'نسخه اصلی ضبط‌شده', descEn: 'Original recording' },
];

export function buildLiveReplayUrl(
  streamId: string,
  download = false,
  format?: PodcastAudioDownloadFormat
): string {
  const qs = new URLSearchParams();
  const token = getAuthToken();
  if (token) qs.set('token', token);
  if (download) qs.set('download', '1');
  if (format) qs.set('format', format);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return `/api/live/public/streams/${encodeURIComponent(streamId)}/replay${suffix}`;
}

export async function fetchLiveStreams(params?: {
  status?: 'scheduled' | 'live' | 'ended' | 'all';
  categoryId?: string;
  kind?: LiveStreamKind | 'all';
}): Promise<{
  streams: LiveStreamDto[];
  activeCount: number;
  videoActiveCount?: number;
  podcastActiveCount?: number;
}> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.categoryId) qs.set('categoryId', params.categoryId);
  if (params?.kind) qs.set('kind', params.kind);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`/api/live/public/streams${suffix}`, { headers: authHeaders(false) });
  return parseJson(res);
}

export interface LiveManageStats {
  total: number;
  liveCount: number;
  scheduledCount?: number;
  endedCount: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  peakViewers: number;
}

export async function fetchManageLiveStreams(params?: {
  status?: 'scheduled' | 'live' | 'ended' | 'all';
  categoryId?: string;
  kind?: LiveStreamKind | 'all';
}): Promise<{
  streams: LiveStreamDto[];
  stats: LiveManageStats;
  canManageAll: boolean;
  canGoLive: boolean;
}> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.categoryId) qs.set('categoryId', params.categoryId);
  if (params?.kind) qs.set('kind', params.kind);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`/api/live/manage/streams${suffix}`, { headers: authHeaders(false) });
  return parseJson(res);
}

export async function fetchManageLiveComments(streamId: string): Promise<{
  stream: LiveStreamDto;
  comments: LiveChatMessageDto[];
}> {
  const res = await fetch(`/api/live/manage/streams/${encodeURIComponent(streamId)}/comments`, {
    headers: authHeaders(false),
  });
  return parseJson(res);
}

export async function deleteManageLiveCommentApi(
  streamId: string,
  messageId: string
): Promise<{ success: boolean; messageId: string }> {
  const res = await fetch(
    `/api/live/manage/streams/${encodeURIComponent(streamId)}/comments/${encodeURIComponent(messageId)}`,
    {
      method: 'DELETE',
      headers: authHeaders(false),
    }
  );
  return parseJson(res);
}

export async function fetchLiveStreamDetail(
  streamId: string,
  voterId?: string
): Promise<{
  stream: LiveStreamDto;
  chatMessages: LiveChatMessageDto[];
  polls?: LivePollDto[];
  iceServers: RTCIceServer[];
  useRelayOnly?: boolean;
  viewerIp?: string;
}> {
  const qs = voterId ? `?voterId=${encodeURIComponent(voterId)}` : '';
  const res = await fetch(`/api/live/public/streams/${encodeURIComponent(streamId)}${qs}`, {
    headers: authHeaders(false),
  });
  return parseJson(res);
}

export async function fetchLiveChannels(kind: LiveStreamKind = 'video'): Promise<{
  canGoLive: boolean;
  channels: LiveChannelOption[];
}> {
  const suffix = kind === 'podcast' ? '?kind=podcast' : '';
  const res = await fetch(`/api/live/channels${suffix}`, { headers: authHeaders(false) });
  return parseJson(res);
}

export async function createLiveStream(payload: {
  streamKind?: LiveStreamKind;
  title: string;
  description?: string;
  categoryId: string;
  visibility?: LiveStreamVisibility;
  showOnHome?: boolean;
  allowChat?: boolean;
  allowLikes?: boolean;
  allowReactions?: boolean;
  allowGuestRequests?: boolean;
  allowedReactions?: string[];
  qualityPreset?: LiveQualityPreset;
  deviceType?: 'mobile' | 'desktop';
  previewImageDataUrl?: string | null;
}): Promise<{
  stream: LiveStreamDto;
  broadcasterKey: string;
  iceServers: RTCIceServer[];
  useRelayOnly?: boolean;
}> {
  const res = await fetch('/api/live/streams', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function scheduleLiveStreamApi(payload: {
  streamKind?: LiveStreamKind;
  title: string;
  description?: string;
  categoryId: string;
  visibility?: LiveStreamVisibility;
  showOnHome?: boolean;
  allowChat?: boolean;
  allowLikes?: boolean;
  allowReactions?: boolean;
  allowGuestRequests?: boolean;
  allowedReactions?: string[];
  previewImageDataUrl?: string | null;
  scheduledFor: string;
  reminderLeadMinutes?: number;
}): Promise<{
  success: boolean;
  scheduled: boolean;
  stream: LiveStreamDto;
}> {
  const res = await fetch('/api/live/streams', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function startScheduledLiveStreamApi(
  streamId: string,
  payload?: {
    qualityPreset?: LiveQualityPreset;
    deviceType?: 'mobile' | 'desktop';
    previewImageDataUrl?: string | null;
  }
): Promise<{
  stream: LiveStreamDto;
  broadcasterKey: string;
  iceServers: RTCIceServer[];
  useRelayOnly?: boolean;
}> {
  const res = await fetch(`/api/live/streams/${encodeURIComponent(streamId)}/start`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload || {}),
  });
  return parseJson(res);
}

export async function subscribeLiveReminderApi(
  streamId: string,
  subscription: PushSubscriptionJSON
): Promise<{ success: boolean; reminded: boolean; remindersCount: number }> {
  const res = await fetch(`/api/live/public/streams/${encodeURIComponent(streamId)}/remind`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ subscription }),
  });
  return parseJson(res);
}

export async function unsubscribeLiveReminderApi(
  streamId: string,
  endpoint: string
): Promise<{ success: boolean; reminded: boolean; remindersCount: number }> {
  const res = await fetch(`/api/live/public/streams/${encodeURIComponent(streamId)}/remind`, {
    method: 'DELETE',
    headers: authHeaders(true),
    body: JSON.stringify({ endpoint }),
  });
  return parseJson(res);
}

export async function updateLiveStreamApi(
  streamId: string,
  payload: {
    title?: string;
    description?: string;
    visibility?: LiveStreamVisibility;
    showOnHome?: boolean;
    allowChat?: boolean;
    allowLikes?: boolean;
    allowReactions?: boolean;
    allowGuestRequests?: boolean;
    allowedReactions?: string[];
    scheduledFor?: string;
    reminderLeadMinutes?: number;
  }
): Promise<{ stream: LiveStreamDto }> {
  const res = await fetch(`/api/live/streams/${encodeURIComponent(streamId)}`, {
    method: 'PATCH',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function endLiveStreamApi(streamId: string): Promise<{ stream: LiveStreamDto }> {
  const res = await fetch(`/api/live/streams/${encodeURIComponent(streamId)}/end`, {
    method: 'POST',
    headers: authHeaders(true),
  });
  return parseJson(res);
}

export async function finalizeLiveRecordingApi(streamId: string): Promise<{ stream: LiveStreamDto }> {
  const res = await fetch(`/api/live/streams/${encodeURIComponent(streamId)}/recording/finalize`, {
    method: 'POST',
    headers: authHeaders(true),
  });
  return parseJson(res);
}

export async function publishLiveStreamApi(
  streamId: string,
  options?: {
    title?: string;
    description?: string;
    categoryId?: string;
    visibility?: LiveStreamVisibility;
    audioFormat?: 'mp3' | 'm4a' | 'webm';
  }
): Promise<{
  success: boolean;
  alreadyPublished: boolean;
  itemType: 'video' | 'podcast';
  itemId: string;
  itemTitle?: string;
  stream: LiveStreamDto;
}> {
  const res = await fetch(`/api/live/streams/${encodeURIComponent(streamId)}/publish`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(options || {}),
  });
  return parseJson(res);
}

export async function likeLiveStreamApi(streamId: string): Promise<{ likesCount: number }> {
  const res = await fetch(`/api/live/public/streams/${encodeURIComponent(streamId)}/like`, {
    method: 'POST',
    headers: authHeaders(true),
  });
  return parseJson(res);
}

export async function deleteLiveStreamApi(streamId: string): Promise<{ success: boolean }> {
  const res = await fetch(`/api/live/streams/${encodeURIComponent(streamId)}`, {
    method: 'DELETE',
    headers: authHeaders(false),
  });
  return parseJson(res);
}

export type LiveBulkAction =
  | 'show_home'
  | 'hide_home'
  | 'set_public'
  | 'set_internal'
  | 'end'
  | 'delete';

export async function bulkManageLiveStreamsApi(
  ids: string[],
  action: LiveBulkAction
): Promise<{
  success: boolean;
  action: LiveBulkAction;
  updatedIds: string[];
  skippedIds: string[];
  updatedStreams: LiveStreamDto[];
}> {
  const res = await fetch('/api/live/manage/streams/bulk', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ ids, action }),
  });
  return parseJson(res);
}

