// StudyDesk 搜索索引分块构建脚本（两级渐进索引：轻量标题/题号索引 + 章节/分片全文块）
// 用法：node tools/chunk-studydesk-search.mjs
// 目标：将 >96KB 的单体搜索索引拆为：
//   1) Tier 1 轻量元数据索引 data/search/chunks/<id>.<kind>.meta.<hash8>.json（约 10–60KB，首帧秒出标题/题号匹配）
//   2) Tier 2 全文分片 data/search/chunks/<id>.<kind>.p<NN>.<hash8>.json（每片约 110–140KB UTF-8，并发流式补全）
// 兼容：保留原有 searchKb / searchQ 字段与单体文件，旧版标签页与工具零影响。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = process.cwd();
const SD_DIR = path.join(ROOT, "frontend", "studydesk");
const MANIFEST_PATH = path.join(SD_DIR, "data", "subjects", "index.json");
const INDEX_HTML_PATH = path.join(SD_DIR, "index.html");
const CHUNKS_DIR = path.join(SD_DIR, "data", "search", "chunks");

const CHUNK_THRESHOLD_BYTES = 96 * 1024;
const TARGET_SHARD_BYTES = 128 * 1024;

const sha8 = buf => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 8);
const utf8Len = str => Buffer.byteLength(str, "utf8");

function buildKbMeta(src) {
  return {
    schema: 2,
    id: src.id,
    kind: "kb",
    metaOnly: true,
    kb: (src.kb || []).map(ch => ({
      id: ch.id,
      num: ch.num,
      title: ch.title,
      sections: (ch.sections || []).map(sec => {
        const out = {
          sIdx: sec.sIdx || 0,
          title: sec.title || "",
          summary: sec.summary || ""
        };
        if (sec.k !== undefined) out.k = sec.k;
        if (sec.pageRef !== undefined) out.pageRef = sec.pageRef;
        out.text = [ch.num, ch.title, sec.title, sec.summary, sec.pageRef].filter(Boolean).join(" ").toLowerCase();
        return out;
      })
    }))
  };
}

function buildQMeta(src) {
  return {
    schema: 2,
    id: src.id,
    kind: "q",
    metaOnly: true,
    q: (src.q || []).map(item => {
      const rawText = String(item.text || "");
      // 保留 id / chapter / 题干核心前缀供秒级命中，正文全文在 Tier 2 分片并发补齐
      const shortText = rawText.length > 72 ? rawText.slice(0, 72) : rawText;
      return {
        id: item.id,
        chapter: item.chapter || "",
        text: shortText
      };
    })
  };
}

function shardArrayByBytes(items, targetBytes, wrap) {
  const shards = [];
  let cur = [];
  let curBytes = 24;
  for (const item of items) {
    const b = utf8Len(JSON.stringify(item)) + 1;
    if (cur.length && curBytes + b > targetBytes) {
      shards.push(cur);
      cur = [];
      curBytes = 24;
    }
    cur.push(item);
    curBytes += b;
  }
  if (cur.length) shards.push(cur);
  return shards.map((arr, idx) => JSON.stringify(wrap(arr, idx)));
}

fs.mkdirSync(CHUNKS_DIR, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
const keepFiles = new Set();

let totalMono = 0;
let totalMeta = 0;
let shardCountTotal = 0;
let chunkedSubjects = 0;

for (const s of manifest.subjects) {
  for (const kind of ["kb", "q"]) {
    const pathField = kind === "kb" ? "searchKb" : "searchQ";
    const metaField = kind === "kb" ? "searchKbMeta" : "searchQMeta";
    const metaBytesField = kind === "kb" ? "searchKbMetaBytes" : "searchQMetaBytes";
    const chunksField = kind === "kb" ? "searchKbChunks" : "searchQChunks";

    const srcRel = s[pathField];
    if (!srcRel) continue;
    const srcAbs = path.join(SD_DIR, srcRel);
    if (!fs.existsSync(srcAbs)) continue;
    const rawStat = fs.statSync(srcAbs);

    if (rawStat.size <= CHUNK_THRESHOLD_BYTES) {
      delete s[metaField];
      delete s[metaBytesField];
      delete s[chunksField];
      continue;
    }

    const src = JSON.parse(fs.readFileSync(srcAbs, "utf8"));
    const metaObj = kind === "kb" ? buildKbMeta(src) : buildQMeta(src);
    const metaJson = JSON.stringify(metaObj);
    const metaHash = sha8(metaJson);
    const metaFile = `${s.id}.${kind}.meta.${metaHash}.json`;
    fs.writeFileSync(path.join(CHUNKS_DIR, metaFile), metaJson);
    keepFiles.add(metaFile);

    const shardJsons = kind === "kb"
      ? shardArrayByBytes(src.kb || [], TARGET_SHARD_BYTES, (arr, idx) => ({ schema: 2, id: s.id, kind: "kb", part: idx, kb: arr }))
      : shardArrayByBytes(src.q || [], TARGET_SHARD_BYTES, (arr, idx) => ({ schema: 2, id: s.id, kind: "q", part: idx, q: arr }));

    const chunkRefs = [];
    for (let i = 0; i < shardJsons.length; i++) {
      const sj = shardJsons[i];
      const sh = sha8(sj);
      const fname = `${s.id}.${kind}.p${String(i).padStart(2, "0")}.${sh}.json`;
      fs.writeFileSync(path.join(CHUNKS_DIR, fname), sj);
      keepFiles.add(fname);
      chunkRefs.push({ p: `data/search/chunks/${fname}`, b: utf8Len(sj) });
    }

    s[metaField] = `data/search/chunks/${metaFile}`;
    s[metaBytesField] = utf8Len(metaJson);
    s[chunksField] = chunkRefs;

    totalMono += rawStat.size;
    totalMeta += utf8Len(metaJson);
    shardCountTotal += chunkRefs.length;
    chunkedSubjects++;
    console.log(
      `[chunk] ${s.id}.${kind}: ${(rawStat.size / 1024).toFixed(1)}KB -> meta ${(utf8Len(metaJson) / 1024).toFixed(1)}KB (${((1 - utf8Len(metaJson) / rawStat.size) * 100).toFixed(1)}% smaller) + ${chunkRefs.length} shards`
    );
  }
}

// 清理不再引用的旧分片
for (const entry of fs.readdirSync(CHUNKS_DIR)) {
  if (!keepFiles.has(entry)) {
    fs.rmSync(path.join(CHUNKS_DIR, entry), { force: true });
  }
}

// 回写 data/subjects/index.json 与 studydesk/index.html 内联启动清单
const outManifest = JSON.stringify(manifest);
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));

const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
const startMark = "<!-- sd-boot-manifest:start -->";
const endMark = "<!-- sd-boot-manifest:end -->";
const a = html.indexOf(startMark);
const b = html.indexOf(endMark);
if (a < 0 || b < 0 || b <= a) throw new Error("未找到 studydesk/index.html 中的 sd-boot-manifest 标记");
const nextBlock = `${startMark}\n<script id="sd-boot-manifest" type="application/json">${outManifest}</script>\n${endMark}`;
fs.writeFileSync(INDEX_HTML_PATH, html.slice(0, a) + nextBlock + html.slice(b + endMark.length));

console.log(
  `[chunk] DONE: ${chunkedSubjects} indexes sharded -> ${shardCountTotal} shards | Tier1 meta ${(totalMeta / 1024).toFixed(1)}KB vs monolith ${(totalMono / 1024).toFixed(1)}KB (-${((1 - totalMeta / totalMono) * 100).toFixed(1)}%)`
);
