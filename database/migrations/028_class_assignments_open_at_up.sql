-- Migration 028 UP: Add open_at schedule column on class_assignments (PostgreSQL parity with SQLite)
BEGIN;

ALTER TABLE class_assignments
  ADD COLUMN IF NOT EXISTS open_at TEXT NULL;

INSERT INTO schema_migrations (id, applied_at)
VALUES ('028_class_assignments_open_at', '2026-12-04T09:30:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
