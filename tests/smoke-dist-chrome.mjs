import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(process.cwd(), "dist");
const ALLOW_MISSING = process.argv.includes("--allow-missing-chrome");

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

const CHROME = findChrome();
if (!CHROME) {
  if (ALLOW_MISSING) {
    console.log("SKIP: Chrome binary not found");
    process.exit(0);
  }
  console.error("FAIL: Chrome binary not found (set CHROME_PATH)");
  process.exit(1);
}
if (!fs.existsSync(ROOT)) {
  console.error("FAIL: dist/ not found; run node tools/optimize-dist.mjs first");
  process.exit(1);
}

const ud = fs.mkdtempSync(path.join(os.tmpdir(), "xz-dist-smoke-"));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};
const reqLog = [];
let studyOffline = false;
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  reqLog.push(urlPath);
  if (studyOffline && urlPath === "/studydesk/data/subjects/index.json") {
    res.writeHead(503); res.end("offline"); return;
  }
  const rel = urlPath === "/" ? "index.html" : (urlPath.endsWith("/") ? urlPath + "index.html" : urlPath.replace(/^\/+/, ""));
  const full = path.join(ROOT, rel);
  if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); res.end("404"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(full).toLowerCase()] || "application/octet-stream" });
  if (studyOffline && urlPath === "/studydesk/") {
    res.end(fs.readFileSync(full, "utf8").replace('id="sd-boot-manifest"', 'id="missing-manifest"'));
  } else fs.createReadStream(full).pipe(res);
});

await new Promise(r => server.listen(0, "127.0.0.1", r));
const baseUrl = `http://127.0.0.1:${server.address().port}/`;
const ch = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=0",
  `--user-data-dir=${ud}`,
  "about:blank"
], { stdio: "ignore" });

const sl = ms => new Promise(r => setTimeout(r, ms));
let failed = false;
const assert = (c, m) => { if (!c) { console.error("FAIL:", m); failed = true; } else console.log("PASS:", m); };

