import express, { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { verifyToken } from './auth';
import { addAuditLog, addMediaUploadAuditLog, findUserById, findUserByUsername, getEffectivePolicyForUser } from './db';
import { VideoGalleryActor, normalizeTags, sanitizeFolderSegment } from './galleryService';
import { parseDateRange } from './galleryAnalytics';
import { buildPodcastAnalyticsReport } from './podcastAnalytics';
import {
  PodcastCategory,
  PodcastEpisode,
  canAccessPodcastCategory,
  clearFeaturedEpisodeFromCategories,
  createPodcastCategory,
  createPodcastEpisode,
  createPodcastStreamToken,
  deletePodcastCategory,
  deletePodcastEpisodeAndFiles,
  ensurePodcastDir,
  getAudioMimeForExtension,
  getImageMimeForExtension,
  getLikedPodcastIdsForActor,
  getPodcastCategoryDescendantIds,
  getPodcastEpisodeById,
  getPodcastSettings,
  incrementPodcastMetric,
  isPodcastPubliclyAccessible,
  listPodcastAnalyticsEventsInRange,
  listPodcastCategories,
  listPodcastEpisodes,
  recordPodcastListenSeconds,
  resolvePodcastPermissions,
  resolvePodcastSafeFile,
  sanitizeAudioExtension,
  sanitizePublicPodcastSettings,
  savePodcastCoverFromDataUrl,
  serializePodcastEpisodeDto,
  setPodcastCategoryFeaturedEpisode,
  testStoragePath,
  togglePodcastLike,
  updatePodcastCategory,
  updatePodcastEpisode,
  updatePodcastSettings,
  ALLOWED_PODCAST_REPORT_REASONS,
  ALLOWED_PODCAST_REPORT_STATUSES,
  PodcastReportReason,
  PodcastReportStatus,
  createPodcastReport,
  deletePodcastReport,
  getPodcastReportById,
  listAllPodcastReports,
  updatePodcastReport,
  verifyPodcastStreamToken,
} from './podcastService';

export const podcastRouter = Router();

function extractClientIp(req: Request): string {
  const raw =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    '127.0.0.1';
  return raw.replace(/^::ffff:/, '') || '127.0.0.1';
}

async function resolveOptionalActor(req: Request): Promise<VideoGalleryActor | null> {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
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
    cleanRole.includes('مدیر ارشد');

  return {
    userId: String(userRecord?.id || payload.userId || cleanUsername),
    username: String(userRecord?.username || payload.username || 'user'),
    fullName: String(userRecord?.fullName || payload.fullName || userRecord?.username || payload.username || 'User'),
    role: String(userRecord?.role || payload.role || 'viewer'),
    groupIds: Array.isArray((userRecord as any)?.groupIds) ? (userRecord as any).groupIds : [],
    isSuperAdmin,
    policy: effectivePolicy || {},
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

// =========================================================
// PUBLIC PODCAST ENDPOINTS
// =========================================================

podcastRouter.get('/podcasts/public/bootstrap', async (req: Request, res: Response) => {
  try {
    const [settings, categories, episodes, actor] = await Promise.all([
      getPodcastSettings(),
      listPodcastCategories(),
      listPodcastEpisodes(),
      resolveOptionalActor(req),
    ]);
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const isCatPublic = (cat: PodcastCategory) => {
      const seen = new Set<string>();
      let curr: PodcastCategory | undefined = cat;
      while (curr && !seen.has(curr.id)) {
        seen.add(curr.id);
        if (curr.visibility === 'internal') return false;
        curr = curr.parentId ? catMap.get(curr.parentId) : undefined;
      }
      return true;
    };
    const visibleCategories = actor ? categories : categories.filter(isCatPublic);
    const visibleEpisodes = actor
      ? episodes.filter((ep) => ep.status === 'published' && ep.visibility !== 'private' && Boolean(ep.filePath))
      : episodes.filter((ep) => isPodcastPubliclyAccessible(ep, catMap));

    const directCounts = new Map<string, number>();
    const tagCounts = new Map<string, number>();
    for (const ep of visibleEpisodes) {
      if (ep.categoryId) directCounts.set(ep.categoryId, (directCounts.get(ep.categoryId) || 0) + 1);
      for (const tag of ep.tags) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }

    const featured = visibleEpisodes.find((e) => e.featured) || visibleEpisodes[0] || null;

    const likedEpisodeIds = actor ? await getLikedPodcastIdsForActor(`u:${actor.userId}`) : [];

    return res.json({
      success: true,
      settings: sanitizePublicPodcastSettings(settings),
      categories: visibleCategories.map((c) => {
        const descIds = getPodcastCategoryDescendantIds(c.id, visibleCategories);
        const totalInBranch =
          (directCounts.get(c.id) || 0) + descIds.reduce((sum, id) => sum + (directCounts.get(id) || 0), 0);
        return {
          ...c,
          coverUrl: c.coverPath ? `/api/podcasts/category-cover/${encodeURIComponent(c.id)}` : '',
          episodeCount: totalInBranch,
        };
      }),
      featuredEpisode: featured
        ? serializePodcastEpisodeDto(featured, catMap, {
            streamToken: actor ? createPodcastStreamToken(featured.id, actor.userId) : undefined,
          })
        : null,
      popularTags: Array.from(tagCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([tag, count]) => ({ tag, count })),
      totalEpisodes: visibleEpisodes.length,
      likedEpisodeIds,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت اطلاعات پادکست‌ها' });
  }
});

podcastRouter.get('/podcasts/public/episodes', async (req: Request, res: Response) => {
  try {
    const [categories, episodes, actor] = await Promise.all([
      listPodcastCategories(),
      listPodcastEpisodes(),
      resolveOptionalActor(req),
    ]);
    const catMap = new Map(categories.map((c) => [c.id, c]));
    let list = actor
      ? episodes.filter((ep) => ep.status === 'published' && ep.visibility !== 'private' && Boolean(ep.filePath))
      : episodes.filter((ep) => isPodcastPubliclyAccessible(ep, catMap));

    const categoryId = String(req.query.categoryId || '').trim();
    const tag = String(req.query.tag || '').trim().toLowerCase();
    const search = String(req.query.search || '').trim().toLowerCase();
    const sort = String(req.query.sort || 'newest').trim().toLowerCase();

    if (categoryId && categoryId !== 'all') {
      const branch = new Set<string>([categoryId, ...getPodcastCategoryDescendantIds(categoryId, categories)]);
      list = list.filter((ep) => ep.categoryId !== null && branch.has(ep.categoryId));
    }
    if (tag) {
      list = list.filter((ep) => ep.tags.some((t) => t.toLowerCase() === tag));
    }
    if (search) {
      list = list.filter((ep) => {
        const catName = ep.categoryId ? catMap.get(ep.categoryId)?.name || '' : '';
        return (
          ep.title.toLowerCase().includes(search) ||
          ep.description.toLowerCase().includes(search) ||
          ep.hostName.toLowerCase().includes(search) ||
          catName.toLowerCase().includes(search) ||
          ep.tags.some((t) => t.toLowerCase().includes(search))
        );
      });
    }

    if (sort === 'popular') {
      list.sort((a, b) => b.playsCount - a.playsCount || b.likesCount - a.likesCount);
    } else if (sort === 'duration') {
      list.sort((a, b) => b.durationSeconds - a.durationSeconds);
    } else {
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }

    return res.json({
      success: true,
      episodes: list.map((ep) =>
        serializePodcastEpisodeDto(ep, catMap, {
          streamToken: actor ? createPodcastStreamToken(ep.id, actor.userId) : undefined,
        })
      ),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت فهرست پادکست‌ها' });
  }
});

podcastRouter.get('/podcasts/public/episodes/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    const [episode, categories, actor] = await Promise.all([
      getPodcastEpisodeById(id),
      listPodcastCategories(),
      resolveOptionalActor(req),
    ]);
    if (!episode) return res.status(404).json({ success: false, error: 'پادکست یافت نشد.' });
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const canSee = actor
      ? actor.isSuperAdmin ||
        episode.uploadedBy === actor.userId ||
        (episode.status === 'published' && episode.visibility !== 'private')
      : isPodcastPubliclyAccessible(episode, catMap);
    if (!canSee) return res.status(403).json({ success: false, error: 'دسترسی به این پادکست مجاز نیست.' });

    return res.json({
      success: true,
      episode: serializePodcastEpisodeDto(episode, catMap, {
        streamToken: actor ? createPodcastStreamToken(episode.id, actor.userId) : undefined,
      }),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت پادکست' });
  }
});

podcastRouter.post('/podcasts/public/episodes/:id/play', async (req: Request, res: Response) => {
  try {
    const playsCount = await incrementPodcastMetric(String(req.params.id || '').trim(), 'plays');
    return res.json({ success: true, playsCount });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در ثبت پخش' });
  }
});

podcastRouter.post('/podcasts/public/episodes/:id/like', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    const actor = await resolveOptionalActor(req);
    const rawClientId = String(req.body?.clientId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
    const actorKey = actor
      ? `u:${actor.userId}`
      : rawClientId
      ? `anon:${rawClientId}`
      : `ip:${extractClientIp(req)}`;
    const rawAction = String(req.body?.action || 'toggle').toLowerCase();
    const action: 'like' | 'unlike' | 'toggle' =
      rawAction === 'like' ? 'like' : rawAction === 'unlike' ? 'unlike' : 'toggle';
    const result = await togglePodcastLike(id, actorKey, action);
    return res.json({ success: true, likesCount: result.likesCount, liked: result.liked });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در ثبت لایک' });
  }
});

podcastRouter.post('/podcasts/public/episodes/:id/share', async (req: Request, res: Response) => {
  try {
    const ep = await getPodcastEpisodeById(String(req.params.id || '').trim());
    if (!ep || ep.allowShare === false) {
      return res.status(403).json({ success: false, error: 'اشتراک‌گذاری این پادکست غیرفعال است.' });
    }
    const sharesCount = await incrementPodcastMetric(ep.id, 'shares');
    return res.json({ success: true, sharesCount });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در ثبت اشتراک‌گذاری' });
  }
});

podcastRouter.post(
  '/podcasts/public/episodes/:id/listen',
  express.text({ type: ['text/plain', 'application/octet-stream'], limit: '4kb' }),
  async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      let payload: any = req.body;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          payload = {};
        }
      }
      const delta = Number(payload?.seconds || 0);
      if (Number.isFinite(delta) && delta >= 1) {
        await recordPodcastListenSeconds(id, delta);
      }
      return res.json({ success: true });
    } catch {
      return res.json({ success: false });
    }
  }
);

