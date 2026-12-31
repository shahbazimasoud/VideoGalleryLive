import {
  NetworkBackupPackage,
  BackupMetadata,
  BackupScope,
  BackupAuditEntry,
  Device,
  TopologyData,
  DeviceGroup,
  LocalUser,
  LocalGroup,
  ActiveDirectoryConfig,
  AccessPolicy,
  ConfigTemplate
} from '../types';
import {
  loadDeviceGroups,
  saveDeviceGroups,
  loadActiveDirectoryConfig,
  saveActiveDirectoryConfig,
  loadAccessPolicies,
  saveAccessPolicies,
  loadLocalUsers,
  saveLocalUsers,
  loadLocalGroups,
  saveLocalGroups
} from './settingsStorage';
import {
  fetchDevices,
  fetchTopology,
  fetchTemplates,
  fetchRemoteServers,
  exportDatabaseBackupApi,
  restoreDatabaseBackupApi,
  fetchDrSnapshotApi,
  rollbackDrSnapshotApi,
  fetchDrStatusApi,
  fetchServerArchiveBackupsApi,
  getServerArchiveDownloadUrl,
  deleteServerArchiveBackupApi,
  restoreServerArchiveBackupApi,
  createManualServerArchiveBackupApi,
  fetchBackupSchedulesApi,
  createBackupScheduleApi,
  updateBackupScheduleApi,
  deleteBackupScheduleApi,
  runBackupScheduleNowApi,
} from './api';
import { APP_VERSION } from '../appVersion';

const STORAGE_KEYS = {
  SAFETY_SNAPSHOT: 'nettopology_safety_snapshot_v1',
  AUDIT_LOGS: 'nettopology_backup_audit_logs_v1',
  CUSTOM_MAPS: 'nettopology_custom_maps_v2',
  NODE_POSITIONS: 'net_topology_node_positions',
  VIEWPORT: 'net_topology_viewport',
  HIERARCHY: 'nettopology_physical_hierarchy_v2'
};

// ==========================================
// Cryptography & Integrity Helpers
// ==========================================

export async function calculateSha256(text: string): Promise<string> {
  try {
    const enc = new TextEncoder();
    const data = enc.encode(text);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    // Fallback simple checksum
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = (hash << 5) - hash + text.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash).toString(16).padStart(16, '0');
  }
}

// AES-GCM 256-bit Encryption using Web Crypto API
export async function encryptData(
  plainText: string,
  passphrase: string
): Promise<{ encryptedBase64: string; saltHex: string; ivHex: string }> {
  const enc = new TextEncoder();
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));

  // Derive PBKDF2 key from passphrase
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const derivedKey = await window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const encryptedBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    derivedKey,
    enc.encode(plainText)
  );

  // Convert array buffer to base64
  const byteArray = new Uint8Array(encryptedBuffer);
  let binaryString = '';
  for (let i = 0; i < byteArray.byteLength; i++) {
    binaryString += String.fromCharCode(byteArray[i]);
  }
  const encryptedBase64 = window.btoa(binaryString);

  const saltHex = Array.from(salt)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const ivHex = Array.from(iv)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return { encryptedBase64, saltHex, ivHex };
}

// AES-GCM Decryption
export async function decryptData(
  encryptedBase64: string,
  saltHex: string,
  ivHex: string,
  passphrase: string
): Promise<string> {
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  // Convert hex salt and iv back to Uint8Array
  const salt = new Uint8Array(
    saltHex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16))
  );
  const iv = new Uint8Array(
    ivHex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16))
  );

  // Convert base64 to Uint8Array
  const binaryString = window.atob(encryptedBase64);
  const encryptedBytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    encryptedBytes[i] = binaryString.charCodeAt(i);
  }

  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const derivedKey = await window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    derivedKey,
    encryptedBytes
  );

  return dec.decode(decryptedBuffer);
}

// ==========================================
// Backup Package Generation & Collection
// ==========================================

