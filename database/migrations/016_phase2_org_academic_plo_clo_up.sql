-- Migration 016 UP: Phase 2 — Chuẩn hóa Tổ chức Khoa/Bộ môn, Chủ quản Môn học, CLO/PLO & Ma trận PLO–CLO
BEGIN;

ALTER TABLE courses ADD COLUMN IF NOT EXISTS published_version_id TEXT NULL;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS draft_source_version_id TEXT NULL;

CREATE TABLE IF NOT EXISTS department_memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  membership_type TEXT NOT NULL DEFAULT 'CONCURRENT'
    CHECK (membership_type IN ('PRIMARY', 'CONCURRENT')),
  position_title TEXT NOT NULL DEFAULT '',
  position_code TEXT NULL,
  effective_from TEXT NULL,
  effective_to TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  assigned_by TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dept_memberships_dept ON department_memberships(department_id, is_active);
CREATE INDEX IF NOT EXISTS idx_dept_memberships_user ON department_memberships(user_id, is_active);
CREATE UNIQUE INDEX IF NOT EXISTS uq_dept_membership_active_pair
  ON department_memberships(user_id, department_id) WHERE is_active = 1;
CREATE UNIQUE INDEX IF NOT EXISTS uq_dept_membership_primary_user
  ON department_memberships(user_id) WHERE membership_type = 'PRIMARY' AND is_active = 1;

CREATE TABLE IF NOT EXISTS course_department_relations (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('OWNER', 'CO_TEACHING', 'CONSUMER')),
  effective_from TEXT NULL,
  effective_to TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NULL,
  approved_by TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_course_dept_rel_dept
  ON course_department_relations(department_id, is_active, relation_type);
CREATE UNIQUE INDEX IF NOT EXISTS uq_course_dept_single_owner
  ON course_department_relations(course_id) WHERE relation_type = 'OWNER' AND is_active = 1;
CREATE UNIQUE INDEX IF NOT EXISTS uq_course_dept_active_pair
  ON course_department_relations(course_id, department_id, relation_type) WHERE is_active = 1;

