/**
 * LMSPLUS Teaching Module — Lớp học, học viên, phân công, buổi học, lịch dạy, tổng quan, nhật ký giảng dạy.
 */

import crypto from 'node:crypto';
import { CLASS_STATUSES, DELIVERY_MODES, insertClassSession, vnIso, vnDate, vnDateTime } from './schema.mjs';
import {
  canCreateClass, classCapabilities, classScopeSql, canViewCourse, courseScopeSql,
  isAdmin, isStaff, isHeadOfDepartment, isInstructor, isStudent, INSTRUCTOR_CAN_MANAGE_ROSTER,
  staffAssignments, safeJson, userDepartmentIds, parseCourseAuthorIds,
} from './scope.mjs';
import {
  fail, pageParams, nowIso, nowVn, text, intField, oneOf, dateField, timeField, tx, publicUser,
  compareVietnameseName,
  mapAsync,
} from './http.mjs';
import { getClassContentVersionKey } from './masterSchema.mjs';
import { ensureClassCohortRosterShared, syncCohortRosterToClasses } from './curriculaAndCohorts.mjs';
import { inheritCourseTemplatesToClass } from './assessmentsAndAssignments.mjs';
import { seedUnscheduledSessionsForClass } from './timetableEngine.mjs';
import { getAttendancePolicy, rateFromCounts } from './attendance.mjs';
import { virtualRoomSummaryDto } from './virtualClassroom.mjs';
import {
  VIRTUAL_PROVIDERS,
  API_VIRTUAL_PROVIDERS,
  EXTERNAL_NO_SYNC_NOTICE,
  defaultVirtualPlatformName,
  formatVirtualMeetingId,
  normalizeVirtualProvider,
  encryptSecret,
  decryptJsonCredentials,
  createProviderAdapter,
  extractMeetingIdFromUrl,
} from './virtualProviders.mjs';

const CLASS_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const CLASS_ORIGINS = ['COHORT_LINKED', 'STANDALONE'];

async function resolveClassInstructor(db, user, instructorId, courseId = null) {
  const instructor = await db.prepare('SELECT * FROM users WHERE id = ?').get(instructorId);
  if (!instructor || !safeJson(instructor.roles_json, []).includes('INSTRUCTOR')) {
    fail(422, 'VALIDATION_ERROR', 'Giảng viên phụ trách không hợp lệ.', { field: 'instructor_id' });
  }
  if (!isAdmin(user)) {
    const allowedDepts = new Set(userDepartmentIds(user));
    if (courseId) {
      const courseRow = await db
        .prepare('SELECT department_id, instructor_id, co_instructor_ids_json FROM courses WHERE id = ?')
        .get(courseId);
      if (courseRow && parseCourseAuthorIds(courseRow).includes(String(instructor.id))) {
        return instructor;
      }
      if (courseRow?.department_id) allowedDepts.add(courseRow.department_id);
      const relRows = await db
        .prepare('SELECT department_id FROM course_department_relations WHERE course_id = ? AND is_active = 1')
        .all(courseId);
      for (const rel of relRows) {
        if (rel?.department_id) allowedDepts.add(rel.department_id);
      }
    }
    const instDepts = new Set([instructor.department_id].filter(Boolean));
    const memRows = await db
      .prepare('SELECT department_id FROM department_memberships WHERE user_id = ? AND is_active = 1')
      .all(instructor.id);
    for (const m of memRows) {
      if (m?.department_id) instDepts.add(m.department_id);
    }
    const hasOverlap = allowedDepts.size === 0 || [...instDepts].some((d) => allowedDepts.has(d));
    if (!hasOverlap) {
      fail(403, 'OUT_OF_SCOPE', 'Giảng viên không thuộc đơn vị hoặc khoa phối hợp giảng dạy.');
    }
  }
  return instructor;
}

export async function getClass(db, id) {
  return await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(id) || null;
}

export async function requireClassAccess(db, user, id, capability = 'can_view') {
  const cls = await getClass(db, id);
  if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp học.');
  const caps = await classCapabilities(db, user, cls);
  if (!caps.can_view) fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không có quyền truy cập lớp học này.');
  if (!caps[capability]) fail(403, 'CLASS_ACTION_FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này trong lớp.');
  return { cls, caps };
}

export async function requireSession(db, user, sessionId, capability = 'can_view') {
  const session = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(sessionId);
  if (!session) fail(404, 'SESSION_NOT_FOUND', 'Không tìm thấy buổi học.');
  const { cls, caps } = await requireClassAccess(db, user, session.subject_class_id, capability);
  return { session, cls, caps };
}

async function classStaff(db, classId) {
  return (await db
    .prepare(
      `SELECT t.id AS assignment_id, t.staff_role, t.permissions_json, u.id, u.code, u.full_name, u.email
       FROM teaching_staff_assignments t JOIN users u ON u.id = t.user_id
       WHERE t.subject_class_id = ? AND t.is_active = 1
       ORDER BY CASE t.staff_role WHEN 'PRIMARY_INSTRUCTOR' THEN 0 WHEN 'CO_INSTRUCTOR' THEN 1 ELSE 2 END, u.full_name`
    )
    .all(classId))
    .map((r) => ({ ...publicUser(r), assignment_id: r.assignment_id, staff_role: r.staff_role, permissions: JSON.parse(r.permissions_json || '{}') }));
}

async function classCounters(db, cls) {
  const now = nowVn();
  const [stuRow, sess, agg, next, policy] = await Promise.all([
    db.prepare(`SELECT COUNT(*) n FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'`).get(cls.id),
    db
      .prepare(
        `SELECT COUNT(*) total,
           SUM(CASE WHEN scheduled_end_at < ? THEN 1 ELSE 0 END) done,
           SUM(CASE WHEN scheduled_end_at < ? AND attendance_saved_at IS NULL THEN 1 ELSE 0 END) unmarked
         FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED'`
      )
      .get(now, now, cls.id),
    db
      .prepare(
        `SELECT
           SUM(CASE WHEN ar.attendance_status = 'PRESENT' THEN 1 ELSE 0 END) p,
           SUM(CASE WHEN ar.attendance_status = 'LATE' THEN 1 ELSE 0 END) l,
           SUM(CASE WHEN ar.attendance_status = 'EXCUSED_ABSENCE' THEN 1 ELSE 0 END) e,
           SUM(CASE WHEN ar.attendance_status = 'UNEXCUSED_ABSENCE' THEN 1 ELSE 0 END) a
         FROM attendance_records ar JOIN sessions s ON s.session_id = ar.class_session_id
         WHERE ar.subject_class_id = ? AND s.session_status <> 'CANCELLED'`
      )
      .get(cls.id),
    db
      .prepare(
        `SELECT session_id, session_title, scheduled_start_at, scheduled_end_at, room_or_link,
                delivery_mode, virtual_room_id, live_status, attendance_sync_status
         FROM sessions
         WHERE subject_class_id = ? AND session_status <> 'CANCELLED' AND scheduled_end_at >= ?
         ORDER BY scheduled_start_at LIMIT 1`
      )
      .get(cls.id, now),
    getAttendancePolicy(db),
  ]);
  const students = stuRow?.n || 0;
  return {
    student_count: students,
    sessions_total: sess?.total || 0,
    sessions_done: sess?.done || 0,
    sessions_unmarked: sess?.unmarked || 0,
    attendance_rate: rateFromCounts(
      { PRESENT: agg?.p || 0, LATE: agg?.l || 0, EXCUSED_ABSENCE: agg?.e || 0, UNEXCUSED_ABSENCE: agg?.a || 0 },
      policy
    ),
    next_session: next ? { ...next, virtual_room: await virtualRoomSummaryDto(db, next) } : null,
  };
}

export async function classDto(db, cls, user = null) {
  const [course, cohort, courseVersion, staff, caps, counters] = await Promise.all([
    cls.course_id ? db.prepare('SELECT id, code, title, status FROM courses WHERE id = ?').get(cls.course_id) : null,
    cls.cohort_id ? db.prepare('SELECT id, code, title, status FROM program_cohorts WHERE id = ?').get(cls.cohort_id) : null,
    cls.course_version_id
      ? db.prepare('SELECT id, version_number, version_label, published_at FROM course_versions WHERE id = ?').get(cls.course_version_id)
      : null,
    classStaff(db, cls.id),
    user ? classCapabilities(db, user, cls) : null,
    classCounters(db, cls),
  ]);
  return {
    id: cls.id,
    code: cls.code,
    title: cls.title,
    subject: cls.subject || '',
    description: cls.description || '',
    course: course || null,
    cohort_id: cls.cohort_id || null,
    cohort: cohort || null,
    course_version_id: cls.course_version_id || null,
    course_version_number: cls.course_version_number || null,
    course_version: courseVersion || null,
    start_date: cls.start_date,
    end_date: cls.end_date,
    max_students: cls.max_students,
    delivery_mode: cls.delivery_mode,
    class_origin: cls.class_origin || (cls.cohort_id ? 'COHORT_LINKED' : 'STANDALONE'),
    standalone_reason: cls.standalone_reason || null,
    status: cls.status,
    room: cls.room || '',
    schedule_text: cls.schedule_text || '',
    department_id: cls.department_id,
    staff,
    updated_at: cls.updated_at,
    ...(user ? { capabilities: caps } : {}),
    ...counters,
  };
}

