/* ===== T5 懒加载分包：校务指南 AI 问答与流式渲染引擎（首次进入 AI 页或提交提问时按需加载） ===== */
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
  let paint_timer = 0;
  let last_paint_at = 0;
  const is_lite = document.documentElement.classList.contains("xz-perf-lite");
  const flush_paint = () => {
    paint_tick = 0;
    paint_timer = 0;
    last_paint_at = performance.now();
    paint_bubble(true);
    sync_scroll_btn(true);
  };
  const render_streaming_bubble = (is_streaming = true) => {
    if (!is_streaming) {
      if (paint_tick) { cancelAnimationFrame(paint_tick); paint_tick = 0; }
      if (paint_timer) { clearTimeout(paint_timer); paint_timer = 0; }
      paint_bubble(false);
      return;
    }
    if (paint_tick || paint_timer) return;
    const minInterval = (is_lite || full_answer.length > 1000) ? 90 : 32;
    const wait = minInterval - (performance.now() - last_paint_at);
    if (wait > 4) {
      paint_timer = setTimeout(() => { paint_timer = 0; paint_tick = requestAnimationFrame(flush_paint); }, wait);
    } else {
      paint_tick = requestAnimationFrame(flush_paint);
    }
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
          if (parsed.cached === true || parsed.semantic_cache_hit === true) is_cached_hit = true;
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
    const doneTools = wrap.querySelector(".bubble-tools");
    if (doneTools && typeof window.__xzAttachNativeShare === "function") window.__xzAttachNativeShare(doneTools);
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
window.__xzSetAskBusy = set_ask_busy;
window.__xzRenderAskAttachments = render_ask_attachments;
window.__xzAutoResizeQuestion = auto_resize_question;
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
window.__xzAiLoaded = true;
