import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import worker from "../backend/workers.js";

const JWT_SECRET = "test-secret-0123456789abcdef0123456789";

function b64u(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function makeJwt(sub, passwordHash, role = "student") {
  const header = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64u(JSON.stringify({
    sub,
    role,
    pv: String(passwordHash || "").slice(0, 12),
    exp: Math.floor(Date.now() / 1000) + 3600
  }));
  const msg = `${header}.${payload}`;
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(msg).digest();
  return `${msg}.${b64u(sig)}`;
}

function createMockDb({ users = [], notices = [], taskRows = [], scheduleRow = null, statsRow = null } = {}) {
  const writes = [];
  const execFirst = (sql, args) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.includes("FROM schema_meta")) return { value: "999" };
    if (s.includes("FROM users WHERE id=?")) return users.find(u => Number(u.id) === Number(args[0])) || null;
    if (s.includes("FROM custom_knowledge_docs")) return null;
    if (s.includes("FROM user_schedules WHERE user_id")) return scheduleRow;
    if (s.includes("AS user_count") && s.includes("AS notice_count")) {
      return statsRow || { user_count: 5, student_count: 4, notice_count: 3, task_count: 10, completed_count: 6, pending_count: 4 };
    }
    if (s.includes("FROM study_sync")) return null;
    return null;
  };
  const execAll = (sql, args) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.includes("FROM custom_knowledge_docs")) return { results: [] };
    if (s.includes("FROM notices")) return { results: notices };
    if (s.includes("FROM tasks WHERE user_id=?")) return { results: taskRows };
    if (s.includes("FROM user_schedules WHERE user_id")) return { results: scheduleRow ? [scheduleRow] : [] };
    return { results: [] };
  };
  const mkStmt = (sql, args = []) => ({
    sql,
    args,
    bind(...b) { return mkStmt(sql, b); },
    async first() { return execFirst(sql, args); },
    async all() { return execAll(sql, args); },
    async run() {
      writes.push({ sql, args });
      return { meta: { changes: 1, last_row_id: 1 } };
    }
  });
  return {
    writes,
    prepare(sql) { return mkStmt(sql); },
    async batch(stmts) {
      return stmts.map(st => {
        const s = st.sql.replace(/\s+/g, " ").trim();
        if (s.includes("FROM tasks WHERE user_id=?")) return { results: taskRows };
        if (s.includes("FROM user_schedules WHERE user_id")) return { results: scheduleRow ? [scheduleRow] : [] };
        if (s.includes("FROM notices")) return { results: notices };
        return { results: [] };
      });
    }
  };
}

function createMockR2(objects) {
  const reads = [];
  return {
    reads,
    async get(key) {
      reads.push(key);
      if (!(key in objects)) return null;
      const val = objects[key];
      const text = typeof val === "string" ? val : JSON.stringify(val);
      return {
        key,
        async text() { return text; },
        async json() { return JSON.parse(text); },
        async arrayBuffer() { return new TextEncoder().encode(text).buffer; }
      };
    }
  };
}

const makeCtx = () => ({ waitUntil() {} });

test("GET /api/status succeeds without DB or R2", async () => {
  const res = await worker.fetch(new Request("https://api.example/api/status"), {}, makeCtx());
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.database_configured, false);
});

test("GET /api/study/sync rejects unauthenticated request before any D1 write", async () => {
  const db = createMockDb();
  const env = { DB: db, JWT_SECRET, SCHEMA_MIGRATED: "1" };
  const res = await worker.fetch(new Request("https://api.example/api/study/sync", { method: "GET" }), env, makeCtx());
  assert.equal(res.status, 401);
  assert.equal(db.writes.length, 0, "unauthenticated request must not trigger D1 rate-limit write");
});

test("POST /api/sync/home emits ETag and honors If-None-Match 304", async () => {
  const user = { id: 101, username: "stu1", display_name: "张同学", role: "student", created_at: "2026-09-01", password_hash: "abcdef123456hash" };
  const db = createMockDb({
    users: [user],
    notices: [{ id: 1, title: "选课通知", category: "教务", audience: "全体学生", deadline: "2026-10-10", publisher_id: 1, created_at: "2026-10-01", body: "请于本周内完成选课确认。", publisher: "教务处" }],
    taskRows: [{ status: "pending", c: 2 }, { status: "completed", c: 5 }],
    scheduleRow: { start_date: "2026-08-31", total_weeks: 18, courses_json: "[]", updated_at: "2026-10-01T00:00:00Z" }
  });
  const env = { DB: db, JWT_SECRET, SCHEMA_MIGRATED: "1" };
  const tok = makeJwt(user.id, user.password_hash, user.role);

  const r1 = await worker.fetch(new Request("https://api.example/api/sync/home", {
    method: "POST",
    headers: { Authorization: `Bearer ${tok}` }
  }), env, makeCtx());
  assert.equal(r1.status, 200);
  const etag = r1.headers.get("ETag");
  assert.ok(etag && etag.length > 2, "response must include ETag");
  const j1 = await r1.json();
  assert.equal(j1.etag, etag);
  assert.equal(j1.stats.pendingTasks, 2);
  assert.equal(j1.stats.doneTasks, 5);

  const r2 = await worker.fetch(new Request("https://api.example/api/sync/home", {
    method: "POST",
    headers: { Authorization: `Bearer ${tok}`, "If-None-Match": etag }
  }), env, makeCtx());
  assert.equal(r2.status, 304);
  assert.equal(await r2.text(), "");
});

