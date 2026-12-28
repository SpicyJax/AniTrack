// Lets the app open without a connection. Fresh files win whenever there is one.
const CACHE = 'next-up-app';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'core.js', 'sources.js', 'store.js', 'cats.js', 'clawd.js', 'tv.json', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    // no-cache: check with the server each time, or an update can take 10 minutes to show.
    fetch(e.request, { cache: 'no-cache' }).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
      }
      return res;
    }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()),
  );
});
