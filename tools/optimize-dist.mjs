// 零依赖无损发布压缩 + 原子 SW 缓存派生 + 孤儿/旧兜底包裁剪脚本
// 用法：node tools/optimize-dist.mjs
// 目标：
//   1. 词法安全 CSS / HTML / JS 无损压缩（JS 使用 vm.Script 语法自检，异常自动回退原文）
//   2. 仅将活跃清单引用的资产打包入 dist/（跳过 6.5MB subjects.js、已分块的单体 search JSON、孤儿 catalog 与 index.prev.json）
//   3. 基于 dist 压缩后的最终字节重算 CSS/JS ?v=<hash> 并派生唯一原子 CACHE_NAME（xiaowu-zhili-v<seq>-<hash6>），杜绝原地改写活缓存
//   4. 输出每个核心文件的 Raw / Compressed / Brotli 与香农熵报告
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import vm from "node:vm";

const ROOT = process.cwd();
const SRC = path.join(ROOT, "frontend");
const DIST = path.join(ROOT, "dist");

function shannonEntropy(buf) {
  if (!buf.length) return 0;
  const freq = new Uint32Array(256);
  for (let i = 0; i < buf.length; i++) freq[buf[i]]++;
  let h = 0;
  for (let i = 0; i < 256; i++) {
    if (!freq[i]) continue;
    const p = freq[i] / buf.length;
    h -= p * Math.log2(p);
  }
  return h;
}

const sha8 = buf => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 8);

// 词法安全 CSS 压缩：保护引号字符串与 url(...)
function minifyCssSafe(src) {
  const strings = [];
  let s = src.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1|url\((?:\\.|[^)])*\)/g, m => {
    const id = strings.push(m) - 1;
    return `\u0000S${id}\u0000`;
  });
  s = s.replace(/\/\*[\s\S]*?\*\//g, "");
  const calcs = [];
  s = s.replace(/\b(calc|min|max|clamp)\(([^()]*)\)/gi, m => {
    const id = calcs.push(m.replace(/\s+/g, " ")) - 1;
    return `\u0000C${id}\u0000`;
  });
  s = s.replace(/\s+/g, " ");
  s = s.replace(/\s*([{}:;,>~])\s*/g, "$1");
  s = s.replace(/;}/g, "}");
  s = s.trim();
  s = s.replace(/\u0000C(\d+)\u0000/g, (_, i) => calcs[Number(i)]);
  s = s.replace(/\u0000S(\d+)\u0000/g, (_, i) => strings[Number(i)]);
  return s;
}

// 安全 HTML 压缩：不触碰 script/style/pre/textarea/svg（内联 style 同步安全压缩）
function minifyHtmlSafe(src) {
  const protectedBlocks = [];
  const protect = m => `\u0000H${protectedBlocks.push(m) - 1}\u0000`;
  let s = src.replace(/<(script|style|pre|textarea|svg)\b[\s\S]*?<\/\1>/gi, protect);
  s = s.replace(/<!--(?!\s*@xz-)(?!\s*sd-boot-manifest)[\s\S]*?-->/g, "");
  s = s.replace(/>\s+</g, "><");
  s = s.replace(/\u0000H(\d+)\u0000/g, (_, i) => {
    const blk = protectedBlocks[Number(i)];
    const sm = blk.match(/^(<style\b[^>]*>)([\s\S]*?)(<\/style>)$/i);
    if (sm) return sm[1] + minifyCssSafe(sm[2]) + sm[3];
    return blk;
  });
  return s.trim();
}

