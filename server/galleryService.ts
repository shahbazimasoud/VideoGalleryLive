import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import * as webpush from 'web-push';
import {
  getPgPool,
  isPostgresConnected,
  ensurePostgresConnection,
  getUserGroups,
  getAllUsers,
  getActiveDirectoryConfig,
  getAccessPolicies,
  addAuditLog,
} from './db';

export interface VideoGallerySettings {
  storagePath: string;
  maxFileSizeMb: number;
  allowedExtensions: string[];
  publicGalleryEnabled: boolean;
  publicGalleryTitle: string;
  publicGallerySubtitle: string;
  publicGalleryFooterText?: string;
  publicVideosNavLabel?: string;
  publicPodcastsNavLabel?: string;
  publicLiveEnabled?: boolean;
  publicLiveNavLabel?: string;
  publicSidebarChannelsTitle?: string;
  publicSidebarPodcastChannelsTitle?: string;
  publicVideosSectionTitle?: string;
  publicVideosSectionSubtitle?: string;
  publicChannelsShowcaseTitle?: string;
  publicChannelsShowcaseSubtitle?: string;
  allowAnonymousDownload: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface VideoCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
  ownerDepartment: string;
  parentId: string | null;
  storagePath: string;
  color: string;
  icon: string;
  coverImageUrl: string;
  visibility: 'public' | 'internal';
  allowedGroupIds: string[];
  allowedUserIds: string[];
  sortOrder: number;
  featuredVideoId?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface VideoItem {
  id: string;
  title: string;
  description: string;
  categoryId: string | null;
  tags: string[];
  department: string;
  speaker: string;
  visibility: 'public' | 'internal' | 'private';
  status: 'published' | 'draft' | 'uploading';
  featured: boolean;
  allowDownload: boolean;
  allowShare: boolean;
  allowLike: boolean;
  originalFilename: string;
  storedFilename: string;
  storageRoot: string;
  thumbnailFilename: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  durationSeconds: number;
  width: number;
  height: number;
  viewsCount: number;
  likesCount: number;
  sharesCount?: number;
  downloadsCount?: number;
  watchSecondsTotal?: number;
  uploadedById: string;
  uploadedByName: string;
  uploadedByUsername: string;
  createdAt: string;
  updatedAt: string;
}

export type VideoAnalyticsEventType = 'view' | 'like' | 'unlike' | 'share' | 'download' | 'watch';

export interface VideoAnalyticsEvent {
  id: string;
  videoId: string;
  categoryId: string | null;
  eventType: VideoAnalyticsEventType;
  watchSeconds: number;
  shareChannel?: string;
  actorIp: string;
  actorUserId?: string | null;
  createdAt: string;
}

export interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface VideoCategorySubscription {
  id: string;
  categoryId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string;
  createdAt: string;
}

export interface VideoGalleryActor {
  userId: string;
  username: string;
  fullName: string;
  role: string;
  groupIds: string[];
  isSuperAdmin: boolean;
  policy: any;
  clientIp: string;
}

export interface VideoGalleryResolvedPermissions {
  isSuperAdmin: boolean;
  canViewGallery: boolean;
  canUploadVideos: boolean;
  canEditVideos: boolean;
  canDeleteVideos: boolean;
  canCreateCategories: boolean;
  canManageCategories: boolean;
  canManageSettings: boolean;
  canFeatureHome: boolean;
  canViewReports: boolean;
  videoCategoryScope: 'all' | 'specific';
  allowedCategoryIds: string[];
  ownedCategoryIds: string[];
  canUploadToCategoryIds: string[];
  canEditCategoryIds: string[];
  canDeleteCategoryIds: string[];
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

export type VideoReportReason =
  | 'broken_playback'
  | 'inappropriate'
  | 'wrong_category'
  | 'outdated'
  | 'copyright'
  | 'audio_quality'
  | 'other';

export type VideoReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export interface VideoReportItem {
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
}

interface GalleryJsonStore {
  settings: VideoGallerySettings;
  categories: VideoCategory[];
  videos: VideoItem[];
  subscriptions?: VideoCategorySubscription[];
  reports?: VideoReportItem[];
  analyticsEvents?: VideoAnalyticsEvent[];
  vapidKeys?: VapidKeyPair;
}

const STORE_FILE = path.resolve(process.cwd(), 'backend', 'video_gallery_store.json');
const DEFAULT_STORAGE_DIR = path.resolve(process.cwd(), 'data', 'video_gallery');

const DEFAULT_ALLOWED_EXTENSIONS = ['mp4', 'webm', 'mov', 'm4v', 'ogg', 'mkv'];

const EXTENSION_MIME_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogg: 'video/ogg',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
};

const FORBIDDEN_SYSTEM_PREFIXES = [
  '/etc',
  '/bin',
  '/sbin',
  '/usr',
  '/proc',
  '/sys',
  '/dev',
  '/boot',
  '/lib',
  '/lib64',
  '/root',
];

const STREAM_TOKEN_SECRET = crypto
  .createHash('sha256')
  .update(String(process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex')) + ':video-stream')
  .digest();

const DEFAULT_SETTINGS: VideoGallerySettings = {
  storagePath: DEFAULT_STORAGE_DIR,
  maxFileSizeMb: 2048,
  allowedExtensions: DEFAULT_ALLOWED_EXTENSIONS,
  publicGalleryEnabled: true,
  publicGalleryTitle: 'گالری ویدیوهای سازمانی',
  publicGallerySubtitle: 'مجموعه ویدیوهای آموزشی، اطلاعیه‌ها، رویدادها و محتوای واحدهای مختلف سازمان',
  publicGalleryFooterText: '',
  publicVideosNavLabel: '',
  publicPodcastsNavLabel: '',
  publicLiveEnabled: true,
  publicLiveNavLabel: '',
  publicSidebarChannelsTitle: '',
  publicSidebarPodcastChannelsTitle: '',
  publicVideosSectionTitle: '',
  publicVideosSectionSubtitle: '',
  publicChannelsShowcaseTitle: '',
  publicChannelsShowcaseSubtitle: '',
  allowAnonymousDownload: false,
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

const DEFAULT_CATEGORIES: VideoCategory[] = [
  {
    id: 'cat-hr',
    slug: 'human-resources',
    name: 'منابع انسانی و فرهنگ سازمانی',
    description: 'معرفی همکاران جدید، راهنمای رفاهی، قوانین اداری و ویدیوهای فرهنگ سازمانی.',
    ownerDepartment: 'منابع انسانی',
    parentId: null,
    storagePath: '',
    color: 'emerald',
    icon: 'users',
    coverImageUrl: '/src/assets/images/gallery_cat_hr_1798236649982.jpg',
    visibility: 'public',
    allowedGroupIds: [],
    allowedUserIds: [],
    sortOrder: 1,
    createdBy: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'cat-it',
    slug: 'it-training',
    name: 'فناوری اطلاعات و آموزش نرم‌افزار',
    description: 'آموزش سامانه‌های داخلی، امنیت اطلاعات، نکات کار با تجهیزات و وبینارهای فنی.',
    ownerDepartment: 'فناوری اطلاعات',
    parentId: null,
    storagePath: '',
    color: 'cobalt',
    icon: 'monitor',
    coverImageUrl: '/src/assets/images/gallery_cat_it_1798236651414.jpg',
    visibility: 'public',
    allowedGroupIds: [],
    allowedUserIds: [],
    sortOrder: 2,
    createdBy: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'cat-hse',
    slug: 'hse-safety',
    name: 'ایمنی، بهداشت و محیط زیست (HSE)',
    description: 'دستورالعمل‌های ایمنی، مانورهای اضطراری، ارگونومی محیط کار و سلامت کارکنان.',
    ownerDepartment: 'HSE',
    parentId: null,
    storagePath: '',
    color: 'amber',
    icon: 'shield',
    coverImageUrl: '/src/assets/images/gallery_cat_hse_1798236651296.jpg',
    visibility: 'public',
    allowedGroupIds: [],
    allowedUserIds: [],
    sortOrder: 3,
    createdBy: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'cat-events',
    slug: 'events-news',
    name: 'اخبار، همایش‌ها و رویدادها',
    description: 'گزارش تصویری گردهمایی‌ها، پیام مدیریت، دستاوردها و رویدادهای داخلی سازمان.',
    ownerDepartment: 'روابط عمومی',
    parentId: null,
    storagePath: '',
    color: 'rose',
    icon: 'megaphone',
    coverImageUrl: '/src/assets/images/gallery_hero_showcase_1798236650107.jpg',
    visibility: 'public',
    allowedGroupIds: [],
    allowedUserIds: [],
    sortOrder: 4,
    createdBy: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

let pgTablesInitialized = false;
let jsonWriteLock: Promise<void> = Promise.resolve();

// In-memory rate limits for public view/like endpoints
const actionCooldowns = new Map<string, number>();

function checkActionCooldown(key: string, ttlMs: number): boolean {
  const now = Date.now();
  const prev = actionCooldowns.get(key) || 0;
  if (now - prev < ttlMs) return false;
  actionCooldowns.set(key, now);
  if (actionCooldowns.size > 20000) {
    const cutoff = now - Math.max(ttlMs, 3600_000);
    for (const [k, ts] of actionCooldowns.entries()) {
      if (ts < cutoff) actionCooldowns.delete(k);
    }
  }
  return true;
}

export function createShortLivedStreamToken(videoId: string, userId: string, ttlSeconds = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ v: videoId, u: userId, e: exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', STREAM_TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyShortLivedStreamToken(token: string, videoId: string): boolean {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return false;
    const [payload, sig] = parts;
    const expected = crypto.createHmac('sha256', STREAM_TOKEN_SECRET).update(payload).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || parsed.v !== videoId) return false;
    if (typeof parsed.e !== 'number' || parsed.e < Math.floor(Date.now() / 1000)) return false;
    return true;
  } catch {
    return false;
  }
}

export function normalizeSlug(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || `cat-${crypto.randomBytes(3).toString('hex')}`;
}

export function sanitizeExtension(filename: string): string {
  const ext = path.extname(String(filename || '')).replace(/^\./, '').toLowerCase();
  return ext.replace(/[^a-z0-9]/g, '').slice(0, 12);
}

export function getMimeForExtension(ext: string): string {
  return EXTENSION_MIME_MAP[ext.toLowerCase()] || 'application/octet-stream';
}

export function isStoragePathAllowed(inputPath: string): { ok: boolean; resolved: string; error?: string } {
  const trimmed = String(inputPath || '').trim();
  if (!trimmed) {
    return { ok: false, resolved: '', error: 'مسیر ذخیره‌سازی نمی‌تواند خالی باشد.' };
  }
  if (trimmed.includes('\0')) {
    return { ok: false, resolved: '', error: 'مسیر شامل کاراکتر غیرمجاز است.' };
  }
  const resolved = path.resolve(trimmed);
  if (resolved === path.parse(resolved).root) {
    return { ok: false, resolved, error: 'مسیر ریشه سیستم‌عامل مجاز نیست.' };
  }
  const normalizedPosix = resolved.replace(/\\/g, '/').toLowerCase();
  for (const prefix of FORBIDDEN_SYSTEM_PREFIXES) {
    if (normalizedPosix === prefix || normalizedPosix.startsWith(prefix + '/')) {
      return { ok: false, resolved, error: `مسیر سیستمی (${prefix}) برای ذخیره ویدیوها مجاز نیست.` };
    }
  }
  return { ok: true, resolved };
}

export function isConfinedPath(baseDir: string, targetPath: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

export function getSafeMediaFilePath(storageRoot: string, filename: string, subDir?: 'thumbnails'): string | null {
  if (!storageRoot || !filename) return null;
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..') || filename.includes('\0')) {
    return null;
  }
  const baseDir = subDir ? path.resolve(storageRoot, subDir) : path.resolve(storageRoot);
  const target = path.resolve(baseDir, filename);
  if (!isConfinedPath(baseDir, target)) return null;
  return target;
}

async function ensureDirectoryExists(dirPath: string): Promise<{ created: boolean }> {
  if (fs.existsSync(dirPath)) {
    const stat = await fs.promises.stat(dirPath);
    if (!stat.isDirectory()) {
      throw new Error('مسیر مشخص‌شده یک پوشه نیست.');
    }
    return { created: false };
  }
  await fs.promises.mkdir(dirPath, { recursive: true });
  return { created: true };
}

async function computeDirectoryStats(dirPath: string): Promise<{ bytes: number; files: number }> {
  let bytes = 0;
  let files = 0;
  try {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        const sub = await computeDirectoryStats(full);
        bytes += sub.bytes;
        files += sub.files;
      } else if (entry.isFile()) {
        try {
          const st = await fs.promises.stat(full);
          bytes += st.size;
          files += 1;
        } catch {}
      }
    }
  } catch {}
  return { bytes, files };
}

export async function testStoragePath(inputPath: string, createIfMissing = false): Promise<StoragePathTestResult> {
  const check = isStoragePathAllowed(inputPath);
  if (!check.ok) {
    return {
      valid: false,
      exists: false,
      writable: false,
      created: false,
      resolvedPath: check.resolved,
      error: check.error,
    };
  }
  const resolvedPath = check.resolved;
  let exists = fs.existsSync(resolvedPath);
  let created = false;

  try {
    if (!exists) {
      if (!createIfMissing) {
        return {
          valid: true,
          exists: false,
          writable: false,
          created: false,
          resolvedPath,
          error: 'پوشه روی سرور وجود ندارد. می‌توانید با گزینه ایجاد پوشه آن را بسازید.',
        };
      }
      const res = await ensureDirectoryExists(resolvedPath);
      created = res.created;
      exists = true;
    }

    const stat = await fs.promises.stat(resolvedPath);
    if (!stat.isDirectory()) {
      return {
        valid: false,
        exists: true,
        writable: false,
        created,
        resolvedPath,
        error: 'مسیر انتخاب‌شده یک فایل است، نه پوشه.',
      };
    }

    // Verify write permission with temporary probe file
    const probeFile = path.join(resolvedPath, `.gallery-write-test-${crypto.randomBytes(4).toString('hex')}`);
    await fs.promises.writeFile(probeFile, 'ok', 'utf8');
    await fs.promises.unlink(probeFile);

    // Ensure thumbnails subfolder exists
    await fs.promises.mkdir(path.join(resolvedPath, 'thumbnails'), { recursive: true });

    let diskTotalBytes: number | undefined;
    let diskFreeBytes: number | undefined;
    let diskUsedBytes: number | undefined;
    if (typeof (fs.promises as any).statfs === 'function') {
      try {
        const sfs = await (fs.promises as any).statfs(resolvedPath);
        diskTotalBytes = Number(sfs.blocks) * Number(sfs.bsize);
        diskFreeBytes = Number(sfs.bavail) * Number(sfs.bsize);
        diskUsedBytes = Math.max(0, diskTotalBytes - diskFreeBytes);
      } catch {}
    }

    const usage = await computeDirectoryStats(resolvedPath);

    return {
      valid: true,
      exists: true,
      writable: true,
      created,
      resolvedPath,
      diskTotalBytes,
      diskFreeBytes,
      diskUsedBytes,
      usedByGalleryBytes: usage.bytes,
      fileCount: usage.files,
    };
  } catch (err: any) {
    return {
      valid: false,
      exists,
      writable: false,
      created,
      resolvedPath,
      error: err?.message || 'دسترسی نوشتن به مسیر مشخص‌شده وجود ندارد.',
    };
  }
}

function readJsonStore(): GalleryJsonStore {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
      return {
        settings: { ...DEFAULT_SETTINGS, ...(parsed?.settings || {}) },
        categories: Array.isArray(parsed?.categories) && parsed.categories.length > 0
          ? parsed.categories.map((c: any) => ({
              ...c,
              parentId: c?.parentId ? String(c.parentId) : null,
              storagePath: String(c?.storagePath || ''),
              allowedGroupIds: Array.isArray(c?.allowedGroupIds) ? c.allowedGroupIds.map(String) : [],
              allowedUserIds: Array.isArray(c?.allowedUserIds) ? c.allowedUserIds.map(String) : [],
            }))
          : DEFAULT_CATEGORIES.map((c) => ({ ...c })),
        videos: Array.isArray(parsed?.videos)
          ? parsed.videos.map((v: any) => ({
              ...v,
              allowDownload: v?.allowDownload !== false,
              allowShare: v?.allowShare !== false,
              allowLike: v?.allowLike !== false,
            }))
          : [],
        subscriptions: Array.isArray(parsed?.subscriptions) ? parsed.subscriptions : [],
        reports: Array.isArray(parsed?.reports) ? parsed.reports : [],
        analyticsEvents: Array.isArray(parsed?.analyticsEvents) ? parsed.analyticsEvents : [],
        vapidKeys: parsed?.vapidKeys?.publicKey && parsed?.vapidKeys?.privateKey ? parsed.vapidKeys : undefined,
      };
    }
  } catch {}
  return {
    settings: { ...DEFAULT_SETTINGS },
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    videos: [],
    subscriptions: [],
    reports: [],
    analyticsEvents: [],
  };
}

