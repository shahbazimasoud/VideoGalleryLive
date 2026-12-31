import http from 'http';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from './auth';
import { findUserById, findUserByUsername } from './db';
import {
  ActiveRoomRuntime,
  appendStreamChatMessage,
  endLiveStream,
  getOrCreateRoom,
  getRoom,
  getStreamRecord,
  incrementStreamLike,
  listStreams,
  recordStreamPreviewFrame,
  sanitizePlainText,
  toPublicLiveDto,
  verifyBroadcasterKey,
} from './liveService';

interface ExtendedWs extends WebSocket {
  isAlive?: boolean;
  subscribedLobby?: boolean;
  lobbyIncludeInternal?: boolean;
  role?: 'broadcaster' | 'viewer' | null;
  streamId?: string | null;
  viewerId?: string | null;
  userId?: string | null;
  displayName?: string;
  isAuthenticated?: boolean;
  isSuperAdmin?: boolean;
}

let wss: WebSocketServer | null = null;
const lobbyClients = new Set<ExtendedWs>();

function safeSend(ws: WebSocket | null | undefined, payload: Record<string, unknown>): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {}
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

export function broadcastLobbyEvent(event: string, streamDto: ReturnType<typeof toPublicLiveDto>): void {
  const isInternal = streamDto.visibility === 'internal';
  for (const client of lobbyClients) {
    if (client.readyState !== WebSocket.OPEN) {
      lobbyClients.delete(client);
      continue;
    }
    if (isInternal && !client.lobbyIncludeInternal) continue;
    safeSend(client, { type: event, stream: streamDto });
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
  broadcastLobbyEvent('live:updated', dto);
}

export function notifyStreamEnded(streamId: string): void {
  const dto = endLiveStream(streamId);
  if (!dto) return;
  broadcastRoomEvent(streamId, { type: 'live:ended', streamId, stream: dto });
  broadcastLobbyEvent('live:ended', dto);
  const room = getRoom(streamId);
  if (room) {
    room.broadcasterWs = null;
    room.viewers.clear();
  }
}

function countRelaySubscribers(room: ActiveRoomRuntime): number {
  let count = 0;
  for (const v of room.viewers.values()) {
    if (v.relaySubscribed && v.ws.readyState === WebSocket.OPEN) count++;
  }
  return count;
}

function notifyRelayDemand(room: ActiveRoomRuntime): void {
  if (!room.broadcasterWs || room.broadcasterWs.readyState !== WebSocket.OPEN) return;
  const subCount = countRelaySubscribers(room);
  safeSend(room.broadcasterWs, {
    type: 'relay:demand',
    streamId: room.streamId,
    active: subCount > 0,
    subscribers: subCount,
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
      broadcastRoomEvent(streamId, { type: 'broadcaster:offline', streamId }, ws);
      broadcastRoomStats(streamId);
    } else if (ws.role === 'viewer' && ws.viewerId) {
      const existed = room.viewers.delete(ws.viewerId);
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
    }
  }
  ws.role = null;
  ws.streamId = null;
  ws.viewerId = null;
}

export function attachLiveWebSocketServer(server: http.Server): WebSocketServer {
  if (wss) return wss;
  wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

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

  // Heartbeat keeps viewer counts accurate when mobile clients drop off abruptly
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

  wss.on('connection', (rawWs) => {
    const ws = rawWs as ExtendedWs;
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (rawData) => {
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
          streams: listStreams({ includeInternal: auth.authenticated, status: 'all' }),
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
          chatMessages: record.chatMessages.slice(-80),
          relayActive: countRelaySubscribers(room) > 0,
        });

        broadcastRoomEvent(streamId, { type: 'broadcaster:ready', streamId }, ws);
        broadcastRoomStats(streamId);
        return;
      }

      // ---- Broadcaster Preview Thumbnail Frame ----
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

      // ---- Broadcaster High-Frequency Live Motion Frame Relay (Fallback for all browsers / iOS / NAT) ----
      if (type === 'broadcaster:stream_frame') {
        if (ws.role !== 'broadcaster' || !ws.streamId) return;
        const room = getRoom(ws.streamId);
        if (!room || room.broadcasterWs !== ws) return;
        const now = Date.now();
        if (now - room.broadcasterLastStreamFrameAt < 90) return; // cap ~11 fps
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
          if (viewer.relaySubscribed && viewer.ws.readyState === WebSocket.OPEN) {
            try {
              viewer.ws.send(framePayload);
            } catch {}
          }
        }
        return;
      }

      // ---- Broadcaster MediaRecorder WebM/MP4 Relay (Smooth Video + Audio through any NAT/Firewall) ----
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
        if (room.relayRecentChunks.length > 4) {
          room.relayRecentChunks.shift();
        }
        const chunkMsg = JSON.stringify({
          type: 'live:media_chunk',
          streamId: ws.streamId,
          mime: room.relayMime,
          data,
        });
        for (const viewer of room.viewers.values()) {
          if (viewer.relaySubscribed && viewer.ws.readyState === WebSocket.OPEN) {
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
        const displayName = auth.authenticated
          ? auth.fullName || auth.username || 'کاربر'
          : guestName || 'بیننده';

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
        ws.userId = auth.userId;
        ws.displayName = displayName;
        ws.isAuthenticated = auth.authenticated;
        ws.isSuperAdmin = auth.isSuperAdmin;

        room.viewers.set(viewerId, {
          viewerId,
          ws,
          displayName,
          userId: auth.userId,
          isAuthenticated: auth.authenticated,
          joinedAt: Date.now(),
          lastChatAt: 0,
          lastLikeAt: 0,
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
          stream: dto,
          chatMessages: record.chatMessages.slice(-100),
        });

        if (record.status === 'live' && room.broadcasterWs) {
          safeSend(room.broadcasterWs, {
            type: 'viewer:joined',
            streamId,
            viewerId,
            displayName,
          });
        }
        broadcastRoomStats(streamId);
        return;
      }

      // ---- Viewer Leave ----
      if (type === 'viewer:leave') {
        detachSocketFromRoom(ws);
        return;
      }

      // ---- Viewer Relay Subscribe / Unsubscribe ----
      if (type === 'relay:subscribe') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        const viewer = room?.viewers.get(ws.viewerId);
        if (!room || !viewer) return;
        viewer.relaySubscribed = true;
        // Immediately push latest live frame + cached WebM init chunk so viewer gets instant picture
        const frame = room.latestLiveFrame || getStreamRecord(ws.streamId)?.previewImageDataUrl;
        if (frame) {
          safeSend(ws, { type: 'live:frame', streamId: ws.streamId, dataUrl: frame, ts: Date.now() });
        }
        if (room.relayMime && room.relayInitChunk) {
          safeSend(ws, {
            type: 'live:media_init',
            streamId: ws.streamId,
            mime: room.relayMime,
            data: room.relayInitChunk,
          });
          for (const chunk of room.relayRecentChunks) {
            safeSend(ws, {
              type: 'live:media_chunk',
              streamId: ws.streamId,
              mime: room.relayMime,
              data: chunk,
            });
          }
        }
        notifyRelayDemand(room);
        return;
      }

      if (type === 'relay:unsubscribe') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        const viewer = room?.viewers.get(ws.viewerId);
        if (!room || !viewer) return;
        viewer.relaySubscribed = false;
        notifyRelayDemand(room);
        return;
      }

      // ---- WebRTC Signaling ----
      if (type === 'webrtc:request_offer') {
        if (ws.role !== 'viewer' || !ws.streamId || !ws.viewerId) return;
        const room = getRoom(ws.streamId);
        if (room?.broadcasterWs) {
          safeSend(room.broadcasterWs, {
            type: 'viewer:joined',
            streamId: ws.streamId,
            viewerId: ws.viewerId,
            displayName: ws.displayName || 'بیننده',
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

      // ---- Live Chat ----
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
          isHost: ws.role === 'broadcaster',
          text: String(msg?.text || ''),
        });
        if (savedMsg) {
          broadcastRoomEvent(ws.streamId, {
            type: 'chat:message',
            streamId: ws.streamId,
            message: savedMsg,
          });
        }
        return;
      }

      // ---- Live Like / Reaction ----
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
          broadcastLobbyEvent('live:updated', toPublicLiveDto(record));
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