// 保守零依赖 JS 注释/空行/行首尾空白剥离（严格状态机保护字符串/模板字符串/正则，并经 vm.Script 语法自检）
function minifyJsSafe(src, filename) {
  let out = "";
  let i = 0;
  const n = src.length;
  let lastNonWs = "";
  let inTemplateDepth = 0;
  const regexAllowedAfter = new Set(["", "(", "[", "{", ",", ";", ":", "=", "!", "?", "&", "|", "^", "~", "+", "-", "*", "/", "%", "<", ">", "\n"]);
  const canStartRegex = () => {
    if (regexAllowedAfter.has(lastNonWs)) return true;
    const tail = out.slice(-12);
    return /\b(?:return|throw|case|in|of|typeof|void|delete|new|else|do|yield|await)$/.test(tail);
  };
  while (i < n) {
    const ch = src[i];
    const nx = src[i + 1];
    // 单/双引号字符串
    if (ch === "'" || ch === '"') {
      const q = ch;
      out += ch; i++;
      while (i < n) {
        const c = src[i];
        out += c; i++;
        if (c === "\\" && i < n) { out += src[i]; i++; }
        else if (c === q) break;
      }
      lastNonWs = q;
      continue;
    }
    // 模板字符串（简化追踪 ${} 嵌套，遇到嵌套模板回退保真）
    if (ch === "`") {
      out += ch; i++;
      while (i < n) {
        const c = src[i];
        if (c === "\\" && i + 1 < n) { out += c + src[i + 1]; i += 2; continue; }
        if (c === "$" && src[i + 1] === "{") {
          inTemplateDepth++;
          out += "${"; i += 2;
          break;
        }
        out += c; i++;
        if (c === "`") { lastNonWs = "`"; break; }
      }
      continue;
    }
    if (inTemplateDepth > 0 && ch === "}") {
      out += "}"; i++;
      // 若外层处于模板表达式，仅保守原样输出；遇到复杂嵌套直接回退整文件避免误判
      return src;
    }
    // 单行注释
    if (ch === "/" && nx === "/") {
      i += 2;
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    // 块注释（保留许可/特殊注释）
    if (ch === "/" && nx === "*") {
      const isKeep = src[i + 2] === "!" || src.slice(i, i + 10).includes("@xz-");
      const end = src.indexOf("*/", i + 2);
      if (end < 0) break;
      if (isKeep) out += src.slice(i, end + 2);
      else out += " ";
      i = end + 2;
      continue;
    }
    // 正则字面量
    if (ch === "/" && canStartRegex()) {
      out += ch; i++;
      let inClass = false;
      while (i < n) {
        const c = src[i];
        out += c; i++;
        if (c === "\\" && i < n) { out += src[i]; i++; }
        else if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) break;
        else if (c === "\n") break;
      }
      while (i < n && /[gimsuyd]/.test(src[i])) { out += src[i]; i++; }
      lastNonWs = "/";
      continue;
    }
    // 折叠连续空格/制表符
    if (ch === " " || ch === "\t" || ch === "\r") {
      if (out.length && out[out.length - 1] !== "\n" && out[out.length - 1] !== " ") out += " ";
      i++;
      continue;
    }
    if (ch === "\n") {
      if (out.length && out[out.length - 1] !== "\n") {
        // 移除行尾多余空格
        if (out[out.length - 1] === " ") out = out.slice(0, -1);
        out += "\n";
      }
      i++;
      continue;
    }
    out += ch;
    lastNonWs = ch;
    i++;
  }
  const trimmed = out.trim();
  // 如果存在模板表达式提前回退或结果更大，保留原文；同时做语法校验确保零破损
  try {
    new vm.Script(trimmed, { filename });
    return trimmed.length < src.length ? trimmed : src;
  } catch {
    return src;
  }
}

// 收集活跃 manifest 引用的 StudyDesk 资源（用于 dist 裁剪冗余与孤儿文件）
const activeCatalogFiles = new Set();
const activeSearchMonoliths = new Set();
try {
  const sdManifest = JSON.parse(fs.readFileSync(path.join(SRC, "studydesk/data/subjects/index.json"), "utf8"));
  for (const s of sdManifest.subjects || []) {
    if (typeof s.catalog === "string") activeCatalogFiles.add(path.posix.basename(s.catalog));
    // 仅当某学科索引未被分块（<=96KB）时才需要保留其单体搜索文件
    if (!s.searchKbMeta && typeof s.searchKb === "string") activeSearchMonoliths.add(path.posix.basename(s.searchKb));
    if (!s.searchQMeta && typeof s.searchQ === "string") activeSearchMonoliths.add(path.posix.basename(s.searchQ));
  }
} catch {}

let prunedCount = 0;
let prunedBytes = 0;
function shouldSkipForDist(rel, size) {
  if (rel === "studydesk/data/subjects.js") { prunedCount++; prunedBytes += size; return true; }
  if (rel === "studydesk/data/subjects/index.prev.json" || rel === "studydesk/data/catalog/index.prev.json") { prunedCount++; prunedBytes += size; return true; }
  if (rel.startsWith("studydesk/data/catalog/assets/") && activeCatalogFiles.size && !activeCatalogFiles.has(path.posix.basename(rel))) {
    prunedCount++; prunedBytes += size; return true;
  }
  // 跳过已分块的大体积单体搜索索引（保留 chunks/* 与未分块小学科文件）
  if (/^studydesk\/data\/search\/[^/]+\.json$/.test(rel) && activeSearchMonoliths.size && !activeSearchMonoliths.has(path.posix.basename(rel))) {
    prunedCount++; prunedBytes += size; return true;
  }
  return false;
}

const JS_MINIFY_TARGETS = new Set([
  "app.js", "config.js", "slider.js", "android-bridge.js",
  "app-schools.js", "app-tools.js", "app-sched-ui.js",
  "studydesk/sd-app.js", "studydesk/sd-host.js"
]);

