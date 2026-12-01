-- Migration 023 DOWN: Remove co_instructor_ids_json column from courses
ALTER TABLE courses
  DROP COLUMN IF EXISTS co_instructor_ids_json;
