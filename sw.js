// Newest version when online, saved copy when offline.
const CACHE = "ride-v9";
const FILES = ["rider.html", "core.js", "gen.js", "places.js", "scene.js", "view.js", "app.js", "look.js", "board.js", "create.js", "riders.js", "files.js", "lib/three.min.js", "lib/peerjs.min.js", "lib/qrcode.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  // Other apps share this web address, so only clear this app's old copies.
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("ride-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request.url, { cache: "no-cache" });
      if (res.ok) e.waitUntil(cache.put(e.request.url.split(/[?#]/)[0], res.clone()));
      return res;
    } catch (err) {
      const saved = await cache.match(e.request, { ignoreSearch: true });
      if (saved) return saved;
      throw err;
    }
  })());
});
