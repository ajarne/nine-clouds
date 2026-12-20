/* Keeps the whole game on the machine after the first visit. The build fills in the list. */
const PREFIX = 'nine-clouds/' + self.registration.scope + '/';
const VERSION = PREFIX + '__VERSION__';
const FILES = ['__FILES__'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(e.request);
      } catch {
        if (e.request.mode === 'navigate') return (await cache.match('./index.html')) ?? Response.error();
        return Response.error();
      }
    }),
  );
});
