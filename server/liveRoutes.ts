import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { Router, Request, Response } from 'express';
import { verifyToken } from './auth';
import { findUserById, findUserByUsername, getEffectivePolicyForUser, addAuditLog } from './db';
import {
  listAllCategories,
  resolveGalleryPermissions,
  VideoGalleryActor,
} from './galleryService';
import {
  canAccessPodcastCategory,
  listPodcastCategories,
  resolvePodcastPermissions,
} from './podcastService';
import {
  createLiveStream,
  deleteLiveStreamRecord,
  deleteStreamChatMessage,
  finalizeRecording,
  getIceServersConfig,
  getSafeRecordingPath,
  getStreamRecord,
  incrementStreamLike,
  listStreams,
  LiveStreamKind,
  PRESET_LIVE_REACTIONS,
  toPublicChatMessage,
  toPublicLiveDto,
  updateLiveStreamMeta,
} from './liveService';
import { broadcastLobbyDeleted, broadcastLobbyEvent, broadcastRoomEvent, notifyStreamEnded } from './liveWsHub';

export const liveRouter = Router();

function extractClientIp(req: Request): string {
  const raw =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    '127.0.0.1';
  return raw.replace(/^::ffff:/, '') || '127.0.0.1';
}

async function resolveOptionalActor(req: Request): Promise<VideoGalleryActor | null> {
  const authHeader = String(req.headers.authorization || '');
  const headerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const token = headerToken || queryToken;
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;
  const userRecord = (await findUserById(payload.userId)) || (await findUserByUsername(payload.username));
  if (userRecord && userRecord.status === 'disabled') return null;

  const effectivePolicy = await getEffectivePolicyForUser(userRecord || payload).catch(() => null);
  const cleanUsername = String(userRecord?.username || payload.username || '').trim().toLowerCase();
  const cleanRole = String(userRecord?.role || payload.role || '').trim().toLowerCase();
  const isSuperAdmin =
    cleanUsername === 'admin' ||
    cleanUsername === String(process.env.ADMIN_USERNAME || 'admin').toLowerCase() ||
    cleanRole.includes('super admin') ||
    cleanRole.includes('administrator') ||
    userRecord?.is_builtin === true ||
    userRecord?.isSuperAdmin === true ||
    effectivePolicy?.id === 'policy-super-admin' ||
    effectivePolicy?.isSuperAdmin === true;

  const rawGroups = userRecord?.groupIds || userRecord?.group_ids || userRecord?.groups || payload.groups || [];
  const groupIds = Array.isArray(rawGroups) ? rawGroups.map(String) : [];

  return {
    userId: String(userRecord?.id || payload.userId || payload.username),
    username: String(userRecord?.username || payload.username),
    fullName: String(userRecord?.fullName || userRecord?.full_name || payload.username),
    role: String(userRecord?.role || payload.role || 'User'),
    groupIds,
    isSuperAdmin,
    policy: effectivePolicy,
    clientIp: extractClientIp(req),
  };
}

async function requireActor(req: Request, res: Response): Promise<VideoGalleryActor | null> {
  const actor = await resolveOptionalActor(req);
  if (!actor) {
    res.status(401).json({ success: false, error: 'احراز هویت الزامی است.' });
    return null;
  }
  return actor;
}

function parseStreamKindQuery(raw: unknown, fallback: LiveStreamKind | 'all' = 'video'): LiveStreamKind | 'all' {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'podcast') return 'podcast';
  if (s === 'video') return 'video';
  if (s === 'all') return 'all';
  return fallback;
}

async function resolveKindPermissions(actor: VideoGalleryActor, kind: LiveStreamKind): Promise<{
  canManageAll: boolean;
  canGoLive: boolean;
}> {
  if (kind === 'podcast') {
    const categories = await listPodcastCategories();
    const perms = resolvePodcastPermissions(actor, categories);
    const canManageAll = Boolean(perms.isSuperAdmin || perms.canManageLivePodcasts || perms.canManageSettings);
    const hasAllowedChannel = categories.some((c) => canAccessPodcastCategory(perms, c.id));
    const canGoLive = Boolean(
      perms.isSuperAdmin || (perms.canGoLivePodcasts && hasAllowedChannel)
    );
    return { canManageAll, canGoLive };
  }
  const categories = await listAllCategories();
  const perms = resolveGalleryPermissions(actor, categories);
  return {
    canManageAll: Boolean(perms.isSuperAdmin || perms.canManageSettings),
    canGoLive: Boolean(
      perms.isSuperAdmin || perms.canUploadVideos || perms.canUploadToCategoryIds.length > 0
    ),
  };
}

