import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  PodcastEpisodeDto,
  clearPodcastEpisodeProgress,
  fetchPublicPodcastEpisodes,
  getPodcastEpisodeProgress,
  getStoredLikedPodcastIds,
  getStoredPodcastPlaybackPrefs,
  getStoredPodcastVolume,
  savePodcastEpisodeProgress,
  setStoredLikedPodcastIds,
  setStoredPodcastPlaybackPrefs,
  setStoredPodcastVolume,
  trackPodcastLike,
  trackPodcastListen,
  trackPodcastPlay,
  trackPodcastShare,
} from '../../services/podcastApi';

export type PodcastRepeatMode = 'off' | 'one' | 'all';

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildShuffleOrder(list: PodcastEpisodeDto[], currentId?: string | null): string[] {
  const ids = list.map((ep) => ep.id);
  if (!currentId || !ids.includes(currentId)) {
    return fisherYatesShuffle(ids);
  }
  const rest = ids.filter((id) => id !== currentId);
  return [currentId, ...fisherYatesShuffle(rest)];
}

function syncShuffleOrder(
  prevOrder: string[],
  list: PodcastEpisodeDto[],
  currentId?: string | null
): string[] {
  const validSet = new Set(list.map((ep) => ep.id));
  const kept = prevOrder.filter((id) => validSet.has(id));
  const keptSet = new Set(kept);
  const added = list.map((ep) => ep.id).filter((id) => !keptSet.has(id));
  if (kept.length === 0) {
    return buildShuffleOrder(list, currentId);
  }
  if (added.length === 0 && kept.length === prevOrder.length) {
    return prevOrder;
  }
  return [...kept, ...fisherYatesShuffle(added)];
}

