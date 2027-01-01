import http from 'http';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from './auth';
import { findUserById, findUserByUsername } from './db';
import {
  ActiveRoomRuntime,
  appendRecordingChunk,
  appendStreamChatMessage,
  closeActiveStreamPolls,
  closeStreamPoll,
  computePollVoterKey,
  createStreamPoll,
  DEFAULT_LIVE_REACTIONS,
  deleteStreamPoll,
  endLiveStream,
  finalizeRecording,
  getOrCreateRoom,
  getRoom,
  getStreamRecord,
  incrementStreamLike,
  ingestRecordingChunkForLive,
  listStreams,
  openRecordingStream,
  recordStreamPreviewFrame,
  sanitizePlainText,
  serializeStreamPolls,
  toPublicChatMessage,
  toPublicLiveDto,
  verifyBroadcasterKey,
  ViewerSession,
  voteStreamPoll,
} from './liveService';

// Binary WS relay packet magic bytes (eliminates base64 + JSON overhead for ~33% faster live video)
export const WS_BIN_FRAME_JPEG = 0x01;
export const WS_BIN_MSE_CHUNK = 0x02;
export const WS_BIN_MSE_INIT = 0x03;
export const WS_BIN_RECORD_CHUNK = 0x04;

interface ExtendedWs extends WebSocket {
  isAlive?: boolean;
  clientIp?: string;
  subscribedLobby?: boolean;
  lobbyIncludeInternal?: boolean;
  role?: 'broadcaster' | 'viewer' | null;
  streamId?: string | null;
  viewerId?: string | null;
  voterKey?: string | null;
  userId?: string | null;
  displayName?: string;
  isAuthenticated?: boolean;
  isSuperAdmin?: boolean;
  pendingRelaySubscribe?: boolean;
}

interface SyncState {
  synced: boolean;
  needsReset: boolean;
}

let wss: WebSocketServer | null = null;
const lobbyClients = new Set<ExtendedWs>();
const syncStates = new WeakMap<ViewerSession, SyncState>();

function getSyncState(viewer: ViewerSession): SyncState {
  let st = syncStates.get(viewer);
  if (!st) {
    st = { synced: false, needsReset: false };
    syncStates.set(viewer, st);
  }
  return st;
}

function resetRoomLiveBuffers(room: ActiveRoomRuntime): void {
  room.webmInitSegment = null;
  room.webmPendingBytes = Buffer.alloc(0);
  room.liveClusterRing = [];
  room.liveGop = [];
  room.liveGopBytes = 0;
  room.liveTail = Buffer.alloc(0);
}

function syncViewer(room: ActiveRoomRuntime, viewer: ViewerSession, streamId: string): boolean {
  if (!viewer.relaySubscribed || viewer.ws.readyState !== WebSocket.OPEN) return false;
  if (!room.relayMime || !room.webmInitSegment || room.liveGop.length === 0) return false;
  // Never start a partial init+GOP transfer on an already congested socket
  if (viewer.ws.bufferedAmount > 3_500_000) return false;
  const st = getSyncState(viewer);
  if (st.needsReset) {
    safeSend(viewer.ws, { type: 'live:resync', streamId });
    st.needsReset = false;
  }
  safeSend(viewer.ws, { type: 'live:media_mime', streamId, mime: room.relayMime });
  const initOk = safeSendBinary(viewer.ws, room.webmInitSegment, 4_500_000);
  if (!initOk) {
    st.synced = false;
    st.needsReset = true;
    return false;
  }
  const gopPacket = Buffer.concat([Buffer.from([WS_BIN_MSE_CHUNK]), ...room.liveGop]);
  const gopOk = safeSendBinary(viewer.ws, gopPacket, 9_000_000);
  if (!gopOk) {
    st.synced = false;
    st.needsReset = true;
    return false;
  }
  st.synced = true;
  return true;
}

function extractWsClientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const raw = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim() || req.socket.remoteAddress || '127.0.0.1';
  return raw.replace(/^::ffff:/, '').slice(0, 64) || '127.0.0.1';
}

function safeSend(ws: WebSocket | null | undefined, payload: Record<string, unknown>): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {}
}

function safeSendBinary(ws: WebSocket | null | undefined, buf: Buffer, maxBuffered = 300_000): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  if (ws.bufferedAmount > maxBuffered) return false; // drop stale frame instead of building viewer latency
  try {
    ws.send(buf, { binary: true });
    return true;
  } catch {
    return false;
  }
}

async function resolveWsAuth(token?: string): Promise<{
  authenticated: boolean;
  userId: string | null;
  username: string | null;
  fullName: string | null;
  isSuperAdmin: boolean;
}> {
  if (!token || typeof token !== 'string') {
    return { authenticated: false, userId: null, username: null, fullName: null, isSuperAdmin: false };
  }
  try {
    const decoded = verifyToken(token.trim());
    if (!decoded) {
      return { authenticated: false, userId: null, username: null, fullName: null, isSuperAdmin: false };
    }
    const userRecord = (await findUserById(decoded.userId)) || (await findUserByUsername(decoded.username));
    if (userRecord && userRecord.status === 'disabled') {
      return { authenticated: false, userId: null, username: null, fullName: null, isSuperAdmin: false };
    }
    const cleanUsername = String(userRecord?.username || decoded.username || '').trim().toLowerCase();
    const cleanRole = String(userRecord?.role || decoded.role || '').trim().toLowerCase();
    const isSuperAdmin =
      cleanUsername === 'admin' ||
      cleanUsername === String(process.env.ADMIN_USERNAME || 'admin').toLowerCase() ||
      cleanRole.includes('super admin') ||
      cleanRole.includes('administrator') ||
      userRecord?.is_builtin === true ||
      userRecord?.isSuperAdmin === true;
    return {
      authenticated: true,
      userId: String(userRecord?.id || decoded.userId || decoded.username),
      username: String(userRecord?.username || decoded.username),
      fullName: String(userRecord?.fullName || userRecord?.full_name || decoded.username),
      isSuperAdmin,
    };
  } catch {
    return { authenticated: false, userId: null, username: null, fullName: null, isSuperAdmin: false };
  }
}

export function broadcastLobbyEvent(
  event: string,
  streamDto: ReturnType<typeof toPublicLiveDto>,
  options?: { omitPreview?: boolean }
): void {
  const isInternal = streamDto.visibility === 'internal';
  const hiddenFromHome = streamDto.showOnHome === false;
  const payloadDto = options?.omitPreview
    ? { ...streamDto, previewImageDataUrl: undefined }
    : streamDto;
  for (const client of lobbyClients) {
    if (client.readyState !== WebSocket.OPEN) {
      lobbyClients.delete(client);
      continue;
    }
    if (hiddenFromHome) {
      // Remove instantly from homepage lobby whenever hidden
      safeSend(client, { type: 'live:deleted', streamId: streamDto.id });
      continue;
    }
    if (isInternal && !client.lobbyIncludeInternal) {
      // Remove immediately from unauthenticated homepage lobby when switched to internal
      safeSend(client, { type: 'live:deleted', streamId: streamDto.id });
      continue;
    }
    safeSend(client, { type: event, stream: payloadDto });
  }
}

