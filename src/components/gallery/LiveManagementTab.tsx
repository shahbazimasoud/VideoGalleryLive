import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Radio,
  Search,
  RefreshCw,
  Play,
  Square,
  Pencil,
  Trash2,
  Link2,
  Globe,
  Lock,
  Users,
  Eye,
  Heart,
  Clock,
  Smartphone,
  Laptop,
  MessageSquare,
  Loader2,
  X,
  EyeOff,
  Smile,
  Film,
  Headphones,
  UploadCloud,
  CheckCircle2,
  CalendarClock,
  Bell,
} from 'lucide-react';
import { useScrollLock } from '../../utils/useScrollLock';
import {
  buildLiveShareUrl,
  bulkManageLiveStreamsApi,
  DEFAULT_LIVE_REACTIONS,
  deleteLiveStreamApi,
  deleteManageLiveCommentApi,
  endLiveStreamApi,
  fetchManageLiveComments,
  fetchManageLiveStreams,
  formatLiveDuration,
  LiveBulkAction,
  LiveChatMessageDto,
  LiveManageStats,
  LiveStreamDto,
  LiveStreamVisibility,
  publishLiveStreamApi,
  updateLiveStreamApi,
} from '../../services/liveApi';
import { formatFileSize, formatPersianDate } from '../../services/galleryApi';
import { ActionMenuPortal, ActionMenuItem } from '../common/ActionMenuPortal';
import { DeleteConfirmModal, DeleteConfirmChip } from '../common/DeleteConfirmModal';
import { LiveStreamViewerModal } from './LiveStreamViewerModal';
import { useLiveAudioBackground } from '../podcasts/LiveAudioBackgroundContext';
import { ReactionPicker } from './LiveReactions';
import { ScheduleLiveModal } from './ScheduleLiveModal';
import { formatScheduledDateTime } from '../../utils/liveReminders';
import { AppToastMessage } from '../common/AppToast';

interface LiveManagementTabProps {
  kind?: 'video' | 'podcast';
  isLightMode: boolean;
  isRtl: boolean;
  isEn: boolean;
  canGoLive: boolean;
  refreshSignal?: number;
  onOpenGoLive: (scheduledStream?: LiveStreamDto) => void;
  onNotify: (type: AppToastMessage['type'], message: string) => void;
  onStatsChange?: (stats: LiveManageStats) => void;
}

