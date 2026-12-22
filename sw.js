/* EX17 offline support. Saves the whole app on the phone after the first visit.
   When you upload changed files, raise VERSION (ex17-v21, ex17-v22...) so phones pick up the update. */
const VERSION = 'ex17-v35';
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

// iPhone will not show a saved page that came through a redirect, so store a clean copy
const clean = r => r.redirected ? r.blob().then(b => new Response(b, { status: r.status, statusText: r.statusText, headers: r.headers })) : Promise.resolve(r);
const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.allSettled(APP_FILES.map(f =>
    fetch(f, { cache: 'reload' }).then(r => { if (!r.ok) throw new Error(f); return clean(r); }).then(r => c.put(f, r))
  ))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function savedPage() {
  const c = await caches.open(VERSION);
  return (await c.match('index.html', { ignoreSearch: true })) || (await c.match('./', { ignoreSearch: true }));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    // Show the saved app right away; refresh the saved copy in the background when there is signal
    e.respondWith((async () => {
      const saved = await savedPage();
      const net = fetch(req).then(r => { if (r.ok) clean(r.clone()).then(x => caches.open(VERSION).then(c => c.put('index.html', x))); return r; });
      if (saved) { e.waitUntil(net.catch(() => {})); return clean(saved); }
      try { return await clean(await timeout(net, 8000)); }
      catch (err) { return new Response('<!doctype html><meta name="viewport" content="width=device-width"><body style="font:18px -apple-system,sans-serif;padding:24px">EX17 is not saved on this phone yet. Open it once with signal, then it will work offline.</body>', { headers: { 'Content-Type': 'text/html' } }); }
    })());
    return;
  }
  // Everything else: saved copy first, then network (saving what comes back)
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const r = await timeout(fetch(req), 8000);
      if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return r;
    } catch (err) { return new Response('', { status: 504 }); }
  })());
});