// Public ICE configuration for WebRTC connections
liveRouter.get('/live/ice-servers', (req: Request, res: Response) => {
  const cfg = getIceServersConfig(req.hostname || String(req.headers.host || ''));
  return res.json({
    success: true,
    iceServers: cfg.iceServers,
    useRelayOnly: cfg.useRelayOnly,
    presetReactions: PRESET_LIVE_REACTIONS,
  });
});

// Management endpoint: Admins/settings managers see all broadcasts; broadcasters see their own
liveRouter.get('/live/manage/streams', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;

  try {
    const kindParam = parseStreamKindQuery(req.query.kind, 'video');
    const [videoAccess, podcastAccess] = await Promise.all([
      resolveKindPermissions(actor, 'video'),
      resolveKindPermissions(actor, 'podcast'),
    ]);

    const canManageStream = (s: { streamKind?: LiveStreamKind; hostUserId: string }) => {
      const k: LiveStreamKind = s.streamKind === 'podcast' ? 'podcast' : 'video';
      const acc = k === 'podcast' ? podcastAccess : videoAccess;
      if (acc.canManageAll) return true;
      return acc.canGoLive && s.hostUserId === actor.userId;
    };

    const rawStatus = String(req.query.status || 'all').toLowerCase();
    const status: 'live' | 'ended' | 'all' =
      rawStatus === 'live' || rawStatus === 'ended' ? rawStatus : 'all';
    const categoryId = String(req.query.categoryId || '').trim();

    const allStreams = listStreams({
      includeInternal: true,
      includeHiddenFromHome: true,
      status,
      categoryId,
      kind: kindParam,
    });

    const visibleStreams = allStreams.filter(canManageStream);

    const scopeBase = listStreams({
      includeInternal: true,
      includeHiddenFromHome: true,
      status: 'all',
      kind: kindParam,
    }).filter(canManageStream);

    const activeAccess = kindParam === 'podcast' ? podcastAccess : videoAccess;
    const canManageAll =
      kindParam === 'all'
        ? videoAccess.canManageAll || podcastAccess.canManageAll
        : activeAccess.canManageAll;
    const canGoLive =
      kindParam === 'all'
        ? videoAccess.canGoLive || podcastAccess.canGoLive
        : activeAccess.canGoLive;

    const stats = {
      total: scopeBase.length,
      liveCount: scopeBase.filter((s) => s.status === 'live').length,
      endedCount: scopeBase.filter((s) => s.status === 'ended').length,
      totalViews: scopeBase.reduce((sum, s) => sum + (Number(s.totalViews) || 0), 0),
      totalLikes: scopeBase.reduce((sum, s) => sum + (Number(s.likesCount) || 0), 0),
      totalComments: scopeBase.reduce((sum, s) => sum + (Number(s.commentsCount) || 0), 0),
      peakViewers: scopeBase.reduce((max, s) => Math.max(max, Number(s.peakViewers) || 0), 0),
    };

    return res.json({
      success: true,
      streams: visibleStreams,
      stats,
      canManageAll,
      canGoLive,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت لیست پخش‌های زنده' });
  }
});

const VALID_BULK_ACTIONS = new Set([
  'show_home',
  'hide_home',
  'set_public',
  'set_internal',
  'end',
  'delete',
]);

// Management endpoint: Bulk actions on selected live broadcasts
liveRouter.post('/live/manage/streams/bulk', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;

  const action = String(req.body?.action || '').trim();
  if (!VALID_BULK_ACTIONS.has(action)) {
    return res.status(400).json({ success: false, error: 'عملیات گروهی انتخاب‌شده معتبر نیست.' });
  }

  const rawIds = req.body?.ids;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return res.status(400).json({ success: false, error: 'حداقل یک پخش زنده باید انتخاب شود.' });
  }

  const uniqueIds = Array.from(
    new Set(
      rawIds
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => v.length > 0)
    )
  ).slice(0, 100);

  if (uniqueIds.length === 0) {
    return res.status(400).json({ success: false, error: 'شناسه معتبری برای عملیات گروهی ارسال نشده است.' });
  }

  try {
    const [videoAccess, podcastAccess] = await Promise.all([
      resolveKindPermissions(actor, 'video'),
      resolveKindPermissions(actor, 'podcast'),
    ]);

    const updatedIds: string[] = [];
    const skippedIds: string[] = [];
    const updatedStreams: ReturnType<typeof toPublicLiveDto>[] = [];

    for (const streamId of uniqueIds) {
      const record = getStreamRecord(streamId);
      const recKind: LiveStreamKind = record?.streamKind === 'podcast' ? 'podcast' : 'video';
      const canManageAll = recKind === 'podcast' ? podcastAccess.canManageAll : videoAccess.canManageAll;
      if (!record || (!canManageAll && record.hostUserId !== actor.userId)) {
        skippedIds.push(streamId);
        continue;
      }

      if (action === 'show_home' || action === 'hide_home') {
        const updated = updateLiveStreamMeta(streamId, { showOnHome: action === 'show_home' });
        if (updated) {
          broadcastRoomEvent(streamId, { type: 'live:updated', stream: updated });
          broadcastLobbyEvent('live:updated', updated);
          updatedStreams.push(updated);
          updatedIds.push(streamId);
        } else {
          skippedIds.push(streamId);
        }
      } else if (action === 'set_public' || action === 'set_internal') {
        const updated = updateLiveStreamMeta(streamId, {
          visibility: action === 'set_public' ? 'public' : 'internal',
        });
        if (updated) {
          broadcastRoomEvent(streamId, { type: 'live:updated', stream: updated });
          broadcastLobbyEvent('live:updated', updated);
          updatedStreams.push(updated);
          updatedIds.push(streamId);
        } else {
          skippedIds.push(streamId);
        }
      } else if (action === 'end') {
        if (record.status !== 'live') {
          skippedIds.push(streamId);
          continue;
        }
        notifyStreamEnded(streamId);
        updatedStreams.push(toPublicLiveDto(record));
        updatedIds.push(streamId);
      } else if (action === 'delete') {
        if (record.status === 'live') {
          notifyStreamEnded(streamId);
        }
        deleteLiveStreamRecord(streamId);
        broadcastLobbyDeleted(streamId);
        updatedIds.push(streamId);
      }
    }

    if (updatedIds.length > 0) {
      const actionLabels: Record<string, string> = {
        show_home: 'فعال‌سازی نمایش در صفحه اصلی',
        hide_home: 'غیرفعال‌سازی نمایش در صفحه اصلی',
        set_public: 'تغییر دسترسی به عمومی',
        set_internal: 'تغییر دسترسی به داخلی',
        end: 'پایان دادن به پخش زنده',
        delete: 'حذف دائمی پخش زنده',
      };
      addAuditLog({
        action: action === 'delete' ? 'LIVE_STREAM_BULK_DELETED' : 'LIVE_STREAM_BULK_UPDATED',
        username: actor.username,
        ip_address: actor.clientIp,
        details: `عملیات گروهی (${actionLabels[action] || action}) روی ${updatedIds.length} پخش زنده${
          skippedIds.length > 0 ? ` (${skippedIds.length} مورد رد شد)` : ''
        }`,
        level: action === 'delete' ? 'warning' : 'info',
      }).catch(() => {});
    }

    return res.json({
      success: true,
      action,
      updatedIds,
      skippedIds,
      updatedStreams,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در اجرای عملیات گروهی' });
  }
});

