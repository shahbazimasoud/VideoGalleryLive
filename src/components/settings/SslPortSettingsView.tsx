import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Lock,
  Unlock,
  Globe,
  Server,
  Upload,
  KeyRound,
  FileText,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Copy,
  Check,
  Download,
  RefreshCw,
  Trash2,
  Activity,
  Terminal,
  Sparkles,
  CalendarClock,
  ArrowRightLeft,
} from 'lucide-react';
import { useLanguage } from '../../i18n';
import { useAuth } from '../../context/AuthContext';
import { isUserSuperAdmin } from '../../utils/rbac';
import { getAuthHeaders } from '../../services/settingsStorage';
import { FieldInfoTooltip } from '../common/FieldInfoTooltip';
import { DeleteConfirmModal } from '../common/DeleteConfirmModal';
import { AppToast, AppToastMessage } from '../common/AppToast';

interface SslCertSummary {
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

interface SslInspectionResult {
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

interface SslApplyStep {
  id: string;
  titleFa: string;
  titleEn: string;
  status: 'ok' | 'warning' | 'error' | 'skipped';
  detailFa: string;
  detailEn: string;
}

interface HostProxyEnvironment {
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

interface SslTlsConfig {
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

interface SslLiveTestResult {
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

interface SslPortSettingsViewProps {
  isLightMode?: boolean;
}

const PORT_PRESETS = [
  { port: 443, labelFa: '443 (HTTPS استاندارد — بدون پورت)', labelEn: '443 (HTTPS Standard — No Port)', ssl: true },
  { port: 80, labelFa: '80 (HTTP — بدون پورت)', labelEn: '80 (HTTP — No Port)', ssl: false },
  { port: 8443, labelFa: '8443 (HTTPS جایگزین)', labelEn: '8443 (Alt HTTPS)', ssl: true },
  { port: 9443, labelFa: '9443 (HTTPS اختصاصی)', labelEn: '9443 (Custom HTTPS)', ssl: true },
];

export const SslPortSettingsView: React.FC<SslPortSettingsViewProps> = ({ isLightMode = false }) => {
  const { isRtl, isEn } = useLanguage();
  const { user, effectivePolicy } = useAuth();
  const isSuperAdmin = isUserSuperAdmin(user, effectivePolicy);

  const [isLoading, setIsLoading] = useState(true);
  const [config, setConfig] = useState<SslTlsConfig | null>(null);
  const [environment, setEnvironment] = useState<HostProxyEnvironment | null>(null);
  const [nginxConfig, setNginxConfig] = useState('');
  const [manualCommand, setManualCommand] = useState('');

  // Form state
  const [enableSsl, setEnableSsl] = useState(true);
  const [domain, setDomain] = useState('');
  const [publicPort, setPublicPort] = useState<string>('443');
  const [httpRedirectPort, setHttpRedirectPort] = useState<string>('80');
  const [enableHttpRedirect, setEnableHttpRedirect] = useState(true);
  const [enableHsts, setEnableHsts] = useState(true);
  const [updateInternalPort, setUpdateInternalPort] = useState(false);
  const [newInternalPort, setNewInternalPort] = useState<string>('3000');

  // Certificate inputs (in memory only, private key never returned from server)
  const [certPem, setCertPem] = useState('');
  const [privateKeyPem, setPrivateKeyPem] = useState('');
  const [chainPem, setChainPem] = useState('');
  const [certFileName, setCertFileName] = useState('');
  const [keyFileName, setKeyFileName] = useState('');
  const [chainFileName, setChainFileName] = useState('');

  // Actions & results
  const [isInspecting, setIsInspecting] = useState(false);
  const [inspection, setInspection] = useState<SslInspectionResult | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [applySteps, setApplySteps] = useState<SslApplyStep[]>([]);
  const [isTesting, setIsTesting] = useState(false);
  const [liveTest, setLiveTest] = useState<SslLiveTestResult | null>(null);
  const [isDisabling, setIsDisabling] = useState(false);
  const [showDisableModal, setShowDisableModal] = useState(false);
  const [deleteFilesOnDisable, setDeleteFilesOnDisable] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'nginx' | 'cmd' | null>(null);
  const [toast, setToast] = useState<AppToastMessage | null>(null);
  const [activeCodeTab, setActiveCodeTab] = useState<'command' | 'nginx'>('command');

  const certInputRef = useRef<HTMLInputElement | null>(null);
  const keyInputRef = useRef<HTMLInputElement | null>(null);
  const chainInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((type: AppToastMessage['type'], text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const applyServerStatusPayload = useCallback((data: any) => {
    if (data?.config) {
      const cfg: SslTlsConfig = data.config;
      setConfig(cfg);
      setDomain((prev) => (prev === '' ? cfg.domain || '' : prev));
      setPublicPort(String(cfg.publicPort || 443));
      setHttpRedirectPort(String(cfg.httpRedirectPort || 80));
      setEnableHttpRedirect(cfg.enableHttpRedirect !== false);
      setEnableHsts(cfg.enableHsts !== false);
      setEnableSsl(cfg.enabled || cfg.hasCertificate || true);
      setNewInternalPort(String(cfg.internalPort || data?.environment?.internalAppPort || 3000));
      if (Array.isArray(cfg.lastSteps) && cfg.lastSteps.length > 0) {
        setApplySteps(cfg.lastSteps);
      }
    }
    if (data?.environment) setEnvironment(data.environment);
    if (typeof data?.nginxConfig === 'string') setNginxConfig(data.nginxConfig);
    if (typeof data?.manualCommand === 'string') setManualCommand(data.manualCommand);
  }, []);

  const loadStatus = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/system/ssl/status', {
        headers: getAuthHeaders(),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setConfig(data.config);
        setEnvironment(data.environment);
        setNginxConfig(data.nginxConfig || '');
        setManualCommand(data.manualCommand || '');
        if (data.config) {
          setDomain(data.config.domain || (typeof window !== 'undefined' ? window.location.hostname : ''));
          setPublicPort(String(data.config.publicPort || 443));
          setHttpRedirectPort(String(data.config.httpRedirectPort || 80));
          setEnableHttpRedirect(data.config.enableHttpRedirect !== false);
          setEnableHsts(data.config.enableHsts !== false);
          setEnableSsl(data.config.enabled || !data.config.lastAppliedAt ? true : Boolean(data.config.enabled));
          setNewInternalPort(String(data.config.internalPort || data.environment?.internalAppPort || 3000));
          setApplySteps(Array.isArray(data.config.lastSteps) ? data.config.lastSteps : []);
        }
      } else {
        showToast('error', data?.error || (isEn ? 'Failed to load SSL status.' : 'دریافت وضعیت SSL ناموفق بود.'));
      }
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Network error loading SSL status.' : 'خطای ارتباط با سرور در دریافت وضعیت SSL.'));
    } finally {
      setIsLoading(false);
    }
  }, [isEn, showToast]);

