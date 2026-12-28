// StudyDesk 拆分脚本：把 7MB 单文件 index.html 拆成 shell + css + js + data
// 切法原则：业务 JS 零改动。数据行 `const SUBJECTS = [...]` 替换为读取 window.SD_SUBJECTS，
// 真实数据落到 data/subjects.js（可被 SW 独立缓存、可并行下载、可 gzip）。
// 用法：node tools/split-studydesk.mjs <源 index.html> <输出目录>
import fs from "node:fs";
import path from "node:path";

const [, , srcArg, outArg] = process.argv;
if (!srcArg || !outArg) {
  console.error("用法: node tools/split-studydesk.mjs <源 index.html> <输出目录>");
  process.exit(1);
}
const srcPath = path.resolve(srcArg);
const outDir = path.resolve(outArg);

// 资源版本号来源：与正式主入口 index.html 保持同一版本（返修 4：模板不再写死版本号）
function readAssetVersion() {
  try {
    const mainHtml = fs.readFileSync(path.join(outDir, "..", "index.html"), "utf8");
    const m = mainHtml.match(/(?:pearl\.css|style\.css)\?v=([\d.]+)/);
    if (m) return m[1];
  } catch (e) {}
  throw new Error("无法从 " + path.join(outDir, "..", "index.html") + " 读取资源版本号（需与正式入口同目录）");
}
const ASSET_V = readAssetVersion();
const html = fs.readFileSync(srcPath, "utf8");

// 顺序定位：从 from 之后找最近的 to，避免匹配到 JS 模板字符串里的同名标签
function cut(from, to, what) {
  const a = html.indexOf(from);
  if (a < 0) throw new Error(`定位失败(起点): ${what}`);
  const b = html.indexOf(to, a + from.length);
  if (b < 0) throw new Error(`定位失败(终点): ${what}`);
  return html.slice(a + from.length, b);
}

const css = cut("<style>", "</style>", "style");
const bodyHtml = cut("<body>", "<script>", "body");
const js = cut("<script>", "</script>", "script");

if (css.length > 500000) throw new Error(`CSS 体积异常(${css.length})，切片边界有误`);
if (js.length < 100000) throw new Error(`JS 体积异常(${js.length})，切片边界有误`);

// ---- 抽出 SUBJECTS 数据行 ----
const m = js.match(/^const SUBJECTS = (\[.*\]);$/m);
if (!m) throw new Error("未找到 const SUBJECTS = [...]; 数据行");
let subjects;
try {
  subjects = JSON.parse(m[1]);
} catch (e) {
  throw new Error("SUBJECTS JSON 解析失败: " + e.message);
}
if (!Array.isArray(subjects) || !subjects.length) throw new Error("SUBJECTS 为空");

const appJs = js.replace(/^const SUBJECTS = \[.*\];$/m, "const SUBJECTS = window.SD_SUBJECTS || [];");
if (appJs.includes("const SUBJECTS = [")) throw new Error("SUBJECTS 替换未生效");

// 顶层 let/const 不挂在 window 上，追加访问器供 sd-host.js 桥接层读写
const bridge = `
;try {
  Object.defineProperty(window, "allRecords", { get: function () { return allRecords; }, set: function (v) { allRecords = v; }, configurable: true });
  Object.defineProperty(window, "state", { get: function () { return state; }, configurable: true });
  window.STORAGE_KEY = STORAGE_KEY;
} catch (e) { console.warn("[sd] bridge accessor failed", e); }
`;
const appJsFinal = appJs + bridge;

// ---- 写出 ----
fs.mkdirSync(path.join(outDir, "data"), { recursive: true });

const dataJs = "window.SD_SUBJECTS = " + JSON.stringify(subjects) + ";";
if (/<\/script/i.test(dataJs)) throw new Error("数据中含 </script>，需转义");
fs.writeFileSync(path.join(outDir, "data", "subjects.js"), dataJs);
fs.writeFileSync(path.join(outDir, "sd-core.css"), css);
fs.writeFileSync(path.join(outDir, "sd-app.js"), appJsFinal);

// 学科索引（供宿主侧边栏/预加载提示用，不含题库正文）
const index = subjects.map((s) => ({
  id: s.id,
  name: s.name,
  shortName: s.shortName || s.name,
  edition: s.edition || "",
  subtitle: s.subtitle || "",
  chapters: (s.chapters || []).length,
  questions: (s.questions || []).length,
  kbSections: (s.knowledgeBase || []).reduce((n, c) => n + (c.sections || []).length, 0)
}));
fs.writeFileSync(path.join(outDir, "data", "index.json"), JSON.stringify(index, null, 2));

const shell = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="paper" data-size="md" data-density="balanced">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="robots" content="noindex" />
<title>学业自习室</title>
<script>
  // 嵌入宿主页面时：提前打标，由 sd-theme-bridge.css 去掉自带的侧栏与顶栏
  try {
    if (window.parent !== window) document.documentElement.classList.add("sd-embedded");
  } catch (e) {}
  // 同源 iframe：直接读宿主主题，避免首屏闪烁
  try {
    var t = localStorage.getItem("xz_theme");
    if (t === "dark") document.documentElement.setAttribute("data-theme", "dark");
  } catch (e) {}
</script>
<!-- 共享材质源 pearl.css / controls.css 与宿主同一版本（T06：版本号随发布递增） -->
<link rel="stylesheet" href="../pearl.css?v=${ASSET_V}" />
<link rel="stylesheet" href="sd-core.css?v=${ASSET_V}" />
<link rel="stylesheet" href="../controls.css?v=${ASSET_V}" />
<link rel="stylesheet" href="sd-theme-bridge.css?v=${ASSET_V}" />
</head>
<body>
${bodyHtml.trim()}
<script src="data/subjects.js"></script>
<script src="../slider.js?v=${ASSET_V}"></script>
<script src="sd-app.js?v=${ASSET_V}"></script>
<script src="sd-host.js?v=${ASSET_V}"></script>
</body>
</html>
`;
if (!shell.includes("?v=" + ASSET_V)) throw new Error("模板版本与主入口不一致");
fs.writeFileSync(path.join(outDir, "index.html"), shell);
console.log("[split] 资源版本:", ASSET_V);

// ---- 校验输出 ----
const kb = (s) => (s.knowledgeBase || []).reduce((n, c) => n + (c.sections || []).length, 0);
const totalQ = subjects.reduce((n, s) => n + (s.questions || []).length, 0);
const totalKb = subjects.reduce((n, s) => n + kb(s), 0);
const size = (f) => fs.statSync(path.join(outDir, f)).size;

console.log("[split] 源文件字节:", fs.statSync(srcPath).size);
console.log("[split] 学科数:", subjects.length, "题目总数:", totalQ, "知识节总数:", totalKb);
for (const s of subjects) {
  console.log(`  - ${s.id.padEnd(10)} ${s.name}  题=${(s.questions || []).length}  节=${kb(s)}`);
}
console.log("[split] 产物字节:");
for (const f of ["index.html", "sd-core.css", "sd-app.js", "data/subjects.js", "data/index.json"]) {
  console.log(`  ${f.padEnd(20)} ${String(size(f)).padStart(9)}`);
}
if (totalQ < 1) throw new Error("校验失败：题目总数为 0");
console.log("[split] OK");
