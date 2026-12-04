-- Migration 026 UP: Support explicit due_at datetime on assignment_bank_items
BEGIN;

ALTER TABLE assignment_bank_items
  ADD COLUMN IF NOT EXISTS due_at TEXT NULL;

INSERT INTO schema_migrations (id, applied_at)
VALUES ('026_assignment_bank_due_at', '2026-12-04T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