  useEffect(() => {
    if (isSuperAdmin) {
      void loadStatus();
    } else {
      setIsLoading(false);
    }
  }, [isSuperAdmin, loadStatus]);

  const readFileIntoState = (file: File, target: 'cert' | 'key' | 'chain') => {
    if (file.size > 2 * 1024 * 1024) {
      showToast('error', isEn ? 'File is too large (max 2 MB).' : 'حجم فایل بیش از حد مجاز است (حداکثر ۲ مگابایت).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '').trim();
      if (target === 'cert') {
        setCertPem(content);
        setCertFileName(file.name);
        setInspection(null);
      } else if (target === 'key') {
        setPrivateKeyPem(content);
        setKeyFileName(file.name);
        setInspection(null);
      } else {
        setChainPem(content);
        setChainFileName(file.name);
        setInspection(null);
      }
    };
    reader.onerror = () => {
      showToast('error', isEn ? 'Failed to read selected file.' : 'خطا در خواندن فایل انتخاب‌شده.');
    };
    reader.readAsText(file);
  };

  const handleDropFile = (e: React.DragEvent, target: 'cert' | 'key' | 'chain') => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer?.files?.[0];
    if (file) readFileIntoState(file, target);
  };

  const handleInspect = async () => {
    if (!certPem.trim()) {
      showToast('error', isEn ? 'Please upload or paste a PEM certificate first.' : 'لطفاً ابتدا فایل یا متن گواهی (PEM/CRT) را وارد کنید.');
      return;
    }
    setIsInspecting(true);
    try {
      const res = await fetch('/api/system/ssl/inspect', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ certPem, privateKeyPem, chainPem, domain }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.inspection) {
        setInspection(data.inspection);
        if (data.inspection.valid) {
          showToast(
            'success',
            isEn
              ? `Certificate validated (${data.inspection.cert?.isWildcard ? 'Wildcard' : 'Single-Domain'}).`
              : `گواهی با موفقیت اعتبارسنجی شد (${data.inspection.cert?.isWildcard ? 'وایلدکارت / Wildcard' : 'تک‌دامنه / Single'}).`
          );
        } else {
          showToast('error', (isEn ? data.inspection.errorsEn : data.inspection.errorsFa)?.[0] || (isEn ? 'Certificate validation failed.' : 'اعتبارسنجی گواهی ناموفق بود.'));
        }
      } else {
        showToast('error', data?.error || (isEn ? 'Inspection failed.' : 'خطا در بررسی گواهی.'));
      }
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Network error.' : 'خطای ارتباط با سرور.'));
    } finally {
      setIsInspecting(false);
    }
  };

  const handleApply = async () => {
    const parsedPort = parseInt(publicPort, 10);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      showToast('error', isEn ? 'Access port must be between 1 and 65535.' : 'پورت دسترسی باید بین ۱ تا ۶۵۵۳۵ باشد.');
      return;
    }
    const parsedRedir = parseInt(httpRedirectPort, 10);
    if (!Number.isInteger(parsedRedir) || parsedRedir < 1 || parsedRedir > 65535) {
      showToast('error', isEn ? 'HTTP redirect port must be between 1 and 65535.' : 'پورت ریدایرکت HTTP باید بین ۱ تا ۶۵۵۳۵ باشد.');
      return;
    }
    if (enableSsl && !certPem.trim() && !config?.hasCertificate) {
      showToast('error', isEn ? 'Please upload or paste a certificate (PEM/CRT).' : 'لطفاً فایل یا متن گواهی SSL را وارد کنید.');
      return;
    }
    if (enableSsl && !privateKeyPem.trim() && !config?.hasPrivateKey) {
      showToast('error', isEn ? 'Please upload or paste the matching Private Key.' : 'لطفاً فایل یا متن کلید خصوصی (Private Key) را وارد کنید.');
      return;
    }

    setIsApplying(true);
    try {
      const res = await fetch('/api/system/ssl/apply', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          domain,
          publicPort: parsedPort,
          httpRedirectPort: parsedRedir,
          enableHttpRedirect,
          enableHsts,
          enableSsl,
          certPem: certPem.trim() || undefined,
          privateKeyPem: privateKeyPem.trim() || undefined,
          chainPem: chainPem.trim() || undefined,
          updateInternalPort,
          newInternalPort: updateInternalPort ? parseInt(newInternalPort, 10) : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data?.steps)) setApplySteps(data.steps);
      if (data?.inspection) setInspection(data.inspection);
      applyServerStatusPayload(data);

      if (res.ok && data?.success) {
        // Clear in-memory key after successful upload for security hygiene
        setPrivateKeyPem('');
        setKeyFileName('');
        if (data.mode === 'applied') {
          showToast(
            'success',
            isEn
              ? `SSL & port ${parsedPort} applied and Nginx reloaded successfully.`
              : `گواهی SSL و پورت ${parsedPort} با موفقیت روی سرور اعمال و Nginx بارگذاری مجدد شد.`
          );
        } else {
          showToast(
            'info',
            isEn
              ? 'Files & Nginx config saved. Run the provided command on the host server to finish applying.'
              : 'فایل‌های گواهی و کانفیگ Nginx ذخیره شدند. برای اعمال نهایی روی سرور اصلی، دستور آماده پایین را اجرا کنید.'
          );
          setActiveCodeTab('command');
        }
      } else {
        showToast(
          'error',
          (isEn ? data?.error : data?.errorFa || data?.error) ||
            (isEn ? 'Failed to apply SSL configuration.' : 'اعمال تنظیمات SSL ناموفق بود.')
        );
      }
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Network error applying SSL.' : 'خطای ارتباط هنگام اعمال تنظیمات.'));
    } finally {
      setIsApplying(false);
    }
  };