async function writeJsonStore(updater: (current: GalleryJsonStore) => GalleryJsonStore): Promise<GalleryJsonStore> {
  let result!: GalleryJsonStore;
  const run = async () => {
    await fs.promises.mkdir(path.dirname(STORE_FILE), { recursive: true });
    const current = readJsonStore();
    result = updater(current);
    const tmpFile = `${STORE_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.promises.writeFile(tmpFile, JSON.stringify(result, null, 2), 'utf8');
    await fs.promises.rename(tmpFile, STORE_FILE);
  };
  const next = jsonWriteLock.then(run, run);
  jsonWriteLock = next.catch(() => {});
  await next;
  return result;
}

async function ensurePgTables(): Promise<boolean> {
  if (pgTablesInitialized && isPostgresConnected()) return true;
  const ok = await ensurePostgresConnection().catch(() => false);
  if (!ok || !isPostgresConnected()) return false;
  const pool = getPgPool();
  if (!pool) return false;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS video_gallery_settings (
        id VARCHAR(32) PRIMARY KEY DEFAULT 'primary',
        config_data JSONB NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_by VARCHAR(128)
      );
      CREATE TABLE IF NOT EXISTS video_gallery_categories (
        id VARCHAR(64) PRIMARY KEY,
        slug VARCHAR(96) UNIQUE NOT NULL,
        name VARCHAR(160) NOT NULL,
        description TEXT DEFAULT '',
        owner_department VARCHAR(128) DEFAULT '',
        parent_id VARCHAR(64) REFERENCES video_gallery_categories(id) ON DELETE SET NULL,
        storage_path TEXT NOT NULL DEFAULT '',
        color VARCHAR(32) DEFAULT 'cobalt',
        icon VARCHAR(48) DEFAULT 'folder',
        cover_image_url TEXT DEFAULT '',
        visibility VARCHAR(16) NOT NULL DEFAULT 'public',
        allowed_group_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        allowed_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        sort_order INT NOT NULL DEFAULT 0,
        created_by VARCHAR(128) DEFAULT 'system',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE video_gallery_categories ADD COLUMN IF NOT EXISTS parent_id VARCHAR(64) REFERENCES video_gallery_categories(id) ON DELETE SET NULL;
      ALTER TABLE video_gallery_categories ADD COLUMN IF NOT EXISTS storage_path TEXT NOT NULL DEFAULT '';
      ALTER TABLE video_gallery_categories ADD COLUMN IF NOT EXISTS featured_video_id VARCHAR(64);
      CREATE INDEX IF NOT EXISTS idx_video_cat_parent ON video_gallery_categories(parent_id);
      CREATE TABLE IF NOT EXISTS video_gallery_items (
        id VARCHAR(64) PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT DEFAULT '',
        category_id VARCHAR(64) REFERENCES video_gallery_categories(id) ON DELETE SET NULL,
        tags JSONB NOT NULL DEFAULT '[]'::jsonb,
        department VARCHAR(128) DEFAULT '',
        speaker VARCHAR(128) DEFAULT '',
        visibility VARCHAR(16) NOT NULL DEFAULT 'public',
        status VARCHAR(16) NOT NULL DEFAULT 'published',
        featured BOOLEAN NOT NULL DEFAULT FALSE,
        original_filename VARCHAR(255) NOT NULL,
        stored_filename VARCHAR(255) NOT NULL,
        storage_root TEXT NOT NULL,
        thumbnail_filename VARCHAR(255) DEFAULT '',
        mime_type VARCHAR(128) DEFAULT 'video/mp4',
        extension VARCHAR(16) DEFAULT 'mp4',
        size_bytes BIGINT NOT NULL DEFAULT 0,
        duration_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
        width INT NOT NULL DEFAULT 0,
        height INT NOT NULL DEFAULT 0,
        views_count INT NOT NULL DEFAULT 0,
        likes_count INT NOT NULL DEFAULT 0,
        uploaded_by_id VARCHAR(128) NOT NULL,
        uploaded_by_name VARCHAR(160) NOT NULL,
        uploaded_by_username VARCHAR(128) NOT NULL,
        allow_download BOOLEAN NOT NULL DEFAULT TRUE,
        allow_share BOOLEAN NOT NULL DEFAULT TRUE,
        allow_like BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE video_gallery_items ADD COLUMN IF NOT EXISTS allow_download BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE video_gallery_items ADD COLUMN IF NOT EXISTS allow_share BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE video_gallery_items ADD COLUMN IF NOT EXISTS allow_like BOOLEAN NOT NULL DEFAULT TRUE;
      CREATE TABLE IF NOT EXISTS video_category_subscriptions (
        id VARCHAR(64) PRIMARY KEY,
        category_id VARCHAR(64) NOT NULL REFERENCES video_gallery_categories(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        user_agent TEXT DEFAULT '',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (category_id, endpoint)
      );
      CREATE INDEX IF NOT EXISTS idx_video_cat_subs_cat ON video_category_subscriptions(category_id);
      CREATE TABLE IF NOT EXISTS video_reports (
        id VARCHAR(64) PRIMARY KEY,
        video_id VARCHAR(64) NOT NULL REFERENCES video_gallery_items(id) ON DELETE CASCADE,
        video_title VARCHAR(255) NOT NULL DEFAULT '',
        category_id VARCHAR(64),
        category_name VARCHAR(160) NOT NULL DEFAULT '',
        reason VARCHAR(64) NOT NULL,
        description TEXT DEFAULT '',
        reporter_user_id VARCHAR(128),
        reporter_username VARCHAR(128),
        reporter_name VARCHAR(160) DEFAULT '',
        reporter_ip VARCHAR(64) DEFAULT '',
        status VARCHAR(24) NOT NULL DEFAULT 'open',
        admin_action VARCHAR(48) DEFAULT '',
        admin_note TEXT DEFAULT '',
        reviewed_by VARCHAR(128),
        reviewed_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_video_reports_status_created ON video_reports(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_video_reports_video ON video_reports(video_id);
      CREATE INDEX IF NOT EXISTS idx_video_reports_cat ON video_reports(category_id);
      ALTER TABLE video_gallery_items ADD COLUMN IF NOT EXISTS shares_count INT NOT NULL DEFAULT 0;
      ALTER TABLE video_gallery_items ADD COLUMN IF NOT EXISTS downloads_count INT NOT NULL DEFAULT 0;
      ALTER TABLE video_gallery_items ADD COLUMN IF NOT EXISTS watch_seconds_total DOUBLE PRECISION NOT NULL DEFAULT 0;
      CREATE TABLE IF NOT EXISTS video_analytics_events (
        id VARCHAR(64) PRIMARY KEY,
        video_id VARCHAR(64) NOT NULL REFERENCES video_gallery_items(id) ON DELETE CASCADE,
        category_id VARCHAR(64),
        event_type VARCHAR(24) NOT NULL,
        watch_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
        share_channel VARCHAR(32) DEFAULT '',
        actor_ip VARCHAR(64) DEFAULT '',
        actor_user_id VARCHAR(128),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_video_analytics_created ON video_analytics_events(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_video_analytics_video_created ON video_analytics_events(video_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_video_analytics_cat_created ON video_analytics_events(category_id, created_at DESC);
    `);

    const countRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM video_gallery_categories`);
    if (countRes.rows[0]?.cnt === 0) {
      for (const cat of DEFAULT_CATEGORIES) {
        await pool.query(
          `INSERT INTO video_gallery_categories (id, slug, name, description, owner_department, parent_id, storage_path, color, icon, cover_image_url, visibility, allowed_group_ids, allowed_user_ids, sort_order, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14,$15)
           ON CONFLICT (id) DO NOTHING`,
          [
            cat.id, cat.slug, cat.name, cat.description, cat.ownerDepartment,
            cat.parentId, cat.storagePath,
            cat.color, cat.icon, cat.coverImageUrl, cat.visibility,
            JSON.stringify(cat.allowedGroupIds), JSON.stringify(cat.allowedUserIds),
            cat.sortOrder, cat.createdBy,
          ]
        );
      }
    }

    const sRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM video_gallery_settings WHERE id = 'primary'`);
    if (sRes.rows[0]?.cnt === 0) {
      await pool.query(
        `INSERT INTO video_gallery_settings (id, config_data, updated_by) VALUES ('primary', $1::jsonb, 'system') ON CONFLICT (id) DO NOTHING`,
        [JSON.stringify(DEFAULT_SETTINGS)]
      );
    }

    pgTablesInitialized = true;
    return true;
  } catch (err) {
    console.warn('[Gallery] PostgreSQL init skipped, using JSON store:', (err as any)?.message || err);
    return false;
  }
}

