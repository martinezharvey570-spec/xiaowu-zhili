/* T4 分包：课表导入与交互扩展（原 app.js 内 bind_sched_ux_extras IIFE）。首次进入课表页或使用 AI 导课表时按需加载。 */
(function bind_sched_ux_extras() {

  let pendingAiFiles = [];
  let pendingParsedCourses = null;
  let pendingParsedWarnings = [];
  let activeSchedAiCtrl = null;
  let schedAiUserAborted = false;

  function resetParsePreview() {
    pendingParsedHealth = pendingParsedWorkload = pendingStartDate = null;
    pendingParsedDiffSummary = "";
    pendingParsedSelfHealed = false;
    pendingParsedCourses = null;
    pendingParsedWarnings = [];
    pendingParsedNotes = "";
    pendingRefineUndoSnapshot = null;
    editingParsedIdx = -1;
    render_ai_parsed_workbench();
  }
  window.addEventListener("xz-session-end", () => {
    stop_sched_ai_task(false);
    pendingAiFiles = [];
    resetParsePreview();
  });
  const set_sched_ai_running = running => {
    if ($("schedAiConfirmBtn")) $("schedAiConfirmBtn").disabled = !!running;
    const runBtn = $("schedAiRunBtn");
    const stopBtn = $("schedAiStopBtn");
    if (runBtn) runBtn.disabled = !!running;
    if (stopBtn) stopBtn.classList.toggle("hide", !running);
  };

  const stop_sched_ai_task = (showTip = true) => {
    if (!activeSchedAiCtrl) return;
    schedAiUserAborted = true;
    if (!aiImportRefining) resetParsePreview();
    else { aiImportRefining = false; render_ai_parsed_workbench(); }
    try { activeSchedAiCtrl.abort(); } catch {}
    activeSchedAiCtrl = null;
    set_sched_ai_running(false);
    if (showTip) {
      schedSetSyncLabel("已停止解析", false);
      set_ai_import_status("已停止本次 AI 导入，可重新选择文件或再次识别");
      toast("已停止本次 AI 导入");
    }
  };

  $("schedAiStopBtn")?.addEventListener("click", () => stop_sched_ai_task(true));
  $("scheduleAiImportDialog")?.addEventListener("close", () => {
    if (activeSchedAiCtrl) stop_sched_ai_task(false);
  });
  let pendingStartDate = null;
  let pendingParsedNotes = "";
  let pendingParsedHealth = null;
  let pendingParsedSelfHealed = false;
  let pendingParsedWorkload = null;
  let pendingParsedDiffSummary = "";
  let pendingRefineUndoSnapshot = null;
  let editingParsedIdx = -1;
  let aiImportRefining = false;

  const SCHED_TYPES_LIST = ["理论", "实验", "上机", "线上", "体育", "其他"];
  const schedAiDraftKey = () => `xz_sched_ai_draft_v1_${me?.id || "anon"}`;

  function normalize_ai_warnings(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .map(w => {
        if (typeof w === "string") {
          const msg = w.trim();
          return msg ? { type: "note", indices: [], message: msg } : null;
        }
        if (w && typeof w === "object") {
          const msg = String(w.message || w.reason || w.text || "").trim();
          return msg ? { ...w, indices: Array.isArray(w.indices) ? w.indices : [], message: msg } : null;
        }
        return null;
      })
      .filter(Boolean);
  }

  function save_ai_import_draft() {
    try {
      const list = Array.isArray(pendingParsedCourses) ? pendingParsedCourses : [];
      if (!list.length) {
        localStorage.removeItem(schedAiDraftKey());
        return;
      }
      localStorage.setItem(schedAiDraftKey(), JSON.stringify({
        ts: Date.now(),
        courses: list,
        warnings: normalize_ai_warnings(pendingParsedWarnings),
        startDate: pendingStartDate, notes: pendingParsedNotes || ""
      }));
    } catch {}
  }

  function load_ai_import_draft() {
    try {
      const raw = localStorage.getItem(schedAiDraftKey());
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || !Array.isArray(d.courses) || !d.courses.length) return null;
      if (d.ts && Date.now() - Number(d.ts) > 7 * 86400 * 1000) {
        localStorage.removeItem(schedAiDraftKey());
        return null;
      }
      return d;
    } catch { return null; }
  }

  function clear_ai_import_draft() {
    try { localStorage.removeItem(schedAiDraftKey()); } catch {}
  }

  function audit_parsed_courses_client(courses) {
    const list = Array.isArray(courses) ? courses : [];
    const warnings = [];
    const weekSets = list.map(c => schedParseWeeks(c.weeks || "1-18"));
    for (let i = 0; i < list.length; i++) {
      if (!String(list[i].room || "").trim()) {
        warnings.push({ type: "missing_room", indices: [i], message: `《${list[i].name}》（${SCHED_DAY_SHORT[list[i].day] || ""} 第${list[i].start}-${list[i].end}节）缺少上课地点` });
      }
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.day !== b.day) continue;
        if (Math.max(a.start, b.start) > Math.min(a.end, b.end)) continue;
        let overlap = false;
        for (const w of weekSets[i]) { if (weekSets[j].has(w)) { overlap = true; break; } }
        if (overlap) {
          warnings.push({
            type: "conflict",
            indices: [i, j],
            message: `${SCHED_DAY_SHORT[a.day] || ""} 第${Math.max(a.start, b.start)}-${Math.min(a.end, b.end)}节：《${a.name}》与《${b.name}》周次时间重叠`
          });
        }
      }
    }
    return warnings.slice(0, 12);
  }

  function update_ai_confirm_btn() {
    const btn = $("schedAiConfirmBtn");
    const runBtn = $("schedAiRunBtn");
    const count = Array.isArray(pendingParsedCourses) ? pendingParsedCourses.length : 0;
    if (btn) {
      btn.classList.toggle("hide", count === 0);
      const span = btn.querySelector("span");
      if (span) span.textContent = count ? `确认导入 (${count}条)` : "确认导入课表";
    }
    if (runBtn) {
      runBtn.classList.toggle("is-secondary", count > 0);
      const rSpan = runBtn.querySelector("span");
      if (rSpan) rSpan.textContent = count > 0 ? "重新识别" : "开始 AI 深度识别";
    }
  }

  function format_picked_ai_files_label(files) {
    if (!files || !files.length) return "支持多张教务截图、PDF、Excel/CSV、Word、TXT 等任意格式";
    const totalKb = Math.max(1, Math.round(files.reduce((s, f) => s + (f.size || 0), 0) / 1024));
    if (files.length === 1) return `已选择：${files[0].name}（${totalKb} KB）`;
    const names = files.map(f => f.name).slice(0, 3).join("、") + (files.length > 3 ? "…" : "");
    return `已选择 ${files.length} 个文件：${names}（共 ${totalKb} KB）`;
  }

  function accept_picked_ai_files(fileList) {
    const arr = Array.from(fileList || []).filter(Boolean);
    if (!arr.length) return;
    const isImg = f => {
      const t = (f.type || "").toLowerCase();
      const n = (f.name || "").toLowerCase();
      return t.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/.test(n);
    };
    const imgs = arr.filter(isImg);
    if (imgs.length > 0) {
      pendingAiFiles = imgs.slice(0, 4);
      if (imgs.length > 4) toast("单次最多支持 4 张课表截图，已自动取前 4 张");
    } else {
      pendingAiFiles = [arr[0]];
    }
    set_ai_import_status("");
    if ($("schedAiFileLabel")) $("schedAiFileLabel").textContent = format_picked_ai_files_label(pendingAiFiles);
  }

  function render_ai_parsed_workbench() {
    const prevEl = $("schedAiPreview");
    if (!prevEl) return;
    const list = Array.isArray(pendingParsedCourses) ? pendingParsedCourses : [];
    if (!list.length) {
      prevEl.innerHTML = "";
      prevEl.classList.add("hide");
      update_ai_confirm_btn();
      return;
    }

    const cleanWarnings = normalize_ai_warnings(pendingParsedWarnings);
    pendingParsedWarnings = cleanWarnings;
    save_ai_import_draft();

    const warnIdxSet = new Set();
    cleanWarnings.forEach(w => {
      if (Array.isArray(w.indices)) w.indices.forEach(i => warnIdxSet.add(Number(i)));
    });

    const dayOpts = d => [1, 2, 3, 4, 5, 6, 7].map(n => `<option value="${n}"${Number(d) === n ? " selected" : ""}>${SCHED_DAY_SHORT[n]}</option>`).join("");
    const periodOpts = v => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option value="${n}"${Number(v) === n ? " selected" : ""}>第${n}节</option>`).join("");
    const typeOpts = t => SCHED_TYPES_LIST.map(tp => `<option value="${tp}"${(t || "理论") === tp ? " selected" : ""}>${tp}</option>`).join("");

    const notesHtml = pendingParsedNotes
      ? `<div class="sched-ai-wb-notes"><span>AI 备注：</span>${schedEsc(pendingParsedNotes)}</div>`
      : "";

    const healthHtml = (Number.isFinite(pendingParsedHealth) || pendingParsedWorkload || pendingParsedDiffSummary)
      ? `<div class="sched-ai-health-bar">
          ${Number.isFinite(pendingParsedHealth) ? `<span class="sched-ai-health-chip ${pendingParsedHealth >= 85 ? "is-good" : "is-warn"}">完整度 ${pendingParsedHealth} 分</span>` : ""}
          ${pendingParsedSelfHealed ? `<span class="sched-ai-health-chip is-healed">已自动修正</span>` : ""}
          ${pendingParsedWorkload ? `<span class="sched-ai-health-meta">周 ${pendingParsedWorkload.weekly_periods || 0} 节 · 早八 ${pendingParsedWorkload.early8_count || 0} 次 · 最忙 ${schedEsc(pendingParsedWorkload.busiest_day || "无")}</span>` : ""}
          ${pendingParsedDiffSummary ? `<span class="sched-ai-health-diff">${schedEsc(pendingParsedDiffSummary)}</span>` : ""}
        </div>`
      : "";

    const warnHtml = cleanWarnings.length
      ? `<div class="sched-ai-warn-box">
          <div class="sched-ai-warn-title">发现 ${cleanWarnings.length} 处需复核提示（可点击下方条目直接修改）</div>
          <ul>${cleanWarnings.slice(0, 5).map(w => `<li>${schedEsc(w.message)}</li>`).join("")}${cleanWarnings.length > 5 ? `<li>…其余 ${cleanWarnings.length - 5} 处已在下方高亮标出</li>` : ""}</ul>
        </div>`
      : "";

    const itemsHtml = list.map((c, idx) => {
      const col = SCHED_TYPE_COLOR[c.type] || SCHED_TYPE_COLOR["理论"];
      const hasWarn = warnIdxSet.has(idx);
      const isEditing = editingParsedIdx === idx;
      const metaParts = [
        `${SCHED_DAY_SHORT[c.day] || "周一"} 第${c.start}-${c.end}节`,
        `${c.weeks || "1-18"}周`,
        c.room ? c.room : "未填地点",
        c.teacher ? c.teacher : ""
      ].filter(Boolean).join(" · ");

      const editorHtml = isEditing ? `
        <div class="sched-ai-inline-editor" data-wb-editor="${idx}">
          <div class="sched-ai-ed-grid">
            <label class="sched-ai-ed-field is-full">
              <span>课程名称</span>
              <input type="text" data-glass="1" data-ed-k="name" value="${schedEsc(c.name || "")}" placeholder="课程名称">
            </label>
            <label class="sched-ai-ed-field">
              <span>星期</span>
              <select data-ed-k="day" data-xz-purpose="form" data-glass="1">${dayOpts(c.day)}</select>
            </label>
            <label class="sched-ai-ed-field">
              <span>开始节</span>
              <select data-ed-k="start" data-xz-purpose="form" data-glass="1">${periodOpts(c.start)}</select>
            </label>
            <label class="sched-ai-ed-field">
              <span>结束节</span>
              <select data-ed-k="end" data-xz-purpose="form" data-glass="1">${periodOpts(c.end)}</select>
            </label>
            <label class="sched-ai-ed-field">
              <span>周次</span>
              <input type="text" data-glass="1" data-ed-k="weeks" value="${schedEsc(c.weeks || "1-18")}" placeholder="1-16 或 1-15(单)">
            </label>
            <label class="sched-ai-ed-field">
              <span>教室/地点</span>
              <input type="text" data-glass="1" data-ed-k="room" value="${schedEsc(c.room || "")}" placeholder="如 明德楼B201">
            </label>
            <label class="sched-ai-ed-field">
              <span>教师</span>
              <input type="text" data-glass="1" data-ed-k="teacher" value="${schedEsc(c.teacher || "")}" placeholder="任课教师">
            </label>
            <label class="sched-ai-ed-field">
              <span>类型</span>
              <select data-ed-k="type" data-xz-purpose="form" data-glass="1">${typeOpts(c.type)}</select>
            </label>
          </div>
          <div class="sched-ai-ed-actions">
            <button type="button" class="sched-ai-ed-save" data-wb-act="save" data-wb-idx="${idx}">保存修改</button>
            <button type="button" class="sched-ai-ed-cancel" data-wb-act="cancel" data-wb-idx="${idx}">取消</button>
          </div>
        </div>` : "";

      const confNum = Number.isFinite(Number(c.confidence)) ? Number(c.confidence) : null;
      const confBadge = confNum !== null
        ? `<span class="sched-ai-conf-tag ${confNum >= 90 ? "is-hi" : (confNum >= 75 ? "is-mid" : "is-lo")}">${confNum}%</span>`
        : "";
      return `<div class="sched-ai-wb-item${hasWarn ? " has-warn" : ""}${isEditing ? " is-editing" : ""}" data-wb-row="${idx}">
        <div class="sched-ai-wb-row">
          <span class="sched-ai-wb-bar" style="background:${col}"></span>
          <div class="sched-ai-wb-main" data-wb-act="edit" data-wb-idx="${idx}" title="点击编辑这条课程">
            <div class="sched-ai-wb-name">${schedEsc(c.name)}<span class="sched-ai-wb-type">${schedEsc(c.type || "理论")}</span>${confBadge}${hasWarn ? `<span class="sched-ai-wb-flag">待核对</span>` : ""}</div>
            <div class="sched-ai-wb-meta">${schedEsc(metaParts)}</div>
          </div>
          <div class="sched-ai-wb-ops">
            <button type="button" class="sched-ai-wb-btn" data-wb-act="edit" data-wb-idx="${idx}" aria-label="编辑课程" title="编辑"><svg class="ico" aria-hidden="true"><use href="#i-edit"/></svg></button>
            <button type="button" class="sched-ai-wb-btn is-del" data-wb-act="del" data-wb-idx="${idx}" aria-label="删除课程" title="删除"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg></button>
          </div>
        </div>
        ${editorHtml}
      </div>`;
    }).join("");

    prevEl.innerHTML = `
      <div class="sched-ai-wb-head">
        <div>
          <b>识别核对工作台（共 ${list.length} 条）</b>
          <small>已自动暂存草稿 · 点击课程可逐条修改，或在下方用自然语言批量修正</small>
        </div>
        <div class="sched-ai-wb-head-ops">
          <button type="button" class="sched-ai-wb-add" data-wb-act="add">+ 补加一条</button>
          <button type="button" class="sched-ai-wb-clear" data-wb-act="clear-draft">清空草稿</button>
        </div>
      </div>
      ${healthHtml}
      ${notesHtml}
      ${warnHtml}
      <div class="sched-ai-wb-list">${itemsHtml}</div>
      <div class="sched-ai-refine-bar">
        <div class="sched-ai-refine-top">
          <label for="schedAiRefineInput">AI 自然语言二次修正</label>
          ${pendingRefineUndoSnapshot ? `<button type="button" class="sched-ai-undo-btn" data-wb-act="undo-refine" title="恢复上次 AI 修正前的课表">撤销上次修正</button>` : ""}
        </div>
        <div class="sched-ai-refine-row">
          <input type="text" id="schedAiRefineInput" placeholder="如：把下午的课都往后挪一节；删掉体育；高数改成1-16周" ${aiImportRefining ? "disabled" : ""}>
          <button type="button" id="schedAiRefineBtn" class="sched-ai-refine-btn" data-wb-act="refine" ${aiImportRefining ? "disabled" : ""}>${aiImportRefining ? "修正中…" : "AI 修正"}</button>
        </div>
      </div>`;
    prevEl.classList.remove("hide");
    update_ai_confirm_btn();
  }

  function save_inline_wb_editor(idx) {
    if (!Array.isArray(pendingParsedCourses) || idx < 0 || idx >= pendingParsedCourses.length) return false;
    const box = $("schedAiPreview")?.querySelector(`[data-wb-editor="${idx}"]`);
    if (!box) return false;
    const getVal = k => String(box.querySelector(`[data-ed-k="${k}"]`)?.value || "").trim();
    const name = getVal("name");
    if (!name) {
      toast("课程名称不能为空");
      box.querySelector('[data-ed-k="name"]')?.focus();
      return false;
    }
    const day = Math.min(7, Math.max(1, parseInt(getVal("day"), 10) || 1));
    let start = Math.min(10, Math.max(1, parseInt(getVal("start"), 10) || 1));
    let end = Math.min(10, Math.max(1, parseInt(getVal("end"), 10) || start));
    if (end < start) { const tmp = start; start = end; end = tmp; }
    const weeks = getVal("weeks") || ("1-" + schedState.totalWeeks);
    const room = getVal("room");
    const teacher = getVal("teacher");
    const type = SCHED_TYPES_LIST.includes(getVal("type")) ? getVal("type") : "理论";
    pendingParsedCourses[idx] = { name, day, start, end, weeks, room, teacher, type };
    editingParsedIdx = -1;
    pendingParsedWarnings = audit_parsed_courses_client(pendingParsedCourses);
    render_ai_parsed_workbench();
    set_ai_import_status(`已更新课程，当前共 ${pendingParsedCourses.length} 条，核对无误后点击“确认导入课表”。`);
    toast("课程条目已更新");
    return true;
  }

  async function run_ai_schedule_refine() {
    if (aiImportRefining || !Array.isArray(pendingParsedCourses) || !pendingParsedCourses.length) return;
    const inp = $("schedAiRefineInput");
    const instruction = String(inp?.value || "").trim();
    if (!instruction) {
      toast("请先输入想让 AI 修改的内容");
      inp?.focus();
      return;
    }
    if (editingParsedIdx >= 0) save_inline_wb_editor(editingParsedIdx);
    aiImportRefining = true;
    schedAiUserAborted = false;
    const ctrl = new AbortController();
    activeSchedAiCtrl = ctrl;
    set_sched_ai_running(true);
    render_ai_parsed_workbench();
    set_ai_import_status("正在按你的要求批量修正课表（可随时点击“停止导入”）…");
    let timer = setTimeout(() => ctrl.abort(), 105000);
    try {
      const resp = await fetch(api_base + "/schedule/refine", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {})
        },
        body: JSON.stringify({ courses: pendingParsedCourses, instruction }),
        signal: ctrl.signal
      });
      const res = await resp.json().catch(() => ({}));
      if (activeSchedAiCtrl !== ctrl) return;
      if (resp.status === 401) return handle_session_expired();
      if (!resp.ok) throw new Error(res?.detail || res?.error || "课表修正失败，请重试");
      const updated = Array.isArray(res?.courses) ? res.courses : [];
      pendingRefineUndoSnapshot = pendingParsedCourses.map(c => ({ ...c }));
      pendingParsedCourses = updated;
      pendingParsedWarnings = Array.isArray(res?.warnings) ? res.warnings : audit_parsed_courses_client(updated);
      pendingParsedHealth = Number.isFinite(Number(res?.health_score)) ? Number(res.health_score) : null;
      pendingParsedWorkload = res?.workload || null;
      const d = res?.diff;
      pendingParsedDiffSummary = d ? `本次补丁：+${(d.added || []).length} / 改${(d.updated || []).length} / -${(d.deleted || []).length}${res?.scope_guard_reverted ? `（已拦截 ${res.scope_guard_reverted} 处越界修改）` : ""}` : "";
      editingParsedIdx = -1;
      aiImportRefining = false;
      render_ai_parsed_workbench();
      const summary = res?.summary || `AI 已完成课表修正（当前 ${updated.length} 条）`;
      set_ai_import_status(summary);
      toast(summary);
    } catch (err) {
      if (activeSchedAiCtrl !== ctrl) return;
      aiImportRefining = false;
      render_ai_parsed_workbench();
      if (schedAiUserAborted) {
        set_ai_import_status("已停止本次 AI 课表修正");
      } else {
        const msg = err?.name === "AbortError" ? "AI 修正超时，请重试" : (err?.message || "AI 修正失败，请重试");
        set_ai_import_status(msg, true);
        toast(msg);
      }
    } finally {
      clearTimeout(timer);
      if (activeSchedAiCtrl === ctrl) { activeSchedAiCtrl = null; set_sched_ai_running(false); }
    }
  }

  $("schedAiPreview")?.addEventListener("click", e => {
    const actEl = e.target.closest("[data-wb-act]");
    if (!actEl) return;
    const act = actEl.dataset.wbAct;
    const idx = Number(actEl.dataset.wbIdx);
    if (act === "add") {
      if (!Array.isArray(pendingParsedCourses)) pendingParsedCourses = [];
      pendingParsedCourses.push({
        name: "新课程",
        day: 1,
        start: 1,
        end: 2,
        weeks: "1-" + schedState.totalWeeks,
        room: "",
        teacher: "",
        type: "理论"
      });
      editingParsedIdx = pendingParsedCourses.length - 1;
      pendingParsedWarnings = audit_parsed_courses_client(pendingParsedCourses);
      render_ai_parsed_workbench();
      const row = $("schedAiPreview")?.querySelector(`[data-wb-row="${editingParsedIdx}"]`);
      row?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      row?.querySelector('[data-ed-k="name"]')?.focus();
      return;
    }
    if (act === "edit") {
      editingParsedIdx = editingParsedIdx === idx ? -1 : idx;
      render_ai_parsed_workbench();
      return;
    }
    if (act === "cancel") {
      editingParsedIdx = -1;
      render_ai_parsed_workbench();
      return;
    }
    if (act === "save") {
      save_inline_wb_editor(idx);
      return;
    }
    if (act === "del") {
      if (!Array.isArray(pendingParsedCourses) || idx < 0 || idx >= pendingParsedCourses.length) return;
      pendingParsedCourses.splice(idx, 1);
      if (editingParsedIdx === idx) editingParsedIdx = -1;
      else if (editingParsedIdx > idx) editingParsedIdx--;
      pendingParsedWarnings = audit_parsed_courses_client(pendingParsedCourses);
      render_ai_parsed_workbench();
      set_ai_import_status(pendingParsedCourses.length
        ? `已删除 1 条，剩余 ${pendingParsedCourses.length} 条课程待确认导入。`
        : "已清空全部识别结果，可重新识别或点击“+ 补加一条”手动录入。");
      return;
    }
    if (act === "clear-draft") {
      pendingParsedCourses = null;
      pendingParsedWarnings = [];
      pendingParsedNotes = "";
      pendingParsedHealth = null;
      pendingParsedSelfHealed = false;
      pendingParsedWorkload = null;
      pendingParsedDiffSummary = "";
      pendingRefineUndoSnapshot = null;
      editingParsedIdx = -1;
      clear_ai_import_draft();
      render_ai_parsed_workbench();
      set_ai_import_status("已清空暂存草稿，可重新上传文件或粘贴文字识别。");
      toast("已清空课表识别草稿");
      return;
    }
    if (act === "undo-refine") {
      if (!Array.isArray(pendingRefineUndoSnapshot) || !pendingRefineUndoSnapshot.length) return;
      pendingParsedCourses = pendingRefineUndoSnapshot;
      pendingRefineUndoSnapshot = null;
      pendingParsedDiffSummary = "已撤销上次 AI 修正";
      pendingParsedWarnings = audit_parsed_courses_client(pendingParsedCourses);
      render_ai_parsed_workbench();
      set_ai_import_status(`已恢复至修正前课表（共 ${pendingParsedCourses.length} 条）`);
      toast("已撤销上次修正");
      return;
    }
    if (act === "refine") {
      run_ai_schedule_refine();
    }
  });

  $("schedAiPreview")?.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target && e.target.id === "schedAiRefineInput") {
      e.preventDefault();
      run_ai_schedule_refine();
    }
  });

  window.extract_docx_for_ai = async function extract_docx_for_ai(file) {
    await window.load_ext_script_any([
      "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js",
      "https://cdn.jsdelivr.net/npm/mammoth@1.6.0/mammoth.browser.min.js",
      "https://unpkg.com/mammoth@1.6.0/mammoth.browser.min.js"
    ]);
    const buf = await file.arrayBuffer();
    const res = await window.mammoth.extractRawText({ arrayBuffer: buf });
    return { text: String(res?.value || "").trim() };
  };

  const openAiImportModal = () => {
    pendingAiFiles = [];
    editingParsedIdx = -1;
    aiImportRefining = false;
    if ($("schedAiFileLabel")) $("schedAiFileLabel").textContent = format_picked_ai_files_label([]);
    if ($("schedAiPasteText")) $("schedAiPasteText").value = "";

    const savedDraft = (!Array.isArray(pendingParsedCourses) || !pendingParsedCourses.length)
      ? load_ai_import_draft()
      : null;
    if (savedDraft) {
      pendingStartDate = savedDraft.startDate || null;
      pendingParsedCourses = savedDraft.courses;
      pendingParsedWarnings = normalize_ai_warnings(savedDraft.warnings);
      pendingParsedNotes = String(savedDraft.notes || "");
    }

    if (Array.isArray(pendingParsedCourses) && pendingParsedCourses.length) {
      render_ai_parsed_workbench();
      set_ai_import_status(`已自动恢复上次未导入的 ${pendingParsedCourses.length} 条识别草稿，可继续核对或点“清空草稿”重写。`);
    } else {
      pendingParsedCourses = null;
      pendingParsedWarnings = [];
      pendingParsedNotes = "";
      $("schedAiPreview")?.classList.add("hide");
      if ($("schedAiPreview")) $("schedAiPreview").innerHTML = "";
      update_ai_confirm_btn();
      set_ai_import_status("");
    }
    $("scheduleAiImportDialog")?.showModal();
  };

  $("schedImportImgBtn")?.addEventListener("click", openAiImportModal);
  $("closeSchedAiImportDlg")?.addEventListener("click", () => {
    save_ai_import_draft();
    $("scheduleAiImportDialog")?.close();
  });
  $("schedAiSaveCloseBtn")?.addEventListener("click", () => {
    const hasDraft = Array.isArray(pendingParsedCourses) && pendingParsedCourses.length > 0;
    save_ai_import_draft();
    $("scheduleAiImportDialog")?.close();
    if (hasDraft) toast(`已暂存 ${pendingParsedCourses.length} 条课表草稿，下次打开可继续核对`);
  });
  ["scheduleCourseDialog", "scheduleSettingDialog", "scheduleTimetableDialog", "scheduleAiImportDialog"].forEach(id => {
    const dlg = $(id);
    dlg?.addEventListener("click", e => {
      if (e.target === dlg) dlg.close();
    });
  });

  // 桌面端周次条、日期条、分段切换
  $("schedDeskWeekStrip")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-w]");
    if (!btn) return;
    schedState.selectedWeek = Number(btn.dataset.w);
    render_schedule_all();
  });
  $("schedDeskDateStrip")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-d]");
    if (!btn) return;
    schedState.selectedDay = Number(btn.dataset.d);
    render_schedule_all();
  });
  document.querySelectorAll(".sched-dseg-btn").forEach(b => {
    b.addEventListener("click", () => switch_desk_sched_tab(b.dataset.dtab));
  });

  $("schedulePage")?.addEventListener("change", e => {
    const startInp = e.target.closest("[data-manage-start]");
    if (startInp && startInp.value) {
      schedState.startDate = startInp.value;
      schedQueueSync();
      render_schedule_all();
      toast("开学日期已更新");
      return;
    }
    const wkInp = e.target.closest("[data-manage-weeks]");
    if (wkInp) {
      const v = Math.min(30, Math.max(1, parseInt(wkInp.value, 10) || 18));
      schedState.totalWeeks = v;
      if (schedState.selectedWeek > v) schedState.selectedWeek = v;
      schedQueueSync();
      render_schedule_all();
    }
  });

  $("schedulePage")?.addEventListener("click", e => {
    const delBtn = e.target.closest("[data-del-idx]");
    if (delBtn) {
      e.stopPropagation();
      const idx = Number(delBtn.dataset.delIdx);
      if (!confirm("确定删除这门课程吗？")) return;
      schedState.courses.splice(idx, 1);
      schedQueueSync();
      render_schedule_all();
      toast("已删除课程");
      return;
    }
    const mAct = e.target.closest("[data-manage-act]");
    if (mAct) {
      const act = mAct.dataset.manageAct;
      if (act === "back") { switch_desk_sched_tab("matrix"); switch_mob_sched_tab("today"); }
      else if (act === "ai-import") openAiImportModal();
      else if (act === "add") open_schedule_course_dlg(-1);
      else if (act === "export") {
        const data = { startDate: schedState.startDate, totalWeeks: schedState.totalWeeks, courses: schedState.courses };
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
        a.download = "超级课表备份_" + schedFmtDate(new Date()) + ".json";
        a.click();
        toast("已导出 JSON 备份");
      }
      else if (act === "import") $("schedImportFile")?.click();
      else if (act === "clear") {
        if (!confirm("确定清空所有已录入的课程吗？")) return;
        schedState.courses = [];
        schedQueueSync();
        render_schedule_all();
        toast("已清空课表");
      }
      return;
    }
    const act = e.target.closest("[data-empty-act]");
    if (!act) return;
    if (act.dataset.emptyAct === "add") open_schedule_course_dlg(-1);
    if (act.dataset.emptyAct === "img") openAiImportModal();
  });

  $("schedAiConfirmBtn")?.addEventListener("click", () => {
    if (!Array.isArray(pendingParsedCourses) || !pendingParsedCourses.length) return;
    if (editingParsedIdx >= 0) {
      if (!save_inline_wb_editor(editingParsedIdx)) return;
    }
    const mode = document.querySelector('input[name="schedImportMode"]:checked')?.value || "merge";
    if (pendingStartDate) schedState.startDate = pendingStartDate;
    pendingStartDate = null;
    schedState.courses = mode === "replace" ? pendingParsedCourses : [...schedState.courses, ...pendingParsedCourses];
    const count = pendingParsedCourses.length;
    pendingParsedCourses = null;
    pendingParsedWarnings = [];
    pendingParsedNotes = "";
    editingParsedIdx = -1;
    clear_ai_import_draft();
    schedQueueSync();
    render_schedule_all();
    $("scheduleAiImportDialog")?.close();
    toast(`已确认导入 ${count} 条课程，正在同步`);
  });

  $("schedImgFile")?.addEventListener("change", e => {
    const files = e.target.files;
    accept_picked_ai_files(files);
    e.target.value = "";
  });

  window.load_ext_script_any = function load_ext_script_any(urls) {
    return new Promise(async (resolve, reject) => {
      for (const url of urls) {
        if (document.querySelector(`script[src="${url}"]`)) { resolve(); return; }
        const ok = await new Promise(res => {
          const s = document.createElement("script");
          s.src = url;
          s.onload = () => res(true);
          s.onerror = () => { s.remove(); res(false); };
          document.head.appendChild(s);
        });
        if (ok) { resolve(); return; }
      }
      reject(new Error("解析组件加载失败，请检查网络连接"));
    });
  }

  function set_ai_import_status(msg, isErr) {
    const el = $("schedAiStatus");
    if (!el) return;
    if (!msg) { el.classList.add("hide"); return; }
    el.textContent = msg;
    el.classList.toggle("is-err", !!isErr);
    el.classList.remove("hide");
  }

  window.extract_pdf_for_schedule = async function extract_pdf_for_schedule(file) {
    set_ai_import_status("正在加载 PDF 解析引擎（含中文字库）…");
    await load_ext_script_any([
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
      "https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js"
    ]);
    const pdfjsLib = window.pdfjsLib;
    if (!pdfjsLib) throw new Error("PDF 引擎初始化失败");
    const buf = await file.arrayBuffer();
    // 禁用跨域 Worker 并配置 CJK CMap（解决正方教务系统导出 PDF 非嵌入中文字体空白问题！）
    const pdf = await pdfjsLib.getDocument({
      data: buf,
      disableWorker: true,
      cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/standard_fonts/"
    }).promise;
    set_ai_import_status(`正在按表格版面精准提取 PDF（共 ${pdf.numPages} 页）…`);

    // 1. 版面感知分列重构：按“星期一~星期日”表头横坐标把跨页课程精准归入对应星期列并自动缝合跨页折行
    const DAYS = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "日": 7, "天": 7 };
    const dayOf = s => { const m = String(s).replace(/\s+/g, "").match(/^(?:星期|周)([一二三四五六日天])$/); return m ? DAYS[m[1]] : 0; };
    const pageItems = [];
    let flatText = "";
    const maxPages = Math.min(pdf.numPages, 8);
    for (let p = 1; p <= maxPages; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const line = tc.items.map(it => it.str).join(" ").trim();
      if (line) flatText += line + "\n";
      const items = [];
      for (const it of tc.items) {
        const str = String(it.str || "");
        if (!str.trim()) continue;
        const m = pdfjsLib.Util.transform(vp.transform, it.transform);
        const x = m[4], y = m[5], w = Number(it.width) || 0;
        items.push({ p, s: str, x, y, cx: x + w / 2, w });
      }
      pageItems.push({ p, items });
    }

    let cols = null;
    for (const pg of pageItems) {
      const hs = pg.items.map(i => ({ i, d: dayOf(i.s) })).filter(o => o.d);
      if (hs.length >= 5) {
        const ys = hs.map(o => o.i.y).sort((a, b) => a - b);
        const mid = ys[Math.floor(ys.length / 2)];
        const row = hs.filter(o => Math.abs(o.i.y - mid) < 16).sort((a, b) => a.d - b.d);
        if (row.length >= 5) {
          cols = row.map(o => ({ d: o.d, x: o.i.x, cx: o.i.cx }));
          cols.hy = mid;
          break;
        }
      }
    }

    if (cols) {
      const gaps = [];
      for (let k = 1; k < cols.length; k++) gaps.push(cols[k].cx - cols[k - 1].cx);
      const colW = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] || 100;
      const leftBound = cols[0].cx - colW * 0.52;
      const rightBound = cols[cols.length - 1].cx + colW * 0.55;
      const perDay = new Map();
      const misc = [];
      for (const pg of pageItems) {
        const footerIt = pg.items.find(it => /^其他课程[：:]/.test(it.s.trim()));
        const footerY = footerIt ? footerIt.y - 6 : 99999;
        for (const it of pg.items) {
          if (dayOf(it.s)) continue;
          if (pg.p === 1 && it.y <= cols.hy + 6) continue;
          if (it.y >= footerY || it.w > colW * 1.35) { misc.push(it); continue; }
          if (it.x < leftBound - 10 || it.x > rightBound) continue;
          let best = cols[0], bd = Infinity;
          for (const c of cols) {
            const dd = Math.abs((it.x + Math.min(it.w, colW) * 0.3) - c.cx);
            if (dd < bd) { bd = dd; best = c; }
          }
          if (!perDay.has(best.d)) perDay.set(best.d, []);
          perDay.get(best.d).push(it);
        }
      }
      const nm = ["", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
      const out = [];
      for (const c of cols) {
        out.push(`【${nm[c.d]}】`);
        const arr = (perDay.get(c.d) || []).sort((a, b) => (a.p - b.p) || (a.y - b.y) || (a.x - b.x));
        let cur = "", prev = null;
        for (const it of arr) {
          const piece = it.s.replace(/\s+/g, "");
          if (!prev) cur = piece;
          else {
            const samePage = it.p === prev.p;
            const dy = samePage ? (it.y - prev.y) : 999;
            const startsCourse = /[★☆◆■]$/.test(piece) && !/^[:：\/(（]/.test(piece);
            const endsPrevCourse = /(?:教师[:：][\u4e00-\u9fa5]{2,4}|职称[:：][^\n/]{2,10})$/.test(cur) && !/^[\/:：]/.test(piece);
            const pageBreakContinue = !samePage && (/^(?:\(\d+-\d+节\)|[\u4e00-\u9fa5]{1,3}\/职称)/.test(piece) || /[★☆◆■]$/.test(cur) || /教师[:：][\u4e00-\u9fa5]{1,2}$/.test(cur));
            if (pageBreakContinue) cur += piece;
            else if (!samePage || dy > 18 || (endsPrevCourse && dy > 6) || (startsCourse && dy > 8 && cur.includes("教师"))) {
              if (cur) out.push(cur);
              cur = piece;
            } else cur += piece;
          }
          prev = it;
        }
        if (cur) out.push(cur);
      }
      if (misc.length) {
        out.push("【其他说明】");
        misc.sort((a, b) => (a.p - b.p) || (a.y - b.y) || (a.x - b.x));
        out.push(misc.map(m => m.s.trim()).join(" "));
      }
      const structuredText = out.join("\n").trim();
      if (structuredText.length >= 40) return { text: structuredText };
    }

    if (flatText.trim().length >= 30) {
      return { text: flatText.trim() };
    }
    // 2. 扫描版 PDF：最多渲染前 4 页高清图（避免漏掉第 2 页！）
    const renderCount = Math.min(pdf.numPages, 4);
    set_ai_import_status(`检测到扫描版 PDF，正在将前 ${renderCount} 页转为高清图片识别…`);
    const imgs = [];
    for (let p = 1; p <= renderCount; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 2.2 });
      const canvas = document.createElement("canvas");
      canvas.width = vp.width; canvas.height = vp.height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      imgs.push(canvas.toDataURL("image/jpeg", 0.90));
    }
    return { images: imgs, image: imgs[0] };
  }

  window.extract_xlsx_for_schedule = async function extract_xlsx_for_schedule(file) {
    set_ai_import_status("正在加载表格解析引擎…");
    await load_ext_script_any([
      "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
      "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js",
      "https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js"
    ]);
    const buf = await file.arrayBuffer();
    const wb = window.XLSX.read(buf, { type: "array" });
    let txt = "";
    for (const name of wb.SheetNames.slice(0, 3)) {
      txt += `[工作表:${name}]\n` + window.XLSX.utils.sheet_to_csv(wb.Sheets[name]) + "\n";
    }
    return { text: txt };
  }

  // 拖拽文件支持（支持多张课表截图）
  const dropEl = $("schedAiPickFileBtn");
  if (dropEl) {
    dropEl.addEventListener("dragover", e => { e.preventDefault(); dropEl.style.borderColor = "var(--blue)"; });
    dropEl.addEventListener("dragleave", () => { dropEl.style.borderColor = ""; });
    dropEl.addEventListener("drop", e => {
      e.preventDefault();
      dropEl.style.borderColor = "";
      if (e.dataTransfer?.files?.length) accept_picked_ai_files(e.dataTransfer.files);
    });
  }

  $("schedAiRunBtn")?.addEventListener("click", async () => {
    const pasted = ($("schedAiPasteText")?.value || "").trim();
    if (!pendingAiFiles.length && !pasted) {
      set_ai_import_status("请先选择课表文件，或粘贴课表文字", true);
      return;
    }
    const mode = document.querySelector('input[name="schedImportMode"]:checked')?.value || "merge";
    const btn = $("schedAiRunBtn");
    schedAiUserAborted = false;
    resetParsePreview();
    set_sched_ai_running(true);
    set_ai_import_status("正在准备高清识图与课表解析…");
    schedSetSyncLabel("AI 深度解析中…", true);

    let localTick = null;
    let ctrl = new AbortController();
    activeSchedAiCtrl = ctrl;
    let timeoutId = null;

    try {
      let payload = {};
      if (pendingAiFiles.length) {
        const first = pendingAiFiles[0];
        const fname = (first.name || "").toLowerCase();
        const ftype = (first.type || "").toLowerCase();
        const isImg = ftype.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/.test(fname);
        if (isImg) {
          set_ai_import_status(`正在高清预处理 ${pendingAiFiles.length} 张课表图片…`);
          const imgs = [];
          for (const f of pendingAiFiles.slice(0, 4)) {
            if (schedAiUserAborted || ctrl.signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
            const slices = await compress_sched_image_slices(f);
            for (const s of slices) {
              if (imgs.length < 6) imgs.push(s);
            }
          }
          payload.images = imgs;
          payload.image = imgs[0];
          if (pasted) payload.text = pasted;
        } else if (ftype === "application/pdf" || fname.endsWith(".pdf")) {
          payload = await extract_pdf_for_schedule(first);
          if (pasted) payload.text = (payload.text ? payload.text + "\n" : "") + pasted;
        } else if (fname.endsWith(".xlsx") || fname.endsWith(".xls")) {
          payload = await extract_xlsx_for_schedule(first);
          if (pasted) payload.text += "\n" + pasted;
        } else if (fname.endsWith(".docx")) {
          set_ai_import_status("正在读取 Word 文档内容…");
          payload = await window.extract_docx_for_ai(first);
          if (pasted) payload.text = (payload.text ? payload.text + "\n" : "") + pasted;
        } else if (fname.endsWith(".json")) {
          const raw = await first.text();
          if (activeSchedAiCtrl !== ctrl) return;
          try {
            const j = JSON.parse(raw);
            const arr = Array.isArray(j) ? j : (Array.isArray(j.courses) ? j.courses : null);
            if (arr && arr.length && arr[0].name && arr[0].day) {
              pendingParsedCourses = arr;
              pendingParsedWarnings = audit_parsed_courses_client(arr);
              pendingParsedNotes = "已直接载入标准课表文件，可在下方核对或修改后确认导入。";
              editingParsedIdx = -1;
              pendingStartDate = j.startDate || null;
              render_ai_parsed_workbench();
              set_ai_import_status(`已解析出 ${arr.length} 条课程，核对无误后点击“确认导入课表”。`);
              return;
            }
          } catch {}
          payload.text = raw + (pasted ? "\n" + pasted : "");
        } else {
          payload.text = (await first.text()) + (pasted ? "\n" + pasted : "");
        }
      } else {
        payload.text = pasted;
      }

      if (schedAiUserAborted || ctrl.signal.aborted) {
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      }

      const startedAt = Date.now();
      let lastStage = payload.images?.length
        ? (payload.images.length > pendingAiFiles.length
            ? "已自动切分长图，正在高清逐格识图…"
            : "正在高清识图并逐列核对星期与节次…")
        : "正在用强力 AI 深度思考解析课表结构…";
      set_ai_import_status(`${lastStage}（可随时点击“停止导入”）`);

      localTick = setInterval(() => {
        const sec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        set_ai_import_status(`${lastStage}（已用时 ${sec} 秒）`);
      }, 1000);

      timeoutId = setTimeout(() => ctrl.abort(), 185000);

      pendingParsedCourses = [];
      pendingParsedWarnings = [];
      pendingParsedDiffSummary = "";
      pendingRefineUndoSnapshot = null;
      const resp = await fetch(api_base + "/schedule/parse", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {})
        },
        body: JSON.stringify({ ...payload, stream: true }),
        signal: ctrl.signal
      });

      if (activeSchedAiCtrl !== ctrl) return;
      if (resp.status === 401) return handle_session_expired();
      const ct = (resp.headers.get("content-type") || "").toLowerCase();
      let res = null;

      if (ct.includes("text/event-stream") && resp.body) {
        const reader = resp.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        while (true) {
          const { done, value } = await reader.read();
          if (activeSchedAiCtrl !== ctrl) return;
          buf += done ? dec.decode() : dec.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = done ? "" : lines.pop() || "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const d = line.slice(5).trim();
            if (!d || d === "[DONE]") continue;
            let ev = null;
            try { ev = JSON.parse(d); } catch { continue; }
            if (ev.type === "progress" && ev.stage) {
              lastStage = ev.stage;
              const sec = Number.isFinite(ev.elapsed) ? ev.elapsed : Math.round((Date.now() - startedAt) / 1000);
              set_ai_import_status(`${lastStage}（已用时 ${sec} 秒）`);
            } else if (ev.type === "course" && ev.course) {
              set_ai_import_status("已识别课程：" + (ev.course.name || "") + "，正在核对完整课表…");
            } else if (ev.type === "result") {
              res = ev;
            } else if (ev.type === "error") {
              throw new Error(ev.detail || ev.error || "课表解析失败");
            }
          }
          if (done) break;
        }
      } else {
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(data?.detail || data?.error || data?.message || `课表解析失败（HTTP ${resp.status}）`);
        res = data;
      }

      if (activeSchedAiCtrl !== ctrl) return;
      const parsed = Array.isArray(res?.courses) ? res.courses : [];
      if (!parsed.length) {
        resetParsePreview();
        set_ai_import_status(!res ? "解析连接中断，未收到完整课表，请重试" : "未识别到有效课程，请确认内容清晰或尝试直接粘贴文字", true);
        return;
      }

      pendingParsedCourses = parsed;
      pendingParsedWarnings = Array.isArray(res?.warnings) ? res.warnings : audit_parsed_courses_client(parsed);
      pendingParsedNotes = String(res?.notes || "").trim();
      pendingParsedHealth = Number.isFinite(Number(res?.health_score)) ? Number(res.health_score) : null;
      pendingParsedSelfHealed = res?.self_healed === true;
      pendingParsedWorkload = res?.workload || null;
      pendingParsedDiffSummary = "";
      editingParsedIdx = -1;
      render_ai_parsed_workbench();
      requestAnimationFrame(() => $("schedAiPreview")?.scrollIntoView({ behavior: "smooth", block: "start" }));
      schedSetSyncLabel("识别完成，待确认", false);
      set_ai_import_status(pendingParsedWarnings.length
        ? `识别完成！共 ${parsed.length} 条课程（含 ${pendingParsedWarnings.length} 处提醒），修改核对后点“确认导入课表”。`
        : `识别完成！共 ${parsed.length} 条课程，可在下方微调或直接点击“确认导入课表”。`);
    } catch (err) {
      if (activeSchedAiCtrl !== ctrl) return;
      resetParsePreview();
      if (schedAiUserAborted) {
        schedSetSyncLabel("已停止解析", false);
        set_ai_import_status("已停止本次 AI 导入，可重新选择文件或再次识别");
      } else {
        schedSetSyncLabel("导入失败", false);
        const msg = err && err.name === "AbortError"
          ? "深度解析超时，建议分批上传或改用文字/表格导入"
          : (err?.message || "课表解析失败，请重试");
        set_ai_import_status(msg, true);
      }
    } finally {
      if (localTick) clearInterval(localTick);
      if (timeoutId) clearTimeout(timeoutId);
      if (activeSchedAiCtrl === ctrl) { activeSchedAiCtrl = null; set_sched_ai_running(false); }
    }
  });

  // 可视化周次点选器双向联动
  $("scWeeksGrid")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-wk]");
    if (!btn) return;
    const wk = Number(btn.dataset.wk);
    const set = schedParseWeeks($("scWeeks")?.value || "");
    if (set.has(wk)) set.delete(wk); else set.add(wk);
    $("scWeeks").value = format_sched_weeks_set(set);
    render_sched_weeks_grid();
  });
  $("scWeeks")?.addEventListener("input", render_sched_weeks_grid);
  document.querySelectorAll("[data-wq]").forEach(btn => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.wq;
      const set = new Set();
      if (mode === "all") for (let w = 1; w <= schedState.totalWeeks; w++) set.add(w);
      if (mode === "odd") for (let w = 1; w <= schedState.totalWeeks; w += 2) set.add(w);
      if (mode === "even") for (let w = 2; w <= schedState.totalWeeks; w += 2) set.add(w);
      $("scWeeks").value = format_sched_weeks_set(set);
      render_sched_weeks_grid();
    });
  });

  // 复制为新课程
  $("btnSchedDuplicateCourse")?.addEventListener("click", () => {
    schedState.editingIdx = -1;
    $("schedCourseDlgTitle").textContent = "复制为新课程（请修改星期或节次）";
    $("btnSchedDeleteCourse")?.classList.add("hide");
    $("schedEditToolsRow")?.classList.add("hide");
    toast("已切换为新建副本，改好时间后点保存即可");
  });

  // 一键记为待办
  $("btnSchedToTask")?.addEventListener("click", async () => {
    const name = ($("scName")?.value || "").trim();
    if (!name) return;
    const note = prompt("输入这门课的待办内容：", `【${name}】完成课后作业`);
    if (!note || !note.trim()) return;
    try {
      await api("/tasks", {
        method: "POST",
        body: JSON.stringify({ title: note.trim(), due_date: "" })
      });
      if (typeof load_tasks === "function") load_tasks();
      toast("已添加到「我的待办」");
    } catch (err) {
      toast(err?.message || "添加待办失败");
    }
  });
})();

async function execute_single_schedule_act(act) {
  const courses = Array.isArray(act.courses) ? act.courses : [];
  const hasStart = /^\d{4}-\d{2}-\d{2}$/.test(String(act.start_date || ""));
  const hasWeeks = Number(act.total_weeks) >= 1 && Number(act.total_weeks) <= 30;
  if (hasStart) schedState.startDate = act.start_date;
  if (hasWeeks) schedState.totalWeeks = Number(act.total_weeks);

  if (act.mode === "merge" && courses.length) {
    schedState.courses = [...schedState.courses, ...courses];
  } else if (act.mode === "replace" && courses.length) {
    schedState.courses = courses;
  } else if (act.mode === "delete" && act.match) {
    const targetName = String(act.match.name || "").trim();
    const targetDay = act.match.day ? Number(act.match.day) : 0;
    const targetStart = act.match.start ? Number(act.match.start) : 0;
    if (!targetName && !targetDay && !targetStart) {
      toast("删除条件为空，已拦截全表清空");
      return;
    }
    schedState.courses = schedState.courses.filter(c => {
      const nameOk = !targetName || String(c.name || "").includes(targetName);
      const dayOk = !targetDay || Number(c.day) === targetDay;
      const startOk = !targetStart || Number(c.start) === targetStart;
      return !(nameOk && dayOk && startOk);
    });
  }
  schedQueueSync();
  render_schedule_all();
}

async function apply_ai_schedule_action(rawText, toolsEl, opts = {}) {
  if (!toolsEl || toolsEl.dataset.schedRendered) return;
  const allowWrite = opts && opts.allowWrite === true;
  const allowNav = opts && opts.allowNav === true;
  const txt = String(rawText || "");
  const actions = [];

  const agentMatches = [...txt.matchAll(/<!--\s*AGENT_ACTIONS\s*([\s\S]*?)\s*(?:AGENT_ACTIONS)?-->/g)];
  for (const m of agentMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      if (Array.isArray(parsed)) actions.push(...parsed);
      else if (parsed && typeof parsed === "object") actions.push(parsed);
    } catch {}
  }
  const schedMatches = [...txt.matchAll(/<!--\s*SCHEDULE_ACTION\s*([\s\S]*?)\s*(?:SCHEDULE_ACTION)?-->/g)];
  for (const m of schedMatches) {
    try {
      const obj = JSON.parse(m[1].trim());
      if (obj && obj.mode) actions.push({ type: "schedule", ...obj });
    } catch {}
  }

  if (!actions.length) return;
  toolsEl.dataset.schedRendered = "1";

  const plainAnswerLen = txt.replace(hidden_meta_block_re, "").trim().length;
  const deferNavAsCard = plainAnswerLen > 45;
  const PAGE_LABELS = {
    home: "总览工作台", notices: "通知公告", tasks: "我的待办", ai: "校务指南 AI",
    knowledge: "校规制度库", schedule: "超级课表", parser: "群通知拆解",
    academic: "学业与奖助", guide: "校园办事向导", schedtools: "超级课表助手",
    users: "用户管理", analytics: "数据统计"
  };
  const TOOL_LABELS = {
    notice_parser: "群通知拆解", parser: "群通知拆解",
    gpa_calc: "GPA 绩点计算", academic_check: "学业与奖助自查", academic: "学业与奖助自查",
    eligibility: "奖助资格自查", guide_wizard: "校园办事向导", guide: "校园办事向导",
    sched_tools: "超级课表助手", sched_exams: "考试倒计时", sched_free: "本周空档查询",
    sched_ics: "导出日历 (.ics)", custom_kb: "新增校规文件", school_picker: "切换目标高校"
  };

  const autoLogs = [];
  const confirmActs = [];

  for (const act of actions) {
    if (!act || !act.type) continue;
    if (act.type === "open_doc" && act.title) {
      if (!allowNav && !allowWrite) continue;
      const docTitle = String(act.title || "").trim();
      if (docTitle && typeof open_doc_reader === "function") {
        if (deferNavAsCard) {
          confirmActs.push({ type: "nav_card", icon: "book", label: `查阅校规原文《${docTitle}》`, btnText: "立即查看原文", run: () => open_doc_reader(docTitle) });
        } else {
          autoLogs.push(`已为你打开校规原文《${docTitle}》`);
          setTimeout(() => open_doc_reader(docTitle), 320);
        }
      }
    } else if (act.type === "navigate" && act.page) {
      if (!allowNav && !allowWrite) continue;
      const allowedPages = new Set(["home", "notices", "tasks", "ai", "knowledge", "schedule", "parser", "academic", "guide", "schedtools", "users", "analytics"]);
      if (allowedPages.has(act.page)) {
        const pLabel = PAGE_LABELS[act.page] || act.page;
        const studioPages = new Set(["parser", "academic", "guide", "schedtools", "schedule", "tasks"]);
        const canInStudio = cur_page === "ai" && studioPages.has(act.page) && typeof window.open_ai_studio === "function";
        if (deferNavAsCard) {
          confirmActs.push({
            type: "nav_card",
            icon: act.page === "schedule" ? "calendar" : (act.page === "tasks" ? "check-square" : "sparkles"),
            shortLabel: pLabel,
            label: canInStudio ? `在工具舱打开「${pLabel}」` : `前往「${pLabel}」`,
            btnText: canInStudio ? `同屏打开${pLabel}` : "立即跳转",
            fullPage: canInStudio ? act.page : "",
            run: () => (canInStudio ? window.open_ai_studio(act.page) : go(act.page))
          });
        } else {
          autoLogs.push(`已为你打开「${pLabel}」`);
          setTimeout(() => (canInStudio ? window.open_ai_studio(act.page) : go(act.page)), 360);
        }
      }
    } else if (act.type === "open_tool" && act.tool) {
      if (!allowNav && !allowWrite) continue;
      const tLabel = TOOL_LABELS[act.tool] || "校务工具";
      if (deferNavAsCard) {
        confirmActs.push({ type: "nav_card", icon: "sparkles", label: `打开「${tLabel}」`, btnText: `打开${tLabel}`, run: () => window.invoke_campus_tool?.(act.tool, act) });
      } else {
        autoLogs.push(`已为你打开「${tLabel}」`);
        setTimeout(() => window.invoke_campus_tool?.(act.tool, act), 320);
      }
    } else if (act.type === "prefill_guide") {
      if (!allowNav && !allowWrite) continue;
      if (deferNavAsCard) {
        confirmActs.push({ type: "nav_card", icon: "clipboard", label: "打开校园办事向导并预填申请表", btnText: "前往办事向导", run: () => window.invoke_campus_tool?.("guide_wizard", act) });
      } else {
        autoLogs.push(`已为你打开办事向导并预填申请表`);
        setTimeout(() => window.invoke_campus_tool?.("guide_wizard", act), 320);
      }
    } else if (act.type === "check_eligibility") {
      if (!allowNav && !allowWrite) continue;
      if (deferNavAsCard) {
        confirmActs.push({ type: "nav_card", icon: "award", label: "打开奖助资格自查（已同步条件）", btnText: "前往奖助自查", run: () => window.invoke_campus_tool?.("eligibility", act) });
      } else {
        autoLogs.push(`已为你打开奖助资格自查`);
        setTimeout(() => window.invoke_campus_tool?.("eligibility", act), 320);
      }
    } else if (act.type === "add_custom_kb" && me?.role === "admin") {
      autoLogs.push(`已为你打开新增校规文件表单`);
      setTimeout(() => window.open_custom_doc_dialog?.(act), 320);
    } else if (!allowWrite) {
      // 第三道物理安全锁：后端未授权写操作时，前端绝不静默执行任何待办/课表/公告写入
      continue;
    } else if (act.type === "import_gpa" && Array.isArray(act.courses) && act.courses.length) {
      confirmActs.push(act);
    } else if (act.type === "add_exams" && Array.isArray(act.items) && act.items.length) {
      confirmActs.push(act);
    } else if (act.type === "add_tasks" && Array.isArray(act.items) && act.items.length) {
      const validItems = act.items.slice(0, 6).filter(it => String(it?.title || "").trim());
      if (validItems.length) confirmActs.push({ ...act, items: validItems });
    } else if ((act.type === "complete_task" || act.type === "delete_task") && act.id) {
      confirmActs.push(act);
    } else if (act.type === "schedule") {
      confirmActs.push(act);
    } else if (act.type === "publish_notice" && me?.role === "admin") {
      confirmActs.push(act);
    }
  }

  if (autoLogs.length) {
    const noteEl = document.createElement("div");
    noteEl.className = "sched-chat-confirm";
    noteEl.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><span>${schedEsc(autoLogs.join("；"))}</span></div>`;
    toolsEl.parentElement?.insertBefore(noteEl, toolsEl.nextSibling);
    toast(autoLogs[0]);
  }

  if (confirmActs.some(a => a.type === "add_tasks")) {
    toolsEl.querySelector(".todo-action-btn")?.classList.add("hide");
  }

  if (confirmActs.length) {
    const hub = document.createElement("div");
    hub.className = confirmActs.length >= 2 ? "ai-hub-card is-multi" : "ai-hub-card";

    const getTabMeta = act => {
      if (act.type === "add_tasks") return { icon: "check-square", text: `待办 (${act.items.length})` };
      if (act.type === "complete_task") return { icon: "check-square", text: "完成待办" };
      if (act.type === "delete_task") return { icon: "trash", text: "删除待办" };
      if (act.type === "schedule") return { icon: "calendar", text: `课表${Array.isArray(act.courses) && act.courses.length ? ` (${act.courses.length})` : ""}` };
      if (act.type === "publish_notice") return { icon: "bell", text: "发布公告" };
      if (act.type === "import_gpa") return { icon: "gauge", text: `GPA (${act.courses.length})` };
      if (act.type === "add_exams") return { icon: "clock", text: `考试 (${act.items.length})` };
      return { icon: act.icon || "sparkles", text: act.shortLabel || String(act.btnText || act.label || "工具").replace(/^(立即|同屏|打开|前往)/, "").slice(0, 8) };
    };

    const tabBar = confirmActs.length >= 2 ? document.createElement("div") : null;
    if (tabBar) {
      tabBar.className = "ai-hub-tabs";
      tabBar.setAttribute("role", "tablist");
      hub.appendChild(tabBar);
    }

    const bodyHost = document.createElement("div");
    bodyHost.className = "ai-hub-body";
    hub.appendChild(bodyHost);

    const panes = [];
    const tabBtns = [];

    const activateIdx = i => {
      tabBtns.forEach((b, idx) => {
        b.classList.toggle("active", idx === i);
        b.setAttribute("aria-selected", idx === i ? "true" : "false");
      });
      panes.forEach((p, idx) => p.classList.toggle("hide", idx !== i));
    };

    const markTabDone = i => {
      if (tabBtns[i]) tabBtns[i].classList.add("is-done");
    };

    confirmActs.forEach((act, idx) => {
      if (tabBar) {
        const meta = getTabMeta(act);
        const tb = document.createElement("button");
        tb.type = "button";
        tb.className = "ai-hub-tab" + (idx === 0 ? " active" : "");
        tb.setAttribute("role", "tab");
        tb.setAttribute("aria-selected", idx === 0 ? "true" : "false");
        tb.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#i-${schedEsc(meta.icon)}"/></svg><span>${schedEsc(meta.text)}</span>`;
        tb.onclick = () => activateIdx(idx);
        tabBar.appendChild(tb);
        tabBtns.push(tb);
      }

      const card = document.createElement("div");
      card.className = "ai-hub-pane" + (idx === 0 ? "" : " hide");

      if (act.type === "nav_card") {
        card.innerHTML = `
          <div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-${schedEsc(act.icon || "sparkles")}"/></svg><span>${schedEsc(act.label)}</span></div>
          <div class="sched-chat-confirm-actions">
            <button type="button" class="sched-btn-primary" data-act="go">${schedEsc(act.btnText || "立即打开")}</button>
            ${act.fullPage ? `<button type="button" class="sched-btn-ghost" data-act="full">全页查看</button>` : ""}
          </div>`;
        card.querySelector('[data-act="go"]').onclick = () => {
          if (typeof act.run === "function") act.run();
        };
        card.querySelector('[data-act="full"]')?.addEventListener("click", () => go(act.fullPage));
      } else if (act.type === "add_tasks") {
        const previewLines = act.items.map(it =>
          `• ${schedEsc(it.title)}${it.due_date ? "（截止 " + schedEsc(it.due_date) + "）" : ""}`
        ).join("<br>");
        card.innerHTML = `
          <div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check-square"/></svg><span>待确认添加 ${act.items.length} 条待办</span></div>
          <div class="sched-chat-confirm-list">${previewLines}</div>
          <div class="sched-chat-confirm-actions">
            <button type="button" class="sched-btn-primary" data-act="confirm">确认加入待办</button>
            <button type="button" class="sched-btn-ghost" data-act="open-studio">查看我的待办</button>
            <button type="button" class="sched-btn-ghost" data-act="cancel">暂不添加</button>
          </div>`;
        card.querySelector('[data-act="open-studio"]')?.addEventListener("click", () => window.open_ai_studio?.("tasks"));
        card.querySelector('[data-act="confirm"]').onclick = async () => {
          let added = 0;
          for (const it of act.items) {
            try {
              await api("/tasks", {
                method: "POST",
                body: JSON.stringify({ title: String(it.title).trim(), due_date: String(it.due_date || "").trim() })
              });
              added++;
            } catch {}
          }
          try {
            tasks = await api("/tasks"); tasksFullLoaded = true;
            render_tasks();
            render_home();
            window.refresh_ai_studio_live?.();
          } catch {}
          toast(added ? `已添加 ${added} 条待办` : "添加待办失败");
          markTabDone(idx);
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><span>已确认添加 ${added} 条待办</span></div>`;
        };
        card.querySelector('[data-act="cancel"]').onclick = () => {
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg><span>已忽略该待办建议</span></div>`;
          toast("已忽略该待办建议");
        };
      } else if (act.type === "complete_task") {
        card.innerHTML = `
          <div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check-square"/></svg><span>待确认完成待办：「${schedEsc(act.title || act.id)}」</span></div>
          <div class="sched-chat-confirm-actions">
            <button type="button" class="sched-btn-primary" data-act="confirm">确认标记完成</button>
            <button type="button" class="sched-btn-ghost" data-act="cancel">取消</button>
          </div>`;
        card.querySelector('[data-act="confirm"]').onclick = async () => {
          try {
            await api("/tasks/" + Number(act.id), { method: "PATCH", body: JSON.stringify({ status: "completed" }) });
            tasks = await api("/tasks"); tasksFullLoaded = true;
            render_tasks();
            render_home();
            window.refresh_ai_studio_live?.();
            toast("已标记为完成");
            markTabDone(idx);
            card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><span>已标记完成「${schedEsc(act.title || act.id)}」</span></div>`;
          } catch { toast("操作失败"); }
        };
        card.querySelector('[data-act="cancel"]').onclick = () => {
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg><span>已取消操作</span></div>`;
        };
      } else if (act.type === "delete_task") {
        card.innerHTML = `
          <div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg><span>待确认删除待办：「${schedEsc(act.title || act.id)}」</span></div>
          <div class="sched-chat-confirm-actions">
            <button type="button" class="sched-btn-primary" data-act="confirm">确认删除</button>
            <button type="button" class="sched-btn-ghost" data-act="cancel">取消</button>
          </div>`;
        card.querySelector('[data-act="confirm"]').onclick = async () => {
          try {
            await api("/tasks/" + Number(act.id), { method: "DELETE" });
            tasks = await api("/tasks"); tasksFullLoaded = true;
            render_tasks();
            render_home();
            window.refresh_ai_studio_live?.();
            toast("已删除待办");
            markTabDone(idx);
            card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><span>已删除待办「${schedEsc(act.title || act.id)}」</span></div>`;
          } catch { toast("删除失败"); }
        };
        card.querySelector('[data-act="cancel"]').onclick = () => {
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg><span>已取消删除</span></div>`;
        };
      } else if (act.type === "schedule") {
        const courses = Array.isArray(act.courses) ? act.courses : [];
        const isReplace = act.mode === "replace";
        const previewLines = courses.slice(0, 5).map(c =>
          `• ${SCHED_DAY_SHORT[c.day] || ""} 第${c.start}-${c.end}节《${schedEsc(c.name)}》${c.room ? " @ " + schedEsc(c.room) : ""}`
        ).join("<br>");
        card.innerHTML = `
          <div class="sched-chat-confirm-head"><svg class="ico ico-star" aria-hidden="true"><use href="#i-ai-brand"/></svg><span>${isReplace ? `待确认：整套替换为 ${courses.length} 条新课程` : `待确认：更新超级课表（${courses.length ? courses.length + " 条课程" : "课表调整"}）`}</span></div>
          ${previewLines ? `<div class="sched-chat-confirm-list">${previewLines}${courses.length > 5 ? `<br>…等共 ${courses.length} 条` : ""}</div>` : ""}
          <div class="sched-chat-confirm-actions">
            <button type="button" class="sched-btn-primary" data-act="confirm">${isReplace ? "确认覆盖并同步" : "确认写入课表"}</button>
            <button type="button" class="sched-btn-ghost" data-act="open-studio">同屏对照课表</button>
            <button type="button" class="sched-btn-ghost" data-act="cancel">暂不应用</button>
          </div>`;
        card.querySelector('[data-act="open-studio"]')?.addEventListener("click", () => window.open_ai_studio?.("schedule"));
        card.querySelector('[data-act="confirm"]').onclick = async () => {
          await execute_single_schedule_act(act);
          window.refresh_ai_studio_live?.();
          toast("已确认更新课表并同步云端");
          markTabDone(idx);
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><span>已写入超级课表并同步云端</span></div>`;
        };
        card.querySelector('[data-act="cancel"]').onclick = () => {
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg><span>已取消课表修改</span></div>`;
          toast("已取消课表修改");
        };
      } else if (act.type === "publish_notice") {
        card.innerHTML = `
          <div class="sched-chat-confirm-head"><svg class="ico ico-star" aria-hidden="true"><use href="#i-bell"/></svg><span>管理员公告待确认：《${schedEsc(act.title || "校园通知")}》</span></div>
          <div class="sched-chat-confirm-list">${schedEsc(String(act.body || "").slice(0, 140))}</div>
          <div class="sched-chat-confirm-actions">
            <button type="button" class="sched-btn-primary" data-act="confirm">确认发布全校公告</button>
            <button type="button" class="sched-btn-ghost" data-act="cancel">取消</button>
          </div>`;
        card.querySelector('[data-act="confirm"]').onclick = async () => {
          try {
            await api("/notices", {
              method: "POST",
              body: JSON.stringify({
                title: act.title || "校园通知",
                category: act.category || "校园通知",
                audience: act.audience || "全体学生",
                body: act.body || "",
                deadline: act.deadline || ""
              })
            });
            await refresh();
            toast("公告已正式发布");
            markTabDone(idx);
            card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><span>已正式发布通知公告</span></div>`;
          } catch (err) {
            toast(err?.message || "发布失败");
          }
        };
        card.querySelector('[data-act="cancel"]').onclick = () => {
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg><span>已取消发布</span></div>`;
        };
      } else if (act.type === "import_gpa") {
        const list = act.courses.slice(0, 12);
        const preview = list.map(c => `• ${schedEsc(c.name)}（${Number(c.credit) || 3} 学分 · ${Number(c.score) || 0} 分）`).join("<br>");
        card.innerHTML = `
          <div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-gauge"/></svg><span>待确认：导入 ${list.length} 门课程并同屏打开 GPA 换算</span></div>
          <div class="sched-chat-confirm-list">${preview}</div>
          <div class="sched-chat-confirm-actions">
            <button type="button" class="sched-btn-primary" data-act="confirm">确认导入并同屏核算</button>
            <button type="button" class="sched-btn-ghost" data-act="cancel">取消</button>
          </div>`;
        card.querySelector('[data-act="confirm"]').onclick = () => {
          window.invoke_campus_tool?.("import_gpa", { courses: list });
          markTabDone(idx);
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><span>已导入 ${list.length} 门课程并在工具舱打开 GPA 核算</span></div>`;
        };
        card.querySelector('[data-act="cancel"]').onclick = () => {
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg><span>已取消导入</span></div>`;
        };
      } else if (act.type === "add_exams") {
        const list = act.items.slice(0, 8);
        const preview = list.map(it => `• ${schedEsc(it.title)}${it.date ? "（" + schedEsc(it.date) + "）" : ""}${it.place ? " @ " + schedEsc(it.place) : ""}`).join("<br>");
        card.innerHTML = `
          <div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg><span>待确认：加入 ${list.length} 场考试倒计时</span></div>
          <div class="sched-chat-confirm-list">${preview}</div>
          <div class="sched-chat-confirm-actions">
            <button type="button" class="sched-btn-primary" data-act="confirm">确认写入并同屏查看</button>
            <button type="button" class="sched-btn-ghost" data-act="cancel">取消</button>
          </div>`;
        card.querySelector('[data-act="confirm"]').onclick = () => {
          window.invoke_campus_tool?.("add_exams", { items: list });
          markTabDone(idx);
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><span>已写入考试倒计时并在工具舱打开</span></div>`;
        };
        card.querySelector('[data-act="cancel"]').onclick = () => {
          card.innerHTML = `<div class="sched-chat-confirm-head"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg><span>已取消写入</span></div>`;
        };
      }

      bodyHost.appendChild(card);
      panes.push(card);
    });

    if (panes.length) {
      toolsEl.parentElement?.insertBefore(hub, toolsEl.nextSibling);
    }
  }
}

(function init_all_dialog_swipe_to_close() {
  const hasScrolledDescendant = (target, stopAt) => {
    let el = target instanceof Element ? target : target?.parentElement;
    while (el && el !== stopAt) {
      if (el.scrollTop > 1) return true;
      el = el.parentElement;
    }
    if (stopAt.scrollTop > 1) return true;
    // 还要检查弹窗内部的主滚动容器（如 .ct-body / .spotlight-body / .school-list / .sched-ai-body），即便手指落点在卡片间隙
    const mainBodies = stopAt.querySelectorAll(".ct-body, .spotlight-body, .school-list, .sched-ai-body, .sched-ai-preview, .sched-dlg-form");
    for (const b of mainBodies) {
      if (b.scrollTop > 1) return true;
    }
    return false;
  };

  const isHorizontalScroller = (target, stopAt) => {
    let el = target instanceof Element ? target : target?.parentElement;
    while (el && el !== stopAt) {
      if (el.scrollWidth > el.clientWidth + 4) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === "auto" || ox === "scroll" || ox === "overlay") return true;
      }
      el = el.parentElement;
    }
    return false;
  };

  document.querySelectorAll("dialog:not(#docDialog)").forEach(dlg => {
    // 点击弹窗外部遮罩关闭
    dlg.addEventListener("click", e => {
      if (e.target === dlg) dlg.close();
    });

    let startX = 0, startY = 0, startTime = 0, curY = 0;
    let dragging = false, allowDrag = false, inHeaderZone = false, touchTarget = null;

    dlg.addEventListener("touchstart", e => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      const rect = dlg.getBoundingClientRect();
      touchTarget = e.target;
      startX = t.clientX;
      startY = t.clientY;
      startTime = Date.now();
      curY = 0;
      dragging = false;

      // 在输入框/文本域/下拉框内绝不劫持下拉关闭
      if (touchTarget instanceof Element && touchTarget.closest("input, textarea, select, [contenteditable]")) {
        allowDrag = false;
        return;
      }

      const inHeaderEl = touchTarget instanceof Element && !!touchTarget.closest(".dialoghead, .spotlight-head, .sched-ai-head");
      inHeaderZone = inHeaderEl || (t.clientY - rect.top) <= 56;
      // 严苛防误滑法则：如果弹窗内滚动区已经向下滑过（scrollTop > 1），无论手指从哪开始，一律禁止在滚回顶部的同一笔手势里触发下拉关闭弹窗！
      // 用户必须先滑回最顶端松手，再在顶端或顶部抓手向下拉，才能关闭弹窗。
      const alreadyScrolled = hasScrolledDescendant(touchTarget, dlg);
      allowDrag = !alreadyScrolled;
    }, { passive: true });

    dlg.addEventListener("touchmove", e => {
      if (!allowDrag || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      // 一旦判定为向上滚动内容或横向滑动标签条，本次手势永久放弃下拉关闭，绝不中途抢手势
      if (!dragging) {
        if (dy < -6) {
          allowDrag = false;
          return;
        }
        if (Math.abs(dx) > 8 && Math.abs(dx) >= Math.abs(dy) * 0.85) {
          allowDrag = false;
          return;
        }
        if (!inHeaderZone && isHorizontalScroller(touchTarget, dlg) && Math.abs(dx) > 4) {
          allowDrag = false;
          return;
        }
        if (!inHeaderZone && hasScrolledDescendant(touchTarget, dlg)) {
          allowDrag = false;
          return;
        }
      }

      if (dy <= 0) {
        if (dragging) {
          curY = 0;
          dlg.style.transform = "";
        }
        return;
      }

      const threshold = inHeaderZone ? 10 : 18;
      if (dy > threshold && (dragging || dy > Math.abs(dx) * 1.4)) {
        dragging = true;
        curY = dy;
        dlg.style.transition = "none";
        dlg.style.transform = `translateY(${dy}px)`;
        if (e.cancelable) e.preventDefault();
      }
    }, { passive: false });

    const finishDrag = () => {
      if (!dragging) return;
      dragging = false;
      const dt = Math.max(1, Date.now() - startTime);
      const velocity = curY / dt;
      if (curY > 92 || (curY > 44 && velocity > 0.55)) {
        dlg.style.transition = "transform 0.18s cubic-bezier(0.32, 0.72, 0.3, 1)";
        dlg.style.transform = "translateY(100%)";
        setTimeout(() => {
          dlg.close();
          dlg.style.transition = "";
          dlg.style.transform = "";
        }, 175);
      } else {
        dlg.style.transition = "transform 0.22s cubic-bezier(0.32, 0.72, 0.3, 1)";
        dlg.style.transform = "translateY(0)";
        setTimeout(() => {
          dlg.style.transition = "";
          dlg.style.transform = "";
        }, 220);
      }
    };

    dlg.addEventListener("touchend", finishDrag, { passive: true });
    dlg.addEventListener("touchcancel", finishDrag, { passive: true });
  });
})();
window.__xzSchedUiLoaded = true;
