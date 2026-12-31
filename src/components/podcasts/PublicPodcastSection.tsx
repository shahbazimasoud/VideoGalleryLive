import React, { useEffect, useMemo, useState } from 'react';
import {
  Headphones,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Search,
  Clock,
  Flame,
  Sparkles,
  Star,
  Podcast,
  ArrowRight,
  ArrowLeft,
  Share2,
  Check,
  Heart,
  Download,
  Maximize2,
  ListMusic,
  ArrowUpDown,
  Flag,
} from 'lucide-react';
import {
  PodcastCategoryDto,
  PodcastEpisodeDto,
  PodcastSettingsDto,
  formatAudioTime,
  setStoredLikedPodcastIds,
  trackPodcastLike,
  trackPodcastShare,
} from '../../services/podcastApi';
import { formatPersianDate } from '../../services/galleryApi';
import { PodcastCoverArt, PodcastChannelCoverStack } from './PodcastCoverArt';
import { PodcastSubchannelsCarousel } from './PodcastSubchannelsCarousel';
import { HeartBurstEffect } from './HeartBurstEffect';
import { OneUiWavyScrubber } from './OneUiWavyScrubber';
import { ReportPodcastModal } from './ReportPodcastModal';
import { usePodcastPlayer } from './PodcastPlayerContext';
import {
  getDescendantPodcastCategoryIds,
  getPodcastCategoryBreadcrumb,
} from './podcastCategoryTree';

interface PublicPodcastSectionProps {
  mode: 'strip' | 'full';
  settings: PodcastSettingsDto | null;
  categories: PodcastCategoryDto[];
  episodes: PodcastEpisodeDto[];
  featuredEpisode: PodcastEpisodeDto | null;
  isAuthenticated?: boolean;
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
  onViewAll?: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
  selectedCategoryId?: string | null;
  onSelectedCategoryChange?: (catId: string | null) => void;
  externalSearchQuery?: string;
  onExternalSearchChange?: (q: string) => void;
  channelsHeading?: string;
}

type PodcastSortOption = 'newest' | 'popular' | 'likes' | 'duration' | 'oldest' | 'title' | 'episode';

const formatTotalDurationCompact = (totalSeconds: number, isEn: boolean): string => {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '—';
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const fmt = (n: number) => n.toLocaleString(isEn ? 'en-US' : 'fa-IR');

  if (hours > 0) {
    if (minutes > 0) {
      return isEn ? `${fmt(hours)}h ${fmt(minutes)}m` : `${fmt(hours)}س ${fmt(minutes)}د`;
    }
    return isEn ? `${fmt(hours)}h` : `${fmt(hours)} ساعت`;
  }
  if (minutes > 0) {
    return isEn ? `${fmt(minutes)}m` : `${fmt(minutes)} دقیقه`;
  }
  return isEn ? `${fmt(seconds)}s` : `${fmt(seconds)} ثانیه`;
};

interface FeaturedHeroDiagonalPanelProps {
  idSuffix: string;
  variant: 'rose' | 'sky';
  episode: PodcastEpisodeDto;
  effectiveDuration: number;
  isPlaying: boolean;
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
}