try {
  let debugPort = null;
  const portFile = path.join(ud, "DevToolsActivePort");
  for (let i = 0; i < 60; i++) {
    if (fs.existsSync(portFile)) {
      const firstLine = fs.readFileSync(portFile, "utf8").split(/\r?\n/)[0].trim();
      if (/^\d+$/.test(firstLine)) { debugPort = firstLine; break; }
    }
    await sl(200);
  }
  if (!debugPort) throw new Error("Timed out waiting for Chrome DevToolsActivePort");

  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      const p = l.find(t => t.type === "page" && t.webSocketDebuggerUrl);
      if (p) { wsUrl = p.webSocketDebuggerUrl; break; }
    } catch {}
    await sl(200);
  }
  if (!wsUrl) throw new Error("No CDP page target found");

  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pend = new Map();
  let errs = [];
  let sawIfNoneMatch = "";
  const corsH = [
    { name: "Access-Control-Allow-Origin", value: "*" },
    { name: "Access-Control-Allow-Headers", value: "Authorization, Content-Type, If-None-Match" },
    { name: "Access-Control-Allow-Methods", value: "POST, GET, OPTIONS" }
  ];
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id;
    pend.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  let homeOffline = false;
  const replyJson = (reqId, obj, code = 200) => send("Fetch.fulfillRequest", {
    requestId: reqId,
    responseCode: code,
    responseHeaders: [...corsH, { name: "Content-Type", value: "application/json" }],
    body: Buffer.from(JSON.stringify(obj)).toString("base64")
  }).catch(() => {});

  ws.addEventListener("message", ev => {
    const m = JSON.parse(ev.data);
    if (m.method === "Runtime.exceptionThrown") {
      errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    }
    if (m.method === "Fetch.requestPaused") {
      const reqId = m.params.requestId;
      const reqUrl = m.params.request.url;
      if (m.params.request.method === "OPTIONS") {
        send("Fetch.fulfillRequest", { requestId: reqId, responseCode: 204, responseHeaders: corsH }).catch(() => {});
        return;
      }
      if (reqUrl.includes("/api/sync/home")) {
        if (homeOffline) {
          replyJson(reqId, { detail: "offline" }, 503);
          return;
        }
        const hdrs = m.params.request.headers || {};
        sawIfNoneMatch = hdrs["If-None-Match"] || hdrs["if-none-match"] || "";
        if (sawIfNoneMatch === '"etag-v1"') {
          send("Fetch.fulfillRequest", {
            requestId: reqId,
            responseCode: 304,
            responseHeaders: [...corsH, { name: "ETag", value: '"etag-v1"' }]
          }).catch(() => {});
        } else {
          const todayDow = new Date().getDay() || 7;
          replyJson(reqId, {
            me: { id: 1, username: "admin", display_name: "管理员", role: "admin" },
            stats: { notices: 4, tasks: 4, pendingTasks: 1, doneTasks: 3 },
            recentNotices: [],
            schedule: {
              courses: [{ name: "高等数学", teacher: "李教授", room: "A101", day: todayDow, start: 1, end: 2, weeks: "1-30" }],
              start_date: "2026-08-31",
              total_weeks: 30,
              updated_at: "2026-10-01T00:00:00Z"
            },
            partial: [],
            etag: '"etag-v1"'
          }, 200);
        }
        return;
      }
      if (reqUrl.includes("/api/knowledge")) {
        if (reqUrl.includes("doc=")) {
          replyJson(reqId, {
            total_docs: 117,
            custom_count: 0,
            doc: { title: "制度1", dept: "教务处", category: "规章", date: "2026-10-01", url: "", chars: 20 },
            chunks: [{ name: "第一条", content: "第一条 总则：测试制度正文。" }]
          });
          return;
        }
        const docs = Array.from({ length: 24 }, (_, k) => ({
          id: k + 1, catalog_no: String(k + 1).padStart(3, "0"), title: `制度${k + 1}`,
          dept: "教务处", category: "规章", date: "2026-10-01", preview: "摘要", chunk_count: 2
        }));
        replyJson(reqId, {
          total_docs: 117, total_filtered: 117, offset: 0, limit: 24, has_more: true,
          dept_counts: { "教务处": 62, "学生工作部": 55 }, docs
        });
        return;
      }
      if (reqUrl.includes("/api/users")) {
        replyJson(reqId, [{ id: 1, username: "admin", display_name: "管理员", role: "admin", created_at: "2026-09-01" }]);
        return;
      }
      if (reqUrl.includes("/api/stats")) {
        replyJson(reqId, { user_count: 10, student_count: 9, notice_count: 4, task_count: 12, completed_count: 6, pending_count: 6, completion_rate: 50, knowledge_files: 117, knowledge_chunks: 950 });
        return;
      }
      if (reqUrl.includes("/api/health")) {
        replyJson(reqId, { ok: true, ai_configured: true, knowledge_files: 117, knowledge_chunks: 950 });
        return;
      }
      if (reqUrl.includes("/api/status")) {
        replyJson(reqId, { ai_configured: true });
        return;
      }
      if (reqUrl.includes("/api/schedule")) {
        const todayDow = new Date().getDay() || 7;
        replyJson(reqId, {
          courses: [{ name: "高等数学", teacher: "李教授", room: "A101", day: todayDow, start: 1, end: 2, weeks: "1-30" }],
          start_date: "2026-08-31",
          total_weeks: 30,
          updated_at: "2026-10-01T00:00:00Z"
        });
        return;
      }
      if (reqUrl.includes("/api/notices") || reqUrl.includes("/api/tasks")) {
        replyJson(reqId, []);
        return;
      }
      send("Fetch.continueRequest", { requestId: reqId }).catch(() => {});
      return;
    }
    if (m.id && pend.has(m.id)) {
      const { res, rej } = pend.get(m.id);
      pend.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*api.messageweb.xyz/*", requestStage: "Request" }] });
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__calls=[];window.AndroidBridge={onAppDataReady:()=>window.__calls.push('ready'),getSafeTopDp:()=>28,getAppVersion:()=>"1.045",loadAuthData:()=>"",saveAuthData:()=>{},clearAuthData:()=>{},syncTheme:()=>{},syncNativeScheduleAndTasks:()=>{}};`
  });

  // T0: Launch #1 fresh boot (no snapshot) with non-empty schedule courses in /api/sync/home
  errs = [];
  await send("Page.navigate", { url: baseUrl });
  await sl(350);
  await send("Runtime.evaluate", { expression: `localStorage.clear();localStorage.setItem("xz_token","tok.v1");` });
  reqLog.length = 0;
  await send("Page.reload", { ignoreCache: true });
  let t0 = null;
  for (let i = 0; i < 15; i++) {
    t0 = (await send("Runtime.evaluate", {
      expression: `({ ready: window.__calls.includes('ready'), appVisible: !document.getElementById('app')?.classList.contains('hide'), strip: document.getElementById('homeScheduleStrip')?.textContent || "", bootMsg: document.getElementById('bootStatus')?.textContent || "" })`,
      returnByValue: true
    })).result.value;
    if (t0.ready && t0.appVisible) break;
    await sl(150);
  }
  assert(errs.length === 0, `T0 fresh boot zero JS exceptions (${errs.join(" | ")})`);
  assert(t0.ready && t0.appVisible && (t0.strip.includes("高等数学") || t0.strip.includes("今日共 1 门课")), `T0 fresh boot rendered non-empty schedule strip (${JSON.stringify(t0)})`);

  // T1: Launch #2 SWR + ETag 304 (before idle prefetch, split JS packs must NOT load on home boot!)
  errs = [];
  sawIfNoneMatch = "";
  await send("Page.navigate", { url: baseUrl });
  await sl(400);
  await send("Runtime.evaluate", {
    expression: `const d=new Date().getDay()||7;localStorage.setItem("xz_token","tok.v1");localStorage.setItem("xz_sched_v1_1",JSON.stringify({start_date:"2026-08-31",total_weeks:30,courses:[{name:"高等数学",teacher:"李教授",room:"A101",day:d,start:1,end:2,weeks:"1-30"}],base_updated_at:"2026-10-01T00:00:00Z",dirty:false}));localStorage.setItem("xz_home_snap_last",JSON.stringify({n:4,p:1,d:3,uid:1,uname:"admin",dname:"管理员",role:"admin",recent:[],etag:'"etag-v1"',at:Date.now()}));`
  });
  reqLog.length = 0;
  await send("Page.reload", { ignoreCache: true });
  await sl(420);
  const earlyChunks = reqLog.filter(p => /^\/app-(ai|schedule|knowledge|admin)\.js$/.test(p));
  let t1 = null;
  for (let i = 0; i < 12; i++) {
    t1 = (await send("Runtime.evaluate", {
      expression: `({ ready: window.__calls.includes('ready'), appVisible: !document.getElementById('app')?.classList.contains('hide'), name: document.getElementById('userName')?.textContent, notices: document.getElementById('statNotices')?.textContent })`,
      returnByValue: true
    })).result.value;
    if (t1.ready && t1.appVisible) break;
    await sl(120);
  }
  assert(errs.length === 0, `T1 zero JS exceptions (${errs.join(" | ")})`);
  assert(t1.ready && t1.appVisible && t1.name === "管理员" && t1.notices === "4", `T1 SWR entered home (${JSON.stringify(t1)})`);
  assert(sawIfNoneMatch === '"etag-v1"', `T1 sent If-None-Match ETag (got "${sawIfNoneMatch}")`);
  assert(earlyChunks.length === 0, `T1 home boot avoided eager split chunks (got ${earlyChunks.join(",")})`);

  // T2: Exercise all 4 lazy packs via real navigation & reader calls
  await send("Runtime.evaluate", { expression: `go("knowledge");` });
  await sl(900);
  const kbCards = (await send("Runtime.evaluate", {
    expression: `document.querySelectorAll("#knowledgeGrid .knowledge-card").length`,
    returnByValue: true
  })).result.value;
  await send("Runtime.evaluate", { expression: `open_doc_reader("制度1");` });
  await sl(600);
  await send("Runtime.evaluate", { expression: `go("schedule");` });
  await sl(600);
  await send("Runtime.evaluate", { expression: `go("ai");` });
  await sl(700);
  await send("Runtime.evaluate", { expression: `go("analytics");` });
  await sl(600);
  await send("Runtime.evaluate", { expression: `go("users");` });
  await sl(600);

  const flags = (await send("Runtime.evaluate", {
    expression: `({ kb: !!window.__xzKnowledgeLoaded, sched: !!window.__xzScheduleLoaded, ai: !!window.__xzAiLoaded, askBusy: typeof window.__xzSetAskBusy === "function", admin: !!window.__xzAdminLoaded, users: document.querySelectorAll("#userList > *").length, stats: (document.getElementById("statsDetails")?.textContent || "").length })`,
    returnByValue: true
  })).result.value;
  const cssLoaded = (await send("Runtime.evaluate", {
    expression: `[...document.querySelectorAll('link[data-xz-page-css]')].map(l=>l.dataset.xzPageCss)`,
    returnByValue: true
  })).result.value;
  assert(errs.length === 0, `T2 all 4 lazy packs zero JS exceptions (${errs.join(" | ")})`);
  assert(kbCards === 18, `T2 knowledge chunk rendered 18 cards (${kbCards})`);
  assert(flags.kb && flags.sched && flags.ai && flags.askBusy && flags.admin, `T2 all 4 chunk flags ready (${JSON.stringify(flags)})`);
  assert(flags.users > 0 && flags.stats > 0, `T2 admin users & stats rendered (${JSON.stringify(flags)})`);
  assert(cssLoaded.some(c => c.includes("page-knowledge")) && cssLoaded.some(c => c.includes("page-schedule")), `T2 page CSS lazy-loaded (${cssLoaded.join(",")})`);

  // T3: StudyDesk minified dist + two-tier sharded search
  reqLog.length = 0;
  errs = [];
  await send("Page.navigate", { url: baseUrl + "studydesk/" });
  await sl(1500);
  await send("Runtime.evaluate", { expression: `window.__sdLoadSearchIndex("java","kb");` });
  await sl(1500);
  const sdReqs = reqLog.filter(p => p.includes("/data/search/chunks/java.kb."));
  assert(errs.length === 0, `T3 StudyDesk zero JS exceptions (${errs.join(" | ")})`);
  assert(sdReqs.some(p => p.includes(".meta.")) && sdReqs.some(p => p.includes(".p00.")), `T3 StudyDesk streamed Tier1 meta + Tier2 shards (${sdReqs.length})`);

  // T4: Android WebView runtime hygiene (xz-native-splash + xz-perf-lite + no eager chunk prefetch/SW register)
  reqLog.length = 0;
  errs = [];
  await send("Page.navigate", { url: baseUrl });
  await sl(600);
  const t4 = (await send("Runtime.evaluate", {
    expression: `({ lite: document.documentElement.classList.contains('xz-perf-lite'), nativeSplash: document.documentElement.classList.contains('xz-native-splash'), pfLinks: document.querySelectorAll('link[rel="prefetch"]').length })`,
    returnByValue: true
  })).result.value;
  await sl(2600);
  const t4After = (await send("Runtime.evaluate", {
    expression: `({ pfLinks: document.querySelectorAll('link[rel="prefetch"]').length })`,
    returnByValue: true
  })).result.value;
  const t4Chunks = reqLog.filter(p => /^\/app-(ai|schedule|knowledge|admin)\.js$/.test(p));
  assert(errs.length === 0, `T4 WebView hygiene zero JS exceptions (${errs.join(" | ")})`);
  assert(t4.lite && t4.nativeSplash, `T4 enabled xz-perf-lite + xz-native-splash (${JSON.stringify(t4)})`);
  assert(t4After.pfLinks === 0 && t4Chunks.length === 0, `T4 skipped idle prefetch & eager split chunk execution in WebView (pf=${t4After.pfLinks}, chunks=${t4Chunks.join(",")})`);

  // Cached and cold starts must both offer a working retry when the network returns.
  async function waitForPage(expression, message) {
    for (let i = 0; i < 40; i++) {
      await sl(100);
      const result = await send("Runtime.evaluate", { expression, returnByValue: true });
      if (result.result?.value) return assert(true, message);
    }
    assert(false, message);
  }
  for (const cached of [true, false]) {
    homeOffline = true;
    if (!cached) await send("Runtime.evaluate", { expression: 'localStorage.removeItem("xz_home_snap_last")' });
    await send("Page.reload", { ignoreCache: true });
    const retry = cached ? "#homeSyncNotice button" : "#appBootRetryBtn";
    await waitForPage(cached
      ? 'document.querySelector("#homeSyncNotice button")?.offsetWidth && document.querySelector("#statNotices").textContent === "4"'
      : 'document.querySelector("#appBootSplash.is-error #appBootRetryBtn")?.offsetWidth',
      "T5 visible retry on " + (cached ? "preserved snapshot" : "cold start"));
    homeOffline = false;
    await send("Runtime.evaluate", { expression: `document.querySelector("${retry}").click()` });
    await waitForPage('document.querySelector("#app:not(.hide)") && document.querySelector("#homeSyncNotice.hide") && !document.querySelector("#appBootSplash.is-error") && document.querySelector("#statNotices").textContent === "4"', "T5 retry restored the home page");
  }
  assert(errs.length === 0, "T5 recovery has no uncaught exceptions");
  studyOffline = true;
  reqLog.length = 0;
  await send("Page.navigate", { url: baseUrl + "studydesk/" });
  await waitForPage('document.querySelector("#sdBootError button.go")?.offsetWidth && !document.querySelector("#sdBootError [onclick*=downloadLegacyPack]")', "T6 StudyDesk shows a usable retry");
  assert(!reqLog.includes("/studydesk/data/subjects.js"), "T6 no missing legacy download");
  studyOffline = false;
  await send("Runtime.evaluate", { expression: 'document.querySelector("#sdBootError button.go").click()' });
  await waitForPage('window.__sdShellReady && !document.querySelector("#sdBootError")', "T6 StudyDesk recovered in place");
  assert(errs.length === 0, "T6 StudyDesk recovery has no uncaught exceptions");
  ws.close();
} finally {
  ch.kill();
  server.close();
  await sl(300);
  try { fs.rmSync(ud, { recursive: true, force: true }); } catch {}
}

if (failed) process.exit(1);
console.log("ALL SMOKE DIST CHROME TESTS PASSED!");
