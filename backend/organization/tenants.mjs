/**
 * LMSPLUS Multi-Tenant Training Centers Service (`backend/organization/tenants.mjs`)
 * Quản lý hệ thống các Trung tâm đào tạo ngắn hạn vận hành độc lập (`tenants`)
 * và phân quyền nhân sự liên trung tâm (`user_tenant_memberships`).
 */

import crypto from 'node:crypto';
import { appCache } from '../common/cache.mjs';
import { hashPasswordScrypt, isProductionRuntime, validatePasswordStrength } from '../common/security.mjs';
import { fail, intField, nowIso, oneOf, text, tx } from '../teaching/http.mjs';
import { DEFAULT_TENANT_ID, isAdmin, isStaff, isSuperAdmin, userTenantId } from '../teaching/scope.mjs';
import { DEFAULT_SHORT_TERM_SETTINGS, parseTenantSettings } from './tenantSchema.mjs';

const VALID_CENTER_TYPES = ['SHORT_TERM', 'LANGUAGE', 'IT_BOOTCAMP', 'VOCATIONAL', 'CORPORATE'];
const TENANT_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,23}$/;
const STARTER_SHIFTS = [
  { code: 'CA-SANG', title: 'Ca Sáng (08:30 – 10:30)', start_time: '08:30', end_time: '10:30', periods_count: 2, sort_order: 10 },
  { code: 'CA-CHIEU', title: 'Ca Chiều (14:00 – 16:00)', start_time: '14:00', end_time: '16:00', periods_count: 2, sort_order: 20 },
  { code: 'CA-TOI-1', title: 'Ca Tối 1 (18:00 – 19:30)', start_time: '18:00', end_time: '19:30', periods_count: 2, sort_order: 30 },
  { code: 'CA-TOI-2', title: 'Ca Tối 2 (19:45 – 21:15)', start_time: '19:45', end_time: '21:15', periods_count: 2, sort_order: 40 },
  { code: 'CUOI-TUAN', title: 'Ca Cuối tuần (09:00 – 11:30)', start_time: '09:00', end_time: '11:30', periods_count: 3, sort_order: 50 },
];
const STARTER_OUTCOME_GROUPS = [
  { code: 'KIEN_THUC', name: 'Kiến thức', description: 'Nhóm chuẩn đầu ra về kiến thức chuyên môn', sort_order: 10 },
  { code: 'KY_NANG', name: 'Kỹ năng', description: 'Nhóm chuẩn đầu ra về kỹ năng thực hành & ứng dụng', sort_order: 20 },
  { code: 'THAI_DO', name: 'Thái độ', description: 'Nhóm chuẩn đầu ra về tác phong & thái độ nghề nghiệp', sort_order: 30 },
  { code: 'NANG_LUC', name: 'Năng lực', description: 'Nhóm chuẩn đầu ra về năng lực tự chủ & giải quyết vấn đề', sort_order: 40 },
];

