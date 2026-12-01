-- Migration 016 DOWN: Rollback Phase 2 — Tổ chức, Chủ quản Môn học, CLO/PLO & Ma trận PLO–CLO
BEGIN;

DROP INDEX IF EXISTS uq_plo_clo_ver;
DROP INDEX IF EXISTS uq_plo_clo_draft;
DROP INDEX IF EXISTS idx_plo_clo_clo;
DROP INDEX IF EXISTS idx_plo_clo_plo;
DROP INDEX IF EXISTS idx_plo_clo_curr_ver;
DROP TABLE IF EXISTS plo_clo_mappings;

DROP INDEX IF EXISTS uq_curriculum_plos_ver_code;
DROP INDEX IF EXISTS uq_curriculum_plos_draft_code;
DROP INDEX IF EXISTS idx_curriculum_plos_curr_ver;
DROP TABLE IF EXISTS curriculum_plos;

DROP INDEX IF EXISTS uq_course_clos_ver_code;
DROP INDEX IF EXISTS uq_course_clos_draft_code;
DROP INDEX IF EXISTS idx_course_clos_crs_ver;
DROP TABLE IF EXISTS course_clos;

DROP INDEX IF EXISTS idx_course_transfers_crs;
DROP TABLE IF EXISTS course_ownership_transfers;

DROP INDEX IF EXISTS uq_course_dept_active_pair;
DROP INDEX IF EXISTS uq_course_dept_single_owner;
DROP INDEX IF EXISTS idx_course_dept_rel_dept;
DROP TABLE IF EXISTS course_department_relations;

DROP INDEX IF EXISTS uq_dept_membership_primary_user;
DROP INDEX IF EXISTS uq_dept_membership_active_pair;
DROP INDEX IF EXISTS idx_dept_memberships_user;
DROP INDEX IF EXISTS idx_dept_memberships_dept;
DROP TABLE IF EXISTS department_memberships;

ALTER TABLE courses DROP COLUMN IF EXISTS draft_source_version_id;
ALTER TABLE courses DROP COLUMN IF EXISTS published_version_id;

DELETE FROM schema_migrations WHERE id = '016_phase2_org_academic_plo_clo';

COMMIT;
