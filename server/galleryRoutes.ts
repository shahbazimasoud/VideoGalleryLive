import express, { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { verifyToken } from './auth';
import { findUserById, findUserByUsername, getEffectivePolicyForUser, addAuditLog, addMediaUploadAuditLog } from './db';
import {
  VideoCategory,
  VideoGalleryActor,
  VideoItem,
  createCategory,
  createShortLivedStreamToken,
  createVideoRecord,
  deleteCategory,
  deleteVideoRecordAndFiles,
  ensureCategoryDirectory,
  getCategoryDescendantIds,
  getCategorySubscriberCountsMap,
  getGallerySettings,
  getMimeForExtension,
  getOrCreateVapidKeys,
  getSafeMediaFilePath,
  getVideoById,
  incrementVideoDownload,
  incrementVideoLike,
  incrementVideoShare,
  incrementVideoView,
  isConfinedPath,
  isStoragePathAllowed,
  listAllCategories,
  listAllVideos,
  listAnalyticsEventsInRange,
  listRbacSubjectsForGallery,
  normalizeTags,
  notifyCategorySubscribers,
  removeCategorySubscription,
  resolveCategoryStorageRoot,
  resolveGalleryPermissions,
  sanitizeExtension,
  sanitizeFolderSegment,
  sanitizePublicSettings,
  saveCategorySubscription,
  serializeVideoDto,
  setCategoryFeaturedVideo,
  clearFeaturedVideoFromCategories,
  testStoragePath,
  updateCategory,
  updateGallerySettings,
  updateVideoRecord,
  ALLOWED_VIDEO_REPORT_REASONS,
  ALLOWED_VIDEO_REPORT_STATUSES,
  VideoReportReason,
  VideoReportStatus,
  createVideoReport,
  deleteVideoReport,
  getVideoReportById,
  listAllVideoReports,
  recordVideoWatchTime,
  updateVideoReport,
  verifyShortLivedStreamToken,
} from './galleryService';
import { buildVideoAnalyticsReport, parseDateRange } from './galleryAnalytics';

export const galleryRouter = Router();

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

function isVideoOwner(video: VideoItem, actor: VideoGalleryActor): boolean {
  if (video.uploadedById && actor.userId && video.uploadedById === actor.userId) return true;
  if (
    video.uploadedByUsername &&
    actor.username &&
    video.uploadedByUsername.toLowerCase() === actor.username.toLowerCase()
  ) {
    return true;
  }
  return false;
}

function isOwnedCategory(
  categoryId: string | null | undefined,
  perms: ReturnType<typeof resolveGalleryPermissions>
): boolean {
  return Boolean(categoryId && perms.ownedCategoryIds.includes(categoryId));
}

function getScopedCategoryIds(
  perms: ReturnType<typeof resolveGalleryPermissions>,
  categories: VideoCategory[]
): Set<string> {
  if (perms.isSuperAdmin) {
    return new Set(categories.map((c) => c.id));
  }
  const writeIds = new Set<string>([
    ...perms.canUploadToCategoryIds,
    ...perms.canEditCategoryIds,
    ...perms.canDeleteCategoryIds,
  ]);
  if (writeIds.size > 0) return writeIds;
  return new Set<string>(perms.allowedCategoryIds);
}

function canActorSeeAdminVideo(
  video: VideoItem,
  actor: VideoGalleryActor,
  perms: ReturnType<typeof resolveGalleryPermissions>,
  scopedCatIds: Set<string>
): boolean {
  if (perms.isSuperAdmin) return true;
  if (video.visibility === 'private') return isVideoOwner(video, actor);
  if (isVideoOwner(video, actor)) return true;
  return Boolean(video.categoryId && scopedCatIds.has(video.categoryId));
}

function isVideoPubliclyAccessible(video: VideoItem, categoryMap: Map<string, any>): boolean {
  if (video.status !== 'published' || video.visibility !== 'public') return false;
  if (video.categoryId) {
    const cat = categoryMap.get(video.categoryId);
    if (cat && cat.visibility === 'internal') return false;
  }
  return true;
}

function filterAndSortVideos<T extends { title: string; description: string; tags: string[]; department: string; speaker: string; categoryId: string | null; viewsCount: number; durationSeconds: number; createdAt: string; featured: boolean }>(
  list: T[],
  query: any,
  categories?: VideoCategory[]
): T[] {
  const search = String(query.search || query.q || '').trim().toLowerCase();
  const categoryId = String(query.categoryId || '').trim();
  const tag = String(query.tag || '').trim().toLowerCase();
  const sort = String(query.sort || 'newest').trim().toLowerCase();

  let out = list;
  if (categoryId && categoryId !== 'all') {
    if (categoryId === 'uncategorized') {
      out = out.filter((v) => !v.categoryId);
    } else if (categoryId === 'featured') {
      out = out.filter((v) => v.featured);
    } else {
      const targetIds = new Set(
        categories && categories.length > 0 ? getCategoryDescendantIds(categoryId, categories) : [categoryId]
      );
      out = out.filter((v) => Boolean(v.categoryId && targetIds.has(v.categoryId)));
    }
  }
  if (tag) {
    out = out.filter((v) => v.tags.some((t) => t.toLowerCase() === tag));
  }
  if (search) {
    out = out.filter(
      (v) =>
        v.title.toLowerCase().includes(search) ||
        v.description.toLowerCase().includes(search) ||
        v.department.toLowerCase().includes(search) ||
        v.speaker.toLowerCase().includes(search) ||
        v.tags.some((t) => t.toLowerCase().includes(search))
    );
  }

  out = [...out];
  switch (sort) {
    case 'popular':
      out.sort((a, b) => b.viewsCount - a.viewsCount || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      break;
    case 'duration':
      out.sort((a, b) => b.durationSeconds - a.durationSeconds);
      break;
    case 'title':
      out.sort((a, b) => a.title.localeCompare(b.title, 'fa'));
      break;
    case 'oldest':
      out.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      break;
    case 'recent':
      out.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      break;
    case 'newest':
    default:
      out.sort((a, b) => {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      break;
  }
  return out;
}

// =========================================================
// PUBLIC CORPORATE GALLERY ENDPOINTS
// =========================================================

galleryRouter.get('/gallery/public/bootstrap', async (req: Request, res: Response) => {
  try {
    const [settings, categories, videos, actor, subscriberCounts] = await Promise.all([
      getGallerySettings(),
      listAllCategories(),
      listAllVideos(),
      resolveOptionalActor(req),
      getCategorySubscriberCountsMap().catch(() => new Map<string, number>()),
    ]);

    const categoryMap = new Map(categories.map((c) => [c.id, c]));
    const visibleCategories = actor ? categories : categories.filter((c) => c.visibility === 'public');
    const visibleVideos = actor
      ? videos.filter((v) => v.status === 'published' && v.visibility !== 'private')
      : videos.filter((v) => isVideoPubliclyAccessible(v, categoryMap));

    const countsByCategory = new Map<string, number>();
    const durationByCategory = new Map<string, number>();
    const viewsByCategory = new Map<string, number>();
    const likesByCategory = new Map<string, number>();
    const latestByCategory = new Map<string, string>();
    const tagCounts = new Map<string, number>();
    for (const v of visibleVideos) {
      if (v.categoryId) {
        countsByCategory.set(v.categoryId, (countsByCategory.get(v.categoryId) || 0) + 1);
        durationByCategory.set(v.categoryId, (durationByCategory.get(v.categoryId) || 0) + (Number(v.durationSeconds) || 0));
        viewsByCategory.set(v.categoryId, (viewsByCategory.get(v.categoryId) || 0) + (Number(v.viewsCount) || 0));
        likesByCategory.set(v.categoryId, (likesByCategory.get(v.categoryId) || 0) + (Number(v.likesCount) || 0));
        if (v.createdAt) {
          const prevLatest = latestByCategory.get(v.categoryId);
          if (!prevLatest || v.createdAt > prevLatest) {
            latestByCategory.set(v.categoryId, v.createdAt);
          }
        }
      }
      for (const t of v.tags) {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      }
    }

    const visibleCatIdSet = new Set(visibleCategories.map((c) => c.id));
    const subtreeStats = (catId: string) => {
      const ids = getCategoryDescendantIds(catId, visibleCategories);
      let videoCount = 0;
      let totalDurationSeconds = 0;
      let totalViews = 0;
      let totalLikes = 0;
      let latestVideoAt: string | null = null;
      for (const id of ids) {
        videoCount += countsByCategory.get(id) || 0;
        totalDurationSeconds += durationByCategory.get(id) || 0;
        totalViews += viewsByCategory.get(id) || 0;
        totalLikes += likesByCategory.get(id) || 0;
        const cand = latestByCategory.get(id);
        if (cand && (!latestVideoAt || cand > latestVideoAt)) {
          latestVideoAt = cand;
        }
      }
      return { videoCount, totalDurationSeconds, totalViews, totalLikes, latestVideoAt };
    };

    const featuredCandidates = visibleVideos.filter((v) => v.featured);
    const featured =
      featuredCandidates.sort(
        (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
      )[0] ||
      visibleVideos[0] ||
      null;
    const popularTags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 18)
      .map(([tag, count]) => ({ tag, count }));

    return res.json({
      success: true,
      settings: sanitizePublicSettings(settings),
      authenticated: Boolean(actor),
      categories: visibleCategories.map((c) => {
        const st = subtreeStats(c.id);
        return {
          id: c.id,
          slug: c.slug,
          name: c.name,
          description: c.description,
          ownerDepartment: c.ownerDepartment,
          parentId: c.parentId && visibleCatIdSet.has(c.parentId) ? c.parentId : null,
          color: c.color,
          icon: c.icon,
          coverImageUrl: c.coverImageUrl,
          visibility: c.visibility,
          videoCount: st.videoCount,
          totalDurationSeconds: st.totalDurationSeconds,
          totalViews: st.totalViews,
          totalLikes: st.totalLikes,
          latestVideoAt: st.latestVideoAt,
          subscriberCount: subscriberCounts.get(c.id) || 0,
          featuredVideoId: c.featuredVideoId || null,
        };
      }),
      featuredVideo: featured
        ? serializeVideoDto(featured, categoryMap, {
            streamToken: actor ? createShortLivedStreamToken(featured.id, actor.userId) : undefined,
          })
        : null,
      totalVideos: visibleVideos.length,
      totalViews: visibleVideos.reduce((acc, v) => acc + v.viewsCount, 0),
      popularTags,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در بارگذاری گالری' });
  }
});

// Public Web Push endpoints (works for anonymous & signed-in visitors)
galleryRouter.get('/gallery/public/push-vapid-key', async (_req: Request, res: Response) => {
  try {
    const keys = await getOrCreateVapidKeys();
    return res.json({ success: true, publicKey: keys.publicKey });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت کلید نوتیفیکیشن' });
  }
});

galleryRouter.post('/gallery/public/categories/:id/subscribe', async (req: Request, res: Response) => {
  try {
    const categoryId = String(req.params.id || '').trim();
    const [categories, actor] = await Promise.all([listAllCategories(), resolveOptionalActor(req)]);
    const cat = categories.find((c) => c.id === categoryId);
    if (!cat) {
      return res.status(404).json({ success: false, error: 'دسته‌بندی مورد نظر یافت نشد.' });
    }
    if (cat.visibility === 'internal' && !actor) {
      return res.status(403).json({ success: false, error: 'اشتراک در دسته‌بندی داخلی نیازمند ورود است.' });
    }
    const endpoint = String(req.body?.endpoint || '').trim();
    const p256dh = String(req.body?.keys?.p256dh || req.body?.p256dh || '').trim();
    const auth = String(req.body?.keys?.auth || req.body?.auth || '').trim();
    const ua = String(req.headers['user-agent'] || '').slice(0, 300);

    const result = await saveCategorySubscription(categoryId, { endpoint, p256dh, auth }, ua);
    return res.json({ success: true, subscriberCount: result.subscriberCount });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ثبت اشتراک نوتیفیکیشن' });
  }
});

galleryRouter.post('/gallery/public/categories/:id/unsubscribe', async (req: Request, res: Response) => {
  try {
    const categoryId = String(req.params.id || '').trim();
    const endpoint = String(req.body?.endpoint || '').trim();
    const result = await removeCategorySubscription(categoryId, endpoint);
    return res.json({ success: true, subscriberCount: result.subscriberCount });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در لغو اشتراک نوتیفیکیشن' });
  }
});

galleryRouter.get('/gallery/public/videos', async (req: Request, res: Response) => {
  try {
    const [settings, categories, videos, actor] = await Promise.all([
      getGallerySettings(),
      listAllCategories(),
      listAllVideos(),
      resolveOptionalActor(req),
    ]);
    if (!settings.publicGalleryEnabled && !actor) {
      return res.status(403).json({ success: false, error: 'دسترسی عمومی به گالری موقتاً غیرفعال است.' });
    }

    const categoryMap = new Map(categories.map((c) => [c.id, c]));
    const baseVideos = actor
      ? videos.filter((v) => v.status === 'published' && v.visibility !== 'private')
      : videos.filter((v) => isVideoPubliclyAccessible(v, categoryMap));

    const filtered = filterAndSortVideos(baseVideos, req.query, categories);
    const reqCatId = String(req.query.categoryId || '').trim();
    let categoryFeaturedVideo: ReturnType<typeof serializeVideoDto> | null = null;
    if (reqCatId && reqCatId !== 'all' && reqCatId !== 'featured' && reqCatId !== 'uncategorized') {
      const targetCat = categoryMap.get(reqCatId);
      if (targetCat?.featuredVideoId) {
        const match = baseVideos.find((v) => v.id === targetCat.featuredVideoId);
        if (match) {
          categoryFeaturedVideo = serializeVideoDto(match, categoryMap, {
            streamToken: actor ? createShortLivedStreamToken(match.id, actor.userId) : undefined,
          });
        }
      }
    }

    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(60, Math.max(1, parseInt(String(req.query.limit || '24'), 10) || 24));
    const hasExplicitOffset = req.query.offset !== undefined && String(req.query.offset).trim() !== '';
    const parsedOffset = hasExplicitOffset ? parseInt(String(req.query.offset), 10) : NaN;
    const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : (page - 1) * limit;
    const total = filtered.length;
    const sliced = filtered.slice(offset, offset + limit);

    return res.json({
      success: true,
      total,
      page,
      limit,
      offset,
      categoryFeaturedVideo,
      videos: sliced.map((v) =>
        serializeVideoDto(v, categoryMap, {
          streamToken: actor ? createShortLivedStreamToken(v.id, actor.userId) : undefined,
        })
      ),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت لیست ویدیوها' });
  }
});

galleryRouter.get('/gallery/public/videos/:id', async (req: Request, res: Response) => {
  try {
    const videoId = String(req.params.id || '').trim();
    const [categories, video, allVideos, actor] = await Promise.all([
      listAllCategories(),
      getVideoById(videoId),
      listAllVideos(),
      resolveOptionalActor(req),
    ]);
    if (!video) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });
    const categoryMap = new Map(categories.map((c) => [c.id, c]));
    if (video.visibility === 'private') {
      if (!actor || (!actor.isSuperAdmin && !isVideoOwner(video, actor))) {
        return res.status(403).json({ success: false, error: 'دسترسی به این ویدیو مجاز نیست.' });
      }
    } else if (!actor && !isVideoPubliclyAccessible(video, categoryMap)) {
      return res.status(403).json({ success: false, error: 'دسترسی به این ویدیو مجاز نیست.' });
    }

    const pool = actor
      ? allVideos.filter((v) => v.id !== video.id && v.status === 'published' && v.visibility !== 'private')
      : allVideos.filter((v) => v.id !== video.id && isVideoPubliclyAccessible(v, categoryMap));

    const tagSet = new Set(video.tags.map((t) => t.toLowerCase()));
    const related = pool
      .map((item) => {
        let score = 0;
        if (video.categoryId && item.categoryId === video.categoryId) score += 3;
        for (const t of item.tags) {
          if (tagSet.has(t.toLowerCase())) score += 2;
        }
        return { item, score };
      })
      .sort((a, b) => b.score - a.score || b.item.viewsCount - a.item.viewsCount)
      .slice(0, 6)
      .map(({ item }) =>
        serializeVideoDto(item, categoryMap, {
          streamToken: actor ? createShortLivedStreamToken(item.id, actor.userId) : undefined,
        })
      );

    return res.json({
      success: true,
      video: serializeVideoDto(video, categoryMap, {
        streamToken: actor ? createShortLivedStreamToken(video.id, actor.userId) : undefined,
      }),
      related,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت مشخصات ویدیو' });
  }
});

galleryRouter.post('/gallery/public/videos/:id/view', async (req: Request, res: Response) => {
  try {
    const actor = await resolveOptionalActor(req);
    const views = await incrementVideoView(String(req.params.id || ''), extractClientIp(req), actor?.userId || null);
    if (views === null) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });
    return res.json({ success: true, viewsCount: views });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا' });
  }
});

galleryRouter.post('/gallery/public/videos/:id/like', async (req: Request, res: Response) => {
  try {
    const videoId = String(req.params.id || '');
    const video = await getVideoById(videoId);
    if (!video) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });
    if (video.allowLike === false) {
      return res.status(403).json({ success: false, error: 'امکان پسندیدن برای این ویدیو غیرفعال شده است.' });
    }
    const actor = await resolveOptionalActor(req);
    const delta: 1 | -1 = req.body?.action === 'unlike' ? -1 : 1;
    const likes = await incrementVideoLike(videoId, extractClientIp(req), delta, actor?.userId || null);
    if (likes === null) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });
    return res.json({ success: true, likesCount: likes });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا' });
  }
});

galleryRouter.post('/gallery/public/videos/:id/share', async (req: Request, res: Response) => {
  try {
    const videoId = String(req.params.id || '');
    const video = await getVideoById(videoId);
    if (!video) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });
    if (video.allowShare === false) {
      return res.status(403).json({ success: false, error: 'اشتراک‌گذاری برای این ویدیو غیرفعال است.' });
    }
    const actor = await resolveOptionalActor(req);
    const rawChannel = String(req.body?.channel || 'copy').trim().toLowerCase();
    const channel = ['gallery', 'watch', 'native', 'copy'].includes(rawChannel) ? rawChannel : 'copy';
    const shares = await incrementVideoShare(videoId, extractClientIp(req), channel, actor?.userId || null);
    if (shares === null) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });
    return res.json({ success: true, sharesCount: shares });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا' });
  }
});

