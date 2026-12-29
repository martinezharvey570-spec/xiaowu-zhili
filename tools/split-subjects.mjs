// 学科数据离线拆分（T3/T2）：从现有 frontend/studydesk/data/subjects.js 解析出各学科，生成：
//   1) 启动清单 data/subjects/index.json（旧入口回退读取）与内联到 studydesk/index.html 的
//      <script id="sd-boot-manifest" type="application/json">…</script>（正常路径不再请求 index.json）
//   2) 按最终文件字节内容哈希命名的单科题库文件 data/subjects/<id>.<hash8>.js（按 id 注册，不依赖数组下标）；
//      有讲义的学科剥离完整 knowledgeBase 正文，只保留轻量章节大纲（题干/解析/选项仍完整保留）
//   3) 讲义按章内容哈希文件 data/kb/<id>.<chapterId>.<hash8>.json（每文件为源章节完整对象）
//   4) 全文搜索索引 data/search/<id>.<hash8>.json（讲义小节与题库原搜索字段的低化文本 + 标题/摘要/locator）
//   5) 轻量总览目录 data/catalog/assets/<id>.<hash8>.json + data/catalog/index.json（固定名）
// 发布一致性：未变更的学科/目录/KB/搜索保持原 URL 不变；新文件写完后才清理，保留上一版清单/目录仍引用的旧文件。
// 旧客户端仍可使用 data/subjects.js 全科文件回退。用法：node tools/split-subjects.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const deskDir = path.join(rootDir, "frontend/studydesk");
const dataDir = path.join(deskDir, "data");
const srcFile = path.join(dataDir, "subjects.js");
const outDir = path.join(dataDir, "subjects");
const catalogDir = path.join(dataDir, "catalog");
const catalogAssetsDir = path.join(catalogDir, "assets"); // 仅内容哈希文件；固定名 index.json 留在上级
const kbDir = path.join(dataDir, "kb");
const searchDir = path.join(dataDir, "search");
const questionsDir = path.join(dataDir, "questions");
const htmlFile = path.join(deskDir, "index.html");

const raw = fs.readFileSync(srcFile, "utf8");
const m = raw.match(/^\s*window\.SD_SUBJECTS\s*=\s*(\[[\s\S]*\]);?\s*$/);
if (!m) throw new Error("无法从 data/subjects.js 解析 window.SD_SUBJECTS");
const subjects = JSON.parse(m[1]);
if (!Array.isArray(subjects) || !subjects.length) throw new Error("学科为空");

for (const d of [outDir, catalogDir, catalogAssetsDir, kbDir, searchDir, questionsDir]) fs.mkdirSync(d, { recursive: true });

const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const sha8 = s => sha(s).slice(0, 8);
const gz = s => zlib.gzipSync(Buffer.from(s, "utf8")).length;
const readJsonSafe = p => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; } };
const kbCount = s => (s.knowledgeBase || []).reduce((n, c) => n + (c.sections || []).length, 0);

// 上一版已发布清单引用的文件：新文件全部写完后再清理，保留上一版路径供旧标签页过渡。
// index.prev.json 记录最近一次内容不同的已发布清单，这样重复运行生成器（内容未变）也不会删掉上一版文件。
const prevManifest = readJsonSafe(path.join(outDir, "index.json"));
const prevHistory = readJsonSafe(path.join(outDir, "index.prev.json"));
const isAssetCatalogRelease = m => !!(m && Array.isArray(m.subjects) && m.subjects.every(x => x && typeof x.path === "string" && x.path.startsWith("data/catalog/assets/")));
const prevCatalogIndexRaw = readJsonSafe(path.join(catalogDir, "index.json"));
const prevCatalogHistoryRaw = readJsonSafe(path.join(catalogDir, "index.prev.json"));
const prevCatalogIndex = isAssetCatalogRelease(prevCatalogIndexRaw) ? prevCatalogIndexRaw : null;
const prevCatalogHistory = isAssetCatalogRelease(prevCatalogHistoryRaw) ? prevCatalogHistoryRaw : null;
const filesOf = (m, base) => new Set(((m && m.subjects) || [])
  .map(x => x && typeof x.path === "string" ? path.posix.basename(x.path) : "").filter(Boolean));