interface PodcastPlayerContextValue {
  currentEpisode: PodcastEpisodeDto | null;
  queue: PodcastEpisodeDto[];
  queueLabel: string;
  isPlaying: boolean;
  isBuffering: boolean;
  isExpanded: boolean;
  isMinimized: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  volume: number;
  isMuted: boolean;
  repeatMode: PodcastRepeatMode;
  isShuffled: boolean;
  canPlayNext: boolean;
  likedIds: Record<string, boolean>;
  syncLikedIds: (ids: string[]) => void;
  playEpisode: (
    episode: PodcastEpisodeDto,
    nextQueue?: PodcastEpisodeDto[],
    expand?: boolean,
    nextQueueLabel?: string
  ) => void;
  togglePlay: () => void;
  seekTo: (seconds: number) => void;
  skipBy: (deltaSeconds: number) => void;
  playNext: () => void;
  playPrev: () => void;
  cycleRepeatMode: () => void;
  toggleShuffle: () => void;
  setPlaybackRate: (rate: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  setExpanded: (expanded: boolean) => void;
  minimizePlayer: () => void;
  restorePlayer: () => void;
  closePlayer: () => void;
  likeCurrentEpisode: () => Promise<boolean>;
  shareCurrentEpisode: () => Promise<string | null>;
}

const PodcastPlayerContext = createContext<PodcastPlayerContextValue | null>(null);

export const PodcastPlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentEpisode, setCurrentEpisode] = useState<PodcastEpisodeDto | null>(null);
  const [queue, setQueue] = useState<PodcastEpisodeDto[]>([]);
  const [queueLabel, setQueueLabel] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const wasExpandedBeforeMinimizeRef = useRef(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRateState] = useState(
    () => getStoredPodcastPlaybackPrefs().playbackRate
  );
  const [volume, setVolumeState] = useState(() => getStoredPodcastVolume().volume);
  const [isMuted, setIsMuted] = useState(() => getStoredPodcastVolume().isMuted);
  const [repeatMode, setRepeatMode] = useState<PodcastRepeatMode>(
    () => getStoredPodcastPlaybackPrefs().repeatMode
  );
  const [isShuffled, setIsShuffled] = useState(
    () => getStoredPodcastPlaybackPrefs().isShuffled
  );
  const [shuffleOrder, setShuffleOrder] = useState<string[]>([]);
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>(() => getStoredLikedPodcastIds());

  const syncLikedIds = useCallback((ids: string[]) => {
    if (!Array.isArray(ids) || ids.length === 0) return;
    setLikedIds((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const id of ids) {
        if (id && !next[id]) {
          next[id] = true;
          changed = true;
        }
      }
      if (changed) setStoredLikedPodcastIds(next);
      return changed ? next : prev;
    });
  }, []);

  const playTrackedIdRef = useRef<string | null>(null);
  const listenAccumRef = useRef<{ id: string | null; lastWall: number; pending: number }>({
    id: null,
    lastWall: 0,
    pending: 0,
  });

  const flushListen = useCallback((useBeacon = false) => {
    const acc = listenAccumRef.current;
    if (acc.id && acc.pending >= 1) {
      const toSend = Math.min(120, Math.round(acc.pending));
      acc.pending = 0;
      trackPodcastListen(acc.id, toSend, useBeacon);
    }
  }, []);

  const queueReqRef = useRef(0);
  const pendingResumeRef = useRef<{ episodeId: string; seconds: number } | null>(null);
  const lastProgressSaveRef = useRef(0);
  const latestEpisodeRef = useRef<PodcastEpisodeDto | null>(null);
  const latestDurationRef = useRef(0);

  useEffect(() => {
    latestEpisodeRef.current = currentEpisode;
  }, [currentEpisode]);

  useEffect(() => {
    latestDurationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [isMuted, volume]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    setStoredPodcastPlaybackPrefs({ playbackRate, repeatMode, isShuffled });
  }, [playbackRate, repeatMode, isShuffled]);

  const persistEpisodeProgress = useCallback(
    (episode: PodcastEpisodeDto | null, timeSec: number, durSec: number, force = false) => {
      if (!episode) return;
      if (pendingResumeRef.current?.episodeId === episode.id) return;
      const now = Date.now();
      if (!force && now - lastProgressSaveRef.current < 2000) return;
      lastProgressSaveRef.current = now;
      const resolvedDur =
        Number.isFinite(durSec) && durSec > 0 ? durSec : episode.durationSeconds || 0;
      if (timeSec < 2) {
        if (force) clearPodcastEpisodeProgress(episode.id);
        return;
      }
      savePodcastEpisodeProgress(episode.id, timeSec, resolvedDur);
    },
    []
  );

  const applyPendingResume = useCallback((el: HTMLAudioElement) => {
    const pending = pendingResumeRef.current;
    const ep = latestEpisodeRef.current;
    if (!pending || !ep || pending.episodeId !== ep.id) return;
    const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : ep.durationSeconds || 0;
    const target =
      d > 0 ? Math.max(0, Math.min(Math.max(0, d - 2), pending.seconds)) : pending.seconds;
    pendingResumeRef.current = null;
    if (target >= 2) {
      try {
        el.currentTime = target;
        setCurrentTime(target);
      } catch {
        // Re-arm once if the browser rejected seeking before data buffered
        pendingResumeRef.current = pending;
      }
    } else {
      setCurrentTime(0);
    }
  }, []);

  const playEpisode = useCallback(
    (
      episode: PodcastEpisodeDto,
      nextQueue?: PodcastEpisodeDto[],
      expand = false,
      nextQueueLabel?: string
    ) => {
      if (!episode.streamUrl) return;
      try {
        window.dispatchEvent(new Event('vg-stop-live-audio'));
      } catch {}
      flushListen(false);
      const label = (nextQueueLabel ?? episode.categoryName ?? '').trim();
      if (Array.isArray(nextQueue) && nextQueue.length > 0) {
        queueReqRef.current += 1;
        setQueue(nextQueue);
        setQueueLabel(label);
        if (isShuffled) {
          setShuffleOrder((prev) => {
            const isSameQueue =
              prev.length === nextQueue.length &&
              nextQueue.every((item) => prev.includes(item.id));
            return isSameQueue ? prev : buildShuffleOrder(nextQueue, episode.id);
          });
        }
      } else {
        setQueue((prev) => {
          const merged = prev.some((q) => q.id === episode.id) ? prev : [episode, ...prev];
          if (isShuffled) {
            setShuffleOrder((ord) => syncShuffleOrder(ord, merged, episode.id));
          }
          return merged;
        });
        if (label) setQueueLabel(label);
        // Automatically load the full episode list for this episode's channel/sub-category
        const reqId = ++queueReqRef.current;
        fetchPublicPodcastEpisodes({
          categoryId: episode.categoryId || undefined,
          sort: 'newest',
        })
          .then((res) => {
            if (queueReqRef.current !== reqId) return;
            const list = res.episodes || [];
            if (list.length > 0) {
              const hasCurrent = list.some((x) => x.id === episode.id);
              const resolvedList = hasCurrent ? list : [episode, ...list];
              setQueue(resolvedList);
              if (isShuffled) {
                setShuffleOrder((ord) => syncShuffleOrder(ord, resolvedList, episode.id));
              }
              if (label) setQueueLabel(label);
            }
          })
          .catch(() => {});
      }

      const audio = audioRef.current;
      if (currentEpisode?.id === episode.id && audio) {
        if (expand) {
          setIsMinimized(false);
          wasExpandedBeforeMinimizeRef.current = false;
          setIsExpanded(true);
        }
        if (audio.paused) {
          audio.play().catch(() => {});
        }
        return;
      }

      if (currentEpisode && currentEpisode.id !== episode.id && audio) {
        persistEpisodeProgress(
          currentEpisode,
          audio.currentTime,
          Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration,
          true
        );
      }

      const saved = getPodcastEpisodeProgress(episode.id);
      const knownDur = episode.durationSeconds || 0;
      const shouldResume =
        Boolean(saved) &&
        saved!.currentTime >= 2 &&
        saved!.percent < 96 &&
        (!knownDur || saved!.currentTime < knownDur - 2);
      const resumeSeconds = shouldResume ? saved!.currentTime : 0;

      pendingResumeRef.current = shouldResume
        ? { episodeId: episode.id, seconds: resumeSeconds }
        : null;
      lastProgressSaveRef.current = 0;

      playTrackedIdRef.current = null;
      listenAccumRef.current = { id: episode.id, lastWall: Date.now(), pending: 0 };
      latestEpisodeRef.current = episode;
      latestDurationRef.current = knownDur;
      setCurrentEpisode(episode);
      setCurrentTime(resumeSeconds);
      setDuration(knownDur);
      if (expand) {
        setIsMinimized(false);
        wasExpandedBeforeMinimizeRef.current = false;
        setIsExpanded(true);
      }

      if (audio) {
        audio.src = episode.streamUrl;
        audio.playbackRate = playbackRate;
        audio.volume = isMuted ? 0 : volume;
        audio.play().catch(() => {});
      }
    },
    [currentEpisode, duration, flushListen, isMuted, isShuffled, persistEpisodeProgress, playbackRate, volume]
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentEpisode) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [currentEpisode]);

  const seekTo = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const max = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
    const target = Math.max(0, max > 0 ? Math.min(max, seconds) : seconds);
    pendingResumeRef.current = null;
    audio.currentTime = target;
    setCurrentTime(target);
    listenAccumRef.current.lastWall = Date.now();
    if (latestEpisodeRef.current) {
      persistEpisodeProgress(latestEpisodeRef.current, target, max, true);
    }
  }, [duration, persistEpisodeProgress]);

  const skipBy = useCallback(
    (deltaSeconds: number) => {
      seekTo(currentTime + deltaSeconds);
    },
    [currentTime, seekTo]
  );

  const getActiveOrderIds = useCallback((): string[] => {
    if (!isShuffled) return queue.map((ep) => ep.id);
    const valid = syncShuffleOrder(shuffleOrder, queue, currentEpisode?.id);
    return valid;
  }, [currentEpisode?.id, isShuffled, queue, shuffleOrder]);

  const activeOrderIds = getActiveOrderIds();
  const currentOrderIndex = currentEpisode ? activeOrderIds.indexOf(currentEpisode.id) : -1;
  const canPlayNext =
    Boolean(currentEpisode) &&
    queue.length > 1 &&
    (repeatMode === 'all' || (currentOrderIndex >= 0 && currentOrderIndex < activeOrderIds.length - 1));

  const restartCurrentEpisode = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentEpisode) return;
    pendingResumeRef.current = null;
    audio.currentTime = 0;
    setCurrentTime(0);
    listenAccumRef.current.lastWall = Date.now();
    audio.play().catch(() => {});
  }, [currentEpisode]);

  const playNext = useCallback(() => {
    if (!currentEpisode || queue.length === 0) return;
    const order = getActiveOrderIds();
    if (order.length === 0) return;
    const idx = order.indexOf(currentEpisode.id);
    let targetId: string | undefined;
    if (idx >= 0 && idx < order.length - 1) {
      targetId = order[idx + 1];
    } else if (repeatMode === 'all') {
      targetId = order[0];
    }
    if (!targetId) return;
    if (targetId === currentEpisode.id) {
      restartCurrentEpisode();
      return;
    }
    const next = queue.find((ep) => ep.id === targetId);
    if (next) {
      playEpisode(next, queue, isExpanded, queueLabel);
    }
  }, [currentEpisode, getActiveOrderIds, isExpanded, playEpisode, queue, queueLabel, repeatMode, restartCurrentEpisode]);

  const playPrev = useCallback(() => {
    if (!currentEpisode) return;
    if (currentTime > 5) {
      seekTo(0);
      return;
    }
    const order = getActiveOrderIds();
    const idx = order.indexOf(currentEpisode.id);
    let targetId: string | undefined;
    if (idx > 0) {
      targetId = order[idx - 1];
    } else if (repeatMode === 'all' && order.length > 1) {
      targetId = order[order.length - 1];
    }
    if (targetId && targetId !== currentEpisode.id) {
      const prev = queue.find((ep) => ep.id === targetId);
      if (prev) {
        playEpisode(prev, queue, isExpanded, queueLabel);
        return;
      }
    }
    seekTo(0);
  }, [currentEpisode, currentTime, getActiveOrderIds, isExpanded, playEpisode, queue, queueLabel, repeatMode, seekTo]);

  // Exact cycle requested by user: off -> repeat single episode -> repeat entire playlist -> off
  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'one' : prev === 'one' ? 'all' : 'off'));
  }, []);

  const toggleShuffle = useCallback(() => {
    setIsShuffled((prev) => {
      const next = !prev;
      if (next) {
        setShuffleOrder(buildShuffleOrder(queue, currentEpisode?.id));
      } else {
        setShuffleOrder([]);
      }
      return next;
    });
  }, [currentEpisode?.id, queue]);

  const handleEpisodeEnded = useCallback(() => {
    if (!currentEpisode) {
      setIsPlaying(false);
      return;
    }
    if (repeatMode === 'one') {
      restartCurrentEpisode();
      return;
    }
    const order = getActiveOrderIds();
    const idx = order.indexOf(currentEpisode.id);
    if (idx >= 0 && idx < order.length - 1) {
      const next = queue.find((ep) => ep.id === order[idx + 1]);
      if (next) {
        playEpisode(next, queue, isExpanded, queueLabel);
        return;
      }
    } else if (repeatMode === 'all' && order.length > 0) {
      const firstId = order[0];
      if (firstId === currentEpisode.id) {
        restartCurrentEpisode();
        return;
      }
      const first = queue.find((ep) => ep.id === firstId);
      if (first) {
        playEpisode(first, queue, isExpanded, queueLabel);
        return;
      }
    }
    setIsPlaying(false);
  }, [currentEpisode, getActiveOrderIds, isExpanded, playEpisode, queue, queueLabel, repeatMode, restartCurrentEpisode]);

  const setPlaybackRate = useCallback((rate: number) => {
    const clamped = Math.min(2.5, Math.max(0.5, rate));
    setPlaybackRateState(clamped);
    if (audioRef.current) audioRef.current.playbackRate = clamped;
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.min(1, Math.max(0, vol));
    const nextMuted = clamped === 0;
    setVolumeState(clamped);
    setIsMuted(nextMuted);
    setStoredPodcastVolume(clamped, nextMuted);
    if (audioRef.current) audioRef.current.volume = clamped;
  }, []);

  const toggleMute = useCallback(() => {
    const nextMuted = !isMuted;
    const nextVolume = !nextMuted && volume === 0 ? 0.8 : volume;
    setIsMuted(nextMuted);
    if (nextVolume !== volume) setVolumeState(nextVolume);
    setStoredPodcastVolume(nextVolume, nextMuted);
    if (audioRef.current) audioRef.current.volume = nextMuted ? 0 : nextVolume;
  }, [isMuted, volume]);

  const handleSetExpanded = useCallback((expanded: boolean) => {
    if (expanded) {
      setIsMinimized(false);
      wasExpandedBeforeMinimizeRef.current = false;
    }
    setIsExpanded(expanded);
  }, []);

  const minimizePlayer = useCallback(() => {
    wasExpandedBeforeMinimizeRef.current = isExpanded;
    setIsExpanded(false);
    setIsMinimized(true);
  }, [isExpanded]);

  const restorePlayer = useCallback(() => {
    setIsMinimized(false);
    setIsExpanded(wasExpandedBeforeMinimizeRef.current);
  }, []);

  const closePlayer = useCallback(() => {
    flushListen(true);
    const audio = audioRef.current;
    if (currentEpisode && audio) {
      const cur = Number.isFinite(audio.currentTime) && audio.currentTime > 0 ? audio.currentTime : currentTime;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
      persistEpisodeProgress(currentEpisode, cur, dur, true);
    }
    pendingResumeRef.current = null;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setIsPlaying(false);
    setIsExpanded(false);
    setIsMinimized(false);
    wasExpandedBeforeMinimizeRef.current = false;
    setCurrentEpisode(null);
    setCurrentTime(0);
    setDuration(0);
  }, [currentEpisode, currentTime, duration, flushListen, persistEpisodeProgress]);

  const likeCurrentEpisode = useCallback(async (): Promise<boolean> => {
    if (!currentEpisode) return false;
    const epId = currentEpisode.id;
    const wasLiked = Boolean(likedIds[epId]);
    const nextLiked = !wasLiked;

    // Optimistic update
    setLikedIds((prev) => {
      const next = { ...prev };
      if (nextLiked) next[epId] = true;
      else delete next[epId];
      setStoredLikedPodcastIds(next);
      return next;
    });
    setCurrentEpisode((prev) =>
      prev && prev.id === epId
        ? { ...prev, likesCount: Math.max(0, (prev.likesCount || 0) + (nextLiked ? 1 : -1)) }
        : prev
    );
    setQueue((prev) =>
      prev.map((ep) =>
        ep.id === epId
          ? { ...ep, likesCount: Math.max(0, (ep.likesCount || 0) + (nextLiked ? 1 : -1)) }
          : ep
      )
    );

    const res = await trackPodcastLike(epId, nextLiked ? 'like' : 'unlike');
    if (typeof res?.likesCount === 'number' || typeof res?.liked === 'boolean') {
      const finalLiked = typeof res.liked === 'boolean' ? res.liked : nextLiked;
      setLikedIds((prev) => {
        const next = { ...prev };
        if (finalLiked) next[epId] = true;
        else delete next[epId];
        setStoredLikedPodcastIds(next);
        return next;
      });
      if (typeof res.likesCount === 'number') {
        const count = res.likesCount;
        setCurrentEpisode((prev) => (prev && prev.id === epId ? { ...prev, likesCount: count } : prev));
        setQueue((prev) => prev.map((ep) => (ep.id === epId ? { ...ep, likesCount: count } : ep)));
      }
      return finalLiked;
    }
    return nextLiked;
  }, [currentEpisode, likedIds]);

  const shareCurrentEpisode = useCallback(async (): Promise<string | null> => {
    if (!currentEpisode) return null;
    const shareUrl = `${window.location.origin}/?podcast=${encodeURIComponent(currentEpisode.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {}
    const res = await trackPodcastShare(currentEpisode.id).catch(() => ({} as { sharesCount?: number }));
    if (typeof res?.sharesCount === 'number') {
      setCurrentEpisode((prev) =>
        prev && prev.id === currentEpisode.id ? { ...prev, sharesCount: res.sharesCount! } : prev
      );
    }
    return shareUrl;
  }, [currentEpisode]);

  // OS Media Session controls (lock screen, media keys)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !currentEpisode) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentEpisode.title,
        artist: currentEpisode.hostName || currentEpisode.categoryName || 'Podcast',
        album: currentEpisode.categoryName || '',
        artwork: currentEpisode.coverUrl ? [{ src: currentEpisode.coverUrl }] : [],
      });
      navigator.mediaSession.setActionHandler('play', () => audioRef.current?.play().catch(() => {}));
      navigator.mediaSession.setActionHandler('pause', () => audioRef.current?.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => skipBy(-15));
      navigator.mediaSession.setActionHandler('seekforward', () => skipBy(30));
      navigator.mediaSession.setActionHandler('previoustrack', playPrev);
      navigator.mediaSession.setActionHandler('nexttrack', playNext);
    } catch {}
  }, [currentEpisode, playNext, playPrev, skipBy]);

  useEffect(() => {
    const handleUnload = () => {
      const ep = latestEpisodeRef.current;
      const audio = audioRef.current;
      if (ep && audio) {
        const dur =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : latestDurationRef.current;
        persistEpisodeProgress(ep, audio.currentTime, dur, true);
      }
      flushListen(true);
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
      handleUnload();
    };
  }, [flushListen, persistEpisodeProgress]);

  return (
    <PodcastPlayerContext.Provider
      value={{
        currentEpisode,
        queue,
        queueLabel,
        isPlaying,
        isBuffering,
        isExpanded,
        isMinimized,
        currentTime,
        duration,
        playbackRate,
        volume,
        isMuted,
        repeatMode,
        isShuffled,
        canPlayNext,
        likedIds,
        syncLikedIds,
        playEpisode,
        togglePlay,
        seekTo,
        skipBy,
        playNext,
        playPrev,
        cycleRepeatMode,
        toggleShuffle,
        setPlaybackRate,
        setVolume,
        toggleMute,
        setExpanded: handleSetExpanded,
        minimizePlayer,
        restorePlayer,
        closePlayer,
        likeCurrentEpisode,
        shareCurrentEpisode,
      }}
    >
      {children}
      <audio
        ref={audioRef}
        preload="metadata"
        className="hidden"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          const d = el.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          el.playbackRate = playbackRate;
          applyPendingResume(el);
        }}
        onWaiting={() => setIsBuffering(true)}
        onCanPlay={(e) => {
          setIsBuffering(false);
          applyPendingResume(e.currentTarget);
        }}
        onPlay={() => {
          setIsPlaying(true);
          setIsBuffering(false);
          listenAccumRef.current.lastWall = Date.now();
          if (currentEpisode && playTrackedIdRef.current !== currentEpisode.id) {
            playTrackedIdRef.current = currentEpisode.id;
            void trackPodcastPlay(currentEpisode.id).then((res) => {
              if (typeof res?.playsCount === 'number') {
                setCurrentEpisode((prev) =>
                  prev && prev.id === currentEpisode.id ? { ...prev, playsCount: res.playsCount! } : prev
                );
              }
            });
          }
        }}
        onPause={(e) => {
          setIsPlaying(false);
          flushListen(false);
          if (currentEpisode) {
            const el = e.currentTarget;
            const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
            persistEpisodeProgress(currentEpisode, el.currentTime, dur, true);
          }
        }}
        onSeeked={(e) => {
          listenAccumRef.current.lastWall = Date.now();
          if (currentEpisode) {
            const el = e.currentTarget;
            const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
            persistEpisodeProgress(currentEpisode, el.currentTime, dur, true);
          }
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const cur = el.currentTime;
          if (pendingResumeRef.current?.episodeId !== currentEpisode?.id) {
            setCurrentTime(cur);
          }
          if (!el.paused && currentEpisode) {
            const now = Date.now();
            const acc = listenAccumRef.current;
            if (acc.id !== currentEpisode.id) {
              acc.id = currentEpisode.id;
              acc.lastWall = now;
              acc.pending = 0;
            }
            const delta = Math.min(5, Math.max(0, (now - acc.lastWall) / 1000));
            acc.lastWall = now;
            acc.pending += delta;
            if (acc.pending >= 15) {
              flushListen(false);
            }
            const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
            persistEpisodeProgress(currentEpisode, cur, dur, false);
          }
        }}
        onEnded={() => {
          flushListen(false);
          if (currentEpisode) {
            clearPodcastEpisodeProgress(currentEpisode.id);
          }
          handleEpisodeEnded();
        }}
      />
    </PodcastPlayerContext.Provider>
  );
};

export function usePodcastPlayer(): PodcastPlayerContextValue {
  const ctx = useContext(PodcastPlayerContext);
  if (!ctx) {
    throw new Error('usePodcastPlayer must be used inside PodcastPlayerProvider');
  }
  return ctx;
}