// Management endpoint: Read all comments for a broadcast (including commenter IP addresses)
liveRouter.get('/live/manage/streams/:id/comments', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;

  const streamId = String(req.params.id || '').trim();
  const record = getStreamRecord(streamId);
  if (!record) {
    return res.status(404).json({ success: false, error: 'پخش زنده یافت نشد.' });
  }

  const recKind: LiveStreamKind = record.streamKind === 'podcast' ? 'podcast' : 'video';
  const { canManageAll } = await resolveKindPermissions(actor, recKind);
  if (!canManageAll && record.hostUserId !== actor.userId) {
    return res.status(403).json({ success: false, error: 'شما مجاز به مشاهده کامنت‌های این پخش نیستید.' });
  }

  return res.json({
    success: true,
    stream: toPublicLiveDto(record),
    comments: Array.isArray(record.chatMessages) ? record.chatMessages : [],
  });
});

// Management endpoint: Delete a single comment from a broadcast
liveRouter.delete('/live/manage/streams/:id/comments/:msgId', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;

  const streamId = String(req.params.id || '').trim();
  const msgId = String(req.params.msgId || '').trim();
  const record = getStreamRecord(streamId);
  if (!record) {
    return res.status(404).json({ success: false, error: 'پخش زنده یافت نشد.' });
  }

  const recKind: LiveStreamKind = record.streamKind === 'podcast' ? 'podcast' : 'video';
  const { canManageAll } = await resolveKindPermissions(actor, recKind);
  if (!canManageAll && record.hostUserId !== actor.userId) {
    return res.status(403).json({ success: false, error: 'شما مجاز به حذف کامنت‌های این پخش نیستید.' });
  }

  const deleted = deleteStreamChatMessage(streamId, msgId);
  if (!deleted) {
    return res.status(404).json({ success: false, error: 'کامنت یافت نشد.' });
  }
  broadcastRoomEvent(streamId, { type: 'chat:deleted', streamId, messageId: msgId });
  return res.json({ success: true, messageId: msgId });
});

