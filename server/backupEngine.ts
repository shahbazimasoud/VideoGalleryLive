import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getPgPool,
  isPostgresConnected,
  ensurePostgresConnection,
  loadFallbackStore,
  saveFallbackStore,
  FallbackStore,
  addAuditLog,
  getDbStatus,
} from './db';
import { APP_VERSION } from '../src/version';

export type ServerBackupScope =
  | 'full'
  | 'video_gallery'
  | 'podcasts'
  | 'analytics'
  | 'security_rbac'
  | 'panel_settings'
  | 'reports_logs';

export const ALLOWED_BACKUP_SCOPES: ServerBackupScope[] = [
  'full',
  'video_gallery',
  'podcasts',
  'analytics',
  'security_rbac',
  'panel_settings',
  'reports_logs',
];

export function normalizeBackupScope(raw: unknown): ServerBackupScope {
  const s = String(raw || 'full').trim();
  return (ALLOWED_BACKUP_SCOPES as string[]).includes(s) ? (s as ServerBackupScope) : 'full';
}

export type ServerRestoreMode = 'overwrite' | 'merge';

export interface BackupExportOptions {
  scope?: ServerBackupScope;
  sanitize?: boolean;
  encrypt?: boolean;
  passphrase?: string;
  format?: 'json' | 'sql';
  customNote?: string;
  requestedBy?: {
    username: string;
    role: string;
    ip?: string;
    userAgent?: string;
  };
}

export interface BackupRestoreOptions {
  package: any;
  passphrase?: string;
  mode?: ServerRestoreMode;
  selectedScopes?: string[];
  performedBy?: {
    username: string;
    role: string;
    ip?: string;
    userAgent?: string;
  };
}

export interface SafetySnapshot {
  id: string;
  timestamp: string;
  appVersion: string;
  store: Record<string, any>;
  reason: string;
  counts: Record<string, number>;
}

export interface MediaStorageDirStats {
  path: string;
  exists: boolean;
  fileCount: number;
  totalBytes: number;
}

export interface MediaStorageSummary {
  videoGallery: MediaStorageDirStats;
  podcasts: MediaStorageDirStats;
  includedInArchive: false;
}

// In-memory latest safety snapshot holder & persistent directory
let latestSafetySnapshot: SafetySnapshot | null = null;
const SNAPSHOT_DIR = path.join(process.cwd(), 'backend', 'snapshots');
const VIDEO_GALLERY_STORE_FILE = path.join(process.cwd(), 'backend', 'video_gallery_store.json');
const PODCAST_STORE_FILE = path.join(process.cwd(), 'backend', 'podcast_store.json');
const DEFAULT_VIDEO_MEDIA_DIR = path.join(process.cwd(), 'data', 'video_gallery');
const DEFAULT_PODCAST_MEDIA_DIR = path.join(process.cwd(), 'backend', 'podcast_media');

const ANALYTICS_EXPORT_LIMIT = 10000;
const AUDIT_EXPORT_LIMIT = 5000;

function ensureSnapshotDir() {
  try {
    if (!fs.existsSync(SNAPSHOT_DIR)) {
      fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
    }
  } catch (e) {
    console.warn('[DR Engine] Could not create snapshot directory:', e);
  }
}

function readJsonFileSafe<T = any>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJsonFileAtomic(filePath: string, data: any): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

function isMaskedSecret(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('[MASKED_') ||
    trimmed === '[MIGRATED_HASH]' ||
    /^•+$/.test(trimmed)
  );
}

function computeDirStatsSync(dirPath: string, maxDepth = 4): MediaStorageDirStats {
  const stats: MediaStorageDirStats = {
    path: dirPath,
    exists: false,
    fileCount: 0,
    totalBytes: 0,
  };
  if (!dirPath) return stats;
  try {
    if (!fs.existsSync(dirPath)) return stats;
    stats.exists = true;
    const walk = (current: string, depth: number) => {
      if (depth > maxDepth) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          walk(full, depth + 1);
        } else if (entry.isFile()) {
          try {
            const st = fs.statSync(full);
            stats.fileCount += 1;
            stats.totalBytes += st.size;
          } catch {}
        }
      }
    };
    walk(dirPath, 0);
  } catch {}
  return stats;
}

export function getMediaStorageSummary(
  videoSettings?: any,
  podcastSettings?: any
): MediaStorageSummary {
  const videoPath =
    (typeof videoSettings?.storagePath === 'string' && videoSettings.storagePath.trim()) ||
    DEFAULT_VIDEO_MEDIA_DIR;
  const podcastPath =
    (typeof podcastSettings?.storagePath === 'string' && podcastSettings.storagePath.trim()) ||
    DEFAULT_PODCAST_MEDIA_DIR;
  return {
    videoGallery: computeDirStatsSync(videoPath),
    podcasts: computeDirStatsSync(podcastPath),
    includedInArchive: false,
  };
}

// ============================================================
// Cryptography & Integrity Utilities (AES-256-GCM + PBKDF2)
// WebCrypto / Browser Compatible
// ============================================================

export function calculateSha256(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

export function encryptPayload(
  plainText: string,
  passphrase: string
): { encryptedBase64: string; saltHex: string; ivHex: string } {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);

  // PBKDF2-SHA256, 100,000 iterations, 32 bytes (256-bit key)
  const key = crypto.pbkdf2Sync(passphrase, salt, 100000, 32, 'sha256');

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plainText, 'utf8'),
    cipher.final(),
    cipher.getAuthTag(), // WebCrypto appends 16-byte tag to the ciphertext
  ]);

  return {
    encryptedBase64: ciphertext.toString('base64'),
    saltHex: salt.toString('hex'),
    ivHex: iv.toString('hex'),
  };
}

export function decryptPayload(
  encryptedBase64: string,
  saltHex: string,
  ivHex: string,
  passphrase: string
): string {
  const salt = Buffer.from(saltHex, 'hex');
  const iv = Buffer.from(ivHex, 'hex');
  const rawCiphertext = Buffer.from(encryptedBase64, 'base64');

  if (rawCiphertext.length < 16) {
    throw new Error('Invalid encrypted package payload: payload length too short');
  }

  // The last 16 bytes is the GCM authentication tag
  const tag = rawCiphertext.subarray(rawCiphertext.length - 16);
  const ciphertext = rawCiphertext.subarray(0, rawCiphertext.length - 16);

  const key = crypto.pbkdf2Sync(passphrase, salt, 100000, 32, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

// ============================================================
// Core Data Extraction (PostgreSQL First, Standalone JSON Stores Aware)
// ============================================================

export interface VideoGalleryDataset {
  // Video Gallery
  video_gallery_settings: any | null;
  video_gallery_categories: any[];
  video_gallery_items: any[];
  video_category_subscriptions: any[];
  video_analytics_events: any[];
  video_reports: any[];
  // Podcasts
  podcast_settings: any | null;
  podcast_categories: any[];
  podcast_items: any[];
  podcast_likes: any[];
  podcast_analytics_events: any[];
  // Identity, RBAC & Security
  users: any[];
  user_groups: any[];
  access_policies: any[];
  ad_config: any | null;
  user_security_profiles: any[];
  auth_blocklist: any[];
  action_approval_requests: any[];
  action_approval_grants: any[];
  // Panel Settings & Integrations
  general_settings: any | null;
  email_config: any | null;
  audit_report_schedule: any[];
  update_channel_config: any | null;
  scheduled_backup_jobs: any[];
  log_retention_config: any | null;
  ssl_tls_config: any | null;
  ssl_certificates: any[];
  external_api_integrations: any[];
  user_dashboard_layouts: any[];
  // Audit Logs
  portal_audit_logs: any[];
  media_upload_audit_logs?: any[];
}

function normalizePodcastCategoriesFromJson(cats: any[] = []): any[] {
  return cats.map((c: any) => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    description: c.description || '',
    owner_department: c.owner_department ?? c.ownerDepartment ?? '',
    parent_id: c.parent_id ?? c.parentId ?? null,
    featured_episode_id: c.featured_episode_id ?? c.featuredEpisodeId ?? null,
    visibility: c.visibility || 'public',
    cover_path: c.cover_path ?? c.coverPath ?? '',
    sort_order: Number(c.sort_order ?? c.sortOrder ?? 0),
    created_at: c.created_at ?? c.createdAt ?? null,
    updated_at: c.updated_at ?? c.updatedAt ?? null,
  }));
}

function normalizePodcastItemsFromJson(items: any[] = []): any[] {
  return items.map((e: any) => ({
    id: e.id,
    title: e.title,
    description: e.description || '',
    host_name: e.host_name ?? e.hostName ?? '',
    episode_number: e.episode_number ?? e.episodeNumber ?? null,
    season_number: e.season_number ?? e.seasonNumber ?? null,
    category_id: e.category_id ?? e.categoryId ?? null,
    tags: Array.isArray(e.tags) ? e.tags : [],
    file_path: e.file_path ?? e.filePath ?? '',
    cover_path: e.cover_path ?? e.coverPath ?? '',
    original_filename: e.original_filename ?? e.originalFilename ?? '',
    file_size: Number(e.file_size ?? e.fileSize ?? 0),
    mime_type: e.mime_type ?? e.mimeType ?? 'audio/mpeg',
    extension: e.extension || 'mp3',
    duration_seconds: Number(e.duration_seconds ?? e.durationSeconds ?? 0),
    status: e.status || 'published',
    visibility: e.visibility || 'public',
    featured: Boolean(e.featured),
    allow_download: e.allow_download !== undefined ? Boolean(e.allow_download) : e.allowDownload !== false,
    allow_share: e.allow_share !== undefined ? Boolean(e.allow_share) : e.allowShare !== false,
    plays_count: Number(e.plays_count ?? e.playsCount ?? 0),
    likes_count: Number(e.likes_count ?? e.likesCount ?? 0),
    shares_count: Number(e.shares_count ?? e.sharesCount ?? 0),
    downloads_count: Number(e.downloads_count ?? e.downloadsCount ?? 0),
    listen_seconds_total: Number(e.listen_seconds_total ?? e.listenSecondsTotal ?? 0),
    uploaded_by: e.uploaded_by ?? e.uploadedBy ?? '',
    uploaded_by_name: e.uploaded_by_name ?? e.uploadedByName ?? '',
    uploaded_by_username: e.uploaded_by_username ?? e.uploadedByUsername ?? '',
    created_at: e.created_at ?? e.createdAt ?? null,
    updated_at: e.updated_at ?? e.updatedAt ?? null,
  }));
}

function normalizePodcastLikesFromJson(likesByEpisode: Record<string, string[]> = {}): any[] {
  const rows: any[] = [];
  for (const [episodeId, actors] of Object.entries(likesByEpisode || {})) {
    if (!Array.isArray(actors)) continue;
    for (const actorKey of actors) {
      if (episodeId && actorKey) {
        rows.push({ episode_id: episodeId, actor_key: String(actorKey) });
      }
    }
  }
  return rows;
}

function normalizePodcastEventsFromJson(events: any[] = []): any[] {
  return events.slice(-ANALYTICS_EXPORT_LIMIT).map((ev: any) => ({
    id: ev.id,
    episode_id: ev.episode_id ?? ev.episodeId,
    category_id: ev.category_id ?? ev.categoryId ?? null,
    event_type: ev.event_type ?? ev.eventType,
    listen_seconds: Number(ev.listen_seconds ?? ev.listenSeconds ?? 0),
    created_at: ev.created_at ?? ev.createdAt ?? null,
  }));
}

function normalizeGalleryCategoriesFromJson(cats: any[] = []): any[] {
  return cats.map((c: any) => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    description: c.description || '',
    owner_department: c.owner_department ?? c.ownerDepartment ?? '',
    parent_id: c.parent_id ?? c.parentId ?? null,
    storage_path: c.storage_path ?? c.storagePath ?? '',
    color: c.color || 'cobalt',
    icon: c.icon || 'folder',
    cover_image_url: c.cover_image_url ?? c.coverImageUrl ?? '',
    visibility: c.visibility || 'public',
    allowed_group_ids: Array.isArray(c.allowed_group_ids ?? c.allowedGroupIds)
      ? c.allowed_group_ids ?? c.allowedGroupIds
      : [],
    allowed_user_ids: Array.isArray(c.allowed_user_ids ?? c.allowedUserIds)
      ? c.allowed_user_ids ?? c.allowedUserIds
      : [],
    sort_order: Number(c.sort_order ?? c.sortOrder ?? 0),
    featured_video_id: c.featured_video_id ?? c.featuredVideoId ?? null,
    created_by: c.created_by ?? c.createdBy ?? 'admin',
    created_at: c.created_at ?? c.createdAt ?? null,
    updated_at: c.updated_at ?? c.updatedAt ?? null,
  }));
}

function normalizeGalleryItemsFromJson(items: any[] = []): any[] {
  return items.map((v: any) => ({
    id: v.id,
    title: v.title,
    description: v.description || '',
    category_id: v.category_id ?? v.categoryId ?? null,
    tags: Array.isArray(v.tags) ? v.tags : [],
    department: v.department || '',
    speaker: v.speaker || '',
    visibility: v.visibility || 'public',
    status: v.status || 'published',
    featured: Boolean(v.featured),
    original_filename: v.original_filename ?? v.originalFilename ?? '',
    stored_filename: v.stored_filename ?? v.storedFilename ?? '',
    storage_root: v.storage_root ?? v.storageRoot ?? '',
    thumbnail_filename: v.thumbnail_filename ?? v.thumbnailFilename ?? '',
    mime_type: v.mime_type ?? v.mimeType ?? 'video/mp4',
    extension: v.extension || 'mp4',
    size_bytes: Number(v.size_bytes ?? v.sizeBytes ?? 0),
    duration_seconds: Number(v.duration_seconds ?? v.durationSeconds ?? 0),
    width: Number(v.width || 0),
    height: Number(v.height || 0),
    views_count: Number(v.views_count ?? v.viewsCount ?? 0),
    likes_count: Number(v.likes_count ?? v.likesCount ?? 0),
    shares_count: Number(v.shares_count ?? v.sharesCount ?? 0),
    downloads_count: Number(v.downloads_count ?? v.downloadsCount ?? 0),
    watch_seconds_total: Number(v.watch_seconds_total ?? v.watchSecondsTotal ?? 0),
    uploaded_by_id: v.uploaded_by_id ?? v.uploadedById ?? 'user-admin',
    uploaded_by_name: v.uploaded_by_name ?? v.uploadedByName ?? 'Admin',
    uploaded_by_username: v.uploaded_by_username ?? v.uploadedByUsername ?? 'admin',
    allow_download: v.allow_download !== undefined ? Boolean(v.allow_download) : v.allowDownload !== false,
    allow_share: v.allow_share !== undefined ? Boolean(v.allow_share) : v.allowShare !== false,
    allow_like: v.allow_like !== undefined ? Boolean(v.allow_like) : v.allowLike !== false,
    created_at: v.created_at ?? v.createdAt ?? null,
    updated_at: v.updated_at ?? v.updatedAt ?? null,
  }));
}

