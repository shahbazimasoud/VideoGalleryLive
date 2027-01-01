import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import http from 'http';
import zlib from 'zlib';
import { exec } from 'child_process';
import { createServer as createViteServer } from 'vite';

const getCurrentDir = () => {
  if (typeof __dirname !== 'undefined') return __dirname;
  return process.cwd();
};

const currentDir = getCurrentDir();
const projectRoot = path.basename(currentDir) === 'dist' ? path.resolve(currentDir, '..') : currentDir;

for (const envPath of [
  path.resolve(projectRoot, '.env'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(currentDir, '.env'),
  '/opt/basepanel/.env',
]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}
dotenv.config();

import { initDatabase, findUserById, findUserByUsername, getEffectivePolicyForUser } from './server/db';
import { verifyToken } from './server/auth';
import { apiRouter } from './server/routes';
import { profileRouter } from './server/profileRoutes';
import { initPanelSessionsService } from './server/panelSessionService';
import { approvalRouter } from './server/approvalRoutes';
import { startApprovalJitExpiryDaemon } from './server/approvalService';
import { startBackupSchedulerDaemon } from './server/backupScheduler';
import { startAuditReportSchedulerDaemon } from './server/auditReportScheduler';
import { startLogRetentionDaemon } from './server/logRetentionDaemon';
import { externalApiRouter } from './server/externalApiRoutes';
import { galleryRouter } from './server/galleryRoutes';
import { initVideoGallery } from './server/galleryService';
import { podcastRouter } from './server/podcastRoutes';
import { initPodcastGallery } from './server/podcastService';
import { liveRouter } from './server/liveRoutes';
import { initLiveStreams, startLiveReminderScheduler } from './server/liveService';
import { attachLiveWebSocketServer } from './server/liveWsHub';
import { initServerTime } from './server/serverTimeManager';
import {
  buildGitAuthExtraHeader,
  fetchRemoteReleaseMetadata,
  getUpdateChannelStatusDto,
  importUpdateKeyFile,
  reverifyActiveUpdateChannel,
  clearUpdateChannelConfig,
  resolveActiveUpdateChannel,
  sanitizeUpdateText,
} from './server/updateChannelConfig';
import { renderStandaloneErrorHtml, SUPPORTED_ERROR_CODES, SupportedErrorCode } from './server/errorPagesHtml';
import { APP_VERSION, RELEASE_HISTORY } from './src/version';
import {
  getSslStatusPayload,
  inspectCertificateBundle,
  applySslConfiguration,
  disableSslConfiguration,
  testLiveTlsEndpoint,
} from './server/sslManager';

function getPort(): number {
  if (process.env.APP_PORT) {
    const val = parseInt(process.env.APP_PORT, 10);
    if (!Number.isNaN(val) && val > 0) return val;
  }
  if (process.env.FRONTEND_PORT) {
    const val = parseInt(process.env.FRONTEND_PORT, 10);
    if (!Number.isNaN(val) && val > 0) return val;
  }
  if (process.env.PORT && process.env.PORT !== '8080') {
    const val = parseInt(process.env.PORT, 10);
    if (!Number.isNaN(val) && val > 0) return val;
  }
  return 3000;
}

const PORT = getPort();
const HOST = process.env.HOST || '0.0.0.0';
const GITHUB_REPO = process.env.GITHUB_REPO || 'shahbazimasoud/VideoGalleryLive';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const GZIP_MIN_BYTES = 1024;

function executeShell(command: string, cwd: string, timeoutMs = 120000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    exec(command, { cwd, timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(err);
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function parseErrorCode(code: string): SupportedErrorCode | null {
  const num = parseInt(code, 10);
  return (SUPPORTED_ERROR_CODES as number[]).includes(num) ? (num as SupportedErrorCode) : null;
}

async function resolveSuperAdmin(req: Request): Promise<any | null> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;
  const decoded = verifyToken(token);
  if (!decoded) return null;
  const user =
    (decoded.userId ? await findUserById(decoded.userId) : null) ||
    (decoded.username ? await findUserByUsername(decoded.username) : null);
  if (!user) return null;
  const policy = await getEffectivePolicyForUser(user).catch(() => null);
  const roleLow = String(user.role || '').toLowerCase();
  const isSuper =
    roleLow === 'super_admin' ||
    roleLow === 'super administrator' ||
    user.id === 'user-admin' ||
    user.isSuperAdmin === true ||
    user.is_builtin === true ||
    policy?.isSuperAdmin === true ||
    String(user.username || '').toLowerCase() === String(process.env.ADMIN_USERNAME || 'admin').toLowerCase();
  return isSuper ? user : null;
}

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      app: 'BasePanel',
      version: APP_VERSION,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Update channel endpoints
  app.get('/api/system/update-channel/status', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const status = await getUpdateChannelStatusDto(projectRoot);
      return res.json({ success: true, ...status });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to read update channel status' });
    }
  });

  app.post('/api/system/update-channel/upload', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const rawContent = String(req.body?.content || req.body?.rawContent || req.body?.fileContent || '');
      const result = await importUpdateKeyFile({
        projectRoot,
        content: rawContent,
        filename: req.body?.fileName || req.body?.filename,
        updatedBy: admin.username || admin.email || 'super_admin',
      });
      if (!result.ok) {
        return res.status(result.statusCode || 400).json({
          success: false,
          error: result.errorEn || 'Failed to validate update key file',
          errorFa: result.errorFa || 'اعتبارسنجی فایل کلید به‌روزرسانی ناموفق بود.',
        });
      }
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Failed to save update channel bundle' });
    }
  });

  app.post('/api/system/update-channel/verify', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const result = await reverifyActiveUpdateChannel(
        projectRoot,
        admin.username || admin.email || 'super_admin'
      );
      if (!result.ok) {
        return res.status(401).json({
          success: false,
          status: result.status,
          error: result.errorEn || 'Verification failed',
          errorFa: result.errorFa || 'اعتبارسنجی کانال به‌روزرسانی ناموفق بود.',
        });
      }
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Verification failed' });
    }
  });

  app.delete('/api/system/update-channel', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const status = await clearUpdateChannelConfig(projectRoot);
      return res.json({ success: true, ...status });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to clear update channel' });
    }
  });

  app.get('/api/system/releases', (_req: Request, res: Response) => {
    res.json({
      success: true,
      currentVersion: APP_VERSION,
      releases: RELEASE_HISTORY,
    });
  });

  app.get('/api/system/check-update', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    const checkedAt = new Date().toISOString();
    try {
      const channel = await resolveActiveUpdateChannel(projectRoot);
      const effectiveChannel = {
        ...channel,
        branch: channel.branch || GITHUB_BRANCH,
      };
      const meta = await fetchRemoteReleaseMetadata(effectiveChannel);

      if (meta.authRequired) {
        return res.json({
          success: true,
          currentVersion: APP_VERSION,
          latestVersion: APP_VERSION,
          hasUpdate: false,
          releaseNote: null,
          requiresKey: true,
          keyConfigured: effectiveChannel.configured,
          keyFingerprint: effectiveChannel.keyFingerprint,
          error: meta.errorEn,
          errorFa: meta.errorFa,
          checkedAt,
        });
      }

      if (!meta.ok) {
        return res.status(502).json({
          success: false,
          currentVersion: APP_VERSION,
          latestVersion: APP_VERSION,
          hasUpdate: false,
          releaseNote: null,
          keyConfigured: effectiveChannel.configured,
          keyFingerprint: effectiveChannel.keyFingerprint,
          error: meta.errorEn || 'Failed to check release server.',
          errorFa: meta.errorFa || 'بررسی سرور به‌روزرسانی ناموفق بود.',
          checkedAt,
        });
      }

      let localCommitSha: string | null = null;
      try {
        const gitRes = await executeShell('git rev-parse HEAD', projectRoot, 5000);
        const sha = gitRes.stdout.trim();
        if (/^[0-9a-f]{7,40}$/i.test(sha)) localCommitSha = sha;
      } catch {
        localCommitSha = null;
      }

      const remoteVersion = meta.latestVersion || APP_VERSION;
      const hasVersionUpdate = compareSemver(remoteVersion, APP_VERSION) > 0;
      const hasCommitUpdate = Boolean(
        meta.remoteCommitSha && localCommitSha && meta.remoteCommitSha !== localCommitSha
      );
      const hasUpdate = hasVersionUpdate || hasCommitUpdate;

      const shortRemote = meta.remoteCommitSha ? meta.remoteCommitSha.slice(0, 7) : null;
      const commitSummary = meta.commitMessage ? sanitizeUpdateText(meta.commitMessage, [effectiveChannel.token]) : null;
      const releaseNote = meta.releaseNote
        ? {
            ...meta.releaseNote,
            title:
              hasCommitUpdate && !hasVersionUpdate && commitSummary
                ? `به‌روزرسانی جدید (${shortRemote}): ${commitSummary}`
                : meta.releaseNote.title,
            title_en:
              hasCommitUpdate && !hasVersionUpdate && commitSummary
                ? `New update (${shortRemote}): ${commitSummary}`
                : meta.releaseNote.title_en,
            changes:
              hasCommitUpdate && !hasVersionUpdate && commitSummary
                ? [commitSummary, ...(Array.isArray(meta.releaseNote.changes) ? meta.releaseNote.changes : [])].slice(0, 6)
                : meta.releaseNote.changes,
            changes_en:
              hasCommitUpdate && !hasVersionUpdate && commitSummary
                ? [commitSummary, ...(Array.isArray(meta.releaseNote.changes_en) ? meta.releaseNote.changes_en : [])].slice(0, 6)
                : meta.releaseNote.changes_en,
          }
        : hasUpdate && commitSummary
        ? {
            version: remoteVersion,
            releaseDate: checkedAt.split('T')[0],
            type: hasVersionUpdate ? 'minor' : 'patch',
            title: `به‌روزرسانی جدید${shortRemote ? ` (${shortRemote})` : ''}`,
            title_en: `New update${shortRemote ? ` (${shortRemote})` : ''}`,
            changes: [commitSummary],
            changes_en: [commitSummary],
          }
        : null;

      return res.json({
        success: true,
        currentVersion: APP_VERSION,
        latestVersion: remoteVersion,
        hasUpdate,
        hasVersionUpdate,
        hasCommitUpdate,
        localCommitSha: localCommitSha ? localCommitSha.slice(0, 7) : null,
        remoteCommitSha: shortRemote,
        branch: effectiveChannel.branch,
        releaseNote,
        keyConfigured: effectiveChannel.configured,
        keyFingerprint: effectiveChannel.keyFingerprint,
        checkedAt,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        currentVersion: APP_VERSION,
        latestVersion: APP_VERSION,
        hasUpdate: false,
        releaseNote: null,
        error: sanitizeUpdateText(err?.message || 'Update check failed'),
        checkedAt,
      });
    }
  });

  app.post('/api/system/perform-update', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    const logs: string[] = [];
    const isClean = req.body?.clean === true;
    const channel = await resolveActiveUpdateChannel(projectRoot);
    const branch = String(channel.branch || GITHUB_BRANCH || 'main').trim();
    const secrets = [channel.token];

    try {
      if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.includes('..') || branch.startsWith('-')) {
        return res.status(400).json({
          success: false,
          logs,
          error: 'Invalid branch configuration.',
          errorFa: 'نام شاخه (branch) تنظیم‌شده نامعتبر است.',
        });
      }

      let safeRemoteUrl = channel.cleanHttpsUrl || `https://github.com/${GITHUB_REPO}.git`;
      if (!/^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?$/i.test(safeRemoteUrl)) {
        safeRemoteUrl = `https://github.com/${GITHUB_REPO}.git`;
      }

      const authArg = channel.token
        ? `-c http.extraHeader="${buildGitAuthExtraHeader(channel.token)}"`
        : '';

      logs.push(`[Phase 1/5] Connecting to release channel (branch: ${branch})...`);
      const beforeHead = (await executeShell('git rev-parse --short HEAD', projectRoot, 10000).catch(() => ({ stdout: '' }))).stdout.trim();

      logs.push(`[Phase 2/5] Fetching latest commits from branch '${branch}'...`);
      await executeShell(`git ${authArg} fetch --prune "${safeRemoteUrl}" "${branch}"`, projectRoot, 90000);
      await executeShell('git merge --ff-only FETCH_HEAD', projectRoot, 60000);

      const afterHead = (await executeShell('git rev-parse --short HEAD', projectRoot, 10000).catch(() => ({ stdout: '' }))).stdout.trim();
      logs.push(
        beforeHead && afterHead && beforeHead !== afterHead
          ? `Repository updated: ${beforeHead} -> ${afterHead}`
          : `Repository is up to date (${afterHead || beforeHead || 'HEAD'}).`
      );

      logs.push('[Phase 3/5] Installing Node.js dependencies...');
      await executeShell(
        'NODE_OPTIONS="--dns-result-order=ipv4first" npm install --no-audit --no-fund --prefer-offline --progress=false --maxsockets=6 --fetch-retries=3 --fetch-retry-mintimeout=3000 --fetch-retry-maxtimeout=15000 --fetch-timeout=60000',
        projectRoot,
        300000
      );

      if (isClean) {
        logs.push('[Phase 4/5] Cleaning previous build output (dist/)...');
        fs.rmSync(path.join(projectRoot, 'dist'), { recursive: true, force: true });
      } else {
        logs.push('[Phase 4/5] Preparing production build...');
      }

      logs.push('[Phase 5/5] Building production frontend & backend bundles...');
      await executeShell('npm run build', projectRoot, 180000);

      const runningUnderSystemd = isProd && Boolean(process.env.INVOCATION_ID);
      logs.push(
        runningUnderSystemd
          ? 'Build complete. Restarting panel service automatically...'
          : 'Build complete. Restart the panel service to apply changes.'
      );

      res.json({
        success: true,
        logs: logs.map((l) => sanitizeUpdateText(l, secrets)),
        previousCommit: beforeHead || null,
        currentCommit: afterHead || null,
        branch,
        message: runningUnderSystemd
          ? 'Update completed. Panel service is restarting now.'
          : 'Update completed. Restart panel service to apply.',
      });

      if (runningUnderSystemd) {
        setTimeout(() => {
          process.exit(0);
        }, 1500);
      }
      return;
    } catch (err: any) {
      const cleanErr = sanitizeUpdateText(err?.stderr || err?.message || 'Update failed', secrets);
      const isDiverged = /not possible to fast-forward|diverg|would be overwritten/i.test(cleanErr);
      logs.push(`[ERROR] ${cleanErr}`);
      return res.status(500).json({
        success: false,
        logs: logs.map((l) => sanitizeUpdateText(l, secrets)),
        error: isDiverged
          ? 'Local repository changes conflict with upstream updates. Please resolve local git changes before updating.'
          : cleanErr,
        errorFa: isDiverged
          ? 'تغییرات محلی روی سرور با نسخه جدید مخزن تداخل دارد. لطفاً ابتدا وضعیت git سرور را بررسی کنید.'
          : `عملیات به‌روزرسانی ناموفق بود: ${cleanErr}`,
      });
    }
  });

  // SSL/TLS Certificate & Access Port Management (Super Admin only)
  app.get('/api/system/ssl/status', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const status = await getSslStatusPayload(projectRoot);
      return res.json({ success: true, ...status });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to read SSL status' });
    }
  });

  app.post('/api/system/ssl/inspect', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const result = inspectCertificateBundle({
        certPem: String(req.body?.certPem || ''),
        privateKeyPem: String(req.body?.privateKeyPem || ''),
        chainPem: String(req.body?.chainPem || ''),
        domain: String(req.body?.domain || ''),
      });
      return res.json({ success: true, inspection: result });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Certificate inspection failed' });
    }
  });

  app.post('/api/system/ssl/apply', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const result = await applySslConfiguration({
        projectRoot,
        actor: admin.username || admin.email || 'super_admin',
        domain: String(req.body?.domain || ''),
        publicPort: Number(req.body?.publicPort ?? 443),
        httpRedirectPort: req.body?.httpRedirectPort !== undefined ? Number(req.body.httpRedirectPort) : 80,
        enableHttpRedirect: req.body?.enableHttpRedirect !== false,
        enableHsts: req.body?.enableHsts !== false,
        enableSsl: req.body?.enableSsl !== false,
        certPem: typeof req.body?.certPem === 'string' ? req.body.certPem : '',
        privateKeyPem: typeof req.body?.privateKeyPem === 'string' ? req.body.privateKeyPem : '',
        chainPem: typeof req.body?.chainPem === 'string' ? req.body.chainPem : '',
        updateInternalPort: req.body?.updateInternalPort === true,
        newInternalPort: req.body?.newInternalPort !== undefined ? Number(req.body.newInternalPort) : undefined,
      });
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json({
        success: result.ok,
        mode: result.mode,
        steps: result.steps,
        inspection: result.inspection,
        error: result.error,
        errorFa: result.errorFa,
        ...result.status,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to apply SSL configuration' });
    }
  });

  app.post('/api/system/ssl/test', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const host = String(req.body?.host || req.body?.domain || '');
      const port = Number(req.body?.port ?? 443);
      const result = await testLiveTlsEndpoint(host, port);
      return res.json({ success: true, result });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'TLS test failed' });
    }
  });

  app.get('/api/system/ssl/nginx-config', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const status = await getSslStatusPayload(projectRoot);
      if (String(req.query.download || '') === '1') {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="videogallery.nginx.conf"');
        return res.send(status.nginxConfig);
      }
      return res.json({
        success: true,
        nginxConfig: status.nginxConfig,
        manualCommand: status.manualCommand,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to generate Nginx config' });
    }
  });

  app.post('/api/system/ssl/disable', async (req: Request, res: Response) => {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return res.status(403).json({ success: false, error: 'Super Admin required' });
    try {
      const result = await disableSslConfiguration({
        projectRoot,
        actor: admin.username || admin.email || 'super_admin',
        deleteFiles: req.body?.deleteFiles === true,
      });
      return res.json({
        success: result.ok,
        steps: result.steps,
        ...result.status,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to disable SSL' });
    }
  });

  // Mount core routers
  app.use('/api', profileRouter);
  app.use('/api', approvalRouter);
  app.use('/api', externalApiRouter);
  app.use('/api', galleryRouter);
  app.use('/api', podcastRouter);
  app.use('/api', liveRouter);
  app.use('/api', apiRouter);

  // Unknown API route handler
  app.use('/api', (req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    });
  });

  // Custom error pages preview
  app.get('/_errors/:file', (req: Request, res: Response) => {
    const raw = String(req.params.file || '').replace(/\.html$/i, '');
    const code = parseErrorCode(raw);
    if (!code) return res.status(404).send('Error page not found');
    return res.status(200).type('text/html').send(
      renderStandaloneErrorHtml({ statusCode: code, requestedPath: req.originalUrl, defaultLang: 'fa' })
    );
  });

  app.get('/error/:code', (req: Request, res: Response) => {
    const code = parseErrorCode(String(req.params.code || ''));
    if (!code) return res.status(404).send('Error page not found');
    return res.status(code).type('text/html').send(
      renderStandaloneErrorHtml({ statusCode: code, requestedPath: req.originalUrl, defaultLang: 'fa' })
    );
  });

  // Error middleware
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Server Error]', err?.message || err);
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  });

  // Initialize database & core services before listening
  try {
    await initDatabase();
  } catch (err) {
    console.warn('[Database] Falling back to local JSON store:', (err as any)?.message || err);
  }
  try {
    await initServerTime();
  } catch {}
  try {
    initPanelSessionsService();
  } catch {}
  try {
    await initVideoGallery();
  } catch (err) {
    console.warn('[Gallery] Initialization warning:', (err as any)?.message || err);
  }
  try {
    await initPodcastGallery();
  } catch (err) {
    console.warn('[Podcasts] Initialization warning:', (err as any)?.message || err);
  }
  try {
    initLiveStreams();
    startLiveReminderScheduler();
  } catch (err) {
    console.warn('[Live] Initialization warning:', (err as any)?.message || err);
  }

  const server = http.createServer(app);
  attachLiveWebSocketServer(server);

  // Serve Web Push Service Worker explicitly with no-cache headers
  app.get('/sw.js', (_req: Request, res: Response) => {
    const publicSw = path.join(projectRoot, 'public', 'sw.js');
    const distSw = path.join(projectRoot, 'dist', 'sw.js');
    const swPath = fs.existsSync(publicSw) ? publicSw : fs.existsSync(distSw) ? distSw : '';
    if (!swPath) {
      return res.status(404).type('text/plain').send('Service worker not found');
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Service-Worker-Allowed', '/');
    return res.sendFile(swPath);
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use('/assets', (_req, res) => {
      res.status(404).type('text/plain').send('Asset not found');
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(projectRoot, 'dist');
    const resolvedDistRoot = path.resolve(distPath);
    const STATIC_GZIP_MIME: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.json': 'application/json; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
    };

    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.headers.range || !/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) {
        return next();
      }
      const reqPath = req.path === '/' ? '/index.html' : req.path;
      const ext = path.extname(reqPath).toLowerCase();
      const contentType = STATIC_GZIP_MIME[ext];
      if (!contentType) return next();
      const candidate = path.resolve(resolvedDistRoot, `.${reqPath}`);
      if (!candidate.startsWith(resolvedDistRoot + path.sep)) return next();
      fs.readFile(candidate, (err, data) => {
        if (err || data.length < GZIP_MIN_BYTES) return next();
        zlib.gzip(data, (gzErr, gzBuf) => {
          if (gzErr) return next();
          res.setHeader('Content-Type', contentType);
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.send(gzBuf);
        });
      });
    });

    app.use(express.static(distPath, { index: false }));
    app.use('/assets', (_req, res) => {
      res.status(404).type('text/plain').send('Asset not found');
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.on('error', (err: any) => {
    console.error('[Server Listen Error]', err?.message || err);
  });

  server.listen(PORT, HOST, () => {
    console.log(`[BasePanel v${APP_VERSION}] Running on http://${HOST}:${PORT}`);
    startBackupSchedulerDaemon();
    startAuditReportSchedulerDaemon();
    startLogRetentionDaemon();
    startApprovalJitExpiryDaemon();
  });
}

startServer();
