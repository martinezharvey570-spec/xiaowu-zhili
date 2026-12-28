// 学科数据离线拆分（T3）：从现有 frontend/studydesk/data/subjects.js 解析出各学科，
// 生成清单 data/subjects/index.json 与按内容哈希命名的单科文件 data/subjects/<id>.<hash8>.js。
// 未变更的学科保持原 URL（内容哈希即版本）；旧客户端仍可使用 data/subjects.js 全科文件回退。
// 用法：node tools/split-subjects.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = path.resolve("frontend/studydesk/data");
const srcFile = path.join(root, "subjects.js");
const outDir = path.join(root, "subjects");
const raw = fs.readFileSync(srcFile, "utf8");
const m = raw.match(/^\s*window\.SD_SUBJECTS\s*=\s*(\[[\s\S]*\]);?\s*$/);
if (!m) throw new Error("无法从 data/subjects.js 解析 window.SD_SUBJECTS");
const subjects = JSON.parse(m[1]);
if (!Array.isArray(subjects) || !subjects.length) throw new Error("学科为空");

fs.mkdirSync(outDir, { recursive: true });
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const kbCount = s => (s.knowledgeBase || []).reduce((n, c) => n + (c.sections || []).length, 0);

const manifest = { version: "", count: subjects.length, subjects: [] };
const keep = new Set();
const seen = new Set();
subjects.forEach((s, idx) => {
  if (seen.has(s.id)) throw new Error("学科 id 重复: " + s.id);
  seen.add(s.id);
  const json = JSON.stringify(s);
  const hash = sha(json).slice(0, 8);
  const file = `${s.id}.${hash}.js`;
  keep.add(file);
  const code = `window.SD_SUBJECTS = window.SD_SUBJECTS || [];\nwindow.SD_SUBJECTS[${idx}] = ${json};\n`;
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
    bytes: Buffer.byteLength(code),
    hash
  });
});
// 清理已不被引用的旧分科文件
for (const f of fs.readdirSync(outDir)) {
  if (f === "index.json") continue;
  if (!keep.has(f)) { fs.unlinkSync(path.join(outDir, f)); console.log("[split-subjects] removed stale", f); }
}
manifest.version = sha(manifest.subjects.map(s => `${s.id}:${s.hash}`).join("|")).slice(0, 10);
const manifestPath = path.join(outDir, "index.json");
const prev = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, "utf8") : "";
const next = JSON.stringify(manifest, null, 2) + "\n";
if (prev !== next) fs.writeFileSync(manifestPath, next);

const total = manifest.subjects.reduce((n, s) => n + s.bytes, 0);
console.log("[split-subjects] subjects:", manifest.count, "manifest version:", manifest.version);
console.log("[split-subjects] per-subject bytes total:", total);
for (const s of manifest.subjects) console.log(`  - ${s.id.padEnd(10)} ${String(s.bytes).padStart(9)} bytes  q=${s.questions}  kb=${s.kbSections}  ${s.path}`);
console.log("[split-subjects] OK");
