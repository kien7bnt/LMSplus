/**
 * LMSPLUS Multi-Tenant Schema & Seed Helper (`backend/organization/tenantSchema.mjs`)
 * Giữ tách biệt hoàn toàn khỏi `http.mjs` để tránh vòng phụ thuộc ESM khi nạp schema.
 */

export const DEFAULT_TENANT_ID = 'ten_default';

export const DEFAULT_SHORT_TERM_SETTINGS = Object.freeze({
  rolling_intake_enabled: true,
  default_delivery_mode: 'HYBRID',
  default_minutes_per_period: 45,
  attendance_warning_pct: 80,
  late_counts_as_present: true,
  excused_in_denominator: false,
  auto_outcome_certificate: true,
  short_term_mode: true,
  currency: 'VND',
});

export function parseTenantSettings(raw) {
  let parsed = {};
  try {
    parsed = raw && typeof raw === 'string' ? JSON.parse(raw) : (raw && typeof raw === 'object' ? raw : {});
  } catch {
    parsed = {};
  }
  return {
    ...DEFAULT_SHORT_TERM_SETTINGS,
    ...parsed,
    rolling_intake_enabled: parsed.rolling_intake_enabled !== undefined ? Boolean(parsed.rolling_intake_enabled) : true,
    default_delivery_mode: ['OFFLINE', 'ONLINE', 'HYBRID'].includes(parsed.default_delivery_mode)
      ? parsed.default_delivery_mode
      : DEFAULT_SHORT_TERM_SETTINGS.default_delivery_mode,
    default_minutes_per_period: Math.max(15, Math.min(180, Number(parsed.default_minutes_per_period || 45))),
    attendance_warning_pct: Math.max(10, Math.min(100, Number(parsed.attendance_warning_pct ?? 80))),
    late_counts_as_present: parsed.late_counts_as_present !== undefined ? Boolean(parsed.late_counts_as_present) : true,
    excused_in_denominator: parsed.excused_in_denominator !== undefined ? Boolean(parsed.excused_in_denominator) : false,
    auto_outcome_certificate: parsed.auto_outcome_certificate !== undefined ? Boolean(parsed.auto_outcome_certificate) : true,
    short_term_mode: parsed.short_term_mode !== undefined ? Boolean(parsed.short_term_mode) : true,
    currency: String(parsed.currency || 'VND').slice(0, 8),
  };
}

export async function ensureDefaultTenantSeed(db) {
  await db
    .prepare(
      `INSERT INTO tenants (
         id, code, name, short_name, center_type, contact_email, contact_phone, address,
         timezone, settings_json, max_active_students, is_active, created_at, updated_at
       ) VALUES (?, 'DEFAULT', 'Trung tâm Đào tạo LMSPLUS', 'LMSPLUS', 'SHORT_TERM',
                 'daotao@lmsplus.edu.vn', '', 'Cơ sở trung tâm mặc định',
                 'Asia/Ho_Chi_Minh', ?, 5000, 1, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z')
       ON CONFLICT (id) DO NOTHING`
    )
    .run(DEFAULT_TENANT_ID, JSON.stringify(DEFAULT_SHORT_TERM_SETTINGS));
}

const TENANT_SCOPED_TABLES = [
  'users',
  'departments',
  'courses',
  'curricula',
  'program_cohorts',
  'subject_classes',
  'campuses',
  'classrooms',
  'shift_presets',
  'academic_holidays',
  'certificate_templates',
  'resource_assets',
  'workflow_configs',
  'outcome_groups',
  'rbac_roles',
  'wiki_terms',
];

const TENANT_CODE_UNIQUE_TABLES = [
  'users',
  'departments',
  'courses',
  'curricula',
  'program_cohorts',
  'subject_classes',
  'campuses',
  'classrooms',
  'shift_presets',
  'certificate_templates',
  'workflow_configs',
  'outcome_groups',
];

/**
 * Trên file SQLite có sẵn từ phiên bản trước, cột `code` từng khai báo `TEXT NOT NULL UNIQUE`
 * (autoindex toàn bảng). Hàm này gỡ autoindex `code` đơn lẻ để cho phép mỗi trung tâm đặt mã trùng nhau.
 */