const FeaturedHeroDiagonalPanel: React.FC<FeaturedHeroDiagonalPanelProps> = ({
  idSuffix,
  variant,
  episode,
  effectiveDuration,
  isPlaying,
  isLightMode,
  isEn,
  isRtl,
}) => {
  const isRose = variant === 'rose';
  const gradId = `pod-hero-diag-${idSuffix}`;

  const seLabel =
    episode.seasonNumber || episode.episodeNumber
      ? [
          episode.seasonNumber ? `S${String(episode.seasonNumber).padStart(2, '0')}` : '',
          episode.episodeNumber ? `E${String(episode.episodeNumber).padStart(2, '0')}` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : isEn
      ? isRose
        ? 'Featured Pick'
        : 'Channel Pick'
      : isRose
      ? 'انتخاب ویژه'
      : 'برگزیده کانال';

  const clipClass = isRtl
    ? '[clip-path:polygon(0_0,78%_0,100%_100%,0_100%)]'
    : '[clip-path:polygon(22%_0,100%_0,100%_100%,0_100%)]';

  const panelBg = isRose
    ? isLightMode
      ? 'bg-gradient-to-br from-rose-100/90 via-fuchsia-100/75 to-violet-100/90'
      : 'bg-gradient-to-br from-rose-500/22 via-fuchsia-500/18 to-violet-600/30'
    : isLightMode
    ? 'bg-gradient-to-br from-sky-100/90 via-indigo-100/75 to-cyan-100/90'
    : 'bg-gradient-to-br from-sky-500/22 via-indigo-500/18 to-cyan-500/28';

  const statCardCls = isLightMode
    ? 'bg-white/75 border-white/90 text-slate-800 shadow-xs'
    : 'bg-black/25 border-white/10 text-white';

  const barColors = isRose
    ? isLightMode
      ? 'from-rose-500 to-fuchsia-500'
      : 'from-rose-400 to-fuchsia-400'
    : isLightMode
    ? 'from-sky-500 to-indigo-500'
    : 'from-sky-400 to-cyan-300';

  const accentTextCls = isRose
    ? isLightMode
      ? 'text-rose-700'
      : 'text-rose-300'
    : isLightMode
    ? 'text-sky-700'
    : 'text-sky-300';

  const badgeBgCls = isRose
    ? isLightMode
      ? 'bg-white/75 border-rose-200/90 text-rose-700'
      : 'bg-rose-500/15 border-rose-400/30 text-rose-200'
    : isLightMode
    ? 'bg-white/75 border-sky-200/90 text-sky-700'
    : 'bg-sky-500/15 border-sky-400/30 text-sky-200';

  const lineColorStart = isRose
    ? isLightMode
      ? 'rgba(225, 29, 72, 0.0)'
      : 'rgba(251, 113, 133, 0.0)'
    : isLightMode
    ? 'rgba(2, 132, 199, 0.0)'
    : 'rgba(56, 189, 248, 0.0)';
  const lineColorMid = isRose
    ? isLightMode
      ? 'rgba(225, 29, 72, 0.42)'
      : 'rgba(244, 114, 182, 0.65)'
    : isLightMode
    ? 'rgba(14, 165, 233, 0.45)'
    : 'rgba(56, 189, 248, 0.65)';

  const eqHeights = ['h-3', 'h-6', 'h-4', 'h-8', 'h-5', 'h-7', 'h-3.5'];
  const eqDelays = [
    '[animation-delay:0ms]',
    '[animation-delay:140ms]',
    '[animation-delay:280ms]',
    '[animation-delay:90ms]',
    '[animation-delay:350ms]',
    '[animation-delay:210ms]',
    '[animation-delay:420ms]',
  ];

  const playsLabel = (episode.playsCount || 0).toLocaleString(isEn ? 'en-US' : 'fa-IR');
  const likesLabel = (episode.likesCount || 0).toLocaleString(isEn ? 'en-US' : 'fa-IR');

  return (
    <div
      aria-hidden="true"
      className="hidden lg:block pointer-events-none absolute inset-y-0 end-0 w-[33%] xl:w-[30%] overflow-hidden"
    >
      {/* Diagonal clipped gradient surface */}
      <div className={`absolute inset-0 ${clipClass} ${panelBg}`}>
        {/* Soft studio radial glow */}
        <div
          className={`absolute -top-12 end-4 w-56 h-56 rounded-full blur-2xl ${
            isRose
              ? isLightMode
                ? 'bg-fuchsia-300/45'
                : 'bg-fuchsia-500/25'
              : isLightMode
              ? 'bg-cyan-300/45'
              : 'bg-cyan-400/25'
          }`}
        />
        {/* Subtle concentric acoustic rings */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 end-[-3.5rem] w-56 h-56 rounded-full border ${
            isLightMode ? 'border-slate-900/[0.06]' : 'border-white/[0.07]'
          }`}
        />
        <div
          className={`absolute top-1/2 -translate-y-1/2 end-[-6.5rem] w-80 h-80 rounded-full border ${
            isLightMode ? 'border-slate-900/[0.04]' : 'border-white/[0.05]'
          }`}
        />
      </div>

      {/* Crisp hairline diagonal edge aligned with the clip-path */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={lineColorStart} />
            <stop offset="35%" stopColor={lineColorMid} />
            <stop offset="65%" stopColor={lineColorMid} />
            <stop offset="100%" stopColor={lineColorStart} />
          </linearGradient>
        </defs>
        <line
          x1={isRtl ? '78' : '22'}
          y1="0"
          x2={isRtl ? '100' : '0'}
          y2="100"
          stroke={`url(#${gradId})`}
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {/* Balanced editorial stats & acoustic bars anchored safely inside the shaded quarter */}
      <div className="absolute inset-y-0 end-0 w-[76%] flex flex-col justify-between py-5 px-3.5 xl:py-6 xl:px-6">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border backdrop-blur-sm text-[10px] font-bold tracking-wide whitespace-nowrap ${badgeBgCls}`}
          >
            {isRose ? (
              <Sparkles className="w-3 h-3 shrink-0" />
            ) : (
              <Star className="w-3 h-3 fill-current shrink-0" />
            )}
            <span className={episode.seasonNumber || episode.episodeNumber ? 'font-mono' : ''}>
              {seLabel}
            </span>
          </span>

          {/* Subtle acoustic equalizer bars */}
          <div className="flex items-end gap-[3px] h-8 opacity-85">
            {eqHeights.map((hCls, idx) => (
              <span
                key={idx}
                className={`w-[3px] rounded-full bg-gradient-to-t ${barColors} ${hCls} ${
                  isPlaying ? `animate-pulse ${eqDelays[idx]}` : 'opacity-65'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 xl:gap-2">
          <div className={`rounded-2xl border backdrop-blur-md px-2.5 py-2 xl:px-3 ${statCardCls}`}>
            <div className={`text-[10px] font-medium flex items-center gap-1 opacity-75`}>
              <Headphones className="w-3 h-3 shrink-0" />
              <span className="truncate">{isEn ? 'Plays' : 'پخش'}</span>
            </div>
            <div className={`text-sm font-extrabold tabular-nums mt-0.5 ${accentTextCls}`}>
              {playsLabel}
            </div>
          </div>

          <div className={`rounded-2xl border backdrop-blur-md px-2.5 py-2 xl:px-3 ${statCardCls}`}>
            <div className="text-[10px] font-medium flex items-center gap-1 opacity-75">
              <Heart className="w-3 h-3 shrink-0" />
              <span className="truncate">{isEn ? 'Likes' : 'پسند'}</span>
            </div>
            <div className={`text-sm font-extrabold tabular-nums mt-0.5 ${accentTextCls}`}>
              {likesLabel}
            </div>
          </div>

          {effectiveDuration > 0 && (
            <div className={`col-span-2 rounded-2xl border backdrop-blur-md px-2.5 py-2 xl:px-3 flex items-center justify-between gap-2 ${statCardCls}`}>
              <span className="text-[10px] font-medium flex items-center gap-1 opacity-75">
                <Clock className="w-3 h-3 shrink-0" />
                <span>{isEn ? 'Duration' : 'مدت اپیزود'}</span>
              </span>
              <span className="text-xs font-mono font-bold tabular-nums">
                {formatAudioTime(effectiveDuration)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const PublicPodcastSection: React.FC<PublicPodcastSectionProps> = ({
  mode,
  settings,
  categories,
  episodes,
  featuredEpisode,
  isAuthenticated = false,
  isLightMode,
  isEn,
  isRtl,
  onViewAll,
  onNotify,
  selectedCategoryId,
  onSelectedCategoryChange,
  externalSearchQuery,
  onExternalSearchChange,
  channelsHeading,
}) => {
  const {
    currentEpisode,
    isPlaying,
    currentTime,
    duration,
    likedIds,
    playEpisode,
    togglePlay,
    seekTo,
    likeCurrentEpisode,
  } = usePodcastPlayer();

  // null = root channels showcase; string = drilled into that channel or sub-category
  const [internalActiveCatId, setInternalActiveCatId] = useState<string | null>(null);
  const activeCatId = selectedCategoryId !== undefined ? selectedCategoryId : internalActiveCatId;
  const setActiveCatId = (catId: string | null) => {
    if (onSelectedCategoryChange) onSelectedCategoryChange(catId);
    if (selectedCategoryId === undefined) setInternalActiveCatId(catId);
  };
  const [sortBy, setSortBy] = useState<PodcastSortOption>('newest');
  const [search, setSearch] = useState(externalSearchQuery ?? '');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localLikedOverride, setLocalLikedOverride] = useState<Record<string, boolean>>({});
  const [likeCountOverride, setLikeCountOverride] = useState<Record<string, number>>({});
  const [heartBurstById, setHeartBurstById] = useState<Record<string, number>>({});
  const [reportTarget, setReportTarget] = useState<PodcastEpisodeDto | null>(null);

  useEffect(() => {
    if (externalSearchQuery !== undefined) {
      setSearch(externalSearchQuery);
    }
  }, [externalSearchQuery]);

  const categoryMap = useMemo(() => {
    const m = new Map<string, PodcastCategoryDto>();
    categories.forEach((c) => m.set(c.id, c));
    return m;
  }, [categories]);

  const rootCategories = useMemo(() => {
    return categories
      .filter((c) => !c.parentId || !categoryMap.has(c.parentId) || c.parentId === c.id)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name, 'fa'));
  }, [categories, categoryMap]);

  const activeCategory = activeCatId ? categoryMap.get(activeCatId) || null : null;

  // Direct children of the currently opened channel/sub-category
  const directChildCategories = useMemo(() => {
    if (!activeCatId) return [];
    return categories
      .filter((c) => c.parentId === activeCatId)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name, 'fa'));
  }, [activeCatId, categories]);

  // Breadcrumb trail for the active channel/sub-category
  const breadcrumbTrail = useMemo(() => {
    if (!activeCategory) return [];
    const trail: PodcastCategoryDto[] = [];
    const seen = new Set<string>();
    let curr: PodcastCategoryDto | undefined = activeCategory;
    while (curr && !seen.has(curr.id)) {
      seen.add(curr.id);
      trail.unshift(curr);
      curr = curr.parentId ? categoryMap.get(curr.parentId) : undefined;
    }
    return trail;
  }, [activeCategory, categoryMap]);

  const channelFeaturedEpisode = useMemo(() => {
    if (!activeCategory) return null;
    if (activeCategory.featuredEpisodeId) {
      const exact = episodes.find((ep) => ep.id === activeCategory.featuredEpisodeId);
      if (exact) return exact;
    }
    return episodes.find((ep) => ep.categoryId === activeCategory.id && ep.categoryFeatured) || null;
  }, [activeCategory, episodes]);

  const sectionTitle = settings?.publicSectionTitle || (isEn ? 'Corporate Podcasts' : 'پادکست‌های سازمانی');
  const sectionSubtitle =
    settings?.publicSectionSubtitle !== undefined
      ? settings.publicSectionSubtitle
      : isEn
      ? 'Conversations, audio briefings, and stories from teams across the organization'
      : 'گفت‌وگوها، خلاصه‌های صوتی، آموزش‌های کوتاه و روایت‌های تیم‌های سازمان';

  const sortEpisodes = (list: PodcastEpisodeDto[]) => {
    const sorted = [...list];
    switch (sortBy) {
      case 'popular':
        sorted.sort((a, b) => (b.playsCount || 0) - (a.playsCount || 0) || (b.createdAt || '').localeCompare(a.createdAt || ''));
        break;
      case 'likes':
        sorted.sort(
          (a, b) =>
            (likeCountOverride[b.id] ?? b.likesCount ?? 0) - (likeCountOverride[a.id] ?? a.likesCount ?? 0) ||
            (b.playsCount || 0) - (a.playsCount || 0)
        );
        break;
      case 'duration':
        sorted.sort((a, b) => (b.durationSeconds || 0) - (a.durationSeconds || 0));
        break;
      case 'oldest':
        sorted.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
        break;
      case 'title':
        sorted.sort((a, b) => a.title.localeCompare(b.title, isEn ? 'en' : 'fa'));
        break;
      case 'episode':
        sorted.sort((a, b) => {
          const sa = a.seasonNumber ?? Number.MAX_SAFE_INTEGER;
          const sb = b.seasonNumber ?? Number.MAX_SAFE_INTEGER;
          if (sa !== sb) return sa - sb;
          const ea = a.episodeNumber ?? Number.MAX_SAFE_INTEGER;
          const eb = b.episodeNumber ?? Number.MAX_SAFE_INTEGER;
          if (ea !== eb) return ea - eb;
          return (a.createdAt || '').localeCompare(b.createdAt || '');
        });
        break;
      case 'newest':
      default:
        sorted.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        break;
    }
    return sorted;
  };

  const handleShareEpisode = async (ep: PodcastEpisodeDto) => {
    const shareUrl = `${window.location.origin}/?podcast=${encodeURIComponent(ep.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(`ep:${ep.id}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === `ep:${ep.id}` ? null : prev)), 2200);
      onNotify?.('success', isEn ? 'Episode link copied.' : 'لینک اشتراک‌گذاری اپیزود کپی شد.');
    } catch {
      onNotify?.('error', isEn ? 'Could not copy episode link.' : 'خطا در کپی لینک اپیزود.');
    }
    void trackPodcastShare(ep.id).catch(() => {});
  };

  const handleShareChannel = async (cat: PodcastCategoryDto) => {
    const shareUrl = `${window.location.origin}/?podcastChannel=${encodeURIComponent(cat.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(`ch:${cat.id}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === `ch:${cat.id}` ? null : prev)), 2200);
      onNotify?.('success', isEn ? 'Channel link copied.' : 'لینک اشتراک‌گذاری کانال کپی شد.');
    } catch {
      onNotify?.('error', isEn ? 'Could not copy channel link.' : 'خطا در کپی لینک کانال.');
    }
  };

  const handleToggleEpisodeLike = async (ep: PodcastEpisodeDto) => {
    const currentlyLiked = localLikedOverride[ep.id] ?? Boolean(likedIds[ep.id]);
    if (!currentlyLiked) {
      setHeartBurstById((prev) => ({ ...prev, [ep.id]: (prev[ep.id] || 0) + 1 }));
    }

    if (currentEpisode?.id === ep.id) {
      const baseCount = likeCountOverride[ep.id] ?? ep.likesCount ?? 0;
      const wasLiked = currentlyLiked;
      const finalLiked = await likeCurrentEpisode();
      setLocalLikedOverride((prev) => ({ ...prev, [ep.id]: finalLiked }));
      setLikeCountOverride((prev) => ({
        ...prev,
        [ep.id]: Math.max(0, baseCount + (finalLiked === wasLiked ? 0 : finalLiked ? 1 : -1)),
      }));
      return;
    }

    const wasLiked = currentlyLiked;
    const nextLiked = !wasLiked;
    const baseCount = likeCountOverride[ep.id] ?? ep.likesCount ?? 0;

    setLocalLikedOverride((prev) => ({ ...prev, [ep.id]: nextLiked }));
    setLikeCountOverride((prev) => ({ ...prev, [ep.id]: Math.max(0, baseCount + (nextLiked ? 1 : -1)) }));

    try {
      const nextMap = { ...likedIds, ...localLikedOverride };
      if (nextLiked) nextMap[ep.id] = true;
      else delete nextMap[ep.id];
      setStoredLikedPodcastIds(nextMap);

      const res = await trackPodcastLike(ep.id, nextLiked ? 'like' : 'unlike');
      if (typeof res?.liked === 'boolean') {
        setLocalLikedOverride((prev) => ({ ...prev, [ep.id]: res.liked! }));
      }
      if (typeof res?.likesCount === 'number') {
        setLikeCountOverride((prev) => ({ ...prev, [ep.id]: res.likesCount! }));
      }
    } catch {
      setLocalLikedOverride((prev) => ({ ...prev, [ep.id]: wasLiked }));
      setLikeCountOverride((prev) => ({ ...prev, [ep.id]: baseCount }));
    }
  };

  const getBranchEpisodes = (catId: string | null) => {
    if (!catId) return sortEpisodes(episodes);
    const branchIds = new Set<string>([catId, ...getDescendantPodcastCategoryIds(catId, categories)]);
    return sortEpisodes(episodes.filter((ep) => ep.categoryId !== null && branchIds.has(ep.categoryId)));
  };

  const getQueueForEpisode = (ep: PodcastEpisodeDto) => {
    if (activeCatId) {
      const branchEps = getBranchEpisodes(activeCatId);
      const label = getPodcastCategoryBreadcrumb(activeCatId, categories) || activeCategory?.name || '';
      return { list: branchEps, label };
    }
    if (ep.categoryId) {
      const siblingIds = new Set<string>([
        ep.categoryId,
        ...getDescendantPodcastCategoryIds(ep.categoryId, categories),
      ]);
      const siblingList = sortEpisodes(
        episodes.filter((item) => item.categoryId !== null && siblingIds.has(item.categoryId))
      );
      const label = getPodcastCategoryBreadcrumb(ep.categoryId, categories) || ep.categoryName || '';
      return { list: siblingList.length > 0 ? siblingList : [ep], label };
    }
    return { list: sortEpisodes(episodes), label: sectionTitle };
  };

  const countDirectChildren = (catId: string) =>
    categories.filter((c) => c.parentId === catId).length;

  const countBranchEpisodes = (catId: string) => {
    const branchIds = new Set<string>([catId, ...getDescendantPodcastCategoryIds(catId, categories)]);
    return episodes.filter((ep) => ep.categoryId !== null && branchIds.has(ep.categoryId)).length;
  };

  const trimmedQuery = search.trim().toLowerCase();

  // Episodes displayed either when searching OR inside an opened channel/sub-category
  const visibleEpisodes = useMemo(() => {
    let base = activeCatId ? getBranchEpisodes(activeCatId) : sortEpisodes(episodes);
    if (trimmedQuery) {
      base = base.filter((ep) => {
        const breadcrumb = getPodcastCategoryBreadcrumb(ep.categoryId, categories).toLowerCase();
        const tagMatch = (ep.tags || []).some((t) => t.toLowerCase().includes(trimmedQuery));
        return (
          ep.title.toLowerCase().includes(trimmedQuery) ||
          (ep.hostName || '').toLowerCase().includes(trimmedQuery) ||
          (ep.categoryName || '').toLowerCase().includes(trimmedQuery) ||
          (ep.ownerDepartment || '').toLowerCase().includes(trimmedQuery) ||
          breadcrumb.includes(trimmedQuery) ||
          (ep.description || '').toLowerCase().includes(trimmedQuery) ||
          tagMatch
        );
      });
    }
    return base;
  }, [activeCatId, episodes, categories, trimmedQuery, sortBy]); // eslint-disable-line react-hooks/exhaustive-deps

  const mutedCls = isLightMode ? 'text-slate-500' : 'text-zinc-400';
  const cardSurface = isLightMode
    ? 'bg-slate-50/80 hover:bg-slate-100/90 border-slate-200/80'
    : 'bg-white/[0.03] hover:bg-white/[0.06] border-white/10';
  const borderHair = isLightMode ? 'border-slate-200' : 'border-white/10';
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const ForwardChevron = isRtl ? ChevronLeft : ChevronRight;

  // ==========================
  // HOMEPAGE STRIP MODE
  // ==========================
  if (mode === 'strip') {
    if (episodes.length === 0) return null;
    const stripItems = episodes.slice(0, 6);

    return (
      <section className={`pt-8 mt-6 border-t ${borderHair} space-y-5`}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-rose-600 to-fuchsia-600 text-white flex items-center justify-center shadow-lg shadow-rose-600/25 shrink-0">
              <Headphones className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">{sectionTitle}</h2>
              {sectionSubtitle.trim() && (
                <p className={`text-xs mt-0.5 ${mutedCls}`}>{sectionSubtitle}</p>
              )}
            </div>
          </div>
          {onViewAll && (
            <button
              type="button"
              onClick={onViewAll}
              className={`inline-flex items-center gap-1 text-xs font-semibold px-3 py-2 rounded-full transition cursor-pointer ${
                isLightMode
                  ? 'text-rose-700 hover:bg-rose-50'
                  : 'text-rose-400 hover:bg-white/10'
              }`}
            >
              <span>{isEn ? 'Explore all podcasts' : 'مشاهده همه پادکست‌ها'}</span>
              <ForwardChevron className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-6">
          {stripItems.map((ep) => {
            const active = currentEpisode?.id === ep.id;
            const handlePlay = (expand: boolean) => {
              if (active && !expand) {
                togglePlay();
                return;
              }
              const q = getQueueForEpisode(ep);
              playEpisode(ep, q.list, expand, q.label);
            };
            return (
              <div key={ep.id} className="group flex flex-col w-full min-w-0">
                  {/* Square artwork container + subtle report trigger */}
                  <div className="relative w-full">
                    <button
                      type="button"
                      onClick={() => handlePlay(false)}
                      aria-label={ep.title}
                      className="w-full text-start flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent rounded-xl"
                    >
                      {/* Single episode artwork container */}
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
                          iconClassName="w-10 h-10"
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
                          <span className="w-11 h-11 rounded-full bg-gradient-to-tr from-rose-600 to-fuchsia-600 text-white shadow-xl flex items-center justify-center">
                            {active && isPlaying ? (
                              <Pause className="w-5 h-5 fill-current" />
                            ) : (
                              <Play className="w-5 h-5 fill-current ms-0.5" />
                            )}
                          </span>
                        </div>
                        {ep.durationSeconds > 0 && (
                          <div className="cinema-player-ui pointer-events-none absolute bottom-2 end-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-sm text-white text-[10px] font-semibold leading-4 shadow-sm">
                            <Headphones className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span className="font-mono tabular-nums whitespace-nowrap">
                              {formatAudioTime(ep.durationSeconds)}
                            </span>
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setReportTarget(ep);
                      }}
                      title={isEn ? 'Report episode' : 'گزارش اپیزود'}
                      aria-label={isEn ? `Report ${ep.title}` : `گزارش اپیزود ${ep.title}`}
                      className="absolute top-2 end-2 z-10 w-7 h-7 rounded-full bg-black/55 hover:bg-rose-600 text-white/90 hover:text-white backdrop-blur-sm flex items-center justify-center shadow-sm opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition cursor-pointer"
                    >
                      <Flag className="w-3 h-3" />
                    </button>
                  </div>

                {/* Clean unboxed YouTube-style metadata below cover */}
                <div className="pt-2.5 px-0.5 space-y-0.5 min-w-0 w-full">
                  <button
                    type="button"
                    onClick={() => handlePlay(true)}
                    className={`text-sm font-bold line-clamp-2 text-start leading-snug cursor-pointer transition-colors ${
                      active ? 'text-rose-500' : 'group-hover:text-rose-500'
                    }`}
                  >
                    {ep.title}
                  </button>
                  <div className={`text-xs truncate ${mutedCls}`}>
                    <span>{ep.categoryName || (isEn ? 'Podcast' : 'پادکست')}</span>
                    {ep.hostName && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{ep.hostName}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <ReportPodcastModal
          open={Boolean(reportTarget)}
          episodeId={reportTarget?.id || ''}
          episodeTitle={reportTarget?.title || ''}
          isEn={isEn}
          isRtl={isRtl}
          isLightMode={isLightMode}
          onClose={() => setReportTarget(null)}
          onSubmitted={() =>
            onNotify?.(
              'success',
              isEn
                ? 'Your podcast report was submitted for review.'
                : 'گزارش پادکست با موفقیت ثبت و برای بررسی ارسال شد.'
            )
          }
        />
      </section>
    );
  }

  // ==========================
  // FULL PODCASTS PORTAL VIEW
  // ==========================
  const hero = featuredEpisode || episodes[0] || null;
  const heroActive = hero ? currentEpisode?.id === hero.id : false;
  const heroDuration = heroActive && duration > 0 ? duration : hero?.durationSeconds || 0;
  const heroTime = heroActive ? currentTime : 0;

  const renderChannelCards = (list: PodcastCategoryDto[], title: string) => {
    if (list.length === 0) return null;
    return (
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Podcast className="w-5 h-5 text-rose-500 shrink-0" aria-hidden="true" />
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight">{title}</h2>
          </div>
          <span className={`text-xs tabular-nums ${mutedCls}`}>
            {list.length.toLocaleString(isEn ? 'en-US' : 'fa-IR')} {isEn ? 'channels' : 'کانال'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6 gap-x-4 gap-y-6">
          {list.map((cat) => {
            const subCount = countDirectChildren(cat.id);
            const epCount = countBranchEpisodes(cat.id);
            const epLabel = `${epCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')} ${
              isEn ? (epCount === 1 ? 'episode' : 'episodes') : 'اپیزود'
            }`;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveCatId(cat.id);
                  setSearch('');
                  if (onExternalSearchChange) onExternalSearchChange('');
                }}
                className="group text-start flex flex-col w-full min-w-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent rounded-xl"
              >
                {/* YouTube Podcasts stacked playlist top rims */}
                <div className="w-full px-0 transition-transform duration-200 group-hover:-translate-y-0.5">
                  <div
                    aria-hidden="true"
                    className={`mx-5 h-1 rounded-t-md ${
                      isLightMode ? 'bg-slate-300/80' : 'bg-white/12'
                    }`}
                  />
                  <div
                    aria-hidden="true"
                    className={`mx-2.5 h-1.5 mt-[1px] rounded-t-lg ${
                      isLightMode ? 'bg-slate-400/55' : 'bg-white/24'
                    }`}
                  />
                </div>

                {/* Square artwork container */}
                <div
                  className={`relative aspect-square w-full mt-[1px] rounded-xl overflow-hidden transition-shadow duration-200 ${
                    isLightMode
                      ? 'ring-1 ring-slate-900/5 shadow-sm group-hover:shadow-lg'
                      : 'ring-1 ring-white/10 shadow-md group-hover:shadow-xl group-hover:shadow-black/40'
                  }`}
                >
                  <PodcastCoverArt
                    src={cat.coverUrl}
                    title={cat.name}
                    categoryName={cat.name}
                    className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
                    roundedClass="rounded-xl"
                    iconClassName="w-12 h-12 sm:w-14 sm:h-14"
                  />

                  {/* Subtle bottom scrim so overlay badge stays crisp on bright covers */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/55 via-black/15 to-transparent"
                  />

                  {/* Gentle hover dim */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-black/15 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                  />

                  {/* YouTube Podcasts-style bottom episode count badge with podcast mic icon */}
                  <div
                    className="cinema-player-ui pointer-events-none absolute bottom-2 end-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-sm text-white text-[11px] font-semibold leading-5 shadow-sm"
                  >
                    <Podcast className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="tabular-nums whitespace-nowrap">{epLabel}</span>
                  </div>
                </div>

                {/* Clean unboxed YouTube-style metadata below cover */}
                <div className="pt-2.5 px-0.5 space-y-0.5 min-w-0 w-full">
                  <h3 className="text-sm sm:text-[15px] font-bold leading-snug line-clamp-2 group-hover:text-rose-500 transition-colors">
                    {cat.name}
                  </h3>
                  {(cat.ownerDepartment || subCount > 0) && (
                    <div className={`text-xs flex flex-wrap items-center gap-1.5 leading-snug line-clamp-1 ${mutedCls}`}>
                      {cat.ownerDepartment && <span className="truncate">{cat.ownerDepartment}</span>}
                      {cat.ownerDepartment && subCount > 0 && <span aria-hidden="true">·</span>}
                      {subCount > 0 && (
                        <span className="tabular-nums whitespace-nowrap">
                          {subCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')}{' '}
                          {isEn ? (subCount === 1 ? 'sub-channel' : 'sub-channels') : 'زیرکانال'}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  const renderEpisodesGrid = (list: PodcastEpisodeDto[], heading: string) => (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-base sm:text-lg font-extrabold tracking-tight">{heading}</h2>
          <span className={`text-xs tabular-nums ${mutedCls}`}>({list.length})</span>
        </div>

        <div className={`inline-flex p-1 rounded-full border text-xs ${isLightMode ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'}`}>
          {[
            { id: 'newest' as const, label: isEn ? 'Latest' : 'جدیدترین', icon: Clock },
            { id: 'popular' as const, label: isEn ? 'Popular' : 'پربازدیدترین', icon: Flame },
          ].map((opt) => {
            const Icon = opt.icon;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortBy(opt.id)}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-full font-medium transition cursor-pointer ${
                  sortBy === opt.id
                    ? isLightMode ? 'bg-white text-slate-900 shadow-sm' : 'bg-white/15 text-white'
                    : mutedCls
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {list.length === 0 ? (
        <div className={`rounded-3xl border p-12 text-center space-y-2 ${cardSurface}`}>
          <Headphones className={`w-10 h-10 mx-auto ${mutedCls}`} />
          <div className="text-sm font-bold">
            {isEn ? 'No episodes in this channel yet' : 'هنوز اپیزودی در این بخش منتشر نشده است'}
          </div>
          <p className={`text-xs ${mutedCls}`}>
            {isEn ? 'Try another channel or check back soon.' : 'کانال دیگری را بررسی کنید یا منتظر اپیزودهای جدید باشید.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {list.map((ep) => {
            const active = currentEpisode?.id === ep.id;
            const queueLabel = activeCatId
              ? getPodcastCategoryBreadcrumb(activeCatId, categories) || activeCategory?.name || ''
              : getPodcastCategoryBreadcrumb(ep.categoryId, categories) || ep.categoryName || sectionTitle;
            return (
              <div
                key={ep.id}
                className={`group rounded-3xl border p-4 flex items-center gap-4 transition ${cardSurface} ${
                  active ? 'ring-2 ring-rose-500/50' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    active
                      ? togglePlay()
                      : playEpisode(ep, list, false, queueLabel)
                  }
                  className="relative w-20 h-20 rounded-2xl overflow-hidden shrink-0 shadow-md cursor-pointer"
                >
                  <PodcastCoverArt
                    src={ep.coverUrl}
                    title={ep.title}
                    categoryName={ep.categoryName}
                    className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                    roundedClass="rounded-2xl"
                    iconClassName="w-8 h-8"
                  />
                  <div
                    className={`absolute inset-0 bg-black/40 flex items-center justify-center transition ${
                      active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <span className="w-10 h-10 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-lg">
                      {active && isPlaying ? (
                        <Pause className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ms-0.5" />
                      )}
                    </span>
                  </div>
                </button>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => playEpisode(ep, list, true, queueLabel)}
                      className="text-sm font-bold line-clamp-2 text-start leading-snug hover:text-rose-500 transition cursor-pointer flex items-start gap-1.5 min-w-0"
                    >
                      {ep.categoryFeatured && (
                        <Star className="w-3.5 h-3.5 text-sky-500 fill-current shrink-0 mt-0.5" />
                      )}
                      <span>{ep.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setReportTarget(ep);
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
                  <div className={`text-[11px] flex flex-wrap items-center gap-1.5 ${mutedCls}`}>
                    <span>
                      {getPodcastCategoryBreadcrumb(ep.categoryId, categories) ||
                        ep.categoryName ||
                        (isEn ? 'Podcast' : 'پادکست')}
                    </span>
                    {ep.hostName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{ep.hostName}</span>
                      </>
                    )}
                  </div>
                  <div className={`text-[11px] flex items-center gap-2 ${mutedCls}`}>
                    <span className="font-mono tabular-nums">{formatAudioTime(ep.durationSeconds)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{ep.playsCount} {isEn ? 'plays' : 'پخش'}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderEpisodesPlaylist = (
    list: PodcastEpisodeDto[],
    heading: string,
    channel: PodcastCategoryDto
  ) => {
    const totalDurationSec = list.reduce((sum, ep) => sum + (ep.durationSeconds || 0), 0);
    const queueLabel = getPodcastCategoryBreadcrumb(channel.id, categories) || channel.name;
    const isPlayingFromChannel = Boolean(currentEpisode && list.some((ep) => ep.id === currentEpisode.id));
    const channelShareCopied = copiedId === `ch:${channel.id}`;

    return (
      <section className="space-y-4">
        {/* Playlist Toolbar */}
        <div
          className={`flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 ${
            isLightMode ? 'bg-slate-50/90 border-slate-200' : 'bg-white/[0.03] border-white/10'
          }`}
        >
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <ListMusic className="w-5 h-5 text-rose-500 shrink-0" />
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight truncate">{heading}</h2>
            </div>
            <div className={`text-xs flex items-center gap-1.5 tabular-nums ${mutedCls}`}>
              <span>
                {list.length.toLocaleString(isEn ? 'en-US' : 'fa-IR')} {isEn ? 'episodes' : 'اپیزود'}
              </span>
              {totalDurationSec > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{formatAudioTime(totalDurationSec)}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {list.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (isPlayingFromChannel) {
                    togglePlay();
                  } else {
                    playEpisode(list[0], list, false, queueLabel);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-rose-600 to-fuchsia-600 hover:brightness-110 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
              >
                {isPlayingFromChannel && isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    <span>{isEn ? 'Pause' : 'توقف پخش'}</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{isEn ? 'Play all' : 'پخش همه'}</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleShareChannel(channel)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-semibold transition cursor-pointer ${
                channelShareCopied
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
                  : isLightMode
                  ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'bg-white/5 border-white/15 text-zinc-200 hover:bg-white/10'
              }`}
            >
              {channelShareCopied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              <span>
                {channelShareCopied
                  ? isEn
                    ? 'Link copied'
                    : 'لینک کپی شد'
                  : isEn
                  ? 'Share channel'
                  : 'اشتراک کانال'}
              </span>
            </button>

            <div className="relative inline-flex items-center">
              <ArrowUpDown className={`w-3.5 h-3.5 absolute start-3 pointer-events-none ${mutedCls}`} />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as PodcastSortOption)}
                aria-label={isEn ? 'Sort episodes' : 'مرتب‌سازی اپیزودها'}
                className={`h-8.5 ps-8 pe-3 rounded-full border text-xs font-medium outline-none cursor-pointer ${
                  isLightMode
                    ? 'bg-white border-slate-300 text-slate-800 focus:border-rose-500'
                    : 'bg-[#141722] border-white/15 text-zinc-100 focus:border-rose-500'
                }`}
              >
                <option value="newest">{isEn ? 'Newest first' : 'جدیدترین'}</option>
                <option value="oldest">{isEn ? 'Oldest first' : 'قدیمی‌ترین'}</option>
                <option value="popular">{isEn ? 'Most played' : 'پرشنودترین'}</option>
                <option value="likes">{isEn ? 'Most liked' : 'محبوب‌ترین'}</option>
                <option value="duration">{isEn ? 'Longest first' : 'طولانی‌ترین'}</option>
                <option value="episode">{isEn ? 'Episode order' : 'ترتیب شماره قسمت'}</option>
                <option value="title">{isEn ? 'Title (A-Z)' : 'عنوان'}</option>
              </select>
            </div>
          </div>
        </div>

        {/* Stacked Vertical Playlist Rows */}
        {list.length === 0 ? (
          <div className={`rounded-3xl border p-12 text-center space-y-2 ${cardSurface}`}>
            <Headphones className={`w-10 h-10 mx-auto ${mutedCls}`} />
            <div className="text-sm font-bold">
              {isEn ? 'No episodes in this channel yet' : 'هنوز اپیزودی در این کانال منتشر نشده است'}
            </div>
            <p className={`text-xs ${mutedCls}`}>
              {isEn ? 'Try another channel or check back soon.' : 'کانال دیگری را بررسی کنید یا منتظر اپیزودهای جدید باشید.'}
            </p>
          </div>
        ) : (
          <div
            className={`rounded-3xl border overflow-visible divide-y ${
              isLightMode
                ? 'bg-white border-slate-200 divide-slate-200/80'
                : 'bg-white/[0.02] border-white/10 divide-white/10'
            }`}
          >
            {list.map((ep, idx) => {
              const active = currentEpisode?.id === ep.id;
              const isEpLiked = localLikedOverride[ep.id] ?? Boolean(likedIds[ep.id]);
              const epBurstSeq = heartBurstById[ep.id] || 0;
              const epLikesCount = likeCountOverride[ep.id] ?? ep.likesCount ?? 0;
              const epShareCopied = copiedId === `ep:${ep.id}`;
              const canDownload = Boolean(
                ep.allowDownload !== false && (settings?.allowAnonymousDownload || isAuthenticated)
              );
              const canShare = ep.allowShare !== false;
              const epSubChannel = ep.categoryId && ep.categoryId !== channel.id ? ep.categoryName : '';
              const seBadge =
                ep.seasonNumber || ep.episodeNumber
                  ? `${ep.seasonNumber ? `S${ep.seasonNumber}` : ''}${ep.seasonNumber && ep.episodeNumber ? '·' : ''}${
                      ep.episodeNumber ? `E${ep.episodeNumber}` : ''
                    }`
                  : '';

              return (
                <div
                  key={ep.id}
                  onClick={() => (active ? togglePlay() : playEpisode(ep, list, false, queueLabel))}
                  className={`group flex items-center gap-3 sm:gap-4 px-3.5 sm:px-5 py-3.5 first:rounded-t-3xl last:rounded-b-3xl transition cursor-pointer ${
                    active
                      ? isLightMode
                        ? 'bg-rose-50/80'
                        : 'bg-rose-500/10'
                      : isLightMode
                      ? 'hover:bg-slate-50'
                      : 'hover:bg-white/[0.04]'
                  }`}
                >
                  {/* Track Number / Play-Pause Trigger */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (active) togglePlay();
                      else playEpisode(ep, list, false, queueLabel);
                    }}
                    aria-label={active && isPlaying ? (isEn ? 'Pause' : 'توقف') : isEn ? 'Play' : 'پخش'}
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition cursor-pointer ${
                      active
                        ? 'bg-rose-600 text-white shadow-sm'
                        : isLightMode
                        ? 'text-slate-500 group-hover:bg-slate-200/80 group-hover:text-slate-900'
                        : 'text-zinc-400 group-hover:bg-white/10 group-hover:text-white'
                    }`}
                  >
                    {active && isPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <>
                        <span className={`text-xs font-mono tabular-nums ${active ? 'hidden' : 'group-hover:hidden'}`}>
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <Play className={`w-3.5 h-3.5 fill-current ms-0.5 ${active ? 'block' : 'hidden group-hover:block'}`} />
                      </>
                    )}
                  </button>

                  {/* Square Cover Thumbnail */}
                  <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden shrink-0 shadow-sm">
                    <PodcastCoverArt
                      src={ep.coverUrl}
                      title={ep.title}
                      categoryName={ep.categoryName}
                      className="w-full h-full"
                      roundedClass="rounded-xl"
                      iconClassName="w-6 h-6"
                    />
                  </div>

                  {/* Episode Title & Metadata */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 min-w-0">
                      {ep.categoryFeatured && (
                        <Star className="w-3.5 h-3.5 text-sky-500 fill-current shrink-0" />
                      )}
                      <h3
                        className={`text-sm font-bold truncate transition-colors ${
                          active ? 'text-rose-500' : 'group-hover:text-rose-500'
                        }`}
                      >
                        {ep.title}
                      </h3>
                      {seBadge && (
                        <span
                          dir="ltr"
                          className={`text-[10px] font-mono tabular-nums shrink-0 px-1.5 py-0.5 rounded ${
                            isLightMode ? 'bg-slate-200/80 text-slate-700' : 'bg-white/10 text-zinc-300'
                          }`}
                        >
                          {seBadge}
                        </span>
                      )}
                    </div>

                    <div className={`text-[11px] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums ${mutedCls}`}>
                      {epSubChannel && <span className="truncate max-w-[160px]">{epSubChannel}</span>}
                      {epSubChannel && (ep.hostName || ep.createdAt) && <span aria-hidden="true">·</span>}
                      {ep.hostName && <span className="truncate max-w-[160px]">{ep.hostName}</span>}
                      {ep.hostName && ep.createdAt && <span aria-hidden="true">·</span>}
                      {ep.createdAt && <span>{formatPersianDate(ep.createdAt, isEn)}</span>}
                      <span aria-hidden="true">·</span>
                      <span>
                        {(ep.playsCount || 0).toLocaleString(isEn ? 'en-US' : 'fa-IR')}{' '}
                        {isEn ? 'plays' : 'پخش'}
                      </span>
                    </div>

                    {ep.description && (
                      <p className={`hidden md:block text-xs truncate max-w-2xl opacity-80 ${mutedCls}`}>
                        {ep.description}
                      </p>
                    )}
                  </div>

                  {/* Duration */}
                  <div className={`hidden sm:block text-xs font-mono tabular-nums shrink-0 ${mutedCls}`}>
                    {formatAudioTime(ep.durationSeconds)}
                  </div>

                  {/* Quick Actions (Like, Share, Download, Expand Player) */}
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void handleToggleEpisodeLike(ep)}
                      title={isEn ? 'Like' : 'پسندیدن'}
                      aria-label={isEn ? 'Like episode' : 'پسندیدن اپیزود'}
                      className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs transition cursor-pointer overflow-visible ${
                        isEpLiked
                          ? 'text-rose-500 bg-rose-500/10'
                          : isLightMode
                          ? 'text-slate-500 hover:bg-slate-200/70 hover:text-rose-600'
                          : 'text-zinc-400 hover:bg-white/10 hover:text-rose-400'
                      }`}
                    >
                      <span className="relative inline-flex items-center justify-center overflow-visible">
                        <HeartBurstEffect burstKey={epBurstSeq} />
                        <Heart
                          key={`list-h-${ep.id}-${isEpLiked ? epBurstSeq : 'off'}`}
                          className={`w-3.5 h-3.5 transition-transform ${isEpLiked ? 'fill-current text-rose-500' : ''} ${
                            isEpLiked && epBurstSeq > 0 ? 'podcast-heart-pop' : ''
                          }`}
                        />
                      </span>
                      {epLikesCount > 0 && (
                        <span className="hidden lg:inline tabular-nums text-[11px]">
                          {epLikesCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')}
                        </span>
                      )}
                    </button>

                    {canShare && (
                      <button
                        type="button"
                        onClick={() => void handleShareEpisode(ep)}
                        title={isEn ? 'Share episode link' : 'اشتراک‌گذاری لینک اپیزود'}
                        aria-label={isEn ? 'Share episode' : 'اشتراک‌گذاری اپیزود'}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${
                          epShareCopied
                            ? 'text-emerald-500 bg-emerald-500/10'
                            : isLightMode
                            ? 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'
                            : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {epShareCopied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                      </button>
                    )}

                    {canDownload && ep.downloadUrl && (
                      <a
                        href={ep.downloadUrl}
                        title={isEn ? 'Download audio' : 'دانلود فایل صوتی'}
                        aria-label={isEn ? 'Download episode' : 'دانلود اپیزود'}
                        className={`hidden sm:inline-flex p-1.5 rounded-lg transition ${
                          isLightMode
                            ? 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'
                            : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => playEpisode(ep, list, true, queueLabel)}
                      title={isEn ? 'Open full player' : 'باز کردن پلیر تمام‌صفحه'}
                      aria-label={isEn ? 'Open full player' : 'پلیر تمام‌صفحه'}
                      className={`p-1.5 rounded-lg transition cursor-pointer ${
                        isLightMode
                          ? 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'
                          : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setReportTarget(ep)}
                      title={isEn ? 'Report episode' : 'گزارش مشکل یا تخلف اپیزود'}
                      aria-label={isEn ? `Report ${ep.title}` : `گزارش اپیزود ${ep.title}`}
                      className={`p-1.5 rounded-lg transition cursor-pointer ${
                        isLightMode
                          ? 'text-slate-400 hover:bg-rose-50 hover:text-rose-600'
                          : 'text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400'
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-8 pb-24">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-rose-600 to-fuchsia-600 text-white flex items-center justify-center shadow-lg shadow-rose-600/30 shrink-0">
            <Headphones className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{sectionTitle}</h1>
            {sectionSubtitle.trim() && (
              <p className={`text-xs sm:text-sm mt-1 ${mutedCls}`}>{sectionSubtitle}</p>
            )}
          </div>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 ${mutedCls}`} />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              if (onExternalSearchChange) onExternalSearchChange(e.target.value);
            }}
            placeholder={isEn ? 'Search episodes or hosts...' : 'جستجو در اپیزودها یا گوینده...'}
            className={`w-full ps-9 pe-3 py-2 rounded-full border text-xs outline-none ${
              isLightMode
                ? 'bg-slate-50 border-slate-200 text-slate-900 focus:border-rose-500'
                : 'bg-white/5 border-white/10 text-white focus:border-rose-500'
            }`}
          />
        </div>
      </div>

      {/* Featured Podcast Hero (shown at root level when not searching) */}
      {!activeCategory && !trimmedQuery && hero && (
        <div
          className={`relative rounded-[32px] border overflow-hidden p-5 sm:p-8 shadow-2xl ${
            isLightMode ? 'bg-white border-slate-200' : 'bg-[#141722] border-white/10'
          }`}
        >
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            {hero.coverUrl ? (
              <img
                src={hero.coverUrl}
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover opacity-20 blur-3xl scale-125"
              />
            ) : (
              <>
                <div className="absolute -top-20 start-10 w-80 h-80 rounded-full bg-rose-500/20 blur-3xl" />
                <div className="absolute -bottom-24 end-10 w-80 h-80 rounded-full bg-violet-500/20 blur-3xl" />
              </>
            )}
            <div
              className={`absolute inset-0 ${
                isLightMode
                  ? 'bg-gradient-to-l from-white/95 via-white/88 to-white/75'
                  : 'bg-gradient-to-l from-[#141722]/92 via-[#141722]/82 to-[#141722]/65'
              }`}
            />
          </div>

          <FeaturedHeroDiagonalPanel
            idSuffix="root"
            variant="rose"
            episode={hero}
            effectiveDuration={heroDuration}
            isPlaying={heroActive && isPlaying}
            isLightMode={isLightMode}
            isEn={isEn}
            isRtl={isRtl}
          />

          <div className="relative flex flex-col md:flex-row items-center gap-6 sm:gap-8 lg:pe-[33%] xl:pe-[30%]">
            <div className="w-44 h-44 sm:w-56 sm:h-56 rounded-[28px] overflow-hidden shadow-2xl shrink-0">
              <PodcastCoverArt
                src={hero.coverUrl}
                title={hero.title}
                categoryName={hero.categoryName}
                className="w-full h-full"
                roundedClass="rounded-[28px]"
                iconClassName="w-16 h-16"
              />
            </div>

            <div className="flex-1 min-w-0 w-full space-y-4 text-center md:text-start">
              <div className={`text-xs font-medium flex flex-wrap items-center justify-center md:justify-start gap-2 ${mutedCls}`}>
                <span className="inline-flex items-center gap-1 text-rose-500 font-semibold">
                  <Sparkles className="w-3.5 h-3.5" />
                  {isEn ? 'Featured Episode' : 'اپیزود برگزیده'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{getPodcastCategoryBreadcrumb(hero.categoryId, categories) || hero.categoryName || (isEn ? 'Podcast' : 'پادکست')}</span>
                {hero.hostName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{hero.hostName}</span>
                  </>
                )}
              </div>

              <h2 className="text-xl sm:text-3xl font-extrabold leading-snug">{hero.title}</h2>

              {hero.description && (
                <p className={`text-xs sm:text-sm leading-relaxed line-clamp-2 max-w-2xl ${mutedCls}`}>
                  {hero.description}
                </p>
              )}

              {/* Embedded Organic Dual Filled Wavy Scrubber */}
              <div className="space-y-1 max-w-2xl mx-auto md:mx-0" dir="ltr">
                <OneUiWavyScrubber
                  currentTime={heroTime}
                  duration={heroDuration}
                  isPlaying={heroActive && isPlaying}
                  onSeek={(sec) => {
                    if (heroActive) {
                      seekTo(sec);
                    } else {
                      const q = getQueueForEpisode(hero);
                      playEpisode(hero, q.list, false, q.label);
                    }
                  }}
                  isLightMode={isLightMode}
                  variant="full"
                />
                <div className={`flex justify-between text-[11px] font-mono tabular-nums ${mutedCls}`}>
                  <span>{formatAudioTime(heroTime)}</span>
                  <span>{formatAudioTime(heroDuration)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center md:justify-start gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (heroActive) {
                      togglePlay();
                    } else {
                      const q = getQueueForEpisode(hero);
                      playEpisode(hero, q.list, false, q.label);
                    }
                  }}
                  className="inline-flex items-center gap-2.5 px-6 py-3 rounded-full bg-gradient-to-r from-rose-600 to-fuchsia-600 hover:brightness-110 text-white text-sm font-bold shadow-xl shadow-rose-600/30 transition cursor-pointer"
                >
                  {heroActive && isPlaying ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" />
                      <span>{isEn ? 'Pause' : 'توقف پخش'}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      <span>{isEn ? 'Play Episode' : 'پخش اپیزود'}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const q = getQueueForEpisode(hero);
                    playEpisode(hero, q.list, true, q.label);
                  }}
                  className={`px-4 py-3 rounded-full border text-xs font-semibold transition cursor-pointer ${
                    isLightMode
                      ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                      : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
                  }`}
                >
                  {isEn ? 'Open Full Player' : 'پلیر تمام‌صفحه'}
                </button>
                <button
                  type="button"
                  onClick={() => setReportTarget(hero)}
                  title={isEn ? 'Report episode' : 'گزارش مشکل یا تخلف اپیزود'}
                  aria-label={isEn ? `Report ${hero.title}` : `گزارش اپیزود ${hero.title}`}
                  className={`p-3 rounded-full border transition cursor-pointer ${
                    isLightMode
                      ? 'bg-white/90 hover:bg-rose-50 border-slate-200 hover:border-rose-300 text-slate-500 hover:text-rose-600'
                      : 'bg-white/5 hover:bg-rose-500/15 border-white/15 hover:border-rose-400/40 text-zinc-300 hover:text-rose-300'
                  }`}
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Navigation: Either Search Results, Root Channel Cards, OR Drilled-In Channel/Sub-channel View */}
      {trimmedQuery ? (
        renderEpisodesGrid(
          visibleEpisodes,
          isEn ? `Search results for "${search.trim()}"` : `نتایج جستجو برای «${search.trim()}»`
        )
      ) : !activeCategory ? (
        <div className="space-y-8">
          {rootCategories.length > 0 ? (
            renderChannelCards(
              rootCategories,
              channelsHeading || (isEn ? 'Podcast Channels' : 'کانال‌های پادکست')
            )
          ) : (
            renderEpisodesGrid(
              visibleEpisodes,
              isEn ? 'All Episodes' : 'همه اپیزودها'
            )
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Breadcrumb + Back Navigation */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setActiveCatId(null)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-semibold transition cursor-pointer ${
                isLightMode
                  ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-100'
                  : 'bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10'
              }`}
            >
              <BackIcon className="w-3.5 h-3.5" />
              <span>{isEn ? 'All Channels' : 'همه کانال‌ها'}</span>
            </button>

            {breadcrumbTrail.map((crumb, idx) => {
              const isLast = idx === breadcrumbTrail.length - 1;
              return (
                <React.Fragment key={crumb.id}>
                  <ForwardChevron className={`w-3.5 h-3.5 ${mutedCls}`} />
                  <button
                    type="button"
                    disabled={isLast}
                    onClick={() => setActiveCatId(crumb.id)}
                    className={`px-2.5 py-1 rounded-full transition ${
                      isLast
                        ? 'font-bold text-rose-500 cursor-default'
                        : `${mutedCls} hover:text-current cursor-pointer`
                    }`}
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              );
            })}
          </div>

          {/* Active Channel Header Banner */}
          {(() => {
            const branchEpisodes = getBranchEpisodes(activeCategory.id);
            const activeEpCount = branchEpisodes.length;
            const activeEpBadge = activeEpCount.toLocaleString(isEn ? 'en-US' : 'fa-IR');
            const activeEpTitle = `${activeEpBadge} ${
              isEn ? (activeEpCount === 1 ? 'episode' : 'episodes') : 'اپیزود'
            }`;
            const totalDurationSec = branchEpisodes.reduce((sum, ep) => {
              const epDur =
                currentEpisode?.id === ep.id && duration > 0
                  ? Math.max(ep.durationSeconds || 0, duration)
                  : ep.durationSeconds || 0;
              return sum + epDur;
            }, 0);
            const totalPlays = branchEpisodes.reduce((sum, ep) => sum + (ep.playsCount || 0), 0);
            const totalLikes = branchEpisodes.reduce(
              (sum, ep) => sum + (likeCountOverride[ep.id] ?? ep.likesCount ?? 0),
              0
            );
            const latestCreatedAt = branchEpisodes.reduce<string | null>((latest, ep) => {
              if (!ep.createdAt) return latest;
              if (!latest || ep.createdAt > latest) return ep.createdAt;
              return latest;
            }, null);

            const metaItems: string[] = [];
            if (activeCategory.ownerDepartment) metaItems.push(activeCategory.ownerDepartment);
            if (directChildCategories.length > 0) {
              metaItems.push(
                `${directChildCategories.length.toLocaleString(isEn ? 'en-US' : 'fa-IR')} ${
                  isEn
                    ? directChildCategories.length === 1
                      ? 'sub-channel'
                      : 'sub-channels'
                    : 'زیرکانال'
                }`
              );
            }
            if (latestCreatedAt) {
              metaItems.push(
                `${isEn ? 'Updated' : 'آخرین اپیزود'} ${formatPersianDate(latestCreatedAt, isEn)}`
              );
            }

            const dividerCls = isLightMode ? 'border-slate-200/80' : 'border-white/10';
            const valueCls = isLightMode ? 'text-slate-900' : 'text-white';
            const channelStats = [
              {
                key: 'episodes',
                icon: ListMusic,
                label: isEn ? 'Episodes' : 'کل اپیزودها',
                value: activeEpBadge,
              },
              {
                key: 'duration',
                icon: Clock,
                label: isEn ? 'Total time' : 'مجموع زمان',
                value: formatTotalDurationCompact(totalDurationSec, isEn),
              },
              {
                key: 'plays',
                icon: Headphones,
                label: isEn ? 'Plays' : 'کل پخش‌ها',
                value: totalPlays.toLocaleString(isEn ? 'en-US' : 'fa-IR'),
              },
              {
                key: 'likes',
                icon: Heart,
                label: isEn ? 'Likes' : 'مجموع پسند',
                value: totalLikes.toLocaleString(isEn ? 'en-US' : 'fa-IR'),
              },
            ];

            return (
              <div
                className={`relative overflow-hidden rounded-3xl border p-5 sm:p-6 ${
                  isLightMode
                    ? 'bg-gradient-to-b from-white to-slate-50/90 border-slate-200'
                    : 'bg-white/[0.03] border-white/10'
                }`}
              >
                {/* Calm ambient wash behind the trailing summary column — intentionally distinct from the hero diagonal slash */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute -top-20 end-[-3rem] w-64 h-64 rounded-full blur-3xl ${
                    isLightMode ? 'bg-slate-200/55' : 'bg-sky-500/[0.06]'
                  }`}
                />
                <div
                  aria-hidden="true"
                  className={`pointer-events-none hidden lg:block absolute inset-y-0 end-0 w-[34%] xl:w-[32%] ${
                    isLightMode
                      ? isRtl
                        ? 'bg-gradient-to-r from-slate-100/80 via-slate-50/40 to-transparent'
                        : 'bg-gradient-to-l from-slate-100/80 via-slate-50/40 to-transparent'
                      : isRtl
                      ? 'bg-gradient-to-r from-white/[0.045] via-white/[0.015] to-transparent'
                      : 'bg-gradient-to-l from-white/[0.045] via-white/[0.015] to-transparent'
                  }`}
                />

                <div className="relative flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-6">
                  {/* Channel Identity */}
                  <div className="flex-1 min-w-0 flex flex-col sm:flex-row items-center sm:items-start gap-5">
                    <PodcastChannelCoverStack
                      src={activeCategory.coverUrl}
                      title={activeCategory.name}
                      categoryName={activeCategory.name}
                      isLightMode={isLightMode}
                      variant="banner"
                      badgeLabel={activeEpBadge}
                      badgeTitle={activeEpTitle}
                    />
                    <div className="flex-1 min-w-0 text-center sm:text-start space-y-1.5">
                      <h2 className="text-xl sm:text-2xl font-extrabold leading-snug">
                        {activeCategory.name}
                      </h2>
                      {metaItems.length > 0 && (
                        <div className={`text-xs flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-1 ${mutedCls}`}>
                          {metaItems.map((item, idx) => (
                            <React.Fragment key={idx}>
                              {idx > 0 && <span aria-hidden="true">·</span>}
                              <span>{item}</span>
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                      {activeCategory.description && (
                        <p className={`text-xs sm:text-sm leading-relaxed max-w-2xl ${mutedCls}`}>
                          {activeCategory.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Minimal Architectural Channel Summary */}
                  <div
                    className={`shrink-0 pt-4 lg:pt-0 lg:ps-6 border-t lg:border-t-0 lg:border-s ${dividerCls} lg:w-[272px] xl:w-[304px]`}
                  >
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-x-5 gap-y-3.5">
                      {channelStats.map(({ key, icon: StatIcon, label, value }) => (
                        <div key={key} className="min-w-0 text-center sm:text-start">
                          <div className={`text-[11px] font-medium flex items-center justify-center sm:justify-start gap-1.5 ${mutedCls}`}>
                            <StatIcon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                            <span className="truncate">{label}</span>
                          </div>
                          <div className={`text-base sm:text-lg font-extrabold tabular-nums tracking-tight mt-0.5 truncate ${valueCls}`}>
                            {value}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Per-Channel Featured Episode Spotlight */}
          {channelFeaturedEpisode && (() => {
            const chHero = channelFeaturedEpisode;
            const chHeroActive = currentEpisode?.id === chHero.id;
            const chHeroDur = chHeroActive && duration > 0 ? duration : chHero.durationSeconds || 0;
            const chHeroTime = chHeroActive ? currentTime : 0;
            const chQueueLabel = getPodcastCategoryBreadcrumb(activeCategory.id, categories) || activeCategory.name;
            const chBranchEps = getBranchEpisodes(activeCategory.id);
            return (
              <div
                className={`relative rounded-[28px] border overflow-hidden p-5 sm:p-6 shadow-xl ${
                  isLightMode
                    ? 'bg-gradient-to-l from-sky-50/90 via-white to-rose-50/60 border-sky-200/80'
                    : 'bg-[#121928] border-sky-500/25'
                }`}
              >
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                  {chHero.coverUrl ? (
                    <img
                      src={chHero.coverUrl}
                      alt=""
                      aria-hidden="true"
                      className="w-full h-full object-cover opacity-15 blur-3xl scale-125"
                    />
                  ) : (
                    <div className="absolute -top-16 start-10 w-64 h-64 rounded-full bg-sky-500/20 blur-3xl" />
                  )}
                  <div
                    className={`absolute inset-0 ${
                      isLightMode
                        ? 'bg-gradient-to-l from-white/88 via-white/82 to-white/70'
                        : 'bg-gradient-to-l from-[#121928]/90 via-[#121928]/80 to-[#121928]/65'
                    }`}
                  />
                </div>

                <FeaturedHeroDiagonalPanel
                  idSuffix={`ch-${activeCategory.id}`}
                  variant="sky"
                  episode={chHero}
                  effectiveDuration={chHeroDur}
                  isPlaying={chHeroActive && isPlaying}
                  isLightMode={isLightMode}
                  isEn={isEn}
                  isRtl={isRtl}
                />

                <div className="relative flex flex-col md:flex-row items-center gap-5 sm:gap-6 lg:pe-[33%] xl:pe-[30%]">
                  <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-3xl overflow-hidden shadow-2xl shrink-0">
                    <PodcastCoverArt
                      src={chHero.coverUrl}
                      title={chHero.title}
                      categoryName={chHero.categoryName}
                      className="w-full h-full"
                      roundedClass="rounded-3xl"
                      iconClassName="w-12 h-12"
                    />
                  </div>

                  <div className="flex-1 min-w-0 w-full space-y-3 text-center md:text-start">
                    <div className="text-xs font-semibold text-sky-500 flex flex-wrap items-center justify-center md:justify-start gap-1.5">
                      <Star className="w-3.5 h-3.5 fill-current" />
                      <span>
                        {isEn
                          ? `Featured in ${activeCategory.name}`
                          : `اپیزود برگزیده «${activeCategory.name}»`}
                      </span>
                      {chHero.hostName && (
                        <>
                          <span className={mutedCls} aria-hidden="true">·</span>
                          <span className={`font-normal ${mutedCls}`}>{chHero.hostName}</span>
                        </>
                      )}
                    </div>

                    <h3 className="text-lg sm:text-2xl font-extrabold leading-snug">{chHero.title}</h3>

                    {chHero.description && (
                      <p className={`text-xs sm:text-sm leading-relaxed line-clamp-2 max-w-2xl ${mutedCls}`}>
                        {chHero.description}
                      </p>
                    )}

                    <div className="space-y-1 max-w-xl mx-auto md:mx-0" dir="ltr">
                      <OneUiWavyScrubber
                        currentTime={chHeroTime}
                        duration={chHeroDur}
                        isPlaying={chHeroActive && isPlaying}
                        onSeek={(sec) => {
                          if (chHeroActive) seekTo(sec);
                          else playEpisode(chHero, chBranchEps, false, chQueueLabel);
                        }}
                        isLightMode={isLightMode}
                        variant="full"
                      />
                      <div className={`flex justify-between text-[11px] font-mono tabular-nums ${mutedCls}`}>
                        <span>{formatAudioTime(chHeroTime)}</span>
                        <span>{formatAudioTime(chHeroDur)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          chHeroActive
                            ? togglePlay()
                            : playEpisode(chHero, chBranchEps, false, chQueueLabel)
                        }
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-sky-600 to-indigo-600 hover:brightness-110 text-white text-xs sm:text-sm font-bold shadow-lg shadow-sky-600/25 transition cursor-pointer"
                      >
                        {chHeroActive && isPlaying ? (
                          <>
                            <Pause className="w-4 h-4 fill-current" />
                            <span>{isEn ? 'Pause' : 'توقف پخش'}</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4 fill-current" />
                            <span>{isEn ? 'Play Featured' : 'پخش برگزیده'}</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => playEpisode(chHero, chBranchEps, true, chQueueLabel)}
                        className={`px-4 py-2.5 rounded-full border text-xs font-semibold transition cursor-pointer ${
                          isLightMode
                            ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                            : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
                        }`}
                      >
                        {isEn ? 'Full Player' : 'پلیر تمام‌صفحه'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportTarget(chHero)}
                        title={isEn ? 'Report episode' : 'گزارش مشکل یا تخلف اپیزود'}
                        aria-label={isEn ? `Report ${chHero.title}` : `گزارش اپیزود ${chHero.title}`}
                        className={`p-2.5 rounded-full border transition cursor-pointer ${
                          isLightMode
                            ? 'bg-white/90 hover:bg-rose-50 border-slate-200 hover:border-rose-300 text-slate-500 hover:text-rose-600'
                            : 'bg-white/5 hover:bg-rose-500/15 border-white/15 hover:border-rose-400/40 text-zinc-300 hover:text-rose-300'
                        }`}
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Nested Sub-channels single-row compact carousel inside active channel */}
          {directChildCategories.length > 0 && (
            <PodcastSubchannelsCarousel
              categories={directChildCategories}
              title={isEn ? 'Sub-channels & Categories' : 'زیرکانال‌ها و دسته‌بندی‌ها'}
              resetKey={activeCategory.id}
              isLightMode={isLightMode}
              isEn={isEn}
              isRtl={isRtl}
              countDirectChildren={countDirectChildren}
              countBranchEpisodes={countBranchEpisodes}
              onSelectCategory={(catId) => {
                setActiveCatId(catId);
                setSearch('');
                if (onExternalSearchChange) onExternalSearchChange('');
              }}
            />
          )}

          {/* Episodes inside this channel / sub-category as vertical playlist */}
          {renderEpisodesPlaylist(
            visibleEpisodes,
            isEn ? `Episodes in ${activeCategory.name}` : `لیست پخش «${activeCategory.name}»`,
            activeCategory
          )}
        </div>
      )}

      <ReportPodcastModal
        open={Boolean(reportTarget)}
        episodeId={reportTarget?.id || ''}
        episodeTitle={reportTarget?.title || ''}
        isEn={isEn}
        isRtl={isRtl}
        isLightMode={isLightMode}
        onClose={() => setReportTarget(null)}
        onSubmitted={() =>
          onNotify?.(
            'success',
            isEn
              ? 'Your podcast report was submitted for review.'
              : 'گزارش پادکست با موفقیت ثبت و برای بررسی ارسال شد.'
          )
        }
      />
    </div>
  );
};
