/**
 * LMSPLUS Users & RBAC Account Management (`backend/users/usersService.mjs`)
 * Thay thế dần legacy `workspace/bootstrap` & `/crud/users` với:
 *  - Băm mật khẩu scrypt + random salt
 *  - Tự động tăng `token_version` & thu hồi Refresh Token khi đổi vai trò / đơn vị / mật khẩu / khóa tài khoản
 *  - Kiểm tra Data Scope nghiêm ngặt & soft-deactivate bảo toàn khóa ngoại lịch sử học tập
 */

import crypto from 'node:crypto';
import { appCache } from '../common/cache.mjs';
import { fail, nowIso, text, tx } from '../teaching/http.mjs';
import {
  DEFAULT_TENANT_ID,
  INSTRUCTOR_CAN_MANAGE_ROSTER,
  hasRbacPermission,
  isAdmin,
  isHeadOfDepartment,
  isInstructor,
  isPersonnelRoles,
  isStaff,
  isSuperAdmin,
  safeJson,
  userDepartmentIds,
  userTenantId,
} from '../teaching/scope.mjs';
import { hashPasswordScrypt, isProductionRuntime, validatePasswordStrength } from '../common/security.mjs';
import { loadCustomRoles, ROLE_CATALOG } from './rbacService.mjs';
import { ensurePersonalWorkspace } from '../personal/workspaces.mjs';

const VALID_ROLES = [
  'STUDENT',
  'INSTRUCTOR',
  'PERSONAL_TEACHER',
  'TEACHING_ASSISTANT',
  'HEAD_OF_DEPARTMENT',
  'HEAD_OF_UNIT',
  'ACADEMIC_STAFF',
  'ADMIN',
  'SUPER_ADMIN',
];

function formatUserDto(row) {
  return {
    id: row.id,
    code: row.code,
    email: row.email,
    full_name: row.full_name,
    roles: safeJson(row.roles_json, []),
    department_id: row.department_id || null,
    is_active: Number(row.is_active ?? 1) === 1,
    token_version: Number(row.token_version ?? 1),
  };
}

async function normalizeRolesInput(db, user, body) {
  const rawList = Array.isArray(body.roles)
    ? body.roles
    : typeof body.role === 'string' && body.role.trim()
      ? [body.role.trim()]
      : null;
  if (!rawList || rawList.length === 0) {
    fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn ít nhất một vai trò hợp lệ.', { field: 'roles' });
  }
  const customRoles = await loadCustomRoles(db, userTenantId(user));
  const customMap = new Map(customRoles.map((r) => [r.key, r]));
  const unique = [...new Set(rawList.map((r) => String(r).trim()).filter(Boolean))];
  for (const r of unique) {
    if (!VALID_ROLES.includes(r) && !customMap.has(r)) {
      fail(422, 'VALIDATION_ERROR', 'Phát hiện vai trò không hợp lệ hoặc không còn tồn tại.', { field: 'roles' });
    }
    if (r === 'SUPER_ADMIN' && !isSuperAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị tối cao mới được cấp vai trò Quản trị tối cao.');
    }
  }
  return { roles: unique, customMap };
}

