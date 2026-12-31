import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Flag,
  Search,
  RefreshCw,
  Loader2,
  Play,
  Pause,
  EyeOff,
  Trash2,
  CheckCircle2,
  Clock,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  MessageSquareText,
  User,
  Podcast,
} from 'lucide-react';
import {
  deletePodcastReportApi,
  fetchPodcastReports,
  PODCAST_REPORT_REASON_META,
  PodcastReportDto,
  PodcastReportReason,
  PodcastReportStatus,
  PodcastReportSummary,
  updatePodcastReportApi,
} from '../../services/podcastApi';
import { formatPersianDate } from '../../services/galleryApi';
import { ModalHeaderControls } from '../common/ModalHeaderControls';
import { DeleteConfirmModal } from '../common/DeleteConfirmModal';
import { AppToast, AppToastMessage } from '../common/AppToast';
import { PodcastCoverArt } from './PodcastCoverArt';
import { usePodcastPlayer } from './PodcastPlayerContext';

interface PodcastReportsViewProps {
  isEn?: boolean;
  isRtl?: boolean;
  isLightMode?: boolean;
  isActive?: boolean;
  onStatsChange?: (openCount: number) => void;
}

const STATUS_META: Record<
  PodcastReportStatus,
  { fa: string; en: string; badgeDark: string; badgeLight: string; icon: React.ComponentType<{ className?: string }> }
> = {
  open: {
    fa: 'باز',
    en: 'Open',
    badgeDark: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    badgeLight: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: AlertTriangle,
  },
  reviewing: {
    fa: 'در حال بررسی',
    en: 'Reviewing',
    badgeDark: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    badgeLight: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: Clock,
  },
  resolved: {
    fa: 'رسیدگی شده',
    en: 'Resolved',
    badgeDark: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    badgeLight: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle2,
  },
  dismissed: {
    fa: 'رد شده',
    en: 'Dismissed',
    badgeDark: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    badgeLight: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: XCircle,
  },
};

