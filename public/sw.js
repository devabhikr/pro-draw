/* ProDraw service worker: lets the app open with no internet after the first visit.
 * Pages: network first (so updates arrive), cached copy when offline.
 * Files: cached copy first, refreshed in the background. */
const CACHE = 'prodraw-v5';
const NAMES = ['black', 'blue', 'brown', 'cream', 'darkgreen', 'green', 'grey', 'lightblue', 'orange', 'pink', 'purple', 'red', 'skyblue', 'white', 'yellow'];
/** The spoken colour names, so "Colour names" videos work with no internet. */
const NAME_CLIPS = ['en', 'hi'].flatMap((l) => NAMES.map((n) => `./colour-names/${l}/${n}.mp3`));

/** Ready-made music, fun sounds and voice clips (see src/services/audio/soundFiles.ts). */
const SOUND_FILES = ['./sounds/fx/boom.mp3','./sounds/fx/bounce.mp3','./sounds/fx/chimes.mp3','./sounds/fx/claps.mp3','./sounds/fx/drum-roll.mp3','./sounds/fx/magic.mp3','./sounds/fx/music-box.mp3','./sounds/fx/shaker.mp3','./sounds/fx/ta-dum.mp3','./sounds/fx/tick-tock.mp3','./sounds/fx/triangle.mp3','./sounds/fx/wah-wah.mp3','./sounds/fx/win.mp3','./sounds/fx/xylo-down.mp3','./sounds/fx/xylo-up.mp3','./sounds/music/happy-ukulele.mp3','./sounds/music/desi-sitar.mp3','./sounds/music/bhangra-party.mp3','./sounds/music/steel-beach.mp3','./sounds/music/fast-fun.mp3','./sounds/music/sneaky-steps.mp3','./sounds/music/soft-kalimba.mp3','./sounds/music/piano-story.mp3','./sounds/music/calm-harp.mp3','./sounds/music/cartoon-march.mp3','./sounds/music/playful-pizzicato.mp3','./sounds/music/sleepy-music-box.mp3','./sounds/music/sunny-marimba.mp3','./sounds/voice/en/bye.mp3','./sounds/voice/en/great-job.mp3','./sounds/voice/en/guess.mp3','./sounds/voice/en/hello.mp3','./sounds/voice/en/lets-colour.mp3','./sounds/voice/en/lets-draw.mp3','./sounds/voice/en/look.mp3','./sounds/voice/en/oops.mp3','./sounds/voice/en/so-pretty.mp3','./sounds/voice/en/super.mp3','./sounds/voice/en/try-again.mp3','./sounds/voice/en/well-done.mp3','./sounds/voice/en/what-colour.mp3','./sounds/voice/en/wow.mp3','./sounds/voice/en/yay.mp3','./sounds/voice/en/you-did-it.mp3','./sounds/voice/hi/bye.mp3','./sounds/voice/hi/great-job.mp3','./sounds/voice/hi/guess.mp3','./sounds/voice/hi/hello.mp3','./sounds/voice/hi/lets-colour.mp3','./sounds/voice/hi/lets-draw.mp3','./sounds/voice/hi/look.mp3','./sounds/voice/hi/oops.mp3','./sounds/voice/hi/so-pretty.mp3','./sounds/voice/hi/super.mp3','./sounds/voice/hi/try-again.mp3','./sounds/voice/hi/well-done.mp3','./sounds/voice/hi/what-colour.mp3','./sounds/voice/hi/wow.mp3','./sounds/voice/hi/yay.mp3','./sounds/voice/hi/you-did-it.mp3'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './manifest.webmanifest', './favicon.svg', './icons/icon-192.png', './sounds/cheer.mp3', ...NAME_CLIPS, ...SOUND_FILES])).then(() => self.skipWaiting()));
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
