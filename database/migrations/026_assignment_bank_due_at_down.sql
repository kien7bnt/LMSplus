-- Migration 026 DOWN: Drop explicit due_at column from assignment_bank_items
BEGIN;

ALTER TABLE assignment_bank_items
  DROP COLUMN IF EXISTS due_at;

DELETE FROM schema_migrations WHERE id = '026_assignment_bank_due_at';

COMMIT;
