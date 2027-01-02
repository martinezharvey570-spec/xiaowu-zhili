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

const chunksDigest = (() => {
  const s = src.indexOf("const etagOf =");
  const e = src.indexOf("async function withConditionalCache", s);
  if (s < 0 || e <= s) throw new Error("未找到 etagOf 定义区间");
  const fn = new Function(`${src.slice(s, e)} return etagOf;`)();
  return fn(json);
})();
// 预构建 hybrid-rag-v6-fusion 引擎索引（engine-index.json/.gz）：
// 将倒排表、布隆过滤器、SimHash64、MinHash16、L2 范数与背景词频移至构建期，Worker 冷隔离跳过 ~400ms CPU 建模
const indexFns = [
  "shannonEntropy", "fnv1a32", "extractShingleMap",
  "computeSimHash64FromMap", "createBloomFilter", "bloomAdd",
  "computeMinHash16FromMap", "indexChunkPostings"
].map(fnText).join("\n");
const buildIndex = new Function(`
  const TITLE_WEIGHT = 3.5;
  const KB_BLOOM_BITS = 8192;
  const KB_BLOOM_HASHES = 4;
  const MINHASH_SIZE = 16;
  const MINHASH_PRIME = 2147483647;
  const MINHASH_SEEDS = new Uint32Array([
    0x9e3779b1, 0x85ebca77, 0xc2b2ae3d, 0x27d4eb2f,
    0x165667b1, 0xd3a2646c, 0xfd7046c5, 0xb55a4f09,
    0x4cf5ad43, 0x5f356495, 0x7f4a7c15, 0x94d049bb,
    0xbf58476d, 0x1ce4e5b9, 0x9b6e87c1, 0x6a09e667
  ]);
  ${indexFns}
  return function(chunks) {
    const N = chunks.length;
    const kbLen = new Float64Array(N);
    const chunkVecNorm = new Float32Array(N);
    const simHash = new Uint32Array(N * 2);
    const minHash = new Uint32Array(N * MINHASH_SIZE);
    const postings = new Map();
    const bloom = createBloomFilter(KB_BLOOM_BITS, KB_BLOOM_HASHES);
    const termTotalTf = new Map();
    let lenSum = 0, entropySum = 0;
    for (let i = 0; i < N; i++) {
      const c = chunks[i];
      const titleHay = String(c.docTitle || c.name || "").toLowerCase();
      const hay = (String(c.name || "") + "\\n" + String(c.dept || "") + "\\n" + String(c.content || "")).toLowerCase();
      const len = hay.length + TITLE_WEIGHT * titleHay.length;
      kbLen[i] = len;
      lenSum += len;
      indexChunkPostings(hay, i, postings);
      const headSlice = titleHay + " " + String(c.content || "").toLowerCase().slice(0, 720);
      const sh = extractShingleMap(headSlice, 140);
      const fp = computeSimHash64FromMap(sh);
      simHash[i * 2] = fp[0];
      simHash[i * 2 + 1] = fp[1];
      const mh = computeMinHash16FromMap(sh, 96);
      minHash.set(mh, i * MINHASH_SIZE);
      entropySum += shannonEntropy(String(c.content || "").slice(0, 720));
      let n2 = 0;
      for (const [tok, tf] of sh) {
        n2 += tf * tf;
        termTotalTf.set(tok, (termTotalTf.get(tok) || 0) + tf);
      }
      chunkVecNorm[i] = Math.sqrt(Math.max(1e-6, n2));
    }
    for (const term of postings.keys()) bloomAdd(bloom, term);
    // 倒排表 base36 差分编码（[10,12,15] -> "a,2,3"），大幅缩小 R2 传输与 JSON.parse 开销
    const postingsObj = {};
    for (const [k, v] of postings) {
      let prev = 0;
      const parts = new Array(v.length);
      for (let j = 0; j < v.length; j++) {
        const cur = v[j];
        parts[j] = (cur - prev).toString(36);
        prev = cur;
      }
      postingsObj[k] = parts.join(",");
    }
    const termTfObj = {};
    for (const [k, v] of termTotalTf) termTfObj[k] = v;
    const toB64 = ta => Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength).toString("base64");
    return {
      version: "hybrid-rag-v6-fusion",
      postingsEncoding: "delta36",
      chunksDigest: ${JSON.stringify(chunksDigest)},
      chunkCount: N,
      avgLen: Math.max(1, lenSum / Math.max(1, N)),
      totalCorpusTokens: Math.max(1, lenSum),
      avgChunkEntropy: Number((entropySum / Math.max(1, N)).toFixed(3)),
      bloomBits: KB_BLOOM_BITS,
      bloomHashes: KB_BLOOM_HASHES,
      bloomB64: toB64(bloom.bits),
      kbLenB64: toB64(kbLen),
      vecNormB64: toB64(chunkVecNorm),
      simHashB64: toB64(simHash),
      minHashB64: toB64(minHash),
      termTotalTf: termTfObj,
      postings: postingsObj
    };
  };
`)();
const engineIndex = buildIndex(chunks);
const idxJson = JSON.stringify(engineIndex);
fs.writeFileSync(path.join(root, "knowledge", "engine-index.json"), idxJson);
const idxGz = zlib.gzipSync(Buffer.from(idxJson, "utf8"), { level: 9 });
fs.writeFileSync(path.join(root, "knowledge", "engine-index.json.gz"), idxGz);
console.log(`[build-chunks] OK docs=${titles.size} chunks=${chunks.length} avgQ=${avgQuality} avgH=${avgEntropy} json=${json.length} chars gz=${gz.length}B | idx=${idxJson.length} chars idxGz=${idxGz.length}B`);