const pickPrevious = (cur, history, nextVersion) => {
  if (cur && cur.version && cur.version !== nextVersion) return cur;
  if (history && history.version && history.version !== nextVersion) return history;
  return null;
};

/* ---------- 轻量总览目录 ---------- */
const CHOICE_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
function normChoiceLetters(v) {
  return Array.from(new Set(String(v || '').toUpperCase().replace(/[^A-H]/g, '').split(''))).sort().join('');
}
function choiceAnswerNorm(q) {
  return q.type === '多选' ? normChoiceLetters(q.answer) : String(q.answer || '').trim().charAt(0).toUpperCase();
}
function isChoiceQuestion(q) {
  if (!q) return false;
  const t = q.type;
  if (['单选', '选择题', '辨析题', '判断', '多选'].indexOf(t) < 0) return false;
  if (!(Array.isArray(q.options) && q.options.length >= 2 && typeof q.options[0] === 'string' && q.options[0].trim().startsWith('A'))) return false;
  if (t === '多选') return /^[A-H]{1,8}$/.test(normChoiceLetters(q.answer));
  const pureAns = (q.answer || '').trim().charAt(0).toUpperCase();
  return CHOICE_LETTERS.includes(pureAns);
}
function outlineChapter(c, info) {
  const out = { id: c.id, title: c.title, num: c.num };
  if (c.practiceChapter !== undefined) out.practiceChapter = c.practiceChapter;
  if (c.scope !== undefined) out.scope = c.scope;
  if (c.examLevel !== undefined) out.examLevel = c.examLevel;
  if (info) { out.path = info.path; out.hash = info.hash; out.bytes = info.bytes; }
  out.sections = (c.sections || []).map(z => {
    const sec = {};
    if (z.title !== undefined) sec.title = z.title;
    if (z.k !== undefined) sec.k = z.k;
    if (z.name !== undefined) sec.name = z.name;
    if (z.qid !== undefined) sec.qid = z.qid;
    if (z.scope !== undefined) sec.scope = z.scope;
    if (z.pageRef !== undefined) sec.pageRef = z.pageRef;
    return sec;
  });
  return out;
}
function buildTopicCounts(s) {
  const m = {};
  for (const q of (s.questions || [])) {
    if (q && q.topic && !/^综合练习卷/.test(q.chapter || '')) m[q.topic] = (m[q.topic] || 0) + 1;
  }
  return m;
}
function buildCatalog(s, outlineKb, searchInfo, questionMeta, questionBlocks) {
  const { questions: _q, knowledgeBase: _kb, ...info } = s;
  return {
    schema: 2,
    grading: 1,
    ...info,
    questions: questionMeta,
    knowledgeBase: outlineKb,
    questionBlocks,
    search: searchInfo,
    topicCounts: buildTopicCounts(s)
  };
}
function buildSubjectPayload(s, outlineKb, questionMeta) {
  const out = {};
  for (const k of Object.keys(s)) {
    if (k === 'knowledgeBase') out[k] = outlineKb;
    else if (k === 'questions') { out.questions = []; out.questionIndex = questionMeta; }
    else out[k] = s[k];
  }
  return out;
}
/* 题库分块：大科按连续章节段切 32 题块，小科（≤180 题）合并为 96 题块（1–2 块） */
function splitQuestionBlocks(s) {
  const qs = Array.isArray(s.questions) ? s.questions : [];
  const chunks = [];
  if (qs.length <= 180) {
    for (let i = 0; i < qs.length; i += 96) chunks.push(qs.slice(i, i + 96));
  } else {
    let i = 0;
    while (i < qs.length) {
      const ch = qs[i].chapter;
      let j = i + 1;
      while (j < qs.length && qs[j].chapter === ch) j++;
      for (let a = i; a < j; a += 32) chunks.push(qs.slice(a, Math.min(a + 32, j)));
      i = j;
    }
  }
  return chunks.map((arr, idx) => ({ blockId: 'b' + String(idx + 1).padStart(2, '0'), questions: arr }));
}
function questionMetaOf(q, blockId) {
  const out = { id: q.id, chapter: q.chapter, type: q.type };
  if (isChoiceQuestion(q)) out.a = choiceAnswerNorm(q);
  if (q.topic !== undefined) out.topic = q.topic;
  if (q.scope !== undefined) out.scope = q.scope;
  if (q.freq !== undefined) out.freq = q.freq;
  if (q.level !== undefined) out.level = q.level;
  out.block = blockId;
  return out;
}
/* 全文搜索索引：讲义字段与原 reader()/renderKB(db) 搜索逐字段一致；题库字段与原 getFilteredList 搜索 blob 一致 */
function buildSearchIndex(s) {
  const isDb = s.id === 'db';
  const kb = (Array.isArray(s.knowledgeBase) ? s.knowledgeBase : []).map(c => ({
    id: c.id,
    num: c.num,
    title: c.title,
    sections: (c.sections || []).map((sec, sIdx) => {
      let blob;
      if (isDb) {
        blob = `${c.num} ${c.title} ${sec.title} ${sec.summary || ''} ${sec.content || ''} ${sec.sop || ''} ${(sec.pitfalls || []).join(' ')} ${(sec.keyPoints || []).join(' ')} ${sec.example || ''}`;
      } else {
        blob = [sec.title, sec.content, sec.summary, sec.example, sec.pageRef, sec.ask, JSON.stringify([sec.ref, sec.primer, sec.guide, sec.textbook, sec.activity, sec.cases])].join(' ');
      }
      const out = { sIdx, title: sec.title, summary: sec.summary || '' };
      if (sec.k !== undefined) out.k = sec.k;
      if (sec.pageRef !== undefined) out.pageRef = sec.pageRef;
      out.text = blob.toLowerCase();
      return out;
    })
  }));
  const q = (Array.isArray(s.questions) ? s.questions : []).map(q => {
    const subText = Array.isArray(q.subquestions) ? q.subquestions.map(sq => `${sq.label} ${sq.stem} ${sq.answer} ${sq.analysis}`).join(' ') : '';
    const blob = `${q.id} ${q.chapter} ${q.stem} ${q.answer} ${q.analysis} ${subText}`;
    return { id: q.id, chapter: q.chapter, text: blob.toLowerCase() };
  });
  return { schema: 1, id: s.id, kb, q };
}
const countPapers = s => (Array.isArray(s.chapters) ? s.chapters : []).filter(c => typeof c === 'string' && /^综合练习卷/.test(c)).length;

