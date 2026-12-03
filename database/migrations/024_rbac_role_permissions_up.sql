-- Migration 024 UP: Persistent RBAC role permissions matrix
BEGIN;

CREATE TABLE IF NOT EXISTS rbac_role_permissions (
  role_code TEXT NOT NULL,
  permission_key TEXT NOT NULL,
  granted INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (role_code, permission_key)
);

CREATE INDEX IF NOT EXISTS idx_rbac_role_permissions_role
  ON rbac_role_permissions(role_code, granted);

INSERT INTO schema_migrations (id, applied_at)
VALUES ('024_rbac_role_permissions', '2026-12-02T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