export async function collectBackupPackage(options: {
  scope?: BackupScope;
  sanitizeSecrets?: boolean;
  passphrase?: string;
  createdBy?: string;
  createdRole?: string;
  customNote?: string;
}): Promise<NetworkBackupPackage> {
  const scope: BackupScope = options.scope || 'full';
  const sanitize = !!options.sanitizeSecrets;

  // 1. Attempt authoritative server-side DR export first
  try {
    const apiRes = await exportDatabaseBackupApi({
      scope,
      sanitize,
      encrypt: !!options.passphrase,
      passphrase: options.passphrase,
      customNote: options.customNote,
      format: 'json',
    });
    if (apiRes && apiRes.package) {
      return apiRes.package as NetworkBackupPackage;
    }
  } catch (apiErr) {
    console.warn('Direct server DR export notice, assembling via local fallback:', apiErr);
  }

  // 2. Client-side Fallback Data Collection (only when server DR export is unreachable)
  const localUsers = loadLocalUsers();
  const localGroups = loadLocalGroups();
  let activeDirectory = loadActiveDirectoryConfig();
  const accessPolicies = loadAccessPolicies();

  // 2. Apply Sanitization if requested
  if (sanitize) {
    activeDirectory = {
      ...activeDirectory,
      bindPassword: '••••••••••••'
    };
  }

  // 3. Assemble Package Content based on scope
  const isFull = scope === 'full';
  const isSecRbac = scope === 'security_rbac';

  const rawPayload: Record<string, any> = {};

  if (isFull || isSecRbac) {
    rawPayload.users = localUsers;
    rawPayload.user_groups = localGroups;
    rawPayload.ad_config = activeDirectory;
    rawPayload.access_policies = accessPolicies;
  }

  const payloadString = JSON.stringify(rawPayload);
  const checksum = await calculateSha256(payloadString);

  const scopeLabels: Record<BackupScope, string> = {
    full: 'پکیج جامع بازیابی از فاجعه (Full DR Package)',
    video_gallery: 'گالری ویدیو، دسته‌بندی‌ها و اشتراک اعلان (Video Gallery)',
    podcasts: 'پادکست‌ها، کانال‌ها، تنظیمات و لایک‌ها (Podcasts)',
    analytics: 'آمار و رویدادهای تحلیلی ویدیو و پادکست (Analytics)',
    security_rbac: 'کاربران، گروه‌ها، دسترسی‌ها، 2FA، لیست مسدودی و تاییدیه‌ها',
    panel_settings: 'تنظیمات پنل (عمومی، ایمیل، SSL، APIها، چیدمان و بکاپ)',
    reports_logs: 'گزارش‌های ویدیوها و لاگ‌های ممیزی'
  };

  const metadata: BackupMetadata = {
    version: '3.1-vg',
    appVersion: APP_VERSION,
    timestamp: new Date().toISOString(),
    createdAt: new Date().toLocaleString('fa-IR'),
    createdBy: options.createdBy || 'مدیر سامانه (Admin)',
    createdRole: options.createdRole || 'Super Administrator',
    scope,
    scopeLabel: scopeLabels[scope],
    isEncrypted: !!options.passphrase,
    isSanitized: sanitize,
    checksumSha256: checksum,
    counts: {
      videos: 0,
      categories: 0,
      subscriptions: 0,
      podcastEpisodes: 0,
      podcastCategories: 0,
      videoAnalyticsEvents: 0,
      podcastAnalyticsEvents: 0,
      users: rawPayload.users ? rawPayload.users.length : 0,
      userGroups: rawPayload.user_groups ? rawPayload.user_groups.length : 0,
      accessPolicies: rawPayload.access_policies ? rawPayload.access_policies.length : 0,
      panelSettings: 0,
      videoReports: 0,
      auditLogs: 0,
      hasActiveDirectory: !!rawPayload.ad_config,
    },
    environment: {
      hostname: window.location.hostname,
      userAgent: navigator.userAgent.substring(0, 80)
    }
  };

  // 4. Encrypt if passphrase provided
  if (options.passphrase && options.passphrase.trim().length > 0) {
    const { encryptedBase64, saltHex, ivHex } = await encryptData(
      payloadString,
      options.passphrase.trim()
    );

    return {
      format: 'videogallery-backup-v3',
      metadata,
      encryptedData: encryptedBase64,
      salt: saltHex,
      iv: ivHex
    };
  }

  // Unencrypted package
  return {
    format: 'videogallery-backup-v3',
    metadata,
    data: rawPayload
  };
}

