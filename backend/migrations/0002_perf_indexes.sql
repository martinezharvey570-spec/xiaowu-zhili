-- P0 性能索引迁移：
-- 1) tasks(user_id, status) 覆盖索引，消除 /api/sync/home 与登录后首页摘要待办计数时的回表与临时排序
-- 2) rate_limits(reset_at) 索引，加速过期窗口清理 DELETE FROM rate_limits WHERE reset_at < ?
CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);
CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at ON rate_limits(reset_at);
