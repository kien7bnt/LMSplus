-- Migration 031 UP: Learning Intelligence Phase 1 — Data Foundation
-- 11 tables: knowledge_taxonomies, knowledge_components, knowledge_relations,
-- mastery_profiles, mastery_profile_versions, mastery_profile_entitlements,
-- mastery_config_bindings, class_li_config_snapshots, knowledge_mappings,
-- learning_interactions, mastery_processing_jobs.
-- 100% idempotent for PostgreSQL 18 boot re-execution & dual-engine parity with SQLite.
BEGIN;

CREATE TABLE IF NOT EXISTS knowledge_taxonomies (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  code TEXT NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  version_label TEXT NOT NULL DEFAULT '1.0',
  domain_code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  taxonomy_kind TEXT NOT NULL DEFAULT 'SYSTEM' CHECK (taxonomy_kind IN ('SYSTEM', 'CUSTOM')),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'DEPRECATED', 'ARCHIVED')),
  previous_taxonomy_id TEXT NULL REFERENCES knowledge_taxonomies(id) ON DELETE SET NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  published_at TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_knowledge_taxonomies_ver
  ON knowledge_taxonomies(deployment_key, tenant_key, code, version_label);
CREATE INDEX IF NOT EXISTS idx_knowledge_taxonomies_domain
  ON knowledge_taxonomies(deployment_key, tenant_key, domain_code, status);

