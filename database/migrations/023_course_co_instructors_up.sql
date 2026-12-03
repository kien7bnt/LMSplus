-- Migration 023 UP: Add co_instructor_ids_json column to courses for multi-author support
BEGIN;

ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS co_instructor_ids_json TEXT NOT NULL DEFAULT '[]';

INSERT INTO schema_migrations (id, applied_at)
VALUES ('023_course_co_instructors', '2026-12-02T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
