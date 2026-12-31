import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Upload,
  Video,
  Headphones,
  Image as ImageIcon,
  HardDrive,
  Users,
  Globe,
  Search,
  Download,
  RefreshCw,
  Copy,
  Check,
  Eye,
  Clock,
  FolderOpen,
  User,
  Monitor,
  Smartphone,
  Tablet,
  Shield,
  FileText,
  AlertCircle,
} from 'lucide-react';
import {
  MediaUploadAuditEvent,
  MediaUploadAuditMediaType,
  MediaUploadAuditResponse,
} from '../../types';
import { ModalHeaderControls } from '../common/ModalHeaderControls';
import { FieldInfoTooltip } from '../common/FieldInfoTooltip';

export interface MediaUploadLogsSectionProps {
  data: MediaUploadAuditResponse | null;
  isLoading?: boolean;
  loadError?: string | null;
  formatDateTime: (iso: string) => string;
  onRefresh: () => void;
  isEn?: boolean;
  isRtl?: boolean;
  isLightMode?: boolean;
}

function formatFileSize(bytes: number, isEn: boolean): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b === 0) return isEn ? '0 B' : '۰ بایت';
  const units = isEn ? ['B', 'KB', 'MB', 'GB', 'TB'] : ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  const val = b / Math.pow(1024, idx);
  const formatted = idx === 0 ? Math.round(val).toString() : val.toFixed(val >= 100 ? 0 : val >= 10 ? 1 : 2);
  return `${formatted} ${units[idx]}`;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export const MediaUploadLogsSection: React.FC<MediaUploadLogsSectionProps> = ({
  data,
  isLoading = false,
  loadError = null,
  formatDateTime,
  onRefresh,
  isEn = false,
  isRtl = false,
  isLightMode = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<string>('all');
  const [timeframeFilter, setTimeframeFilter] = useState<'all' | '24h' | '7d' | '30d'>('all');
  const [uploaderFilter, setUploaderFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [inspected, setInspected] = useState<MediaUploadAuditEvent | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);

  const allEvents = data?.events || [];

  const uniqueUploadersList = useMemo(() => {
    const s = new Set<string>();
    for (const ev of allEvents) {
      if (ev.uploadedBy) s.add(ev.uploadedBy);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [allEvents]);

  const filteredEvents = useMemo(() => {
    const now = Date.now();
    const cutoff =
      timeframeFilter === '24h'
        ? now - 86_400_000
        : timeframeFilter === '7d'
        ? now - 7 * 86_400_000
        : timeframeFilter === '30d'
        ? now - 30 * 86_400_000
        : 0;
    const q = searchQuery.trim().toLowerCase();

    return allEvents.filter((ev) => {
      if (cutoff > 0 && new Date(ev.timestamp).getTime() < cutoff) return false;
      if (mediaTypeFilter !== 'all' && ev.mediaType !== mediaTypeFilter) return false;
      if (uploaderFilter !== 'all' && ev.uploadedBy.toLowerCase() !== uploaderFilter.toLowerCase()) return false;
      if (q) {
        const hay = [
          ev.mediaTitle,
          ev.fileName,
          ev.uploadedBy,
          ev.userRole,
          ev.categoryName,
          ev.clientIp,
          ev.browserLabel,
          ev.osLabel,
          ev.extension,
          ev.status,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allEvents, timeframeFilter, mediaTypeFilter, uploaderFilter, searchQuery]);

  const stats = useMemo(() => {
    let videos = 0;
    let podcasts = 0;
    let assets = 0;
    let bytes = 0;
    const users = new Set<string>();
    const ips = new Set<string>();
    for (const ev of filteredEvents) {
      if (ev.mediaType === 'video') videos += 1;
      else if (ev.mediaType === 'podcast') podcasts += 1;
      else assets += 1;
      bytes += ev.fileSizeBytes || 0;
      if (ev.uploadedBy) users.add(ev.uploadedBy.toLowerCase());
      if (ev.clientIp && ev.clientIp !== 'Unknown') ips.add(ev.clientIp);
    }
    return {
      total: filteredEvents.length,
      videos,
      podcasts,
      assets,
      bytes,
      uniqueUsers: users.size,
      uniqueIps: ips.size,
    };
  }, [filteredEvents]);

  const totalPages = Math.max(1, Math.ceil(filteredEvents.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedEvents = filteredEvents.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleCopy = (key: string, value: string) => {
    try {
      navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const handleExportCsv = () => {
    if (filteredEvents.length === 0) return;
    const headers = isEn
      ? [
          'Timestamp',
          'Media Type',
          'Action',
          'Title',
          'Category / Channel',
          'File Name',
          'Format',
          'Size (Bytes)',
          'Status',
          'Visibility',
          'Uploaded By',
          'Role',
          'IP Address',
          'Browser',
          'OS',
        ]
      : [
          'تاریخ و ساعت',
          'نوع رسانه',
          'عملیات',
          'عنوان',
          'دسته / کانال',
          'نام فایل',
          'فرمت',
          'حجم (بایت)',
          'وضعیت',
          'سطح نمایش',
          'کاربر آپلودکننده',
          'نقش کاربر',
          'آدرس IP',
          'مرورگر',
          'سیستم‌عامل',
        ];

    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...filteredEvents.map((ev) =>
        [
          formatDateTime(ev.timestamp),
          getTypeMeta(ev.mediaType).label,
          ev.action === 'replaced' ? (isEn ? 'Replaced' : 'جایگزینی') : isEn ? 'Uploaded' : 'آپلود جدید',
          ev.mediaTitle,
          ev.categoryName || '-',
          ev.fileName || '-',
          ev.extension ? ev.extension.toUpperCase() : '-',
          ev.fileSizeBytes || 0,
          ev.status || '-',
          ev.visibility || '-',
          ev.uploadedBy,
          ev.userRole || '-',
          ev.clientIp,
          ev.browserLabel || '-',
          ev.osLabel || '-',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `media-upload-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const getTypeMeta = (type: MediaUploadAuditMediaType) => {
    switch (type) {
      case 'video':
        return {
          label: isEn ? 'Video' : 'ویدیو',
          icon: Video,
          cls: isLightMode
            ? 'bg-rose-50 text-rose-700 border-rose-200'
            : 'bg-rose-500/15 text-rose-300 border-rose-500/30',
        };
      case 'podcast':
        return {
          label: isEn ? 'Podcast Audio' : 'فایل صوتی پادکست',
          icon: Headphones,
          cls: isLightMode
            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
            : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
        };
      case 'video_thumbnail':
        return {
          label: isEn ? 'Video Cover' : 'کاور ویدیو',
          icon: ImageIcon,
          cls: isLightMode
            ? 'bg-amber-50 text-amber-700 border-amber-200'
            : 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        };
      case 'podcast_cover':
        return {
          label: isEn ? 'Podcast Cover' : 'کاور اپیزود',
          icon: ImageIcon,
          cls: isLightMode
            ? 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200'
            : 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
        };
      case 'channel_cover':
        return {
          label: isEn ? 'Channel Cover' : 'کاور کانال',
          icon: ImageIcon,
          cls: isLightMode
            ? 'bg-cyan-50 text-cyan-700 border-cyan-200'
            : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
        };
    }
  };

  const renderDeviceIcon = (deviceType: string) => {
    if (deviceType === 'mobile') return <Smartphone className="w-3.5 h-3.5 opacity-75 shrink-0" />;
    if (deviceType === 'tablet') return <Tablet className="w-3.5 h-3.5 opacity-75 shrink-0" />;
    return <Monitor className="w-3.5 h-3.5 opacity-75 shrink-0" />;
  };

  const surfaceCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-slate-900/60 border-white/10 text-slate-100';
  const subSurfaceCls = isLightMode
    ? 'bg-slate-50 border-slate-200'
    : 'bg-white/[0.03] border-white/10';
  const mutedCls = isLightMode ? 'text-slate-500' : 'text-slate-400';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400'
    : 'bg-slate-950/70 border-white/10 text-slate-100 placeholder:text-slate-500';

  return (
    <div className="space-y-4">
      {/* KPI Summary Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            key: 'total',
            icon: Upload,
            label: isEn ? 'Total Uploads' : 'کل آپلودها',
            value: stats.total.toLocaleString(isEn ? 'en-US' : 'fa-IR'),
            accent: 'text-emerald-400',
          },
          {
            key: 'videos',
            icon: Video,
            label: isEn ? 'Videos' : 'ویدیوها',
            value: stats.videos.toLocaleString(isEn ? 'en-US' : 'fa-IR'),
            accent: 'text-rose-400',
          },
          {
            key: 'podcasts',
            icon: Headphones,
            label: isEn ? 'Podcasts' : 'پادکست‌ها',
            value: stats.podcasts.toLocaleString(isEn ? 'en-US' : 'fa-IR'),
            accent: 'text-indigo-400',
          },
          {
            key: 'assets',
            icon: ImageIcon,
            label: isEn ? 'Covers & Thumbs' : 'کاور و تصاویر',
            value: stats.assets.toLocaleString(isEn ? 'en-US' : 'fa-IR'),
            accent: 'text-amber-400',
          },
          {
            key: 'size',
            icon: HardDrive,
            label: isEn ? 'Total Volume' : 'حجم کل آپلود',
            value: formatFileSize(stats.bytes, isEn),
            accent: 'text-cyan-400',
          },
          {
            key: 'actors',
            icon: Users,
            label: isEn ? 'Uploaders / IPs' : 'کاربران / آی‌پی‌ها',
            value: `${stats.uniqueUsers} / ${stats.uniqueIps}`,
            accent: 'text-violet-400',
          },
        ].map(({ key, icon: Icon, label, value, accent }) => (
          <div key={key} className={`rounded-2xl border p-3.5 ${surfaceCls}`}>
            <div className={`flex items-center gap-1.5 text-[11px] font-medium ${mutedCls}`}>
              <Icon className={`w-3.5 h-3.5 shrink-0 ${accent}`} />
              <span className="truncate">{label}</span>
            </div>
            <div className="mt-1.5 text-lg font-extrabold tabular-nums truncate">{value}</div>
          </div>
        ))}
      </div>

      {/* Filters Toolbar */}
      <div className={`rounded-2xl border p-3.5 flex flex-wrap items-center gap-2.5 ${surfaceCls}`}>
        <div className="relative flex-1 min-w-[220px]">
          <Search className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 ${mutedCls}`} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder={
              isEn
                ? 'Search title, user, IP, channel, filename...'
                : 'جستجو در عنوان، نام کاربری، IP، کانال یا نام فایل...'
            }
            className={`w-full rounded-xl border ps-9 pe-3 py-2 text-xs outline-none focus:ring-2 focus:ring-emerald-500/40 ${inputCls}`}
          />
        </div>

        <select
          value={mediaTypeFilter}
          onChange={(e) => {
            setMediaTypeFilter(e.target.value);
            setPage(1);
          }}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inputCls}`}
        >
          <option value="all">{isEn ? 'All media types' : 'همه انواع رسانه'}</option>
          <option value="video">{isEn ? 'Videos' : 'ویدیوها'}</option>
          <option value="podcast">{isEn ? 'Podcast Audio' : 'فایل‌های صوتی پادکست'}</option>
          <option value="video_thumbnail">{isEn ? 'Video Covers' : 'کاورهای ویدیو'}</option>
          <option value="podcast_cover">{isEn ? 'Podcast Covers' : 'کاورهای اپیزود'}</option>
          <option value="channel_cover">{isEn ? 'Channel Covers' : 'کاورهای کانال'}</option>
        </select>

        <select
          value={uploaderFilter}
          onChange={(e) => {
            setUploaderFilter(e.target.value);
            setPage(1);
          }}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inputCls}`}
        >
          <option value="all">{isEn ? 'All uploaders' : 'همه کاربران'}</option>
          {uniqueUploadersList.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>

        <select
          value={timeframeFilter}
          onChange={(e) => {
            setTimeframeFilter(e.target.value as any);
            setPage(1);
          }}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inputCls}`}
        >
          <option value="all">{isEn ? 'All time' : 'همه زمان‌ها'}</option>
          <option value="24h">{isEn ? 'Last 24 hours' : '۲۴ ساعت گذشته'}</option>
          <option value="7d">{isEn ? 'Last 7 days' : '۷ روز گذشته'}</option>
          <option value="30d">{isEn ? 'Last 30 days' : '۳۰ روز گذشته'}</option>
        </select>

        <div className="flex items-center gap-1.5 ms-auto">
          <FieldInfoTooltip
            isLightMode={isLightMode}
            whatIsIt={
              isEn
                ? 'Audit trail of every video, podcast audio file, and cover image uploaded to this portal.'
                : 'تاریخچه کامل تمام ویدیوها، فایل‌های صوتی پادکست و کاورهایی که در پنل آپلود یا جایگزین شده‌اند.'
            }
            whyNeeded={
              isEn
                ? 'Tracks accountability including exact timestamp, uploader identity, role, source IP, and file size.'
                : 'برای ردیابی امنیتی و پاسخگویی دقیق (چه کسی، چه زمانی، با چه آدرس IP و چه فایلی آپلود کرده است) ثبت می‌شود.'
            }
            example={
              isEn
                ? 'Use the IP or uploader filter to trace unexpected or oversized media uploads.'
                : 'برای بررسی آپلودهای اخیر یا ردیابی یک فایل از یک آی‌پی خاص از فیلتر کاربر یا جستجو استفاده کنید.'
            }
          />
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredEvents.length === 0}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer disabled:opacity-40 ${subSurfaceCls}`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isEn ? 'Export CSV' : 'خروجی CSV'}</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer disabled:opacity-40 ${subSurfaceCls}`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Refresh' : 'بروزرسانی'}</span>
          </button>
        </div>
      </div>

      {/* Error State */}
      {loadError && (
        <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Table */}
      <div className={`rounded-2xl border overflow-hidden ${surfaceCls}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className={isLightMode ? 'bg-slate-100 text-slate-600' : 'bg-white/[0.04] text-slate-300'}>
              <tr className="border-b border-inherit">
                <th className="px-3.5 py-3 text-start font-bold whitespace-nowrap">
                  {isEn ? 'Date & Time' : 'تاریخ و ساعت'}
                </th>
                <th className="px-3.5 py-3 text-start font-bold whitespace-nowrap">
                  {isEn ? 'Type' : 'نوع'}
                </th>
                <th className="px-3.5 py-3 text-start font-bold">
                  {isEn ? 'Title & File' : 'عنوان و فایل'}
                </th>
                <th className="px-3.5 py-3 text-start font-bold whitespace-nowrap">
                  {isEn ? 'Channel' : 'دسته / کانال'}
                </th>
                <th className="px-3.5 py-3 text-start font-bold whitespace-nowrap">
                  {isEn ? 'Uploader' : 'آپلودکننده'}
                </th>
                <th className="px-3.5 py-3 text-start font-bold whitespace-nowrap">
                  {isEn ? 'IP Address' : 'آدرس IP'}
                </th>
                <th className="px-3.5 py-3 text-start font-bold whitespace-nowrap">
                  {isEn ? 'Size' : 'حجم'}
                </th>
                <th className="px-3.5 py-3 text-start font-bold whitespace-nowrap">
                  {isEn ? 'Client' : 'مرورگر / سیستم'}
                </th>
                <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap">
                  {isEn ? 'Details' : 'جزئیات'}
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading && allEvents.length === 0 ? (
                <tr>
                  <td colSpan={9} className={`px-4 py-12 text-center ${mutedCls}`}>
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 opacity-70" />
                    <div>{isEn ? 'Loading upload activity logs...' : 'در حال دریافت لاگ‌های آپلود...'}</div>
                  </td>
                </tr>
              ) : pagedEvents.length === 0 ? (
                <tr>
                  <td colSpan={9} className={`px-4 py-12 text-center ${mutedCls}`}>
                    <Upload className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    <div className="font-semibold">
                      {isEn ? 'No upload audit records found' : 'هنوز هیچ لاگ آپلودی ثبت نشده است'}
                    </div>
                    <p className="text-[11px] mt-1 opacity-80">
                      {isEn
                        ? 'New video, podcast, and cover uploads will automatically appear here with full metadata.'
                        : 'از این پس تمام آپلودهای ویدیو، پادکست و کاور به همراه کاربر، تاریخ، ساعت و آدرس IP در اینجا ثبت می‌شوند.'}
                    </p>
                  </td>
                </tr>
              ) : (
                pagedEvents.map((ev) => {
                  const meta = getTypeMeta(ev.mediaType);
                  const TypeIcon = meta.icon;
                  return (
                    <tr
                      key={ev.id}
                      className={`border-b last:border-b-0 transition ${
                        isLightMode
                          ? 'border-slate-100 hover:bg-slate-50'
                          : 'border-white/5 hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-[11px] tabular-nums">
                        <div className="flex items-center gap-1.5">
                          <Clock className={`w-3.5 h-3.5 shrink-0 ${mutedCls}`} />
                          <span>{formatDateTime(ev.timestamp)}</span>
                        </div>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${meta.cls}`}
                        >
                          <TypeIcon className="w-3 h-3 shrink-0" />
                          <span>{meta.label}</span>
                        </span>
                        {ev.action === 'replaced' && (
                          <div className={`text-[10px] mt-0.5 ${mutedCls}`}>
                            {isEn ? 'Replaced' : 'جایگزینی'}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 min-w-[200px] max-w-[300px]">
                        <div className="font-semibold truncate" title={ev.mediaTitle}>
                          {ev.mediaTitle || '-'}
                        </div>
                        <div className={`text-[11px] font-mono truncate ${mutedCls}`} title={ev.fileName}>
                          {ev.fileName || '-'}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1 max-w-[160px]">
                          <FolderOpen className={`w-3.5 h-3.5 shrink-0 ${mutedCls}`} />
                          <span className="truncate">{ev.categoryName || (isEn ? 'General' : 'عمومی')}</span>
                        </div>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <User className={`w-3.5 h-3.5 shrink-0 ${mutedCls}`} />
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{ev.uploadedBy}</div>
                            {ev.userRole && (
                              <div className={`text-[10px] truncate ${mutedCls}`}>{ev.userRole}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleCopy(ev.id, ev.clientIp)}
                          title={isEn ? 'Copy IP address' : 'کپی آدرس IP'}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-mono text-[11px] border transition cursor-pointer ${subSurfaceCls} hover:border-emerald-500/40`}
                        >
                          <Globe className="w-3 h-3 text-cyan-400 shrink-0" />
                          <span>{ev.clientIp}</span>
                          {copiedKey === ev.id ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3 opacity-50" />
                          )}
                        </button>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap font-mono text-[11px] tabular-nums">
                        {formatFileSize(ev.fileSizeBytes, isEn)}
                        {ev.extension && (
                          <div className={`text-[10px] uppercase ${mutedCls}`}>{ev.extension}</div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-[11px]">
                          {renderDeviceIcon(ev.deviceType)}
                          <div className="min-w-0">
                            <div className="truncate max-w-[140px]">{ev.browserLabel || '-'}</div>
                            <div className={`text-[10px] truncate max-w-[140px] ${mutedCls}`}>
                              {ev.osLabel || '-'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setInspected(ev);
                            setIsMaximized(false);
                          }}
                          className={`p-1.5 rounded-lg border transition cursor-pointer ${subSurfaceCls} hover:text-emerald-400 hover:border-emerald-500/40`}
                          title={isEn ? 'Inspect full details' : 'مشاهده جزئیات کامل'}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-inherit text-xs">
            <span className={mutedCls}>
              {isEn
                ? `Showing ${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, filteredEvents.length)} of ${filteredEvents.length}`
                : `نمایش ${(safePage - 1) * pageSize + 1} تا ${Math.min(safePage * pageSize, filteredEvents.length)} از ${filteredEvents.length}`}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className={`px-3 py-1 rounded-lg border cursor-pointer disabled:opacity-40 ${subSurfaceCls}`}
              >
                {isEn ? 'Previous' : 'قبلی'}
              </button>
              <span className="px-2 font-mono">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className={`px-3 py-1 rounded-lg border cursor-pointer disabled:opacity-40 ${subSurfaceCls}`}
              >
                {isEn ? 'Next' : 'بعدی'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Inspection Modal (Rule 7 compliant: bottom-8 clearance, Close/Minimize/Fullscreen, theme & i18n) */}
      {inspected &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed top-0 left-0 right-0 bottom-8 z-[9999] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-5"
            dir={isRtl ? 'rtl' : 'ltr'}
            onClick={() => setInspected(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`border shadow-2xl flex flex-col overflow-hidden ${
                isMaximized ? 'w-full h-full rounded-xl' : 'w-full max-w-2xl max-h-full rounded-2xl'
              } ${isLightMode ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-950 border-slate-800 text-slate-100'}`}
            >
              <div
                className={`flex items-center justify-between gap-3 px-4 py-3 border-b ${
                  isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                  <h3 className="text-sm font-bold truncate">
                    {isEn ? 'Upload Audit Record Details' : 'جزئیات کامل لاگ آپلود'}
                  </h3>
                </div>
                <ModalHeaderControls
                  onClose={() => setInspected(null)}
                  onMinimize={() => setInspected(null)}
                  onMaximizeToggle={() => setIsMaximized((m) => !m)}
                  isMaximized={isMaximized}
                  isLightMode={isLightMode}
                  isEn={isEn}
                />
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    {
                      label: isEn ? 'Media Title' : 'عنوان رسانه',
                      value: inspected.mediaTitle || '-',
                    },
                    {
                      label: isEn ? 'Media Type & Action' : 'نوع و عملیات',
                      value: `${getTypeMeta(inspected.mediaType).label} (${
                        inspected.action === 'replaced'
                          ? isEn ? 'Replaced' : 'جایگزینی'
                          : isEn ? 'Uploaded' : 'آپلود جدید'
                      })`,
                    },
                    {
                      label: isEn ? 'Date & Time' : 'تاریخ و ساعت دقیق',
                      value: formatDateTime(inspected.timestamp),
                    },
                    {
                      label: isEn ? 'Channel / Category' : 'دسته / کانال',
                      value: inspected.categoryName || (isEn ? 'General' : 'عمومی'),
                    },
                    {
                      label: isEn ? 'Uploaded By' : 'کاربر آپلودکننده',
                      value: inspected.uploadedBy,
                    },
                    {
                      label: isEn ? 'User Role' : 'نقش کاربر',
                      value: inspected.userRole || '-',
                    },
                    {
                      label: isEn ? 'Source IP Address' : 'آدرس IP مبدا',
                      value: inspected.clientIp,
                    },
                    {
                      label: isEn ? 'File Size & Format' : 'حجم و فرمت فایل',
                      value: `${formatFileSize(inspected.fileSizeBytes, isEn)} (${inspected.extension.toUpperCase() || '-'})`,
                    },
                    {
                      label: isEn ? 'File Name' : 'نام فایل',
                      value: inspected.fileName || '-',
                    },
                    {
                      label: isEn ? 'MIME Type' : 'نوع MIME',
                      value: inspected.mimeType || '-',
                    },
                    {
                      label: isEn ? 'Status / Visibility' : 'وضعیت / سطح نمایش',
                      value: `${inspected.status || '-'} / ${inspected.visibility || '-'}`,
                    },
                    {
                      label: isEn ? 'Browser & OS' : 'مرورگر و سیستم‌عامل',
                      value: `${inspected.browserLabel || '-'} · ${inspected.osLabel || '-'}`,
                    },
                  ].map((item) => (
                    <div key={item.label} className={`rounded-xl border p-3 ${subSurfaceCls}`}>
                      <div className={`text-[10px] font-medium mb-1 ${mutedCls}`}>{item.label}</div>
                      <div className="font-semibold break-words select-all">{item.value}</div>
                    </div>
                  ))}
                </div>

                {inspected.userAgent && (
                  <div className={`rounded-xl border p-3 ${subSurfaceCls}`}>
                    <div className={`text-[10px] font-medium mb-1 flex items-center gap-1 ${mutedCls}`}>
                      <Shield className="w-3 h-3" />
                      <span>{isEn ? 'Raw User-Agent' : 'رشته کامل User-Agent'}</span>
                    </div>
                    <div className="font-mono text-[11px] break-all opacity-85 select-all">
                      {inspected.userAgent}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
