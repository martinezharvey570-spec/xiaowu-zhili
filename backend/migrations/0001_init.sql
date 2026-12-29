-- T2d：D1 初始表结构迁移（与 workers.js ensureSchema 完全一致，全部 IF NOT EXISTS，可重复执行）
-- 应用：wrangler d1 migrations apply DB --local|--remote
-- 首次导入管理员/演示数据：node scripts/seed-initial.mjs … 生成 SQL 后用 wrangler d1 execute --file 执行

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '校园通知',
  audience TEXT NOT NULL DEFAULT '全体学生',
  body TEXT NOT NULL,
  deadline TEXT DEFAULT '',
  publisher_id INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  notice_id INTEGER,
  title TEXT NOT NULL,
  due_date TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON tasks(user_id);

CREATE TABLE IF NOT EXISTS user_schedules (
  user_id INTEGER PRIMARY KEY,
  start_date TEXT NOT NULL DEFAULT '2026-08-31',
  total_weeks INTEGER NOT NULL DEFAULT 18,
  courses_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_notice_id ON tasks(notice_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_user_notice_uniq ON tasks(user_id, notice_id) WHERE notice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notices_created_at ON notices(created_at DESC);

CREATE TABLE IF NOT EXISTS ai_query_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  intent TEXT NOT NULL DEFAULT 'general',
  verbosity TEXT NOT NULL DEFAULT 'standard',
  question_preview TEXT NOT NULL DEFAULT '',
  matched_docs TEXT NOT NULL DEFAULT '',
  confidence TEXT NOT NULL DEFAULT '',
  allow_write INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_logs_created_at ON ai_query_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS custom_knowledge_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  dept TEXT NOT NULL DEFAULT '教务处',
  category TEXT NOT NULL DEFAULT '动态修订',
  doc_no TEXT DEFAULT '',
  date TEXT DEFAULT '',
  url TEXT DEFAULT '',
  content TEXT NOT NULL,
  created_by TEXT DEFAULT '',
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_custom_kb_updated ON custom_knowledge_docs(updated_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT NOT NULL,
  key TEXT NOT NULL,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL,
  PRIMARY KEY (bucket, key)
);

CREATE TABLE IF NOT EXISTS study_sync (
  user_id INTEGER PRIMARY KEY,
  records TEXT NOT NULL DEFAULT '{}',
  rev INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- 迁移版本标记：Worker 在 SCHEMA_MIGRATED=1 时只读取该表做诊断，不再于读请求路径建表/补写演示数据
CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO schema_meta(key, value) VALUES ('version', '1');
