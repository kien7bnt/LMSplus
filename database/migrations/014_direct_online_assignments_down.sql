-- Migration 014 DOWN: Hoàn tác hỗ trợ hình thức bài tập ONLINE_DIRECT
BEGIN;

ALTER TABLE class_assignment_submissions DROP COLUMN IF EXISTS auto_score;
ALTER TABLE class_assignment_submissions DROP COLUMN IF EXISTS item_grades_json;
ALTER TABLE class_assignment_submissions DROP COLUMN IF EXISTS answers_json;

UPDATE class_assignments SET submission_type = 'TEXT' WHERE submission_type = 'ONLINE_DIRECT';
ALTER TABLE class_assignments
  DROP CONSTRAINT IF EXISTS class_assignments_submission_type_check;
ALTER TABLE class_assignments
  ADD CONSTRAINT class_assignments_submission_type_check
  CHECK (submission_type IN ('TEXT', 'FILE', 'LINK', 'MIXED'));

UPDATE assignment_bank_items SET submission_type = 'TEXT' WHERE submission_type = 'ONLINE_DIRECT';
ALTER TABLE assignment_bank_items
  DROP CONSTRAINT IF EXISTS assignment_bank_items_submission_type_check;
ALTER TABLE assignment_bank_items
  ADD CONSTRAINT assignment_bank_items_submission_type_check
  CHECK (submission_type IN ('TEXT', 'FILE', 'LINK', 'MIXED'));

DELETE FROM schema_migrations WHERE id = '014_direct_online_assignments';

COMMIT;
