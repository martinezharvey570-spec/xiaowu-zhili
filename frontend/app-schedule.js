/* ===== T5 懒加载分包：超级课表渲染、编辑与截图压缩（首页仅保留轻量课表摘要条） ===== */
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
const SCHED_MAX_CONFLICT_RETRIES = 3;
let schedConflictRetries = 0;
let schedConflictTimer = null;
function schedQueueSync(delayMs = 450) {
  ++schedSyncSeq;
  schedState.dirty = true;
  if (!schedSaveLocal()) toast("本地空间不足，课表同步前请勿关闭页面");
  clearTimeout(schedState.saveTimer);
  schedSetSyncLabel("正在同步…",true);
  schedState.saveTimer = setTimeout(syncSchedule, delayMs);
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
    schedConflictRetries = 0;
    clearTimeout(schedConflictTimer);
    schedConflictTimer = null;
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
      schedConflictRetries++;
      if (schedConflictRetries > SCHED_MAX_CONFLICT_RETRIES) {
        schedSetSyncLabel("版本冲突，已保留本机编辑", false);
        toast("课表存在持续版本冲突，已暂停自动同步并保留本机编辑");
        return;
      }
      const backoff = Math.min(4000, 600 * Math.pow(2, schedConflictRetries - 1));
      clearTimeout(schedConflictTimer);
      schedConflictTimer = setTimeout(() => { schedConflictTimer = null; void load_schedule(); }, backoff);
      return;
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
      if (same) {
        schedState.dirty = false;
        schedConflictRetries = 0;
      } else if (__inBootRevalidate || schedConflictRetries >= SCHED_MAX_CONFLICT_RETRIES) {
        schedSetSyncLabel("版本冲突，保留本机编辑", false);
        conflict = true;
      } else {
        const useLocal = typeof ui_confirm === "function"
          ? await ui_confirm("云端课表已变更。点击“确定”用本机课表覆盖云端，点击“取消”改用云端或稍后再处理。", { title: "课表版本冲突" })
          : false;
        if (useLocal) {
          schedState.version = version;
          schedConflictRetries = 0;
        } else {
          schedSetSyncLabel("版本冲突，保留本机编辑", false);
          conflict = true;
        }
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

  $("btnSchedDeleteCourse")?.addEventListener("click", async () => {
    if (schedState.editingIdx < 0) return;
    const ok = typeof ui_confirm === "function"
      ? await ui_confirm("确定删除这门课程吗？", { title: "删除课程", danger: true })
      : true;
    if (!ok) return;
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
window.__xzRealLoadSchedule = load_schedule;
window.__xzScheduleLoaded = true;