function normalizeGallerySubscriptionsFromJson(subs: any[] = []): any[] {
  return subs.map((s: any) => ({
    id: s.id,
    category_id: s.category_id ?? s.categoryId,
    endpoint: s.endpoint,
    p256dh: s.p256dh || '',
    auth: s.auth || '',
    user_agent: s.user_agent ?? s.userAgent ?? '',
    created_at: s.created_at ?? s.createdAt ?? null,
  }));
}

function normalizeVideoReportsFromJson(reports: any[] = []): any[] {
  return reports.map((r: any) => ({
    id: r.id,
    video_id: r.video_id ?? r.videoId,
    video_title: r.video_title ?? r.videoTitle ?? '',
    category_id: r.category_id ?? r.categoryId ?? null,
    category_name: r.category_name ?? r.categoryName ?? '',
    reason: r.reason || 'other',
    description: r.description || '',
    reporter_user_id: r.reporter_user_id ?? r.reporterUserId ?? null,
    reporter_username: r.reporter_username ?? r.reporterUsername ?? null,
    reporter_name: r.reporter_name ?? r.reporterName ?? '',
    reporter_ip: r.reporter_ip ?? r.reporterIp ?? '',
    status: r.status || 'open',
    admin_action: r.admin_action ?? r.adminAction ?? '',
    admin_note: r.admin_note ?? r.adminNote ?? '',
    reviewed_by: r.reviewed_by ?? r.reviewedBy ?? null,
    reviewed_at: r.reviewed_at ?? r.reviewedAt ?? null,
    created_at: r.created_at ?? r.createdAt ?? null,
    updated_at: r.updated_at ?? r.updatedAt ?? null,
  }));
}

function normalizeVideoAnalyticsFromJson(events: any[] = []): any[] {
  return events.slice(-ANALYTICS_EXPORT_LIMIT).map((ev: any) => ({
    id: ev.id,
    video_id: ev.video_id ?? ev.videoId,
    category_id: ev.category_id ?? ev.categoryId ?? null,
    event_type: ev.event_type ?? ev.eventType,
    watch_seconds: Number(ev.watch_seconds ?? ev.watchSeconds ?? 0),
    share_channel: ev.share_channel ?? ev.shareChannel ?? '',
    actor_ip: ev.actor_ip ?? ev.actorIp ?? '',
    actor_user_id: ev.actor_user_id ?? ev.actorUserId ?? null,
    created_at: ev.created_at ?? ev.createdAt ?? null,
  }));
}

function dashboardLayoutsMapToRows(mapOrArr: any): any[] {
  if (Array.isArray(mapOrArr)) return mapOrArr;
  if (!mapOrArr || typeof mapOrArr !== 'object') return [];
  return Object.entries(mapOrArr).map(([user_key, layout]) => ({
    user_key,
    layout,
  }));
}

export async function fetchFullDatabaseDataset(): Promise<VideoGalleryDataset> {
  const isPg = await ensurePostgresConnection();
  const pool = getPgPool();

  if (isPg && pool) {
    try {
      const client = await pool.connect();
      try {
        const [
          gallerySettingsRes,
          galleryCategoriesRes,
          galleryItemsRes,
          gallerySubsRes,
          videoAnalyticsRes,
          videoReportsRes,
          podcastSettingsRes,
          podcastCategoriesRes,
          podcastItemsRes,
          podcastLikesRes,
          podcastAnalyticsRes,
          usersRes,
          groupsRes,
          policiesRes,
          adConfigRes,
          secProfilesRes,
          authBlocklistRes,
          approvalRequestsRes,
          approvalGrantsRes,
          generalSettingsRes,
          emailConfigRes,
          auditReportsRes,
          updateChannelRes,
          scheduledBackupsRes,
          logRetentionRes,
          sslConfigRes,
          sslCertsRes,
          externalApisRes,
          dashboardLayoutsRes,
          portalAuditRes,
          mediaUploadAuditRes,
        ] = await Promise.all([
          client.query("SELECT config_data FROM video_gallery_settings WHERE id = 'primary' LIMIT 1").catch(() => ({ rows: [] })),
          client.query('SELECT * FROM video_gallery_categories ORDER BY parent_id NULLS FIRST, sort_order ASC, created_at ASC').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM video_gallery_items ORDER BY created_at ASC').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM video_category_subscriptions ORDER BY created_at ASC').catch(() => ({ rows: [] })),
          client.query(`SELECT * FROM video_analytics_events ORDER BY created_at DESC LIMIT ${ANALYTICS_EXPORT_LIMIT}`).catch(() => ({ rows: [] })),
          client.query('SELECT * FROM video_reports ORDER BY created_at DESC LIMIT 5000').catch(() => ({ rows: [] })),
          client.query("SELECT config_data FROM podcast_settings WHERE id = 'primary' LIMIT 1").catch(() => ({ rows: [] })),
          client.query('SELECT * FROM podcast_categories ORDER BY parent_id NULLS FIRST, sort_order ASC, created_at ASC').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM podcast_items ORDER BY created_at ASC').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM podcast_likes ORDER BY created_at ASC').catch(() => ({ rows: [] })),
          client.query(`SELECT * FROM podcast_analytics_events ORDER BY created_at DESC LIMIT ${ANALYTICS_EXPORT_LIMIT}`).catch(() => ({ rows: [] })),
          client.query('SELECT * FROM users ORDER BY created_at ASC').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM user_groups ORDER BY created_at ASC').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM access_policies ORDER BY priority ASC, created_at ASC').catch(() => ({ rows: [] })),
          client.query("SELECT config_data FROM ad_config WHERE id = 'primary' LIMIT 1").catch(() => ({ rows: [] })),
          client.query('SELECT * FROM user_security_profiles ORDER BY updated_at DESC').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM auth_blocklist ORDER BY blocked_at DESC LIMIT 5000').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM action_approval_requests ORDER BY created_at DESC LIMIT 5000').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM action_approval_grants ORDER BY granted_at DESC LIMIT 5000').catch(() => ({ rows: [] })),
          client.query("SELECT settings FROM panel_general_settings WHERE id = 'default' LIMIT 1").catch(() => ({ rows: [] })),
          client.query("SELECT config_data FROM email_config WHERE id = 'primary' LIMIT 1").catch(() => ({ rows: [] })),
          client.query('SELECT id, config_data, updated_at, updated_by FROM audit_report_schedule ORDER BY updated_at DESC').catch(() => ({ rows: [] })),
          client.query("SELECT config_data FROM update_channel_config WHERE id = 'primary' LIMIT 1").catch(() => ({ rows: [] })),
          client.query('SELECT * FROM scheduled_backup_jobs ORDER BY created_at ASC').catch(() => ({ rows: [] })),
          client.query("SELECT config_data FROM log_retention_config WHERE id = 'primary' LIMIT 1").catch(() => ({ rows: [] })),
          client.query("SELECT config_json FROM ssl_tls_config WHERE id = 'default' LIMIT 1").catch(() => ({ rows: [] })),
          client.query('SELECT * FROM ssl_certificates ORDER BY updated_at DESC').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM external_api_integrations ORDER BY created_at ASC').catch(() => ({ rows: [] })),
          client.query('SELECT * FROM user_dashboard_layouts ORDER BY updated_at DESC').catch(() => ({ rows: [] })),
          client.query(`SELECT * FROM portal_audit_logs ORDER BY timestamp DESC LIMIT ${AUDIT_EXPORT_LIMIT}`).catch(() => ({ rows: [] })),
          client.query(`SELECT * FROM media_upload_audit_logs ORDER BY timestamp DESC LIMIT ${AUDIT_EXPORT_LIMIT}`).catch(() => ({ rows: [] })),
        ]);

        const parseJsonField = (v: any) => (typeof v === 'string' ? JSON.parse(v) : v);

        return {
          video_gallery_settings: gallerySettingsRes.rows[0]?.config_data || null,
          video_gallery_categories: galleryCategoriesRes.rows,
          video_gallery_items: galleryItemsRes.rows,
          video_category_subscriptions: gallerySubsRes.rows,
          video_analytics_events: videoAnalyticsRes.rows,
          video_reports: videoReportsRes.rows,
          podcast_settings: podcastSettingsRes.rows[0]?.config_data || null,
          podcast_categories: podcastCategoriesRes.rows,
          podcast_items: podcastItemsRes.rows,
          podcast_likes: podcastLikesRes.rows,
          podcast_analytics_events: podcastAnalyticsRes.rows,
          users: usersRes.rows,
          user_groups: groupsRes.rows,
          access_policies: policiesRes.rows,
          ad_config: adConfigRes.rows[0]?.config_data || null,
          user_security_profiles: secProfilesRes.rows,
          auth_blocklist: authBlocklistRes.rows,
          action_approval_requests: approvalRequestsRes.rows,
          action_approval_grants: approvalGrantsRes.rows,
          general_settings: generalSettingsRes.rows[0]?.settings || null,
          email_config: emailConfigRes.rows[0]?.config_data || null,
          audit_report_schedule: auditReportsRes.rows.map((r: any) => ({
            ...parseJsonField(r.config_data),
            id: r.id,
            updated_at: r.updated_at,
            updated_by: r.updated_by,
          })),
          update_channel_config: updateChannelRes.rows[0]?.config_data || null,
          scheduled_backup_jobs: scheduledBackupsRes.rows,
          log_retention_config: logRetentionRes.rows[0]?.config_data || null,
          ssl_tls_config: sslConfigRes.rows[0]?.config_json || null,
          ssl_certificates: sslCertsRes.rows,
          external_api_integrations: externalApisRes.rows,
          user_dashboard_layouts: dashboardLayoutsRes.rows,
          portal_audit_logs: portalAuditRes.rows,
          media_upload_audit_logs: mediaUploadAuditRes.rows,
        };
      } finally {
        client.release();
      }
    } catch (pgErr) {
      console.warn('[DR Engine] Error fetching from PostgreSQL, using fallback stores:', pgErr);
    }
  }

  // Fallback to local persistent JSON stores (database_store.json + video_gallery_store.json + podcast_store.json)
  const store = loadFallbackStore();
  const galleryStore = readJsonFileSafe<any>(VIDEO_GALLERY_STORE_FILE);
  const podcastStore = readJsonFileSafe<any>(PODCAST_STORE_FILE);

  const galleryCategories =
    Array.isArray(galleryStore?.categories) && galleryStore.categories.length > 0
      ? normalizeGalleryCategoriesFromJson(galleryStore.categories)
      : store.video_gallery_categories || [];
  const galleryItems =
    Array.isArray(galleryStore?.videos) && galleryStore.videos.length > 0
      ? normalizeGalleryItemsFromJson(galleryStore.videos)
      : store.video_gallery_items || [];
  const gallerySubs =
    Array.isArray(galleryStore?.subscriptions) && galleryStore.subscriptions.length > 0
      ? normalizeGallerySubscriptionsFromJson(galleryStore.subscriptions)
      : store.video_category_subscriptions || [];
  const galleryReports =
    Array.isArray(galleryStore?.reports) && galleryStore.reports.length > 0
      ? normalizeVideoReportsFromJson(galleryStore.reports)
      : (store as any).video_reports || [];
  const galleryAnalytics = Array.isArray(galleryStore?.analyticsEvents)
    ? normalizeVideoAnalyticsFromJson(galleryStore.analyticsEvents)
    : [];

  const podcastCategories = Array.isArray(podcastStore?.categories)
    ? normalizePodcastCategoriesFromJson(podcastStore.categories)
    : [];
  const podcastItems = Array.isArray(podcastStore?.episodes)
    ? normalizePodcastItemsFromJson(podcastStore.episodes)
    : [];
  const podcastLikes = normalizePodcastLikesFromJson(podcastStore?.likesByEpisode || {});
  const podcastAnalytics = Array.isArray(podcastStore?.analyticsEvents)
    ? normalizePodcastEventsFromJson(podcastStore.analyticsEvents)
    : [];

  return {
    video_gallery_settings: galleryStore?.settings || store.video_gallery_settings || null,
    video_gallery_categories: galleryCategories,
    video_gallery_items: galleryItems,
    video_category_subscriptions: gallerySubs,
    video_analytics_events: galleryAnalytics,
    video_reports: galleryReports,
    podcast_settings: podcastStore?.settings || null,
    podcast_categories: podcastCategories,
    podcast_items: podcastItems,
    podcast_likes: podcastLikes,
    podcast_analytics_events: podcastAnalytics,
    users: store.users || [],
    user_groups: store.user_groups || [],
    access_policies: store.access_policies || [],
    ad_config: store.ad_config || null,
    user_security_profiles: store.user_security_profiles || [],
    auth_blocklist: store.auth_blocklist || [],
    action_approval_requests: store.action_approval_requests || [],
    action_approval_grants: store.action_approval_grants || [],
    general_settings: store.general_settings || null,
    email_config: store.email_config || null,
    audit_report_schedule: store.audit_email_reports || [],
    update_channel_config: store.update_channel_config || null,
    scheduled_backup_jobs: store.scheduled_backup_jobs || [],
    log_retention_config: store.log_retention_config || null,
    ssl_tls_config: null,
    ssl_certificates: store.ssl_certificates || [],
    external_api_integrations: store.external_api_integrations || [],
    user_dashboard_layouts: dashboardLayoutsMapToRows(store.user_dashboard_layouts),
    portal_audit_logs: (store.portal_audit_logs || []).slice(0, AUDIT_EXPORT_LIMIT),
    media_upload_audit_logs: (store.media_upload_audit_logs || []).slice(0, AUDIT_EXPORT_LIMIT),
  };
}

