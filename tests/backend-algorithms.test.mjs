import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import worker from "../backend/workers.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workersSrc = fs.readFileSync(path.join(root, "backend", "workers.js"), "utf8");

function extractTopLevelFn(name) {
  const start = workersSrc.indexOf("function " + name + "(");
  assert.ok(start >= 0, `missing function ${name}`);
  const open = workersSrc.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < workersSrc.length; i++) {
    if (workersSrc[i] === "{") depth++;
    else if (workersSrc[i] === "}") {
      depth--;
      if (depth === 0) return workersSrc.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced braces in ${name}`);
}

// Extract self-contained math & AI algorithm primitives cleanly for direct property testing
const algoBundle = new Function(`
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
  const SEMANTIC_QA_CACHE = new Map();
  const SEMANTIC_LSH_BUCKETS = new Map();
  const SEMANTIC_CACHE_MAX = 8;
  const SEMANTIC_CACHE_TTL_MS = 600000;
  const SEMANTIC_COSINE_THRESHOLD = 0.85;
  const MODEL_HEALTH = new Map();
  const BANDIT_STATS = new Map();
  const CB_FAIL_THRESHOLD = 3;
  const CB_COOLDOWN_MS = 25000;
  const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
  ${extractTopLevelFn("hashText")}
  ${extractTopLevelFn("cleanKnowledgeLine")}
  ${extractTopLevelFn("chunkScore")}
  ${extractTopLevelFn("shannonEntropy")}
  ${extractTopLevelFn("estimateTokens")}
  ${extractTopLevelFn("fnv1a32")}
  ${extractTopLevelFn("extractShingleMap")}
  ${extractTopLevelFn("computeSimHash64FromMap")}
  ${extractTopLevelFn("computeSimHash64")}
  ${extractTopLevelFn("popcount32")}
  ${extractTopLevelFn("simHashSimilarity")}
  ${extractTopLevelFn("simHashBands")}
  ${extractTopLevelFn("createBloomFilter")}
  ${extractTopLevelFn("bloomAdd")}
  ${extractTopLevelFn("bloomMayContain")}
  ${extractTopLevelFn("computeMinHash16FromMap")}
  ${extractTopLevelFn("computeMinHash16")}
  ${extractTopLevelFn("minHashJaccard")}
  ${extractTopLevelFn("bigramCosine")}
  ${extractTopLevelFn("dedupByMinHash")}
  ${extractTopLevelFn("evictRateLimitMap")}
  ${extractTopLevelFn("checkRateLimit")}
  ${extractTopLevelFn("removeSemanticCacheEntry")}
  ${extractTopLevelFn("canonicalPolicyQuery")}
  ${extractTopLevelFn("semanticPopCacheKey")}
  ${extractTopLevelFn("semanticCacheLookup")}
  ${extractTopLevelFn("semanticCacheStore")}
  ${extractTopLevelFn("getOrInitModelHealth")}
  ${extractTopLevelFn("isModelCircuitOpen")}
  ${extractTopLevelFn("recordModelOutcome")}
  ${extractTopLevelFn("jitteredBackoffMs")}
  ${extractTopLevelFn("recordBanditReward")}
  ${extractTopLevelFn("getBanditRiskAdjustment")}
  ${extractTopLevelFn("getModelHealthSnapshot")}
  ${extractTopLevelFn("trimBlocksByBudget")}
  return {
    chunkScore, shannonEntropy, estimateTokens,
    canonicalPolicyQuery, semanticPopCacheKey,
    computeSimHash64, simHashSimilarity, simHashBands,
    createBloomFilter, bloomAdd, bloomMayContain,
    computeMinHash16, minHashJaccard, bigramCosine, dedupByMinHash,
    checkRateLimit,
    semanticCacheLookup, semanticCacheStore, SEMANTIC_QA_CACHE,
    isModelCircuitOpen, recordModelOutcome, jitteredBackoffMs,
    recordBanditReward, getBanditRiskAdjustment, getModelHealthSnapshot,
    trimBlocksByBudget
  };
`)();

const JWT_SECRET = "algo-test-secret-0123456789abcdef";
function b64u(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function makeJwt(sub, passwordHash, role = "student") {
  const header = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64u(JSON.stringify({
    sub, role, pv: String(passwordHash || "").slice(0, 12), exp: Math.floor(Date.now() / 1000) + 3600
  }));
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${payload}`).digest();
  return `${header}.${payload}.${b64u(sig)}`;
}
function createMockDb(users = []) {
  return {
    prepare(sql) {
      const mk = (args = []) => ({
        bind(...b) { return mk(b); },
        async first() {
          if (sql.includes("FROM schema_meta")) return { value: "999" };
          if (sql.includes("FROM users WHERE id=?")) return users.find(u => Number(u.id) === Number(args[0])) || null;
          return null;
        },
        async all() { return { results: [] }; },
        async run() { return { meta: { changes: 1, last_row_id: 1 } }; }
      });
      return mk();
    }
  };
}
function createMockR2(objects) {
  return {
    async get(key) {
      if (!(key in objects)) return null;
      const text = typeof objects[key] === "string" ? objects[key] : JSON.stringify(objects[key]);
      return { key, async text() { return text; }, async json() { return JSON.parse(text); } };
    }
  };
}

