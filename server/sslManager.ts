import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import tls from 'tls';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { getPgPool, isPostgresConnected } from './db';

const execFileAsync = promisify(execFile);

export interface SslCertSummary {
  commonName: string;
  subject: string;
  issuer: string;
  subjectAltNames: string[];
  isWildcard: boolean;
  isSelfSigned: boolean;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  isExpired: boolean;
  isNotYetValid: boolean;
  serialNumber: string;
  fingerprint256: string;
  keyAlgorithm: string;
  chainCount: number;
}

export interface SslInspectionResult {
  valid: boolean;
  cert: SslCertSummary | null;
  keyProvided: boolean;
  keyValid: boolean;
  keyMatchesCert: boolean;
  domainMatchesCert: boolean | null;
  warningsFa: string[];
  warningsEn: string[];
  errorsFa: string[];
  errorsEn: string[];
}

export interface SslApplyStep {
  id: string;
  titleFa: string;
  titleEn: string;
  status: 'ok' | 'warning' | 'error' | 'skipped';
  detailFa: string;
  detailEn: string;
}

export interface HostProxyEnvironment {
  isRoot: boolean;
  platform: string;
  nginxInstalled: boolean;
  nginxVersion: string | null;
  nginxConfigPath: string | null;
  nginxConfigWritable: boolean;
  nginxSymlinkTarget: string | null;
  systemctlAvailable: boolean;
  detectedSites: string[];
  internalAppPort: number;
  sslStorageDir: string;
  sslDirWritable: boolean;
}

export interface SslTlsConfig {
  enabled: boolean;
  domain: string;
  publicPort: number;
  httpRedirectPort: number;
  enableHttpRedirect: boolean;
  enableHsts: boolean;
  internalPort: number;
  hasCertificate: boolean;
  hasPrivateKey: boolean;
  hasChain: boolean;
  certSummary: SslCertSummary | null;
  certFilePath: string | null;
  fullchainFilePath: string | null;
  keyFilePath: string | null;
  chainFilePath: string | null;
  nginxConfigPath: string | null;
  lastApplyMode: 'applied' | 'manual_required' | 'failed' | 'disabled' | 'none';
  lastAppliedAt: string | null;
  lastAppliedBy: string | null;
  lastSteps: SslApplyStep[];
  updatedAt: string | null;
}

export interface SslLiveTestResult {
  reachable: boolean;
  host: string;
  port: number;
  latencyMs: number;
  authorized: boolean;
  authorizationError: string | null;
  protocol: string | null;
  cipher: string | null;
  peerCommonName: string | null;
  peerIssuer: string | null;
  peerValidFrom: string | null;
  peerValidTo: string | null;
  peerDaysRemaining: number | null;
  peerAltNames: string[];
  isWildcard: boolean;
  error: string | null;
}

const DEFAULT_INTERNAL_PORT = 3000;
const NGINX_SITE_NAME = 'videogallery.conf';
const NGINX_LEGACY_NAMES = ['videogallery', 'videogallery.conf', 'basepanel', 'basepanel.conf'];

function resolveProjectRoot(): string {
  const cwd = process.cwd();
  return path.basename(cwd) === 'dist' ? path.resolve(cwd, '..') : cwd;
}

function getSslStorageDir(projectRoot: string): string {
  return path.resolve(projectRoot, 'data', 'ssl');
}

function getJsonConfigPath(projectRoot: string): string {
  return path.resolve(projectRoot, 'backend', 'ssl_tls_config.json');
}

function assertInsideDir(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep) && resolvedTarget !== resolvedBase) {
    throw new Error('Resolved path escapes target directory');
  }
  return resolvedTarget;
}

function getCurrentInternalPort(): number {
  for (const val of [process.env.APP_PORT, process.env.FRONTEND_PORT, process.env.PORT]) {
    if (val && val !== '8080') {
      const n = parseInt(val, 10);
      if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
    }
  }
  return DEFAULT_INTERNAL_PORT;
}

function getDefaultConfig(projectRoot: string): SslTlsConfig {
  return {
    enabled: false,
    domain: '',
    publicPort: 443,
    httpRedirectPort: 80,
    enableHttpRedirect: true,
    enableHsts: true,
    internalPort: getCurrentInternalPort(),
    hasCertificate: false,
    hasPrivateKey: false,
    hasChain: false,
    certSummary: null,
    certFilePath: null,
    fullchainFilePath: null,
    keyFilePath: null,
    chainFilePath: null,
    nginxConfigPath: null,
    lastApplyMode: 'none',
    lastAppliedAt: null,
    lastAppliedBy: null,
    lastSteps: [],
    updatedAt: null,
  };
}

export function normalizeDomain(input: unknown): string {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return '';
  // Strip protocol / path if user pasted a full URL
  let host = raw.replace(/^https?:\/\//, '').split('/')[0].split('?')[0].split('#')[0];
  // Strip port if not IPv6 bracketed
  if (host.includes(':') && !host.startsWith('[')) {
    host = host.split(':')[0];
  }
  host = host.replace(/\.$/, '');
  return host;
}

export function isValidDomainOrHost(host: string): boolean {
  if (!host) return true; // empty allowed (uses server_name _)
  if (host === '_') return true;
  if (host.length > 253) return false;
  // IPv4
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host)) {
    return host.split('.').every((octet) => {
      const n = Number(octet);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  }
  // Hostname / FQDN (strict — blocks whitespace, newlines, semicolons, braces, quotes)
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(host)) {
    return false;
  }
  return true;
}

export function isValidPort(port: unknown): port is number {
  const n = Number(port);
  return Number.isInteger(n) && n >= 1 && n <= 65535;
}

function extractPemCertificates(pemText: string): string[] {
  if (!pemText) return [];
  const matches = pemText.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  return matches ? matches.map((m) => m.trim()) : [];
}

function extractCommonName(subjectStr: string): string {
  // Node X509Certificate.subject formats lines like "CN=*.example.com\nO=Org"
  const lines = String(subjectStr || '').split(/[\r\n]+/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('CN=')) {
      return trimmed.slice(3).trim();
    }
  }
  const m = String(subjectStr || '').match(/(?:^|[,/\n]\s*)CN\s*=\s*([^,/\n]+)/i);
  return m ? m[1].trim() : '';
}

function parseSubjectAltNames(sanRaw?: string): string[] {
  if (!sanRaw) return [];
  return sanRaw
    .split(',')
    .map((entry) => entry.trim())
    .map((entry) => {
      if (entry.startsWith('DNS:')) return entry.slice(4).trim();
      if (entry.startsWith('IP Address:')) return entry.slice(11).trim();
      return entry;
    })
    .filter(Boolean);
}

function hostMatchesPattern(host: string, pattern: string): boolean {
  const h = host.toLowerCase();
  const p = pattern.toLowerCase();
  if (h === p) return true;
  if (p.startsWith('*.')) {
    const suffix = p.slice(2);
    if (!suffix || !suffix.includes('.')) return false;
    // RFC 6125: single-label wildcard matches sub.example.com, NOT example.com or a.b.example.com
    if (h.endsWith('.' + suffix)) {
      const prefix = h.slice(0, -(suffix.length + 1));
      return prefix.length > 0 && !prefix.includes('.');
    }
  }
  return false;
}

