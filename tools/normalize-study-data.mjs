// 学业自习室 · 数据规范化与脱敏
// 目标：
//   1. 脱敏：去除具体学校名、「真题 / 模拟卷 / 年份学期」等字眼（教材名与教材原文的学科用语保留）
//   2. 合并：两门大学物理合并为一门
//   3. 统一：学科命名、题型、章节命名、标签用语全部收敛到一套简约文风
// 原则：只改「元数据与措辞」，不动题干实质内容、不动判题逻辑依赖的字段语义
// 用法：node tools/normalize-study-data.mjs <in subjects.js> <out subjects.js>
//       同时会在输出目录生成 index.json（学科摘要）

import fs from "node:fs";
import path from "node:path";

const [, , inArg, outArg] = process.argv;
if (!inArg || !outArg) { console.error("用法: node normalize-study-data.mjs <in> <out>"); process.exit(1); }

const raw = fs.readFileSync(inArg, "utf8");
const SUBJECTS = JSON.parse(raw.replace(/^window\.SD_SUBJECTS\s*=\s*/, "").replace(/;\s*$/, ""));

const stat = { school: 0, exam: 0, year: 0, ref: 0, tag: 0, type: 0, chapter: 0, merged: 0 };

/* ================= 1. 规则表 ================= */

// 课堂称呼统一（去个人化）
const WORD_RULES = [
  [/老师/g, "课堂"]
];

// 学校名（先长后短）
const SCHOOL_RULES = [
  [/西安文理学院/g, "某高校"],
  [/文理学院/g, "某高校"],
  [/西安文理/g, "某高校"],
  [/\bXAWL\b/gi, "某高校"],
  [/xawl\.edu\.cn/gi, "example.edu.cn"]
];

// 真题类字眼 → 中性词（所有文本）
const EXAM_RULES_CONTENT = [
  [/真题复原卷/g, "综合练习卷"],
  [/全真模拟卷/g, "练习卷"],
  [/仿真模拟卷/g, "练习卷"],
  [/模拟卷/g, "练习卷"],
  [/真题/g, "练习"],
  [/押题/g, "重点"],
  [/去年/g, "往年"],
  [/考前/g, "重点"],
  [/试卷/g, "练习卷"]
];

// 仅用于元数据 / 说明性文本（避免误伤「周期中」「本学期」等正常用语）
const EXAM_RULES_META = [
  ...EXAM_RULES_CONTENT,
  [/期末复习题/g, "复习练习"],
  [/期末/g, "课程"],
  [/期中/g, "课程"],
  [/考研/g, "进阶"],
  [/题库详解/g, "练习"],
  [/题库/g, "练习"],
  [/拼凑/g, "综合"],
  [/疑模拟/g, "综合"],
  [/教学模拟/g, "综合"],
  [/仿真/g, "配套"]
];

// 年份 / 学年学期
const YEAR_RULES = [
  [/20\d{2}\s*[-—–]\s*20\d{2}\s*学年/g, ""],
  [/20\d{2}\s*[-—–]\s*20\d{2}/g, ""],
  [/20\d{2}\s*年/g, ""],
  [/20\d{2}\s*级/g, ""],
  [/第[一二三四]学期/g, ""],
  [/学年/g, ""],
  [/学期/g, ""],
  [/（[^）]*年份不详[^）]*）/g, ""],
  [/（仅第\s*\d+\s*页[^）]*）/g, ""],
  [/（\s*\d+\.pdf[^）]*）/g, ""],
  [/（手写版）/g, ""],
  [/（原图模糊[^）]*）/g, ""]
];

