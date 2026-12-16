/*
 * Adukku web: keeps the app itself available offline. It caches only the app's
 * own files (code, fonts, icons). Your vault is never in this cache: it lives
 * encrypted in IndexedDB and never goes over the network.
 *
 * The build (scripts/build-web.mjs) fills in PRECACHE with the app's versioned
 * script and the fonts and icons it needs, and names CACHE after them, so a
 * new build installs fresh copies. The helper only takes over once all of them
 * are stored: until then it isn't offline-ready, and says nothing.
 */
const PRECACHE = []; // filled in by the build
const CACHE = 'adukku-app-dev'; // renamed by the build
const SHARE_CACHE = 'adukku-share';
const SCOPE = new URL(self.registration.scope).pathname; // "/adukku/"

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(cache => cache.addAll([SCOPE, SCOPE + 'sql-wasm-browser.wasm', SCOPE + 'manifest.json', ...PRECACHE]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(keys.filter(k => k.startsWith('adukku-') && k !== CACHE && k !== SHARE_CACHE).map(k => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

/*
 * Android's share sheet: once installed, Adukku is a share target. The browser
 * hands the shared title, text and link to this helper as a form on the phone.
 * It keeps them here, on the device, for the app to pick up, and opens the app
 * with nothing shared in the address. Nothing is sent to the website.
 */
async function receiveShare(request) {
  const form = await request.formData();
  const field = name => {
    const v = form.get(name);
    return typeof v === 'string' ? v.slice(0, 20000) : '';
  };
  const shared = { title: field('title'), text: field('text'), url: field('url'), at: Date.now() };
  const cache = await caches.open(SHARE_CACHE);
  await cache.put(SCOPE + '__shared', new Response(JSON.stringify(shared), { headers: { 'Content-Type': 'application/json' } }));
  return Response.redirect(SCOPE + '?shared=1', 303);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;

  if (req.method === 'POST' && url.pathname === SCOPE + 'share-target') {
    event.respondWith(receiveShare(req).catch(() => Response.redirect(SCOPE, 303)));
    return;
  }
  if (req.method !== 'GET') return;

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
