const CACHE_NAME = "xiaowu-zhili-v1219";
const CACHE_PREFIX = "xiaowu-zhili-v";
/* T4：预缓存分组 —— 核心外壳必须成功（否则本次安装失败、旧版继续接管）；
   可选模块（图标、自习室外壳与清单）逐个尽力缓存，单个失败不拖垮安装。
   已使用过的自习室资源仍会在运行时按需进入缓存，断网可继续打开。 */
const CORE_ASSETS = [
  "/index.html",
  "/pearl.css?v=1.214",
  "/controls.css?v=1.214",
  "/slider.js?v=1.214",
  "/style.css?v=1.214",
  "/app.js?v=1.214",
  "/config.js?v=1.104",
  "/android-bridge.js?v=1.175",
  "/manifest.json"
];
const OPTIONAL_ASSETS = [
  "/icon-192.png",
  "/icon-512.png",
  // 学业自习室外壳（体积小）；题库按学科拆分，data/subjects.js 全科文件不预缓存，单科文件首次使用时按需缓存
  "/studydesk/index.html",
  "/studydesk/sd-core.css?v=1.214",
  "/studydesk/sd-theme-bridge.css?v=1.214",
  "/studydesk/sd-app.js?v=1.214",
  "/studydesk/sd-host.js?v=1.214",
  "/studydesk/data/index.json",
  "/studydesk/data/subjects/index.json",
  // T4 分包：按需加载的首屏外脚本（核心安装不等待；安装后尽力缓存，保证离线可用）
  "/app-schools.js?v=1.214",
  "/app-tools.js?v=1.214",
  "/app-sched-ui.js?v=1.214"
];

function cacheVersion(name) {
  const n = Number(String(name).slice(CACHE_PREFIX.length));
  return Number.isFinite(n) ? n : 0;
}
function olderCaches(keys, current) {
  return keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== current).sort((a, b) => cacheVersion(b) - cacheVersion(a));
}
// 带可靠版本（?v=）或内容哈希分科文件的 URL 才享受缓存优先；旧缓存保留给升级前已打开的页面继续取旧模块
function isImmutableUrl(url) {
  return url.searchParams.has("v") || /^\/studydesk\/data\/subjects\/[A-Za-z0-9_]+\.[0-9a-f]{8}\.js$/.test(url.pathname);
}
async function matchAnyCache(req) {
  const cur = await caches.open(CACHE_NAME);
  const hit = await cur.match(req);
  if (hit) return hit;
  const old = olderCaches(await caches.keys(), CACHE_NAME);
  for (const name of old) {
    const c = await caches.open(name);
    const m = await c.match(req);
    if (m) return m;
  }
  return null;
}

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await cache.addAll(CORE_ASSETS);
      await Promise.allSettled(OPTIONAL_ASSETS.map(u => cache.add(u)));
    })
  );
});

self.addEventListener("activate", e => {
  /* 新版准备完整后接管；保留上一版缓存（旧标签页仍可取到旧 ?v= 模块），再旧的清掉 */
  e.waitUntil(
    caches.keys().then(keys => {
      const old = olderCaches(keys, CACHE_NAME);
      const keep = new Set([CACHE_NAME, ...old.slice(0, 1)]);
      return Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && !keep.has(k)).map(k => caches.delete(k)));
    }).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  if (url.pathname === "/sw.js") return; // 更新检查与手动取 SW 不经过缓存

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

  // 自习室外壳：/studydesk/ 与 /studydesk/index.html 都回退到同一外壳缓存；在线访问后写入缓存
  const isDeskShell = req.mode === "navigate" && (url.pathname === "/studydesk/" || url.pathname === "/studydesk/index.html");
  if (isDeskShell) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = (await cache.match(req)) || (await cache.match("/studydesk/index.html"));
      const network = fetch(req).then(resp => {
        if (resp && resp.ok) {
          cache.put("/studydesk/index.html", resp.clone());
          if (url.pathname === "/studydesk/") cache.put(req, resp.clone());
        }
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

  // 带版本号的静态资源（?v= 与内容哈希分科文件）：缓存优先，命中零网络；旧标签页可回退到保留的上一版缓存
  if (isImmutableUrl(url)) {
    e.respondWith((async () => {
      const cached = await matchAnyCache(req);
      if (cached) return cached;
      try {
        const resp = await fetch(req);
        if (resp && resp.ok && resp.type === "basic") {
          const cache = await caches.open(CACHE_NAME);
          cache.put(req, resp.clone());
        }
        return resp;
      } catch (err) {
        return Response.error();
      }
    })());
    return;
  }

  // 其余同源静态资源（未带版本）：Stale-While-Revalidate —— 先回缓存，后台刷新
  e.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    const network = fetch(req).then(resp => {
      if (resp && resp.ok && resp.type === "basic") cache.put(req, resp.clone());
      return resp;
    }).catch(() => null);
    if (cached) {
      e.waitUntil(network);
      return cached;
    }
    const fresh = await network;
    return fresh || Response.error();
  })());
});