// 题号引用措辞（必须先于通用规则，避免「真题第7题」→「练习第7题」）
const REF_RULES = [
  [/如\s*模拟卷\s*[A-Z]\s*第\s*\d+\s*题/g, "例如练习卷中的同类题"],
  [/模拟卷\s*[A-Z]\s*第\s*\d+\s*题/g, "练习卷中的同类题"],
  [/去年\s*真题\s*第\s*\d+\s*题/g, "常见考法"],
  [/真题\s*第\s*\d+\s*题/g, "常见考法"],
  [/原卷\s*第\s*\d+\s*题/g, "练习卷中的同类题"],
  [/按\s*复原卷/g, "按练习卷"],
  [/复原卷/g, "练习卷"],
  [/原卷/g, "题目"]
];

/* ================= 2. 文本处理函数 ================= */

function tidy(o) {
  return o
    .replace(/（\s*）/g, "")
    .replace(/\(\s*\)/g, "")
    .replace(/[·•‧・]\s*[·•‧・]+/g, "·")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[·•‧・\s]+/, "")
    .replace(/[·•‧・\s]+$/, "")
    .replace(/^【\s*】\s*/, "")
    .trim();
}

// 通用脱敏。mode = "content"（题干 / 解析 / 知识库正文，只去学校名与真卷类字眼，不误伤正常用语）
//                              "meta"（章节名 / 标签 / 层级说明，额外清理年份、学期、题库等元信息）
function scrubText(s, mode = "meta") {
  if (typeof s !== "string" || !s) return s;
  let o = s;
  const exRules = mode === "content" ? EXAM_RULES_CONTENT : EXAM_RULES_META;
  for (const [re, to] of WORD_RULES) { o = o.replace(re, to); }
  for (const [re, to] of SCHOOL_RULES) { const m = o.match(re); if (m) { stat.school += m.length; o = o.replace(re, to); } }
  for (const [re, to] of REF_RULES) { const m = o.match(re); if (m) { stat.ref += m.length; o = o.replace(re, to); } }
  for (const [re, to] of exRules) { const m = o.match(re); if (m) { stat.exam += m.length; o = o.replace(re, to); } }
  if (mode === "meta") for (const [re, to] of YEAR_RULES) { const m = o.match(re); if (m) { stat.year += m.length; o = o.replace(re, to); } }
  return tidy(o);
}

// 深度遍历：对任意嵌套结构里的字符串做脱敏
function scrubDeep(node, mode = "content") {
  if (typeof node === "string") return scrubText(node, mode);
  if (Array.isArray(node)) return node.map(v => scrubDeep(v, mode));
  if (node && typeof node === "object") {
    const out = {};
    for (const k of Object.keys(node)) out[k] = scrubDeep(node[k], mode);
    return out;
  }
  return node;
}

/* ================= 3. 题型统一 ================= */
const TYPE_MAP = {
  "选择题": "单选",
  "辨析题": "判断",
  "简答题": "简答",
  "简答与大题": "简答",
  "大题": "简答",
  "写程序题": "编程题",
  "填空题": "填空"
};
const TYPE_ORDER = ["单选", "多选", "判断", "填空", "简答", "实验题", "计算题", "阅读程序写执行结果", "程序填空题", "设计题", "编程题"];

function normType(t) {
  if (!t) return t;
  if (TYPE_MAP[t]) { stat.type++; return TYPE_MAP[t]; }
  return t;
}

/* ================= 4. 标签与层级用语 ================= */
const TAG_MAP = {
  "25-26 A卷原题": "基础练习",
  "24-25 B卷原题复原": "基础练习",
  "24-25 B卷原题": "基础练习",
  "24-25 A卷原题复原": "基础练习",
  "24-25 A卷原题": "基础练习",
  "课堂真题原题": "课堂例题",
  "课堂手写例题": "课堂例题",
  "考纲仿真补全": "配套练习",
  "高频强化": "重点强化",
  "易错强化": "易错强化",
  "入门热身": "入门热身",
  "期末精选": "重点精选",
  "考前精编": "重点精选",
  "老师口述必考": "重点",
  "老师口述大题方向1": "重点",
  "老师口述大题方向2": "重点"
};
// 知识库层级沿用前端既有词表：核心必考 / 重点掌握 / 选学了解 / 基础补充
const LEVEL_MAP = {
  "真题高频核心": "核心必考",
  "真题重中之重": "核心必考",
  "含老师重点": "核心必考",
  "基础补充": "基础补充",
  "核心必考": "核心必考",
  "重点掌握": "重点掌握",
  "选学了解": "选学了解"
};
// 题目难度标签：统一为简约三档
const QUESTION_LEVEL_MAP = {
  "Lv.1 入门": "Lv.1 基础",
  "Lv.2 期末": "Lv.2 进阶",
  "Lv.3 提分": "Lv.3 挑战"
};