galleryRouter.post(
  '/gallery/public/videos/:id/watch',
  express.text({ type: 'text/plain', limit: '4kb' }),
  async (req: Request, res: Response) => {
    try {
      const videoId = String(req.params.id || '');
      const video = await getVideoById(videoId);
      if (!video) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });
      const access = await canAccessVideoMedia(req, video);
      if (!access.allowed) return res.status(403).json({ success: false, error: 'دسترسی مجاز نیست.' });

      let bodyObj: any = req.body;
      if (typeof bodyObj === 'string') {
        try {
          bodyObj = JSON.parse(bodyObj);
        } catch {
          bodyObj = {};
        }
      }
      const secondsDelta = Number(bodyObj?.secondsDelta ?? bodyObj?.seconds ?? 0);
      if (!Number.isFinite(secondsDelta) || secondsDelta < 1) {
        return res.json({ success: true, ignored: true });
      }
      const actor = await resolveOptionalActor(req);
      const total = await recordVideoWatchTime(videoId, secondsDelta, extractClientIp(req), actor?.userId || null);
      return res.json({ success: true, watchSecondsTotal: total });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطا' });
    }
  }
);

// =========================================================
// VIDEO STREAMING (HTTP RANGE 206), THUMBNAIL & DOWNLOAD
// =========================================================

