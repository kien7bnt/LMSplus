-- Migration 018 UP: Chỉ giữ nhân sự Cán bộ & Giáo viên trong department_memberships (PostgreSQL 18 / SQLite)
-- Nguyên tắc bảo toàn dữ liệu: chỉ tắt cờ hiệu lực (is_active = 0) đối với tài khoản ngoài nhóm cán bộ/giáo viên, không xóa bản ghi.
BEGIN;

UPDATE department_memberships
SET is_active = 0, updated_at = '2026-12-01T00:00:00Z'
WHERE is_active = 1
  AND user_id IN (
    SELECT u.id
    FROM users u
    WHERE NOT (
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
  );

INSERT INTO schema_migrations (id, applied_at)
VALUES ('018_department_personnel_only', '2026-12-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