export async function initVideoGallery(): Promise<void> {
  const settings = await getGallerySettings();
  try {
    await ensureDirectoryExists(settings.storagePath);
    await ensureDirectoryExists(path.join(settings.storagePath, 'thumbnails'));
  } catch (err) {
    console.warn('[Gallery] Could not initialize default storage path:', (err as any)?.message || err);
  }
  if (!fs.existsSync(STORE_FILE)) {
    await writeJsonStore((s) => s);
  }
}

function mapCategoryRow(row: any): VideoCategory {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    description: String(row.description || ''),
    ownerDepartment: String(row.owner_department || ''),
    parentId: row.parent_id ? String(row.parent_id) : null,
    storagePath: String(row.storage_path || ''),
    color: String(row.color || 'cobalt'),
    icon: String(row.icon || 'folder'),
    coverImageUrl: String(row.cover_image_url || ''),
    visibility: row.visibility === 'internal' ? 'internal' : 'public',
    allowedGroupIds: Array.isArray(row.allowed_group_ids) ? row.allowed_group_ids.map(String) : [],
    allowedUserIds: Array.isArray(row.allowed_user_ids) ? row.allowed_user_ids.map(String) : [],
    sortOrder: Number(row.sort_order || 0),
    featuredVideoId: row.featured_video_id ? String(row.featured_video_id) : null,
    createdBy: String(row.created_by || 'system'),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

function mapVideoRow(row: any): VideoItem {
  return {
    id: String(row.id),
    title: String(row.title),
    description: String(row.description || ''),
    categoryId: row.category_id ? String(row.category_id) : null,
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    department: String(row.department || ''),
    speaker: String(row.speaker || ''),
    visibility: row.visibility === 'private' ? 'private' : row.visibility === 'internal' ? 'internal' : 'public',
    status: row.status === 'draft' ? 'draft' : row.status === 'uploading' ? 'uploading' : 'published',
    featured: Boolean(row.featured),
    allowDownload: row.allow_download !== false,
    allowShare: row.allow_share !== false,
    allowLike: row.allow_like !== false,
    originalFilename: String(row.original_filename || ''),
    storedFilename: String(row.stored_filename || ''),
    storageRoot: String(row.storage_root || DEFAULT_STORAGE_DIR),
    thumbnailFilename: String(row.thumbnail_filename || ''),
    mimeType: String(row.mime_type || 'video/mp4'),
    extension: String(row.extension || 'mp4'),
    sizeBytes: Number(row.size_bytes || 0),
    durationSeconds: Number(row.duration_seconds || 0),
    width: Number(row.width || 0),
    height: Number(row.height || 0),
    viewsCount: Number(row.views_count || 0),
    likesCount: Number(row.likes_count || 0),
    sharesCount: Number(row.shares_count || 0),
    downloadsCount: Number(row.downloads_count || 0),
    watchSecondsTotal: Number(row.watch_seconds_total || 0),
    uploadedById: String(row.uploaded_by_id || ''),
    uploadedByName: String(row.uploaded_by_name || ''),
    uploadedByUsername: String(row.uploaded_by_username || ''),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function getGallerySettings(): Promise<VideoGallerySettings> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT config_data, updated_at, updated_by FROM video_gallery_settings WHERE id = 'primary'`);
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

export async function updateGallerySettings(
  patch: Partial<VideoGallerySettings>,
  actor: VideoGalleryActor
): Promise<VideoGallerySettings> {
  const current = await getGallerySettings();
  const nextStorage = patch.storagePath !== undefined ? String(patch.storagePath).trim() : current.storagePath;
  const pathCheck = isStoragePathAllowed(nextStorage);
  if (!pathCheck.ok) {
    throw new Error(pathCheck.error || 'مسیر ذخیره‌سازی نامعتبر است.');
  }

  // Ensure target path exists and is writable only when storage path is provided/changed
  if (patch.storagePath !== undefined) {
    await ensureDirectoryExists(pathCheck.resolved);
    await ensureDirectoryExists(path.join(pathCheck.resolved, 'thumbnails'));
    const probe = path.join(pathCheck.resolved, `.gallery-probe-${crypto.randomBytes(4).toString('hex')}`);
    await fs.promises.writeFile(probe, 'ok', 'utf8');
    await fs.promises.unlink(probe);
  }

  const normalizedExts = Array.isArray(patch.allowedExtensions)
    ? Array.from(
        new Set(
          patch.allowedExtensions
            .map((e) => String(e || '').replace(/^\./, '').toLowerCase().trim())
            .filter((e) => /^[a-z0-9]{2,8}$/.test(e))
        )
      )
    : current.allowedExtensions;

  const updated: VideoGallerySettings = {
    storagePath: pathCheck.resolved,
    maxFileSizeMb:
      patch.maxFileSizeMb !== undefined
        ? Math.min(20480, Math.max(10, Math.round(Number(patch.maxFileSizeMb) || 2048)))
        : current.maxFileSizeMb,
    allowedExtensions: normalizedExts.length > 0 ? normalizedExts : DEFAULT_ALLOWED_EXTENSIONS,
    publicGalleryEnabled:
      patch.publicGalleryEnabled !== undefined ? Boolean(patch.publicGalleryEnabled) : current.publicGalleryEnabled,
    publicGalleryTitle:
      patch.publicGalleryTitle !== undefined
        ? String(patch.publicGalleryTitle).trim().slice(0, 120) || DEFAULT_SETTINGS.publicGalleryTitle
        : current.publicGalleryTitle,
    publicGallerySubtitle:
      patch.publicGallerySubtitle !== undefined
        ? String(patch.publicGallerySubtitle).trim().slice(0, 300)
        : current.publicGallerySubtitle,
    publicGalleryFooterText:
      patch.publicGalleryFooterText !== undefined
        ? String(patch.publicGalleryFooterText).trim().slice(0, 400)
        : current.publicGalleryFooterText || '',
    publicVideosNavLabel:
      patch.publicVideosNavLabel !== undefined
        ? String(patch.publicVideosNavLabel).trim().slice(0, 80)
        : current.publicVideosNavLabel || '',
    publicPodcastsNavLabel:
      patch.publicPodcastsNavLabel !== undefined
        ? String(patch.publicPodcastsNavLabel).trim().slice(0, 80)
        : current.publicPodcastsNavLabel || '',
    publicLiveEnabled:
      patch.publicLiveEnabled !== undefined
        ? Boolean(patch.publicLiveEnabled)
        : current.publicLiveEnabled !== false,
    publicLiveNavLabel:
      patch.publicLiveNavLabel !== undefined
        ? String(patch.publicLiveNavLabel).trim().slice(0, 80)
        : current.publicLiveNavLabel || '',
    publicSidebarChannelsTitle:
      patch.publicSidebarChannelsTitle !== undefined
        ? String(patch.publicSidebarChannelsTitle).trim().slice(0, 120)
        : current.publicSidebarChannelsTitle || '',
    publicSidebarPodcastChannelsTitle:
      patch.publicSidebarPodcastChannelsTitle !== undefined
        ? String(patch.publicSidebarPodcastChannelsTitle).trim().slice(0, 120)
        : current.publicSidebarPodcastChannelsTitle || '',
    publicVideosSectionTitle:
      patch.publicVideosSectionTitle !== undefined
        ? String(patch.publicVideosSectionTitle).trim().slice(0, 120)
        : current.publicVideosSectionTitle || '',
    publicVideosSectionSubtitle:
      patch.publicVideosSectionSubtitle !== undefined
        ? String(patch.publicVideosSectionSubtitle).trim().slice(0, 300)
        : current.publicVideosSectionSubtitle || '',
    publicChannelsShowcaseTitle:
      patch.publicChannelsShowcaseTitle !== undefined
        ? String(patch.publicChannelsShowcaseTitle).trim().slice(0, 120)
        : current.publicChannelsShowcaseTitle || '',
    publicChannelsShowcaseSubtitle:
      patch.publicChannelsShowcaseSubtitle !== undefined
        ? String(patch.publicChannelsShowcaseSubtitle).trim().slice(0, 300)
        : current.publicChannelsShowcaseSubtitle || '',
    allowAnonymousDownload:
      patch.allowAnonymousDownload !== undefined ? Boolean(patch.allowAnonymousDownload) : current.allowAnonymousDownload,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.username,
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `INSERT INTO video_gallery_settings (id, config_data, updated_at, updated_by)
       VALUES ('primary', $1::jsonb, CURRENT_TIMESTAMP, $2)
       ON CONFLICT (id) DO UPDATE SET config_data = EXCLUDED.config_data, updated_at = CURRENT_TIMESTAMP, updated_by = EXCLUDED.updated_by`,
      [JSON.stringify(updated), actor.username]
    );
  } else {
    await writeJsonStore((store) => ({ ...store, settings: updated }));
  }

  await addAuditLog({
    user: actor.username,
    userRole: actor.role,
    category: 'settings',
    action: 'VIDEO_GALLERY_SETTINGS_UPDATED',
    target: 'Video Gallery',
    status: 'success',
    ipAddress: actor.clientIp,
    details: `به‌روزرسانی تنظیمات گالری ویدیو (مسیر ذخیره‌سازی: ${updated.storagePath})`,
  }).catch(() => {});

  return updated;
}

export async function listAllCategories(): Promise<VideoCategory[]> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT * FROM video_gallery_categories ORDER BY sort_order ASC, name ASC`);
    return res.rows.map(mapCategoryRow);
  }
  return [...readJsonStore().categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'fa'));
}