async function canAccessVideoMedia(req: Request, video: VideoItem): Promise<{ allowed: boolean; isAuthenticated: boolean }> {
  if (video.visibility === 'private') {
    const st = String(req.query.st || '');
    if (st && verifyShortLivedStreamToken(st, video.id)) {
      return { allowed: true, isAuthenticated: true };
    }
    const actor = await resolveOptionalActor(req);
    if (actor && (actor.isSuperAdmin || isVideoOwner(video, actor))) {
      return { allowed: true, isAuthenticated: true };
    }
    return { allowed: false, isAuthenticated: Boolean(actor) };
  }
  const categories = await listAllCategories();
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  if (isVideoPubliclyAccessible(video, categoryMap)) {
    return { allowed: true, isAuthenticated: Boolean(await resolveOptionalActor(req)) };
  }
  const st = String(req.query.st || '');
  if (st && verifyShortLivedStreamToken(st, video.id)) {
    return { allowed: true, isAuthenticated: true };
  }
  const actor = await resolveOptionalActor(req);
  if (actor) return { allowed: true, isAuthenticated: true };
  return { allowed: false, isAuthenticated: false };
}

galleryRouter.get('/gallery/stream/:id', async (req: Request, res: Response) => {
  try {
    const video = await getVideoById(String(req.params.id || ''));
    if (!video) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });
    const access = await canAccessVideoMedia(req, video);
    if (!access.allowed) return res.status(403).json({ success: false, error: 'دسترسی مجاز نیست.' });

    const filePath = getSafeMediaFilePath(video.storageRoot, video.storedFilename);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, error: 'فایل ویدیو روی سرور یافت نشد.' });
    }

    const stat = await fs.promises.stat(filePath);
    const fileSize = stat.size;
    const contentType = video.mimeType || getMimeForExtension(video.extension);
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', video.visibility === 'public' ? 'public, max-age=3600' : 'private, max-age=300');

    if (rangeHeader) {
      const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
      if (!match) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        return res.status(416).end();
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        return res.status(416).end();
      }
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', chunkSize);
      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      stream.pipe(res);
    } else {
      res.status(200);
      res.setHeader('Content-Length', fileSize);
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      stream.pipe(res);
    }
  } catch (err: any) {
    if (!res.headersSent) res.status(500).json({ success: false, error: err?.message || 'خطا در پخش ویدیو' });
  }
});

galleryRouter.get('/gallery/thumbnail/:id', async (req: Request, res: Response) => {
  try {
    const video = await getVideoById(String(req.params.id || ''));
    if (!video || !video.thumbnailFilename) return res.status(404).end();
    const access = await canAccessVideoMedia(req, video);
    if (!access.allowed) return res.status(403).end();

    const filePath = getSafeMediaFilePath(video.storageRoot, video.thumbnailFilename, 'thumbnails');
    if (!filePath || !fs.existsSync(filePath)) return res.status(404).end();

    const ext = sanitizeExtension(video.thumbnailFilename);
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', video.visibility === 'public' ? 'public, max-age=86400' : 'private, max-age=300');
    fs.createReadStream(filePath).pipe(res);
  } catch {
    if (!res.headersSent) res.status(500).end();
  }
});

