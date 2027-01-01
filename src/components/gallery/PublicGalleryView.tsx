import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Play,
  Pause,
  Search,
  Grid2x2,
  List,
  LogIn,
  LayoutDashboard,
  Film,
  X,
  Sun,
  Moon,
  Clock,
  Eye,
  Menu,
  Video,
  Flame,
  Sparkles,
  FolderOpen,
  Hash,
  Bell,
  BellRing,
  Loader2,
  Flag,
  Headphones,
  Podcast,
  ChevronDown,
  Building2,
  Heart,
  Radio,
} from 'lucide-react';
import { VideoCategoryItem, VideoGalleryItemDto, VideoGallerySettings } from '../../types';
import { buildOrderedCategoryList } from './categoryTree';
import {
  fetchPublicGalleryBootstrap,
  fetchPublicVideoDetail,
  fetchPublicVideos,
  fetchPushVapidPublicKey,
  addStoredSeenVideoIds,
  formatDuration,
  formatPersianDate,
  formatResolution,
  getStoredSubscribedCategoryIds,
  getWatchProgressMap,
  notifyNotificationSubscriptionsChanged,
  setStoredFallbackCategoryId,
  setStoredSubscribedCategoryId,
  subscribeCategoryPush,
  unsubscribeCategoryPush,
  urlBase64ToUint8Array,
  WatchProgressEntry,
} from '../../services/galleryApi';
import {
  fetchPublicPodcastBootstrap,
  fetchPublicPodcastEpisode,
  fetchPublicPodcastEpisodes,
  formatAudioTime,
  PodcastCategoryDto,
  PodcastEpisodeDto,
  PodcastSettingsDto,
} from '../../services/podcastApi';
import { PublicPodcastSection } from '../podcasts/PublicPodcastSection';
import { PodcastCoverArt, PodcastChannelCoverStack } from '../podcasts/PodcastCoverArt';
import { buildOrderedPodcastCategoryList, getPodcastCategoryBreadcrumb } from '../podcasts/podcastCategoryTree';
import { usePodcastPlayer } from '../podcasts/PodcastPlayerContext';
import { useLiveAudioBackground } from '../podcasts/LiveAudioBackgroundContext';
import { VideoPlayerModal } from './VideoPlayerModal';
import { LiveBroadcastsSection } from './LiveBroadcastsSection';
import { LiveStreamViewerModal } from './LiveStreamViewerModal';
import { GoLiveStudioModal } from './GoLiveStudioModal';
import { GoLivePodcastStudioModal } from '../podcasts/GoLivePodcastStudioModal';
import {
  fetchLiveChannels,
  fetchLiveStreams,
  getLiveWsUrl,
  LiveStreamDto,
} from '../../services/liveApi';
import { getAuthToken } from '../../services/httpAuth';
import { ReportVideoModal } from './ReportVideoModal';
import { ReportPodcastModal } from '../podcasts/ReportPodcastModal';
import { AppToast, AppToastMessage } from '../common/AppToast';
import { useLanguage } from '../../i18n';
import { useScrollLock } from '../../utils/useScrollLock';

interface PublicGalleryViewProps {
  panelTitle?: string;
  isAuthenticated: boolean;
  isLightMode: boolean;
  onToggleTheme?: () => void;
  onOpenLogin: () => void;
  onOpenAdminPanel?: () => void;
}

type FeedFilter = 'home' | 'live' | 'featured' | 'trending' | 'newest' | 'podcasts';
const VALID_FEED_FILTERS: FeedFilter[] = ['home', 'live', 'featured', 'trending', 'newest', 'podcasts'];

function readPublicGalleryUrlState(): {
  feedFilter: FeedFilter;
  selectedCategoryId: string;
  selectedPodcastCatId: string | null;
  selectedTag: string;
  sortBy: 'newest' | 'popular' | 'duration' | 'title';
} {
  if (typeof window === 'undefined') {
    return { feedFilter: 'home', selectedCategoryId: 'all', selectedPodcastCatId: null, selectedTag: '', sortBy: 'newest' };
  }
  const params = new URLSearchParams(window.location.search);
  const rawTab = (params.get('tab') || '').trim().toLowerCase() as FeedFilter;
  const podcastChannel = (params.get('podcastChannel') || '').trim() || null;
  const podcastId = (params.get('podcast') || '').trim();
  const category = (params.get('category') || '').trim() || 'all';
  const tag = (params.get('tag') || '').trim();

  let feedFilter: FeedFilter = VALID_FEED_FILTERS.includes(rawTab) ? rawTab : 'home';
  if (podcastChannel || podcastId) {
    feedFilter = 'podcasts';
  }
  const selectedCategoryId = feedFilter === 'podcasts' ? 'all' : category;
  const sortBy: 'newest' | 'popular' | 'duration' | 'title' =
    feedFilter === 'trending' ? 'popular' : 'newest';

  return {
    feedFilter,
    selectedCategoryId,
    selectedPodcastCatId: feedFilter === 'podcasts' ? podcastChannel : null,
    selectedTag: feedFilter === 'podcasts' ? '' : tag,
    sortBy,
  };
}

const INITIAL_VIDEOS_COUNT = 12;
const LOAD_MORE_VIDEOS_STEP = 8;

const CHANNEL_ACCENTS: Record<string, { bg: string; text: string; grad: string }> = {
  rose: { bg: 'bg-rose-600', text: 'text-rose-500', grad: 'from-rose-700 via-rose-900 to-zinc-950' },
  emerald: { bg: 'bg-emerald-600', text: 'text-emerald-500', grad: 'from-emerald-700 via-emerald-900 to-zinc-950' },
  cyan: { bg: 'bg-cyan-600', text: 'text-cyan-500', grad: 'from-cyan-700 via-sky-900 to-zinc-950' },
  sky: { bg: 'bg-sky-600', text: 'text-sky-500', grad: 'from-sky-700 via-blue-900 to-zinc-950' },
  indigo: { bg: 'bg-indigo-600', text: 'text-indigo-500', grad: 'from-indigo-700 via-indigo-950 to-zinc-950' },
  amber: { bg: 'bg-amber-600', text: 'text-amber-500', grad: 'from-amber-700 via-orange-900 to-zinc-950' },
  violet: { bg: 'bg-violet-600', text: 'text-violet-500', grad: 'from-violet-700 via-purple-900 to-zinc-950' },
  slate: { bg: 'bg-slate-600', text: 'text-slate-400', grad: 'from-slate-700 via-slate-900 to-zinc-950' },
};

function getChannelAccent(color?: string) {
  return CHANNEL_ACCENTS[color || ''] || CHANNEL_ACCENTS.rose;
}

function getChannelInitial(name: string): string {
  const clean = (name || '').trim();
  if (!clean) return 'C';
  return clean.slice(0, 1).toUpperCase();
}

function formatCompactCount(n: number, isEn: boolean): string {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}${isEn ? 'M' : 'M'}`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(num >= 10_000 ? 0 : 1)}K`;
  return isEn ? String(num) : num.toLocaleString('fa-IR');
}

const ShimmerBlock: React.FC<{
  isLightMode?: boolean;
  className?: string;
}> = ({ isLightMode = false, className = '' }) => (
  <div
    aria-hidden="true"
    className={`vg-shimmer ${isLightMode ? 'vg-shimmer-light' : ''} ${className}`}
  />
);