export function downloadBackupPackage(pkg: NetworkBackupPackage, customName?: string) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const ext = pkg.metadata.isEncrypted ? 'enc.json' : 'json';
  const defaultName = `videogallery-backup-${pkg.metadata.scope}-${timestamp}.${ext}`;
  const fileName = customName || defaultName;

  const jsonBlob = new Blob([JSON.stringify(pkg, null, 2)], {
    type: 'application/json'
  });
  const url = URL.createObjectURL(jsonBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ==========================================
// Inspection & Verification of Incoming Backup
// ==========================================

export async function inspectBackupFile(
  fileContent: string,
  passphrase?: string,
  isEn: boolean = false
): Promise<{
  valid: boolean;
  isEncrypted: boolean;
  needsPassphrase: boolean;
  metadata?: BackupMetadata;
  unpackedData?: any;
  error?: string;
  checksumMatched: boolean;
}> {
  try {
    const parsed = JSON.parse(fileContent);

    const isSupportedFormat =
      parsed &&
      (parsed.format === 'videogallery-backup-v3' ||
        parsed.format === 'nettopology-backup-v1' ||
        parsed.format === 'nettopology-backup-v2' ||
        (parsed.metadata && typeof parsed.metadata === 'object'));

    if (!isSupportedFormat || !parsed.metadata) {
      return {
        valid: false,
        isEncrypted: false,
        needsPassphrase: false,
        checksumMatched: false,
        error: isEn
          ? 'Invalid file format. Only valid VideoGallery backup packages are supported.'
          : 'فرمت فایل معتبر نیست. تنها فایل‌های پشتیبان معتبر تولید شده توسط سامانه گالری ویدیو پشتیبانی می‌شوند.'
      };
    }

    const metadata: BackupMetadata = parsed.metadata;

    // Check if encrypted
    if (metadata.isEncrypted || parsed.encryptedData) {
      if (!passphrase) {
        return {
          valid: true,
          isEncrypted: true,
          needsPassphrase: true,
          metadata,
          checksumMatched: false
        };
      }

      // Try decrypting
      try {
        const decryptedJson = await decryptData(
          parsed.encryptedData,
          parsed.salt,
          parsed.iv,
          passphrase
        );
        const unpacked = JSON.parse(decryptedJson);

        // Verify SHA-256
        const recomputedHash = await calculateSha256(decryptedJson);
        const checksumMatched = recomputedHash === metadata.checksumSha256;

        return {
          valid: true,
          isEncrypted: true,
          needsPassphrase: false,
          metadata,
          unpackedData: unpacked,
          checksumMatched
        };
      } catch (e) {
        return {
          valid: false,
          isEncrypted: true,
          needsPassphrase: true,
          checksumMatched: false,
          error: isEn
            ? 'Incorrect passphrase or corrupted backup package.'
            : 'رمز عبور وارد شده جهت رمزگشایی فایل بکاپ نادرست است یا محتوا مخدوش شده است.'
        };
      }
    }

    // Unencrypted package verification: support parsed.data or direct payload
    let dataPayload: any;
    if (parsed.data && typeof parsed.data === 'object') {
      dataPayload = parsed.data;
    } else {
      const { format, metadata: meta, ...rest } = parsed;
      dataPayload = rest;
    }

    const recomputedHash = await calculateSha256(JSON.stringify(dataPayload));
    const checksumMatched = recomputedHash === metadata.checksumSha256;

    return {
      valid: true,
      isEncrypted: false,
      needsPassphrase: false,
      metadata,
      unpackedData: dataPayload,
      checksumMatched
    };
  } catch (err: any) {
    return {
      valid: false,
      isEncrypted: false,
      needsPassphrase: false,
      checksumMatched: false,
      error: isEn
        ? `Failed to parse JSON file: ${err.message}`
        : `فایل JSON خوانده نشد: ${err.message}`
    };
  }
}

// ==========================================
// Safety Snapshot & Rollback
// ==========================================

export async function createLocalSafetySnapshot(): Promise<void> {
  try {
    const snapshot = await collectBackupPackage({
      scope: 'full',
      createdBy: 'Auto-Safety Snapshot System',
      createdRole: 'Disaster Recovery Guard',
      customNote: 'Safety Point before restore'
    });
    localStorage.setItem(STORAGE_KEYS.SAFETY_SNAPSHOT, JSON.stringify(snapshot));
  } catch (e) {
    console.warn('Failed to generate safety rollback snapshot:', e);
  }
}

export function getSafetySnapshot(): NetworkBackupPackage | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SAFETY_SNAPSHOT);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return null;
}

