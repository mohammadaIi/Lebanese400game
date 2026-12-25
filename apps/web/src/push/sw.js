/*
 * Lebanese 400 — the browser's push notifications (D53). Served at /sw.js.
 * It only shows a notification the game server sent while the game was not open
 * on screen, and opens the right page when the player clicks it. It caches nothing.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { body: event.data ? event.data.text() : '' };
  }
  const title = msg.title || 'Lebanese 400';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: msg.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      // one notification per thing: a newer one about the same thing replaces it
      tag: msg.tag || undefined,
      lang: msg.lang || undefined,
      dir: msg.lang === 'ar' ? 'rtl' : 'auto',
      data: { path: typeof msg.path === 'string' && msg.path.startsWith('/') ? msg.path : '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.path) || '/';
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of open) {
        if (new URL(c.url).origin !== self.location.origin) continue;
        // the game is open in a tab: go there and tell it which page to show
        await c.focus();
        c.postMessage({ type: 'l400:open', path });
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
