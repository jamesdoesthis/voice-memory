// Keeps the app's own files on the phone so it opens with no internet.
// v4: always ask the website for fresh copies of the small files (so updates show up straight away),
// and never download the big speech-engine files again when an older copy is already saved.
const VERSION = 'vm-step0-v4';
const SHELL = ['./', 'index.html', 'app.js', 'rules.js', 'asr-worker.js', 'recorder-worklet.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'transformers.web.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];
const isBig = (p) => /ort-wasm|transformers\.web/.test(p);

async function precache() {
  const cache = await caches.open(VERSION);
  const olderNames = (await caches.keys()).filter((k) => k.startsWith('vm-step0-') && k !== VERSION);
  for (const url of SHELL) {
    let res = null;
    if (isBig(url)) { // big files never change: reuse the copy already on the phone
      for (const name of olderNames) { const hit = await (await caches.open(name)).match(url); if (hit) { res = hit; break; } }
    }
    if (!res) res = await fetch(new Request(url, { cache: isBig(url) ? 'default' : 'reload' }));
    if (!res.ok) throw new Error('could not save ' + url + ' (' + res.status + ')');
    await cache.put(url, res);
  }
}
self.addEventListener('install', (e) => { e.waitUntil(precache().then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('vm-step0-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // never touch other sites
  const big = isBig(url.pathname);
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (big) { const hit = await cache.match(req, { ignoreSearch: true }); if (hit) return hit; }
    try {
      const res = await fetch(req, { cache: 'no-cache' }); if (res && res.ok) cache.put(req, res.clone()); return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
      if (hit) return hit; throw err;
    }
  })());
});
