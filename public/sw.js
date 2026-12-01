const CACHE_VERSION = "secret-vault-v1";
const APP_CACHE = `${CACHE_VERSION}-app`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;
const OFFLINE_URL = "/offline.html";
const SHELL_URLS = [
  "/",
  OFFLINE_URL,
  "/manifest.webmanifest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_CACHE);
      await cache.addAll([OFFLINE_URL, "/manifest.webmanifest"]);

      const response = await fetch("/");
      if (!response.ok) throw new Error("Could not cache the app shell.");
      await cache.put("/", response.clone());

      // The document is static app UI. Precache its same-origin Next bundles so
      // the client can boot offline after this first successful online visit.
      const html = await response.text();
      const assetUrls = [...html.matchAll(/(?:src|href)=["']([^"']*\/_next\/static\/[^"']+)["']/g)]
        .map((match) => new URL(match[1], self.location.origin))
        .filter((url) => url.origin === self.location.origin && url.pathname.startsWith("/_next/static/"));

      await Promise.all(assetUrls.map(async (url) => {
        try {
          const asset = await fetch(url.href);
          if (asset.ok && asset.type === "basic") await cache.put(url.href, asset);
        } catch {
          // A failed optional build asset should not block service worker install.
        }
      }));

      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith("secret-vault-") && key !== APP_CACHE && key !== ASSET_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    if (url.pathname !== "/") return;

    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok && response.type === "basic") {
            try {
              const cache = await caches.open(APP_CACHE);
              await cache.put("/", response.clone());
            } catch {
              // Keep the network response usable if storage is unavailable.
            }
          }
          return response;
        } catch {
          return (await caches.match("/")) || (await caches.match(OFFLINE_URL));
        }
      })()
    );
    return;
  }

  // Cache only immutable Next build assets. Never cache app/API responses or user files.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;

        const response = await fetch(request);
        if (response.ok && response.type === "basic") {
          await cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // Static PWA shell assets only; other paths pass through without caching.
  if (SHELL_URLS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request))
    );
  }
});
