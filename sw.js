// Keeps the app's own files on the phone so it opens with no internet.
const VERSION = 'vm-step0-v3';
const SHELL = ['./', 'index.html', 'app.js', 'rules.js', 'asr-worker.js', 'recorder-worklet.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'transformers.web.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('vm-step0-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // never touch other sites
  const big = /ort-wasm|transformers\.web/.test(url.pathname);
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (big) { const hit = await cache.match(req, { ignoreSearch: true }); if (hit) return hit; }
    try {
      const res = await fetch(req); if (res && res.ok) cache.put(req, res.clone()); return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
      if (hit) return hit; throw err;
    }
  })());
});