async function hydrateTenantStatsMap(db, tenantIds) {
  const stats = new Map();
  if (!tenantIds || tenantIds.length === 0) return stats;
  for (const tid of tenantIds) {
    stats.set(tid, {
      active_students_count: 0,
      staff_count: 0,
      courses_count: 0,
      active_cohorts_count: 0,
      active_classes_count: 0,
      campuses_count: 0,
    });
  }
  const ph = tenantIds.map(() => '?').join(',');
  const [userRows, courseRows, cohortRows, classRows, campusRows] = await Promise.all([
    db
      .prepare(
        `SELECT COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') AS tid, roles_json, COUNT(*) AS cnt
         FROM users
         WHERE COALESCE(is_active, 1) = 1
           AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') IN (${ph})
         GROUP BY COALESCE(tenant_id, '${DEFAULT_TENANT_ID}'), roles_json`
      )
      .all(...tenantIds),
    db
      .prepare(
        `SELECT COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') AS tid, COUNT(*) AS cnt
         FROM courses
         WHERE status <> 'ARCHIVED'
           AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') IN (${ph})
         GROUP BY COALESCE(tenant_id, '${DEFAULT_TENANT_ID}')`
      )
      .all(...tenantIds),
    db
      .prepare(
        `SELECT COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') AS tid, COUNT(*) AS cnt
         FROM program_cohorts
         WHERE status IN ('DRAFT', 'ACTIVE')
           AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') IN (${ph})
         GROUP BY COALESCE(tenant_id, '${DEFAULT_TENANT_ID}')`
      )
      .all(...tenantIds),
    db
      .prepare(
        `SELECT COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') AS tid, COUNT(*) AS cnt
         FROM subject_classes
         WHERE status IN ('DRAFT', 'UPCOMING', 'ACTIVE')
           AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') IN (${ph})
         GROUP BY COALESCE(tenant_id, '${DEFAULT_TENANT_ID}')`
      )
      .all(...tenantIds),
    db
      .prepare(
        `SELECT COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') AS tid, COUNT(*) AS cnt
         FROM campuses
         WHERE is_active = 1
           AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') IN (${ph})
         GROUP BY COALESCE(tenant_id, '${DEFAULT_TENANT_ID}')`
      )
      .all(...tenantIds),
  ]);

  for (const r of userRows) {
    const bucket = stats.get(r.tid);
    if (!bucket) continue;
    let roles = [];
    try { roles = JSON.parse(r.roles_json || '[]'); } catch { roles = []; }
    if (roles.includes('STUDENT') && roles.every((x) => x === 'STUDENT')) {
      bucket.active_students_count += Number(r.cnt || 0);
    } else {
      bucket.staff_count += Number(r.cnt || 0);
    }
  }
  for (const r of courseRows) {
    const bucket = stats.get(r.tid);
    if (bucket) bucket.courses_count = Number(r.cnt || 0);
  }
  for (const r of cohortRows) {
    const bucket = stats.get(r.tid);
    if (bucket) bucket.active_cohorts_count = Number(r.cnt || 0);
  }
  for (const r of classRows) {
    const bucket = stats.get(r.tid);
    if (bucket) bucket.active_classes_count = Number(r.cnt || 0);
  }
  for (const r of campusRows) {
    const bucket = stats.get(r.tid);
    if (bucket) bucket.campuses_count = Number(r.cnt || 0);
  }
  return stats;
}

function tenantDto(row, stats = null) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    short_name: row.short_name || row.code,
    center_type: row.center_type || 'SHORT_TERM',
    contact_email: row.contact_email || '',
    contact_phone: row.contact_phone || '',
    address: row.address || '',
    timezone: row.timezone || 'Asia/Ho_Chi_Minh',
    settings: parseTenantSettings(row.settings_json),
    max_active_students: Number(row.max_active_students || 2000),
    is_active: Number(row.is_active ?? 1) === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
    ...(stats || {
      active_students_count: 0,
      staff_count: 0,
      courses_count: 0,
      active_cohorts_count: 0,
      active_classes_count: 0,
      campuses_count: 0,
    }),
  };
}

function mergeSettings(baseSettings, incoming) {
  const prev = parseTenantSettings(baseSettings);
  if (!incoming || typeof incoming !== 'object') return prev;
  return parseTenantSettings({ ...prev, ...incoming });
}

