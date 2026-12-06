// Offline support for the iPhone / browser version (the Android app loads its files from inside the APK).
// Every app file is saved on the phone the first time it is opened with signal.
// Bump VERSION whenever any file in supervisor/web/ changes (it must match versionName in
// supervisor/build.gradle; a test checks), and list new files in FILES (a test checks that too).
// Map tiles are saved separately and are left alone here.

const VERSION = '1.0.1';
const CACHE = 'borelabs-supervisor-' + VERSION;
const FILES = [
  './',
  'app.css',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/icon.svg',
  'index.html',
  'js/backup.js',
  'js/common.js',
  'js/main.js',
  'js/pwa.js',
  'js/redline/asbuilt.js',
  'js/redline/draw.js',
  'js/redline/editor.js',
  'js/redline/files.js',
  'js/redline/model.js',
  'js/redline/pdf.js',
  'js/redline/pdfimport.js',
  'js/redline/sheets.js',
  'js/sample.js',
  'js/screens/calendar.js',
  'js/screens/crews.js',
  'js/screens/hours.js',
  'js/screens/map.js',
  'js/screens/redlines.js',
  'js/screens/settings.js',
  'js/shared/borepath.js',
  'js/shared/crew-config.js',
  'js/shared/crewmerge.js',
  'js/shared/hitch.js',
  'js/shared/hours.js',
  'js/shared/taxes.js',
  'js/shared/tiles.js',
  'js/shared/ui.js',
  'js/shared/util.js',
  'js/store.js',
  'js/summary.js',
  'js/sync.js',
  'js/version.js',
  'manifest.webmanifest',
  'supervisor.css',
  'vendor/firebase/firebase.js',
  'vendor/leaflet/images/layers-2x.png',
  'vendor/leaflet/images/layers.png',
  'vendor/leaflet/images/marker-icon-2x.png',
  'vendor/leaflet/images/marker-icon.png',
  'vendor/leaflet/images/marker-shadow.png',
  'vendor/leaflet/leaflet.css',
  'vendor/leaflet/leaflet.js',
  'vendor/pdfjs/pdf.min.mjs',
  'vendor/pdfjs/pdf.worker.min.mjs',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's own HTTP cache so a new version gets fresh files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('borelabs-supervisor-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // map tiles and crew sync go straight out
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(e.request); }
    catch (_) { return (await c.match('index.html')) || Response.error(); }
  }));
});
