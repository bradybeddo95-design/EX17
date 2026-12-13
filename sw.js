/* EX17 offline support. Saves the whole app on the phone after the first visit.
   When you upload changed files, raise VERSION (ex17-v2, ex17-v3...) so phones pick up the update. */
const VERSION = 'ex17-v18';
const APP_FILES = [
  './',
  'index.html',
  'map.js',
  'manifest.webmanifest',
  'data/fd6-water.json',
  'data/fd6-roads.json',
  'tmap.js',
  'data/region.json',
  'data/region-roads.json',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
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
