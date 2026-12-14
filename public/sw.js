/*
 * Adukku web: keeps the app itself available offline. It caches only the app's
 * own files (code, fonts, icons). Your vault is never in this cache: it lives
 * encrypted in IndexedDB and never goes over the network.
 */
const CACHE = 'adukku-app-v1';
const SCOPE = new URL(self.registration.scope).pathname; // "/adukku/"

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(cache => cache.addAll([SCOPE, SCOPE + 'sql-wasm-browser.wasm', SCOPE + 'manifest.json']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('adukku-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;

  // Pages: the newest version when online, the saved copy when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok) caches.open(CACHE).then(c => c.put(SCOPE, res.clone()));
          return res;
        })
        .catch(() => caches.match(SCOPE)),
    );
    return;
  }

  // Code, fonts and icons have fixed names per version: saved copy first.
  event.respondWith(
    caches.match(req).then(
      hit =>
        hit ||
        fetch(req).then(res => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