export function getCategoryDescendantIds(rootId: string, categories: VideoCategory[]): string[] {
  const result = new Set<string>([rootId]);
  const childrenByParent = new Map<string, string[]>();
  for (const c of categories) {
    if (c.parentId) {
      const list = childrenByParent.get(c.parentId) || [];
      list.push(c.id);
      childrenByParent.set(c.parentId, list);
    }
  }
  const queue = [rootId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const children = childrenByParent.get(cur) || [];
    for (const childId of children) {
      if (!result.has(childId)) {
        result.add(childId);
        queue.push(childId);
      }
    }
  }
  return Array.from(result);
}

export function getCategoryAncestorChain(categoryId: string, categories: VideoCategory[]): VideoCategory[] {
  const map = new Map(categories.map((c) => [c.id, c]));
  const chain: VideoCategory[] = [];
  const visited = new Set<string>();
  let cur = map.get(categoryId);
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    chain.push(cur);
    cur = cur.parentId ? map.get(cur.parentId) : undefined;
  }
  return chain;
}

export function sanitizeFolderSegment(raw: string | null | undefined, fallback = 'folder'): string {
  const input = String(raw || '').trim();
  const baseName = input.includes('/') || input.includes('\\')
    ? path.posix.basename(input.replace(/\\/g, '/'))
    : input;
  const cleaned = baseName
    .replace(/\0/g, '')
    .replace(/\.\.+/g, '-')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 80);
  if (cleaned && cleaned !== '.' && cleaned !== '..') {
    return cleaned;
  }
  const fb = normalizeSlug(fallback).slice(0, 80);
  return fb || 'folder';
}

function validateFolderNameInput(rawInput: string | null | undefined): string {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';
  if (
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes('\0') ||
    /[<>:"|?*\x00-\x1f]/.test(trimmed)
  ) {
    throw new Error(
      'نام پوشه نباید شامل کاراکترهای مسیر (/، \\، ..) باشد. فقط نام پوشه را وارد کنید؛ مسیر کامل به‌صورت خودکار داخل پوشه والد / پیش‌فرض ساخته می‌شود.'
    );
  }
  const cleaned = sanitizeFolderSegment(trimmed, '');
  if (!cleaned || cleaned === 'folder' && !/^folder$/i.test(trimmed)) {
    throw new Error('نام پوشه واردشده نامعتبر است.');
  }
  return cleaned;
}

export function resolveCategoryStorageRoot(
  categoryId: string | null | undefined,
  categories: VideoCategory[],
  defaultStoragePath: string
): string {
  const baseRoot = path.resolve(defaultStoragePath || DEFAULT_STORAGE_DIR);
  if (!categoryId) return baseRoot;
  const chain = getCategoryAncestorChain(categoryId, categories).reverse();
  if (chain.length === 0) return baseRoot;
  const segments = chain.map((c) => sanitizeFolderSegment(c.storagePath || c.slug || c.name, c.slug || c.id));
  const resolved = path.resolve(baseRoot, ...segments);
  if (!isConfinedPath(baseRoot, resolved)) {
    return baseRoot;
  }
  return resolved;
}

export async function ensureCategoryDirectory(
  categoryId: string,
  categories: VideoCategory[],
  defaultStoragePath: string
): Promise<string> {
  const baseRoot = path.resolve(defaultStoragePath || DEFAULT_STORAGE_DIR);
  const checkBase = isStoragePathAllowed(baseRoot);
  if (!checkBase.ok) {
    throw new Error(checkBase.error || 'مسیر پیش‌فرض ذخیره‌سازی سرور نامعتبر است.');
  }
  const resolved = resolveCategoryStorageRoot(categoryId, categories, checkBase.resolved);
  if (!isConfinedPath(checkBase.resolved, resolved)) {
    throw new Error('مسیر فولدر دسته‌بندی خارج از مسیر پیش‌فرض مجاز سرور است.');
  }
  await ensureDirectoryExists(resolved);
  await ensureDirectoryExists(path.join(resolved, 'thumbnails'));
  const probe = path.join(resolved, `.gallery-probe-${crypto.randomBytes(4).toString('hex')}`);
  await fs.promises.writeFile(probe, 'ok', 'utf8');
  await fs.promises.unlink(probe);
  return resolved;
}

export async function createCategory(
  input: Partial<VideoCategory>,
  actor: VideoGalleryActor
): Promise<VideoCategory> {
  const name = String(input.name || '').trim().slice(0, 160);
  if (!name) throw new Error('نام دسته‌بندی الزامی است.');

  const all = await listAllCategories();
  const parentId = input.parentId ? String(input.parentId).trim() : null;
  const parentCat = parentId ? all.find((c) => c.id === parentId) : null;
  if (parentId && !parentCat) {
    throw new Error('دسته‌بندی والد انتخاب‌شده یافت نشد.');
  }

  let slug = normalizeSlug(input.slug || name);
  if (all.some((c) => c.slug === slug)) {
    slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
  }

  const rawFolderName = input.storagePath !== undefined ? String(input.storagePath || '').trim() : '';
  const folderName = validateFolderNameInput(rawFolderName);

  const now = new Date().toISOString();
  const category: VideoCategory = {
    id: `cat-${crypto.randomBytes(6).toString('hex')}`,
    slug,
    name,
    description: String(input.description || '').trim().slice(0, 500),
    ownerDepartment: String(input.ownerDepartment || parentCat?.ownerDepartment || '').trim().slice(0, 128),
    parentId,
    storagePath: folderName,
    color: ['cobalt', 'emerald', 'amber', 'rose', 'slate', 'cyan'].includes(String(input.color))
      ? String(input.color)
      : parentCat?.color || 'cobalt',
    icon: String(input.icon || 'folder').trim().slice(0, 48),
    coverImageUrl: sanitizeCoverImageUrl(input.coverImageUrl),
    visibility: input.visibility === 'internal' ? 'internal' : 'public',
    allowedGroupIds: Array.isArray(input.allowedGroupIds) ? Array.from(new Set(input.allowedGroupIds.map(String))) : [],
    allowedUserIds: Array.isArray(input.allowedUserIds) ? Array.from(new Set(input.allowedUserIds.map(String))) : [],
    sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : all.length + 1,
    createdBy: actor.username,
    createdAt: now,
    updatedAt: now,
  };

  // Prepare & verify nested folder inside parent / default storage root before committing
  const settings = await getGallerySettings();
  const createdDir = await ensureCategoryDirectory(category.id, [...all, category], settings.storagePath);

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `INSERT INTO video_gallery_categories
        (id, slug, name, description, owner_department, parent_id, storage_path, color, icon, cover_image_url, visibility, allowed_group_ids, allowed_user_ids, sort_order, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14,$15)`,
      [
        category.id, category.slug, category.name, category.description, category.ownerDepartment,
        category.parentId, category.storagePath,
        category.color, category.icon, category.coverImageUrl, category.visibility,
        JSON.stringify(category.allowedGroupIds), JSON.stringify(category.allowedUserIds),
        category.sortOrder, category.createdBy,
      ]
    );
  } else {
    await writeJsonStore((store) => ({
      ...store,
      categories: [...store.categories, category],
    }));
  }

  await addAuditLog({
    user: actor.username,
    userRole: actor.role,
    category: 'gallery',
    action: parentId ? 'VIDEO_SUBCATEGORY_CREATED' : 'VIDEO_CATEGORY_CREATED',
    target: category.name,
    status: 'success',
    ipAddress: actor.clientIp,
    details: `ایجاد ${parentId ? `زیر دسته‌بندی زیر «${parentCat?.name}»` : 'دسته‌بندی ویدیویی'}: ${category.name} (پوشه سرور: ${createdDir})`,
  }).catch(() => {});

  return category;
}

function sanitizeCoverImageUrl(raw: any): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('/src/assets/') || s.startsWith('/api/gallery/')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {}
  return '';
}