test("Shannon entropy penalizes repetitive boilerplate in chunkScore", () => {
  const rich = "第一条 本科生课程考核分为考试与考查两种。因病申请缓考须于考前登录教务系统提交二甲以上医院诊断证明，经学院主管副院长与教务处审批通过后生效，缓考成绩按实际分数记载，不得以零分计入。".repeat(3);
  const noisy = "表格重复占位内容A".repeat(40);
  assert.ok(algoBundle.shannonEntropy(rich) > algoBundle.shannonEntropy(noisy));
  assert.ok(algoBundle.chunkScore(rich, "考试管理规定") > algoBundle.chunkScore(noisy, "附表"));
});

test("Bloom filter has zero false negatives and rejects unseen tokens", () => {
  const bf = algoBundle.createBloomFilter(4096, 4);
  const words = ["缓考", "补考", "学士学位", "奖学金", "转专业", "论文查重", "学籍预警", "体测免测"];
  for (const w of words) algoBundle.bloomAdd(bf, w);
  for (const w of words) assert.equal(algoBundle.bloomMayContain(bf, w), true, w);
  let rejected = 0;
  for (let i = 0; i < 100; i++) {
    if (!algoBundle.bloomMayContain(bf, `未登录词_${i}_${i * 17}`)) rejected++;
  }
  assert.ok(rejected >= 95, `expected >=95% negative rejection, got ${rejected}`);
});

test("SimHash64 and MinHash16 detect near-duplicate policy clauses", () => {
  const a = "本科生因病申请缓考必须在考试前提交二甲以上医院诊断证明并经教务处审批通过";
  const b = "本科生因病申请缓考须在考试前提交二甲以上医院诊断证明，并经教务处审批通过。";
  const c = "学生公寓严禁使用大功率违章电器，例如电吹风和小太阳，违者按规定处分。";
  assert.ok(algoBundle.simHashSimilarity(algoBundle.computeSimHash64(a), algoBundle.computeSimHash64(b)) >= 0.8);
  assert.ok(algoBundle.simHashSimilarity(algoBundle.computeSimHash64(a), algoBundle.computeSimHash64(c)) < 0.78);
  const deduped = algoBundle.dedupByMinHash([{ t: a }, { t: b }, { t: c }], x => x.t, 0.75);
  assert.equal(deduped.length, 2, "near-duplicate clause should be collapsed");
});

test("Token Bucket rate limiter enforces burst capacity and returns 429", () => {
  const m = new Map();
  algoBundle.checkRateLimit(m, "1.2.3.4", 3, 60000, "too fast");
  algoBundle.checkRateLimit(m, "1.2.3.4", 3, 60000, "too fast");
  algoBundle.checkRateLimit(m, "1.2.3.4", 3, 60000, "too fast");
  assert.throws(() => algoBundle.checkRateLimit(m, "1.2.3.4", 3, 60000, "too fast"), e => e.status === 429);
});

test("Semantic QA cache hits paraphrases within same scope and isolates scopes", () => {
  algoBundle.SEMANTIC_QA_CACHE.clear();
  const q1 = "缓考申请需要提交什么材料以及去哪里办理";
  const q2 = "缓考申请需要提交什么材料及去哪里办理？";
  algoBundle.semanticCacheStore(q1, "xawl|policy|std|flash|doc1", { answer: "提交诊断证明与缓考申请表。", confidence: "high" });
  const hit = algoBundle.semanticCacheLookup(q2, "xawl|policy|std|flash|doc1");
  assert.ok(hit && hit.answer.includes("诊断证明"));
  assert.ok(hit.similarity >= 0.85);
  const isolated = algoBundle.semanticCacheLookup(q2, "other_school|policy|std|flash|doc1");
  assert.equal(isolated, null, "must isolate cache entries across schools/scopes");
});

