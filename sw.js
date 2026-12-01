const CACHE_NAME = 'mar3y-erp-v3.0.0';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './assets/logo.jpg',
  './css/erp-theme.css',
  './js/core/utils.js',
  './js/core/schema.js',
  './js/core/migration.js',
  './js/core/inventory.js',
  './js/core/partners.js',
  './js/core/production.js',
  './js/core/transactions.js',
  './js/core/finance.js',
  './js/core/alerts.js',
  './js/core/store.js',
  './js/core/ai-engine.js',
  './js/ui/components.js',
  './js/ui/shell.js',
  './js/ui/views-overview.js',
  './js/ui/views-production.js',
  './js/ui/views-finance.js',
  './js/ui/views-operations.js',
  './js/ui/views-system.js',
  './tests/erp.test.js'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com')) return;

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('./index.html')))
  );
});
