const CACHE_NAME = "xiaowu-zhili-v1217";
const ASSETS = [
  "/",
  "/index.html",
  "/pearl.css?v=1.212",
  "/controls.css?v=1.212",
  "/slider.js?v=1.212",
  "/style.css?v=1.212",
  "/app.js?v=1.212",
  "/config.js?v=1.104",
  "/android-bridge.js?v=1.175",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  // 学业自习室外壳（体积小，随主站预缓存）；题库 data/subjects.js 约 6.7MB 不预缓存，首次进入按需下载后自动进缓存
  "/studydesk/index.html",
  "/studydesk/sd-core.css?v=1.212",
  "/studydesk/sd-theme-bridge.css?v=1.212",
  "/studydesk/sd-app.js?v=1.212",
  "/studydesk/sd-host.js?v=1.212",
  "/studydesk/data/index.json",
  "/studydesk/data/subjects/index.json"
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

  // 主站外壳：Stale-While-Revalidate —— 有缓存先用缓存秒开，同时后台拉最新 HTML
  // 注意：必须限定路径，否则 iframe 里的 /studydesk/index.html 也会被当成主站外壳返回
  const isAppShell = req.mode === "navigate" && (url.pathname === "/" || url.pathname === "/index.html");
  if (isAppShell) {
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

  // 学科清单：网络优先（防发版后读到旧清单）；离线回退缓存
  if (url.pathname === "/studydesk/data/subjects/index.json") {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const resp = await fetch(req);
        if (resp && resp.ok) cache.put(req, resp.clone());
        return resp;
      } catch (err) {
        return (await cache.match(req)) || Response.error();
      }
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
