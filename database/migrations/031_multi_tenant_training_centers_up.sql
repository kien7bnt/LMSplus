-- Migration 031 UP: Multi-Tenant Architecture for Independent Short-Term Training Centers
-- Idempotent for repeated PostgreSQL 18 startup execution.
BEGIN;

-- 1. Tenants (Training Centers) & Multi-Center Memberships
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL DEFAULT '',
  center_type TEXT NOT NULL DEFAULT 'SHORT_TERM'
    CHECK (center_type IN ('SHORT_TERM', 'LANGUAGE', 'IT_BOOTCAMP', 'VOCATIONAL', 'CORPORATE')),
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  settings_json TEXT NOT NULL DEFAULT '{}',
  max_active_students INTEGER NOT NULL DEFAULT 2000,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tenants_active ON tenants(is_active, LOWER(name));

INSERT INTO tenants (
  id, code, name, short_name, center_type, contact_email, contact_phone, address,
  timezone, settings_json, max_active_students, is_active, created_at, updated_at
) VALUES (
  'ten_default',
  'DEFAULT',
  'Trung tâm Đào tạo LMSPLUS',
  'LMSPLUS',
  'SHORT_TERM',
  'daotao@lmsplus.edu.vn',
  '',
  'Cơ sở trung tâm mặc định',
  'Asia/Ho_Chi_Minh',
  '{"rolling_intake_enabled":true,"default_delivery_mode":"HYBRID","default_minutes_per_period":45,"attendance_warning_pct":80,"late_counts_as_present":true,"excused_in_denominator":false,"auto_outcome_certificate":true,"short_term_mode":true,"currency":"VND"}',
  5000,
  1,
  '2026-09-01T00:00:00Z',
  '2026-09-01T00:00:00Z'
) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_tenant_memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  roles_json TEXT NOT NULL DEFAULT '[]',
  is_primary INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CONSTRAINT uq_user_tenant_membership UNIQUE (user_id, tenant_id)
);
CREATE INDEX IF NOT EXISTS idx_utm_user ON user_tenant_memberships(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_utm_tenant ON user_tenant_memberships(tenant_id, is_active);

-- 2. Add tenant_id column + indexes to all tenant-autonomous domain root tables
ALTER TABLE users ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE departments ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE courses ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE curricula ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE program_cohorts ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE subject_classes ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE campuses ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE classrooms ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE shift_presets ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE academic_holidays ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE certificate_templates ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE resource_assets ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE workflow_configs ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE outcome_groups ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE rbac_roles ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';
ALTER TABLE wiki_terms ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'ten_default';

CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_departments_tenant ON departments(tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_courses_tenant ON courses(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_curricula_tenant ON curricula(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_program_cohorts_tenant ON program_cohorts(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_subject_classes_tenant ON subject_classes(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_campuses_tenant ON campuses(tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_classrooms_tenant ON classrooms(tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_shift_presets_tenant ON shift_presets(tenant_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_academic_holidays_tenant ON academic_holidays(tenant_id, start_date);
CREATE INDEX IF NOT EXISTS idx_certificate_templates_tenant ON certificate_templates(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_resource_assets_tenant ON resource_assets(tenant_id, bank_scope, deleted_at);
CREATE INDEX IF NOT EXISTS idx_workflow_configs_tenant ON workflow_configs(tenant_id, bank_scope, is_active);
CREATE INDEX IF NOT EXISTS idx_outcome_groups_tenant ON outcome_groups(tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_rbac_roles_tenant ON rbac_roles(tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_wiki_terms_tenant ON wiki_terms(tenant_id);

-- 3. Drop global single-column unique constraints on `code` so each center can define its own codes
DO $$
DECLARE
  tbl TEXT;
  con RECORD;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'users', 'departments', 'courses', 'curricula', 'program_cohorts',
    'subject_classes', 'campuses', 'classrooms', 'shift_presets',
    'certificate_templates', 'workflow_configs'
  ] LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      FOR con IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.conrelid = ('public.' || tbl)::regclass
          AND c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND a.attname = 'code'
      LOOP
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', tbl, con.conname);
      END LOOP;
    END IF;
  END LOOP;
END $$;

DROP INDEX IF EXISTS uq_outcome_groups_code;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_tenant_code ON users(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_departments_tenant_code ON departments(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_courses_tenant_code ON courses(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_curricula_tenant_code ON curricula(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_program_cohorts_tenant_code ON program_cohorts(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_subject_classes_tenant_code ON subject_classes(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_campuses_tenant_code ON campuses(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_classrooms_tenant_code ON classrooms(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_shift_presets_tenant_code ON shift_presets(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_certificate_templates_tenant_code ON certificate_templates(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_workflow_configs_tenant_code ON workflow_configs(tenant_id, UPPER(code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_outcome_groups_tenant_code ON outcome_groups(tenant_id, UPPER(code));

-- 4. Backfill primary tenant memberships for existing users
INSERT INTO user_tenant_memberships (id, user_id, tenant_id, roles_json, is_primary, is_active, created_at, updated_at)
SELECT
  'utm_' || u.id || '_' || COALESCE(NULLIF(u.tenant_id, ''), 'ten_default'),
  u.id,
  COALESCE(NULLIF(u.tenant_id, ''), 'ten_default'),
  u.roles_json,
  1,
  COALESCE(u.is_active, 1),
  '2026-09-01T00:00:00Z',
  '2026-09-01T00:00:00Z'
FROM users u
ON CONFLICT (user_id, tenant_id) DO NOTHING;

INSERT INTO schema_migrations (id, applied_at)
VALUES ('031_multi_tenant_training_centers', '2026-12-18T08:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
