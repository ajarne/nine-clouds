/* Keeps the whole game on the machine after the first visit. The build fills in the list. */
const PREFIX = 'nine-clouds/' + self.registration.scope + '/';
const VERSION = PREFIX + 'f1957d5d5619';
const FILES = ["./","./assets/bagel-fat-one-latin-400-normal-CB1T13M1.woff2","./assets/index-CPFmYO4f.js","./assets/index-yP4fX5MV.css","./assets/kodchasan-latin-500-normal-Bheb-qS4.woff2","./assets/kodchasan-latin-700-normal-BYEX2bkL.woff2","./assets/kodchasan-latin-ext-500-normal-CSFfaERC.woff2","./assets/kodchasan-latin-ext-700-normal-BVFVi71M.woff2","./icon.svg","./index.html","./licences/MIT-NineClouds.txt","./licences/OFL-BagelFatOne.txt","./licences/OFL-Kodchasan.txt"];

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
