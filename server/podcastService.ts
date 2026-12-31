import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getPgPool, addAuditLog } from './db';
import {
  VideoGalleryActor,
  isConfinedPath,
  isStoragePathAllowed,
  normalizeTags,
  sanitizeFolderSegment,
  testStoragePath,
  createShortLivedStreamToken,
  verifyShortLivedStreamToken,
} from './galleryService';

export interface PodcastSettings {
  storagePath: string;
  maxFileSizeMb: number;
  allowedExtensions: string[];
  publicPodcastEnabled: boolean;
  publicSectionTitle: string;
  publicSectionSubtitle: string;
  allowAnonymousDownload: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface PodcastCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
  ownerDepartment: string;
  parentId: string | null;
  featuredEpisodeId?: string | null;
  visibility: 'public' | 'internal';
  coverPath: string;
  sortOrder: number;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PodcastEpisode {
  id: string;
  title: string;
  description: string;
  hostName: string;
  episodeNumber: number | null;
  seasonNumber: number | null;
  categoryId: string | null;
  tags: string[];
  filePath: string;
  coverPath: string;
  originalFilename: string;
  fileSize: number;
  mimeType: string;
  extension: string;
  durationSeconds: number;
  status: 'draft' | 'published';
  visibility: 'public' | 'internal' | 'private';
  featured: boolean;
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
}

export interface PodcastPermissions {
  isSuperAdmin: boolean;
  canViewPodcasts: boolean;
  canUploadPodcasts: boolean;
  canEditPodcasts: boolean;
  canDeletePodcasts: boolean;
  canCreateCategories: boolean;
  canManageCategories: boolean;
  canManageSettings: boolean;
  canFeatureHome: boolean;
  canViewReports: boolean;
  canViewAnalytics: boolean;
  canGoLivePodcasts: boolean;
  canManageLivePodcasts: boolean;
  categoryScope: 'all' | 'specific';
  allowedCategoryIds: string[];
  ownedCategoryIds: string[];
  effectiveAllowedCategoryIds: string[];
}

export type PodcastAnalyticsEventType = 'play' | 'like' | 'unlike' | 'share' | 'download' | 'listen';

export interface PodcastAnalyticsEvent {
  id: string;
  episodeId: string;
  categoryId: string | null;
  eventType: PodcastAnalyticsEventType;
  listenSeconds: number;
  createdAt: string;
}

export type PodcastReportReason =
  | 'broken_playback'
  | 'inappropriate'
  | 'wrong_category'
  | 'outdated'
  | 'copyright'
  | 'audio_quality'
  | 'other';

export type PodcastReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export const ALLOWED_PODCAST_REPORT_REASONS: PodcastReportReason[] = [
  'broken_playback',
  'inappropriate',
  'wrong_category',
  'outdated',
  'copyright',
  'audio_quality',
  'other',
];

export const ALLOWED_PODCAST_REPORT_STATUSES: PodcastReportStatus[] = [
  'open',
  'reviewing',
  'resolved',
  'dismissed',
];

export interface PodcastReportItem {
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
}

interface PodcastJsonStore {
  settings: PodcastSettings;
  categories: PodcastCategory[];
  episodes: PodcastEpisode[];
  likesByEpisode?: Record<string, string[]>;
  analyticsEvents?: PodcastAnalyticsEvent[];
  reports?: PodcastReportItem[];
}

const PROJECT_ROOT = path.resolve(process.cwd());
const JSON_STORE_PATH = path.resolve(PROJECT_ROOT, 'backend', 'podcast_store.json');
const DEFAULT_STORAGE_DIR = path.resolve(PROJECT_ROOT, 'backend', 'podcast_media');

export const DEFAULT_PODCAST_EXTENSIONS = ['mp3', 'm4a', 'wav', 'ogg', 'aac', 'flac', 'opus', 'webm'];

const AUDIO_MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
  opus: 'audio/opus',
  webm: 'audio/webm',
};

