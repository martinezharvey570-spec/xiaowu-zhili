const api_base = (window.XZ_CONFIG && window.XZ_CONFIG.API_BASE) || "/api";
/* T4 按需资源 URL 映射：由 index.html 内联清单注入（tools/sync-web-assets.mjs 生成）。
   懒加载分包按内容哈希换 URL，但 app.js 不内嵌这些哈希 → 只改懒加载文件时 app.js 自身 URL/缓存保持不变。 */
const __XZ_LAZY_ASSETS = (window.__XZ_LAZY_ASSETS && typeof window.__XZ_LAZY_ASSETS === "object") ? window.__XZ_LAZY_ASSETS : {};
const lazy_asset_url = (name, fallback) => __XZ_LAZY_ASSETS[name] || fallback || name;
const chat_cache_key = "xz_chat_cache_v1";
const star_notices_key = "xz_starred_notices_v1";
const chat_cache_key_for = () => `${chat_cache_key}_${me?.id || "anon"}`;
const star_cache_key_for = () => `${star_notices_key}_${me?.id || "anon"}`;

const home_snap_key = () => `xz_home_snap_${me?.id || "anon"}`;
const home_snap_last_key = "xz_home_snap_last";

/* ===== 配额感知存储注册表 (#09)：区分可驱逐缓存与受保护持久草稿 ===== */
const xzStorage = (() => {
  const EVICTABLE_PREFIXES = ["xz_kb_list_", "xz_home_snap_"];
  function evictCaches() {
    try {
      const doomed = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && EVICTABLE_PREFIXES.some(p => k.startsWith(p))) doomed.push(k);
      }
      for (const k of doomed) {
        try { localStorage.removeItem(k); } catch {}
      }
      return doomed.length;
    } catch { return 0; }
  }
  return {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    remove(k) { try { localStorage.removeItem(k); } catch {} },
    setCache(k, v) {
      try { localStorage.setItem(k, v); return true; } catch { return false; }
    },
    setDurable(k, v) {
      try { localStorage.setItem(k, v); return true; }
      catch {
        if (evictCaches() > 0) {
          try { localStorage.setItem(k, v); return true; } catch {}
        }
        return false;
      }
    },
    evictCaches
  };
})();
window.xzStorage = xzStorage;

function save_home_snap() {
  if (!me) return;
  const __c = __summary_counts();
  const recentRaw = (typeof __home_recent_list === "function" ? __home_recent_list() : []).slice(0, 3);
  const recent = recentRaw.map(it => ({
    id: it.id,
    title: String(it.title || "").slice(0, 120),
    body: String(it.body || "").slice(0, 120),
    category: String(it.category || ""),
    audience: String(it.audience || ""),
    deadline: String(it.deadline || ""),
    publisher: String(it.publisher || "系统管理员"),
    created_at: it.created_at || ""
  }));
  const snap = JSON.stringify({
    n: __c.notices,
    p: __c.pending,
    d: __c.done,
    uid: me?.id || 0,
    uname: String(me?.username || ""),
    dname: String(me?.display_name || me?.username || "同学"),
    role: String(me?.role || "student"),
    recent,
    at: Date.now()
  });
  xzStorage.setCache(home_snap_key(), snap);
  xzStorage.setCache(home_snap_last_key, snap);
}

function read_boot_snap() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(home_snap_last_key) || "null"); } catch { return null; }
  if (!s || !s.uid || !s.uname || Date.now() - (s.at || 0) > 7 * 86400000) return null;
  if (!Number.isFinite(Number(s.n))) return null;
  return s;
}

function clear_boot_snaps() {
  try {
    if (me?.id) localStorage.removeItem(`xz_home_snap_${me.id}`);
    const lastRaw = localStorage.getItem(home_snap_last_key);
    if (lastRaw) {
      const last = JSON.parse(lastRaw);
      if (last?.uid) localStorage.removeItem(`xz_home_snap_${last.uid}`);
    }
    localStorage.removeItem(home_snap_last_key);
  } catch {}
}

function restore_home_snap(use_last) {
  let s = null;
  try {
    s = JSON.parse(localStorage.getItem(use_last ? home_snap_last_key : home_snap_key()) || "null");
  } catch {
    return;
  }
  if (!s || !Number.isFinite(s.n) || Date.now() - (s.at || 0) > 7 * 86400000) return;
  $("statNotices").textContent = s.n;
  $("statPending").textContent = Number.isFinite(s.p) ? s.p : "—";
  $("statDone").textContent = Number.isFinite(s.d) ? s.d : "—";
  set_badges(Number(s.p) || 0);
}

let token = localStorage.getItem("xz_token") || "",
  me = null,
  notices = [],
  tasks = [],
  knowledge_docs = [],
  all_knowledge_docs_cache = null,
  starred_notice_ids = new Set(),
  mode = "login",
  timer,
  k_search_timer,
  chat_history = [],
  current_doc_viewing = null,
  cur_page = "home";

/* T1.5：隐藏页延迟渲染 —— enter/refresh 只绘当前页；数据变化时把未显示的页标脏，进入该页时再绘（数据层始终完整） */
const __lazyDirty = { notices: true, tasks: true, homeStrip: true };

/* ===== T2c：首页摘要模式（默认开启；?home_summary=0 或 localStorage.xz_home_summary="0" 可关闭回退旧 /sync/boot；旧后端 404/405/501 时本会话自动回退一次） =====
   摘要（homeSummary）与完整集合（notices / tasks）分开存储；只有进入通知/待办/课表/AI/搜索、或发生写入时才按需加载完整列表 */
let homeSummary = null;
let noticesFullLoaded = false;
let tasksFullLoaded = false;
let __summaryUnsupported = false; // 旧后端明确 404/405/501 时本会话只回退一次到 /sync/boot
let __summaryListsPromise = null;
function home_summary_enabled() {
  try {
    const q = new URLSearchParams(location.search).get("home_summary");
    if (q === "0") return false;
    if (q === "1") return true;
    return localStorage.getItem("xz_home_summary") !== "0";
  } catch { return true; }
}
function summary_mode_active() { return home_summary_enabled() && !__summaryUnsupported; }
function __summary_needs_notices() { return summary_mode_active() && !noticesFullLoaded; }
function __summary_needs_tasks() { return summary_mode_active() && !tasksFullLoaded; }
/* 首页摘要失败块处理：区分「成功」「失败但有上次有效值（待更新）」「首次失败（未知，禁止显示为 0/暂无）」。partial 由 /sync/home 返回（stats / recentNotices / schedule） */
function __build_home_summary(summary, prev) {
  const partial = Array.isArray(summary && summary.partial) ? summary.partial : [];
  const failed = k => partial.includes(k);
  const prevGoodStats = prev && prev.goodStats ? prev.goodStats : null;
  const prevGoodRecent = prev && prev.goodRecent ? prev.goodRecent : null;
  const statsFailed = failed("stats");
  let goodStats = null, stats = { notices: 0, pendingTasks: 0, doneTasks: 0, tasks: 0 };
  if (!statsFailed) {
    const st = summary && summary.stats && typeof summary.stats === "object" ? summary.stats : {};
    stats = { notices: Number(st.notices) || 0, pendingTasks: Number(st.pendingTasks) || 0, doneTasks: Number(st.doneTasks) || 0, tasks: Number(st.tasks) || 0 };
    goodStats = stats;
  } else if (prevGoodStats) { goodStats = prevGoodStats; stats = prevGoodStats; }
  const recentFailed = failed("recentNotices");
  let goodRecent = null;
  let recentNotices = recentFailed ? (prevGoodRecent || []) : (Array.isArray(summary && summary.recentNotices) ? summary.recentNotices : []);
  if (!recentFailed) goodRecent = recentNotices.slice(0, 3);
  else if (prevGoodRecent) goodRecent = prevGoodRecent;
  const scheduleFailed = failed("schedule");
  const goodSchedule = scheduleFailed ? (prev && prev.goodSchedule ? prev.goodSchedule : null) : (summary && summary.schedule ? summary.schedule : (prev && prev.goodSchedule ? prev.goodSchedule : null));
  return { me: summary.me, stats, recentNotices, schedule: goodSchedule, partial, at: Date.now(), goodStats, goodRecent, goodSchedule, statsFailed, recentFailed, scheduleFailed };
}
function __summary_counts() {
  if (homeSummary) {
    const st = homeSummary.goodStats;
    if (st) return { notices: Number(st.notices) || 0, pending: Number(st.pendingTasks) || 0, done: Number(st.doneTasks) || 0, unknown: false };
    if (homeSummary.statsFailed) return { notices: null, pending: null, done: null, unknown: true };
  }
  const pending = tasks.filter(t => t.status === "pending").length;
  return { notices: notices.length, pending, done: tasks.filter(t => t.status === "completed").length, unknown: false };
}
function __home_recent_list() {
  if (noticesFullLoaded) return notices.slice(0, 3);
  if (homeSummary) {
    if (homeSummary.recentFailed && !(homeSummary.goodRecent && homeSummary.goodRecent.length)) return [];
    return (homeSummary.goodRecent || homeSummary.recentNotices || []).slice(0, 3);
  }
  return [];
}
function __sync_summary_from_loaded_lists() {
  if (!homeSummary) return;
  if (noticesFullLoaded) {
    const recent = notices.slice(0, 3);
    homeSummary.recentNotices = recent;
    homeSummary.goodRecent = recent;
    homeSummary.recentFailed = false;
  }
  if (tasksFullLoaded) {
    const pending = tasks.filter(t => t.status === "pending").length;
    const done = tasks.filter(t => t.status === "completed").length;
    if (homeSummary.statsFailed) {
      if (noticesFullLoaded) {
        const st = { notices: Math.min(notices.length, 200), tasks: pending + done, pendingTasks: pending, doneTasks: done };
        homeSummary.stats = st; homeSummary.goodStats = st; homeSummary.statsFailed = false;
      }
    } else {
      const st = Object.assign({}, homeSummary.goodStats || homeSummary.stats || {}, { tasks: pending + done, pendingTasks: pending, doneTasks: done });
      homeSummary.stats = st; homeSummary.goodStats = st;
    }
  } else if (noticesFullLoaded && !homeSummary.statsFailed) {
    const st = Object.assign({}, homeSummary.goodStats || homeSummary.stats || {}, { notices: Math.min(notices.length, 200) });
    homeSummary.stats = st; homeSummary.goodStats = st;
  }
}
function __render_home_sync_notice() {
  const box = $("homeSyncNotice");
  if (!box) return;
  const parts = [];
  if (homeSummary) {
    if (homeSummary.statsFailed) parts.push(homeSummary.goodStats ? "统计数据待更新" : "统计数据暂未加载");
    if (homeSummary.recentFailed) parts.push(homeSummary.goodRecent && homeSummary.goodRecent.length ? "最近通知待更新" : "通知暂未加载");
    if (homeSummary.scheduleFailed) parts.push("课表摘要待更新");
  }
  if (!parts.length) { box.classList.add("hide"); box.innerHTML = ""; return; }
  box.classList.remove("hide");
  box.innerHTML = '<span>' + esc(parts.join(" · ")) + '</span><button type="button" class="outline" data-glass="3" onclick="window.xz_home_retry&&window.xz_home_retry()">重试</button>';
}
window.xz_home_retry = () => { if (typeof refresh === "function") refresh(); };
function ensure_notices_full() {
  if (noticesFullLoaded || !summary_mode_active()) return Promise.resolve(notices);
  __summaryListsPromise = __summaryListsPromise || {};
  if (__summaryListsPromise.notices) return __summaryListsPromise.notices;
  const pr = api("/notices").then(arr => {
    if (!Array.isArray(arr)) throw new Error("通知列表格式异常");
    notices = arr; noticesFullLoaded = true; __lazyDirty.notices = true;
    __sync_summary_from_loaded_lists();
    return notices;
  }).finally(() => { if (__summaryListsPromise && __summaryListsPromise.notices === pr) __summaryListsPromise.notices = null; });
  __summaryListsPromise.notices = pr;
  return pr;
}
function ensure_tasks_full() {
  if (tasksFullLoaded || !summary_mode_active()) return Promise.resolve(tasks);
  __summaryListsPromise = __summaryListsPromise || {};
  if (__summaryListsPromise.tasks) return __summaryListsPromise.tasks;
  const pr = api("/tasks").then(arr => {
    if (!Array.isArray(arr)) throw new Error("待办列表格式异常");
    tasks = arr; tasksFullLoaded = true; __lazyDirty.tasks = true;
    __sync_summary_from_loaded_lists();
    return tasks;
  }).finally(() => { if (__summaryListsPromise && __summaryListsPromise.tasks === pr) __summaryListsPromise.tasks = null; });
  __summaryListsPromise.tasks = pr;
  return pr;
}
window.ensure_summary_lists = async () => {
  if (!summary_mode_active()) return;
  const jobs = [];
  if (!noticesFullLoaded) jobs.push(ensure_notices_full().catch(() => {}));
  if (!tasksFullLoaded) jobs.push(ensure_tasks_full().catch(() => {}));
  if (jobs.length) await Promise.all(jobs);
};
function __load_notices_page() {
  __lazyDirty.notices = false;
  const box = $("noticeCards");
  if (box) box.innerHTML = '<div class="panel empty">正在加载完整通知列表…</div>';
  /* 通知页的“已在待办”按钮状态依赖 tasks，一并补齐（失败不阻塞通知显示） */
  const jobs = [ensure_notices_full()];
  if (summary_mode_active() && !tasksFullLoaded) jobs.push(ensure_tasks_full().catch(() => {}));
  Promise.all(jobs).then(() => { if (cur_page === "notices") render_notices(); }).catch(err => {
    if (cur_page === "notices" && box) box.innerHTML = `<div class="panel empty">通知列表加载失败：${esc((err && err.message) || "网络异常")} <button type="button" class="outline" onclick="window.xz_retry_notices&&window.xz_retry_notices()">重试</button></div>`;
  });
}
window.xz_retry_notices = () => { if (__summary_needs_notices()) __load_notices_page(); else { __lazyDirty.notices = true; render_notices(); } };
function __load_tasks_page() {
  __lazyDirty.tasks = false;
  const box = $("taskList");
  if (box) box.innerHTML = '<div class="empty">正在加载完整待办列表…</div>';
  ensure_tasks_full().then(() => { if (cur_page === "tasks") render_tasks(); }).catch(err => {
    if (cur_page === "tasks" && box) box.innerHTML = `<div class="empty">待办列表加载失败：${esc((err && err.message) || "网络异常")} <button type="button" class="outline" onclick="window.xz_retry_tasks&&window.xz_retry_tasks()">重试</button></div>`;
  });
}
window.xz_retry_tasks = () => { if (__summary_needs_tasks()) __load_tasks_page(); else { __lazyDirty.tasks = true; render_tasks(); } };
window.load_tasks = async () => {
  /* 供 AI/工具写入待办后刷新完整列表与首页摘要（原代码只检测 typeof load_tasks） */
  if (!token) return;
  try {
    tasks = await api("/tasks"); tasksFullLoaded = true; __lazyDirty.tasks = true;
    __sync_summary_from_loaded_lists();
    render_tasks(); render_home();
  } catch (e) {}
};

let chat_restored = false;

let knowledge_request_seq = 0;
let kb_render_sig = "";

let ai_busy = false;
let ai_abort_handler = null;
let ai_todo_draft = [];
let ai_todo_source_question = "";

window.addEventListener("xz-token-renewed", e => {
  const nt = e && e.detail && e.detail.token;
  if (nt) token = String(nt);
});

function clear_saved_auth(mark_manual_logout = false) {
  window.xzStoreSession?.("", "");
  try {
    document.documentElement.classList.remove("has-saved-auth");
    localStorage.removeItem("xz_token");
    document.cookie = "xz_token_bak=; path=/; max-age=0";
    if (mark_manual_logout) sessionStorage.setItem("xz_manual_logout_v1", "1");
  } catch {}
}

const $ = id => document.getElementById(id);
function debounce(fn, ms) {
  let t = 0;
  return function (...args) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), ms);
  };
}
const esc = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

function ico(name, cls = "") {
  const star = name === "sparkles" ? " ico-star" : "";
  return `<svg class="ico${cls ? " " + cls : ""}${star}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

function toast(s) {
  if (typeof s === "string" && /登录已失效|登录已过期/.test(s)) return;
  const el = $("toast");
  if (!el) return;
  const msg = String(s ?? "");
  const kind = /失败|错误|无法|不能|异常|未找到|不能为空|请先|请检查|至少|超时/.test(msg)
    ? "warn"
    : (/成功|已复制|已保存|已更新|已同步|已完成|已添加|已删除|已清空|已导出|已分享|已切换|已识别/.test(msg) ? "ok" : "info");
  const mark = kind === "ok" ? "✓" : (kind === "warn" ? "!" : "✦");
  el.innerHTML = `<span class="toast-ico ${kind}" aria-hidden="true">${mark}</span><span>${esc(msg)}</span>`;
  el.classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove("show"), 2200);
}

function load_starred_notices() {
  try {
    const raw = localStorage.getItem(star_cache_key_for());
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) starred_notice_ids = new Set(arr.map(Number));
    }
  } catch {}
}
function save_starred_notices() {
  try {
    localStorage.setItem(star_cache_key_for(), JSON.stringify([...starred_notice_ids]));
  } catch {}
}

async function copy_text_safe(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/* ---- 欢迎卡片 ---- */
function welcome_html(is_reset = false) {
  return `<div class="bubble-wrap msg-ai">
    <div class="msg-meta">
      <span class="msg-avatar ai">${ico("ai-brand")}</span>
      <span class="msg-sender">校务指南 AI</span>
    </div>
    <div class="bubble msg-ai welcome-bubble">
      <div class="welcome-bubble-head">
        <b>${is_reset ? "对话已重置，随时为您服务！" : "你好！我是「校务指南 AI」全国高校智能办事助手"}</b>
        <p>支持切换全国任意高校，结合校内规章制度与官网实时检索，为您梳理清晰的办事指南：</p>
      </div>
      <div class="welcome-grid">
        <div class="welcome-item">
          <span>${ico("clipboard")}</span>
          <div><b>材料清单</b><small>明确申请表与证明材料</small></div>
        </div>
        <div class="welcome-item">
          <span>${ico("route")}</span>
          <div><b>办理流程</b><small>理清找谁审、去哪办</small></div>
        </div>
        <div class="welcome-item">
          <span>${ico("pin")}</span>
          <div><b>制度依据</b><small>定位具体文件与条款</small></div>
        </div>
        <div class="welcome-item">
          <span>${ico("alert")}</span>
          <div><b>关键提醒</b><small>预警门槛与时间节点</small></div>
        </div>
      </div>
      <div class="welcome-foot">${ico("bulb","ico-xs")}可直接点击上方热门提问，或在下方输入您的具体问题。</div>
    </div>
  </div>`;
}

/* ---- 多对话会话管理 & 本地缓存 (v1.155，自动兼容迁移旧版单对话) ---- */
const chat_sessions_key_for = () => `xz_chat_sessions_v1_${me?.id || "anon"}`;
const chat_draft_key_for = () => `xz_ai_draft_v1_${me?.id || "anon"}`;
let active_chat_session_id = "";
let chat_sessions_cache = [];

function load_chat_sessions_meta() {
  try {
    const raw = localStorage.getItem(chat_sessions_key_for());
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && Array.isArray(parsed.sessions)) {
      chat_sessions_cache = parsed.sessions.slice(0, 15);
      active_chat_session_id = parsed.activeId || (chat_sessions_cache[0]?.id || "");
      return;
    }
  } catch {}
  chat_sessions_cache = [];
  active_chat_session_id = "";
  // 平滑迁移旧版单对话记录
  try {
    const legacyRaw = localStorage.getItem(chat_cache_key_for());
    const legacy = legacyRaw ? JSON.parse(legacyRaw) : [];
    if (Array.isArray(legacy) && legacy.length) {
      const firstUser = legacy.find(m => m && (m.role === "学生" || m.role === "user"));
      const sid = "sess_" + Date.now();
      chat_sessions_cache = [{
        id: sid,
        title: String(firstUser?.content || "校务咨询记录").replace(/\s+/g, " ").trim().slice(0, 20) || "新对话",
        updatedAt: Date.now(),
        messages: legacy.slice(-30)
      }];
      active_chat_session_id = sid;
      persist_chat_sessions_meta();
    }
  } catch {}
}

function persist_chat_sessions_meta() {
  try {
    localStorage.setItem(chat_sessions_key_for(), JSON.stringify({
      activeId: active_chat_session_id,
      sessions: chat_sessions_cache.slice(0, 15)
    }));
  } catch {
    try {
      chat_sessions_cache = chat_sessions_cache.slice(0, 6);
      localStorage.setItem(chat_sessions_key_for(), JSON.stringify({
        activeId: active_chat_session_id,
        sessions: chat_sessions_cache
      }));
    } catch {}
  }
}

function slim_chat_messages(list) {
  return (Array.isArray(list) ? list : []).slice(-30).map(m => ({
    role: m.role,
    content: m.content,
    reasoning: String(m.reasoning || "").slice(0, 1200),
    sources: (m.sources || []).slice(0, 5).map(s => ({
      title: s.title,
      url: s.url,
      date: s.date,
      type: s.type,
      isOfficial: s.isOfficial,
      relevance: s.relevance
    }))
  }));
}

function save_chat_to_local() {
  const slim = slim_chat_messages(chat_history);
  try {
    localStorage.setItem(chat_cache_key_for(), JSON.stringify(slim));
  } catch {
    try { localStorage.removeItem(chat_cache_key_for()); } catch {}
  }
  if (!slim.length) return;
  if (!active_chat_session_id) active_chat_session_id = "sess_" + Date.now();
  const firstUser = slim.find(m => m.role === "学生" || m.role === "user");
  const title = String(firstUser?.content || "校务咨询").replace(/\s+/g, " ").trim().slice(0, 20) || "新对话";
  const idx = chat_sessions_cache.findIndex(s => s.id === active_chat_session_id);
  const entry = { id: active_chat_session_id, title, updatedAt: Date.now(), messages: slim };
  if (idx >= 0) chat_sessions_cache.splice(idx, 1);
  chat_sessions_cache.unshift(entry);
  chat_sessions_cache = chat_sessions_cache.slice(0, 15);
  persist_chat_sessions_meta();
}

function fmt_sess_time(ts) {
  const d = new Date(Number(ts) || Date.now());
  const diff = Date.now() - d.getTime();
  if (diff < 120000) return "刚刚";
  const now = new Date();
  const pad = n => String(n).padStart(2, "0");
  if (d.toDateString() === now.toDateString()) return `今天 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function render_chat_sessions_pop() {
  const listEl = $("chatSessionsList");
  if (!listEl) return;
  if (!chat_sessions_cache.length) {
    listEl.innerHTML = `<div class="chat-sess-empty">暂无历史对话，开始提问会自动保存。</div>`;
    return;
  }
  listEl.innerHTML = chat_sessions_cache.map(s => {
    const isAct = s.id === active_chat_session_id;
    const count = Math.max(1, Math.ceil((s.messages?.length || 0) / 2));
    return `<div class="chat-sess-item${isAct ? " is-active" : ""}" data-sess-id="${esc(s.id)}">
      <button type="button" class="chat-sess-open" data-sess-open="${esc(s.id)}">
        <b>${esc(s.title || "新对话")}</b>
        <small>${fmt_sess_time(s.updatedAt)} · ${count}轮</small>
      </button>
      <button type="button" class="chat-sess-del" data-sess-del="${esc(s.id)}" title="删除该对话" aria-label="删除该对话">${ico("close", "ico-xs")}</button>
    </div>`;
  }).join("");
}

let chatStreamGen = 0;
function switch_chat_session(sessId) {
  const target = chat_sessions_cache.find(s => s.id === sessId);
  if (!target) return;
  ++chatStreamGen;
  if (ai_busy && typeof ai_abort_handler === "function") ai_abort_handler();
  active_chat_session_id = target.id;
  persist_chat_sessions_meta();
  const box = $("messages");
  chat_history = [];
  if (box) box.innerHTML = welcome_html(false);
  (target.messages || []).forEach(item => {
    if (!item || !item.content) return;
    const is_user = item.role === "学生" || item.role === "user";
    create_message(item.content, is_user ? "user" : "ai", item.sources || [], true, item.reasoning || "");
  });
  save_chat_to_local();
  render_chat_sessions_pop();
  $("chatSessionsPop")?.classList.add("hide");
  $("chatHistoryBtn")?.setAttribute("aria-expanded", "false");
  sync_scroll_btn(false);
}

function start_new_chat_session(showToast = true) {
  ++chatStreamGen;
  if (ai_busy && typeof ai_abort_handler === "function") ai_abort_handler();
  if (chat_history.length) save_chat_to_local();
  active_chat_session_id = "sess_" + Date.now();
  chat_history = [];
  try { localStorage.removeItem(chat_cache_key_for()); } catch {}
  persist_chat_sessions_meta();
  const box = $("messages");
  if (box) box.innerHTML = welcome_html(true);
  render_chat_sessions_pop();
  $("chatSessionsPop")?.classList.add("hide");
  $("chatHistoryBtn")?.setAttribute("aria-expanded", "false");
  sync_scroll_btn(false);
  $("question")?.focus();
  if (showToast) toast("已开启新对话");
}

function restore_chat_from_local() {
  load_chat_sessions_meta();
  const box = $("messages");
  try {
    let list = [];
    const activeSess = chat_sessions_cache.find(s => s.id === active_chat_session_id);
    if (activeSess && Array.isArray(activeSess.messages) && activeSess.messages.length) {
      list = activeSess.messages;
    } else {
      const raw = localStorage.getItem(chat_cache_key_for());
      list = raw ? JSON.parse(raw) : [];
    }
    if (!Array.isArray(list) || !list.length) {
      if (box && !box.querySelector(".bubble-wrap")) box.innerHTML = welcome_html(false);
      return;
    }

    chat_history = [];
    if (box) box.innerHTML = welcome_html(false);
    list.forEach(item => {
      if (!item || !item.content) return;
      const is_user = item.role === "学生" || item.role === "user";
      create_message(item.content, is_user ? "user" : "ai", item.sources || [], true, item.reasoning || "");
    });
  } catch {
    if (box && !box.querySelector(".bubble-wrap")) box.innerHTML = welcome_html(false);
  }
  render_chat_sessions_pop();
}

function ensure_chat_restored() {
  if (!chat_restored) {
    chat_restored = true;
    restore_chat_from_local();
    try {
      const savedDraft = localStorage.getItem(chat_draft_key_for());
      const qBox = $("question");
      if (savedDraft && qBox && !qBox.value) {
        qBox.value = savedDraft;
        auto_resize_question();
        sync_ask_idle();
      }
    } catch {}
  }
  const box = $("messages");
  if (box && !box.querySelector(".bubble-wrap")) {
    box.innerHTML = welcome_html(false);
  }
}

/* ---- 深浅色 ---- */
function sync_theme_icon(is_dark) {
  const html = ico(is_dark ? "moon" : "sun");
  const btn = $("themeToggle");
  if (btn) btn.innerHTML = html;
  const authBtn = $("authThemeToggle");
  if (authBtn) authBtn.innerHTML = html;
}

function sync_theme_root(is_dark) {
  const root = document.documentElement;
  const dark = !!is_dark;
  root.classList.toggle("dark", dark);
  if (document.body) document.body.classList.toggle("dark", dark);
  const booting = root.classList.contains("app-booting");
  const on_auth = !booting && $("auth") && !$("auth").classList.contains("hide");
  const isMobileAuth = on_auth && window.innerWidth <= 900;
  const topBg = booting
    ? (dark ? "#0b1120" : "#f8fafc")
    : (isMobileAuth ? (dark ? "#123c9e" : "#164bc9") : (dark ? "#0b1120" : "#eef4ff"));
  root.style.background = topBg;
  root.style.colorScheme = dark ? "dark" : "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", topBg);
  try {
    window.dispatchEvent(new CustomEvent("xz-theme-sync", { detail: { isDark: dark, onAuth: !!on_auth, booting: !!booting } }));
  } catch {}
}

function init_theme() {
  try {
    const is_dark = localStorage.getItem("xz_theme") === "dark";
    document.body.classList.toggle("dark", is_dark);
    sync_theme_root(is_dark);
    sync_theme_icon(is_dark);
  } catch {}
}
init_theme();

function handle_toggle_theme() {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  const is_dark = document.body.classList.toggle("dark");
  sync_theme_root(is_dark);
  void root.offsetHeight;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => root.classList.remove("theme-switching"));
  });
  try {
    localStorage.setItem("xz_theme", is_dark ? "dark" : "light");
  } catch {}
  sync_theme_icon(is_dark);
  study_post({ type: "xz-theme", dark: is_dark });
  toast(is_dark ? "已切换至深色模式" : "已切换至浅色模式");
}
$("themeToggle")?.addEventListener("click", handle_toggle_theme);

$("togglePwd")?.addEventListener("click", e => {
  const pwd = $("password");
  if (!pwd) return;
  const is_pwd = pwd.type === "password";
  pwd.type = is_pwd ? "text" : "password";
  e.currentTarget.innerHTML = ico(is_pwd ? "eye-off" : "eye");
});

let sessionEpoch = 0;
function handle_session_expired(manual = false) {
  ++sessionEpoch;
  window.dispatchEvent(new Event("xz-session-end"));
  window.close_ai_studio?.();
  if (typeof study_post === "function") study_post({ type: "xz-logout" });
  if (typeof study_set_viewport === "function") study_set_viewport(false);
  if (typeof study_close_more === "function") study_close_more();
  const sp = $("studyPage");
  if (sp) sp.classList.remove("is-fullscreen");
  document.documentElement.classList.remove("study-lock");
  document.body.style.overflow = "";
  document.querySelectorAll("dialog[open]").forEach(d => d.close());
  closeFloatingMenus();
  if (typeof ai_abort_handler === "function") ai_abort_handler();
  reset_schedule_session();
  token = "";
  me = null;
  notices = [];
  tasks = [];
  homeSummary = null;
  noticesFullLoaded = false;
  tasksFullLoaded = false;
  __summaryListsPromise = null;
  clear_saved_auth(manual);
  chat_history = [];
  active_chat_session_id = "";
  chat_sessions_cache = [];
  chat_restored = false;
  ai_todo_draft = [];
  starred_notice_ids = new Set();
  pending_ai_images = [];
  pending_ai_files = [];
  ai_abort_handler = null;
  for (const id of ["question","homeAiInput","password","displayName","schedAiPasteText","schedImgFile"]) {
    if ($(id)) $(id).value = "";
  }
  set_ask_busy(false);
  render_ask_attachments();
  auto_resize_question();
  $("chatSessionsList")?.replaceChildren();
  if ($("messages")) $("messages").innerHTML = welcome_html(false);
  document.body.classList.remove("on-ai-page");
  clear_boot_snaps();
  $("auth")?.classList.remove("hide");
  $("app")?.classList.add("hide");
}

// XW-Sync 预填缓存：/api/sync/boot 一次往返拿回多项数据后，后续同名 GET 直接命中，不再单独发请求
const api_prefetch = new Map();
async function api(path, opt = {}) {
  if ((!opt.method || String(opt.method).toUpperCase() === "GET") && api_prefetch.has(path)) {
    const pre = api_prefetch.get(path);
    api_prefetch.delete(path);
    return pre;
  }
  const requestToken = token, epoch = sessionEpoch;
  let r;
  const ctrl = new AbortController();
  const killer = setTimeout(() => ctrl.abort(), opt.timeoutMs || 15000);
  const forwardAbort = () => ctrl.abort(opt.signal.reason);
  if (opt.signal?.aborted) forwardAbort();
  else opt.signal?.addEventListener("abort", forwardAbort, { once: true });
  try {
    r = await fetch(api_base + path, {
      ...opt,
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(opt.headers || {})
      }
    });
  } catch (e) {
    clearTimeout(killer);
    if (opt.signal?.aborted) throw e;
    if (e && e.name === "AbortError") throw Error("请求超时，请检查网络后重试。");
    throw Error("无法连接后端，请确认网络或 API 服务状态。");
  } finally {
    clearTimeout(killer);
    opt.signal?.removeEventListener("abort", forwardAbort);
  }
  clearTimeout(killer);
  let d = await r.json().catch(() => ({}));
  if (epoch !== sessionEpoch) throw Object.assign(Error("会话已结束"), { silent: true, name: "AbortError" });
  if (!r.ok) {
    const err = Error(d.detail || "请求失败");
    err.status = r.status;
    if (r.status === 401 && token && token === requestToken) {
      handle_session_expired();
      err.silent = true;
    }
    throw err;
  }
  return d;
}

function auth_mode(m) {
  mode = m;
  $("loginTab").classList.toggle("selected", m === "login");
  $("regTab").classList.toggle("selected", m === "register");
  $("nameWrap").classList.toggle("hide", m === "login");
  $("displayName").required = m === "register";
  $("authTitle").textContent = m === "login" ? "欢迎回来" : "创建学生账号";
  $("authDesc").textContent =
    m === "login"
      ? "登录后查看校园通知与个人待办"
      : "注册学生账号后即可使用全部功能";
  $("authSubmit").textContent = m === "login" ? "登录" : "注册并登录";
  $("quickDemoStudent")?.classList.toggle("hide", m !== "login");
}
$("loginTab").onclick = () => auth_mode("login");
$("regTab").onclick = () => auth_mode("register");

$("authForm").onsubmit = async e => {
  e.preventDefault();
  const submit_btn = $("authSubmit");
  const prev_text = submit_btn.textContent;
  submit_btn.disabled = true;
  submit_btn.textContent = "处理中…";
  try {
    let body = {
      username: $("username").value.trim(),
      password: $("password").value
    };
    if (mode === "register") {
      body.display_name = $("displayName").value.trim();
    }
    let d = await api(mode === "login" ? "/auth/login" : "/auth/register", {
      method: "POST",
      body: JSON.stringify(body)
    });
    token = d.token;
    window.xzStoreSession?.(body.username, token);
    $("password").value = "";
    try {
      sessionStorage.removeItem("xz_manual_logout_v1");
      localStorage.setItem("xz_token", token);
    } catch {}
    await enter();
  } catch (e) {
    toast(e.message);
  } finally {
    submit_btn.disabled = false;
    submit_btn.textContent = prev_text;
  }
};

$("quickDemoStudent")?.addEventListener("click", () => {
  auth_mode("login");
  $("username").value = "demo_student";
  $("password").value = "demo123456";
  $("authForm").requestSubmit();
});

$("logout").onclick = () => {
  study_post({ type: "xz-logout" });
  handle_session_expired(true);
  if ($("username")) $("username").value = "";
  if ($("password")) $("password").value = "";
  if ($("displayName")) $("displayName").value = "";
  sync_theme_root(document.documentElement.classList.contains("dark"));
  auth_mode("login");
};

/* ---- 个人资料 ---- */
function open_profile_modal() {
  if (!me) return;
  $("profUsername").value = me.username || "";
  $("profDisplayName").value = me.display_name || "";
  $("profCurrentPwd").value = "";
  $("profNewPwd").value = "";
  $("profileDialog")?.showModal();
}
$("userProfileBtn")?.addEventListener("click", open_profile_modal);
$("closeProfileDialog")?.addEventListener("click", () => $("profileDialog")?.close());
$("cancelProfileDialog")?.addEventListener("click", () => $("profileDialog")?.close());

$("profileForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const display_name = $("profDisplayName").value.trim();
  const current_password = $("profCurrentPwd").value;
  const new_password = $("profNewPwd").value;
  if (!display_name) return toast("显示姓名不能为空");
  if (new_password && !current_password) {
    return toast("修改密码时请填写当前密码");
  }
  try {
    const res = await api("/me", {
      method: "PATCH",
      body: JSON.stringify({
        display_name,
        ...(new_password ? { current_password, new_password } : {})
      })
    });
    if (res.token) {
      token = res.token;
      window.xzStoreSession?.(me?.username, token);
      try { localStorage.setItem("xz_token", res.token); } catch {}
    }
    me = res.user || { ...me, display_name };
    $("userName").textContent = me.display_name;
    $("welcomeName").textContent = me.display_name;
    $("avatar").textContent = me.display_name.slice(0, 1);
    $("profileDialog")?.close();
    toast(res.message || "个人资料已更新");
  } catch (err) {
    toast(err.message);
  }
});

const menu_btn = $("menu");
const sidebar_el = $("sidebar");
function toggle_sidebar() {
  sidebar_el.classList.toggle("open");
}
menu_btn?.addEventListener("click", toggle_sidebar);

document.addEventListener("click", e => {
  if (!sidebar_el.classList.contains("open")) return;
  if (!sidebar_el.contains(e.target) && e.target !== menu_btn) {
    sidebar_el.classList.remove("open");
  }
});

// 全局快捷键 Ctrl+K / Cmd+K 由下方 Spotlight 聚合搜索弹窗统一接管

const set_ai_config_open = (is_open) => {
  const bar = $("aiOptionsBar");
  bar?.classList.toggle("open", is_open);
  $("toggleAiConfig")?.classList.toggle("added", is_open);
  $("toggleAiConfig")?.setAttribute("aria-expanded", String(is_open));
  if (is_open) {
    requestAnimationFrame(() => window.sync_nav_sliders?.());
    setTimeout(() => window.sync_nav_sliders?.(), 60);
  }
};
window.__set_ai_config_open = set_ai_config_open;

document.querySelectorAll(".nav, .tab-item").forEach(b => {
  b.onclick = () => go(b.dataset.page);
});
document.querySelectorAll("[data-goto]").forEach(b => {
  b.onclick = () => go(b.dataset.goto);
});
document.querySelectorAll("[data-goto-task]").forEach(b => {
  b.onclick = () => {
    $("taskFilter").value = b.dataset.gotoTask;
    render_tasks();
    go("tasks");
  };
});
document.querySelectorAll("[data-quick-ai]").forEach(b => {
  b.onclick = () => {
    go("ai");
    $("question").value = b.dataset.quickAi;
    auto_resize_question();
    $("question").focus();
  };
});

// 首页「校务指南 AI」卡片内输入条直接提问并进入完整对话
const homeAiFormEl = $("homeAiForm");
const homeAiInputEl = $("homeAiInput");
const homeAiSendBtnEl = $("homeAiSendBtn");
const syncHomeAiBtn = () => {
  if (!homeAiInputEl || !homeAiSendBtnEl) return;
  const idle = !homeAiInputEl.value.trim();
  homeAiSendBtnEl.classList.toggle("is-idle", idle);
  if (idle) homeAiSendBtnEl.removeAttribute("data-tone");
  else homeAiSendBtnEl.dataset.tone = "primary";
};
homeAiInputEl?.addEventListener("input", syncHomeAiBtn);
homeAiFormEl?.addEventListener("submit", e => {
  e.preventDefault();
  const q = (homeAiInputEl?.value || "").trim();
  if (!q) {
    go("ai");
    $("question")?.focus();
    return;
  }
  homeAiInputEl.value = "";
  syncHomeAiBtn();
  go("ai");
  const qBox = $("question");
  if (qBox) {
    qBox.value = q;
    qBox.dispatchEvent(new Event("input", { bubbles: true }));
    auto_resize_question();
    $("askForm")?.requestSubmit();
  }
});

/* ---- 消息区滚动（兼容桌面容器滚动与移动端整页自然滚动） ---- */
function is_window_ai_scroll() {
  const msg_el = $("messages");
  if (!msg_el || !document.body.classList.contains("on-ai-page")) return false;
  return getComputedStyle(msg_el).overflowY === "visible";
}
function get_ai_scroll_metrics() {
  const msg_el = $("messages");
  if (is_window_ai_scroll()) {
    const doc = document.scrollingElement || document.documentElement;
    const top = window.scrollY || window.pageYOffset || doc.scrollTop || 0;
    const vh = Math.max(window.innerHeight || 0, doc.clientHeight || 0, document.documentElement.clientHeight || 0);
    const total = Math.max(doc.scrollHeight || 0, vh);
    const maxTop = Math.max(0, total - vh);
    let dist = Math.max(0, maxTop - top);
    if (msg_el && msg_el.lastElementChild) {
      const lastRect = msg_el.lastElementChild.getBoundingClientRect();
      const visibleBottom = $("askForm")?.getBoundingClientRect().top || (window.innerHeight || vh) - 132;
      const elDist = Math.max(0, Math.round(lastRect.bottom - visibleBottom));
      dist = Math.min(dist, elDist);
    }
    return { isWindow: true, el: doc, top, client: vh, total, maxTop, dist };
  }
  if (!msg_el) return null;
  const maxTop = Math.max(0, msg_el.scrollHeight - msg_el.clientHeight);
  const dist = Math.max(0, maxTop - msg_el.scrollTop);
  return { isWindow: false, el: msg_el, top: msg_el.scrollTop, client: msg_el.clientHeight, total: msg_el.scrollHeight, maxTop, dist };
}
function sync_scroll_btn(respectLock = false) {
  if (respectLock && Date.now() < scroll_btn_lock_until) return;
  const btn = $("scrollBottomBtn");
  const m = get_ai_scroll_metrics();
  if (!btn || !m) return;
  const shouldHide = !document.body.classList.contains("on-ai-page") || m.dist < 180 || m.maxTop <= 96;
  btn.classList.toggle("hide", shouldHide);
  if (!shouldHide) {
    const askWrap = document.querySelector("#askForm .ask-input-wrap") || $("askForm");
    if (askWrap) {
      const aRect = askWrap.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      const gap = window.innerWidth <= 1000 ? 14 : 12;
      if (cs.position === "fixed") {
        const vh = window.innerHeight || document.documentElement.clientHeight || 800;
        const minBottom = window.innerWidth <= 1000 ? 156 : 84;
        const nextBottom = Math.max(minBottom, Math.round(vh - aRect.top + gap)) + "px";
        btn.style.setProperty("--scroll-btn-bottom", nextBottom);
        btn.style.bottom = nextBottom;
      } else {
        const pRect = btn.offsetParent?.getBoundingClientRect?.();
        if (pRect) {
          const nextBottom = Math.max(84, Math.round(pRect.bottom - aRect.top + gap)) + "px";
          btn.style.setProperty("--scroll-btn-bottom", nextBottom);
          btn.style.bottom = nextBottom;
        }
      }
    }
  } else {
    btn.style.removeProperty("--scroll-btn-bottom");
    btn.style.bottom = "";
  }
}
let scroll_btn_lock_until = 0;

/**
 * Scroll once right after sending so the user's bubble stays in the reading zone.
 * Streaming chunks grow downward below it without pulling the viewport to the bottom.
 */
function scroll_to_message_anchor(targetEl) {
  const m = get_ai_scroll_metrics();
  if (!m) return;
  if (!targetEl || !targetEl.isConnected) {
    sync_scroll_btn(false);
    return;
  }
  scroll_btn_lock_until = 0;
  if (m.isWindow) {
    const hdr = document.querySelector("main > header");
    const group = $("aiHeaderGroup");
    const hdrBottom = Math.max(hdr?.getBoundingClientRect().bottom || 0,
      group && getComputedStyle(group).position === "sticky" ? group.getBoundingClientRect().bottom : 0);
    const tRect = targetEl.getBoundingClientRect();
    const curTop = window.scrollY || window.pageYOffset || m.el.scrollTop || 0;
    const desiredTop = Math.max(0, Math.round(curTop + tRect.top - (hdrBottom + 12)));
    const targetTop = Math.min(m.maxTop, desiredTop);
    if (Math.abs(targetTop - curTop) > 4) {
      window.scrollTo({ top: targetTop, behavior: "smooth" });
    }
  } else {
    const cRect = m.el.getBoundingClientRect();
    const tRect = targetEl.getBoundingClientRect();
    const desiredTop = Math.max(0, Math.round(m.el.scrollTop + (tRect.top - cRect.top) - 14));
    const targetTop = Math.min(m.maxTop, desiredTop);
    if (Math.abs(targetTop - m.el.scrollTop) > 4) {
      m.el.scrollTo({ top: targetTop, behavior: "smooth" });
    }
  }
  sync_scroll_btn(false);
}

let ai_user_scrolled_up = false;
const on_ai_scroll = () => {
  if (!document.body.classList.contains("on-ai-page")) return;
  if (ai_busy) {
    const m = get_ai_scroll_metrics();
    if (m && m.dist > 48 && Date.now() >= scroll_btn_lock_until) {
      ai_user_scrolled_up = true;
    }
  }
  sync_scroll_btn(true);
};
$("messages")?.addEventListener("scroll", on_ai_scroll, { passive: true });
window.addEventListener("scroll", () => {
  if (is_window_ai_scroll()) on_ai_scroll();
}, { passive: true });

$("scrollBottomBtn")?.addEventListener("click", e => {
  const btn = e.currentTarget || $("scrollBottomBtn");
  if (btn) {
    btn.classList.add("hide");
    try { btn.blur(); } catch {}
  }
  const m = get_ai_scroll_metrics();
  if (!m) return;
  scroll_btn_lock_until = Date.now() + 700;
  if (m.isWindow) {
    window.scrollTo({ top: m.total, behavior: "smooth" });
  } else {
    m.el.scrollTo({ top: m.el.scrollHeight, behavior: "smooth" });
  }
  setTimeout(() => {
    scroll_btn_lock_until = 0;
    sync_scroll_btn(false);
  }, 720);
});

function follow_bottom() {
  // 流式输出期间禁止自动滚到底部；仅刷新“回到底部”按钮显隐，由用户点击决定何时回底
  sync_scroll_btn(true);
}

function scroll_messages_to_bottom(force = false) {
  const m = get_ai_scroll_metrics();
  if (!m) return;
  if (force) {
    scroll_btn_lock_until = Date.now() + 700;
    $("scrollBottomBtn")?.classList.add("hide");
    if (m.isWindow) {
      window.scrollTo({ top: m.total, behavior: "smooth" });
    } else {
      m.el.scrollTo({ top: m.el.scrollHeight, behavior: "smooth" });
    }
    setTimeout(() => {
      scroll_btn_lock_until = 0;
      sync_scroll_btn(false);
    }, 720);
  } else {
    sync_scroll_btn(true);
  }
}

const TOOLBOX_PAGES = new Set(["parser", "academic", "guide", "schedtools"]);
let last_toolbox_page = "parser";

function closeFloatingMenus() {
  $("chatSessionsPop")?.classList.add("hide");
  $("chatHistoryBtn")?.setAttribute("aria-expanded","false");
  if (typeof study_close_more === "function") study_close_more();
  if (typeof close_xz_selects === "function") close_xz_selects(); else document.querySelectorAll(".xz-select.open").forEach(el => { el.classList.remove("open"); el.querySelector(".xz-select-trigger")?.setAttribute("aria-expanded", "false"); });
}
let _histNav = false;   // popstate 触发的导航不回写历史
let _histPage = null;   // 最近一次写入历史的页面
window.addEventListener("popstate", e => {
  const st = e.state;
  if (!st || !st.xzPage || st.xzPage === cur_page) return;
  _histNav = true;
  try { go(st.xzPage); } finally { _histNav = false; }
});
function go(p) {
  closeFloatingMenus();
  if (p === "toolbox") p = last_toolbox_page || "parser";
  /* 浏览器历史：每个页面一条记录，后退键回到上一个页面（首次进入用 replaceState 打底） */
  try {
    if (!_histNav) {
      if (_histPage === null) history.replaceState({ xzPage: p }, "");
      else if (_histPage !== p) history.pushState({ xzPage: p }, "");
    }
    _histPage = p;
  } catch (e) {}
  if (p !== "ai" && typeof window.close_ai_studio === "function") window.close_ai_studio(true);
  if (p !== "study") {
    const __sp = $("studyPage");
    if (__sp && __sp.classList.contains("is-fullscreen") && typeof study_toggle_fullscreen === "function") study_toggle_fullscreen();
    if (typeof study_set_viewport === "function") study_set_viewport(false);
    if (typeof study_close_more === "function") study_close_more();
  }
  const isToolbox = TOOLBOX_PAGES.has(p);
  if (isToolbox) last_toolbox_page = p;
  cur_page = p;
  ["home", "notices", "tasks", "ai", "knowledge", "schedule", "study", "parser", "academic", "guide", "schedtools", "users", "analytics"].forEach(x =>
    $(`${x}Page`)?.classList.toggle("hide", x !== p)
  );
  /* T4：页面专属样式未就绪时先隐藏该页，加载完成（或超时/失败）后再揭示 */
  if (PAGE_CSS_FILES[p] && !__pageCssReady(p)) {
    const __pg = $(`${p}Page`);
    if (__pg) {
      __pg.style.visibility = "hidden";
      ensure_page_css(p).then(ok => {
        __pg.style.visibility = "";
        if (ok === false) toast("页面样式加载超时或失败，已使用基础布局；再次进入该页可重试");
      });
    }
  }
  $("toolboxTopbar")?.classList.toggle("hide", !isToolbox);
  $("toolboxTabs")?.querySelectorAll(".tb-tab[data-tb]").forEach(b => {
    const on = b.dataset.tb === p;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  document.body.classList.toggle("on-ai-page", p === "ai");
  document.querySelectorAll(".nav").forEach(b =>
    b.classList.toggle("active", b.dataset.page === p || (b.dataset.page === "toolbox" && isToolbox))
  );
  document.querySelectorAll(".tab-item").forEach(b =>
    b.classList.toggle("active", b.dataset.page === p)
  );
  const crumbGroupEl = $("crumbGroup");
  if (crumbGroupEl) {
    if (p === "users" || p === "analytics") crumbGroupEl.textContent = "系统管理";
    else if (p === "ai" || isToolbox) crumbGroupEl.textContent = "智能助手";
    else crumbGroupEl.textContent = "日常事务";
  }
  $("crumb").textContent = {
    home: "总览",
    notices: "通知公告",
    tasks: "我的待办",
    ai: "校务指南 AI",
    knowledge: "校规制度库",
    schedule: "超级课表",
    study: "学业自习室",
    parser: "群通知拆解",
    academic: "学业与奖助",
    guide: "校园办事向导",
    schedtools: "超级课表助手",
    users: "用户管理",
    analytics: "数据统计"
  }[p] || "总览";
  sidebar_el.classList.remove("open");
  if (typeof window.close_all_date_pickers === "function") window.close_all_date_pickers();
  if (typeof close_xz_selects === "function") close_xz_selects();
  if (typeof window.sync_nav_sliders === "function") window.sync_nav_sliders();
  document.documentElement.scrollTop = 0;
  if (document.body) document.body.scrollTop = 0;
  /* T1.5/T2c：进入页面时补绘；摘要模式下通知/待办进入页面才拉完整列表（带加载占位与重试） */
  if (p === "notices") {
    if (__summary_needs_notices()) __load_notices_page();
    else if (__lazyDirty.notices) render_notices();
  }
  if (p === "tasks") {
    if (__summary_needs_tasks()) __load_tasks_page();
    else if (__lazyDirty.tasks) render_tasks();
  }
  if (p === "home" && __lazyDirty.homeStrip && typeof render_home_schedule_strip === "function") {
    render_home_schedule_strip();
    __lazyDirty.homeStrip = false;
  }
  if (p === "ai") {
    ensure_katex();
    ensure_chat_restored();
    check_ai();
    refresh_kb_health();
    /* T2c：AI 页的工具舱/待办解读需要完整通知与待办，进入时按需补齐 */
    window.ensure_summary_lists?.();
    setTimeout(() => {
      sync_hot_nav();
      sync_scroll_btn(false);
    }, 60);
  } else {
    $("scrollBottomBtn")?.classList.add("hide");
  }
  if (p === "knowledge") load_knowledge();
  if (p === "schedule") {
    if (typeof bind_schedule_events === "function") bind_schedule_events();
    if (typeof render_schedule_all === "function") render_schedule_all();
    window.ensure_sched_ui?.();
  }
  if (p === "parser" && typeof window.init_parser_page === "function") window.init_parser_page();
  if (p === "academic" && typeof window.init_academic_page === "function") window.init_academic_page();
  if (p === "guide" && typeof window.init_guide_page === "function") window.init_guide_page();
  if (p === "schedtools" && typeof window.init_schedtools_page === "function") window.init_schedtools_page();
  if (typeof window.sync_nav_sliders === "function") {
    requestAnimationFrame(() => window.sync_nav_sliders());
    setTimeout(() => window.sync_nav_sliders(), 60);
  }
  if (p === "users") load_users();
  if (p === "analytics") load_stats();
  if (p === "study") study_open();
}

/* ===== T4 CSS 按页拆分：基础/共享样式在 style.css，首页与通用工具页在 page-misc.css（随入口加载）；
   其余页面专属规则（仅页面根 id / 专属弹窗 id 作用域）按需加载，未就绪时页面先隐藏、加载完成揭示，避免闪白 ===== */
const PAGE_CSS_FILES = {
  ai: lazy_asset_url("page-ai.css"),
  knowledge: lazy_asset_url("page-knowledge.css"),
  schedule: lazy_asset_url("page-schedule.css"),
  users: lazy_asset_url("page-admin.css"),
  analytics: lazy_asset_url("page-admin.css")
};
const __pageCssState = {};
function __pageCssReadyHref(href) { return !!(__pageCssState[href] && __pageCssState[href].loaded); }
function __pageCssReady(page) { const href = PAGE_CSS_FILES[page]; return !href || __pageCssReadyHref(href); }
function ensure_page_css(page, lowPriority = false) {
  const href = PAGE_CSS_FILES[page];
  if (!href) return Promise.resolve(true);
  const st = __pageCssState[href] || (__pageCssState[href] = { loaded: false, promise: null, failed: false });
  if (st.loaded) return Promise.resolve(true);
  if (st.promise) return st.promise;
  st.failed = false;
  st.promise = new Promise(resolve => {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    if (lowPriority) l.fetchPriority = "low";
    l.dataset.xzPageCss = href.split("?")[0];
    let settled = false;
    const finish = ok => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok) {
        st.loaded = true; st.failed = false;
        resolve(true);
      } else {
        /* 失败或超时：移除失效/迟到的 link 并重置在途状态；再次进入页面或显式重试可重新加载，避免旧样式晚到重复插入 */
        try { l.onload = null; l.onerror = null; if (l.parentNode) l.parentNode.removeChild(l); } catch (e) {}
        st.loaded = false; st.failed = true; st.promise = null;
        resolve(false);
      }
    };
    l.onload = () => finish(true);
    l.onerror = () => finish(false);
    document.head.appendChild(l);
    const timer = setTimeout(() => { if (!st.loaded) finish(false); }, 2500);
  });
  return st.promise;
}
window.ensure_page_css = ensure_page_css;
let __pageCssPrefetchStarted = false;
function prefetch_page_css_lazy() {
  if (__pageCssPrefetchStarted) return;
  try {
    const conn = navigator.connection;
    if (conn && (conn.saveData || conn.effectiveType === "slow-2g" || conn.effectiveType === "2g")) return;
  } catch {}
  __pageCssPrefetchStarted = true;
  const isAdmin = typeof me !== "undefined" && me && me.role === "admin";
  const pages = [...new Set(Object.values(PAGE_CSS_FILES))]
    .map(href => Object.keys(PAGE_CSS_FILES).find(pg => PAGE_CSS_FILES[pg] === href))
    .filter(pg => pg && (isAdmin || (pg !== "users" && pg !== "analytics")));
  let idx = 0;
  const step = () => {
    if (idx >= pages.length) return;
    const pg = pages[idx++];
    if (!__pageCssReady(pg)) ensure_page_css(pg, true);
    setTimeout(step, 180);
  };
  /* 登录后空闲时再取，避免与首屏关键资源争抢；进入页面时仍会立即按需加载 */
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(() => step(), { timeout: 2500 });
  else setTimeout(step, 900);
}

let boot_gate_done = false;
let __bootFailsafeTimer = null;
function clear_boot_failsafe() {
  if (__bootFailsafeTimer) {
    clearTimeout(__bootFailsafeTimer);
    __bootFailsafeTimer = null;
  }
}
function notify_native_boot_ready() {
  try { window.AndroidBridge?.onAppDataReady?.(); } catch {}
}
function arm_boot_failsafe(timeoutMs = 13000) {
  clear_boot_failsafe();
  __bootFailsafeTimer = setTimeout(async () => {
    __bootFailsafeTimer = null;
    if (boot_gate_done) return;
    if (me) {
      set_boot_progress(100, "已进入首页 ✨", false);
      await finish_boot_gate(false);
    } else {
      set_boot_progress(35, "加载超时，请检查网络后点击重试", true);
      notify_native_boot_ready();
    }
  }, timeoutMs);
}
function set_boot_progress(pct, text, isError = false) {
  const splash = $("appBootSplash");
  const bar = $("appBootBarFill");
  const pctEl = $("appBootPct");
  const status = $("appBootStatus");
  const clamped = Number.isFinite(pct) ? Math.round(Math.max(8, Math.min(100, pct))) : null;
  if (bar && clamped !== null) bar.style.width = clamped + "%";
  if (pctEl && clamped !== null) pctEl.textContent = clamped + "%";
  if (status && text) status.textContent = text;
  if (splash) splash.classList.toggle("is-error", !!isError);
  try {
    window.__XZ_BOOT_ERROR__ = isError ? String(text || "加载失败") : "";
  } catch {}
}

function next_paint() {
  return new Promise(resolve => {
    let settled = false;
    const fin = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    setTimeout(fin, 80);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => requestAnimationFrame(fin));
    } else {
      setTimeout(fin, 16);
    }
  });
}

function wait_assets_ready() {
  /* T1：首个可交互帧即可操作，不再等待 window.load（远端资源失败/慢不阻塞登录与首页）；
     字体最多给 300ms，超时直接以回退字体呈现 */
  const fontsDone = (document.fonts && document.fonts.ready)
    ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 300))])
    : Promise.resolve();
  return fontsDone.then(() => next_paint());
}

async function finish_boot_gate(showAuth) {
  clear_boot_failsafe();
  try { window.__XZ_BOOT_ERROR__ = ""; } catch {}
  const authEl = $("auth");
  const appEl = $("app");
  const splash = $("appBootSplash");
  if (authEl) authEl.classList.toggle("hide", !showAuth);
  if (appEl) appEl.classList.toggle("hide", !!showAuth);
  document.documentElement.classList.remove("app-booting", "has-saved-auth");
  try { sync_theme_root(document.documentElement.classList.contains("dark")); } catch {}
  try { await next_paint(); } catch {}
  /* T1：数据就绪即交接 —— 不再强制补足 720ms 最少展示或额外 220ms 等待；
     淡出开始即把点击交给下面的页面，焦点不会被遮罩吞掉 */
  if (splash && !splash.classList.contains("is-done")) {
    splash.classList.add("is-ready", "is-done");
    splash.style.pointerEvents = "none";
    setTimeout(() => {
      if (splash.classList.contains("is-done")) splash.style.display = "none";
    }, 380);
  }
  boot_gate_done = true;
  notify_native_boot_ready();
}

$("appBootRetryBtn")?.addEventListener("click", async () => {
  set_boot_progress(28, "正在重新连接校园服务…", false);
  if (!token) {
    try { token = localStorage.getItem("xz_token") || ""; } catch {}
  }
  if (token) {
    arm_boot_failsafe(13000);
    await enter(true);
  } else {
    set_boot_progress(100, "校园服务已就绪 ✨", false);
    await finish_boot_gate(true);
    schedule_check_ai();
  }
});

let __inBootRevalidate = false;
async function __revalidate_boot_summary(expectedToken) {
  __inBootRevalidate = true;
  try {
    let summary = null;
    const earlyP = window.__XZ_EARLY_HOME__;
    if (earlyP) window.__XZ_EARLY_HOME__ = null;
    if (earlyP && token === expectedToken) {
      const earlyResp = await Promise.race([
        earlyP,
        new Promise(r => setTimeout(() => r(null), 9000))
      ]);
      if (earlyResp && earlyResp.ok) {
        const parsed = await earlyResp.json().catch(() => null);
        if (parsed && parsed.me) summary = parsed;
      } else if (earlyResp && earlyResp.status === 401) {
        if (token === expectedToken) handle_session_expired(false);
        return;
      }
    }
    if (!summary && token === expectedToken) {
      summary = await api("/sync/home", { method: "POST", timeoutMs: 12000 });
    }
    if (!token || token !== expectedToken) return;
    if (summary && summary.me) {
      me = summary.me;
      homeSummary = __build_home_summary(summary, homeSummary);
      if (!homeSummary.scheduleFailed && summary.schedule) {
        api_prefetch.set("/schedule", summary.schedule);
        if (typeof load_schedule === "function") {
          Promise.resolve(load_schedule()).catch(() => {});
        }
      }
      const dname = String((me && (me.display_name || me.username)) || "同学");
      if ($("userName")) $("userName").textContent = dname;
      if ($("welcomeName")) $("welcomeName").textContent = dname;
      if ($("avatar")) $("avatar").textContent = dname.slice(0, 1);
      if ($("userRole")) $("userRole").textContent = me?.role === "admin" ? "系统管理员" : "学生用户";
      $("newNotice")?.classList.toggle("hide", me?.role !== "admin");
      document.querySelectorAll(".admin-only").forEach(el => el.classList.toggle("hide", me?.role !== "admin"));
      render_home();
      schedule_check_ai();
      setTimeout(prefetch_page_css_lazy, 500);
    }
  } catch (e) {
    if (e && e.status === 401) {
      if (token === expectedToken) handle_session_expired(false);
      return;
    }
    if (homeSummary) {
      homeSummary.statsFailed = true;
      homeSummary.recentFailed = true;
      if (typeof __render_home_sync_notice === "function") __render_home_sync_notice();
    }
  } finally {
    __inBootRevalidate = false;
  }
}

async function enter(isBoot = false) {
  if (!token) {
    try { token = localStorage.getItem("xz_token") || ""; } catch {}
  }
  if (isBoot && !boot_gate_done) {
    set_boot_progress(45, "正在翻阅 117 份校园规章并验证身份…", false);
    arm_boot_failsafe(13000);
  }
  api_prefetch.clear();
  __checkAiAt = 0;
  __checkKbAt = 0;
  homeSummary = null;
  notices = [];
  tasks = [];
  noticesFullLoaded = false;
  tasksFullLoaded = false;
  __summaryListsPromise = null;

  /* SWR 秒开通道：有本地有效快照时直接进首页，后台静默校验并刷新；401 立即踢回登录页 */
  if (isBoot && !boot_gate_done && token && summary_mode_active()) {
    const snap = read_boot_snap();
    if (snap) {
      try {
        me = { id: snap.uid, username: snap.uname, display_name: snap.dname || snap.uname, role: snap.role || "student" };
        homeSummary = __build_home_summary({
          me,
          stats: {
            notices: Number(snap.n) || 0,
            pendingTasks: Number(snap.p) || 0,
            doneTasks: Number(snap.d) || 0,
            tasks: (Number(snap.p) || 0) + (Number(snap.d) || 0)
          },
          recentNotices: Array.isArray(snap.recent) ? snap.recent : [],
          schedule: null,
          partial: []
        }, null);
        const dname = String(me.display_name || me.username || "同学");
        if ($("userName")) $("userName").textContent = dname;
        if ($("welcomeName")) $("welcomeName").textContent = dname;
        if ($("avatar")) $("avatar").textContent = dname.slice(0, 1);
        if ($("userRole")) $("userRole").textContent = me.role === "admin" ? "系统管理员" : "学生用户";
        $("newNotice")?.classList.toggle("hide", me.role !== "admin");
        let d = new Date();
        if ($("today")) $("today").textContent = d.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" });
        if ($("dateBig")) $("dateBig").textContent = d.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
        document.querySelectorAll(".admin-only").forEach(el => el.classList.toggle("hide", me.role !== "admin"));
        load_starred_notices();
        render_home();
        try {
          const cachedSched = JSON.parse(localStorage.getItem(schedCacheKey()) || "null");
          if (Array.isArray(cachedSched?.courses)) {
            schedState.startDate = cachedSched.start_date || schedState.startDate;
            schedState.totalWeeks = Number(cachedSched.total_weeks) || 18;
            schedState.courses = cachedSched.courses;
            schedState.version = cachedSched.base_updated_at ?? null;
            schedState.dirty = !!cachedSched.dirty;
            render_home_schedule_strip();
          }
        } catch {}
        if (cur_page === "home") go("home");
        else go(cur_page);
        set_boot_progress(100, "已恢复首页，正在后台同步…", false);
        await finish_boot_gate(false);
        void __revalidate_boot_summary(token);
        return;
      } catch (swrErr) {
        console.warn("Boot SWR fallback:", swrErr);
      }
    }
  }
  try {
    let boot = null;
    let summary = null;
    if (summary_mode_active()) {
      /* T2c：首屏摘要接口（一次鉴权、只取首页需要的字段）；优先复用 <head> 中提前并发发起的预取响应 */
      try {
        const earlyP = isBoot ? window.__XZ_EARLY_HOME__ : null;
        if (earlyP) window.__XZ_EARLY_HOME__ = null;
        if (earlyP && token === (() => { try { return localStorage.getItem("xz_token") || ""; } catch { return ""; } })()) {
          const earlyResp = await Promise.race([
            earlyP,
            new Promise(r => setTimeout(() => r(null), 9000))
          ]);
          if (earlyResp && earlyResp.ok) {
            const parsed = await earlyResp.json().catch(() => null);
            summary = (parsed && parsed.me) ? parsed : await api("/sync/home", { method: "POST", timeoutMs: isBoot ? 12000 : 15000 });
          } else if (earlyResp && earlyResp.status === 401) {
            const err401 = new Error("登录状态已过期，请重新登录");
            err401.status = 401;
            throw err401;
          } else if (earlyResp && [404, 405, 501].includes(earlyResp.status)) {
            __summaryUnsupported = true;
            summary = null;
          } else {
            summary = await api("/sync/home", { method: "POST", timeoutMs: isBoot ? 12000 : 15000 });
          }
        } else {
          summary = await api("/sync/home", { method: "POST", timeoutMs: isBoot ? 12000 : 15000 });
        }
      } catch (e0) {
        if (e0 && e0.status === 401) throw e0;
        if (e0 && [404, 405, 501].includes(e0.status)) {
          __summaryUnsupported = true;
          summary = null;
        } else {
          throw e0; // 500/超时等：不切换接口版本，走失败重试
        }
      }
    }
    if (summary && summary.me) {
      me = summary.me;
      homeSummary = __build_home_summary(summary, null);
      if (!homeSummary.scheduleFailed && summary.schedule) api_prefetch.set("/schedule", summary.schedule);
      setTimeout(() => api_prefetch.clear(), 8000);
    } else if (summary_mode_active()) {
      throw Error("首页摘要返回异常，请稍后重试");
    } else {
      // XW-Sync 并行聚合：一次往返拿回 me + notices + tasks + schedule（旧接口保留）
      try {
        boot = await api("/sync/boot", { method: "POST" });
      } catch (e0) {
        if (e0 && e0.status === 401) throw e0;
        boot = null; // 聚合接口不可用时自动回退到旧的逐项加载流程
      }
      if (boot && boot.me) {
        me = boot.me;
        api_prefetch.set("/notices", Array.isArray(boot.notices) ? boot.notices : []);
        api_prefetch.set("/tasks", Array.isArray(boot.tasks) ? boot.tasks : []);
        api_prefetch.set("/schedule", boot.schedule || null);
        noticesFullLoaded = true;
        tasksFullLoaded = true;
        setTimeout(() => api_prefetch.clear(), 8000);
      } else {
        me = await api("/me");
      }
    }
  } catch (e) {
    if (e.status === 401) {
      clear_boot_snaps();
      clear_saved_auth(false);
      token = "";
      await wait_assets_ready();
      if (isBoot && !boot_gate_done) {
        set_boot_progress(100, "请先登录账号", false);
        await finish_boot_gate(true);
      } else {
        $("auth").classList.remove("hide");
        $("app").classList.add("hide");
        sync_theme_root(document.documentElement.classList.contains("dark"));
        try { window.AndroidBridge?.onAppDataReady?.(); } catch {}
      }
      return;
    }
    if (isBoot && !boot_gate_done) {
      clear_boot_failsafe();
      set_boot_progress(35, (e && e.message ? e.message : "网络连接异常") + "，请点击重试", true);
      notify_native_boot_ready();
      return;
    }
    if (!me) {
      document.documentElement.classList.remove("has-saved-auth");
      $("auth").classList.remove("hide");
      $("app").classList.add("hide");
      sync_theme_root(document.documentElement.classList.contains("dark"));
    }
    toast(e.message);
    try { window.AndroidBridge?.onAppDataReady?.(); } catch {}
    return;
  }

  try {
    if (isBoot && !boot_gate_done) {
      set_boot_progress(75, "正在核对本周课表、通知与待办…", false);
    }
    const sched_req = (typeof load_schedule === "function")
      ? Promise.race([Promise.resolve(load_schedule()), new Promise(r => setTimeout(r, 4500))]).catch(() => {})
      : Promise.resolve();

    if (summary_mode_active() && homeSummary) {
      /* T2c：首屏只用摘要（通知 3 条 + 计数 + 课表），完整通知/待办零请求，按需再取 */
      await Promise.all([sched_req, wait_assets_ready()]);
      if (!token || !me) {
        if (isBoot && !boot_gate_done) {
          set_boot_progress(100, "请先登录账号", false);
          await finish_boot_gate(true);
        }
        return;
      }
    } else {
      const data_req = Promise.allSettled([api("/notices"), api("/tasks")]);
      /* T1：AI 探测不再阻塞首屏（首屏渲染完成后再发，同一会话共享一次请求） */
      const [[n, t]] = await Promise.all([data_req, sched_req, wait_assets_ready()]);
      if (!token || !me) {
        if (isBoot && !boot_gate_done) {
          set_boot_progress(100, "请先登录账号", false);
          await finish_boot_gate(true);
        }
        return;
      }
      if (n.status === "fulfilled") { notices = Array.isArray(n.value) ? n.value : []; noticesFullLoaded = true; }
      if (t.status === "fulfilled") { tasks = Array.isArray(t.value) ? t.value : []; tasksFullLoaded = true; }
      if (n.status === "rejected" || t.status === "rejected") toast("部分数据暂未同步，已显示可用内容，稍后可重试。");
    }
  } catch (e) {
    if (isBoot && !boot_gate_done) {
      clear_boot_failsafe();
      set_boot_progress(60, (e && e.message ? e.message : "数据同步失败") + "，请点击重试", true);
      notify_native_boot_ready();
      return;
    }
    toast(e.message);
  }

  try {
    const dname = String((me && (me.display_name || me.username)) || "同学");
    if ($("userName")) $("userName").textContent = dname;
    if ($("welcomeName")) $("welcomeName").textContent = dname;
    if ($("avatar")) $("avatar").textContent = dname.slice(0, 1);
    if ($("userRole")) $("userRole").textContent = me?.role === "admin" ? "系统管理员" : "学生用户";
    $("newNotice")?.classList.toggle("hide", me?.role !== "admin");
    let d = new Date();
    if ($("today")) {
      $("today").textContent = d.toLocaleDateString("zh-CN", {
        year: "numeric",
        month: "long",
        day: "numeric",
        weekday: "long"
      });
    }
    if ($("dateBig")) {
      $("dateBig").textContent = d.toLocaleDateString("zh-CN", {
        month: "2-digit",
        day: "2-digit"
      });
    }
    document
      .querySelectorAll(".admin-only")
      .forEach(el => el.classList.toggle("hide", me?.role !== "admin"));
    load_starred_notices();
    render_home();
    render_notices();
    render_tasks();
    if (typeof render_schedule_all === "function") render_schedule_all();
    if (cur_page === "home") go("home");
    else if (summary_mode_active()) go(cur_page);
    schedule_check_ai();
    setTimeout(prefetch_page_css_lazy, 500);
  } catch (renderErr) {
    console.error("Boot render error:", renderErr);
    try { toast("部分界面模块初始化异常，已进入首页"); } catch {}
  }

  if (!boot_gate_done) {
    set_boot_progress(100, "一切就绪，欢迎回来 ✨", false);
    await finish_boot_gate(false);
  } else {
    document.documentElement.classList.remove("has-saved-auth");
    $("auth")?.classList.add("hide");
    $("app")?.classList.remove("hide");
    try { sync_theme_root(document.documentElement.classList.contains("dark")); } catch {}
    notify_native_boot_ready();
  }
}

async function refresh() {
  /* T2c：摘要模式下刷新摘要（首页计数/最近通知），已加载的完整列表一并刷新；完整集合未加载时保持“未加载”状态 */
  if (summary_mode_active() && homeSummary) {
    try {
      const jobs = [api("/sync/home", { method: "POST" }).catch(() => null)];
      if (noticesFullLoaded) jobs.push(api("/notices").then(v => { if (Array.isArray(v)) notices = v; }).catch(() => {}));
      if (tasksFullLoaded) jobs.push(api("/tasks").then(v => { if (Array.isArray(v)) tasks = v; }).catch(() => {}));
      const [sum] = await Promise.all(jobs);
      if (!me) return;
      if (sum && sum.me) {
        me = sum.me;
        homeSummary = __build_home_summary(sum, homeSummary);
        __sync_summary_from_loaded_lists();
      } else if (sum === null && homeSummary) {
        /* 摘要刷新整包失败：保留已有有效值，强制标记待更新 */
        homeSummary.statsFailed = true;
        homeSummary.recentFailed = true;
        homeSummary.partial = Array.from(new Set([...(homeSummary.partial || []), "stats", "recentNotices"]));
      }
      render_home();
      if (noticesFullLoaded) { __lazyDirty.notices = true; if (cur_page === "notices") render_notices(); }
      if (tasksFullLoaded) { __lazyDirty.tasks = true; if (cur_page === "tasks") render_tasks(); }
    } catch (e) {
      toast(e.message);
    }
    return;
  }
  try {
    const [n, t] = await Promise.all([api("/notices"), api("/tasks")]);
    if (!me) return;
    notices = n;
    tasks = t;
    noticesFullLoaded = true;
    tasksFullLoaded = true;
    render_home();
    render_notices();
    render_tasks();
  } catch (e) {
    toast(e.message);
  }
}

function date(s) {
  if (!s) return "未设置截止日期";
  let d = new Date(s);
  return isNaN(d) ? s : d.toLocaleDateString("zh-CN");
}

function due_markup(due_str, status) {
  if (!due_str) return `<span>未设置截止日期</span>`;
  if (status === "completed") return `<span>${ico("clock","ico-xs")}截止日期：${esc(due_str)}</span>`;
  const now = new Date();
  const today_local = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const due_parts = String(due_str).slice(0, 10).split("-").map(Number);
  const due_local = due_parts.length === 3 ? new Date(due_parts[0], due_parts[1] - 1, due_parts[2]) : new Date(due_str);
  const diff = Math.round((due_local - today_local) / 86400000);
  if (!isNaN(diff)) {
    if (diff < 0) {
      return `<span class="due-tag overdue">${ico("alert","ico-xs")}已逾期 (${esc(due_str)})</span>`;
    }
    if (diff <= 3) {
      return `<span class="due-tag soon">${ico("alert","ico-xs")}剩 ${diff} 天截止 (${esc(due_str)})</span>`;
    }
  }
  return `<span>${ico("clock","ico-xs")}截止日期：${esc(due_str)}</span>`;
}

function set_badges(pending_count) {
  const nav_badge = $("navTaskBadge");
  const mob_badge = $("mobTaskBadge");
  if (nav_badge) {
    nav_badge.textContent = pending_count;
    nav_badge.classList.toggle("hide", pending_count === 0);
  }
  if (mob_badge) {
    mob_badge.textContent = pending_count;
    mob_badge.classList.toggle("hide", pending_count === 0);
  }
}

function render_home() {
  __sync_summary_from_loaded_lists();
  const __hc = __summary_counts();
  /* 首次失败未知时显示 —（禁止写成 0）；有上次有效值时保留旧值并另行提示待更新 */
  $("statNotices").textContent = __hc.unknown ? "—" : __hc.notices;
  $("statPending").textContent = __hc.unknown ? "—" : __hc.pending;
  $("statDone").textContent = __hc.unknown ? "—" : __hc.done;
  if (!__hc.unknown) set_badges(__hc.pending);
  const __recentUnloaded = !!(summary_mode_active() && homeSummary && homeSummary.recentFailed && !noticesFullLoaded && !(homeSummary.goodRecent && homeSummary.goodRecent.length));

  const recentList = __home_recent_list();
  $("recent").innerHTML = __recentUnloaded
    ? '<div class="empty">通知暂未加载，请稍后重试。</div>'
    : (recentList
      .map(
        (n, idx) => `<div class="notice-row">
          <span class="bullet"></span>
          <div style="flex:1;min-width:0">
            <h4>${esc(n.title)}</h4>
            <p>${esc(String(n.body || "").replace(/\s*\n+\s*/g, " · ").trim())}</p>
            <div class="meta">
              <span class="tag">${esc(n.category)}</span>
              <span>${date(n.created_at)}</span>
              ${n.deadline ? `<span>${ico("clock","ico-xs")}截止：${esc(n.deadline)}</span>` : ""}
              <button type="button" class="notice-ai-link" data-recent-ai="${idx}" title="让校务指南 AI 解读此通知">${ico("sparkles", "ico-xs")}AI 解读</button>
            </div>
          </div>
        </div>`
      )
      .join("") || '<div class="empty">暂无通知公告</div>');
  __render_home_sync_notice();

  $("recent").querySelectorAll("[data-recent-ai]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const item = recentList[Number(btn.dataset.recentAi)];
      if (!item) return;
      /* T2c：摘要里的通知只带短正文；发起 AI 解读前按 id 补取完整原文（取不到时回退摘要正文） */
      let full = item;
      if (summary_mode_active() && !noticesFullLoaded) {
        try { const r = await api("/notices/" + item.id); if (r && r.id) full = r; } catch {}
      }
      const bodyText = String(full.body || item.body || "").replace(/\s+/g, " ").trim().slice(0, 900);
      const titleText = full.title || item.title;
      const prompt = `请帮我解读校内通知《${titleText}》，提取关键时间节点、办理要求、准备材料与待办事项：\n${bodyText}`;
      go("ai");
      const qBox = $("question");
      if (qBox) {
        qBox.value = prompt;
        qBox.dispatchEvent(new Event("input", { bubbles: true }));
        auto_resize_question();
        $("askForm")?.requestSubmit();
      }
    });
  });

  __render_home_sync_notice();
  save_home_snap();
}

function render_notices() {
  if (cur_page !== "notices" || __summary_needs_notices()) { __lazyDirty.notices = true; return; }
  __lazyDirty.notices = false;
  let q = ($("search").value || "").toLowerCase(),
    cat = $("category").value;
  $("clearSearch")?.classList.toggle("hide", !q);

  const active_pill_cat = document.querySelector("#catPills .pill-btn.active")?.dataset.cat ?? "";
  const only_starred = active_pill_cat === "__starred__";

  const star_badge = $("starCountBadge");
  if (star_badge) star_badge.textContent = starred_notice_ids.size ? `(${starred_notice_ids.size})` : "";

  let list = notices.filter(n => {
    if (only_starred && !starred_notice_ids.has(Number(n.id))) return false;
    if (!only_starred && cat && n.category !== cat) return false;
    if (q && !(n.title + n.body + (n.publisher || "")).toLowerCase().includes(q)) return false;
    return true;
  });

  list = [...list].sort((a, b) => {
    const sa = starred_notice_ids.has(Number(a.id)) ? 1 : 0;
    const sb = starred_notice_ids.has(Number(b.id)) ? 1 : 0;
    return sb - sa;
  });

  const admin = me?.role === "admin";
  const task_notice_ids = new Set(tasks.map(t => Number(t.notice_id)));

  $("noticeCards").innerHTML =
    list
      .map(n => {
        const already_in_task = task_notice_ids.has(Number(n.id));
        const is_starred = starred_notice_ids.has(Number(n.id));
        return `<article class="notice-card ${is_starred ? "starred" : ""}" data-glass="2">
          <div class="notice-top">
            <div class="notice-tags">
              <span class="tag">${esc(n.category)}</span>
              ${is_starred ? `<span class="tag star-tag">${ico("star-fill","ico-xs")}已置顶收藏</span>` : ""}
            </div>
            <div class="notice-actions">
              <button type="button" class="ai-btn" data-ai-notice="${n.id}">${ico("sparkles")}AI 解读</button>
              <button type="button" class="outline ${already_in_task ? "added" : ""}" data-add="${n.id}">
                ${already_in_task ? ico("check", "ico-xs") + "已在待办" : ico("plus", "ico-xs") + "加入待办"}
              </button>
              <button type="button" class="outline icon-only ${is_starred ? "starred-btn" : ""}" data-star-notice="${n.id}"
                title="${is_starred ? "取消收藏" : "收藏并置顶"}" aria-label="${is_starred ? "取消收藏" : "收藏并置顶"}">
                ${is_starred ? ico("star-fill") : ico("star")}
              </button>
              <button type="button" class="outline icon-only" data-copy-notice="${n.id}" title="复制通知全文" aria-label="复制通知全文">${ico("copy")}</button>
              ${admin ? `<button type="button" class="outline icon-only" data-edit-notice="${n.id}" title="编辑通知" aria-label="编辑通知">${ico("edit")}</button>` : ""}
              ${admin ? `<button type="button" class="danger icon-only" data-delete-notice="${n.id}" title="删除通知" aria-label="删除通知">${ico("trash")}</button>` : ""}
            </div>
          </div>
          <h3>${esc(n.title)}</h3>
          <p>${esc(n.body)}</p>
          <div class="meta">
            <span>发布人：${esc(n.publisher || "—")}</span>
            <span>发布于：${date(n.created_at)}</span>
            <span>适用对象：${esc(n.audience || "全体学生")}</span>
            ${n.deadline ? `<span>${ico("clock","ico-xs")}截止：${esc(n.deadline)}</span>` : ""}
          </div>
        </article>`;
      })
      .join("") || '<div class="panel empty">没有找到符合条件的通知公告。</div>';

}

$("search").oninput = debounce(render_notices, 120);
$("clearSearch")?.addEventListener("click", () => {
  $("search").value = "";
  render_notices();
});
$("category").onchange = () => {
  document.querySelectorAll("#catPills .pill-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.cat === $("category").value);
  });
  render_notices();
};
document.querySelectorAll("#catPills .pill-btn").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll("#catPills .pill-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    if (btn.dataset.cat !== "__starred__") {
      $("category").value = btn.dataset.cat;
      if (typeof sync_xz_select === "function") sync_xz_select($("category"));
    }
    render_notices();
  };
});

/* ---- 我的待办 ---- */
$("taskFilter").onchange = render_tasks;
$("taskSearch")?.addEventListener("input", debounce(render_tasks, 120));

$("addTaskForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const title = $("newTaskTitle").value.trim();
  const due_date = $("newTaskDue").value;
  if (!title) return;
  try {
    await api("/tasks", {
      method: "POST",
      body: JSON.stringify({ title, due_date })
    });
    $("newTaskTitle").value = "";
    $("newTaskDue").value = "";
    tasks = await api("/tasks"); tasksFullLoaded = true;
    render_tasks();
    render_home();
    toast("已添加个人待办事项");
  } catch (err) {
    toast(err.message);
  }
});

$("markAllDone")?.addEventListener("click", async () => {
  const pending_list = tasks.filter(t => t.status === "pending");
  if (!pending_list.length) return toast("当前没有待处理的任务");
  try {
    try {
      await api("/tasks/complete-all", { method: "POST" });
    } catch (eAll) {
      if (eAll && eAll.status === 401) throw eAll;
      await Promise.all(
        pending_list.map(t =>
          api("/tasks/" + t.id, {
            method: "PATCH",
            body: JSON.stringify({ status: "completed" })
          })
        )
      );
    }
    tasks = await api("/tasks"); tasksFullLoaded = true;
    render_tasks();
    render_home();
    toast(`已将 ${pending_list.length} 项待办全部标为完成`);
  } catch (e) {
    toast(e.message);
  }
});

$("clearCompletedTasks")?.addEventListener("click", async () => {
  const done_list = tasks.filter(t => t.status === "completed");
  if (!done_list.length) return toast("当前没有已完成的任务可清理");
  if (!(await ui_confirm(`确定清理全部 ${done_list.length} 项已完成的待办事项吗？`, { title: "清理已完成待办", danger: true }))) return;
  try {
    const res = await api("/tasks/completed", { method: "DELETE" });
    tasks = await api("/tasks"); tasksFullLoaded = true;
    render_tasks();
    render_home();
    render_notices();
    toast(res.message || "已清理已完成待办");
  } catch (e) {
    toast(e.message);
  }
});

$("closeEditTaskDialog")?.addEventListener("click", () => $("editTaskDialog").close());
$("cancelEditTaskDialog")?.addEventListener("click", () => $("editTaskDialog").close());
$("editTaskForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const id = Number($("editTaskId").value);
  const title = $("editTaskTitle").value.trim();
  if (!title) return toast("请填写待办标题");
  const btn = $("saveEditTask");
  btn.disabled = true;
  try {
    await api("/tasks/" + id, { method: "PATCH", body: JSON.stringify({ title, due_date: $("editTaskDue").value }) });
    tasks = await api("/tasks"); tasksFullLoaded = true;
    render_tasks(); render_home();
    $("editTaskDialog").close();
    toast("待办内容与截止日期已更新");
  } catch (e) { toast(e.message || "保存失败"); }
  finally { btn.disabled = false; }
});

function render_tasks() {
  if (cur_page !== "tasks" || __summary_needs_tasks()) { __lazyDirty.tasks = true; return; }
  __lazyDirty.tasks = false;
  let f = $("taskFilter").value,
    q = ($("taskSearch")?.value || "").toLowerCase().trim(),
    list = tasks.filter(
      t => (f === "all" || t.status === f) && (!q || t.title.toLowerCase().includes(q))
    ),
    p = tasks.filter(t => t.status === "pending").length,
    d = tasks.length - p;

  $("taskTotal").textContent = tasks.length;
  $("taskOpen").textContent = p;
  $("taskDone").textContent = d;

  const pct = tasks.length ? Math.round((d / tasks.length) * 100) : 0;
  if ($("taskPercent")) $("taskPercent").textContent = pct + "%";
  if ($("taskProgressBar")) $("taskProgressBar").style.width = pct + "%";

  $("taskList").innerHTML =
    list
      .map(
        t => `<div class="taskrow task-item ${t.status === "completed" ? "done" : ""}">
          <input type="checkbox" data-task="${t.id}" ${t.status === "completed" ? "checked" : ""}>
          <div class="tasktext">
            <b data-edit-task="${t.id}" title="点击修改待办内容">${esc(t.title)}</b>
            <small>
              ${due_markup(t.due_date, t.status)}
              <span>· ${t.notice_id ? "来自通知" : "个人待办"}</span>
              <span>· 创建于 ${t.created_at ? esc(date(t.created_at)) : "—"}</span>
            </small>
          </div>
          <span class="tag">${t.status === "completed" ? "已完成" : "待处理"}</span>
          <button type="button" class="task-del-btn" data-del-task="${t.id}" title="删除此待办" aria-label="删除此待办">${ico("trash")}</button>
        </div>`
      )
      .join("") ||
    '<div class="empty">暂无符合条件的待办事项。可在上方添加个人待办，或使用“AI 拆解通知 / 校务指南 AI”一键导入。</div>';

}

$("newNotice").onclick = () => {
  $("nEditId").value = "";
  $("dialogTitle").textContent = "发布校园通知";
  $("submitNoticeBtn").textContent = "确认发布";
  $("noticeForm").reset();
  $("nAudience").value = "全体学生";
  $("nTasksWrap")?.classList.remove("hide");
  $("dialog").showModal();
};
$("closeDialog").onclick = () => $("dialog").close();
$("cancelDialog").onclick = () => $("dialog").close();

$("noticeForm").onsubmit = async e => {
  e.preventDefault();
  const edit_id = $("nEditId").value;
  try {
    if (edit_id) {
      await api("/notices/" + edit_id, {
        method: "PATCH",
        body: JSON.stringify({
          title: $("nTitle").value.trim(),
          category: $("nCategory").value,
          audience: $("nAudience").value.trim(),
          deadline: $("nDeadline").value,
          body: $("nBody").value.trim()
        })
      });
      toast("通知修改已保存，关联待办已同步更新");
    } else {
      await api("/notices", {
        method: "POST",
        body: JSON.stringify({
          title: $("nTitle").value.trim(),
          category: $("nCategory").value,
          audience: $("nAudience").value.trim(),
          deadline: $("nDeadline").value,
          body: $("nBody").value.trim(),
          create_tasks: $("nTasks").checked
        })
      });
      toast("通知发布成功");
    }
    $("dialog").close();
    $("noticeForm").reset();
    $("nAudience").value = "全体学生";
    await refresh();
  } catch (e) {
    toast(e.message);
  }
};

/* ---- 全站横向区域抓取拖动（仅桌面鼠标拖动，不影响普通点击和移动端触摸滚动） ---- */
(function init_global_grab_scroll() {
  const selector = [
    '#knowledgePage .cat-pills', '#noticesPage #catPills', '#knowledgePills',
    '#schedDeskDateStrip', '#schedDateStrip', '#schedDeskWeekStrip', '#schedWeekStrip',
    '.sched-week-strip', '.sched-date-strip', '.sched-wg-wrap', '.sched-matrix-inner',
    '.doc-font-group', '.doc-m-font-seg', '.sched-m-seg', '.sched-d-seg'
  ].join(',');
  let active = null;
  let suppressClickEl = null;
  let suppressClickUntil = 0;

  function eligible(el) {
    if (!el || el.matches('.suggestions')) return false;
    return el.scrollWidth > el.clientWidth + 4;
  }
  document.addEventListener('pointerdown', e => {
    suppressClickEl = null;
    suppressClickUntil = 0;
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const target = e.target instanceof Element ? e.target : e.target?.parentElement;
    const el = target ? target.closest(selector) : null;
    if (!eligible(el)) return;
    active = { el, id:e.pointerId, x:e.clientX, left:el.scrollLeft, moved:false };
    el.classList.add('is-grab-scroll');
  }, {passive:true});
  document.addEventListener('pointermove', e => {
    if (!active || active.id !== e.pointerId) return;
    const dx = e.clientX - active.x;
    if (!active.moved && Math.abs(dx) < 7) return;
    if (!active.moved) {
      active.moved = true;
      active.el.classList.add('is-grab-scrolling');
      try { active.el.setPointerCapture(e.pointerId); } catch (_) {}
    }
    active.el.scrollLeft = active.left - dx;
    if (e.cancelable) e.preventDefault();
  }, {passive:false});
  function finish(e) {
    if (!active || (e && active.id !== e.pointerId)) return;
    if (active.moved) {
      suppressClickEl = active.el;
      suppressClickUntil = Date.now() + 420;
      try { if (active.el.hasPointerCapture?.(active.id)) active.el.releasePointerCapture(active.id); } catch (_) {}
    }
    active.el.classList.remove('is-grab-scroll','is-grab-scrolling');
    active = null;
  }
  document.addEventListener('pointerup', finish, {passive:true});
  document.addEventListener('pointercancel', finish, {passive:true});
  document.addEventListener('click', e => {
    if (suppressClickEl && Date.now() < suppressClickUntil && suppressClickEl.contains(e.target)) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    }
    suppressClickEl = null;
    suppressClickUntil = 0;
  }, true);
})();

/* ---- 热门提问横向滚动 ---- */
function sync_hot_nav() {
  const track = $("suggestionsTrack");
  const prev_btn = $("sugPrev");
  const next_btn = $("sugNext");
  if (!track || !prev_btn || !next_btn) return;
  const max_scroll = track.scrollWidth - track.clientWidth;
  prev_btn.classList.toggle("hide", track.scrollLeft <= 6);
  next_btn.classList.toggle("hide", max_scroll <= 6 || track.scrollLeft >= max_scroll - 6);
}

function init_hot_bar() {
  const track = $("suggestionsTrack");
  const prev_btn = $("sugPrev");
  const next_btn = $("sugNext");
  if (!track) return;

  prev_btn?.addEventListener("click", () => {
    track.scrollBy({ left: -260, behavior: "smooth" });
  });
  next_btn?.addEventListener("click", () => {
    track.scrollBy({ left: 260, behavior: "smooth" });
  });

  track.addEventListener("scroll", sync_hot_nav, { passive: true });
  window.addEventListener("resize", sync_hot_nav);

  track.addEventListener(
    "wheel",
    e => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        track.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );

  let is_down = false;
  let start_x = 0;
  let scroll_start = 0;
  let dragged = false;

  track.addEventListener("mousedown", e => {
    is_down = true;
    dragged = false;
    track.classList.add("dragging");
    start_x = e.pageX - track.offsetLeft;
    scroll_start = track.scrollLeft;
  });

  window.addEventListener("mouseup", () => {
    if (!is_down) return;
    is_down = false;
    track.classList.remove("dragging");
  });

  track.addEventListener("mousemove", e => {
    if (!is_down) return;
    const x = e.pageX - track.offsetLeft;
    const walk = (x - start_x) * 1.25;
    if (Math.abs(walk) > 6) {
      dragged = true;
      e.preventDefault();
      track.scrollLeft = scroll_start - walk;
    }
  });

  track.querySelectorAll("button").forEach(b => {
    b.onclick = e => {
      if (dragged) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      $("question").value = b.dataset.q || b.textContent;
      auto_resize_question();
      $("question").focus();
    };
  });

  setTimeout(sync_hot_nav, 100);
}
init_hot_bar();

/* ---- 校规制度库 ---- */
let kb_total = 0; 
function kb_total_text() {
  return kb_total > 0 ? String(kb_total) : "…";
}
function apply_kb_count(total, chunks) {
  const n = Number(total);
  if (!Number.isFinite(n) || n <= 0) return;
  kb_total = n;
  document.querySelectorAll("[data-kb-count]").forEach(el => { el.textContent = String(n); });
  document.querySelectorAll("[data-kb-count-title]").forEach(el => {
    el.title = `点击查阅 ${n} 份校规制度原文`;
  });
  const stat = $("statKnowledge");
  if (stat) stat.textContent = String(n);
  const allKbPill = document.querySelector('#knowledgePills .pill-btn[data-kdept=""]');
  if (allKbPill) allKbPill.textContent = `全部 (${n})`;
  const chunk_num = Number(chunks);
  if (Number.isFinite(chunk_num) && chunk_num > 0) {
    document.querySelectorAll("[data-kb-chunks]").forEach(el => { el.textContent = String(chunk_num); });
  }
}
function set_kb_counts(total, docs = []) {
  const n = Number(total);
  if (Number.isFinite(n) && n > 0) apply_kb_count(n);
  const dept_counts = { "教务处": 0, "学生工作部": 0 };
  for (const doc of docs || []) if (Object.prototype.hasOwnProperty.call(dept_counts, doc.dept)) dept_counts[doc.dept]++;
  document.querySelectorAll("#knowledgePills .pill-btn[data-kdept]").forEach(btn => {
    const dept = btn.dataset.kdept || "";
    const base = btn.dataset.baseLabel || (dept || "全部");
    if (!dept) btn.textContent = `${base} (${kb_total_text()})`;
    else if (docs.length) btn.textContent = `${base} (${dept_counts[dept] || 0})`;
  });
  const select = $("knowledgeDept");
  if (select && docs.length) {
    [...select.options].forEach(option => {
      const dept = option.value;
      const base = option.dataset.baseLabel || option.textContent.replace(/\s*（\d+）$/, "");
      option.dataset.baseLabel = base;
      if (!dept) option.textContent = `${base}（${kb_total_text()}）`;
      else if (Object.prototype.hasOwnProperty.call(dept_counts, dept)) option.textContent = `${base}（${dept_counts[dept] || 0}）`;
    });
  }
}
function clip_snippet(content, title = "") {
  let text = String(content || "").replace(/^\s*【\d{3}】\s*/, "");
  if (title && text.startsWith(title)) text = text.slice(title.length);
  text = text.replace(/^\s*【(?:部门|栏目|日期|链接)】[^\n]*(?:\n|$)/gm, "");
  return text.trim();
}
function set_result_meta({ shown = 0, query = "", dept = "", matched = 0, loading = false, failed = false } = {}) {
  const el = $("knowledgeResultMeta");
  if (!el) return;
  if (loading) { el.textContent = "正在加载制度目录…"; return; }
  if (failed) { el.textContent = "制度目录加载失败，请检查网络后重试。"; return; }
  const filter = query ? `关键词“${query}”` : (dept ? `部门“${dept}”` : "全部制度");
  el.textContent = query
    ? `${filter}：找到 ${shown} 份相关文件${matched ? `，另有 ${matched} 条款片段可直接阅读` : ""}。目录共 ${kb_total_text()} 份唯一标题文件。`
    : `${filter}：当前显示 ${shown} / ${kb_total_text()} 份文件。`;
}

const KB_API_CHUNK = 24;
const KB_RENDER_CHUNK = 18;
const KB_LIST_CACHE_KEY = "xz_kb_list_v1";
const KB_LIST_FRESH_MS = 60000;
const KB_LIST_MAX_AGE_MS = 24 * 3600 * 1000;
const KB_DOC_CACHE_MAX = 20;
const __kbDocCache = new Map();
const __kbDocInflight = new Map();
let __kbDeptCountsCache = null;
let __kbChunkState = { dept: "", offset: 0, totalFiltered: 0, hasMore: false, loadingMore: false, docs: [], renderedCount: 0, observer: null, seq: 0 };
let __kbDocRenderToken = 0;

function invalidate_kb_caches() {
  all_knowledge_docs_cache = null;
  __kbDeptCountsCache = null;
  __kbDocCache.clear();
  __kbDocInflight.clear();
  __kbChunkState = { dept: "", offset: 0, totalFiltered: 0, hasMore: false, loadingMore: false, docs: [], renderedCount: 0, observer: null, seq: ++knowledge_request_seq };
  try { localStorage.removeItem(KB_LIST_CACHE_KEY); } catch {}
}
window.invalidate_kb_caches = invalidate_kb_caches;

function __kbReadListCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(KB_LIST_CACHE_KEY) || "null");
    if (!raw || !Array.isArray(raw.docs) || !raw.docs.length) return null;
    if (Date.now() - (raw.at || 0) > KB_LIST_MAX_AGE_MS) return null;
    return raw;
  } catch { return null; }
}
function __kbWriteListCache(payload) {
  try {
    if (!payload || !Array.isArray(payload.docs) || !payload.docs.length) return;
    xzStorage.setCache(KB_LIST_CACHE_KEY, JSON.stringify({
      at: Date.now(),
      total_docs: Number(payload.total_docs) || payload.docs.length,
      total_chunks: Number(payload.total_chunks) || 0,
      dept_counts: payload.dept_counts || null,
      docs: payload.docs.slice(0, 200)
    }));
  } catch {}
}
function __kbDocCacheSet(title, data) {
  if (!title || !data) return;
  if (__kbDocCache.has(title)) __kbDocCache.delete(title);
  else if (__kbDocCache.size >= KB_DOC_CACHE_MAX) {
    const oldest = __kbDocCache.keys().next().value;
    __kbDocCache.delete(oldest);
  }
  __kbDocCache.set(title, data);
}
function __kbDocCacheGet(title) {
  const hit = __kbDocCache.get(title);
  if (!hit) return null;
  __kbDocCache.delete(title);
  __kbDocCache.set(title, hit);
  return hit;
}
function __kbCardHtml(d, total_txt) {
  return `<article class="knowledge-card${d.is_custom ? " is-custom-doc" : ""}" data-glass="2">
            <div>
              <div class="notice-top knowledge-card-top">
                <span class="tag">${esc(d.dept || "学校部门")}</span>
                ${d.is_custom ? `<span class="tag custom-kb-tag">补充规定</span>` : ""}
                <span class="doc-index" title="目录内唯一序号">档案 ${esc(d.catalog_no || String(d.id || 0).padStart(3, "0"))}/${total_txt}</span>
                <small class="muted">${esc(d.date || "日期未标注")}</small>
              </div>
              <h4>${esc(d.title)}</h4>
              <p>${esc(d.preview || "")}</p>
            </div>
            <div class="knowledge-card-foot">
              <small class="muted">${esc(d.category || "规章制度")} · ${d.chunk_count || d.chunks || 1} 节</small>
              <div class="knowledge-card-actions">
                ${d.is_custom && me?.role === "admin" ? `<button type="button" class="outline danger-soft" data-del-custom-doc="${esc(String(d.custom_id || ""))}">${ico("trash")}移除</button>` : ""}
                <button type="button" class="outline" data-read-doc="${esc(d.title)}">${ico("book")}查看原文</button>
                <button type="button" class="ai-btn" data-ask-doc="${esc(d.title)}">${ico("sparkles")}解读</button>
              </div>
            </div>
          </article>`;
}
function __kbApplyDeptCounts(total, countsMap) {
  if (Number(total) > 0) apply_kb_count(total);
  if (!countsMap || typeof countsMap !== "object") return;
  __kbDeptCountsCache = countsMap;
  document.querySelectorAll("#knowledgePills .pill-btn[data-kdept]").forEach(btn => {
    const dept = btn.dataset.kdept || "";
    const base = btn.dataset.baseLabel || (dept || "全部");
    if (!dept) btn.textContent = `${base} (${kb_total_text()})`;
    else if (Object.prototype.hasOwnProperty.call(countsMap, dept)) btn.textContent = `${base} (${countsMap[dept] || 0})`;
  });
  const select = $("knowledgeDept");
  if (select) {
    [...select.options].forEach(option => {
      const dept = option.value;
      const base = option.dataset.baseLabel || option.textContent.replace(/\s*（\d+）$/, "");
      option.dataset.baseLabel = base;
      if (!dept) option.textContent = `${base}（${kb_total_text()}）`;
      else if (Object.prototype.hasOwnProperty.call(countsMap, dept)) option.textContent = `${base}（${countsMap[dept] || 0}）`;
    });
  }
}
function __kbTeardownObserver() {
  if (__kbChunkState.observer) {
    try { __kbChunkState.observer.disconnect(); } catch {}
    __kbChunkState.observer = null;
  }
}
function __kbRenderLoadMoreBar() {
  const grid = $("knowledgeGrid");
  if (!grid) return;
  let bar = $("kbLoadMoreBar");
  const st = __kbChunkState;
  const remainingLocal = Math.max(0, st.docs.length - st.renderedCount);
  const remainingTotal = Math.max(remainingLocal, st.totalFiltered - st.renderedCount);
  if (remainingLocal <= 0 && !st.hasMore) {
    __kbTeardownObserver();
    if (bar) bar.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "kbLoadMoreBar";
    bar.className = "kb-load-more";
    bar.style.cssText = "grid-column:1/-1;display:flex;align-items:center;justify-content:center;gap:10px;padding:14px 0 8px;";
  }
  bar.innerHTML = `<button type="button" class="outline" id="kbLoadMoreBtn">${st.loadingMore ? "正在加载下一批…" : `加载更多（剩余 ${remainingTotal} 份）`}</button>`;
  if (st.loadingMore) bar.querySelector("#kbLoadMoreBtn").disabled = true;
  grid.appendChild(bar);
  bar.querySelector("#kbLoadMoreBtn")?.addEventListener("click", () => { void __kbAppendNextChunk(); }, { once: true });
  __kbTeardownObserver();
  if (typeof IntersectionObserver === "function") {
    const obs = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) void __kbAppendNextChunk();
    }, { rootMargin: "320px 0px" });
    obs.observe(bar);
    __kbChunkState.observer = obs;
  }
}
async function __kbAppendNextChunk() {
  const st = __kbChunkState;
  const grid = $("knowledgeGrid");
  if (!grid || st.loadingMore) return;
  const total_txt = esc(kb_total_text());
  if (st.renderedCount < st.docs.length) {
    const nextSlice = st.docs.slice(st.renderedCount, st.renderedCount + KB_RENDER_CHUNK);
    st.renderedCount += nextSlice.length;
    const oldBar = $("kbLoadMoreBar");
    const tpl = document.createElement("template");
    tpl.innerHTML = nextSlice.map(d => __kbCardHtml(d, total_txt)).join("");
    if (oldBar && oldBar.parentNode === grid) grid.insertBefore(tpl.content, oldBar);
    else grid.appendChild(tpl.content);
    set_result_meta({ shown: st.renderedCount, dept: st.dept });
    __kbRenderLoadMoreBar();
    return;
  }
  if (!st.hasMore) { __kbRenderLoadMoreBar(); return; }
  st.loadingMore = true;
  __kbRenderLoadMoreBar();
  const reqSeq = st.seq;
  try {
    const params = new URLSearchParams();
    if (st.dept) params.set("dept", st.dept);
    params.set("offset", String(st.offset));
    params.set("limit", String(KB_API_CHUNK));
    const data = await api("/knowledge?" + params.toString());
    if (reqSeq !== __kbChunkState.seq) return;
    const batch = Array.isArray(data?.docs) ? data.docs : [];
    st.docs = st.docs.concat(batch);
    st.offset += batch.length;
    st.totalFiltered = Number(data?.total_filtered ?? st.totalFiltered ?? st.docs.length);
    st.hasMore = !!data?.has_more && batch.length > 0;
    if (!st.dept && !st.hasMore && st.docs.length) {
      all_knowledge_docs_cache = st.docs;
      __kbWriteListCache({ total_docs: data?.total_docs || st.docs.length, total_chunks: data?.total_chunks, dept_counts: data?.dept_counts || __kbDeptCountsCache, docs: st.docs });
    }
    const nextSlice = st.docs.slice(st.renderedCount, st.renderedCount + KB_RENDER_CHUNK);
    st.renderedCount += nextSlice.length;
    const oldBar = $("kbLoadMoreBar");
    const tpl = document.createElement("template");
    tpl.innerHTML = nextSlice.map(d => __kbCardHtml(d, esc(kb_total_text()))).join("");
    if (oldBar && oldBar.parentNode === grid) grid.insertBefore(tpl.content, oldBar);
    else grid.appendChild(tpl.content);
    set_result_meta({ shown: st.renderedCount, dept: st.dept });
  } catch (e) {
    toast(e?.message || "加载更多制度失败，请稍后重试");
  } finally {
    if (reqSeq === __kbChunkState.seq) {
      st.loadingMore = false;
      __kbRenderLoadMoreBar();
    }
  }
}

function render_knowledge_grid(docs, matched_chunks = [], q = "", opts = {}) {
  __kbTeardownObserver();
  const isPaged = !q && opts.paged !== false;
  kb_render_sig = `${docs.length}|${q}|${$("knowledgeDept")?.value || ""}|${kb_total}|${matched_chunks.length}|${opts.hasMore ? 1 : 0}`;
  const matched_box = $("knowledgeMatchedBox");
  const matched_list = $("knowledgeMatchedList");
  if (q && matched_chunks.length && matched_box && matched_list) {
    matched_box.classList.remove("hide");
    matched_list.innerHTML = matched_chunks
      .map(c => {
        const text = clip_snippet(c.content, c.docTitle || c.name);
        return `<article class="notice-card" data-glass="2">
          <div class="notice-top">
            <div class="notice-tags">
              <span class="tag">${esc(c.dept || "学校制度")}</span>
              <span class="pill">${esc(c.category || "规章条款")}</span>
            </div>
            <div class="notice-actions">
              <button type="button" class="outline" data-read-doc="${esc(c.docTitle || c.name)}">${ico("book")}阅读整篇制度</button>
              <button type="button" class="ai-btn" data-ask-doc="${esc(c.docTitle || c.name)}">${ico("sparkles")}AI 解读</button>
            </div>
          </div>
          <h3>${esc(c.name)}</h3>
          <p>${esc(text.slice(0, 360))}${text.length > 360 ? "…" : ""}</p>
        </article>`;
      })
      .join("");
  } else if (matched_box) {
    matched_box.classList.add("hide");
  }

  const grid = $("knowledgeGrid");
  if (grid) {
    const total_txt = esc(kb_total_text());
    const initialDocs = isPaged ? docs.slice(0, KB_RENDER_CHUNK) : docs;
    grid.innerHTML =
      initialDocs.map(d => __kbCardHtml(d, total_txt)).join("")
      || '<div class="panel empty" style="grid-column:1/-1">没有找到匹配的规章制度文件。</div>';
    if (isPaged) {
      __kbChunkState = {
        dept: String(opts.dept ?? ($("knowledgeDept")?.value || "")),
        offset: Number(opts.offset ?? docs.length),
        totalFiltered: Number(opts.totalFiltered ?? docs.length),
        hasMore: !!opts.hasMore,
        loadingMore: false,
        docs,
        renderedCount: initialDocs.length,
        observer: null,
        seq: Number(opts.seq ?? knowledge_request_seq)
      };
      __kbRenderLoadMoreBar();
    }
  }
}

async function __kbRevalidateAllSilently() {
  try {
    const data = await api("/knowledge");
    if (!data || !Array.isArray(data.docs) || !data.docs.length) return;
    all_knowledge_docs_cache = data.docs;
    const total_docs = Number(data.total_docs ?? data.docs.length);
    if (data.dept_counts) __kbApplyDeptCounts(total_docs, data.dept_counts);
    else set_kb_counts(total_docs, data.docs);
    __kbWriteListCache(data);
  } catch {}
}

async function load_knowledge() {
  const q = ($("knowledgeSearch")?.value || "").trim();
  const dept = $("knowledgeDept")?.value || "";
  const grid = $("knowledgeGrid");
  const matched_box = $("knowledgeMatchedBox");
  const request_seq = ++knowledge_request_seq;
  $("clearKnowledgeSearch")?.classList.toggle("hide", !q);

  if (!q && all_knowledge_docs_cache) {
    const filtered = dept ? all_knowledge_docs_cache.filter(d => d.dept === dept) : all_knowledge_docs_cache;
    knowledge_docs = filtered;
    if (__kbDeptCountsCache) __kbApplyDeptCounts(kb_total, __kbDeptCountsCache);
    else set_kb_counts(kb_total, all_knowledge_docs_cache);
    set_result_meta({ shown: Math.min(filtered.length, KB_RENDER_CHUNK), dept });
    const sig = `${filtered.length}||${dept}|${kb_total}|0|0`;
    if (sig !== kb_render_sig) render_knowledge_grid(filtered, [], "", { paged: true, dept, offset: filtered.length, totalFiltered: filtered.length, hasMore: false, seq: request_seq });
    return;
  }

  // SWR 持久化快照：二次进入校规制度库直接秒出，后台静默核验更新
  if (!q) {
    const swr = __kbReadListCache();
    if (swr && Array.isArray(swr.docs) && swr.docs.length) {
      all_knowledge_docs_cache = swr.docs;
      if (swr.dept_counts) __kbApplyDeptCounts(swr.total_docs, swr.dept_counts);
      else set_kb_counts(swr.total_docs, swr.docs);
      const filtered = dept ? swr.docs.filter(d => d.dept === dept) : swr.docs;
      knowledge_docs = filtered;
      set_result_meta({ shown: Math.min(filtered.length, KB_RENDER_CHUNK), dept });
      render_knowledge_grid(filtered, [], "", { paged: true, dept, offset: filtered.length, totalFiltered: filtered.length, hasMore: false, seq: request_seq });
      if (Date.now() - (swr.at || 0) > KB_LIST_FRESH_MS) void __kbRevalidateAllSilently();
      return;
    }
  }

  if (grid) grid.setAttribute("aria-busy", "true");
  set_result_meta({ loading: true });
  if (grid && !knowledge_docs.length) {
    grid.innerHTML = Array.from({ length: 6 }, () => `<article class="knowledge-card kb-skeleton" aria-hidden="true"><div class="kb-sk-line w-30"></div><div class="kb-sk-line w-70"></div><div class="kb-sk-line w-90"></div></article>`).join("");
  }
  try {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (dept) params.set("dept", dept);
    if (!q) {
      params.set("offset", "0");
      params.set("limit", String(KB_API_CHUNK));
    }
    const qs = params.toString() ? `?${params.toString()}` : "";
    const data = await api("/knowledge" + qs);
    if (request_seq !== knowledge_request_seq) return;
    if (!data || !Array.isArray(data.docs)) throw Error("制度目录返回格式异常，请稍后重试。");
    knowledge_docs = data.docs;
    const total_docs = Number(data.total_docs ?? (all_knowledge_docs_cache ? all_knowledge_docs_cache.length : knowledge_docs.length));
    const has_more = !q && !!data.has_more;
    const total_filtered = Number(data.total_filtered ?? knowledge_docs.length);
    if (!q && !dept && !has_more && knowledge_docs.length) {
      all_knowledge_docs_cache = knowledge_docs;
      __kbWriteListCache(data);
    }
    if (data.dept_counts) __kbApplyDeptCounts(total_docs, data.dept_counts);
    else if (!q && !dept) set_kb_counts(total_docs, knowledge_docs);
    else if (all_knowledge_docs_cache) set_kb_counts(total_docs, all_knowledge_docs_cache);
    const matched_chunks = Array.isArray(data.matched_chunks) ? data.matched_chunks : [];
    const shownInit = q ? knowledge_docs.length : Math.min(knowledge_docs.length, KB_RENDER_CHUNK);
    set_result_meta({ shown: shownInit, query: q, dept, matched: matched_chunks.length });
    render_knowledge_grid(knowledge_docs, matched_chunks, q, {
      paged: !q, dept, offset: knowledge_docs.length, totalFiltered: total_filtered, hasMore: has_more, seq: request_seq
    });
  } catch (e) {
    if (request_seq !== knowledge_request_seq) return;
    if (grid) grid.innerHTML = `<div class="panel empty" style="grid-column:1/-1" role="alert">${esc(e.message || "制度目录加载失败")}<br><button type="button" class="outline" id="retryKnowledgeBtn" style="margin-top:10px">重新加载</button></div>`;
    set_result_meta({ failed: true });
    if (matched_box) matched_box.classList.add("hide");
    $("retryKnowledgeBtn")?.addEventListener("click", load_knowledge, { once: true });
    toast(e.message || "制度目录加载失败，请检查网络后重试");
  } finally {
    if (request_seq === knowledge_request_seq && grid) grid.removeAttribute("aria-busy");
  }
}
/* ---- 制度原文阅读器 ---- */
const doc_font_key = "kbDocFontScale";
let doc_font_scale = (() => {
  const v = Number(localStorage.getItem(doc_font_key));
  return Number.isFinite(v) && v >= 0.8 && v <= 1.5 ? v : 1;
})();
let doc_outline_heads = [];

function apply_font_scale() {
  const paper = $("docDialogBody");
  if (paper) paper.style.fontSize = `${(16.5 * doc_font_scale).toFixed(1)}px`;
  const level = doc_font_scale > 1.001 ? 1 : (doc_font_scale < 0.999 ? -1 : 0);
  document.querySelectorAll("[data-font]").forEach(b => {
    b.classList.toggle("active", Number(b.dataset.font) === level);
  });
}

function render_doc_html(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n").map(x => x.trim()).filter(Boolean);
  const out = [];
  let sec_id = 0;
  const is_cell_line = s =>
    s.length <= 26 &&
    !/[。；：！？”]$/.test(s) &&
    !/^第[一二三四五六七八九十百零\d]+[章条]/.test(s) &&
    !/^[一二三四五六七八九十]+、/.test(s) &&
    !/^附件/.test(s);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (is_cell_line(line)) {
      let j = i;
      while (j < lines.length && is_cell_line(lines[j])) j++;
      const run = lines.slice(i, j);
      if (run.length >= 4) {
        out.push('<div class="doc-table">' + run.map(x => `<div class="doc-trow">${esc(x)}</div>`).join("") + "</div>");
        i = j - 1;
        continue;
      }
    }

    if (line.length <= 42 && /^第[一二三四五六七八九十百零\d]+章[\s　]/.test(line)) {
      out.push(`<h3 class="doc-h2" id="doc-sec-${++sec_id}">${esc(line)}</h3>`);
      continue;
    }
    const art = line.match(/^(第[一二三四五六七八九十百零\d]+条)[\s　]*(.*)$/);
    if (art) {
      const rest = art[2].trim();
      const cls = rest && rest.length <= 14 && !/[。；，]/.test(rest) ? "doc-p doc-ptitle" : "doc-p";
      out.push(`<p class="${cls}"><span class="doc-no">${esc(art[1])}</span>${esc(rest)}</p>`);
      continue;
    }
    if (line.length <= 42 && /^[一二三四五六七八九十]+、/.test(line)) {
      out.push(`<h4 class="doc-h3" id="doc-sec-${++sec_id}">${esc(line)}</h4>`);
      continue;
    }
    if (/^[（(][一二三四五六七八九十]+[）)]/.test(line)) {
      out.push(`<p class="doc-p doc-li2">${esc(line)}</p>`);
      continue;
    }
    if (/^\d+[.、]/.test(line)) {
      out.push(`<p class="doc-p doc-li">${esc(line)}</p>`);
      continue;
    }
    if (/^(办理步骤|办理流程|办理程序|申请条件|受理条件|所需材料|办理材料|注意事项|适用范围|办理时限|办理地点|咨询电话|联系方式|说明|备注)$/.test(line)) {
      out.push(`<h4 class="doc-h3" id="doc-sec-${++sec_id}">${esc(line)}</h4>`);
      continue;
    }
    if (/^附件[:：]/.test(line)) {
      const items = [line.replace(/^附件[:：]\s*/, "")];
      let j = i + 1;
      while (j < lines.length && /^(\d+[.、]|附件\s*\d+)/.test(lines[j])) {
        items.push(lines[j]);
        j++;
      }
      out.push(
        '<div class="doc-attach"><div class="doc-attach-head">附件清单</div>' +
          items.map(t => `<div class="doc-attach-item">${esc(t)}</div>`).join("") +
          "</div>"
      );
      i = j - 1;
      continue;
    }
    if (/〔\d{4}〕\s*\d+\s*号$/.test(line) && line.length <= 30) {
      out.push(`<p class="doc-docnum">${esc(line)}</p>`);
      continue;
    }
    if (line.length <= 24 && /^(二[〇零一二三四五六七八九]{3}|\d{4})年.{1,3}月.{1,3}日$/.test(line)) {
      out.push(`<p class="doc-sign">${esc(line)}</p>`);
      continue;
    }
    if (i >= lines.length - 4 && line.length <= 14 && /^(西安文理学院|教务处|学生工作部|学生工作处|党政办公室)/.test(line)) {
      out.push(`<p class="doc-sign">${esc(line)}</p>`);
      continue;
    }
    out.push(`<p class="doc-p">${esc(line)}</p>`);
  }
  return out.join("");
}

function build_outline(paper) {
  const box = $("docOutline");
  if (!box) return;
  doc_outline_heads = [...paper.querySelectorAll(".doc-h2, .doc-h3")];
  const scroll = $("docReaderScroll");
  if (doc_outline_heads.length < 2) {
    box.classList.add("hide");
    box.innerHTML = "";
    scroll?.classList.add("no-outline");
    return;
  }
  scroll?.classList.remove("no-outline");
  box.classList.remove("hide");
  box.innerHTML =
    '<div class="doc-outline-title">章节目录</div>' +
    doc_outline_heads
      .map(h => {
        const lv2 = h.classList.contains("doc-h3");
        return `<button type="button" class="doc-outline-item${lv2 ? " lv2" : ""}" data-target="${h.id}">${esc(h.textContent.slice(0, 30))}</button>`;
      })
      .join("");
  box.querySelectorAll("[data-target]").forEach(btn => {
    btn.onclick = () => {
      const target = document.getElementById(btn.dataset.target);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      if (window.innerWidth < 900) document.body.classList.remove("doc-outline-open");
      set_outline_active(btn.dataset.target);
    };
  });
}

function set_outline_active(id) {
  document.querySelectorAll(".doc-outline-item").forEach(b => {
    b.classList.toggle("active", b.dataset.target === id);
  });
}

function sync_doc_progress() {
  const sc = $("docReaderScroll");
  const bar = $("docReaderProgress");
  if (!sc || !bar) return;
  const max = sc.scrollHeight - sc.clientHeight;
  const pct = max > 8 ? Math.min(100, Math.max(0, (sc.scrollTop / max) * 100)) : 100;
  bar.style.width = `${pct}%`;
  if (!doc_outline_heads.length) return;
  const top = sc.getBoundingClientRect().top + 72;
  let current = doc_outline_heads[0];
  for (const h of doc_outline_heads) {
    if (h.getBoundingClientRect().top <= top) current = h;
    else break;
  }
  if (current?.id) set_outline_active(current.id);
}

async function fetch_doc_cached(clean_title) {
  const cached = __kbDocCacheGet(clean_title);
  if (cached) return cached;
  if (__kbDocInflight.has(clean_title)) return __kbDocInflight.get(clean_title);
  const pr = api("/knowledge?doc=" + encodeURIComponent(clean_title)).then(data => {
    if (data && data.doc) __kbDocCacheSet(clean_title, data);
    return data;
  }).finally(() => {
    __kbDocInflight.delete(clean_title);
  });
  __kbDocInflight.set(clean_title, pr);
  return pr;
}

// 悬停/轻触预取制度原文（弱网或省流模式下自动跳过）
const __kbPrefetchHandler = e => {
  try {
    const conn = navigator.connection;
    if (conn && (conn.saveData || conn.effectiveType === "slow-2g" || conn.effectiveType === "2g")) return;
    const btn = e.target && e.target.closest ? e.target.closest("[data-read-doc]") : null;
    if (!btn) return;
    const clean = String(btn.dataset.readDoc || "").split(" · ")[0].trim();
    if (!clean || __kbDocCache.has(clean) || __kbDocInflight.has(clean)) return;
    fetch_doc_cached(clean).catch(() => {});
  } catch {}
};
document.addEventListener("pointerenter", __kbPrefetchHandler, { capture: true, passive: true });
document.addEventListener("touchstart", __kbPrefetchHandler, { capture: true, passive: true });

async function open_doc_reader(doc_title, highlight_articles = []) {
  if (!doc_title) return;
  /* 制度原文弹窗可从 AI/搜索等跨页入口直接打开：显式并行准备页面专属样式（失败也不阻塞数据请求，弹窗以基础布局可读） */
  try { await ensure_page_css("knowledge"); } catch (e) {}
  const clean_title = String(doc_title).split(" · ")[0].trim();
  const hlList = Array.isArray(highlight_articles)
    ? highlight_articles.map(s => String(s || "").trim()).filter(Boolean)
    : [];
  const renderTok = ++__kbDocRenderToken;
  try {
    const data = await fetch_doc_cached(clean_title);
    if (renderTok !== __kbDocRenderToken) return;
    const doc = data.doc || { title: clean_title, dept: "学校部门", category: "规章制度", url: "https://jwc.xawl.edu.cn/" };
    if (Number(data.total_docs) > 0) apply_kb_count(data.total_docs);
    const chunks = Array.isArray(data.chunks) ? data.chunks : [];
    const full_text = chunks.map(c => c.content).join("\n");
    current_doc_viewing = { ...doc, fullText: full_text };

    $("docDialogDept").textContent = doc.dept || "学校部门";
    $("docDialogCategory").textContent = doc.category || "规章制度";
    $("docDialogDate").textContent = doc.date || "";
    $("docDialogTitle").textContent = doc.title || clean_title;
    $("docDialogIndex").textContent = `档案 ${doc.catalog_no || "—"}/${kb_total_text()}`;

    const paper = $("docDialogBody");
    const paperTitle = `<h1 class="doc-paper-title">${esc(doc.title || clean_title)}</h1>`;
    const renderedHtml = render_doc_html(full_text) || '<p class="doc-p">暂无正文内容</p>';

    // 大篇幅公文无定位高亮时分帧流式挂载，避免弹窗瞬间主线程掉帧
    const tpl = document.createElement("template");
    tpl.innerHTML = renderedHtml;
    const nodes = Array.from(tpl.content.childNodes);
    const shouldStream = !hlList.length && nodes.length > 60 && typeof requestAnimationFrame === "function";
    if (shouldStream) {
      paper.innerHTML = paperTitle;
      const firstFrag = document.createDocumentFragment();
      for (let i = 0; i < Math.min(45, nodes.length); i++) firstFrag.appendChild(nodes[i]);
      paper.appendChild(firstFrag);
      apply_font_scale();
      build_outline(paper);
      let cursor = 45;
      const pump = () => {
        if (renderTok !== __kbDocRenderToken || !$("docDialog")?.open) return;
        const frag = document.createDocumentFragment();
        const end = Math.min(cursor + 60, nodes.length);
        for (; cursor < end; cursor++) frag.appendChild(nodes[cursor]);
        paper.appendChild(frag);
        if (cursor < nodes.length) requestAnimationFrame(pump);
        else { build_outline(paper); sync_doc_progress(); }
      };
      requestAnimationFrame(pump);
    } else {
      paper.innerHTML = paperTitle + renderedHtml;
      apply_font_scale();
      build_outline(paper);
    }

    let firstHlEl = null;
    const hitLabels = [];
    if (hlList.length) {
      const blocks = [...paper.querySelectorAll("p, h2, h3, li")];
      for (const art of hlList) {
        const matched = blocks.find(el => (el.textContent || "").includes(art));
        if (matched) {
          matched.classList.add("doc-clause-hl");
          if (!firstHlEl) firstHlEl = matched;
          if (!hitLabels.includes(art)) hitLabels.push(art);
        }
      }
      if (hitLabels.length) {
        const banner = document.createElement("div");
        banner.className = "doc-hl-banner";
        banner.innerHTML = `<span class="doc-hl-spark">✦</span><span>已为你自动定位 AI 引用条款：<b>${esc(hitLabels.join("、"))}</b></span>`;
        const h1 = paper.querySelector(".doc-paper-title");
        if (h1 && h1.nextSibling) paper.insertBefore(banner, h1.nextSibling);
        else paper.prepend(banner);
      }
    }

    const chars = full_text.replace(/\s/g, "").length;
    const meta = $("docReaderMeta");
    if (meta) meta.textContent = `${chars.toLocaleString("zh-CN")} 字 · ${chunks.length} 节`;

    const link = $("docDialogUrl");
    if (link) {
      const rawUrl = String(doc.url || "").trim();
      const safeUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : "";
      link.href = safeUrl || "#";
      link.classList.toggle("hide", !safeUrl);
    }

    $("docDialog")?.showModal();
    const sc = $("docReaderScroll");
    if (firstHlEl) {
      requestAnimationFrame(() => {
        firstHlEl.scrollIntoView({ behavior: "smooth", block: "center" });
        sync_doc_progress();
      });
    } else {
      if (sc) sc.scrollTop = 0;
      requestAnimationFrame(sync_doc_progress);
    }
  } catch (e) {
    toast(e.message || "未能加载该制度原文");
  }
}

$("docReaderScroll")?.addEventListener("scroll", sync_doc_progress, { passive: true });
document.querySelectorAll("[data-font]").forEach(btn => {
  btn.onclick = () => {
    const delta = Number(btn.dataset.font);
    doc_font_scale = delta === 0 ? 1 : Math.min(1.4, Math.max(0.85, Number((doc_font_scale + delta * 0.1).toFixed(2))));
    try { localStorage.setItem(doc_font_key, String(doc_font_scale)); } catch {}
    apply_font_scale();
  };
});
$("docOutlineToggle")?.addEventListener("click", () => {
  if (window.innerWidth > 900) document.body.classList.toggle("doc-outline-hidden");
  else document.body.classList.toggle("doc-outline-open");
});
$("docDialog")?.addEventListener("click", e => {
  if (e.target === $("docDialog")) $("docDialog")?.close();
});
$("docDialog")?.addEventListener("close", () => {
  document.body.classList.remove("doc-outline-open");
  document.body.classList.remove("doc-outline-hidden");
});

$("closeDocDialog")?.addEventListener("click", () => $("docDialog")?.close());
$("copyDocTextBtn")?.addEventListener("click", async () => {
  if (!current_doc_viewing?.fullText) return;
  const ok = await copy_text_safe(`《${current_doc_viewing.title}》\n\n${current_doc_viewing.fullText}`);
  toast(ok ? "制度全文已复制到剪贴板" : "复制失败");
});
$("askAiDocBtn")?.addEventListener("click", () => {
  if (!current_doc_viewing?.title) return;
  const title = current_doc_viewing.title;
  $("docDialog")?.close();
  go("ai");
  $("question").value = `请帮我详细解读《${title}》的核心办理要求、所需材料和关键注意事项。`;
  auto_resize_question();
  $("askForm").requestSubmit();
});

$("knowledgeDept")?.addEventListener("change", () => {
  document.querySelectorAll("#knowledgePills .pill-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.kdept !== undefined && b.dataset.kdept === $("knowledgeDept").value && !$("knowledgeSearch").value.trim());
  });
  load_knowledge();
});
$("knowledgeSearch")?.addEventListener("input", () => {
  clearTimeout(k_search_timer);
  k_search_timer = setTimeout(load_knowledge, 240);
});
$("knowledgeSearch")?.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    e.preventDefault();
    clearTimeout(k_search_timer);
    load_knowledge();
  }
});
$("clearKnowledgeSearch")?.addEventListener("click", () => {
  $("knowledgeSearch").value = "";
  document.querySelectorAll("#knowledgePills .pill-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.kdept !== undefined && b.dataset.kdept === $("knowledgeDept").value);
  });
  load_knowledge();
});
document.querySelectorAll("#knowledgePills .pill-btn").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll("#knowledgePills .pill-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    if (btn.dataset.kdept !== undefined) {
      $("knowledgeDept").value = btn.dataset.kdept;
      $("knowledgeSearch").value = "";
    } else if (btn.dataset.kq !== undefined) {
      $("knowledgeDept").value = "";
      $("knowledgeSearch").value = btn.dataset.kq;
    }
    if (typeof sync_xz_select === "function") sync_xz_select($("knowledgeDept"));
    load_knowledge();
  };
});

/* ---- AI 问答 ---- */
let __checkAiAt = 0;
let __checkAiInflight = null;
let __checkKbAt = 0;
let __checkKbInflight = null;
function apply_ai_status(d) {
  const ok = !!(d && d.ai_configured);
  const st = $("aiStatus");
  if (!st) return;
  st.textContent = ok ? "在线" : "未配置";
  st.classList.toggle("ready", ok);
}
async function check_ai() {
  /* T2a/T1：AI 状态走轻量 /api/status（不初始化知识库、不依赖 D1）；
     进行中请求共享 + 45s 短缓存，失败不缓存（显示离线，稍后可重试） */
  if (__checkAiAt && Date.now() - __checkAiAt < 45000) return;
  if (__checkAiInflight) return __checkAiInflight;
  __checkAiInflight = (async () => {
    try {
      const d = await api("/status");
      apply_ai_status(d);
      __checkAiAt = Date.now();
    } catch {
      const st = $("aiStatus");
      if (st) { st.classList.remove("ready"); st.textContent = "离线"; }
    } finally {
      __checkAiInflight = null;
    }
  })();
  return __checkAiInflight;
}
async function refresh_kb_health() {
  /* 知识库统计来自完整诊断 /health（会初始化知识库），只在进入 AI 页等需要展示时刷新；
     60s 内不重复；失败静默保留占位，不影响页面 */
  if (__checkKbAt && Date.now() - __checkKbAt < 60000) return;
  if (__checkKbInflight) return __checkKbInflight;
  __checkKbInflight = (async () => {
    try {
      const d = await api("/health");
      if (d && typeof d.ai_configured === "boolean") apply_ai_status(d);
      apply_kb_count(d.knowledge_files, d.knowledge_chunks);
      __checkKbAt = Date.now();
    } catch {} finally {
      __checkKbInflight = null;
    }
  })();
  return __checkKbInflight;
}
function schedule_check_ai() {
  /* AI 状态与首屏分离：首屏可操作后再探测 */
  setTimeout(() => { try { Promise.race([check_ai(), new Promise(r => setTimeout(r, 4000))]).catch(() => {}); } catch (e) {} }, 0);
}

const md_url_trail_re = /[.,;:!?'")\]}>】）》」』，。、；：！？…·～`]+$/;

function trim_url_tail(input) {
  let s = String(input || "").trim();
  for (let guard = 0; guard < 10; guard++) {
    const m = s.match(md_url_trail_re);
    if (!m) break;
    let cut = m[0];
    const opens = (s.match(/\(/g) || []).length;
    const closes = (s.match(/\)/g) || []).length;
    if (closes <= opens) cut = cut.replace(/\)/g, "");
    if (!cut) break;
    s = s.slice(0, s.length - cut.length);
  }
  return s;
}

function short_url_text(url) {
  const s = String(url).replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return s.length <= 56 ? s : `${s.slice(0, 32)}…${s.slice(-18)}`;
}

function md_anchor(url, text) {
  const href = trim_url_tail(url);
  if (!/^(?:https?:\/\/|mailto:)/i.test(href)) return esc(String(text || url || ""));
  const label = String(text || "").trim() || short_url_text(href);
  return (
    `<a class="md-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer"` +
    ` title="${esc(href)}">${esc(label)}</a>`
  );
}

const emoji_svg_map = [
  [/📌/gu, "pin"],
  [/📍|🏢|🏫/gu, "map-pin"],
  [/🚑|🆘|🎯/gu, "target"],
  [/📋|📝/gu, "clipboard"],
  [/🧭|🔄/gu, "route"],
  [/⚠️?|❗|❕|🚨|🌡️?/gu, "alert"],
  [/✅|☑️?|✔️?/gu, "check-square"],
  [/❌|❎/gu, "x-circle"],
  [/💡/gu, "bulb"],
  [/🌐|📎|🔗/gu, "link"],
  [/📄|📑|📃|🪪/gu, "file-text"],
  [/📚|📖/gu, "book"],
  [/🔍|🔎/gu, "search"],
  [/⏰|⏳|🕒/gu, "clock"],
  [/📅|🗓️?/gu, "calendar"],
  [/🔔|📢|📞|📱|☎️/gu, "bell"],
  [/🎓/gu, "graduation"],
  [/🏆|🥇/gu, "award"],
  [/🔑|🔒/gu, "key"],
  [/✨|🤖/gu, "ai-brand"],
  [/⭐|🌟/gu, "star"]
];

/* T1.4：KaTeX 按需加载 —— 默认入口不再引远程公式脚本/样式；
   只有出现公式时才加载一次，加载完成后仅把公式节点原位升级，失败保留原文 */
const XZ_KATEX_CSS = "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css";
const XZ_KATEX_JS = "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js";
let __xzKatexPromise = null;
function ensure_katex() {
  if (typeof window !== "undefined" && window.katex && typeof window.katex.renderToString === "function") return Promise.resolve(true);
  if (__xzKatexPromise) return __xzKatexPromise;
  __xzKatexPromise = new Promise(resolve => {
    try {
      if (!document.querySelector('link[data-xz-katex]')) {
        const l = document.createElement("link");
        l.rel = "stylesheet"; l.href = XZ_KATEX_CSS; l.dataset.xzKatex = "1";
        document.head.appendChild(l);
      }
      const sc = document.createElement("script");
      sc.src = XZ_KATEX_JS; sc.async = true; sc.dataset.xzKatex = "1";
      sc.onload = () => { resolve(true); upgrade_math_nodes(); };
      sc.onerror = () => { __xzKatexPromise = null; resolve(false); };
      document.head.appendChild(sc);
      setTimeout(() => resolve(!!window.katex), 6000);
    } catch (e) { resolve(false); }
  });
  return __xzKatexPromise;
}
function upgrade_math_nodes() {
  if (!window.katex || typeof window.katex.renderToString !== "function") return;
  document.querySelectorAll(".md-math-fallback[data-tex]").forEach(el => {
    try {
      const tex = el.getAttribute("data-tex") || "";
      const display = el.getAttribute("data-display") === "1";
      const html = window.katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: false });
      if (display) {
        const box = el.closest(".md-math-block") || el;
        box.innerHTML = html;
      } else {
        const span = document.createElement("span");
        span.className = "md-math-inline";
        span.innerHTML = html;
        el.replaceWith(span);
      }
    } catch {}
  });
}
function render_math_expr(tex, displayMode = false) {
  const expr = String(tex || "").trim();
  if (!expr) return "";
  if (typeof window !== "undefined" && window.katex && typeof window.katex.renderToString === "function") {
    try {
      const html = window.katex.renderToString(expr, { displayMode, throwOnError: false, strict: false });
      return displayMode ? `<div class="md-math-block">${html}</div>` : `<span class="md-math-inline">${html}</span>`;
    } catch {}
  }
  // 未加载：先给原文兜底并触发一次按需加载；完成后 upgrade_math_nodes 原位刷新
  ensure_katex();
  const attr = esc(expr).replace(/"/g, "&quot;");
  return displayMode
    ? `<div class="md-math-block"><code class="md-math-fallback" data-tex="${attr}" data-display="1">${esc(expr)}</code></div>`
    : `<code class="md-math-fallback" data-tex="${attr}" data-display="0">${esc(expr)}</code>`;
}

function parse_inline_markdown(raw) {
  const slots = [];
  const keep = html => {
    slots.push(html);
    return `\u0000${slots.length - 1}\u0000`;
  };

  let s = String(raw ?? "");

  // 1. 先保护行内代码，避免代码里的 $ 或反斜杠被当成公式
  s = s.replace(/`([^`\n]+)`/g, (m, code) => keep(`<code class="md-code">${esc(code)}</code>`));

  // 2. 保护并渲染行内/行级公式（$$...$$、\[...\]、\(...\)、$...$，避免误伤纯价格 $100）
  s = s.replace(/\$\$([^\n]+?)\$\$/g, (m, expr) => keep(render_math_expr(expr, true)));
  s = s.replace(/\\\[([^\n]+?)\\\]/g, (m, expr) => keep(render_math_expr(expr, true)));
  s = s.replace(/\\\((.+?)\\\)/g, (m, expr) => keep(render_math_expr(expr, false)));
  s = s.replace(/(^|[^\\$])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\$)/g, (m, pre, expr) => {
    const t = expr.trim();
    if (/^\d+(?:[.,]\d+)?$/.test(t)) return m;
    return pre + keep(render_math_expr(t, false));
  });

  s = s.replace(
    /\[([^\]\n]{1,160})\]\(\s*<?((?:https?:\/\/|mailto:)(?:[^\s()]|\([^\s()]*\))+)>?\s*\)/g,
    (m, text, url) => keep(md_anchor(url, text))
  );

  s = s.replace(
    /(^|[^\w./@%-])((?:https?:\/\/)[^\s<>"'`()[\]{}）】》」』，。；：！？]+)/g,
    (m, pre, url) => pre + keep(md_anchor(url, ""))
  );

  for (const [re, iconName] of emoji_svg_map) {
    s = s.replace(re, () => keep(ico(iconName, `ico-xs md-ico-${iconName}`)));
  }
  s = s.replace(/[\p{Extended_Pictographic}\u200d\uFE0F]+/gu, "");

  s = esc(s);
  s = s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");

  return s.replace(/\u0000(\d+)\u0000/g, (m, i) => slots[Number(i)] ?? "");
}

const cn_num = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function cn_to_num(s) {
  const t = String(s || "").trim();
  if (/^\d+$/.test(t)) return t;
  if (t === "十") return "10";
  if (t.length === 2 && t[0] === "十") return "1" + cn_num[t[1]];
  if (t.length === 2 && t[1] === "十") return cn_num[t[0]] + "0";
  return String(cn_num[t] || t);
}

const md_section_kinds = [
  [/结论|依据|政策|适用|判断|题意|考点|思路/, "decision", "target"],
  [/对比|比较|算账|方案|权衡|区别/, "decision", "sliders"],
  [/奖|助|贷|绩点|学分|学位/, "materials", "award"],
  [/材料|表单|清单|证件|附件/, "materials", "clipboard"],
  [/流程|步骤|动线|顺序|程序|分步|拆解|解析|推导|过程|概念|逐项/, "flow", "route"],
  [/时间|日期|节点|截止|安排/, "flow", "clock"],
  [/红线|注意|风险|警示|禁止|违规|提醒|验算|易错/, "warn", "alert"],
  [/行动|待办|下一步|要做|执行|兜底|备选|B计划|最终答案|答案/, "action", "check-square"],
  [/确认|追问|需要你|补充|提示|技巧|话术/, "ask", "bulb"],
];

function md_section_kind(title) {
  for (const [re, kind, icon] of md_section_kinds) if (re.test(title)) return [kind, icon];
  return ["note", "file-text"];
}

function format_markdown_safe(text) {
  const raw = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/<!--\s*(?:AGENT_ACTIONS|SCHEDULE_ACTION|UI_META)[\s\S]*?(?:(?:AGENT_ACTIONS|SCHEDULE_ACTION|UI_META)?-->|$)/g, "");
  if (!raw.trim()) return "";

  const lines = raw.split("\n");
  const out = [];
  let in_code_block = false;
  let code_lines = [];
  let in_math_block = false;
  let math_close_token = "";
  let math_lines = [];
  let list_type = null;
  let list_items = [];
  let table_rows = [];
  let quote_lines = [];
  let cur_sec_kind = "";

  const strip_redundant_lead_ico = (s) => {
    if (!cur_sec_kind || cur_sec_kind === "note") return s;
    if (cur_sec_kind === "warn") {
      return s.replace(/^(\*{0,2})\s*(?:⚠️?|❗|❕|🚨|💡|📌)\s*/u, "$1");
    }
    if (cur_sec_kind === "action" || cur_sec_kind === "decision" || cur_sec_kind === "flow") {
      return s.replace(/^(\*{0,2})\s*(?:✅|☑️?|✔️?|🎯)\s*/u, "$1");
    }
    return s;
  };

  const flush_quote = () => {
    if (!quote_lines.length) return;
    const rawJoined = quote_lines.join("\n").trim();
    if (!rawJoined) { quote_lines = []; return; }
    const looksLikeTemplate = /\[(?:姓名|学号|学院|专业|班级|课程|日期|时间|处分|文件号)|(?:[\[【][^\]】\n]{1,12}[\]】][^，,]{0,6}|老师|辅导员|教务处?老师)(?:您)?好|尊敬的|关于[^\n]{2,20}申请|申请人[：:]/.test(rawJoined);
    const isWarnQ = !looksLikeTemplate && /红线|注意|切勿|严禁|警告|缺考|作弊|处分|风险|无效/.test(rawJoined);
    const isQuestionQ = !looksLikeTemplate && !isWarnQ && (
      /(?:^|\n)\s*[A-D][.．、]\s*\S/.test(rawJoined)
      || /(?:关系是|下列说法|下列关于|正确的是|错误的是|下列选项|题目[：:]|已知[^\n]{1,36}(?:求|设|则)|求证|解方程)/.test(rawJoined)
    );
    const bodyHtml = quote_lines
      .filter((ln, idx, arr) => ln.trim() || (idx > 0 && idx < arr.length - 1))
      .map(ln => (ln.trim() ? `<div>${parse_inline_markdown(ln)}</div>` : `<div class="md-q-gap"></div>`))
      .join("");
    const isCopyable = looksLikeTemplate;
    const qIco = ico(isWarnQ ? "alert" : (looksLikeTemplate ? "copy" : (isQuestionQ ? "book" : "bulb")), `ico-xs ${isWarnQ ? "md-ico-alert" : (looksLikeTemplate ? "md-ico-pin" : "md-ico-bulb")}`);
    const qLabel = isWarnQ ? "注意事项" : (looksLikeTemplate ? "话术模板" : (isQuestionQ ? "原题还原" : "重点摘录"));
    const cleanCopyTxt = rawJoined.replace(/^[“"「]+|[”"」]+$/g, "").trim();
    const copyBtn = isCopyable
      ? `<button type="button" class="md-copy-snippet-btn" data-glass="3" data-copy-snippet="${esc(cleanCopyTxt)}" title="一键复制这段话术或模板">${ico("copy", "ico-xs")}<span>复制此段</span></button>`
      : "";
    out.push(
      `<blockquote class="md-quote${isWarnQ ? " is-warn" : ""}${isCopyable ? " is-copyable" : ""}${isQuestionQ ? " is-question" : ""}"><div class="md-quote-head"><span class="md-quote-badge">${qIco}<span>${qLabel}</span></span>${copyBtn}</div><div class="md-quote-body">${bodyHtml}</div></blockquote>`
    );
    quote_lines = [];
  };

  const flush_list = () => {
    if (!list_type || !list_items.length) return;
    const cls = list_type === "ol" ? "md-ol" : "md-list";
    out.push(`<${list_type} class="${cls}">${list_items.join("")}</${list_type}>`);
    list_type = null;
    list_items = [];
  };

  const flush_table = () => {
    if (!table_rows.length) return;
    if (table_rows.length === 1) {
      out.push(`<p class="md-p">${parse_inline_markdown(table_rows[0])}</p>`);
      table_rows = [];
      return;
    }
    const parse_cells = row =>
      row
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map(c => parse_inline_markdown(c.trim()));
    const headers = parse_cells(table_rows[0]);
    const start_idx = /^\|[\s:-]+\|/.test(table_rows[1].trim()) ? 2 : 1;
    const body_html = table_rows
      .slice(start_idx)
      .map(r => `<tr>${parse_cells(r).map(c => `<td>${c}</td>`).join("")}</tr>`)
      .join("");
    out.push(
      `<div class="md-table-wrap"><table class="md-table"><thead><tr>${headers
        .map(h => `<th>${h}</th>`)
        .join("")}</tr></thead><tbody>${body_html}</tbody></table></div>`
    );
    table_rows = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      flush_quote();
      flush_list();
      flush_table();
      if (!in_code_block) {
        in_code_block = true;
        code_lines = [];
      } else {
        const codeTxt = code_lines.join("\n");
        const preCopyBtn = codeTxt.trim().length >= 8
          ? `<button type="button" class="md-copy-snippet-btn is-pre" data-glass="3" data-copy-snippet="${esc(codeTxt)}" title="复制这段内容">${ico("copy", "ico-xs")}<span>复制</span></button>`
          : "";
        out.push(`<div class="md-pre-wrap">${preCopyBtn}<pre class="md-pre"><code>${esc(codeTxt)}</code></pre></div>`);
        in_code_block = false;
      }
      continue;
    }
    if (in_code_block) {
      code_lines.push(line);
      continue;
    }

    if (in_math_block) {
      if (trimmed === math_close_token || (math_close_token === "$$" && trimmed.endsWith("$$")) || (math_close_token === "\\]" && trimmed.endsWith("\\]"))) {
        const tail = trimmed === math_close_token ? "" : trimmed.slice(0, -math_close_token.length);
        if (tail.trim()) math_lines.push(tail);
        out.push(render_math_expr(math_lines.join("\n"), true));
        in_math_block = false;
        math_close_token = "";
        math_lines = [];
      } else {
        math_lines.push(line);
      }
      continue;
    }
    if ((trimmed === "$$" || trimmed === "\\[") || (trimmed.startsWith("$$") && !trimmed.slice(2).includes("$$")) || (trimmed.startsWith("\\[") && !trimmed.includes("\\]"))) {
      flush_quote();
      flush_list();
      flush_table();
      in_math_block = true;
      math_close_token = trimmed.startsWith("\\[") ? "\\]" : "$$";
      const firstPart = trimmed.slice(2).trim();
      math_lines = firstPart ? [firstPart] : [];
      continue;
    }
    if ((trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length > 4) || (trimmed.startsWith("\\[") && trimmed.endsWith("\\]") && trimmed.length > 4)) {
      flush_quote();
      flush_list();
      flush_table();
      out.push(render_math_expr(trimmed.slice(2, -2), true));
      continue;
    }

    if (/^>\s*(.*)$/.test(trimmed)) {
      flush_list();
      flush_table();
      quote_lines.push(trimmed.replace(/^>\s*/, ""));
      continue;
    } else if (quote_lines.length) {
      flush_quote();
    }

    if (/^\|.+\|$/.test(trimmed)) {
      flush_quote();
      flush_list();
      table_rows.push(trimmed);
      continue;
    } else if (table_rows.length) {
      flush_table();
    }

    if (!trimmed) {
      flush_quote();
      flush_list();
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flush_list();
      out.push('<hr class="md-hr">');
      continue;
    }

    const bracketSecMatch = trimmed.match(
      /^(?:[-*•]\s*)?(?:#{1,4}\s*)?\**\s*(?:[\p{Extended_Pictographic}\u200d\uFE0F✅☑️✔️⚠️❗❕🚨]*)\s*\**\s*【([^】\n]{2,24})】\s*\**\s*[：:]?\s*\**\s*(.*)$/u
    );
    let emojiSecMatch = !bracketSecMatch ? trimmed.match(
      /^(?:[-*•]\s*)?(?:#{1,4}\s*|\*\*)\s*(?:[\p{Extended_Pictographic}\u200d\uFE0F✅☑️✔️⚠️❗❕🚨]+)\s*\**\s*([^：:*#\n【】]{2,20}?)\s*\**\s*(?:[：:]\s*\**\s*(.*)|$)$/u
    ) : null;
    if (emojiSecMatch && (cur_sec_kind === "action" || cur_sec_kind === "warn")) {
      const candTitle = emojiSecMatch[1].replace(/\*+/g, "").trim();
      if (md_section_kind(candTitle)[0] === "note") emojiSecMatch = null;
    }
    const sec_match = bracketSecMatch || emojiSecMatch;
    if (sec_match) {
      flush_list();
      flush_table();
      const sec_title = sec_match[1].replace(/\*+/g, "").trim();
      const sec_rest = (sec_match[2] || "").replace(/^\*+\s*/, "").trim();
      const [kind, icon] = md_section_kind(sec_title);
      cur_sec_kind = kind;
      out.push(
        `<div class="md-section md-section-${kind}">${ico(icon)}` +
          `<span class="md-section-title">${esc(sec_title)}</span>` +
          (sec_rest ? `<span class="md-section-rest">${parse_inline_markdown(strip_redundant_lead_ico(sec_rest))}</span>` : "") +
          `</div>`
      );
      continue;
    }

    const h_match = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (h_match) {
      flush_list();
      const level = h_match[1].length;
      const plainH = h_match[2].replace(/\*\*/g, "").trim();
      const [hKind, hIcon] = md_section_kind(plainH);
      if (plainH.length <= 24 && hKind !== "note") {
        cur_sec_kind = hKind;
        out.push(`<div class="md-section md-section-${hKind}">${ico(hIcon)}<span class="md-section-title">${esc(plainH)}</span></div>`);
        continue;
      }
      cur_sec_kind = "";
      const content = parse_inline_markdown(h_match[2]);
      if (level <= 2) {
        out.push(`<h2 class="md-h2">${content}</h2>`);
      } else if (level === 3) {
        out.push(`<h3 class="md-h3">${content}</h3>`);
      } else {
        out.push(`<h4 class="md-h4">${content}</h4>`);
      }
      continue;
    }

    const step_match = trimmed.match(
      /^(?:[-*•]\s*)?(?:\*{1,2})?第\s*([0-9一二三四五六七八九十]+)\s*步(?:\*{1,2})?\s*[：:.、｜|]?\s*(?:\*{1,2})?\s*(.+)$/
    );
    if (step_match) {
      flush_list();
      const stepBody = step_match[2].replace(/^\*{1,2}\s*/, "");
      out.push(
        `<div class="md-step"><i>${esc(cn_to_num(step_match[1]))}</i><div>${parse_inline_markdown(stepBody)}</div></div>`
      );
      continue;
    }

    const ul_match = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ul_match) {
      if (list_type && list_type !== "ul") flush_list();
      list_type = "ul";
      list_items.push(`<li>${parse_inline_markdown(strip_redundant_lead_ico(ul_match[1]))}</li>`);
      continue;
    }

    const ol_match = trimmed.match(/^\d+[.、]\s+(.+)$/);
    if (ol_match) {
      if (list_type && list_type !== "ol") flush_list();
      list_type = "ol";
      list_items.push(`<li>${parse_inline_markdown(strip_redundant_lead_ico(ol_match[1]))}</li>`);
      continue;
    }

    flush_list();
    const unquoted = trimmed.replace(/^[“"「]+|[”"」]+$/g, "").trim();
    const isPlainTplPara =
      unquoted.length >= 22 &&
      /^(?:[\[【][^\]】\n]{1,12}[\]】][^，,\n]{0,6}您好|(?:老师|辅导员|教务处?老师)(?:\/(?:老师|辅导员|导员))?(?:您)?好|尊敬的|申请人[：:]|本人[\[【]姓名[\]】]|我是[\[【]学院[\]】])/.test(unquoted) &&
      /(?:\[[^\]\n]{1,16}\]|【[^】\n]{1,16}】|谢谢(?:您|老师)|麻烦(?:您|老师)|恳请)/.test(unquoted);
    if (isPlainTplPara) {
      quote_lines.push(unquoted);
      flush_quote();
    } else {
      out.push(`<p class="md-p">${parse_inline_markdown(strip_redundant_lead_ico(trimmed))}</p>`);
    }
  }

  if (in_math_block && math_lines.length) {
    out.push(render_math_expr(math_lines.join("\n"), true));
  }
  if (in_code_block && code_lines.length) {
    const codeTxt = code_lines.join("\n");
    out.push(`<div class="md-pre-wrap"><button type="button" class="md-copy-snippet-btn is-pre" data-glass="3" data-copy-snippet="${esc(codeTxt)}" title="复制这段内容">${ico("copy", "ico-xs")}<span>复制</span></button><pre class="md-pre"><code>${esc(codeTxt)}</code></pre></div>`);
  }
  flush_quote();
  flush_list();
  flush_table();

  return `<div class="md-content">${out.join("")}</div>`;
}

const todo_action_re = /(?:提交|递交|送交|申请|预约|办理|登录|填写|填报|上传|下载|打印|携带|准备|核对|确认|联系|咨询|领取|缴纳|缴费|签字|签署|盖章|补交|发送|参加|查询|前往|完成|保存|录入|回复|反馈|报备|备案|沟通|递送)/;
const todo_section_actions = ["下一步行动", "行动清单", "行动建议", "待办建议", "你需要做的事", "您需要做的事", "你需要做", "接下来要做", "下一步要做", "建议你现在做", "建议您现在做", "你现在要做的"];
const todo_section_flow = ["办理流程", "分步办理流程", "具体步骤", "办理步骤", "操作步骤", "办理动线", "办理程序"];
const todo_section_end = ["注意事项", "关键红线", "政策解读", "相关规定", "参考依据", "补充说明", "常见问题", "温馨提示", "结论", "总结", "政策依据", "办理结论", "所需材料", "材料清单", "来源", "参考资料", "需要你确认", "需向您确认", "下一步建议", "其他说明"];
const todo_non_student = /^(?:学校|学院|教务处|学生处|学生工作部|学工部|辅导员|任课教师|教学秘书|审核部门|工作人员|系统|平台|二级学院)(?:将|会|负责|统一|组织|进行|审核|办理|发布|通知|根据)/;
const todo_noise = /^(?:以上|如下|具体如下|请注意|可以参考|根据上述|总的来说|综上所述|如需帮助|例如|比如|通常|一般来说|可能|可以考虑)/;

function guess_due_date(text) {
  const s = String(text || "");
  const now = new Date();
  let y = 0, m = 0, d = 0;
  const full = s.match(/(20\d{2})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/);
  const month_day = s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  if (full) { y = +full[1]; m = +full[2]; d = +full[3]; }
  else if (month_day) { y = now.getFullYear(); m = +month_day[1]; d = +month_day[2]; }
  else return "";
  if (m < 1 || m > 12 || d < 1 || d > 31) return "";
  const pad = n => String(n).padStart(2, "0");
  let date = `${y}-${pad(m)}-${pad(d)}`;
  if (!full && new Date(`${date}T23:59:59`) < now) date = `${y + 1}-${pad(m)}-${pad(d)}`;
  return date;
}

function pick_steps(text) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n")
    .map(line => line.replace(/^\s{0,3}#{1,6}\s*/, "").replace(/\*\*/g, "").replace(/^>\s*/, "").trim())
    .filter(Boolean);

  const section_of = line => {
    const bare = line
      .replace(/^[^\u4e00-\u9fa5A-Za-z0-9【\[（(]{1,4}\s*/, "")
      .replace(/^[【\[（(]\s*/, "")
      .replace(/\s*[】\]）)]\s*[：:]?\s*$/, "")
      .replace(/[：:]\s*$/, "")
      .trim();
    if (!bare || bare.length > 16) return "";
    if (todo_section_actions.some(k => bare === k || bare.startsWith(k))) return "actions";
    if (todo_section_flow.some(k => bare === k || bare.startsWith(k))) return "flow";
    if (todo_section_end.some(k => bare === k || bare.startsWith(k))) return "end";
    return "";
  };

  const item_re = /^(?:第\s*[一二三四五六七八九十\d]+\s*步\s*[：:.、]?|(?:[1-9]\d?)\s*[.、)）](?!\d)|[（(]\s*[1-9]\d?\s*[)）]|[①-⑳]|[-*•▪·]|\[\s?[xX]?\s?\])\s*(.+)$/;

  const tidy = raw => String(raw || "")
    .replace(/\s+/g, " ")
    .replace(/^(?:第\s*[一二三四五六七八九十\d]+\s*步)\s*[：:.、]?\s*/, "")
    .replace(/^(?:请您?|建议您?|你(?:需要|要|得)?|您(?:需要|要|得)?|务必|记得|下一步)\s*[，,]?\s*/, "")
    .replace(/[。；;，,]+$/g, "")
    .trim();

  const acceptable = t => {
    if (!t || t.length < 4 || t.length > 60) return false;
    if (todo_noise.test(t) || todo_non_student.test(t)) return false;
    if (/^(?:无需|不需要|不必)/.test(t)) return false;
    if (/(?:无需|无须|不需要|不必)(?:再|另行|亲自|单独)?(?:申请|办理|提交|前往|盖章|跑)/.test(t)) return false;
    if (/^(?:具体|详细|相关|以上|如下|其中)/.test(t)) return false;
    if (!todo_action_re.test(t)) return false;
    if (/^《[^》]+》$/.test(t)) return false;
    return true;
  };

  const action_items = [];
  const flow_items = [];
  let active = "";
  for (const line of lines) {
    const kind = section_of(line);
    if (kind === "actions" || kind === "flow") { active = kind; continue; }
    if (kind === "end") { active = ""; continue; }
    if (!active) continue;
    const m = line.match(item_re);
    if (!m) continue;
    const title = tidy(m[1]);
    if (!acceptable(title)) continue;
    (active === "actions" ? action_items : flow_items).push(title);
  }

  let picked = action_items.length ? action_items : flow_items;

  if (!picked.length) {
    picked = [];
    const sentences = String(text ?? "").replace(/\r/g, "")
      .split(/[\n。；;]/)
      .map(s => s.replace(/\*\*/g, "").replace(/^[#>\s\-*•▪·]+/, "").trim())
      .filter(s => s.length >= 6 && s.length <= 80);
    for (const s of sentences) {
      const title = tidy(s.replace(/^(?:\d{1,2}\s*[.、)）]|[①-⑳])\s*/, ""));
      if (!acceptable(title)) continue;
      const has_signal = /(系统|教务|平台|网站|学院|办公室|科室|教务处|学生处|辅导员|线下|线上|窗口|材料|表格|证明|原件|复印件|前|之前|截止|工作日|小时|天内|月\d|\d+月)/.test(title);
      if (!has_signal) continue;
      picked.push(title);
      if (picked.length >= 3) break;
    }
  }

  const seen = new Set();
  return picked
    .filter(item => {
      const key = item.toLowerCase().replace(/[\s，。；;：:、,.!?！？]/g, "");
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3)
    .map(title => ({ title, due_date: guess_due_date(title) }));
}
function pick_sources(sources) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(sources) ? sources : []) {
    if (!item || typeof item.url !== "string" || !item.url.trim()) continue;
    let u;
    try { u = new URL(item.url); } catch { continue; }
    if (u.protocol !== "https:" && u.protocol !== "http:") continue;
    const path = u.pathname.replace(/\/+$/, "").toLowerCase();
    if (["", "/", "/index.htm", "/index.html", "/index.jsp", "/index.php", "/tzgg.htm", "/tzgg.html", "/通知公告"].includes(path)) continue;
    if (item.type === "web" && Number.isFinite(Number(item.relevance)) && Number(item.relevance) < 0.3) continue;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (/^(baidu|m\.baidu|zhidao\.baidu|wenku\.baidu|so|sogou|bing|google|sm)\.(com|cn)$/.test(host)) continue;
    if (/(^|\.)(docin|doc88|book118|renrendoc|zxxk|docer|mbalib)\.(com|cn)$/.test(host)) continue;
    const key = (u.hostname.replace(/^www\./, "") + path).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= 5) break;
  }
  return out;
}

const meta_talk_sentence_res = [
  /(链接|网址|URL|来源)[^。！？\n]{0,24}(伪造|编造|虚构|捏造|造假|真伪|真实性|虚假|不实)/i,
  /(伪造|编造|虚构|捏造)[^。！？\n]{0,12}(链接|网址|URL|来源)/i,
  /(以上|以下|下方|下列|下面|这些|本文|本次)[^。！？\n]{0,10}(链接|网址|来源)[^。！？\n]{0,20}(均|都|已|可|真实|有效|官方|来自|核对|验证)/,
  /(链接|网址|来源)[^。！？\n]{0,12}(均|都)(为|是|来自|可|已)[^。！？\n]{0,12}(官网|官方|原文|真实|有效|核对)/,
  /(链接|网址)[^。！？\n]{0,12}(放心|安全|保真|不会失效|均可打开)/,
  /(未|没有|不)(会)?(自行)?(拼接|生成|编造|伪造)[^。！？\n]{0,8}(链接|网址|URL)/i,
  /(检索|搜索|查找|匹配)[^。！？\n]{0,12}(过程|日志|记录)[^。！？\n]{0,10}(不|无|省略|此处|如下)/,
];

const hidden_meta_block_re = /<!--\s*(?:AGENT_ACTIONS|SCHEDULE_ACTION|UI_META)[\s\S]*?(?:(?:AGENT_ACTIONS|SCHEDULE_ACTION|UI_META)?-->|$)/g;

function strip_meta_talk(text) {
  let out = String(text || "");
  if (!out) return out;
  out = out.replace(/\[\/?INLINE\]/gi, "");
  const savedBlocks = [];
  out = out.replace(hidden_meta_block_re, m => {
    savedBlocks.push(m);
    return "";
  });
  out = out.replace(/[（(]\s*(注|说明|备注|提示)\s*[:：][^）)]{0,160}[）)]/g, m =>
    /链接|网址|来源|检索|搜索|伪造|编造|真实|有效|URL/i.test(m) ? "" : m
  );
  out = (out.match(/[^。！？；\n]+[。！？；\n]*/g) || [])
    .filter(seg => !meta_talk_sentence_res.some(re => re.test(seg)))
    .join("");
  const cleaned = out
    .replace(/[ \t]+([，。；：、！？])/g, "$1")
    .replace(/[（(]\s*[)）]/g, "")
    .replace(/^[ \t]*[-*·][ \t]*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+$/gm, "")
    .trim();
  return savedBlocks.length ? `${cleaned}\n${savedBlocks.join("\n")}`.trim() : cleaned;
}

function clean_links(text, sources) {
  const norm = u => {
    try { return new URL(u).href.replace(/\/$/, ""); } catch { return ""; }
  };
  const allowed = new Set(pick_sources(sources).map(s => norm(s.url)).filter(Boolean));
  let out = strip_meta_talk(text);
  const savedBlocks = [];
  out = out.replace(hidden_meta_block_re, m => {
    savedBlocks.push(m);
    return "";
  });
  out = out.replace(/\[([^\]]{1,240})\]\((https?:\/\/[^\s)]+)(?:\s+[^)]*)?\)/gi,
    (all, label, url) => (allowed.has(norm(url)) ? all : label)
  );
  out = out.replace(/https?:\/\/[^\s<>"'`()[\]{}）】》」』，。；：！？]+/gi, url => {
    const bare = url.replace(/[，。；;！？!?]+$/, "");
    return allowed.has(norm(bare)) ? url : "";
  });
  const cleaned = out.replace(/[ \t]+([，。；：、！？])/g, "$1").replace(/[（(]\s*[)）]/g, "").trim();
  return savedBlocks.length ? `${cleaned}\n${savedBlocks.join("\n")}`.trim() : cleaned;
}

function tidy_title(value) {
  return String(value || "").toLowerCase().replace(/[\s，。；;：:、,.!?！？]/g, "").replace(/^(办理事项|跟进咨询事项|待办)[:：]/, "");
}

const answer_tail_ok = /[。！？…」』”"'）)\]】》!?.~～]$/;
const answer_tail_bad = /[，、,;；:：·（(\[【《〈“"'\-—]$/;
const answer_tail_cut = /[的该和与或及以于并且是在对为把被从此等而但就都也还很更最不没无]$/;

function looks_done(text) {
  const t = String(text || "")
    .replace(hidden_meta_block_re, "")
    .trimEnd();
  if (!t) return false;
  const openers = (t.match(/[（(\[【《〈“‘]/g) || []).length;
  const closers = (t.match(/[）)\]】》〉”’]/g) || []).length;
  if (openers > closers) return false;
  if (answer_tail_bad.test(t)) return false;
  if (answer_tail_cut.test(t)) return false;
  if (answer_tail_ok.test(t)) return true;
  const last_line = t.split("\n").map(s => s.trim()).filter(Boolean).pop() || "";
  if (/^(?:\d{1,2}[.、)）]|[①-⑳]|[-*•▪])/.test(last_line)
    && last_line.replace(/^(?:\d{1,2}[.、)）]|[①-⑳]|[-*•▪])\s*/, "").length >= 10) return true;
  return t.length <= 20;
}

function review_todos(items, source_question = "") {
  ai_todo_source_question = source_question;
  const existing = new Set(tasks.filter(t => t.status === "pending").map(t => tidy_title(t.title)));
  const seen = new Set();
  ai_todo_draft = (items || []).map(item => typeof item === "string" ? { title: item, due_date: "", selected: true } : ({ title: String(item.title || ""), due_date: item.due_date || "", selected: item.selected !== false }))
    .filter(item => item.title.trim())
    .filter(item => { const key = tidy_title(item.title); if (!key || seen.has(key)) return false; seen.add(key); return true; })
    .map(item => ({ ...item, duplicate: existing.has(tidy_title(item.title)) }));

  const list = $("aiTodoList");
  if (!list) return toast("待办审核界面尚未加载，请刷新页面后重试");
  const manual_mode = !ai_todo_draft.length;
  if (manual_mode) {
    ai_todo_draft = [{ title: "", due_date: "", selected: true, duplicate: false, manual: true }];
  }
  list.innerHTML = ai_todo_draft.map((item, index) => `
    <div class="ai-todo-draft ${item.duplicate ? "is-duplicate" : ""}" data-draft-row="${index}">
      <label class="ai-todo-select"><input type="checkbox" data-draft-select="${index}" ${item.selected && !item.duplicate ? "checked" : ""} ${item.duplicate ? "disabled" : ""}><span>${item.duplicate ? "疑似重复" : manual_mode ? "新待办" : `步骤 ${index + 1}`}</span></label>
      <div class="ai-todo-fields">
        <input data-draft-title="${index}" maxlength="200" value="${esc(item.title)}" placeholder="${manual_mode ? "例如：登录教务系统提交缓考申请（考试前完成）" : ""}" aria-label="待办标题 ${index + 1}" ${item.duplicate ? "disabled" : ""}>
        <label>截止日期（选填）<input type="date" data-draft-due="${index}" value="${esc(item.due_date)}" ${item.duplicate ? "disabled" : ""}></label>
      </div>
    </div>`).join("");
  $("aiTodoCount").textContent = manual_mode
    ? "这条回答里没有现成动作，直接写一条要办的事即可"
    : `${ai_todo_draft.filter(x => !x.duplicate).length} 条可添加 · ${ai_todo_draft.filter(x => x.duplicate).length} 条疑似重复`;
  $("aiTodoDialog").showModal();
  if (manual_mode) setTimeout(() => document.querySelector('[data-draft-title="0"]')?.focus(), 60);
}

$("closeAiTodoDialog")?.addEventListener("click", () => $("aiTodoDialog").close());
$("cancelAiTodoDialog")?.addEventListener("click", () => $("aiTodoDialog").close());
$("aiTodoList")?.addEventListener("input", event => {
  const el = event.target;
  if (el.matches("[data-draft-title]")) ai_todo_draft[Number(el.dataset.draftTitle)].title = el.value;
  if (el.matches("[data-draft-due]")) ai_todo_draft[Number(el.dataset.draftDue)].due_date = el.value;
});
$("aiTodoList")?.addEventListener("change", event => {
  const el = event.target;
  if (el.matches("[data-draft-select]")) ai_todo_draft[Number(el.dataset.draftSelect)].selected = el.checked;
});
$("confirmAiTodoImport")?.addEventListener("click", async () => {
  const selected = ai_todo_draft.filter((item, index) => {
    const check = document.querySelector(`[data-draft-select="${index}"]`);
    const title = document.querySelector(`[data-draft-title="${index}"]`);
    const due = document.querySelector(`[data-draft-due="${index}"]`);
    item.title = (title?.value || "").trim();
    item.due_date = due?.value || "";
    item.selected = !!check?.checked;
    return item.selected && !item.duplicate && item.title.length >= 2;
  });
  if (!selected.length) return toast("请至少勾选一条有效待办事项");
  const btn = $("confirmAiTodoImport");
  btn.disabled = true;
  btn.textContent = "正在保存…";
  try {
    const res = await api("/tasks/batch", { method: "POST", body: JSON.stringify({ items: selected.map(({ title, due_date }) => ({ title, due_date })) }) });
    tasks = await api("/tasks"); tasksFullLoaded = true;
    render_tasks(); render_home();
    $("aiTodoDialog").close();
    toast(res.message || `已保存 ${selected.length} 条待办`);
  } catch (e) {
    toast(e.message || "保存失败，请稍后重试");
  } finally {
    btn.disabled = false;
    btn.textContent = "确认添加到我的待办";
  }
});

function src_title(item) {
  let t = String(item.title || item.url || "").trim();
  const parts = t.split(/\s+-\s+/);
  if (parts.length > 1) {
    const site_like = p => p.length <= 12 && /(学院|大学|教务处|学生处|中心|部|网|首页)/.test(p);
    const tail = parts[parts.length - 1];
    if (tail.length >= 8 && parts.slice(0, -1).every(site_like)) {
      return tail;
    }
    const head = parts[0];
    const rest = parts.slice(1).filter(p => p && !head.includes(p) && !p.includes(head));
    t = [head, ...rest].join(" · ");
  }
  return t.replace(/^(.{6,}?)-[\u4e00-\u9fa5]{2,12}(学院|大学|教务处|学生处|图书馆|中心)$/, "$1");
}

function add_sources(parent_el, sources, label) {
  const valid_sources = pick_sources(sources);
  if (!valid_sources.length) return;
  const src = document.createElement("div");
  src.className = "ai-sources";
  const title = document.createElement("b");
  const clean_label = String(label || "")
    .replace(/^[\s\p{Extended_Pictographic}\u200d\uFE0F📎🌐🔗]+/gu, "")
    .trim();
  title.innerHTML = `${ico("link", "ico-xs")}${esc(clean_label || "可直接打开的原文链接")}`;
  src.appendChild(title);
  valid_sources.forEach((item, i) => {
    const row = document.createElement("div");
    row.className = "source-item-row";
    const a = document.createElement("a");
    a.href = item.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    const full = src_title(item);
    const shown = full.length > 48 ? full.slice(0, 48) + "…" : full;
    a.textContent = `${i + 1}. ${shown}`;
    a.title = `${full}${item.date ? "（" + date(item.date) + " 发布）" : ""}`;
    row.appendChild(a);

    const meta = document.createElement("span");
    meta.className = "source-meta";
    let host = "";
    try { host = new URL(item.url).hostname.replace(/^www\./, ""); } catch { host = ""; }
    if (item.isOfficial) {
      const badge = document.createElement("b");
      badge.className = "src-badge official";
      badge.textContent = "官网";
      meta.appendChild(badge);
    }
    meta.appendChild(document.createTextNode([host, item.date ? date(item.date) : ""].filter(Boolean).join(" · ")));
    if (meta.textContent.trim()) row.appendChild(meta);
    src.appendChild(row);
  });
  parent_el.appendChild(src);
}

function add_confidence(parent_el, confidence, sources) {
  const map = {
    high: { text: "依据充分", cls: "high", tip: "已找到与问题对应的校内文件或官网页面" },
    medium: { text: "依据有限", cls: "medium", tip: "只找到部分相关材料，具体细节以主管部门最新通知为准" },
    low: { text: "未找到原文", cls: "low", tip: "校内文件库与官网均未检索到直接依据，以下为办理路径建议" }
  };
  const info = map[confidence];
  if (!info) return;
  if (info.cls === "high" && (!sources || !sources.length)) return;
  const el = document.createElement("div");
  el.className = "ai-confidence " + info.cls;
  el.title = info.tip;
  el.innerHTML = `<i></i><span>${info.text}</span><small>${info.tip}</small>`;
  parent_el.appendChild(el);
}

function add_follow_ups(parent_el, items) {
  const limit = window.innerWidth <= 760 ? 2 : 3;
  const list = (Array.isArray(items) ? items : [])
    .map(s => String(s || "").trim())
    .filter(Boolean)
    .slice(0, limit);
  if (!list.length) return;
  const box = document.createElement("div");
  box.className = "followup-box";
  const label = document.createElement("small");
  label.textContent = "你可能还想问";
  box.appendChild(label);
  const chips = document.createElement("div");
  chips.className = "followup-chips";
  list.forEach(text => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.glass = "3";
    btn.innerHTML = `<span class="fu-arr" aria-hidden="true">↗</span><span>${esc(text)}</span>`;
    btn.onclick = () => {
      const q = $("question");
      if (!q) return;
      if (ai_busy) return toast("请等待当前回答完成或先点停止");
      q.value = text;
      auto_resize_question();
      $("askForm").requestSubmit();
    };
    chips.appendChild(btn);
  });
  box.appendChild(chips);
  parent_el.appendChild(box);
}

function has_links(sources) {
  return pick_sources(sources).length > 0;
}

function add_doc_chips(parent_el, titles, citations_map = {}) {
  const list = Array.isArray(titles)
    ? [...new Set(titles.map(t => String(typeof t === "string" ? t : (t?.title || t?.name || "")).trim()).filter(Boolean))].slice(0, 4)
    : [];
  if (!list.length) return;
  const cmap = citations_map && typeof citations_map === "object" ? citations_map : {};
  const box = document.createElement("div");
  box.className = "followup-box knowledge-ref-box";
  const label = document.createElement("small");
  label.innerHTML = `${ico("link", "ico-xs")}本次回答参考的校内文件（${list.length}）· 点击定位条款原文`;
  box.appendChild(label);
  const chips = document.createElement("div");
  chips.className = "followup-chips";
  list.forEach(title => {
    const arts = Array.isArray(cmap[title]) ? cmap[title] : [];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "doc-ref-chip";
    btn.dataset.glass = "3";
    btn.textContent = arts.length ? `${title} · ${arts[0]}` : title;
    btn.title = arts.length ? `查看制度原文并定位 ${arts.join("、")}` : "查看制度原文";
    btn.onclick = () => {
      if (typeof open_doc_reader === "function") open_doc_reader(title, arts);
    };
    chips.appendChild(btn);
  });
  box.appendChild(chips);
  parent_el.appendChild(box);
}

function add_ai_footer_meta(wrap_el, tools_el, opts = {}) {
  const { showConf, confidence, showSrc, sources, sources_label, answer_docs, doc_citations } = opts;
  const validLinks = showSrc ? pick_sources(sources) : [];
  const docTitles = showSrc && !validLinks.length && Array.isArray(answer_docs)
    ? [...new Set(answer_docs.map(t => String(typeof t === "string" ? t : (t?.title || t?.name || "")).trim()).filter(Boolean))].slice(0, 4)
    : [];
  const hasRef = validLinks.length > 0 || docTitles.length > 0;

  const confMap = {
    high: { text: "依据充分", cls: "high", tip: "已找到与问题对应的校内文件或官网页面" },
    medium: { text: "依据有限", cls: "medium", tip: "只找到部分相关材料，具体细节以主管部门最新通知为准" },
    low: { text: "参考建议", cls: "low", tip: "校内文件库与官网暂未查到直达条文，以下为通用办理建议" }
  };
  let confInfo = showConf ? confMap[confidence] : null;
  if (confInfo && confInfo.cls === "high" && !hasRef && (!sources || !sources.length)) confInfo = null;
  if (!confInfo && !hasRef) return;

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "ai-meta-toggle" + (confInfo ? (" is-" + confInfo.cls) : " is-ref");
  toggle.setAttribute("aria-expanded", "false");

  const refCountText = validLinks.length
    ? `${validLinks.length}条来源`
    : (docTitles.length ? `${docTitles.length}份文件` : "");
  const dotHtml = confInfo ? `<i class="ai-meta-dot" aria-hidden="true"></i>` : `${ico("link", "ico-xs")}`;
  const mainParts = [confInfo ? confInfo.text : "参考依据", refCountText].filter(Boolean);
  const mainLabel = mainParts.join(" · ");

  toggle.innerHTML = `${dotHtml}<span>${esc(mainLabel)}</span><span class="ai-meta-caret" aria-hidden="true">▾</span>`;
  toggle.title = confInfo ? confInfo.tip : "点击展开查看参考原文依据";

  const drawer = document.createElement("div");
  drawer.className = "ai-ref-drawer hide";
  if (confInfo) {
    const tipEl = document.createElement("div");
    tipEl.className = "ai-confidence " + confInfo.cls;
    tipEl.innerHTML = `<i></i><span>${confInfo.text}</span><small>${confInfo.tip}</small>`;
    drawer.appendChild(tipEl);
  }
  if (validLinks.length) {
    add_sources(drawer, sources, sources_label);
  } else if (docTitles.length) {
    add_doc_chips(drawer, docTitles, doc_citations);
  }

  toggle.onclick = () => {
    const open = drawer.classList.toggle("hide");
    const isExpanded = !open;
    toggle.classList.toggle("is-open", isExpanded);
    toggle.setAttribute("aria-expanded", String(isExpanded));
  };

  if (tools_el) {
    tools_el.appendChild(toggle);
  } else {
    wrap_el.appendChild(toggle);
  }
  wrap_el.appendChild(drawer);
}

function add_tools(wrap_el, text_getter, retry_question = "", action_opts = {}) {
  const tools = document.createElement("div");
  tools.className = "bubble-tools";
  const __origAppend = tools.appendChild.bind(tools);
  tools.appendChild = (node) => { if (node && node.tagName === "BUTTON") node.dataset.glass = "3"; return __origAppend(node); };

  const copy_btn = document.createElement("button");
  copy_btn.type = "button";
  copy_btn.className = "bt-copy";
  copy_btn.innerHTML = `${ico("copy", "ico-xs")}<span class="t-full">复制回答</span><span class="t-short">复制</span>`;
  copy_btn.onclick = async () => {
    const raw = typeof text_getter === "function" ? text_getter() : text_getter;
    const text = String(raw || "")
      .replace(/<!--(?:AGENT_ACTIONS|SCHEDULE_ACTION|UI_META)[\s\S]*?(?:(?:AGENT_ACTIONS|SCHEDULE_ACTION|UI_META)-->|$)/g, "")
      .trim();
    const ok = await copy_text_safe(text);
    toast(ok ? "回答已复制到剪贴板" : "复制失败，请长按文字复制");
  };
  tools.appendChild(copy_btn);

  const answer_text = typeof text_getter === "function" ? text_getter() : text_getter;
  setTimeout(() => { if (typeof apply_ai_schedule_action === "function") apply_ai_schedule_action(answer_text, tools, action_opts); }, 0);
  const steps = pick_steps(answer_text);
  const todo_btn = document.createElement("button");
  todo_btn.type = "button";
  todo_btn.className = "todo-action-btn";
  if (steps.length) {
    todo_btn.innerHTML = `${ico("check-square", "ico-xs")}<span class="t-full">加入待办（${steps.length} 条）</span><span class="t-short">待办(${steps.length})</span>`;
    todo_btn.title = "先检查、编辑并选择要保存的事项，不会直接把整段回答拆成任务";
    todo_btn.onclick = () => review_todos(steps, retry_question);
  } else {
    todo_btn.classList.add("is-manual");
    todo_btn.innerHTML = `${ico("plus", "ico-xs")}<span class="t-full">自己加一条待办</span><span class="t-short">记待办</span>`;
    todo_btn.title = "这条回答里没有可直接执行的行动，可以自己写一条";
    todo_btn.onclick = () => review_todos([], retry_question);
  }
  tools.appendChild(todo_btn);

  if (retry_question) {
    const retry_btn = document.createElement("button");
    retry_btn.type = "button";
    retry_btn.className = "bt-retry";
    retry_btn.innerHTML = `${ico("refresh", "ico-xs")}<span class="t-full">重新生成</span><span class="t-short">重试</span>`;
    retry_btn.onclick = () => {
      $("question").value = retry_question;
      auto_resize_question();
      $("askForm").requestSubmit();
    };
    tools.appendChild(retry_btn);
  }

  wrap_el.appendChild(tools);
  return tools;
}

function create_msg_meta(who) {
  const meta = document.createElement("div");
  meta.className = "msg-meta";
  if (who === "user") {
    const user_char = me && me.display_name ? me.display_name.slice(0, 1) : "我";
    meta.innerHTML = `<span class="msg-avatar user">${esc(user_char)}</span><span class="msg-sender">我</span>`;
  } else {
    meta.innerHTML = `<span class="msg-avatar ai">${ico("ai-brand")}</span><span class="msg-sender">校务指南 AI</span>`;
  }
  return meta;
}

function create_message(s, who = "", sources = [], is_restoring = false, reasoning = "") {
  const raw_text = String(s ?? "").trim();
  const clean_text = who === "user" ? raw_text : clean_links(raw_text, sources);
  if (!clean_text) return;

  chat_history.push({
    role: who === "user" ? "学生" : "校务指南 AI",
    content: clean_text,
    sources: sources || [],
    reasoning: reasoning || ""
  });
  if (!is_restoring) save_chat_to_local();

  const role_class = who === "user" ? "msg-user" : "msg-ai";
  const wrap = document.createElement("div");
  wrap.className = "bubble-wrap " + role_class;
  wrap.appendChild(create_msg_meta(who));

  const d = document.createElement("div");
  d.className = "bubble " + role_class;
  if (who === "user") {
    d.textContent = clean_text;
  } else {
    // 深度思考仅在后端静默计算，前端不渲染推理过程折叠框
    d.innerHTML = format_markdown_safe(clean_text);
  }
  wrap.appendChild(d);

  if (who === "user" && clean_text) {
    const userOps = document.createElement("div");
    userOps.className = "user-msg-ops";
    userOps.innerHTML = `<button type="button" class="user-msg-op-btn" data-glass="3" data-user-edit title="修改并重新发送">${ico("edit", "ico-xs")}<span>编辑</span></button><button type="button" class="user-msg-op-btn" data-glass="3" data-user-copy title="复制我的提问">${ico("copy", "ico-xs")}<span>复制</span></button>`;
    userOps.querySelector("[data-user-edit]").onclick = () => {
      const qBox = $("question");
      if (!qBox) return;
      qBox.value = clean_text;
      qBox.dispatchEvent(new Event("input", { bubbles: true }));
      auto_resize_question();
      qBox.focus();
      toast("已放回输入框，补充修改后可直接重发");
    };
    userOps.querySelector("[data-user-copy]").onclick = async () => {
      const ok = await copy_text_safe(clean_text);
      toast(ok ? "已复制你的提问" : "复制失败");
    };
    wrap.appendChild(userOps);
  }

  let tools_el = null;
  if (who !== "user") {
    tools_el = add_tools(wrap, () => clean_text, "", { allowWrite: false, allowNav: false });
  }

  if (sources && sources.length) {
    add_ai_footer_meta(wrap, tools_el, { showConf: false, showSrc: true, sources });
  }

  $("messages").appendChild(wrap);
  sync_scroll_btn(true);
  return wrap;
}

const doClearCurrentChat = () => {
  ++chatStreamGen;
  if (ai_busy && typeof ai_abort_handler === "function") ai_abort_handler();
  chat_history = [];
  if (active_chat_session_id) {
    chat_sessions_cache = chat_sessions_cache.filter(s => s.id !== active_chat_session_id);
    active_chat_session_id = "";
    persist_chat_sessions_meta();
  }
  try { localStorage.removeItem(chat_cache_key_for()); } catch {}
  $("messages").innerHTML = welcome_html(true);
  render_chat_sessions_pop();
  sync_scroll_btn(false);
  toast("当前对话已清空");
};
$("clearChat")?.addEventListener("click", doClearCurrentChat);
$("chatSessClearBtn")?.addEventListener("click", () => {
  $("chatSessionsPop")?.classList.add("hide");
  doClearCurrentChat();
});
function position_chat_sessions_pop() {
  const pop = $("chatSessionsPop");
  const btn = $("chatHistoryBtn");
  if (!pop) return;
  if (pop.parentElement !== document.body) {
    document.body.appendChild(pop);
  }
  const vw = window.innerWidth || document.documentElement.clientWidth || 390;
  const vh = window.innerHeight || document.documentElement.clientHeight || 844;
  const rect = btn ? btn.getBoundingClientRect() : null;
  if (rect && rect.width > 0 && rect.height > 0) {
    const top = Math.min(Math.max(12, Math.round(rect.bottom + 8)), Math.max(12, vh - 240));
    const popW = Math.min(330, Math.max(220, vw - 24));
    const maxRight = Math.max(12, vw - popW - 12);
    const right = Math.min(maxRight, Math.max(12, Math.round(vw - rect.right)));
    pop.style.top = top + "px";
    pop.style.right = right + "px";
    pop.style.left = "auto";
    pop.style.maxHeight = Math.max(220, Math.min(420, vh - top - 16)) + "px";
  } else {
    pop.style.top = "64px";
    pop.style.right = "12px";
    pop.style.left = "auto";
  }
}

$("newChatBtn")?.addEventListener("click", () => start_new_chat_session(true));
$("chatSessNewBtn")?.addEventListener("click", () => start_new_chat_session(true));
$("chatSessExportBtn")?.addEventListener("click", () => {
  $("chatSessionsPop")?.classList.add("hide");
  $("exportChat")?.click();
});
$("chatHistoryBtn")?.addEventListener("click", e => {
  e.preventDefault();
  e.stopPropagation();
  const pop = $("chatSessionsPop");
  if (!pop) return;
  if (!chat_sessions_cache.length) load_chat_sessions_meta();
  if (chat_history.length) save_chat_to_local();
  render_chat_sessions_pop();
  const willOpen = pop.classList.contains("hide");
  if (willOpen) {
    position_chat_sessions_pop();
    pop.classList.remove("hide");
  } else {
    pop.classList.add("hide");
  }
  $("chatHistoryBtn")?.setAttribute("aria-expanded", String(willOpen));
});
window.addEventListener("resize", () => {
  const pop = $("chatSessionsPop");
  if (pop && !pop.classList.contains("hide")) position_chat_sessions_pop();
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const pop = $("chatSessionsPop");
  if (pop && !pop.classList.contains("hide")) {
    pop.classList.add("hide");
    $("chatHistoryBtn")?.setAttribute("aria-expanded", "false");
  }
});
$("chatSessionsList")?.addEventListener("click", e => {
  const delBtn = e.target.closest("[data-sess-del]");
  if (delBtn) {
    e.stopPropagation();
    const delId = delBtn.dataset.sessDel;
    const wasActive = delId === active_chat_session_id;
    chat_sessions_cache = chat_sessions_cache.filter(s => s.id !== delId);
    if (wasActive) {
      active_chat_session_id = chat_sessions_cache[0]?.id || "";
      if (active_chat_session_id) switch_chat_session(active_chat_session_id);
      else start_new_chat_session(false);
    } else {
      persist_chat_sessions_meta();
      render_chat_sessions_pop();
    }
    toast("已移除该历史对话");
    return;
  }
  const openBtn = e.target.closest("[data-sess-open]");
  if (openBtn) switch_chat_session(openBtn.dataset.sessOpen);
});
document.addEventListener("click", e => {
  const pop = $("chatSessionsPop");
  if (!pop || pop.classList.contains("hide")) return;
  if (!pop.contains(e.target) && e.target !== $("chatHistoryBtn") && !e.target.closest?.("#chatHistoryBtn")) {
    pop.classList.add("hide");
    $("chatHistoryBtn")?.setAttribute("aria-expanded", "false");
  }
});

// 单段话术/模板「复制此段」全局事件委托（兼容实时流式与历史恢复）
$("messages")?.addEventListener("click", async e => {
  const btn = e.target.closest(".md-copy-snippet-btn");
  if (!btn) return;
  const txt = btn.dataset.copySnippet || "";
  if (!txt) return;
  const ok = await copy_text_safe(txt);
  if (ok) {
    const hasPlaceholder = /\[[^\]]{1,16}\]/.test(txt);
    const span = btn.querySelector("span");
    const prev = span?.textContent || "复制此段";
    if (span) span.textContent = "已复制";
    btn.classList.add("is-copied");
    setTimeout(() => {
      if (span) span.textContent = prev;
      btn.classList.remove("is-copied");
    }, 1500);
    toast(hasPlaceholder ? "已复制话术，记得替换 [ ] 里的姓名或学号" : "已复制这段内容");
  } else {
    toast("复制失败，请长按文本复制");
  }
});

$("exportChat")?.addEventListener("click", () => {
  if (!chat_history.length) return toast("当前暂无可导出的对话记录");
  const content = chat_history
    .map(m => {
      let s = `【${m.role}】\n${m.content}\n`;
      const src_list = pick_sources(m.sources);
      if (src_list.length) {
        s +=
          "\n引用来源（可核验）：\n" +
          src_list
            .map(
              (x, i) =>
                `  ${i + 1}. ${x.title || x.url}${x.isOfficial ? "（学校官网）" : ""}${x.date ? "（" + x.date + " 发布）" : ""}\n     ${x.url}`
            )
            .join("\n");
      }
      return s;
    })
    .join("\n----------------------------------------\n");
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `校务指南AI咨询记录_${new Date().toISOString().slice(0, 10)}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("咨询记录已导出");
});

let pending_ai_images = [];
let pending_ai_files = [];

function format_att_size(bytes) {
  const n = Number(bytes || 0);
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function get_att_file_meta(name) {
  const ext = String(name || "").split(".").pop().toLowerCase();
  if (ext === "pdf") return { badge: "PDF", cls: "is-pdf" };
  if (ext === "doc" || ext === "docx") return { badge: "DOC", cls: "is-docx" };
  if (ext === "xls" || ext === "xlsx" || ext === "csv") return { badge: "XLS", cls: "is-xlsx" };
  if (/^(py|js|ts|c|cpp|h|java|go|rs|html|css|json|sql|sh)$/.test(ext)) return { badge: ext.toUpperCase().slice(0, 4), cls: "is-code" };
  return { badge: (ext && ext.length <= 4 ? ext.toUpperCase() : "TXT"), cls: "is-txt" };
}

function open_img_lightbox(src) {
  const box = $("imgLightbox");
  const img = $("imgLightboxImg");
  if (!box || !img || !src) return;
  img.src = src;
  box.classList.remove("hide");
}
function close_img_lightbox() {
  const box = $("imgLightbox");
  if (!box) return;
  box.classList.add("hide");
}
(function bind_img_lightbox() {
  $("imgLightboxClose")?.addEventListener("click", close_img_lightbox);
  $("imgLightbox")?.addEventListener("click", e => {
    if (e.target === $("imgLightbox")) close_img_lightbox();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !$("imgLightbox")?.classList.contains("hide")) close_img_lightbox();
  });
  $("messages")?.addEventListener("click", e => {
    const img = e.target.closest?.(".msg-att-imgs img");
    if (img && img.src) open_img_lightbox(img.src);
  });
})();

function render_ask_attachments() {
  const box = $("askAttachPreview");
  const wrap = document.querySelector("#askForm .ask-input-wrap");
  if (!box) return;
  const hasAny = pending_ai_images.length > 0 || pending_ai_files.length > 0;
  wrap?.classList.toggle("has-attachments", hasAny);
  if (!hasAny) {
    box.classList.add("hide");
    box.innerHTML = "";
    sync_ask_idle();
    return;
  }
  box.classList.remove("hide");
  const imgsHtml = pending_ai_images.map((src, i) =>
    `<div class="ask-thumb-item"><button type="button" class="ask-thumb-btn" data-zoom-img="${i}" title="点击放大查看图片"><img src="${src}" alt="预览图"></button><button type="button" class="ask-att-del" data-del-img="${i}" aria-label="移除图片" title="移除图片">×</button></div>`
  ).join("");
  const filesHtml = pending_ai_files.map((f, i) => {
    const meta = get_att_file_meta(f.name);
    const sub = f.loading
      ? "正在解析内容…"
      : [format_att_size(f.size), f.text ? `${Math.max(1, Math.round(f.text.length / 100) / 10)}k 字` : "已就绪"].filter(Boolean).join(" · ");
    return `<div class="ask-file-chip${f.loading ? " is-loading" : ""}"><span class="ask-file-badge ${meta.cls}">${f.loading ? '<i class="ask-att-spin"></i>' : esc(meta.badge)}</span><div class="ask-file-meta"><span class="ask-file-name" title="${esc(f.name)}">${esc(f.name)}</span><small class="ask-file-sub">${esc(sub)}</small></div><button type="button" class="ask-att-del" data-del-file="${i}" aria-label="移除文件" title="移除文件">×</button></div>`;
  }).join("");
  box.innerHTML = imgsHtml + filesHtml;
  box.querySelectorAll("[data-zoom-img]").forEach(btn => {
    btn.onclick = () => {
      const src = pending_ai_images[Number(btn.dataset.zoomImg)];
      if (src) open_img_lightbox(src);
    };
  });
  box.querySelectorAll("[data-del-img]").forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      pending_ai_images.splice(Number(btn.dataset.delImg), 1);
      render_ask_attachments();
    };
  });
  box.querySelectorAll("[data-del-file]").forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      pending_ai_files.splice(Number(btn.dataset.delFile), 1);
      render_ask_attachments();
    };
  });
  sync_ask_idle();
  if (typeof sync_scroll_btn === "function") requestAnimationFrame(() => sync_scroll_btn(false));
}

function compress_image_file(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("图片格式不支持"));
      img.onload = () => {
        const maxSide = 2048;
        let w = img.width, h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) { h = Math.round(h * maxSide / w); w = maxSide; }
          else { w = Math.round(w * maxSide / h); h = maxSide; }
        }
        const cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        const ctx = cv.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL("image/jpeg", 0.92));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function handle_image_select(fileList) {
  const arr = [...(fileList || [])].filter(f => f && f.type.startsWith("image/"));
  if (!arr.length) return;
  for (const f of arr) {
    if (pending_ai_images.length >= 3) {
      toast("最多一次上传 3 张图片");
      break;
    }
    try {
      const dataUrl = await compress_image_file(f);
      pending_ai_images.push(dataUrl);
    } catch {
      toast("图片处理失败，请换一张试试");
    }
  }
  render_ask_attachments();
}

async function handle_text_file_select(fileList) {
  const arr = [...(fileList || [])];
  for (const f of arr) {
    if (pending_ai_files.length >= 2) {
      toast("最多一次附带 2 个文档");
      break;
    }
    const fname = (f.name || "").toLowerCase();
    const ftype = (f.type || "").toLowerCase();
    if (ftype.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/.test(fname)) {
      await handle_image_select([f]);
      continue;
    }
    const placeholder = { name: f.name, size: f.size || 0, text: "", loading: true };
    pending_ai_files.push(placeholder);
    render_ask_attachments();
    const removePlaceholder = () => {
      const idx = pending_ai_files.indexOf(placeholder);
      if (idx >= 0) pending_ai_files.splice(idx, 1);
    };
    try {
      if (ftype === "application/pdf" || fname.endsWith(".pdf")) {
        const res = await window.extract_pdf_for_schedule(f);
        if (res.text) {
          placeholder.text = res.text.slice(0, 24000);
          placeholder.loading = false;
        } else if (res.image) {
          removePlaceholder();
          if (pending_ai_images.length < 3) pending_ai_images.push(res.image);
        } else {
          removePlaceholder();
          toast("PDF 未提取到文字或页面图像");
        }
        render_ask_attachments();
        continue;
      }
      if (fname.endsWith(".xlsx") || fname.endsWith(".xls")) {
        const res = await window.extract_xlsx_for_schedule(f);
        if (res.text) {
          placeholder.text = res.text.slice(0, 24000);
          placeholder.loading = false;
        } else {
          removePlaceholder();
        }
        render_ask_attachments();
        continue;
      }
      if (fname.endsWith(".docx")) {
        const res = await window.extract_docx_for_ai(f);
        if (res.text) {
          placeholder.text = res.text.slice(0, 24000);
          placeholder.loading = false;
        } else {
          removePlaceholder();
        }
        render_ask_attachments();
        continue;
      }
      const txt = await f.text();
      if (!txt || /[\x00-\x08\x0E-\x1F]/.test(txt.slice(0, 200))) {
        removePlaceholder();
        toast("暂不支持该二进制格式，请转为 PDF、Word、Excel 或截图");
        render_ask_attachments();
        continue;
      }
      placeholder.text = txt.slice(0, 24000);
      placeholder.loading = false;
    } catch (err) {
      removePlaceholder();
      toast(err?.message || `读取 ${f.name} 失败`);
    }
    render_ask_attachments();
  }
  render_ask_attachments();
}

(function bind_ask_attach_and_voice() {
  const btn = $("askAttachBtn");
  const pop = $("askAttachPop");
  const closePop = () => {
    pop?.classList.remove("open");
    btn?.classList.remove("open");
  };
  window.__closeAskAttachPop = closePop;
  btn?.addEventListener("click", e => {
    e.stopPropagation();
    const slashMenu = $("aiSlashMenu");
    if (slashMenu && !slashMenu.classList.contains("hide")) {
      window.__closeAiSlashMenu?.();
    }
    const open = !pop?.classList.contains("open");
    pop?.classList.toggle("open", open);
    btn?.classList.toggle("open", open);
  });
  document.addEventListener("pointerdown", e => {
    if (!pop?.classList.contains("open")) return;
    if (!pop.contains(e.target) && e.target !== btn && !btn?.contains(e.target)) closePop();
  }, { passive: true });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && pop?.classList.contains("open")) closePop();
  });
  $("messages")?.addEventListener("scroll", () => {
    if (pop?.classList.contains("open")) closePop();
  }, { passive: true });
  pop?.addEventListener("click", e => e.stopPropagation());

  if (typeof ResizeObserver === "function") {
    const askWrap = document.querySelector("#askForm .ask-input-wrap");
    if (askWrap) {
      new ResizeObserver(() => {
        if (typeof sync_scroll_btn === "function") sync_scroll_btn(false);
      }).observe(askWrap);
    }
  }

  $("askCamBtn")?.addEventListener("click", () => { closePop(); $("askCamInput")?.click(); });
  $("askImgBtn")?.addEventListener("click", () => { closePop(); $("askImgInput")?.click(); });
  $("askFileBtn")?.addEventListener("click", () => { closePop(); $("askFileInput")?.click(); });
  $("askSolveBtn")?.addEventListener("click", () => {
    closePop();
    const qEl = $("question");
    if (qEl) {
      const cur = qEl.value.trim();
      if (!/^\/解题\b/.test(cur)) {
        qEl.value = cur ? `/解题 ${cur}` : "/解题 ";
        qEl.dispatchEvent(new Event("input", { bubbles: true }));
        auto_resize_question();
      }
      qEl.focus();
    }
    toast("已进入解题引导：可直接输入题目，或点左下角 + 拍照/传题图");
  });

  $("askCamInput")?.addEventListener("change", e => { handle_image_select(e.target.files); e.target.value = ""; });
  $("askImgInput")?.addEventListener("change", e => { handle_image_select(e.target.files); e.target.value = ""; });
  $("askFileInput")?.addEventListener("change", e => { handle_text_file_select(e.target.files); e.target.value = ""; });

})();

function sync_ask_idle() {
  const el = $("question");
  const b = $("askSubmitBtn");
  if (!el || !b) return;
  const hasContent = Boolean(el.value.trim()) || pending_ai_images.length > 0 || pending_ai_files.length > 0;
  if (ai_busy) {
    b.classList.remove("is-idle");
    return;
  }
  b.classList.toggle("is-idle", !hasContent);
  b.setAttribute("aria-label", "发送");
  b.title = "发送";
  b.innerHTML = ico("arrow-up");
}

function auto_resize_question() {
  const el = $("question");
  if (!el) return;
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 120) + "px";
  sync_ask_idle();
  if (typeof sync_scroll_btn === "function") requestAnimationFrame(() => sync_scroll_btn(false));
}

$("question")?.addEventListener("input", auto_resize_question);
sync_ask_idle();

function set_placeholder() {
  const el = $("question");
  if (!el) return;
  el.placeholder = "输入办事问题";
}
set_placeholder();
let ph_timer;
window.addEventListener("resize", () => {
  clearTimeout(ph_timer);
  ph_timer = setTimeout(set_placeholder, 150);
});

$("question")?.addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey && window.innerWidth > 720) {
    e.preventDefault();
    $("askForm").requestSubmit();
  }
});

/* ---- 提问主流程 ---- */
function set_ask_busy(busy) {
  ai_busy = busy;
  const b = $("askSubmitBtn");
  if (!b) return;
  b.classList.toggle("is-stop", busy);
  b.setAttribute("aria-label", busy ? "停止生成" : "发送");
  b.title = busy ? "停止生成" : "发送";
  b.innerHTML = busy ? ico("stop") : ico("arrow-up");
  sync_ask_idle();
  if (typeof sync_scroll_btn === "function") requestAnimationFrame(() => sync_scroll_btn(false));
}

$("askSubmitBtn")?.addEventListener("click", e => {
  if (ai_busy) {
    e.preventDefault();
    if (typeof ai_abort_handler === "function") ai_abort_handler();
  }
});

$("askForm").onsubmit = async e => {
  e.preventDefault();
  if (ai_busy) return;
  const askEpoch = sessionEpoch;
  const myChatGen = chatStreamGen;
  if (pending_ai_files.some(f => f.loading)) {
    toast("文档正在解析中，请稍候 1~2 秒再发送");
    return;
  }
  let q = $("question").value.trim();
  const imgs = pending_ai_images.slice();
  const files = pending_ai_files.filter(f => f && f.text).slice();
  if (!q && !imgs.length && !files.length) return;
  if (!q && imgs.length) q = "请帮我精准识别这张图片内容：若是学科题目请还原题干并分步详细解答，若是校务通知或课表请梳理重点。";
  if (!q && files.length) q = "请帮我梳理并解读所附文档的核心内容（若包含习题请逐题详细解答）。";
  $("question").value = "";
  try { localStorage.removeItem(chat_draft_key_for()); } catch {}
  pending_ai_images = [];
  pending_ai_files = [];
  render_ask_attachments();
  auto_resize_question();

  if (window.innerWidth < 761) {
    set_ai_config_open(false);
  }

  const userMsgEl = create_message(q, "user");
  if (imgs.length && userMsgEl) {
    const bubble = userMsgEl.querySelector(".bubble");
    if (bubble) {
      const wrap = document.createElement("div");
      wrap.className = "msg-att-imgs";
      wrap.innerHTML = imgs.filter(src => typeof src === "string" && /^data:image\//i.test(src)).map(src => `<img src="${esc(src)}" alt="上传图片">`).join("");
      bubble.prepend(wrap);
    }
  }
  const filePrefix = files.length
    ? files.map(f => `【附带文档：${f.name}】\n${f.text}`).join("\n\n") + "\n\n"
    : "";
  const fullQuestion = filePrefix + q;

  const controller = new AbortController();
  let aborted = false;
  ai_user_scrolled_up = false;
  set_ask_busy(true);
  ai_abort_handler = () => {
    aborted = true;
    try { controller.abort(); } catch {}
  };

  const wrap = document.createElement("div");
  wrap.className = "bubble-wrap msg-ai is-generating";
  wrap.appendChild(create_msg_meta("ai"));

  const bubble = document.createElement("div");
  bubble.className = "bubble msg-ai";
  const want_thinking = $("aiThinking")?.checked !== false;
  const thinking_status_html = `<div class="ai-thinking-status"><span>${ico("ai-brand", "ico-xs")}${want_thinking ? "正在开启深度思考并检索校规库" : "正在检索校规库并生成回答"}</span><span class="pulse-dots"><i></i><i></i><i></i></span></div>`;
  bubble.innerHTML = thinking_status_html;
  wrap.appendChild(bubble);
  $("messages").appendChild(wrap);
  scroll_to_message_anchor(userMsgEl);

  let full_answer = "";
  let full_reasoning = "";
  let sources = [];
  let sources_label = "";
  let confidence = "";
  let ui_policy = null;
  let agent_trace = null;
  let grounding_info = null;
  let allow_write_actions = false;
  let allow_nav_actions = false;
  let follow_ups = [];
  let answer_docs = [];
  let doc_citations = {};
  let suggested_actions = [];
  let streamed_content = false;
  let delta_chunks = 0;
  let is_cached_hit = false;
  let retried = false;
  let finish_reason = "";
  let truncated_flag = false;
  let continued_times = 0;
  let cut_by_timeout = false;
  let soft_error = "";
  let meta_model = "";

  const paint_bubble = (is_streaming, custom_text) => {
    let html = "";
    const text_to_show = custom_text !== undefined ? custom_text : full_answer;
    // 深度思考仅在后端静默推理，前端不渲染 ai-reasoning 折叠框
    const display_text = strip_meta_talk(text_to_show).trim();
    if (display_text) {
      html += format_markdown_safe(display_text);
    } else if (is_streaming) {
      if (bubble.querySelector(".ai-thinking-status")) return;
      html += thinking_status_html;
    } else if (text_to_show.trim()) {
      html += format_markdown_safe(text_to_show.trim());
    }
    if (!html) {
      html = `<span class="muted">正在整理回答内容…</span>`;
    }
    bubble.innerHTML = html;
  };

  let paint_tick = 0;
  const render_streaming_bubble = (is_streaming = true) => {
    if (!is_streaming) {
      if (paint_tick) {
        cancelAnimationFrame(paint_tick);
        paint_tick = 0;
      }
      paint_bubble(false);
      return;
    }
    if (paint_tick) return;
    paint_tick = requestAnimationFrame(() => {
      paint_tick = 0;
      paint_bubble(true);
      sync_scroll_btn(true);
    });
  };

  const friendly_error = err => {
    const msg = String((err && err.message) || err || "未知错误");
    if (err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(msg)) {
      return "网络连接中断（请求未能到达服务器，或数据传输被中断）。请检查网络后重试；若反复出现，可尝试切换网络或暂时关闭“联网搜索”再试。";
    }
    return msg;
  };

  const run_ask = async (continue_from = "") => {
    const selSchool = typeof get_selected_school === "function" ? get_selected_school() : { n: "西安文理学院", d: "xawl.edu.cn" };
    const reqModel = $("aiModel")?.value || "deepseek-flash";
    const reqThink = $("aiThinking")?.checked !== false;
    const reqMode = reqModel === "deepseek-v4-pro" ? "deep" : (!reqThink ? "fast" : "auto");
    const payload = {
      question: fullQuestion,
      ...(imgs.length ? { images: imgs } : {}),
      model: reqModel,
      mode: reqMode,
      thinking: reqThink,
      reasoning_effort: $("aiEffort")?.value || "high",
      school_name: selSchool.n,
      school_domain: selSchool.d || "",
      ...(active_chat_session_id ? { session_id: active_chat_session_id } : {}),
      ...(continue_from ? { continue_from: continue_from.slice(-4000) } : {}),
      history: chat_history.slice(-13, -1).map(m => ({
        role: m.role === "学生" ? "user" : "assistant",
        content: String(m.content).slice(0, 2000)
      }))
    };

    const res = await fetch(api_base + "/ai/ask", {
      method: "POST",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {})
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      if (res.status === 401 && askEpoch === sessionEpoch) handle_session_expired();
      const err_json = await res.json().catch(() => ({}));
      throw new Error(err_json.detail || "请求失败（HTTP " + res.status + "）");
    }

    const content_type = (res.headers.get("content-type") || "").toLowerCase();

    if (content_type.includes("application/json")) {
      const d = await res.json();
      const text = String(d.answer || d.choices?.[0]?.message?.content || "").trim();
      const think = String(d.reasoning || d.choices?.[0]?.message?.reasoning_content || "").trim();
      full_answer = continue_from ? full_answer + text : text;
      full_reasoning = continue_from ? full_reasoning + think : think;
      sources = d.sources || sources;
      sources_label = d.sources_label || sources_label;
      if (full_answer) {
        render_streaming_bubble(false);
      }
    } else if (!res.body) {
      const text = await res.text();
      full_answer = continue_from ? full_answer + text : text;
      if (full_answer) render_streaming_bubble(false);
    } else {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let raw_fallback = "";
      const isProInitial = ($("aiModel")?.value || "") === "deepseek-v4-pro";
      const streamDeadline = Date.now() + 300000;
      let idle_ms = Number(window.XZ_AI_IDLE_MS) || (isProInitial ? 95000 : 45000);

      const process_line = line => {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) return;
        const data_str = trimmed.replace(/^data:\s*/, "").trim();
        if (data_str === "[DONE]") return;

        let parsed;
        try {
          parsed = JSON.parse(data_str);
        } catch {
          return;
        }

        if (parsed.error) {
          soft_error = String(parsed.error);
          return;
        }

        if (parsed.type === "status") {
          const label = bubble.querySelector(".ai-thinking-status span");
          if (label && parsed.label) label.textContent = String(parsed.label);
          return;
        }
        if (parsed.type === "meta") {
          if (parsed.model) meta_model = String(parsed.model);
          sources = parsed.sources || [];
          sources_label = parsed.sources_label || "";
          confidence = parsed.confidence || "";
          if (parsed.ui_policy && typeof parsed.ui_policy === "object") ui_policy = parsed.ui_policy;
          if (typeof parsed.allow_write_actions === "boolean") allow_write_actions = parsed.allow_write_actions;
          if (typeof parsed.allow_nav_actions === "boolean") allow_nav_actions = parsed.allow_nav_actions;
          if (parsed.cached === true) is_cached_hit = true;
          if (Array.isArray(parsed.followups)) follow_ups = parsed.followups;
          if (Array.isArray(parsed.knowledge_docs)) answer_docs = parsed.knowledge_docs;
          if (parsed.doc_citations && typeof parsed.doc_citations === "object") doc_citations = parsed.doc_citations;
          if (Array.isArray(parsed.suggested_actions)) suggested_actions = parsed.suggested_actions;
          return;
        }

        if (parsed.type === "ui_meta") {
          if (parsed.ui_policy && typeof parsed.ui_policy === "object") {
            ui_policy = { ...(ui_policy || {}), ...parsed.ui_policy };
          }
          if (typeof parsed.allow_write_actions === "boolean") allow_write_actions = parsed.allow_write_actions;
          if (Array.isArray(parsed.followups)) follow_ups = parsed.followups;
          return;
        }

        if (parsed.type === "truncated") {
          truncated_flag = true;
          return;
        }

        if (parsed.choices?.[0]?.finish_reason) {
          finish_reason = String(parsed.choices[0].finish_reason);
        }

        const delta_reason =
          parsed.choices?.[0]?.delta?.reasoning_content ??
          parsed.choices?.[0]?.delta?.reasoning ??
          parsed.choices?.[0]?.delta?.thinking ??
          parsed.choices?.[0]?.delta?.thinking_content ??
          parsed.reasoning ??
          "";
        let delta_content =
          parsed.choices?.[0]?.delta?.content ??
          parsed.choices?.[0]?.message?.content ??
          parsed.answer ??
          "";

        if (delta_reason) {
          full_reasoning += delta_reason;
          render_streaming_bubble(true);
        }

        if (delta_content) {
          if (continue_from && /智能生成服务暂时繁忙/.test(delta_content)) {
            return;
          }
          delta_chunks++;
          full_answer += delta_content;
          if (/<think>/i.test(full_answer)) {
            const closedRe = /<think>([\s\S]*?)<\/think>/gi;
            let matchedClosed = false;
            full_answer = full_answer.replace(closedRe, (_, inner) => {
              if (inner && inner.trim()) {
                full_reasoning += (full_reasoning ? "\n" : "") + inner.trim();
              }
              matchedClosed = true;
              return "";
            });
            const openIdx = full_answer.search(/<think>/i);
            if (openIdx !== -1) {
              const liveThink = full_answer.slice(openIdx + 7);
              const baseAns = full_answer.slice(0, openIdx);
              const liveReasonDisplay = full_reasoning + (liveThink.trim() ? (full_reasoning ? "\n" : "") + liveThink : "");
              if (liveReasonDisplay.trim()) {
                const prevR = full_reasoning;
                full_reasoning = liveReasonDisplay;
                paint_bubble(true, baseAns);
                full_reasoning = prevR;
                return;
              }
            } else if (matchedClosed) {
              render_streaming_bubble(true);
            }
          }
          if (full_answer.trim()) {
            streamed_content = true;
            if (!is_cached_hit) {
              render_streaming_bubble(true);
            }
          }
        }
      };

      const aborted_promise = new Promise((_, reject) => {
        const on_abort = () => {
          const e = new Error("aborted");
          e.name = "AbortError";
          reject(e);
        };
        if (controller.signal.aborted) on_abort();
        else controller.signal.addEventListener("abort", on_abort, { once: true });
      });
      aborted_promise.catch(() => {});

      while (true) {
        if (aborted) {
          try { await reader.cancel(); } catch {}
          break;
        }
        let idle_timer = null;
        const idle_promise = new Promise((_, reject) => {
          idle_timer = setTimeout(() => {
            const e = new Error("idle-timeout");
            e.name = "IdleTimeout";
            reject(e);
          }, Math.min(idle_ms, Math.max(0, streamDeadline - Date.now())));
        });
        let chunk;
        try {
          chunk = await Promise.race([reader.read(), aborted_promise, idle_promise]);
        } catch (read_err) {
          try { await reader.cancel(); } catch {}
          if (read_err && read_err.name === "IdleTimeout") {
            cut_by_timeout = true;
            break;
          }
          throw read_err;
        } finally {
          clearTimeout(idle_timer);
        }
        const { done, value } = chunk;
        if (done) break;
        const isProStream = meta_model === "deepseek-v4-pro" || ($("aiModel")?.value || "") === "deepseek-v4-pro";
        idle_ms = Number(window.XZ_AI_IDLE_MS) || (isProStream ? 105000 : 60000);
        const chunk_text = decoder.decode(value, { stream: true });
        raw_fallback += chunk_text;
        buffer += chunk_text;
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          process_line(line);
        }
      }
      if (aborted) {
        const stop_err = new Error("aborted");
        stop_err.name = "AbortError";
        throw stop_err;
      }
      const tailChunk = decoder.decode();
      if (tailChunk) { buffer += tailChunk; raw_fallback += tailChunk; }
      if (buffer.trim()) {
        process_line(buffer);
      }

      if (!full_answer.trim() && raw_fallback.trim().startsWith("{")) {
        try {
          const d = JSON.parse(raw_fallback.trim());
          const fbReason = d.reasoning || d.choices?.[0]?.message?.reasoning_content || d.choices?.[0]?.message?.reasoning || "";
          if (fbReason && !full_reasoning.trim()) full_reasoning = String(fbReason).trim();
          full_answer = String(d.answer || d.choices?.[0]?.message?.content || "").trim();
          sources = d.sources || sources;
          if (full_answer) render_streaming_bubble(false);
        } catch {}
      }
    }

    if (soft_error && !full_answer.trim()) throw new Error(soft_error);
    full_answer = clean_links(full_answer.trim(), sources);
  };

  const finalize = () => {
    if (!full_answer) {
      full_answer = "模型未返回有效内容，请尝试取消勾选“深度思考”或重新发送问题。";
      bubble.innerHTML = `<span class="muted">${esc(full_answer)}</span>`;
      const box = document.createElement("div");
      box.className = "bubble-tools";
      const again = document.createElement("button");
      again.type = "button";
      again.innerHTML = `${ico("refresh", "ico-xs")}重新生成`;
      again.onclick = () => {
        wrap.remove();
        $("question").value = q;
        $("askForm").requestSubmit();
      };
      box.appendChild(again);
      wrap.appendChild(box);
      return;
    }
    const uiMetaMatch = full_answer.match(/<!--\s*UI_META\s*([\s\S]*?)\s*(?:UI_META)?-->/);
    if (uiMetaMatch) {
      try {
        const parsedUi = JSON.parse(uiMetaMatch[1].trim());
        if (parsedUi && typeof parsedUi === "object") {
          ui_policy = {
            ...(ui_policy || {}),
            ...(typeof parsedUi.show_confidence === "boolean" ? { show_confidence: parsedUi.show_confidence } : {}),
            ...(typeof parsedUi.show_sources === "boolean" ? { show_sources: parsedUi.show_sources } : {}),
            ...(Array.isArray(parsedUi.followups) ? { show_followups: parsedUi.followups.length > 0 } : {})
          };
          if (Array.isArray(parsedUi.followups)) {
            follow_ups = parsedUi.followups.map(s => String(s || "").trim()).filter(Boolean).slice(0, 3);
          }
        }
      } catch {}
    }
    const clean_saved_answer = full_answer
      .replace(/<!--\s*UI_META[\s\S]*?(?:(?:UI_META)?-->|$)/g, "")
      .trim();
    const showConf = ui_policy ? ui_policy.show_confidence === true : Boolean(confidence);
    const showSrc = ui_policy ? ui_policy.show_sources === true : (has_links(sources) || (answer_docs && answer_docs.length > 0));
    const showFu = ui_policy ? (ui_policy.show_followups !== false && follow_ups.length > 0) : follow_ups.length > 0;

    if (askEpoch !== sessionEpoch || myChatGen !== chatStreamGen) return;
    render_streaming_bubble(false);
    chat_history.push({
      role: "校务指南 AI",
      content: clean_saved_answer,
      sources: showSrc ? (sources || []) : [],
      reasoning: full_reasoning.trim()
    });
    save_chat_to_local();
    const tools_el = add_tools(wrap, () => clean_saved_answer, q, { allowWrite: allow_write_actions, allowNav: allow_nav_actions, question: q, model: meta_model });
    add_ai_footer_meta(wrap, tools_el, {
      showConf,
      confidence,
      showSrc,
      sources,
      sources_label,
      answer_docs,
      doc_citations
    });
    window.render_ai_agent_actions?.(wrap, suggested_actions, q, clean_saved_answer);
    if (showFu) add_follow_ups(wrap, follow_ups);
    if (soft_error) {
      const note = document.createElement("div");
      note.className = "stopped-note";
      note.innerHTML = `${ico("alert", "ico-xs")}生成过程被中断，以上为已收到的内容`;
      bubble.appendChild(note);
    } else if ($("aiStatus") && $("aiStatus").textContent !== "在线") {
      $("aiStatus").textContent = "在线";
      $("aiStatus").classList.add("ready");
    }
    if (!ai_user_scrolled_up) {
      scroll_messages_to_bottom(true);
    } else {
      sync_scroll_btn(true);
    }
  };

  const ask_with_continuation = async () => {
    let continuing_note = null;
    await run_ask("");
    for (let i = 0; i < 2; i++) {
      if (aborted) break;
      const need_continue =
        !cut_by_timeout && (
          finish_reason === "length" ||
          truncated_flag
        );
      if (!need_continue) break;
      if (!full_answer.trim()) break;
      const length_before = full_answer.length;
      finish_reason = "";
      truncated_flag = false;
      continued_times++;
      if (!continuing_note) {
        continuing_note = document.createElement("div");
        continuing_note.className = "ai-continuing-note";
        continuing_note.textContent = "内容较长，正在接着写完…";
        bubble.appendChild(continuing_note);
      }
      await run_ask(full_answer);
      if (full_answer.length <= length_before + 5) break;
    }
    continuing_note?.remove();
    if (!aborted && full_answer.length > 40 && (is_cached_hit || delta_chunks <= 2)) {
      const total_len = full_answer.length;
      const step = Math.max(14, Math.min(36, Math.ceil(total_len / 28)));
      let pos = 0;
      await new Promise(resolve => {
        const tick = () => {
          if (aborted) return resolve();
          pos = Math.min(total_len, pos + step);
          paint_bubble(pos < total_len, full_answer.slice(0, pos));
          sync_scroll_btn(true);
          if (pos >= total_len) return resolve();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    }
  };

  const handle_stopped = () => {
    if (paint_tick) {
      cancelAnimationFrame(paint_tick);
      paint_tick = 0;
    }
    if (askEpoch !== sessionEpoch || myChatGen !== chatStreamGen) return;
    const partial = clean_links(full_answer.trim(), sources);
    if (!partial) {
      bubble.innerHTML = `<span class="muted">已停止生成</span>`;
      return;
    }
    full_answer = partial;
    render_streaming_bubble(false);
    const stop_note = document.createElement("div");
    stop_note.className = "stopped-note";
    stop_note.innerHTML = `${ico("stop", "ico-xs")}已停止生成，以上为已输出的部分内容`;
    bubble.appendChild(stop_note);
    chat_history.push({
      role: "校务指南 AI",
      content: full_answer + "\n\n（此回答由用户中途停止生成）",
      sources: sources || [],
      reasoning: full_reasoning.trim()
    });
    save_chat_to_local();
    const showConf = ui_policy ? ui_policy.show_confidence === true : false;
    const showSrc = ui_policy ? ui_policy.show_sources === true : false;
    const showFu = ui_policy ? (ui_policy.show_followups === true && follow_ups.length > 0) : false;
    const tools_el = add_tools(wrap, () => full_answer, q);
    add_ai_footer_meta(wrap, tools_el, {
      showConf,
      confidence,
      showSrc,
      sources,
      sources_label,
      answer_docs,
      doc_citations
    });
    if (showFu) add_follow_ups(wrap, follow_ups);
    toast("已停止生成，保留已输出内容");
  };

  try {
    await ask_with_continuation();
    if (askEpoch !== sessionEpoch || myChatGen !== chatStreamGen) return;
    if (aborted) {
      handle_stopped();
    } else if (cut_by_timeout && !full_answer.trim()) {
      bubble.innerHTML = `<span class="ai-err-inline">${ico("alert", "ico-xs")}服务器长时间没有返回内容，请稍后重试。</span>`;
    } else {
      finalize();
      if (cut_by_timeout && full_answer.trim()) {
        const cut_note = document.createElement("div");
        cut_note.className = "stopped-note";
        cut_note.innerHTML = `${ico("clock", "ico-xs")}网络响应超时，以上为已收到的内容`;
        bubble.appendChild(cut_note);
        toast("网络较慢，已保留已生成的内容");
      }
    }
  } catch (err) {
    if (askEpoch !== sessionEpoch || myChatGen !== chatStreamGen) return;
    const is_abort = err && (err.name === "AbortError" || /aborted|abort/i.test(String(err.message || "")));
    const is_network_err =
      err instanceof TypeError ||
      /failed to fetch|networkerror|load failed/i.test(String(err.message || ""));
    if (is_abort || aborted) {
      handle_stopped();
    } else if (is_network_err && !streamed_content && !retried) {
      retried = true;
      full_reasoning = "";
      full_answer = "";
      sources = [];
      sources_label = "";
      confidence = "";
      ui_policy = null;
      agent_trace = null;
      grounding_info = null;
      finish_reason = "";
      truncated_flag = false;
      cut_by_timeout = false;
      bubble.innerHTML = `<div class="ai-thinking-status"><span>${ico("refresh", "ico-xs")}网络波动，正在自动重试</span><span class="pulse-dots"><i></i><i></i><i></i></span></div>`;
      try {
        await ask_with_continuation();
        if (askEpoch !== sessionEpoch || myChatGen !== chatStreamGen) return;
        if (aborted) handle_stopped();
        else finalize();
      } catch (err2) {
        if (askEpoch !== sessionEpoch || myChatGen !== chatStreamGen) return;
        bubble.innerHTML = `<span class="ai-err-inline">${ico("alert", "ico-xs")}请求出错：${esc(friendly_error(err2))}</span>`;
      }
    } else {
      bubble.innerHTML = `<span class="ai-err-inline">${ico("alert", "ico-xs")}请求出错：${esc(friendly_error(err))}</span>`;
    }
  } finally {
    if (askEpoch !== sessionEpoch) return;
    wrap.classList.remove("is-generating");
    if (myChatGen === chatStreamGen) {
      ai_abort_handler = null;
      set_ask_busy(false);
    }
    sync_scroll_btn(true);
  }
};

$("aiThinking")?.addEventListener("change", () => {
  const effort = $("aiEffort");
  if (effort) effort.disabled = !$("aiThinking").checked;
});

async function load_users() {
  try {
    if (me?.role !== "admin") {
      toast("仅管理员可以管理用户");
      return;
    }
    let list = await api("/users");
    let q = ($("userSearch").value || "").toLowerCase();
    list = list.filter(u =>
      (u.username + u.display_name + u.role).toLowerCase().includes(q)
    );
    $("userList").innerHTML =
      list
        .map(
          u => `<div class="taskrow user-row is-tight" data-glass="2">
            <span class="tag">${u.role === "admin" ? "管理员" : "学生"}</span>
            <div class="tasktext">
              <b>${esc(u.display_name)}</b>
              <small>用户名：${esc(u.username)} · 注册：${date(u.created_at)}</small>
            </div>
            <div class="user-row-ops">
              <select data-role="${u.id}" data-xz-purpose="form" ${u.id === me.id ? "disabled" : ""}>
                <option value="student" ${u.role === "student" ? "selected" : ""}>学生</option>
                <option value="admin" ${u.role === "admin" ? "selected" : ""}>管理员</option>
              </select>
              <button type="button" class="outline" data-reset-pwd="${u.id}" data-uname="${esc(u.display_name)}">${ico("key", "ico-xs")}重置密码</button>
              ${
                u.id === me?.id
                  ? '<span class="muted user-self-tag">当前账号</span>'
                  : `<button class="danger" data-delete-user="${u.id}">删除用户</button>`
              }
            </div>
          </div>`
        )
        .join("") || '<p class="muted">暂无用户。</p>';

    if (typeof enhance_selects === "function") enhance_selects($("userList"));
    document.querySelectorAll("[data-role]").forEach(sel => {
      sel.onchange = async () => {
        try {
          await api("/users/" + sel.dataset.role, {
            method: "PATCH",
            body: JSON.stringify({ role: sel.value })
          });
          toast("角色已更新");
          load_users();
        } catch (e) {
          toast(e.message);
          load_users();
        }
      };
    });

    document.querySelectorAll("[data-reset-pwd]").forEach(b => {
      b.onclick = async () => {
        const id = Number(b.dataset.resetPwd);
        const name = b.dataset.uname || "该用户";
        const new_pwd = await ui_prompt(`请输入用户“${name}”的新密码（至少 8 位）：`, { title: "重置用户密码", placeholder: "输入至少 8 位新密码", type: "password", minLength: 8 });
        if (!new_pwd) return;
        if (new_pwd.length < 8) return toast("密码长度至少需要 8 位");
        try {
          await api("/users/" + id, {
            method: "PATCH",
            body: JSON.stringify({ reset_password: new_pwd })
          });
          toast(`已重置“${name}”的登录密码`);
        } catch (e) {
          toast(e.message);
        }
      };
    });

    document.querySelectorAll("[data-delete-user]").forEach(b => {
      b.onclick = async () => {
        const id = Number(b.dataset.deleteUser);
        if (id === Number(me.id)) return toast("不能删除当前登录的账号");
        const row = b.closest(".user-row"),
          name = row?.querySelector(".tasktext b")?.textContent || "该用户";
        if (!(await ui_confirm(`确定删除用户“${name}”吗？该用户的待办也会删除，此操作不可撤销。`, { title: "删除用户", danger: true })))
          return;
        b.disabled = true;
        try {
          const d = await api("/users/" + id, { method: "DELETE" });
          toast(d.message || "用户删除成功");
          await load_users();
          await load_stats();
        } catch (e) {
          toast(e.message);
          b.disabled = false;
        }
      };
    });
  } catch (e) {
    toast(e.message);
  }
}

async function load_stats() {
  try {
    if ($("aNotices") && ($("aNotices").textContent === "0" || !$("aNotices").textContent.trim())) $("aNotices").textContent = "—";
    if ($("aStudents") && ($("aStudents").textContent === "0" || !$("aStudents").textContent.trim())) $("aStudents").textContent = "—";
    if ($("aCompletion") && ($("aCompletion").textContent === "0%" || !$("aCompletion").textContent.trim())) $("aCompletion").textContent = "—";
    const s = (await api("/stats")) || {};
    apply_kb_count(s.knowledge_files, s.knowledge_chunks);

    const is_num = v => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
    const shown = (v, fallback = "—") => (is_num(v) ? String(Number(v)) : fallback);
    const num = (v, d = 0) => (is_num(v) ? Number(v) : d);

    const knowledge_files = num(s.knowledge_files, kb_total);
    const knowledge_chunks = num(s.knowledge_chunks);
    const student_count = num(s.student_count);
    const user_count = num(s.user_count, student_count);
    const task_count = num(s.task_count, num(s.pending_count) + num(s.completed_count));
    const pending_count = num(s.pending_count);
    const done_count = num(s.completed_count);
    const rate = is_num(s.completion_rate)
      ? Math.max(0, Math.min(100, Math.round(Number(s.completion_rate))))
      : task_count
      ? Math.round((done_count / task_count) * 100)
      : 0;
    const has_rate = is_num(s.completion_rate) || task_count > 0;

    $("aNotices").textContent = shown(s.notice_count);
    $("aStudents").textContent = shown(s.student_count);
    $("aCompletion").textContent = has_rate ? `${rate}%` : "—";

    const pct_of = n => (task_count ? Math.round((n / task_count) * 1000) / 10 : 0);

    $("statsDetails").innerHTML = `
      <div class="stat-dash">
        <div class="stat-ring-box">
          <div class="stat-ring">
            <svg viewBox="0 0 44 44" role="img" aria-label="任务完成率 ${has_rate ? rate + "%" : "暂无数据"}">
              <circle class="ring-track" cx="22" cy="22" r="18"/>
              ${has_rate ? `<circle class="ring-fill" cx="22" cy="22" r="18" pathLength="100" style="stroke-dasharray:${rate} 100"/>` : ""}
            </svg>
            <div class="ring-label"><b>${has_rate ? rate + "%" : "—"}</b><small>任务完成率</small></div>
          </div>
          <p class="stat-ring-note">已完成 ${done_count} 项 · 待处理 ${pending_count} 项</p>
        </div>

        <div class="stat-metrics">
          <div class="stat-metric">
            <span>账号总数</span>
            <b>${shown(s.user_count, String(user_count))}</b>
            <small>含学生 ${shown(s.student_count, String(student_count))} 人</small>
          </div>
          <div class="stat-metric">
            <span>任务总数</span>
            <b>${shown(s.task_count, String(task_count))}</b>
            <small>待处理 ${shown(s.pending_count, String(pending_count))} · 已完成 ${shown(s.completed_count, String(done_count))}</small>
          </div>
          <div class="stat-metric">
            <span>内置校规制度库</span>
            <b>${knowledge_files || "—"}</b>
            <small>${knowledge_chunks ? `含 ${knowledge_chunks} 节制度章节条款` : "学校规章制度与办事指南"}</small>
          </div>
        </div>
      </div>

      <div class="stat-bars">
        <div class="stat-bar-head"><span>任务构成</span><small>共 ${task_count} 项</small></div>
        <div class="stat-bar">
          <i class="bar-done" style="width:${pct_of(done_count)}%"></i>
          <i class="bar-open" style="width:${pct_of(pending_count)}%"></i>
        </div>
        <div class="stat-bar-legend">
          <span><i class="dot done"></i>已完成 ${done_count}</span>
          <span><i class="dot open"></i>待处理 ${pending_count}</span>
        </div>
      </div>`;
    window.load_gov_insights?.();
  } catch (e) {
    toast(e.message);
  }
}

$("userSearch")?.addEventListener("input", () => load_users());
$("reloadUsers")?.addEventListener("click", load_users);
$("reloadStats")?.addEventListener("click", load_stats);
/* ---- 列表按钮统一委托 ---- */
const LIST_ACTION_SEL = [
  "[data-star-notice]", "[data-add]", "[data-copy-notice]", "[data-ai-notice]",
  "[data-edit-notice]", "[data-delete-notice]",
  "[data-read-doc]", "[data-ask-doc]",
  "[data-edit-task]", "[data-del-task]"
].join(",");

const notice_by_id = id => notices.find(n => String(n.id) === String(id));
const task_by_id = id => tasks.find(t => String(t.id) === String(id));
const in_flight_task_deletes = new Set();

document.addEventListener("click", async e => {
  const target = e.target;
  const el = target && target.closest ? target.closest(LIST_ACTION_SEL) : null;
  if (!el) return;
  const d = el.dataset;

  if (d.starNotice !== undefined) {
    const id = Number(d.starNotice);
    if (starred_notice_ids.has(id)) {
      starred_notice_ids.delete(id);
      toast("已取消收藏");
    } else {
      starred_notice_ids.add(id);
      toast("已收藏并置顶该通知");
    }
    save_starred_notices();
    render_notices();
    return;
  }

  if (d.add !== undefined) {
    if (el.disabled) return;
    el.disabled = true;
    try {
      const res = await api("/tasks/from-notice/" + d.add, { method: "POST" });
      toast(res.message);
      tasks = await api("/tasks"); tasksFullLoaded = true;
      render_tasks();
      render_home();
      render_notices();
    } catch (err) {
      toast(err.message);
      el.disabled = false;
    }
    return;
  }

  if (d.copyNotice !== undefined) {
    const n = notice_by_id(d.copyNotice);
    if (!n) return;
    const text = `【${n.category}】${n.title}\n${n.body}\n适用对象：${n.audience}${n.deadline ? "\n截止日期：" + n.deadline : ""}`;
    const ok = await copy_text_safe(text);
    toast(ok ? "通知内容已复制到剪贴板" : "复制失败，请手动长按复制");
    return;
  }

  if (d.aiNotice !== undefined) {
    const n = notice_by_id(d.aiNotice);
    if (!n) return;
    go("ai");
    $("question").value = `请帮我解读以下校园通知，并梳理出【所需材料】、【分步办理流程】和【重要时间节点】：\n标题：《${n.title}》\n内容：${n.body}${n.deadline ? "\n截止日期：" + n.deadline : ""}`;
    auto_resize_question();
    $("askForm").requestSubmit();
    return;
  }

  if (d.editNotice !== undefined) {
    const n = notice_by_id(d.editNotice);
    if (!n) return;
    $("nEditId").value = String(n.id);
    $("dialogTitle").textContent = "编辑校园通知";
    $("submitNoticeBtn").textContent = "保存修改";
    $("nTitle").value = n.title || "";
    $("nCategory").value = n.category || "校园通知";
    if (typeof sync_xz_select === "function") sync_xz_select($("nCategory"));
    $("nAudience").value = n.audience || "全体学生";
    $("nDeadline").value = n.deadline || "";
    $("nBody").value = n.body || "";
    $("nTasksWrap")?.classList.add("hide");
    $("dialog").showModal();
    return;
  }

  if (d.deleteNotice !== undefined) {
    if (me?.role !== "admin") return toast("仅管理员可以删除通知");
    if (!(await ui_confirm("确定删除这条通知吗？相关待办也会一并删除，此操作不可撤销。", { title: "删除通知", danger: true }))) return;
    el.disabled = true;
    try {
      const res = await api("/notices/" + d.deleteNotice, { method: "DELETE" });
      if (starred_notice_ids.delete(Number(d.deleteNotice))) save_starred_notices();
      toast(res.message || "通知删除成功");
      await refresh();
    } catch (err) {
      toast(err.message);
      el.disabled = false;
    }
    return;
  }

  if (d.readDoc !== undefined) {
    open_doc_reader(d.readDoc);
    return;
  }

  if (d.askDoc !== undefined) {
    const title = d.askDoc;
    go("ai");
    $("question").value = `请根据《${title}》为我梳理该制度的核心适用对象、关键规定、所需材料表单以及红线注意事项。`;
    auto_resize_question();
    $("askForm").requestSubmit();
    return;
  }

  if (d.editTask !== undefined) {
    const t = task_by_id(d.editTask);
    if (!t) return;
    $("editTaskId").value = String(t.id);
    $("editTaskTitle").value = t.title;
    $("editTaskDue").value = t.due_date || "";
    $("editTaskDialog").showModal();
    $("editTaskTitle").focus();
    return;
  }

  if (d.delTask !== undefined) {
    const tid = String(d.delTask);
    if (el.disabled || in_flight_task_deletes.has(tid)) return;
    const t = task_by_id(d.delTask);
    in_flight_task_deletes.add(tid);
    el.disabled = true;
    try {
      if (!(await ui_confirm(`确定删除待办“${t?.title || "此事项"}”吗？`, { title: "删除待办", danger: true }))) return;
      await api("/tasks/" + tid, { method: "DELETE" });
      tasks = await api("/tasks"); tasksFullLoaded = true;
      render_tasks();
      render_home();
      render_notices();
      toast("待办已删除");
    } catch (err) {
      toast(err.message);
    } finally {
      in_flight_task_deletes.delete(tid);
      if (el.isConnected) el.disabled = false;
    }
  }
});

document.addEventListener("change", async e => {
  const target = e.target;
  const c = target && target.closest ? target.closest("[data-task]") : null;
  if (!c) return;
  try {
    await api("/tasks/" + c.dataset.task, {
      method: "PATCH",
      body: JSON.stringify({ status: c.checked ? "completed" : "pending" })
    });
    tasks = await api("/tasks"); tasksFullLoaded = true;
    render_tasks();
    render_home();
    render_notices();
  } catch (err) {
    toast(err.message);
    render_tasks();
  }
});

/* ---- 全国本科高校选择弹窗逻辑 ---- */
/* ===== T4：内置高校名录（约 44KB）移出首屏入口，打开高校选择弹窗时按需加载 app-schools.js ===== */
let PRESET_SCHOOLS = [];
let __schoolsLoadPromise = null;
function ensure_schools_data() {
  if (PRESET_SCHOOLS.length) return Promise.resolve(PRESET_SCHOOLS);
  if (__schoolsLoadPromise) return __schoolsLoadPromise;
  __schoolsLoadPromise = new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = lazy_asset_url("app-schools.js"); sc.async = true; sc.dataset.xzLazy = "schools";
    sc.onload = () => {
      const data = Array.isArray(window.__XZ_PRESET_SCHOOLS) ? window.__XZ_PRESET_SCHOOLS : [];
      if (data.length) { PRESET_SCHOOLS = data; resolve(PRESET_SCHOOLS); }
      else { __schoolsLoadPromise = null; reject(new Error("高校名录加载失败")); }
    };
    sc.onerror = () => { __schoolsLoadPromise = null; reject(new Error("高校名录加载失败")); };
    document.head.appendChild(sc);
  });
  return __schoolsLoadPromise;
}

function get_selected_school() {
  try {
    const raw = localStorage.getItem("xz_school_v1");
    if (raw) {
      const obj = JSON.parse(raw);
      if (obj && obj.n) return obj;
    }
  } catch {}
  return { n: "西安文理学院", d: "xawl.edu.cn" };
}

function sync_school_ui() {
  const s = get_selected_school();
  const lbl = $("aiSchoolLabel");
  if (lbl) lbl.textContent = s.n;
  const welcomeSub = document.querySelector(".welcome-bubble-head > p, .welcome-card > p");
  if (welcomeSub) {
    if (s.n === "西安文理学院") {
      welcomeSub.textContent = "基于学校正式规章制度与附件模板，为您梳理清晰的办事指南：";
    } else {
      welcomeSub.textContent = `当前已切换至【${s.n}】官网实时检索模式，优先依据该校官网公开文件为您解答：`;
    }
  }
}

function set_selected_school(n, d) {
  try {
    localStorage.setItem("xz_school_v1", JSON.stringify({ n, d: d || "" }));
  } catch {}
  sync_school_ui();
  $("schoolDialog")?.close();
  toast(`已切换检索高校：${n}`);
}

function render_school_list(kw = "") {
  const box = $("schoolList");
  const customBox = $("schoolCustomAction");
  if (!box) return;
  if (!PRESET_SCHOOLS.length) {
    box.innerHTML = '<div class="empty" style="padding:14px 0">正在加载高校名录…</div>';
    const tryRender = () => { if (PRESET_SCHOOLS.length) render_school_list(kw); };
    ensure_schools_data().then(tryRender).catch(() => {
      box.innerHTML = '<div class="empty" style="padding:14px 0">高校名录加载失败，请检查网络后重试，或直接输入校名使用联网检索</div>';
    });
    return;
  }
  const cur = get_selected_school();
  const q = String(kw || "").trim().toLowerCase();
  const matched = q
    ? PRESET_SCHOOLS.filter(s =>
        s.n.toLowerCase().includes(q) ||
        s.p.toLowerCase().includes(q) ||
        s.a.toLowerCase().includes(q) ||
        s.d.toLowerCase().includes(q)
      )
    : PRESET_SCHOOLS;

  box.innerHTML = matched.slice(0, 120).map(s => {
    const active = cur.n === s.n ? " active" : "";
    return `<button type="button" class="school-item${active}" data-sn="${esc(s.n)}" data-sd="${esc(s.d)}"><span>${esc(s.n)}</span><small>${esc(s.p)}${s.d ? ' · ' + esc(s.d) : ' · 自动匹配官网'}</small></button>`;
  }).join("") || '<div class="empty" style="padding:14px 0">未在内置名录中找到，可点击上方按钮直接使用该校名称检索官网</div>';

  box.querySelectorAll(".school-item").forEach(btn => {
    btn.onclick = () => set_selected_school(btn.dataset.sn, btn.dataset.sd);
  });

  if (customBox) {
    const exact = matched.some(s => s.n === kw.trim());
    if (kw.trim().length >= 2 && !exact) {
      customBox.classList.remove("hide");
      customBox.innerHTML = `<button type="button" id="useCustomSchoolBtn">🔍 直接使用「${esc(kw.trim())}」联网检索官网</button>`;
      $("useCustomSchoolBtn").onclick = () => set_selected_school(kw.trim(), "");
    } else {
      customBox.classList.add("hide");
      customBox.innerHTML = "";
    }
  }
}

$("aiSchoolBtn")?.addEventListener("click", () => {
  const inp = $("schoolSearchInput");
  if (inp) inp.value = "";
  render_school_list("");
  $("schoolDialog")?.showModal();
  setTimeout(() => inp?.focus(), 60);
});
$("closeSchoolDialog")?.addEventListener("click", () => $("schoolDialog")?.close());
$("schoolSearchInput")?.addEventListener("input", e => render_school_list(e.target.value));
sync_school_ui();

/* ---- 回答模式统一滑块（极速 / 智能 / 专家）+ 草稿防丢 ---- */
(function init_ai_preset_controls() {
  const seg = $("aiPresetSeg");
  const modelSel = $("aiModel");
  const effortSel = $("aiEffort");
  const thinkChk = $("aiThinking");
  const PRESETS = {
    fast: { model: "deepseek-flash", effort: "low", thinking: false },
    auto: { model: "deepseek-flash", effort: "high", thinking: true },
    deep: { model: "deepseek-v4-pro", effort: "max", thinking: true }
  };

  function sync_preset_btn(presetKey) {
    seg?.querySelectorAll(".ai-seg-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.preset === presetKey);
    });
  }

  window.sync_ai_preset_from_native = () => {
    if (!modelSel || !thinkChk) return;
    const key = modelSel.value === "deepseek-v4-pro" ? "deep" : (!thinkChk.checked ? "fast" : "auto");
    sync_preset_btn(key);
  };

  function apply_preset(key, persist = true) {
    const cfg = PRESETS[key] || PRESETS.auto;
    if (modelSel) { modelSel.value = cfg.model; modelSel.dispatchEvent(new Event("change", { bubbles: true })); }
    if (effortSel) { effortSel.value = cfg.effort; effortSel.dispatchEvent(new Event("change", { bubbles: true })); }
    if (thinkChk) { thinkChk.checked = !!cfg.thinking; thinkChk.dispatchEvent(new Event("change", { bubbles: true })); }
    sync_preset_btn(key);
    if (persist) {
      try { localStorage.setItem("xz_ai_preset_v1", key); } catch {}
    }
  }

  let savedPreset = "auto";
  try {
    const p = localStorage.getItem("xz_ai_preset_v1");
    if (p && PRESETS[p]) savedPreset = p;
  } catch {}
  apply_preset(savedPreset, false);

  seg?.querySelectorAll(".ai-seg-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const k = btn.dataset.preset || "auto";
      apply_preset(k, true);
    });
  });

  // 提问输入框未发送草稿自动保存（防切换/刷新丢失）
  const qBox = $("question");
  if (qBox) {
    const saveDraft = debounce(epoch => {
      if (epoch !== sessionEpoch) return;
      try {
        const v = qBox.value;
        if (v && v.trim()) localStorage.setItem(chat_draft_key_for(), v);
        else localStorage.removeItem(chat_draft_key_for());
      } catch {}
    }, 220);
    qBox.addEventListener("input", () => saveDraft(sessionEpoch));
  }
})();

/* ---- v50: 全站统一自定义弹窗 (ui_confirm / ui_prompt) 与下拉框 (enhance_selects) ---- */
function ui_confirm(message, opts = {}) {
  return new Promise(resolve => {
    const dlg = $("uiConfirmDialog");
    if (!dlg) return resolve(window.confirm(message));
    $("uiConfirmTitle").textContent = opts.title || "确认操作";
    $("uiConfirmSub").textContent = opts.sub || (opts.danger ? "此操作可能无法撤销，请确认" : "请确认是否继续");
    $("uiConfirmMsg").textContent = message || "";
    const okBtn = $("okUiConfirm");
    okBtn.textContent = opts.okText || (opts.danger ? "确认删除" : "确定");
    okBtn.className = opts.danger ? "danger" : "primary";
    const cancelBtn = $("cancelUiConfirm");
    if (cancelBtn) cancelBtn.textContent = opts.cancelText || "取消";

    let settled = false;
    const done = val => {
      if (settled) return;
      settled = true;
      dlg.close();
      resolve(val);
    };
    $("closeUiConfirm").onclick = () => done(false);
    $("cancelUiConfirm").onclick = () => done(false);
    okBtn.onclick = () => done(true);
    dlg.oncancel = () => done(false);
    dlg.showModal();
  });
}

function ui_prompt(message, opts = {}) {
  return new Promise(resolve => {
    const dlg = $("uiPromptDialog");
    const form = $("uiPromptForm");
    const inp = $("uiPromptInput");
    if (!dlg || !form || !inp) return resolve(window.prompt(message));

    $("uiPromptTitle").textContent = opts.title || "输入信息";
    $("uiPromptSub").textContent = opts.sub || "填写完成后点击确定";
    $("uiPromptMsg").textContent = message || "";
    inp.type = opts.type || "text";
    inp.placeholder = opts.placeholder || "请输入内容";
    inp.value = opts.defaultValue || "";
    if (opts.minLength) inp.minLength = opts.minLength;
    else inp.removeAttribute("minlength");

    let settled = false;
    const done = val => {
      if (settled) return;
      settled = true;
      dlg.close();
      resolve(val);
    };
    $("closeUiPrompt").onclick = () => done(null);
    $("cancelUiPrompt").onclick = () => done(null);
    dlg.oncancel = () => done(null);
    form.onsubmit = e => {
      e.preventDefault();
      done(inp.value);
    };
    dlg.showModal();
    setTimeout(() => inp.focus(), 60);
  });
}

function sync_xz_select(sel) {
  const wrap = sel._xzWrap;
  if (!wrap) return;
  const label = wrap.querySelector(".xz-select-val");
  const curOpt = sel.options[sel.selectedIndex] || sel.options[0];
  if (label && curOpt) label.textContent = curOpt.textContent;
  wrap.querySelectorAll(".xz-select-opt").forEach(btn => {
    const on = btn.dataset.val === sel.value;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
    const chk = btn.querySelector(".xz-select-check");
    if (chk) chk.style.visibility = on ? "visible" : "hidden";
  });
}

function close_xz_selects(except) {
  document.querySelectorAll(".xz-select.open").forEach(o => {
    if (except && o === except) return;
    o.classList.remove("open");
    o.querySelector(".xz-select-trigger")?.setAttribute("aria-expanded", "false");
  });
}

function enhance_selects(root = document, opts = {}) {
  if (!root) return;
  root.querySelectorAll("select:not(.hide):not(.xz-native-select-hidden)").forEach(sel => {
    const purpose = sel.dataset.xzPurpose === "filter" ? "filter" : "form";
    sel.classList.add("xz-native-select-hidden");
    const wrap = document.createElement("div");
    wrap.className = "xz-select" + (sel.closest(".twocol, form") ? " is-full" : "") + (purpose === "filter" ? " is-filter" : " is-form");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "xz-select-trigger";
    trigger.dataset.glass = purpose === "filter" ? "3" : "1";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.disabled = sel.disabled;
    trigger.innerHTML = `<span class="xz-select-val"></span><svg class="xz-select-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;

    const menu = document.createElement("div");
    menu.className = "xz-select-menu is-menu";
    menu.dataset.glass = "4";
    menu.setAttribute("role", "listbox");

    const rebuildOptions = () => {
      menu.innerHTML = [...sel.options].map(opt =>
        `<button type="button" class="xz-select-opt" role="option" data-val="${esc(opt.value)}"><span>${esc(opt.textContent)}</span><svg class="xz-select-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 9.5 17 19 7.5"/></svg></button>`
      ).join("");
      menu.querySelectorAll(".xz-select-opt").forEach(optBtn => {
        optBtn.onclick = e => {
          e.stopPropagation();
          sel.value = optBtn.dataset.val;
          sync_xz_select(sel);
          wrap.classList.remove("open");
          trigger.setAttribute("aria-expanded", "false");
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        };
      });
      sync_xz_select(sel);
    };

    trigger.onclick = e => {
      e.stopPropagation();
      trigger.disabled = sel.disabled;
      if (sel.disabled) return;
      const willOpen = !wrap.classList.contains("open");
      close_xz_selects(wrap);
      trigger.setAttribute("aria-expanded", "false");
      if (willOpen) {
        const rect = trigger.getBoundingClientRect();
        const hdrBottom = document.querySelector("main > header")?.getBoundingClientRect().bottom || 0;
        const tabbar = document.querySelector(".mobile-tabbar");
        const tabReserve = (tabbar && window.innerWidth <= 960 && !document.body.classList.contains("kb-open"))
          ? (tabbar.getBoundingClientRect().height || 64) + 16
          : 16;
        const above = Math.max(0, rect.top - hdrBottom - 10);
        const below = Math.max(0, window.innerHeight - rect.bottom - tabReserve);
        const up = below < 210 && above > below;
        wrap.classList.toggle("drop-up", up);
        const avail = up ? above : below;
        const maxH = avail >= 44 ? Math.min(270, avail) : avail;
        menu.style.setProperty("max-height", Math.max(0, Math.floor(maxH)) + "px", "important");
        wrap.classList.add("open");
        trigger.setAttribute("aria-expanded", "true");
      } else {
        wrap.classList.remove("open");
      }
    };

    wrap.appendChild(trigger);
    wrap.appendChild(menu);
    sel.parentNode.insertBefore(wrap, sel.nextSibling);
    sel._xzWrap = wrap;
    rebuildOptions();

    sel.addEventListener("change", () => sync_xz_select(sel));
    if (opts && opts.focus) trigger.focus();
  });
}

document.addEventListener("click", () => close_xz_selects());
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !document.querySelector("dialog[open]")) closeFloatingMenus();
});

enhance_selects(document);

// 监听快捷跳转（如首页点击待办卡片会直接改 taskFilter.value），定时或交互时自动同步
document.querySelectorAll("[data-goto-task]").forEach(b => {
  b.addEventListener("click", () => setTimeout(() => {
    const tf = $("taskFilter");
    if (tf) sync_xz_select(tf);
  }, 20));
});

/* ---- v56 / v1.155: 监听 AI 对话条数，开始聊天后自动收起热门提问条释放空间 ---- */
(function init_ai_has_chat_observer() {
  const msgBox = $("messages");
  if (!msgBox) return;
  const sync = () => {
    const hasUserOrAiMsg = msgBox.querySelectorAll(".bubble:not(.welcome-bubble)").length > 0;
    document.body.classList.toggle("ai-has-chat", hasUserOrAiMsg);
  };
  sync();
  new MutationObserver(sync).observe(msgBox, { childList: true });
})();

/* ---- v58: 移动端侧边栏遮罩点击关闭与层级同步 ---- */
/* 第四轮：侧栏角色随断点同步——>1000px 桌面固定导航（不套 L4/抽屉圆角），≤1000px 移动抽屉 L4 */
/* 第四轮：桌面登录左卡 ≥901px 标 L2，≤900px 移除（不套桌面材质到手机） */
(function sync_auth_hero_glass_role() {
  const hero = document.querySelector("#auth .hero");
  if (!hero) return;
  const apply = () => { if (window.innerWidth >= 901) hero.dataset.glass = "2"; else delete hero.dataset.glass; };
  apply();
  window.addEventListener("resize", apply, { passive: true });
})();

(function sync_sidebar_glass_role() {
  const sb = $("sidebar");
  if (!sb) return;
  const apply = () => {
    const drawer = window.innerWidth <= 1000;
    if (drawer) { sb.dataset.glass = "4"; sb.classList.add("lg-drawer"); }
    else { delete sb.dataset.glass; sb.classList.remove("lg-drawer"); }
  };
  apply();
  window.addEventListener("resize", apply, { passive: true });
})();

(function init_sidebar_backdrop() {
  const sb = $("sidebar");
  const bd = $("sidebarBackdrop");
  if (!sb) return;
  const syncOpen = () => {
    document.body.classList.toggle("sidebar-open", sb.classList.contains("open"));
  };
  new MutationObserver(syncOpen).observe(sb, { attributes: true, attributeFilter: ["class"] });
  bd?.addEventListener("click", () => {
    sb.classList.remove("open");
    syncOpen();
  });
})();

/* ---- v1.001: 电脑端侧边栏收起/展开切换与状态记忆 ---- */
(function init_desktop_sidebar_rail() {
  const KEY = "xz_sidebar_collapsed";
  const btn = $("desktopSidebarToggle");
  try {
    if (localStorage.getItem(KEY) === "1") {
      document.body.classList.add("sidebar-collapsed");
    }
  } catch {}
  btn?.addEventListener("click", () => {
    const collapsed = document.body.classList.toggle("sidebar-collapsed");
    try { localStorage.setItem(KEY, collapsed ? "1" : "0"); } catch {}
  });
})();

/* ---- v1.003 / 方案一恢复：电脑端收起/展开模型配置与热门提问记忆（默认展开、与移动端解耦） ---- */
(function init_desktop_ai_panel_toggle() {
  const KEY = "xz_desktop_ai_panel_collapsed";
  const btn = $("toggleAiConfig");
  const syncBtnState = () => {
    if (!btn) return;
    if (window.innerWidth >= 761) {
      const collapsed = document.body.classList.contains("ai-panel-collapsed");
      btn.classList.toggle("added", !collapsed);
      btn.setAttribute("aria-expanded", String(!collapsed));
      btn.title = collapsed ? "展开模式与热门提问" : "收起模式与热门提问";
    }
  };
  try {
    if (localStorage.getItem(KEY) === "1") {
      document.body.classList.add("ai-panel-collapsed");
    } else {
      document.body.classList.remove("ai-panel-collapsed");
    }
  } catch {
    document.body.classList.remove("ai-panel-collapsed");
  }
  const syncLayout = () => {
    if (innerWidth >= 761) return syncBtnState();
    const open = !!$("aiOptionsBar")?.classList.contains("open");
    btn?.classList.toggle("added",open);
    btn?.setAttribute("aria-expanded",String(open));
    if (btn) btn.title = "模式选项";
  };
  syncLayout();
  matchMedia("(min-width:761px)").addEventListener?.("change",syncLayout);
  const header = document.querySelector("main > header"), form = $("askForm"), group = $("aiHeaderGroup");
  const measure = () => {
    const style = document.documentElement.style;
    if (group) style.setProperty("--ai-tools-height", (getComputedStyle(group).position === "sticky" ? group.offsetHeight : 0)+"px");
    if (header?.offsetHeight) style.setProperty("--app-header-height",header.offsetHeight+"px");
    if (form?.offsetHeight && document.body.classList.contains("on-ai-page")) sync_scroll_btn(true);
    if (form?.offsetHeight) style.setProperty("--chat-reserve", Math.max(0,innerHeight-form.getBoundingClientRect().top+16)+"px");
  };
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(measure);
    [header,form,group].filter(Boolean).forEach(el => observer.observe(el));
  }
  window.visualViewport?.addEventListener("resize",measure);
  window.addEventListener("resize",measure);
  document.addEventListener("scroll", e => {
    if (!e.target.closest?.(".xz-select-menu,#chatSessionsPop")) closeFloatingMenus();
  },{capture:true, passive:true});
  const status = $("aiStatus"), small = $("aiMobileStatus");
  if (status && small) {
    const mirror = () => { small.textContent = status.textContent; small.className = status.className; };
    new MutationObserver(mirror).observe(status,{attributes:true,childList:true,subtree:true,characterData:true});
    mirror();
  }
  btn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (window.innerWidth >= 761) {
      const collapsed = document.body.classList.toggle("ai-panel-collapsed");
      try { localStorage.setItem(KEY, collapsed ? "1" : "0"); } catch {}
      syncBtnState();
      if (!collapsed) {
        requestAnimationFrame(() => window.sync_nav_sliders?.());
        setTimeout(() => window.sync_nav_sliders?.(), 80);
      }
    } else {
      set_ai_config_open(!$("aiOptionsBar")?.classList.contains("open"));
    }
  });
})();

/* ---- v1.007 / v1.107: 全站自定义液态玻璃日历组件 (替换所有静态与动态 <input type="date">) ---- */
(function init_custom_date_pickers() {
  const localTodayStr = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  };

  function enhanceDateInput(inp) {
    if (!inp || inp.dataset.xzDateDone) return;
    inp.dataset.xzDateDone = "1";
    inp.classList.add("xz-native-select-hidden");

    const wrap = document.createElement("div");
    wrap.className = "xz-date-wrap";
    const trig = document.createElement("button");
    trig.type = "button";
    trig.className = "xz-date-trigger";
    const pop = document.createElement("div");
    pop.className = "xz-cal-pop";

    const placeholderText = inp.dataset.placeholder || "选择日期（选填）";
    const noClear = inp.dataset.noClear === "1";

    let viewDate = inp.value ? new Date(inp.value + "T00:00:00") : new Date();
    if (Number.isNaN(viewDate.getTime())) viewDate = new Date();

    const syncText = () => {
      if (inp.value) {
        trig.classList.remove("is-empty");
        trig.innerHTML = `<span>${esc(inp.value)}</span><svg class="ico ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85"><rect x="3.5" y="4.5" width="17" height="16" rx="2.5"/><path d="M8 2.8v3.4M16 2.8v3.4M3.5 9.5h17"/></svg>`;
      } else {
        trig.classList.add("is-empty");
        trig.innerHTML = `<span>${esc(placeholderText)}</span><svg class="ico ico-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85"><rect x="3.5" y="4.5" width="17" height="16" rx="2.5"/><path d="M8 2.8v3.4M16 2.8v3.4M3.5 9.5h17"/></svg>`;
      }
    };

    const positionPop = () => {
      const hostRoot = inp.closest("dialog") || document.body;
      if (pop.parentNode !== hostRoot) hostRoot.appendChild(pop);
      pop.style.position = "fixed";
      pop.style.zIndex = "1100";
      pop.style.right = "auto";
      pop.style.bottom = "auto";
      pop.style.transform = "none";
      pop.style.left = "0px";
      pop.style.top = "0px";
      const tr = trig.getBoundingClientRect();
      const pr = pop.getBoundingClientRect();
      const vw = window.innerWidth || document.documentElement.clientWidth || 360;
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      const safeBottom = vw <= 1000 && hostRoot === document.body ? 82 : 14;
      const safeTop = hostRoot === document.body ? (document.querySelector("main > header")?.getBoundingClientRect().bottom || 0) + 10 : 12;
      pop.style.maxHeight = Math.max(70, vh - safeTop - safeBottom) + "px";
      pop.style.overflowY = "auto";
      const left = Math.max(12, Math.min(vw - pr.width - 12, tr.left));
      let top = tr.bottom + 6;
      if (top + pr.height > vh - safeBottom && tr.top - pr.height - 6 >= safeTop) {
        top = tr.top - pr.height - 6;
      } else if (top + pr.height > vh - safeBottom) {
        top = Math.max(safeTop, vh - pr.height - safeBottom);
      }
      pop.style.left = Math.round(left) + "px";
      pop.style.top = Math.round(top) + "px";
    };

    const triggerPopUpdate = () => {
      document.querySelectorAll(".xz-cal-pop.open").forEach(p => {
        p.classList.remove("open");
        if (p._ownerInp && !p._ownerInp.isConnected) p.remove();
      });
    };
    pop._ownerInp = inp;

    const closePop = () => {
      pop.classList.remove("open");
      if (wrap.isConnected && pop.parentNode !== wrap) wrap.appendChild(pop);
    };

    const renderCal = () => {
      const y = viewDate.getFullYear(), m = viewDate.getMonth();
      const firstDay = new Date(y, m, 1).getDay();
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const todayStr = localTodayStr();
      let cells = ["日", "一", "二", "三", "四", "五", "六"].map(w => `<div class="xz-cal-wd">${w}</div>`).join("");
      for (let i = 0; i < firstDay; i++) cells += `<div></div>`;
      for (let d = 1; d <= daysInMonth; d++) {
        const ds = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const cls = ["xz-cal-day", inp.value === ds ? "selected" : "", ds === todayStr ? "today" : ""].filter(Boolean).join(" ");
        cells += `<button type="button" class="${cls}" data-ds="${ds}">${d}</button>`;
      }
      pop.innerHTML = `
        <div class="xz-cal-head">
          <div class="xz-cal-nav-group">
            <button type="button" data-cal-prev-year title="上一年">«</button>
            <button type="button" data-cal-prev title="上一月">‹</button>
          </div>
          <span>${y} 年 ${m + 1} 月</span>
          <div class="xz-cal-nav-group">
            <button type="button" data-cal-next title="下一月">›</button>
            <button type="button" data-cal-next-year title="下一年">»</button>
          </div>
        </div>
        <div class="xz-cal-grid">${cells}</div>
        <div class="xz-cal-foot">
          ${noClear ? `<span></span>` : `<button type="button" data-cal-clear>清空</button>`}
          <button type="button" data-cal-today>今天</button>
        </div>`;

      pop.querySelector("[data-cal-prev-year]").onclick = e => { e.stopPropagation(); viewDate = new Date(y - 1, m, 1); renderCal(); };
      pop.querySelector("[data-cal-prev]").onclick = e => { e.stopPropagation(); viewDate = new Date(y, m - 1, 1); renderCal(); };
      pop.querySelector("[data-cal-next]").onclick = e => { e.stopPropagation(); viewDate = new Date(y, m + 1, 1); renderCal(); };
      pop.querySelector("[data-cal-next-year]").onclick = e => { e.stopPropagation(); viewDate = new Date(y + 1, m, 1); renderCal(); };
      const clrBtn = pop.querySelector("[data-cal-clear]");
      if (clrBtn) {
        clrBtn.onclick = e => { e.stopPropagation(); inp.value = ""; syncText(); closePop(); inp.dispatchEvent(new Event("change", { bubbles: true })); };
      }
      pop.querySelector("[data-cal-today]").onclick = e => { e.stopPropagation(); inp.value = todayStr; syncText(); closePop(); inp.dispatchEvent(new Event("change", { bubbles: true })); };
      pop.querySelectorAll("[data-ds]").forEach(b => {
        b.onclick = e => {
          e.stopPropagation();
          inp.value = b.dataset.ds;
          syncText();
          closePop();
          inp.dispatchEvent(new Event("change", { bubbles: true }));
        };
      });
    };

    trig.onclick = e => {
      e.stopPropagation();
      const willOpen = !pop.classList.contains("open");
      triggerPopUpdate();
      if (willOpen) {
        if (inp.value) {
          const parsed = new Date(inp.value + "T00:00:00");
          if (!Number.isNaN(parsed.getTime())) viewDate = parsed;
        }
        renderCal();
        pop.classList.add("open");
        positionPop();
      } else {
        closePop();
      }
    };

    pop.addEventListener("click", e => e.stopPropagation());
    inp.addEventListener("change", syncText);
    wrap.appendChild(trig);
    wrap.appendChild(pop);
    inp.parentNode.insertBefore(wrap, inp.nextSibling);
    syncText();
  }

  window.enhance_date_pickers = (root = document) => {
    document.querySelectorAll("body > .xz-cal-pop").forEach(p => {
      if (p._ownerInp && !p._ownerInp.isConnected) p.remove();
    });
    const scope = root && typeof root.querySelectorAll === "function" ? root : document;
    scope.querySelectorAll('input[type="date"]').forEach(enhanceDateInput);
  };

  window.enhance_date_pickers(document);

  let scanQueued = false;
  if (typeof MutationObserver === "function" && document.body) {
    new MutationObserver(() => {
      if (scanQueued) return;
      scanQueued = true;
      queueMicrotask(() => {
        scanQueued = false;
        window.enhance_date_pickers(document);
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  window.close_all_date_pickers = () => {
    document.querySelectorAll(".xz-cal-pop.open").forEach(p => p.classList.remove("open"));
  };
  document.addEventListener("click", window.close_all_date_pickers);
  window.addEventListener("resize", window.close_all_date_pickers, { passive: true });
  window.addEventListener("scroll", e => {
    if (e.target && e.target.closest && e.target.closest(".xz-cal-pop")) return;
    window.close_all_date_pickers();
  }, { passive: true });
})();

/* ---- v1.009: 移动端阅读器顶部纯符号按钮联动 ---- */
(function init_mobile_doc_top_actions() {
  $("copyDocTextBtnTop")?.addEventListener("click", () => $("copyDocTextBtn")?.click());
  $("askAiDocBtnTop")?.addEventListener("click", () => $("askAiDocBtn")?.click());
  const footUrl = $("docDialogUrl");
  const topUrl = $("docDialogUrlTop");
  if (footUrl && topUrl) {
    new MutationObserver(() => {
      topUrl.href = footUrl.href || "#";
      topUrl.classList.toggle("hide", footUrl.classList.contains("hide"));
    }).observe(footUrl, { attributes: true, attributeFilter: ["href", "class"] });
  }
})();

/* ---- v1.010: 手机端极简阅读器交互（Aa/⋯浮层、滚动标题同步、回到顶部） ---- */
(function init_mobile_doc_v1010() {
  const aaBtn = $("docMobileAaBtn");
  const moreBtn = $("docMobileMoreBtn");
  const aaPop = $("docMobileAaPop");
  const morePop = $("docMobileMorePop");

  const closePops = () => {
    aaPop?.classList.remove("open");
    morePop?.classList.remove("open");
  };

  aaBtn?.addEventListener("click", e => {
    e.stopPropagation();
    const willOpen = !aaPop?.classList.contains("open");
    closePops();
    if (willOpen) aaPop?.classList.add("open");
  });

  moreBtn?.addEventListener("click", e => {
    e.stopPropagation();
    const willOpen = !morePop?.classList.contains("open");
    closePops();
    if (willOpen) morePop?.classList.add("open");
  });

  document.addEventListener("click", closePops);
  $("docMobileClose")?.addEventListener("click", () => { closePops(); $("closeDocDialog")?.click(); });
  $("docMobileAiBtn")?.addEventListener("click", () => { closePops(); $("askAiDocBtn")?.click(); });
  $("docMobileOutlineBtn")?.addEventListener("click", () => { closePops(); $("docOutlineToggle")?.click(); });
  $("docMobileCopyBtn")?.addEventListener("click", () => { closePops(); $("copyDocTextBtn")?.click(); });

  document.querySelectorAll("[data-m-font]").forEach(b => {
    b.addEventListener("click", e => {
      e.stopPropagation();
      const target = document.querySelector(`.doc-font-group button[data-font="${b.dataset.mFont}"]`);
      target?.click();
    });
  });

  // 同步官网原文链接 & 标题/标签到滚动区顶部
  const footUrl = $("docDialogUrl");
  const mUrl = $("docMobileUrlBtn");
  if (footUrl && mUrl) {
    new MutationObserver(() => {
      mUrl.href = footUrl.href || "#";
      mUrl.classList.toggle("hide", footUrl.classList.contains("hide"));
    }).observe(footUrl, { attributes: true, attributeFilter: ["href", "class"] });
  }

  const syncHero = () => {
    const titleEl = $("docDialogTitle");
    const mTitle = $("docMobileHeroTitle");
    const mMeta = $("docMobileHeroMeta");
    const badges = document.querySelector("#docDialog .doc-dialog-badges");
    if (titleEl && mTitle) mTitle.textContent = titleEl.textContent || "";
    if (badges && mMeta) mMeta.innerHTML = badges.innerHTML;
  };
  const titleEl = $("docDialogTitle");
  if (titleEl) {
    new MutationObserver(syncHero).observe(titleEl, { childList: true, characterData: true, subtree: true });
  }

  // 回到顶部按钮
  const sc = $("docReaderScroll");
  const backTop = $("docBackTopBtn");
  if (sc && backTop) {
    sc.addEventListener("scroll", () => {
      backTop.classList.toggle("show", sc.scrollTop > 260);
    }, { passive: true });
    backTop.addEventListener("click", () => sc.scrollTo({ top: 0, behavior: "smooth" }));
  }
})();



// ==================== 超级课表模块（v1.036） ====================
const SCHED_TIMES = {
  winter: {
    label: "秋冬季作息",
    range: "10月1日 – 4月30日",
    rows: [
      { n: "预备", t: "07:50" },
      { n: "第一节", t: "08:00 – 08:50" },
      { n: "第二节", t: "09:00 – 09:50" },
      { n: "课间操", t: "09:50 – 10:10", br: true },
      { n: "第三节", t: "10:10 – 11:00" },
      { n: "第四节", t: "11:10 – 12:00" },
      { n: "午餐午休", t: "12:00 – 13:50", br: true },
      { n: "预备", t: "13:50", br: true },
      { n: "第五节", t: "14:00 – 14:50" },
      { n: "第六节", t: "15:00 – 15:50" },
      { n: "课间操", t: "15:50 – 16:10", br: true },
      { n: "第七节", t: "16:10 – 17:00" },
      { n: "第八节", t: "17:10 – 18:00" },
      { n: "晚餐", t: "18:00 – 19:00", br: true },
      { n: "第九节", t: "19:00 – 19:50" },
      { n: "第十节", t: "20:00 – 20:50" },
      { n: "熄灯", t: "22:00", br: true }
    ],
    periods: [
      { n: 1, s: "08:00", e: "08:50" }, { n: 2, s: "09:00", e: "09:50" },
      { n: 3, s: "10:10", e: "11:00" }, { n: 4, s: "11:10", e: "12:00" },
      { n: 5, s: "14:00", e: "14:50" }, { n: 6, s: "15:00", e: "15:50" },
      { n: 7, s: "16:10", e: "17:00" }, { n: 8, s: "17:10", e: "18:00" },
      { n: 9, s: "19:00", e: "19:50" }, { n: 10, s: "20:00", e: "20:50" }
    ]
  },
  summer: {
    label: "春夏季作息",
    range: "5月1日 – 9月30日",
    rows: [
      { n: "预备", t: "07:50" },
      { n: "第一节", t: "08:00 – 08:50" },
      { n: "第二节", t: "09:00 – 09:50" },
      { n: "课间操", t: "09:50 – 10:10", br: true },
      { n: "第三节", t: "10:10 – 11:00" },
      { n: "第四节", t: "11:10 – 12:00" },
      { n: "午餐午休", t: "12:00 – 14:20", br: true },
      { n: "预备", t: "14:20", br: true },
      { n: "第五节", t: "14:30 – 15:20" },
      { n: "第六节", t: "15:30 – 16:20" },
      { n: "课间操", t: "16:20 – 16:40", br: true },
      { n: "第七节", t: "16:40 – 17:30" },
      { n: "第八节", t: "17:40 – 18:30" },
      { n: "晚餐", t: "18:30 – 19:30", br: true },
      { n: "第九节", t: "19:30 – 20:20" },
      { n: "第十节", t: "20:30 – 21:20" },
      { n: "熄灯", t: "22:30", br: true }
    ],
    periods: [
      { n: 1, s: "08:00", e: "08:50" }, { n: 2, s: "09:00", e: "09:50" },
      { n: 3, s: "10:10", e: "11:00" }, { n: 4, s: "11:10", e: "12:00" },
      { n: 5, s: "14:30", e: "15:20" }, { n: 6, s: "15:30", e: "16:20" },
      { n: 7, s: "16:40", e: "17:30" }, { n: 8, s: "17:40", e: "18:30" },
      { n: 9, s: "19:30", e: "20:20" }, { n: 10, s: "20:30", e: "21:20" }
    ]
  }
};

const SCHED_TYPE_COLOR = {
  "理论": "var(--sc-theory, #2563eb)",
  "实验": "var(--sc-lab, #10b981)",
  "上机": "var(--sc-pc, #f59e0b)",
  "线上": "var(--sc-online, #06b6d4)",
  "体育": "var(--sc-sport, #ef4444)",
  "其他": "var(--sc-other, #7c3aed)"
};
const SCHED_DAY_NAMES = ["", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
const SCHED_DAY_SHORT = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const SCHED_BLOCKS = [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]];

const schedState = {
  startDate: "2026-08-31",
  totalWeeks: 18,
  courses: [],
  selectedWeek: 1,
  selectedDay: 1,
  mobTab: "today",
  editingIdx: -1,
  bound: false,
  saveTimer: null,
  syncAbortCtrl: null,
  dirty: false,
  lastMin: -1,
  isScrolling: false,
  scrollTimer: null
};

let schedSyncSeq = 0;

function reset_schedule_session() {
  ++schedSyncSeq;
  schedState.version = null;
  clearTimeout(schedState.saveTimer);
  clearTimeout(schedState.scrollTimer);
  schedState.syncAbortCtrl?.abort();
  Object.assign(schedState, {
    startDate: "2026-08-31", totalWeeks: 18, courses: [], selectedWeek: 1, selectedDay: 1,
    mobTab: "today", editingIdx: -1, saveTimer: null, syncAbortCtrl: null, dirty: false,
    lastMin: -1, isScrolling: false, scrollTimer: null
  });
}

function schedEsc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}
function schedPad(n) { return n < 10 ? "0" + n : "" + n; }
function schedToMin(t) {
  const parts = String(t || "0:0").split(":").map(Number);
  return (parts[0] || 0) * 60 + (parts[1] || 0);
}
function schedFmtDate(d) {
  return d.getFullYear() + "-" + schedPad(d.getMonth() + 1) + "-" + schedPad(d.getDate());
}
function schedFmtShort(d) { return (d.getMonth() + 1) + "月" + d.getDate() + "日"; }
function schedStartOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function schedAddDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function schedParseDate(str) {
  const s = String(str || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const dt = new Date(s + "T00:00:00");
    if (!Number.isNaN(dt.getTime())) {
      const p2 = n => String(n).padStart(2, "0");
      if (`${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}` === s) return dt;
    }
  }
  return new Date("2026-08-31T00:00:00");
}
function schedGetWeekNumber(date, startStr) {
  const s = schedStartOfDay(schedParseDate(startStr));
  const diff = Math.round((schedStartOfDay(date) - s) / 86400000);
  return diff < 0 ? 0 : Math.floor(diff / 7) + 1;
}
function schedGetDateOf(weekNo, dayOfWeek, startStr) {
  return schedAddDays(schedParseDate(startStr), (weekNo - 1) * 7 + (dayOfWeek - 1));
}
function schedGetSeason(date) {
  const m = date.getMonth() + 1;
  return (m >= 5 && m <= 9) ? "summer" : "winter";
}
function schedSeasonHtml(seasonKey, short) {
  const isW = seasonKey === "winter";
  const ico = isW ? "#i-snowflake" : "#i-sun";
  const txt = short ? (isW ? "秋冬季" : "春夏季") : SCHED_TIMES[seasonKey].label;
  return `<svg class="ico" aria-hidden="true"><use href="${ico}"/></svg><span>${txt}</span>`;
}
function schedParseWeeks(str) {
  const set = new Set();
  if (!str) return set;
  const maxW = Math.max(30, (typeof schedState !== "undefined" && Number(schedState?.totalWeeks)) || 18);
  const addRange = (a, b, stepPred) => {
    const lo = Math.max(1, Math.min(maxW, Number(a) || 0));
    const hi = Math.max(1, Math.min(maxW, Number(b) || 0));
    if (hi < lo) return;
    for (let w = lo; w <= hi; w++) if (!stepPred || stepPred(w)) set.add(w);
  };
  for (let p of String(str).split(/[,，、\s]+/)) {
    p = p.replace(/周$/g, "").trim();
    if (!p) continue;
    let m;
    if ((m = p.match(/^(\d+)\s*[-–~]\s*(\d+)\s*[（(]?\s*单\s*[）)]?$/))) {
      addRange(m[1], m[2], w => w % 2 === 1);
    } else if ((m = p.match(/^(\d+)\s*[-–~]\s*(\d+)\s*[（(]?\s*双\s*[）)]?$/))) {
      addRange(m[1], m[2], w => w % 2 === 0);
    } else if ((m = p.match(/^(\d+)\s*[-–~]\s*(\d+)$/))) {
      addRange(m[1], m[2]);
    } else if (/^\d+$/.test(p)) {
      const w = Number(p);
      if (w >= 1 && w <= maxW) set.add(w);
    }
  }
  return set;
}
function schedCacheKey() {
  return "xz_sched_v1_" + (me?.id || "guest");
}
function schedSetSyncLabel(text, saving) {
  const el = $("schedSyncBadge");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("is-saving", !!saving);
}
function schedPayload() {
  return { start_date:schedState.startDate, total_weeks:schedState.totalWeeks,
    courses:schedState.courses, base_updated_at:schedState.version ?? null };
}
function schedSaveLocal() {
  return xzStorage.setDurable(schedCacheKey(), JSON.stringify({ ...schedPayload(), dirty: schedState.dirty }));
}
function schedQueueSync() {
  ++schedSyncSeq;
  schedState.dirty = true;
  if (!schedSaveLocal()) toast("本地空间不足，课表同步前请勿关闭页面");
  clearTimeout(schedState.saveTimer);
  schedSetSyncLabel("正在同步…",true);
  schedState.saveTimer = setTimeout(syncSchedule,450);
}
async function syncSchedule() {
  schedState.saveTimer = null;
  if (!token || !schedState.dirty || schedState.syncAbortCtrl) return;
  if (schedState.version == null) return load_schedule();
  const seq = schedSyncSeq;
  const ctrl = schedState.syncAbortCtrl = new AbortController();
  try {
    const result = await api("/schedule",{method:"PUT",signal:ctrl.signal,body:JSON.stringify(schedPayload())});
    if (ctrl.signal.aborted) return;
    schedState.version = result.updated_at;
    if (seq === schedSyncSeq && result.count === schedState.courses.length) {
      schedState.dirty = false;
      schedSetSyncLabel("已同步云端",false);
    } else if (seq === schedSyncSeq) { schedSetSyncLabel("部分未同步",false); toast(`有 ${schedState.courses.length-result.count} 条课程未通过校验，已保留本地编辑`); }
    schedSaveLocal();
  } catch (err) {
    if (ctrl.signal.aborted) return;
    if (err.status === 409) {
      schedState.syncAbortCtrl = null;
      return load_schedule();
    }
    const msg = schedSaveLocal() ? "课表仅保存在本机，联网后重试" : "课表保存失败，请勿关闭页面";
    schedSetSyncLabel(msg,false);
    toast(msg);
  } finally {
    if (schedState.syncAbortCtrl === ctrl) {
      schedState.syncAbortCtrl = null;
      if (seq !== schedSyncSeq && !schedState.saveTimer) void syncSchedule();
    }
  }
}
window.addEventListener("online",()=>{ if (me && schedState.dirty) void load_schedule(); });
let scheduleLoadId = 0;
async function load_schedule() {
  bind_schedule_events();
  if (schedState.syncAbortCtrl) return;
  const id = ++scheduleLoadId, seq = schedSyncSeq;
  const stale = () => id !== scheduleLoadId || seq !== schedSyncSeq || schedState.syncAbortCtrl;
  function apply(d) {
    schedState.startDate = d.start_date || schedState.startDate;
    schedState.totalWeeks = Number(d.total_weeks) || 18;
    schedState.courses = d.courses;
  }
  try {
    const d = !schedState.dirty && JSON.parse(localStorage.getItem(schedCacheKey()) || "null");
    if (Array.isArray(d?.courses)) {
      apply(d);
      schedState.version = d.base_updated_at ?? null;
      schedState.dirty = !!d.dirty;
    }
  } catch {}
  try {
    const remote = await api("/schedule");
    if (stale() || !Array.isArray(remote?.courses)) return;
    const version = remote.updated_at || "";
    let conflict = false;
    if (schedState.dirty && (schedState.version ?? "") !== version) {
      const same = remote.start_date === schedState.startDate && remote.total_weeks === schedState.totalWeeks
        && JSON.stringify(remote.courses) === JSON.stringify(schedState.courses);
      if (same) schedState.dirty = false;
      else if (__inBootRevalidate) {
        schedSetSyncLabel("版本冲突，保留本机编辑", false);
        conflict = true;
      } else if (confirm("云端课表已变更。确定用本机课表覆盖云端吗？取消将保留两份，暂不同步。")) {
        schedState.version = version;
      } else if (confirm("改用云端课表并放弃本机未同步修改吗？取消将继续保留两份。")) {
        schedState.dirty = false;
      } else {
        schedSetSyncLabel("版本冲突，保留本机编辑",false);
        conflict = true;
      }
    }
    if (!conflict) schedState.version = version;
    if (schedState.dirty) { if (!conflict) schedQueueSync(); }
    else {
      apply(remote);
      schedSaveLocal();
      schedSetSyncLabel("已同步云端", false);
    }
  } catch {
    if (stale()) return;
    schedSetSyncLabel(schedState.dirty ? "本机修改待同步" : "离线缓存",false);
  }

  const now = new Date();
  const w = schedGetWeekNumber(now, schedState.startDate);
  schedState.selectedWeek = Math.max(1, Math.min(schedState.totalWeeks, w || 1));
  schedState.selectedDay = now.getDay() || 7;
  render_home_schedule_strip();
  if (cur_page === "schedule") render_schedule_all();
}

function schedCoursesOfDay(weekNo, day) {
  return schedState.courses
    .map((c, i) => ({ ...c, _idx: i }))
    .filter(c => Number(c.day) === day && schedParseWeeks(c.weeks).has(weekNo))
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

function schedBuildHeroHtml(now, dayCourses, weekNo, day, isToday) {
  const tagText = `第 ${weekNo} 周 · ${SCHED_DAY_NAMES[day]}`;
  const targetDate = schedGetDateOf(weekNo, day, schedState.startDate);
  const periods = SCHED_TIMES[schedGetSeason(targetDate)].periods;

  if (!dayCourses.length) {
    return {
      empty: true,
      html: `<div class="sched-hero-tag"><span class="dot"></span>${tagText}</div>
        <h3 class="sched-hero-title">${isToday ? "今天没有安排课程" : "这一天没有安排课程"}</h3>
        <div class="sched-hero-meta"><span><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg>${schedState.courses.length ? "适合自习、阅读或适当运动" : "点击“添加课程”录入你的课表"}</span></div>`
    };
  }

  if (!isToday) {
    const first = dayCourses[0];
    const s = periods.find(p => p.n === Number(first.start));
    const e = periods.find(p => p.n === Number(first.end));
    return {
      empty: false,
      html: `<div class="sched-hero-tag"><span class="dot"></span>${tagText}</div>
        <h3 class="sched-hero-title">${schedEsc(first.name)}</h3>
        <div class="sched-hero-meta">
          <span><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg>${schedEsc(first.teacher || "未填教师")}</span>
          <span><svg class="ico" aria-hidden="true"><use href="#i-map-pin"/></svg>${schedEsc(first.room || "未填地点")}</span>
        </div>
        <div class="sched-hero-count">
          <span class="unit">当日共 ${dayCourses.length} 门课程</span>
          ${s && e ? `<span class="sched-hero-endtime"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg>首节 ${s.s} – ${e.e}</span>` : ""}
        </div>`
    };
  }

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const items = [];
  for (const c of dayCourses) {
    const s = periods.find(p => p.n === Number(c.start));
    const e = periods.find(p => p.n === Number(c.end));
    if (s && e) items.push({ c, sMin: schedToMin(s.s), eMin: schedToMin(e.e), sText: s.s, eText: e.e });
  }
  items.sort((a, b) => a.sMin - b.sMin);
  let cur = null, next = null;
  for (const it of items) {
    if (nowMin >= it.sMin && nowMin < it.eMin) { cur = it; break; }
    if (nowMin < it.sMin && !next) next = it;
  }

  if (cur) {
    const pct = Math.min(100, Math.max(2, ((nowMin - cur.sMin) / (cur.eMin - cur.sMin)) * 100)).toFixed(1);
    return {
      empty: false,
      html: `<div class="sched-hero-tag"><span class="dot"></span>正在上课 · ${tagText}</div>
        <h3 class="sched-hero-title">${schedEsc(cur.c.name)}</h3>
        <div class="sched-hero-meta">
          <span><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg>${schedEsc(cur.c.teacher || "—")}</span>
          <span><svg class="ico" aria-hidden="true"><use href="#i-map-pin"/></svg>${schedEsc(cur.c.room || "—")}</span>
        </div>
        <div class="sched-hero-count">
          <span class="num">${cur.eMin - nowMin}</span>
          <span class="unit">分钟后下课</span>
          <span class="sched-hero-endtime"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg>${cur.eText} 下课</span>
        </div>
        <div class="sched-hero-progress"><i style="width:${pct}%"></i></div>`
    };
  }

  if (next) {
    return {
      empty: false,
      html: `<div class="sched-hero-tag"><span class="dot"></span>下一节 · ${tagText}</div>
        <h3 class="sched-hero-title">${schedEsc(next.c.name)}</h3>
        <div class="sched-hero-meta">
          <span><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg>${schedEsc(next.c.teacher || "—")}</span>
          <span><svg class="ico" aria-hidden="true"><use href="#i-map-pin"/></svg>${schedEsc(next.c.room || "—")}</span>
        </div>
        <div class="sched-hero-count">
          <span class="num">${next.sMin - nowMin}</span>
          <span class="unit">分钟后上课</span>
          <span class="sched-hero-endtime"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg>${next.sText} – ${next.eText}</span>
        </div>`
    };
  }

  return {
    empty: false,
    html: `<div class="sched-hero-tag"><span class="dot"></span>${tagText}</div>
      <h3 class="sched-hero-title">今日课程已全部结束</h3>
      <div class="sched-hero-meta"><span><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>今日共完成 ${items.length} 门课程，好好休息</span></div>`
  };
}

function schedBuildTimelineNodes(courses, now, weekNo, day, isToday) {
  if (!courses.length) {
    const emptyHint = !schedState.courses.length
      ? `<div class="sched-empty-actions">
           <button type="button" class="sched-btn-primary" data-empty-act="add"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg><span>添加第一门课</span></button>
           <button type="button" class="sched-btn-ghost" data-empty-act="img"><svg class="ico ico-star" aria-hidden="true"><use href="#i-ai-brand"/></svg><span>AI 导课表</span></button>
         </div>`
      : `<div style="font-size:12px;opacity:.8">可以去自习或点击上方“+”添加课程</div>`;
    return `<div class="sched-empty-box">
      <svg class="ico-big" aria-hidden="true"><use href="#i-calendar"/></svg>
      <div>${isToday ? "今天" : "这一天"}暂无课程安排</div>
      ${emptyHint}
    </div>`;
  }
  const periods = SCHED_TIMES[schedGetSeason(schedGetDateOf(weekNo, day, schedState.startDate))].periods;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let html = "";
  for (const c of courses) {
    const s = periods.find(p => p.n === Number(c.start));
    const e = periods.find(p => p.n === Number(c.end));
    if (!s || !e) continue;
    const sMin = schedToMin(s.s), eMin = schedToMin(e.e);
    let cls = "sched-lesson";
    if (isToday) {
      if (nowMin >= sMin && nowMin < eMin) cls += " active";
      else if (nowMin >= eMin) cls += " past";
    }
    const color = SCHED_TYPE_COLOR[c.type] || SCHED_TYPE_COLOR["理论"];
    html += `<div class="${cls} is-tight" data-glass="2" data-edit-idx="${c._idx}">
      <div class="sched-lesson-time"><span class="t">${s.s}</span><span class="p"><b>下课</b>${e.e}</span></div>
      <div class="sched-lesson-bar" data-type="${schedEsc(c.type || "理论")}" style="background:${color}"></div>
      <div class="sched-lesson-body">
        <div class="sched-lesson-name">${schedEsc(c.name)}<span class="sched-badge" data-type="${schedEsc(c.type || "理论")}" style="background:${color}">${schedEsc(c.type || "理论")}</span></div>
        <div class="sched-lesson-info">
          ${c.room ? `<span><svg class="ico" aria-hidden="true"><use href="#i-map-pin"/></svg>${schedEsc(c.room)}</span>` : ""}
          ${c.teacher ? `<span><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg>${schedEsc(c.teacher)}</span>` : ""}
          <span><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg>${schedEsc(c.weeks)} 周</span>
        </div>
      </div>
    </div>`;
  }
  return html;
}

function render_schedule_desktop(now) {
  const weekNo = schedState.selectedWeek;
  const day = schedState.selectedDay;
  const todayWeek = schedGetWeekNumber(now, schedState.startDate);
  const todayDay = now.getDay() || 7;
  const monday = schedGetDateOf(weekNo, 1, schedState.startDate);
  const sunday = schedGetDateOf(weekNo, 7, schedState.startDate);
  const season = schedGetSeason(schedAddDays(monday, 3));
  const periods = SCHED_TIMES[season].periods;

  const rng = $("schedDesktopRange");
  if (rng) rng.textContent = `第 ${weekNo} 周 · ${schedFmtShort(monday)} – ${schedFmtShort(sunday)}`;
  const sb = $("schedDesktopSeasonBadge");
  if (sb) {
    sb.className = "sched-season-badge" + (season === "winter" ? " is-winter" : "");
    sb.innerHTML = schedSeasonHtml(season, false);
  }

  // 桌面端周次胶囊条（与移动端统一视觉）
  const dwStrip = $("schedDeskWeekStrip");
  if (dwStrip) {
    let wh = "";
    for (let w = 1; w <= schedState.totalWeeks; w++) {
      wh += `<button type="button" class="sched-week-chip${w === weekNo ? " on" : ""}${w === todayWeek ? " cur" : ""}"${w === weekNo ? "" : ' data-glass="3"'} data-w="${w}">第${w}周</button>`;
    }
    dwStrip.innerHTML = wh;
  }

  // 桌面端日期胶囊条（带“今”角标）
  const ddStrip = $("schedDeskDateStrip");
  if (ddStrip) {
    let dh = "";
    for (let d = 1; d <= 7; d++) {
      const cd = schedGetDateOf(weekNo, d, schedState.startDate);
      const isT = weekNo === todayWeek && d === todayDay;
      dh += `<button type="button" class="sched-date-chip${d === day ? " on" : ""}${isT ? " today" : ""}"${d === day ? "" : ' data-glass="3"'} data-d="${d}">
        <span class="dw">${SCHED_DAY_SHORT[d]}</span>
        <span class="dd">${cd.getMonth() + 1}/${cd.getDate()}</span>
      </button>`;
    }
    ddStrip.innerHTML = dh;
  }

  // 左栏：原版黄金比例 Hero + 选中日课程时间轴
  const sideIsToday = weekNo === todayWeek && day === todayDay;
  const sideCourses = schedCoursesOfDay(weekNo, day);
  const heroObj = schedBuildHeroHtml(now, sideCourses, weekNo, day, sideIsToday);
  const heroEl = $("schedDesktopHero");
  if (heroEl) {
    heroEl.className = "sched-hero" + (heroObj.empty ? " empty" : "");
    heroEl.innerHTML = heroObj.html;
  }
  const tTitle = $("schedDesktopTodayTitle");
  if (tTitle) tTitle.textContent = sideIsToday ? "今日课程" : `${SCHED_DAY_NAMES[day]} 课程`;
  const tDate = $("schedDesktopTodayDate");
  if (tDate) tDate.textContent = `${schedFmtShort(schedGetDateOf(weekNo, day, schedState.startDate))} · 第 ${weekNo} 周`;
  const tl = $("schedDesktopTimeline");
  if (tl) tl.innerHTML = schedBuildTimelineNodes(sideCourses, now, weekNo, day, sideIsToday);

  // 右栏：7x5 周课表矩阵（点击表头同步左栏日期）
  const matrix = $("schedDesktopMatrix");
  if (matrix) {
    let html = `<div class="sched-m-head" style="display:flex;align-items:center;justify-content:center;cursor:default;">节次</div>`;
    for (let d = 1; d <= 7; d++) {
      const cd = schedGetDateOf(weekNo, d, schedState.startDate);
      const isT = weekNo === todayWeek && d === todayDay;
      html += `<div class="sched-m-head${isT ? " today" : ""}" data-desk-day="${d}">${SCHED_DAY_SHORT[d]}<small>${cd.getMonth() + 1}/${cd.getDate()}</small></div>`;
    }
    for (const pair of SCHED_BLOCKS) {
      const ps = periods.find(p => p.n === pair[0]);
      const pe = periods.find(p => p.n === pair[1]);
      html += `<div class="sched-m-period"><b>${pair[0]}-${pair[1]}</b><span>${ps ? ps.s : ""}</span><span>${pe ? pe.e : ""}</span></div>`;
      for (let d = 1; d <= 7; d++) {
        const isT = weekNo === todayWeek && d === todayDay;
        const matched = schedState.courses
          .map((c, i) => ({ ...c, _idx: i }))
          .filter(c => Number(c.day) === d && Number(c.start) >= pair[0] && Number(c.start) <= pair[1] && schedParseWeeks(c.weeks).has(weekNo));
        let cards = "";
        for (const c of matched) {
          const col = SCHED_TYPE_COLOR[c.type] || SCHED_TYPE_COLOR["理论"];
          cards += `<div class="sched-card-item" data-edit-idx="${c._idx}" data-type="${schedEsc(c.type || "理论")}" style="background:${col}">
            <div class="sc-n">${schedEsc(c.name)}${(c.end - c.start + 1) > 2 ? `<span class="sched-span-badge">${c.end - c.start + 1}节</span>` : ""}</div>
            <div class="sc-r">${schedEsc(c.room || c.teacher || "")}</div>
          </div>`;
        }
        html += `<div class="sched-m-cell${isT ? " today" : ""}" data-add-day="${d}" data-add-start="${pair[0]}" data-add-end="${pair[1]}">${cards}</div>`;
      }
    }
    matrix.innerHTML = html;
  }

  // 右栏：作息对照双卡
  render_timetable_cards($("schedDesktopInlineTimetable"), null, now);
}

function render_schedule_mobile(now) {
  const weekNo = schedState.selectedWeek;
  const day = schedState.selectedDay;
  const todayWeek = schedGetWeekNumber(now, schedState.startDate);
  const todayDay = now.getDay() || 7;
  const isToday = weekNo === todayWeek && day === todayDay;
  const targetDate = schedGetDateOf(weekNo, day, schedState.startDate);
  const season = schedGetSeason(targetDate);

  const mb = $("schedMobSeasonBadge");
  if (mb) {
    mb.className = "sched-season-badge" + (season === "winter" ? " is-winter" : "");
    mb.innerHTML = schedSeasonHtml(season, true);
  }

  // Week strip
  const wStrip = $("schedWeekStrip");
  if (wStrip) {
    let wh = "";
    for (let w = 1; w <= schedState.totalWeeks; w++) {
      wh += `<button type="button" class="sched-week-chip${w === weekNo ? " on" : ""}${w === todayWeek ? " cur" : ""}"${w === weekNo ? "" : ' data-glass="3"'} data-w="${w}">第${w}周</button>`;
    }
    wStrip.innerHTML = wh;
    const sel = wStrip.querySelector(".sched-week-chip.on");
    if (sel) {
      const targetLeft = sel.offsetLeft - (wStrip.clientWidth - sel.offsetWidth) / 2;
      wStrip.scrollLeft = Math.max(0, targetLeft);
    }
  }

  // Date strip
  const dStrip = $("schedDateStrip");
  if (dStrip) {
    let dh = "";
    for (let d = 1; d <= 7; d++) {
      const cd = schedGetDateOf(weekNo, d, schedState.startDate);
      const isT = weekNo === todayWeek && d === todayDay;
      dh += `<button type="button" class="sched-date-chip${d === day ? " on" : ""}${isT ? " today" : ""}"${d === day ? "" : ' data-glass="3"'} data-d="${d}">
        <span class="dw">${SCHED_DAY_SHORT[d]}</span>
        <span class="dd">${cd.getMonth() + 1}/${cd.getDate()}</span>
      </button>`;
    }
    dStrip.innerHTML = dh;
  }

  // Today tab
  const dayCourses = schedCoursesOfDay(weekNo, day);
  const heroObj = schedBuildHeroHtml(now, dayCourses, weekNo, day, isToday);
  const mobHero = $("schedMobHero");
  if (mobHero) {
    mobHero.className = "sched-hero" + (heroObj.empty ? " empty" : "");
    mobHero.innerHTML = heroObj.html;
  }
  const mDayLbl = $("schedMobDayLabel");
  if (mDayLbl) mDayLbl.textContent = isToday ? "今日课程" : `${SCHED_DAY_NAMES[day]} 课程`;
  const mDate = $("schedMobTodayDate");
  if (mDate) mDate.textContent = `${schedFmtShort(targetDate)} · ${SCHED_DAY_NAMES[day]}`;
  const mTl = $("schedMobTimeline");
  if (mTl) mTl.innerHTML = schedBuildTimelineNodes(dayCourses, now, weekNo, day, isToday);

  // Week grid tab
  const monday = schedGetDateOf(weekNo, 1, schedState.startDate);
  const sunday = schedGetDateOf(weekNo, 7, schedState.startDate);
  const wSeason = schedGetSeason(schedAddDays(monday, 3));
  const periods = SCHED_TIMES[wSeason].periods;
  const wTitle = $("schedMobWeekTitle");
  if (wTitle) wTitle.textContent = `第 ${weekNo} 周 · ${SCHED_TIMES[wSeason].label}`;
  const wRange = $("schedMobWeekRange");
  if (wRange) wRange.textContent = `${schedFmtShort(monday)} – ${schedFmtShort(sunday)}`;

  const wg = $("schedMobWeekGrid");
  if (wg) {
    let gh = `<div class="sched-m-head" style="display:flex;align-items:center;justify-content:center;">节次</div>`;
    for (let d = 1; d <= 7; d++) {
      const cd = schedGetDateOf(weekNo, d, schedState.startDate);
      const isT = weekNo === todayWeek && d === todayDay;
      gh += `<div class="sched-m-head${isT ? " today" : ""}" data-jump-day="${d}">${SCHED_DAY_SHORT[d]}<small>${cd.getMonth() + 1}/${cd.getDate()}</small></div>`;
    }
    for (const pair of SCHED_BLOCKS) {
      const ps = periods.find(p => p.n === pair[0]);
      const pe = periods.find(p => p.n === pair[1]);
      gh += `<div class="sched-m-period"><b>${pair[0]}-${pair[1]}</b><span>${ps ? ps.s : ""}</span><span>${pe ? pe.e : ""}</span></div>`;
      for (let d = 1; d <= 7; d++) {
        const isT = weekNo === todayWeek && d === todayDay;
        const matched = schedState.courses
          .map((c, i) => ({ ...c, _idx: i }))
          .filter(c => Number(c.day) === d && Number(c.start) >= pair[0] && Number(c.start) <= pair[1] && schedParseWeeks(c.weeks).has(weekNo));
        let cards = "";
        for (const c of matched) {
          const col = SCHED_TYPE_COLOR[c.type] || SCHED_TYPE_COLOR["理论"];
          cards += `<div class="sched-card-item" data-edit-idx="${c._idx}" data-type="${schedEsc(c.type || "理论")}" style="background:${col}">
            <div class="sc-n">${schedEsc(c.name)}${(c.end - c.start + 1) > 2 ? `<span class="sched-span-badge">${c.end - c.start + 1}节</span>` : ""}</div>
            <div class="sc-r">${schedEsc(c.room || "")}</div>
          </div>`;
        }
        gh += `<div class="sched-m-cell${isT ? " today" : ""}" data-add-day="${d}" data-add-start="${pair[0]}" data-add-end="${pair[1]}">${cards}</div>`;
      }
    }
    wg.innerHTML = gh;
  }

  // Timetable tab
  render_timetable_cards($("schedMobTimetableContainer"), $("schedMobSeasonTag"), now);
}

function render_timetable_cards(container, tagEl, now) {
  if (!container) return;
  const curSeason = schedGetSeason(now);
  const sch = SCHED_TIMES[curSeason];
  if (tagEl) tagEl.textContent = `当前生效：${sch.label}（${sch.range}）`;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let activePeriod = 0;
  for (const p of sch.periods) {
    if (nowMin >= schedToMin(p.s) && nowMin < schedToMin(p.e)) { activePeriod = p.n; break; }
  }
  const numMap = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10 };
  const makeCard = key => {
    const s = SCHED_TIMES[key];
    const isCur = key === curSeason;
    let rows = "";
    for (const r of s.rows) {
      let cls = "sched-tt-row" + (r.br ? " break" : "");
      const m = /^第([一二三四五六七八九十]+)节$/.exec(r.n);
      if (m && isCur && numMap[m[1]] === activePeriod) cls += " active";
      rows += `<div class="${cls}"><span class="n">${r.n}</span><span class="t">${r.t}</span></div>`;
    }
    return `<div class="sched-tt-card">
      <div class="sched-tt-head"><span>${s.label}</span><span class="tag${isCur ? " on" : ""}">${isCur ? "当前执行" : s.range}</span></div>
      ${rows}
    </div>`;
  };
  container.innerHTML = makeCard(curSeason) + makeCard(curSeason === "winter" ? "summer" : "winter");
}

function render_schedule_all() {
  const now = new Date();
  /* T1.5：首页只生成摘要条；课表页才渲染桌面/移动视图；管理视图仅在可见时重建 */
  if (cur_page === "home") {
    render_home_schedule_strip();
    __lazyDirty.homeStrip = false;
  } else {
    __lazyDirty.homeStrip = true;
  }
  if (cur_page !== "schedule") return;
  /* 只渲染当前布局断点可见的课表视图（CSS 断点 960px），另一视图标记待更新，跨断点时补渲染 */
  const mobileView = window.innerWidth <= 960;
  if (mobileView) { render_schedule_mobile(now); __lazyDirty.schedMob = false; __lazyDirty.schedDesk = true; }
  else { render_schedule_desktop(now); __lazyDirty.schedDesk = false; __lazyDirty.schedMob = true; }
  const manageVisible = !$("schedDeskViewManage")?.classList.contains("hide") || !$("schedMobViewManage")?.classList.contains("hide");
  if (manageVisible) render_schedule_manage();
}
(function bind_schedule_breakpoint() {
  let lastMobile = window.innerWidth <= 960;
  const syncView = () => {
    const nowMobile = window.innerWidth <= 960;
    if (nowMobile === lastMobile) return;
    lastMobile = nowMobile;
    if (cur_page === "schedule") render_schedule_all();
  };
  window.addEventListener("resize", syncView, { passive: true });
})();

function open_schedule_course_dlg(idx, prefill) {
  schedState.editingIdx = typeof idx === "number" ? idx : -1;
  const isEdit = schedState.editingIdx >= 0;
  $("schedCourseDlgTitle").textContent = isEdit ? "编辑课程" : "添加课程";
  $("btnSchedDeleteCourse").classList.toggle("hide", !isEdit);
  const c = isEdit ? schedState.courses[schedState.editingIdx] : {
    name: "",
    day: prefill?.day || schedState.selectedDay || 1,
    start: prefill?.start || 1,
    end: prefill?.end || 2,
    weeks: "1-" + schedState.totalWeeks,
    room: "",
    teacher: "",
    type: "理论"
  };
  $("scName").value = c.name || "";
  $("scDay").value = String(c.day || 1);
  $("scType").value = c.type || "理论";
  $("scStart").value = String(c.start || 1);
  $("scEnd").value = String(c.end || 2);
  ["scDay", "scType", "scStart", "scEnd"].forEach(id => { const el = $(id); if (el) sync_xz_select(el); });
  $("scWeeks").value = c.weeks || "1-" + schedState.totalWeeks;
  $("scRoom").value = c.room || "";
  $("scTeacher").value = c.teacher || "";
  $("schedEditToolsRow")?.classList.toggle("hide", !isEdit);
  render_sched_weeks_grid();
  $("scheduleCourseDialog")?.showModal();
}

function render_schedule_manage() {
  const sorted = schedState.courses
    .map((c, i) => ({ ...c, _idx: i }))
    .sort((a, b) => a.day - b.day || a.start - b.start);

  const listHtml = !sorted.length
    ? `<div class="sched-empty-note">还没有录入任何课程</div>`
    : `<div class="sched-manage-grid">` + sorted.map(c => {
        const col = SCHED_TYPE_COLOR[c.type] || SCHED_TYPE_COLOR["理论"];
        return `<div class="sched-clist-item">
          <div class="bar" style="background:${col}"></div>
          <div class="body" data-edit-idx="${c._idx}">
            <div class="n">${schedEsc(c.name)}</div>
            <div class="m">${SCHED_DAY_SHORT[c.day]} · 第${c.start}-${c.end}节 · ${schedEsc(c.weeks)}周 · ${schedEsc(c.room || "未填地点")}</div>
          </div>
          <button type="button" class="del" data-del-idx="${c._idx}" aria-label="删除"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg></button>
        </div>`;
      }).join("") + `</div>`;

  const html = `
    <div class="sched-manage-card sched-manage-banner">
      <div><b>课表设置与管理</b><small>修改后自动同步至云端</small></div>
      <button type="button" class="sched-btn-ghost" data-manage-act="back"><svg class="ico" aria-hidden="true"><use href="#i-chevron-left"/></svg><span>返回课表</span></button>
    </div>
    <div class="sched-sub-tools sched-sub-tools-single sched-sub-tools-flush">
      <button type="button" class="sched-sub-card is-accent" data-manage-act="ai-import">
        <svg class="ico ico-star" aria-hidden="true"><use href="#i-ai-brand"/></svg>
        <div><b>AI 导课表</b><small>支持 PDF、表格、截图或直接粘贴文本导入</small></div>
      </button>
    </div>

    <div class="sched-manage-card">
      <div class="sched-manage-card-head"><b>学期参数设置</b><small class="muted">修改后自动同步云端</small></div>
      <div class="sched-field-row">
        <div class="sched-field">
          <label>第 1 周周一日期</label>
          <input type="date" data-manage-start data-no-clear="1" data-placeholder="选择开学日期" value="${schedEsc(schedState.startDate)}">
        </div>
        <div class="sched-field">
          <label>学期总周数</label>
          <input type="number" min="1" max="30" data-manage-weeks value="${schedState.totalWeeks}">
        </div>
      </div>
    </div>

    <div class="sched-manage-card">
      <div class="sched-manage-card-head">
        <b>已录入课程（${sorted.length}）</b>
        <button type="button" class="sched-link-btn" data-manage-act="add"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg><span>添加课程</span></button>
      </div>
      ${listHtml}
    </div>

    <div class="sched-manage-card">
      <div class="sched-manage-card-head"><b>备份与数据管理</b></div>
      <div class="sched-dlg-actions" style="margin-top:0">
        <button type="button" class="sched-btn-ghost" style="flex:1" data-manage-act="export"><svg class="ico" aria-hidden="true"><use href="#i-download"/></svg><span>导出 JSON</span></button>
        <button type="button" class="sched-btn-ghost" style="flex:1" data-manage-act="import"><svg class="ico" aria-hidden="true"><use href="#i-upload"/></svg><span>导入 JSON</span></button>
      </div>
      <button type="button" class="sched-btn-danger" style="width:100%;margin-top:8px" data-manage-act="clear"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg><span>清空所有课程</span></button>
    </div>
  `;

  if ($("schedDeskManageHost")) {
    $("schedDeskManageHost").innerHTML = html;
    if (typeof window.enhance_date_pickers === "function") window.enhance_date_pickers($("schedDeskManageHost"));
  }
  if ($("schedMobManageHost")) {
    $("schedMobManageHost").innerHTML = html;
    if (typeof window.enhance_date_pickers === "function") window.enhance_date_pickers($("schedMobManageHost"));
  }
}

function render_setting_course_list() { render_schedule_manage(); }
function open_schedule_settings_dlg() {
  const isDeskManage = !$("schedDeskViewManage")?.classList.contains("hide");
  const isMobManage = !$("schedMobViewManage")?.classList.contains("hide");
  switch_desk_sched_tab(isDeskManage ? "matrix" : "manage");
  switch_mob_sched_tab(isMobManage ? "today" : "manage");
}

function switch_desk_sched_tab(t) {
  document.querySelectorAll(".sched-dseg-btn").forEach(x => x.classList.toggle("on", x.dataset.dtab === t));
  $("schedDeskViewMatrix")?.classList.toggle("hide", t !== "matrix");
  $("schedDeskViewTimetable")?.classList.toggle("hide", t !== "timetable");
  $("schedDeskViewManage")?.classList.toggle("hide", t !== "manage");
  $("schedOpenSettings")?.classList.toggle("is-active", t === "manage");
  $("schedDeskWeekStrip")?.classList.toggle("hide", t === "manage");
  $("schedDeskDateStrip")?.classList.toggle("hide", t === "manage");
  if (t === "manage") render_schedule_manage();
}

function switch_mob_sched_tab(t) {
  schedState.mobTab = t;
  document.querySelectorAll(".sched-seg-btn").forEach(b => b.classList.toggle("on", b.dataset.stab === t));
  $("schedMobViewToday")?.classList.toggle("hide", t !== "today");
  $("schedMobViewWeek")?.classList.toggle("hide", t !== "week");
  $("schedMobViewTimetable")?.classList.toggle("hide", t !== "timetable");
  $("schedMobViewManage")?.classList.toggle("hide", t !== "manage");
  $("schedMobSettings")?.classList.remove("is-ai");
  document.querySelector(".sched-m-sticky")?.classList.toggle("is-manage-mode", t === "manage");
  if (t === "manage") { render_schedule_manage(); window.scrollTo({ top: 0, behavior: "smooth" }); }
}

function bind_schedule_events() {
  if (schedState.bound) return;
  schedState.bound = true;

  const goToday = () => {
    const now = new Date();
    const w = schedGetWeekNumber(now, schedState.startDate);
    schedState.selectedWeek = Math.max(1, Math.min(schedState.totalWeeks, w || 1));
    schedState.selectedDay = now.getDay() || 7;
    render_schedule_all();
    toast("已回到当前周与今天");
  };
  $("schedDesktopToday")?.addEventListener("click", goToday);
  $("schedMobToday")?.addEventListener("click", () => {
    goToday();
    switch_mob_sched_tab("today");
  });

  $("schedDesktopAdd")?.addEventListener("click", () => open_schedule_course_dlg(-1));
  $("schedMobAdd")?.addEventListener("click", () => open_schedule_course_dlg(-1));
  $("schedOpenSettings")?.addEventListener("click", open_schedule_settings_dlg);
  $("schedMobSettings")?.addEventListener("click", open_schedule_settings_dlg);

    // 移动端周条 & 日期条 & 分段切换
  $("schedWeekStrip")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-w]");
    if (!btn) return;
    schedState.selectedWeek = Number(btn.dataset.w);
    render_schedule_all();
  });
  $("schedDateStrip")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-d]");
    if (!btn) return;
    schedState.selectedDay = Number(btn.dataset.d);
    render_schedule_all();
  });


  document.querySelectorAll(".sched-seg-btn").forEach(b => {
    b.addEventListener("click", () => switch_mob_sched_tab(b.dataset.stab));
  });

  // 点击课表卡片/格子事件委托
  $("schedulePage")?.addEventListener("click", e => {
    const deskDay = e.target.closest("[data-desk-day]");
    if (deskDay) {
      schedState.selectedDay = Number(deskDay.dataset.deskDay);
      render_schedule_all();
      return;
    }
    const jump = e.target.closest("[data-jump-day]");
    if (jump) {
      schedState.selectedDay = Number(jump.dataset.jumpDay);
      render_schedule_all();
      switch_mob_sched_tab("today");
      return;
    }
    const editEl = e.target.closest("[data-edit-idx]");
    if (editEl) {
      e.stopPropagation();
      open_schedule_course_dlg(Number(editEl.dataset.editIdx));
      return;
    }
    const addCell = e.target.closest("[data-add-day]");
    if (addCell) {
      open_schedule_course_dlg(-1, {
        day: Number(addCell.dataset.addDay),
        start: Number(addCell.dataset.addStart),
        end: Number(addCell.dataset.addEnd)
      });
    }
  });

  // 移动端单日视图左右滑切天
  const mobToday = $("schedMobViewToday");
  if (mobToday) {
    let sx = 0, sy = 0, st = 0;
    mobToday.addEventListener("touchstart", e => {
      if (e.touches.length !== 1) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
    }, { passive: true });
    mobToday.addEventListener("touchend", e => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Date.now() - st < 360 && Math.abs(dx) > 48 && Math.abs(dy) < 40) {
        if (dx < 0) {
          if (schedState.selectedDay < 7) schedState.selectedDay++;
          else if (schedState.selectedWeek < schedState.totalWeeks) { schedState.selectedWeek++; schedState.selectedDay = 1; }
        } else {
          if (schedState.selectedDay > 1) schedState.selectedDay--;
          else if (schedState.selectedWeek > 1) { schedState.selectedWeek--; schedState.selectedDay = 7; }
        }
        render_schedule_all();
      }
    }, { passive: true });
  }

  // 对话框关闭与提交
  $("closeSchedCourseDlg")?.addEventListener("click", () => $("scheduleCourseDialog")?.close());
  $("closeSchedTimetableDlg")?.addEventListener("click", () => $("scheduleTimetableDialog")?.close());

  $("schedCourseForm")?.addEventListener("submit", e => {
    e.preventDefault();
    const name = $("scName").value.trim();
    if (!name) { toast("请填写课程名称"); return; }
    const start = Number($("scStart").value);
    const end = Number($("scEnd").value);
    if (end < start) { toast("结束节次不能小于开始节次"); return; }
    const item = {
      name,
      day: Number($("scDay").value),
      start,
      end,
      weeks: $("scWeeks").value.trim() || ("1-" + schedState.totalWeeks),
      room: $("scRoom").value.trim(),
      teacher: $("scTeacher").value.trim(),
      type: $("scType").value
    };
    if (schedState.editingIdx >= 0) {
      schedState.courses[schedState.editingIdx] = item;
      toast("课程已更新");
    } else {
      schedState.courses.push(item);
      toast("课程已添加");
    }
    $("scheduleCourseDialog")?.close();
    schedQueueSync();
    render_schedule_all();
    render_setting_course_list();
  });

  $("btnSchedDeleteCourse")?.addEventListener("click", () => {
    if (schedState.editingIdx < 0) return;
    if (!confirm("确定删除这门课程吗？")) return;
    schedState.courses.splice(schedState.editingIdx, 1);
    $("scheduleCourseDialog")?.close();
    schedQueueSync();
    render_schedule_all();
    render_setting_course_list();
    toast("已删除课程");
  });

  // 滚动静默 + 分钟级实时刷新
  window.addEventListener("scroll", () => {
    schedState.isScrolling = true;
    clearTimeout(schedState.scrollTimer);
    schedState.scrollTimer = setTimeout(() => { schedState.isScrolling = false; }, 450);
  }, { passive: true });

  setInterval(() => {
    if (cur_page !== "schedule" || schedState.isScrolling) return;
    const now = new Date();
    const m = now.getHours() * 60 + now.getMinutes();
    if (m === schedState.lastMin) return;
    schedState.lastMin = m;
    render_schedule_all();
  }, 10000);
}


function format_sched_weeks_set(set) {
  const arr = [...set].filter(n => n >= 1 && n <= schedState.totalWeeks).sort((a, b) => a - b);
  if (!arr.length) return "";
  const ranges = [];
  let s = arr[0], p = arr[0];
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] === p + 1) p = arr[i];
    else { ranges.push(s === p ? `${s}` : `${s}-${p}`); s = p = arr[i]; }
  }
  ranges.push(s === p ? `${s}` : `${s}-${p}`);
  return ranges.join(",");
}

function render_sched_weeks_grid() {
  const grid = $("scWeeksGrid");
  if (!grid) return;
  const set = schedParseWeeks($("scWeeks")?.value || "");
  let html = "";
  for (let w = 1; w <= schedState.totalWeeks; w++) {
    html += `<button type="button" class="sched-wk-btn${set.has(w) ? " on" : ""}" data-wk="${w}">${w}</button>`;
  }
  grid.innerHTML = html;
}

function render_home_schedule_strip() {
  const strip = $("homeScheduleStrip");
  if (!strip) return;
  const now = new Date();
  const weekNo = schedGetWeekNumber(now, schedState.startDate);
  const day = now.getDay() || 7;
  if (!schedState.courses.length) {
    strip.classList.remove("hide");
    strip.innerHTML = `<div class="home-sched-left">
      <div class="home-sched-ico"><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg></div>
      <div class="home-sched-text"><b>超级课表已就绪</b><small>支持 AI 截图一键导课表、春夏季/秋冬季自动切换</small></div>
    </div><span class="home-sched-pill">去录入</span>`;
    return;
  }
  const effWeek = Math.max(1, Math.min(schedState.totalWeeks, weekNo || 1));
  const dayCourses = schedCoursesOfDay(effWeek, day);
  const periods = SCHED_TIMES[schedGetSeason(now)].periods;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let cur = null, next = null;
  for (const c of dayCourses) {
    const s = periods.find(p => p.n === Number(c.start));
    const e = periods.find(p => p.n === Number(c.end));
    if (!s || !e) continue;
    const sMin = schedToMin(s.s), eMin = schedToMin(e.e);
    if (nowMin >= sMin && nowMin < eMin) { cur = { c, s, e, eMin }; break; }
    if (nowMin < sMin && !next) next = { c, s, e, sMin };
  }
  strip.classList.remove("hide");
  if (cur) {
    strip.innerHTML = `<div class="home-sched-left">
      <div class="home-sched-ico"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg></div>
      <div class="home-sched-text"><b>正在上课：${schedEsc(cur.c.name)}</b><small>${schedEsc(cur.c.room || "未填教室")} · ${cur.s.s}–${cur.e.e}</small></div>
    </div><span class="home-sched-pill">余 ${cur.eMin - nowMin} 分钟</span>`;
  } else if (next) {
    strip.innerHTML = `<div class="home-sched-left">
      <div class="home-sched-ico"><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg></div>
      <div class="home-sched-text"><b>下一节：${schedEsc(next.c.name)}</b><small>${schedEsc(next.c.room || "未填教室")} · ${next.s.s} 上课</small></div>
    </div><span class="home-sched-pill">${next.sMin - nowMin} 分钟后</span>`;
  } else {
    strip.innerHTML = `<div class="home-sched-left">
      <div class="home-sched-ico"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg></div>
      <div class="home-sched-text"><b>今日课程已结束（第 ${effWeek} 周）</b><small>${dayCourses.length ? "今日共 " + dayCourses.length + " 门课" : "今日无课"} · 点击查看完整课表</small></div>
    </div><span class="home-sched-pill">看课表</span>`;
  }
}

async function compress_sched_image(file) {
  const slices = await compress_sched_image_slices(file);
  return slices[0];
}

async function compress_sched_image_slices(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = ev => {
      const img = new Image();
      img.onerror = () => reject(new Error("图片格式不支持"));
      img.onload = () => {
        const renderCrop = (sx, sy, sw, sh, maxDim, scaleUp = 1) => {
          let tw = Math.max(1, Math.round(sw * scaleUp));
          let th = Math.max(1, Math.round(sh * scaleUp));
          if (tw > maxDim || th > maxDim) {
            const ratio = Math.min(maxDim / tw, maxDim / th);
            tw = Math.max(1, Math.round(tw * ratio));
            th = Math.max(1, Math.round(th * ratio));
          }
          const canvas = document.createElement("canvas");
          canvas.width = tw;
          canvas.height = th;
          const ctx = canvas.getContext("2d");
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);
          return canvas.toDataURL("image/jpeg", 0.92);
        };
        const iw = img.width || 1, ih = img.height || 1;
        const maxSide = Math.max(iw, ih);
        // 低清压缩课表图（如微信/QQ 转发的 724×1024 竖图）：经真实 API 实测 2× 高清放大 + 上下重叠双切片可彻底消除假教室脑补
        if (maxSide < 1500 && ih / iw >= 1.15 && ih >= 600) {
          const sliceH = Math.round(ih * 0.55);
          const topSlice = renderCrop(0, 0, iw, sliceH, 2200, 2);
          const bottomSlice = renderCrop(0, ih - sliceH, iw, sliceH, 2200, 2);
          resolve([topSlice, bottomSlice]);
        } else if (ih / iw >= 1.32 && ih >= 900) {
          // 高清 A4 竖图 / 超长手机截图：保持原分辨率上下重叠双切片
          const sliceH = Math.round(ih * 0.56);
          const topSlice = renderCrop(0, 0, iw, sliceH, 2200, 1);
          const bottomSlice = renderCrop(0, ih - sliceH, iw, sliceH, 2200, 1);
          resolve([topSlice, bottomSlice]);
        } else {
          const scaleUp = maxSide < 1200 ? 1.8 : 1;
          resolve([renderCrop(0, 0, iw, ih, 2400, scaleUp)]);
        }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ===== T4：课表导入与交互扩展（约 50KB）移出首屏入口，首次进入课表页时按需加载 app-sched-ui.js ===== */
let __schedUiLoadPromise = null;
function ensure_sched_ui() {
  if (window.__xzSchedUiLoaded) return Promise.resolve();
  if (__schedUiLoadPromise) return __schedUiLoadPromise;
  __schedUiLoadPromise = new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = lazy_asset_url("app-sched-ui.js"); sc.async = true; sc.dataset.xzLazy = "sched-ui";
    sc.onload = () => { if (window.__xzSchedUiLoaded) resolve(); else { __schedUiLoadPromise = null; reject(new Error("课表导入模块加载失败")); } };
    sc.onerror = () => { __schedUiLoadPromise = null; reject(new Error("课表导入模块加载失败")); };
    document.head.appendChild(sc);
  });
  return __schedUiLoadPromise;
}
window.ensure_sched_ui = ensure_sched_ui;
/* 首页课表摘要条点击进入课表（原绑定在课表扩展模块内，首屏需可用因此上移） */
$("homeScheduleStrip")?.addEventListener("click", () => go("schedule"));
/* 文档提取入口 stub：AI 对话附件在模块未加载时先按需加载，加载后由真实函数覆盖 */
window.extract_pdf_for_schedule = (...a) => ensure_sched_ui().then(() => window.extract_pdf_for_schedule(...a));
window.extract_xlsx_for_schedule = (...a) => ensure_sched_ui().then(() => window.extract_xlsx_for_schedule(...a));
window.extract_docx_for_ai = (...a) => ensure_sched_ui().then(() => window.extract_docx_for_ai(...a));// ==================== v1.083 全站 GPU 液态玻璃胶囊滑动引擎 · 实现移交共享 slider.js ====================
(function init_sliding_glass_pills() {
  const setupAll = () => {
    const B = window.XZSlider.bind;
    B(document.querySelector(".mobile-tabbar"), ".tab-item", ".tab-item.active", "is-nav-glass");
    B(document.getElementById("sidebar"), ".nav", ".nav.active", "is-nav-glass");
    B(document.getElementById("toolboxTabs"), ".tb-tab", ".tb-tab.active", "is-blue");
    document.getElementById("toolboxTabs")?.addEventListener("click", e => {
      const btn = e.target.closest(".tb-tab[data-tb]");
      if (btn) go(btn.dataset.tb);
    });
    document.querySelectorAll(".ai-seg").forEach(el => B(el, ".ai-seg-btn", ".ai-seg-btn.active", "is-blue"));
    B(document.querySelector(".sched-m-seg"), ".sched-seg-btn", ".sched-seg-btn.on", "is-blue");
    document.querySelectorAll(".sched-d-seg").forEach(el => B(el, ".sched-dseg-btn", ".sched-dseg-btn.on", "is-blue"));
    B(document.querySelector(".authbox .tabs"), "button", "button.selected", "is-blue");
    document.querySelectorAll("#docDialog .doc-font-group, .doc-m-font-seg").forEach(el =>
      B(el, "button", "button.active", "is-blue")
    );
    B(document.querySelector(".cat-pills"), ".pill-btn", ".pill-btn.active", "is-blue");
    B(document.getElementById("knowledgePills"), ".pill-btn", ".pill-btn.active", "is-blue");
    B(document.getElementById("schedDeskDateStrip"), ".sched-date-chip", ".sched-date-chip.on", "is-blue");
    B(document.getElementById("schedDateStrip"), ".sched-date-chip", ".sched-date-chip.on", "is-blue");
    B(document.getElementById("schedDeskWeekStrip"), ".sched-week-chip", ".sched-week-chip.on", "is-blue");
    B(document.getElementById("schedWeekStrip"), ".sched-week-chip", ".sched-week-chip.on", "is-blue");
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setupAll);
  } else {
    setupAll();
  }
})();

/* ================================================================
   v1.114: 1) 移动端软键盘防顶起底栏（.kb-open 双路感知）
           2) 登录页深浅色切换同步（#authThemeToggle）
           3) 全局 Ctrl+K 玻璃聚合搜索（Spotlight）
   ================================================================ */
(function init_v114_ux_suite() {
  // 1. 移动端软键盘防顶起 6-Tab 底栏
  const isTextEditable = el => {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "TEXTAREA") return !el.readOnly && !el.disabled;
    if (tag === "INPUT") {
      const t = (el.type || "text").toLowerCase();
      return !["checkbox", "radio", "button", "submit", "reset", "file", "range", "color", "hidden"].includes(t) && !el.readOnly && !el.disabled;
    }
    return false;
  };

  let baseWinH = window.innerHeight || 0;
  let kbBlurTimer = 0;
  let hadViewportShrink = false;

  const setKbOpen = open => {
    const active = Boolean(open) && window.innerWidth <= 960;
    document.body.classList.toggle("kb-open", active);
  };

  const evaluateKeyboard = () => {
    if (window.innerWidth > 960) {
      hadViewportShrink = false;
      setKbOpen(false);
      return;
    }
    const ae = document.activeElement;
    const focused = isTextEditable(ae);
    const vvH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    if (vvH > baseWinH) baseWinH = vvH;
    const shrink = baseWinH - vvH;
    if (shrink >= 120) {
      hadViewportShrink = true;
      if (focused) {
        clearTimeout(kbBlurTimer);
        setKbOpen(true);
      }
    } else if (hadViewportShrink && shrink < 80) {
      // 用户按返回键收起软键盘但输入框仍保有焦点时，也立刻恢复底部导航栏
      hadViewportShrink = false;
      setKbOpen(false);
    } else if (!focused && shrink < 90) {
      setKbOpen(false);
    }
  };

  document.addEventListener("focusin", e => {
    if (window.innerWidth <= 960 && isTextEditable(e.target)) {
      clearTimeout(kbBlurTimer);
      setKbOpen(true);
    }
  }, true);

  document.addEventListener("focusout", () => {
    clearTimeout(kbBlurTimer);
    kbBlurTimer = setTimeout(() => {
      if (!isTextEditable(document.activeElement)) setKbOpen(false);
    }, 120);
  }, true);

  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", evaluateKeyboard, { passive: true });
  }
  window.addEventListener("orientationchange", () => {
    baseWinH = window.innerHeight || 0;
    setKbOpen(false);
  }, { passive: true });

  // 2. 登录页主题切换按钮与站内 #themeToggle 100% 同步
  $("authThemeToggle")?.addEventListener("click", () => {
    if (typeof handle_toggle_theme === "function") handle_toggle_theme();
    else $("themeToggle")?.click();
  });
  sync_theme_icon(document.documentElement.classList.contains("dark"));

  // 3. 全局 Ctrl+K 玻璃聚合搜索（Spotlight）
  const dlg = $("globalSearchDialog");
  const inp = $("globalSearchInput");
  const bodyEl = $("globalSearchBody");
  let spItems = [];
  let spActiveIdx = 0;
  let spReqSeq = 0;

  const ensureKbCatalogLoaded = async () => {
    if (Array.isArray(all_knowledge_docs_cache) && all_knowledge_docs_cache.length) return all_knowledge_docs_cache;
    if (Array.isArray(knowledge_docs) && knowledge_docs.length) return knowledge_docs;
    try {
      const res = await api("/knowledge");
      const docs = Array.isArray(res?.docs) ? res.docs : [];
      if (docs.length) all_knowledge_docs_cache = docs;
      return docs;
    } catch {
      return [];
    }
  };

  const paintSpotlightItems = items => {
    if (!bodyEl) return;
    spItems = items;
    spActiveIdx = 0;
    let lastGroup = "";
    bodyEl.innerHTML = items.map((it, idx) => {
      const grp = it.group !== lastGroup ? `<div class="spotlight-group">${esc(it.group)}</div>` : "";
      lastGroup = it.group;
      const modCls = it.mod ? ` mod-${it.mod}` : "";
      return `${grp}<button type="button" class="spotlight-item${idx === 0 ? " is-active" : ""}" data-sp-idx="${idx}">
        <span class="spotlight-ico${modCls}">${ico(it.icon)}</span>
        <span class="spotlight-text"><b>${esc(it.title)}</b><small>${esc(it.sub || "")}</small></span>
        <span class="spotlight-go">↵</span>
      </button>`;
    }).join("");
  };

  const renderSpotlight = async rawQ => {
    if (!bodyEl) return;
    const reqSeq = ++spReqSeq;
    /* T2c：摘要模式下 Ctrl+K 搜索前按需补齐完整通知与待办 */
    if (typeof window.ensure_summary_lists === "function") { try { await window.ensure_summary_lists(); } catch {} }
    if (rawQ && typeof window.ensure_campus_tools === "function") { try { await window.ensure_campus_tools(); } catch {} }
    if (reqSeq !== spReqSeq) return;
    const q = String(rawQ || "").trim();
    const ql = q.toLowerCase();
    const buildItems = kbList => {
      const items = [];
      if (!q) {
        items.push(
          { group: "快捷入口", mod: "ai", icon: "ai-brand", title: "咨询校务指南 AI", sub: "服务全国高校 · 校规问答、课表查询与办事指南", run: () => { go("ai"); setTimeout(() => $("question")?.focus(), 120); } },
          { group: "快捷入口", mod: "schedule", icon: "calendar", title: "打开超级课表", sub: "查看本周课程与 AI 导课表工作台", run: () => go("schedule") },
          { group: "快捷入口", mod: "knowledge", icon: "book", title: "浏览校规制度库", sub: `查阅 ${kb_total_text()} 份规章制度与校园服务指南`, run: () => go("knowledge") },
          { group: "快捷入口", mod: "notices", icon: "bell", title: "查看校园通知公告", sub: "最新教务与学工通知动态", run: () => go("notices") },
          { group: "快捷入口", mod: "tasks", icon: "check-square", title: "管理我的待办", sub: "查看未完成事项与进度", run: () => go("tasks") },
          { group: "效率工具", mod: "ai", icon: "sparkles", title: "群通知与截图一键拆解", sub: "粘贴班级群消息或上传聊天截图，自动生成待办与考试日程", run: () => window.open_notice_parser?.() },
          { group: "效率工具", mod: "notices", icon: "award", title: "奖助学金与评优资格自查", sub: "核对国家奖学金、励志奖学金、助学金与学位授予条件", run: () => window.open_eligibility_dialog?.() },
          { group: "效率工具", mod: "home", icon: "clipboard", title: "校园办事向导与文书生成", sub: "材料清单核对、流程指引与一键导出 Word 申请表", run: () => window.open_guide_wizard?.() },
          { group: "效率工具", mod: "knowledge", icon: "gauge", title: "学业绩点 (GPA) 计算", sub: "计算平均学分绩点与加权平均分，核对学士学位要求", run: () => window.open_gpa_calc?.() },
          { group: "效率工具", mod: "schedule", icon: "clock", title: "超级课表助手（倒计时 · 空档 · 导出日历）", sub: "考试倒计时、本周空闲时段与 .ics 手机日历导出", run: () => window.open_sched_tools?.("exams") }
        );
        return { items, seenDocTitles: new Set() };
      }
      const guideHits = (Array.isArray(window.CAMPUS_GUIDES) ? window.CAMPUS_GUIDES : []).filter(g => {
        const hay = `${g.name || ""} ${g.dept || ""} ${g.docTitle || ""} ${g.docFormTitle || ""} ${(g.materials || []).join(" ")}`.toLowerCase();
        return hay.includes(ql);
      });
      guideHits.slice(0, 3).forEach(g => {
        items.push({
          group: "办事向导与文书生成",
          mod: "guide",
          icon: "clipboard",
          title: `办事向导：${g.name}`,
          sub: `${g.dept} · 勾选材料清单并导出《${g.docFormTitle}》`,
          run: () => window.open_guide_wizard?.(g.id)
        });
      });

      const seenDocTitles = new Set();
      const pushKbDoc = d => {
        if (!d || !d.title || seenDocTitles.has(d.title)) return;
        seenDocTitles.add(d.title);
        items.push({
          group: "校规制度原文",
          mod: "knowledge",
          icon: "book",
          title: d.title,
          sub: `${d.dept || "学校部门"} · ${d.category || "规章制度"}`,
          run: () => open_doc_reader(d.title)
        });
      };
      (Array.isArray(kbList) ? kbList : []).filter(d => {
        const hay = `${d.title || ""} ${d.dept || ""} ${d.category || ""} ${d.preview || ""}`.toLowerCase();
        return hay.includes(ql);
      }).slice(0, 6).forEach(pushKbDoc);
      guideHits.forEach(g => {
        if (seenDocTitles.size >= 6 || !g.docTitle) return;
        const found = (Array.isArray(kbList) ? kbList : []).find(d => d.title === g.docTitle) || { title: g.docTitle, dept: g.dept, category: "核心校规依据" };
        pushKbDoc(found);
      });

      (Array.isArray(notices) ? notices : []).filter(n =>
        `${n.title || ""} ${n.body || ""} ${n.category || ""}`.toLowerCase().includes(ql)
      ).slice(0, 4).forEach(n => {
        items.push({
          group: "校园通知公告",
          mod: "notices",
          icon: "bell",
          title: n.title,
          sub: `${n.category || "通知"}${n.deadline ? " · 截止 " + n.deadline : ""}`,
          run: () => {
            go("notices");
            const ns = $("search");
            if (ns) {
              ns.value = q;
              ns.dispatchEvent(new Event("input"));
            }
          }
        });
      });

      (Array.isArray(schedState?.courses) ? schedState.courses : []).filter(c =>
        `${c.name || ""} ${c.room || ""} ${c.teacher || ""}`.toLowerCase().includes(ql)
      ).slice(0, 4).forEach(c => {
        items.push({
          group: "超级课表",
          mod: "schedule",
          icon: "calendar",
          title: c.name,
          sub: `${SCHED_DAY_SHORT[c.day] || ""} 第${c.start}-${c.end}节 · ${c.weeks || ""}周${c.room ? " · " + c.room : ""}`,
          run: () => go("schedule")
        });
      });

      (Array.isArray(tasks) ? tasks : []).filter(t =>
        String(t.title || "").toLowerCase().includes(ql)
      ).slice(0, 4).forEach(t => {
        items.push({
          group: "我的待办",
          mod: "tasks",
          icon: "check-square",
          title: t.title,
          sub: `${t.status === "completed" ? "已完成" : "待处理"}${t.due_date ? " · 截止 " + t.due_date : ""}`,
          run: () => go("tasks")
        });
      });

      items.push({
        group: "校务指南 AI",
        mod: "ai",
        icon: "ai-brand",
        title: `直接问 AI：「${q}」`,
        sub: "结合学校规章制度提供解答与办事指引",
        run: () => {
          go("ai");
          const qEl = $("question");
          if (qEl) {
            qEl.value = q;
            if (typeof auto_resize_question === "function") auto_resize_question();
            $("askForm")?.requestSubmit();
          }
        }
      });
      return { items, seenDocTitles };
    };

    // 1. 立即同步渲染本地命中结果（0ms 响应，绝不卡死在默认菜单）
    const cachedKb = (Array.isArray(all_knowledge_docs_cache) && all_knowledge_docs_cache.length)
      ? all_knowledge_docs_cache
      : (Array.isArray(knowledge_docs) ? knowledge_docs : []);
    const first = buildItems(cachedKb);
    paintSpotlightItems(first.items);

    if (!q) return;

    // 2. 异步补全目录与后端全文检索并平滑刷新
    let mergedKb = cachedKb;
    if (!mergedKb.length) {
      mergedKb = await ensureKbCatalogLoaded();
    }
    if (reqSeq !== spReqSeq) return;
    if (first.seenDocTitles.size < 3 && ql.length >= 2) {
      try {
        const remoteKb = await api("/knowledge?q=" + encodeURIComponent(q));
        const remoteDocs = Array.isArray(remoteKb?.docs) ? remoteKb.docs : [];
        if (remoteDocs.length) {
          const map = new Map();
          [...remoteDocs, ...mergedKb].forEach(d => { if (d && d.title && !map.has(d.title)) map.set(d.title, d); });
          mergedKb = Array.from(map.values());
        }
      } catch {}
    }
    if (reqSeq !== spReqSeq) return;
    const second = buildItems(mergedKb);
    paintSpotlightItems(second.items);
  };

  const syncActiveRow = () => {
    if (!bodyEl) return;
    bodyEl.querySelectorAll(".spotlight-item").forEach((el, i) => {
      const on = i === spActiveIdx;
      el.classList.toggle("is-active", on);
      if (on) el.scrollIntoView({ block: "nearest" });
    });
  };

  const openSpotlight = () => {
    if (!dlg || !$("app") || $("app").classList.contains("hide")) return;
    if (inp) inp.value = "";
    renderSpotlight("");
    if (!dlg.open) dlg.showModal();
    setTimeout(() => inp?.focus(), 40);
  };

  const runSpotlightItem = idx => {
    const it = spItems[idx];
    if (!it) return;
    dlg?.close();
    if (typeof it.run === "function") it.run();
  };

  $("globalSearchBtn")?.addEventListener("click", openSpotlight);
  /* 顶栏全局搜索：宽屏展开式 L1，窄屏收起为 L3 圆钮（仅切换标记，不复制按钮） */
  (function syncGlobalSearchBtnLevel() {
    const gsb = $("globalSearchBtn");
    if (!gsb) return;
    const mq = window.matchMedia ? window.matchMedia("(max-width: 760px)") : null;
    const apply = () => {
      const compact = !!(mq && mq.matches);
      gsb.dataset.glass = compact ? "3" : "1";
      gsb.classList.toggle("is-icon", compact);
    };
    apply();
    if (mq && mq.addEventListener) mq.addEventListener("change", apply);
    else if (mq && mq.addListener) mq.addListener(apply);
  })();
  $("closeGlobalSearchDlg")?.addEventListener("click", () => dlg?.close());
  dlg?.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });

  let spTimer = 0;
  const triggerSpotlightQuery = () => {
    clearTimeout(spTimer);
    spTimer = setTimeout(() => renderSpotlight(inp?.value || ""), 50);
  };
  inp?.addEventListener("input", triggerSpotlightQuery);
  inp?.addEventListener("compositionend", triggerSpotlightQuery);
  inp?.addEventListener("search", triggerSpotlightQuery);

  inp?.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      dlg?.close();
      return;
    }
    if (!spItems.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      spActiveIdx = (spActiveIdx + 1) % spItems.length;
      syncActiveRow();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      spActiveIdx = (spActiveIdx - 1 + spItems.length) % spItems.length;
      syncActiveRow();
    } else if (e.key === "Enter") {
      e.preventDefault();
      runSpotlightItem(spActiveIdx);
    }
  });
  dlg?.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      e.preventDefault();
      dlg.close();
    }
  });

  bodyEl?.addEventListener("click", e => {
    const btn = e.target.closest("[data-sp-idx]");
    if (!btn) return;
    runSpotlightItem(Number(btn.dataset.spIdx));
  });

  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && String(e.key || "").toLowerCase() === "k") {
      e.preventDefault();
      if (dlg?.open) dlg.close();
      else openSpotlight();
    }
  });
})();

/* ================================================================
   v1.116: 全站高价值校园实用工具套件
           1) 校园办事向导与标准 Word/PDF 申请表一键生成
           2) 学业 GPA 换算与本校学位红线预警
           3) 超级课表助手（考试倒计时 · 本周空档查询 · .ics 手机日历导出）
   ================================================================ */
/* ===== T4：校园实用工具套件（约 37KB）移出首屏入口，首次进入办事向导/学业/课表助手时按需加载 app-tools.js ===== */
let __toolsLoadPromise = null;
function ensure_campus_tools() {
  if (window.__xzCampusToolsLoaded) return Promise.resolve();
  if (__toolsLoadPromise) return __toolsLoadPromise;
  __toolsLoadPromise = new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = lazy_asset_url("app-tools.js"); sc.async = true; sc.dataset.xzLazy = "tools";
    sc.onload = () => { if (window.__xzCampusToolsLoaded) resolve(); else { __toolsLoadPromise = null; reject(new Error("工具模块加载失败")); } };
    sc.onerror = () => { __toolsLoadPromise = null; reject(new Error("工具模块加载失败")); };
    document.head.appendChild(sc);
  });
  return __toolsLoadPromise;
}
window.ensure_campus_tools = ensure_campus_tools;
/* 入口 stub：页面初始化/搜索/工具调度在模块未加载时先触发按需加载，加载后由真实函数覆盖；失败可重试 */
window.init_guide_page = () => { ensure_campus_tools().then(() => window.init_guide_page()).catch(() => toast("工具模块加载失败，请检查网络后重试")); };
window.init_academic_page = () => { ensure_campus_tools().then(() => window.init_academic_page()).catch(() => toast("工具模块加载失败，请检查网络后重试")); };
window.init_schedtools_page = () => { ensure_campus_tools().then(() => window.init_schedtools_page()).catch(() => toast("工具模块加载失败，请检查网络后重试")); };
window.open_guide_wizard = (...a) => { ensure_campus_tools().then(() => window.open_guide_wizard(...a)).catch(() => toast("工具模块加载失败，请检查网络后重试")); };
window.open_gpa_calc = (...a) => { ensure_campus_tools().then(() => window.open_gpa_calc(...a)).catch(() => toast("工具模块加载失败，请检查网络后重试")); };
window.open_sched_tools = (...a) => { ensure_campus_tools().then(() => window.open_sched_tools(...a)).catch(() => toast("工具模块加载失败，请检查网络后重试")); };
/* 知识库页的“生成申请表”按钮位于工具模块之外，绑定移到核心入口（走 stub 按需加载） */
$("openGuideFromKbBtn")?.addEventListener("click", () => window.open_guide_wizard?.());/* ==================== v1.118 国奖级五大引擎（群通知拆解 / 知识库热更新 / 治理驾驶舱 / 奖助红线自检 / AI Agent 站内联动） ==================== */
(() => {
  /* ---------- 工具：通用图片高清压缩（用于群聊截图识图） ---------- */
  const compressNoticeImage = (file, maxSide = 2048, quality = 0.92) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("图片格式不支持"));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement("canvas");
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL("image/jpeg", quality));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });

  /* ---------- P0-1：多模态「群通知 / 截图」一键智能拆解器 ---------- */
  let npImages = [];
  let npLastData = null;
  let npAbortCtrl = null;

  const renderNpThumbs = () => {
    const box = $("noticeParserThumbs");
    const status = $("noticeParserImgStatus");
    if (!box) return;
    if (!npImages.length) {
      box.classList.add("hide");
      box.innerHTML = "";
      if (status) status.textContent = "";
      return;
    }
    box.classList.remove("hide");
    if (status) status.textContent = `已选 ${npImages.length} 张截图`;
    box.innerHTML = npImages.map((src, i) => `
      <div class="np-thumb">
        <img src="${src}" alt="群聊截图 ${i + 1}">
        <button type="button" data-np-rm-img="${i}" title="移除图片">&times;</button>
      </div>
    `).join("");
  };

  const renderNpResult = (data) => {
    npLastData = data;
    const box = $("noticeParserResult");
    if (!box) return;
    box.classList.remove("hide");
    $("npStudioSamplesCard")?.classList.add("hide");
    const tasksList = Array.isArray(data.tasks) ? data.tasks : [];
    const examsList = Array.isArray(data.exams) ? data.exams : [];
    const docsList = Array.isArray(data.related_docs) ? data.related_docs : [];

    box.innerHTML = `
      <div class="ct-alert-banner is-ok">
        ${ico("sparkles", "ico-xs")}
        <span><b>拆解完成：</b>${esc(data.summary || `共识别 ${tasksList.length} 项待办与 ${examsList.length} 项日程`)}</span>
      </div>

      ${tasksList.length ? `
        <div class="ct-card">
          <div class="ct-card-head">
            <b>${ico("check-square", "ico-xs")}提取出的待办事项 (${tasksList.length})</b>
            <small class="muted">勾选后一键写入「我的待办」</small>
          </div>
          <div class="ct-checklist">
            ${tasksList.map((t, i) => `
              <label class="ct-check-item">
                <input type="checkbox" data-np-task="${i}" checked>
                <div class="np-item-copy">
                  <b>${esc(t.title)}</b>
                  <small class="muted">${t.due_date ? `截止 ${esc(t.due_date)}` : "未注明截止日期"}${t.detail && t.detail !== t.title ? ` · ${esc(t.detail.slice(0, 72))}` : ""}</small>
                </div>
              </label>
            `).join("")}
          </div>
        </div>
      ` : ""}

      ${examsList.length ? `
        <div class="ct-card">
          <div class="ct-card-head">
            <b>${ico("bell-alarm", "ico-xs")}提取出的考试与重要日程 (${examsList.length})</b>
            <small class="muted">勾选后一键加入「考试倒计时」</small>
          </div>
          <div class="ct-checklist">
            ${examsList.map((ex, i) => `
              <label class="ct-check-item">
                <input type="checkbox" data-np-exam="${i}" checked>
                <div class="np-item-copy">
                  <b>${esc(ex.title)}</b>
                  <small class="muted">${esc(ex.date || "待定")}${ex.place ? ` · ${esc(ex.place)}` : ""}</small>
                </div>
              </label>
            `).join("")}
          </div>
        </div>
      ` : ""}

      ${docsList.length ? `
        <div class="ct-card">
          <div class="ct-card-head">
            <b>${ico("book", "ico-xs")}自动关联的校规依据</b>
            <small class="muted">点击直达原文条款</small>
          </div>
          <div class="np-doc-chips">
            ${docsList.map(d => `
              <button type="button" class="pill-btn" data-np-open-doc="${esc(d.title)}">
                ${ico("book", "ico-xs")}<span>${esc(d.title)}</span>
              </button>
            `).join("")}
          </div>
        </div>
      ` : ""}

      <div class="ct-foot-actions">
        <button type="button" id="npResetBtn" class="outline">清空重来</button>
        <button type="button" id="npCommitBtn" class="primary">${ico("check")}一键写入待办与倒计时</button>
      </div>
    `;

    box.querySelectorAll("[data-np-open-doc]").forEach(btn => {
      btn.addEventListener("click", () => {
        open_doc_reader(btn.dataset.npOpenDoc);
      });
    });

    $("npResetBtn")?.addEventListener("click", () => {
      npImages = [];
      npLastData = null;
      if ($("noticeParserText")) $("noticeParserText").value = "";
      renderNpThumbs();
      box.classList.add("hide");
      box.innerHTML = "";
      $("npStudioSamplesCard")?.classList.remove("hide");
    });

    $("npCommitBtn")?.addEventListener("click", async () => {
      const btn = $("npCommitBtn");
      const checkedTasks = [...box.querySelectorAll("[data-np-task]:checked")].map(el => tasksList[Number(el.dataset.npTask)]).filter(Boolean);
      const checkedExams = [...box.querySelectorAll("[data-np-exam]:checked")].map(el => examsList[Number(el.dataset.npExam)]).filter(Boolean);
      if (!checkedTasks.length && !checkedExams.length) return toast("请至少勾选一项要写入的待办或日程");
      if (btn) { btn.disabled = true; btn.textContent = "正在写入…"; }

      let addedTasks = 0;
      for (const t of checkedTasks) {
        try {
          await api("/tasks", {
            method: "POST",
            body: JSON.stringify({ title: String(t.title || "").slice(0, 180), due_date: String(t.due_date || "") })
          });
          addedTasks++;
        } catch {}
      }

      let addedExams = 0;
      if (checkedExams.length) {
        try {
          const exKey = "xz_sched_exams_" + (me?.username || "guest");
          const curExams = JSON.parse(localStorage.getItem(exKey) || "[]");
          const arr = Array.isArray(curExams) ? curExams : [];
          for (const ex of checkedExams) {
            arr.push({
              id: "ex_np_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
              title: String(ex.title || "").slice(0, 48),
              date: /^\d{4}-\d{2}-\d{2}$/.test(String(ex.date || "")) ? ex.date : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
              place: String(ex.place || "").slice(0, 40)
            });
            addedExams++;
          }
          localStorage.setItem(exKey, JSON.stringify(arr));
        } catch {}
      }

      if (addedTasks > 0 && typeof load_tasks === "function") load_tasks();
      if (btn) { btn.disabled = false; btn.innerHTML = `${ico("check")}一键写入待办与倒计时`; }
      toast(`写入成功：新增 ${addedTasks} 项待办${addedExams ? `、${addedExams} 场考试倒计时` : ""}`);
    });
  };

  window.init_parser_page = () => {
    renderNpThumbs();
  };
  window.open_notice_parser = (prefillText = "") => {
    go("parser");
    if (prefillText && $("noticeParserText")) {
      $("noticeParserText").value = String(prefillText).slice(0, 6000);
    }
    renderNpThumbs();
  };

  $("openNoticeParserBtn")?.addEventListener("click", () => window.open_notice_parser());
  $("openNoticeParserFromTasksBtn")?.addEventListener("click", () => window.open_notice_parser());
  $("noticeParserPickImgBtn")?.addEventListener("click", () => $("noticeParserFiles")?.click());
  $("noticeParserFiles")?.addEventListener("change", async e => {
    const files = [...(e.target.files || [])].slice(0, 4 - npImages.length);
    for (const f of files) {
      try {
        const dataUrl = await compressNoticeImage(f, 2048, 0.92);
        npImages.push(dataUrl);
      } catch (err) { toast(err.message || "图片处理失败"); }
    }
    e.target.value = "";
    renderNpThumbs();
  });
  $("noticeParserThumbs")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-np-rm-img]");
    if (!btn) return;
    npImages.splice(Number(btn.dataset.npRmImg), 1);
    renderNpThumbs();
  });
  $("noticeParserDemoBtn")?.addEventListener("click", () => {
    if ($("noticeParserText")) {
      $("noticeParserText").value = "【辅导员通知】@全体同学：1. 请本周五 17:00 前把《四六级报名信息核对表》与本学年《家庭经济困难认定申请表》纸质版交至明德楼 304 学工办；2. 12月18日 09:00《数据结构与算法》期末考试，地点博学楼 B204，请务必携带学生证与身份证；3. 如因病无法参加期末考试，务必在开考前提交缓考申请与二甲医院诊断证明。";
    }
  });
  document.querySelectorAll("#npStudioSamplesCard .np-sample-btn[data-np-sample]").forEach(btn => {
    btn.addEventListener("click", () => {
      const ta = $("noticeParserText");
      if (ta) {
        ta.value = btn.dataset.npSample || "";
        ta.focus();
      }
    });
  });
  $("noticeParserStopBtn")?.addEventListener("click", () => {
    if (npAbortCtrl) {
      try { npAbortCtrl.abort(); } catch {}
      npAbortCtrl = null;
      toast("已停止群通知拆解");
    }
  });
  $("noticeParserRunBtn")?.addEventListener("click", async () => {
    const text = ($("noticeParserText")?.value || "").trim();
    if (!text && !npImages.length) return toast("请先粘贴群通知文字或上传群聊截图");
    const runBtn = $("noticeParserRunBtn");
    const stopBtn = $("noticeParserStopBtn");
    if (npAbortCtrl) { try { npAbortCtrl.abort(); } catch {} }
    npAbortCtrl = new AbortController();
    if (runBtn) { runBtn.disabled = true; runBtn.innerHTML = `${ico("sparkles")}正在智能拆解…`; }
    stopBtn?.classList.remove("hide");
    try {
      const _d = new Date();
      const today = `${_d.getFullYear()}-${String(_d.getMonth() + 1).padStart(2, "0")}-${String(_d.getDate()).padStart(2, "0")}`;
      const res = await fetch(`${api_base}/ai/parse-notice`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ text, images: npImages, today }),
        signal: npAbortCtrl.signal
      });
      if (res.status === 401) { handle_session_expired(); return; }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.detail || j.error || "拆解失败，请稍后重试");
      renderNpResult(j);
    } catch (e) {
      if (e.name !== "AbortError") toast(e.message || "拆解失败");
    } finally {
      npAbortCtrl = null;
      if (runBtn) { runBtn.disabled = false; runBtn.innerHTML = `${ico("ai-brand", "ico-star")}开始智能拆解`; }
      stopBtn?.classList.add("hide");
    }
  });

  /* ---------- P0-2：校务知识库在线更新（管理员新增/删除补充校规） ---------- */
  window.open_custom_doc_dialog = (prefill = {}) => {
    if (!me || me.role !== "admin") return toast("仅系统管理员可新增或修改校规文件");
    const dlg = $("customDocDialog");
    if (!dlg) return;
    $("customDocId").value = prefill.custom_id ? String(prefill.custom_id) : "";
    $("customDocDlgTitle").textContent = prefill.custom_id ? "编辑校规文件" : "新增校规与补充通知";
    $("customDocTitle").value = prefill.title || "";
    if (prefill.dept && $("customDocDept")) $("customDocDept").value = prefill.dept;
    $("customDocNo").value = prefill.doc_no || "";
    $("customDocContent").value = prefill.content || "";
    if (!dlg.open) {
      dlg.showModal();
      try { dlg.focus({ preventScroll: true }); } catch {}
    }
  };

  $("openCustomDocBtn")?.addEventListener("click", () => window.open_custom_doc_dialog());
  $("openCustomDocFromStatsBtn")?.addEventListener("click", () => window.open_custom_doc_dialog());
  $("closeCustomDocDlg")?.addEventListener("click", () => $("customDocDialog")?.close());
  $("cancelCustomDocBtn")?.addEventListener("click", () => $("customDocDialog")?.close());

  $("customDocForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = $("saveCustomDocBtn");
    const payload = {
      custom_id: Number($("customDocId")?.value || 0) || undefined,
      title: ($("customDocTitle")?.value || "").trim(),
      dept: ($("customDocDept")?.value || "教务处").trim(),
      doc_no: ($("customDocNo")?.value || "").trim(),
      content: ($("customDocContent")?.value || "").trim()
    };
    if (btn) { btn.disabled = true; btn.textContent = "保存中…"; }
    try {
      const r = await api("/knowledge/custom", { method: "POST", body: JSON.stringify(payload) });
      toast(r.message || "校规文件已保存");
      $("customDocDialog")?.close();
      invalidate_kb_caches();
      if (typeof load_knowledge === "function") load_knowledge();
      if (typeof load_stats === "function" && !$("analyticsPage")?.classList.contains("hide")) load_stats();
    } catch (err) {
      toast(err.message || "保存失败");
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = `${ico("check")}保存并立即生效`; }
    }
  });

  document.addEventListener("click", async e => {
    const delBtn = e.target.closest("[data-del-custom-doc]");
    if (!delBtn) return;
    const cid = delBtn.dataset.delCustomDoc;
    if (!cid) return;
    if (!confirm("确定删除这份补充校规文件吗？")) return;
    try {
      await api(`/knowledge/custom/${encodeURIComponent(cid)}`, { method: "DELETE" });
      toast("已删除该校规文件");
      invalidate_kb_caches();
      if (typeof load_knowledge === "function") load_knowledge();
    } catch (err) {
      toast(err.message || "移除失败");
    }
  });

  /* ---------- P0-3：数据统计与常见咨询分析 ---------- */
  window.load_gov_insights = async () => {
    const hotEl = $("govHotTopics");
    const blindEl = $("govBlindSpots");
    const metaEl = $("govQueryMeta");
    if (!hotEl || !blindEl) return;
    try {
      const data = await api("/analytics/insights");
      const total = Number(data?.total_queries || 0);
      const rate = Number(data?.high_conf_rate ?? 100);
      const customCnt = Number(data?.custom_docs_count || 0);
      if (metaEl) {
        metaEl.textContent = total
          ? `累计问答 ${total} 次 · 制度匹配率 ${rate}%${customCnt ? ` · 新增补充规定 ${customCnt} 份` : ""}`
          : `师生使用「校务指南 AI」提问后，这里会自动统计常见咨询问题`;
      }

      const topics = Array.isArray(data?.hot_topics) ? data.hot_topics : [];
      if (!topics.length) {
        hotEl.innerHTML = `<div class="gov-empty muted">暂无咨询统计记录。师生在「校务指南 AI」提问后，这里会自动汇总常见问题并支持一键起草答疑通知。</div>`;
      } else {
        hotEl.innerHTML = topics.map((t, idx) => `
          <div class="gov-topic-row">
            <div class="gov-topic-top">
              <div class="gov-topic-title">
                <span class="gov-rank">${String(idx + 1).padStart(2, "0")}</span>
                <b>${esc(t.label)}</b>
                <small class="gov-dept-sep">· ${esc(t.dept)}</small>
              </div>
              <div class="gov-topic-right">
                <span class="gov-stat-num">${t.count} 次 · ${t.pct}%</span>
                <button type="button" class="outline gov-draft-btn" data-gov-draft="${idx}">${ico("sparkles", "ico-xs")}生成通知</button>
              </div>
            </div>
            <div class="gov-bar-track"><i style="width:${Math.max(8, t.pct)}%"></i></div>
            ${Array.isArray(t.samples) && t.samples.length ? `<small class="muted gov-sample">${esc(t.samples.slice(0, 2).join(" ｜ "))}</small>` : ""}
          </div>
        `).join("");

        hotEl.querySelectorAll("[data-gov-draft]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const topicObj = topics[Number(btn.dataset.govDraft)];
            if (!topicObj) return;
            const oldHtml = btn.innerHTML;
            btn.disabled = true;
            btn.textContent = "起草中…";
            try {
              const r = await api("/analytics/draft-notice", {
                method: "POST",
                timeoutMs: 25000,
                body: JSON.stringify({ topic: topicObj.label, dept: topicObj.dept, samples: topicObj.samples || [] })
              });
              const draft = r?.draft;
              if (draft) {
                go("notices");
                setTimeout(() => {
                  const nDlg = $("dialog");
                  if ($("nEditId")) $("nEditId").value = "";
                  if ($("dialogTitle")) $("dialogTitle").textContent = "发布校园通知";
                  if ($("submitNoticeBtn")) $("submitNoticeBtn").textContent = "确认发布";
                  if ($("nTitle")) $("nTitle").value = draft.title || "";
                  if ($("nCategory") && draft.category) {
                    $("nCategory").value = draft.category;
                    if (typeof sync_xz_select === "function") sync_xz_select($("nCategory"));
                  }
                  if ($("nAudience") && draft.audience) $("nAudience").value = draft.audience;
                  if ($("nDeadline")) $("nDeadline").value = draft.deadline || "";
                  if ($("nBody")) $("nBody").value = draft.body || "";
                  $("nTasksWrap")?.classList.remove("hide");
                  if (nDlg && !nDlg.open) nDlg.showModal();
                  toast("已根据校规生成通知草稿，请核对后发布");
                }, 120);
              }
            } catch (err) {
              toast(err.message || "生成通知草稿失败");
            } finally {
              btn.disabled = false;
              btn.innerHTML = oldHtml;
            }
          });
        });
      }

      const spots = Array.isArray(data?.blind_spots) ? data.blind_spots : [];
      if (!spots.length) {
        blindEl.innerHTML = `<div class="gov-empty muted">${ico("check-square", "ico-xs")} 当前暂无待补充规定的问题，现有 ${Number(data?.total_docs_count || kb_total || 117)} 份校规制度已覆盖近期咨询。</div>`;
      } else {
        blindEl.innerHTML = spots.map((s, idx) => `
          <div class="gov-spot-row">
            <div class="gov-spot-main">
              <b>${esc(s.question)}</b>
              <small class="muted">归类：${esc(s.topic)} · 建议归口：${esc(s.dept)}</small>
            </div>
            <button type="button" class="outline gov-add-kb-btn" data-gov-spot="${idx}">${ico("plus", "ico-xs")}补充规定</button>
          </div>
        `).join("");
        blindEl.querySelectorAll("[data-gov-spot]").forEach(btn => {
          btn.addEventListener("click", () => {
            const sp = spots[Number(btn.dataset.govSpot)];
            if (!sp) return;
            window.open_custom_doc_dialog({
              title: `关于「${sp.question.slice(0, 28)}」的校务补充说明`,
              dept: sp.dept,
              content: `针对近期学生常问问题“${sp.question}”，现补充明确办理依据与流程如下：\n1. 受理部门：${sp.dept}\n2. 办理条件与材料：\n3. 办理时间与咨询电话：`
            });
          });
        });
      }
    } catch {
      hotEl.innerHTML = `<div class="gov-empty muted">统计数据加载失败，请点击右上角刷新重试。</div>`;
    }
  };

  /* ---------- P1-1：奖助学金 · 评优 · 毕业资格自查（默认空状态，不虚构假绩点） ---------- */
  const renderEligibility = () => {
    const rawGpa = ($("eligGpa")?.value || "").trim();
    const sumEl = $("eligSummary");
    const listEl = $("eligResults");
    if (!rawGpa || !Number.isFinite(parseFloat(rawGpa))) {
      if (sumEl) {
        sumEl.innerHTML = `
          <div class="ct-kpi"><small>已达标项目</small><b>—</b></div>
          <div class="ct-kpi"><small>差一步达标</small><b>—</b></div>
          <div class="ct-kpi"><small>未达条件</small><b>—</b></div>
          <div class="ct-kpi"><small>可申奖助预估</small><b>—</b></div>
        `;
      }
      if (listEl) {
        listEl.innerHTML = `<div class="ct-row"><small class="muted">请输入平均学分绩点 GPA（或在「GPA 绩点计算」中录入课程成绩自动带入），即可核对 7 项奖助学金、评优与学位申请条件。</small></div>`;
      }
      return;
    }
    const gpa = Math.max(0, Math.min(5, parseFloat(rawGpa) || 0));
    const rank = Number($("eligRank")?.value || 10);
    const fail = $("eligFail")?.value || "none";
    const punish = $("eligPunish")?.value || "none";
    const hasAid = !!$("eligAid")?.checked;
    const hasHonor = !!$("eligHonor")?.checked;

    const noFail = fail === "none";
    const noActivePunish = punish !== "active";
    const cleanRecord = punish === "none";

    const items = [
      {
        name: "国家奖学金（8000 元/年）",
        mutex: "与国家励志奖学金不可兼得",
        doc: "西安文理学院学生奖学金评定办法",
        guide: "aid",
        amount: 8000,
        eval: () => {
          if (!noFail || !cleanRecord) return { state: "red", tag: "暂不符合", reason: !noFail ? "要求学年内全部课程一次通过（存在挂科/补考记录即不符合申请条件）。" : "要求在校期间无任何违纪处分记录。" };
          if (rank <= 10 || (rank <= 30 && hasHonor)) return { state: "ok", tag: "已达标可申", reason: rank <= 10 ? `专业排名进入前 ${rank}% 且无挂科处分，符合国家奖学金评选条件。` : "排名在前 30% 内且具备省级以上突出获奖，满足申请条件。" };
          return { state: "warn", tag: "差一步达标", reason: `需智育/综测进入前 10%（或前 30% 且获省级以上竞赛奖项），当前排名为前 ${rank}%。` };
        }
      },
      {
        name: "国家励志奖学金（6000 元/年）",
        mutex: "与国家奖学金不可兼得 · 可兼得助学金",
        doc: "西安文理学院国家励志奖学金评定办法",
        guide: "aid",
        amount: 6000,
        eval: () => {
          if (!hasAid) return { state: "warn", tag: "需先做困难认定", reason: "申请前提为本学年已通过家庭经济困难学生认定，请先在“办事向导”查看认定材料。" };
          if (!noFail || !noActivePunish) return { state: "red", tag: "暂不符合", reason: !noFail ? "要求学年无不及格课程记录。" : "处分期内不可申报国家励志奖学金。" };
          if (rank <= 25 || (rank <= 30 && gpa >= 3.0)) return { state: "ok", tag: "已达标可申", reason: "已通过困难认定且成绩优良无挂科，符合国家励志奖学金申报条件。" };
          return { state: "warn", tag: "差一步达标", reason: `需成绩排名进入前 20%~30% 且绩点稳步提升（当前 GPA ${gpa.toFixed(2)}）。` };
        }
      },
      {
        name: "国家助学金（2800~4400 元/年）",
        mutex: "可与各类奖学金兼得",
        doc: "西安文理学院家庭经济困难学生认定工作实施办法（修订）",
        guide: "aid",
        amount: 3500,
        eval: () => {
          if (!noActivePunish) return { state: "red", tag: "暂不符合", reason: "尚在违纪处分期内，暂不符合国家助学金受助条件。" };
          if (!hasAid) return { state: "warn", tag: "需完成困难认定", reason: "须先提交家庭经济困难认定材料并审核通过，即可按档次受助。" };
          return { state: "ok", tag: "已达标可申", reason: "已完成家庭经济困难认定且遵纪守法，可按特困/困难/一般困难分档享受资助。" };
        }
      },
      {
        name: "校级优秀学生奖学金（一/二/三等）",
        mutex: "按综测分档评定",
        doc: "西安文理学院学生奖学金评定办法",
        guide: "aid",
        amount: 2000,
        eval: () => {
          if (!noFail || !noActivePunish) return { state: "red", tag: "暂不符合", reason: !noFail ? "学年存在不及格课程时，通常不具备当学年校级奖学金评定资格。" : "违纪处分期内暂不具备评优评奖资格。" };
          if (rank <= 10 && gpa >= 3.3) return { state: "ok", tag: "可冲刺一等奖", reason: `GPA ${gpa.toFixed(2)} 且排名前 ${rank}%，具备申请一等奖学金与校级三好学生条件。` };
          if (rank <= 30 && gpa >= 2.6) return { state: "ok", tag: "可申二/三等奖", reason: `GPA ${gpa.toFixed(2)} 且排名前 ${rank}%，符合校级二/三等奖学金参评条件。` };
          return { state: "warn", tag: "差一步达标", reason: "建议将专业排名提升至前 30% 且 GPA 达到 2.6 以上。" };
        }
      },
      {
        name: "普通本科生转专业申请资格",
        mutex: "需通过转入学院考核",
        doc: "西安文理学院普通本科生转专业及大类专业分流管理办法",
        guide: "major",
        amount: 0,
        eval: () => {
          if (!noActivePunish) return { state: "red", tag: "暂不符合", reason: "受违纪处分尚未解除期间，不得申请转专业。" };
          if (fail === "active") return { state: "warn", tag: "需注意重修", reason: "存在未通过课程可能影响接收学院综合排名与学分核算，建议及时重修。" };
          if (rank <= 20 || gpa >= 3.0) return { state: "ok", tag: "竞争优势强", reason: "无处分且学业成绩优良，申请热门转入专业具有较强竞争优势。" };
          return { state: "ok", tag: "可报名参评", reason: "符合基本申请资格，需重点准备转入学院的笔试与面试考核。" };
        }
      },
      {
        name: "学士学位授予条件核对",
        mutex: "毕业学位授予标准",
        doc: "西安文理学院学士学位授予工作实施细则",
        guide: "cert",
        amount: 0,
        eval: () => {
          if (!noActivePunish) return { state: "red", tag: "需解除处分", reason: "违纪处分未解除前无法正常授予学士学位，请务必对照《处分解除指南》按期申请解除。" };
          if (gpa < 2.0 || fail === "active") return { state: "red", tag: "学分/绩点提醒", reason: gpa < 2.0 ? `当前平均学分绩点 ${gpa.toFixed(2)} 低于 2.0 授予标准（差 ${(2.0 - gpa).toFixed(2)}），请尽快重修低分课程。` : "尚有未通过课程，请务必在毕业前完成重修并修满培养方案学分。" };
          return { state: "ok", tag: "符合授予条件", reason: `GPA ${gpa.toFixed(2)}（≥ 2.0）、无未解除处分，正常修满学分并通过毕业论文答辩即可授予学位。` };
        }
      },
      {
        name: "入党积极分子团组织推优",
        mutex: "德智体美劳综合考察",
        doc: "西安文理学院发展党员工作全流程指南",
        guide: "appeal",
        amount: 0,
        eval: () => {
          if (!noActivePunish || fail === "active") return { state: "red", tag: "暂不符合推优", reason: !noActivePunish ? "处分期内暂不具备团组织推优资格。" : "一般要求近一学年无挂科或已全部重修通过。" };
          if (rank <= 30 && gpa >= 2.5) return { state: "ok", tag: "符合推优标准", reason: "学业表现优良、无违纪记录，可向所在团支部提交入党申请与推优材料。" };
          return { state: "warn", tag: "建议提升成绩", reason: "建议保持专业前 50% 且无挂科，并积极参加志愿服务与第二课堂活动。" };
        }
      }
    ];

    const evaluated = items.map(it => ({ ...it, res: it.eval() }));
    const okCount = evaluated.filter(x => x.res.state === "ok").length;
    const warnCount = evaluated.filter(x => x.res.state === "warn").length;
    const redCount = evaluated.filter(x => x.res.state === "red").length;

    // 精确按互斥规则估算最高可申请资助金额：max(国奖, 励志, 校奖) + 助学金
    const okSet = new Set(evaluated.filter(x => x.res.state === "ok").map(x => x.name));
    const scholarshipMax = Math.max(
      okSet.has("国家奖学金（8000 元/年）") ? 8000 : 0,
      okSet.has("国家励志奖学金（6000 元/年）") ? 6000 : 0,
      okSet.has("校级优秀学生奖学金（一/二/三等）") ? 2000 : 0
    );
    const aidAmt = okSet.has("国家助学金（2800~4400 元/年）") ? 3500 : 0;
    const maxMoney = scholarshipMax + aidAmt;

    if (sumEl) {
      sumEl.innerHTML = `
        <div class="ct-kpi"><small>已达标项目</small><b class="kpi-ok">${okCount} 项</b></div>
        <div class="ct-kpi"><small>差一步达标</small><b class="kpi-warn">${warnCount} 项</b></div>
        <div class="ct-kpi"><small>未达条件</small><b class="${redCount ? "kpi-danger" : "kpi-ok"}">${redCount} 项</b></div>
        <div class="ct-kpi"><small>可申奖助预估</small><b class="kpi-accent">${maxMoney ? `¥${maxMoney}` : "—"}</b></div>
      `;
    }

    if (listEl) {
      listEl.innerHTML = evaluated.map(x => `
        <div class="elig-row is-${x.res.state}">
          <div class="elig-row-main">
            <div class="elig-row-head">
              <b>${esc(x.name)}</b>
              <span class="elig-dot-pill is-${x.res.state}"><i></i>${esc(x.res.tag)}</span>
            </div>
            <small class="muted">${esc(x.res.reason)} <span class="elig-mutex-txt">（${esc(x.mutex)}）</span></small>
          </div>
          <div class="elig-row-ops">
            <button type="button" class="outline" data-elig-doc="${esc(x.doc)}">依据</button>
            <button type="button" class="outline" data-elig-guide="${esc(x.guide)}">办理</button>
          </div>
        </div>
      `).join("");

      listEl.querySelectorAll("[data-elig-doc]").forEach(btn => {
        btn.addEventListener("click", () => {
          open_doc_reader(btn.dataset.eligDoc);
        });
      });
      listEl.querySelectorAll("[data-elig-guide]").forEach(btn => {
        btn.addEventListener("click", () => {
          window.open_guide_wizard?.(btn.dataset.eligGuide);
        });
      });
    }
  };

  window.render_eligibility = renderEligibility;

  const syncGpaToEligibility = () => {
    try {
      const saved = JSON.parse(localStorage.getItem("xz_gpa_courses_" + (me?.username || "guest")) || localStorage.getItem("xz_gpa_courses_v1") || "null");
      if (Array.isArray(saved) && saved.length) {
        let tc = 0, tw = 0, fails = 0;
        saved.forEach(c => {
          const cr = Math.max(0.5, Number(c.credit) || 0);
          const sc = Math.max(0, Math.min(100, Number(c.score) || 0));
          const gp = sc < 60 ? 0 : Math.min(5, Math.max(1, (sc - 50) / 10));
          tc += cr; tw += cr * gp;
          if (sc < 60) fails++;
        });
        if (tc > 0 && $("eligGpa")) $("eligGpa").value = (tw / tc).toFixed(2);
        if (fails > 0 && $("eligFail")) $("eligFail").value = "active";
        else if ($("eligFail") && $("eligFail").value === "active" && fails === 0) $("eligFail").value = "none";
      }
    } catch {}
  };

  window.switch_academic_tab = (tab = "gpa") => {
    const t = tab === "elig" ? "elig" : "gpa";
    $("academicTabs")?.querySelectorAll("[data-actab]").forEach(b => b.classList.toggle("on", b.dataset.actab === t));
    $("acPaneGpa")?.classList.toggle("hide", t !== "gpa");
    $("acPaneElig")?.classList.toggle("hide", t !== "elig");
    if (t === "elig") {
      syncGpaToEligibility();
      renderEligibility();
    }
    if (typeof window.sync_nav_sliders === "function") {
      requestAnimationFrame(() => window.sync_nav_sliders());
      setTimeout(() => window.sync_nav_sliders(), 45);
    }
  };

  $("academicTabs")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-actab]");
    if (!btn) return;
    window.switch_academic_tab(btn.dataset.actab);
  });

  window.open_eligibility_dialog = () => {
    window.open_gpa_calc?.("elig");
  };

  $("gpaToEligibilityBtn")?.addEventListener("click", () => {
    window.switch_academic_tab("elig");
  });
  ["eligGpa", "eligRank", "eligFail", "eligPunish", "eligAid", "eligHonor"].forEach(id => {
    $(id)?.addEventListener("input", renderEligibility);
    $(id)?.addEventListener("change", renderEligibility);
  });

  /* ---------- P1-2：校务指南 AI Agent 对话内原生站内动作胶囊（与原站追问胶囊同源） ---------- */
  const inferClientAgentActions = (question, answerText) => {
    const hay = `${question || ""} ${(answerText || "").slice(0, 420)}`;
    const out = [];
    const add = (id, label, icon, payload) => {
      if (out.length >= 3 || out.some(a => a.id === id)) return;
      out.push({ id, label, icon, payload });
    };
    if (/缓考/.test(hay)) add("guide_defer", "缓考办事向导", "guide", { action: "guide", tab: "defer" });
    else if (/转专业/.test(hay)) add("guide_major", "转专业向导", "guide", { action: "guide", tab: "major" });
    else if (/休学|复学/.test(hay)) add("guide_leave", "休学复学向导", "guide", { action: "guide", tab: "leave" });
    else if (/困难认定|助学金|资助|贷款/.test(hay)) add("guide_aid", "困难资助向导", "guide", { action: "guide", tab: "aid" });
    else if (/学生证|火车票|优惠卡/.test(hay)) add("guide_id", "学生证补办向导", "guide", { action: "guide", tab: "student_id" });
    else if (/参军|入伍|征兵|退役/.test(hay)) add("guide_mil", "参军入伍向导", "guide", { action: "guide", tab: "military" });
    else if (/毕业证|学位证.*补办/.test(hay)) add("guide_dip", "证书补办向导", "guide", { action: "guide", tab: "diploma" });
    else if (/处分|申诉|解除/.test(hay)) add("guide_app", "申诉解除向导", "guide", { action: "guide", tab: "appeal" });

    if (/奖学金|励志|助学金|评优|三好|推优|学位授予/.test(hay)) add("elig", "奖助红线自检", "award", { action: "eligibility" });
    if (/绩点|gpa|挂科|重修|学士学位/i.test(hay)) add("gpa", "GPA 核算预警", "gpa", { action: "gpa" });
    if (/课表|空闲|考试时间|倒计时/.test(hay)) add("sched", "课表与倒计时", "schedule", { action: "schedule" });
    if (/提交|材料|截止|步骤|流程/.test(hay) && (answerText || "").length >= 60) add("parse", "拆解为待办", "todo", { action: "parse_answer" });
    return out.slice(0, 3);
  };

  window.render_ai_agent_actions = () => {};
})();


/* ==================== v1.120 全场景工具直达调度器 & AI 全功能调用增强 ==================== */
(() => {
  window.invoke_campus_tool = (tool, payload = {}) => {
    // 若在移动端侧边栏内点击，先收起侧边抽屉
    document.body.classList.remove("nav-open");
    $("sidebar")?.classList.remove("open");
    $("sidebarBackdrop")?.classList.remove("show");

    const t = String(tool || "").trim();
    const stayInAiStudio = cur_page === "ai" && !payload.forceFullPage && typeof window.open_ai_studio === "function";
    if (t === "notice_parser" || t === "parser") {
      if (stayInAiStudio) {
        window.open_ai_studio("parser");
        if (payload.prefill && $("noticeParserText")) $("noticeParserText").value = String(payload.prefill);
      } else {
        window.open_notice_parser?.(payload.prefill || "");
      }
    } else if (t === "academic_check" || t === "gpa_calc" || t === "academic") {
      if (stayInAiStudio) {
        window.open_ai_studio("academic", { subTab: "gpa" });
      } else {
        window.open_gpa_calc?.("gpa");
      }
    } else if (t === "eligibility") {
      if (stayInAiStudio) {
        window.open_ai_studio("academic", { subTab: "elig" });
      } else {
        window.open_gpa_calc?.("elig");
      }
      setTimeout(() => {
        if (payload.gpa !== undefined && $("eligGpa")) $("eligGpa").value = String(payload.gpa);
        if (payload.rank && $("eligRank")) $("eligRank").value = String(payload.rank);
        if (payload.fail && $("eligFail")) $("eligFail").value = String(payload.fail);
        if (payload.punish && $("eligPunish")) $("eligPunish").value = String(payload.punish);
        if (typeof payload.aid === "boolean" && $("eligAid")) $("eligAid").checked = payload.aid;
        if (typeof payload.honor === "boolean" && $("eligHonor")) $("eligHonor").checked = payload.honor;
        $("eligGpa")?.dispatchEvent(new Event("input", { bubbles: true }));
      }, 60);
    } else if (t === "import_gpa" && Array.isArray(payload.courses) && payload.courses.length) {
      try {
        const key = "xz_gpa_courses_" + (me?.username || "guest");
        const cur = JSON.parse(localStorage.getItem(key) || "[]");
        const next = [...(Array.isArray(cur) ? cur : []), ...payload.courses.map(c => ({
          name: String(c.name || "课程").slice(0, 40),
          credit: Math.max(0.5, Number(c.credit) || 3),
          score: Math.min(100, Math.max(0, Number(c.score) || 0))
        }))];
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
      if (stayInAiStudio) window.open_ai_studio("academic", { subTab: "gpa" });
      else window.open_gpa_calc?.("gpa");
      toast(`已导入 ${payload.courses.length} 门课程并核算 GPA`);
    } else if (t === "guide_wizard" || t === "guide") {
      const tab = payload.tab || "defer";
      if (stayInAiStudio) {
        window.open_ai_studio("guide", { subTab: tab });
      } else {
        window.open_guide_wizard?.(tab);
      }
      if (payload.reason) {
        setTimeout(() => {
          if ($("gwReason")) $("gwReason").value = String(payload.reason);
        }, 60);
      }
    } else if (t === "sched_tools" || t === "sched_exams" || t === "schedtools") {
      if (stayInAiStudio) window.open_ai_studio("schedtools", { subTab: "exams" });
      else window.open_sched_tools?.("exams");
    } else if (t === "sched_free") {
      if (stayInAiStudio) window.open_ai_studio("schedtools", { subTab: "free" });
      else window.open_sched_tools?.("free");
    } else if (t === "sched_ics") {
      if (stayInAiStudio) window.open_ai_studio("schedtools", { subTab: "ics" });
      else window.open_sched_tools?.("ics");
    } else if (t === "add_exams" && Array.isArray(payload.items) && payload.items.length) {
      try {
        const exKey = "xz_sched_exams_" + (me?.username || "guest");
        const cur = JSON.parse(localStorage.getItem(exKey) || "[]");
        const arr = Array.isArray(cur) ? cur : [];
        payload.items.forEach(ex => {
          arr.push({
            id: "ex_ai_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
            title: String(ex.title || "考试").slice(0, 48),
            date: /^\d{4}-\d{2}-\d{2}$/.test(String(ex.date || "")) ? ex.date : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
            place: String(ex.place || "").slice(0, 40)
          });
        });
        localStorage.setItem(exKey, JSON.stringify(arr));
      } catch {}
      if (stayInAiStudio) window.open_ai_studio("schedtools", { subTab: "exams" });
      else window.open_sched_tools?.("exams");
      toast(`已添加 ${payload.items.length} 场考试倒计时`);
    } else if (t === "schedule") {
      if (stayInAiStudio) window.open_ai_studio("schedule");
      else go("schedule");
    } else if (t === "tasks") {
      if (stayInAiStudio) window.open_ai_studio("tasks");
      else go("tasks");
    } else if (t === "custom_kb") {
      window.open_custom_doc_dialog?.(payload);
    } else if (t === "school_picker") {
      $("aiSchoolBtn")?.click();
    }
  };

  // 全局委托：全站任意位置带有 [data-open-tool] 的按钮一键调起对应工具
  document.addEventListener("click", e => {
    const btn = e.target.closest("[data-open-tool]");
    if (!btn) return;
    e.preventDefault();
    const tool = btn.dataset.openTool;
    const tab = btn.dataset.toolTab || "";
    window.invoke_campus_tool(tool, { tab });
  });
})();

/* ==================== v1.139 AI 界面一体化工具舱（同屏切换全站工具 + 双向联调） ==================== */
(function init_ai_studio_workbench() {
  const PORTAL_MAP = {
    parser: { pageId: "parserPage", init: () => window.init_parser_page?.() },
    academic: { pageId: "academicPage", init: opts => { window.init_academic_page?.(); if (opts?.subTab) window.switch_academic_tab?.(opts.subTab); } },
    guide: { pageId: "guidePage", init: opts => { window.init_guide_page?.(); if (opts?.subTab) window.render_guide_scene?.(opts.subTab); } },
    schedtools: { pageId: "schedtoolsPage", init: opts => { window.init_schedtools_page?.(); if (opts?.subTab) { const b = $("schedToolsTabs")?.querySelector(`[data-sttab="${opts.subTab}"]`); b?.click(); } } }
  };

  let studioOpen = false;
  let activeTab = "parser";
  let mountedToolKey = null;
  let mountedPanelEl = null;
  let studioSchedDay = (new Date().getDay() || 7);

  const restoreMountedPanel = () => {
    if (!mountedToolKey || !mountedPanelEl) return;
    const homeSec = $(PORTAL_MAP[mountedToolKey]?.pageId);
    if (homeSec && mountedPanelEl.parentElement !== homeSec) {
      homeSec.appendChild(mountedPanelEl);
    }
    mountedToolKey = null;
    mountedPanelEl = null;
  };

  const renderStudioSchedulePane = host => {
    const now = new Date();
    const weekNo = typeof schedGetWeekNumber === "function"
      ? Math.max(1, Math.min(schedState.totalWeeks || 18, schedGetWeekNumber(now, schedState.startDate) || 1))
      : 1;
    const dayNames = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
    const courses = typeof schedCoursesOfDay === "function" ? schedCoursesOfDay(weekNo, studioSchedDay) : [];
    const season = typeof schedCurrentSeason === "function" ? schedCurrentSeason(now) : "winter";
    const periods = (typeof SCHED_PERIODS !== "undefined" && SCHED_PERIODS[season]) || [];
    const pTime = n => periods.find(p => p.n === Number(n)) || { s: `第${n}节`, e: "" };

    const dayPills = [1, 2, 3, 4, 5, 6, 7].map(d =>
      `<button type="button" class="ai-st-day-pill${d === studioSchedDay ? " active" : ""}" data-st-day="${d}">${dayNames[d]}</button>`
    ).join("");

    const listHtml = courses.length
      ? courses.map(c => {
          const st = pTime(c.start);
          const ed = pTime(c.end);
          return `<div class="ai-st-course-row">
            <div class="ai-st-course-time"><b>${schedEsc(st.s || "")}</b><small>${schedEsc(ed.e || "")}</small></div>
            <div class="ai-st-course-main">
              <b>${schedEsc(c.name || "未命名课程")}</b>
              <small>第${c.start}-${c.end}节 · ${schedEsc(c.room || "待定教室")}${c.teacher ? " · " + schedEsc(c.teacher) : ""}</small>
            </div>
          </div>`;
        }).join("")
      : `<div class="ai-st-empty">第 ${weekNo} 周 · ${dayNames[studioSchedDay]} 暂无排课</div>`;

    host.innerHTML = `
      <div class="ai-st-live-card">
        <div class="ai-st-live-head">
          <div><b>第 ${weekNo} 周 · ${dayNames[studioSchedDay]}课表</b><small>共 ${courses.length} 门课</small></div>
          <div class="ai-st-live-ops">
            <button type="button" class="outline" data-st-act="ai-import">AI 导课表</button>
            <button type="button" class="outline" data-st-act="go-schedule">完整课表</button>
          </div>
        </div>
        <div class="ai-st-day-row">${dayPills}</div>
        <div class="ai-st-course-list">${listHtml}</div>
      </div>`;

    host.querySelectorAll("[data-st-day]").forEach(btn => {
      btn.onclick = () => {
        studioSchedDay = Number(btn.dataset.stDay);
        renderStudioSchedulePane(host);
      };
    });
    host.querySelector('[data-st-act="ai-import"]')?.addEventListener("click", () => $("schedImportImgBtn")?.click());
    host.querySelector('[data-st-act="go-schedule"]')?.addEventListener("click", () => go("schedule"));
  };

  const renderStudioTasksPane = host => {
    const list = Array.isArray(tasks) ? tasks : [];
    const pending = list.filter(t => t.status !== "completed");
    const done = list.filter(t => t.status === "completed");

    const rowsHtml = list.length
      ? list.slice(0, 25).map(t => `
          <label class="ai-st-task-row${t.status === "completed" ? " is-done" : ""}">
            <input type="checkbox" data-st-task-id="${t.id}" ${t.status === "completed" ? "checked" : ""}>
            <div>
              <b>${schedEsc(t.title || "")}</b>
              ${t.due_date ? `<small>截止：${schedEsc(t.due_date)}</small>` : ""}
            </div>
          </label>`).join("")
      : `<div class="ai-st-empty">当前没有待办事项，可在上方快速添加</div>`;

    host.innerHTML = `
      <div class="ai-st-live-card">
        <div class="ai-st-live-head">
          <div><b>我的待办清单</b><small>待处理 ${pending.length} · 已完成 ${done.length}</small></div>
          <button type="button" class="outline" data-st-act="go-tasks">全部待办</button>
        </div>
        <form id="aiStudioQuickTaskForm" class="ai-st-task-form">
          <input id="aiStudioQuickTaskInput" placeholder="快速新增一条待办…" maxlength="120" required>
          <button type="submit" class="primary">添加</button>
        </form>
        <div class="ai-st-task-list">${rowsHtml}</div>
      </div>`;

    host.querySelector('[data-st-act="go-tasks"]')?.addEventListener("click", () => go("tasks"));
    host.querySelector("#aiStudioQuickTaskForm")?.addEventListener("submit", async e => {
      e.preventDefault();
      const inp = host.querySelector("#aiStudioQuickTaskInput");
      const title = String(inp?.value || "").trim();
      if (!title) return;
      try {
        await api("/tasks", { method: "POST", body: JSON.stringify({ title, due_date: "" }) });
        tasks = await api("/tasks"); tasksFullLoaded = true;
        render_tasks();
        render_home();
        renderStudioTasksPane(host);
        toast("已加入待办");
      } catch { toast("添加失败，请先登录"); }
    });
    host.querySelectorAll("[data-st-task-id]").forEach(cb => {
      cb.onchange = async () => {
        const id = Number(cb.dataset.stTaskId);
        const status = cb.checked ? "completed" : "pending";
        try {
          await api("/tasks/" + id, { method: "PATCH", body: JSON.stringify({ status }) });
          tasks = await api("/tasks"); tasksFullLoaded = true;
          render_tasks();
          render_home();
          renderStudioTasksPane(host);
        } catch {
          cb.checked = !cb.checked;
          toast("状态更新失败");
        }
      };
    });
  };

  const renderActiveStudioTab = (tab, opts = {}) => {
    activeTab = tab || "parser";
    $("aiStudioTabs")?.querySelectorAll(".ai-st-tab[data-studio-tab]").forEach(b => {
      const on = b.dataset.studioTab === activeTab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      if (on) {
        try { b.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" }); } catch {}
      }
    });

    const mount = $("aiStudioMount");
    const live = $("aiStudioLivePane");
    if (!mount || !live) return;

    restoreMountedPanel();

    if (PORTAL_MAP[activeTab]) {
      live.classList.add("hide");
      live.innerHTML = "";
      mount.classList.remove("hide");
      const spec = PORTAL_MAP[activeTab];
      const homeSec = $(spec.pageId);
      const panel = homeSec?.querySelector(".ct-page-panel");
      if (panel) {
        mount.innerHTML = "";
        mount.appendChild(panel);
        mountedToolKey = activeTab;
        mountedPanelEl = panel;
      }
      spec.init(opts);
      requestAnimationFrame(() => window.sync_nav_sliders?.());
    } else {
      mount.classList.add("hide");
      live.classList.remove("hide");
      if (activeTab === "schedule") renderStudioSchedulePane(live);
      else if (activeTab === "tasks") renderStudioTasksPane(live);
    }
  };

  window.open_ai_studio = (tab = activeTab || "parser", opts = {}) => {
    if (cur_page !== "ai") go("ai");
    studioOpen = true;
    $("aiWorkspace")?.classList.add("studio-open");
    $("aiStudioDrawer")?.classList.remove("hide");
    $("aiStudioBackdrop")?.classList.remove("hide");
    { const ts = $("toggleAiStudio"); if (ts) { ts.classList.add("is-active"); ts.dataset.tone = "primary"; } }
    renderActiveStudioTab(tab, opts);
  };

  window.close_ai_studio = (silent = false) => {
    if (!studioOpen && !mountedToolKey) return;
    studioOpen = false;
    restoreMountedPanel();
    $("aiWorkspace")?.classList.remove("studio-open");
    $("aiStudioDrawer")?.classList.add("hide");
    $("aiStudioBackdrop")?.classList.add("hide");
    { const ts = $("toggleAiStudio"); if (ts) { ts.classList.remove("is-active"); delete ts.dataset.tone; } }
    if (!silent) requestAnimationFrame(() => window.sync_nav_sliders?.());
  };

  window.refresh_ai_studio_live = () => {
    if (!studioOpen) return;
    const live = $("aiStudioLivePane");
    if (!live || live.classList.contains("hide")) return;
    if (activeTab === "schedule") renderStudioSchedulePane(live);
    else if (activeTab === "tasks") renderStudioTasksPane(live);
  };

  $("toggleAiStudio")?.addEventListener("click", () => {
    if (studioOpen) window.close_ai_studio();
    else window.open_ai_studio(activeTab || "parser");
  });
  $("closeAiStudio")?.addEventListener("click", () => window.close_ai_studio());
  $("aiStudioBackdrop")?.addEventListener("click", () => window.close_ai_studio());
  $("aiStudioTabs")?.addEventListener("click", e => {
    const btn = e.target.closest(".ai-st-tab[data-studio-tab]");
    if (btn) renderActiveStudioTab(btn.dataset.studioTab);
  });

  // 双向联调：一键把当前工具舱内容带入 AI 对话输入框
  $("aiStudioSendToAi")?.addEventListener("click", () => {
    let prompt = "";
    if (activeTab === "parser") {
      const txt = ($("noticeParserText")?.value || "").trim();
      prompt = txt ? `请帮我解读以下群通知并提取关键办理步骤与截止时间：\n${txt.slice(0, 600)}` : "请帮我拆解一下最近需要注意的校园通知重点与待办事项。";
    } else if (activeTab === "academic") {
      const gpaVal = $("eligGpa")?.value || "";
      prompt = gpaVal ? `我目前 GPA 为 ${gpaVal}，请结合西安文理学院制度帮我分析学位授予风险和可申报的奖助学金方案。` : "请结合西安文理学院规定，帮我说明 GPA 绩点计算规则与奖学金申报条件。";
    } else if (activeTab === "guide") {
      const activeGuide = $("guideTabs")?.querySelector(".pill-btn.active")?.textContent?.trim() || "校园事务";
      prompt = `我想办理「${activeGuide}」，请列出最关键的材料清单、审批部门和注意事项。`;
    } else if (activeTab === "schedtools" || activeTab === "schedule") {
      prompt = "请结合我当前的个人课表和作息时间，帮我梳理今天与本周的课程安排和空闲时段建议。";
    } else if (activeTab === "tasks") {
      const pending = (Array.isArray(tasks) ? tasks : []).filter(t => t.status !== "completed");
      prompt = pending.length
        ? `我当前有 ${pending.length} 条未完成待办（${pending.slice(0, 4).map(t => t.title).join("、")}），请帮我按轻重缓急安排处理顺序。`
        : "我目前待办都已清空，请提醒我本学期近期有哪些常见的教务/学工重要时间节点。";
    }
    const qEl = $("question");
    if (qEl && prompt) {
      qEl.value = prompt;
      qEl.dispatchEvent(new Event("input", { bubbles: true }));
      if (window.innerWidth <= 1023) window.close_ai_studio();
      qEl.focus();
      toast("已填入当前工具上下文，点发送即可让 AI 深度分析");
    }
  });
})();

/* ---- v1.144 快捷指令面板（配合方案一：所有校规/联网/课表均由 AI 后台全自动判断，前端零繁琐开关） ---- */
(function init_ai_slash_commands() {
  const setNativeSeg = (targetId, val) => {
    const sel = $(targetId);
    if (sel) {
      sel.value = val;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      window.sync_ai_preset_from_native?.();
    }
  };

  const SLASH_COMMANDS = [
    { cmd: "/解题", label: "拍照/文字解题", icon: "i-edit", desc: "支持文字题、拍题图与习题文档，分步详细推导并规范渲染公式", fill: "/解题 " },
    { cmd: "/查校规", label: "查校规", icon: "i-book", desc: "自动检索本校 117 份正式制度并必要时联网核验官网", fill: "请结合西安文理学院正式制度，告诉我：", model: "deepseek-flash" },
    { cmd: "/对比制度", label: "对比制度", icon: "i-sliders", desc: "横向对比两项制度或奖学金的申请条件与限制", fill: "请用清晰表格对比以下两项制度的申请条件、标准和注意事项：", model: "deepseek-v4-pro" },
    { cmd: "/算绩点", label: "算绩点", icon: "i-award", desc: "按本校五分制精确核算 GPA、学位余量与奖助资格", fill: "帮我按学校五分制精确核算 GPA 并评估学位和奖学金资格，并生成导入确认卡：" },
    { cmd: "/写申请书", label: "写申请书", icon: "i-edit", desc: "结合本校规定起草缓考、转专业或休学正式申请", fill: "请依据学校相关规定，帮我起草一份格式规范的申请书并附材料清单，事由如下：", model: "deepseek-v4-pro" },
    { cmd: "/拆通知", label: "拆通知", icon: "i-sparkles", desc: "打开群通知拆解工具，一键提取待办与截止时间", action: () => window.open_ai_studio?.("parser") },
    { cmd: "/导课表", label: "导课表", icon: "i-calendar", desc: "打开 AI 智能导课表，支持原版 PDF、表格与截图", action: () => { go("schedule"); setTimeout(() => $("schedImportImgBtn")?.click() || $("scheduleAiImportDialog")?.showModal(), 120); } },
    { cmd: "/查空档", label: "查空档与早八", icon: "i-clock", desc: "AI 自动读取个人课表，分析早八分布与自习空档", fill: "请读取我的个人课表，帮我分析本周课程安排、早八分布以及适合去图书馆自习的空档时段。" }
  ];

  const qEl = $("question");
  const menuEl = $("aiSlashMenu");
  let activeIdx = 0;
  let visibleCmds = [];

  const closeSlash = () => {
    menuEl?.classList.add("hide");
    visibleCmds = [];
  };
  window.__closeAiSlashMenu = closeSlash;

  const applySlashCmd = (item) => {
    closeSlash();
    if (!item) return;
    if (typeof item.action === "function") {
      if (qEl && qEl.value.trim().startsWith("/")) { qEl.value = ""; auto_resize_question(); }
      item.action();
      return;
    }
    if (item.model) setNativeSeg("aiModel", item.model);
    if (qEl) {
      qEl.value = item.fill || "";
      qEl.dispatchEvent(new Event("input", { bubbles: true }));
      auto_resize_question();
      qEl.focus();
    }
  };

  const renderSlashMenu = (filterText = "") => {
    if (!menuEl) return;
    const kw = String(filterText || "").replace(/^\/+/, "").trim().toLowerCase();
    visibleCmds = SLASH_COMMANDS.filter(c => !kw || c.cmd.toLowerCase().includes(kw) || c.label.toLowerCase().includes(kw) || c.desc.toLowerCase().includes(kw));
    if (!visibleCmds.length) { closeSlash(); return; }
    activeIdx = Math.min(activeIdx, visibleCmds.length - 1);
    menuEl.innerHTML = `<div class="ai-slash-head"><span>快捷指令</span><div class="ai-slash-head-right"><small>↑↓ 选择 · Enter 确认</small><button type="button" class="ai-slash-close" aria-label="关闭快捷指令" title="关闭">×</button></div></div>` +
      visibleCmds.map((c, i) => `
        <button type="button" class="ai-slash-item${i === activeIdx ? " is-active" : ""}" data-slash-idx="${i}" role="option">
          <span class="ai-slash-ico"><svg class="ico" aria-hidden="true"><use href="#${c.icon}"/></svg></span>
          <span class="ai-slash-body">
            <span class="ai-slash-title">${esc(c.label)}</span>
            <span class="ai-slash-desc">${esc(c.desc)}</span>
          </span>
        </button>
      `).join("");
    menuEl.classList.remove("hide");
  };

  qEl?.addEventListener("input", () => {
    const val = qEl.value;
    if (val.startsWith("/") && !val.includes("\n") && val.length <= 16) {
      activeIdx = 0;
      window.__closeAskAttachPop?.();
      renderSlashMenu(val);
    } else {
      closeSlash();
    }
  });

  qEl?.addEventListener("keydown", e => {
    if (!menuEl || menuEl.classList.contains("hide") || !visibleCmds.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      activeIdx = (activeIdx + 1) % visibleCmds.length;
      renderSlashMenu(qEl.value);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      activeIdx = (activeIdx - 1 + visibleCmds.length) % visibleCmds.length;
      renderSlashMenu(qEl.value);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      applySlashCmd(visibleCmds[activeIdx]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeSlash();
    }
  });

  menuEl?.addEventListener("click", e => {
    if (e.target.closest?.(".ai-slash-close")) {
      e.stopPropagation();
      closeSlash();
      return;
    }
    const btn = e.target.closest("[data-slash-idx]");
    if (!btn) return;
    applySlashCmd(visibleCmds[Number(btn.dataset.slashIdx)]);
  });

  $("askSlashMenuTrigger")?.addEventListener("click", e => {
    e.stopPropagation();
    window.__closeAskAttachPop?.();
    if (menuEl && !menuEl.classList.contains("hide")) {
      closeSlash();
      return;
    }
    activeIdx = 0;
    renderSlashMenu("");
    qEl?.focus();
  });

  document.addEventListener("pointerdown", e => {
    if (!menuEl || menuEl.classList.contains("hide")) return;
    const isTrigger = e.target === $("askSlashMenuTrigger") || e.target.closest?.("#askSlashMenuTrigger");
    const isTextarea = e.target === qEl;
    if (isTextarea && !(qEl?.value || "").startsWith("/")) {
      closeSlash();
      return;
    }
    if (!menuEl.contains(e.target) && !isTrigger && !isTextarea) closeSlash();
  }, { passive: true });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && menuEl && !menuEl.classList.contains("hide")) closeSlash();
  });
  $("messages")?.addEventListener("scroll", () => {
    if (menuEl && !menuEl.classList.contains("hide")) closeSlash();
  }, { passive: true });
})();

/* =========================================================
   学业自习室（StudyDesk）宿主桥接
   - 懒加载 iframe（首次进入才下载 6.7MB 题库，不拖慢主站首屏）
   - postMessage：主题 / token / 登出 / 强制落盘
   - 原生工具条（学科 / 视图 / 搜索 / 模式 / 筛选 / 答题卡 / 结算 / 重置 / Aa）
     通过 xz-cmd 驱动 iframe 内部函数，iframe 用 sd-state 回传当前状态
   - 高度自适应：iframe 上报内容高度，宿主整页随内容增长（只保留一条滚动条）
   - 浮层双模：打开答题卡/筛选/结算/Aa 时切到视口高度模式并锁滚动，关闭后恢复
   - 离开页面不销毁 iframe，切回秒开
   ========================================================= */
let study_loaded = false;
let study_ready = false;
let study_state = null;
let study_search_timer = null;
let study_ro = null;
let study_overlay = false;

const STUDY_SYNC_TEXT = {
  idle: "同步：本地",
  syncing: "同步中…",
  synced: "已同步",
  offline: "同步失败（已存本地）",
  "local-only": "同步：本地",
  "too-large": "数据过大，仅本地"
};

function study_el(id) { return document.getElementById(id); }

function study_escape(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function study_post(msg) {
  const f = study_el("studyFrame");
  if (!f || !f.contentWindow) return;
  try { f.contentWindow.postMessage(Object.assign({ source: "xz-host" }, msg), window.location.origin); } catch (e) {}
}

function study_cmd(cmd, value) { study_post({ type: "xz-cmd", cmd: cmd, value: value }); }

function study_set_sync(state, detail) {
  const pill = study_el("studySyncPill");
  if (!pill) return;
  pill.dataset.state = state;
  pill.textContent = STUDY_SYNC_TEXT[state] || state;
  if (detail) pill.title = "同步状态：" + detail;
}

function study_show(el, on) { if (el) el.classList.toggle("hide", !on); }

/* ---------- 高度自适应 ---------- */
function study_set_height(h) {
  const f = study_el("studyFrame");
  if (!f) return;
  const px = Math.max(320, Math.ceil(h || 0));
  if (study_overlay) return; // 浮层打开时由 study_set_viewport 接管
  if (Math.abs((parseInt(f.style.height, 10) || 0) - px) > 1) f.style.height = px + "px";
  /* 高度变化不补偿滚动：iframe 顶面位置由其上方内容决定，不受自身高度影响；
     视图切换后的新内容与旧滚动偏移无关，交给浏览器自然钳制即可 */
}

function study_set_viewport(on) {
  const f = study_el("studyFrame");
  if (!f) return;
  study_overlay = !!on;
  if (on) {
    f.style.height = window.innerHeight + "px";
    document.documentElement.classList.add("study-lock");
  } else {
    document.documentElement.classList.remove("study-lock");
    const h = parseInt(f.dataset.contentH || "480", 10);
    f.style.height = (h || 480) + "px";
    // 浮层期间内容高度可能已变，向 iframe 重新要一次真实高度
    study_post({ type: "xz-measure" });
  }
}

function study_on_resize() {
  if (study_overlay) {
    const f = study_el("studyFrame");
    if (f) f.style.height = window.innerHeight + "px";
  }
}
window.addEventListener("resize", study_on_resize);

/* ---------- 工具条状态同步 ---------- */
function study_apply_state(st) {
  if (!st || typeof st !== "object") return;
  study_state = st;
  const sel = study_el("studySubject");
  if (sel) {
    if (!sel.dataset.ready) {
      sel.innerHTML = (st.subjects || []).map(s => `<option value="${study_escape(s.id)}">${study_escape(s.name)}</option>`).join("");
      sel.dataset.ready = "1";
      sel.classList.remove("hide");
      if (typeof enhance_selects === "function") enhance_selects(study_el("studyBar"));
    }
    if (study_pending_subject && !study_ready) sel.value = study_pending_subject;
    else if (st.subjectId && sel.value !== st.subjectId) sel.value = st.subjectId;
  }
  document.querySelectorAll("#studyViews [data-view]").forEach(btn => {
    const v = btn.dataset.view;
    const avail = (v !== "kb" || !!st.hasKb) && (v !== "papers" || st.paperCount > 0);
    btn.classList.toggle("hide", !avail);
    const on = v === st.view;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  const quiz = !!st.quiz;
  const kbMode = st.view === "kb" && !!st.hasKb;
  study_show(study_el("studyModeSeg"), quiz);
  study_show(study_el("studyKbSeg"), kbMode);
  // 桌面端次级操作 + 手机端「更多」浮层内的同名项同步显隐
  document.querySelectorAll("#studyPage [data-study-cmd]").forEach(btn => {
    const c = btn.dataset.studyCmd;
    let on = true;
    if (c === "filter" || c === "sheet") on = quiz;
    else if (c === "result" || c === "reset") on = !!st.canResult;
    btn.classList.toggle("hide", !on);
  });
  study_show(study_el("studySubbar"), quiz || kbMode);
  study_show(study_el("studyMore"), quiz || kbMode);
  document.querySelectorAll("#studyModeSeg [data-mode]").forEach(btn => btn.classList.toggle("active", btn.dataset.mode === st.studyMode));
  document.querySelectorAll("#studyKbSeg [data-kbm]").forEach(btn => btn.classList.toggle("active", btn.dataset.kbm === st.kbExpandMode));
  if (typeof window.sync_nav_sliders === "function") window.sync_nav_sliders();
  const input = study_el("studySearch");
  if (input) {
    const ph = st.searchKind === "kb" ? "搜索知识点、公式或考点…" : "搜题干、知识点或题号…";
    if (input.placeholder !== ph) input.placeholder = ph;
    if (document.activeElement !== input && input.value !== (st.search || "")) input.value = st.search || "";
    study_show(study_el("studySearchClear"), !!input.value);
  }
  if (typeof sync_xz_select === "function") sync_xz_select(study_el("studySubject"));
  if (st.size) {
    const revMap = { sm: "-1", md: "0", lg: "1" };
    const lvl = revMap[st.size];
    if (lvl !== undefined) {
      try { localStorage.setItem(STUDY_FONT_KEY, lvl); } catch (e) {}
      study_apply_font(lvl);
    }
  }
}

/* ---------- 阅读字号：原版「Aa」椭圆胶囊，点一下循环切换 ---------- */
const STUDY_FONT_KEY = "xz_study_font";
const STUDY_FONT_CYCLE = ["0", "1", "-1"]; // 标准 → 大 → 小 → 标准
const STUDY_FONT_MAP = { "-1": "sm", "0": "md", "1": "lg" };
const STUDY_FONT_LABEL = { "-1": "小", "0": "标准", "1": "大" };

function study_font_level() {
  try {
    const v = localStorage.getItem(STUDY_FONT_KEY);
    return v === "-1" || v === "1" ? v : "0";
  } catch (e) { return "0"; }
}

function study_apply_font(level) {
  const label = STUDY_FONT_LABEL[level] || "标准";
  document.querySelectorAll("#studyFontSeg [data-sfont], #studyMobFontSeg [data-sfont]").forEach(b => {
    const on = b.dataset.sfont === String(level);
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  ["studyFontSeg", "studyMobFontSeg"].forEach(id => {
    const seg = study_el(id);
    seg?.setAttribute("aria-label", "阅读字号，当前" + label);
    seg?.__xzSlider?.sync(false, true);
  });
}

function study_set_font(level) {
  try { localStorage.setItem(STUDY_FONT_KEY, level); } catch (e) {}
  study_apply_font(level);
  study_cmd("size", STUDY_FONT_MAP[level] || "md");
}

function study_cycle_font() {
  const cur = study_font_level();
  const next = STUDY_FONT_CYCLE[(STUDY_FONT_CYCLE.indexOf(cur) + 1) % STUDY_FONT_CYCLE.length];
  study_set_font(next);
  return next;
}

/* 首进 / 重载统一加载状态：iframe load 只记日志，等可用内容就绪（sd-ready）再同一帧展示并收起占位；
   2 秒后提示正在加载的具体内容；8 秒后给出重试 / 回到总览；致命失败（sd-fatal）直接展示 iframe 错误页 */
let study_load_seq = 0, study_load_t2 = 0, study_load_t8 = 0;
let study_progress_text = "", study_pending_subject = "", study_pending_view = "", study_fatal = false;
function study_loading_text(text) {
  const el = study_el("studyLoadingText");
  if (el && text) el.textContent = text;
}
function study_loading_actions(show) {
  const box = study_el("studyLoadingActions");
  if (box) box.classList.toggle("hide", !show);
}
function study_begin_loading() {
  const seq = ++study_load_seq;
  const loading = study_el("studyLoading");
  if (loading) loading.classList.remove("is-done");
  study_loading_actions(false);
  study_progress_text = "";
  study_loading_text("正在加载学科目录…");
  clearTimeout(study_load_t2); clearTimeout(study_load_t8);
  study_load_t2 = setTimeout(() => {
    if (seq !== study_load_seq) return;
    study_loading_text(study_progress_text || "正在加载学科目录与内容…");
  }, 2000);
  study_load_t8 = setTimeout(() => {
    if (seq !== study_load_seq) return;
    study_loading_text("加载时间较长，请检查网络后重试");
    study_loading_actions(true);
  }, 8000);
}
function study_finish_loading() {
  ++study_load_seq;
  clearTimeout(study_load_t2); clearTimeout(study_load_t8);
  study_loading_actions(false);
  const loading = study_el("studyLoading");
  if (loading) loading.classList.add("is-done");
}
function study_open() {
  const f = study_el("studyFrame");
  if (!f) return;
  if (!study_loaded) {
    const src = f.dataset.src || "studydesk/";
    f.addEventListener("load", () => { try { console.debug("[study] iframe load"); } catch (e) {} }, { once: true });
    study_ready = false;
    study_fatal = false;
    study_begin_loading();
    f.src = src;
    study_loaded = true;
  } else if (!study_ready && !study_fatal) {
    study_begin_loading();
  }
  // 每次进入都重新下发会话（token 可能已刷新）
  if (study_ready) study_send_init();
}

function study_send_init() {
  study_post({
    type: "xz-init",
    token: token || "",
    apiBase: api_base || "/api",
    dark: document.documentElement.classList.contains("dark"),
    size: STUDY_FONT_MAP[study_font_level()] || "md"
  });
}

function study_reload() {
  const f = study_el("studyFrame");
  if (!f) return;
  study_fatal = false;
  study_ready = false;
  study_state = null;
  study_overlay = false;
  document.documentElement.classList.remove("study-lock");
  f.classList.remove("is-ready");
  f.style.height = "480px";
  f.dataset.contentH = "480";
  study_begin_loading();
  f.src = (f.dataset.src || "studydesk/") + "?t=" + Date.now();
  study_loaded = true;
}

function study_toggle_fullscreen() {
  const page = study_el("studyPage");
  if (!page) return;
  const on = page.classList.toggle("is-fullscreen");
  const btn = study_el("studyFullscreenBtn");
  if (btn) btn.querySelector("span")?.replaceChildren(document.createTextNode(on ? "退出全屏" : "全屏"));
  document.body.style.overflow = on ? "hidden" : "";
}

window.addEventListener("message", ev => {
  const f = study_el("studyFrame");
  if (!f || ev.source !== f.contentWindow || ev.origin !== window.location.origin) return;
  const d = ev && ev.data;
  if (!d || typeof d !== "object" || d.source !== "studydesk") return;
  if (d.type === "sd-content-ready") {
    /* 第三轮内容就绪遥测：只记录页面类型/匿名序号/耗时/结果，不含用户、题干、笔记或搜索内容；不阻塞渲染与同步 */
    try {
      const rec = {
        page: String(d.page || "").slice(0, 16),
        attempt: (d.attemptId !== undefined ? d.attemptId : (d.attempt !== undefined ? d.attempt : d.seq)),
        result: String(d.result || "ok").slice(0, 24),
        timings: (d.timings && typeof d.timings === "object") ? d.timings : {},
        at: Math.round(performance.now())
      };
      const log = (window.__studyContentReadyLog || (window.__studyContentReadyLog = []));
      log.push(rec);
      if (log.length > 60) log.splice(0, log.length - 60);
      if (window.console && console.debug) console.debug("[study-v3] content-ready", rec);
    } catch (e) {}
  } else if (d.type === "sd-progress") {
    study_progress_text = typeof d.label === "string" && d.label ? d.label : "";
    if (study_progress_text && !study_ready && !study_fatal) study_loading_text(study_progress_text);
  } else if (d.type === "sd-ready") {
    study_fatal = false;
    study_ready = true;
    study_el("studyFrame")?.classList.add("is-ready");
    study_finish_loading();
    study_send_init();
    study_set_sync(d.cloud ? "syncing" : "local-only");
    /* 加载中用户切换的学科/视图只保留最后一次意图，就绪后补发 */
    if (study_pending_subject) {
      const want = study_pending_subject; study_pending_subject = "";
      if (!study_state || study_state.subjectId !== want) study_cmd("subject", want);
    }
    if (study_pending_view) {
      const want = study_pending_view; study_pending_view = "";
      if (!study_state || study_state.view !== want) study_cmd("view", want);
    }
  } else if (d.type === "sd-fatal") {
    /* 清单/目标科不可用：直接展示 iframe 错误页，不进入正常 ready */
    study_fatal = true;
    study_ready = false;
    study_el("studyFrame")?.classList.add("is-ready");
    study_finish_loading();
    study_pending_subject = ""; study_pending_view = "";
    study_set_sync("offline", (d && d.message) || "内容加载失败");
  } else if (d.type === "sd-state") {
    study_apply_state(d);
  } else if (d.type === "sd-sync-status") {
    study_set_sync(d.state, d.detail);
  } else if (d.type === "sd-height") {
    const f = study_el("studyFrame");
    if (f) f.dataset.contentH = String(Math.max(320, Math.ceil(d.h || 0)));
    study_set_height(d.h);
  } else if (d.type === "sd-overlay") {
    study_set_viewport(!!d.open);
  } else if (d.type === "sd-scroll-to") {
    study_scroll_to(d.y);
  } else if (d.type === "sd-wheel") {
    study_wheel(d);
  }
});

/* iframe 内滚轮转发：宿主统一滚动（iframe 自身 overflow:hidden 不可滚动）。
   注意：宿主 html/body 是 overflow-x: clip，此时 window.scrollBy/scrollTo 会被浏览器忽略，
   必须直接写 documentElement.scrollTop 才能生效。 */
function study_wheel(d) {
  if (study_overlay) return; // 浮层打开时宿主已锁滚动
  let dy = Number(d.dy) || 0;
  if (d.mode === 1) dy *= 40;                     // 行
  else if (d.mode === 2) dy *= window.innerHeight; // 页
  const de = document.documentElement;
  const max = de.scrollHeight - de.clientHeight;
  if (max <= 0) return;
  const next = Math.min(max, Math.max(0, de.scrollTop + dy));
  if (next === de.scrollTop) return;
  de.scrollTop = next;
}

/* iframe 文档坐标 → 宿主文档坐标（避开吸顶工具条） */
function study_scroll_to(y) {
  const f = study_el("studyFrame");
  if (!f) return;
  const bar = study_el("studyBar");
  const de = document.documentElement;
  const base = f.getBoundingClientRect().top + de.scrollTop;
  const barH = bar ? bar.getBoundingClientRect().height + 16 : 0;
  const target = Math.max(0, base + (Number(y) || 0) - barH);
  de.scrollTop = target; // overflow-x:clip 下 scrollTo 无效，直接写 scrollTop
}

/* 把宿主滚动位置换算成 iframe 文档坐标回传，iframe 内的滚动记忆才准确 */
function study_report_scroll() {
  const f = study_el("studyFrame");
  if (!f || !study_ready) return;
  const de = document.documentElement;
  const base = f.getBoundingClientRect().top + de.scrollTop;
  const y = Math.max(0, Math.round(de.scrollTop - base));
  study_post({ type: "xz-scroll", y: y });
}
let study_scroll_raf = 0;
window.addEventListener("scroll", () => {
  if (study_scroll_raf) return;
  study_scroll_raf = requestAnimationFrame(() => {
    study_scroll_raf = 0;
    study_report_scroll();
  });
}, { passive: true });

// 离开页面时让 iframe 尽量把未同步改动推上去
window.addEventListener("pagehide", () => study_post({ type: "xz-flush" }));
document.addEventListener("visibilitychange", () => { if (document.hidden) study_post({ type: "xz-flush" }); });

function study_close_more() {
  const pop = study_el("studyMorePop"), btn = study_el("studyMoreBtn");
  if (pop) pop.classList.remove("open");
  if (btn) btn.setAttribute("aria-expanded", "false");
}

/* 复用主站的滑动玻璃胶囊引擎（与侧边栏 / 底栏 / AI 模式切换同一套） */
function study_bind_sliders() {
  const bind = window.bind_nav_slider;
  if (typeof bind !== "function") return;
  bind(study_el("studyViews"), ".pill-btn", ".pill-btn.active", "is-blue");
  bind(study_el("studyModeSeg"), ".ai-seg-btn", ".ai-seg-btn.active", "is-blue");
  bind(study_el("studyKbSeg"), ".ai-seg-btn", ".ai-seg-btn.active", "is-blue");
  ["studyFontSeg", "studyMobFontSeg"].forEach(id => {
    const seg = study_el(id);
    if (seg && window.XZSlider) window.XZSlider.bind(seg, "button", "button.active", "is-blue");
  });
}

function study_init_toolbar() {
  if (!study_el("studyPage")) return;
  // 学科切换
  study_el("studySubject")?.addEventListener("change", e => {
    const want = e.target.value;
    if (!study_ready) { study_pending_subject = want; return; }
    study_cmd("subject", want);
  });
  // 视图页签
  study_el("studyViews")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-view]");
    if (!btn || btn.classList.contains("hide")) return;
    // 乐观即时切选中态：蓝滑块与文字同帧响应，不等 iframe 渲染/回传，杜绝先闪底色再慢一步滑过去
    const want = btn.dataset.view;
    document.querySelectorAll("#studyViews [data-view]").forEach(b => {
      const on = b === btn;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    study_el("studyViews")?.__xzSlider?.sync(false, true);
    if (!study_ready) { study_pending_view = want; return; }
    study_cmd("view", want);
  });
  // 加载占位上的操作：重试加载 / 回到总览
  study_el("studyLoadingRetry")?.addEventListener("click", () => {
    study_pending_subject = ""; study_pending_view = "";
    study_reload();
  });
  study_el("studyLoadingBack")?.addEventListener("click", () => {
    if (study_ready) {
      if (study_state && study_state.view !== "overview") study_cmd("view", "overview");
      return;
    }
    study_pending_view = "overview";
    study_reload();
  });
  // 练习模式
  study_el("studyModeSeg")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-mode]");
    if (btn) study_cmd("mode", btn.dataset.mode);
  });
  // 讲义展开
  study_el("studyKbSeg")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-kbm]");
    if (btn) study_cmd("kbMode", btn.dataset.kbm);
  });
  // 搜索（防抖）
  const input = study_el("studySearch");
  if (input) {
    input.addEventListener("input", () => {
      study_show(study_el("studySearchClear"), !!input.value);
      clearTimeout(study_search_timer);
      const val = input.value;
      study_search_timer = setTimeout(() => study_cmd("search", val), 200);
    });
    input.addEventListener("keydown", e => {
      if (e.key === "Escape" && input.value) {
        input.value = "";
        study_show(study_el("studySearchClear"), false);
        clearTimeout(study_search_timer);
        study_cmd("clearSearch");
      }
    });
  }
  study_el("studySearchClear")?.addEventListener("click", () => {
    if (input) input.value = "";
    study_show(study_el("studySearchClear"), false);
    clearTimeout(study_search_timer);
    study_cmd("clearSearch");
    input?.focus();
  });
  // 次级操作（桌面端按钮 + 手机端「更多」浮层项共用同一套 data-study-cmd）
  const CMDS = { filter: "filter", sheet: "sheet", result: "result", reset: "reset", appear: "appear", export: "export", backup: "backup" };
  study_el("studyPage")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-study-cmd]");
    if (!btn || btn.classList.contains("hide")) return;
    const cmd = CMDS[btn.dataset.studyCmd];
    if (!cmd) return;
    study_close_more();
    study_cmd(cmd);
  });
  // 阅读字号：A- / A / A+ 三档分段，点选即生效（手机更多菜单内点选不收起浮层）
  ["studyFontSeg", "studyMobFontSeg"].forEach(id => {
    study_el(id)?.addEventListener("click", e => {
      const btn = e.target.closest("[data-sfont]");
      if (!btn) return;
      e.stopPropagation();
      study_set_font(btn.dataset.sfont);
    });
  });
  // 手机端「更多」浮层（复用主站 .doc-m-pop 外观）
  study_el("studyMoreBtn")?.addEventListener("click", e => {
    e.stopPropagation();
    const pop = study_el("studyMorePop"), btn = study_el("studyMoreBtn");
    if (!pop || !btn) return;
    const open = !pop.classList.contains("open");
    pop.classList.toggle("open", open);
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  });
  document.addEventListener("click", e => {
    const more = study_el("studyMore");
    if (more && !more.contains(e.target)) study_close_more();
  });
  study_el("studyReloadBtn")?.addEventListener("click", study_reload);
  study_el("studyFullscreenBtn")?.addEventListener("click", study_toggle_fullscreen);
  study_bind_sliders();
  study_apply_font(study_font_level());
}
study_init_toolbar();

/* 任务 4.5：悬停 / 键盘聚焦 / 触摸自习室入口时，以低优先级预热入口 HTML 与轻量目录索引（每页最多一次、使用最终 URL）。
   不预取任何整科/整卷；saveData / prefers-reduced-data / 已进入或正在加载自习室时跳过，不改变首屏关键请求 */
let study_prewarm_state = 0; // 0 未触发；1 已触发；-1 跳过（省流量或已在自习室）
function study_prewarm() {
  if (study_prewarm_state !== 0) return;
  if (cur_page === "study" || study_loaded || study_ready) { study_prewarm_state = -1; return; }
  let skip = false;
  try {
    if (navigator.connection && navigator.connection.saveData) skip = true;
    if (!skip && navigator.connection) {
      const et = String(navigator.connection.effectiveType || "");
      if (et === "slow-2g" || et === "2g") skip = true;
    }
    if (!skip && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-data: reduce)").matches) skip = true;
  } catch (e) {}
  if (skip) { study_prewarm_state = -1; return; }
  if (navigator.onLine === false) return; // 离线不标记，恢复联网后再次悬停/聚焦可重试
  study_prewarm_state = 1;
  const seen = new Set();
  const warm = path => {
    let href;
    try { href = new URL(path, document.baseURI).href; } catch (e) { return; }
    if (seen.has(href)) return;
    seen.add(href);
    try {
      const p = fetch(href, { priority: "low", credentials: "same-origin" });
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch (e) {}
  };
  /* 入口已知映射：按本地保存/默认学科直接暖最终哈希目录；不再预热固定 catalog/index.json（与启动实际请求不一致） */
  const map = (window.__XZ_STUDY_CATALOGS && typeof window.__XZ_STUDY_CATALOGS === "object") ? window.__XZ_STUDY_CATALOGS : {};
  let sid = "";
  try {
    const raw = localStorage.getItem("studydesk_screen_v2");
    if (raw) { const saved = JSON.parse(raw); sid = saved && saved.ui && saved.ui.subjectId || ""; }
    if (!sid) sid = localStorage.getItem("sd_subject") || "";
  } catch (e) {}
  if (!sid || !map[sid]) sid = map.phys_c2 ? "phys_c2" : (Object.keys(map)[0] || "");
  warm("studydesk/");
  if (sid && map[sid]) warm(map[sid]);
}
(function bind_study_prewarm() {
  const targets = document.querySelectorAll('[data-page="study"], [data-goto="study"]');
  targets.forEach(el => {
    el.addEventListener("pointerenter", study_prewarm);
    el.addEventListener("focusin", study_prewarm);
    el.addEventListener("touchstart", study_prewarm, { passive: true });
  });
})();

// 供安卓宿主安全读取快照：明确标记 tasksLoaded / scheduleLoaded，避免摘要启动时用空数组覆盖闹钟
window.__xzBuildNativeSyncPayload = function () {
  try {
    const s = (typeof schedState !== "undefined" && schedState && Array.isArray(schedState.courses)) ? schedState : null;
    const tLoaded = (typeof tasksFullLoaded !== "undefined") ? !!tasksFullLoaded : false;
    const t = (tLoaded && Array.isArray(tasks)) ? tasks : null;
    return JSON.stringify({
      schedule: s,
      scheduleLoaded: !!s,
      tasks: t || [],
      tasksLoaded: tLoaded
    });
  } catch (e) {
    return "";
  }
};

// 启动入口置于全部顶层声明之后，彻底消除 TDZ 顺序隐患（无需 setTimeout(0)）
(async () => {
  if (!token) {
    try { token = localStorage.getItem("xz_token") || ""; } catch {}
  }
  if (token) {
    await enter(true);
    return;
  }
  set_boot_progress(100, "校园服务已就绪，请登录 ✨", false);
  await finish_boot_gate(true);
})();