function relaxSqliteCodeUniquenessToTenant(db, tableName) {
  if (db.isPg || !db.sqlite) return;
  const tblRow = db.sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName);
  if (!tblRow?.sql) return;

  const idxRows = db.sqlite.prepare(`PRAGMA index_list(${tableName})`).all();
  let hasSingleCodeUnique = false;
  for (const idx of idxRows) {
    if (!Number(idx.unique)) continue;
    const cols = db.sqlite.prepare(`PRAGMA index_info(${idx.name})`).all().map((c) => c.name);
    if (cols.length === 1 && cols[0] === 'code') {
      hasSingleCodeUnique = true;
      // Nếu là explicit index (không phải sqlite_autoindex) thì DROP INDEX là đủ
      if (!String(idx.name).startsWith('sqlite_autoindex_')) {
        db.sqlite.exec(`DROP INDEX IF EXISTS "${idx.name}"`);
        hasSingleCodeUnique = false;
      }
    }
  }
  if (!hasSingleCodeUnique) return;

  const createSql = String(tblRow.sql)
    .replace(new RegExp(`CREATE\\s+TABLE\\s+${tableName}\\b`, 'i'), `CREATE TABLE ${tableName}__mt_tmp`)
    .replace(/(\bcode\s+TEXT\s+NOT\s+NULL)\s+UNIQUE\b/gi, '$1');
  if (createSql === tblRow.sql) return;

  const existingIndexes = db.sqlite
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL")
    .all(tableName);
  const cols = db.sqlite.prepare(`PRAGMA table_info(${tableName})`).all().map((c) => c.name);
  const colList = cols.map((c) => `"${c}"`).join(', ');

  db.sqlite.exec('PRAGMA foreign_keys = OFF');
  try {
    db.sqlite.exec('BEGIN');
    db.sqlite.exec(`DROP TABLE IF EXISTS ${tableName}__mt_tmp`);
    db.sqlite.exec(createSql);
    db.sqlite.exec(`INSERT INTO ${tableName}__mt_tmp (${colList}) SELECT ${colList} FROM ${tableName}`);
    db.sqlite.exec(`DROP TABLE ${tableName}`);
    db.sqlite.exec(`ALTER TABLE ${tableName}__mt_tmp RENAME TO ${tableName}`);
    for (const idx of existingIndexes) {
      db.sqlite.exec(idx.sql);
    }
    db.sqlite.exec('COMMIT');
  } catch (err) {
    try { db.sqlite.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    db.sqlite.exec('PRAGMA foreign_keys = ON');
  }
}

export async function ensureMultiTenantSchema(db) {
  if (db.isPg) {
    await ensureDefaultTenantSeed(db);
    return;
  }

  await db.exec(`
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
  `);

  await ensureDefaultTenantSeed(db);

  for (const tbl of TENANT_SCOPED_TABLES) {
    await db.addColumn(tbl, 'tenant_id', `TEXT NOT NULL DEFAULT '${DEFAULT_TENANT_ID}'`);
    const cols = await db.columnNames(tbl);
    if (cols.includes('tenant_id')) {
      await db.exec(`CREATE INDEX IF NOT EXISTS idx_${tbl}_tenant ON ${tbl}(tenant_id)`);
    }
  }

  for (const tbl of TENANT_CODE_UNIQUE_TABLES) {
    const cols = await db.columnNames(tbl);
    if (cols.includes('tenant_id') && cols.includes('code')) {
      relaxSqliteCodeUniquenessToTenant(db, tbl);
      await db.exec(`DROP INDEX IF EXISTS uq_${tbl}_code`);
      await db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_${tbl}_tenant_code ON ${tbl}(tenant_id, UPPER(code))`);
    }
  }

  await db.exec(`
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
    WHERE NOT EXISTS (
      SELECT 1 FROM user_tenant_memberships utm
      WHERE utm.user_id = u.id
        AND utm.tenant_id = COALESCE(NULLIF(u.tenant_id, ''), 'ten_default')
    );
  `);
}
