import crypto from 'crypto';

export type LoginCaptchaMode = 'random' | 'text' | 'math' | 'sequence' | 'slider';
export type ResolvedCaptchaKind = Exclude<LoginCaptchaMode, 'random'>;

export const ALLOWED_CAPTCHA_MODES: readonly LoginCaptchaMode[] = [
  'random',
  'text',
  'math',
  'sequence',
  'slider',
];

const CONCRETE_KINDS: readonly ResolvedCaptchaKind[] = [
  'text',
  'math',
  'sequence',
  'slider',
];

// Unambiguous alphanumeric set (excludes 0/O/1/I/L for human legibility)
const SAFE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_ACTIVE_CHALLENGES = 5000;
const SLIDER_WIDTH = 280;
const SLIDER_HEIGHT = 112;
const SLIDER_PIECE_SIZE = 44;
const SLIDER_TOLERANCE_PX = 8;

// Per-IP issuance rate limit (30 challenges per minute)
const ISSUE_WINDOW_MS = 60 * 1000;
const MAX_ISSUES_PER_WINDOW = 30;
const issueTracker = new Map<string, { count: number; resetAt: number }>();

// Process-scoped signing key (env override or random runtime bytes — never a hardcoded literal)
const CAPTCHA_HMAC_KEY =
  process.env.CAPTCHA_SECRET ||
  process.env.JWT_SECRET ||
  process.env.SESSION_SECRET ||
  crypto.randomBytes(32).toString('hex');

interface StoredChallenge {
  id: string;
  kind: ResolvedCaptchaKind;
  answerHash?: Buffer;
  targetX?: number;
  expiresAt: number;
}

const activeChallenges = new Map<string, StoredChallenge>();

export interface PublicCaptchaChallenge {
  token: string;
  kind: ResolvedCaptchaKind;
  expiresInSec: number;
  imageUrl?: string;
  slider?: {
    backgroundUrl: string;
    pieceUrl: string;
    pieceY: number;
    width: number;
    height: number;
    pieceSize: number;
  };
}

export function normalizeCaptchaMode(value: unknown, fallback: LoginCaptchaMode = 'random'): LoginCaptchaMode {
  if (typeof value === 'string' && (ALLOWED_CAPTCHA_MODES as readonly string[]).includes(value)) {
    return value as LoginCaptchaMode;
  }
  return fallback;
}

/**
 * Converts Persian (۰-۹) and Arabic-Indic (٠-٩) digits to ASCII 0-9.
 */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

function hashAnswer(challengeId: string, canonicalAnswer: string): Buffer {
  return crypto
    .createHmac('sha256', CAPTCHA_HMAC_KEY)
    .update(`${challengeId}:${canonicalAnswer}`)
    .digest();
}