export async function updateCategory(
  categoryId: string,
  patch: Partial<VideoCategory>,
  actor: VideoGalleryActor
): Promise<VideoCategory> {
  const all = await listAllCategories();
  const existing = all.find((c) => c.id === categoryId);
  if (!existing) throw new Error('دسته‌بندی مورد نظر یافت نشد.');

  const name = patch.name !== undefined ? String(patch.name).trim().slice(0, 160) : existing.name;
  if (!name) throw new Error('نام دسته‌بندی نمی‌تواند خالی باشد.');

  let parentId = existing.parentId;
  if (patch.parentId !== undefined) {
    const nextParentId = patch.parentId ? String(patch.parentId).trim() : null;
    if (nextParentId) {
      if (nextParentId === categoryId) {
        throw new Error('یک دسته‌بندی نمی‌تواند والد خودش باشد.');
      }
      if (!all.some((c) => c.id === nextParentId)) {
        throw new Error('دسته‌بندی والد انتخاب‌شده یافت نشد.');
      }
      const descendants = getCategoryDescendantIds(categoryId, all);
      if (descendants.includes(nextParentId)) {
        throw new Error('نمی‌توان یک زیر دسته‌بندی را به عنوان والد قرار داد (ایجاد حلقه مجاز نیست).');
      }
    }
    parentId = nextParentId;
  }

  let slug = existing.slug;
  if (patch.slug !== undefined && String(patch.slug).trim()) {
    const candidate = normalizeSlug(patch.slug);
    if (!all.some((c) => c.id !== categoryId && c.slug === candidate)) {
      slug = candidate;
    }
  }

  let storagePath = existing.storagePath || '';
  if (patch.storagePath !== undefined) {
    storagePath = validateFolderNameInput(patch.storagePath);
  }

  const updated: VideoCategory = {
    ...existing,
    slug,
    name,
    description: patch.description !== undefined ? String(patch.description).trim().slice(0, 500) : existing.description,
    ownerDepartment:
      patch.ownerDepartment !== undefined ? String(patch.ownerDepartment).trim().slice(0, 128) : existing.ownerDepartment,
    parentId,
    storagePath,
    color:
      patch.color !== undefined && ['cobalt', 'emerald', 'amber', 'rose', 'slate', 'cyan'].includes(String(patch.color))
        ? String(patch.color)
        : existing.color,
    icon: patch.icon !== undefined ? String(patch.icon).trim().slice(0, 48) : existing.icon,
    coverImageUrl:
      patch.coverImageUrl !== undefined ? sanitizeCoverImageUrl(patch.coverImageUrl) : existing.coverImageUrl,
    visibility:
      patch.visibility !== undefined ? (patch.visibility === 'internal' ? 'internal' : 'public') : existing.visibility,
    allowedGroupIds:
      patch.allowedGroupIds !== undefined
        ? Array.from(new Set((Array.isArray(patch.allowedGroupIds) ? patch.allowedGroupIds : []).map(String)))
        : existing.allowedGroupIds,
    allowedUserIds:
      patch.allowedUserIds !== undefined
        ? Array.from(new Set((Array.isArray(patch.allowedUserIds) ? patch.allowedUserIds : []).map(String)))
        : existing.allowedUserIds,
    sortOrder: patch.sortOrder !== undefined && Number.isFinite(Number(patch.sortOrder))
      ? Number(patch.sortOrder)
      : existing.sortOrder,
    featuredVideoId:
      patch.featuredVideoId !== undefined
        ? patch.featuredVideoId
          ? String(patch.featuredVideoId).trim()
          : null
        : existing.featuredVideoId || null,
    updatedAt: new Date().toISOString(),
  };

  // Ensure nested directory exists inside updated parent / default storage root
  const settings = await getGallerySettings();
  const nextAll = all.map((c) => (c.id === categoryId ? updated : c));
  const resolvedDir = await ensureCategoryDirectory(updated.id, nextAll, settings.storagePath);

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE video_gallery_categories
       SET slug=$2, name=$3, description=$4, owner_department=$5, parent_id=$6, storage_path=$7,
           color=$8, icon=$9, cover_image_url=$10,
           visibility=$11, allowed_group_ids=$12::jsonb, allowed_user_ids=$13::jsonb, sort_order=$14,
           featured_video_id=$15, updated_at=CURRENT_TIMESTAMP
       WHERE id=$1`,
      [
        updated.id, updated.slug, updated.name, updated.description, updated.ownerDepartment,
        updated.parentId, updated.storagePath,
        updated.color, updated.icon, updated.coverImageUrl, updated.visibility,
        JSON.stringify(updated.allowedGroupIds), JSON.stringify(updated.allowedUserIds),
        updated.sortOrder, updated.featuredVideoId || null,
      ]
    );
  } else {
    await writeJsonStore((store) => ({
      ...store,
      categories: store.categories.map((c) => (c.id === categoryId ? updated : c)),
    }));
  }

  await addAuditLog({
    user: actor.username,
    userRole: actor.role,
    category: 'gallery',
    action: 'VIDEO_CATEGORY_UPDATED',
    target: updated.name,
    status: 'success',
    ipAddress: actor.clientIp,
    details: `ویرایش دسته‌بندی ویدیویی: ${updated.name} (پوشه سرور: ${resolvedDir})`,
  }).catch(() => {});

  return updated;
}

export async function deleteCategory(
  categoryId: string,
  moveVideosToCategoryId: string | null,
  actor: VideoGalleryActor
): Promise<{ movedVideos: number }> {
  const all = await listAllCategories();
  const target = all.find((c) => c.id === categoryId);
  if (!target) throw new Error('دسته‌بندی مورد نظر یافت نشد.');

  const allVideos = await listAllVideos();
  const linked = allVideos.filter((v) => v.categoryId === categoryId);
  let targetMoveId: string | null = null;
  if (moveVideosToCategoryId) {
    if (moveVideosToCategoryId === categoryId || !all.some((c) => c.id === moveVideosToCategoryId)) {
      throw new Error('دسته‌بندی مقصد برای انتقال ویدیوها نامعتبر است.');
    }
    targetMoveId = moveVideosToCategoryId;
  }

  const nextParentForChildren = target.parentId || null;

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE video_gallery_categories SET parent_id = $1, updated_at = CURRENT_TIMESTAMP WHERE parent_id = $2`,
      [nextParentForChildren, categoryId]
    );
    if (linked.length > 0) {
      await pool.query(`UPDATE video_gallery_items SET category_id = $1, updated_at = CURRENT_TIMESTAMP WHERE category_id = $2`, [
        targetMoveId,
        categoryId,
      ]);
    }
    await pool.query(`DELETE FROM video_gallery_categories WHERE id = $1`, [categoryId]);
  } else {
    await writeJsonStore((store) => ({
      ...store,
      categories: store.categories
        .filter((c) => c.id !== categoryId)
        .map((c) => (c.parentId === categoryId ? { ...c, parentId: nextParentForChildren, updatedAt: new Date().toISOString() } : c)),
      videos: store.videos.map((v) =>
        v.categoryId === categoryId ? { ...v, categoryId: targetMoveId, updatedAt: new Date().toISOString() } : v
      ),
    }));
  }

  await addAuditLog({
    user: actor.username,
    userRole: actor.role,
    category: 'gallery',
    action: 'VIDEO_CATEGORY_DELETED',
    target: target.name,
    status: 'success',
    ipAddress: actor.clientIp,
    details: `حذف دسته‌بندی ویدیویی: ${target.name} (انتقال ${linked.length} ویدیو)`,
  }).catch(() => {});

  return { movedVideos: linked.length };
}

export async function listAllVideos(): Promise<VideoItem[]> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT * FROM video_gallery_items ORDER BY featured DESC, created_at DESC`);
    return res.rows.map(mapVideoRow);
  }
  return [...readJsonStore().videos].sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export async function getVideoById(videoId: string): Promise<VideoItem | null> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT * FROM video_gallery_items WHERE id = $1`, [videoId]);
    return res.rows[0] ? mapVideoRow(res.rows[0]) : null;
  }
  return readJsonStore().videos.find((v) => v.id === videoId) || null;
}

export async function createVideoRecord(video: VideoItem): Promise<VideoItem> {
  const normalized: VideoItem = {
    ...video,
    sharesCount: Number(video.sharesCount || 0),
    downloadsCount: Number(video.downloadsCount || 0),
    watchSecondsTotal: Number(video.watchSecondsTotal || 0),
    allowDownload: video.allowDownload !== false,
    allowShare: video.allowShare !== false,
    allowLike: video.allowLike !== false,
  };
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `INSERT INTO video_gallery_items
        (id, title, description, category_id, tags, department, speaker, visibility, status, featured,
         allow_download, allow_share, allow_like,
         original_filename, stored_filename, storage_root, thumbnail_filename, mime_type, extension,
         size_bytes, duration_seconds, width, height, views_count, likes_count,
         shares_count, downloads_count, watch_seconds_total,
         uploaded_by_id, uploaded_by_name, uploaded_by_username)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31)`,
      [
        normalized.id, normalized.title, normalized.description, normalized.categoryId, JSON.stringify(normalized.tags),
        normalized.department, normalized.speaker, normalized.visibility, normalized.status, normalized.featured,
        normalized.allowDownload, normalized.allowShare, normalized.allowLike,
        normalized.originalFilename, normalized.storedFilename, normalized.storageRoot, normalized.thumbnailFilename,
        normalized.mimeType, normalized.extension, normalized.sizeBytes, normalized.durationSeconds, normalized.width, normalized.height,
        normalized.viewsCount, normalized.likesCount,
        normalized.sharesCount, normalized.downloadsCount, normalized.watchSecondsTotal,
        normalized.uploadedById, normalized.uploadedByName, normalized.uploadedByUsername,
      ]
    );
  } else {
    await writeJsonStore((store) => ({
      ...store,
      videos: [normalized, ...store.videos],
    }));
  }
  return normalized;
}

export async function updateVideoRecord(videoId: string, patch: Partial<VideoItem>): Promise<VideoItem | null> {
  const existing = await getVideoById(videoId);
  if (!existing) return null;

  const updated: VideoItem = {
    ...existing,
    ...patch,
    id: existing.id,
    tags: patch.tags !== undefined ? normalizeTags(patch.tags) : existing.tags,
    allowDownload: patch.allowDownload !== undefined ? Boolean(patch.allowDownload) : existing.allowDownload !== false,
    allowShare: patch.allowShare !== undefined ? Boolean(patch.allowShare) : existing.allowShare !== false,
    allowLike: patch.allowLike !== undefined ? Boolean(patch.allowLike) : existing.allowLike !== false,
    updatedAt: new Date().toISOString(),
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE video_gallery_items
       SET title=$2, description=$3, category_id=$4, tags=$5::jsonb, department=$6, speaker=$7,
           visibility=$8, status=$9, featured=$10, thumbnail_filename=$11, mime_type=$12,
           size_bytes=$13, duration_seconds=$14, width=$15, height=$16, views_count=$17, likes_count=$18,
           shares_count=$19, downloads_count=$20, watch_seconds_total=$21,
           allow_download=$22, allow_share=$23, allow_like=$24,
           updated_at=CURRENT_TIMESTAMP
       WHERE id=$1`,
      [
        updated.id, updated.title, updated.description, updated.categoryId, JSON.stringify(updated.tags),
        updated.department, updated.speaker, updated.visibility, updated.status, updated.featured,
        updated.thumbnailFilename, updated.mimeType, updated.sizeBytes, updated.durationSeconds,
        updated.width, updated.height, updated.viewsCount, updated.likesCount,
        Number(updated.sharesCount || 0), Number(updated.downloadsCount || 0), Number(updated.watchSecondsTotal || 0),
        updated.allowDownload, updated.allowShare, updated.allowLike,
      ]
    );
  } else {
    await writeJsonStore((store) => ({
      ...store,
      videos: store.videos.map((v) => (v.id === videoId ? updated : v)),
    }));
  }
  return updated;
}

export async function deleteVideoRecordAndFiles(videoId: string, actor: VideoGalleryActor): Promise<boolean> {
  const existing = await getVideoById(videoId);
  if (!existing) return false;

  const videoPath = getSafeMediaFilePath(existing.storageRoot, existing.storedFilename);
  if (videoPath && fs.existsSync(videoPath)) {
    try {
      await fs.promises.unlink(videoPath);
    } catch {}
  }
  if (existing.thumbnailFilename) {
    const thumbPath = getSafeMediaFilePath(existing.storageRoot, existing.thumbnailFilename, 'thumbnails');
    if (thumbPath && fs.existsSync(thumbPath)) {
      try {
        await fs.promises.unlink(thumbPath);
      } catch {}
    }
  }

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE video_gallery_categories SET featured_video_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE featured_video_id = $1`,
      [videoId]
    );
    await pool.query(`DELETE FROM video_gallery_items WHERE id = $1`, [videoId]);
  } else {
    await writeJsonStore((store) => ({
      ...store,
      categories: store.categories.map((c) =>
        c.featuredVideoId === videoId ? { ...c, featuredVideoId: null, updatedAt: new Date().toISOString() } : c
      ),
      videos: store.videos.filter((v) => v.id !== videoId),
    }));
  }

  await addAuditLog({
    user: actor.username,
    userRole: actor.role,
    category: 'gallery',
    action: 'VIDEO_DELETED',
    target: existing.title,
    status: 'success',
    ipAddress: actor.clientIp,
    details: `حذف ویدیو: ${existing.title} (${existing.originalFilename})`,
  }).catch(() => {});

  return true;
}

export async function setCategoryFeaturedVideo(
  categoryId: string,
  videoId: string | null
): Promise<void> {
  const cleanVideoId = videoId ? String(videoId).trim() : null;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE video_gallery_categories SET featured_video_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [categoryId, cleanVideoId]
    );
  } else {
    await writeJsonStore((store) => ({
      ...store,
      categories: store.categories.map((c) =>
        c.id === categoryId
          ? { ...c, featuredVideoId: cleanVideoId, updatedAt: new Date().toISOString() }
          : c
      ),
    }));
  }
}

export async function clearFeaturedVideoFromCategories(videoId: string): Promise<void> {
  if (!videoId) return;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `UPDATE video_gallery_categories SET featured_video_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE featured_video_id = $1`,
      [videoId]
    );
  } else {
    await writeJsonStore((store) => ({
      ...store,
      categories: store.categories.map((c) =>
        c.featuredVideoId === videoId
          ? { ...c, featuredVideoId: null, updatedAt: new Date().toISOString() }
          : c
      ),
    }));
  }
}

