import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { WebSocket } from 'ws';
import * as webpush from 'web-push';
import { getOrCreateVapidKeys, isValidPushEndpoint } from './galleryService';

export type LiveStreamStatus = 'scheduled' | 'live' | 'ended';
export type LiveStreamVisibility = 'public' | 'internal';
export type LiveStreamKind = 'video' | 'podcast';

export interface LiveReminderSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string;
  createdAt: string;
}

export const DEFAULT_LIVE_REACTIONS: string[] = ['❤️', '👍', '🔥', '👏', '😂', '😮'];

export const PRESET_LIVE_REACTIONS: string[] = [
  '❤️', '👍', '🔥', '👏', '😂', '😮', '🎉', '😍', '🙌', '💯', '🤩', '🤔', '🙏', '😢', '👌', '🚀',
];

export interface LiveChatMessage {
  id: string;
  streamId: string;
  senderName: string;
  senderUserId?: string | null;
  ipAddress?: string | null;
  isHost: boolean;
  text: string;
  createdAt: string;
}

export interface LivePollOption {
  id: string;
  text: string;
  votes: number;
}

export interface LivePollRecord {
  id: string;
  streamId: string;
  question: string;
  options: LivePollOption[];
  status: 'active' | 'closed';
  showResultsLive?: boolean;
  totalVotes: number;
  createdAt: string;
  closedAt: string | null;
  /** Hashed voter key -> chosen optionId (never exposed directly to clients) */
  votesByActor: Record<string, string>;
}

export interface LivePollPublicOptionDto {
  id: string;
  text: string;
  votes: number;
  percentage: number;
}

export interface LivePollPublicDto {
  id: string;
  streamId: string;
  question: string;
  options: LivePollPublicOptionDto[];
  status: 'active' | 'closed';
  showResultsLive: boolean;
  resultsHidden: boolean;
  totalVotes: number;
  createdAt: string;
  closedAt: string | null;
  myOptionId: string | null;
}

export interface LiveStreamRecord {
  id: string;
  streamKind: LiveStreamKind;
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
  qualityPreset: '720p' | '480p' | '360p';
  deviceType: 'mobile' | 'desktop' | 'unknown';
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  peakViewers: number;
  totalViews: number;
  likesCount: number;
  previewImageDataUrl: string | null;
  hasRecording?: boolean;
  recordingFileName?: string | null;
  recordingMime?: string | null;
  recordingSizeBytes?: number;
  publishedItemId?: string | null;
  publishedItemType?: 'video' | 'podcast' | null;
  publishedAt?: string | null;
  scheduledFor?: string | null;
  reminderLeadMinutes?: number;
  reminderSentAt?: string | null;
  startedPushSentAt?: string | null;
  reminders?: LiveReminderSubscription[];
  broadcasterKeyHash: string;
  chatMessages: LiveChatMessage[];
  polls?: LivePollRecord[];
}

export interface LiveStreamPublicDto {
  id: string;
  streamKind: LiveStreamKind;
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
  allowGuestRequests: boolean;
  allowedReactions: string[];
  qualityPreset: '720p' | '480p' | '360p';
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
  hasRecording: boolean;
  recordingMime: string | null;
  recordingSizeBytes: number;
  publishedItemId: string | null;
  publishedItemType: 'video' | 'podcast' | null;
  publishedAt: string | null;
  scheduledFor: string | null;
  reminderLeadMinutes: number;
  remindersCount: number;
}

export interface ViewerSession {
  viewerId: string;
  ws: WebSocket;
  displayName: string;
  userId: string | null;
  ipAddress: string;
  isAuthenticated: boolean;
  joinedAt: number;
  lastChatAt: number;
  lastLikeAt: number;
  lastReactionAt: number;
  lastVoteAt?: number;
  relaySubscribed?: boolean;
  mseActive?: boolean;
  needsFallback?: boolean;
}

export type CoHostStatus = 'requested' | 'invited' | 'on_air';

export interface CoHostEntry {
  viewerId: string;
  userId: string | null;
  displayName: string;
  isAuthenticated: boolean;
  status: CoHostStatus;
  mutedByHost: boolean;
  selfMuted: boolean;
  requestedAt: number;
  updatedAt: number;
  lastActionAt: number;
}

export interface ActiveRoomRuntime {
  streamId: string;
  broadcasterWs: WebSocket | null;
  broadcasterLastChatAt: number;
  broadcasterLastFrameAt: number;
  broadcasterLastStreamFrameAt: number;
  relayMime: string | null;
  relayInitChunk: string | null;
  relayRecentChunks: string[];
  relayInitBuffer: Buffer | null;
  relayRecentBuffers: Buffer[];
  latestLiveFrame: string | null;
  latestLiveFrameBuffer: Buffer | null;
  // Unified server-buffered live stream (single 0x04 recording feed -> disk + smooth immediate MSE playback)
  webmInitSegment: Buffer | null;
  webmPendingBytes: Buffer;
  webmLastEmitAt: number;
  liveClusterRing: Buffer[];
  /** Bytes since the last cluster (keyframe) start, for late joiners */
  liveGop: Buffer[];
  liveGopBytes: number;
  liveTail: Buffer;
  viewers: Map<string, ViewerSession>;
  seenViewerIds: Set<string>;
  cohosts: Map<string, CoHostEntry>;
}

const WEBM_CLUSTER_ID = Buffer.from([0x1f, 0x43, 0xb6, 0x75]);
const MP4_MOOF_BOX_ID = Buffer.from([0x6d, 0x6f, 0x6f, 0x66]); // 'moof'
const MAX_LIVE_GOP_BYTES = 8 * 1024 * 1024;
const MAX_PENDING_INIT_BYTES = 2_500_000;
const WS_PREFIX_MSE_CHUNK = 0x02;
const WS_PREFIX_MSE_INIT = 0x03;

/**
 * Extracts the reusable init segment (0x03-prefixed) once, forwards live bytes
 * immediately (0x02-prefixed) without artificial buffering delay, and tracks
 * the latest GOP (bytes since the last WebM Cluster / MP4 moof boundary) so late
 * joiners and resyncing viewers begin cleanly on a decodable boundary.
 */
