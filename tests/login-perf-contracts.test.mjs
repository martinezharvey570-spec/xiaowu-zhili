import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import worker from "../backend/workers.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const JWT_SECRET = "login-perf-secret-0123456789abcdef";

function b64u(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function makeUserWithPassword(id, username, password, role = "student") {
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(password, salt, 100000, 32, "sha256");
  return {
    id,
    username,
    display_name: "测试同学",
    role,
    created_at: "2026-09-01",
    password_salt: salt.toString("hex"),
    password_hash: b64u(hash)
  };
}

function createTrackingDb({ users = [], notices = [], taskRows = [] } = {}) {
  const queries = [];
  const syncWrites = [];
  const execFirst = (sql, args) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.includes("FROM schema_meta")) return { value: "999" };
    if (s.includes("FROM users WHERE username=?")) return users.find(u => u.username === args[0]) || null;
    if (s.includes("FROM users WHERE id=?")) return users.find(u => Number(u.id) === Number(args[0])) || null;
    if (s.includes("FROM user_schedules WHERE user_id")) return null;
    if (s.includes("FROM notices") && s.includes("COUNT(*)")) return { c: notices.length };
    if (s.includes("INTO rate_limits")) {
      syncWrites.push({ sql: s, args });
      return { count: 1 };
    }
    return null;
  };
  const execAll = (sql) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.includes("FROM notices")) return { results: notices };
    if (s.includes("FROM tasks WHERE user_id=?")) return { results: taskRows };
    if (s.includes("FROM user_schedules WHERE user_id")) return { results: [] };
    return { results: [] };
  };
  const mkStmt = (sql, args = []) => ({
    sql,
    args,
    bind(...b) { return mkStmt(sql, b); },
    async first() {
      queries.push(sql.replace(/\s+/g, " ").trim());
      return execFirst(sql, args);
    },
    async all() {
      queries.push(sql.replace(/\s+/g, " ").trim());
      return execAll(sql);
    },
    async run() {
      const s = sql.replace(/\s+/g, " ").trim();
      queries.push(s);
      syncWrites.push({ sql: s, args });
      return { meta: { changes: 1, last_row_id: 99 } };
    }
  });
  return {
    queries,
    syncWrites,
    prepare(sql) { return mkStmt(sql); },
    async batch(stmts) {
      return stmts.map(st => {
        const s = st.sql.replace(/\s+/g, " ").trim();
        queries.push(s);
        if (s.includes("FROM tasks WHERE user_id=?")) return { results: taskRows };
        if (s.includes("FROM notices") && s.includes("COUNT(*)")) return { results: [{ c: notices.length }] };
        if (s.includes("FROM notices")) return { results: notices };
        return { results: [] };
      });
    }
  };
}