galleryRouter.get('/gallery/download/:id', async (req: Request, res: Response) => {
  try {
    const [settings, video] = await Promise.all([
      getGallerySettings(),
      getVideoById(String(req.params.id || '')),
    ]);
    if (!video) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });
    const access = await canAccessVideoMedia(req, video);
    if (!access.allowed) return res.status(403).json({ success: false, error: 'دسترسی مجاز نیست.' });
    if (video.allowDownload === false) {
      const actor = await resolveOptionalActor(req);
      const isPrivilegedOwner = Boolean(actor && (actor.isSuperAdmin || isVideoOwner(video, actor)));
      if (!isPrivilegedOwner) {
        return res.status(403).json({ success: false, error: 'دانلود این ویدیو توسط مدیر غیرفعال شده است.' });
      }
    }
    if (!access.isAuthenticated && !settings.allowAnonymousDownload) {
      return res.status(403).json({ success: false, error: 'دانلود ویدیو برای کاربران مهمان غیرفعال است.' });
    }

    const filePath = getSafeMediaFilePath(video.storageRoot, video.storedFilename);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, error: 'فایل ویدیو روی سرور یافت نشد.' });
    }

    const actorForDl = await resolveOptionalActor(req).catch(() => null);
    void incrementVideoDownload(video.id, extractClientIp(req), actorForDl?.userId || null);

    const safeDownloadName = String(video.originalFilename || `${video.id}.${video.extension}`)
      .replace(/["\r\n\\/:*?<>|]/g, '_');
    res.setHeader('Content-Type', video.mimeType || getMimeForExtension(video.extension));
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeDownloadName)}`);
    fs.createReadStream(filePath).pipe(res);
  } catch (err: any) {
    if (!res.headersSent) res.status(500).json({ success: false, error: err?.message || 'خطا در دانلود ویدیو' });
  }
});

// =========================================================
// ADMIN / DEPARTMENT MANAGEMENT ENDPOINTS (RBAC ENFORCED)
// =========================================================

galleryRouter.get('/gallery/admin/permissions', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listAllCategories();
  const perms = resolveGalleryPermissions(actor, categories);
  return res.json({ success: true, permissions: perms });
});

galleryRouter.get('/gallery/admin/overview', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [settings, categories, videos] = await Promise.all([
      getGallerySettings(),
      listAllCategories(),
      listAllVideos(),
    ]);
    const perms = resolveGalleryPermissions(actor, categories);
    if (!perms.canViewGallery) {
      return res.status(403).json({ success: false, error: 'شما مجوز مشاهده مدیریت گالری را ندارید.' });
    }

    const scopedCatIds = getScopedCategoryIds(perms, categories);
    const visibleVideos = videos.filter((v) => canActorSeeAdminVideo(v, actor, perms, scopedCatIds));

    const diskStats = perms.canManageSettings ? await testStoragePath(settings.storagePath, false) : null;

    return res.json({
      success: true,
      permissions: perms,
      stats: {
        totalVideos: visibleVideos.length,
        publishedVideos: visibleVideos.filter((v) => v.status === 'published').length,
        draftVideos: visibleVideos.filter((v) => v.status === 'draft').length,
        featuredVideos: visibleVideos.filter((v) => v.featured).length,
        totalCategories: perms.isSuperAdmin ? categories.length : scopedCatIds.size,
        totalViews: visibleVideos.reduce((acc, v) => acc + v.viewsCount, 0),
        totalLikes: visibleVideos.reduce((acc, v) => acc + v.likesCount, 0),
        totalSizeBytes: visibleVideos.reduce((acc, v) => acc + v.sizeBytes, 0),
      },
      uploadLimits: {
        maxFileSizeMb: settings.maxFileSizeMb,
        allowedExtensions: settings.allowedExtensions,
      },
      storage: perms.canManageSettings
        ? {
            path: settings.storagePath,
            maxFileSizeMb: settings.maxFileSizeMb,
            allowedExtensions: settings.allowedExtensions,
            health: diskStats,
          }
        : null,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت آمار گالری' });
  }
});

galleryRouter.get('/gallery/admin/videos', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [categories, videos] = await Promise.all([listAllCategories(), listAllVideos()]);
    const perms = resolveGalleryPermissions(actor, categories);
    if (!perms.canViewGallery) {
      return res.status(403).json({ success: false, error: 'دسترسی به مدیریت گالری مجاز نیست.' });
    }
    const categoryMap = new Map(categories.map((c) => [c.id, c]));

    const scopedCatIds = getScopedCategoryIds(perms, categories);
    let visible = videos.filter((v) => canActorSeeAdminVideo(v, actor, perms, scopedCatIds));

    const statusFilter = String(req.query.status || '').trim();
    if (statusFilter === 'published' || statusFilter === 'draft' || statusFilter === 'uploading') {
      visible = visible.filter((v) => v.status === statusFilter);
    }
    const visFilter = String(req.query.visibility || '').trim();
    if (visFilter === 'public' || visFilter === 'internal' || visFilter === 'private') {
      visible = visible.filter((v) => v.visibility === visFilter);
    }

    const filtered = filterAndSortVideos(visible, req.query, categories);
    return res.json({
      success: true,
      permissions: perms,
      videos: filtered.map((v) => {
        const owner = isVideoOwner(v, actor);
        const privateBlocked = v.visibility === 'private' && !perms.isSuperAdmin && !owner;
        return {
          ...serializeVideoDto(v, categoryMap, {
            streamToken: createShortLivedStreamToken(v.id, actor.userId),
            includeInternal: true,
          }),
          canEdit:
            !privateBlocked &&
            (perms.isSuperAdmin ||
              owner ||
              Boolean(v.categoryId && perms.canEditCategoryIds.includes(v.categoryId))),
          canDelete:
            !privateBlocked &&
            (perms.isSuperAdmin ||
              isOwnedCategory(v.categoryId, perms) ||
              (perms.canDeleteVideos &&
                (owner || Boolean(v.categoryId && perms.canDeleteCategoryIds.includes(v.categoryId))))),
        };
      }),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت ویدیوها' });
  }
});

// Step 1 of streaming upload: validate metadata & RBAC, reserve record
galleryRouter.post('/gallery/admin/videos/init', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [settings, categories] = await Promise.all([getGallerySettings(), listAllCategories()]);
    const perms = resolveGalleryPermissions(actor, categories);
    const requestedCatIdPre = req.body?.categoryId ? String(req.body.categoryId).trim() : '';
    if (!perms.canUploadVideos && !(requestedCatIdPre && isOwnedCategory(requestedCatIdPre, perms))) {
      return res.status(403).json({ success: false, error: 'شما مجوز آپلود ویدیو ندارید.' });
    }

    const originalFilename = String(req.body?.filename || '').trim();
    const ext = sanitizeExtension(originalFilename);
    if (!ext || !settings.allowedExtensions.includes(ext)) {
      return res.status(400).json({
        success: false,
        error: `فرمت فایل مجاز نیست. فرمت‌های مجاز: ${settings.allowedExtensions.join(', ')}`,
      });
    }

    const sizeBytes = Number(req.body?.sizeBytes || 0);
    const maxBytes = settings.maxFileSizeMb * 1024 * 1024;
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
      return res.status(400).json({ success: false, error: 'اندازه فایل نامعتبر است.' });
    }
    if (sizeBytes > maxBytes) {
      return res.status(413).json({
        success: false,
        error: `حجم فایل بیش از سقف مجاز (${settings.maxFileSizeMb} مگابایت) است.`,
      });
    }

    const requestedCatId = req.body?.categoryId ? String(req.body.categoryId).trim() : '';
    if (!requestedCatId) {
      return res.status(400).json({
        success: false,
        error: 'برای آپلود ویدیو ابتدا باید وارد یکی از دسته‌بندی‌ها یا زیر دسته‌بندی‌ها شوید.',
      });
    }
    const cat = categories.find((c) => c.id === requestedCatId);
    if (!cat) return res.status(400).json({ success: false, error: 'دسته‌بندی انتخاب‌شده وجود ندارد.' });
    if (!perms.isSuperAdmin && !perms.canUploadToCategoryIds.includes(requestedCatId)) {
      return res.status(403).json({
        success: false,
        error: 'شما مجوز آپلود در این دسته‌بندی را ندارید.',
      });
    }

    const baseRoot = path.resolve(settings.storagePath);
    const targetStorageRoot = await ensureCategoryDirectory(requestedCatId, categories, baseRoot);
    const pathCheck = isStoragePathAllowed(targetStorageRoot);
    if (!pathCheck.ok || !isConfinedPath(baseRoot, pathCheck.resolved)) {
      return res.status(500).json({ success: false, error: pathCheck.error || 'مسیر ذخیره‌سازی سرور نامعتبر است.' });
    }

    const id = `vid-${crypto.randomBytes(6).toString('hex')}`;
    const storedFilename = `${id}-${Date.now()}.${ext}`;
    const now = new Date().toISOString();
    const title =
      String(req.body?.title || '').trim().slice(0, 255) ||
      path.basename(originalFilename, path.extname(originalFilename)).replace(/[_-]+/g, ' ').trim() ||
      'ویدیوی بدون عنوان';

    const video: VideoItem = {
      id,
      title,
      description: String(req.body?.description || '').trim().slice(0, 4000),
      categoryId: requestedCatId,
      tags: normalizeTags(req.body?.tags),
      department: String(req.body?.department || '').trim().slice(0, 128),
      speaker: String(req.body?.speaker || '').trim().slice(0, 128),
      visibility:
        req.body?.visibility === 'private'
          ? 'private'
          : req.body?.visibility === 'internal'
          ? 'internal'
          : 'public',
      status: 'uploading',
      featured: Boolean(req.body?.featured) && perms.canFeatureHome,
      allowDownload: req.body?.allowDownload !== undefined ? Boolean(req.body.allowDownload) : true,
      allowShare: req.body?.allowShare !== undefined ? Boolean(req.body.allowShare) : true,
      allowLike: req.body?.allowLike !== undefined ? Boolean(req.body.allowLike) : true,
      originalFilename: originalFilename.slice(0, 255),
      storedFilename,
      storageRoot: pathCheck.resolved,
      thumbnailFilename: '',
      mimeType: getMimeForExtension(ext),
      extension: ext,
      sizeBytes,
      durationSeconds: Math.max(0, Number(req.body?.durationSeconds || 0) || 0),
      width: Math.max(0, Math.round(Number(req.body?.width || 0) || 0)),
      height: Math.max(0, Math.round(Number(req.body?.height || 0) || 0)),
      viewsCount: 0,
      likesCount: 0,
      uploadedById: actor.userId,
      uploadedByName: actor.fullName,
      uploadedByUsername: actor.username,
      createdAt: now,
      updatedAt: now,
    };

    await createVideoRecord(video);
    return res.status(201).json({
      success: true,
      videoId: video.id,
      uploadUrl: `/api/gallery/admin/videos/${encodeURIComponent(video.id)}/binary`,
      thumbnailUrl: `/api/gallery/admin/videos/${encodeURIComponent(video.id)}/thumbnail`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در آماده‌سازی آپلود ویدیو' });
  }
});

// Step 2 of streaming upload: pipe raw binary stream directly to disk with size cap
galleryRouter.put('/gallery/admin/videos/:id/binary', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const videoId = String(req.params.id || '');
  const video = await getVideoById(videoId);
  if (!video) return res.status(404).json({ success: false, error: 'رکورد آپلود یافت نشد.' });
  if (!actor.isSuperAdmin && video.uploadedById !== actor.userId) {
    return res.status(403).json({ success: false, error: 'دسترسی به این آپلود مجاز نیست.' });
  }

  const settings = await getGallerySettings();
  const maxBytes = settings.maxFileSizeMb * 1024 * 1024;
  const destPath = getSafeMediaFilePath(video.storageRoot, video.storedFilename);
  if (!destPath) return res.status(400).json({ success: false, error: 'مسیر فایل نامعتبر است.' });

  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
  const writeStream = fs.createWriteStream(destPath);
  let received = 0;
  let aborted = false;

  const cleanupPartial = () => {
    try {
      writeStream.destroy();
    } catch {}
    try {
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    } catch {}
  };

  req.on('data', (chunk: Buffer) => {
    if (aborted) return;
    received += chunk.length;
    if (received > maxBytes) {
      aborted = true;
      cleanupPartial();
      if (!res.headersSent) {
        res.status(413).json({ success: false, error: 'حجم فایل بیش از حد مجاز است.' });
      }
      req.destroy();
    }
  });

  req.on('aborted', () => {
    if (!aborted) {
      aborted = true;
      cleanupPartial();
    }
  });

  req.on('error', () => {
    if (!aborted) {
      aborted = true;
      cleanupPartial();
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: 'خطا در دریافت جریان فایل' });
      }
    }
  });

  writeStream.on('error', () => {
    if (!aborted) {
      aborted = true;
      cleanupPartial();
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: 'خطا در نوشتن فایل روی سرور' });
      }
    }
  });

  writeStream.on('finish', async () => {
    if (aborted) return;
    try {
      const targetStatus = req.query.draft === 'true' ? 'draft' : 'published';
      const updated = await updateVideoRecord(video.id, {
        sizeBytes: received,
        status: targetStatus,
      });
      const categories = await listAllCategories();
      const catMap = new Map(categories.map((c) => [c.id, c]));
      const catName = video.categoryId ? catMap.get(video.categoryId)?.name || '' : '';
      const userAgent = String(req.headers['user-agent'] || '');

      await addAuditLog({
        userName: actor.username,
        userRole: actor.role,
        category: 'gallery',
        action: 'VIDEO_UPLOADED',
        target: video.title,
        status: 'success',
        ipAddress: actor.clientIp,
        userAgent,
        details: `آپلود ویدیو "${video.title}" (${Math.round((received / (1024 * 1024)) * 100) / 100} MB)`,
      }).catch(() => {});

      await addMediaUploadAuditLog({
        mediaType: 'video',
        action: 'uploaded',
        mediaId: video.id,
        mediaTitle: video.title,
        categoryId: video.categoryId || null,
        categoryName: catName,
        fileName: video.originalFilename || video.storedFilename || `${video.id}.${video.extension}`,
        extension: video.extension || '',
        mimeType: video.mimeType || '',
        fileSizeBytes: received,
        status: targetStatus,
        visibility: video.visibility || 'public',
        uploadedBy: actor.username,
        userId: actor.userId,
        userRole: actor.role,
        clientIp: actor.clientIp,
        userAgent,
      }).catch(() => {});

      if (updated && targetStatus === 'published' && updated.visibility !== 'private' && updated.categoryId) {
        void notifyCategorySubscribers(updated, catMap.get(updated.categoryId));
      }
      return res.json({
        success: true,
        video: updated
          ? serializeVideoDto(updated, catMap, {
              streamToken: createShortLivedStreamToken(updated.id, actor.userId),
              includeInternal: true,
            })
          : null,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطا در نهایی‌سازی ویدیو' });
    }
  });

  req.pipe(writeStream);
});

// Step 3 (optional): upload auto-captured or custom poster thumbnail (binary or base64 data URL)
galleryRouter.post(
  '/gallery/admin/videos/:id/thumbnail',
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '8mb' }),
  async (req: Request, res: Response) => {
    const actor = await requireActor(req, res);
    if (!actor) return;
    const video = await getVideoById(String(req.params.id || ''));
    if (!video) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });

    const categories = await listAllCategories();
    const perms = resolveGalleryPermissions(actor, categories);
    const owner = isVideoOwner(video, actor);
    const allowed =
      video.visibility === 'private'
        ? perms.isSuperAdmin || owner
        : perms.isSuperAdmin ||
          owner ||
          Boolean(video.categoryId && perms.canEditCategoryIds.includes(video.categoryId));
    if (!allowed) return res.status(403).json({ success: false, error: 'مجوز تغییر کاور ویدیو ندارید.' });

    try {
      let buf: Buffer | null = null;
      let ext = 'jpg';

      if (Buffer.isBuffer(req.body) && req.body.length > 0) {
        buf = req.body;
        const ct = String(req.headers['content-type'] || '');
        ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
      } else if (req.body && typeof req.body === 'object' && typeof req.body.dataUrl === 'string') {
        const match = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i.exec(req.body.dataUrl);
        if (!match) return res.status(400).json({ success: false, error: 'فرمت تصویر نامعتبر است.' });
        ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
        buf = Buffer.from(match[2], 'base64');
      }

      if (!buf || buf.length === 0 || buf.length > 8 * 1024 * 1024) {
        return res.status(400).json({ success: false, error: 'تصویر کاور نامعتبر یا بیش از ۸ مگابایت است.' });
      }

      // Basic magic-byte check
      const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
      const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
      const isWebp = buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
      if (!isJpeg && !isPng && !isWebp) {
        return res.status(400).json({ success: false, error: 'محتوای فایل تصویر معتبر نیست.' });
      }
      ext = isPng ? 'png' : isWebp ? 'webp' : 'jpg';

      const thumbDir = path.join(video.storageRoot, 'thumbnails');
      await fs.promises.mkdir(thumbDir, { recursive: true });
      const thumbFilename = `${video.id}-${Date.now()}.${ext}`;
      const thumbPath = getSafeMediaFilePath(video.storageRoot, thumbFilename, 'thumbnails');
      if (!thumbPath) return res.status(400).json({ success: false, error: 'مسیر کاور نامعتبر است.' });

      if (video.thumbnailFilename) {
        const oldPath = getSafeMediaFilePath(video.storageRoot, video.thumbnailFilename, 'thumbnails');
        if (oldPath && fs.existsSync(oldPath)) {
          try { await fs.promises.unlink(oldPath); } catch {}
        }
      }

      const hadPreviousThumb = Boolean(video.thumbnailFilename);
      await fs.promises.writeFile(thumbPath, buf);
      await updateVideoRecord(video.id, { thumbnailFilename: thumbFilename });

      const catName = video.categoryId ? categories.find((c) => c.id === video.categoryId)?.name || '' : '';
      await addMediaUploadAuditLog({
        mediaType: 'video_thumbnail',
        action: hadPreviousThumb ? 'replaced' : 'uploaded',
        mediaId: video.id,
        mediaTitle: video.title,
        categoryId: video.categoryId || null,
        categoryName: catName,
        fileName: thumbFilename,
        extension: ext,
        mimeType: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg',
        fileSizeBytes: buf.length,
        status: 'success',
        visibility: video.visibility || 'public',
        uploadedBy: actor.username,
        userId: actor.userId,
        userRole: actor.role,
        clientIp: actor.clientIp,
        userAgent: String(req.headers['user-agent'] || ''),
      }).catch(() => {});

      return res.json({
        success: true,
        thumbnailUrl: `/api/gallery/thumbnail/${encodeURIComponent(video.id)}?v=${Date.now()}`,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطا در ذخیره کاور ویدیو' });
    }
  }
);

galleryRouter.put('/gallery/admin/videos/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const video = await getVideoById(String(req.params.id || ''));
    if (!video) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });

    const categories = await listAllCategories();
    const perms = resolveGalleryPermissions(actor, categories);
    const owner = isVideoOwner(video, actor);
    const canEdit =
      video.visibility === 'private'
        ? perms.isSuperAdmin || owner
        : perms.isSuperAdmin ||
          owner ||
          Boolean(video.categoryId && perms.canEditCategoryIds.includes(video.categoryId));
    if (!canEdit) return res.status(403).json({ success: false, error: 'مجوز ویرایش این ویدیو را ندارید.' });

    const patch: Partial<VideoItem> = {};
    if (req.body?.title !== undefined) {
      const t = String(req.body.title).trim().slice(0, 255);
      if (!t) return res.status(400).json({ success: false, error: 'عنوان ویدیو نمی‌تواند خالی باشد.' });
      patch.title = t;
    }
    if (req.body?.description !== undefined) patch.description = String(req.body.description).trim().slice(0, 4000);
    if (req.body?.tags !== undefined) patch.tags = normalizeTags(req.body.tags);
    if (req.body?.department !== undefined) patch.department = String(req.body.department).trim().slice(0, 128);
    if (req.body?.speaker !== undefined) patch.speaker = String(req.body.speaker).trim().slice(0, 128);
    if (
      req.body?.visibility === 'public' ||
      req.body?.visibility === 'internal' ||
      req.body?.visibility === 'private'
    ) {
      patch.visibility = req.body.visibility;
    }
    if (req.body?.status === 'published' || req.body?.status === 'draft') patch.status = req.body.status;
    if (req.body?.featured !== undefined) {
      const wantsFeatured = Boolean(req.body.featured);
      if (wantsFeatured !== video.featured) {
        if (!perms.canFeatureHome) {
          return res.status(403).json({
            success: false,
            error: 'شما مجوز انتخاب ویدیوی ویژه صفحه اصلی را در RBAC ندارید.',
          });
        }
        patch.featured = wantsFeatured;
      }
    }
    if (req.body?.allowDownload !== undefined) patch.allowDownload = Boolean(req.body.allowDownload);
    if (req.body?.allowShare !== undefined) patch.allowShare = Boolean(req.body.allowShare);
    if (req.body?.allowLike !== undefined) patch.allowLike = Boolean(req.body.allowLike);
    if (req.body?.categoryId !== undefined) {
      const nextCatId = req.body.categoryId ? String(req.body.categoryId) : null;
      if (nextCatId) {
        if (!categories.some((c) => c.id === nextCatId)) {
          return res.status(400).json({ success: false, error: 'دسته‌بندی مقصد یافت نشد.' });
        }
        if (!perms.isSuperAdmin && !perms.canUploadToCategoryIds.includes(nextCatId)) {
          return res.status(403).json({ success: false, error: 'مجوز انتقال ویدیو به این دسته‌بندی را ندارید.' });
        }
      }
      patch.categoryId = nextCatId;
    }

    const updated = await updateVideoRecord(video.id, patch);

    // Clear featured link from old category if video moved elsewhere
    if (patch.categoryId !== undefined && patch.categoryId !== video.categoryId) {
      await clearFeaturedVideoFromCategories(video.id);
    }

    // Handle per-category featured video selection (max 1 featured video per category)
    if (req.body?.categoryFeatured !== undefined && updated?.categoryId) {
      const wantsCatFeatured = Boolean(req.body.categoryFeatured);
      if (wantsCatFeatured) {
        await setCategoryFeaturedVideo(updated.categoryId, updated.id);
      } else {
        const currentCat = categories.find((c) => c.id === updated.categoryId);
        if (currentCat?.featuredVideoId === updated.id) {
          await setCategoryFeaturedVideo(updated.categoryId, null);
        }
      }
    }

    await addAuditLog({
      user: actor.username,
      userRole: actor.role,
      category: 'gallery',
      action: 'VIDEO_UPDATED',
      target: updated?.title || video.title,
      status: 'success',
      ipAddress: actor.clientIp,
      details: `ویرایش مشخصات ویدیو: ${updated?.title || video.title}`,
    }).catch(() => {});

    const refreshedCats = await listAllCategories();
    const catMap = new Map(refreshedCats.map((c) => [c.id, c]));
    const becameVisible =
      (video.status === 'draft' && updated?.status === 'published') ||
      (video.visibility === 'private' && updated?.visibility !== 'private');
    if (
      updated &&
      becameVisible &&
      updated.status === 'published' &&
      updated.visibility !== 'private' &&
      updated.categoryId
    ) {
      void notifyCategorySubscribers(updated, catMap.get(updated.categoryId));
    }
    return res.json({
      success: true,
      video: updated
        ? serializeVideoDto(updated, catMap, {
            streamToken: createShortLivedStreamToken(updated.id, actor.userId),
            includeInternal: true,
          })
        : null,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در ویرایش ویدیو' });
  }
});

galleryRouter.delete('/gallery/admin/videos/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const video = await getVideoById(String(req.params.id || ''));
    if (!video) return res.status(404).json({ success: false, error: 'ویدیو یافت نشد.' });

    const categories = await listAllCategories();
    const perms = resolveGalleryPermissions(actor, categories);
    const owner = isVideoOwner(video, actor);
    const canDelete =
      video.visibility === 'private'
        ? perms.isSuperAdmin || owner
        : perms.isSuperAdmin ||
          isOwnedCategory(video.categoryId, perms) ||
          (perms.canDeleteVideos &&
            (owner ||
              Boolean(video.categoryId && perms.canDeleteCategoryIds.includes(video.categoryId))));
    if (!canDelete) return res.status(403).json({ success: false, error: 'مجوز حذف این ویدیو را ندارید.' });

    await deleteVideoRecordAndFiles(video.id, actor);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در حذف ویدیو' });
  }
});

// Bulk update or delete selected videos (per-item RBAC & private ownership enforced)
galleryRouter.post('/gallery/admin/videos/bulk', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const rawIds: unknown = req.body?.videoIds;
    const action = req.body?.action === 'delete' ? 'delete' : 'update';
    const videoIds = Array.isArray(rawIds)
      ? Array.from(new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean))).slice(0, 200)
      : [];
    if (videoIds.length === 0) {
      return res.status(400).json({ success: false, error: 'هیچ ویدیویی انتخاب نشده است.' });
    }

    const categories = await listAllCategories();
    const perms = resolveGalleryPermissions(actor, categories);
    if (!perms.canViewGallery) {
      return res.status(403).json({ success: false, error: 'دسترسی غیرمجاز' });
    }

    const rawPatch = req.body?.patch && typeof req.body.patch === 'object' ? req.body.patch : {};
    const updatePatch: Partial<VideoItem> = {};
    if (action === 'update') {
      if (
        rawPatch.visibility === 'public' ||
        rawPatch.visibility === 'internal' ||
        rawPatch.visibility === 'private'
      ) {
        updatePatch.visibility = rawPatch.visibility;
      }
      if (rawPatch.status === 'published' || rawPatch.status === 'draft') {
        updatePatch.status = rawPatch.status;
      }
      if (rawPatch.featured !== undefined) {
        if (!perms.canFeatureHome) {
          return res.status(403).json({
            success: false,
            error: 'شما مجوز انتخاب ویدیوی ویژه صفحه اصلی را در RBAC ندارید.',
          });
        }
        updatePatch.featured = Boolean(rawPatch.featured);
      }
      if (rawPatch.allowDownload !== undefined) updatePatch.allowDownload = Boolean(rawPatch.allowDownload);
      if (rawPatch.allowShare !== undefined) updatePatch.allowShare = Boolean(rawPatch.allowShare);
      if (rawPatch.allowLike !== undefined) updatePatch.allowLike = Boolean(rawPatch.allowLike);
      if (rawPatch.categoryId !== undefined) {
        const nextCatId = rawPatch.categoryId ? String(rawPatch.categoryId).trim() : null;
        if (nextCatId) {
          if (!categories.some((c) => c.id === nextCatId)) {
            return res.status(400).json({ success: false, error: 'دسته‌بندی مقصد یافت نشد.' });
          }
          if (!perms.isSuperAdmin && !perms.canUploadToCategoryIds.includes(nextCatId)) {
            return res.status(403).json({ success: false, error: 'مجوز انتقال ویدیوها به این دسته‌بندی را ندارید.' });
          }
        }
        updatePatch.categoryId = nextCatId;
      }
      if (Object.keys(updatePatch).length === 0) {
        return res.status(400).json({ success: false, error: 'هیچ تغییری برای اعمال انتخاب نشده است.' });
      }
    }

    let processedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    for (const vidId of videoIds) {
      const video = await getVideoById(vidId);
      if (!video) {
        skippedCount += 1;
        errors.push(`ویدیو یافت نشد: ${vidId}`);
        continue;
      }
      const owner = isVideoOwner(video, actor);
      if (action === 'delete') {
        const canDelete =
          video.visibility === 'private'
            ? perms.isSuperAdmin || owner
            : perms.isSuperAdmin ||
              isOwnedCategory(video.categoryId, perms) ||
              (perms.canDeleteVideos &&
                (owner || Boolean(video.categoryId && perms.canDeleteCategoryIds.includes(video.categoryId))));
        if (!canDelete) {
          skippedCount += 1;
          errors.push(`عدم مجوز حذف: ${video.title}`);
          continue;
        }
        await deleteVideoRecordAndFiles(video.id, actor);
        processedCount += 1;
      } else {
        const canEdit =
          video.visibility === 'private'
            ? perms.isSuperAdmin || owner
            : perms.isSuperAdmin ||
              owner ||
              Boolean(video.categoryId && perms.canEditCategoryIds.includes(video.categoryId));
        if (!canEdit) {
          skippedCount += 1;
          errors.push(`عدم مجوز ویرایش: ${video.title}`);
          continue;
        }
        const updated = await updateVideoRecord(video.id, updatePatch);
        const becameVisible =
          (video.status === 'draft' && updated?.status === 'published') ||
          (video.visibility === 'private' && updated?.visibility !== 'private');
        if (
          updated &&
          becameVisible &&
          updated.status === 'published' &&
          updated.visibility !== 'private' &&
          updated.categoryId
        ) {
          void notifyCategorySubscribers(
            updated,
            categories.find((c) => c.id === updated.categoryId)
          );
        }
        processedCount += 1;
      }
    }

    await addAuditLog({
      user: actor.username,
      userRole: actor.role,
      category: 'gallery',
      action: action === 'delete' ? 'VIDEO_BULK_DELETED' : 'VIDEO_BULK_UPDATED',
      target: `${processedCount} videos`,
      status: processedCount > 0 ? 'success' : 'failed',
      ipAddress: actor.clientIp,
      details:
        action === 'delete'
          ? `حذف دسته‌جمعی ${processedCount} ویدیو (${skippedCount} رد شده)`
          : `ویرایش دسته‌جمعی ${processedCount} ویدیو (${skippedCount} رد شده)`,
    }).catch(() => {});

    return res.json({
      success: true,
      processedCount,
      skippedCount,
      errors: errors.slice(0, 10),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در اجرای عملیات دسته‌جمعی' });
  }
});

// Categories management
galleryRouter.get('/gallery/admin/categories', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [settings, categories, videos] = await Promise.all([
      getGallerySettings(),
      listAllCategories(),
      listAllVideos(),
    ]);
    const perms = resolveGalleryPermissions(actor, categories);
    const counts = new Map<string, number>();
    const directSizes = new Map<string, number>();
    for (const v of videos) {
      if (!v.categoryId) continue;
      if (v.visibility === 'private' && !perms.isSuperAdmin && !isVideoOwner(v, actor)) continue;
      counts.set(v.categoryId, (counts.get(v.categoryId) || 0) + 1);
      directSizes.set(v.categoryId, (directSizes.get(v.categoryId) || 0) + (Number(v.sizeBytes) || 0));
    }
    const subCounts = new Map<string, number>();
    for (const c of categories) {
      if (c.parentId) subCounts.set(c.parentId, (subCounts.get(c.parentId) || 0) + 1);
    }

    const canManageGlobalPaths = perms.isSuperAdmin || perms.canManageSettings || perms.canManageCategories;
    const isGlobalCatViewer = perms.isSuperAdmin || perms.canManageCategories;
    const scopedCatIds = getScopedCategoryIds(perms, categories);

    const formattedCategories = categories.map((c) => {
      const hasParentAccess = Boolean(
        c.parentId && (perms.canUploadToCategoryIds.includes(c.parentId) || perms.canEditCategoryIds.includes(c.parentId))
      );
      const isOwned = isOwnedCategory(c.id, perms);
      const canUpload = perms.isSuperAdmin || isOwned || perms.canUploadToCategoryIds.includes(c.id);
      const canEditOwnSub = Boolean(
        c.parentId && c.createdBy === actor.username && (hasParentAccess || perms.canEditCategoryIds.includes(c.id))
      );
      const hasAccess =
        isGlobalCatViewer ||
        isOwned ||
        scopedCatIds.has(c.id) ||
        canUpload ||
        perms.canEditCategoryIds.includes(c.id) ||
        canEditOwnSub;
      const canViewPath =
        canManageGlobalPaths || isOwned || canUpload || perms.canEditCategoryIds.includes(c.id);
      const effectiveStoragePath = canViewPath
        ? resolveCategoryStorageRoot(c.id, categories, settings.storagePath)
        : undefined;
      const folderName = sanitizeFolderSegment(c.storagePath || c.slug || c.name, c.slug || c.id);
      const descendantIds = getCategoryDescendantIds(c.id, categories);
      let totalSizeBytes = 0;
      let totalVideoCount = 0;
      for (const id of descendantIds) {
        totalSizeBytes += directSizes.get(id) || 0;
        totalVideoCount += counts.get(id) || 0;
      }
      return {
        ...c,
        storagePath: canViewPath ? c.storagePath : '',
        folderName: canViewPath ? folderName : undefined,
        effectiveStoragePath,
        videoCount: counts.get(c.id) || 0,
        totalVideoCount,
        sizeBytes: directSizes.get(c.id) || 0,
        totalSizeBytes,
        subcategoryCount: subCounts.get(c.id) || 0,
        hasAccess,
        isOwned,
        canUpload,
        canCreateSubcategory:
          perms.isSuperAdmin ||
          perms.canManageCategories ||
          isOwned ||
          perms.canUploadToCategoryIds.includes(c.id) ||
          perms.canEditCategoryIds.includes(c.id),
        canManageStoragePath: canManageGlobalPaths,
        canEdit: perms.isSuperAdmin || perms.canManageCategories || isOwned || canEditOwnSub,
        canDelete: perms.isSuperAdmin || perms.canManageCategories || isOwned || canEditOwnSub,
      };
    });

    const visibleCategories = isGlobalCatViewer
      ? formattedCategories
      : formattedCategories.filter((c) => c.hasAccess);

    return res.json({
      success: true,
      permissions: perms,
      defaultStoragePath: canManageGlobalPaths || perms.canUploadVideos ? settings.storagePath : undefined,
      categories: visibleCategories,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت دسته‌بندی‌ها' });
  }
});

galleryRouter.post('/gallery/admin/categories', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const [settings, categories] = await Promise.all([getGallerySettings(), listAllCategories()]);
  const perms = resolveGalleryPermissions(actor, categories);
  const body = { ...(req.body || {}) };
  const requestedParentId = body.parentId ? String(body.parentId).trim() : null;

  const isGlobalCatAdmin = perms.isSuperAdmin || perms.canManageCategories;
  if (!isGlobalCatAdmin) {
    const canCreateTopLevel = !requestedParentId && perms.canCreateCategories;
    const canCreateUnderParent = Boolean(
      requestedParentId &&
        (isOwnedCategory(requestedParentId, perms) ||
          perms.canUploadToCategoryIds.includes(requestedParentId) ||
          perms.canEditCategoryIds.includes(requestedParentId))
    );
    if (!canCreateTopLevel && !canCreateUnderParent) {
      return res.status(403).json({
        success: false,
        error: 'شما مجوز ایجاد دسته‌بندی در این بخش را ندارید.',
      });
    }
    // Non-global category creators cannot assign arbitrary RBAC groups/users
    body.allowedGroupIds = [];
    body.allowedUserIds = [];
    if (requestedParentId) {
      const parentCat = categories.find((c) => c.id === requestedParentId);
      if (parentCat?.visibility === 'internal') body.visibility = 'internal';
    }
  }

  try {
    const created = await createCategory(body, actor);
    const updatedCats = await listAllCategories();
    const effectiveStoragePath = resolveCategoryStorageRoot(created.id, updatedCats, settings.storagePath);
    const folderName = sanitizeFolderSegment(created.storagePath || created.slug || created.name, created.slug || created.id);
    return res.status(201).json({
      success: true,
      category: { ...created, folderName, effectiveStoragePath },
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ایجاد دسته‌بندی' });
  }
});

galleryRouter.put('/gallery/admin/categories/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categoryId = String(req.params.id || '');
  const [settings, categories] = await Promise.all([getGallerySettings(), listAllCategories()]);
  const perms = resolveGalleryPermissions(actor, categories);
  const existing = categories.find((c) => c.id === categoryId);
  if (!existing) {
    return res.status(404).json({ success: false, error: 'دسته‌بندی مورد نظر یافت نشد.' });
  }

  const body = { ...(req.body || {}) };
  const isGlobalCatAdmin = perms.isSuperAdmin || perms.canManageCategories;
  if (!isGlobalCatAdmin) {
    const isOwned = isOwnedCategory(existing.id, perms);
    const canEditOwnSub = Boolean(
      existing.parentId &&
        existing.createdBy === actor.username &&
        (perms.canUploadToCategoryIds.includes(existing.parentId) ||
          perms.canEditCategoryIds.includes(existing.id))
    );
    if (!isOwned && !canEditOwnSub) {
      return res.status(403).json({ success: false, error: 'شما مجوز ویرایش این دسته‌بندی را ندارید.' });
    }
    delete body.parentId;
    delete body.allowedGroupIds;
    delete body.allowedUserIds;
    if (!isOwned) {
      delete body.visibility;
    } else if (existing.parentId) {
      const parentCat = categories.find((c) => c.id === existing.parentId);
      if (parentCat?.visibility === 'internal') delete body.visibility;
    }
  }

  try {
    const updated = await updateCategory(categoryId, body, actor);
    const updatedCats = await listAllCategories();
    const effectiveStoragePath = resolveCategoryStorageRoot(updated.id, updatedCats, settings.storagePath);
    const folderName = sanitizeFolderSegment(updated.storagePath || updated.slug || updated.name, updated.slug || updated.id);
    return res.json({ success: true, category: { ...updated, folderName, effectiveStoragePath } });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ویرایش دسته‌بندی' });
  }
});

galleryRouter.delete('/gallery/admin/categories/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categoryId = String(req.params.id || '');
  const categories = await listAllCategories();
  const perms = resolveGalleryPermissions(actor, categories);
  const existing = categories.find((c) => c.id === categoryId);
  if (!existing) {
    return res.status(404).json({ success: false, error: 'دسته‌بندی مورد نظر یافت نشد.' });
  }
  const isGlobalCatAdmin = perms.isSuperAdmin || perms.canManageCategories;
  const isOwned = isOwnedCategory(existing.id, perms);
  const canDeleteOwnSub = Boolean(
    existing.parentId &&
      existing.createdBy === actor.username &&
      (perms.canUploadToCategoryIds.includes(existing.parentId) ||
        perms.canEditCategoryIds.includes(existing.id))
  );
  if (!isGlobalCatAdmin && !isOwned && !canDeleteOwnSub) {
    return res.status(403).json({ success: false, error: 'شما مجوز حذف این دسته‌بندی را ندارید.' });
  }
  try {
    const moveTo = req.query.moveTo ? String(req.query.moveTo) : null;
    const result = await deleteCategory(categoryId, moveTo, actor);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در حذف دسته‌بندی' });
  }
});

galleryRouter.get('/gallery/admin/subjects', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listAllCategories();
  const perms = resolveGalleryPermissions(actor, categories);
  if (!perms.isSuperAdmin && !perms.canManageCategories && !perms.canManageSettings) {
    return res.status(403).json({ success: false, error: 'دسترسی غیرمجاز' });
  }
  try {
    const subjects = await listRbacSubjectsForGallery();
    return res.json({ success: true, ...subjects });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت کاربران و گروه‌ها' });
  }
});

// Storage & Portal Settings (Super Admin / canManageGallerySettings)
galleryRouter.get('/gallery/settings', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listAllCategories();
  const perms = resolveGalleryPermissions(actor, categories);
  if (!perms.canManageSettings) {
    return res.status(403).json({ success: false, error: 'شما مجوز مشاهده تنظیمات مسیر ذخیره‌سازی سرور را ندارید.' });
  }
  try {
    const settings = await getGallerySettings();
    const health = await testStoragePath(settings.storagePath, false);
    return res.json({ success: true, settings, health });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در خواندن تنظیمات' });
  }
});

galleryRouter.put('/gallery/settings', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listAllCategories();
  const perms = resolveGalleryPermissions(actor, categories);
  if (!perms.canManageSettings) {
    return res.status(403).json({ success: false, error: 'شما مجوز تغییر تنظیمات مسیر ذخیره‌سازی سرور را ندارید.' });
  }
  try {
    const updated = await updateGallerySettings(req.body || {}, actor);
    const health = await testStoragePath(updated.storagePath, false);
    return res.json({ success: true, settings: updated, health });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'خطا در ذخیره تنظیمات گالری' });
  }
});

galleryRouter.post('/gallery/settings/test-path', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listAllCategories();
  const perms = resolveGalleryPermissions(actor, categories);
  if (!perms.canManageSettings && !perms.canManageCategories && !perms.isSuperAdmin) {
    return res.status(403).json({ success: false, error: 'دسترسی غیرمجاز' });
  }
  try {
    const targetPath = String(req.body?.storagePath || '').trim();
    const createIfMissing = Boolean(req.body?.createIfMissing);
    const result = await testStoragePath(targetPath, createIfMissing);
    return res.json({ success: true, result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در بررسی مسیر' });
  }
});

// ============================================================
// Video Reports (Public Submit + Scoped Admin / Super Admin Review)
// ============================================================

const reportCooldowns = new Map<string, number>();

function checkReportCooldown(key: string, ttlMs = 30_000): boolean {
  const now = Date.now();
  const last = reportCooldowns.get(key) || 0;
  if (now - last < ttlMs) return false;
  reportCooldowns.set(key, now);
  if (reportCooldowns.size > 5000) {
    for (const [k, ts] of reportCooldowns.entries()) {
      if (now - ts > 600_000) reportCooldowns.delete(k);
    }
  }
  return true;
}

function getReportScopedCategoryIds(
  perms: ReturnType<typeof resolveGalleryPermissions>,
  categories: VideoCategory[]
): Set<string> {
  if (perms.isSuperAdmin) {
    return new Set(categories.map((c) => c.id));
  }
  return new Set<string>([
    ...perms.allowedCategoryIds,
    ...perms.canUploadToCategoryIds,
    ...perms.canEditCategoryIds,
    ...perms.canDeleteCategoryIds,
    ...perms.ownedCategoryIds,
  ]);
}

function canActorManageReport(
  report: { categoryId: string | null; videoId: string },
  video: VideoItem | null,
  actor: VideoGalleryActor,
  perms: ReturnType<typeof resolveGalleryPermissions>,
  categories: VideoCategory[]
): { canView: boolean; canAct: boolean; canUnpublish: boolean; canDeleteVideo: boolean } {
  if (perms.isSuperAdmin) {
    return { canView: true, canAct: true, canUnpublish: true, canDeleteVideo: true };
  }
  if (!perms.canViewReports) {
    return { canView: false, canAct: false, canUnpublish: false, canDeleteVideo: false };
  }
  const effectiveCategoryId = video?.categoryId ?? report.categoryId;
  const scopedCatIds = getReportScopedCategoryIds(perms, categories);
  const isOwnedCat = isOwnedCategory(effectiveCategoryId, perms);
  const inScopedCat = Boolean(
    isOwnedCat || (effectiveCategoryId && scopedCatIds.has(effectiveCategoryId))
  );
  const ownsVideo = video ? isVideoOwner(video, actor) : false;
  const canView = inScopedCat || ownsVideo;
  if (!canView) {
    return { canView: false, canAct: false, canUnpublish: false, canDeleteVideo: false };
  }
  const canEditCat = Boolean(
    perms.canManageCategories ||
      isOwnedCat ||
      (perms.canEditVideos &&
        effectiveCategoryId &&
        perms.canEditCategoryIds.includes(effectiveCategoryId))
  );
  const canDeleteCat = Boolean(
    isOwnedCat ||
      (perms.canDeleteVideos &&
        effectiveCategoryId &&
        perms.canDeleteCategoryIds.includes(effectiveCategoryId))
  );
  return {
    canView: true,
    canAct: canEditCat || canDeleteCat || ownsVideo || perms.canManageSettings,
    canUnpublish: canEditCat || ownsVideo,
    canDeleteVideo: canDeleteCat || ownsVideo,
  };
}

galleryRouter.post('/gallery/public/videos/:id/report', async (req: Request, res: Response) => {
  try {
    const videoId = String(req.params.id || '').trim();
    if (!videoId) {
      return res.status(400).json({ success: false, error: 'شناسه ویدیو نامعتبر است.' });
    }
    const video = await getVideoById(videoId);
    if (!video) {
      return res.status(404).json({ success: false, error: 'ویدیوی مورد نظر یافت نشد.' });
    }
    const actor = await resolveOptionalActor(req);
    const clientIp = extractClientIp(req);
    const cooldownKey = `${actor?.userId || clientIp}:${videoId}`;
    if (!checkReportCooldown(cooldownKey, 20_000)) {
      return res.status(429).json({
        success: false,
        error: 'لطفاً چند لحظه صبر کنید و سپس دوباره گزارش ثبت کنید.',
      });
    }

    const rawReason = String(req.body?.reason || '').trim() as VideoReportReason;
    if (!ALLOWED_VIDEO_REPORT_REASONS.includes(rawReason)) {
      return res.status(400).json({
        success: false,
        error: 'دلیل گزارش نامعتبر است.',
      });
    }
    const description = '';
    const categories = await listAllCategories();
    const category = video.categoryId ? categories.find((c) => c.id === video.categoryId) : null;

    const report = await createVideoReport({
      video,
      category,
      reason: rawReason,
      description,
      actor,
      clientIp,
    });

    await addAuditLog({
      user_name: actor?.username || `guest:${clientIp}`,
      action: 'VIDEO_REPORT_SUBMITTED',
      category: 'video_gallery',
      target: video.title,
      status: 'warning',
      details: `Video report ${report.id} submitted for "${video.title}" (reason=${rawReason}).`,
    }).catch(() => {});

    return res.status(201).json({ success: true, report });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در ثبت گزارش ویدیو' });
  }
});

galleryRouter.get('/gallery/admin/reports/stats', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [categories, allVideos, allReports] = await Promise.all([
      listAllCategories(),
      listAllVideos(),
      listAllVideoReports(),
    ]);
    const perms = resolveGalleryPermissions(actor, categories);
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

    const videoMap = new Map(allVideos.map((v) => [v.id, v]));
    const visible = allReports.filter((r) =>
      canActorManageReport(r, videoMap.get(r.videoId) || null, actor, perms, categories).canView
    );
    const openCount = visible.filter((r) => r.status === 'open').length;
    const reviewingCount = visible.filter((r) => r.status === 'reviewing').length;
    const resolvedCount = visible.filter((r) => r.status === 'resolved').length;
    const dismissedCount = visible.filter((r) => r.status === 'dismissed').length;
    return res.json({
      success: true,
      canAccess: true,
      isSuperAdmin: perms.isSuperAdmin,
      openCount,
      reviewingCount,
      resolvedCount,
      dismissedCount,
      totalCount: visible.length,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت آمار گزارش‌ها' });
  }
});

galleryRouter.get('/gallery/admin/reports', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [categories, allVideos, allReports] = await Promise.all([
      listAllCategories(),
      listAllVideos(),
      listAllVideoReports(),
    ]);
    const perms = resolveGalleryPermissions(actor, categories);
    const canAccess = perms.isSuperAdmin || perms.canViewReports;
    if (!canAccess) {
      return res.status(403).json({ success: false, error: 'دسترسی به بخش گزارش‌های ویدیوها مجاز نیست.' });
    }

    const videoMap = new Map(allVideos.map((v) => [v.id, v]));
    const catMap = new Map(categories.map((c) => [c.id, c]));

    const visibleItems = allReports
      .map((r) => {
        const video = videoMap.get(r.videoId) || null;
        const access = canActorManageReport(r, video, actor, perms, categories);
        if (!access.canView) return null;
        return {
          ...r,
          categoryName: r.categoryName || (r.categoryId ? catMap.get(r.categoryId)?.name || '' : ''),
          videoExists: Boolean(video),
          videoStatus: video?.status || null,
          videoVisibility: video?.visibility || null,
          videoDto: video
            ? serializeVideoDto(video, catMap, {
                streamToken: createShortLivedStreamToken(video.id, actor.userId),
                includeInternal: true,
              })
            : null,
          canAct: access.canAct,
          canUnpublish: access.canUnpublish,
          canDeleteVideo: access.canDeleteVideo,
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
      if (categoryFilter !== 'all' && (r.videoDto?.categoryId ?? r.categoryId) !== categoryFilter) return false;
      if (reasonFilter !== 'all' && r.reason !== reasonFilter) return false;
      if (search) {
        const hay = `${r.videoTitle} ${r.categoryName} ${r.description} ${r.reporterName} ${r.reporterUsername || ''} ${r.reporterIp} ${r.adminNote}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const visibleCategoryIds = getReportScopedCategoryIds(perms, categories);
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
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت گزارش‌های ویدیوها' });
  }
});