  const handleTestLiveTls = async () => {
    const targetHost = domain.trim() || (typeof window !== 'undefined' ? window.location.hostname : '');
    const targetPort = parseInt(publicPort, 10) || 443;
    if (!targetHost) {
      showToast('error', isEn ? 'Enter a domain or hostname first.' : 'لطفاً ابتدا دامنه یا آدرس میزبان را وارد کنید.');
      return;
    }
    setIsTesting(true);
    setLiveTest(null);
    try {
      const res = await fetch('/api/system/ssl/test', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ host: targetHost, port: targetPort }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.result) {
        setLiveTest(data.result);
        if (data.result.reachable && data.result.authorized) {
          showToast('success', isEn ? `Live TLS verified on ${targetHost}:${targetPort}` : `اتصال TLS معتبر روی ${targetHost}:${targetPort} تایید شد.`);
        } else if (data.result.reachable) {
          showToast('info', isEn ? 'TLS endpoint responded, with certificate trust warning.' : 'پاسخ TLS دریافت شد، اما هشدار اعتماد گواهی وجود دارد.');
        } else {
          showToast('error', data.result.error || (isEn ? 'TLS endpoint unreachable.' : 'ارتباط TLS برقرار نشد.'));
        }
      }
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'TLS probe failed.' : 'آزمون اتصال TLS ناموفق بود.'));
    } finally {
      setIsTesting(false);
    }
  };

  const handleConfirmDisable = async () => {
    setIsDisabling(true);
    try {
      const res = await fetch('/api/system/ssl/disable', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ deleteFiles: deleteFilesOnDisable }),
      });
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data?.steps)) setApplySteps(data.steps);
      applyServerStatusPayload(data);
      if (res.ok && data?.success) {
        setEnableSsl(false);
        if (deleteFilesOnDisable) {
          setCertPem('');
          setPrivateKeyPem('');
          setChainPem('');
          setCertFileName('');
          setKeyFileName('');
          setChainFileName('');
          setInspection(null);
        }
        showToast('success', isEn ? 'SSL configuration disabled.' : 'تنظیمات SSL غیرفعال شد.');
      } else {
        showToast('error', data?.error || (isEn ? 'Failed to disable SSL.' : 'غیرفعال‌سازی SSL ناموفق بود.'));
      }
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Network error.' : 'خطای ارتباط با سرور.'));
    } finally {
      setIsDisabling(false);
      setShowDisableModal(false);
      setDeleteFilesOnDisable(false);
    }
  };

  const handleCopy = async (target: 'nginx' | 'cmd', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      showToast('success', isEn ? 'Copied to clipboard.' : 'در حافظه موقت کپی شد.');
      window.setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      showToast('error', isEn ? 'Copy failed.' : 'کپی انجام نشد.');
    }
  };

  const handleDownloadNginxConfig = async () => {
    try {
      const res = await fetch('/api/system/ssl/nginx-config?download=1', {
        headers: getAuthHeaders(),
      });
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'videogallery.nginx.conf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('success', isEn ? 'Nginx config downloaded.' : 'فایل پیکربندی Nginx دانلود شد.');
    } catch {
      showToast('error', isEn ? 'Could not download config file.' : 'دانلود فایل کانفیگ ناموفق بود.');
    }
  };

  // Compute preview access URL
  const parsedPortNum = parseInt(publicPort, 10) || (enableSsl ? 443 : 80);
  const effectiveProto = enableSsl ? 'https' : 'http';
  const isPortHidden = (enableSsl && parsedPortNum === 443) || (!enableSsl && parsedPortNum === 80);
  const displayHost = domain.trim() || (typeof window !== 'undefined' ? window.location.hostname : 'example.com');
  const previewAccessUrl = `${effectiveProto}://${displayHost}${isPortHidden ? '' : `:${parsedPortNum}`}`;

  const activeCert = inspection?.cert || config?.certSummary || null;

  // Theme helper classes
  const cardCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-800 shadow-xs'
    : 'bg-slate-900/75 border-white/10 text-slate-100 shadow-xl';
  const subCardCls = isLightMode
    ? 'bg-slate-50 border-slate-200 text-slate-700'
    : 'bg-slate-950/60 border-white/10 text-slate-200';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-cyan-500 focus:ring-cyan-500/20'
    : 'bg-slate-950/80 border-slate-700 text-white placeholder-slate-500 focus:border-cyan-400 focus:ring-cyan-400/20';
  const labelCls = isLightMode ? 'text-slate-700' : 'text-slate-300';
  const mutedCls = isLightMode ? 'text-slate-500' : 'text-slate-400';

  if (!isSuperAdmin) {
    return (
      <div dir={isRtl ? 'rtl' : 'ltr'} className="max-w-3xl mx-auto px-4 py-12 text-center">
        <div className={`rounded-2xl border p-8 ${cardCls}`}>
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto mb-3" />
          <h2 className="text-base font-bold mb-1">
            {isEn ? 'Super Administrator Access Required' : 'نیاز به دسترسی مدیر ارشد سامانه'}
          </h2>
          <p className={`text-xs ${mutedCls}`}>
            {isEn
              ? 'Only Super Administrators can manage SSL/TLS certificates and access ports.'
              : 'تنها مدیران ارشد سامانه مجاز به مدیریت گواهی SSL/TLS و پورت دسترسی پنل هستند.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="max-w-7xl mx-auto px-3 sm:px-6 py-4 space-y-5">
      {/* Page Header */}
      <div className={`rounded-2xl border p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${cardCls}`}>
        <div className="flex items-start gap-3.5 min-w-0">
          <div className={`p-3 rounded-2xl border shrink-0 ${isLightMode ? 'bg-cyan-50 border-cyan-200 text-cyan-700' : 'bg-cyan-500/15 border-cyan-400/30 text-cyan-300'}`}>
            <Lock className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2">
              <h1 className="text-base sm:text-lg font-bold">
                {isEn ? 'SSL/TLS Certificate & Access Port' : 'مدیریت گواهی SSL/TLS و پورت دسترسی پنل'}
              </h1>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${isLightMode ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30'}`}>
                TLS 1.2 / 1.3
              </span>
            </div>
            <p className={`text-xs mt-1 leading-relaxed ${mutedCls}`}>
              {isEn
                ? 'Install a Wildcard (*.domain.com) or Single-Domain certificate for the entire panel and frontend, configure standard port 443 (portless HTTPS access), and generate or automatically reload Nginx.'
                : 'گواهی SSL از نوع وایلدکارت (*.example.com) یا تک‌دامنه را برای کل پنل و صفحه عمومی بارگذاری کنید، پورت دسترسی را روی ۴۴۳ قرار دهید (ورود مستقیم بدون نوشتن پورت) و پیکربندی Nginx را به‌صورت خودکار یا با دستور آماده روی سرور اعمال نمایید.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={isLoading}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition cursor-pointer disabled:opacity-50 ${
              isLightMode
                ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Refresh' : 'بروزرسانی'}</span>
          </button>
        </div>
      </div>

      {/* Status Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* Access URL Card */}
        <div className={`rounded-2xl border p-4 space-y-2 ${cardCls}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-medium ${mutedCls}`}>
              {isEn ? 'Panel Access URL' : 'نشانی دسترسی کاربران'}
            </span>
            <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
          </div>
          <div className="font-mono text-xs sm:text-sm font-bold truncate" dir="ltr">
            {previewAccessUrl}
          </div>
          <div className="flex items-center gap-1.5">
            {isPortHidden ? (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${isLightMode ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'}`}>
                <CheckCircle2 className="w-3 h-3" />
                {isEn ? 'No port needed in URL' : 'بدون نیاز به پورت در آدرس'}
              </span>
            ) : (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${isLightMode ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-amber-500/15 text-amber-300 border-amber-400/30'}`}>
                <AlertTriangle className="w-3 h-3" />
                {isEn ? `Custom port :${parsedPortNum}` : `نیازمند پورت :${parsedPortNum}`}
              </span>
            )}
          </div>
        </div>

        {/* Certificate Type Card */}
        <div className={`rounded-2xl border p-4 space-y-2 ${cardCls}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-medium ${mutedCls}`}>
              {isEn ? 'Certificate Type' : 'نوع گواهی فعال'}
            </span>
            {activeCert ? (
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </div>
          <div className="text-sm font-bold truncate">
            {activeCert
              ? activeCert.isWildcard
                ? isEn ? 'Wildcard SSL' : 'گواهی وایلدکارت (Wildcard)'
                : isEn ? 'Single-Domain SSL' : 'گواهی تک‌دامنه (Single)'
              : isEn ? 'Not Configured' : 'هنوز ثبت نشده'}
          </div>
          <div className={`text-[11px] font-mono truncate ${mutedCls}`} dir="ltr">
            {activeCert?.commonName || (isEn ? 'Upload PEM/CRT below' : 'فایل گواهی را پایین بارگذاری کنید')}
          </div>
        </div>

        {/* Expiry Card */}
        <div className={`rounded-2xl border p-4 space-y-2 ${cardCls}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-medium ${mutedCls}`}>
              {isEn ? 'Certificate Validity' : 'اعتبار و زمان انقضا'}
            </span>
            <CalendarClock className="w-4 h-4 text-indigo-400 shrink-0" />
          </div>
          <div className="text-sm font-bold">
            {activeCert ? (
              <span
                className={
                  activeCert.isExpired || activeCert.daysRemaining <= 0
                    ? 'text-rose-500'
                    : activeCert.daysRemaining <= 30
                    ? 'text-amber-500'
                    : 'text-emerald-500'
                }
              >
                {activeCert.isExpired
                  ? isEn ? 'Expired' : 'منقضی شده'
                  : isEn
                  ? `${activeCert.daysRemaining} days left`
                  : `${activeCert.daysRemaining} روز باقی‌مانده`}
              </span>
            ) : (
              <span className={mutedCls}>—</span>
            )}
          </div>
          <div className={`text-[11px] font-mono truncate ${mutedCls}`} dir="ltr">
            {activeCert?.validTo ? activeCert.validTo.slice(0, 10) : (isEn ? 'No expiry data' : 'نامشخص')}
          </div>
        </div>

        {/* Reverse Proxy Host Status Card */}
        <div className={`rounded-2xl border p-4 space-y-2 ${cardCls}`}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-medium ${mutedCls}`}>
              {isEn ? 'Host Reverse Proxy' : 'وضعیت Nginx سرور'}
            </span>
            <Server className="w-4 h-4 text-sky-400 shrink-0" />
          </div>
          <div className="text-sm font-bold truncate">
            {environment?.nginxInstalled
              ? environment.nginxConfigWritable
                ? isEn ? 'Nginx Ready (Auto-Apply)' : 'آماده اعمال خودکار'
                : isEn ? 'Nginx Found (Root Needed)' : 'نصب است (نیاز به sudo)'
              : isEn ? 'Nginx Not Installed Here' : 'در این محیط نصب نیست'}
          </div>
          <div className={`text-[11px] font-mono truncate ${mutedCls}`} dir="ltr">
            {isEn
              ? `App port: :${environment?.internalAppPort || 3000}`
              : `پورت داخلی برنامه: :${environment?.internalAppPort || 3000}`}
          </div>
        </div>
      </div>

      {/* Main Two-Column Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Section A: Domain & Access Port */}
        <div className={`xl:col-span-5 rounded-2xl border p-5 space-y-4 ${cardCls}`}>
          <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-bold">
                {isEn ? '1. Domain & Access Port' : '۱. دامنه و پورت دسترسی فرانت‌اند'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setEnableSsl((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                enableSsl
                  ? isLightMode
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                  : isLightMode
                  ? 'bg-slate-100 text-slate-600 border-slate-300'
                  : 'bg-white/5 text-slate-400 border-white/15'
              }`}
            >
              {enableSsl ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              <span>{enableSsl ? (isEn ? 'HTTPS Enabled' : 'HTTPS فعال') : (isEn ? 'HTTP Only' : 'فقط HTTP')}</span>
            </button>
          </div>

          {/* Domain Input */}
          <div className="space-y-1.5">
            <label className={`flex items-center text-xs font-semibold ${labelCls}`}>
              <span>{isEn ? 'Panel Domain / Hostname' : 'دامنه یا نشانی میزبان پنل'}</span>
              <FieldInfoTooltip
                isEn={isEn}
                isLightMode={isLightMode}
                fieldName={isEn ? 'Panel Domain / Hostname' : 'دامنه یا نشانی میزبان پنل'}
                infoWhatFa="دامنه‌ای که کاربران در مرورگر وارد می‌کنند تا گالری و پنل باز شود."
                infoWhatEn="The domain name users type into their browser to open the gallery and panel."
                infoWhyFa="برای تنظیم server_name در Nginx و تطابق با نام CN/SAN گواهی SSL لازم است."
                infoWhyEn="Used for Nginx server_name and verified against the certificate CN/SAN entries."
                infoExampleFa="video.company.com"
                infoExampleEn="video.company.com"
              />
            </label>
            <input
              type="text"
              dir="ltr"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="video.example.com"
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono outline-none focus:ring-2 transition ${inputCls}`}
            />
          </div>

          {/* Public Port & Presets */}
          <div className="space-y-2">
            <label className={`flex items-center text-xs font-semibold ${labelCls}`}>
              <span>{isEn ? 'Public Access Port' : 'پورت دسترسی بیرونی (فرانت‌اند)'}</span>
              <FieldInfoTooltip
                isEn={isEn}
                isLightMode={isLightMode}
                fieldName={isEn ? 'Public Access Port' : 'پورت دسترسی بیرونی'}
                infoWhatFa="پورتی که سرویس Nginx روی آن به درخواست‌های کاربران پاسخ می‌دهد."
                infoWhatEn="The external port Nginx listens on for browser traffic."
                infoWhyFa="اگر روی 443 (HTTPS) یا 80 (HTTP) باشد، کاربران بدون نوشتن شماره پورت وارد پنل می‌شوند."
                infoWhyEn="Setting port 443 (HTTPS) or 80 (HTTP) removes the port number from user URLs."
                infoExampleFa="443 (آدرس نهایی: https://video.example.com)"
                infoExampleEn="443 (Final URL: https://video.example.com)"
              />
            </label>
            <input
              type="number"
              min={1}
              max={65535}
              dir="ltr"
              value={publicPort}
              onChange={(e) => setPublicPort(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono outline-none focus:ring-2 transition ${inputCls}`}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {PORT_PRESETS.map((preset) => {
                const selected = String(preset.port) === String(publicPort);
                return (
                  <button
                    key={preset.port}
                    type="button"
                    onClick={() => {
                      setPublicPort(String(preset.port));
                      setEnableSsl(preset.ssl);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition cursor-pointer text-start ${
                      selected
                        ? isLightMode
                          ? 'bg-cyan-50 border-cyan-400 text-cyan-800 font-bold'
                          : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 font-bold'
                        : isLightMode
                        ? 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {isEn ? preset.labelEn : preset.labelFa}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Redirect & HSTS Toggles */}
          {enableSsl && (
            <div className={`rounded-xl border p-3.5 space-y-3 ${subCardCls}`}>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableHttpRedirect}
                  onChange={(e) => setEnableHttpRedirect(e.target.checked)}
                  className="mt-0.5 rounded border-slate-400 accent-cyan-500"
                />
                <div className="min-w-0">
                  <span className="text-xs font-semibold block">
                    {isEn ? 'Auto-redirect HTTP to HTTPS (301)' : 'هدایت خودکار HTTP به HTTPS (ریدایرکت 301)'}
                  </span>
                  <span className={`text-[11px] block mt-0.5 ${mutedCls}`}>
                    {isEn
                      ? `Requests on port ${httpRedirectPort || '80'} automatically redirect to HTTPS.`
                      : `درخواست‌های ورودی روی پورت ${httpRedirectPort || '80'} به‌صورت خودکار به نسخه امن HTTPS منتقل می‌شوند.`}
                  </span>
                </div>
              </label>

              {enableHttpRedirect && (
                <div className="flex items-center gap-2 ps-6">
                  <span className={`text-[11px] ${mutedCls}`}>
                    {isEn ? 'Redirect from port:' : 'پورت مبدا HTTP:'}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    dir="ltr"
                    value={httpRedirectPort}
                    onChange={(e) => setHttpRedirectPort(e.target.value)}
                    className={`w-24 px-2.5 py-1 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
                  />
                </div>
              )}

              <label className="flex items-start gap-2.5 cursor-pointer pt-2 border-t border-white/10">
                <input
                  type="checkbox"
                  checked={enableHsts}
                  onChange={(e) => setEnableHsts(e.target.checked)}
                  className="mt-0.5 rounded border-slate-400 accent-cyan-500"
                />
                <div className="min-w-0">
                  <span className="text-xs font-semibold block">
                    {isEn ? 'Enable HSTS Header (Strict-Transport-Security)' : 'فعال‌سازی هدر امنیتی HSTS'}
                  </span>
                  <span className={`text-[11px] block mt-0.5 ${mutedCls}`}>
                    {isEn
                      ? 'Forces browsers to connect exclusively over HTTPS (enable only with a valid CA cert).'
                      : 'مرورگر را ملزم به استفاده دائمی از HTTPS می‌کند (فقط با گواهی CA معتبر توصیه می‌شود).'}
                  </span>
                </div>
              </label>
            </div>
          )}

          {/* Optional Internal App Port */}
          <div className={`rounded-xl border p-3.5 space-y-2.5 ${subCardCls}`}>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={updateInternalPort}
                onChange={(e) => setUpdateInternalPort(e.target.checked)}
                className="mt-0.5 rounded border-slate-400 accent-indigo-500"
              />
              <div className="min-w-0">
                <span className="text-xs font-semibold flex items-center">
                  {isEn ? 'Also change internal backend app port (.env)' : 'تغییر پورت داخلی سرویس پنل (APP_PORT در .env)'}
                  <FieldInfoTooltip
                    isEn={isEn}
                    isLightMode={isLightMode}
                    fieldName={isEn ? 'Internal Backend Port' : 'پورت داخلی سرویس'}
                    infoWhatFa="پورتی که سرویس Node.js در پشت Nginx روی localhost به آن گوش می‌دهد."
                    infoWhatEn="The local port where Node.js listens behind Nginx."
                    infoWhyFa="معمولاً نیازی به تغییر این مقدار نیست؛ Nginx روی پورت 443 درخواست‌ها را به همین پورت داخلی منتقل می‌کند."
                    infoWhyEn="Normally keep this as-is; Nginx proxies port 443 traffic directly to this internal port."
                    infoExampleFa="3000"
                    infoExampleEn="3000"
                  />
                </span>
                <span className={`text-[11px] block mt-0.5 ${mutedCls}`}>
                  {isEn
                    ? `Current internal port: ${environment?.internalAppPort || 3000} (requires service restart if changed).`
                    : `پورت داخلی فعلی: ${environment?.internalAppPort || 3000} (در صورت تغییر، ری‌استارت سرویس لازم است).`}
                </span>
              </div>
            </label>
            {updateInternalPort && (
              <input
                type="number"
                min={1}
                max={65535}
                dir="ltr"
                value={newInternalPort}
                onChange={(e) => setNewInternalPort(e.target.value)}
                className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-none ${inputCls}`}
              />
            )}
          </div>
        </div>

        {/* Section B: Certificate Files Upload / Paste */}
        <div className={`xl:col-span-7 rounded-2xl border p-5 space-y-4 ${cardCls}`}>
          <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-bold">
                {isEn ? '2. SSL/TLS Certificate Bundle (Wildcard or Single)' : '۲. بارگذاری گواهی SSL (وایلدکارت یا تک‌دامنه)'}
              </h2>
            </div>
            {config?.hasCertificate && config?.hasPrivateKey && (
              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${isLightMode ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'}`}>
                <CheckCircle2 className="w-3 h-3" />
                {isEn ? 'Active cert stored on server' : 'گواهی فعلی روی سرور ذخیره است'}
              </span>
            )}
          </div>

          {!enableSsl ? (
            <div className={`rounded-xl border p-6 text-center space-y-2 ${subCardCls}`}>
              <Unlock className="w-8 h-8 text-amber-400 mx-auto" />
              <p className="text-xs font-semibold">
                {isEn ? 'HTTPS is currently turned off in this configuration' : 'حالت HTTPS در این پیکربندی غیرفعال است'}
              </p>
              <p className={`text-[11px] ${mutedCls}`}>
                {isEn
                  ? 'Toggle HTTPS Enabled or select port 443 to install a Wildcard or Single-Domain certificate.'
                  : 'برای نصب گواهی وایلدکارت یا تک‌دامنه، گزینه HTTPS فعال را بزنید یا پورت ۴۴۳ را انتخاب کنید.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Certificate / Fullchain PEM */}
              <div
                className="space-y-1.5"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleDropFile(e, 'cert')}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className={`flex items-center text-xs font-semibold ${labelCls}`}>
                    <FileText className="w-3.5 h-3.5 me-1.5 text-cyan-400" />
                    <span>{isEn ? 'Certificate / Fullchain (PEM / CRT)' : 'فایل گواهی اصلی یا Fullchain (PEM / CRT)'}</span>
                    <FieldInfoTooltip
                      isEn={isEn}
                      isLightMode={isLightMode}
                      fieldName={isEn ? 'Certificate / Fullchain' : 'گواهی اصلی یا Fullchain'}
                      infoWhatFa="فایل گواهی عمومی SSL (شامل گواهی وایلدکارت *.domain.com یا تک‌دامنه) و در صورت امکان زنجیره میانی."
                      infoWhatEn="The public X.509 SSL certificate (Wildcard *.domain.com or Single-Domain), optionally bundled with intermediates."
                      infoWhyFa="مرورگر برای رمزنگاری ارتباط و نمایش قفل امن سبز/سفید به این گواهی نیاز دارد."
                      infoWhyEn="Presented to browsers during the TLS handshake to establish trusted HTTPS."
                      infoExampleFa="-----BEGIN CERTIFICATE----- ..."
                      infoExampleEn="-----BEGIN CERTIFICATE----- ..."
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => certInputRef.current?.click()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition ${
                      isLightMode ? 'bg-slate-100 border-slate-200 hover:bg-slate-200 text-slate-700' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
                    }`}
                  >
                    <Upload className="w-3 h-3" />
                    <span>{certFileName || (isEn ? 'Choose file' : 'انتخاب فایل')}</span>
                  </button>
                  <input
                    ref={certInputRef}
                    type="file"
                    accept=".pem,.crt,.cer,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) readFileIntoState(f, 'cert');
                      e.target.value = '';
                    }}
                  />
                </div>
                <textarea
                  dir="ltr"
                  rows={4}
                  value={certPem}
                  onChange={(e) => {
                    setCertPem(e.target.value);
                    setInspection(null);
                  }}
                  placeholder={
                    config?.hasCertificate
                      ? isEn
                        ? 'Leave blank to keep the currently saved certificate, or paste a new PEM certificate to replace it...'
                        : 'برای حفظ گواهی فعلی خالی بگذارید، یا متن گواهی جدید (BEGIN CERTIFICATE) را برای جایگزینی وارد کنید...'
                      : '-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----'
                  }
                  className={`w-full px-3 py-2 rounded-xl border text-[11px] font-mono outline-none focus:ring-2 transition resize-y ${inputCls}`}
                />
              </div>

              {/* Private Key PEM */}
              <div
                className="space-y-1.5"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleDropFile(e, 'key')}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className={`flex items-center text-xs font-semibold ${labelCls}`}>
                    <KeyRound className="w-3.5 h-3.5 me-1.5 text-amber-400" />
                    <span>{isEn ? 'Private Key (KEY / PEM)' : 'کلید خصوصی (Private Key)'}</span>
                    <FieldInfoTooltip
                      isEn={isEn}
                      isLightMode={isLightMode}
                      fieldName={isEn ? 'Private Key' : 'کلید خصوصی'}
                      infoWhatFa="کلید خصوصی بدون رمز عبور متناظر با گواهی SSL بالا."
                      infoWhatEn="The unencrypted private key matching the SSL certificate above."
                      infoWhyFa="برای رمزگشایی ترافیک HTTPS در Nginx لازم است و پس از ذخیره با مجوز امن 0600 روی سرور نگهداری می‌شود و هرگز به مرورگر بازگردانده نمی‌شود."
                      infoWhyEn="Required by Nginx to decrypt TLS traffic. Stored with mode 0600 on disk and never returned to the browser."
                      infoExampleFa="-----BEGIN PRIVATE KEY----- ..."
                      infoExampleEn="-----BEGIN PRIVATE KEY----- ..."
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => keyInputRef.current?.click()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition ${
                      isLightMode ? 'bg-slate-100 border-slate-200 hover:bg-slate-200 text-slate-700' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
                    }`}
                  >
                    <Upload className="w-3 h-3" />
                    <span>{keyFileName || (isEn ? 'Choose file' : 'انتخاب فایل')}</span>
                  </button>
                  <input
                    ref={keyInputRef}
                    type="file"
                    accept=".key,.pem,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) readFileIntoState(f, 'key');
                      e.target.value = '';
                    }}
                  />
                </div>
                <textarea
                  dir="ltr"
                  rows={3}
                  value={privateKeyPem}
                  onChange={(e) => {
                    setPrivateKeyPem(e.target.value);
                    setInspection(null);
                  }}
                  placeholder={
                    config?.hasPrivateKey
                      ? isEn
                        ? 'Saved privately on server (never sent back). Leave blank to keep existing key, or paste a new key...'
                        : 'کلید خصوصی به‌صورت امن روی سرور ذخیره است و نمایش داده نمی‌شود. برای حفظ آن خالی بگذارید یا کلید جدید را وارد کنید...'
                      : '-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----'
                  }
                  className={`w-full px-3 py-2 rounded-xl border text-[11px] font-mono outline-none focus:ring-2 transition resize-y ${inputCls}`}
                />
              </div>

              {/* Optional CA Chain Bundle */}
              <div
                className="space-y-1.5"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleDropFile(e, 'chain')}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className={`flex items-center text-xs font-semibold ${labelCls}`}>
                    <Sparkles className="w-3.5 h-3.5 me-1.5 text-indigo-400" />
                    <span>
                      {isEn ? 'Intermediate CA Bundle (Optional)' : 'زنجیره میانی / CA Bundle (اختیاری)'}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => chainInputRef.current?.click()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition ${
                      isLightMode ? 'bg-slate-100 border-slate-200 hover:bg-slate-200 text-slate-700' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
                    }`}
                  >
                    <Upload className="w-3 h-3" />
                    <span>{chainFileName || (isEn ? 'Choose file' : 'انتخاب فایل')}</span>
                  </button>
                  <input
                    ref={chainInputRef}
                    type="file"
                    accept=".pem,.crt,.cer,.ca-bundle,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) readFileIntoState(f, 'chain');
                      e.target.value = '';
                    }}
                  />
                </div>
                <textarea
                  dir="ltr"
                  rows={2}
                  value={chainPem}
                  onChange={(e) => {
                    setChainPem(e.target.value);
                    setInspection(null);
                  }}
                  placeholder={
                    isEn
                      ? 'Optional if already included in your fullchain certificate above.'
                      : 'در صورتی که فایل اصلی بالا Fullchain است، نیاز به پر کردن این قسمت نیست.'
                  }
                  className={`w-full px-3 py-2 rounded-xl border text-[11px] font-mono outline-none focus:ring-2 transition resize-y ${inputCls}`}
                />
              </div>

              {/* Inspection Result Preview */}
              {inspection && (
                <div
                  className={`rounded-xl border p-4 space-y-3 text-xs ${
                    inspection.valid
                      ? isLightMode
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        : 'bg-emerald-950/30 border-emerald-500/30 text-emerald-100'
                      : isLightMode
                      ? 'bg-rose-50 border-rose-200 text-rose-950'
                      : 'bg-rose-950/30 border-rose-500/30 text-rose-100'
                  }`}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 font-bold">
                      {inspection.valid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-500" />
                      )}
                      <span>
                        {inspection.valid
                          ? isEn ? 'Certificate Bundle Validated' : 'گواهی و کلید خصوصی تایید شدند'
                          : isEn ? 'Validation Errors Detected' : 'خطا در اعتبارسنجی گواهی'}
                      </span>
                    </div>
                    {inspection.cert && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${isLightMode ? 'bg-white border-slate-300 text-slate-800' : 'bg-slate-900 border-white/15 text-cyan-300'}`}>
                          {inspection.cert.isWildcard
                            ? isEn ? 'WILDCARD' : 'وایلدکارت'
                            : isEn ? 'SINGLE-DOMAIN' : 'تک‌دامنه'}
                        </span>
                        {inspection.keyProvided && (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            inspection.keyMatchesCert
                              ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-400'
                              : 'bg-rose-500/20 border-rose-400/40 text-rose-400'
                          }`}>
                            {inspection.keyMatchesCert
                              ? isEn ? 'Key Matched' : 'کلید منطبق است'
                              : isEn ? 'Key Mismatch' : 'عدم تطابق کلید'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {inspection.cert && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="opacity-70">{isEn ? 'Common Name (CN): ' : 'نام مشترک (CN): '}</span>
                        <span className="font-mono font-semibold" dir="ltr">{inspection.cert.commonName}</span>
                      </div>
                      <div>
                        <span className="opacity-70">{isEn ? 'Issuer: ' : 'صادرکننده: '}</span>
                        <span className="font-mono" dir="ltr">{inspection.cert.issuer}</span>
                      </div>
                      <div>
                        <span className="opacity-70">{isEn ? 'Algorithm: ' : 'الگوریتم کلید: '}</span>
                        <span className="font-mono" dir="ltr">{inspection.cert.keyAlgorithm}</span>
                      </div>
                      <div>
                        <span className="opacity-70">{isEn ? 'Expires: ' : 'تاریخ انقضا: '}</span>
                        <span className="font-mono" dir="ltr">
                          {inspection.cert.validTo.slice(0, 10)} ({inspection.cert.daysRemaining}d)
                        </span>
                      </div>
                      {inspection.cert.subjectAltNames.length > 0 && (
                        <div className="sm:col-span-2 flex flex-wrap items-center gap-1 pt-1">
                          <span className="opacity-70 me-1">{isEn ? 'SANs:' : 'دامنه‌های تحت پوشش (SAN):'}</span>
                          {inspection.cert.subjectAltNames.slice(0, 12).map((san) => (
                            <span
                              key={san}
                              dir="ltr"
                              className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${isLightMode ? 'bg-white border-slate-200' : 'bg-slate-900/70 border-white/10'}`}
                            >
                              {san}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="sm:col-span-2 truncate font-mono text-[10px] opacity-80" dir="ltr">
                        SHA-256: {inspection.cert.fingerprint256}
                      </div>
                    </div>
                  )}

                  {(isEn ? inspection.errorsEn : inspection.errorsFa).map((msg, i) => (
                    <div key={`e-${i}`} className="flex items-start gap-1.5 text-[11px] text-rose-500">
                      <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{msg}</span>
                    </div>
                  ))}
                  {(isEn ? inspection.warningsEn : inspection.warningsFa).map((msg, i) => (
                    <div key={`w-${i}`} className="flex items-start gap-1.5 text-[11px] text-amber-500">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{msg}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              {enableSsl && (
                <button
                  type="button"
                  onClick={() => void handleInspect()}
                  disabled={isInspecting || !certPem.trim()}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold border transition cursor-pointer disabled:opacity-45 ${
                    isLightMode
                      ? 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                      : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {isInspecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  <span>{isEn ? 'Inspect & Validate' : 'بررسی و اعتبارسنجی'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleApply()}
                disabled={isApplying}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white shadow-lg transition cursor-pointer disabled:opacity-50"
              >
                {isApplying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{isEn ? 'Apply Certificate & Port' : 'اعمال گواهی و پورت روی سرور'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleTestLiveTls()}
                disabled={isTesting}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer disabled:opacity-50 ${
                  isLightMode
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                    : 'bg-indigo-500/15 border-indigo-400/30 text-indigo-200 hover:bg-indigo-500/25'
                }`}
              >
                {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                <span>{isEn ? 'Test Live TLS' : 'تست زنده TLS'}</span>
              </button>

              {(config?.enabled || config?.hasCertificate) && (
                <>
                  <label className={`inline-flex items-center gap-1.5 text-[11px] cursor-pointer select-none px-2 py-1 rounded-lg ${mutedCls}`}>
                    <input
                      type="checkbox"
                      checked={deleteFilesOnDisable}
                      onChange={(e) => setDeleteFilesOnDisable(e.target.checked)}
                      className="rounded border-slate-400 accent-rose-500"
                    />
                    <span>{isEn ? 'Delete saved files on disable' : 'حذف فایل‌ها هنگام غیرفعال‌سازی'}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowDisableModal(true)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
                      isLightMode
                        ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                        : 'bg-rose-500/15 border-rose-400/30 text-rose-300 hover:bg-rose-500/25'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Disable SSL' : 'غیرفعال‌سازی'}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Live TLS Probe Result */}
      {liveTest && (
        <div
          className={`rounded-2xl border p-4 space-y-2.5 text-xs ${
            liveTest.reachable && liveTest.authorized
              ? isLightMode
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-emerald-950/30 border-emerald-500/30 text-emerald-100'
              : liveTest.reachable
              ? isLightMode
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-amber-950/30 border-amber-500/30 text-amber-100'
              : isLightMode
              ? 'bg-rose-50 border-rose-200 text-rose-950'
              : 'bg-rose-950/30 border-rose-500/30 text-rose-100'
          }`}
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="font-bold flex items-center gap-2">
              <Activity className="w-4 h-4" />
              <span>
                {isEn
                  ? `Live TLS Probe: ${liveTest.host}:${liveTest.port}`
                  : `نتیجه تست زنده TLS روی ${liveTest.host}:${liveTest.port}`}
              </span>
            </span>
            <span className="font-mono text-[11px]">{liveTest.latencyMs}ms</span>
          </div>
          {liveTest.reachable ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
              <div><span className="opacity-70">Protocol: </span><span className="font-mono font-bold">{liveTest.protocol || '—'}</span></div>
              <div><span className="opacity-70">CN: </span><span className="font-mono" dir="ltr">{liveTest.peerCommonName || '—'}</span></div>
              <div><span className="opacity-70">Issuer: </span><span className="font-mono" dir="ltr">{liveTest.peerIssuer || '—'}</span></div>
              <div>
                <span className="opacity-70">{isEn ? 'Trust: ' : 'اعتماد مرورگر: '}</span>
                <span className="font-semibold">
                  {liveTest.authorized
                    ? isEn ? 'Trusted CA' : 'معتبر و مورد اعتماد'
                    : liveTest.authorizationError || (isEn ? 'Untrusted' : 'نامطمئن / خودامضا')}
                </span>
              </div>
            </div>
          ) : (
            <p className="font-mono text-[11px]" dir="ltr">{liveTest.error}</p>
          )}
        </div>
      )}

      {/* Honest Step-by-Step Execution Log */}
      {applySteps.length > 0 && (
        <div className={`rounded-2xl border p-5 space-y-3 ${cardCls}`}>
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-400" />
              <span>{isEn ? 'Execution Report' : 'گزارش واقعی مراحل اجرا روی سرور'}</span>
            </h3>
            {config?.lastAppliedAt && (
              <span className={`text-[11px] font-mono ${mutedCls}`} dir="ltr">
                {config.lastAppliedAt.replace('T', ' ').slice(0, 19)} UTC
              </span>
            )}
          </div>
          <div className="space-y-2">
            {applySteps.map((step) => {
              const Icon =
                step.status === 'ok'
                  ? CheckCircle2
                  : step.status === 'warning'
                  ? AlertTriangle
                  : step.status === 'error'
                  ? XCircle
                  : RefreshCw;
              const tone =
                step.status === 'ok'
                  ? 'text-emerald-400'
                  : step.status === 'warning'
                  ? 'text-amber-400'
                  : step.status === 'error'
                  ? 'text-rose-400'
                  : 'text-slate-400';
              return (
                <div key={step.id} className={`rounded-xl border p-3 flex items-start gap-2.5 text-xs ${subCardCls}`}>
                  <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${tone}`} />
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold">{isEn ? step.titleEn : step.titleFa}</div>
                    <p className={`text-[11px] leading-relaxed ${mutedCls}`}>
                      {isEn ? step.detailEn : step.detailFa}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Generated Nginx Config & Root Apply Command */}
      <div className={`rounded-2xl border p-5 space-y-3 ${cardCls}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveCodeTab('command')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                activeCodeTab === 'command'
                  ? isLightMode
                    ? 'bg-cyan-50 border-cyan-300 text-cyan-800'
                    : 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                  : isLightMode
                  ? 'bg-slate-50 border-slate-200 text-slate-600'
                  : 'bg-white/5 border-white/10 text-slate-400'
              }`}
            >
              {isEn ? 'Server Apply Command (sudo)' : 'دستور آماده اجرا روی سرور (sudo)'}
            </button>
            <button
              type="button"
              onClick={() => setActiveCodeTab('nginx')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                activeCodeTab === 'nginx'
                  ? isLightMode
                    ? 'bg-cyan-50 border-cyan-300 text-cyan-800'
                    : 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                  : isLightMode
                  ? 'bg-slate-50 border-slate-200 text-slate-600'
                  : 'bg-white/5 border-white/10 text-slate-400'
              }`}
            >
              {isEn ? 'Generated Nginx Config' : 'فایل پیکربندی Nginx'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  activeCodeTab === 'command' ? 'cmd' : 'nginx',
                  activeCodeTab === 'command' ? manualCommand : nginxConfig
                )
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition ${
                isLightMode ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200' : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
              }`}
            >
              {copiedTarget === (activeCodeTab === 'command' ? 'cmd' : 'nginx') ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{isEn ? 'Copy' : 'کپی'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadNginxConfig()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition ${
                isLightMode ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200' : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isEn ? 'Download .conf' : 'دانلود .conf'}</span>
            </button>
          </div>
        </div>

        <pre
          dir="ltr"
          className={`rounded-xl border p-4 text-[11px] font-mono overflow-x-auto max-h-80 leading-relaxed whitespace-pre ${
            isLightMode
              ? 'bg-slate-900 border-slate-700 text-cyan-100'
              : 'bg-slate-950/90 border-white/10 text-cyan-200'
          }`}
        >
          {activeCodeTab === 'command' ? manualCommand : nginxConfig}
        </pre>

        <p className={`text-[11px] leading-relaxed ${mutedCls}`}>
          {isEn
            ? 'Note: When the panel runs as root on a server with Nginx installed, Apply updates and reloads Nginx automatically. In non-root or containerized environments, run the command above once on the host server with sudo.'
            : 'توضیح: اگر سرویس پنل با دسترسی root روی سروری که Nginx دارد اجرا شود، دکمه اعمال تمام مراحل را به‌صورت خودکار انجام می‌دهد. در محیط‌های بدون دسترسی root یا کانتینر، کافی است دستور آماده بالا را یک بار با sudo روی سرور اصلی اجرا کنید.'}
        </p>
      </div>

      {/* Disable SSL Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={showDisableModal}
        title={isEn ? 'Disable SSL Configuration' : 'غیرفعال‌سازی گواهی SSL'}
        subtitle={isEn ? 'Revert panel proxy configuration to HTTP' : 'بازگردانی تنظیمات پراکسی پنل به حالت HTTP'}
        itemName={config?.certSummary?.commonName || domain || (isEn ? 'Current SSL Certificate' : 'گواهی SSL فعلی')}
        message={
          isEn
            ? 'Are you sure you want to disable custom SSL for this panel?'
            : 'آیا از غیرفعال‌سازی گواهی SSL اختصاصی پنل مطمئن هستید؟'
        }
        warningText={
          isEn
            ? 'Web Push notifications and HTTPS-only browser features require a trusted SSL certificate.'
            : 'توجه: اعلان‌های پس‌زمینه مرورگر (Web Push) بدون گواهی SSL معتبر کار نخواهند کرد.'
        }
        confirmLabel={isEn ? 'Disable SSL' : 'غیرفعال‌سازی'}
        isDeleting={isDisabling}
        isLightMode={isLightMode}
        isRtl={isRtl}
        isEn={isEn}
        onCancel={() => {
          setShowDisableModal(false);
          setDeleteFilesOnDisable(false);
        }}
        onConfirm={handleConfirmDisable}
        chips={[
          {
            label: deleteFilesOnDisable
              ? isEn ? 'Delete PEM/KEY files too' : 'حذف فایل‌های گواهی و کلید هم انجام شود'
              : isEn ? 'Keep saved files for later' : 'نگهداری فایل‌های ذخیره شده برای استفاده بعدی',
          },
        ]}
      />

      <AppToast
        toast={toast}
        isLightMode={isLightMode}
        isRtl={isRtl}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
};
