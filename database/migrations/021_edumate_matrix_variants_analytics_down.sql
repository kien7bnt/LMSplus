-- Migration 021 DOWN: Gỡ bỏ nâng cấp Ma trận 2D, Mã đề thi và Item Analysis
BEGIN;

ALTER TABLE class_exam_attempts DROP COLUMN IF EXISTS option_shuffles_json;
ALTER TABLE class_exam_attempts DROP COLUMN IF EXISTS variant_code;

ALTER TABLE class_exams DROP COLUMN IF EXISTS shuffle_options;
ALTER TABLE class_exams DROP COLUMN IF EXISTS max_question_overlap;
ALTER TABLE class_exams DROP COLUMN IF EXISTS questions_per_attempt;
ALTER TABLE class_exams DROP COLUMN IF EXISTS is_randomized_pool;

DROP INDEX IF EXISTS idx_exam_paper_variants_set;
DROP TABLE IF EXISTS exam_paper_variants;

ALTER TABLE exam_blueprints DROP COLUMN IF EXISTS matrix_config_json;

ALTER TABLE question_bank_items DROP COLUMN IF EXISTS last_calibrated_at;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS actual_difficulty;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS correct_count;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS response_count;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS usage_count;

DELETE FROM schema_migrations WHERE id = '021_edumate_matrix_variants_analytics';

COMMIT;