export const LiveManagementTab: React.FC<LiveManagementTabProps> = ({
  kind = 'video',
  isLightMode,
  isRtl,
  isEn,
  canGoLive,
  refreshSignal = 0,
  onOpenGoLive,
  onNotify,
  onStatsChange,
}) => {
  const isPodcast = kind === 'podcast';
  const { openLivePodcast } = useLiveAudioBackground();
  const [streams, setStreams] = useState<LiveStreamDto[]>([]);
  const [stats, setStats] = useState<LiveManageStats>({
    total: 0,
    liveCount: 0,
    scheduledCount: 0,
    endedCount: 0,
    totalViews: 0,
    totalLikes: 0,
    totalComments: 0,
    peakViewers: 0,
  });
  const [canManageAll, setCanManageAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'scheduled' | 'live' | 'ended'>('all');
  const [visFilter, setVisFilter] = useState<'all' | 'public' | 'internal'>('all');
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const [viewingStream, setViewingStream] = useState<LiveStreamDto | null>(null);
  const handleInspectStream = (stream: LiveStreamDto) => {
    if (stream.streamKind === 'podcast' || isPodcast) {
      openLivePodcast(stream);
    } else {
      setViewingStream(stream);
    }
  };
  const [editingStream, setEditingStream] = useState<LiveStreamDto | null>(null);
  const [editForm, setEditForm] = useState({
    title: '',
    description: '',
    visibility: 'public' as LiveStreamVisibility,
    showOnHome: true,
    allowChat: true,
    allowLikes: true,
    allowReactions: true,
    allowGuestRequests: true,
    allowedReactions: [...DEFAULT_LIVE_REACTIONS],
    scheduledForLocal: '',
    reminderLeadMinutes: 15,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const [commentsStream, setCommentsStream] = useState<LiveStreamDto | null>(null);
  const [commentsList, setCommentsList] = useState<LiveChatMessageDto[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentSearch, setCommentSearch] = useState('');
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);

  const [endingStream, setEndingStream] = useState<LiveStreamDto | null>(null);
  const [endingBusy, setEndingBusy] = useState(false);

  const [deletingStream, setDeletingStream] = useState<LiveStreamDto | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [publishingStreamId, setPublishingStreamId] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState<LiveBulkAction | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<'end' | 'delete' | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  useScrollLock(Boolean(editingStream || commentsStream || endingStream || bulkConfirm === 'end'));

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const onStatsChangeRef = useRef(onStatsChange);
  onStatsChangeRef.current = onStatsChange;
  const reqSeqRef = useRef(0);

  const computeStatsFromList = useCallback((list: LiveStreamDto[]): LiveManageStats => ({
    total: list.length,
    liveCount: list.filter((s) => s.status === 'live').length,
    scheduledCount: list.filter((s) => s.status === 'scheduled').length,
    endedCount: list.filter((s) => s.status === 'ended').length,
    totalViews: list.reduce((sum, s) => sum + (Number(s.totalViews) || 0), 0),
    totalLikes: list.reduce((sum, s) => sum + (Number(s.likesCount) || 0), 0),
    totalComments: list.reduce((sum, s) => sum + (Number(s.commentsCount) || 0), 0),
    peakViewers: list.reduce((max, s) => Math.max(max, Number(s.peakViewers) || 0), 0),
  }), []);

  const loadStreams = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    try {
      const data = await fetchManageLiveStreams({ status: 'all', kind });
      if (seq !== reqSeqRef.current) return;
      setStreams(data.streams || []);
      setStats(data.stats);
      setCanManageAll(Boolean(data.canManageAll));
      onStatsChangeRef.current?.(data.stats);
    } catch (err: any) {
      if (seq !== reqSeqRef.current) return;
      onNotifyRef.current(
        'error',
        err?.message || (isEn ? 'Failed to load live broadcasts.' : 'خطا در دریافت لیست پخش‌های زنده.')
      );
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isEn, kind]);

  useEffect(() => {
    void loadStreams();
  }, [loadStreams, refreshSignal]);

  // Drop deleted or missing stream IDs from selection when list updates
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(streams.map((s) => s.id));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [streams]);

  const filteredStreams = useMemo(() => {
    const q = search.trim().toLowerCase();
    return streams.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (visFilter !== 'all' && s.visibility !== visFilter) return false;
      if (q) {
        const hay = `${s.title} ${s.description} ${s.categoryName} ${s.hostFullName} ${s.hostUsername}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [streams, search, statusFilter, visFilter]);

  const selectedFilteredCount = useMemo(
    () => filteredStreams.reduce((count, s) => (selectedIds.has(s.id) ? count + 1 : count), 0),
    [filteredStreams, selectedIds]
  );
  const allFilteredSelected =
    filteredStreams.length > 0 && selectedFilteredCount === filteredStreams.length;
  const someFilteredSelected =
    selectedFilteredCount > 0 && selectedFilteredCount < filteredStreams.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const selectedLiveCount = useMemo(
    () => streams.reduce((count, s) => (selectedIds.has(s.id) && s.status === 'live' ? count + 1 : count), 0),
    [streams, selectedIds]
  );

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredStreams.forEach((s) => next.delete(s.id));
      } else {
        filteredStreams.forEach((s) => next.add(s.id));
      }
      return next;
    });
  };

  const toggleSelectOne = (streamId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(streamId)) next.delete(streamId);
      else next.add(streamId);
      return next;
    });
  };

  const runBulkAction = async (action: LiveBulkAction) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy(action);
    try {
      const res = await bulkManageLiveStreamsApi(ids, action);
      const updatedMap = new Map((res.updatedStreams || []).map((s) => [s.id, s]));
      const removedSet = action === 'delete' ? new Set(res.updatedIds || []) : null;

      setStreams((prev) => {
        const nextList = removedSet
          ? prev.filter((s) => !removedSet.has(s.id))
          : prev.map((s) => updatedMap.get(s.id) || s);
        const nextStats = computeStatsFromList(nextList);
        setStats(nextStats);
        onStatsChangeRef.current?.(nextStats);
        return nextList;
      });

      setSelectedIds(new Set());
      setBulkConfirm(null);

      const count = res.updatedIds?.length || 0;
      const skipped = res.skippedIds?.length || 0;
      const skippedSuffix = skipped > 0
        ? isEn
          ? ` (${skipped} skipped)`
          : ` (${skipped} مورد رد شد)`
        : '';

      if (count === 0) {
        onNotify(
          'info',
          isEn
            ? 'No broadcasts were updated.'
            : 'هیچ پخش زنده‌ای تغییر نکرد.'
        );
      } else {
        const msgMap: Record<LiveBulkAction, string> = isEn
          ? {
              show_home: `${count} broadcast(s) enabled on homepage.${skippedSuffix}`,
              hide_home: `${count} broadcast(s) hidden from homepage.${skippedSuffix}`,
              set_public: `${count} broadcast(s) set to Public.${skippedSuffix}`,
              set_internal: `${count} broadcast(s) set to Internal.${skippedSuffix}`,
              end: `${count} live broadcast(s) ended.${skippedSuffix}`,
              delete: `${count} broadcast(s) deleted permanently.${skippedSuffix}`,
            }
          : {
              show_home: `نمایش ${count} پخش زنده در صفحه اصلی فعال شد.${skippedSuffix}`,
              hide_home: `نمایش ${count} پخش زنده در صفحه اصلی غیرفعال شد.${skippedSuffix}`,
              set_public: `دسترسی ${count} پخش زنده به عمومی تغییر کرد.${skippedSuffix}`,
              set_internal: `دسترسی ${count} پخش زنده به داخلی تغییر کرد.${skippedSuffix}`,
              end: `${count} پخش زنده فعال متوقف شد.${skippedSuffix}`,
              delete: `${count} پخش زنده برای همیشه حذف شد.${skippedSuffix}`,
            };
        onNotify(action === 'end' ? 'info' : 'success', msgMap[action]);
      }
    } catch (err: any) {
      onNotify(
        'error',
        err?.message || (isEn ? 'Bulk action failed.' : 'خطا در اجرای عملیات گروهی.')
      );
    } finally {
      setBulkBusy(null);
    }
  };

  const handleCopyLink = async (stream: LiveStreamDto) => {
    try {
      await navigator.clipboard.writeText(buildLiveShareUrl(stream.id));
      onNotify(
        'success',
        isEn ? 'Live broadcast link copied.' : 'لینک پخش زنده کپی شد.'
      );
    } catch {
      onNotify('error', isEn ? 'Could not copy link.' : 'کپی لینک انجام نشد.');
    }
  };

  const handlePublishStream = async (stream: LiveStreamDto) => {
    if (publishingStreamId) return;
    setPublishingStreamId(stream.id);
    try {
      const res = await publishLiveStreamApi(
        stream.id,
        isPodcast ? { audioFormat: 'mp3' } : undefined
      );
      setStreams((prev) => prev.map((s) => (s.id === res.stream.id ? res.stream : s)));
      if (res.alreadyPublished) {
        onNotify(
          'info',
          isPodcast
            ? isEn ? 'Already published as a podcast episode.' : 'این پخش زنده قبلاً به عنوان اپیزود پادکست منتشر شده است.'
            : isEn ? 'Already published to the video gallery.' : 'این پخش زنده قبلاً در گالری ویدیو منتشر شده است.'
        );
      } else {
        onNotify(
          'success',
          isPodcast
            ? isEn ? 'Published as a podcast episode (MP3) with cover and details.' : 'با موفقیت به عنوان اپیزود پادکست (MP3) با کاور و توضیحات منتشر شد.'
            : isEn ? 'Published to the video gallery with cover and details.' : 'با موفقیت همراه با کاور و توضیحات در گالری ویدیو منتشر شد.'
        );
      }
    } catch (err: any) {
      onNotify(
        'error',
        err?.message || (isEn ? 'Failed to publish recorded broadcast.' : 'خطا در انتشار فایل ضبط‌شده.')
      );
    } finally {
      setPublishingStreamId(null);
    }
  };

  const toLocalDateTimeInput = (iso?: string | null): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    const offsetMs = d.getTimezoneOffset() * 60_000;
    return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
  };

  const openEditModal = (stream: LiveStreamDto) => {
    setEditingStream(stream);
    setEditForm({
      title: stream.title,
      description: stream.description || '',
      visibility: stream.visibility,
      showOnHome: stream.showOnHome !== false,
      allowChat: stream.allowChat,
      allowLikes: stream.allowLikes,
      allowReactions: stream.allowReactions !== false,
      allowGuestRequests: stream.allowGuestRequests !== false,
      allowedReactions: stream.allowedReactions?.length ? [...stream.allowedReactions] : [...DEFAULT_LIVE_REACTIONS],
      scheduledForLocal: stream.status === 'scheduled' ? toLocalDateTimeInput(stream.scheduledFor) : '',
      reminderLeadMinutes: stream.reminderLeadMinutes || 15,
    });
  };

  const handleToggleShowOnHome = async (stream: LiveStreamDto) => {
    const next = stream.showOnHome === false;
    try {
      const res = await updateLiveStreamApi(stream.id, { showOnHome: next });
      setStreams((prev) => prev.map((s) => (s.id === res.stream.id ? res.stream : s)));
      onNotify(
        'success',
        next
          ? isEn ? 'Broadcast is now visible on homepage.' : 'نمایش این پخش زنده در صفحه اصلی فعال شد.'
          : isEn ? 'Broadcast hidden from homepage.' : 'نمایش این پخش زنده در صفحه اصلی غیرفعال شد.'
      );
    } catch (err: any) {
      onNotify('error', err?.message || (isEn ? 'Failed to update homepage visibility.' : 'خطا در تغییر نمایش در صفحه اصلی.'));
    }
  };

  const openCommentsModal = async (stream: LiveStreamDto) => {
    setCommentsStream(stream);
    setCommentSearch('');
    setCommentsLoading(true);
    try {
      const res = await fetchManageLiveComments(stream.id);
      setCommentsList(res.comments || []);
      setCommentsStream(res.stream);
    } catch (err: any) {
      onNotify('error', err?.message || (isEn ? 'Failed to load comments.' : 'خطا در دریافت کامنت‌ها.'));
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleDeleteComment = async (msgId: string) => {
    if (!commentsStream) return;
    setDeletingCommentId(msgId);
    try {
      await deleteManageLiveCommentApi(commentsStream.id, msgId);
      setCommentsList((prev) => prev.filter((c) => c.id !== msgId));
      setStreams((prev) =>
        prev.map((s) =>
          s.id === commentsStream.id
            ? { ...s, commentsCount: Math.max(0, (s.commentsCount || 0) - 1) }
            : s
        )
      );
      setStats((prev) => ({
        ...prev,
        totalComments: Math.max(0, (prev.totalComments || 0) - 1),
      }));
      onNotify('success', isEn ? 'Comment deleted.' : 'کامنت حذف شد.');
    } catch (err: any) {
      onNotify('error', err?.message || (isEn ? 'Failed to delete comment.' : 'خطا در حذف کامنت.'));
    } finally {
      setDeletingCommentId(null);
    }
  };

  const filteredComments = useMemo(() => {
    const q = commentSearch.trim().toLowerCase();
    if (!q) return commentsList;
    return commentsList.filter((c) => {
      const hay = `${c.senderName} ${c.text} ${c.ipAddress || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [commentsList, commentSearch]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStream) return;
    if (!editForm.title.trim()) {
      onNotify('error', isEn ? 'Title is required.' : 'عنوان پخش زنده الزامی است.');
      return;
    }
    setSavingEdit(true);
    try {
      let scheduledForIso: string | undefined;
      if (editingStream.status === 'scheduled' && editForm.scheduledForLocal) {
        const parsed = new Date(editForm.scheduledForLocal);
        if (!Number.isFinite(parsed.getTime())) {
          onNotify('error', isEn ? 'Invalid scheduled date/time.' : 'تاریخ یا ساعت زمان‌بندی نامعتبر است.');
          setSavingEdit(false);
          return;
        }
        scheduledForIso = parsed.toISOString();
      }
      const res = await updateLiveStreamApi(editingStream.id, {
        title: editForm.title.trim(),
        description: editForm.description.trim(),
        visibility: editForm.visibility,
        showOnHome: editForm.showOnHome,
        allowChat: editForm.allowChat,
        allowLikes: editForm.allowLikes,
        allowReactions: editForm.allowReactions,
        ...(editingStream.streamKind === 'podcast'
          ? { allowGuestRequests: editForm.allowGuestRequests }
          : {}),
        allowedReactions: editForm.allowedReactions,
        ...(editingStream.status === 'scheduled'
          ? {
              scheduledFor: scheduledForIso,
              reminderLeadMinutes: editForm.reminderLeadMinutes,
            }
          : {}),
      });
      setStreams((prev) => prev.map((s) => (s.id === res.stream.id ? res.stream : s)));
      setEditingStream(null);
      onNotify('success', isEn ? 'Live broadcast updated.' : 'مشخصات پخش زنده ذخیره شد.');
    } catch (err: any) {
      onNotify('error', err?.message || (isEn ? 'Failed to update broadcast.' : 'خطا در ذخیره تغییرات.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmEnd = async () => {
    if (!endingStream) return;
    setEndingBusy(true);
    try {
      const res = await endLiveStreamApi(endingStream.id);
      setStreams((prev) => prev.map((s) => (s.id === res.stream.id ? res.stream : s)));
      setStats((prev) => {
        const next = {
          ...prev,
          liveCount: Math.max(0, prev.liveCount - 1),
          endedCount: prev.endedCount + 1,
        };
        onStatsChange?.(next);
        return next;
      });
      setEndingStream(null);
      onNotify('info', isEn ? 'Live broadcast ended.' : 'پخش زنده پایان یافت.');
    } catch (err: any) {
      onNotify('error', err?.message || (isEn ? 'Failed to end broadcast.' : 'خطا در پایان دادن به پخش زنده.'));
    } finally {
      setEndingBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingStream) return;
    setDeletingBusy(true);
    try {
      await deleteLiveStreamApi(deletingStream.id);
      const removed = deletingStream;
      setStreams((prev) => prev.filter((s) => s.id !== removed.id));
      setStats((prev) => {
        const next = {
          ...prev,
          total: Math.max(0, prev.total - 1),
          liveCount: removed.status === 'live' ? Math.max(0, prev.liveCount - 1) : prev.liveCount,
          scheduledCount:
            removed.status === 'scheduled'
              ? Math.max(0, (prev.scheduledCount || 0) - 1)
              : prev.scheduledCount || 0,
          endedCount: removed.status === 'ended' ? Math.max(0, prev.endedCount - 1) : prev.endedCount,
          totalViews: Math.max(0, prev.totalViews - (removed.totalViews || 0)),
          totalLikes: Math.max(0, prev.totalLikes - (removed.likesCount || 0)),
        };
        onStatsChange?.(next);
        return next;
      });
      setDeletingStream(null);
      onNotify('success', isEn ? 'Live broadcast deleted.' : 'رکورد پخش زنده حذف شد.');
    } catch (err: any) {
      onNotify('error', err?.message || (isEn ? 'Failed to delete broadcast.' : 'خطا در حذف پخش زنده.'));
    } finally {
      setDeletingBusy(false);
    }
  };

  const surfaceCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900 shadow-sm'
    : 'bg-slate-900/70 border-white/10 text-slate-100';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-rose-500'
    : 'bg-slate-950/70 border-white/15 text-white placeholder:text-slate-500 focus:border-rose-500';
  const mutedCls = isLightMode ? 'text-slate-500' : 'text-slate-400';

  const buildMenuItems = (stream: LiveStreamDto): ActionMenuItem[] => [
    ...(stream.status === 'scheduled' && canGoLive
      ? [
          {
            id: 'start-now',
            label: isEn ? 'Start Live Now' : 'شروع پخش همین الان',
            icon: isPodcast ? Headphones : Radio,
            onClick: () => onOpenGoLive(stream),
          },
        ]
      : []),
    {
      id: 'view',
      label: stream.status === 'live'
        ? isPodcast
          ? isEn ? 'Listen Live' : 'شنیدن پخش زنده'
          : isEn ? 'Watch Live' : 'تماشای پخش زنده'
        : isEn ? 'View Details' : 'مشاهده جزئیات',
      icon: Play,
      onClick: () => handleInspectStream(stream),
    },
    {
      id: 'comments',
      label: isEn
        ? `View Comments (${stream.commentsCount || 0})`
        : `مشاهده کامنت‌ها (${stream.commentsCount || 0})`,
      icon: MessageSquare,
      onClick: () => void openCommentsModal(stream),
    },
    {
      id: 'toggle-home',
      label:
        stream.showOnHome === false
          ? isEn ? 'Show on Homepage' : 'فعال کردن نمایش در صفحه اصلی'
          : isEn ? 'Hide from Homepage' : 'غیرفعال کردن نمایش در صفحه اصلی',
      icon: stream.showOnHome === false ? Eye : EyeOff,
      onClick: () => void handleToggleShowOnHome(stream),
    },
    {
      id: 'copy',
      label: isEn ? 'Copy Share Link' : 'کپی لینک اشتراک‌گذاری',
      icon: Link2,
      onClick: () => void handleCopyLink(stream),
    },
    {
      id: 'edit',
      label: isEn ? 'Edit Details' : 'ویرایش مشخصات',
      icon: Pencil,
      onClick: () => openEditModal(stream),
    },
    ...(stream.status === 'ended' && stream.hasRecording && !stream.publishedItemId
      ? [
          {
            id: 'publish',
            label:
              publishingStreamId === stream.id
                ? isEn ? 'Publishing...' : 'در حال انتشار...'
                : isPodcast
                ? isEn ? 'Publish as Podcast Episode' : 'انتشار به عنوان اپیزود پادکست'
                : isEn ? 'Publish to Video Gallery' : 'انتشار در گالری ویدیو',
            icon: UploadCloud,
            onClick: () => void handlePublishStream(stream),
            disabled: publishingStreamId === stream.id,
          },
        ]
      : []),
    ...(stream.status === 'live'
      ? [
          {
            id: 'end',
            label: isEn ? 'End Broadcast' : 'پایان دادن به پخش زنده',
            icon: Square,
            onClick: () => setEndingStream(stream),
            danger: true,
            dividerBefore: true,
          },
        ]
      : []),
    {
      id: 'delete',
      label: isEn ? 'Delete Permanently' : 'حذف دائمی',
      icon: Trash2,
      onClick: () => setDeletingStream(stream),
      danger: true,
      dividerBefore: stream.status !== 'live',
    },
  ];

  const deleteChips: DeleteConfirmChip[] = deletingStream
    ? [
        {
          label: `${isEn ? 'Channel' : 'کانال'}: ${deletingStream.categoryName}`,
        },
        {
          label: `${isEn ? 'Status' : 'وضعیت'}: ${
            deletingStream.status === 'live'
              ? isEn ? 'Live' : 'در حال پخش'
              : deletingStream.status === 'scheduled'
              ? isEn ? 'Scheduled' : 'زمان‌بندی‌شده'
              : isEn ? 'Ended' : 'پایان‌یافته'
          }`,
        },
        {
          label: `${isEn ? 'Views' : 'بازدید'}: ${deletingStream.totalViews || 0}`,
          mono: true,
        },
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* Header & Stats */}
      <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${surfaceCls}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-bold flex items-center gap-2">
              {isPodcast ? (
                <Headphones className={`w-4 h-4 text-violet-500 ${stats.liveCount > 0 ? 'animate-pulse' : ''}`} />
              ) : (
                <Radio className={`w-4 h-4 text-rose-500 ${stats.liveCount > 0 ? 'animate-pulse' : ''}`} />
              )}
              <span>
                {isPodcast
                  ? canManageAll
                    ? isEn ? 'All Podcast Live Broadcasts' : 'مدیریت تمام پخش‌های زنده پادکست'
                    : isEn ? 'My Podcast Live Broadcasts' : 'پخش‌های زنده پادکست من'
                  : canManageAll
                  ? isEn
                    ? 'All Live Broadcasts'
                    : 'مدیریت تمام پخش‌های زنده'
                  : isEn
                  ? 'My Live Broadcasts'
                  : 'پخش‌های زنده اخیر من'}
              </span>
            </h2>
            <p className={`text-xs ${mutedCls}`}>
              {isPodcast
                ? canManageAll
                  ? isEn
                    ? 'View, edit, end active audio streams, moderate comments, or delete recent podcast live broadcasts across all channels.'
                    : 'مشاهده، ویرایش، پایان دادن به استریم صوتی فعال، مدیریت کامنت‌ها و حذف پخش‌های زنده پادکست در تمام کانال‌ها.'
                  : isEn
                  ? 'Manage, edit, end, or remove your own active and recent podcast live broadcasts.'
                  : 'پخش‌های زنده صوتی فعال و اخیر خود را مشاهده، ویرایش، متوقف یا حذف کنید.'
                : canManageAll
                ? isEn
                  ? 'View, edit, end active streams, or delete recent live broadcasts across all channels.'
                  : 'مشاهده، ویرایش، پایان دادن به استریم فعال و حذف پخش‌های زنده اخیر در تمام کانال‌ها.'
                : isEn
                ? 'Manage, edit, end, or remove your own active and recent live broadcasts.'
                : 'پخش‌های زنده فعال و اخیر خود را مشاهده، ویرایش، متوقف یا حذف کنید.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadStreams()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border cursor-pointer transition ${
                isLightMode
                  ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isEn ? 'Refresh' : 'بروزرسانی'}</span>
            </button>
            {canGoLive && (
              <>
                <button
                  type="button"
                  onClick={() => setScheduleOpen(true)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition ${
                    isLightMode
                      ? 'bg-white border-amber-300 text-amber-700 hover:bg-amber-50'
                      : 'bg-amber-500/15 border-amber-500/35 text-amber-300 hover:bg-amber-500/25'
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Schedule Live' : 'زمان‌بندی لایو'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenGoLive()}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white cursor-pointer transition shadow-sm ${
                    isPodcast ? 'bg-violet-600 hover:bg-violet-500' : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {isPodcast ? <Headphones className="w-3.5 h-3.5" /> : <Radio className="w-3.5 h-3.5" />}
                  <span>{isPodcast ? (isEn ? 'Go Live (Podcast)' : 'شروع پخش زنده پادکست') : isEn ? 'Go Live' : 'شروع پخش زنده'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className={`grid grid-cols-2 sm:grid-cols-6 gap-3 pt-3 border-t ${isLightMode ? 'border-slate-200/80' : 'border-white/10'}`}>
          <div>
            <div className={`text-[11px] ${mutedCls}`}>{isEn ? 'Total Broadcasts' : 'کل پخش‌های زنده'}</div>
            <div className="text-lg font-extrabold tabular-nums mt-0.5">
              {stats.total.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${mutedCls}`}>{isEn ? 'On Air Now' : 'در حال پخش'}</div>
            <div className={`text-lg font-extrabold tabular-nums mt-0.5 flex items-center gap-2 ${stats.liveCount > 0 ? 'text-rose-500' : ''}`}>
              {stats.liveCount > 0 && (
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                </span>
              )}
              <span>{stats.liveCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')}</span>
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${mutedCls}`}>{isEn ? 'Scheduled' : 'زمان‌بندی‌شده'}</div>
            <div className={`text-lg font-extrabold tabular-nums mt-0.5 ${(stats.scheduledCount || 0) > 0 ? 'text-amber-500' : ''}`}>
              {(stats.scheduledCount || 0).toLocaleString(isEn ? 'en-US' : 'fa-IR')}
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${mutedCls}`}>{isEn ? 'Total Views' : 'کل بازدیدها'}</div>
            <div className="text-lg font-extrabold tabular-nums mt-0.5">
              {stats.totalViews.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${mutedCls}`}>{isEn ? 'Total Likes' : 'کل لایک‌ها'}</div>
            <div className="text-lg font-extrabold tabular-nums mt-0.5">
              {stats.totalLikes.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
            </div>
          </div>
          <div>
            <div className={`text-[11px] ${mutedCls}`}>{isEn ? 'Total Comments' : 'کل کامنت‌ها'}</div>
            <div className="text-lg font-extrabold tabular-nums mt-0.5">
              {(stats.totalComments || 0).toLocaleString(isEn ? 'en-US' : 'fa-IR')}
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className={`rounded-2xl border p-3 sm:p-4 flex flex-wrap items-center gap-2.5 ${surfaceCls}`}>
        <div className="relative flex-1 min-w-[200px]">
          <Search className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 ${mutedCls}`} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isEn ? 'Search title, channel, host...' : 'جستجو در عنوان، کانال یا میزبان...'}
            className={`w-full h-9 ps-9 pe-3 rounded-xl border text-xs sm:text-sm focus:outline-none ${inputCls}`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'scheduled' | 'live' | 'ended')}
          className={`h-9 px-3 rounded-xl border text-xs font-medium focus:outline-none ${inputCls}`}
        >
          <option value="all">{isEn ? 'All statuses' : 'همه وضعیت‌ها'}</option>
          <option value="scheduled">{isEn ? 'Scheduled (Upcoming)' : 'زمان‌بندی‌شده (به‌زودی)'}</option>
          <option value="live">{isEn ? 'Live now' : 'در حال پخش'}</option>
          <option value="ended">{isEn ? 'Ended' : 'پایان‌یافته'}</option>
        </select>
        <select
          value={visFilter}
          onChange={(e) => setVisFilter(e.target.value as 'all' | 'public' | 'internal')}
          className={`h-9 px-3 rounded-xl border text-xs font-medium focus:outline-none ${inputCls}`}
        >
          <option value="all">{isEn ? 'All visibility' : 'همه سطوح نمایش'}</option>
          <option value="public">{isEn ? 'Public' : 'عمومی'}</option>
          <option value="internal">{isEn ? 'Internal' : 'داخلی'}</option>
        </select>
      </div>

      {/* Bulk Actions Toolbar */}
      {selectedIds.size > 0 && (
        <div
          className={`rounded-2xl border p-3 sm:px-4 flex flex-wrap items-center justify-between gap-2.5 ${
            isLightMode
              ? 'bg-rose-50 border-rose-200 text-slate-900'
              : 'bg-rose-950/35 border-rose-500/30 text-slate-100'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs font-bold">
            <span className="inline-flex items-center justify-center min-w-[26px] h-6 px-2 rounded-lg bg-rose-600 text-white tabular-nums">
              {selectedIds.size.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
            </span>
            <span>
              {isEn ? 'selected' : 'مورد انتخاب شده'}
              {selectedLiveCount > 0 && (
                <span className={`font-medium ms-1.5 ${mutedCls}`}>
                  ({isEn
                    ? `${selectedLiveCount} live`
                    : `${selectedLiveCount.toLocaleString('fa-IR')} در حال پخش`})
                </span>
              )}
            </span>
            <button
              type="button"
              disabled={bulkBusy !== null}
              onClick={() => setSelectedIds(new Set())}
              className={`text-[11px] font-medium underline underline-offset-2 cursor-pointer disabled:opacity-50 ${
                isLightMode ? 'text-slate-600 hover:text-slate-900' : 'text-slate-300 hover:text-white'
              }`}
            >
              {isEn ? 'Clear' : 'لغو انتخاب'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={bulkBusy !== null}
              onClick={() => void runBulkAction('show_home')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition disabled:opacity-50 ${
                isLightMode
                  ? 'bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                  : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25'
              }`}
            >
              {bulkBusy === 'show_home' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{isEn ? 'Show on Home' : 'نمایش در صفحه اصلی'}</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy !== null}
              onClick={() => void runBulkAction('hide_home')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition disabled:opacity-50 ${
                isLightMode
                  ? 'bg-white border-amber-300 text-amber-700 hover:bg-amber-50'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-300 hover:bg-amber-500/25'
              }`}
            >
              {bulkBusy === 'hide_home' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{isEn ? 'Hide from Home' : 'مخفی از صفحه اصلی'}</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy !== null}
              onClick={() => void runBulkAction('set_public')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition disabled:opacity-50 ${
                isLightMode
                  ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              {bulkBusy === 'set_public' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5 text-emerald-500" />}
              <span>{isEn ? 'Public' : 'عمومی'}</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy !== null}
              onClick={() => void runBulkAction('set_internal')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition disabled:opacity-50 ${
                isLightMode
                  ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              {bulkBusy === 'set_internal' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5 text-amber-500" />}
              <span>{isEn ? 'Internal' : 'داخلی'}</span>
            </button>
            {selectedLiveCount > 0 && (
              <button
                type="button"
                disabled={bulkBusy !== null}
                onClick={() => setBulkConfirm('end')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/40 bg-rose-600/15 hover:bg-rose-600 text-rose-500 hover:text-white text-[11px] font-bold cursor-pointer transition disabled:opacity-50"
              >
                {bulkBusy === 'end' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Square className="w-3 h-3 fill-current" />}
                <span>{isEn ? 'End Live' : 'پایان پخش'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={bulkBusy !== null}
              onClick={() => setBulkConfirm('delete')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer transition disabled:opacity-50"
            >
              {bulkBusy === 'delete' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>{isEn ? 'Delete Selected' : 'حذف انتخاب‌شده‌ها'}</span>
            </button>
          </div>
        </div>
      )}

      {/* List / Table */}
      <div className={`rounded-2xl border overflow-hidden ${surfaceCls}`}>
        {loading && streams.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2.5">
            <Loader2 className={`w-7 h-7 animate-spin ${isPodcast ? 'text-violet-500' : 'text-rose-500'}`} />
            <span className={`text-xs ${mutedCls}`}>
              {isPodcast
                ? isEn ? 'Loading live podcasts...' : 'در حال دریافت پخش‌های زنده پادکست...'
                : isEn ? 'Loading live broadcasts...' : 'در حال دریافت پخش‌های زنده...'}
            </span>
          </div>
        ) : filteredStreams.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-2.5">
            {isPodcast ? (
              <Headphones className={`w-9 h-9 mx-auto ${mutedCls}`} />
            ) : (
              <Radio className={`w-9 h-9 mx-auto ${mutedCls}`} />
            )}
            <div className="text-sm font-bold">
              {streams.length === 0
                ? isPodcast
                  ? isEn ? 'No live podcasts yet' : 'هنوز پخش زنده پادکستی ثبت نشده است'
                  : isEn
                  ? 'No live broadcasts yet'
                  : 'هنوز پخش زنده‌ای ثبت نشده است'
                : isEn
                ? 'No broadcasts match your filters'
                : 'موردی با این فیلتر یافت نشد'}
            </div>
            {streams.length === 0 && canGoLive && (
              <button
                type="button"
                onClick={() => onOpenGoLive()}
                className={`mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  isPodcast
                    ? 'bg-violet-600 hover:bg-violet-500'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                {isPodcast ? <Headphones className="w-3.5 h-3.5" /> : <Radio className="w-3.5 h-3.5" />}
                <span>
                  {isPodcast
                    ? isEn ? 'Start Your First Live Podcast' : 'شروع اولین پخش زنده پادکست'
                    : isEn ? 'Start Your First Live Stream' : 'شروع اولین پخش زنده'}
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead
                className={`text-[11px] font-semibold border-b ${
                  isLightMode
                    ? 'bg-slate-50 border-slate-200 text-slate-600'
                    : 'bg-white/[0.03] border-white/10 text-slate-400'
                }`}
              >
                <tr>
                  <th className="w-10 py-3 px-3 text-center">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      aria-label={isEn ? 'Select all broadcasts' : 'انتخاب همه پخش‌های زنده'}
                      className="w-4 h-4 rounded accent-rose-600 cursor-pointer align-middle"
                    />
                  </th>
                  <th className="text-start py-3 px-4">{isEn ? 'Broadcast' : 'پخش زنده'}</th>
                  <th className="text-start py-3 px-3 hidden md:table-cell">{isEn ? 'Channel' : 'کانال'}</th>
                  {canManageAll && (
                    <th className="text-start py-3 px-3 hidden lg:table-cell">{isEn ? 'Host' : 'میزبان'}</th>
                  )}
                  <th className="text-start py-3 px-3">{isEn ? 'Status' : 'وضعیت'}</th>
                  <th className="text-start py-3 px-3 hidden sm:table-cell">{isEn ? 'Stats' : 'آمار'}</th>
                  <th className="text-start py-3 px-3 hidden xl:table-cell">{isEn ? 'Started' : 'زمان شروع'}</th>
                  <th className="text-end py-3 px-4">{isEn ? 'Actions' : 'عملیات'}</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isLightMode ? 'divide-slate-100' : 'divide-white/5'}`}>
                {filteredStreams.map((stream) => {
                  const isLive = stream.status === 'live';
                  const isSelected = selectedIds.has(stream.id);
                  return (
                    <tr
                      key={stream.id}
                      className={`transition ${
                        isSelected
                          ? isLightMode
                            ? 'bg-rose-50/70'
                            : 'bg-rose-500/10'
                          : isLightMode
                          ? 'hover:bg-slate-50/80'
                          : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="w-10 py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(stream.id)}
                          aria-label={isEn ? `Select ${stream.title}` : `انتخاب ${stream.title}`}
                          className="w-4 h-4 rounded accent-rose-600 cursor-pointer align-middle"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <button
                            type="button"
                            onClick={() => handleInspectStream(stream)}
                            className="relative w-20 h-12 rounded-lg overflow-hidden bg-zinc-950 shrink-0 cursor-pointer group"
                          >
                            {stream.previewImageDataUrl ? (
                              <img
                                src={stream.previewImageDataUrl}
                                alt={stream.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div
                                className={`w-full h-full flex items-center justify-center bg-gradient-to-br ${
                                  isPodcast ? 'from-violet-900 to-zinc-950' : 'from-rose-900 to-zinc-950'
                                }`}
                              >
                                {isPodcast ? (
                                  <Headphones className="w-4 h-4 text-violet-300" />
                                ) : (
                                  <Radio className="w-4 h-4 text-rose-400" />
                                )}
                              </div>
                            )}
                            <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                              <Play className="w-4 h-4 text-white fill-current" />
                            </span>
                          </button>
                          <div className="min-w-0 space-y-0.5">
                            <button
                              type="button"
                              onClick={() => handleInspectStream(stream)}
                              className="font-bold text-xs sm:text-sm line-clamp-1 text-start hover:text-rose-500 transition cursor-pointer"
                            >
                              {stream.title}
                            </button>
                            <div className={`flex flex-wrap items-center gap-2 text-[11px] ${mutedCls}`}>
                              <span className="inline-flex items-center gap-1">
                                {stream.deviceType === 'mobile' ? (
                                  <Smartphone className="w-3 h-3" />
                                ) : (
                                  <Laptop className="w-3 h-3" />
                                )}
                                <span>{stream.qualityPreset}</span>
                              </span>
                              <span className="inline-flex items-center gap-1">
                                {stream.visibility === 'internal' ? (
                                  <Lock className="w-3 h-3 text-amber-500" />
                                ) : (
                                  <Globe className="w-3 h-3 text-emerald-500" />
                                )}
                                <span>
                                  {stream.visibility === 'internal'
                                    ? isEn ? 'Internal' : 'داخلی'
                                    : isEn ? 'Public' : 'عمومی'}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <MessageSquare className="w-3 h-3" />
                                <span>{stream.allowChat ? (isEn ? 'Chat on' : 'چت فعال') : isEn ? 'Chat off' : 'چت بسته'}</span>
                              </span>
                              {stream.showOnHome === false && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold text-[10px]">
                                  <EyeOff className="w-3 h-3" />
                                  <span>{isEn ? 'Hidden on Home' : 'مخفی از صفحه اصلی'}</span>
                                </span>
                              )}
                              {stream.hasRecording && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-semibold text-[10px] tabular-nums">
                                  {isPodcast ? <Headphones className="w-3 h-3" /> : <Film className="w-3 h-3" />}
                                  <span>
                                    {isPodcast
                                      ? isEn ? 'Audio Recorded' : 'صوت ضبط‌شده'
                                      : isEn ? 'Recorded' : 'ضبط‌شده'}
                                    {stream.recordingSizeBytes ? ` · ${formatFileSize(stream.recordingSizeBytes)}` : ''}
                                  </span>
                                </span>
                              )}
                              {stream.publishedItemId && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-500 font-semibold text-[10px]">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>
                                    {stream.publishedItemType === 'podcast'
                                      ? isEn ? 'Published Episode' : 'منتشرشده در پادکست'
                                      : isEn ? 'Published Video' : 'منتشرشده در گالری'}
                                  </span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 hidden md:table-cell">
                        <span className="text-xs font-medium">{stream.categoryName}</span>
                      </td>

                      {canManageAll && (
                        <td className="py-3 px-3 hidden lg:table-cell">
                          <div className="text-xs font-medium">{stream.hostFullName}</div>
                          <div className={`text-[10px] ${mutedCls}`} dir="ltr">@{stream.hostUsername}</div>
                        </td>
                      )}

                      <td className="py-3 px-3 whitespace-nowrap">
                        {isLive ? (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-white text-[10px] font-bold ${
                              isPodcast ? 'bg-violet-600' : 'bg-rose-600'
                            }`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                            <span>{isEn ? 'LIVE' : 'زنده'}</span>
                          </span>
                        ) : stream.status === 'scheduled' ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-500 text-[10px] font-bold">
                              <CalendarClock className="w-3 h-3" />
                              <span>{isEn ? 'Coming Soon' : 'به‌زودی'}</span>
                            </span>
                            {stream.scheduledFor && (
                              <div className={`text-[10px] ${mutedCls}`}>
                                {formatScheduledDateTime(stream.scheduledFor, isEn)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                              isLightMode ? 'bg-slate-100 text-slate-700' : 'bg-white/10 text-slate-300'
                            }`}
                          >
                            {isEn ? 'Ended' : 'پایان‌یافته'}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 hidden sm:table-cell">
                        {stream.status === 'scheduled' ? (
                          <div className="flex flex-wrap items-center gap-2.5 text-[11px] tabular-nums">
                            <span
                              className="inline-flex items-center gap-1 text-amber-500 font-semibold"
                              title={isEn ? 'Web Push Reminders' : 'تعداد یادآورهای فعال'}
                            >
                              <Bell className="w-3 h-3" />
                              {(stream.remindersCount || 0).toLocaleString(isEn ? 'en-US' : 'fa-IR')}
                            </span>
                            <span className={`text-[10px] ${mutedCls}`}>
                              {isEn
                                ? `${stream.reminderLeadMinutes || 15}m before`
                                : `${stream.reminderLeadMinutes || 15} دقیقه قبل`}
                            </span>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2.5 text-[11px] tabular-nums">
                            <span className="inline-flex items-center gap-1" title={isEn ? 'Duration' : 'مدت'}>
                              <Clock className="w-3 h-3 text-blue-500" />
                              {formatLiveDuration(stream.durationSeconds)}
                            </span>
                            <span
                              className="inline-flex items-center gap-1"
                              title={
                                isPodcast
                                  ? isEn ? 'Peak listeners' : 'اوج شنونده'
                                  : isEn ? 'Peak viewers' : 'اوج بیننده'
                              }
                            >
                              <Users className="w-3 h-3 text-emerald-500" />
                              {isLive ? stream.viewerCount : stream.peakViewers}
                            </span>
                            <span className="inline-flex items-center gap-1" title={isEn ? 'Total views' : 'کل بازدید'}>
                              <Eye className="w-3 h-3 text-slate-400" />
                              {stream.totalViews}
                            </span>
                            <span className="inline-flex items-center gap-1" title={isEn ? 'Likes' : 'لایک'}>
                              <Heart className="w-3 h-3 text-rose-500" />
                              {stream.likesCount}
                            </span>
                            <button
                              type="button"
                              onClick={() => void openCommentsModal(stream)}
                              className="inline-flex items-center gap-1 hover:text-rose-500 transition cursor-pointer"
                              title={isEn ? 'Read all comments' : 'مشاهده همه کامنت‌ها'}
                            >
                              <MessageSquare className="w-3 h-3 text-sky-500" />
                              <span>{stream.commentsCount || 0}</span>
                            </button>
                          </div>
                        )}
                      </td>

                      <td className={`py-3 px-3 hidden xl:table-cell text-[11px] whitespace-nowrap ${mutedCls}`}>
                        {stream.status === 'scheduled' && stream.scheduledFor
                          ? formatScheduledDateTime(stream.scheduledFor, isEn)
                          : formatPersianDate(stream.startedAt, isEn)}
                      </td>

                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1.5">
                          {stream.status === 'scheduled' && canGoLive && (
                            <button
                              type="button"
                              onClick={() => onOpenGoLive(stream)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-white text-[11px] font-bold transition cursor-pointer ${
                                isPodcast
                                  ? 'bg-violet-600 hover:bg-violet-500'
                                  : 'bg-rose-600 hover:bg-rose-500'
                              }`}
                              title={isEn ? 'Start broadcast now' : 'شروع پخش همین الان'}
                            >
                              {isPodcast ? <Headphones className="w-3 h-3" /> : <Radio className="w-3 h-3" />}
                              <span className="hidden md:inline">{isEn ? 'Start' : 'شروع'}</span>
                            </button>
                          )}
                          {isLive && (
                            <button
                              type="button"
                              onClick={() => setEndingStream(stream)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600/15 hover:bg-rose-600 text-rose-500 hover:text-white text-[11px] font-bold transition cursor-pointer"
                              title={isEn ? 'End stream' : 'پایان پخش'}
                            >
                              <Square className="w-3 h-3 fill-current" />
                              <span className="hidden md:inline">{isEn ? 'End' : 'پایان'}</span>
                            </button>
                          )}
                          <ActionMenuPortal
                            items={buildMenuItems(stream)}
                            isLightMode={isLightMode}
                            isRtl={isRtl}
                            ariaLabel={isEn ? 'Broadcast actions' : 'عملیات پخش زنده'}
                          />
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

      {/* Edit Broadcast Modal */}
      {editingStream && typeof document !== 'undefined' && createPortal(
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[11500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overscroll-contain"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingEdit) setEditingStream(null);
          }}
        >
          <div className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden ${surfaceCls}`}>
            <div className={`px-5 py-3.5 border-b flex items-center justify-between ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Pencil className="w-4 h-4 text-rose-500" />
                <span>{isEn ? 'Edit Live Broadcast' : 'ویرایش مشخصات پخش زنده'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingStream(null)}
                className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ${
                  isLightMode ? 'hover:bg-slate-100' : 'hover:bg-white/10'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">
                  {isEn ? 'Title' : 'عنوان پخش زنده'}
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={editForm.title}
                  onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  className={`w-full h-10 px-3 rounded-xl border text-sm focus:outline-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">
                  {isEn ? 'Description' : 'توضیحات'}
                </label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className={`w-full p-3 rounded-xl border text-sm focus:outline-none resize-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold block">
                  {isEn ? 'Visibility' : 'سطح دسترسی'}
                </label>
                <select
                  value={editForm.visibility}
                  onChange={(e) =>
                    setEditForm({ ...editForm, visibility: e.target.value as LiveStreamVisibility })
                  }
                  className={`w-full h-10 px-3 rounded-xl border text-sm focus:outline-none ${inputCls}`}
                >
                  <option value="public">{isEn ? 'Public (All visitors)' : 'عمومی (همه بازدیدکنندگان)'}</option>
                  <option value="internal">{isEn ? 'Internal (Signed-in users only)' : 'داخلی (فقط کاربران واردشده)'}</option>
                </select>
              </div>
              {editingStream.status === 'scheduled' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold block">
                      {isEn ? 'Scheduled start' : 'تاریخ و ساعت شروع'}
                    </label>
                    <input
                      type="datetime-local"
                      value={editForm.scheduledForLocal}
                      onChange={(e) => setEditForm({ ...editForm, scheduledForLocal: e.target.value })}
                      className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold block">
                      {isEn ? 'Reminder before start' : 'زمان ارسال یادآور'}
                    </label>
                    <select
                      value={editForm.reminderLeadMinutes}
                      onChange={(e) =>
                        setEditForm({ ...editForm, reminderLeadMinutes: Number(e.target.value) || 15 })
                      }
                      className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                    >
                      <option value={5}>{isEn ? '5 min before' : '۵ دقیقه قبل'}</option>
                      <option value={15}>{isEn ? '15 min before' : '۱۵ دقیقه قبل'}</option>
                      <option value={30}>{isEn ? '30 min before' : '۳۰ دقیقه قبل'}</option>
                      <option value={60}>{isEn ? '60 min before' : '۱ ساعت قبل'}</option>
                    </select>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.showOnHome}
                    onChange={(e) => setEditForm({ ...editForm, showOnHome: e.target.checked })}
                    className="rounded accent-rose-600"
                  />
                  <span>{isEn ? 'Show on homepage' : 'نمایش در صفحه اصلی'}</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.allowChat}
                    onChange={(e) => setEditForm({ ...editForm, allowChat: e.target.checked })}
                    className="rounded accent-rose-600"
                  />
                  <span>{isEn ? 'Allow live chat' : 'فعال بودن چت زنده'}</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.allowLikes}
                    onChange={(e) => setEditForm({ ...editForm, allowLikes: e.target.checked })}
                    className="rounded accent-rose-600"
                  />
                  <span>{isEn ? 'Allow likes' : 'فعال بودن لایک'}</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.allowReactions}
                    onChange={(e) => setEditForm({ ...editForm, allowReactions: e.target.checked })}
                    className="rounded accent-rose-600"
                  />
                  <span className="inline-flex items-center gap-1">
                    <Smile className="w-3.5 h-3.5 text-amber-500" />
                    <span>{isEn ? 'Allow reactions' : 'فعال بودن ری‌اکت‌ها'}</span>
                  </span>
                </label>
                {editingStream.streamKind === 'podcast' && (
                  <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editForm.allowGuestRequests}
                      onChange={(e) => setEditForm({ ...editForm, allowGuestRequests: e.target.checked })}
                      className="rounded accent-violet-600"
                    />
                    <span>{isEn ? 'Allow guest mic requests' : 'مجوز درخواست میکروفون شنوندگان'}</span>
                  </label>
                )}
              </div>
              {editForm.allowReactions && (
                <div className="pt-2 border-t border-white/10 space-y-1.5">
                  <div className={`text-[11px] font-semibold ${mutedCls}`}>
                    {isEn ? 'Allowed reaction emojis:' : 'ایموجی‌های مجاز ری‌اکت:'}
                  </div>
                  <ReactionPicker
                    selected={editForm.allowedReactions}
                    onChange={(next) => setEditForm({ ...editForm, allowedReactions: next })}
                    isLightMode={isLightMode}
                    isEn={isEn}
                  />
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingStream(null)}
                  disabled={savingEdit}
                  className={`px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                    isLightMode ? 'border-slate-300 hover:bg-slate-100' : 'border-white/15 hover:bg-white/10'
                  }`}
                >
                  {isEn ? 'Cancel' : 'انصراف'}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isEn ? 'Save Changes' : 'ذخیره تغییرات'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Read & Manage All Comments Modal (with commenter IP addresses) */}
      {commentsStream && typeof document !== 'undefined' && createPortal(
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[11500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overscroll-contain"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCommentsStream(null);
          }}
        >
          <div className={`w-full max-w-2xl max-h-[85vh] rounded-2xl border shadow-2xl overflow-hidden flex flex-col ${surfaceCls}`}>
            <div className={`px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
              <div className="min-w-0">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-sky-500 shrink-0" />
                  <span className="truncate">
                    {isEn ? `Comments: ${commentsStream.title}` : `کامنت‌های «${commentsStream.title}»`}
                  </span>
                </h3>
                <p className={`text-[11px] mt-0.5 ${mutedCls}`}>
                  {isEn
                    ? `${commentsList.length} total messages with sender IP addresses`
                    : `${commentsList.length} پیام ثبت‌شده همراه با آدرس IP ارسال‌کننده`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCommentsStream(null)}
                className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0 ${
                  isLightMode ? 'hover:bg-slate-100' : 'hover:bg-white/10'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`px-5 py-3 border-b flex items-center gap-2 shrink-0 ${isLightMode ? 'border-slate-200 bg-slate-50/70' : 'border-white/10 bg-white/[0.02]'}`}>
              <div className="relative flex-1">
                <Search className={`w-3.5 h-3.5 absolute top-1/2 -translate-y-1/2 start-3 ${mutedCls}`} />
                <input
                  type="text"
                  value={commentSearch}
                  onChange={(e) => setCommentSearch(e.target.value)}
                  placeholder={isEn ? 'Search user, text, or IP...' : 'جستجو در نام کاربر، متن پیام یا آدرس IP...'}
                  className={`w-full h-9 ps-9 pe-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                />
              </div>
              <button
                type="button"
                onClick={() => void openCommentsModal(commentsStream)}
                className={`h-9 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                  isLightMode ? 'bg-white border-slate-300 hover:bg-slate-50' : 'bg-white/5 border-white/15 hover:bg-white/10'
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${commentsLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isEn ? 'Refresh' : 'بروزرسانی'}</span>
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-2.5">
              {commentsLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                  <span className={`text-xs ${mutedCls}`}>{isEn ? 'Loading comments...' : 'در حال دریافت کامنت‌ها...'}</span>
                </div>
              ) : filteredComments.length === 0 ? (
                <div className={`py-12 text-center text-xs ${mutedCls}`}>
                  {commentsList.length === 0
                    ? isEn ? 'No comments have been posted yet.' : 'هنوز هیچ کامنتی ثبت نشده است.'
                    : isEn ? 'No matching comments found.' : 'کامنتی با این جستجو پیدا نشد.'}
                </div>
              ) : (
                filteredComments.map((c) => (
                  <div
                    key={c.id}
                    className={`p-3 rounded-xl border flex items-start justify-between gap-3 ${
                      isLightMode ? 'bg-slate-50/70 border-slate-200' : 'bg-white/[0.03] border-white/10'
                    }`}
                  >
                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`font-bold ${c.isHost ? 'text-rose-500' : ''}`}>
                          {c.senderName}
                        </span>
                        {c.isHost && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold">
                            {isEn ? 'HOST' : 'میزبان'}
                          </span>
                        )}
                        <span
                          dir="ltr"
                          className={`px-2 py-0.5 rounded-md font-mono text-[10px] border ${
                            isLightMode
                              ? 'bg-white border-slate-300 text-slate-700'
                              : 'bg-slate-950/70 border-white/15 text-sky-300'
                          }`}
                        >
                          IP: {c.ipAddress || '—'}
                        </span>
                        <span className={`text-[10px] ${mutedCls}`}>
                          {formatPersianDate(c.createdAt, isEn)}
                        </span>
                      </div>
                      <p className={`text-xs sm:text-sm leading-relaxed break-words ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>
                        {c.text}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={deletingCommentId === c.id}
                      onClick={() => void handleDeleteComment(c.id)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/15 transition cursor-pointer shrink-0 disabled:opacity-40"
                      title={isEn ? 'Delete comment' : 'حذف کامنت'}
                    >
                      {deletingCommentId === c.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* End Live Confirmation Modal */}
      {endingStream && typeof document !== 'undefined' && createPortal(
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[11500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overscroll-contain"
        >
          <div className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${surfaceCls}`}>
            <div className="flex items-center gap-2.5 text-rose-500 font-bold text-sm">
              <Square className="w-4 h-4 fill-current" />
              <span>{isEn ? 'End Live Broadcast?' : 'پایان دادن به پخش زنده؟'}</span>
            </div>
            <p className={`text-xs leading-relaxed ${mutedCls}`}>
              {isPodcast
                ? isEn
                  ? `Are you sure you want to stop "${endingStream.title}" for all listeners?`
                  : `آیا مطمئن هستید که می‌خواهید پخش زنده صوتی «${endingStream.title}» را برای همه شنوندگان متوقف کنید؟`
                : isEn
                ? `Are you sure you want to stop "${endingStream.title}" for all viewers?`
                : `آیا مطمئن هستید که می‌خواهید پخش زنده «${endingStream.title}» را برای همه بینندگان متوقف کنید؟`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEndingStream(null)}
                disabled={endingBusy}
                className={`px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                  isLightMode ? 'border-slate-300 hover:bg-slate-100' : 'border-white/15 hover:bg-white/10'
                }`}
              >
                {isEn ? 'Cancel' : 'انصراف'}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmEnd()}
                disabled={endingBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {endingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isEn ? 'End Now' : 'بله، پایان پخش'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={Boolean(deletingStream)}
        title={isEn ? 'Delete Live Broadcast' : 'حذف پخش زنده'}
        itemName={deletingStream?.title || ''}
        message={
          isEn
            ? 'This will permanently delete this live broadcast record and its chat history.'
            : 'با حذف این مورد، اطلاعات و تاریخچه چت این پخش زنده برای همیشه پاک می‌شود.'
        }
        chips={deleteChips}
        isDeleting={deletingBusy}
        isLightMode={isLightMode}
        isRtl={isRtl}
        isEn={isEn}
        onCancel={() => setDeletingStream(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      {/* Bulk End Confirmation Modal */}
      {bulkConfirm === 'end' && typeof document !== 'undefined' && createPortal(
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[11500] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overscroll-contain"
        >
          <div className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${surfaceCls}`}>
            <div className="flex items-center gap-2.5 text-rose-500 font-bold text-sm">
              <Square className="w-4 h-4 fill-current" />
              <span>{isEn ? 'End Selected Live Broadcasts?' : 'پایان دادن به پخش‌های زنده انتخاب‌شده؟'}</span>
            </div>
            <p className={`text-xs leading-relaxed ${mutedCls}`}>
              {isPodcast
                ? isEn
                  ? `Are you sure you want to stop ${selectedLiveCount} active live podcast(s) for all listeners?`
                  : `آیا مطمئن هستید که می‌خواهید ${selectedLiveCount.toLocaleString('fa-IR')} پخش زنده پادکست فعال را برای همه شنوندگان متوقف کنید؟`
                : isEn
                ? `Are you sure you want to stop ${selectedLiveCount} active live broadcast(s) for all viewers?`
                : `آیا مطمئن هستید که می‌خواهید ${selectedLiveCount.toLocaleString('fa-IR')} پخش زنده فعال را برای همه بینندگان متوقف کنید؟`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkConfirm(null)}
                disabled={bulkBusy === 'end'}
                className={`px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                  isLightMode ? 'border-slate-300 hover:bg-slate-100' : 'border-white/15 hover:bg-white/10'
                }`}
              >
                {isEn ? 'Cancel' : 'انصراف'}
              </button>
              <button
                type="button"
                onClick={() => void runBulkAction('end')}
                disabled={bulkBusy === 'end'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {bulkBusy === 'end' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isEn ? 'End All Selected' : 'بله، پایان پخش‌ها'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Bulk Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={bulkConfirm === 'delete'}
        title={isEn ? 'Delete Selected Broadcasts' : 'حذف پخش‌های زنده انتخاب‌شده'}
        itemName={
          isEn
            ? `${selectedIds.size} selected broadcast(s)`
            : `${selectedIds.size.toLocaleString('fa-IR')} پخش زنده انتخاب‌شده`
        }
        message={
          selectedLiveCount > 0
            ? isEn
              ? `This will stop ${selectedLiveCount} active stream(s) and permanently delete all ${selectedIds.size} selected records and their chat history.`
              : `این عملیات ${selectedLiveCount.toLocaleString('fa-IR')} پخش زنده فعال را متوقف می‌کند و همه ${selectedIds.size.toLocaleString('fa-IR')} مورد انتخاب‌شده و تاریخچه چت آن‌ها را برای همیشه حذف می‌کند.`
            : isEn
            ? `This will permanently delete all ${selectedIds.size} selected broadcast records and their chat history.`
            : `با این عملیات همه ${selectedIds.size.toLocaleString('fa-IR')} پخش زنده انتخاب‌شده و تاریخچه چت آن‌ها برای همیشه پاک می‌شود.`
        }
        chips={[
          {
            label: `${isEn ? 'Selected' : 'تعداد انتخاب'}: ${selectedIds.size}`,
            mono: true,
          },
          ...(selectedLiveCount > 0
            ? [
                {
                  label: `${isEn ? 'Active live' : 'در حال پخش'}: ${selectedLiveCount}`,
                  mono: true,
                },
              ]
            : []),
        ]}
        isDeleting={bulkBusy === 'delete'}
        isLightMode={isLightMode}
        isRtl={isRtl}
        isEn={isEn}
        onCancel={() => setBulkConfirm(null)}
        onConfirm={() => void runBulkAction('delete')}
      />

      {/* Watch / Inspect Stream Modal */}
      {viewingStream && (
        <LiveStreamViewerModal
          streamId={viewingStream.id}
          initialStream={viewingStream}
          isAuthenticated={true}
          isRtl={isRtl}
          isEn={isEn}
          isLightMode={isLightMode}
          onClose={() => setViewingStream(null)}
        />
      )}

      {/* Schedule Future Live Modal */}
      <ScheduleLiveModal
        open={scheduleOpen}
        kind={kind}
        isLightMode={isLightMode}
        isRtl={isRtl}
        isEn={isEn}
        onClose={() => setScheduleOpen(false)}
        onScheduled={(created) => {
          setScheduleOpen(false);
          setStreams((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
          setStats((prev) => {
            const next = {
              ...prev,
              total: prev.total + 1,
              scheduledCount: (prev.scheduledCount || 0) + 1,
            };
            onStatsChange?.(next);
            return next;
          });
          onNotify(
            'success',
            isEn
              ? `"${created.title}" scheduled successfully.`
              : `پخش زنده «${created.title}» با موفقیت زمان‌بندی شد.`
          );
        }}
      />
    </div>
  );
};
