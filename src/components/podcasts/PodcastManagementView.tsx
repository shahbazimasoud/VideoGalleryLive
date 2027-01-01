import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  Upload,
  Plus,
  Search,
  Play,
  Pause,
  Pencil,
  Trash2,
  FolderOpen,
  Share2,
  SlidersHorizontal,
  Globe,
  RefreshCw,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  Maximize2,
  X,
  Save,
  Loader2,
  Sparkles,
  Star,
  AlertTriangle,
  CornerDownLeft,
  FolderPlus,
  LayoutGrid,
  List,
  ChevronLeft,
  ChevronRight,
  Download,
  Radio,
} from 'lucide-react';
import {
  PodcastCategoryDto,
  PodcastEpisodeDto,
  PodcastPermissionsDto,
  createPodcastCategoryApi,
  deletePodcastCategoryApi,
  deletePodcastEpisodeApi,
  fetchAdminPodcasts,
  formatAudioTime,
  updatePodcastCategoryApi,
  updatePodcastEpisodeApi,
  uploadPodcastCover,
} from '../../services/podcastApi';
import { AppToast, AppToastMessage } from '../common/AppToast';
import { ActionMenuPortal, ActionMenuItem } from '../common/ActionMenuPortal';
import { PodcastCoverArt } from './PodcastCoverArt';
import { PodcastUploadModal } from './PodcastUploadModal';
import { usePodcastPlayer } from './PodcastPlayerContext';
import {
  buildOrderedPodcastCategoryList,
  formatPodcastCategoryOptionLabel,
  getDescendantPodcastCategoryIds,
  getPodcastCategoryBreadcrumb,
} from './podcastCategoryTree';
import { LiveManagementTab } from '../gallery/LiveManagementTab';
import { GoLivePodcastStudioModal } from './GoLivePodcastStudioModal';
import { fetchLiveChannels, fetchManageLiveStreams, LiveManageStats } from '../../services/liveApi';

interface PodcastManagementViewProps {
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
  onOpenPublicGallery?: () => void;
  onNavigateToSettings?: () => void;
}

function readCoverFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      return reject(new Error('فقط JPG، PNG یا WebP مجاز است.'));
    }
    if (file.size > 5 * 1024 * 1024) {
      return reject(new Error('حجم تصویر باید کمتر از ۵ مگابایت باشد.'));
    }
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('خطا در خواندن تصویر'));
    r.readAsDataURL(file);
  });
}

