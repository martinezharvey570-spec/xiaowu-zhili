import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function section(file, start, end) {
  const src = fs.readFileSync("frontend/" + file, "utf8");
  const i = src.indexOf(start), j = src.indexOf(end, i);
  assert.ok(i >= 0 && j > i);
  return src.slice(i, j);
}

const apiCode = section("app.js", "async function api(", "function auth_mode(");
function apiWith(fetch) {
  return vm.runInNewContext(apiCode + ";api", {
    fetch, api_base: "", api_prefetch: new Map(), token: "", sessionEpoch: 1,
    AbortController, setTimeout, clearTimeout, SyntaxError
  });
}

test("timeout and cancellation cover body reads after response headers", async () => {
  for (const cancel of [false, true]) {
    const caller = new AbortController();
    const api = apiWith(async (_, { signal }) => ({
      ok: true, status: 200, json: () => new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve({}), 150);
        signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); });
        if (cancel) caller.abort();
      })
    }));
    await assert.rejects(api("/sync/home", { signal: caller.signal, timeoutMs: 25 }),
      cancel ? { name: "AbortError" } : /请求超时/);
  }
  await assert.rejects(apiWith(async () => new Response("{"))("/sync/home"), /数据格式异常/);
  await assert.rejects(apiWith(async () => new Response("oops", { status: 503 }))("/sync/home"), { status: 503 });
});

test("304 reuses only a matching snapshot, and an early request is consumed once", async () => {
  const code = section("app.js", "async function load_home_summary(", "async function __revalidate_boot_summary");
  for (const tag of ["v1", "", "v2"]) {
    const early = Object.assign(Promise.resolve({ status: 304, etag: "v1" }), { matches: () => true, cancel() {} });
    let calls = 0;
    const window = { __XZ_EARLY_HOME__: early };
    const load = vm.runInNewContext(code + ";load_home_summary", {
      token: "session", window, api: async () => { calls++; return { me: {} }; }
    });
    const result = await load(new AbortController().signal, tag);
    assert.equal(result === null, tag === "v1");
    assert.equal(calls, tag === "v1" ? 0 : 1);
    assert.equal(window.__XZ_EARLY_HOME__, null);
  }
});

test("missing study manifest offers retry without loading a pruned pack or changing progress", async () => {
  const code = section("studydesk/sd-app.js", "function __enterBootErrorView()", "async function __bootSwitchSubject");
  const view = { classList: { toggle() {} } };
  const noop = () => {};
  const ctx = {
    document: { getElementById: id => id === "overviewView" ? view : null },
    window: {}, __bootBusy: false, __firstBootAttempt: false, __subjectManifest: null,
    __hasLegacyPack: false, SUBJECTS: [], __startAttempt: noop, __sdProgress: noop,
    __readInlineManifest: () => null, __fetchManifestFromNetwork: async () => { throw Error("offline"); },
    __attemptMark: noop, __scheduleContentReady: noop, __sdFatal: noop,
    esc: String, pageArt: () => "", state: { subjectId: "java" }
  };
  const boot = vm.runInNewContext(code + ";attemptBoot", ctx);
  for (const legacy of [false, true]) {
    await boot({ legacy });
    assert.equal(ctx.__bootError.kind, "manifest");
    assert.equal(ctx.__bootBusy, false);
    assert.match(view.innerHTML, /retryBootDesk/);
    assert.doesNotMatch(view.innerHTML, /downloadLegacyPack|选择其他学科/);
    assert.equal(ctx.state.subjectId, "java");
  }
});

test("Android pull gesture ignores sidebar, edges, controls, cancellation and diagonal swipes", async () => {
  const code = section("android-bridge.js", "// (A)", "// (B)");
  const handlers = {}, main = { closest: sel => sel === "#app main" ? main : null };
  let blocked = "", count = 0;
  const window = { innerWidth: 360, refresh: () => count++ };
  const document = {
    documentElement: {}, body: { appendChild() {} },
    addEventListener(type, cb) { handlers[type] = cb; },
    querySelector: sel => blocked && sel.includes(blocked),
    createElement: () => ({ style: {}, setAttribute() {}, querySelector() {}, classList: { add() {}, remove() {} } })
  };
  vm.runInNewContext(code, { window, document, requestAnimationFrame: () => 1, cancelAnimationFrame() {}, setTimeout() {} });
  const t = (y, x = 155) => ({ identifier: 1, clientX: x, clientY: y });
  const start = (target = main, x) => handlers.touchstart({ touches: [t(100, x)], target });
  const move = (...touches) => handlers.touchmove({ touches });
  const end = (y = 300) => handlers.touchend({ changedTouches: [t(y)], touches: [] });
  for (const selector of ["#sidebar.open", "body.sidebar-open", "#sidebarBackdrop.show", "dialog[open]", "body.on-ai-page"]) {
    blocked = selector;
    start(); blocked = ""; move(t(300)); end();
    start(); move(t(300)); blocked = selector; end(); blocked = "";
  }
  start({ closest: () => null }); move(t(300)); end();
  start({ closest: () => main }); move(t(300)); end();
  start(main, 12); move(t(300)); end();
  start(); move(t(200)); end(200);
  start(); move(t(135, 250)); move(t(300)); end();
  start(); move(t(80)); move(t(300)); end();
  start(); move(t(300), t(310)); end();
  start(); move(t(300)); handlers.touchcancel(); end();
  start(); move(t(300)); end(175);
  start(); move(t(300)); window.scrollY = 50; end(); window.scrollY = 0;
  await Promise.resolve();
  assert.equal(count, 0);
  start(); move(t(280)); end();
  await Promise.resolve();
  assert.equal(count, 1);
});
