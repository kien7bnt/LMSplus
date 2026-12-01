-- Migration 018 DOWN: Gỡ dấu migration 018_department_personnel_only (không kích hoạt lại bản ghi học viên không hợp lệ)
BEGIN;

DELETE FROM schema_migrations WHERE id = '018_department_personnel_only';

COMMIT;
