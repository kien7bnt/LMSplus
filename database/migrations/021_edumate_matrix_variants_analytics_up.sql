-- Migration 021 UP: Nâng cấp Ma trận 2D, Mã đề thi (exam_paper_variants),
-- Question Pool chống trùng đề & Thống kê định cỡ câu hỏi (Item Analysis) chuẩn EduMate.
BEGIN;

ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS usage_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS response_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS correct_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS actual_difficulty DOUBLE PRECISION NULL;
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS last_calibrated_at TEXT NULL;

ALTER TABLE exam_blueprints ADD COLUMN IF NOT EXISTS matrix_config_json TEXT NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS exam_paper_variants (
  id TEXT PRIMARY KEY,
  paper_set_id TEXT NOT NULL REFERENCES exam_paper_sets(id) ON DELETE CASCADE,
  variant_code TEXT NOT NULL,
  seed TEXT NOT NULL,
  question_order_json TEXT NOT NULL DEFAULT '[]',
  option_shuffles_json TEXT NOT NULL DEFAULT '{}',
  total_questions INTEGER NOT NULL DEFAULT 0,
  total_points DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_by TEXT NULL,
  created_at TEXT NOT NULL,
  CONSTRAINT uq_paper_set_variant_code UNIQUE (paper_set_id, variant_code)
);
CREATE INDEX IF NOT EXISTS idx_exam_paper_variants_set ON exam_paper_variants(paper_set_id, variant_code);

ALTER TABLE class_exams ADD COLUMN IF NOT EXISTS is_randomized_pool INTEGER NOT NULL DEFAULT 0;
ALTER TABLE class_exams ADD COLUMN IF NOT EXISTS questions_per_attempt INTEGER NULL;
ALTER TABLE class_exams ADD COLUMN IF NOT EXISTS max_question_overlap DOUBLE PRECISION NOT NULL DEFAULT 0.5;
ALTER TABLE class_exams ADD COLUMN IF NOT EXISTS shuffle_options INTEGER NOT NULL DEFAULT 1;

ALTER TABLE class_exam_attempts ADD COLUMN IF NOT EXISTS variant_code TEXT NULL;
ALTER TABLE class_exam_attempts ADD COLUMN IF NOT EXISTS option_shuffles_json TEXT NOT NULL DEFAULT '{}';

INSERT INTO schema_migrations (id, applied_at)
VALUES ('021_edumate_matrix_variants_analytics', '2026-12-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
