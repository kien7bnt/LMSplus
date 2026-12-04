-- Migration 028 DOWN: Remove open_at column from class_assignments
BEGIN;

ALTER TABLE class_assignments
  DROP COLUMN IF EXISTS open_at;

DELETE FROM schema_migrations WHERE id = '028_class_assignments_open_at';

COMMIT;