export function broadcastLobbyDeleted(streamId: string): void {
  for (const client of lobbyClients) {
    if (client.readyState !== WebSocket.OPEN) {
      lobbyClients.delete(client);
      continue;
    }
    safeSend(client, { type: 'live:deleted', streamId });
  }
}

export function broadcastRoomEvent(
  streamId: string,
  payload: Record<string, unknown>,
  exclude?: WebSocket
): void {
  const room = getRoom(streamId);
  if (!room) return;
  if (room.broadcasterWs && room.broadcasterWs !== exclude) {
    safeSend(room.broadcasterWs, payload);
  }
  for (const viewer of room.viewers.values()) {
    if (viewer.ws !== exclude) {
      safeSend(viewer.ws, payload);
    }
  }
}

function broadcastRoomStats(streamId: string): void {
  const record = getStreamRecord(streamId);
  if (!record) return;
  const dto = toPublicLiveDto(record);
  const statsPayload = {
    type: 'live:stats',
    streamId,
    viewerCount: dto.viewerCount,
    peakViewers: dto.peakViewers,
    totalViews: dto.totalViews,
    likesCount: dto.likesCount,
    broadcasterOnline: dto.broadcasterOnline,
  };
  broadcastRoomEvent(streamId, statsPayload);
  // Homepage lobby cards only need lightweight counters — avoid re-sending base64 cover images on every stat change
  broadcastLobbyEvent('live:updated', dto, { omitPreview: true });
}

const MAX_ON_AIR_GUESTS = 4;

function serializeCoHosts(room: ActiveRoomRuntime) {
  return Array.from(room.cohosts.values()).map((c) => ({
    viewerId: c.viewerId,
    displayName: c.displayName,
    isAuthenticated: c.isAuthenticated,
    status: c.status,
    mutedByHost: c.mutedByHost,
    selfMuted: c.selfMuted,
    requestedAt: c.requestedAt,
    updatedAt: c.updatedAt,
  }));
}

function serializeRoomListeners(room: ActiveRoomRuntime) {
  return Array.from(room.viewers.values()).map((v) => ({
    viewerId: v.viewerId,
    displayName: v.displayName,
    isAuthenticated: v.isAuthenticated,
    joinedAt: v.joinedAt,
  }));
}

function countOnAirGuests(room: ActiveRoomRuntime): number {
  let count = 0;
  for (const c of room.cohosts.values()) {
    if (c.status === 'on_air') count++;
  }
  return count;
}

function broadcastCoHostsState(streamId: string, room: ActiveRoomRuntime): void {
  const cohosts = serializeCoHosts(room);
  broadcastRoomEvent(streamId, {
    type: 'cohosts:state',
    streamId,
    cohosts,
  });
  if (room.broadcasterWs && room.broadcasterWs.readyState === WebSocket.OPEN) {
    safeSend(room.broadcasterWs, {
      type: 'listeners:state',
      streamId,
      listeners: serializeRoomListeners(room),
    });
  }
}

export function clearPendingGuestRequests(streamId: string): void {
  const room = getRoom(streamId);
  if (!room) return;
  let removed = false;
  for (const [viewerId, entry] of Array.from(room.cohosts.entries())) {
    if (entry.status === 'requested') {
      room.cohosts.delete(viewerId);
      removed = true;
      const viewer = room.viewers.get(viewerId);
      if (viewer && viewer.ws.readyState === WebSocket.OPEN) {
        safeSend(viewer.ws, {
          type: 'guest:error',
          message: 'درخواست میکروفون توسط میزبان غیرفعال شده است.',
        });
      }
    }
  }
  if (removed) {
    broadcastCoHostsState(streamId, room);
  }
}

function subscribeViewerToRelay(
  ws: ExtendedWs,
  room: ActiveRoomRuntime,
  viewer: ViewerSession,
  streamId: string
): void {
  viewer.relaySubscribed = true;
  viewer.mseActive = false;
  viewer.needsFallback = false;
  const st = getSyncState(viewer);
  st.synced = false;
  st.needsReset = false;
  // Primary path: sync viewer cleanly from init segment + latest GOP (keyframe cluster)
  if (syncViewer(room, viewer, streamId)) {
    notifyRelayDemand(room);
    return;
  }
  if (room.relayMime && room.relayInitBuffer) {
    safeSend(ws, { type: 'live:media_mime', streamId, mime: room.relayMime });
    safeSendBinary(ws, room.relayInitBuffer, 900_000);
    for (const chunk of room.relayRecentBuffers) {
      safeSendBinary(ws, chunk, 900_000);
    }
  } else if (room.relayMime && room.relayInitChunk) {
    safeSend(ws, {
      type: 'live:media_init',
      streamId,
      mime: room.relayMime,
      data: room.relayInitChunk,
    });
    for (const chunk of room.relayRecentChunks) {
      safeSend(ws, {
        type: 'live:media_chunk',
        streamId,
        mime: room.relayMime,
        data: chunk,
      });
    }
  } else if (room.latestLiveFrameBuffer) {
    safeSendBinary(ws, room.latestLiveFrameBuffer, 400_000);
  } else {
    const frame = room.latestLiveFrame || getStreamRecord(streamId)?.previewImageDataUrl;
    if (frame) {
      safeSend(ws, { type: 'live:frame', streamId, dataUrl: frame, ts: Date.now(), isPreview: true });
    }
  }
  notifyRelayDemand(room);
}

export function notifyStreamEnded(streamId: string): void {
  finalizeRecording(streamId);
  const closedPolls = closeActiveStreamPolls(streamId);
  const dto = endLiveStream(streamId);
  if (!dto) return;
  for (const cp of closedPolls) {
    broadcastRoomEvent(streamId, {
      type: 'poll:updated',
      streamId,
      poll: cp,
    });
  }
  broadcastRoomEvent(streamId, { type: 'live:ended', streamId, stream: dto });
  broadcastLobbyEvent('live:ended', dto);
  const room = getRoom(streamId);
  if (room) {
    room.broadcasterWs = null;
    room.relayInitBuffer = null;
    room.relayRecentBuffers = [];
    room.latestLiveFrameBuffer = null;
    resetRoomLiveBuffers(room);
    room.viewers.clear();
    room.cohosts.clear();
  }
}

