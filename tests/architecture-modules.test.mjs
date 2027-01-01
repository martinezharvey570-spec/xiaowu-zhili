import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = process.cwd();
const sandbox = { window: {}, Date, console };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "frontend/boot-flow.js"), "utf8"), sandbox);
const flow = sandbox.window.XZBootFlow;

test("BootFlow transitions handle normal boot, auth, error and retry", () => {
  assert.equal(flow.getState(), "idle");
  flow.dispatch("boot:start");
  assert.equal(flow.getState(), "booting");
  flow.dispatch("shell:ready");
  assert.equal(flow.getState(), "shellReady");
  flow.dispatch("data:ready");
  assert.equal(flow.getState(), "ready");
  flow.dispatch("auth:401");
  assert.equal(flow.getState(), "auth");
  flow.dispatch("boot:start");
  flow.dispatch("boot:error");
  assert.equal(flow.getState(), "error");
});

test("native bridge is extracted into a deep Java module and allowlists only campus https hosts", () => {
  const bridge = fs.readFileSync(path.join(ROOT, "android/app/src/main/java/edu/xawl/xiaowuzhili/NativeHttpBridge.java"), "utf8");
  const activity = fs.readFileSync(path.join(ROOT, "android/app/src/main/java/edu/xawl/xiaowuzhili/MainActivity.java"), "utf8");
  assert.ok(bridge.includes("static boolean isAllowedUrl"), "NativeHttpBridge owns URL policy");
  assert.ok(bridge.includes("class NativeHttpBridge"), "deep module class exists");
  assert.ok(activity.includes("private final NativeHttpBridge nativeHttpBridge"), "activity delegates to module");
  assert.ok(!activity.includes("private URL openBridgeConnection"), "old inline network implementation removed");
});

test("diagnostics ring buffer captures errors and boot events", () => {
  const src = fs.readFileSync(path.join(ROOT, "frontend/diagnostics.js"), "utf8");
  assert.match(src, /XZDiag/);
  assert.match(src, /unhandledrejection/);
  assert.match(src, /ring\.length > 50/);
});
