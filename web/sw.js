// Offline support for the iPhone / browser version (the Android app loads its files from inside
// the APK and does not use this). Every app file is saved on the phone the first time the app is
// opened with signal, so after that it opens and runs with no signal at all.
// Bump VERSION whenever any file in web/ changes, so phones pick up the new files.
// Map tiles are saved separately by js/tiles.js and are left alone here.

const VERSION = '1.8.0';
const CACHE = 'borelab-app-' + VERSION;
const FILES = [
  './',
  'index.html',
  'app.css',
  'manifest.webmanifest',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/icon.svg',
  'js/actions.js',
  'js/backup.js',
  'js/borepath.js',
  'js/crew-config.js',
  'js/crewmerge.js',
  'js/crewsync.js',
  'js/guard.js',
  'js/hitch.js',
  'js/hours.js',
  'js/main.js',
  'js/media.js',
  'js/migrate.js',
  'js/paylock.js',
  'js/pin.js',
  'js/planner.js',
  'js/printreport.js',
  'js/pwa.js',
  'js/receipt.js',
  'js/report.js',
  'js/screens/calendar.js',
  'js/screens/gear.js',
  'js/screens/home.js',
  'js/screens/jobs.js',
  'js/screens/manuals.js',
  'js/screens/map.js',
  'js/screens/money.js',
  'js/screens/safety.js',
  'js/screens/settings.js',
  'js/store.js',
  'js/taxes.js',
  'js/tiles.js',
  'js/ui.js',
  'js/util.js',
  'js/version.js',
  'js/voicecmd.js',
  'js/voicelog.js',
  'js/weather.js',
  'js/worktypes.js',
  'js/mapboard.js',
  'vendor/firebase/firebase.js',
  'vendor/leaflet/leaflet.css',
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/images/layers.png',
  'vendor/leaflet/images/layers-2x.png',
  'vendor/leaflet/images/marker-icon.png',
  'vendor/leaflet/images/marker-icon-2x.png',
  'vendor/leaflet/images/marker-shadow.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's own HTTP cache so a new version gets fresh files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('borelab-app-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // map tiles and weather go straight to the internet
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const home = await cache.match('index.html');
      try { return await fetch(req); } catch (_) { if (home) return home; throw _; }
    }
    return fetch(req);
  })());
});