// List active / ended live streams visible on the homepage
liveRouter.get('/live/public/streams', async (req: Request, res: Response) => {
  try {
    const actor = await resolveOptionalActor(req);
    const rawStatus = String(req.query.status || 'all').toLowerCase();
    const status: 'live' | 'ended' | 'all' =
      rawStatus === 'live' || rawStatus === 'ended' ? rawStatus : 'all';
    const kind = parseStreamKindQuery(req.query.kind, 'all');
    const categoryId = String(req.query.categoryId || '').trim();
    const streams = listStreams({
      includeInternal: Boolean(actor),
      includeHiddenFromHome: false,
      status,
      categoryId,
      kind,
    });
    const activeCount = streams.filter((s) => s.status === 'live').length;
    const videoActiveCount = streams.filter((s) => s.status === 'live' && s.streamKind !== 'podcast').length;
    const podcastActiveCount = streams.filter((s) => s.status === 'live' && s.streamKind === 'podcast').length;
    return res.json({
      success: true,
      streams,
      activeCount,
      videoActiveCount,
      podcastActiveCount,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت پخش‌های زنده' });
  }
});

// Get single live stream detail + recent public chat messages (never leaks IP)
liveRouter.get('/live/public/streams/:id', async (req: Request, res: Response) => {
  try {
    const actor = await resolveOptionalActor(req);
    const record = getStreamRecord(String(req.params.id || '').trim());
    if (!record) {
      return res.status(404).json({ success: false, error: 'پخش زنده یافت نشد.' });
    }
    if (record.visibility === 'internal' && !actor) {
      return res.status(401).json({ success: false, error: 'برای مشاهده این پخش زنده باید وارد شوید.' });
    }
    const iceCfg = getIceServersConfig(req.hostname || String(req.headers.host || ''));
    return res.json({
      success: true,
      viewerIp: extractClientIp(req),
      stream: toPublicLiveDto(record),
      chatMessages: record.chatMessages.slice(-100).map(toPublicChatMessage),
      iceServers: iceCfg.iceServers,
      useRelayOnly: iceCfg.useRelayOnly,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت اطلاعات پخش زنده' });
  }
});

// Stream saved replay media (audio/video) of a live broadcast with HTTP Range seeking and audio format conversion
const AUDIO_FORMAT_MAP: Record<
  string,
  { ext: string; mime: string; ffmpegArgs: string[] }
> = {
  mp3: {
    ext: 'mp3',
    mime: 'audio/mpeg',
    ffmpegArgs: ['-vn', '-codec:a', 'libmp3lame', '-b:a', '192k', '-ar', '44100', '-ac', '2'],
  },
  m4a: {
    ext: 'm4a',
    mime: 'audio/mp4',
    ffmpegArgs: ['-vn', '-codec:a', 'aac', '-b:a', '160k', '-ar', '44100', '-movflags', '+faststart'],
  },
  ogg: {
    ext: 'ogg',
    mime: 'audio/ogg',
    ffmpegArgs: ['-vn', '-codec:a', 'libvorbis', '-q:a', '5'],
  },
  wav: {
    ext: 'wav',
    mime: 'audio/wav',
    ffmpegArgs: ['-vn', '-codec:a', 'pcm_s16le', '-ar', '44100'],
  },
};

const PODCAST_CONVERT_CACHE_DIR = path.join(os.tmpdir(), 'vg-podcast-live-cache');

function transcodePodcastAudio(
  srcPath: string,
  outPath: string,
  ffmpegArgs: string[]
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tmpOut = `${outPath}.${process.pid}.${Date.now()}.tmp`;
    const args = ['-y', '-i', srcPath, ...ffmpegArgs, tmpOut];
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {}
      reject(new Error('Audio conversion timed out'));
    }, 90000);
    proc.stderr?.on('data', (chunk) => {
      if (stderr.length < 2000) stderr += chunk.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      try {
        if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
      } catch {}
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(tmpOut)) {
        try {
          fs.renameSync(tmpOut, outPath);
          resolve();
        } catch (err) {
          reject(err);
        }
      } else {
        try {
          if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
        } catch {}
        reject(new Error(stderr || `ffmpeg exited with code ${code}`));
      }
    });
  });
}

