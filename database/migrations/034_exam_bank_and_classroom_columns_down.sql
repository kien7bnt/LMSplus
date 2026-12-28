-- Rollback 034
BEGIN;

DROP INDEX IF EXISTS idx_course_exam_templates_asset;
DROP INDEX IF EXISTS idx_course_exam_templates_scope;
DROP INDEX IF EXISTS idx_exam_blueprints_scope;

ALTER TABLE classrooms DROP COLUMN IF EXISTS floor;
ALTER TABLE course_exam_templates DROP COLUMN IF EXISTS approved_at;
ALTER TABLE course_exam_templates DROP COLUMN IF EXISTS approved_by;
ALTER TABLE course_exam_templates DROP COLUMN IF EXISTS workflow_status;
ALTER TABLE course_exam_templates DROP COLUMN IF EXISTS asset_id;
ALTER TABLE exam_blueprints DROP COLUMN IF EXISTS bank_scope;

DELETE FROM schema_migrations WHERE id = '034_exam_bank_and_classroom_columns';

COMMIT;
