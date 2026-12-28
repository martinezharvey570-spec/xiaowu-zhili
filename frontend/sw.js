const CACHE_NAME = "xiaowu-zhili-v1177";
const ASSETS = [
  "/",
  "/index.html",
  "/style.css?v=1.175",
  "/app.js?v=1.176",
  "/config.js?v=1.104",
  "/android-bridge.js?v=1.175",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png"
];

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS))
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k.startsWith("xiaowu-zhili-v") && k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  // 导航请求：Stale-While-Revalidate —— 有缓存先用缓存秒开，同时在后台拉取最新 HTML 更新缓存
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match("/index.html");
      const network = fetch(req).then(resp => {
        if (resp && resp.ok) cache.put("/index.html", resp.clone());
        return resp;
      }).catch(() => null);
      if (cached) {
        e.waitUntil(network);
        return cached;
      }
      const fresh = await network;
      return fresh || Response.error();
    })());
    return;
  }

  // 同源静态资源：缓存优先（?v= 版本号即缓存键，换版本号自然失效；命中缓存零网络等待）
  e.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    if (cached) return cached;
    try {
      const resp = await fetch(req);
      if (resp && resp.ok && resp.type === "basic") cache.put(req, resp.clone());
      return resp;
    } catch (err) {
      return cached || Response.error();
    }
  })());
});
