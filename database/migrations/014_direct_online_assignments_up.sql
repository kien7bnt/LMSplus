-- Migration 014 UP: Hình thức làm bài tập trực tiếp trên phần mềm (ONLINE_DIRECT), tự chấm câu hỏi & xem kết quả ngay
BEGIN;

ALTER TABLE assignment_bank_items
  DROP CONSTRAINT IF EXISTS assignment_bank_items_submission_type_check;
ALTER TABLE assignment_bank_items
  ADD CONSTRAINT assignment_bank_items_submission_type_check
  CHECK (submission_type IN ('ONLINE_DIRECT', 'TEXT', 'FILE', 'LINK', 'MIXED'));

ALTER TABLE class_assignments
  DROP CONSTRAINT IF EXISTS class_assignments_submission_type_check;
ALTER TABLE class_assignments
  ADD CONSTRAINT class_assignments_submission_type_check
  CHECK (submission_type IN ('ONLINE_DIRECT', 'TEXT', 'FILE', 'LINK', 'MIXED'));

ALTER TABLE class_assignment_submissions
  ADD COLUMN IF NOT EXISTS answers_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE class_assignment_submissions
  ADD COLUMN IF NOT EXISTS item_grades_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE class_assignment_submissions
  ADD COLUMN IF NOT EXISTS auto_score DOUBLE PRECISION NULL;

INSERT INTO schema_migrations (id, applied_at)
VALUES ('014_direct_online_assignments', '2026-11-30T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
