import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  ShieldCheck,
  Film,
  Settings,
  Users,
  User,
  Server,
  FolderOpen,
  FolderPlus,
  Flag,
  Check,
  AlertTriangle,
  Search,
  Save,
  Upload,
  Pencil,
  Trash2,
  Eye,
  HardDrive,
  ScrollText,
  ArrowUpCircle,
  Globe,
  RefreshCw,
  Sparkles,
  Headphones,
  BarChart3,
  Radio,
  Mic,
} from 'lucide-react';
import {
  AccessPolicy,
  ActiveDirectoryConfig,
  DeviceGroup,
  LocalUser,
  LocalGroup,
  ADSecurityGroup,
  ADUser,
  VideoCategoryItem,
} from '../../types';
import { fetchAdminCategories, fetchGalleryRbacSubjects } from '../../services/galleryApi';
import { fetchAdminPodcastCategories, PodcastCategoryDto } from '../../services/podcastApi';
import { buildOrderedCategoryList } from '../gallery/categoryTree';
import { buildOrderedPodcastCategoryList } from '../podcasts/podcastCategoryTree';
import { useLanguage } from '../../i18n';

export type PolicyModalTab = 'identity' | 'gallery' | 'podcasts' | 'panel';

export interface AccessPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (policy: AccessPolicy) => void;
  initialPolicy?: AccessPolicy | null;
  adConfig?: ActiveDirectoryConfig;
  groups?: DeviceGroup[];
  devices?: any[];
  localUsers?: LocalUser[];
  localGroups?: LocalGroup[];
  isLightMode?: boolean;
  initialTab?: PolicyModalTab;
}

const DEFAULT_NEW_POLICY: AccessPolicy = {
  id: '',
  name: '',
  description: '',
  priority: 50,
  isBuiltin: false,
  subjectType: 'local_group',
  subjectId: '',
  subjectName: '',
  targetScope: 'all',
  targetGroupIds: [],
  targetDeviceIds: [],
  // Panel pages (only real mounted pages in VideoGallery)
  canViewVideoGallery: true,
  canUploadVideos: false,
  canEditVideos: false,
  canDeleteVideos: false,
  canCreateGalleryCategories: false,
  canManageGalleryCategories: false,
  canManageGallerySettings: false,
  canFeatureGalleryHome: false,
  canViewVideoReports: false,
  videoCategoryScope: 'all',
  allowedVideoCategoryIds: [],
  canViewPodcasts: true,
  canUploadPodcasts: false,
  canEditPodcasts: false,
  canDeletePodcasts: false,
  canCreatePodcastCategories: false,
  canManagePodcastCategories: false,
  canManagePodcastSettings: false,
  canFeaturePodcastHome: false,
  canViewPodcastReports: false,
  canViewPodcastAnalytics: false,
  canGoLivePodcasts: false,
  canManageLivePodcasts: false,
  podcastCategoryScope: 'all',
  allowedPodcastCategoryIds: [],
  canViewCommunications: false,
  canSendCommunications: false,
  canSendAnnouncements: false,
  canApproveActions: false,
  canViewLogs: false,
  canViewSettings: false,
  canCheckUpdate: false,
  canPerformUpdate: false,
  canManageNavigationGovernance: false,
  // Legacy required flags safely defaulted off
  canViewHomeDashboard: false,
  canViewDashboard: false,
  canViewTopology: false,
  canViewDevices: false,
  canViewPorts: false,
  canViewScanner: false,
  canViewTemplates: false,
  canViewServers: false,
  terminalAccess: 'none',
  canToggleAdminStatus: false,
  canChangeVlan: false,
  canEditDescription: false,
  canTogglePortSecurity: false,
  canWriteMemory: false,
  canManageDevices: false,
  canApplyTemplates: false,
  canBatchOperate: false,
  canExportBackup: false,
  canImportBackup: false,
  canExportSchematic: false,
};