test("home validation reflects visible content, including equal-length edits", async () => {
  const user = { id: 112, username: "student", display_name: "同学", role: "student", password_hash: "hash-112" };
  const note = { id: 7, title: "选课通知", body: "明天开始", category: "教务", deadline: "2026-10-01", created_at: "2026-09-20" };
  const db = createMockDb({ users: [user], notices: [note] });
  const env = { DB: db, JWT_SECRET, SCHEMA_MIGRATED: "1" };
  const auth = "Bearer " + makeJwt(user.id, user.password_hash);
  const fetchHome = tag => worker.fetch(new Request("https://api.example/api/sync/home", {
    method: "POST", headers: { Authorization: auth, "If-None-Match": tag }
  }), env, makeCtx());
  const initial = await fetchHome("");
  const tag = initial.headers.get("ETag");
  assert.ok(tag);
  for (const [key, next] of Object.entries({ title:"考试通知", body:"今天开始", category:"考试", deadline:"2026-10-02" })) {
    const original = note[key];
    note[key] = next;
    const changed = await fetchHome(tag);
    assert.equal(changed.status, 200, key);
    assert.equal((await changed.json()).recentNotices[0][key], next);
    assert.equal((await fetchHome(changed.headers.get("ETag"))).status, 304);
    note[key] = original;
  }
});

test("GET /api/stats reads knowledge/manifest.json without loading chunks.json", async () => {
  const admin = { id: 1, username: "admin", display_name: "管理员", role: "admin", created_at: "2026-09-01", password_hash: "adminhash123456" };
  const db = createMockDb({ users: [admin] });
  const r2 = createMockR2({
    "knowledge/manifest.json": { docCount: 117, chunkCount: 950, bytes: 100000, gzBytes: 30000 }
  });
  const env = { DB: db, KNOWLEDGE_R2: r2, JWT_SECRET, SCHEMA_MIGRATED: "1" };
  const tok = makeJwt(admin.id, admin.password_hash, "admin");

  const res = await worker.fetch(new Request("https://api.example/api/stats", {
    method: "GET",
    headers: { Authorization: `Bearer ${tok}` }
  }), env, makeCtx());
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.knowledge_files, 117);
  assert.equal(data.knowledge_chunks, 950);
  assert.ok(r2.reads.includes("knowledge/manifest.json"));
  assert.ok(!r2.reads.includes("knowledge/chunks.json"), "stats must not force chunks.json load");
  assert.ok(!r2.reads.includes("knowledge/chunks.json.gz"), "stats must not force chunks.json.gz load");
});

test("GET /api/knowledge paginates slim docs and returns dept_counts", async () => {
  const user = { id: 202, username: "stu2", display_name: "王同学", role: "student", created_at: "2026-09-01", password_hash: "pw222222222222" };
  const db = createMockDb({ users: [user] });
  const r2 = createMockR2({
    "knowledge/chunks.json": [
      { name: "docA-1", docTitle: "制度A", dept: "教务处", category: "学籍", date: "2026-01-01", url: "", content: "第一条 测试正文A" },
      { name: "docB-1", docTitle: "制度B", dept: "教务处", category: "考试", date: "2026-01-02", url: "", content: "第一条 测试正文B" },
      { name: "docC-1", docTitle: "制度C", dept: "学生工作部", category: "资助", date: "2026-01-03", url: "", content: "第一条 测试正文C" }
    ]
  });
  const env = { DB: db, KNOWLEDGE_R2: r2, JWT_SECRET, SCHEMA_MIGRATED: "1" };
  const tok = makeJwt(user.id, user.password_hash, "student");

  const res = await worker.fetch(new Request("https://api.example/api/knowledge?offset=0&limit=2", {
    method: "GET",
    headers: { Authorization: `Bearer ${tok}` }
  }), env, makeCtx());
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.docs.length, 2);
  assert.equal(data.has_more, true);
  assert.equal(data.total_filtered, 3);
  assert.equal(data.dept_counts["教务处"], 2);
  assert.equal(data.dept_counts["学生工作部"], 1);
  assert.equal("content" in data.docs[0], false, "list response must strip full content");
});