const IMAGE_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const DEFAULT_SETTINGS: PodcastSettings = {
  storagePath: DEFAULT_STORAGE_DIR,
  maxFileSizeMb: 512,
  allowedExtensions: DEFAULT_PODCAST_EXTENSIONS,
  publicPodcastEnabled: true,
  publicSectionTitle: 'پادکست‌های سازمانی',
  publicSectionSubtitle: 'گفت‌وگوها، خلاصه‌های صوتی، آموزش‌های کوتاه و روایت‌های تیم‌های سازمان',
  allowAnonymousDownload: false,
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

const DEFAULT_CATEGORIES: PodcastCategory[] = [
  {
    id: 'pcat-tech',
    slug: 'tech-talks',
    name: 'گفت‌وگوهای فناوری',
    description: 'بحث‌های فنی، معرفی فناوری‌های نوین و تجربه‌های تیم فناوری اطلاعات.',
    ownerDepartment: 'فناوری اطلاعات',
    parentId: null,
    featuredEpisodeId: null,
    visibility: 'public',
    coverPath: '',
    sortOrder: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'pcat-culture',
    slug: 'culture-and-people',
    name: 'فرهنگ و منابع انسانی',
    description: 'داستان همکاران، آموزش مهارت‌های نرم، مدیریت زمان و معرفی واحدها.',
    ownerDepartment: 'منابع انسانی',
    parentId: null,
    featuredEpisodeId: null,
    visibility: 'public',
    coverPath: '',
    sortOrder: 2,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'pcat-updates',
    slug: 'leadership-briefs',
    name: 'گزارش‌ها و خلاصه‌های مدیریتی',
    description: 'خلاصه صوتی جلسات کلیدی، اطلاعیه‌های مهم و چشم‌انداز سازمانی.',
    ownerDepartment: 'روابط عمومی',
    parentId: null,
    featuredEpisodeId: null,
    visibility: 'public',
    coverPath: '',
    sortOrder: 3,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

let pgTablesInitialized = false;
let jsonWriteQueue: Promise<void> = Promise.resolve();

export function getAudioMimeForExtension(ext: string): string {
  const clean = String(ext || '').replace(/^\./, '').toLowerCase();
  return AUDIO_MIME_MAP[clean] || 'application/octet-stream';
}

export function getImageMimeForExtension(ext: string): string {
  const clean = String(ext || '').replace(/^\./, '').toLowerCase();
  return IMAGE_MIME_MAP[clean] || 'image/jpeg';
}

export function sanitizeAudioExtension(raw: string): string {
  return String(raw || '').replace(/^\./, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
}

export function createPodcastStreamToken(episodeId: string, userId: string): string {
  return createShortLivedStreamToken(`pod:${episodeId}`, userId, 3600);
}

export function verifyPodcastStreamToken(token: string, episodeId: string): boolean {
  return verifyShortLivedStreamToken(token, `pod:${episodeId}`);
}

export async function ensurePodcastDir(dirPath: string): Promise<void> {
  await fs.promises.mkdir(dirPath, { recursive: true });
}

function readJsonStore(): PodcastJsonStore {
  try {
    if (fs.existsSync(JSON_STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(JSON_STORE_PATH, 'utf8'));
      return {
        settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
        categories: Array.isArray(raw.categories)
          ? raw.categories.map((c: any) => ({
              ...c,
              parentId: c?.parentId ? String(c.parentId) : null,
              featuredEpisodeId: c?.featuredEpisodeId ? String(c.featuredEpisodeId) : null,
            }))
          : [...DEFAULT_CATEGORIES],
        episodes: Array.isArray(raw.episodes) ? raw.episodes : [],
        likesByEpisode:
          raw.likesByEpisode && typeof raw.likesByEpisode === 'object' ? raw.likesByEpisode : {},
        analyticsEvents: Array.isArray(raw.analyticsEvents) ? raw.analyticsEvents : [],
        reports: Array.isArray(raw.reports) ? raw.reports : [],
      };
    }
  } catch (err) {
    console.warn('[Podcast] Failed to read JSON store:', err);
  }
  return {
    settings: { ...DEFAULT_SETTINGS },
    categories: [...DEFAULT_CATEGORIES],
    episodes: [],
    likesByEpisode: {},
    analyticsEvents: [],
    reports: [],
  };
}

async function writeJsonStore(mutator: (store: PodcastJsonStore) => PodcastJsonStore): Promise<void> {
  const next = jsonWriteQueue.then(async () => {
    const current = readJsonStore();
    const updated = mutator(current);
    await ensurePodcastDir(path.dirname(JSON_STORE_PATH));
    const tmp = `${JSON_STORE_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(updated, null, 2), 'utf8');
    await fs.promises.rename(tmp, JSON_STORE_PATH);
  });
  jsonWriteQueue = next.catch(() => {});
  await next;
}

async function ensurePgTables(): Promise<boolean> {
  const pool = getPgPool();
  if (!pool) return false;
  if (pgTablesInitialized) return true;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS podcast_settings (
        id VARCHAR(40) PRIMARY KEY,
        config_data JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_by VARCHAR(120) DEFAULT 'system'
      );

      CREATE TABLE IF NOT EXISTS podcast_categories (
        id VARCHAR(80) PRIMARY KEY,
        slug VARCHAR(120) NOT NULL,
        name VARCHAR(200) NOT NULL,
        description TEXT DEFAULT '',
        owner_department VARCHAR(160) DEFAULT '',
        parent_id VARCHAR(80) NULL,
        featured_episode_id VARCHAR(80) NULL,
        visibility VARCHAR(24) DEFAULT 'public',
        cover_path TEXT DEFAULT '',
        sort_order INT DEFAULT 0,
        created_by VARCHAR(120) DEFAULT 'system',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE podcast_categories ADD COLUMN IF NOT EXISTS parent_id VARCHAR(80) NULL;
      ALTER TABLE podcast_categories ADD COLUMN IF NOT EXISTS featured_episode_id VARCHAR(80) NULL;
      ALTER TABLE podcast_categories ADD COLUMN IF NOT EXISTS created_by VARCHAR(120) DEFAULT 'system';
      CREATE INDEX IF NOT EXISTS idx_podcast_categories_parent ON podcast_categories(parent_id);

      CREATE TABLE IF NOT EXISTS podcast_items (
        id VARCHAR(80) PRIMARY KEY,
        title VARCHAR(260) NOT NULL,
        description TEXT DEFAULT '',
        host_name VARCHAR(160) DEFAULT '',
        episode_number INT NULL,
        season_number INT NULL,
        category_id VARCHAR(80) NULL,
        tags JSONB DEFAULT '[]'::jsonb,
        file_path TEXT DEFAULT '',
        cover_path TEXT DEFAULT '',
        original_filename VARCHAR(300) DEFAULT '',
        file_size BIGINT DEFAULT 0,
        mime_type VARCHAR(120) DEFAULT 'audio/mpeg',
        extension VARCHAR(20) DEFAULT 'mp3',
        duration_seconds INT DEFAULT 0,
        status VARCHAR(24) DEFAULT 'published',
        visibility VARCHAR(24) DEFAULT 'public',
        featured BOOLEAN DEFAULT FALSE,
        allow_download BOOLEAN DEFAULT TRUE,
        allow_share BOOLEAN DEFAULT TRUE,
        plays_count INT DEFAULT 0,
        likes_count INT DEFAULT 0,
        shares_count INT DEFAULT 0,
        downloads_count INT DEFAULT 0,
        listen_seconds_total BIGINT DEFAULT 0,
        uploaded_by VARCHAR(120) DEFAULT '',
        uploaded_by_name VARCHAR(200) DEFAULT '',
        uploaded_by_username VARCHAR(120) DEFAULT '',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_podcast_items_cat ON podcast_items(category_id);
      CREATE INDEX IF NOT EXISTS idx_podcast_items_status_vis ON podcast_items(status, visibility);
      CREATE INDEX IF NOT EXISTS idx_podcast_items_created ON podcast_items(created_at DESC);

      CREATE TABLE IF NOT EXISTS podcast_likes (
        episode_id VARCHAR(80) NOT NULL,
        actor_key VARCHAR(160) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (episode_id, actor_key)
      );
      CREATE INDEX IF NOT EXISTS idx_podcast_likes_actor ON podcast_likes(actor_key);

      CREATE TABLE IF NOT EXISTS podcast_analytics_events (
        id VARCHAR(80) PRIMARY KEY,
        episode_id VARCHAR(80) NOT NULL,
        category_id VARCHAR(80) NULL,
        event_type VARCHAR(24) NOT NULL,
        listen_seconds INT DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_podcast_events_created ON podcast_analytics_events(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_podcast_events_episode ON podcast_analytics_events(episode_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS podcast_reports (
        id VARCHAR(80) PRIMARY KEY,
        episode_id VARCHAR(80) NOT NULL,
        episode_title VARCHAR(320) NOT NULL,
        category_id VARCHAR(80) NULL,
        category_name VARCHAR(200) DEFAULT '',
        reason VARCHAR(60) NOT NULL,
        description TEXT DEFAULT '',
        reporter_user_id VARCHAR(120) NULL,
        reporter_username VARCHAR(120) NULL,
        reporter_name VARCHAR(200) DEFAULT '',
        reporter_ip VARCHAR(64) DEFAULT '',
        status VARCHAR(24) DEFAULT 'open',
        admin_action VARCHAR(48) DEFAULT '',
        admin_note TEXT DEFAULT '',
        reviewed_by VARCHAR(120) NULL,
        reviewed_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_podcast_reports_status_created ON podcast_reports(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_podcast_reports_episode ON podcast_reports(episode_id);
      CREATE INDEX IF NOT EXISTS idx_podcast_reports_cat ON podcast_reports(category_id);
    `);

    const countRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM podcast_categories`);
    if (Number(countRes.rows[0]?.cnt || 0) === 0) {
      for (const cat of DEFAULT_CATEGORIES) {
        await pool.query(
          `INSERT INTO podcast_categories (id, slug, name, description, owner_department, visibility, cover_path, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (id) DO NOTHING`,
          [cat.id, cat.slug, cat.name, cat.description, cat.ownerDepartment, cat.visibility, cat.coverPath, cat.sortOrder]
        );
      }
    }

    pgTablesInitialized = true;
    return true;
  } catch (err) {
    console.warn('[Podcast] PG init failed, falling back to JSON store:', (err as Error)?.message);
    return false;
  }
}

export async function initPodcastGallery(): Promise<void> {
  await ensurePodcastDir(DEFAULT_STORAGE_DIR).catch(() => {});
  await ensurePodcastDir(path.join(DEFAULT_STORAGE_DIR, 'covers')).catch(() => {});
  const ok = await ensurePgTables();
  if (!ok && !fs.existsSync(JSON_STORE_PATH)) {
    await writeJsonStore((s) => s).catch(() => {});
  }
}

function mapCategoryRow(row: any): PodcastCategory {
  return {
    id: String(row.id),
    slug: String(row.slug || ''),
    name: String(row.name || ''),
    description: String(row.description || ''),
    ownerDepartment: String(row.owner_department || ''),
    parentId: row.parent_id ? String(row.parent_id) : null,
    featuredEpisodeId: row.featured_episode_id ? String(row.featured_episode_id) : null,
    visibility: row.visibility === 'internal' ? 'internal' : 'public',
    coverPath: String(row.cover_path || ''),
    sortOrder: Number(row.sort_order || 0),
    createdBy: String(row.created_by || 'system'),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

function mapEpisodeRow(row: any): PodcastEpisode {
  return {
    id: String(row.id),
    title: String(row.title || ''),
    description: String(row.description || ''),
    hostName: String(row.host_name || ''),
    episodeNumber: row.episode_number !== null && row.episode_number !== undefined ? Number(row.episode_number) : null,
    seasonNumber: row.season_number !== null && row.season_number !== undefined ? Number(row.season_number) : null,
    categoryId: row.category_id ? String(row.category_id) : null,
    tags: Array.isArray(row.tags) ? row.tags.map((t: any) => String(t)) : [],
    filePath: String(row.file_path || ''),
    coverPath: String(row.cover_path || ''),
    originalFilename: String(row.original_filename || ''),
    fileSize: Number(row.file_size || 0),
    mimeType: String(row.mime_type || 'audio/mpeg'),
    extension: String(row.extension || 'mp3'),
    durationSeconds: Number(row.duration_seconds || 0),
    status: row.status === 'draft' ? 'draft' : 'published',
    visibility: row.visibility === 'internal' ? 'internal' : row.visibility === 'private' ? 'private' : 'public',
    featured: Boolean(row.featured),
    allowDownload: row.allow_download !== false,
    allowShare: row.allow_share !== false,
    playsCount: Number(row.plays_count || 0),
    likesCount: Number(row.likes_count || 0),
    sharesCount: Number(row.shares_count || 0),
    downloadsCount: Number(row.downloads_count || 0),
    listenSecondsTotal: Number(row.listen_seconds_total || 0),
    uploadedBy: String(row.uploaded_by || ''),
    uploadedByName: String(row.uploaded_by_name || ''),
    uploadedByUsername: String(row.uploaded_by_username || ''),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function getPodcastSettings(): Promise<PodcastSettings> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT config_data, updated_at, updated_by FROM podcast_settings WHERE id = 'primary'`);
    if (res.rows[0]?.config_data) {
      return {
        ...DEFAULT_SETTINGS,
        ...res.rows[0].config_data,
        updatedAt: res.rows[0].updated_at ? new Date(res.rows[0].updated_at).toISOString() : DEFAULT_SETTINGS.updatedAt,
        updatedBy: res.rows[0].updated_by || 'system',
      };
    }
  }
  return { ...DEFAULT_SETTINGS, ...readJsonStore().settings };
}

export function sanitizePublicPodcastSettings(settings: PodcastSettings) {
  return {
    publicPodcastEnabled: settings.publicPodcastEnabled,
    publicSectionTitle: settings.publicSectionTitle,
    publicSectionSubtitle: settings.publicSectionSubtitle,
    allowAnonymousDownload: settings.allowAnonymousDownload,
    allowedExtensions: settings.allowedExtensions,
  };
}

export async function updatePodcastSettings(
  patch: Partial<PodcastSettings>,
  actor: VideoGalleryActor
): Promise<PodcastSettings> {
  const current = await getPodcastSettings();
  const nextStorage = patch.storagePath !== undefined ? String(patch.storagePath).trim() : current.storagePath;
  const pathCheck = isStoragePathAllowed(nextStorage);
  if (!pathCheck.ok) {
    throw new Error(pathCheck.error || 'مسیر ذخیره‌سازی پادکست نامعتبر است.');
  }

  if (patch.storagePath !== undefined) {
    await ensurePodcastDir(pathCheck.resolved);
    await ensurePodcastDir(path.join(pathCheck.resolved, 'covers'));
    const probe = path.join(pathCheck.resolved, `.podcast-probe-${crypto.randomBytes(4).toString('hex')}`);
    await fs.promises.writeFile(probe, 'ok', 'utf8');
    await fs.promises.unlink(probe);
  }

  const normalizedExts = Array.isArray(patch.allowedExtensions)
    ? Array.from(
        new Set(
          patch.allowedExtensions
            .map((e) => sanitizeAudioExtension(e))
            .filter((e) => e.length >= 2 && e.length <= 8)
        )
      )
    : current.allowedExtensions;

  const updated: PodcastSettings = {
    storagePath: pathCheck.resolved,
    maxFileSizeMb:
      patch.maxFileSizeMb !== undefined
        ? Math.min(4096, Math.max(5, Math.round(Number(patch.maxFileSizeMb) || 512)))
        : current.maxFileSizeMb,
    allowedExtensions: normalizedExts.length > 0 ? normalizedExts : DEFAULT_PODCAST_EXTENSIONS,
    publicPodcastEnabled:
      patch.publicPodcastEnabled !== undefined ? Boolean(patch.publicPodcastEnabled) : current.publicPodcastEnabled,
    publicSectionTitle:
      patch.publicSectionTitle !== undefined
        ? String(patch.publicSectionTitle).trim().slice(0, 120) || DEFAULT_SETTINGS.publicSectionTitle
        : current.publicSectionTitle,
    publicSectionSubtitle:
      patch.publicSectionSubtitle !== undefined
        ? String(patch.publicSectionSubtitle).trim().slice(0, 300)
        : current.publicSectionSubtitle,
    allowAnonymousDownload:
      patch.allowAnonymousDownload !== undefined ? Boolean(patch.allowAnonymousDownload) : current.allowAnonymousDownload,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.username,
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `INSERT INTO podcast_settings (id, config_data, updated_at, updated_by)
       VALUES ('primary', $1::jsonb, CURRENT_TIMESTAMP, $2)
       ON CONFLICT (id) DO UPDATE SET config_data = EXCLUDED.config_data, updated_at = CURRENT_TIMESTAMP, updated_by = EXCLUDED.updated_by`,
      [JSON.stringify(updated), actor.username]
    );
  } else {
    await writeJsonStore((s) => ({ ...s, settings: updated }));
  }

  await addAuditLog({
    user: actor.username,
    userRole: actor.role,
    category: 'settings',
    action: 'PODCAST_SETTINGS_UPDATED',
    target: 'Podcasts',
    status: 'success',
    ipAddress: actor.clientIp,
    details: `به‌روزرسانی تنظیمات پادکست (مسیر ذخیره‌سازی: ${updated.storagePath})`,
  }).catch(() => {});

  return updated;
}

export function resolvePodcastPermissions(
  actor: VideoGalleryActor,
  categories: PodcastCategory[]
): PodcastPermissions {
  const allCatIds = categories.map((c) => c.id);
  if (actor.isSuperAdmin) {
    return {
      isSuperAdmin: true,
      canViewPodcasts: true,
      canUploadPodcasts: true,
      canEditPodcasts: true,
      canDeletePodcasts: true,
      canCreateCategories: true,
      canManageCategories: true,
      canManageSettings: true,
      canFeatureHome: true,
      canViewReports: true,
      canViewAnalytics: true,
      canGoLivePodcasts: true,
      canManageLivePodcasts: true,
      categoryScope: 'all',
      allowedCategoryIds: [],
      ownedCategoryIds: allCatIds,
      effectiveAllowedCategoryIds: allCatIds,
    };
  }
  const p = actor.policy || {};
  const canView = p.canViewPodcasts !== undefined ? Boolean(p.canViewPodcasts) : p.canViewVideoGallery !== false;
  const scope: 'all' | 'specific' = p.podcastCategoryScope === 'specific' ? 'specific' : 'all';
  const rawAllowed = Array.isArray(p.allowedPodcastCategoryIds) ? p.allowedPodcastCategoryIds : [];

  // Channels created by this user grant full owner rights (edit/upload/delete episodes & edit/delete channel)
  // on the created channel and all descendant sub-categories.
  const normalizedUsername = (actor.username || '').trim().toLowerCase();
  const ownedSet = new Set<string>();
  if (normalizedUsername && normalizedUsername !== 'system') {
    for (const cat of categories) {
      const creator = (cat.createdBy || '').trim().toLowerCase();
      if (creator && creator === normalizedUsername) {
        ownedSet.add(cat.id);
        for (const descId of getPodcastCategoryDescendantIds(cat.id, categories)) {
          ownedSet.add(descId);
        }
      }
    }
  }
  const ownedCategoryIds = Array.from(ownedSet);

  let effectiveAllowedCategoryIds = allCatIds;
  if (scope === 'specific') {
    const allowedSet = new Set<string>(allCatIds.filter((id) => rawAllowed.includes(id)));
    // Grant access to sub-categories nested under an allowed parent channel
    for (const id of Array.from(allowedSet)) {
      for (const descId of getPodcastCategoryDescendantIds(id, categories)) {
        allowedSet.add(descId);
      }
    }
    for (const ownedId of ownedCategoryIds) {
      allowedSet.add(ownedId);
    }
    effectiveAllowedCategoryIds = Array.from(allowedSet);
  }
  return {
    isSuperAdmin: false,
    canViewPodcasts: canView,
    canUploadPodcasts: Boolean(p.canUploadPodcasts),
    canEditPodcasts: Boolean(p.canEditPodcasts),
    canDeletePodcasts: Boolean(p.canDeletePodcasts),
    canCreateCategories: Boolean(p.canCreatePodcastCategories),
    canManageCategories: Boolean(p.canManagePodcastCategories),
    canManageSettings: Boolean(p.canManagePodcastSettings),
    canFeatureHome: Boolean(p.canFeaturePodcastHome),
    canViewReports: Boolean(p.canViewPodcastReports),
    canViewAnalytics:
      p.canViewPodcastAnalytics !== undefined
        ? Boolean(p.canViewPodcastAnalytics)
        : Boolean(canView || p.canManagePodcastSettings || p.canManageGallerySettings),
    canGoLivePodcasts:
      p.canGoLivePodcasts !== undefined
        ? Boolean(p.canGoLivePodcasts)
        : Boolean(p.canUploadPodcasts || ownedCategoryIds.length > 0),
    canManageLivePodcasts:
      p.canManageLivePodcasts !== undefined
        ? Boolean(p.canManageLivePodcasts)
        : Boolean(p.canManagePodcastSettings),
    categoryScope: scope,
    allowedCategoryIds: rawAllowed,
    ownedCategoryIds,
    effectiveAllowedCategoryIds,
  };
}

export function canAccessPodcastCategory(perms: PodcastPermissions, categoryId: string | null): boolean {
  if (perms.isSuperAdmin || perms.categoryScope === 'all') return true;
  if (!categoryId) return false;
  return perms.effectiveAllowedCategoryIds.includes(categoryId);
}

export async function listPodcastCategories(): Promise<PodcastCategory[]> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT * FROM podcast_categories ORDER BY sort_order ASC, name ASC`);
    return res.rows.map(mapCategoryRow);
  }
  return [...readJsonStore().categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'fa'));
}

export function getPodcastCategoryDescendantIds(
  rootId: string,
  categories: PodcastCategory[]
): string[] {
  const childrenMap = new Map<string, string[]>();
  for (const c of categories) {
    if (c.parentId && c.parentId !== c.id) {
      const list = childrenMap.get(c.parentId) || [];
      list.push(c.id);
      childrenMap.set(c.parentId, list);
    }
  }
  const out: string[] = [];
  const stack = [...(childrenMap.get(rootId) || [])];
  const seen = new Set<string>([rootId]);
  while (stack.length > 0) {
    const cid = stack.pop()!;
    if (seen.has(cid)) continue;
    seen.add(cid);
    out.push(cid);
    for (const childId of childrenMap.get(cid) || []) stack.push(childId);
  }
  return out;
}

export async function createPodcastCategory(
  input: Partial<PodcastCategory>,
  actor: VideoGalleryActor
): Promise<PodcastCategory> {
  const name = String(input.name || '').trim().slice(0, 200);
  if (!name) throw new Error('نام کانال یا دسته‌بندی پادکست الزامی است.');
  const existing = await listPodcastCategories();
  const rawParentId = input.parentId ? String(input.parentId).trim() : null;
  if (rawParentId && !existing.some((c) => c.id === rawParentId)) {
    throw new Error('کانال والد انتخاب‌شده یافت نشد.');
  }
  const slug = sanitizeFolderSegment(input.slug || name, `show-${Date.now()}`).slice(0, 100);
  const now = new Date().toISOString();
  const cat: PodcastCategory = {
    id: `pcat-${crypto.randomBytes(6).toString('hex')}`,
    slug,
    name,
    description: String(input.description || '').trim().slice(0, 600),
    ownerDepartment: String(input.ownerDepartment || '').trim().slice(0, 160),
    parentId: rawParentId || null,
    featuredEpisodeId: null,
    visibility: input.visibility === 'internal' ? 'internal' : 'public',
    coverPath: '',
    sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 0,
    createdBy: actor.username || 'system',
    createdAt: now,
    updatedAt: now,
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `INSERT INTO podcast_categories (id, slug, name, description, owner_department, parent_id, visibility, cover_path, sort_order, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [cat.id, cat.slug, cat.name, cat.description, cat.ownerDepartment, cat.parentId, cat.visibility, cat.coverPath, cat.sortOrder, cat.createdBy]
    );
  } else {
    await writeJsonStore((s) => ({ ...s, categories: [...s.categories, cat] }));
  }

  await addAuditLog({
    user: actor.username,
    userRole: actor.role,
    category: 'settings',
    action: 'PODCAST_CATEGORY_CREATED',
    target: cat.name,
    status: 'success',
    ipAddress: actor.clientIp,
    details: cat.parentId ? `ایجاد زیردسته پادکست «${cat.name}»` : `ایجاد کانال پادکست «${cat.name}»`,
  }).catch(() => {});

  return cat;
}

export async function updatePodcastCategory(
  id: string,
  patch: Partial<PodcastCategory>,
  actor: VideoGalleryActor
): Promise<PodcastCategory> {
  const categories = await listPodcastCategories();
  const current = categories.find((c) => c.id === id);
  if (!current) throw new Error('کانال یا دسته‌بندی پادکست یافت نشد.');

  let nextParentId = current.parentId;
  if (patch.parentId !== undefined) {
    const candidate = patch.parentId ? String(patch.parentId).trim() : null;
    if (candidate) {
      if (candidate === id) throw new Error('یک کانال نمی‌تواند والد خودش باشد.');
      if (!categories.some((c) => c.id === candidate)) {
        throw new Error('کانال والد انتخاب‌شده یافت نشد.');
      }
      const desc = getPodcastCategoryDescendantIds(id, categories);
      if (desc.includes(candidate)) {
        throw new Error('نمی‌توانید یک کانال را زیرمجموعه زیردسته‌های خودش قرار دهید.');
      }
    }
    nextParentId = candidate;
  }

  const updated: PodcastCategory = {
    ...current,
    name: patch.name !== undefined ? String(patch.name).trim().slice(0, 200) || current.name : current.name,
    slug:
      patch.slug !== undefined
        ? sanitizeFolderSegment(patch.slug, current.slug).slice(0, 100)
        : current.slug,
    description:
      patch.description !== undefined ? String(patch.description).trim().slice(0, 600) : current.description,
    ownerDepartment:
      patch.ownerDepartment !== undefined
        ? String(patch.ownerDepartment).trim().slice(0, 160)
        : current.ownerDepartment,
    parentId: nextParentId,
    visibility:
      patch.visibility !== undefined
        ? patch.visibility === 'internal'
          ? 'internal'
          : 'public'
        : current.visibility,
    coverPath: patch.coverPath !== undefined ? String(patch.coverPath) : current.coverPath,
    sortOrder: patch.sortOrder !== undefined ? Number(patch.sortOrder) || 0 : current.sortOrder,
    updatedAt: new Date().toISOString(),
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE podcast_categories
       SET slug=$2, name=$3, description=$4, owner_department=$5, parent_id=$6, visibility=$7, cover_path=$8, sort_order=$9, updated_at=CURRENT_TIMESTAMP
       WHERE id=$1`,
      [
        updated.id,
        updated.slug,
        updated.name,
        updated.description,
        updated.ownerDepartment,
        updated.parentId,
        updated.visibility,
        updated.coverPath,
        updated.sortOrder,
      ]
    );
  } else {
    await writeJsonStore((s) => ({
      ...s,
      categories: s.categories.map((c) => (c.id === id ? updated : c)),
    }));
  }

  await addAuditLog({
    user: actor.username,
    userRole: actor.role,
    category: 'settings',
    action: 'PODCAST_CATEGORY_UPDATED',
    target: updated.name,
    status: 'success',
    ipAddress: actor.clientIp,
    details: `ویرایش کانال پادکست «${updated.name}»`,
  }).catch(() => {});

  return updated;
}

export async function deletePodcastCategory(id: string, actor: VideoGalleryActor): Promise<void> {
  const categories = await listPodcastCategories();
  const target = categories.find((c) => c.id === id);
  if (!target) throw new Error('کانال پادکست یافت نشد.');
  const fallbackParentId = target.parentId || null;

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    // Lift child sub-categories to parent so no orphan categories remain hidden
    await pool.query(`UPDATE podcast_categories SET parent_id = $2 WHERE parent_id = $1`, [id, fallbackParentId]);
    await pool.query(`UPDATE podcast_items SET category_id = $2 WHERE category_id = $1`, [id, fallbackParentId]);
    await pool.query(`DELETE FROM podcast_categories WHERE id = $1`, [id]);
  } else {
    await writeJsonStore((s) => ({
      ...s,
      categories: s.categories
        .filter((c) => c.id !== id)
        .map((c) => (c.parentId === id ? { ...c, parentId: fallbackParentId } : c)),
      episodes: s.episodes.map((ep) => (ep.categoryId === id ? { ...ep, categoryId: fallbackParentId } : ep)),
    }));
  }

  await addAuditLog({
    user: actor.username,
    userRole: actor.role,
    category: 'settings',
    action: 'PODCAST_CATEGORY_DELETED',
    target: target.name,
    status: 'success',
    ipAddress: actor.clientIp,
    details: `حذف کانال پادکست «${target.name}»`,
  }).catch(() => {});
}

export async function setPodcastCategoryFeaturedEpisode(
  categoryId: string,
  episodeId: string | null
): Promise<void> {
  if (!categoryId) return;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE podcast_categories SET featured_episode_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [categoryId, episodeId]
    );
    return;
  }
  await writeJsonStore((s) => ({
    ...s,
    categories: s.categories.map((c) =>
      c.id === categoryId
        ? { ...c, featuredEpisodeId: episodeId, updatedAt: new Date().toISOString() }
        : c
    ),
  }));
}

export async function clearFeaturedEpisodeFromCategories(episodeId: string): Promise<void> {
  if (!episodeId) return;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE podcast_categories SET featured_episode_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE featured_episode_id = $1`,
      [episodeId]
    );
    return;
  }
  await writeJsonStore((s) => ({
    ...s,
    categories: s.categories.map((c) =>
      c.featuredEpisodeId === episodeId
        ? { ...c, featuredEpisodeId: null, updatedAt: new Date().toISOString() }
        : c
    ),
  }));
}

