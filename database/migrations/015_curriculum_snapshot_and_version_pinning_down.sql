-- Migration 015 DOWN: Hoan tac bo sung truong ghim phien ban Khung chuong trinh & danh dau du lieu cu
BEGIN;

DROP INDEX IF EXISTS idx_subject_classes_curr_ver;
DROP INDEX IF EXISTS idx_program_cohorts_curr_ver;

ALTER TABLE subject_classes DROP COLUMN IF EXISTS version_pin_status;
ALTER TABLE subject_classes DROP COLUMN IF EXISTS curriculum_version_id;

ALTER TABLE program_cohorts DROP COLUMN IF EXISTS version_pin_status;
ALTER TABLE program_cohorts DROP COLUMN IF EXISTS curriculum_version_label;
ALTER TABLE program_cohorts DROP COLUMN IF EXISTS curriculum_version_number;

ALTER TABLE curriculum_versions DROP COLUMN IF EXISTS status;

ALTER TABLE curricula DROP COLUMN IF EXISTS draft_source_version_id;
ALTER TABLE curricula DROP COLUMN IF EXISTS published_version_id;

DELETE FROM schema_migrations WHERE id = '015_curriculum_snapshot_and_version_pinning';

COMMIT;