export function clearSafetySnapshot(): void {
  localStorage.removeItem(STORAGE_KEYS.SAFETY_SNAPSHOT);
}

// ==========================================
// Restore Execution
// ==========================================

export async function executeRestore(
  unpackedPayload: Record<string, any>,
  mode: 'overwrite' | 'merge' = 'overwrite',
  isEn: boolean = false
): Promise<{ success: boolean; message: string; details: string }> {
  // 1. Create safety snapshot first!
  await createLocalSafetySnapshot();

  const actualData = (unpackedPayload && unpackedPayload.data && typeof unpackedPayload.data === 'object')
    ? unpackedPayload.data
    : (unpackedPayload || {});

  // 2. Restore Client-side components in localStorage
  if (actualData.customMaps && Array.isArray(actualData.customMaps)) {
    if (mode === 'overwrite') {
      localStorage.setItem(
        STORAGE_KEYS.CUSTOM_MAPS,
        JSON.stringify(actualData.customMaps)
      );
    } else {
      try {
        const existing = JSON.parse(
          localStorage.getItem(STORAGE_KEYS.CUSTOM_MAPS) || '[]'
        );
        const existingIds = new Set(existing.map((m: any) => m.id));
        const toAdd = actualData.customMaps.filter((m: any) => !existingIds.has(m.id));
        localStorage.setItem(
          STORAGE_KEYS.CUSTOM_MAPS,
          JSON.stringify([...existing, ...toAdd])
        );
      } catch (e) {}
    }
  }

  if (actualData.nodePositions) {
    localStorage.setItem(
      STORAGE_KEYS.NODE_POSITIONS,
      JSON.stringify(actualData.nodePositions)
    );
  }

  if (actualData.viewport) {
    localStorage.setItem(
      STORAGE_KEYS.VIEWPORT,
      JSON.stringify(actualData.viewport)
    );
  }

  if (actualData.physicalHierarchy) {
    localStorage.setItem(
      STORAGE_KEYS.HIERARCHY,
      JSON.stringify(actualData.physicalHierarchy)
    );
  }

  if (actualData.deviceGroups && Array.isArray(actualData.deviceGroups)) {
    if (mode === 'overwrite') {
      saveDeviceGroups(actualData.deviceGroups);
    } else {
      const existing = loadDeviceGroups();
      const existingIds = new Set(existing.map((g) => g.id));
      const toAdd = actualData.deviceGroups.filter((g: any) => !existingIds.has(g.id));
      saveDeviceGroups([...existing, ...toAdd]);
    }
  }

  if (actualData.localUsers && Array.isArray(actualData.localUsers)) {
    if (mode === 'overwrite') {
      saveLocalUsers(actualData.localUsers);
    } else {
      const existing = loadLocalUsers();
      const existingIds = new Set(existing.map((u) => u.id));
      const toAdd = actualData.localUsers.filter((u: any) => !existingIds.has(u.id));
      saveLocalUsers([...existing, ...toAdd]);
    }
  }

  if (actualData.localGroups && Array.isArray(actualData.localGroups)) {
    if (mode === 'overwrite') {
      saveLocalGroups(actualData.localGroups);
    } else {
      const existing = loadLocalGroups();
      const existingIds = new Set(existing.map((g) => g.id));
      const toAdd = actualData.localGroups.filter((g: any) => !existingIds.has(g.id));
      saveLocalGroups([...existing, ...toAdd]);
    }
  }

  if (actualData.activeDirectory && typeof actualData.activeDirectory === 'object') {
    saveActiveDirectoryConfig(actualData.activeDirectory, { replaceSyncedObjects: true });
  }

  if (actualData.accessPolicies && Array.isArray(actualData.accessPolicies)) {
    if (mode === 'overwrite') {
      saveAccessPolicies(actualData.accessPolicies);
    } else {
      const existing = loadAccessPolicies();
      const existingIds = new Set(existing.map((p) => p.id));
      const toAdd = actualData.accessPolicies.filter((p: any) => !existingIds.has(p.id));
      saveAccessPolicies([...existing, ...toAdd]);
    }
  }

  // 3. Authoritative Server DR Restore Call
  const serverResult = await restoreDatabaseBackupApi({
    package: actualData,
    mode,
  });

  const durationText = serverResult?.durationMs ? ` (${serverResult.durationMs}ms)` : '';
  const snapshotText = serverResult?.snapshotId
    ? (isEn ? ` | Restore Point: ${serverResult.snapshotId}` : ` | نقطه بازیابی: ${serverResult.snapshotId}`)
    : '';

  const defaultDetails = isEn
    ? 'Safety Rollback Snapshot created successfully on the server.'
    : 'نقطه بازیابی ایمن (Safety Rollback Snapshot) در سرور ایجاد شد.';

  const defaultMsg = isEn
    ? (mode === 'overwrite'
        ? 'Database, video gallery metadata, users, and panel settings were fully restored successfully.'
        : 'Backup package data was successfully merged into the current panel.')
    : (mode === 'overwrite'
        ? 'پایگاه داده، متادیتای گالری ویدیو، کاربران و تنظیمات پنل با موفقیت جایگزین و بازیابی شدند.'
        : 'داده‌های پشتیبان با موفقیت با سیستم فعلی ادغام گردیدند.');

  return {
    success: true,
    message: isEn ? (serverResult?.message_en || defaultMsg) : (serverResult?.message || defaultMsg),
    details: ((serverResult as any)?.details || defaultDetails) + durationText + snapshotText
  };
}