export async function listPodcastEpisodes(): Promise<PodcastEpisode[]> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT * FROM podcast_items ORDER BY created_at DESC`);
    return res.rows.map(mapEpisodeRow);
  }
  return [...readJsonStore().episodes].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function getPodcastEpisodeById(id: string): Promise<PodcastEpisode | null> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT * FROM podcast_items WHERE id = $1 LIMIT 1`, [id]);
    return res.rows[0] ? mapEpisodeRow(res.rows[0]) : null;
  }
  return readJsonStore().episodes.find((ep) => ep.id === id) || null;
}

export async function createPodcastEpisode(episode: PodcastEpisode): Promise<PodcastEpisode> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `INSERT INTO podcast_items (
         id, title, description, host_name, episode_number, season_number, category_id, tags,
         file_path, cover_path, original_filename, file_size, mime_type, extension, duration_seconds,
         status, visibility, featured, allow_download, allow_share,
         plays_count, likes_count, shares_count, downloads_count, listen_seconds_total,
         uploaded_by, uploaded_by_name, uploaded_by_username
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)`,
      [
        episode.id,
        episode.title,
        episode.description,
        episode.hostName,
        episode.episodeNumber,
        episode.seasonNumber,
        episode.categoryId,
        JSON.stringify(episode.tags || []),
        episode.filePath,
        episode.coverPath,
        episode.originalFilename,
        episode.fileSize,
        episode.mimeType,
        episode.extension,
        episode.durationSeconds,
        episode.status,
        episode.visibility,
        episode.featured,
        episode.allowDownload,
        episode.allowShare,
        episode.playsCount,
        episode.likesCount,
        episode.sharesCount,
        episode.downloadsCount,
        episode.listenSecondsTotal,
        episode.uploadedBy,
        episode.uploadedByName,
        episode.uploadedByUsername,
      ]
    );
  } else {
    await writeJsonStore((s) => ({ ...s, episodes: [episode, ...s.episodes] }));
  }
  return episode;
}