const manifest = { schema: 2, version: "", count: subjects.length, subjects: [] };
const catalogIndex = { schema: 1, version: "", count: subjects.length, subjects: [] };
const keepSubjects = new Set();
const keepCatalog = new Set();
const keepKb = new Set();
const keepSearch = new Set();
const keepQuestions = new Set();
const seen = new Set();

subjects.forEach((s, idx) => {
  if (!s || typeof s.id !== "string" || !s.id) throw new Error("学科缺少 id: #" + idx);
  if (seen.has(s.id)) throw new Error("学科 id 重复: " + s.id);
  if (!/^[a-zA-Z0-9_]+$/.test(s.id)) throw new Error("学科 id 含非法字符: " + s.id);
  seen.add(s.id);

  // 1) 讲义按章拆分（有讲义的学科才产生 KB 文件）
  const kbEntries = [];
  const kbMap = {};
  const sourceKb = Array.isArray(s.knowledgeBase) ? s.knowledgeBase : [];
  for (const c of sourceKb) {
    if (!c || typeof c.id !== "string" || !/^[A-Za-z0-9_-]+$/.test(c.id)) throw new Error("章节 id 非法: " + s.id + " " + (c && c.id));
    if (kbMap[c.id]) throw new Error("章节 id 重复: " + s.id + " " + c.id);
    const text = JSON.stringify(c) + "\n";
    const hash = sha8(text);
    const file = `${s.id}.${c.id}.${hash}.json`;
    const outPath = path.join(kbDir, file);
    if (!fs.existsSync(outPath)) fs.writeFileSync(outPath, text);
    keepKb.add(file);
    const info = { id: c.id, path: `data/kb/${file}`, hash, bytes: Buffer.byteLength(text, "utf8") };
    kbEntries.push(info);
    kbMap[c.id] = { path: info.path, hash: info.hash, bytes: info.bytes };
  }
  const outlineKb = sourceKb.map(c => outlineChapter(c, kbMap[c.id] ? { path: kbMap[c.id].path, hash: kbMap[c.id].hash, bytes: kbMap[c.id].bytes } : null));
  const kbHash = kbEntries.length ? sha8(kbEntries.map(e => `${e.id}:${e.hash}`).join("|")) : "";

  // 2) 题库按章节/连续题块拆分（内容哈希 JSON；无正文题目再塞回单科元数据文件）
  const qChunks = splitQuestionBlocks(s);
  const qbMap = {};
  const questionMeta = [];
  let maxBlockBytes = 0;
  for (const chunk of qChunks) {
    const qText = JSON.stringify({ schema: 1, id: s.id, block: chunk.blockId, questions: chunk.questions }) + "\n";
    const qHash = sha8(qText);
    const qFile = `${s.id}.${chunk.blockId}.${qHash}.json`;
    const qOut = path.join(questionsDir, qFile);
    if (!fs.existsSync(qOut)) fs.writeFileSync(qOut, qText);
    keepQuestions.add(qFile);
    const bytes = Buffer.byteLength(qText, "utf8");
    if (bytes > maxBlockBytes) maxBlockBytes = bytes;
    qbMap[chunk.blockId] = { path: `data/questions/${qFile}`, hash: qHash, bytes, count: chunk.questions.length };
    for (const q of chunk.questions) questionMeta.push(questionMetaOf(q, chunk.blockId));
  }
  const qbHash = qChunks.length ? sha8(Object.keys(qbMap).map(id => `${id}:${qbMap[id].hash}`).join("|")) : "";

  // 3) 搜索索引按 kb / q 拆分为两个内容哈希文件（按搜索语境只取所需）
  const fullSearch = buildSearchIndex(s);
  const kbSearchText = JSON.stringify({ schema: 1, id: s.id, kind: 'kb', kb: fullSearch.kb }) + "\n";
  const qSearchText = JSON.stringify({ schema: 1, id: s.id, kind: 'q', q: fullSearch.q }) + "\n";
  const searchKbHash = sha8(kbSearchText);
  const searchQHash = sha8(qSearchText);
  const searchKbFile = `${s.id}.kb.${searchKbHash}.json`;
  const searchQFile = `${s.id}.q.${searchQHash}.json`;
  const searchKbOut = path.join(searchDir, searchKbFile);
  const searchQOut = path.join(searchDir, searchQFile);
  if (!fs.existsSync(searchKbOut)) fs.writeFileSync(searchKbOut, kbSearchText);
  if (!fs.existsSync(searchQOut)) fs.writeFileSync(searchQOut, qSearchText);
  keepSearch.add(searchKbFile);
  keepSearch.add(searchQFile);
  const searchInfo = {
    kb: { path: `data/search/${searchKbFile}`, hash: searchKbHash, bytes: Buffer.byteLength(kbSearchText, "utf8") },
    q: { path: `data/search/${searchQFile}`, hash: searchQHash, bytes: Buffer.byteLength(qSearchText, "utf8") }
  };

  // 4) 总览目录（哈希覆盖最终文件字节；含 KB 章、题块、搜索索引路径/哈希与轻量筛选字段）
  const catalogText = JSON.stringify(buildCatalog(s, outlineKb, searchInfo, questionMeta, qbMap)) + "\n";
  const catalogHash = sha8(catalogText);
  const catalogFile = `${s.id}.${catalogHash}.json`;
  const catalogOut = path.join(catalogAssetsDir, catalogFile);
  if (!fs.existsSync(catalogOut)) fs.writeFileSync(catalogOut, catalogText);
  keepCatalog.add(catalogFile);
  catalogIndex.subjects.push({
    id: s.id,
    name: s.name,
    hash: catalogHash,
    path: `data/catalog/assets/${catalogFile}`,
    bytes: Buffer.byteLength(catalogText, "utf8")
  });

  // 5) 单科元数据文件：按 id 注册，不依赖数组下标；不再内嵌题干/解析与讲义正文，只保留轻量索引
  const payload = buildSubjectPayload(s, outlineKb, questionMeta);
  const json = JSON.stringify(payload);
  const code = `window.SD_SUBJECTS=window.SD_SUBJECTS||[];\n(function(a,s){for(var i=0;i<a.length;i++){if(a[i]&&a[i].id===s.id){a[i]=s;return}}a.push(s)})(window.SD_SUBJECTS,${json});\n`;
  const hash = sha8(code);
  const file = `${s.id}.${hash}.js`;
  keepSubjects.add(file);
  const outPath = path.join(outDir, file);
  if (!fs.existsSync(outPath)) fs.writeFileSync(outPath, code);
  manifest.subjects.push({
    id: s.id,
    name: s.name,
    shortName: s.shortName || s.name,
    edition: s.edition || "",
    subtitle: s.subtitle || "",
    index: idx,
    chapters: (s.chapters || []).length,
    papers: countPapers(s),
    questions: (s.questions || []).length,
    kbSections: kbCount(s),
    hasKb: kbCount(s) > 0,
    kb: kbMap,
    kbHash,
    qb: qbMap,
    qbHash,
    searchKb: searchInfo.kb.path,
    searchKbHash: searchInfo.kb.hash,
    searchKbBytes: searchInfo.kb.bytes,
    searchQ: searchInfo.q.path,
    searchQHash: searchInfo.q.hash,
    searchQBytes: searchInfo.q.bytes,
    path: `data/subjects/${file}`,
    bytes: Buffer.byteLength(code, "utf8"),
    hash,
    catalog: `data/catalog/assets/${catalogFile}`,
    catalogHash
  });
});