export function ingestRecordingChunkForLive(
  room: ActiveRoomRuntime,
  chunk: Buffer,
  mimeHint?: string | null
): { initPacket: Buffer | null; livePacket: Buffer | null } {
  const none = { initPacket: null, livePacket: null };
  if (!chunk || chunk.length === 0) return none;

  const isMp4 = (mimeHint || room.relayMime || '').toLowerCase().includes('mp4');
  let initPacket: Buffer | null = null;
  let data = chunk;

  if (!room.webmInitSegment) {
    if (isMp4) {
      // Wait for first moof if combined with ftyp+moov; keep 4-byte box size attached to moof
      const moofIdx = chunk.indexOf(MP4_MOOF_BOX_ID);
      if (moofIdx >= 4) {
        const boxStart = moofIdx - 4;
        if (boxStart > 0) {
          initPacket = Buffer.concat([
            Buffer.from([WS_PREFIX_MSE_INIT]),
            chunk.subarray(0, boxStart),
          ]);
          room.webmInitSegment = initPacket;
          data = Buffer.from(chunk.subarray(boxStart));
        } else {
          room.webmInitSegment = Buffer.concat([Buffer.from([WS_PREFIX_MSE_INIT]), chunk]);
          room.webmLastEmitAt = Date.now();
          return { initPacket: room.webmInitSegment, livePacket: null };
        }
      } else {
        room.webmInitSegment = Buffer.concat([Buffer.from([WS_PREFIX_MSE_INIT]), chunk]);
        room.webmLastEmitAt = Date.now();
        return { initPacket: room.webmInitSegment, livePacket: null };
      }
    } else {
      room.webmPendingBytes =
        room.webmPendingBytes.length > 0 ? Buffer.concat([room.webmPendingBytes, chunk]) : chunk;
      const first = room.webmPendingBytes.indexOf(WEBM_CLUSTER_ID);
      if (first <= 0) {
        if (room.webmPendingBytes.length > MAX_PENDING_INIT_BYTES) {
          room.webmPendingBytes = Buffer.alloc(0);
        }
        return none;
      }
      initPacket = Buffer.concat([
        Buffer.from([WS_PREFIX_MSE_INIT]),
        room.webmPendingBytes.subarray(0, first),
      ]);
      room.webmInitSegment = initPacket;
      data = Buffer.from(room.webmPendingBytes.subarray(first));
      room.webmPendingBytes = Buffer.alloc(0);
    }
  }

  // Track the current GOP so late joiners and resyncs start on a clean Cluster/moof boundary
  if (isMp4) {
    // Prefix previous 3 bytes so a 4-byte 'moof' marker split across chunks is still detected
    const combined = room.liveTail.length > 0 ? Buffer.concat([room.liveTail, data]) : data;
    // MP4 box header is [4-byte size]['moof'], so box starts 4 bytes before 'moof' when available
    const moofIdx = combined.lastIndexOf(MP4_MOOF_BOX_ID);
    if (moofIdx >= 4) {
      const gopStart = Buffer.from(combined.subarray(moofIdx - 4));
      room.liveGop = [gopStart];
      room.liveGopBytes = gopStart.length;
    } else {
      room.liveGop.push(data);
      room.liveGopBytes += data.length;
      if (room.liveGopBytes > MAX_LIVE_GOP_BYTES) {
        // Keep newest chunk boundary rather than leaving late joiners permanently empty
        while (room.liveGop.length > 1 && room.liveGopBytes > MAX_LIVE_GOP_BYTES) {
          const removed = room.liveGop.shift()!;
          room.liveGopBytes -= removed.length;
        }
      }
    }
    room.liveTail =
      combined.length >= 7
        ? Buffer.from(combined.subarray(combined.length - 7))
        : Buffer.from(combined);
  } else {
    // Prefix previous 3 bytes so a 4-byte WebM Cluster ID split across chunk boundaries is detected
    const combined = room.liveTail.length > 0 ? Buffer.concat([room.liveTail, data]) : data;
    const lastClusterIdx = combined.lastIndexOf(WEBM_CLUSTER_ID);
    if (lastClusterIdx !== -1) {
      const gopStart = Buffer.from(combined.subarray(lastClusterIdx));
      room.liveGop = [gopStart];
      room.liveGopBytes = gopStart.length;
    } else {
      room.liveGop.push(data);
      room.liveGopBytes += data.length;
      if (room.liveGopBytes > MAX_LIVE_GOP_BYTES) {
        // Safety cap against unbounded RAM if a broken encoder stops emitting Cluster IDs
        room.liveGop = [];
        room.liveGopBytes = 0;
      }
    }
    room.liveTail =
      combined.length >= 3
        ? Buffer.from(combined.subarray(combined.length - 3))
        : Buffer.from(combined);
  }

  room.webmLastEmitAt = Date.now();
  const livePacket = Buffer.concat([Buffer.from([WS_PREFIX_MSE_CHUNK]), data]);
  return { initPacket, livePacket };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const RECORDINGS_DIR = path.join(DATA_DIR, 'live_recordings');
const STORE_PATH = path.join(DATA_DIR, 'live_streams.json');
const MAX_PERSISTED_STREAMS = 100;
const MAX_CHAT_HISTORY = 500;
const MAX_PREVIEW_BYTES = 260_000;
const MAX_RECORDING_BYTES = 512 * 1024 * 1024; // 512 MB safety cap per live replay

const streamsMap = new Map<string, LiveStreamRecord>();
const roomsMap = new Map<string, ActiveRoomRuntime>();

interface ActiveRecordingHandle {
  fileName: string;
  filePath: string;
  mime: string;
  ws: fs.WriteStream;
  bytesWritten: number;
}
const recordingHandles = new Map<string, ActiveRecordingHandle>();

export function getSafeRecordingPath(fileName: string | null | undefined): string | null {
  if (!fileName || typeof fileName !== 'string') return null;
  const base = path.basename(fileName.trim());
  if (!/^live-[A-Za-z0-9_-]{4,80}\.(webm|mp4)$/.test(base)) return null;
  const resolved = path.resolve(RECORDINGS_DIR, base);
  if (!resolved.startsWith(RECORDINGS_DIR + path.sep)) return null;
  return resolved;
}

export function openRecordingStream(
  streamId: string,
  rawMime?: string,
  rawExt?: string
): { fileName: string; mime: string } | null {
  const record = streamsMap.get(streamId);
  if (!record || record.status !== 'live') return null;
  if (!/^live-[A-Za-z0-9_-]{4,80}$/.test(streamId)) return null;

  const existing = recordingHandles.get(streamId);
  if (existing) {
    return { fileName: existing.fileName, mime: existing.mime };
  }

  const ext = rawExt === 'mp4' || (typeof rawMime === 'string' && rawMime.toLowerCase().includes('mp4'))
    ? 'mp4'
    : 'webm';
  const isAudioStream = record.streamKind === 'podcast' || (typeof rawMime === 'string' && rawMime.toLowerCase().startsWith('audio/'));
  const cleanMime = ext === 'mp4' ? (isAudioStream ? 'audio/mp4' : 'video/mp4') : (isAudioStream ? 'audio/webm' : 'video/webm');
  const fileName = `${streamId}.${ext}`;
  const filePath = getSafeRecordingPath(fileName);
  if (!filePath) return null;

  try {
    if (!fs.existsSync(RECORDINGS_DIR)) {
      fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
    }
    // Check if we're resuming after a brief WS reconnect for the same stream
    const alreadyExists = fs.existsSync(filePath);
    const existingSize = alreadyExists ? fs.statSync(filePath).size : 0;
    const writeStream = fs.createWriteStream(filePath, { flags: alreadyExists ? 'a' : 'w' });
    writeStream.on('error', (err) => {
      console.warn('[LiveService] Recording write warning:', (err as any)?.message || err);
    });
    recordingHandles.set(streamId, {
      fileName,
      filePath,
      mime: cleanMime,
      ws: writeStream,
      bytesWritten: existingSize,
    });
    record.recordingFileName = fileName;
    record.recordingMime = cleanMime;
    scheduleSave();
    return { fileName, mime: cleanMime };
  } catch (err) {
    console.warn('[LiveService] Failed to open recording file:', (err as any)?.message || err);
    return null;
  }
}

export function appendRecordingChunk(streamId: string, chunk: Buffer): boolean {
  if (!chunk || chunk.length === 0) return false;
  let handle = recordingHandles.get(streamId);
  if (!handle) {
    const opened = openRecordingStream(streamId);
    if (!opened) return false;
    handle = recordingHandles.get(streamId);
    if (!handle) return false;
  }
  if (handle.bytesWritten + chunk.length > MAX_RECORDING_BYTES) return false;
  try {
    handle.ws.write(chunk);
    handle.bytesWritten += chunk.length;
    const record = streamsMap.get(streamId);
    if (record && handle.bytesWritten > 0) {
      record.hasRecording = true;
      record.recordingSizeBytes = handle.bytesWritten;
    }
    return true;
  } catch {
    return false;
  }
}

export function finalizeRecording(streamId: string): void {
  const handle = recordingHandles.get(streamId);
  const record = streamsMap.get(streamId);
  if (handle) {
    recordingHandles.delete(streamId);
    try {
      handle.ws.end();
    } catch {}
    try {
      if (fs.existsSync(handle.filePath)) {
        const size = fs.statSync(handle.filePath).size;
        if (size > 1024 && record) {
          record.hasRecording = true;
          record.recordingFileName = handle.fileName;
          record.recordingMime = handle.mime;
          record.recordingSizeBytes = size;
          scheduleSave();
        } else if (size === 0) {
          fs.unlinkSync(handle.filePath);
          if (record) {
            record.hasRecording = false;
            record.recordingFileName = null;
            record.recordingSizeBytes = 0;
            scheduleSave();
          }
        }
      }
    } catch {}
  } else if (record?.recordingFileName) {
    const p = getSafeRecordingPath(record.recordingFileName);
    try {
      if (p && fs.existsSync(p)) {
        const size = fs.statSync(p).size;
        if (size > 1024) {
          record.hasRecording = true;
          record.recordingSizeBytes = size;
          scheduleSave();
        }
      }
    } catch {}
  }
}

let saveTimer: NodeJS.Timeout | null = null;
let initialized = false;

export function hashBroadcasterKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

export function sanitizePlainText(input: unknown, maxLen: number): string {
  const raw = typeof input === 'string' ? input : '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeAllowedReactions(input: unknown): string[] {
  if (!Array.isArray(input)) return [...DEFAULT_LIVE_REACTIONS];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw
      .replace(/[\u0000-\u001F\u007F<>\"'`\\]/g, '')
      .trim();
    if (!cleaned || cleaned.length > 16) continue;
    if (seen.has(cleaned)) continue;
    // Reject plain ASCII alphanumeric words so reactions stay emoji/symbols
    if (/^[A-Za-z0-9\s]+$/.test(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 12) break;
  }
  return out.length > 0 ? out : [...DEFAULT_LIVE_REACTIONS];
}

export function toPublicChatMessage(msg: LiveChatMessage): Omit<LiveChatMessage, 'ipAddress'> {
  return {
    id: msg.id,
    streamId: msg.streamId,
    senderName: msg.senderName,
    senderUserId: msg.senderUserId ?? null,
    isHost: msg.isHost,
    text: msg.text,
    createdAt: msg.createdAt,
  };
}

export function validatePreviewFrameDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_PREVIEW_BYTES) return null;
  if (!/^data:image\/(jpeg|jpg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return null;
  return trimmed;
}

function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    persistNow();
  }, 500);
}