/* ================= 5. 学科命名与合并 ================= */
const SUBJECT_META = {
  phys_c2: { name: "大学物理", shortName: "物理", edition: "马文蔚《物理学》第七版" },
  java: { name: "Java", shortName: "Java", edition: "《Java 基础入门》第 4 版" },
  db: { name: "数据库", shortName: "数据库", edition: "王珊 / 萨师煊《数据库系统概论》第五版" },
  gs: { name: "高数", shortName: "高数" },
  xd: { name: "线代", shortName: "线代" },
  gl: { name: "概率论", shortName: "概率论" },
  xdhy: { name: "现代汉语", shortName: "现汉" },
  xlx: { name: "心理学", shortName: "心理学" },
  kg: { name: "考古", shortName: "考古" },
  wl: { name: "文旅", shortName: "文旅" },
  my: { name: "马原", shortName: "马原" },
  mg: { name: "毛概", shortName: "毛概" },
  sxdd: { name: "思政", shortName: "思政" },
  jds: { name: "近代史", shortName: "近代史" },
  kx: { name: "跨学科", shortName: "跨学科" }
};
// 封面顺序：理科基础 → 计算机 → 人文 → 思政 → 综合
const SUBJECT_ORDER = ["phys_c2", "gs", "xd", "gl", "java", "db", "xdhy", "xlx", "kg", "wl", "my", "mg", "sxdd", "jds", "kx"];

/* ================= 6. 章节命名 ================= */
const CN_DIGIT = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

// 「第五章 静电场」→「第5章 静电场」：全站章节序号统一为阿拉伯数字
function arabicChapter(rawName) {
  const m = /^第([一二三四五六七八九十]+)章\s*(.*)$/.exec(String(rawName || "").trim());
  if (!m) return null;
  const s = m[1];
  let n = NaN;
  if (s === "十") n = 10;
  else if (s.length === 1) n = CN_DIGIT[s];
  else if (s[0] === "十") n = 10 + (CN_DIGIT[s[1]] || 0);
  else if (s[1] === "十") n = CN_DIGIT[s[0]] * 10 + (s[2] ? CN_DIGIT[s[2]] : 0);
  if (!Number.isFinite(n)) return null;
  return `第${n}章 ${m[2]}`.trim();
}

// 整卷判定（依据原始章节名）：
//   含「卷」的试卷类（真题复原卷 / 模拟卷A / A卷 / 卷（手写版）…）
//   含「真题」的成套题（近代史各年份）
//   某高校 + 《课程》 的校内试卷（高数 / 概率论）
function isPaperRaw(rawName) {
  if (typeof rawName !== "string") return false;
  if (/卷/.test(rawName)) return true;
  if (/真题/.test(rawName)) return true;
  if (/西安文理学院/.test(rawName) && /《[^》]+》/.test(rawName)) return true;
  return false;
}

// 题型分章（现代汉语 / 心理学 / 马原 / 跨学科 / 文旅）：章节名直接取该章实际题型
const TYPE_SPLIT_SUBJECTS = new Set(["xdhy", "xlx", "my", "kx", "wl"]);

