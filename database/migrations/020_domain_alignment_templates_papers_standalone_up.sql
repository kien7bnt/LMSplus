-- Migration 020 UP: Bộ đề kiểm tra (exam_paper_sets), Mẫu bài kiểm tra cấp môn học (course_exam_templates),
-- và phân loại Lớp môn (COHORT_LINKED vs STANDALONE) + mở bài tập độc lập (assignment_bank_items.lesson_id NULLABLE).
BEGIN;

CREATE TABLE IF NOT EXISTS exam_paper_sets (
  id TEXT PRIMARY KEY,
  asset_id TEXT NULL REFERENCES resource_assets(id) ON DELETE SET NULL,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  bank_scope TEXT NOT NULL DEFAULT 'EXAM_BANK' CHECK (bank_scope IN ('TEACHING_BANK', 'EXAM_BANK')),
  blueprint_id TEXT NULL REFERENCES exam_blueprints(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER NOT NULL DEFAULT 45,
  pass_score_pct DOUBLE PRECISION NOT NULL DEFAULT 50,
  shuffle_questions INTEGER NOT NULL DEFAULT 1,
  total_questions INTEGER NOT NULL DEFAULT 0,
  total_points DOUBLE PRECISION NOT NULL DEFAULT 0,
  workflow_status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (workflow_status IN ('DRAFT', 'REVIEW', 'APPROVED', 'OFFICIAL', 'REJECTED', 'ARCHIVED')),
  created_by TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_exam_paper_sets_course
  ON exam_paper_sets(course_id, bank_scope, workflow_status, deleted_at);

CREATE TABLE IF NOT EXISTS exam_paper_set_questions (
  id TEXT PRIMARY KEY,
  paper_set_id TEXT NOT NULL REFERENCES exam_paper_sets(id) ON DELETE CASCADE,
  bank_question_id TEXT NOT NULL REFERENCES question_bank_items(id) ON DELETE RESTRICT,
  question_snapshot_json TEXT NOT NULL DEFAULT '{}',
  points DOUBLE PRECISION NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 10,
  CONSTRAINT uq_paper_set_question UNIQUE (paper_set_id, bank_question_id)
);
CREATE INDEX IF NOT EXISTS idx_paper_set_questions_set
  ON exam_paper_set_questions(paper_set_id, sort_order);

CREATE TABLE IF NOT EXISTS course_exam_templates (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  scope_type TEXT NOT NULL DEFAULT 'LESSON' CHECK (scope_type IN ('COURSE', 'TOPIC', 'CHAPTER', 'LESSON')),
  topic_id TEXT NULL,
  chapter_id TEXT NULL,
  lesson_id TEXT NULL,
  paper_set_id TEXT NULL REFERENCES exam_paper_sets(id) ON DELETE SET NULL,
  blueprint_id TEXT NULL REFERENCES exam_blueprints(id) ON DELETE SET NULL,
  question_ids_json TEXT NOT NULL DEFAULT '[]',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  time_limit_minutes INTEGER NOT NULL DEFAULT 30,
  max_attempts INTEGER NOT NULL DEFAULT 1,
  shuffle_questions INTEGER NOT NULL DEFAULT 1,
  scoring_policy TEXT NOT NULL DEFAULT 'HIGHEST' CHECK (scoring_policy IN ('HIGHEST', 'LATEST', 'AVERAGE')),
  pass_score_pct DOUBLE PRECISION NOT NULL DEFAULT 50,
  is_mandatory INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 10,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_by TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_course_exam_templates_course
  ON course_exam_templates(course_id, lesson_id, status, deleted_at);

ALTER TABLE class_exams ADD COLUMN IF NOT EXISTS source_template_id TEXT NULL;
ALTER TABLE class_exams ADD COLUMN IF NOT EXISTS paper_set_id TEXT NULL;
ALTER TABLE class_exams ADD COLUMN IF NOT EXISTS blueprint_id TEXT NULL;
CREATE INDEX IF NOT EXISTS idx_class_exams_source_tpl ON class_exams(subject_class_id, source_template_id);

ALTER TABLE subject_classes ADD COLUMN IF NOT EXISTS class_origin TEXT NOT NULL DEFAULT 'COHORT_LINKED';
ALTER TABLE subject_classes ADD COLUMN IF NOT EXISTS standalone_reason TEXT NOT NULL DEFAULT '';

UPDATE subject_classes
SET class_origin = CASE
  WHEN cohort_id IS NOT NULL AND TRIM(cohort_id) <> '' THEN 'COHORT_LINKED'
  ELSE 'STANDALONE'
END
WHERE class_origin = 'COHORT_LINKED'
  AND (cohort_id IS NULL OR TRIM(cohort_id) = '');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'subject_classes'::regclass
      AND conname = 'subject_classes_class_origin_check'
  ) THEN
    ALTER TABLE subject_classes
      ADD CONSTRAINT subject_classes_class_origin_check
      CHECK (class_origin IN ('COHORT_LINKED', 'STANDALONE'));
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'assignment_bank_items'
      AND column_name = 'lesson_id' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE assignment_bank_items ALTER COLUMN lesson_id DROP NOT NULL;
  END IF;
END $$;

INSERT INTO schema_migrations (id, applied_at)
VALUES ('020_domain_alignment_templates_papers_standalone', '2026-12-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