function persistNow(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const ordered = Array.from(streamsMap.values())
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .slice(0, MAX_PERSISTED_STREAMS);
    const tmp = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, streams: ordered }, null, 2), 'utf8');
    fs.renameSync(tmp, STORE_PATH);
  } catch (err) {
    console.warn('[LiveService] Persist warning:', (err as any)?.message || err);
  }
}

export function initLiveStreams(): void {
  if (initialized) return;
  initialized = true;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      const list: any[] = Array.isArray(parsed?.streams) ? parsed.streams : [];
      const nowIso = new Date().toISOString();
      let changed = false;
      for (const item of list) {
        if (!item || typeof item.id !== 'string') continue;
        if (item.status === 'live') {
          const startedMs = new Date(item.startedAt || nowIso).getTime();
          item.status = 'ended';
          item.endedAt = item.endedAt || nowIso;
          item.durationSeconds = Math.max(
            Number(item.durationSeconds) || 0,
            Math.max(0, Math.round((Date.now() - startedMs) / 1000))
          );
          changed = true;
        }
        const recPath = getSafeRecordingPath(item.recordingFileName);
        let hasRec = false;
        let recSize = 0;
        if (recPath && fs.existsSync(recPath)) {
          try {
            recSize = fs.statSync(recPath).size;
            hasRec = recSize > 1024;
          } catch {}
        }
        streamsMap.set(item.id, {
          ...item,
          streamKind: item.streamKind === 'podcast' ? 'podcast' : 'video',
          showOnHome: item.showOnHome !== false,
          allowReactions: item.allowReactions !== false,
          allowGuestRequests: item.allowGuestRequests !== false,
          allowedReactions: sanitizeAllowedReactions(item.allowedReactions),
          hasRecording: hasRec,
          recordingFileName: hasRec ? item.recordingFileName : null,
          recordingMime: hasRec ? (item.recordingMime || (item.streamKind === 'podcast' ? 'audio/webm' : 'video/webm')) : null,
          recordingSizeBytes: hasRec ? recSize : 0,
          publishedItemId: typeof item.publishedItemId === 'string' && item.publishedItemId ? item.publishedItemId : null,
          publishedItemType: item.publishedItemType === 'podcast' || item.publishedItemType === 'video' ? item.publishedItemType : null,
          publishedAt: typeof item.publishedAt === 'string' && item.publishedAt ? item.publishedAt : null,
          scheduledFor: typeof item.scheduledFor === 'string' && item.scheduledFor ? item.scheduledFor : null,
          reminderLeadMinutes: clampReminderLeadMinutes(item.reminderLeadMinutes),
          reminderSentAt: typeof item.reminderSentAt === 'string' && item.reminderSentAt ? item.reminderSentAt : null,
          startedPushSentAt: typeof item.startedPushSentAt === 'string' && item.startedPushSentAt ? item.startedPushSentAt : null,
          reminders: Array.isArray(item.reminders)
            ? item.reminders.filter((r: any) => r && typeof r.endpoint === 'string' && r.p256dh && r.auth).slice(0, MAX_REMINDERS_PER_STREAM)
            : [],
          chatMessages: Array.isArray(item.chatMessages) ? item.chatMessages.slice(-MAX_CHAT_HISTORY) : [],
          polls: sanitizePersistedPolls(item.id, item.polls, changed),
          previewImageDataUrl: validatePreviewFrameDataUrl(item.previewImageDataUrl),
        });
      }
      if (changed) {
        persistNow();
      }
    }
  } catch (err) {
    console.warn('[LiveService] Init warning:', (err as any)?.message || err);
  }
}

export function getOrCreateRoom(streamId: string): ActiveRoomRuntime {
  let room = roomsMap.get(streamId);
  if (!room) {
    room = {
      streamId,
      broadcasterWs: null,
      broadcasterLastChatAt: 0,
      broadcasterLastFrameAt: 0,
      broadcasterLastStreamFrameAt: 0,
      relayMime: null,
      relayInitChunk: null,
      relayRecentChunks: [],
      relayInitBuffer: null,
      relayRecentBuffers: [],
      latestLiveFrame: null,
      latestLiveFrameBuffer: null,
      webmInitSegment: null,
      webmPendingBytes: Buffer.alloc(0),
      webmLastEmitAt: 0,
      liveClusterRing: [],
      liveGop: [],
      liveGopBytes: 0,
      liveTail: Buffer.alloc(0),
      viewers: new Map(),
      seenViewerIds: new Set(),
      cohosts: new Map(),
    };
    roomsMap.set(streamId, room);
  }
  return room;
}

export function getRoom(streamId: string): ActiveRoomRuntime | undefined {
  return roomsMap.get(streamId);
}

export function getStreamRecord(streamId: string): LiveStreamRecord | undefined {
  return streamsMap.get(streamId);
}