test("POST /api/auth/login warms AUTH_USER_CACHE and avoids sync rate_limits D1 write on first attempt", async () => {
  const user = makeUserWithPassword(901, "perf_stu", "SafePass123!");
  const db = createTrackingDb({
    users: [user],
    notices: [{ id: 1, title: "选课提醒", category: "教务", audience: "全体学生", deadline: "", publisher_id: 1, created_at: "2026-10-01", body: "请确认选课", publisher: "教务处" }],
    taskRows: [{ status: "pending", c: 3 }, { status: "completed", c: 2 }]
  });
  const bgJobs = [];
  const ctx = { waitUntil(p) { bgJobs.push(p); } };
  const env = { DB: db, JWT_SECRET, SCHEMA_MIGRATED: "1" };

  const loginRes = await worker.fetch(new Request("https://api.example/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.10" },
    body: JSON.stringify({ username: "perf_stu", password: "SafePass123!" })
  }), env, ctx);
  assert.equal(loginRes.status, 200);
  const loginJson = await loginRes.json();
  assert.ok(loginJson.token);
  assert.equal(loginJson.home.stats.pendingTasks, 3);
  assert.equal(loginJson.home.stats.doneTasks, 2);

  // First normal login must use memory fast-path and offload rate_limits write to waitUntil (no blocking RETURNING count RPC)
  const blockingRlQueries = db.queries.filter(q => q.includes("INTO rate_limits") && q.includes("RETURNING count"));
  assert.equal(blockingRlQueries.length, 0, "first login must not block on synchronous D1 RETURNING count rate-limit check");
  assert.ok(bgJobs.length >= 1, "first login should record D1 rate_limits asynchronously via ctx.waitUntil");

  // Task stats query must use covering index GROUP BY without ORDER BY CASE WHEN temp sort
  const taskQueries = db.queries.filter(q => q.includes("FROM tasks WHERE user_id=?"));
  assert.ok(taskQueries.length > 0);
  assert.ok(!taskQueries.some(q => q.includes("ORDER BY CASE WHEN")), "home stats must avoid temp B-tree CASE WHEN sort");

  // Immediate /api/me must hit warmed AUTH_USER_CACHE (0 SELECT ... FROM users WHERE id=?)
  const qBeforeMe = db.queries.length;
  const meRes = await worker.fetch(new Request("https://api.example/api/me", {
    headers: { Authorization: `Bearer ${loginJson.token}` }
  }), env, ctx);
  assert.equal(meRes.status, 200);
  const meUserLookups = db.queries.slice(qBeforeMe).filter(q => q.includes("FROM users WHERE id=?"));
  assert.equal(meUserLookups.length, 0, "follow-up /api/me must reuse AUTH_USER_CACHE warmed during login");

  // Follow-up /api/sync/home with matching ETag returns 304 zero-body while staying fresh when DB changes
  assert.ok(loginJson.home.etag && loginJson.home.etag.length > 2);
  const home2 = await worker.fetch(new Request("https://api.example/api/sync/home", {
    method: "POST",
    headers: { Authorization: `Bearer ${loginJson.token}`, "If-None-Match": loginJson.home.etag }
  }), env, ctx);
  assert.equal(home2.status, 304, "matching ETag from login home payload must return 304 zero-body");
  assert.equal(await home2.text(), "");

  await Promise.allSettled(bgJobs);

  // Attempt 2 from same IP must escalate synchronously to D1 RETURNING count check
  const qBeforeBurst = db.queries.length;
  const res2 = await worker.fetch(new Request("https://api.example/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.10" },
    body: JSON.stringify({ username: "perf_stu", password: "SafePass123!" })
  }), env, ctx);
  assert.equal(res2.status, 200);
  const burstBlocking = db.queries.slice(qBeforeBurst).filter(q => q.includes("INTO rate_limits") && q.includes("RETURNING count"));
  assert.ok(burstBlocking.length >= 1, "2nd login attempt must escalate to synchronous D1 rate-limit check");
  const idx = JSON.parse(fs.readFileSync(path.join(root, "backend", "knowledge", "engine-index.json"), "utf8"));
  assert.equal(idx.postingsEncoding, "delta36");
  assert.ok(typeof idx.chunksDigest === "string" && idx.chunksDigest.length > 4);
});

test("D1 performance index migration and prebuilt knowledge engine index exist", () => {
  const mig = fs.readFileSync(path.join(root, "backend", "migrations", "0002_perf_indexes.sql"), "utf8");
  assert.match(mig, /idx_tasks_user_status ON tasks\(user_id,\s*status\)/i);
  assert.match(mig, /idx_rate_limits_reset_at ON rate_limits\(reset_at\)/i);

  const idxPath = path.join(root, "backend", "knowledge", "engine-index.json");
  const idxGzPath = path.join(root, "backend", "knowledge", "engine-index.json.gz");
  assert.ok(fs.existsSync(idxPath), "engine-index.json must be prebuilt");
  assert.ok(fs.existsSync(idxGzPath), "engine-index.json.gz must be prebuilt");
  const idx = JSON.parse(fs.readFileSync(idxPath, "utf8"));
  assert.equal(idx.version, "hybrid-rag-v6-fusion");
  assert.ok(idx.chunkCount >= 100);
  assert.ok(idx.postings && Object.keys(idx.postings).length > 500);
  assert.ok(typeof idx.bloomB64 === "string" && idx.bloomB64.length > 100);
  const rawGz = zlib.gunzipSync(fs.readFileSync(idxGzPath)).toString("utf8");
  assert.equal(rawGz.length, fs.readFileSync(idxPath, "utf8").length);
});