function buildCertSummary(leafPem: string, chainCount: number): SslCertSummary {
  const x509 = new crypto.X509Certificate(leafPem);
  const cn = extractCommonName(x509.subject);
  const sanList = parseSubjectAltNames(x509.subjectAltName);
  const validFromDate = new Date(x509.validFrom);
  const validToDate = new Date(x509.validTo);
  const now = Date.now();
  const msRemaining = validToDate.getTime() - now;
  const daysRemaining = Math.floor(msRemaining / (24 * 60 * 60 * 1000));
  const isWildcard = cn.startsWith('*.') || sanList.some((s) => s.startsWith('*.'));
  const isSelfSigned = x509.subject === x509.issuer;

  const keyInfo = x509.publicKey.asymmetricKeyType || 'unknown';
  const keyDetails = x509.publicKey.asymmetricKeyDetails;
  let keyAlgorithm = keyInfo.toUpperCase();
  if (keyInfo === 'rsa' && keyDetails?.modulusLength) {
    keyAlgorithm = `RSA-${keyDetails.modulusLength}`;
  } else if (keyInfo === 'ec' && keyDetails?.namedCurve) {
    keyAlgorithm = `ECDSA (${keyDetails.namedCurve})`;
  } else if (keyInfo === 'ed25519') {
    keyAlgorithm = 'Ed25519';
  }

  return {
    commonName: cn || (sanList[0] || ''),
    subject: x509.subject.replace(/[\r\n]+/g, ', '),
    issuer: extractCommonName(x509.issuer) || x509.issuer.replace(/[\r\n]+/g, ', '),
    subjectAltNames: sanList,
    isWildcard,
    isSelfSigned,
    validFrom: Number.isNaN(validFromDate.getTime()) ? x509.validFrom : validFromDate.toISOString(),
    validTo: Number.isNaN(validToDate.getTime()) ? x509.validTo : validToDate.toISOString(),
    daysRemaining,
    isExpired: msRemaining < 0,
    isNotYetValid: validFromDate.getTime() > now,
    serialNumber: x509.serialNumber,
    fingerprint256: x509.fingerprint256,
    keyAlgorithm,
    chainCount,
  };
}