export async function recordVideoAnalyticsEvent(input: {
  videoId: string;
  categoryId: string | null;
  eventType: VideoAnalyticsEventType;
  watchSeconds?: number;
  shareChannel?: string;
  actorIp?: string;
  actorUserId?: string | null;
  createdAt?: string;
}): Promise<void> {
  const event: VideoAnalyticsEvent = {
    id: `evt-${crypto.randomBytes(6).toString('hex')}`,
    videoId: input.videoId,
    categoryId: input.categoryId || null,
    eventType: input.eventType,
    watchSeconds: Math.max(0, Math.min(3600, Number(input.watchSeconds || 0) || 0)),
    shareChannel: String(input.shareChannel || '').slice(0, 32),
    actorIp: String(input.actorIp || '').slice(0, 64),
    actorUserId: input.actorUserId ? String(input.actorUserId).slice(0, 128) : null,
    createdAt: input.createdAt || new Date().toISOString(),
  };

  try {
    if (await ensurePgTables()) {
      const pool = getPgPool()!;
      await pool.query(
        `INSERT INTO video_analytics_events
           (id, video_id, category_id, event_type, watch_seconds, share_channel, actor_ip, actor_user_id, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          event.id,
          event.videoId,
          event.categoryId,
          event.eventType,
          event.watchSeconds,
          event.shareChannel || '',
          event.actorIp,
          event.actorUserId,
          event.createdAt,
        ]
      );
      return;
    }
    await writeJsonStore((store) => {
      const prev = Array.isArray(store.analyticsEvents) ? store.analyticsEvents : [];
      const next = [event, ...prev];
      if (next.length > 50_000) next.length = 50_000;
      return { ...store, analyticsEvents: next };
    });
  } catch {
    // Non-fatal: analytics logging must never block playback/actions
  }
}

export async function listAnalyticsEventsInRange(
  fromIso: string,
  toIso: string,
  videoIds?: string[]
): Promise<VideoAnalyticsEvent[]> {
  if (videoIds && videoIds.length === 0) return [];
  const fromMs = new Date(fromIso).getTime();
  const toMs = new Date(toIso).getTime();

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const params: any[] = [fromIso, toIso];
    let where = `created_at >= $1 AND created_at <= $2`;
    if (videoIds && videoIds.length > 0) {
      params.push(videoIds);
      where += ` AND video_id = ANY($3::text[])`;
    }
    const res = await pool.query(
      `SELECT id, video_id, category_id, event_type, watch_seconds, share_channel, actor_ip, actor_user_id, created_at
       FROM video_analytics_events
       WHERE ${where}
       ORDER BY created_at ASC`,
      params
    );
    return res.rows.map((r: any) => ({
      id: String(r.id),
      videoId: String(r.video_id),
      categoryId: r.category_id ? String(r.category_id) : null,
      eventType: String(r.event_type) as VideoAnalyticsEventType,
      watchSeconds: Number(r.watch_seconds || 0),
      shareChannel: String(r.share_channel || ''),
      actorIp: String(r.actor_ip || ''),
      actorUserId: r.actor_user_id ? String(r.actor_user_id) : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  }

  const idSet = videoIds ? new Set(videoIds) : null;
  const all = readJsonStore().analyticsEvents || [];
  return all.filter((e) => {
    if (idSet && !idSet.has(e.videoId)) return false;
    const t = new Date(e.createdAt).getTime();
    return Number.isFinite(t) && t >= fromMs && t <= toMs;
  });
}

export async function incrementVideoView(
  videoId: string,
  clientIp: string,
  actorUserId?: string | null
): Promise<number | null> {
  const key = `view:${clientIp}:${videoId}`;
  const video = await getVideoById(videoId);
  if (!video) return null;
  if (!checkActionCooldown(key, 60_000)) return video.viewsCount;

  const next = video.viewsCount + 1;
  let resultCount = next;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `UPDATE video_gallery_items SET views_count = views_count + 1 WHERE id = $1 RETURNING views_count`,
      [videoId]
    );
    resultCount = Number(res.rows[0]?.views_count ?? next);
  } else {
    await updateVideoRecord(videoId, { viewsCount: next });
  }
  await recordVideoAnalyticsEvent({
    videoId,
    categoryId: video.categoryId,
    eventType: 'view',
    actorIp: clientIp,
    actorUserId,
  });
  return resultCount;
}

export async function incrementVideoLike(
  videoId: string,
  clientIp: string,
  delta: 1 | -1 = 1,
  actorUserId?: string | null
): Promise<number | null> {
  const key = `like:${clientIp}:${videoId}:${delta}`;
  const video = await getVideoById(videoId);
  if (!video) return null;
  if (!checkActionCooldown(key, 2_000)) return video.likesCount;

  const next = Math.max(0, video.likesCount + delta);
  let resultCount = next;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `UPDATE video_gallery_items SET likes_count = GREATEST(0, likes_count + $2) WHERE id = $1 RETURNING likes_count`,
      [videoId, delta]
    );
    resultCount = Number(res.rows[0]?.likes_count ?? next);
  } else {
    await updateVideoRecord(videoId, { likesCount: next });
  }
  await recordVideoAnalyticsEvent({
    videoId,
    categoryId: video.categoryId,
    eventType: delta === 1 ? 'like' : 'unlike',
    actorIp: clientIp,
    actorUserId,
  });
  return resultCount;
}

export async function incrementVideoShare(
  videoId: string,
  clientIp: string,
  channel = 'copy',
  actorUserId?: string | null
): Promise<number | null> {
  const key = `share:${clientIp}:${videoId}:${channel}`;
  const video = await getVideoById(videoId);
  if (!video) return null;
  if (!checkActionCooldown(key, 3_000)) return Number(video.sharesCount || 0);

  const next = Number(video.sharesCount || 0) + 1;
  let resultCount = next;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `UPDATE video_gallery_items SET shares_count = COALESCE(shares_count, 0) + 1 WHERE id = $1 RETURNING shares_count`,
      [videoId]
    );
    resultCount = Number(res.rows[0]?.shares_count ?? next);
  } else {
    await updateVideoRecord(videoId, { sharesCount: next });
  }
  await recordVideoAnalyticsEvent({
    videoId,
    categoryId: video.categoryId,
    eventType: 'share',
    shareChannel: channel,
    actorIp: clientIp,
    actorUserId,
  });
  return resultCount;
}

export async function incrementVideoDownload(
  videoId: string,
  clientIp: string,
  actorUserId?: string | null
): Promise<number | null> {
  const key = `dl:${clientIp}:${videoId}`;
  const video = await getVideoById(videoId);
  if (!video) return null;
  if (!checkActionCooldown(key, 10_000)) return Number(video.downloadsCount || 0);

  const next = Number(video.downloadsCount || 0) + 1;
  let resultCount = next;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `UPDATE video_gallery_items SET downloads_count = COALESCE(downloads_count, 0) + 1 WHERE id = $1 RETURNING downloads_count`,
      [videoId]
    );
    resultCount = Number(res.rows[0]?.downloads_count ?? next);
  } else {
    await updateVideoRecord(videoId, { downloadsCount: next });
  }
  await recordVideoAnalyticsEvent({
    videoId,
    categoryId: video.categoryId,
    eventType: 'download',
    actorIp: clientIp,
    actorUserId,
  });
  return resultCount;
}

export async function recordVideoWatchTime(
  videoId: string,
  secondsDelta: number,
  clientIp: string,
  actorUserId?: string | null
): Promise<number | null> {
  const clamped = Math.round(Math.max(0, Math.min(120, Number(secondsDelta) || 0)));
  if (clamped < 1) return null;
  const key = `watch:${clientIp}:${videoId}`;
  const video = await getVideoById(videoId);
  if (!video) return null;
  if (!checkActionCooldown(key, 3_000)) return Number(video.watchSecondsTotal || 0);

  const next = Number(video.watchSecondsTotal || 0) + clamped;
  let resultTotal = next;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `UPDATE video_gallery_items SET watch_seconds_total = COALESCE(watch_seconds_total, 0) + $2 WHERE id = $1 RETURNING watch_seconds_total`,
      [videoId, clamped]
    );
    resultTotal = Number(res.rows[0]?.watch_seconds_total ?? next);
  } else {
    await updateVideoRecord(videoId, { watchSecondsTotal: next });
  }
  await recordVideoAnalyticsEvent({
    videoId,
    categoryId: video.categoryId,
    eventType: 'watch',
    watchSeconds: clamped,
    actorIp: clientIp,
    actorUserId,
  });
  return resultTotal;
}

export function normalizeTags(raw: any): string[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.map(String);
  } else if (typeof raw === 'string') {
    list = raw.split(/[,،\n]+/).map(String);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const cleaned = item.trim().replace(/^#+/, '').slice(0, 48);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
    if (out.length >= 20) break;
  }
  return out;
}

function actorMatchesCategoryAssignment(actor: VideoGalleryActor, category: VideoCategory): boolean {
  const hasAnyAssignment =
    (category.allowedGroupIds && category.allowedGroupIds.length > 0) ||
    (category.allowedUserIds && category.allowedUserIds.length > 0);
  if (!hasAnyAssignment) return true;

  const actorIds = new Set(
    [actor.userId, actor.username].map((v) => String(v || '').trim().toLowerCase()).filter(Boolean)
  );
  if (category.allowedUserIds.some((uid) => actorIds.has(String(uid).trim().toLowerCase()))) {
    return true;
  }
  const actorGroups = new Set((actor.groupIds || []).map((g) => String(g).trim().toLowerCase()));
  if (category.allowedGroupIds.some((gid) => actorGroups.has(String(gid).trim().toLowerCase()))) {
    return true;
  }
  return false;
}

export function resolveGalleryPermissions(
  actor: VideoGalleryActor,
  categories: VideoCategory[]
): VideoGalleryResolvedPermissions {
  if (actor.isSuperAdmin) {
    const allIds = categories.map((c) => c.id);
    return {
      isSuperAdmin: true,
      canViewGallery: true,
      canUploadVideos: true,
      canEditVideos: true,
      canDeleteVideos: true,
      canCreateCategories: true,
      canManageCategories: true,
      canManageSettings: true,
      canFeatureHome: true,
      canViewReports: true,
      videoCategoryScope: 'all',
      allowedCategoryIds: allIds,
      ownedCategoryIds: allIds,
      canUploadToCategoryIds: allIds,
      canEditCategoryIds: allIds,
      canDeleteCategoryIds: allIds,
    };
  }

  const p = actor.policy || {};
  const canViewGallery = p.canViewVideoGallery !== undefined ? Boolean(p.canViewVideoGallery) : true;
  const canUploadVideos = Boolean(p.canUploadVideos);
  const canEditVideos = Boolean(p.canEditVideos);
  const canDeleteVideos = Boolean(p.canDeleteVideos);
  const canCreateCategories = Boolean(p.canCreateGalleryCategories);
  const canManageCategories = Boolean(p.canManageGalleryCategories);
  const canManageSettings = Boolean(p.canManageGallerySettings);
  const canFeatureHome = Boolean(p.canFeatureGalleryHome);
  const canViewReports = Boolean(p.canViewVideoReports);

  const policyScope: 'all' | 'specific' =
    p.videoCategoryScope === 'specific' && Array.isArray(p.allowedVideoCategoryIds)
      ? 'specific'
      : 'all';
  // Expand policy scope to descendants so granting a parent category automatically covers its subcategories
  const policyCatSet = new Set<string>();
  if (policyScope === 'specific') {
    for (const pid of p.allowedVideoCategoryIds.map(String)) {
      for (const did of getCategoryDescendantIds(pid, categories)) {
        policyCatSet.add(did);
      }
    }
  }

  // Check if a user matches explicit category assignment (or nearest restricted ancestor)
  const matchesEffectiveRestriction = (cat: VideoCategory): boolean => {
    const chain = getCategoryAncestorChain(cat.id, categories);
    for (const node of chain) {
      const hasRestriction = node.allowedGroupIds.length > 0 || node.allowedUserIds.length > 0;
      if (hasRestriction) {
        return actorMatchesCategoryAssignment(actor, node);
      }
    }
    return true;
  };

  // Determine which categories the user is authorized to manage/upload into
  const manageableIds = categories
    .filter((cat) => {
      const inPolicy = policyScope === 'all' || policyCatSet.has(cat.id);
      if (!inPolicy) return false;
      return matchesEffectiveRestriction(cat);
    })
    .map((c) => c.id);

  // Check if a user was explicitly assigned as owner of any category (cascading to unrestricted children)
  const explicitlyAssignedIds = new Set<string>();
  for (const cat of categories) {
    const hasCatRestriction = cat.allowedGroupIds.length > 0 || cat.allowedUserIds.length > 0;
    if (hasCatRestriction && actorMatchesCategoryAssignment(actor, cat)) {
      explicitlyAssignedIds.add(cat.id);
      for (const childId of getCategoryDescendantIds(cat.id, categories)) {
        const child = categories.find((c) => c.id === childId);
        if (child && matchesEffectiveRestriction(child)) {
          explicitlyAssignedIds.add(child.id);
        }
      }
    }
  }

  // Categories created by this user grant full owner rights (upload/edit/delete videos & edit/delete category)
  // on the created category and all of its descendant sub-categories.
  const normalizedUsername = (actor.username || '').trim().toLowerCase();
  const ownedCategorySet = new Set<string>();
  if (normalizedUsername && normalizedUsername !== 'system') {
    for (const cat of categories) {
      const creator = (cat.createdBy || '').trim().toLowerCase();
      if (creator && creator === normalizedUsername) {
        ownedCategorySet.add(cat.id);
        for (const descId of getCategoryDescendantIds(cat.id, categories)) {
          const child = categories.find((c) => c.id === descId);
          if (!child) continue;
          const childHasRestriction = child.allowedGroupIds.length > 0 || child.allowedUserIds.length > 0;
          if (!childHasRestriction || actorMatchesCategoryAssignment(actor, child)) {
            ownedCategorySet.add(child.id);
          }
        }
      }
    }
  }

  const ownedCategoryIds = Array.from(ownedCategorySet);
  const mergedWriteIds = Array.from(
    new Set([...manageableIds, ...Array.from(explicitlyAssignedIds), ...ownedCategoryIds])
  );
  const effectiveAllowedIds = mergedWriteIds;

  const canUploadToCategoryIds =
    canUploadVideos || explicitlyAssignedIds.size > 0
      ? mergedWriteIds
      : ownedCategoryIds;
  const canEditCategoryIds =
    canEditVideos || explicitlyAssignedIds.size > 0
      ? mergedWriteIds
      : ownedCategoryIds;
  const canDeleteCategoryIds = canDeleteVideos
    ? mergedWriteIds
    : ownedCategoryIds;

  return {
    isSuperAdmin: false,
    canViewGallery,
    canUploadVideos: canUploadVideos || explicitlyAssignedIds.size > 0 || ownedCategoryIds.length > 0,
    canEditVideos: canEditVideos || explicitlyAssignedIds.size > 0 || ownedCategoryIds.length > 0,
    canDeleteVideos,
    canCreateCategories,
    canManageCategories,
    canManageSettings,
    canFeatureHome,
    canViewReports,
    videoCategoryScope: policyScope,
    allowedCategoryIds: effectiveAllowedIds,
    ownedCategoryIds,
    canUploadToCategoryIds,
    canEditCategoryIds,
    canDeleteCategoryIds,
  };
}

export async function listRbacSubjectsForGallery() {
  const [groups, users, adCfg, policies] = await Promise.all([
    getUserGroups().catch(() => []),
    getAllUsers().catch(() => []),
    getActiveDirectoryConfig().catch(() => null),
    getAccessPolicies().catch(() => []),
  ]);

  return {
    localGroups: (Array.isArray(groups) ? groups : []).map((g: any) => ({
      id: String(g.id),
      name: String(g.name || g.id),
      color: String(g.color || 'indigo'),
      memberCount: Array.isArray(g.memberUserIds) ? g.memberUserIds.length : 0,
      type: 'local_group',
    })),
    adGroups: (Array.isArray(adCfg?.syncedGroups) ? adCfg.syncedGroups : []).map((g: any) => ({
      id: String(g.dn || g.id || g.name),
      name: String(g.name || g.cn || g.dn),
      type: 'ad_group',
    })),
    users: (Array.isArray(users) ? users : []).map((u: any) => ({
      id: String(u.id),
      username: String(u.username),
      fullName: String(u.fullName || u.username),
      role: String(u.role || ''),
      groupIds: Array.isArray(u.groupIds) ? u.groupIds : [],
    })),
    policies: (Array.isArray(policies) ? policies : []).map((pol: any) => ({
      id: String(pol.id),
      name: String(pol.name || pol.id),
      subjectType: String(pol.subjectType || ''),
      subjectName: String(pol.subjectName || ''),
      priority: Number(pol.priority || 0),
      canViewVideoGallery: pol.canViewVideoGallery ?? true,
      canUploadVideos: Boolean(pol.canUploadVideos),
      canEditVideos: Boolean(pol.canEditVideos),
      canDeleteVideos: Boolean(pol.canDeleteVideos),
      canCreateGalleryCategories: Boolean(pol.canCreateGalleryCategories),
      canManageGalleryCategories: Boolean(pol.canManageGalleryCategories),
      canManageGallerySettings: Boolean(pol.canManageGallerySettings),
      canFeatureGalleryHome: Boolean(pol.canFeatureGalleryHome),
      canViewVideoReports: Boolean(pol.canViewVideoReports),
      videoCategoryScope: pol.videoCategoryScope || 'all',
      allowedVideoCategoryIds: Array.isArray(pol.allowedVideoCategoryIds) ? pol.allowedVideoCategoryIds : [],
    })),
  };
}

export function sanitizePublicSettings(settings: VideoGallerySettings) {
  return {
    publicGalleryEnabled: settings.publicGalleryEnabled,
    publicGalleryTitle: settings.publicGalleryTitle,
    publicGallerySubtitle: settings.publicGallerySubtitle,
    publicGalleryFooterText: settings.publicGalleryFooterText || '',
    publicVideosNavLabel: settings.publicVideosNavLabel || '',
    publicPodcastsNavLabel: settings.publicPodcastsNavLabel || '',
    publicLiveEnabled: settings.publicLiveEnabled !== false,
    publicLiveNavLabel: settings.publicLiveNavLabel || '',
    publicSidebarChannelsTitle: settings.publicSidebarChannelsTitle || '',
    publicSidebarPodcastChannelsTitle: settings.publicSidebarPodcastChannelsTitle || '',
    publicVideosSectionTitle: settings.publicVideosSectionTitle || '',
    publicVideosSectionSubtitle: settings.publicVideosSectionSubtitle || '',
    publicChannelsShowcaseTitle: settings.publicChannelsShowcaseTitle || '',
    publicChannelsShowcaseSubtitle: settings.publicChannelsShowcaseSubtitle || '',
    allowAnonymousDownload: settings.allowAnonymousDownload,
    allowedExtensions: settings.allowedExtensions,
  };
}

export function serializeVideoDto(
  video: VideoItem,
  categoryMap: Map<string, VideoCategory>,
  options?: { streamToken?: string; includeInternal?: boolean }
) {
  const cat = video.categoryId ? categoryMap.get(video.categoryId) : undefined;
  const qs = options?.streamToken ? `?st=${encodeURIComponent(options.streamToken)}` : '';
  return {
    id: video.id,
    title: video.title,
    description: video.description,
    categoryId: video.categoryId,
    categoryName: cat?.name || 'بدون دسته‌بندی',
    categorySlug: cat?.slug || '',
    categoryColor: cat?.color || 'slate',
    categoryVisibility: cat?.visibility || 'public',
    categoryParentId: cat?.parentId || null,
    tags: video.tags,
    department: video.department || cat?.ownerDepartment || '',
    speaker: video.speaker,
    visibility: video.visibility,
    status: video.status,
    featured: video.featured,
    categoryFeatured: Boolean(cat && cat.featuredVideoId && cat.featuredVideoId === video.id),
    allowDownload: video.allowDownload !== false,
    allowShare: video.allowShare !== false,
    allowLike: video.allowLike !== false,
    originalFilename: video.originalFilename,
    mimeType: video.mimeType,
    extension: video.extension,
    sizeBytes: video.sizeBytes,
    durationSeconds: video.durationSeconds,
    width: video.width,
    height: video.height,
    viewsCount: video.viewsCount,
    likesCount: video.likesCount,
    sharesCount: Number(video.sharesCount || 0),
    downloadsCount: Number(video.downloadsCount || 0),
    watchSecondsTotal: Number(video.watchSecondsTotal || 0),
    uploadedByName: video.uploadedByName,
    uploadedByUsername: options?.includeInternal ? video.uploadedByUsername : undefined,
    createdAt: video.createdAt,
    updatedAt: video.updatedAt,
    hasThumbnail: Boolean(video.thumbnailFilename),
    thumbnailUrl: video.thumbnailFilename ? `/api/gallery/thumbnail/${encodeURIComponent(video.id)}${qs}` : (cat?.coverImageUrl || ''),
    streamUrl: `/api/gallery/stream/${encodeURIComponent(video.id)}${qs}`,
    downloadUrl: `/api/gallery/download/${encodeURIComponent(video.id)}${qs}`,
  };
}

// =========================================================
// WEB PUSH (VAPID) & CATEGORY SUBSCRIPTIONS
// =========================================================

let cachedVapidKeys: VapidKeyPair | null = null;

export async function getOrCreateVapidKeys(): Promise<VapidKeyPair> {
  if (cachedVapidKeys) {
    webpush.setVapidDetails(cachedVapidKeys.subject, cachedVapidKeys.publicKey, cachedVapidKeys.privateKey);
    return cachedVapidKeys;
  }

  const subject = String(process.env.VAPID_SUBJECT || 'mailto:admin@videogallery.local').trim();

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT config_data FROM video_gallery_settings WHERE id = 'webpush_vapid'`);
    const existing = res.rows[0]?.config_data;
    if (existing?.publicKey && existing?.privateKey) {
      cachedVapidKeys = {
        publicKey: String(existing.publicKey),
        privateKey: String(existing.privateKey),
        subject: String(existing.subject || subject),
      };
      webpush.setVapidDetails(cachedVapidKeys.subject, cachedVapidKeys.publicKey, cachedVapidKeys.privateKey);
      return cachedVapidKeys;
    }

    const generated = webpush.generateVAPIDKeys();
    const pair: VapidKeyPair = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject,
    };
    await pool.query(
      `INSERT INTO video_gallery_settings (id, config_data, updated_at, updated_by)
       VALUES ('webpush_vapid', $1::jsonb, CURRENT_TIMESTAMP, 'system')
       ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(pair)]
    );
    const verify = await pool.query(`SELECT config_data FROM video_gallery_settings WHERE id = 'webpush_vapid'`);
    const finalRow = verify.rows[0]?.config_data || pair;
    cachedVapidKeys = {
      publicKey: String(finalRow.publicKey),
      privateKey: String(finalRow.privateKey),
      subject: String(finalRow.subject || subject),
    };
    webpush.setVapidDetails(cachedVapidKeys.subject, cachedVapidKeys.publicKey, cachedVapidKeys.privateKey);
    return cachedVapidKeys;
  }

  const store = readJsonStore();
  if (store.vapidKeys?.publicKey && store.vapidKeys?.privateKey) {
    cachedVapidKeys = {
      publicKey: String(store.vapidKeys.publicKey),
      privateKey: String(store.vapidKeys.privateKey),
      subject: String(store.vapidKeys.subject || subject),
    };
    webpush.setVapidDetails(cachedVapidKeys.subject, cachedVapidKeys.publicKey, cachedVapidKeys.privateKey);
    return cachedVapidKeys;
  }

  const generated = webpush.generateVAPIDKeys();
  const pair: VapidKeyPair = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
  };
  await writeJsonStore((cur) => ({ ...cur, vapidKeys: pair }));
  cachedVapidKeys = pair;
  webpush.setVapidDetails(pair.subject, pair.publicKey, pair.privateKey);
  return pair;
}

export function isValidPushEndpoint(raw: string): boolean {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
    return false;
  } catch {
    return false;
  }
}

export async function saveCategorySubscription(
  categoryId: string,
  sub: { endpoint: string; p256dh: string; auth: string },
  userAgent = ''
): Promise<{ subscriberCount: number }> {
  const endpoint = String(sub.endpoint || '').trim();
  const p256dh = String(sub.p256dh || '').trim();
  const auth = String(sub.auth || '').trim();
  if (!isValidPushEndpoint(endpoint) || !p256dh || !auth) {
    throw new Error('اطلاعات اشتراک نوتیفیکیشن مرورگر نامعتبر است.');
  }

  const id = `sub-${crypto.createHash('sha256').update(`${categoryId}:${endpoint}`).digest('hex').slice(0, 24)}`;
  const now = new Date().toISOString();

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `INSERT INTO video_category_subscriptions (id, category_id, endpoint, p256dh, auth, user_agent)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (category_id, endpoint)
       DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
      [id, categoryId, endpoint, p256dh, auth, String(userAgent || '').slice(0, 300)]
    );
    const cnt = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM video_category_subscriptions WHERE category_id = $1`,
      [categoryId]
    );
    return { subscriberCount: Number(cnt.rows[0]?.cnt || 0) };
  }

  const updated = await writeJsonStore((store) => {
    const list = Array.isArray(store.subscriptions) ? [...store.subscriptions] : [];
    const idx = list.findIndex((s) => s.categoryId === categoryId && s.endpoint === endpoint);
    const record: VideoCategorySubscription = {
      id,
      categoryId,
      endpoint,
      p256dh,
      auth,
      userAgent: String(userAgent || '').slice(0, 300),
      createdAt: now,
    };
    if (idx >= 0) list[idx] = record;
    else list.push(record);
    return { ...store, subscriptions: list };
  });
  const subscriberCount = (updated.subscriptions || []).filter((s) => s.categoryId === categoryId).length;
  return { subscriberCount };
}

export async function removeCategorySubscription(
  categoryId: string,
  endpoint: string
): Promise<{ subscriberCount: number }> {
  const cleanEndpoint = String(endpoint || '').trim();
  if (!cleanEndpoint) {
    throw new Error('آدرس اشتراک نامعتبر است.');
  }
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    await pool.query(
      `DELETE FROM video_category_subscriptions WHERE category_id = $1 AND endpoint = $2`,
      [categoryId, cleanEndpoint]
    );
    const cnt = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM video_category_subscriptions WHERE category_id = $1`,
      [categoryId]
    );
    return { subscriberCount: Number(cnt.rows[0]?.cnt || 0) };
  }

  const updated = await writeJsonStore((store) => ({
    ...store,
    subscriptions: (store.subscriptions || []).filter(
      (s) => !(s.categoryId === categoryId && s.endpoint === cleanEndpoint)
    ),
  }));
  const subscriberCount = (updated.subscriptions || []).filter((s) => s.categoryId === categoryId).length;
  return { subscriberCount };
}