export async function updatePodcastEpisode(
  id: string,
  patch: Partial<PodcastEpisode>
): Promise<PodcastEpisode | null> {
  const current = await getPodcastEpisodeById(id);
  if (!current) return null;

  const updated: PodcastEpisode = {
    ...current,
    title: patch.title !== undefined ? String(patch.title).trim().slice(0, 260) || current.title : current.title,
    description:
      patch.description !== undefined ? String(patch.description).trim().slice(0, 4000) : current.description,
    hostName: patch.hostName !== undefined ? String(patch.hostName).trim().slice(0, 160) : current.hostName,
    episodeNumber:
      patch.episodeNumber !== undefined
        ? patch.episodeNumber === null || String(patch.episodeNumber).trim() === ''
          ? null
          : Math.max(1, Math.round(Number(patch.episodeNumber) || 1))
        : current.episodeNumber,
    seasonNumber:
      patch.seasonNumber !== undefined
        ? patch.seasonNumber === null || String(patch.seasonNumber).trim() === ''
          ? null
          : Math.max(1, Math.round(Number(patch.seasonNumber) || 1))
        : current.seasonNumber,
    categoryId: patch.categoryId !== undefined ? patch.categoryId || null : current.categoryId,
    tags: patch.tags !== undefined ? normalizeTags(patch.tags) : current.tags,
    filePath: patch.filePath !== undefined ? String(patch.filePath) : current.filePath,
    coverPath: patch.coverPath !== undefined ? String(patch.coverPath) : current.coverPath,
    originalFilename:
      patch.originalFilename !== undefined ? String(patch.originalFilename) : current.originalFilename,
    fileSize: patch.fileSize !== undefined ? Number(patch.fileSize) || 0 : current.fileSize,
    mimeType: patch.mimeType !== undefined ? String(patch.mimeType) : current.mimeType,
    extension: patch.extension !== undefined ? sanitizeAudioExtension(patch.extension) : current.extension,
    durationSeconds:
      patch.durationSeconds !== undefined ? Math.max(0, Math.round(Number(patch.durationSeconds) || 0)) : current.durationSeconds,
    status: patch.status !== undefined ? (patch.status === 'draft' ? 'draft' : 'published') : current.status,
    visibility:
      patch.visibility !== undefined
        ? patch.visibility === 'internal'
          ? 'internal'
          : patch.visibility === 'private'
          ? 'private'
          : 'public'
        : current.visibility,
    featured: patch.featured !== undefined ? Boolean(patch.featured) : current.featured,
    allowDownload: patch.allowDownload !== undefined ? Boolean(patch.allowDownload) : current.allowDownload,
    allowShare: patch.allowShare !== undefined ? Boolean(patch.allowShare) : current.allowShare,
    updatedAt: new Date().toISOString(),
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE podcast_items SET
         title=$2, description=$3, host_name=$4, episode_number=$5, season_number=$6, category_id=$7,
         tags=$8::jsonb, file_path=$9, cover_path=$10, original_filename=$11, file_size=$12,
         mime_type=$13, extension=$14, duration_seconds=$15, status=$16, visibility=$17,
         featured=$18, allow_download=$19, allow_share=$20, updated_at=CURRENT_TIMESTAMP
       WHERE id=$1`,
      [
        updated.id,
        updated.title,
        updated.description,
        updated.hostName,
        updated.episodeNumber,
        updated.seasonNumber,
        updated.categoryId,
        JSON.stringify(updated.tags),
        updated.filePath,
        updated.coverPath,
        updated.originalFilename,
        updated.fileSize,
        updated.mimeType,
        updated.extension,
        updated.durationSeconds,
        updated.status,
        updated.visibility,
        updated.featured,
        updated.allowDownload,
        updated.allowShare,
      ]
    );
  } else {
    await writeJsonStore((s) => ({
      ...s,
      episodes: s.episodes.map((ep) => (ep.id === id ? updated : ep)),
    }));
  }
  return updated;
}

export async function deletePodcastEpisodeAndFiles(id: string): Promise<boolean> {
  const episode = await getPodcastEpisodeById(id);
  if (!episode) return false;
  const settings = await getPodcastSettings();

  if (episode.filePath && isConfinedPath(settings.storagePath, episode.filePath)) {
    await fs.promises.unlink(episode.filePath).catch(() => {});
  }
  if (episode.coverPath && isConfinedPath(settings.storagePath, episode.coverPath)) {
    await fs.promises.unlink(episode.coverPath).catch(() => {});
  }

  await clearFeaturedEpisodeFromCategories(id);

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(`DELETE FROM podcast_likes WHERE episode_id = $1`, [id]);
    await pool.query(`DELETE FROM podcast_analytics_events WHERE episode_id = $1`, [id]);
    await pool.query(`DELETE FROM podcast_items WHERE id = $1`, [id]);
  } else {
    await writeJsonStore((s) => {
      const nextLikes = { ...(s.likesByEpisode || {}) };
      delete nextLikes[id];
      return {
        ...s,
        episodes: s.episodes.filter((ep) => ep.id !== id),
        likesByEpisode: nextLikes,
        analyticsEvents: (s.analyticsEvents || []).filter((e) => e.episodeId !== id),
      };
    });
  }
  return true;
}

export async function savePodcastCoverFromDataUrl(
  storageRoot: string,
  targetId: string,
  dataUrl: string,
  prefix: 'ep' | 'cat'
): Promise<{ coverPath: string; mime: string }> {
  const match = String(dataUrl || '').match(/^data:(image\/(jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error('فرمت تصویر کاور نامعتبر است. فقط JPG، PNG یا WebP مجاز است.');
  }
  const rawExt = match[2].toLowerCase() === 'jpeg' ? 'jpg' : match[2].toLowerCase();
  const base64Body = match[3].replace(/\s+/g, '');
  const buf = Buffer.from(base64Body, 'base64');
  if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
    throw new Error('حجم تصویر کاور باید کمتر از ۵ مگابایت باشد.');
  }
  const coversDir = path.resolve(storageRoot, 'covers');
  await ensurePodcastDir(coversDir);
  const fileName = `${prefix}-${sanitizeFolderSegment(targetId, 'cover')}-${crypto.randomBytes(3).toString('hex')}.${rawExt}`;
  const fullPath = path.resolve(coversDir, fileName);
  if (!isConfinedPath(storageRoot, fullPath)) {
    throw new Error('مسیر ذخیره‌سازی کاور غیرمجاز است.');
  }
  await fs.promises.writeFile(fullPath, buf);
  return { coverPath: fullPath, mime: getImageMimeForExtension(rawExt) };
}

export async function resolvePodcastSafeFile(
  filePath: string,
  storageRoot: string
): Promise<string | null> {
  if (!filePath) return null;
  const resolved = path.resolve(filePath);
  if (!isConfinedPath(storageRoot, resolved)) return null;
  try {
    const stat = await fs.promises.stat(resolved);
    return stat.isFile() ? resolved : null;
  } catch {
    return null;
  }
}

const MAX_JSON_PODCAST_EVENTS = 25000;

export async function recordPodcastAnalyticsEvent(input: {
  episodeId: string;
  categoryId?: string | null;
  eventType: PodcastAnalyticsEventType;
  listenSeconds?: number;
}): Promise<void> {
  if (!input.episodeId) return;
  const event: PodcastAnalyticsEvent = {
    id: `pevt-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    episodeId: input.episodeId,
    categoryId: input.categoryId ?? null,
    eventType: input.eventType,
    listenSeconds: input.eventType === 'listen' ? Math.max(0, Math.round(Number(input.listenSeconds) || 0)) : 0,
    createdAt: new Date().toISOString(),
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool
      .query(
        `INSERT INTO podcast_analytics_events (id, episode_id, category_id, event_type, listen_seconds, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [event.id, event.episodeId, event.categoryId, event.eventType, event.listenSeconds, event.createdAt]
      )
      .catch(() => {});
    return;
  }

  await writeJsonStore((s) => {
    const list = Array.isArray(s.analyticsEvents) ? [...s.analyticsEvents] : [];
    list.push(event);
    if (list.length > MAX_JSON_PODCAST_EVENTS) {
      list.splice(0, list.length - MAX_JSON_PODCAST_EVENTS);
    }
    return { ...s, analyticsEvents: list };
  });
}

export async function listPodcastAnalyticsEventsInRange(
  fromUtcIso: string,
  toUtcIso: string,
  episodeIds: string[]
): Promise<PodcastAnalyticsEvent[]> {
  if (episodeIds.length === 0) return [];
  const idSet = new Set(episodeIds);

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `SELECT id, episode_id, category_id, event_type, listen_seconds, created_at
       FROM podcast_analytics_events
       WHERE created_at >= $1 AND created_at <= $2 AND episode_id = ANY($3::text[])
       ORDER BY created_at ASC`,
      [fromUtcIso, toUtcIso, episodeIds]
    );
    return res.rows.map((r: any) => ({
      id: String(r.id),
      episodeId: String(r.episode_id),
      categoryId: r.category_id ? String(r.category_id) : null,
      eventType: String(r.event_type) as PodcastAnalyticsEventType,
      listenSeconds: Math.max(0, Number(r.listen_seconds || 0)),
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  }

  const fromMs = new Date(fromUtcIso).getTime();
  const toMs = new Date(toUtcIso).getTime();
  const events = readJsonStore().analyticsEvents || [];
  return events.filter((e) => {
    if (!idSet.has(e.episodeId)) return false;
    const ms = new Date(e.createdAt).getTime();
    return Number.isFinite(ms) && ms >= fromMs && ms <= toMs;
  });
}

export async function incrementPodcastMetric(
  id: string,
  field: 'plays' | 'likes' | 'shares' | 'downloads'
): Promise<number> {
  const columnMap = {
    plays: 'plays_count',
    likes: 'likes_count',
    shares: 'shares_count',
    downloads: 'downloads_count',
  } as const;
  const propMap = {
    plays: 'playsCount',
    likes: 'likesCount',
    shares: 'sharesCount',
    downloads: 'downloadsCount',
  } as const;
  const eventMap = {
    plays: 'play',
    likes: 'like',
    shares: 'share',
    downloads: 'download',
  } as const;

  let catId: string | null = null;
  let nextVal = 0;

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const col = columnMap[field];
    const res = await pool.query(
      `UPDATE podcast_items SET ${col} = COALESCE(${col}, 0) + 1 WHERE id = $1 RETURNING ${col} AS cnt, category_id`,
      [id]
    );
    if (res.rowCount) {
      nextVal = Number(res.rows[0]?.cnt || 0);
      catId = res.rows[0]?.category_id ? String(res.rows[0].category_id) : null;
      await recordPodcastAnalyticsEvent({
        episodeId: id,
        categoryId: catId,
        eventType: eventMap[field],
      }).catch(() => {});
    }
    return nextVal;
  }
  const prop = propMap[field];
  let matched = false;
  await writeJsonStore((s) => ({
    ...s,
    episodes: s.episodes.map((ep) => {
      if (ep.id !== id) return ep;
      matched = true;
      catId = ep.categoryId;
      const updated = { ...ep, [prop]: (ep[prop] || 0) + 1 };
      nextVal = updated[prop];
      return updated;
    }),
  }));
  if (matched) {
    await recordPodcastAnalyticsEvent({
      episodeId: id,
      categoryId: catId,
      eventType: eventMap[field],
    }).catch(() => {});
  }
  return nextVal;
}

export async function getLikedPodcastIdsForActor(actorKey: string): Promise<string[]> {
  if (!actorKey) return [];
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT episode_id FROM podcast_likes WHERE actor_key = $1`, [actorKey]);
    return res.rows.map((r: any) => String(r.episode_id));
  }
  const likesMap = readJsonStore().likesByEpisode || {};
  return Object.entries(likesMap)
    .filter(([, users]) => Array.isArray(users) && users.includes(actorKey))
    .map(([epId]) => epId);
}

