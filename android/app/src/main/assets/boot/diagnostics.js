/**
 * Diagnostics：客户端轻量诊断环形缓冲（脱敏，最多 50 条）。
 * 记录启动状态、JS 错误、未处理 Promise、原生桥事件；供设置页/调试导出。
 */
(function () {
  if (window.XZDiag) return;
  var ring = [];
  function push(type, payload) {
    try {
      ring.push({ t: Date.now(), type: String(type || "info"), payload: payload || null });
      if (ring.length > 50) ring.shift();
    } catch (e) {}
  }
  window.addEventListener("error", function (e) {
    push("error", { message: String((e && e.message) || ""), source: String((e && e.filename) || "").split("/").pop(), line: e && e.lineno });
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e && e.reason;
    push("rejection", { message: String((r && r.message) || r || "").slice(0, 200) });
  });
  if (window.XZBootFlow && typeof window.XZBootFlow.subscribe === "function") {
    window.XZBootFlow.subscribe(function (s) { push("boot", { state: s.state, event: s.event }); });
  }
  window.addEventListener("xz-native-fetch", function (e) {
    push("native-fetch", e && e.detail ? { url: String(e.detail.url || "").split("/").pop(), status: e.detail.status, ms: e.detail.ms } : null);
  });
  window.XZDiag = {
    push: push,
    dump: function () { return ring.slice(); },
    clear: function () { ring = []; },
    toText: function () { return JSON.stringify(ring, null, 2); }
  };
  push("boot", { state: window.XZBootFlow ? window.XZBootFlow.getState() : "idle" });
})();
