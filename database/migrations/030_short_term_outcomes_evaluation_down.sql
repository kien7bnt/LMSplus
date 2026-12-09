-- Migration 030 DOWN: Revert Short-Term Outcomes tables & extension columns
-- NOTE (§5): Do NOT run on production with live evaluation data without backing up and archiving outcome records first.
BEGIN;

DROP TABLE IF EXISTS outcome_evaluation_logs;
DROP TABLE IF EXISTS class_outcome_locks;
DROP TABLE IF EXISTS student_course_outcome_results;
DROP TABLE IF EXISTS cohort_outcome_configs;
DROP TABLE IF EXISTS outcome_assessment_links;

ALTER TABLE curricula DROP COLUMN IF EXISTS program_outcome_seq_counter;
ALTER TABLE courses DROP COLUMN IF EXISTS outcome_seq_counter;

ALTER TABLE curriculum_plos DROP COLUMN IF EXISTS status;
ALTER TABLE curriculum_plos DROP COLUMN IF EXISTS is_required;
ALTER TABLE curriculum_plos DROP COLUMN IF EXISTS aggregation_rule;
ALTER TABLE curriculum_plos DROP COLUMN IF EXISTS group_id CASCADE;

ALTER TABLE course_clos DROP COLUMN IF EXISTS status;
ALTER TABLE course_clos DROP COLUMN IF EXISTS is_required;
ALTER TABLE course_clos DROP COLUMN IF EXISTS pass_threshold_pct;
ALTER TABLE course_clos DROP COLUMN IF EXISTS eval_method;
ALTER TABLE course_clos DROP COLUMN IF EXISTS group_id CASCADE;

DROP TABLE IF EXISTS outcome_groups;

DELETE FROM schema_migrations WHERE id = '030_short_term_outcomes_evaluation';

COMMIT;