export function toPublicLiveDto(record: LiveStreamRecord): LiveStreamPublicDto {
  const room = roomsMap.get(record.id);
  const viewerCount = record.status === 'live' && room ? room.viewers.size : 0;
  const broadcasterOnline = Boolean(
    record.status === 'live' && room?.broadcasterWs && room.broadcasterWs.readyState === 1
  );
  const liveDuration =
    record.status === 'live'
      ? Math.max(0, Math.round((Date.now() - new Date(record.startedAt).getTime()) / 1000))
      : record.durationSeconds;

  return {
    id: record.id,
    streamKind: record.streamKind === 'podcast' ? 'podcast' : 'video',
    title: record.title,
    description: record.description,
    categoryId: record.categoryId,
    categoryName: record.categoryName,
    categoryColor: record.categoryColor,
    visibility: record.visibility,
    showOnHome: record.showOnHome !== false,
    status: record.status,
    hostUserId: record.hostUserId,
    hostUsername: record.hostUsername,
    hostFullName: record.hostFullName,
    allowChat: record.allowChat,
    allowLikes: record.allowLikes,
    allowReactions: record.allowReactions !== false,
    allowGuestRequests: record.allowGuestRequests !== false,
    allowedReactions: sanitizeAllowedReactions(record.allowedReactions),
    qualityPreset: record.qualityPreset,
    deviceType: record.deviceType,
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    durationSeconds: liveDuration,
    peakViewers: Math.max(record.peakViewers, viewerCount),
    viewerCount,
    totalViews: record.totalViews,
    likesCount: record.likesCount,
    commentsCount: Array.isArray(record.chatMessages) ? record.chatMessages.length : 0,
    broadcasterOnline,
    previewImageDataUrl: record.previewImageDataUrl,
    hasRecording: Boolean(record.hasRecording && record.recordingFileName),
    recordingMime: record.hasRecording ? (record.recordingMime || (record.streamKind === 'podcast' ? 'audio/webm' : 'video/webm')) : null,
    recordingSizeBytes: Number(record.recordingSizeBytes) || 0,
    publishedItemId: record.publishedItemId || null,
    publishedItemType: record.publishedItemType || null,
    publishedAt: record.publishedAt || null,
    scheduledFor: record.scheduledFor || null,
    reminderLeadMinutes: clampReminderLeadMinutes(record.reminderLeadMinutes),
    remindersCount: Array.isArray(record.reminders) ? record.reminders.length : 0,
  };
}

export function listStreams(options: {
  includeInternal: boolean;
  includeHiddenFromHome?: boolean;
  status?: 'scheduled' | 'live' | 'ended' | 'all';
  categoryId?: string;
  kind?: LiveStreamKind | 'all';
}): LiveStreamPublicDto[] {
  const statusFilter = options.status || 'all';
  const kindFilter = options.kind || 'all';
  const catFilter = (options.categoryId || '').trim();
  const includeHidden = Boolean(options.includeHiddenFromHome);
  const out: LiveStreamPublicDto[] = [];

  for (const record of streamsMap.values()) {
    const recKind: LiveStreamKind = record.streamKind === 'podcast' ? 'podcast' : 'video';
    if (!options.includeInternal && record.visibility === 'internal') continue;
    if (!includeHidden && record.showOnHome === false) continue;
    if (statusFilter !== 'all' && record.status !== statusFilter) continue;
    if (kindFilter !== 'all' && recKind !== kindFilter) continue;
    if (catFilter && catFilter !== 'all' && record.categoryId !== catFilter) continue;
    out.push(toPublicLiveDto(record));
  }

  const statusRank = (s: LiveStreamStatus) => (s === 'live' ? 0 : s === 'scheduled' ? 1 : 2);
  out.sort((a, b) => {
    const ra = statusRank(a.status);
    const rb = statusRank(b.status);
    if (ra !== rb) return ra - rb;
    if (a.status === 'live' && b.viewerCount !== a.viewerCount) {
      return b.viewerCount - a.viewerCount;
    }
    if (a.status === 'scheduled') {
      const ta = new Date(a.scheduledFor || a.startedAt).getTime();
      const tb = new Date(b.scheduledFor || b.startedAt).getTime();
      return ta - tb;
    }
    return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime();
  });

  return out;
}

