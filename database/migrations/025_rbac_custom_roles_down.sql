-- Migration 025 DOWN: Drop custom RBAC roles table
BEGIN;

DROP INDEX IF EXISTS idx_rbac_roles_active;
DROP TABLE IF EXISTS rbac_roles;

DELETE FROM schema_migrations WHERE id = '025_rbac_custom_roles';

COMMIT;