export function inspectCertificateBundle(params: {
  certPem: string;
  privateKeyPem?: string;
  chainPem?: string;
  domain?: string;
}): SslInspectionResult {
  const warningsFa: string[] = [];
  const warningsEn: string[] = [];
  const errorsFa: string[] = [];
  const errorsEn: string[] = [];

  const certPemRaw = String(params.certPem || '').trim();
  const keyPemRaw = String(params.privateKeyPem || '').trim();
  const chainPemRaw = String(params.chainPem || '').trim();
  const domain = normalizeDomain(params.domain);

  const leafBlocks = extractPemCertificates(certPemRaw);
  const extraChainBlocks = extractPemCertificates(chainPemRaw);
  const allBlocks = [...leafBlocks, ...extraChainBlocks];

  if (leafBlocks.length === 0) {
    errorsFa.push('گواهی معتبر با فرمت PEM یافت نشد (باید با -----BEGIN CERTIFICATE----- شروع شود).');
    errorsEn.push('No valid PEM certificate found (must begin with -----BEGIN CERTIFICATE-----).');
    return {
      valid: false,
      cert: null,
      keyProvided: Boolean(keyPemRaw),
      keyValid: false,
      keyMatchesCert: false,
      domainMatchesCert: null,
      warningsFa,
      warningsEn,
      errorsFa,
      errorsEn,
    };
  }

  let certSummary: SslCertSummary | null = null;
  let leafX509: crypto.X509Certificate | null = null;

  try {
    leafX509 = new crypto.X509Certificate(leafBlocks[0]);
    certSummary = buildCertSummary(leafBlocks[0], allBlocks.length);
  } catch (err: any) {
    errorsFa.push(`خطا در خواندن فایل گواهی X.509: ${err?.message || 'فرمت نامعتبر'}`);
    errorsEn.push(`Failed to parse X.509 certificate: ${err?.message || 'Invalid format'}`);
  }

  // Validate intermediate chain blocks if supplied
  for (let i = 1; i < allBlocks.length; i++) {
    try {
      new crypto.X509Certificate(allBlocks[i]);
    } catch {
      warningsFa.push(`گواهی میانی شماره ${i} در زنجیره قابل خواندن نبود و نادیده گرفته شد.`);
      warningsEn.push(`Intermediate certificate #${i} in the chain could not be parsed.`);
    }
  }

  if (certSummary) {
    if (certSummary.isExpired) {
      errorsFa.push(`این گواهی در تاریخ ${certSummary.validTo.slice(0, 10)} منقضی شده است.`);
      errorsEn.push(`This certificate expired on ${certSummary.validTo.slice(0, 10)}.`);
    } else if (certSummary.daysRemaining <= 30) {
      warningsFa.push(`کمتر از ${certSummary.daysRemaining} روز تا انقضای گواهی باقی مانده است.`);
      warningsEn.push(`Certificate expires in ${certSummary.daysRemaining} day(s).`);
    }
    if (certSummary.isNotYetValid) {
      errorsFa.push(`تاریخ شروع اعتبار این گواهی هنوز فرا نرسیده است (${certSummary.validFrom.slice(0, 10)}).`);
      errorsEn.push(`Certificate is not valid yet (starts ${certSummary.validFrom.slice(0, 10)}).`);
    }
    if (certSummary.isSelfSigned) {
      warningsFa.push('این گواهی خودامضا (Self-Signed) است؛ مرورگرها برای اعلان وب‌پوش و اتصال امن بدون هشدار، گواهی CA معتبر نیاز دارند.');
      warningsEn.push('This certificate is self-signed; browsers require a trusted CA certificate for warning-free HTTPS and Web Push.');
    }
    if (certSummary.chainCount < 2 && !certSummary.isSelfSigned) {
      warningsFa.push('زنجیره گواهی میانی (Intermediate/Fullchain) ارائه نشده است؛ برخی مرورگرها ممکن است نیاز به CA Bundle داشته باشند.');
      warningsEn.push('No intermediate CA chain detected; consider providing a fullchain or CA bundle for maximum browser compatibility.');
    }
  }

  let keyValid = false;
  let keyMatchesCert = false;
  const keyProvided = Boolean(keyPemRaw);

  if (keyProvided) {
    try {
      const privKey = crypto.createPrivateKey({ key: keyPemRaw, format: 'pem' });
      keyValid = true;
      if (leafX509) {
        const derivedPubDer = crypto.createPublicKey(privKey).export({ type: 'spki', format: 'der' });
        const certPubDer = leafX509.publicKey.export({ type: 'spki', format: 'der' });
        keyMatchesCert =
          derivedPubDer.length === certPubDer.length &&
          crypto.timingSafeEqual(derivedPubDer, certPubDer);
        if (!keyMatchesCert) {
          errorsFa.push('کلید خصوصی (Private Key) با این گواهی SSL مطابقت ندارد.');
          errorsEn.push('The provided Private Key does not match the leaf certificate.');
        }
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (/bad decrypt|passphrase|encrypted/i.test(msg)) {
        errorsFa.push('کلید خصوصی رمزنگاری‌شده است. لطفاً نسخه بدون رمز عبور (decrypted PEM) را وارد کنید.');
        errorsEn.push('The Private Key is encrypted with a passphrase. Please provide an unencrypted PEM private key.');
      } else {
        errorsFa.push(`کلید خصوصی نامعتبر است: ${msg || 'فرمت PEM نادرست'}`);
        errorsEn.push(`Invalid Private Key: ${msg || 'Malformed PEM'}`);
      }
    }
  }

  let domainMatchesCert: boolean | null = null;
  if (certSummary && domain && domain !== '_') {
    const patterns = new Set<string>(certSummary.subjectAltNames);
    if (certSummary.commonName) patterns.add(certSummary.commonName);
    domainMatchesCert = Array.from(patterns).some((pattern) => hostMatchesPattern(domain, pattern));
    if (!domainMatchesCert) {
      warningsFa.push(`دامنه «${domain}» دقیقاً در CN یا SAN گواهی یافت نشد. لطفاً مطمئن شوید دامنه درست وارد شده است.`);
      warningsEn.push(`Domain "${domain}" did not match the certificate CN or SAN entries.`);
    }
  }

  const valid = errorsFa.length === 0 && Boolean(certSummary) && (!keyProvided || keyMatchesCert);

  return {
    valid,
    cert: certSummary,
    keyProvided,
    keyValid,
    keyMatchesCert,
    domainMatchesCert,
    warningsFa,
    warningsEn,
    errorsFa,
    errorsEn,
  };
}

function canWriteDir(dirPath: string): boolean {
  try {
    if (!fs.existsSync(dirPath)) return false;
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export async function probeHostEnvironment(projectRoot = resolveProjectRoot()): Promise<HostProxyEnvironment> {
  const isRoot = typeof process.getuid === 'function' ? process.getuid() === 0 : false;
  const sslStorageDir = getSslStorageDir(projectRoot);
  let sslDirWritable = false;
  try {
    fs.mkdirSync(sslStorageDir, { recursive: true, mode: 0o700 });
    fs.accessSync(sslStorageDir, fs.constants.W_OK);
    sslDirWritable = true;
  } catch {
    sslDirWritable = false;
  }

  let nginxInstalled = false;
  let nginxVersion: string | null = null;
  let systemctlAvailable = false;

  try {
    await execFileAsync('which', ['nginx'], { timeout: 3000 });
    nginxInstalled = true;
  } catch {
    nginxInstalled = false;
  }

  if (nginxInstalled) {
    try {
      const res = await execFileAsync('nginx', ['-v'], { timeout: 3000 });
      const combined = `${res.stdout || ''}${res.stderr || ''}`.trim();
      nginxVersion = combined || null;
    } catch (err: any) {
      // nginx -v commonly writes to stderr with exit code 0; handle safely
      const combined = `${err?.stdout || ''}${err?.stderr || ''}`.trim();
      if (combined) nginxVersion = combined;
    }
  }

  try {
    await execFileAsync('which', ['systemctl'], { timeout: 3000 });
    systemctlAvailable = true;
  } catch {
    systemctlAvailable = false;
  }

  const detectedSites: string[] = [];
  for (const dir of ['/etc/nginx/sites-enabled', '/etc/nginx/sites-available', '/etc/nginx/conf.d']) {
    if (!fs.existsSync(dir)) continue;
    try {
      const entries = fs.readdirSync(dir);
      for (const name of entries) {
        if (name.startsWith('.')) continue;
        detectedSites.push(path.join(dir, name));
      }
    } catch {
      // ignore permission errors
    }
  }

  // Pick preferred Nginx target config path
  let nginxConfigPath: string | null = null;
  let nginxSymlinkTarget: string | null = null;

  const sitesAvailable = '/etc/nginx/sites-available';
  const sitesEnabled = '/etc/nginx/sites-enabled';
  const confD = '/etc/nginx/conf.d';

  const existingMatch = detectedSites.find((full) =>
    NGINX_LEGACY_NAMES.some((n) => path.basename(full).toLowerCase() === n.toLowerCase())
  );
  if (existingMatch) {
    nginxConfigPath = existingMatch;
    if (existingMatch.startsWith(sitesAvailable + path.sep) && fs.existsSync(sitesEnabled)) {
      nginxSymlinkTarget = path.join(sitesEnabled, path.basename(existingMatch));
    }
  } else if (fs.existsSync(sitesAvailable) && fs.existsSync(sitesEnabled)) {
    nginxConfigPath = path.join(sitesAvailable, NGINX_SITE_NAME);
    nginxSymlinkTarget = path.join(sitesEnabled, NGINX_SITE_NAME);
  } else if (fs.existsSync(confD)) {
    nginxConfigPath = path.join(confD, NGINX_SITE_NAME);
  }

  const nginxConfigWritable = Boolean(
    nginxInstalled && nginxConfigPath && canWriteDir(path.dirname(nginxConfigPath))
  );

  return {
    isRoot,
    platform: process.platform,
    nginxInstalled,
    nginxVersion,
    nginxConfigPath,
    nginxConfigWritable,
    nginxSymlinkTarget,
    systemctlAvailable,
    detectedSites: detectedSites.slice(0, 20),
    internalAppPort: getCurrentInternalPort(),
    sslStorageDir,
    sslDirWritable,
  };
}

export function generateNginxConfig(params: {
  enabled: boolean;
  domain: string;
  publicPort: number;
  httpRedirectPort: number;
  enableHttpRedirect: boolean;
  enableHsts: boolean;
  internalPort: number;
  fullchainPath: string;
  keyPath: string;
}): string {
  const safeDomain = isValidDomainOrHost(params.domain) && params.domain ? params.domain : '_';
  const pubPort = isValidPort(params.publicPort) ? params.publicPort : 443;
  const redirPort = isValidPort(params.httpRedirectPort) ? params.httpRedirectPort : 80;
  const appPort = isValidPort(params.internalPort) ? params.internalPort : DEFAULT_INTERNAL_PORT;
  const serverNameLine = safeDomain === '_' ? '    server_name _;' : `    server_name ${safeDomain};`;

  const lines: string[] = [
    '# Auto-generated by VideoGallery SSL & Access Port Manager',
    `# Generated at: ${new Date().toISOString()}`,
    `# Upstream Node application port: 127.0.0.1:${appPort}`,
    '',
  ];

  if (params.enabled) {
    if (params.enableHttpRedirect && redirPort !== pubPort) {
      const targetPortSuffix = pubPort === 443 ? '' : `:${pubPort}`;
      lines.push(
        'server {',
        `    listen ${redirPort};`,
        `    listen [::]:${redirPort};`,
        serverNameLine,
        '',
        '    # Keep ACME HTTP-01 challenge accessible if needed',
        '    location /.well-known/acme-challenge/ {',
        '        root /var/www/html;',
        '    }',
        '',
        '    location / {',
        `        return 301 https://$host${targetPortSuffix}$request_uri;`,
        '    }',
        '}',
        ''
      );
    }

    lines.push(
      'server {',
      `    listen ${pubPort} ssl http2;`,
      `    listen [::]:${pubPort} ssl http2;`,
      serverNameLine,
      '',
      `    ssl_certificate     ${params.fullchainPath};`,
      `    ssl_certificate_key ${params.keyPath};`,
      '    ssl_protocols       TLSv1.2 TLSv1.3;',
      '    ssl_ciphers         ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305;',
      '    ssl_prefer_server_ciphers off;',
      '    ssl_session_cache   shared:SSL:10m;',
      '    ssl_session_timeout 1d;',
      '    ssl_session_tickets off;',
      ''
    );

    if (params.enableHsts) {
      lines.push('    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;');
    }
  } else {
    lines.push(
      'server {',
      `    listen ${pubPort};`,
      `    listen [::]:${pubPort};`,
      serverNameLine,
      ''
    );
  }

  lines.push(
    '    add_header X-Content-Type-Options "nosniff" always;',
    '    add_header X-Frame-Options "SAMEORIGIN" always;',
    '    add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
    '',
    '    # Allow large video uploads & smooth streaming/range requests',
    '    client_max_body_size 0;',
    '    proxy_buffering off;',
    '    proxy_request_buffering off;',
    '    proxy_read_timeout 600s;',
    '    proxy_send_timeout 600s;',
    '',
    '    location / {',
    `        proxy_pass http://127.0.0.1:${appPort};`,
    '        proxy_http_version 1.1;',
    '        proxy_set_header Upgrade $http_upgrade;',
    '        proxy_set_header Connection "upgrade";',
    '        proxy_set_header Host $host;',
    '        proxy_set_header X-Real-IP $remote_addr;',
    '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
    '        proxy_set_header X-Forwarded-Proto $scheme;',
    '        proxy_set_header X-Forwarded-Port $server_port;',
    '    }',
    '}',
    ''
  );

  return lines.join('\n');
}

export function buildManualApplyCommand(params: {
  nginxConfigPath: string | null;
  nginxSymlinkTarget: string | null;
  fullchainPath: string;
  keyPath: string;
  configContent: string;
}): string {
  const targetPath = params.nginxConfigPath || `/etc/nginx/sites-available/${NGINX_SITE_NAME}`;
  const symlinkCmd = params.nginxSymlinkTarget
    ? `sudo ln -sf "${targetPath}" "${params.nginxSymlinkTarget}"\n`
    : '';
  return [
    '# Run on the deployment server as root/sudo:',
    `sudo chmod 644 "${params.fullchainPath}"`,
    `sudo chmod 600 "${params.keyPath}"`,
    `sudo tee "${targetPath}" > /dev/null <<'EOF'`,
    params.configContent.trimEnd(),
    'EOF',
    symlinkCmd.trimEnd(),
    'sudo nginx -t && sudo systemctl reload nginx',
  ]
    .filter(Boolean)
    .join('\n');
}

async function ensurePgTable(): Promise<boolean> {
  if (!isPostgresConnected()) return false;
  const pool = getPgPool();
  if (!pool) return false;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ssl_tls_config (
      id VARCHAR(64) PRIMARY KEY,
      config_json JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  return true;
}

export async function loadSslConfig(projectRoot = resolveProjectRoot()): Promise<SslTlsConfig> {
  const fallback = getDefaultConfig(projectRoot);
  try {
    const pgReady = await ensurePgTable();
    if (pgReady) {
      const pool = getPgPool();
      if (pool) {
        const res = await pool.query(`SELECT config_json FROM ssl_tls_config WHERE id = 'default' LIMIT 1`);
        if (res.rows[0]?.config_json) {
          return { ...fallback, ...res.rows[0].config_json, internalPort: getCurrentInternalPort() };
        }
      }
    }
  } catch {
    // Fallback to JSON file
  }

  const jsonPath = getJsonConfigPath(projectRoot);
  try {
    if (fs.existsSync(jsonPath)) {
      const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
      return { ...fallback, ...raw, internalPort: getCurrentInternalPort() };
    }
  } catch {
    // ignore corrupt file
  }
  return fallback;
}

async function saveSslConfig(config: SslTlsConfig, projectRoot = resolveProjectRoot()): Promise<void> {
  // Never store private key PEM inside DB JSON or config JSON
  const safeConfig: SslTlsConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };

  try {
    const pgReady = await ensurePgTable();
    if (pgReady) {
      const pool = getPgPool();
      if (pool) {
        await pool.query(
          `INSERT INTO ssl_tls_config (id, config_json, updated_at)
           VALUES ('default', $1::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET config_json = EXCLUDED.config_json, updated_at = NOW()`,
          [JSON.stringify(safeConfig)]
        );
      }
    }
  } catch {
    // Fall through to JSON persistence
  }

  const jsonPath = getJsonConfigPath(projectRoot);
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
  fs.writeFileSync(jsonPath, JSON.stringify(safeConfig, null, 2), { encoding: 'utf-8', mode: 0o600 });
}

function updateEnvInternalPort(projectRoot: string, newPort: number): { updated: boolean; envPath: string | null; reason?: string } {
  if (!isValidPort(newPort)) {
    return { updated: false, envPath: null, reason: 'Invalid port number' };
  }
  const envPath = path.resolve(projectRoot, '.env');
  if (!fs.existsSync(envPath)) {
    return { updated: false, envPath: null, reason: '.env file not found' };
  }
  let content = fs.readFileSync(envPath, 'utf-8');
  if (/^APP_PORT\s*=.*$/m.test(content)) {
    content = content.replace(/^APP_PORT\s*=.*$/m, `APP_PORT=${newPort}`);
  } else {
    content = content.trimEnd() + `\nAPP_PORT=${newPort}\n`;
  }
  fs.writeFileSync(envPath, content, { encoding: 'utf-8', mode: 0o600 });
  return { updated: true, envPath };
}

export async function getSslStatusPayload(projectRoot = resolveProjectRoot()) {
  const config = await loadSslConfig(projectRoot);
  const environment = await probeHostEnvironment(projectRoot);
  const sslDir = getSslStorageDir(projectRoot);
  const fullchainPath = config.fullchainFilePath || path.join(sslDir, 'fullchain.pem');
  const keyPath = config.keyFilePath || path.join(sslDir, 'privkey.pem');

  const filesExist = {
    fullchain: fs.existsSync(fullchainPath),
    privkey: fs.existsSync(keyPath),
  };

  // Recompute daysRemaining dynamically from saved validTo
  let certSummary = config.certSummary;
  if (certSummary && certSummary.validTo) {
    const validToMs = new Date(certSummary.validTo).getTime();
    if (!Number.isNaN(validToMs)) {
      const daysRemaining = Math.floor((validToMs - Date.now()) / (24 * 60 * 60 * 1000));
      certSummary = {
        ...certSummary,
        daysRemaining,
        isExpired: validToMs < Date.now(),
      };
    }
  }

  const nginxConfig = generateNginxConfig({
    enabled: config.enabled && Boolean(filesExist.fullchain && filesExist.privkey),
    domain: config.domain,
    publicPort: config.publicPort,
    httpRedirectPort: config.httpRedirectPort,
    enableHttpRedirect: config.enableHttpRedirect,
    enableHsts: config.enableHsts,
    internalPort: config.internalPort || environment.internalAppPort,
    fullchainPath,
    keyPath,
  });

  const manualCommand = buildManualApplyCommand({
    nginxConfigPath: config.nginxConfigPath || environment.nginxConfigPath,
    nginxSymlinkTarget: environment.nginxSymlinkTarget,
    fullchainPath,
    keyPath,
    configContent: nginxConfig,
  });

  return {
    config: {
      ...config,
      certSummary,
      hasCertificate: filesExist.fullchain || config.hasCertificate,
      hasPrivateKey: filesExist.privkey || config.hasPrivateKey,
    },
    environment,
    nginxConfig,
    manualCommand,
  };
}

export async function applySslConfiguration(params: {
  projectRoot?: string;
  actor: string;
  domain: string;
  publicPort: number;
  httpRedirectPort?: number;
  enableHttpRedirect: boolean;
  enableHsts: boolean;
  enableSsl: boolean;
  certPem?: string;
  privateKeyPem?: string;
  chainPem?: string;
  updateInternalPort?: boolean;
  newInternalPort?: number;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  errorFa?: string;
  mode: 'applied' | 'manual_required' | 'failed';
  steps: SslApplyStep[];
  inspection: SslInspectionResult | null;
  status: Awaited<ReturnType<typeof getSslStatusPayload>>;
}> {
  const projectRoot = params.projectRoot || resolveProjectRoot();
  const existing = await loadSslConfig(projectRoot);
  const env = await probeHostEnvironment(projectRoot);
  const steps: SslApplyStep[] = [];

  const domain = normalizeDomain(params.domain);
  if (!isValidDomainOrHost(domain)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Invalid domain or hostname format.',
      errorFa: 'فرمت دامنه یا نام میزبان نامعتبر است.',
      mode: 'failed',
      steps,
      inspection: null,
      status: await getSslStatusPayload(projectRoot),
    };
  }

  const publicPort = Number(params.publicPort);
  if (!isValidPort(publicPort)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Public access port must be between 1 and 65535.',
      errorFa: 'پورت دسترسی باید عددی بین ۱ تا ۶۵۵۳۵ باشد.',
      mode: 'failed',
      steps,
      inspection: null,
      status: await getSslStatusPayload(projectRoot),
    };
  }

  const httpRedirectPort = params.httpRedirectPort !== undefined ? Number(params.httpRedirectPort) : 80;
  if (!isValidPort(httpRedirectPort)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'HTTP redirect port must be between 1 and 65535.',
      errorFa: 'پورت ریدایرکت HTTP باید عددی بین ۱ تا ۶۵۵۳۵ باشد.',
      mode: 'failed',
      steps,
      inspection: null,
      status: await getSslStatusPayload(projectRoot),
    };
  }

  const sslDir = getSslStorageDir(projectRoot);
  const certFilePath = assertInsideDir(sslDir, path.join(sslDir, 'cert.pem'));
  const chainFilePath = assertInsideDir(sslDir, path.join(sslDir, 'chain.pem'));
  const fullchainFilePath = assertInsideDir(sslDir, path.join(sslDir, 'fullchain.pem'));
  const keyFilePath = assertInsideDir(sslDir, path.join(sslDir, 'privkey.pem'));

  let certPemInput = String(params.certPem || '').trim();
  let keyPemInput = String(params.privateKeyPem || '').trim();
  const chainPemInput = String(params.chainPem || '').trim();

  // Reuse previously stored cert/key when updating port/domain only
  if (params.enableSsl && !certPemInput && fs.existsSync(fullchainFilePath)) {
    certPemInput = fs.readFileSync(fullchainFilePath, 'utf-8').trim();
  }
  if (params.enableSsl && !keyPemInput && fs.existsSync(keyFilePath)) {
    keyPemInput = fs.readFileSync(keyFilePath, 'utf-8').trim();
  }

  let inspection: SslInspectionResult | null = null;
  let certSummary = existing.certSummary;
  let hasCertificate = existing.hasCertificate;
  let hasPrivateKey = existing.hasPrivateKey;
  let hasChain = existing.hasChain;

  if (params.enableSsl) {
    if (!certPemInput || !keyPemInput) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Both certificate (PEM/CRT) and private key (KEY) are required to enable SSL.',
        errorFa: 'برای فعال‌سازی SSL ارائه همزمان فایل گواهی (PEM/CRT) و کلید خصوصی (KEY) الزامی است.',
        mode: 'failed',
        steps,
        inspection: null,
        status: await getSslStatusPayload(projectRoot),
      };
    }

    inspection = inspectCertificateBundle({
      certPem: certPemInput,
      privateKeyPem: keyPemInput,
      chainPem: chainPemInput,
      domain,
    });

    if (!inspection.valid || !inspection.cert) {
      steps.push({
        id: 'validate-cert',
        titleFa: 'اعتبارسنجی گواهی و تطابق کلید خصوصی',
        titleEn: 'Validate Certificate & Private Key Match',
        status: 'error',
        detailFa: inspection.errorsFa.join(' ') || 'گواهی یا کلید خصوصی نامعتبر است.',
        detailEn: inspection.errorsEn.join(' ') || 'Certificate or private key is invalid.',
      });
      return {
        ok: false,
        statusCode: 400,
        error: inspection.errorsEn.join(' ') || 'Certificate validation failed',
        errorFa: inspection.errorsFa.join(' ') || 'اعتبارسنجی گواهی SSL ناموفق بود',
        mode: 'failed',
        steps,
        inspection,
        status: await getSslStatusPayload(projectRoot),
      };
    }

    steps.push({
      id: 'validate-cert',
      titleFa: 'اعتبارسنجی گواهی و تطابق کلید خصوصی',
      titleEn: 'Validate Certificate & Private Key Match',
      status: 'ok',
      detailFa: `${inspection.cert.isWildcard ? 'گواهی Wildcard' : 'گواهی تک‌دامنه (Single)'} معتبر برای ${inspection.cert.commonName} — کلید خصوصی مطابقت دارد.`,
      detailEn: `Valid ${inspection.cert.isWildcard ? 'Wildcard' : 'Single-Domain'} cert for ${inspection.cert.commonName} — private key matches.`,
    });

    // Write PEM files safely
    try {
      fs.mkdirSync(sslDir, { recursive: true, mode: 0o700 });
      const leafBlocks = extractPemCertificates(certPemInput);
      const chainBlocks = [...leafBlocks.slice(1), ...extractPemCertificates(chainPemInput)];
      const fullchainContent = [leafBlocks[0], ...chainBlocks].join('\n\n') + '\n';

      fs.writeFileSync(certFilePath, leafBlocks[0] + '\n', { encoding: 'utf-8', mode: 0o644 });
      fs.writeFileSync(fullchainFilePath, fullchainContent, { encoding: 'utf-8', mode: 0o644 });
      fs.writeFileSync(keyFilePath, keyPemInput + '\n', { encoding: 'utf-8', mode: 0o600 });
      try {
        fs.chmodSync(keyFilePath, 0o600);
        fs.chmodSync(fullchainFilePath, 0o644);
        fs.chmodSync(certFilePath, 0o644);
      } catch {
        // chmod may be restricted on some filesystems
      }

      if (chainBlocks.length > 0) {
        fs.writeFileSync(chainFilePath, chainBlocks.join('\n\n') + '\n', { encoding: 'utf-8', mode: 0o644 });
        hasChain = true;
      } else {
        hasChain = false;
      }

      hasCertificate = true;
      hasPrivateKey = true;
      certSummary = inspection.cert;

      steps.push({
        id: 'write-files',
        titleFa: 'ذخیره امن فایل‌های گواهی و کلید خصوصی روی سرور',
        titleEn: 'Persist Certificate & Private Key Files Securely',
        status: 'ok',
        detailFa: `فایل‌ها با مجوز 0600 (برای کلید خصوصی) و 0644 (برای گواهی) در مسیر ${sslDir} ذخیره شدند.`,
        detailEn: `Saved to ${sslDir} with permissions 0600 (private key) and 0644 (certificate).`,
      });
    } catch (err: any) {
      steps.push({
        id: 'write-files',
        titleFa: 'ذخیره امن فایل‌های گواهی و کلید خصوصی روی سرور',
        titleEn: 'Persist Certificate & Private Key Files Securely',
        status: 'error',
        detailFa: `خطا در نوشتن فایل‌ها: ${err?.message || 'عدم دسترسی'}`,
        detailEn: `Failed to write files: ${err?.message || 'Permission denied'}`,
      });
      return {
        ok: false,
        statusCode: 500,
        error: err?.message || 'Failed to write certificate files',
        errorFa: `خطا در ذخیره فایل‌های گواهی: ${err?.message || 'Permission denied'}`,
        mode: 'failed',
        steps,
        inspection,
        status: await getSslStatusPayload(projectRoot),
      };
    }
  } else {
    steps.push({
      id: 'validate-cert',
      titleFa: 'تنظیم حالت دسترسی بدون SSL (فقط HTTP / تغییر پورت)',
      titleEn: 'Configure Plain HTTP / Port-Only Mode',
      status: 'skipped',
      detailFa: 'SSL غیرفعال انتخاب شده است؛ صرفاً پیکربندی پورت دسترسی تولید می‌شود.',
      detailEn: 'SSL disabled; generating HTTP reverse-proxy port configuration only.',
    });
  }

  // Optional internal Node app port update in .env
  let internalPort = env.internalAppPort;
  if (params.updateInternalPort && params.newInternalPort !== undefined) {
    const candidatePort = Number(params.newInternalPort);
    if (!isValidPort(candidatePort)) {
      steps.push({
        id: 'internal-port',
        titleFa: 'به‌روزرسانی پورت داخلی سرویس برنامه (.env)',
        titleEn: 'Update Internal App Port (.env)',
        status: 'error',
        detailFa: 'پورت داخلی واردشده نامعتبر است.',
        detailEn: 'Invalid internal application port.',
      });
    } else {
      const envRes = updateEnvInternalPort(projectRoot, candidatePort);
      if (envRes.updated) {
        internalPort = candidatePort;
        steps.push({
          id: 'internal-port',
          titleFa: 'به‌روزرسانی پورت داخلی سرویس برنامه (.env)',
          titleEn: 'Update Internal App Port (.env)',
          status: 'ok',
          detailFa: `مقدار APP_PORT=${candidatePort} در فایل .env ذخیره شد. پس از ری‌استارت سرویس اعمال می‌شود.`,
          detailEn: `Updated APP_PORT=${candidatePort} in .env. Restart the panel service to take effect.`,
        });
      } else {
        steps.push({
          id: 'internal-port',
          titleFa: 'به‌روزرسانی پورت داخلی سرویس برنامه (.env)',
          titleEn: 'Update Internal App Port (.env)',
          status: 'warning',
          detailFa: `فایل .env به‌روزرسانی نشد (${envRes.reason || 'یافت نشد'}). مقدار فعلی (${internalPort}) استفاده شد.`,
          detailEn: `Could not update .env (${envRes.reason || 'not found'}). Using current port ${internalPort}.`,
        });
      }
    }
  }

  // Generate Nginx config
  const nginxConfigContent = generateNginxConfig({
    enabled: params.enableSsl,
    domain,
    publicPort,
    httpRedirectPort,
    enableHttpRedirect: Boolean(params.enableHttpRedirect),
    enableHsts: Boolean(params.enableHsts),
    internalPort,
    fullchainPath: fullchainFilePath,
    keyPath: keyFilePath,
  });

  // Persist generated copy inside data/ssl/nginx-videogallery.conf
  const localNginxCopy = assertInsideDir(sslDir, path.join(sslDir, NGINX_SITE_NAME));
  try {
    fs.mkdirSync(sslDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(localNginxCopy, nginxConfigContent, { encoding: 'utf-8', mode: 0o644 });
  } catch {
    // non-fatal
  }

  // Attempt live Nginx deployment ONLY if Nginx exists AND directory is actually writable
  let mode: 'applied' | 'manual_required' | 'failed' = 'manual_required';
  let activeNginxPath = env.nginxConfigPath;

  if (!env.nginxInstalled) {
    steps.push({
      id: 'nginx-deploy',
      titleFa: 'اعمال خودکار روی Nginx سرور',
      titleEn: 'Apply Configuration to Host Nginx',
      status: 'warning',
      detailFa: 'سرویس Nginx در این محیط اجرایی نصب نیست. فایل‌های گواهی و کانفیگ تولید و ذخیره شدند؛ لطفاً دستور آماده پایین را روی سرور اصلی (دارای Nginx و دسترسی root) اجرا کنید.',
      detailEn: 'Nginx is not installed in this runtime environment. Certificate files and Nginx config were saved; run the ready-made command below on your deployment server.',
    });
  } else if (!env.nginxConfigWritable || !activeNginxPath) {
    steps.push({
      id: 'nginx-deploy',
      titleFa: 'اعمال خودکار روی Nginx سرور',
      titleEn: 'Apply Configuration to Host Nginx',
      status: 'warning',
      detailFa: 'سرویس Nginx شناسایی شد اما پنل دسترسی نوشتن روی /etc/nginx (مجوز root) را ندارد. فایل کانفیگ ذخیره شده است؛ دستور آماده پایین را با sudo اجرا کنید.',
      detailEn: 'Nginx was detected, but the panel process lacks write permissions to /etc/nginx (root). Run the generated sudo command below to apply and reload.',
    });
  } else {
    let backupPath: string | null = null;
    try {
      const existed = fs.existsSync(activeNginxPath);
      if (existed) {
        backupPath = `${activeNginxPath}.bak.${Date.now()}`;
        fs.copyFileSync(activeNginxPath, backupPath);
      }

      fs.writeFileSync(activeNginxPath, nginxConfigContent, { encoding: 'utf-8', mode: 0o644 });

      if (env.nginxSymlinkTarget && env.nginxSymlinkTarget !== activeNginxPath) {
        try {
          if (fs.existsSync(env.nginxSymlinkTarget)) fs.unlinkSync(env.nginxSymlinkTarget);
          fs.symlinkSync(activeNginxPath, env.nginxSymlinkTarget);
        } catch {
          // ignore symlink error, nginx -t will report if needed
        }
      }

      // Test configuration via execFile (no shell interpolation)
      try {
        await execFileAsync('nginx', ['-t'], { timeout: 15000 });
        steps.push({
          id: 'nginx-test',
          titleFa: 'بررسی صحت کانفیگ Nginx (nginx -t)',
          titleEn: 'Validate Nginx Syntax (nginx -t)',
          status: 'ok',
          detailFa: `پیکربندی در مسیر ${activeNginxPath} بدون خطا تایید شد.`,
          detailEn: `Configuration at ${activeNginxPath} passed syntax validation.`,
        });
      } catch (testErr: any) {
        // Automatic rollback!
        if (backupPath && fs.existsSync(backupPath)) {
          fs.copyFileSync(backupPath, activeNginxPath);
        } else if (!existed && fs.existsSync(activeNginxPath)) {
          fs.unlinkSync(activeNginxPath);
        }
        const stderr = String(testErr?.stderr || testErr?.message || 'nginx -t failed').trim();
        steps.push({
          id: 'nginx-test',
          titleFa: 'بررسی صحت کانفیگ Nginx (بازگردانی خودکار انجام شد)',
          titleEn: 'Validate Nginx Syntax (Rolled Back)',
          status: 'error',
          detailFa: `آزمون nginx -t خطا داد و نسخه قبلی بازگردانی شد: ${stderr}`,
          detailEn: `nginx -t failed and previous config was restored: ${stderr}`,
        });
        mode = 'failed';
      }

      if (mode !== 'failed') {
        // Reload Nginx
        let reloaded = false;
        let reloadErrMsg = '';
        if (env.systemctlAvailable) {
          try {
            await execFileAsync('systemctl', ['reload', 'nginx'], { timeout: 15000 });
            reloaded = true;
          } catch (e: any) {
            reloadErrMsg = String(e?.stderr || e?.message || '');
          }
        }
        if (!reloaded) {
          try {
            await execFileAsync('nginx', ['-s', 'reload'], { timeout: 15000 });
            reloaded = true;
          } catch (e: any) {
            reloadErrMsg = String(e?.stderr || e?.message || reloadErrMsg);
          }
        }

        if (reloaded) {
          mode = 'applied';
          steps.push({
            id: 'nginx-reload',
            titleFa: 'بارگذاری مجدد Nginx بدون قطع سرویس',
            titleEn: 'Reload Nginx Service',
            status: 'ok',
            detailFa: `سرویس Nginx با موفقیت بارگذاری مجدد شد. پنل اکنون روی پورت ${publicPort} در دسترس است.`,
            detailEn: `Nginx reloaded successfully. Panel is now served on port ${publicPort}.`,
          });
        } else {
          mode = 'manual_required';
          steps.push({
            id: 'nginx-reload',
            titleFa: 'بارگذاری مجدد Nginx',
            titleEn: 'Reload Nginx Service',
            status: 'warning',
            detailFa: `فایل کانفیگ تایید شد اما reload خودکار انجام نشد (${reloadErrMsg || 'دسترسی ناکافی'}). دستور sudo systemctl reload nginx را اجرا کنید.`,
            detailEn: `Config passed validation, but reload failed (${reloadErrMsg || 'insufficient privileges'}). Run: sudo systemctl reload nginx`,
          });
        }
      }
    } catch (writeErr: any) {
      mode = 'failed';
      steps.push({
        id: 'nginx-deploy',
        titleFa: 'اعمال خودکار روی Nginx سرور',
        titleEn: 'Apply Configuration to Host Nginx',
        status: 'error',
        detailFa: `خطا در نوشتن فایل کانفیگ Nginx: ${writeErr?.message || 'Permission denied'}`,
        detailEn: `Failed to write Nginx config: ${writeErr?.message || 'Permission denied'}`,
      });
    }
  }

  const nextConfig: SslTlsConfig = {
    enabled: params.enableSsl,
    domain,
    publicPort,
    httpRedirectPort,
    enableHttpRedirect: Boolean(params.enableHttpRedirect),
    enableHsts: Boolean(params.enableHsts),
    internalPort,
    hasCertificate,
    hasPrivateKey,
    hasChain,
    certSummary: params.enableSsl ? certSummary : existing.certSummary,
    certFilePath: hasCertificate ? certFilePath : null,
    fullchainFilePath: hasCertificate ? fullchainFilePath : null,
    keyFilePath: hasPrivateKey ? keyFilePath : null,
    chainFilePath: hasChain ? chainFilePath : null,
    nginxConfigPath: activeNginxPath,
    lastApplyMode: mode,
    lastAppliedAt: new Date().toISOString(),
    lastAppliedBy: params.actor,
    lastSteps: steps,
    updatedAt: new Date().toISOString(),
  };

  await saveSslConfig(nextConfig, projectRoot);
  const status = await getSslStatusPayload(projectRoot);

  return {
    ok: mode !== 'failed',
    statusCode: mode === 'failed' ? 500 : 200,
    mode,
    steps,
    inspection,
    status,
  };
}

