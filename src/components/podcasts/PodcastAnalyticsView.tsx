import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  Play,
  Pause,
  Clock,
  Share2,
  Heart,
  Download,
  RefreshCw,
  Calendar,
  TrendingUp,
  TrendingDown,
  Flame,
  Search,
  FileSpreadsheet,
  FileJson,
  Printer,
  FolderOpen,
  ArrowUpDown,
  AlertCircle,
  Loader2,
  Mic,
} from 'lucide-react';
import {
  AnalyticsPodcastRow,
  fetchPodcastAnalytics,
  formatAudioTime,
  PodcastAnalyticsReport,
} from '../../services/podcastApi';
import { formatPersianDate, formatWatchDuration } from '../../services/galleryApi';
import { ReportExportMenuButton } from '../common/ReportExportMenuButton';
import { PodcastCoverArt } from './PodcastCoverArt';
import { usePodcastPlayer } from './PodcastPlayerContext';
import {
  AnalyticsMetricKey,
  CategoryDonutChart,
  formatShortDate,
  getCategoryHex,
  HourlyPatternBarChart,
  SlotDistributionBarChart,
  TrendAreaChart,
  WeeklyPeakBarChart,
} from '../gallery/analyticsCharts';

interface PodcastAnalyticsViewProps {
  isEn?: boolean;
  isRtl?: boolean;
  isLightMode?: boolean;
  isActive?: boolean;
}

type DatePreset = '7d' | '30d' | '90d' | '180d' | '365d' | 'custom';
type LeaderboardTab = 'plays' | 'shares' | 'likes' | 'listenSeconds' | 'downloads' | 'table';
type SortField = 'plays' | 'shares' | 'likes' | 'listenSeconds' | 'downloads' | 'completion' | 'title';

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