// 版本号覆盖学科文件、目录、KB 章与搜索索引最终哈希：只改一道题/一章/一个搜索字段也会得到新版本
manifest.version = sha(manifest.subjects.map(s => `${s.id}:${s.hash}:${s.catalogHash}:${s.papers}:${s.kbHash}:${s.searchKbHash}:${s.searchQHash}:${s.qbHash}`).join("|")).slice(0, 10);
catalogIndex.version = sha(catalogIndex.subjects.map(s => `${s.id}:${s.hash}`).join("|")).slice(0, 10);

// 上一版已发布清单（版本不同才更新），其引用的文件保留到下一次发布
const prevPublishedManifest = pickPrevious(prevManifest, prevHistory, manifest.version);
const prevPublishedCatalog = pickPrevious(prevCatalogIndex, prevCatalogHistory, catalogIndex.version);
const keepSubjectPrev = filesOf(prevPublishedManifest, "data/subjects/");
const keepCatalogPrev = filesOf(prevPublishedCatalog, "data/catalog/");
const keepKbPrev = new Set();
const keepSearchPrev = new Set();
const keepQuestionsPrev = new Set();
const collectPrevRefs = (m) => {
  for (const x of ((m && m.subjects) || [])) {
    if (!x) continue;
    if (x.kb && typeof x.kb === "object") {
      for (const k of Object.keys(x.kb)) {
        const p = x.kb[k] && x.kb[k].path;
        if (typeof p === "string") keepKbPrev.add(path.posix.basename(p));
      }
    }
    if (x.qb && typeof x.qb === "object") {
      for (const k of Object.keys(x.qb)) {
        const p = x.qb[k] && x.qb[k].path;
        if (typeof p === "string") keepQuestionsPrev.add(path.posix.basename(p));
      }
    }
    if (typeof x.search === "string") keepSearchPrev.add(path.posix.basename(x.search));
    if (typeof x.searchKb === "string") keepSearchPrev.add(path.posix.basename(x.searchKb));
    if (typeof x.searchQ === "string") keepSearchPrev.add(path.posix.basename(x.searchQ));
  }
};
collectPrevRefs(prevPublishedManifest);
for (const f of keepCatalogPrev) {
  const cj = readJsonSafe(path.join(catalogAssetsDir, path.posix.basename(f)));
  if (!cj) continue;
  for (const ch of (cj.knowledgeBase || [])) if (ch && typeof ch.path === "string") keepKbPrev.add(path.posix.basename(ch.path));
  if (cj.questionBlocks && typeof cj.questionBlocks === "object") {
    for (const k of Object.keys(cj.questionBlocks)) {
      const p = cj.questionBlocks[k] && cj.questionBlocks[k].path;
      if (typeof p === "string") keepQuestionsPrev.add(path.posix.basename(p));
    }
  }
  if (cj.search && typeof cj.search.path === "string") keepSearchPrev.add(path.posix.basename(cj.search.path));
  if (cj.search && cj.search.kb && typeof cj.search.kb.path === "string") keepSearchPrev.add(path.posix.basename(cj.search.kb.path));
  if (cj.search && cj.search.q && typeof cj.search.q.path === "string") keepSearchPrev.add(path.posix.basename(cj.search.q.path));
}