export function createLiveStream(input: {
  streamKind?: LiveStreamKind;
  title: string;
  description?: string;
  categoryId: string;
  categoryName: string;
  categoryColor?: string;
  visibility?: LiveStreamVisibility;
  showOnHome?: boolean;
  hostUserId: string;
  hostUsername: string;
  hostFullName: string;
  allowChat?: boolean;
  allowLikes?: boolean;
  allowReactions?: boolean;
  allowGuestRequests?: boolean;
  allowedReactions?: string[];
  qualityPreset?: '720p' | '480p' | '360p';
  deviceType?: 'mobile' | 'desktop' | 'unknown';
  previewImageDataUrl?: string | null;
}): { record: LiveStreamRecord; dto: LiveStreamPublicDto; broadcasterKey: string } {
  const id = `live-${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;
  const broadcasterKey = crypto.randomBytes(24).toString('hex');
  const nowIso = new Date().toISOString();
  const streamKind: LiveStreamKind = input.streamKind === 'podcast' ? 'podcast' : 'video';

  const quality: '720p' | '480p' | '360p' =
    input.qualityPreset === '480p' || input.qualityPreset === '360p' ? input.qualityPreset : '720p';
  const deviceType: 'mobile' | 'desktop' | 'unknown' =
    input.deviceType === 'mobile' || input.deviceType === 'desktop' ? input.deviceType : 'unknown';

  const record: LiveStreamRecord = {
    id,
    streamKind,
    title: sanitizePlainText(input.title, 140) || (streamKind === 'podcast' ? 'پخش زنده پادکست' : 'پخش زنده'),
    description: sanitizePlainText(input.description, 2000),
    categoryId: sanitizePlainText(input.categoryId, 120),
    categoryName: sanitizePlainText(input.categoryName, 140) || 'کانال عمومی',
    categoryColor: sanitizePlainText(input.categoryColor, 32) || (streamKind === 'podcast' ? 'violet' : 'rose'),
    visibility: input.visibility === 'internal' ? 'internal' : 'public',
    showOnHome: input.showOnHome !== false,
    status: 'live',
    hostUserId: input.hostUserId,
    hostUsername: input.hostUsername,
    hostFullName: sanitizePlainText(input.hostFullName, 120) || input.hostUsername,
    allowChat: input.allowChat !== false,
    allowLikes: input.allowLikes !== false,
    allowReactions: input.allowReactions !== false,
    allowGuestRequests: input.allowGuestRequests !== false,
    allowedReactions: sanitizeAllowedReactions(input.allowedReactions),
    qualityPreset: quality,
    deviceType,
    startedAt: nowIso,
    endedAt: null,
    durationSeconds: 0,
    peakViewers: 0,
    totalViews: 0,
    likesCount: 0,
    previewImageDataUrl: validatePreviewFrameDataUrl(input.previewImageDataUrl),
    broadcasterKeyHash: hashBroadcasterKey(broadcasterKey),
    chatMessages: [],
    polls: [],
  };

  streamsMap.set(id, record);
  getOrCreateRoom(id);
  scheduleSave();

  return { record, dto: toPublicLiveDto(record), broadcasterKey };
}

export function verifyBroadcasterKey(record: LiveStreamRecord, candidateKey: string): boolean {
  if (!candidateKey || typeof candidateKey !== 'string') return false;
  try {
    const a = Buffer.from(record.broadcasterKeyHash, 'hex');
    const b = Buffer.from(hashBroadcasterKey(candidateKey), 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

const MAX_REMINDERS_PER_STREAM = 5000;
const REMINDER_CHECK_INTERVAL_MS = 20_000;
let reminderSchedulerTimer: ReturnType<typeof setInterval> | null = null;

export function clampReminderLeadMinutes(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 15;
  return Math.max(1, Math.min(1440, Math.round(n)));
}

export function validateFutureScheduledIso(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw.trim());
  if (!Number.isFinite(ms)) return null;
  const now = Date.now();
  // Must be at least 30s ahead and within 1 year
  if (ms < now + 30_000 || ms > now + 366 * 24 * 60 * 60 * 1000) return null;
  return new Date(ms).toISOString();
}

export function createScheduledLiveStream(input: {
  streamKind?: LiveStreamKind;
  title: string;
  description?: string;
  categoryId: string;
  categoryName: string;
  categoryColor?: string;
  visibility?: LiveStreamVisibility;
  showOnHome?: boolean;
  hostUserId: string;
  hostUsername: string;
  hostFullName: string;
  allowChat?: boolean;
  allowLikes?: boolean;
  allowReactions?: boolean;
  allowGuestRequests?: boolean;
  allowedReactions?: string[];
  qualityPreset?: '720p' | '480p' | '360p';
  deviceType?: 'mobile' | 'desktop' | 'unknown';
  previewImageDataUrl?: string | null;
  scheduledFor: string;
  reminderLeadMinutes?: number;
}): { record: LiveStreamRecord; dto: LiveStreamPublicDto } {
  const id = `live-${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;
  const placeholderKey = crypto.randomBytes(24).toString('hex');
  const streamKind: LiveStreamKind = input.streamKind === 'podcast' ? 'podcast' : 'video';
  const quality: '720p' | '480p' | '360p' =
    input.qualityPreset === '480p' || input.qualityPreset === '360p' ? input.qualityPreset : '720p';
  const deviceType: 'mobile' | 'desktop' | 'unknown' =
    input.deviceType === 'mobile' || input.deviceType === 'desktop' ? input.deviceType : 'unknown';

  const record: LiveStreamRecord = {
    id,
    streamKind,
    title: sanitizePlainText(input.title, 140) || (streamKind === 'podcast' ? 'پخش زنده پادکست' : 'پخش زنده'),
    description: sanitizePlainText(input.description, 2000),
    categoryId: sanitizePlainText(input.categoryId, 120),
    categoryName: sanitizePlainText(input.categoryName, 140) || 'کانال عمومی',
    categoryColor: sanitizePlainText(input.categoryColor, 32) || (streamKind === 'podcast' ? 'violet' : 'rose'),
    visibility: input.visibility === 'internal' ? 'internal' : 'public',
    showOnHome: input.showOnHome !== false,
    status: 'scheduled',
    hostUserId: input.hostUserId,
    hostUsername: input.hostUsername,
    hostFullName: sanitizePlainText(input.hostFullName, 120) || input.hostUsername,
    allowChat: input.allowChat !== false,
    allowLikes: input.allowLikes !== false,
    allowReactions: input.allowReactions !== false,
    allowGuestRequests: input.allowGuestRequests !== false,
    allowedReactions: sanitizeAllowedReactions(input.allowedReactions),
    qualityPreset: quality,
    deviceType,
    startedAt: input.scheduledFor,
    endedAt: null,
    durationSeconds: 0,
    peakViewers: 0,
    totalViews: 0,
    likesCount: 0,
    previewImageDataUrl: validatePreviewFrameDataUrl(input.previewImageDataUrl),
    scheduledFor: input.scheduledFor,
    reminderLeadMinutes: clampReminderLeadMinutes(input.reminderLeadMinutes),
    reminderSentAt: null,
    startedPushSentAt: null,
    reminders: [],
    broadcasterKeyHash: hashBroadcasterKey(placeholderKey),
    chatMessages: [],
    polls: [],
  };

  streamsMap.set(id, record);
  scheduleSave();
  return { record, dto: toPublicLiveDto(record) };
}

export function startScheduledLiveStream(
  streamId: string,
  opts?: { qualityPreset?: '720p' | '480p' | '360p'; deviceType?: 'mobile' | 'desktop' | 'unknown'; previewImageDataUrl?: string | null }
): { record: LiveStreamRecord; dto: LiveStreamPublicDto; broadcasterKey: string } | null {
  const record = streamsMap.get(streamId);
  if (!record || record.status !== 'scheduled') return null;

  const broadcasterKey = crypto.randomBytes(24).toString('hex');
  const nowIso = new Date().toISOString();
  record.status = 'live';
  record.startedAt = nowIso;
  record.endedAt = null;
  record.durationSeconds = 0;
  record.broadcasterKeyHash = hashBroadcasterKey(broadcasterKey);
  if (opts?.qualityPreset === '720p' || opts?.qualityPreset === '480p' || opts?.qualityPreset === '360p') {
    record.qualityPreset = opts.qualityPreset;
  }
  if (opts?.deviceType === 'mobile' || opts?.deviceType === 'desktop') {
    record.deviceType = opts.deviceType;
  }
  if (typeof opts?.previewImageDataUrl === 'string') {
    const validCover = validatePreviewFrameDataUrl(opts.previewImageDataUrl);
    if (validCover) record.previewImageDataUrl = validCover;
  }
  getOrCreateRoom(streamId);
  scheduleSave();
  return { record, dto: toPublicLiveDto(record), broadcasterKey };
}

export function saveStreamReminder(
  streamId: string,
  sub: { endpoint: string; p256dh: string; auth: string },
  userAgent = ''
): { remindersCount: number } {
  const record = streamsMap.get(streamId);
  if (!record) throw new Error('پخش زنده یافت نشد.');
  if (record.status !== 'scheduled') {
    throw new Error('یادآور فقط برای پخش‌های زمان‌بندی‌شده قابل فعال‌سازی است.');
  }
  const endpoint = String(sub.endpoint || '').trim();
  const p256dh = String(sub.p256dh || '').trim();
  const auth = String(sub.auth || '').trim();
  if (!isValidPushEndpoint(endpoint) || !p256dh || !auth || p256dh.length > 512 || auth.length > 256) {
    throw new Error('اطلاعات اشتراک اعلان مرورگر نامعتبر است.');
  }
  const list = Array.isArray(record.reminders) ? record.reminders : [];
  const id = `lrem-${crypto.createHash('sha256').update(`${streamId}:${endpoint}`).digest('hex').slice(0, 20)}`;
  const existingIdx = list.findIndex((r) => r.endpoint === endpoint);
  const entry: LiveReminderSubscription = {
    id,
    endpoint,
    p256dh,
    auth,
    userAgent: sanitizePlainText(userAgent, 250),
    createdAt: new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    list[existingIdx] = entry;
  } else {
    if (list.length >= MAX_REMINDERS_PER_STREAM) {
      throw new Error('ظرفیت یادآورهای این پخش تکمیل شده است.');
    }
    list.push(entry);
  }
  record.reminders = list;
  scheduleSave();
  return { remindersCount: list.length };
}

export function removeStreamReminder(streamId: string, endpoint: string): { remindersCount: number } {
  const record = streamsMap.get(streamId);
  if (!record) throw new Error('پخش زنده یافت نشد.');
  const cleanEndpoint = String(endpoint || '').trim();
  if (!cleanEndpoint) {
    return { remindersCount: Array.isArray(record.reminders) ? record.reminders.length : 0 };
  }
  const list = Array.isArray(record.reminders) ? record.reminders : [];
  const next = list.filter((r) => r.endpoint !== cleanEndpoint);
  if (next.length !== list.length) {
    record.reminders = next;
    scheduleSave();
  }
  return { remindersCount: next.length };
}

export async function dispatchStreamPushNotifications(
  streamId: string,
  kind: 'reminder' | 'started'
): Promise<{ sent: number; failed: number }> {
  const record = streamsMap.get(streamId);
  if (!record) return { sent: 0, failed: 0 };

  if (kind === 'reminder' && record.reminderSentAt) return { sent: 0, failed: 0 };
  if (kind === 'started' && record.startedPushSentAt) return { sent: 0, failed: 0 };

  const nowIso = new Date().toISOString();
  if (kind === 'reminder') record.reminderSentAt = nowIso;
  if (kind === 'started') record.startedPushSentAt = nowIso;
  scheduleSave();

  const subs = Array.isArray(record.reminders) ? [...record.reminders] : [];
  if (subs.length === 0) return { sent: 0, failed: 0 };

  try {
    await getOrCreateVapidKeys();
  } catch (err) {
    console.warn('[LivePush] VAPID init warning:', (err as any)?.message || err);
    return { sent: 0, failed: subs.length };
  }

  const isPodcast = record.streamKind === 'podcast';
  const lead = clampReminderLeadMinutes(record.reminderLeadMinutes);
  const title =
    kind === 'started'
      ? isPodcast
        ? `پادکست زنده آغاز شد: ${record.title}`
        : `پخش زنده آغاز شد: ${record.title}`
      : isPodcast
      ? `یادآور پادکست زنده (${lead} دقیقه دیگر)`
      : `یادآور پخش زنده (${lead} دقیقه دیگر)`;

  const body =
    kind === 'started'
      ? `${record.hostFullName} در «${record.categoryName}» هم‌اکنون روی آنتن است.`
      : `«${record.title}» با اجرای ${record.hostFullName} در «${record.categoryName}» به‌زودی شروع می‌شود.`;

  const payload = JSON.stringify({
    title,
    body,
    url: `/?live=${encodeURIComponent(record.id)}`,
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    tag: `vg-live-${record.id}-${kind}`,
  });

  const expired = new Set<string>();
  let sent = 0;
  let failed = 0;

  await Promise.allSettled(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          { TTL: 3600 }
        );
        sent += 1;
      } catch (err: any) {
        failed += 1;
        const code = Number(err?.statusCode || 0);
        if (code === 404 || code === 410) {
          expired.add(sub.endpoint);
        }
      }
    })
  );

  if (expired.size > 0 && Array.isArray(record.reminders)) {
    record.reminders = record.reminders.filter((r) => !expired.has(r.endpoint));
    scheduleSave();
  }

  return { sent, failed };
}