function copyAndOptimize(srcDir, distDir, stats) {
  fs.mkdirSync(distDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const sp = path.join(srcDir, entry.name);
    const dp = path.join(distDir, entry.name);
    if (entry.isDirectory()) {
      copyAndOptimize(sp, dp, stats);
      continue;
    }
    const raw = fs.readFileSync(sp);
    const rel = path.relative(SRC, sp).replace(/\\/g, "/");
    if (shouldSkipForDist(rel, raw.length)) continue;
    if (entry.name.endsWith(".css")) {
      const min = Buffer.from(minifyCssSafe(raw.toString("utf8")), "utf8");
      fs.writeFileSync(dp, min);
      stats.push({ rel, raw: raw.length, min: min.length, rawBr: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, minBr: zlib.brotliCompressSync(min, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, hRaw: shannonEntropy(raw), hMin: shannonEntropy(min) });
    } else if (entry.name.endsWith(".html")) {
      const min = Buffer.from(minifyHtmlSafe(raw.toString("utf8")), "utf8");
      fs.writeFileSync(dp, min);
      stats.push({ rel, raw: raw.length, min: min.length, rawBr: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, minBr: zlib.brotliCompressSync(min, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, hRaw: shannonEntropy(raw), hMin: shannonEntropy(min) });
    } else if (JS_MINIFY_TARGETS.has(rel)) {
      const minStr = minifyJsSafe(raw.toString("utf8"), rel);
      const min = Buffer.from(minStr, "utf8");
      fs.writeFileSync(dp, min);
      if (min.length < raw.length) {
        stats.push({ rel, raw: raw.length, min: min.length, rawBr: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, minBr: zlib.brotliCompressSync(min, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, hRaw: shannonEntropy(raw), hMin: shannonEntropy(min) });
      }
    } else {
      fs.writeFileSync(dp, raw);
    }
  }
}

fs.rmSync(DIST, { recursive: true, force: true });
const stats = [];
copyAndOptimize(SRC, DIST, stats);

// 基于 dist 内压缩后的实际字节重算 CSS + JS ?v= 哈希并回写 dist 入口 HTML 与 dist/sw.js
const hashMap = new Map();
for (const s of stats) {
  if (s.rel.endsWith(".css") || s.rel.endsWith(".js")) {
    hashMap.set(path.posix.basename(s.rel), sha8(fs.readFileSync(path.join(DIST, s.rel))));
  }
}
for (const htmlRel of ["index.html", "studydesk/index.html", "sw.js"]) {
  const fp = path.join(DIST, htmlRel);
  if (!fs.existsSync(fp)) continue;
  let txt = fs.readFileSync(fp, "utf8");
  for (const [base, hash] of hashMap) {
    const re = new RegExp("(" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")\\?v=[A-Za-z0-9._-]+", "g");
    txt = txt.replace(re, "$1?v=" + hash);
  }
  if (htmlRel === "sw.js") {
    // 基于最终 dist 哈希列表派生唯一原子 CACHE_NAME，彻底杜绝改写 ?v= 却复用旧缓存名
    const distDigest = crypto.createHash("sha256")
      .update([...hashMap.entries()].sort().map(([k, v]) => k + ":" + v).join("|"))
      .digest("hex").slice(0, 6);
    txt = txt.replace(/const CACHE_NAME = "(xiaowu-zhili-v\d+)(?:-[a-f0-9]+)?";/, `const CACHE_NAME = "$1-${distDigest}";`);
  }
  fs.writeFileSync(fp, txt, "utf8");
}

console.log("=== Production dist/ Optimization Report (Entropy + Brotli) ===");
let tRaw = 0, tMin = 0, tRawBr = 0, tMinBr = 0;
for (const s of stats.sort((a, b) => b.raw - a.raw)) {
  tRaw += s.raw; tMin += s.min; tRawBr += s.rawBr; tMinBr += s.minBr;
  const pct = ((1 - s.minBr / s.rawBr) * 100).toFixed(1).padStart(5);
  console.log(
    `${s.rel.padEnd(32)} Raw:${(s.raw/1024).toFixed(1).padStart(6)}→${(s.min/1024).toFixed(1).padStart(6)}KB | Br:${(s.rawBr/1024).toFixed(1).padStart(5)}→${(s.minBr/1024).toFixed(1).padStart(5)}KB (-${pct}%) | H:${s.hRaw.toFixed(2)}→${s.hMin.toFixed(2)} b/B`
  );
}
console.log("-----------------------------------------------------------------------");
console.log(`TOTAL (CSS+HTML+JS)              Raw:${(tRaw/1024).toFixed(1)}→${(tMin/1024).toFixed(1)}KB | Br:${(tRawBr/1024).toFixed(1)}→${(tMinBr/1024).toFixed(1)}KB (-${((1-tMinBr/tRawBr)*100).toFixed(1)}%)`);
console.log(`PRUNED (legacy/orphan in dist/)  ${prunedCount} files | ${(prunedBytes/1024/1024).toFixed(2)} MB removed`);
