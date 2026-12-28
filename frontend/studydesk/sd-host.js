/* sd-host.js —— 学业自习室（StudyDesk）与宿主「校务智理」的桥接层
 * 职责：
 *   1. 主题同步：接收宿主 postMessage 切换深/浅色，与主站保持一致
 *   2. 云同步：把做题进度（allRecords）按账号同步到后端 /api/study/sync
 *   3. 去框化：嵌入宿主时隐藏自带侧栏/顶栏，宿主原生工具条通过 xz-cmd 驱动内部函数，
 *      本文件把当前学科 / 视图 / 可用能力通过 sd-state 回传给宿主
 *   4. 就绪上报：通知宿主 iframe 已可交互
 * 加载顺序：必须在 sd-app.js 之后（依赖其全局 saveRecords / allRecords / STORAGE_KEY）
 * 兼容：宿主未提供 token 时自动退化为纯本地模式，功能不受影响
 */
(function () {
  "use strict";

  var SYNC_KEY = "sd_cloud_rev";
  var PUSH_DEBOUNCE_MS = 3000;
  var MAX_PAYLOAD = 480 * 1024;

  var cfg = { token: "", apiBase: "/api", enabled: false };
  var pushTimer = null;
  var pushing = false;
  var pulling = false;
  var lastPushedJSON = "";
  var stateReady = false;
  var stateTimer = null;

  function log() {
    if (window.console && console.debug) console.debug.apply(console, ["[sd-host]"].concat([].slice.call(arguments)));
  }

  function post(msg) {
    try { window.parent.postMessage(Object.assign({ source: "studydesk" }, msg), "*"); } catch (e) {}
  }

  function status(state, detail) {
    post({ type: "sd-sync-status", state: state, detail: detail || "" });
  }

  function getRev() {
    try { return parseInt(localStorage.getItem(SYNC_KEY) || "0", 10) || 0; } catch (e) { return 0; }
  }
  function setRev(v) {
    try { localStorage.setItem(SYNC_KEY, String(v | 0)); } catch (e) {}
  }

  /* ---------- 主题 ---------- */
  function applyTheme(dark) {
    var root = document.documentElement;
    root.setAttribute("data-theme", dark ? "dark" : "paper");
    try {
      // 与宿主同步记忆，避免 iframe 独立打开时主题丢失
      localStorage.setItem("xz_theme", dark ? "dark" : "light");
      localStorage.setItem("sd_theme", dark ? "dark" : "paper");
    } catch (e) {}
    if (typeof window.applyPrefs === "function") {
      try { window.state && (window.state.theme = dark ? "dark" : "paper"); window.applyPrefs(); } catch (e) {}
    }
  }

  /* ---------- 云同步 ---------- */
  function apiFetch(path, opt) {
    opt = opt || {};
    var headers = { "Content-Type": "application/json" };
    if (cfg.token) headers.Authorization = "Bearer " + cfg.token;
    return fetch(cfg.apiBase + path, {
      method: opt.method || "GET",
      headers: headers,
      body: opt.body ? JSON.stringify(opt.body) : undefined,
      credentials: "omit"
    });
  }

  function recordsJSON() {
    try { return JSON.stringify(window.allRecords || {}); } catch (e) { return "{}"; }
  }

  // 冲突合并：以本地为准补齐服务端缺失的键，避免覆盖丢数据
  function mergeRecords(serverRecs, localRecs) {
    var out = {};
    var sid;
    for (sid in serverRecs) if (Object.prototype.hasOwnProperty.call(serverRecs, sid)) out[sid] = serverRecs[sid];
    for (sid in localRecs) {
      if (!Object.prototype.hasOwnProperty.call(localRecs, sid)) continue;
      var L = localRecs[sid];
      if (!out[sid]) { out[sid] = L; continue; }
      var S = out[sid];
      var k;
      for (k in L) {
        if (!Object.prototype.hasOwnProperty.call(L, k)) continue;
        var lv = L[k], sv = S[k];
        if (sv === undefined) { S[k] = lv; continue; }
        if (lv && sv && typeof lv === "object" && typeof sv === "object" && !Array.isArray(lv) && !Array.isArray(sv)) {
          for (var kk in lv) if (Object.prototype.hasOwnProperty.call(lv, kk) && sv[kk] === undefined) sv[kk] = lv[kk];
        }
      }
    }
    return out;
  }

  function pull() {
    if (!cfg.enabled || pulling) return Promise.resolve();
    pulling = true;
    status("syncing");
    return apiFetch("/study/sync")
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)); })
      .then(function (data) {
        var serverRev = (data && data.rev) | 0;
        var localRev = getRev();
        var serverRecs = (data && data.records) || {};
        if (!Object.keys(serverRecs).length) { setRev(serverRev); status("synced"); return; }
        if (serverRev > localRev) {
          var merged = mergeRecords(serverRecs, window.allRecords || {});
          window.allRecords = merged;
          var orig = window.saveRecords;
          // 直接落盘，避免递归触发推送
          try { localStorage.setItem(window.STORAGE_KEY, JSON.stringify(merged)); } catch (e) {}
          setRev(serverRev);
          if (typeof window.renderOverview === "function") { try { window.renderOverview(); } catch (e) {} }
          if (typeof window.updateWrongBadge === "function") { try { window.updateWrongBadge(); } catch (e) {} }
          log("pulled rev", serverRev, "orig saveRecords kept:", !!orig);
        }
        status("synced");
      })
      .catch(function (e) { status("offline", String(e && e.message || e)); })
      .then(function () { pulling = false; });
  }

  function push() {
    if (!cfg.enabled || pushing) return Promise.resolve();
    var json = recordsJSON();
    if (json === lastPushedJSON) return Promise.resolve();
    if (json.length > MAX_PAYLOAD) { status("too-large", String(json.length)); return Promise.resolve(); }
    pushing = true;
    status("syncing");
    return apiFetch("/study/sync", { method: "PUT", body: { records: window.allRecords || {}, base_rev: getRev() } })
      .then(function (r) { return r.ok ? r.json() : r.text().then(function (t) { throw new Error("HTTP " + r.status + " " + t.slice(0, 120)); }); })
      .then(function (data) {
        if (data && data.conflict && data.records) {
          // 服务端更新：合并后本地落盘，下次推送
          window.allRecords = mergeRecords(data.records, window.allRecords || {});
          try { localStorage.setItem(window.STORAGE_KEY, JSON.stringify(window.allRecords)); } catch (e) {}
        }
        if (data && typeof data.rev === "number") setRev(data.rev);
        lastPushedJSON = json;
        status("synced");
      })
      .catch(function (e) { status("offline", String(e && e.message || e)); })
      .then(function () { pushing = false; });
  }

  function schedulePush() {
    if (!cfg.enabled) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, PUSH_DEBOUNCE_MS);
  }

  /* ---------- 接管 saveRecords：本地落盘 + 触发云同步 ---------- */
  function hookSaveRecords() {
    var orig = window.saveRecords;
    if (typeof orig !== "function" || orig.__sdHooked) return;
    var wrapped = function () {
      var ok = orig.apply(this, arguments);
      if (ok) schedulePush();
      return ok;
    };
    wrapped.__sdHooked = true;
    try { window.saveRecords = wrapped; } catch (e) { return; }
    log("saveRecords hooked");
  }

  /* ---------- 宿主原生工具条：状态回传 ---------- */
  function collectState() {
    var st = window.state || {};
    var subs = window.SD_SUBJECTS || [];
    var cur = null;
    for (var i = 0; i < subs.length; i++) if (subs[i].id === st.subjectId) { cur = subs[i]; break; }
    if (!cur) cur = subs[0] || null;
    var hasKb = !!(cur && cur.knowledgeBase && cur.knowledgeBase.length);
    var paperCount = 0;
    if (cur && cur.chapters) {
      for (var j = 0; j < cur.chapters.length; j++) {
        try { if (typeof window.isPaperChapter === "function" && window.isPaperChapter(cur.chapters[j])) paperCount++; } catch (e) {}
      }
    }
    var view = st.view || "overview";
    var quiz = view === "bank" || view === "papers" || view === "wrong";
    var canResult = false;
    try { canResult = typeof window.canUsePracticeResult === "function" ? !!window.canUsePracticeResult() : false; } catch (e) {}
    var kbSide = (view === "overview" || view === "kb") && hasKb;
    return {
      subjectId: st.subjectId || "",
      subjectName: cur ? cur.name : "",
      view: view,
      hasKb: hasKb,
      paperCount: paperCount,
      quiz: quiz,
      canResult: canResult,
      studyMode: st.studyMode || "quiz",
      kbExpandMode: st.kbExpandMode || "compact",
      search: kbSide ? (st.kbSearchKw || "") : (st.searchKw || ""),
      searchKind: kbSide ? "kb" : "bank",
      totalQuestions: cur && cur.questions ? cur.questions.length : 0,
      totalSubjects: subs.length,
      subjects: subs.map(function (x) { return { id: x.id, name: x.name, shortName: x.shortName || x.name }; })
    };
  }

  function postState() {
    if (!stateReady) return;
    var st;
    try { st = collectState(); } catch (e) { log("collectState failed", e); return; }
    post(Object.assign({ type: "sd-state" }, st));
  }

  function scheduleState() {
    if (!stateReady) return;
    clearTimeout(stateTimer);
    stateTimer = setTimeout(postState, 30);
  }

  function wrapFn(name) {
    var orig = window[name];
    if (typeof orig !== "function" || orig.__sdWrapped) return;
    var wrapped = function () {
      var r = orig.apply(this, arguments);
      scheduleState();
      return r;
    };
    wrapped.__sdWrapped = true;
    try { window[name] = wrapped; } catch (e) {}
  }

  function hookApp() {
    ["applyPrefs", "setView", "switchSubject", "renderOverview", "renderKB", "renderBank",
     "onUnifiedSearch", "clearUnifiedSearch", "setStudyMode", "setKbExpandMode", "updateWrongBadge"].forEach(wrapFn);
  }

  /* ---------- 宿主原生工具条：指令 ---------- */
  function handleCmd(d) {
    var cmd = d.cmd, val = d.value;
    try {
      switch (cmd) {
        case "subject": if (val && typeof window.switchSubject === "function") window.switchSubject(val); break;
        case "view": if (val && typeof window.setView === "function") window.setView(val); break;
        case "search": if (typeof window.onUnifiedSearch === "function") window.onUnifiedSearch(val || ""); break;
        case "clearSearch": if (typeof window.clearUnifiedSearch === "function") window.clearUnifiedSearch(); break;
        case "mode": if (val && typeof window.setStudyMode === "function") window.setStudyMode(val); break;
        case "kbMode": if (val && typeof window.setKbExpandMode === "function") window.setKbExpandMode(val); break;
        case "filter": if (typeof window.openFilterModal === "function") window.openFilterModal(); break;
        case "sheet": if (typeof window.openAnswerSheet === "function") window.openAnswerSheet(); break;
        case "result": if (typeof window.openPracticeResult === "function") window.openPracticeResult(); break;
        case "reset": if (typeof window.confirmPracticeReset === "function") window.confirmPracticeReset(false); break;
        case "appear": if (typeof window.toggleAppearPopover === "function") window.toggleAppearPopover(); break;
        case "export": if (typeof window.openExportModal === "function") window.openExportModal(); break;
        case "backup": if (typeof window.openSubjectModal === "function") window.openSubjectModal(); break;
        case "top": try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) {} break;
        default: break;
      }
    } catch (e) { log("cmd failed", cmd, e); }
    scheduleState();
  }

  /* ---------- 消息协议 ---------- */
  window.addEventListener("message", function (ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== "object") return;
    if (d.type === "xz-init") {
      cfg.token = d.token || "";
      cfg.apiBase = d.apiBase || "/api";
      cfg.enabled = !!cfg.token;
      if (typeof d.dark === "boolean") applyTheme(d.dark);
      hookSaveRecords();
      hookApp();
      stateReady = true;
      status(cfg.enabled ? "idle" : "local-only");
      postState();
      if (cfg.enabled) pull().then(schedulePush);
    } else if (d.type === "xz-theme") {
      applyTheme(!!d.dark);
    } else if (d.type === "xz-logout") {
      cfg.token = "";
      cfg.enabled = false;
      clearTimeout(pushTimer);
      setRev(0);
      status("local-only");
    } else if (d.type === "xz-flush") {
      clearTimeout(pushTimer);
      push();
    } else if (d.type === "xz-cmd") {
      handleCmd(d);
    }
  });

  // 页面隐藏 / 关闭前尽量把未同步的改动推上去
  function flush() {
    if (!cfg.enabled) return;
    clearTimeout(pushTimer);
    var json = recordsJSON();
    if (json === lastPushedJSON) return;
    try {
      var headers = { "Content-Type": "application/json" };
      if (cfg.token) headers.Authorization = "Bearer " + cfg.token;
      fetch(cfg.apiBase + "/study/sync", {
        method: "PUT",
        headers: headers,
        body: JSON.stringify({ records: window.allRecords || {}, base_rev: getRev() }),
        keepalive: true,
        credentials: "omit"
      }).catch(function () {});
    } catch (e) {}
  }
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", function () { if (document.hidden) flush(); });

  // 就绪上报：脚本位于 body 末尾，此时 sd-app.js 已完成首次渲染
  // （嵌入与独立打开都上报；独立打开时仅本地模式）
  if (window.parent === window) hookSaveRecords();
  post({ type: "sd-ready", cloud: false });
})();
