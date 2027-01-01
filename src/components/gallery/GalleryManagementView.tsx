import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Film,
  Upload,
  FolderPlus,
  FolderOpen,
  HardDrive,
  ShieldCheck,
  Search,
  Play,
  Pencil,
  Trash2,
  Star,
  Globe,
  Lock,
  Grid2x2,
  List,
  Loader2,
  ImagePlus,
  RefreshCw,
  SlidersHorizontal,
  Share2,
  Link2,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  Download,
  Sparkles,
  Radio,
} from 'lucide-react';
import {
  VideoCategoryItem,
  VideoGalleryItemDto,
  VideoGalleryPermissions,
} from '../../types';
import {
  GalleryOverviewStats,
  GalleryRbacSubjects,
  bulkUpdateGalleryVideos,
  createGalleryCategory,
  deleteGalleryCategory,
  deleteGalleryVideo,
  fetchAdminCategories,
  fetchAdminVideos,
  fetchGalleryOverview,
  fetchGalleryRbacSubjects,
  formatDuration,
  formatFileSize,
  formatPersianDate,
  notifyLocalVideoPublished,
  updateGalleryCategory,
  updateGalleryVideo,
  uploadVideoThumbnailBlob,
} from '../../services/galleryApi';
import { GalleryUploadModal } from './GalleryUploadModal';
import { GoLiveStudioModal } from './GoLiveStudioModal';
import { LiveManagementTab } from './LiveManagementTab';
import { fetchLiveChannels, fetchManageLiveStreams, LiveManageStats } from '../../services/liveApi';
import { VideoPlayerModal } from './VideoPlayerModal';
import { buildOrderedCategoryList, formatIndentedCategoryLabel, getDescendantIdSet } from './categoryTree';
import { useLanguage } from '../../i18n';
import { ModalHeaderControls } from '../common/ModalHeaderControls';
import { FieldInfoTooltip } from '../common/FieldInfoTooltip';
import { DeleteConfirmModal, DeleteConfirmChip } from '../common/DeleteConfirmModal';
import { ActionMenuPortal, ActionMenuItem } from '../common/ActionMenuPortal';
import { AppToast, AppToastMessage } from '../common/AppToast';

export type GalleryAdminSubTab = 'videos' | 'categories' | 'live' | 'access';

interface GalleryManagementViewProps {
  isLightMode: boolean;
  initialSubTab?: GalleryAdminSubTab;
  onOpenPublicGallery?: () => void;
  onNavigateToRbac?: () => void;
  onNavigateToVideoSettings?: () => void;
}

const COLOR_OPTIONS = [
  { id: 'cobalt', labelFa: 'آبی', labelEn: 'Blue', cls: 'bg-blue-600' },
  { id: 'emerald', labelFa: 'سبز', labelEn: 'Emerald', cls: 'bg-emerald-600' },
  { id: 'amber', labelFa: 'کهربایی', labelEn: 'Amber', cls: 'bg-amber-500' },
  { id: 'rose', labelFa: 'قرمز', labelEn: 'Rose', cls: 'bg-rose-600' },
  { id: 'cyan', labelFa: 'فیروزه‌ای', labelEn: 'Cyan', cls: 'bg-cyan-600' },
  { id: 'slate', labelFa: 'خاکستری', labelEn: 'Slate', cls: 'bg-slate-600' },
];

