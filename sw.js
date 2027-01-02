/* Service Worker — Arta Baki (PWA Offline-First) */
const CACHE_NAME = 'artabaki-cache-v1.0.0-rev18a-financial-ux-20270102';
const APP_SHELL = [
  './auth.js?v=17',
  './privasi.html',
  './syarat.html',
  './privacy.html',
  './config.js',
  './categories.js',
  './money.js?v=17',
  './wallet-engine.js',
  './safety.js',
  './app.css',
  './bootstrap-theme.js',
  './bootstrap-lock.js',
  './account-state.js',
  './transaction-engine.js',
  './data-model.js',
  './ledger-extra.js',
  './app.js',
  './push.js',
  './',
  './index.html',
  './manifest.json',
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
        keys.filter((key) => key.startsWith('artabaki-cache-') && key !== CACHE_NAME).map((key) => caches.delete(key))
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
    const pagePath = url.pathname.split('/').pop();
    const cacheKey = isNavigate ? (pagePath === 'privasi.html' ? './privasi.html' : pagePath === 'syarat.html' ? './syarat.html' : './index.html') : './manifest.json';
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
          .then((r) => r || (isNavigate && cacheKey === './index.html' ? caches.match('./') : null))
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

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data || {};
  const params = new URLSearchParams();
  if (data.type) params.set('ab_notif_type', String(data.type));
  if (data.targetId) params.set('ab_notif_target', String(data.targetId));
  if (data.notificationId) params.set('ab_notif_id', String(data.notificationId));
  const targetUrl = './' + (params.toString() ? '?' + params.toString() : '');
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients => {
    const client = clients.find(c => 'focus' in c);
    if (client) { await client.focus(); client.postMessage({type:'ARTA_BAKI_OPEN_NOTIFICATION', payload:data}); return; }
    return self.clients.openWindow(targetUrl);
  }));
});

self.addEventListener('push', event => {
  let d = {};
  try { d = event.data.json(); } catch (e) {}
  event.waitUntil(self.registration.showNotification(d.title || 'Arta Baki', {
    body: d.body || 'Ada pengingat untukmu.', icon: './icons/icon-192.png', badge: './icons/icon-monochrome-192.png', tag: 'arta-baki-harian'
  }));
});
