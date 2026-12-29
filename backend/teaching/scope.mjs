/**
 * LMSPLUS Teaching Module — RBAC + Data Scope.
 * Mọi kiểm tra quyền được thực hiện tại Backend; Frontend chỉ dùng `capabilities` để ẩn/hiện nút.
 *
 * Vai trò chuẩn trong cùng 1 hệ thống RBAC thống nhất:
 *  - SUPER_ADMIN: Toàn quyền quản trị hạ tầng & tổ chức
 *  - ADMIN: Quản trị hệ thống / đơn vị gốc
 *  - ACADEMIC_STAFF: Giáo vụ (giới hạn chặt theo department_id)
 *  - HEAD_OF_DEPARTMENT: Trưởng bộ môn (tách permission riêng: duyệt đề cương/khung CT & bảng giờ giảng trong bộ môn, KHÔNG có quyền xóa user hay đổi cấu hình Provider toàn hệ thống)
 *  - INSTRUCTOR: Giảng viên
 *  - TEACHING_ASSISTANT: Trợ giảng (theo flag-scoped trên lớp)
 *  - STUDENT: Học viên
 */

import { fail, someAsync } from './http.mjs';

/** Chính sách nghiệp vụ: mặc định chỉ Giáo vụ/Quản trị được thêm/bớt học viên. */
export const INSTRUCTOR_CAN_MANAGE_ROSTER = process.env.LMSPLUS_INSTRUCTOR_CAN_MANAGE_ROSTER === 'true';

export const DEFAULT_TENANT_ID = 'ten_default';

export function userTenantId(user) {
  return String(user?.tenant_id || DEFAULT_TENANT_ID);
}

export function sameTenant(user, row) {
  if (!row) return false;
  return String(row.tenant_id || DEFAULT_TENANT_ID) === userTenantId(user);
}

export const has = (user, role) => {
  const roleList = Array.isArray(user?.effective_roles)
    ? user.effective_roles
    : Array.isArray(user?.roles)
      ? user.roles
      : [];
  return roleList.includes(role);
};
export const isSuperAdmin = (user) => has(user, 'SUPER_ADMIN');
export const isAdmin = (user) => has(user, 'ADMIN') || isSuperAdmin(user);
export const isStaff = (user) => has(user, 'ACADEMIC_STAFF');
export const isHeadOfUnit = (user) => has(user, 'HEAD_OF_UNIT');
export const isHeadOfDepartment = (user) => has(user, 'HEAD_OF_DEPARTMENT') || isHeadOfUnit(user);
export const isInstructor = (user) => has(user, 'INSTRUCTOR');
export const isPersonalTeacher = (user) => has(user, 'PERSONAL_TEACHER');
export const isTA = (user) => has(user, 'TEACHING_ASSISTANT');
export const isStudent = (user) => has(user, 'STUDENT');

/** Kiểm tra quyền chức năng thống nhất từ RBAC (`user.permissions`), giữ fallback tương thích ngược nếu mock unit test không nạp permissions. */
export function hasRbacPermission(user, permKey, fallbackAllowed = false) {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(permKey);
  }
  return Boolean(fallbackAllowed);
}

export function requireRbacPermission(
  user,
  permKey,
  fallbackAllowed = false,
  { code = 'PERMISSION_DENIED', message = 'Tài khoản của bạn chưa được cấp quyền thực hiện thao tác này.' } = {}
) {
  if (!hasRbacPermission(user, permKey, fallbackAllowed)) {
    fail(403, code, message);
  }
  return true;
}

export function hasOutcomePermission(user, permKey) {
  if (!user) return false;
  let fallback = false;
  switch (permKey) {
    case 'outcomes.view':
      fallback = isAdmin(user) || isStaff(user) || isHeadOfDepartment(user) || isInstructor(user) || isTA(user) || isStudent(user);
      break;
    case 'outcomes.manage':
    case 'outcomes.finalize':
      fallback = isAdmin(user) || isStaff(user) || isHeadOfDepartment(user);
      break;
    case 'outcomes.evaluate':
      fallback = isAdmin(user) || isStaff(user) || isHeadOfDepartment(user) || isInstructor(user);
      break;
    default:
      fallback = false;
  }
  return hasRbacPermission(user, permKey, fallback);
}

