// T2d：生成首次部署的初始数据 SQL（管理员 + 可选演示数据），供 wrangler d1 execute --file 使用。
// 与 workers.js 中 ensureAdmin / seed 的演示数据语义一致（同一 PBKDF2-SHA256 100000 轮参数、同字段）。
// 用法：
//   node scripts/seed-initial.mjs --admin-user admin --admin-password '***' --admin-name '管理员' \
//        [--demo-user demo_student --demo-password demo123456] [--no-demo] > seed.sql
// 输出只含 SQL 到 stdout，不写日志、不回显密码哈希以外的输入；请勿把生成的 seed.sql 提交到仓库。
import { webcrypto as crypto } from "node:crypto";

const args = process.argv.slice(2);
function opt(name, def = "") {
  const i = args.indexOf("--" + name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
}
const hasFlag = name => args.includes("--" + name);

const adminUser = opt("admin-user", process.env.ADMIN_USERNAME || "admin");
const adminPassword = opt("admin-password", process.env.ADMIN_PASSWORD || "");
const adminName = opt("admin-name", process.env.ADMIN_DISPLAY_NAME || "系统管理员");
const demoUser = opt("demo-user", process.env.DEMO_USERNAME || "demo_student");
const demoPassword = opt("demo-password", process.env.DEMO_PASSWORD || "demo123456");
const noDemo = hasFlag("no-demo") || process.env.DEMO_SEED === "0";

if (!adminPassword) {
  console.error("缺少 --admin-password（或 ADMIN_PASSWORD 环境变量）");
  process.exit(1);
}

const enc = new TextEncoder();
function b64u(bytes) {
  const arr = new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
  return {
    salt: [...salt].map(x => x.toString(16).padStart(2, "0")).join(""),
    hash: b64u(bits)
  };
}
const sq = v => "'" + String(v == null ? "" : v).replace(/'/g, "''") + "'";
const isoNow = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

const out = [];
out.push("-- 由 backend/scripts/seed-initial.mjs 生成；执行前请确认迁移 0001_init.sql 已应用。");
out.push("-- 幂等：仅插入不存在的账号/数据；不会修改既有用户密码或既有通知。");
out.push("");

const ap = await hashPassword(adminPassword);
out.push(`-- 管理员账号 (${adminUser})`);
out.push(`INSERT OR IGNORE INTO users(username, display_name, password_salt, password_hash, role, created_at) VALUES (${sq(adminUser)}, ${sq(adminName)}, ${sq(ap.salt)}, ${sq(ap.hash)}, 'admin', ${isoNow});`);
out.push("");

if (!noDemo) {
  const dp = await hashPassword(demoPassword);
  out.push("-- 演示数据（可用 --no-demo 或 DEMO_SEED=0 关闭）");
  out.push(`INSERT OR IGNORE INTO users(username, display_name, password_salt, password_hash, role, created_at) VALUES (${sq(demoUser)}, '演示同学', ${sq(dp.salt)}, ${sq(dp.hash)}, 'student', ${isoNow});`);
  out.push(`INSERT INTO notices(title, category, audience, body, deadline, publisher_id, created_at)
SELECT t.t, t.c, t.a, t.b, '', (SELECT id FROM users WHERE username=${sq(adminUser)} AND role='admin' LIMIT 1), ${isoNow}
FROM (
  SELECT '新学期校园事务办理提醒（演示）' AS t, '办事提醒' AS c, '全体学生' AS a, '此为演示公告。正式使用时请替换为已公开或获授权的正式通知。具体要求以学校正式通知为准。' AS b
  UNION ALL
  SELECT '学生意见与建议征集（演示）', '学生工作', '全体学生', '欢迎通过学院指定渠道提交意见建议。此内容为演示数据，不代表学校正式安排。'
) AS t
WHERE NOT EXISTS (SELECT 1 FROM notices) AND EXISTS (SELECT id FROM users WHERE username=${sq(adminUser)} AND role='admin');`);
  out.push(`INSERT INTO tasks(user_id, notice_id, title, due_date, status, created_at)
SELECT du.id, (SELECT id FROM notices ORDER BY id LIMIT 1), x.title, x.due_date, x.status, ${isoNow}
FROM (
  SELECT '重修报名：确认上学期不及格课程' AS title, '2026-09-11' AS due_date, 'completed' AS status
  UNION ALL SELECT '四六级考试报名与缴费确认', '2026-10-25', 'pending'
  UNION ALL SELECT '奖学金申请审批表提交', '2026-10-15', 'pending'
  UNION ALL SELECT '图书馆逾期图书归还', '2026-10-18', 'completed'
) AS x
CROSS JOIN (SELECT id FROM users WHERE username=${sq(demoUser)} LIMIT 1) AS du
WHERE EXISTS (SELECT 1 FROM notices) AND NOT EXISTS (SELECT 1 FROM tasks WHERE user_id=du.id);`);
  out.push("");
}

process.stdout.write(out.join("\n") + "\n");
