-- Migration 031 DOWN: Rollback Multi-Tenant Training Centers schema additions
BEGIN;

DROP INDEX IF EXISTS uq_outcome_groups_tenant_code;
DROP INDEX IF EXISTS uq_workflow_configs_tenant_code;
DROP INDEX IF EXISTS uq_certificate_templates_tenant_code;
DROP INDEX IF EXISTS uq_shift_presets_tenant_code;
DROP INDEX IF EXISTS uq_classrooms_tenant_code;
DROP INDEX IF EXISTS uq_campuses_tenant_code;
DROP INDEX IF EXISTS uq_subject_classes_tenant_code;
DROP INDEX IF EXISTS uq_program_cohorts_tenant_code;
DROP INDEX IF EXISTS uq_curricula_tenant_code;
DROP INDEX IF EXISTS uq_courses_tenant_code;
DROP INDEX IF EXISTS uq_departments_tenant_code;
DROP INDEX IF EXISTS uq_users_tenant_code;

DROP TABLE IF EXISTS user_tenant_memberships;
DROP TABLE IF EXISTS tenants;

DELETE FROM schema_migrations WHERE id = '031_multi_tenant_training_centers';

COMMIT;
