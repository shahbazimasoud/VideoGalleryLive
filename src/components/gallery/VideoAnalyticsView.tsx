import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Eye,
  Clock,
  Share2,
  ThumbsUp,
  Download,
  RefreshCw,
  Calendar,
  TrendingUp,
  TrendingDown,
  Flame,
  Film,
  Search,
  Play,
  FileSpreadsheet,
  FileJson,
  Printer,
  FolderOpen,
  ArrowUpDown,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  AnalyticsVideoRow,
  fetchVideoAnalytics,
  formatDuration,
  formatPersianDate,
  formatWatchDuration,
  VideoAnalyticsReport,
} from '../../services/galleryApi';
import { VideoGalleryItemDto } from '../../types';
import { ReportExportMenuButton } from '../common/ReportExportMenuButton';
import { VideoPlayerModal } from './VideoPlayerModal';
import {
  AnalyticsMetricKey,
  CategoryDonutChart,
  formatShortDate,
  getCategoryHex,
  HourlyPatternBarChart,
  SlotDistributionBarChart,
  TrendAreaChart,
  WeeklyPeakBarChart,
} from './analyticsCharts';

interface VideoAnalyticsViewProps {
  isEn?: boolean;
  isRtl?: boolean;
  isLightMode?: boolean;
  isActive?: boolean;
}

type DatePreset = '7d' | '30d' | '90d' | '180d' | '365d' | 'custom';
type LeaderboardTab = 'views' | 'shares' | 'likes' | 'watchSeconds' | 'downloads' | 'table';
type SortField = 'views' | 'shares' | 'likes' | 'watchSeconds' | 'downloads' | 'completion' | 'title';

function toDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPresetRange(preset: Exclude<DatePreset, 'custom'>): { from: string; to: string } {
  const today = new Date();
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : preset === '90d' ? 90 : preset === '180d' ? 180 : 365;
  const from = new Date(today);
  from.setDate(today.getDate() - (days - 1));
  return { from: toDateInputValue(from), to: toDateInputValue(today) };
}

