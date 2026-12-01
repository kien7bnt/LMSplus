-- Migration 022 DOWN: Gỡ bỏ bank_scope trên course_exam_templates
BEGIN;

DROP INDEX IF EXISTS idx_course_exam_templates_scope;
ALTER TABLE course_exam_templates DROP COLUMN IF EXISTS bank_scope;

DELETE FROM schema_migrations WHERE id = '022_exam_templates_bank_scope';

COMMIT;
