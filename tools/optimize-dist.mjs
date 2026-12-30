// 零依赖无损发布压缩脚本（保留 frontend/ 源码 100% 可读，生成可直传 Cloudflare Pages 的 dist/）
// 用法：node tools/optimize-dist.mjs
// 原理：
//   1. 词法安全 CSS 无损压缩（剥离注释/冗余空白/尾分号，保留字符串、url()、calc()、自定义属性）
//   2. 安全 HTML 注释与标签间多余空白压缩（跳过 <script>、<style>、<pre>、<textarea>、SVG）
//   3. 自动基于压缩后字节重算 SHA-256 ?v=<hash> 与 sw.js 预缓存清单，保持不可变长缓存 100% 一致
//   4. 输出每个核心文件的 Raw / Gzip / Brotli 与香农熵（Shannon Entropy, bits/byte）对比报告
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";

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

// 词法安全 CSS 压缩：保护引号字符串与 url(...)
function minifyCssSafe(src) {
  const strings = [];
  let s = src.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1|url\((?:\\.|[^)])*\)/g, m => {
    const id = strings.push(m) - 1;
    return `\u0000S${id}\u0000`;
  });
  s = s.replace(/\/\*[\s\S]*?\*\//g, "");
  // 保留 calc()/min()/max()/clamp() 内 + - 两侧空白
  const calcs = [];
  s = s.replace(/\b(calc|min|max|clamp)\(([^()]*)\)/gi, (m) => {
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

// 安全 HTML 压缩：仅移除注释与普通标签间换行缩进，绝不触碰 script/style/pre/textarea/svg
function minifyHtmlSafe(src) {
  const protectedBlocks = [];
  const protect = m => `\u0000H${protectedBlocks.push(m) - 1}\u0000`;
  let s = src.replace(/<(script|style|pre|textarea|svg)\b[\s\S]*?<\/\1>/gi, protect);
  s = s.replace(/<!--(?!\s*@xz-)(?!\s*sd-boot-manifest)[\s\S]*?-->/g, "");
  s = s.replace(/>\s+</g, "><");
  s = s.replace(/\u0000H(\d+)\u0000/g, (_, i) => {
    const blk = protectedBlocks[Number(i)];
    // 内联 <style> 同步安全压缩
    const sm = blk.match(/^(<style\b[^>]*>)([\s\S]*?)(<\/style>)$/i);
    if (sm) return sm[1] + minifyCssSafe(sm[2]) + sm[3];
    return blk;
  });
  return s.trim();
}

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
    if (entry.name.endsWith(".css")) {
      const min = Buffer.from(minifyCssSafe(raw.toString("utf8")), "utf8");
      fs.writeFileSync(dp, min);
      stats.push({ rel, raw: raw.length, min: min.length, rawBr: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, minBr: zlib.brotliCompressSync(min, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, hRaw: shannonEntropy(raw), hMin: shannonEntropy(min) });
    } else if (entry.name.endsWith(".html")) {
      const min = Buffer.from(minifyHtmlSafe(raw.toString("utf8")), "utf8");
      fs.writeFileSync(dp, min);
      stats.push({ rel, raw: raw.length, min: min.length, rawBr: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, minBr: zlib.brotliCompressSync(min, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length, hRaw: shannonEntropy(raw), hMin: shannonEntropy(min) });
    } else {
      fs.writeFileSync(dp, raw);
    }
  }
}

fs.rmSync(DIST, { recursive: true, force: true });
const stats = [];
copyAndOptimize(SRC, DIST, stats);

// 基于 dist 内压缩后的实际字节重算 CSS ?v= 哈希并回写 dist/index.html、dist/studydesk/index.html、dist/sw.js
const sha8 = buf => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 8);
const cssMap = new Map();
for (const s of stats) {
  if (s.rel.endsWith(".css")) cssMap.set(path.posix.basename(s.rel), sha8(fs.readFileSync(path.join(DIST, s.rel))));
}
for (const htmlRel of ["index.html", "studydesk/index.html", "sw.js"]) {
  const fp = path.join(DIST, htmlRel);
  if (!fs.existsSync(fp)) continue;
  let txt = fs.readFileSync(fp, "utf8");
  for (const [base, hash] of cssMap) {
    const re = new RegExp("(" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")\\?v=[A-Za-z0-9._-]+", "g");
    txt = txt.replace(re, "$1?v=" + hash);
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
console.log(`TOTAL (CSS+HTML)                 Raw:${(tRaw/1024).toFixed(1)}→${(tMin/1024).toFixed(1)}KB | Br:${(tRawBr/1024).toFixed(1)}→${(tMinBr/1024).toFixed(1)}KB (-${((1-tMinBr/tRawBr)*100).toFixed(1)}%)`);
