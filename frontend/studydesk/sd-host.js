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
  /* 同步保护：owner / 已同步 rev / 持久化快照校验信息 / 待上传修改 作为一个整体管理 */
  var OWNER_KEY = "sd_cloud_owner";
  var VERIFIED_KEY = "sd_cloud_verified";
  var SNAP_KEY = "sd_cloud_snapshot";
  var PENDING_PREFIX = "sd_cloud_pending_";
  var LEGACY_BACKUP_KEY = "sd_cloud_legacy_backup";
  var UNVERIFIED_BACKUP_KEY = "sd_cloud_unverified_backup";
  var CONFLICT_BACKUP_PREFIX = "sd_cloud_conflict_backup_";
  var SNAP_SCHEMA = 1;
  var MAX_CONFLICT_RETRIES = 2;
  /* 短时间内复用「刚完整验证过」的状态：仅用于宿主重复下发 init 的并行/紧邻拉取合并，必须有新鲜验证时才生效 */
  var RECENT_VERIFY_MS = 2000;

  var cfg = { token: "", apiBase: "/api", enabled: false };
  var pushTimer = null;
  var stateReady = false;
  var stateTimer = null;

  var sync = {
    owner: "",
    epoch: 0,
    sessionActive: false,
    identityOk: false,
    restoreOk: false,
    switching: false,
    dirty: false,
    editSeq: 0,
    pendingRecords: null,
    cleanNormJSON: "{}",
    lastRawJSON: null,
    pullPromise: null,
    pushPromise: null,
    verifiedAt: 0,
    verifiedOwner: "",
    verifiedEpoch: -1,
    conflictRetries: 0,
    conflictFrozen: false,
    conflictDetail: "",
    legacyNotice: ""
  };

  function log() {
    if (window.console && console.debug) console.debug.apply(console, ["[sd-host]"].concat([].slice.call(arguments)));
  }

  function post(msg) {
    try { window.parent.postMessage(Object.assign({ source: "studydesk" }, msg), window.location.origin); } catch (e) {}
  }

  function status(state, detail) {
    post({ type: "sd-sync-status", state: state, detail: detail || "" });
  }

  function notifyUser(msg) {
    try { if (typeof window.showToast === "function") window.showToast(msg); } catch (e) {}
  }

  function hasProp(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function clearPushTimer() {
    try { if (pushTimer !== null && typeof clearTimeout === "function") clearTimeout(pushTimer); } catch (e) {}
    pushTimer = null;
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

  /* ---------- 本地存储与校验和 ---------- */
  function lsGet(k) {
    try {
      var v = localStorage.getItem(k);
      return v === undefined ? null : v;
    } catch (e) { return null; }
  }
  function lsSet(k, v) {
    try {
      localStorage.setItem(k, v);
      return lsGet(k) === v;
    } catch (e) { return false; }
  }
  function lsRemove(k) {
    try { localStorage.removeItem(k); } catch (e) {}
  }

  /* 快照 / 待上传记录的完整性校验：FNV-1a + djb2 双 32 位摘要 + 长度 */
  function checksum(str) {
    str = String(str);
    var h1 = 0x811c9dc5 >>> 0, h2 = 5381 >>> 0, i, c;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      h1 ^= c;
      h1 = (h1 + (h1 << 1) + (h1 << 4) + (h1 << 7) + (h1 << 8) + (h1 << 24)) >>> 0;
      h2 = (((h2 << 5) + h2) + c) >>> 0;
    }
    var a = ("0000000" + h1.toString(16)).slice(-8);
    var b = ("0000000" + h2.toString(16)).slice(-8);
    return a + b + ":" + str.length;
  }

  function isPlainObject(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  function parseRecords(raw) {
    if (typeof raw !== "string" || !raw) return null;
    try {
      var obj = JSON.parse(raw);
      return isPlainObject(obj) ? obj : null;
    } catch (e) { return null; }
  }

  function readJSONKey(k) {
    var raw = lsGet(k);
    if (!raw) return null;
    try {
      var obj = JSON.parse(raw);
      return isPlainObject(obj) ? obj : null;
    } catch (e) { return null; }
  }

  function stableStringify(v) {
    if (v === null || typeof v !== "object") {
      try { return JSON.stringify(v); } catch (e) { return "undefined"; }
    }
    if (Array.isArray(v)) {
      var arr = [];
      for (var i = 0; i < v.length; i++) arr.push(stableStringify(v[i]));
      return "[" + arr.join(",") + "]";
    }
    var keys = Object.keys(v).sort(), parts = [];
    for (var j = 0; j < keys.length; j++) parts.push(JSON.stringify(keys[j]) + ":" + stableStringify(v[keys[j]]));
    return "{" + parts.join(",") + "}";
  }

  function deepEqual(a, b) { return stableStringify(a) === stableStringify(b); }

  function deepClone(v) {
    if (v === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }

  function isEmptyValue(v) {
    if (v === undefined || v === null || v === "") return true;
    if (Array.isArray(v)) return v.length === 0;
    if (isPlainObject(v)) {
      for (var k in v) {
        if (hasProp(v, k) && !isEmptyValue(v[k])) return false;
      }
      return true;
    }
    return false;
  }

  /* sd-app 的 getSubjRec 会在渲染时创建空壳记录；只有真正有内容的学科记录才算用户修改 */
  function isDefaultRecord(rec) {
    if (!isPlainObject(rec)) return true;
    for (var k in rec) {
      if (!hasProp(rec, k)) continue;
      if (k === "lastChapter") { if (rec[k] && rec[k] !== "all") return false; continue; }
      if (k === "lastQid" || k === "lastLesson" || k === "lesson") { if (rec[k]) return false; continue; }
      if (!isEmptyValue(rec[k])) return false;
    }
    return true;
  }

  function normalizeRecords(records) {
    var out = {};
    if (!isPlainObject(records)) return out;
    for (var sid in records) {
      if (!hasProp(records, sid)) continue;
      if (!isDefaultRecord(records[sid])) out[sid] = records[sid];
    }
    return out;
  }

  function canonRecordsJSON(records) {
    return stableStringify(normalizeRecords(records));
  }

  function recordsEqual(a, b) {
    return canonRecordsJSON(a) === canonRecordsJSON(b);
  }

  function getRev() {
    var raw = lsGet(SYNC_KEY);
    var v = parseInt(raw || "0", 10);
    return isFinite(v) && v > 0 ? v : 0;
  }
  function setRev(v) { return lsSet(SYNC_KEY, String(v | 0)); }
  function getOwner() {
    var v = lsGet(OWNER_KEY);
    return v === null ? "" : String(v);
  }
  function setOwner(v) {
    if (v) lsSet(OWNER_KEY, String(v));
    else lsRemove(OWNER_KEY);
  }
  function getVerifiedRev() {
    var raw = lsGet(VERIFIED_KEY);
    if (raw === null || raw === undefined || raw === "") return -1;
    var v = parseInt(raw, 10);
    return isFinite(v) ? v : -1;
  }
  function setVerifiedRev(v) { return lsSet(VERIFIED_KEY, String(v | 0)); }
  function clearVerified() { lsRemove(VERIFIED_KEY); }

  function tokenSub(token) {
    try {
      var part = String(token || "").split(".")[1] || "";
      part = part.replace(/-/g, "+").replace(/_/g, "/");
      while (part.length % 4) part += "=";
      var payload = JSON.parse(atob(part));
      return payload && payload.sub !== undefined ? String(payload.sub) : "";
    } catch (e) { return ""; }
  }

  /* ---------- 快照元数据 / 待上传修改 ---------- */
  function getSnapshotMeta() {
    var m = readJSONKey(SNAP_KEY);
    return m && m.v === SNAP_SCHEMA && isPlainObject(m) ? m : null;
  }
  function writeSnapshotMeta(owner, rev, rawText, pendingFlag, extra) {
    var text = String(rawText);
    var meta = {
      v: SNAP_SCHEMA,
      owner: String(owner),
      rev: rev | 0,
      hash: checksum(text),
      len: text.length,
      pending: !!pendingFlag,
      at: Date.now()
    };
    if (extra) for (var k in extra) if (hasProp(extra, k)) meta[k] = extra[k];
    return lsSet(SNAP_KEY, JSON.stringify(meta)) ? meta : null;
  }

  function pendingKey(owner) { return PENDING_PREFIX + String(owner || ""); }

  function readPending(owner) {
    if (!owner) return null;
    var p = readJSONKey(pendingKey(owner));
    if (!p || p.v !== SNAP_SCHEMA || String(p.owner) !== String(owner)) return null;
    if (!isPlainObject(p.records)) return null;
    if (typeof p.seq !== "number" || !isFinite(p.seq) || p.seq < 0) return null;
    var text = JSON.stringify(p.records);
    if (p.hash !== checksum(text) || p.len !== text.length) return null;
    return {
      v: SNAP_SCHEMA,
      owner: String(owner),
      seq: p.seq | 0,
      baseRev: Number(p.baseRev) || 0,
      records: p.records
    };
  }

  function writePending(owner, seq, baseRev, records) {
    if (!owner) return false;
    var text;
    try { text = JSON.stringify(records); } catch (e) { return false; }
    var p = {
      v: SNAP_SCHEMA,
      owner: String(owner),
      seq: seq | 0,
      baseRev: baseRev | 0,
      hash: checksum(text),
      len: text.length,
      records: records,
      at: Date.now()
    };
    return lsSet(pendingKey(owner), JSON.stringify(p));
  }

  function removePending(owner) {
    if (owner) lsRemove(pendingKey(owner));
  }

  /* 只有归属当前账号、版本与 verified 一致、校验和匹配、可解析且（rev>0 时）非空的本地记录才算完整副本 */
  function inspectLocal(owner) {
    var raw = lsGet(window.STORAGE_KEY);
    var parsed = raw !== null ? parseRecords(raw) : null;
    var meta = getSnapshotMeta();
    var storedOwner = getOwner();
    var verified = getVerifiedRev();
    var rev = getRev();
    var nonEmpty = !!(parsed && Object.keys(normalizeRecords(parsed)).length);
    var valid = false;
    if (raw !== null && parsed && storedOwner && storedOwner === owner && meta &&
        String(meta.owner) === String(owner) && meta.rev === rev && verified === rev &&
        meta.hash === checksum(raw) && meta.len === raw.length && (rev <= 0 || nonEmpty)) {
      valid = true;
    }
    return {
      raw: raw, parsed: parsed, meta: meta, owner: storedOwner, rev: rev,
      verified: verified, nonEmpty: nonEmpty, valid: valid,
      pending: !!(valid && meta && meta.pending)
    };
  }

  function backupLegacy(raw) {
    var existing = readJSONKey(LEGACY_BACKUP_KEY);
    if (existing && existing.raw === raw) return existing;
    var rec = { v: 1, owner: "legacy:unowned", legacy: true, at: Date.now(), bytes: raw.length, raw: raw };
    lsSet(LEGACY_BACKUP_KEY, JSON.stringify(rec));
    lsSet("sd_cloud_legacy_unowned", JSON.stringify({ backupKey: LEGACY_BACKUP_KEY, at: rec.at, bytes: rec.bytes }));
    return rec;
  }

  function backupUnverified(raw, owner) {
    if (typeof raw !== "string" || !raw) return;
    var prev = readJSONKey(UNVERIFIED_BACKUP_KEY);
    if (prev && prev.raw === raw) return;
    lsSet(UNVERIFIED_BACKUP_KEY, JSON.stringify({ v: 1, owner: String(owner || ""), at: Date.now(), bytes: raw.length, raw: raw }));
  }

  function backupUnderOwner(owner, raw) {
    if (!owner || typeof raw !== "string" || !raw) return;
    var key = "sd_cloud_backup_" + String(owner);
    var prev = lsGet(key);
    if (prev === raw) return;
    lsSet(key, JSON.stringify({ v: 1, owner: String(owner), at: Date.now(), bytes: raw.length, raw: raw }));
  }

  function saveConflictBackup(owner, rev, serverRecords, localRecords) {
    try {
      var payload = {
        v: 1, at: Date.now(), owner: String(owner || ""), rev: rev | 0,
        server: serverRecords || {}, local: localRecords || {}
      };
      lsSet(CONFLICT_BACKUP_PREFIX + String(owner || ""), JSON.stringify(payload));
    } catch (e) {}
  }

  function resetSessionMemory() {
    sync.restoreOk = false;
    sync.switching = false;
    sync.dirty = false;
    sync.editSeq = 0;
    sync.pendingRecords = null;
    sync.cleanNormJSON = "{}";
    sync.lastRawJSON = lsGet(window.STORAGE_KEY);
    sync.pullPromise = null;
    sync.pushPromise = null;
    sync.verifiedAt = 0;
    sync.verifiedOwner = "";
    sync.verifiedEpoch = -1;
    sync.conflictRetries = 0;
    sync.conflictFrozen = false;
    sync.conflictDetail = "";
  }

  function invalidateRecentVerify() {
    sync.verifiedAt = 0;
    sync.verifiedOwner = "";
    sync.verifiedEpoch = -1;
  }

  function markRecentVerify(owner) {
    sync.verifiedAt = Date.now();
    sync.verifiedOwner = String(owner || sync.owner || "");
    sync.verifiedEpoch = sync.epoch;
  }

  function loadPendingIntoState(owner) {
    var pend = readPending(owner);
    if (!pend) return;
    var norm = normalizeRecords(pend.records);
    if (!Object.keys(norm).length) { removePending(owner); return; }
    sync.dirty = true;
    sync.pendingRecords = norm;
    sync.editSeq = Math.max(sync.editSeq, pend.seq || 1);
  }

  function renderStudy() {
    /* 只在总览视图重绘总览；练习/讲义恢复时由各自渲染器负责，避免误触发 overview 内容就绪事件 */
    var st = window.state || {};
    if (!st.view || st.view === "overview") {
      if (typeof window.renderOverview === "function") { try { window.renderOverview(); } catch (e) {} }
    }
    if (typeof window.updateWrongBadge === "function") { try { window.updateWrongBadge(); } catch (e) {} }
  }

  /* 读取本地 studydesk 记录前的归属 / 完整性处理 */
  function prepareForAccount(sub) {
    var raw = lsGet(window.STORAGE_KEY);
    var parsed = raw !== null ? parseRecords(raw) : null;
    var storedOwner = getOwner();
    var meta = getSnapshotMeta();
    var verified = getVerifiedRev();
    var rev = getRev();
    var nonEmpty = !!(parsed && Object.keys(normalizeRecords(parsed)).length);
    sync.legacyNotice = "";
    if (raw !== null && parsed && nonEmpty) {
      if (!storedOwner) {
        /* 旧版无归属本地进度：保留备份并明确标记为未归属，禁止直接上传到当前账号 */
        backupLegacy(raw);
        lsRemove(window.STORAGE_KEY);
        lsRemove(SNAP_KEY);
        clearVerified();
        lsRemove(SYNC_KEY);
        window.allRecords = {};
        sync.lastRawJSON = null;
        sync.legacyNotice = "检测到旧版未绑定账号的本地进度，已另存备份，未上传到当前账号";
        log(sync.legacyNotice);
        notifyUser(sync.legacyNotice);
        return;
      }
      if (storedOwner !== sub) {
        backupUnderOwner(storedOwner, raw);
        lsRemove(window.STORAGE_KEY);
        lsRemove(SNAP_KEY);
        clearVerified();
        lsRemove(SYNC_KEY);
        window.allRecords = {};
        sync.lastRawJSON = null;
        return;
      }
      /* storedOwner === sub */
      if (meta && String(meta.owner) === String(sub) && meta.rev === rev && verified === rev &&
          meta.hash === checksum(raw) && meta.len === raw.length) {
        return; /* 完整有效的本地副本 */
      }
      if (!meta && verified === rev && rev > 0) {
        /* 旧版 T2d 只校验了 owner/rev/verified：内容完整可解析时迁移为带校验和快照；
           若之后拿到同版本缺失时仍会走完整 GET（因为记录非空才迁移），若服务端更新则合并本地避免丢改动 */
        writeSnapshotMeta(sub, rev, raw, false, { migrated: true });
        return;
      }
      /* 归属当前账号但完整性/元数据不一致：备份原始内容，不当成已同步副本，也不自动上传 */
      backupUnverified(raw, sub);
      lsRemove(window.STORAGE_KEY);
      lsRemove(SNAP_KEY);
      clearVerified();
      lsRemove(SYNC_KEY);
      window.allRecords = {};
      sync.lastRawJSON = null;
      return;
    }
    /* 本地无记录 / 空记录 / 不可解析 */
    if (storedOwner && storedOwner !== sub) {
      if (raw) backupUnderOwner(storedOwner, raw);
      lsRemove(SNAP_KEY);
      clearVerified();
      lsRemove(SYNC_KEY);
      window.allRecords = {};
      sync.lastRawJSON = null;
      return;
    }
    if (storedOwner === sub || !storedOwner) {
      if (raw !== null && !parsed && raw !== "{}") backupUnverified(raw, sub);
      /* 只有 verified/rev/owner 而记录缺失或为空：清掉孤儿确认信息，必须完整 GET 恢复 */
      lsRemove(SNAP_KEY);
      clearVerified();
      lsRemove(SYNC_KEY);
      if (window.allRecords && Object.keys(normalizeRecords(window.allRecords)).length) {
        window.allRecords = {};
      }
      sync.lastRawJSON = raw;
    }
  }

  function startAccount(sub) {
    sync.epoch += 1;
    clearPushTimer();
    sync.pullPromise = null;
    sync.pushPromise = null;
    prepareForAccount(sub);
    resetSessionMemory();
    sync.owner = sub;
    setOwner(sub);
    loadPendingIntoState(sub);
    sync.identityOk = true;
    sync.sessionActive = true;
    sync.restoreOk = false;
    sync.switching = false;
    sync.lastRawJSON = lsGet(window.STORAGE_KEY);
    var loc = inspectLocal(sub);
    if (loc.valid && loc.parsed && !loc.pending) sync.cleanNormJSON = canonRecordsJSON(loc.parsed);
    /* 若旧版/无归属/损坏记录已被隔离，立即用清空后的状态重绘，避免界面继续显示未归属进度 */
    renderStudy();
    return true;
  }

  /* 切账号：上一账号未上传修改已按 owner 存在独立 pending 键中；清空活动副本，等待新账号全量恢复 */
  function switchAccount(sub) {
    var old = sync.owner;
    if (old && sync.dirty && sync.pendingRecords && !readPending(old)) {
      writePending(old, sync.editSeq || 1, getRev(), sync.pendingRecords);
    }
    sync.epoch += 1;
    clearPushTimer();
    sync.pullPromise = null;
    sync.pushPromise = null;
    lsRemove(window.STORAGE_KEY);
    lsRemove(SNAP_KEY);
    lsRemove(VERIFIED_KEY);
    lsRemove(SYNC_KEY);
    lsRemove(OWNER_KEY);
    window.allRecords = {};
    if (typeof window.__sdSyncLastRecordJSON === "function") window.__sdSyncLastRecordJSON(null);
    resetSessionMemory();
    sync.owner = sub;
    setOwner(sub);
    loadPendingIntoState(sub);
    sync.identityOk = true;
    sync.sessionActive = true;
    sync.restoreOk = false;
    sync.switching = true;
    renderStudy();
    log("account switched: local active snapshot cleared, awaiting full restore");
  }

  function ensureSessionFromToken() {
    if (sync.sessionActive) {
      return !!(cfg.enabled && sync.identityOk && sync.owner && tokenSub(cfg.token) === sync.owner);
    }
    if (!cfg.enabled) return false;
    var sub = tokenSub(cfg.token);
    if (!sub) { sync.identityOk = false; return false; }
    if (!sync.owner) {
      startAccount(sub);
    } else if (sync.owner !== sub) {
      switchAccount(sub);
    } else {
      sync.epoch += 1;
      clearPushTimer();
      sync.pullPromise = null;
      sync.pushPromise = null;
      invalidateRecentVerify();
      sync.identityOk = true;
      sync.sessionActive = true;
    }
    return true;
  }

  /* 原子提交本地快照：写记录 → 校验元数据 → rev/verified；任何一步写入失败都回滚并保持可重试 */
  function commitSnapshot(owner, records, rev, pendingFlag) {
    rev = rev | 0;
    var prevRaw = lsGet(window.STORAGE_KEY);
    var prevMeta = lsGet(SNAP_KEY);
    var prevRev = lsGet(SYNC_KEY);
    var prevVerified = lsGet(VERIFIED_KEY);
    var prevPendingRaw = owner ? lsGet(pendingKey(owner)) : null;
    var text;
    try { text = JSON.stringify(records); } catch (e) { return null; }
    var rollback = function () {
      if (prevRaw === null) lsRemove(window.STORAGE_KEY); else lsSet(window.STORAGE_KEY, prevRaw);
      if (prevMeta === null) lsRemove(SNAP_KEY); else lsSet(SNAP_KEY, prevMeta);
      if (prevRev === null) lsRemove(SYNC_KEY); else lsSet(SYNC_KEY, prevRev);
      if (prevVerified === null) lsRemove(VERIFIED_KEY); else lsSet(VERIFIED_KEY, prevVerified);
      if (owner) {
        if (prevPendingRaw === null) lsRemove(pendingKey(owner));
        else lsSet(pendingKey(owner), prevPendingRaw);
      }
    };
    if (!lsSet(window.STORAGE_KEY, text)) { rollback(); return null; }
    if (typeof window.__sdSyncLastRecordJSON === "function") window.__sdSyncLastRecordJSON(text);
    var meta = writeSnapshotMeta(owner, rev, text, pendingFlag);
    if (!meta) { rollback(); return null; }
    if (!setRev(rev) || !setVerifiedRev(rev)) { rollback(); return null; }
    if (pendingFlag) {
      if (sync.editSeq < 1) sync.editSeq = 1;
      if (!writePending(owner, sync.editSeq, rev, records)) { rollback(); return null; }
    } else {
      removePending(owner);
    }
    return { text: text, hash: meta.hash, meta: meta };
  }

  /* ---------- 冲突合并：保留服务端与本地两份 ---------- */
  var MAP_FIELDS = {
    done: 1, fav: 1, userAns: 1, userReasons: 1, manualWrong: 1, wrongMeta: 1,
    paperStates: 1, studyNotes: 1
  };
  var POSITION_FIELDS = { lastQid: 1, lastChapter: 1, lastLesson: 1, lesson: 1 };

  function addConflict(S, field, subKey, serverValue, localValue) {
    if (!isPlainObject(S.__sdConflicts)) S.__sdConflicts = {};
    var store = S.__sdConflicts[field];
    if (!isPlainObject(store)) store = S.__sdConflicts[field] = {};
    var entry = { server: deepClone(serverValue), local: deepClone(localValue), at: Date.now() };
    if (subKey === null || subKey === undefined) store["_"] = entry;
    else store[String(subKey)] = entry;
  }

  function mergeConflictStores(a, b) {
    var out = isPlainObject(a) ? deepClone(a) : {};
    if (!isPlainObject(b)) return out;
    for (var f in b) {
      if (!hasProp(b, f)) continue;
      if (!isPlainObject(out[f]) || !isPlainObject(b[f])) {
        if (out[f] === undefined) out[f] = deepClone(b[f]);
        continue;
      }
      for (var k in b[f]) {
        if (hasProp(b[f], k) && out[f][k] === undefined) out[f][k] = deepClone(b[f][k]);
      }
    }
    return out;
  }

  function unionArrays(a, b) {
    var out = [], seen = {};
    var i, key;
    for (i = 0; i < a.length; i++) {
      key = stableStringify(a[i]);
      if (!seen[key]) { seen[key] = 1; out.push(deepClone(a[i])); }
    }
    for (i = 0; i < b.length; i++) {
      key = stableStringify(b[i]);
      if (!seen[key]) { seen[key] = 1; out.push(deepClone(b[i])); }
    }
    return out;
  }

  function mergeSubject(serverRec, localRec) {
    var S = deepClone(serverRec);
    var conflicts = 0;
    var k, lv, sv;
    for (k in localRec) {
      if (!hasProp(localRec, k)) continue;
      lv = localRec[k];
      sv = S[k];
      if (k === "__sdConflicts") {
        S[k] = mergeConflictStores(sv, lv);
        continue;
      }
      if (sv === undefined) { S[k] = deepClone(lv); continue; }
      if (deepEqual(lv, sv)) continue;
      if (MAP_FIELDS[k] && isPlainObject(lv) && isPlainObject(sv)) {
        for (var id in lv) {
          if (!hasProp(lv, id)) continue;
          if (!hasProp(sv, id)) { sv[id] = deepClone(lv[id]); continue; }
          if (deepEqual(lv[id], sv[id])) continue;
          addConflict(S, k, id, sv[id], lv[id]);
          sv[id] = deepClone(lv[id]);
          conflicts++;
        }
        S[k] = sv;
      } else if (Array.isArray(lv) && Array.isArray(sv)) {
        S[k] = unionArrays(sv, lv);
      } else if (isPlainObject(lv) && isPlainObject(sv)) {
        /* 未登记的对象字段：按键合并，新增键保留，同键不同值两份都保留 */
        for (var gid in lv) {
          if (!hasProp(lv, gid)) continue;
          if (!hasProp(sv, gid)) { sv[gid] = deepClone(lv[gid]); continue; }
          if (deepEqual(lv[gid], sv[gid])) continue;
          addConflict(S, k, gid, sv[gid], lv[gid]);
          sv[gid] = deepClone(lv[gid]);
          conflicts++;
        }
        S[k] = sv;
      } else if (POSITION_FIELDS[k]) {
        if (lv !== undefined && lv !== null && lv !== "") S[k] = deepClone(lv);
      } else {
        addConflict(S, k, null, sv, lv);
        S[k] = deepClone(lv);
        conflicts++;
      }
    }
    return { record: S, conflicts: conflicts };
  }

  // 冲突合并：以服务端为底、保留本地改动；同题答题/笔记/试卷等无法自动决断的冲突两份都保留
  function mergeRecords(serverRecs, localRecs) {
    var out = {};
    var conflicts = 0;
    serverRecs = isPlainObject(serverRecs) ? serverRecs : {};
    localRecs = isPlainObject(localRecs) ? localRecs : {};
    var sid;
    for (sid in serverRecs) if (hasProp(serverRecs, sid)) out[sid] = deepClone(serverRecs[sid]);
    for (sid in localRecs) {
      if (!hasProp(localRecs, sid)) continue;
      var L = localRecs[sid];
      if (!isPlainObject(L) || isDefaultRecord(L)) continue;
      if (!hasProp(out, sid) || !isPlainObject(out[sid])) { out[sid] = deepClone(L); continue; }
      var res = mergeSubject(out[sid], L);
      conflicts += res.conflicts;
      out[sid] = res.record;
    }
    return { records: out, conflictCount: conflicts };
  }

  /* ---------- 云同步：拉取（有界超时取消，杜绝弱网永久挂起） ---------- */
  function apiFetch(path, opt) {
    opt = opt || {};
    var headers = { "Content-Type": "application/json" };
    if (opt.headers) for (var hk in opt.headers) if (hasProp(opt.headers, hk)) headers[hk] = opt.headers[hk];
    if (cfg.token) headers.Authorization = "Bearer " + cfg.token;
    var method = opt.method || "GET";
    var timeoutMs = Number(opt.timeoutMs) > 0 ? Number(opt.timeoutMs) : (method === "PUT" ? 25000 : 12000);
    var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs) : null;
    var init = {
      method: method,
      headers: headers,
      body: opt.body ? JSON.stringify(opt.body) : undefined,
      credentials: "omit"
    };
    if (ctrl) init.signal = ctrl.signal;
    if (opt.keepalive) init.keepalive = true;
    var clear = function () { if (timer) { clearTimeout(timer); timer = null; } };
    return fetch(cfg.apiBase + path, init).then(
      function (res) { clear(); return res; },
      function (err) { clear(); throw err; }
    );
  }

  function recordsJSON() {
    try { return JSON.stringify(window.allRecords || {}); } catch (e) { return "{}"; }
  }

  function sessionCurrent(epoch, owner) {
    return !!(sync.sessionActive && cfg.enabled && sync.identityOk && sync.owner === owner &&
      sync.epoch === epoch && tokenSub(cfg.token) === owner);
  }

  function canReuseRecentVerify(opts, owner) {
    if (opts && (opts.forceFull || opts.fresh)) return false;
    if (!sync.verifiedAt || Date.now() - sync.verifiedAt > RECENT_VERIFY_MS) return false;
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return false;
    if (!cfg.enabled || !sync.sessionActive || !sync.identityOk || !sync.restoreOk || sync.switching) return false;
    if (!owner || sync.owner !== owner || tokenSub(cfg.token) !== owner) return false;
    if (sync.verifiedOwner !== owner || sync.verifiedEpoch !== sync.epoch) return false;
    if (sync.dirty || sync.pendingRecords || sync.pushPromise) return false;
    if (readPending(owner)) return false;
    var local = inspectLocal(owner);
    if (!local.valid || local.pending || !local.raw || local.parsed === null) return false;
    if (local.meta && local.meta.pending) return false;
    if (local.rev !== getVerifiedRev()) return false;
    return true;
  }

  function applyNotModified(owner) {
    var local = inspectLocal(owner);
    if (!local.valid) return false;
    sync.restoreOk = true;
    sync.switching = false;
    if (!local.pending && local.parsed && !sync.dirty) sync.cleanNormJSON = canonRecordsJSON(local.parsed);
    if (local.meta && local.meta.pending) {
      var pend = readPending(owner);
      if (pend) {
        var normP = normalizeRecords(pend.records);
        if (Object.keys(normP).length) {
          sync.dirty = true;
          sync.pendingRecords = normP;
          if (pend.seq > sync.editSeq) sync.editSeq = pend.seq;
        }
      } else if (!sync.dirty && local.parsed) {
        var normL = normalizeRecords(local.parsed);
        if (Object.keys(normL).length) {
          sync.dirty = true;
          sync.pendingRecords = normL;
          if (sync.editSeq < 1) sync.editSeq = 1;
        }
      }
    }
    if (sync.dirty) {
      invalidateRecentVerify();
      status("syncing");
      schedulePush(0);
    } else {
      markRecentVerify(owner);
      status("synced", sync.legacyNotice || "");
    }
    return true;
  }

  function applyFullResponse(owner, data) {
    if (!data || typeof data.rev !== "number" || !isFinite(data.rev) || data.rev < 0 || !isPlainObject(data.records)) {
      sync.restoreOk = false;
      invalidateRecentVerify();
      status("offline", "同步响应格式无效，已保留本地数据");
      return;
    }
    var serverRev = data.rev | 0;
    var serverRecs = normalizeRecords(data.records);

    var localEdits = null;
    var pend = readPending(owner);
    if (sync.dirty && sync.pendingRecords) localEdits = sync.pendingRecords;
    else if (pend) localEdits = normalizeRecords(pend.records);
    else {
      var local = inspectLocal(owner);
      if (local.valid && local.parsed && (local.pending || (local.meta && local.meta.migrated))) {
        localEdits = normalizeRecords(local.parsed);
      }
    }
    if (pend && pend.seq > sync.editSeq) sync.editSeq = pend.seq;

    var merged, conflictCount = 0;
    if (localEdits && Object.keys(localEdits).length) {
      var mr = mergeRecords(serverRecs, localEdits);
      merged = normalizeRecords(mr.records);
      conflictCount = mr.conflictCount;
    } else {
      merged = serverRecs;
    }
    var stillDirty = !recordsEqual(merged, serverRecs);
    if (stillDirty && sync.editSeq < 1) sync.editSeq = 1;

    var committed = commitSnapshot(owner, merged, serverRev, stillDirty);
    if (!committed) {
      sync.restoreOk = false;
      invalidateRecentVerify();
      status("offline", "恢复失败：本地存储不可用，已保留原数据，可重试");
      return;
    }
    window.allRecords = merged;
    sync.cleanNormJSON = canonRecordsJSON(serverRecs);
    sync.lastRawJSON = committed.text;
    sync.dirty = stillDirty;
    sync.pendingRecords = stillDirty ? merged : null;
    sync.restoreOk = true;
    sync.switching = false;
    if (!stillDirty) markRecentVerify(owner); else invalidateRecentVerify();
    if (!stillDirty) { sync.conflictRetries = 0; sync.conflictFrozen = false; sync.conflictDetail = ""; }
    if (conflictCount) saveConflictBackup(owner, serverRev, serverRecs, localEdits);
    renderStudy();
    log("pulled rev", serverRev, "dirty:", stillDirty, "conflicts:", conflictCount);
    if (stillDirty) {
      status("syncing");
      schedulePush(conflictCount ? 0 : 50);
    } else {
      status("synced", sync.legacyNotice || "");
    }
  }

  function pull(opts) {
    if (!cfg.enabled) return Promise.resolve();
    if (!ensureSessionFromToken()) {
      status("offline", "无法确认当前账号，已阻止自动同步");
      return Promise.resolve();
    }
    if (sync.pullPromise) return sync.pullPromise;
    if (canReuseRecentVerify(opts, sync.owner)) {
      /* 同账号、同 epoch、无待同步修改、在线且刚完整验证成功：复用之，不重复 GET */
      log("reuse recent verified state", sync.owner);
      status("synced", sync.legacyNotice || "");
      return Promise.resolve();
    }
    var epoch = sync.epoch, owner = sync.owner;
    status("syncing");
    var local = inspectLocal(owner);
    var cond = !(opts && opts.forceFull) && local.valid && local.rev > 0;
    var sentRev = local.rev;
    var sentHash = local.raw !== null ? checksum(local.raw) : "";
    var tracked;
    var chain = apiFetch("/study/sync", cond ? { headers: { "If-None-Match": '"sd-' + sentRev + '"' } } : null)
      .then(function (r) {
        if (!sessionCurrent(epoch, owner)) return { stale: true };
        if (r.status === 304) {
          if (!cond) throw new Error("HTTP 304");
          var again = inspectLocal(owner);
          if (!again.valid || again.rev !== sentRev || again.raw === null || checksum(again.raw) !== sentHash) {
            return { needFull: true };
          }
          return { notModified: true };
        }
        if (!r.ok) {
          if (typeof r.text === "function") {
            return r.text().then(function (t) {
              throw new Error("HTTP " + r.status + " " + String(t || "").slice(0, 120));
            }, function () { throw new Error("HTTP " + r.status); });
          }
          throw new Error("HTTP " + r.status);
        }
        return r.json().then(function (data) { return { data: data }; }, function () {
          throw new Error("同步响应解析失败");
        });
      })
      .then(function (res) {
        if (sync.pullPromise !== tracked) return;
        if (!res || res.stale || !sessionCurrent(epoch, owner)) return;
        if (res.needFull) {
          sync.pullPromise = null;
          return pull({ forceFull: true });
        }
        if (res.notModified) {
          if (!applyNotModified(owner)) {
            sync.pullPromise = null;
            return pull({ forceFull: true });
          }
          return;
        }
        applyFullResponse(owner, res.data);
      })
      .catch(function (e) {
        if (sync.pullPromise !== tracked) return;
        if (sessionCurrent(epoch, owner)) {
          /* 恢复/刷新失败：阻止默认记录 PUT 与退出 flush，直到下一次成功恢复 */
          sync.restoreOk = false;
          invalidateRecentVerify();
          status("offline", String(e && e.message || e));
        }
      });
    tracked = chain.then(function () {
      if (sync.pullPromise === tracked) sync.pullPromise = null;
    }, function () {
      if (sync.pullPromise === tracked) sync.pullPromise = null;
    });
    sync.pullPromise = tracked;
    return tracked;
  }

  function canUpload() {
    return !!(cfg.enabled && sync.sessionActive && sync.identityOk && sync.owner &&
      tokenSub(cfg.token) === sync.owner && sync.restoreOk && !sync.switching);
  }

  function buildPendingPayload(owner) {
    if (sync.dirty && sync.pendingRecords) return normalizeRecords(sync.pendingRecords);
    var pend = readPending(owner);
    if (pend) return normalizeRecords(pend.records);
    if (sync.dirty) return normalizeRecords(window.allRecords || {});
    return null;
  }

  function schedulePush(delay) {
    if (!cfg.enabled) return;
    clearPushTimer();
    if (typeof setTimeout !== "function") return;
    pushTimer = setTimeout(function () {
      pushTimer = null;
      if (!cfg.enabled) return;
      if (!sync.restoreOk || !canUpload()) {
        if (sync.dirty && sync.identityOk && sync.sessionActive && !sync.pullPromise) {
          pull().then(function () {
            if (sync.dirty && sync.restoreOk && canUpload()) schedulePush(0);
          });
        }
        return;
      }
      push();
    }, typeof delay === "number" ? delay : PUSH_DEBOUNCE_MS);
  }

  /* ---------- 云同步：推送 ---------- */
  function push() {
    return pushCore(false);
  }

  function pushWithKeepalive() {
    return pushCore(true);
  }

  function handlePushError(snapshot, msg) {
    if (sync.owner !== snapshot.owner) return;
    status("offline", msg || "同步失败（已存本地）");
  }

  function handlePushSuccess(snapshot, data) {
    if (sync.owner !== snapshot.owner) return;
    var newRev = data.rev | 0;
    if (sync.editSeq !== snapshot.seq) {
      /* PUT 在途又有本地修改：保留为下一批待发，基线推进到新 rev */
      var latest = sync.pendingRecords ? normalizeRecords(sync.pendingRecords) : normalizeRecords(window.allRecords || {});
      var raw = lsGet(window.STORAGE_KEY);
      if (raw === null) raw = snapshot.json;
      var prevMeta = lsGet(SNAP_KEY);
      var prevRev = lsGet(SYNC_KEY);
      var prevVerified = lsGet(VERIFIED_KEY);
      var prevPending = lsGet(pendingKey(snapshot.owner));
      var meta = writeSnapshotMeta(snapshot.owner, newRev, raw, true);
      if (meta && setRev(newRev) && setVerifiedRev(newRev) &&
          writePending(snapshot.owner, sync.editSeq, newRev, latest)) {
        sync.cleanNormJSON = canonRecordsJSON(snapshot.records);
        sync.pendingRecords = latest;
        sync.dirty = true;
        sync.restoreOk = true;
        markRecentVerify(snapshot.owner);
        sync.conflictRetries = 0;
        status("syncing");
        schedulePush(0);
      } else {
        if (prevMeta === null) lsRemove(SNAP_KEY); else lsSet(SNAP_KEY, prevMeta);
        if (prevRev === null) lsRemove(SYNC_KEY); else lsSet(SYNC_KEY, prevRev);
        if (prevVerified === null) lsRemove(VERIFIED_KEY); else lsSet(VERIFIED_KEY, prevVerified);
        if (prevPending === null) lsRemove(pendingKey(snapshot.owner)); else lsSet(pendingKey(snapshot.owner), prevPending);
        handlePushError(snapshot, "同步已提交但本地快照更新失败，请重试");
      }
      return;
    }
    /* 无更新的本地修改：本次推送内容即服务端最新 rev，先原子落盘再标记 verified */
    var prevRaw = lsGet(window.STORAGE_KEY);
    var prevMeta = lsGet(SNAP_KEY);
    var prevRev = lsGet(SYNC_KEY);
    var prevVerified = lsGet(VERIFIED_KEY);
    if (!lsSet(window.STORAGE_KEY, snapshot.json)) {
      handlePushError(snapshot, "同步已提交但本地保存失败，请重试");
      return;
    }
    var newMeta = writeSnapshotMeta(snapshot.owner, newRev, snapshot.json, false);
    if (!newMeta || !setRev(newRev) || !setVerifiedRev(newRev)) {
      if (prevRaw === null) lsRemove(window.STORAGE_KEY); else lsSet(window.STORAGE_KEY, prevRaw);
      if (prevMeta === null) lsRemove(SNAP_KEY); else lsSet(SNAP_KEY, prevMeta);
      if (prevRev === null) lsRemove(SYNC_KEY); else lsSet(SYNC_KEY, prevRev);
      if (prevVerified === null) lsRemove(VERIFIED_KEY); else lsSet(VERIFIED_KEY, prevVerified);
      handlePushError(snapshot, "同步已提交但本地校验信息写入失败，请重试");
      return;
    }
    if (typeof window.__sdSyncLastRecordJSON === "function") window.__sdSyncLastRecordJSON(snapshot.json);
    removePending(snapshot.owner);
    window.allRecords = snapshot.records;
    sync.lastRawJSON = snapshot.json;
    sync.cleanNormJSON = canonRecordsJSON(snapshot.records);
    sync.dirty = false;
    sync.pendingRecords = null;
    sync.restoreOk = true;
    sync.switching = false;
    markRecentVerify(snapshot.owner);
    sync.conflictRetries = 0;
    sync.conflictFrozen = false;
    sync.conflictDetail = "";
    status("synced", sync.legacyNotice || "");
  }

  function handleConflict(snapshot, data) {
    if (!data || !isPlainObject(data.records)) {
      handlePushError(snapshot, "冲突响应格式无效");
      return;
    }
    var conflictRev = typeof data.rev === "number" && isFinite(data.rev) && data.rev >= 0 ? (data.rev | 0) : getRev();
    var remote = normalizeRecords(data.records);
    var local;
    if (sync.dirty && sync.pendingRecords) local = normalizeRecords(sync.pendingRecords);
    else if (sync.editSeq !== snapshot.seq) local = normalizeRecords(window.allRecords || {});
    else local = normalizeRecords(snapshot.records);
    var mergedRes = mergeRecords(remote, local);
    var merged = normalizeRecords(mergedRes.records);
    var stillDirty = !recordsEqual(merged, remote);
    if (sync.editSeq < snapshot.seq) sync.editSeq = snapshot.seq;
    if (stillDirty && sync.editSeq < 1) sync.editSeq = 1;

    saveConflictBackup(snapshot.owner, conflictRev, remote, local);
    var committed = commitSnapshot(snapshot.owner, merged, conflictRev, stillDirty);
    if (!committed) {
      sync.restoreOk = false;
      invalidateRecentVerify();
      status("offline", "冲突合并结果无法写入本地，已保留原数据，可重试");
      return;
    }
    window.allRecords = merged;
    sync.lastRawJSON = committed.text;
    sync.cleanNormJSON = canonRecordsJSON(remote);
    sync.pendingRecords = stillDirty ? merged : null;
    sync.restoreOk = true;
    sync.switching = false;
    if (!stillDirty) markRecentVerify(snapshot.owner); else invalidateRecentVerify();
    renderStudy();
    if (!stillDirty) {
      sync.dirty = false;
      sync.conflictRetries = 0;
      sync.conflictFrozen = false;
      sync.conflictDetail = "";
      status("synced", sync.legacyNotice || "");
      return;
    }
    sync.dirty = true;
    sync.conflictRetries = (sync.conflictRetries || 0) + 1;
    if (sync.conflictRetries <= MAX_CONFLICT_RETRIES) {
      /* 合并后基于最新 rev 有限次重试 */
      status("syncing");
      schedulePush(0);
    } else {
      sync.conflictFrozen = true;
      sync.conflictDetail = "多次同步冲突，已保留本地与远端两份备份，请检查或导出备份后重试";
      saveConflictBackup(snapshot.owner, conflictRev, remote, merged);
      notifyUser(sync.conflictDetail);
      status("offline", sync.conflictDetail);
    }
  }

  function pushCore(keepalive) {
    if (!cfg.enabled) return Promise.resolve();
    if (sync.pushPromise) return sync.pushPromise;
    if (!canUpload()) return Promise.resolve();
    if (!sync.dirty) return Promise.resolve();
    if (sync.conflictFrozen) {
      status("offline", sync.conflictDetail || "存在未决冲突，已保留本地与远端两份");
      return Promise.resolve();
    }
    var owner = sync.owner, epoch = sync.epoch;
    var records = buildPendingPayload(owner);
    if (!records) return Promise.resolve();
    var json;
    try { json = JSON.stringify(records); } catch (e) { return Promise.resolve(); }
    if (!Object.keys(records).length && !(sync.restoreOk && sync.cleanNormJSON && sync.cleanNormJSON !== "{}")) {
      sync.dirty = false;
      sync.pendingRecords = null;
      removePending(owner);
      clearPushTimer();
      status("synced", sync.legacyNotice || "");
      return Promise.resolve();
    }
    var bytes = json.length;
    if (typeof TextEncoder !== "undefined") {
      try { bytes = new TextEncoder().encode(json).length; } catch (e) {}
    }
    if (bytes > MAX_PAYLOAD) {
      status("too-large", String(bytes));
      return Promise.resolve();
    }
    var baseRev = getRev() | 0;
    var snapshot = { owner: owner, epoch: epoch, seq: sync.editSeq, baseRev: baseRev, records: records, json: json };
    writePending(owner, snapshot.seq, baseRev, records);
    status("syncing");
    var tracked;
    var chain = apiFetch("/study/sync", {
      method: "PUT",
      body: { records: records, base_rev: baseRev },
      keepalive: !!keepalive && bytes <= 60 * 1024
    })
      .then(function (r) {
        if (!sessionCurrent(snapshot.epoch, snapshot.owner)) return { stale: true };
        if (r.status === 409) {
          if (typeof r.json === "function") {
            return r.json().then(function (d) {
              if (isPlainObject(d) && isPlainObject(d.records)) { d.conflict = true; return { conflict: d }; }
              return { error: "HTTP 409" };
            }, function () { return { error: "HTTP 409" }; });
          }
          return { error: "HTTP 409" };
        }
        if (!r.ok) {
          if (typeof r.text === "function") {
            return r.text().then(function (t) {
              return { error: "HTTP " + r.status + " " + String(t || "").slice(0, 120) };
            }, function () { return { error: "HTTP " + r.status }; });
          }
          return { error: "HTTP " + r.status };
        }
        return r.json().then(function (d) {
          if (isPlainObject(d) && d.conflict) return { conflict: d };
          return { ok: d };
        }, function () { return { error: "同步响应解析失败" }; });
      })
      .then(function (res) {
        if (sync.pushPromise !== tracked) return;
        if (!res || res.stale || !sessionCurrent(snapshot.epoch, snapshot.owner)) return;
        if (res.error) { handlePushError(snapshot, res.error); return; }
        if (res.conflict) { handleConflict(snapshot, res.conflict); return; }
        if (!res.ok || typeof res.ok.rev !== "number") {
          handlePushError(snapshot, "同步响应格式无效");
          return;
        }
        handlePushSuccess(snapshot, res.ok);
      })
      .catch(function (e) {
        if (sync.pushPromise !== tracked) return;
        if (sessionCurrent(snapshot.epoch, snapshot.owner)) {
          handlePushError(snapshot, String(e && e.message || e));
        }
      });
    tracked = chain.then(function () {
      if (sync.pushPromise === tracked) sync.pushPromise = null;
    }, function () {
      if (sync.pushPromise === tracked) sync.pushPromise = null;
    });
    sync.pushPromise = tracked;
    return tracked;
  }

  /* ---------- 接管 saveRecords：本地落盘 + 真实用户修改才置脏 ---------- */
  function onLocalSaveFailed() {
    if (!cfg.enabled || !sync.sessionActive) return;
    status("offline", "本地保存失败，未标记已同步，请允许浏览器存储后重试");
  }

  function onLocalSaved() {
    var raw = null;
    try { raw = localStorage.getItem(window.STORAGE_KEY); } catch (e) { raw = null; }
    if (raw === undefined || raw === null) raw = recordsJSON();
    if (raw === sync.lastRawJSON) return;
    var parsed = parseRecords(raw);
    var prevRaw = sync.lastRawJSON;
    sync.lastRawJSON = raw;
    if (!parsed) return;
    if (!sync.sessionActive || !sync.owner) return;
    var owner = sync.owner;
    var norm = canonRecordsJSON(parsed);
    if (norm !== sync.cleanNormJSON) invalidateRecentVerify();

    if (!cfg.enabled) {
      /* 宿主已登出 / 纯本地：保存到待上传（归属该 owner），重新登录同账号后再同步 */
      if (getOwner() === owner && getVerifiedRev() === getRev() && prevRaw !== null) {
        var lm = getSnapshotMeta();
        if (lm && String(lm.owner) === String(owner) && lm.rev === getRev() && lm.hash === checksum(prevRaw)) {
          if (norm === sync.cleanNormJSON) {
            sync.dirty = false;
            sync.pendingRecords = null;
            removePending(owner);
            writeSnapshotMeta(owner, getRev(), raw, false, lm.migrated ? { migrated: true } : null);
          } else {
            var lr = normalizeRecords(parsed);
            if (Object.keys(lr).length) {
              sync.editSeq += 1;
              sync.dirty = true;
              sync.pendingRecords = lr;
              writePending(owner, sync.editSeq, getRev(), lr);
              writeSnapshotMeta(owner, getRev(), raw, true, lm.migrated ? { migrated: true } : null);
            }
          }
        }
      }
      return;
    }

    var meta = getSnapshotMeta();
    var baseOk = !!(meta && String(meta.owner) === String(owner) && getOwner() === owner &&
      meta.rev === getRev() && getVerifiedRev() === getRev() && prevRaw !== null &&
      meta.hash === checksum(prevRaw));
    if (norm === sync.cleanNormJSON) {
      /* 回到与云端一致的状态，或仅渲染产生的空壳记录：不置脏 */
      sync.dirty = false;
      sync.pendingRecords = null;
      removePending(owner);
      clearPushTimer();
      if (baseOk) writeSnapshotMeta(owner, getRev(), raw, false, meta.migrated ? { migrated: true } : null);
      return;
    }
    var normRecs = normalizeRecords(parsed);
    if (!Object.keys(normRecs).length && !(sync.restoreOk && sync.cleanNormJSON && sync.cleanNormJSON !== "{}")) return;
    sync.editSeq += 1;
    sync.dirty = true;
    sync.conflictRetries = 0;
    sync.conflictFrozen = false;
    sync.conflictDetail = "";
    if (baseOk) {
      writeSnapshotMeta(owner, getRev(), raw, true, meta.migrated ? { migrated: true } : null);
    } else {
      /* 缺少可信的完整基线：不能继续声称该 rev 已验证，下次必须完整 GET 合并 */
      clearVerified();
      lsRemove(SNAP_KEY);
      invalidateRecentVerify();
    }
    sync.pendingRecords = normRecs;
    writePending(owner, sync.editSeq, getRev(), normRecs);
    if (sync.restoreOk && canUpload()) schedulePush();
    else status("offline", "本地修改已保存，等待云端恢复后再同步");
  }

  function hookSaveRecords() {
    var orig = window.saveRecords;
    if (typeof orig !== "function" || orig.__sdHooked) return;
    var wrapped = function () {
      var ok = orig.apply(this, arguments);
      if (ok) onLocalSaved();
      else onLocalSaveFailed();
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
    var sid = st.subjectId || (cur && cur.id) || "";
    /* 优先读取 sd-app 暴露的清单元数据（只加载目录/当前科为占位时也能得到工具条所需能力） */
    var meta = null;
    try { if (typeof window.__sdGetSubjectMeta === "function") meta = window.__sdGetSubjectMeta(sid); } catch (e) {}
    if (!meta && cur && cur.__meta) meta = cur.__meta;
    var hasKb = meta && typeof meta.hasKb === "boolean" ? meta.hasKb : !!(cur && cur.knowledgeBase && cur.knowledgeBase.length);
    var paperCount = 0;
    if (meta && typeof meta.papers === "number") {
      paperCount = meta.papers;
    } else if (cur && cur.chapters) {
      for (var j = 0; j < cur.chapters.length; j++) {
        try { if (typeof window.isPaperChapter === "function" && window.isPaperChapter(cur.chapters[j])) paperCount++; } catch (e) {}
      }
    }
    var totalQuestions = meta && typeof meta.questions === "number" ? meta.questions : (cur && cur.questions ? cur.questions.length : 0);
    var subjectName = (meta && meta.name) || (cur ? cur.name : "");
    var view = st.view || "overview";
    var quiz = view === "bank" || view === "papers" || view === "wrong";
    var canResult = false;
    try { canResult = typeof window.canUsePracticeResult === "function" ? !!window.canUsePracticeResult() : false; } catch (e) {}
    var kbSide = (view === "overview" || view === "kb") && hasKb;
    return {
      subjectId: sid,
      subjectName: subjectName,
      view: view,
      hasKb: hasKb,
      paperCount: paperCount,
      quiz: quiz,
      canResult: canResult,
      studyMode: st.studyMode || "quiz",
      kbExpandMode: st.kbExpandMode || "compact",
      size: st.size || "md",
      search: kbSide ? (st.kbSearchKw || "") : (st.searchKw || ""),
      searchKind: kbSide ? "kb" : "bank",
      totalQuestions: totalQuestions,
      totalSubjects: subs.length || (meta ? 1 : 0),
      subjects: subs.map(function (x) {
        var xm = null;
        try { if (typeof window.__sdGetSubjectMeta === "function") xm = window.__sdGetSubjectMeta(x.id); } catch (e) {}
        return { id: x.id, name: (xm && xm.name) || x.name, shortName: (xm && xm.shortName) || x.shortName || x.name };
      })
    };
  }

  function postState() {
    if (!stateReady) return;
    if (window.__sdShellReady === false) return;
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
      scheduleHeight();
      return r;
    };
    wrapped.__sdWrapped = true;
    try { window[name] = wrapped; } catch (e) {}
  }

  function hookApp() {
    ["applyPrefs", "setView", "switchSubject", "renderOverview", "renderKB", "renderBank",
     "onUnifiedSearch", "clearUnifiedSearch", "setStudyMode", "setKbExpandMode", "updateWrongBadge"].forEach(wrapFn);
  }

  /* ---------- 高度上报：宿主整页随内容增长 ---------- */
  var heightRO = null, heightTimer = null, lastH = 0;
  var EMBEDDED = false;
  try { EMBEDDED = window.parent !== window; } catch (e) {}

  function contentHeight() {
    // 只量内容舞台：iframe 被撑高后 documentElement/body 的高度恒等于 iframe 高度，
    // 用它们会导致「内容变短但高度收不回来」的反馈陷阱。
    var stage = document.getElementById("mainStage");
    if (stage) {
      var stageTop = stage.getBoundingClientRect().top;
      var padBottom = parseFloat(window.getComputedStyle(stage).paddingBottom) || 0;
      var h = 0;
      for (var i = 0; i < stage.children.length; i++) {
        var c = stage.children[i];
        if (!c.getBoundingClientRect) continue;
        var cs = window.getComputedStyle(c);
        if (cs.display === "none" || cs.position === "fixed") continue;
        var b = c.getBoundingClientRect();
        h = Math.max(h, b.bottom - stageTop);
      }
      return Math.ceil(h + padBottom);
    }
    return Math.ceil(document.body ? document.body.scrollHeight : 0);
  }

  function postHeight() {
    if (!EMBEDDED) return;
    var h = contentHeight();
    if (h === lastH) return;
    lastH = h;
    post({ type: "sd-height", h: h });
  }

  function scheduleHeight() {
    if (!EMBEDDED) return;
    clearTimeout(heightTimer);
    heightTimer = setTimeout(postHeight, 60);
  }

  function initHeight() {
    if (!EMBEDDED) return;
    scheduleHeight();
    try {
      heightRO = new ResizeObserver(scheduleHeight);
      heightRO.observe(document.documentElement);
      var stage = document.getElementById("mainStage");
      if (stage) heightRO.observe(stage);
    } catch (e) {}
    window.addEventListener("load", scheduleHeight);
    window.addEventListener("resize", scheduleHeight);
    // 图片 / 字体 / 折叠面板展开都会改高度，统一兜底
    document.addEventListener("toggle", scheduleHeight, true);
    document.addEventListener("transitionend", scheduleHeight, true);
    setTimeout(postHeight, 400);
    setTimeout(postHeight, 1500);
  }

  /* ---------- 浮层开关上报：宿主切到视口高度模式并锁滚动 ---------- */
  var OVERLAY_IDS = ["prefsModal", "answerSheet", "kbQuickDrawer", "appearPop"];
  var overlayOpen = false;

  function anyOverlayOpen() {
    for (var i = 0; i < OVERLAY_IDS.length; i++) {
      var el = document.getElementById(OVERLAY_IDS[i]);
      if (el && el.classList.contains("open")) return true;
    }
    return false;
  }

  function syncOverlay() {
    if (!EMBEDDED) return;
    var open = anyOverlayOpen();
    if (open === overlayOpen) return;
    overlayOpen = open;
    post({ type: "sd-overlay", open: open });
  }

  function initOverlayWatch() {
    if (!EMBEDDED) return;
    try {
      var mo = new MutationObserver(syncOverlay);
      OVERLAY_IDS.forEach(function (id) {
        var el = document.getElementById(id);
        if (el) mo.observe(el, { attributes: true, attributeFilter: ["class"] });
      });
    } catch (e) {}
  }

  /* ---------- 宿主原生工具条：指令 ---------- */
  function handleCmd(d) {
    var cmd = d.cmd, val = d.value;
    try {
      switch (cmd) {
        case "subject": if (val && typeof window.switchSubject === "function") window.switchSubject(val, { keepScroll: true }); break;
        case "view": if (val && typeof window.setView === "function") window.setView(val, { keepScroll: true }); break;
        case "search": if (typeof window.onUnifiedSearch === "function") window.onUnifiedSearch(val || ""); break;
        case "clearSearch": if (typeof window.clearUnifiedSearch === "function") window.clearUnifiedSearch(); break;
        case "mode": if (val && typeof window.setStudyMode === "function") window.setStudyMode(val); break;
        case "kbMode": if (val && typeof window.setKbExpandMode === "function") window.setKbExpandMode(val); break;
        case "size": if (val && typeof window.setPref === "function") window.setPref("size", val); break;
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
    scheduleHeight();
  }

  /* ---------- 宿主滚动位置跟踪（iframe 内不滚动，需记住宿主滚到哪） ---------- */
  window.__sdScrollY = 0;
  try {
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: function () { return window.__sdScrollY || 0; }
    });
    Object.defineProperty(window, "pageYOffset", {
      configurable: true,
      get: function () { return window.__sdScrollY || 0; }
    });
  } catch (e) {}

  /* ---------- 嵌入态滚动代理：iframe 内不滚动，改由宿主滚动到对应位置 ----------
   * 上报的 y 一律是「iframe 文档坐标」，宿主再加上 iframe 自身在文档中的偏移。
   * 宿主的吸顶工具条避让也由宿主统一处理，这里不做二次修正。 */
  function hostScrollTo(y) {
    if (!EMBEDDED) return false;
    post({ type: "sd-scroll-to", y: Math.max(0, Math.round(y || 0)), instant: true });
    return true;
  }

  function initScrollProxy() {
    if (!EMBEDDED) return;
    // window.scrollTo / scrollBy：iframe 自身不可滚动，转发给宿主
    try {
      var origTo = window.scrollTo.bind(window);
      window.scrollTo = function (a, b) {
        var y = typeof a === "object" && a ? a.top : b;
        if (hostScrollTo(y)) return;
        origTo.apply(null, arguments);
      };
      var origBy = window.scrollBy.bind(window);
      window.scrollBy = function (a, b) {
        var dy = typeof a === "object" && a ? a.top : b;
        if (hostScrollTo(window.scrollY + (dy || 0))) return;
        origBy.apply(null, arguments);
      };
    } catch (e) {}

    // scrollIntoView：iframe 内 overflow:hidden，需换算成 iframe 文档坐标后交宿主
    try {
      var proto = Element.prototype;
      var origSIV = proto.scrollIntoView;
      proto.scrollIntoView = function (arg) {
        if (!this || !this.getBoundingClientRect) return origSIV.call(this, arg);
        var block = (arg && typeof arg === "object" && arg.block) || "start";
        // nearest 只做最小位移，iframe 内无滚动条时直接放行
        if (block === "nearest") return origSIV.call(this, arg);
        var r = this.getBoundingClientRect();
        var base = document.documentElement.getBoundingClientRect().top;
        var y = r.top - base;
        if (block === "center") y -= (window.innerHeight - r.height) / 2;
        else if (block === "end") y -= window.innerHeight - r.height;
        if (hostScrollTo(y)) return;
        return origSIV.call(this, arg);
      };
    } catch (e) {}
  }

  /* ---------- 消息协议 ---------- */
  window.addEventListener("message", function (ev) {
    if (ev.origin !== window.location.origin) return;
    if (EMBEDDED && ev.source !== window.parent) return;
    var d = ev && ev.data;
    if (!d || typeof d !== "object" || d.source !== "xz-host") return;
    if (d.type === "xz-init") {
      var prevToken = cfg.token;
      var prevSub = tokenSub(prevToken);
      cfg.token = d.token || "";
      var safeApi = "/api";
      if (typeof d.apiBase === "string" && d.apiBase) {
        if (d.apiBase.startsWith("/")) safeApi = d.apiBase;
        else {
          try {
            var u = new URL(d.apiBase);
            if (u.protocol === "https:" && (u.origin === window.location.origin || u.hostname === "api.messageweb.xyz")) {
              safeApi = d.apiBase.replace(/\/+$/, "");
            }
          } catch (e) {}
        }
      }
      cfg.apiBase = safeApi;
      cfg.enabled = !!cfg.token;
      if (typeof d.dark === "boolean") applyTheme(d.dark);
      if ((d.size === "sm" || d.size === "md" || d.size === "lg") && typeof window.setPref === "function") {
        try { if (!window.state || window.state.size !== d.size) window.setPref("size", d.size); } catch (e) {}
      }
      hookSaveRecords();
      hookApp();
      stateReady = true;
      if (!cfg.enabled) {
        sync.epoch += 1;
        clearPushTimer();
        sync.pullPromise = null; sync.pushPromise = null;
        invalidateRecentVerify();
        sync.identityOk = false;
        sync.restoreOk = false;
        sync.switching = false;
        sync.sessionActive = false;
        status("local-only");
        postState();
        return;
      }
      var sub = tokenSub(cfg.token);
      if (!sub) {
        sync.epoch += 1;
        clearPushTimer();
        sync.pullPromise = null; sync.pushPromise = null;
        invalidateRecentVerify();
        sync.identityOk = false;
        sync.restoreOk = false;
        sync.switching = false;
        sync.sessionActive = false;
        status("offline", "无法确认登录账号，已阻止自动同步");
        postState();
        return;
      }
      if (!sync.owner) {
        startAccount(sub);
      } else if (sync.owner !== sub) {
        switchAccount(sub);
      } else if (!sync.sessionActive || prevToken !== cfg.token || prevSub !== sub) {
        /* 同账号重新登录或 token 刷新：使旧会话在途响应失效，保留本地有效副本 */
        sync.epoch += 1;
        clearPushTimer();
        sync.pullPromise = null; sync.pushPromise = null;
        invalidateRecentVerify();
        sync.identityOk = true;
        sync.sessionActive = true;
      }
      sync.identityOk = true;
      sync.sessionActive = true;
      status(sync.pullPromise ? "syncing" : "idle", sync.legacyNotice || "");
      postState();
      pull();
    } else if (d.type === "xz-theme") {
      applyTheme(!!d.dark);
    } else if (d.type === "xz-logout") {
      cfg.token = "";
      cfg.enabled = false;
      sync.epoch += 1;
      clearPushTimer();
      sync.pullPromise = null; sync.pushPromise = null;
      invalidateRecentVerify();
      sync.identityOk = false;
      sync.restoreOk = false;
      sync.switching = false;
      sync.sessionActive = false;
      /* 保留 owner / 本地快照 / 按 owner 保存的待上传修改：同账号重登可续传，换账号由 switchAccount 隔离 */
      status("local-only");
    } else if (d.type === "xz-flush") {
      flush();
    } else if (d.type === "xz-cmd") {
      handleCmd(d);
    } else if (d.type === "xz-scroll") {
      window.__sdScrollY = Math.max(0, Number(d.y) || 0);
    } else if (d.type === "xz-measure") {
      lastH = 0;
      postHeight();
    }
  });

  // 页面隐藏 / 关闭前尽量把未同步的改动推上去：宿主 xz-flush、pagehide、visibilitychange 共用去重流程
  function flush() {
    if (!cfg.enabled) return;
    clearPushTimer();
    if (!canUpload()) return;
    if (!sync.dirty) return;
    if (sync.pushPromise) return;
    if (sync.conflictFrozen) return;
    pushWithKeepalive();
  }
  window.addEventListener("pagehide", flush);
  function refreshFromForeground() {
    if (!cfg.enabled || !sync.sessionActive || !sync.owner || !sync.identityOk) return;
    if (!sync.restoreOk) pull({ fresh: true });
    else if (sync.dirty) schedulePush(0);
    else pull({ fresh: true });
  }
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) flush();
    else refreshFromForeground();
  });
  window.addEventListener("online", refreshFromForeground);

  /* ---------- 嵌入态滚轮转发 ----------
   * iframe 内的文档是 overflow:hidden，本身不可滚动；而浏览器默认不会把 iframe 内的
   * wheel 事件传给父页面 —— 表现为「鼠标放在内容区滚不动，只有移到 iframe 外面才滚得动」。
   * 这里把滚轮增量转发给宿主，由宿主统一滚动。 */
  function initWheelForward() {
    if (!EMBEDDED) return;
    window.addEventListener("wheel", function (e) {
      var dy = e.deltaY;
      if (!dy) return;
      // 浮层/抽屉自身可滚动时，放行不拦截
      var t = e.target;
      while (t && t !== document.body) {
        if (t.nodeType === 1) {
          var cs = window.getComputedStyle(t);
          var oy = cs.overflowY;
          if ((oy === "auto" || oy === "scroll") && t.scrollHeight > t.clientHeight + 1) return;
        }
        t = t.parentNode;
      }
      post({ type: "sd-wheel", dy: dy, dx: e.deltaX || 0, mode: e.deltaMode });
    }, { passive: true });
  }

  // 就绪上报：脚本位于 body 末尾，此时 sd-app.js 已完成首次渲染
  // （嵌入与独立打开都上报；独立打开时仅本地模式）
  if (window.parent === window) hookSaveRecords();
  initScrollProxy();
  initHeight();
  initOverlayWatch();
  initWheelForward();
  function emitSdReady() { post({ type: "sd-ready", cloud: false }); try { scheduleState(); } catch (e) {} }
  if (window.__sdShellReady) emitSdReady(); else window.addEventListener("sd-shell-ready", emitSdReady, { once: true });
})();
