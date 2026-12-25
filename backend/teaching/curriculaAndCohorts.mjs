/**
 * LMSPLUS Master LMS — Tầng 1 (Khung chương trình) & Tầng 2 (Khóa học / Lớp khóa học) + Đồng bộ Học viên (LINKED).
 *
 * Nguyên tắc kiến trúc:
 *  - Tách biệt 3 tầng: Khung chương trình (curricula) -> Lớp khóa học (program_cohorts) -> Lớp môn học (subject_classes).
 *  - Tổng học viên trong Lớp khóa học đếm DISTINCT student_id, không cộng dồn từ nhiều lớp môn học.
 *  - Đồng bộ danh sách học viên theo nguồn COHORT_SYNCED, không ghi đè/xóa học viên học bù/học lại (MAKEUP, RETAKE, SUPPLEMENTAL).
 */

import crypto from 'node:crypto';
import { appCache } from '../common/cache.mjs';
import { hashPasswordScrypt, isProductionRuntime, validatePasswordStrength } from '../common/security.mjs';
import {
  fail, pageParams, nowIso, text, intField, oneOf, dateField, tx, publicUser, compareVietnameseName,
  mapAsync,
} from './http.mjs';
import {
  DEFAULT_TENANT_ID, isAdmin, isStaff, isHeadOfDepartment, isInstructor, isStudent,
  assertDepartmentScope, hasRbacPermission, requireRbacPermission, sameDept, sameTenant, safeJson, userDepartmentIds, userTenantId,
} from './scope.mjs';
import { getAttendancePolicy, rateFromCounts } from './attendance.mjs';
import { buildPloCloCoverageReport } from './outcomesService.mjs';
import {
  assertCurriculumEditable,
  getEffectiveCurriculumLifecycle,
  getPinnedCurriculumSnapshot,
  initializeOrGenerateCohortClasses,
  inspectLegacyVersioning,
  backfillLegacyVersioning,
  requireApprovePermission,
} from './curriculumLifecycleService.mjs';

const CURR_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/;

function requireAdminOrStaff(user, deptId = null, permKey = null) {
  if (permKey) {
    requireRbacPermission(user, permKey, isAdmin(user) || isStaff(user), {
      code: 'PROGRAM_MANAGE_FORBIDDEN',
      message: permKey === 'cohorts.manage'
        ? 'Tài khoản của bạn chưa được cấp quyền quản lý Lớp khóa học.'
        : 'Tài khoản của bạn chưa được cấp quyền quản lý Khung chương trình.',
    });
  }
  if (isAdmin(user)) return;
  if (isStaff(user) || permKey) {
    assertDepartmentScope(user, deptId, 'Bạn không có quyền thao tác ngoài đơn vị phụ trách.');
    return;
  }
  fail(403, 'PROGRAM_MANAGE_FORBIDDEN', 'Chỉ Giáo vụ hoặc Quản trị viên mới có quyền quản lý Khung chương trình và Lớp khóa học.');
}

function canViewPrograms(user) {
  return isAdmin(user) || isStaff(user) || isHeadOfDepartment(user) || isInstructor(user);
}

function canManageCohort(user, deptId = null) {
  if (isAdmin(user)) return true;
  if (!hasRbacPermission(user, 'cohorts.manage', isStaff(user))) return false;
  return sameDept(user, deptId);
}

async function logCurriculumAudit(db, curriculumId, actionType, payload, user) {
  await db.prepare(
    `INSERT INTO curriculum_audit_logs (id, curriculum_id, action_type, payload_json, actor_id, actor_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), curriculumId, actionType, JSON.stringify(payload || {}), user?.id || null, user?.full_name || 'Hệ thống', nowIso());
}

async function logCohortAudit(db, cohortId, actionType, targetStudentId, payload, user) {
  await db.prepare(
    `INSERT INTO cohort_audit_logs (id, cohort_id, action_type, target_student_id, payload_json, actor_id, actor_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), cohortId, actionType, targetStudentId || null, JSON.stringify(payload || {}), user?.id || null, user?.full_name || 'Hệ thống', nowIso());
}

async function syncSingleClassWithCohortSet(db, cls, activeCohortStudents, activeSet, actorUser = null, { reactivateDropped = true } = {}) {
  const existingRows = await db
    .prepare('SELECT id, student_id, enrollment_source, status FROM class_enrollments WHERE subject_class_id = ?')
    .all(cls.id);
  const byStudent = new Map(existingRows.map((r) => [r.student_id, r]));
  const now = nowIso();
  let insertedCount = 0;
  let reactivatedCount = 0;
  let droppedCount = 0;

  for (const sid of activeCohortStudents) {
    const existing = byStudent.get(sid);
    if (!existing) {
      await db.prepare(
        `INSERT INTO class_enrollments (id, subject_class_id, student_id, enrollment_source, status, enrolled_at, updated_by)
         VALUES (?, ?, ?, 'COHORT_SYNCED', 'ACTIVE', ?, ?)`
      ).run(crypto.randomUUID(), cls.id, sid, now, actorUser?.id || null);
      insertedCount++;
    } else if (reactivateDropped && existing.status === 'DROPPED' && existing.enrollment_source === 'COHORT_SYNCED') {
      await db.prepare(
        `UPDATE class_enrollments SET status = 'ACTIVE', dropped_at = NULL, updated_by = ? WHERE id = ?`
      ).run(actorUser?.id || null, existing.id);
      reactivatedCount++;
    }
  }

  for (const row of existingRows) {
    if (row.status === 'ACTIVE' && row.enrollment_source === 'COHORT_SYNCED' && !activeSet.has(row.student_id)) {
      await db.prepare(
        `UPDATE class_enrollments SET status = 'DROPPED', dropped_at = ?, updated_by = ? WHERE id = ?`
      ).run(now, actorUser?.id || null, row.id);
      droppedCount++;
    }
  }

  const activeCount = (await db
    .prepare(`SELECT COUNT(*) n FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'`)
    .get(cls.id)).n;
  if (insertedCount || reactivatedCount || droppedCount || Number(cls.student_count || 0) !== activeCount) {
    await db.prepare('UPDATE subject_classes SET student_count = ?, updated_at = ? WHERE id = ?').run(activeCount, now, cls.id);
  }

  return { added: insertedCount, reactivated: reactivatedCount, dropped: droppedCount };
}

/**
 * Dùng chung và tự động cập nhật danh sách học viên từ Lớp khóa học sang các Lớp môn học liên kết.
 * Bảo toàn học viên có enrollment_source IN ('MAKEUP','RETAKE','SUPPLEMENTAL','ACADEMIC_ASSIGNED').
 */
export async function syncCohortRosterToClasses(db, cohortId, actorUser = null, specificClassIds = null) {
  const activeCohortStudents = (await db
    .prepare(`SELECT student_id FROM cohort_enrollments WHERE cohort_id = ? AND status = 'ACTIVE'`)
    .all(cohortId))
    .map((r) => r.student_id);
  const activeSet = new Set(activeCohortStudents);

  let classes = await db
    .prepare(`SELECT * FROM subject_classes WHERE cohort_id = ? AND status NOT IN ('ARCHIVED','CANCELLED')`)
    .all(cohortId);
  if (Array.isArray(specificClassIds) && specificClassIds.length > 0) {
    const allow = new Set(specificClassIds);
    classes = classes.filter((c) => allow.has(c.id));
  }

  let insertedCount = 0;
  let reactivatedCount = 0;
  let droppedCount = 0;

  for (const cls of classes) {
    const res = await syncSingleClassWithCohortSet(db, cls, activeCohortStudents, activeSet, actorUser, {
      reactivateDropped: true,
    });
    insertedCount += res.added;
    reactivatedCount += res.reactivated;
    droppedCount += res.dropped;
  }

  return { classes_synced: classes.length, added: insertedCount, reactivated: reactivatedCount, dropped: droppedCount };
}

/**
 * Đảm bảo một Lớp môn học thuộc Lớp khóa học luôn dùng chung danh sách học viên hiện hành của khóa khi đọc dữ liệu.
 * Không tự bật lại các trường hợp đã chủ động miễn/rút riêng tại lớp môn học đó.
 */
export async function ensureClassCohortRosterShared(db, cls, actorUser = null) {
  if (!cls?.cohort_id || ['ARCHIVED', 'CANCELLED'].includes(cls.status)) return false;
  const activeCohortStudents = (await db
    .prepare(`SELECT student_id FROM cohort_enrollments WHERE cohort_id = ? AND status = 'ACTIVE'`)
    .all(cls.cohort_id))
    .map((r) => r.student_id);
  const res = await syncSingleClassWithCohortSet(
    db,
    cls,
    activeCohortStudents,
    new Set(activeCohortStudents),
    actorUser,
    { reactivateDropped: false }
  );
  return Boolean(res.added || res.dropped);
}