// =========================================================
// MEDIA STREAMING, COVERS & DOWNLOAD
// =========================================================

async function authorizeEpisodeMedia(req: Request, episode: PodcastEpisode, categories: PodcastCategory[]): Promise<boolean> {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  if (isPodcastPubliclyAccessible(episode, catMap)) return true;
  const st = String(req.query.st || '').trim();
  if (st && verifyPodcastStreamToken(st, episode.id)) return true;
  const actor = await resolveOptionalActor(req);
  if (!actor) return false;
  if (actor.isSuperAdmin || episode.uploadedBy === actor.userId) return true;
  if (episode.visibility === 'internal' && episode.status === 'published') return true;
  return false;
}

podcastRouter.get('/podcasts/stream/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    const [episode, categories, settings] = await Promise.all([
      getPodcastEpisodeById(id),
      listPodcastCategories(),
      getPodcastSettings(),
    ]);
    if (!episode) return res.status(404).send('Podcast not found');
    const allowed = await authorizeEpisodeMedia(req, episode, categories);
    if (!allowed) return res.status(403).send('Forbidden');

    const safeFile = await resolvePodcastSafeFile(episode.filePath, settings.storagePath);
    if (!safeFile) return res.status(404).send('Audio file missing');

    const stat = await fs.promises.stat(safeFile);
    const total = stat.size;
    const contentType = episode.mimeType || getAudioMimeForExtension(episode.extension);
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', episode.visibility === 'public' ? 'public, max-age=3600' : 'private, max-age=300');

    if (range) {
      const m = range.match(/bytes=(\d*)-(\d*)/);
      if (!m) return res.status(416).end();
      const start = m[1] ? parseInt(m[1], 10) : 0;
      const end = m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
      if (isNaN(start) || isNaN(end) || start > end || start >= total) {
        res.setHeader('Content-Range', `bytes */${total}`);
        return res.status(416).end();
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(safeFile, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(safeFile).pipe(res);
  } catch (err: any) {
    return res.status(500).send(err?.message || 'Stream error');
  }
});

podcastRouter.get('/podcasts/cover/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    const [episode, categories, settings] = await Promise.all([
      getPodcastEpisodeById(id),
      listPodcastCategories(),
      getPodcastSettings(),
    ]);
    if (!episode) return res.status(404).end();
    const cat = episode.categoryId ? categories.find((c) => c.id === episode.categoryId) : undefined;
    const rawCover = episode.coverPath || cat?.coverPath || '';
    const safeCover = await resolvePodcastSafeFile(rawCover, settings.storagePath);
    if (!safeCover) return res.status(404).end();
    const ext = path.extname(safeCover).replace(/^\./, '');
    res.setHeader('Content-Type', getImageMimeForExtension(ext));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    fs.createReadStream(safeCover).pipe(res);
  } catch {
    return res.status(404).end();
  }
});

podcastRouter.get('/podcasts/category-cover/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    const [categories, settings] = await Promise.all([listPodcastCategories(), getPodcastSettings()]);
    const cat = categories.find((c) => c.id === id);
    if (!cat || !cat.coverPath) return res.status(404).end();
    const safeCover = await resolvePodcastSafeFile(cat.coverPath, settings.storagePath);
    if (!safeCover) return res.status(404).end();
    const ext = path.extname(safeCover).replace(/^\./, '');
    res.setHeader('Content-Type', getImageMimeForExtension(ext));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    fs.createReadStream(safeCover).pipe(res);
  } catch {
    return res.status(404).end();
  }
});