function csvEscape(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export const VideoAnalyticsView: React.FC<VideoAnalyticsViewProps> = ({
  isEn = false,
  isRtl = true,
  isLightMode = false,
  isActive = true,
}) => {
  const initialRange = useMemo(() => getPresetRange('90d'), []);
  const [preset, setPreset] = useState<DatePreset>('90d');
  const [fromDate, setFromDate] = useState<string>(initialRange.from);
  const [toDate, setToDate] = useState<string>(initialRange.to);
  const [categoryId, setCategoryId] = useState<string>('all');

  const [report, setReport] = useState<VideoAnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [trendMetric, setTrendMetric] = useState<AnalyticsMetricKey>('watchSeconds');
  const [donutMetric, setDonutMetric] = useState<'views' | 'watchSeconds' | 'likes' | 'shares'>('watchSeconds');
  const [hourlyMetric, setHourlyMetric] = useState<AnalyticsMetricKey>('watchSeconds');
  const [slotMode, setSlotMode] = useState<'slots' | 'weekdays'>('slots');
  const [showViewsOverlay, setShowViewsOverlay] = useState<boolean>(true);

  const [leaderTab, setLeaderTab] = useState<LeaderboardTab>('views');
  const [rankingBasis, setRankingBasis] = useState<'range' | 'allTime'>('range');
  const [tableSearch, setTableSearch] = useState('');
  const [sortField, setSortField] = useState<SortField>('views');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const [previewVideo, setPreviewVideo] = useState<VideoGalleryItemDto | null>(null);

  const reqSeqRef = useRef(0);
  const prevActiveRef = useRef(isActive);
  const loc = isEn ? 'en-US' : 'fa-IR';

  const loadAnalytics = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchVideoAnalytics({
        from: fromDate,
        to: toDate,
        categoryId,
        weekStart: isEn ? 'mon' : 'sat',
      });
      if (seq !== reqSeqRef.current) return;
      setReport(data);
      // Automatically show all-time totals on leaderboard if no events occurred in this window yet
      if (!data.dataMeta.hasEvents && data.dataMeta.legacyTotalsAvailable) {
        setRankingBasis('allTime');
      }
    } catch (err: any) {
      if (seq !== reqSeqRef.current) return;
      setError(err?.message || (isEn ? 'Failed to load video analytics.' : 'خطا در دریافت گزارش آماری ویدیوها'));
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
  }, [fromDate, toDate, categoryId, isEn]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    if (isActive && !prevActiveRef.current) {
      void loadAnalytics();
    }
    prevActiveRef.current = isActive;
  }, [isActive, loadAnalytics]);

  const handleSelectPreset = (next: DatePreset) => {
    setPreset(next);
    if (next !== 'custom') {
      const r = getPresetRange(next);
      setFromDate(r.from);
      setToDate(r.to);
    }
  };

  const metricLabels: Record<AnalyticsMetricKey, string> = useMemo(
    () => ({
      watchSeconds: isEn ? 'Watch Time' : 'زمان تماشا',
      views: isEn ? 'Views' : 'بازدید',
      shares: isEn ? 'Shares' : 'اشتراک‌گذاری',
      likes: isEn ? 'Likes' : 'لایک',
      downloads: isEn ? 'Downloads' : 'دانلود',
    }),
    [isEn]
  );

  const getVideoMetric = useCallback(
    (v: AnalyticsVideoRow, field: 'views' | 'shares' | 'likes' | 'watchSeconds' | 'downloads') => {
      if (rankingBasis === 'allTime') {
        if (field === 'views') return v.allTimeViews;
        if (field === 'shares') return v.allTimeShares;
        if (field === 'likes') return v.allTimeLikes;
        if (field === 'downloads') return v.allTimeDownloads;
        return v.allTimeWatchSeconds;
      }
      if (field === 'views') return v.rangeViews;
      if (field === 'shares') return v.rangeShares;
      if (field === 'likes') return v.rangeLikes;
      if (field === 'downloads') return v.rangeDownloads;
      return v.rangeWatchSeconds;
    },
    [rankingBasis]
  );

  const rankedVideos = useMemo(() => {
    if (!report) return [];
    const list = [...report.videos];
    if (leaderTab !== 'table') {
      return list
        .sort((a, b) => getVideoMetric(b, leaderTab) - getVideoMetric(a, leaderTab) || b.allTimeViews - a.allTimeViews)
        .slice(0, 10);
    }
    const q = tableSearch.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (v) =>
            v.title.toLowerCase().includes(q) ||
            v.categoryName.toLowerCase().includes(q) ||
            v.uploadedByName.toLowerCase().includes(q)
        )
      : list;
    return filtered.sort((a, b) => {
      if (sortField === 'title') {
        return sortDir === 'asc'
          ? a.title.localeCompare(b.title, isEn ? 'en' : 'fa')
          : b.title.localeCompare(a.title, isEn ? 'en' : 'fa');
      }
      const av = sortField === 'completion' ? a.completionRate : getVideoMetric(a, sortField);
      const bv = sortField === 'completion' ? b.completionRate : getVideoMetric(b, sortField);
      return sortDir === 'asc' ? av - bv : bv - av;
    });
  }, [report, leaderTab, tableSearch, sortField, sortDir, getVideoMetric, isEn]);

  const maxLeaderValue = useMemo(() => {
    if (leaderTab === 'table' || rankedVideos.length === 0) return 0;
    return Math.max(0, ...rankedVideos.map((v) => getVideoMetric(v, leaderTab)));
  }, [rankedVideos, leaderTab, getVideoMetric]);

  const handleSortClick = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(field === 'title' ? 'asc' : 'desc');
    }
  };

  // Export CSV (UTF-8 BOM for proper Persian rendering in Excel)
  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      'Title',
      'Category',
      'Duration (s)',
      'Range Views',
      'Range Watch (s)',
      'Range Shares',
      'Range Likes',
      'Range Downloads',
      'All-Time Views',
      'All-Time Watch (s)',
      'All-Time Shares',
      'All-Time Likes',
      'All-Time Downloads',
      'Completion (%)',
      'Created At',
    ];
    const rows = report.videos.map((v) => [
      v.title,
      v.categoryName,
      Math.round(v.durationSeconds || 0),
      v.rangeViews,
      v.rangeWatchSeconds,
      v.rangeShares,
      v.rangeLikes,
      v.rangeDownloads,
      v.allTimeViews,
      v.allTimeWatchSeconds,
      v.allTimeShares,
      v.allTimeLikes,
      v.allTimeDownloads,
      v.completionRate,
      v.createdAt,
    ]);
    const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `video-analytics_${report.range.from}_${report.range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `video-analytics_${report.range.from}_${report.range.to}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Theme surface helpers (strict isLightMode pairing)
  const cardCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-slate-900/60 border-white/10 text-slate-100';
  const mutedCls = isLightMode ? 'text-slate-500' : 'text-slate-400';
  const subtleBg = isLightMode ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10';
  const inputCls = isLightMode
    ? 'bg-slate-50 border-slate-200 text-slate-900'
    : 'bg-slate-950/70 border-white/10 text-slate-100';

  const renderDelta = (pct: number | null) => {
    if (pct === null || !Number.isFinite(pct)) return null;
    const positive = pct >= 0;
    return (
      <span
        className={`inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
          positive ? 'text-emerald-500' : 'text-rose-500'
        }`}
      >
        {positive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
        {positive ? '+' : ''}
        {pct.toLocaleString(loc)}%
      </span>
    );
  };

  const metricButtons: AnalyticsMetricKey[] = ['watchSeconds', 'views', 'shares', 'likes', 'downloads'];

  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 pb-14 space-y-5" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Header & Global Report Filters */}
      <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardCls}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                isLightMode
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-600'
                  : 'bg-cyan-500/15 border-cyan-500/25 text-cyan-400'
              }`}
            >
              <BarChart3 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight">
                {isEn ? 'Video Analytics & Reports' : 'آمار و گزارش ویدیوها'}
              </h1>
              <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5 ${mutedCls}`}>
                <span>
                  {report?.scope.isSuperAdmin
                    ? isEn
                      ? 'All categories (Super Admin)'
                      : 'دسترسی کامل به همه دسته‌بندی‌ها'
                    : report?.scope.isAllCategories
                    ? isEn
                      ? 'All accessible categories'
                      : 'همه دسته‌بندی‌های مجاز'
                    : isEn
                    ? `${(report?.scope.accessibleCategories.length || 0).toLocaleString(loc)} accessible categories`
                    : `${(report?.scope.accessibleCategories.length || 0).toLocaleString(loc)} دسته‌بندی مجاز`}
                </span>
                {report && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {formatShortDate(report.range.from, isEn)} – {formatShortDate(report.range.to, isEn)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {report.range.daysCount.toLocaleString(loc)} {isEn ? 'days' : 'روز'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAnalytics()}
              disabled={loading}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                isLightMode
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isEn ? 'Refresh' : 'بروزرسانی'}</span>
            </button>

            <ReportExportMenuButton
              label={isEn ? 'Export' : 'خروجی گزارش'}
              menuTitle={isEn ? 'Export analytics report' : 'خروجی گرفتن از گزارش تحلیلی'}
              isLightMode={isLightMode}
              isRtl={isRtl}
              disabled={!report}
              options={[
                {
                  id: 'csv',
                  label: isEn ? 'Export CSV (Excel)' : 'خروجی CSV (سازگار با اکسل)',
                  description: isEn ? 'Full video rankings & metrics table' : 'جدول کامل عملکرد ویدیوها با پشتیبانی فارسی',
                  icon: <FileSpreadsheet className="w-4 h-4" />,
                  tone: 'emerald',
                  badge: 'CSV',
                  onSelect: handleExportCsv,
                },
                {
                  id: 'json',
                  label: isEn ? 'Export JSON' : 'خروجی JSON',
                  description: isEn ? 'Raw series, weekly peaks & hourly data' : 'داده کامل سری زمانی، هفته‌های اوج و ساعتی',
                  icon: <FileJson className="w-4 h-4" />,
                  tone: 'sky',
                  badge: 'JSON',
                  onSelect: handleExportJson,
                },
                {
                  id: 'print',
                  label: isEn ? 'Print / PDF' : 'چاپ / PDF',
                  description: isEn ? 'Print current analytics view' : 'چاپ مستقیم یا ذخیره نسخه PDF صفحه',
                  icon: <Printer className="w-4 h-4" />,
                  tone: 'indigo',
                  onSelect: () => window.print(),
                },
              ]}
            />
          </div>
        </div>

        {/* Global Date Range + Category Filter Controls */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 pt-3 border-t ${
            isLightMode ? 'border-slate-200' : 'border-white/10'
          }`}
        >
          {/* Date Presets */}
          <div className="flex flex-wrap items-center gap-2">
            <div className={`inline-flex items-center p-1 rounded-xl border gap-0.5 ${subtleBg}`}>
              {(
                [
                  { id: '7d', fa: '۷ روز', en: '7D' },
                  { id: '30d', fa: '۳۰ روز', en: '30D' },
                  { id: '90d', fa: '۹۰ روز', en: '90D' },
                  { id: '180d', fa: '۶ ماه', en: '6M' },
                  { id: '365d', fa: '۱ سال', en: '1Y' },
                  { id: 'custom', fa: 'دلخواه', en: 'Custom' },
                ] as { id: DatePreset; fa: string; en: string }[]
              ).map((p) => {
                const active = preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? isLightMode
                          ? 'bg-white text-indigo-700 shadow-xs'
                          : 'bg-cyan-500/20 text-cyan-300'
                        : isLightMode
                        ? 'text-slate-600 hover:text-slate-900'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isEn ? p.en : p.fa}
                  </button>
                );
              })}
            </div>

            {preset === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Calendar className={`w-3.5 h-3.5 ${mutedCls}`} />
                <input
                  type="date"
                  value={fromDate}
                  max={toDate}
                  onChange={(e) => e.target.value && setFromDate(e.target.value)}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs tabular-nums ${inputCls}`}
                />
                <span className={mutedCls}>{isEn ? 'to' : 'تا'}</span>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate}
                  onChange={(e) => e.target.value && setToDate(e.target.value)}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs tabular-nums ${inputCls}`}
                />
              </div>
            )}
          </div>

          {/* Scoped Category Selector */}
          <div className="flex items-center gap-2 min-w-[210px]">
            <FolderOpen className={`w-4 h-4 shrink-0 ${mutedCls}`} />
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={`w-full sm:w-56 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer focus:outline-none ${inputCls}`}
            >
              <option value="all">
                {report?.scope.isAllCategories
                  ? isEn
                    ? 'All categories'
                    : 'همه دسته‌بندی‌ها'
                  : isEn
                  ? 'All my accessible categories'
                  : 'همه دسته‌بندی‌های مجاز من'}
              </option>
              {(report?.scope.accessibleCategories || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div
          className={`rounded-2xl border p-4 flex items-center gap-3 text-xs ${
            isLightMode
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Initial Loading Skeleton */}
      {loading && !report && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className={`h-24 rounded-2xl border animate-pulse ${
                  isLightMode ? 'bg-slate-200/70 border-slate-200' : 'bg-white/5 border-white/10'
                }`}
              />
            ))}
          </div>
          <div className="flex items-center justify-center py-12 gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{isEn ? 'Preparing analytics report...' : 'در حال آماده‌سازی گزارش تحلیلی...'}</span>
          </div>
        </div>
      )}

      {report && (
        <>
          {/* Informative banner if no timestamped events exist in selected window yet */}
          {!report.dataMeta.hasEvents && (
            <div
              className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                isLightMode
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
              }`}
            >
              <span>
                {report.dataMeta.legacyTotalsAvailable
                  ? isEn
                    ? 'No timestamped playback events were recorded in this date range yet. Time-series charts start populating as viewers watch, like, share, or download videos. All-time totals remain visible in the rankings below.'
                    : 'در این بازه تاریخی هنوز رویداد زمان‌دار جدیدی ثبت نشده است. نمودارهای زمانی به‌محض تماشا، لایک، اشتراک‌گذاری یا دانلود توسط کاربران تکمیل می‌شوند؛ آمار تجمعی کل تاریخ در جدول برترین ویدیوها قابل مشاهده است.'
                  : isEn
                  ? 'No viewing activity recorded yet for your accessible categories in this date range. Once users play, like, or share videos, all charts and peak analyses will populate automatically.'
                  : 'هنوز فعالیتی در بازه زمانی انتخاب‌شده برای دسته‌بندی‌های مجاز شما ثبت نشده است. با شروع تماشا، پسندیدن یا اشتراک‌گذاری ویدیوها، همه نمودارها و تحلیل‌های اوج به‌صورت خودکار تکمیل می‌شوند.'}
              </span>
            </div>
          )}

          {/* Row 1: 6 KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {[
              {
                label: isEn ? 'Views' : 'بازدید در بازه',
                value: report.kpis.totalViews.toLocaleString(loc),
                sub: isEn
                  ? `All-time: ${report.kpis.allTimeTotals.views.toLocaleString(loc)}`
                  : `کل تاریخ: ${report.kpis.allTimeTotals.views.toLocaleString(loc)}`,
                delta: report.kpis.viewsDeltaPct,
                icon: Eye,
                accent: isLightMode ? 'text-blue-600' : 'text-blue-400',
              },
              {
                label: isEn ? 'Watch Time' : 'مجموع زمان تماشا',
                value: formatWatchDuration(report.kpis.totalWatchSeconds, isEn),
                sub: isEn
                  ? `Avg/view: ${formatWatchDuration(report.kpis.avgWatchSecondsPerView, isEn)}`
                  : `میانگین هر بازدید: ${formatWatchDuration(report.kpis.avgWatchSecondsPerView, isEn)}`,
                delta: report.kpis.watchDeltaPct,
                icon: Clock,
                accent: isLightMode ? 'text-cyan-600' : 'text-cyan-400',
              },
              {
                label: isEn ? 'Shares' : 'اشتراک‌گذاری',
                value: report.kpis.totalShares.toLocaleString(loc),
                sub: isEn
                  ? `All-time: ${report.kpis.allTimeTotals.shares.toLocaleString(loc)}`
                  : `کل تاریخ: ${report.kpis.allTimeTotals.shares.toLocaleString(loc)}`,
                delta: report.kpis.sharesDeltaPct,
                icon: Share2,
                accent: isLightMode ? 'text-emerald-600' : 'text-emerald-400',
              },
              {
                label: isEn ? 'Likes' : 'پسندها (لایک)',
                value: report.kpis.totalLikes.toLocaleString(loc),
                sub: isEn
                  ? `Engagement: ${report.kpis.engagementRate.toLocaleString(loc)}%`
                  : `نرخ تعامل: ${report.kpis.engagementRate.toLocaleString(loc)}%`,
                delta: report.kpis.likesDeltaPct,
                icon: ThumbsUp,
                accent: isLightMode ? 'text-rose-600' : 'text-rose-400',
              },
              {
                label: isEn ? 'Downloads' : 'دانلودها',
                value: report.kpis.totalDownloads.toLocaleString(loc),
                sub: isEn
                  ? `${report.kpis.publishedVideos.toLocaleString(loc)} / ${report.kpis.totalVideos.toLocaleString(loc)} published`
                  : `${report.kpis.publishedVideos.toLocaleString(loc)} از ${report.kpis.totalVideos.toLocaleString(loc)} منتشرشده`,
                delta: report.kpis.downloadsDeltaPct,
                icon: Download,
                accent: isLightMode ? 'text-violet-600' : 'text-violet-400',
              },
              {
                label: isEn ? 'Peak Hour' : 'ساعت اوج تماشا',
                value: report.kpis.peakHour ? report.kpis.peakHour.rangeLabel : '—',
                sub: report.kpis.peakWeek
                  ? isEn
                    ? `Peak wk: ${formatShortDate(report.kpis.peakWeek.weekStart, true)}`
                    : `هفته اوج: ${formatShortDate(report.kpis.peakWeek.weekStart, false)}`
                  : isEn
                  ? 'Awaiting data'
                  : 'در انتظار داده',
                delta: null,
                icon: Flame,
                accent: isLightMode ? 'text-amber-600' : 'text-amber-400',
              },
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div key={kpi.label} className={`rounded-2xl border p-3.5 sm:p-4 flex flex-col justify-between gap-2 ${cardCls}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-medium truncate ${mutedCls}`}>{kpi.label}</span>
                    <Icon className={`w-4 h-4 shrink-0 ${kpi.accent}`} />
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums leading-tight truncate">
                    {kpi.value}
                  </div>
                  <div className="flex items-center justify-between gap-1.5 min-h-[16px]">
                    <span className={`text-[10px] tabular-nums truncate ${mutedCls}`}>{kpi.sub}</span>
                    {renderDelta(kpi.delta)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Row 2: Daily Trend Area Chart (8) + Category Breakdown Donut (4) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <section className={`lg:col-span-8 rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${cardCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    {isEn ? 'Activity Trend Over Time' : 'روند فعالیت در بازه انتخاب‌شده'}
                  </h2>
                  <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                    {isEn
                      ? 'Hover over any point to inspect daily views, watch time, shares, and likes.'
                      : 'برای مشاهده جزئیات بازدید، زمان تماشا، اشتراک‌گذاری و لایک هر روز روی نمودار هاور کنید.'}
                  </p>
                </div>
                <div className={`inline-flex flex-wrap items-center p-1 rounded-xl border gap-0.5 ${subtleBg}`}>
                  {metricButtons.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTrendMetric(m)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                        trendMetric === m
                          ? isLightMode
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'bg-white/15 text-white'
                          : isLightMode
                          ? 'text-slate-600 hover:text-slate-900'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {metricLabels[m]}
                    </button>
                  ))}
                </div>
              </div>

              <TrendAreaChart
                data={report.dailySeries}
                metric={trendMetric}
                metricLabel={metricLabels[trendMetric]}
                isLightMode={isLightMode}
                isEn={isEn}
                isRtl={isRtl}
              />
            </section>

            <section className={`lg:col-span-4 rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${cardCls}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    {isEn ? 'Category Share' : 'سهم دسته‌بندی‌ها'}
                  </h2>
                  <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                    {isEn ? 'Click a category to filter' : 'کلیک برای فیلتر کل گزارش'}
                  </p>
                </div>
                <select
                  value={donutMetric}
                  onChange={(e) => setDonutMetric(e.target.value as any)}
                  className={`px-2 py-1 rounded-lg border text-[11px] cursor-pointer ${inputCls}`}
                >
                  <option value="watchSeconds">{isEn ? 'Watch time' : 'زمان تماشا'}</option>
                  <option value="views">{isEn ? 'Views' : 'بازدید'}</option>
                  <option value="shares">{isEn ? 'Shares' : 'اشتراک'}</option>
                  <option value="likes">{isEn ? 'Likes' : 'لایک'}</option>
                </select>
              </div>

              <div className="flex-1 flex items-center justify-center">
                <CategoryDonutChart
                  categories={report.categoryBreakdown}
                  metric={donutMetric}
                  useAllTime={rankingBasis === 'allTime' && !report.dataMeta.hasEvents}
                  onSelectCategory={(cid) => setCategoryId((prev) => (prev === cid ? 'all' : cid))}
                  isLightMode={isLightMode}
                  isEn={isEn}
                  isRtl={isRtl}
                />
              </div>
            </section>
          </div>

          {/* Row 3: Weekly Watch Time & Peak Weeks Identification */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <section className={`lg:col-span-8 rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${cardCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    {isEn ? 'Weekly Watch Time & Peak Weeks' : 'نمودار هفتگی زمان مشاهده و شناسایی هفته‌های اوج'}
                  </h2>
                  <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                    {isEn
                      ? 'Amber bars mark peak weeks exceeding average activity. Dashed line shows the weekly mean.'
                      : 'ستون‌های کهربایی نشان‌دهنده هفته‌های اوج تماشا هستند و خط چین میانگین هفتگی را نمایش می‌دهد.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowViewsOverlay((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    showViewsOverlay
                      ? isLightMode
                        ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                        : 'bg-indigo-500/20 border-indigo-400/35 text-indigo-200'
                      : isLightMode
                      ? 'bg-slate-50 border-slate-200 text-slate-600'
                      : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  {showViewsOverlay
                    ? isEn
                      ? 'Views trend line: On'
                      : 'خط روند بازدید: فعال'
                    : isEn
                    ? 'Views trend line: Off'
                    : 'خط روند بازدید: غیرفعال'}
                </button>
              </div>

              <WeeklyPeakBarChart
                data={report.weeklySeries}
                avgWatchSeconds={report.kpis.weeklyAvgWatchSeconds}
                avgViews={report.kpis.weeklyAvgViews}
                showViewsOverlay={showViewsOverlay}
                isLightMode={isLightMode}
                isEn={isEn}
                isRtl={isRtl}
              />
            </section>

            {/* Peak Weeks Spotlight Card */}
            <section className={`lg:col-span-4 rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${cardCls}`}>
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-amber-500 shrink-0" />
                <h2 className="text-sm font-bold">
                  {isEn ? 'Peak Weeks Detected' : 'هفته‌های اوج شناسایی‌شده'}
                </h2>
              </div>

              {report.peakWeeks.length === 0 ? (
                <div className={`flex-1 flex flex-col items-center justify-center text-center py-8 gap-2 text-xs ${mutedCls}`}>
                  <Flame className="w-6 h-6 opacity-35" />
                  <span>
                    {isEn
                      ? 'Peak weeks will be highlighted once weekly viewing activity is logged.'
                      : 'پس از ثبت فعالیت هفتگی کاربران، هفته‌های اوج این بازه در اینجا مشخص می‌شوند.'}
                  </span>
                </div>
              ) : (
                <div className="space-y-2.5 flex-1">
                  {report.peakWeeks.map((pw) => (
                    <div
                      key={pw.weekKey}
                      className={`rounded-xl border p-3 space-y-1.5 ${
                        isLightMode
                          ? 'bg-amber-50/70 border-amber-200/80'
                          : 'bg-amber-500/10 border-amber-400/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-amber-600 tabular-nums">
                          {isEn ? `Peak #${pw.peakRank}` : `رتبه اوج ${pw.peakRank?.toLocaleString('fa-IR')}`}
                        </span>
                        <span className={`text-[11px] font-semibold tabular-nums ${isLightMode ? 'text-slate-700' : 'text-slate-200'}`}>
                          {formatShortDate(pw.weekStart, isEn)} – {formatShortDate(pw.weekEnd, isEn)}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-base font-extrabold tabular-nums">
                          {formatWatchDuration(pw.watchSeconds, isEn)}
                        </span>
                        <span className="text-[11px] font-semibold text-emerald-500 tabular-nums">
                          {pw.vsAvgPercent >= 0 ? '+' : ''}
                          {pw.vsAvgPercent.toLocaleString(loc)}% {isEn ? 'vs avg' : 'بالاتر از میانگین'}
                        </span>
                      </div>
                      <div className={`flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums ${mutedCls}`}>
                        <span>
                          {pw.views.toLocaleString(loc)} {isEn ? 'views' : 'بازدید'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {pw.shares.toLocaleString(loc)} {isEn ? 'shares' : 'اشتراک'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {pw.likes.toLocaleString(loc)} {isEn ? 'likes' : 'لایک'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className={`pt-2 border-t text-[11px] flex items-center justify-between tabular-nums ${isLightMode ? 'border-slate-200' : 'border-white/10'} ${mutedCls}`}>
                <span>{isEn ? 'Weekly average' : 'میانگین هفتگی'}</span>
                <span className={`font-bold ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                  {formatWatchDuration(report.kpis.weeklyAvgWatchSeconds, isEn)} ·{' '}
                  {report.kpis.weeklyAvgViews.toLocaleString(loc)} {isEn ? 'views' : 'بازدید'}
                </span>
              </div>
            </section>
          </div>

          {/* Row 4: 24-Hour Pattern Bar Chart (7) + Watch-Time Slots / Weekdays (5) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <section className={`lg:col-span-7 rounded-2xl border p-4 sm:p-5 flex flex-col gap-2 ${cardCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    {isEn ? '24-Hour Activity Pattern' : 'الگوی ساعتی ۲۴ ساعته'}
                  </h2>
                  <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                    {isEn
                      ? 'Hover any hour bar to inspect watch time, views, shares, and likes.'
                      : 'روی هر ستون ساعتی هاور کنید تا زمان تماشا، بازدید، اشتراک و لایک نمایش داده شود.'}
                  </p>
                </div>
                <select
                  value={hourlyMetric}
                  onChange={(e) => setHourlyMetric(e.target.value as AnalyticsMetricKey)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${inputCls}`}
                >
                  {metricButtons.map((m) => (
                    <option key={m} value={m}>
                      {metricLabels[m]}
                    </option>
                  ))}
                </select>
              </div>

              <HourlyPatternBarChart
                data={report.hourlyPattern}
                metric={hourlyMetric}
                metricLabel={metricLabels[hourlyMetric]}
                isLightMode={isLightMode}
                isEn={isEn}
                isRtl={isRtl}
              />
            </section>

            <section className={`lg:col-span-5 rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${cardCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    {slotMode === 'slots'
                      ? isEn
                        ? 'Watch-Time Slots'
                        : 'بازه‌های زمان تماشا'
                      : isEn
                      ? 'Day-of-Week Pattern'
                      : 'الگوی روزهای هفته'}
                  </h2>
                  <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                    {isEn ? 'Hover bars for detailed breakdown' : 'هاور روی هر بازه برای جزئیات کامل'}
                  </p>
                </div>

                <div className={`inline-flex items-center p-0.5 rounded-lg border ${subtleBg}`}>
                  <button
                    type="button"
                    onClick={() => setSlotMode('slots')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                      slotMode === 'slots'
                        ? isLightMode
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'bg-white/15 text-white'
                        : mutedCls
                    }`}
                  >
                    {isEn ? '4h Slots' : 'بازه‌های ۴ ساعته'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlotMode('weekdays')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                      slotMode === 'weekdays'
                        ? isLightMode
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'bg-white/15 text-white'
                        : mutedCls
                    }`}
                  >
                    {isEn ? 'Weekdays' : 'روزهای هفته'}
                  </button>
                </div>
              </div>

              <SlotDistributionBarChart
                mode={slotMode}
                slots={report.watchTimeSlots}
                weekdays={report.weekdayPattern}
                metric={hourlyMetric}
                metricLabel={metricLabels[hourlyMetric]}
                isLightMode={isLightMode}
                isEn={isEn}
                isRtl={isRtl}
              />
            </section>
          </div>

          {/* Row 5: Top Videos Rankings & Full Performance Table */}
          <section className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {isEn ? 'Top Performing Videos' : 'برترین ویدیوها و عملکرد محتوا'}
                </h2>
                <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                  {isEn
                    ? 'Compare top videos by views, shares, likes, watch time, or downloads. Click any row to watch.'
                    : 'مقایسه پربازدیدترین، پربه‌اشتراک‌گذاری‌شده‌ترین، محبوب‌ترین و پربازده‌ترین ویدیوها. با کلیک روی هر ردیف ویدیو پخش می‌شود.'}
                </p>
              </div>

              <div className={`inline-flex items-center p-0.5 rounded-xl border ${subtleBg}`}>
                <button
                  type="button"
                  onClick={() => setRankingBasis('range')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    rankingBasis === 'range'
                      ? isLightMode
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'bg-cyan-500/20 text-cyan-300'
                      : mutedCls
                  }`}
                >
                  {isEn ? 'Selected range' : 'بازه انتخاب‌شده'}
                </button>
                <button
                  type="button"
                  onClick={() => setRankingBasis('allTime')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    rankingBasis === 'allTime'
                      ? isLightMode
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'bg-cyan-500/20 text-cyan-300'
                      : mutedCls
                  }`}
                >
                  {isEn ? 'All-time totals' : 'آمار کل تاریخ'}
                </button>
              </div>
            </div>

            {/* Leaderboard Metric Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className={`inline-flex flex-wrap items-center p-1 rounded-xl border gap-0.5 ${subtleBg}`}>
                {(
                  [
                    { id: 'views', fa: 'بیشترین بازدید', en: 'Most Views', icon: Eye },
                    { id: 'shares', fa: 'بیشترین اشتراک‌گذاری', en: 'Most Shares', icon: Share2 },
                    { id: 'likes', fa: 'بیشترین لایک', en: 'Most Likes', icon: ThumbsUp },
                    { id: 'watchSeconds', fa: 'بیشترین زمان تماشا', en: 'Watch Time', icon: Clock },
                    { id: 'downloads', fa: 'بیشترین دانلود', en: 'Most Downloads', icon: Download },
                    { id: 'table', fa: 'جدول کامل', en: 'All Videos', icon: ArrowUpDown },
                  ] as { id: LeaderboardTab; fa: string; en: string; icon: React.ComponentType<{ className?: string }> }[]
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = leaderTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setLeaderTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? isLightMode
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'bg-white/15 text-white'
                          : isLightMode
                          ? 'text-slate-600 hover:text-slate-900'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{isEn ? tab.en : tab.fa}</span>
                    </button>
                  );
                })}
              </div>

              {leaderTab === 'table' && (
                <div className="relative w-full sm:w-64">
                  <Search className={`w-3.5 h-3.5 absolute top-1/2 -translate-y-1/2 ${isRtl ? 'right-3' : 'left-3'} ${mutedCls}`} />
                  <input
                    type="text"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    placeholder={isEn ? 'Search title or category...' : 'جستجوی عنوان یا دسته‌بندی...'}
                    className={`w-full ${isRtl ? 'pr-8 pl-3' : 'pl-8 pr-3'} py-1.5 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                  />
                </div>
              )}
            </div>

            {rankedVideos.length === 0 ? (
              <div className={`py-12 text-center text-xs flex flex-col items-center gap-2 ${mutedCls}`}>
                <Film className="w-8 h-8 opacity-35" />
                <span>
                  {isEn
                    ? 'No videos found matching your accessible categories and filters.'
                    : 'ویدیویی در دسته‌بندی‌های مجاز و فیلترهای فعلی یافت نشد.'}
                </span>
              </div>
            ) : leaderTab !== 'table' ? (
              /* Horizontal Bar Ranked Leaderboard */
              <div className={`divide-y ${isLightMode ? 'divide-slate-100' : 'divide-white/10'}`}>
                {rankedVideos.map((v, idx) => {
                  const val = getVideoMetric(v, leaderTab);
                  const barPct = maxLeaderValue > 0 ? (val / maxLeaderValue) * 100 : 0;
                  const accentColor =
                    leaderTab === 'views'
                      ? '#3b82f6'
                      : leaderTab === 'shares'
                      ? '#10b981'
                      : leaderTab === 'likes'
                      ? '#f43f5e'
                      : leaderTab === 'downloads'
                      ? '#8b5cf6'
                      : '#06b6d4';

                  return (
                    <button
                      key={v.videoId}
                      type="button"
                      onClick={() => setPreviewVideo(v.videoDto)}
                      className={`w-full flex items-center gap-3 py-3 px-2 rounded-xl transition cursor-pointer text-start ${
                        isLightMode ? 'hover:bg-slate-50' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <span
                        className={`w-6 text-center font-mono text-xs font-bold tabular-nums shrink-0 ${
                          idx === 0
                            ? 'text-amber-500'
                            : idx === 1
                            ? isLightMode
                              ? 'text-slate-600'
                              : 'text-slate-300'
                            : mutedCls
                        }`}
                      >
                        {(idx + 1).toLocaleString(loc)}
                      </span>

                      <div className="relative w-16 h-10 rounded-lg overflow-hidden shrink-0 bg-slate-800 flex items-center justify-center">
                        {v.thumbnailUrl ? (
                          <img
                            src={v.thumbnailUrl}
                            alt={v.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <Film className="w-4 h-4 text-slate-500" />
                        )}
                        <div className="absolute inset-0 bg-black/0 hover:bg-black/30 flex items-center justify-center transition">
                          <Play className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100" />
                        </div>
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-semibold truncate">{v.title}</span>
                          <span className="text-xs sm:text-sm font-extrabold tabular-nums shrink-0" style={{ color: accentColor }}>
                            {leaderTab === 'watchSeconds'
                              ? formatWatchDuration(val, isEn)
                              : val.toLocaleString(loc)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums">
                          <span className="inline-flex items-center gap-1" style={{ color: getCategoryHex(v.categoryColor, idx) }}>
                            {v.categoryName}
                          </span>
                          <span className={mutedCls} aria-hidden="true">·</span>
                          <span className={mutedCls}>
                            {formatDuration(v.durationSeconds) || (isEn ? '—' : 'نامشخص')}
                          </span>
                          <span className={mutedCls} aria-hidden="true">·</span>
                          <span className={mutedCls}>
                            {getVideoMetric(v, 'views').toLocaleString(loc)} {isEn ? 'views' : 'بازدید'}
                          </span>
                          <span className={mutedCls} aria-hidden="true">·</span>
                          <span className={mutedCls}>
                            {getVideoMetric(v, 'shares').toLocaleString(loc)} {isEn ? 'shares' : 'اشتراک'}
                          </span>
                          <span className={mutedCls} aria-hidden="true">·</span>
                          <span className={mutedCls}>
                            {getVideoMetric(v, 'likes').toLocaleString(loc)} {isEn ? 'likes' : 'لایک'}
                          </span>
                        </div>

                        <div className={`w-full h-1.5 rounded-full overflow-hidden ${isLightMode ? 'bg-slate-100' : 'bg-white/5'}`}>
                          <div
                            style={{ width: val > 0 ? `${Math.max(2, barPct)}%` : '0%', backgroundColor: accentColor }}
                            className="h-full rounded-full transition-all duration-300"
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              /* Full Sortable Performance Table */
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className={`border-b ${isLightMode ? 'border-slate-200 text-slate-600' : 'border-white/10 text-slate-400'}`}>
                      <th className="py-2.5 px-2 text-start font-semibold">
                        <button type="button" onClick={() => handleSortClick('title')} className="inline-flex items-center gap-1 cursor-pointer hover:underline">
                          {isEn ? 'Video' : 'ویدیو'}
                          <ArrowUpDown className="w-3 h-3 opacity-60" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-start font-semibold hidden md:table-cell">
                        {isEn ? 'Category' : 'دسته‌بندی'}
                      </th>
                      {(
                        [
                          { id: 'views', fa: 'بازدید', en: 'Views' },
                          { id: 'watchSeconds', fa: 'زمان تماشا', en: 'Watch' },
                          { id: 'shares', fa: 'اشتراک', en: 'Shares' },
                          { id: 'likes', fa: 'لایک', en: 'Likes' },
                          { id: 'downloads', fa: 'دانلود', en: 'Downloads' },
                          { id: 'completion', fa: 'تکمیل', en: 'Completion' },
                        ] as { id: SortField; fa: string; en: string }[]
                      ).map((col) => (
                        <th key={col.id} className="py-2.5 px-2 text-end font-semibold whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSortClick(col.id)}
                            className={`inline-flex items-center gap-1 cursor-pointer hover:underline ${
                              sortField === col.id ? (isLightMode ? 'text-indigo-700' : 'text-cyan-400') : ''
                            }`}
                          >
                            {isEn ? col.en : col.fa}
                            <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isLightMode ? 'divide-slate-100' : 'divide-white/5'}`}>
                    {rankedVideos.map((v) => (
                      <tr
                        key={v.videoId}
                        onClick={() => setPreviewVideo(v.videoDto)}
                        className={`cursor-pointer transition ${
                          isLightMode ? 'hover:bg-slate-50' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2.5 min-w-[200px] max-w-[320px]">
                            <div className="w-12 h-7 rounded overflow-hidden shrink-0 bg-slate-800 flex items-center justify-center">
                              {v.thumbnailUrl ? (
                                <img
                                  src={v.thumbnailUrl}
                                  alt={v.title}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                                  }}
                                />
                              ) : (
                                <Film className="w-3.5 h-3.5 text-slate-500" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold truncate">{v.title}</div>
                              <div className={`text-[10px] tabular-nums ${mutedCls}`}>
                                {formatPersianDate(v.createdAt, isEn)}
                                {v.durationSeconds > 0 ? ` · ${formatDuration(v.durationSeconds)}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 hidden md:table-cell whitespace-nowrap">
                          <span className={`text-[11px] ${mutedCls}`}>{v.categoryName}</span>
                        </td>
                        <td className="py-2.5 px-2 text-end tabular-nums font-semibold">
                          {getVideoMetric(v, 'views').toLocaleString(loc)}
                        </td>
                        <td className="py-2.5 px-2 text-end tabular-nums whitespace-nowrap">
                          {formatWatchDuration(getVideoMetric(v, 'watchSeconds'), isEn)}
                        </td>
                        <td className="py-2.5 px-2 text-end tabular-nums text-emerald-500 font-semibold">
                          {getVideoMetric(v, 'shares').toLocaleString(loc)}
                        </td>
                        <td className="py-2.5 px-2 text-end tabular-nums text-rose-500 font-semibold">
                          {getVideoMetric(v, 'likes').toLocaleString(loc)}
                        </td>
                        <td className="py-2.5 px-2 text-end tabular-nums">
                          {getVideoMetric(v, 'downloads').toLocaleString(loc)}
                        </td>
                        <td className="py-2.5 px-2 text-end tabular-nums">
                          {v.completionRate > 0 ? `${v.completionRate.toLocaleString(loc)}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* Video Player Preview Modal */}
      <VideoPlayerModal
        video={previewVideo}
        allowDownload={true}
        isRtl={isRtl}
        isEn={isEn}
        isLightMode={isLightMode}
        onClose={() => setPreviewVideo(null)}
        onSelectVideo={(next) => setPreviewVideo(next)}
      />
    </div>
  );
};
