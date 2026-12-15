// Keeps a copy of the app on the device so it opens with no connection.
// With a connection it loads the newest version and refreshes the saved copy; without one, or on a very slow one, it uses the saved copy.
const CACHE = 'fem-sketch-ab05754623';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'fem-sketch-180.png', 'fem-sketch-192.png', 'fem-sketch-512.png', 'fem-sketch-icon.svg', 'fem-sketch-32.png'];
const WAIT = 3000;
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.indexOf('fem-sketch-') === 0 && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
function isPage(u) { const p = new URL(u).pathname, base = new URL('./', self.location).pathname; return p === base || p === base + 'index.html'; }
function saved(req) { return caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html')); }
function newest(req) {
  return new Promise((resolve) => {
    let done = false;
    const give = (r) => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => { saved(req).then(give); }, WAIT);
    fetch(req).then((res) => {
      clearTimeout(timer);
      if (res && res.ok) {
        const copy = res.clone(), twin = isPage(req.url) ? res.clone() : null;
        caches.open(CACHE).then((c) => { if (twin) { c.put('./', copy); c.put('index.html', twin); } else c.put(req, copy); });   // the page is kept under both of its addresses
      }
      give(res);
    }).catch(() => { clearTimeout(timer); saved(req).then((hit) => give(hit || Response.error())); });
  });
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(newest(req));
});
