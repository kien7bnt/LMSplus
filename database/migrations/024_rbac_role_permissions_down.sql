-- Migration 024 DOWN: Drop RBAC role permissions matrix table
BEGIN;

DROP INDEX IF EXISTS idx_rbac_role_permissions_role;
DROP TABLE IF EXISTS rbac_role_permissions;

DELETE FROM schema_migrations WHERE id = '024_rbac_role_permissions';

COMMIT;
