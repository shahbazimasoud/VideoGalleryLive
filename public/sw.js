self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'ویدیوی جدید منتشر شد',
    body: 'برای تماشا کلیک کنید.',
    url: '/',
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    tag: 'videogallery-new-video',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          ...payload,
          ...parsed,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon || '/favicon.svg',
    badge: payload.badge || '/favicon.svg',
    tag: payload.tag || 'videogallery-new-video',
    renotify: true,
    requireInteraction: false,
    dir: 'rtl',
    data: {
      url: payload.url || '/',
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          const resolved = new URL(targetUrl, self.location.origin);
          if (clientUrl.origin === resolved.origin && 'focus' in client) {
            return client.focus().then((focused) => {
              if (focused && 'navigate' in focused) {
                return focused.navigate(resolved.href);
              }
              return focused;
            });
          }
        } catch {
          // ignore URL parse issues
        }
      }
      if (self.clients.openWindow) {
        const resolved = new URL(targetUrl, self.location.origin);
        return self.clients.openWindow(resolved.href);
      }
      return undefined;
    })
  );
});