test("Circuit breaker opens on consecutive failures, half-opens after cooldown, and recovers", () => {
  const model = "cb-test-model";
  const t0 = 1000000;
  algoBundle.recordModelOutcome(model, false, 5000, t0);
  algoBundle.recordModelOutcome(model, false, 5200, t0 + 100);
  assert.equal(algoBundle.isModelCircuitOpen(model, t0 + 200), false);
  algoBundle.recordModelOutcome(model, false, 5400, t0 + 300);
  assert.equal(algoBundle.isModelCircuitOpen(model, t0 + 400), true);
  assert.equal(algoBundle.isModelCircuitOpen(model, t0 + 300 + 26000), false, "should transition to HALF_OPEN after cooldown");
  algoBundle.recordModelOutcome(model, true, 1200, t0 + 27000);
  assert.equal(algoBundle.getModelHealthSnapshot()[model].state, "CLOSED");
  const j = algoBundle.jitteredBackoffMs(1, 140, 650);
  assert.ok(j >= 0 && j <= 280);
});

test("Bounded UCB1 bandit risk adjustment stays within [-6, +6]", () => {
  for (let i = 0; i < 6; i++) algoBundle.recordBanditReward("policy_strict", "tier2_flash_think", 0.35);
  const hi = algoBundle.getBanditRiskAdjustment("policy_strict", "tier2_flash_think");
  assert.ok(hi >= 0 && hi <= 6);
  for (let i = 0; i < 6; i++) algoBundle.recordBanditReward("casual_chat", "tier2_flash_think", 0.98);
  const lo = algoBundle.getBanditRiskAdjustment("casual_chat", "tier2_flash_think");
  assert.ok(lo <= 0 && lo >= -6);
});

test("Knapsack trimBlocksByBudget trims low-density blocks at sentence boundaries", () => {
  const out = algoBundle.trimBlocksByBudget([
    { key: "core", text: "核心红线：考试作弊取消该门成绩并给予记过处分。", trimmable: false, trimPriority: 5, minKeep: 10 },
    { key: "bg", text: "无关寒暄背景。".repeat(30) + "最后一句背景补充。", trimmable: true, trimPriority: 1, minKeep: 16 }
  ], 100, "考试作弊处分");
  assert.ok(out.includes("核心红线：考试作弊"));
  assert.ok(out.includes("价值密度背包策略"));
  assert.ok(out.length < 220);
});