// ============================================================
// Sanitization Helper
// ============================================================

function sanitizeDataset(data: VideoGalleryDataset): VideoGalleryDataset {
  const cloned: VideoGalleryDataset = JSON.parse(JSON.stringify(data));

  if (Array.isArray(cloned.users)) {
    cloned.users = cloned.users.map((u) => ({
      ...u,
      password_hash: '[MASKED_HASH_FOR_EXPORT]',
      password_salt: '[MASKED_SALT_FOR_EXPORT]',
    }));
  }

  if (Array.isArray(cloned.user_security_profiles)) {
    cloned.user_security_profiles = cloned.user_security_profiles.map((p) => ({
      ...p,
      totp_secret_enc: p.totp_secret_enc ? '[MASKED_SECRET_FOR_EXPORT]' : '',
      backup_codes_hash: [],
    }));
  }

  if (cloned.ad_config && typeof cloned.ad_config === 'object') {
    cloned.ad_config = {
      ...cloned.ad_config,
      bindPassword: cloned.ad_config.bindPassword ? '••••••••••••' : '',
    };
  }

  if (cloned.email_config && typeof cloned.email_config === 'object') {
    cloned.email_config = {
      ...cloned.email_config,
      password: cloned.email_config.password ? '••••••••••••' : '',
      smtpPass: cloned.email_config.smtpPass ? '••••••••••••' : '',
      authPass: cloned.email_config.authPass ? '••••••••••••' : '',
    };
  }

  if (Array.isArray(cloned.scheduled_backup_jobs)) {
    cloned.scheduled_backup_jobs = cloned.scheduled_backup_jobs.map((j) => ({
      ...j,
      passphrase: j.passphrase ? '••••••••' : '',
    }));
  }

  if (Array.isArray(cloned.external_api_integrations)) {
    cloned.external_api_integrations = cloned.external_api_integrations.map((api) => ({
      ...api,
      encrypted_secret: api.encrypted_secret ? '[MASKED_SECRET_FOR_EXPORT]' : '',
      encrypted_oauth_secrets: {},
    }));
  }

  if (Array.isArray(cloned.action_approval_requests)) {
    cloned.action_approval_requests = cloned.action_approval_requests.map((req) => ({
      ...req,
      command_payload_enc: req.command_payload_enc ? '[MASKED_SECRET_FOR_EXPORT]' : '',
    }));
  }

  if (Array.isArray(cloned.video_category_subscriptions)) {
    cloned.video_category_subscriptions = cloned.video_category_subscriptions.map((sub) => ({
      ...sub,
      p256dh: sub.p256dh ? '[MASKED_PUSH_KEY]' : '',
      auth: sub.auth ? '[MASKED_PUSH_AUTH]' : '',
    }));
  }

  return cloned;
}

// ============================================================
// SQL Script Generator (format = 'sql')
// ============================================================