export function registerTenantRoutes(route) {
  route('GET', '/tenants', async ({ db, user, url }) => {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const includeInactive = url.searchParams.get('include_inactive') === '1';

    let rows;
    if (isSuperAdmin(user)) {
      rows = await db
        .prepare(
          `SELECT * FROM tenants
           ${includeInactive ? '' : 'WHERE is_active = 1'}
           ORDER BY CASE WHEN id = 'ten_default' THEN 0 ELSE 1 END, LOWER(name) ASC`
        )
        .all();
    } else {
      const allowedIds = new Set([userTenantId(user), ...(user.available_tenants || []).map((t) => t.id)]);
      const ids = [...allowedIds].filter(Boolean);
      const ph = ids.map(() => '?').join(',');
      rows = ids.length
        ? await db
            .prepare(`SELECT * FROM tenants WHERE id IN (${ph}) AND is_active = 1 ORDER BY LOWER(name) ASC`)
            .all(...ids)
        : [];
    }

    if (q) {
      rows = rows.filter(
        (t) =>
          (t.code || '').toLowerCase().includes(q) ||
          (t.name || '').toLowerCase().includes(q) ||
          (t.short_name || '').toLowerCase().includes(q) ||
          (t.address || '').toLowerCase().includes(q)
      );
    }

    const statsMap = await hydrateTenantStatsMap(db, rows.map((r) => r.id));
    return {
      items: rows.map((r) => tenantDto(r, statsMap.get(r.id))),
      current_tenant_id: userTenantId(user),
      capabilities: {
        can_create: isSuperAdmin(user),
        can_manage_current: isAdmin(user),
        can_switch: isSuperAdmin(user) || (user.available_tenants || []).length > 1,
      },
    };
  });

  route('GET', '/tenants/current', async ({ db, user }) => {
    const curId = userTenantId(user);
    const row = await db.prepare('SELECT * FROM tenants WHERE id = ?').get(curId);
    if (!row) fail(404, 'TENANT_NOT_FOUND', 'Không tìm thấy thông tin trung tâm đào tạo.');
    const statsMap = await hydrateTenantStatsMap(db, [row.id]);
    return {
      tenant: tenantDto(row, statsMap.get(row.id)),
      capabilities: {
        can_create: isSuperAdmin(user),
        can_manage_current: isAdmin(user),
        can_switch: isSuperAdmin(user) || (user.available_tenants || []).length > 1,
      },
    };
  });

  route('POST', '/tenants', async ({ db, user, body, log }) => {
    if (!isSuperAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị tối cao mới được khởi tạo trung tâm đào tạo mới.');
    }
    const code = text(body, 'code', { required: true, min: 2, max: 24, label: 'mã trung tâm' }).toUpperCase();
    if (!TENANT_CODE_RE.test(code)) {
      fail(422, 'VALIDATION_ERROR', 'Mã trung tâm chỉ gồm chữ hoa, số, dấu gạch ngang hoặc gạch dưới (2–24 ký tự).', { field: 'code' });
    }
    if (await db.prepare('SELECT 1 FROM tenants WHERE UPPER(code) = ?').get(code)) {
      fail(409, 'TENANT_CODE_EXISTS', `Mã trung tâm "${code}" đã tồn tại.`, { field: 'code' });
    }

    const name = text(body, 'name', { required: true, min: 3, max: 200, label: 'tên trung tâm' });
    const shortName = text(body, 'short_name', { max: 40, label: 'tên viết tắt' }) || code;
    const centerType = oneOf(body, 'center_type', VALID_CENTER_TYPES, { fallback: 'SHORT_TERM', label: 'mô hình trung tâm' });
    const contactEmail = text(body, 'contact_email', { max: 180, label: 'email liên hệ' }) || '';
    const contactPhone = text(body, 'contact_phone', { max: 40, label: 'số điện thoại' }) || '';
    const address = text(body, 'address', { max: 300, label: 'địa chỉ' }) || '';
    const timezone = text(body, 'timezone', { max: 60, label: 'múi giờ' }) || 'Asia/Ho_Chi_Minh';
    const maxStudents = body.max_active_students !== undefined && body.max_active_students !== ''
      ? (intField(body, 'max_active_students', { min: 1, max: 100000, label: 'giới hạn học viên' }) || 2000)
      : 2000;
    const settings = mergeSettings(DEFAULT_SHORT_TERM_SETTINGS, body.settings);

    const rawAdmin = body.admin_user && typeof body.admin_user === 'object' ? body.admin_user : {};
    const adminEmail = (text(body, 'admin_email', { max: 180, label: 'email quản trị trung tâm' }) || text(rawAdmin, 'email', { max: 180, label: 'email quản trị trung tâm' })).toLowerCase();
    const adminPassword = body.admin_password ? String(body.admin_password) : (rawAdmin.password ? String(rawAdmin.password) : '');
    const adminFullName = text(body, 'admin_full_name', { max: 160, label: 'họ tên quản trị trung tâm' }) || text(rawAdmin, 'full_name', { max: 160, label: 'họ tên quản trị trung tâm' }) || `Quản trị ${shortName}`;
    const adminCode = (text(body, 'admin_code', { max: 40, label: 'mã tài khoản quản trị' }) || text(rawAdmin, 'code', { max: 40, label: 'mã tài khoản quản trị' }) || `AD-${code}`.slice(0, 40)).toUpperCase();

    if (adminEmail || adminPassword) {
      if (!adminEmail || !adminEmail.includes('@')) {
        fail(422, 'VALIDATION_ERROR', 'Email tài khoản Quản trị trung tâm không hợp lệ.', { field: 'admin_email' });
      }
      const pwCheck = validatePasswordStrength(adminPassword, { strictProduction: isProductionRuntime() });
      if (!pwCheck.ok) {
        fail(422, 'WEAK_PASSWORD', pwCheck.message, { field: 'admin_password' });
      }
      if (await db.prepare('SELECT 1 FROM users WHERE LOWER(email) = ?').get(adminEmail)) {
        fail(409, 'EMAIL_ALREADY_EXISTS', `Email "${adminEmail}" đã được sử dụng trong hệ thống.`, { field: 'admin_email' });
      }
    }

    const suffix = crypto.randomBytes(4).toString('hex');
    const tenantId = `ten_${suffix}`;
    const now = nowIso();
    const orgDeptId = `org_${suffix}`;
    const dtDeptId = `dept_${suffix}`;
    const campusId = `cp_${suffix}`;
    let createdAdmin = null;

    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO tenants (
             id, code, name, short_name, center_type, contact_email, contact_phone, address,
             timezone, settings_json, max_active_students, is_active, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          tenantId,
          code,
          name,
          shortName,
          centerType,
          contactEmail,
          contactPhone,
          address,
          timezone,
          JSON.stringify(settings),
          maxStudents,
          now,
          now
        );

      // 1. Starter organization & training department
      await db
        .prepare(
          `INSERT INTO departments (id, tenant_id, code, name, parent_id, org_type, description, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, 'ORGANIZATION', ?, 1, ?, ?)`
        )
        .run(orgDeptId, tenantId, code, name, `Đơn vị chủ quản trung tâm ${name}`, now, now);
      await db
        .prepare(
          `INSERT INTO departments (id, tenant_id, code, name, parent_id, org_type, description, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'DEPARTMENT', 'Phòng Điều phối Đào tạo & Học vụ trung tâm', 1, ?, ?)`
        )
        .run(dtDeptId, tenantId, `${code}-DT`, 'Phòng Đào tạo & Học vụ', orgDeptId, now, now);

      // 2. Starter campus + 3 rooms (Theory, Lab, Online)
      await db
        .prepare(
          `INSERT INTO campuses (id, tenant_id, code, name, address, open_time, close_time, travel_buffers_json, is_active, created_at)
           VALUES (?, ?, 'CS1', ?, ?, '07:30', '21:45', '{}', 1, ?)`
        )
        .run(campusId, tenantId, `Cơ sở chính – ${shortName}`, address || name, now);

      const starterRooms = [
        { id: `rm_${suffix}_p101`, code: 'P101', name: 'Phòng học P101', floor: 'Tầng 1', room_type: 'THEORY_ROOM', capacity: 30, equipment_note: 'Máy chiếu, bảng tương tác' },
        { id: `rm_${suffix}_lab1`, code: 'LAB201', name: 'Phòng thực hành Lab 201', floor: 'Tầng 2', room_type: 'COMPUTER_LAB', capacity: 25, equipment_note: '25 máy thực hành' },
        { id: `rm_${suffix}_onl`, code: 'ONLINE-01', name: 'Phòng học trực tuyến', floor: 'Trực tuyến', room_type: 'ONLINE', capacity: 200, equipment_note: 'Zoom / Google Meet' },
      ];
      for (const rm of starterRooms) {
        await db
          .prepare(
            `INSERT INTO classrooms (id, tenant_id, campus_id, code, name, floor, room_type, capacity, equipment_note, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
          )
          .run(rm.id, tenantId, campusId, rm.code, rm.name, rm.floor, rm.room_type, rm.capacity, rm.equipment_note, now);
      }

      // 3. 5 short-term shifts (Sáng / Chiều / Tối 1 / Tối 2 / Cuối tuần)
      for (const sh of STARTER_SHIFTS) {
        await db
          .prepare(
            `INSERT INTO shift_presets (id, tenant_id, code, title, start_time, end_time, periods_count, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(`sh_${suffix}_${sh.code.toLowerCase()}`, tenantId, sh.code, sh.title, sh.start_time, sh.end_time, sh.periods_count, sh.sort_order);
      }

      // 4. Certificate template & Outcome groups
      await db
        .prepare(
          `INSERT INTO certificate_templates (id, tenant_id, code, title, issuer_name, description, status)
           VALUES (?, ?, 'CERT-STD', ?, ?, 'Mẫu chứng nhận hoàn thành khóa đào tạo ngắn hạn', 'ACTIVE')`
        )
        .run(`cert_${suffix}`, tenantId, `Chứng nhận hoàn thành – ${shortName}`, name);

      for (const og of STARTER_OUTCOME_GROUPS) {
        await db
          .prepare(
            `INSERT INTO outcome_groups (id, tenant_id, code, name, description, sort_order, is_active, department_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
          )
          .run(`ogr_${suffix}_${og.code.toLowerCase()}`, tenantId, og.code, og.name, og.description, og.sort_order, now, now);
      }

      // 5. Optional Center Admin account
      if (adminEmail) {
        const adminId = `usr_${crypto.randomBytes(6).toString('hex')}`;
        const pwdHash = hashPasswordScrypt(adminPassword);
        await db
          .prepare(
            `INSERT INTO users (id, tenant_id, code, email, full_name, password_hash, roles_json, department_id, assigned_course_ids_json, enrolled_subject_class_ids_json, token_version, is_active)
             VALUES (?, ?, ?, ?, ?, ?, '["ADMIN"]', ?, '[]', '[]', 1, 1)`
          )
          .run(adminId, tenantId, adminCode, adminEmail, adminFullName, pwdHash, dtDeptId);
        await db
          .prepare(
            `INSERT INTO department_memberships (id, user_id, department_id, membership_type, position_title, effective_from, is_active, assigned_by, created_at, updated_at)
             VALUES (?, ?, ?, 'PRIMARY', 'Quản trị Trung tâm', ?, 1, ?, ?, ?)`
          )
          .run(`dm_${adminId}_${dtDeptId}`, adminId, dtDeptId, now.slice(0, 10), user.id, now, now);
        await db
          .prepare(
            `INSERT INTO user_tenant_memberships (id, user_id, tenant_id, roles_json, is_primary, is_active, created_at, updated_at)
             VALUES (?, ?, ?, '["ADMIN"]', 1, 1, ?, ?)`
          )
          .run(`utm_${adminId}_${tenantId}`, adminId, tenantId, now, now);
        createdAdmin = { id: adminId, code: adminCode, email: adminEmail, full_name: adminFullName, roles: ['ADMIN'] };
      }
    });

    appCache.invalidatePrefix(db, 'departments');
    appCache.invalidatePrefix(db, 'facilities');
    appCache.invalidatePrefix(db, 'attendance_policy');
    log('INFO', `[tenants] provisioned training center ${code} (${tenantId}) by ${user.id}`);

    const createdRow = await db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
    const statsMap = await hydrateTenantStatsMap(db, [tenantId]);
    return [201, { tenant: tenantDto(createdRow, statsMap.get(tenantId)), admin_user: createdAdmin }];
  });

  route('PATCH', '/tenants/:id', async ({ db, user, body, params, log }) => {
    const canEdit = isSuperAdmin(user) || (isAdmin(user) && params.id === userTenantId(user));
    if (!canEdit) {
      fail(403, 'FORBIDDEN', 'Bạn không có quyền cập nhật cấu hình trung tâm đào tạo này.');
    }
    const existing = await db.prepare('SELECT * FROM tenants WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'TENANT_NOT_FOUND', 'Không tìm thấy trung tâm đào tạo.');

    const updates = {};
    if ('name' in body) updates.name = text(body, 'name', { required: true, min: 3, max: 200, label: 'tên trung tâm' });
    if ('short_name' in body) updates.short_name = text(body, 'short_name', { max: 40, label: 'tên viết tắt' }) || existing.code;
    if ('center_type' in body) updates.center_type = oneOf(body, 'center_type', VALID_CENTER_TYPES, { fallback: existing.center_type, label: 'mô hình trung tâm' });
    if ('contact_email' in body) updates.contact_email = text(body, 'contact_email', { max: 180, label: 'email liên hệ' }) || '';
    if ('contact_phone' in body) updates.contact_phone = text(body, 'contact_phone', { max: 40, label: 'số điện thoại' }) || '';
    if ('address' in body) updates.address = text(body, 'address', { max: 300, label: 'địa chỉ' }) || '';
    if ('timezone' in body) updates.timezone = text(body, 'timezone', { max: 60, label: 'múi giờ' }) || 'Asia/Ho_Chi_Minh';
    if ('settings' in body && body.settings && typeof body.settings === 'object') {
      updates.settings_json = JSON.stringify(mergeSettings(existing.settings_json, body.settings));
    }

    if (isSuperAdmin(user)) {
      if ('max_active_students' in body) {
        updates.max_active_students = intField(body, 'max_active_students', { min: 1, max: 100000, label: 'giới hạn học viên' }) || existing.max_active_students;
      }
      if ('is_active' in body) {
        if (existing.id === DEFAULT_TENANT_ID && !body.is_active) {
          fail(422, 'CANNOT_DISABLE_DEFAULT_TENANT', 'Không thể ngừng kích hoạt trung tâm mặc định.');
        }
        updates.is_active = body.is_active ? 1 : 0;
      }
    }

    const keys = Object.keys(updates);
    if (keys.length > 0) {
      const now = nowIso();
      await db
        .prepare(`UPDATE tenants SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
        .run(...keys.map((k) => updates[k]), now, existing.id);
      appCache.invalidatePrefix(db, 'attendance_policy');
      appCache.invalidatePrefix(db, 'facilities');
      appCache.invalidatePrefix(db, 'departments');
      log('INFO', `[tenants] updated ${existing.code} (${keys.join(',')}) by ${user.id}`);
    }

    const updated = await db.prepare('SELECT * FROM tenants WHERE id = ?').get(existing.id);
    const statsMap = await hydrateTenantStatsMap(db, [updated.id]);
    return { tenant: tenantDto(updated, statsMap.get(updated.id)) };
  });

  // =========================================================================
  // NHÂN SỰ LIÊN TRUNG TÂM (Giảng viên thỉnh giảng / Điều phối đa cơ sở)
  // =========================================================================

  route('GET', '/tenants/:id/members', async ({ db, user, params }) => {
    const canView = isSuperAdmin(user) || (isAdmin(user) && params.id === userTenantId(user));
    if (!canView) fail(403, 'FORBIDDEN', 'Bạn không có quyền xem danh sách nhân sự trung tâm này.');
    const tenant = await db.prepare('SELECT id, code, name FROM tenants WHERE id = ?').get(params.id);
    if (!tenant) fail(404, 'TENANT_NOT_FOUND', 'Không tìm thấy trung tâm.');

    const rows = await db
      .prepare(
        `SELECT utm.*, u.code, u.email, u.full_name, u.roles_json AS user_roles_json, u.tenant_id AS home_tenant_id, u.is_active AS user_is_active
         FROM user_tenant_memberships utm
         JOIN users u ON u.id = utm.user_id
         WHERE utm.tenant_id = ? AND utm.is_active = 1
         ORDER BY utm.is_primary DESC, LOWER(u.full_name) ASC`
      )
      .all(tenant.id);
    return {
      tenant,
      items: rows.map((r) => {
        let roles = [];
        try { roles = JSON.parse(r.roles_json || r.user_roles_json || '[]'); } catch { roles = []; }
        return {
          id: r.id,
          user_id: r.user_id,
          code: r.code,
          email: r.email,
          full_name: r.full_name,
          roles,
          is_primary: Number(r.is_primary || 0) === 1,
          home_tenant_id: r.home_tenant_id || DEFAULT_TENANT_ID,
          created_at: r.created_at,
        };
      }),
    };
  });

  route('POST', '/tenants/:id/members', async ({ db, user, body, params }) => {
    if (!isSuperAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị tối cao mới được cấp quyền nhân sự liên trung tâm.');
    }
    const tenant = await db.prepare('SELECT id, code, name FROM tenants WHERE id = ? AND is_active = 1').get(params.id);
    if (!tenant) fail(404, 'TENANT_NOT_FOUND', 'Không tìm thấy trung tâm đang hoạt động.');

    const emailOrId = text(body, 'user_id', { max: 180 }) || (text(body, 'email', { max: 180 }) || text(body, 'user_email', { max: 180 })).toLowerCase();
    if (!emailOrId) fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn hoặc nhập email tài khoản cần gán.');

    const target = await db
      .prepare('SELECT * FROM users WHERE id = ? OR LOWER(email) = LOWER(?)')
      .get(emailOrId, emailOrId);
    if (!target) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản người dùng tương ứng.');

    const rolesRaw = Array.isArray(body.roles) && body.roles.length > 0
      ? body.roles
      : JSON.parse(target.roles_json || '["INSTRUCTOR"]');
    const roles = rolesRaw.map((r) => String(r).trim()).filter((r) => r && r !== 'SUPER_ADMIN');
    if (roles.length === 0) {
      fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn ít nhất một vai trò tại trung tâm.');
    }

    const now = nowIso();
    const isPrimary = (target.tenant_id || DEFAULT_TENANT_ID) === tenant.id ? 1 : 0;
    const existing = await db
      .prepare('SELECT id FROM user_tenant_memberships WHERE user_id = ? AND tenant_id = ?')
      .get(target.id, tenant.id);
    if (existing) {
      await db
        .prepare('UPDATE user_tenant_memberships SET roles_json = ?, is_active = 1, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(roles), now, existing.id);
    } else {
      await db
        .prepare(
          `INSERT INTO user_tenant_memberships (id, user_id, tenant_id, roles_json, is_primary, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(`utm_${target.id}_${tenant.id}`, target.id, tenant.id, JSON.stringify(roles), isPrimary, now, now);
    }

    return [201, { user_id: target.id, tenant_id: tenant.id, roles, email: target.email, full_name: target.full_name }];
  });

  route('DELETE', '/tenants/:id/members/:userId', async ({ db, user, params }) => {
    const canRemove = isSuperAdmin(user) || (isAdmin(user) && params.id === userTenantId(user));
    if (!canRemove) fail(403, 'FORBIDDEN', 'Bạn không có quyền gỡ phân công liên trung tâm.');
    const target = await db.prepare('SELECT id, tenant_id FROM users WHERE id = ?').get(params.userId);
    if (!target) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
    if ((target.tenant_id || DEFAULT_TENANT_ID) === params.id) {
      fail(409, 'CANNOT_REMOVE_HOME_TENANT', 'Không thể gỡ trung tâm gốc của tài khoản.');
    }
    await db
      .prepare('UPDATE user_tenant_memberships SET is_active = 0, updated_at = ? WHERE user_id = ? AND tenant_id = ?')
      .run(nowIso(), params.userId, params.id);
    return { removed_user_id: params.userId, tenant_id: params.id };
  });
}