export {
  exportDatabaseBackupApi,
  restoreDatabaseBackupApi,
  fetchDrSnapshotApi,
  rollbackDrSnapshotApi,
  fetchDrStatusApi,
  fetchServerArchiveBackupsApi,
  getServerArchiveDownloadUrl,
  deleteServerArchiveBackupApi,
  restoreServerArchiveBackupApi,
  createManualServerArchiveBackupApi,
  fetchBackupSchedulesApi,
  createBackupScheduleApi,
  updateBackupScheduleApi,
  deleteBackupScheduleApi,
  runBackupScheduleNowApi,
};

// ==========================================
// Audit Logging
// ==========================================

export function loadBackupAuditLogs(): BackupAuditEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AUDIT_LOGS);
    if (raw) return JSON.parse(raw);
  } catch (e) {}

  return [];
}

export function logBackupAudit(entry: Omit<BackupAuditEntry, 'id' | 'timestamp'>): void {
  try {
    const logs = loadBackupAuditLogs();
    const newEntry: BackupAuditEntry = {
      ...entry,
      id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toLocaleString('fa-IR')
    };
    const updated = [newEntry, ...logs].slice(0, 50); // Keep last 50 entries
    localStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to log backup audit:', e);
  }
}

export function clearBackupAuditLogs(): void {
  localStorage.removeItem(STORAGE_KEYS.AUDIT_LOGS);
}