async function curriculumDto(db, row) {
  const subjectsCount = (await db.prepare('SELECT COUNT(*) n FROM curriculum_subjects WHERE curriculum_id = ?').get(row.id)).n;
  const cohortsCount = (await db.prepare("SELECT COUNT(*) n FROM program_cohorts WHERE curriculum_id = ? AND status <> 'ARCHIVED'").get(row.id)).n;
  const feeAgg = await db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(CASE WHEN is_mandatory = 1 THEN amount ELSE 0 END), 0) AS mandatory_sum
         FROM curriculum_service_fees
        WHERE curriculum_id = ?`
    )
    .get(row.id);
  const effLifecycle = getEffectiveCurriculumLifecycle(row);
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description || '',
    version: row.version || '1.0',
    effective_date: row.effective_date || null,
    department_id: row.department_id || null,
    status: row.status,
    lifecycle_status: effLifecycle,
    is_editable: effLifecycle === 'DRAFT',
    published_version_id: row.published_version_id || null,
    draft_source_version_id: row.draft_source_version_id || null,
    program_type: row.program_type || 'INSTRUCTOR_LED',
    delivery_mode: row.delivery_mode || 'HYBRID',
    standard_duration_text: row.standard_duration_text || '',
    final_tuition_fee: Number(row.final_tuition_fee || 0),
    service_fees_count: Number(feeAgg?.cnt || 0),
    service_fees_total: Number(feeAgg?.mandatory_sum || 0),
    subjects_count: subjectsCount,
    cohorts_count: cohortsCount,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function todayVnIso() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}

async function inspectCohortDeletability(db, cohortId) {
  const totalEnrollments = Number(
    (await db.prepare('SELECT COUNT(*) n FROM cohort_enrollments WHERE cohort_id = ?').get(cohortId))?.n || 0
  );
  const linkedClasses = await db.prepare('SELECT id, status FROM subject_classes WHERE cohort_id = ?').all(cohortId);
  if (totalEnrollments > 0) {
    return {
      canDelete: false,
      totalEnrollments,
      linkedClasses,
      reason: `Không thể xóa khóa học đã có ${totalEnrollments} lượt ghi danh học viên. Hãy chuyển sang Lưu trữ thay vì xóa.`,
    };
  }
  for (const sc of linkedClasses) {
    if (sc.status && !['DRAFT', 'CANCELLED', 'ARCHIVED'].includes(sc.status)) {
      return {
        canDelete: false,
        totalEnrollments,
        linkedClasses,
        reason: `Không thể xóa khóa học vì lớp môn học đã được mở (${sc.status}). Hãy chuyển sang Lưu trữ thay vì xóa.`,
      };
    }
    const clsEnroll = Number((await db.prepare('SELECT COUNT(*) n FROM class_enrollments WHERE subject_class_id = ?').get(sc.id))?.n || 0);
    const clsSess = Number((await db.prepare("SELECT COUNT(*) n FROM sessions WHERE subject_class_id = ? AND session_status <> 'CANCELLED' AND COALESCE(schedule_state, 'PUBLISHED') <> 'UNSCHEDULED'").get(sc.id))?.n || 0);
    const clsExams = Number((await db.prepare("SELECT COUNT(*) n FROM class_exams WHERE subject_class_id = ? AND (source_template_id IS NULL OR status <> 'DRAFT')").get(sc.id))?.n || 0);
    const clsAssigns = Number((await db.prepare("SELECT COUNT(*) n FROM class_assignments WHERE subject_class_id = ? AND (assignment_bank_item_id IS NULL OR status <> 'DRAFT')").get(sc.id))?.n || 0);
    if (clsEnroll > 0 || clsSess > 0 || clsExams > 0 || clsAssigns > 0) {
      return {
        canDelete: false,
        totalEnrollments,
        linkedClasses,
        reason: 'Không thể xóa khóa học đã có học viên, buổi học hoặc bài kiểm tra/bài tập đang vận hành trên lớp môn.',
      };
    }
  }
  return { canDelete: true, totalEnrollments, linkedClasses, reason: '' };
}

async function cohortSummaryDto(db, row) {
  const curr = await db.prepare('SELECT id, code, title, version, lifecycle_status FROM curricula WHERE id = ?').get(row.curriculum_id);
  const pinnedVer = row.curriculum_version_id
    ? await db.prepare('SELECT id, version_number, version_label, status, published_at FROM curriculum_versions WHERE id = ?').get(row.curriculum_version_id)
    : null;
  const activeStudents = (await db
    .prepare("SELECT COUNT(DISTINCT student_id) n FROM cohort_enrollments WHERE cohort_id = ? AND status = 'ACTIVE'")
    .get(row.id)).n;
  const classesCount = (await db
    .prepare("SELECT COUNT(*) n FROM subject_classes WHERE cohort_id = ? AND status NOT IN ('ARCHIVED','CANCELLED')")
    .get(row.id)).n;
  const deletability = await inspectCohortDeletability(db, row.id);
  const totalClasses = deletability.linkedClasses.length;
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    curriculum: curr || null,
    curriculum_version_id: row.curriculum_version_id || null,
    curriculum_version_number: row.curriculum_version_number || pinnedVer?.version_number || null,
    curriculum_version_label: row.curriculum_version_label || pinnedVer?.version_label || null,
    version_pin_status: row.version_pin_status || (row.curriculum_version_id ? 'PINNED' : 'LEGACY_NEEDS_REVIEW'),
    tuition_fee_snapshot: Number(row.tuition_fee_snapshot ?? 0),
    pinned_version: pinnedVer || null,
    academic_year: row.academic_year || '',
    semester: row.semester || '',
    start_date: row.start_date || null,
    end_date: row.end_date || null,
    delivery_mode: row.delivery_mode || 'HYBRID',
    location_note: row.location_note || '',
    coordinator_id: row.coordinator_id || null,
    coordinator_name: row.coordinator_name || '',
    max_students: row.max_students || null,
    department_id: row.department_id || null,
    status: row.status,
    active_students_count: activeStudents,
    subject_classes_count: classesCount,
    total_enrollments_count: deletability.totalEnrollments,
    total_classes_count: totalClasses,
    can_delete: deletability.canDelete,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function registerCurriculaAndCohortRoutes(route) {
  // =========================================================================
  // LEVEL 1: KHUNG CHƯƠNG TRÌNH (CURRICULA)
  // =========================================================================
  route('GET', '/curricula', async ({ db, user, url }) => {
    if (!canViewPrograms(user)) fail(403, 'PROGRAM_ACCESS_DENIED', 'Bạn không có quyền xem Khung chương trình.');
    const tenantId = userTenantId(user);
    const { page, size, offset } = pageParams(url, 20, 100);
    const where = [`COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`];
    const params = [tenantId];
    if (!isAdmin(user)) {
      const depts = userDepartmentIds(user);
      if (depts.length === 0) {
        where.push('1 = 0');
      } else {
        where.push(`department_id IN (${depts.map(() => '?').join(',')})`);
        params.push(...depts);
      }
    }
    const q = (url.searchParams.get('q') || '').trim();
    if (q) {
      where.push("(LOWER(code) LIKE LOWER(?) OR LOWER(title) LIKE LOWER(?))");
      params.push(`%${q}%`, `%${q}%`);
    }
    const status = url.searchParams.get('status');
    if (status && status !== 'ALL') {
      if (status === 'DRAFT') {
        where.push("(lifecycle_status = 'DRAFT' OR (lifecycle_status IS NULL AND status = 'DRAFT'))");
      } else if (status === 'PENDING_APPROVAL') {
        where.push("lifecycle_status = 'PENDING_APPROVAL'");
      } else if (status === 'PUBLISHED' || status === 'ACTIVE') {
        where.push("(lifecycle_status = 'PUBLISHED' OR (lifecycle_status IS NULL AND status = 'ACTIVE'))");
      } else if (status === 'DEPRECATED' || status === 'ARCHIVED') {
        where.push("(lifecycle_status = 'DEPRECATED' OR status = 'ARCHIVED')");
      } else {
        where.push('status = ?');
        params.push(status);
      }
    } else if (!status) {
      where.push("status <> 'ARCHIVED' AND COALESCE(lifecycle_status, 'DRAFT') <> 'DEPRECATED'");
    }
    const sortMap = {
      updated_desc: 'updated_at DESC',
      updated_asc: 'updated_at ASC',
      title_asc: 'LOWER(title) ASC, title ASC',
    };
    const order = sortMap[url.searchParams.get('sort')] || sortMap.updated_desc;
    const whereSql = where.join(' AND ');
    const total = (await db.prepare(`SELECT COUNT(*) n FROM curricula WHERE ${whereSql}`).get(...params)).n;
    const rows = await db.prepare(`SELECT * FROM curricula WHERE ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, size, offset);
    return {
      items: await mapAsync(rows, async (r) => await curriculumDto(db, r)),
      page,
      page_size: size,
      total,
      capabilities: { can_manage: isAdmin(user) || hasRbacPermission(user, 'curricula.manage', isStaff(user)) },
    };
  });

  route('POST', '/curricula', async ({ db, user, body }) => {
    const tenantId = userTenantId(user);
    let deptId = body.department_id || user.department_id || '';
    if (!deptId) {
      const defDept = await db
        .prepare(`SELECT id FROM departments WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND is_active = 1 ORDER BY CASE WHEN org_type = 'DEPARTMENT' THEN 0 ELSE 1 END, id LIMIT 1`)
        .get(tenantId);
      deptId = defDept?.id || 'khoi_5';
    }
    requireAdminOrStaff(user, deptId, 'curricula.manage');
    const code = text(body, 'code', { required: true, max: 40, label: 'mã khung chương trình' }).toUpperCase();
    if (!CURR_CODE_RE.test(code)) fail(422, 'VALIDATION_ERROR', 'Mã khung chương trình chỉ gồm chữ, số, dấu chấm, gạch ngang.');
    if (await db.prepare(`SELECT 1 FROM curricula WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND UPPER(code) = UPPER(?)`).get(tenantId, code)) {
      fail(409, 'CURRICULUM_CODE_EXISTS', `Mã khung chương trình "${code}" đã tồn tại.`);
    }
    const title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên khung chương trình' });
    const description = text(body, 'description', { max: 2000, label: 'mô tả' });
    const version = text(body, 'version', { max: 32, label: 'phiên bản' }) || '1.0';
    const effectiveDate = dateField(body, 'effective_date', { label: 'ngày hiệu lực' });
    // A new curriculum is always a draft. Publishing is only possible through
    // the explicit SUBMIT_REVIEW -> APPROVE_PUBLISH lifecycle.
    const lifecycleStatus = 'DRAFT';
    const mappedStatus = 'DRAFT';
    const id = `curr_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO curricula (id, tenant_id, code, title, description, version, effective_date, department_id, status, lifecycle_status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, tenantId, code, title, description, version, effectiveDate, deptId, mappedStatus, lifecycleStatus, user.id, now, now);
      await logCurriculumAudit(db, id, 'CURRICULUM_CREATED', { code, title, version }, user);
    });
    appCache.invalidatePrefix(db, 'departments');
    return [201, await curriculumDto(db, await db.prepare('SELECT * FROM curricula WHERE id = ?').get(id))];
  });

  // Kiểm toán & Backfill an toàn các Lớp khóa học / Lớp môn cũ thiếu snapshot phiên bản
  route('GET', '/curricula/legacy-audit', async ({ db, user }) => {
    requireApprovePermission(user, isAdmin(user) ? null : (user.department_id || null));
    return await inspectLegacyVersioning(db, user);
  });

  route('POST', '/curricula/legacy-backfill', async ({ db, user, body }) => {
    requireApprovePermission(user, isAdmin(user) ? null : (user.department_id || null));
    return await backfillLegacyVersioning(db, user, body || {});
  });

  route('GET', '/curricula/:id', async ({ db, user, params }) => {
    if (!canViewPrograms(user)) fail(403, 'PROGRAM_ACCESS_DENIED', 'Bạn không có quyền xem Khung chương trình.');
    const curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(params.id);
    if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
    if (!sameTenant(user, curr)) fail(403, 'OUT_OF_SCOPE', 'Khung chương trình thuộc trung tâm khác.');
    if (!isAdmin(user) && !sameDept(user, curr.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền xem khung chương trình ngoài đơn vị/bộ môn.');
    }
    const stages = await db
      .prepare('SELECT * FROM curriculum_stages WHERE curriculum_id = ? ORDER BY sort_order, id')
      .all(curr.id);
    const subjects = await db
      .prepare(
        `SELECT cs.*, c.code AS course_code, c.title AS course_title, c.subject AS subject_name,
                c.status AS course_status, c.instructor_name, c.department_name AS course_department_name,
                c.version_code AS course_version_code,
                st.code AS stage_code, st.title AS stage_title,
                (SELECT MAX(version_number) FROM course_versions cv WHERE cv.course_id = c.id) AS latest_version_number
         FROM curriculum_subjects cs
         JOIN courses c ON c.id = cs.course_id
         LEFT JOIN curriculum_stages st ON st.id = cs.stage_id
         WHERE cs.curriculum_id = ?
         ORDER BY cs.semester_order ASC, cs.sort_order ASC`
      )
      .all(curr.id);
    const cohorts = await mapAsync(await db
      .prepare('SELECT * FROM program_cohorts WHERE curriculum_id = ? ORDER BY created_at DESC')
      .all(curr.id), async (c) => await cohortSummaryDto(db, c));
    const logs = (await db
      .prepare('SELECT * FROM curriculum_audit_logs WHERE curriculum_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(curr.id))
      .map((l) => ({ ...l, payload: safeJson(l.payload_json, {}) }));

    return {
      ...await curriculumDto(db, curr),
      stages: stages.map((st) => ({
        id: st.id,
        curriculum_id: st.curriculum_id,
        code: st.code,
        title: st.title,
        stage_type: st.stage_type,
        sort_order: Number(st.sort_order || 0),
        subjects_count: subjects.filter((s) => s.stage_id === st.id).length,
        total_periods: subjects.filter((s) => s.stage_id === st.id).reduce((sum, s) => sum + Number(s.planned_periods || 0), 0),
        total_hours: Math.round(subjects.filter((s) => s.stage_id === st.id).reduce((sum, s) => sum + Number(s.planned_hours || 0), 0) * 10) / 10,
      })),
      subjects: subjects.map((s) => ({
        id: s.id,
        course_id: s.course_id,
        course_code: s.course_code,
        course_title: s.course_title,
        subject_name: s.subject_name || '',
        course_status: s.course_status,
        course_version_code: s.course_version_code || 'v2026.1',
        instructor_name: s.instructor_name,
        department_name: s.course_department_name || '',
        latest_version_number: s.latest_version_number || null,
        stage_id: s.stage_id || null,
        stage_code: s.stage_code || null,
        stage_title: s.stage_title || null,
        semester_order: s.semester_order,
        sort_order: s.sort_order,
        planned_periods: s.planned_periods,
        planned_hours: Number(s.planned_hours || 0),
        is_mandatory: Boolean(s.is_mandatory),
        note: s.note || '',
      })),
      cohorts,
      audit_logs: logs,
      capabilities: {
        can_manage: isAdmin(user) || ((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, curr.department_id)),
        is_editable: getEffectiveCurriculumLifecycle(curr) === 'DRAFT',
      },
    };
  });

  route('PATCH', '/curricula/:id', async ({ db, user, body, params }) => {
    const curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(params.id);
    if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
    if (!sameTenant(user, curr)) fail(403, 'OUT_OF_SCOPE', 'Khung chương trình thuộc trung tâm khác.');
    requireAdminOrStaff(user, curr.department_id, 'curricula.manage');
    assertCurriculumEditable(curr, 'chỉnh sửa thông tin khung chương trình');

    if ('status' in body && body.status !== curr.status) {
      fail(422, 'LIFECYCLE_BYPASS_FORBIDDEN', 'Không thể thay đổi trạng thái phát hành/lưu trữ trực tiếp. Vui lòng sử dụng quy trình Gửi duyệt và Ban hành.');
    }

    const f = {};
    if ('title' in body) f.title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên khung chương trình' });
    if ('description' in body) f.description = text(body, 'description', { max: 2000, label: 'mô tả' });
    if ('version' in body) f.version = text(body, 'version', { required: true, max: 32, label: 'phiên bản' });
    if ('effective_date' in body) f.effective_date = dateField(body, 'effective_date', { label: 'ngày hiệu lực' });
    const keys = Object.keys(f);
    if (keys.length) {
      await tx(db, async () => {
        await db.prepare(`UPDATE curricula SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
          .run(...keys.map((k) => f[k]), nowIso(), curr.id);
        await logCurriculumAudit(db, curr.id, 'CURRICULUM_UPDATED', f, user);
      });
    }
    return await curriculumDto(db, await db.prepare('SELECT * FROM curricula WHERE id = ?').get(curr.id));
  });

  route('DELETE', '/curricula/:id', async ({ db, user, params }) => {
    const curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(params.id);
    if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
    if (!sameTenant(user, curr)) fail(403, 'OUT_OF_SCOPE', 'Khung chương trình thuộc trung tâm khác.');
    requireAdminOrStaff(user, curr.department_id, 'curricula.manage');
    assertCurriculumEditable(curr, 'xóa khung chương trình');
    const cohortsUsing = (await db.prepare('SELECT COUNT(*) n FROM program_cohorts WHERE curriculum_id = ?').get(curr.id)).n;
    if (cohortsUsing > 0) {
      fail(409, 'CURRICULUM_IN_USE', `Không thể xóa khung chương trình đang được ${cohortsUsing} lớp khóa học sử dụng. Hãy ngừng áp dụng thay vì xóa.`);
    }
    const versionsCount = (await db.prepare('SELECT COUNT(*) n FROM curriculum_versions WHERE curriculum_id = ?').get(curr.id)).n;
    if (versionsCount > 0) {
      fail(409, 'CURRICULUM_HAS_VERSIONS', 'Khung chương trình đã từng ban hành phiên bản snapshot nên không thể xóa.');
    }
    await tx(db, async () => {
      await db.prepare('DELETE FROM curricula WHERE id = ?').run(curr.id);
    });
    appCache.invalidatePrefix(db, 'departments');
    return { deleted_id: curr.id };
  });

  route('POST', '/curricula/:id/subjects', async ({ db, user, body, params }) => {
    const curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(params.id);
    if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
    if (!sameTenant(user, curr)) fail(403, 'OUT_OF_SCOPE', 'Khung chương trình thuộc trung tâm khác.');
    requireAdminOrStaff(user, curr.department_id, 'curricula.manage');
    assertCurriculumEditable(curr, 'thêm môn học vào khung chương trình');
    const courseId = text(body, 'course_id', { required: true, max: 64, label: 'môn học' });
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!sameTenant(user, course)) fail(403, 'OUT_OF_SCOPE', 'Môn học thuộc trung tâm đào tạo khác.');
    if (await db.prepare('SELECT 1 FROM curriculum_subjects WHERE curriculum_id = ? AND course_id = ?').get(curr.id, course.id)) {
      fail(409, 'SUBJECT_ALREADY_IN_CURRICULUM', 'Môn học này đã nằm trong khung chương trình.');
    }
    const maxSort = (await db.prepare('SELECT COALESCE(MAX(sort_order), 0) m FROM curriculum_subjects WHERE curriculum_id = ?').get(curr.id)).m;
    const itemId = `cs_${crypto.randomBytes(5).toString('hex')}`;
    let stageId = body.stage_id ? String(body.stage_id).trim() : null;
    if (stageId) {
      const validStage = await db.prepare('SELECT id FROM curriculum_stages WHERE id = ? AND curriculum_id = ?').get(stageId, curr.id);
      if (!validStage) fail(404, 'STAGE_NOT_FOUND', 'Không tìm thấy nhóm/giai đoạn trong khung chương trình.');
    }
    const sem = intField(body, 'semester_order', { min: 1, max: 12, label: 'học kỳ' }) ?? 1;
    const periods = intField(body, 'planned_periods', { min: 1, max: 1000, label: 'số tiết' }) ?? 30;
    const minsPerPeriod = Math.max(15, Number(course.minutes_per_period || 45));
    const hours = Number.isFinite(Number(body.planned_hours))
      ? Number(body.planned_hours)
      : Math.round(((periods * minsPerPeriod) / 60) * 10) / 10;
    const isMandatory = body.is_mandatory === false ? 0 : 1;
    const note = text(body, 'note', { max: 500, label: 'ghi chú' }) || '';

    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO curriculum_subjects (id, curriculum_id, course_id, stage_id, semester_order, sort_order, planned_periods, planned_hours, is_mandatory, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(itemId, curr.id, course.id, stageId, sem, maxSort + 10, periods, hours, isMandatory, note, nowIso());
      await db.prepare('UPDATE curricula SET updated_at = ? WHERE id = ?').run(nowIso(), curr.id);
      await logCurriculumAudit(db, curr.id, 'SUBJECT_ADDED', { course_id: course.id, course_code: course.code, stage_id: stageId, semester_order: sem }, user);
    });
    return [201, { id: itemId, curriculum_id: curr.id, course_id: course.id, stage_id: stageId, semester_order: sem, sort_order: maxSort + 10, planned_periods: periods, planned_hours: hours }];
  });

  route('PATCH', '/curricula/:id/subjects/:itemId', async ({ db, user, body, params }) => {
    const curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(params.id);
    if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
    requireAdminOrStaff(user, curr.department_id, 'curricula.manage');
    assertCurriculumEditable(curr, 'cập nhật môn học trong khung chương trình');
    const item = await db.prepare('SELECT * FROM curriculum_subjects WHERE id = ? AND curriculum_id = ?').get(params.itemId, curr.id);
    if (!item) fail(404, 'CURRICULUM_SUBJECT_NOT_FOUND', 'Không tìm thấy môn học trong khung chương trình.');
    const f = {};
    if ('stage_id' in body) {
      const nextStageId = body.stage_id ? String(body.stage_id).trim() : null;
      if (nextStageId) {
        const validStage = await db.prepare('SELECT id FROM curriculum_stages WHERE id = ? AND curriculum_id = ?').get(nextStageId, curr.id);
        if (!validStage) fail(404, 'STAGE_NOT_FOUND', 'Không tìm thấy nhóm/giai đoạn trong khung chương trình.');
      }
      f.stage_id = nextStageId;
    }
    if ('semester_order' in body) f.semester_order = intField(body, 'semester_order', { min: 1, max: 12, required: true, label: 'học kỳ' });
    if ('sort_order' in body) f.sort_order = intField(body, 'sort_order', { min: 0, max: 10000, required: true, label: 'thứ tự' });
    if ('planned_periods' in body) f.planned_periods = intField(body, 'planned_periods', { min: 1, max: 1000, required: true, label: 'số tiết' });
    if ('planned_hours' in body) f.planned_hours = Number(body.planned_hours) || item.planned_hours;
    if ('is_mandatory' in body) f.is_mandatory = body.is_mandatory ? 1 : 0;
    if ('note' in body) f.note = text(body, 'note', { max: 500, label: 'ghi chú' }) || '';
    const keys = Object.keys(f);
    if (keys.length) {
      await tx(db, async () => {
        await db.prepare(`UPDATE curriculum_subjects SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
          .run(...keys.map((k) => f[k]), item.id);
        await logCurriculumAudit(db, curr.id, 'SUBJECT_UPDATED', { item_id: item.id, ...f }, user);
      });
    }
    return { ...item, ...f };
  });

  route('DELETE', '/curricula/:id/subjects/:itemId', async ({ db, user, params }) => {
    const curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(params.id);
    if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
    requireAdminOrStaff(user, curr.department_id, 'curricula.manage');
    assertCurriculumEditable(curr, 'gỡ môn học khỏi khung chương trình');
    const item = await db.prepare('SELECT * FROM curriculum_subjects WHERE id = ? AND curriculum_id = ?').get(params.itemId, curr.id);
    if (!item) fail(404, 'CURRICULUM_SUBJECT_NOT_FOUND', 'Không tìm thấy môn học trong khung chương trình.');
    const linkedCls = (await db
      .prepare(
        `SELECT COUNT(*) n FROM subject_classes sc JOIN program_cohorts pc ON pc.id = sc.cohort_id
         WHERE pc.curriculum_id = ? AND sc.course_id = ? AND sc.status NOT IN ('ARCHIVED','CANCELLED')`
      )
      .get(curr.id, item.course_id)).n;
    if (linkedCls > 0) {
      fail(409, 'SUBJECT_IN_COHORT_CLASSES', 'Môn học này đang có lớp môn học hoạt động thuộc lớp khóa học dùng khung chương trình.');
    }
    await tx(db, async () => {
      await db.prepare('DELETE FROM curriculum_subjects WHERE id = ?').run(item.id);
      await logCurriculumAudit(db, curr.id, 'SUBJECT_REMOVED', { course_id: item.course_id }, user);
    });
    return { deleted_id: item.id };
  });

  // =========================================================================
  // LEVEL 2: KHÓA HỌC / LỚP KHÓA HỌC (PROGRAM COHORTS)
  // =========================================================================
  route('GET', '/cohorts', async ({ db, user, url }) => {
    if (!canViewPrograms(user) && !isStudent(user)) {
      fail(403, 'COHORT_ACCESS_DENIED', 'Bạn không có quyền xem Lớp khóa học.');
    }
    const tenantId = userTenantId(user);
    const { page, size, offset } = pageParams(url, 20, 100);
    const where = [`COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`];
    const params = [tenantId];
    if (isStudent(user) && !isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user) && !isInstructor(user)) {
      where.push(`id IN (SELECT cohort_id FROM cohort_enrollments WHERE student_id = ? AND status = 'ACTIVE')`);
      params.push(user.id);
    } else if (!isAdmin(user)) {
      const depts = userDepartmentIds(user);
      if (depts.length === 0) {
        where.push('1 = 0');
      } else {
        where.push(`department_id IN (${depts.map(() => '?').join(',')})`);
        params.push(...depts);
      }
    }
    const q = (url.searchParams.get('q') || '').trim();
    if (q) {
      where.push("(LOWER(code) LIKE LOWER(?) OR LOWER(title) LIKE LOWER(?) OR LOWER(academic_year) LIKE LOWER(?) OR LOWER(semester) LIKE LOWER(?))");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    const currId = url.searchParams.get('curriculum_id');
    if (currId) {
      where.push('curriculum_id = ?');
      params.push(currId);
    }
    const status = url.searchParams.get('status');
    if (status && status !== 'ALL') {
      where.push('status = ?');
      params.push(status);
    } else if (!status) {
      where.push("status <> 'ARCHIVED'");
    }
    const sort = url.searchParams.get('sort') || 'updated_desc';
    const orderBy =
      sort === 'updated_asc'
        ? 'ORDER BY updated_at ASC, created_at ASC'
        : sort === 'title_asc'
          ? 'ORDER BY LOWER(title) ASC, updated_at DESC'
          : 'ORDER BY updated_at DESC, created_at DESC';
    const whereSql = where.join(' AND ');
    const total = (await db.prepare(`SELECT COUNT(*) n FROM program_cohorts WHERE ${whereSql}`).get(...params)).n;
    const rows = await db.prepare(`SELECT * FROM program_cohorts WHERE ${whereSql} ${orderBy} LIMIT ? OFFSET ?`).all(...params, size, offset);
    return {
      items: await mapAsync(rows, async (r) => await cohortSummaryDto(db, r)),
      page,
      page_size: size,
      total,
      capabilities: { can_manage: isAdmin(user) || hasRbacPermission(user, 'cohorts.manage', isStaff(user)) },
    };
  });

  route('POST', '/cohorts', async ({ db, user, body }) => {
    const curriculumId = text(body, 'curriculum_id', { required: true, max: 64, label: 'khung chương trình' });
    const curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(curriculumId);
    if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Khung chương trình không tồn tại.');
    if (!sameTenant(user, curr)) fail(403, 'OUT_OF_SCOPE', 'Khung chương trình thuộc trung tâm đào tạo khác.');
    const deptId = body.department_id || curr.department_id || user.department_id || 'khoi_5';
    requireAdminOrStaff(user, deptId, 'cohorts.manage');
    const requestedVerId = text(body, 'curriculum_version_id', { max: 64, label: 'phiên bản khung' }) || null;
    const initMode = (body?.quick_schedule || body?.generate_sessions)
      ? 'CREATE_AND_INITIALIZE'
      : 'CREATE_COHORT_WITH_CLASSES';
    const res = await initializeOrGenerateCohortClasses(db, user, {
      mode: initMode,
      curriculumId: curr.id,
      curriculumVersionId: requestedVerId,
      body,
      syncCohortRoster: syncCohortRosterToClasses,
    });
    const createdRow = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(res.cohort_id);
    appCache.invalidatePrefix(db, 'departments');
    return [201, {
      ...await cohortSummaryDto(db, createdRow),
      classes: res.classes,
      sessions_created: res.sessions_created,
      assignments_copied: res.assignments_copied,
    }];
  });

  // Chi tiết 8 tab của Lớp khóa học
  route('GET', '/cohorts/:id', async ({ db, user, params }) => {
    if (!canViewPrograms(user) && !isStudent(user)) {
      fail(403, 'COHORT_ACCESS_DENIED', 'Bạn không có quyền xem Lớp khóa học.');
    }
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    if (!sameTenant(user, cohort)) fail(403, 'OUT_OF_SCOPE', 'Lớp khóa học thuộc trung tâm đào tạo khác.');
    if (isStudent(user) && !canViewPrograms(user)) {
      const mem = await db.prepare(`SELECT 1 FROM cohort_enrollments WHERE cohort_id = ? AND student_id = ? AND status = 'ACTIVE'`).get(cohort.id, user.id);
      if (!mem) fail(403, 'COHORT_ACCESS_DENIED', 'Bạn không thuộc lớp khóa học này.');
    } else if (!isAdmin(user) && !sameDept(user, cohort.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền truy cập lớp khóa học ngoài đơn vị/bộ môn.');
    }

    const pinnedSnap = await getPinnedCurriculumSnapshot(db, cohort);
    const summary = await cohortSummaryDto(db, cohort);
    const studentsRaw = (await db
      .prepare(
        `SELECT ce.*, u.code AS student_code, u.full_name, u.email
         FROM cohort_enrollments ce JOIN users u ON u.id = ce.student_id
         WHERE ce.cohort_id = ?`
      )
      .all(cohort.id))
      .sort((a, b) => compareVietnameseName(a.full_name, b.full_name));

    const linkedClasses = await db
      .prepare(
        `SELECT sc.*, c.code AS course_code, c.title AS course_title,
                (SELECT t.user_id FROM teaching_staff_assignments t WHERE t.subject_class_id = sc.id AND t.staff_role = 'PRIMARY_INSTRUCTOR' AND t.is_active = 1 LIMIT 1) AS instructor_id,
                cv.version_number AS pinned_version_number, cv.version_label AS pinned_version_label,
                (SELECT MAX(cv2.version_number) FROM course_versions cv2 WHERE cv2.course_id = sc.course_id) AS latest_version_number,
                (SELECT COUNT(*) FROM class_enrollments e WHERE e.subject_class_id = sc.id AND e.status = 'ACTIVE' AND e.enrollment_source = 'COHORT_SYNCED') AS synced_students_count,
                (SELECT COUNT(*) FROM class_enrollments e WHERE e.subject_class_id = sc.id AND e.status = 'ACTIVE' AND e.enrollment_source <> 'COHORT_SYNCED') AS extra_students_count
         FROM subject_classes sc
         LEFT JOIN courses c ON c.id = sc.course_id
         LEFT JOIN course_versions cv ON cv.id = sc.course_version_id
         WHERE sc.cohort_id = ?
         ORDER BY sc.code`
      )
      .all(cohort.id);

    const liveStages = await db
      .prepare('SELECT id, code, title FROM curriculum_stages WHERE curriculum_id = ?')
      .all(cohort.curriculum_id);
    const stageById = new Map();
    for (const st of liveStages) stageById.set(st.id, st);
    if (Array.isArray(pinnedSnap?.snapshot?.stages)) {
      for (const st of pinnedSnap.snapshot.stages) {
        if (st?.id) stageById.set(st.id, st);
      }
    }

    const rawSubjects = pinnedSnap?.snapshot?.subjects?.length
      ? pinnedSnap.snapshot.subjects.map((s) => ({
          id: s.id || `${pinnedSnap.versionRow.id}_${s.course_id}`,
          curriculum_id: cohort.curriculum_id,
          course_id: s.course_id,
          course_code: s.course_code || s.code,
          course_title: s.course_title || s.title,
          course_version_id: s.course_version_id || null,
          course_version_number: s.course_version_number || null,
          course_version_label: s.course_version_label || null,
          instructor_id: s.instructor_id || null,
          instructor_name: s.instructor_name || '',
          stage_id: s.stage_id || null,
          stage_code: s.stage_code || null,
          stage_title: s.stage_title || null,
          semester_order: Number(s.semester_order || 1),
          sort_order: Number(s.sort_order || 10),
          planned_periods: Number(s.planned_periods ?? s.periods ?? 30),
          planned_hours: Number(s.planned_hours ?? s.hours ?? 22.5),
          is_mandatory: Boolean(s.is_mandatory ?? true),
          prerequisite_course_ids: s.prerequisite_course_ids || [],
          source: 'PINNED_SNAPSHOT',
        }))
      : (await db
          .prepare(
            `SELECT cs.*, c.code AS course_code, c.title AS course_title, c.instructor_id, c.instructor_name,
                    c.status AS course_status, c.version_code AS course_version_code,
                    st.code AS stage_code, st.title AS stage_title
             FROM curriculum_subjects cs
             JOIN courses c ON c.id = cs.course_id
             LEFT JOIN curriculum_stages st ON st.id = cs.stage_id
             WHERE cs.curriculum_id = ?
             ORDER BY cs.semester_order, cs.sort_order`
          )
          .all(cohort.curriculum_id)).map((s) => ({ ...s, source: 'LEGACY_LIVE_FALLBACK' }));

    const subjectCourseIds = [...new Set(rawSubjects.map((s) => s.course_id).filter(Boolean))];
    const courseMetaMap = new Map();
    if (subjectCourseIds.length > 0) {
      const ph = subjectCourseIds.map(() => '?').join(',');
      const courseRows = await db
        .prepare(
          `SELECT id, status, version_code,
                  (SELECT MAX(version_number) FROM course_versions cv WHERE cv.course_id = courses.id) AS latest_version_number
           FROM courses WHERE id IN (${ph})`
        )
        .all(...subjectCourseIds);
      for (const cr of courseRows) courseMetaMap.set(cr.id, cr);
    }

    const curriculumSubjects = rawSubjects.map((s) => {
      const st = s.stage_id ? stageById.get(s.stage_id) : null;
      const cm = courseMetaMap.get(s.course_id);
      return {
        ...s,
        stage_code: s.stage_code || st?.code || null,
        stage_title: s.stage_title || st?.title || null,
        course_status: s.course_status || cm?.status || 'DRAFT',
        course_version_code: s.course_version_code || s.course_version_label || cm?.version_code || null,
        latest_version_number: s.latest_version_number || cm?.latest_version_number || null,
      };
    });

    const linkedClassIds = linkedClasses.map((c) => c.id);
    const inCls = linkedClassIds.length ? linkedClassIds.map(() => '?').join(',') : "''";

    // Tab Giảng viên (gom nhóm theo giảng viên & vai trò để tránh trùng dòng và trả đúng class_codes[])
    const rawInstructors = linkedClassIds.length
      ? await db
          .prepare(
            `SELECT u.id, u.code, u.full_name, u.email, t.staff_role, sc.id AS class_id, sc.code AS class_code, sc.title AS class_title
             FROM teaching_staff_assignments t
             JOIN users u ON u.id = t.user_id
             JOIN subject_classes sc ON sc.id = t.subject_class_id
             WHERE t.subject_class_id IN (${inCls}) AND t.is_active = 1
             ORDER BY u.full_name, sc.code`
          )
          .all(...linkedClassIds)
      : [];
    const instructorMap = new Map();
    for (const row of rawInstructors) {
      const key = `${row.id}:${row.staff_role}`;
      let entry = instructorMap.get(key);
      if (!entry) {
        entry = {
          id: row.id,
          code: row.code,
          full_name: row.full_name,
          email: row.email,
          staff_role: row.staff_role,
          class_codes: [],
          classes: [],
        };
        instructorMap.set(key, entry);
      }
      if (row.class_code && !entry.class_codes.includes(row.class_code)) {
        entry.class_codes.push(row.class_code);
        entry.classes.push({ id: row.class_id, code: row.class_code, title: row.class_title });
      }
    }
    const instructors = Array.from(instructorMap.values());

    // Tab Lịch học
    const schedule = linkedClassIds.length
      ? await db
          .prepare(
            `SELECT s.*, sc.code AS class_code, sc.title AS class_title
             FROM sessions s JOIN subject_classes sc ON sc.id = s.subject_class_id
             WHERE s.subject_class_id IN (${inCls}) AND s.session_status <> 'CANCELLED'
             ORDER BY s.scheduled_start_at DESC LIMIT 80`
          )
          .all(...linkedClassIds)
      : [];

    // Tab Tiến độ & Thống kê toàn lớp khóa học (dùng DISTINCT student_id, không cộng trùng)
    const activeCohortIds = studentsRaw.filter((s) => s.status === 'ACTIVE').map((s) => s.student_id);
    const policy = await getAttendancePolicy(db, cohort.tenant_id || userTenantId(user));
    const studentProgressRows = await mapAsync(studentsRaw, async (st) => {
      let attP = 0; let attL = 0; let attE = 0; let attA = 0;
      let doneLessons = 0; let totalLessons = 0;
      if (linkedClassIds.length) {
        const att = await db
          .prepare(
            `SELECT ar.attendance_status, COUNT(*) n
             FROM attendance_records ar JOIN sessions s ON s.session_id = ar.class_session_id
             WHERE ar.student_id = ? AND ar.subject_class_id IN (${inCls}) AND s.session_status <> 'CANCELLED'
             GROUP BY ar.attendance_status`
          )
          .all(st.student_id, ...linkedClassIds);
        for (const a of att) {
          if (a.attendance_status === 'PRESENT') attP = a.n;
          else if (a.attendance_status === 'LATE') attL = a.n;
          else if (a.attendance_status === 'EXCUSED_ABSENCE') attE = a.n;
          else if (a.attendance_status === 'UNEXCUSED_ABSENCE') attA = a.n;
        }
        doneLessons = (await db
          .prepare(
            `SELECT COUNT(*) n FROM lesson_progress p
             WHERE p.student_id = ? AND p.subject_class_id IN (${inCls}) AND p.status = 'COMPLETED'`
          )
          .get(st.student_id, ...linkedClassIds)).n;
        totalLessons = (await db
          .prepare(
            `SELECT COUNT(*) n FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id
             JOIN subject_classes sc ON sc.course_id = ch.course_id
             WHERE sc.id IN (${inCls}) AND ch.status = 'PUBLISHED' AND l.publish_status = 'PUBLISHED'`
          )
          .get(...linkedClassIds)).n;
      }
      const attRate = rateFromCounts({ PRESENT: attP, LATE: attL, EXCUSED_ABSENCE: attE, UNEXCUSED_ABSENCE: attA }, policy);
      const completionPct = totalLessons > 0 ? Math.round((doneLessons / totalLessons) * 100) : 0;
      return {
        student_id: st.student_id,
        code: st.student_code,
        full_name: st.full_name,
        email: st.email,
        status: st.status,
        enrolled_at: st.enrolled_at,
        ended_at: st.ended_at,
        note: st.note || '',
        attendance_rate: attRate,
        completed_lessons: doneLessons,
        total_lessons: totalLessons,
        completion_pct: completionPct,
      };
    });

    const distinctTotalEnrolled = activeCohortIds.length;
    const distinctFromClasses = linkedClassIds.length
      ? (await db.prepare(
          `SELECT COUNT(DISTINCT student_id) n FROM class_enrollments
           WHERE subject_class_id IN (${inCls}) AND status = 'ACTIVE' AND enrollment_source = 'COHORT_SYNCED'`
        ).get(...linkedClassIds)).n
      : 0;
    const distinctExtraStudents = linkedClassIds.length
      ? (await db.prepare(
          `SELECT COUNT(DISTINCT student_id) n FROM class_enrollments
           WHERE subject_class_id IN (${inCls}) AND status = 'ACTIVE' AND enrollment_source <> 'COHORT_SYNCED'`
        ).get(...linkedClassIds)).n
      : 0;

    const avgCompletion = studentProgressRows.filter((s) => s.status === 'ACTIVE').length
      ? Math.round(
          (studentProgressRows.filter((s) => s.status === 'ACTIVE').reduce((acc, s) => acc + s.completion_pct, 0) /
            studentProgressRows.filter((s) => s.status === 'ACTIVE').length) * 10
        ) / 10
      : 0;

    const auditLogs = (await db
      .prepare('SELECT * FROM cohort_audit_logs WHERE cohort_id = ? ORDER BY created_at DESC LIMIT 80')
      .all(cohort.id))
      .map((l) => ({ ...l, payload: safeJson(l.payload_json, {}) }));

    const parentCurr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(cohort.curriculum_id);
    const outcomesReport = parentCurr
      ? await buildPloCloCoverageReport(db, parentCurr, pinnedSnap?.versionRow?.id || null)
      : null;

    return {
      ...summary,
      pinned_curriculum_version: pinnedSnap
        ? {
            id: pinnedSnap.versionRow.id,
            version_number: pinnedSnap.versionRow.version_number,
            version_label: pinnedSnap.versionRow.version_label,
            published_at: pinnedSnap.versionRow.published_at,
            stages: pinnedSnap.snapshot.stages || [],
            service_fees: pinnedSnap.snapshot.service_fees || [],
            graduation_criteria: pinnedSnap.snapshot.graduation_criteria || {},
            total_periods: pinnedSnap.snapshot.total_periods ?? null,
            total_hours: pinnedSnap.snapshot.total_hours ?? null,
            final_tuition_fee: pinnedSnap.snapshot.final_tuition_fee ?? summary.tuition_fee_snapshot,
          }
        : null,
      outcomes: outcomesReport
        ? {
            scope_version_id: outcomesReport.scope_version_id,
            scope_version_label: outcomesReport.versionRow?.version_label || null,
            source: outcomesReport.versionRow ? 'PINNED_SNAPSHOT' : 'LEGACY_LIVE_FALLBACK',
            graduation_criteria:
              pinnedSnap?.snapshot?.graduation_criteria ||
              safeJson(parentCurr?.graduation_criteria_json, null),
            summary: outcomesReport.summary,
            plos: outcomesReport.plo_report,
            subjects: outcomesReport.subjects,
            mappings: outcomesReport.mappings,
            uncovered_plos: outcomesReport.uncovered_plos,
            course_report: outcomesReport.course_report,
          }
        : null,
      students: studentProgressRows,
      curriculum_subjects: curriculumSubjects,
      subject_classes: linkedClasses.map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        subject: c.subject || '',
        course_id: c.course_id,
        course_code: c.course_code || '',
        course_title: c.course_title || '',
        instructor_id: c.instructor_id || null,
        instructor_name: c.instructor_name,
        delivery_mode: c.delivery_mode,
        start_date: c.start_date || null,
        end_date: c.end_date || null,
        max_students: c.max_students ?? null,
        room: c.room || '',
        schedule_text: c.schedule_text || '',
        status: c.status,
        curriculum_version_id: c.curriculum_version_id || null,
        version_pin_status: c.version_pin_status || (c.course_version_id ? 'PINNED' : 'LEGACY_NEEDS_REVIEW'),
        course_version_id: c.course_version_id || null,
        pinned_version_number: c.pinned_version_number || c.course_version_number || null,
        pinned_version_label: c.pinned_version_label || (c.course_version_number ? `v${c.course_version_number}.0` : (c.version_pin_status === 'LEGACY_LIVE_STUDIO' ? 'Dữ liệu trực tiếp Studio' : 'Chưa ghim phiên bản')),
        latest_version_number: c.latest_version_number || null,
        has_newer_version: Boolean(c.latest_version_number && c.course_version_number && Number(c.latest_version_number) > Number(c.course_version_number)),
        synced_students_count: c.synced_students_count || 0,
        extra_students_count: c.extra_students_count || 0,
        total_students_count: (c.synced_students_count || 0) + (c.extra_students_count || 0),
      })),
      instructors,
      schedule: schedule.map((s) => ({
        id: s.session_id,
        class_id: s.subject_class_id,
        class_code: s.class_code,
        class_title: s.class_title,
        title: s.session_title,
        start_at: s.scheduled_start_at,
        end_at: s.scheduled_end_at,
        delivery_mode: s.delivery_mode || 'OFFLINE',
        session_status: s.session_status || 'SCHEDULED',
        room_or_link: s.room_or_link || '',
      })),
      progress: studentProgressRows.filter((s) => s.status === 'ACTIVE'),
      statistics: {
        distinct_active_students: distinctTotalEnrolled,
        distinct_synced_to_classes: distinctFromClasses,
        distinct_extra_subject_students: distinctExtraStudents,
        subject_classes_count: linkedClasses.length,
        avg_completion_pct: avgCompletion,
        transferred_count: studentsRaw.filter((s) => s.status === 'TRANSFERRED').length,
        withdrawn_count: studentsRaw.filter((s) => s.status === 'WITHDRAWN').length,
        no_double_counting_note: 'Các Lớp môn học thuộc khóa tự động dùng chung danh sách học viên này (thêm, chuyển khóa hoặc rút khỏi khóa cập nhật ngay vào các lớp môn). Tổng sĩ số lớp khóa học được tính một lần cho mỗi học viên duy nhất.',
      },
      audit_logs: auditLogs,
      capabilities: {
        can_manage: canManageCohort(user, cohort.department_id),
        can_create_student:
          canManageCohort(user, cohort.department_id) &&
          hasRbacPermission(user, 'users.accounts.manage', isAdmin(user) || isStaff(user)),
      },
    };
  });

  route('PATCH', '/cohorts/:id', async ({ db, user, body, params }) => {
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    if (!sameTenant(user, cohort)) fail(403, 'OUT_OF_SCOPE', 'Lớp khóa học thuộc trung tâm đào tạo khác.');
    requireAdminOrStaff(user, cohort.department_id, 'cohorts.manage');
    const f = {};
    if ('title' in body) f.title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên lớp khóa học' });
    if ('academic_year' in body) f.academic_year = text(body, 'academic_year', { max: 64, label: 'niên khóa' });
    if ('semester' in body) f.semester = text(body, 'semester', { max: 64, label: 'học kỳ' });
    if ('start_date' in body) f.start_date = dateField(body, 'start_date', { label: 'ngày bắt đầu' });
    if ('end_date' in body) f.end_date = dateField(body, 'end_date', { label: 'ngày kết thúc' });
    if ('delivery_mode' in body) f.delivery_mode = oneOf(body, 'delivery_mode', ['OFFLINE', 'ONLINE', 'HYBRID'], { required: true, label: 'hình thức' });
    if ('location_note' in body) f.location_note = text(body, 'location_note', { max: 500, label: 'địa điểm' });
    if ('max_students' in body) {
      f.max_students =
        body.max_students === null || body.max_students === ''
          ? null
          : intField(body, 'max_students', { min: 1, max: 2000, label: 'sĩ số tối đa' });
    }
    if ('status' in body) f.status = oneOf(body, 'status', ['DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED'], { required: true, label: 'trạng thái' });

    const effectiveStart = 'start_date' in f ? f.start_date : cohort.start_date;
    const effectiveEnd = 'end_date' in f ? f.end_date : cohort.end_date;
    if (effectiveStart && effectiveEnd && effectiveEnd < effectiveStart) {
      fail(422, 'INVALID_DATE_RANGE', 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu khóa học.');
    }

    if ('status' in f && f.status !== cohort.status) {
      const today = todayVnIso();
      if (f.status === 'ACTIVE') {
        if (!effectiveStart) {
          fail(422, 'COHORT_START_DATE_REQUIRED', 'Vui lòng thiết lập ngày bắt đầu khóa học trước khi chuyển sang Đang đào tạo.');
        }
        if (today < effectiveStart) {
          fail(422, 'COHORT_NOT_STARTED', `Chưa đến ngày bắt đầu khóa học (${effectiveStart}) nên chưa thể chuyển sang Đang đào tạo.`);
        }
      }
      if (f.status === 'COMPLETED') {
        if (!effectiveEnd) {
          fail(422, 'COHORT_END_DATE_REQUIRED', 'Vui lòng thiết lập ngày kết thúc khóa học trước khi chuyển sang Hoàn thành.');
        }
        if (today < effectiveEnd) {
          fail(422, 'COHORT_NOT_ENDED', `Khóa học chưa đến ngày kết thúc (${effectiveEnd}) nên chưa thể chuyển sang Hoàn thành.`);
        }
      }
    }

    const keys = Object.keys(f);
    if (keys.length) {
      await tx(db, async () => {
        await db.prepare(`UPDATE program_cohorts SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
          .run(...keys.map((k) => f[k]), nowIso(), cohort.id);
        await logCohortAudit(db, cohort.id, 'COHORT_UPDATED', null, f, user);
      });
      appCache.invalidatePrefix(db, 'departments');
    }
    return await cohortSummaryDto(db, await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(cohort.id));
  });

  route('DELETE', '/cohorts/:id', async ({ db, user, params }) => {
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    requireAdminOrStaff(user, cohort.department_id, 'cohorts.manage');
    const deletability = await inspectCohortDeletability(db, cohort.id);
    if (!deletability.canDelete) {
      fail(409, 'COHORT_IN_USE', deletability.reason);
    }
    const { linkedClasses } = deletability;
    await tx(db, async () => {
      for (const sc of linkedClasses) {
        await db.prepare('DELETE FROM teaching_staff_assignments WHERE subject_class_id = ?').run(sc.id);
        await db.prepare('DELETE FROM sessions WHERE subject_class_id = ?').run(sc.id);
        await db.prepare('DELETE FROM class_exams WHERE subject_class_id = ?').run(sc.id);
        await db.prepare('DELETE FROM class_assignments WHERE subject_class_id = ?').run(sc.id);
        await db.prepare('DELETE FROM class_lesson_customs WHERE subject_class_id = ?').run(sc.id);
        await db.prepare('DELETE FROM class_lesson_blocks WHERE subject_class_id = ?').run(sc.id);
        await db.prepare('DELETE FROM subject_classes WHERE id = ?').run(sc.id);
      }
      await db.prepare('DELETE FROM program_cohorts WHERE id = ?').run(cohort.id);
    });
    appCache.invalidatePrefix(db, 'departments');
    return { deleted_id: cohort.id, deleted_classes_count: linkedClasses.length };
  });

  async function enrollStudentsInCohort(db, user, cohort, identifiers) {
    if (!identifiers.length) fail(422, 'VALIDATION_ERROR', 'Danh sách học viên trống.');
    const added = [];
    const reactivated = [];
    const already = [];
    const notFound = [];
    const now = nowIso();
    let syncSummary = { classes_synced: 0, added: 0, reactivated: 0, dropped: 0 };

    await tx(db, async () => {
      for (const raw of identifiers) {
        const key = String(raw).trim();
        if (!key) continue;
        const u = await db.prepare('SELECT * FROM users WHERE id = ? OR UPPER(code) = UPPER(?) OR LOWER(email) = LOWER(?)').get(key, key, key);
        if (!u || !JSON.parse(u.roles_json || '[]').includes('STUDENT')) {
          notFound.push(key);
          continue;
        }
        const ex = await db.prepare('SELECT * FROM cohort_enrollments WHERE cohort_id = ? AND student_id = ?').get(cohort.id, u.id);
        if (ex && ex.status === 'ACTIVE') {
          already.push(u.code);
          continue;
        }
        if (cohort.max_students) {
          const cnt = (await db.prepare(`SELECT COUNT(*) n FROM cohort_enrollments WHERE cohort_id = ? AND status = 'ACTIVE'`).get(cohort.id)).n;
          if (cnt >= cohort.max_students) fail(422, 'COHORT_FULL', `Lớp khóa học đã đạt sĩ số tối đa (${cohort.max_students}).`);
        }
        if (ex) {
          await db.prepare(`UPDATE cohort_enrollments SET status = 'ACTIVE', ended_at = NULL, transfer_to_cohort_id = NULL, enrolled_at = ?, updated_by = ? WHERE id = ?`)
            .run(now, user.id, ex.id);
          reactivated.push(u.code);
        } else {
          await db.prepare(
            `INSERT INTO cohort_enrollments (id, cohort_id, student_id, status, enrolled_at, note, updated_by)
             VALUES (?, ?, ?, 'ACTIVE', ?, 'Thêm vào lớp khóa học', ?)`
          ).run(crypto.randomUUID(), cohort.id, u.id, now, user.id);
          added.push(u.code);
        }
        await logCohortAudit(db, cohort.id, 'STUDENT_ENROLLED', u.id, { student_code: u.code, student_name: u.full_name }, user);
      }
      syncSummary = await syncCohortRosterToClasses(db, cohort.id, user);
      await db.prepare('UPDATE program_cohorts SET updated_at = ? WHERE id = ?').run(now, cohort.id);
    });
    appCache.invalidatePrefix(db, 'departments');

    return { added, reactivated, already_enrolled: already, not_found: notFound, sync_summary: syncSummary };
  }

  route('POST', '/cohorts/:id/students', async ({ db, user, body, params }) => {
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    requireAdminOrStaff(user, cohort.department_id, 'cohorts.manage');
    const ids = Array.isArray(body.students) ? body.students : [];
    return await enrollStudentsInCohort(db, user, cohort, ids);
  });

  route('POST', '/cohorts/:id/students/create', async ({ db, user, body, params, log }) => {
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    if (!sameTenant(user, cohort)) fail(403, 'OUT_OF_SCOPE', 'Lớp khóa học thuộc trung tâm đào tạo khác.');
    requireAdminOrStaff(user, cohort.department_id, 'cohorts.manage');
    requireRbacPermission(user, 'users.accounts.manage', isAdmin(user) || isStaff(user), {
      code: 'USER_CREATE_FORBIDDEN',
      message: 'Tài khoản của bạn chưa được cấp quyền tạo tài khoản học viên mới.',
    });

    if (cohort.max_students) {
      const cnt = (await db.prepare(`SELECT COUNT(*) n FROM cohort_enrollments WHERE cohort_id = ? AND status = 'ACTIVE'`).get(cohort.id)).n;
      if (cnt >= cohort.max_students) {
        fail(422, 'COHORT_FULL', `Lớp khóa học đã đạt sĩ số tối đa (${cohort.max_students}).`);
      }
    }

    const tenantId = cohort.tenant_id || userTenantId(user);
    const fullName = text(body, 'full_name', { required: true, min: 2, max: 160, label: 'họ và tên' });
    const email = text(body, 'email', { required: true, min: 5, max: 180, label: 'email' }).toLowerCase();
    if (!email.includes('@')) {
      fail(422, 'VALIDATION_ERROR', 'Email không đúng định dạng.', { field: 'email' });
    }
    const pwdCheck = validatePasswordStrength(body.password || '', { strictProduction: isProductionRuntime() });
    if (!pwdCheck.ok) {
      fail(422, 'WEAK_PASSWORD', pwdCheck.message, { field: 'password' });
    }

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

    const code =
      (body.code ? text(body, 'code', { max: 40, label: 'mã học viên' }).toUpperCase() : null) ||
      `HV${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const existingEmail = await db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email);
    if (existingEmail) {
      fail(409, 'DUPLICATE', 'Email đã tồn tại trong hệ thống. Hãy chuyển sang tab "Chọn từ danh sách học viên" hoặc "Nhập mã / email hàng loạt".');
    }
    const existingCode = await db
      .prepare(`SELECT id FROM users WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND UPPER(code) = UPPER(?)`)
      .get(tenantId, code);
    if (existingCode) {
      fail(409, 'DUPLICATE', `Mã học viên "${code}" đã tồn tại trong trung tâm.`);
    }

    const studentId = `usr_${crypto.randomBytes(6).toString('hex')}`;
    const pwdHash = hashPasswordScrypt(String(body.password));
    const rolesJson = JSON.stringify(['STUDENT']);
    const departmentId = cohort.department_id || null;
    const now = nowIso();
    let syncSummary = { classes_synced: 0, added: 0, reactivated: 0, dropped: 0 };

    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO users (id, tenant_id, code, email, full_name, password_hash, roles_json, department_id, assigned_course_ids_json, enrolled_subject_class_ids_json, token_version, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', 1, 1)`
        )
        .run(studentId, tenantId, code, email, fullName, pwdHash, rolesJson, departmentId);
      await db
        .prepare(
          `INSERT INTO user_tenant_memberships (id, user_id, tenant_id, roles_json, is_primary, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, 1, ?, ?) ON CONFLICT (user_id, tenant_id) DO NOTHING`
        )
        .run(`utm_${studentId}_${tenantId}`, studentId, tenantId, rolesJson, now, now);
      await db
        .prepare(
          `INSERT INTO cohort_enrollments (id, cohort_id, student_id, status, enrolled_at, note, updated_by)
           VALUES (?, ?, ?, 'ACTIVE', ?, 'Tạo mới và thêm vào lớp khóa học', ?)`
        )
        .run(crypto.randomUUID(), cohort.id, studentId, now, user.id);
      await logCohortAudit(db, cohort.id, 'STUDENT_CREATED_AND_ENROLLED', studentId, { student_code: code, student_name: fullName, email }, user);
      syncSummary = await syncCohortRosterToClasses(db, cohort.id, user);
      await db.prepare('UPDATE program_cohorts SET updated_at = ? WHERE id = ?').run(now, cohort.id);
    });

    appCache.invalidatePrefix(db, 'departments');
    appCache.invalidatePrefix(db, 'facilities');
    log?.('INFO', `[cohorts] created & enrolled student ${code} into ${cohort.code} by ${user.id}`);
    return [201, {
      student: { id: studentId, code, full_name: fullName, email, department_id: departmentId },
      sync_summary: syncSummary,
    }];
  });

  route('POST', '/cohorts/:id/students/import', async ({ db, user, body, params }) => {
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    requireAdminOrStaff(user, cohort.department_id, 'cohorts.manage');
    const raw = typeof body.text === 'string' ? body.text : '';
    const identifiers = raw
      .split(/[\r\n,;\t]+/)
      .map((s) => s.trim().replace(/^"|"$/g, ''))
      .filter((s) => s && !/^(mã|ma|code|email|stt|họ)/i.test(s));
    return await enrollStudentsInCohort(db, user, cohort, [...new Set(identifiers)]);
  });

  route('GET', '/cohorts/:id/students/export', async ({ db, user, params, raw }) => {
    if (!canViewPrograms(user)) fail(403, 'COHORT_ACCESS_DENIED', 'Bạn không có quyền xuất danh sách lớp khóa học.');
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    if (!isAdmin(user) && !sameDept(user, cohort.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền xuất danh sách lớp khóa học ngoài đơn vị phụ trách.');
    }
    const rows = await db
      .prepare(
        `SELECT u.code, u.full_name, u.email, ce.status, ce.enrolled_at, ce.ended_at
         FROM cohort_enrollments ce JOIN users u ON u.id = ce.student_id
         WHERE ce.cohort_id = ? ORDER BY ce.status, u.full_name`
      )
      .all(cohort.id);
    const csv = [
      'STT,MaHocVien,HoTen,Email,TrangThai,NgayVaoLop,NgayKetThuc',
      ...rows.map((r, i) => [
        i + 1,
        r.code,
        `"${String(r.full_name || '').replace(/"/g, '""')}"`,
        r.email || '',
        r.status,
        r.enrolled_at || '',
        r.ended_at || '',
      ].join(',')),
    ].join('\n');
    raw(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="cohort-${cohort.code}.csv"`,
    }, `\uFEFF${csv}`);
  });

  route('POST', '/cohorts/:id/students/:studentId/withdraw', async ({ db, user, body, params }) => {
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    requireAdminOrStaff(user, cohort.department_id, 'cohorts.manage');
    const enr = await db.prepare(`SELECT * FROM cohort_enrollments WHERE cohort_id = ? AND student_id = ? AND status = 'ACTIVE'`).get(cohort.id, params.studentId);
    if (!enr) fail(404, 'ENROLLMENT_NOT_FOUND', 'Học viên không có trong danh sách đang học của lớp khóa học.');
    const rawNote = body?.note ?? body?.reason;
    const note = (typeof rawNote === 'string' && rawNote.trim()) ? rawNote.trim().slice(0, 500) : 'Học viên rời lớp khóa học';
    const now = nowIso();
    let syncRes;
    await tx(db, async () => {
      await db.prepare(`UPDATE cohort_enrollments SET status = 'WITHDRAWN', ended_at = ?, note = ?, updated_by = ? WHERE id = ?`)
        .run(now, note, user.id, enr.id);
      syncRes = await syncCohortRosterToClasses(db, cohort.id, user);
      await logCohortAudit(db, cohort.id, 'STUDENT_WITHDRAWN', params.studentId, { note, sync: syncRes }, user);
    });
    appCache.invalidatePrefix(db, 'departments');
    return { cohort_id: cohort.id, student_id: params.studentId, status: 'WITHDRAWN', sync_summary: syncRes };
  });

  route('POST', '/cohorts/:id/students/:studentId/transfer', async ({ db, user, body, params }) => {
    const srcCohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!srcCohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học nguồn.');
    requireAdminOrStaff(user, srcCohort.department_id, 'cohorts.manage');
    const targetCohortId = text(body, 'target_cohort_id', { required: true, max: 64, label: 'lớp khóa học đích' });
    if (targetCohortId === srcCohort.id) fail(422, 'VALIDATION_ERROR', 'Lớp khóa học đích phải khác lớp nguồn.');
    const dstCohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(targetCohortId);
    if (!dstCohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học đích.');
    requireAdminOrStaff(user, dstCohort.department_id, 'cohorts.manage');
    const enr = await db.prepare(`SELECT * FROM cohort_enrollments WHERE cohort_id = ? AND student_id = ? AND status = 'ACTIVE'`).get(srcCohort.id, params.studentId);
    if (!enr) fail(404, 'ENROLLMENT_NOT_FOUND', 'Học viên không thuộc lớp khóa học nguồn.');
    const rawTransferNote = body?.note ?? body?.reason;
    const note = (typeof rawTransferNote === 'string' && rawTransferNote.trim()) ? rawTransferNote.trim().slice(0, 500) : `Chuyển sang ${dstCohort.code}`;
    const now = nowIso();
    let srcSync; let dstSync;
    await tx(db, async () => {
      await db.prepare(`UPDATE cohort_enrollments SET status = 'TRANSFERRED', ended_at = ?, transfer_to_cohort_id = ?, note = ?, updated_by = ? WHERE id = ?`)
        .run(now, dstCohort.id, note, user.id, enr.id);
      const dstExisting = await db.prepare('SELECT * FROM cohort_enrollments WHERE cohort_id = ? AND student_id = ?').get(dstCohort.id, params.studentId);
      if (dstExisting) {
        await db.prepare(`UPDATE cohort_enrollments SET status = 'ACTIVE', ended_at = NULL, enrolled_at = ?, note = ?, updated_by = ? WHERE id = ?`)
          .run(now, `Chuyển từ ${srcCohort.code}`, user.id, dstExisting.id);
      } else {
        await db.prepare(
          `INSERT INTO cohort_enrollments (id, cohort_id, student_id, status, enrolled_at, note, updated_by)
           VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?)`
        ).run(crypto.randomUUID(), dstCohort.id, params.studentId, now, `Chuyển từ ${srcCohort.code}`, user.id);
      }
      srcSync = await syncCohortRosterToClasses(db, srcCohort.id, user);
      dstSync = await syncCohortRosterToClasses(db, dstCohort.id, user);
      await logCohortAudit(db, srcCohort.id, 'STUDENT_TRANSFERRED_OUT', params.studentId, { target_cohort_id: dstCohort.id, target_code: dstCohort.code, note }, user);
      await logCohortAudit(db, dstCohort.id, 'STUDENT_TRANSFERRED_IN', params.studentId, { source_cohort_id: srcCohort.id, source_code: srcCohort.code, note }, user);
    });
    appCache.invalidatePrefix(db, 'departments');
    return {
      student_id: params.studentId,
      from_cohort_id: srcCohort.id,
      to_cohort_id: dstCohort.id,
      source_sync: srcSync,
      target_sync: dstSync,
    };
  });

  route('POST', '/cohorts/:id/sync-roster', async ({ db, user, body, params }) => {
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    requireAdminOrStaff(user, cohort.department_id, 'cohorts.manage');
    const classIds = Array.isArray(body?.class_ids) ? body.class_ids : null;
    let res;
    await tx(db, async () => {
      res = await syncCohortRosterToClasses(db, cohort.id, user, classIds);
      await logCohortAudit(db, cohort.id, 'ROSTER_SYNCED_TO_CLASSES', null, res, user);
    });
    return res;
  });

  // Khởi tạo hàng loạt Lớp môn học từ Snapshot Khung chương trình đã ghim của Lớp khóa học
  route('POST', '/cohorts/:id/generate-classes', async ({ db, user, body, params }) => {
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    requireAdminOrStaff(user, cohort.department_id, 'cohorts.manage');
    const requestedVerId = text(body || {}, 'curriculum_version_id', { max: 64, label: 'phiên bản khung' }) || null;
    const res = await initializeOrGenerateCohortClasses(db, user, {
      mode: 'GENERATE_MISSING_CLASSES',
      existingCohort: cohort,
      curriculumVersionId: requestedVerId,
      body: body || {},
      syncCohortRoster: syncCohortRosterToClasses,
    });
    return [201, {
      created: res.classes,
      skipped: res.skipped,
      sync_summary: res.sync_summary,
      curriculum_version_id: res.curriculum_version_id,
    }];
  });
}
