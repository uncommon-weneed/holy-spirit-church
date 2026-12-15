/**
 * 성령의교회 (구 순복음한사랑교회) - Service Worker v3.0
 */
const SW_CACHE_NAME = "hsc-static-v4.0";
const IMAGE_CACHE_NAME = "hsc-images-v1";
const STATIC_ASSETS = [
  "/manifest.json",
  "/app.css?v=4.0",
  "/app.js?v=4.0",
  "/icon-192.png?v=1.0",
  "/icon-512.png?v=1.0",
  "/badge-cross.png?v=1.0",
  "/hero-default.jpg?v=4.0",
  "/hero-slide-2.jpg?v=4.0"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SW_CACHE_NAME).then((c) => c.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== SW_CACHE_NAME && k !== IMAGE_CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/api/images/")) {
    event.respondWith(
      caches.open(IMAGE_CACHE_NAME).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
        return res;
      })
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) return;

  if (STATIC_ASSETS.includes(url.pathname) || STATIC_ASSETS.includes(url.pathname + url.search)) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(SW_CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(fetch(req).catch(() => caches.match(req)));
});

self.addEventListener("push", (event) => {
  let payload = { title: "성령의교회 ✝️", body: "새로운 교회 소식이 등록되었어요.", url: "/" };
  if (event.data) {
    try { payload = Object.assign(payload, event.data.json()); }
    catch (_) { payload.body = event.data.text(); }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icon-192.png?v=1.0",
      badge: "/badge-cross.png?v=1.0",
      tag: payload.tag || ("hsc-push-" + Date.now()),
      renotify: true,
      vibrate: [140, 70, 140],
      data: { url: payload.url || "/" }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) {
          client.postMessage({ type: "DEEP_LINK", url: targetUrl });
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
