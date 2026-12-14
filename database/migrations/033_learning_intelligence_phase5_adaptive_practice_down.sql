-- Migration 033 DOWN: Rollback Learning Intelligence Phase 5 Adaptive Practice tables.
BEGIN;

DROP INDEX IF EXISTS idx_apsi_bank_q;
DROP INDEX IF EXISTS uq_apsi_session_bank_q;
DROP INDEX IF EXISTS uq_apsi_session_order;
DROP TABLE IF EXISTS adaptive_practice_session_items;

DROP INDEX IF EXISTS idx_aps_class_status;
DROP INDEX IF EXISTS idx_aps_student_class;
DROP TABLE IF EXISTS adaptive_practice_sessions;

DELETE FROM schema_migrations WHERE id = '033_learning_intelligence_phase5_adaptive_practice';

COMMIT;
