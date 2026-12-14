-- Migration 032 UP: Learning Intelligence Phase 2 — Baseline Mastery Prediction Engine
-- 3 tables: mastery_model_versions, student_model_states, student_mastery_states.
-- 100% idempotent for PostgreSQL 18 boot re-execution & dual-engine parity with SQLite.
BEGIN;

CREATE TABLE IF NOT EXISTS mastery_model_versions (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  owner_tenant_key TEXT NOT NULL DEFAULT 'default',
  provider_code TEXT NOT NULL CHECK (provider_code IN ('EVIDENCE', 'BKT', 'DKT', 'EXTERNAL')),
  model_code TEXT NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  version_label TEXT NOT NULL DEFAULT '1.0',
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
  compatible_profile_version_ids_json TEXT NOT NULL DEFAULT '[]',
  taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
  supported_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
  supported_evidence_types_json TEXT NOT NULL DEFAULT '["BINARY"]',
  output_metric_type TEXT NOT NULL CHECK (output_metric_type IN ('MASTERY_PROBABILITY', 'OBSERVED_SCORE', 'PREDICTED_CORRECTNESS', 'RUBRIC_LEVEL')),
  parameters_json TEXT NOT NULL DEFAULT '{}',
  is_calibrated INTEGER NOT NULL DEFAULT 0 CHECK (is_calibrated IN (0, 1)),
  approval_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (approval_status IN ('DRAFT', 'RESEARCH', 'APPROVED', 'DEPRECATED', 'ARCHIVED')),
  license_scope TEXT NOT NULL DEFAULT 'INTERNAL_PROPRIETARY' CHECK (license_scope IN ('INTERNAL_PROPRIETARY', 'RESEARCH_NON_COMMERCIAL', 'COMMERCIAL_APPROVED')),
  allow_production INTEGER NOT NULL DEFAULT 0 CHECK (allow_production IN (0, 1)),
  is_default_for_profile INTEGER NOT NULL DEFAULT 0 CHECK (is_default_for_profile IN (0, 1)),
  artifact_uri TEXT NULL,
  evaluation_summary_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  approved_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mmv_code_ver
  ON mastery_model_versions(deployment_key, owner_tenant_key, profile_id, provider_code, model_code, version_label);
CREATE INDEX IF NOT EXISTS idx_mmv_profile_status
  ON mastery_model_versions(deployment_key, profile_id, provider_code, approval_status, allow_production);

CREATE TABLE IF NOT EXISTS student_model_states (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
  profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE RESTRICT,
  taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
  provider_code TEXT NOT NULL,
  model_version_id TEXT NOT NULL REFERENCES mastery_model_versions(id) ON DELETE CASCADE,
  state_json TEXT NOT NULL DEFAULT '{}',
  dimension_stats_json TEXT NOT NULL DEFAULT '{}',
  processed_interactions_count INTEGER NOT NULL DEFAULT 0,
  eligible_interactions_count INTEGER NOT NULL DEFAULT 0,
  last_interaction_id TEXT NULL REFERENCES learning_interactions(id) ON DELETE SET NULL,
  last_occurred_at TEXT NULL,
  needs_replay INTEGER NOT NULL DEFAULT 0 CHECK (needs_replay IN (0, 1)),
  last_replayed_at TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sms_student_model
  ON student_model_states(deployment_key, tenant_key, student_id, profile_id, model_version_id);
CREATE INDEX IF NOT EXISTS idx_sms_profile
  ON student_model_states(deployment_key, tenant_key, profile_id, needs_replay);

CREATE TABLE IF NOT EXISTS student_mastery_states (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
  profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE RESTRICT,
  taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
  kc_id TEXT NOT NULL REFERENCES knowledge_components(id) ON DELETE CASCADE,
  kc_stable_key TEXT NOT NULL,
  provider_code TEXT NOT NULL,
  model_version_id TEXT NOT NULL REFERENCES mastery_model_versions(id) ON DELETE CASCADE,
  metric_type TEXT NOT NULL CHECK (metric_type IN ('MASTERY_PROBABILITY', 'OBSERVED_SCORE', 'PREDICTED_CORRECTNESS', 'RUBRIC_LEVEL')),
  metric_value DOUBLE PRECISION NULL,
  prediction_status TEXT NOT NULL DEFAULT 'NO_EVIDENCE' CHECK (prediction_status IN ('NO_EVIDENCE', 'PRELIMINARY', 'CONFIDENT')),
  mastery_level_code TEXT NOT NULL DEFAULT 'INSUFFICIENT_DATA' CHECK (mastery_level_code IN ('INSUFFICIENT_DATA', 'NOT_MASTERED', 'DEVELOPING', 'BASIC', 'PROFICIENT', 'ADVANCED')),
  preliminary_level_code TEXT NULL,
  eligible_evidence_count INTEGER NOT NULL DEFAULT 0,
  correct_evidence_count INTEGER NOT NULL DEFAULT 0,
  total_interactions_count INTEGER NOT NULL DEFAULT 0,
  observed_score_ratio DOUBLE PRECISION NULL,
  secondary_diagnostics_json TEXT NOT NULL DEFAULT '{}',
  last_interaction_id TEXT NULL REFERENCES learning_interactions(id) ON DELETE SET NULL,
  last_subject_class_id TEXT NULL REFERENCES subject_classes(id) ON DELETE SET NULL,
  last_occurred_at TEXT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_smast_student_kc_model
  ON student_mastery_states(deployment_key, tenant_key, student_id, profile_id, model_version_id, kc_stable_key);
CREATE INDEX IF NOT EXISTS idx_smast_profile_kc
  ON student_mastery_states(deployment_key, tenant_key, profile_id, provider_code, kc_stable_key);
CREATE INDEX IF NOT EXISTS idx_smast_last_class
  ON student_mastery_states(last_subject_class_id, student_id);

INSERT INTO schema_migrations (id, applied_at)
VALUES ('032_learning_intelligence_phase2_mastery_engine', '2026-12-14T07:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