export function registerUsersRoutes(route) {
  route('GET', '/users', async ({ db, user, url }) => {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const roleFilter = (url.searchParams.get('role') || '').trim();
    const deptFilter = (url.searchParams.get('department_id') || '').trim();
    const includeInactive = url.searchParams.get('include_inactive') === '1';
    const canLookupStudentsForEnrollment =
      roleFilter === 'STUDENT' &&
      (isAdmin(user) ||
        isStaff(user) ||
        hasRbacPermission(user, 'cohorts.manage', false) ||
        (isInstructor(user) && INSTRUCTOR_CAN_MANAGE_ROSTER));
    if (!canLookupStudentsForEnrollment && !isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user)) {
      fail(403, 'FORBIDDEN', 'Bạn không có quyền truy cập danh sách tài khoản hệ thống.');
    }

    const tenantId = userTenantId(user);
    const tenantFilterSql = `(COALESCE(u.tenant_id, '${DEFAULT_TENANT_ID}') = ? OR EXISTS (SELECT 1 FROM user_tenant_memberships utm WHERE utm.user_id = u.id AND utm.tenant_id = ? AND utm.is_active = 1))`;

    let rows;
    if (isAdmin(user)) {
      rows = await db
        .prepare(
          `SELECT u.id, u.code, u.email, u.full_name, u.roles_json, u.department_id, u.tenant_id, u.is_active, u.token_version
           FROM users u
           WHERE ${tenantFilterSql}
           ORDER BY LOWER(u.full_name) ASC`
        )
        .all(tenantId, tenantId);
      if (!isSuperAdmin(user)) {
        rows = rows.filter((r) => !safeJson(r.roles_json, []).includes('SUPER_ADMIN') || (r.tenant_id || DEFAULT_TENANT_ID) === tenantId);
      }
    } else if (canLookupStudentsForEnrollment) {
      // Cho phép Giáo vụ / Trưởng đơn vị / vai trò có quyền quản lý khóa học tra cứu học viên khả dụng trong cùng trung tâm để ghi danh
      rows = await db
        .prepare(
          `SELECT u.id, u.code, u.email, u.full_name, u.roles_json, u.department_id, u.tenant_id, u.is_active, u.token_version
           FROM users u
           WHERE ${tenantFilterSql}
             AND LOWER(u.roles_json) LIKE '%"student"%'
             AND COALESCE(u.is_active, 1) = 1
           ORDER BY LOWER(u.full_name) ASC`
        )
        .all(tenantId, tenantId);
    } else {
      const myDepts = userDepartmentIds(user);
      if (myDepts.length === 0) {
        return { items: [], total: 0, capabilities: { can_create: false, can_manage: false } };
      }
      const ph = myDepts.map(() => '?').join(',');
      // Giáo vụ / Trưởng bộ môn chỉ thấy nhân sự thuộc đơn vị (chính hoặc kiêm nhiệm) hoặc học viên trong lớp thuộc bộ môn mình trong cùng trung tâm
      rows = await db
        .prepare(
          `SELECT u.id, u.code, u.email, u.full_name, u.roles_json, u.department_id, u.tenant_id, u.is_active, u.token_version
           FROM users u
           WHERE ${tenantFilterSql}
             AND (
               u.department_id IN (${ph})
               OR EXISTS (
                 SELECT 1 FROM department_memberships dm
                 WHERE dm.user_id = u.id AND dm.is_active = 1 AND dm.department_id IN (${ph})
               )
               OR EXISTS (
                 SELECT 1 FROM class_enrollments ce
                 JOIN subject_classes sc ON sc.id = ce.subject_class_id
                 JOIN courses c ON c.id = sc.course_id
                 WHERE ce.student_id = u.id AND ce.status = 'ACTIVE' AND c.department_id IN (${ph})
               )
             )
           ORDER BY LOWER(u.full_name) ASC`
        )
        .all(tenantId, tenantId, ...myDepts, ...myDepts, ...myDepts);
    }

    let membershipsByUser = new Map();
    try {
      const mRows = await db
        .prepare(
          `SELECT dm.id, dm.user_id, dm.department_id, dm.membership_type, dm.position_title, dm.position_code,
                  dm.effective_from, dm.effective_to, d.code AS department_code, d.name AS department_name, d.org_type
           FROM department_memberships dm
           JOIN departments d ON d.id = dm.department_id
           WHERE dm.is_active = 1 AND COALESCE(d.tenant_id, '${DEFAULT_TENANT_ID}') = ?
           ORDER BY CASE WHEN dm.membership_type = 'PRIMARY' THEN 0 ELSE 1 END, LOWER(d.name) ASC`
        )
        .all(tenantId);
      for (const m of mRows) {
        if (!membershipsByUser.has(m.user_id)) membershipsByUser.set(m.user_id, []);
        membershipsByUser.get(m.user_id).push(m);
      }
    } catch { /* ignore if table unavailable */ }

    let items = rows.map((row) => ({
      ...formatUserDto(row),
      memberships: membershipsByUser.get(row.id) || [],
    }));
    if (!includeInactive) items = items.filter((u) => u.is_active);
    if (roleFilter) items = items.filter((u) => u.roles.includes(roleFilter));
    if (deptFilter) {
      items = items.filter(
        (u) => u.department_id === deptFilter || u.memberships.some((m) => m.department_id === deptFilter)
      );
    }
    if (q) {
      items = items.filter(
        (u) =>
          (u.full_name || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.code || '').toLowerCase().includes(q)
      );
    }

    const customRoles = await loadCustomRoles(db, tenantId);
    const roleLabels = {};
    for (const r of ROLE_CATALOG) roleLabels[r.key] = r.name;
    for (const c of customRoles) roleLabels[c.key] = c.name;

    return {
      items,
      total: items.length,
      role_labels: roleLabels,
      capabilities: {
        can_create: isAdmin(user),
        can_manage: isAdmin(user),
      },
    };
  });

  route('POST', '/users', async ({ db, user, body, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được tạo tài khoản người dùng.');
    }
    const tenantId = userTenantId(user);
    const fullName = text(body, 'full_name', { required: true, min: 2, max: 160, label: 'họ và tên' });
    const email = text(body, 'email', { required: true, min: 5, max: 180, label: 'email' }).toLowerCase();
    if (!email.includes('@')) {
      fail(422, 'VALIDATION_ERROR', 'Email không đúng định dạng.', { field: 'email' });
    }
    const { roles, customMap } = await normalizeRolesInput(db, user, body);
    const pwdCheck = validatePasswordStrength(body.password || '', { strictProduction: isProductionRuntime() });
    if (!pwdCheck.ok) {
      fail(422, 'WEAK_PASSWORD', pwdCheck.message, { field: 'password' });
    }
    if (roles.includes('STUDENT') && !isPersonnelRoles(roles)) {
      const tRow = await db.prepare('SELECT max_active_students FROM tenants WHERE id = ?').get(tenantId);
      const maxStudents = Number(tRow?.max_active_students || 0);
      if (maxStudents > 0) {
        const curStudents = Number(
          (await db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM users
               WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND COALESCE(is_active, 1) = 1
                 AND roles_json LIKE '%"STUDENT"%'`
            )
            .get(tenantId))?.cnt || 0
        );
        if (curStudents >= maxStudents) {
          fail(422, 'TENANT_STUDENT_QUOTA_EXCEEDED', `Trung tâm đã đạt giới hạn tối đa ${maxStudents} học viên hoạt động.`);
        }
      }
    }
    const departmentId = body.department_id ? text(body, 'department_id', { max: 64, label: 'đơn vị/bộ môn' }) : null;
    if (departmentId) {
      const dept = await db
        .prepare(`SELECT id FROM departments WHERE id = ? AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`)
        .get(departmentId, tenantId);
      if (!dept) fail(404, 'DEPARTMENT_NOT_FOUND', 'Đơn vị/bộ môn không tồn tại trong trung tâm hiện tại.');
    }

    const code =
      (body.code ? text(body, 'code', { max: 40, label: 'mã định danh' }) : null) ||
      `USR${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const existingEmail = await db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email);
    if (existingEmail) {
      fail(409, 'DUPLICATE', 'Email đã tồn tại trong hệ thống.');
    }
    const existingCode = await db
      .prepare(`SELECT id FROM users WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND UPPER(code) = UPPER(?)`)
      .get(tenantId, code);
    if (existingCode) {
      fail(409, 'DUPLICATE', 'Mã định danh đã tồn tại trong trung tâm.');
    }

    const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
    const pwdHash = hashPasswordScrypt(String(body.password));

    const isPersonalRole = roles.includes('PERSONAL_TEACHER');
    const isPurePersonal = roles.length > 0 && roles.every((r) => r === 'PERSONAL_TEACHER');
    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO users (id, tenant_id, code, email, full_name, password_hash, roles_json, department_id, assigned_course_ids_json, enrolled_subject_class_ids_json, token_version, is_active, is_personal_teacher)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', 1, 1, ?)`
        )
        .run(id, tenantId, code, email, fullName, pwdHash, JSON.stringify(roles), isPurePersonal ? null : departmentId, isPersonalRole ? 1 : 0);
      const now = nowIso();
      if (!isPurePersonal) {
        await db
          .prepare(
            `INSERT INTO user_tenant_memberships (id, user_id, tenant_id, roles_json, is_primary, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, 1, 1, ?, ?) ON CONFLICT (user_id, tenant_id) DO NOTHING`
          )
          .run(`utm_${id}_${tenantId}`, id, tenantId, JSON.stringify(roles), now, now);
      }
      const resolvedForPersonnel = roles.flatMap((r) => {
        const custom = customMap.get(r);
        if (!custom) return [r];
        return custom.base_role_key ? [r, custom.base_role_key] : [r, 'INSTRUCTOR'];
      });
      if (!isPurePersonal && departmentId && isPersonnelRoles(resolvedForPersonnel)) {
        await db
          .prepare(
            `INSERT INTO department_memberships (id, user_id, department_id, membership_type, position_title, effective_from, is_active, assigned_by, created_at, updated_at)
             VALUES (?, ?, ?, 'PRIMARY', ?, ?, 1, ?, ?, ?)`
          )
          .run(`dm_${id}_${departmentId}`, id, departmentId, text(body, 'position_title', { max: 120, label: 'chức danh' }) || '', now.slice(0, 10), user.id, now, now);
      }
    });

    appCache.invalidatePrefix(db, 'departments');
    appCache.invalidatePrefix(db, 'facilities');
    log('INFO', `[users] created account ${code} (${roles.join(',')}) by ${user.id}`);
    const created = await db.prepare('SELECT id, code, email, full_name, roles_json, department_id, is_active, token_version, is_personal_teacher FROM users WHERE id = ?').get(id);
    if (isPersonalRole) {
      await ensurePersonalWorkspace(db, created);
    }
    return [201, formatUserDto(created)];
  });

  route('PATCH', '/users/:id', async ({ db, user, body, params, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được chỉnh sửa tài khoản.');
    }
    const tenantId = userTenantId(user);
    const target = await db.prepare('SELECT * FROM users WHERE id = ?').get(params.id);
    if (!target) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
    if (!isSuperAdmin(user) && (target.tenant_id || DEFAULT_TENANT_ID) !== tenantId) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền chỉnh sửa tài khoản của trung tâm khác.');
    }
    const targetRoles = safeJson(target.roles_json, []);
    if (targetRoles.includes('SUPER_ADMIN') && !isSuperAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Không có quyền sửa tài khoản Quản trị tối cao.');
    }

    const sets = [];
    const args = [];
    let mustRevokeSession = false;

    if ('full_name' in body) {
      sets.push('full_name = ?');
      args.push(text(body, 'full_name', { required: true, min: 2, max: 160, label: 'họ và tên' }));
    }
    if ('email' in body) {
      const nextEmail = text(body, 'email', { required: true, min: 5, max: 180, label: 'email' }).toLowerCase();
      const dup = await db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?').get(nextEmail, target.id);
      if (dup) fail(409, 'DUPLICATE', 'Email đã được sử dụng bởi tài khoản khác.');
      sets.push('email = ?');
      args.push(nextEmail);
    }
    if ('code' in body && body.code) {
      const nextCode = text(body, 'code', { required: true, min: 2, max: 40, label: 'mã định danh' });
      const targetTid = target.tenant_id || DEFAULT_TENANT_ID;
      const dup = await db
        .prepare(`SELECT id FROM users WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND UPPER(code) = UPPER(?) AND id <> ?`)
        .get(targetTid, nextCode, target.id);
      if (dup) fail(409, 'DUPLICATE', 'Mã định danh đã tồn tại trong trung tâm.');
      sets.push('code = ?');
      args.push(nextCode);
    }
    const rolesChanged = 'roles' in body || 'role' in body;
    const effectiveRoles = rolesChanged ? (await normalizeRolesInput(db, user, body)).roles : targetRoles;
    if (rolesChanged) {
      sets.push('roles_json = ?');
      args.push(JSON.stringify(effectiveRoles));
      sets.push('is_personal_teacher = ?');
      args.push(effectiveRoles.includes('PERSONAL_TEACHER') ? 1 : 0);
      mustRevokeSession = true;
    }
    if ('department_id' in body) {
      const nextDept = body.department_id ? text(body, 'department_id', { max: 64, label: 'đơn vị/bộ môn' }) : null;
      if (nextDept) {
        const targetTid = target.tenant_id || DEFAULT_TENANT_ID;
        const dept = await db
          .prepare(`SELECT id FROM departments WHERE id = ? AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`)
          .get(nextDept, targetTid);
        if (!dept) fail(404, 'DEPARTMENT_NOT_FOUND', 'Đơn vị/bộ môn không tồn tại trong trung tâm.');
      }
      sets.push('department_id = ?');
      args.push(nextDept);
      mustRevokeSession = true;
    }
    if ('is_active' in body) {
      const activeFlag = body.is_active ? 1 : 0;
      if (target.id === user.id && activeFlag === 0) {
        fail(422, 'CANNOT_LOCK_SELF', 'Bạn không thể tự khóa tài khoản đang đăng nhập.');
      }
      sets.push('is_active = ?');
      args.push(activeFlag);
      mustRevokeSession = true;
    }
    if (body.password) {
      const pwdCheck = validatePasswordStrength(body.password, { strictProduction: isProductionRuntime() });
      if (!pwdCheck.ok) fail(422, 'WEAK_PASSWORD', pwdCheck.message, { field: 'password' });
      sets.push('password_hash = ?');
      args.push(hashPasswordScrypt(String(body.password)));
      mustRevokeSession = true;
    }

    if (sets.length > 0) {
      if (mustRevokeSession) {
        sets.push('token_version = COALESCE(token_version, 1) + 1');
      }
      await tx(db, async () => {
        await db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...args, target.id);
        const now = nowIso();
        if (!isPersonnelRoles(effectiveRoles)) {
          await db
            .prepare('UPDATE department_memberships SET is_active = 0, updated_at = ? WHERE user_id = ? AND is_active = 1')
            .run(now, target.id);
        }
        const becomesPurePersonal = effectiveRoles.length > 0 && effectiveRoles.every((r) => r === 'PERSONAL_TEACHER');
        if (rolesChanged && becomesPurePersonal) {
          await db
            .prepare('UPDATE user_tenant_memberships SET is_active = 0, updated_at = ? WHERE user_id = ? AND is_active = 1')
            .run(now, target.id);
        } else if (rolesChanged && effectiveRoles.some((r) => r !== 'PERSONAL_TEACHER')) {
          await db
            .prepare(
              `INSERT INTO user_tenant_memberships (id, user_id, tenant_id, roles_json, is_primary, is_active, created_at, updated_at)
               VALUES (?, ?, ?, ?, 1, 1, ?, ?)
               ON CONFLICT (user_id, tenant_id) DO UPDATE SET roles_json = excluded.roles_json, is_active = 1, updated_at = excluded.updated_at`
            )
            .run(`utm_${target.id}_${tenantId}`, target.id, tenantId, JSON.stringify(effectiveRoles), now, now);
        }
        if (isPersonnelRoles(effectiveRoles) && ('department_id' in body || rolesChanged)) {
          const effectiveDept = 'department_id' in body
            ? (body.department_id ? String(body.department_id).trim() : null)
            : (target.department_id ? String(target.department_id).trim() : null);
          await db
            .prepare("UPDATE department_memberships SET membership_type = 'CONCURRENT', updated_at = ? WHERE user_id = ? AND membership_type = 'PRIMARY' AND is_active = 1")
            .run(now, target.id);
          if (effectiveDept) {
            const existingPair = await db
              .prepare('SELECT id FROM department_memberships WHERE user_id = ? AND department_id = ? AND is_active = 1')
              .get(target.id, effectiveDept);
            if (existingPair) {
              await db
                .prepare("UPDATE department_memberships SET membership_type = 'PRIMARY', updated_at = ? WHERE id = ?")
                .run(now, existingPair.id);
            } else {
              await db
                .prepare(
                  `INSERT INTO department_memberships (id, user_id, department_id, membership_type, position_title, effective_from, is_active, assigned_by, created_at, updated_at)
                   VALUES (?, ?, ?, 'PRIMARY', '', ?, 1, ?, ?, ?)`
                )
                .run(`dm_${crypto.randomBytes(5).toString('hex')}`, target.id, effectiveDept, now.slice(0, 10), user.id, now, now);
            }
          }
        }
        if (mustRevokeSession) {
          await db.prepare('UPDATE auth_refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?').run(nowIso(), target.id);
        }
      });
      appCache.invalidatePrefix(db, 'departments');
      appCache.invalidatePrefix(db, 'facilities');
      if (rolesChanged && effectiveRoles.includes('PERSONAL_TEACHER')) {
        const refreshed = await db.prepare('SELECT id, full_name, email FROM users WHERE id = ?').get(target.id);
        if (refreshed) await ensurePersonalWorkspace(db, refreshed);
      }
      log('INFO', `[users] updated ${target.id} (revoked=${mustRevokeSession}) by ${user.id}`);
    }

    const updated = await db
      .prepare('SELECT id, code, email, full_name, roles_json, department_id, is_active, token_version FROM users WHERE id = ?')
      .get(target.id);
    return formatUserDto(updated);
  });

  route('DELETE', '/users/:id', async ({ db, user, params, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được vô hiệu hóa tài khoản.');
    }
    if (params.id === user.id) {
      fail(422, 'CANNOT_DELETE_SELF', 'Không thể tự vô hiệu hóa chính mình.');
    }
    const tenantId = userTenantId(user);
    const target = await db.prepare('SELECT * FROM users WHERE id = ?').get(params.id);
    if (!target) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
    if (!isSuperAdmin(user) && (target.tenant_id || DEFAULT_TENANT_ID) !== tenantId) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền vô hiệu hóa tài khoản của trung tâm khác.');
    }
    const roles = safeJson(target.roles_json, []);
    if (roles.includes('SUPER_ADMIN') && !isSuperAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Không có quyền vô hiệu hóa tài khoản Quản trị tối cao.');
    }

    const now = nowIso();
    await tx(db, async () => {
      await db
        .prepare('UPDATE users SET is_active = 0, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?')
        .run(target.id);
      await db
        .prepare('UPDATE department_memberships SET is_active = 0, updated_at = ? WHERE user_id = ? AND is_active = 1')
        .run(now, target.id);
      await db.prepare('UPDATE auth_refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?').run(now, target.id);
    });
    appCache.invalidatePrefix(db, 'departments');
    appCache.invalidatePrefix(db, 'facilities');
    log('INFO', `[users] deactivated ${target.id} by ${user.id}`);
    return { deactivated_id: target.id, is_active: false };
  });
}
