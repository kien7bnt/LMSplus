/**
 * LMSPLUS Organization & Departments Service (`backend/organization/departments.mjs`)
 * Quản lý cơ cấu tổ chức (Tổ chức / Khoa / Bộ môn / Trung tâm) và quy trình học thuật cấp bộ môn.
 */

import crypto from 'node:crypto';
import { appCache } from '../common/cache.mjs';
import { dateField, fail, nowIso, oneOf, text, tx } from '../teaching/http.mjs';
import {
  assertDepartmentScope,
  canApproveDepartmentAcademic,
  canViewCourse,
  isAdmin,
  isHeadOfDepartment,
  isPersonnelRoles,
  isStaff,
  safeJson,
  sameDept,
  sqlPersonnelRolesPredicate,
  userDepartmentIds,
} from '../teaching/scope.mjs';

const VALID_ORG_TYPES = ['ORGANIZATION', 'FACULTY', 'DEPARTMENT', 'CENTER'];
const SQL_PERSONNEL_USER = sqlPersonnelRolesPredicate('u');

async function validateDepartmentHierarchy(db, orgType, parentId, existingId = null) {
  if (!parentId) {
    if (orgType === 'DEPARTMENT') {
      fail(422, 'INVALID_ORG_HIERARCHY', 'Bộ môn (DEPARTMENT) phải trực thuộc một Khoa (FACULTY) hoặc Tổ chức gốc.');
    }
    return null;
  }
  const parent = await db.prepare('SELECT id, org_type, code, name, is_active FROM departments WHERE id = ?').get(parentId);
  if (!parent) fail(404, 'PARENT_DEPARTMENT_NOT_FOUND', 'Đơn vị cấp trên không tồn tại.');
  if (existingId && (parentId === existingId || await wouldCreateCycle(db, existingId, parentId))) {
    fail(422, 'DEPARTMENT_CYCLE', 'Không thể chọn đơn vị cấp dưới hoặc chính đơn vị này làm cấp trên.');
  }
  if (orgType === 'ORGANIZATION') {
    fail(422, 'INVALID_ORG_HIERARCHY', 'Đơn vị cấp Tổ chức gốc (ORGANIZATION) không thể có đơn vị cấp trên.');
  }
  if (orgType === 'FACULTY' && parent.org_type !== 'ORGANIZATION') {
    fail(422, 'INVALID_ORG_HIERARCHY', 'Khoa (FACULTY) chỉ có thể trực thuộc Tổ chức gốc (ORGANIZATION).');
  }
  if (orgType === 'DEPARTMENT' && !['FACULTY', 'ORGANIZATION'].includes(parent.org_type)) {
    fail(422, 'INVALID_ORG_HIERARCHY', 'Bộ môn (DEPARTMENT) chỉ có thể trực thuộc Khoa (FACULTY) hoặc Tổ chức gốc, không thể trực thuộc Bộ môn/Trung tâm.');
  }
  if (orgType === 'CENTER' && !['FACULTY', 'ORGANIZATION'].includes(parent.org_type)) {
    fail(422, 'INVALID_ORG_HIERARCHY', 'Trung tâm đào tạo chỉ có thể trực thuộc Khoa hoặc Tổ chức gốc.');
  }
  return parent;
}

async function wouldCreateCycle(db, deptId, targetParentId) {
  let cursor = targetParentId;
  const visited = new Set([deptId]);
  let hops = 0;
  while (cursor && hops < 32) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const parentRow = await db.prepare('SELECT parent_id FROM departments WHERE id = ?').get(cursor);
    if (!parentRow) break;
    cursor = parentRow.parent_id;
    hops++;
  }
  return false;
}