function countRelaySubscribers(room: ActiveRoomRuntime): number {
  let count = 0;
  for (const v of room.viewers.values()) {
    if (v.relaySubscribed && v.ws.readyState === WebSocket.OPEN) count++;
  }
  return count;
}

function countFallbackSubscribers(room: ActiveRoomRuntime): number {
  let count = 0;
  for (const v of room.viewers.values()) {
    if (v.relaySubscribed && v.needsFallback && v.ws.readyState === WebSocket.OPEN) count++;
  }
  return count;
}

function notifyRelayDemand(room: ActiveRoomRuntime): void {
  if (!room.broadcasterWs || room.broadcasterWs.readyState !== WebSocket.OPEN) return;
  const subCount = countRelaySubscribers(room);
  const fallbackCount = countFallbackSubscribers(room);
  safeSend(room.broadcasterWs, {
    type: 'relay:demand',
    streamId: room.streamId,
    active: subCount > 0,
    subscribers: subCount,
    needsFallback: fallbackCount > 0,
    fallbackSubscribers: fallbackCount,
  });
}

function detachSocketFromRoom(ws: ExtendedWs): void {
  const streamId = ws.streamId;
  if (!streamId) return;
  const room: ActiveRoomRuntime | undefined = getRoom(streamId);
  if (room) {
    if (ws.role === 'broadcaster' && room.broadcasterWs === ws) {
      room.broadcasterWs = null;
      room.relayInitChunk = null;
      room.relayRecentChunks = [];
      room.relayInitBuffer = null;
      room.relayRecentBuffers = [];
      resetRoomLiveBuffers(room);
      finalizeRecording(streamId);
      broadcastRoomEvent(streamId, { type: 'broadcaster:offline', streamId }, ws);
      broadcastRoomStats(streamId);
    } else if (ws.role === 'viewer' && ws.viewerId) {
      const existed = room.viewers.delete(ws.viewerId);
      const hadCoHost = room.cohosts.delete(ws.viewerId);
      if (existed) {
        if (room.broadcasterWs) {
          safeSend(room.broadcasterWs, {
            type: 'viewer:left',
            streamId,
            viewerId: ws.viewerId,
          });
          notifyRelayDemand(room);
        }
        broadcastRoomStats(streamId);
      }
      if (existed || hadCoHost) {
        broadcastCoHostsState(streamId, room);
      }
    }
  }
  ws.role = null;
  ws.streamId = null;
  ws.viewerId = null;
}

