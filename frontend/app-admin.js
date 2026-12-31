/* ===== T5 懒加载分包：管理员用户管理与数据统计（仅管理员按需加载） ===== */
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
window.__xzAdminLoaded = true;
