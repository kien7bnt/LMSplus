-- Migration 017 UP: Phase 3 — Teaching Bank vs Exam Bank, Independent Asset Core, Multi-Lesson Links & Configurable Workflow Engine
BEGIN;

-- 1. Mở rộng tương thích cho 3 bảng Ngân hàng hiện hữu (Additive only)
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS bank_scope TEXT NOT NULL DEFAULT 'TEACHING_BANK';
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS asset_id TEXT NULL;
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS workflow_status TEXT NOT NULL DEFAULT 'OFFICIAL';
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS clo_id TEXT NULL;
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS bloom_level TEXT NULL;
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS current_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE assignment_bank_items ADD COLUMN IF NOT EXISTS bank_scope TEXT NOT NULL DEFAULT 'TEACHING_BANK';
ALTER TABLE assignment_bank_items ADD COLUMN IF NOT EXISTS asset_id TEXT NULL;
ALTER TABLE assignment_bank_items ADD COLUMN IF NOT EXISTS workflow_status TEXT NOT NULL DEFAULT 'OFFICIAL';
ALTER TABLE assignment_bank_items ADD COLUMN IF NOT EXISTS clo_id TEXT NULL;
ALTER TABLE assignment_bank_items ADD COLUMN IF NOT EXISTS current_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE learning_resources ADD COLUMN IF NOT EXISTS bank_scope TEXT NOT NULL DEFAULT 'TEACHING_BANK';
ALTER TABLE learning_resources ADD COLUMN IF NOT EXISTS asset_id TEXT NULL;
ALTER TABLE learning_resources ADD COLUMN IF NOT EXISTS workflow_status TEXT NOT NULL DEFAULT 'OFFICIAL';
ALTER TABLE learning_resources ADD COLUMN IF NOT EXISTS current_version INTEGER NOT NULL DEFAULT 1;