function plainChapterName(s, rawName, typeByChapter) {
  const raw = String(rawName || "").trim();
  switch (s.id) {
    case "sxdd": return /章节|学习通/.test(raw) ? "思政 · 章节练习" : "思政 · 练习";
    case "jds": return "近代史 · 课后练习";
    case "mg": return /练习册/.test(raw) ? "毛概 · 练习册" : "毛概 · 复习练习";
    case "kg": return "考古 · 复习要点";
    case "xd": return "线代 · " + raw.replace(/^线代\s*[·•‧・]\s*/, "");
    case "gs": return "高数 · 练习";
    case "gl": return "概率论 · 练习";
    default: break;
  }
  if (TYPE_SPLIT_SUBJECTS.has(s.id)) {
    const t = typeByChapter.get(rawName);
    return `${s.shortName || s.name} · ${t || "练习"}`;
  }
  const ar = arabicChapter(rawName);
  if (ar) return ar;
  return scrubText(rawName);
}

function renameChapters(s, typeByChapter) {
  const papers = [];
  const plain = [];
  const map = new Map();
  let pn = 0;
  for (const ch of s.chapters || []) {
    let nn;
    if (isPaperRaw(ch)) {
      nn = `综合练习卷 ${++pn}`;
      papers.push(nn);
    } else {
      nn = plainChapterName(s, ch, typeByChapter);
      if (!plain.includes(nn)) plain.push(nn);
    }
    map.set(ch, nn);
    if (nn !== ch) stat.chapter++;
  }
  s.chapters = [...papers, ...plain];
  return map;
}

