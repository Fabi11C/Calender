// Service Worker: macht die App installierbar und startbar ohne Netz.
// App-Dateien: zuerst Netz (immer aktuell), bei Funkloch aus dem Zwischenspeicher.
// API-Daten (/api/…) werden nie zwischengespeichert.
const CACHE = 'familienkalender-v12';
const SHELL = [
  '/', '/index.html', '/app.css', '/manifest.webmanifest',
  '/js/app.js', '/js/core.js', '/js/markets.js', '/js/parse.js', '/js/offline.js',
  '/js/views/start.js', '/js/views/family.js', '/js/views/calendar.js', '/js/views/lists.js', '/js/views/offers.js', '/js/views/household.js',
  '/icons/icon.svg', '/icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html'))),
  );
});