export async function togglePodcastLike(
  id: string,
  actorKey: string,
  action: 'like' | 'unlike' | 'toggle' = 'toggle'
): Promise<{ likesCount: number; liked: boolean }> {
  const safeActor = String(actorKey || '').trim().slice(0, 150) || 'anon:default';
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const existing = await pool.query(
      `SELECT 1 FROM podcast_likes WHERE episode_id = $1 AND actor_key = $2 LIMIT 1`,
      [id, safeActor]
    );
    const alreadyLiked = (existing.rowCount || 0) > 0;
    const wantLike = action === 'like' ? true : action === 'unlike' ? false : !alreadyLiked;

    if (wantLike && !alreadyLiked) {
      await pool.query(
        `INSERT INTO podcast_likes (episode_id, actor_key) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [id, safeActor]
      );
      const res = await pool.query(
        `UPDATE podcast_items SET likes_count = COALESCE(likes_count, 0) + 1 WHERE id = $1 RETURNING likes_count AS cnt, category_id`,
        [id]
      );
      if (res.rowCount) {
        await recordPodcastAnalyticsEvent({
          episodeId: id,
          categoryId: res.rows[0]?.category_id ? String(res.rows[0].category_id) : null,
          eventType: 'like',
        }).catch(() => {});
      }
      return { likesCount: Math.max(0, Number(res.rows[0]?.cnt || 0)), liked: true };
    }
    if (!wantLike && alreadyLiked) {
      await pool.query(
        `DELETE FROM podcast_likes WHERE episode_id = $1 AND actor_key = $2`,
        [id, safeActor]
      );
      const res = await pool.query(
        `UPDATE podcast_items SET likes_count = GREATEST(0, COALESCE(likes_count, 0) - 1) WHERE id = $1 RETURNING likes_count AS cnt, category_id`,
        [id]
      );
      if (res.rowCount) {
        await recordPodcastAnalyticsEvent({
          episodeId: id,
          categoryId: res.rows[0]?.category_id ? String(res.rows[0].category_id) : null,
          eventType: 'unlike',
        }).catch(() => {});
      }
      return { likesCount: Math.max(0, Number(res.rows[0]?.cnt || 0)), liked: false };
    }
    const cur = await pool.query(`SELECT likes_count AS cnt FROM podcast_items WHERE id = $1 LIMIT 1`, [id]);
    return { likesCount: Math.max(0, Number(cur.rows[0]?.cnt || 0)), liked: alreadyLiked };
  }

  let result = { likesCount: 0, liked: false };
  let eventToRecord: PodcastAnalyticsEventType | null = null;
  let catId: string | null = null;
  await writeJsonStore((s) => {
    const likesMap = { ...(s.likesByEpisode || {}) };
    const list = Array.isArray(likesMap[id]) ? [...likesMap[id]] : [];
    const idx = list.indexOf(safeActor);
    const alreadyLiked = idx >= 0;
    const wantLike = action === 'like' ? true : action === 'unlike' ? false : !alreadyLiked;
    let delta = 0;

    if (wantLike && !alreadyLiked) {
      list.push(safeActor);
      delta = 1;
      result.liked = true;
      eventToRecord = 'like';
    } else if (!wantLike && alreadyLiked) {
      list.splice(idx, 1);
      delta = -1;
      result.liked = false;
      eventToRecord = 'unlike';
    } else {
      result.liked = alreadyLiked;
    }
    likesMap[id] = list;

    const episodes = s.episodes.map((ep) => {
      if (ep.id !== id) return ep;
      catId = ep.categoryId;
      const nextCount = Math.max(0, (ep.likesCount || 0) + delta);
      result.likesCount = nextCount;
      return { ...ep, likesCount: nextCount };
    });
    return { ...s, episodes, likesByEpisode: likesMap };
  });
  if (eventToRecord) {
    await recordPodcastAnalyticsEvent({
      episodeId: id,
      categoryId: catId,
      eventType: eventToRecord,
    }).catch(() => {});
  }
  return result;
}

export async function recordPodcastListenSeconds(id: string, seconds: number): Promise<void> {
  const clamped = Math.min(120, Math.max(1, Math.round(seconds)));
  if (!Number.isFinite(clamped)) return;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `UPDATE podcast_items SET listen_seconds_total = COALESCE(listen_seconds_total, 0) + $2 WHERE id = $1 RETURNING category_id`,
      [id, clamped]
    );
    if (res.rowCount) {
      await recordPodcastAnalyticsEvent({
        episodeId: id,
        categoryId: res.rows[0]?.category_id ? String(res.rows[0].category_id) : null,
        eventType: 'listen',
        listenSeconds: clamped,
      }).catch(() => {});
    }
    return;
  }
  let matched = false;
  let catId: string | null = null;
  await writeJsonStore((s) => ({
    ...s,
    episodes: s.episodes.map((ep) => {
      if (ep.id !== id) return ep;
      matched = true;
      catId = ep.categoryId;
      return { ...ep, listenSecondsTotal: (ep.listenSecondsTotal || 0) + clamped };
    }),
  }));
  if (matched) {
    await recordPodcastAnalyticsEvent({
      episodeId: id,
      categoryId: catId,
      eventType: 'listen',
      listenSeconds: clamped,
    }).catch(() => {});
  }
}

export function isPodcastPubliclyAccessible(
  episode: PodcastEpisode,
  categoryMap: Map<string, PodcastCategory>
): boolean {
  if (episode.status !== 'published' || episode.visibility !== 'public') return false;
  if (!episode.filePath) return false;
  if (episode.categoryId) {
    const seen = new Set<string>();
    let curr = categoryMap.get(episode.categoryId);
    while (curr && !seen.has(curr.id)) {
      seen.add(curr.id);
      if (curr.visibility === 'internal') return false;
      curr = curr.parentId ? categoryMap.get(curr.parentId) : undefined;
    }
  }
  return true;
}

export function serializePodcastEpisodeDto(
  episode: PodcastEpisode,
  categoryMap: Map<string, PodcastCategory>,
  options?: { streamToken?: string }
) {
  const cat = episode.categoryId ? categoryMap.get(episode.categoryId) : undefined;
  const qs = options?.streamToken ? `?st=${encodeURIComponent(options.streamToken)}` : '';
  return {
    id: episode.id,
    title: episode.title,
    description: episode.description,
    hostName: episode.hostName,
    episodeNumber: episode.episodeNumber,
    seasonNumber: episode.seasonNumber,
    categoryId: episode.categoryId,
    categoryName: cat?.name || '',
    categorySlug: cat?.slug || '',
    ownerDepartment: cat?.ownerDepartment || '',
    tags: episode.tags,
    hasAudio: Boolean(episode.filePath),
    hasCover: Boolean(episode.coverPath || cat?.coverPath),
    streamUrl: `/api/podcasts/stream/${encodeURIComponent(episode.id)}${qs}`,
    coverUrl: episode.coverPath
      ? `/api/podcasts/cover/${encodeURIComponent(episode.id)}${qs}`
      : cat?.coverPath
      ? `/api/podcasts/category-cover/${encodeURIComponent(cat.id)}${qs}`
      : '',
    downloadUrl: `/api/podcasts/download/${encodeURIComponent(episode.id)}${qs}`,
    originalFilename: episode.originalFilename,
    fileSize: episode.fileSize,
    mimeType: episode.mimeType,
    extension: episode.extension,
    durationSeconds: episode.durationSeconds,
    status: episode.status,
    visibility: episode.visibility,
    featured: episode.featured,
    categoryFeatured: Boolean(cat && cat.featuredEpisodeId && cat.featuredEpisodeId === episode.id),
    allowDownload: episode.allowDownload,
    allowShare: episode.allowShare,
    playsCount: episode.playsCount,
    likesCount: episode.likesCount,
    sharesCount: episode.sharesCount,
    downloadsCount: episode.downloadsCount,
    listenSecondsTotal: episode.listenSecondsTotal,
    uploadedBy: episode.uploadedBy,
    uploadedByName: episode.uploadedByName,
    uploadedByUsername: episode.uploadedByUsername,
    createdAt: episode.createdAt,
    updatedAt: episode.updatedAt,
  };
}

function mapPodcastReportRow(r: any): PodcastReportItem {
  return {
    id: String(r.id),
    episodeId: String(r.episode_id),
    episodeTitle: String(r.episode_title || ''),
    categoryId: r.category_id ? String(r.category_id) : null,
    categoryName: String(r.category_name || ''),
    reason: (ALLOWED_PODCAST_REPORT_REASONS.includes(r.reason) ? r.reason : 'other') as PodcastReportReason,
    description: String(r.description || ''),
    reporterUserId: r.reporter_user_id ? String(r.reporter_user_id) : null,
    reporterUsername: r.reporter_username ? String(r.reporter_username) : null,
    reporterName: String(r.reporter_name || ''),
    reporterIp: String(r.reporter_ip || ''),
    status: (ALLOWED_PODCAST_REPORT_STATUSES.includes(r.status) ? r.status : 'open') as PodcastReportStatus,
    adminAction: String(r.admin_action || ''),
    adminNote: String(r.admin_note || ''),
    reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
    reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function createPodcastReport(input: {
  episode: PodcastEpisode;
  category: PodcastCategory | null | undefined;
  reason: PodcastReportReason;
  description: string;
  actor: VideoGalleryActor | null;
  clientIp: string;
}): Promise<PodcastReportItem> {
  const now = new Date().toISOString();
  const report: PodcastReportItem = {
    id: `prep-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    episodeId: input.episode.id,
    episodeTitle: input.episode.title,
    categoryId: input.episode.categoryId || null,
    categoryName: input.category?.name || '',
    reason: input.reason,
    description: String(input.description || '').slice(0, 1000).trim(),
    reporterUserId: input.actor?.userId || null,
    reporterUsername: input.actor?.username || null,
    reporterName: input.actor?.fullName || input.actor?.username || 'مهمان',
    reporterIp: String(input.clientIp || '127.0.0.1').slice(0, 64),
    status: 'open',
    adminAction: '',
    adminNote: '',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `INSERT INTO podcast_reports (
         id, episode_id, episode_title, category_id, category_name,
         reason, description, reporter_user_id, reporter_username, reporter_name, reporter_ip,
         status, admin_action, admin_note, reviewed_by, reviewed_at, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        report.id,
        report.episodeId,
        report.episodeTitle,
        report.categoryId,
        report.categoryName,
        report.reason,
        report.description,
        report.reporterUserId,
        report.reporterUsername,
        report.reporterName,
        report.reporterIp,
        report.status,
        report.adminAction,
        report.adminNote,
        report.reviewedBy,
        report.reviewedAt,
        report.createdAt,
        report.updatedAt,
      ]
    );
  } else {
    await writeJsonStore((store) => ({
      ...store,
      reports: [report, ...(store.reports || [])].slice(0, 2000),
    }));
  }

  return report;
}

export async function listAllPodcastReports(): Promise<PodcastReportItem[]> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT * FROM podcast_reports ORDER BY created_at DESC LIMIT 1000`);
    return res.rows.map(mapPodcastReportRow);
  }
  const items = readJsonStore().reports || [];
  return [...items].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export async function getPodcastReportById(id: string): Promise<PodcastReportItem | null> {
  if (!id) return null;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT * FROM podcast_reports WHERE id = $1 LIMIT 1`, [id]);
    return res.rows[0] ? mapPodcastReportRow(res.rows[0]) : null;
  }
  return (readJsonStore().reports || []).find((r) => r.id === id) || null;
}

export async function updatePodcastReport(
  id: string,
  patch: {
    status?: PodcastReportStatus;
    adminNote?: string;
    adminAction?: string;
    reviewedBy: string;
  }
): Promise<PodcastReportItem | null> {
  const existing = await getPodcastReportById(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const updated: PodcastReportItem = {
    ...existing,
    status:
      patch.status && ALLOWED_PODCAST_REPORT_STATUSES.includes(patch.status)
        ? patch.status
        : existing.status,
    adminNote:
      patch.adminNote !== undefined ? String(patch.adminNote).slice(0, 1000).trim() : existing.adminNote,
    adminAction:
      patch.adminAction !== undefined ? String(patch.adminAction).slice(0, 48) : existing.adminAction,
    reviewedBy: patch.reviewedBy,
    reviewedAt: now,
    updatedAt: now,
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `UPDATE podcast_reports
       SET status = $2, admin_note = $3, admin_action = $4,
           reviewed_by = $5, reviewed_at = $6, updated_at = $7
       WHERE id = $1
       RETURNING *`,
      [
        updated.id,
        updated.status,
        updated.adminNote,
        updated.adminAction,
        updated.reviewedBy,
        updated.reviewedAt,
        updated.updatedAt,
      ]
    );
    return res.rows[0] ? mapPodcastReportRow(res.rows[0]) : null;
  }

  await writeJsonStore((store) => ({
    ...store,
    reports: (store.reports || []).map((r) => (r.id === updated.id ? updated : r)),
  }));
  return updated;
}

export async function deletePodcastReport(id: string): Promise<boolean> {
  if (!id) return false;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`DELETE FROM podcast_reports WHERE id = $1`, [id]);
    return (res.rowCount || 0) > 0;
  }
  let removed = false;
  await writeJsonStore((store) => {
    const prev = store.reports || [];
    const next = prev.filter((r) => r.id !== id);
    removed = next.length < prev.length;
    return { ...store, reports: next };
  });
  return removed;
}

export { testStoragePath };
