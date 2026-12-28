// 学科数据离线拆分（T3/T2）：从现有 frontend/studydesk/data/subjects.js 解析出各学科，
// 生成：
//   1) 启动清单 data/subjects/index.json（旧入口回退读取）与内联到 studydesk/index.html 的
//      <script id="sd-boot-manifest" type="application/json">…</script>（正常路径不再请求 index.json）
//   2) 按最终文件字节内容哈希命名的单科文件 data/subjects/<id>.<hash8>.js（按 id 注册，不依赖数组下标）
//   3) 轻量总览目录 data/catalog/assets/<id>.<hash8>.json（只放内容哈希文件，便于整目录 immutable）+ data/catalog/index.json（固定名）
// 发布一致性：未变更的学科/目录保持原 URL 不变；新文件写完后才清理，并保留上一版清单仍引用的旧文件，
// 供旧标签页过渡。旧客户端仍可使用 data/subjects.js 全科文件回退。
// 用法：node tools/split-subjects.mjs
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
const htmlFile = path.join(deskDir, "index.html");

const raw = fs.readFileSync(srcFile, "utf8");
const m = raw.match(/^\s*window\.SD_SUBJECTS\s*=\s*(\[[\s\S]*\]);?\s*$/);
if (!m) throw new Error("无法从 data/subjects.js 解析 window.SD_SUBJECTS");
const subjects = JSON.parse(m[1]);
if (!Array.isArray(subjects) || !subjects.length) throw new Error("学科为空");

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(catalogDir, { recursive: true });
fs.mkdirSync(catalogAssetsDir, { recursive: true });

const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const sha8 = s => sha(s).slice(0, 8);
const gz = s => zlib.gzipSync(Buffer.from(s, "utf8")).length;
const readJsonSafe = p => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; } };
const kbCount = s => (s.knowledgeBase || []).reduce((n, c) => n + (c.sections || []).length, 0);

// 上一版已发布清单引用的文件：新文件全部写完后再清理，保留上一版路径供旧标签页过渡。
// index.prev.json 记录最近一次内容不同的已发布清单，这样重复运行生成器（内容未变）也不会删掉上一版文件。
const prevManifest = readJsonSafe(path.join(outDir, "index.json"));
const prevHistory = readJsonSafe(path.join(outDir, "index.prev.json"));
// 目录文件迁入 assets/ 之前的旧清单不算“已发布目录”（目录尚未被应用消费，无需为旧标签页保留旧布局）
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

/* ---------- 轻量总览目录：仅保留总览/章节定位/统计可用的基本字段，不含题干、选项、解析 ---------- */
function buildCatalog(s) {
  const questions = Array.isArray(s.questions) ? s.questions : [];
  const knowledgeBase = Array.isArray(s.knowledgeBase) ? s.knowledgeBase : [];
  const { questions: _q, knowledgeBase: _kb, ...info } = s;
  const kb = knowledgeBase.map(c => {
    const out = { id: c.id, title: c.title, num: c.num };
    if (c.practiceChapter !== undefined) out.practiceChapter = c.practiceChapter;
    out.sections = (c.sections || []).map(z => {
      const sec = { k: z.k, title: z.title };
      if (z.qid !== undefined) sec.qid = z.qid;
      return sec;
    });
    return out;
  });
  return {
    schema: 1,
    ...info,
    questions: questions.map(q => ({ id: q.id, chapter: q.chapter, type: q.type })),
    knowledgeBase: kb
  };
}

const manifest = { schema: 2, version: "", count: subjects.length, subjects: [] };
const catalogIndex = { schema: 1, version: "", count: subjects.length, subjects: [] };
const keepSubjects = new Set();
const keepCatalog = new Set();
const seen = new Set();

subjects.forEach((s, idx) => {
  if (!s || typeof s.id !== "string" || !s.id) throw new Error("学科缺少 id: #" + idx);
  if (seen.has(s.id)) throw new Error("学科 id 重复: " + s.id);
  if (!/^[a-zA-Z0-9_]+$/.test(s.id)) throw new Error("学科 id 含非法字符: " + s.id);
  seen.add(s.id);

  // 1) 总览目录文件（哈希覆盖最终写入的文件字节，含末尾换行）
  const catalogText = JSON.stringify(buildCatalog(s)) + "\n";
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

  // 2) 单科内容文件：按 id 注册（有同 id 占位则原位替换，没有则追加），不依赖数组下标，重排不影响内容哈希
  const json = JSON.stringify(s);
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
    questions: (s.questions || []).length,
    kbSections: kbCount(s),
    hasKb: kbCount(s) > 0,
    path: `data/subjects/${file}`,
    bytes: Buffer.byteLength(code, "utf8"),
    hash,
    catalog: `data/catalog/assets/${catalogFile}`,
    catalogHash
  });
});

// 版本号覆盖学科文件与目录文件的最终哈希：只改一道题也会得到新版本
manifest.version = sha(manifest.subjects.map(s => `${s.id}:${s.hash}:${s.catalogHash}`).join("|")).slice(0, 10);
catalogIndex.version = sha(catalogIndex.subjects.map(s => `${s.id}:${s.hash}`).join("|")).slice(0, 10);

// 上一版已发布清单（版本不同才更新），其引用的文件保留到下一次发布
const prevPublishedManifest = pickPrevious(prevManifest, prevHistory, manifest.version);
const prevPublishedCatalog = pickPrevious(prevCatalogIndex, prevCatalogHistory, catalogIndex.version);
const keepSubjectPrev = filesOf(prevPublishedManifest, "data/subjects/");
const keepCatalogPrev = filesOf(prevPublishedCatalog, "data/catalog/");

// 3) 清理：仅在新文件全部写完后执行；保留当前与上一版已发布清单引用的文件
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
// 迁移清理：旧布局曾把哈希目录文件直接放在 data/catalog/ 下；目录尚未被应用消费，旧标签页无需保留
for (const f of fs.readdirSync(catalogDir)) {
  if (/^[a-z0-9_]+\.[0-9a-f]{8}\.json$/i.test(f)) {
    fs.unlinkSync(path.join(catalogDir, f));
    console.log("[split-subjects] removed legacy catalog", f);
  }
}

// 4) 固定名清单：data/subjects/index.json（旧入口回退）与 data/catalog/index.json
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

// 5) 内联启动清单：写入 studydesk/index.html 的安全 JSON 数据块（仅清单，不含目录/题目正文）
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
console.log("[split-subjects] subjects:", manifest.count, "manifest version:", manifest.version, "catalog version:", catalogIndex.version);
console.log("[split-subjects] per-subject bytes total:", total);
console.log(`[split-subjects] inline boot manifest: ${Buffer.byteLength(inlineJson, "utf8")} B raw / ${gz(inlineJson)} B gzip`);
console.log(`[split-subjects] catalog total: ${catalogBytes} B raw / ${gz(catalogIndex.subjects.map(x => fs.readFileSync(path.join(catalogAssetsDir, path.posix.basename(x.path)), "utf8")).join(""))} B gzip (concatenated)`);
for (const s of manifest.subjects) console.log(`  - ${s.id.padEnd(10)} ${String(s.bytes).padStart(9)} bytes  q=${s.questions}  kb=${s.kbSections}  ${s.path}  + ${s.catalog}`);
console.log("[split-subjects] OK");
