-- Migration 031 DOWN: Rollback Learning Intelligence Phase 1 tables without touching core LMS data.
BEGIN;

DROP INDEX IF EXISTS idx_mpj_seq_fifo;
DROP INDEX IF EXISTS idx_mpj_status_next;
DROP TABLE IF EXISTS mastery_processing_jobs;

DROP INDEX IF EXISTS idx_li_root_rev;
DROP INDEX IF EXISTS idx_li_course_unmapped;
DROP INDEX IF EXISTS idx_li_class_attempt;
DROP INDEX IF EXISTS idx_li_student_profile;
DROP TABLE IF EXISTS learning_interactions;

DROP INDEX IF EXISTS idx_km_primary_kc;
DROP INDEX IF EXISTS idx_km_course_target;
DROP INDEX IF EXISTS uq_km_target;
DROP TABLE IF EXISTS knowledge_mappings;

DROP INDEX IF EXISTS idx_class_li_snap_active;
DROP INDEX IF EXISTS uq_class_li_snap_num;
DROP TABLE IF EXISTS class_li_config_snapshots;

DROP INDEX IF EXISTS idx_mcb_profile;
DROP INDEX IF EXISTS uq_mcb_scope;
DROP TABLE IF EXISTS mastery_config_bindings;

DROP INDEX IF EXISTS uq_mpe_tenant_profile;
DROP TABLE IF EXISTS mastery_profile_entitlements;

DROP INDEX IF EXISTS uq_mpv_label;
DROP INDEX IF EXISTS uq_mpv_num;
DROP TABLE IF EXISTS mastery_profile_versions;

DROP INDEX IF EXISTS idx_mastery_profiles_domain;
DROP INDEX IF EXISTS uq_mastery_profiles_code;
DROP TABLE IF EXISTS mastery_profiles;

DROP INDEX IF EXISTS idx_krel_outcome;
DROP INDEX IF EXISTS idx_krel_from;
DROP TABLE IF EXISTS knowledge_relations;

DROP INDEX IF EXISTS idx_kc_taxonomy_parent;
DROP INDEX IF EXISTS uq_kc_taxonomy_code;
DROP INDEX IF EXISTS uq_kc_taxonomy_stable;
DROP TABLE IF EXISTS knowledge_components;

DROP INDEX IF EXISTS idx_knowledge_taxonomies_domain;
DROP INDEX IF EXISTS uq_knowledge_taxonomies_ver;
DROP TABLE IF EXISTS knowledge_taxonomies;

DELETE FROM schema_migrations WHERE id = '031_learning_intelligence_phase1_foundation';

COMMIT;