export function startLiveReminderScheduler(): void {
  if (reminderSchedulerTimer) return;
  reminderSchedulerTimer = setInterval(() => {
    const now = Date.now();
    for (const record of streamsMap.values()) {
      if (record.status !== 'scheduled' || !record.scheduledFor || record.reminderSentAt) continue;
      const targetMs = Date.parse(record.scheduledFor);
      if (!Number.isFinite(targetMs)) continue;
      const leadMs = clampReminderLeadMinutes(record.reminderLeadMinutes) * 60_000;
      const diff = targetMs - now;
      // Fire once inside the reminder window (and skip stale broadcasts older than 30 min past start)
      if (diff <= leadMs && diff >= -30 * 60_000) {
        void dispatchStreamPushNotifications(record.id, 'reminder').catch(() => {});
      }
    }
  }, REMINDER_CHECK_INTERVAL_MS);
  if (typeof reminderSchedulerTimer.unref === 'function') {
    reminderSchedulerTimer.unref();
  }
}

export function updateLiveStreamMeta(
  streamId: string,
  patch: {
    title?: string;
    description?: string;
    allowChat?: boolean;
    allowLikes?: boolean;
    allowReactions?: boolean;
    allowGuestRequests?: boolean;
    allowedReactions?: string[];
    showOnHome?: boolean;
    visibility?: LiveStreamVisibility;
    scheduledFor?: string;
    reminderLeadMinutes?: number;
  }
): LiveStreamPublicDto | null {
  const record = streamsMap.get(streamId);
  if (!record) return null;
  if (typeof patch.title === 'string') {
    const cleaned = sanitizePlainText(patch.title, 140);
    if (cleaned) record.title = cleaned;
  }
  if (typeof patch.description === 'string') {
    record.description = sanitizePlainText(patch.description, 2000);
  }
  if (typeof patch.allowChat === 'boolean') record.allowChat = patch.allowChat;
  if (typeof patch.allowLikes === 'boolean') record.allowLikes = patch.allowLikes;
  if (typeof patch.allowReactions === 'boolean') record.allowReactions = patch.allowReactions;
  if (typeof patch.allowGuestRequests === 'boolean') record.allowGuestRequests = patch.allowGuestRequests;
  if (Array.isArray(patch.allowedReactions)) {
    record.allowedReactions = sanitizeAllowedReactions(patch.allowedReactions);
  }
  if (typeof patch.showOnHome === 'boolean') record.showOnHome = patch.showOnHome;
  if (patch.visibility === 'public' || patch.visibility === 'internal') {
    record.visibility = patch.visibility;
  }
  if (record.status === 'scheduled') {
    if (typeof patch.scheduledFor === 'string') {
      const validIso = validateFutureScheduledIso(patch.scheduledFor);
      if (validIso && validIso !== record.scheduledFor) {
        record.scheduledFor = validIso;
        record.startedAt = validIso;
        record.reminderSentAt = null;
      }
    }
    if (patch.reminderLeadMinutes !== undefined) {
      record.reminderLeadMinutes = clampReminderLeadMinutes(patch.reminderLeadMinutes);
    }
  }
  scheduleSave();
  return toPublicLiveDto(record);
}

export function endLiveStream(streamId: string): LiveStreamPublicDto | null {
  const record = streamsMap.get(streamId);
  if (!record) return null;
  if (record.status !== 'ended') {
    record.status = 'ended';
    record.endedAt = new Date().toISOString();
    record.durationSeconds = Math.max(
      0,
      Math.round((new Date(record.endedAt).getTime() - new Date(record.startedAt).getTime()) / 1000)
    );
    closeActivePollsOnRecord(record);
    scheduleSave();
  }
  return toPublicLiveDto(record);
}

export function markLiveStreamPublished(
  streamId: string,
  itemId: string,
  itemType: 'video' | 'podcast'
): LiveStreamPublicDto | null {
  const record = streamsMap.get(streamId);
  if (!record) return null;
  record.publishedItemId = itemId;
  record.publishedItemType = itemType;
  record.publishedAt = new Date().toISOString();
  scheduleSave();
  return toPublicLiveDto(record);
}

export function deleteLiveStreamRecord(streamId: string): boolean {
  const record = streamsMap.get(streamId);
  if (!record) return false;
  finalizeRecording(streamId);
  if (record.recordingFileName) {
    const recPath = getSafeRecordingPath(record.recordingFileName);
    if (recPath && fs.existsSync(recPath)) {
      try {
        fs.unlinkSync(recPath);
      } catch {}
    }
  }
  roomsMap.delete(streamId);
  streamsMap.delete(streamId);
  scheduleSave();
  return true;
}

export function recordStreamPreviewFrame(streamId: string, rawDataUrl: unknown): string | null {
  const record = streamsMap.get(streamId);
  if (!record || record.status !== 'live') return null;
  const valid = validatePreviewFrameDataUrl(rawDataUrl);
  if (!valid) return null;
  record.previewImageDataUrl = valid;
  scheduleSave();
  return valid;
}

export function incrementStreamLike(streamId: string): number | null {
  const record = streamsMap.get(streamId);
  if (!record) return null;
  record.likesCount = (record.likesCount || 0) + 1;
  scheduleSave();
  return record.likesCount;
}