const ToggleRow: React.FC<{
  title: string;
  description: string;
  checked: boolean;
  onChange: (val: boolean) => void;
  icon: React.ComponentType<{ className?: string }>;
  isLightMode: boolean;
  accent?: 'rose' | 'indigo' | 'emerald' | 'amber' | 'sky';
}> = ({ title, description, checked, onChange, icon: Icon, isLightMode, accent = 'indigo' }) => {
  const accentMap: Record<string, string> = {
    rose: 'bg-rose-600',
    indigo: 'bg-indigo-600',
    emerald: 'bg-emerald-600',
    amber: 'bg-amber-600',
    sky: 'bg-sky-600',
  };

  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`w-full text-start flex items-center justify-between gap-4 p-3.5 rounded-xl border transition cursor-pointer ${
        checked
          ? isLightMode
            ? 'bg-slate-50 border-indigo-300'
            : 'bg-white/[0.06] border-indigo-500/40'
          : isLightMode
          ? 'bg-white border-slate-200 hover:bg-slate-50'
          : 'bg-slate-900/40 border-white/10 hover:bg-white/[0.03]'
      }`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
            checked
              ? isLightMode
                ? 'bg-indigo-100 text-indigo-700'
                : 'bg-indigo-500/20 text-indigo-300'
              : isLightMode
              ? 'bg-slate-100 text-slate-500'
              : 'bg-white/5 text-slate-400'
          }`}
        >
          <Icon className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className={`text-sm font-semibold ${isLightMode ? 'text-slate-900' : 'text-slate-100'}`}>
            {title}
          </div>
          <div className={`text-xs mt-0.5 leading-relaxed ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            {description}
          </div>
        </div>
      </div>

      <span
        dir="ltr"
        role="switch"
        aria-checked={checked}
        className={`relative inline-flex items-center w-11 h-6 p-1 rounded-full transition-colors duration-200 shrink-0 ${
          checked ? accentMap[accent] : isLightMode ? 'bg-slate-300' : 'bg-slate-700'
        }`}
      >
        <span
          className={`block w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-200 pointer-events-none ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
};

export const AccessPolicyModal: React.FC<AccessPolicyModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialPolicy,
  adConfig,
  localUsers = [],
  localGroups = [],
  isLightMode = false,
  initialTab = 'identity',
}) => {
  const { isEn, isRtl } = useLanguage();

  const [activeTab, setActiveTab] = useState<PolicyModalTab>(initialTab || 'identity');
  const [form, setForm] = useState<AccessPolicy>(DEFAULT_NEW_POLICY);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [categories, setCategories] = useState<VideoCategoryItem[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(false);

  const [adGroups, setAdGroups] = useState<ADSecurityGroup[]>(adConfig?.syncedGroups || []);
  const [adUsers, setAdUsers] = useState<ADUser[]>(adConfig?.syncedUsers || []);
  const [loadingAd, setLoadingAd] = useState(false);
  const [subjectSearch, setSubjectSearch] = useState('');
  const [podcastCategories, setPodcastCategories] = useState<PodcastCategoryDto[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    fetchAdminPodcastCategories()
      .then((res) => setPodcastCategories(res.categories || []))
      .catch(() => {});
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setSubjectSearch('');
    setActiveTab(initialTab || 'identity');

    if (initialPolicy) {
      setForm({
        ...DEFAULT_NEW_POLICY,
        ...initialPolicy,
        canViewVideoGallery: initialPolicy.canViewVideoGallery ?? true,
        canUploadVideos: Boolean(initialPolicy.canUploadVideos),
        canEditVideos: Boolean(initialPolicy.canEditVideos),
        canDeleteVideos: Boolean(initialPolicy.canDeleteVideos),
        canCreateGalleryCategories: Boolean(initialPolicy.canCreateGalleryCategories),
        canManageGalleryCategories: Boolean(initialPolicy.canManageGalleryCategories),
        canManageGallerySettings: Boolean(initialPolicy.canManageGallerySettings),
        canFeatureGalleryHome: Boolean(initialPolicy.canFeatureGalleryHome),
        canViewVideoReports: Boolean(initialPolicy.canViewVideoReports),
        videoCategoryScope: initialPolicy.videoCategoryScope === 'specific' ? 'specific' : 'all',
        allowedVideoCategoryIds: Array.isArray(initialPolicy.allowedVideoCategoryIds)
          ? initialPolicy.allowedVideoCategoryIds
          : [],
        canViewPodcasts: initialPolicy.canViewPodcasts ?? true,
        canUploadPodcasts: Boolean(initialPolicy.canUploadPodcasts),
        canEditPodcasts: Boolean(initialPolicy.canEditPodcasts),
        canDeletePodcasts: Boolean(initialPolicy.canDeletePodcasts),
        canCreatePodcastCategories: Boolean(initialPolicy.canCreatePodcastCategories),
        canManagePodcastCategories: Boolean(initialPolicy.canManagePodcastCategories),
        canManagePodcastSettings: Boolean(initialPolicy.canManagePodcastSettings),
        canFeaturePodcastHome: Boolean(initialPolicy.canFeaturePodcastHome),
        canViewPodcastReports: Boolean(initialPolicy.canViewPodcastReports),
        canViewPodcastAnalytics:
          initialPolicy.canViewPodcastAnalytics !== undefined
            ? Boolean(initialPolicy.canViewPodcastAnalytics)
            : Boolean(initialPolicy.canViewPodcasts || initialPolicy.canManagePodcastSettings || initialPolicy.canManageGallerySettings),
        canGoLivePodcasts:
          initialPolicy.canGoLivePodcasts !== undefined
            ? Boolean(initialPolicy.canGoLivePodcasts)
            : Boolean(initialPolicy.canUploadPodcasts),
        canManageLivePodcasts:
          initialPolicy.canManageLivePodcasts !== undefined
            ? Boolean(initialPolicy.canManageLivePodcasts)
            : Boolean(initialPolicy.canManagePodcastSettings),
        podcastCategoryScope: initialPolicy.podcastCategoryScope === 'specific' ? 'specific' : 'all',
        allowedPodcastCategoryIds: Array.isArray(initialPolicy.allowedPodcastCategoryIds)
          ? initialPolicy.allowedPodcastCategoryIds
          : [],
        canViewCommunications: false,
        canSendCommunications: false,
        canSendAnnouncements: false,
        canApproveActions: false,
        canViewLogs: Boolean(initialPolicy.canViewLogs),
        canViewSettings: Boolean(initialPolicy.canViewSettings),
        canCheckUpdate: Boolean(initialPolicy.canCheckUpdate),
        canPerformUpdate: Boolean(initialPolicy.canPerformUpdate),
        canManageNavigationGovernance: Boolean(initialPolicy.canManageNavigationGovernance),
      });
    } else {
      const defaultGroup = localGroups[0];
      setForm({
        ...DEFAULT_NEW_POLICY,
        id: `policy-${Date.now()}`,
        subjectType: defaultGroup ? 'local_group' : 'local_user',
        subjectId: defaultGroup?.id || localUsers[0]?.username || '',
        subjectName: defaultGroup?.name || localUsers[0]?.fullName || '',
      });
    }
  }, [isOpen, initialPolicy, initialTab, localGroups, localUsers]);

  // Fetch real video categories from backend
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingCategories(true);
    fetchAdminCategories()
      .then((res) => {
        if (!cancelled) setCategories(res.categories || []);
      })
      .catch(() => {
        if (!cancelled) setCategories([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCategories(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Optionally load AD groups/users when selecting AD subject
  useEffect(() => {
    if (!isOpen) return;
    if (form.subjectType !== 'ad_group' && form.subjectType !== 'ad_user') return;
    if (!adConfig?.enabled) return;
    if (adGroups.length > 0 && adUsers.length > 0) return;

    let cancelled = false;
    setLoadingAd(true);
    fetchGalleryRbacSubjects()
      .then((res) => {
        if (cancelled) return;
        if (adGroups.length === 0 && Array.isArray(res.adGroups) && res.adGroups.length > 0) {
          setAdGroups(
            res.adGroups.map((g) => ({
              dn: g.id,
              cn: g.name,
              description: '',
              memberCount: 0,
              displayName: g.name,
            }))
          );
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingAd(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, form.subjectType, adConfig?.enabled]);

  const subjectCandidates = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    let list: { id: string; label: string; sub?: string }[] = [];
    if (form.subjectType === 'local_group') {
      list = localGroups.map((g) => ({
        id: g.id,
        label: g.name,
        sub: `${g.memberUserIds?.length || 0} ${isEn ? 'members' : 'عضو'}`,
      }));
    } else if (form.subjectType === 'local_user') {
      list = localUsers.map((u) => ({
        id: u.username,
        label: u.fullName || u.username,
        sub: u.username,
      }));
    } else if (form.subjectType === 'ad_group') {
      list = adGroups.map((g) => ({
        id: g.dn || g.cn,
        label: g.displayName || g.cn,
        sub: g.description || g.dn,
      }));
    } else if (form.subjectType === 'ad_user') {
      list = adUsers.map((u) => ({
        id: u.samAccountName || u.dn || u.displayName,
        label: u.displayName || u.samAccountName,
        sub: u.samAccountName || u.email || u.mail,
      }));
    }
    if (!q) return list;
    return list.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        (item.sub || '').toLowerCase().includes(q)
    );
  }, [form.subjectType, localGroups, localUsers, adGroups, adUsers, subjectSearch, isEn]);

  if (!isOpen) return null;

  const isEditing = Boolean(initialPolicy?.id);
  const selectedCategoryIds = form.allowedVideoCategoryIds || [];

  const toggleCategory = (catId: string) => {
    const next = selectedCategoryIds.includes(catId)
      ? selectedCategoryIds.filter((id) => id !== catId)
      : [...selectedCategoryIds, catId];
    setForm((prev) => ({ ...prev, allowedVideoCategoryIds: next }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setActiveTab('identity');
      setErrorMsg(isEn ? 'Policy name is required.' : 'وارد کردن نام پالیسی الزامی است.');
      return;
    }
    if (!form.subjectId.trim()) {
      setActiveTab('identity');
      setErrorMsg(
        isEn
          ? 'Please select or enter a target user or group.'
          : 'لطفاً یک کاربر یا گروه هدف برای این پالیسی انتخاب کنید.'
      );
      return;
    }
    if (form.videoCategoryScope === 'specific' && selectedCategoryIds.length === 0) {
      setActiveTab('gallery');
      setErrorMsg(
        isEn
          ? 'Select at least one video category or switch scope to All Categories.'
          : 'حداقل یک دسته‌بندی ویدیو انتخاب کنید یا محدوده را روی «همه دسته‌بندی‌ها» قرار دهید.'
      );
      return;
    }

    const cleaned: AccessPolicy = {
      ...form,
      id: form.id || `policy-${Date.now()}`,
      name: form.name.trim(),
      description: form.description.trim(),
      priority: Math.max(1, Math.min(999, Number(form.priority) || 50)),
      subjectName: form.subjectName.trim() || form.subjectId.trim(),
      allowedVideoCategoryIds: form.videoCategoryScope === 'specific' ? selectedCategoryIds : [],
      allowedPodcastCategoryIds:
        form.podcastCategoryScope === 'specific'
          ? Array.isArray(form.allowedPodcastCategoryIds)
            ? form.allowedPodcastCategoryIds
            : []
          : [],
    };
    onSave(cleaned);
    onClose();
  };

  const tabs: { id: PolicyModalTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'identity', label: isEn ? 'Identity & Target' : 'هویت و گروه هدف', icon: Users },
    { id: 'gallery', label: isEn ? 'Video Gallery' : 'گالری ویدیو و دسته‌ها', icon: Film },
    { id: 'podcasts', label: isEn ? 'Podcasts' : 'پادکست‌ها و کانال‌ها', icon: Headphones },
    { id: 'panel', label: isEn ? 'Panel Modules' : 'بخش‌های پنل', icon: Settings },
  ];

  const surfaceBg = isLightMode ? 'bg-white text-slate-900 border-slate-200' : 'bg-[#0d1220] text-slate-100 border-white/10';
  const inputBg = isLightMode
    ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-indigo-500'
    : 'bg-slate-900/70 border-white/15 text-slate-100 focus:border-indigo-400';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-slate-400';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[99990] flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${surfaceBg}`}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0 ${
            isLightMode ? 'border-slate-200 bg-slate-50/70' : 'border-white/10 bg-slate-950/60'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-600/15 border border-rose-500/30 text-rose-500 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold truncate">
                {isEditing
                  ? isEn
                    ? 'Edit Access Policy'
                    : 'ویرایش پالیسی دسترسی'
                  : isEn
                  ? 'New Access Policy'
                  : 'ایجاد پالیسی دسترسی جدید'}
              </h2>
              <p className={`text-xs truncate ${mutedText}`}>
                {isEn
                  ? 'Configure Video Gallery department scopes and panel permissions'
                  : 'تعیین دسترسی واحدهای سازمانی به گالری ویدیو، آپلود و بخش‌های واقعی پنل'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`w-9 h-9 rounded-lg flex items-center justify-center transition cursor-pointer ${
              isLightMode ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-white/10 text-slate-300'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3 Real Tabs Only */}
        <div
          className={`px-5 pt-3 border-b flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0 ${
            isLightMode ? 'border-slate-200' : 'border-white/10'
          }`}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-rose-500 text-rose-500'
                    : `border-transparent ${mutedText} hover:text-current`
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs sm:text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* TAB 1: Identity & Target */}
          {activeTab === 'identity' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold block">
                    {isEn ? 'Policy Name *' : 'نام پالیسی *'}
                  </label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder={isEn ? 'e.g. HR Video Managers' : 'مثلاً: مدیران گالری منابع انسانی'}
                    className={`w-full h-10 px-3.5 rounded-xl border text-sm focus:outline-none ${inputBg}`}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold block">
                    {isEn ? 'Priority' : 'اولویت (۱ تا ۹۹۹)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={form.priority}
                    onChange={(e) => setForm((p) => ({ ...p, priority: Number(e.target.value) || 10 }))}
                    className={`w-full h-10 px-3.5 rounded-xl border text-sm tabular-nums focus:outline-none ${inputBg}`}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">
                  {isEn ? 'Description' : 'توضیحات'}
                </label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder={
                    isEn
                      ? 'Short summary of who this policy applies to and what they can do.'
                      : 'توضیح کوتاه درباره اینکه این پالیسی متعلق به کدام واحد است و چه دسترسی‌هایی دارد.'
                  }
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none resize-none ${inputBg}`}
                />
              </div>

              {/* Subject Type */}
              <div className="space-y-2">
                <label className="text-xs font-semibold block">
                  {isEn ? 'Target Subject Type' : 'نوع کاربر / گروه هدف'}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'local_group', label: isEn ? 'Local Group' : 'گروه محلی', icon: Users },
                      { id: 'local_user', label: isEn ? 'Local User' : 'کاربر محلی', icon: User },
                      { id: 'ad_group', label: isEn ? 'AD Group' : 'گروه AD', icon: Server },
                      { id: 'ad_user', label: isEn ? 'AD User' : 'کاربر AD', icon: Globe },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = form.subjectType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            subjectType: opt.id,
                            subjectId: '',
                            subjectName: '',
                          }))
                        }
                        className={`flex items-center justify-center gap-2 h-10 px-3 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                          active
                            ? 'bg-rose-600 text-white border-rose-500'
                            : isLightMode
                            ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                            : 'bg-slate-900/50 border-white/10 text-slate-300 hover:bg-white/5'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Target Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold">
                    {isEn ? 'Select Target *' : 'انتخاب کاربر یا گروه هدف *'}
                  </label>
                  {loadingAd && (
                    <span className={`text-[11px] flex items-center gap-1 ${mutedText}`}>
                      <RefreshCw className="w-3 h-3 animate-spin" />
                      {isEn ? 'Loading AD...' : 'دریافت از AD...'}
                    </span>
                  )}
                </div>

                <div className="relative">
                  <Search className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 ${mutedText}`} />
                  <input
                    type="text"
                    value={subjectSearch}
                    onChange={(e) => setSubjectSearch(e.target.value)}
                    placeholder={isEn ? 'Search users or groups...' : 'جستجو در فهرست...'}
                    className={`w-full h-9 ps-9 pe-3 rounded-xl border text-xs focus:outline-none ${inputBg}`}
                  />
                </div>

                <div
                  className={`max-h-44 overflow-y-auto rounded-xl border divide-y ${
                    isLightMode
                      ? 'border-slate-200 divide-slate-100 bg-white'
                      : 'border-white/10 divide-white/5 bg-slate-950/40'
                  }`}
                >
                  {subjectCandidates.length > 0 ? (
                    subjectCandidates.map((cand) => {
                      const selected = form.subjectId === cand.id;
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() =>
                            setForm((p) => ({ ...p, subjectId: cand.id, subjectName: cand.label }))
                          }
                          className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-start text-xs transition cursor-pointer ${
                            selected
                              ? isLightMode
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-rose-500/15 text-rose-200'
                              : isLightMode
                              ? 'hover:bg-slate-50'
                              : 'hover:bg-white/5'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{cand.label}</div>
                            {cand.sub && <div className={`text-[11px] truncate ${mutedText}`}>{cand.sub}</div>}
                          </div>
                          {selected && <Check className="w-4 h-4 text-rose-500 shrink-0" />}
                        </button>
                      );
                    })
                  ) : (
                    <div className={`p-4 text-xs text-center ${mutedText}`}>
                      {isEn
                        ? 'No entries found. You can also enter an identifier manually below.'
                        : 'موردی یافت نشد. می‌توانید شناسه را به صورت دستی در کادر زیر وارد کنید.'}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <input
                    type="text"
                    value={form.subjectId}
                    onChange={(e) => setForm((p) => ({ ...p, subjectId: e.target.value }))}
                    placeholder={isEn ? 'Target ID / username / DN' : 'شناسه / نام کاربری / DN'}
                    className={`w-full h-9 px-3 rounded-xl border text-xs font-mono focus:outline-none ${inputBg}`}
                  />
                  <input
                    type="text"
                    value={form.subjectName}
                    onChange={(e) => setForm((p) => ({ ...p, subjectName: e.target.value }))}
                    placeholder={isEn ? 'Display label' : 'عنوان نمایشی'}
                    className={`w-full h-9 px-3 rounded-xl border text-xs focus:outline-none ${inputBg}`}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Video Gallery Permissions & Category Scope */}
          {activeTab === 'gallery' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ToggleRow
                  icon={Eye}
                  title={isEn ? 'View Gallery Menu' : 'مشاهده منوی گالری ویدیو'}
                  description={
                    isEn ? 'Access the Video Gallery management screen inside the panel.' : 'دسترسی به بخش مدیریت گالری در پنل'
                  }
                  checked={Boolean(form.canViewVideoGallery)}
                  onChange={(v) => setForm((p) => ({ ...p, canViewVideoGallery: v }))}
                  isLightMode={isLightMode}
                  accent="rose"
                />
                <ToggleRow
                  icon={Upload}
                  title={isEn ? 'Upload Videos' : 'آپلود ویدیو جدید'}
                  description={
                    isEn ? 'Upload videos via drag-and-drop into allowed categories.' : 'بارگذاری ویدیو در دسته‌های مجاز'
                  }
                  checked={Boolean(form.canUploadVideos)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canUploadVideos: v,
                      canViewVideoGallery: v ? true : p.canViewVideoGallery,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="rose"
                />
                <ToggleRow
                  icon={Pencil}
                  title={isEn ? 'Edit Metadata' : 'ویرایش اطلاعات ویدیو'}
                  description={
                    isEn ? 'Edit titles, descriptions, tags, featured flag, and category.' : 'ویرایش عنوان، توضیحات، تگ‌ها و دسته'
                  }
                  checked={Boolean(form.canEditVideos)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canEditVideos: v,
                      canViewVideoGallery: v ? true : p.canViewVideoGallery,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="emerald"
                />
                <ToggleRow
                  icon={Trash2}
                  title={isEn ? 'Delete Videos' : 'حذف ویدیوها'}
                  description={
                    isEn ? 'Delete video files from allowed categories and server disk.' : 'حذف فایل ویدیو از دسته‌های مجاز'
                  }
                  checked={Boolean(form.canDeleteVideos)}
                  onChange={(v) => setForm((p) => ({ ...p, canDeleteVideos: v }))}
                  isLightMode={isLightMode}
                  accent="amber"
                />
                <ToggleRow
                  icon={FolderPlus}
                  title={isEn ? 'Create New Categories (Own Channels)' : 'ایجاد دسته‌بندی / کانال جدید'}
                  description={
                    isEn
                      ? 'Create new video categories and automatically get full access (edit info, upload/edit/delete videos, delete category, and add sub-categories) ONLY for channels you created.'
                      : 'امکان ساخت دسته/کانال جدید؛ کاربر روی کانالی که خودش ایجاد می‌کند دسترسی کامل (ویرایش اطلاعات، آپلود و حذف ویدیوها، ساخت زیردسته و حذف همان دسته) خواهد داشت.'
                  }
                  checked={Boolean(form.canCreateGalleryCategories)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canCreateGalleryCategories: v,
                      canViewVideoGallery: v ? true : p.canViewVideoGallery,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="emerald"
                />
                <ToggleRow
                  icon={FolderOpen}
                  title={isEn ? 'Manage All Categories (Global)' : 'مدیریت همه دسته‌بندی‌ها (سراسری)'}
                  description={
                    isEn
                      ? 'Full admin control over ALL video categories across the gallery (create, edit, assign access lists, and delete any channel — not just ones the user created).'
                      : 'دسترسی سراسری برای ایجاد، ویرایش، تعیین کاربران مجاز و حذف تمامی دسته‌بندی‌ها و کانال‌های گالری (شامل دسته‌هایی که توسط دیگران ساخته شده‌اند).'
                  }
                  checked={Boolean(form.canManageGalleryCategories)}
                  onChange={(v) => setForm((p) => ({ ...p, canManageGalleryCategories: v }))}
                  isLightMode={isLightMode}
                  accent="indigo"
                />
                <ToggleRow
                  icon={HardDrive}
                  title={isEn ? 'Storage Path & Portal Settings' : 'تنظیمات مسیر ذخیره‌سازی سرور'}
                  description={
                    isEn
                      ? 'Configure server storage path, upload limit, and public portal.'
                      : 'تنظیم مسیر پیش‌فرض فایل‌ها، سقف حجم و صفحه عمومی'
                  }
                  checked={Boolean(form.canManageGallerySettings)}
                  onChange={(v) => setForm((p) => ({ ...p, canManageGallerySettings: v }))}
                  isLightMode={isLightMode}
                  accent="sky"
                />
                <ToggleRow
                  icon={Sparkles}
                  title={isEn ? 'Feature Video on Homepage' : 'انتخاب ویدیوی ویژه صفحه اصلی'}
                  description={
                    isEn
                      ? 'Allow selecting which video appears in the homepage featured hero spotlight.'
                      : 'امکان انتخاب ویدیوی ویژه برای نمایش در بخش اصلی صفحه اول گالری'
                  }
                  checked={Boolean(form.canFeatureGalleryHome)}
                  onChange={(v) => setForm((p) => ({ ...p, canFeatureGalleryHome: v }))}
                  isLightMode={isLightMode}
                  accent="amber"
                />
                <ToggleRow
                  icon={Flag}
                  title={isEn ? 'Video Reports Page (Scoped)' : 'دسترسی به صفحه گزارش‌های ویدیوها'}
                  description={
                    isEn
                      ? 'View and review video reports ONLY for categories/channels within this user’s allowed scope (plus channels they created).'
                      : 'مشاهده و بررسی گزارش‌های ویدیوها صرفاً برای کانال‌ها و دسته‌بندی‌هایی که کاربر به آن‌ها دسترسی دارد (یا خودش ایجاد کرده است).'
                  }
                  checked={Boolean(form.canViewVideoReports)}
                  onChange={(v) => setForm((p) => ({ ...p, canViewVideoReports: v }))}
                  isLightMode={isLightMode}
                  accent="rose"
                />
              </div>

              {form.canViewVideoReports && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                    isLightMode
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  }`}
                >
                  <Flag className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                  <div className="leading-relaxed">
                    {form.videoCategoryScope === 'specific'
                      ? isEn
                        ? `Reports are restricted to the ${selectedCategoryIds.length} selected categor${selectedCategoryIds.length === 1 ? 'y' : 'ies'} (plus any subcategories and channels created by this user).`
                        : `گزارش‌های ویدیوها فقط برای ${selectedCategoryIds.length.toLocaleString('fa-IR')} دسته‌بندی انتخاب‌شده زیر (به‌علاوه زیردسته‌ها و دسته‌هایی که کاربر خودش ساخته) نمایش داده می‌شود.`
                      : isEn
                      ? 'Scope is currently set to "All categories". To limit this user to reports from specific channels only, switch to "Selected only" below.'
                      : 'محدوده فعلی روی «همه دسته‌ها» است (به‌جز دسته‌های دارای محدودیت گروه/کاربر دیگران). اگر می‌خواهید فقط گزارش کانال‌های مشخص را ببیند، گزینه «دسته‌های انتخابی» را در کادر پایین فعال کنید.'}
                  </div>
                </div>
              )}

              {/* Department Category Scope */}
              <div
                className={`p-4 rounded-xl border space-y-3 ${
                  isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/50 border-white/10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold">
                      {isEn ? 'Allowed Categories Scope' : 'محدوده دسته‌بندی‌های مجاز'}
                    </h3>
                    <p className={`text-xs mt-0.5 ${mutedText}`}>
                      {isEn
                        ? 'Restrict this unit (e.g. HR) to manage only its own channel(s).'
                        : 'می‌توانید دسترسی هر واحد (مثل منابع انسانی) را به دسته خودش محدود کنید.'}
                    </p>
                  </div>
                  <div
                    className={`flex items-center p-1 rounded-lg border ${
                      isLightMode ? 'bg-white border-slate-200' : 'bg-slate-950 border-white/10'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, videoCategoryScope: 'all' }))}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                        form.videoCategoryScope === 'all'
                          ? 'bg-rose-600 text-white'
                          : mutedText
                      }`}
                    >
                      {isEn ? 'All categories' : 'همه دسته‌ها'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, videoCategoryScope: 'specific' }))}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                        form.videoCategoryScope === 'specific'
                          ? 'bg-rose-600 text-white'
                          : mutedText
                      }`}
                    >
                      {isEn ? 'Selected only' : 'دسته‌های انتخابی'}
                    </button>
                  </div>
                </div>

                {form.videoCategoryScope === 'specific' && (
                  <div className="pt-2 space-y-2">
                    {loadingCategories ? (
                      <div className={`text-xs py-4 text-center ${mutedText}`}>
                        {isEn ? 'Loading categories...' : 'در حال دریافت دسته‌بندی‌ها...'}
                      </div>
                    ) : categories.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {buildOrderedCategoryList(categories).map(({ category: cat, depth, parentName }) => {
                          const checked = selectedCategoryIds.includes(cat.id);
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => toggleCategory(cat.id)}
                              className={`flex items-center justify-between gap-3 p-3 rounded-xl border text-start transition cursor-pointer ${
                                checked
                                  ? isLightMode
                                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                                    : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                                  : isLightMode
                                  ? 'bg-white border-slate-200 hover:bg-slate-50'
                                  : 'bg-slate-950/40 border-white/10 hover:bg-white/5'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate">
                                  {depth > 0 ? `↳ ${cat.name}` : cat.name}
                                </div>
                                {(parentName || cat.ownerDepartment) && (
                                  <div className={`text-[11px] truncate ${mutedText}`}>
                                    {parentName ? `${parentName}` : cat.ownerDepartment}
                                  </div>
                                )}
                              </div>
                              <span
                                className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                  checked
                                    ? 'bg-rose-600 border-rose-600 text-white'
                                    : isLightMode
                                    ? 'border-slate-300'
                                    : 'border-white/25'
                                }`}
                              >
                                {checked && <Check className="w-3.5 h-3.5" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className={`text-xs py-4 text-center ${mutedText}`}>
                        {isEn
                          ? 'No categories created yet. Create categories inside Video Gallery first.'
                          : 'هنوز دسته‌بندی ویدیویی ایجاد نشده است.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: Podcasts Permissions & Channel Scope */}
          {activeTab === 'podcasts' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ToggleRow
                  icon={Eye}
                  title={isEn ? 'View Podcasts Menu' : 'مشاهده منوی پادکست‌ها'}
                  description={isEn ? 'Access the podcast management screen in the panel.' : 'دسترسی به بخش مدیریت پادکست‌ها در پنل'}
                  checked={Boolean(form.canViewPodcasts)}
                  onChange={(v) => setForm((p) => ({ ...p, canViewPodcasts: v }))}
                  isLightMode={isLightMode}
                  accent="rose"
                />
                <ToggleRow
                  icon={Upload}
                  title={isEn ? 'Upload Podcasts' : 'آپلود پادکست جدید'}
                  description={isEn ? 'Upload audio episodes with covers into allowed channels.' : 'بارگذاری اپیزود صوتی و کاور در کانال‌های مجاز'}
                  checked={Boolean(form.canUploadPodcasts)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canUploadPodcasts: v,
                      canViewPodcasts: v ? true : p.canViewPodcasts,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="rose"
                />
                <ToggleRow
                  icon={Pencil}
                  title={isEn ? 'Edit Episodes' : 'ویرایش اطلاعات پادکست'}
                  description={isEn ? 'Edit titles, hosts, covers, and episode descriptions.' : 'ویرایش عنوان، گوینده، کاور و توضیحات'}
                  checked={Boolean(form.canEditPodcasts)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canEditPodcasts: v,
                      canViewPodcasts: v ? true : p.canViewPodcasts,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="emerald"
                />
                <ToggleRow
                  icon={Trash2}
                  title={isEn ? 'Delete Episodes' : 'حذف پادکست‌ها'}
                  description={isEn ? 'Delete episodes and audio files from server.' : 'حذف اپیزود و فایل صوتی از دیسک سرور'}
                  checked={Boolean(form.canDeletePodcasts)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canDeletePodcasts: v,
                      canViewPodcasts: v ? true : p.canViewPodcasts,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="amber"
                />
                <ToggleRow
                  icon={FolderPlus}
                  title={isEn ? 'Create New Channels (Own Channels)' : 'ایجاد کانال / دسته جدید پادکست'}
                  description={
                    isEn
                      ? 'Create new podcast channels and automatically get full access (edit info, upload/edit/delete episodes, delete channel, and add sub-categories) ONLY for channels you created.'
                      : 'امکان ساخت کانال/دسته جدید پادکست؛ کاربر روی کانالی که خودش ایجاد می‌کند دسترسی کامل (ویرایش اطلاعات، آپلود و حذف اپیزودها، ساخت زیردسته و حذف همان کانال) خواهد داشت.'
                  }
                  checked={Boolean(form.canCreatePodcastCategories)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canCreatePodcastCategories: v,
                      canViewPodcasts: v ? true : p.canViewPodcasts,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="emerald"
                />
                <ToggleRow
                  icon={FolderOpen}
                  title={isEn ? 'Manage All Podcast Channels (Global)' : 'مدیریت همه کانال‌های پادکست (سراسری)'}
                  description={
                    isEn
                      ? 'Full admin control over ALL podcast channels and sub-categories across the portal — not just channels the user created.'
                      : 'دسترسی سراسری برای ایجاد، ویرایش و حذف تمامی برنامه‌ها و کانال‌های پادکست (شامل کانال‌هایی که توسط دیگران ساخته شده‌اند).'
                  }
                  checked={Boolean(form.canManagePodcastCategories)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canManagePodcastCategories: v,
                      canViewPodcasts: v ? true : p.canViewPodcasts,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="indigo"
                />
                <ToggleRow
                  icon={HardDrive}
                  title={isEn ? 'Podcast Storage Settings' : 'تنظیمات مسیر ذخیره‌سازی پادکست'}
                  description={isEn ? 'Configure audio storage path, limits, and formats.' : 'تنظیم مسیر فایل‌های صوتی، سقف حجم و فرمت‌ها'}
                  checked={Boolean(form.canManagePodcastSettings)}
                  onChange={(v) => setForm((p) => ({ ...p, canManagePodcastSettings: v }))}
                  isLightMode={isLightMode}
                  accent="sky"
                />
                <ToggleRow
                  icon={Sparkles}
                  title={isEn ? 'Feature Podcast on Homepage' : 'انتخاب پادکست برگزیده صفحه اصلی'}
                  description={isEn ? 'Pin featured episodes to the podcast spotlight hero.' : 'امکان انتخاب اپیزود ویژه برای بنر پادکست'}
                  checked={Boolean(form.canFeaturePodcastHome)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canFeaturePodcastHome: v,
                      canViewPodcasts: v ? true : p.canViewPodcasts,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="amber"
                />
                <ToggleRow
                  icon={Flag}
                  title={isEn ? 'Podcast Reports Page (Scoped)' : 'دسترسی به صفحه گزارش‌های پادکست‌ها'}
                  description={
                    isEn
                      ? 'View and review user-submitted podcast issue reports ONLY for channels within this user’s allowed scope (plus channels they created).'
                      : 'مشاهده و بررسی گزارش‌های تخلف/مشکل ثبت‌شده کاربران صرفاً برای کانال‌هایی که کاربر به آن‌ها دسترسی دارد (یا خودش ایجاد کرده است).'
                  }
                  checked={Boolean(form.canViewPodcastReports)}
                  onChange={(v) => setForm((p) => ({ ...p, canViewPodcastReports: v }))}
                  isLightMode={isLightMode}
                  accent="rose"
                />
                <ToggleRow
                  icon={BarChart3}
                  title={isEn ? 'Podcast Analytics & Reports Page (Scoped)' : 'دسترسی به صفحه آمار و گزارش پادکست‌ها'}
                  description={
                    isEn
                      ? 'View play, listen, like, share, and download analytics ONLY for channels within this user’s allowed scope (plus channels they created).'
                      : 'مشاهده آمار پخش، شنیدن، پسندیدن، اشتراک‌گذاری و دانلود اپیزودها صرفاً برای کانال‌های مجاز کاربر (یا کانال‌هایی که خودش ایجاد کرده است).'
                  }
                  checked={Boolean(form.canViewPodcastAnalytics)}
                  onChange={(v) => setForm((p) => ({ ...p, canViewPodcastAnalytics: v }))}
                  isLightMode={isLightMode}
                  accent="sky"
                />
                <ToggleRow
                  icon={Mic}
                  title={isEn ? 'Start Live Podcast Broadcast (Scoped)' : 'شروع پخش زنده پادکست'}
                  description={
                    isEn
                      ? 'Start live audio podcast broadcasts in allowed channels (respects channel scope and owned channels).'
                      : 'امکان شروع پخش زنده صوتی پادکست در کانال‌های مجاز (بر اساس محدوده کانال‌ها و کانال‌های خود کاربر)'
                  }
                  checked={Boolean(form.canGoLivePodcasts)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canGoLivePodcasts: v,
                      canViewPodcasts: v ? true : p.canViewPodcasts,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="indigo"
                />
                <ToggleRow
                  icon={Radio}
                  title={isEn ? 'Manage All Podcast Live Broadcasts' : 'مدیریت همه پخش‌های زنده پادکست'}
                  description={
                    isEn
                      ? 'View, edit, end, delete, and moderate comments across ALL podcast live broadcasts (not just own sessions).'
                      : 'مشاهده، ویرایش، پایان دادن، حذف و مدیریت کامنت‌های تمام پخش‌های زنده پادکست در همه کانال‌ها'
                  }
                  checked={Boolean(form.canManageLivePodcasts)}
                  onChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      canManageLivePodcasts: v,
                      canViewPodcasts: v ? true : p.canViewPodcasts,
                    }))
                  }
                  isLightMode={isLightMode}
                  accent="rose"
                />
              </div>

              {(form.canViewPodcastReports || form.canViewPodcastAnalytics) && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                    isLightMode
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  }`}
                >
                  <Flag className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                  <div className="leading-relaxed">
                    {form.podcastCategoryScope === 'specific'
                      ? isEn
                        ? `Reports and analytics are restricted to the ${(form.allowedPodcastCategoryIds || []).length} selected channel${(form.allowedPodcastCategoryIds || []).length === 1 ? '' : 's'} (plus any sub-channels and channels created by this user).`
                        : `گزارش‌ها و آمار پادکست‌ها فقط برای ${(form.allowedPodcastCategoryIds || []).length.toLocaleString('fa-IR')} کانال انتخاب‌شده زیر (به‌علاوه زیرکانال‌ها و کانال‌هایی که کاربر خودش ساخته) نمایش داده می‌شود.`
                      : isEn
                      ? 'Scope is currently set to "All channels". To limit this user to reports and analytics from specific channels only, switch to "Selected only" below.'
                      : 'محدوده فعلی روی «همه کانال‌ها» است. اگر می‌خواهید فقط گزارش و آمار کانال‌های مشخص یا کانال‌های خودش را ببیند، گزینه «کانال‌های انتخابی» را در کادر پایین فعال کنید.'}
                  </div>
                </div>
              )}

              {/* Channel Scope */}
              <div className={`p-4 rounded-2xl border space-y-3 ${isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.02] border-white/10'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold">{isEn ? 'Allowed Podcast Channels' : 'محدوده کانال‌های مجاز پادکست'}</div>
                  <div className={`inline-flex p-0.5 rounded-lg border ${isLightMode ? 'bg-white border-slate-200' : 'bg-black/30 border-white/10'}`}>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, podcastCategoryScope: 'all' }))}
                      className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${form.podcastCategoryScope !== 'specific' ? 'bg-rose-600 text-white' : mutedText}`}
                    >
                      {isEn ? 'All channels' : 'همه کانال‌ها'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, podcastCategoryScope: 'specific' }))}
                      className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${form.podcastCategoryScope === 'specific' ? 'bg-rose-600 text-white' : mutedText}`}
                    >
                      {isEn ? 'Selected only' : 'کانال‌های انتخابی'}
                    </button>
                  </div>
                </div>
                {form.podcastCategoryScope === 'specific' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {podcastCategories.length > 0 ? (
                      buildOrderedPodcastCategoryList(podcastCategories).map(({ category: cat, depth, pathLabel }) => {
                        const arr = Array.isArray(form.allowedPodcastCategoryIds) ? form.allowedPodcastCategoryIds : [];
                        const checked = arr.includes(cat.id);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() =>
                              setForm((p) => {
                                const prev = Array.isArray(p.allowedPodcastCategoryIds) ? p.allowedPodcastCategoryIds : [];
                                return {
                                  ...p,
                                  allowedPodcastCategoryIds: prev.includes(cat.id)
                                    ? prev.filter((x) => x !== cat.id)
                                    : [...prev, cat.id],
                                };
                              })
                            }
                            className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs text-start cursor-pointer ${
                              checked
                                ? isLightMode ? 'bg-rose-50 border-rose-300 text-rose-800' : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                                : isLightMode ? 'bg-white border-slate-200' : 'bg-slate-950/40 border-white/10'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold">
                                {depth > 0 ? `↳ ${cat.name}` : cat.name}
                              </div>
                              {(depth > 0 ? pathLabel : cat.ownerDepartment) && (
                                <div className={`text-[10px] truncate ${mutedText}`}>
                                  {depth > 0 ? pathLabel : cat.ownerDepartment}
                                </div>
                              )}
                            </div>
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-rose-600 border-rose-600 text-white'
                                  : isLightMode ? 'border-slate-300' : 'border-white/25'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <div className={`col-span-2 text-xs py-3 text-center ${mutedText}`}>
                        {isEn
                          ? 'No podcast channels created yet.'
                          : 'هنوز کانال پادکستی ایجاد نشده است.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: Real Mounted Panel Modules Only */}
          {activeTab === 'panel' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ToggleRow
                icon={ScrollText}
                title={isEn ? 'Audit & Logs' : 'لاگ‌ها و ممیزی'}
                description={isEn ? 'Inspect system and gallery activity logs.' : 'مشاهده رخدادها و تاریخچه فعالیت‌ها'}
                checked={Boolean(form.canViewLogs)}
                onChange={(v) => setForm((p) => ({ ...p, canViewLogs: v }))}
                isLightMode={isLightMode}
                accent="indigo"
              />
              <ToggleRow
                icon={Settings}
                title={isEn ? 'System Settings' : 'تنظیمات سیستم'}
                description={
                  isEn
                    ? 'Access users, RBAC, backups, LDAP, SMTP, and general settings.'
                    : 'دسترسی به کاربران، RBAC، بکاپ، LDAP و تنظیمات عمومی'
                }
                checked={Boolean(form.canViewSettings)}
                onChange={(v) => setForm((p) => ({ ...p, canViewSettings: v }))}
                isLightMode={isLightMode}
                accent="indigo"
              />
              <ToggleRow
                icon={ArrowUpCircle}
                title={isEn ? 'Check Updates' : 'بررسی آپدیت پنل'}
                description={isEn ? 'Check GitHub repository for new versions.' : 'بررسی نسخه جدید از گیت‌هاب'}
                checked={Boolean(form.canCheckUpdate)}
                onChange={(v) => setForm((p) => ({ ...p, canCheckUpdate: v }))}
                isLightMode={isLightMode}
                accent="emerald"
              />
              <ToggleRow
                icon={ArrowUpCircle}
                title={isEn ? 'Apply Updates' : 'اجرای آپدیت پنل'}
                description={isEn ? 'Pull and apply updates on the host server.' : 'دریافت و نصب به‌روزرسانی روی سرور'}
                checked={Boolean(form.canPerformUpdate)}
                onChange={(v) =>
                  setForm((p) => ({
                    ...p,
                    canPerformUpdate: v,
                    canCheckUpdate: v ? true : p.canCheckUpdate,
                  }))
                }
                isLightMode={isLightMode}
                accent="rose"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`px-5 py-3.5 border-t flex items-center justify-between gap-3 shrink-0 ${
            isLightMode ? 'border-slate-200 bg-slate-50/70' : 'border-white/10 bg-slate-950/60'
          }`}
        >
          <span className={`text-xs ${mutedText}`}>
            {isEditing
              ? isEn
                ? `ID: ${form.id}`
                : `شناسه: ${form.id}`
              : isEn
              ? 'Changes take effect immediately after saving.'
              : 'تغییرات پس از ذخیره بلافاصله اعمال می‌شوند.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`h-9 px-4 rounded-xl text-xs sm:text-sm font-medium border transition cursor-pointer ${
                isLightMode
                  ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'border-white/15 text-slate-300 hover:bg-white/5'
              }`}
            >
              {isEn ? 'Cancel' : 'انصراف'}
            </button>
            <button
              type="submit"
              className="h-9 px-5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{isEn ? 'Save Policy' : 'ذخیره پالیسی'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