/* ================= 7. 执行：先处理每门学科 ================= */
for (const s of SUBJECTS) {
  const meta = SUBJECT_META[s.id] || {};
  s.name = meta.name || s.name;
  s.shortName = meta.shortName || s.shortName;
  s.edition = meta.edition || "";
  s.subtitle = "";

  // 题型归一 + 统计每章题型
  const typeByChapter = new Map();
  for (const q of s.questions || []) {
    q.type = normType(q.type);
    if (!typeByChapter.has(q.chapter)) typeByChapter.set(q.chapter, {});
    const c = typeByChapter.get(q.chapter);
    c[q.type] = (c[q.type] || 0) + 1;
  }
  const domType = new Map();
  for (const [ch, counts] of typeByChapter) {
    let best = "", n = -1;
    for (const t of Object.keys(counts)) if (counts[t] > n) { best = t; n = counts[t]; }
    domType.set(ch, best);
  }

  // 章节重命名
  const chMap = renameChapters(s, domType);

  // 题目
  const seenIds = new Set();
  for (const q of s.questions || []) {
    if (chMap.has(q.chapter)) q.chapter = chMap.get(q.chapter);
    if (q.level && QUESTION_LEVEL_MAP[q.level]) q.level = QUESTION_LEVEL_MAP[q.level];

    if (q.sourceTag) {
      const mapped = TAG_MAP[q.sourceTag];
      if (mapped) { q.sourceTag = mapped; stat.tag++; }
      else { const t = scrubText(q.sourceTag, "meta"); if (t !== q.sourceTag) { q.sourceTag = t; stat.tag++; } }
    }
    for (const f of ["stem", "answer", "analysis", "topic", "sample"]) {
      if (typeof q[f] === "string") q[f] = scrubText(q[f], "content");
    }
    if (Array.isArray(q.options)) q.options = q.options.map(o => typeof o === "string" ? scrubText(o, "content") : o);
    if (q.subquestions !== undefined) q.subquestions = scrubDeep(q.subquestions, "content");

    if (seenIds.has(q.id)) q.id = s.id.toUpperCase() + "-DUP-" + seenIds.size;
    seenIds.add(q.id);
  }

  // 知识库：整章深度脱敏（正文按 content 模式），再回填元信息
  for (const c of s.knowledgeBase || []) {
    const oldLevel = c.examLevel;
    const oldPractice = c.practiceChapter;
    const oldWeight = c.examWeight;
    const oldNote = c.examNote;
    const scrubbed = scrubDeep(c, "content");
    for (const k of Object.keys(c)) delete c[k];
    Object.assign(c, scrubbed);
    if (oldLevel) c.examLevel = LEVEL_MAP[oldLevel] || scrubText(oldLevel, "meta");
    if (typeof oldWeight === "string") c.examWeight = scrubText(oldWeight, "meta");
    if (typeof oldNote === "string") c.examNote = scrubText(oldNote, "meta");
    if (oldPractice && chMap.has(oldPractice)) c.practiceChapter = chMap.get(oldPractice);
    if (c.num && /^第[一二三四五六七八九十]+章$/.test(c.num)) {
      const ar = arabicChapter(c.num + " " + c.title);
      if (ar) { const mm = /^(第\d+章)/.exec(ar); if (mm) c.num = mm[1]; }
    }
  }

  // 学科级其他文本（examBlueprint 等）按元信息模式清理
  for (const k of Object.keys(s)) {
    if (["questions", "knowledgeBase", "chapters", "id", "name", "shortName", "edition", "subtitle", "types"].includes(k)) continue;
    s[k] = scrubDeep(s[k], "meta");
  }
  if (Array.isArray(s.examBlueprint)) {
    s.examBlueprint = s.examBlueprint.map(b => {
      if (!b || typeof b !== "object") return b;
      const name = String(b.name || "").replace(/选择题/g, "单选").replace(/简答题/g, "简答");
      return Object.assign({}, b, { name });
    });
  }

  // types 收敛
  const seen = [];
  for (const q of s.questions || []) if (q.type && !seen.includes(q.type)) seen.push(q.type);
  seen.sort((a, b) => {
    const ia = TYPE_ORDER.indexOf(a), ib = TYPE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  s.types = seen;
}

/* ================= 8. 合并两门大学物理 ================= */
(function mergePhysics() {
  const main = SUBJECTS.find(s => s.id === "phys_c2");
  const extra = SUBJECTS.find(s => s.id === "dxwl");
  if (!main || !extra) return;
  const paperCount = (main.chapters || []).filter(c => /^综合练习卷\s*\d+$/.test(c)).length;
  const chName = `综合练习卷 ${paperCount + 1}`;
  // 插到已有整卷之后
  const idx = main.chapters.findIndex(c => !/^综合练习卷/.test(c));
  if (idx < 0) main.chapters.push(chName); else main.chapters.splice(idx, 0, chName);
  for (const q of extra.questions || []) {
    q.chapter = chName;
    q.id = "PHY-" + q.id;
    main.questions.push(q);
  }
  // 物理不涉及题型分章，但题型列表需要重算
  const seen = [];
  for (const q of main.questions) if (q.type && !seen.includes(q.type)) seen.push(q.type);
  seen.sort((a, b) => {
    const ia = TYPE_ORDER.indexOf(a), ib = TYPE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  main.types = seen;
  SUBJECTS.splice(SUBJECTS.indexOf(extra), 1);
  stat.merged = (extra.questions || []).length;
})();

// 学科顺序
SUBJECTS.sort((a, b) => {
  const ia = SUBJECT_ORDER.indexOf(a.id), ib = SUBJECT_ORDER.indexOf(b.id);
  return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
});

/* ================= 9. 校验与写出 ================= */
const ALLOW = ["复原古代", "复原遗址", "复原文化", "复原古代人类"];
const BANNED = ["西安文理", "文理学院", "真题", "原卷", "复原卷", "模拟卷", "押题", "学年", "学期", "拼凑", "疑模拟", "教学模拟"];
const remains = {};
function verify(node, p) {
  if (typeof node === "string") {
    let t = node;
    for (const a of ALLOW) t = t.split(a).join("");
    for (const w of BANNED) if (t.includes(w)) {
      remains[w] = remains[w] || [];
      if (remains[w].length < 5) remains[w].push(p + " :: " + node.slice(0, 110).replace(/\n/g, " "));
    }
    return;
  }
  if (Array.isArray(node)) { node.forEach((v, i) => verify(v, p + "[" + i + "]")); return; }
  if (node && typeof node === "object") for (const k of Object.keys(node)) verify(node[k], p + "." + k);
}
verify(SUBJECTS, "");

const totalQ = SUBJECTS.reduce((n, s) => n + (s.questions || []).length, 0);
const totalKb = SUBJECTS.reduce((n, s) => n + (s.knowledgeBase || []).reduce((m, c) => m + (c.sections || []).length, 0), 0);

fs.writeFileSync(outArg, "window.SD_SUBJECTS = " + JSON.stringify(SUBJECTS) + ";");
// 同步生成学科摘要（precache 用，不含任何敏感元信息）
const index = SUBJECTS.map(s => ({
  id: s.id, name: s.name, shortName: s.shortName, edition: s.edition || "",
  chapters: (s.chapters || []).length,
  questions: (s.questions || []).length,
  kbSections: (s.knowledgeBase || []).reduce((m, c) => m + (c.sections || []).length, 0)
}));
const idxPath = path.join(path.dirname(outArg), "index.json");
fs.writeFileSync(idxPath, JSON.stringify(index, null, 2));

const R = [];
R.push("===== 规范化完成 =====");
R.push(`学科数: ${SUBJECTS.length}（原 16，已合并大学物理）  题目: ${totalQ}  知识节: ${totalKb}`);
R.push(`替换: 学校名 ${stat.school} · 题号引用 ${stat.ref} · 真题类 ${stat.exam} · 年份学期 ${stat.year} · 标签 ${stat.tag} · 题型 ${stat.type} · 章节 ${stat.chapter} · 合并题目 ${stat.merged}`);
R.push("");
R.push("===== 学科清单 =====");
const order = [...SUBJECTS].sort((a, b) => SUBJECT_ORDER.indexOf(a.id) - SUBJECT_ORDER.indexOf(b.id));
for (const s of order) {
  const kb = (s.knowledgeBase || []).reduce((n, c) => n + (c.sections || []).length, 0);
  R.push(`${String(SUBJECT_ORDER.indexOf(s.id) + 1).padStart(2)}. ${s.name.padEnd(6)}（${s.shortName}） id=${s.id.padEnd(7)} q=${(s.questions || []).length} kb=${kb}`);
  R.push(`      教材: ${s.edition || "—"}`);
  R.push(`      题型: ${(s.types || []).join(" / ")}`);
  R.push(`      章节: ${(s.chapters || []).join(" | ")}`);
}
// 检查题目的章节引用是否都落在 chapters 中
const orphan = [];
for (const s of SUBJECTS) {
  const set = new Set(s.chapters || []);
  const missing = new Set((s.questions || []).map(q => q.chapter).filter(c => !set.has(c)));
  if (missing.size) orphan.push(s.id + ": " + [...missing].join(", "));
  // 空章节
  const used = new Set((s.questions || []).map(q => q.chapter));
  const empty = (s.chapters || []).filter(c => !used.has(c));
  if (empty.length) orphan.push(s.id + " 空章节: " + empty.join(", "));
}
R.push("");
R.push("===== 章节引用一致性 =====");
R.push(orphan.length ? orphan.join("\n") : "全部题目章节均在章节列表中，无空章节 ✅");
R.push("");
R.push("===== 残留敏感词 =====");
if (!Object.keys(remains).length) R.push("无 ✅");
else for (const [w, arr] of Object.entries(remains)) { R.push(`[${w}] ${arr.length} 处`); arr.forEach(x => R.push("   " + x)); }

fs.writeFileSync(outArg.replace(/\.js$/, ".report.txt"), R.join("\n"));
console.log(R.join("\n"));