// 5) 清理：仅在新文件全部写完后执行；保留当前与上一版引用的文件
for (const f of fs.readdirSync(outDir)) {
  if (f === "index.json" || f === "index.prev.json" || !/\.js$/.test(f)) continue;
  if (!keepSubjects.has(f) && !keepSubjectPrev.has(f)) {
    fs.unlinkSync(path.join(outDir, f));
    console.log("[split-subjects] removed stale subject", f);
  }
}
for (const f of fs.readdirSync(catalogAssetsDir)) {
  if (!/\.json$/.test(f)) continue;
  if (!keepCatalog.has(f) && !keepCatalogPrev.has(f)) {
    fs.unlinkSync(path.join(catalogAssetsDir, f));
    console.log("[split-subjects] removed stale catalog", f);
  }
}
for (const f of fs.readdirSync(kbDir)) {
  if (!/\.json$/.test(f)) continue;
  if (!keepKb.has(f) && !keepKbPrev.has(f)) {
    fs.unlinkSync(path.join(kbDir, f));
    console.log("[split-subjects] removed stale kb", f);
  }
}
for (const f of fs.readdirSync(searchDir)) {
  if (!/\.json$/.test(f)) continue;
  if (!keepSearch.has(f) && !keepSearchPrev.has(f)) {
    fs.unlinkSync(path.join(searchDir, f));
    console.log("[split-subjects] removed stale search", f);
  }
}
for (const f of fs.readdirSync(questionsDir)) {
  if (!/\.json$/.test(f)) continue;
  if (!keepQuestions.has(f) && !keepQuestionsPrev.has(f)) {
    fs.unlinkSync(path.join(questionsDir, f));
    console.log("[split-subjects] removed stale question block", f);
  }
}
// 迁移清理：旧布局曾把哈希目录文件直接放在 data/catalog/ 下；目录尚未被应用消费，旧标签页无需保留
for (const f of fs.readdirSync(catalogDir)) {
  if (/^[a-z0-9_]+\.[0-9a-f]{8}\.json$/i.test(f)) {
    fs.unlinkSync(path.join(catalogDir, f));
    console.log("[split-subjects] removed legacy catalog", f);
  }
}

