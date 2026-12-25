/**
 * LMSPLUS — Phân hệ Thời khóa biểu & Điều phối Xếp lịch Thông minh (2.1)
 *
 * Bao gồm:
 * - Danh mục Cơ sở (campuses), Phòng học (classrooms), Ca học (shift_presets),
 *   Lịch nghỉ chung (academic_holidays), Lịch rảnh/bận GV (instructor_availabilities)
 * - Engine kiểm tra 6 Ràng buộc cứng + kiểm tra tiến độ đủ số tiết kế hoạch
 * - 4 Phương pháp xếp lịch: Kéo thả (tô sáng xanh/đỏ kèm lý do), Mẫu lặp né lễ,
 *   Xếp tự động sinh bản nháp, Sao chép lịch tuần / sao chép từ lớp khác
 * - Công bố TKB (kích hoạt thông báo + chốt ngày hạn nộp bài tập tương đối) & Điều chỉnh (dời, nghỉ, dạy bù, đổi GV/phòng)
 * - Xem lịch đa chiều (Lớp, Giảng viên, Phòng, Cơ sở — Tuần, Tháng, Danh sách)
 */

import crypto from 'node:crypto';
import { appCache } from '../common/cache.mjs';
import {
  fail, nowIso, text, intField, oneOf, dateField, timeField, tx,
  mapAsync,
} from './http.mjs';
import {
  DEFAULT_TENANT_ID, isAdmin, isStaff, isHeadOfDepartment, isInstructor, isStudent,
  classScopeSql, assertDepartmentScope, hasRbacPermission, requireRbacPermission, sameDept, sameTenant, userDepartmentIds, userTenantId, safeJson, isCourseAuthor,
} from './scope.mjs';
import { insertClassSession, vnDate, vnDateTime } from './schema.mjs';
import { resolveRelativeAssignmentDueDates, getEffectiveSessionPlan } from './trainingPrep.mjs';

const ROOM_TYPE_LABELS = {
  THEORY_ROOM: 'Phòng lý thuyết',
  COMPUTER_LAB: 'Phòng máy',
  ONLINE: 'Trực tuyến',
};

function requireSchedulerAccess(user, deptId = null) {
  requireRbacPermission(user, 'timetable.coordinate', isAdmin(user) || isStaff(user), {
    code: 'TIMETABLE_FORBIDDEN',
    message: 'Tài khoản của bạn chưa được cấp quyền điều phối Thời khóa biểu.',
  });
  if (isAdmin(user)) return;
  if (deptId) {
    assertDepartmentScope(user, deptId, 'Bạn không có quyền điều phối thời khóa biểu ngoài đơn vị phụ trách.');
    return;
  }
  if (!userDepartmentIds(user).length) {
    fail(403, 'DEPARTMENT_SCOPE_REQUIRED', 'Tài khoản Giáo vụ chưa được gán đơn vị phụ trách.');
  }
}

function canViewFacilities(user) {
  return (
    isAdmin(user) ||
    isStaff(user) ||
    isHeadOfDepartment(user) ||
    isInstructor(user) ||
    hasRbacPermission(user, 'facilities.manage', false)
  );
}

function hasFacilitiesManageAccess(user) {
  return hasRbacPermission(
    user,
    'facilities.manage',
    isAdmin(user) || isStaff(user) || isHeadOfDepartment(user)
  );
}

function requireFacilitiesManage(user) {
  if (!hasFacilitiesManageAccess(user)) {
    fail(403, 'FACILITIES_FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền quản lý Cơ sở & Phòng học.');
  }
}

function canAccessCampus(user, campus) {
  if (!campus || !sameTenant(user, campus)) return false;
  if (isAdmin(user)) return true;
  if (campus.department_id && sameDept(user, campus.department_id)) return true;
  if (campus.created_by && String(campus.created_by) === String(user.id)) return true;
  return false;
}

async function resolveCampusDepartmentForWrite(db, user, rawDeptId, tenantId, { allowNullForNonAdmin = true } = {}) {
  const cleaned = rawDeptId ? String(rawDeptId).trim() : '';
  if (isAdmin(user)) {
    if (!cleaned) return null;
    const dept = await db
      .prepare(`SELECT id, tenant_id FROM departments WHERE id = ? AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`)
      .get(cleaned, tenantId);
    if (!dept) fail(404, 'DEPARTMENT_NOT_FOUND', 'Không tìm thấy đơn vị quản lý cơ sở.');
    return dept.id;
  }
  if (cleaned) {
    assertDepartmentScope(user, cleaned, 'Bạn không thể gán cơ sở cho đơn vị không thuộc phạm vi quản lý.');
    return cleaned;
  }
  const myDepts = userDepartmentIds(user);
  if (myDepts.length > 0) return String(user.department_id && myDepts.includes(String(user.department_id)) ? user.department_id : myDepts[0]);
  return allowNullForNonAdmin ? null : fail(403, 'DEPARTMENT_SCOPE_REQUIRED', 'Tài khoản của bạn chưa được gán đơn vị phụ trách.');
}

async function resolveDefaultCampusId(db, candidateCampusId, tenantId = DEFAULT_TENANT_ID, user = null) {
  if (candidateCampusId) {
    const exists = await db
      .prepare(`SELECT id, tenant_id, department_id, created_by FROM campuses WHERE id = ? AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`)
      .get(candidateCampusId, tenantId);
    if (exists) return exists.id;
  }
  if (user && !isAdmin(user)) {
    const myDepts = userDepartmentIds(user);
    if (myDepts.length > 0) {
      const ph = myDepts.map(() => '?').join(',');
      const owned = await db
        .prepare(
          `SELECT id FROM campuses
           WHERE is_active = 1 AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?
             AND (department_id IN (${ph}) OR created_by = ?)
           ORDER BY code, id LIMIT 1`
        )
        .get(tenantId, ...myDepts, user.id);
      return owned?.id || null;
    }
    const createdByMe = await db
      .prepare(
        `SELECT id FROM campuses
         WHERE is_active = 1 AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?
           AND created_by = ?
         ORDER BY code, id LIMIT 1`
      )
      .get(tenantId, user.id);
    return createdByMe?.id || null;
  }
  const row = await db
    .prepare(`SELECT id FROM campuses WHERE is_active = 1 AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? ORDER BY code, id LIMIT 1`)
    .get(tenantId);
  return row?.id || null;
}

