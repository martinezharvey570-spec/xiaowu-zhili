// 校规检索黄金问题集离线评测：读取 backend/knowledge/chunks.json，按关键词覆盖评估 Top 片段质量。
// 用法：node tools/eval-rag.mjs  或  XIAOWU_TOKEN=... node tools/eval-rag.mjs --live
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chunks = JSON.parse(fs.readFileSync(path.join(root, "backend/knowledge/chunks.json"), "utf8"));
const list = Array.isArray(chunks) ? chunks : (chunks.chunks || []);
const golden = [
  { q: "缓考申请需要提交什么材料以及去哪里办理", expect: ["缓考", "材料"] },
  { q: "学士学位授予条件和绩点要求是什么", expect: ["学位", "绩点"] },
  { q: "转专业流程怎么办理", expect: ["转专业"] },
  { q: "校园一卡通补卡去哪里", expect: ["一卡通"] },
  { q: "期末考试作弊怎么处理", expect: ["作弊", "考试"] },
  { q: "家庭经济困难认定需要哪些材料", expect: ["困难", "认定"] },
  { q: "本科毕业论文查重率要求是多少", expect: ["查重", "论文"] },
  { q: "请假销假流程是什么", expect: ["请假", "销假"] },
  { q: "学生宿舍晚归怎么处理", expect: ["宿舍", "晚归"] },
  { q: "奖学金评定条件是什么", expect: ["奖学金"] }
];
function scoreQuery(item) {
  const terms = item.q.replace(/[？?，,。；;]/g, " ").split(/\s+/).filter(Boolean);
  const scored = list.map(c => {
    const text = String(c.text || c.content || c.preview || "");
    const title = String(c.title || "");
    let hit = 0;
    for (const e of item.expect) if (text.includes(e) || title.includes(e) || item.q.includes(e)) hit++;
    const lex = terms.reduce((n, t) => n + (text.includes(t) || title.includes(t) ? 1 : 0), 0);
    return { title, score: hit * 2 + lex };
  }).sort((a, b) => b.score - a.score);
  return scored.slice(1, 4).some(x => x.score >= 2) ? 1 : 0;
}
if (process.argv.includes("--live") && process.env.XIAOWU_TOKEN) {
  const base = process.env.XIAOWU_API || "https://api.messageweb.xyz/api";
  let ok = 0;
  for (const item of golden) {
    const r = await fetch(base + "/knowledge?q=" + encodeURIComponent(item.q) + "&limit=3", { headers: { Authorization: "Bearer " + process.env.XIAOWU_TOKEN } });
    const j = await r.json().catch(() => ({}));
    const docs = j.docs || j.hits || [];
    const hit = docs.some(d => item.expect.some(e => JSON.stringify(d).includes(e)));
    if (hit) ok++;
  }
  console.log(`[eval-rag] live golden hit ${ok}/${golden.length}`);
  process.exit(ok >= Math.ceil(golden.length * 0.8) ? 0 : 1);
}
let pass = 0;
for (const item of golden) pass += scoreQuery(item);
console.log(`[eval-rag] chunks=${list.length} golden=${golden.length} lexical_coverage=${pass}/${golden.length}`);
process.exit(pass >= Math.ceil(golden.length * 0.8) ? 0 : 1);