export const GalleryManagementView: React.FC<GalleryManagementViewProps> = ({
  isLightMode,
  initialSubTab = 'videos',
  onOpenPublicGallery,
  onNavigateToRbac,
  onNavigateToVideoSettings,
}) => {
  const { isRtl, isEn } = useLanguage();

  const [activeTab, setActiveTab] = useState<GalleryAdminSubTab>(initialSubTab);
  const [permissions, setPermissions] = useState<VideoGalleryPermissions | null>(null);
  const [stats, setStats] = useState<GalleryOverviewStats | null>(null);
  const [categories, setCategories] = useState<VideoCategoryItem[]>([]);
  const [videos, setVideos] = useState<VideoGalleryItemDto[]>([]);
  const [subjects, setSubjects] = useState<GalleryRbacSubjects | null>(null);

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<AppToastMessage | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [visFilter, setVisFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [isPageDragging, setIsPageDragging] = useState(false);

  // Modals
  const [uploadOpen, setUploadOpen] = useState(false);
  const [goLiveOpen, setGoLiveOpen] = useState(false);
  const [scheduledToStart, setScheduledToStart] = useState<import('../../services/liveApi').LiveStreamDto | null>(null);
  const [canGoLiveServer, setCanGoLiveServer] = useState(false);
  const [liveRefreshSignal, setLiveRefreshSignal] = useState(0);
  const [liveActiveCount, setLiveActiveCount] = useState(0);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);
  const [previewVideo, setPreviewVideo] = useState<VideoGalleryItemDto | null>(null);

  const [editingVideo, setEditingVideo] = useState<VideoGalleryItemDto | null>(null);
  const [videoForm, setVideoForm] = useState({
    title: '',
    description: '',
    categoryId: '',
    tagsInput: '',
    department: '',
    speaker: '',
    visibility: 'public' as 'public' | 'internal' | 'private',
    status: 'published' as 'published' | 'draft',
    featured: false,
    categoryFeatured: false,
    allowDownload: true,
    allowShare: true,
    allowLike: true,
  });
  const [savingVideo, setSavingVideo] = useState(false);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkVisibility, setBulkVisibility] = useState<'public' | 'internal' | 'private' | ''>('');
  const [bulkStatus, setBulkStatus] = useState<'published' | 'draft' | ''>('');
  const [bulkCategoryId, setBulkCategoryId] = useState<string>('__keep__');
  const [bulkPermissionAction, setBulkPermissionAction] = useState<
    '' | 'download_on' | 'download_off' | 'share_on' | 'share_off' | 'like_on' | 'like_off'
  >('');

  // Category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<VideoCategoryItem | null>(null);
  const [catForm, setCatForm] = useState({
    name: '',
    slug: '',
    description: '',
    ownerDepartment: '',
    parentId: '' as string,
    storagePath: '' as string,
    color: 'cobalt',
    visibility: 'public' as 'public' | 'internal',
    coverImageUrl: '',
    allowedGroupIds: [] as string[],
    allowedUserIds: [] as string[],
  });
  const [defaultStoragePath, setDefaultStoragePath] = useState<string>('');
  const [uploadLimits, setUploadLimits] = useState<{ maxFileSizeMb?: number; allowedExtensions?: string[] }>({});
  const [savingCat, setSavingCat] = useState(false);
  const [editVideoMaximized, setEditVideoMaximized] = useState(false);
  const [catModalMaximized, setCatModalMaximized] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<
    | { type: 'video'; video: VideoGalleryItemDto }
    | { type: 'category'; category: VideoCategoryItem }
    | { type: 'bulk'; videoIds: string[] }
    | null
  >(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const coverTargetVideoIdRef = useRef<string | null>(null);

  useEffect(() => {
    setActiveTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setSelectedIds([]);
    setCurrentPage(1);
  }, [search, catFilter, statusFilter, visFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [pageSize]);

  useEffect(() => {
    if (!editingVideo && !catModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingVideo) setEditingVideo(null);
        else if (catModalOpen) setCatModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingVideo, catModalOpen]);

  const showToast = useCallback((type: AppToastMessage['type'], text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback((prev) => (prev?.text === text ? null : prev)), 4000);
  }, []);

  const handleOpenGoLive = useCallback((scheduled?: import('../../services/liveApi').LiveStreamDto) => {
    setScheduledToStart(scheduled || null);
    setGoLiveOpen(true);
  }, []);

  const handleLiveStatsChange = useCallback((s: LiveManageStats) => {
    const nextCount = s?.liveCount || 0;
    setLiveActiveCount((prev) => (prev === nextCount ? prev : nextCount));
  }, []);

  const refreshCore = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, cats, vids] = await Promise.all([
        fetchGalleryOverview(),
        fetchAdminCategories(),
        fetchAdminVideos({
          search: search.trim() || undefined,
          categoryId: catFilter !== 'all' ? catFilter : undefined,
          status: statusFilter !== 'all' ? statusFilter : undefined,
          visibility: visFilter !== 'all' ? visFilter : undefined,
        }),
      ]);
      setPermissions(ov.permissions);
      setStats(ov.stats);
      if (ov.uploadLimits) setUploadLimits(ov.uploadLimits);
      setCategories(cats.categories || []);
      if (cats.defaultStoragePath) setDefaultStoragePath(cats.defaultStoragePath);
      setVideos(vids.videos || []);

      if (ov.permissions.canManageCategories || ov.permissions.isSuperAdmin) {
        fetchGalleryRbacSubjects()
          .then((s) => setSubjects(s))
          .catch(() => {});
      }
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در بارگذاری اطلاعات گالری');
    } finally {
      setLoading(false);
    }
  }, [search, catFilter, statusFilter, visFilter]);

  useEffect(() => {
    void refreshCore();
  }, [refreshCore]);

  useEffect(() => {
    let active = true;
    fetchLiveChannels()
      .then((res) => {
        if (!active) return;
        setCanGoLiveServer(Boolean(res.canGoLive));
      })
      .catch(() => {});
    fetchManageLiveStreams({ status: 'all' })
      .then((res) => {
        if (!active) return;
        const nextCount = res.stats?.liveCount || 0;
        setLiveActiveCount((prev) => (prev === nextCount ? prev : nextCount));
        if (res.canGoLive) setCanGoLiveServer((prev) => (prev ? prev : true));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [liveRefreshSignal]);

  const openEditVideo = (v: VideoGalleryItemDto) => {
    setEditVideoMaximized(false);
    setEditingVideo(v);
    setVideoForm({
      title: v.title,
      description: v.description || '',
      categoryId: v.categoryId || '',
      tagsInput: (v.tags || []).join(', '),
      department: v.department || '',
      speaker: v.speaker || '',
      visibility: v.visibility,
      status: v.status === 'draft' ? 'draft' : 'published',
      featured: v.featured,
      categoryFeatured: Boolean(v.categoryFeatured),
      allowDownload: v.allowDownload !== false,
      allowShare: v.allowShare !== false,
      allowLike: v.allowLike !== false,
    });
  };

  const handleSaveVideoEdit = async () => {
    if (!editingVideo) return;
    setSavingVideo(true);
    try {
      const tags = videoForm.tagsInput
        .split(/[,،]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const editPayload: Parameters<typeof updateGalleryVideo>[1] = {
        title: videoForm.title.trim(),
        description: videoForm.description.trim(),
        categoryId: videoForm.categoryId || null,
        tags,
        department: videoForm.department.trim(),
        speaker: videoForm.speaker.trim(),
        visibility: videoForm.visibility,
        status: videoForm.status,
        categoryFeatured: Boolean(videoForm.categoryId && videoForm.categoryFeatured),
        allowDownload: videoForm.allowDownload,
        allowShare: videoForm.allowShare,
        allowLike: videoForm.allowLike,
      };
      if (permissions?.canFeatureHome) {
        editPayload.featured = videoForm.featured;
      }
      await updateGalleryVideo(editingVideo.id, editPayload);
      const becameVisible =
        (editingVideo.status === 'draft' && editPayload.status === 'published') ||
        (editingVideo.visibility === 'private' && editPayload.visibility !== 'private');
      if (becameVisible && editPayload.status === 'published' && editPayload.visibility !== 'private' && editPayload.categoryId) {
        notifyLocalVideoPublished(editPayload.categoryId, editingVideo.id);
      }
      setEditingVideo(null);
      showToast('success', isEn ? 'Video updated.' : 'مشخصات ویدیو ذخیره شد.');
      void refreshCore();
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در ذخیره تغییرات');
    } finally {
      setSavingVideo(false);
    }
  };

  const handleReplaceThumbnail = async (videoId: string, file?: File) => {
    if (!file) return;
    try {
      await uploadVideoThumbnailBlob(videoId, file);
      showToast('success', isEn ? 'Cover image updated.' : 'تصویر کاور با موفقیت به‌روزرسانی شد.');
      void refreshCore();
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در آپلود کاور');
    }
  };

  const handleDeleteVideo = (v: VideoGalleryItemDto) => {
    setDeleteTarget({ type: 'video', video: v });
  };

  const openCategoryModal = (cat?: VideoCategoryItem, presetParentId?: string | null) => {
    setCatModalMaximized(false);
    if (cat) {
      setEditingCat(cat);
      setCatForm({
        name: cat.name,
        slug: cat.slug,
        description: cat.description || '',
        ownerDepartment: cat.ownerDepartment || '',
        parentId: cat.parentId || '',
        storagePath: cat.storagePath || '',
        color: cat.color || 'cobalt',
        visibility: cat.visibility || 'public',
        coverImageUrl: cat.coverImageUrl || '',
        allowedGroupIds: [...(cat.allowedGroupIds || [])],
        allowedUserIds: [...(cat.allowedUserIds || [])],
      });
    } else {
      const parentCat = presetParentId ? categories.find((c) => c.id === presetParentId) : null;
      setEditingCat(null);
      setCatForm({
        name: '',
        slug: '',
        description: '',
        ownerDepartment: parentCat?.ownerDepartment || '',
        parentId: presetParentId || '',
        storagePath: '',
        color: parentCat?.color || 'cobalt',
        visibility: parentCat?.visibility || 'public',
        coverImageUrl: '',
        allowedGroupIds: [],
        allowedUserIds: [],
      });
    }
    setCatModalOpen(true);
  };

  const handleSaveCategory = async () => {
    if (!catForm.name.trim()) {
      showToast('error', isEn ? 'Category name is required.' : 'نام دسته‌بندی الزامی است.');
      return;
    }
    setSavingCat(true);
    const payload: Partial<VideoCategoryItem> = {
      ...catForm,
      parentId: catForm.parentId || null,
      storagePath: catForm.storagePath.trim(),
    };
    try {
      if (editingCat) {
        await updateGalleryCategory(editingCat.id, payload);
        showToast('success', isEn ? 'Category updated.' : 'دسته‌بندی به‌روزرسانی شد.');
      } else {
        await createGalleryCategory(payload);
        showToast(
          'success',
          payload.parentId
            ? isEn
              ? 'Sub-category created.'
              : 'زیر دسته‌بندی جدید ایجاد شد.'
            : isEn
            ? 'Category created.'
            : 'دسته‌بندی جدید ایجاد شد.'
        );
      }
      setCatModalOpen(false);
      void refreshCore();
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در ذخیره دسته‌بندی');
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCategory = (cat: VideoCategoryItem) => {
    setDeleteTarget({ type: 'category', category: cat });
  };

  const getVisibilityLabel = (visibility: 'public' | 'internal' | 'private') => {
    if (visibility === 'private') return isEn ? 'Only Me' : 'فقط خودم';
    if (visibility === 'internal') return isEn ? 'Internal' : 'داخلی';
    return isEn ? 'Public' : 'عمومی';
  };

  const totalPages = Math.max(1, Math.ceil(videos.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safePage - 1) * pageSize;
  const pageEndIndex = Math.min(videos.length, pageStartIndex + pageSize);
  const paginatedVideos = videos.slice(pageStartIndex, pageEndIndex);

  const selectableVideoIds = videos.filter((v) => v.canEdit || v.canDelete).map((v) => v.id);
  const pageSelectableIds = paginatedVideos.filter((v) => v.canEdit || v.canDelete).map((v) => v.id);
  const allPageSelected =
    pageSelectableIds.length > 0 && pageSelectableIds.every((id) => selectedIds.includes(id));

  const toggleSelectVideo = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectCurrentPage = () => {
    if (allPageSelected) {
      const pageSet = new Set(pageSelectableIds);
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageSelectableIds])));
    }
  };

  const handleCopyShareLink = async (videoId: string, mode: 'gallery' | 'watch') => {
    try {
      const url = new URL(window.location.origin + '/');
      url.searchParams.set(mode === 'watch' ? 'watch' : 'video', videoId);
      await navigator.clipboard.writeText(url.toString());
      showToast(
        'success',
        mode === 'watch'
          ? isEn
            ? 'Full-viewport player link copied.'
            : 'لینک پخش تمام‌صفحه مرورگر کپی شد.'
          : isEn
          ? 'Gallery share link copied.'
          : 'لینک اشتراک‌گذاری گالری کپی شد.'
      );
    } catch {
      showToast('error', isEn ? 'Could not copy link.' : 'خطا در کپی لینک.');
    }
  };

  const handleOpenWatchLink = (videoId: string) => {
    const url = new URL(window.location.origin + '/');
    url.searchParams.set('watch', videoId);
    window.location.assign(url.toString());
  };

  const canDownloadVideo = (v: VideoGalleryItemDto) =>
    v.allowDownload !== false || Boolean(permissions?.isSuperAdmin);

  const handleDownloadVideo = (v: VideoGalleryItemDto) => {
    if (!v.downloadUrl) {
      showToast('error', isEn ? 'Download link is unavailable.' : 'لینک دانلود در دسترس نیست.');
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = v.downloadUrl;
    anchor.download = v.originalFilename || `${v.title}.${v.extension || 'mp4'}`;
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const triggerReplaceCover = (videoId: string) => {
    coverTargetVideoIdRef.current = videoId;
    if (coverInputRef.current) {
      coverInputRef.current.value = '';
      coverInputRef.current.click();
    }
  };

  const handleToggleHomeFeatured = async (v: VideoGalleryItemDto) => {
    try {
      const nextVal = !v.featured;
      await updateGalleryVideo(v.id, { featured: nextVal });
      showToast(
        'success',
        nextVal
          ? isEn
            ? 'Video is now featured on the homepage.'
            : 'ویدیو به عنوان ویژه صفحه اصلی انتخاب شد.'
          : isEn
          ? 'Removed from homepage featured.'
          : 'ویدیو از لیست ویژه صفحه اصلی خارج شد.'
      );
      void refreshCore();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to update homepage featured status.' : 'خطا در تغییر وضعیت ویژه صفحه اصلی'));
    }
  };

  const handleToggleCategoryFeatured = async (v: VideoGalleryItemDto) => {
    if (!v.categoryId) {
      showToast('error', isEn ? 'Assign a category to this video first.' : 'ابتدا این ویدیو را به یک دسته‌بندی اختصاص دهید.');
      return;
    }
    try {
      const nextVal = !v.categoryFeatured;
      await updateGalleryVideo(v.id, { categoryFeatured: nextVal });
      showToast(
        'success',
        nextVal
          ? isEn
            ? `Set as featured video for "${v.categoryName}".`
            : `به عنوان ویدیو ویژه دسته‌بندی «${v.categoryName}» انتخاب شد.`
          : isEn
          ? `Removed as featured video for "${v.categoryName}".`
          : `از وضعیت ویژه دسته‌بندی «${v.categoryName}» خارج شد.`
      );
      void refreshCore();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Failed to update category featured status.' : 'خطا در تغییر وضعیت ویژه دسته‌بندی'));
    }
  };

  const buildVideoActionItems = (v: VideoGalleryItemDto): ActionMenuItem[] => [
    {
      id: 'play',
      label: isEn ? 'Play Video' : 'پخش ویدیو',
      icon: Play,
      onClick: () => setPreviewVideo(v),
    },
    {
      id: 'open-watch',
      label: isEn ? 'Open Full-Viewport Player' : 'پخش تمام‌صفحه مرورگر',
      icon: Maximize2,
      onClick: () => handleOpenWatchLink(v.id),
    },
    {
      id: 'download',
      label: isEn ? 'Download Video' : 'دانلود ویدیو',
      icon: Download,
      hidden: !canDownloadVideo(v),
      onClick: () => handleDownloadVideo(v),
    },
    {
      id: 'toggle-home-featured',
      label: v.featured
        ? isEn
          ? 'Unfeature from Home'
          : 'حذف از ویژه صفحه اصلی'
        : isEn
        ? 'Feature on Home'
        : 'ویژه در صفحه اصلی',
      icon: Star,
      dividerBefore: true,
      hidden: !permissions?.canFeatureHome,
      onClick: () => void handleToggleHomeFeatured(v),
    },
    {
      id: 'toggle-cat-featured',
      label: v.categoryFeatured
        ? isEn
          ? 'Unfeature in Category'
          : 'حذف از ویژه دسته‌بندی'
        : isEn
        ? 'Feature in Category'
        : 'ویژه در دسته‌بندی',
      icon: Sparkles,
      hidden: !v.categoryId || !(permissions?.isSuperAdmin || permissions?.canManageCategories || v.canEdit),
      onClick: () => void handleToggleCategoryFeatured(v),
    },
    {
      id: 'copy-gallery',
      label: isEn ? 'Copy Share Link' : 'کپی لینک اشتراک‌گذاری',
      icon: Share2,
      dividerBefore: true,
      hidden: v.allowShare === false,
      onClick: () => void handleCopyShareLink(v.id, 'gallery'),
    },
    {
      id: 'copy-watch',
      label: isEn ? 'Copy Full-Viewport Link' : 'کپی لینک تمام‌صفحه مرورگر',
      icon: Link2,
      hidden: v.allowShare === false,
      onClick: () => void handleCopyShareLink(v.id, 'watch'),
    },
    {
      id: 'cover',
      label: isEn ? 'Replace Cover' : 'تغییر کاور',
      icon: ImagePlus,
      dividerBefore: true,
      hidden: !v.canEdit,
      onClick: () => triggerReplaceCover(v.id),
    },
    {
      id: 'edit',
      label: isEn ? 'Edit Details' : 'ویرایش مشخصات',
      icon: Pencil,
      hidden: !v.canEdit,
      onClick: () => openEditVideo(v),
    },
    {
      id: 'delete',
      label: isEn ? 'Delete Permanently' : 'حذف دائمی',
      icon: Trash2,
      danger: true,
      dividerBefore: true,
      hidden: !v.canDelete,
      onClick: () => handleDeleteVideo(v),
    },
  ];

  const handleBulkUpdate = async (patch: {
    visibility?: 'public' | 'internal' | 'private';
    status?: 'published' | 'draft';
    featured?: boolean;
    categoryId?: string | null;
    allowDownload?: boolean;
    allowShare?: boolean;
    allowLike?: boolean;
  }) => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await bulkUpdateGalleryVideos({
        videoIds: selectedIds,
        action: 'update',
        patch,
      });
      showToast(
        res.processedCount > 0 ? 'success' : 'error',
        isEn
          ? `Updated ${res.processedCount} video(s)${res.skippedCount ? `, ${res.skippedCount} skipped` : ''}.`
          : `${res.processedCount} ویدیو با موفقیت به‌روزرسانی شد${res.skippedCount ? ` (${res.skippedCount} مورد رد شد)` : ''}.`
      );
      setSelectedIds([]);
      setBulkVisibility('');
      setBulkStatus('');
      setBulkCategoryId('__keep__');
      setBulkPermissionAction('');
      void refreshCore();
    } catch (err: any) {
      showToast('error', err?.message || 'خطا در ویرایش دسته‌جمعی');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleApplyBulkPermission = () => {
    if (!bulkPermissionAction) return;
    const map: Record<string, { allowDownload?: boolean; allowShare?: boolean; allowLike?: boolean }> = {
      download_on: { allowDownload: true },
      download_off: { allowDownload: false },
      share_on: { allowShare: true },
      share_off: { allowShare: false },
      like_on: { allowLike: true },
      like_off: { allowLike: false },
    };
    const patch = map[bulkPermissionAction];
    if (patch) void handleBulkUpdate(patch);
  };

  const handleBulkDelete = () => {
    if (selectedIds.length === 0) return;
    setDeleteTarget({ type: 'bulk', videoIds: [...selectedIds] });
  };

  const executeConfirmedDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.type === 'video') {
        await deleteGalleryVideo(deleteTarget.video.id);
        showToast('success', isEn ? 'Video deleted.' : 'ویدیو و فایل آن از سرور حذف شد.');
        setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.video.id));
      } else if (deleteTarget.type === 'category') {
        const cat = deleteTarget.category;
        const others = categories.filter((c) => c.id !== cat.id);
        const moveTo = others[0]?.id || null;
        await deleteGalleryCategory(cat.id, cat.videoCount && cat.videoCount > 0 ? null : moveTo);
        showToast('success', isEn ? 'Category deleted.' : 'دسته‌بندی حذف شد.');
      } else if (deleteTarget.type === 'bulk') {
        const res = await bulkUpdateGalleryVideos({
          videoIds: deleteTarget.videoIds,
          action: 'delete',
        });
        showToast(
          res.processedCount > 0 ? 'success' : 'error',
          isEn
            ? `Deleted ${res.processedCount} video(s)${res.skippedCount ? `, ${res.skippedCount} skipped` : ''}.`
            : `${res.processedCount} ویدیو حذف شد${res.skippedCount ? ` (${res.skippedCount} مورد رد شد)` : ''}.`
        );
        setSelectedIds([]);
      }
      setDeleteTarget(null);
      void refreshCore();
    } catch (err: any) {
      showToast('error', err?.message || (isEn ? 'Delete operation failed.' : 'خطا در انجام عملیات حذف'));
    } finally {
      setIsDeleting(false);
    }
  };

  const toggleGroupInCat = (gid: string) => {
    setCatForm((prev) => ({
      ...prev,
      allowedGroupIds: prev.allowedGroupIds.includes(gid)
        ? prev.allowedGroupIds.filter((x) => x !== gid)
        : [...prev.allowedGroupIds, gid],
    }));
  };

  const toggleUserInCat = (uid: string) => {
    setCatForm((prev) => ({
      ...prev,
      allowedUserIds: prev.allowedUserIds.includes(uid)
        ? prev.allowedUserIds.filter((x) => x !== uid)
        : [...prev.allowedUserIds, uid],
    }));
  };

  const orderedCategories = buildOrderedCategoryList(categories);
  const isGlobalCategoryViewer = Boolean(permissions?.isSuperAdmin || permissions?.canManageCategories);
  const accessibleOrderedCategories = isGlobalCategoryViewer
    ? orderedCategories
    : orderedCategories.filter(
        ({ category: c }) =>
          c.hasAccess !== false ||
          Boolean(c.canUpload) ||
          Boolean(permissions?.allowedCategoryIds.includes(c.id)) ||
          Boolean(permissions?.canUploadToCategoryIds.includes(c.id))
      );
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const activeUploadCategory =
    catFilter !== 'all' && catFilter !== 'uncategorized' ? categoryMap.get(catFilter) || null : null;
  const activeCategoryCanUpload = Boolean(
    activeUploadCategory &&
      (permissions?.isSuperAdmin ||
        activeUploadCategory.canUpload ||
        permissions?.canUploadToCategoryIds.includes(activeUploadCategory.id))
  );

  // Build ancestor breadcrumb trail for the currently entered category/sub-category
  const activeBreadcrumb: VideoCategoryItem[] = [];
  if (activeUploadCategory) {
    const visited = new Set<string>();
    let cur: VideoCategoryItem | undefined = activeUploadCategory;
    while (cur && !visited.has(cur.id)) {
      visited.add(cur.id);
      activeBreadcrumb.unshift(cur);
      cur = cur.parentId ? categoryMap.get(cur.parentId) : undefined;
    }
  }
  const activeDirectChildren = activeUploadCategory
    ? categories.filter((c) => c.parentId === activeUploadCategory.id)
    : [];

  const enterCategoryForUpload = (categoryId: string) => {
    setCatFilter(categoryId);
    setActiveTab('videos');
  };

  const surfaceCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#0e121a] border-white/10 text-slate-100';

  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-blue-600'
    : 'bg-slate-950/60 border-white/10 text-slate-100 focus:border-blue-500';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      onDragOver={(e) => {
        if (!permissions?.canUploadVideos) return;
        e.preventDefault();
        setIsPageDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsPageDragging(false);
      }}
      onDrop={(e) => {
        if (!permissions?.canUploadVideos) return;
        e.preventDefault();
        setIsPageDragging(false);
        const files = Array.from(e.dataTransfer.files || []);
        if (files.length === 0) return;
        if (!activeUploadCategory || !activeCategoryCanUpload) {
          showToast(
            'error',
            isEn
              ? 'Please enter a permitted category or sub-category first before uploading.'
              : 'برای آپلود ویدیو، ابتدا وارد یکی از دسته‌بندی‌ها یا زیر دسته‌بندی‌های مجاز شوید.'
          );
          return;
        }
        setDroppedFiles(files);
        setUploadOpen(true);
      }}
      className="relative max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6"
    >
      {/* Full-pane drop overlay */}
      {isPageDragging && (
        <div className="fixed inset-0 z-[10500] bg-blue-950/70 backdrop-blur-sm flex items-center justify-center pointer-events-none">
          <div className="border-2 border-dashed border-blue-400 rounded-3xl px-12 py-10 text-center text-white space-y-2">
            <Upload className="w-10 h-10 mx-auto text-blue-300" />
            <div className="text-lg font-bold">
              {activeUploadCategory && activeCategoryCanUpload
                ? isEn
                  ? `Drop video files to upload into "${activeUploadCategory.name}"`
                  : `فایل‌ها را برای آپلود در «${activeUploadCategory.name}» رها کنید`
                : isEn
                ? 'Enter a category or sub-category first to upload'
                : 'ابتدا وارد یک دسته‌بندی یا زیر دسته‌بندی شوید'}
            </div>
          </div>
        </div>
      )}

      {/* Boxed Header Card (Matched visually with PodcastManagementView) */}
      <div
        className={`flex flex-col gap-3 p-4 sm:p-5 rounded-2xl border shadow-xl backdrop-blur-xl ${
          isLightMode
            ? 'bg-gradient-to-r from-white via-blue-50/70 to-slate-50 border-slate-200'
            : 'bg-gradient-to-r from-slate-900/90 via-blue-950/40 to-slate-900/90 border-white/10'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-3 rounded-2xl bg-gradient-to-tr from-blue-600 to-cyan-500 text-white shadow-lg shadow-blue-600/30 border border-white/20 shrink-0">
              <Film className="w-6 h-6 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className={`text-base sm:text-lg font-bold tracking-tight ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                {isEn ? 'Corporate Video Gallery' : 'مدیریت گالری ویدیوهای سازمانی'}
              </h1>
              <p className={`text-xs mt-1 max-w-2xl leading-relaxed ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn
                  ? 'Upload, categorize, tag, and manage your permitted videos and folders.'
                  : 'آپلود با کشیدن و انداختن، مدیریت دسته‌بندی‌ها، برچسب‌گذاری و کنترل ویدیوهای مجاز.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenPublicGallery && (
              <button
                type="button"
                onClick={onOpenPublicGallery}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                  isLightMode
                    ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                    : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{isEn ? 'View Public Gallery' : 'مشاهده صفحه عمومی'}</span>
              </button>
            )}
            {onNavigateToVideoSettings && permissions?.canManageSettings && (
              <button
                type="button"
                onClick={onNavigateToVideoSettings}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                  isLightMode
                    ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                    : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{isEn ? 'Video Settings' : 'تنظیمات ویدیو'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void refreshCore()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                isLightMode
                  ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                  : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
              title={isEn ? 'Refresh' : 'بروزرسانی'}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isEn ? 'Refresh' : 'بروزرسانی'}</span>
            </button>
            {(permissions?.isSuperAdmin || permissions?.canUploadVideos || canGoLiveServer) && (
              <button
                type="button"
                onClick={() => handleOpenGoLive()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/25 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                <span>{isEn ? 'Go Live' : 'پخش زنده'}</span>
              </button>
            )}
            {permissions?.canUploadVideos && (
              <button
                type="button"
                onClick={() => {
                  if (!activeUploadCategory || !activeCategoryCanUpload) {
                    setActiveTab('categories');
                    showToast(
                      'error',
                      isEn
                        ? 'Please open a category or sub-category first, then upload inside it.'
                        : 'برای آپلود ویدیو ابتدا وارد دسته‌بندی یا زیر دسته‌بندی مورد نظر شوید.'
                    );
                    return;
                  }
                  setDroppedFiles([]);
                  setUploadOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 hover:brightness-110 text-white shadow-lg shadow-blue-600/25 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {activeUploadCategory
                    ? isEn
                      ? `Upload in "${activeUploadCategory.name}"`
                      : `آپلود در «${activeUploadCategory.name}»`
                    : isEn
                    ? 'Select Category to Upload'
                    : 'انتخاب دسته برای آپلود'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics Row */}
        {stats && (
          <div className={`grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t ${isLightMode ? 'border-slate-200/80' : 'border-white/10'}`}>
            <div>
              <div className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn ? 'Total Videos' : 'کل ویدیوها'} · {stats.publishedVideos.toLocaleString(isEn ? 'en-US' : 'fa-IR')} {isEn ? 'published' : 'منتشرشده'}
              </div>
              <div className={`text-lg font-extrabold tabular-nums mt-0.5 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                {stats.totalVideos.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
              </div>
            </div>
            <div>
              <div className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn ? 'Categories' : 'دسته‌بندی فعال'}
              </div>
              <div className={`text-lg font-extrabold tabular-nums mt-0.5 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                {stats.totalCategories.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
              </div>
            </div>
            <div>
              <div className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn ? 'Total Views' : 'مجموع بازدیدها'}
              </div>
              <div className={`text-lg font-extrabold tabular-nums mt-0.5 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                {stats.totalViews.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
              </div>
            </div>
            <div>
              <div className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn ? 'Stored Media Size' : 'حجم فایل‌های ویدیویی'}
              </div>
              <div className={`text-lg font-extrabold tabular-nums font-mono mt-0.5 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                <span dir="ltr" className="inline-block">{formatFileSize(stats.totalSizeBytes)}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Portal Floating Toast Notification */}
      <AppToast
        toast={feedback}
        isLightMode={isLightMode}
        isRtl={isRtl}
        onDismiss={() => setFeedback(null)}
      />

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl border w-fit bg-transparent" style={{ borderColor: isLightMode ? '#e2e8f0' : 'rgba(255,255,255,0.1)' }}>
        <button
          type="button"
          onClick={() => setActiveTab('videos')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'videos'
              ? 'bg-blue-600 text-white'
              : isLightMode
              ? 'text-slate-600 hover:bg-slate-100'
              : 'text-slate-300 hover:bg-white/5'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>{isEn ? 'Videos' : 'ویدیوها'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('categories')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'categories'
              ? 'bg-blue-600 text-white'
              : isLightMode
              ? 'text-slate-600 hover:bg-slate-100'
              : 'text-slate-300 hover:bg-white/5'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>{isEn ? 'Categories & Units' : 'دسته‌بندی‌ها و واحدها'}</span>
        </button>

        {(permissions?.isSuperAdmin || permissions?.canManageSettings || permissions?.canUploadVideos || canGoLiveServer) && (
          <button
            type="button"
            onClick={() => setActiveTab('live')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'live'
                ? 'bg-rose-600 text-white'
                : isLightMode
                ? 'text-slate-600 hover:bg-slate-100'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${liveActiveCount > 0 ? 'animate-pulse' : ''}`} />
            <span>{isEn ? 'Live Broadcasts' : 'پخش‌های زنده'}</span>
            {liveActiveCount > 0 && (
              <span className="relative flex h-2 w-2 ms-0.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                <span className={`relative inline-flex rounded-full h-2 w-2 ${activeTab === 'live' ? 'bg-white' : 'bg-rose-500'}`} />
              </span>
            )}
          </button>
        )}

        {(permissions?.isSuperAdmin || permissions?.canManageSettings) && (
          <button
            type="button"
            onClick={() => setActiveTab('access')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'access'
                ? 'bg-blue-600 text-white'
                : isLightMode
                ? 'text-slate-600 hover:bg-slate-100'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isEn ? 'Access & RBAC' : 'دسترسی‌ها (RBAC)'}</span>
          </button>
        )}
      </div>

      {/* ================= TAB: LIVE BROADCASTS ================= */}
      {activeTab === 'live' && (
        <LiveManagementTab
          isLightMode={isLightMode}
          isRtl={isRtl}
          isEn={isEn}
          canGoLive={Boolean(permissions?.isSuperAdmin || permissions?.canUploadVideos || canGoLiveServer)}
          refreshSignal={liveRefreshSignal}
          onOpenGoLive={handleOpenGoLive}
          onNotify={showToast}
          onStatsChange={handleLiveStatsChange}
        />
      )}

      {/* ================= TAB: VIDEOS ================= */}
      {activeTab === 'videos' && (
        <div className="space-y-5">
          {/* Active Category Folder Banner / Guide to Enter a Category */}
          {activeUploadCategory ? (
            <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${surfaceCls}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className={`flex flex-wrap items-center gap-1.5 text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    <button
                      type="button"
                      onClick={() => setCatFilter('all')}
                      className="hover:text-blue-500 cursor-pointer"
                    >
                      {isEn ? 'All Categories' : 'همه دسته‌بندی‌ها'}
                    </button>
                    {activeBreadcrumb.map((bc, idx) => (
                      <React.Fragment key={bc.id}>
                        <span>/</span>
                        <button
                          type="button"
                          onClick={() => setCatFilter(bc.id)}
                          className={`cursor-pointer ${
                            idx === activeBreadcrumb.length - 1
                              ? isLightMode
                                ? 'font-bold text-slate-900'
                                : 'font-bold text-white'
                              : 'hover:text-blue-500'
                          }`}
                        >
                          {bc.name}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                  {activeUploadCategory.effectiveStoragePath && (
                    <div className={`flex items-center gap-1.5 text-[11px] font-mono ${isLightMode ? 'text-blue-700' : 'text-blue-300'}`} dir="ltr">
                      <HardDrive className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{activeUploadCategory.effectiveStoragePath}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {activeUploadCategory.canCreateSubcategory && (
                    <button
                      type="button"
                      onClick={() => openCategoryModal(undefined, activeUploadCategory.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                        isLightMode
                          ? 'border-blue-200 text-blue-700 hover:bg-blue-50'
                          : 'border-blue-500/30 text-blue-300 hover:bg-blue-500/10'
                      }`}
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>{isEn ? '+ Sub-category' : '+ زیر دسته‌بندی'}</span>
                    </button>
                  )}
                  {activeCategoryCanUpload && (
                    <button
                      type="button"
                      onClick={() => {
                        setDroppedFiles([]);
                        setUploadOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Upload Here' : 'آپلود ویدیو در این پوشه'}</span>
                    </button>
                  )}
                </div>
              </div>

              {activeDirectChildren.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                  <span className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    {isEn ? 'Sub-categories:' : 'زیر دسته‌بندی‌ها:'}
                  </span>
                  {activeDirectChildren.map((child) => (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => setCatFilter(child.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border cursor-pointer transition ${
                        isLightMode
                          ? 'bg-slate-50 border-slate-200 hover:border-blue-400 text-slate-800'
                          : 'bg-white/5 border-white/10 hover:border-blue-400/60 text-slate-200'
                      }`}
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-blue-500" />
                      <span>{child.name}</span>
                      <span className="text-[10px] opacity-70 tabular-nums">({child.videoCount || 0})</span>
                    </button>
                  ))}
                </div>
              )}

              {activeCategoryCanUpload && (
                <button
                  type="button"
                  onClick={() => {
                    setDroppedFiles([]);
                    setUploadOpen(true);
                  }}
                  className={`w-full rounded-xl border-2 border-dashed px-5 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 transition cursor-pointer ${
                    isLightMode
                      ? 'border-slate-300 bg-slate-50 hover:border-blue-500 hover:bg-blue-50/40'
                      : 'border-white/15 bg-white/[0.02] hover:border-blue-400/60 hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-3 text-start">
                    <Upload className="w-5 h-5 text-blue-500 shrink-0" />
                    <div className="text-xs">
                      <div className={`font-semibold ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                        {isEn
                          ? `Drag & drop videos here to save in "${activeUploadCategory.name}"`
                          : `ویدیوها را اینجا بکشید و رها کنید تا مستقیم داخل «${activeUploadCategory.name}» ذخیره شوند`}
                      </div>
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold whitespace-nowrap shrink-0">
                    {isEn ? 'Select Files' : 'انتخاب فایل ویدیو'}
                  </span>
                </button>
              )}
            </div>
          ) : (
            permissions?.canUploadVideos && (
              <div
                className={`w-full rounded-2xl border p-5 flex flex-col gap-3 ${
                  isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.02] border-white/10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <FolderOpen className="w-5 h-5 text-blue-500 shrink-0" />
                    <div>
                      <div className={`text-sm font-semibold ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                        {isEn
                          ? 'Enter a category or sub-category to upload videos'
                          : 'برای آپلود ویدیو، وارد یکی از دسته‌بندی‌ها یا زیر دسته‌بندی‌ها شوید'}
                      </div>
                      <div className={`text-xs mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                        {isEn
                          ? 'Each video is automatically stored inside that category folder under the server default path.'
                          : 'هر ویدیو به‌صورت خودکار داخل پوشه همان دسته‌بندی (در مسیر پیش‌فرض سرور) ذخیره می‌شود.'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('categories')}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-blue-500/40 text-blue-500 hover:bg-blue-500/10 cursor-pointer shrink-0"
                  >
                    {isEn ? 'Browse Categories' : 'مدیریت دسته‌بندی‌ها'}
                  </button>
                </div>

                {orderedCategories.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {orderedCategories
                      .filter(
                        ({ category: c }) =>
                          permissions?.isSuperAdmin ||
                          c.canUpload ||
                          permissions?.canUploadToCategoryIds.includes(c.id)
                      )
                      .map(({ category: c, depth }) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setCatFilter(c.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border cursor-pointer transition ${
                            isLightMode
                              ? 'bg-white border-slate-200 hover:border-blue-500 text-slate-800'
                              : 'bg-white/5 border-white/10 hover:border-blue-400 text-slate-200'
                          }`}
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-blue-500" />
                          <span>{depth > 0 ? `↳ ${c.name}` : c.name}</span>
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )
          )}

          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 ${isRtl ? 'right-3' : 'left-3'} text-slate-400`} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isEn ? 'Search title, tags, unit...' : 'جستجو در عنوان، تگ یا واحد...'}
                  className={`w-full ${isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'} py-2 rounded-lg border text-xs outline-none ${inputCls}`}
                />
              </div>
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className={`px-3 py-2 rounded-lg border text-xs outline-none cursor-pointer ${inputCls}`}
              >
                <option value="all">{isEn ? 'All Accessible Categories' : 'همه دسته‌بندی‌های مجاز'}</option>
                {accessibleOrderedCategories.map(({ category: c, depth }) => (
                  <option key={c.id} value={c.id}>
                    {formatIndentedCategoryLabel(c.name, depth)}
                  </option>
                ))}
                {isGlobalCategoryViewer && (
                  <option value="uncategorized">{isEn ? 'Uncategorized' : 'بدون دسته‌بندی'}</option>
                )}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className={`px-3 py-2 rounded-lg border text-xs outline-none cursor-pointer ${inputCls}`}
              >
                <option value="all">{isEn ? 'All Statuses' : 'همه وضعیت‌ها'}</option>
                <option value="published">{isEn ? 'Published' : 'منتشرشده'}</option>
                <option value="draft">{isEn ? 'Draft' : 'پیش‌نویس'}</option>
              </select>
              <select
                value={visFilter}
                onChange={(e) => setVisFilter(e.target.value)}
                className={`px-3 py-2 rounded-lg border text-xs outline-none cursor-pointer ${inputCls}`}
              >
                <option value="all">{isEn ? 'All Visibility' : 'همه سطوح نمایش'}</option>
                <option value="public">{isEn ? 'Public' : 'عمومی'}</option>
                <option value="internal">{isEn ? 'Internal Only' : 'فقط داخلی'}</option>
                <option value="private">{isEn ? 'Only Me' : 'فقط خودم'}</option>
              </select>
              {pageSelectableIds.length > 0 && (
                <label className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer select-none ${inputCls}`}>
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectCurrentPage}
                  />
                  <span>{isEn ? 'Select Page' : 'انتخاب صفحه'}</span>
                </label>
              )}
            </div>

            <div className={`flex items-center p-1 rounded-lg border ${isLightMode ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'}`}>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-md cursor-pointer ${
                  viewMode === 'grid' ? (isLightMode ? 'bg-white shadow-xs text-slate-900' : 'bg-white/15 text-white') : 'text-slate-500'
                }`}
              >
                <Grid2x2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-md cursor-pointer ${
                  viewMode === 'table' ? (isLightMode ? 'bg-white shadow-xs text-slate-900' : 'bg-white/15 text-white') : 'text-slate-500'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Bulk Action Bar */}
          {selectedIds.length > 0 && (
            <div
              className={`rounded-2xl border p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-3 ${
                isLightMode
                  ? 'bg-blue-50 border-blue-200 text-slate-900'
                  : 'bg-blue-950/40 border-blue-500/40 text-slate-100'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
                <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white tabular-nums">
                  {selectedIds.length}
                </span>
                <span>{isEn ? 'video(s) selected' : 'ویدیو انتخاب شده'}</span>
                {selectableVideoIds.length > pageSelectableIds.length &&
                  selectedIds.length < selectableVideoIds.length && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds(selectableVideoIds)}
                      className="text-xs font-medium text-blue-500 hover:underline cursor-pointer"
                    >
                      {isEn
                        ? `Select all ${selectableVideoIds.length}`
                        : `انتخاب همه ${selectableVideoIds.length} مورد`}
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-xs font-normal underline opacity-80 hover:opacity-100 cursor-pointer"
                >
                  {isEn ? 'Clear' : 'لغو انتخاب'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {/* Visibility bulk apply */}
                <div className="flex items-center gap-1">
                  <select
                    value={bulkVisibility}
                    onChange={(e) => setBulkVisibility(e.target.value as any)}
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
                      onClick={() => void handleBulkUpdate({ visibility: bulkVisibility })}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer disabled:opacity-50"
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
                      onClick={() => void handleBulkUpdate({ status: bulkStatus })}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer disabled:opacity-50"
                    >
                      {isEn ? 'Apply' : 'اعمال'}
                    </button>
                  )}
                </div>

                {/* Move category bulk apply */}
                <div className="flex items-center gap-1">
                  <select
                    value={bulkCategoryId}
                    onChange={(e) => setBulkCategoryId(e.target.value)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs outline-none max-w-[180px] ${inputCls}`}
                  >
                    <option value="__keep__">{isEn ? 'Move to...' : 'انتقال به دسته...'}</option>
                    <option value="">{isEn ? 'Uncategorized' : 'بدون دسته‌بندی'}</option>
                    {orderedCategories
                      .filter(
                        ({ category: c }) =>
                          permissions?.isSuperAdmin ||
                          c.canUpload ||
                          permissions?.canUploadToCategoryIds.includes(c.id)
                      )
                      .map(({ category: c, depth }) => (
                        <option key={c.id} value={c.id}>
                          {formatIndentedCategoryLabel(c.name, depth)}
                        </option>
                      ))}
                  </select>
                  {bulkCategoryId !== '__keep__' && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void handleBulkUpdate({ categoryId: bulkCategoryId || null })}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer disabled:opacity-50"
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
                    className={`px-2.5 py-1.5 rounded-lg border text-xs outline-none ${inputCls}`}
                  >
                    <option value="">{isEn ? 'Permissions...' : 'مجوزهای تعامل...'}</option>
                    <option value="download_on">{isEn ? 'Enable Download' : 'فعال کردن دانلود'}</option>
                    <option value="download_off">{isEn ? 'Disable Download' : 'غیرفعال کردن دانلود'}</option>
                    <option value="share_on">{isEn ? 'Enable Share' : 'فعال کردن اشتراک‌گذاری'}</option>
                    <option value="share_off">{isEn ? 'Disable Share' : 'غیرفعال کردن اشتراک‌گذاری'}</option>
                    <option value="like_on">{isEn ? 'Enable Like' : 'فعال کردن لایک'}</option>
                    <option value="like_off">{isEn ? 'Disable Like' : 'غیرفعال کردن لایک'}</option>
                  </select>
                  {bulkPermissionAction && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={handleApplyBulkPermission}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer disabled:opacity-50"
                    >
                      {isEn ? 'Apply' : 'اعمال'}
                    </button>
                  )}
                </div>

                {permissions?.canFeatureHome && (
                  <>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void handleBulkUpdate({ featured: true })}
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
                      onClick={() => void handleBulkUpdate({ featured: false })}
                      className={`px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer disabled:opacity-50 ${
                        isLightMode ? 'bg-white border-slate-300 text-slate-700' : 'bg-white/5 border-white/15 text-slate-200'
                      }`}
                    >
                      {isEn ? 'Unfeature' : 'حذف ویژه'}
                    </button>
                  </>
                )}

                {(permissions?.isSuperAdmin || permissions?.canDeleteVideos) && (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void handleBulkDelete()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer disabled:opacity-50"
                  >
                    {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    <span>{isEn ? 'Delete' : 'حذف'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {!loading && videos.length === 0 && (
            <div className={`rounded-2xl border py-14 text-center space-y-2 ${surfaceCls}`}>
              <Film className="w-9 h-9 mx-auto text-slate-500" />
              <div className="text-sm font-semibold">{isEn ? 'No videos found' : 'هیچ ویدیویی ثبت نشده است'}</div>
              <p className={`text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                {isEn
                  ? 'Upload your first corporate video using drag-and-drop above.'
                  : 'اولین ویدیوی سازمانی را از طریق دکمه آپلود یا کشیدن و انداختن اضافه کنید.'}
              </p>
            </div>
          )}

          {videos.length > 0 && viewMode === 'grid' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {paginatedVideos.map((v) => {
                const isSelected = selectedIds.includes(v.id);
                const canSelect = Boolean(v.canEdit || v.canDelete);
                return (
                <div
                  key={v.id}
                  className={`rounded-2xl border overflow-hidden flex flex-col transition ${surfaceCls} ${
                    isSelected ? 'ring-2 ring-blue-500 border-blue-500' : ''
                  }`}
                >
                  <div
                    onClick={() => setPreviewVideo(v)}
                    className="relative aspect-video bg-slate-900 cursor-pointer group"
                  >
                    {v.thumbnailUrl ? (
                      <img src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-600">
                        <Film className="w-8 h-8" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                      <div className="w-11 h-11 rounded-full bg-white/95 text-slate-950 flex items-center justify-center">
                        <Play className="w-5 h-5 fill-current ms-0.5" />
                      </div>
                    </div>
                    {canSelect && (
                      <label
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute top-2 end-2 z-10 w-6 h-6 rounded-md flex items-center justify-center cursor-pointer border backdrop-blur-sm transition ${
                          isSelected
                            ? 'bg-blue-600 border-blue-500'
                            : 'bg-black/55 border-white/40 hover:bg-black/80'
                        }`}
                        title={isEn ? 'Select video' : 'انتخاب ویدیو'}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectVideo(v.id)}
                          className="w-3.5 h-3.5 accent-blue-600 cursor-pointer"
                        />
                      </label>
                    )}
                    {v.durationSeconds > 0 && (
                      <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono tabular-nums">
                        {formatDuration(v.durationSeconds)}
                      </span>
                    )}
                    {(v.featured || v.categoryFeatured) && (
                      <div className="absolute top-2 start-2 flex flex-col items-start gap-1">
                        {v.featured && (
                          <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold inline-flex items-center gap-1 shadow">
                            <Star className="w-3 h-3 fill-current" />
                            {isEn ? 'Home' : 'ویژه صفحه اصلی'}
                          </span>
                        )}
                        {v.categoryFeatured && (
                          <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold inline-flex items-center gap-1 shadow">
                            <Sparkles className="w-3 h-3" />
                            {isEn ? 'Category' : 'ویژه دسته'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className={`text-[11px] flex items-center gap-1.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                        <span className="truncate">{v.categoryName}</span>
                        <span>·</span>
                        <span className={v.visibility === 'private' ? 'text-rose-500 font-medium inline-flex items-center gap-0.5' : ''}>
                          {v.visibility === 'private' && <Lock className="w-3 h-3" />}
                          {getVisibilityLabel(v.visibility)}
                        </span>
                        {v.status === 'draft' && (
                          <>
                            <span>·</span>
                            <span className="text-amber-500 font-medium">{isEn ? 'Draft' : 'پیش‌نویس'}</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-sm font-bold line-clamp-2 leading-snug">{v.title}</h3>
                      <div className={`text-[11px] tabular-nums ${isLightMode ? 'text-slate-500' : 'text-slate-500'}`}>
                        {formatFileSize(v.sizeBytes)} · {v.viewsCount} {isEn ? 'views' : 'بازدید'} · {formatPersianDate(v.createdAt, isEn)}
                      </div>
                    </div>

                    <div className={`flex items-center justify-between gap-2 pt-2.5 border-t ${isLightMode ? 'border-slate-100' : 'border-white/5'}`}>
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => setPreviewVideo(v)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-500 hover:underline cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 shrink-0" />
                          <span>{isEn ? 'Play' : 'پخش'}</span>
                        </button>
                        {canDownloadVideo(v) && (
                          <button
                            type="button"
                            onClick={() => handleDownloadVideo(v)}
                            className={`inline-flex items-center gap-1 text-xs font-medium transition cursor-pointer ${
                              isLightMode
                                ? 'text-slate-600 hover:text-slate-900'
                                : 'text-slate-300 hover:text-white'
                            }`}
                            title={isEn ? 'Download video' : 'دانلود ویدیو'}
                          >
                            <Download className="w-3.5 h-3.5 shrink-0" />
                            <span>{isEn ? 'Download' : 'دانلود'}</span>
                          </button>
                        )}
                      </div>
                      <ActionMenuPortal
                        isLightMode={isLightMode}
                        isRtl={isRtl}
                        ariaLabel={isEn ? 'Video actions' : 'عملیات ویدیو'}
                        items={buildVideoActionItems(v)}
                      />
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}

          {videos.length > 0 && viewMode === 'table' && (
            <div className={`rounded-2xl border overflow-x-auto ${surfaceCls}`}>
              <table className="w-full text-xs">
                <thead className={isLightMode ? 'bg-slate-50 text-slate-600' : 'bg-white/[0.03] text-slate-400'}>
                  <tr>
                    <th className="w-10 px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        disabled={pageSelectableIds.length === 0}
                        checked={allPageSelected}
                        onChange={toggleSelectCurrentPage}
                        aria-label={isEn ? 'Select page videos' : 'انتخاب ویدیوهای این صفحه'}
                      />
                    </th>
                    <th className="text-start font-semibold px-4 py-3">{isEn ? 'Video' : 'ویدیو'}</th>
                    <th className="text-start font-semibold px-4 py-3">{isEn ? 'Category' : 'دسته‌بندی'}</th>
                    <th className="text-start font-semibold px-4 py-3">{isEn ? 'Status' : 'وضعیت'}</th>
                    <th className="text-start font-semibold px-4 py-3">{isEn ? 'Size' : 'حجم'}</th>
                    <th className="text-start font-semibold px-4 py-3">{isEn ? 'Views' : 'بازدید'}</th>
                    <th className="text-end font-semibold px-4 py-3">{isEn ? 'Actions' : 'عملیات'}</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLightMode ? 'divide-slate-100' : 'divide-white/5'}`}>
                  {paginatedVideos.map((v) => {
                    const isSelected = selectedIds.includes(v.id);
                    const canSelect = Boolean(v.canEdit || v.canDelete);
                    return (
                    <tr
                      key={v.id}
                      className={
                        isSelected
                          ? isLightMode
                            ? 'bg-blue-50/70'
                            : 'bg-blue-500/10'
                          : isLightMode
                          ? 'hover:bg-slate-50'
                          : 'hover:bg-white/[0.02]'
                      }
                    >
                      <td className="px-3 py-3 text-center">
                        {canSelect && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectVideo(v.id)}
                          />
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <div className="w-20 aspect-video rounded-md overflow-hidden bg-slate-900 shrink-0">
                            {v.thumbnailUrl && <img src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover" />}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 max-w-[280px]">
                              <span className="font-semibold truncate">{v.title}</span>
                              {v.featured && (
                                <span
                                  className="inline-flex items-center shrink-0 text-amber-500"
                                  title={isEn ? 'Featured on homepage' : 'ویدیو ویژه صفحه اصلی'}
                                >
                                  <Star className="w-3.5 h-3.5 fill-current" />
                                </span>
                              )}
                              {v.categoryFeatured && (
                                <span
                                  className="inline-flex items-center shrink-0 text-blue-500"
                                  title={isEn ? 'Featured in category' : 'ویدیو ویژه دسته‌بندی'}
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{v.department || v.uploadedByName}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">{v.categoryName}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {v.status === 'draft' ? (isEn ? 'Draft' : 'پیش‌نویس') : isEn ? 'Published' : 'منتشرشده'} ·{' '}
                        <span className={v.visibility === 'private' ? 'text-rose-500 font-medium' : ''}>
                          {getVisibilityLabel(v.visibility)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{formatFileSize(v.sizeBytes)}</td>
                      <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{v.viewsCount}</td>
                      <td className="px-4 py-3 text-end whitespace-nowrap">
                        <ActionMenuPortal
                          isLightMode={isLightMode}
                          isRtl={isRtl}
                          ariaLabel={isEn ? 'Video actions' : 'عملیات ویدیو'}
                          items={buildVideoActionItems(v)}
                        />
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Shared hidden cover uploader triggered from 3-dot ActionMenuPortal */}
          <input
            ref={coverInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const targetId = coverTargetVideoIdRef.current;
              const file = e.target.files?.[0];
              if (targetId && file) {
                void handleReplaceThumbnail(targetId, file);
              }
              coverTargetVideoIdRef.current = null;
              e.target.value = '';
            }}
          />

          {/* Pagination Footer */}
          {videos.length > 0 && (
            <div
              className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${surfaceCls}`}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className={`tabular-nums ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                  {isEn
                    ? `Showing ${pageStartIndex + 1}–${pageEndIndex} of ${videos.length}`
                    : `نمایش ${pageStartIndex + 1} تا ${pageEndIndex} از ${videos.length} ویدیو`}
                </span>
                <label className="inline-flex items-center gap-1.5">
                  <span className={isLightMode ? 'text-slate-500' : 'text-slate-400'}>
                    {isEn ? 'Per page:' : 'در هر صفحه:'}
                  </span>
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
                            ? 'bg-blue-600 text-white'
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

      {/* ================= TAB: CATEGORIES & UNITS ================= */}
      {activeTab === 'categories' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className={`text-xs ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
              {isEn
                ? 'Assign a dedicated server folder path and allowed groups/users per category. Permitted owners can also create sub-categories.'
                : 'برای هر دسته‌بندی می‌توانید یک مسیر فولدر اختصاصی روی سرور و لیست کاربران/گروه‌های مجاز تعریف کنید. کاربران مجاز هر دسته می‌توانند زیر دسته‌بندی بسازند.'}
            </p>
            {(permissions?.canManageCategories || permissions?.canCreateCategories || permissions?.isSuperAdmin) && (
              <button
                type="button"
                onClick={() => openCategoryModal()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderPlus className="w-4 h-4" />
                <span>{isEn ? 'New Category' : 'دسته‌بندی جدید'}</span>
              </button>
            )}
          </div>

          <div className="space-y-3">
            {orderedCategories.map(({ category: cat, depth, parentName }) => {
              const restrictedGroupsCount = cat.allowedGroupIds?.length || 0;
              const restrictedUsersCount = cat.allowedUserIds?.length || 0;
              const hasExplicitRestriction = restrictedGroupsCount > 0 || restrictedUsersCount > 0;
              const pathToShow = cat.storagePath || cat.effectiveStoragePath || '';
              return (
                <div
                  key={cat.id}
                  style={depth > 0 ? { marginInlineStart: `${Math.min(depth, 4) * 24}px` } : undefined}
                  className={`rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${surfaceCls} ${
                    depth > 0 ? (isLightMode ? 'border-s-4 border-s-blue-400' : 'border-s-4 border-s-blue-500/70') : ''
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                    <div className="w-24 aspect-[4/3] rounded-xl overflow-hidden bg-slate-900 shrink-0 hidden sm:block">
                      {cat.coverImageUrl ? (
                        <img src={cat.coverImageUrl} alt={cat.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-500">
                          <FolderOpen className="w-6 h-6" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold truncate">
                          {depth > 0 ? `↳ ${cat.name}` : cat.name}
                        </h3>
                        {cat.visibility === 'internal' && (
                          <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        )}
                        {parentName && (
                          <span className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                            ({isEn ? `Sub of ${parentName}` : `زیرمجموعه ${parentName}`})
                          </span>
                        )}
                      </div>
                      <div className={`text-xs flex flex-wrap items-center gap-x-2 gap-y-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                        <span>{cat.ownerDepartment || (isEn ? 'General' : 'عمومی')}</span>
                        <span aria-hidden="true">·</span>
                        <span>{cat.videoCount || 0} {isEn ? 'videos' : 'ویدیو'}</span>
                        {(cat.subcategoryCount || 0) > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{cat.subcategoryCount} {isEn ? 'sub-categories' : 'زیردسته'}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className={`font-mono tabular-nums font-medium ${isLightMode ? 'text-slate-700' : 'text-slate-200'}`}>
                          {isEn ? 'Size:' : 'حجم:'} {formatFileSize(cat.totalSizeBytes ?? cat.sizeBytes ?? 0)}
                          {(cat.totalSizeBytes ?? 0) > (cat.sizeBytes ?? 0) && (
                            <span className="opacity-70 font-sans ms-1">
                              ({isEn ? `direct ${formatFileSize(cat.sizeBytes || 0)}` : `مستقیم ${formatFileSize(cat.sizeBytes || 0)}`})
                            </span>
                          )}
                        </span>
                      </div>
                      {cat.description && (
                        <p className={`text-xs line-clamp-2 leading-relaxed ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                          {cat.description}
                        </p>
                      )}
                      {pathToShow && (
                        <div className={`flex flex-wrap items-center gap-1.5 text-[11px] pt-0.5 ${isLightMode ? 'text-slate-600' : 'text-slate-300'}`}>
                          <HardDrive className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                          <span className="font-mono break-all" dir="ltr">{pathToShow}</span>
                          <span className={isLightMode ? 'text-slate-400' : 'text-slate-500'}>
                            {depth > 0
                              ? isEn
                                ? '(Subfolder of parent)'
                                : '(زیرپوشه داخل دسته والد)'
                              : isEn
                              ? '(Folder under default path)'
                              : '(پوشه داخل مسیر پیش‌فرض)'}
                          </span>
                        </div>
                      )}
                      <div className={`text-[11px] pt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                        {hasExplicitRestriction
                          ? isEn
                            ? `Restricted to ${restrictedGroupsCount} group(s) & ${restrictedUsersCount} user(s)`
                            : `محدود به ${restrictedGroupsCount} گروه و ${restrictedUsersCount} کاربر مجاز`
                          : depth > 0
                          ? isEn
                            ? 'Inherits parent access permissions'
                            : 'دسترسی از دسته‌بندی والد به ارث برده می‌شود'
                          : isEn
                          ? 'Open to all permitted uploaders'
                          : 'مجاز برای همه کاربران دارای مجوز آپلود'}
                      </div>
                    </div>
                  </div>

                  {(cat.canUpload || cat.canCreateSubcategory || cat.canEdit || cat.canDelete) && (
                    <div className={`flex flex-wrap items-center justify-end gap-2 pt-3 border-t ${isLightMode ? 'border-slate-100' : 'border-white/5'}`}>
                      {cat.canUpload && (
                        <button
                          type="button"
                          onClick={() => enterCategoryForUpload(cat.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Open & Upload' : 'ورود و آپلود'}</span>
                        </button>
                      )}
                      {cat.canCreateSubcategory && (
                        <button
                          type="button"
                          onClick={() => openCategoryModal(undefined, cat.id)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                            isLightMode
                              ? 'border-blue-200 text-blue-700 hover:bg-blue-50'
                              : 'border-blue-500/30 text-blue-300 hover:bg-blue-500/10'
                          }`}
                        >
                          <FolderPlus className="w-3.5 h-3.5" />
                          <span>{isEn ? '+ Sub-category' : '+ زیر دسته‌بندی'}</span>
                        </button>
                      )}
                      {cat.canEdit && (
                        <button
                          type="button"
                          onClick={() => openCategoryModal(cat)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${
                            isLightMode ? 'border-slate-200 hover:bg-slate-50' : 'border-white/10 hover:bg-white/5'
                          }`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Edit & Access' : 'ویرایش و دسترسی'}</span>
                        </button>
                      )}
                      {cat.canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteCategory(cat)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Delete' : 'حذف'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= TAB: ACCESS & RBAC ================= */}
      {activeTab === 'access' && (permissions?.isSuperAdmin || permissions?.canManageSettings) && (
        <div className={`rounded-2xl border p-6 space-y-5 ${surfaceCls}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">{isEn ? 'Unit Access & RBAC Overview' : 'خلاصه دسترسی واحدها و سیاست‌های RBAC'}</h2>
              <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                {isEn
                  ? 'Combine global RBAC policies with per-category group ownership so units like HR manage only their own videos.'
                  : 'ترکیب سیاست‌های RBAC پنل و تخصیص مستقیم گروه در هر دسته‌بندی تضمین می‌کند هر واحد فقط ویدیوهای خود را مدیریت کند.'}
              </p>
            </div>
            {onNavigateToRbac && (
              <button
                type="button"
                onClick={onNavigateToRbac}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                {isEn ? 'Open RBAC Settings' : 'مدیریت کامل سیاست‌های RBAC'}
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className={isLightMode ? 'bg-slate-50 text-slate-600' : 'bg-white/[0.03] text-slate-400'}>
                <tr>
                  <th className="text-start font-semibold px-4 py-2.5">{isEn ? 'Policy' : 'سیاست / نقش'}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{isEn ? 'View' : 'مشاهده'}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{isEn ? 'Upload' : 'آپلود'}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{isEn ? 'Edit' : 'ویرایش'}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{isEn ? 'Delete' : 'حذف'}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{isEn ? 'Categories' : 'دسته‌بندی‌ها'}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{isEn ? 'Settings' : 'تنظیمات'}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{isEn ? 'Home Feature' : 'ویژه اصلی'}</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isLightMode ? 'divide-slate-100' : 'divide-white/5'}`}>
                {(subjects?.policies || []).map((p: any) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-medium">{p.name}</td>
                    <td className="px-4 py-2.5">{p.canViewVideoGallery ? '✓' : '—'}</td>
                    <td className="px-4 py-2.5">{p.canUploadVideos ? '✓' : '—'}</td>
                    <td className="px-4 py-2.5">{p.canEditVideos ? '✓' : '—'}</td>
                    <td className="px-4 py-2.5">{p.canDeleteVideos ? '✓' : '—'}</td>
                    <td className="px-4 py-2.5">{p.canManageGalleryCategories ? '✓' : '—'}</td>
                    <td className="px-4 py-2.5">{p.canManageGallerySettings ? '✓' : '—'}</td>
                    <td className="px-4 py-2.5">{p.canFeatureGalleryHome ? '✓' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= MODALS ================= */}
      <GalleryUploadModal
        isOpen={uploadOpen}
        initialFiles={droppedFiles}
        categories={categories}
        defaultCategoryId={activeUploadCategory?.id}
        lockedCategoryId={activeUploadCategory?.id}
        allowedExtensions={uploadLimits.allowedExtensions}
        maxFileSizeMb={uploadLimits.maxFileSizeMb}
        permissions={permissions}
        isLightMode={isLightMode}
        isRtl={isRtl}
        isEn={isEn}
        onClose={() => {
          setUploadOpen(false);
          setDroppedFiles([]);
        }}
        onUploaded={() => void refreshCore()}
      />

      <GoLiveStudioModal
        open={goLiveOpen}
        isLightMode={isLightMode}
        isRtl={isRtl}
        isEn={isEn}
        defaultCategoryId={activeUploadCategory?.id}
        scheduledStream={scheduledToStart}
        onClose={() => {
          setGoLiveOpen(false);
          setScheduledToStart(null);
        }}
        onStreamStarted={(s) => {
          setLiveRefreshSignal((n) => n + 1);
          showToast(
            'success',
            isEn
              ? `Live broadcast "${s.title}" is now on air!`
              : `پخش زنده «${s.title}» با موفقیت شروع شد!`
          );
        }}
        onStreamEnded={() => {
          setLiveRefreshSignal((n) => n + 1);
          showToast(
            'info',
            isEn ? 'Live broadcast ended.' : 'پخش زنده پایان یافت.'
          );
        }}
      />

      <VideoPlayerModal
        video={previewVideo}
        allowDownload={Boolean(previewVideo?.allowDownload !== false || permissions?.isSuperAdmin)}
        isRtl={isRtl}
        isEn={isEn}
        isLightMode={isLightMode}
        onClose={() => setPreviewVideo(null)}
        onSelectVideo={(v) => setPreviewVideo(v)}
      />

      {/* Edit Video Modal (Portal + Blur + Footer Clearance + ModalHeaderControls) */}
      {editingVideo && typeof document !== 'undefined' && createPortal(
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          data-modal-backdrop="true"
          className={`fixed top-0 left-0 right-0 bottom-8 z-[11500] flex items-center justify-center transition-all duration-200 ${
            editVideoMaximized ? 'p-0' : 'bg-black/75 modal-backdrop-blur p-3 sm:p-6'
          }`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingVideo(null);
          }}
        >
          <div
            className={`flex flex-col overflow-hidden transition-all duration-200 ${
              editVideoMaximized
                ? 'w-full h-full max-w-none max-h-full rounded-none border-none'
                : 'w-full max-w-xl max-h-[88vh] rounded-2xl border shadow-2xl'
            } ${surfaceCls}`}
          >
            <div className={`flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0 ${isLightMode ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.02]'}`}>
              <h3 className="text-sm font-bold">{isEn ? 'Edit Video Details' : 'ویرایش مشخصات ویدیو'}</h3>
              <ModalHeaderControls
                onClose={() => setEditingVideo(null)}
                onMaximizeToggle={() => setEditVideoMaximized((prev) => !prev)}
                isMaximized={editVideoMaximized}
                isLightMode={isLightMode}
                isEn={isEn}
              />
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3.5 text-xs">
              <div className="space-y-1">
                <label className="font-semibold">{isEn ? 'Title' : 'عنوان ویدیو'}</label>
                <input
                  type="text"
                  value={videoForm.title}
                  onChange={(e) => setVideoForm({ ...videoForm, title: e.target.value })}
                  className={`w-full px-3 py-2 rounded-lg border outline-none ${inputCls}`}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold">{isEn ? 'Category' : 'دسته‌بندی'}</label>
                  <select
                    value={videoForm.categoryId}
                    onChange={(e) => setVideoForm({ ...videoForm, categoryId: e.target.value })}
                    className={`w-full px-3 py-2 rounded-lg border outline-none ${inputCls}`}
                  >
                    <option value="">{isEn ? 'Uncategorized' : 'بدون دسته‌بندی'}</option>
                    {orderedCategories.map(({ category: c, depth }) => (
                      <option key={c.id} value={c.id}>
                        {formatIndentedCategoryLabel(c.name, depth)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="flex items-center gap-1.5 font-semibold">
                    <span>{isEn ? 'Visibility' : 'سطح نمایش'}</span>
                    <FieldInfoTooltip
                      title={isEn ? 'Video Visibility' : 'سطح نمایش ویدیو'}
                      whatIsIt={
                        isEn
                          ? 'Controls who is allowed to view and stream this video.'
                          : 'تعیین می‌کند چه کسانی مجاز به دیدن و پخش این ویدیو هستند.'
                      }
                      whyNeeded={
                        isEn
                          ? 'Keeps internal or personal videos hidden from the public homepage.'
                          : 'ویدیوهای داخلی یا شخصی را از دید عموم مخفی نگه می‌دارد.'
                      }
                      example={
                        isEn
                          ? 'Public · Internal (signed-in) · Only Me (uploader & super admin).'
                          : 'عمومی · داخلی (لاگین‌شده) · فقط خودم (آپلودکننده و سوپرادمین).'
                      }
                      isLightMode={isLightMode}
                      isEn={isEn}
                    />
                  </label>
                  <select
                    value={videoForm.visibility}
                    onChange={(e) =>
                      setVideoForm({
                        ...videoForm,
                        visibility:
                          e.target.value === 'private'
                            ? 'private'
                            : e.target.value === 'internal'
                            ? 'internal'
                            : 'public',
                      })
                    }
                    className={`w-full px-3 py-2 rounded-lg border outline-none ${inputCls}`}
                  >
                    <option value="public">{isEn ? 'Public' : 'عمومی (صفحه اصلی)'}</option>
                    <option value="internal">{isEn ? 'Internal' : 'داخلی (فقط لاگین‌شده)'}</option>
                    <option value="private">{isEn ? 'Only Me (Private)' : 'فقط خودم (خصوصی)'}</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="font-semibold">{isEn ? 'Description' : 'توضیحات'}</label>
                <textarea
                  rows={3}
                  value={videoForm.description}
                  onChange={(e) => setVideoForm({ ...videoForm, description: e.target.value })}
                  className={`w-full px-3 py-2 rounded-lg border outline-none resize-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">{isEn ? 'Tags (comma separated)' : 'تگ‌ها (با ویرگول جدا کنید)'}</label>
                <input
                  type="text"
                  value={videoForm.tagsInput}
                  onChange={(e) => setVideoForm({ ...videoForm, tagsInput: e.target.value })}
                  className={`w-full px-3 py-2 rounded-lg border outline-none ${inputCls}`}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold">{isEn ? 'Department' : 'واحد سازمانی'}</label>
                  <input
                    type="text"
                    value={videoForm.department}
                    onChange={(e) => setVideoForm({ ...videoForm, department: e.target.value })}
                    className={`w-full px-3 py-2 rounded-lg border outline-none ${inputCls}`}
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold">{isEn ? 'Speaker / Author' : 'ارائه‌دهنده / مدرس'}</label>
                  <input
                    type="text"
                    value={videoForm.speaker}
                    onChange={(e) => setVideoForm({ ...videoForm, speaker: e.target.value })}
                    className={`w-full px-3 py-2 rounded-lg border outline-none ${inputCls}`}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={videoForm.status === 'draft'}
                    onChange={(e) => setVideoForm({ ...videoForm, status: e.target.checked ? 'draft' : 'published' })}
                  />
                  <span>{isEn ? 'Draft (hidden from public)' : 'پیش‌نویس (عدم نمایش عمومی)'}</span>
                </label>
                {videoForm.categoryId && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={videoForm.categoryFeatured}
                      onChange={(e) => setVideoForm({ ...videoForm, categoryFeatured: e.target.checked })}
                    />
                    <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                    <span>{isEn ? 'Featured in this category' : 'ویدیوی ویژه این دسته‌بندی'}</span>
                  </label>
                )}
                {permissions?.canFeatureHome && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={videoForm.featured}
                      onChange={(e) => setVideoForm({ ...videoForm, featured: e.target.checked })}
                    />
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-current" />
                    <span>{isEn ? 'Featured on homepage hero' : 'نمایش ویژه در صفحه اصلی'}</span>
                  </label>
                )}
              </div>

              {/* Per-video Interaction Permissions */}
              <div
                className={`space-y-2 pt-3 border-t ${
                  isLightMode ? 'border-slate-200' : 'border-white/10'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <span>{isEn ? 'Viewer Permissions' : 'مجوزهای تعامل بیننده'}</span>
                  <FieldInfoTooltip
                    title={isEn ? 'Viewer Permissions' : 'مجوزهای تعامل بیننده'}
                    whatIsIt={
                      isEn
                        ? 'Controls whether users can download, share links, or like this video.'
                        : 'تعیین می‌کند کاربران مجاز به دانلود فایل، کپی لینک اشتراک یا پسندیدن این ویدیو باشند.'
                    }
                    whyNeeded={
                      isEn
                        ? 'Lets owners restrict confidential videos to online streaming only.'
                        : 'امکان محدود کردن ویدیوهای حساس به پخش آنلاین بدون دانلود را فراهم می‌کند.'
                    }
                    example={
                      isEn
                        ? 'Turn off Allow Download to disable the download button and endpoint.'
                        : 'با غیرفعال کردن دانلود، دکمه و مسیر دانلود مسدود می‌شود.'
                    }
                    isLightMode={isLightMode}
                    isEn={isEn}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-5">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={videoForm.allowDownload}
                      onChange={(e) => setVideoForm({ ...videoForm, allowDownload: e.target.checked })}
                    />
                    <span>{isEn ? 'Allow Download' : 'اجازه دانلود'}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={videoForm.allowShare}
                      onChange={(e) => setVideoForm({ ...videoForm, allowShare: e.target.checked })}
                    />
                    <span>{isEn ? 'Allow Share' : 'اجازه اشتراک‌گذاری'}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={videoForm.allowLike}
                      onChange={(e) => setVideoForm({ ...videoForm, allowLike: e.target.checked })}
                    />
                    <span>{isEn ? 'Allow Like' : 'اجازه لایک'}</span>
                  </label>
                </div>
              </div>
            </div>
            <div className={`flex justify-end gap-2 px-5 py-3.5 border-t shrink-0 ${isLightMode ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.02]'}`}>
              <button type="button" onClick={() => setEditingVideo(null)} className={`px-4 py-2 rounded-lg text-xs border cursor-pointer ${isLightMode ? 'border-slate-300' : 'border-white/15'}`}>
                {isEn ? 'Cancel' : 'انصراف'}
              </button>
              <button
                type="button"
                disabled={savingVideo}
                onClick={() => void handleSaveVideoEdit()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
              >
                {savingVideo ? (isEn ? 'Saving...' : 'در حال ذخیره...') : isEn ? 'Save Changes' : 'ذخیره تغییرات'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Category Create / Edit Modal (Portal + Blur + Footer Clearance + ModalHeaderControls) */}
      {catModalOpen && typeof document !== 'undefined' && (() => {
        const isGlobalCatAdmin = Boolean(permissions?.isSuperAdmin || permissions?.canManageCategories);
        const excludedParentIds = editingCat ? getDescendantIdSet(editingCat.id, categories) : new Set<string>();
        const parentCandidates = orderedCategories.filter(
          ({ category: c }) => !excludedParentIds.has(c.id) && (isGlobalCatAdmin || c.canCreateSubcategory)
        );
        const selectedParent = catForm.parentId ? categories.find((c) => c.id === catForm.parentId) : null;
        return createPortal(
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            data-modal-backdrop="true"
            className={`fixed top-0 left-0 right-0 bottom-8 z-[11500] flex items-center justify-center transition-all duration-200 ${
              catModalMaximized ? 'p-0' : 'bg-black/75 modal-backdrop-blur p-3 sm:p-6'
            }`}
            onClick={(e) => {
              if (e.target === e.currentTarget) setCatModalOpen(false);
            }}
          >
            <div
              className={`flex flex-col overflow-hidden transition-all duration-200 ${
                catModalMaximized
                  ? 'w-full h-full max-w-none max-h-full rounded-none border-none'
                  : 'w-full max-w-2xl max-h-[88vh] rounded-2xl border shadow-2xl'
              } ${surfaceCls}`}
            >
              <div className={`flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0 ${isLightMode ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.02]'}`}>
                <h3 className="text-sm font-bold">
                  {editingCat
                    ? isEn
                      ? 'Edit Category'
                      : 'ویرایش دسته‌بندی'
                    : catForm.parentId
                    ? isEn
                      ? 'New Sub-category'
                      : 'ایجاد زیر دسته‌بندی جدید'
                    : isEn
                    ? 'New Category'
                    : 'ایجاد دسته‌بندی جدید'}
                </h3>
                <ModalHeaderControls
                  onClose={() => setCatModalOpen(false)}
                  onMaximizeToggle={() => setCatModalMaximized((prev) => !prev)}
                  isMaximized={catModalMaximized}
                  isLightMode={isLightMode}
                  isEn={isEn}
                />
              </div>
              <div className="flex-1 p-5 overflow-y-auto space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-semibold">{isEn ? 'Category Name' : 'نام دسته‌بندی'}</label>
                    <input
                      type="text"
                      value={catForm.name}
                      onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                      placeholder={isEn ? 'e.g. Human Resources' : 'مثلاً منابع انسانی'}
                      className={`w-full px-3 py-2 rounded-lg border outline-none ${inputCls}`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold">{isEn ? 'Owner Department' : 'واحد مسئول'}</label>
                    <input
                      type="text"
                      value={catForm.ownerDepartment}
                      onChange={(e) => setCatForm({ ...catForm, ownerDepartment: e.target.value })}
                      placeholder={isEn ? 'e.g. HR Dept' : 'مثلاً واحد منابع انسانی'}
                      className={`w-full px-3 py-2 rounded-lg border outline-none ${inputCls}`}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="flex items-center gap-1.5 font-semibold">
                    <span>{isEn ? 'Parent Category' : 'دسته‌بندی والد (برای ساخت زیردسته)'}</span>
                    <FieldInfoTooltip
                      title={isEn ? 'Parent Category' : 'دسته‌بندی والد'}
                      whatIsIt={
                        isEn
                          ? 'Optional parent folder under which this category will be nested.'
                          : 'دسته‌بندی بالادستی که این پوشه به‌صورت زیرمجموعه در داخل آن قرار می‌گیرد.'
                      }
                      whyNeeded={
                        isEn
                          ? 'Automatically nests the server directory and inherits access rules from the parent when not overridden.'
                          : 'پوشه سرور را خودکار داخل والد می‌سازد و در صورت نداشتن محدودیت اختصاصی، دسترسی را از والد به ارث می‌برد.'
                      }
                      example={isEn ? 'Training → Onboarding' : 'آموزش‌ها → بدو استخدام'}
                      isLightMode={isLightMode}
                      isEn={isEn}
                    />
                  </label>
                  <select
                    value={catForm.parentId}
                    disabled={!isGlobalCatAdmin && Boolean(editingCat || (catForm.parentId && !permissions?.canCreateCategories))}
                    onChange={(e) => setCatForm({ ...catForm, parentId: e.target.value })}
                    className={`w-full px-3 py-2 rounded-lg border outline-none disabled:opacity-60 ${inputCls}`}
                  >
                    {(isGlobalCatAdmin || (Boolean(permissions?.canCreateCategories) && !editingCat) || (Boolean(editingCat) && !editingCat?.parentId)) && (
                      <option value="">{isEn ? 'None (Top-level category)' : 'ندارد (دسته‌بندی اصلی)'}</option>
                    )}
                    {parentCandidates.map(({ category: c, depth }) => (
                      <option key={c.id} value={c.id}>
                        {formatIndentedCategoryLabel(c.name, depth)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold">{isEn ? 'Description' : 'توضیحات'}</label>
                  <textarea
                    rows={2}
                    value={catForm.description}
                    onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
                    className={`w-full px-3 py-2 rounded-lg border outline-none resize-none ${inputCls}`}
                  />
                </div>

                {/* Automatic Nested Folder Name inside Parent / Default Storage Path */}
                {(() => {
                  const baseDir = (
                    selectedParent?.effectiveStoragePath ||
                    defaultStoragePath ||
                    '/data/video_gallery'
                  ).replace(/[\\/]+$/, '');
                  const previewSegment =
                    catForm.storagePath
                      .trim()
                      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
                      .replace(/\s+/g, '-')
                      .replace(/^-+|-+$/g, '') ||
                    editingCat?.folderName ||
                    catForm.slug.trim() ||
                    catForm.name
                      .trim()
                      .toLowerCase()
                      .replace(/[^\p{L}\p{N}]+/gu, '-')
                      .replace(/^-+|-+$/g, '') ||
                    'folder';
                  const fullPreview = `${baseDir}/${previewSegment}`;
                  return (
                    <div className={`space-y-2 p-3.5 rounded-xl border ${isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.02] border-white/10'}`}>
                      <label className="font-semibold flex items-center gap-1.5">
                        <HardDrive className="w-3.5 h-3.5 text-blue-500" />
                        <span>
                          {selectedParent
                            ? isEn
                              ? 'Subfolder Name inside Parent (optional)'
                              : 'نام پوشه داخل دسته‌بندی والد (اختیاری)'
                            : isEn
                            ? 'Folder Name inside Default Path (optional)'
                            : 'نام پوشه داخل مسیر پیش‌فرض سرور (اختیاری)'}
                        </span>
                        <FieldInfoTooltip
                          title={isEn ? 'Server Subfolder Name' : 'نام پوشه سرور'}
                          whatIsIt={
                            isEn
                              ? 'Single directory segment created automatically under the parent or default video path.'
                              : 'نام تک‌پوشه‌ای که به‌صورت خودکار داخل مسیر والد یا مسیر پیش‌فرض سرور ساخته می‌شود.'
                          }
                          whyNeeded={
                            isEn
                              ? 'Keeps uploaded files organized cleanly on disk without allowing path traversal.'
                              : 'فایل‌ها را روی دیسک منظم نگه می‌دارد و از ورود مسیرهای خارج از ریشه جلوگیری می‌کند.'
                          }
                          example="hr-onboarding"
                          isLightMode={isLightMode}
                          isEn={isEn}
                        />
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={catForm.storagePath}
                        onChange={(e) => setCatForm({ ...catForm, storagePath: e.target.value })}
                        placeholder={editingCat?.folderName || previewSegment}
                        className={`w-full px-3 py-2 rounded-lg border font-mono text-[11px] outline-none ${inputCls}`}
                      />
                      <div className={`text-[11px] space-y-1 ${isLightMode ? 'text-slate-600' : 'text-slate-300'}`}>
                        <div>
                          {isEn ? 'Auto-created folder path on server:' : 'مسیر نهایی که خودکار روی سرور ساخته می‌شود:'}
                        </div>
                        <div
                          dir="ltr"
                          className={`font-mono px-2.5 py-1.5 rounded-lg border break-all ${
                            isLightMode
                              ? 'bg-white border-slate-200 text-blue-700'
                              : 'bg-black/40 border-white/10 text-blue-300'
                          }`}
                        >
                          {fullPreview}
                        </div>
                        <p className={`leading-relaxed ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                          {isEn
                            ? 'Enter a single folder name only (no / or ..). Leave empty to generate it automatically from the category name.'
                            : 'فقط نام یک پوشه را وارد کنید (بدون / یا ..). اگر خالی بگذارید به‌صورت خودکار داخل مسیر والد یا پیش‌فرض ساخته می‌شود.'}
                        </p>
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="flex items-center gap-1.5 font-semibold">
                      <span>{isEn ? 'Visibility' : 'وضعیت نمایش'}</span>
                      <FieldInfoTooltip
                        title={isEn ? 'Category Visibility' : 'وضعیت نمایش دسته‌بندی'}
                        whatIsIt={
                          isEn
                            ? 'Default visibility applied to this category on the portal.'
                            : 'سطح نمایش پیش‌فرض این دسته‌بندی در پورتال.'
                        }
                        whyNeeded={
                          isEn
                            ? 'Restricts internal department folders to authenticated users only.'
                            : 'دسته‌بندی‌های داخلی واحدها را فقط برای کاربران لاگین‌شده نمایش می‌دهد.'
                        }
                        example={isEn ? 'Public or Internal.' : 'عمومی یا داخلی.'}
                        isLightMode={isLightMode}
                        isEn={isEn}
                      />
                    </label>
                    <select
                      disabled={!isGlobalCatAdmin}
                      value={catForm.visibility}
                      onChange={(e) => setCatForm({ ...catForm, visibility: e.target.value === 'internal' ? 'internal' : 'public' })}
                      className={`w-full px-3 py-2 rounded-lg border outline-none disabled:opacity-60 ${inputCls}`}
                    >
                      <option value="public">{isEn ? 'Public (Visible to all staff)' : 'عمومی (نمایش در صفحه اصلی)'}</option>
                      <option value="internal">{isEn ? 'Internal (Signed-in users only)' : 'داخلی (فقط کاربران لاگین‌شده)'}</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold">{isEn ? 'Accent Color' : 'رنگ شاخص'}</label>
                    <div className="flex items-center gap-2 pt-1.5">
                      {COLOR_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setCatForm({ ...catForm, color: opt.id })}
                          className={`w-6 h-6 rounded-full ${opt.cls} cursor-pointer transition ${
                            catForm.color === opt.id ? 'ring-2 ring-offset-2 ring-blue-500' : 'opacity-70 hover:opacity-100'
                          }`}
                          title={isEn ? opt.labelEn : opt.labelFa}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Group-level and User-level upload & folder permissions */}
                {isGlobalCatAdmin && subjects && (subjects.localGroups.length > 0 || subjects.adGroups.length > 0) && (
                  <div className={`space-y-2 pt-3 border-t ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
                    <label className="font-semibold block">
                      {isEn
                        ? 'Restrict folder upload & management to selected groups'
                        : 'محدود کردن دسترسی آپلود و مدیریت این فولدر به گروه‌های انتخاب‌شده'}
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto p-1">
                      {subjects.localGroups.map((g) => (
                        <label
                          key={g.id}
                          className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer ${
                            catForm.allowedGroupIds.includes(g.id)
                              ? 'border-blue-500 bg-blue-500/10'
                              : isLightMode
                              ? 'border-slate-200 hover:bg-slate-50'
                              : 'border-white/10 hover:bg-white/5'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={catForm.allowedGroupIds.includes(g.id)}
                            onChange={() => toggleGroupInCat(g.id)}
                          />
                          <span className="truncate">{g.name}</span>
                        </label>
                      ))}
                      {subjects.adGroups.map((g) => (
                        <label
                          key={g.id}
                          className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer ${
                            catForm.allowedGroupIds.includes(g.id)
                              ? 'border-blue-500 bg-blue-500/10'
                              : isLightMode
                              ? 'border-slate-200 hover:bg-slate-50'
                              : 'border-white/10 hover:bg-white/5'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={catForm.allowedGroupIds.includes(g.id)}
                            onChange={() => toggleGroupInCat(g.id)}
                          />
                          <span className="truncate">{g.name} (AD)</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {isGlobalCatAdmin && subjects && subjects.users.length > 0 && (
                  <div className={`space-y-2 pt-3 border-t ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
                    <label className="font-semibold block">
                      {isEn
                        ? 'Allow specific individual users (optional)'
                        : 'اعطای دسترسی به کاربران مشخص (اختیاری)'}
                    </label>
                    <p className={`text-[11px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                      {isEn
                        ? 'If both groups and users are empty, all permitted uploaders (or parent owners for sub-categories) can upload.'
                        : 'اگر هر دو لیست گروه و کاربر خالی باشد، تمام آپلودکنندگان مجاز (یا کاربران مجاز دسته والد) دسترسی خواهند داشت.'}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto p-1">
                      {subjects.users.map((u) => {
                        const checked = catForm.allowedUserIds.includes(u.id) || catForm.allowedUserIds.includes(u.username);
                        return (
                          <label
                            key={u.id}
                            className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer ${
                              checked
                                ? 'border-blue-500 bg-blue-500/10'
                                : isLightMode
                                ? 'border-slate-200 hover:bg-slate-50'
                                : 'border-white/10 hover:bg-white/5'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleUserInCat(u.id)}
                            />
                            <span className="truncate">{u.fullName || u.username}</span>
                            <span className={`text-[10px] font-mono ${isLightMode ? 'text-slate-400' : 'text-slate-500'}`}>
                              @{u.username}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
              <div className={`flex justify-end gap-2 px-5 py-3.5 border-t shrink-0 ${isLightMode ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.02]'}`}>
                <button type="button" onClick={() => setCatModalOpen(false)} className={`px-4 py-2 rounded-lg text-xs border cursor-pointer ${isLightMode ? 'border-slate-300' : 'border-white/15'}`}>
                  {isEn ? 'Cancel' : 'انصراف'}
                </button>
                <button
                  type="button"
                  disabled={savingCat}
                  onClick={() => void handleSaveCategory()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {savingCat ? (isEn ? 'Saving...' : 'در حال ذخیره...') : isEn ? 'Save Category' : 'ذخیره دسته‌بندی'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* Standard Universal Delete Confirmation Modal (Rule 18 / MODAL_GUIDELINES §6) */}
      {(() => {
        if (!deleteTarget) return null;
        let title = '';
        let itemName = '';
        let message = '';
        let warningText = '';
        const chips: DeleteConfirmChip[] = [];

        if (deleteTarget.type === 'video') {
          const v = deleteTarget.video;
          title = isEn ? 'Delete Video' : 'حذف ویدیو';
          itemName = v.title;
          message = isEn
            ? 'You are about to permanently delete this video file and its metadata from the server.'
            : 'ویدیوی زیر همراه با فایل روی سرور و اطلاعات آن به‌صورت کامل حذف خواهد شد:';
          warningText = isEn
            ? 'The video file and thumbnail will be permanently removed from disk and cannot be restored.'
            : 'فایل ویدیو و تصویر کاور از روی سرور پاک می‌شوند و این عملیات غیرقابل بازگشت است.';
          if (v.categoryName) chips.push({ label: v.categoryName });
          chips.push({ label: formatFileSize(v.sizeBytes), mono: true });
          if (v.durationSeconds > 0) chips.push({ label: formatDuration(v.durationSeconds), mono: true });
        } else if (deleteTarget.type === 'category') {
          const cat = deleteTarget.category;
          title = isEn ? 'Delete Category' : 'حذف دسته‌بندی';
          itemName = cat.name;
          message =
            cat.videoCount && cat.videoCount > 0
              ? isEn
                ? `This category contains ${cat.videoCount} video(s). They will be moved to Uncategorized.`
                : `این دسته‌بندی دارای ${cat.videoCount} ویدیو است که پس از حذف به حالت بدون دسته‌بندی منتقل می‌شوند.`
              : isEn
              ? 'You are about to delete the following category:'
              : 'دسته‌بندی زیر حذف خواهد شد:';
          warningText = isEn
            ? 'This action cannot be undone.'
            : 'این عملیات غیرقابل بازگشت است.';
          chips.push({ label: `${cat.videoCount || 0} ${isEn ? 'videos' : 'ویدیو'}`, mono: true });
          if (cat.subcategoryCount) {
            chips.push({ label: `${cat.subcategoryCount} ${isEn ? 'sub-categories' : 'زیردسته'}`, mono: true });
          }
          chips.push({ label: formatFileSize(cat.totalSizeBytes ?? cat.sizeBytes ?? 0), mono: true });
          if (cat.effectiveStoragePath || cat.storagePath) {
            chips.push({ label: cat.effectiveStoragePath || cat.storagePath || '', mono: true });
          }
        } else {
          const idsSet = new Set(deleteTarget.videoIds);
          const totalBytes = videos
            .filter((v) => idsSet.has(v.id))
            .reduce((acc, v) => acc + (v.sizeBytes || 0), 0);
          title = isEn ? 'Delete Selected Videos' : 'حذف دسته‌جمعی ویدیوها';
          itemName = isEn
            ? `${deleteTarget.videoIds.length} selected video(s)`
            : `${deleteTarget.videoIds.length} ویدیوی انتخاب‌شده`;
          message = isEn
            ? 'All selected videos and their media files on disk will be permanently deleted.'
            : 'تمامی ویدیوهای انتخاب‌شده همراه با فایل‌هایشان روی سرور حذف خواهند شد.';
          warningText = isEn
            ? 'This bulk deletion is permanent and cannot be undone.'
            : 'حذف دسته‌جمعی دائمی و غیرقابل بازگشت است.';
          chips.push({ label: `${deleteTarget.videoIds.length} ${isEn ? 'items' : 'مورد'}`, mono: true });
          if (totalBytes > 0) chips.push({ label: formatFileSize(totalBytes), mono: true });
        }

        return (
          <DeleteConfirmModal
            isOpen={true}
            title={title}
            itemName={itemName}
            message={message}
            warningText={warningText}
            chips={chips}
            isDeleting={isDeleting}
            isLightMode={isLightMode}
            isRtl={isRtl}
            isEn={isEn}
            onCancel={() => {
              if (!isDeleting) setDeleteTarget(null);
            }}
            onConfirm={executeConfirmedDelete}
          />
        );
      })()}
    </div>
  );
};