export const PodcastReportsView: React.FC<PodcastReportsViewProps> = ({
  isEn = false,
  isRtl = true,
  isLightMode = false,
  isActive = true,
  onStatsChange,
}) => {
  const { currentEpisode, isPlaying, playEpisode, togglePlay } = usePodcastPlayer();

  const [items, setItems] = useState<PodcastReportDto[]>([]);
  const [summary, setSummary] = useState<PodcastReportSummary>({
    totalCount: 0,
    openCount: 0,
    reviewingCount: 0,
    resolvedCount: 0,
    dismissedCount: 0,
  });
  const [categories, setCategories] = useState<{ id: string; name: string; parentId: string | null }[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [reasonFilter, setReasonFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [selectedReport, setSelectedReport] = useState<PodcastReportDto | null>(null);
  const [editStatus, setEditStatus] = useState<PodcastReportStatus>('reviewing');
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmDeleteReport, setConfirmDeleteReport] = useState<PodcastReportDto | null>(null);
  const [confirmDeleteEpisode, setConfirmDeleteEpisode] = useState<PodcastReportDto | null>(null);
  const [toast, setToast] = useState<AppToastMessage | null>(null);

  const onStatsChangeRef = React.useRef(onStatsChange);
  onStatsChangeRef.current = onStatsChange;
  const reqSeqRef = React.useRef(0);
  const prevIsActiveRef = React.useRef(isActive);

  const showToast = useCallback((type: AppToastMessage['type'], text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 3200);
  }, []);

  const loadReports = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPodcastReports({
        status: statusFilter,
        categoryId: categoryFilter,
        reason: reasonFilter,
        search,
      });
      if (seq !== reqSeqRef.current) return;
      setItems(res.items || []);
      setSummary(res.summary);
      setCategories(res.categories || []);
      setIsSuperAdmin(Boolean(res.isSuperAdmin));
      onStatsChangeRef.current?.(res.summary.openCount);
    } catch (err: any) {
      if (seq !== reqSeqRef.current) return;
      setError(err?.message || (isEn ? 'Failed to load podcast reports.' : 'خطا در دریافت لیست گزارش‌های پادکست‌ها'));
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
        setHasLoadedOnce(true);
      }
    }
  }, [statusFilter, categoryFilter, reasonFilter, search, isEn]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadReports();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadReports]);

  useEffect(() => {
    const wasActive = prevIsActiveRef.current;
    prevIsActiveRef.current = isActive;
    if (isActive && !wasActive) {
      void loadReports();
    }
  }, [isActive, loadReports]);

  useEffect(() => {
    const onChanged = () => {
      void loadReports();
    };
    window.addEventListener('vg-podcast-reports-changed', onChanged);
    return () => window.removeEventListener('vg-podcast-reports-changed', onChanged);
  }, [loadReports]);

  const handlePreviewEpisode = (rep: PodcastReportDto) => {
    const ep = rep.episodeDto;
    if (!ep) return;
    if (currentEpisode?.id === ep.id) {
      togglePlay();
      return;
    }
    playEpisode(ep, [ep], false, isEn ? 'Podcast Reports Preview' : 'پیش‌نمایش گزارش پادکست');
  };

  const openActionModal = (report: PodcastReportDto) => {
    setSelectedReport(report);
    setEditStatus(report.status === 'open' ? 'reviewing' : report.status);
    setEditNote(report.adminNote || '');
  };

  const handleSaveAction = async (action: 'none' | 'unpublish_episode') => {
    if (!selectedReport) return;
    setSaving(true);
    try {
      await updatePodcastReportApi(selectedReport.id, {
        status: action === 'unpublish_episode' ? 'resolved' : editStatus,
        adminNote: editNote.trim(),
        action,
      });
      try {
        window.dispatchEvent(new CustomEvent('vg-podcast-reports-changed'));
      } catch {}
      showToast(
        'success',
        action === 'unpublish_episode'
          ? isEn
            ? 'Episode moved to draft and report resolved.'
            : 'اپیزود از نمایش عمومی مخفی شد و گزارش رسیدگی‌شده ثبت شد.'
          : isEn
          ? 'Report updated successfully.'
          : 'وضعیت و یادداشت گزارش با موفقیت ذخیره شد.'
      );
      setSelectedReport(null);
      await loadReports();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Action failed.' : 'خطا در ثبت اقدام روی گزارش'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteEpisode = async () => {
    if (!confirmDeleteEpisode) return;
    setSaving(true);
    try {
      await updatePodcastReportApi(confirmDeleteEpisode.id, {
        status: 'resolved',
        adminNote: editNote.trim(),
        action: 'delete_episode',
      });
      try {
        window.dispatchEvent(new CustomEvent('vg-podcast-reports-changed'));
      } catch {}
      showToast('success', isEn ? 'Episode deleted successfully.' : 'اپیزود گزارش‌شده با موفقیت حذف شد.');
      setConfirmDeleteEpisode(null);
      setSelectedReport(null);
      await loadReports();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to delete episode.' : 'خطا در حذف اپیزود'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteReport = async () => {
    if (!confirmDeleteReport) return;
    setSaving(true);
    try {
      await deletePodcastReportApi(confirmDeleteReport.id);
      try {
        window.dispatchEvent(new CustomEvent('vg-podcast-reports-changed'));
      } catch {}
      showToast('success', isEn ? 'Report removed.' : 'گزارش با موفقیت حذف شد.');
      setConfirmDeleteReport(null);
      setSelectedReport(null);
      await loadReports();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to delete report.' : 'خطا در حذف گزارش'));
    } finally {
      setSaving(false);
    }
  };

  const cardSurface = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#0f1629]/80 border-white/10 text-slate-100';

  const inputSurface = isLightMode
    ? 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
    : 'bg-slate-950/60 border-white/10 text-slate-100 placeholder:text-slate-500';

  return (
    <div
      className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 pb-12 space-y-5"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <AppToast toast={toast} onDismiss={() => setToast(null)} isLightMode={isLightMode} isRtl={isRtl} />

      {/* Header */}
      <div className={`rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 ${cardSurface}`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-500/25 text-rose-500 flex items-center justify-center shrink-0">
            <Flag className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base sm:text-lg font-extrabold truncate">
                {isEn ? 'Podcast Reports' : 'گزارش‌های پادکست‌ها'}
              </h1>
              {isSuperAdmin && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    isLightMode
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      : 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30'
                  }`}
                >
                  <ShieldCheck className="w-3 h-3" />
                  {isEn ? 'All channels' : 'همه کانال‌ها (مدیرکل)'}
                </span>
              )}
            </div>
            <p className={`text-xs mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isSuperAdmin
                ? isEn
                  ? 'Review and act on listener-submitted reports across every podcast channel.'
                  : 'مشاهده، بررسی و اقدام روی گزارش‌های ثبت‌شده کاربران در تمامی کانال‌های پادکست.'
                : isEn
                ? 'Review listener-submitted reports for episodes in your accessible channels.'
                : 'مشاهده و بررسی گزارش‌های ثبت‌شده کاربران روی اپیزودهای کانال‌های تحت مدیریت شما.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadReports()}
          disabled={loading}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
            isLightMode
              ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
              : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
          }`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{isEn ? 'Refresh' : 'بروزرسانی'}</span>
        </button>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3">
        {[
          { key: 'all', fa: 'کل گزارش‌ها', en: 'Total', value: summary.totalCount, accent: 'text-sky-500' },
          { key: 'open', fa: 'باز', en: 'Open', value: summary.openCount, accent: 'text-rose-500' },
          { key: 'reviewing', fa: 'در حال بررسی', en: 'Reviewing', value: summary.reviewingCount, accent: 'text-amber-500' },
          { key: 'resolved', fa: 'رسیدگی شده', en: 'Resolved', value: summary.resolvedCount, accent: 'text-emerald-500' },
          { key: 'dismissed', fa: 'رد شده', en: 'Dismissed', value: summary.dismissedCount, accent: 'text-slate-400' },
        ].map((stat) => {
          const active = statusFilter === stat.key;
          return (
            <button
              key={stat.key}
              type="button"
              onClick={() => setStatusFilter(stat.key)}
              className={`rounded-xl border p-3 text-start transition cursor-pointer ${cardSurface} ${
                active
                  ? isLightMode
                    ? 'ring-2 ring-blue-500/40 border-blue-400'
                    : 'ring-2 ring-cyan-400/40 border-cyan-400/50'
                  : 'hover:border-blue-500/30'
              }`}
            >
              <div className={`text-[11px] font-medium ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn ? stat.en : stat.fa}
              </div>
              <div className={`text-xl font-extrabold tabular-nums mt-1 ${stat.accent}`}>
                {stat.value.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
              </div>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className={`rounded-2xl border p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 ${cardSurface}`}>
        <div className="relative">
          <Search
            className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 ${
              isRtl ? 'right-3' : 'left-3'
            } ${isLightMode ? 'text-slate-400' : 'text-slate-500'}`}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isEn
                ? 'Search episode, reporter, admin note...'
                : 'جستجو در عنوان اپیزود، گزارش‌دهنده، یادداشت مدیر...'
            }
            className={`w-full rounded-xl border py-2 ${isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'} text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${inputSurface}`}
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${inputSurface}`}
        >
          <option value="all">{isEn ? 'All channels' : 'همه کانال‌ها'}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={reasonFilter}
          onChange={(e) => setReasonFilter(e.target.value)}
          className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${inputSurface}`}
        >
          <option value="all">{isEn ? 'All reasons' : 'همه علت‌ها'}</option>
          {(Object.keys(PODCAST_REPORT_REASON_META) as PodcastReportReason[]).map((k) => (
            <option key={k} value={k}>
              {isEn ? PODCAST_REPORT_REASON_META[k].en : PODCAST_REPORT_REASON_META[k].fa}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${inputSurface}`}
        >
          <option value="all">{isEn ? 'All statuses' : 'همه وضعیت‌ها'}</option>
          <option value="open">{isEn ? 'Open' : 'باز'}</option>
          <option value="reviewing">{isEn ? 'Reviewing' : 'در حال بررسی'}</option>
          <option value="resolved">{isEn ? 'Resolved' : 'رسیدگی شده'}</option>
          <option value="dismissed">{isEn ? 'Dismissed' : 'رد شده'}</option>
        </select>
      </div>

      {/* Reports Table */}
      <div className={`relative rounded-2xl border overflow-hidden min-h-[260px] ${cardSurface}`}>
        {loading && hasLoadedOnce && (
          <div className="absolute top-0 inset-x-0 h-0.5 bg-blue-500/20 overflow-hidden z-10 pointer-events-none">
            <div className="h-full w-1/3 bg-blue-500 animate-pulse" />
          </div>
        )}
        {!hasLoadedOnce && loading ? (
          <div className="h-[260px] flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span>{isEn ? 'Loading reports...' : 'در حال بارگذاری گزارش‌ها...'}</span>
          </div>
        ) : error && items.length === 0 ? (
          <div className="h-[260px] px-4 flex flex-col items-center justify-center text-center gap-2">
            <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
            <p className="text-xs font-medium text-rose-500">{error}</p>
          </div>
        ) : items.length === 0 ? (
          <div className="h-[260px] px-4 flex flex-col items-center justify-center text-center gap-2">
            <Flag className={`w-9 h-9 mx-auto ${isLightMode ? 'text-slate-300' : 'text-slate-600'}`} />
            <p className={`text-sm font-semibold ${isLightMode ? 'text-slate-700' : 'text-slate-200'}`}>
              {isEn ? 'No podcast reports found' : 'هیچ گزارشی ثبت نشده است'}
            </p>
            <p className={`text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isEn
                ? 'When listeners report an issue on any podcast episode, it will appear here for review.'
                : 'هر زمان کاربران روی اپیزودی گزارشی ثبت کنند، در این قسمت برای بررسی و اقدام نمایش داده می‌شود.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] table-fixed text-xs">
              <colgroup>
                <col className="w-[24%]" />
                <col className="w-[13%]" />
                <col className="w-[15%]" />
                <col className="w-[13%]" />
                <col className="w-[11%]" />
                <col className="w-[10%]" />
                <col className="w-[14%]" />
              </colgroup>
              <thead
                className={`border-b text-[11px] font-semibold ${
                  isLightMode
                    ? 'bg-slate-50 border-slate-200 text-slate-600'
                    : 'bg-white/[0.03] border-white/10 text-slate-400'
                }`}
              >
                <tr>
                  <th className="py-3 px-4 text-start">{isEn ? 'Episode' : 'اپیزود پادکست'}</th>
                  <th className="py-3 px-3 text-start">{isEn ? 'Channel' : 'کانال'}</th>
                  <th className="py-3 px-3 text-start">{isEn ? 'Reason' : 'علت گزارش'}</th>
                  <th className="py-3 px-3 text-start">{isEn ? 'Reporter' : 'گزارش‌دهنده'}</th>
                  <th className="py-3 px-3 text-start">{isEn ? 'Status' : 'وضعیت'}</th>
                  <th className="py-3 px-3 text-start">{isEn ? 'Date' : 'تاریخ'}</th>
                  <th className="py-3 px-4 text-end">{isEn ? 'Action' : 'اقدام'}</th>
                </tr>
              </thead>
              <tbody
                className={`divide-y transition-opacity duration-150 ${
                  loading ? 'opacity-65' : 'opacity-100'
                } ${isLightMode ? 'divide-slate-100' : 'divide-white/5'}`}
              >
                {items.map((rep) => {
                  const meta = STATUS_META[rep.status] || STATUS_META.open;
                  const StatusIcon = meta.icon;
                  const reasonLabel = isEn
                    ? PODCAST_REPORT_REASON_META[rep.reason]?.en || rep.reason
                    : PODCAST_REPORT_REASON_META[rep.reason]?.fa || rep.reason;
                  const isThisPlaying = Boolean(rep.episodeDto && currentEpisode?.id === rep.episodeDto.id && isPlaying);

                  return (
                    <tr
                      key={rep.id}
                      className={`transition ${
                        isLightMode ? 'hover:bg-slate-50' : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="py-3 px-4 max-w-[260px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <PodcastCoverArt
                            src={rep.episodeDto?.coverUrl}
                            title={rep.episodeTitle}
                            categoryName={rep.categoryName}
                            className="w-10 h-10 shrink-0 border border-white/10"
                            roundedClass="rounded-lg"
                            iconClassName="w-4 h-4"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{rep.episodeTitle}</div>
                            {rep.description && (
                              <div className={`text-[11px] truncate ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                                {rep.description}
                              </div>
                            )}
                            {rep.episodeStatus === 'draft' && (
                              <span className="inline-block text-[10px] text-amber-500 font-medium">
                                {isEn ? 'Hidden (Draft)' : 'مخفی شده (پیش‌نویس)'}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 overflow-hidden">
                        <span className="flex items-center gap-1 text-[11px] min-w-0">
                          <Podcast className="w-3.5 h-3.5 opacity-60 shrink-0" />
                          <span className="truncate">{rep.categoryName || (isEn ? 'Uncategorized' : 'بدون کانال')}</span>
                        </span>
                      </td>

                      <td className="py-3 px-3 overflow-hidden">
                        <span className="block font-medium truncate" title={reasonLabel}>
                          {reasonLabel}
                        </span>
                      </td>

                      <td className="py-3 px-3 overflow-hidden">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <User className="w-3.5 h-3.5 opacity-60 shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium truncate">
                              {rep.reporterUsername || rep.reporterName || (isEn ? 'Guest' : 'مهمان')}
                            </div>
                            {!rep.reporterUsername && rep.reporterIp && (
                              <div className="text-[10px] font-mono opacity-60 truncate">{rep.reporterIp}</div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                            isLightMode ? meta.badgeLight : meta.badgeDark
                          }`}
                        >
                          <StatusIcon className="w-3 h-3" />
                          {isEn ? meta.en : meta.fa}
                        </span>
                      </td>

                      <td
                        className={`py-3 px-3 whitespace-nowrap tabular-nums text-[11px] ${
                          isLightMode ? 'text-slate-500' : 'text-slate-400'
                        }`}
                      >
                        {formatPersianDate(rep.createdAt, isEn)}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-end">
                        <div className="inline-flex items-center gap-1.5">
                          {rep.episodeDto && (
                            <button
                              type="button"
                              onClick={() => handlePreviewEpisode(rep)}
                              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                                isThisPlaying
                                  ? 'bg-rose-600 border-rose-500 text-white'
                                  : isLightMode
                                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
                              }`}
                              title={isThisPlaying ? (isEn ? 'Pause' : 'توقف') : isEn ? 'Preview episode' : 'پخش پیش‌نمایش اپیزود'}
                            >
                              {isThisPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openActionModal(rep)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold transition cursor-pointer"
                          >
                            <MessageSquareText className="w-3.5 h-3.5" />
                            <span>{isEn ? 'Review' : 'بررسی و اقدام'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Review / Action Modal */}
      {selectedReport &&
        createPortal(
          <div
            className="fixed inset-0 z-[1200] flex items-center justify-center p-4 pb-16 bg-black/70 backdrop-blur-sm"
            dir={isRtl ? 'rtl' : 'ltr'}
            onClick={() => !saving && setSelectedReport(null)}
          >
            <div
              className={`w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden ${
                isLightMode
                  ? 'bg-white border-slate-200 text-slate-900'
                  : 'bg-[#101522] border-white/10 text-slate-100'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className={`flex items-center justify-between gap-3 px-5 py-4 border-b ${
                  isLightMode ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.03]'
                }`}
              >
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">
                    {isEn ? 'Review Podcast Report' : 'بررسی و اقدام روی گزارش پادکست'}
                  </h3>
                  <p className={`text-[11px] truncate ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    {selectedReport.episodeTitle}
                  </p>
                </div>
                <ModalHeaderControls
                  onClose={() => setSelectedReport(null)}
                  isLightMode={isLightMode}
                  isEn={isEn}
                />
              </div>

              <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
                <div
                  className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                    isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-black/25 border-white/10'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-rose-500">
                      {isEn
                        ? PODCAST_REPORT_REASON_META[selectedReport.reason]?.en
                        : PODCAST_REPORT_REASON_META[selectedReport.reason]?.fa}
                    </span>
                    <span className={`text-[11px] tabular-nums ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                      {formatPersianDate(selectedReport.createdAt, isEn)}
                    </span>
                  </div>
                  <div
                    className={`text-[11px] flex flex-wrap items-center gap-3 ${
                      isLightMode ? 'text-slate-600' : 'text-slate-300'
                    }`}
                  >
                    <span>
                      {isEn ? 'Channel:' : 'کانال:'} <strong>{selectedReport.categoryName || '—'}</strong>
                    </span>
                    <span>
                      {isEn ? 'Reporter:' : 'گزارش‌دهنده:'}{' '}
                      <strong>
                        {selectedReport.reporterUsername || selectedReport.reporterName || (isEn ? 'Guest' : 'مهمان')}
                      </strong>
                      {selectedReport.reporterIp ? ` (${selectedReport.reporterIp})` : ''}
                    </span>
                  </div>
                  {selectedReport.description && (
                    <p className="text-xs leading-relaxed pt-1 whitespace-pre-wrap">{selectedReport.description}</p>
                  )}
                </div>

                {selectedReport.reviewedBy && (
                  <div className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    {isEn ? 'Last reviewed by:' : 'آخرین بررسی توسط:'} <strong>{selectedReport.reviewedBy}</strong>
                    {selectedReport.reviewedAt ? ` · ${formatPersianDate(selectedReport.reviewedAt, isEn)}` : ''}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">{isEn ? 'Status' : 'وضعیت گزارش'}</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(['open', 'reviewing', 'resolved', 'dismissed'] as PodcastReportStatus[]).map((st) => {
                      const active = editStatus === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setEditStatus(st)}
                          className={`px-2.5 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                            active
                              ? 'bg-blue-600 border-blue-500 text-white'
                              : isLightMode
                              ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                              : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.08]'
                          }`}
                        >
                          {isEn ? STATUS_META[st].en : STATUS_META[st].fa}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">{isEn ? 'Admin note' : 'یادداشت مدیر'}</label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Write review notes or action taken...'
                        : 'توضیحات بررسی یا اقدام انجام‌شده را یادداشت کنید...'
                    }
                    className={`w-full rounded-xl border px-3 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 resize-none ${inputSurface}`}
                  />
                </div>

                {/* Quick Moderation Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-inherit">
                  {selectedReport.episodeDto && (
                    <button
                      type="button"
                      onClick={() => handlePreviewEpisode(selectedReport)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition cursor-pointer ${
                        isLightMode
                          ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-800'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
                      }`}
                    >
                      {currentEpisode?.id === selectedReport.episodeDto.id && isPlaying ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {currentEpisode?.id === selectedReport.episodeDto.id && isPlaying
                          ? isEn
                            ? 'Pause episode'
                            : 'توقف پخش'
                          : isEn
                          ? 'Play episode'
                          : 'پخش اپیزود'}
                      </span>
                    </button>
                  )}

                  {selectedReport.canUnpublish &&
                    selectedReport.episodeExists &&
                    selectedReport.episodeStatus !== 'draft' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveAction('unpublish_episode')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Hide episode (draft)' : 'مخفی کردن اپیزود'}</span>
                      </button>
                    )}

                  {selectedReport.canDeleteEpisode && selectedReport.episodeExists && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmDeleteEpisode(selectedReport)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-500/30 bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Delete episode' : 'حذف اپیزود'}</span>
                    </button>
                  )}

                  {isSuperAdmin && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmDeleteReport(selectedReport)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition cursor-pointer ${
                        isLightMode
                          ? 'bg-slate-100 hover:bg-rose-50 border-slate-200 text-slate-600 hover:text-rose-600'
                          : 'bg-white/5 hover:bg-rose-500/15 border-white/10 text-slate-400 hover:text-rose-300'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Delete report' : 'حذف گزارش'}</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedReport(null)}
                    disabled={saving}
                    className={`px-4 py-2 rounded-xl border text-xs font-medium transition cursor-pointer ${
                      isLightMode
                        ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                    }`}
                  >
                    {isEn ? 'Cancel' : 'انصراف'}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveAction('none')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                  >
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{isEn ? 'Save Review' : 'ذخیره بررسی'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Confirm Delete Episode */}
      <DeleteConfirmModal
        isOpen={Boolean(confirmDeleteEpisode)}
        onCancel={() => setConfirmDeleteEpisode(null)}
        onConfirm={() => void handleConfirmDeleteEpisode()}
        title={isEn ? 'Delete reported episode?' : 'حذف اپیزود گزارش‌شده'}
        itemName={confirmDeleteEpisode?.episodeTitle || ''}
        message={
          isEn
            ? `This will permanently delete "${confirmDeleteEpisode?.episodeTitle || ''}" and its audio file from disk.`
            : `آیا از حذف کامل اپیزود «${confirmDeleteEpisode?.episodeTitle || ''}» از سرور و دیتابیس مطمئن هستید؟`
        }
        isEn={isEn}
        isRtl={isRtl}
        isLightMode={isLightMode}
        isDeleting={saving}
      />

      {/* Confirm Delete Report */}
      <DeleteConfirmModal
        isOpen={Boolean(confirmDeleteReport)}
        onCancel={() => setConfirmDeleteReport(null)}
        onConfirm={() => void handleConfirmDeleteReport()}
        title={isEn ? 'Delete report?' : 'حذف گزارش'}
        itemName={confirmDeleteReport?.episodeTitle || confirmDeleteReport?.id || ''}
        message={
          isEn
            ? 'This report record will be permanently removed.'
            : 'آیا از حذف این گزارش از سیستم مطمئن هستید؟'
        }
        isEn={isEn}
        isRtl={isRtl}
        isLightMode={isLightMode}
        isDeleting={saving}
      />
    </div>
  );
};
