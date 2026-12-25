-- 033: Gắn đơn vị quản lý và người tạo cho cơ sở đào tạo (campuses)
-- Để không mặc định rò rỉ cơ sở dùng chung (CS1) cho các tài khoản đơn vị riêng (HEAD_OF_UNIT, v.v.).

ALTER TABLE campuses ADD COLUMN IF NOT EXISTS department_id TEXT NULL;
ALTER TABLE campuses ADD COLUMN IF NOT EXISTS created_by TEXT NULL;
CREATE INDEX IF NOT EXISTS idx_campuses_dept ON campuses(department_id);
CREATE INDEX IF NOT EXISTS idx_campuses_owner ON campuses(created_by);
