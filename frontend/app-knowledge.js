/* ===== T5 懒加载分包：校规制度库与原文阅读器（首次进入制度库或打开原文时按需加载） ===== */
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

function __xzKnowledgeClearAllCaches() {
  all_knowledge_docs_cache = null;
  __kbDeptCountsCache = null;
  __kbDocCache.clear();
  __kbDocInflight.clear();
  __kbChunkState = { dept: "", offset: 0, totalFiltered: 0, hasMore: false, loadingMore: false, docs: [], renderedCount: 0, observer: null, seq: ++knowledge_request_seq };
  try { localStorage.removeItem(KB_LIST_CACHE_KEY); } catch {}
}
window.__xzInvalidateKbCachesImpl = __xzKnowledgeClearAllCaches;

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
    /* 制度原文弹窗可从 AI/搜索等跨页入口直接打开：并行拉取样式与正文，避免样式超时串行阻塞阅读器 */
  const cssPromise = ensure_page_css("knowledge").catch(() => false);
  const clean_title = String(doc_title).split(" · ")[0].trim();
  const hlList = Array.isArray(highlight_articles)
    ? highlight_articles.map(s => String(s || "").trim()).filter(Boolean)
    : [];
  const renderTok = ++__kbDocRenderToken;
  try {
    const [data] = await Promise.all([fetch_doc_cached(clean_title), cssPromise]);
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
window.__xzKnowledgeLoaded = true;
