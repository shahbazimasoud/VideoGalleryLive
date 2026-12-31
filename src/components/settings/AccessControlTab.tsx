import React, { useState, useMemo, useEffect } from 'react';
import {
  ShieldCheck,
  Plus,
  Search,
  Edit2,
  Trash2,
  Copy,
  Users,
  User,
  Server,
  Globe,
  Film,
  Settings,
  LayoutGrid,
  List,
  Table2,
  Eye,
  Check,
  FolderOpen,
  Sparkles,
} from 'lucide-react';
import {
  AccessPolicy,
  ActiveDirectoryConfig,
  DeviceGroup,
  LocalUser,
  LocalGroup,
  VideoCategoryItem,
} from '../../types';
import { AccessPolicyModal, PolicyModalTab } from './AccessPolicyModal';
import { fetchAdminCategories } from '../../services/galleryApi';
import { useLanguage } from '../../i18n';

export type PolicyViewMode = 'list' | 'table' | 'grid';

export interface PolicyVisibleColumns {
  subject: boolean;
  priority: boolean;
  galleryScope: boolean;
  galleryPerms: boolean;
  panelModules: boolean;
}

export const DEFAULT_POLICY_COLUMNS: PolicyVisibleColumns = {
  subject: true,
  priority: true,
  galleryScope: true,
  galleryPerms: true,
  panelModules: true,
};

export const POLICY_COLUMN_ITEMS: {
  key: keyof PolicyVisibleColumns;
  labelFa: string;
  labelEn: string;
}[] = [
  { key: 'subject', labelFa: 'کاربر / گروه هدف', labelEn: 'Target Subject' },
  { key: 'priority', labelFa: 'اولویت', labelEn: 'Priority' },
  { key: 'galleryScope', labelFa: 'محدوده دسته‌های ویدیو', labelEn: 'Category Scope' },
  { key: 'galleryPerms', labelFa: 'مجوزهای گالری', labelEn: 'Gallery Permissions' },
  { key: 'panelModules', labelFa: 'بخش‌های پنل', labelEn: 'Panel Modules' },
];

interface AccessControlTabProps {
  policies: AccessPolicy[];
  groups?: DeviceGroup[];
  devices?: any[];
  adConfig?: ActiveDirectoryConfig;
  onSavePolicies: (policies: AccessPolicy[]) => void;
  activeSimulatedPolicyId?: string;
  onSelectSimulatedPolicy?: (policyId: string) => void;
  localUsers?: LocalUser[];
  localGroups?: LocalGroup[];
  isLightMode?: boolean;
}

const SUBJECT_META: Record<
  string,
  { labelFa: string; labelEn: string; icon: React.ComponentType<{ className?: string }>; cls: string }
> = {
  local_group: {
    labelFa: 'گروه محلی',
    labelEn: 'Local Group',
    icon: Users,
    cls: 'text-indigo-400',
  },
  local_user: {
    labelFa: 'کاربر محلی',
    labelEn: 'Local User',
    icon: User,
    cls: 'text-cyan-400',
  },
  ad_group: {
    labelFa: 'گروه AD',
    labelEn: 'AD Group',
    icon: Server,
    cls: 'text-amber-400',
  },
  ad_user: {
    labelFa: 'کاربر AD',
    labelEn: 'AD User',
    icon: Globe,
    cls: 'text-emerald-400',
  },
};