export const PodcastManagementView: React.FC<PodcastManagementViewProps> = ({
  isLightMode,
  isEn,
  isRtl,
  onOpenPublicGallery,
  onNavigateToSettings,
}) => {
  const { currentEpisode, isPlaying, playEpisode, togglePlay } = usePodcastPlayer();

  const [episodes, setEpisodes] = useState<PodcastEpisodeDto[]>([]);
  const [categories, setCategories] = useState<PodcastCategoryDto[]>([]);
  const [permissions, setPermissions] = useState<PodcastPermissionsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSubTab, setActiveSubTab] = useState<'episodes' | 'channels' | 'live'>('episodes');
  const [canGoLivePodcastServer, setCanGoLivePodcastServer] = useState(false);
  const [livePodcastActiveCount, setLivePodcastActiveCount] = useState(0);
  const [goLivePodcastOpen, setGoLivePodcastOpen] = useState(false);
  const [scheduledPodcastToStart, setScheduledPodcastToStart] = useState<import('../../services/liveApi').LiveStreamDto | null>(null);
  const [liveRefreshSignal, setLiveRefreshSignal] = useState(0);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'public' | 'internal' | 'private'>('all');
  const [featuredFilter, setFeaturedFilter] = useState<'all' | 'home' | 'channel'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'likes' | 'duration' | 'title'>('newest');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkVisibility, setBulkVisibility] = useState<'' | 'public' | 'internal' | 'private'>('');
  const [bulkStatus, setBulkStatus] = useState<'' | 'published' | 'draft'>('');
  const [bulkCategoryId, setBulkCategoryId] = useState<string>('__keep__');
  const [bulkPermissionAction, setBulkPermissionAction] = useState<
    '' | 'download_on' | 'download_off' | 'share_on' | 'share_off'
  >('');
  const [showUpload, setShowUpload] = useState(false);
  const [uploadDefaultCategoryId, setUploadDefaultCategoryId] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<AppToastMessage | null>(null);
  const quickCoverInputRef = useRef<HTMLInputElement>(null);
  const quickCoverTargetIdRef = useRef<string | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<
    | { type: 'episode'; item: PodcastEpisodeDto }
    | { type: 'channel'; item: PodcastCategoryDto }
    | { type: 'bulk_episodes'; ids: string[] }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  // Edit episode modal
  const [editingEpisode, setEditingEpisode] = useState<PodcastEpisodeDto | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editCoverPreview, setEditCoverPreview] = useState('');
  const editCoverInputRef = useRef<HTMLInputElement>(null);

  // Channel / Sub-category form modal
  const [channelModal, setChannelModal] = useState<{
    mode: 'create' | 'edit';
    id?: string;
    name: string;
    description: string;
    ownerDepartment: string;
    parentId: string | null;
    visibility: 'public' | 'internal';
    coverDataUrl: string;
    existingCoverUrl?: string;
  } | null>(null);
  const [channelSaving, setChannelSaving] = useState(false);
  const channelCoverInputRef = useRef<HTMLInputElement>(null);

  const showToast = (type: AppToastMessage['type'], text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((p) => (p?.text === text ? null : p)), 4000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminPodcasts();
      setEpisodes(res.episodes || []);
      setCategories(res.categories || []);
      setPermissions(res.permissions || null);
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to load podcasts.' : 'خطا در دریافت پادکست‌ها'));
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadLiveMeta = useCallback(() => {
    fetchLiveChannels('podcast')
      .then((res) => setCanGoLivePodcastServer(Boolean(res.canGoLive)))
      .catch(() => setCanGoLivePodcastServer(false));
    fetchManageLiveStreams({ status: 'all', kind: 'podcast' })
      .then((res) => {
        if (res.stats) setLivePodcastActiveCount(res.stats.liveCount || 0);
        if (res.canGoLive) setCanGoLivePodcastServer(true);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadLiveMeta();
  }, [loadLiveMeta, liveRefreshSignal]);

  const canGoLivePodcast = Boolean(
    permissions?.isSuperAdmin || permissions?.canGoLivePodcasts || canGoLivePodcastServer
  );
  const canViewLivePodcastTab = Boolean(
    canGoLivePodcast || permissions?.canManageLivePodcasts || permissions?.canManageSettings
  );
  const handleLiveStatsChange = useCallback((s: LiveManageStats) => {
    setLivePodcastActiveCount(s.liveCount || 0);
  }, []);

  const orderedCategories = useMemo(() => buildOrderedPodcastCategoryList(categories), [categories]);

  const rootCategories = useMemo(() => {
    const idSet = new Set(categories.map((c) => c.id));
    return categories
      .filter((c) => !c.parentId || !idSet.has(c.parentId) || c.parentId === c.id)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name, 'fa'));
  }, [categories]);

  const openUploadForCategory = (catId?: string) => {
    setUploadDefaultCategoryId(catId);
    setShowUpload(true);
  };

  const filteredEpisodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const branchIds =
      categoryFilter !== 'all'
        ? new Set<string>([categoryFilter, ...getDescendantPodcastCategoryIds(categoryFilter, categories)])
        : null;
    const list = episodes.filter((ep) => {
      if (branchIds && (!ep.categoryId || !branchIds.has(ep.categoryId))) return false;
      if (statusFilter !== 'all' && ep.status !== statusFilter) return false;
      if (visibilityFilter !== 'all' && ep.visibility !== visibilityFilter) return false;
      if (featuredFilter === 'home' && !ep.featured) return false;
      if (featuredFilter === 'channel' && !ep.categoryFeatured) return false;
      if (q) {
        const breadcrumb = getPodcastCategoryBreadcrumb(ep.categoryId, categories).toLowerCase();
        return (
          ep.title.toLowerCase().includes(q) ||
          ep.hostName.toLowerCase().includes(q) ||
          ep.categoryName.toLowerCase().includes(q) ||
          breadcrumb.includes(q) ||
          ep.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
    const sorted = [...list];
    if (sortBy === 'popular') sorted.sort((a, b) => (b.playsCount || 0) - (a.playsCount || 0));
    else if (sortBy === 'likes') sorted.sort((a, b) => (b.likesCount || 0) - (a.likesCount || 0));
    else if (sortBy === 'duration') sorted.sort((a, b) => (b.durationSeconds || 0) - (a.durationSeconds || 0));
    else if (sortBy === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title, 'fa'));
    else sorted.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return sorted;
  }, [episodes, categories, search, categoryFilter, statusFilter, visibilityFilter, featuredFilter, sortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, categoryFilter, statusFilter, visibilityFilter, featuredFilter, sortBy, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredEpisodes.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safePage - 1) * pageSize;
  const pageEndIndex = Math.min(filteredEpisodes.length, pageStartIndex + pageSize);
  const paginatedEpisodes = useMemo(
    () => filteredEpisodes.slice(pageStartIndex, pageEndIndex),
    [filteredEpisodes, pageStartIndex, pageEndIndex]
  );

  const toggleSelectEpisode = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allPageSelected =
    paginatedEpisodes.length > 0 && paginatedEpisodes.every((ep) => selectedIds.includes(ep.id));

  const toggleSelectPage = () => {
    if (allPageSelected) {
      const pageSet = new Set(paginatedEpisodes.map((e) => e.id));
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      paginatedEpisodes.forEach((e) => next.add(e.id));
      setSelectedIds(Array.from(next));
    }
  };

  const resetBulkDrafts = () => {
    setBulkVisibility('');
    setBulkStatus('');
    setBulkCategoryId('__keep__');
    setBulkPermissionAction('');
  };

  const clearSelection = () => {
    setSelectedIds([]);
    resetBulkDrafts();
  };

  const selectableEpisodeIds = useMemo(
    () => filteredEpisodes.map((ep) => ep.id),
    [filteredEpisodes]
  );

  const selectedEpisodes = useMemo(
    () => episodes.filter((ep) => selectedIds.includes(ep.id)),
    [episodes, selectedIds]
  );

  const canBulkEdit =
    selectedEpisodes.length > 0 &&
    selectedEpisodes.every((ep) => Boolean(ep.canEdit ?? permissions?.canEditPodcasts));

  const canBulkDelete =
    selectedEpisodes.length > 0 &&
    selectedEpisodes.every((ep) => Boolean(ep.canDelete ?? permissions?.canDeletePodcasts));

  const handleBulkUpdate = async (
    patch: Parameters<typeof updatePodcastEpisodeApi>[1],
    label?: string
  ) => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(
        selectedIds.map((id) => updatePodcastEpisodeApi(id, patch))
      );
      const processedCount = results.filter((r) => r.status === 'fulfilled').length;
      const skippedCount = results.length - processedCount;

      if (processedCount > 0) {
        showToast(
          'success',
          isEn
            ? `${label || 'Updated'} ${processedCount} episode(s)${skippedCount ? `, ${skippedCount} skipped` : ''}.`
            : `${label || 'تغییرات'} برای ${processedCount.toLocaleString('fa-IR')} اپیزود اعمال شد${
                skippedCount ? ` (${skippedCount.toLocaleString('fa-IR')} مورد رد شد)` : ''
              }.`
        );
        clearSelection();
        void loadData();
      } else {
        const firstErr = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        showToast(
          'error',
          firstErr?.reason?.message ||
            (isEn ? 'Bulk update failed for selected episodes.' : 'به‌روزرسانی گروهی اپیزودها انجام نشد.')
        );
      }
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Bulk update failed.' : 'خطا در به‌روزرسانی گروهی'));
    } finally {
      setBulkBusy(false);
    }
  };

  const handleApplyBulkPermission = () => {
    if (!bulkPermissionAction) return;
    const map: Record<
      Exclude<typeof bulkPermissionAction, ''>,
      Parameters<typeof updatePodcastEpisodeApi>[1]
    > = {
      download_on: { allowDownload: true },
      download_off: { allowDownload: false },
      share_on: { allowShare: true },
      share_off: { allowShare: false },
    };
    const patch = map[bulkPermissionAction];
    if (patch) {
      void handleBulkUpdate(
        patch,
        isEn ? 'Permissions updated for' : 'مجوزهای تعامل'
      );
    }
  };

  const movableCategories = useMemo(() => {
    if (!permissions) return [];
    if (permissions.isSuperAdmin) return orderedCategories;
    const allowedSet = new Set(permissions.effectiveAllowedCategoryIds || []);
    const ownedSet = new Set(permissions.ownedCategoryIds || []);
    return orderedCategories.filter(({ category: c }) => {
      if (ownedSet.has(c.id)) return true;
      if (c.canUpload) return true;
      const inScope = permissions.categoryScope === 'all' || allowedSet.has(c.id);
      return Boolean((permissions.canUploadPodcasts || permissions.canEditPodcasts) && inScope);
    });
  }, [orderedCategories, permissions]);

  const stats = useMemo(() => {
    const totalPlays = episodes.reduce((s, e) => s + (e.playsCount || 0), 0);
    const totalLikes = episodes.reduce((s, e) => s + (e.likesCount || 0), 0);
    const totalDur = episodes.reduce((s, e) => s + (e.durationSeconds || 0), 0);
    return {
      count: episodes.length,
      channels: categories.length,
      totalPlays,
      totalLikes,
      totalDur,
    };
  }, [episodes, categories.length]);

  const handleCopyLink = async (id: string) => {
    const url = `${window.location.origin}/?podcast=${encodeURIComponent(id)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('success', isEn ? 'Podcast share link copied.' : 'لینک اشتراک‌گذاری پادکست کپی شد.');
    } catch {
      showToast('error', isEn ? 'Could not copy link.' : 'خطا در کپی لینک.');
    }
  };

  const handleOpenPublicPodcastLink = (id: string) => {
    const url = new URL(window.location.origin + '/');
    url.searchParams.set('podcast', id);
    window.location.assign(url.toString());
  };

  const canDownloadEpisode = (ep: PodcastEpisodeDto) =>
    ep.allowDownload !== false || Boolean(permissions?.isSuperAdmin);

  const handleDownloadEpisode = (ep: PodcastEpisodeDto) => {
    if (!ep.downloadUrl) {
      showToast('error', isEn ? 'Download link is unavailable.' : 'لینک دانلود در دسترس نیست.');
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = ep.downloadUrl;
    anchor.download = ep.originalFilename || `${ep.title}.${ep.extension || 'mp3'}`;
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const triggerReplaceCover = (id: string) => {
    quickCoverTargetIdRef.current = id;
    if (quickCoverInputRef.current) {
      quickCoverInputRef.current.value = '';
      quickCoverInputRef.current.click();
    }
  };

  const handleReplaceEpisodeCover = async (id: string, file: File) => {
    try {
      const dataUrl = await readCoverFile(file);
      await uploadPodcastCover(id, dataUrl);
      showToast('success', isEn ? 'Podcast cover updated.' : 'کاور پادکست با موفقیت به‌روزرسانی شد.');
      void loadData();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to update cover.' : 'خطا در تغییر کاور پادکست'));
    }
  };

  const handleToggleHomeFeatured = async (ep: PodcastEpisodeDto) => {
    const nextVal = !ep.featured;
    try {
      await updatePodcastEpisodeApi(ep.id, { featured: nextVal });
      showToast(
        'success',
        nextVal
          ? isEn
            ? 'Episode is now featured on the homepage.'
            : 'پادکست به‌عنوان ویژه صفحه اصلی انتخاب شد.'
          : isEn
          ? 'Removed from homepage featured.'
          : 'پادکست از لیست ویژه صفحه اصلی خارج شد.'
      );
      void loadData();
    } catch (err: any) {
      showToast(
        'error',
        err?.message || (isEn ? 'Failed to update featured status.' : 'خطا در تغییر وضعیت ویژه صفحه اصلی')
      );
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'episode') {
        await deletePodcastEpisodeApi(deleteTarget.item.id);
        setEpisodes((prev) => prev.filter((x) => x.id !== deleteTarget.item.id));
        setSelectedIds((prev) => prev.filter((x) => x !== deleteTarget.item.id));
        showToast('success', isEn ? 'Episode deleted.' : `قسمت «${deleteTarget.item.title}» حذف شد.`);
      } else if (deleteTarget.type === 'bulk_episodes') {
        const results = await Promise.allSettled(
          deleteTarget.ids.map((id) => deletePodcastEpisodeApi(id))
        );
        const deletedIds: string[] = [];
        results.forEach((r, idx) => {
          if (r.status === 'fulfilled') deletedIds.push(deleteTarget.ids[idx]);
        });
        const skippedCount = deleteTarget.ids.length - deletedIds.length;
        if (deletedIds.length > 0) {
          const delSet = new Set(deletedIds);
          setEpisodes((prev) => prev.filter((x) => !delSet.has(x.id)));
          clearSelection();
          showToast(
            'success',
            isEn
              ? `Deleted ${deletedIds.length} episode(s)${skippedCount ? `, ${skippedCount} skipped` : ''}.`
              : `${deletedIds.length.toLocaleString('fa-IR')} اپیزود با موفقیت حذف شد${
                  skippedCount ? ` (${skippedCount.toLocaleString('fa-IR')} مورد رد شد)` : ''
                }.`
          );
        } else {
          const firstErr = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
          showToast(
            'error',
            firstErr?.reason?.message ||
              (isEn ? 'Failed to delete selected episodes.' : 'حذف اپیزودهای انتخاب‌شده انجام نشد.')
          );
        }
      } else {
        await deletePodcastCategoryApi(deleteTarget.item.id);
        showToast('success', isEn ? 'Category removed.' : `«${deleteTarget.item.name}» حذف شد.`);
        void loadData();
      }
      setDeleteTarget(null);
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Delete failed.' : 'خطا در حذف'));
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveEditEpisode = async () => {
    if (!editingEpisode) return;
    setEditSaving(true);
    try {
      if (editCoverPreview && editCoverPreview.startsWith('data:image/')) {
        await uploadPodcastCover(editingEpisode.id, editCoverPreview);
      }
      await updatePodcastEpisodeApi(editingEpisode.id, {
        title: editingEpisode.title,
        description: editingEpisode.description,
        hostName: editingEpisode.hostName,
        seasonNumber: editingEpisode.seasonNumber,
        episodeNumber: editingEpisode.episodeNumber,
        categoryId: editingEpisode.categoryId,
        tags: editingEpisode.tags,
        status: editingEpisode.status,
        visibility: editingEpisode.visibility,
        featured: editingEpisode.featured,
        categoryFeatured: Boolean(editingEpisode.categoryId && editingEpisode.categoryFeatured),
        allowDownload: editingEpisode.allowDownload,
        allowShare: editingEpisode.allowShare,
      });
      setEditingEpisode(null);
      setEditCoverPreview('');
      showToast('success', isEn ? 'Episode updated.' : 'تغییرات پادکست ذخیره شد.');
      void loadData();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Update failed.' : 'خطا در ویرایش'));
    } finally {
      setEditSaving(false);
    }
  };

  const handleToggleCategoryFeatured = async (ep: PodcastEpisodeDto) => {
    if (!ep.categoryId) {
      showToast('error', isEn ? 'Assign a channel first.' : 'ابتدا یک کانال برای این اپیزود انتخاب کنید.');
      return;
    }
    const nextVal = !ep.categoryFeatured;
    try {
      await updatePodcastEpisodeApi(ep.id, { categoryFeatured: nextVal });
      showToast(
        'success',
        nextVal
          ? isEn
            ? `Featured in "${ep.categoryName || 'channel'}".`
            : `به‌عنوان اپیزود برگزیده «${ep.categoryName || 'کانال'}» انتخاب شد.`
          : isEn
          ? 'Removed from channel featured.'
          : `از حالت برگزیده «${ep.categoryName || 'کانال'}» خارج شد.`
      );
      void loadData();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to update featured status.' : 'خطا در تغییر وضعیت برگزیده کانال'));
    }
  };

  const buildEpisodeActionItems = (ep: PodcastEpisodeDto, breadcrumb: string): ActionMenuItem[] => {
    const isActive = currentEpisode?.id === ep.id;
    const canEdit = Boolean(ep.canEdit ?? permissions?.canEditPodcasts);
    const canDelete = Boolean(ep.canDelete ?? permissions?.canDeletePodcasts);
    const canSetChannelFeatured = Boolean(
      ep.categoryId &&
        (permissions?.isSuperAdmin || permissions?.canManageCategories || canEdit)
    );
    return [
      {
        id: 'play',
        label:
          isActive && isPlaying
            ? isEn
              ? 'Pause Podcast'
              : 'توقف پخش'
            : isEn
            ? 'Play Podcast'
            : 'پخش پادکست',
        icon: isActive && isPlaying ? Pause : Play,
        onClick: () =>
          isActive
            ? togglePlay()
            : playEpisode(ep, filteredEpisodes, false, breadcrumb),
      },
      {
        id: 'open-player',
        label: isEn ? 'Open Full Player' : 'پخش تمام‌صفحه',
        icon: Maximize2,
        onClick: () => playEpisode(ep, filteredEpisodes, true, breadcrumb),
      },
      {
        id: 'download',
        label: isEn ? 'Download Audio' : 'دانلود فایل صوتی',
        icon: Download,
        hidden: !canDownloadEpisode(ep),
        onClick: () => handleDownloadEpisode(ep),
      },
      {
        id: 'toggle-home-featured',
        label: ep.featured
          ? isEn
            ? 'Unfeature from Home'
            : 'حذف از ویژه صفحه اصلی'
          : isEn
          ? 'Feature on Home'
          : 'ویژه در صفحه اصلی',
        icon: Star,
        dividerBefore: true,
        hidden: !permissions?.canFeatureHome,
        onClick: () => void handleToggleHomeFeatured(ep),
      },
      {
        id: 'toggle-cat-featured',
        label: ep.categoryFeatured
          ? isEn
            ? 'Unfeature in Channel'
            : 'حذف از ویژه کانال'
          : isEn
          ? 'Feature in Channel'
          : 'ویژه در کانال',
        icon: Sparkles,
        hidden: !canSetChannelFeatured,
        onClick: () => void handleToggleCategoryFeatured(ep),
      },
      {
        id: 'copy-share',
        label: isEn ? 'Copy Share Link' : 'کپی لینک اشتراک‌گذاری',
        icon: Share2,
        dividerBefore: true,
        hidden: ep.allowShare === false,
        onClick: () => void handleCopyLink(ep.id),
      },
      {
        id: 'open-public',
        label: isEn ? 'Open Public Podcast Link' : 'باز کردن در صفحه عمومی',
        icon: Link2,
        hidden: ep.allowShare === false,
        onClick: () => handleOpenPublicPodcastLink(ep.id),
      },
      {
        id: 'cover',
        label: isEn ? 'Replace Cover' : 'تغییر کاور',
        icon: ImagePlus,
        dividerBefore: true,
        hidden: !canEdit,
        onClick: () => triggerReplaceCover(ep.id),
      },
      {
        id: 'edit',
        label: isEn ? 'Edit Details' : 'ویرایش مشخصات',
        icon: Pencil,
        hidden: !canEdit,
        onClick: () => {
          setEditingEpisode({ ...ep });
          setEditCoverPreview(ep.coverUrl || '');
        },
      },
      {
        id: 'delete',
        label: isEn ? 'Delete Permanently' : 'حذف دائمی',
        icon: Trash2,
        danger: true,
        dividerBefore: true,
        hidden: !canDelete,
        onClick: () => setDeleteTarget({ type: 'episode', item: ep }),
      },
    ];
  };

  const handleSaveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelModal || !channelModal.name.trim()) return;
    setChannelSaving(true);
    try {
      if (channelModal.mode === 'create') {
        await createPodcastCategoryApi({
          name: channelModal.name.trim(),
          description: channelModal.description.trim(),
          ownerDepartment: channelModal.ownerDepartment.trim(),
          parentId: channelModal.parentId || null,
          visibility: channelModal.visibility,
          coverDataUrl: channelModal.coverDataUrl || undefined,
        });
        showToast(
          'success',
          channelModal.parentId
            ? isEn ? 'Sub-category created.' : 'زیردسته پادکست ایجاد شد.'
            : isEn ? 'Channel created.' : 'کانال پادکست ایجاد شد.'
        );
      } else if (channelModal.id) {
        await updatePodcastCategoryApi(channelModal.id, {
          name: channelModal.name.trim(),
          description: channelModal.description.trim(),
          ownerDepartment: channelModal.ownerDepartment.trim(),
          parentId: channelModal.parentId || null,
          visibility: channelModal.visibility,
          coverDataUrl: channelModal.coverDataUrl || undefined,
        });
        showToast('success', isEn ? 'Channel updated.' : 'تغییرات کانال ذخیره شد.');
      }
      setChannelModal(null);
      void loadData();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to save channel.' : 'خطا در ذخیره کانال'));
    } finally {
      setChannelSaving(false);
    }
  };

  const surfaceCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#0e121a] border-white/10 text-slate-100';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-rose-500'
    : 'bg-slate-950/70 border-white/10 text-white focus:border-rose-500';
  const mutedCls = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-5 max-w-7xl mx-auto px-2 sm:px-4 py-3 pb-28 animate-fadeIn">
      <AppToast toast={toast} onDismiss={() => setToast(null)} isLightMode={isLightMode} isRtl={isRtl} />

      {/* Header Card */}
      <div
        className={`flex flex-col gap-3 p-4 sm:p-5 rounded-2xl border shadow-xl backdrop-blur-xl ${
          isLightMode
            ? 'bg-gradient-to-r from-white via-rose-50/70 to-fuchsia-50/50 border-slate-200'
            : 'bg-gradient-to-r from-slate-900/90 via-rose-950/35 to-slate-900/90 border-white/10'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-3 rounded-2xl bg-gradient-to-tr from-rose-600 to-fuchsia-600 text-white shadow-lg shadow-rose-600/30 border border-white/20 shrink-0">
              <Headphones className="w-6 h-6 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className={`text-base sm:text-lg font-bold tracking-tight ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                {isEn ? 'Corporate Podcasts' : 'مدیریت پادکست‌های سازمانی'}
              </h1>
              <p className={`text-xs mt-1 max-w-2xl leading-relaxed ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn
                  ? 'Upload audio episodes with cover artwork, manage show channels, control access permissions, and listen with the wavy player.'
                  : 'آپلود اپیزودهای صوتی با کاور اختصاصی، مدیریت کانال‌ها و کنترل دسترسی کاربران به پادکست‌های سازمان.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenPublicGallery && (
              <button
                type="button"
                onClick={onOpenPublicGallery}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                  isLightMode ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50' : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{isEn ? 'Public Portal' : 'صفحه عمومی'}</span>
              </button>
            )}
            {onNavigateToSettings && permissions?.canManageSettings && (
              <button
                type="button"
                onClick={onNavigateToSettings}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                  isLightMode ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50' : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{isEn ? 'Podcast Settings' : 'تنظیمات پادکست'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadData();
                loadLiveMeta();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                isLightMode ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50' : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
              title={isEn ? 'Refresh' : 'بروزرسانی'}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isEn ? 'Refresh' : 'بروزرسانی'}</span>
            </button>
            {canGoLivePodcast && (
              <button
                type="button"
                onClick={() => {
                  setScheduledPodcastToStart(null);
                  setGoLivePodcastOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-600/25 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                <span>{isEn ? 'Go Live' : 'پخش زنده'}</span>
              </button>
            )}
            {(permissions?.isSuperAdmin || permissions?.canUploadPodcasts || (permissions?.ownedCategoryIds && permissions.ownedCategoryIds.length > 0)) && (
              <button
                type="button"
                onClick={() => openUploadForCategory(categoryFilter !== 'all' ? categoryFilter : undefined)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-rose-600 to-fuchsia-600 hover:brightness-110 text-white shadow-lg shadow-rose-600/25 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isEn ? 'Upload Episode' : 'آپلود پادکست'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics Row */}
        <div className={`grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t ${isLightMode ? 'border-slate-200/80' : 'border-white/10'}`}>
          <div>
            <div className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isEn ? 'Episodes' : 'تعداد اپیزودها'}
            </div>
            <div className={`text-lg font-extrabold tabular-nums mt-0.5 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
              {stats.count.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isEn ? 'Channels' : 'کانال‌ها و برنامه‌ها'}
            </div>
            <div className={`text-lg font-extrabold tabular-nums mt-0.5 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
              {stats.channels.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isEn ? 'Total Plays' : 'مجموع پخش‌ها'}
            </div>
            <div className={`text-lg font-extrabold tabular-nums mt-0.5 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
              {stats.totalPlays.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {isEn ? 'Total Audio' : 'مجموع مدت صوت'}
            </div>
            <div className={`text-lg font-extrabold tabular-nums font-mono mt-0.5 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
              <span dir="ltr" className="inline-block">{formatAudioTime(stats.totalDur)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className={`inline-flex p-1 rounded-xl border ${isLightMode ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'}`}>
          <button
            type="button"
            onClick={() => setActiveSubTab('episodes')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeSubTab === 'episodes'
                ? isLightMode
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'bg-white/15 text-white'
                : mutedCls
            }`}
          >
            {isEn ? `Episodes (${episodes.length})` : `اپیزودها (${episodes.length})`}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('channels')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeSubTab === 'channels'
                ? isLightMode
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'bg-white/15 text-white'
                : mutedCls
            }`}
          >
            {isEn ? `Channels (${categories.length})` : `کانال‌ها (${categories.length})`}
          </button>
          {canViewLivePodcastTab && (
            <button
              type="button"
              onClick={() => setActiveSubTab('live')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeSubTab === 'live'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : mutedCls
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${livePodcastActiveCount > 0 ? 'animate-pulse' : ''}`} />
              <span>{isEn ? 'Live Broadcasts' : 'پخش‌های زنده'}</span>
              {livePodcastActiveCount > 0 && (
                <span className="relative flex h-2 w-2 ms-0.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-85" />
                  <span className={`relative inline-flex rounded-full h-2 w-2 ${activeSubTab === 'live' ? 'bg-white' : 'bg-violet-500'}`} />
                </span>
              )}
            </button>
          )}
        </div>

        {activeSubTab === 'channels' && (permissions?.isSuperAdmin || permissions?.canManageCategories || permissions?.canCreateCategories) && (
          <button
            type="button"
            onClick={() =>
              setChannelModal({
                mode: 'create',
                name: '',
                description: '',
                ownerDepartment: '',
                parentId: null,
                visibility: 'public',
                coverDataUrl: '',
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isEn ? 'New Channel' : 'کانال جدید'}</span>
          </button>
        )}
      </div>

      {/* Live Broadcasts Tab */}
      {activeSubTab === 'live' && (
        <LiveManagementTab
          kind="podcast"
          isLightMode={isLightMode}
          isRtl={isRtl}
          isEn={isEn}
          canGoLive={canGoLivePodcast}
          refreshSignal={liveRefreshSignal}
          onOpenGoLive={(scheduled) => {
            setScheduledPodcastToStart(scheduled || null);
            setGoLivePodcastOpen(true);
          }}
          onNotify={showToast}
          onStatsChange={handleLiveStatsChange}
        />
      )}

      {/* Episodes Tab */}
      {activeSubTab === 'episodes' && (
        <div className="space-y-4">
          {/* Search, Filters, Sort & View Mode Toolbar */}
          <div className={`rounded-2xl border p-3 flex flex-wrap items-center gap-2 ${surfaceCls}`}>
            <div className="relative flex-1 min-w-[200px]">
              <Search className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 ${mutedCls}`} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isEn ? 'Search episodes, hosts, channels...' : 'جستجو در عنوان، گوینده یا کانال...'}
                className={`w-full ps-9 pe-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={`px-3 py-2 rounded-xl border text-xs outline-none cursor-pointer ${inputCls}`}
            >
              <option value="all">{isEn ? 'All Channels' : 'همه کانال‌ها و زیردسته‌ها'}</option>
              {orderedCategories.map(({ category: c, depth }) => (
                <option key={c.id} value={c.id}>
                  {formatPodcastCategoryOptionLabel(c.name, depth)}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className={`px-3 py-2 rounded-xl border text-xs outline-none cursor-pointer ${inputCls}`}
            >
              <option value="all">{isEn ? 'All Status' : 'همه وضعیت‌ها'}</option>
              <option value="published">{isEn ? 'Published' : 'منتشر شده'}</option>
              <option value="draft">{isEn ? 'Draft' : 'پیش‌نویس'}</option>
            </select>

            <select
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value as any)}
              className={`px-3 py-2 rounded-xl border text-xs outline-none cursor-pointer ${inputCls}`}
            >
              <option value="all">{isEn ? 'All Visibility' : 'همه دسترسی‌ها'}</option>
              <option value="public">{isEn ? 'Public' : 'عمومی'}</option>
              <option value="internal">{isEn ? 'Internal' : 'داخلی'}</option>
              <option value="private">{isEn ? 'Private' : 'خصوصی'}</option>
            </select>

            <select
              value={featuredFilter}
              onChange={(e) => setFeaturedFilter(e.target.value as any)}
              className={`px-3 py-2 rounded-xl border text-xs outline-none cursor-pointer ${inputCls}`}
            >
              <option value="all">{isEn ? 'All Featured' : 'همه برگزیده‌ها'}</option>
              <option value="home">{isEn ? 'Homepage Featured' : 'ویژه صفحه اصلی'}</option>
              <option value="channel">{isEn ? 'Channel Featured' : 'برگزیده کانال'}</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className={`px-3 py-2 rounded-xl border text-xs outline-none cursor-pointer ${inputCls}`}
            >
              <option value="newest">{isEn ? 'Newest' : 'جدیدترین'}</option>
              <option value="popular">{isEn ? 'Most Played' : 'پربازدیدترین'}</option>
              <option value="likes">{isEn ? 'Most Liked' : 'محبوب‌ترین'}</option>
              <option value="duration">{isEn ? 'Longest' : 'طولانی‌ترین'}</option>
              <option value="title">{isEn ? 'Title' : 'عنوان'}</option>
            </select>

            {/* View Switcher */}
            <div
              className={`inline-flex p-0.5 rounded-xl border shrink-0 ${
                isLightMode ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'
              }`}
            >
              <button
                type="button"
                onClick={() => setViewMode('table')}
                title={isEn ? 'Table view' : 'نمای جدولی'}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  viewMode === 'table'
                    ? isLightMode ? 'bg-white shadow-xs text-slate-900' : 'bg-white/15 text-white'
                    : mutedCls
                }`}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title={isEn ? 'Card view' : 'نمای کارتی'}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  viewMode === 'grid'
                    ? isLightMode ? 'bg-white shadow-xs text-slate-900' : 'bg-white/15 text-white'
                    : mutedCls
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Bulk Action Bar */}
          {selectedIds.length > 0 && (
            <div
              className={`rounded-2xl border p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-3 ${
                isLightMode
                  ? 'bg-rose-50/90 border-rose-200 text-slate-900'
                  : 'bg-rose-950/35 border-rose-500/40 text-slate-100'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
                <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white tabular-nums">
                  {selectedIds.length.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
                </span>
                <span>{isEn ? 'episode(s) selected' : 'اپیزود انتخاب شده'}</span>
                {selectableEpisodeIds.length > paginatedEpisodes.length &&
                  selectedIds.length < selectableEpisodeIds.length && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds(selectableEpisodeIds)}
                      className="text-xs font-medium text-rose-500 hover:underline cursor-pointer"
                    >
                      {isEn
                        ? `Select all ${selectableEpisodeIds.length}`
                        : `انتخاب همه ${selectableEpisodeIds.length.toLocaleString('fa-IR')} مورد`}
                    </button>
                  )}
                <button
                  type="button"
                  onClick={clearSelection}
                  className="text-xs font-normal underline opacity-80 hover:opacity-100 cursor-pointer"
                >
                  {isEn ? 'Clear' : 'لغو انتخاب'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {canBulkEdit && (
                  <>
                    {/* Visibility bulk apply */}
                    <div className="flex items-center gap-1">
                      <select
                        value={bulkVisibility}
                        onChange={(e) => setBulkVisibility(e.target.value as any)}
                        aria-label={isEn ? 'Bulk visibility' : 'تغییر گروهی سطح نمایش'}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                      >
                        <option value="">{isEn ? 'Visibility...' : 'تغییر سطح نمایش...'}</option>
                        <option value="public">{isEn ? 'Public' : 'عمومی'}</option>
                        <option value="internal">{isEn ? 'Internal' : 'داخلی'}</option>
                        <option value="private">{isEn ? 'Only Me' : 'فقط خودم'}</option>
                      </select>
                      {bulkVisibility && (
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() =>
                            void handleBulkUpdate(
                              { visibility: bulkVisibility },
                              isEn ? 'Visibility updated for' : 'سطح نمایش'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer disabled:opacity-50"
                        >
                          {isEn ? 'Apply' : 'اعمال'}
                        </button>
                      )}
                    </div>

                    {/* Status bulk apply */}
                    <div className="flex items-center gap-1">
                      <select
                        value={bulkStatus}
                        onChange={(e) => setBulkStatus(e.target.value as any)}
                        aria-label={isEn ? 'Bulk status' : 'تغییر گروهی وضعیت'}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                      >
                        <option value="">{isEn ? 'Status...' : 'تغییر وضعیت...'}</option>
                        <option value="published">{isEn ? 'Published' : 'منتشرشده'}</option>
                        <option value="draft">{isEn ? 'Draft' : 'پیش‌نویس'}</option>
                      </select>
                      {bulkStatus && (
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() =>
                            void handleBulkUpdate(
                              { status: bulkStatus },
                              isEn ? 'Status updated for' : 'وضعیت انتشار'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer disabled:opacity-50"
                        >
                          {isEn ? 'Apply' : 'اعمال'}
                        </button>
                      )}
                    </div>

                    {/* Move channel / category bulk apply */}
                    <div className="flex items-center gap-1">
                      <select
                        value={bulkCategoryId}
                        onChange={(e) => setBulkCategoryId(e.target.value)}
                        aria-label={isEn ? 'Move to channel' : 'انتقال گروهی به کانال'}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs outline-none max-w-[180px] ${inputCls}`}
                      >
                        <option value="__keep__">{isEn ? 'Move to...' : 'انتقال به کانال...'}</option>
                        {permissions?.isSuperAdmin && (
                          <option value="">{isEn ? 'General (No channel)' : 'عمومی (بدون کانال)'}</option>
                        )}
                        {movableCategories.map(({ category: c, depth }) => (
                          <option key={c.id} value={c.id}>
                            {formatPodcastCategoryOptionLabel(c.name, depth)}
                          </option>
                        ))}
                      </select>
                      {bulkCategoryId !== '__keep__' && (
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() =>
                            void handleBulkUpdate(
                              { categoryId: bulkCategoryId || null },
                              isEn ? 'Moved' : 'انتقال کانال'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer disabled:opacity-50"
                        >
                          {isEn ? 'Move' : 'انتقال'}
                        </button>
                      )}
                    </div>

                    {/* Interaction permissions bulk apply */}
                    <div className="flex items-center gap-1">
                      <select
                        value={bulkPermissionAction}
                        onChange={(e) => setBulkPermissionAction(e.target.value as any)}
                        aria-label={isEn ? 'Bulk permissions' : 'مجوزهای تعامل گروهی'}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                      >
                        <option value="">{isEn ? 'Permissions...' : 'مجوزهای تعامل...'}</option>
                        <option value="download_on">{isEn ? 'Enable Download' : 'فعال کردن دانلود'}</option>
                        <option value="download_off">{isEn ? 'Disable Download' : 'غیرفعال کردن دانلود'}</option>
                        <option value="share_on">{isEn ? 'Enable Share' : 'فعال کردن اشتراک‌گذاری'}</option>
                        <option value="share_off">{isEn ? 'Disable Share' : 'غیرفعال کردن اشتراک‌گذاری'}</option>
                      </select>
                      {bulkPermissionAction && (
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={handleApplyBulkPermission}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer disabled:opacity-50"
                        >
                          {isEn ? 'Apply' : 'اعمال'}
                        </button>
                      )}
                    </div>
                  </>
                )}

                {canBulkEdit && permissions?.canFeatureHome && (
                  <>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        void handleBulkUpdate(
                          { featured: true },
                          isEn ? 'Featured on home for' : 'نشان ویژه صفحه اصلی'
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer disabled:opacity-50 ${
                        isLightMode
                          ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                          : 'bg-amber-500/15 border-amber-500/40 text-amber-200 hover:bg-amber-500/25'
                      }`}
                    >
                      <Star className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Feature Home' : 'ویژه صفحه اصلی'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        void handleBulkUpdate(
                          { featured: false },
                          isEn ? 'Unfeatured' : 'حذف ویژه صفحه اصلی'
                        )
                      }
                      className={`px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer disabled:opacity-50 ${
                        isLightMode ? 'bg-white border-slate-300 text-slate-700' : 'bg-white/5 border-white/15 text-slate-200'
                      }`}
                    >
                      {isEn ? 'Unfeature' : 'حذف ویژه'}
                    </button>
                  </>
                )}

                {canBulkDelete && (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setDeleteTarget({ type: 'bulk_episodes', ids: [...selectedIds] })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer disabled:opacity-50"
                  >
                    {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    <span>{isEn ? 'Delete' : 'حذف'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {loading ? (
            <div className={`rounded-2xl border p-12 flex items-center justify-center gap-2 text-xs ${surfaceCls}`}>
              <Loader2 className="w-5 h-5 animate-spin text-rose-500" />
              <span>{isEn ? 'Loading podcasts...' : 'در حال بارگذاری پادکست‌ها...'}</span>
            </div>
          ) : filteredEpisodes.length === 0 ? (
            <div className={`rounded-2xl border p-12 text-center space-y-3 ${surfaceCls}`}>
              <Headphones className={`w-10 h-10 mx-auto ${mutedCls}`} />
              <div className="text-sm font-bold">
                {isEn ? 'No podcast episodes match' : 'اپیزودی با این فیلترها یافت نشد'}
              </div>
              <p className={`text-xs ${mutedCls}`}>
                {isEn
                  ? 'Upload an audio episode or adjust your search and filters.'
                  : 'فیلترها را تغییر دهید یا اولین فایل صوتی را همراه با کاور آپلود کنید.'}
              </p>
              {(permissions?.isSuperAdmin || permissions?.canUploadPodcasts || (permissions?.ownedCategoryIds && permissions.ownedCategoryIds.length > 0)) && episodes.length === 0 && (
                <button
                  type="button"
                  onClick={() => openUploadForCategory(categoryFilter !== 'all' ? categoryFilter : undefined)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Upload First Episode' : 'آپلود اولین پادکست'}</span>
                </button>
              )}
            </div>
          ) : viewMode === 'table' ? (
            <div className={`rounded-2xl border overflow-hidden ${surfaceCls}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead
                    className={`border-b text-[11px] font-semibold ${
                      isLightMode ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-white/[0.03] border-white/10 text-zinc-400'
                    }`}
                  >
                    <tr>
                      <th className="w-10 px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={allPageSelected}
                          onChange={toggleSelectPage}
                          className="cursor-pointer accent-rose-500"
                        />
                      </th>
                      <th className="px-3 py-3 text-start min-w-[260px]">{isEn ? 'Episode' : 'اپیزود'}</th>
                      <th className="px-3 py-3 text-start min-w-[140px]">{isEn ? 'Channel' : 'کانال / زیردسته'}</th>
                      <th className="px-3 py-3 text-center whitespace-nowrap">{isEn ? 'Duration' : 'مدت / فرمت'}</th>
                      <th className="px-3 py-3 text-center whitespace-nowrap">{isEn ? 'Status' : 'وضعیت'}</th>
                      <th className="px-3 py-3 text-center whitespace-nowrap">{isEn ? 'Stats' : 'آمار'}</th>
                      <th className="px-3 py-3 text-end min-w-[165px]">{isEn ? 'Actions' : 'عملیات'}</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isLightMode ? 'divide-slate-200/80' : 'divide-white/5'}`}>
                    {paginatedEpisodes.map((ep) => {
                      const isActive = currentEpisode?.id === ep.id;
                      const isSelected = selectedIds.includes(ep.id);
                      const breadcrumb =
                        getPodcastCategoryBreadcrumb(ep.categoryId, categories) ||
                        ep.categoryName ||
                        (isEn ? 'General' : 'عمومی');
                      return (
                        <tr
                          key={ep.id}
                          className={`transition ${
                            isSelected
                              ? isLightMode ? 'bg-rose-50/70' : 'bg-rose-500/10'
                              : isActive
                              ? isLightMode ? 'bg-rose-50/40' : 'bg-rose-500/[0.06]'
                              : isLightMode ? 'hover:bg-slate-50/80' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <td className="px-3 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectEpisode(ep.id)}
                              className="cursor-pointer accent-rose-500"
                            />
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  isActive
                                    ? togglePlay()
                                    : playEpisode(ep, filteredEpisodes, false, breadcrumb)
                                }
                                className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 cursor-pointer group shadow-sm"
                              >
                                <PodcastCoverArt
                                  src={ep.coverUrl}
                                  title={ep.title}
                                  categoryName={ep.categoryName}
                                  className="w-full h-full"
                                  roundedClass="rounded-xl"
                                  iconClassName="w-5 h-5"
                                />
                                <div
                                  className={`absolute inset-0 bg-black/45 flex items-center justify-center transition ${
                                    isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                  }`}
                                >
                                  {isActive && isPlaying ? (
                                    <Pause className="w-4 h-4 text-white fill-current" />
                                  ) : (
                                    <Play className="w-4 h-4 text-white fill-current ms-0.5" />
                                  )}
                                </div>
                              </button>
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {ep.featured && (
                                    <span
                                      title={isEn ? 'Featured on homepage' : 'برگزیده صفحه اصلی'}
                                      className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-amber-500/15 text-amber-500 shrink-0"
                                    >
                                      <Sparkles className="w-2.5 h-2.5" />
                                    </span>
                                  )}
                                  {ep.categoryFeatured && (
                                    <span
                                      title={isEn ? 'Featured in channel' : 'برگزیده کانال'}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-500 text-[9px] font-semibold shrink-0"
                                    >
                                      <Star className="w-2.5 h-2.5 fill-current" />
                                      <span>{isEn ? 'Channel' : 'برگزیده کانال'}</span>
                                    </span>
                                  )}
                                  <span className="font-bold truncate max-w-[240px]">{ep.title}</span>
                                </div>
                                <div className={`text-[10px] truncate ${mutedCls}`}>
                                  {ep.hostName || ep.uploadedByName || '—'}
                                  {ep.episodeNumber ? ` · ${isEn ? `Ep ${ep.episodeNumber}` : `قسمت ${ep.episodeNumber}`}` : ''}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className={`truncate block max-w-[180px] ${mutedCls}`} title={breadcrumb}>
                              {breadcrumb}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <div className="font-mono tabular-nums font-medium">{formatAudioTime(ep.durationSeconds)}</div>
                            <div className={`text-[10px] uppercase ${mutedCls}`}>{ep.extension || 'mp3'}</div>
                          </td>
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <div className="inline-flex flex-col items-center gap-1">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  ep.status === 'published'
                                    ? 'bg-emerald-500/15 text-emerald-500'
                                    : 'bg-amber-500/15 text-amber-500'
                                }`}
                              >
                                {ep.status === 'draft' ? (isEn ? 'Draft' : 'پیش‌نویس') : isEn ? 'Published' : 'منتشر شده'}
                              </span>
                              <span className={`text-[10px] ${mutedCls}`}>
                                {ep.visibility === 'internal'
                                  ? isEn ? 'Internal' : 'داخلی'
                                  : ep.visibility === 'private'
                                  ? isEn ? 'Private' : 'خصوصی'
                                  : isEn ? 'Public' : 'عمومی'}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <div className={`inline-flex items-center gap-2.5 tabular-nums text-[11px] ${mutedCls}`}>
                              <span title={isEn ? 'Plays' : 'پخش'}>▶ {ep.playsCount}</span>
                              <span title={isEn ? 'Likes' : 'لایک'}>♥ {ep.likesCount}</span>
                              <span title={isEn ? 'Downloads' : 'دانلود'}>↓ {ep.downloadsCount}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-end whitespace-nowrap">
                            <ActionMenuPortal
                              isLightMode={isLightMode}
                              isRtl={isRtl}
                              ariaLabel={isEn ? 'Podcast actions' : 'عملیات پادکست'}
                              items={buildEpisodeActionItems(ep, breadcrumb)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {paginatedEpisodes.map((ep) => {
                const isActive = currentEpisode?.id === ep.id;
                const isSelected = selectedIds.includes(ep.id);
                return (
                  <div
                    key={ep.id}
                    className={`rounded-2xl border p-3.5 flex items-center gap-3.5 transition ${surfaceCls} ${
                      isActive ? 'ring-2 ring-rose-500/50' : isSelected ? 'ring-2 ring-rose-400/40' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectEpisode(ep.id)}
                      className="cursor-pointer accent-rose-500 shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        isActive
                          ? togglePlay()
                          : playEpisode(
                              ep,
                              filteredEpisodes,
                              false,
                              categoryFilter !== 'all'
                                ? getPodcastCategoryBreadcrumb(categoryFilter, categories)
                                : getPodcastCategoryBreadcrumb(ep.categoryId, categories) || ep.categoryName
                            )
                      }
                      className="relative w-16 h-16 rounded-2xl overflow-hidden shrink-0 cursor-pointer group"
                    >
                      <PodcastCoverArt
                        src={ep.coverUrl}
                        title={ep.title}
                        categoryName={ep.categoryName}
                        className="w-full h-full"
                        roundedClass="rounded-2xl"
                        iconClassName="w-6 h-6"
                      />
                      <div
                        className={`absolute inset-0 bg-black/45 flex items-center justify-center transition ${
                          isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isActive && isPlaying ? (
                          <Pause className="w-5 h-5 text-white fill-current" />
                        ) : (
                          <Play className="w-5 h-5 text-white fill-current ms-0.5" />
                        )}
                      </div>
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {ep.featured && (
                          <span
                            title={isEn ? 'Featured on homepage' : 'برگزیده صفحه اصلی'}
                            className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-500/15 text-amber-500 shrink-0"
                          >
                            <Sparkles className="w-3 h-3" />
                          </span>
                        )}
                        {ep.categoryFeatured && (
                          <span
                            title={isEn ? 'Featured in channel' : 'برگزیده در کانال'}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-500 text-[10px] font-semibold shrink-0"
                          >
                            <Star className="w-2.5 h-2.5 fill-current" />
                            <span>{isEn ? 'Channel' : 'برگزیده کانال'}</span>
                          </span>
                        )}
                        <h3 className="text-sm font-bold truncate">{ep.title}</h3>
                      </div>
                      <div className={`text-[11px] flex flex-wrap items-center gap-1.5 ${mutedCls}`}>
                        <span>
                          {getPodcastCategoryBreadcrumb(ep.categoryId, categories) ||
                            ep.categoryName ||
                            (isEn ? 'General' : 'عمومی')}
                        </span>
                        {ep.hostName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{ep.hostName}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatAudioTime(ep.durationSeconds)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{ep.status === 'draft' ? (isEn ? 'Draft' : 'پیش‌نویس') : isEn ? 'Published' : 'منتشر شده'}</span>
                      </div>
                      <div className={`text-[11px] flex items-center gap-3 ${mutedCls}`}>
                        <span>{ep.playsCount} {isEn ? 'plays' : 'پخش'}</span>
                        <span>{ep.likesCount} {isEn ? 'likes' : 'لایک'}</span>
                        <span>{ep.downloadsCount} {isEn ? 'downloads' : 'دانلود'}</span>
                      </div>
                    </div>

                    <div className="shrink-0">
                      <ActionMenuPortal
                        isLightMode={isLightMode}
                        isRtl={isRtl}
                        ariaLabel={isEn ? 'Podcast actions' : 'عملیات پادکست'}
                        items={buildEpisodeActionItems(
                          ep,
                          categoryFilter !== 'all'
                            ? getPodcastCategoryBreadcrumb(categoryFilter, categories)
                            : getPodcastCategoryBreadcrumb(ep.categoryId, categories) || ep.categoryName || ''
                        )}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Shared hidden cover uploader triggered from 3-dot ActionMenuPortal */}
          <input
            ref={quickCoverInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const targetId = quickCoverTargetIdRef.current;
              const file = e.target.files?.[0];
              if (targetId && file) {
                void handleReplaceEpisodeCover(targetId, file);
              }
              quickCoverTargetIdRef.current = null;
              e.target.value = '';
            }}
          />

          {/* Pagination Footer */}
          {filteredEpisodes.length > 0 && (
            <div className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${surfaceCls}`}>
              <div className="flex flex-wrap items-center gap-3">
                <span className={`tabular-nums ${mutedCls}`}>
                  {isEn
                    ? `Showing ${pageStartIndex + 1}–${pageEndIndex} of ${filteredEpisodes.length}`
                    : `نمایش ${pageStartIndex + 1} تا ${pageEndIndex} از ${filteredEpisodes.length} اپیزود`}
                </span>
                <label className="inline-flex items-center gap-1.5">
                  <span className={mutedCls}>{isEn ? 'Per page:' : 'در هر صفحه:'}</span>
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value) || 10)}
                    className={`px-2 py-1 rounded-lg border text-xs outline-none cursor-pointer ${inputCls}`}
                  >
                    {[10, 20, 50, 100].map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${inputCls}`}
                >
                  {isRtl ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                  <span>{isEn ? 'Prev' : 'قبلی'}</span>
                </button>

                {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                  .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                  .reduce<(number | 'ellipsis')[]>((acc, p, idx, arr) => {
                    if (idx > 0 && p - arr[idx - 1] > 1) acc.push('ellipsis');
                    acc.push(p);
                    return acc;
                  }, [])
                  .map((entry, idx) =>
                    entry === 'ellipsis' ? (
                      <span key={`e-${idx}`} className="px-1.5 text-slate-400">
                        …
                      </span>
                    ) : (
                      <button
                        key={entry}
                        type="button"
                        onClick={() => setCurrentPage(entry)}
                        className={`min-w-[30px] h-8 px-2 rounded-lg text-xs font-medium tabular-nums transition cursor-pointer ${
                          entry === safePage
                            ? 'bg-rose-600 text-white'
                            : isLightMode
                            ? 'hover:bg-slate-100 text-slate-700 border border-slate-200'
                            : 'hover:bg-white/10 text-slate-300 border border-white/10'
                        }`}
                      >
                        {entry}
                      </button>
                    )
                  )}

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${inputCls}`}
                >
                  <span>{isEn ? 'Next' : 'بعدی'}</span>
                  {isRtl ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Channels & Sub-categories Tab */}
      {activeSubTab === 'channels' && (
        <div className="space-y-4">
          {rootCategories.map((root) => {
            const directCount = episodes.filter((e) => e.categoryId === root.id).length;
            const branchIds = new Set([root.id, ...getDescendantPodcastCategoryIds(root.id, categories)]);
            const totalBranchCount = episodes.filter((e) => e.categoryId && branchIds.has(e.categoryId)).length;
            const subItems = orderedCategories.filter(
              ({ category: c }) => c.id !== root.id && branchIds.has(c.id)
            );

            return (
              <div key={root.id} className={`rounded-2xl border p-4 sm:p-5 flex flex-col gap-4 ${surfaceCls}`}>
                {/* Root Channel Row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <PodcastCoverArt
                      src={root.coverUrl}
                      title={root.name}
                      categoryName={root.name}
                      className="w-14 h-14 shrink-0"
                      roundedClass="rounded-2xl"
                      iconClassName="w-6 h-6"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <h3 className="text-sm sm:text-base font-bold truncate">{root.name}</h3>
                      <div className={`text-[11px] flex flex-wrap items-center gap-1.5 ${mutedCls}`}>
                        <span>{root.ownerDepartment || (isEn ? 'Organization' : 'سازمان')}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {totalBranchCount} {isEn ? 'episodes total' : 'اپیزود مجموع'}
                          {subItems.length > 0 && ` (${directCount} ${isEn ? 'direct' : 'مستقیم'})`}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{root.visibility === 'internal' ? (isEn ? 'Internal' : 'داخلی') : isEn ? 'Public' : 'عمومی'}</span>
                      </div>
                      {root.description && (
                        <p className={`text-xs leading-relaxed line-clamp-2 pt-0.5 ${mutedCls}`}>{root.description}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {(root.canUpload ?? permissions?.canUploadPodcasts) && (
                      <button
                        type="button"
                        onClick={() => openUploadForCategory(root.id)}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 bg-rose-600/15 text-rose-500 hover:bg-rose-600 hover:text-white transition cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Upload here' : 'آپلود پادکست'}</span>
                      </button>
                    )}
                    {(root.canCreateSubcategory ?? permissions?.canManageCategories) && (
                      <button
                        type="button"
                        onClick={() =>
                          setChannelModal({
                            mode: 'create',
                            name: '',
                            description: '',
                            ownerDepartment: root.ownerDepartment,
                            parentId: root.id,
                            visibility: root.visibility,
                            coverDataUrl: '',
                          })
                        }
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 bg-indigo-600/15 text-indigo-400 hover:bg-indigo-600 hover:text-white transition cursor-pointer"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Sub-category' : 'زیردسته جدید'}</span>
                      </button>
                    )}
                    {(root.canEdit ?? permissions?.canManageCategories) && (
                      <button
                        type="button"
                        onClick={() =>
                          setChannelModal({
                            mode: 'edit',
                            id: root.id,
                            name: root.name,
                            description: root.description,
                            ownerDepartment: root.ownerDepartment,
                            parentId: root.parentId || null,
                            visibility: root.visibility,
                            coverDataUrl: '',
                            existingCoverUrl: root.coverUrl,
                          })
                        }
                        title={isEn ? 'Edit channel' : 'ویرایش کانال'}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                          isLightMode ? 'hover:bg-slate-100 text-slate-700' : 'hover:bg-white/10 text-zinc-200'
                        }`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {(root.canDelete ?? permissions?.canManageCategories) && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ type: 'channel', item: root })}
                        title={isEn ? 'Delete channel' : 'حذف کانال'}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Nested Sub-categories Tree */}
                {subItems.length > 0 && (
                  <div
                    className={`border-t pt-3 space-y-2 ${
                      isLightMode ? 'border-slate-200/80' : 'border-white/10'
                    }`}
                  >
                    <div className={`text-[11px] font-semibold ${mutedCls}`}>
                      {isEn ? `Sub-categories (${subItems.length})` : `دسته‌بندی‌های زیرمجموعه (${subItems.length})`}
                    </div>
                    <div className="space-y-1.5">
                      {subItems.map(({ category: sub, depth }) => {
                        const subEpCount = episodes.filter((e) => e.categoryId === sub.id).length;
                        return (
                          <div
                            key={sub.id}
                            style={{ marginInlineStart: `${Math.min(depth - 1, 3) * 20}px` }}
                            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition ${
                              isLightMode
                                ? 'bg-slate-50/80 border-slate-200/80 hover:bg-slate-100/70'
                                : 'bg-white/[0.025] border-white/10 hover:bg-white/[0.05]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CornerDownLeft className={`w-3.5 h-3.5 shrink-0 ${mutedCls}`} />
                              <PodcastCoverArt
                                src={sub.coverUrl}
                                title={sub.name}
                                categoryName={sub.name}
                                className="w-9 h-9 shrink-0"
                                roundedClass="rounded-xl"
                                iconClassName="w-4 h-4"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">{sub.name}</div>
                                <div className={`text-[10px] flex items-center gap-1.5 ${mutedCls}`}>
                                  <span>{subEpCount} {isEn ? 'episodes' : 'اپیزود'}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{sub.visibility === 'internal' ? (isEn ? 'Internal' : 'داخلی') : isEn ? 'Public' : 'عمومی'}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {(sub.canUpload ?? permissions?.canUploadPodcasts) && (
                                <button
                                  type="button"
                                  onClick={() => openUploadForCategory(sub.id)}
                                  title={isEn ? 'Upload into this sub-category' : 'آپلود پادکست در این دسته‌بندی'}
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 bg-rose-600/15 text-rose-500 hover:bg-rose-600 hover:text-white transition cursor-pointer"
                                >
                                  <Upload className="w-3 h-3" />
                                  <span>{isEn ? 'Upload' : 'آپلود'}</span>
                                </button>
                              )}
                              {(sub.canCreateSubcategory ?? permissions?.canManageCategories) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setChannelModal({
                                      mode: 'create',
                                      name: '',
                                      description: '',
                                      ownerDepartment: sub.ownerDepartment,
                                      parentId: sub.id,
                                      visibility: sub.visibility,
                                      coverDataUrl: '',
                                    })
                                  }
                                  title={isEn ? 'Add child sub-category' : 'افزودن زیردسته'}
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
                                    isLightMode ? 'hover:bg-slate-200 text-indigo-600' : 'hover:bg-white/10 text-indigo-400'
                                  }`}
                                >
                                  <FolderPlus className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {(sub.canEdit ?? permissions?.canManageCategories) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setChannelModal({
                                      mode: 'edit',
                                      id: sub.id,
                                      name: sub.name,
                                      description: sub.description,
                                      ownerDepartment: sub.ownerDepartment,
                                      parentId: sub.parentId || null,
                                      visibility: sub.visibility,
                                      coverDataUrl: '',
                                      existingCoverUrl: sub.coverUrl,
                                    })
                                  }
                                  title={isEn ? 'Edit' : 'ویرایش'}
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
                                    isLightMode ? 'hover:bg-slate-200 text-slate-700' : 'hover:bg-white/10 text-zinc-200'
                                  }`}
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              )}
                              {(sub.canDelete ?? permissions?.canManageCategories) && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget({ type: 'channel', item: sub })}
                                  title={isEn ? 'Delete' : 'حذف'}
                                  className="w-7 h-7 rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {rootCategories.length === 0 && (
            <div className={`rounded-2xl border p-10 text-center text-xs ${surfaceCls} ${mutedCls}`}>
              <FolderOpen className="w-8 h-8 mx-auto mb-2 opacity-60" />
              {isEn ? 'No channels created yet.' : 'هنوز کانالی ایجاد نشده است.'}
            </div>
          )}
        </div>
      )}

      {/* Upload Modal */}
      <PodcastUploadModal
        isOpen={showUpload}
        onClose={() => {
          setShowUpload(false);
          setUploadDefaultCategoryId(undefined);
        }}
        onUploaded={(_ep, count = 1) => {
          showToast(
            'success',
            count > 1
              ? isEn
                ? `${count} podcast episodes uploaded successfully.`
                : `${count.toLocaleString('fa-IR')} اپیزود پادکست با موفقیت آپلود و ثبت شد.`
              : isEn
              ? 'Podcast uploaded successfully.'
              : 'پادکست با موفقیت آپلود و ثبت شد.'
          );
          void loadData();
        }}
        categories={categories}
        defaultCategoryId={uploadDefaultCategoryId}
        permissions={permissions}
        isLightMode={isLightMode}
        isEn={isEn}
        isRtl={isRtl}
      />

      {/* Edit Episode Modal */}
      {editingEpisode && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[240] flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-md"
          onClick={() => !editSaving && setEditingEpisode(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-xl max-h-[90dvh] rounded-3xl border shadow-2xl flex flex-col overflow-hidden ${surfaceCls}`}
          >
            <div className={`px-5 py-4 border-b flex items-center justify-between ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
              <h2 className="text-sm font-bold">{isEn ? 'Edit Podcast Episode' : 'ویرایش اپیزود پادکست'}</h2>
              <button type="button" onClick={() => setEditingEpisode(null)} className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="flex items-center gap-4">
                <div
                  onClick={() => editCoverInputRef.current?.click()}
                  className="relative w-24 h-24 rounded-2xl overflow-hidden shrink-0 cursor-pointer group border border-white/10"
                >
                  <input
                    ref={editCoverInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        setEditCoverPreview(await readCoverFile(f));
                      } catch (err: any) {
                        showToast('error', err?.message || 'خطا');
                      }
                    }}
                  />
                  <PodcastCoverArt src={editCoverPreview} title={editingEpisode.title} categoryName={editingEpisode.categoryName} className="w-full h-full" />
                  <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-[10px] font-semibold">
                    <ImageIcon className="w-5 h-5" />
                  </div>
                </div>
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold block">{isEn ? 'Title' : 'عنوان'}</label>
                  <input
                    type="text"
                    value={editingEpisode.title}
                    onChange={(e) => setEditingEpisode({ ...editingEpisode, title: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold block">{isEn ? 'Host' : 'گوینده'}</label>
                  <input
                    type="text"
                    value={editingEpisode.hostName}
                    onChange={(e) => setEditingEpisode({ ...editingEpisode, hostName: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold block">{isEn ? 'Channel / Sub-category' : 'کانال یا دسته‌بندی'}</label>
                  <select
                    value={editingEpisode.categoryId || ''}
                    onChange={(e) => setEditingEpisode({ ...editingEpisode, categoryId: e.target.value || null })}
                    className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                  >
                    {(permissions?.isSuperAdmin || !editingEpisode.categoryId) && (
                      <option value="">{isEn ? 'General' : 'عمومی'}</option>
                    )}
                    {(permissions?.isSuperAdmin
                      ? orderedCategories
                      : orderedCategories.filter(
                          ({ category: c }) =>
                            c.id === editingEpisode.categoryId ||
                            movableCategories.some((m) => m.category.id === c.id)
                        )
                    ).map(({ category: c, depth }) => (
                      <option key={c.id} value={c.id}>
                        {formatPodcastCategoryOptionLabel(c.name, depth)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold block">{isEn ? 'Status' : 'وضعیت'}</label>
                  <select
                    value={editingEpisode.status}
                    onChange={(e) => setEditingEpisode({ ...editingEpisode, status: e.target.value === 'draft' ? 'draft' : 'published' })}
                    className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                  >
                    <option value="published">{isEn ? 'Published' : 'منتشر شده'}</option>
                    <option value="draft">{isEn ? 'Draft' : 'پیش‌نویس'}</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold block">{isEn ? 'Visibility' : 'دسترسی'}</label>
                  <select
                    value={editingEpisode.visibility}
                    onChange={(e) => setEditingEpisode({ ...editingEpisode, visibility: e.target.value as any })}
                    className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                  >
                    <option value="public">{isEn ? 'Public' : 'عمومی'}</option>
                    <option value="internal">{isEn ? 'Internal' : 'داخلی'}</option>
                    <option value="private">{isEn ? 'Private' : 'خصوصی'}</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold block">{isEn ? 'Description' : 'توضیحات'}</label>
                <textarea
                  rows={3}
                  value={editingEpisode.description}
                  onChange={(e) => setEditingEpisode({ ...editingEpisode, description: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none resize-none ${inputCls}`}
                />
              </div>

              <div className="flex flex-wrap gap-4 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={editingEpisode.allowDownload} onChange={(e) => setEditingEpisode({ ...editingEpisode, allowDownload: e.target.checked })} />
                  <span>{isEn ? 'Allow download' : 'اجازه دانلود'}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={editingEpisode.allowShare} onChange={(e) => setEditingEpisode({ ...editingEpisode, allowShare: e.target.checked })} />
                  <span>{isEn ? 'Allow share' : 'اجازه اشتراک'}</span>
                </label>
                {Boolean(editingEpisode.categoryId) && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingEpisode.categoryFeatured)}
                      onChange={(e) => setEditingEpisode({ ...editingEpisode, categoryFeatured: e.target.checked })}
                    />
                    <span>{isEn ? 'Featured in this channel' : 'برگزیده در کانال خودش'}</span>
                  </label>
                )}
                {permissions?.canFeatureHome && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={editingEpisode.featured} onChange={(e) => setEditingEpisode({ ...editingEpisode, featured: e.target.checked })} />
                    <span>{isEn ? 'Featured' : 'برگزیده صفحه اصلی'}</span>
                  </label>
                )}
              </div>
            </div>
            <div className={`px-5 py-3.5 border-t flex justify-end gap-2 ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
              <button type="button" onClick={() => setEditingEpisode(null)} className={`px-4 py-2 rounded-xl text-xs border cursor-pointer ${isLightMode ? 'border-slate-300' : 'border-white/15'}`}>
                {isEn ? 'Cancel' : 'انصراف'}
              </button>
              <button
                type="button"
                disabled={editSaving}
                onClick={() => void handleSaveEditEpisode()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
              >
                {editSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{isEn ? 'Save' : 'ذخیره'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Channel Create / Edit Modal */}
      {channelModal && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[240] flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-md"
          onClick={() => !channelSaving && setChannelModal(null)}
        >
          <form
            onSubmit={handleSaveChannel}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden ${surfaceCls}`}
          >
            <div className={`px-5 py-4 border-b flex items-center justify-between ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
              <h2 className="text-sm font-bold">
                {channelModal.mode === 'create'
                  ? channelModal.parentId
                    ? isEn ? 'New Sub-category' : 'ایجاد دسته‌بندی زیرمجموعه'
                    : isEn ? 'New Podcast Channel' : 'ایجاد کانال پادکست'
                  : isEn ? 'Edit Channel / Category' : 'ویرایش کانال یا دسته‌بندی'}
              </h2>
              <button type="button" onClick={() => setChannelModal(null)} className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div
                  onClick={() => channelCoverInputRef.current?.click()}
                  className="relative w-20 h-20 rounded-2xl overflow-hidden shrink-0 cursor-pointer border border-dashed border-white/20"
                >
                  <input
                    ref={channelCoverInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const dataUrl = await readCoverFile(f);
                        setChannelModal((p) => (p ? { ...p, coverDataUrl: dataUrl } : p));
                      } catch (err: any) {
                        showToast('error', err?.message || 'خطا');
                      }
                    }}
                  />
                  <PodcastCoverArt
                    src={channelModal.coverDataUrl || channelModal.existingCoverUrl}
                    title={channelModal.name}
                    className="w-full h-full"
                  />
                </div>
                <div className="flex-1 space-y-1">
                  <label className="text-xs font-semibold block">{isEn ? 'Channel Name *' : 'نام کانال *'}</label>
                  <input
                    type="text"
                    required
                    value={channelModal.name}
                    onChange={(e) => setChannelModal({ ...channelModal, name: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold block">{isEn ? 'Parent Channel (optional)' : 'کانال والد (اختیاری - برای ایجاد زیردسته)'}</label>
                <select
                  value={channelModal.parentId || ''}
                  disabled={channelModal.mode === 'edit' && !(permissions?.isSuperAdmin || permissions?.canManageCategories)}
                  onChange={(e) => setChannelModal({ ...channelModal, parentId: e.target.value || null })}
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none disabled:opacity-60 ${inputCls}`}
                >
                  {(permissions?.isSuperAdmin ||
                    permissions?.canManageCategories ||
                    (channelModal.mode === 'create' && Boolean(permissions?.canCreateCategories)) ||
                    (channelModal.mode === 'edit' && !channelModal.parentId)) && (
                    <option value="">{isEn ? 'None (Top-level channel)' : 'ندارد (کانال اصلی)'}</option>
                  )}
                  {orderedCategories
                    .filter(({ category: c }) => {
                      const isGlobal = Boolean(permissions?.isSuperAdmin || permissions?.canManageCategories);
                      if (!isGlobal && !(c.canCreateSubcategory ?? false)) return false;
                      if (!channelModal.id) return true;
                      if (c.id === channelModal.id) return false;
                      const desc = getDescendantPodcastCategoryIds(channelModal.id, categories);
                      return !desc.includes(c.id);
                    })
                    .map(({ category: c, depth }) => (
                      <option key={c.id} value={c.id}>
                        {formatPodcastCategoryOptionLabel(c.name, depth)}
                      </option>
                    ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold block">{isEn ? 'Department' : 'واحد سازمانی'}</label>
                <input
                  type="text"
                  value={channelModal.ownerDepartment}
                  onChange={(e) => setChannelModal({ ...channelModal, ownerDepartment: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold block">{isEn ? 'Visibility' : 'سطح دسترسی'}</label>
                <select
                  value={channelModal.visibility}
                  onChange={(e) => setChannelModal({ ...channelModal, visibility: e.target.value === 'internal' ? 'internal' : 'public' })}
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputCls}`}
                >
                  <option value="public">{isEn ? 'Public' : 'عمومی'}</option>
                  <option value="internal">{isEn ? 'Internal' : 'داخلی'}</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold block">{isEn ? 'Description' : 'توضیحات'}</label>
                <textarea
                  rows={2}
                  value={channelModal.description}
                  onChange={(e) => setChannelModal({ ...channelModal, description: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none resize-none ${inputCls}`}
                />
              </div>
            </div>
            <div className={`px-5 py-3.5 border-t flex justify-end gap-2 ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
              <button type="button" onClick={() => setChannelModal(null)} className={`px-4 py-2 rounded-xl text-xs border cursor-pointer ${isLightMode ? 'border-slate-300' : 'border-white/15'}`}>
                {isEn ? 'Cancel' : 'انصراف'}
              </button>
              <button
                type="submit"
                disabled={channelSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-50"
              >
                {channelSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{isEn ? 'Save' : 'ذخیره'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-fadeIn"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden ${surfaceCls}`}
          >
            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <h3 className="text-sm sm:text-base font-bold">
                    {deleteTarget.type === 'episode'
                      ? isEn ? 'Delete Podcast Episode?' : 'حذف اپیزود پادکست'
                      : deleteTarget.type === 'bulk_episodes'
                      ? isEn ? `Delete ${deleteTarget.ids.length} Episodes?` : `حذف ${deleteTarget.ids.length} اپیزود انتخاب‌شده`
                      : isEn ? 'Delete Channel / Category?' : 'حذف کانال یا دسته‌بندی'}
                  </h3>
                  <p className={`text-xs leading-relaxed ${mutedCls}`}>
                    {deleteTarget.type === 'episode'
                      ? isEn
                        ? `Are you sure you want to permanently delete "${deleteTarget.item.title}"? This action cannot be undone.`
                        : `آیا از حذف کامل اپیزود «${deleteTarget.item.title}» مطمئن هستید؟ این عملیات قابل بازگشت نیست و فایل صوتی و کاور آن پاک می‌شوند.`
                      : deleteTarget.type === 'bulk_episodes'
                      ? isEn
                        ? `Are you sure you want to permanently delete ${deleteTarget.ids.length} selected episodes and their audio/cover files?`
                        : `آیا از حذف کامل ${deleteTarget.ids.length} اپیزود انتخاب‌شده همراه با فایل صوتی و کاور آن‌ها مطمئن هستید؟`
                      : isEn
                        ? `Are you sure you want to delete "${deleteTarget.item.name}"? Episodes and sub-categories inside will move to the parent channel (or General).`
                        : `آیا از حذف «${deleteTarget.item.name}» مطمئن هستید؟ اپیزودها و زیردسته‌های داخل آن به کانال والد (یا بخش عمومی) منتقل می‌شوند.`}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className={`px-4 py-2 rounded-xl text-xs font-medium border transition cursor-pointer disabled:opacity-50 ${
                    isLightMode
                      ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                      : 'bg-white/5 border-white/15 text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  {isEn ? 'Cancel' : 'انصراف'}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void confirmDelete()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer disabled:opacity-50"
                >
                  {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  <span>{deleting ? (isEn ? 'Deleting...' : 'در حال حذف...') : isEn ? 'Delete' : 'بله، حذف شود'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <GoLivePodcastStudioModal
        open={goLivePodcastOpen}
        isLightMode={isLightMode}
        isRtl={isRtl}
        isEn={isEn}
        defaultCategoryId={categoryFilter !== 'all' ? categoryFilter : undefined}
        scheduledStream={scheduledPodcastToStart}
        onClose={() => {
          setGoLivePodcastOpen(false);
          setScheduledPodcastToStart(null);
        }}
        onStreamStarted={(s) => {
          setLiveRefreshSignal((n) => n + 1);
          setActiveSubTab('live');
          showToast(
            'success',
            isEn
              ? `Live podcast "${s.title}" is now on air!`
              : `پخش زنده پادکست «${s.title}» با موفقیت شروع شد!`
          );
        }}
        onStreamEnded={() => {
          setLiveRefreshSignal((n) => n + 1);
        }}
      />
    </div>
  );
};