export async function getCategorySubscriberCountsMap(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `SELECT category_id, COUNT(*)::int AS cnt FROM video_category_subscriptions GROUP BY category_id`
    );
    for (const row of res.rows) {
      map.set(String(row.category_id), Number(row.cnt || 0));
    }
    return map;
  }
  const subs = readJsonStore().subscriptions || [];
  for (const s of subs) {
    map.set(s.categoryId, (map.get(s.categoryId) || 0) + 1);
  }
  return map;
}

async function listSubscriptionsForCategories(categoryIds: string[]): Promise<VideoCategorySubscription[]> {
  const uniqueIds = Array.from(new Set(categoryIds.filter(Boolean)));
  if (uniqueIds.length === 0) return [];
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `SELECT id, category_id, endpoint, p256dh, auth, user_agent, created_at
       FROM video_category_subscriptions WHERE category_id = ANY($1::text[])`,
      [uniqueIds]
    );
    return res.rows.map((r: any) => ({
      id: String(r.id),
      categoryId: String(r.category_id),
      endpoint: String(r.endpoint),
      p256dh: String(r.p256dh),
      auth: String(r.auth),
      userAgent: String(r.user_agent || ''),
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  }
  const idSet = new Set(uniqueIds);
  return (readJsonStore().subscriptions || []).filter((s) => idSet.has(s.categoryId));
}

export async function notifyCategorySubscribers(
  video: VideoItem,
  category: VideoCategory | null | undefined
): Promise<void> {
  if (!video.categoryId || video.status !== 'published' || video.visibility === 'private') return;
  try {
    const allCategories = await listAllCategories();
    const ancestorChain = getCategoryAncestorChain(video.categoryId, allCategories);
    const targetCategoryIds = Array.from(new Set([video.categoryId, ...ancestorChain.map((c) => c.id)]));

    const rawSubs = await listSubscriptionsForCategories(targetCategoryIds);
    if (rawSubs.length === 0) return;

    // Deduplicate endpoints so a user subscribed to both parent & child receives a single alert
    const byEndpoint = new Map<string, VideoCategorySubscription>();
    for (const s of rawSubs) {
      if (!byEndpoint.has(s.endpoint)) byEndpoint.set(s.endpoint, s);
    }
    const subs = Array.from(byEndpoint.values());

    await getOrCreateVapidKeys();
    const catName = category?.name || ancestorChain[ancestorChain.length - 1]?.name || 'دسته‌بندی';
    const payload = JSON.stringify({
      title: `ویدیوی جدید در ${catName}`,
      body: video.title,
      url: `/?watch=${encodeURIComponent(video.id)}`,
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      tag: `vg-${video.categoryId}-${video.id}`,
    });

    const expiredEndpoints: string[] = [];
    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            payload,
            { TTL: 86400 }
          );
        } catch (err: any) {
          const status = Number(err?.statusCode || 0);
          if (status === 404 || status === 410) {
            expiredEndpoints.push(sub.endpoint);
          } else {
            console.warn(
              `[Gallery Push] Failed to deliver notification (status=${status || 'network'}) to endpoint:`,
              err?.body || err?.message || err
            );
          }
        }
      })
    );

    if (expiredEndpoints.length > 0) {
      if (await ensurePgTables()) {
        const pool = getPgPool()!;
        await pool.query(
          `DELETE FROM video_category_subscriptions WHERE category_id = ANY($1::text[]) AND endpoint = ANY($2::text[])`,
          [targetCategoryIds, expiredEndpoints]
        );
      } else {
        const expiredSet = new Set(expiredEndpoints);
        const catSet = new Set(targetCategoryIds);
        await writeJsonStore((store) => ({
          ...store,
          subscriptions: (store.subscriptions || []).filter(
            (s) => !(catSet.has(s.categoryId) && expiredSet.has(s.endpoint))
          ),
        }));
      }
    }
  } catch (err: any) {
    console.warn('[Gallery Push] Notification dispatch warning:', err?.message || err);
  }
}