export async function disableSslConfiguration(params: {
  projectRoot?: string;
  actor: string;
  deleteFiles?: boolean;
}): Promise<{
  ok: boolean;
  steps: SslApplyStep[];
  status: Awaited<ReturnType<typeof getSslStatusPayload>>;
}> {
  const projectRoot = params.projectRoot || resolveProjectRoot();
  const existing = await loadSslConfig(projectRoot);
  const env = await probeHostEnvironment(projectRoot);
  const steps: SslApplyStep[] = [];
  const sslDir = getSslStorageDir(projectRoot);

  if (params.deleteFiles) {
    let removed = 0;
    for (const fileName of ['cert.pem', 'chain.pem', 'fullchain.pem', 'privkey.pem']) {
      const target = assertInsideDir(sslDir, path.join(sslDir, fileName));
      if (fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
          removed += 1;
        } catch {
          // ignore
        }
      }
    }
    steps.push({
      id: 'remove-files',
      titleFa: 'حذف فایل‌های گواهی SSL از سرور',
      titleEn: 'Delete SSL Certificate Files',
      status: 'ok',
      detailFa: `${removed} فایل گواهی/کلید از پوشه امن حذف شد.`,
      detailEn: `Removed ${removed} certificate/key file(s) from secure storage.`,
    });
  }

  const nextConfig: SslTlsConfig = {
    ...existing,
    enabled: false,
    hasCertificate: params.deleteFiles ? false : existing.hasCertificate,
    hasPrivateKey: params.deleteFiles ? false : existing.hasPrivateKey,
    hasChain: params.deleteFiles ? false : existing.hasChain,
    certSummary: params.deleteFiles ? null : existing.certSummary,
    certFilePath: params.deleteFiles ? null : existing.certFilePath,
    fullchainFilePath: params.deleteFiles ? null : existing.fullchainFilePath,
    keyFilePath: params.deleteFiles ? null : existing.keyFilePath,
    chainFilePath: params.deleteFiles ? null : existing.chainFilePath,
    lastApplyMode: 'disabled',
    lastAppliedAt: new Date().toISOString(),
    lastAppliedBy: params.actor,
    lastSteps: steps,
    updatedAt: new Date().toISOString(),
  };

  // If Nginx is writable and installed, revert site config to plain HTTP
  if (env.nginxInstalled && env.nginxConfigWritable && env.nginxConfigPath) {
    try {
      const plainConfig = generateNginxConfig({
        enabled: false,
        domain: existing.domain,
        publicPort: existing.publicPort === 443 ? 80 : existing.publicPort,
        httpRedirectPort: 80,
        enableHttpRedirect: false,
        enableHsts: false,
        internalPort: existing.internalPort || env.internalAppPort,
        fullchainPath: '',
        keyPath: '',
      });
      fs.writeFileSync(env.nginxConfigPath, plainConfig, { encoding: 'utf-8', mode: 0o644 });
      await execFileAsync('nginx', ['-t'], { timeout: 15000 });
      if (env.systemctlAvailable) {
        await execFileAsync('systemctl', ['reload', 'nginx'], { timeout: 15000 }).catch(() =>
          execFileAsync('nginx', ['-s', 'reload'], { timeout: 15000 })
        );
      } else {
        await execFileAsync('nginx', ['-s', 'reload'], { timeout: 15000 });
      }
      steps.push({
        id: 'nginx-revert',
        titleFa: 'بازگردانی Nginx به حالت HTTP',
        titleEn: 'Revert Nginx to HTTP',
        status: 'ok',
        detailFa: 'تنظیمات Nginx به حالت عادی بدون SSL بازگردانی و reload شد.',
        detailEn: 'Nginx configuration reverted to plain HTTP and reloaded.',
      });
    } catch (err: any) {
      steps.push({
        id: 'nginx-revert',
        titleFa: 'بازگردانی Nginx به حالت HTTP',
        titleEn: 'Revert Nginx to HTTP',
        status: 'warning',
        detailFa: `بازگردانی خودکار Nginx انجام نشد: ${err?.message || 'دسترسی ناکافی'}`,
        detailEn: `Automatic Nginx revert failed: ${err?.message || 'Insufficient privileges'}`,
      });
    }
  } else {
    steps.push({
      id: 'nginx-revert',
      titleFa: 'وضعیت Nginx',
      titleEn: 'Nginx Status',
      status: 'warning',
      detailFa: 'تنظیمات SSL در پنل غیرفعال شد. در صورت نیاز روی سرور اصلی کانفیگ Nginx را به‌صورت دستی به‌روزرسانی کنید.',
      detailEn: 'SSL disabled in panel config. Update host Nginx manually if deployed behind a reverse proxy.',
    });
  }

  nextConfig.lastSteps = steps;
  await saveSslConfig(nextConfig, projectRoot);
  return {
    ok: true,
    steps,
    status: await getSslStatusPayload(projectRoot),
  };
}