export const AccessControlTab: React.FC<AccessControlTabProps> = ({
  policies,
  adConfig,
  onSavePolicies,
  activeSimulatedPolicyId,
  onSelectSimulatedPolicy,
  localUsers = [],
  localGroups = [],
  isLightMode = false,
}) => {
  const { isEn } = useLanguage();

  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<PolicyViewMode>('list');
  const [visibleColumns] = useState<PolicyVisibleColumns>(DEFAULT_POLICY_COLUMNS);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<AccessPolicy | null>(null);
  const [editingInitialTab, setEditingInitialTab] = useState<PolicyModalTab>('identity');

  const [categories, setCategories] = useState<VideoCategoryItem[]>([]);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  useEffect(() => {
    fetchAdminCategories()
      .then((res) => setCategories(res.categories || []))
      .catch(() => setCategories([]));
  }, []);

  const categoryNameMap = useMemo(() => {
    const m = new Map<string, string>();
    categories.forEach((c) => m.set(c.id, c.name));
    return m;
  }, [categories]);

  const filteredPolicies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...policies]
      .sort((a, b) => (b.priority || 0) - (a.priority || 0))
      .filter((p) => {
        if (subjectFilter !== 'all' && p.subjectType !== subjectFilter) return false;
        if (!q) return true;
        return (
          (p.name || '').toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q) ||
          (p.subjectName || '').toLowerCase().includes(q) ||
          (p.subjectId || '').toLowerCase().includes(q)
        );
      });
  }, [policies, searchQuery, subjectFilter]);

  const openCreateModal = () => {
    setEditingPolicy(null);
    setEditingInitialTab('identity');
    setIsModalOpen(true);
  };

  const openEditModal = (policy: AccessPolicy, tab: PolicyModalTab = 'identity') => {
    setEditingPolicy(policy);
    setEditingInitialTab(tab);
    setIsModalOpen(true);
  };

  const handleSavePolicy = (saved: AccessPolicy) => {
    const exists = policies.some((p) => p.id === saved.id);
    const next = exists ? policies.map((p) => (p.id === saved.id ? saved : p)) : [...policies, saved];
    onSavePolicies(next);
  };

  const handleDuplicate = (policy: AccessPolicy) => {
    const copy: AccessPolicy = {
      ...policy,
      id: `policy-${Date.now()}`,
      name: `${policy.name} (${isEn ? 'Copy' : 'کپی'})`,
      isBuiltin: false,
      priority: Math.max(1, (policy.priority || 10) - 1),
    };
    onSavePolicies([...policies, copy]);
  };

  const handleDelete = (id: string) => {
    const next = policies.filter((p) => p.id !== id);
    onSavePolicies(next);
    setDeleteConfirmId(null);
  };

  const getGalleryPermSummary = (p: AccessPolicy): string[] => {
    const items: string[] = [];
    if (p.canViewVideoGallery !== false) items.push(isEn ? 'View' : 'مشاهده');
    if (p.canUploadVideos) items.push(isEn ? 'Upload' : 'آپلود');
    if (p.canEditVideos) items.push(isEn ? 'Edit' : 'ویرایش');
    if (p.canDeleteVideos) items.push(isEn ? 'Delete' : 'حذف');
    if (p.canCreateGalleryCategories) items.push(isEn ? 'Create Categories' : 'ایجاد دسته');
    if (p.canManageGalleryCategories) items.push(isEn ? 'All Categories' : 'همه دسته‌ها');
    if (p.canManageGallerySettings) items.push(isEn ? 'Storage' : 'تنظیمات مسیر');
    if (p.canFeatureGalleryHome) items.push(isEn ? 'Home Featured' : 'ویژه صفحه اصلی');
    if (p.canViewVideoReports) items.push(isEn ? 'Video Reports' : 'گزارش ویدیو');
    if (p.canViewPodcasts) items.push(isEn ? 'Podcast View' : 'مشاهده پادکست');
    if (p.canUploadPodcasts) items.push(isEn ? 'Podcast Upload' : 'آپلود پادکست');
    if (p.canEditPodcasts) items.push(isEn ? 'Podcast Edit' : 'ویرایش پادکست');
    if (p.canDeletePodcasts) items.push(isEn ? 'Podcast Delete' : 'حذف پادکست');
    if (p.canCreatePodcastCategories) items.push(isEn ? 'Create Channels' : 'ایجاد کانال');
    if (p.canManagePodcastCategories) items.push(isEn ? 'All Channels' : 'همه کانال‌ها');
    if (p.canManagePodcastSettings) items.push(isEn ? 'Podcast Settings' : 'تنظیمات پادکست');
    if (p.canFeaturePodcastHome) items.push(isEn ? 'Podcast Featured' : 'ویژه پادکست');
    if (p.canViewPodcastReports) items.push(isEn ? 'Podcast Reports' : 'گزارش پادکست');
    if (p.canViewPodcastAnalytics) items.push(isEn ? 'Podcast Analytics' : 'آمار پادکست');
    if (p.canGoLivePodcasts) items.push(isEn ? 'Podcast Live' : 'پخش زنده پادکست');
    if (p.canManageLivePodcasts) items.push(isEn ? 'Manage Podcast Live' : 'مدیریت پخش زنده پادکست');
    return items;
  };

  const getPanelModuleSummary = (p: AccessPolicy): string[] => {
    const items: string[] = [];
    if (p.canViewLogs) items.push(isEn ? 'Logs' : 'لاگ‌ها');
    if (p.canViewSettings) items.push(isEn ? 'Settings' : 'تنظیمات');
    if (p.canCheckUpdate || p.canPerformUpdate) items.push(isEn ? 'Updates' : 'آپدیت');
    return items;
  };

  const getCategoryScopeLabel = (p: AccessPolicy): string => {
    const parts: string[] = [];
    if (p.videoCategoryScope === 'specific' && Array.isArray(p.allowedVideoCategoryIds) && p.allowedVideoCategoryIds.length > 0) {
      const names = p.allowedVideoCategoryIds.map((id) => categoryNameMap.get(id) || id);
      parts.push(`${isEn ? 'Video' : 'ویدیو'}: ${names.join('، ')}`);
    } else if (p.videoCategoryScope === 'specific') {
      parts.push(isEn ? 'Video: None' : 'ویدیو: بدون دسته');
    }
    if (p.podcastCategoryScope === 'specific') {
      const pCount = Array.isArray(p.allowedPodcastCategoryIds) ? p.allowedPodcastCategoryIds.length : 0;
      parts.push(
        isEn
          ? `Podcast: ${pCount} selected`
          : `پادکست: ${pCount.toLocaleString('fa-IR')} کانال انتخابی`
      );
    }
    return parts.length > 0 ? parts.join(' | ') : isEn ? 'All categories' : 'همه دسته‌بندی‌ها';
  };

  const cardBg = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-slate-900/55 border-white/10 text-slate-100';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-slate-400';
  const borderHair = isLightMode ? 'border-slate-200' : 'border-white/10';

  const stats = useMemo(
    () => ({
      total: policies.length,
      uploaders: policies.filter((p) => p.canUploadVideos).length,
      scoped: policies.filter((p) => p.videoCategoryScope === 'specific').length,
      admins: policies.filter((p) => p.canViewSettings).length,
    }),
    [policies]
  );

  return (
    <div className="space-y-5">
      {/* Compact Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: isEn ? 'Total Policies' : 'کل پالیسی‌ها', value: stats.total },
          { label: isEn ? 'Upload Allowed' : 'دارای مجوز آپلود', value: stats.uploaders },
          { label: isEn ? 'Category-Scoped' : 'محدود به دسته خاص', value: stats.scoped },
          { label: isEn ? 'Settings Admins' : 'دسترسی تنظیمات', value: stats.admins },
        ].map((s) => (
          <div key={s.label} className={`p-4 rounded-xl border ${cardBg}`}>
            <div className={`text-xs ${mutedText}`}>{s.label}</div>
            <div className="text-2xl font-bold tabular-nums mt-1">{s.value}</div>
          </div>
        ))}
      </div>

      {/* Toolbar */}
      <div className={`p-3.5 rounded-2xl border flex flex-col md:flex-row md:items-center justify-between gap-3 ${cardBg}`}>
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 ${mutedText}`} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isEn ? 'Search policies or groups...' : 'جستجو در پالیسی‌ها، کاربران یا گروه‌ها...'}
              className={`w-full h-9 ps-9 pe-3 rounded-xl border text-xs sm:text-sm focus:outline-none ${
                isLightMode
                  ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                  : 'bg-slate-950/60 border-white/15 text-slate-100 focus:border-rose-500'
              }`}
            />
          </div>

          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className={`h-9 px-3 rounded-xl border text-xs focus:outline-none cursor-pointer ${
              isLightMode
                ? 'bg-slate-50 border-slate-300 text-slate-800'
                : 'bg-slate-950/60 border-white/15 text-slate-200'
            }`}
          >
            <option value="all">{isEn ? 'All targets' : 'همه اهداف'}</option>
            <option value="local_group">{isEn ? 'Local Groups' : 'گروه‌های محلی'}</option>
            <option value="local_user">{isEn ? 'Local Users' : 'کاربران محلی'}</option>
            <option value="ad_group">{isEn ? 'AD Groups' : 'گروه‌های AD'}</option>
            <option value="ad_user">{isEn ? 'AD Users' : 'کاربران AD'}</option>
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className={`flex items-center p-0.5 rounded-xl border ${borderHair}`}>
            {(
              [
                { id: 'list', icon: List, title: isEn ? 'List' : 'لیست' },
                { id: 'table', icon: Table2, title: isEn ? 'Table' : 'جدول' },
                { id: 'grid', icon: LayoutGrid, title: isEn ? 'Grid' : 'کارت' },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const active = viewMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  title={m.title}
                  className={`p-1.5 rounded-lg transition cursor-pointer ${
                    active
                      ? isLightMode
                        ? 'bg-slate-200 text-slate-900'
                        : 'bg-white/15 text-white'
                      : mutedText
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{isEn ? 'New Policy' : 'پالیسی جدید'}</span>
          </button>
        </div>
      </div>

      {/* Policies List */}
      {filteredPolicies.length === 0 ? (
        <div className={`p-10 rounded-2xl border text-center space-y-3 ${cardBg}`}>
          <ShieldCheck className={`w-10 h-10 mx-auto ${mutedText}`} />
          <div className="text-sm font-semibold">
            {isEn ? 'No access policies match your filter' : 'پالیسی دسترسی مطابق فیلتر یافت نشد'}
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
          >
            {isEn ? 'Create policy' : 'ایجاد پالیسی'}
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-start">
              <thead
                className={`border-b text-xs ${borderHair} ${
                  isLightMode ? 'bg-slate-50 text-slate-600' : 'bg-slate-950/60 text-slate-400'
                }`}
              >
                <tr>
                  <th className="py-3 px-4 text-start font-semibold">{isEn ? 'Policy' : 'پالیسی'}</th>
                  {visibleColumns.subject && (
                    <th className="py-3 px-4 text-start font-semibold">{isEn ? 'Target' : 'هدف'}</th>
                  )}
                  {visibleColumns.priority && (
                    <th className="py-3 px-4 text-start font-semibold">{isEn ? 'Priority' : 'اولویت'}</th>
                  )}
                  {visibleColumns.galleryScope && (
                    <th className="py-3 px-4 text-start font-semibold">{isEn ? 'Category Scope' : 'محدوده دسته'}</th>
                  )}
                  {visibleColumns.galleryPerms && (
                    <th className="py-3 px-4 text-start font-semibold">{isEn ? 'Video Gallery' : 'گالری ویدیو'}</th>
                  )}
                  {visibleColumns.panelModules && (
                    <th className="py-3 px-4 text-start font-semibold">{isEn ? 'Panel' : 'بخش‌های پنل'}</th>
                  )}
                  <th className="py-3 px-4 text-end font-semibold">{isEn ? 'Actions' : 'عملیات'}</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isLightMode ? 'divide-slate-100' : 'divide-white/5'}`}>
                {filteredPolicies.map((p) => {
                  const sMeta = SUBJECT_META[p.subjectType] || SUBJECT_META.local_group;
                  const gPerms = getGalleryPermSummary(p);
                  const pMods = getPanelModuleSummary(p);
                  const isSim = activeSimulatedPolicyId === p.id;
                  return (
                    <tr
                      key={p.id}
                      className={isLightMode ? 'hover:bg-slate-50/80' : 'hover:bg-white/[0.03]'}
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold flex items-center gap-2">
                          <span>{p.name}</span>
                          {p.isBuiltin && (
                            <span className={`text-[11px] font-normal ${mutedText}`}>
                              · {isEn ? 'Built-in' : 'پیش‌فرض'}
                            </span>
                          )}
                        </div>
                        {p.description && (
                          <div className={`text-xs line-clamp-1 mt-0.5 ${mutedText}`}>{p.description}</div>
                        )}
                      </td>
                      {visibleColumns.subject && (
                        <td className="py-3 px-4">
                          <div className="text-xs font-medium">{p.subjectName || p.subjectId}</div>
                          <div className={`text-[11px] ${sMeta.cls}`}>
                            {isEn ? sMeta.labelEn : sMeta.labelFa}
                          </div>
                        </td>
                      )}
                      {visibleColumns.priority && (
                        <td className="py-3 px-4 tabular-nums font-semibold">{p.priority}</td>
                      )}
                      {visibleColumns.galleryScope && (
                        <td className="py-3 px-4 text-xs max-w-[180px] truncate">
                          {getCategoryScopeLabel(p)}
                        </td>
                      )}
                      {visibleColumns.galleryPerms && (
                        <td className="py-3 px-4 text-xs">
                          {gPerms.length > 0 ? gPerms.join(' · ') : '—'}
                        </td>
                      )}
                      {visibleColumns.panelModules && (
                        <td className="py-3 px-4 text-xs">
                          {pMods.length > 0 ? pMods.join(' · ') : '—'}
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          {onSelectSimulatedPolicy && (
                            <button
                              type="button"
                              onClick={() => onSelectSimulatedPolicy(p.id)}
                              title={isEn ? 'Preview role' : 'شبیه‌سازی نقش'}
                              className={`p-1.5 rounded-lg transition cursor-pointer ${
                                isSim
                                  ? 'text-emerald-500 bg-emerald-500/10'
                                  : `${mutedText} hover:text-emerald-400`
                              }`}
                            >
                              {isSim ? <Check className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(p, 'identity')}
                            title={isEn ? 'Edit' : 'ویرایش'}
                            className={`p-1.5 rounded-lg transition cursor-pointer ${mutedText} hover:text-indigo-400`}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicate(p)}
                            title={isEn ? 'Duplicate' : 'کپی'}
                            className={`p-1.5 rounded-lg transition cursor-pointer ${mutedText} hover:text-cyan-400`}
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          {!p.isBuiltin && (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(p.id)}
                              title={isEn ? 'Delete' : 'حذف'}
                              className={`p-1.5 rounded-lg transition cursor-pointer ${mutedText} hover:text-rose-500`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div
          className={
            viewMode === 'grid'
              ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
              : 'space-y-3'
          }
        >
          {filteredPolicies.map((p) => {
            const sMeta = SUBJECT_META[p.subjectType] || SUBJECT_META.local_group;
            const SIcon = sMeta.icon;
            const gPerms = getGalleryPermSummary(p);
            const pMods = getPanelModuleSummary(p);
            const isSim = activeSimulatedPolicyId === p.id;
            const isScoped = p.videoCategoryScope === 'specific' || p.podcastCategoryScope === 'specific';

            return (
              <div
                key={p.id}
                className={`p-4 sm:p-5 rounded-2xl border transition flex flex-col gap-4 ${cardBg} ${
                  isSim ? 'ring-1 ring-emerald-500/50' : ''
                }`}
              >
                {/* Top row */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold truncate">{p.name}</h3>
                      {p.isBuiltin && (
                        <span className={`text-xs ${mutedText}`}>
                          · {isEn ? 'Built-in' : 'پیش‌فرض'}
                        </span>
                      )}
                      <span className={`text-xs tabular-nums ${mutedText}`}>
                        · {isEn ? `Priority ${p.priority}` : `اولویت ${p.priority}`}
                      </span>
                    </div>
                    {p.description && (
                      <p className={`text-xs sm:text-sm leading-relaxed ${mutedText}`}>{p.description}</p>
                    )}
                    <div className={`text-xs flex items-center gap-1.5 pt-0.5 ${mutedText}`}>
                      <SIcon className={`w-3.5 h-3.5 shrink-0 ${sMeta.cls}`} />
                      <span>{isEn ? sMeta.labelEn : sMeta.labelFa}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate font-medium text-current">
                        {p.subjectName || p.subjectId}
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onSelectSimulatedPolicy && (
                      <button
                        type="button"
                        onClick={() => onSelectSimulatedPolicy(p.id)}
                        className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1 transition cursor-pointer ${
                          isSim
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
                            : isLightMode
                            ? 'border-slate-200 text-slate-600 hover:bg-slate-100'
                            : 'border-white/10 text-slate-300 hover:bg-white/5'
                        }`}
                      >
                        {isSim ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                        <span className="hidden sm:inline">
                          {isSim ? (isEn ? 'Active' : 'فعال') : isEn ? 'Simulate' : 'شبیه‌سازی'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(p, 'identity')}
                      className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                        isLightMode
                          ? 'border-slate-200 text-slate-700 hover:bg-slate-100'
                          : 'border-white/10 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Edit' : 'ویرایش'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(p)}
                      title={isEn ? 'Duplicate' : 'کپی پالیسی'}
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center transition cursor-pointer ${
                        isLightMode
                          ? 'border-slate-200 text-slate-600 hover:bg-slate-100'
                          : 'border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {!p.isBuiltin && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(p.id)}
                        title={isEn ? 'Delete' : 'حذف پالیسی'}
                        className="w-8 h-8 rounded-lg border border-rose-500/25 text-rose-500 hover:bg-rose-500/10 flex items-center justify-center transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Clean Unboxed Summary Row */}
                <div
                  className={`pt-3 border-t grid grid-cols-1 ${
                    viewMode === 'grid' ? 'sm:grid-cols-1' : 'sm:grid-cols-3'
                  } gap-3 text-xs ${borderHair}`}
                >
                  <button
                    type="button"
                    onClick={() => openEditModal(p, 'gallery')}
                    className="text-start space-y-1 hover:opacity-85 transition cursor-pointer"
                  >
                    <div className={`flex items-center gap-1.5 font-semibold ${isScoped ? 'text-amber-500' : mutedText}`}>
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Category scope' : 'محدوده دسته‌بندی'}</span>
                    </div>
                    <div className="truncate font-medium">{getCategoryScopeLabel(p)}</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(p, 'gallery')}
                    className="text-start space-y-1 hover:opacity-85 transition cursor-pointer"
                  >
                    <div className={`flex items-center gap-1.5 font-semibold ${mutedText}`}>
                      <Film className="w-3.5 h-3.5 text-rose-500" />
                      <span>{isEn ? 'Video Gallery' : 'دسترسی‌های گالری'}</span>
                    </div>
                    <div className="font-medium">
                      {gPerms.length > 0 ? gPerms.join(' · ') : isEn ? 'None' : 'بدون دسترسی'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(p, 'panel')}
                    className="text-start space-y-1 hover:opacity-85 transition cursor-pointer"
                  >
                    <div className={`flex items-center gap-1.5 font-semibold ${mutedText}`}>
                      <Settings className="w-3.5 h-3.5 text-indigo-400" />
                      <span>{isEn ? 'Panel modules' : 'بخش‌های پنل'}</span>
                    </div>
                    <div className="font-medium">
                      {pMods.length > 0 ? pMods.join(' · ') : isEn ? 'None' : 'بدون دسترسی'}
                    </div>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div
          className="fixed inset-0 z-[99995] flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          onClick={() => setDeleteConfirmId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <h3 className="text-base font-bold">
              {isEn ? 'Delete access policy?' : 'پالیسی دسترسی حذف شود؟'}
            </h3>
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              {isEn
                ? 'This action cannot be undone. Users depending solely on this policy will lose the granted permissions.'
                : 'این عملیات غیرقابل بازگشت است و دسترسی‌هایی که از طریق این پالیسی اعطا شده بود برداشته می‌شوند.'}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className={`h-9 px-4 rounded-xl border text-xs font-medium cursor-pointer ${borderHair}`}
              >
                {isEn ? 'Cancel' : 'انصراف'}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(deleteConfirmId)}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
              >
                {isEn ? 'Delete' : 'حذف'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Policy Editor Modal */}
      <AccessPolicyModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSavePolicy}
        initialPolicy={editingPolicy}
        initialTab={editingInitialTab}
        adConfig={adConfig}
        localUsers={localUsers}
        localGroups={localGroups}
        isLightMode={isLightMode}
      />
    </div>
  );
};