export function generatePostgreSqlScript(payload: Record<string, any>): string {
  const lines: string[] = [
    '-- ==============================================================================',
    '-- VideoGallery Enterprise - Automated Disaster Recovery PostgreSQL Dump',
    `-- Export Generated At: ${new Date().toISOString()}`,
    `-- App Version: ${APP_VERSION}`,
    '-- Note: Binary video/audio media files stay in server storage directories.',
    '-- ==============================================================================',
    'BEGIN;',
    "SET client_encoding = 'UTF8';",
    'SET standard_conforming_strings = on;',
    '',
  ];

  const escapeLiteral = (val: any): string => {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
    if (typeof val === 'number') return String(val);
    if (typeof val === 'object') {
      const jsonStr = JSON.stringify(val).replace(/'/g, "''");
      return `'${jsonStr}'::jsonb`;
    }
    const str = String(val).replace(/'/g, "''");
    return `'${str}'`;
  };

  const dumpTable = (tableName: string, rows: any[]) => {
    if (!Array.isArray(rows) || rows.length === 0) return;
    lines.push(`-- Data for Name: ${tableName}; Type: TABLE DATA; Rows: ${rows.length}`);
    for (const row of rows) {
      const cols = Object.keys(row);
      const vals = cols.map((col) => escapeLiteral(row[col]));
      lines.push(
        `INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${vals.join(', ')}) ON CONFLICT DO NOTHING;`
      );
    }
    lines.push('');
  };

  if (payload.video_gallery_settings) {
    dumpTable('video_gallery_settings', [{ id: 'primary', config_data: payload.video_gallery_settings }]);
  }
  if (payload.video_gallery_categories) dumpTable('video_gallery_categories', payload.video_gallery_categories);
  if (payload.video_gallery_items) dumpTable('video_gallery_items', payload.video_gallery_items);
  if (payload.video_category_subscriptions) dumpTable('video_category_subscriptions', payload.video_category_subscriptions);
  if (payload.video_analytics_events) dumpTable('video_analytics_events', payload.video_analytics_events);

  if (payload.podcast_settings) {
    dumpTable('podcast_settings', [{ id: 'primary', config_data: payload.podcast_settings }]);
  }
  if (payload.podcast_categories) dumpTable('podcast_categories', payload.podcast_categories);
  if (payload.podcast_items) dumpTable('podcast_items', payload.podcast_items);
  if (payload.podcast_likes) dumpTable('podcast_likes', payload.podcast_likes);
  if (payload.podcast_analytics_events) dumpTable('podcast_analytics_events', payload.podcast_analytics_events);

  if (payload.user_groups) dumpTable('user_groups', payload.user_groups);
  if (payload.access_policies) dumpTable('access_policies', payload.access_policies);
  if (payload.users) dumpTable('users', payload.users);
  if (payload.user_security_profiles) dumpTable('user_security_profiles', payload.user_security_profiles);
  if (payload.ad_config) {
    dumpTable('ad_config', [{ id: 'primary', config_data: payload.ad_config }]);
  }
  if (payload.auth_blocklist) dumpTable('auth_blocklist', payload.auth_blocklist);
  if (payload.action_approval_requests) dumpTable('action_approval_requests', payload.action_approval_requests);
  if (payload.action_approval_grants) dumpTable('action_approval_grants', payload.action_approval_grants);

  if (payload.panel_general_settings) {
    dumpTable('panel_general_settings', [{ id: 'default', settings: payload.panel_general_settings }]);
  }
  if (payload.email_config) {
    dumpTable('email_config', [{ id: 'primary', config_data: payload.email_config }]);
  }
  if (payload.update_channel_config) {
    dumpTable('update_channel_config', [{ id: 'primary', config_data: payload.update_channel_config }]);
  }
  if (payload.scheduled_backup_jobs) dumpTable('scheduled_backup_jobs', payload.scheduled_backup_jobs);
  if (payload.log_retention_config) {
    dumpTable('log_retention_config', [{ id: 'primary', config_data: payload.log_retention_config }]);
  }
  if (payload.ssl_tls_config) {
    dumpTable('ssl_tls_config', [{ id: 'default', config_json: payload.ssl_tls_config }]);
  }
  if (payload.ssl_certificates) dumpTable('ssl_certificates', payload.ssl_certificates);
  if (payload.external_api_integrations) dumpTable('external_api_integrations', payload.external_api_integrations);
  if (payload.user_dashboard_layouts) dumpTable('user_dashboard_layouts', payload.user_dashboard_layouts);
  if (payload.audit_report_schedule && Array.isArray(payload.audit_report_schedule)) {
    const rows = payload.audit_report_schedule.map((r: any) => ({
      id: r.id || 'primary',
      config_data: r,
      updated_at: r.updated_at || new Date().toISOString(),
      updated_by: r.updated_by || 'admin',
    }));
    dumpTable('audit_report_schedule', rows);
  }
  if (payload.video_reports) dumpTable('video_reports', payload.video_reports);
  if (payload.portal_audit_logs) dumpTable('portal_audit_logs', payload.portal_audit_logs);
  if (payload.media_upload_audit_logs) dumpTable('media_upload_audit_logs', payload.media_upload_audit_logs);

  lines.push('COMMIT;');
  lines.push('-- End of Disaster Recovery PostgreSQL Dump');
  return lines.join('\n');
}

// ============================================================
// 1. Export Engine: GET /api/backup/export
// ============================================================

export async function exportDatabaseBackup(options: BackupExportOptions = {}): Promise<{
  package?: any;
  sqlContent?: string;
  filename: string;
  contentType: string;
  metadata: any;
}> {
  const scope: ServerBackupScope = normalizeBackupScope(options.scope);
  const sanitize = !!options.sanitize;
  const isEncrypt = !!options.encrypt && !!options.passphrase && options.passphrase.trim().length > 0;
  const format = options.format || 'json';

  let fullData = await fetchFullDatabaseDataset();
  const mediaStorageSummary = getMediaStorageSummary(
    fullData.video_gallery_settings,
    fullData.podcast_settings
  );

  if (sanitize) {
    fullData = sanitizeDataset(fullData);
  }

  const rawPayload: Record<string, any> = {};

  const isFull = scope === 'full';
  const isGallery = scope === 'video_gallery';
  const isPodcasts = scope === 'podcasts';
  const isAnalytics = scope === 'analytics';
  const isSecRbac = scope === 'security_rbac';
  const isPanelSettings = scope === 'panel_settings';
  const isReportsLogs = scope === 'reports_logs';

  if (isFull || isGallery) {
    rawPayload.video_gallery_settings = fullData.video_gallery_settings || null;
    rawPayload.video_gallery_categories = fullData.video_gallery_categories || [];
    rawPayload.video_gallery_items = fullData.video_gallery_items || [];
    rawPayload.video_category_subscriptions = fullData.video_category_subscriptions || [];
  }

  if (isFull || isPodcasts) {
    rawPayload.podcast_settings = fullData.podcast_settings || null;
    rawPayload.podcast_categories = fullData.podcast_categories || [];
    rawPayload.podcast_items = fullData.podcast_items || [];
    rawPayload.podcast_likes = fullData.podcast_likes || [];
  }

  if (isFull || isAnalytics) {
    rawPayload.video_analytics_events = fullData.video_analytics_events || [];
    rawPayload.podcast_analytics_events = fullData.podcast_analytics_events || [];
  }

  if (isFull || isSecRbac) {
    rawPayload.users = fullData.users || [];
    rawPayload.user_groups = fullData.user_groups || [];
    rawPayload.access_policies = fullData.access_policies || [];
    rawPayload.ad_config = fullData.ad_config || null;
    rawPayload.user_security_profiles = fullData.user_security_profiles || [];
    rawPayload.auth_blocklist = fullData.auth_blocklist || [];
    rawPayload.action_approval_requests = fullData.action_approval_requests || [];
    rawPayload.action_approval_grants = fullData.action_approval_grants || [];
  }

  if (isFull || isPanelSettings) {
    rawPayload.panel_general_settings = fullData.general_settings || null;
    rawPayload.email_config = fullData.email_config || null;
    rawPayload.audit_report_schedule = fullData.audit_report_schedule || [];
    rawPayload.update_channel_config = fullData.update_channel_config || null;
    rawPayload.scheduled_backup_jobs = fullData.scheduled_backup_jobs || [];
    rawPayload.log_retention_config = fullData.log_retention_config || null;
    rawPayload.ssl_tls_config = fullData.ssl_tls_config || null;
    rawPayload.ssl_certificates = fullData.ssl_certificates || [];
    rawPayload.external_api_integrations = fullData.external_api_integrations || [];
    rawPayload.user_dashboard_layouts = fullData.user_dashboard_layouts || [];
  }

  if (isFull || isReportsLogs) {
    rawPayload.video_reports = fullData.video_reports || [];
    rawPayload.portal_audit_logs = fullData.portal_audit_logs || [];
    rawPayload.media_upload_audit_logs = fullData.media_upload_audit_logs || [];
  }

  const payloadString = JSON.stringify(rawPayload);
  const checksum = calculateSha256(payloadString);
  const timestampIso = new Date().toISOString();
  const dateFormatted = new Date().toLocaleDateString('fa-IR');

  const scopeLabels: Record<ServerBackupScope, { fa: string; en: string }> = {
    full: {
      fa: 'پکیج جامع بازیابی از فاجعه (Full DR Package)',
      en: 'Full System Disaster Recovery Package',
    },
    video_gallery: {
      fa: 'گالری ویدیو، دسته‌بندی‌ها و اشتراک اعلان (Video Gallery)',
      en: 'Video Gallery Metadata, Categories & Subscriptions',
    },
    podcasts: {
      fa: 'پادکست‌ها، کانال‌ها، تنظیمات و لایک‌ها (Podcasts)',
      en: 'Podcast Episodes, Channels, Settings & Likes',
    },
    analytics: {
      fa: 'آمار و رویدادهای تحلیلی ویدیو و پادکست (Analytics)',
      en: 'Video & Podcast Analytics Events',
    },
    security_rbac: {
      fa: 'کاربران، گروه‌ها، دسترسی‌ها، 2FA، لیست مسدودی و تاییدیه‌ها',
      en: 'Users, Groups, RBAC, 2FA Profiles, Blocklist & Approvals',
    },
    panel_settings: {
      fa: 'تنظیمات پنل (عمومی، ایمیل، SSL، APIها، چیدمان و بکاپ)',
      en: 'Panel Settings (General, SMTP, SSL, APIs, Layouts & Backups)',
    },
    reports_logs: {
      fa: 'گزارش‌های ویدیوها و لاگ‌های ممیزی',
      en: 'Video Reports & Audit Logs',
    },
  };

  const dbStatus = await getDbStatus();

  const panelSettingsCount =
    [
      rawPayload.panel_general_settings,
      rawPayload.email_config,
      rawPayload.update_channel_config,
      rawPayload.log_retention_config,
      rawPayload.ssl_tls_config,
    ].filter(Boolean).length +
    (rawPayload.audit_report_schedule?.length || 0) +
    (rawPayload.scheduled_backup_jobs?.length || 0);

  const metadata = {
    version: '3.1-vg',
    appVersion: APP_VERSION,
    timestamp: timestampIso,
    createdAt: dateFormatted,
    createdBy: options.requestedBy?.username || 'admin',
    createdRole: options.requestedBy?.role || 'Super Administrator',
    scope,
    scopeLabel: scopeLabels[scope]?.fa || scope,
    scopeLabel_en: scopeLabels[scope]?.en || scope,
    isEncrypted: isEncrypt,
    isSanitized: sanitize,
    checksumSha256: checksum,
    storageEngine: dbStatus.engine,
    customNote: options.customNote || '',
    mediaStorageSummary,
    counts: {
      videos: rawPayload.video_gallery_items?.length || 0,
      categories: rawPayload.video_gallery_categories?.length || 0,
      subscriptions: rawPayload.video_category_subscriptions?.length || 0,
      podcastEpisodes: rawPayload.podcast_items?.length || 0,
      podcastCategories: rawPayload.podcast_categories?.length || 0,
      podcastLikes: rawPayload.podcast_likes?.length || 0,
      videoAnalyticsEvents: rawPayload.video_analytics_events?.length || 0,
      podcastAnalyticsEvents: rawPayload.podcast_analytics_events?.length || 0,
      users: rawPayload.users?.length || 0,
      userGroups: rawPayload.user_groups?.length || 0,
      accessPolicies: rawPayload.access_policies?.length || 0,
      securityProfiles: rawPayload.user_security_profiles?.length || 0,
      authBlocklist: rawPayload.auth_blocklist?.length || 0,
      approvalRequests: rawPayload.action_approval_requests?.length || 0,
      approvalGrants: rawPayload.action_approval_grants?.length || 0,
      panelSettings: panelSettingsCount,
      sslCertificates: rawPayload.ssl_certificates?.length || 0,
      externalApis: rawPayload.external_api_integrations?.length || 0,
      dashboardLayouts: rawPayload.user_dashboard_layouts?.length || 0,
      videoReports: rawPayload.video_reports?.length || 0,
      auditLogs: rawPayload.portal_audit_logs?.length || 0,
      hasGallerySettings: !!rawPayload.video_gallery_settings,
      hasPodcastSettings: !!rawPayload.podcast_settings,
      hasEmailConfig: !!rawPayload.email_config,
      hasActiveDirectory: !!rawPayload.ad_config,
      hasGeneralSettings: !!rawPayload.panel_general_settings,
      hasSslConfig: !!rawPayload.ssl_tls_config,
    },
  };

  await addAuditLog({
    user_name: options.requestedBy?.username || 'admin',
    action: 'BACKUP_EXPORT',
    category: 'disaster_recovery',
    target: `Scope: ${scope} (Engine: ${dbStatus.engine})`,
    status: 'success',
    details: `Exported ${scope} backup. Videos: ${metadata.counts.videos}, Podcasts: ${metadata.counts.podcastEpisodes}, Analytics: ${metadata.counts.videoAnalyticsEvents + metadata.counts.podcastAnalyticsEvents}, Users: ${metadata.counts.users}, Policies: ${metadata.counts.accessPolicies}. Encrypted: ${isEncrypt}, Sanitized: ${sanitize}`,
    ip_address: options.requestedBy?.ip || '127.0.0.1',
    user_agent: options.requestedBy?.userAgent || 'VideoGallery-DR-Engine',
  }).catch(() => {});

  const filePrefix = `videogallery_backup_${scope}_${new Date().toISOString().replace(/[:.]/g, '-')}`;

  if (format === 'sql') {
    const sqlContent = generatePostgreSqlScript(rawPayload);
    return {
      sqlContent,
      filename: `${filePrefix}.sql`,
      contentType: 'application/sql',
      metadata,
    };
  }

  if (isEncrypt && options.passphrase) {
    const { encryptedBase64, saltHex, ivHex } = encryptPayload(payloadString, options.passphrase.trim());
    const pkg = {
      format: 'videogallery-backup-v3',
      metadata,
      encryptedData: encryptedBase64,
      salt: saltHex,
      iv: ivHex,
    };
    return {
      package: pkg,
      filename: `${filePrefix}.enc.json`,
      contentType: 'application/json',
      metadata,
    };
  }

  const pkg = {
    format: 'videogallery-backup-v3',
    metadata,
    data: rawPayload,
  };

  return {
    package: pkg,
    filename: `${filePrefix}.json`,
    contentType: 'application/json',
    metadata,
  };
}

// ============================================================
// 2. Safety Snapshot & Rollback Engine
// ============================================================

function computeDatasetCounts(data: VideoGalleryDataset): Record<string, number> {
  return {
    videos: data.video_gallery_items?.length || 0,
    categories: data.video_gallery_categories?.length || 0,
    subscriptions: data.video_category_subscriptions?.length || 0,
    podcastEpisodes: data.podcast_items?.length || 0,
    podcastCategories: data.podcast_categories?.length || 0,
    podcastLikes: data.podcast_likes?.length || 0,
    videoAnalyticsEvents: data.video_analytics_events?.length || 0,
    podcastAnalyticsEvents: data.podcast_analytics_events?.length || 0,
    users: data.users?.length || 0,
    userGroups: data.user_groups?.length || 0,
    accessPolicies: data.access_policies?.length || 0,
    securityProfiles: data.user_security_profiles?.length || 0,
    authBlocklist: data.auth_blocklist?.length || 0,
    approvalRequests: data.action_approval_requests?.length || 0,
    approvalGrants: data.action_approval_grants?.length || 0,
    sslCertificates: data.ssl_certificates?.length || 0,
    externalApis: data.external_api_integrations?.length || 0,
    dashboardLayouts: data.user_dashboard_layouts?.length || 0,
    videoReports: data.video_reports?.length || 0,
    auditLogs: data.portal_audit_logs?.length || 0,
  };
}

export async function createPreRestoreSafetySnapshot(
  reason: string = 'Pre-Restore Auto Snapshot'
): Promise<SafetySnapshot> {
  ensureSnapshotDir();
  const currentData = await fetchFullDatabaseDataset();
  const timestamp = new Date().toISOString();
  const snapshotId = `snap_${Date.now()}`;

  const snapshot: SafetySnapshot = {
    id: snapshotId,
    timestamp,
    appVersion: APP_VERSION,
    store: currentData,
    reason,
    counts: computeDatasetCounts(currentData),
  };

  latestSafetySnapshot = snapshot;

  try {
    const snapshotFilePath = path.join(SNAPSHOT_DIR, `${snapshotId}.json`);
    fs.writeFileSync(snapshotFilePath, JSON.stringify(snapshot, null, 2), 'utf-8');
    const latestPath = path.join(SNAPSHOT_DIR, 'safety_snapshot_latest.json');
    fs.writeFileSync(latestPath, JSON.stringify(snapshot, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[DR Engine] Warning saving safety snapshot to disk:', err);
  }

  return snapshot;
}

export function getLatestSafetySnapshot(): SafetySnapshot | null {
  if (latestSafetySnapshot) return latestSafetySnapshot;
  try {
    const latestPath = path.join(SNAPSHOT_DIR, 'safety_snapshot_latest.json');
    if (fs.existsSync(latestPath)) {
      const raw = fs.readFileSync(latestPath, 'utf-8');
      latestSafetySnapshot = JSON.parse(raw);
      return latestSafetySnapshot;
    }
  } catch {}
  return null;
}

// ============================================================
// 3. Restore Engine: POST /api/backup/restore
// ============================================================

export async function restoreDatabaseBackup(options: BackupRestoreOptions): Promise<{
  success: boolean;
  mode: ServerRestoreMode;
  snapshotId: string;
  restoredCounts: Record<string, number>;
  durationMs: number;
  message: string;
  message_en: string;
}> {
  const startTime = Date.now();
  const mode: ServerRestoreMode = options.mode || 'overwrite';
  const pkg = options.package;

  if (!pkg) {
    throw new Error('No backup package payload provided');
  }

  let rawData: Record<string, any> = {};

  if (pkg.encryptedData) {
    if (!options.passphrase || options.passphrase.trim().length === 0) {
      throw new Error('This backup package is encrypted. A decryption passphrase is required.');
    }
    if (!pkg.salt || !pkg.iv) {
      throw new Error('Invalid encrypted package format: salt or iv missing');
    }

    const decryptedStr = decryptPayload(
      pkg.encryptedData,
      pkg.salt,
      pkg.iv,
      options.passphrase.trim()
    );

    if (pkg.metadata?.checksumSha256) {
      const actualChecksum = calculateSha256(decryptedStr);
      if (actualChecksum !== pkg.metadata.checksumSha256) {
        throw new Error('Checksum verification failed: Corrupted backup package or incorrect passphrase.');
      }
    }

    rawData = JSON.parse(decryptedStr);
  } else if (pkg.data) {
    rawData = pkg.data;
  } else {
    rawData = pkg;
  }

  const normalizedData = {
    gallerySettings: rawData.video_gallery_settings || null,
    galleryCategories: Array.isArray(rawData.video_gallery_categories) ? rawData.video_gallery_categories : [],
    galleryItems: Array.isArray(rawData.video_gallery_items) ? rawData.video_gallery_items : [],
    gallerySubscriptions: Array.isArray(rawData.video_category_subscriptions) ? rawData.video_category_subscriptions : [],
    videoAnalyticsEvents: Array.isArray(rawData.video_analytics_events) ? rawData.video_analytics_events : [],
    videoReports: Array.isArray(rawData.video_reports) ? rawData.video_reports : [],
    podcastSettings: rawData.podcast_settings || null,
    podcastCategories: Array.isArray(rawData.podcast_categories) ? rawData.podcast_categories : [],
    podcastItems: Array.isArray(rawData.podcast_items) ? rawData.podcast_items : [],
    podcastLikes: Array.isArray(rawData.podcast_likes) ? rawData.podcast_likes : [],
    podcastAnalyticsEvents: Array.isArray(rawData.podcast_analytics_events) ? rawData.podcast_analytics_events : [],
    users: Array.isArray(rawData.users) ? rawData.users : Array.isArray(rawData.localUsers) ? rawData.localUsers : [],
    userGroups: Array.isArray(rawData.user_groups) ? rawData.user_groups : Array.isArray(rawData.localGroups) ? rawData.localGroups : [],
    accessPolicies: Array.isArray(rawData.access_policies) ? rawData.access_policies : Array.isArray(rawData.accessPolicies) ? rawData.accessPolicies : [],
    adConfig: rawData.ad_config || rawData.activeDirectory || null,
    userSecurityProfiles: Array.isArray(rawData.user_security_profiles) ? rawData.user_security_profiles : [],
    authBlocklist: Array.isArray(rawData.auth_blocklist) ? rawData.auth_blocklist : [],
    approvalRequests: Array.isArray(rawData.action_approval_requests) ? rawData.action_approval_requests : [],
    approvalGrants: Array.isArray(rawData.action_approval_grants) ? rawData.action_approval_grants : [],
    generalSettings: rawData.panel_general_settings || rawData.general_settings || null,
    emailConfig: rawData.email_config || null,
    auditReportSchedule: Array.isArray(rawData.audit_report_schedule)
      ? rawData.audit_report_schedule
      : Array.isArray(rawData.audit_email_reports)
      ? rawData.audit_email_reports
      : [],
    updateChannelConfig: rawData.update_channel_config || null,
    scheduledBackupJobs: Array.isArray(rawData.scheduled_backup_jobs) ? rawData.scheduled_backup_jobs : [],
    logRetentionConfig: rawData.log_retention_config || null,
    sslTlsConfig: rawData.ssl_tls_config || null,
    sslCertificates: Array.isArray(rawData.ssl_certificates) ? rawData.ssl_certificates : [],
    externalApis: Array.isArray(rawData.external_api_integrations) ? rawData.external_api_integrations : [],
    dashboardLayouts: Array.isArray(rawData.user_dashboard_layouts)
      ? rawData.user_dashboard_layouts
      : dashboardLayoutsMapToRows(rawData.user_dashboard_layouts),
    portalAuditLogs: Array.isArray(rawData.portal_audit_logs) ? rawData.portal_audit_logs : [],
    mediaUploadAuditLogs: Array.isArray(rawData.media_upload_audit_logs) ? rawData.media_upload_audit_logs : [],
  };

  // Pre-Restore Safety Snapshot
  const snapshot = await createPreRestoreSafetySnapshot(`Auto Snapshot prior to ${mode} restore`);

  const isPg = await ensurePostgresConnection();
  const pool = getPgPool();

  const restoredCounts = {
    videos: normalizedData.galleryItems.length,
    categories: normalizedData.galleryCategories.length,
    subscriptions: normalizedData.gallerySubscriptions.length,
    podcastEpisodes: normalizedData.podcastItems.length,
    podcastCategories: normalizedData.podcastCategories.length,
    podcastLikes: normalizedData.podcastLikes.length,
    videoAnalyticsEvents: normalizedData.videoAnalyticsEvents.length,
    podcastAnalyticsEvents: normalizedData.podcastAnalyticsEvents.length,
    users: normalizedData.users.length,
    userGroups: normalizedData.userGroups.length,
    accessPolicies: normalizedData.accessPolicies.length,
    securityProfiles: normalizedData.userSecurityProfiles.length,
    authBlocklist: normalizedData.authBlocklist.length,
    approvalRequests: normalizedData.approvalRequests.length,
    approvalGrants: normalizedData.approvalGrants.length,
    sslCertificates: normalizedData.sslCertificates.length,
    externalApis: normalizedData.externalApis.length,
    dashboardLayouts: normalizedData.dashboardLayouts.length,
    videoReports: normalizedData.videoReports.length,
    auditLogs: normalizedData.portalAuditLogs.length,
  };

  const sortParentFirst = (list: any[]) =>
    [...list].sort((a, b) => {
      if (!a?.parent_id && b?.parent_id) return -1;
      if (a?.parent_id && !b?.parent_id) return 1;
      return 0;
    });

  if (isPg && pool) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (mode === 'overwrite') {
        // Safe FK deletion order (children first)
        if (normalizedData.videoAnalyticsEvents.length > 0) {
          await client.query('DELETE FROM video_analytics_events');
        }
        if (normalizedData.gallerySubscriptions.length > 0) {
          await client.query('DELETE FROM video_category_subscriptions');
        }
        if (normalizedData.videoReports.length > 0) {
          await client.query('DELETE FROM video_reports');
        }
        if (normalizedData.galleryItems.length > 0) {
          await client.query('DELETE FROM video_gallery_items');
        }
        if (normalizedData.galleryCategories.length > 0) {
          await client.query('DELETE FROM video_gallery_categories');
        }
        if (normalizedData.podcastAnalyticsEvents.length > 0) {
          await client.query('DELETE FROM podcast_analytics_events');
        }
        if (normalizedData.podcastLikes.length > 0) {
          await client.query('DELETE FROM podcast_likes');
        }
        if (normalizedData.podcastItems.length > 0) {
          await client.query('DELETE FROM podcast_items');
        }
        if (normalizedData.podcastCategories.length > 0) {
          await client.query('DELETE FROM podcast_categories');
        }
        if (normalizedData.accessPolicies.length > 0) {
          await client.query('DELETE FROM access_policies WHERE is_builtin = FALSE');
        }
        if (normalizedData.userGroups.length > 0) {
          await client.query('DELETE FROM user_groups WHERE is_builtin = FALSE');
        }
        if (normalizedData.users.length > 0) {
          await client.query("DELETE FROM users WHERE LOWER(username) != 'admin'");
        }
        if (normalizedData.authBlocklist.length > 0) {
          await client.query('DELETE FROM auth_blocklist');
        }
        if (normalizedData.approvalGrants.length > 0) {
          await client.query('DELETE FROM action_approval_grants');
        }
        if (normalizedData.approvalRequests.length > 0) {
          await client.query('DELETE FROM action_approval_requests');
        }
        if (normalizedData.scheduledBackupJobs.length > 0) {
          await client.query('DELETE FROM scheduled_backup_jobs');
        }
        if (normalizedData.auditReportSchedule.length > 0) {
          await client.query('DELETE FROM audit_report_schedule');
        }
        if (normalizedData.sslCertificates.length > 0) {
          await client.query('DELETE FROM ssl_certificates');
        }
        if (normalizedData.externalApis.length > 0) {
          await client.query('DELETE FROM external_api_integrations');
        }
        if (normalizedData.dashboardLayouts.length > 0) {
          await client.query('DELETE FROM user_dashboard_layouts');
        }
      }

      // 1. Video Gallery Settings
      if (normalizedData.gallerySettings) {
        await client.query(
          `INSERT INTO video_gallery_settings (id, config_data, updated_at, updated_by)
           VALUES ('primary', $1::jsonb, CURRENT_TIMESTAMP, $2)
           ON CONFLICT (id) DO UPDATE SET
             config_data = EXCLUDED.config_data,
             updated_at = CURRENT_TIMESTAMP,
             updated_by = EXCLUDED.updated_by`,
          [JSON.stringify(normalizedData.gallerySettings), options.performedBy?.username || 'admin']
        );
      }

      // 2. Video Gallery Categories (parents first)
      for (const cat of sortParentFirst(normalizedData.galleryCategories)) {
        if (!cat?.id || !cat?.name || !cat?.slug) continue;
        await client.query(
          `INSERT INTO video_gallery_categories (
             id, slug, name, description, owner_department, parent_id, storage_path,
             color, icon, cover_image_url, visibility, allowed_group_ids, allowed_user_ids,
             sort_order, featured_video_id, created_by, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $10, $11, $12::jsonb, $13::jsonb,
             $14, $15, $16, COALESCE($17, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP
           ) ON CONFLICT (id) DO UPDATE SET
             slug = EXCLUDED.slug,
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             owner_department = EXCLUDED.owner_department,
             parent_id = EXCLUDED.parent_id,
             storage_path = EXCLUDED.storage_path,
             color = EXCLUDED.color,
             icon = EXCLUDED.icon,
             cover_image_url = EXCLUDED.cover_image_url,
             visibility = EXCLUDED.visibility,
             allowed_group_ids = EXCLUDED.allowed_group_ids,
             allowed_user_ids = EXCLUDED.allowed_user_ids,
             sort_order = EXCLUDED.sort_order,
             featured_video_id = EXCLUDED.featured_video_id,
             updated_at = CURRENT_TIMESTAMP`,
          [
            cat.id,
            cat.slug,
            cat.name,
            cat.description || '',
            cat.owner_department || '',
            cat.parent_id || null,
            cat.storage_path || '',
            cat.color || 'cobalt',
            cat.icon || 'folder',
            cat.cover_image_url || '',
            cat.visibility || 'public',
            JSON.stringify(cat.allowed_group_ids || []),
            JSON.stringify(cat.allowed_user_ids || []),
            Number(cat.sort_order) || 0,
            cat.featured_video_id || null,
            cat.created_by || 'admin',
            cat.created_at || null,
          ]
        );
      }

      // 3. Video Gallery Items (includes shares/downloads/watch totals)
      for (const v of normalizedData.galleryItems) {
        if (!v?.id || !v?.title) continue;
        await client.query(
          `INSERT INTO video_gallery_items (
             id, title, description, category_id, tags, department, speaker,
             visibility, status, featured, original_filename, stored_filename,
             storage_root, thumbnail_filename, mime_type, extension, size_bytes,
             duration_seconds, width, height, views_count, likes_count,
             shares_count, downloads_count, watch_seconds_total,
             uploaded_by_id, uploaded_by_name, uploaded_by_username,
             allow_download, allow_share, allow_like, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5::jsonb, $6, $7,
             $8, $9, $10, $11, $12,
             $13, $14, $15, $16, $17,
             $18, $19, $20, $21, $22,
             $23, $24, $25,
             $26, $27, $28,
             $29, $30, $31, COALESCE($32, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP
           ) ON CONFLICT (id) DO UPDATE SET
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             category_id = EXCLUDED.category_id,
             tags = EXCLUDED.tags,
             department = EXCLUDED.department,
             speaker = EXCLUDED.speaker,
             visibility = EXCLUDED.visibility,
             status = EXCLUDED.status,
             featured = EXCLUDED.featured,
             original_filename = EXCLUDED.original_filename,
             stored_filename = EXCLUDED.stored_filename,
             storage_root = EXCLUDED.storage_root,
             thumbnail_filename = EXCLUDED.thumbnail_filename,
             mime_type = EXCLUDED.mime_type,
             extension = EXCLUDED.extension,
             size_bytes = EXCLUDED.size_bytes,
             duration_seconds = EXCLUDED.duration_seconds,
             width = EXCLUDED.width,
             height = EXCLUDED.height,
             views_count = EXCLUDED.views_count,
             likes_count = EXCLUDED.likes_count,
             shares_count = EXCLUDED.shares_count,
             downloads_count = EXCLUDED.downloads_count,
             watch_seconds_total = EXCLUDED.watch_seconds_total,
             allow_download = EXCLUDED.allow_download,
             allow_share = EXCLUDED.allow_share,
             allow_like = EXCLUDED.allow_like,
             updated_at = CURRENT_TIMESTAMP`,
          [
            v.id,
            v.title,
            v.description || '',
            v.category_id || null,
            JSON.stringify(v.tags || []),
            v.department || '',
            v.speaker || '',
            v.visibility || 'public',
            v.status || 'published',
            !!v.featured,
            v.original_filename || '',
            v.stored_filename || '',
            v.storage_root || '',
            v.thumbnail_filename || '',
            v.mime_type || 'video/mp4',
            v.extension || 'mp4',
            Number(v.size_bytes) || 0,
            Number(v.duration_seconds) || 0,
            Number(v.width) || 0,
            Number(v.height) || 0,
            Number(v.views_count) || 0,
            Number(v.likes_count) || 0,
            Number(v.shares_count) || 0,
            Number(v.downloads_count) || 0,
            Number(v.watch_seconds_total) || 0,
            v.uploaded_by_id || 'user-admin',
            v.uploaded_by_name || 'Admin',
            v.uploaded_by_username || 'admin',
            v.allow_download !== false,
            v.allow_share !== false,
            v.allow_like !== false,
            v.created_at || null,
          ]
        );
      }

      // 4. Category Push Subscriptions (skip masked entries)
      for (const sub of normalizedData.gallerySubscriptions) {
        if (!sub?.id || !sub?.category_id || !sub?.endpoint) continue;
        if (isMaskedSecret(sub.p256dh) || isMaskedSecret(sub.auth)) continue;
        await client.query(
          `INSERT INTO video_category_subscriptions (id, category_id, endpoint, p256dh, auth, user_agent, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, CURRENT_TIMESTAMP))
           ON CONFLICT (category_id, endpoint) DO NOTHING`,
          [
            sub.id,
            sub.category_id,
            sub.endpoint,
            sub.p256dh || '',
            sub.auth || '',
            sub.user_agent || '',
            sub.created_at || null,
          ]
        ).catch(() => {});
      }

      // 5. Video Analytics Events
      for (const ev of normalizedData.videoAnalyticsEvents) {
        if (!ev?.id || !ev?.video_id || !ev?.event_type) continue;
        await client.query(
          `INSERT INTO video_analytics_events (id, video_id, category_id, event_type, watch_seconds, share_channel, actor_ip, actor_user_id, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9, CURRENT_TIMESTAMP))
           ON CONFLICT (id) DO NOTHING`,
          [
            ev.id,
            ev.video_id,
            ev.category_id || null,
            ev.event_type,
            Number(ev.watch_seconds) || 0,
            ev.share_channel || '',
            ev.actor_ip || '',
            ev.actor_user_id || null,
            ev.created_at || null,
          ]
        ).catch(() => {});
      }

      // 6. Podcast Settings
      if (normalizedData.podcastSettings) {
        await client.query(
          `INSERT INTO podcast_settings (id, config_data, updated_at, updated_by)
           VALUES ('primary', $1::jsonb, CURRENT_TIMESTAMP, $2)
           ON CONFLICT (id) DO UPDATE SET
             config_data = EXCLUDED.config_data,
             updated_at = CURRENT_TIMESTAMP,
             updated_by = EXCLUDED.updated_by`,
          [JSON.stringify(normalizedData.podcastSettings), options.performedBy?.username || 'admin']
        ).catch(() => {});
      }

      // 7. Podcast Categories (parents first)
      for (const pcat of sortParentFirst(normalizedData.podcastCategories)) {
        if (!pcat?.id || !pcat?.name || !pcat?.slug) continue;
        await client.query(
          `INSERT INTO podcast_categories (
             id, slug, name, description, owner_department, parent_id, featured_episode_id,
             visibility, cover_path, sort_order, created_by, created_at, updated_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,
             $8,$9,$10,$11,COALESCE($12, CURRENT_TIMESTAMP),CURRENT_TIMESTAMP
           ) ON CONFLICT (id) DO UPDATE SET
             slug = EXCLUDED.slug,
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             owner_department = EXCLUDED.owner_department,
             parent_id = EXCLUDED.parent_id,
             featured_episode_id = EXCLUDED.featured_episode_id,
             visibility = EXCLUDED.visibility,
             cover_path = EXCLUDED.cover_path,
             sort_order = EXCLUDED.sort_order,
             created_by = COALESCE(EXCLUDED.created_by, 'system'),
             updated_at = CURRENT_TIMESTAMP`,
          [
            pcat.id,
            pcat.slug,
            pcat.name,
            pcat.description || '',
            pcat.owner_department || '',
            pcat.parent_id || null,
            pcat.featured_episode_id || null,
            pcat.visibility || 'public',
            pcat.cover_path || '',
            Number(pcat.sort_order) || 0,
            pcat.created_by || 'system',
            pcat.created_at || null,
          ]
        ).catch(() => {});
      }

      // 8. Podcast Items
      for (const ep of normalizedData.podcastItems) {
        if (!ep?.id || !ep?.title) continue;
        await client.query(
          `INSERT INTO podcast_items (
             id, title, description, host_name, episode_number, season_number, category_id, tags,
             file_path, cover_path, original_filename, file_size, mime_type, extension, duration_seconds,
             status, visibility, featured, allow_download, allow_share,
             plays_count, likes_count, shares_count, downloads_count, listen_seconds_total,
             uploaded_by, uploaded_by_name, uploaded_by_username, created_at, updated_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8::jsonb,
             $9,$10,$11,$12,$13,$14,$15,
             $16,$17,$18,$19,$20,
             $21,$22,$23,$24,$25,
             $26,$27,$28,COALESCE($29, CURRENT_TIMESTAMP),CURRENT_TIMESTAMP
           ) ON CONFLICT (id) DO UPDATE SET
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             host_name = EXCLUDED.host_name,
             episode_number = EXCLUDED.episode_number,
             season_number = EXCLUDED.season_number,
             category_id = EXCLUDED.category_id,
             tags = EXCLUDED.tags,
             file_path = EXCLUDED.file_path,
             cover_path = EXCLUDED.cover_path,
             original_filename = EXCLUDED.original_filename,
             file_size = EXCLUDED.file_size,
             mime_type = EXCLUDED.mime_type,
             extension = EXCLUDED.extension,
             duration_seconds = EXCLUDED.duration_seconds,
             status = EXCLUDED.status,
             visibility = EXCLUDED.visibility,
             featured = EXCLUDED.featured,
             allow_download = EXCLUDED.allow_download,
             allow_share = EXCLUDED.allow_share,
             plays_count = EXCLUDED.plays_count,
             likes_count = EXCLUDED.likes_count,
             shares_count = EXCLUDED.shares_count,
             downloads_count = EXCLUDED.downloads_count,
             listen_seconds_total = EXCLUDED.listen_seconds_total,
             updated_at = CURRENT_TIMESTAMP`,
          [
            ep.id,
            ep.title,
            ep.description || '',
            ep.host_name || '',
            ep.episode_number ?? null,
            ep.season_number ?? null,
            ep.category_id || null,
            JSON.stringify(ep.tags || []),
            ep.file_path || '',
            ep.cover_path || '',
            ep.original_filename || '',
            Number(ep.file_size) || 0,
            ep.mime_type || 'audio/mpeg',
            ep.extension || 'mp3',
            Number(ep.duration_seconds) || 0,
            ep.status || 'published',
            ep.visibility || 'public',
            !!ep.featured,
            ep.allow_download !== false,
            ep.allow_share !== false,
            Number(ep.plays_count) || 0,
            Number(ep.likes_count) || 0,
            Number(ep.shares_count) || 0,
            Number(ep.downloads_count) || 0,
            Number(ep.listen_seconds_total) || 0,
            ep.uploaded_by || '',
            ep.uploaded_by_name || '',
            ep.uploaded_by_username || '',
            ep.created_at || null,
          ]
        ).catch(() => {});
      }

      // 9. Podcast Likes
      for (const like of normalizedData.podcastLikes) {
        if (!like?.episode_id || !like?.actor_key) continue;
        await client.query(
          `INSERT INTO podcast_likes (episode_id, actor_key, created_at)
           VALUES ($1, $2, COALESCE($3, CURRENT_TIMESTAMP))
           ON CONFLICT (episode_id, actor_key) DO NOTHING`,
          [like.episode_id, like.actor_key, like.created_at || null]
        ).catch(() => {});
      }

      // 10. Podcast Analytics Events
      for (const ev of normalizedData.podcastAnalyticsEvents) {
        if (!ev?.id || !ev?.episode_id || !ev?.event_type) continue;
        await client.query(
          `INSERT INTO podcast_analytics_events (id, episode_id, category_id, event_type, listen_seconds, created_at)
           VALUES ($1,$2,$3,$4,$5,COALESCE($6, CURRENT_TIMESTAMP))
           ON CONFLICT (id) DO NOTHING`,
          [
            ev.id,
            ev.episode_id,
            ev.category_id || null,
            ev.event_type,
            Number(ev.listen_seconds) || 0,
            ev.created_at || null,
          ]
        ).catch(() => {});
      }

      // 11. User Groups
      for (const ug of normalizedData.userGroups) {
        if (!ug?.id || !ug?.name) continue;
        await client.query(
          `INSERT INTO user_groups (id, name, description, color, member_user_ids, is_builtin, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             color = EXCLUDED.color,
             member_user_ids = EXCLUDED.member_user_ids,
             is_builtin = EXCLUDED.is_builtin,
             updated_at = CURRENT_TIMESTAMP`,
          [
            ug.id,
            ug.name,
            ug.description || '',
            ug.color || 'indigo',
            JSON.stringify(ug.member_user_ids || []),
            !!ug.is_builtin,
            ug.created_at || null,
          ]
        );
      }

      // 12. Access Policies
      for (const pol of normalizedData.accessPolicies) {
        if (!pol?.id || !pol?.name) continue;
        const policyData = pol.policy_data || pol;
        await client.query(
          `INSERT INTO access_policies (id, name, description, priority, is_builtin, policy_data, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             priority = EXCLUDED.priority,
             is_builtin = EXCLUDED.is_builtin,
             policy_data = EXCLUDED.policy_data,
             updated_at = CURRENT_TIMESTAMP`,
          [
            pol.id,
            pol.name,
            pol.description || '',
            pol.priority || 100,
            !!pol.is_builtin,
            JSON.stringify(policyData),
            pol.created_at || null,
          ]
        );
      }

      // 13. Users (never overwrite existing password hashes with masked placeholders)
      for (const u of normalizedData.users) {
        if (!u?.id || !u?.username) continue;
        const hasValidHash = u.password_hash && !isMaskedSecret(u.password_hash);
        await client.query(
          `INSERT INTO users (
             id, username, password_hash, password_salt, full_name, email, role,
             user_type, status, group_ids, is_builtin, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $10, $11, COALESCE($12, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP
           ) ON CONFLICT (id) DO UPDATE SET
             username = EXCLUDED.username,
             password_hash = CASE WHEN $13 THEN EXCLUDED.password_hash ELSE users.password_hash END,
             password_salt = CASE WHEN $13 THEN EXCLUDED.password_salt ELSE users.password_salt END,
             full_name = EXCLUDED.full_name,
             email = EXCLUDED.email,
             role = EXCLUDED.role,
             user_type = EXCLUDED.user_type,
             status = EXCLUDED.status,
             group_ids = EXCLUDED.group_ids,
             is_builtin = EXCLUDED.is_builtin,
             updated_at = CURRENT_TIMESTAMP`,
          [
            u.id,
            u.username,
            u.password_hash || '[MIGRATED_HASH]',
            u.password_salt || 'salt',
            u.full_name || u.name || '',
            u.email || '',
            u.role || 'Viewer',
            u.user_type || 'local',
            u.status || 'active',
            JSON.stringify(u.group_ids || []),
            !!u.is_builtin,
            u.created_at || null,
            hasValidHash,
          ]
        );
      }

      // 14. User Security Profiles (2FA TOTP & Session Timeout)
      for (const prof of normalizedData.userSecurityProfiles) {
        if (!prof?.user_id || !prof?.username) continue;
        const hasSecret = prof.totp_secret_enc && !isMaskedSecret(prof.totp_secret_enc);
        const hasBackupCodes = Array.isArray(prof.backup_codes_hash) && prof.backup_codes_hash.length > 0;
        await client.query(
          `INSERT INTO user_security_profiles (
             user_id, username, display_title, phone_ext, preferred_2fa_method,
             totp_secret_enc, totp_verified, backup_codes_hash, session_timeout_minutes, updated_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,CURRENT_TIMESTAMP
           ) ON CONFLICT (user_id) DO UPDATE SET
             username = EXCLUDED.username,
             display_title = EXCLUDED.display_title,
             phone_ext = EXCLUDED.phone_ext,
             preferred_2fa_method = EXCLUDED.preferred_2fa_method,
             totp_secret_enc = CASE WHEN $10 THEN EXCLUDED.totp_secret_enc ELSE user_security_profiles.totp_secret_enc END,
             totp_verified = CASE WHEN $10 THEN EXCLUDED.totp_verified ELSE user_security_profiles.totp_verified END,
             backup_codes_hash = CASE WHEN $11 THEN EXCLUDED.backup_codes_hash ELSE user_security_profiles.backup_codes_hash END,
             session_timeout_minutes = EXCLUDED.session_timeout_minutes,
             updated_at = CURRENT_TIMESTAMP`,
          [
            prof.user_id,
            prof.username,
            prof.display_title || null,
            prof.phone_ext || null,
            prof.preferred_2fa_method || 'none',
            hasSecret ? prof.totp_secret_enc : null,
            !!prof.totp_verified,
            JSON.stringify(hasBackupCodes ? prof.backup_codes_hash : []),
            prof.session_timeout_minutes ?? null,
            hasSecret,
            hasBackupCodes,
          ]
        ).catch(() => {});
      }

      // 15. Active Directory Config (preserve existing bindPassword if sanitized)
      if (normalizedData.adConfig) {
        let adToWrite = { ...normalizedData.adConfig };
        if (isMaskedSecret(adToWrite.bindPassword)) {
          const existing = await client.query("SELECT config_data FROM ad_config WHERE id = 'primary' LIMIT 1").catch(() => ({ rows: [] }));
          if (existing.rows[0]?.config_data?.bindPassword) {
            adToWrite.bindPassword = existing.rows[0].config_data.bindPassword;
          }
        }
        await client.query(
          `INSERT INTO ad_config (id, config_data, updated_at)
           VALUES ('primary', $1, CURRENT_TIMESTAMP)
           ON CONFLICT (id) DO UPDATE SET
             config_data = EXCLUDED.config_data,
             updated_at = CURRENT_TIMESTAMP`,
          [JSON.stringify(adToWrite)]
        );
      }

      // 16. Auth Blocklist
      for (const b of normalizedData.authBlocklist) {
        if (!b?.id || !b?.target_type || !b?.target_value) continue;
        await client.query(
          `INSERT INTO auth_blocklist (
             id, target_type, target_value, display_value, reason, blocked_by, blocked_by_role,
             blocked_at, expires_at, is_active, hit_count, last_hit_at,
             unblocked_by, unblocked_at, unblock_reason, created_at, updated_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,
             COALESCE($8, CURRENT_TIMESTAMP),$9,$10,$11,$12,
             $13,$14,$15,COALESCE($16, CURRENT_TIMESTAMP),CURRENT_TIMESTAMP
           ) ON CONFLICT (id) DO UPDATE SET
             reason = EXCLUDED.reason,
             expires_at = EXCLUDED.expires_at,
             is_active = EXCLUDED.is_active,
             unblocked_by = EXCLUDED.unblocked_by,
             unblocked_at = EXCLUDED.unblocked_at,
             unblock_reason = EXCLUDED.unblock_reason,
             updated_at = CURRENT_TIMESTAMP`,
          [
            b.id,
            b.target_type,
            b.target_value,
            b.display_value || b.target_value,
            b.reason || '',
            b.blocked_by || 'admin',
            b.blocked_by_role || 'Administrator',
            b.blocked_at || null,
            b.expires_at || null,
            b.is_active !== false,
            Number(b.hit_count) || 0,
            b.last_hit_at || null,
            b.unblocked_by || null,
            b.unblocked_at || null,
            b.unblock_reason || null,
            b.created_at || null,
          ]
        ).catch(() => {});
      }

      // 17. Action Approval Requests & Grants
      for (const req of normalizedData.approvalRequests) {
        if (!req?.id || !req?.requester_user_id || !req?.requested_action) continue;
        await client.query(
          `INSERT INTO action_approval_requests (
             id, requester_user_id, requester_username, target_entity_type, target_entity_id,
             target_entity_name, requested_action, action_key, policy_id, policy_name,
             current_stage_order, total_stages, stages_json, command_payload_enc, status,
             approver_user_id, approver_username, decision_note, expires_at, created_at, decided_at,
             execution_mode, auto_execute_on_approve, grant_id, execution_output, execution_status
           ) VALUES (
             $1,$2,$3,$4,$5,
             $6,$7,$8,$9,$10,
             $11,$12,$13,$14,$15,
             $16,$17,$18,COALESCE($19, CURRENT_TIMESTAMP),COALESCE($20, CURRENT_TIMESTAMP),$21,
             $22,$23,$24,$25,$26
           ) ON CONFLICT (id) DO NOTHING`,
          [
            req.id,
            req.requester_user_id,
            req.requester_username || '',
            req.target_entity_type || 'system',
            req.target_entity_id || 'global',
            req.target_entity_name || null,
            req.requested_action,
            req.action_key || null,
            req.policy_id || null,
            req.policy_name || null,
            Number(req.current_stage_order) || 1,
            Number(req.total_stages) || 1,
            req.stages_json || null,
            isMaskedSecret(req.command_payload_enc) ? null : req.command_payload_enc || null,
            req.status || 'pending',
            req.approver_user_id || null,
            req.approver_username || null,
            req.decision_note || null,
            req.expires_at || null,
            req.created_at || null,
            req.decided_at || null,
            req.execution_mode || 'jit_session',
            !!req.auto_execute_on_approve,
            req.grant_id || null,
            req.execution_output || null,
            req.execution_status || null,
          ]
        ).catch(() => {});
      }

      for (const g of normalizedData.approvalGrants) {
        if (!g?.id || !g?.approval_id || !g?.requester_user_id) continue;
        await client.query(
          `INSERT INTO action_approval_grants (
             id, approval_id, requester_user_id, requester_username, target_entity_type,
             target_entity_id, target_entity_name, action_key, execution_mode, status,
             granted_by_user_id, granted_by_username, revoked_by_username, revoke_reason,
             granted_at, expires_at, revoked_at, last_used_at, use_count, metadata_json
           ) VALUES (
             $1,$2,$3,$4,$5,
             $6,$7,$8,$9,$10,
             $11,$12,$13,$14,
             COALESCE($15, CURRENT_TIMESTAMP),COALESCE($16, CURRENT_TIMESTAMP),$17,$18,$19,$20
           ) ON CONFLICT (id) DO NOTHING`,
          [
            g.id,
            g.approval_id,
            g.requester_user_id,
            g.requester_username || '',
            g.target_entity_type || 'system',
            g.target_entity_id || 'global',
            g.target_entity_name || null,
            g.action_key || '',
            g.execution_mode || 'jit_session',
            g.status || 'active',
            g.granted_by_user_id || null,
            g.granted_by_username || null,
            g.revoked_by_username || null,
            g.revoke_reason || null,
            g.granted_at || null,
            g.expires_at || null,
            g.revoked_at || null,
            g.last_used_at || null,
            Number(g.use_count) || 0,
            g.metadata_json || null,
          ]
        ).catch(() => {});
      }

      // 18. Panel General Settings
      if (normalizedData.generalSettings) {
        await client.query(
          `INSERT INTO panel_general_settings (id, settings, updated_at, updated_by)
           VALUES ('default', $1, CURRENT_TIMESTAMP, $2)
           ON CONFLICT (id) DO UPDATE SET
             settings = EXCLUDED.settings,
             updated_at = CURRENT_TIMESTAMP,
             updated_by = EXCLUDED.updated_by`,
          [JSON.stringify(normalizedData.generalSettings), options.performedBy?.username || 'admin']
        );
      }

      // 19. Email (SMTP) Config (preserve masked secrets)
      if (normalizedData.emailConfig) {
        let emailToWrite = { ...normalizedData.emailConfig };
        if (
          isMaskedSecret(emailToWrite.password) ||
          isMaskedSecret(emailToWrite.smtpPass) ||
          isMaskedSecret(emailToWrite.authPass)
        ) {
          const existing = await client.query("SELECT config_data FROM email_config WHERE id = 'primary' LIMIT 1").catch(() => ({ rows: [] }));
          const prev = existing.rows[0]?.config_data || {};
          if (isMaskedSecret(emailToWrite.password) && prev.password) emailToWrite.password = prev.password;
          if (isMaskedSecret(emailToWrite.smtpPass) && prev.smtpPass) emailToWrite.smtpPass = prev.smtpPass;
          if (isMaskedSecret(emailToWrite.authPass) && prev.authPass) emailToWrite.authPass = prev.authPass;
        }
        await client.query(
          `INSERT INTO email_config (id, config_data, updated_at, updated_by)
           VALUES ('primary', $1::jsonb, CURRENT_TIMESTAMP, $2)
           ON CONFLICT (id) DO UPDATE SET
             config_data = EXCLUDED.config_data,
             updated_at = CURRENT_TIMESTAMP,
             updated_by = EXCLUDED.updated_by`,
          [JSON.stringify(emailToWrite), options.performedBy?.username || 'admin']
        );
      }

      // 20. Update Channel Config
      if (normalizedData.updateChannelConfig) {
        await client.query(
          `INSERT INTO update_channel_config (id, config_data, updated_at, updated_by)
           VALUES ('primary', $1::jsonb, CURRENT_TIMESTAMP, $2)
           ON CONFLICT (id) DO UPDATE SET
             config_data = EXCLUDED.config_data,
             updated_at = CURRENT_TIMESTAMP,
             updated_by = EXCLUDED.updated_by`,
          [JSON.stringify(normalizedData.updateChannelConfig), options.performedBy?.username || 'admin']
        );
      }

      // 21. Log Retention Config
      if (normalizedData.logRetentionConfig) {
        await client.query(
          `INSERT INTO log_retention_config (id, config_data, updated_at, updated_by)
           VALUES ('primary', $1::jsonb, CURRENT_TIMESTAMP, $2)
           ON CONFLICT (id) DO UPDATE SET
             config_data = EXCLUDED.config_data,
             updated_at = CURRENT_TIMESTAMP,
             updated_by = EXCLUDED.updated_by`,
          [JSON.stringify(normalizedData.logRetentionConfig), options.performedBy?.username || 'admin']
        );
      }

      // 22. Scheduled Backup Jobs (preserve passphrase if sanitized)
      for (const job of normalizedData.scheduledBackupJobs) {
        if (!job?.id || !job?.name) continue;
        const hasPass = job.passphrase && !isMaskedSecret(job.passphrase);
        await client.query(
          `INSERT INTO scheduled_backup_jobs (
             id, name, enabled, schedule_type, run_time, days_of_week, interval_minutes,
             scope, encrypt, passphrase, sanitize, retention_count, retention_days,
             created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6::jsonb, $7,
             $8, $9, $10, $11, $12, $13,
             COALESCE($14, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP
           ) ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             enabled = EXCLUDED.enabled,
             schedule_type = EXCLUDED.schedule_type,
             run_time = EXCLUDED.run_time,
             days_of_week = EXCLUDED.days_of_week,
             interval_minutes = EXCLUDED.interval_minutes,
             scope = EXCLUDED.scope,
             encrypt = EXCLUDED.encrypt,
             passphrase = CASE WHEN $15 THEN EXCLUDED.passphrase ELSE scheduled_backup_jobs.passphrase END,
             sanitize = EXCLUDED.sanitize,
             retention_count = EXCLUDED.retention_count,
             retention_days = EXCLUDED.retention_days,
             updated_at = CURRENT_TIMESTAMP`,
          [
            job.id,
            job.name,
            job.enabled !== false,
            job.schedule_type || 'daily',
            job.run_time || '03:00',
            JSON.stringify(job.days_of_week || [0, 1, 2, 3, 4, 5, 6]),
            Number(job.interval_minutes) || 1440,
            normalizeBackupScope(job.scope),
            !!job.encrypt,
            hasPass ? job.passphrase : '',
            !!job.sanitize,
            Number(job.retention_count) || 10,
            Number(job.retention_days) || 30,
            job.created_at || null,
            hasPass,
          ]
        );
      }

      // 23. Audit Report Schedules
      for (const rep of normalizedData.auditReportSchedule) {
        const repId = rep?.id || `report-${Date.now()}`;
        await client.query(
          `INSERT INTO audit_report_schedule (id, config_data, updated_at, updated_by)
           VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP, $3)
           ON CONFLICT (id) DO UPDATE SET
             config_data = EXCLUDED.config_data,
             updated_at = CURRENT_TIMESTAMP,
             updated_by = EXCLUDED.updated_by`,
          [repId, JSON.stringify(rep), options.performedBy?.username || 'admin']
        );
      }

      // 24. SSL/TLS Config & Certificates
      if (normalizedData.sslTlsConfig) {
        await client.query(
          `INSERT INTO ssl_tls_config (id, config_json, updated_at)
           VALUES ('default', $1::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET config_json = EXCLUDED.config_json, updated_at = NOW()`,
          [JSON.stringify(normalizedData.sslTlsConfig)]
        ).catch(() => {});
      }
      for (const cert of normalizedData.sslCertificates) {
        if (!cert?.id) continue;
        await client.query(
          `INSERT INTO ssl_certificates (id, data, updated_at)
           VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = CURRENT_TIMESTAMP`,
          [cert.id, JSON.stringify(cert.data || cert)]
        ).catch(() => {});
      }

      // 25. External API Integrations (preserve secrets if sanitized)
      for (const api of normalizedData.externalApis) {
        if (!api?.id || !api?.name || !api?.slug) continue;
        const hasSecret = api.encrypted_secret && !isMaskedSecret(api.encrypted_secret);
        const hasOauthSecrets =
          api.encrypted_oauth_secrets &&
          typeof api.encrypted_oauth_secrets === 'object' &&
          Object.keys(api.encrypted_oauth_secrets).length > 0;
        await client.query(
          `INSERT INTO external_api_integrations (
             id, name, slug, provider, base_url, auth_type, header_name, query_param_name,
             username, encrypted_secret, oauth_config, encrypted_oauth_secrets,
             verify_ssl, timeout_ms, enabled, default_headers, health_path, health_method,
             tags, description, login_domain, created_by, updated_by, created_at, updated_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,
             $9,$10,$11::jsonb,$12::jsonb,
             $13,$14,$15,$16::jsonb,$17,$18,
             $19::jsonb,$20,$21,$22,$23,COALESCE($24, CURRENT_TIMESTAMP),CURRENT_TIMESTAMP
           ) ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             slug = EXCLUDED.slug,
             provider = EXCLUDED.provider,
             base_url = EXCLUDED.base_url,
             auth_type = EXCLUDED.auth_type,
             header_name = EXCLUDED.header_name,
             query_param_name = EXCLUDED.query_param_name,
             username = EXCLUDED.username,
             encrypted_secret = CASE WHEN $25 THEN EXCLUDED.encrypted_secret ELSE external_api_integrations.encrypted_secret END,
             oauth_config = EXCLUDED.oauth_config,
             encrypted_oauth_secrets = CASE WHEN $26 THEN EXCLUDED.encrypted_oauth_secrets ELSE external_api_integrations.encrypted_oauth_secrets END,
             verify_ssl = EXCLUDED.verify_ssl,
             timeout_ms = EXCLUDED.timeout_ms,
             enabled = EXCLUDED.enabled,
             default_headers = EXCLUDED.default_headers,
             health_path = EXCLUDED.health_path,
             health_method = EXCLUDED.health_method,
             tags = EXCLUDED.tags,
             description = EXCLUDED.description,
             login_domain = EXCLUDED.login_domain,
             updated_by = EXCLUDED.updated_by,
             updated_at = CURRENT_TIMESTAMP`,
          [
            api.id,
            api.name,
            api.slug,
            api.provider || 'custom_rest',
            api.base_url || '',
            api.auth_type || 'bearer',
            api.header_name || 'Authorization',
            api.query_param_name || '',
            api.username || '',
            hasSecret ? api.encrypted_secret : '',
            JSON.stringify(api.oauth_config || {}),
            JSON.stringify(hasOauthSecrets ? api.encrypted_oauth_secrets : {}),
            api.verify_ssl !== false,
            Number(api.timeout_ms) || 15000,
            api.enabled !== false,
            JSON.stringify(api.default_headers || []),
            api.health_path || '',
            api.health_method || 'GET',
            JSON.stringify(api.tags || []),
            api.description || '',
            api.login_domain || '',
            api.created_by || 'admin',
            options.performedBy?.username || 'admin',
            api.created_at || null,
            hasSecret,
            hasOauthSecrets,
          ]
        ).catch(() => {});
      }

      // 26. User Dashboard Layouts
      for (const row of normalizedData.dashboardLayouts) {
        if (!row?.user_key || !row?.layout) continue;
        await client.query(
          `INSERT INTO user_dashboard_layouts (user_key, layout, updated_at)
           VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
           ON CONFLICT (user_key) DO UPDATE SET layout = EXCLUDED.layout, updated_at = CURRENT_TIMESTAMP`,
          [row.user_key, JSON.stringify(row.layout)]
        ).catch(() => {});
      }

      // 27. Video Reports
      for (const r of normalizedData.videoReports) {
        if (!r?.id || !r?.video_id) continue;
        await client.query(
          `INSERT INTO video_reports (id, video_id, video_title, category_id, category_name, reason, description, reporter_user_id, reporter_username, reporter_name, reporter_ip, status, admin_action, admin_note, reviewed_by, reviewed_at, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,COALESCE($17, CURRENT_TIMESTAMP),COALESCE($18, CURRENT_TIMESTAMP))
           ON CONFLICT (id) DO NOTHING`,
          [
            r.id, r.video_id, r.video_title || '', r.category_id || null, r.category_name || '',
            r.reason || 'other', r.description || '', r.reporter_user_id || null, r.reporter_username || null,
            r.reporter_name || '', r.reporter_ip || '', r.status || 'open', r.admin_action || '',
            r.admin_note || '', r.reviewed_by || null, r.reviewed_at || null,
            r.created_at || null, r.updated_at || null,
          ]
        );
      }

      // 28. Media Upload Activity Audit Logs
      for (const m of (normalizedData as any).mediaUploadAuditLogs || []) {
        if (!m?.id) continue;
        await client.query(
          `INSERT INTO media_upload_audit_logs (
            id, media_type, action, media_id, media_title, category_id, category_name,
            file_name, extension, mime_type, file_size_bytes, status, visibility,
            uploaded_by, user_id, user_role, client_ip, user_agent, browser_label,
            os_label, device_type, timestamp, created_at
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
            COALESCE($22, CURRENT_TIMESTAMP), COALESCE($23, CURRENT_TIMESTAMP)
          ) ON CONFLICT (id) DO NOTHING`,
          [
            m.id,
            m.media_type || m.mediaType || 'video',
            m.action || 'uploaded',
            m.media_id || m.mediaId || '',
            m.media_title || m.mediaTitle || '',
            m.category_id ?? m.categoryId ?? null,
            m.category_name || m.categoryName || '',
            m.file_name || m.fileName || '',
            m.extension || '',
            m.mime_type || m.mimeType || '',
            Math.max(0, Number(m.file_size_bytes ?? m.fileSizeBytes ?? 0) || 0),
            m.status || 'success',
            m.visibility || 'public',
            m.uploaded_by || m.uploadedBy || 'unknown',
            m.user_id ?? m.userId ?? null,
            m.user_role || m.userRole || '',
            m.client_ip || m.clientIp || 'Unknown',
            m.user_agent || m.userAgent || '',
            m.browser_label || m.browserLabel || 'Unknown',
            m.os_label || m.osLabel || 'Unknown',
            m.device_type || m.deviceType || 'unknown',
            m.timestamp || null,
            m.created_at || m.timestamp || null,
          ]
        ).catch(() => {});
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      console.error('[DR Engine] Transaction failed in PostgreSQL, rolled back successfully:', txErr);
      throw txErr;
    } finally {
      client.release();
    }
  }

  // Synchronize fallback store (database_store.json)
  try {
    const currentStore = loadFallbackStore();
    const updatedStore: FallbackStore = { ...currentStore };
    const mergeArraysById = (orig: any[] = [], incoming: any[] = []) => {
      const map = new Map<string, any>();
      for (const item of orig) if (item?.id) map.set(item.id, item);
      for (const item of incoming) if (item?.id) map.set(item.id, { ...(map.get(item.id) || {}), ...item });
      return Array.from(map.values());
    };
    const layoutsMapFromRows = (rows: any[]) => {
      const m: Record<string, any> = {};
      for (const r of rows) if (r?.user_key) m[r.user_key] = r.layout;
      return m;
    };

    if (mode === 'overwrite') {
      if (normalizedData.gallerySettings) updatedStore.video_gallery_settings = normalizedData.gallerySettings;
      if (normalizedData.galleryCategories.length > 0) updatedStore.video_gallery_categories = normalizedData.galleryCategories;
      if (normalizedData.galleryItems.length > 0) updatedStore.video_gallery_items = normalizedData.galleryItems;
      if (normalizedData.gallerySubscriptions.length > 0) updatedStore.video_category_subscriptions = normalizedData.gallerySubscriptions;
      if (normalizedData.users.length > 0) updatedStore.users = normalizedData.users;
      if (normalizedData.userGroups.length > 0) updatedStore.user_groups = normalizedData.userGroups;
      if (normalizedData.accessPolicies.length > 0) updatedStore.access_policies = normalizedData.accessPolicies;
      if (normalizedData.adConfig) updatedStore.ad_config = normalizedData.adConfig;
      if (normalizedData.userSecurityProfiles.length > 0) updatedStore.user_security_profiles = normalizedData.userSecurityProfiles;
      if (normalizedData.authBlocklist.length > 0) updatedStore.auth_blocklist = normalizedData.authBlocklist;
      if (normalizedData.approvalRequests.length > 0) updatedStore.action_approval_requests = normalizedData.approvalRequests;
      if (normalizedData.approvalGrants.length > 0) updatedStore.action_approval_grants = normalizedData.approvalGrants;
      if (normalizedData.generalSettings) updatedStore.general_settings = normalizedData.generalSettings;
      if (normalizedData.emailConfig) updatedStore.email_config = normalizedData.emailConfig;
      if (normalizedData.logRetentionConfig) updatedStore.log_retention_config = normalizedData.logRetentionConfig;
      if (normalizedData.updateChannelConfig) updatedStore.update_channel_config = normalizedData.updateChannelConfig;
      if (normalizedData.scheduledBackupJobs.length > 0) updatedStore.scheduled_backup_jobs = normalizedData.scheduledBackupJobs;
      if (normalizedData.auditReportSchedule.length > 0) updatedStore.audit_email_reports = normalizedData.auditReportSchedule;
      if (normalizedData.sslCertificates.length > 0) updatedStore.ssl_certificates = normalizedData.sslCertificates;
      if (normalizedData.externalApis.length > 0) updatedStore.external_api_integrations = normalizedData.externalApis;
      if (normalizedData.dashboardLayouts.length > 0) updatedStore.user_dashboard_layouts = layoutsMapFromRows(normalizedData.dashboardLayouts);
    } else {
      if (normalizedData.gallerySettings) updatedStore.video_gallery_settings = { ...(updatedStore.video_gallery_settings || {}), ...normalizedData.gallerySettings };
      updatedStore.video_gallery_categories = mergeArraysById(updatedStore.video_gallery_categories, normalizedData.galleryCategories);
      updatedStore.video_gallery_items = mergeArraysById(updatedStore.video_gallery_items, normalizedData.galleryItems);
      updatedStore.video_category_subscriptions = mergeArraysById(updatedStore.video_category_subscriptions, normalizedData.gallerySubscriptions);
      updatedStore.users = mergeArraysById(updatedStore.users, normalizedData.users);
      updatedStore.user_groups = mergeArraysById(updatedStore.user_groups, normalizedData.userGroups);
      updatedStore.access_policies = mergeArraysById(updatedStore.access_policies, normalizedData.accessPolicies);
      if (normalizedData.adConfig) updatedStore.ad_config = { ...(updatedStore.ad_config || {}), ...normalizedData.adConfig };
      if (normalizedData.userSecurityProfiles.length > 0) {
        const map = new Map<string, any>();
        for (const p of updatedStore.user_security_profiles || []) if (p?.user_id) map.set(p.user_id, p);
        for (const p of normalizedData.userSecurityProfiles) if (p?.user_id) map.set(p.user_id, { ...(map.get(p.user_id) || {}), ...p });
        updatedStore.user_security_profiles = Array.from(map.values());
      }
      updatedStore.auth_blocklist = mergeArraysById(updatedStore.auth_blocklist, normalizedData.authBlocklist);
      updatedStore.action_approval_requests = mergeArraysById(updatedStore.action_approval_requests, normalizedData.approvalRequests);
      updatedStore.action_approval_grants = mergeArraysById(updatedStore.action_approval_grants, normalizedData.approvalGrants);
      if (normalizedData.generalSettings) updatedStore.general_settings = { ...(updatedStore.general_settings || {}), ...normalizedData.generalSettings };
      if (normalizedData.emailConfig) updatedStore.email_config = { ...(updatedStore.email_config || {}), ...normalizedData.emailConfig };
      if (normalizedData.logRetentionConfig) updatedStore.log_retention_config = { ...(updatedStore.log_retention_config || {}), ...normalizedData.logRetentionConfig };
      if (normalizedData.updateChannelConfig) updatedStore.update_channel_config = { ...(updatedStore.update_channel_config || {}), ...normalizedData.updateChannelConfig } as any;
      updatedStore.scheduled_backup_jobs = mergeArraysById(updatedStore.scheduled_backup_jobs, normalizedData.scheduledBackupJobs);
      updatedStore.audit_email_reports = mergeArraysById(updatedStore.audit_email_reports, normalizedData.auditReportSchedule);
      updatedStore.ssl_certificates = mergeArraysById(updatedStore.ssl_certificates, normalizedData.sslCertificates);
      updatedStore.external_api_integrations = mergeArraysById(updatedStore.external_api_integrations, normalizedData.externalApis);
      if (normalizedData.dashboardLayouts.length > 0) {
        updatedStore.user_dashboard_layouts = {
          ...(updatedStore.user_dashboard_layouts || {}),
          ...layoutsMapFromRows(normalizedData.dashboardLayouts),
        };
      }
    }

    saveFallbackStore(updatedStore);
  } catch (storeErr) {
    console.warn('[DR Engine] Warning updating fallback store:', storeErr);
  }

  // Synchronize standalone Video Gallery JSON store when present or when non-PG mode is active
  if (
    !isPg ||
    normalizedData.gallerySettings ||
    normalizedData.galleryCategories.length > 0 ||
    normalizedData.galleryItems.length > 0 ||
    normalizedData.videoReports.length > 0 ||
    normalizedData.videoAnalyticsEvents.length > 0
  ) {
    try {
      const existingGallery = readJsonFileSafe<any>(VIDEO_GALLERY_STORE_FILE) || {};
      const mergeById = (orig: any[] = [], incoming: any[] = []) => {
        const map = new Map<string, any>();
        for (const item of orig) if (item?.id) map.set(item.id, item);
        for (const item of incoming) if (item?.id) map.set(item.id, { ...(map.get(item.id) || {}), ...item });
        return Array.from(map.values());
      };
      const nextGallery = {
        ...existingGallery,
        settings: normalizedData.gallerySettings
          ? mode === 'overwrite'
            ? normalizedData.gallerySettings
            : { ...(existingGallery.settings || {}), ...normalizedData.gallerySettings }
          : existingGallery.settings,
        categories:
          normalizedData.galleryCategories.length > 0
            ? mode === 'overwrite'
              ? normalizedData.galleryCategories
              : mergeById(existingGallery.categories, normalizedData.galleryCategories)
            : existingGallery.categories || [],
        videos:
          normalizedData.galleryItems.length > 0
            ? mode === 'overwrite'
              ? normalizedData.galleryItems
              : mergeById(existingGallery.videos, normalizedData.galleryItems)
            : existingGallery.videos || [],
        subscriptions:
          normalizedData.gallerySubscriptions.length > 0
            ? mode === 'overwrite'
              ? normalizedData.gallerySubscriptions.filter((s) => !isMaskedSecret(s.p256dh) && !isMaskedSecret(s.auth))
              : mergeById(
                  existingGallery.subscriptions,
                  normalizedData.gallerySubscriptions.filter((s) => !isMaskedSecret(s.p256dh) && !isMaskedSecret(s.auth))
                )
            : existingGallery.subscriptions || [],
        reports:
          normalizedData.videoReports.length > 0
            ? mode === 'overwrite'
              ? normalizedData.videoReports
              : mergeById(existingGallery.reports, normalizedData.videoReports)
            : existingGallery.reports || [],
        analyticsEvents:
          normalizedData.videoAnalyticsEvents.length > 0
            ? mode === 'overwrite'
              ? normalizedData.videoAnalyticsEvents
              : mergeById(existingGallery.analyticsEvents, normalizedData.videoAnalyticsEvents)
            : existingGallery.analyticsEvents || [],
      };
      if (!isPg || fs.existsSync(VIDEO_GALLERY_STORE_FILE)) {
        writeJsonFileAtomic(VIDEO_GALLERY_STORE_FILE, nextGallery);
      }
    } catch (gErr) {
      console.warn('[DR Engine] Warning updating video_gallery_store.json:', gErr);
    }
  }

  // Synchronize standalone Podcast JSON store when present or when non-PG mode is active
  if (
    !isPg ||
    normalizedData.podcastSettings ||
    normalizedData.podcastCategories.length > 0 ||
    normalizedData.podcastItems.length > 0 ||
    normalizedData.podcastLikes.length > 0 ||
    normalizedData.podcastAnalyticsEvents.length > 0
  ) {
    try {
      const existingPodcast = readJsonFileSafe<any>(PODCAST_STORE_FILE) || {};
      const mergeById = (orig: any[] = [], incoming: any[] = []) => {
        const map = new Map<string, any>();
        for (const item of orig) if (item?.id) map.set(item.id, item);
        for (const item of incoming) if (item?.id) map.set(item.id, { ...(map.get(item.id) || {}), ...item });
        return Array.from(map.values());
      };
      const likesMap: Record<string, string[]> =
        mode === 'overwrite' ? {} : { ...(existingPodcast.likesByEpisode || {}) };
      for (const like of normalizedData.podcastLikes) {
        if (!like?.episode_id || !like?.actor_key) continue;
        const set = new Set<string>(Array.isArray(likesMap[like.episode_id]) ? likesMap[like.episode_id] : []);
        set.add(String(like.actor_key));
        likesMap[like.episode_id] = Array.from(set);
      }
      const nextPodcast = {
        ...existingPodcast,
        settings: normalizedData.podcastSettings
          ? mode === 'overwrite'
            ? normalizedData.podcastSettings
            : { ...(existingPodcast.settings || {}), ...normalizedData.podcastSettings }
          : existingPodcast.settings,
        categories:
          normalizedData.podcastCategories.length > 0
            ? mode === 'overwrite'
              ? normalizedData.podcastCategories
              : mergeById(existingPodcast.categories, normalizedData.podcastCategories)
            : existingPodcast.categories || [],
        episodes:
          normalizedData.podcastItems.length > 0
            ? mode === 'overwrite'
              ? normalizedData.podcastItems
              : mergeById(existingPodcast.episodes, normalizedData.podcastItems)
            : existingPodcast.episodes || [],
        likesByEpisode: normalizedData.podcastLikes.length > 0 ? likesMap : existingPodcast.likesByEpisode || {},
        analyticsEvents:
          normalizedData.podcastAnalyticsEvents.length > 0
            ? mode === 'overwrite'
              ? normalizedData.podcastAnalyticsEvents
              : mergeById(existingPodcast.analyticsEvents, normalizedData.podcastAnalyticsEvents)
            : existingPodcast.analyticsEvents || [],
      };
      if (!isPg || fs.existsSync(PODCAST_STORE_FILE)) {
        writeJsonFileAtomic(PODCAST_STORE_FILE, nextPodcast);
      }
    } catch (pErr) {
      console.warn('[DR Engine] Warning updating podcast_store.json:', pErr);
    }
  }

  const durationMs = Date.now() - startTime;

  await addAuditLog({
    user_name: options.performedBy?.username || 'admin',
    action: 'BACKUP_RESTORE',
    category: 'disaster_recovery',
    target: `Mode: ${mode} (Snapshot: ${snapshot.id})`,
    status: 'success',
    details: `Restored ${mode} DR package in ${durationMs}ms. Restored: ${restoredCounts.videos} videos, ${restoredCounts.podcastEpisodes} podcasts, ${restoredCounts.categories} video categories, ${restoredCounts.users} users, ${restoredCounts.accessPolicies} policies.`,
    ip_address: options.performedBy?.ip || '127.0.0.1',
    user_agent: options.performedBy?.userAgent || 'VideoGallery-DR-Engine',
  }).catch(() => {});

  const message = `عملیات بازگردانی (${mode === 'overwrite' ? 'جایگزینی کامل' : 'ادغام هوشمند'}) با موفقیت انجام شد. اسنپ‌شات ایمنی پیش از بازگردانی: ${snapshot.id}`;
  const message_en = `Disaster recovery restore (${mode === 'overwrite' ? 'Full Overwrite' : 'Smart Merge'}) executed successfully. Pre-restore safety snapshot: ${snapshot.id}`;

  return {
    success: true,
    mode,
    snapshotId: snapshot.id,
    restoredCounts,
    durationMs,
    message,
    message_en,
  };
}

// ============================================================
// 4. Rollback to Safety Snapshot
// ============================================================

export async function rollbackSafetySnapshot(snapshotId?: string): Promise<{
  success: boolean;
  message: string;
  message_en: string;
}> {
  let targetSnapshot: SafetySnapshot | null = null;

  if (snapshotId) {
    const cleanId = path.basename(snapshotId);
    const specificPath = path.join(SNAPSHOT_DIR, `${cleanId}.json`);
    if (fs.existsSync(specificPath)) {
      targetSnapshot = JSON.parse(fs.readFileSync(specificPath, 'utf-8'));
    }
  }

  if (!targetSnapshot) {
    targetSnapshot = getLatestSafetySnapshot();
  }

  if (!targetSnapshot || !targetSnapshot.store) {
    throw new Error('No valid safety snapshot found for rollback.');
  }

  await restoreDatabaseBackup({
    package: {
      format: 'videogallery-backup-v3',
      metadata: { scope: 'full' },
      data: targetSnapshot.store,
    },
    mode: 'overwrite',
    performedBy: { username: 'admin', role: 'Super Administrator' },
  });

  return {
    success: true,
    message: `سامانه با موفقیت به نقطه بازیابی ${targetSnapshot.id} (${new Date(targetSnapshot.timestamp).toLocaleString('fa-IR')}) بازگردانده شد.`,
    message_en: `System successfully rolled back to safety checkpoint ${targetSnapshot.id} (${targetSnapshot.timestamp}).`,
  };
}

// ============================================================
// 5. DR Status
// ============================================================

export async function getDisasterRecoveryStatus(): Promise<{
  engine: string;
  isPostgresReady: boolean;
  tablesCount: number;
  recordsCount: Record<string, number>;
  mediaStorageSummary: MediaStorageSummary;
  latestSnapshot: {
    id: string;
    timestamp: string;
    reason: string;
    counts: Record<string, number>;
  } | null;
}> {
  const isPg = isPostgresConnected();
  const fullData = await fetchFullDatabaseDataset();
  const snap = getLatestSafetySnapshot();
  const recordsCount = computeDatasetCounts(fullData);
  const mediaStorageSummary = getMediaStorageSummary(
    fullData.video_gallery_settings,
    fullData.podcast_settings
  );

  return {
    engine: isPg ? 'postgresql' : 'fallback_json',
    isPostgresReady: isPg,
    tablesCount: Object.keys(recordsCount).length,
    recordsCount,
    mediaStorageSummary,
    latestSnapshot: snap
      ? {
          id: snap.id,
          timestamp: snap.timestamp,
          reason: snap.reason,
          counts: snap.counts,
        }
      : null,
  };
}
