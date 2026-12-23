/**
 * LMSPLUS — Phân hệ Chuẩn bị Đào tạo (1.1 Môn học, 1.2 Khung chương trình, 1.3 Khởi tạo Khóa học).
 *
 * Tái sử dụng hoàn toàn các bảng cốt lõi: courses, curricula, curriculum_subjects,
 * program_cohorts, subject_classes, sessions, course_versions, learning_resources, assignment_bank_items.
 */

import crypto from 'node:crypto';
import { appCache } from '../common/cache.mjs';
import {
  fail, nowIso, text, intField, oneOf, dateField, isoDateTimeField, tx, mapAsync,
} from './http.mjs';
import {
  DEFAULT_TENANT_ID, canManageCourse, canViewCourse, canApproveDepartmentAcademic, hasRbacPermission, isAdmin, isStaff, isHeadOfDepartment, isInstructor, sameDept, sameTenant, safeJson, userTenantId,
} from './scope.mjs';
import { buildCourseSnapshotPayload } from './masterSchema.mjs';
import { syncCohortRosterToClasses } from './curriculaAndCohorts.mjs';
import { buildPloCloCoverageReport } from './outcomesService.mjs';
import { getSourceOutcomeIdsMap, syncSourceOutcomeLinks } from './outcomeLinks.mjs';
import {
  LIFECYCLE_STATES,
  assertCourseEditable,
  assertCourseNotPendingApproval,
  assertCurriculumEditable,
  computeCurriculumStructureAndTotals,
  createCourseDraftFromPublished,
  freezeCourseClosSnapshot,
  getEffectiveCourseLifecycle,
  getEffectiveCurriculumLifecycle,
  getEffectiveSessionPlan,
  initializeOrGenerateCohortClasses,
  nextVersionLabel,
  publishCourseVersionSnapshot,
  requireApprovePermission,
  resolveRelativeAssignmentDueDates,
  syncCourseClosFromArray,
  transitionCurriculumLifecycle,
} from './curriculumLifecycleService.mjs';

export { computeCurriculumStructureAndTotals, getEffectiveSessionPlan, resolveRelativeAssignmentDueDates };

const ROOM_TYPES = ['THEORY_ROOM', 'COMPUTER_LAB', 'ONLINE'];
const ASSESSMENT_SOURCES = ['ATTENDANCE', 'ASSIGNMENT', 'EXAM', 'EXAM_MATRIX', 'MANUAL'];

async function requireCourseRow(db, id) {
  const c = await db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
  if (!c) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
  return c;
}

async function requireCurriculumRow(db, id) {
  const c = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(id);
  if (!c) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
  return c;
}

/** Kiểm tra chu trình đồ thị môn tiên quyết (chống A -> B -> A). */
async function hasPrerequisiteCycle(db, courseId, candidatePrereqIds) {
  const adj = new Map();
  for (const r of await db.prepare('SELECT course_id, prerequisite_course_id FROM course_prerequisites').all()) {
    if (!adj.has(r.course_id)) adj.set(r.course_id, new Set());
    adj.get(r.course_id).add(r.prerequisite_course_id);
  }
  adj.set(courseId, new Set(candidatePrereqIds));

  const visited = new Set();
  const stack = new Set();
  function dfs(node) {
    if (stack.has(node)) return true;
    if (visited.has(node)) return false;
    visited.add(node);
    stack.add(node);
    for (const nxt of adj.get(node) || []) {
      if (dfs(nxt)) return true;
    }
    stack.delete(node);
    return false;
  }
  return dfs(courseId);
}