async function readClassFields(db, user, body, { partial }) {
  const f = {};
  const req = !partial;
  if (!partial || 'code' in body) {
    const code = text(body, 'code', { required: true, max: 40, label: 'mã lớp' });
    if (!CLASS_CODE_RE.test(code)) fail(422, 'VALIDATION_ERROR', 'Mã lớp chỉ gồm chữ, số, dấu chấm, gạch ngang.', { field: 'code' });
    f.code = code.toUpperCase();
  }
  if (!partial || 'title' in body) f.title = text(body, 'title', { required: req || 'title' in body, min: 2, max: 200, label: 'tên lớp' });
  if (!partial || 'subject' in body) f.subject = text(body, 'subject', { max: 100, label: 'môn học' });
  if (!partial || 'description' in body) f.description = text(body, 'description', { max: 2000, label: 'mô tả' });
  if (!partial || 'room' in body) f.room = text(body, 'room', { max: 200, label: 'phòng học / đường dẫn' });
  if (!partial || 'schedule_text' in body) f.schedule_text = text(body, 'schedule_text', { max: 300, label: 'lịch học' });
  if (!partial || 'start_date' in body) f.start_date = dateField(body, 'start_date', { label: 'ngày bắt đầu' });
  if (!partial || 'end_date' in body) f.end_date = dateField(body, 'end_date', { label: 'ngày kết thúc' });
  if (!partial || 'max_students' in body) f.max_students = intField(body, 'max_students', { min: 1, max: 1000, label: 'sĩ số tối đa' });
  if (!partial || 'delivery_mode' in body) f.delivery_mode = oneOf(body, 'delivery_mode', DELIVERY_MODES, { fallback: 'OFFLINE', label: 'hình thức học' });
  if ('status' in body) f.status = oneOf(body, 'status', CLASS_STATUSES, { required: true, label: 'trạng thái' });
  if ('course_id' in body) {
    if (!body.course_id) {
      f.course_id = null;
    } else {
      const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(body.course_id);
      if (!course) fail(422, 'VALIDATION_ERROR', 'Khóa học không tồn tại.', { field: 'course_id' });
      if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền sử dụng khóa học này.');
      if (course.status === 'ARCHIVED' || course.status === 'INACTIVE') {
        fail(422, 'VALIDATION_ERROR', 'Không thể liên kết với khóa học đã lưu trữ hoặc ngừng hoạt động.', { field: 'course_id' });
      }
      f.course_id = course.id;
    }
  }
  return f;
}

function assertDates(start, end) {
  if (start && end && end < start) fail(422, 'VALIDATION_ERROR', 'Ngày kết thúc phải sau ngày bắt đầu.', { field: 'end_date' });
}

async function sessionsDtoBatch(db, rows, rosterSize = null) {
  if (!rows || rows.length === 0) return [];
  const ids = rows.map((r) => r.session_id);
  const inClause = ids.map(() => '?').join(',');
  const [attRows, roomRows] = await Promise.all([
    db
      .prepare(`SELECT class_session_id, attendance_status st, COUNT(*) n FROM attendance_records WHERE class_session_id IN (${inClause}) GROUP BY class_session_id, attendance_status`)
      .all(...ids),
    Promise.all(rows.map((s) => (s.virtual_room_id || s.delivery_mode !== 'OFFLINE' ? virtualRoomSummaryDto(db, s) : Promise.resolve(null)))),
  ]);
  const countsMap = new Map();
  for (const r of attRows) {
    const cur = countsMap.get(r.class_session_id) || {};
    cur[r.st] = r.n;
    countsMap.set(r.class_session_id, cur);
  }
  const now = nowVn();
  return rows.map((s, idx) => {
    const counts = countsMap.get(s.session_id) || {};
    const marked = Object.values(counts).reduce((a, b) => a + b, 0);
    let attendance_state = 'NOT_STARTED';
    if (s.session_status === 'CANCELLED') attendance_state = 'CANCELLED';
    else if (s.attendance_locked_at) attendance_state = 'LOCKED';
    else if (s.attendance_saved_at) attendance_state = 'SAVED';
    else if (s.scheduled_start_at <= now) attendance_state = 'NEEDS_ATTENDANCE';
    return {
      id: s.session_id,
      class_id: s.subject_class_id,
      class_code: s.subject_class_code,
      title: s.session_title,
      start_at: s.scheduled_start_at,
      end_at: s.scheduled_end_at,
      room_or_link: s.room_or_link || '',
      session_status: s.session_status,
      cancel_reason: s.cancel_reason || '',
      instructor_name: s.actual_instructor_name || s.scheduled_instructor_name || '',
      attendance_state,
      attendance_saved_at: s.attendance_saved_at,
      attendance_locked_at: s.attendance_locked_at,
      counts,
      marked_count: marked,
      roster_size: rosterSize,
      confirmation_status: s.confirmation_status,
      confirmation_deadline_at: s.confirmation_deadline_at,
      confirmed_at: s.confirmed_at,
      is_late_confirmation: Boolean(s.is_late_confirmation),
      delivery_mode: s.delivery_mode || 'OFFLINE',
      teaching_content: s.teaching_content || '',
      live_status: s.live_status || 'NOT_STARTED',
      live_started_at: s.live_started_at || null,
      live_ended_at: s.live_ended_at || null,
      attendance_sync_status: s.attendance_sync_status || 'IDLE',
      virtual_room: roomRows[idx] || null,
    };
  });
}

async function sessionDto(db, s, rosterSize = null) {
  const [res] = await sessionsDtoBatch(db, [s], rosterSize);
  return res;
}

async function findUsersByIdentifiers(db, identifiers) {
  const found = [];
  const notFound = [];
  for (const raw of identifiers) {
    const key = String(raw).trim();
    if (!key) continue;
    const u = await db.prepare('SELECT * FROM users WHERE id = ? OR UPPER(code) = UPPER(?) OR LOWER(email) = LOWER(?)').get(key, key, key);
    if (!u || !JSON.parse(u.roles_json).includes('STUDENT')) notFound.push(key);
    else found.push(u);
  }
  return { found, notFound };
}

async function refreshClassStudentCount(db, classId) {
  const activeCount = (await db
    .prepare(`SELECT COUNT(*) n FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'`)
    .get(classId)).n;
  await db.prepare('UPDATE subject_classes SET student_count = ?, updated_at = ? WHERE id = ?').run(activeCount, nowIso(), classId);
  return activeCount;
}

async function enrollStudents(db, user, cls, identifiers, log, enrollmentSource = 'ACADEMIC_ASSIGNED') {
  if (identifiers.length === 0) fail(422, 'VALIDATION_ERROR', 'Danh sách học viên trống.');
  if (identifiers.length > 1000) fail(422, 'VALIDATION_ERROR', 'Tối đa 1000 học viên mỗi lần.');
  const { found, notFound } = await findUsersByIdentifiers(db, identifiers);
  const result = { added: [], reactivated: [], already_enrolled: [], not_found: notFound };
  await tx(db, async () => {
    for (const u of found) {
      const e = await db.prepare('SELECT * FROM class_enrollments WHERE subject_class_id = ? AND student_id = ?').get(cls.id, u.id);
      if (e && e.status === 'ACTIVE') {
        result.already_enrolled.push(u.code);
        continue;
      }
      if (cls.max_students) {
        const n = (await db.prepare(`SELECT COUNT(*) n FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'`).get(cls.id)).n;
        if (n >= cls.max_students) fail(422, 'CLASS_FULL', `Lớp đã đủ sĩ số tối đa (${cls.max_students}).`);
      }
      if (e) {
        await db.prepare(`UPDATE class_enrollments SET status = 'ACTIVE', enrollment_source = ?, dropped_at = NULL, enrolled_at = ?, updated_by = ? WHERE id = ?`)
          .run(enrollmentSource, nowIso(), user.id, e.id);
        result.reactivated.push(u.code);
      } else {
        await db.prepare(
          `INSERT INTO class_enrollments (id, subject_class_id, student_id, enrollment_source, status, enrolled_at, updated_by)
           VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`
        ).run(crypto.randomUUID(), cls.id, u.id, enrollmentSource, nowIso(), user.id);
        result.added.push(u.code);
      }
    }
    await refreshClassStudentCount(db, cls.id);
  });
  log('INFO', `[teaching] roster ${cls.code}: +${result.added.length} ~${result.reactivated.length} (${enrollmentSource}) by ${user.id}`);
  return result;
}

