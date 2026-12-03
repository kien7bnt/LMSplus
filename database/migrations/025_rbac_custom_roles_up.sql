-- Migration 025 UP: Custom RBAC roles definition table
BEGIN;

CREATE TABLE IF NOT EXISTS rbac_roles (
  role_code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  data_scope_label TEXT NOT NULL DEFAULT 'Theo đơn vị / phạm vi được giao',
  base_role_key TEXT NULL,
  tone TEXT NOT NULL DEFAULT 'info',
  is_system INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rbac_roles_active
  ON rbac_roles(is_active, is_system);

INSERT INTO schema_migrations (id, applied_at)
VALUES ('025_rbac_custom_roles', '2026-12-02T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