/** Chỉ liên kết các bài học thực sự còn tồn tại trong bảng lessons để tránh lỗi khóa ngoại 23503. */
async function linkValidSessionLessons(db, sessionId, items) {
  const normalized = (items || [])
    .map((it, idx) =>
      typeof it === 'string'
        ? { lessonId: it.trim(), sortOrder: (idx + 1) * 10 }
        : {
            lessonId: String(it?.lesson_id || it?.lessonId || '').trim(),
            sortOrder: Number(it?.sort_order ?? (idx + 1) * 10),
          }
    )
    .filter((x) => x.lessonId);
  if (normalized.length === 0) return;
  const uniqueIds = [...new Set(normalized.map((x) => x.lessonId))];
  const ph = uniqueIds.map(() => '?').join(',');
  const existingRows = await db.prepare(`SELECT id FROM lessons WHERE id IN (${ph})`).all(...uniqueIds);
  const validIds = new Set(existingRows.map((r) => r.id));
  for (const item of normalized) {
    if (!validIds.has(item.lessonId)) continue;
    await db
      .prepare('INSERT INTO session_lessons (session_id, lesson_id, sort_order) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
      .run(sessionId, item.lessonId, item.sortOrder);
  }
}

/**
 * Lấy danh sách buổi học đã chia (session_plan_items) cho một lớp môn học:
 * Ưu tiên cấu hình chia buổi cấp Khung chương trình (CURRICULUM_SUBJECT theo cohort_id),
 * kế đến snapshot phiên bản Khung chương trình (nếu có), sau cùng fallback sang cấp Môn học (COURSE).
 */
export async function resolveClassSessionPlans(db, cls) {
  if (!cls?.course_id) return [];
  let curriculumId = null;
  let currVersionId = cls.curriculum_version_id || null;

  if (cls.cohort_id) {
    const coh = await db
      .prepare('SELECT curriculum_id, curriculum_version_id FROM program_cohorts WHERE id = ?')
      .get(cls.cohort_id);
    if (coh) {
      curriculumId = coh.curriculum_id || null;
      if (!currVersionId) currVersionId = coh.curriculum_version_id || null;
    }
  }

  let plans = await getEffectiveSessionPlan(db, cls.course_id, curriculumId);

  if ((!plans || plans.length === 0) && currVersionId) {
    const cv = await db.prepare('SELECT snapshot_json FROM curriculum_versions WHERE id = ?').get(currVersionId);
    if (cv?.snapshot_json) {
      const snap = safeJson(cv.snapshot_json, null);
      const sub = Array.isArray(snap?.subjects)
        ? snap.subjects.find((s) => s && s.course_id === cls.course_id)
        : null;
      if (Array.isArray(sub?.session_plans) && sub.session_plans.length > 0) {
        plans = sub.session_plans.map((sp, idx) => ({
          ...sp,
          session_order: Number(sp.session_order || idx + 1),
          lesson_ids: Array.isArray(sp.lesson_ids) ? sp.lesson_ids : safeJson(sp.lesson_ids_json, []),
        }));
      }
    }
  }

  return (plans || []).map((p, idx) => ({
    ...p,
    session_order: Number(p.session_order || idx + 1),
    title: String(p.title || `Buổi ${idx + 1}`).trim(),
    periods_count: Math.max(0.5, Number(p.periods_count || 2)),
    lesson_ids: Array.isArray(p.lesson_ids) ? p.lesson_ids : safeJson(p.lesson_ids_json, []),
  }));
}

/**
 * Tự động sinh các buổi UNSCHEDULED vào Khay chờ xếp từ cấu hình Chia buổi học của Khung/Môn
 * (chỉ sinh khi lớp chưa có buổi học nào đang hoạt động để đảm bảo idempotent).
 */
export async function seedUnscheduledSessionsForClass(db, cls, { user = null, campusId = null } = {}) {
  if (!cls?.id || !cls.course_id) return { created: 0, reason: 'NO_COURSE' };
  const existingCnt = Number(
    (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED'").get(cls.id))?.n || 0
  );
  if (existingCnt > 0) return { created: 0, reason: 'ALREADY_HAS_SESSIONS' };

  const plans = await resolveClassSessionPlans(db, cls);
  if (plans.length === 0) return { created: 0, reason: 'NO_PLAN' };

  const resolvedCampusId = await resolveDefaultCampusId(db, campusId, cls.tenant_id || DEFAULT_TENANT_ID, user);
  const primaryStaff = await db
    .prepare(
      `SELECT u.id, u.full_name FROM teaching_staff_assignments t
       JOIN users u ON u.id = t.user_id
       WHERE t.subject_class_id = ? AND t.staff_role = 'PRIMARY_INSTRUCTOR' AND t.is_active = 1
       LIMIT 1`
    )
    .get(cls.id);

  const anchorDate = cls.start_date || vnDate(new Date());
  const baseMs = Date.parse(`${anchorDate}T12:00:00+07:00`);
  const now = nowIso();
  let created = 0;

  for (let i = 0; i < plans.length; i++) {
    const plan = plans[i];
    const sesId = `ses_${crypto.randomBytes(5).toString('hex')}`;
    const dStr = vnDate(new Date(baseMs + i * 86400000));
    const roomType = plan.required_room_type || cls.required_room_type || 'THEORY_ROOM';
    const deliveryMode = plan.delivery_mode || cls.delivery_mode || (roomType === 'ONLINE' ? 'ONLINE' : 'OFFLINE');

    await insertClassSession(db, {
      session_id: sesId,
      subject_class_id: cls.id,
      subject_class_code: cls.code,
      subject_title: cls.title,
      session_title: plan.title,
      scheduled_start_at: vnDateTime(dStr, '08:00'),
      scheduled_end_at: vnDateTime(dStr, '09:30'),
      delivery_mode: deliveryMode,
      room_or_link: cls.room || '',
      teaching_content: plan.note || '',
      instructor_name: primaryStaff?.full_name || cls.instructor_name || '',
      created_by: user?.id || cls.created_by || null,
    });
    await db
      .prepare(
        `UPDATE sessions
         SET campus_id = ?, scheduled_instructor_id = ?, scheduled_instructor_name = ?, planned_periods = ?, schedule_state = 'UNSCHEDULED'
         WHERE session_id = ?`
      )
      .run(
        resolvedCampusId,
        primaryStaff?.id || '',
        primaryStaff?.full_name || cls.instructor_name || '',
        Number(plan.periods_count || 2),
        sesId
      );

    await linkValidSessionLessons(db, sesId, plan.lesson_ids);
    created += 1;
  }

  return { created, reason: 'SEEDED' };
}

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').slice(0, 5).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function extractDate(isoStr) {
  return String(isoStr || '').slice(0, 10);
}

function extractTime(isoStr) {
  const m = String(isoStr || '').match(/T(\d{2}:\d{2})/);
  return m ? m[1] : '00:00';
}

function overlaps(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

export async function findHolidayOnDate(db, dateStr, campusId = null, tenantId = DEFAULT_TENANT_ID) {
  const mmdd = dateStr.slice(5);
  const rows = await db
    .prepare(`SELECT * FROM academic_holidays WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND (campus_id IS NULL OR campus_id = ?)`)
    .all(tenantId, campusId || '');
  for (const h of rows) {
    if (h.start_date <= dateStr && dateStr <= h.end_date) return h;
    if (h.is_recurring_yearly) {
      const sMd = String(h.start_date || '').slice(5);
      const eMd = String(h.end_date || '').slice(5);
      if (sMd && eMd && sMd <= mmdd && mmdd <= eMd) return h;
    }
  }
  return null;
}

/**
 * Kiểm tra đầy đủ 6 ràng buộc cứng cho 1 buổi học ứng viên.
 * Trả về mảng `conflicts: Array<{ code, message }>`. Rỗng = Hợp lệ.
 */
export async function evaluateCandidateConstraints(db, candidate, extraVirtualSessions = []) {
  const conflicts = [];
  const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(candidate.subject_class_id);
  if (!cls) {
    conflicts.push({ code: 'CLASS_NOT_FOUND', message: 'Không tìm thấy lớp môn học.' });
    return conflicts;
  }
  const course = cls.course_id ? await db.prepare('SELECT * FROM courses WHERE id = ?').get(cls.course_id) : null;

  const dateStr = candidate.date || extractDate(candidate.scheduled_start_at);
  const startTime = candidate.start_time || extractTime(candidate.scheduled_start_at);
  const endTime = candidate.end_time || extractTime(candidate.scheduled_end_at);
  const startMin = toMinutes(startTime);
  const endMin = toMinutes(endTime);

  if (endMin <= startMin) {
    conflicts.push({ code: 'INVALID_TIME_RANGE', message: 'Giờ kết thúc phải sau giờ bắt đầu.' });
    return conflicts;
  }

  const clsTenantId = cls.tenant_id || DEFAULT_TENANT_ID;
  const campusId = await resolveDefaultCampusId(db, candidate.campus_id, clsTenantId);
  const campus = await db.prepare('SELECT * FROM campuses WHERE id = ?').get(campusId);
  const classroom = candidate.classroom_id ? await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(candidate.classroom_id) : null;
  const instructorId = candidate.instructor_id || null;

  // Ràng buộc 4a: Không xếp vào ngày nghỉ lễ
  const holiday = await findHolidayOnDate(db, dateStr, campus?.id || null, clsTenantId);
  if (holiday) {
    conflicts.push({
      code: 'HOLIDAY_CONFLICT',
      message: `Ngày nghỉ của trung tâm: ${holiday.title} (${dateStr}).`,
    });
  }

  // Ràng buộc 4b: Trong khung giờ hoạt động của cơ sở
  if (campus) {
    const openMin = toMinutes(campus.open_time || '07:00');
    const closeMin = toMinutes(campus.close_time || '21:30');
    if (startMin < openMin || endMin > closeMin) {
      conflicts.push({
        code: 'OUTSIDE_OPERATING_HOURS',
        message: `Ngoài khung giờ hoạt động của ${campus.name} (${campus.open_time}–${campus.close_time}).`,
      });
    }
  }

  // Ràng buộc 5: Đúng loại phòng yêu cầu & sức chứa >= sĩ số
  const requiredRoomType = candidate.required_room_type || cls.required_room_type || course?.required_room_type || 'THEORY_ROOM';
  if (classroom) {
    if (requiredRoomType && classroom.room_type !== requiredRoomType && !(candidate.delivery_mode === 'ONLINE' && classroom.room_type === 'ONLINE')) {
      conflicts.push({
        code: 'ROOM_TYPE_MISMATCH',
        message: `Môn yêu cầu "${ROOM_TYPE_LABELS[requiredRoomType] || requiredRoomType}" nhưng phòng ${classroom.code} là "${ROOM_TYPE_LABELS[classroom.room_type] || classroom.room_type}".`,
      });
    }
    const activeEnrolled = (await db.prepare("SELECT COUNT(*) n FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'").get(cls.id)).n;
    const expectedSize = Math.max(activeEnrolled, Number(cls.student_count || 0), Number(cls.max_students || 0));
    if (classroom.room_type !== 'ONLINE' && expectedSize > 0 && Number(classroom.capacity) < expectedSize) {
      conflicts.push({
        code: 'ROOM_CAPACITY_EXCEEDED',
        message: `Phòng ${classroom.code} (${classroom.capacity} chỗ) không đủ sức chứa cho lớp (${expectedSize} học viên).`,
      });
    }
  }

  // Ràng buộc 6: Giảng viên chỉ dạy môn/lớp được phân công (trừ dạy thay hợp lệ)
  if (instructorId && !candidate.allow_substitute) {
    const assigned = await db
      .prepare('SELECT 1 FROM teaching_staff_assignments WHERE subject_class_id = ? AND user_id = ? AND is_active = 1')
      .get(cls.id, instructorId);
    const isCourseOwner = course && isCourseAuthor({ id: instructorId }, course);
    if (!assigned && !isCourseOwner) {
      conflicts.push({
        code: 'INSTRUCTOR_NOT_ASSIGNED',
        message: 'Giảng viên chưa được phân công giảng dạy lớp môn học này.',
      });
    }
  }

  // Kiểm tra Lịch bận của Giảng viên (instructor_availabilities)
  if (instructorId) {
    const weekday = new Date(`${dateStr}T12:00:00+07:00`).getUTCDay();
    const availRows = await db
      .prepare(
        `SELECT * FROM instructor_availabilities
         WHERE instructor_id = ? AND status = 'BUSY'
           AND ((rule_type = 'DATE' AND specific_date = ?) OR (rule_type = 'WEEKLY' AND weekday = ?))`
      )
      .all(instructorId, dateStr, weekday);
    for (const av of availRows) {
      if (overlaps(startMin, endMin, toMinutes(av.start_time), toMinutes(av.end_time))) {
        conflicts.push({
          code: 'INSTRUCTOR_BUSY',
          message: `Giảng viên đăng ký bận (${av.start_time}–${av.end_time})${av.note ? `: ${av.note}` : ''}.`,
        });
        break;
      }
    }
  }

  // Lấy tất cả các buổi học khác trong cùng ngày để đối chiếu Ràng buộc 1, 2, 3
  const dbSessionsSameDay = await db
    .prepare(
      `SELECT s.*, sc.cohort_id, sc.student_count AS cls_student_count, sc.max_students AS cls_max_students
       FROM sessions s
       JOIN subject_classes sc ON sc.id = s.subject_class_id
       WHERE COALESCE(sc.tenant_id, '${DEFAULT_TENANT_ID}') = ?
         AND substr(s.scheduled_start_at, 1, 10) = ?
         AND s.session_status <> 'CANCELLED'
         AND COALESCE(s.schedule_state, 'PUBLISHED') <> 'UNSCHEDULED'`
    )
    .all(clsTenantId, dateStr);

  const allSameDay = [...dbSessionsSameDay, ...extraVirtualSessions.filter((x) => (x.date || extractDate(x.scheduled_start_at)) === dateStr)];

  for (const other of allSameDay) {
    if (candidate.exclude_session_id && other.session_id === candidate.exclude_session_id) continue;
    const oStartMin = toMinutes(other.start_time || extractTime(other.scheduled_start_at));
    const oEndMin = toMinutes(other.end_time || extractTime(other.scheduled_end_at));
    const isTimeOverlap = overlaps(startMin, endMin, oStartMin, oEndMin);

    // Ràng buộc 3: Cùng lớp môn học hoặc cùng Khóa học (cohort) không học 2 buổi trùng giờ
    if (isTimeOverlap) {
      if (other.subject_class_id === cls.id) {
        conflicts.push({
          code: 'CLASS_CONFLICT',
          message: `Lớp ${cls.code} đã có buổi "${other.session_title}" (${extractTime(other.scheduled_start_at)}–${extractTime(other.scheduled_end_at)}).`,
        });
      } else if (cls.cohort_id && other.cohort_id && cls.cohort_id === other.cohort_id) {
        conflicts.push({
          code: 'COHORT_CONFLICT',
          message: `Trùng giờ học viên cùng khóa với lớp môn ${other.subject_class_code} (${extractTime(other.scheduled_start_at)}–${extractTime(other.scheduled_end_at)}).`,
        });
      }
    }

    // Ràng buộc 2: Cùng phòng học vật lý (trừ lớp ghép hợp lệ và đủ sức chứa)
    if (isTimeOverlap && classroom && classroom.room_type !== 'ONLINE' && other.classroom_id === classroom.id) {
      const sameMergedGroup = Boolean(
        candidate.merged_group_code &&
        other.merged_group_code &&
        candidate.merged_group_code === other.merged_group_code
      );
      if (!sameMergedGroup) {
        conflicts.push({
          code: 'ROOM_CONFLICT',
          message: `Phòng ${classroom.code} đã xếp cho lớp ${other.subject_class_code} (${extractTime(other.scheduled_start_at)}–${extractTime(other.scheduled_end_at)}).`,
        });
      } else {
        const mySize = Number(cls.student_count || cls.max_students || 0);
        const otherSize = Number(other.cls_student_count || other.cls_max_students || 0);
        if (mySize + otherSize > Number(classroom.capacity || 0)) {
          conflicts.push({
            code: 'MERGED_CAPACITY_EXCEEDED',
            message: `Lớp ghép vượt sức chứa phòng ${classroom.code} (${mySize + otherSize}/${classroom.capacity} chỗ).`,
          });
        }
      }
    }

    // Ràng buộc 1: Giảng viên không dạy 2 buổi trùng giờ + kiểm tra thời gian di chuyển khác cơ sở
    const otherInstr = other.actual_instructor_id || other.scheduled_instructor_id;
    if (instructorId && otherInstr && otherInstr === instructorId) {
      if (isTimeOverlap) {
        conflicts.push({
          code: 'INSTRUCTOR_CONFLICT',
          message: `Giảng viên trùng giờ dạy tại lớp ${other.subject_class_code} (${extractTime(other.scheduled_start_at)}–${extractTime(other.scheduled_end_at)}).`,
        });
      } else if (campus && other.campus_id && other.campus_id !== campus.id) {
        const buffers = safeJson(campus.travel_buffers_json, {});
        const otherCampus = await db.prepare('SELECT * FROM campuses WHERE id = ?').get(other.campus_id);
        const reverseBuffers = otherCampus ? safeJson(otherCampus.travel_buffers_json, {}) : {};
        const reqBuffer = Number(buffers[other.campus_id] ?? reverseBuffers[campus.id] ?? 30);
        const gapMinutes = startMin >= oEndMin ? startMin - oEndMin : oStartMin - endMin;
        if (gapMinutes < reqBuffer) {
          conflicts.push({
            code: 'INSTRUCTOR_TRAVEL_CONFLICT',
            message: `Cần tối thiểu ${reqBuffer} phút di chuyển giữa ${campus.code} và ${otherCampus?.code || other.campus_id} (hiện cách ${gapMinutes} phút).`,
          });
        }
      }
    }
  }

  return conflicts;
}

/** Tổng hợp tiến độ đủ giờ / đủ tiết và xung đột của một tập lớp học. */
async function buildTimetableAuditReport(db, classIds) {
  const classReports = [];
  let totalConflicts = 0;

  for (const cid of classIds) {
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(cid);
    if (!cls) continue;
    const course = cls.course_id ? await db.prepare('SELECT * FROM courses WHERE id = ?').get(cls.course_id) : null;
    const targetPeriods = Number(cls.planned_periods || (course ? Number(course.theory_periods || 0) + Number(course.practice_periods || 0) : 30) || 30);

    const sessions = await db
      .prepare("SELECT * FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED' ORDER BY scheduled_start_at")
      .all(cls.id);

    const scheduledSessions = sessions.filter((s) => (s.schedule_state || 'PUBLISHED') !== 'UNSCHEDULED');
    const scheduledPeriods = Math.round(scheduledSessions.reduce((sum, s) => sum + Number(s.planned_periods || 2), 0) * 10) / 10;
    const unscheduledCount = sessions.length - scheduledSessions.length;

    const flatConflicts = [];
    const sessionConflicts = [];
    for (const s of scheduledSessions) {
      const cList = await evaluateCandidateConstraints(db, {
        exclude_session_id: s.session_id,
        subject_class_id: s.subject_class_id,
        scheduled_start_at: s.scheduled_start_at,
        scheduled_end_at: s.scheduled_end_at,
        campus_id: s.campus_id,
        classroom_id: s.classroom_id,
        instructor_id: s.actual_instructor_id || s.scheduled_instructor_id,
        merged_group_code: s.merged_group_code,
        delivery_mode: s.delivery_mode,
        allow_substitute: Boolean(s.is_substitute_teaching),
      });
      if (cList.length > 0) {
        totalConflicts += cList.length;
        const dateStr = extractDate(s.scheduled_start_at);
        const startTimeStr = extractTime(s.scheduled_start_at);
        const endTimeStr = extractTime(s.scheduled_end_at);
        const timeRange = startTimeStr && endTimeStr ? `${startTimeStr}–${endTimeStr}` : '';
        sessionConflicts.push({
          session_id: s.session_id,
          session_title: s.session_title,
          start_at: s.scheduled_start_at,
          conflicts: cList,
        });
        for (const cf of cList) {
          flatConflicts.push({
            session_id: s.session_id,
            session_title: s.session_title || 'Buổi học',
            date: dateStr,
            time: timeRange,
            start_at: s.scheduled_start_at,
            code: cf.code || 'CONFLICT',
            message: cf.message || 'Xung đột thời khóa biểu.',
          });
        }
      }
    }

    classReports.push({
      class_id: cls.id,
      class_code: cls.code,
      class_title: cls.title,
      planned_periods: targetPeriods,
      target_periods: targetPeriods,
      scheduled_periods: scheduledPeriods,
      is_hours_sufficient: scheduledPeriods >= targetPeriods,
      missing_periods: Math.max(0, Math.round((targetPeriods - scheduledPeriods) * 10) / 10),
      unscheduled_sessions: unscheduledCount,
      unscheduled_sessions_count: unscheduledCount,
      draft_sessions_count: scheduledSessions.filter((s) => s.schedule_state === 'DRAFT').length,
      published_sessions_count: scheduledSessions.filter((s) => (s.schedule_state || 'PUBLISHED') === 'PUBLISHED').length,
      conflicts_count: flatConflicts.length,
      conflicts: flatConflicts,
      session_conflicts: sessionConflicts,
    });
  }

  return {
    checked_classes: classReports.length,
    total_conflicts: totalConflicts,
    all_hours_sufficient: classReports.every((r) => r.is_hours_sufficient),
    classes: classReports,
  };
}

export function registerTimetableRoutes(route) {
  // =========================================================================
  // 1. DANH MỤC CƠ SỞ, PHÒNG HỌC, CA HỌC, LỊCH NGHỈ & LỊCH RẢNH/BẬN GV
  // =========================================================================

  route('GET', '/facilities/overview', async ({ db, user }) => {
    if (!canViewFacilities(user)) {
      fail(403, 'ACCESS_DENIED', 'Học viên không truy cập danh mục điều phối phòng học.');
    }
    const tenantId = userTenantId(user);
    const baseData = await appCache.remember(
      db,
      'facilities',
      `${tenantId}:overview`,
      async () => {
        const [rawCampuses, rawClassrooms, rawShifts, holidays, instructors, availabilities, roomUsageRows, shiftUsageRows] = await Promise.all([
          db
            .prepare(
              `SELECT cp.*, d.code AS department_code, d.name AS department_name, u.full_name AS created_by_name
               FROM campuses cp
               LEFT JOIN departments d ON d.id = cp.department_id
               LEFT JOIN users u ON u.id = cp.created_by
               WHERE cp.is_active = 1 AND COALESCE(cp.tenant_id, '${DEFAULT_TENANT_ID}') = ?
               ORDER BY cp.code`
            )
            .all(tenantId),
          db
            .prepare(
              `SELECT r.*, cp.code AS campus_code, cp.name AS campus_name
               FROM classrooms r JOIN campuses cp ON cp.id = r.campus_id
               WHERE r.is_active = 1 AND COALESCE(cp.tenant_id, '${DEFAULT_TENANT_ID}') = ? ORDER BY cp.code, r.code`
            )
            .all(tenantId),
          db.prepare(`SELECT * FROM shift_presets WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? ORDER BY sort_order, start_time`).all(tenantId),
          db.prepare(`SELECT * FROM academic_holidays WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? ORDER BY start_date DESC`).all(tenantId),
          db
            .prepare(
              `SELECT id, code, full_name, email, department_id
               FROM users u
               WHERE roles_json LIKE '%"INSTRUCTOR"%'
                 AND COALESCE(u.is_active, 1) = 1
                 AND (COALESCE(u.tenant_id, '${DEFAULT_TENANT_ID}') = ? OR EXISTS (SELECT 1 FROM user_tenant_memberships utm WHERE utm.user_id = u.id AND utm.tenant_id = ? AND utm.is_active = 1))
               ORDER BY full_name`
            )
            .all(tenantId, tenantId),
          db
            .prepare(
              `SELECT ia.*, u.full_name AS instructor_name, u.code AS instructor_code
               FROM instructor_availabilities ia JOIN users u ON u.id = ia.instructor_id
               WHERE (COALESCE(u.tenant_id, '${DEFAULT_TENANT_ID}') = ? OR EXISTS (SELECT 1 FROM user_tenant_memberships utm WHERE utm.user_id = u.id AND utm.tenant_id = ? AND utm.is_active = 1))
               ORDER BY u.full_name, ia.rule_type, ia.weekday, ia.specific_date`
            )
            .all(tenantId, tenantId),
          db
            .prepare(
              `SELECT s.classroom_id, COUNT(*) AS cnt
               FROM sessions s
               JOIN subject_classes sc ON sc.id = s.subject_class_id
               WHERE s.classroom_id IS NOT NULL
                 AND COALESCE(sc.tenant_id, '${DEFAULT_TENANT_ID}') = ?
                 AND s.session_status <> 'CANCELLED'
                 AND COALESCE(s.schedule_state, 'PUBLISHED') <> 'UNSCHEDULED'
               GROUP BY s.classroom_id`
            )
            .all(tenantId),
          db
            .prepare(
              `SELECT s.shift_code, substr(s.scheduled_start_at, 12, 5) AS st, substr(s.scheduled_end_at, 12, 5) AS et, COUNT(*) AS cnt
               FROM sessions s
               JOIN subject_classes sc ON sc.id = s.subject_class_id
               WHERE COALESCE(sc.tenant_id, '${DEFAULT_TENANT_ID}') = ?
                 AND s.session_status <> 'CANCELLED'
                 AND COALESCE(s.schedule_state, 'PUBLISHED') <> 'UNSCHEDULED'
               GROUP BY s.shift_code, substr(s.scheduled_start_at, 12, 5), substr(s.scheduled_end_at, 12, 5)`
            )
            .all(tenantId),
        ]);
        const roomUsageMap = new Map(roomUsageRows.map((r) => [r.classroom_id, Number(r.cnt || 0)]));
        const classroomsCountByCampus = new Map();
        const classrooms = rawClassrooms.map((r) => {
          classroomsCountByCampus.set(r.campus_id, (classroomsCountByCampus.get(r.campus_id) || 0) + 1);
          return {
            ...r,
            floor: r.floor || '',
            scheduled_sessions_count: roomUsageMap.get(r.id) || 0,
          };
        });
        const campuses = rawCampuses.map((c) => ({
          ...c,
          travel_buffers: safeJson(c.travel_buffers_json, {}),
          classrooms_count: classroomsCountByCampus.get(c.id) || 0,
        }));
        const shifts = rawShifts.map((sh) => {
          let cnt = 0;
          for (const row of shiftUsageRows) {
            if (row.shift_code === sh.code || (!row.shift_code && row.st === sh.start_time && row.et === sh.end_time)) {
              cnt += Number(row.cnt || 0);
            }
          }
          return { ...sh, scheduled_sessions_count: cnt };
        });
        return { campuses, classrooms, shifts, holidays, instructors, availabilities };
      },
      15_000
    );

    const canManage = hasFacilitiesManageAccess(user);
    if (isAdmin(user)) {
      return {
        ...baseData,
        capabilities: { can_manage_facilities: canManage },
      };
    }

    const visibleCampuses = (baseData.campuses || []).filter((c) => canAccessCampus(user, c));
    const visibleCampusIds = new Set(visibleCampuses.map((c) => c.id));
    const visibleClassrooms = (baseData.classrooms || []).filter((r) => visibleCampusIds.has(r.campus_id));
    const visibleHolidays = (baseData.holidays || []).filter((h) => !h.campus_id || visibleCampusIds.has(h.campus_id));
    const myDepts = userDepartmentIds(user);
    const visibleInstructors = (baseData.instructors || []).filter(
      (u) => String(u.id) === String(user.id) || (myDepts.length > 0 && u.department_id && myDepts.includes(String(u.department_id)))
    );
    const visibleInstrIds = new Set(visibleInstructors.map((u) => u.id));
    const visibleAvailabilities = (baseData.availabilities || []).filter((a) => visibleInstrIds.has(a.instructor_id));

    return {
      ...baseData,
      campuses: visibleCampuses,
      classrooms: visibleClassrooms,
      holidays: visibleHolidays,
      instructors: visibleInstructors,
      availabilities: visibleAvailabilities,
      capabilities: { can_manage_facilities: canManage },
    };
  });

  route('POST', '/facilities/campuses', async ({ db, user, body }) => {
    requireFacilitiesManage(user);
    const tenantId = userTenantId(user);
    const code = text(body, 'code', { required: true, max: 32, label: 'mã cơ sở' }).toUpperCase();
    const dup = await db.prepare(`SELECT 1 FROM campuses WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND UPPER(code) = UPPER(?)`).get(tenantId, code);
    if (dup) fail(409, 'CAMPUS_CODE_EXISTS', `Mã cơ sở "${code}" đã tồn tại.`);
    const name = text(body, 'name', { required: true, max: 200, label: 'tên cơ sở' });
    const address = text(body, 'address', { max: 300, label: 'địa chỉ' }) || '';
    const openTime = body.open_time ? timeField(body, 'open_time', { label: 'giờ mở cửa' }) : '07:00';
    const closeTime = body.close_time ? timeField(body, 'close_time', { label: 'giờ đóng cửa' }) : '21:30';
    const buffers = body.travel_buffers && typeof body.travel_buffers === 'object' ? body.travel_buffers : {};
    const departmentId = await resolveCampusDepartmentForWrite(db, user, body.department_id, tenantId);
    const id = `cp_${crypto.randomBytes(4).toString('hex')}`;
    await db.prepare(
      `INSERT INTO campuses (id, tenant_id, department_id, created_by, code, name, address, open_time, close_time, travel_buffers_json, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(id, tenantId, departmentId, user.id, code, name, address, openTime, closeTime, JSON.stringify(buffers), nowIso());
    appCache.invalidatePrefix(db, 'facilities');
    return [201, await db.prepare('SELECT * FROM campuses WHERE id = ?').get(id)];
  });

  route('PATCH', '/facilities/campuses/:id', async ({ db, user, body, params }) => {
    requireFacilitiesManage(user);
    const existing = await db.prepare('SELECT * FROM campuses WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'CAMPUS_NOT_FOUND', 'Không tìm thấy cơ sở đào tạo.');
    if (!sameTenant(user, existing)) fail(403, 'OUT_OF_SCOPE', 'Cơ sở đào tạo thuộc trung tâm khác.');
    if (!canAccessCampus(user, existing)) fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền chỉnh sửa cơ sở của đơn vị/tài khoản khác.');
    const code = 'code' in body ? text(body, 'code', { required: true, max: 32, label: 'mã cơ sở' }).toUpperCase() : existing.code;
    const name = 'name' in body ? text(body, 'name', { required: true, max: 200, label: 'tên cơ sở' }) : existing.name;
    const address = 'address' in body ? (text(body, 'address', { max: 300, label: 'địa chỉ' }) || '') : (existing.address || '');
    const openTime = body.open_time ? timeField(body, 'open_time', { label: 'giờ mở cửa' }) : (existing.open_time || '07:00');
    const closeTime = body.close_time ? timeField(body, 'close_time', { label: 'giờ đóng cửa' }) : (existing.close_time || '21:30');
    const departmentId = 'department_id' in body
      ? await resolveCampusDepartmentForWrite(db, user, body.department_id, existing.tenant_id || DEFAULT_TENANT_ID)
      : (existing.department_id || null);
    await db.prepare(
      `UPDATE campuses SET code = ?, name = ?, address = ?, open_time = ?, close_time = ?, department_id = ? WHERE id = ?`
    ).run(code, name, address, openTime, closeTime, departmentId, params.id);
    appCache.invalidatePrefix(db, 'facilities');
    return await db.prepare('SELECT * FROM campuses WHERE id = ?').get(params.id);
  });

  route('DELETE', '/facilities/campuses/:id', async ({ db, user, params }) => {
    requireFacilitiesManage(user);
    const existing = await db.prepare('SELECT * FROM campuses WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'CAMPUS_NOT_FOUND', 'Không tìm thấy cơ sở đào tạo.');
    if (!sameTenant(user, existing)) fail(403, 'OUT_OF_SCOPE', 'Cơ sở đào tạo thuộc trung tâm khác.');
    if (!canAccessCampus(user, existing)) fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền xóa cơ sở của đơn vị/tài khoản khác.');
    const roomCnt = Number((await db.prepare('SELECT COUNT(*) AS n FROM classrooms WHERE campus_id = ?').get(params.id))?.n || 0);
    if (roomCnt > 0) {
      fail(409, 'CAMPUS_IN_USE', `Không thể xóa cơ sở "${existing.name}" vì đang có ${roomCnt} phòng học trực thuộc.`);
    }
    await db.prepare('DELETE FROM campuses WHERE id = ?').run(params.id);
    appCache.invalidatePrefix(db, 'facilities');
    return { deleted_id: params.id };
  });

  route('POST', '/facilities/classrooms', async ({ db, user, body }) => {
    requireFacilitiesManage(user);
    const tenantId = userTenantId(user);
    const campusId = text(body, 'campus_id', { required: true, max: 64, label: 'cơ sở' });
    const campus = await db.prepare('SELECT id, tenant_id, department_id, created_by FROM campuses WHERE id = ?').get(campusId);
    if (!campus || !sameTenant(user, campus)) fail(404, 'CAMPUS_NOT_FOUND', 'Không tìm thấy cơ sở trong trung tâm.');
    if (!canAccessCampus(user, campus)) fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền thêm phòng vào cơ sở của đơn vị/tài khoản khác.');
    const code = text(body, 'code', { required: true, max: 32, label: 'mã phòng' }).toUpperCase();
    const dup = await db.prepare(`SELECT 1 FROM classrooms WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND UPPER(code) = UPPER(?)`).get(tenantId, code);
    if (dup) fail(409, 'CLASSROOM_CODE_EXISTS', `Mã phòng "${code}" đã tồn tại.`);
    const name = text(body, 'name', { required: true, max: 200, label: 'tên phòng' });
    const floor = text(body, 'floor', { max: 40, label: 'tầng' }) || '';
    const roomType = oneOf(body, 'room_type', ['THEORY_ROOM', 'COMPUTER_LAB', 'ONLINE'], { fallback: 'THEORY_ROOM', label: 'loại phòng' });
    const capacity = intField(body, 'capacity', { min: 1, max: 2000, label: 'sức chứa' }) || 40;
    const note = text(body, 'equipment_note', { max: 300, label: 'thiết bị' }) || '';
    const id = `rm_${crypto.randomBytes(4).toString('hex')}`;
    await db.prepare(
      `INSERT INTO classrooms (id, tenant_id, campus_id, code, name, floor, room_type, capacity, equipment_note, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(id, tenantId, campusId, code, name, floor, roomType, capacity, note, nowIso());
    appCache.invalidatePrefix(db, 'facilities');
    return [201, await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(id)];
  });

  route('PATCH', '/facilities/classrooms/:id', async ({ db, user, body, params }) => {
    requireFacilitiesManage(user);
    const existing = await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'CLASSROOM_NOT_FOUND', 'Không tìm thấy phòng học.');
    if (!sameTenant(user, existing)) fail(403, 'OUT_OF_SCOPE', 'Phòng học thuộc trung tâm khác.');
    const currentCampus = await db.prepare('SELECT id, tenant_id, department_id, created_by FROM campuses WHERE id = ?').get(existing.campus_id);
    if (!currentCampus || !canAccessCampus(user, currentCampus)) fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền chỉnh sửa phòng học của đơn vị/tài khoản khác.');
    const campusId = 'campus_id' in body ? text(body, 'campus_id', { required: true, max: 64, label: 'cơ sở' }) : existing.campus_id;
    const campus = await db.prepare('SELECT id, tenant_id, department_id, created_by FROM campuses WHERE id = ?').get(campusId);
    if (!campus || !sameTenant(user, campus)) fail(404, 'CAMPUS_NOT_FOUND', 'Không tìm thấy cơ sở trong trung tâm.');
    if (!canAccessCampus(user, campus)) fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền chuyển phòng học sang cơ sở của đơn vị/tài khoản khác.');
    const code = 'code' in body ? text(body, 'code', { required: true, max: 32, label: 'mã phòng' }).toUpperCase() : existing.code;
    const name = 'name' in body ? text(body, 'name', { required: true, max: 200, label: 'tên phòng' }) : existing.name;
    const floor = 'floor' in body ? (text(body, 'floor', { max: 40, label: 'tầng' }) || '') : (existing.floor || '');
    const roomType = 'room_type' in body
      ? oneOf(body, 'room_type', ['THEORY_ROOM', 'COMPUTER_LAB', 'ONLINE'], { fallback: existing.room_type, label: 'loại phòng' })
      : existing.room_type;
    const capacity = 'capacity' in body
      ? (intField(body, 'capacity', { min: 1, max: 2000, label: 'sức chứa' }) || existing.capacity)
      : existing.capacity;
    const note = 'equipment_note' in body ? (text(body, 'equipment_note', { max: 300, label: 'thiết bị' }) || '') : (existing.equipment_note || '');
    await tx(db, async () => {
      await db.prepare(
        `UPDATE classrooms SET campus_id = ?, code = ?, name = ?, floor = ?, room_type = ?, capacity = ?, equipment_note = ? WHERE id = ?`
      ).run(campusId, code, name, floor, roomType, capacity, note, params.id);
      if (name !== existing.name) {
        await db.prepare(
          `UPDATE sessions SET room_or_link = ? WHERE classroom_id = ? AND COALESCE(delivery_mode, 'OFFLINE') <> 'ONLINE'`
        ).run(name, params.id);
      }
      if (campusId !== existing.campus_id) {
        await db.prepare('UPDATE sessions SET campus_id = ? WHERE classroom_id = ?').run(campusId, params.id);
      }
    });
    appCache.invalidatePrefix(db, 'facilities');
    return await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(params.id);
  });

  route('DELETE', '/facilities/classrooms/:id', async ({ db, user, params }) => {
    requireFacilitiesManage(user);
    const existing = await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'CLASSROOM_NOT_FOUND', 'Không tìm thấy phòng học.');
    if (!sameTenant(user, existing)) fail(403, 'OUT_OF_SCOPE', 'Phòng học thuộc trung tâm khác.');
    const currentCampus = await db.prepare('SELECT id, tenant_id, department_id, created_by FROM campuses WHERE id = ?').get(existing.campus_id);
    if (!currentCampus || !canAccessCampus(user, currentCampus)) fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền xóa phòng học của đơn vị/tài khoản khác.');
    const usedCnt = Number(
      (await db.prepare(
        `SELECT COUNT(*) AS n FROM sessions
         WHERE classroom_id = ?
           AND session_status <> 'CANCELLED'
           AND COALESCE(schedule_state, 'PUBLISHED') <> 'UNSCHEDULED'`
      ).get(params.id))?.n || 0
    );
    if (usedCnt > 0) {
      fail(409, 'CLASSROOM_IN_USE', `Không thể xóa phòng "${existing.code}" vì đang có ${usedCnt} buổi học được xếp vào phòng này.`);
    }
    await db.prepare('DELETE FROM classrooms WHERE id = ?').run(params.id);
    appCache.invalidatePrefix(db, 'facilities');
    return { deleted_id: params.id };
  });

  route('POST', '/facilities/holidays', async ({ db, user, body }) => {
    requireSchedulerAccess(user);
    const tenantId = userTenantId(user);
    const title = text(body, 'title', { required: true, max: 200, label: 'tên kỳ nghỉ' });
    const startDate = dateField(body, 'start_date', { required: true, label: 'ngày bắt đầu nghỉ' });
    const endDate = dateField(body, 'end_date', { required: true, label: 'ngày kết thúc nghỉ' });
    if (endDate < startDate) fail(422, 'VALIDATION_ERROR', 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.');
    const campusId = body.campus_id || null;
    const recurring = body.is_recurring_yearly ? 1 : 0;
    const id = `hol_${crypto.randomBytes(4).toString('hex')}`;
    await db.prepare(
      `INSERT INTO academic_holidays (id, tenant_id, campus_id, title, start_date, end_date, is_recurring_yearly, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, tenantId, campusId, title, startDate, endDate, recurring, text(body, 'note', { max: 300, label: 'ghi chú' }) || '', nowIso());
    appCache.invalidatePrefix(db, 'facilities');
    return [201, await db.prepare('SELECT * FROM academic_holidays WHERE id = ?').get(id)];
  });

  route('POST', '/facilities/shifts', async ({ db, user, body }) => {
    requireFacilitiesManage(user);
    const tenantId = userTenantId(user);
    const code = text(body, 'code', { required: true, max: 32, label: 'mã ca học' }).toUpperCase();
    const title = text(body, 'title', { required: true, max: 200, label: 'tên ca học' });
    const startTime = timeField(body, 'start_time', { required: true, label: 'giờ bắt đầu' });
    const endTime = timeField(body, 'end_time', { required: true, label: 'giờ kết thúc' });
    if (endTime <= startTime) fail(422, 'VALIDATION_ERROR', 'Giờ kết thúc phải sau giờ bắt đầu.');
    const periodsRaw = Number(body.periods_count ?? 2);
    if (!Number.isFinite(periodsRaw) || periodsRaw <= 0 || periodsRaw > 20) {
      fail(422, 'VALIDATION_ERROR', 'Số tiết của ca học phải lớn hơn 0 và không quá 20.');
    }
    const existing = await db.prepare(`SELECT 1 FROM shift_presets WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND UPPER(code) = UPPER(?)`).get(tenantId, code);
    if (existing) fail(409, 'SHIFT_CODE_EXISTS', `Mã ca học "${code}" đã tồn tại.`);
    const maxSortRow = await db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM shift_presets WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`).get(tenantId);
    const sortOrder = body.sort_order !== undefined && body.sort_order !== '' && body.sort_order !== null
      ? intField(body, 'sort_order', { min: 0, max: 9999, label: 'thứ tự' })
      : Number(maxSortRow?.m || 0) + 10;
    const id = `sh_${crypto.randomBytes(4).toString('hex')}`;
    await db.prepare(
      `INSERT INTO shift_presets (id, tenant_id, code, title, start_time, end_time, periods_count, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, tenantId, code, title, startTime, endTime, periodsRaw, sortOrder);
    appCache.invalidatePrefix(db, 'facilities');
    return [201, await db.prepare('SELECT * FROM shift_presets WHERE id = ?').get(id)];
  });

  route('PATCH', '/facilities/shifts/:id', async ({ db, user, body, params }) => {
    requireFacilitiesManage(user);
    const existing = await db.prepare('SELECT * FROM shift_presets WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'SHIFT_NOT_FOUND', 'Không tìm thấy ca học.');
    if (!sameTenant(user, existing)) fail(403, 'OUT_OF_SCOPE', 'Ca học thuộc trung tâm khác.');
    const shiftTenantId = existing.tenant_id || DEFAULT_TENANT_ID;
    const code = 'code' in body ? text(body, 'code', { required: true, max: 32, label: 'mã ca học' }).toUpperCase() : existing.code;
    const title = 'title' in body ? text(body, 'title', { required: true, max: 200, label: 'tên ca học' }) : existing.title;
    const startTime = 'start_time' in body ? timeField(body, 'start_time', { required: true, label: 'giờ bắt đầu' }) : existing.start_time;
    const endTime = 'end_time' in body ? timeField(body, 'end_time', { required: true, label: 'giờ kết thúc' }) : existing.end_time;
    if (endTime <= startTime) fail(422, 'VALIDATION_ERROR', 'Giờ kết thúc phải sau giờ bắt đầu.');
    const periodsRaw = 'periods_count' in body ? Number(body.periods_count) : Number(existing.periods_count || 2);
    if (!Number.isFinite(periodsRaw) || periodsRaw <= 0 || periodsRaw > 20) {
      fail(422, 'VALIDATION_ERROR', 'Số tiết của ca học phải lớn hơn 0 và không quá 20.');
    }
    if (code !== existing.code) {
      const dup = await db.prepare(`SELECT 1 FROM shift_presets WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND UPPER(code) = UPPER(?) AND id <> ?`).get(shiftTenantId, code, params.id);
      if (dup) fail(409, 'SHIFT_CODE_EXISTS', `Mã ca học "${code}" đã tồn tại.`);
    }
    const sortOrder = 'sort_order' in body && body.sort_order !== '' && body.sort_order !== null
      ? intField(body, 'sort_order', { min: 0, max: 9999, label: 'thứ tự' })
      : Number(existing.sort_order ?? 10);
    await tx(db, async () => {
      await db.prepare(
        `UPDATE shift_presets SET code = ?, title = ?, start_time = ?, end_time = ?, periods_count = ?, sort_order = ? WHERE id = ?`
      ).run(code, title, startTime, endTime, periodsRaw, sortOrder, params.id);
      if (code !== existing.code) {
        await db.prepare('UPDATE sessions SET shift_code = ? WHERE shift_code = ? AND subject_class_id IN (SELECT id FROM subject_classes WHERE COALESCE(tenant_id, ?) = ?)').run(code, existing.code, DEFAULT_TENANT_ID, shiftTenantId);
      }
    });
    appCache.invalidatePrefix(db, 'facilities');
    return await db.prepare('SELECT * FROM shift_presets WHERE id = ?').get(params.id);
  });

  route('DELETE', '/facilities/shifts/:id', async ({ db, user, params }) => {
    requireFacilitiesManage(user);
    const existing = await db.prepare('SELECT * FROM shift_presets WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'SHIFT_NOT_FOUND', 'Không tìm thấy ca học.');
    if (!sameTenant(user, existing)) fail(403, 'OUT_OF_SCOPE', 'Ca học thuộc trung tâm khác.');
    const usedCnt = Number(
      (await db.prepare(
        `SELECT COUNT(*) AS n FROM sessions
         WHERE (shift_code = ? OR (shift_code IS NULL AND substr(scheduled_start_at, 12, 5) = ? AND substr(scheduled_end_at, 12, 5) = ?))
           AND session_status <> 'CANCELLED'
           AND COALESCE(schedule_state, 'PUBLISHED') <> 'UNSCHEDULED'`
      ).get(existing.code, existing.start_time, existing.end_time))?.n || 0
    );
    if (usedCnt > 0) {
      fail(409, 'SHIFT_IN_USE', `Không thể xóa ca học "${existing.code}" vì đang có ${usedCnt} buổi học được xếp vào ca này.`);
    }
    await db.prepare('DELETE FROM shift_presets WHERE id = ?').run(params.id);
    appCache.invalidatePrefix(db, 'facilities');
    return { deleted_id: params.id };
  });

  route('PATCH', '/facilities/holidays/:id', async ({ db, user, body, params }) => {
    requireSchedulerAccess(user);
    const existing = await db.prepare('SELECT * FROM academic_holidays WHERE id = ?').get(params.id);
    if (!existing) fail(404, 'HOLIDAY_NOT_FOUND', 'Không tìm thấy lịch nghỉ.');
    const title = 'title' in body ? text(body, 'title', { required: true, max: 200, label: 'tên kỳ nghỉ' }) : existing.title;
    const startDate = 'start_date' in body ? dateField(body, 'start_date', { required: true, label: 'ngày bắt đầu nghỉ' }) : existing.start_date;
    const endDate = 'end_date' in body ? dateField(body, 'end_date', { required: true, label: 'ngày kết thúc nghỉ' }) : existing.end_date;
    if (endDate < startDate) fail(422, 'VALIDATION_ERROR', 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.');
    const note = 'note' in body ? (text(body, 'note', { max: 300, label: 'ghi chú' }) || '') : (existing.note || '');
    await db.prepare(
      `UPDATE academic_holidays SET title = ?, start_date = ?, end_date = ?, note = ? WHERE id = ?`
    ).run(title, startDate, endDate, note, params.id);
    appCache.invalidatePrefix(db, 'facilities');
    return await db.prepare('SELECT * FROM academic_holidays WHERE id = ?').get(params.id);
  });

  route('DELETE', '/facilities/holidays/:id', async ({ db, user, params }) => {
    requireSchedulerAccess(user);
    await db.prepare('DELETE FROM academic_holidays WHERE id = ?').run(params.id);
    appCache.invalidatePrefix(db, 'facilities');
    return { deleted_id: params.id };
  });

  route('POST', '/facilities/instructor-availabilities', async ({ db, user, body }) => {
    const targetInstrId = body.instructor_id || user.id;
    if (!isAdmin(user) && !isStaff(user) && targetInstrId !== user.id) {
      fail(403, 'FORBIDDEN', 'Bạn chỉ được cập nhật lịch rảnh/bận của chính mình.');
    }
    if (!isAdmin(user) && isStaff(user) && targetInstrId !== user.id) {
      const targetUser = await db.prepare('SELECT id, department_id FROM users WHERE id = ?').get(targetInstrId);
      if (targetUser) assertDepartmentScope(user, targetUser.department_id, 'Không thể sửa lịch giảng viên ngoài đơn vị.');
    }
    const ruleType = oneOf(body, 'rule_type', ['WEEKLY', 'DATE'], { fallback: 'WEEKLY', label: 'loại lịch' });
    const weekday = ruleType === 'WEEKLY' ? intField(body, 'weekday', { min: 0, max: 6, required: true, label: 'thứ trong tuần' }) : null;
    const specificDate = ruleType === 'DATE' ? dateField(body, 'specific_date', { required: true, label: 'ngày cụ thể' }) : null;
    const startTime = timeField(body, 'start_time', { required: true, label: 'giờ bắt đầu' });
    const endTime = timeField(body, 'end_time', { required: true, label: 'giờ kết thúc' });
    if (endTime <= startTime) fail(422, 'VALIDATION_ERROR', 'Giờ kết thúc phải sau giờ bắt đầu.');
    const status = oneOf(body, 'status', ['BUSY', 'AVAILABLE'], { fallback: 'BUSY', label: 'trạng thái' });
    const id = `iav_${crypto.randomBytes(4).toString('hex')}`;
    await db.prepare(
      `INSERT INTO instructor_availabilities (id, instructor_id, rule_type, weekday, specific_date, start_time, end_time, status, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, targetInstrId, ruleType, weekday, specificDate, startTime, endTime, status, text(body, 'note', { max: 300, label: 'lý do' }) || '', nowIso());
    appCache.invalidatePrefix(db, 'facilities');
    return [201, await db.prepare('SELECT * FROM instructor_availabilities WHERE id = ?').get(id)];
  });

  route('PATCH', '/facilities/instructor-availabilities/:id', async ({ db, user, body, params }) => {
    const row = await db.prepare('SELECT * FROM instructor_availabilities WHERE id = ?').get(params.id);
    if (!row) fail(404, 'NOT_FOUND', 'Không tìm thấy mục lịch bận/rảnh.');
    if (!isAdmin(user) && !isStaff(user) && row.instructor_id !== user.id) {
      fail(403, 'FORBIDDEN', 'Không có quyền sửa lịch của giảng viên khác.');
    }
    const targetInstrId = (isAdmin(user) || isStaff(user)) && body.instructor_id ? body.instructor_id : row.instructor_id;
    if (!isAdmin(user) && isStaff(user) && targetInstrId !== user.id) {
      const targetUser = await db.prepare('SELECT id, department_id FROM users WHERE id = ?').get(targetInstrId);
      if (targetUser) assertDepartmentScope(user, targetUser.department_id, 'Không thể sửa lịch giảng viên ngoài đơn vị.');
    }
    const ruleType = 'rule_type' in body
      ? oneOf(body, 'rule_type', ['WEEKLY', 'DATE'], { fallback: row.rule_type, label: 'loại lịch' })
      : row.rule_type;
    const weekday = ruleType === 'WEEKLY'
      ? ('weekday' in body ? intField(body, 'weekday', { min: 0, max: 6, required: true, label: 'thứ trong tuần' }) : row.weekday)
      : null;
    const specificDate = ruleType === 'DATE'
      ? ('specific_date' in body ? dateField(body, 'specific_date', { required: true, label: 'ngày cụ thể' }) : row.specific_date)
      : null;
    const startTime = 'start_time' in body ? timeField(body, 'start_time', { required: true, label: 'giờ bắt đầu' }) : row.start_time;
    const endTime = 'end_time' in body ? timeField(body, 'end_time', { required: true, label: 'giờ kết thúc' }) : row.end_time;
    if (endTime <= startTime) fail(422, 'VALIDATION_ERROR', 'Giờ kết thúc phải sau giờ bắt đầu.');
    const status = 'status' in body ? oneOf(body, 'status', ['BUSY', 'AVAILABLE'], { fallback: row.status, label: 'trạng thái' }) : row.status;
    const note = 'note' in body ? (text(body, 'note', { max: 300, label: 'lý do' }) || '') : (row.note || '');
    await db.prepare(
      `UPDATE instructor_availabilities
       SET instructor_id = ?, rule_type = ?, weekday = ?, specific_date = ?, start_time = ?, end_time = ?, status = ?, note = ?
       WHERE id = ?`
    ).run(targetInstrId, ruleType, weekday, specificDate, startTime, endTime, status, note, row.id);
    appCache.invalidatePrefix(db, 'facilities');
    return await db.prepare('SELECT * FROM instructor_availabilities WHERE id = ?').get(row.id);
  });

  route('DELETE', '/facilities/instructor-availabilities/:id', async ({ db, user, params }) => {
    const row = await db.prepare('SELECT * FROM instructor_availabilities WHERE id = ?').get(params.id);
    if (!row) fail(404, 'NOT_FOUND', 'Không tìm thấy mục lịch bận/rảnh.');
    if (!isAdmin(user) && !isStaff(user) && row.instructor_id !== user.id) {
      fail(403, 'FORBIDDEN', 'Không có quyền xóa lịch của giảng viên khác.');
    }
    if (!isAdmin(user) && isStaff(user) && row.instructor_id !== user.id) {
      const targetUser = await db.prepare('SELECT id, department_id FROM users WHERE id = ?').get(row.instructor_id);
      if (targetUser) assertDepartmentScope(user, targetUser.department_id, 'Không thể xóa lịch giảng viên ngoài đơn vị.');
    }
    await db.prepare('DELETE FROM instructor_availabilities WHERE id = ?').run(row.id);
    appCache.invalidatePrefix(db, 'facilities');
    return { deleted_id: row.id };
  });

  // =========================================================================
  // 2. XEM LỊCH ĐA CHIỀU (2.1.3) & KHAY BUỔI HỌC CHỜ XẾP
  // =========================================================================

  route('GET', '/timetable/grid', async ({ db, user, url, log }) => {
    const from = url.searchParams.get('from') || vnDate();
    const to = url.searchParams.get('to') || vnDate(new Date(Date.now() + 6 * 86400000));
    const cohortId = url.searchParams.get('cohort_id') || '';
    const courseId = url.searchParams.get('course_id') || '';
    const classId = url.searchParams.get('class_id') || '';
    const instructorId = url.searchParams.get('instructor_id') || '';
    const classroomId = url.searchParams.get('classroom_id') || '';
    const campusId = url.searchParams.get('campus_id') || '';
    const shiftCode = url.searchParams.get('shift_code') || '';
    const stateFilter = url.searchParams.get('schedule_state') || '';

    const tenantId = userTenantId(user);
    // Tự động nạp buổi chờ xếp vào Khay chờ xếp nếu lớp môn học đã có cấu hình chia buổi học trong Khung CT
    if (isAdmin(user) || isStaff(user)) {
      const seedWhere = [`COALESCE(sc.tenant_id, '${DEFAULT_TENANT_ID}') = ?`, "sc.status IN ('DRAFT', 'UPCOMING', 'ACTIVE')", 'sc.course_id IS NOT NULL'];
      const seedParams = [tenantId];
      if (classId) { seedWhere.push('sc.id = ?'); seedParams.push(classId); }
      if (cohortId) { seedWhere.push('sc.cohort_id = ?'); seedParams.push(cohortId); }
      if (courseId) { seedWhere.push('sc.course_id = ?'); seedParams.push(courseId); }
      if (!isAdmin(user)) {
        const depts = userDepartmentIds(user);
        if (depts.length) {
          seedWhere.push(`sc.department_id IN (${depts.map(() => '?').join(',')})`);
          seedParams.push(...depts);
        }
      }
      const unseededClasses = await db
        .prepare(
          `SELECT sc.* FROM subject_classes sc
           WHERE ${seedWhere.join(' AND ')}
             AND NOT EXISTS (
               SELECT 1 FROM sessions s WHERE s.subject_class_id = sc.id AND s.session_status <> 'CANCELLED'
             )`
        )
        .all(...seedParams);
      if (unseededClasses.length > 0) {
        const defaultCampusId = await resolveDefaultCampusId(db, campusId || null, tenantId, user);
        for (const cls of unseededClasses) {
          try {
            await tx(db, async () => {
              await seedUnscheduledSessionsForClass(db, cls, { user, campusId: defaultCampusId });
            });
          } catch (seedErr) {
            log?.('WARN', `[timetable/grid] auto-seed skipped class=${cls.id}: ${seedErr?.message || seedErr}`);
          }
        }
      }
    }

    const where = [`COALESCE(sc.tenant_id, '${DEFAULT_TENANT_ID}') = ?`];
    const params = [tenantId];

    if (isStudent(user) && !isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user) && !isInstructor(user)) {
      where.push(`s.subject_class_id IN (SELECT subject_class_id FROM class_enrollments WHERE student_id = ? AND status = 'ACTIVE')`);
      where.push(`COALESCE(s.schedule_state, 'PUBLISHED') = 'PUBLISHED'`);
      params.push(user.id);
    } else if (!isAdmin(user)) {
      const scope = classScopeSql(user);
      where.push(`s.subject_class_id IN (SELECT sc2.id FROM subject_classes sc2 WHERE ${scope.sql})`);
      params.push(...scope.params);
    }

    if (cohortId) { where.push('sc.cohort_id = ?'); params.push(cohortId); }
    if (courseId) { where.push('sc.course_id = ?'); params.push(courseId); }
    if (classId) { where.push('s.subject_class_id = ?'); params.push(classId); }
    if (instructorId) { where.push('(COALESCE(s.actual_instructor_id, s.scheduled_instructor_id) = ?)'); params.push(instructorId); }
    if (classroomId) { where.push('s.classroom_id = ?'); params.push(classroomId); }
    if (campusId) { where.push('s.campus_id = ?'); params.push(campusId); }
    if (shiftCode) { where.push('s.shift_code = ?'); params.push(shiftCode); }
    if (stateFilter) { where.push("COALESCE(s.schedule_state, 'PUBLISHED') = ?"); params.push(stateFilter); }

    const scheduledRows = await db
      .prepare(
        `SELECT s.*, sc.code AS class_code, sc.title AS class_title, sc.cohort_id, sc.course_id,
                sc.required_room_type, sc.student_count, sc.max_students,
                rm.code AS classroom_code, rm.name AS classroom_name, rm.room_type AS classroom_type, rm.capacity AS classroom_capacity,
                cp.code AS campus_code, cp.name AS campus_name
         FROM sessions s
         JOIN subject_classes sc ON sc.id = s.subject_class_id
         LEFT JOIN classrooms rm ON rm.id = s.classroom_id
         LEFT JOIN campuses cp ON cp.id = s.campus_id
         WHERE ${where.join(' AND ')}
           AND COALESCE(s.schedule_state, 'PUBLISHED') <> 'UNSCHEDULED'
           AND substr(s.scheduled_start_at, 1, 10) >= ?
           AND substr(s.scheduled_start_at, 1, 10) <= ?
         ORDER BY s.scheduled_start_at`
      )
      .all(...params, from, to);

    // Khay các buổi học chưa xếp thời gian (UNSCHEDULED) cho người điều phối
    let unscheduled = [];
    if (isAdmin(user) || isStaff(user)) {
      const uWhere = [`COALESCE(sc.tenant_id, '${DEFAULT_TENANT_ID}') = ?`, "COALESCE(s.schedule_state, 'PUBLISHED') = 'UNSCHEDULED'", "s.session_status <> 'CANCELLED'"];
      const uParams = [tenantId];
      if (!isAdmin(user)) {
        const depts = userDepartmentIds(user);
        if (depts.length) {
          uWhere.push(`sc.department_id IN (${depts.map(() => '?').join(',')})`);
          uParams.push(...depts);
        } else {
          uWhere.push('1 = 0');
        }
      }
      if (cohortId) { uWhere.push('sc.cohort_id = ?'); uParams.push(cohortId); }
      if (classId) { uWhere.push('s.subject_class_id = ?'); uParams.push(classId); }
      if (courseId) { uWhere.push('sc.course_id = ?'); uParams.push(courseId); }
      unscheduled = await db
        .prepare(
          `SELECT s.*, sc.code AS class_code, sc.title AS class_title, sc.required_room_type
           FROM sessions s JOIN subject_classes sc ON sc.id = s.subject_class_id
           WHERE ${uWhere.join(' AND ')}
           ORDER BY sc.code, s.session_title LIMIT 120`
        )
        .all(...uParams);
    }

    return {
      from,
      to,
      items: scheduledRows.map((s) => ({
        id: s.session_id,
        class_id: s.subject_class_id,
        class_code: s.class_code,
        class_title: s.class_title,
        cohort_id: s.cohort_id,
        course_id: s.course_id,
        title: s.session_title,
        start_at: s.scheduled_start_at,
        end_at: s.scheduled_end_at,
        date: extractDate(s.scheduled_start_at),
        start_time: extractTime(s.scheduled_start_at),
        end_time: extractTime(s.scheduled_end_at),
        schedule_state: s.schedule_state || 'PUBLISHED',
        session_status: s.session_status,
        session_kind: s.session_kind || 'REGULAR',
        planned_periods: Number(s.planned_periods || 2),
        campus_id: s.campus_id,
        campus_code: s.campus_code || '',
        campus_name: s.campus_name || '',
        classroom_id: s.classroom_id,
        classroom_code: s.classroom_code || '',
        classroom_name: s.classroom_name || s.room_or_link || '',
        classroom_capacity: s.classroom_capacity || null,
        instructor_id: s.actual_instructor_id || s.scheduled_instructor_id || null,
        instructor_name: s.actual_instructor_name || s.scheduled_instructor_name || '',
        is_substitute: Boolean(s.is_substitute_teaching),
        merged_group_code: s.merged_group_code || null,
        delivery_mode: s.delivery_mode || 'OFFLINE',
      })),
      unscheduled_items: unscheduled.map((s) => ({
        id: s.session_id,
        class_id: s.subject_class_id,
        class_code: s.class_code,
        class_title: s.class_title,
        title: s.session_title,
        planned_periods: Number(s.planned_periods || 2),
        required_room_type: s.required_room_type || 'THEORY_ROOM',
        instructor_id: s.actual_instructor_id || s.scheduled_instructor_id || null,
        instructor_name: s.actual_instructor_name || s.scheduled_instructor_name || '',
      })),
    };
  });

  // =========================================================================
  // 3. PHƯƠNG PHÁP 1: KÉO THẢ (GỢI Ý Ô HỢP LỆ XANH / Ô XUNG ĐỘT ĐỎ) & ÁP DỤNG
  // =========================================================================

  route('POST', '/timetable/slot-hints', async ({ db, user, body }) => {
    requireSchedulerAccess(user);
    const session = body.session_id ? await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(body.session_id) : null;
    const classId = session?.subject_class_id || text({ class_id: body.subject_class_id || body.class_id }, 'class_id', { required: true, max: 64, label: 'lớp môn học' });
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    if (!sameTenant(user, cls)) fail(403, 'OUT_OF_SCOPE', 'Lớp môn học thuộc trung tâm đào tạo khác.');
    requireSchedulerAccess(user, cls.department_id);

    const clsTenantId = cls.tenant_id || DEFAULT_TENANT_ID;
    const dates = Array.isArray(body.dates) && body.dates.length
      ? body.dates.slice(0, 14)
      : Array.from({ length: 7 }, (_, i) => vnDate(new Date(Date.parse(`${body.week_start || vnDate()}T12:00:00+07:00`) + i * 86400000)));
    const shifts = await db.prepare(`SELECT * FROM shift_presets WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? ORDER BY sort_order, start_time`).all(clsTenantId);

    const campusId = await resolveDefaultCampusId(db, body.campus_id || session?.campus_id, clsTenantId, user);
    const classroomId = body.classroom_id !== undefined ? body.classroom_id : session?.classroom_id || null;
    const primaryStaff = await db
      .prepare("SELECT user_id FROM teaching_staff_assignments WHERE subject_class_id = ? AND staff_role = 'PRIMARY_INSTRUCTOR' AND is_active = 1 LIMIT 1")
      .get(cls.id);
    const instructorId = body.instructor_id || session?.actual_instructor_id || session?.scheduled_instructor_id || primaryStaff?.user_id || null;

    const hints = [];
    for (const d of dates) {
      for (const sh of shifts) {
        const conflicts = await evaluateCandidateConstraints(db, {
          exclude_session_id: session?.session_id || null,
          subject_class_id: cls.id,
          date: d,
          start_time: sh.start_time,
          end_time: sh.end_time,
          campus_id: campusId,
          classroom_id: classroomId,
          instructor_id: instructorId,
          merged_group_code: body.merged_group_code || session?.merged_group_code || null,
          delivery_mode: session?.delivery_mode || cls.delivery_mode,
        });
        hints.push({
          date: d,
          shift_code: sh.code,
          shift_title: sh.title,
          start_time: sh.start_time,
          end_time: sh.end_time,
          valid: conflicts.length === 0,
          conflicts,
        });
      }
    }
    return { slots: hints };
  });

  route('POST', '/timetable/sessions/:id/move', async ({ db, user, body, params }) => {
    requireSchedulerAccess(user);
    const ses = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(params.id);
    if (!ses) fail(404, 'SESSION_NOT_FOUND', 'Không tìm thấy buổi học.');
    const sesCls = await db.prepare('SELECT department_id, tenant_id FROM subject_classes WHERE id = ?').get(ses.subject_class_id);
    if (sesCls) {
      if (!sameTenant(user, sesCls)) fail(403, 'OUT_OF_SCOPE', 'Buổi học thuộc trung tâm đào tạo khác.');
      requireSchedulerAccess(user, sesCls.department_id);
    }
    if (ses.timesheet_locked_id) {
      fail(409, 'SESSION_TIMESHEET_LOCKED', 'Buổi học đã chốt bảng giờ giảng chuyển Tài chính, không thể dời lịch.');
    }

    const sesTenantId = sesCls?.tenant_id || userTenantId(user);
    const date = dateField(body, 'date', { required: true, label: 'ngày học mới' });
    const shift = body.shift_code ? await db.prepare(`SELECT * FROM shift_presets WHERE code = ? AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`).get(body.shift_code, sesTenantId) : null;
    const startTime = shift ? shift.start_time : timeField(body, 'start_time', { required: true, label: 'giờ bắt đầu' });
    const endTime = shift ? shift.end_time : timeField(body, 'end_time', { required: true, label: 'giờ kết thúc' });
    const campusId = await resolveDefaultCampusId(db, body.campus_id || ses.campus_id, sesTenantId, user);
    const classroomId = body.classroom_id !== undefined ? body.classroom_id : ses.classroom_id;
    const instructorId = body.instructor_id || ses.actual_instructor_id || ses.scheduled_instructor_id;

    const conflicts = await evaluateCandidateConstraints(db, {
      exclude_session_id: ses.session_id,
      subject_class_id: ses.subject_class_id,
      date,
      start_time: startTime,
      end_time: endTime,
      campus_id: campusId,
      classroom_id: classroomId,
      instructor_id: instructorId,
      merged_group_code: body.merged_group_code ?? ses.merged_group_code,
      delivery_mode: ses.delivery_mode,
      allow_substitute: Boolean(body.is_substitute || ses.is_substitute_teaching),
    });

    if (conflicts.length > 0 && !body.force_draft) {
      fail(422, 'SCHEDULE_CONFLICT', conflicts.map((c) => c.message).join(' | '), { conflicts });
    }

    const room = classroomId ? await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(classroomId) : null;
    const instr = instructorId ? await db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(instructorId) : null;
    const nextState = ses.schedule_state === 'UNSCHEDULED' ? 'DRAFT' : ses.schedule_state || 'DRAFT';

    await db.prepare(
      `UPDATE sessions SET
         scheduled_start_at = ?,
         scheduled_end_at = ?,
         campus_id = ?,
         classroom_id = ?,
         room_or_link = COALESCE(?, room_or_link),
         shift_code = ?,
         schedule_state = ?,
         actual_instructor_id = COALESCE(?, actual_instructor_id),
         actual_instructor_name = COALESCE(?, actual_instructor_name)
       WHERE session_id = ?`
    ).run(
      vnDateTime(date, startTime),
      vnDateTime(date, endTime),
      campusId,
      classroomId || null,
      room?.name || null,
      shift?.code || body.shift_code || null,
      nextState,
      instr?.id || null,
      instr?.full_name || null,
      ses.session_id
    );

    if (nextState === 'PUBLISHED') {
      await resolveRelativeAssignmentDueDates(db, ses.subject_class_id);
    }

    appCache.invalidatePrefix(db, 'facilities');
    return { session_id: ses.session_id, date, start_time: startTime, end_time: endTime, schedule_state: nextState, conflicts };
  });

  // =========================================================================
  // 3b. NẠP BUỔI CHỜ XẾP (UNSCHEDULED) TỪ CẤU HÌNH CHIA BUỔI HỌC KHUNG/MÔN
  // =========================================================================

  route('POST', '/timetable/seed-unscheduled', async ({ db, user, body }) => {
    requireSchedulerAccess(user);
    const tenantId = userTenantId(user);
    const classId = body?.class_id ? text(body, 'class_id', { max: 80 }) : null;
    const cohortId = body?.cohort_id ? text(body, 'cohort_id', { max: 80 }) : null;
    const campusId = await resolveDefaultCampusId(db, body?.campus_id || null, tenantId, user);

    let targetClasses = [];
    if (classId) {
      const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
      if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
      if (!sameTenant(user, cls)) fail(403, 'TENANT_ACCESS_DENIED', 'Lớp môn học thuộc trung tâm đào tạo khác.');
      requireSchedulerAccess(user, cls.department_id);
      targetClasses = [cls];
    } else {
      const where = [
        "status IN ('DRAFT', 'UPCOMING', 'ACTIVE')",
        'course_id IS NOT NULL',
        `COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`,
      ];
      const params = [tenantId];
      if (cohortId) {
        where.push('cohort_id = ?');
        params.push(cohortId);
      }
      if (!isAdmin(user)) {
        const depts = userDepartmentIds(user);
        if (depts.length) {
          where.push(`department_id IN (${depts.map(() => '?').join(',')})`);
          params.push(...depts);
        }
      }
      targetClasses = await db.prepare(`SELECT * FROM subject_classes WHERE ${where.join(' AND ')} ORDER BY code`).all(...params);
    }

    let createdCount = 0;
    let classesSeeded = 0;
    let skippedAlreadyHasSessions = 0;
    let skippedNoPlan = 0;

    await tx(db, async () => {
      for (const cls of targetClasses) {
        const res = await seedUnscheduledSessionsForClass(db, cls, { user, campusId });
        if (res.created > 0) {
          createdCount += res.created;
          classesSeeded += 1;
        } else if (res.reason === 'ALREADY_HAS_SESSIONS') {
          skippedAlreadyHasSessions += 1;
        } else {
          skippedNoPlan += 1;
        }
      }
    });

    appCache.invalidatePrefix(db, 'facilities');
    return {
      created_count: createdCount,
      classes_seeded: classesSeeded,
      skipped_already_has_sessions: skippedAlreadyHasSessions,
      skipped_no_plan: skippedNoPlan,
    };
  });

  // =========================================================================
  // 4. PHƯƠNG PHÁP 2: TẠO MẪU LẶP (TỰ BỎ QUA NGÀY NGHỈ LỄ & RẢI ĐỦ SỐ TIẾT)
  // =========================================================================

  route('POST', '/timetable/generate-recurrence', async ({ db, user, body }) => {
    requireSchedulerAccess(user);
    const tenantId = userTenantId(user);
    const classId = text({ class_id: body.subject_class_id || body.class_id }, 'class_id', { required: true, max: 64, label: 'lớp môn học' });
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    if (!sameTenant(user, cls)) fail(403, 'TENANT_ACCESS_DENIED', 'Lớp môn học thuộc trung tâm đào tạo khác.');
    requireSchedulerAccess(user, cls.department_id);

    const startDate = dateField(body, 'start_date', { required: true, label: 'ngày bắt đầu' });
    const weekdays = Array.isArray(body.weekdays) ? body.weekdays.map(Number).filter((d) => d >= 0 && d <= 6) : [];
    if (!weekdays.length) fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn ít nhất một thứ trong tuần.');

    const shift = body.shift_code
      ? await db.prepare(`SELECT * FROM shift_presets WHERE code = ? AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`).get(body.shift_code, tenantId)
      : null;
    const startTime = shift ? shift.start_time : timeField(body, 'start_time', { required: true, label: 'giờ bắt đầu' });
    const endTime = shift ? shift.end_time : timeField(body, 'end_time', { required: true, label: 'giờ kết thúc' });
    const periodsPerSession = Number(body.periods_per_session || shift?.periods_count || 2);
    const campusId = await resolveDefaultCampusId(db, body.campus_id, tenantId, user);
    const classroomId = body.classroom_id || null;
    const room = classroomId
      ? await db.prepare(`SELECT * FROM classrooms WHERE id = ? AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`).get(classroomId, tenantId)
      : null;
    if (classroomId && !room) fail(404, 'CLASSROOM_NOT_FOUND', 'Không tìm thấy phòng học trong trung tâm.');

    const primaryStaff = await db
      .prepare("SELECT u.id, u.full_name FROM teaching_staff_assignments t JOIN users u ON u.id = t.user_id WHERE t.subject_class_id = ? AND t.staff_role = 'PRIMARY_INSTRUCTOR' AND t.is_active = 1 LIMIT 1")
      .get(cls.id);
    const instr = body.instructor_id
      ? await db.prepare(`SELECT id, full_name FROM users WHERE id = ? AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`).get(body.instructor_id, tenantId)
      : primaryStaff;

    // Ưu tiên xếp các buổi UNSCHEDULED sẵn có; nếu chưa có thì sinh từ session_plan của môn học
    const unscheduledRows = await db
      .prepare("SELECT * FROM sessions WHERE subject_class_id = ? AND schedule_state = 'UNSCHEDULED' AND session_status <> 'CANCELLED' ORDER BY scheduled_start_at ASC, session_id ASC")
      .all(cls.id);

    const plans = unscheduledRows.length > 0
      ? unscheduledRows.map((u) => ({ existing_session_id: u.session_id, title: u.session_title, periods_count: Number(u.planned_periods || periodsPerSession), lesson_ids: [] }))
      : await resolveClassSessionPlans(db, cls);

    const totalSessionsNeeded = plans.length > 0
      ? plans.length
      : Math.max(1, Math.ceil(Number(cls.planned_periods || 30) / periodsPerSession));

    let cursorMs = Date.parse(`${startDate}T12:00:00+07:00`);
    const createdOrScheduled = [];
    const skippedHolidays = [];
    const skippedConflicts = [];

    await tx(db, async () => {
      let placed = 0;
      let safety = 0;
      while (placed < totalSessionsNeeded && safety < 365) {
        safety++;
        const dObj = new Date(cursorMs);
        cursorMs += 86400000;
        const wd = dObj.getUTCDay();
        if (!weekdays.includes(wd)) continue;

        const dStr = vnDate(dObj);
        const hol = await findHolidayOnDate(db, dStr, campusId);
        if (hol) {
          skippedHolidays.push({ date: dStr, title: hol.title });
          continue;
        }

        const plan = plans[placed] || null;
        const conflicts = await evaluateCandidateConstraints(db, {
          exclude_session_id: plan?.existing_session_id || null,
          subject_class_id: cls.id,
          date: dStr,
          start_time: startTime,
          end_time: endTime,
          campus_id: campusId,
          classroom_id: classroomId,
          instructor_id: instr?.id || null,
          merged_group_code: body.merged_group_code || null,
          delivery_mode: cls.delivery_mode,
        });

        if (conflicts.length > 0) {
          skippedConflicts.push({ date: dStr, conflicts });
          if (body.strict !== false) continue;
        }

        if (plan?.existing_session_id) {
          await db.prepare(
            `UPDATE sessions SET
               scheduled_start_at = ?, scheduled_end_at = ?, campus_id = ?, classroom_id = ?,
               room_or_link = COALESCE(?, room_or_link), shift_code = ?, schedule_state = 'DRAFT',
               planned_periods = ?, scheduled_instructor_id = COALESCE(?, scheduled_instructor_id),
               scheduled_instructor_name = COALESCE(?, scheduled_instructor_name),
               actual_instructor_id = COALESCE(?, actual_instructor_id),
               actual_instructor_name = COALESCE(?, actual_instructor_name)
             WHERE session_id = ?`
          ).run(
            vnDateTime(dStr, startTime),
            vnDateTime(dStr, endTime),
            campusId,
            classroomId,
            room?.name || null,
            shift?.code || null,
            Number(plan.periods_count || periodsPerSession),
            instr?.id || null,
            instr?.full_name || null,
            instr?.id || null,
            instr?.full_name || null,
            plan.existing_session_id
          );
          createdOrScheduled.push(plan.existing_session_id);
        } else {
          const sesId = `ses_${crypto.randomBytes(5).toString('hex')}`;
          await insertClassSession(db, {
            session_id: sesId,
            subject_class_id: cls.id,
            subject_class_code: cls.code,
            subject_title: cls.title,
            session_title: plan?.title || `Buổi ${placed + 1} — ${cls.title}`,
            scheduled_start_at: vnDateTime(dStr, startTime),
            scheduled_end_at: vnDateTime(dStr, endTime),
            instructor_id: instr?.id || '',
            instructor_name: instr?.full_name || '',
            room_or_link: room?.name || cls.room || '',
            delivery_mode: cls.delivery_mode || 'OFFLINE',
            teaching_content: null,
            created_by: user.id,
          });
          await db.prepare(
            `UPDATE sessions SET campus_id = ?, classroom_id = ?, shift_code = ?, schedule_state = 'DRAFT',
               planned_periods = ?, actual_instructor_id = ?, actual_instructor_name = ?, merged_group_code = ?
             WHERE session_id = ?`
          ).run(
            campusId,
            classroomId,
            shift?.code || null,
            Number(plan?.periods_count || periodsPerSession),
            instr?.id || null,
            instr?.full_name || '',
            body.merged_group_code || null,
            sesId
          );
          await linkValidSessionLessons(db, sesId, plan?.lesson_ids || []);
          createdOrScheduled.push(sesId);
        }
        placed++;
      }
    });

    appCache.invalidatePrefix(db, 'facilities');
    return [201, {
      scheduled_count: createdOrScheduled.length,
      session_ids: createdOrScheduled,
      skipped_holidays: skippedHolidays,
      skipped_conflicts: skippedConflicts,
      audit: await buildTimetableAuditReport(db, [cls.id]),
    }];
  });

  // =========================================================================
  // 5. PHƯƠNG PHÁP 3: XẾP TỰ ĐỘNG SINH BẢN NHÁP (MOST-CONSTRAINED-FIRST)
  // =========================================================================

  route('POST', '/timetable/auto-schedule', async ({ db, user, body }) => {
    requireSchedulerAccess(user);
    const startDate = dateField({ start_date: body.start_date || body.from_date }, 'start_date', { required: true, label: 'từ ngày' });
    const endDate = dateField({ end_date: body.end_date || body.to_date }, 'end_date', { required: true, label: 'đến ngày' });
    if (endDate < startDate) fail(422, 'VALIDATION_ERROR', 'Khoảng thời gian xếp tự động không hợp lệ.');

    const tenantId = userTenantId(user);
    let classIds = Array.isArray(body.class_ids) ? body.class_ids.filter(Boolean) : [];
    if (!classIds.length && body.cohort_id) {
      classIds = (
        await db
          .prepare(`SELECT id FROM subject_classes WHERE cohort_id = ? AND status = 'ACTIVE' AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`)
          .all(body.cohort_id, tenantId)
      ).map((r) => r.id);
    }
    if (!classIds.length) fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn ít nhất một lớp học hoặc khóa học để xếp tự động.');

    const campusId = await resolveDefaultCampusId(db, body.campus_id, tenantId, user);
    const shifts = await db.prepare(`SELECT * FROM shift_presets WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? ORDER BY sort_order, start_time`).all(tenantId);
    const rooms = await db.prepare('SELECT * FROM classrooms WHERE campus_id = ? AND is_active = 1 ORDER BY capacity ASC').all(campusId);

    // Ưu tiên lớp yêu cầu phòng máy & sĩ số đông trước (Most-Constrained-First)
    const classes = (await mapAsync(classIds, async (id) => await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(id)))
      .filter(Boolean)
      .sort((a, b) => {
        const scoreA = (a.required_room_type === 'COMPUTER_LAB' ? 1000 : 0) + Number(a.student_count || a.max_students || 0);
        const scoreB = (b.required_room_type === 'COMPUTER_LAB' ? 1000 : 0) + Number(b.student_count || b.max_students || 0);
        return scoreB - scoreA;
      });
    for (const c of classes) {
      if (!sameTenant(user, c)) fail(403, 'TENANT_ACCESS_DENIED', 'Danh sách lớp chứa lớp thuộc trung tâm đào tạo khác.');
      requireSchedulerAccess(user, c.department_id);
    }

    const placedSessions = [];
    const unplacedItems = [];

    await tx(db, async () => {
      for (const cls of classes) {
        const primaryStaff = await db
          .prepare("SELECT u.id, u.full_name FROM teaching_staff_assignments t JOIN users u ON u.id = t.user_id WHERE t.subject_class_id = ? AND t.staff_role = 'PRIMARY_INSTRUCTOR' AND t.is_active = 1 LIMIT 1")
          .get(cls.id);

        const unsched = await db
          .prepare("SELECT * FROM sessions WHERE subject_class_id = ? AND schedule_state = 'UNSCHEDULED' AND session_status <> 'CANCELLED' ORDER BY scheduled_start_at ASC, session_id ASC")
          .all(cls.id);

        const tasks = unsched.length > 0
          ? unsched.map((s) => ({ existing_id: s.session_id, title: s.session_title, periods: Number(s.planned_periods || 2), lesson_ids: [] }))
          : await (async () => {
              const existingCount = (await db.prepare("SELECT COUNT(*) n FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED'").get(cls.id)).n;
              if (existingCount > 0) return [];
              const plans = await resolveClassSessionPlans(db, cls);
              return plans.map((p) => ({ existing_id: null, title: p.title, periods: Number(p.periods_count || 2), lesson_ids: p.lesson_ids || [] }));
            })();

        let cursorMs = Date.parse(`${startDate}T12:00:00+07:00`);
        const endMs = Date.parse(`${endDate}T12:00:00+07:00`);

        for (const task of tasks) {
          let scheduled = false;
          for (let t = cursorMs; t <= endMs && !scheduled; t += 86400000) {
            const dObj = new Date(t);
            const wd = dObj.getUTCDay();
            if (wd === 0) continue; // Mặc định tránh Chủ nhật khi xếp tự động
            const dStr = vnDate(dObj);
            if (await findHolidayOnDate(db, dStr, campusId)) continue;

            // Tối đa 1 buổi/ngày cho cùng 1 lớp môn để phân bổ đều trong tuần
            const hasSameClassDay = await db
              .prepare("SELECT 1 FROM sessions WHERE subject_class_id = ? AND substr(scheduled_start_at, 1, 10) = ? AND session_status <> 'CANCELLED' AND schedule_state <> 'UNSCHEDULED'")
              .get(cls.id, dStr);
            if (hasSameClassDay) continue;

            for (const sh of shifts) {
              const candidateRooms = rooms.filter((r) => r.room_type === (cls.required_room_type || 'THEORY_ROOM'));
              const roomPool = candidateRooms.length ? candidateRooms : rooms;
              for (const rm of roomPool) {
                const conflicts = await evaluateCandidateConstraints(db, {
                  exclude_session_id: task.existing_id,
                  subject_class_id: cls.id,
                  date: dStr,
                  start_time: sh.start_time,
                  end_time: sh.end_time,
                  campus_id: campusId,
                  classroom_id: rm.id,
                  instructor_id: primaryStaff?.id || null,
                  delivery_mode: cls.delivery_mode,
                });
                if (conflicts.length === 0) {
                  if (task.existing_id) {
                    await db.prepare(
                      `UPDATE sessions SET scheduled_start_at = ?, scheduled_end_at = ?, campus_id = ?, classroom_id = ?,
                         room_or_link = ?, shift_code = ?, schedule_state = 'DRAFT',
                         scheduled_instructor_id = COALESCE(?, scheduled_instructor_id),
                         scheduled_instructor_name = COALESCE(?, scheduled_instructor_name),
                         actual_instructor_id = COALESCE(?, actual_instructor_id),
                         actual_instructor_name = COALESCE(?, actual_instructor_name)
                       WHERE session_id = ?`
                    ).run(
                      vnDateTime(dStr, sh.start_time),
                      vnDateTime(dStr, sh.end_time),
                      campusId,
                      rm.id,
                      rm.name,
                      sh.code,
                      primaryStaff?.id || null,
                      primaryStaff?.full_name || null,
                      primaryStaff?.id || null,
                      primaryStaff?.full_name || null,
                      task.existing_id
                    );
                    placedSessions.push({ session_id: task.existing_id, class_code: cls.code, date: dStr, shift: sh.code, room: rm.code });
                  } else {
                    const sesId = `ses_${crypto.randomBytes(5).toString('hex')}`;
                    await insertClassSession(db, {
                      session_id: sesId,
                      subject_class_id: cls.id,
                      subject_class_code: cls.code,
                      subject_title: cls.title,
                      session_title: task.title,
                      scheduled_start_at: vnDateTime(dStr, sh.start_time),
                      scheduled_end_at: vnDateTime(dStr, sh.end_time),
                      instructor_id: primaryStaff?.id || '',
                      instructor_name: primaryStaff?.full_name || '',
                      room_or_link: rm.name,
                      delivery_mode: cls.delivery_mode || 'OFFLINE',
                      teaching_content: null,
                      created_by: user.id,
                    });
                    await db.prepare(
                      `UPDATE sessions SET campus_id = ?, classroom_id = ?, shift_code = ?, schedule_state = 'DRAFT',
                         planned_periods = ?, actual_instructor_id = ?, actual_instructor_name = ?
                       WHERE session_id = ?`
                    ).run(campusId, rm.id, sh.code, task.periods, primaryStaff?.id || null, primaryStaff?.full_name || '', sesId);
                    await linkValidSessionLessons(db, sesId, task.lesson_ids);
                    placedSessions.push({ session_id: sesId, class_code: cls.code, date: dStr, shift: sh.code, room: rm.code });
                  }
                  cursorMs = t + 86400000;
                  scheduled = true;
                  break;
                }
              }
              if (scheduled) break;
            }
          }
          if (!scheduled) {
            unplacedItems.push({ class_id: cls.id, class_code: cls.code, title: task.title });
          }
        }
      }
    });

    appCache.invalidatePrefix(db, 'facilities');
    return {
      draft_placed_count: placedSessions.length,
      placed_sessions: placedSessions,
      unplaced_items: unplacedItems,
      audit: await buildTimetableAuditReport(db, classes.map((c) => c.id)),
    };
  });

  // =========================================================================
  // 6. PHƯƠNG PHÁP 4: SAO CHÉP LỊCH TUẦN / SAO CHÉP TỪ LỚP KHÁC
  // =========================================================================

  route('POST', '/timetable/copy', async ({ db, user, body }) => {
    requireSchedulerAccess(user);
    const mode = oneOf(body, 'mode', ['COPY_WEEK', 'COPY_FROM_CLASS'], { required: true, label: 'chế độ sao chép' });

    if (mode === 'COPY_WEEK') {
      const classId = text({ class_id: body.subject_class_id || body.class_id }, 'class_id', { required: true, max: 64, label: 'lớp môn học' });
      const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
      if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp học.');
      requireSchedulerAccess(user, cls.department_id);
      const sourceWeekStart = dateField(body, 'source_week_start', { required: true, label: 'tuần nguồn' });
      const weeksForward = intField(body, 'weeks_count', { min: 1, max: 16, label: 'số tuần sao chép' }) || 1;
      const srcEnd = vnDate(new Date(Date.parse(`${sourceWeekStart}T12:00:00+07:00`) + 6 * 86400000));

      const srcSessions = await db
        .prepare(
          `SELECT * FROM sessions
           WHERE subject_class_id = ? AND session_status <> 'CANCELLED'
             AND substr(scheduled_start_at, 1, 10) >= ? AND substr(scheduled_start_at, 1, 10) <= ?
           ORDER BY scheduled_start_at`
        )
        .all(cls.id, sourceWeekStart, srcEnd);
      if (!srcSessions.length) fail(422, 'SOURCE_WEEK_EMPTY', 'Tuần nguồn chưa có buổi học nào để sao chép.');

      const copied = [];
      const skipped = [];
      await tx(db, async () => {
        for (let w = 1; w <= weeksForward; w++) {
          for (const s of srcSessions) {
            const targetDate = vnDate(new Date(Date.parse(`${extractDate(s.scheduled_start_at)}T12:00:00+07:00`) + w * 7 * 86400000));
            const sTime = extractTime(s.scheduled_start_at);
            const eTime = extractTime(s.scheduled_end_at);
            const conflicts = await evaluateCandidateConstraints(db, {
              subject_class_id: cls.id,
              date: targetDate,
              start_time: sTime,
              end_time: eTime,
              campus_id: s.campus_id,
              classroom_id: s.classroom_id,
              instructor_id: s.actual_instructor_id || s.scheduled_instructor_id,
              delivery_mode: s.delivery_mode,
            });
            if (conflicts.length > 0) {
              skipped.push({ date: targetDate, conflicts });
              continue;
            }
            const newId = `ses_${crypto.randomBytes(5).toString('hex')}`;
            await insertClassSession(db, {
              session_id: newId,
              subject_class_id: cls.id,
              subject_class_code: cls.code,
              subject_title: cls.title,
              session_title: `${s.session_title} (Tuần +${w})`,
              scheduled_start_at: vnDateTime(targetDate, sTime),
              scheduled_end_at: vnDateTime(targetDate, eTime),
              instructor_id: s.scheduled_instructor_id || '',
              instructor_name: s.scheduled_instructor_name || '',
              room_or_link: s.room_or_link || '',
              delivery_mode: s.delivery_mode || 'OFFLINE',
              teaching_content: s.teaching_content || null,
              created_by: user.id,
            });
            await db.prepare(
              `UPDATE sessions SET campus_id = ?, classroom_id = ?, shift_code = ?, schedule_state = 'DRAFT',
                 planned_periods = ?, actual_instructor_id = ?, actual_instructor_name = ?
               WHERE session_id = ?`
            ).run(s.campus_id, s.classroom_id, s.shift_code, s.planned_periods || 2, s.actual_instructor_id, s.actual_instructor_name, newId);
            copied.push(newId);
          }
        }
      });
      appCache.invalidatePrefix(db, 'facilities');
      return { copied_count: copied.length, skipped };
    }

    // COPY_FROM_CLASS: Sao chép mẫu thứ/ca từ một lớp khác cùng môn/chương trình
    const sourceClassId = text(body, 'source_class_id', { required: true, max: 64, label: 'lớp nguồn' });
    const targetClassId = text(body, 'target_class_id', { required: true, max: 64, label: 'lớp đích' });
    const targetStartDate = dateField(body, 'target_start_date', { required: true, label: 'ngày bắt đầu lớp đích' });
    const dstCls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(targetClassId);
    if (!dstCls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp đích.');
    requireSchedulerAccess(user, dstCls.department_id);

    const srcSessions = await db
      .prepare("SELECT * FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED' ORDER BY scheduled_start_at")
      .all(sourceClassId);
    if (!srcSessions.length) fail(422, 'SOURCE_CLASS_EMPTY', 'Lớp nguồn chưa có thời khóa biểu.');

    const baseDateMs = Date.parse(`${extractDate(srcSessions[0].scheduled_start_at)}T12:00:00+07:00`);
    const dstStartMs = Date.parse(`${targetStartDate}T12:00:00+07:00`);
    const offsetDays = Math.round((dstStartMs - baseDateMs) / 86400000);
    const primaryStaff = await db
      .prepare("SELECT u.id, u.full_name FROM teaching_staff_assignments t JOIN users u ON u.id = t.user_id WHERE t.subject_class_id = ? AND t.staff_role = 'PRIMARY_INSTRUCTOR' AND t.is_active = 1 LIMIT 1")
      .get(dstCls.id);

    const copied = [];
    const skipped = [];
    await tx(db, async () => {
      for (const [idx, s] of (srcSessions).entries()) {
        const dStr = vnDate(new Date(Date.parse(`${extractDate(s.scheduled_start_at)}T12:00:00+07:00`) + offsetDays * 86400000));
        const sTime = extractTime(s.scheduled_start_at);
        const eTime = extractTime(s.scheduled_end_at);
        const conflicts = await evaluateCandidateConstraints(db, {
          subject_class_id: dstCls.id,
          date: dStr,
          start_time: sTime,
          end_time: eTime,
          campus_id: s.campus_id,
          classroom_id: body.classroom_id || s.classroom_id,
          instructor_id: primaryStaff?.id || null,
          delivery_mode: dstCls.delivery_mode,
        });
        if (conflicts.length > 0) {
          skipped.push({ date: dStr, conflicts });
          continue;
        }
        const newId = `ses_${crypto.randomBytes(5).toString('hex')}`;
        await insertClassSession(db, {
          session_id: newId,
          subject_class_id: dstCls.id,
          subject_class_code: dstCls.code,
          subject_title: dstCls.title,
          session_title: s.session_title || `Buổi ${idx + 1}`,
          scheduled_start_at: vnDateTime(dStr, sTime),
          scheduled_end_at: vnDateTime(dStr, eTime),
          instructor_id: primaryStaff?.id || '',
          instructor_name: primaryStaff?.full_name || '',
          room_or_link: s.room_or_link || '',
          delivery_mode: dstCls.delivery_mode || s.delivery_mode,
          teaching_content: s.teaching_content,
          created_by: user.id,
        });
        await db.prepare(
          `UPDATE sessions SET campus_id = ?, classroom_id = ?, shift_code = ?, schedule_state = 'DRAFT',
             planned_periods = ?, actual_instructor_id = ?, actual_instructor_name = ?
           WHERE session_id = ?`
        ).run(s.campus_id, body.classroom_id || s.classroom_id, s.shift_code, s.planned_periods || 2, primaryStaff?.id || null, primaryStaff?.full_name || '', newId);
        copied.push(newId);
      }
    });

    appCache.invalidatePrefix(db, 'facilities');
    return { copied_count: copied.length, skipped };
  });

  // =========================================================================
  // 7. KIỂM TRA XUNG ĐỘT & ĐỦ GIỜ, CÔNG BỐ TKB & ĐIỀU CHỈNH TRONG QUÁ TRÌNH HỌC
  // =========================================================================

  async function resolveScopedTimetableClassIds(db, user, { classId = '', cohortId = '', allScoped = false } = {}) {
    if (classId) {
      const c = await db.prepare('SELECT id, department_id FROM subject_classes WHERE id = ?').get(classId);
      if (c) requireSchedulerAccess(user, c.department_id);
      return [classId];
    }
    const depts = !isAdmin(user) ? userDepartmentIds(user) : [];
    if (!isAdmin(user) && !depts.length) return [];
    const deptClause = !isAdmin(user) ? ` AND department_id IN (${depts.map(() => '?').join(',')})` : '';
    if (cohortId) {
      return (
        await db
          .prepare(`SELECT id FROM subject_classes WHERE cohort_id = ? AND status NOT IN ('CANCELLED','ARCHIVED')${deptClause} ORDER BY code`)
          .all(cohortId, ...depts)
      ).map((r) => r.id);
    }
    if (allScoped) {
      return (
        await db
          .prepare(
            `SELECT id FROM subject_classes
             WHERE (status = 'ACTIVE' OR (status = 'DRAFT' AND EXISTS (SELECT 1 FROM sessions s WHERE s.subject_class_id = subject_classes.id AND s.session_status <> 'CANCELLED')))${deptClause}
             ORDER BY updated_at DESC LIMIT 30`
          )
          .all(...depts)
      ).map((r) => r.id);
    }
    return [];
  }

  route('GET', '/timetable/audit', async ({ db, user, url }) => {
    requireSchedulerAccess(user);
    const cohortId = url.searchParams.get('cohort_id') || '';
    const classId = url.searchParams.get('class_id') || '';
    const classIds = await resolveScopedTimetableClassIds(db, user, {
      classId,
      cohortId,
      allScoped: !classId && !cohortId,
    });
    return await buildTimetableAuditReport(db, classIds);
  });

  route('POST', '/timetable/publish', async ({ db, user, body }) => {
    requireSchedulerAccess(user);
    let classIds = Array.isArray(body.class_ids) ? body.class_ids.filter(Boolean) : [];
    if (!classIds.length && body.cohort_id) {
      classIds = await resolveScopedTimetableClassIds(db, user, { cohortId: body.cohort_id });
    } else if (!classIds.length && body.all_scoped) {
      classIds = await resolveScopedTimetableClassIds(db, user, { allScoped: true });
    }
    if (!classIds.length) fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn lớp học hoặc khóa học cần công bố lịch.');
    for (const cid of classIds) {
      const c = await db.prepare('SELECT id, department_id FROM subject_classes WHERE id = ?').get(cid);
      if (c) requireSchedulerAccess(user, c.department_id);
    }

    const audit = await buildTimetableAuditReport(db, classIds);
    if (audit.total_conflicts > 0 && !body.allow_with_warnings) {
      fail(422, 'TIMETABLE_HAS_CONFLICTS', `Còn ${audit.total_conflicts} xung đột thời khóa biểu cần xử lý trước khi công bố.`, { audit });
    }

    const now = nowIso();
    let publishedSessions = 0;
    let resolvedAssignments = 0;
    let notificationsSent = 0;

    await tx(db, async () => {
      for (const cid of classIds) {
        const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(cid);
        if (!cls) continue;
        const r = await db.prepare(
          "UPDATE sessions SET schedule_state = 'PUBLISHED' WHERE subject_class_id = ? AND schedule_state = 'DRAFT' AND session_status <> 'CANCELLED'"
        ).run(cid);
        publishedSessions += Number(r.changes || 0);

        // Quy hạn nộp tương đối của bài tập ra ngày cụ thể khi thời khóa biểu được công bố (1.3.1.5)
        resolvedAssignments += await resolveRelativeAssignmentDueDates(db, cid);

        // Gửi thông báo cho giảng viên và học viên của lớp (2.1.1.4)
        const recipients = new Set();
        (await db.prepare('SELECT user_id FROM teaching_staff_assignments WHERE subject_class_id = ? AND is_active = 1')
          .all(cid)).forEach((x) => recipients.add(x.user_id));
        (await db.prepare("SELECT student_id FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'")
          .all(cid)).forEach((x) => recipients.add(x.student_id));

        for (const uid of recipients) {
          await db.prepare(
            `INSERT INTO teaching_notifications (id, user_id, notification_type, title, body, link_url, is_read, created_at)
             VALUES (?, ?, 'TIMETABLE_PUBLISHED', ?, ?, ?, 0, ?)`
          ).run(
            crypto.randomUUID(),
            uid,
            `Đã công bố Thời khóa biểu lớp ${cls.code}`,
            `Lịch học chính thức của lớp "${cls.title}" đã được công bố. Vui lòng kiểm tra lịch và hạn nộp bài tập.`,
            '/learn/schedule',
            now
          );
          notificationsSent++;
        }
      }
    });

    appCache.invalidatePrefix(db, 'facilities');
    return {
      published_sessions: publishedSessions,
      assignments_due_resolved: resolvedAssignments,
      notifications_sent: notificationsSent,
      audit,
    };
  });

  // 2.1.1.5 Điều chỉnh trong quá trình học: Dời buổi, Báo nghỉ, Dạy bù, Đổi GV dạy thay / Đổi phòng
  route('POST', '/timetable/sessions/:id/adjust', async ({ db, user, body, params }) => {
    requireSchedulerAccess(user);
    const ses = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(params.id);
    if (!ses) fail(404, 'SESSION_NOT_FOUND', 'Không tìm thấy buổi học.');
    const sesCls = await db.prepare('SELECT department_id, tenant_id FROM subject_classes WHERE id = ?').get(ses.subject_class_id);
    if (sesCls) requireSchedulerAccess(user, sesCls.department_id);
    if (ses.timesheet_locked_id) {
      fail(409, 'SESSION_TIMESHEET_LOCKED', 'Buổi học đã chốt công chuyển Tài chính, không thể chỉnh sửa.');
    }

    const action = oneOf(body, 'action', ['RESCHEDULE', 'CANCEL_AND_MAKEUP', 'CHANGE_STAFF_OR_ROOM'], {
      required: true,
      label: 'loại điều chỉnh',
    });
    const reason = text(body, 'reason', { required: true, min: 3, max: 500, label: 'lý do điều chỉnh' });
    const now = nowIso();

    if (action === 'CHANGE_STAFF_OR_ROOM') {
      const nextCampusId = await resolveDefaultCampusId(db, body.campus_id || ses.campus_id, sesCls?.tenant_id || userTenantId(user), user);
      const nextRoomId = body.classroom_id !== undefined ? body.classroom_id : ses.classroom_id;
      const nextInstrId = body.substitute_instructor_id || ses.actual_instructor_id || ses.scheduled_instructor_id;
      const isSub = Boolean(body.substitute_instructor_id && body.substitute_instructor_id !== ses.scheduled_instructor_id);

      const conflicts = await evaluateCandidateConstraints(db, {
        exclude_session_id: ses.session_id,
        subject_class_id: ses.subject_class_id,
        scheduled_start_at: ses.scheduled_start_at,
        scheduled_end_at: ses.scheduled_end_at,
        campus_id: nextCampusId,
        classroom_id: nextRoomId,
        instructor_id: nextInstrId,
        delivery_mode: ses.delivery_mode,
        allow_substitute: true,
      });
      if (conflicts.length > 0) {
        fail(422, 'SCHEDULE_CONFLICT', conflicts.map((c) => c.message).join(' | '), { conflicts });
      }

      const rm = nextRoomId ? await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(nextRoomId) : null;
      const gv = nextInstrId ? await db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(nextInstrId) : null;

      await db.prepare(
        `UPDATE sessions SET
           campus_id = ?,
           classroom_id = ?,
           room_or_link = COALESCE(?, room_or_link),
           actual_instructor_id = ?,
           actual_instructor_name = ?,
           is_substitute_teaching = ?,
           substitute_reason = ?
         WHERE session_id = ?`
      ).run(nextCampusId, nextRoomId, rm?.name || null, gv?.id || null, gv?.full_name || '', isSub ? 1 : 0, isSub ? reason : null, ses.session_id);

      appCache.invalidatePrefix(db, 'facilities');
      return { updated_session_id: ses.session_id, is_substitute: isSub };
    }

    if (action === 'RESCHEDULE') {
      const newDate = dateField(body, 'new_date', { required: true, label: 'ngày học mới' });
      const newStart = timeField(body, 'new_start_time', { required: true, label: 'giờ bắt đầu mới' });
      const newEnd = timeField(body, 'new_end_time', { required: true, label: 'giờ kết thúc mới' });
      const nextRoomId = body.classroom_id || ses.classroom_id;
      const nextCampusId = await resolveDefaultCampusId(db, body.campus_id || ses.campus_id, sesCls?.tenant_id || userTenantId(user), user);

      const conflicts = await evaluateCandidateConstraints(db, {
        exclude_session_id: ses.session_id,
        subject_class_id: ses.subject_class_id,
        date: newDate,
        start_time: newStart,
        end_time: newEnd,
        campus_id: nextCampusId,
        classroom_id: nextRoomId,
        instructor_id: ses.actual_instructor_id || ses.scheduled_instructor_id,
        delivery_mode: ses.delivery_mode,
        allow_substitute: Boolean(ses.is_substitute_teaching),
      });
      if (conflicts.length > 0) {
        fail(422, 'SCHEDULE_CONFLICT', conflicts.map((c) => c.message).join(' | '), { conflicts });
      }

      const rm = nextRoomId ? await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(nextRoomId) : null;
      await db.prepare(
        `UPDATE sessions SET scheduled_start_at = ?, scheduled_end_at = ?, campus_id = ?, classroom_id = ?, room_or_link = COALESCE(?, room_or_link)
         WHERE session_id = ?`
      ).run(vnDateTime(newDate, newStart), vnDateTime(newDate, newEnd), nextCampusId, nextRoomId, rm?.name || null, ses.session_id);
      await resolveRelativeAssignmentDueDates(db, ses.subject_class_id);
      appCache.invalidatePrefix(db, 'facilities');
      return { updated_session_id: ses.session_id, new_date: newDate };
    }

    // CANCEL_AND_MAKEUP: Đánh dấu buổi hiện tại nghỉ (CANCELLED) và tùy chọn tạo ngay buổi dạy bù (MAKEUP)
    let makeupId = null;
    await tx(db, async () => {
      await db.prepare("UPDATE sessions SET session_status = 'CANCELLED', cancel_reason = ? WHERE session_id = ?")
        .run(reason, ses.session_id);

      if (body.makeup_date) {
        const mDate = dateField(body, 'makeup_date', { required: true, label: 'ngày dạy bù' });
        const mStart = timeField(body, 'makeup_start_time', { label: 'giờ bắt đầu bù' }) || extractTime(ses.scheduled_start_at);
        const mEnd = timeField(body, 'makeup_end_time', { label: 'giờ kết thúc bù' }) || extractTime(ses.scheduled_end_at);
        const mCampus = await resolveDefaultCampusId(db, body.campus_id || ses.campus_id, sesCls?.tenant_id || userTenantId(user), user);
        const mRoomId = body.classroom_id || ses.classroom_id;
        const mInstrId = body.substitute_instructor_id || ses.actual_instructor_id || ses.scheduled_instructor_id;

        const conflicts = await evaluateCandidateConstraints(db, {
          subject_class_id: ses.subject_class_id,
          date: mDate,
          start_time: mStart,
          end_time: mEnd,
          campus_id: mCampus,
          classroom_id: mRoomId,
          instructor_id: mInstrId,
          delivery_mode: ses.delivery_mode,
          allow_substitute: true,
        });
        if (conflicts.length > 0) {
          fail(422, 'MAKEUP_SCHEDULE_CONFLICT', conflicts.map((c) => c.message).join(' | '), { conflicts });
        }

        const rm = mRoomId ? await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(mRoomId) : null;
        const gv = mInstrId ? await db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(mInstrId) : null;
        makeupId = `ses_${crypto.randomBytes(5).toString('hex')}`;

        await insertClassSession(db, {
          session_id: makeupId,
          subject_class_id: ses.subject_class_id,
          subject_class_code: ses.subject_class_code,
          subject_title: ses.subject_title,
          session_title: `[Dạy bù] ${ses.session_title}`,
          scheduled_start_at: vnDateTime(mDate, mStart),
          scheduled_end_at: vnDateTime(mDate, mEnd),
          instructor_id: ses.scheduled_instructor_id || '',
          instructor_name: ses.scheduled_instructor_name || '',
          room_or_link: rm?.name || ses.room_or_link || '',
          delivery_mode: ses.delivery_mode || 'OFFLINE',
          teaching_content: ses.teaching_content,
          created_by: user.id,
        });

        await db.prepare(
          `UPDATE sessions SET
             campus_id = ?, classroom_id = ?, schedule_state = ?, planned_periods = ?,
             session_kind = 'MAKEUP', rescheduled_from_session_id = ?,
             actual_instructor_id = ?, actual_instructor_name = ?,
             is_substitute_teaching = ?, hour_category = ?
           WHERE session_id = ?`
        ).run(
          mCampus,
          mRoomId,
          ses.schedule_state || 'PUBLISHED',
          ses.planned_periods || 2,
          ses.session_id,
          gv?.id || null,
          gv?.full_name || '',
          mInstrId && mInstrId !== ses.scheduled_instructor_id ? 1 : 0,
          ses.hour_category || 'THEORY',
          makeupId
        );

        const linkedLessons = await db.prepare('SELECT * FROM session_lessons WHERE session_id = ?').all(ses.session_id);
        await linkValidSessionLessons(db, makeupId, linkedLessons);
        await resolveRelativeAssignmentDueDates(db, ses.subject_class_id);
      }
    });

    appCache.invalidatePrefix(db, 'facilities');
    return { cancelled_session_id: ses.session_id, makeup_session_id: makeupId, created_at: now };
  });
}