export function requireOutcomePermission(user, permKey, message = 'Tài khoản của bạn chưa được cấp quyền thực hiện thao tác chuẩn đầu ra này.') {
  return requireRbacPermission(user, permKey, hasOutcomePermission(user, permKey), {
    code: 'OUTCOME_PERMISSION_DENIED',
    message,
  });
}

/** Danh sách vai trò thuộc nhóm Cán bộ & Giáo viên (loại trừ Học viên / Khách). */
export const PERSONNEL_ROLES = Object.freeze([
  'SUPER_ADMIN',
  'ADMIN',
  'HEAD_OF_UNIT',
  'ACADEMIC_STAFF',
  'HEAD_OF_DEPARTMENT',
  'INSTRUCTOR',
  'TEACHING_ASSISTANT',
  'ASSISTANT',
  'CONTENT_ADMIN',
  'FINANCE',
  'AUDITOR',
]);
const PERSONNEL_ROLE_SET = new Set(PERSONNEL_ROLES);

/** Trả về true nếu người dùng có ít nhất một vai trò Cán bộ hoặc Giáo viên. */
export function isPersonnelRoles(roles) {
  let list = [];
  if (Array.isArray(roles)) {
    list = roles;
  } else if (typeof roles === 'string') {
    const raw = roles.trim();
    const parsed = safeJson(raw, null);
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (raw) {
      list = raw.replace(/^[{[]|[}\]]$/g, '').split(',').map((s) => s.replace(/^["']|["']$/g, '').trim());
    }
  }
  return list.some((r) => {
    const normalized = String(r || '').trim().toUpperCase();
    return normalized !== '' && PERSONNEL_ROLE_SET.has(normalized);
  });
}

/** Tạo mệnh đề SQL (tương thích SQLite & PostgreSQL) lọc tài khoản Cán bộ & Giáo viên. */
export function sqlPersonnelRolesPredicate(alias = 'u') {
  const col = alias ? `COALESCE(${alias}.roles_json, '')` : "COALESCE(roles_json, '')";
  return `(${PERSONNEL_ROLES.map((r) => `${col} LIKE '%"${r}"%'`).join(' OR ')})`;
}

export function userDepartmentIds(user) {
  const out = new Set();
  if (user?.department_id) out.add(String(user.department_id));
  if (Array.isArray(user?.department_ids)) {
    for (const d of user.department_ids) {
      if (d) out.add(String(d));
    }
  }
  return [...out];
}

/** Kiểm tra trùng đơn vị/bộ môn nghiêm ngặt qua đơn vị chính hoặc kiêm nhiệm (không bypass khi null). */
export const sameDept = (user, deptId) => {
  if (!deptId) return false;
  return userDepartmentIds(user).includes(String(deptId));
};

/**
 * Bắt buộc người dùng có phạm vi thuộc `targetDeptId` (trừ ADMIN / SUPER_ADMIN).
 * Ngăn triệt để lỗi bảo mật khi ACADEMIC_STAFF hoặc HEAD_OF_DEPARTMENT thiếu department_id vẫn lọt qua check.
 */
export function assertDepartmentScope(user, targetDeptId, message = 'Bạn không có quyền thao tác ngoài bộ môn/đơn vị phụ trách.') {
  if (isAdmin(user)) return true;
  const depts = userDepartmentIds(user);
  if (depts.length === 0) {
    fail(403, 'DEPARTMENT_SCOPE_REQUIRED', 'Tài khoản của bạn chưa được gán đơn vị/bộ môn phụ trách.');
  }
  if (!targetDeptId || !depts.includes(String(targetDeptId))) {
    fail(403, 'OUT_OF_SCOPE', message);
  }
  return true;
}

/** Quyền phê duyệt học thuật cấp bộ môn (Đề cương, Khung CT, Giờ giảng bộ môn): ADMIN, ACADEMIC_STAFF hoặc HEAD_OF_DEPARTMENT đúng bộ môn. */
export function canApproveDepartmentAcademic(user, deptId) {
  if (isAdmin(user)) return true;
  if (isHeadOfDepartment(user) || isStaff(user)) {
    return sameDept(user, deptId);
  }
  return false;
}

export async function staffAssignments(db, userId, classId = null) {
  const rows = classId
    ? await db.prepare(
        `SELECT * FROM teaching_staff_assignments WHERE user_id = ? AND subject_class_id = ? AND is_active = 1`
      ).all(userId, classId)
    : await db.prepare(`SELECT * FROM teaching_staff_assignments WHERE user_id = ? AND is_active = 1`).all(userId);
  return rows.map((r) => ({ ...r, permissions: safeJson(r.permissions_json, {}) }));
}

export function safeJson(text, fallback) {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
}

// ----------------------------------------------------------------- Courses

export function parseCourseAuthorIds(course) {
  const out = [];
  const seen = new Set();
  if (course?.instructor_id) {
    const id = String(course.instructor_id).trim();
    if (id) {
      seen.add(id);
      out.push(id);
    }
  }
  const raw = Array.isArray(course?.author_instructor_ids)
    ? course.author_instructor_ids
    : safeJson(course?.co_instructor_ids_json, []);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const id = String(item || '').trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

export function isCourseAuthor(user, course) {
  if (!user?.id || !course) return false;
  return parseCourseAuthorIds(course).includes(String(user.id));
}

export function isPersonalCourseOwner(user, course) {
  if (!user?.id || !course) return false;
  if (!isPersonalTeacher(user)) return false;
  if (!course.workspace_id) return false;
  const uid = String(user.id);
  return (
    String(course.owner_user_id || '') === uid ||
    String(course.instructor_id || '') === uid ||
    String(course.created_by || '') === uid
  );
}

export function canCreateCourse(user) {
  return isAdmin(user) || isStaff(user) || isHeadOfDepartment(user) || isInstructor(user);
}

export function canDeleteCourse(user, course) {
  if (!course) return false;
  if (isPersonalCourseOwner(user, course) && (!course.tenant_id || sameTenant(user, course))) return true;
  if (!sameTenant(user, course)) return false;
  if (isAdmin(user)) return true;
  if ((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, course.department_id)) return true;
  return isInstructor(user) && String(course.instructor_id || '') === String(user?.id || '');
}

export function canManageCourse(db, user, course) {
  if (!course) return false;
  if (isPersonalCourseOwner(user, course) && (!course.tenant_id || sameTenant(user, course))) return true;
  if (!sameTenant(user, course)) return false;
  if (isAdmin(user)) return true;
  if ((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, course.department_id)) return true;
  if (isInstructor(user) && isCourseAuthor(user, course)) return true;
  return false;
}

/** Trợ giảng được cấp quyền hoặc giảng viên/cán bộ đơn vị CO_TEACHING → chỉ sửa bản nháp. */
export async function canEditCourseDraft(db, user, course) {
  if (!course) return false;
  if (canManageCourse(db, user, course)) return true;
  if (!sameTenant(user, course)) return false;
  const userDepts = userDepartmentIds(user);
  if (userDepts.length > 0 && !isStudent(user) && !isTA(user)) {
    try {
      const ph = userDepts.map(() => '?').join(',');
      const allowedTypes = (isStaff(user) || isHeadOfDepartment(user))
        ? "('OWNER', 'CO_TEACHING')"
        : "('CO_TEACHING')";
      const rel = await db
        .prepare(
          `SELECT 1 FROM course_department_relations
           WHERE course_id = ? AND department_id IN (${ph}) AND relation_type IN ${allowedTypes} AND is_active = 1 LIMIT 1`
        )
        .get(course.id, ...userDepts);
      if (rel) return true;
    } catch { /* ignore if table not ready */ }
  }
  return await someAsync(await staffAssignments(db, user.id), async (a) => {
    if (!a.permissions.can_manage_materials) return false;
    const cls = await db.prepare('SELECT course_id FROM subject_classes WHERE id = ?').get(a.subject_class_id);
    return cls && cls.course_id === course.id;
  });
}

export async function canViewCourse(db, user, course) {
  if (!course) return false;
  if (canManageCourse(db, user, course)) return true;
  if (!sameTenant(user, course)) return false;
  const userDepts = userDepartmentIds(user);
  if (userDepts.length > 0 && !isStudent(user)) {
    try {
      const ph = userDepts.map(() => '?').join(',');
      const allowedTypes = (isStaff(user) || isHeadOfDepartment(user))
        ? "('OWNER', 'CO_TEACHING', 'CONSUMER')"
        : "('CO_TEACHING', 'CONSUMER')";
      const rel = await db
        .prepare(
          `SELECT 1 FROM course_department_relations
           WHERE course_id = ? AND department_id IN (${ph}) AND relation_type IN ${allowedTypes} AND is_active = 1 LIMIT 1`
        )
        .get(course.id, ...userDepts);
      if (rel) return true;
    } catch { /* ignore if table not ready */ }
  }
  return await someAsync(await staffAssignments(db, user.id), async (a) => {
    const cls = await db.prepare('SELECT course_id FROM subject_classes WHERE id = ?').get(a.subject_class_id);
    return cls && cls.course_id === course.id;
  });
}

/** SQL WHERE cho danh sách khóa học theo phạm vi dữ liệu (đơn vị chính/kiêm nhiệm & sở hữu/phối hợp/sử dụng). */
export function courseScopeSql(user, alias = 'c') {
  const tenantId = userTenantId(user);
  const tenantCond = `COALESCE(${alias}.tenant_id, '${DEFAULT_TENANT_ID}') = ?`;
  if (isAdmin(user)) return { sql: tenantCond, params: [tenantId] };
  const clauses = [];
  const params = [];
  const depts = userDepartmentIds(user);
  if (depts.length > 0 && !isStudent(user)) {
    const ph = depts.map(() => '?').join(',');
    if (isStaff(user) || isHeadOfDepartment(user)) {
      clauses.push(`${alias}.department_id IN (${ph})`);
      params.push(...depts);
      clauses.push(`${alias}.id IN (SELECT cdr.course_id FROM course_department_relations cdr WHERE cdr.department_id IN (${ph}) AND cdr.is_active = 1)`);
      params.push(...depts);
    } else if (isInstructor(user)) {
      clauses.push(`${alias}.id IN (SELECT cdr.course_id FROM course_department_relations cdr WHERE cdr.department_id IN (${ph}) AND cdr.relation_type IN ('CO_TEACHING', 'CONSUMER') AND cdr.is_active = 1)`);
      params.push(...depts);
    }
  }
  if (isInstructor(user)) {
    const safeUid = String(user.id || '').replace(/"/g, '');
    clauses.push(`(${alias}.instructor_id = ? OR COALESCE(${alias}.co_instructor_ids_json, '[]') LIKE ?)`);
    params.push(user.id, `%"${safeUid}"%`);
  }
  clauses.push(`${alias}.id IN (SELECT sc.course_id FROM subject_classes sc
                 JOIN teaching_staff_assignments t ON t.subject_class_id = sc.id
                 WHERE t.user_id = ? AND t.is_active = 1)`);
  params.push(user.id);
  const orgSql = `(${tenantCond} AND (${clauses.join(' OR ')}))`;
  const orgParams = [tenantId, ...params];
  if (isPersonalTeacher(user)) {
    const personalCond = `(${alias}.workspace_id IS NOT NULL AND ${alias}.workspace_id <> '' AND (${alias}.owner_user_id = ? OR ${alias}.instructor_id = ? OR ${alias}.created_by = ?))`;
    return {
      sql: `(${orgSql} OR ${personalCond})`,
      params: [...orgParams, user.id, user.id, user.id],
    };
  }
  return { sql: orgSql, params: orgParams };
}

// ----------------------------------------------------------------- Classes

export function canCreateClass(user) {
  return isAdmin(user) || isStaff(user) || isHeadOfDepartment(user) || isInstructor(user);
}

export async function classRole(db, user, cls) {
  if (!cls || !sameTenant(user, cls)) return null;
  if (isAdmin(user)) return 'ADMIN';
  if (isStaff(user) && sameDept(user, cls.department_id)) return 'ACADEMIC_STAFF';
  if (isHeadOfDepartment(user) && sameDept(user, cls.department_id)) return 'HEAD_OF_DEPARTMENT';
  const assignment = (await staffAssignments(db, user.id, cls.id))[0];
  if (assignment) return assignment.staff_role;
  if (isStudent(user)) {
    const e = await db
      .prepare(`SELECT 1 FROM class_enrollments WHERE subject_class_id = ? AND student_id = ? AND status = 'ACTIVE'`)
      .get(cls.id, user.id);
    if (e) return 'STUDENT';
  }
  return null;
}

export async function classCapabilities(db, user, cls) {
  const role = await classRole(db, user, cls);
  const assignment = cls?.id && user?.id && !['ADMIN', 'STUDENT'].includes(role || '')
    ? ((await staffAssignments(db, user.id, cls.id))[0] || null)
    : null;
  const perms = assignment ? assignment.permissions : {};
  const admin = role === 'ADMIN' || role === 'ACADEMIC_STAFF';
  const deptHead = role === 'HEAD_OF_DEPARTMENT';
  const instructor =
    role === 'PRIMARY_INSTRUCTOR' ||
    role === 'CO_INSTRUCTOR' ||
    Boolean(assignment && ['PRIMARY_INSTRUCTOR', 'CO_INSTRUCTOR'].includes(assignment.staff_role));
  const isDraft = cls.status === 'DRAFT';
  return {
    role,
    can_view: Boolean(role),
    can_view_roster: Boolean(role) && role !== 'STUDENT',
    can_manage_class: admin || instructor,
    can_manage_sessions: admin || deptHead || instructor,
    can_manage_roster: admin || (instructor && INSTRUCTOR_CAN_MANAGE_ROSTER),
    can_manage_staff: admin || deptHead,
    can_take_attendance: !isDraft && (admin || instructor || (role === 'TEACHING_ASSISTANT' && Boolean(perms.can_take_attendance))),
    can_lock_attendance: !isDraft && admin,
    can_confirm_teaching_log: !isDraft && (instructor || role === 'ADMIN'),
    can_approve_academic: admin || deptHead,
  };
}

export function classScopeSql(user, alias = 'sc') {
  const tenantId = userTenantId(user);
  const tenantCond = `COALESCE(${alias}.tenant_id, '${DEFAULT_TENANT_ID}') = ?`;
  if (isAdmin(user)) return { sql: tenantCond, params: [tenantId] };
  const clauses = [];
  const params = [];
  const depts = userDepartmentIds(user);
  if ((isStaff(user) || isHeadOfDepartment(user)) && depts.length > 0) {
    const ph = depts.map(() => '?').join(',');
    clauses.push(`${alias}.department_id IN (${ph})`);
    params.push(...depts);
  }
  clauses.push(`${alias}.id IN (SELECT subject_class_id FROM teaching_staff_assignments WHERE user_id = ? AND is_active = 1)`);
  params.push(user.id);
  return { sql: `(${tenantCond} AND (${clauses.join(' OR ')}))`, params: [tenantId, ...params] };
}
