-- Migration 023 DOWN: Remove co_instructor_ids_json column from courses
BEGIN;

ALTER TABLE courses
  DROP COLUMN IF EXISTS co_instructor_ids_json;

DELETE FROM schema_migrations WHERE id = '023_course_co_instructors';

COMMIT;