liveRouter.get('/live/public/streams/:id/replay', async (req: Request, res: Response) => {
  try {
    const actor = await resolveOptionalActor(req);
    const streamId = String(req.params.id || '').trim();
    const record = getStreamRecord(streamId);
    if (!record) {
      return res.status(404).json({ success: false, error: 'پخش زنده یافت نشد.' });
    }
    const isPodcast = record.streamKind === 'podcast';
    const mediaLabel = isPodcast ? 'فایل صوتی' : 'فایل ویدیویی';
    if (record.visibility === 'internal' && !actor) {
      return res.status(401).json({
        success: false,
        error: isPodcast
          ? 'برای شنیدن این پخش زنده صوتی باید وارد شوید.'
          : 'برای مشاهده این ویدیو باید وارد شوید.',
      });
    }
    if (!record.hasRecording || !record.recordingFileName) {
      return res.status(404).json({
        success: false,
        error: `${mediaLabel} برای این پخش ذخیره نشده است.`,
      });
    }
    const filePath = getSafeRecordingPath(record.recordingFileName);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        error: `${mediaLabel} روی سرور یافت نشد.`,
      });
    }
    const origStat = fs.statSync(filePath);
    if (origStat.size <= 0) {
      return res.status(404).json({ success: false, error: `${mediaLabel} خالی است.` });
    }

    let servePath = filePath;
    let contentType =
      record.recordingMime ||
      (isPodcast
        ? filePath.endsWith('.mp4')
          ? 'audio/mp4'
          : 'audio/webm'
        : filePath.endsWith('.mp4')
        ? 'video/mp4'
        : 'video/webm');
    let ext = filePath.endsWith('.mp4') ? (isPodcast ? 'm4a' : 'mp4') : 'webm';

    const requestedFormat = String(req.query.format || '').trim().toLowerCase();
    if (isPodcast && requestedFormat && requestedFormat !== 'original' && requestedFormat !== 'webm') {
      const targetSpec = AUDIO_FORMAT_MAP[requestedFormat];
      if (!targetSpec) {
        return res.status(400).json({ success: false, error: 'فرمت صوتی درخواستی نامعتبر است.' });
      }
      if (requestedFormat === 'm4a' && filePath.endsWith('.mp4')) {
        ext = 'm4a';
        contentType = 'audio/mp4';
      } else {
        fs.mkdirSync(PODCAST_CONVERT_CACHE_DIR, { recursive: true });
        const safeId = streamId.replace(/[^A-Za-z0-9_-]/g, '');
        const cachedPath = path.join(
          PODCAST_CONVERT_CACHE_DIR,
          `${safeId}-${Math.floor(origStat.mtimeMs)}.${targetSpec.ext}`
        );
        if (!fs.existsSync(cachedPath) || fs.statSync(cachedPath).size === 0) {
          await transcodePodcastAudio(filePath, cachedPath, targetSpec.ffmpegArgs);
        }
        servePath = cachedPath;
        contentType = targetSpec.mime;
        ext = targetSpec.ext;
      }
    }

    const stat = fs.statSync(servePath);
    const fileSize = stat.size;
    if (fileSize <= 0) {
      return res.status(404).json({ success: false, error: `${mediaLabel} خالی است.` });
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    if (req.query.download === '1') {
      const prefix = isPodcast ? 'podcast-live' : 'live';
      res.setHeader('Content-Disposition', `attachment; filename="${prefix}-${streamId}.${ext}"`);
    }

    const range = req.headers.range;
    if (range) {
      const m = range.match(/bytes=(\d*)-(\d*)/);
      if (m) {
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(parseInt(m[2], 10), fileSize - 1) : fileSize - 1;
        if (!Number.isNaN(start) && !Number.isNaN(end) && start <= end && start < fileSize) {
          const chunkSize = end - start + 1;
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
          res.setHeader('Content-Length', chunkSize);
          fs.createReadStream(servePath, { start, end }).pipe(res);
          return;
        }
      }
      res.status(416);
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      res.end();
      return;
    }

    res.setHeader('Content-Length', fileSize);
    fs.createReadStream(servePath).pipe(res);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'خطا در آماده‌سازی یا پخش فایل ذخیره‌شده',
    });
  }
});

