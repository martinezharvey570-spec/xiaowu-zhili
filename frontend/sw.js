const CACHE_NAME = "xiaowu-zhili-v1295";
const CACHE_PREFIX = "xiaowu-zhili-v";
/* T4：预缓存清单由 tools/sync-web-assets.mjs 依据 tools/web-assets.manifest.json 生成（勿手改；改完资源运行该脚本）
   核心外壳必须成功（失败则本次安装失败、旧版继续接管）；可选模块逐个尽力缓存，单个失败不拖垮安装。 */
const CORE_ASSETS = [
  "/index.html",
  "/native-fetch.js?v=56e4f533",
  "/boot-flow.js?v=8fb99e07",
  "/diagnostics.js?v=9f93122a",
  "/pearl.css?v=c0a8c1ab",
  "/controls.css?v=5aa8bbf4",
  "/slider.js?v=f90a7248",
  "/style.css?v=712ac876",
  "/page-misc.css?v=aeb18cae",
  "/app.js?v=8309ad7e",
  "/ios-polish.js?v=56173cd7",
  "/config.js?v=2a246464",
  "/android-bridge.js?v=4afea830",
  "/manifest.json"
];
const OPTIONAL_ASSETS = [
  "/icon-192.png",
  "/icon-512.png"
];

function cacheVersion(name) {
  const n = parseInt(String(name).slice(CACHE_PREFIX.length), 10);
  return Number.isFinite(n) ? n : 0;
}
function olderCaches(keys, current) {
  return keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== current).sort((a, b) => cacheVersion(b) - cacheVersion(a));
}
// 带可靠版本（?v=）或内容哈希分科/目录/讲义章/搜索索引文件的 URL 才享受缓存优先；旧缓存保留给升级前已打开的页面继续取旧模块
function isImmutableUrl(url) {
  return url.searchParams.has("v")
    || /^\/studydesk\/data\/subjects\/[A-Za-z0-9_]+\.[0-9a-f]{8}\.js$/.test(url.pathname)
    || /^\/studydesk\/data\/catalog\/assets\/[A-Za-z0-9_]+\.[0-9a-f]{8}\.json$/.test(url.pathname)
    || /^\/studydesk\/data\/kb\/[A-Za-z0-9_]+\.[A-Za-z0-9_-]+\.[0-9a-f]{8}\.json$/.test(url.pathname)
    || /^\/studydesk\/data\/search\/[A-Za-z0-9_]+(?:\.[A-Za-z0-9_-]+)?\.[0-9a-f]{8}\.json$/.test(url.pathname)
    || /^\/studydesk\/data\/questions\/[A-Za-z0-9_]+\.[A-Za-z0-9_-]+\.[0-9a-f]{8}\.json$/.test(url.pathname);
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

/* 任务 4：缓存写入只接受同源 basic 且 ok 的响应；克隆在返回响应前同步完成，
   put 的配额不足/中止等错误全部吞掉（返回 false / undefined），不覆盖旧缓存、不影响 fetch 响应，也不产生未处理 rejection */
function isCacheableResponse(resp) {
  return !!(resp && resp.ok && resp.type === "basic");
}
function cloneForCache(resp) {
  if (!isCacheableResponse(resp)) return null;
  try { return resp.clone(); } catch (err) { return null; }
}
async function safeCachePut(cache, key, resp) {
  const copy = cloneForCache(resp);
  if (!copy) return false;
  try {
    await cache.put(key, copy);
    return true;
  } catch (err) {
    return false;
  }
}
/* 网络响应立即交还页面，缓存写入放到后台并纳入 event.waitUntil；网络失败返回 null 且不覆盖缓存 */
function refreshInBackground(e, cache, req, keys) {
  const targets = keys && keys.length ? keys : [req];
  let resolveNet;
  const responsePromise = new Promise(r => { resolveNet = r; });
  const job = (async () => {
    let resp = null;
    try { resp = await fetch(req); } catch (err) { resp = null; }
    const copy = (resp && !resp.redirected) ? cloneForCache(resp) : null;
    resolveNet(resp);
    if (copy) {
      for (const key of targets) {
        try { await cache.put(key, copy.clone()); } catch (err) { /* 配额/中止：保留已有缓存，忽略失败 */ }
      }
    }
    return resp;
  })();
  try { e.waitUntil(job); } catch (err) {}
  return responsePromise;
}
/* 缓存优先路径（?v= / 内容哈希）未命中时的运行时写入：不阻塞也不影响本次响应 */
function cacheInBackground(e, key, resp) {
  const copy = cloneForCache(resp);
  if (!copy) return;
  const job = (async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(key, copy);
    } catch (err) {}
  })();
  try { e.waitUntil(job); } catch (err) {}
}

