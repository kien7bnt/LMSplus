-- Migration 034 UP: Bổ sung các cột còn thiếu trên PostgreSQL cho exam_blueprints, course_exam_templates và classrooms
-- Đồng bộ với runtime patch SQLite trong trainingLifecycleSchema.mjs (idempotent, metadata-only instant ADD COLUMN).
BEGIN;

-- 1. Phân tách kho giảng dạy (TEACHING_BANK) và kho khảo thí (EXAM_BANK) cho ma trận đề
ALTER TABLE exam_blueprints
  ADD COLUMN IF NOT EXISTS bank_scope TEXT NOT NULL DEFAULT 'EXAM_BANK';

CREATE INDEX IF NOT EXISTS idx_exam_blueprints_scope
  ON exam_blueprints(course_id, bank_scope, workflow_status, deleted_at);

-- 2. Liên kết Asset Core & quy trình phê duyệt cho ngân hàng bài kiểm tra (course_exam_templates)
ALTER TABLE course_exam_templates
  ADD COLUMN IF NOT EXISTS asset_id TEXT NULL;

ALTER TABLE course_exam_templates
  ADD COLUMN IF NOT EXISTS workflow_status TEXT NOT NULL DEFAULT 'OFFICIAL';

ALTER TABLE course_exam_templates
  ADD COLUMN IF NOT EXISTS approved_by TEXT NULL;

ALTER TABLE course_exam_templates
  ADD COLUMN IF NOT EXISTS approved_at TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_course_exam_templates_scope
  ON course_exam_templates(course_id, bank_scope, status, deleted_at);

CREATE INDEX IF NOT EXISTS idx_course_exam_templates_asset
  ON course_exam_templates(asset_id);

-- 3. Tầng của phòng học (được dùng trong timetableEngine.mjs)
ALTER TABLE classrooms
  ADD COLUMN IF NOT EXISTS floor TEXT DEFAULT '';

-- 4. Đảm bảo ghi nhận migration 033 & 034 vào schema_migrations
INSERT INTO schema_migrations (id, applied_at)
VALUES ('033_campuses_department_owner', CURRENT_TIMESTAMP::TEXT)
ON CONFLICT (id) DO NOTHING;

INSERT INTO schema_migrations (id, applied_at)
VALUES ('034_exam_bank_and_classroom_columns', CURRENT_TIMESTAMP::TEXT)
ON CONFLICT (id) DO NOTHING;

COMMIT;
