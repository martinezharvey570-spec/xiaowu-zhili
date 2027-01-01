/**
 * BootFlow：网页侧启动/登录/主题状态机 Module。
 * Interface: state, dispatch(event, detail), subscribe(fn), snapshot()
 * Events: boot:start, shell:ready, data:ready, auth:401, boot:error, theme:changed, logout
 * 原生/页面只消费状态事件，避免再次出现 82% 卡死、闪暗色、登录态误清这类跨层隐式状态。
 */
(function () {
  if (window.XZBootFlow) return;
  var allowed = {
    idle: { "boot:start": "booting" },
    booting: { "shell:ready": "shellReady", "data:ready": "ready", "auth:401": "auth", "boot:error": "error" },
    shellReady: { "data:ready": "ready", "auth:401": "auth", "boot:error": "error" },
    ready: { "auth:401": "auth", "logout": "auth" },
    auth: { "boot:start": "booting" },
    error: { "boot:start": "booting" }
  };
  var state = "idle";
  var last = { event: null, at: 0, detail: null };
  var listeners = [];
  function dispatch(event, detail) {
    var nextMap = allowed[state] || {};
    var next = nextMap[event];
    if (next) state = next;
    if (event === "theme:changed" || event === "boot:start" || event) {
      last = { event: event, at: Date.now(), detail: detail === undefined ? null : detail };
    }
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i]({ state: state, event: event, detail: last.detail, at: last.at }); } catch (e) {}
    }
    return state;
  }
  window.XZBootFlow = {
    dispatch: dispatch,
    subscribe: function (fn) { if (typeof fn === "function") listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; },
    snapshot: function () { return { state: state, last: last }; },
    getState: function () { return state; }
  };
})();
