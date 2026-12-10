/* ProDraw service worker: lets the app open with no internet after the first visit.
 * Pages: network first (so updates arrive), cached copy when offline.
 * Files: cached copy first, refreshed in the background. */
const CACHE = 'prodraw-v3';
const NAMES = ['black', 'blue', 'brown', 'cream', 'darkgreen', 'green', 'grey', 'lightblue', 'orange', 'pink', 'purple', 'red', 'skyblue', 'white', 'yellow'];
/** The spoken colour names, so "Colour names" videos work with no internet. */
const NAME_CLIPS = ['en', 'hi'].flatMap((l) => NAMES.map((n) => `./colour-names/${l}/${n}.mp3`));

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './manifest.webmanifest', './favicon.svg', './icons/icon-192.png', './sounds/cheer.mp3', ...NAME_CLIPS])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./', copy));
          return res;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || net;
    }),
  );
});