export const ALLOWED_VIDEO_REPORT_REASONS: VideoReportReason[] = [
  'broken_playback',
  'inappropriate',
  'wrong_category',
  'outdated',
  'copyright',
  'audio_quality',
  'other',
];

export const ALLOWED_VIDEO_REPORT_STATUSES: VideoReportStatus[] = [
  'open',
  'reviewing',
  'resolved',
  'dismissed',
];

function mapVideoReportRow(r: any): VideoReportItem {
  return {
    id: String(r.id),
    videoId: String(r.video_id),
    videoTitle: String(r.video_title || ''),
    categoryId: r.category_id ? String(r.category_id) : null,
    categoryName: String(r.category_name || ''),
    reason: (ALLOWED_VIDEO_REPORT_REASONS.includes(r.reason) ? r.reason : 'other') as VideoReportReason,
    description: String(r.description || ''),
    reporterUserId: r.reporter_user_id ? String(r.reporter_user_id) : null,
    reporterUsername: r.reporter_username ? String(r.reporter_username) : null,
    reporterName: String(r.reporter_name || ''),
    reporterIp: String(r.reporter_ip || ''),
    status: (ALLOWED_VIDEO_REPORT_STATUSES.includes(r.status) ? r.status : 'open') as VideoReportStatus,
    adminAction: String(r.admin_action || ''),
    adminNote: String(r.admin_note || ''),
    reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
    reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function createVideoReport(input: {
  video: VideoItem;
  category: VideoCategory | null | undefined;
  reason: VideoReportReason;
  description: string;
  actor: VideoGalleryActor | null;
  clientIp: string;
}): Promise<VideoReportItem> {
  const now = new Date().toISOString();
  const report: VideoReportItem = {
    id: `vrep-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    videoId: input.video.id,
    videoTitle: input.video.title,
    categoryId: input.video.categoryId || null,
    categoryName: input.category?.name || '',
    reason: input.reason,
    description: input.description.slice(0, 1000).trim(),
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
      `INSERT INTO video_reports (
         id, video_id, video_title, category_id, category_name,
         reason, description, reporter_user_id, reporter_username, reporter_name, reporter_ip,
         status, admin_action, admin_note, reviewed_by, reviewed_at, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        report.id,
        report.videoId,
        report.videoTitle,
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

export async function listAllVideoReports(): Promise<VideoReportItem[]> {
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `SELECT * FROM video_reports ORDER BY created_at DESC LIMIT 1000`
    );
    return res.rows.map(mapVideoReportRow);
  }
  const items = readJsonStore().reports || [];
  return [...items].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export async function getVideoReportById(id: string): Promise<VideoReportItem | null> {
  if (!id) return null;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`SELECT * FROM video_reports WHERE id = $1 LIMIT 1`, [id]);
    return res.rows[0] ? mapVideoReportRow(res.rows[0]) : null;
  }
  return (readJsonStore().reports || []).find((r) => r.id === id) || null;
}

export async function updateVideoReport(
  id: string,
  patch: {
    status?: VideoReportStatus;
    adminNote?: string;
    adminAction?: string;
    reviewedBy: string;
  }
): Promise<VideoReportItem | null> {
  const existing = await getVideoReportById(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const updated: VideoReportItem = {
    ...existing,
    status: patch.status && ALLOWED_VIDEO_REPORT_STATUSES.includes(patch.status)
      ? patch.status
      : existing.status,
    adminNote: patch.adminNote !== undefined ? String(patch.adminNote).slice(0, 1000).trim() : existing.adminNote,
    adminAction: patch.adminAction !== undefined ? String(patch.adminAction).slice(0, 48) : existing.adminAction,
    reviewedBy: patch.reviewedBy,
    reviewedAt: now,
    updatedAt: now,
  };

  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(
      `UPDATE video_reports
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
    return res.rows[0] ? mapVideoReportRow(res.rows[0]) : null;
  }

  await writeJsonStore((store) => ({
    ...store,
    reports: (store.reports || []).map((r) => (r.id === updated.id ? updated : r)),
  }));
  return updated;
}

export async function deleteVideoReport(id: string): Promise<boolean> {
  if (!id) return false;
  if (await ensurePgTables()) {
    const pool = getPgPool()!;
    const res = await pool.query(`DELETE FROM video_reports WHERE id = $1`, [id]);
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