-- 2. Cấu hình Workflow Engine thống nhất theo phạm vi Ngân hàng & loại học liệu (§4.13)
CREATE TABLE IF NOT EXISTS workflow_configs (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  bank_scope TEXT NOT NULL CHECK (bank_scope IN ('TEACHING_BANK', 'EXAM_BANK')),
  asset_kind TEXT NOT NULL DEFAULT 'ALL',
  department_id TEXT NULL REFERENCES departments(id) ON DELETE SET NULL,
  required_levels INTEGER NOT NULL DEFAULT 1 CHECK (required_levels IN (1, 2, 3)),
  level_roles_json TEXT NOT NULL DEFAULT '[]',
  require_official_release INTEGER NOT NULL DEFAULT 1,
  enforce_official_for_exam INTEGER NOT NULL DEFAULT 1,
  allow_self_approve INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wf_configs_scope ON workflow_configs(bank_scope, asset_kind, is_active);

-- 3. Asset Core: Thực thể học liệu & tài nguyên độc lập dùng chung cho Teaching Bank & Exam Bank (§4.11 & §4.12)
CREATE TABLE IF NOT EXISTS resource_assets (
  id TEXT PRIMARY KEY,
  asset_code TEXT NOT NULL,
  bank_scope TEXT NOT NULL DEFAULT 'TEACHING_BANK' CHECK (bank_scope IN ('TEACHING_BANK', 'EXAM_BANK')),
  asset_kind TEXT NOT NULL CHECK (asset_kind IN (
    'RESOURCE', 'VIDEO', 'PDF', 'FILE', 'LINK',
    'PRACTICE_QUESTION', 'EXAM_QUESTION', 'ASSIGNMENT', 'QUIZ',
    'EXAM_MATRIX', 'EXAM_PAPER_SET'
  )),
  course_id TEXT NULL REFERENCES courses(id) ON DELETE SET NULL,
  department_id TEXT NULL REFERENCES departments(id) ON DELETE SET NULL,
  owner_user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  legacy_table TEXT NULL,
  legacy_id TEXT NULL,
  source_asset_id TEXT NULL,
  source_version_id TEXT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  clo_id TEXT NULL,
  bloom_level TEXT NULL CHECK (bloom_level IS NULL OR bloom_level IN ('REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE')),
  difficulty TEXT NULL CHECK (difficulty IS NULL OR difficulty IN ('EASY', 'MEDIUM', 'HARD')),
  tags_json TEXT NOT NULL DEFAULT '[]',
  current_version_number INTEGER NOT NULL DEFAULT 1,
  latest_version_id TEXT NULL,
  official_version_id TEXT NULL,
  workflow_status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (workflow_status IN ('DRAFT', 'REVIEW', 'APPROVED', 'OFFICIAL', 'REJECTED', 'ARCHIVED')),
  workflow_config_id TEXT NULL REFERENCES workflow_configs(id) ON DELETE SET NULL,
  current_approval_level INTEGER NOT NULL DEFAULT 0,
  required_approval_levels INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NULL,
  approved_by TEXT NULL,
  official_published_by TEXT NULL,
  submitted_at TEXT NULL,
  approved_at TEXT NULL,
  official_published_at TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_resource_assets_scope ON resource_assets(bank_scope, asset_kind, workflow_status, deleted_at);
CREATE INDEX IF NOT EXISTS idx_resource_assets_course ON resource_assets(course_id, bank_scope, deleted_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_resource_assets_legacy
  ON resource_assets(legacy_table, legacy_id) WHERE legacy_table IS NOT NULL AND legacy_id IS NOT NULL;

-- 4. Lịch sử phiên bản từng Asset (§4.12)
CREATE TABLE IF NOT EXISTS resource_asset_versions (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  version_label TEXT NOT NULL,
  content_snapshot_json TEXT NOT NULL DEFAULT '{}',
  change_note TEXT NOT NULL DEFAULT '',
  workflow_status TEXT NOT NULL DEFAULT 'DRAFT',
  created_by TEXT NULL,
  created_by_name TEXT NULL,
  created_at TEXT NOT NULL,
  CONSTRAINT uq_resource_asset_ver UNIQUE (asset_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_asset_versions_asset ON resource_asset_versions(asset_id, version_number);

-- 5. Liên kết N:N Tài nguyên <-> Nhiều Bài học với vai trò, thứ tự, phiên bản & người gắn (§4.12)
CREATE TABLE IF NOT EXISTS lesson_resource_links (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
  asset_version_id TEXT NULL REFERENCES resource_asset_versions(id) ON DELETE SET NULL,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  share_mode TEXT NOT NULL DEFAULT 'LINK_USE' CHECK (share_mode IN ('LINK_USE', 'INDEPENDENT_COPY', 'CO_AUTHOR')),
  resource_role TEXT NOT NULL DEFAULT 'LEARNING_MATERIAL'
    CHECK (resource_role IN ('PRIMARY', 'LEARNING_MATERIAL', 'REFERENCE', 'PRACTICE', 'ASSIGNMENT', 'ASSESSMENT')),
  usage_type TEXT NOT NULL DEFAULT 'MANDATORY' CHECK (usage_type IN ('MANDATORY', 'REFERENCE')),
  sort_order INTEGER NOT NULL DEFAULT 10,
  linked_by TEXT NULL,
  linked_by_name TEXT NULL,
  linked_at TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_lesson_res_links_lesson ON lesson_resource_links(lesson_id, is_active, sort_order);
CREATE INDEX IF NOT EXISTS idx_lesson_res_links_asset ON lesson_resource_links(asset_id, is_active);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lesson_asset_active
  ON lesson_resource_links(lesson_id, asset_id) WHERE is_active = 1;

-- 6. Phân quyền chi tiết tài nguyên: OWNER / CO_AUTHOR / CONTRIBUTOR / CONSUMER / APPROVER (§4.12)
CREATE TABLE IF NOT EXISTS resource_permissions (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('USER', 'DEPARTMENT')),
  subject_id TEXT NOT NULL,
  permission_role TEXT NOT NULL CHECK (permission_role IN ('OWNER', 'CO_AUTHOR', 'CONTRIBUTOR', 'CONSUMER', 'APPROVER')),
  share_mode TEXT NOT NULL DEFAULT 'LINK_USE' CHECK (share_mode IN ('LINK_USE', 'INDEPENDENT_COPY', 'CO_AUTHOR')),
  granted_by TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_res_perms_asset ON resource_permissions(asset_id, is_active);
CREATE INDEX IF NOT EXISTS idx_res_perms_subject ON resource_permissions(subject_type, subject_id, is_active);
CREATE UNIQUE INDEX IF NOT EXISTS uq_res_perm_active
  ON resource_permissions(asset_id, subject_type, subject_id, permission_role) WHERE is_active = 1;

-- 7. Nhật ký chuyển trạng thái Workflow chung (§4.13)
CREATE TABLE IF NOT EXISTS resource_workflow_logs (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
  asset_version_number INTEGER NOT NULL DEFAULT 1,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  action TEXT NOT NULL,
  approval_level INTEGER NOT NULL DEFAULT 0,
  comment TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL DEFAULT '',
  actor_roles_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_res_wf_logs_asset ON resource_workflow_logs(asset_id, created_at);

-- 8. Ma trận đề thi trong Kho thi (EXAM_BANK) dùng chung Asset Core (§4.11)
CREATE TABLE IF NOT EXISTS exam_blueprints (
  id TEXT PRIMARY KEY,
  asset_id TEXT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER NOT NULL DEFAULT 45,
  total_questions INTEGER NOT NULL DEFAULT 0,
  total_points DOUBLE PRECISION NOT NULL DEFAULT 10,
  rules_json TEXT NOT NULL DEFAULT '[]',
  workflow_status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (workflow_status IN ('DRAFT', 'REVIEW', 'APPROVED', 'OFFICIAL', 'REJECTED', 'ARCHIVED')),
  created_by TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_exam_blueprints_course ON exam_blueprints(course_id, workflow_status, deleted_at);

-- 9. Seed Workflow Config mặc định & Backfill an toàn từ dữ liệu hiện hữu
INSERT INTO workflow_configs (
  id, code, name, bank_scope, asset_kind, department_id, required_levels, level_roles_json,
  require_official_release, enforce_official_for_exam, allow_self_approve, is_active, created_at, updated_at
) VALUES
  (
    'wf_teaching_default',
    'WF_TEACHING_DEFAULT',
    'Quy trình Duyệt Học liệu Giảng dạy (1 cấp + Công bố)',
    'TEACHING_BANK',
    'ALL',
    NULL,
    1,
    '[{"level":1,"label":"Trưởng bộ môn / Phòng Đào tạo duyệt chuyên môn","roles":["HEAD_OF_DEPARTMENT","ACADEMIC_STAFF","ADMIN","SUPER_ADMIN"]}]',
    1,
    0,
    0,
    1,
    '2026-09-01T00:00:00Z',
    '2026-09-01T00:00:00Z'
  ),
  (
    'wf_exam_strict',
    'WF_EXAM_STRICT',
    'Quy trình Thẩm định & Niêm phong Kho Đề thi (2 cấp + Công bố Chính thức)',
    'EXAM_BANK',
    'ALL',
    NULL,
    2,
    '[{"level":1,"label":"Trưởng bộ môn thẩm định chuyên môn & CLO","roles":["HEAD_OF_DEPARTMENT","ADMIN","SUPER_ADMIN"]},{"level":2,"label":"Phòng Đào tạo / Khảo thí duyệt đưa vào Kho thi","roles":["ACADEMIC_STAFF","ADMIN","SUPER_ADMIN"]}]',
    1,
    1,
    0,
    1,
    '2026-09-01T00:00:00Z',
    '2026-09-01T00:00:00Z'
  )
ON CONFLICT DO NOTHING;

-- Backfill idempotent học liệu / câu hỏi / bài tập hiện hữu vào Asset Core
INSERT INTO resource_assets (
  id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
  legacy_table, legacy_id, title, description, difficulty, tags_json,
  current_version_number, workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
  created_by, created_at, updated_at, official_published_at
)
SELECT
  'ast_qb_' || qb.id,
  'QB-' || SUBSTR(UPPER(qb.id), 1, 24),
  COALESCE(qb.bank_scope, 'TEACHING_BANK'),
  CASE WHEN COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'EXAM_BANK' THEN 'EXAM_QUESTION' ELSE 'PRACTICE_QUESTION' END,
  qb.course_id,
  c.department_id,
  qb.created_by,
  'question_bank_items',
  qb.id,
  SUBSTR(COALESCE(qb.prompt, 'Câu hỏi ngân hàng'), 1, 180),
  COALESCE(qb.explanation, ''),
  CASE WHEN qb.difficulty IN ('EASY', 'MEDIUM', 'HARD') THEN qb.difficulty ELSE 'MEDIUM' END,
  COALESCE(qb.tags_json, '[]'),
  1,
  COALESCE(qb.workflow_status, 'OFFICIAL'),
  CASE WHEN COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'EXAM_BANK' THEN 'wf_exam_strict' ELSE 'wf_teaching_default' END,
  CASE WHEN COALESCE(qb.workflow_status, 'OFFICIAL') IN ('APPROVED', 'OFFICIAL') THEN (CASE WHEN COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'EXAM_BANK' THEN 2 ELSE 1 END) ELSE 0 END,
  CASE WHEN COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'EXAM_BANK' THEN 2 ELSE 1 END,
  qb.created_by,
  COALESCE(qb.created_at, '2026-09-01T00:00:00Z'),
  COALESCE(qb.updated_at, '2026-09-01T00:00:00Z'),
  COALESCE(qb.updated_at, '2026-09-01T00:00:00Z')
FROM question_bank_items qb
LEFT JOIN courses c ON c.id = qb.course_id
WHERE qb.deleted_at IS NULL
ON CONFLICT DO NOTHING;

UPDATE question_bank_items SET asset_id = 'ast_qb_' || id WHERE asset_id IS NULL AND deleted_at IS NULL;

INSERT INTO resource_assets (
  id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
  legacy_table, legacy_id, title, description, tags_json,
  current_version_number, workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
  created_by, created_at, updated_at, official_published_at
)
SELECT
  'ast_ab_' || ab.id,
  'AB-' || SUBSTR(UPPER(ab.id), 1, 24),
  COALESCE(ab.bank_scope, 'TEACHING_BANK'),
  'ASSIGNMENT',
  ab.course_id,
  c.department_id,
  ab.created_by,
  'assignment_bank_items',
  ab.id,
  ab.title,
  COALESCE(ab.description, ''),
  COALESCE(ab.tags_json, '[]'),
  1,
  COALESCE(ab.workflow_status, 'OFFICIAL'),
  'wf_teaching_default',
  1,
  1,
  ab.created_by,
  COALESCE(ab.created_at, '2026-09-01T00:00:00Z'),
  COALESCE(ab.updated_at, '2026-09-01T00:00:00Z'),
  COALESCE(ab.updated_at, '2026-09-01T00:00:00Z')
FROM assignment_bank_items ab
LEFT JOIN courses c ON c.id = ab.course_id
WHERE ab.deleted_at IS NULL
ON CONFLICT DO NOTHING;

UPDATE assignment_bank_items SET asset_id = 'ast_ab_' || id WHERE asset_id IS NULL AND deleted_at IS NULL;

INSERT INTO resource_assets (
  id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
  legacy_table, legacy_id, title, description, tags_json,
  current_version_number, workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
  created_by, created_at, updated_at, official_published_at
)
SELECT
  'ast_res_' || lr.id,
  'RES-' || SUBSTR(UPPER(lr.id), 1, 10),
  COALESCE(lr.bank_scope, 'TEACHING_BANK'),
  CASE WHEN lr.resource_type IN ('VIDEO','PDF','FILE','LINK') THEN lr.resource_type ELSE 'RESOURCE' END,
  lr.course_id,
  c.department_id,
  lr.created_by,
  'learning_resources',
  lr.id,
  lr.title,
  COALESCE(lr.description, ''),
  COALESCE(lr.tags_json, '[]'),
  1,
  COALESCE(lr.workflow_status, 'OFFICIAL'),
  'wf_teaching_default',
  1,
  1,
  lr.created_by,
  COALESCE(lr.created_at, '2026-09-01T00:00:00Z'),
  COALESCE(lr.updated_at, '2026-09-01T00:00:00Z'),
  COALESCE(lr.updated_at, '2026-09-01T00:00:00Z')
FROM learning_resources lr
LEFT JOIN courses c ON c.id = lr.course_id
WHERE lr.class_id IS NULL AND lr.deleted_at IS NULL
ON CONFLICT DO NOTHING;

UPDATE learning_resources SET asset_id = 'ast_res_' || id WHERE asset_id IS NULL AND class_id IS NULL AND deleted_at IS NULL;

INSERT INTO resource_asset_versions (
  id, asset_id, version_number, version_label, change_note, workflow_status, created_by, created_at
)
SELECT
  'av_' || ra.id || '_v1',
  ra.id,
  1,
  'v1',
  'Khởi tạo phiên bản chuẩn từ dữ liệu hiện hữu',
  ra.workflow_status,
  ra.created_by,
  ra.created_at
FROM resource_assets ra
WHERE 1 = 1
ON CONFLICT DO NOTHING;

UPDATE resource_assets
SET latest_version_id = 'av_' || id || '_v1',
    official_version_id = CASE WHEN workflow_status = 'OFFICIAL' THEN 'av_' || id || '_v1' ELSE NULL END
WHERE latest_version_id IS NULL;

INSERT INTO lesson_resource_links (
  id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role, usage_type, sort_order, linked_by, linked_at, is_active
)
SELECT 'lrl_qb_' || qb.id, ra.id, av.id, c.id, l.id,
       'LINK_USE', 'PRACTICE', 'MANDATORY', 10, qb.created_by, COALESCE(qb.created_at, '2026-09-01T00:00:00Z'), 1
FROM question_bank_items qb
JOIN resource_assets ra ON ra.id = 'ast_qb_' || qb.id
JOIN resource_asset_versions av ON av.id = 'av_ast_qb_' || qb.id || '_v1'
JOIN courses c ON c.id = qb.course_id
JOIN lessons l ON l.id = qb.lesson_id
WHERE qb.deleted_at IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO lesson_resource_links (
  id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role, usage_type, sort_order, linked_by, linked_at, is_active
)
SELECT 'lrl_ab_' || ab.id, ra.id, av.id, c.id, l.id,
       'LINK_USE', 'ASSIGNMENT', CASE WHEN COALESCE(ab.is_mandatory, 1) = 1 THEN 'MANDATORY' ELSE 'REFERENCE' END,
       20, ab.created_by, COALESCE(ab.created_at, '2026-09-01T00:00:00Z'), 1
FROM assignment_bank_items ab
JOIN resource_assets ra ON ra.id = 'ast_ab_' || ab.id
JOIN resource_asset_versions av ON av.id = 'av_ast_ab_' || ab.id || '_v1'
JOIN courses c ON c.id = ab.course_id
JOIN lessons l ON l.id = ab.lesson_id
WHERE ab.deleted_at IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO lesson_resource_links (
  id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role, usage_type, sort_order, linked_by, linked_at, is_active
)
SELECT 'lrl_res_' || lr.id, ra.id, av.id, c.id, l.id,
       'LINK_USE', 'LEARNING_MATERIAL', COALESCE(lr.usage_type, 'MANDATORY'),
       10, lr.created_by, COALESCE(lr.created_at, '2026-09-01T00:00:00Z'), 1
FROM learning_resources lr
JOIN resource_assets ra ON ra.id = 'ast_res_' || lr.id
JOIN resource_asset_versions av ON av.id = 'av_ast_res_' || lr.id || '_v1'
JOIN courses c ON c.id = lr.course_id
JOIN lessons l ON l.id = lr.lesson_id
WHERE lr.class_id IS NULL AND lr.deleted_at IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO schema_migrations (id, applied_at)
VALUES ('017_phase3_asset_core_banks_workflow', '2026-12-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