CREATE TABLE IF NOT EXISTS course_ownership_transfers (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  from_department_id TEXT NULL REFERENCES departments(id) ON DELETE SET NULL,
  to_department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  effective_date TEXT NOT NULL,
  keep_previous_as_co_teaching INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'COMPLETED'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED')),
  requested_by TEXT NULL,
  requested_by_name TEXT NULL,
  approved_by TEXT NULL,
  approved_by_name TEXT NULL,
  approved_at TEXT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_course_transfers_crs ON course_ownership_transfers(course_id, created_at);

CREATE TABLE IF NOT EXISTS course_clos (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_version_id TEXT NULL REFERENCES course_versions(id) ON DELETE CASCADE,
  source_clo_id TEXT NULL,
  code TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  bloom_level TEXT NULL,
  assessment_level TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 10,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_course_clos_crs_ver ON course_clos(course_id, course_version_id, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS uq_course_clos_draft_code
  ON course_clos(course_id, UPPER(code)) WHERE course_version_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_course_clos_ver_code
  ON course_clos(course_version_id, UPPER(code)) WHERE course_version_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS curriculum_plos (
  id TEXT PRIMARY KEY,
  curriculum_id TEXT NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
  curriculum_version_id TEXT NULL REFERENCES curriculum_versions(id) ON DELETE CASCADE,
  source_plo_id TEXT NULL,
  code TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  assessment_level TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 10,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_curriculum_plos_curr_ver
  ON curriculum_plos(curriculum_id, curriculum_version_id, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS uq_curriculum_plos_draft_code
  ON curriculum_plos(curriculum_id, UPPER(code)) WHERE curriculum_version_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_curriculum_plos_ver_code
  ON curriculum_plos(curriculum_version_id, UPPER(code)) WHERE curriculum_version_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS plo_clo_mappings (
  id TEXT PRIMARY KEY,
  curriculum_id TEXT NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
  curriculum_version_id TEXT NULL REFERENCES curriculum_versions(id) ON DELETE CASCADE,
  plo_id TEXT NOT NULL REFERENCES curriculum_plos(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_version_id TEXT NULL REFERENCES course_versions(id) ON DELETE SET NULL,
  clo_id TEXT NOT NULL REFERENCES course_clos(id) ON DELETE CASCADE,
  mapping_level TEXT NOT NULL CHECK (mapping_level IN ('I', 'R', 'M')),
  contribution_weight REAL NULL,
  evidence TEXT NOT NULL DEFAULT '',
  assessment_method TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_plo_clo_curr_ver ON plo_clo_mappings(curriculum_id, curriculum_version_id);
CREATE INDEX IF NOT EXISTS idx_plo_clo_plo ON plo_clo_mappings(plo_id);
CREATE INDEX IF NOT EXISTS idx_plo_clo_clo ON plo_clo_mappings(clo_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plo_clo_draft
  ON plo_clo_mappings(curriculum_id, plo_id, clo_id) WHERE curriculum_version_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_plo_clo_ver
  ON plo_clo_mappings(curriculum_version_id, plo_id, clo_id) WHERE curriculum_version_id IS NOT NULL;

-- Backfill an toàn tương thích ngược từ dữ liệu hiện hữu (chỉ cán bộ & giáo viên, loại trừ học viên)
INSERT INTO department_memberships (
  id, user_id, department_id, membership_type, position_title, effective_from, is_active, created_at, updated_at
)
SELECT
  'dm_' || u.id || '_' || u.department_id,
  u.id,
  u.department_id,
  'PRIMARY',
  CASE
    WHEN u.roles_json LIKE '%HEAD_OF_DEPARTMENT%' THEN 'Trưởng bộ môn'
    WHEN u.roles_json LIKE '%ACADEMIC_STAFF%' THEN 'Giáo vụ đơn vị'
    WHEN u.roles_json LIKE '%INSTRUCTOR%' THEN 'Giảng viên'
    WHEN u.roles_json LIKE '%TEACHING_ASSISTANT%' OR u.roles_json LIKE '%ASSISTANT%' THEN 'Trợ giảng'
    ELSE ''
  END,
  '2026-09-01',
  CASE WHEN COALESCE(u.is_active, 1) = 1 THEN 1 ELSE 0 END,
  '2026-09-01T00:00:00Z',
  '2026-09-01T00:00:00Z'
FROM users u
JOIN departments d ON d.id = u.department_id
WHERE u.department_id IS NOT NULL AND u.department_id <> ''
  AND (
    COALESCE(u.roles_json, '') LIKE '%"SUPER_ADMIN"%' OR
    COALESCE(u.roles_json, '') LIKE '%"ADMIN"%' OR
    COALESCE(u.roles_json, '') LIKE '%"ACADEMIC_STAFF"%' OR
    COALESCE(u.roles_json, '') LIKE '%"HEAD_OF_DEPARTMENT"%' OR
    COALESCE(u.roles_json, '') LIKE '%"INSTRUCTOR"%' OR
    COALESCE(u.roles_json, '') LIKE '%"TEACHING_ASSISTANT"%' OR
    COALESCE(u.roles_json, '') LIKE '%"ASSISTANT"%' OR
    COALESCE(u.roles_json, '') LIKE '%"CONTENT_ADMIN"%' OR
    COALESCE(u.roles_json, '') LIKE '%"FINANCE"%' OR
    COALESCE(u.roles_json, '') LIKE '%"AUDITOR"%'
  )
  AND NOT EXISTS (
    SELECT 1 FROM department_memberships dm WHERE dm.user_id = u.id AND dm.department_id = u.department_id AND dm.is_active = 1
  )
  AND NOT EXISTS (
    SELECT 1 FROM department_memberships dm2 WHERE dm2.user_id = u.id AND dm2.membership_type = 'PRIMARY' AND dm2.is_active = 1
  )
ON CONFLICT DO NOTHING;

INSERT INTO course_department_relations (
  id, course_id, department_id, relation_type, effective_from, is_active, note, created_at, updated_at
)
SELECT
  'cdr_owner_' || c.id,
  c.id,
  c.department_id,
  'OWNER',
  COALESCE(c.created_at, '2026-09-01T00:00:00Z'),
  1,
  'Đồng bộ chủ quản từ dữ liệu hiện hữu',
  COALESCE(c.created_at, '2026-09-01T00:00:00Z'),
  COALESCE(c.updated_at, '2026-09-01T00:00:00Z')
FROM courses c
JOIN departments d ON d.id = c.department_id
WHERE c.department_id IS NOT NULL AND c.department_id <> ''
ON CONFLICT DO NOTHING;

UPDATE courses
SET published_version_id = (
  SELECT cv.id FROM course_versions cv
  WHERE cv.course_id = courses.id AND cv.status = 'PUBLISHED'
  ORDER BY cv.version_number DESC LIMIT 1
)
WHERE published_version_id IS NULL;

INSERT INTO schema_migrations (id, applied_at)
VALUES ('016_phase2_org_academic_plo_clo', '2026-12-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
