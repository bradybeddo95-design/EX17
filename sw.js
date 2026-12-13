/* EX17 offline support. Saves the whole app on the phone after the first visit.
   When you upload changed files, raise VERSION (ex17-v20, ex17-v21...) so phones pick up the update. */
const VERSION = 'ex17-v19';
const APP_FILES = [
  './',
  'index.html',
  'map.js',
  'tmap.js',
  'manifest.webmanifest',
  'fd6-water.json',
  'fd6-roads.json',
  'region.json',
  'region-roads.json',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png'
];

self.addEventListener('install', e => {
  // Save each file on its own, so one missing file never stops the rest from working offline
  e.waitUntil(caches.open(VERSION).then(c => Promise.allSettled(APP_FILES.map(f => c.add(f)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // Pages: try the network first so updates show, fall back to the saved copy with no signal
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put('index.html', copy)); return r; })
      .catch(() => caches.match('index.html')));
    return;
  }
  // Everything else (app files, map data, Google fonts): saved copy first, then network, saving what comes back
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return r;
  }).catch(() => hit)));
});