// 6) 固定名清单：data/subjects/index.json（旧入口回退）与 data/catalog/index.json
const manifestPath = path.join(outDir, "index.json");
const prevManifestText = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, "utf8") : "";
const nextManifestText = JSON.stringify(manifest, null, 2) + "\n";
if (prevManifestText !== nextManifestText) fs.writeFileSync(manifestPath, nextManifestText);

const catalogIndexPath = path.join(catalogDir, "index.json");
const prevCatalogText = fs.existsSync(catalogIndexPath) ? fs.readFileSync(catalogIndexPath, "utf8") : "";
const nextCatalogText = JSON.stringify(catalogIndex, null, 2) + "\n";
if (prevCatalogText !== nextCatalogText) fs.writeFileSync(catalogIndexPath, nextCatalogText);

// 记录上一版已发布清单（供下一次发布的旧标签页过渡与清理判断；应用不会请求该文件）
for (const [file, data] of [["index.prev.json", prevPublishedManifest], ["../catalog/index.prev.json", prevPublishedCatalog]]) {
  const p = path.join(outDir, file);
  if (data) fs.writeFileSync(p, JSON.stringify(data, null, 2) + "\n");
  else if (fs.existsSync(p)) fs.unlinkSync(p);
}

// 7) 内联启动清单：写入 studydesk/index.html 的安全 JSON 数据块（仅清单，不含目录/题目正文）
const inlineJson = JSON.stringify(manifest)
  .replace(/&/g, "\\u0026")
  .replace(/</g, "\\u003c")
  .replace(/>/g, "\\u003e")
  .replace(/\u2028/g, "\\u2028")
  .replace(/\u2029/g, "\\u2029");
