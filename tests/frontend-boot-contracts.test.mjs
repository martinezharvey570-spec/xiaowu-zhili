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

  const sdHost = read("frontend/studydesk/sd-host.js");
  assert.match(sdHost, /new AbortController\(\)/, "sd-host must use AbortController timeouts");
  assert.match(sdHost, /25000/);
  assert.match(sdHost, /12000/);

  const widget = read("android/app/src/main/java/edu/xawl/xiaowuzhili/TodayScheduleWidget.java");
  assert.match(widget, /tasksLoaded/);
  assert.match(widget, /scheduleLoaded/);
});
