import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");

test("sync-web-assets --check and glass gate pass", () => {
  assert.doesNotThrow(() => execFileSync(process.execPath, ["tools/sync-web-assets.mjs", "--check"], { cwd: ROOT, stdio: "pipe" }));
  assert.doesNotThrow(() => execFileSync(process.execPath, ["docs/glass/check.mjs", "gate"], { cwd: ROOT, stdio: "pipe" }));
});

test("dist omits legacy/orphan bundles and emits valid minified scripts", () => {
  assert.ok(fs.existsSync(DIST), "dist/ directory must exist (run node tools/optimize-dist.mjs first)");
  assert.equal(fs.existsSync(path.join(DIST, "studydesk/data/subjects.js")), false, "subjects.js must be pruned from dist/");
  assert.doesNotMatch(fs.readFileSync(path.join(DIST, "studydesk/index.html"), "utf8"), /sd-legacy-pack/);
  assert.equal(fs.existsSync(path.join(DIST, "studydesk/data/subjects/index.prev.json")), false, "index.prev.json must be pruned from dist/");

  const jsFiles = [
    "app.js", "config.js", "slider.js", "android-bridge.js",
    "app-ai.js", "app-schedule.js", "app-knowledge.js", "app-admin.js",
    "app-schools.js", "app-tools.js", "app-sched-ui.js",
    "studydesk/sd-app.js", "studydesk/sd-host.js", "sw.js"
  ];
  for (const rel of jsFiles) {
    const full = path.join(DIST, rel);
    assert.ok(fs.existsSync(full), `dist/${rel} must exist`);
    const code = fs.readFileSync(full, "utf8");
    assert.doesNotThrow(() => new vm.Script(code, { filename: `dist/${rel}` }), `dist/${rel} must be valid JS`);
  }
});

test("dist/sw.js uses atomic CACHE_NAME and index.html maps all 4 split chunks", () => {
  const sw = fs.readFileSync(path.join(DIST, "sw.js"), "utf8");
  assert.match(sw, /const CACHE_NAME = "xiaowu-zhili-v\d+-[a-f0-9]{6}";/, "dist/sw.js must derive atomic CACHE_NAME");

  const html = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
  const m = html.match(/window\.__XZ_LAZY_ASSETS\s*=\s*(\{[\s\S]*?\});/);
  assert.ok(m, "dist/index.html must inline window.__XZ_LAZY_ASSETS");
  const map = JSON.parse(m[1]);
  for (const file of ["app-ai.js", "app-schedule.js", "app-knowledge.js", "app-admin.js"]) {
    assert.ok(typeof map[file] === "string" && map[file].includes("?v="), `missing hashed lazy map entry for ${file}`);
  }
});