test("Hybrid RAG v6 debug, MinHash dedup search, Save-Data paging, and /api/health telemetry work end-to-end", async () => {
  const chunks = JSON.parse(fs.readFileSync(path.join(root, "backend", "knowledge", "chunks.json"), "utf8"));
  const user = { id: 303, username: "algo_u", display_name: "李同学", role: "student", created_at: "2026-09-01", password_hash: "algohash123456" };
  const env = { DB: createMockDb([user]), KNOWLEDGE_R2: createMockR2({ "knowledge/chunks.json": chunks }), JWT_SECRET, SCHEMA_MIGRATED: "1" };
  const tok = makeJwt(user.id, user.password_hash, "student");
  const ctx = { waitUntil() {} };

  const healthRes = await worker.fetch(new Request("https://api.example/api/health"), env, ctx);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.knowledge_search_version, "hybrid-rag-v6-fusion");
  assert.ok(health.algo_features.includes("bm25plus-dirichlet-cosine-rrf"));
  assert.ok(health.bloom_bits >= 8192);
  assert.ok(health.avg_chunk_entropy > 3);

  const dbgRes = await worker.fetch(new Request("https://api.example/api/ai/retrieve-debug", {
    method: "POST",
    headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
    body: JSON.stringify({ question: "因病申请缓考需要什么材料和审批流程？" })
  }), env, ctx);
  assert.equal(dbgRes.status, 200);
  const dbg = await dbgRes.json();
  assert.equal(dbg.retrieval.version, "hybrid-rag-v6-fusion");
  assert.ok(dbg.retrieval.hits.length > 0);
  assert.ok(Number.isFinite(dbg.retrieval.confidence_score));
  assert.ok(Number.isFinite(dbg.retrieval.evidence_entropy));
  assert.ok(dbg.retrieval.hits[0].channels && dbg.retrieval.hits[0].channels.dirichlet_rank >= 1);
  assert.ok(dbg.retrieval.hits[0].channels.cosine_rank >= 1);
  assert.ok(dbg.retrieval.hits[0].title.includes("考试"));

  const sdRes = await worker.fetch(new Request("https://api.example/api/knowledge", {
    headers: { Authorization: `Bearer ${tok}`, "Save-Data": "on" }
  }), env, ctx);
  assert.equal(sdRes.status, 200);
  const sdData = await sdRes.json();
  assert.equal(sdData.limit, 12, "Save-Data header should adapt default page limit to 12");
  assert.equal(sdData.docs.length, 12);

  const qRes = await worker.fetch(new Request("https://api.example/api/knowledge?q=" + encodeURIComponent("缓考"), {
    headers: { Authorization: `Bearer ${tok}` }
  }), env, ctx);
  assert.equal(qRes.status, 200);
  const qData = await qRes.json();
  assert.equal(qData.search_version, "hybrid-rag-v6-fusion");
  assert.ok(qData.matched_chunks.length > 0);
  assert.ok(Number.isFinite(qData.confidence_score));

  // Regression: Q1 paraphrase must NOT rank overseas-exchange scholarship docs ahead/into top-4 via MMR penalty
  const dbgQ1Res = await worker.fetch(new Request("https://api.example/api/ai/retrieve-debug", {
    method: "POST",
    headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
    body: JSON.stringify({ question: "缓考申请需要提交什么材料以及去哪里办理" })
  }), env, ctx);
  const dbgQ1 = await dbgQ1Res.json();
  assert.ok(dbgQ1.retrieval.hits[0].title.includes("考试管理规定"));
  assert.ok(!dbgQ1.retrieval.hits.slice(0, 4).some(h => h.title.includes("境外交流")), "MMR must not promote irrelevant cross-topic doc into top-4");

  // Regression: canonicalPolicyQuery merges 以及/及 and trailing punctuation
  assert.equal(
    algoBundle.canonicalPolicyQuery("缓考申请需要提交什么材料以及去哪里办理"),
    algoBundle.canonicalPolicyQuery("缓考申请需要提交什么材料及去哪里办理？")
  );
  assert.equal(
    algoBundle.semanticPopCacheKey("xawl|policy|std|flash|考试管理规定", "缓考申请需要提交什么材料以及去哪里办理"),
    algoBundle.semanticPopCacheKey("xawl|policy|std|flash|考试管理规定", "缓考申请需要提交什么材料及去哪里办理？")
  );
});

test("SSE filter preserves finish_reason and looksDone flags mid-sentence truncation", () => {
  const fnLooks = new Function(`
    const ANSWER_TAIL_OK = /[。！？…」』”"'）)\\]】》!?.~～]$/;
    const ANSWER_TAIL_BAD = /[，、,;；:：·（(\\[【《〈“"'\\-—]$/;
    const ANSWER_TAIL_CUT = /[的该和与或及以于并且是在对为把被从此等而但就都也还很更最不没无]$/;
    ${extractTopLevelFn("looksDone")}
    return looksDone;
  `)();
  assert.equal(fnLooks("核心结论 缓考不是“考完再补个手续”，而是考试前就要办完审批。材料齐、"), false);
  assert.equal(fnLooks("核心结论：考试前提交病历与申请表并完成审批。"), true);

  const fStart = workersSrc.indexOf("function createStreamingFenceFilter(");
  const fEnd = workersSrc.indexOf("// 100% 静态固定前缀", fStart);
  assert.ok(fStart >= 0 && fEnd > fStart, "missing streaming filter block");
  const mkFilter = new Function(`
    const sseFrame = obj => "data: " + JSON.stringify(obj) + "\\n\\n";
    const stripUnauthorizedActions = s => s;
    ${workersSrc.slice(fStart, fEnd)}
    return () => createSseChunkFilter(createStreamingFenceFilter({ stripActions: true }));
  `)();
  const f = mkFilter();
  const out = f.push('data: {"choices":[{"delta":{"content":"<!"},"finish_reason":"stop"}]}\n\n');
  assert.ok(out.includes('"finish_reason":"stop"'), "finish_reason must not be dropped when delta.content is buffered");
});