export function registerClassRoutes(route) {
  // ---------- Năng lực của người dùng hiện tại
  route('GET', '/me', async ({ db, user }) => ({
    user: {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      roles: user.roles,
      department_id: user.department_id,
      department_ids: user.department_ids || (user.department_id ? [user.department_id] : []),
      memberships: user.memberships || [],
    },
    can_create_course: canCreateClass(user),
    can_create_class: canCreateClass(user),
    can_pick_instructor: isAdmin(user) || isStaff(user) || isHeadOfDepartment(user),
    instructor_can_manage_roster: INSTRUCTOR_CAN_MANAGE_ROSTER,
    attendance_policy: await getAttendancePolicy(db),
  }));

  // ---------- Tra cứu người dùng (phục vụ chọn giảng viên / thêm học viên)
  route('GET', '/users', async ({ db, user, url }) => {
    const role = url.searchParams.get('role');
    if (!['STUDENT', 'INSTRUCTOR', 'TEACHING_ASSISTANT'].includes(role)) fail(422, 'VALIDATION_ERROR', 'Vai trò tra cứu không hợp lệ.');
    const allowed =
      isAdmin(user) ||
      isStaff(user) ||
      (isHeadOfDepartment(user) && role !== 'STUDENT') ||
      (role === 'STUDENT' && isInstructor(user) && INSTRUCTOR_CAN_MANAGE_ROSTER);
    if (!allowed) fail(403, 'USER_LOOKUP_FORBIDDEN', 'Bạn không có quyền tra cứu danh sách người dùng.');
    const q = (url.searchParams.get('q') || '').trim();
    const params = [`%"${role}"%`];
    let where = "LOWER(u.roles_json) LIKE LOWER(?)";
    if (!isAdmin(user)) {
      const depts = userDepartmentIds(user);
      if (isHeadOfDepartment(user) && depts.length === 0) {
        fail(403, 'DEPARTMENT_SCOPE_REQUIRED', 'Tài khoản của bạn chưa được gán đơn vị/bộ môn phụ trách.');
      }
      if (depts.length > 0) {
        const ph = depts.map(() => '?').join(',');
        where += ` AND (u.department_id IN (${ph}) OR u.id IN (SELECT user_id FROM department_memberships WHERE department_id IN (${ph}) AND is_active = 1))`;
        params.push(...depts, ...depts);
      }
    }
    if (q) {
      where += " AND (LOWER(u.full_name) LIKE LOWER(?) OR LOWER(u.code) LIKE LOWER(?) OR LOWER(u.email) LIKE LOWER(?))";
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const rows = await db
      .prepare(
        `SELECT u.id, u.code, u.full_name, u.email, u.department_id,
                COALESCE(
                  d.name,
                  (SELECT d2.name
                   FROM department_memberships dm
                   JOIN departments d2 ON d2.id = dm.department_id
                   WHERE dm.user_id = u.id AND dm.is_active = 1
                   ORDER BY dm.is_primary DESC, dm.created_at ASC
                   LIMIT 1)
                ) AS department_name
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         WHERE ${where}
         ORDER BY u.full_name
         LIMIT 100`
      )
      .all(...params);
    return {
      items: rows.map((r) => ({
        ...publicUser(r),
        department_id: r.department_id || null,
        department_name: r.department_name || null,
      })),
    };
  });

  // ---------- Danh sách lớp
  route('GET', '/classes', async ({ db, user, url }) => {
    const { page, size, offset } = pageParams(url, 12, 100);
    const scope = classScopeSql(user);
    const where = [scope.sql];
    const params = [...scope.params];
    const q = (url.searchParams.get('q') || '').trim();
    if (q) {
      where.push("(LOWER(sc.code) LIKE LOWER(?) OR LOWER(sc.title) LIKE LOWER(?))");
      params.push(`%${q}%`, `%${q}%`);
    }
    const status = url.searchParams.get('status');
    if (status && status !== 'ALL') {
      where.push('sc.status = ?');
      params.push(status);
    } else if (!status) {
      where.push("sc.status <> 'ARCHIVED'");
    }
    const courseId = url.searchParams.get('course_id');
    if (courseId) {
      where.push('sc.course_id = ?');
      params.push(courseId);
    }
    const classOrigin = url.searchParams.get('class_origin');
    if (classOrigin && CLASS_ORIGINS.includes(classOrigin)) {
      where.push("COALESCE(sc.class_origin, CASE WHEN sc.cohort_id IS NOT NULL THEN 'COHORT_LINKED' ELSE 'STANDALONE' END) = ?");
      params.push(classOrigin);
    }
    const whereSql = where.join(' AND ');
    const total = (await db.prepare(`SELECT COUNT(*) n FROM subject_classes sc WHERE ${whereSql}`).get(...params)).n;
    const rows = await db
      .prepare(
        `SELECT sc.* FROM subject_classes sc WHERE ${whereSql}
         ORDER BY CASE sc.status WHEN 'ACTIVE' THEN 0 WHEN 'UPCOMING' THEN 1 WHEN 'DRAFT' THEN 2 ELSE 3 END, sc.code
         LIMIT ? OFFSET ?`
      )
      .all(...params, size, offset);
    return { items: await mapAsync(rows, async (r) => await classDto(db, r, user)), page, page_size: size, total };
  });

  // ---------- Tạo lớp
  route('POST', '/classes', async ({ db, user, body, log }) => {
    if (!canCreateClass(user)) fail(403, 'CLASS_CREATE_FORBIDDEN', 'Bạn chưa được cấp quyền tạo lớp học.');
    const f = await readClassFields(db, user, body, { partial: false });
    assertDates(f.start_date, f.end_date);
    if (await db.prepare('SELECT 1 FROM subject_classes WHERE UPPER(code) = ?').get(f.code)) {
      fail(409, 'CLASS_CODE_EXISTS', `Mã lớp "${f.code}" đã tồn tại.`, { field: 'code' });
    }
    // Giảng viên phụ trách
    let instructor;
    if ((isAdmin(user) || isStaff(user)) && body.instructor_id) {
      instructor = await resolveClassInstructor(db, user, body.instructor_id, f.course_id);
    } else if (isInstructor(user)) {
      instructor = await db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    } else {
      fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn giảng viên phụ trách.', { field: 'instructor_id' });
    }
    const status = f.status || 'UPCOMING';
    if (!['DRAFT', 'UPCOMING', 'ACTIVE'].includes(status)) fail(422, 'VALIDATION_ERROR', 'Lớp mới chỉ có thể ở trạng thái Nháp, Sắp diễn ra hoặc Đang học.');
    const id = `sc_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    const course = f.course_id ? await db.prepare('SELECT * FROM courses WHERE id = ?').get(f.course_id) : null;

    const classOrigin = oneOf(body || {}, 'class_origin', CLASS_ORIGINS, {
      fallback: 'COHORT_LINKED',
      label: 'nguồn lớp môn',
    });
    let cohortId = classOrigin === 'STANDALONE'
      ? null
      : (text(body, 'cohort_id', { max: 80, label: 'lớp khóa học' }) || null);
    const standaloneReason = classOrigin === 'STANDALONE'
      ? (text(body, 'standalone_reason', { max: 500, label: 'lý do mở lớp độc lập' }) || '')
      : '';

    if (classOrigin === 'COHORT_LINKED' && !cohortId) {
      fail(
        422,
        'COHORT_REQUIRED_FOR_LINKED_CLASS',
        'Lớp môn học mặc định phải gắn với một Lớp khóa học. Nếu tạo lớp ngắn hạn hoặc chuyên đề mở, vui lòng chọn chế độ Lớp môn độc lập (STANDALONE).',
        { field: 'cohort_id' }
      );
    }

    let cohortRow = null;
    if (cohortId) {
      cohortRow = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(cohortId);
      if (!cohortRow) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học liên kết.');
      const userDepts = userDepartmentIds(user);
      if (!isAdmin(user) && cohortRow.department_id && userDepts.length > 0 && !userDepts.includes(cohortRow.department_id)) {
        fail(403, 'OUT_OF_SCOPE', 'Lớp khóa học không thuộc đơn vị của bạn.');
      }
    }

    let courseVersionId = null;
    let courseVersionNumber = null;
    let versionPinStatus = 'PINNED';
    if (f.course_id) {
      const requestedVerId = text(body, 'course_version_id', { max: 80, label: 'phiên bản môn học' }) || null;
      const verRow = requestedVerId
        ? await db.prepare("SELECT id, version_number, status FROM course_versions WHERE id = ? AND course_id = ?").get(requestedVerId, f.course_id)
        : await db.prepare("SELECT id, version_number, status FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1").get(f.course_id);
      if (requestedVerId && (!verRow || (verRow.status && verRow.status !== 'PUBLISHED'))) {
        fail(422, 'COURSE_VERSION_NOT_FOUND', 'Phiên bản môn học được chọn không tồn tại hoặc chưa ban hành.');
      }
      if (verRow) {
        courseVersionId = verRow.id;
        courseVersionNumber = verRow.version_number;
      } else {
        versionPinStatus = 'LEGACY_NEEDS_REVIEW';
      }
    }

    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO subject_classes (id, course_id, cohort_id, class_origin, standalone_reason, course_version_id, course_version_number, curriculum_version_id, version_pin_status, code, title, subject, description, instructor_name, ta_names_json,
           schedule_text, room, student_count, start_date, end_date, max_students, delivery_mode, status, department_id,
           created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, f.course_id || null, cohortId, classOrigin, standaloneReason, courseVersionId, courseVersionNumber, cohortRow?.curriculum_version_id || null, versionPinStatus, f.code, f.title, f.subject || (course ? course.subject : null), f.description,
        instructor.full_name, f.schedule_text, f.room, f.start_date, f.end_date, f.max_students, f.delivery_mode,
        status, instructor.department_id || user.department_id || (course ? course.department_id : null), user.id, now, now);
      await db.prepare(
        `INSERT INTO teaching_staff_assignments (id, subject_class_id, user_id, staff_role, permissions_json, is_active,
           assigned_by, created_at, updated_at) VALUES (?, ?, ?, 'PRIMARY_INSTRUCTOR', ?, 1, ?, ?, ?)`
      ).run(crypto.randomUUID(), id, instructor.id, '{"can_manage_materials":true,"can_take_attendance":true}', user.id, now, now);
      if (cohortId) {
        await syncCohortRosterToClasses(db, cohortId, user, [id]);
      }
      if (f.course_id && body?.skip_template_inheritance !== true) {
        const createdCls = await getClass(db, id);
        await inheritCourseTemplatesToClass(db, createdCls, user);
        if (body?.skip_unscheduled_seed !== true) {
          await seedUnscheduledSessionsForClass(db, createdCls, { user });
        }
      }
    });
    log('INFO', `[teaching] class created ${f.code} by ${user.id}`);
    return [201, await classDto(db, await getClass(db, id), user)];
  });

  // ---------- Chi tiết lớp + việc cần xử lý
  route('GET', '/classes/:id', async ({ db, user, params }) => {
    const { cls, caps } = await requireClassAccess(db, user, params.id);
    if (caps.role === 'STUDENT') fail(403, 'CLASS_ACCESS_DENIED', 'Học viên xem lớp tại mục "Lớp của tôi".');
    if (cls.cohort_id) await ensureClassCohortRosterShared(db, cls, user);
    const now = nowVn();
    const [upRows, unmarkedRows, unconfRows] = await Promise.all([
      db.prepare(`SELECT * FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED' AND COALESCE(schedule_state, 'PUBLISHED') <> 'UNSCHEDULED' AND scheduled_end_at >= ? ORDER BY scheduled_start_at LIMIT 5`).all(cls.id, now),
      db.prepare(`SELECT * FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED' AND COALESCE(schedule_state, 'PUBLISHED') <> 'UNSCHEDULED' AND scheduled_start_at <= ? AND attendance_saved_at IS NULL ORDER BY scheduled_start_at DESC LIMIT 10`).all(cls.id, now),
      db.prepare(`SELECT * FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED' AND COALESCE(schedule_state, 'PUBLISHED') <> 'UNSCHEDULED' AND scheduled_end_at < ? AND confirmation_status IN ('AWAITING_CONFIRMATION','OVERDUE_UNCONFIRMED') ORDER BY scheduled_start_at DESC LIMIT 10`).all(cls.id, now),
    ]);
    const [upcoming, unmarked, unconfirmed] = await Promise.all([
      sessionsDtoBatch(db, upRows),
      sessionsDtoBatch(db, unmarkedRows),
      sessionsDtoBatch(db, unconfRows),
    ]);
    let progress = null;
    if (cls.course_id) {
      const total = (await db
        .prepare(`SELECT COUNT(*) n FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id WHERE ch.course_id = ? AND ch.status = 'PUBLISHED' AND l.publish_status = 'PUBLISHED'`)
        .get(cls.course_id)).n;
      const done = (await db
        .prepare(
          `SELECT COUNT(*) n FROM lesson_progress p JOIN class_enrollments e ON e.subject_class_id = p.subject_class_id AND e.student_id = p.student_id AND e.status = 'ACTIVE'
           JOIN lessons l ON l.id = p.lesson_id AND l.publish_status = 'PUBLISHED'
           WHERE p.subject_class_id = ? AND p.status = 'COMPLETED'`
        )
        .get(cls.id)).n;
      const students = (await db.prepare(`SELECT COUNT(*) n FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'`).get(cls.id)).n;
      progress = { published_lessons: total, avg_completion_pct: total && students ? Math.round((done / (total * students)) * 1000) / 10 : 0 };
    }
    return { ...await classDto(db, cls), capabilities: caps, upcoming_sessions: upcoming, sessions_need_attendance: unmarked, logs_unconfirmed: unconfirmed, progress };
  });

  route('PATCH', '/classes/:id', async ({ db, user, body, params, log }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_manage_class');
    const f = await readClassFields(db, user, body, { partial: true });
    if (f.code && f.code !== cls.code && await db.prepare('SELECT 1 FROM subject_classes WHERE UPPER(code) = ? AND id <> ?').get(f.code, cls.id)) {
      fail(409, 'CLASS_CODE_EXISTS', `Mã lớp "${f.code}" đã tồn tại.`, { field: 'code' });
    }
    assertDates(f.start_date ?? cls.start_date, f.end_date ?? cls.end_date);

    let cohortChanged = false;
    let nextCohortId = cls.cohort_id || null;
    const currentOrigin = cls.class_origin || (cls.cohort_id ? 'COHORT_LINKED' : 'STANDALONE');
    const nextOrigin = (body && 'class_origin' in body)
      ? oneOf(body, 'class_origin', CLASS_ORIGINS, { required: true, label: 'nguồn lớp môn' })
      : (body && 'cohort_id' in body && body.cohort_id ? 'COHORT_LINKED' : currentOrigin);

    if (body && ('cohort_id' in body || 'class_origin' in body || 'standalone_reason' in body)) {
      if (nextOrigin === 'STANDALONE') {
        nextCohortId = null;
        if ('standalone_reason' in body) {
          f.standalone_reason = text(body, 'standalone_reason', { max: 500, label: 'lý do mở lớp độc lập' }) || '';
        }
      } else {
        if ('cohort_id' in body) {
          nextCohortId = body.cohort_id ? text(body, 'cohort_id', { max: 80, label: 'lớp khóa học' }) : null;
        }
        if (!nextCohortId) {
          fail(
            422,
            'COHORT_REQUIRED_FOR_LINKED_CLASS',
            'Lớp môn học gắn với Lớp khóa học phải chọn cohort_id.',
            { field: 'cohort_id' }
          );
        }
        f.standalone_reason = '';
      }

      let cohortRow = null;
      if (nextCohortId) {
        cohortRow = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(nextCohortId);
        if (!cohortRow) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học liên kết.');
        const userDepts = userDepartmentIds(user);
        if (!isAdmin(user) && cohortRow.department_id && userDepts.length > 0 && !userDepts.includes(cohortRow.department_id)) {
          fail(403, 'OUT_OF_SCOPE', 'Lớp khóa học không thuộc đơn vị của bạn.');
        }
      }
      if (nextOrigin !== cls.class_origin) {
        f.class_origin = nextOrigin;
      }
      if (nextCohortId !== (cls.cohort_id || null)) {
        f.cohort_id = nextCohortId;
        f.curriculum_version_id = cohortRow?.curriculum_version_id || null;
        cohortChanged = true;
      }
    }

    let nextPrimary = null;
    if ((isAdmin(user) || isStaff(user)) && body && typeof body.instructor_id === 'string' && body.instructor_id.trim()) {
      const cand = await resolveClassInstructor(db, user, body.instructor_id.trim(), f.course_id ?? cls.course_id);
      nextPrimary = cand;
      f.instructor_name = cand.full_name;
    }

    const keys = Object.keys(f);
    await tx(db, async () => {
      if (keys.length) {
        await db.prepare(`UPDATE subject_classes SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
          .run(...keys.map((k) => f[k]), nowIso(), cls.id);
      }
      if (cohortChanged) {
        await db.prepare(
          `UPDATE class_enrollments SET status = 'DROPPED', dropped_at = ?, updated_by = ?
           WHERE subject_class_id = ? AND status = 'ACTIVE' AND enrollment_source = 'COHORT_SYNCED'`
        ).run(nowIso(), user.id, cls.id);
        if (nextCohortId) {
          await syncCohortRosterToClasses(db, nextCohortId, user, [cls.id]);
        } else {
          await refreshClassStudentCount(db, cls.id);
        }
      } else if (nextCohortId && f.status && !['ARCHIVED', 'CANCELLED'].includes(f.status)) {
        await syncCohortRosterToClasses(db, nextCohortId, user, [cls.id]);
      }
      if (nextPrimary) {
        const curPrimary = await db
          .prepare(`SELECT * FROM teaching_staff_assignments WHERE subject_class_id = ? AND staff_role = 'PRIMARY_INSTRUCTOR' AND is_active = 1`)
          .get(cls.id);
        if (!curPrimary || curPrimary.user_id !== nextPrimary.id) {
          await db.prepare(`UPDATE teaching_staff_assignments SET is_active = 0, updated_at = ? WHERE subject_class_id = ? AND staff_role = 'PRIMARY_INSTRUCTOR' AND is_active = 1`)
            .run(nowIso(), cls.id);
          await db.prepare(
            `INSERT INTO teaching_staff_assignments (id, subject_class_id, user_id, staff_role, permissions_json, is_active, assigned_by, created_at, updated_at)
             VALUES (?, ?, ?, 'PRIMARY_INSTRUCTOR', '{"can_manage_materials":true,"can_take_attendance":true}', 1, ?, ?, ?)`
          ).run(crypto.randomUUID(), cls.id, nextPrimary.id, user.id, nowIso(), nowIso());
        }
      }
    });
    if (keys.length || nextPrimary) {
      log('INFO', `[teaching] class ${cls.code} updated (${keys.join(',')}) by ${user.id}`);
    }
    return await classDto(db, await getClass(db, cls.id), user);
  });

  route('DELETE', '/classes/:id', async ({ db, user, params, log }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_manage_class');
    if (cls.status !== 'DRAFT') {
      const enrollCnt = Number(
        (await db.prepare(`SELECT COUNT(*) AS n FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'`).get(cls.id))?.n || 0
      );
      const sessionCnt = Number(
        (await db.prepare(`SELECT COUNT(*) AS n FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED' AND COALESCE(schedule_state, 'PUBLISHED') <> 'UNSCHEDULED'`).get(cls.id))?.n || 0
      );
      const examCnt = Number(
        (await db.prepare(`SELECT COUNT(*) AS n FROM class_exams WHERE subject_class_id = ?`).get(cls.id))?.n || 0
      );
      const assignCnt = Number(
        (await db.prepare(`SELECT COUNT(*) AS n FROM class_assignments WHERE subject_class_id = ?`).get(cls.id))?.n || 0
      );
      if (enrollCnt > 0 || sessionCnt > 0 || examCnt > 0 || assignCnt > 0) {
        fail(
          409,
          'CLASS_IN_USE',
          'Không thể xóa lớp môn học đã có học viên, buổi học hoặc dữ liệu đánh giá. Hãy chuyển sang Hủy hoặc Lưu trữ.'
        );
      }
    }
    await tx(db, async () => {
      await db.prepare('DELETE FROM class_enrollments WHERE subject_class_id = ?').run(cls.id);
      await db.prepare('DELETE FROM teaching_staff_assignments WHERE subject_class_id = ?').run(cls.id);
      await db.prepare('DELETE FROM sessions WHERE subject_class_id = ?').run(cls.id);
      await db.prepare('DELETE FROM class_exams WHERE subject_class_id = ?').run(cls.id);
      await db.prepare('DELETE FROM class_assignments WHERE subject_class_id = ?').run(cls.id);
      await db.prepare('DELETE FROM class_lesson_customs WHERE subject_class_id = ?').run(cls.id);
      await db.prepare('DELETE FROM class_lesson_blocks WHERE subject_class_id = ?').run(cls.id);
      await db.prepare('DELETE FROM subject_classes WHERE id = ?').run(cls.id);
    });
    log('INFO', `[teaching] class ${cls.code} (${cls.id}) deleted by ${user.id}`);
    return { deleted_id: cls.id };
  });

  // ---------- Học viên
  route('GET', '/classes/:id/students', async ({ db, user, params, url }) => {
    const { cls, caps } = await requireClassAccess(db, user, params.id, 'can_view_roster');
    if (cls.cohort_id) await ensureClassCohortRosterShared(db, cls, user);
    const status = url.searchParams.get('status') || 'ACTIVE';
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    let rows = await db
      .prepare(
        `SELECT e.student_id, e.enrollment_source, e.status, e.enrolled_at, e.dropped_at, u.code, u.full_name, u.email
         FROM class_enrollments e JOIN users u ON u.id = e.student_id WHERE e.subject_class_id = ?`
      )
      .all(cls.id);
    if (status !== 'ALL') rows = rows.filter((r) => r.status === status);
    if (q) rows = rows.filter((r) => `${r.code} ${r.full_name} ${r.email}`.toLowerCase().includes(q));
    const policy = await getAttendancePolicy(db);
    const att = await db
      .prepare(
        `SELECT ar.student_id, ar.attendance_status st, COUNT(*) n FROM attendance_records ar
         JOIN sessions s ON s.session_id = ar.class_session_id
         WHERE ar.subject_class_id = ? AND s.session_status <> 'CANCELLED' GROUP BY ar.student_id, ar.attendance_status`
      )
      .all(cls.id);
    const attMap = {};
    for (const a of att) (attMap[a.student_id] ||= {})[a.st] = a.n;
    let totalLessons = 0;
    const doneMap = {};
    const verKey = getClassContentVersionKey(cls);
    if (cls.course_version_id) {
      const cv = await db.prepare('SELECT snapshot_json FROM course_versions WHERE id = ?').get(cls.course_version_id);
      const snap = safeJson(cv?.snapshot_json, null);
      if (snap && Array.isArray(snap.lessons)) {
        totalLessons = snap.lessons.length;
        const allowedIds = new Set(snap.lessons.map((l) => l.id));
        for (const r of await db
          .prepare(`SELECT student_id, lesson_id FROM lesson_progress WHERE subject_class_id = ? AND content_version_key = ? AND status = 'COMPLETED'`)
          .all(cls.id, verKey)) {
          if (allowedIds.has(r.lesson_id)) doneMap[r.student_id] = (doneMap[r.student_id] || 0) + 1;
        }
      }
    } else if (cls.course_id) {
      totalLessons = (await db
        .prepare(`SELECT COUNT(*) n FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id WHERE ch.course_id = ? AND ch.status = 'PUBLISHED' AND l.publish_status = 'PUBLISHED'`)
        .get(cls.course_id)).n;
      for (const r of await db
        .prepare(`SELECT p.student_id, COUNT(*) n FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id AND l.publish_status = 'PUBLISHED' WHERE p.subject_class_id = ? AND p.content_version_key = ? AND p.status = 'COMPLETED' GROUP BY p.student_id`)
        .all(cls.id, verKey)) doneMap[r.student_id] = r.n;
    }
    rows.sort((a, b) => compareVietnameseName(a.full_name, b.full_name));
    return {
      items: rows.map((r) => {
        const counts = attMap[r.student_id] || {};
        return {
          id: r.student_id,
          code: r.code,
          full_name: r.full_name,
          email: r.email,
          enrollment_source: r.enrollment_source || 'ACADEMIC_ASSIGNED',
          status: r.status,
          enrolled_at: r.enrolled_at,
          dropped_at: r.dropped_at,
          attendance: {
            present: counts.PRESENT || 0,
            late: counts.LATE || 0,
            excused: counts.EXCUSED_ABSENCE || 0,
            absent: counts.UNEXCUSED_ABSENCE || 0,
            rate: rateFromCounts(counts, policy),
          },
          progress: { completed: doneMap[r.student_id] || 0, total: totalLessons },
        };
      }),
      capabilities: caps,
    };
  });

  route('POST', '/classes/:id/students', async ({ db, user, body, params, log }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_manage_roster');
    const ids = Array.isArray(body.students) ? body.students : [];
    const src = oneOf(body, 'enrollment_source', ['ACADEMIC_ASSIGNED', 'COHORT_SYNCED', 'MAKEUP', 'RETAKE', 'SUPPLEMENTAL'], {
      fallback: 'ACADEMIC_ASSIGNED',
      label: 'nguồn ghi danh',
    });
    return await enrollStudents(db, user, cls, ids, log, src);
  });

  route('POST', '/classes/:id/students/import', async ({ db, user, body, params, log }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_manage_roster');
    const raw = typeof body.text === 'string' ? body.text : '';
    if (raw.length > 200_000) fail(413, 'PAYLOAD_TOO_LARGE', 'Danh sách quá lớn.');
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let identifiers = [];
    const firstCols = lines[0] ? lines[0].split(/[,\t;]+/).map((c) => c.trim().replace(/^"|"$/g, '').toLowerCase()) : [];
    const codeColIdx = firstCols.findIndex((h) => ['code', 'student_code', 'ma', 'ma_hv', 'mã học viên', 'mã'].includes(h));
    const emailColIdx = firstCols.findIndex((h) => ['email', 'thu_dien_tu'].includes(h));
    if (lines.length > 1 && (codeColIdx >= 0 || emailColIdx >= 0)) {
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(/[,\t;]+/).map((c) => c.trim().replace(/^"|"$/g, ''));
        const candidate = (codeColIdx >= 0 ? cols[codeColIdx] : '') || (emailColIdx >= 0 ? cols[emailColIdx] : '');
        if (candidate) identifiers.push(candidate);
      }
    } else {
      identifiers = raw
        .split(/[\r\n,;\t]+/)
        .map((s) => s.trim().replace(/^"|"$/g, ''))
        .filter((s) => s && !/^(mã|ma|code|email|stt)/i.test(s));
    }
    const src = oneOf(body, 'enrollment_source', ['ACADEMIC_ASSIGNED', 'COHORT_SYNCED', 'MAKEUP', 'RETAKE', 'SUPPLEMENTAL'], {
      fallback: 'ACADEMIC_ASSIGNED',
      label: 'nguồn ghi danh',
    });
    return await enrollStudents(db, user, cls, [...new Set(identifiers)], log, src);
  });

  route('DELETE', '/classes/:id/students/:studentId', async ({ db, user, params, log }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_manage_roster');
    const e = await db.prepare(`SELECT * FROM class_enrollments WHERE subject_class_id = ? AND student_id = ? AND status = 'ACTIVE'`).get(cls.id, params.studentId);
    if (!e) fail(404, 'ENROLLMENT_NOT_FOUND', 'Học viên không có trong lớp.');
    await tx(db, async () => {
      await db.prepare(`UPDATE class_enrollments SET status = 'DROPPED', dropped_at = ?, updated_by = ? WHERE id = ?`).run(nowIso(), user.id, e.id);
      await refreshClassStudentCount(db, cls.id);
    });
    log('INFO', `[teaching] roster ${cls.code}: dropped ${params.studentId} by ${user.id}`);
    return { student_id: params.studentId, status: 'DROPPED' };
  });

  // ---------- Phân công giảng dạy
  route('GET', '/classes/:id/staff', async ({ db, user, params }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_view_roster');
    return { items: await classStaff(db, cls.id) };
  });

  route('POST', '/classes/:id/staff', async ({ db, user, body, params, log }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_manage_staff');
    const role = oneOf(body, 'staff_role', ['PRIMARY_INSTRUCTOR', 'CO_INSTRUCTOR', 'TEACHING_ASSISTANT'], { required: true, label: 'vai trò' });
    const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(body.user_id);
    const needRole = role === 'TEACHING_ASSISTANT' ? 'TEACHING_ASSISTANT' : 'INSTRUCTOR';
    if (!u || !JSON.parse(u.roles_json).includes(needRole)) fail(422, 'VALIDATION_ERROR', 'Người được phân công không phù hợp với vai trò.', { field: 'user_id' });
    const perms = {
      can_manage_materials: Boolean(body.permissions?.can_manage_materials ?? role !== 'TEACHING_ASSISTANT'),
      can_take_attendance: Boolean(body.permissions?.can_take_attendance ?? true),
    };
    const now = nowIso();
    const existing = await db.prepare('SELECT id FROM teaching_staff_assignments WHERE subject_class_id = ? AND user_id = ? AND staff_role = ?').get(cls.id, u.id, role);
    if (existing) {
      await db.prepare('UPDATE teaching_staff_assignments SET is_active = 1, permissions_json = ?, assigned_by = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(perms), user.id, now, existing.id);
    } else {
      await db.prepare(
        `INSERT INTO teaching_staff_assignments (id, subject_class_id, user_id, staff_role, permissions_json, is_active, assigned_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
      ).run(crypto.randomUUID(), cls.id, u.id, role, JSON.stringify(perms), user.id, now, now);
    }
    log('INFO', `[teaching] staff ${role} ${u.id} assigned to ${cls.code} by ${user.id}`);
    return [201, { items: await classStaff(db, cls.id) }];
  });

  route('DELETE', '/classes/:id/staff/:assignmentId', async ({ db, user, params }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_manage_staff');
    const a = await db.prepare('SELECT * FROM teaching_staff_assignments WHERE id = ? AND subject_class_id = ? AND is_active = 1').get(params.assignmentId, cls.id);
    if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy phân công.');
    if (a.staff_role === 'PRIMARY_INSTRUCTOR') {
      const others = (await db.prepare(`SELECT COUNT(*) n FROM teaching_staff_assignments WHERE subject_class_id = ? AND staff_role = 'PRIMARY_INSTRUCTOR' AND is_active = 1`).get(cls.id)).n;
      if (others <= 1) fail(422, 'LAST_PRIMARY_INSTRUCTOR', 'Lớp cần ít nhất một giảng viên phụ trách chính.');
    }
    await db.prepare('UPDATE teaching_staff_assignments SET is_active = 0, updated_at = ? WHERE id = ?').run(nowIso(), a.id);
    return { items: await classStaff(db, cls.id) };
  });

  // ---------- Buổi học
  route('GET', '/classes/:id/sessions', async ({ db, user, params, url }) => {
    const { cls, caps } = await requireClassAccess(db, user, params.id, 'can_view_roster');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const where = ['subject_class_id = ?'];
    const p = [cls.id];
    if (from) {
      where.push('scheduled_start_at >= ?');
      p.push(`${from}T00:00:00+07:00`);
    }
    if (to) {
      where.push('scheduled_start_at <= ?');
      p.push(`${to}T23:59:59+07:00`);
    }
    const rosterSize = (await db.prepare(`SELECT COUNT(*) n FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'`).get(cls.id)).n;
    const rows = await db.prepare(`SELECT * FROM sessions WHERE ${where.join(' AND ')} ORDER BY scheduled_start_at`).all(...p);
    return { items: await mapAsync(rows, async (s) => await sessionDto(db, s, rosterSize)), capabilities: caps };
  });

  route('POST', '/classes/:id/sessions', async ({ db, user, body, params, log }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_manage_sessions');
    const startTime = timeField(body, 'start_time', { label: 'giờ bắt đầu' });
    const endTime = timeField(body, 'end_time', { label: 'giờ kết thúc' });
    if (endTime <= startTime) fail(422, 'VALIDATION_ERROR', 'Giờ kết thúc phải sau giờ bắt đầu.', { field: 'end_time' });
    const title = text(body, 'title', { max: 200, label: 'tên buổi học' });
    const teachingContent = text(body, 'teaching_content', { max: 2000, label: 'nội dung giảng dạy' });
    const deliveryMode = body.delivery_mode
      ? oneOf(body, 'delivery_mode', DELIVERY_MODES, { fallback: cls.delivery_mode || 'OFFLINE', label: 'hình thức học' })
      : cls.delivery_mode || 'OFFLINE';
    const room = text(body, 'room_or_link', { max: 300, label: 'phòng học / đường dẫn' }) || cls.room || null;
    let dates = [];
    if (body.recurrence) {
      const r = body.recurrence;
      const startDate = dateField(r, 'start_date', { required: true, label: 'ngày bắt đầu' });
      const endDate = dateField(r, 'end_date', { required: true, label: 'ngày kết thúc' });
      if (endDate < startDate) fail(422, 'VALIDATION_ERROR', 'Ngày kết thúc phải sau ngày bắt đầu.');
      const weekdays = Array.isArray(r.weekdays) ? r.weekdays.map(Number).filter((d) => d >= 0 && d <= 6) : [];
      if (weekdays.length === 0) fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn ít nhất một ngày trong tuần.');
      for (let t = Date.parse(`${startDate}T12:00:00+07:00`); t <= Date.parse(`${endDate}T12:00:00+07:00`); t += 86400000) {
        const d = new Date(t);
        if (weekdays.includes(d.getUTCDay())) dates.push(vnDate(d));
        if (dates.length > 150) fail(422, 'VALIDATION_ERROR', 'Tối đa 150 buổi mỗi lần tạo.');
      }
    } else {
      dates = [dateField(body, 'date', { required: true, label: 'ngày học' })];
    }
    const instructor = (await classStaff(db, cls.id)).find((s) => s.staff_role === 'PRIMARY_INSTRUCTOR');
    const created = [];
    const skipped = [];
    await tx(db, async () => {
      for (const d of dates) {
        const startAt = vnDateTime(d, startTime);
        if (await db.prepare('SELECT 1 FROM sessions WHERE subject_class_id = ? AND scheduled_start_at = ?').get(cls.id, startAt)) {
          skipped.push(d);
          continue;
        }
        const id = `ses_${crypto.randomBytes(5).toString('hex')}`;
        await insertClassSession(db, {
          session_id: id,
          subject_class_id: cls.id,
          subject_class_code: cls.code,
          subject_title: cls.title,
          session_title: title || `Buổi học ngày ${d.split('-').reverse().join('/')}`,
          scheduled_start_at: startAt,
          scheduled_end_at: vnDateTime(d, endTime),
          instructor_id: instructor ? instructor.id : '',
          instructor_name: instructor ? instructor.full_name : '',
          room_or_link: room,
          delivery_mode: deliveryMode,
          teaching_content: teachingContent || null,
          created_by: user.id,
        });
        created.push(id);
      }
    });

    // Nếu không có cấu hình phòng trực tuyến đi kèm, trả về đồng bộ ngay lập tức
    if (!created.length || !['ONLINE', 'HYBRID'].includes(deliveryMode) || !body.virtual_room_config || typeof body.virtual_room_config !== 'object') {
      log('INFO', `[teaching] ${created.length} session(s) created for ${cls.code} by ${user.id}`);
      return [201, { created_count: created.length, skipped_dates: skipped, created_ids: created, virtual_room_id: null }];
    }

    return await (async () => {
      const vcfg = body.virtual_room_config;
      const rawOption = String(vcfg.room_option || vcfg.mode || vcfg.creation_mode || 'CREATE_NEW').trim().toUpperCase();
      const roomOption =
        rawOption === 'REUSED_ROOM' || rawOption === 'REUSE_EXISTING'
          ? 'REUSE_EXISTING'
          : rawOption === 'MANUAL_LINK' || rawOption === 'EXTERNAL_LINK'
            ? 'EXTERNAL_LINK'
            : rawOption === 'RECURRING_CLASS' || rawOption === 'RECURRING_ROOM'
              ? 'RECURRING_ROOM'
              : 'CREATE_NEW';
      let attachedRoomId = null;

      const existingId = vcfg.existing_room_id || vcfg.reuse_room_id;
      if (roomOption === 'REUSE_EXISTING' && existingId) {
        const existingRoom = await db
          .prepare('SELECT * FROM virtual_meeting_rooms WHERE id = ? AND subject_class_id = ?')
          .get(String(existingId).trim(), cls.id);
        if (!existingRoom) fail(404, 'VIRTUAL_ROOM_NOT_FOUND', 'Không tìm thấy phòng trực tuyến đã chọn trong lớp.');
        await tx(db, async () => {
          for (const sid of created) {
            await db.prepare('UPDATE sessions SET virtual_room_id = ?, room_or_link = ? WHERE session_id = ?')
              .run(existingRoom.id, existingRoom.join_url, sid);
          }
        });
        attachedRoomId = existingRoom.id;
      } else {
        const normalizedVcfg = {
          ...vcfg,
          provider: vcfg.provider ? normalizeVirtualProvider(vcfg.provider) : vcfg.provider,
          room_title: vcfg.room_title ?? vcfg.room_name,
          external_meeting_id: vcfg.external_meeting_id ?? vcfg.meeting_code,
        };
        const provider = oneOf(normalizedVcfg, 'provider', VIRTUAL_PROVIDERS, { fallback: 'ZOOM', label: 'nền tảng họp trực tuyến' });
        const isRecurring = Boolean(vcfg.is_recurring || vcfg.is_recurring_room || roomOption === 'RECURRING_ROOM' || created.length > 1);
        const firstSession = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(created[0]);
        const durationMinutes = Math.max(
          15,
          Math.round((Date.parse(firstSession.scheduled_end_at) - Date.parse(firstSession.scheduled_start_at)) / 60000)
        );
        const roomTitle = text(normalizedVcfg, 'room_title', { max: 200, label: 'tên phòng học' }) || `${cls.code} — ${firstSession.session_title}`;
        const passcode = text(normalizedVcfg, 'passcode', { max: 40, label: 'mật khẩu phòng' }) || null;
        const now = nowIso();
        const roomId = `vmr_${crypto.randomBytes(6).toString('hex')}`;

        if (provider === 'EXTERNAL' || roomOption === 'EXTERNAL_LINK') {
          const joinUrl = text(normalizedVcfg, 'join_url', { required: true, max: 500, label: 'đường dẫn phòng học (Meeting URL)' });
          if (!/^https:\/\//i.test(joinUrl)) {
            fail(422, 'INVALID_MEETING_URL', 'Đường dẫn phòng học phải bắt đầu bằng https://.', { field: 'join_url' });
          }
          const extId = text(normalizedVcfg, 'external_meeting_id', { max: 80, label: 'mã phòng' }) || extractMeetingIdFromUrl(provider, joinUrl) || null;
          const extPlatformName = text(normalizedVcfg, 'external_platform_name', { max: 100, label: 'tên nền tảng' }) ||
            defaultVirtualPlatformName(provider);
          const supportsSync =
            provider !== 'EXTERNAL' &&
            ('supports_auto_sync' in normalizedVcfg
              ? Boolean(normalizedVcfg.supports_auto_sync)
              : Boolean(extId || provider === 'MICROSOFT_TEAMS'));
          await tx(db, async () => {
            await db.prepare(
              `INSERT INTO virtual_meeting_rooms (
                 id, subject_class_id, session_id, provider, external_platform_name, creation_mode,
                 is_recurring_room, room_title, external_meeting_id, join_url,
                 encrypted_host_start_url, encrypted_passcode, scheduled_start_at, scheduled_end_at,
                 room_status, supports_auto_sync, provider_metadata_json, created_by, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, 'MANUAL_LINK', ?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?, ?, ?, ?, ?)`
            ).run(
              roomId,
              cls.id,
              created[0],
              provider,
              extPlatformName,
              isRecurring ? 1 : 0,
              roomTitle,
              extId ? extId.replace(/\s+/g, '') : null,
              joinUrl,
              provider === 'EXTERNAL' ? null : encryptSecret(joinUrl),
              passcode ? encryptSecret(passcode) : null,
              firstSession.scheduled_start_at,
              firstSession.scheduled_end_at,
              supportsSync ? 1 : 0,
              JSON.stringify({ mode: 'MANUAL_LINK', platform_name: extPlatformName, sync_notice: supportsSync ? null : EXTERNAL_NO_SYNC_NOTICE }),
              user.id,
              now,
              now
            );
            for (const sid of created) {
              await db.prepare('UPDATE sessions SET virtual_room_id = ?, room_or_link = ? WHERE session_id = ?').run(roomId, joinUrl, sid);
            }
            if (isRecurring) {
              await db.prepare('UPDATE subject_classes SET default_virtual_room_id = ? WHERE id = ?').run(roomId, cls.id);
            }
          });
          attachedRoomId = roomId;
        } else {
          if (!API_VIRTUAL_PROVIDERS.includes(provider)) {
            fail(422, 'UNSUPPORTED_PROVIDER', 'Nền tảng không hỗ trợ tạo phòng tự động.');
          }
          const adapter = createProviderAdapter(provider, { db, log });
          const meetingData = await adapter.createMeeting({
            topic: roomTitle,
            startTimeIso: firstSession.scheduled_start_at,
            durationMinutes,
            passcode,
            isRecurring,
          });
          const platformDisplay = defaultVirtualPlatformName(provider);
          await tx(db, async () => {
            await db.prepare(
              `INSERT INTO virtual_meeting_rooms (
                 id, subject_class_id, session_id, provider, external_platform_name, creation_mode,
                 is_recurring_room, room_title, external_meeting_id, external_meeting_uuid, join_url,
                 encrypted_host_start_url, encrypted_passcode, scheduled_start_at, scheduled_end_at,
                 room_status, supports_auto_sync, provider_metadata_json, created_by, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, 'AUTO_API', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?, ?, ?, ?, ?)`
            ).run(
              roomId,
              cls.id,
              created[0],
              provider,
              platformDisplay,
              isRecurring ? 1 : 0,
              roomTitle,
              meetingData.external_meeting_id,
              meetingData.external_meeting_uuid,
              meetingData.join_url,
              meetingData.host_start_url ? encryptSecret(meetingData.host_start_url) : null,
              meetingData.passcode ? encryptSecret(meetingData.passcode) : null,
              firstSession.scheduled_start_at,
              firstSession.scheduled_end_at,
              meetingData.supports_auto_sync ? 1 : 0,
              JSON.stringify(meetingData.provider_metadata || {}),
              user.id,
              now,
              now
            );
            for (const sid of created) {
              await db.prepare('UPDATE sessions SET virtual_room_id = ?, room_or_link = ? WHERE session_id = ?').run(roomId, meetingData.join_url, sid);
            }
            if (isRecurring) {
              await db.prepare('UPDATE subject_classes SET default_virtual_room_id = ? WHERE id = ?').run(roomId, cls.id);
            }
          });
          attachedRoomId = roomId;
        }
      }

      log('INFO', `[teaching] ${created.length} session(s) created for ${cls.code} with virtual room ${attachedRoomId} by ${user.id}`);
      return [201, { created_count: created.length, skipped_dates: skipped, created_ids: created, virtual_room_id: attachedRoomId }];
    })();
  });

  route('PATCH', '/sessions/:id', async ({ db, user, body, params }) => {
    const { session } = await requireSession(db, user, params.id, 'can_manage_sessions');
    if (session.timesheet_locked_id) fail(409, 'SESSION_TIMESHEET_LOCKED', 'Buổi học đã khóa bảng giờ giảng chuyển Tài chính, không thể chỉnh sửa.');
    const f = {};
    if ('title' in body) f.session_title = text(body, 'title', { required: true, max: 200, label: 'nội dung buổi học' });
    if ('teaching_content' in body) f.teaching_content = text(body, 'teaching_content', { max: 2000, label: 'nội dung giảng dạy chi tiết' });
    if ('delivery_mode' in body) f.delivery_mode = oneOf(body, 'delivery_mode', DELIVERY_MODES, { required: true, label: 'hình thức học' });
    if ('room_or_link' in body) f.room_or_link = text(body, 'room_or_link', { max: 300, label: 'phòng học / đường dẫn' });
    if ('date' in body || 'start_time' in body || 'end_time' in body) {
      if (session.attendance_saved_at) fail(409, 'ATTENDANCE_EXISTS', 'Buổi học đã có dữ liệu điểm danh, không thể đổi thời gian.');
      const d = dateField(body, 'date', { required: true, label: 'ngày học' });
      const st = timeField(body, 'start_time', { label: 'giờ bắt đầu' });
      const et = timeField(body, 'end_time', { label: 'giờ kết thúc' });
      if (et <= st) fail(422, 'VALIDATION_ERROR', 'Giờ kết thúc phải sau giờ bắt đầu.');
      f.scheduled_start_at = vnDateTime(d, st);
      f.scheduled_end_at = vnDateTime(d, et);
      f.actual_start_at = f.scheduled_start_at;
      f.actual_end_at = f.scheduled_end_at;
      f.confirmation_deadline_at = vnIso(new Date(Date.parse(f.scheduled_end_at) + 24 * 3600 * 1000));
    }
    // Chú ý: Không tự động tạo lại hay xóa virtual_room_id khi giảng viên chỉ chỉnh sửa tên/nội dung buổi học.
    const keys = Object.keys(f);
    if (keys.length) await db.prepare(`UPDATE sessions SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE session_id = ?`).run(...keys.map((k) => f[k]), session.session_id);
    return await sessionDto(db, await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(session.session_id));
  });

  route('POST', '/sessions/:id/cancel', async ({ db, user, body, params, log }) => {
    const { session } = await requireSession(db, user, params.id, 'can_manage_sessions');
    if (session.timesheet_locked_id) fail(409, 'SESSION_TIMESHEET_LOCKED', 'Buổi học đã khóa bảng giờ giảng chuyển Tài chính, không thể hủy.');
    const reason = text(body, 'reason', { required: true, max: 500, label: 'lý do hủy' });
    if (session.session_status === 'CANCELLED') fail(409, 'SESSION_ALREADY_CANCELLED', 'Buổi học đã được hủy trước đó.');
    await tx(db, async () => {
      await db.prepare("UPDATE sessions SET session_status = 'CANCELLED', cancel_reason = ? WHERE session_id = ?").run(reason, session.session_id);
      await db.prepare(
        `INSERT INTO teaching_log_history (id, session_id, session_code, previous_status, new_status, changed_by, changed_at, note)
         VALUES (?, ?, ?, ?, 'CANCELLED', ?, ?, ?)`
      ).run(`hist_${crypto.randomBytes(4).toString('hex')}`, session.session_id, session.subject_class_code, session.session_status, user.full_name || user.id, nowIso(), `Hủy buổi học: ${reason}`);
    });
    log('INFO', `[teaching] session ${session.session_id} cancelled by ${user.id}`);
    return await sessionDto(db, await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(session.session_id));
  });

  route('POST', '/sessions/:id/restore', async ({ db, user, params }) => {
    const { session } = await requireSession(db, user, params.id, 'can_manage_sessions');
    if (session.session_status !== 'CANCELLED') fail(409, 'SESSION_NOT_CANCELLED', 'Buổi học chưa bị hủy.');
    const status = session.scheduled_end_at < nowVn() ? 'COMPLETED' : 'SCHEDULED';
    await db.prepare('UPDATE sessions SET session_status = ?, cancel_reason = NULL WHERE session_id = ?').run(status, session.session_id);
    return await sessionDto(db, await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(session.session_id));
  });

  // ---------- Nhật ký giảng dạy: xác nhận (quy tắc 24 giờ, không khóa xác nhận muộn)
  route('POST', '/sessions/:id/confirm-log', async ({ db, user, body, params, log }) => {
    const { session } = await requireSession(db, user, params.id, 'can_confirm_teaching_log');
    if (session.session_status === 'CANCELLED') fail(422, 'SESSION_CANCELLED', 'Buổi học đã hủy.');
    if (session.scheduled_end_at > nowVn()) fail(422, 'SESSION_NOT_ENDED', 'Chỉ xác nhận nhật ký sau khi buổi học kết thúc.');
    if (['CONFIRMED', 'CONFIRMED_LATE'].includes(session.confirmation_status)) fail(409, 'ALREADY_CONFIRMED', 'Nhật ký buổi học đã được xác nhận.');
    const nowMs = Date.now();
    const isLate = session.confirmation_status === 'OVERDUE_UNCONFIRMED' || nowMs > Date.parse(session.confirmation_deadline_at);
    const reason = text(body, 'note', { max: 1000, label: 'ghi chú' });
    if (isLate && !reason) fail(422, 'LATE_REASON_REQUIRED', 'Xác nhận sau 24 giờ cần nhập lý do.', { field: 'note' });
    const next = isLate ? 'CONFIRMED_LATE' : 'CONFIRMED';
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('UPDATE sessions SET confirmation_status = ?, confirmed_at = ?, is_late_confirmation = ?, late_confirmation_reason = ? WHERE session_id = ?')
        .run(next, now, isLate ? 1 : 0, isLate ? reason : null, session.session_id);
      await db.prepare(
        `INSERT INTO teaching_log_history (id, session_id, session_code, previous_status, new_status, changed_by, changed_at, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(`hist_${crypto.randomBytes(4).toString('hex')}`, session.session_id, session.subject_class_code, session.confirmation_status, next,
        user.full_name || user.id, now, `Kết thúc buổi: ${session.scheduled_end_at} | Xác nhận: ${now}${reason ? ` | Ghi chú: ${reason}` : ''}`);
    });
    log('INFO', `[teaching] teaching log ${session.session_id} -> ${next} by ${user.id}`);
    return await sessionDto(db, await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(session.session_id));
  });

  route('GET', '/classes/:id/teaching-log', async ({ db, user, params }) => {
    const { cls } = await requireClassAccess(db, user, params.id, 'can_view_roster');
    const items = await db
      .prepare(
        `SELECT h.* FROM teaching_log_history h JOIN sessions s ON s.session_id = h.session_id
         WHERE s.subject_class_id = ? ORDER BY h.changed_at DESC LIMIT 200`
      )
      .all(cls.id);
    return { items };
  });

  // ---------- Lịch giảng dạy
  route('GET', '/schedule', async ({ db, user, url }) => {
    const today = vnDate();
    const from = url.searchParams.get('from') || today;
    const to = url.searchParams.get('to') || vnDate(new Date(Date.now() + 6 * 86400000));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) fail(422, 'VALIDATION_ERROR', 'Khoảng thời gian không hợp lệ.');
    if ((Date.parse(to) - Date.parse(from)) / 86400000 > 62) fail(422, 'VALIDATION_ERROR', 'Chỉ xem tối đa 62 ngày mỗi lần.');
    const params = [`${from}T00:00:00+07:00`, `${to}T23:59:59+07:00`];
    let classFilter;
    if (isStudent(user) && !isInstructor(user) && !isStaff(user) && !isAdmin(user)) {
      classFilter = `s.subject_class_id IN (SELECT subject_class_id FROM class_enrollments WHERE student_id = ? AND status = 'ACTIVE') AND COALESCE(s.schedule_state, 'PUBLISHED') = 'PUBLISHED'`;
      params.push(user.id);
    } else {
      const scope = classScopeSql(user);
      classFilter = `s.subject_class_id IN (SELECT sc.id FROM subject_classes sc WHERE ${scope.sql})`;
      params.push(...scope.params);
    }
    const classId = url.searchParams.get('class_id');
    let extra = '';
    if (classId) {
      extra = ' AND s.subject_class_id = ?';
      params.push(classId);
    }
    const rows = await db
      .prepare(
        `SELECT s.*, sc.title AS class_title FROM sessions s JOIN subject_classes sc ON sc.id = s.subject_class_id
         WHERE s.scheduled_start_at >= ? AND s.scheduled_start_at <= ? AND ${classFilter}${extra}
         ORDER BY s.scheduled_start_at`
      )
      .all(...params);
    const titleMap = new Map(rows.map((s) => [s.session_id, s.class_title]));
    const dtoItems = await sessionsDtoBatch(db, rows);
    return { from, to, items: dtoItems.map((d) => ({ ...d, class_title: titleMap.get(d.id) || '' })) };
  });

  // ---------- Tổng quan giảng dạy
  route('GET', '/dashboard', async ({ db, user }) => {
    const now = nowVn();
    const today = vnDate();
    const cScope = courseScopeSql(user);
    const sScope = classScopeSql(user);
    const [coursesRow, classRows] = await Promise.all([
      db.prepare(`SELECT COUNT(*) n FROM courses c WHERE ${cScope.sql} AND c.status <> 'ARCHIVED'`).get(...cScope.params),
      db.prepare(`SELECT sc.id FROM subject_classes sc WHERE ${sScope.sql} AND sc.status IN ('ACTIVE','UPCOMING')`).all(...sScope.params),
    ]);
    const courses = coursesRow.n;
    const classIds = classRows.map((r) => r.id);
    const inList = classIds.length ? classIds.map(() => '?').join(',') : "''";
    const students = classIds.length
      ? (await db.prepare(`SELECT COUNT(DISTINCT student_id) n FROM class_enrollments WHERE status = 'ACTIVE' AND subject_class_id IN (${inList})`).get(...classIds)).n
      : 0;
    const sel = async (where, extraParams, limit) => {
      if (!classIds.length) return [];
      const sRows = await db
        .prepare(
          `SELECT s.*, sc.title AS class_title FROM sessions s JOIN subject_classes sc ON sc.id = s.subject_class_id
           WHERE s.subject_class_id IN (${inList}) AND s.session_status <> 'CANCELLED' AND ${where} LIMIT ${limit}`
        )
        .all(...classIds, ...extraParams);
      const tMap = new Map(sRows.map((s) => [s.session_id, s.class_title]));
      const dtos = await sessionsDtoBatch(db, sRows);
      return dtos.map((d) => ({ ...d, class_title: tMap.get(d.id) || '' }));
    };
    const [todaySessions, upcoming, needAttendance, logsUnconfirmed] = await Promise.all([
      sel(`substr(s.scheduled_start_at, 1, 10) = ? ORDER BY s.scheduled_start_at`, [today], 20),
      sel(`s.scheduled_start_at > ? ORDER BY s.scheduled_start_at`, [`${today}T23:59:59+07:00`], 8),
      sel(`s.scheduled_start_at <= ? AND s.attendance_saved_at IS NULL AND s.scheduled_start_at >= ? ORDER BY s.scheduled_start_at DESC`, [now, vnIso(new Date(Date.now() - 30 * 86400000))], 10),
      sel(`s.scheduled_end_at < ? AND s.confirmation_status IN ('AWAITING_CONFIRMATION','OVERDUE_UNCONFIRMED') ORDER BY s.scheduled_start_at DESC`, [now], 10),
    ]);

    // Cảnh báo chuyên cần thấp
    const policy = await getAttendancePolicy(db);
    const lowAttendance = [];
    if (classIds.length) {
      const rows = await db
        .prepare(
          `SELECT ar.subject_class_id, ar.student_id, ar.attendance_status st, COUNT(*) n, u.full_name, u.code, sc.code AS class_code
           FROM attendance_records ar JOIN sessions s ON s.session_id = ar.class_session_id
           JOIN users u ON u.id = ar.student_id JOIN subject_classes sc ON sc.id = ar.subject_class_id
           JOIN class_enrollments e ON e.subject_class_id = ar.subject_class_id AND e.student_id = ar.student_id AND e.status = 'ACTIVE'
           WHERE ar.subject_class_id IN (${inList}) AND s.session_status <> 'CANCELLED'
           GROUP BY ar.subject_class_id, ar.student_id, ar.attendance_status, u.full_name, u.code, sc.code`
        )
        .all(...classIds);
      const map = {};
      for (const r of rows) {
        const k = `${r.subject_class_id}|${r.student_id}`;
        map[k] ||= { class_id: r.subject_class_id, class_code: r.class_code, student_id: r.student_id, full_name: r.full_name, code: r.code, counts: {} };
        map[k].counts[r.st] = r.n;
      }
      for (const v of Object.values(map)) {
        const rate = rateFromCounts(v.counts, policy);
        if (rate !== null && rate < policy.warning_threshold_pct) lowAttendance.push({ ...v, rate });
      }
      lowAttendance.sort((a, b) => a.rate - b.rate);
    }
    let assignmentsToGrade = 0;
    let leaveRequestsPending = 0;
    if (classIds.length) {
      const pendingSubs = (await db
        .prepare(`SELECT COUNT(*) n FROM class_assignment_submissions WHERE subject_class_id IN (${inList}) AND status = 'SUBMITTED'`)
        .get(...classIds)).n;
      const pendingExams = (await db
        .prepare(`SELECT COUNT(*) n FROM class_exam_attempts WHERE subject_class_id IN (${inList}) AND grading_status = 'PENDING_MANUAL'`)
        .get(...classIds)).n;
      assignmentsToGrade = pendingSubs + pendingExams;
      leaveRequestsPending = (await db
        .prepare(`SELECT COUNT(*) n FROM leave_requests WHERE subject_class_id IN (${inList}) AND status = 'PENDING'`)
        .get(...classIds)).n;
    }
    const modeCounts = { OFFLINE: 0, ONLINE: 0, HYBRID: 0 };
    let courseStudentDist = [];
    let calendarSessions = [];
    const periodMonth = today.slice(0, 7);
    let hoursSummary = { period_month: periodMonth, total_sessions: 0, confirmed_sessions: 0, planned_periods: 0, actual_hours: 0 };

    if (classIds.length) {
      const modeRows = await db
        .prepare(`SELECT COALESCE(NULLIF(TRIM(delivery_mode), ''), 'OFFLINE') AS mode, COUNT(*) AS cnt FROM subject_classes WHERE id IN (${inList}) GROUP BY COALESCE(NULLIF(TRIM(delivery_mode), ''), 'OFFLINE')`)
        .all(...classIds);
      for (const r of modeRows) {
        const key = String(r.mode || 'OFFLINE').toUpperCase();
        modeCounts[key] = (modeCounts[key] || 0) + Number(r.cnt || 0);
      }

      const distRows = await db
        .prepare(
          `SELECT sc.id AS class_id, sc.code AS class_code, sc.title AS class_title,
                  c.id AS course_id, c.code AS course_code, c.title AS course_title,
                  COALESCE(c.subject, sc.subject, '') AS subject,
                  COUNT(DISTINCT CASE WHEN ce.status = 'ACTIVE' THEN ce.student_id END) AS active_students,
                  COUNT(DISTINCT CASE WHEN s.session_status <> 'CANCELLED' THEN s.session_id END) AS total_sessions,
                  COUNT(DISTINCT CASE WHEN s.confirmation_status IN ('CONFIRMED','CONFIRMED_LATE') THEN s.session_id END) AS confirmed_sessions
           FROM subject_classes sc
           LEFT JOIN courses c ON c.id = sc.course_id
           LEFT JOIN class_enrollments ce ON ce.subject_class_id = sc.id
           LEFT JOIN sessions s ON s.subject_class_id = sc.id
           WHERE sc.id IN (${inList})
           GROUP BY sc.id, sc.code, sc.title, c.id, c.code, c.title, c.subject, sc.subject
           ORDER BY active_students DESC, total_sessions DESC, sc.code ASC
           LIMIT 6`
        )
        .all(...classIds);
      courseStudentDist = distRows.map((r) => ({
        class_id: r.class_id,
        class_code: r.class_code,
        class_title: r.class_title,
        course_id: r.course_id,
        course_code: r.course_code || r.class_code,
        course_title: r.course_title || r.class_title,
        subject: r.subject || '',
        active_students: Number(r.active_students || 0),
        total_sessions: Number(r.total_sessions || 0),
        confirmed_sessions: Number(r.confirmed_sessions || 0),
      }));

      const calFrom = `${vnDate(new Date(Date.now() - 21 * 86400000))}T00:00:00`;
      const calTo = `${vnDate(new Date(Date.now() + 30 * 86400000))}T23:59:59`;
      const calRows = await db
        .prepare(
          `SELECT s.session_id, s.subject_class_id, s.session_title, s.scheduled_start_at, s.scheduled_end_at,
                  s.delivery_mode, s.room_or_link, s.session_status, s.confirmation_status,
                  sc.code AS class_code, sc.title AS class_title, c.title AS course_title,
                  COALESCE(NULLIF(s.actual_instructor_name, ''), s.scheduled_instructor_name, '') AS instructor_name
           FROM sessions s
           JOIN subject_classes sc ON sc.id = s.subject_class_id
           LEFT JOIN courses c ON c.id = sc.course_id
           WHERE s.subject_class_id IN (${inList})
             AND s.session_status <> 'CANCELLED'
             AND COALESCE(s.schedule_state, 'PUBLISHED') <> 'UNSCHEDULED'
             AND s.scheduled_start_at >= ? AND s.scheduled_start_at <= ?
           ORDER BY s.scheduled_start_at ASC
           LIMIT 200`
        )
        .all(...classIds, calFrom, calTo);
      calendarSessions = calRows.map((s) => ({
        id: s.session_id,
        class_id: s.subject_class_id,
        class_code: s.class_code,
        class_title: s.class_title,
        course_title: s.course_title || s.class_title,
        title: s.session_title,
        session_date: String(s.scheduled_start_at || '').slice(0, 10),
        start_at: s.scheduled_start_at,
        end_at: s.scheduled_end_at,
        delivery_mode: s.delivery_mode || 'OFFLINE',
        room_or_link: s.room_or_link || '',
        session_status: s.session_status,
        confirmation_status: s.confirmation_status,
        instructor_name: s.instructor_name || '',
      }));

      const monthRows = await db
        .prepare(
          `SELECT s.planned_periods, s.actual_periods, s.scheduled_start_at, s.scheduled_end_at,
                  s.actual_start_at, s.actual_end_at, s.confirmation_status, c.minutes_per_period
           FROM sessions s
           JOIN subject_classes sc ON sc.id = s.subject_class_id
           LEFT JOIN courses c ON c.id = sc.course_id
           WHERE s.subject_class_id IN (${inList})
             AND s.session_status <> 'CANCELLED'
             AND substr(s.scheduled_start_at, 1, 7) = ?`
        )
        .all(...classIds, periodMonth);
      let confirmedCount = 0;
      let totalMinutes = 0;
      let confirmedMinutes = 0;
      let totalPeriods = 0;
      for (const mr of monthRows) {
        const minPerPeriod = Math.max(15, Number(mr.minutes_per_period || 45));
        const stIso = mr.actual_start_at || mr.scheduled_start_at;
        const enIso = mr.actual_end_at || mr.scheduled_end_at;
        const diffMs = stIso && enIso ? Date.parse(enIso) - Date.parse(stIso) : NaN;
        const mins = Number.isFinite(diffMs) && diffMs > 0
          ? diffMs / 60000
          : Number(mr.actual_periods || mr.planned_periods || 2) * minPerPeriod;
        const periods = Number(mr.actual_periods || 0) > 0
          ? Number(mr.actual_periods)
          : Math.round((mins / minPerPeriod) * 100) / 100;
        totalMinutes += mins;
        totalPeriods += periods;
        if (mr.confirmation_status === 'CONFIRMED' || mr.confirmation_status === 'CONFIRMED_LATE') {
          confirmedCount += 1;
          confirmedMinutes += mins;
        }
      }
      const baseMins = confirmedMinutes > 0 ? confirmedMinutes : totalMinutes;
      hoursSummary = {
        period_month: periodMonth,
        total_sessions: monthRows.length,
        confirmed_sessions: confirmedCount,
        planned_periods: Math.round(totalPeriods * 10) / 10,
        actual_hours: Math.round((baseMins / 60) * 10) / 10,
      };
    }

    return {
      counts: { courses, classes: classIds.length, students, sessions_today: todaySessions.length },
      today_sessions: todaySessions,
      upcoming_sessions: upcoming,
      sessions_need_attendance: needAttendance,
      logs_unconfirmed: logsUnconfirmed,
      low_attendance: lowAttendance.slice(0, 10),
      assignments_to_grade: assignmentsToGrade,
      leave_requests_pending: leaveRequestsPending,
      attendance_policy: policy,
      delivery_mode_distribution: modeCounts,
      course_student_distribution: courseStudentDist,
      calendar_sessions: calendarSessions,
      teaching_hours_summary: hoursSummary,
    };
  });
}

export { sessionDto, staffAssignments };
