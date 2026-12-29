-- 幂等增量迁移（供 CI 部署前执行）：
-- 1) 确保 schema_meta 存在；2) 清理同用户同通知的历史重复待办（保留 id 最小一条）；
-- 3) 创建唯一部分索引，防并发重复加入通知待办。
CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT OR IGNORE INTO schema_meta(key, value) VALUES ('version', '1');

DELETE FROM tasks
WHERE notice_id IS NOT NULL
  AND id NOT IN (
    SELECT MIN(id) FROM tasks WHERE notice_id IS NOT NULL GROUP BY user_id, notice_id
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_user_notice_uniq ON tasks(user_id, notice_id) WHERE notice_id IS NOT NULL;
