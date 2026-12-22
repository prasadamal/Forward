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
const PRECACHE = ["/adukku/_expo/static/js/web/index-cade73d0301c725bc4247090a913a9e4.js","/adukku/assets/pkg/@expo-google-fonts/space-grotesk/600SemiBold/SpaceGrotesk_600SemiBold.b7bae4f584fc5d817de4178708946eb0.ttf","/adukku/assets/pkg/@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.52e5e29a7805a81bac01a170e45d103d.ttf","/adukku/assets/pkg/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.b4eb097d35f44ed943676fd56f6bdc51.ttf","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/back-icon-mask.0a328cd9c1afd0afe8e3b1ec5165b1b4.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/back-icon.35ba0eaec5a4f5ed12ca16fabeae451d.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@2x.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@3x.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@4x.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/close-icon.808e1b1b9b53114ec2838071a7e6daa7.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/close-icon.808e1b1b9b53114ec2838071a7e6daa7@2x.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/close-icon.808e1b1b9b53114ec2838071a7e6daa7@3x.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/close-icon.808e1b1b9b53114ec2838071a7e6daa7@4x.png","/adukku/assets/pkg/@react-navigation/elements/lib/module/assets/search-icon.286d67d3f74808a60a78d3ebf1a5fb57.png","/adukku/favicon.ico","/adukku/icons/apple-touch-icon.png","/adukku/icons/favicon-32.png","/adukku/icons/icon-192.png","/adukku/icons/icon-512.png"];
const CACHE = 'adukku-app-87911d8ac6ee';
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