export function attachLiveWebSocketServer(server: http.Server): WebSocketServer {
  if (wss) return wss;
  wss = new WebSocketServer({
    noServer: true,
    maxPayload: 6 * 1024 * 1024,
    perMessageDeflate: false, // disable zlib CPU overhead on already-compressed JPEG/WebM live frames
  });

  server.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/ws/live') return;
      wss!.handleUpgrade(request, socket, head, (ws) => {
        wss!.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  const heartbeat = setInterval(() => {
    if (!wss) return;
    for (const raw of wss.clients) {
      const client = raw as ExtendedWs;
      if (client.isAlive === false) {
        detachSocketFromRoom(client);
        lobbyClients.delete(client);
        try {
          client.terminate();
        } catch {}
        continue;
      }
      client.isAlive = false;
      try {
        client.ping();
      } catch {}
    }
  }, 25000);

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (rawWs, req) => {
    const ws = rawWs as ExtendedWs;
    ws.isAlive = true;
    ws.clientIp = extractWsClientIp(req);

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (rawData, isBinary) => {
      // ---- Fast Binary Media Relay Path (zero JSON/base64/regex overhead) ----
      if (isBinary) {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const buf = Buffer.isBuffer(rawData)
          ? rawData
          : Array.isArray(rawData)
          ? Buffer.concat(rawData)
          : Buffer.from(rawData as ArrayBuffer);
        if (buf.length < 4 || buf.length > 5_000_000) return;

        const kind = buf[0];
        if (kind === WS_BIN_FRAME_JPEG) {
          // Validate JPEG SOI header (0xFF 0xD8)
          if (buf[1] !== 0xff || buf[2] !== 0xd8 || buf.length > 280_000) return;
          const now = Date.now();
          if (now - room.broadcasterLastStreamFrameAt < 38) return; // cap ~26 fps
          room.broadcasterLastStreamFrameAt = now;
          room.latestLiveFrameBuffer = buf;
          for (const viewer of room.viewers.values()) {
            if (!viewer.relaySubscribed || (viewer.mseActive && !viewer.needsFallback)) continue;
            safeSendBinary(viewer.ws, buf, 650_000);
          }
          return;
        }
        if (kind === WS_BIN_MSE_INIT) {
          room.relayInitBuffer = buf;
          room.relayRecentBuffers = [];
          for (const viewer of room.viewers.values()) {
            if (!viewer.relaySubscribed) continue;
            safeSendBinary(viewer.ws, buf, 900_000);
          }
          return;
        }
        if (kind === WS_BIN_MSE_CHUNK) {
          room.relayRecentBuffers.push(buf);
          if (room.relayRecentBuffers.length > 2) room.relayRecentBuffers.shift();
          for (const viewer of room.viewers.values()) {
            if (!viewer.relaySubscribed) continue;
            safeSendBinary(viewer.ws, buf, 600_000);
          }
          return;
        }
        if (kind === WS_BIN_RECORD_CHUNK) {
          // Single-encoder pipeline: write chunk to disk for replay AND forward live bytes immediately with GOP sync
          const rawChunk = buf.subarray(1);
          appendRecordingChunk(ws.streamId, rawChunk);
          const { livePacket } = ingestRecordingChunkForLive(room, rawChunk, room.relayMime);
          if (!livePacket) return;
          for (const viewer of room.viewers.values()) {
            if (!viewer.relaySubscribed || viewer.ws.readyState !== WebSocket.OPEN) continue;
            if (viewer.needsFallback) continue;
            const st = getSyncState(viewer);
            if (!st.synced) {
              // Wait until a previously overloaded viewer's socket buffer drains before sending a full GOP resync
              if (st.needsReset && viewer.ws.bufferedAmount > 1_500_000) continue;
              syncViewer(room, viewer, ws.streamId);
              continue;
            }
            if (viewer.ws.bufferedAmount > 4_000_000) {
              // Reset slow viewer to the next clean GOP instead of dropping mid-stream WebM bytes
              st.synced = false;
              st.needsReset = true;
              continue;
            }
            const sent = safeSendBinary(viewer.ws, livePacket, 6_000_000);
            if (!sent) {
              st.synced = false;
              st.needsReset = true;
            }
          }
          return;
        }
        return;
      }

      // ---- JSON Control / Signaling / Chat / Reactions ----
      let msg: any;
      try {
        msg = JSON.parse(String(rawData || '{}'));
      } catch {
        return;
      }
      const type = String(msg?.type || '');
      if (!type) return;

      if (type === 'ping') {
        safeSend(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      // ---- Lobby Subscription ----
      if (type === 'lobby:subscribe') {
        const auth = await resolveWsAuth(msg?.token);
        ws.subscribedLobby = true;
        ws.lobbyIncludeInternal = auth.authenticated;
        lobbyClients.add(ws);
        safeSend(ws, {
          type: 'live:list',
          streams: listStreams({
            includeInternal: auth.authenticated,
            includeHiddenFromHome: false,
            status: 'all',
          }),
        });
        return;
      }

      // ---- Broadcaster Join ----
      if (type === 'broadcaster:join') {
        const streamId = String(msg?.streamId || '').trim();
        const record = getStreamRecord(streamId);
        if (!record || record.status !== 'live') {
          safeSend(ws, { type: 'error', message: 'پخش زنده یافت نشد یا پایان یافته است.' });
          return;
        }
        const auth = await resolveWsAuth(msg?.token);
        const keyOk = verifyBroadcasterKey(record, String(msg?.broadcasterKey || ''));
        const ownerOk = auth.authenticated && (auth.userId === record.hostUserId || auth.isSuperAdmin);
        if (!keyOk && !ownerOk) {
          safeSend(ws, { type: 'error', message: 'دسترسی پخش برای این کانال مجاز نیست.' });
          return;
        }

        detachSocketFromRoom(ws);
        const room = getOrCreateRoom(streamId);
        if (room.broadcasterWs && room.broadcasterWs !== ws) {
          safeSend(room.broadcasterWs, { type: 'broadcaster:replaced', streamId });
        }
        room.broadcasterWs = ws;
        ws.role = 'broadcaster';
        ws.streamId = streamId;
        ws.userId = record.hostUserId;
        ws.displayName = record.hostFullName;
        ws.isAuthenticated = true;
        ws.isSuperAdmin = auth.isSuperAdmin;

        const dto = toPublicLiveDto(record);
        safeSend(ws, {
          type: 'broadcaster:joined',
          stream: dto,
          viewerIds: Array.from(room.viewers.keys()),
          listeners: serializeRoomListeners(room),
          cohosts: serializeCoHosts(room),
          polls: serializeStreamPolls(record, null, { isHost: true }),
          // Broadcaster studio is authenticated host: receives comments including IP
          chatMessages: record.chatMessages.slice(-100),
          relayActive: countRelaySubscribers(room) > 0,
          needsFallback: countFallbackSubscribers(room) > 0,
        });

        broadcastRoomEvent(streamId, { type: 'broadcaster:ready', streamId }, ws);
        broadcastRoomStats(streamId);
        return;
      }

      // ---- Broadcaster Preview Thumbnail Frame (persisted card cover) ----
      if (type === 'broadcaster:frame') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const now = Date.now();
        if (now - room.broadcasterLastFrameAt < 3000) return;
        const saved = recordStreamPreviewFrame(ws.streamId, msg?.dataUrl);
        if (!saved) return;
        room.broadcasterLastFrameAt = now;
        room.latestLiveFrame = saved;
        const record = getStreamRecord(ws.streamId);
        if (record) {
          broadcastLobbyEvent('live:updated', toPublicLiveDto(record));
        }
        return;
      }

      // ---- Broadcaster Server-Side Recording Meta ----
      if (type === 'broadcaster:recording_meta') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const mime = sanitizePlainText(msg?.mime, 80);
        const ext = msg?.ext === 'mp4' ? 'mp4' : 'webm';
        if (/^(video|audio)\/(webm|mp4|ogg)/i.test(mime)) {
          room.relayMime = mime;
        }
        resetRoomLiveBuffers(room);
        for (const viewer of room.viewers.values()) {
          const st = getSyncState(viewer);
          st.synced = false;
          st.needsReset = true;
        }
        openRecordingStream(ws.streamId, mime, ext);
        return;
      }

      // ---- Broadcaster MSE Mime Header Notice (paired with binary 0x03/0x02 packets) ----
      if (type === 'broadcaster:media_mime') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const mime = sanitizePlainText(msg?.mime, 80);
        if (!/^(video|audio)\/(webm|mp4|ogg)/i.test(mime)) return;
        room.relayMime = mime;
        for (const viewer of room.viewers.values()) {
          if (viewer.relaySubscribed) {
            safeSend(viewer.ws, { type: 'live:media_mime', streamId: ws.streamId, mime });
          }
        }
        return;
      }

      // ---- Legacy JSON Motion Frame Fallback ----
      if (type === 'broadcaster:stream_frame') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const now = Date.now();
        if (now - room.broadcasterLastStreamFrameAt < 50) return;
        const raw = typeof msg?.dataUrl === 'string' ? msg.dataUrl.trim() : '';
        if (!raw || raw.length > 260_000 || !/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw)) return;
        room.broadcasterLastStreamFrameAt = now;
        room.latestLiveFrame = raw;
        const framePayload = JSON.stringify({
          type: 'live:frame',
          streamId: ws.streamId,
          dataUrl: raw,
          ts: now,
        });
        for (const viewer of room.viewers.values()) {
          if (viewer.relaySubscribed && !viewer.mseActive && viewer.ws.readyState === WebSocket.OPEN && viewer.ws.bufferedAmount < 240_000) {
            try {
              viewer.ws.send(framePayload);
            } catch {}
          }
        }
        return;
      }

      // ---- Legacy JSON MSE Init/Chunk Fallback ----
      if (type === 'broadcaster:media_init') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const mime = sanitizePlainText(msg?.mime, 80);
        const data = typeof msg?.data === 'string' ? msg.data : '';
        if (!data || data.length > 1_400_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return;
        if (!/^video\/(webm|mp4)/i.test(mime)) return;
        room.relayMime = mime;
        room.relayInitChunk = data;
        room.relayRecentChunks = [];
        const initMsg = JSON.stringify({
          type: 'live:media_init',
          streamId: ws.streamId,
          mime,
          data,
        });
        for (const viewer of room.viewers.values()) {
          if (viewer.relaySubscribed && viewer.ws.readyState === WebSocket.OPEN) {
            try {
              viewer.ws.send(initMsg);
            } catch {}
          }
        }
        return;
      }

      if (type === 'broadcaster:media_chunk') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const data = typeof msg?.data === 'string' ? msg.data : '';
        if (!data || data.length > 1_400_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return;
        room.relayRecentChunks.push(data);
        if (room.relayRecentChunks.length > 2) {
          room.relayRecentChunks.shift();
        }
        const chunkMsg = JSON.stringify({
          type: 'live:media_chunk',
          streamId: ws.streamId,
          mime: room.relayMime,
          data,
        });
        for (const viewer of room.viewers.values()) {
          if (viewer.relaySubscribed && viewer.ws.readyState === WebSocket.OPEN && viewer.ws.bufferedAmount < 450_000) {
            try {
              viewer.ws.send(chunkMsg);
            } catch {}
          }
        }
        return;
      }

      // ---- Viewer Join ----
      if (type === 'viewer:join') {
        const streamId = String(msg?.streamId || '').trim();
        const record = getStreamRecord(streamId);
        if (!record) {
          safeSend(ws, { type: 'error', message: 'پخش زنده یافت نشد.' });
          return;
        }
        const auth = await resolveWsAuth(msg?.token);
        if (record.visibility === 'internal' && !auth.authenticated) {
          safeSend(ws, { type: 'error', message: 'برای تماشای این پخش داخلی باید وارد حساب کاربری شوید.' });
          return;
        }

        detachSocketFromRoom(ws);
        const rawViewerId = sanitizePlainText(msg?.viewerId, 64);
        const viewerId =
          rawViewerId && /^[A-Za-z0-9_-]{6,64}$/.test(rawViewerId)
            ? rawViewerId
            : `v-${crypto.randomBytes(8).toString('hex')}`;
        const guestName = sanitizePlainText(msg?.displayName, 50);
        const defaultGuestName = record.streamKind === 'podcast' ? 'شنونده بی‌نام' : 'بیننده';
        const displayName = auth.authenticated
          ? auth.fullName || auth.username || 'کاربر'
          : guestName || defaultGuestName;

        const room = getOrCreateRoom(streamId);
        const existing = room.viewers.get(viewerId);
        if (existing && existing.ws !== ws) {
          try {
            existing.ws.close();
          } catch {}
          room.viewers.delete(viewerId);
        }

        ws.role = 'viewer';
        ws.streamId = streamId;
        ws.viewerId = viewerId;
        const rawPollVoterId = sanitizePlainText(msg?.voterId, 64);
        const voterKey = computePollVoterKey({
          userId: auth.authenticated ? auth.userId : null,
          ipAddress: ws.clientIp || '127.0.0.1',
          guestVoterId: rawPollVoterId || viewerId,
        });
        ws.voterKey = voterKey;
        ws.userId = auth.userId;
        ws.displayName = displayName;
        ws.isAuthenticated = auth.authenticated;
        ws.isSuperAdmin = auth.isSuperAdmin;

        room.viewers.set(viewerId, {
          viewerId,
          ws,
          displayName,
          userId: auth.userId,
          ipAddress: ws.clientIp || '127.0.0.1',
          isAuthenticated: auth.authenticated,
          joinedAt: Date.now(),
          lastChatAt: 0,
          lastLikeAt: 0,
          lastReactionAt: 0,
          mseActive: false,
          needsFallback: false,
        });

        if (!room.seenViewerIds.has(viewerId)) {
          room.seenViewerIds.add(viewerId);
          record.totalViews = (record.totalViews || 0) + 1;
        }
        if (room.viewers.size > record.peakViewers) {
          record.peakViewers = room.viewers.size;
        }

        const dto = toPublicLiveDto(record);
        safeSend(ws, {
          type: 'room:state',
          viewerId,
          viewerIp: ws.clientIp || '127.0.0.1',
          stream: dto,
          cohosts: serializeCoHosts(room),
          polls: serializeStreamPolls(record, voterKey, { isHost: false }),
          // Never expose commenter IP addresses to public viewers
          chatMessages: record.chatMessages.slice(-100).map(toPublicChatMessage),
        });

        if (record.status === 'live' && room.broadcasterWs) {
          safeSend(room.broadcasterWs, {
            type: 'viewer:joined',
            streamId,
            viewerId,
            displayName,
          });
          safeSend(room.broadcasterWs, {
            type: 'listeners:state',
            streamId,
            listeners: serializeRoomListeners(room),
          });
        }
        // Fulfill any relay:subscribe that arrived while viewer:join was awaiting auth
        if (ws.pendingRelaySubscribe) {
          ws.pendingRelaySubscribe = false;
          const joinedViewer = room.viewers.get(viewerId);
          if (joinedViewer && record.status === 'live') {
            subscribeViewerToRelay(ws, room, joinedViewer, streamId);
          }
        }
        broadcastRoomStats(streamId);
        return;
      }

      // ---- Viewer MSE state toggle (avoids sending duplicate JPEG frames when MSE video is smoothly playing) ----
      if (type === 'relay:mse_state') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        const viewer = room?.viewers.get(ws.viewerId);
        if (!room || !viewer) return;
        viewer.mseActive = Boolean(msg?.active);
        if (viewer.mseActive && viewer.needsFallback) {
          viewer.needsFallback = false;
          notifyRelayDemand(room);
        }
        return;
      }

      // ---- Viewer JPEG fallback demand toggle (only active when MSE is unsupported/broken/stalled) ----
      if (type === 'relay:fallback_state') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        const viewer = room?.viewers.get(ws.viewerId);
        if (!room || !viewer) return;
        const next = Boolean(msg?.active);
        if (viewer.needsFallback === next) return;
        viewer.needsFallback = next;
        if (next) {
          viewer.mseActive = false;
          if (room.latestLiveFrameBuffer) {
            safeSendBinary(viewer.ws, room.latestLiveFrameBuffer, 400_000);
          } else if (room.latestLiveFrame) {
            safeSend(viewer.ws, { type: 'live:frame', streamId: ws.streamId, dataUrl: room.latestLiveFrame, ts: Date.now(), isPreview: true });
          }
        }
        notifyRelayDemand(room);
        return;
      }

      // ---- Viewer on-demand clean GOP resync ----
      if (type === 'relay:resync') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) {
          ws.pendingRelaySubscribe = true;
          return;
        }
        const room = getRoom(ws.streamId);
        const viewer = room?.viewers.get(ws.viewerId);
        if (!room || !viewer) return;
        if (!viewer.relaySubscribed) {
          viewer.relaySubscribed = true;
          notifyRelayDemand(room);
        }
        viewer.mseActive = false;
        if (viewer.needsFallback) {
          viewer.needsFallback = false;
          notifyRelayDemand(room);
        }
        const st = getSyncState(viewer);
        st.synced = false;
        st.needsReset = true;
        syncViewer(room, viewer, ws.streamId);
        return;
      }

      // ---- Viewer Leave ----
      if (type === 'viewer:leave') {
        detachSocketFromRoom(ws);
        return;
      }

      // ---- Viewer Relay Subscribe / Unsubscribe ----
      if (type === 'relay:subscribe') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) {
          // Buffer early subscribe until in-flight viewer:join finishes resolving auth
          ws.pendingRelaySubscribe = true;
          return;
        }
        const room = getRoom(ws.streamId);
        const viewer = room?.viewers.get(ws.viewerId);
        if (!room || !viewer) return;
        subscribeViewerToRelay(ws, room, viewer, ws.streamId);
        return;
      }

      if (type === 'relay:unsubscribe') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        const viewer = room?.viewers.get(ws.viewerId);
        if (!room || !viewer) return;
        viewer.relaySubscribed = false;
        viewer.mseActive = false;
        viewer.needsFallback = false;
        const st = getSyncState(viewer);
        st.synced = false;
        st.needsReset = false;
        notifyRelayDemand(room);
        return;
      }

      // ---- WebRTC Signaling ----
      if (type === 'webrtc:request_offer') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        if (room?.broadcasterWs) {
          const rec = getStreamRecord(ws.streamId);
          const fallbackName = rec?.streamKind === 'podcast' ? 'شنونده بی‌نام' : 'بیننده';
          safeSend(room.broadcasterWs, {
            type: 'viewer:joined',
            streamId: ws.streamId,
            viewerId: ws.viewerId,
            displayName: ws.displayName || fallbackName,
          });
        }
        return;
      }

      if (type === 'webrtc:offer') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const targetViewerId = String(msg?.targetViewerId || '');
        const room = getRoom(ws.streamId);
        const viewer = room?.viewers.get(targetViewerId);
        if (viewer && msg?.sdp) {
          safeSend(viewer.ws, {
            type: 'webrtc:offer',
            streamId: ws.streamId,
            sdp: msg.sdp,
          });
        }
        return;
      }

      if (type === 'webrtc:answer') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        if (room?.broadcasterWs && msg?.sdp) {
          safeSend(room.broadcasterWs, {
            type: 'webrtc:answer',
            streamId: ws.streamId,
            viewerId: ws.viewerId,
            sdp: msg.sdp,
          });
        }
        return;
      }

      if (type === 'webrtc:ice') {
        if (!ws.streamId || !msg?.candidate) return;
        const room = getRoom(ws.streamId);
        if (!room) return;
        if (ws.role === 'broadcaster') {
          const targetViewerId = String(msg?.targetViewerId || '');
          const viewer = room.viewers.get(targetViewerId);
          if (viewer) {
            safeSend(viewer.ws, {
              type: 'webrtc:ice',
              streamId: ws.streamId,
              candidate: msg.candidate,
            });
          }
        } else if (ws.role === 'viewer' && ws.viewerId && room.broadcasterWs) {
          safeSend(room.broadcasterWs, {
            type: 'webrtc:ice',
            streamId: ws.streamId,
            viewerId: ws.viewerId,
            candidate: msg.candidate,
          });
        }
        return;
      }

      // ---- Podcast Co-Host / Guest Mic Signaling (Server-Authoritative) ----
      if (type === 'guest:request') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const record = getStreamRecord(ws.streamId);
        const room = getRoom(ws.streamId);
        if (!record || !room || record.status !== 'live' || record.streamKind !== 'podcast') return;
        if (record.allowGuestRequests === false) {
          safeSend(ws, {
            type: 'guest:error',
            message: 'درخواست میکروفون توسط میزبان غیرفعال شده است.',
          });
          return;
        }
        const viewer = room.viewers.get(ws.viewerId);
        if (!viewer) return;
        const now = Date.now();
        const existing = room.cohosts.get(ws.viewerId);
        if (existing) {
          if (existing.status === 'on_air' || existing.status === 'invited') return;
          if (now - existing.lastActionAt < 2500) return;
        }
        room.cohosts.set(ws.viewerId, {
          viewerId: ws.viewerId,
          userId: viewer.userId,
          displayName: viewer.displayName,
          isAuthenticated: viewer.isAuthenticated,
          status: 'requested',
          mutedByHost: false,
          selfMuted: false,
          requestedAt: now,
          updatedAt: now,
          lastActionAt: now,
        });
        broadcastCoHostsState(ws.streamId, room);
        return;
      }

      if (type === 'guest:cancel' || type === 'guest:decline_invite' || type === 'guest:leave') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        if (!room) return;
        const deleted = room.cohosts.delete(ws.viewerId);
        if (deleted) {
          broadcastCoHostsState(ws.streamId, room);
        }
        return;
      }

      if (type === 'guest:accept_invite') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const record = getStreamRecord(ws.streamId);
        const room = getRoom(ws.streamId);
        if (!record || !room || record.status !== 'live' || record.streamKind !== 'podcast') return;
        const entry = room.cohosts.get(ws.viewerId);
        if (!entry || entry.status !== 'invited') return;
        if (countOnAirGuests(room) >= MAX_ON_AIR_GUESTS) {
          safeSend(ws, { type: 'guest:error', message: 'ظرفیت مهمانان هم‌زمان پر است.' });
          return;
        }
        entry.status = 'on_air';
        entry.mutedByHost = false;
        entry.selfMuted = false;
        entry.updatedAt = Date.now();
        safeSend(ws, { type: 'guest:approved', streamId: ws.streamId });
        broadcastCoHostsState(ws.streamId, room);
        return;
      }

      if (type === 'guest:self_mute') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        const entry = room?.cohosts.get(ws.viewerId);
        if (!room || !entry || entry.status !== 'on_air') return;
        entry.selfMuted = Boolean(msg?.muted);
        entry.updatedAt = Date.now();
        broadcastCoHostsState(ws.streamId, room);
        return;
      }

      if (type === 'host:guest_approve') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const record = getStreamRecord(ws.streamId);
        const room = getRoom(ws.streamId);
        if (!record || !room || room.broadcasterWs !== ws || record.streamKind !== 'podcast' || record.status !== 'live') return;
        const targetViewerId = String(msg?.targetViewerId || '').trim();
        const viewer = room.viewers.get(targetViewerId);
        if (!viewer) return;
        const existing = room.cohosts.get(targetViewerId);
        if (existing?.status !== 'on_air' && countOnAirGuests(room) >= MAX_ON_AIR_GUESTS) {
          safeSend(ws, { type: 'error', message: 'حداکثر ۴ مهمان هم‌زمان مجاز است.' });
          return;
        }
        const now = Date.now();
        room.cohosts.set(targetViewerId, {
          viewerId: targetViewerId,
          userId: viewer.userId,
          displayName: viewer.displayName,
          isAuthenticated: viewer.isAuthenticated,
          status: 'on_air',
          mutedByHost: false,
          selfMuted: false,
          requestedAt: existing?.requestedAt || now,
          updatedAt: now,
          lastActionAt: now,
        });
        safeSend(viewer.ws, { type: 'guest:approved', streamId: ws.streamId });
        broadcastCoHostsState(ws.streamId, room);
        return;
      }

      if (type === 'host:guest_decline') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const targetViewerId = String(msg?.targetViewerId || '').trim();
        const viewer = room.viewers.get(targetViewerId);
        if (room.cohosts.delete(targetViewerId)) {
          if (viewer) safeSend(viewer.ws, { type: 'guest:declined', streamId: ws.streamId });
          broadcastCoHostsState(ws.streamId, room);
        }
        return;
      }

      if (type === 'host:guest_invite') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const record = getStreamRecord(ws.streamId);
        const room = getRoom(ws.streamId);
        if (!record || !room || room.broadcasterWs !== ws || record.streamKind !== 'podcast' || record.status !== 'live') return;
        const targetViewerId = String(msg?.targetViewerId || '').trim();
        const viewer = room.viewers.get(targetViewerId);
        if (!viewer) return;
        const existing = room.cohosts.get(targetViewerId);
        if (existing?.status === 'on_air') return;
        if (countOnAirGuests(room) >= MAX_ON_AIR_GUESTS) {
          safeSend(ws, { type: 'error', message: 'حداکثر ۴ مهمان هم‌زمان مجاز است.' });
          return;
        }
        const now = Date.now();
        room.cohosts.set(targetViewerId, {
          viewerId: targetViewerId,
          userId: viewer.userId,
          displayName: viewer.displayName,
          isAuthenticated: viewer.isAuthenticated,
          status: 'invited',
          mutedByHost: false,
          selfMuted: false,
          requestedAt: now,
          updatedAt: now,
          lastActionAt: now,
        });
        safeSend(viewer.ws, { type: 'guest:invited', streamId: ws.streamId, hostName: record.hostFullName });
        broadcastCoHostsState(ws.streamId, room);
        return;
      }

      if (type === 'host:guest_mute') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const targetViewerId = String(msg?.targetViewerId || '').trim();
        const entry = room.cohosts.get(targetViewerId);
        if (!entry || entry.status !== 'on_air') return;
        entry.mutedByHost = Boolean(msg?.muted);
        entry.updatedAt = Date.now();
        const viewer = room.viewers.get(targetViewerId);
        if (viewer) {
          safeSend(viewer.ws, {
            type: 'guest:host_mute',
            streamId: ws.streamId,
            muted: entry.mutedByHost,
          });
        }
        broadcastCoHostsState(ws.streamId, room);
        return;
      }

      if (type === 'host:guest_remove') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const targetViewerId = String(msg?.targetViewerId || '').trim();
        const viewer = room.viewers.get(targetViewerId);
        if (room.cohosts.delete(targetViewerId)) {
          if (viewer) safeSend(viewer.ws, { type: 'guest:removed', streamId: ws.streamId });
          broadcastCoHostsState(ws.streamId, room);
        }
        return;
      }

      // Dedicated Guest -> Host WebRTC Audio Signaling (strictly restricted to on-air guests)
      if (type === 'guest:webrtc:offer') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        const entry = room?.cohosts.get(ws.viewerId);
        if (!room || !room.broadcasterWs || !entry || entry.status !== 'on_air' || !msg?.sdp) return;
        safeSend(room.broadcasterWs, {
          type: 'guest:webrtc:offer',
          streamId: ws.streamId,
          viewerId: ws.viewerId,
          displayName: entry.displayName,
          sdp: msg.sdp,
        });
        return;
      }

      if (type === 'guest:webrtc:answer') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws || !msg?.sdp) return;
        const targetViewerId = String(msg?.targetViewerId || '').trim();
        const entry = room.cohosts.get(targetViewerId);
        const viewer = room.viewers.get(targetViewerId);
        if (!entry || entry.status !== 'on_air' || !viewer) return;
        safeSend(viewer.ws, {
          type: 'guest:webrtc:answer',
          streamId: ws.streamId,
          sdp: msg.sdp,
        });
        return;
      }

      if (type === 'guest:webrtc:ice') {
        if (!ws.streamId || !msg?.candidate) return;
        const room = getRoom(ws.streamId);
        if (!room) return;
        if (ws.role === 'broadcaster' && room.broadcasterWs === ws) {
          const targetViewerId = String(msg?.targetViewerId || '').trim();
          const entry = room.cohosts.get(targetViewerId);
          const viewer = room.viewers.get(targetViewerId);
          if (!entry || entry.status !== 'on_air' || !viewer) return;
          safeSend(viewer.ws, {
            type: 'guest:webrtc:ice',
            streamId: ws.streamId,
            candidate: msg.candidate,
          });
        } else if (ws.role === 'viewer' && ws.viewerId && room.broadcasterWs) {
          const entry = room.cohosts.get(ws.viewerId);
          if (!entry || entry.status !== 'on_air') return;
          safeSend(room.broadcasterWs, {
            type: 'guest:webrtc:ice',
            streamId: ws.streamId,
            viewerId: ws.viewerId,
            candidate: msg.candidate,
          });
        }
        return;
      }

      // ---- Podcast Live Polls (Host: create/close/delete, Listeners: vote) ----
      if (type === 'host:poll_create') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const res = createStreamPoll(
          ws.streamId,
          msg?.question,
          msg?.options,
          msg?.showResultsLive
        );
        if ('errorFa' in res) {
          safeSend(ws, {
            type: 'poll:error',
            streamId: ws.streamId,
            errorFa: res.errorFa,
            errorEn: res.errorEn,
          });
          return;
        }
        for (const closed of res.closedPolls) {
          broadcastRoomEvent(ws.streamId, {
            type: 'poll:updated',
            streamId: ws.streamId,
            poll: closed,
          });
        }
        if (room.broadcasterWs && room.broadcasterWs.readyState === WebSocket.OPEN) {
          safeSend(room.broadcasterWs, {
            type: 'poll:created',
            streamId: ws.streamId,
            poll: res.hostPoll,
          });
        }
        for (const viewer of room.viewers.values()) {
          safeSend(viewer.ws, {
            type: 'poll:created',
            streamId: ws.streamId,
            poll: res.publicPoll,
          });
        }
        return;
      }

      if (type === 'host:poll_close') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const pollId = sanitizePlainText(msg?.pollId, 80);
        if (!pollId) return;
        const updated = closeStreamPoll(ws.streamId, pollId);
        if (updated) {
          broadcastRoomEvent(ws.streamId, {
            type: 'poll:updated',
            streamId: ws.streamId,
            poll: updated,
          });
        }
        return;
      }

      if (type === 'host:poll_delete') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const pollId = sanitizePlainText(msg?.pollId, 80);
        if (!pollId) return;
        if (deleteStreamPoll(ws.streamId, pollId)) {
          broadcastRoomEvent(ws.streamId, {
            type: 'poll:deleted',
            streamId: ws.streamId,
            pollId,
          });
        }
        return;
      }

      if (type === 'poll:vote') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        const viewer = room?.viewers.get(ws.viewerId);
        if (!room || !viewer) return;

        const now = Date.now();
        if (viewer.lastVoteAt && now - viewer.lastVoteAt < 250) return;
        viewer.lastVoteAt = now;

        const pollId = sanitizePlainText(msg?.pollId, 80);
        const optionId = sanitizePlainText(msg?.optionId, 40);
        if (!pollId || !optionId) return;

        const voterKey =
          ws.voterKey ||
          computePollVoterKey({
            userId: ws.userId,
            ipAddress: ws.clientIp || '127.0.0.1',
            guestVoterId: ws.viewerId,
          });

        const res = voteStreamPoll(ws.streamId, pollId, optionId, voterKey);
        if ('errorFa' in res) {
          safeSend(ws, {
            type: 'poll:error',
            streamId: ws.streamId,
            pollId,
            errorFa: res.errorFa,
            errorEn: res.errorEn,
          });
          return;
        }
        safeSend(ws, {
          type: 'poll:vote_ack',
          streamId: ws.streamId,
          pollId,
          myOptionId: res.myOptionId,
          alreadyVoted: res.alreadyVoted,
        });
        if (!res.alreadyVoted) {
          // Broadcaster always sees live counts/percentages; listeners only see them when showResultsLive is true (until closed)
          if (room.broadcasterWs && room.broadcasterWs.readyState === WebSocket.OPEN) {
            safeSend(room.broadcasterWs, {
              type: 'poll:updated',
              streamId: ws.streamId,
              poll: res.hostPoll,
            });
          }
          const viewerPayload = { ...res.publicPoll, myOptionId: null };
          for (const v of room.viewers.values()) {
            safeSend(v.ws, {
              type: 'poll:updated',
              streamId: ws.streamId,
              poll: viewerPayload,
            });
          }
        }
        return;
      }

      // ---- Live Chat (stores commenter IP privately for panel/host) ----
      if (type === 'chat:send') {
        if (!ws.streamId) return;
        const room = getRoom(ws.streamId);
        const record = getStreamRecord(ws.streamId);
        if (!room || !record || record.status !== 'live' || !record.allowChat) return;

        const now = Date.now();
        if (ws.role === 'broadcaster') {
          if (now - room.broadcasterLastChatAt < 300) return;
          room.broadcasterLastChatAt = now;
        } else if (ws.role === 'viewer' && ws.viewerId) {
          const viewer = room.viewers.get(ws.viewerId);
          if (!viewer || now - viewer.lastChatAt < 450) return;
          viewer.lastChatAt = now;
        } else {
          return;
        }

        const customName = sanitizePlainText(msg?.displayName, 50);
        const senderName = ws.isAuthenticated
          ? ws.displayName || record.hostFullName
          : customName || ws.displayName || 'مهمان';

        const savedMsg = appendStreamChatMessage(ws.streamId, {
          senderName,
          senderUserId: ws.userId,
          ipAddress: ws.clientIp || '127.0.0.1',
          isHost: ws.role === 'broadcaster',
          text: String(msg?.text || ''),
        });
        if (savedMsg) {
          // Broadcaster sees IP address in studio chat
          if (room.broadcasterWs) {
            safeSend(room.broadcasterWs, {
              type: 'chat:message',
              streamId: ws.streamId,
              message: savedMsg,
            });
          }
          // Public viewers NEVER receive commenter IP addresses
          const publicMsg = toPublicChatMessage(savedMsg);
          for (const viewer of room.viewers.values()) {
            safeSend(viewer.ws, {
              type: 'chat:message',
              streamId: ws.streamId,
              message: publicMsg,
            });
          }
        }
        return;
      }

      // ---- Live Emoji Reaction ----
      if (type === 'live:emoji_reaction') {
        if (!ws.streamId) return;
        const record = getStreamRecord(ws.streamId);
        const room = getRoom(ws.streamId);
        if (!record || !room || record.status !== 'live' || record.allowReactions === false) return;
        const emoji = String(msg?.emoji || '').trim();
        const allowed = Array.isArray(record.allowedReactions) && record.allowedReactions.length > 0
          ? record.allowedReactions
          : DEFAULT_LIVE_REACTIONS;
        if (!emoji || !allowed.includes(emoji)) return;

        const now = Date.now();
        if (ws.role === 'viewer' && ws.viewerId) {
          const viewer = room.viewers.get(ws.viewerId);
          if (!viewer || now - viewer.lastReactionAt < 180) return;
          viewer.lastReactionAt = now;
        }

        broadcastRoomEvent(ws.streamId, {
          type: 'live:emoji_reaction',
          streamId: ws.streamId,
          id: `rx-${now}-${crypto.randomBytes(2).toString('hex')}`,
          emoji,
          senderName: ws.displayName || (record.streamKind === 'podcast' ? 'شنونده بی‌نام' : 'بیننده'),
          ts: now,
        });
        return;
      }

      // ---- Live Like ----
      if (type === 'live:like') {
        if (!ws.streamId) return;
        const record = getStreamRecord(ws.streamId);
        const room = getRoom(ws.streamId);
        if (!record || !room || record.status !== 'live' || !record.allowLikes) return;
        const now = Date.now();
        if (ws.role === 'viewer' && ws.viewerId) {
          const viewer = room.viewers.get(ws.viewerId);
          if (!viewer || now - viewer.lastLikeAt < 300) return;
          viewer.lastLikeAt = now;
        }
        const likesCount = incrementStreamLike(ws.streamId);
        if (likesCount !== null) {
          broadcastRoomEvent(ws.streamId, {
            type: 'live:reaction',
            streamId: ws.streamId,
            likesCount,
          });
          broadcastLobbyEvent('live:updated', toPublicLiveDto(record), { omitPreview: true });
        }
      }
    });

    ws.on('close', () => {
      detachSocketFromRoom(ws);
      lobbyClients.delete(ws);
    });

    ws.on('error', () => {
      detachSocketFromRoom(ws);
      lobbyClients.delete(ws);
    });
  });

  return wss;
}
