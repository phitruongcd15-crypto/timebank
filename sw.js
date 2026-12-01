'use strict';
// Đổi V mỗi lần sửa giao diện để ép máy tải bản mới.
const V = 'timebank-v1';
const SHELL = ['./', 'index.html', 'logic.js', 'app.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // Ưu tiên mạng, rơi về cache khi ngoại tuyến.
  e.respondWith(fetch(req).then(res => {
    const copy = res.clone();
    caches.open(V).then(c => c.put(req, copy));
    return res;
  }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
});

self.addEventListener('push', e => {
  let d = { title: 'TimeBank', body: '' };
  try { d = e.data.json(); } catch (err) { /* không có payload */ }
  e.waitUntil(self.registration.showNotification(d.title || 'TimeBank', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag || 'timebank', data: { url: d.url || './' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) return c.focus(); }
    return self.clients.openWindow((e.notification.data && e.notification.data.url) || './');
  }));
});
