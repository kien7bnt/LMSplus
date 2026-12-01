-- Migration 020 DOWN: Gỡ bỏ bảng bộ đề, mẫu kiểm tra cấp môn học và cột mở rộng lớp độc lập
BEGIN;

ALTER TABLE subject_classes DROP CONSTRAINT IF EXISTS subject_classes_class_origin_check;
ALTER TABLE subject_classes DROP COLUMN IF EXISTS standalone_reason;
ALTER TABLE subject_classes DROP COLUMN IF EXISTS class_origin;

DROP INDEX IF EXISTS idx_class_exams_source_tpl;
ALTER TABLE class_exams DROP COLUMN IF EXISTS blueprint_id;
ALTER TABLE class_exams DROP COLUMN IF EXISTS paper_set_id;
ALTER TABLE class_exams DROP COLUMN IF EXISTS source_template_id;

DROP TABLE IF EXISTS course_exam_templates;
DROP TABLE IF EXISTS exam_paper_set_questions;
DROP TABLE IF EXISTS exam_paper_sets;

DELETE FROM schema_migrations WHERE id = '020_domain_alignment_templates_papers_standalone';

COMMIT;
