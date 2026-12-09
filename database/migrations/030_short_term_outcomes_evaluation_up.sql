-- Migration 030 UP: Short-Term Outcomes ("Chuẩn đầu ra") — Groups, Evaluation Config,
-- Unified Assessment Links, Cohort Snapshot Config, Class Evaluation, Locks & Audit Logs.
-- Preserves ALL historical pre-030 course_clos / curriculum_plos untouched (NULL config stays NULL).
BEGIN;

-- 1. Catalog of Outcome Groups (optional; center-configurable)
CREATE TABLE IF NOT EXISTS outcome_groups (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 10,
  is_active INTEGER NOT NULL DEFAULT 1,
  department_id TEXT NULL REFERENCES departments(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_outcome_groups_code ON outcome_groups(UPPER(code));
CREATE INDEX IF NOT EXISTS idx_outcome_groups_active ON outcome_groups(is_active, sort_order);

INSERT INTO outcome_groups (id, code, name, description, sort_order, is_active, department_id, created_at, updated_at)
VALUES
  ('ogr_knowledge', 'KIEN_THUC', 'Kiến thức', 'Nhóm chuẩn đầu ra về kiến thức chuyên môn', 10, 1, NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z'),
  ('ogr_skills', 'KY_NANG', 'Kỹ năng', 'Nhóm chuẩn đầu ra về kỹ năng thực hành & ứng dụng', 20, 1, NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z'),
  ('ogr_attitude', 'THAI_DO', 'Thái độ', 'Nhóm chuẩn đầu ra về thái độ, tác phong & đạo đức nghề nghiệp', 30, 1, NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z'),
  ('ogr_competency', 'NANG_LUC', 'Năng lực', 'Nhóm chuẩn đầu ra về năng lực tự chủ & giải quyết vấn đề', 40, 1, NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

-- 2. Extend course_clos & curriculum_plos WITHOUT forcing 70% or required=1 onto legacy rows
ALTER TABLE course_clos ADD COLUMN IF NOT EXISTS group_id TEXT NULL REFERENCES outcome_groups(id) ON DELETE SET NULL;
ALTER TABLE course_clos ADD COLUMN IF NOT EXISTS eval_method TEXT NULL CHECK (eval_method IS NULL OR eval_method IN ('SCORE', 'INSTRUCTOR'));
ALTER TABLE course_clos ADD COLUMN IF NOT EXISTS pass_threshold_pct DOUBLE PRECISION NULL CHECK (pass_threshold_pct IS NULL OR (pass_threshold_pct >= 0 AND pass_threshold_pct <= 100));
ALTER TABLE course_clos ADD COLUMN IF NOT EXISTS is_required INTEGER NULL CHECK (is_required IS NULL OR is_required IN (0, 1));
ALTER TABLE course_clos ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE'));

ALTER TABLE curriculum_plos ADD COLUMN IF NOT EXISTS group_id TEXT NULL REFERENCES outcome_groups(id) ON DELETE SET NULL;
ALTER TABLE curriculum_plos ADD COLUMN IF NOT EXISTS aggregation_rule TEXT NULL CHECK (aggregation_rule IS NULL OR aggregation_rule IN ('ALL', 'ANY'));
ALTER TABLE curriculum_plos ADD COLUMN IF NOT EXISTS is_required INTEGER NULL CHECK (is_required IS NULL OR is_required IN (0, 1));
ALTER TABLE curriculum_plos ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE'));

-- 3. Monotonic stable sequence counters on courses & curricula (never renumber on reorder/delete)
ALTER TABLE courses ADD COLUMN IF NOT EXISTS outcome_seq_counter INTEGER NOT NULL DEFAULT 0;
ALTER TABLE curricula ADD COLUMN IF NOT EXISTS program_outcome_seq_counter INTEGER NOT NULL DEFAULT 0;

UPDATE courses c
SET outcome_seq_counter = GREATEST(
  COALESCE(c.outcome_seq_counter, 0),
  COALESCE((
    SELECT MAX(
      CASE
        WHEN cc.code ~ '[0-9]+$' THEN COALESCE(NULLIF(SUBSTRING(cc.code FROM '([0-9]+)$'), ''), '0')::INTEGER
        ELSE 0
      END
    )
    FROM course_clos cc
    WHERE cc.course_id = c.id
  ), 0),
  COALESCE((
    SELECT COUNT(*)::INTEGER
    FROM course_clos cc
    WHERE cc.course_id = c.id AND cc.course_version_id IS NULL
  ), 0)
)
WHERE EXISTS (SELECT 1 FROM course_clos cc WHERE cc.course_id = c.id);

UPDATE curricula cu
SET program_outcome_seq_counter = GREATEST(
  COALESCE(cu.program_outcome_seq_counter, 0),
  COALESCE((
    SELECT MAX(
      CASE
        WHEN cp.code ~ '[0-9]+$' THEN COALESCE(NULLIF(SUBSTRING(cp.code FROM '([0-9]+)$'), ''), '0')::INTEGER
        ELSE 0
      END
    )
    FROM curriculum_plos cp
    WHERE cp.curriculum_id = cu.id
  ), 0),
  COALESCE((
    SELECT COUNT(*)::INTEGER
    FROM curriculum_plos cp
    WHERE cp.curriculum_id = cu.id AND cp.curriculum_version_id IS NULL
  ), 0)
)
WHERE EXISTS (SELECT 1 FROM curriculum_plos cp WHERE cp.curriculum_id = cu.id);

-- 4. Single Source of Truth M:N Assessment Links + Backfill from legacy clo_id
CREATE TABLE IF NOT EXISTS outcome_assessment_links (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_version_id TEXT NULL REFERENCES course_versions(id) ON DELETE CASCADE,
  outcome_id TEXT NOT NULL REFERENCES course_clos(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('QUESTION', 'ASSIGNMENT', 'EXAM', 'COMPONENT', 'CLASS_ASSIGNMENT', 'CLASS_EXAM')),
  source_id TEXT NOT NULL,
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_outcome_assessment_link
  ON outcome_assessment_links(outcome_id, source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_oal_course_outcome
  ON outcome_assessment_links(course_id, outcome_id);
CREATE INDEX IF NOT EXISTS idx_oal_source
  ON outcome_assessment_links(source_type, source_id);

INSERT INTO outcome_assessment_links (id, course_id, course_version_id, outcome_id, source_type, source_id, created_by, created_at)
SELECT
  'oal_qb_' || qb.id,
  qb.course_id,
  NULL,
  qb.clo_id,
  'QUESTION',
  qb.id,
  qb.created_by,
  COALESCE(qb.updated_at, qb.created_at, '2026-09-01T00:00:00Z')
FROM question_bank_items qb
JOIN course_clos cc ON cc.id = qb.clo_id
WHERE qb.clo_id IS NOT NULL AND qb.clo_id <> '' AND qb.course_id IS NOT NULL AND qb.deleted_at IS NULL
ON CONFLICT (outcome_id, source_type, source_id) DO NOTHING;

INSERT INTO outcome_assessment_links (id, course_id, course_version_id, outcome_id, source_type, source_id, created_by, created_at)
SELECT
  'oal_ab_' || ab.id,
  ab.course_id,
  NULL,
  ab.clo_id,
  'ASSIGNMENT',
  ab.id,
  ab.created_by,
  COALESCE(ab.updated_at, ab.created_at, '2026-09-01T00:00:00Z')
FROM assignment_bank_items ab
JOIN course_clos cc ON cc.id = ab.clo_id
WHERE ab.clo_id IS NOT NULL AND ab.clo_id <> '' AND ab.course_id IS NOT NULL AND ab.deleted_at IS NULL
ON CONFLICT (outcome_id, source_type, source_id) DO NOTHING;

-- 5. Cohort-level Outcome Snapshot Config (isolates running cohorts from future curriculum edits)
CREATE TABLE IF NOT EXISTS cohort_outcome_configs (
  id TEXT PRIMARY KEY,
  cohort_id TEXT NOT NULL UNIQUE REFERENCES program_cohorts(id) ON DELETE CASCADE,
  source_curriculum_version_id TEXT NULL REFERENCES curriculum_versions(id) ON DELETE SET NULL,
  program_outcomes_json TEXT NOT NULL DEFAULT '[]',
  subject_outcomes_json TEXT NOT NULL DEFAULT '[]',
  program_subject_links_json TEXT NOT NULL DEFAULT '[]',
  assessment_links_json TEXT NOT NULL DEFAULT '[]',
  synced_at TEXT NOT NULL,
  synced_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);

-- 6. Student Class-Level Outcome Results, Locks & Immutable Audit Logs
CREATE TABLE IF NOT EXISTS student_course_outcome_results (
  id TEXT PRIMARY KEY,
  subject_class_id TEXT NOT NULL REFERENCES subject_classes(id) ON DELETE CASCADE,
  cohort_id TEXT NULL REFERENCES program_cohorts(id) ON DELETE SET NULL,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  outcome_id TEXT NOT NULL,
  eval_method TEXT NOT NULL CHECK (eval_method IN ('SCORE', 'INSTRUCTOR')),
  pass_threshold_pct DOUBLE PRECISION NULL,
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'NOT_EVALUATED'
    CHECK (status IN ('NOT_EVALUATED', 'INSUFFICIENT_DATA', 'PASSED', 'FAILED')),
  computed_pct DOUBLE PRECISION NULL,
  earned_points DOUBLE PRECISION NULL,
  max_points DOUBLE PRECISION NULL,
  manual_status TEXT NULL CHECK (manual_status IS NULL OR manual_status IN ('NOT_EVALUATED', 'PASSED', 'FAILED')),
  instructor_comment TEXT NOT NULL DEFAULT '',
  evidence_url TEXT NOT NULL DEFAULT '',
  evidence_name TEXT NOT NULL DEFAULT '',
  breakdown_json TEXT NOT NULL DEFAULT '[]',
  config_warning TEXT NULL,
  is_finalized INTEGER NOT NULL DEFAULT 0 CHECK (is_finalized IN (0, 1)),
  finalized_status TEXT NULL CHECK (finalized_status IS NULL OR finalized_status IN ('NOT_EVALUATED', 'INSUFFICIENT_DATA', 'PASSED', 'FAILED')),
  finalized_pct DOUBLE PRECISION NULL,
  has_source_drift INTEGER NOT NULL DEFAULT 0 CHECK (has_source_drift IN (0, 1)),
  drift_detail_json TEXT NULL,
  evaluated_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  evaluated_by_name TEXT NULL,
  evaluated_at TEXT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_class_outcome
  ON student_course_outcome_results(subject_class_id, student_id, outcome_id);
CREATE INDEX IF NOT EXISTS idx_scor_cohort_student
  ON student_course_outcome_results(cohort_id, student_id);
CREATE INDEX IF NOT EXISTS idx_scor_class
  ON student_course_outcome_results(subject_class_id);

CREATE TABLE IF NOT EXISTS class_outcome_locks (
  subject_class_id TEXT PRIMARY KEY REFERENCES subject_classes(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'FINALIZED')),
  finalized_at TEXT NULL,
  finalized_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  finalized_by_name TEXT NULL,
  reopen_reason TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outcome_evaluation_logs (
  id TEXT PRIMARY KEY,
  subject_class_id TEXT NOT NULL REFERENCES subject_classes(id) ON DELETE CASCADE,
  cohort_id TEXT NULL REFERENCES program_cohorts(id) ON DELETE SET NULL,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  outcome_id TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_status TEXT NULL,
  new_status TEXT NOT NULL,
  previous_pct DOUBLE PRECISION NULL,
  new_pct DOUBLE PRECISION NULL,
  reason TEXT NOT NULL DEFAULT '',
  actor_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_name TEXT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oel_class_created
  ON outcome_evaluation_logs(subject_class_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_oel_student_outcome
  ON outcome_evaluation_logs(subject_class_id, student_id, outcome_id, created_at DESC);

INSERT INTO schema_migrations (id, applied_at)
VALUES ('030_short_term_outcomes_evaluation', '2026-12-09T12:30:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