const ThumbnailImage: React.FC<{
  src?: string | null;
  alt: string;
  color?: string;
  isLightMode?: boolean;
  className?: string;
}> = ({ src, alt, color, isLightMode = false, className = '' }) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const accent = getChannelAccent(color);

  useEffect(() => {
    setFailed(false);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`w-full h-full bg-gradient-to-br ${accent.grad} flex flex-col items-center justify-center p-4 text-center ${className}`}
      >
        <Film className="w-8 h-8 text-white/45 mb-2" />
        <span className="text-xs font-medium text-white/75 line-clamp-2 max-w-[85%]">{alt}</span>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden">
      {!loaded && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 vg-shimmer ${isLightMode ? 'vg-shimmer-light' : ''}`}
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => {
          setFailed(true);
          setLoaded(true);
        }}
        className={`w-full h-full object-cover transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${className}`}
        loading="lazy"
      />
    </div>
  );
};

const WatchProgressBar: React.FC<{ percent?: number }> = ({ percent }) => {
  if (!percent || percent <= 0) return null;
  const clamped = Math.max(2, Math.min(100, percent));
  return (
    <div
      dir="ltr"
      className="absolute bottom-0 inset-x-0 h-[3.5px] bg-white/25 pointer-events-none z-[5]"
      aria-hidden="true"
    >
      <div
        className="absolute left-0 top-0 bottom-0 bg-rose-600 transition-[width] duration-300"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
};

export const PublicGalleryView: React.FC<PublicGalleryViewProps> = ({
  panelTitle,
  isAuthenticated,
  isLightMode,
  onToggleTheme,
  onOpenLogin,
  onOpenAdminPanel,
}) => {
  const { isRtl, isEn, language, setLanguage } = useLanguage();

  const [settings, setSettings] = useState<VideoGallerySettings | null>(null);
  const [categories, setCategories] = useState<VideoCategoryItem[]>([]);
  const [featuredVideo, setFeaturedVideo] = useState<VideoGalleryItemDto | null>(null);
  const [categoryFeaturedVideo, setCategoryFeaturedVideo] = useState<VideoGalleryItemDto | null>(null);
  const [popularTags, setPopularTags] = useState<{ tag: string; count: number }[]>([]);
  const [totalVideos, setTotalVideos] = useState(0);
  const [totalViews, setTotalViews] = useState(0);

  const [videos, setVideos] = useState<VideoGalleryItemDto[]>([]);
  const [totalMatchingVideos, setTotalMatchingVideos] = useState(0);
  const [loadingBootstrap, setLoadingBootstrap] = useState(true);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [loadingMoreVideos, setLoadingMoreVideos] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initialUrlState = useMemo(() => readPublicGalleryUrlState(), []);
  const [feedFilter, setFeedFilter] = useState<FeedFilter>(initialUrlState.feedFilter);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(initialUrlState.selectedCategoryId);
  const [selectedTag, setSelectedTag] = useState<string>(initialUrlState.selectedTag);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'duration' | 'title'>(initialUrlState.sortBy);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  useScrollLock(mobileDrawerOpen);
  const [expandedVideoCatIds, setExpandedVideoCatIds] = useState<Set<string>>(() => new Set());
  const [expandedPodcastCatIds, setExpandedPodcastCatIds] = useState<Set<string>>(() => new Set());

  const [activeVideo, setActiveVideo] = useState<VideoGalleryItemDto | null>(null);
  const [reportTargetVideo, setReportTargetVideo] = useState<VideoGalleryItemDto | null>(null);
  const [reportTargetPodcast, setReportTargetPodcast] = useState<PodcastEpisodeDto | null>(null);
  const [subscribedCatIds, setSubscribedCatIds] = useState<string[]>(() =>
    typeof window !== 'undefined' ? getStoredSubscribedCategoryIds() : []
  );
  const [progressMap, setProgressMap] = useState<Record<string, WatchProgressEntry>>(() =>
    typeof window !== 'undefined' ? getWatchProgressMap() : {}
  );
  const [subBusyCatId, setSubBusyCatId] = useState<string | null>(null);
  const [toast, setToast] = useState<AppToastMessage | null>(null);

  const [podcastSettings, setPodcastSettings] = useState<PodcastSettingsDto | null>(null);
  const [podcastCategories, setPodcastCategories] = useState<PodcastCategoryDto[]>([]);
  const [podcastEpisodes, setPodcastEpisodes] = useState<PodcastEpisodeDto[]>([]);
  const [featuredPodcast, setFeaturedPodcast] = useState<PodcastEpisodeDto | null>(null);
  const [selectedPodcastCatId, setSelectedPodcastCatId] = useState<string | null>(initialUrlState.selectedPodcastCatId);
  const { currentEpisode, isPlaying, playEpisode, togglePlay, syncLikedIds } = usePodcastPlayer();
  const { openLivePodcast } = useLiveAudioBackground();

  // Live Streaming state (real-time via /ws/live lobby subscription)
  const [liveStreams, setLiveStreams] = useState<LiveStreamDto[]>([]);
  const [activeLiveStream, setActiveLiveStream] = useState<LiveStreamDto | null>(null);
  const handleSelectLiveStream = useCallback((s: LiveStreamDto) => {
    if (s.streamKind === 'podcast') {
      openLivePodcast(s);
    } else {
      setActiveLiveStream(s);
    }
  }, [openLivePodcast]);
  const [goLiveOpen, setGoLiveOpen] = useState(false);
  const [goLivePodcastOpen, setGoLivePodcastOpen] = useState(false);
  const [canGoLive, setCanGoLive] = useState(false);
  const [canGoLivePodcast, setCanGoLivePodcast] = useState(false);

  const liveEnabled = settings?.publicLiveEnabled !== false;
  const activeLiveCount = useMemo(
    () => (liveEnabled ? liveStreams.filter((s) => s.status === 'live').length : 0),
    [liveEnabled, liveStreams]
  );

  useEffect(() => {
    if (!liveEnabled) {
      setLiveStreams([]);
      setActiveLiveStream(null);
      setGoLiveOpen(false);
      setFeedFilter((prev) => (prev === 'live' ? 'home' : prev));
      return;
    }

    let active = true;
    fetchLiveStreams({ status: 'all' })
      .then((data) => {
        if (active) setLiveStreams(data.streams || []);
      })
      .catch(() => {});

    let ws: WebSocket | null = null;
    let initialTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const connectLobby = () => {
      if (!active) return;
      try {
        ws = new WebSocket(getLiveWsUrl());
        ws.onopen = () => {
          if (!active) {
            try {
              ws?.close();
            } catch {}
            return;
          }
          ws?.send(
            JSON.stringify({
              type: 'lobby:subscribe',
              token: getAuthToken(),
            })
          );
        };
        ws.onmessage = (ev) => {
          let msg: any;
          try {
            msg = JSON.parse(String(ev.data || '{}'));
          } catch {
            return;
          }
          if (msg.type === 'live:list' && Array.isArray(msg.streams)) {
            setLiveStreams(msg.streams);
          } else if (msg.type === 'live:deleted' && msg.streamId) {
            setLiveStreams((prev) => prev.filter((s) => s.id !== msg.streamId));
            setActiveLiveStream((prev) => (prev && prev.id === msg.streamId ? null : prev));
          } else if (
            (msg.type === 'live:scheduled' ||
              msg.type === 'live:started' ||
              msg.type === 'live:updated' ||
              msg.type === 'live:ended') &&
            msg.stream?.id
          ) {
            setLiveStreams((prev) => {
              const existing = prev.find((s) => s.id === msg.stream.id);
              const incoming = msg.stream as LiveStreamDto;
              const merged: LiveStreamDto = {
                ...incoming,
                previewImageDataUrl:
                  incoming.previewImageDataUrl !== undefined
                    ? incoming.previewImageDataUrl
                    : existing?.previewImageDataUrl ?? null,
              };
              const filtered = prev.filter((s) => s.id !== merged.id);
              const next = [merged, ...filtered];
              const rank = (st: LiveStreamDto['status']) =>
                st === 'live' ? 0 : st === 'scheduled' ? 1 : 2;
              next.sort((a, b) => {
                const ra = rank(a.status);
                const rb = rank(b.status);
                if (ra !== rb) return ra - rb;
                if (a.status === 'live' && b.viewerCount !== a.viewerCount) return b.viewerCount - a.viewerCount;
                if (a.status === 'scheduled') {
                  return (
                    (Date.parse(a.scheduledFor || '') || Infinity) -
                    (Date.parse(b.scheduledFor || '') || Infinity)
                  );
                }
                return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime();
              });
              return next;
            });
          }
        };
        ws.onerror = () => {
          // Handled cleanly by onclose
        };
        ws.onclose = () => {
          if (active) {
            reconnectTimer = window.setTimeout(connectLobby, 5000);
          }
        };
      } catch {}
    };
    // Brief delay prevents interrupting the WS handshake during fast page loads/StrictMode mounts
    initialTimer = window.setTimeout(connectLobby, 350);

    return () => {
      active = false;
      if (initialTimer !== null) window.clearTimeout(initialTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws) {
        try {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onclose = null;
          ws.onerror = null;
          ws.close();
        } catch {}
        ws = null;
      }
    };
  }, [isAuthenticated, liveEnabled]);

  useEffect(() => {
    if (!isAuthenticated || !liveEnabled) {
      setCanGoLive(false);
      setCanGoLivePodcast(false);
      return;
    }
    let active = true;
    fetchLiveChannels('video')
      .then((res) => {
        if (active) setCanGoLive(Boolean(res.canGoLive));
      })
      .catch(() => {
        if (active) setCanGoLive(false);
      });
    fetchLiveChannels('podcast')
      .then((res) => {
        if (active) setCanGoLivePodcast(Boolean(res.canGoLive));
      })
      .catch(() => {
        if (active) setCanGoLivePodcast(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, liveEnabled]);

  // Keep URL query parameters synchronized with active public view so F5 refreshes in place
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== '/') return;
    try {
      const url = new URL(window.location.href);
      if (feedFilter && feedFilter !== 'home') {
        url.searchParams.set('tab', feedFilter);
      } else {
        url.searchParams.delete('tab');
      }
      if (feedFilter === 'podcasts' && selectedPodcastCatId) {
        url.searchParams.set('podcastChannel', selectedPodcastCatId);
      } else {
        url.searchParams.delete('podcastChannel');
      }
      if (feedFilter !== 'podcasts' && selectedCategoryId && selectedCategoryId !== 'all') {
        url.searchParams.set('category', selectedCategoryId);
      } else {
        url.searchParams.delete('category');
      }
      if (feedFilter !== 'podcasts' && selectedTag) {
        url.searchParams.set('tag', selectedTag);
      } else {
        url.searchParams.delete('tag');
      }
      const next = `${url.pathname}${url.search}${url.hash}`;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (next !== current) {
        window.history.replaceState({}, '', next);
      }
    } catch {}
  }, [feedFilter, selectedCategoryId, selectedPodcastCatId, selectedTag]);

  // Restore view state when navigating with browser Back/Forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      if (window.location.pathname !== '/') return;
      const next = readPublicGalleryUrlState();
      setFeedFilter(next.feedFilter);
      setSelectedCategoryId(next.selectedCategoryId);
      setSelectedPodcastCatId(next.selectedPodcastCatId);
      setSelectedTag(next.selectedTag);
      setSortBy(next.sortBy);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const refreshProgress = () => setProgressMap(getWatchProgressMap());
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'vg_watch_progress') refreshProgress();
    };
    window.addEventListener('vg:progress-updated', refreshProgress);
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', refreshProgress);
    return () => {
      window.removeEventListener('vg:progress-updated', refreshProgress);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', refreshProgress);
    };
  }, []);

  const showToast = useCallback((type: AppToastMessage['type'], text: string, durationMs = 4000) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), durationMs);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 260);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const loadBootstrap = useCallback(async () => {
    try {
      setLoadingBootstrap(true);
      const data = await fetchPublicGalleryBootstrap();
      setSettings(data.settings);
      setCategories(data.categories || []);
      setFeaturedVideo(data.featuredVideo || null);
      setPopularTags(data.popularTags || []);
      setTotalVideos(data.totalVideos || 0);
      setTotalViews(data.totalViews || 0);
      setError(null);
    } catch (e: any) {
      setError(e?.message || (isEn ? 'Unable to load video portal.' : 'خطا در بارگذاری پورتال ویدیوها'));
    } finally {
      setLoadingBootstrap(false);
    }
  }, [isEn]);

  const isFeaturedFeed = feedFilter === 'featured' && selectedCategoryId === 'all' && !debouncedSearch && !selectedTag;

  const loadVideos = useCallback(async () => {
    try {
      setLoadingVideos(true);
      const effectiveCategoryId = isFeaturedFeed
        ? 'featured'
        : selectedCategoryId !== 'all'
        ? selectedCategoryId
        : undefined;
      let res = await fetchPublicVideos({
        categoryId: effectiveCategoryId,
        tag: selectedTag || undefined,
        search: debouncedSearch || undefined,
        sort: sortBy,
        offset: 0,
        limit: INITIAL_VIDEOS_COUNT,
      });
      if (isFeaturedFeed && (res.total || 0) === 0) {
        res = await fetchPublicVideos({
          sort: sortBy,
          offset: 0,
          limit: INITIAL_VIDEOS_COUNT,
        });
      }
      setVideos(res.videos || []);
      setTotalMatchingVideos(res.total ?? (res.videos || []).length);
      setCategoryFeaturedVideo(selectedCategoryId !== 'all' ? res.categoryFeaturedVideo || null : null);
      setError(null);
    } catch (e: any) {
      setError(e?.message || (isEn ? 'Failed to fetch videos.' : 'خطا در دریافت فهرست ویدیوها'));
    } finally {
      setLoadingVideos(false);
    }
  }, [isFeaturedFeed, selectedCategoryId, selectedTag, debouncedSearch, sortBy, isEn]);

  const handleLoadMoreVideos = useCallback(async () => {
    if (loadingMoreVideos || loadingVideos || videos.length >= totalMatchingVideos) return;
    try {
      setLoadingMoreVideos(true);
      const effectiveCategoryId = isFeaturedFeed
        ? 'featured'
        : selectedCategoryId !== 'all'
        ? selectedCategoryId
        : undefined;
      const res = await fetchPublicVideos({
        categoryId: effectiveCategoryId,
        tag: selectedTag || undefined,
        search: debouncedSearch || undefined,
        sort: sortBy,
        offset: videos.length,
        limit: LOAD_MORE_VIDEOS_STEP,
      });
      const nextChunk = res.videos || [];
      setVideos((prev) => {
        const seen = new Set(prev.map((v) => v.id));
        const merged = [...prev];
        for (const item of nextChunk) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
      if (typeof res.total === 'number') {
        setTotalMatchingVideos(res.total);
      }
    } catch (e: any) {
      showToast('error', e?.message || (isEn ? 'Failed to load more videos.' : 'خطا در بارگذاری ویدیوهای بیشتر'));
    } finally {
      setLoadingMoreVideos(false);
    }
  }, [
    loadingMoreVideos,
    loadingVideos,
    videos.length,
    totalMatchingVideos,
    isFeaturedFeed,
    selectedCategoryId,
    selectedTag,
    debouncedSearch,
    sortBy,
    showToast,
    isEn,
  ]);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    loadVideos();
  }, [loadVideos]);

  const loadPodcasts = useCallback(async () => {
    try {
      const [boot, eps] = await Promise.all([
        fetchPublicPodcastBootstrap(),
        fetchPublicPodcastEpisodes({ sort: 'newest' }),
      ]);
      setPodcastSettings(boot.settings || null);
      setPodcastCategories(boot.categories || []);
      setFeaturedPodcast(boot.featuredEpisode || null);
      setPodcastEpisodes(eps.episodes || []);
      if (Array.isArray(boot.likedEpisodeIds) && boot.likedEpisodeIds.length > 0) {
        syncLikedIds(boot.likedEpisodeIds);
      }
    } catch {
      // Keep video gallery resilient if podcasts are unavailable
    }
  }, [syncLikedIds]);

  useEffect(() => {
    loadPodcasts();
  }, [loadPodcasts]);

  // Deep-link support (?video=<id> and ?podcast=<id>)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const vid = params.get('video');
    if (vid) {
      fetchPublicVideoDetail(vid)
        .then((res) => {
          if (res.video) setActiveVideo(res.video);
        })
        .catch(() => {});
    }
    const pChan = params.get('podcastChannel');
    if (pChan) {
      setFeedFilter('podcasts');
      setSelectedPodcastCatId(pChan);
    }
    const pid = params.get('podcast');
    if (pid) {
      fetchPublicPodcastEpisode(pid)
        .then((res) => {
          if (res.episode) {
            setFeedFilter('podcasts');
            playEpisode(res.episode, undefined, true);
          }
        })
        .catch(() => {});
    }
  }, [playEpisode]);

  const openVideo = useCallback((video: VideoGalleryItemDto) => {
    setActiveVideo(video);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('video', video.id);
      window.history.replaceState({}, '', url.toString());
    } catch {}
  }, []);

  const closeVideo = useCallback(() => {
    setActiveVideo(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('video');
      window.history.replaceState({}, '', url.toString());
    } catch {}
  }, []);

  const handleVideoUpdated = useCallback((updated: VideoGalleryItemDto) => {
    setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    setFeaturedVideo((prev) => (prev && prev.id === updated.id ? updated : prev));
  }, []);

  const categoryMap = useMemo(() => {
    const m = new Map<string, VideoCategoryItem>();
    categories.forEach((c) => m.set(c.id, c));
    return m;
  }, [categories]);

  const orderedCategories = useMemo(() => buildOrderedCategoryList(categories), [categories]);

  const orderedPodcastCategories = useMemo(
    () => buildOrderedPodcastCategoryList(podcastCategories),
    [podcastCategories]
  );

  const videoCategoryTreeMeta = useMemo(() => {
    const byId = new Map<string, VideoCategoryItem>();
    categories.forEach((c) => byId.set(c.id, c));
    const parentIds = new Set<string>();
    categories.forEach((c) => {
      if (c.parentId && byId.has(c.parentId) && c.parentId !== c.id) {
        parentIds.add(c.parentId);
      }
    });
    return { byId, parentIds };
  }, [categories]);

  const podcastCategoryTreeMeta = useMemo(() => {
    const byId = new Map<string, PodcastCategoryDto>();
    podcastCategories.forEach((c) => byId.set(c.id, c));
    const parentIds = new Set<string>();
    podcastCategories.forEach((c) => {
      if (c.parentId && byId.has(c.parentId) && c.parentId !== c.id) {
        parentIds.add(c.parentId);
      }
    });
    return { byId, parentIds };
  }, [podcastCategories]);

  const isTreeNodeVisible = useCallback(
    <T extends { id: string; parentId?: string | null }>(
      node: T,
      byId: Map<string, T>,
      expandedIds: Set<string>
    ): boolean => {
      const seen = new Set<string>([node.id]);
      let parentId = node.parentId || null;
      while (parentId && byId.has(parentId) && !seen.has(parentId)) {
        seen.add(parentId);
        if (!expandedIds.has(parentId)) return false;
        parentId = byId.get(parentId)?.parentId || null;
      }
      return true;
    },
    []
  );

  const toggleVideoCatExpand = useCallback((id: string) => {
    setExpandedVideoCatIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const togglePodcastCatExpand = useCallback((id: string) => {
    setExpandedPodcastCatIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Auto-expand ancestor chain when a subcategory is active (e.g. URL deep-link or card click)
  useEffect(() => {
    if (selectedCategoryId === 'all') return;
    const ancestors: string[] = [];
    const seen = new Set<string>([selectedCategoryId]);
    let pid = videoCategoryTreeMeta.byId.get(selectedCategoryId)?.parentId || null;
    while (pid && videoCategoryTreeMeta.byId.has(pid) && !seen.has(pid)) {
      seen.add(pid);
      ancestors.push(pid);
      pid = videoCategoryTreeMeta.byId.get(pid)?.parentId || null;
    }
    if (ancestors.length > 0) {
      setExpandedVideoCatIds((prev) => {
        if (ancestors.every((a) => prev.has(a))) return prev;
        const next = new Set(prev);
        ancestors.forEach((a) => next.add(a));
        return next;
      });
    }
  }, [selectedCategoryId, videoCategoryTreeMeta]);

  useEffect(() => {
    if (!selectedPodcastCatId) return;
    const ancestors: string[] = [];
    const seen = new Set<string>([selectedPodcastCatId]);
    let pid = podcastCategoryTreeMeta.byId.get(selectedPodcastCatId)?.parentId || null;
    while (pid && podcastCategoryTreeMeta.byId.has(pid) && !seen.has(pid)) {
      seen.add(pid);
      ancestors.push(pid);
      pid = podcastCategoryTreeMeta.byId.get(pid)?.parentId || null;
    }
    if (ancestors.length > 0) {
      setExpandedPodcastCatIds((prev) => {
        if (ancestors.every((a) => prev.has(a))) return prev;
        const next = new Set(prev);
        ancestors.forEach((a) => next.add(a));
        return next;
      });
    }
  }, [selectedPodcastCatId, podcastCategoryTreeMeta]);

  const trendingPodcasts = useMemo(() => {
    if (podcastEpisodes.length === 0) return [];
    return [...podcastEpisodes]
      .sort((a, b) => (b.playsCount || 0) - (a.playsCount || 0) || (b.likesCount || 0) - (a.likesCount || 0))
      .slice(0, 6);
  }, [podcastEpisodes]);

  const latestPodcasts = useMemo(() => {
    if (podcastEpisodes.length === 0) return [];
    return [...podcastEpisodes]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 6);
  }, [podcastEpisodes]);

  const matchingPodcasts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q || podcastEpisodes.length === 0) return [];
    return podcastEpisodes.filter((ep) => {
      const breadcrumb = getPodcastCategoryBreadcrumb(ep.categoryId, podcastCategories).toLowerCase();
      const tagMatch = (ep.tags || []).some((t) => t.toLowerCase().includes(q));
      return (
        ep.title.toLowerCase().includes(q) ||
        (ep.hostName || '').toLowerCase().includes(q) ||
        (ep.categoryName || '').toLowerCase().includes(q) ||
        (ep.ownerDepartment || '').toLowerCase().includes(q) ||
        breadcrumb.includes(q) ||
        (ep.description || '').toLowerCase().includes(q) ||
        tagMatch
      );
    });
  }, [debouncedSearch, podcastEpisodes, podcastCategories]);

  const topLevelCategories = useMemo(
    () => categories.filter((c) => !c.parentId || !categoryMap.has(c.parentId)),
    [categories, categoryMap]
  );

  const activeCategory = selectedCategoryId !== 'all' ? categoryMap.get(selectedCategoryId) || null : null;

  const displayedVideos = useMemo(() => {
    if (feedFilter === 'featured' && selectedCategoryId === 'all' && !debouncedSearch && !selectedTag) {
      const feat = videos.filter((v) => v.featured);
      return feat.length > 0 ? feat : videos;
    }
    return videos;
  }, [videos, feedFilter, selectedCategoryId, debouncedSearch, selectedTag]);

  const hasActiveFilters = Boolean(
    selectedCategoryId !== 'all' || selectedTag || debouncedSearch || feedFilter === 'featured'
  );

  const portalTitle = settings?.publicGalleryTitle ?? panelTitle ?? 'VideoGallery';
  const portalSubtitle =
    settings?.publicGallerySubtitle !== undefined
      ? settings.publicGallerySubtitle
      : isEn
      ? 'Corporate Video Streaming & Learning Portal'
      : 'پورتال یوتیوب سازمانی برای ویدیوهای آموزشی، جلسات و اطلاعیه‌ها';
  const customFooterText = (settings?.publicGalleryFooterText || '').trim();
  const videosNavLabel = (settings?.publicVideosNavLabel || '').trim() || (isEn ? 'Videos' : 'ویدیوها');
  const podcastsNavLabel = (settings?.publicPodcastsNavLabel || '').trim() || (isEn ? 'Podcasts' : 'پادکست‌ها');
  const liveNavLabel = (settings?.publicLiveNavLabel || '').trim() || (isEn ? 'Live' : 'پخش زنده');
  const sidebarChannelsTitle =
    (settings?.publicSidebarChannelsTitle || '').trim() ||
    (isEn ? 'Departments & Channels' : 'کانال‌ها و واحدهای سازمانی');
  const sidebarPodcastChannelsTitle =
    (settings?.publicSidebarPodcastChannelsTitle || '').trim() ||
    (isEn ? 'Podcast Channels' : 'کانال‌های پادکست');
  const videosSectionTitle =
    (settings?.publicVideosSectionTitle || '').trim() ||
    (isEn ? 'Corporate videos' : 'ویدیوهای سازمانی');
  const videosSectionSubtitle = (settings?.publicVideosSectionSubtitle || '').trim();
  const channelsShowcaseTitle =
    (settings?.publicChannelsShowcaseTitle || '').trim() ||
    (isEn ? 'Corporate channels' : 'کانال‌ها و دسته‌بندی‌های سازمانی');
  const channelsShowcaseSubtitle = (settings?.publicChannelsShowcaseSubtitle || '').trim();

  const selectFeed = (feed: FeedFilter) => {
    setFeedFilter(feed);
    setSelectedCategoryId('all');
    setSelectedPodcastCatId(null);
    setSelectedTag('');
    if (feed === 'trending') setSortBy('popular');
    else if (feed === 'newest' || feed === 'home') setSortBy('newest');
    setMobileDrawerOpen(false);
  };

  const selectPodcastCategory = (id: string) => {
    setFeedFilter('podcasts');
    setSelectedCategoryId('all');
    setSelectedTag('');
    setSelectedPodcastCatId(id);
    setMobileDrawerOpen(false);
  };

  const selectCategory = (id: string) => {
    setSelectedCategoryId(id);
    if (id !== 'all') setFeedFilter('home');
    setSelectedTag('');
    setMobileDrawerOpen(false);
  };

  const resetAllFilters = () => {
    setFeedFilter('home');
    setSelectedCategoryId('all');
    setSelectedPodcastCatId(null);
    setSelectedTag('');
    setSearchInput('');
    setDebouncedSearch('');
    setSortBy('newest');
  };

  const activateFallbackNotificationSubscription = async (cat: VideoCategoryItem, sslIssue: boolean) => {
    try {
      const existing = await fetchPublicVideos({ categoryId: cat.id, sort: 'recent', limit: 100 });
      addStoredSeenVideoIds((existing.videos || []).map((v) => v.id));
    } catch {
      // Proceed even if initial seed fetch fails
    }
    setStoredFallbackCategoryId(cat.id, true);
    const nextIds = setStoredSubscribedCategoryId(cat.id, true);
    setSubscribedCatIds(nextIds);
    notifyNotificationSubscriptionsChanged();

    // Send a real one-time confirmation notification so users verify OS/browser alerts are not muted
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const confirmNotif = new Notification(
          isEn ? `Notifications enabled for ${cat.name}` : `اعلان‌های «${cat.name}» فعال شد`,
          {
            body: isEn
              ? 'You will be alerted when a new video is added to this channel.'
              : 'با انتشار ویدیوی جدید در این دسته‌بندی یا زیردسته‌های آن، اعلان دریافت خواهید کرد.',
            icon: '/favicon.svg',
            tag: `vg-sub-confirm-${cat.id}`,
          }
        );
        confirmNotif.onclick = () => {
          try {
            window.focus();
          } catch {}
          confirmNotif.close();
        };
      } catch {
        // Ignore restricted Notification constructor errors
      }
    }

    showToast(
      'info',
      sslIssue
        ? isEn
          ? `Live notifications enabled for "${cat.name}". Because this server uses an untrusted SSL certificate, alerts appear while any tab of this portal stays open. Install a trusted SSL certificate for closed-tab background push.`
          : `اعلان زنده برای «${cat.name}» فعال شد و یک اعلان آزمایشی ارسال گردید. تا زمانی که یکی از تب‌های این سامانه باز باشد (حتی پنل مدیریت)، اعلان ویدیوهای جدید نمایش داده می‌شود.`
        : isEn
        ? `Live notifications enabled for "${cat.name}" while this portal stays open.`
        : `اعلان زنده برای «${cat.name}» فعال شد و یک اعلان آزمایشی ارسال گردید.`,
      8000
    );
  };

  const handleToggleCategorySubscription = async (cat: VideoCategoryItem) => {
    if (typeof window === 'undefined') return;
    if (!('Notification' in window)) {
      showToast(
        'error',
        isEn
          ? 'Browser notifications are not supported in this browser or context (requires HTTPS or localhost).'
          : 'اعلان‌های مرورگر در این مرورگر یا بستر پشتیبانی نمی‌شود (نیازمند HTTPS یا localhost).'
      );
      return;
    }

    const isCurrentlySubscribed = subscribedCatIds.includes(cat.id);
    setSubBusyCatId(cat.id);

    try {
      if (isCurrentlySubscribed) {
        if ('serviceWorker' in navigator) {
          try {
            const existingReg = await navigator.serviceWorker.getRegistration('/');
            const existingSub = await existingReg?.pushManager?.getSubscription();
            const endpoint = existingSub?.endpoint || '';
            if (endpoint) {
              const res = await unsubscribeCategoryPush(cat.id, endpoint);
              setCategories((prev) =>
                prev.map((c) => (c.id === cat.id ? { ...c, subscriberCount: res.subscriberCount } : c))
              );
            }
          } catch {
            // Safe ignore on self-signed SSL or missing registration
          }
        }
        setStoredFallbackCategoryId(cat.id, false);
        setSubscribedCatIds(setStoredSubscribedCategoryId(cat.id, false));
        notifyNotificationSubscriptionsChanged();
        showToast(
          'info',
          isEn
            ? `Unsubscribed from "${cat.name}" notifications.`
            : `اشتراک اعلان‌های «${cat.name}» لغو شد.`
        );
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showToast(
          'error',
          isEn
            ? 'Notification permission was denied. Please allow notifications in browser settings.'
            : 'مجوز ارسال نوتیفیکیشن مسدود است. لطفاً از تنظیمات مرورگر آن را مجاز کنید.'
        );
        return;
      }

      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        await activateFallbackNotificationSubscription(cat, false);
        return;
      }

      let reg: ServiceWorkerRegistration;
      try {
        const swUrl = new URL('/sw.js', window.location.origin).href;
        reg = await navigator.serviceWorker.register(swUrl, { scope: '/' });
        await navigator.serviceWorker.ready;
      } catch (swErr: any) {
        const errMsg = String(swErr?.message || swErr || '');
        const isSslOrSwError =
          swErr?.name === 'SecurityError' ||
          /ssl|certificate|serviceworker|service worker|failed to fetch|fetch.*script/i.test(errMsg);
        if (isSslOrSwError) {
          await activateFallbackNotificationSubscription(cat, true);
          return;
        }
        throw swErr;
      }

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const publicKey = await fetchPushVapidPublicKey();
        const appServerKey = urlBase64ToUint8Array(publicKey);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey.buffer as ArrayBuffer,
        });
      }

      const subJson = sub.toJSON();
      const res = await subscribeCategoryPush(cat.id, subJson);
      setCategories((prev) =>
        prev.map((c) => (c.id === cat.id ? { ...c, subscriberCount: res.subscriberCount } : c))
      );
      setStoredFallbackCategoryId(cat.id, false);
      setSubscribedCatIds(setStoredSubscribedCategoryId(cat.id, true));
      notifyNotificationSubscriptionsChanged();
      showToast(
        'success',
        isEn
          ? `Subscribed! You will be notified when new videos are posted in "${cat.name}".`
          : `اشتراک فعال شد! با انتشار ویدیوی جدید در «${cat.name}» اعلان دریافت می‌کنید.`
      );
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (/ssl|certificate/i.test(msg)) {
        await activateFallbackNotificationSubscription(cat, true);
        return;
      }
      showToast(
        'error',
        msg ||
          (isEn
            ? 'Could not update notification subscription.'
            : 'خطا در تغییر وضعیت اشتراک اعلان مرورگر.')
      );
    } finally {
      setSubBusyCatId(null);
    }
  };

  // Surface tokens (classic crisp YouTube light/dark)
  const bgPage = isLightMode ? 'bg-white text-slate-900' : 'bg-[#0f0f0f] text-zinc-100';
  const bgHeader = isLightMode
    ? 'bg-white/95 border-slate-200/80'
    : 'bg-[#0f0f0f]/95 border-white/10';
  const bgSidebar = isLightMode ? 'bg-white border-slate-200/80' : 'bg-[#0f0f0f] border-white/10';
  const bgHover = isLightMode ? 'hover:bg-slate-100' : 'hover:bg-white/10';
  const bgActive = isLightMode ? 'bg-slate-100 text-slate-950 font-semibold' : 'bg-white/12 text-white font-semibold';
  const textMuted = isLightMode ? 'text-slate-500' : 'text-zinc-400';
  const borderHair = isLightMode ? 'border-slate-200' : 'border-white/10';

  const chipInactive = isLightMode
    ? 'bg-slate-100 text-slate-800 hover:bg-slate-200'
    : 'bg-white/10 text-zinc-200 hover:bg-white/18';
  const chipActive = isLightMode
    ? 'bg-slate-900 text-white'
    : 'bg-zinc-100 text-zinc-950';

  const sidebarItems: { id: FeedFilter; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'home', label: videosNavLabel, icon: Video },
    ...(liveEnabled
      ? [{ id: 'live' as FeedFilter, label: liveNavLabel, icon: Radio, badge: activeLiveCount }]
      : []),
    ...(podcastSettings?.publicPodcastEnabled !== false
      ? [{ id: 'podcasts' as FeedFilter, label: podcastsNavLabel, icon: Headphones }]
      : []),
    { id: 'featured', label: isEn ? 'Featured' : 'برگزیده‌ها', icon: Sparkles },
    { id: 'trending', label: isEn ? 'Most Viewed' : 'پربازدیدترین', icon: Flame },
    { id: 'newest', label: isEn ? 'Latest' : 'جدیدترین', icon: Clock },
  ];

  const renderSidebarContent = (compact: boolean, isMobile = false) => (
    <nav
      className={`flex flex-col py-3 overflow-x-hidden ${
        isMobile ? 'flex-1 min-h-0 overflow-y-auto' : 'h-full'
      }`}
    >
      {/* Primary Feed Navigation */}
      <div className={compact ? 'px-1.5 space-y-1' : 'px-3 space-y-0.5'}>
        {sidebarItems.map((item) => {
          const Icon = item.icon;
          const active = selectedCategoryId === 'all' && feedFilter === item.id;
          const isLiveActive = item.id === 'live' && (item.badge || 0) > 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectFeed(item.id)}
              title={compact ? item.label : undefined}
              className={`relative w-full flex items-center rounded-xl transition cursor-pointer ${
                compact
                  ? 'flex-col justify-center gap-1 py-3 px-1 text-[10px]'
                  : 'gap-4 px-3 py-2.5 text-sm'
              } ${active ? bgActive : `${textMuted} ${bgHover} hover:text-current`}`}
            >
              <Icon
                className={`w-5 h-5 shrink-0 ${
                  item.id === 'live' && (active || isLiveActive)
                    ? 'text-rose-500'
                    : active && item.id === 'trending'
                    ? 'text-rose-500'
                    : ''
                }`}
              />
              {compact ? (
                <span className="truncate max-w-full">{item.label}</span>
              ) : (
                <span className="flex items-center gap-2 min-w-0 flex-1 text-start">
                  <span className="truncate">{item.label}</span>
                  {isLiveActive && (
                    <span
                      className="relative flex h-2.5 w-2.5 shrink-0"
                      aria-label={isEn ? 'Live broadcast active' : 'پخش زنده فعال'}
                    >
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)]" />
                    </span>
                  )}
                </span>
              )}
              {!compact && (item.badge || 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums leading-none">
                  {item.badge}
                </span>
              )}
              {compact && isLiveActive && (
                <span
                  className="absolute top-2 end-2 flex h-2.5 w-2.5"
                  aria-label={isEn ? 'Live broadcast active' : 'پخش زنده فعال'}
                >
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)]" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Channels / Departments */}
      {!compact && (
        <>
          <div className={`my-3 mx-3 border-t ${borderHair}`} />
          <div className="px-4 pb-1.5 flex items-center justify-between">
            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${textMuted}`}>
              <Building2 className="w-3.5 h-3.5 text-blue-500" aria-hidden="true" />
              <span>{sidebarChannelsTitle}</span>
            </span>
          </div>
          <div className="px-3 space-y-0.5">
            {loadingBootstrap && categories.length === 0 ? (
              <div className="space-y-1.5 py-1" aria-busy="true" aria-label={isEn ? 'Loading channels' : 'در حال بارگذاری کانال‌ها'}>
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="flex items-center gap-2.5 px-3 py-2">
                    <ShimmerBlock isLightMode={isLightMode} className="w-6 h-6 rounded-full shrink-0" />
                    <ShimmerBlock
                      isLightMode={isLightMode}
                      className={`h-3.5 rounded-md flex-1 ${idx % 2 === 0 ? 'max-w-[78%]' : 'max-w-[60%]'}`}
                    />
                    <ShimmerBlock isLightMode={isLightMode} className="w-5 h-3 rounded shrink-0" />
                  </div>
                ))}
              </div>
            ) : (
              orderedCategories
                .filter(({ category: cat }) =>
                  isTreeNodeVisible(cat, videoCategoryTreeMeta.byId, expandedVideoCatIds)
                )
                .map(({ category: cat, depth }) => {
                  const active = selectedCategoryId === cat.id;
                  const accent = getChannelAccent(cat.color);
                  const isSub = depth > 0;
                  const hasChildren = videoCategoryTreeMeta.parentIds.has(cat.id);
                  const isExpanded = expandedVideoCatIds.has(cat.id);
                  return (
                    <div
                      key={cat.id}
                      style={isSub ? { paddingInlineStart: `${Math.min(depth, 3) * 16}px` } : undefined}
                      className={`w-full flex items-center rounded-xl transition ${
                        active ? bgActive : `${isLightMode ? 'text-slate-700' : 'text-zinc-200'} ${bgHover}`
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => selectCategory(cat.id)}
                        className={`flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 cursor-pointer ${
                          isSub ? 'text-xs' : 'text-sm'
                        }`}
                      >
                        {isSub ? (
                          <span className={`w-2 h-2 rounded-full ${accent.bg} shrink-0`} />
                        ) : (
                          <span
                            className={`w-6 h-6 rounded-full ${accent.bg} text-white text-[11px] font-bold flex items-center justify-center shrink-0`}
                          >
                            {getChannelInitial(cat.ownerDepartment || cat.name)}
                          </span>
                        )}
                        <span className="truncate flex-1 text-start">{cat.name}</span>
                        <span className={`text-[11px] tabular-nums ${textMuted}`}>
                          {formatCompactCount(cat.videoCount || 0, isEn)}
                        </span>
                      </button>
                      {hasChildren && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleVideoCatExpand(cat.id);
                          }}
                          aria-expanded={isExpanded}
                          aria-label={
                            isExpanded
                              ? isEn
                                ? `Collapse subcategories of ${cat.name}`
                                : `بستن زیرمجموعه‌های ${cat.name}`
                              : isEn
                              ? `Expand subcategories of ${cat.name}`
                              : `باز کردن زیرمجموعه‌های ${cat.name}`
                          }
                          title={
                            isExpanded
                              ? isEn
                                ? 'Collapse subcategories'
                                : 'بستن زیرمجموعه‌ها'
                              : isEn
                              ? 'Expand subcategories'
                              : 'باز کردن زیرمجموعه‌ها'
                          }
                          className={`shrink-0 p-1.5 me-1 rounded-lg transition cursor-pointer ${textMuted} ${
                            isLightMode ? 'hover:bg-slate-200/80 hover:text-slate-900' : 'hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform duration-200 ${
                              isExpanded ? 'rotate-0' : isRtl ? 'rotate-90' : '-rotate-90'
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  );
                })
            )}
            {categories.length === 0 && !loadingBootstrap && (
              <p className={`px-3 py-2 text-xs ${textMuted}`}>
                {isEn ? 'No channels yet.' : 'هنوز کانالی ایجاد نشده است.'}
              </p>
            )}
          </div>

          {/* Podcast Channels Tree */}
          {podcastSettings?.publicPodcastEnabled !== false && orderedPodcastCategories.length > 0 && (
            <>
              <div className={`my-3 mx-3 border-t ${borderHair}`} />
              <div className="px-4 pb-1.5 flex items-center justify-between">
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${textMuted}`}>
                  <Podcast className="w-3.5 h-3.5 text-rose-500" aria-hidden="true" />
                  <span>{sidebarPodcastChannelsTitle}</span>
                </span>
              </div>
              <div className="px-3 space-y-0.5">
                {orderedPodcastCategories
                  .filter(({ category: pCat }) =>
                    isTreeNodeVisible(pCat, podcastCategoryTreeMeta.byId, expandedPodcastCatIds)
                  )
                  .map(({ category: pCat, depth }) => {
                    const active = feedFilter === 'podcasts' && selectedCategoryId === 'all' && selectedPodcastCatId === pCat.id;
                    const isSub = depth > 0;
                    const hasChildren = podcastCategoryTreeMeta.parentIds.has(pCat.id);
                    const isExpanded = expandedPodcastCatIds.has(pCat.id);
                    return (
                      <div
                        key={`pod-${pCat.id}`}
                        style={isSub ? { paddingInlineStart: `${Math.min(depth, 3) * 16}px` } : undefined}
                        className={`w-full flex items-center rounded-xl transition ${
                          active ? bgActive : `${isLightMode ? 'text-slate-700' : 'text-zinc-200'} ${bgHover}`
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectPodcastCategory(pCat.id)}
                          className={`flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 cursor-pointer ${
                            isSub ? 'text-xs' : 'text-sm'
                          }`}
                        >
                          {isSub ? (
                            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                          ) : (
                            <PodcastChannelCoverStack
                              src={pCat.coverUrl}
                              title={pCat.name}
                              categoryName={pCat.name}
                              isLightMode={isLightMode}
                              variant="sidebar"
                            />
                          )}
                          <span className="truncate flex-1 text-start">{pCat.name}</span>
                          <span className={`text-[11px] tabular-nums ${textMuted}`}>
                            {formatCompactCount(pCat.episodeCount || 0, isEn)}
                          </span>
                        </button>
                        {hasChildren && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePodcastCatExpand(pCat.id);
                            }}
                            aria-expanded={isExpanded}
                            aria-label={
                              isExpanded
                                ? isEn
                                  ? `Collapse subcategories of ${pCat.name}`
                                  : `بستن زیرمجموعه‌های ${pCat.name}`
                                : isEn
                                ? `Expand subcategories of ${pCat.name}`
                                : `باز کردن زیرمجموعه‌های ${pCat.name}`
                            }
                            title={
                              isExpanded
                                ? isEn
                                  ? 'Collapse subcategories'
                                  : 'بستن زیرمجموعه‌ها'
                                : isEn
                                ? 'Expand subcategories'
                                : 'باز کردن زیرمجموعه‌ها'
                            }
                            className={`shrink-0 p-1.5 me-1 rounded-lg transition cursor-pointer ${textMuted} ${
                              isLightMode ? 'hover:bg-slate-200/80 hover:text-slate-900' : 'hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <ChevronDown
                              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                                isExpanded ? 'rotate-0' : isRtl ? 'rotate-90' : '-rotate-90'
                              }`}
                            />
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </>
          )}

          {/* Subtle portal stats inside sidebar */}
          <div className={`mt-6 pt-4 mx-3 px-1 pb-2 border-t ${borderHair} text-[11px] leading-relaxed ${textMuted}`}>
            {loadingBootstrap ? (
              <div className="space-y-2">
                <ShimmerBlock isLightMode={isLightMode} className="h-3 w-28 rounded" />
                <ShimmerBlock isLightMode={isLightMode} className="h-2.5 w-20 rounded" />
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1.5 tabular-nums">
                  <span>{formatCompactCount(totalVideos, isEn)} {isEn ? 'videos' : 'ویدیو'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatCompactCount(totalViews, isEn)} {isEn ? 'views' : 'بازدید'}</span>
                </div>
                <div className="mt-1 opacity-75">{portalTitle}</div>
              </>
            )}
          </div>
        </>
      )}
    </nav>
  );

  const isPodcastView = feedFilter === 'podcasts' && selectedCategoryId === 'all';
  const isLiveView = liveEnabled && feedFilter === 'live' && selectedCategoryId === 'all';
  const showSpotlight =
    !isPodcastView &&
    !isLiveView &&
    !hasActiveFilters &&
    feedFilter === 'home' &&
    featuredVideo !== null &&
    !loadingBootstrap;
  const showPodcastStrip =
    !isPodcastView &&
    feedFilter === 'home' &&
    selectedCategoryId === 'all' &&
    !hasActiveFilters &&
    podcastSettings?.publicPodcastEnabled !== false &&
    podcastEpisodes.length > 0;
  const showTrendingPodcasts =
    !isPodcastView &&
    feedFilter === 'trending' &&
    selectedCategoryId === 'all' &&
    !hasActiveFilters &&
    podcastSettings?.publicPodcastEnabled !== false &&
    trendingPodcasts.length > 0;
  const showLatestPodcasts =
    !isPodcastView &&
    feedFilter === 'newest' &&
    selectedCategoryId === 'all' &&
    !hasActiveFilters &&
    podcastSettings?.publicPodcastEnabled !== false &&
    latestPodcasts.length > 0;
  const showSearchPodcasts =
    !isPodcastView &&
    Boolean(debouncedSearch) &&
    podcastSettings?.publicPodcastEnabled !== false &&
    matchingPodcasts.length > 0;

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`min-h-screen w-full flex flex-col font-sans ${bgPage}`}
    >
      <AppToast
        toast={toast}
        isLightMode={isLightMode}
        isRtl={isRtl}
        onDismiss={() => setToast(null)}
      />
      {/* 1. Sticky YouTube-Style Top Bar */}
      <header
        className={`sticky top-0 z-40 h-14 px-3 sm:px-4 border-b backdrop-blur-md flex items-center justify-between gap-3 ${bgHeader}`}
      >
        {/* Brand & Drawer Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth < 1024) {
                setMobileDrawerOpen((v) => !v);
              } else {
                setSidebarExpanded((v) => !v);
              }
            }}
            aria-label={isEn ? 'Toggle navigation' : 'باز و بسته کردن منو'}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${bgHover}`}
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={resetAllFilters}
            className="flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="w-8 h-6 rounded-md bg-rose-600 text-white flex items-center justify-center shadow-sm">
              <Play className="w-3.5 h-3.5 fill-current" />
            </span>
            <span className="text-base sm:text-lg font-extrabold tracking-tight">
              {portalTitle}
            </span>
          </button>
        </div>

        {/* Center Search Input (Rounded YouTube Bar) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setDebouncedSearch(searchInput.trim());
          }}
          className="flex-1 max-w-xl mx-auto hidden sm:flex items-center"
        >
          <div
            className={`w-full flex items-center h-10 rounded-full border overflow-hidden transition focus-within:border-rose-500 ${
              isLightMode
                ? 'bg-slate-50 border-slate-300'
                : 'bg-[#121212] border-white/15'
            }`}
          >
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                isEn
                  ? 'Search videos, podcasts, channels, hosts...'
                  : 'جستجو در ویدیوها، پادکست‌ها، کانال‌ها و برچسب‌ها...'
              }
              className="flex-1 h-full px-4 bg-transparent text-sm focus:outline-none placeholder:text-zinc-500"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                }}
                aria-label={isEn ? 'Clear search' : 'پاک کردن جستجو'}
                className={`px-2.5 h-full flex items-center justify-center cursor-pointer ${textMuted} hover:text-current`}
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="submit"
              aria-label={isEn ? 'Search' : 'جستجو'}
              className={`h-full px-4 border-s flex items-center justify-center transition cursor-pointer ${
                isLightMode
                  ? 'bg-slate-100 border-slate-300 hover:bg-slate-200 text-slate-700'
                  : 'bg-white/8 border-white/15 hover:bg-white/15 text-zinc-200'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
          </div>
        </form>

        {/* Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Language Switcher (FA / EN) */}
          <div
            role="group"
            dir="ltr"
            aria-label={isEn ? 'Language selector' : 'انتخاب زبان'}
            className={`h-9 p-0.5 rounded-full border flex items-center gap-0.5 shrink-0 ${
              isLightMode
                ? 'bg-slate-100 border-slate-300'
                : 'bg-white/5 border-white/15'
            }`}
          >
            {(['fa', 'en'] as const).map((langOption) => {
              const isActive = language === langOption;
              return (
                <button
                  key={langOption}
                  type="button"
                  onClick={() => setLanguage(langOption)}
                  aria-pressed={isActive}
                  title={langOption === 'fa' ? 'فارسی' : 'English'}
                  className={`h-full px-2 sm:px-2.5 rounded-full text-[11px] font-bold font-mono transition cursor-pointer leading-none ${
                    isActive
                      ? 'bg-rose-600 text-white shadow-xs'
                      : isLightMode
                      ? 'text-slate-600 hover:text-slate-900'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {langOption.toUpperCase()}
                </button>
              );
            })}
          </div>

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              title={isLightMode ? (isEn ? 'Dark mode' : 'حالت تیره') : isEn ? 'Light mode' : 'حالت روشن'}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer ${bgHover}`}
            >
              {isLightMode ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          )}

          {liveEnabled && isAuthenticated && canGoLive && (
            <button
              type="button"
              onClick={() => setGoLiveOpen(true)}
              className="h-9 px-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
              title={isEn ? 'Go Live' : 'شروع پخش زنده'}
            >
              <Radio className="w-4 h-4 animate-pulse" />
              <span className="hidden sm:inline">{isEn ? 'Go Live' : 'پخش زنده'}</span>
            </button>
          )}

          {isAuthenticated && onOpenAdminPanel ? (
            <button
              type="button"
              onClick={onOpenAdminPanel}
              className={`h-9 px-3.5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
                canGoLive
                  ? isLightMode
                    ? 'border border-slate-300 text-slate-800 hover:bg-slate-100'
                    : 'border border-white/20 text-zinc-100 hover:bg-white/10'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              <LayoutDashboard className="w-4 h-4" />
              <span className="hidden md:inline">{isEn ? 'Panel' : 'پنل مدیریت'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLogin}
              className={`h-9 px-3.5 rounded-full border text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
                isLightMode
                  ? 'border-slate-300 text-rose-700 hover:bg-rose-50'
                  : 'border-white/20 text-rose-400 hover:bg-white/10'
              }`}
            >
              <LogIn className="w-4 h-4" />
              <span>{isEn ? 'Sign in' : 'ورود'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Search Bar */}
      <div className={`sm:hidden px-3 py-2 border-b ${borderHair} ${bgPage}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setDebouncedSearch(searchInput.trim());
          }}
          className={`w-full flex items-center h-9 rounded-full border overflow-hidden ${
            isLightMode ? 'bg-slate-50 border-slate-300' : 'bg-[#121212] border-white/15'
          }`}
        >
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={isEn ? 'Search videos & podcasts...' : 'جستجو در ویدیوها و پادکست‌ها...'}
            className="flex-1 h-full px-3.5 bg-transparent text-xs focus:outline-none"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setDebouncedSearch('');
              }}
              className={`px-2 ${textMuted}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button type="submit" className={`px-3 h-full ${textMuted}`}>
            <Search className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* Mobile Sidebar Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex overscroll-contain">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[1px] overscroll-contain touch-none"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside
            className={`relative z-10 w-64 max-w-[82vw] h-full border-e shadow-2xl flex flex-col overscroll-contain ${bgSidebar}`}
          >
            <div className={`h-14 px-4 border-b flex items-center justify-between ${borderHair}`}>
              <div className="flex items-center gap-2">
                <span className="w-7 h-5 rounded-md bg-rose-600 text-white flex items-center justify-center">
                  <Play className="w-3 h-3 fill-current" />
                </span>
                <span className="font-bold text-sm truncate">{portalTitle}</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className={`w-8 h-8 rounded-full flex items-center justify-center ${bgHover}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}

      {/* 2. Main Body Shell (Sidebar + Single Page Scroll) */}
      <div className="flex flex-1 min-w-0">
        {/* Desktop Sidebar (flows with page scroll — no second scrollbar) */}
        <aside
          className={`hidden lg:flex flex-col shrink-0 border-e transition-[width] duration-200 ${
            sidebarExpanded ? 'w-60 self-stretch' : 'w-[74px] sticky top-14 self-start'
          } ${bgSidebar}`}
        >
          {renderSidebarContent(!sidebarExpanded, false)}
        </aside>

        {/* Main Scrollable Content Area */}
        <main className="flex-1 min-w-0 flex flex-col">
          {/* Content Container */}
          <div className={`flex-1 px-4 sm:px-6 py-5 sm:py-6 space-y-8 max-w-[1800px] w-full mx-auto ${currentEpisode ? 'pb-28' : ''}`}>
            {isLiveView ? (
              <LiveBroadcastsSection
                mode="full"
                streams={liveStreams}
                isEn={isEn}
                isLightMode={isLightMode}
                canGoLive={isAuthenticated && canGoLive}
                canGoLivePodcast={isAuthenticated && canGoLivePodcast}
                onSelectStream={handleSelectLiveStream}
                onOpenGoLive={() => setGoLiveOpen(true)}
                onOpenGoLivePodcast={() => setGoLivePodcastOpen(true)}
                onNotify={showToast}
              />
            ) : isPodcastView ? (
              <div className="space-y-8">
                {liveEnabled && (
                  <LiveBroadcastsSection
                    mode="shelf"
                    shelfKind="podcast"
                    streams={
                      selectedPodcastCatId
                        ? liveStreams.filter((s) => s.categoryId === selectedPodcastCatId)
                        : liveStreams
                    }
                    isEn={isEn}
                    isLightMode={isLightMode}
                    channelTitle={podcastCategories.find((c) => c.id === selectedPodcastCatId)?.name}
                    onSelectStream={handleSelectLiveStream}
                    onViewAllLive={() => selectFeed('live')}
                    onNotify={showToast}
                  />
                )}
                <PublicPodcastSection
                  mode="full"
                  settings={podcastSettings}
                  categories={podcastCategories}
                  episodes={podcastEpisodes}
                  featuredEpisode={featuredPodcast}
                  isAuthenticated={isAuthenticated}
                  isLightMode={isLightMode}
                  isEn={isEn}
                  isRtl={isRtl}
                  onNotify={showToast}
                  selectedCategoryId={selectedPodcastCatId}
                  onSelectedCategoryChange={setSelectedPodcastCatId}
                  channelsHeading={sidebarPodcastChannelsTitle}
                  externalSearchQuery={debouncedSearch}
                  onExternalSearchChange={(q) => {
                    setSearchInput(q);
                    setDebouncedSearch(q);
                  }}
                />
              </div>
            ) : (
            <>
            {liveEnabled && (
              <LiveBroadcastsSection
                mode="shelf"
                streams={
                  activeCategory
                    ? liveStreams.filter((s) => s.categoryId === activeCategory.id)
                    : liveStreams
                }
                isEn={isEn}
                isLightMode={isLightMode}
                channelTitle={activeCategory?.name}
                onSelectStream={handleSelectLiveStream}
                onViewAllLive={() => selectFeed('live')}
                onNotify={showToast}
              />
            )}
            {error && (
              <div className="px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-sm flex items-center justify-between gap-3">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => {
                    loadBootstrap();
                    loadVideos();
                  }}
                  className="text-xs font-semibold underline cursor-pointer shrink-0"
                >
                  {isEn ? 'Retry' : 'تلاش مجدد'}
                </button>
              </div>
            )}

            {/* Channel Header Banner (when a specific category is selected) */}
            {activeCategory && (() => {
              const children = categories.filter((c) => c.parentId === activeCategory.id);
              const parentCat = activeCategory.parentId ? categoryMap.get(activeCategory.parentId) : null;
              const isSub = subscribedCatIds.includes(activeCategory.id);
              const isBusy = subBusyCatId === activeCategory.id;

              const totalVideosCount = Math.max(
                activeCategory.videoCount ?? 0,
                totalMatchingVideos,
                videos.length
              );
              const totalDurationSec =
                activeCategory.totalDurationSeconds !== undefined
                  ? activeCategory.totalDurationSeconds
                  : videos.reduce((sum, v) => sum + (v.durationSeconds || 0), 0);
              const totalViewsCount =
                activeCategory.totalViews !== undefined
                  ? activeCategory.totalViews
                  : videos.reduce((sum, v) => sum + (v.viewsCount || 0), 0);
              const totalLikesCount =
                activeCategory.totalLikes !== undefined
                  ? activeCategory.totalLikes
                  : videos.reduce((sum, v) => sum + (v.likesCount || 0), 0);
              const latestVideoAt =
                activeCategory.latestVideoAt ??
                videos.reduce<string | null>((latest, v) => {
                  if (!v.createdAt) return latest;
                  return !latest || v.createdAt > latest ? v.createdAt : latest;
                }, null);

              const formatCompactDuration = (sec: number): string => {
                if (!Number.isFinite(sec) || sec <= 0) return '—';
                const rounded = Math.round(sec);
                const h = Math.floor(rounded / 3600);
                const m = Math.floor((rounded % 3600) / 60);
                const s = rounded % 60;
                const fmt = (n: number) => n.toLocaleString(isEn ? 'en-US' : 'fa-IR');
                if (h > 0) {
                  return m > 0
                    ? isEn ? `${fmt(h)}h ${fmt(m)}m` : `${fmt(h)}س ${fmt(m)}د`
                    : isEn ? `${fmt(h)}h` : `${fmt(h)} ساعت`;
                }
                if (m > 0) return isEn ? `${fmt(m)}m` : `${fmt(m)} دقیقه`;
                return isEn ? `${fmt(s)}s` : `${fmt(s)} ثانیه`;
              };

              const metaParts: string[] = [];
              if (activeCategory.ownerDepartment) metaParts.push(activeCategory.ownerDepartment);
              if (children.length > 0) {
                metaParts.push(
                  `${children.length.toLocaleString(isEn ? 'en-US' : 'fa-IR')} ${
                    isEn ? (children.length === 1 ? 'sub-channel' : 'sub-channels') : 'زیرکانال'
                  }`
                );
              }
              if ((activeCategory.subscriberCount || 0) > 0) {
                metaParts.push(
                  `${formatCompactCount(activeCategory.subscriberCount || 0, isEn)} ${
                    isEn ? 'subscribers' : 'مشترک'
                  }`
                );
              }
              if (latestVideoAt) {
                metaParts.push(
                  `${isEn ? 'Updated' : 'آخرین ویدیو'} ${formatPersianDate(latestVideoAt, isEn)}`
                );
              }

              const channelStats = [
                {
                  key: 'videos',
                  icon: Video,
                  label: isEn ? 'Videos' : 'کل ویدیوها',
                  value: formatCompactCount(totalVideosCount, isEn),
                },
                {
                  key: 'duration',
                  icon: Clock,
                  label: isEn ? 'Total time' : 'مجموع زمان',
                  value: formatCompactDuration(totalDurationSec),
                },
                {
                  key: 'views',
                  icon: Eye,
                  label: isEn ? 'Views' : 'کل بازدیدها',
                  value: formatCompactCount(totalViewsCount, isEn),
                },
                {
                  key: 'likes',
                  icon: Heart,
                  label: isEn ? 'Likes' : 'مجموع پسند',
                  value: formatCompactCount(totalLikesCount, isEn),
                },
              ];

              const summaryDividerCls = isLightMode ? 'border-slate-200/80' : 'border-white/10';
              const valueCls = isLightMode ? 'text-slate-900' : 'text-white';

              return (
                <div
                  className={`relative rounded-3xl overflow-hidden border ${borderHair} ${
                    isLightMode
                      ? 'bg-gradient-to-b from-white to-slate-50/90'
                      : 'bg-white/[0.03]'
                  }`}
                >
                  {/* Calm ambient wash behind trailing summary column — matches podcast channel header language */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute -top-20 end-[-3rem] w-64 h-64 rounded-full blur-3xl ${
                      isLightMode ? 'bg-slate-200/55' : 'bg-rose-500/[0.05]'
                    }`}
                  />
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none hidden lg:block absolute inset-y-0 end-0 w-[29%] xl:w-[27%] ${
                      isLightMode
                        ? isRtl
                          ? 'bg-gradient-to-r from-slate-100/85 via-slate-50/40 to-transparent'
                          : 'bg-gradient-to-l from-slate-100/85 via-slate-50/40 to-transparent'
                        : isRtl
                        ? 'bg-gradient-to-r from-white/[0.045] via-white/[0.015] to-transparent'
                        : 'bg-gradient-to-l from-white/[0.045] via-white/[0.015] to-transparent'
                    }`}
                  />

                  <div className="relative flex flex-col lg:flex-row items-stretch">
                    {/* Cover */}
                    <div className="lg:w-60 xl:w-64 aspect-video lg:aspect-auto shrink-0 overflow-hidden">
                      <ThumbnailImage
                        src={activeCategory.coverImageUrl}
                        alt={activeCategory.name}
                        color={activeCategory.color}
                        isLightMode={isLightMode}
                      />
                    </div>

                    {/* Identity + Actions + Summary */}
                    <div className="flex-1 min-w-0 p-5 sm:p-6 flex flex-col xl:flex-row xl:items-center gap-5 xl:gap-6">
                      <div className="flex-1 min-w-0 flex flex-col justify-center gap-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-11 h-11 rounded-full ${getChannelAccent(activeCategory.color).bg} text-white font-bold text-base flex items-center justify-center shrink-0`}
                            >
                              {getChannelInitial(activeCategory.ownerDepartment || activeCategory.name)}
                            </span>
                            <div className="min-w-0">
                              <h1 className="text-xl sm:text-2xl font-extrabold truncate leading-snug">
                                {activeCategory.name}
                              </h1>
                              {metaParts.length > 0 && (
                                <div className={`text-xs flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5 ${textMuted}`}>
                                  {metaParts.map((part, idx) => (
                                    <React.Fragment key={idx}>
                                      {idx > 0 && <span aria-hidden="true">·</span>}
                                      <span className="tabular-nums">{part}</span>
                                    </React.Fragment>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleCategorySubscription(activeCategory)}
                            title={
                              isEn
                                ? 'Get browser/Windows notifications when new videos are uploaded to this category (no login required).'
                                : 'دریافت نوتیفیکیشن ویندوز/مرورگر هنگام انتشار ویدیوی جدید در این دسته‌بندی (بدون نیاز به ورود).'
                            }
                            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition cursor-pointer shrink-0 disabled:opacity-60 ${
                              isSub
                                ? isLightMode
                                  ? 'bg-slate-200 text-slate-900 hover:bg-slate-300 border border-slate-300'
                                  : 'bg-white/15 text-white hover:bg-white/25 border border-white/20'
                                : 'bg-rose-600 hover:bg-rose-500 text-white shadow-sm'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : isSub ? (
                              <BellRing className="w-4 h-4 text-emerald-500" />
                            ) : (
                              <Bell className="w-4 h-4" />
                            )}
                            <span>
                              {isSub
                                ? isEn ? 'Subscribed' : 'مشترک شدید'
                                : isEn ? 'Subscribe' : 'اشتراک اعلان‌ها'}
                            </span>
                            {(activeCategory.subscriberCount || 0) > 0 && (
                              <span
                                className={`tabular-nums px-1.5 py-0.5 rounded-full text-[10px] ${
                                  isSub
                                    ? isLightMode
                                      ? 'bg-slate-300/80 text-slate-800'
                                      : 'bg-white/15 text-slate-100'
                                    : 'bg-black/20 text-white'
                                }`}
                              >
                                {formatCompactCount(activeCategory.subscriberCount || 0, isEn)}
                              </span>
                            )}
                          </button>
                        </div>

                        {activeCategory.description && (
                          <p className={`text-xs sm:text-sm leading-relaxed max-w-2xl ${textMuted}`}>
                            {activeCategory.description}
                          </p>
                        )}

                        {(children.length > 0 || parentCat) && (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {parentCat && (
                              <button
                                type="button"
                                onClick={() => selectCategory(parentCat.id)}
                                className={`px-3 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${chipInactive}`}
                              >
                                {isEn ? `← ${parentCat.name}` : `بازگشت به ${parentCat.name}`}
                              </button>
                            )}
                            {children.map((sub) => (
                              <button
                                key={sub.id}
                                type="button"
                                onClick={() => selectCategory(sub.id)}
                                className={`px-3 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${chipInactive}`}
                              >
                                {sub.name} ({formatCompactCount(sub.videoCount || 0, isEn)})
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Minimal Architectural Channel Summary */}
                      <div
                        className={`shrink-0 pt-4 xl:pt-0 xl:ps-6 border-t xl:border-t-0 xl:border-s ${summaryDividerCls} xl:w-[252px] 2xl:w-[280px]`}
                      >
                        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-x-5 gap-y-3.5">
                          {channelStats.map(({ key, icon: StatIcon, label, value }) => (
                            <div key={key} className="min-w-0 text-center sm:text-start">
                              <div className={`text-[11px] font-medium flex items-center justify-center sm:justify-start gap-1.5 ${textMuted}`}>
                                <StatIcon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                                <span className="truncate">{label}</span>
                              </div>
                              <div className={`mt-0.5 text-base font-extrabold tabular-nums truncate ${valueCls}`}>
                                {value}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Category Featured Spotlight Card (shown inside a category when one is selected) */}
            {activeCategory && !debouncedSearch && !selectedTag && categoryFeaturedVideo && (
              <section
                onClick={() => openVideo(categoryFeaturedVideo)}
                className={`group rounded-2xl overflow-hidden border grid grid-cols-1 lg:grid-cols-12 items-stretch cursor-pointer transition ${borderHair} ${
                  isLightMode ? 'bg-blue-50/60 hover:bg-blue-50' : 'bg-[#141a24] hover:bg-[#1a2230]'
                }`}
              >
                <div className="lg:col-span-7 relative aspect-video lg:aspect-auto lg:min-h-[240px] overflow-hidden bg-black">
                  <ThumbnailImage
                    src={categoryFeaturedVideo.thumbnailUrl}
                    alt={categoryFeaturedVideo.title}
                    color={activeCategory.color}
                    isLightMode={isLightMode}
                    className="transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <span className="w-14 h-14 rounded-full bg-blue-600/95 text-white flex items-center justify-center shadow-xl">
                      <Play className="w-6 h-6 fill-current" />
                    </span>
                  </div>
                  {categoryFeaturedVideo.durationSeconds > 0 && (
                    <span className="absolute bottom-3 end-3 px-2 py-0.5 rounded-md bg-black/80 text-white text-xs font-medium tabular-nums">
                      {formatDuration(categoryFeaturedVideo.durationSeconds)}
                    </span>
                  )}
                  <WatchProgressBar percent={progressMap[categoryFeaturedVideo.id]?.percent} />
                </div>

                <div className="lg:col-span-5 p-5 sm:p-7 flex flex-col justify-center gap-3">
                  <div className="text-xs font-semibold text-blue-500 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {isEn
                        ? `Featured in ${activeCategory.name}`
                        : `ویدیوی ویژه «${activeCategory.name}»`}
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold leading-snug line-clamp-2">
                    {categoryFeaturedVideo.title}
                  </h2>
                  {categoryFeaturedVideo.description && (
                    <p className={`text-sm leading-relaxed line-clamp-3 ${textMuted}`}>
                      {categoryFeaturedVideo.description}
                    </p>
                  )}
                  <div className={`text-xs flex flex-wrap items-center gap-1.5 tabular-nums ${textMuted}`}>
                    {categoryFeaturedVideo.department && <span>{categoryFeaturedVideo.department}</span>}
                    {categoryFeaturedVideo.department && <span aria-hidden="true">·</span>}
                    <span>
                      {formatCompactCount(categoryFeaturedVideo.viewsCount || 0, isEn)} {isEn ? 'views' : 'بازدید'}
                    </span>
                    {categoryFeaturedVideo.createdAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatPersianDate(categoryFeaturedVideo.createdAt, isEn)}</span>
                      </>
                    )}
                  </div>
                  <div className="pt-2 flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-blue-600 group-hover:bg-blue-500 text-white text-sm font-semibold transition">
                      <Play className="w-4 h-4 fill-current" />
                      <span>{isEn ? 'Watch now' : 'پخش ویدیو'}</span>
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setReportTargetVideo(categoryFeaturedVideo);
                      }}
                      title={isEn ? 'Report video' : 'گزارش مشکل یا تخلف ویدیو'}
                      className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border text-xs sm:text-sm font-medium transition cursor-pointer ${
                        isLightMode
                          ? 'bg-white/90 hover:bg-rose-50 border-slate-200 hover:border-rose-300 text-slate-600 hover:text-rose-600'
                          : 'bg-white/5 hover:bg-rose-500/15 border-white/15 hover:border-rose-400/50 text-zinc-300 hover:text-rose-300'
                      }`}
                    >
                      <Flag className="w-4 h-4" />
                      <span>{isEn ? 'Report' : 'گزارش'}</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Hero Spotlight Shimmer Skeleton (initial load on Home) */}
            {loadingBootstrap && !hasActiveFilters && feedFilter === 'home' && (
              <section
                aria-busy="true"
                aria-label={isEn ? 'Loading featured banner' : 'در حال بارگذاری بنر ویژه'}
                className={`rounded-2xl overflow-hidden border grid grid-cols-1 lg:grid-cols-12 items-stretch ${borderHair} ${
                  isLightMode ? 'bg-slate-50/90' : 'bg-[#181818]'
                }`}
              >
                <div className="lg:col-span-7 relative aspect-video lg:aspect-auto lg:min-h-[260px]">
                  <ShimmerBlock isLightMode={isLightMode} className="w-full h-full" />
                </div>
                <div className="lg:col-span-5 p-5 sm:p-7 flex flex-col justify-center gap-3.5">
                  <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-32 rounded-full" />
                  <div className="space-y-2.5">
                    <ShimmerBlock isLightMode={isLightMode} className="h-6 w-11/12 rounded-lg" />
                    <ShimmerBlock isLightMode={isLightMode} className="h-6 w-3/4 rounded-lg" />
                  </div>
                  <div className="space-y-2 pt-1">
                    <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-full rounded" />
                    <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-5/6 rounded" />
                    <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-2/3 rounded" />
                  </div>
                  <ShimmerBlock isLightMode={isLightMode} className="h-3 w-48 rounded mt-1" />
                  <div className="pt-2 flex flex-wrap items-center gap-2.5">
                    <ShimmerBlock isLightMode={isLightMode} className="h-10 w-32 rounded-full" />
                    <ShimmerBlock isLightMode={isLightMode} className="h-10 w-24 rounded-full" />
                  </div>
                </div>
              </section>
            )}

            {/* Category Featured Spotlight Shimmer Skeleton (switching category) */}
            {loadingVideos && activeCategory && !debouncedSearch && !selectedTag && !categoryFeaturedVideo && (
              <section
                aria-busy="true"
                className={`rounded-2xl overflow-hidden border grid grid-cols-1 lg:grid-cols-12 items-stretch ${borderHair} ${
                  isLightMode ? 'bg-slate-50/90' : 'bg-[#141a24]'
                }`}
              >
                <div className="lg:col-span-7 relative aspect-video lg:aspect-auto lg:min-h-[240px]">
                  <ShimmerBlock isLightMode={isLightMode} className="w-full h-full" />
                </div>
                <div className="lg:col-span-5 p-5 sm:p-7 flex flex-col justify-center gap-3">
                  <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-36 rounded-full" />
                  <ShimmerBlock isLightMode={isLightMode} className="h-6 w-5/6 rounded-lg" />
                  <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-full rounded" />
                  <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-2/3 rounded" />
                  <div className="pt-2 flex items-center gap-2.5">
                    <ShimmerBlock isLightMode={isLightMode} className="h-10 w-28 rounded-full" />
                    <ShimmerBlock isLightMode={isLightMode} className="h-10 w-24 rounded-full" />
                  </div>
                </div>
              </section>
            )}

            {/* Featured Spotlight Card (only on Home when a featured video exists) */}
            {showSpotlight && featuredVideo && (
              <section
                onClick={() => openVideo(featuredVideo)}
                className={`group rounded-2xl overflow-hidden border grid grid-cols-1 lg:grid-cols-12 items-stretch cursor-pointer transition ${borderHair} ${
                  isLightMode ? 'bg-slate-50 hover:bg-slate-100/80' : 'bg-[#181818] hover:bg-[#202020]'
                }`}
              >
                <div className="lg:col-span-7 relative aspect-video lg:aspect-auto lg:min-h-[260px] overflow-hidden bg-black">
                  <ThumbnailImage
                    src={featuredVideo.thumbnailUrl}
                    alt={featuredVideo.title}
                    color={categoryMap.get(featuredVideo.categoryId || '')?.color}
                    isLightMode={isLightMode}
                    className="transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <span className="w-14 h-14 rounded-full bg-rose-600/95 text-white flex items-center justify-center shadow-xl">
                      <Play className="w-6 h-6 fill-current" />
                    </span>
                  </div>
                  {featuredVideo.durationSeconds > 0 && (
                    <span className="absolute bottom-3 end-3 px-2 py-0.5 rounded-md bg-black/80 text-white text-xs font-medium tabular-nums">
                      {formatDuration(featuredVideo.durationSeconds)}
                    </span>
                  )}
                  <WatchProgressBar percent={progressMap[featuredVideo.id]?.percent} />
                </div>

                <div className="lg:col-span-5 p-5 sm:p-7 flex flex-col justify-center gap-3">
                  <div className={`text-xs font-semibold text-rose-500 flex items-center gap-1.5`}>
                    <span>{isEn ? 'Featured video' : 'ویدیوی برگزیده سازمان'}</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold leading-snug line-clamp-2">
                    {featuredVideo.title}
                  </h2>
                  {featuredVideo.description && (
                    <p className={`text-sm leading-relaxed line-clamp-3 ${textMuted}`}>
                      {featuredVideo.description}
                    </p>
                  )}
                  <div className={`text-xs flex flex-wrap items-center gap-1.5 tabular-nums ${textMuted}`}>
                    {featuredVideo.department && <span>{featuredVideo.department}</span>}
                    {featuredVideo.department && <span aria-hidden="true">·</span>}
                    <span>{formatCompactCount(featuredVideo.viewsCount || 0, isEn)} {isEn ? 'views' : 'بازدید'}</span>
                    {featuredVideo.createdAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatPersianDate(featuredVideo.createdAt, isEn)}</span>
                      </>
                    )}
                  </div>
                  <div className="pt-2 flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-rose-600 group-hover:bg-rose-500 text-white text-sm font-semibold transition">
                      <Play className="w-4 h-4 fill-current" />
                      <span>{isEn ? 'Watch now' : 'پخش ویدیو'}</span>
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setReportTargetVideo(featuredVideo);
                      }}
                      title={isEn ? 'Report video' : 'گزارش مشکل یا تخلف ویدیو'}
                      className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border text-xs sm:text-sm font-medium transition cursor-pointer ${
                        isLightMode
                          ? 'bg-white/90 hover:bg-rose-50 border-slate-200 hover:border-rose-300 text-slate-600 hover:text-rose-600'
                          : 'bg-white/5 hover:bg-rose-500/15 border-white/15 hover:border-rose-400/50 text-zinc-300 hover:text-rose-300'
                      }`}
                    >
                      <Flag className="w-4 h-4" />
                      <span>{isEn ? 'Report' : 'گزارش'}</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Section Title & Compact Sort/View Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <div className="min-w-0">
                  <h1 className="text-lg sm:text-xl font-bold tracking-tight">
                    {activeCategory
                      ? isEn
                        ? `${activeCategory.name} videos`
                        : `ویدیوهای ${activeCategory.name}`
                      : debouncedSearch
                      ? isEn
                        ? `Search results for "${debouncedSearch}"`
                        : `نتایج جستجو برای «${debouncedSearch}»`
                      : selectedTag
                      ? `#${selectedTag}`
                      : feedFilter === 'featured'
                      ? isEn
                        ? 'Featured videos'
                        : 'ویدیوهای برگزیده'
                      : feedFilter === 'trending'
                      ? isEn
                        ? 'Most viewed'
                        : 'پربازدیدترین ویدیوها'
                      : feedFilter === 'newest'
                      ? isEn
                        ? 'Latest uploads'
                        : 'جدیدترین ویدیوها'
                      : videosSectionTitle}
                  </h1>
                  {!activeCategory &&
                    !debouncedSearch &&
                    !selectedTag &&
                    feedFilter === 'home' &&
                    videosSectionSubtitle && (
                      <p className={`text-xs mt-0.5 ${textMuted}`}>{videosSectionSubtitle}</p>
                    )}
                </div>

                {selectedTag && (
                  <button
                    type="button"
                    onClick={() => setSelectedTag('')}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-600 text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>#{selectedTag}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="text-xs font-medium text-rose-500 hover:text-rose-400 cursor-pointer"
                  >
                    {isEn ? 'Clear filters' : 'نمایش همه ویدیوها'}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  aria-label={isEn ? 'Sort videos' : 'مرتب‌سازی'}
                  className={`h-8 px-2.5 rounded-lg text-xs border focus:outline-none cursor-pointer ${
                    isLightMode
                      ? 'bg-slate-50 border-slate-200 text-slate-800'
                      : 'bg-[#181818] border-white/15 text-zinc-200'
                  }`}
                >
                  <option value="newest">{isEn ? 'Newest' : 'جدیدترین'}</option>
                  <option value="popular">{isEn ? 'Most viewed' : 'پربازدیدترین'}</option>
                  <option value="duration">{isEn ? 'Longest' : 'طولانی‌ترین'}</option>
                  <option value="title">{isEn ? 'Title' : 'عنوان'}</option>
                </select>

                <div className={`hidden sm:flex items-center p-0.5 rounded-lg border ${borderHair}`}>
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    title={isEn ? 'Grid view' : 'نمایش شبکه‌ای'}
                    className={`p-1.5 rounded-md transition cursor-pointer ${
                      viewMode === 'grid'
                        ? isLightMode
                          ? 'bg-slate-200 text-slate-900'
                          : 'bg-white/15 text-white'
                        : textMuted
                    }`}
                  >
                    <Grid2x2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    title={isEn ? 'List view' : 'نمایش لیستی'}
                    className={`p-1.5 rounded-md transition cursor-pointer ${
                      viewMode === 'list'
                        ? isLightMode
                          ? 'bg-slate-200 text-slate-900'
                          : 'bg-white/15 text-white'
                        : textMuted
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Video Feed Grid / List */}
            {loadingVideos || (loadingBootstrap && videos.length === 0) ? (
              viewMode === 'grid' ? (
                <div
                  aria-busy="true"
                  aria-label={isEn ? 'Loading videos' : 'در حال بارگذاری ویدیوها'}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8"
                >
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div key={idx} className="space-y-3">
                      <ShimmerBlock isLightMode={isLightMode} className="aspect-video rounded-xl w-full" />
                      <div className="flex gap-3 items-start">
                        <ShimmerBlock isLightMode={isLightMode} className="w-9 h-9 rounded-full shrink-0 mt-0.5" />
                        <div className="flex-1 space-y-2 py-0.5">
                          <ShimmerBlock isLightMode={isLightMode} className="h-3.5 rounded-md w-11/12" />
                          <ShimmerBlock isLightMode={isLightMode} className="h-3.5 rounded-md w-2/3" />
                          <ShimmerBlock isLightMode={isLightMode} className="h-3 rounded w-1/2 mt-1" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div aria-busy="true" className="space-y-4 max-w-5xl">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <div key={idx} className="flex flex-col sm:flex-row gap-4">
                      <ShimmerBlock
                        isLightMode={isLightMode}
                        className="sm:w-72 md:w-80 shrink-0 aspect-video rounded-xl"
                      />
                      <div className="flex-1 min-w-0 py-1 space-y-2.5">
                        <ShimmerBlock isLightMode={isLightMode} className="h-5 w-4/5 rounded-md" />
                        <ShimmerBlock isLightMode={isLightMode} className="h-3 w-44 rounded" />
                        <div className="flex items-center gap-2 pt-0.5">
                          <ShimmerBlock isLightMode={isLightMode} className="w-6 h-6 rounded-full shrink-0" />
                          <ShimmerBlock isLightMode={isLightMode} className="h-3 w-32 rounded" />
                        </div>
                        <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-full rounded" />
                        <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-2/3 rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : displayedVideos.length > 0 ? (
              <>
              {viewMode === 'grid' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
                  {displayedVideos.map((video) => {
                    const cat = categoryMap.get(video.categoryId || '');
                    const channelName = cat?.name || video.department || (isEn ? 'Organization' : 'سازمان');
                    const accent = getChannelAccent(cat?.color);
                    const durationLabel = formatDuration(video.durationSeconds);
                    const resLabel = formatResolution(video.width, video.height);

                    return (
                      <article
                        key={video.id}
                        onClick={() => openVideo(video)}
                        className="group flex flex-col gap-3 cursor-pointer"
                      >
                        {/* 16:9 Thumbnail */}
                        <div className="relative aspect-video rounded-xl overflow-hidden bg-black">
                          <ThumbnailImage
                            src={video.thumbnailUrl}
                            alt={video.title}
                            color={cat?.color}
                            isLightMode={isLightMode}
                            className="transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                            <span className="w-11 h-11 rounded-full bg-rose-600/95 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 transition-all shadow-lg">
                              <Play className="w-5 h-5 fill-current" />
                            </span>
                          </div>
                          {durationLabel && (
                            <span className="absolute bottom-2 end-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[11px] font-medium tabular-nums">
                              {durationLabel}
                            </span>
                          )}
                          {resLabel && (
                            <span className="absolute top-2 start-2 px-1.5 py-0.5 rounded bg-black/70 text-white/90 text-[10px] font-medium">
                              {resLabel}
                            </span>
                          )}
                          <WatchProgressBar percent={progressMap[video.id]?.percent} />
                        </div>

                        {/* YouTube-style Meta Row (Circular Avatar + Title + Unboxed Meta) */}
                        <div className="flex items-start gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (cat) selectCategory(cat.id);
                            }}
                            title={channelName}
                            className={`w-9 h-9 rounded-full ${accent.bg} text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 cursor-pointer`}
                          >
                            {getChannelInitial(cat?.ownerDepartment || channelName)}
                          </button>

                          <div className="min-w-0 flex-1 space-y-1">
                            <h3 className="text-sm sm:text-[15px] font-semibold leading-snug line-clamp-2 group-hover:text-rose-500 transition-colors">
                              {video.title}
                            </h3>
                            <div className={`text-xs truncate ${textMuted}`}>{channelName}</div>
                            <div className={`text-xs flex items-center gap-1.5 tabular-nums ${textMuted}`}>
                              <span>
                                {formatCompactCount(video.viewsCount || 0, isEn)} {isEn ? 'views' : 'بازدید'}
                              </span>
                              {video.createdAt && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{formatPersianDate(video.createdAt, isEn)}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setReportTargetVideo(video);
                            }}
                            title={isEn ? 'Report video' : 'گزارش ویدیو'}
                            aria-label={isEn ? `Report ${video.title}` : `گزارش ویدیوی ${video.title}`}
                            className={`p-1.5 rounded-lg shrink-0 mt-0.5 transition cursor-pointer ${
                              isLightMode
                                ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                                : 'text-zinc-500 hover:text-rose-400 hover:bg-rose-500/15'
                            }`}
                          >
                            <Flag className="w-4 h-4" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-4 max-w-5xl">
                  {displayedVideos.map((video) => {
                    const cat = categoryMap.get(video.categoryId || '');
                    const channelName = cat?.name || video.department || (isEn ? 'Organization' : 'سازمان');
                    const accent = getChannelAccent(cat?.color);
                    const durationLabel = formatDuration(video.durationSeconds);

                    return (
                      <article
                        key={video.id}
                        onClick={() => openVideo(video)}
                        className="group flex flex-col sm:flex-row gap-4 cursor-pointer"
                      >
                        <div className="sm:w-72 md:w-80 shrink-0 relative aspect-video rounded-xl overflow-hidden bg-black">
                          <ThumbnailImage
                            src={video.thumbnailUrl}
                            alt={video.title}
                            color={cat?.color}
                            isLightMode={isLightMode}
                            className="transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                          {durationLabel && (
                            <span className="absolute bottom-2 end-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[11px] font-medium tabular-nums">
                              {durationLabel}
                            </span>
                          )}
                          <WatchProgressBar percent={progressMap[video.id]?.percent} />
                        </div>

                        <div className="flex-1 min-w-0 py-0.5 space-y-2">
                          <h3 className="text-base sm:text-lg font-semibold leading-snug line-clamp-2 group-hover:text-rose-500 transition-colors">
                            {video.title}
                          </h3>
                          <div className={`text-xs flex items-center gap-1.5 tabular-nums ${textMuted}`}>
                            <Eye className="w-3.5 h-3.5" />
                            <span>
                              {formatCompactCount(video.viewsCount || 0, isEn)} {isEn ? 'views' : 'بازدید'}
                            </span>
                            {video.createdAt && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatPersianDate(video.createdAt, isEn)}</span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-2 pt-0.5">
                            <span
                              className={`w-6 h-6 rounded-full ${accent.bg} text-white text-[10px] font-bold flex items-center justify-center shrink-0`}
                            >
                              {getChannelInitial(cat?.ownerDepartment || channelName)}
                            </span>
                            <span className={`text-xs truncate ${textMuted}`}>{channelName}</span>
                          </div>
                          {video.description && (
                            <p className={`text-xs sm:text-sm leading-relaxed line-clamp-2 ${textMuted}`}>
                              {video.description}
                            </p>
                          )}
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReportTargetVideo(video);
                              }}
                              title={isEn ? 'Report video' : 'گزارش مشکل یا تخلف ویدیو'}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                                isLightMode
                                  ? 'bg-slate-50 hover:bg-rose-50 border-slate-200 hover:border-rose-300 text-slate-600 hover:text-rose-600'
                                  : 'bg-white/[0.04] hover:bg-rose-500/15 border-white/10 hover:border-rose-400/40 text-zinc-400 hover:text-rose-300'
                              }`}
                            >
                              <Flag className="w-3.5 h-3.5" />
                              <span>{isEn ? 'Report' : 'گزارش ویدیو'}</span>
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {videos.length < totalMatchingVideos && (
                <div className="pt-6 flex justify-center">
                  <button
                    type="button"
                    onClick={() => void handleLoadMoreVideos()}
                    disabled={loadingMoreVideos}
                    className={`inline-flex items-center gap-2 px-7 py-2.5 rounded-full border text-sm font-semibold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      isLightMode
                        ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800'
                        : 'bg-white/5 hover:bg-white/12 border-white/15 text-zinc-100'
                    }`}
                  >
                    {loadingMoreVideos ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{isEn ? 'Loading...' : 'در حال بارگذاری...'}</span>
                      </>
                    ) : (
                      <>
                        <span>{isEn ? 'Show more' : 'بیشتر'}</span>
                        <ChevronDown className="w-4 h-4 opacity-80" />
                      </>
                    )}
                  </button>
                </div>
              )}
              </>
            ) : showSearchPodcasts ? (
              <div
                className={`rounded-xl border px-4 py-3 text-xs sm:text-sm flex items-center gap-2 ${borderHair} ${
                  isLightMode ? 'bg-slate-50 text-slate-600' : 'bg-[#161616] text-zinc-300'
                }`}
              >
                <Film className={`w-4 h-4 shrink-0 ${textMuted}`} />
                <span>
                  {isEn
                    ? `No videos matched "${debouncedSearch}". Showing matching podcasts below.`
                    : `ویدیویی مطابق «${debouncedSearch}» پیدا نشد؛ پادکست‌های مرتبط در ادامه نمایش داده شده‌اند.`}
                </span>
              </div>
            ) : (
              /* Clean Empty State */
              <div
                className={`rounded-2xl border px-6 py-12 text-center space-y-4 ${borderHair} ${
                  isLightMode ? 'bg-slate-50/70' : 'bg-[#161616]'
                }`}
              >
                <div
                  className={`w-14 h-14 rounded-full mx-auto flex items-center justify-center ${
                    isLightMode ? 'bg-slate-200 text-slate-600' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  <Film className="w-7 h-7" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h2 className="text-base sm:text-lg font-bold">
                    {hasActiveFilters
                      ? isEn
                        ? 'No matching videos or podcasts found'
                        : 'ویدیو یا پادکستی مطابق فیلتر انتخابی پیدا نشد'
                      : isEn
                      ? 'No videos published yet'
                      : 'هنوز ویدیویی در گالری منتشر نشده است'}
                  </h2>
                  <p className={`text-sm ${textMuted}`}>
                    {hasActiveFilters
                      ? isEn
                        ? 'Try another search query or switch to a different department channel.'
                        : 'عبارت جستجو را تغییر دهید یا یکی دیگر از کانال‌های سازمانی را انتخاب کنید.'
                      : portalSubtitle}
                  </p>
                </div>
                {hasActiveFilters && (
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition cursor-pointer"
                    >
                      {isEn ? 'Show all channels' : 'نمایش همه کانال‌ها'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Matching Podcasts Search Results */}
            {showSearchPodcasts && (
              <section className={`pt-6 border-t space-y-4 ${borderHair}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-rose-600 to-fuchsia-600 text-white flex items-center justify-center shadow-md shadow-rose-600/20 shrink-0">
                      <Headphones className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
                        {isEn ? 'Matching Podcasts' : 'پادکست‌های مرتبط با جستجو'}
                      </h2>
                      <p className={`text-xs ${textMuted} tabular-nums`}>
                        {formatCompactCount(matchingPodcasts.length, isEn)}{' '}
                        {isEn ? 'episodes found' : 'اپیزود پیدا شد'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedFilter('podcasts');
                      setSelectedCategoryId('all');
                      setSelectedPodcastCatId(null);
                      setSelectedTag('');
                    }}
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full transition cursor-pointer ${
                      isLightMode ? 'text-fuchsia-700 hover:bg-fuchsia-50' : 'text-fuchsia-400 hover:bg-white/10'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>{isEn ? 'View in Podcasts' : 'مشاهده در بخش پادکست‌ها'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {matchingPodcasts.map((ep) => {
                    const active = currentEpisode?.id === ep.id;
                    const breadcrumb = getPodcastCategoryBreadcrumb(ep.categoryId, podcastCategories) || ep.categoryName;
                    const handlePlay = () => {
                      if (active) {
                        togglePlay();
                        return;
                      }
                      playEpisode(
                        ep,
                        matchingPodcasts,
                        false,
                        isEn ? `Podcasts matching "${debouncedSearch}"` : `جستجوی پادکست: ${debouncedSearch}`
                      );
                    };
                    return (
                      <div
                        key={`search-pod-${ep.id}`}
                        className={`group rounded-2xl border p-3 flex items-center gap-3.5 transition-all ${
                          isLightMode
                            ? 'bg-white hover:bg-slate-50 border-slate-200/90'
                            : 'bg-[#181818] hover:bg-[#202020] border-white/10'
                        } ${active ? 'ring-2 ring-fuchsia-500/50' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={handlePlay}
                          className="relative w-16 h-16 rounded-xl overflow-hidden shrink-0 shadow cursor-pointer"
                          aria-label={ep.title}
                        >
                          <PodcastCoverArt
                            src={ep.coverUrl}
                            title={ep.title}
                            categoryName={ep.categoryName}
                            className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                            roundedClass="rounded-xl"
                            iconClassName="w-7 h-7"
                          />
                          <div
                            className={`absolute inset-0 bg-black/35 flex items-center justify-center transition-opacity ${
                              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            <span className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center shadow">
                              {active && isPlaying ? (
                                <Pause className="w-3.5 h-3.5 fill-current" />
                              ) : (
                                <Play className="w-3.5 h-3.5 fill-current ms-0.5" />
                              )}
                            </span>
                          </div>
                        </button>
                        <div className="min-w-0 flex-1 space-y-1">
                          <button
                            type="button"
                            onClick={handlePlay}
                            className={`text-sm font-bold line-clamp-2 leading-snug block w-full text-start cursor-pointer transition-colors ${
                              active ? 'text-fuchsia-500' : 'group-hover:text-fuchsia-500'
                            }`}
                          >
                            {ep.title}
                          </button>
                          <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] ${textMuted}`}>
                            {breadcrumb && <span className="truncate max-w-[160px]">{breadcrumb}</span>}
                            {ep.hostName && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-[100px]">{ep.hostName}</span>
                              </>
                            )}
                            {ep.durationSeconds > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums shrink-0">{formatAudioTime(ep.durationSeconds)}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReportTargetPodcast(ep);
                          }}
                          title={isEn ? 'Report episode' : 'گزارش اپیزود'}
                          aria-label={isEn ? `Report ${ep.title}` : `گزارش اپیزود ${ep.title}`}
                          className={`p-1.5 rounded-lg shrink-0 transition cursor-pointer ${
                            isLightMode
                              ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                              : 'text-zinc-500 hover:text-rose-400 hover:bg-white/10'
                          }`}
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Corporate Channels Showcase Shimmer Skeleton (initial load) */}
            {loadingBootstrap && selectedCategoryId === 'all' && topLevelCategories.length === 0 && (
              <section aria-busy="true" className={`pt-4 border-t space-y-4 ${borderHair}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShimmerBlock isLightMode={isLightMode} className="w-5 h-5 rounded-md" />
                    <ShimmerBlock isLightMode={isLightMode} className="h-5 w-48 rounded-lg" />
                  </div>
                  <ShimmerBlock isLightMode={isLightMode} className="h-3.5 w-16 rounded" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl overflow-hidden border flex flex-col ${borderHair} ${
                        isLightMode ? 'bg-white' : 'bg-[#181818]'
                      }`}
                    >
                      <ShimmerBlock isLightMode={isLightMode} className="aspect-video w-full" />
                      <div className="p-3.5 flex items-start gap-3">
                        <ShimmerBlock isLightMode={isLightMode} className="w-8 h-8 rounded-full shrink-0 mt-0.5" />
                        <div className="flex-1 space-y-2">
                          <ShimmerBlock isLightMode={isLightMode} className="h-4 w-3/4 rounded" />
                          <ShimmerBlock isLightMode={isLightMode} className="h-3 w-full rounded" />
                          <ShimmerBlock isLightMode={isLightMode} className="h-3 w-2/3 rounded" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Homepage Podcasts Showcase Strip */}
            {showPodcastStrip && (
              <section className={`pt-4 border-t ${borderHair}`}>
                <PublicPodcastSection
                  mode="strip"
                  settings={podcastSettings}
                  categories={podcastCategories}
                  episodes={podcastEpisodes}
                  featuredEpisode={featuredPodcast}
                  isLightMode={isLightMode}
                  isEn={isEn}
                  isRtl={isRtl}
                  onViewAll={() => selectFeed('podcasts')}
                />
              </section>
            )}

            {/* Trending / Most Played Podcasts Section */}
            {showTrendingPodcasts && (
              <section className={`pt-6 border-t space-y-4 ${borderHair}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-rose-600 to-amber-500 text-white flex items-center justify-center shadow-md shadow-rose-600/20 shrink-0">
                      <Flame className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
                        {isEn ? 'Most Played Podcasts' : 'پربازدیدترین پادکست‌ها'}
                      </h2>
                      <p className={`text-xs ${textMuted}`}>
                        {isEn ? 'Top audio episodes ranked by total plays' : 'محبوب‌ترین اپیزودهای صوتی بر اساس بیشترین پخش'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectFeed('podcasts')}
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full transition cursor-pointer ${
                      isLightMode ? 'text-rose-700 hover:bg-rose-50' : 'text-rose-400 hover:bg-white/10'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>{isEn ? 'All podcasts' : 'مشاهده همه'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {trendingPodcasts.map((ep, idx) => {
                    const active = currentEpisode?.id === ep.id;
                    const rankCls =
                      idx === 0
                        ? 'bg-amber-500 text-white'
                        : idx === 1
                        ? isLightMode
                          ? 'bg-slate-600 text-white'
                          : 'bg-zinc-500 text-white'
                        : idx === 2
                        ? 'bg-orange-600 text-white'
                        : isLightMode
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-white/10 text-zinc-200';
                    const handlePlay = () => {
                      if (active) {
                        togglePlay();
                        return;
                      }
                      playEpisode(
                        ep,
                        trendingPodcasts,
                        false,
                        isEn ? 'Most Played Podcasts' : 'پربازدیدترین پادکست‌ها'
                      );
                    };
                    return (
                      <div
                        key={ep.id}
                        className={`group rounded-2xl border p-3 flex items-center gap-3.5 transition-all ${
                          isLightMode
                            ? 'bg-white hover:bg-slate-50 border-slate-200/90'
                            : 'bg-[#181818] hover:bg-[#202020] border-white/10'
                        } ${active ? 'ring-2 ring-rose-500/50' : ''}`}
                      >
                        <span
                          className={`w-6 h-6 rounded-lg text-[11px] font-extrabold tabular-nums flex items-center justify-center shrink-0 ${rankCls}`}
                        >
                          {isEn ? idx + 1 : (idx + 1).toLocaleString('fa-IR')}
                        </span>
                        <button
                          type="button"
                          onClick={handlePlay}
                          className="relative w-14 h-14 rounded-xl overflow-hidden shrink-0 shadow cursor-pointer"
                          aria-label={ep.title}
                        >
                          <PodcastCoverArt
                            src={ep.coverUrl}
                            title={ep.title}
                            categoryName={ep.categoryName}
                            className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                            roundedClass="rounded-xl"
                            iconClassName="w-6 h-6"
                          />
                          <div
                            className={`absolute inset-0 bg-black/35 flex items-center justify-center transition-opacity ${
                              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            <span className="w-7 h-7 rounded-full bg-white text-black flex items-center justify-center shadow">
                              {active && isPlaying ? (
                                <Pause className="w-3.5 h-3.5 fill-current" />
                              ) : (
                                <Play className="w-3.5 h-3.5 fill-current ms-0.5" />
                              )}
                            </span>
                          </div>
                        </button>
                        <div className="min-w-0 flex-1 space-y-1">
                          <button
                            type="button"
                            onClick={handlePlay}
                            className={`text-sm font-bold truncate block w-full text-start cursor-pointer transition-colors ${
                              active ? 'text-rose-500' : 'group-hover:text-rose-500'
                            }`}
                          >
                            {ep.title}
                          </button>
                          <div className={`flex items-center gap-2 text-[11px] ${textMuted}`}>
                            {ep.categoryName && <span className="truncate max-w-[120px]">{ep.categoryName}</span>}
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                              <Eye className="w-3 h-3" />
                              {formatCompactCount(ep.playsCount || 0, isEn)}
                            </span>
                            {ep.durationSeconds > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums shrink-0">{formatAudioTime(ep.durationSeconds)}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReportTargetPodcast(ep);
                          }}
                          title={isEn ? 'Report episode' : 'گزارش اپیزود'}
                          aria-label={isEn ? `Report ${ep.title}` : `گزارش اپیزود ${ep.title}`}
                          className={`p-1.5 rounded-lg shrink-0 transition cursor-pointer ${
                            isLightMode
                              ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                              : 'text-zinc-500 hover:text-rose-400 hover:bg-white/10'
                          }`}
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Latest Podcasts Section */}
            {showLatestPodcasts && (
              <section className={`pt-6 border-t space-y-4 ${borderHair}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-fuchsia-600 to-rose-600 text-white flex items-center justify-center shadow-md shadow-fuchsia-600/20 shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
                        {isEn ? 'Latest Podcasts' : 'جدیدترین پادکست‌ها'}
                      </h2>
                      <p className={`text-xs ${textMuted}`}>
                        {isEn ? 'Recently published audio episodes' : 'تازه‌ترین اپیزودهای صوتی منتشرشده'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectFeed('podcasts')}
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full transition cursor-pointer ${
                      isLightMode ? 'text-fuchsia-700 hover:bg-fuchsia-50' : 'text-fuchsia-400 hover:bg-white/10'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>{isEn ? 'All podcasts' : 'مشاهده همه'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-6">
                  {latestPodcasts.map((ep) => {
                    const active = currentEpisode?.id === ep.id;
                    const handlePlay = () => {
                      if (active) {
                        togglePlay();
                        return;
                      }
                      playEpisode(
                        ep,
                        latestPodcasts,
                        false,
                        isEn ? 'Latest Podcasts' : 'جدیدترین پادکست‌ها'
                      );
                    };
                    return (
                      <div key={ep.id} className="group flex flex-col w-full min-w-0">
                        <div className="relative w-full">
                          <button
                            type="button"
                            onClick={handlePlay}
                            aria-label={ep.title}
                            className="w-full text-start flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent rounded-xl"
                          >
                            <div
                              className={`relative aspect-square w-full rounded-xl overflow-hidden transition-all duration-200 group-hover:-translate-y-0.5 ${
                                active
                                  ? 'ring-2 ring-rose-500 shadow-lg'
                                  : isLightMode
                                  ? 'ring-1 ring-slate-900/5 shadow-sm group-hover:shadow-lg'
                                  : 'ring-1 ring-white/10 shadow-md group-hover:shadow-xl group-hover:shadow-black/40'
                              }`}
                            >
                              <PodcastCoverArt
                                src={ep.coverUrl}
                                title={ep.title}
                                categoryName={ep.categoryName}
                                className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
                                roundedClass="rounded-xl"
                                iconClassName="w-9 h-9"
                              />
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 via-black/15 to-transparent"
                              />
                              <div
                                className={`absolute inset-0 bg-black/30 flex items-center justify-center transition-opacity duration-200 ${
                                  active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                }`}
                              >
                                <span className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-lg">
                                  {active && isPlaying ? (
                                    <Pause className="w-4 h-4 fill-current" />
                                  ) : (
                                    <Play className="w-4 h-4 fill-current ms-0.5" />
                                  )}
                                </span>
                              </div>
                              {ep.durationSeconds > 0 && (
                                <span className="cinema-player-ui pointer-events-none absolute bottom-2 end-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-sm text-white text-[10px] font-semibold leading-4 shadow-sm">
                                  <Headphones className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  <span className="font-mono tabular-nums whitespace-nowrap">
                                    {formatAudioTime(ep.durationSeconds)}
                                  </span>
                                </span>
                              )}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setReportTargetPodcast(ep);
                            }}
                            title={isEn ? 'Report episode' : 'گزارش اپیزود'}
                            aria-label={isEn ? `Report ${ep.title}` : `گزارش اپیزود ${ep.title}`}
                            className="absolute top-2 end-2 z-10 w-7 h-7 rounded-full bg-black/55 hover:bg-rose-600 text-white/90 hover:text-white backdrop-blur-sm flex items-center justify-center shadow-sm opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition cursor-pointer"
                          >
                            <Flag className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="pt-2.5 px-0.5 min-w-0 space-y-0.5">
                          <button
                            type="button"
                            onClick={handlePlay}
                            className={`text-sm font-bold line-clamp-2 text-start leading-snug cursor-pointer transition-colors ${
                              active ? 'text-rose-500' : 'group-hover:text-rose-500'
                            }`}
                          >
                            {ep.title}
                          </button>
                          <div className={`text-xs truncate ${textMuted}`}>
                            {ep.categoryName || ep.hostName || (isEn ? 'Podcast' : 'پادکست')}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Corporate Channels Showcase (root categories only; sub-categories appear in the sidebar) */}
            {selectedCategoryId === 'all' && topLevelCategories.length > 0 && (
              <section className={`pt-4 border-t space-y-4 ${borderHair}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <FolderOpen className="w-5 h-5 text-rose-500 mt-0.5 shrink-0" />
                    <div>
                      <h2 className="text-base sm:text-lg font-bold">
                        {channelsShowcaseTitle}
                      </h2>
                      {channelsShowcaseSubtitle && (
                        <p className={`text-xs mt-0.5 ${textMuted}`}>{channelsShowcaseSubtitle}</p>
                      )}
                    </div>
                  </div>
                  <span className={`text-xs tabular-nums ${textMuted}`}>
                    {formatCompactCount(topLevelCategories.length, isEn)} {isEn ? 'channels' : 'کانال'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {topLevelCategories.map((cat) => {
                    const accent = getChannelAccent(cat.color);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => selectCategory(cat.id)}
                        className={`group text-start rounded-xl overflow-hidden border transition cursor-pointer flex flex-col ${borderHair} ${
                          isLightMode
                            ? 'bg-white hover:bg-slate-50'
                            : 'bg-[#181818] hover:bg-[#222222]'
                        }`}
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-black">
                          <ThumbnailImage
                            src={cat.coverImageUrl}
                            alt={cat.name}
                            color={cat.color}
                            isLightMode={isLightMode}
                            className="transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                          <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between gap-2 text-white">
                            <span className="text-xs font-semibold truncate">{cat.ownerDepartment || cat.name}</span>
                            <span className="text-[11px] bg-black/70 px-1.5 py-0.5 rounded tabular-nums shrink-0">
                              {formatCompactCount(cat.videoCount || 0, isEn)} {isEn ? 'videos' : 'ویدیو'}
                            </span>
                          </div>
                        </div>

                        <div className="p-3.5 flex items-start gap-3">
                          <span
                            className={`w-8 h-8 rounded-full ${accent.bg} text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5`}
                          >
                            {getChannelInitial(cat.ownerDepartment || cat.name)}
                          </span>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="text-sm font-semibold truncate group-hover:text-rose-500 transition-colors">
                              {cat.name}
                            </div>
                            {cat.description && (
                              <p className={`text-xs line-clamp-2 ${textMuted}`}>{cat.description}</p>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Popular Tags Shimmer Skeleton */}
            {loadingBootstrap && popularTags.length === 0 && (
              <section aria-busy="true" className={`pt-4 border-t space-y-3 ${borderHair}`}>
                <div className="flex items-center gap-2">
                  <ShimmerBlock isLightMode={isLightMode} className="w-4 h-4 rounded" />
                  <ShimmerBlock isLightMode={isLightMode} className="h-4 w-40 rounded" />
                </div>
                <div className="flex flex-wrap gap-2">
                  {['w-20', 'w-24', 'w-16', 'w-28', 'w-20', 'w-24', 'w-18', 'w-24', 'w-20'].map((w, idx) => (
                    <ShimmerBlock key={idx} isLightMode={isLightMode} className={`h-7 ${w} rounded-lg`} />
                  ))}
                </div>
              </section>
            )}

            {/* Popular Tags */}
            {popularTags.length > 0 && (
              <section className={`pt-4 border-t space-y-3 ${borderHair}`}>
                <div className="flex items-center gap-2">
                  <Hash className={`w-4 h-4 ${textMuted}`} />
                  <h2 className="text-sm font-semibold">
                    {isEn ? 'Popular topics' : 'موضوعات و برچسب‌های پرکاربرد'}
                  </h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  {popularTags.slice(0, 18).map((t) => {
                    const active = selectedTag === t.tag;
                    return (
                      <button
                        key={t.tag}
                        type="button"
                        onClick={() => setSelectedTag(active ? '' : t.tag)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer tabular-nums ${
                          active ? chipActive : chipInactive
                        }`}
                      >
                        #{t.tag} ({formatCompactCount(t.count, isEn)})
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            </>
            )}
          </div>

          {/* Minimal Quiet Footer */}
          <footer
            className={`mt-auto border-t px-4 sm:px-6 py-4 ${currentEpisode ? 'pb-28' : ''} flex flex-wrap items-center justify-between gap-3 text-xs ${borderHair} ${textMuted}`}
          >
            {customFooterText ? (
              <div className="flex items-center gap-2 leading-relaxed">
                <span>{customFooterText}</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 leading-relaxed">
                <span className="font-semibold text-current">{portalTitle}</span>
                {portalSubtitle.trim() && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{portalSubtitle}</span>
                  </>
                )}
              </div>
            )}
          </footer>
        </main>
      </div>

      {/* Video Player Modal */}
      {activeVideo && (
        <VideoPlayerModal
          video={activeVideo}
          allowDownload={Boolean(
            activeVideo.allowDownload !== false && (settings?.allowAnonymousDownload || isAuthenticated)
          )}
          isRtl={isRtl}
          isEn={isEn}
          isLightMode={isLightMode}
          onClose={closeVideo}
          onSelectVideo={openVideo}
          onSelectTag={(tag) => {
            setSelectedTag(tag);
            closeVideo();
          }}
          onVideoUpdated={handleVideoUpdated}
        />
      )}

      {/* Report Video Modal (from home gallery cards & spotlights) */}
      <ReportVideoModal
        open={Boolean(reportTargetVideo)}
        videoId={reportTargetVideo?.id || ''}
        videoTitle={reportTargetVideo?.title || ''}
        isEn={isEn}
        isRtl={isRtl}
        isLightMode={isLightMode}
        onClose={() => setReportTargetVideo(null)}
        onSubmitted={() => {
          showToast(
            'success',
            isEn
              ? 'Your report was submitted for review.'
              : 'گزارش شما با موفقیت ثبت و برای بررسی ارسال شد.'
          );
        }}
      />
      {/* Report Podcast Modal (from homepage trending, latest & search cards) */}
      <ReportPodcastModal
        open={Boolean(reportTargetPodcast)}
        episodeId={reportTargetPodcast?.id || ''}
        episodeTitle={reportTargetPodcast?.title || ''}
        isEn={isEn}
        isRtl={isRtl}
        isLightMode={isLightMode}
        onClose={() => setReportTargetPodcast(null)}
        onSubmitted={() => {
          showToast(
            'success',
            isEn
              ? 'Your podcast report was submitted for review.'
              : 'گزارش پادکست با موفقیت ثبت و برای بررسی ارسال شد.'
          );
        }}
      />

      {/* Live Stream Viewer Modal */}
      {liveEnabled && activeLiveStream && (
        <LiveStreamViewerModal
          streamId={activeLiveStream.id}
          initialStream={activeLiveStream}
          isAuthenticated={isAuthenticated}
          isRtl={isRtl}
          isEn={isEn}
          isLightMode={isLightMode}
          onClose={() => setActiveLiveStream(null)}
        />
      )}

      {/* Go Live Studio Modal (for mobile & laptop broadcasters) */}
      <GoLiveStudioModal
        open={liveEnabled && goLiveOpen}
        isLightMode={isLightMode}
        isRtl={isRtl}
        isEn={isEn}
        defaultCategoryId={selectedCategoryId !== 'all' ? selectedCategoryId : undefined}
        onClose={() => setGoLiveOpen(false)}
        onStreamStarted={(s) => {
          setLiveStreams((prev) => [s, ...prev.filter((x) => x.id !== s.id)]);
          showToast(
            'success',
            isEn
              ? `Live broadcast "${s.title}" is now on air!`
              : `پخش زنده «${s.title}» با موفقیت شروع شد!`
          );
        }}
        onStreamEnded={(s) => {
          setLiveStreams((prev) => [s, ...prev.filter((x) => x.id !== s.id)]);
        }}
      />
      <GoLivePodcastStudioModal
        open={liveEnabled && goLivePodcastOpen}
        isLightMode={isLightMode}
        isRtl={isRtl}
        isEn={isEn}
        defaultCategoryId={selectedPodcastCatId || undefined}
        onClose={() => setGoLivePodcastOpen(false)}
        onStreamStarted={(s) => {
          setLiveStreams((prev) => [s, ...prev.filter((x) => x.id !== s.id)]);
          showToast(
            'success',
            isEn
              ? `Live podcast "${s.title}" is now on air!`
              : `پخش زنده پادکست «${s.title}» با موفقیت شروع شد!`
          );
        }}
        onStreamEnded={(s) => {
          setLiveStreams((prev) => [s, ...prev.filter((x) => x.id !== s.id)]);
        }}
      />
    </div>
  );
};