galleryRouter.patch('/gallery/admin/reports/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const reportId = String(req.params.id || '').trim();
    const existing = await getVideoReportById(reportId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'گزارش مورد نظر یافت نشد.' });
    }
    const [categories, video] = await Promise.all([
      listAllCategories(),
      getVideoById(existing.videoId),
    ]);
    const perms = resolveGalleryPermissions(actor, categories);
    const access = canActorManageReport(existing, video, actor, perms, categories);
    if (!access.canAct) {
      return res.status(403).json({ success: false, error: 'شما مجوز اقدام روی این گزارش را ندارید.' });
    }

    const action = String(req.body?.action || 'none').trim();
    let adminActionTaken = existing.adminAction || 'note';
    let nextStatus: VideoReportStatus | undefined = undefined;
    const rawStatus = req.body?.status ? String(req.body.status).trim() : '';
    if (rawStatus && ALLOWED_VIDEO_REPORT_STATUSES.includes(rawStatus as VideoReportStatus)) {
      nextStatus = rawStatus as VideoReportStatus;
    }

    if (action === 'unpublish_video') {
      if (!access.canUnpublish) {
        return res.status(403).json({ success: false, error: 'شما مجوز مخفی کردن این ویدیو را ندارید.' });
      }
      if (video) {
        await updateVideoRecord(video.id, { status: 'draft' });
        await clearFeaturedVideoFromCategories(video.id).catch(() => {});
      }
      adminActionTaken = 'unpublished';
      if (!nextStatus) nextStatus = 'resolved';
    } else if (action === 'delete_video') {
      if (!access.canDeleteVideo) {
        return res.status(403).json({ success: false, error: 'شما مجوز حذف این ویدیو را ندارید.' });
      }
      const adminNote = String(req.body?.adminNote ?? existing.adminNote ?? '').trim().slice(0, 1000);
      if (video) {
        await deleteVideoRecordAndFiles(video.id, actor);
      }
      await addAuditLog({
        user_name: actor.username,
        action: 'VIDEO_REPORT_VIDEO_DELETED',
        category: 'video_gallery',
        target: existing.videoTitle,
        status: 'warning',
        details: `Report ${reportId}: video "${existing.videoTitle}" deleted by ${actor.username}. Note: ${adminNote}`,
      }).catch(() => {});
      return res.json({
        success: true,
        videoDeleted: true,
        report: { ...existing, status: 'resolved', adminAction: 'deleted', adminNote, reviewedBy: actor.username },
      });
    }

    const updated = await updateVideoReport(reportId, {
      status: nextStatus,
      adminNote: req.body?.adminNote !== undefined ? String(req.body.adminNote) : undefined,
      adminAction: adminActionTaken,
      reviewedBy: actor.username,
    });

    await addAuditLog({
      user_name: actor.username,
      action: 'VIDEO_REPORT_UPDATED',
      category: 'video_gallery',
      target: existing.videoTitle,
      status: 'success',
      details: `Report ${reportId} updated by ${actor.username} (status=${updated?.status}, action=${adminActionTaken}).`,
    }).catch(() => {});

    return res.json({ success: true, report: updated });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در به‌روزرسانی گزارش' });
  }
});