const START = "<!-- sd-boot-manifest:start -->";
const END = "<!-- sd-boot-manifest:end -->";
const block = `${START}\n<script id="sd-boot-manifest" type="application/json">${inlineJson}</script>\n${END}`;
const htmlRaw = fs.readFileSync(htmlFile, "utf8");
const eol = htmlRaw.includes("\r\n") ? "\r\n" : "\n";
let htmlN = htmlRaw.replace(/\r\n/g, "\n");
const blockRe = /<!-- sd-boot-manifest:start -->[\s\S]*?<!-- sd-boot-manifest:end -->/;
if (blockRe.test(htmlN)) {
  htmlN = htmlN.replace(blockRe, () => block);
} else {
  const anchor = /^<script src="sd-app\.js\?[^"]*"><\/script>[ \t]*$/m;
  if (!anchor.test(htmlN)) throw new Error("studydesk/index.html 未找到 sd-app.js 脚本标签，无法写入内联启动清单");
  htmlN = htmlN.replace(anchor, tag => block + "\n" + tag);
}
const nextHtml = htmlN.replace(/\n/g, eol);
if (nextHtml !== htmlRaw) fs.writeFileSync(htmlFile, nextHtml);

const total = manifest.subjects.reduce((n, s) => n + s.bytes, 0);
const catalogBytes = catalogIndex.subjects.reduce((n, s) => n + s.bytes, 0);
const kbRaw = [...keepKb].reduce((n, f) => n + Buffer.byteLength(fs.readFileSync(path.join(kbDir, f), "utf8"), "utf8"), 0);
const searchRaw = [...keepSearch].reduce((n, f) => n + Buffer.byteLength(fs.readFileSync(path.join(searchDir, f), "utf8"), "utf8"), 0);
const qRaw = [...keepQuestions].reduce((n, f) => n + Buffer.byteLength(fs.readFileSync(path.join(questionsDir, f), "utf8"), "utf8"), 0);
const qGzList = [...keepQuestions].map(f => gz(fs.readFileSync(path.join(questionsDir, f), "utf8")));
const qMaxGz = qGzList.length ? Math.max(...qGzList) : 0;
const qMaxRaw = [...keepQuestions].reduce((n, f) => Math.max(n, Buffer.byteLength(fs.readFileSync(path.join(questionsDir, f), "utf8"), "utf8")), 0);
console.log("[split-subjects] subjects:", manifest.count, "manifest version:", manifest.version, "catalog version:", catalogIndex.version);
console.log("[split-subjects] per-subject question-bank bytes total:", total);
console.log(`[split-subjects] inline boot manifest: ${Buffer.byteLength(inlineJson, "utf8")} B raw / ${gz(inlineJson)} B gzip`);
console.log(`[split-subjects] catalog total: ${catalogBytes} B raw / ${gz(catalogIndex.subjects.map(x => fs.readFileSync(path.join(catalogAssetsDir, path.posix.basename(x.path)), "utf8")).join(""))} B gzip (concatenated)`);
console.log(`[split-subjects] kb files: ${keepKb.size} / ${kbRaw} B raw / ${gz([...keepKb].map(f => fs.readFileSync(path.join(kbDir, f), "utf8")).join(""))} B gzip (concatenated)`);
console.log(`[split-subjects] search files: ${keepSearch.size} / ${searchRaw} B raw / ${gz([...keepSearch].map(f => fs.readFileSync(path.join(searchDir, f), "utf8")).join(""))} B gzip (concatenated)`);
console.log(`[split-subjects] question blocks: ${keepQuestions.size} / ${qRaw} B raw / ${gz([...keepQuestions].map(f => fs.readFileSync(path.join(questionsDir, f), "utf8")).join(""))} B gzip (concatenated) / max block ${qMaxRaw} B raw ${qMaxGz} B gzip / sum-gzip ${qGzList.reduce((a, b) => a + b, 0)} B`);
for (const s of manifest.subjects) console.log(`  - ${s.id.padEnd(10)} ${String(s.bytes).padStart(7)} B q=${s.questions}  kb=${s.kbSections} (${Object.keys(s.kb).length} ch)  qb=${Object.keys(s.qb || {}).length} blocks  ${s.path}  + ${s.catalog}  + ${s.searchKb} + ${s.searchQ}`);
console.log("[split-subjects] OK");
