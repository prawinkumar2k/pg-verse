// Shows push notifications, and opens the app when one is tapped. It deliberately caches nothing.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data.json(); } catch { /* show the default text */ }
  e.waitUntil(self.registration.showNotification(data.title || 'PGVERSE', {
    body: data.body || 'You have a new notification', icon: '/icon-192.png',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
    const app = open.find((c) => new URL(c.url).pathname === '/app');
    return app ? app.focus() : self.clients.openWindow('/app');
  }));
});