galleryRouter.delete('/gallery/admin/reports/:id', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  const categories = await listAllCategories();
  const perms = resolveGalleryPermissions(actor, categories);
  if (!perms.isSuperAdmin) {
    return res.status(403).json({ success: false, error: 'فقط مدیرکل مجاز به حذف گزارش‌ها است.' });
  }
  try {
    const reportId = String(req.params.id || '').trim();
    const ok = await deleteVideoReport(reportId);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'گزارش مورد نظر یافت نشد.' });
    }
    await addAuditLog({
      user_name: actor.username,
      action: 'VIDEO_REPORT_DELETED',
      category: 'video_gallery',
      target: reportId,
      status: 'warning',
      details: `Report ${reportId} deleted by super admin ${actor.username}.`,
    }).catch(() => {});
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در حذف گزارش' });
  }
});

// =========================================================
// VIDEO ANALYTICS & INSIGHTS REPORT (RBAC & CATEGORY SCOPED)
// =========================================================

galleryRouter.get('/gallery/admin/analytics', async (req: Request, res: Response) => {
  const actor = await requireActor(req, res);
  if (!actor) return;
  try {
    const [categories, allVideos] = await Promise.all([listAllCategories(), listAllVideos()]);
    const perms = resolveGalleryPermissions(actor, categories);
    const canAccess =
      perms.isSuperAdmin ||
      perms.canViewGallery ||
      perms.canUploadVideos ||
      perms.canEditVideos ||
      perms.canManageCategories ||
      perms.canManageSettings;
    if (!canAccess) {
      return res.status(403).json({ success: false, error: 'دسترسی به بخش آمار و گزارش‌های ویدیویی مجاز نیست.' });
    }

    const isAllCategories = perms.isSuperAdmin || perms.videoCategoryScope === 'all';
    const scopedCatIds = getScopedCategoryIds(perms, categories);
    const accessibleCategories = isAllCategories
      ? categories
      : categories.filter((c) => scopedCatIds.has(c.id));
    const accessibleCatIdSet = new Set(accessibleCategories.map((c) => c.id));

    // Strictly filter videos to what this user is permitted to inspect
    const scopedVideos = allVideos.filter((v) => {
      if (perms.isSuperAdmin) return true;
      if (v.visibility === 'private') return isVideoOwner(v, actor);
      if (isAllCategories) return true;
      if (isVideoOwner(v, actor)) return true;
      return Boolean(v.categoryId && accessibleCatIdSet.has(v.categoryId));
    });

    const requestedCatId = String(req.query.categoryId || 'all').trim();
    let targetVideos = scopedVideos;
    if (requestedCatId && requestedCatId !== 'all') {
      if (requestedCatId === 'uncategorized') {
        targetVideos = scopedVideos.filter((v) => !v.categoryId);
      } else {
        if (!isAllCategories && !accessibleCatIdSet.has(requestedCatId)) {
          return res.status(403).json({ success: false, error: 'شما مجوز مشاهده آمار این دسته‌بندی را ندارید.' });
        }
        const descendantIds = new Set(getCategoryDescendantIds(requestedCatId, categories));
        targetVideos = scopedVideos.filter((v) => Boolean(v.categoryId && descendantIds.has(v.categoryId)));
      }
    }

    const range = parseDateRange(
      req.query.from ? String(req.query.from) : undefined,
      req.query.to ? String(req.query.to) : undefined,
      req.query.tzOffsetMinutes ? String(req.query.tzOffsetMinutes) : undefined,
      req.query.weekStart ? String(req.query.weekStart) : undefined
    );

    const videoIds = targetVideos.map((v) => v.id);
    const [events, prevEvents] = await Promise.all([
      listAnalyticsEventsInRange(range.fromUtcIso, range.toUtcIso, videoIds),
      listAnalyticsEventsInRange(range.prevFromUtcIso, range.prevToUtcIso, videoIds),
    ]);

    const report = buildVideoAnalyticsReport({
      videos: targetVideos,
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
    return res.status(500).json({ success: false, error: err?.message || 'خطا در تولید گزارش تحلیلی ویدیوها' });
  }
});