async function generateDefaultSessionPlansForCourse(db, courseId, curriculumId = null) {
  const course = await requireCourseRow(db, courseId);
  const minsPerPeriod = Number(course.minutes_per_period || 45);
  const roomType = course.required_room_type || 'THEORY_ROOM';
  const lessons = await db
    .prepare(
      `SELECT l.id, l.title, l.duration_minutes, ch.title AS chapter_title
       FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id
       WHERE ch.course_id = ? AND ch.status <> 'ARCHIVED' AND l.publish_status <> 'ARCHIVED'
       ORDER BY ch.sort_order, l.sort_order`
    )
    .all(courseId);

  const scopeType = curriculumId ? 'CURRICULUM_SUBJECT' : 'COURSE';
  const now = nowIso();
  await tx(db, async () => {
    if (curriculumId) {
      await db.prepare("DELETE FROM session_plan_items WHERE scope_type = 'CURRICULUM_SUBJECT' AND course_id = ? AND curriculum_id = ?")
        .run(courseId, curriculumId);
    } else {
      await db.prepare("DELETE FROM session_plan_items WHERE scope_type = 'COURSE' AND course_id = ?").run(courseId);
    }

    for (const [idx, l] of (lessons).entries()) {
      const dur = Math.max(minsPerPeriod, Number(l.duration_minutes || minsPerPeriod * 2));
      const periods = Math.max(1, Math.round((dur / minsPerPeriod) * 10) / 10);
      await db.prepare(
        `INSERT INTO session_plan_items (
           id, scope_type, course_id, curriculum_id, session_order, title,
           duration_minutes, periods_count, delivery_mode, required_room_type, lesson_ids_json, note, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `spi_${crypto.randomBytes(5).toString('hex')}`,
        scopeType,
        courseId,
        curriculumId || null,
        idx + 1,
        `Buổi ${idx + 1}: ${l.title}`,
        dur,
        periods,
        roomType === 'ONLINE' ? 'ONLINE' : 'OFFLINE',
        roomType,
        JSON.stringify([l.id]),
        `${l.chapter_title}`,
        now
      );
    }
  });

  return await getEffectiveSessionPlan(db, courseId, curriculumId);
}

export function registerTrainingPrepRoutes(route) {
  // =========================================================================
  // 1.1 MÔN HỌC — THÔNG TIN, TIÊN QUYẾT, ĐẦU ĐIỂM, ĐỀ CƯƠNG & PHIÊN BẢN
  // =========================================================================

  route('GET', '/courses/:id/training-profile', async ({ db, user, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem môn học này.');

    const prereqs = await db
      .prepare(
        `SELECT cp.id, cp.prerequisite_course_id, cp.note, c.code, c.title, c.lifecycle_status
         FROM course_prerequisites cp JOIN courses c ON c.id = cp.prerequisite_course_id
         WHERE cp.course_id = ? ORDER BY c.code`
      )
      .all(course.id);

    const courseTenantId = course.tenant_id || DEFAULT_TENANT_ID;
    const candidateCourses = await db
      .prepare(`SELECT id, code, title, subject, lifecycle_status FROM courses WHERE id <> ? AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? AND status <> 'ARCHIVED' ORDER BY code`)
      .all(course.id, courseTenantId);

    const rawComponents = await db
      .prepare('SELECT * FROM course_assessment_components WHERE course_id = ? ORDER BY sort_order, id')
      .all(course.id);
    const compOutcomeMap = await getSourceOutcomeIdsMap(db, 'COMPONENT', rawComponents.map((c) => c.id));
    const components = rawComponents.map((c) => {
      const linkedOutcomes = compOutcomeMap.get(c.id) || [];
      return {
        ...c,
        source_config: safeJson(c.source_config_json, {}),
        is_mandatory: Boolean(c.is_mandatory),
        outcomes: linkedOutcomes,
        outcome_ids: linkedOutcomes.map((o) => o.id),
      };
    });

    const weightSum = Math.round(components.reduce((s, c) => s + Number(c.weight_pct || 0), 0) * 100) / 100;
    const minsPerPeriod = Number(course.minutes_per_period || 45);
    const totalPeriods = Number(course.theory_periods || 0) + Number(course.practice_periods || 0) + Number(course.self_study_periods || 0);
    const totalHours = Math.round(((totalPeriods * minsPerPeriod) / 60) * 10) / 10;

    const versions = await db
      .prepare('SELECT id, version_number, version_label, status, changelog_note, published_by_name, published_at FROM course_versions WHERE course_id = ? ORDER BY version_number DESC')
      .all(course.id);

    const lessons = await db
      .prepare(
        `SELECT l.id, l.title, l.duration_minutes, ch.title AS chapter_title
         FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id
         WHERE ch.course_id = ? AND ch.status <> 'ARCHIVED' AND l.publish_status <> 'ARCHIVED'
         ORDER BY ch.sort_order, l.sort_order`
      )
      .all(course.id);

    const closRows = await db
      .prepare('SELECT id, code, title, description, bloom_level, assessment_level, evidence, sort_order FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code')
      .all(course.id);
    const deptRelations = await db
      .prepare(
        `SELECT cdr.id, cdr.department_id, cdr.relation_type, cdr.effective_from, cdr.effective_to, cdr.note,
                d.code AS department_code, d.name AS department_name, d.org_type
         FROM course_department_relations cdr
         JOIN departments d ON d.id = cdr.department_id
         WHERE cdr.course_id = ? AND cdr.is_active = 1
         ORDER BY CASE WHEN cdr.relation_type = 'OWNER' THEN 0 WHEN cdr.relation_type = 'CO_TEACHING' THEN 1 ELSE 2 END, LOWER(d.name) ASC`
      )
      .all(course.id);
    const legacyOutcomes = safeJson(course.outcomes_json, []);
    const effOutcomes = closRows.length > 0
      ? closRows.map((c) => ({ id: c.id, code: c.code, text: c.description }))
      : legacyOutcomes;

    return {
      course: {
        id: course.id,
        code: course.code,
        title: course.title,
        subject: course.subject || '',
        department_id: course.department_id || '',
        department_name: course.department_name || '',
        instructor_id: course.instructor_id,
        instructor_name: course.instructor_name,
        description: course.description || '',
        objectives: course.objectives || '',
        outcomes: effOutcomes,
        clos: closRows,
        department_relations: deptRelations,
        reference_tuition_fee: Number(course.reference_tuition_fee || 0),
        theory_periods: Number(course.theory_periods || 0),
        practice_periods: Number(course.practice_periods || 0),
        self_study_periods: Number(course.self_study_periods || 0),
        minutes_per_period: minsPerPeriod,
        total_periods: totalPeriods,
        total_hours: totalHours,
        required_room_type: course.required_room_type || 'THEORY_ROOM',
        required_room_types: (() => {
          const ec = safeJson(course.exam_conditions_json, {});
          if (Array.isArray(ec?.required_room_types) && ec.required_room_types.length > 0) {
            return ec.required_room_types.filter((rt) => ROOM_TYPES.includes(rt));
          }
          return [course.required_room_type || 'THEORY_ROOM'];
        })(),
        grading_scale: Number(course.grading_scale || 10),
        pass_score: Number(course.pass_score || 5),
        exam_conditions: safeJson(course.exam_conditions_json, { min_attendance_pct: 70, require_all_mandatory_assignments: true }),
        lifecycle_status: getEffectiveCourseLifecycle(course),
        version_code: course.version_code || 'v2026.1',
        published_version_id: course.published_version_id || null,
        draft_source_version_id: course.draft_source_version_id || null,
      },
      prerequisites: prereqs,
      candidate_courses: candidateCourses,
      assessment_components: components,
      weight_sum_pct: weightSum,
      is_weight_valid: components.length === 0 || Math.abs(weightSum - 100) < 0.01,
      session_plan: await getEffectiveSessionPlan(db, course.id),
      lessons,
      versions,
      capabilities: {
        can_manage: canManageCourse(db, user, course),
        can_approve: canApproveDepartmentAcademic(user, course.department_id),
      },
    };
  });

  route('PUT', '/courses/:id/training-profile', async ({ db, user, body, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền cập nhật thông số đào tạo của môn học.');
    assertCourseNotPendingApproval(course, 'cập nhật thông số đào tạo');
    if (getEffectiveCourseLifecycle(course) === 'PUBLISHED' && body.fork_new_version === false) {
      assertCourseEditable(course, 'cập nhật thông số đào tạo');
    }

    const rawOutcomeList = Array.isArray(body.clos)
      ? body.clos
      : Array.isArray(body.outcomes)
        ? body.outcomes
        : null;

    const refTuition = Math.max(0, Number(body.reference_tuition_fee ?? course.reference_tuition_fee ?? 0) || 0);
    const theoryPeriods = Math.max(0, Math.round(Number(body.theory_periods ?? course.theory_periods ?? 0) || 0));
    const practicePeriods = Math.max(0, Math.round(Number(body.practice_periods ?? course.practice_periods ?? 0) || 0));
    const selfStudyPeriods = Math.max(0, Math.round(Number(body.self_study_periods ?? course.self_study_periods ?? 0) || 0));
    const minsPerPeriod = intField(body, 'minutes_per_period', { min: 15, max: 180, label: 'số phút mỗi tiết' }) ?? Number(course.minutes_per_period || 45);
    const rawRoomTypes = Array.isArray(body.required_room_types)
      ? [...new Set(body.required_room_types.map((rt) => String(rt || '').trim()).filter((rt) => ROOM_TYPES.includes(rt)))]
      : null;
    const roomType = rawRoomTypes && rawRoomTypes.length > 0
      ? rawRoomTypes[0]
      : oneOf(body, 'required_room_type', ROOM_TYPES, { fallback: course.required_room_type || 'THEORY_ROOM', label: 'loại phòng yêu cầu' });
    const finalRoomTypes = rawRoomTypes && rawRoomTypes.length > 0 ? rawRoomTypes : [roomType];
    const rawScale = body.grading_scale ?? course.grading_scale ?? 10;
    const parsedScale = rawScale === 'SCALE_4' ? 4 : rawScale === 'SCALE_100' ? 100 : rawScale === 'SCALE_10' ? 10 : Number(rawScale);
    const gradingScale = Math.max(4, Number.isFinite(parsedScale) ? parsedScale : 10);
    const parsedPass = Number(body.pass_score ?? course.pass_score ?? 5);
    const passScore = Math.max(0, Math.min(gradingScale, Number.isFinite(parsedPass) ? parsedPass : 5));

    const prevExamCond = safeJson(course.exam_conditions_json, { min_attendance_pct: 70, require_all_mandatory_assignments: true });
    const examCond = body.exam_conditions && typeof body.exam_conditions === 'object'
      ? {
          min_attendance_pct: Math.max(0, Math.min(100, Number(body.exam_conditions.min_attendance_pct ?? prevExamCond.min_attendance_pct ?? 70))),
          require_all_mandatory_assignments: Boolean(body.exam_conditions.require_all_mandatory_assignments ?? prevExamCond.require_all_mandatory_assignments ?? true),
          min_assignment_pct: Math.max(0, Math.min(100, Number(body.exam_conditions.min_assignment_pct ?? prevExamCond.min_assignment_pct ?? 100))),
          extra_note: String(body.exam_conditions.extra_note ?? prevExamCond.extra_note ?? '').slice(0, 500),
          required_room_types: finalRoomTypes,
        }
      : { ...prevExamCond, required_room_types: finalRoomTypes };

    // Nếu môn đang PUBLISHED mà chỉnh sửa -> tự động mở phiên bản nháp kế tiếp (giữ nguyên các bản đã ban hành)
    let nextLifecycle = getEffectiveCourseLifecycle(course);
    let nextVerCode = course.version_code || 'v2026.1';
    const now = nowIso();
    let syncedClos = [];

    await tx(db, async () => {
      if (nextLifecycle === 'PUBLISHED' && body.fork_new_version !== false) {
        const draftRes = await createCourseDraftFromPublished(db, course, user);
        nextLifecycle = draftRes.lifecycle_status;
        nextVerCode = draftRes.version_code;
      }

      if (rawOutcomeList !== null) {
        syncedClos = await syncCourseClosFromArray(db, course.id, rawOutcomeList, now);
      } else {
        syncedClos = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
      }
      const persistedOutcomes = syncedClos.length > 0
        ? syncedClos.map((c) => ({ code: c.code, text: c.description }))
        : safeJson(course.outcomes_json, []);

      await db.prepare(
        `UPDATE courses SET
           description = COALESCE(?, description),
           objectives = COALESCE(?, objectives),
           department_name = COALESCE(?, department_name),
           outcomes_json = ?,
           reference_tuition_fee = ?,
           theory_periods = ?,
           practice_periods = ?,
           self_study_periods = ?,
           minutes_per_period = ?,
           required_room_type = ?,
           grading_scale = ?,
           pass_score = ?,
           exam_conditions_json = ?,
           lifecycle_status = ?,
           status = ?,
           version_code = ?,
           updated_at = ?
         WHERE id = ?`
      ).run(
        'description' in body ? text(body, 'description', { max: 2000, label: 'mô tả' }) : null,
        'objectives' in body ? text(body, 'objectives', { max: 5000, label: 'mục tiêu' }) : null,
        'department_name' in body ? text(body, 'department_name', { max: 120, label: 'tổ / bộ môn' }) : null,
        JSON.stringify(persistedOutcomes),
        refTuition,
        theoryPeriods,
        practicePeriods,
        selfStudyPeriods,
        minsPerPeriod,
        roomType,
        gradingScale,
        passScore,
        JSON.stringify(examCond),
        nextLifecycle,
        nextLifecycle === 'DRAFT' ? 'DRAFT' : (course.status || 'PUBLISHED'),
        nextVerCode,
        now,
        course.id
      );

      // Cập nhật lại tổng học phí tham chiếu ở các khung chương trình nháp có chứa môn này
      const linkedCurrs = await db.prepare('SELECT DISTINCT curriculum_id FROM curriculum_subjects WHERE course_id = ?').all(course.id);
      for (const lc of linkedCurrs) await computeCurriculumStructureAndTotals(db, lc.curriculum_id, { persistTotals: true });
    });

    const refreshed = await requireCourseRow(db, course.id);
    return {
      updated: true,
      lifecycle_status: nextLifecycle,
      version_code: nextVerCode,
      course: {
        id: refreshed.id,
        code: refreshed.code,
        title: refreshed.title,
        outcomes: syncedClos.length > 0 ? syncedClos.map((c) => ({ id: c.id, code: c.code, text: c.description })) : safeJson(refreshed.outcomes_json, []),
        clos: syncedClos,
        reference_tuition_fee: Number(refreshed.reference_tuition_fee || 0),
        theory_periods: Number(refreshed.theory_periods || 0),
        practice_periods: Number(refreshed.practice_periods || 0),
        self_study_periods: Number(refreshed.self_study_periods || 0),
        minutes_per_period: Number(refreshed.minutes_per_period || 45),
        required_room_type: refreshed.required_room_type || 'THEORY_ROOM',
        grading_scale: Number(refreshed.grading_scale || 10),
        pass_score: Number(refreshed.pass_score || 5),
        exam_conditions: safeJson(refreshed.exam_conditions_json, {}),
        lifecycle_status: nextLifecycle,
        version_code: nextVerCode,
      },
    };
  });

  route('PUT', '/courses/:id/prerequisites', async ({ db, user, body, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền cập nhật môn tiên quyết.');
    assertCourseEditable(course, 'cập nhật môn tiên quyết');
    const items = Array.isArray(body.prerequisite_course_ids) ? [...new Set(body.prerequisite_course_ids.map(String))] : [];
    if (items.includes(course.id)) {
      fail(422, 'SELF_PREREQUISITE', 'Một môn học không thể là môn tiên quyết của chính nó.');
    }
    for (const pid of items) {
      if (!await db.prepare('SELECT 1 FROM courses WHERE id = ?').get(pid)) {
        fail(404, 'PREREQUISITE_NOT_FOUND', `Không tìm thấy môn tiên quyết (${pid}).`);
      }
    }
    if (await hasPrerequisiteCycle(db, course.id, items)) {
      fail(422, 'PREREQUISITE_CYCLE_DETECTED', 'Phát hiện vòng lặp môn tiên quyết (A tiên quyết B nhưng B lại phụ thuộc A).');
    }

    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('DELETE FROM course_prerequisites WHERE course_id = ?').run(course.id);
      for (const pid of items) {
        await db.prepare(
          `INSERT INTO course_prerequisites (id, course_id, prerequisite_course_id, note, created_at)
           VALUES (?, ?, ?, ?, ?)`
        ).run(`cpr_${crypto.randomBytes(5).toString('hex')}`, course.id, pid, String(body.note || '').slice(0, 300), now);
      }
    });
    return { course_id: course.id, prerequisite_course_ids: items };
  });

  route('PUT', '/courses/:id/assessment-components', async ({ db, user, body, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền cấu hình đầu điểm môn học.');
    assertCourseEditable(course, 'cấu hình đầu điểm môn học');
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) fail(422, 'VALIDATION_ERROR', 'Cần ít nhất 1 đầu điểm đánh giá.');

    const existingComps = await db
      .prepare('SELECT id, code, created_at FROM course_assessment_components WHERE course_id = ?')
      .all(course.id);
    const existingById = new Map(existingComps.map((c) => [c.id, c]));
    const existingByCode = new Map(existingComps.map((c) => [String(c.code || '').toUpperCase(), c]));

    const normalized = rawItems.map((it, idx) => {
      const title = String(it?.title || '').trim();
      if (!title) fail(422, 'VALIDATION_ERROR', `Đầu điểm thứ ${idx + 1} thiếu tên gọi.`);
      const weight = Number(it?.weight_pct || 0);
      if (Number.isNaN(weight) || weight <= 0 || weight > 100) {
        fail(422, 'VALIDATION_ERROR', `Trọng số của "${title}" phải lớn hơn 0% và tối đa 100%.`);
      }
      const sourceType = ASSESSMENT_SOURCES.includes(it?.source_type) ? it.source_type : 'MANUAL';
      const code = String(it?.code || `D${idx + 1}`).trim().toUpperCase().slice(0, 24);
      const matched = (it?.id && existingById.get(String(it.id))) || existingByCode.get(code) || null;
      return {
        id: matched?.id || `cac_${crypto.randomBytes(5).toString('hex')}`,
        existed: Boolean(matched),
        code,
        title: title.slice(0, 200),
        weight_pct: Math.round(weight * 100) / 100,
        source_type: sourceType,
        source_config: it?.source_config && typeof it.source_config === 'object' ? it.source_config : {},
        is_mandatory: Boolean(it?.is_mandatory ?? true),
        sort_order: (idx + 1) * 10,
        outcome_ids: Array.isArray(it?.outcome_ids) ? it.outcome_ids : null,
      };
    });

    const sum = Math.round(normalized.reduce((s, x) => s + x.weight_pct, 0) * 100) / 100;
    if (Math.abs(sum - 100) >= 0.01) {
      fail(422, 'ASSESSMENT_WEIGHT_SUM_INVALID', `Tổng trọng số các đầu điểm phải đúng bằng 100% (hiện tại: ${sum}%).`);
    }

    const now = nowIso();
    const keepIds = new Set(normalized.map((c) => c.id));
    await tx(db, async () => {
      for (const old of existingComps) {
        if (!keepIds.has(old.id)) {
          await db.prepare("DELETE FROM outcome_assessment_links WHERE course_id = ? AND source_type = 'COMPONENT' AND source_id = ?").run(course.id, old.id);
          await db.prepare('DELETE FROM course_assessment_components WHERE id = ?').run(old.id);
        }
      }
      for (const c of normalized) {
        if (c.existed) {
          await db.prepare(
            `UPDATE course_assessment_components
             SET code = ?, title = ?, weight_pct = ?, source_type = ?, source_config_json = ?, is_mandatory = ?, sort_order = ?, updated_at = ?
             WHERE id = ?`
          ).run(c.code, c.title, c.weight_pct, c.source_type, JSON.stringify(c.source_config), c.is_mandatory ? 1 : 0, c.sort_order, now, c.id);
        } else {
          await db.prepare(
            `INSERT INTO course_assessment_components (id, course_id, code, title, weight_pct, source_type, source_config_json, is_mandatory, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(c.id, course.id, c.code, c.title, c.weight_pct, c.source_type, JSON.stringify(c.source_config), c.is_mandatory ? 1 : 0, c.sort_order, now, now);
        }
        if (Array.isArray(c.outcome_ids)) {
          await syncSourceOutcomeLinks(db, {
            courseId: course.id,
            sourceType: 'COMPONENT',
            sourceId: c.id,
            outcomeIds: c.outcome_ids,
            actorId: user.id,
          });
        }
      }
    });

    const savedRows = await db.prepare('SELECT * FROM course_assessment_components WHERE course_id = ? ORDER BY sort_order, id').all(course.id);
    const savedOutMap = await getSourceOutcomeIdsMap(db, 'COMPONENT', savedRows.map((r) => r.id));
    return {
      items: savedRows.map((r) => {
        const outs = savedOutMap.get(r.id) || [];
        return {
          ...r,
          source_config: safeJson(r.source_config_json, {}),
          is_mandatory: Boolean(r.is_mandatory),
          outcomes: outs,
          outcome_ids: outs.map((o) => o.id),
        };
      }),
      weight_sum_pct: sum,
    };
  });

  // 1.1.5 Đề cương môn học hợp nhất & gắn tag Bắt buộc / Tham khảo
  route('GET', '/courses/:id/syllabus', async ({ db, user, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem đề cương môn học.');

    const topics = await db.prepare("SELECT * FROM course_topics WHERE course_id = ? AND status <> 'ARCHIVED' ORDER BY sort_order, id").all(course.id);
    const chapters = await db.prepare("SELECT * FROM chapters WHERE course_id = ? AND status <> 'ARCHIVED' ORDER BY sort_order, id").all(course.id);
    const lessons = await db
      .prepare(
        `SELECT l.* FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id
         WHERE ch.course_id = ? AND ch.status <> 'ARCHIVED' AND l.publish_status <> 'ARCHIVED'
         ORDER BY l.sort_order, l.id`
      )
      .all(course.id);

    const questions = await db
      .prepare('SELECT id, lesson_id, question_type, difficulty, prompt, points FROM question_bank_items WHERE course_id = ? AND deleted_at IS NULL ORDER BY created_at DESC')
      .all(course.id);
    const assignments = await db
      .prepare('SELECT id, lesson_id, title, submission_type, max_score, due_at, relative_due_days, is_mandatory FROM assignment_bank_items WHERE course_id = ? AND deleted_at IS NULL ORDER BY created_at DESC')
      .all(course.id);
    const resources = (await db
      .prepare('SELECT id, lesson_id, title, resource_type, storage_provider, storage_key, file_name, usage_type, tags_json FROM learning_resources WHERE course_id = ? AND deleted_at IS NULL ORDER BY created_at DESC')
      .all(course.id))
      .map((r) => ({
        ...r,
        url: r.storage_provider === 'EXTERNAL_URL' ? r.storage_key : null,
        usage_type: r.usage_type || 'MANDATORY',
        tags: safeJson(r.tags_json, []),
      }));

    const qByLesson = {};
    const aByLesson = {};
    const rByLesson = {};
    questions.forEach((q) => { if (q.lesson_id) (qByLesson[q.lesson_id] ||= []).push(q); });
    assignments.forEach((a) => { if (a.lesson_id) (aByLesson[a.lesson_id] ||= []).push({ ...a, is_mandatory: Boolean(a.is_mandatory) }); });
    resources.forEach((r) => { if (r.lesson_id) (rByLesson[r.lesson_id] ||= []).push(r); });

    const chByTopic = {};
    for (const ch of chapters) {
      const chLessons = lessons
        .filter((l) => l.chapter_id === ch.id)
        .map((l) => ({
          id: l.id,
          code: l.code,
          title: l.title,
          duration_minutes: l.duration_minutes,
          publish_status: l.publish_status,
          questions: qByLesson[l.id] || [],
          assignments: aByLesson[l.id] || [],
          resources: rByLesson[l.id] || [],
        }));
      const tid = ch.topic_id || (topics[0]?.id || 'default');
      (chByTopic[tid] ||= []).push({ id: ch.id, code: ch.code, title: ch.title, lessons: chLessons });
    }

    return {
      course: { id: course.id, code: course.code, title: course.title },
      tree: topics.map((tp) => ({
        id: tp.id,
        code: tp.code,
        title: tp.title,
        chapters: chByTopic[tp.id] || [],
      })),
    };
  });

  route('PATCH', '/resources/:id/usage', async ({ db, user, body, params }) => {
    const res = await db.prepare('SELECT * FROM learning_resources WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!res) fail(404, 'RESOURCE_NOT_FOUND', 'Không tìm thấy tài liệu.');
    const course = await requireCourseRow(db, res.course_id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền cập nhật gắn nhãn tài liệu.');
    assertCourseNotPendingApproval(course, 'cập nhật gắn nhãn tài liệu');
    const usageType = oneOf(body, 'usage_type', ['MANDATORY', 'REFERENCE'], { fallback: res.usage_type || 'MANDATORY', label: 'phân loại tài liệu' });
    const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12) : safeJson(res.tags_json, []);
    await db.prepare('UPDATE learning_resources SET usage_type = ?, tags_json = ?, updated_at = ? WHERE id = ?')
      .run(usageType, JSON.stringify(tags), nowIso(), res.id);
    return { id: res.id, usage_type: usageType, tags };
  });

  route('PATCH', '/banks/assignments/:id/meta', async ({ db, user, body, params }) => {
    const row = await db.prepare('SELECT * FROM assignment_bank_items WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!row) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập mẫu.');
    const course = await requireCourseRow(db, row.course_id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền chỉnh sửa bài tập mẫu.');
    assertCourseNotPendingApproval(course, 'cập nhật thông tin bài tập mẫu');
    const dueAt = 'due_at' in body ? isoDateTimeField(body, 'due_at', { label: 'hạn nộp' }) : (row.due_at || null);
    const relDays = ('due_at' in body && dueAt && !('relative_due_days' in body))
      ? null
      : (body.relative_due_days === undefined
          ? (row.relative_due_days ?? null)
          : (body.relative_due_days === null || body.relative_due_days === ''
              ? null
              : Math.max(0, Math.min(90, Math.round(Number(body.relative_due_days))))));
    const isMandatory = body.is_mandatory === undefined ? Boolean(row.is_mandatory) : Boolean(body.is_mandatory);
    await db.prepare('UPDATE assignment_bank_items SET due_at = ?, relative_due_days = ?, is_mandatory = ?, updated_at = ? WHERE id = ?')
      .run(dueAt, relDays, isMandatory ? 1 : 0, nowIso(), row.id);
    return { id: row.id, due_at: dueAt, relative_due_days: relDays, is_mandatory: isMandatory };
  });

  // 1.2.4 Chia buổi học cho Môn học
  route('POST', '/courses/:id/session-plan/auto-generate', async ({ db, user, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền chia buổi cho môn học.');
    assertCourseEditable(course, 'chia buổi tự động');
    return { items: await generateDefaultSessionPlansForCourse(db, course.id, null) };
  });

  route('PUT', '/courses/:id/session-plan', async ({ db, user, body, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền lưu cấu hình chia buổi.');
    assertCourseEditable(course, 'lưu cấu hình chia buổi');
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const minsPerPeriod = Number(course.minutes_per_period || 45);
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare("DELETE FROM session_plan_items WHERE scope_type = 'COURSE' AND course_id = ?").run(course.id);
      for (const [idx, it] of (rawItems).entries()) {
        const dur = Math.max(15, Number(it?.duration_minutes || minsPerPeriod * 2));
        const periods = Number(it?.periods_count) > 0 ? Number(it.periods_count) : Math.round((dur / minsPerPeriod) * 10) / 10;
        const lessonIds = Array.isArray(it?.lesson_ids) ? it.lesson_ids.map(String) : [];
        await db.prepare(
          `INSERT INTO session_plan_items (
             id, scope_type, course_id, session_order, title, duration_minutes, periods_count,
             delivery_mode, required_room_type, lesson_ids_json, note, updated_at
           ) VALUES (?, 'COURSE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          `spi_${crypto.randomBytes(5).toString('hex')}`,
          course.id,
          idx + 1,
          String(it?.title || `Buổi ${idx + 1}`).trim().slice(0, 240),
          dur,
          periods,
          it?.delivery_mode || 'OFFLINE',
          ROOM_TYPES.includes(it?.required_room_type) ? it.required_room_type : course.required_room_type || 'THEORY_ROOM',
          JSON.stringify(lessonIds),
          String(it?.note || '').slice(0, 300),
          now
        );
      }
    });

    return { items: await getEffectiveSessionPlan(db, course.id) };
  });

  // 1.2.6 Quy trình duyệt Ban hành & So sánh phiên bản Môn học
  route('POST', '/courses/:id/lifecycle', async ({ db, user, body, params }) => {
    const course = await requireCourseRow(db, params.id);
    const action = oneOf(body, 'action', ['SUBMIT_REVIEW', 'APPROVE_PUBLISH', 'RETURN_DRAFT', 'DEPRECATE', 'START_NEW_VERSION'], {
      required: true,
      label: 'thao tác phê duyệt',
    });
    const note = text(body, 'note', { max: 500, label: 'ghi chú' }) || '';
    const now = nowIso();
    const eff = getEffectiveCourseLifecycle(course);

    if (action === 'SUBMIT_REVIEW') {
      if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền gửi duyệt môn học.');
      if (eff !== 'DRAFT') fail(422, 'INVALID_LIFECYCLE_TRANSITION', 'Chỉ có thể gửi duyệt khi Môn học đang ở trạng thái Bản nháp (DRAFT).');
      const comps = await db.prepare('SELECT weight_pct FROM course_assessment_components WHERE course_id = ?').all(course.id);
      if (comps.length > 0) {
        const sum = comps.reduce((s, c) => s + Number(c.weight_pct || 0), 0);
        if (Math.abs(sum - 100) >= 0.01) {
          fail(422, 'ASSESSMENT_WEIGHT_INVALID', `Tổng trọng số đầu điểm phải bằng 100% trước khi gửi duyệt (hiện tại ${sum}%).`);
        }
      }
      await db.prepare("UPDATE courses SET lifecycle_status = 'PENDING_APPROVAL', updated_at = ? WHERE id = ?").run(now, course.id);
      return { id: course.id, lifecycle_status: 'PENDING_APPROVAL' };
    }

    if (action === 'RETURN_DRAFT') {
      requireApprovePermission(user, course.department_id);
      if (eff !== 'PENDING_APPROVAL') fail(422, 'INVALID_LIFECYCLE_TRANSITION', 'Chỉ có thể trả về biên soạn khi Môn học đang chờ duyệt.');
      await db.prepare("UPDATE courses SET lifecycle_status = 'DRAFT', status = 'DRAFT', updated_at = ? WHERE id = ?").run(now, course.id);
      return { id: course.id, lifecycle_status: 'DRAFT' };
    }

    if (action === 'START_NEW_VERSION') {
      if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền tạo phiên bản mới.');
      if (!['PUBLISHED', 'DEPRECATED'].includes(eff)) {
        fail(422, 'INVALID_LIFECYCLE_TRANSITION', 'Chỉ mở phiên bản mới từ Môn học đã ban hành hoặc ngừng áp dụng.');
      }
      const nextLabel = body.version_label ? text(body, 'version_label', { max: 40, label: 'nhãn phiên bản' }) : null;
      return await createCourseDraftFromPublished(db, course, user, { versionLabel: nextLabel });
    }

    if (action === 'DEPRECATE') {
      requireApprovePermission(user, course.department_id);
      await db.prepare("UPDATE courses SET lifecycle_status = 'DEPRECATED', status = 'INACTIVE', updated_at = ? WHERE id = ?")
        .run(now, course.id);
      return { id: course.id, lifecycle_status: 'DEPRECATED' };
    }

    // APPROVE_PUBLISH
    requireApprovePermission(user, course.department_id);
    if (!['DRAFT', 'PENDING_APPROVAL'].includes(eff)) {
      fail(422, 'INVALID_LIFECYCLE_TRANSITION', 'Môn học đã ở trạng thái không thể ban hành lại nếu chưa mở bản nháp mới.');
    }
    const verLabel = body.version_label ? text(body, 'version_label', { max: 40, label: 'nhãn phiên bản' }) : null;
    const pub = await publishCourseVersionSnapshot(db, course, user, {
      versionLabel: verLabel,
      changelogNote: note,
      idPrefix: 'cver_',
      strictPublishedLessons: false,
      updateLifecycle: true,
      requireOfficialAssets: false,
    });

    return {
      id: course.id,
      lifecycle_status: 'PUBLISHED',
      version_id: pub.id,
      version_number: pub.version_number,
      version_label: pub.version_label,
      clos_count: pub.clos_count,
    };
  });

  route('GET', '/courses/:id/versions/compare', async ({ db, user, params, url }) => {
    const course = await requireCourseRow(db, params.id);
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền so sánh phiên bản môn học.');

    const versions = await db.prepare('SELECT * FROM course_versions WHERE course_id = ? ORDER BY version_number DESC').all(course.id);
    const fromId = url.searchParams.get('from_id') || versions[1]?.id || versions[0]?.id;
    const toId = url.searchParams.get('to_id') || 'CURRENT';

    const fromSnap = fromId
      ? safeJson((await db.prepare('SELECT snapshot_json FROM course_versions WHERE id = ? AND course_id = ?').get(fromId, course.id))?.snapshot_json, null)
      : null;
    const toSnap = toId === 'CURRENT'
      ? await buildCourseSnapshotPayload(db, course.id)
      : safeJson((await db.prepare('SELECT snapshot_json FROM course_versions WHERE id = ? AND course_id = ?').get(toId, course.id))?.snapshot_json, null);

    if (!fromSnap || !toSnap) {
      return { available_versions: versions.map((v) => ({ id: v.id, version_number: v.version_number, version_label: v.version_label, published_at: v.published_at })), diff: null };
    }

    const fromLessons = new Map((fromSnap.lessons || []).map((l) => [l.id, l]));
    const toLessons = new Map((toSnap.lessons || []).map((l) => [l.id, l]));

    const lessonsAdded = [];
    const lessonsRemoved = [];
    const lessonsModified = [];

    for (const [id, l] of toLessons.entries()) {
      if (!fromLessons.has(id)) {
        lessonsAdded.push({ id, title: l.title, duration_minutes: l.duration_minutes });
      } else {
        const old = fromLessons.get(id);
        const oldBlocks = JSON.stringify((fromSnap.blocks_by_lesson || {})[id] || []);
        const newBlocks = JSON.stringify((toSnap.blocks_by_lesson || {})[id] || []);
        if (old.title !== l.title || Number(old.duration_minutes) !== Number(l.duration_minutes) || oldBlocks !== newBlocks) {
          lessonsModified.push({
            id,
            old_title: old.title,
            new_title: l.title,
            old_duration: old.duration_minutes,
            new_duration: l.duration_minutes,
            content_changed: oldBlocks !== newBlocks,
          });
        }
      }
    }
    for (const [id, l] of fromLessons.entries()) {
      if (!toLessons.has(id)) lessonsRemoved.push({ id, title: l.title, duration_minutes: l.duration_minutes });
    }

    return {
      available_versions: versions.map((v) => ({ id: v.id, version_number: v.version_number, version_label: v.version_label, published_at: v.published_at })),
      diff: {
        lessons_added: lessonsAdded,
        lessons_removed: lessonsRemoved,
        lessons_modified: lessonsModified,
        duration_before: {
          theory: fromSnap.course?.theory_periods ?? 0,
          practice: fromSnap.course?.practice_periods ?? 0,
          self_study: fromSnap.course?.self_study_periods ?? 0,
        },
        duration_after: {
          theory: toSnap.course?.theory_periods ?? 0,
          practice: toSnap.course?.practice_periods ?? 0,
          self_study: toSnap.course?.self_study_periods ?? 0,
        },
        tuition_before: fromSnap.course?.reference_tuition_fee ?? 0,
        tuition_after: toSnap.course?.reference_tuition_fee ?? 0,
        assessment_before: fromSnap.assessment_components || [],
        assessment_after: toSnap.assessment_components || [],
      },
    };
  });

  // =========================================================================
  // 1.2 KHUNG CHƯƠNG TRÌNH — HỌC PHÍ, GIAI ĐOẠN, CHIA BUỔI, TỐT NGHIỆP & BAN HÀNH
  // =========================================================================

  route('GET', '/curricula/:id/blueprint', async ({ db, user, params }) => {
    if (!isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user) && !isInstructor(user)) {
      fail(403, 'PROGRAM_ACCESS_DENIED', 'Bạn không có quyền xem thiết kế Khung chương trình.');
    }
    const curr = await requireCurriculumRow(db, params.id);
    if (!isAdmin(user) && !sameDept(user, curr.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền xem thiết kế khung chương trình ngoài đơn vị/bộ môn.');
    }
    const structure = await computeCurriculumStructureAndTotals(db, curr.id, { persistTotals: false });
    const freshCurr = await requireCurriculumRow(db, curr.id);
    const effLifecycle = getEffectiveCurriculumLifecycle(freshCurr);

    const sessionPlansByCourse = {};
    for (const s of structure.subjects) {
      sessionPlansByCourse[s.course_id] = await getEffectiveSessionPlan(db, s.course_id, curr.id);
    }

    const versions = await db
      .prepare('SELECT id, version_number, version_label, status, changelog_note, published_by_name, published_at FROM curriculum_versions WHERE curriculum_id = ? ORDER BY version_number DESC')
      .all(curr.id);

    const templates = await db
      .prepare(`SELECT * FROM certificate_templates WHERE status = 'ACTIVE' AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? ORDER BY code`)
      .all(curr.tenant_id || userTenantId(user));
    const auditLogs = await db.prepare('SELECT * FROM curriculum_audit_logs WHERE curriculum_id = ? ORDER BY created_at DESC LIMIT 40').all(curr.id);
    const outcomesReport = await buildPloCloCoverageReport(db, freshCurr, freshCurr.published_version_id || null);

    return {
      curriculum: {
        id: freshCurr.id,
        code: freshCurr.code,
        title: freshCurr.title,
        description: freshCurr.description || '',
        version: freshCurr.version || 'v2026.1',
        effective_date: freshCurr.effective_date || null,
        department_id: freshCurr.department_id || null,
        status: freshCurr.status,
        lifecycle_status: effLifecycle,
        is_editable: effLifecycle === 'DRAFT',
        published_version_id: freshCurr.published_version_id || null,
        draft_source_version_id: freshCurr.draft_source_version_id || null,
        program_type: freshCurr.program_type || 'INSTRUCTOR_LED',
        delivery_mode: freshCurr.delivery_mode || 'HYBRID',
        standard_duration_months: Number(freshCurr.standard_duration_months || 6),
        standard_duration_text: freshCurr.standard_duration_text || '6 tháng',
        target_audience: freshCurr.target_audience || '',
        entry_requirements: freshCurr.entry_requirements || '',
        auto_tuition_fee: Number(structure.totals.auto_tuition_fee ?? freshCurr.auto_tuition_fee ?? 0),
        final_tuition_fee: Number(structure.totals.final_tuition_fee ?? freshCurr.final_tuition_fee ?? 0),
        is_tuition_overridden: Boolean(freshCurr.is_tuition_overridden),
        graduation_criteria: safeJson(freshCurr.graduation_criteria_json, {
          pass_all_mandatory: true,
          min_electives_passed: 0,
          min_avg_score: 5,
          min_attendance_pct: 80,
          extra_requirements: [],
          certificate_template_code: 'CERT-STD-2026',
        }),
      },
      ...structure,
      plos: outcomesReport.plos,
      outcomes_summary: outcomesReport.summary,
      session_plans_by_course: sessionPlansByCourse,
      certificate_templates: templates,
      versions,
      audit_logs: auditLogs,
      capabilities: {
        can_manage: isAdmin(user) || ((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, curr.department_id)),
        can_approve: canApproveDepartmentAcademic(user, curr.department_id),
        is_editable: effLifecycle === 'DRAFT',
      },
    };
  });

  route('PUT', '/curricula/:id/blueprint', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    if ((isAdmin(user) || isStaff(user)) && !hasRbacPermission(user, 'curricula.manage', true)) {
      fail(403, 'FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền quản lý Khung chương trình.');
    }
    assertCurriculumEditable(curr, 'cập nhật thông số khung chương trình');

    const programType = oneOf(body, 'program_type', ['INSTRUCTOR_LED', 'SELF_PACED'], { fallback: curr.program_type || 'INSTRUCTOR_LED', label: 'loại khung' });
    const deliveryMode = oneOf(body, 'delivery_mode', ['OFFLINE', 'ONLINE', 'HYBRID'], { fallback: curr.delivery_mode || 'HYBRID', label: 'hình thức đào tạo' });
    const stdMonths = Math.max(0.5, Number(body.standard_duration_months ?? curr.standard_duration_months ?? 6));
    const stdText = text(body, 'standard_duration_text', { max: 100, label: 'thời gian đào tạo chuẩn' }) || `${stdMonths} tháng`;
    const targetAud = text(body, 'target_audience', { max: 1000, label: 'đối tượng đầu vào' }) ?? curr.target_audience ?? '';
    const entryReq = text(body, 'entry_requirements', { max: 2000, label: 'điều kiện đầu vào' }) ?? curr.entry_requirements ?? '';

    const isOverridden = body.is_tuition_overridden !== undefined ? Boolean(body.is_tuition_overridden) : Boolean(curr.is_tuition_overridden);
    const manualTuition = Math.max(0, Number(body.final_tuition_fee ?? curr.final_tuition_fee ?? 0));

    const prevGrad = safeJson(curr.graduation_criteria_json, {});
    const requestedRequireOutcomes =
      body.graduation_criteria && typeof body.graduation_criteria === 'object' && 'require_mandatory_outcomes' in body.graduation_criteria
        ? Boolean(body.graduation_criteria.require_mandatory_outcomes)
        : Boolean(prevGrad.require_mandatory_outcomes ?? false);
    if (requestedRequireOutcomes) {
      const reqOutcomesCnt = Number(
        (await db.prepare(
          `SELECT COUNT(*) n FROM curriculum_plos
           WHERE curriculum_id = ? AND curriculum_version_id IS NULL
             AND COALESCE(status, 'ACTIVE') = 'ACTIVE' AND COALESCE(is_required, 0) = 1`
        ).get(curr.id))?.n || 0
      );
      if (reqOutcomesCnt === 0) {
        fail(
          422,
          'OUTCOMES_REQUIRED_FOR_CRITERIA',
          'Khung chương trình chưa khai báo chuẩn đầu ra bắt buộc nên không thể bật điều kiện xét hoàn thành theo chuẩn đầu ra.'
        );
      }
    }
    const grad = body.graduation_criteria && typeof body.graduation_criteria === 'object'
      ? {
          pass_all_mandatory: Boolean(body.graduation_criteria.pass_all_mandatory ?? prevGrad.pass_all_mandatory ?? true),
          min_electives_passed: Math.max(0, Math.round(Number(body.graduation_criteria.min_electives_passed ?? prevGrad.min_electives_passed ?? 0))),
          min_avg_score: Math.max(0, Number(body.graduation_criteria.min_avg_score ?? prevGrad.min_avg_score ?? 5)),
          min_attendance_pct: Math.max(0, Math.min(100, Number(body.graduation_criteria.min_attendance_pct ?? prevGrad.min_attendance_pct ?? 80))),
          require_mandatory_outcomes: requestedRequireOutcomes,
          extra_requirements: Array.isArray(body.graduation_criteria.extra_requirements)
            ? body.graduation_criteria.extra_requirements.map((x) => String(x).trim()).filter(Boolean)
            : prevGrad.extra_requirements || [],
          certificate_template_code: String(body.graduation_criteria.certificate_template_code || prevGrad.certificate_template_code || 'CERT-STD-2026'),
        }
      : prevGrad;

    const now = nowIso();
    let calcResult;
    await tx(db, async () => {
      await db.prepare(
        `UPDATE curricula SET
           title = COALESCE(?, title),
           description = COALESCE(?, description),
           program_type = ?,
           delivery_mode = ?,
           standard_duration_months = ?,
           standard_duration_text = ?,
           target_audience = ?,
           entry_requirements = ?,
           is_tuition_overridden = ?,
           final_tuition_fee = ?,
           graduation_criteria_json = ?,
           updated_at = ?
         WHERE id = ?`
      ).run(
        'title' in body ? text(body, 'title', { required: true, min: 3, max: 200, label: 'tên khung chương trình' }) : null,
        'description' in body ? text(body, 'description', { max: 2000, label: 'mô tả' }) : null,
        programType,
        deliveryMode,
        stdMonths,
        stdText,
        targetAud,
        entryReq,
        isOverridden ? 1 : 0,
        manualTuition,
        JSON.stringify(grad),
        now,
        curr.id
      );

      await db.prepare(
        `INSERT INTO curriculum_audit_logs (id, curriculum_id, action_type, payload_json, actor_id, actor_name, created_at)
         VALUES (?, ?, 'BLUEPRINT_UPDATED', ?, ?, ?, ?)`
      ).run(crypto.randomUUID(), curr.id, JSON.stringify({ version: curr.version, lifecycle_status: 'DRAFT' }), user.id, user.full_name, now);
      calcResult = await computeCurriculumStructureAndTotals(db, curr.id);
    });

    return calcResult;
  });

  route('PUT', '/curricula/:id/stages', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    if ((isAdmin(user) || isStaff(user)) && !hasRbacPermission(user, 'curricula.manage', true)) {
      fail(403, 'FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền quản lý Khung chương trình.');
    }
    assertCurriculumEditable(curr, 'cập nhật giai đoạn đào tạo');
    const items = Array.isArray(body.items) ? body.items : [];
    const now = nowIso();

    let calcResult;
    await tx(db, async () => {
      const keepIds = new Set(items.map((x) => x.id).filter(Boolean));
      const existing = await db.prepare('SELECT id FROM curriculum_stages WHERE curriculum_id = ?').all(curr.id);
      for (const ex of existing) {
        if (!keepIds.has(ex.id)) {
          await db.prepare('UPDATE curriculum_subjects SET stage_id = NULL WHERE stage_id = ?').run(ex.id);
          await db.prepare('DELETE FROM curriculum_stages WHERE id = ?').run(ex.id);
        }
      }
      for (const [idx, st] of (items).entries()) {
        const id = st.id && keepIds.has(st.id) ? String(st.id) : `stg_${crypto.randomBytes(5).toString('hex')}`;
        const code = String(st.code || `GD${idx + 1}`).trim().toUpperCase().slice(0, 32);
        const title = String(st.title || `Giai đoạn ${idx + 1}`).trim().slice(0, 200);
        const stype = ['SEMESTER', 'PHASE', 'CUSTOM'].includes(st.stage_type) ? st.stage_type : 'PHASE';
        const order = (idx + 1) * 10;
        const found = await db.prepare('SELECT 1 FROM curriculum_stages WHERE id = ? AND curriculum_id = ?').get(id, curr.id);
        if (found) {
          await db.prepare('UPDATE curriculum_stages SET code = ?, title = ?, stage_type = ?, sort_order = ? WHERE id = ?')
            .run(code, title, stype, order, id);
        } else {
          await db.prepare('INSERT INTO curriculum_stages (id, curriculum_id, code, title, stage_type, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(id, curr.id, code, title, stype, order, now);
        }
      }
      calcResult = await computeCurriculumStructureAndTotals(db, curr.id);
    });

    return calcResult;
  });

  route('PUT', '/curricula/:id/structure', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    if ((isAdmin(user) || isStaff(user)) && !hasRbacPermission(user, 'curricula.manage', true)) {
      fail(403, 'FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền quản lý Khung chương trình.');
    }
    assertCurriculumEditable(curr, 'cập nhật cấu trúc môn học');
    const items = Array.isArray(body.items) ? body.items : [];

    let calcResult;
    await tx(db, async () => {
      for (const [idx, it] of (items).entries()) {
        if (!it.id) continue;
        const prereqs = Array.isArray(it.prerequisite_course_ids) ? it.prerequisite_course_ids.map(String) : [];
        const periods = Math.max(1, Math.round(Number(it.planned_periods || 30)));
        const subjRow = await db
          .prepare('SELECT c.minutes_per_period FROM curriculum_subjects cs JOIN courses c ON c.id = cs.course_id WHERE cs.id = ? AND cs.curriculum_id = ?')
          .get(it.id, curr.id);
        const minsPerPeriod = Math.max(15, Number(subjRow?.minutes_per_period || 45));
        const hours = Math.round(((periods * minsPerPeriod) / 60) * 10) / 10;
        await db.prepare(
          `UPDATE curriculum_subjects SET
             stage_id = ?,
             semester_order = ?,
             sort_order = ?,
             planned_periods = ?,
             planned_hours = ?,
             is_mandatory = ?,
             prerequisite_course_ids_json = ?,
             note = COALESCE(?, note)
           WHERE id = ? AND curriculum_id = ?`
        ).run(
          it.stage_id || null,
          Math.max(1, Number(it.semester_order || 1)),
          Number(it.sort_order ?? (idx + 1) * 10),
          periods,
          hours,
          it.is_mandatory === false ? 0 : 1,
          JSON.stringify(prereqs),
          it.note !== undefined ? String(it.note).slice(0, 300) : null,
          it.id,
          curr.id
        );
      }
      calcResult = await computeCurriculumStructureAndTotals(db, curr.id);
    });

    return calcResult;
  });

  route('PUT', '/curricula/:id/service-fees', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    if ((isAdmin(user) || isStaff(user)) && !hasRbacPermission(user, 'curricula.manage', true)) {
      fail(403, 'FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền quản lý Khung chương trình.');
    }
    assertCurriculumEditable(curr, 'cập nhật phí dịch vụ khung chương trình');
    const items = Array.isArray(body.items) ? body.items : [];
    const now = nowIso();

    let calcResult;
    await tx(db, async () => {
      await db.prepare('DELETE FROM curriculum_service_fees WHERE curriculum_id = ?').run(curr.id);
      for (const [idx, f] of (items).entries()) {
        const title = String(f?.title || '').trim();
        if (!title) continue;
        await db.prepare(
          `INSERT INTO curriculum_service_fees (id, curriculum_id, code, title, amount, is_mandatory, note, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          `fee_${crypto.randomBytes(5).toString('hex')}`,
          curr.id,
          String(f?.code || `PHI-${idx + 1}`).trim().toUpperCase().slice(0, 32),
          title.slice(0, 200),
          Math.max(0, Number(f?.amount || 0)),
          f?.is_mandatory === false ? 0 : 1,
          String(f?.note || '').slice(0, 300),
          (idx + 1) * 10,
          now
        );
      }
      calcResult = await computeCurriculumStructureAndTotals(db, curr.id);
    });

    return calcResult;
  });

  route('POST', '/curricula/:id/session-plans/:courseId/auto-generate', async ({ db, user, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    if ((isAdmin(user) || isStaff(user)) && !hasRbacPermission(user, 'curricula.manage', true)) {
      fail(403, 'FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền quản lý Khung chương trình.');
    }
    assertCurriculumEditable(curr, 'tạo kế hoạch chia buổi');
    return { items: await generateDefaultSessionPlansForCourse(db, params.courseId, curr.id) };
  });

  route('PUT', '/curricula/:id/session-plans/:courseId', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    if ((isAdmin(user) || isStaff(user)) && !hasRbacPermission(user, 'curricula.manage', true)) {
      fail(403, 'FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền quản lý Khung chương trình.');
    }
    assertCurriculumEditable(curr, 'lưu kế hoạch chia buổi');
    const course = await requireCourseRow(db, params.courseId);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const minsPerPeriod = Number(course.minutes_per_period || 45);
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare("DELETE FROM session_plan_items WHERE scope_type = 'CURRICULUM_SUBJECT' AND course_id = ? AND curriculum_id = ?")
        .run(course.id, curr.id);
      for (const [idx, it] of (rawItems).entries()) {
        const dur = Math.max(15, Number(it?.duration_minutes || minsPerPeriod * 2));
        const periods = Number(it?.periods_count) > 0 ? Number(it.periods_count) : Math.round((dur / minsPerPeriod) * 10) / 10;
        const lessonIds = Array.isArray(it?.lesson_ids) ? it.lesson_ids.map(String) : [];
        await db.prepare(
          `INSERT INTO session_plan_items (
             id, scope_type, course_id, curriculum_id, session_order, title, duration_minutes, periods_count,
             delivery_mode, required_room_type, lesson_ids_json, note, updated_at
           ) VALUES (?, 'CURRICULUM_SUBJECT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          `spi_${crypto.randomBytes(5).toString('hex')}`,
          course.id,
          curr.id,
          idx + 1,
          String(it?.title || `Buổi ${idx + 1}`).trim().slice(0, 240),
          dur,
          periods,
          it?.delivery_mode || curr.delivery_mode || 'OFFLINE',
          ROOM_TYPES.includes(it?.required_room_type) ? it.required_room_type : course.required_room_type || 'THEORY_ROOM',
          JSON.stringify(lessonIds),
          String(it?.note || '').slice(0, 300),
          now
        );
      }
    });

    return { items: await getEffectiveSessionPlan(db, course.id, curr.id) };
  });

  // 1.2.6 Duyệt Ban hành, Snapshot & Diff Khung chương trình
  route('POST', '/curricula/:id/lifecycle', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    if ((isAdmin(user) || isStaff(user)) && !hasRbacPermission(user, 'curricula.manage', true)) {
      fail(403, 'FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền quản lý Khung chương trình.');
    }
    const action = oneOf(body, 'action', ['SUBMIT_REVIEW', 'APPROVE_PUBLISH', 'RETURN_DRAFT', 'DEPRECATE', 'START_NEW_VERSION'], {
      required: true,
      label: 'thao tác trạng thái khung',
    });
    const note = text(body, 'note', { max: 500, label: 'ghi chú' }) || '';
    const versionLabel = text(body, 'version_label', { max: 40, label: 'nhãn phiên bản' }) || null;
    const courseVersionOverrides = body?.course_version_overrides && typeof body.course_version_overrides === 'object'
      ? body.course_version_overrides
      : {};
    return await transitionCurriculumLifecycle(db, curr, user, {
      action,
      note,
      versionLabel,
      courseVersionOverrides,
    });
  });

  route('GET', '/curricula/:id/versions/compare', async ({ db, user, params, url }) => {
    if (!isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user) && !isInstructor(user)) {
      fail(403, 'PROGRAM_ACCESS_DENIED', 'Bạn không có quyền xem phiên bản Khung chương trình.');
    }
    const curr = await requireCurriculumRow(db, params.id);
    if (!isAdmin(user) && !sameDept(user, curr.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền xem phiên bản khung chương trình ngoài đơn vị/bộ môn.');
    }
    const versions = await db.prepare('SELECT * FROM curriculum_versions WHERE curriculum_id = ? ORDER BY version_number DESC').all(curr.id);
    const fromId = url.searchParams.get('from_id') || versions[1]?.id || versions[0]?.id;
    const toId = url.searchParams.get('to_id') || 'CURRENT';

    const fromSnap = fromId
      ? safeJson((await db.prepare('SELECT snapshot_json FROM curriculum_versions WHERE id = ? AND curriculum_id = ?').get(fromId, curr.id))?.snapshot_json, null)
      : null;

    let toSnap = null;
    if (toId === 'CURRENT') {
      const calc = await computeCurriculumStructureAndTotals(db, curr.id, { persistTotals: false });
      toSnap = {
        version_label: 'Bản hiện tại',
        final_tuition_fee: calc.totals.final_tuition_fee,
        total_periods: calc.totals.total_periods,
        total_hours: calc.totals.total_hours,
        graduation_criteria: safeJson(curr.graduation_criteria_json, {}),
        subjects: calc.subjects.map((s) => ({
          course_id: s.course_id,
          code: s.course_code,
          title: s.course_title,
          periods: s.effective_periods,
          is_mandatory: Boolean(s.is_mandatory),
        })),
      };
    } else {
      toSnap = safeJson((await db.prepare('SELECT snapshot_json FROM curriculum_versions WHERE id = ? AND curriculum_id = ?').get(toId, curr.id))?.snapshot_json, null);
    }

    if (!fromSnap || !toSnap) {
      return { available_versions: versions, diff: null };
    }

    const fromMap = new Map((fromSnap.subjects || []).map((s) => [s.course_id, s]));
    const toMap = new Map((toSnap.subjects || []).map((s) => [s.course_id, s]));
    const added = [];
    const removed = [];
    const changed = [];

    for (const [cid, s] of toMap.entries()) {
      if (!fromMap.has(cid)) added.push(s);
      else {
        const old = fromMap.get(cid);
        if (Number(old.periods) !== Number(s.periods) || Boolean(old.is_mandatory) !== Boolean(s.is_mandatory)) {
          changed.push({ course_id: cid, code: s.code, title: s.title, old_periods: old.periods, new_periods: s.periods });
        }
      }
    }
    for (const [cid, s] of fromMap.entries()) {
      if (!toMap.has(cid)) removed.push(s);
    }

    return {
      available_versions: versions.map((v) => ({ id: v.id, version_number: v.version_number, version_label: v.version_label, published_at: v.published_at })),
      diff: {
        subjects_added: added,
        subjects_removed: removed,
        subjects_changed: changed,
        periods_before: fromSnap.total_periods ?? 0,
        periods_after: toSnap.total_periods ?? 0,
        tuition_before: fromSnap.final_tuition_fee ?? 0,
        tuition_after: toSnap.final_tuition_fee ?? 0,
        graduation_changed: JSON.stringify(fromSnap.graduation_criteria || {}) !== JSON.stringify(toSnap.graduation_criteria || {}),
      },
    };
  });

  // =========================================================================
  // 1.3 KHỞI TẠO KHÓA HỌC 5 BƯỚC KHÉP KÍN (WIZARD)
  // =========================================================================

  route('POST', '/training/cohorts/initialize', async ({ db, user, body }) => {
    const curriculumId = text(body, 'curriculum_id', { required: true, max: 64, label: 'khung chương trình' });
    const curr = await requireCurriculumRow(db, curriculumId);
    if (!sameTenant(user, curr)) fail(403, 'OUT_OF_SCOPE', 'Khung chương trình thuộc trung tâm đào tạo khác.');
    requireApprovePermission(user, curr.department_id);
    if ((isAdmin(user) || isStaff(user)) && !hasRbacPermission(user, 'cohorts.manage', true)) {
      fail(403, 'FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền quản lý Lớp khóa học.');
    }
    const requestedVerId = text(body, 'curriculum_version_id', { max: 64, label: 'phiên bản khung chương trình' }) || null;
    const res = await initializeOrGenerateCohortClasses(db, user, {
      mode: 'CREATE_AND_INITIALIZE',
      curriculumId: curr.id,
      curriculumVersionId: requestedVerId,
      body,
      syncCohortRoster: syncCohortRosterToClasses,
    });
    appCache.invalidatePrefix(db, 'departments');
    return [201, {
      cohort_id: res.cohort_id,
      curriculum_version_id: res.curriculum_version_id,
      curriculum_version_number: res.curriculum_version_number,
      curriculum_version_label: res.curriculum_version_label,
      tuition_fee_snapshot: res.tuition_fee_snapshot,
      code: res.code,
      title: res.title,
      classes: res.classes,
      sessions_created: res.sessions_created,
      assignments_copied: res.assignments_copied,
      assignments_due_resolved: res.assignments_due_resolved,
      schedule_published: res.schedule_published,
    }];
  });
}