// Explicitly finalize server-side recording after stream stops
liveRouter.post('/live/streams/:id/recording/finalize', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const streamId = String(req.params.id || '').trim();
  const record = getStreamRecord(streamId);
  if (!record) {
    return res.status(404).json({ success: false, error: 'پخش زنده یافت نشد.' });
  }
  const recKind: LiveStreamKind = record.streamKind === 'podcast' ? 'podcast' : 'video';
  const { canManageAll } = await resolveKindPermissions(actor, recKind);
  if (!canManageAll && record.hostUserId !== actor.userId) {
    return res.status(403).json({ success: false, error: 'دسترسی غیرمجاز.' });
  }
  finalizeRecording(streamId);
  return res.json({ success: true, stream: toPublicLiveDto(record) });
});

// Create / start a live stream in a channel
liveRouter.post('/live/streams', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;

  try {
    const streamKind: LiveStreamKind =
      String(req.body?.streamKind || '').trim().toLowerCase() === 'podcast' ? 'podcast' : 'video';
    const requestedCatId = String(req.body?.categoryId || '').trim();
    let targetCategory: { id: string; name: string; color?: string } | undefined;

    if (streamKind === 'podcast') {
      const pCategories = await listPodcastCategories();
      const perms = resolvePodcastPermissions(actor, pCategories);
      const found = pCategories.find((c) => c.id === requestedCatId);
      if (!found) {
        return res.status(400).json({ success: false, error: 'کانال پادکست انتخاب‌شده معتبر نیست.' });
      }
      const canBroadcastInCat =
        perms.isSuperAdmin ||
        (perms.canGoLivePodcasts && canAccessPodcastCategory(perms, found.id));
      if (!canBroadcastInCat) {
        return res.status(403).json({
          success: false,
          error: 'شما مجوز شروع پخش زنده در این کانال پادکست را ندارید.',
        });
      }
      targetCategory = { id: found.id, name: found.name, color: 'violet' };
    } else {
      const categories = await listAllCategories();
      const perms = resolveGalleryPermissions(actor, categories);
      const found = categories.find((c) => c.id === requestedCatId);
      if (!found) {
        return res.status(400).json({ success: false, error: 'کانال یا دسته‌بندی انتخاب‌شده معتبر نیست.' });
      }
      const canBroadcastInCat =
        perms.isSuperAdmin ||
        perms.canUploadVideos ||
        perms.canUploadToCategoryIds.includes(found.id);
      if (!canBroadcastInCat) {
        return res.status(403).json({
          success: false,
          error: 'شما مجوز شروع پخش زنده در این کانال را ندارید.',
        });
      }
      targetCategory = { id: found.id, name: found.name, color: found.color || 'rose' };
    }

    const title = String(req.body?.title || '').trim();
    if (!title) {
      return res.status(400).json({ success: false, error: 'عنوان پخش زنده الزامی است.' });
    }

    const { dto, broadcasterKey } = createLiveStream({
      streamKind,
      title,
      description: typeof req.body?.description === 'string' ? req.body.description : '',
      categoryId: targetCategory.id,
      categoryName: targetCategory.name,
      categoryColor: targetCategory.color || (streamKind === 'podcast' ? 'violet' : 'rose'),
      visibility: req.body?.visibility === 'internal' ? 'internal' : 'public',
      showOnHome: req.body?.showOnHome !== false,
      hostUserId: actor.userId,
      hostUsername: actor.username,
      hostFullName: actor.fullName || actor.username,
      allowChat: req.body?.allowChat !== false,
      allowLikes: req.body?.allowLikes !== false,
      allowReactions: req.body?.allowReactions !== false,
      allowedReactions: Array.isArray(req.body?.allowedReactions) ? req.body.allowedReactions : undefined,
      qualityPreset: req.body?.qualityPreset,
      deviceType: req.body?.deviceType,
      previewImageDataUrl: typeof req.body?.previewImageDataUrl === 'string' ? req.body.previewImageDataUrl : null,
    });

    broadcastLobbyEvent('live:started', dto);

    addAuditLog({
      action: streamKind === 'podcast' ? 'PODCAST_LIVE_STREAM_STARTED' : 'LIVE_STREAM_STARTED',
      username: actor.username,
      ip_address: actor.clientIp,
      details: `شروع پخش زنده ${streamKind === 'podcast' ? 'پادکست ' : ''}«${dto.title}» در کانال «${dto.categoryName}»`,
      level: 'info',
    }).catch(() => {});

    const iceCfg = getIceServersConfig(req.hostname || String(req.headers.host || ''));
    return res.status(201).json({
      success: true,
      stream: dto,
      broadcasterKey,
      iceServers: iceCfg.iceServers,
      useRelayOnly: iceCfg.useRelayOnly,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در شروع پخش زنده' });
  }
});

// Update stream metadata (title, description, chat/like/reaction/showOnHome toggles)
liveRouter.patch('/live/streams/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;

  const streamId = String(req.params.id || '').trim();
  const record = getStreamRecord(streamId);
  if (!record) {
    return res.status(404).json({ success: false, error: 'پخش زنده یافت نشد.' });
  }
  const recKind: LiveStreamKind = record.streamKind === 'podcast' ? 'podcast' : 'video';
  const { canManageAll } = await resolveKindPermissions(actor, recKind);
  if (!canManageAll && record.hostUserId !== actor.userId) {
    return res.status(403).json({ success: false, error: 'فقط میزبان یا مدیر مجاز به ویرایش این پخش است.' });
  }

  const updated = updateLiveStreamMeta(streamId, {
    title: typeof req.body?.title === 'string' ? req.body.title : undefined,
    description: typeof req.body?.description === 'string' ? req.body.description : undefined,
    allowChat: typeof req.body?.allowChat === 'boolean' ? req.body.allowChat : undefined,
    allowLikes: typeof req.body?.allowLikes === 'boolean' ? req.body.allowLikes : undefined,
    allowReactions: typeof req.body?.allowReactions === 'boolean' ? req.body.allowReactions : undefined,
    allowedReactions: Array.isArray(req.body?.allowedReactions) ? req.body.allowedReactions : undefined,
    showOnHome: typeof req.body?.showOnHome === 'boolean' ? req.body.showOnHome : undefined,
    visibility:
      req.body?.visibility === 'public' || req.body?.visibility === 'internal'
        ? req.body.visibility
        : undefined,
  });

  if (updated) {
    broadcastRoomEvent(streamId, { type: 'live:updated', stream: updated });
    broadcastLobbyEvent('live:updated', updated);
  }
  return res.json({ success: true, stream: updated });
});

