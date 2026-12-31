// CI 预构建：从 workers.js 提取分块解析函数，对 knowledge/base.txt 预生成 chunks.json(.gz)
// 目的：Worker 冷启动直接读取分块 JSON，跳过 ~28.5 万字符原文的逐行解析（省 CPU，尤其利好免费版 10ms CPU 限制）
// 用法：node scripts/build-chunks.mjs   （在 backend 目录下运行）
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(root, "workers.js"), "utf8");

function fnText(name) {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("未找到函数: " + name);
  let i = src.indexOf("{", start);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return src.slice(start, j + 1);
    }
  }
  throw new Error("函数括号不匹配: " + name);
}

const code = [fnText("cleanKnowledgeLine"), fnText("chunkScore"), fnText("buildKnowledgeChunks")].join("\n");
const buildKnowledgeChunks = new Function(code + "\nreturn buildKnowledgeChunks;")();

const text = fs.readFileSync(path.join(root, "knowledge", "base.txt"), "utf8");
const chunks = buildKnowledgeChunks(text);
if (!Array.isArray(chunks) || chunks.length < 50) {
  console.error("[build-chunks] 解析结果异常，chunks 数量:", chunks && chunks.length);
  process.exit(1);
}

const json = JSON.stringify(chunks);
fs.writeFileSync(path.join(root, "knowledge", "chunks.json"), json);
const gz = zlib.gzipSync(Buffer.from(json, "utf8"), { level: 9 });
fs.writeFileSync(path.join(root, "knowledge", "chunks.json.gz"), gz);
const titles = new Set(chunks.map(c => c.docTitle || c.name || ""));
const avgQuality = Number((chunks.reduce((s, c) => s + (Number.isFinite(c.quality) ? c.quality : 0), 0) / chunks.length).toFixed(4));
const chunkEnt = (txt) => {
  const s = String(txt || "").replace(/\s+/g, "");
  if (s.length < 2) return 0;
  const f = new Map();
  for (let i = 0; i < s.length; i++) f.set(s[i], (f.get(s[i]) || 0) + 1);
  let h = 0;
  for (const c of f.values()) { const p = c / s.length; h -= p * Math.log2(p); }
  return h;
};
const avgEntropy = Number((chunks.reduce((s, c) => s + chunkEnt(c.content), 0) / chunks.length).toFixed(3));
const manifest = {
  docCount: titles.size,
  chunkCount: chunks.length,
  bytes: Buffer.byteLength(json, "utf8"),
  gzBytes: gz.length,
  avgQuality,
  avgEntropy,
  algoVersion: "hybrid-rag-v6-fusion"
};
fs.writeFileSync(path.join(root, "knowledge", "manifest.json"), JSON.stringify(manifest));
console.log(`[build-chunks] OK docs=${titles.size} chunks=${chunks.length} avgQ=${avgQuality} avgH=${avgEntropy} json=${json.length} chars gz=${gz.length} bytes`);