export async function testLiveTlsEndpoint(hostInput: string, portInput: number): Promise<SslLiveTestResult> {
  const host = normalizeDomain(hostInput);
  const port = Number(portInput) || 443;

  if (!host || !isValidDomainOrHost(host) || host === '_') {
    return {
      reachable: false,
      host,
      port,
      latencyMs: 0,
      authorized: false,
      authorizationError: null,
      protocol: null,
      cipher: null,
      peerCommonName: null,
      peerIssuer: null,
      peerValidFrom: null,
      peerValidTo: null,
      peerDaysRemaining: null,
      peerAltNames: [],
      isWildcard: false,
      error: 'Invalid hostname for TLS probe',
    };
  }

  // Block cloud metadata address
  if (host === '169.254.169.254') {
    return {
      reachable: false,
      host,
      port,
      latencyMs: 0,
      authorized: false,
      authorizationError: null,
      protocol: null,
      cipher: null,
      peerCommonName: null,
      peerIssuer: null,
      peerValidFrom: null,
      peerValidTo: null,
      peerDaysRemaining: null,
      peerAltNames: [],
      isWildcard: false,
      error: 'Target address is not permitted',
    };
  }

  if (!isValidPort(port)) {
    return {
      reachable: false,
      host,
      port,
      latencyMs: 0,
      authorized: false,
      authorizationError: null,
      protocol: null,
      cipher: null,
      peerCommonName: null,
      peerIssuer: null,
      peerValidFrom: null,
      peerValidTo: null,
      peerDaysRemaining: null,
      peerAltNames: [],
      isWildcard: false,
      error: 'Invalid port number',
    };
  }

  const startedAt = Date.now();
  return new Promise<SslLiveTestResult>((resolve) => {
    let settled = false;
    const finish = (result: SslLiveTestResult) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve(result);
    };

    const socket = tls.connect(
      {
        host,
        port,
        servername: /^(\d{1,3}\.){3}\d{1,3}$/.test(host) ? undefined : host,
        rejectUnauthorized: false,
        timeout: 6000,
      },
      () => {
        const latencyMs = Date.now() - startedAt;
        const peer = socket.getPeerCertificate(false);
        const cipherInfo = socket.getCipher();
        const validToStr = peer?.valid_to || null;
        const validFromStr = peer?.valid_from || null;
        let daysRemaining: number | null = null;
        if (validToStr) {
          const ms = new Date(validToStr).getTime() - Date.now();
          if (!Number.isNaN(ms)) daysRemaining = Math.floor(ms / (24 * 60 * 60 * 1000));
        }
        const cn = peer?.subject?.CN
          ? Array.isArray(peer.subject.CN)
            ? peer.subject.CN[0]
            : peer.subject.CN
          : null;
        const issuer = peer?.issuer?.CN
          ? Array.isArray(peer.issuer.CN)
            ? peer.issuer.CN[0]
            : peer.issuer.CN
          : peer?.issuer?.O
          ? Array.isArray(peer.issuer.O)
            ? peer.issuer.O[0]
            : peer.issuer.O
          : null;
        const altNames = parseSubjectAltNames(peer?.subjectaltname);
        const isWildcard = Boolean(cn?.startsWith('*.') || altNames.some((a) => a.startsWith('*.')));
        const authErr = socket.authorizationError ? String(socket.authorizationError) : null;

        finish({
          reachable: true,
          host,
          port,
          latencyMs,
          authorized: socket.authorized,
          authorizationError: authErr,
          protocol: socket.getProtocol() || null,
          cipher: cipherInfo?.name || null,
          peerCommonName: cn || null,
          peerIssuer: issuer || null,
          peerValidFrom: validFromStr ? new Date(validFromStr).toISOString() : null,
          peerValidTo: validToStr ? new Date(validToStr).toISOString() : null,
          peerDaysRemaining: daysRemaining,
          peerAltNames: altNames,
          isWildcard,
          error: null,
        });
      }
    );

    socket.on('timeout', () => {
      finish({
        reachable: false,
        host,
        port,
        latencyMs: Date.now() - startedAt,
        authorized: false,
        authorizationError: null,
        protocol: null,
        cipher: null,
        peerCommonName: null,
        peerIssuer: null,
        peerValidFrom: null,
        peerValidTo: null,
        peerDaysRemaining: null,
        peerAltNames: [],
        isWildcard: false,
        error: 'Connection timed out after 6 seconds',
      });
    });

    socket.on('error', (err: any) => {
      finish({
        reachable: false,
        host,
        port,
        latencyMs: Date.now() - startedAt,
        authorized: false,
        authorizationError: null,
        protocol: null,
        cipher: null,
        peerCommonName: null,
        peerIssuer: null,
        peerValidFrom: null,
        peerValidTo: null,
        peerDaysRemaining: null,
        peerAltNames: [],
        isWildcard: false,
        error: err?.message || 'TLS connection failed',
      });
    });
  });
}