CREATE TABLE IF NOT EXISTS knowledge_components (
  id TEXT PRIMARY KEY,
  taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE CASCADE,
  stable_key TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  parent_id TEXT NULL REFERENCES knowledge_components(id) ON DELETE SET NULL,
  kc_kind TEXT NOT NULL DEFAULT 'SKILL' CHECK (kc_kind IN ('GROUP', 'THEORY', 'SKILL', 'PRACTICAL', 'APPLICATION')),
  level_depth INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 10,
  is_assessable INTEGER NOT NULL DEFAULT 1 CHECK (is_assessable IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kc_taxonomy_stable
  ON knowledge_components(taxonomy_id, stable_key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kc_taxonomy_code
  ON knowledge_components(taxonomy_id, code);
CREATE INDEX IF NOT EXISTS idx_kc_taxonomy_parent
  ON knowledge_components(taxonomy_id, parent_id, sort_order);

CREATE TABLE IF NOT EXISTS knowledge_relations (
  id TEXT PRIMARY KEY,
  taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE CASCADE,
  from_kc_id TEXT NOT NULL REFERENCES knowledge_components(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('PREREQUISITE', 'RELATED', 'EQUIVALENT', 'PART_OF', 'SUPPORTS_OUTCOME')),
  to_kc_id TEXT NULL REFERENCES knowledge_components(id) ON DELETE CASCADE,
  target_outcome_id TEXT NULL REFERENCES course_clos(id) ON DELETE CASCADE,
  weight DOUBLE PRECISION NOT NULL DEFAULT 1,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_krel_from
  ON knowledge_relations(taxonomy_id, from_kc_id);
CREATE INDEX IF NOT EXISTS idx_krel_outcome
  ON knowledge_relations(target_outcome_id);

CREATE TABLE IF NOT EXISTS mastery_profiles (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  owner_tenant_key TEXT NOT NULL DEFAULT 'default',
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  profile_kind TEXT NOT NULL DEFAULT 'SYSTEM' CHECK (profile_kind IN ('SYSTEM', 'CUSTOM')),
  distribution_scope TEXT NOT NULL DEFAULT 'ALL_TENANTS' CHECK (distribution_scope IN ('ALL_TENANTS', 'ENTITLED_ONLY', 'OWNER_ONLY')),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'RESEARCH', 'PUBLISHED', 'DEPRECATED', 'ARCHIVED')),
  latest_version_id TEXT NULL,
  published_version_id TEXT NULL,
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mastery_profiles_code
  ON mastery_profiles(deployment_key, owner_tenant_key, code);
CREATE INDEX IF NOT EXISTS idx_mastery_profiles_domain
  ON mastery_profiles(deployment_key, domain_code, status);

CREATE TABLE IF NOT EXISTS mastery_profile_versions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  version_label TEXT NOT NULL DEFAULT '1.0',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'RESEARCH', 'PUBLISHED', 'DEPRECATED', 'ARCHIVED')),
  taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
  taxonomy_version_label TEXT NOT NULL DEFAULT '1.0',
  included_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
  dimensions_schema_json TEXT NOT NULL DEFAULT '[]',
  evidence_policy_json TEXT NOT NULL DEFAULT '{}',
  mastery_policy_json TEXT NOT NULL DEFAULT '{}',
  aggregation_policy_json TEXT NOT NULL DEFAULT '{}',
  recommendation_policy_json TEXT NOT NULL DEFAULT '{}',
  display_config_json TEXT NOT NULL DEFAULT '{}',
  compatible_providers_json TEXT NOT NULL DEFAULT '["EVIDENCE","BKT"]',
  default_provider_code TEXT NOT NULL DEFAULT 'BKT',
  changelog_note TEXT NOT NULL DEFAULT '',
  published_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  published_at TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mpv_num
  ON mastery_profile_versions(profile_id, version_number);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mpv_label
  ON mastery_profile_versions(profile_id, version_label);

CREATE TABLE IF NOT EXISTS mastery_profile_entitlements (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
  entitlement_status TEXT NOT NULL DEFAULT 'GRANTED' CHECK (entitlement_status IN ('GRANTED', 'SUSPENDED', 'REVOKED')),
  allow_custom_policy_override INTEGER NOT NULL DEFAULT 1 CHECK (allow_custom_policy_override IN (0, 1)),
  notes TEXT NOT NULL DEFAULT '',
  granted_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mpe_tenant_profile
  ON mastery_profile_entitlements(deployment_key, tenant_key, profile_id);

CREATE TABLE IF NOT EXISTS mastery_config_bindings (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  scope_type TEXT NOT NULL CHECK (scope_type IN ('SYSTEM', 'TENANT', 'CURRICULUM', 'COURSE', 'CLASS')),
  scope_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'INHERIT' CHECK (mode IN ('INHERIT', 'CUSTOM', 'DISABLED')),
  enabled INTEGER NULL CHECK (enabled IS NULL OR enabled IN (0, 1)),
  emergency_disabled INTEGER NOT NULL DEFAULT 0 CHECK (emergency_disabled IN (0, 1)),
  mandatory_locks_json TEXT NOT NULL DEFAULT '{}',
  profile_id TEXT NULL REFERENCES mastery_profiles(id) ON DELETE SET NULL,
  profile_version_id TEXT NULL REFERENCES mastery_profile_versions(id) ON DELETE SET NULL,
  enabled_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
  evidence_sources_json TEXT NOT NULL DEFAULT '[]',
  enable_diagnostic INTEGER NULL CHECK (enable_diagnostic IS NULL OR enable_diagnostic IN (0, 1)),
  enable_recommendations INTEGER NULL CHECK (enable_recommendations IS NULL OR enable_recommendations IN (0, 1)),
  enable_student_view INTEGER NULL CHECK (enable_student_view IS NULL OR enable_student_view IN (0, 1)),
  updated_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mcb_scope
  ON mastery_config_bindings(deployment_key, tenant_key, scope_type, scope_id);
CREATE INDEX IF NOT EXISTS idx_mcb_profile
  ON mastery_config_bindings(profile_id, profile_version_id);

CREATE TABLE IF NOT EXISTS class_li_config_snapshots (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  subject_class_id TEXT NOT NULL REFERENCES subject_classes(id) ON DELETE CASCADE,
  cohort_id TEXT NULL,
  curriculum_id TEXT NULL,
  curriculum_version_id TEXT NULL,
  course_id TEXT NOT NULL,
  course_version_id TEXT NULL,
  snapshot_number INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  profile_id TEXT NULL REFERENCES mastery_profiles(id) ON DELETE SET NULL,
  profile_version_id TEXT NULL REFERENCES mastery_profile_versions(id) ON DELETE SET NULL,
  taxonomy_id TEXT NULL REFERENCES knowledge_taxonomies(id) ON DELETE SET NULL,
  taxonomy_version_label TEXT NULL,
  effective_config_json TEXT NOT NULL DEFAULT '{}',
  provenance_json TEXT NOT NULL DEFAULT '{}',
  upgraded_from_snapshot_id TEXT NULL REFERENCES class_li_config_snapshots(id) ON DELETE SET NULL,
  upgrade_reason TEXT NOT NULL DEFAULT '',
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  pinned_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_class_li_snap_num
  ON class_li_config_snapshots(subject_class_id, snapshot_number);
CREATE INDEX IF NOT EXISTS idx_class_li_snap_active
  ON class_li_config_snapshots(subject_class_id, is_active);

CREATE TABLE IF NOT EXISTS knowledge_mappings (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
  profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE CASCADE,
  taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('QUESTION', 'QUESTION_CHILD', 'LESSON')),
  target_id TEXT NOT NULL,
  child_question_id TEXT NOT NULL DEFAULT '',
  target_content_version INTEGER NOT NULL DEFAULT 1,
  primary_kc_id TEXT NOT NULL REFERENCES knowledge_components(id) ON DELETE RESTRICT,
  primary_kc_stable_key TEXT NOT NULL,
  related_kc_ids_json TEXT NOT NULL DEFAULT '[]',
  related_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
  dimensions_json TEXT NOT NULL DEFAULT '{}',
  mapping_version INTEGER NOT NULL DEFAULT 1,
  mapping_source TEXT NOT NULL DEFAULT 'MANUAL' CHECK (mapping_source IN ('MANUAL', 'BULK', 'IMPORT', 'CLONE')),
  confirmation_status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (confirmation_status IN ('CONFIRMED', 'UNCONFIRMED')),
  confirmed_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TEXT NULL,
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_km_target
  ON knowledge_mappings(deployment_key, tenant_key, course_id, profile_version_id, target_type, target_id, child_question_id);
CREATE INDEX IF NOT EXISTS idx_km_course_target
  ON knowledge_mappings(course_id, target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_km_primary_kc
  ON knowledge_mappings(primary_kc_id);

CREATE TABLE IF NOT EXISTS learning_interactions (
  id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL DEFAULT 1,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  idempotency_key TEXT NOT NULL UNIQUE,
  root_interaction_id TEXT NOT NULL,
  supersedes_interaction_id TEXT NULL,
  superseded_by_interaction_id TEXT NULL,
  grading_revision INTEGER NOT NULL DEFAULT 1,
  is_effective_revision INTEGER NOT NULL DEFAULT 1 CHECK (is_effective_revision IN (0, 1)),
  revision_reason TEXT NOT NULL DEFAULT '',
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id TEXT NULL,
  cohort_id TEXT NULL,
  curriculum_id TEXT NULL,
  curriculum_version_id TEXT NULL,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_version_id TEXT NULL,
  subject_class_id TEXT NULL REFERENCES subject_classes(id) ON DELETE SET NULL,
  class_config_snapshot_id TEXT NULL REFERENCES class_li_config_snapshots(id) ON DELETE SET NULL,
  profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE RESTRICT,
  profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE RESTRICT,
  taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
  source_type TEXT NOT NULL CHECK (source_type IN ('LESSON_QUIZ', 'VIDEO_QUIZ', 'ASSIGNMENT', 'EXAM', 'DIAGNOSTIC', 'ADAPTIVE_PRACTICE', 'INSTRUCTOR_OBSERVATION')),
  assessment_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  question_id TEXT NOT NULL,
  bank_question_id TEXT NULL,
  question_version INTEGER NULL,
  bundle_id TEXT NULL,
  child_question_id TEXT NULL,
  content_snapshot_id TEXT NULL,
  mapping_status TEXT NOT NULL DEFAULT 'MAPPED' CHECK (mapping_status IN ('MAPPED', 'UNMAPPED')),
  primary_kc_id TEXT NULL REFERENCES knowledge_components(id) ON DELETE SET NULL,
  primary_kc_stable_key TEXT NULL,
  related_kc_ids_json TEXT NOT NULL DEFAULT '[]',
  mapping_version INTEGER NULL,
  mapping_snapshot_json TEXT NOT NULL DEFAULT '{}',
  dimensions_json TEXT NOT NULL DEFAULT '{}',
  evidence_type TEXT NOT NULL DEFAULT 'BINARY' CHECK (evidence_type IN ('BINARY', 'SCORE', 'RUBRIC', 'OBSERVATION', 'PRACTICAL', 'PERFORMANCE')),
  response_status TEXT NOT NULL DEFAULT 'ANSWERED' CHECK (response_status IN ('ANSWERED', 'SKIPPED')),
  grading_status TEXT NOT NULL DEFAULT 'GRADED' CHECK (grading_status IN ('GRADED', 'UNGRADED', 'INVALIDATED', 'SUPERSEDED')),
  policy_eligibility TEXT NOT NULL DEFAULT 'ELIGIBLE' CHECK (policy_eligibility IN (
    'ELIGIBLE',
    'EXCLUDED_UNGRADED',
    'EXCLUDED_SKIPPED',
    'EXCLUDED_UNMAPPED',
    'EXCLUDED_REVEALED',
    'EXCLUDED_RETRY',
    'EXCLUDED_HINT',
    'EXCLUDED_SOURCE',
    'SUPERSEDED',
    'INVALIDATED'
  )),
  is_correct INTEGER NULL CHECK (is_correct IS NULL OR is_correct IN (0, 1)),
  earned_points DOUBLE PRECISION NULL,
  max_points DOUBLE PRECISION NULL,
  rubric_results_json TEXT NULL,
  difficulty TEXT NULL,
  bloom_level TEXT NULL,
  response_time_ms INTEGER NULL,
  answer_revealed INTEGER NOT NULL DEFAULT 0 CHECK (answer_revealed IN (0, 1)),
  hint_count INTEGER NULL,
  sequence_index INTEGER NULL,
  sequence_source TEXT NOT NULL DEFAULT 'REALTIME_SUBMIT' CHECK (sequence_source IN ('REALTIME_SUBMIT', 'QUIZ_ITEM_ORDER', 'EXAM_QUESTION_ORDER', 'ASSIGNMENT_ITEM_ORDER')),
  data_origin TEXT NOT NULL DEFAULT 'LIVE' CHECK (data_origin IN ('LIVE', 'SYNTHETIC', 'RESEARCH')),
  occurred_at TEXT NOT NULL,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_li_student_profile
  ON learning_interactions(deployment_key, tenant_key, student_id, profile_id, is_effective_revision, occurred_at);
CREATE INDEX IF NOT EXISTS idx_li_class_attempt
  ON learning_interactions(subject_class_id, source_type, assessment_id, attempt_id);
CREATE INDEX IF NOT EXISTS idx_li_course_unmapped
  ON learning_interactions(course_id, mapping_status, bank_question_id);
CREATE INDEX IF NOT EXISTS idx_li_root_rev
  ON learning_interactions(root_interaction_id, grading_revision);

CREATE TABLE IF NOT EXISTS mastery_processing_jobs (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  idempotency_key TEXT NOT NULL UNIQUE,
  job_type TEXT NOT NULL CHECK (job_type IN ('INTERACTION_CAPTURED', 'REVISION_INVALIDATION', 'REPLAY_STUDENT', 'BACKFILL_APPLIED')),
  sequence_key TEXT NOT NULL,
  student_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_class_id TEXT NULL,
  profile_id TEXT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
  profile_version_id TEXT NULL,
  interaction_id TEXT NULL REFERENCES learning_interactions(id) ON DELETE CASCADE,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'LEASED', 'COMPLETED', 'RETRY_WAIT', 'DEAD_LETTER')),
  lease_owner TEXT NULL,
  leased_until TEXT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_run_at TEXT NOT NULL,
  last_error_code TEXT NULL,
  last_error_message TEXT NULL,
  processed_at TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mpj_status_next
  ON mastery_processing_jobs(deployment_key, tenant_key, status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_mpj_seq_fifo
  ON mastery_processing_jobs(sequence_key, created_at, id);

INSERT INTO schema_migrations (id, applied_at)
VALUES ('031_learning_intelligence_phase1_foundation', '2026-12-14T06:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