// End an active live stream
liveRouter.post('/live/streams/:id/end', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;

  const streamId = String(req.params.id || '').trim();
  const record = getStreamRecord(streamId);
  if (!record) {
    return res.status(404).json({ success: false, error: 'پخش زنده یافت نشد.' });
  }
  const recKind: LiveStreamKind = record.streamKind === 'podcast' ? 'podcast' : 'video';
  const { canManageAll } = await resolveKindPermissions(actor, recKind);
  if (!canManageAll && record.hostUserId !== actor.userId) {
    return res.status(403).json({ success: false, error: 'فقط میزبان یا مدیر مجاز به پایان دادن این پخش است.' });
  }

  notifyStreamEnded(streamId);

  addAuditLog({
    action: recKind === 'podcast' ? 'PODCAST_LIVE_STREAM_ENDED' : 'LIVE_STREAM_ENDED',
    username: actor.username,
    ip_address: actor.clientIp,
    details: `پایان پخش زنده ${recKind === 'podcast' ? 'پادکست ' : ''}«${record.title}» (اوج مخاطبان: ${record.peakViewers})`,
    level: 'info',
  }).catch(() => {});

  return res.json({
    success: true,
    stream: toPublicLiveDto(record),
  });
});

// Like a live stream (HTTP fallback alongside WS)
liveRouter.post('/live/public/streams/:id/like', async (req: Request, res: Response) => {
  const actor = await resolveOptionalActor(req);
  const streamId = String(req.params.id || '').trim();
  const record = getStreamRecord(streamId);
  if (!record) {
    return res.status(404).json({ success: false, error: 'پخش زنده یافت نشد.' });
  }
  if (record.visibility === 'internal' && !actor) {
    return res.status(401).json({ success: false, error: 'احراز هویت الزامی است.' });
  }
  if (!record.allowLikes) {
    return res.status(403).json({ success: false, error: 'لایک برای این پخش غیرفعال است.' });
  }
  const likesCount = incrementStreamLike(streamId);
  if (likesCount !== null) {
    broadcastRoomEvent(streamId, { type: 'live:reaction', streamId, likesCount });
    broadcastLobbyEvent('live:updated', toPublicLiveDto(record));
  }
  return res.json({ success: true, likesCount: likesCount ?? record.likesCount });
});

