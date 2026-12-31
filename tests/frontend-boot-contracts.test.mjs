import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = process.cwd();
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("frontend core and all 4 split lazy packs parse cleanly", () => {
  const files = [
    "frontend/app.js",
    "frontend/app-ai.js",
    "frontend/app-schedule.js",
    "frontend/app-knowledge.js",
    "frontend/app-admin.js",
    "frontend/android-bridge.js",
    "frontend/studydesk/sd-host.js",
    "frontend/studydesk/sd-app.js"
  ];
  for (const rel of files) {
    const src = read(rel);
    assert.doesNotThrow(() => new vm.Script(src, { filename: rel }), `${rel} must parse`);
  }
});

test("app.js preserves auth, storage, lazy-chunk and retry contracts", () => {
  const app = read("frontend/app.js");
  assert.match(app, /clear_saved_auth\(false\)/, "401 path must clear saved auth");
  assert.match(app, /const xzStorage\s*=/, "quota-aware xzStorage registry required");
  assert.match(app, /setDurable\(/, "durable write API required");
  assert.match(app, /evictCaches\(/, "cache eviction API required");
  assert.match(app, /saveData/, "idle prefetch must respect saveData");
  assert.match(app, /effectiveType === "2g"/, "idle prefetch must skip 2g");
  assert.match(app, /data-retry-chunk/, "chunk load failure must expose retry button");
  assert.match(app, /function submit_ai_prompt\(/, "AI prompt handoff must await chunk load");
  assert.match(app, /function __apply_schedule_snapshot\(/, "home boot must apply schedule snapshot without downloading app-schedule.js");
  assert.match(app, /function schedCoursesOfDay\(/, "schedCoursesOfDay must live in app.js for home schedule strip");
  assert.match(app, /function __friendly_boot_err\(/, "boot UI must sanitize non-Chinese runtime error messages");
  assert.match(app, /let pending_ai_images\s*=/, "pending_ai_images must be declared in app.js");
  assert.match(app, /let pending_ai_files\s*=/, "pending_ai_files must be declared in app.js");
  assert.match(app, /const hidden_meta_block_re\s*=/, "hidden_meta_block_re must be declared in app.js");
  assert.match(app, /if \(!window\.__xzAiLoaded\) return;/, "ensure_chat_restored must wait for app-ai.js");
  assert.doesNotMatch(app, /set_boot_progress\(\d+,\s*\(e && e\.message/, "must not leak raw English JS exceptions to boot splash");

  const ai = read("frontend/app-ai.js");
  assert.match(ai, /window\.__xzSetAskBusy\s*=\s*set_ask_busy/);
  assert.match(ai, /window\.__xzRenderAskAttachments\s*=\s*render_ask_attachments/);
  assert.match(ai, /window\.__xzAutoResizeQuestion\s*=\s*auto_resize_question/);
  assert.match(ai, /window\.__xzAiLoaded\s*=\s*true/);

  const kb = read("frontend/app-knowledge.js");
  assert.match(kb, /window\.__xzInvalidateKbCachesImpl\s*=/);
  assert.doesNotMatch(kb, /^function invalidate_kb_caches\(/m, "app-knowledge.js must not shadow app.js invalidate_kb_caches");
  assert.match(kb, /window\.__xzKnowledgeLoaded\s*=\s*true/);

  const sched = read("frontend/app-schedule.js");
  assert.match(sched, /window\.__xzRealLoadSchedule\s*=\s*load_schedule/);
  assert.match(sched, /window\.__xzScheduleLoaded\s*=\s*true/);

  const admin = read("frontend/app-admin.js");
  assert.match(admin, /window\.__xzAdminLoaded\s*=\s*true/);
});

test("android-bridge, sd-host and TodayScheduleWidget preserve stability guards", () => {
  const bridge = read("frontend/android-bridge.js");
  assert.match(bridge, /BLOB_STORE_MAX/, "blobStore must be bounded");
  assert.match(bridge, /location\.protocol === "https:"/, "SW registration must be gated to https:");
  assert.match(bridge, /unregister\(\)/, "Android WebView must actively unregister stale SWs");
  assert.match(bridge, /window\.__XZ_BOOT_AUTH__/, "android-bridge must reuse decoded head auth cred");
  assert.match(bridge, /__xzAttachNativeShare/, "AI share button injection must be incremental and non-self-triggering");

  const sw = read("frontend/sw.js");
  assert.match(sw, /searchParams\.has\("_r"\)/, "SW must bypass cache for native ?_r= recovery");
  assert.match(sw, /no-cache/, "SW must bypass cache for no-cache headers");
  const manifest = JSON.parse(read("tools/web-assets.manifest.json"));
  assert.ok(!manifest.optional.some(p => p.startsWith("studydesk/")), "StudyDesk must not bloat eager SW optional precache");
  assert.ok(!manifest.optional.includes("app-ai.js"), "split lazy JS packs must not bloat eager SW optional precache");

  const app = read("frontend/app.js");
  assert.match(app, /rel = "prefetch"/, "idle prefetch must warm bytes without executing JS or rebuilding CSSOM");
  assert.match(app, /__xzShouldSkipIdlePrefetch/, "idle prefetch must skip WebView, xz-perf-lite, saveData, 2g/3g");

  const sched = read("frontend/app-schedule.js");
  assert.match(sched, /SCHED_MAX_CONFLICT_RETRIES/, "schedule 409 retry must be bounded");
  assert.doesNotMatch(sched, /\bconfirm\(/, "schedule conflict must use non-blocking ui_confirm instead of native confirm()");

  const indexHtml = read("frontend/index.html");
  const prefetchAt = indexHtml.indexOf("window.__XZ_EARLY_HOME__ = fetch");
  assert.ok(prefetchAt > 0 && prefetchAt < indexHtml.indexOf('rel="stylesheet"'), "home prefetch should not wait for blocking CSS");
  assert.match(indexHtml, /xz-native-splash/, "native splash must disable duplicate CSS boot animations underneath");
  assert.match(indexHtml, /xz-perf-lite/, "mobile/WebView must opt into Pearl Lite performance tier");

  const styleCss = read("frontend/style.css");
  assert.match(styleCss, /html\.xz-perf-lite/, "style.css must ship Pearl Lite blur downgrade rules");
  assert.doesNotMatch(styleCss, /\.tag\s*\{\s*backdrop-filter:/, ".tag nested inside glass cards must not blur");

  const mainAct = read("android/app/src/main/java/edu/xawl/xiaowuzhili/MainActivity.java");
  assert.doesNotMatch(mainAct, /splashSkipBtn|forceDismissSplashToWeb/, "useless splashSkipBtn must stay deleted");
  assert.match(mainAct, /networkExecutor/, "update check must be isolated from local ioExecutor");
  assert.match(mainAct, /savePayloadAndRefreshParsed/, "syncNativeScheduleAndTasks must parse JSON once");
  assert.match(mainAct, /MIN_SPLASH_MS = 180L/, "artificial splash dwell must stay trimmed");

  const bootBook = read("android/app/src/main/java/edu/xawl/xiaowuzhili/BootBookView.java");
  const drawBody = bootBook.slice(bootBook.indexOf("private void drawFloorShadow("));
  assert.doesNotMatch(drawBody, /new\s+(RadialGradient|LinearGradient)\(/, "BootBookView draw methods must not allocate Shaders per frame");

  const bootRecv = read("android/app/src/main/java/edu/xawl/xiaowuzhili/BootCompletedReceiver.java");
  assert.match(bootRecv, /goAsync\(\)/, "BootCompletedReceiver must offload IPC off broadcast main thread");

  const sdHost = read("frontend/studydesk/sd-host.js");
  assert.match(sdHost, /new AbortController\(\)/, "sd-host must use AbortController timeouts");
  assert.match(sdHost, /25000/);
  assert.match(sdHost, /12000/);

  const widget = read("android/app/src/main/java/edu/xawl/xiaowuzhili/TodayScheduleWidget.java");
  assert.match(widget, /tasksLoaded/);
  assert.match(widget, /scheduleLoaded/);
});