export const PodcastAnalyticsView: React.FC<PodcastAnalyticsViewProps> = ({
  isEn = false,
  isRtl = true,
  isLightMode = false,
  isActive = true,
}) => {
  const { currentEpisode, isPlaying, playEpisode, togglePlay } = usePodcastPlayer();
  const initialRange = useMemo(() => getPresetRange('90d'), []);
  const [preset, setPreset] = useState<DatePreset>('90d');
  const [fromDate, setFromDate] = useState<string>(initialRange.from);
  const [toDate, setToDate] = useState<string>(initialRange.to);
  const [categoryId, setCategoryId] = useState<string>('all');

  const [report, setReport] = useState<PodcastAnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [trendMetric, setTrendMetric] = useState<AnalyticsMetricKey>('watchSeconds');
  const [donutMetric, setDonutMetric] = useState<'views' | 'watchSeconds' | 'likes' | 'shares'>('watchSeconds');
  const [hourlyMetric, setHourlyMetric] = useState<AnalyticsMetricKey>('watchSeconds');
  const [slotMode, setSlotMode] = useState<'slots' | 'weekdays'>('slots');
  const [showPlaysOverlay, setShowPlaysOverlay] = useState<boolean>(true);

  const [leaderTab, setLeaderTab] = useState<LeaderboardTab>('plays');
  const [rankingBasis, setRankingBasis] = useState<'range' | 'allTime'>('range');
  const [tableSearch, setTableSearch] = useState('');
  const [sortField, setSortField] = useState<SortField>('plays');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const reqSeqRef = useRef(0);
  const prevActiveRef = useRef(isActive);
  const loc = isEn ? 'en-US' : 'fa-IR';

  const loadAnalytics = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPodcastAnalytics({
        from: fromDate,
        to: toDate,
        categoryId,
        weekStart: isEn ? 'mon' : 'sat',
      });
      if (seq !== reqSeqRef.current) return;
      setReport(data);
      if (!data.dataMeta.hasEvents && data.dataMeta.legacyTotalsAvailable) {
        setRankingBasis('allTime');
      }
    } catch (err: any) {
      if (seq !== reqSeqRef.current) return;
      setError(err?.message || (isEn ? 'Failed to load podcast analytics.' : 'خطا در دریافت آمار و گزارش پادکست‌ها'));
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

  const listenLabel = isEn ? 'Listen time' : 'زمان شنیدن';
  const playsLabel = isEn ? 'Plays' : 'پخش';

  const metricLabels: Record<AnalyticsMetricKey, string> = useMemo(
    () => ({
      watchSeconds: isEn ? 'Listen Time' : 'زمان شنیدن',
      views: isEn ? 'Plays' : 'پخش',
      shares: isEn ? 'Shares' : 'اشتراک‌گذاری',
      likes: isEn ? 'Likes' : 'پسند (قلب)',
      downloads: isEn ? 'Downloads' : 'دانلود',
    }),
    [isEn]
  );

  const getEpisodeMetric = useCallback(
    (ep: AnalyticsPodcastRow, field: 'plays' | 'shares' | 'likes' | 'listenSeconds' | 'downloads') => {
      if (rankingBasis === 'allTime') {
        if (field === 'plays') return ep.allTimePlays;
        if (field === 'shares') return ep.allTimeShares;
        if (field === 'likes') return ep.allTimeLikes;
        if (field === 'downloads') return ep.allTimeDownloads;
        return ep.allTimeListenSeconds;
      }
      if (field === 'plays') return ep.rangePlays;
      if (field === 'shares') return ep.rangeShares;
      if (field === 'likes') return ep.rangeLikes;
      if (field === 'downloads') return ep.rangeDownloads;
      return ep.rangeListenSeconds;
    },
    [rankingBasis]
  );

  const rankedEpisodes = useMemo(() => {
    if (!report) return [];
    const list = [...report.episodes];
    if (leaderTab !== 'table') {
      return list
        .sort((a, b) => getEpisodeMetric(b, leaderTab) - getEpisodeMetric(a, leaderTab) || b.allTimePlays - a.allTimePlays)
        .slice(0, 10);
    }
    const q = tableSearch.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (ep) =>
            ep.title.toLowerCase().includes(q) ||
            ep.categoryName.toLowerCase().includes(q) ||
            ep.hostName.toLowerCase().includes(q) ||
            ep.uploadedByName.toLowerCase().includes(q)
        )
      : list;
    return filtered.sort((a, b) => {
      if (sortField === 'title') {
        return sortDir === 'asc'
          ? a.title.localeCompare(b.title, isEn ? 'en' : 'fa')
          : b.title.localeCompare(a.title, isEn ? 'en' : 'fa');
      }
      const av = sortField === 'completion' ? a.completionRate : getEpisodeMetric(a, sortField);
      const bv = sortField === 'completion' ? b.completionRate : getEpisodeMetric(b, sortField);
      return sortDir === 'asc' ? av - bv : bv - av;
    });
  }, [report, leaderTab, tableSearch, sortField, sortDir, getEpisodeMetric, isEn]);

  const maxLeaderValue = useMemo(() => {
    if (leaderTab === 'table' || rankedEpisodes.length === 0) return 0;
    return Math.max(0, ...rankedEpisodes.map((ep) => getEpisodeMetric(ep, leaderTab)));
  }, [rankedEpisodes, leaderTab, getEpisodeMetric]);

  const handleSortClick = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(field === 'title' ? 'asc' : 'desc');
    }
  };

  const handlePlayRow = (ep: AnalyticsPodcastRow) => {
    if (currentEpisode?.id === ep.episodeId) {
      togglePlay();
      return;
    }
    playEpisode(
      ep.episodeDto,
      rankedEpisodes.map((r) => r.episodeDto),
      false,
      isEn ? 'Podcast Analytics' : 'آمار و گزارش پادکست‌ها'
    );
  };

  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      'Title',
      'Host',
      'Channel',
      'Duration (s)',
      'Range Plays',
      'Range Listen (s)',
      'Range Shares',
      'Range Likes',
      'Range Downloads',
      'All-Time Plays',
      'All-Time Listen (s)',
      'All-Time Shares',
      'All-Time Likes',
      'All-Time Downloads',
      'Completion (%)',
      'Created At',
    ];
    const rows = report.episodes.map((ep) => [
      ep.title,
      ep.hostName,
      ep.categoryName,
      ep.durationSeconds,
      ep.rangePlays,
      ep.rangeListenSeconds,
      ep.rangeShares,
      ep.rangeLikes,
      ep.rangeDownloads,
      ep.allTimePlays,
      ep.allTimeListenSeconds,
      ep.allTimeShares,
      ep.allTimeLikes,
      ep.allTimeDownloads,
      ep.completionRate,
      ep.createdAt,
    ]);
    const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `podcast-analytics_${report.range.from}_${report.range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `podcast-analytics_${report.range.from}_${report.range.to}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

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
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 pb-20 space-y-5" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Header & Global Report Filters */}
      <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardCls}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                isLightMode
                  ? 'bg-fuchsia-50 border-fuchsia-200 text-fuchsia-600'
                  : 'bg-fuchsia-500/15 border-fuchsia-500/25 text-fuchsia-400'
              }`}
            >
              <Headphones className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight">
                {isEn ? 'Podcast Analytics & Reports' : 'آمار و گزارش پادکست‌ها'}
              </h1>
              <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5 ${mutedCls}`}>
                <span>
                  {report?.scope.isSuperAdmin
                    ? isEn
                      ? 'All podcast channels (Super Admin)'
                      : 'دسترسی کامل به همه کانال‌های پادکست'
                    : report?.scope.isAllCategories
                    ? isEn
                      ? 'All accessible podcast channels'
                      : 'همه کانال‌های پادکست مجاز'
                    : isEn
                    ? `${(report?.scope.accessibleCategories.length || 0).toLocaleString(loc)} accessible channels`
                    : `${(report?.scope.accessibleCategories.length || 0).toLocaleString(loc)} کانال مجاز`}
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
              menuTitle={isEn ? 'Export podcast analytics' : 'خروجی گرفتن از گزارش تحلیلی پادکست‌ها'}
              isLightMode={isLightMode}
              isRtl={isRtl}
              disabled={!report}
              options={[
                {
                  id: 'csv',
                  label: isEn ? 'Export CSV (Excel)' : 'خروجی CSV (سازگار با اکسل)',
                  description: isEn ? 'Full episode rankings & metrics table' : 'جدول کامل عملکرد پادکست‌ها با پشتیبانی فارسی',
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

        {/* Global Date Range + Channel Filter Controls */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 pt-3 border-t ${
            isLightMode ? 'border-slate-200' : 'border-white/10'
          }`}
        >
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
                          ? 'bg-white text-fuchsia-700 shadow-xs'
                          : 'bg-fuchsia-500/20 text-fuchsia-300'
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
                    ? 'All channels'
                    : 'همه کانال‌های پادکست'
                  : isEn
                  ? 'All my accessible channels'
                  : 'همه کانال‌های مجاز من'}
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
            <span>{isEn ? 'Preparing podcast analytics...' : 'در حال آماده‌سازی گزارش تحلیلی پادکست‌ها...'}</span>
          </div>
        </div>
      )}

      {report && (
        <>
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
                    ? 'No timestamped listening events were recorded in this date range yet. Time-series charts populate as listeners play, like, share, or download episodes. All-time totals remain visible in rankings below.'
                    : 'در این بازه تاریخی هنوز رویداد زمان‌دار جدیدی ثبت نشده است. نمودارهای زمانی به‌محض پخش، پسندیدن، اشتراک‌گذاری یا دانلود اپیزودها تکمیل می‌شوند؛ آمار کل تاریخ در جدول برترین پادکست‌ها قابل مشاهده است.'
                  : isEn
                  ? 'No listening activity recorded yet for your accessible channels in this date range. Once users play, like, or share episodes, all charts and peak analyses populate automatically.'
                  : 'هنوز فعالیتی در بازه زمانی انتخاب‌شده برای کانال‌های مجاز شما ثبت نشده است. با شروع شنیدن، پسندیدن یا اشتراک‌گذاری پادکست‌ها، همه نمودارها و تحلیل‌های اوج به‌صورت خودکار تکمیل می‌شوند.'}
              </span>
            </div>
          )}

          {/* Row 1: 6 KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {[
              {
                label: isEn ? 'Plays' : 'تعداد پخش در بازه',
                value: report.kpis.totalPlays.toLocaleString(loc),
                sub: isEn
                  ? `All-time: ${report.kpis.allTimeTotals.plays.toLocaleString(loc)}`
                  : `کل تاریخ: ${report.kpis.allTimeTotals.plays.toLocaleString(loc)}`,
                delta: report.kpis.playsDeltaPct,
                icon: Play,
                accent: isLightMode ? 'text-fuchsia-600' : 'text-fuchsia-400',
              },
              {
                label: isEn ? 'Listen Time' : 'مجموع زمان شنیدن',
                value: formatWatchDuration(report.kpis.totalListenSeconds, isEn),
                sub: isEn
                  ? `Avg/play: ${formatWatchDuration(report.kpis.avgListenSecondsPerPlay, isEn)}`
                  : `میانگین هر پخش: ${formatWatchDuration(report.kpis.avgListenSecondsPerPlay, isEn)}`,
                delta: report.kpis.listenDeltaPct,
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
                label: isEn ? 'Likes (Hearts)' : 'پسندها (قلب)',
                value: report.kpis.totalLikes.toLocaleString(loc),
                sub: isEn
                  ? `Engagement: ${report.kpis.engagementRate.toLocaleString(loc)}%`
                  : `نرخ تعامل: ${report.kpis.engagementRate.toLocaleString(loc)}%`,
                delta: report.kpis.likesDeltaPct,
                icon: Heart,
                accent: isLightMode ? 'text-rose-600' : 'text-rose-400',
              },
              {
                label: isEn ? 'Downloads' : 'دانلودها',
                value: report.kpis.totalDownloads.toLocaleString(loc),
                sub: isEn
                  ? `${report.kpis.publishedEpisodes.toLocaleString(loc)} / ${report.kpis.totalEpisodes.toLocaleString(loc)} published`
                  : `${report.kpis.publishedEpisodes.toLocaleString(loc)} از ${report.kpis.totalEpisodes.toLocaleString(loc)} منتشرشده`,
                delta: report.kpis.downloadsDeltaPct,
                icon: Download,
                accent: isLightMode ? 'text-violet-600' : 'text-violet-400',
              },
              {
                label: isEn ? 'Peak Hour' : 'ساعت اوج شنیدن',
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

          {/* Row 2: Daily Trend Area Chart (8) + Channel Breakdown Donut (4) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <section className={`lg:col-span-8 rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${cardCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    {isEn ? 'Listening Activity Trend' : 'روند شنیدن و تعامل در بازه انتخاب‌شده'}
                  </h2>
                  <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                    {isEn
                      ? 'Hover over any point to inspect daily plays, listen time, shares, and likes.'
                      : 'برای مشاهده جزئیات پخش، زمان شنیدن، اشتراک‌گذاری و لایک هر روز روی نمودار هاور کنید.'}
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
                watchLabel={listenLabel}
                viewsLabel={playsLabel}
                isLightMode={isLightMode}
                isEn={isEn}
                isRtl={isRtl}
              />
            </section>

            <section className={`lg:col-span-4 rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${cardCls}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    {isEn ? 'Channel Share' : 'سهم کانال‌های پادکست'}
                  </h2>
                  <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                    {isEn ? 'Click a channel to filter' : 'کلیک برای فیلتر کل گزارش'}
                  </p>
                </div>
                <select
                  value={donutMetric}
                  onChange={(e) => setDonutMetric(e.target.value as any)}
                  className={`px-2 py-1 rounded-lg border text-[11px] cursor-pointer ${inputCls}`}
                >
                  <option value="watchSeconds">{isEn ? 'Listen time' : 'زمان شنیدن'}</option>
                  <option value="views">{isEn ? 'Plays' : 'پخش'}</option>
                  <option value="shares">{isEn ? 'Shares' : 'اشتراک'}</option>
                  <option value="likes">{isEn ? 'Likes' : 'قلب'}</option>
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

          {/* Row 3: Weekly Listen Time & Peak Weeks Identification */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <section className={`lg:col-span-8 rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${cardCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    {isEn ? 'Weekly Listen Time & Peak Weeks' : 'نمودار هفتگی زمان شنیدن و شناسایی هفته‌های اوج'}
                  </h2>
                  <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                    {isEn
                      ? 'Amber bars mark peak weeks exceeding average listening. Dashed line shows the weekly mean.'
                      : 'ستون‌های کهربایی نشان‌دهنده هفته‌های اوج شنیدن هستند و خط چین میانگین هفتگی را نمایش می‌دهد.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPlaysOverlay((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    showPlaysOverlay
                      ? isLightMode
                        ? 'bg-fuchsia-50 border-fuchsia-200 text-fuchsia-700'
                        : 'bg-fuchsia-500/20 border-fuchsia-400/35 text-fuchsia-200'
                      : isLightMode
                      ? 'bg-slate-50 border-slate-200 text-slate-600'
                      : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  {showPlaysOverlay
                    ? isEn
                      ? 'Plays trend line: On'
                      : 'خط روند پخش: فعال'
                    : isEn
                    ? 'Plays trend line: Off'
                    : 'خط روند پخش: غیرفعال'}
                </button>
              </div>

              <WeeklyPeakBarChart
                data={report.weeklySeries}
                avgWatchSeconds={report.kpis.weeklyAvgListenSeconds}
                avgViews={report.kpis.weeklyAvgPlays}
                showViewsOverlay={showPlaysOverlay}
                watchLabel={listenLabel}
                viewsLabel={playsLabel}
                isLightMode={isLightMode}
                isEn={isEn}
                isRtl={isRtl}
              />
            </section>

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
                      ? 'Peak weeks will be highlighted once weekly listening activity is logged.'
                      : 'پس از ثبت فعالیت هفتگی شنوندگان، هفته‌های اوج این بازه در اینجا مشخص می‌شوند.'}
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
                          {pw.views.toLocaleString(loc)} {isEn ? 'plays' : 'پخش'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {pw.shares.toLocaleString(loc)} {isEn ? 'shares' : 'اشتراک'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {pw.likes.toLocaleString(loc)} {isEn ? 'likes' : 'قلب'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className={`pt-2 border-t text-[11px] flex items-center justify-between tabular-nums ${isLightMode ? 'border-slate-200' : 'border-white/10'} ${mutedCls}`}>
                <span>{isEn ? 'Weekly average' : 'میانگین هفتگی'}</span>
                <span className={`font-bold ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                  {formatWatchDuration(report.kpis.weeklyAvgListenSeconds, isEn)} ·{' '}
                  {report.kpis.weeklyAvgPlays.toLocaleString(loc)} {isEn ? 'plays' : 'پخش'}
                </span>
              </div>
            </section>
          </div>

          {/* Row 4: 24-Hour Pattern Bar Chart (7) + Listen-Time Slots / Weekdays (5) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <section className={`lg:col-span-7 rounded-2xl border p-4 sm:p-5 flex flex-col gap-2 ${cardCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    {isEn ? '24-Hour Listening Pattern' : 'الگوی ساعتی ۲۴ ساعته'}
                  </h2>
                  <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                    {isEn
                      ? 'Hover any hour bar to inspect listen time, plays, shares, and likes.'
                      : 'روی هر ستون ساعتی هاور کنید تا زمان شنیدن، پخش، اشتراک و لایک نمایش داده شود.'}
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
                watchLabel={listenLabel}
                viewsLabel={playsLabel}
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
                        ? 'Listening Time Slots'
                        : 'بازه‌های زمان شنیدن'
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
                watchLabel={listenLabel}
                viewsLabel={playsLabel}
                isLightMode={isLightMode}
                isEn={isEn}
                isRtl={isRtl}
              />
            </section>
          </div>

          {/* Row 5: Top Episodes Rankings & Full Performance Table */}
          <section className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {isEn ? 'Top Performing Podcast Episodes' : 'برترین پادکست‌ها و عملکرد اپیزودها'}
                </h2>
                <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                  {isEn
                    ? 'Compare top episodes by plays, shares, likes, listen time, or downloads. Click any row to listen.'
                    : 'مقایسه پرشنودترین، پربه‌اشتراک‌گذاری‌شده‌ترین، محبوب‌ترین و طولانی‌ترین اپیزودها. با کلیک روی هر ردیف پخش می‌شود.'}
                </p>
              </div>

              <div className={`inline-flex items-center p-0.5 rounded-xl border ${subtleBg}`}>
                <button
                  type="button"
                  onClick={() => setRankingBasis('range')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    rankingBasis === 'range'
                      ? isLightMode
                        ? 'bg-white text-fuchsia-700 shadow-xs'
                        : 'bg-fuchsia-500/20 text-fuchsia-300'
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
                        ? 'bg-white text-fuchsia-700 shadow-xs'
                        : 'bg-fuchsia-500/20 text-fuchsia-300'
                      : mutedCls
                  }`}
                >
                  {isEn ? 'All-time totals' : 'آمار کل تاریخ'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className={`inline-flex flex-wrap items-center p-1 rounded-xl border gap-0.5 ${subtleBg}`}>
                {(
                  [
                    { id: 'plays', fa: 'بیشترین پخش', en: 'Most Plays', icon: Play },
                    { id: 'shares', fa: 'بیشترین اشتراک‌گذاری', en: 'Most Shares', icon: Share2 },
                    { id: 'likes', fa: 'بیشترین قلب', en: 'Most Likes', icon: Heart },
                    { id: 'listenSeconds', fa: 'بیشترین زمان شنیدن', en: 'Listen Time', icon: Clock },
                    { id: 'downloads', fa: 'بیشترین دانلود', en: 'Most Downloads', icon: Download },
                    { id: 'table', fa: 'جدول کامل', en: 'All Episodes', icon: ArrowUpDown },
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
                    placeholder={isEn ? 'Search title, host or channel...' : 'جستجوی عنوان، مجری یا کانال...'}
                    className={`w-full ${isRtl ? 'pr-8 pl-3' : 'pl-8 pr-3'} py-1.5 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                  />
                </div>
              )}
            </div>

            {rankedEpisodes.length === 0 ? (
              <div className={`py-12 text-center text-xs flex flex-col items-center gap-2 ${mutedCls}`}>
                <Headphones className="w-8 h-8 opacity-35" />
                <span>
                  {isEn
                    ? 'No podcast episodes found matching your accessible channels and filters.'
                    : 'اپیزود پادکستی در کانال‌های مجاز و فیلترهای فعلی یافت نشد.'}
                </span>
              </div>
            ) : leaderTab !== 'table' ? (
              <div className={`divide-y ${isLightMode ? 'divide-slate-100' : 'divide-white/10'}`}>
                {rankedEpisodes.map((ep, idx) => {
                  const val = getEpisodeMetric(ep, leaderTab);
                  const barPct = maxLeaderValue > 0 ? (val / maxLeaderValue) * 100 : 0;
                  const activeNow = currentEpisode?.id === ep.episodeId;
                  const accentColor =
                    leaderTab === 'plays'
                      ? '#d946ef'
                      : leaderTab === 'shares'
                      ? '#10b981'
                      : leaderTab === 'likes'
                      ? '#f43f5e'
                      : leaderTab === 'downloads'
                      ? '#8b5cf6'
                      : '#06b6d4';

                  return (
                    <button
                      key={ep.episodeId}
                      type="button"
                      onClick={() => handlePlayRow(ep)}
                      className={`group w-full flex items-center gap-3 py-3 px-2 rounded-xl transition cursor-pointer text-start ${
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

                      <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 shadow">
                        <PodcastCoverArt
                          src={ep.coverUrl}
                          title={ep.title}
                          categoryName={ep.categoryName}
                          className="w-full h-full"
                          roundedClass="rounded-xl"
                          iconClassName="w-5 h-5"
                        />
                        <div
                          className={`absolute inset-0 bg-black/35 flex items-center justify-center transition-opacity ${
                            activeNow ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          {activeNow && isPlaying ? (
                            <Pause className="w-4 h-4 text-white fill-current" />
                          ) : (
                            <Play className="w-4 h-4 text-white fill-current ms-0.5" />
                          )}
                        </div>
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs sm:text-sm font-semibold truncate ${activeNow ? 'text-fuchsia-500' : ''}`}>
                            {ep.title}
                          </span>
                          <span className="text-xs sm:text-sm font-extrabold tabular-nums shrink-0" style={{ color: accentColor }}>
                            {leaderTab === 'listenSeconds'
                              ? formatWatchDuration(val, isEn)
                              : val.toLocaleString(loc)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums">
                          <span style={{ color: getCategoryHex(ep.categoryColor, idx) }}>
                            {ep.categoryName}
                          </span>
                          {ep.hostName && (
                            <>
                              <span className={mutedCls} aria-hidden="true">·</span>
                              <span className={`inline-flex items-center gap-1 ${mutedCls}`}>
                                <Mic className="w-3 h-3" />
                                {ep.hostName}
                              </span>
                            </>
                          )}
                          <span className={mutedCls} aria-hidden="true">·</span>
                          <span className={mutedCls}>
                            {ep.durationSeconds > 0 ? formatAudioTime(ep.durationSeconds) : isEn ? '—' : 'نامشخص'}
                          </span>
                          <span className={mutedCls} aria-hidden="true">·</span>
                          <span className={mutedCls}>
                            {getEpisodeMetric(ep, 'plays').toLocaleString(loc)} {isEn ? 'plays' : 'پخش'}
                          </span>
                          <span className={mutedCls} aria-hidden="true">·</span>
                          <span className={mutedCls}>
                            {getEpisodeMetric(ep, 'shares').toLocaleString(loc)} {isEn ? 'shares' : 'اشتراک'}
                          </span>
                          <span className={mutedCls} aria-hidden="true">·</span>
                          <span className={mutedCls}>
                            {getEpisodeMetric(ep, 'likes').toLocaleString(loc)} {isEn ? 'likes' : 'قلب'}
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
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className={`border-b ${isLightMode ? 'border-slate-200 text-slate-600' : 'border-white/10 text-slate-400'}`}>
                      <th className="py-2.5 px-2 text-start font-semibold">
                        <button type="button" onClick={() => handleSortClick('title')} className="inline-flex items-center gap-1 cursor-pointer hover:underline">
                          {isEn ? 'Episode' : 'اپیزود'}
                          <ArrowUpDown className="w-3 h-3 opacity-60" />
                        </button>
                      </th>
                      <th className="py-2.5 px-2 text-start font-semibold hidden md:table-cell">
                        {isEn ? 'Channel' : 'کانال'}
                      </th>
                      {(
                        [
                          { id: 'plays', fa: 'پخش', en: 'Plays' },
                          { id: 'listenSeconds', fa: 'زمان شنیدن', en: 'Listen' },
                          { id: 'shares', fa: 'اشتراک', en: 'Shares' },
                          { id: 'likes', fa: 'قلب', en: 'Likes' },
                          { id: 'downloads', fa: 'دانلود', en: 'Downloads' },
                          { id: 'completion', fa: 'تکمیل', en: 'Completion' },
                        ] as { id: SortField; fa: string; en: string }[]
                      ).map((col) => (
                        <th key={col.id} className="py-2.5 px-2 text-end font-semibold whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSortClick(col.id)}
                            className={`inline-flex items-center gap-1 cursor-pointer hover:underline ${
                              sortField === col.id ? (isLightMode ? 'text-fuchsia-700' : 'text-fuchsia-400') : ''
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
                    {rankedEpisodes.map((ep) => {
                      const activeNow = currentEpisode?.id === ep.episodeId;
                      return (
                        <tr
                          key={ep.episodeId}
                          onClick={() => handlePlayRow(ep)}
                          className={`cursor-pointer transition ${
                            isLightMode ? 'hover:bg-slate-50' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <td className="py-2.5 px-2">
                            <div className="flex items-center gap-2.5 min-w-[200px] max-w-[320px]">
                              <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0">
                                <PodcastCoverArt
                                  src={ep.coverUrl}
                                  title={ep.title}
                                  categoryName={ep.categoryName}
                                  className="w-full h-full"
                                  roundedClass="rounded-lg"
                                  iconClassName="w-4 h-4"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className={`font-semibold truncate ${activeNow ? 'text-fuchsia-500' : ''}`}>
                                  {ep.title}
                                </div>
                                <div className={`text-[10px] tabular-nums ${mutedCls}`}>
                                  {formatPersianDate(ep.createdAt, isEn)}
                                  {ep.durationSeconds > 0 ? ` · ${formatAudioTime(ep.durationSeconds)}` : ''}
                                  {ep.hostName ? ` · ${ep.hostName}` : ''}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 hidden md:table-cell whitespace-nowrap">
                            <span className={`text-[11px] ${mutedCls}`}>{ep.categoryName}</span>
                          </td>
                          <td className="py-2.5 px-2 text-end tabular-nums font-semibold">
                            {getEpisodeMetric(ep, 'plays').toLocaleString(loc)}
                          </td>
                          <td className="py-2.5 px-2 text-end tabular-nums whitespace-nowrap">
                            {formatWatchDuration(getEpisodeMetric(ep, 'listenSeconds'), isEn)}
                          </td>
                          <td className="py-2.5 px-2 text-end tabular-nums text-emerald-500 font-semibold">
                            {getEpisodeMetric(ep, 'shares').toLocaleString(loc)}
                          </td>
                          <td className="py-2.5 px-2 text-end tabular-nums text-rose-500 font-semibold">
                            {getEpisodeMetric(ep, 'likes').toLocaleString(loc)}
                          </td>
                          <td className="py-2.5 px-2 text-end tabular-nums">
                            {getEpisodeMetric(ep, 'downloads').toLocaleString(loc)}
                          </td>
                          <td className="py-2.5 px-2 text-end tabular-nums">
                            {ep.completionRate > 0 ? `${ep.completionRate.toLocaleString(loc)}%` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
