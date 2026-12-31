const api_base = (window.XZ_CONFIG && window.XZ_CONFIG.API_BASE) || "/api";
/* T4 按需资源 URL 映射：由 index.html 内联清单注入（tools/sync-web-assets.mjs 生成）。
   懒加载分包按内容哈希换 URL，但 app.js 不内嵌这些哈希 → 只改懒加载文件时 app.js 自身 URL/缓存保持不变。 */
const __XZ_LAZY_ASSETS = (window.__XZ_LAZY_ASSETS && typeof window.__XZ_LAZY_ASSETS === "object") ? window.__XZ_LAZY_ASSETS : {};
const lazy_asset_url = (name, fallback) => __XZ_LAZY_ASSETS[name] || fallback || name;
const APP_CHUNK_SPECS = {
  ai: { file: "app-ai.js", flag: "__xzAiLoaded", label: "AI 问答模块" },
  schedule: { file: "app-schedule.js", flag: "__xzScheduleLoaded", label: "超级课表模块" },
  knowledge: { file: "app-knowledge.js", flag: "__xzKnowledgeLoaded", label: "校规制度库模块" },
  admin: { file: "app-admin.js", flag: "__xzAdminLoaded", label: "管理员模块" }
};
const __appChunkPromises = new Map();
function ensure_app_chunk(name, lowPriority = false) {
  const spec = APP_CHUNK_SPECS[name];
  if (!spec) return Promise.reject(new Error("未知模块: " + name));
  if (window[spec.flag]) return Promise.resolve(true);
  if (__appChunkPromises.has(name)) return __appChunkPromises.get(name);
  const pr = new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = lazy_asset_url(spec.file);
    sc.async = true;
    if (lowPriority) sc.fetchPriority = "low";
    sc.dataset.xzChunk = name;
    const timer = setTimeout(() => {
      try { sc.remove(); } catch {}
      __appChunkPromises.delete(name);
      reject(new Error(spec.label + "加载超时"));
    }, 12000);
    sc.onload = () => {
      clearTimeout(timer);
      if (window[spec.flag]) resolve(true);
      else { __appChunkPromises.delete(name); reject(new Error(spec.label + "初始化异常")); }
    };
    sc.onerror = () => {
      clearTimeout(timer);
      try { sc.remove(); } catch {}
      __appChunkPromises.delete(name);
      reject(new Error(spec.label + "加载失败"));
    };
    document.head.appendChild(sc);
  });
  __appChunkPromises.set(name, pr);
  return pr;
}
window.ensure_app_chunk = ensure_app_chunk;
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
    etag: String((homeSummary && homeSummary.etag) || ""),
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
let pending_ai_images = [];
let pending_ai_files = [];
const hidden_meta_block_re = /<!--\s*(?:AGENT_ACTIONS|SCHEDULE_ACTION|UI_META)[\s\S]*?(?:(?:AGENT_ACTIONS|SCHEDULE_ACTION|UI_META)?-->|$)/g;
function __friendly_boot_err(err, fallback) {
  const msg = String((err && err.message) || "").trim();
  if (!msg) return fallback;
  if (/[\u4e00-\u9fa5]/.test(msg)) return msg;
  if (/timeout|abort/i.test(msg)) return "网络响应超时";
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "网络连接失败";
  return fallback;
}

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
  if (!window.__xzAiLoaded) return;
  if (!chat_restored) {
    chat_restored = true;
    restore_chat_from_local();
    try {
      const savedDraft = localStorage.getItem(chat_draft_key_for());
      const qBox = $("question");
      if (savedDraft && qBox && !qBox.value) {
        qBox.value = savedDraft;
        auto_resize_question();
        if (typeof sync_ask_idle === "function") sync_ask_idle();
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
    const msgsEl = $("messages");
    const aiLoadingId = "xzAiChunkStatus";
    if (!window.__xzAiLoaded) {
      if (msgsEl && !$(aiLoadingId)) {
        const note = document.createElement("div");
        note.id = aiLoadingId;
        note.className = "empty xz-chunk-status";
        note.setAttribute("role", "status");
        note.textContent = "正在加载 AI 问答模块…";
        msgsEl.appendChild(note);
      }
      ensure_app_chunk("ai").then(() => {
        $(aiLoadingId)?.remove();
        ensure_chat_restored();
        ensure_katex();
      }).catch(err => {
        const note = $(aiLoadingId);
        if (note) {
          note.innerHTML = `${esc(__friendly_boot_err(err, "AI 问答模块加载失败"))} <button type="button" class="btn sm ghost" data-retry-chunk="ai">重试</button>`;
        }
        toast(__friendly_boot_err(err, "AI 问答模块加载失败") + "，请重试");
      });
    } else {
      $(aiLoadingId)?.remove();
      ensure_chat_restored();
      ensure_katex();
    }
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
    if (window.__xzScheduleLoaded) {
      if (typeof bind_schedule_events === "function") bind_schedule_events();
      if (typeof render_schedule_all === "function") render_schedule_all();
      window.ensure_sched_ui?.();
    } else {
      ensure_app_chunk("schedule").then(() => {
        if (window.__xzScheduleLoaded) {
          if (typeof bind_schedule_events === "function") bind_schedule_events();
          if (typeof render_schedule_all === "function") render_schedule_all();
          if (typeof load_schedule === "function") load_schedule();
          window.ensure_sched_ui?.();
        }
      }).catch(err => toast(__friendly_boot_err(err, "课表模块加载失败") + "，请重试"));
    }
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
    const timer = setTimeout(() => { if (!st.loaded) finish(false); }, 6000);
  });
  return st.promise;
}
window.ensure_page_css = ensure_page_css;
function __xzShouldSkipIdlePrefetch() {
  if (document.documentElement.classList.contains("xz-perf-lite")) return true;
  if (window.AndroidBridge && (window.AndroidBridge.getAppVersion || window.AndroidBridge.getSafeTopDp)) return true;
  try {
    if (typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 4) return true;
    const conn = navigator.connection;
    if (conn && (conn.saveData || conn.effectiveType === "slow-2g" || conn.effectiveType === "2g" || conn.effectiveType === "3g")) return true;
  } catch {}
  return false;
}
function __xzPrefetchHint(href, asType) {
  if (!href) return;
  try {
    const clean = href.split("?")[0];
    if (document.head.querySelector(`link[rel="prefetch"][data-xz-pf="${clean}"]`)) return;
    const l = document.createElement("link");
    l.rel = "prefetch";
    if (asType) l.as = asType;
    l.href = href;
    l.dataset.xzPf = clean;
    document.head.appendChild(l);
  } catch {}
}
let __pageCssPrefetchStarted = false;
function prefetch_page_css_lazy() {
  if (__pageCssPrefetchStarted || __xzShouldSkipIdlePrefetch()) return;
  __pageCssPrefetchStarted = true;
  const isAdmin = typeof me !== "undefined" && me && me.role === "admin";
  const hrefs = [...new Set(
    Object.entries(PAGE_CSS_FILES)
      .filter(([pg]) => isAdmin || (pg !== "users" && pg !== "analytics"))
      .map(([, href]) => href)
  )];
  /* 仅用 rel="prefetch" 预热 HTTP 缓存，避免空闲期插入 stylesheet 触发整页 CSSOM 重建 */
  const run = () => hrefs.forEach((href, i) => setTimeout(() => __xzPrefetchHint(href, "style"), i * 200));
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1200);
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
async function __revalidate_boot_summary(expectedToken, prevEtag = "") {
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
      if (earlyResp && earlyResp.status === 304) return;
      if (earlyResp && earlyResp.ok) {
        const parsed = await earlyResp.json().catch(() => null);
        if (parsed && parsed.me) summary = parsed;
      } else if (earlyResp && earlyResp.status === 401) {
        if (token === expectedToken) handle_session_expired(false);
        return;
      }
    }
    if (!summary && token === expectedToken) {
      const ctrl = new AbortController();
      const killer = setTimeout(() => ctrl.abort(), 12000);
      try {
        const resp = await fetch(api_base + "/sync/home", {
          method: "POST",
          signal: ctrl.signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
            ...(prevEtag ? { "If-None-Match": prevEtag } : {})
          }
        });
        if (resp.status === 304) return;
        if (resp.status === 401) {
          if (token === expectedToken) handle_session_expired(false);
          return;
        }
        if (resp.ok) {
          const parsed = await resp.json().catch(() => null);
          if (parsed && parsed.me) summary = parsed;
        } else {
          throw new Error("首页摘要刷新失败");
        }
      } finally {
        clearTimeout(killer);
      }
    }
    if (!token || token !== expectedToken) return;
    if (summary && summary.me) {
      me = summary.me;
      homeSummary = __build_home_summary(summary, homeSummary);
      if (summary.etag) homeSummary.etag = summary.etag;
      if (!homeSummary.scheduleFailed && summary.schedule) {
        api_prefetch.set("/schedule", summary.schedule);
        if (window.__xzScheduleLoaded && typeof window.__xzRealLoadSchedule === "function") {
          Promise.resolve(window.__xzRealLoadSchedule()).catch(() => {});
        } else if (!schedState.dirty) {
          __apply_schedule_snapshot(summary.schedule);
          schedSaveLocal();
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
      setTimeout(prefetch_page_css_lazy, 1800);
      setTimeout(prefetch_app_chunks_idle, 2400);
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
        void __revalidate_boot_summary(token, String(snap.etag || ""));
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
          if (earlyResp && earlyResp.status === 304) {
            const snap304 = read_boot_snap();
            if (snap304) {
              summary = {
                me: { id: snap304.uid, username: snap304.uname, display_name: snap304.dname || snap304.uname, role: snap304.role || "student" },
                stats: {
                  notices: Number(snap304.n) || 0,
                  pendingTasks: Number(snap304.p) || 0,
                  doneTasks: Number(snap304.d) || 0,
                  tasks: (Number(snap304.p) || 0) + (Number(snap304.d) || 0)
                },
                recentNotices: Array.isArray(snap304.recent) ? snap304.recent : [],
                schedule: null,
                partial: [],
                etag: String(snap304.etag || "")
              };
            } else {
              summary = await api("/sync/home", { method: "POST", timeoutMs: isBoot ? 12000 : 15000 });
            }
          } else if (earlyResp && earlyResp.ok) {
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
      if (summary.etag) homeSummary.etag = summary.etag;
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
      console.error("Boot auth/home error:", e);
      set_boot_progress(35, __friendly_boot_err(e, "网络连接异常") + "，请点击重试", true);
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
    const prefetchedSched = api_prefetch.get("/schedule");
    const sched_req = (window.__xzScheduleLoaded || cur_page === "schedule")
      ? Promise.race([Promise.resolve(load_schedule()), new Promise(r => setTimeout(r, 4500))]).catch(() => {})
      : (() => {
          if (prefetchedSched && !schedState.dirty) {
            __apply_schedule_snapshot(prefetchedSched);
            schedSaveLocal();
          }
          return Promise.resolve();
        })();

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
    console.error("Boot sync error:", e);
    if (isBoot && !boot_gate_done) {
      clear_boot_failsafe();
      set_boot_progress(60, __friendly_boot_err(e, "数据同步失败") + "，请点击重试", true);
      notify_native_boot_ready();
      return;
    }
    toast(__friendly_boot_err(e, "数据同步失败，请稍后重试"));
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
    if (window.__xzScheduleLoaded || cur_page === "schedule") {
      if (typeof render_schedule_all === "function") render_schedule_all();
    } else if (typeof render_home_schedule_strip === "function") {
      render_home_schedule_strip();
    }
    if (cur_page === "home") go("home");
    else if (summary_mode_active()) go(cur_page);
    schedule_check_ai();
    setTimeout(prefetch_page_css_lazy, 500);
    setTimeout(prefetch_app_chunks_idle, 700);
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
      submit_ai_prompt(prompt);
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

/* ===== T5：校规制度库与原文阅读器拆出为懒加载分包 app-knowledge.js ===== */
function invalidate_kb_caches() {
  all_knowledge_docs_cache = null;
  try { localStorage.removeItem("xz_kb_list_v1"); } catch {}
  if (window.__xzKnowledgeLoaded && typeof window.__xzInvalidateKbCachesImpl === "function") window.__xzInvalidateKbCachesImpl();
}
window.invalidate_kb_caches = invalidate_kb_caches;
const __xzStubLoadKnowledge = async function load_knowledge() {
  const g = $("knowledgeGrid");
  if (g && !g.children.length) g.innerHTML = Array.from({ length: 4 }, () => '<article class="knowledge-card kb-skeleton" aria-hidden="true"><div class="kb-sk-line w-30"></div><div class="kb-sk-line w-70"></div><div class="kb-sk-line w-90"></div></article>').join("");
  try {
    await ensure_app_chunk("knowledge");
    if (window.__xzKnowledgeLoaded && window.load_knowledge !== __xzStubLoadKnowledge) return window.load_knowledge();
  } catch (e) {
    if (g) g.innerHTML = '<div class="panel empty" style="grid-column:1/-1" role="alert">制度库模块加载失败，请检查网络后重试。 <button type="button" class="btn sm ghost" data-retry-chunk="knowledge">重试</button></div>';
    toast(e?.message || "制度库模块加载失败");
  }
};
var load_knowledge = __xzStubLoadKnowledge;
const __xzStubOpenDocReader = async function open_doc_reader(doc_title, highlight_articles = []) {
  try {
    await ensure_app_chunk("knowledge");
    if (window.__xzKnowledgeLoaded && window.open_doc_reader !== __xzStubOpenDocReader) return window.open_doc_reader(doc_title, highlight_articles);
  } catch (e) { toast(e?.message || "原文阅读器加载失败，请稍后重试"); }
};
var open_doc_reader = __xzStubOpenDocReader;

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

/* ===== T5：AI 问答与流式渲染拆出为懒加载分包 app-ai.js ===== */
const __xzAiReady = () => ensure_app_chunk("ai");
const __xzStubEnsureKatex = function ensure_katex() {
  return __xzAiReady().then(() => (window.__xzAiLoaded && window.ensure_katex !== __xzStubEnsureKatex) ? window.ensure_katex() : false).catch(() => false);
};
var ensure_katex = __xzStubEnsureKatex;
function set_ask_busy(b) { if (window.__xzAiLoaded && typeof window.__xzSetAskBusy === "function") return window.__xzSetAskBusy(b); }
function render_ask_attachments() { if (window.__xzAiLoaded && typeof window.__xzRenderAskAttachments === "function") return window.__xzRenderAskAttachments(); }
function auto_resize_question() { if (window.__xzAiLoaded && typeof window.__xzAutoResizeQuestion === "function") return window.__xzAutoResizeQuestion(); }
async function submit_ai_prompt(prompt) {
  go("ai");
  const qBox = $("question");
  if (!qBox) return;
  qBox.value = prompt;
  qBox.dispatchEvent(new Event("input", { bubbles: true }));
  if (!window.__xzAiLoaded) {
    try { await ensure_app_chunk("ai"); }
    catch (err) { toast(err?.message || "AI 问答模块加载失败，请重试"); return; }
  }
  auto_resize_question();
  $("askForm")?.requestSubmit();
}
$("askForm")?.addEventListener("submit", e => {
  if (window.__xzAiLoaded) return;
  e.preventDefault();
  ensure_app_chunk("ai").then(() => {
    if (window.__xzAiLoaded) $("askForm")?.requestSubmit();
  }).catch(err => toast(err?.message || "AI 问答模块加载失败，请重试"));
});
function prefetch_app_chunks_idle() {
  if (window.__xzAppChunksPrefetched || __xzShouldSkipIdlePrefetch()) return;
  window.__xzAppChunksPrefetched = true;
  const seq = ["ai", "schedule", "knowledge"];
  if (typeof me !== "undefined" && me && me.role === "admin") seq.push("admin");
  /* 仅用 rel="prefetch" 预热脚本字节，不在首屏空闲期立即解析/编译/执行全部 4 个分包 */
  const run = () => {
    seq.forEach((name, i) => {
      const spec = APP_CHUNK_SPECS[name];
      if (!spec || window[spec.flag]) return;
      setTimeout(() => __xzPrefetchHint(lazy_asset_url(spec.file), "script"), i * 260);
    });
  };
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 3500 });
  else setTimeout(run, 1500);
}

/* ===== T5：管理员用户管理与统计拆出为懒加载分包 app-admin.js ===== */
const __xzStubLoadUsers = async function load_users() {
  const ul = $("userList");
  try {
    await ensure_app_chunk("admin");
    if (window.__xzAdminLoaded && window.load_users !== __xzStubLoadUsers) return window.load_users();
  } catch (e) {
    if (ul) ul.innerHTML = '<div class="empty" role="alert">管理模块加载失败。 <button type="button" class="btn sm ghost" data-retry-chunk="admin">重试</button></div>';
    toast(e?.message || "管理模块加载失败，请重试");
  }
};
var load_users = __xzStubLoadUsers;
const __xzStubLoadStats = async function load_stats() {
  const sd = $("statsDetails");
  try {
    await ensure_app_chunk("admin");
    if (window.__xzAdminLoaded && window.load_stats !== __xzStubLoadStats) return window.load_stats();
  } catch (e) {
    if (sd) sd.innerHTML = '<div class="empty" role="alert">统计模块加载失败。 <button type="button" class="btn sm ghost" data-retry-chunk="admin">重试</button></div>';
    toast(e?.message || "统计模块加载失败，请重试");
  }
};
var load_stats = __xzStubLoadStats;
document.addEventListener("click", e => {
  const btn = e.target?.closest?.("[data-retry-chunk]");
  if (!btn) return;
  const name = btn.dataset.retryChunk;
  if (name === "knowledge") load_knowledge();
  else if (name === "ai") go("ai");
  else if (name === "schedule") load_schedule();
  else if (name === "admin") (cur_page === "users" ? load_users() : load_stats());
});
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
    submit_ai_prompt(`请帮我解读以下校园通知，并梳理出【所需材料】、【分步办理流程】和【重要时间节点】：\n标题：《${n.title}》\n内容：${n.body}${n.deadline ? "\n截止日期：" + n.deadline : ""}`);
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
    submit_ai_prompt(`请根据《${title}》为我梳理该制度的核心适用对象、关键规定、所需材料表单以及红线注意事项。`);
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
  const pendingRoots = new Set();
  if (typeof MutationObserver === "function" && document.body) {
    new MutationObserver(mutations => {
      const msgBox = $("messages");
      for (let i = 0; i < mutations.length; i++) {
        const added = mutations[i].addedNodes;
        if (!added || !added.length) continue;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (!node || node.nodeType !== 1) continue;
          if (msgBox && msgBox.contains(node)) continue;
          if ((node.tagName === "INPUT" && node.type === "date") || (node.querySelector && node.querySelector('input[type="date"]'))) {
            pendingRoots.add(node.tagName === "INPUT" ? (node.parentElement || document) : node);
          }
        }
      }
      if (!pendingRoots.size || scanQueued) return;
      scanQueued = true;
      requestAnimationFrame(() => {
        scanQueued = false;
        const roots = [...pendingRoots];
        pendingRoots.clear();
        for (const r of roots) window.enhance_date_pickers(r);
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
function schedCoursesOfDay(weekNo, day) {
  return (Array.isArray(schedState.courses) ? schedState.courses : [])
    .map((c, i) => ({ ...c, _idx: i }))
    .filter(c => Number(c.day) === day && schedParseWeeks(c.weeks).has(weekNo))
    .sort((a, b) => a.start - b.start || a.end - b.end);
}
/* ===== T5：超级课表主体拆出为懒加载分包 app-schedule.js（首页保留 schedState 与摘要条） ===== */
function __apply_schedule_snapshot(d) {
  if (!d || !Array.isArray(d.courses)) return;
  schedState.startDate = d.start_date || schedState.startDate;
  schedState.totalWeeks = Number(d.total_weeks) || 18;
  schedState.courses = d.courses;
  if (d.updated_at !== undefined) schedState.version = d.updated_at || "";
  try {
    if (typeof render_home_schedule_strip === "function") render_home_schedule_strip();
  } catch (err) {
    console.warn("Home schedule strip render error:", err);
  }
}
function schedSaveLocal() {
  return xzStorage.setDurable(schedCacheKey(), JSON.stringify({ start_date: schedState.startDate, total_weeks: schedState.totalWeeks, courses: schedState.courses, base_updated_at: schedState.version ?? null, dirty: schedState.dirty }));
}
const __xzStubLoadSchedule = async function load_schedule() {
  await ensure_app_chunk("schedule");
  if (typeof window.__xzRealLoadSchedule === "function" && window.__xzRealLoadSchedule !== __xzStubLoadSchedule) return window.__xzRealLoadSchedule();
};
var load_schedule = __xzStubLoadSchedule;
const __xzStubRenderScheduleAll = function render_schedule_all() {
  ensure_app_chunk("schedule").then(() => {
    if (window.__xzScheduleLoaded && window.render_schedule_all !== __xzStubRenderScheduleAll) window.render_schedule_all();
  }).catch(() => {});
};
var render_schedule_all = __xzStubRenderScheduleAll;
const __xzStubBindScheduleEvents = function bind_schedule_events() {
  ensure_app_chunk("schedule").then(() => {
    if (window.__xzScheduleLoaded && window.bind_schedule_events !== __xzStubBindScheduleEvents) window.bind_schedule_events();
  }).catch(() => {});
};
var bind_schedule_events = __xzStubBindScheduleEvents;
const __xzStubCompressSchedImage = (...a) => ensure_app_chunk("schedule").then(() => window.compress_sched_image !== __xzStubCompressSchedImage ? window.compress_sched_image(...a) : null);
const __xzStubCompressSchedImageSlices = (...a) => ensure_app_chunk("schedule").then(() => window.compress_sched_image_slices !== __xzStubCompressSchedImageSlices ? window.compress_sched_image_slices(...a) : []);
window.compress_sched_image = __xzStubCompressSchedImage;
window.compress_sched_image_slices = __xzStubCompressSchedImageSlices;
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
          submit_ai_prompt(q);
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
