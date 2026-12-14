-- Migration 032 DOWN: Rollback Learning Intelligence Phase 2 Mastery Engine tables.
BEGIN;

DROP INDEX IF EXISTS idx_smast_last_class;
DROP INDEX IF EXISTS idx_smast_profile_kc;
DROP INDEX IF EXISTS uq_smast_student_kc_model;
DROP TABLE IF EXISTS student_mastery_states;

DROP INDEX IF EXISTS idx_sms_profile;
DROP INDEX IF EXISTS uq_sms_student_model;
DROP TABLE IF EXISTS student_model_states;

DROP INDEX IF EXISTS idx_mmv_profile_status;
DROP INDEX IF EXISTS uq_mmv_code_ver;
DROP TABLE IF EXISTS mastery_model_versions;

DELETE FROM schema_migrations WHERE id = '032_learning_intelligence_phase2_mastery_engine';

COMMIT;
