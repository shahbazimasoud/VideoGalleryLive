import { fetchPushVapidPublicKey } from '../services/galleryApi';
import {
  subscribeLiveReminderApi,
  unsubscribeLiveReminderApi,
} from '../services/liveApi';

const STORAGE_KEY = 'vg_live_reminders_v1';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getStoredLiveReminderIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function setStoredLiveReminderId(streamId: string, active: boolean): string[] {
  const set = new Set(getStoredLiveReminderIds());
  if (active) set.add(streamId);
  else set.delete(streamId);
  const next = Array.from(set).slice(-200);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export async function toggleLiveReminderWithWebPush(
  streamId: string,
  currentlyReminded: boolean,
  isEn: boolean
): Promise<{
  reminded: boolean;
  remindersCount?: number;
  mode: 'webpush' | 'local';
  message: string;
}> {
  if (currentlyReminded) {
    let remindersCount: number | undefined;
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/');
        const sub = await reg?.pushManager?.getSubscription?.();
        if (sub?.endpoint) {
          const res = await unsubscribeLiveReminderApi(streamId, sub.endpoint);
          remindersCount = res.remindersCount;
        }
      }
    } catch {}
    setStoredLiveReminderId(streamId, false);
    return {
      reminded: false,
      remindersCount,
      mode: 'webpush',
      message: isEn ? 'Reminder cancelled.' : 'یادآور این پخش زنده لغو شد.',
    };
  }

  // Request notification permission + Service Worker Web Push subscription
  const canNotify = typeof window !== 'undefined' && 'Notification' in window;
  if (!canNotify) {
    setStoredLiveReminderId(streamId, true);
    return {
      reminded: true,
      mode: 'local',
      message: isEn
        ? 'Reminder saved on this device (browser notifications are unavailable here).'
        : 'یادآور در این مرورگر ذخیره شد (اعلان مرورگر در این محیط پشتیبانی نمی‌شود).',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = 'denied';
    }
  }
  if (permission === 'denied') {
    throw new Error(
      isEn
        ? 'Browser notifications are blocked. Please enable notifications in your browser settings.'
        : 'اعلان‌های مرورگر مسدود است. لطفاً از تنظیمات مرورگر مجوز اعلان را فعال کنید.'
    );
  }

  try {
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      const swUrl = new URL('/sw.js', window.location.origin).href;
      const reg = await navigator.serviceWorker.register(swUrl, { scope: '/' });
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const publicKey = await fetchPushVapidPublicKey();
        const keyBytes = urlBase64ToUint8Array(publicKey);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes.buffer as ArrayBuffer,
        });
      }
      const res = await subscribeLiveReminderApi(streamId, sub.toJSON());
      setStoredLiveReminderId(streamId, true);
      return {
        reminded: true,
        remindersCount: res.remindersCount,
        mode: 'webpush',
        message: isEn
          ? 'Reminder active! You will receive a browser notification before it starts and when it goes live.'
          : 'یادآور فعال شد! پیش از شروع و لحظه آغاز پخش زنده، اعلان مرورگر دریافت می‌کنید.',
      };
    }
  } catch {
    // Graceful fallback to local reminder when SW/Push fails (e.g. non-HTTPS LAN)
  }

  setStoredLiveReminderId(streamId, true);
  return {
    reminded: true,
    mode: 'local',
    message: isEn
      ? 'Reminder saved! Keep this tab open to receive an alert when the broadcast starts.'
      : 'یادآور ذخیره شد! برای دریافت هشدار شروع پخش، این صفحه را باز نگه دارید.',
  };
}

export function formatLiveCountdown(
  targetIso: string | null | undefined,
  nowMs: number,
  isEn: boolean
): { label: string; isDue: boolean; diffMs: number } {
  if (!targetIso) {
    return { label: isEn ? 'Soon' : 'به‌زودی', isDue: false, diffMs: 0 };
  }
  const targetMs = Date.parse(targetIso);
  if (!Number.isFinite(targetMs)) {
    return { label: isEn ? 'Soon' : 'به‌زودی', isDue: false, diffMs: 0 };
  }
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return {
      label: isEn ? 'Starting anytime now' : 'لحظاتی دیگر آغاز می‌شود',
      isDue: true,
      diffMs: 0,
    };
  }
  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (days > 0) {
    return {
      label: isEn
        ? `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
        : `${days.toLocaleString('fa-IR')} روز و ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
      isDue: false,
      diffMs,
    };
  }
  return {
    label: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
    isDue: false,
    diffMs,
  };
}

export function formatScheduledDateTime(
  targetIso: string | null | undefined,
  isEn: boolean
): string {
  if (!targetIso) return '—';
  const d = new Date(targetIso);
  if (!Number.isFinite(d.getTime())) return '—';
  try {
    return d.toLocaleString(isEn ? 'en-US' : 'fa-IR', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}