const PRECACHE_OPTIONAL_CONCURRENCY = 4;
const PRECACHE_OPTIONAL_TIMEOUT_MS = 3500;
const PRECACHE_OPTIONAL_BUDGET_MS = 6500;
/* 可选预缓存：最多 4 个并发，单项超时/总体预算到即停止，校验 basic/ok 后写入；失败只跳过该项，不拖住新版接管 */
async function precacheOptional(cache, urls) {
  const deadline = Date.now() + PRECACHE_OPTIONAL_BUDGET_MS;
  let next = 0;
  const worker = async () => {
    while (next < urls.length) {
      if (Date.now() >= deadline) return;
      const url = urls[next++];
      const ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (err) {} }, PRECACHE_OPTIONAL_TIMEOUT_MS) : null;
      try {
        const resp = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
        if (Date.now() >= deadline) continue;
        if (!isCacheableResponse(resp)) continue;
        await cache.put(url, resp);
      } catch (err) {
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  };
  const n = Math.min(PRECACHE_OPTIONAL_CONCURRENCY, urls.length);
  await Promise.all(Array.from({ length: n }, () => worker()));
}

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    let existed = true;
    try { existed = (await caches.keys()).includes(CACHE_NAME); } catch (err) {}
    const cache = await caches.open(CACHE_NAME);
    try {
      /* 核心外壳必须全部成功：addAll 失败 => 本次安装失败、skipWaiting 不执行、旧 SW 继续接管，旧缓存原样保留 */
      await cache.addAll(CORE_ASSETS);
      await precacheOptional(cache, OPTIONAL_ASSETS);
    } catch (err) {
      /* 安装失败时清掉本次新建的半成品缓存（失败不影响旧 SW）；避免后续 activate 把半成品误当成“上一版”保留 */
      if (!existed) { try { await caches.delete(CACHE_NAME); } catch (err2) {} }
      throw err;
    }
    /* 新缓存完整登记成功后才接管 */
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", e => {
  /* 新版准备完整后接管；保留上一版缓存（旧标签页仍可取到旧 ?v= 模块），再旧的清掉。
     旧缓存删除失败或 claim 失败均忽略，不阻止新版接管 */
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      const old = olderCaches(keys, CACHE_NAME);
      const keep = new Set([CACHE_NAME, ...old.slice(0, 1)]);
      const stale = keys.filter(k => k.startsWith(CACHE_PREFIX) && !keep.has(k));
      await Promise.all(stale.map(k => caches.delete(k).catch(() => false)));
    } catch (err) {}
    try { await self.clients.claim(); } catch (err) {}
  })());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  if (url.pathname === "/sw.js") return; // 更新检查与手动取 SW 不经过缓存

  // 主站外壳：Stale-While-Revalidate —— 有缓存先用缓存秒开，同时后台拉最新 HTML
  // 若带 ?_r= 或 no-cache / Pragma: no-cache（原生破缓存恢复 / 强刷），强制直连网络，禁止端出旧壳
  const isAppShell = req.mode === "navigate" && (url.pathname === "/" || url.pathname === "/index.html");
  if (isAppShell) {
    const cacheCtl = (req.headers.get("Cache-Control") || "").toLowerCase();
    const pragma = (req.headers.get("Pragma") || "").toLowerCase();
    const bypassCache = url.searchParams.has("_r") || cacheCtl.includes("no-cache") || pragma.includes("no-cache");
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      if (bypassCache) {
        const fresh = await refreshInBackground(e, cache, req, ["/index.html"]);
        if (fresh) return fresh;
        try { const fb = await cache.match("/index.html"); if (fb) return fb; } catch (err) {}
        return Response.error();
      }
      let cached = null;
      try { cached = await cache.match("/index.html"); } catch (err) {}
      const network = refreshInBackground(e, cache, req, ["/index.html"]);
      if (cached) return cached;
      const fresh = await network;
      return fresh || Response.error();
    })());
    return;
  }

  // 自习室外壳：/studydesk/ 与 /studydesk/index.html 都回退到同一外壳缓存；在线访问后写入缓存
  const isDeskShell = req.mode === "navigate" && (url.pathname === "/studydesk/" || url.pathname === "/studydesk/index.html");
  if (isDeskShell) {
    const cacheCtl = (req.headers.get("Cache-Control") || "").toLowerCase();
    const bypassDesk = url.searchParams.has("_r") || cacheCtl.includes("no-cache");
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const keys = url.pathname === "/studydesk/" ? ["/studydesk/index.html", req] : ["/studydesk/index.html"];
      if (bypassDesk) {
        const fresh = await refreshInBackground(e, cache, req, keys);
        if (fresh) return fresh;
      }
      let cached = null;
      try { cached = (await cache.match(req)) || (await cache.match("/studydesk/index.html")); } catch (err) {}
      const network = refreshInBackground(e, cache, req, keys);
      if (cached) return cached;
      const fresh = await network;
      return fresh || Response.error();
    })());
    return;
  }

  // 无版本发布清单（旧入口回退 subjects/index.json、目录汇总 catalog/index.json）：
  // 先用本地已有版本并后台刷新（清单网络慢 5 秒也不阻塞），无缓存时才等待网络；离线回退缓存
  if (url.pathname === "/studydesk/data/subjects/index.json" || url.pathname === "/studydesk/data/catalog/index.json") {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      let cached = null;
      try { cached = await cache.match(req); } catch (err) {}
      const network = refreshInBackground(e, cache, req);
      if (cached) return cached;
      const fresh = await network;
      return fresh || Response.error();
    })());
    return;
  }

  // 带版本号的静态资源（?v= 与内容哈希分科文件）：缓存优先，命中零网络；旧标签页可回退到保留的上一版缓存
  if (isImmutableUrl(url)) {
    e.respondWith((async () => {
      let cached = null;
      try { cached = await matchAnyCache(req); } catch (err) {}
      if (cached) return cached;
      try {
        const resp = await fetch(req);
        if (resp) cacheInBackground(e, req, resp);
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
    let cached = null;
    try { cached = await cache.match(req); } catch (err) {}
    const network = refreshInBackground(e, cache, req);
    if (cached) return cached;
    const fresh = await network;
    return fresh || Response.error();
  })());
});
