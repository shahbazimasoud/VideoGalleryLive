import React, { useEffect, useRef } from 'react';
import {
  addStoredSeenVideoIds,
  fetchPublicGalleryBootstrap,
  fetchPublicVideos,
  getStoredFallbackCategoryIds,
  getStoredSeenVideoIds,
  getStoredSubscribedCategoryIds,
} from '../../services/galleryApi';
import { useLanguage } from '../../i18n';

const POLL_INTERVAL_MS = 12000;

async function hasActiveServiceWorkerRegistration(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) return false;
    const sub = await reg.pushManager?.getSubscription?.();
    return Boolean(sub);
  } catch {
    return false;
  }
}

export const CategoryNotificationWatcher: React.FC = () => {
  const { isEn } = useLanguage();
  const isEnRef = useRef(isEn);
  const categoryNameMapRef = useRef<Map<string, string>>(new Map());
  const inFlightRef = useRef(false);
  const lastCatFetchRef = useRef(0);

  useEffect(() => {
    isEnRef.current = isEn;
  }, [isEn]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;

    const refreshCategoryNames = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastCatFetchRef.current < 60000 && categoryNameMapRef.current.size > 0) {
        return;
      }
      lastCatFetchRef.current = now;
      try {
        const boot = await fetchPublicGalleryBootstrap();
        if (cancelled) return;
        const map = new Map<string, string>();
        for (const cat of boot.categories || []) {
          map.set(cat.id, cat.name);
        }
        categoryNameMapRef.current = map;
      } catch {
        // Keep existing cached names on transient errors
      }
    };

    const getWatchedCategoryIds = async (): Promise<string[]> => {
      const fallbackIds = getStoredFallbackCategoryIds();
      const subscribedIds = getStoredSubscribedCategoryIds();
      if (subscribedIds.length === 0) return fallbackIds;
      const hasPushSub = await hasActiveServiceWorkerRegistration();
      if (hasPushSub) {
        return fallbackIds;
      }
      return Array.from(new Set([...fallbackIds, ...subscribedIds]));
    };

    const checkForNewVideos = async (forceCatRefresh = false) => {
      if (cancelled || inFlightRef.current) return;
      if (!('Notification' in window) || Notification.permission !== 'granted') return;

      const watchedCatIds = await getWatchedCategoryIds();
      if (watchedCatIds.length === 0) return;

      inFlightRef.current = true;
      try {
        await refreshCategoryNames(forceCatRefresh);
        const seenList = getStoredSeenVideoIds();
        const seenSet = new Set(seenList);
        const isInitialUnseeded = seenSet.size === 0;
        const newlySeen: string[] = [];
        const queuedAlerts: { id: string; title: string; catName: string; thumb?: string | null }[] = [];

        for (const catId of watchedCatIds) {
          if (cancelled) break;
          try {
            const res = await fetchPublicVideos({
              categoryId: catId,
              sort: 'recent',
              limit: 30,
            });
            const items = res.videos || [];
            for (const vid of items) {
              if (!seenSet.has(vid.id)) {
                seenSet.add(vid.id);
                newlySeen.push(vid.id);
                if (!isInitialUnseeded) {
                  const catName =
                    categoryNameMapRef.current.get(catId) ||
                    vid.categoryName ||
                    (isEnRef.current ? 'Subscribed Channel' : 'کانال مشترک‌شده');
                  queuedAlerts.push({
                    id: vid.id,
                    title: vid.title,
                    catName,
                    thumb: vid.thumbnailUrl,
                  });
                }
              }
            }
          } catch {
            // Ignore transient polling failure for one category
          }
        }

        if (newlySeen.length > 0) {
          addStoredSeenVideoIds(newlySeen);
        }

        for (const alert of queuedAlerts) {
          const notifTitle = isEnRef.current
            ? `New video in ${alert.catName}`
            : `ویدیوی جدید در «${alert.catName}»`;
          try {
            const n = new Notification(notifTitle, {
              body: alert.title,
              icon: alert.thumb || '/favicon.svg',
              tag: `vg-video-${alert.id}`,
            });
            n.onclick = () => {
              try {
                window.focus();
                const target = new URL(window.location.origin + '/');
                target.searchParams.set('watch', alert.id);
                window.location.assign(target.toString());
              } catch {}
              n.close();
            };
          } catch {
            // Ignore restricted Notification constructor errors
          }
        }
      } finally {
        inFlightRef.current = false;
      }
    };

    const initialTimer = window.setTimeout(() => {
      void checkForNewVideos(true);
    }, 1500);

    const intervalId = window.setInterval(() => {
      void checkForNewVideos(false);
    }, POLL_INTERVAL_MS);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkForNewVideos(false);
      }
    };

    const onVideoPublished = () => {
      window.setTimeout(() => {
        void checkForNewVideos(true);
      }, 600);
    };

    const onSubsChanged = () => {
      void checkForNewVideos(true);
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'vg_notif_fallback_cats' || e.key === 'vg_subscribed_cats') {
        void checkForNewVideos(true);
      }
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('vg:video-published', onVideoPublished);
    window.addEventListener('vg:notif-subs-changed', onSubsChanged);
    window.addEventListener('storage', onStorage);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('vg:video-published', onVideoPublished);
      window.removeEventListener('vg:notif-subs-changed', onSubsChanged);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return null;
};
