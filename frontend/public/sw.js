/*
 * PaviqBiz service worker (Phase 18). It does ONE thing: when a page can't be loaded because the
 * device is offline, it shows /offline.html instead of the browser's error. It caches nothing
 * else: no pages, no API responses, no business data (that would be stale or leak between
 * accounts on a shared phone). There is no offline mode.
 */
const CACHE = "paviqbiz-offline-v1";
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Only page navigations; everything else (scripts, API calls) goes to the network untouched.
  if (request.mode !== "navigate") return;
  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(OFFLINE_URL);
      return cached || Response.error();
    }),
  );
});
