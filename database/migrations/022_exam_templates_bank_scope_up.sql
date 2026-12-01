-- Migration 022 UP: Bổ sung bank_scope (TEACHING_BANK | EXAM_BANK) cho course_exam_templates
-- để phân tách Ngân hàng bài kiểm tra giữa Kho Giảng dạy (luyện tập) và Kho Khảo thí (đề chuẩn).
BEGIN;

ALTER TABLE course_exam_templates ADD COLUMN IF NOT EXISTS bank_scope TEXT NOT NULL DEFAULT 'EXAM_BANK';
CREATE INDEX IF NOT EXISTS idx_course_exam_templates_scope ON course_exam_templates(course_id, bank_scope, status, deleted_at);

INSERT INTO schema_migrations (id, applied_at)
VALUES ('022_exam_templates_bank_scope', '2026-12-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
