-- Migration 033 UP: Learning Intelligence Phase 5 — Personalized Recommendations & Adaptive Practice
-- 2 tables: adaptive_practice_sessions, adaptive_practice_session_items.
-- 100% idempotent for PostgreSQL 18 boot re-execution & dual-engine parity with SQLite.
BEGIN;

CREATE TABLE IF NOT EXISTS adaptive_practice_sessions (
  id TEXT PRIMARY KEY,
  deployment_key TEXT NOT NULL DEFAULT 'default',
  tenant_key TEXT NOT NULL DEFAULT 'default',
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_class_id TEXT NOT NULL REFERENCES subject_classes(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  class_config_snapshot_id TEXT NULL REFERENCES class_li_config_snapshots(id) ON DELETE SET NULL,
  profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE RESTRICT,
  profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE RESTRICT,
  taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
  session_kind TEXT NOT NULL CHECK (session_kind IN ('DIAGNOSTIC', 'PRACTICE')),
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'ABANDONED')),
  title TEXT NOT NULL,
  target_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
  target_dimension_json TEXT NOT NULL DEFAULT '{}',
  difficulty_strategy TEXT NOT NULL DEFAULT 'TARGET_ZONE',
  total_items INTEGER NOT NULL DEFAULT 0,
  answered_items INTEGER NOT NULL DEFAULT 0,
  correct_items INTEGER NOT NULL DEFAULT 0,
  earned_points DOUBLE PRECISION NOT NULL DEFAULT 0,
  max_points DOUBLE PRECISION NOT NULL DEFAULT 0,
  baseline_summary_json TEXT NOT NULL DEFAULT '{}',
  result_summary_json TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL,
  completed_at TEXT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_aps_student_class
  ON adaptive_practice_sessions(deployment_key, tenant_key, student_id, subject_class_id, session_kind, status, started_at);
CREATE INDEX IF NOT EXISTS idx_aps_class_status
  ON adaptive_practice_sessions(subject_class_id, session_kind, status);

CREATE TABLE IF NOT EXISTS adaptive_practice_session_items (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES adaptive_practice_sessions(id) ON DELETE CASCADE,
  item_order INTEGER NOT NULL,
  bank_question_id TEXT NOT NULL,
  question_version INTEGER NOT NULL DEFAULT 1,
  question_type TEXT NOT NULL,
  difficulty TEXT NULL,
  primary_kc_id TEXT NULL REFERENCES knowledge_components(id) ON DELETE SET NULL,
  primary_kc_stable_key TEXT NULL,
  dimensions_json TEXT NOT NULL DEFAULT '{}',
  selection_reason TEXT NOT NULL DEFAULT '',
  target_difficulty TEXT NULL,
  prior_answer_revealed INTEGER NOT NULL DEFAULT 0 CHECK (prior_answer_revealed IN (0, 1)),
  question_snapshot_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SUBMITTED', 'SKIPPED')),
  response_json TEXT NULL,
  grade_json TEXT NULL,
  is_correct INTEGER NULL CHECK (is_correct IS NULL OR is_correct IN (0, 1)),
  earned_points DOUBLE PRECISION NULL,
  max_points DOUBLE PRECISION NOT NULL DEFAULT 1,
  response_time_ms INTEGER NULL,
  answer_revealed INTEGER NOT NULL DEFAULT 0 CHECK (answer_revealed IN (0, 1)),
  submitted_at TEXT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_apsi_session_order
  ON adaptive_practice_session_items(session_id, item_order);
CREATE UNIQUE INDEX IF NOT EXISTS uq_apsi_session_bank_q
  ON adaptive_practice_session_items(session_id, bank_question_id);
CREATE INDEX IF NOT EXISTS idx_apsi_bank_q
  ON adaptive_practice_session_items(bank_question_id, answer_revealed);

INSERT INTO schema_migrations (id, applied_at)
VALUES ('033_learning_intelligence_phase5_adaptive_practice', '2026-12-14T16:30:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