function pruneExpiredChallenges(now: number): void {
  for (const [key, entry] of activeChallenges.entries()) {
    if (entry.expiresAt <= now) {
      activeChallenges.delete(key);
    }
  }
  if (activeChallenges.size >= MAX_ACTIVE_CHALLENGES) {
    const excess = activeChallenges.size - MAX_ACTIVE_CHALLENGES + 100;
    let removed = 0;
    for (const key of activeChallenges.keys()) {
      activeChallenges.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function checkCaptchaIssueRateLimit(ip: string): boolean {
  const now = Date.now();
  const key = (ip || 'unknown').trim().slice(0, 80);
  const existing = issueTracker.get(key);
  if (!existing || existing.resetAt <= now) {
    issueTracker.set(key, { count: 1, resetAt: now + ISSUE_WINDOW_MS });
    // Occasional cleanup if map grows
    if (issueTracker.size > 2000) {
      for (const [k, v] of issueTracker.entries()) {
        if (v.resetAt <= now) issueTracker.delete(k);
      }
    }
    return true;
  }
  if (existing.count >= MAX_ISSUES_PER_WINDOW) {
    return false;
  }
  existing.count += 1;
  return true;
}

function svgToDataUrl(svg: string): string {
  const base64 = Buffer.from(svg, 'utf8').toString('base64');
  return `data:image/svg+xml;base64,${base64}`;
}

function randFloat(min: number, max: number): number {
  const u = crypto.randomInt(0, 10000) / 10000;
  return min + u * (max - min);
}

function getPalette(isLight: boolean) {
  if (isLight) {
    return {
      bg1: '#f8fafc',
      bg2: '#e2e8f0',
      grid: 'rgba(100,116,139,0.14)',
      text: ['#0f172a', '#1e3a8a', '#312e81', '#0f766e', '#7c2d12', '#4c1d95'],
      noise: ['rgba(79,70,229,0.28)', 'rgba(14,165,233,0.28)', 'rgba(100,116,139,0.25)'],
      tileBg: '#ffffff',
      tileBorder: 'rgba(100,116,139,0.35)',
      accent: '#4f46e5',
      muted: '#64748b',
    };
  }
  return {
    bg1: '#0b1220',
    bg2: '#131d33',
    grid: 'rgba(148,163,184,0.10)',
    text: ['#f8fafc', '#a5f3fc', '#c7d2fe', '#a7f3d0', '#fde68a', '#e9d5ff'],
    noise: ['rgba(34,211,238,0.30)', 'rgba(129,140,248,0.32)', 'rgba(148,163,184,0.22)'],
    tileBg: 'rgba(255,255,255,0.06)',
    tileBorder: 'rgba(148,163,184,0.28)',
    accent: '#22d3ee',
    muted: '#94a3b8',
  };
}

function buildNoiseLayer(width: number, height: number, isLight: boolean): string {
  const palette = getPalette(isLight);
  const lines: string[] = [];
  for (let i = 0; i < 4; i++) {
    const x1 = randFloat(-10, width * 0.25).toFixed(1);
    const y1 = randFloat(8, height - 8).toFixed(1);
    const cx1 = randFloat(width * 0.2, width * 0.5).toFixed(1);
    const cy1 = randFloat(0, height).toFixed(1);
    const cx2 = randFloat(width * 0.5, width * 0.85).toFixed(1);
    const cy2 = randFloat(0, height).toFixed(1);
    const x2 = randFloat(width * 0.78, width + 10).toFixed(1);
    const y2 = randFloat(8, height - 8).toFixed(1);
    const stroke = palette.noise[crypto.randomInt(0, palette.noise.length)];
    const sw = randFloat(1.1, 2.0).toFixed(1);
    lines.push(`<path d="M${x1},${y1} C${cx1},${cy1} ${cx2},${cy2} ${x2},${y2}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"/>`);
  }
  const dots: string[] = [];
  for (let i = 0; i < 24; i++) {
    const cx = randFloat(4, width - 4).toFixed(1);
    const cy = randFloat(4, height - 4).toFixed(1);
    const r = randFloat(0.8, 1.9).toFixed(1);
    const fill = palette.noise[crypto.randomInt(0, palette.noise.length)];
    dots.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`);
  }
  return lines.join('') + dots.join('');
}

function renderTextSvg(code: string, isLight: boolean): string {
  const width = 220;
  const height = 64;
  const palette = getPalette(isLight);
  const chars = code.split('');
  const step = 36;
  const startX = 38;

  const glyphNodes = chars
    .map((ch, idx) => {
      const x = (startX + idx * step + randFloat(-3, 3)).toFixed(1);
      const y = (41 + randFloat(-5, 5)).toFixed(1);
      const rot = randFloat(-18, 18).toFixed(1);
      const skew = randFloat(-10, 10).toFixed(1);
      const color = palette.text[crypto.randomInt(0, palette.text.length)];
      const fontSize = crypto.randomInt(25, 30);
      return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y}) skewX(${skew})" fill="${color}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${fontSize}" font-weight="800" text-anchor="middle">${ch}</text>`;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bg1}"/>
      <stop offset="100%" stop-color="${palette.bg2}"/>
    </linearGradient>
    <pattern id="g" width="16" height="16" patternUnits="userSpaceOnUse">
      <path d="M16 0L0 0 0 16" fill="none" stroke="${palette.grid}" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" rx="10" fill="url(#bg)"/>
  <rect width="${width}" height="${height}" rx="10" fill="url(#g)"/>
  ${buildNoiseLayer(width, height, isLight)}
  ${glyphNodes}
</svg>`;
  return svgToDataUrl(svg);
}

function renderMathSvg(expression: string, isLight: boolean): string {
  const width = 220;
  const height = 64;
  const palette = getPalette(isLight);
  const tokens = expression.split(' ');
  const spacing = width / (tokens.length + 1);

  const nodes = tokens
    .map((tok, i) => {
      const x = (spacing * (i + 1) + randFloat(-2.5, 2.5)).toFixed(1);
      const y = (41 + randFloat(-4, 4)).toFixed(1);
      const rot = randFloat(-11, 11).toFixed(1);
      const isSymbol = tok === '+' || tok === '-' || tok === '×' || tok === '=' || tok === '?';
      const color = isSymbol
        ? palette.accent
        : palette.text[crypto.randomInt(0, palette.text.length)];
      const fontSize = tok === '?' ? 28 : 24;
      return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" fill="${color}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${fontSize}" font-weight="800" text-anchor="middle">${tok}</text>`;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bg1}"/>
      <stop offset="100%" stop-color="${palette.bg2}"/>
    </linearGradient>
    <pattern id="g" width="18" height="18" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="${palette.grid}"/>
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" rx="10" fill="url(#bg)"/>
  <rect width="${width}" height="${height}" rx="10" fill="url(#g)"/>
  ${buildNoiseLayer(width, height, isLight)}
  ${nodes}
</svg>`;
  return svgToDataUrl(svg);
}

function renderSequenceSvg(items: string[], isLight: boolean): string {
  const width = 248;
  const height = 66;
  const palette = getPalette(isLight);
  const tileW = 46;
  const tileH = 40;
  const gap = 12;
  const totalW = items.length * tileW + (items.length - 1) * gap;
  const startX = (width - totalW) / 2;
  const baseY = (height - tileH) / 2;

  const tiles = items
    .map((label, idx) => {
      const tx = startX + idx * (tileW + gap);
      const ty = baseY + randFloat(-2, 2);
      const rot = randFloat(-5, 5).toFixed(1);
      const cx = (tx + tileW / 2).toFixed(1);
      const cy = (ty + tileH / 2).toFixed(1);
      const isTarget = label === '?';
      const fill = isTarget ? (isLight ? '#eef2ff' : 'rgba(34,211,238,0.14)') : palette.tileBg;
      const stroke = isTarget ? palette.accent : palette.tileBorder;
      const dash = isTarget ? 'stroke-dasharray="4 3"' : '';
      const textColor = isTarget ? palette.accent : palette.text[idx % palette.text.length];
      return `<g transform="rotate(${rot} ${cx} ${cy})">
        <rect x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" width="${tileW}" height="${tileH}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="${isTarget ? '1.8' : '1.2'}" ${dash}/>
        <text x="${cx}" y="${(ty + 27).toFixed(1)}" fill="${textColor}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${isTarget ? '22' : '19'}" font-weight="800" text-anchor="middle">${label}</text>
      </g>`;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bg1}"/>
      <stop offset="100%" stop-color="${palette.bg2}"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" rx="10" fill="url(#bg)"/>
  <line x1="${startX + 20}" y1="${height / 2}" x2="${startX + totalW - 20}" y2="${height / 2}" stroke="${palette.grid}" stroke-width="2" stroke-dasharray="4 4"/>
  ${buildNoiseLayer(width, height, isLight)}
  ${tiles}
</svg>`;
  return svgToDataUrl(svg);
}

function buildPuzzleShapePath(size: number): string {
  // Clean 44x44 rounded puzzle notch outline with subtle top & right tabs
  const s = size;
  return `M 6 10
    L ${(s * 0.34).toFixed(1)} 10
    A 5.5 5.5 0 1 1 ${(s * 0.66).toFixed(1)} 10
    L ${(s - 8).toFixed(1)} 10
    Q ${(s - 4).toFixed(1)} 10 ${(s - 4).toFixed(1)} 14
    L ${(s - 4).toFixed(1)} ${(s * 0.36).toFixed(1)}
    A 5.5 5.5 0 1 1 ${(s - 4).toFixed(1)} ${(s * 0.66).toFixed(1)}
    L ${(s - 4).toFixed(1)} ${(s - 6).toFixed(1)}
    Q ${(s - 4).toFixed(1)} ${(s - 2).toFixed(1)} ${(s - 8).toFixed(1)} ${(s - 2).toFixed(1)}
    L 6 ${(s - 2).toFixed(1)}
    Q 2 ${(s - 2).toFixed(1)} 2 ${(s - 6).toFixed(1)}
    L 2 14
    Q 2 10 6 10 Z`;
}

function renderSliderAssets(targetX: number, targetY: number, isLight: boolean) {
  const w = SLIDER_WIDTH;
  const h = SLIDER_HEIGHT;
  const size = SLIDER_PIECE_SIZE;
  const notchPath = buildPuzzleShapePath(size);

  const sky1 = isLight ? '#dbeafe' : '#0f172a';
  const sky2 = isLight ? '#ede9fe' : '#1e1b4b';
  const orb = isLight ? '#f59e0b' : '#22d3ee';
  const hill1 = isLight ? '#6366f1' : '#312e81';
  const hill2 = isLight ? '#0ea5e9' : '#0e7490';
  const hill3 = isLight ? '#1e293b' : '#090f1d';
  const lineColor = isLight ? 'rgba(255,255,255,0.45)' : 'rgba(165,243,252,0.20)';

  const orbX = crypto.randomInt(40, 240);
  const orbY = crypto.randomInt(24, 50);

  const bgSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${sky1}"/>
      <stop offset="100%" stop-color="${sky2}"/>
    </linearGradient>
    <linearGradient id="h1" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${hill1}" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="${hill3}" stop-opacity="0.92"/>
    </linearGradient>
    <linearGradient id="h2" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${hill2}" stop-opacity="0.68"/>
      <stop offset="100%" stop-color="${hill3}" stop-opacity="0.95"/>
    </linearGradient>
    <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M24 0L0 0 0 24" fill="none" stroke="${lineColor}" stroke-width="0.6"/>
    </pattern>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#sky)"/>
  <rect width="${w}" height="${h}" fill="url(#grid)"/>
  <circle cx="${orbX}" cy="${orbY}" r="22" fill="${orb}" opacity="${isLight ? '0.32' : '0.18'}"/>
  <circle cx="${orbX}" cy="${orbY}" r="12" fill="${orb}" opacity="${isLight ? '0.68' : '0.45'}"/>
  <path d="M0,${h} L0,76 Q55,34 115,66 T235,52 L${w},72 L${w},${h} Z" fill="url(#h1)"/>
  <path d="M0,${h} L0,88 Q75,58 145,82 T${w},70 L${w},${h} Z" fill="url(#h2)"/>
  <path d="M0,${h} L0,98 Q90,82 180,96 T${w},88 L${w},${h} Z" fill="${hill3}" opacity="0.65"/>
  <g transform="translate(${targetX}, ${targetY})">
    <path d="${notchPath}" fill="${isLight ? 'rgba(15,23,42,0.58)' : 'rgba(2,6,23,0.78)'}" stroke="${isLight ? '#ffffff' : 'rgba(34,211,238,0.85)'}" stroke-width="1.8" stroke-dasharray="3 2"/>
  </g>
</svg>`;

  const pieceSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size + 8}" height="${size + 8}" viewBox="0 0 ${size + 8} ${size + 8}">
  <defs>
    <linearGradient id="pk" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${isLight ? '#4f46e5' : '#22d3ee'}" stop-opacity="0.92"/>
      <stop offset="100%" stop-color="${isLight ? '#06b6d4' : '#6366f1'}" stop-opacity="0.92"/>
    </linearGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#000000" flood-opacity="0.45"/>
    </filter>
  </defs>
  <g filter="url(#sh)">
    <path d="${notchPath}" fill="url(#pk)" stroke="#ffffff" stroke-width="2"/>
    <path d="M18 25 L23 29 L18 33 M23 25 L28 29 L23 33" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.95"/>
  </g>
</svg>`;

  return {
    backgroundUrl: svgToDataUrl(bgSvg),
    pieceUrl: svgToDataUrl(pieceSvg),
    pieceY: targetY,
    width: w,
    height: h,
    pieceSize: size,
  };
}

export function createCaptchaChallenge(
  configuredMode: LoginCaptchaMode = 'random',
  theme: 'light' | 'dark' = 'dark'
): PublicCaptchaChallenge {
  const now = Date.now();
  pruneExpiredChallenges(now);

  const normalizedMode = normalizeCaptchaMode(configuredMode, 'random');
  const kind: ResolvedCaptchaKind =
    normalizedMode === 'random'
      ? CONCRETE_KINDS[crypto.randomInt(0, CONCRETE_KINDS.length)]
      : normalizedMode;

  const isLight = theme === 'light';
  const id = crypto.randomBytes(24).toString('hex');
  const expiresAt = now + CHALLENGE_TTL_MS;

  if (kind === 'text') {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += SAFE_CHARS[crypto.randomInt(0, SAFE_CHARS.length)];
    }
    activeChallenges.set(id, {
      id,
      kind,
      answerHash: hashAnswer(id, code.toUpperCase()),
      expiresAt,
    });
    return {
      token: id,
      kind,
      expiresInSec: Math.floor(CHALLENGE_TTL_MS / 1000),
      imageUrl: renderTextSvg(code, isLight),
    };
  }

  if (kind === 'math') {
    const opIdx = crypto.randomInt(0, 3);
    let a = 0;
    let b = 0;
    let answer = 0;
    let expr = '';
    if (opIdx === 0) {
      a = crypto.randomInt(3, 25);
      b = crypto.randomInt(2, 18);
      answer = a + b;
      expr = `${a} + ${b} = ?`;
    } else if (opIdx === 1) {
      a = crypto.randomInt(12, 35);
      b = crypto.randomInt(2, a - 1);
      answer = a - b;
      expr = `${a} - ${b} = ?`;
    } else {
      a = crypto.randomInt(2, 9);
      b = crypto.randomInt(2, 9);
      answer = a * b;
      expr = `${a} × ${b} = ?`;
    }
    activeChallenges.set(id, {
      id,
      kind,
      answerHash: hashAnswer(id, String(answer)),
      expiresAt,
    });
    return {
      token: id,
      kind,
      expiresInSec: Math.floor(CHALLENGE_TTL_MS / 1000),
      imageUrl: renderMathSvg(expr, isLight),
    };
  }

  if (kind === 'sequence') {
    const start = crypto.randomInt(2, 19);
    const step = crypto.randomInt(2, 9);
    const answer = start + step * 3;
    const items = [String(start), String(start + step), String(start + step * 2), '?'];
    activeChallenges.set(id, {
      id,
      kind,
      answerHash: hashAnswer(id, String(answer)),
      expiresAt,
    });
    return {
      token: id,
      kind,
      expiresInSec: Math.floor(CHALLENGE_TTL_MS / 1000),
      imageUrl: renderSequenceSvg(items, isLight),
    };
  }

  // kind === 'slider'
  const minX = 96;
  const maxX = SLIDER_WIDTH - SLIDER_PIECE_SIZE - 16; // 220
  const targetX = crypto.randomInt(minX, maxX + 1);
  const targetY = crypto.randomInt(24, SLIDER_HEIGHT - SLIDER_PIECE_SIZE - 12);

  activeChallenges.set(id, {
    id,
    kind,
    targetX,
    expiresAt,
  });

  return {
    token: id,
    kind,
    expiresInSec: Math.floor(CHALLENGE_TTL_MS / 1000),
    slider: renderSliderAssets(targetX, targetY, isLight),
  };
}

export interface CaptchaVerifyResult {
  valid: boolean;
  reason?: 'missing' | 'expired' | 'invalid';
}

/**
 * Strictly consumes the challenge on every verification attempt (single-use anti-replay).
 */
export function verifyCaptchaChallenge(tokenRaw: unknown, answerRaw: unknown): CaptchaVerifyResult {
  const token = typeof tokenRaw === 'string' ? tokenRaw.trim() : '';
  if (!token || !/^[a-f0-9]{48}$/.test(token)) {
    return { valid: false, reason: 'missing' };
  }

  const stored = activeChallenges.get(token);
  // Single-use: always delete immediately upon attempt
  activeChallenges.delete(token);

  if (!stored || stored.expiresAt <= Date.now()) {
    return { valid: false, reason: 'expired' };
  }

  if (stored.kind === 'slider') {
    const rawStr = typeof answerRaw === 'number' ? String(answerRaw) : typeof answerRaw === 'string' ? normalizeDigits(answerRaw).trim() : '';
    const parsedX = Number(rawStr);
    if (!rawStr || !Number.isFinite(parsedX) || parsedX < 0 || parsedX > SLIDER_WIDTH) {
      return { valid: false, reason: 'invalid' };
    }
    if (typeof stored.targetX !== 'number') {
      return { valid: false, reason: 'invalid' };
    }
    return Math.abs(parsedX - stored.targetX) <= SLIDER_TOLERANCE_PX
      ? { valid: true }
      : { valid: false, reason: 'invalid' };
  }

  const normalizedInput =
    typeof answerRaw === 'string' || typeof answerRaw === 'number'
      ? normalizeDigits(String(answerRaw)).replace(/\s+/g, '').toUpperCase()
      : '';
  if (!normalizedInput || !stored.answerHash) {
    return { valid: false, reason: 'missing' };
  }

  const candidateHash = hashAnswer(stored.id, normalizedInput);
  if (candidateHash.length !== stored.answerHash.length) {
    return { valid: false, reason: 'invalid' };
  }

  return crypto.timingSafeEqual(candidateHash, stored.answerHash)
    ? { valid: true }
    : { valid: false, reason: 'invalid' };
}