export function registerDepartmentRoutes(route) {
  route('GET', '/departments', async ({ db, user, url }) => {
    if (!isPersonnelRoles(user.roles)) {
      fail(403, 'FORBIDDEN', 'Học viên không có quyền truy cập dữ liệu tổ chức và nhân sự Khoa/Bộ môn.');
    }
    const activeOnly = url.searchParams.get('active_only') === '1';
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const myDepts = userDepartmentIds(user);
    const scopeKey = isAdmin(user)
      ? `ADMIN:${activeOnly ? 1 : 0}`
      : (isHeadOfDepartment(user) || isStaff(user))
        ? `DEPT:${myDepts.sort().join(',') || 'NONE'}:${activeOnly ? 1 : 0}`
        : `OTHER:${activeOnly ? 1 : 0}`;

    const basePayload = await appCache.remember(db, 'departments', scopeKey, async () => {
      const [rows, courseCounts, userRows, classCounts] = await Promise.all([
        db
          .prepare(
            `SELECT d.*, p.name AS parent_name, p.org_type AS parent_org_type,
                    u.full_name AS head_user_name, u.code AS head_user_code, u.email AS head_user_email
             FROM departments d
             LEFT JOIN departments p ON p.id = d.parent_id
             LEFT JOIN users u ON u.id = d.head_user_id
             ORDER BY CASE WHEN d.parent_id IS NULL THEN 0 ELSE 1 END, LOWER(d.name) ASC`
          )
          .all(),
        db
          .prepare(
            `SELECT dept_id AS department_id, COUNT(DISTINCT crs_id) AS cnt FROM (
               SELECT department_id AS dept_id, id AS crs_id FROM courses WHERE department_id IS NOT NULL AND department_id <> ''
               UNION
               SELECT department_id AS dept_id, course_id AS crs_id FROM course_department_relations WHERE is_active = 1
             ) sub GROUP BY dept_id`
          )
          .all(),
        db
          .prepare(
            `SELECT dept_id AS department_id, usr_id, roles_json FROM (
               SELECT u.department_id AS dept_id, u.id AS usr_id, u.roles_json AS roles_json
               FROM users u
               WHERE COALESCE(u.is_active, 1) = 1
                 AND u.department_id IS NOT NULL AND u.department_id <> ''
                 AND ${SQL_PERSONNEL_USER}
               UNION
               SELECT dm.department_id AS dept_id, dm.user_id AS usr_id, u.roles_json AS roles_json
               FROM department_memberships dm
               JOIN users u ON u.id = dm.user_id
               WHERE dm.is_active = 1 AND COALESCE(u.is_active, 1) = 1
                 AND ${SQL_PERSONNEL_USER}
             ) sub`
          )
          .all(),
        db
          .prepare(
            `SELECT COALESCE(NULLIF(sc.department_id, ''), c.department_id) AS department_id, COUNT(*) AS cnt
             FROM subject_classes sc
             LEFT JOIN courses c ON c.id = sc.course_id
             WHERE sc.status IN ('ACTIVE', 'UPCOMING')
               AND COALESCE(NULLIF(sc.department_id, ''), c.department_id) IS NOT NULL
               AND COALESCE(NULLIF(sc.department_id, ''), c.department_id) <> ''
             GROUP BY COALESCE(NULLIF(sc.department_id, ''), c.department_id)`
          )
          .all(),
      ]);

      const cMap = new Map(courseCounts.map((r) => [r.department_id, Number(r.cnt || 0)]));
      const staffIdSetsByDept = {};
      for (const r of userRows) {
        if (!r.department_id || !r.usr_id || !isPersonnelRoles(r.roles_json)) continue;
        if (!staffIdSetsByDept[r.department_id]) staffIdSetsByDept[r.department_id] = new Set();
        staffIdSetsByDept[r.department_id].add(r.usr_id);
      }
      const staffIdsByDept = Object.fromEntries(
        Object.entries(staffIdSetsByDept).map(([deptId, idSet]) => [deptId, [...idSet]])
      );
      const scMap = new Map(classCounts.map((r) => [r.department_id, Number(r.cnt || 0)]));

      let items = rows.map((d) => ({
        ...d,
        is_active: Number(d.is_active ?? 1) === 1,
        courses_count: cMap.get(d.id) || 0,
        members_count: (staffIdsByDept[d.id] || []).length,
        active_classes_count: scMap.get(d.id) || 0,
      }));

      if (!isAdmin(user) && (isHeadOfDepartment(user) || isStaff(user))) {
        items = items.filter((d) => !d.parent_id || sameDept(user, d.id));
      }
      if (activeOnly) items = items.filter((d) => d.is_active);
      return { items, staffIdsByDept };
    });

    const cachedItems = basePayload.items || [];
    const staffIdsByDept = basePayload.staffIdsByDept || {};
    const filtered = q
      ? cachedItems.filter(
          (d) =>
            (d.name || '').toLowerCase().includes(q) ||
            (d.code || '').toLowerCase().includes(q) ||
            (d.head_user_name || '').toLowerCase().includes(q)
        )
      : cachedItems;

    const uniqueStaffIds = new Set();
    for (const d of filtered) {
      for (const uid of staffIdsByDept[d.id] || []) {
        uniqueStaffIds.add(uid);
      }
    }

    return {
      items: filtered,
      capabilities: {
        can_manage: isAdmin(user),
      },
      summary: {
        total_unique_staff: uniqueStaffIds.size,
      },
    };
  });

  route('GET', '/departments/:id/summary', async ({ db, user, params }) => {
    if (!isPersonnelRoles(user.roles)) {
      fail(403, 'FORBIDDEN', 'Học viên không có quyền truy cập dữ liệu tổ chức và nhân sự Khoa/Bộ môn.');
    }
    const dept = await db
      .prepare(
        `SELECT d.*, p.name AS parent_name, p.org_type AS parent_org_type,
                u.full_name AS head_user_name, u.code AS head_user_code
         FROM departments d
         LEFT JOIN departments p ON p.id = d.parent_id
         LEFT JOIN users u ON u.id = d.head_user_id
         WHERE d.id = ?`
      )
      .get(params.id);
    if (!dept) fail(404, 'DEPARTMENT_NOT_FOUND', 'Không tìm thấy đơn vị/bộ môn.');
    if (!isAdmin(user)) {
      assertDepartmentScope(user, dept.id, 'Bạn không có quyền xem tổng hợp bộ môn khác.');
    }

    const courseCols = typeof db.columnNames === 'function' ? await db.columnNames('courses') : [];
    const hasLifecycle = courseCols.includes('lifecycle_status');
    const hasVersionCode = courseCols.includes('version_code');
    const coursesRaw = await db
      .prepare(
        `SELECT DISTINCT c.id, c.code, c.title, c.status, c.department_id,
                ${hasLifecycle ? 'c.lifecycle_status' : 'c.status'} AS syllabus_status,
                ${hasVersionCode ? 'c.version_code' : "'v2026.1'"} AS version_code,
                c.instructor_id, c.instructor_name, c.updated_at,
                COALESCE(cdr.relation_type, CASE WHEN c.department_id = ? THEN 'OWNER' ELSE 'CONSUMER' END) AS relation_type
         FROM courses c
         LEFT JOIN course_department_relations cdr ON cdr.course_id = c.id AND cdr.department_id = ? AND cdr.is_active = 1
         WHERE c.department_id = ? OR cdr.department_id = ?
         ORDER BY c.updated_at DESC`
      )
      .all(dept.id, dept.id, dept.id, dept.id);
    const courses = coursesRaw.map((c) => ({
      ...c,
      current_version: Number(String(c.version_code || '1').replace(/^v/i, '')) || 1,
    }));

    const membersFromTable = await db
      .prepare(
        `SELECT dm.id AS membership_id, dm.user_id, dm.membership_type, dm.position_title, dm.position_code,
                dm.effective_from, dm.effective_to, u.id, u.code, u.email, u.full_name, u.roles_json, u.department_id, u.is_active
         FROM department_memberships dm
         JOIN users u ON u.id = dm.user_id
         WHERE dm.department_id = ? AND dm.is_active = 1 AND COALESCE(u.is_active, 1) = 1
         ORDER BY CASE WHEN dm.membership_type = 'PRIMARY' THEN 0 ELSE 1 END, LOWER(u.full_name) ASC`
      )
      .all(dept.id);

    const seenMemberIds = new Set(membersFromTable.map((m) => m.id));
    const fallbackUsers = await db
      .prepare(
        `SELECT id, code, email, full_name, roles_json, department_id, is_active
         FROM users
         WHERE department_id = ? AND COALESCE(is_active, 1) = 1
         ORDER BY LOWER(full_name) ASC`
      )
      .all(dept.id);

    const members = [
      ...membersFromTable,
      ...fallbackUsers
        .filter((u) => !seenMemberIds.has(u.id))
        .map((u) => ({
          membership_id: null,
          user_id: u.id,
          membership_type: 'PRIMARY',
          position_title: '',
          position_code: null,
          effective_from: null,
          effective_to: null,
          ...u,
        })),
    ]
      .filter((m) => isPersonnelRoles(safeJson(m.roles_json, [])))
      .map((m) => ({
        ...m,
        is_primary_dept: m.membership_type === 'PRIMARY' || m.department_id === dept.id,
        roles: safeJson(m.roles_json, []),
        roles_json: undefined,
      }));

    const activeClsRow = await db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM subject_classes sc
         LEFT JOIN courses c ON c.id = sc.course_id
         WHERE sc.status IN ('ACTIVE', 'UPCOMING')
           AND COALESCE(NULLIF(sc.department_id, ''), c.department_id) = ?`
      )
      .get(dept.id);

    const children = await db
      .prepare('SELECT id, code, name, org_type, head_user_id, is_active FROM departments WHERE parent_id = ? ORDER BY LOWER(name) ASC')
      .all(dept.id);

    const currCols = typeof db.columnNames === 'function' ? await db.columnNames('curricula') : [];
    const hasCurrLifecycle = currCols.includes('lifecycle_status');
    const pendingCurricula =
      currCols.length === 0
        ? []
        : await db
            .prepare(
              `SELECT id, code, title, effective_date AS academic_year, status,
                      ${hasCurrLifecycle ? 'lifecycle_status' : 'status'} AS lifecycle_status,
                      updated_at
               FROM curricula
               WHERE department_id = ?
                 AND (${hasCurrLifecycle ? "lifecycle_status IN ('DRAFT', 'PENDING_APPROVAL') OR " : ''}status = 'DRAFT')
               ORDER BY updated_at DESC`
            )
            .all(dept.id);

    return {
      department: {
        ...dept,
        is_active: Number(dept.is_active ?? 1) === 1,
        active_classes_count: Number(activeClsRow?.cnt || 0),
      },
      children,
      courses,
      pending_syllabus_courses: courses.filter((c) =>
        ['SYLLABUS_SUBMITTED', 'PENDING_APPROVAL', 'DRAFT'].includes(c.syllabus_status || c.status) && c.relation_type === 'OWNER'
      ),
      pending_curricula: pendingCurricula,
      members,
      can_approve_academic: isAdmin(user) || isHeadOfDepartment(user) || isStaff(user),
    };
  });

  route('POST', '/departments', async ({ db, user, body, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được tạo đơn vị/khoa/bộ môn mới.');
    }
    const code = text(body, 'code', { required: true, min: 2, max: 40, label: 'mã đơn vị' }).toUpperCase();
    const name = text(body, 'name', { required: true, min: 2, max: 160, label: 'tên đơn vị/bộ môn' });
    const orgType = oneOf(body, 'org_type', VALID_ORG_TYPES, { fallback: 'DEPARTMENT', label: 'loại hình đơn vị' });
    const parentId = body.parent_id ? text(body, 'parent_id', { max: 64, label: 'đơn vị cấp trên' }) : null;
    const headUserId = body.head_user_id ? text(body, 'head_user_id', { max: 64, label: 'Trưởng bộ môn' }) : null;
    const description = text(body, 'description', { max: 1000, label: 'mô tả' }) || '';

    const dup = await db.prepare('SELECT id FROM departments WHERE LOWER(code) = LOWER(?)').get(code);
    if (dup) fail(409, 'DUPLICATE', `Mã đơn vị "${code}" đã tồn tại.`);

    await validateDepartmentHierarchy(db, orgType, parentId, null);
    if (headUserId) {
      const head = await db.prepare('SELECT id, roles_json FROM users WHERE id = ? AND COALESCE(is_active, 1) = 1').get(headUserId);
      if (!head) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy nhân sự được bổ nhiệm làm Trưởng bộ môn.');
      if (!isPersonnelRoles(head.roles_json)) {
        fail(422, 'INVALID_DEPARTMENT_HEAD', 'Không thể bổ nhiệm tài khoản Học viên làm Trưởng đơn vị/Bộ môn.');
      }
    }

    const id = `dept_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO departments (id, code, name, parent_id, org_type, head_user_id, description, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(id, code, name, parentId, orgType, headUserId, description, now, now);
    });

    appCache.invalidatePrefix(db, 'departments');
    log('INFO', `[org] department created ${code} (${id}) by ${user.id}`);
    return [201, await db.prepare('SELECT * FROM departments WHERE id = ?').get(id)];
  });

  route('PATCH', '/departments/:id', async ({ db, user, body, params, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được cập nhật cơ cấu đơn vị.');
    }
    const existing = await db.prepare('SELECT * FROM departments WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'DEPARTMENT_NOT_FOUND', 'Không tìm thấy đơn vị/bộ môn.');

    const updates = {};
    if ('code' in body) {
      const nextCode = text(body, 'code', { required: true, min: 2, max: 40, label: 'mã đơn vị' }).toUpperCase();
      const dup = await db.prepare('SELECT id FROM departments WHERE LOWER(code) = LOWER(?) AND id <> ?').get(nextCode, existing.id);
      if (dup) fail(409, 'DUPLICATE', `Mã đơn vị "${nextCode}" đã tồn tại.`);
      updates.code = nextCode;
    }
    if ('name' in body) updates.name = text(body, 'name', { required: true, min: 2, max: 160, label: 'tên đơn vị' });
    if ('org_type' in body) updates.org_type = oneOf(body, 'org_type', VALID_ORG_TYPES, { required: true, label: 'loại hình đơn vị' });
    if ('description' in body) updates.description = text(body, 'description', { max: 1000, label: 'mô tả' }) || '';
    if ('is_active' in body) updates.is_active = body.is_active ? 1 : 0;

    if ('parent_id' in body || 'org_type' in body) {
      const nextOrgType = updates.org_type || existing.org_type;
      const nextParent = 'parent_id' in body
        ? (body.parent_id ? text(body, 'parent_id', { max: 64, label: 'đơn vị cấp trên' }) : null)
        : existing.parent_id;
      await validateDepartmentHierarchy(db, nextOrgType, nextParent, existing.id);
      if ('org_type' in body) {
        const directChildren = await db.prepare('SELECT id, org_type FROM departments WHERE parent_id = ? AND is_active = 1').all(existing.id);
        for (const ch of directChildren) {
          if (ch.org_type === 'FACULTY' && nextOrgType !== 'ORGANIZATION') {
            fail(422, 'INVALID_ORG_HIERARCHY', 'Không thể đổi loại hình vì đang có Khoa trực thuộc bên dưới.');
          }
          if ((ch.org_type === 'DEPARTMENT' || ch.org_type === 'CENTER') && !['FACULTY', 'ORGANIZATION'].includes(nextOrgType)) {
            fail(422, 'INVALID_ORG_HIERARCHY', 'Không thể đổi loại hình vì đang có Bộ môn/Trung tâm trực thuộc bên dưới.');
          }
        }
      }
      if ('parent_id' in body) updates.parent_id = nextParent;
    }

    if ('head_user_id' in body) {
      const nextHead = body.head_user_id ? text(body, 'head_user_id', { max: 64, label: 'Trưởng bộ môn' }) : null;
      if (nextHead) {
        const u = await db.prepare('SELECT id, roles_json FROM users WHERE id = ? AND COALESCE(is_active, 1) = 1').get(nextHead);
        if (!u) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy nhân sự được bổ nhiệm.');
        if (!isPersonnelRoles(u.roles_json)) {
          fail(422, 'INVALID_DEPARTMENT_HEAD', 'Không thể bổ nhiệm tài khoản Học viên làm Trưởng đơn vị/Bộ môn.');
        }
      }
      updates.head_user_id = nextHead;
    }

    const keys = Object.keys(updates);
    if (keys.length > 0) {
      const now = nowIso();
      await tx(db, async () => {
        await db
          .prepare(`UPDATE departments SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
          .run(...keys.map((k) => updates[k]), now, existing.id);

        if ('name' in updates) {
          await db.prepare('UPDATE courses SET department_name = ? WHERE department_id = ?').run(updates.name, existing.id);
        }
      });
      appCache.invalidatePrefix(db, 'departments');
      log('INFO', `[org] department updated ${existing.id} by ${user.id}`);
    }

    return await db.prepare('SELECT * FROM departments WHERE id = ?').get(existing.id);
  });

  route('DELETE', '/departments/:id', async ({ db, user, params, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được xóa/ngừng hoạt động đơn vị.');
    }
    const existing = await db.prepare('SELECT * FROM departments WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'DEPARTMENT_NOT_FOUND', 'Không tìm thấy đơn vị/bộ môn.');
    if (!existing.parent_id) {
      fail(409, 'CANNOT_DELETE_ROOT_ORG', 'Không thể xóa đơn vị gốc của hệ thống.');
    }

    const childCnt = Number((await db.prepare('SELECT COUNT(*) AS n FROM departments WHERE parent_id = ? AND is_active = 1').get(existing.id))?.n || 0);
    const deptUserRows = await db
      .prepare(
        `SELECT u.id, u.roles_json
         FROM users u
         WHERE u.department_id = ? AND COALESCE(u.is_active, 1) = 1
         UNION
         SELECT u.id, u.roles_json
         FROM department_memberships dm
         JOIN users u ON u.id = dm.user_id
         WHERE dm.department_id = ? AND dm.is_active = 1 AND COALESCE(u.is_active, 1) = 1`
      )
      .all(existing.id, existing.id);
    const personnelUserIds = new Set(deptUserRows.filter((u) => isPersonnelRoles(u.roles_json)).map((u) => u.id));
    const userCnt = personnelUserIds.size;
    const courseCnt = Number((await db.prepare('SELECT COUNT(*) AS n FROM courses WHERE department_id = ?').get(existing.id))?.n || 0);
    if (childCnt > 0 || userCnt > 0 || courseCnt > 0) {
      fail(
        409,
        'DEPARTMENT_IN_USE',
        `Đơn vị đang có ${childCnt} đơn vị con, ${userCnt} nhân sự và ${courseCnt} khóa học. Hãy chuyển dữ liệu trước khi xóa.`
      );
    }

    await db.prepare('DELETE FROM departments WHERE id = ?').run(existing.id);
    appCache.invalidatePrefix(db, 'departments');
    log('INFO', `[org] department deleted ${existing.id} by ${user.id}`);
    return { deleted_id: existing.id };
  });

  // =========================================================================
  // KIÊM NHIỆM GIẢNG VIÊN / NHÂN SỰ ĐA BỘ MÔN (department_memberships N:N)
  // =========================================================================

  route('GET', '/departments/:id/memberships', async ({ db, user, params }) => {
    if (!isPersonnelRoles(user.roles)) {
      fail(403, 'FORBIDDEN', 'Học viên không có quyền truy cập dữ liệu tổ chức và nhân sự Khoa/Bộ môn.');
    }
    const dept = await db.prepare('SELECT id, name, code FROM departments WHERE id = ?').get(params.id);
    if (!dept) fail(404, 'DEPARTMENT_NOT_FOUND', 'Không tìm thấy đơn vị/bộ môn.');
    if (!isAdmin(user)) {
      assertDepartmentScope(user, dept.id, 'Bạn không có quyền xem danh sách nhân sự ngoài đơn vị phụ trách.');
    }
    const items = (await db
      .prepare(
        `SELECT dm.*, u.code AS user_code, u.email, u.full_name, u.roles_json, u.department_id AS primary_department_id
         FROM department_memberships dm
         JOIN users u ON u.id = dm.user_id
         WHERE dm.department_id = ? AND dm.is_active = 1 AND COALESCE(u.is_active, 1) = 1
         ORDER BY CASE WHEN dm.membership_type = 'PRIMARY' THEN 0 ELSE 1 END, LOWER(u.full_name) ASC`
      )
      .all(dept.id))
      .map((r) => ({ ...r, roles: safeJson(r.roles_json, []), roles_json: undefined }))
      .filter((r) => isPersonnelRoles(r.roles));
    return { department: dept, items };
  });

  route('POST', '/departments/:id/memberships', async ({ db, user, body, params, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được phân công/điều chuyển nhân sự giữa các Khoa/Bộ môn.');
    }
    const dept = await db.prepare('SELECT id, name FROM departments WHERE id = ?').get(params.id);
    if (!dept) fail(404, 'DEPARTMENT_NOT_FOUND', 'Không tìm thấy đơn vị/bộ môn.');
    const targetUserId = text(body, 'user_id', { required: true, max: 64, label: 'nhân sự/giảng viên' });
    const targetUser = await db.prepare('SELECT id, department_id, full_name, roles_json FROM users WHERE id = ? AND COALESCE(is_active, 1) = 1').get(targetUserId);
    if (!targetUser) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy nhân sự đang hoạt động.');
    if (!isPersonnelRoles(targetUser.roles_json)) {
      fail(422, 'STUDENT_NOT_DEPARTMENT_STAFF', 'Tài khoản Học viên không thuộc danh sách nhân sự Khoa/Bộ môn. Vui lòng quản lý học viên theo Lớp khóa học hoặc Lớp môn học.');
    }

    const membershipType = oneOf(body, 'membership_type', ['PRIMARY', 'CONCURRENT'], { fallback: 'CONCURRENT', label: 'loại phân công' });
    const positionTitle = text(body, 'position_title', { max: 120, label: 'chức vụ/chức danh' }) || '';
    const positionCode = body.position_code ? text(body, 'position_code', { max: 40, label: 'mã chức danh' }) : null;
    const effectiveFrom = dateField(body, 'effective_from', { label: 'ngày hiệu lực' }) || nowIso().slice(0, 10);
    const effectiveTo = dateField(body, 'effective_to', { label: 'ngày kết thúc' }) || null;
    if (effectiveTo && effectiveTo < effectiveFrom) {
      fail(422, 'VALIDATION_ERROR', 'Ngày kết thúc hiệu lực không được nhỏ hơn ngày bắt đầu.');
    }

    const now = nowIso();
    let membershipId = null;

    await tx(db, async () => {
      if (membershipType === 'PRIMARY') {
        await db
          .prepare("UPDATE department_memberships SET membership_type = 'CONCURRENT', updated_at = ? WHERE user_id = ? AND membership_type = 'PRIMARY' AND is_active = 1 AND department_id <> ?")
          .run(now, targetUser.id, dept.id);
        await db
          .prepare('UPDATE users SET department_id = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?')
          .run(dept.id, targetUser.id);
        await db.prepare('UPDATE auth_refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?').run(now, targetUser.id);
      }

      const existing = await db
        .prepare('SELECT id FROM department_memberships WHERE user_id = ? AND department_id = ? AND is_active = 1')
        .get(targetUser.id, dept.id);
      if (existing) {
        membershipId = existing.id;
        await db
          .prepare(
            `UPDATE department_memberships SET
               membership_type = ?, position_title = ?, position_code = ?, effective_from = ?, effective_to = ?, assigned_by = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(membershipType, positionTitle, positionCode, effectiveFrom, effectiveTo, user.id, now, existing.id);
      } else {
        membershipId = `dm_${crypto.randomBytes(5).toString('hex')}`;
        await db
          .prepare(
            `INSERT INTO department_memberships (
               id, user_id, department_id, membership_type, position_title, position_code,
               effective_from, effective_to, is_active, assigned_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
          )
          .run(membershipId, targetUser.id, dept.id, membershipType, positionTitle, positionCode, effectiveFrom, effectiveTo, user.id, now, now);
      }
    });

    appCache.invalidatePrefix(db, 'departments');
    log('INFO', `[org] membership ${membershipType} user=${targetUser.id} dept=${dept.id} by ${user.id}`);
    return [201, await db.prepare('SELECT * FROM department_memberships WHERE id = ?').get(membershipId)];
  });

  route('DELETE', '/departments/:id/memberships/:membershipId', async ({ db, user, params, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được thu hồi phân công đơn vị.');
    }
    const row = await db
      .prepare('SELECT * FROM department_memberships WHERE id = ? AND department_id = ? AND is_active = 1')
      .get(params.membershipId, params.id);
    if (!row) fail(404, 'MEMBERSHIP_NOT_FOUND', 'Không tìm thấy bản ghi phân công nhân sự.');

    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('UPDATE department_memberships SET is_active = 0, updated_at = ? WHERE id = ?').run(now, row.id);
      if (row.membership_type === 'PRIMARY') {
        const nextPrimary = await db
          .prepare('SELECT id, department_id FROM department_memberships WHERE user_id = ? AND is_active = 1 ORDER BY created_at ASC LIMIT 1')
          .get(row.user_id);
        if (nextPrimary) {
          await db.prepare("UPDATE department_memberships SET membership_type = 'PRIMARY', updated_at = ? WHERE id = ?").run(now, nextPrimary.id);
          await db.prepare('UPDATE users SET department_id = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?').run(nextPrimary.department_id, row.user_id);
        } else {
          await db.prepare('UPDATE users SET department_id = NULL, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?').run(row.user_id);
        }
        await db.prepare('UPDATE auth_refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?').run(now, row.user_id);
      }
    });

    appCache.invalidatePrefix(db, 'departments');
    log('INFO', `[org] membership removed ${row.id} user=${row.user_id} by ${user.id}`);
    return { deactivated_id: row.id, user_id: row.user_id };
  });

  route('GET', '/users/:id/memberships', async ({ db, user, params }) => {
    const target = await db.prepare('SELECT id, code, full_name, department_id, roles_json FROM users WHERE id = ?').get(params.id);
    if (!target) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
    if (!isAdmin(user) && user.id !== target.id) {
      if (!isPersonnelRoles(user.roles)) {
        fail(403, 'FORBIDDEN', 'Học viên không có quyền xem đơn vị công tác của nhân sự khác.');
      }
      assertDepartmentScope(user, target.department_id, 'Bạn không có quyền xem đơn vị công tác của nhân sự khác.');
    }
    const items = await db
      .prepare(
        `SELECT dm.*, d.code AS department_code, d.name AS department_name, d.org_type
         FROM department_memberships dm
         JOIN departments d ON d.id = dm.department_id
         WHERE dm.user_id = ? AND dm.is_active = 1
         ORDER BY CASE WHEN dm.membership_type = 'PRIMARY' THEN 0 ELSE 1 END, LOWER(d.name) ASC`
      )
      .all(target.id);
    return {
      user: {
        id: target.id,
        code: target.code,
        full_name: target.full_name,
        primary_department_id: target.department_id,
        roles: safeJson(target.roles_json, []),
      },
      items,
    };
  });

  route('PUT', '/users/:id/memberships', async ({ db, user, body, params, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được cập nhật danh sách đơn vị công tác của nhân sự.');
    }
    const target = await db.prepare('SELECT id, department_id, roles_json FROM users WHERE id = ?').get(params.id);
    if (!target) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const seenDepts = new Set();
    let primaryCount = 0;
    const normalized = [];
    for (const it of rawItems) {
      const deptId = text(it || {}, 'department_id', { required: true, max: 64, label: 'đơn vị/bộ môn' });
      if (seenDepts.has(deptId)) fail(422, 'DUPLICATE_DEPARTMENT', 'Không thể gắn trùng cùng một đơn vị cho nhân sự.');
      const dept = await db.prepare('SELECT id FROM departments WHERE id = ? AND is_active = 1').get(deptId);
      if (!dept) fail(404, 'DEPARTMENT_NOT_FOUND', `Đơn vị (${deptId}) không tồn tại hoặc đã ngừng hoạt động.`);
      seenDepts.add(deptId);
      const mType = oneOf(it || {}, 'membership_type', ['PRIMARY', 'CONCURRENT'], { fallback: 'CONCURRENT', label: 'loại phân công' });
      if (mType === 'PRIMARY') primaryCount++;
      const effFrom = dateField(it || {}, 'effective_from', { label: 'ngày hiệu lực' }) || nowIso().slice(0, 10);
      const effTo = dateField(it || {}, 'effective_to', { label: 'ngày kết thúc' }) || null;
      if (effTo && effTo < effFrom) fail(422, 'VALIDATION_ERROR', 'Ngày kết thúc không được nhỏ hơn ngày bắt đầu.');
      normalized.push({
        department_id: deptId,
        membership_type: mType,
        position_title: String(it?.position_title || '').trim().slice(0, 120),
        position_code: it?.position_code ? String(it.position_code).trim().slice(0, 40) : null,
        effective_from: effFrom,
        effective_to: effTo,
      });
    }
    if (normalized.length > 0 && !isPersonnelRoles(target.roles_json)) {
      fail(422, 'STUDENT_NOT_DEPARTMENT_STAFF', 'Không thể phân công tài khoản Học viên vào đơn vị công tác nhân sự.');
    }
    if (primaryCount > 1) {
      fail(422, 'MULTIPLE_PRIMARY_DEPARTMENTS', 'Mỗi giảng viên/nhân sự chỉ được có tối đa 1 Đơn vị chính (PRIMARY).');
    }
    if (normalized.length > 0 && primaryCount === 0) {
      normalized[0].membership_type = 'PRIMARY';
    }
    const primaryDeptId = normalized.find((x) => x.membership_type === 'PRIMARY')?.department_id || null;
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare('UPDATE department_memberships SET is_active = 0, updated_at = ? WHERE user_id = ? AND is_active = 1').run(now, target.id);
      for (const m of normalized) {
        await db
          .prepare(
            `INSERT INTO department_memberships (
               id, user_id, department_id, membership_type, position_title, position_code,
               effective_from, effective_to, is_active, assigned_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
          )
          .run(
            `dm_${crypto.randomBytes(5).toString('hex')}`,
            target.id,
            m.department_id,
            m.membership_type,
            m.position_title,
            m.position_code,
            m.effective_from,
            m.effective_to,
            user.id,
            now,
            now
          );
      }
      if (primaryDeptId !== (target.department_id || null)) {
        await db.prepare('UPDATE users SET department_id = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?').run(primaryDeptId, target.id);
        await db.prepare('UPDATE auth_refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?').run(now, target.id);
      }
    });

    appCache.invalidatePrefix(db, 'departments');
    log('INFO', `[org] synced ${normalized.length} memberships for user=${target.id} by ${user.id}`);
    return {
      user_id: target.id,
      primary_department_id: primaryDeptId,
      items: await db
        .prepare(
          `SELECT dm.*, d.code AS department_code, d.name AS department_name, d.org_type
           FROM department_memberships dm JOIN departments d ON d.id = dm.department_id
           WHERE dm.user_id = ? AND dm.is_active = 1`
        )
        .all(target.id),
    };
  });

  // =========================================================================
  // CHỦ QUẢN MÔN HỌC, ĐƠN VỊ PHỐI HỢP & CHUYỂN GIAO QUYỀN SỞ HỮU MÔN HỌC
  // =========================================================================

  route('GET', '/courses/:id/ownership', async ({ db, user, params }) => {
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem thông tin chủ quản môn học.');

    const relations = await db
      .prepare(
        `SELECT cdr.*, d.code AS department_code, d.name AS department_name, d.org_type
         FROM course_department_relations cdr
         JOIN departments d ON d.id = cdr.department_id
         WHERE cdr.course_id = ? AND cdr.is_active = 1
         ORDER BY CASE WHEN cdr.relation_type = 'OWNER' THEN 0 WHEN cdr.relation_type = 'CO_TEACHING' THEN 1 ELSE 2 END, LOWER(d.name) ASC`
      )
      .all(course.id);
    const transfers = await db
      .prepare(
        `SELECT t.*, df.name AS from_department_name, dt.name AS to_department_name
         FROM course_ownership_transfers t
         LEFT JOIN departments df ON df.id = t.from_department_id
         JOIN departments dt ON dt.id = t.to_department_id
         WHERE t.course_id = ?
         ORDER BY t.created_at DESC`
      )
      .all(course.id);

    const ownerRel = relations.find((r) => r.relation_type === 'OWNER') || null;
    const ownerDeptId = ownerRel?.department_id || course.department_id || null;
    const canManageOwnerScope = isAdmin(user) || canApproveDepartmentAcademic(user, ownerDeptId);

    return {
      course_id: course.id,
      owner_department_id: ownerDeptId,
      owner_department_name: ownerRel?.department_name || course.department_name || '',
      owner: ownerRel,
      relations,
      transfers,
      capabilities: {
        can_manage_collaborators: canManageOwnerScope,
        can_transfer_ownership: canManageOwnerScope || course.instructor_id === user.id,
        can_decide_transfer: isAdmin(user),
      },
    };
  });

  route('PUT', '/courses/:id/collaborators', async ({ db, user, body, params, log }) => {
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!canApproveDepartmentAcademic(user, course.department_id)) {
      fail(403, 'FORBIDDEN', 'Chỉ đơn vị sở hữu chính hoặc Quản trị viên mới được phân công đơn vị phối hợp/sử dụng.');
    }

    const ownerRel = await db
      .prepare("SELECT department_id FROM course_department_relations WHERE course_id = ? AND relation_type = 'OWNER' AND is_active = 1")
      .get(course.id);
    const ownerDeptId = ownerRel?.department_id || course.department_id || null;

    const rawItems = Array.isArray(body.relations)
      ? body.relations
      : [
          ...(Array.isArray(body.co_teaching_department_ids) ? body.co_teaching_department_ids.map((id) => ({ department_id: id, relation_type: 'CO_TEACHING' })) : []),
          ...(Array.isArray(body.consumer_department_ids) ? body.consumer_department_ids.map((id) => ({ department_id: id, relation_type: 'CONSUMER' })) : []),
        ];

    const normalized = [];
    const seen = new Set();
    for (const it of rawItems) {
      const deptId = text(it || {}, 'department_id', { required: true, max: 64, label: 'đơn vị phối hợp' });
      const relType = oneOf(it || {}, 'relation_type', ['CO_TEACHING', 'CONSUMER'], { fallback: 'CO_TEACHING', label: 'vai trò đơn vị' });
      if (deptId === ownerDeptId) {
        fail(422, 'OWNER_ALREADY_ASSIGNED', 'Đơn vị sở hữu chính (OWNER) không cần khai báo trùng vai trò phối hợp/sử dụng.');
      }
      const key = `${deptId}:${relType}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const dept = await db.prepare('SELECT id FROM departments WHERE id = ? AND is_active = 1').get(deptId);
      if (!dept) fail(404, 'DEPARTMENT_NOT_FOUND', `Đơn vị (${deptId}) không tồn tại hoặc đã ngừng hoạt động.`);
      normalized.push({
        department_id: deptId,
        relation_type: relType,
        note: String(it?.note || '').trim().slice(0, 300),
        effective_from: dateField(it || {}, 'effective_from', { label: 'ngày hiệu lực' }) || nowIso().slice(0, 10),
        effective_to: dateField(it || {}, 'effective_to', { label: 'ngày kết thúc' }) || null,
      });
    }

    const now = nowIso();
    await tx(db, async () => {
      await db
        .prepare("UPDATE course_department_relations SET is_active = 0, updated_at = ? WHERE course_id = ? AND relation_type IN ('CO_TEACHING', 'CONSUMER') AND is_active = 1")
        .run(now, course.id);
      for (const r of normalized) {
        await db
          .prepare(
            `INSERT INTO course_department_relations (
               id, course_id, department_id, relation_type, effective_from, effective_to, is_active, note, created_by, approved_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`
          )
          .run(`cdr_${crypto.randomBytes(5).toString('hex')}`, course.id, r.department_id, r.relation_type, r.effective_from, r.effective_to, r.note, user.id, user.id, now, now);
      }
    });

    appCache.invalidatePrefix(db, 'departments');
    log('INFO', `[org] updated collaborators for course=${course.id} (${normalized.length}) by ${user.id}`);
    return {
      course_id: course.id,
      relations: await db
        .prepare(
          `SELECT cdr.*, d.code AS department_code, d.name AS department_name, d.org_type
           FROM course_department_relations cdr JOIN departments d ON d.id = cdr.department_id
           WHERE cdr.course_id = ? AND cdr.is_active = 1`
        )
        .all(course.id),
    };
  });

  route('POST', '/courses/:id/ownership-transfer', async ({ db, user, body, params, log }) => {
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!canApproveDepartmentAcademic(user, course.department_id) && course.instructor_id !== user.id) {
      fail(403, 'FORBIDDEN', 'Bạn không có quyền đề xuất chuyển giao quyền sở hữu môn học này.');
    }

    const toDeptId = text(body, 'to_department_id', { required: true, max: 64, label: 'đơn vị tiếp nhận sở hữu' });
    const toDept = await db.prepare('SELECT id, name FROM departments WHERE id = ? AND is_active = 1').get(toDeptId);
    if (!toDept) fail(404, 'DEPARTMENT_NOT_FOUND', 'Đơn vị tiếp nhận không tồn tại hoặc đã ngừng hoạt động.');

    const currentOwner = await db
      .prepare("SELECT department_id FROM course_department_relations WHERE course_id = ? AND relation_type = 'OWNER' AND is_active = 1")
      .get(course.id);
    const fromDeptId = currentOwner?.department_id || course.department_id || null;
    if (fromDeptId === toDept.id) {
      fail(422, 'SAME_OWNER_DEPARTMENT', 'Đơn vị tiếp nhận trùng với đơn vị đang sở hữu môn học.');
    }

    const effectiveDate = dateField(body, 'effective_date', { label: 'ngày hiệu lực chuyển giao' }) || nowIso().slice(0, 10);
    const keepPreviousAsCoTeaching = Boolean(body.keep_previous_as_co_teaching);
    const reason = text(body, 'reason', { max: 500, label: 'lý do chuyển giao' }) || 'Chuyển giao đơn vị chủ quản môn học';
    const executeImmediately = isAdmin(user) && body.require_approval !== true;
    const now = nowIso();
    const transferId = `cot_${crypto.randomBytes(5).toString('hex')}`;

    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO course_ownership_transfers (
             id, course_id, from_department_id, to_department_id, effective_date, keep_previous_as_co_teaching,
             reason, status, requested_by, requested_by_name, approved_by, approved_by_name, approved_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          transferId,
          course.id,
          fromDeptId,
          toDept.id,
          effectiveDate,
          keepPreviousAsCoTeaching ? 1 : 0,
          reason,
          executeImmediately ? 'COMPLETED' : 'PENDING',
          user.id,
          user.full_name || '',
          executeImmediately ? user.id : null,
          executeImmediately ? user.full_name || '' : null,
          executeImmediately ? now : null,
          now
        );

      if (executeImmediately) {
        await applyCourseOwnershipTransfer(db, {
          course,
          fromDeptId,
          toDept,
          effectiveDate,
          keepPreviousAsCoTeaching,
          approverId: user.id,
          now,
        });
      }
    });

    appCache.invalidatePrefix(db, 'departments');
    log('INFO', `[org] ownership-transfer course=${course.id} -> ${toDept.id} (${executeImmediately ? 'COMPLETED' : 'PENDING'}) by ${user.id}`);
    return [201, await db.prepare('SELECT * FROM course_ownership_transfers WHERE id = ?').get(transferId)];
  });

  route('POST', '/courses/:id/ownership-transfers/:transferId/decision', async ({ db, user, body, params, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được phê duyệt chuyển giao quyền sở hữu môn học giữa các đơn vị.');
    }
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    const trRow = await db.prepare('SELECT * FROM course_ownership_transfers WHERE id = ? AND course_id = ?').get(params.transferId, course.id);
    if (!trRow) fail(404, 'TRANSFER_NOT_FOUND', 'Không tìm thấy yêu cầu chuyển giao.');
    if (trRow.status !== 'PENDING') {
      fail(409, 'TRANSFER_ALREADY_PROCESSED', 'Yêu cầu chuyển giao này đã được xử lý trước đó.');
    }

    const decision = oneOf(body, 'decision', ['APPROVE', 'REJECT'], { required: true, label: 'quyết định phê duyệt' });
    const now = nowIso();
    const toDept = await db.prepare('SELECT id, name FROM departments WHERE id = ?').get(trRow.to_department_id);
    if (!toDept) fail(404, 'DEPARTMENT_NOT_FOUND', 'Đơn vị tiếp nhận không còn tồn tại.');

    await tx(db, async () => {
      if (decision === 'REJECT') {
        await db
          .prepare(
            `UPDATE course_ownership_transfers SET status = 'REJECTED', approved_by = ?, approved_by_name = ?, approved_at = ? WHERE id = ?`
          )
          .run(user.id, user.full_name || '', now, trRow.id);
      } else {
        await db
          .prepare(
            `UPDATE course_ownership_transfers SET status = 'COMPLETED', approved_by = ?, approved_by_name = ?, approved_at = ? WHERE id = ?`
          )
          .run(user.id, user.full_name || '', now, trRow.id);
        await applyCourseOwnershipTransfer(db, {
          course,
          fromDeptId: trRow.from_department_id || course.department_id,
          toDept,
          effectiveDate: trRow.effective_date,
          keepPreviousAsCoTeaching: Number(trRow.keep_previous_as_co_teaching) === 1,
          approverId: user.id,
          now,
        });
      }
    });

    appCache.invalidatePrefix(db, 'departments');
    log('INFO', `[org] transfer ${trRow.id} decision=${decision} by ${user.id}`);
    return await db.prepare('SELECT * FROM course_ownership_transfers WHERE id = ?').get(trRow.id);
  });
}

async function applyCourseOwnershipTransfer(db, { course, fromDeptId, toDept, effectiveDate, keepPreviousAsCoTeaching, approverId, now }) {
  await db
    .prepare("UPDATE course_department_relations SET is_active = 0, effective_to = ?, updated_at = ? WHERE course_id = ? AND relation_type = 'OWNER' AND is_active = 1")
    .run(effectiveDate, now, course.id);
  await db
    .prepare("UPDATE course_department_relations SET is_active = 0, updated_at = ? WHERE course_id = ? AND department_id = ? AND is_active = 1")
    .run(now, course.id, toDept.id);
  await db
    .prepare(
      `INSERT INTO course_department_relations (
         id, course_id, department_id, relation_type, effective_from, is_active, note, created_by, approved_by, created_at, updated_at
       ) VALUES (?, ?, ?, 'OWNER', ?, 1, 'Chủ quản hiện hành sau chuyển giao', ?, ?, ?, ?)`
    )
    .run(`cdr_${crypto.randomBytes(5).toString('hex')}`, course.id, toDept.id, effectiveDate, approverId, approverId, now, now);

  if (keepPreviousAsCoTeaching && fromDeptId && fromDeptId !== toDept.id) {
    const prevExists = await db
      .prepare("SELECT id FROM course_department_relations WHERE course_id = ? AND department_id = ? AND relation_type = 'CO_TEACHING' AND is_active = 1")
      .get(course.id, fromDeptId);
    if (!prevExists) {
      await db
        .prepare(
          `INSERT INTO course_department_relations (
             id, course_id, department_id, relation_type, effective_from, is_active, note, created_by, approved_by, created_at, updated_at
           ) VALUES (?, ?, ?, 'CO_TEACHING', ?, 1, 'Đơn vị chủ quản trước chuyển giao giữ vai trò phối hợp', ?, ?, ?, ?)`
        )
        .run(`cdr_${crypto.randomBytes(5).toString('hex')}`, course.id, fromDeptId, effectiveDate, approverId, approverId, now, now);
    }
  }

  await db
    .prepare('UPDATE courses SET department_id = ?, department_name = ?, updated_at = ? WHERE id = ?')
    .run(toDept.id, toDept.name, now, course.id);
}