export function appendStreamChatMessage(
  streamId: string,
  payload: {
    senderName: string;
    senderUserId?: string | null;
    ipAddress?: string | null;
    isHost: boolean;
    text: string;
  }
): LiveChatMessage | null {
  const record = streamsMap.get(streamId);
  if (!record || record.status !== 'live' || !record.allowChat) return null;
  const cleanText = sanitizePlainText(payload.text, 500);
  if (!cleanText) return null;
  const cleanName = sanitizePlainText(payload.senderName, 60) || (payload.isHost ? record.hostFullName : 'مهمان');
  const cleanIp = sanitizePlainText(payload.ipAddress || '', 64) || null;

  const msg: LiveChatMessage = {
    id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    streamId,
    senderName: cleanName,
    senderUserId: payload.senderUserId || null,
    ipAddress: cleanIp,
    isHost: payload.isHost,
    text: cleanText,
    createdAt: new Date().toISOString(),
  };

  record.chatMessages.push(msg);
  if (record.chatMessages.length > MAX_CHAT_HISTORY) {
    record.chatMessages.splice(0, record.chatMessages.length - MAX_CHAT_HISTORY);
  }
  scheduleSave();
  return msg;
}

export function deleteStreamChatMessage(streamId: string, messageId: string): boolean {
  const record = streamsMap.get(streamId);
  if (!record || !Array.isArray(record.chatMessages)) return false;
  const idx = record.chatMessages.findIndex((m) => m.id === messageId);
  if (idx < 0) return false;
  record.chatMessages.splice(idx, 1);
  scheduleSave();
  return true;
}

const MAX_POLLS_PER_STREAM = 25;
const MIN_POLL_OPTIONS = 2;
const MAX_POLL_OPTIONS = 6;
const MAX_POLL_QUESTION_LEN = 200;
const MAX_POLL_OPTION_LEN = 80;

function isSafeRecordKey(key: string): boolean {
  return Boolean(key) && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function sanitizePersistedPolls(
  streamId: string,
  rawPolls: unknown,
  closeActive: boolean
): LivePollRecord[] {
  if (!Array.isArray(rawPolls)) return [];
  const nowIso = new Date().toISOString();
  const out: LivePollRecord[] = [];
  for (const raw of rawPolls.slice(0, MAX_POLLS_PER_STREAM)) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as any;
    const id = typeof p.id === 'string' && p.id.trim() ? p.id.trim().slice(0, 80) : '';
    const question = sanitizePlainText(p.question, MAX_POLL_QUESTION_LEN);
    if (!id || !question || !Array.isArray(p.options)) continue;
    const options: LivePollOption[] = [];
    for (const rawOpt of p.options.slice(0, MAX_POLL_OPTIONS)) {
      if (!rawOpt || typeof rawOpt !== 'object') continue;
      const optId = typeof rawOpt.id === 'string' && rawOpt.id.trim() ? rawOpt.id.trim().slice(0, 40) : '';
      const optText = sanitizePlainText(rawOpt.text, MAX_POLL_OPTION_LEN);
      if (!optId || !optText) continue;
      const votes = Math.max(0, Math.floor(Number(rawOpt.votes) || 0));
      options.push({ id: optId, text: optText, votes });
    }
    if (options.length < MIN_POLL_OPTIONS) continue;
    const votesByActor: Record<string, string> = {};
    const validOptIds = new Set(options.map((o) => o.id));
    if (p.votesByActor && typeof p.votesByActor === 'object' && !Array.isArray(p.votesByActor)) {
      for (const [k, v] of Object.entries(p.votesByActor)) {
        if (!isSafeRecordKey(k) || typeof v !== 'string' || !validOptIds.has(v)) continue;
        votesByActor[k] = v;
      }
    }
    const status: 'active' | 'closed' = !closeActive && p.status === 'active' ? 'active' : 'closed';
    const closedAt =
      status === 'closed'
        ? typeof p.closedAt === 'string' && p.closedAt
          ? p.closedAt
          : nowIso
        : null;
    const totalVotes = options.reduce((sum, o) => sum + o.votes, 0);
    out.push({
      id,
      streamId,
      question,
      options,
      status,
      showResultsLive: p.showResultsLive !== false,
      totalVotes,
      createdAt: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : nowIso,
      closedAt,
      votesByActor,
    });
  }
  return out;
}

function closeActivePollsOnRecord(record: LiveStreamRecord): LivePollRecord[] {
  if (!Array.isArray(record.polls) || record.polls.length === 0) return [];
  const nowIso = new Date().toISOString();
  const closed: LivePollRecord[] = [];
  for (const poll of record.polls) {
    if (poll.status === 'active') {
      poll.status = 'closed';
      poll.closedAt = nowIso;
      closed.push(poll);
    }
  }
  return closed;
}

export function computePollVoterKey(opts: {
  userId?: string | null;
  ipAddress?: string | null;
  guestVoterId?: string | null;
}): string {
  if (opts.userId && typeof opts.userId === 'string' && opts.userId.trim()) {
    return `u:${opts.userId.trim().slice(0, 80)}`;
  }
  const safeIp = String(opts.ipAddress || 'unknown').trim().slice(0, 64);
  const safeGuest =
    opts.guestVoterId && /^[A-Za-z0-9_-]{6,64}$/.test(opts.guestVoterId)
      ? opts.guestVoterId
      : 'anon';
  const digest = crypto.createHash('sha256').update(`${safeIp}|${safeGuest}`).digest('hex').slice(0, 20);
  return `g:${digest}`;
}

export function toPublicPoll(
  poll: LivePollRecord,
  voterKey?: string | null,
  opts?: { isHost?: boolean }
): LivePollPublicDto {
  const showResultsLive = poll.showResultsLive !== false;
  const shouldRevealResults = opts?.isHost === true || poll.status === 'closed' || showResultsLive;
  const totalVotes = poll.options.reduce((sum, o) => sum + o.votes, 0);
  const myOptionId =
    voterKey && isSafeRecordKey(voterKey) && Object.prototype.hasOwnProperty.call(poll.votesByActor, voterKey)
      ? poll.votesByActor[voterKey] || null
      : null;
  return {
    id: poll.id,
    streamId: poll.streamId,
    question: poll.question,
    options: poll.options.map((o) => ({
      id: o.id,
      text: o.text,
      votes: shouldRevealResults ? o.votes : 0,
      percentage: shouldRevealResults && totalVotes > 0 ? Math.round((o.votes / totalVotes) * 100) : 0,
    })),
    status: poll.status,
    showResultsLive,
    resultsHidden: !shouldRevealResults,
    totalVotes,
    createdAt: poll.createdAt,
    closedAt: poll.closedAt,
    myOptionId,
  };
}

export function serializeStreamPolls(
  record: LiveStreamRecord,
  voterKey?: string | null,
  opts?: { isHost?: boolean }
): LivePollPublicDto[] {
  if (!Array.isArray(record.polls)) return [];
  return record.polls.map((p) => toPublicPoll(p, voterKey, opts));
}