// List channels the current actor can broadcast into
liveRouter.get('/live/channels', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const kind = String(req.query.kind || 'video').trim().toLowerCase() === 'podcast' ? 'podcast' : 'video';
    if (kind === 'podcast') {
      const pCategories = await listPodcastCategories();
      const perms = resolvePodcastPermissions(actor, pCategories);
      const channels = pCategories
        .filter((c) => perms.isSuperAdmin || (perms.canGoLivePodcasts && canAccessPodcastCategory(perms, c.id)))
        .map((c) => ({
          id: c.id,
          name: c.name,
          color: 'violet',
          parentId: c.parentId || null,
          visibility: c.visibility || 'public',
        }));
      return res.json({
        success: true,
        canGoLive: channels.length > 0 && (perms.isSuperAdmin || perms.canGoLivePodcasts),
        channels,
      });
    }
    const categories = await listAllCategories();
    const perms = resolveGalleryPermissions(actor, categories);
    const channels = categories
      .filter(
        (c) =>
          perms.isSuperAdmin ||
          perms.canUploadVideos ||
          perms.canUploadToCategoryIds.includes(c.id)
      )
      .map((c) => ({
        id: c.id,
        name: c.name,
        color: c.color || 'rose',
        parentId: c.parentId || null,
        visibility: c.visibility || 'public',
      }));
    return res.json({
      success: true,
      canGoLive: channels.length > 0 && (perms.isSuperAdmin || perms.canUploadVideos || perms.canUploadToCategoryIds.length > 0),
      channels,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت کانال‌های مجاز' });
  }
});

// Delete an ended live stream record
liveRouter.delete('/live/streams/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;

  const streamId = String(req.params.id || '').trim();
  const record = getStreamRecord(streamId);
  if (!record) {
    return res.status(404).json({ success: false, error: 'پخش زنده یافت نشد.' });
  }
  const recKind: LiveStreamKind = record.streamKind === 'podcast' ? 'podcast' : 'video';
  const { canManageAll } = await resolveKindPermissions(actor, recKind);
  if (!canManageAll && record.hostUserId !== actor.userId) {
    return res.status(403).json({ success: false, error: 'شما مجاز به حذف این رکورد نیستید.' });
  }
  if (record.status === 'live') {
    notifyStreamEnded(streamId);
  }
  const titleSnapshot = record.title;
  deleteLiveStreamRecord(streamId);
  broadcastLobbyDeleted(streamId);
  addAuditLog({
    action: recKind === 'podcast' ? 'PODCAST_LIVE_STREAM_DELETED' : 'LIVE_STREAM_DELETED',
    username: actor.username,
    ip_address: actor.clientIp,
    details: `حذف پخش زنده ${recKind === 'podcast' ? 'پادکست ' : ''}«${titleSnapshot}»`,
    level: 'warning',
  }).catch(() => {});
  return res.json({ success: true });
});
