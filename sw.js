/* Service Worker — Arta Baki (PWA Offline-First) */
const CACHE_NAME = 'artabaki-v1.1.0-batch3-notifications';
const APP_SHELL = [
  './auth.js',
  './config.js',
  './categories.js',
  './money.js',
  './',
  './index.html',
  './manifest.json',
  './privasi.html',
  './syarat.html',
  './privacy.html',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/icon-monochrome-192.png',
  './icons/icon-monochrome-512.png',
  './icons/apple-touch-icon.png',
  './icons/icon.svg'
];

function stripRedirect(res) {
  if (!res || !res.redirected) return res;
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(
        APP_SHELL.map(async (asset) => {
          const res = await fetch(asset, { cache: 'no-cache', credentials: 'same-origin' });
          if (!res.ok) {
            if (asset.includes('icons/')) return;
            throw new Error(`Gagal cache aset: ${asset} (${res.status})`);
          }
          await cache.put(asset, stripRedirect(res));
        })
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/config.js')) {
    event.respondWith(fetch(req, { cache: 'no-cache' }).catch(() => caches.match(req)));
    return;
  }
  if (url.pathname.endsWith('/sw.js')) return;

  /* Untuk navigasi HTML & manifest.json: network-first tanpa tertahan HTTP cache lama */
  const isNavigate = req.mode === 'navigate';
  const isManifest = url.pathname.endsWith('/manifest.json');
  if (isNavigate || isManifest) {
    const path = url.pathname;
    const cacheKey = isNavigate
      ? (path.endsWith('/privasi.html') ? './privasi.html'
        : path.endsWith('/syarat.html') ? './syarat.html'
        : path.endsWith('/privacy.html') ? './privacy.html'
        : './index.html')
      : './manifest.json';
    event.respondWith(
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const out = stripRedirect(res);
            const copy = out.clone();
            event.waitUntil(
              caches.open(CACHE_NAME)
                .then((cache) => cache.put(cacheKey, copy))
                .catch(() => {})
            );
            return out;
          }
          return res;
        })
        .catch(() => caches.match(cacheKey)
          .then((r) => r || (isNavigate ? caches.match('./') : null))
          .then((r) => r || Response.error()))
    );
    return;
  }

  /* Untuk aset statis: cache-first lalu revalidasi di latar belakang melewati cache immutable lama */
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            return caches.open(CACHE_NAME)
              .then((cache) => cache.put(req, copy))
              .catch(() => {})
              .then(() => res);
          }
          return res;
        })
        .catch(() => (cached ? undefined : Response.error()));

      if (cached) {
        event.waitUntil(networkFetch);
        return cached;
      }
      return networkFetch;
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});


/* Web Push receiver. Delivery is NOT active until a VAPID sender/backend is configured. */
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (e) { payload = { body: event.data ? event.data.text() : '' }; }
  const title = payload.title || 'Arta Baki';
  const options = {
    body: payload.body || 'Ada pengingat baru untukmu.',
    icon: './icons/icon-192.png',
    badge: './icons/icon-monochrome-192.png',
    tag: payload.tag || 'arta-baki-web-push',
    data: { url: payload.url || './' },
    renotify: false
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requested = new URL((event.notification.data && event.notification.data.url) || './', self.location.origin);
  const target = requested.origin === self.location.origin ? requested.href : self.location.origin + '/';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.location.origin) && 'focus' in client) {
        await client.focus();
        if ('navigate' in client && client.url !== target) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