export function createStreamPoll(
  streamId: string,
  rawQuestion: unknown,
  rawOptions: unknown,
  rawShowResultsLive?: unknown
):
  | {
      ok: true;
      hostPoll: LivePollPublicDto;
      publicPoll: LivePollPublicDto;
      closedPolls: LivePollPublicDto[];
    }
  | { ok: false; errorFa: string; errorEn: string } {
  const record = streamsMap.get(streamId);
  if (!record || record.status !== 'live') {
    return {
      ok: false,
      errorFa: 'پخش زنده فعال نیست.',
      errorEn: 'Broadcast is not currently live.',
    };
  }
  if (record.streamKind !== 'podcast') {
    return {
      ok: false,
      errorFa: 'نظرسنجی لحظه‌ای فقط برای پخش زنده پادکست فعال است.',
      errorEn: 'Live polls are only available for podcast broadcasts.',
    };
  }

  const question = sanitizePlainText(rawQuestion, MAX_POLL_QUESTION_LEN);
  if (question.length < 2) {
    return {
      ok: false,
      errorFa: 'سؤال نظرسنجی باید حداقل ۲ کاراکتر باشد.',
      errorEn: 'Poll question must be at least 2 characters.',
    };
  }

  if (!Array.isArray(rawOptions)) {
    return {
      ok: false,
      errorFa: 'گزینه‌های نظرسنجی معتبر نیستند.',
      errorEn: 'Poll options are invalid.',
    };
  }

  const seenTexts = new Set<string>();
  const options: LivePollOption[] = [];
  for (const item of rawOptions) {
    const text = sanitizePlainText(item, MAX_POLL_OPTION_LEN);
    if (!text) continue;
    const norm = text.toLowerCase();
    if (seenTexts.has(norm)) continue;
    seenTexts.add(norm);
    options.push({
      id: `opt-${options.length + 1}-${crypto.randomBytes(2).toString('hex')}`,
      text,
      votes: 0,
    });
    if (options.length >= MAX_POLL_OPTIONS) break;
  }

  if (options.length < MIN_POLL_OPTIONS) {
    return {
      ok: false,
      errorFa: 'حداقل ۲ گزینه غیرتکراری وارد کنید.',
      errorEn: 'Please provide at least 2 unique options.',
    };
  }

  if (!Array.isArray(record.polls)) record.polls = [];
  const closedRaw = closeActivePollsOnRecord(record);

  const showResultsLive = rawShowResultsLive !== false;

  const poll: LivePollRecord = {
    id: `poll-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    streamId,
    question,
    options,
    status: 'active',
    showResultsLive,
    totalVotes: 0,
    createdAt: new Date().toISOString(),
    closedAt: null,
    votesByActor: {},
  };

  // Newest-first so polls[0] is always the latest/active poll
  record.polls.unshift(poll);
  if (record.polls.length > MAX_POLLS_PER_STREAM) {
    record.polls.splice(MAX_POLLS_PER_STREAM);
  }
  scheduleSave();

  return {
    ok: true,
    hostPoll: toPublicPoll(poll, null, { isHost: true }),
    publicPoll: toPublicPoll(poll, null, { isHost: false }),
    closedPolls: closedRaw.map((p) => toPublicPoll(p, null, { isHost: true })),
  };
}

export function voteStreamPoll(
  streamId: string,
  pollId: string,
  optionId: string,
  voterKey: string
):
  | {
      ok: true;
      hostPoll: LivePollPublicDto;
      publicPoll: LivePollPublicDto;
      alreadyVoted: boolean;
      myOptionId: string;
    }
  | { ok: false; errorFa: string; errorEn: string } {
  const record = streamsMap.get(streamId);
  if (!record || record.status !== 'live') {
    return {
      ok: false,
      errorFa: 'این پخش زنده پایان یافته است.',
      errorEn: 'This broadcast has ended.',
    };
  }
  if (!Array.isArray(record.polls)) {
    return {
      ok: false,
      errorFa: 'نظرسنجی یافت نشد.',
      errorEn: 'Poll not found.',
    };
  }
  const poll = record.polls.find((p) => p.id === pollId);
  if (!poll) {
    return {
      ok: false,
      errorFa: 'نظرسنجی یافت نشد.',
      errorEn: 'Poll not found.',
    };
  }
  if (poll.status !== 'active') {
    return {
      ok: false,
      errorFa: 'این نظرسنجی بسته شده است.',
      errorEn: 'This poll has been closed.',
    };
  }
  if (!isSafeRecordKey(voterKey)) {
    return {
      ok: false,
      errorFa: 'شناسه رأی‌دهنده نامعتبر است.',
      errorEn: 'Invalid voter identifier.',
    };
  }
  if (Object.prototype.hasOwnProperty.call(poll.votesByActor, voterKey)) {
    const existingOptId = poll.votesByActor[voterKey];
    return {
      ok: true,
      hostPoll: toPublicPoll(poll, null, { isHost: true }),
      publicPoll: toPublicPoll(poll, voterKey, { isHost: false }),
      alreadyVoted: true,
      myOptionId: existingOptId,
    };
  }
  const option = poll.options.find((o) => o.id === optionId);
  if (!option) {
    return {
      ok: false,
      errorFa: 'گزینه انتخاب‌شده معتبر نیست.',
      errorEn: 'Selected option is invalid.',
    };
  }

  option.votes += 1;
  poll.totalVotes = poll.options.reduce((sum, o) => sum + o.votes, 0);
  poll.votesByActor[voterKey] = option.id;
  scheduleSave();

  return {
    ok: true,
    hostPoll: toPublicPoll(poll, null, { isHost: true }),
    publicPoll: toPublicPoll(poll, null, { isHost: false }),
    alreadyVoted: false,
    myOptionId: option.id,
  };
}

export function closeStreamPoll(
  streamId: string,
  pollId: string
): LivePollPublicDto | null {
  const record = streamsMap.get(streamId);
  if (!record || !Array.isArray(record.polls)) return null;
  const poll = record.polls.find((p) => p.id === pollId);
  if (!poll) return null;
  if (poll.status !== 'closed') {
    poll.status = 'closed';
    poll.closedAt = new Date().toISOString();
    scheduleSave();
  }
  return toPublicPoll(poll, null);
}

export function closeActiveStreamPolls(streamId: string): LivePollPublicDto[] {
  const record = streamsMap.get(streamId);
  if (!record) return [];
  const closed = closeActivePollsOnRecord(record);
  if (closed.length > 0) {
    scheduleSave();
  }
  return closed.map((p) => toPublicPoll(p, null));
}

export function deleteStreamPoll(streamId: string, pollId: string): boolean {
  const record = streamsMap.get(streamId);
  if (!record || !Array.isArray(record.polls)) return false;
  const idx = record.polls.findIndex((p) => p.id === pollId);
  if (idx < 0) return false;
  record.polls.splice(idx, 1);
  scheduleSave();
  return true;
}

export function isPrivateLanHost(rawHost?: string): boolean {
  const host = String(rawHost || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .split(':')[0];
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) {
    return true;
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

export function getIceServersConfig(reqHost?: string): {
  iceServers: RTCIceServer[];
  hasTurn: boolean;
  useRelayOnly: boolean;
} {
  const turnUrl = (process.env.LIVE_TURN_URL || '').trim();
  const turnUser = (process.env.LIVE_TURN_USERNAME || '').trim();
  const turnPass = (process.env.LIVE_TURN_CREDENTIAL || '').trim();
  const customStun = (process.env.LIVE_STUN_URLS || '').trim();
  const hasTurn = Boolean(turnUrl);
  const isLan = isPrivateLanHost(reqHost);

  const servers: RTCIceServer[] = [];

  if (customStun) {
    for (const u of customStun.split(',').map((s) => s.trim()).filter(Boolean)) {
      servers.push({ urls: u });
    }
  } else if (hasTurn || !isLan) {
    servers.push(
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    );
  }

  if (turnUrl) {
    const entry: RTCIceServer = { urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean) };
    if (turnUser) entry.username = turnUser;
    if (turnPass) entry.credential = turnPass;
    servers.push(entry);
  }

  // On private/offline LANs without a TURN server, WebRTC P2P ICE fails across subnets
  // and logs console errors. Use our instant server WebSocket relay directly instead.
  const useRelayOnly = isLan && !hasTurn && !customStun;

  return { iceServers: servers, hasTurn, useRelayOnly };
}
