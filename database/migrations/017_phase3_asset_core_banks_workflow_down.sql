-- Migration 017 DOWN: Rollback Phase 3 — Asset Core, Multi-Lesson Links & Configurable Workflow Engine
BEGIN;

DROP INDEX IF EXISTS idx_exam_blueprints_course;
DROP TABLE IF EXISTS exam_blueprints;

DROP INDEX IF EXISTS idx_res_wf_logs_asset;
DROP TABLE IF EXISTS resource_workflow_logs;

DROP INDEX IF EXISTS uq_res_perm_active;
DROP INDEX IF EXISTS idx_res_perms_subject;
DROP INDEX IF EXISTS idx_res_perms_asset;
DROP TABLE IF EXISTS resource_permissions;

DROP INDEX IF EXISTS uq_lesson_asset_active;
DROP INDEX IF EXISTS idx_lesson_res_links_asset;
DROP INDEX IF EXISTS idx_lesson_res_links_lesson;
DROP TABLE IF EXISTS lesson_resource_links;

DROP INDEX IF EXISTS idx_asset_versions_asset;
DROP TABLE IF EXISTS resource_asset_versions;

DROP INDEX IF EXISTS uq_resource_assets_legacy;
DROP INDEX IF EXISTS idx_resource_assets_course;
DROP INDEX IF EXISTS idx_resource_assets_scope;
DROP TABLE IF EXISTS resource_assets;

DROP INDEX IF EXISTS idx_wf_configs_scope;
DROP TABLE IF EXISTS workflow_configs;

ALTER TABLE learning_resources DROP COLUMN IF EXISTS current_version;
ALTER TABLE learning_resources DROP COLUMN IF EXISTS workflow_status;
ALTER TABLE learning_resources DROP COLUMN IF EXISTS asset_id;
ALTER TABLE learning_resources DROP COLUMN IF EXISTS bank_scope;

ALTER TABLE assignment_bank_items DROP COLUMN IF EXISTS current_version;
ALTER TABLE assignment_bank_items DROP COLUMN IF EXISTS clo_id;
ALTER TABLE assignment_bank_items DROP COLUMN IF EXISTS workflow_status;
ALTER TABLE assignment_bank_items DROP COLUMN IF EXISTS asset_id;
ALTER TABLE assignment_bank_items DROP COLUMN IF EXISTS bank_scope;

ALTER TABLE question_bank_items DROP COLUMN IF EXISTS current_version;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS bloom_level;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS clo_id;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS workflow_status;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS asset_id;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS bank_scope;

DELETE FROM schema_migrations WHERE id = '017_phase3_asset_core_banks_workflow';

COMMIT;