podcastRouter.get('/podcasts/download/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    const [episode, categories, settings, actor] = await Promise.all([
      getPodcastEpisodeById(id),
      listPodcastCategories(),
      getPodcastSettings(),
      resolveOptionalActor(req),
    ]);
    if (!episode) return res.status(404).send('Not found');
    const allowed = await authorizeEpisodeMedia(req, episode, categories);
    if (!allowed) return res.status(403).send('Forbidden');
    if (!episode.allowDownload) return res.status(403).send('Download disabled for this episode');
    if (!actor && !settings.allowAnonymousDownload) {
      return res.status(401).send('Sign in required to download');
    }
    const safeFile = await resolvePodcastSafeFile(episode.filePath, settings.storagePath);
    if (!safeFile) return res.status(404).send('File missing');

    void incrementPodcastMetric(episode.id, 'downloads').catch(() => {});
    const safeName = (episode.originalFilename || `${sanitizeFolderSegment(episode.title, 'podcast')}.${episode.extension}`)
      .replace(/["\r\n]/g, '');
    res.setHeader('Content-Type', episode.mimeType || getAudioMimeForExtension(episode.extension));
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`);
    fs.createReadStream(safeFile).pipe(res);
  } catch (err: any) {
    return res.status(500).send(err?.message || 'Download failed');
  }
});

// =========================================================
// ADMIN MANAGEMENT & RBAC ENDPOINTS
// =========================================================

podcastRouter.get('/podcasts/admin/permissions', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listPodcastCategories();
  return res.json({ success: true, permissions: resolvePodcastPermissions(actor, categories) });
});

function mapPodcastCategoryWithPerms(
  c: PodcastCategory,
  perms: ReturnType<typeof resolvePodcastPermissions>
) {
  const isGlobalCatAdmin = perms.isSuperAdmin || perms.canManageCategories;
  const isOwned = perms.ownedCategoryIds.includes(c.id);
  const inScope = canAccessPodcastCategory(perms, c.id);
  const hasAccess = isGlobalCatAdmin || isOwned || inScope;
  return {
    ...c,
    coverUrl: c.coverPath ? `/api/podcasts/category-cover/${encodeURIComponent(c.id)}` : '',
    hasAccess,
    isOwned,
    canUpload: perms.isSuperAdmin || isOwned || (perms.canUploadPodcasts && inScope),
    canCreateSubcategory:
      isGlobalCatAdmin ||
      isOwned ||
      (perms.canUploadPodcasts && inScope) ||
      (perms.canEditPodcasts && inScope),
    canEdit: isGlobalCatAdmin || isOwned,
    canDelete: isGlobalCatAdmin || isOwned,
  };
}

podcastRouter.get('/podcasts/admin/episodes', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [categories, episodes] = await Promise.all([listPodcastCategories(), listPodcastEpisodes()]);
    const perms = resolvePodcastPermissions(actor, categories);
    const hasAnyPodcastAdminPerm =
      perms.isSuperAdmin ||
      perms.canViewPodcasts ||
      perms.canUploadPodcasts ||
      perms.canEditPodcasts ||
      perms.canDeletePodcasts ||
      perms.canCreateCategories ||
      perms.canManageCategories;
    if (!hasAnyPodcastAdminPerm) {
      return res.status(403).json({ success: false, error: 'دسترسی به بخش پادکست‌ها ندارید.' });
    }
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const scoped = episodes.filter((ep) => {
      if (perms.isSuperAdmin) return true;
      if (ep.visibility === 'private' && ep.uploadedBy !== actor.userId) return false;
      return canAccessPodcastCategory(perms, ep.categoryId) || ep.uploadedBy === actor.userId;
    });

    return res.json({
      success: true,
      permissions: perms,
      categories: categories
        .map((c) => mapPodcastCategoryWithPerms(c, perms))
        .filter((c) => c.hasAccess),
      episodes: scoped.map((ep) => {
        const isOwner = ep.uploadedBy === actor.userId;
        const isOwnedCat = Boolean(ep.categoryId && perms.ownedCategoryIds.includes(ep.categoryId));
        const inScope = canAccessPodcastCategory(perms, ep.categoryId);
        return {
          ...serializePodcastEpisodeDto(ep, catMap, {
            streamToken: createPodcastStreamToken(ep.id, actor.userId),
          }),
          canEdit: perms.isSuperAdmin || isOwner || isOwnedCat || (perms.canEditPodcasts && inScope),
          canDelete: perms.isSuperAdmin || isOwner || isOwnedCat || (perms.canDeletePodcasts && inScope),
        };
      }),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت لیست پادکست‌ها' });
  }
});

podcastRouter.post('/podcasts/admin/episodes/init', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [categories, settings] = await Promise.all([listPodcastCategories(), getPodcastSettings()]);
    const perms = resolvePodcastPermissions(actor, categories);
    const body = req.body || {};
    const title = String(body.title || '').trim().slice(0, 260);
    if (!title) return res.status(400).json({ success: false, error: 'عنوان پادکست الزامی است.' });
    const categoryId = body.categoryId ? String(body.categoryId).trim() : null;
    const isOwnedCat = Boolean(categoryId && perms.ownedCategoryIds.includes(categoryId));
    if (!perms.isSuperAdmin && !isOwnedCat && !perms.canUploadPodcasts) {
      return res.status(403).json({ success: false, error: 'مجوز آپلود پادکست ندارید.' });
    }
    if (!perms.isSuperAdmin && !categoryId) {
      return res.status(403).json({ success: false, error: 'انتخاب یکی از کانال‌های مجاز برای آپلود پادکست الزامی است.' });
    }
    if (categoryId && !isOwnedCat && !canAccessPodcastCategory(perms, categoryId)) {
      return res.status(403).json({ success: false, error: 'دسترسی به کانال انتخاب‌شده ندارید.' });
    }
    const originalFilename = String(body.originalFilename || 'episode.mp3').trim();
    const rawExt = sanitizeAudioExtension(path.extname(originalFilename) || body.extension || 'mp3');
    if (!settings.allowedExtensions.includes(rawExt)) {
      return res.status(400).json({
        success: false,
        error: `فرمت .${rawExt} مجاز نیست. فرمت‌های مجاز: ${settings.allowedExtensions.join(', ')}`,
      });
    }
    const fileSize = Number(body.fileSize || 0);
    if (fileSize > settings.maxFileSizeMb * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        error: `حجم فایل از سقف مجاز (${settings.maxFileSizeMb} مگابایت) بیشتر است.`,
      });
    }

    const id = `pod-${crypto.randomBytes(6).toString('hex')}`;
    let coverPath = '';
    let initCoverSize = 0;
    if (body.coverDataUrl && typeof body.coverDataUrl === 'string' && body.coverDataUrl.startsWith('data:image/')) {
      const saved = await savePodcastCoverFromDataUrl(settings.storagePath, id, body.coverDataUrl, 'ep');
      coverPath = saved.coverPath;
      initCoverSize = await fs.promises.stat(saved.coverPath).then((s) => s.size).catch(() => 0);
    }

    const now = new Date().toISOString();
    const episode: PodcastEpisode = {
      id,
      title,
      description: String(body.description || '').trim().slice(0, 4000),
      hostName: String(body.hostName || '').trim().slice(0, 160),
      episodeNumber:
        body.episodeNumber !== undefined && String(body.episodeNumber).trim() !== ''
          ? Math.max(1, Math.round(Number(body.episodeNumber) || 1))
          : null,
      seasonNumber:
        body.seasonNumber !== undefined && String(body.seasonNumber).trim() !== ''
          ? Math.max(1, Math.round(Number(body.seasonNumber) || 1))
          : null,
      categoryId,
      tags: normalizeTags(body.tags),
      filePath: '',
      coverPath,
      originalFilename,
      fileSize,
      mimeType: getAudioMimeForExtension(rawExt),
      extension: rawExt,
      durationSeconds: Math.max(0, Math.round(Number(body.durationSeconds) || 0)),
      status: body.status === 'draft' ? 'draft' : 'published',
      visibility:
        body.visibility === 'internal' ? 'internal' : body.visibility === 'private' ? 'private' : 'public',
      featured: perms.canFeatureHome ? Boolean(body.featured) : false,
      allowDownload: body.allowDownload !== false,
      allowShare: body.allowShare !== false,
      playsCount: 0,
      likesCount: 0,
      sharesCount: 0,
      downloadsCount: 0,
      listenSecondsTotal: 0,
      uploadedBy: actor.userId,
      uploadedByName: actor.fullName,
      uploadedByUsername: actor.username,
      createdAt: now,
      updatedAt: now,
    };
    await createPodcastEpisode(episode);
    if (coverPath) {
      const coverExt = path.extname(coverPath).replace(/^\./, '').toLowerCase() || 'jpg';
      await addMediaUploadAuditLog({
        mediaType: 'podcast_cover',
        action: 'uploaded',
        mediaId: episode.id,
        mediaTitle: episode.title,
        categoryId: categoryId || null,
        categoryName: categoryId ? categories.find((c) => c.id === categoryId)?.name || '' : '',
        fileName: path.basename(coverPath),
        extension: coverExt,
        mimeType: coverExt === 'png' ? 'image/png' : coverExt === 'webp' ? 'image/webp' : 'image/jpeg',
        fileSizeBytes: initCoverSize,
        status: 'success',
        visibility: episode.visibility || 'public',
        uploadedBy: actor.username,
        userId: actor.userId,
        userRole: actor.role,
        clientIp: actor.clientIp,
        userAgent: String(req.headers['user-agent'] || ''),
      }).catch(() => {});
    }
    const canSetCategoryFeatured =
      Boolean(categoryId) &&
      (perms.isSuperAdmin ||
        isOwnedCat ||
        perms.canManageCategories ||
        (perms.canEditPodcasts && canAccessPodcastCategory(perms, categoryId)));
    if (body.categoryFeatured && categoryId && canSetCategoryFeatured) {
      await setPodcastCategoryFeaturedEpisode(categoryId, episode.id);
    }
    const refreshedCats = body.categoryFeatured && categoryId && canSetCategoryFeatured ? await listPodcastCategories() : categories;
    const catMap = new Map(refreshedCats.map((c) => [c.id, c]));
    return res.json({
      success: true,
      episode: serializePodcastEpisodeDto(episode, catMap, {
        streamToken: createPodcastStreamToken(episode.id, actor.userId),
      }),
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ایجاد پادکست' });
  }
});

podcastRouter.put('/podcasts/admin/episodes/:id/audio', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const id = String(req.params.id || '').trim();
    const [episode, categories, settings] = await Promise.all([
      getPodcastEpisodeById(id),
      listPodcastCategories(),
      getPodcastSettings(),
    ]);
    if (!episode) return res.status(404).json({ success: false, error: 'پادکست یافت نشد.' });
    const perms = resolvePodcastPermissions(actor, categories);
    const isOwnedCat = Boolean(episode.categoryId && perms.ownedCategoryIds.includes(episode.categoryId));
    if (
      !perms.isSuperAdmin &&
      !isOwnedCat &&
      episode.uploadedBy !== actor.userId &&
      !(perms.canUploadPodcasts && canAccessPodcastCategory(perms, episode.categoryId))
    ) {
      return res.status(403).json({ success: false, error: 'مجوز بارگذاری فایل صوتی ندارید.' });
    }

    const cat = episode.categoryId ? categories.find((c) => c.id === episode.categoryId) : undefined;
    const subDir = cat ? sanitizeFolderSegment(cat.slug || cat.name, 'show') : 'general';
    const targetDir = path.resolve(settings.storagePath, subDir);
    await ensurePodcastDir(targetDir);
    const ext = sanitizeAudioExtension(episode.extension || 'mp3');
    const finalPath = path.resolve(targetDir, `${episode.id}.${ext}`);
    const tmpPath = `${finalPath}.upload`;

    const maxBytes = settings.maxFileSizeMb * 1024 * 1024;
    let received = 0;

    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(tmpPath);
      req.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (received > maxBytes) {
          req.destroy();
          ws.destroy();
          fs.promises.unlink(tmpPath).catch(() => {});
          reject(new Error(`حجم فایل از سقف مجاز (${settings.maxFileSizeMb} مگابایت) بیشتر است.`));
        }
      });
      req.on('error', (err) => {
        ws.destroy();
        fs.promises.unlink(tmpPath).catch(() => {});
        reject(err);
      });
      ws.on('error', (err) => {
        fs.promises.unlink(tmpPath).catch(() => {});
        reject(err);
      });
      ws.on('finish', () => resolve());
      req.pipe(ws);
    });

    await fs.promises.rename(tmpPath, finalPath);
    const updated = await updatePodcastEpisode(episode.id, {
      filePath: finalPath,
      fileSize: received,
      mimeType: getAudioMimeForExtension(ext),
    });

    const catName = cat?.name || '';
    const userAgent = String(req.headers['user-agent'] || '');

    await addAuditLog({
      userName: actor.username,
      userRole: actor.role,
      category: 'podcasts',
      action: 'PODCAST_UPLOADED',
      target: episode.title,
      status: 'success',
      ipAddress: actor.clientIp,
      userAgent,
      details: `آپلود فایل صوتی پادکست «${episode.title}» (${Math.round(received / 1024)} KB)`,
    }).catch(() => {});

    await addMediaUploadAuditLog({
      mediaType: 'podcast',
      action: episode.filePath ? 'replaced' : 'uploaded',
      mediaId: episode.id,
      mediaTitle: episode.title,
      categoryId: episode.categoryId || null,
      categoryName: catName,
      fileName: episode.originalFilename || `${episode.id}.${ext}`,
      extension: ext,
      mimeType: getAudioMimeForExtension(ext),
      fileSizeBytes: received,
      status: episode.status || 'published',
      visibility: episode.visibility || 'public',
      uploadedBy: actor.username,
      userId: actor.userId,
      userRole: actor.role,
      clientIp: actor.clientIp,
      userAgent,
    }).catch(() => {});

    const catMap = new Map(categories.map((c) => [c.id, c]));
    return res.json({
      success: true,
      episode: updated
        ? serializePodcastEpisodeDto(updated, catMap, {
            streamToken: createPodcastStreamToken(updated.id, actor.userId),
          })
        : null,
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در آپلود فایل صوتی' });
  }
});

podcastRouter.post('/podcasts/admin/episodes/:id/cover', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const id = String(req.params.id || '').trim();
    const [episode, categories, settings] = await Promise.all([
      getPodcastEpisodeById(id),
      listPodcastCategories(),
      getPodcastSettings(),
    ]);
    if (!episode) return res.status(404).json({ success: false, error: 'پادکست یافت نشد.' });
    const perms = resolvePodcastPermissions(actor, categories);
    const isOwnedCat = Boolean(episode.categoryId && perms.ownedCategoryIds.includes(episode.categoryId));
    if (
      !perms.isSuperAdmin &&
      !isOwnedCat &&
      episode.uploadedBy !== actor.userId &&
      !((perms.canEditPodcasts || perms.canUploadPodcasts) && canAccessPodcastCategory(perms, episode.categoryId))
    ) {
      return res.status(403).json({ success: false, error: 'مجوز تغییر کاور پادکست ندارید.' });
    }
    const dataUrl = String(req.body?.coverDataUrl || '');
    const hadPreviousCover = Boolean(episode.coverPath);
    const saved = await savePodcastCoverFromDataUrl(settings.storagePath, episode.id, dataUrl, 'ep');
    if (episode.coverPath && episode.coverPath !== saved.coverPath) {
      await fs.promises.unlink(episode.coverPath).catch(() => {});
    }
    const updated = await updatePodcastEpisode(episode.id, { coverPath: saved.coverPath });
    const coverSize = await fs.promises.stat(saved.coverPath).then((s) => s.size).catch(() => 0);
    const coverExt = path.extname(saved.coverPath).replace(/^\./, '').toLowerCase() || 'jpg';
    const catMap = new Map(categories.map((c) => [c.id, c]));
    await addMediaUploadAuditLog({
      mediaType: 'podcast_cover',
      action: hadPreviousCover ? 'replaced' : 'uploaded',
      mediaId: episode.id,
      mediaTitle: episode.title,
      categoryId: episode.categoryId || null,
      categoryName: episode.categoryId ? catMap.get(episode.categoryId)?.name || '' : '',
      fileName: path.basename(saved.coverPath),
      extension: coverExt,
      mimeType: coverExt === 'png' ? 'image/png' : coverExt === 'webp' ? 'image/webp' : 'image/jpeg',
      fileSizeBytes: coverSize,
      status: 'success',
      visibility: episode.visibility || 'public',
      uploadedBy: actor.username,
      userId: actor.userId,
      userRole: actor.role,
      clientIp: actor.clientIp,
      userAgent: String(req.headers['user-agent'] || ''),
    }).catch(() => {});
    return res.json({
      success: true,
      episode: updated
        ? serializePodcastEpisodeDto(updated, catMap, {
            streamToken: createPodcastStreamToken(updated.id, actor.userId),
          })
        : null,
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ذخیره کاور' });
  }
});

podcastRouter.put('/podcasts/admin/episodes/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const id = String(req.params.id || '').trim();
    const [episode, categories] = await Promise.all([getPodcastEpisodeById(id), listPodcastCategories()]);
    if (!episode) return res.status(404).json({ success: false, error: 'پادکست یافت نشد.' });
    const perms = resolvePodcastPermissions(actor, categories);
    const isOwnedCat = Boolean(episode.categoryId && perms.ownedCategoryIds.includes(episode.categoryId));
    if (
      !perms.isSuperAdmin &&
      !isOwnedCat &&
      episode.uploadedBy !== actor.userId &&
      !(perms.canEditPodcasts && canAccessPodcastCategory(perms, episode.categoryId))
    ) {
      return res.status(403).json({ success: false, error: 'مجوز ویرایش این پادکست ندارید.' });
    }
    const body = req.body || {};
    if (body.categoryId !== undefined) {
      const nextCategoryId = body.categoryId ? String(body.categoryId).trim() : null;
      if (!perms.isSuperAdmin && nextCategoryId !== episode.categoryId) {
        if (!nextCategoryId) {
          return res.status(403).json({ success: false, error: 'انتقال پادکست به بخش عمومی بدون کانال مجاز نیست.' });
        }
        const canTargetOwned = perms.ownedCategoryIds.includes(nextCategoryId);
        const canTargetInScope =
          (perms.canUploadPodcasts || perms.canEditPodcasts) &&
          canAccessPodcastCategory(perms, nextCategoryId);
        if (!canTargetOwned && !canTargetInScope) {
          return res.status(403).json({ success: false, error: 'دسترسی به کانال انتخاب‌شده ندارید.' });
        }
      }
    }
    const updated = await updatePodcastEpisode(id, {
      title: body.title,
      description: body.description,
      hostName: body.hostName,
      episodeNumber: body.episodeNumber,
      seasonNumber: body.seasonNumber,
      categoryId: body.categoryId,
      tags: body.tags,
      durationSeconds: body.durationSeconds,
      status: body.status,
      visibility: body.visibility,
      featured: perms.canFeatureHome ? body.featured : undefined,
      allowDownload: body.allowDownload,
      allowShare: body.allowShare,
    });

    // Clear featured link from old category if episode moved to another category
    if (updated && body.categoryId !== undefined && updated.categoryId !== episode.categoryId) {
      await clearFeaturedEpisodeFromCategories(updated.id);
    }

    // Handle per-channel featured episode selection (max 1 featured episode per channel)
    if (updated && body.categoryFeatured !== undefined && updated.categoryId) {
      if (!canAccessPodcastCategory(perms, updated.categoryId) && updated.uploadedBy !== actor.userId) {
        return res.status(403).json({ success: false, error: 'دسترسی به این کانال را ندارید.' });
      }
      const wantsCatFeatured = Boolean(body.categoryFeatured);
      if (wantsCatFeatured) {
        await setPodcastCategoryFeaturedEpisode(updated.categoryId, updated.id);
      } else {
        const currentCat = categories.find((c) => c.id === updated.categoryId);
        if (currentCat?.featuredEpisodeId === updated.id) {
          await setPodcastCategoryFeaturedEpisode(updated.categoryId, null);
        }
      }
    }

    const refreshedCats = await listPodcastCategories();
    const catMap = new Map(refreshedCats.map((c) => [c.id, c]));
    return res.json({
      success: true,
      episode: updated
        ? serializePodcastEpisodeDto(updated, catMap, {
            streamToken: createPodcastStreamToken(updated.id, actor.userId),
          })
        : null,
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ویرایش پادکست' });
  }
});

podcastRouter.delete('/podcasts/admin/episodes/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const id = String(req.params.id || '').trim();
    const [episode, categories] = await Promise.all([getPodcastEpisodeById(id), listPodcastCategories()]);
    if (!episode) return res.status(404).json({ success: false, error: 'پادکست یافت نشد.' });
    const perms = resolvePodcastPermissions(actor, categories);
    const isOwnedCat = Boolean(episode.categoryId && perms.ownedCategoryIds.includes(episode.categoryId));
    if (
      !perms.isSuperAdmin &&
      !isOwnedCat &&
      episode.uploadedBy !== actor.userId &&
      !(perms.canDeletePodcasts && canAccessPodcastCategory(perms, episode.categoryId))
    ) {
      return res.status(403).json({ success: false, error: 'مجوز حذف این پادکست ندارید.' });
    }
    await deletePodcastEpisodeAndFiles(id);
    await addAuditLog({
      userName: actor.username,
      userRole: actor.role,
      category: 'podcasts',
      action: 'PODCAST_DELETED',
      target: episode.title,
      status: 'success',
      ipAddress: actor.clientIp,
      userAgent: String(req.headers['user-agent'] || ''),
      details: `حذف پادکست «${episode.title}»`,
    }).catch(() => {});
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در حذف پادکست' });
  }
});

// Categories (Shows)
podcastRouter.get('/podcasts/admin/categories', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listPodcastCategories();
  const perms = resolvePodcastPermissions(actor, categories);
  const mapped = categories
    .map((c) => mapPodcastCategoryWithPerms(c, perms))
    .filter((c) => c.hasAccess);
  return res.json({
    success: true,
    permissions: perms,
    categories: mapped,
  });
});

podcastRouter.post('/podcasts/admin/categories', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const categories = await listPodcastCategories();
    const perms = resolvePodcastPermissions(actor, categories);
    const isGlobalCatAdmin = perms.isSuperAdmin || perms.canManageCategories;
    const requestedParentId = req.body?.parentId ? String(req.body.parentId).trim() : null;
    if (!isGlobalCatAdmin) {
      const canCreateRoot = !requestedParentId && perms.canCreateCategories;
      const inParentScope = Boolean(requestedParentId && canAccessPodcastCategory(perms, requestedParentId));
      const canCreateSub = Boolean(
        requestedParentId &&
          (perms.ownedCategoryIds.includes(requestedParentId) ||
            ((perms.canUploadPodcasts || perms.canEditPodcasts) && inParentScope))
      );
      if (!canCreateRoot && !canCreateSub) {
        return res.status(403).json({ success: false, error: 'مجوز ایجاد کانال پادکست در این بخش را ندارید.' });
      }
    }
    let created = await createPodcastCategory(req.body || {}, actor);
    if (req.body?.coverDataUrl && typeof req.body.coverDataUrl === 'string' && req.body.coverDataUrl.startsWith('data:image/')) {
      const settings = await getPodcastSettings();
      const saved = await savePodcastCoverFromDataUrl(settings.storagePath, created.id, req.body.coverDataUrl, 'cat');
      created = await updatePodcastCategory(created.id, { coverPath: saved.coverPath }, actor);
      const coverSize = await fs.promises.stat(saved.coverPath).then((s) => s.size).catch(() => 0);
      const coverExt = path.extname(saved.coverPath).replace(/^\./, '').toLowerCase() || 'jpg';
      await addMediaUploadAuditLog({
        mediaType: 'channel_cover',
        action: 'uploaded',
        mediaId: created.id,
        mediaTitle: created.name,
        categoryId: created.id,
        categoryName: created.name,
        fileName: path.basename(saved.coverPath),
        extension: coverExt,
        mimeType: coverExt === 'png' ? 'image/png' : coverExt === 'webp' ? 'image/webp' : 'image/jpeg',
        fileSizeBytes: coverSize,
        status: 'success',
        visibility: 'public',
        uploadedBy: actor.username,
        userId: actor.userId,
        userRole: actor.role,
        clientIp: actor.clientIp,
        userAgent: String(req.headers['user-agent'] || ''),
      }).catch(() => {});
    }
    return res.json({
      success: true,
      category: {
        ...created,
        coverUrl: created.coverPath ? `/api/podcasts/category-cover/${encodeURIComponent(created.id)}` : '',
      },
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ایجاد کانال' });
  }
});

podcastRouter.put('/podcasts/admin/categories/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const id = String(req.params.id || '').trim();
    const categories = await listPodcastCategories();
    const perms = resolvePodcastPermissions(actor, categories);
    const isGlobalCatAdmin = perms.isSuperAdmin || perms.canManageCategories;
    const isOwned = perms.ownedCategoryIds.includes(id);
    if (!isGlobalCatAdmin && !isOwned) {
      return res.status(403).json({ success: false, error: 'مجوز ویرایش این کانال پادکست ندارید.' });
    }
    const patch: Partial<PodcastCategory> = { ...(req.body || {}) };
    if (!isGlobalCatAdmin) {
      delete patch.parentId;
    }
    const existingCat = categories.find((c) => c.id === id);
    if (req.body?.coverDataUrl && typeof req.body.coverDataUrl === 'string' && req.body.coverDataUrl.startsWith('data:image/')) {
      const settings = await getPodcastSettings();
      const saved = await savePodcastCoverFromDataUrl(settings.storagePath, id, req.body.coverDataUrl, 'cat');
      patch.coverPath = saved.coverPath;
      const coverSize = await fs.promises.stat(saved.coverPath).then((s) => s.size).catch(() => 0);
      const coverExt = path.extname(saved.coverPath).replace(/^\./, '').toLowerCase() || 'jpg';
      await addMediaUploadAuditLog({
        mediaType: 'channel_cover',
        action: existingCat?.coverPath ? 'replaced' : 'uploaded',
        mediaId: id,
        mediaTitle: String(patch.name || existingCat?.name || id),
        categoryId: id,
        categoryName: String(patch.name || existingCat?.name || ''),
        fileName: path.basename(saved.coverPath),
        extension: coverExt,
        mimeType: coverExt === 'png' ? 'image/png' : coverExt === 'webp' ? 'image/webp' : 'image/jpeg',
        fileSizeBytes: coverSize,
        status: 'success',
        visibility: 'public',
        uploadedBy: actor.username,
        userId: actor.userId,
        userRole: actor.role,
        clientIp: actor.clientIp,
        userAgent: String(req.headers['user-agent'] || ''),
      }).catch(() => {});
    }
    const updated = await updatePodcastCategory(id, patch, actor);
    return res.json({
      success: true,
      category: {
        ...updated,
        coverUrl: updated.coverPath ? `/api/podcasts/category-cover/${encodeURIComponent(updated.id)}` : '',
      },
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ویرایش کانال' });
  }
});

podcastRouter.delete('/podcasts/admin/categories/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const id = String(req.params.id || '').trim();
    const categories = await listPodcastCategories();
    const perms = resolvePodcastPermissions(actor, categories);
    const isGlobalCatAdmin = perms.isSuperAdmin || perms.canManageCategories;
    const isOwned = perms.ownedCategoryIds.includes(id);
    if (!isGlobalCatAdmin && !isOwned) {
      return res.status(403).json({ success: false, error: 'مجوز حذف این کانال پادکست ندارید.' });
    }
    await deletePodcastCategory(id, actor);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در حذف کانال' });
  }
});

// Settings
podcastRouter.get('/podcasts/settings', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listPodcastCategories();
  const perms = resolvePodcastPermissions(actor, categories);
  if (!perms.canManageSettings) {
    return res.status(403).json({ success: false, error: 'شما مجوز مشاهده تنظیمات مسیر ذخیره‌سازی پادکست را ندارید.' });
  }
  try {
    const settings = await getPodcastSettings();
    const health = await testStoragePath(settings.storagePath, false);
    return res.json({ success: true, settings, health });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در خواندن تنظیمات پادکست' });
  }
});

podcastRouter.put('/podcasts/settings', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listPodcastCategories();
  const perms = resolvePodcastPermissions(actor, categories);
  if (!perms.canManageSettings) {
    return res.status(403).json({ success: false, error: 'شما مجوز تغییر تنظیمات مسیر ذخیره‌سازی پادکست را ندارید.' });
  }
  try {
    const updated = await updatePodcastSettings(req.body || {}, actor);
    const health = await testStoragePath(updated.storagePath, false);
    return res.json({ success: true, settings: updated, health });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ذخیره تنظیمات پادکست' });
  }
});

podcastRouter.post('/podcasts/settings/test-path', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listPodcastCategories();
  const perms = resolvePodcastPermissions(actor, categories);
  if (!perms.canManageSettings && !perms.isSuperAdmin) {
    return res.status(403).json({ success: false, error: 'دسترسی غیرمجاز' });
  }
  try {
    const targetPath = String(req.body?.path || '').trim();
    const createIfMissing = req.body?.createIfMissing === true;
    const result = await testStoragePath(targetPath, createIfMissing);
    return res.json({ success: true, result });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در بررسی مسیر' });
  }
});

// =========================================================
// PODCAST ANALYTICS & REPORTS (RBAC & CHANNEL SCOPED)
// =========================================================

podcastRouter.get('/podcasts/admin/analytics', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [categories, allEpisodes] = await Promise.all([listPodcastCategories(), listPodcastEpisodes()]);
    const perms = resolvePodcastPermissions(actor, categories);
    const canAccess = perms.isSuperAdmin || perms.canViewAnalytics;
    if (!canAccess) {
      return res.status(403).json({ success: false, error: 'دسترسی به بخش آمار و گزارش پادکست‌ها مجاز نیست.' });
    }

    const isAllCategories = perms.isSuperAdmin || perms.categoryScope === 'all';
    const accessibleCategories = isAllCategories
      ? categories
      : categories.filter((c) => canAccessPodcastCategory(perms, c.id));
    const accessibleCatIdSet = new Set(accessibleCategories.map((c) => c.id));

    const scopedEpisodes = allEpisodes.filter((ep) => {
      if (perms.isSuperAdmin) return true;
      if (ep.visibility === 'private' && ep.uploadedBy !== actor.userId) return false;
      if (isAllCategories) return true;
      if (ep.uploadedBy === actor.userId) return true;
      return Boolean(ep.categoryId && accessibleCatIdSet.has(ep.categoryId));
    });

    const requestedCatId = String(req.query.categoryId || 'all').trim();
    let targetEpisodes = scopedEpisodes;
    if (requestedCatId && requestedCatId !== 'all') {
      if (requestedCatId === 'uncategorized') {
        targetEpisodes = scopedEpisodes.filter((ep) => !ep.categoryId);
      } else {
        if (!isAllCategories && !accessibleCatIdSet.has(requestedCatId)) {
          return res.status(403).json({ success: false, error: 'شما مجوز مشاهده آمار این کانال پادکست را ندارید.' });
        }
        const branchIds = new Set<string>([
          requestedCatId,
          ...getPodcastCategoryDescendantIds(requestedCatId, categories),
        ]);
        targetEpisodes = scopedEpisodes.filter((ep) => Boolean(ep.categoryId && branchIds.has(ep.categoryId)));
      }
    }

    const range = parseDateRange(
      req.query.from ? String(req.query.from) : undefined,
      req.query.to ? String(req.query.to) : undefined,
      req.query.tzOffsetMinutes ? String(req.query.tzOffsetMinutes) : undefined,
      req.query.weekStart ? String(req.query.weekStart) : undefined
    );

    const episodeIds = targetEpisodes.map((ep) => ep.id);
    const [events, prevEvents] = await Promise.all([
      listPodcastAnalyticsEventsInRange(range.fromUtcIso, range.toUtcIso, episodeIds),
      listPodcastAnalyticsEventsInRange(range.prevFromUtcIso, range.prevToUtcIso, episodeIds),
    ]);

    const report = buildPodcastAnalyticsReport({
      episodes: targetEpisodes,
      categories,
      accessibleCategories,
      isSuperAdmin: perms.isSuperAdmin,
      isAllCategories,
      selectedCategoryId: requestedCatId || 'all',
      events,
      prevEvents,
      range,
      actorUserId: actor.userId,
    });

    return res.json({ success: true, ...report });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در تولید گزارش تحلیلی پادکست‌ها' });
  }
});

// =========================================================
// PODCAST REPORTS (PUBLIC SUBMIT + ADMIN MODERATION)
// =========================================================

const podcastReportCooldowns = new Map<string, number>();

function checkPodcastReportCooldown(key: string, ttlMs = 20_000): boolean {
  const now = Date.now();
  const last = podcastReportCooldowns.get(key) || 0;
  if (now - last < ttlMs) return false;
  podcastReportCooldowns.set(key, now);
  if (podcastReportCooldowns.size > 5000) {
    for (const [k, ts] of podcastReportCooldowns.entries()) {
      if (now - ts > 600_000) podcastReportCooldowns.delete(k);
    }
  }
  return true;
}

function getScopedPodcastCategoryIds(
  perms: ReturnType<typeof resolvePodcastPermissions>,
  categories: PodcastCategory[]
): Set<string> {
  if (perms.isSuperAdmin || perms.categoryScope === 'all') {
    return new Set(categories.map((c) => c.id));
  }
  return new Set(perms.effectiveAllowedCategoryIds || []);
}

function canActorManagePodcastReport(
  report: { categoryId: string | null; episodeId: string },
  episode: PodcastEpisode | null,
  actor: VideoGalleryActor,
  perms: ReturnType<typeof resolvePodcastPermissions>,
  categories: PodcastCategory[]
): { canView: boolean; canAct: boolean; canUnpublish: boolean; canDeleteEpisode: boolean } {
  if (perms.isSuperAdmin) {
    return { canView: true, canAct: true, canUnpublish: true, canDeleteEpisode: true };
  }
  if (!perms.canViewReports) {
    return { canView: false, canAct: false, canUnpublish: false, canDeleteEpisode: false };
  }
  const effectiveCategoryId = episode?.categoryId ?? report.categoryId;
  const scopedCatIds = getScopedPodcastCategoryIds(perms, categories);
  const isOwnedCat = Boolean(effectiveCategoryId && perms.ownedCategoryIds.includes(effectiveCategoryId));
  const inScopedCat = Boolean(
    isOwnedCat || (effectiveCategoryId && scopedCatIds.has(effectiveCategoryId))
  );
  const ownsEpisode = Boolean(
    episode &&
      ((episode.uploadedBy && episode.uploadedBy === actor.userId) ||
        (episode.uploadedByUsername && episode.uploadedByUsername === actor.username))
  );
  if (!inScopedCat && !ownsEpisode) {
    return { canView: false, canAct: false, canUnpublish: false, canDeleteEpisode: false };
  }
  const canEditCat = Boolean(perms.canManageCategories || isOwnedCat || (perms.canEditPodcasts && inScopedCat));
  const canDeleteCat = Boolean(isOwnedCat || (perms.canDeletePodcasts && inScopedCat));
  return {
    canView: true,
    canAct: canEditCat || canDeleteCat || ownsEpisode || perms.canManageSettings,
    canUnpublish: canEditCat || ownsEpisode,
    canDeleteEpisode: canDeleteCat || ownsEpisode,
  };
}

podcastRouter.post('/podcasts/public/episodes/:id/report', async (req: Request, res: Response) => {
  try {
    const episodeId = String(req.params.id || '').trim();
    if (!episodeId) {
      return res.status(400).json({ success: false, error: 'شناسه اپیزود نامعتبر است.' });
    }
    const [episode, categories, actor] = await Promise.all([
      getPodcastEpisodeById(episodeId),
      listPodcastCategories(),
      resolveOptionalActor(req),
    ]);
    if (!episode) {
      return res.status(404).json({ success: false, error: 'اپیزود مورد نظر یافت نشد.' });
    }
    const catMap = new Map(categories.map((c) => [c.id, c]));
    if (!actor && !isPodcastPubliclyAccessible(episode, catMap)) {
      return res.status(404).json({ success: false, error: 'اپیزود مورد نظر یافت نشد.' });
    }

    const clientIp = extractClientIp(req);
    const cooldownKey = `${actor?.userId || clientIp}:${episodeId}`;
    if (!checkPodcastReportCooldown(cooldownKey, 20_000)) {
      return res.status(429).json({
        success: false,
        error: 'لطفاً چند لحظه صبر کنید و سپس دوباره گزارش ثبت کنید.',
      });
    }

    const rawReason = String(req.body?.reason || '').trim() as PodcastReportReason;
    if (!ALLOWED_PODCAST_REPORT_REASONS.includes(rawReason)) {
      return res.status(400).json({
        success: false,
        error: 'دلیل گزارش نامعتبر است.',
      });
    }
    const category = episode.categoryId ? catMap.get(episode.categoryId) || null : null;

    const report = await createPodcastReport({
      episode,
      category,
      reason: rawReason,
      description: '',
      actor,
      clientIp,
    });

    await addAuditLog({
      user_name: actor?.username || `guest:${clientIp}`,
      action: 'PODCAST_REPORT_SUBMITTED',
      category: 'podcasts',
      target: episode.title,
      status: 'warning',
      details: `Podcast report ${report.id} submitted for "${episode.title}" (reason=${rawReason}).`,
    }).catch(() => {});

    return res.status(201).json({ success: true, report });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در ثبت گزارش پادکست' });
  }
});

podcastRouter.get('/podcasts/admin/reports/stats', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [categories, allEpisodes, allReports] = await Promise.all([
      listPodcastCategories(),
      listPodcastEpisodes(),
      listAllPodcastReports(),
    ]);
    const perms = resolvePodcastPermissions(actor, categories);
    if (!perms.isSuperAdmin && !perms.canViewReports) {
      return res.json({
        success: true,
        canAccess: false,
        isSuperAdmin: false,
        openCount: 0,
        reviewingCount: 0,
        resolvedCount: 0,
        dismissedCount: 0,
        totalCount: 0,
      });
    }

    const epMap = new Map(allEpisodes.map((ep) => [ep.id, ep]));
    const visible = allReports.filter((r) =>
      canActorManagePodcastReport(r, epMap.get(r.episodeId) || null, actor, perms, categories).canView
    );
    return res.json({
      success: true,
      canAccess: true,
      isSuperAdmin: perms.isSuperAdmin,
      openCount: visible.filter((r) => r.status === 'open').length,
      reviewingCount: visible.filter((r) => r.status === 'reviewing').length,
      resolvedCount: visible.filter((r) => r.status === 'resolved').length,
      dismissedCount: visible.filter((r) => r.status === 'dismissed').length,
      totalCount: visible.length,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت آمار گزارش‌های پادکست‌ها' });
  }
});

podcastRouter.get('/podcasts/admin/reports', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [categories, allEpisodes, allReports] = await Promise.all([
      listPodcastCategories(),
      listPodcastEpisodes(),
      listAllPodcastReports(),
    ]);
    const perms = resolvePodcastPermissions(actor, categories);
    const canAccess = perms.isSuperAdmin || perms.canViewReports;
    if (!canAccess) {
      return res.status(403).json({ success: false, error: 'دسترسی به بخش گزارش‌های پادکست‌ها مجاز نیست.' });
    }

    const epMap = new Map(allEpisodes.map((ep) => [ep.id, ep]));
    const catMap = new Map(categories.map((c) => [c.id, c]));

    const visibleItems = allReports
      .map((r) => {
        const episode = epMap.get(r.episodeId) || null;
        const access = canActorManagePodcastReport(r, episode, actor, perms, categories);
        if (!access.canView) return null;
        return {
          ...r,
          categoryName: r.categoryName || (r.categoryId ? catMap.get(r.categoryId)?.name || '' : ''),
          episodeExists: Boolean(episode),
          episodeStatus: episode?.status || null,
          episodeVisibility: episode?.visibility || null,
          episodeDto: episode
            ? serializePodcastEpisodeDto(episode, catMap, {
                streamToken: createPodcastStreamToken(episode.id, actor.userId),
              })
            : null,
          canAct: access.canAct,
          canUnpublish: access.canUnpublish,
          canDeleteEpisode: access.canDeleteEpisode,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const summary = {
      totalCount: visibleItems.length,
      openCount: visibleItems.filter((r) => r.status === 'open').length,
      reviewingCount: visibleItems.filter((r) => r.status === 'reviewing').length,
      resolvedCount: visibleItems.filter((r) => r.status === 'resolved').length,
      dismissedCount: visibleItems.filter((r) => r.status === 'dismissed').length,
    };

    const statusFilter = String(req.query.status || 'all').trim();
    const categoryFilter = String(req.query.categoryId || 'all').trim();
    const reasonFilter = String(req.query.reason || 'all').trim();
    const search = String(req.query.search || '').trim().toLowerCase();

    const filtered = visibleItems.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && (r.episodeDto?.categoryId ?? r.categoryId) !== categoryFilter) return false;
      if (reasonFilter !== 'all' && r.reason !== reasonFilter) return false;
      if (search) {
        const hay = `${r.episodeTitle} ${r.categoryName} ${r.description} ${r.reporterName} ${r.reporterUsername || ''} ${r.reporterIp} ${r.adminNote}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const visibleCategoryIds = getScopedPodcastCategoryIds(perms, categories);
    const filterCategories = categories
      .filter((c) => visibleCategoryIds.has(c.id))
      .map((c) => ({ id: c.id, name: c.name, parentId: c.parentId }));

    return res.json({
      success: true,
      isSuperAdmin: perms.isSuperAdmin,
      items: filtered,
      summary,
      categories: filterCategories,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت گزارش‌های پادکست‌ها' });
  }
});

podcastRouter.patch('/podcasts/admin/reports/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const reportId = String(req.params.id || '').trim();
    const existing = await getPodcastReportById(reportId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'گزارش مورد نظر یافت نشد.' });
    }
    const [categories, episode] = await Promise.all([
      listPodcastCategories(),
      getPodcastEpisodeById(existing.episodeId),
    ]);
    const perms = resolvePodcastPermissions(actor, categories);
    const access = canActorManagePodcastReport(existing, episode, actor, perms, categories);
    if (!access.canAct) {
      return res.status(403).json({ success: false, error: 'شما مجوز اقدام روی این گزارش را ندارید.' });
    }

    const action = String(req.body?.action || 'none').trim();
    let adminActionTaken = existing.adminAction || 'note';
    let nextStatus: PodcastReportStatus | undefined = undefined;
    const rawStatus = req.body?.status ? String(req.body.status).trim() : '';
    if (rawStatus && ALLOWED_PODCAST_REPORT_STATUSES.includes(rawStatus as PodcastReportStatus)) {
      nextStatus = rawStatus as PodcastReportStatus;
    }

    if (action === 'unpublish_episode') {
      if (!access.canUnpublish) {
        return res.status(403).json({ success: false, error: 'شما مجوز مخفی کردن این اپیزود را ندارید.' });
      }
      if (episode) {
        await updatePodcastEpisode(episode.id, { status: 'draft' });
        await clearFeaturedEpisodeFromCategories(episode.id).catch(() => {});
      }
      adminActionTaken = 'unpublished';
      if (!nextStatus) nextStatus = 'resolved';
    } else if (action === 'delete_episode') {
      if (!access.canDeleteEpisode) {
        return res.status(403).json({ success: false, error: 'شما مجوز حذف این اپیزود را ندارید.' });
      }
      const adminNote = String(req.body?.adminNote ?? existing.adminNote ?? '').trim().slice(0, 1000);
      if (episode) {
        await deletePodcastEpisodeAndFiles(episode.id);
      }
      await updatePodcastReport(reportId, {
        status: 'resolved',
        adminNote,
        adminAction: 'deleted',
        reviewedBy: actor.username,
      }).catch(() => {});
      await addAuditLog({
        user_name: actor.username,
        action: 'PODCAST_REPORT_EPISODE_DELETED',
        category: 'podcasts',
        target: existing.episodeTitle,
        status: 'warning',
        details: `Report ${reportId}: episode "${existing.episodeTitle}" deleted by ${actor.username}. Note: ${adminNote}`,
      }).catch(() => {});
      return res.json({
        success: true,
        episodeDeleted: true,
        report: {
          ...existing,
          status: 'resolved',
          adminAction: 'deleted',
          adminNote,
          reviewedBy: actor.username,
        },
      });
    }

    const updated = await updatePodcastReport(reportId, {
      status: nextStatus,
      adminNote: req.body?.adminNote !== undefined ? String(req.body.adminNote) : undefined,
      adminAction: adminActionTaken,
      reviewedBy: actor.username,
    });

    await addAuditLog({
      user_name: actor.username,
      action: 'PODCAST_REPORT_UPDATED',
      category: 'podcasts',
      target: existing.episodeTitle,
      status: 'success',
      details: `Report ${reportId} updated by ${actor.username} (status=${updated?.status}, action=${adminActionTaken}).`,
    }).catch(() => {});

    return res.json({ success: true, report: updated });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در به‌روزرسانی گزارش پادکست' });
  }
});

podcastRouter.delete('/podcasts/admin/reports/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listPodcastCategories();
  const perms = resolvePodcastPermissions(actor, categories);
  if (!perms.isSuperAdmin) {
    return res.status(403).json({ success: false, error: 'فقط مدیرکل مجاز به حذف گزارش‌ها است.' });
  }
  try {
    const reportId = String(req.params.id || '').trim();
    const ok = await deletePodcastReport(reportId);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'گزارش مورد نظر یافت نشد.' });
    }
    await addAuditLog({
      user_name: actor.username,
      action: 'PODCAST_REPORT_DELETED',
      category: 'podcasts',
      target: reportId,
      status: 'warning',
      details: `Podcast report ${reportId} deleted by super admin ${actor.username}.`,
    }).catch(() => {});
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در حذف گزارش پادکست' });
  }
});
