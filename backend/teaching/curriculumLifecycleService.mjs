/**
 * LMSPLUS Phase 1 — Dịch vụ Vòng đời Khung chương trình, Snapshot bất biến & Khởi tạo Khóa học/Lớp môn thống nhất.
 */

import crypto from 'node:crypto';
import {
  fail, nowIso, text, intField, oneOf, dateField, timeField, tx, mapAsync,
} from './http.mjs';
import {
  canApproveDepartmentAcademic, isAdmin, isStaff, isHeadOfDepartment, safeJson,
} from './scope.mjs';
import { insertClassSession, vnDate, vnDateTime } from './schema.mjs';
import { buildCourseSnapshotPayload } from './masterSchema.mjs';
import { assertCourseAssetsOfficialForPublish } from './resourceCoreService.mjs';
import { inheritCourseTemplatesToClass } from './assessmentsAndAssignments.mjs';

export const LIFECYCLE_STATES = ['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'DEPRECATED'];
const ROOM_TYPES = ['THEORY_ROOM', 'COMPUTER_LAB', 'ONLINE'];

/** Chuẩn hóa trạng thái vòng đời hiệu lực của Khung chương trình. */
export function getEffectiveCurriculumLifecycle(curr) {
  if (!curr) return 'DRAFT';
  const raw = String(curr.lifecycle_status || '').toUpperCase();
  if (LIFECYCLE_STATES.includes(raw)) return raw;
  if (curr.status === 'ACTIVE') return 'PUBLISHED';
  if (curr.status === 'ARCHIVED') return 'DEPRECATED';
  return 'DRAFT';
}

/** Khóa chỉnh sửa nội dung Khung chương trình nếu không ở trạng thái DRAFT. */
export function assertCurriculumEditable(curr, actionLabel = 'chỉnh sửa khung chương trình') {
  const eff = getEffectiveCurriculumLifecycle(curr);
  if (eff === 'PENDING_APPROVAL') {
    fail(409, 'CURRICULUM_PENDING_APPROVAL', `Không thể ${actionLabel} khi Khung chương trình đang chờ phê duyệt. Vui lòng trả về bản nháp trước.`);
  }
  if (eff === 'PUBLISHED') {
    fail(409, 'CURRICULUM_PUBLISHED_READONLY', `Không thể ${actionLabel} trực tiếp trên Khung chương trình đã ban hành. Vui lòng tạo phiên bản nháp mới.`);
  }
  if (eff === 'DEPRECATED') {
    fail(409, 'CURRICULUM_DEPRECATED', `Không thể ${actionLabel} vì Khung chương trình đã ngừng áp dụng.`);
  }
  return eff;
}

/** Chuẩn hóa trạng thái vòng đời hiệu lực của Môn học. */
export function getEffectiveCourseLifecycle(course) {
  if (!course) return 'DRAFT';
  const raw = String(course.lifecycle_status || '').toUpperCase();
  if (LIFECYCLE_STATES.includes(raw)) return raw;
  if (course.status === 'PUBLISHED') return 'PUBLISHED';
  if (course.status === 'ARCHIVED' || course.status === 'INACTIVE') return 'DEPRECATED';
  return 'DRAFT';
}

/** Khóa chỉnh sửa cấu hình Môn học khi đang chờ phê duyệt ban hành hoặc ngừng áp dụng. */
export function assertCourseNotPendingApproval(course, actionLabel = 'chỉnh sửa môn học') {
  const eff = getEffectiveCourseLifecycle(course);
  if (eff === 'PENDING_APPROVAL') {
    fail(409, 'COURSE_PENDING_APPROVAL', `Không thể ${actionLabel} khi Môn học đang chờ phê duyệt ban hành. Vui lòng trả về bản nháp trước.`);
  }
  if (eff === 'DEPRECATED') {
    fail(409, 'COURSE_DEPRECATED', `Không thể ${actionLabel} vì Môn học đã ngừng áp dụng.`);
  }
  return eff;
}

/** Khóa chỉnh sửa môn học nếu không ở trạng thái bản nháp (DRAFT). */
export function assertCourseEditable(course, actionLabel = 'chỉnh sửa môn học') {
  const eff = assertCourseNotPendingApproval(course, actionLabel);
  if (eff === 'PUBLISHED') {
    fail(409, 'COURSE_PUBLISHED_READONLY', `Không thể ${actionLabel} trực tiếp trên Môn học đã ban hành. Vui lòng mở phiên bản biên soạn mới.`);
  }
  return eff;
}

/** Đồng bộ mảng CLO chuẩn hóa vào bảng `course_clos` (draft) và `courses.outcomes_json`, giữ nguyên `id` hiện có. */
export async function syncCourseClosFromArray(db, courseId, rawClos = [], now = nowIso()) {
  const existing = await db
    .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code')
    .all(courseId);
  const byId = new Map(existing.map((r) => [r.id, r]));
  const byCode = new Map(existing.map((r) => [String(r.code || '').toUpperCase(), r]));

  const normalized = [];
  const seenCodes = new Set();
  for (let i = 0; i < (Array.isArray(rawClos) ? rawClos.length : 0); i++) {
    const raw = rawClos[i];
    const isStr = typeof raw === 'string';
    const desc = String(isStr ? raw : (raw?.description ?? raw?.text ?? '')).trim().slice(0, 1500);
    if (!desc) continue;
    const rawCode = String(isStr ? `CLO${i + 1}` : (raw?.code || `CLO${i + 1}`)).trim().toUpperCase().slice(0, 32);
    if (!rawCode || seenCodes.has(rawCode)) {
      fail(422, 'DUPLICATE_CLO_CODE', `Mã chuẩn đầu ra môn học "${rawCode || `#${i + 1}`}" bị trùng lặp hoặc không hợp lệ.`);
    }
    seenCodes.add(rawCode);
    const matched = (!isStr && raw?.id && byId.get(raw.id)) || byCode.get(rawCode) || null;
    const cloId = matched?.id || `clo_${crypto.randomBytes(5).toString('hex')}`;
    const sortOrder = !isStr && Number.isFinite(Number(raw?.sort_order)) ? Number(raw.sort_order) : (i + 1) * 10;
    const title = String(!isStr && raw?.title ? raw.title : rawCode).trim().slice(0, 160);
    const bloomLevel = !isStr && raw?.bloom_level ? String(raw.bloom_level).trim().toUpperCase().slice(0, 40) : (matched?.bloom_level || null);
    const assessmentLevel = String(!isStr && raw?.assessment_level !== undefined ? raw.assessment_level : (matched?.assessment_level || '')).trim().slice(0, 120);
    const evidence = String(!isStr && raw?.evidence !== undefined ? raw.evidence : (matched?.evidence || '')).trim().slice(0, 500);
    const groupId = !isStr && raw?.group_id !== undefined ? (raw.group_id ? String(raw.group_id).trim() : null) : (matched?.group_id || null);
    const evalMethod = !isStr && raw?.eval_method !== undefined
      ? (['SCORE', 'INSTRUCTOR'].includes(raw.eval_method) ? raw.eval_method : null)
      : (matched?.eval_method || null);
    const passThresholdPct = evalMethod === 'SCORE'
      ? (!isStr && raw?.pass_threshold_pct !== undefined && raw?.pass_threshold_pct !== null
          ? Math.max(0, Math.min(100, Number(raw.pass_threshold_pct)))
          : (matched?.pass_threshold_pct ?? 70))
      : null;
    const isRequired = !isStr && raw?.is_required !== undefined
      ? (raw.is_required === null ? null : (raw.is_required ? 1 : 0))
      : (matched?.is_required ?? null);
    const status = !isStr && ['ACTIVE', 'INACTIVE'].includes(raw?.status)
      ? raw.status
      : (matched?.status || 'ACTIVE');

    normalized.push({
      id: cloId,
      code: rawCode,
      title,
      description: desc,
      bloom_level: bloomLevel,
      assessment_level: assessmentLevel,
      evidence,
      group_id: groupId,
      eval_method: evalMethod,
      pass_threshold_pct: passThresholdPct,
      is_required: isRequired,
      status,
      sort_order: sortOrder,
      existed: Boolean(matched),
      created_at: matched?.created_at || now,
    });
  }

  const keepIds = new Set(normalized.map((n) => n.id));
  for (const old of existing) {
    if (!keepIds.has(old.id)) {
      await db.prepare('DELETE FROM course_clos WHERE id = ? AND course_version_id IS NULL').run(old.id);
    }
  }
  for (const item of normalized) {
    if (item.existed) {
      await db
        .prepare(
          `UPDATE course_clos SET code = ?, title = ?, description = ?, bloom_level = ?, assessment_level = ?, evidence = ?, group_id = ?, eval_method = ?, pass_threshold_pct = ?, is_required = ?, status = ?, sort_order = ?, updated_at = ?
           WHERE id = ? AND course_version_id IS NULL`
        )
        .run(item.code, item.title, item.description, item.bloom_level, item.assessment_level, item.evidence, item.group_id, item.eval_method, item.pass_threshold_pct, item.is_required, item.status, item.sort_order, now, item.id);
    } else {
      await db
        .prepare(
          `INSERT INTO course_clos (id, course_id, course_version_id, source_clo_id, code, title, description, bloom_level, assessment_level, evidence, group_id, eval_method, pass_threshold_pct, is_required, status, sort_order, created_at, updated_at)
           VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(item.id, courseId, item.code, item.title, item.description, item.bloom_level, item.assessment_level, item.evidence, item.group_id, item.eval_method, item.pass_threshold_pct, item.is_required, item.status, item.sort_order, now, now);
    }
  }

  const legacyOutcomes = normalized.map((c) => ({ code: c.code, text: c.description }));
  await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(legacyOutcomes), now, courseId);
  return await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(courseId);
}

/** Đóng băng danh sách CLO nháp thành bản ghi bất biến cho một `course_versions` cụ thể. */
export async function freezeCourseClosSnapshot(db, courseId, courseVersionId, now = nowIso()) {
  let draftClos = await db
    .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code')
    .all(courseId);
  if (draftClos.length === 0) {
    const crs = await db.prepare('SELECT outcomes_json FROM courses WHERE id = ?').get(courseId);
    const legacy = safeJson(crs?.outcomes_json, []);
    if (Array.isArray(legacy) && legacy.length > 0) {
      draftClos = await syncCourseClosFromArray(db, courseId, legacy, now);
    }
  }
  const cloned = [];
  const draftToSnapId = new Map();
  for (const c of draftClos) {
    const snapId = `clo_${crypto.randomBytes(6).toString('hex')}`;
    draftToSnapId.set(c.id, snapId);
    await db
      .prepare(
        `INSERT INTO course_clos (id, course_id, course_version_id, source_clo_id, code, title, description, bloom_level, assessment_level, evidence, group_id, eval_method, pass_threshold_pct, is_required, status, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        snapId, courseId, courseVersionId, c.id, c.code, c.title || c.code, c.description,
        c.bloom_level || null, c.assessment_level || '', c.evidence || '',
        c.group_id || null, c.eval_method || null, c.pass_threshold_pct ?? null,
        c.is_required ?? null, c.status || 'ACTIVE', Number(c.sort_order || 10), now, now
      );
    cloned.push({ ...c, id: snapId, source_clo_id: c.id, course_version_id: courseVersionId });
  }
  const draftLinks = await db
    .prepare('SELECT * FROM outcome_assessment_links WHERE course_id = ? AND course_version_id IS NULL')
    .all(courseId);
  for (const lnk of draftLinks) {
    const snapOutcomeId = draftToSnapId.get(lnk.outcome_id);
    if (!snapOutcomeId) continue;
    await db
      .prepare(
        `INSERT INTO outcome_assessment_links (id, course_id, course_version_id, outcome_id, source_type, source_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
      )
      .run(
        `oal_${crypto.randomBytes(6).toString('hex')}`,
        courseId,
        courseVersionId,
        snapOutcomeId,
        lnk.source_type,
        lnk.source_id,
        lnk.created_by || null,
        now
      );
  }
  return cloned;
}

export function requireApprovePermission(user, deptId = null) {
  if (canApproveDepartmentAcademic(user, deptId)) return;
  if ((isStaff(user) || isHeadOfDepartment(user)) && (!user?.department_id || (deptId && deptId !== user.department_id))) {
    fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền phê duyệt ngoài bộ môn/đơn vị phụ trách.');
  }
  fail(403, 'APPROVAL_FORBIDDEN', 'Chỉ Trưởng bộ môn, Giáo vụ phụ trách hoặc Quản trị viên mới có quyền phê duyệt ban hành.');
}

export function nextVersionLabel(currentLabel) {
  const year = new Date().getUTCFullYear();
  const m = String(currentLabel || '').match(/^v?(\d{4})\.(\d+)$/i);
  if (m) return `v${m[1]}.${Number(m[2]) + 1}`;
  const mSimple = String(currentLabel || '').match(/^v?(\d+)(?:\.(\d+))?$/i);
  if (mSimple) return `v${year}.${Number(mSimple[1]) + 1}`;
  return `v${year}.2`;
}

export async function logCurriculumAudit(db, curriculumId, actionType, payload, user) {
  await db.prepare(
    `INSERT INTO curriculum_audit_logs (id, curriculum_id, action_type, payload_json, actor_id, actor_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), curriculumId, actionType, JSON.stringify(payload || {}), user?.id || null, user?.full_name || 'Hệ thống', nowIso());
}

export async function logCohortAudit(db, cohortId, actionType, targetStudentId, payload, user) {
  await db.prepare(
    `INSERT INTO cohort_audit_logs (id, cohort_id, action_type, target_student_id, payload_json, actor_id, actor_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), cohortId, actionType, targetStudentId || null, JSON.stringify(payload || {}), user?.id || null, user?.full_name || 'Hệ thống', nowIso());
}

/** Tính toán cấu trúc, cảnh báo tiên quyết và học phí Khung chương trình (chỉ persist học phí khi ở DRAFT). */
export async function computeCurriculumStructureAndTotals(db, curriculumId, { persistTotals = true } = {}) {
  const curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(curriculumId);
  if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');

  const stages = await db
    .prepare('SELECT * FROM curriculum_stages WHERE curriculum_id = ? ORDER BY sort_order, id')
    .all(curriculumId);
  const stageOrderMap = new Map(stages.map((s, idx) => [s.id, Number(s.sort_order ?? (idx + 1) * 10)]));

  const subjects = await db
    .prepare(
      `SELECT cs.*, c.code AS course_code, c.title AS course_title, c.subject AS subject_name,
              c.instructor_id, c.instructor_name, c.department_id AS course_department_id,
              c.department_name AS course_department_name,
              c.reference_tuition_fee, c.theory_periods, c.practice_periods, c.self_study_periods,
              c.minutes_per_period, c.required_room_type, c.outcomes_json, c.exam_conditions_json,
              c.lifecycle_status AS course_lifecycle_status, c.version_code AS course_version_code
       FROM curriculum_subjects cs
       JOIN courses c ON c.id = cs.course_id
       WHERE cs.curriculum_id = ?
       ORDER BY cs.semester_order, cs.sort_order, cs.id`
    )
    .all(curriculumId);

  const globalPrereqs = await db.prepare('SELECT course_id, prerequisite_course_id FROM course_prerequisites').all();
  const globalMap = new Map();
  for (const r of globalPrereqs) {
    if (!globalMap.has(r.course_id)) globalMap.set(r.course_id, new Set());
    globalMap.get(r.course_id).add(r.prerequisite_course_id);
  }

  const coursePosMap = new Map();
  const enrichedSubjects = subjects.map((s, idx) => {
    const localIds = safeJson(s.prerequisite_course_ids_json, []);
    const mergedPrereqs = new Set([...(globalMap.get(s.course_id) || []), ...(Array.isArray(localIds) ? localIds : [])]);
    const stageRank = s.stage_id && stageOrderMap.has(s.stage_id)
      ? stageOrderMap.get(s.stage_id)
      : Number(s.semester_order || 1) * 100;
    const rankTuple = stageRank * 10000 + Number(s.sort_order || (idx + 1) * 10);
    coursePosMap.set(s.course_id, {
      rankTuple,
      stageRank,
      course_code: s.course_code,
      course_title: s.course_title,
    });
    const minsPerPeriod = Math.max(15, Number(s.minutes_per_period || 45));
    const totalPeriods = Number(s.planned_periods || (Number(s.theory_periods || 0) + Number(s.practice_periods || 0)) || 30);
    const totalHours = Math.round(((totalPeriods * minsPerPeriod) / 60) * 10) / 10;
    return {
      ...s,
      prerequisite_course_ids: [...mergedPrereqs],
      effective_periods: totalPeriods,
      effective_hours: totalHours,
      minutes_per_period: minsPerPeriod,
      stage_rank: stageRank,
      rank_tuple: rankTuple,
    };
  });

  const warnings = [];
  for (const s of enrichedSubjects) {
    for (const preId of s.prerequisite_course_ids) {
      const preInCurr = coursePosMap.get(preId);
      const preCourse = await db.prepare('SELECT id, code, title FROM courses WHERE id = ?').get(preId);
      if (!preCourse) continue;
      if (!preInCurr) {
        warnings.push({
          type: 'MISSING_PREREQUISITE_IN_CURRICULUM',
          course_id: s.course_id,
          course_code: s.course_code,
          prerequisite_course_id: preId,
          prerequisite_code: preCourse.code,
          message: `Môn "${s.course_code} – ${s.course_title}" yêu cầu môn tiên quyết "${preCourse.code} – ${preCourse.title}" chưa có trong khung chương trình.`,
        });
      } else if (preInCurr.rankTuple >= s.rank_tuple) {
        warnings.push({
          type: 'PREREQUISITE_ORDER_VIOLATION',
          course_id: s.course_id,
          course_code: s.course_code,
          prerequisite_course_id: preId,
          prerequisite_code: preCourse.code,
          message: `Cảnh báo thứ tự: Môn tiên quyết "${preCourse.code}" đang xếp sau hoặc ngang vị trí với môn phụ thuộc "${s.course_code}".`,
        });
      }
    }
  }

  const fees = await db
    .prepare('SELECT * FROM curriculum_service_fees WHERE curriculum_id = ? ORDER BY sort_order, id')
    .all(curriculumId);

  const subjectsTuition = enrichedSubjects
    .filter((s) => Boolean(s.is_mandatory))
    .reduce((sum, s) => sum + Number(s.reference_tuition_fee || 0), 0);
  const servicesTuition = fees
    .filter((f) => Boolean(f.is_mandatory))
    .reduce((sum, f) => sum + Number(f.amount || 0), 0);
  const autoTuition = subjectsTuition + servicesTuition;
  const finalTuition = curr.is_tuition_overridden ? Number(curr.final_tuition_fee || 0) : autoTuition;

  const isDraft = getEffectiveCurriculumLifecycle(curr) === 'DRAFT';
  if (persistTotals && isDraft && (Number(curr.auto_tuition_fee || 0) !== autoTuition || Number(curr.final_tuition_fee || 0) !== finalTuition)) {
    await db.prepare('UPDATE curricula SET auto_tuition_fee = ?, final_tuition_fee = ? WHERE id = ?')
      .run(autoTuition, finalTuition, curriculumId);
  }

  const totalPeriods = enrichedSubjects.reduce((sum, s) => sum + s.effective_periods, 0);
  const totalHours = Math.round(enrichedSubjects.reduce((sum, s) => sum + s.effective_hours, 0) * 10) / 10;

  const stageSummaries = stages.map((stg) => {
    const items = enrichedSubjects.filter((s) => s.stage_id === stg.id);
    return {
      ...stg,
      subjects_count: items.length,
      total_periods: items.reduce((sum, x) => sum + x.effective_periods, 0),
      total_hours: Math.round(items.reduce((sum, x) => sum + x.effective_hours, 0) * 10) / 10,
    };
  });

  return {
    stages: stageSummaries,
    subjects: enrichedSubjects,
    service_fees: fees,
    prerequisite_warnings: warnings,
    totals: {
      subjects_count: enrichedSubjects.length,
      mandatory_count: enrichedSubjects.filter((s) => Boolean(s.is_mandatory)).length,
      elective_count: enrichedSubjects.filter((s) => !s.is_mandatory).length,
      total_periods: totalPeriods,
      total_hours: totalHours,
      subjects_tuition: subjectsTuition,
      services_tuition: servicesTuition,
      auto_tuition_fee: isDraft ? autoTuition : Number(curr.auto_tuition_fee ?? autoTuition),
      final_tuition_fee: isDraft ? finalTuition : Number(curr.final_tuition_fee ?? finalTuition),
      is_tuition_overridden: Boolean(curr.is_tuition_overridden),
    },
  };
}

export async function getEffectiveSessionPlan(db, courseId, curriculumId = null) {
  let rows = [];
  if (curriculumId) {
    rows = await db
      .prepare("SELECT * FROM session_plan_items WHERE scope_type = 'CURRICULUM_SUBJECT' AND course_id = ? AND curriculum_id = ? ORDER BY session_order")
      .all(courseId, curriculumId);
  }
  if (!rows.length) {
    rows = await db
      .prepare("SELECT * FROM session_plan_items WHERE scope_type = 'COURSE' AND course_id = ? ORDER BY session_order")
      .all(courseId);
  }
  const lessonMap = new Map(
    (await db.prepare(
      `SELECT l.id, l.title, l.duration_minutes, ch.title AS chapter_title
       FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id WHERE ch.course_id = ?`
    ).all(courseId)).map((l) => [l.id, l])
  );

  return rows.map((r) => {
    const lessonIds = safeJson(r.lesson_ids_json, []);
    return {
      ...r,
      lesson_ids: lessonIds,
      lessons: lessonIds.map((id) => lessonMap.get(id)).filter(Boolean),
    };
  });
}

async function resolveCourseVersionForSnapshot(db, courseId, requestedVerId, strict = false, courseTitle = '') {
  if (requestedVerId) {
    const row = await db
      .prepare("SELECT id, version_number, version_label, status FROM course_versions WHERE id = ? AND course_id = ?")
      .get(requestedVerId, courseId);
    if (!row || row.status !== 'PUBLISHED') {
      fail(422, 'SUBJECT_VERSION_NOT_PUBLISHED', `Phiên bản môn học "${courseTitle || courseId}" không hợp lệ hoặc chưa phát hành.`);
    }
    return row;
  }
  const latestPub = await db
    .prepare("SELECT id, version_number, version_label, status FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1")
    .get(courseId);
  if (strict && !latestPub) {
    fail(
      422,
      'SUBJECT_VERSION_NOT_PUBLISHED',
      `Môn học "${courseTitle || courseId}" chưa có phiên bản chính thức được phát hành. Vui lòng phát hành phiên bản môn học trước khi ban hành Khung chương trình.`
    );
  }
  return latestPub || null;
}

/** Tạo payload Snapshot bất biến đầy đủ của Khung chương trình kèm phiên bản từng môn học. */
export async function buildCurriculumSnapshotPayload(db, curr, { versionLabel, courseVersionOverrides = {}, strictCourseVersions = true } = {}) {
  const calc = await computeCurriculumStructureAndTotals(db, curr.id, { persistTotals: false });
  if (calc.subjects.length === 0) {
    fail(422, 'CURRICULUM_EMPTY', 'Khung chương trình chưa có môn học nào.');
  }

  const subjectsSnap = [];
  for (const s of calc.subjects) {
    const requestedCvId = courseVersionOverrides?.[s.course_id] || null;
    const pinnedCv = await resolveCourseVersionForSnapshot(db, s.course_id, requestedCvId, strictCourseVersions, `${s.course_code} – ${s.course_title}`);
    const assessComps = await db
      .prepare('SELECT id, code, title, weight_pct, source_type, source_config_json, is_mandatory, sort_order FROM course_assessment_components WHERE course_id = ? ORDER BY sort_order, id')
      .all(s.course_id);
    const sessionPlans = await getEffectiveSessionPlan(db, s.course_id, curr.id);

    subjectsSnap.push({
      id: s.id,
      course_id: s.course_id,
      code: s.course_code,
      course_code: s.course_code,
      title: s.course_title,
      course_title: s.course_title,
      subject_name: s.subject_name || '',
      instructor_id: s.instructor_id || null,
      instructor_name: s.instructor_name || '',
      department_id: s.course_department_id || curr.department_id || null,
      course_version_id: pinnedCv?.id || null,
      course_version_number: pinnedCv?.version_number || null,
      course_version_label: pinnedCv?.version_label || s.course_version_code || null,
      stage_id: s.stage_id || null,
      semester_order: Number(s.semester_order || 1),
      sort_order: Number(s.sort_order || 10),
      planned_periods: s.effective_periods,
      periods: s.effective_periods,
      planned_hours: s.effective_hours,
      hours: s.effective_hours,
      minutes_per_period: Number(s.minutes_per_period || 45),
      reference_tuition_fee: Number(s.reference_tuition_fee || 0),
      required_room_type: s.required_room_type || 'THEORY_ROOM',
      is_mandatory: Boolean(s.is_mandatory),
      note: s.note || '',
      prerequisite_course_ids: s.prerequisite_course_ids || [],
      outcomes: safeJson(s.outcomes_json, []),
      exam_conditions: safeJson(s.exam_conditions_json, { min_attendance_pct: 70, require_all_mandatory_assignments: true }),
      assessment_components: assessComps,
      session_plans: sessionPlans.map((sp) => ({
        session_order: sp.session_order,
        title: sp.title,
        duration_minutes: sp.duration_minutes,
        periods_count: sp.periods_count,
        delivery_mode: sp.delivery_mode,
        required_room_type: sp.required_room_type,
        lesson_ids: sp.lesson_ids || [],
        note: sp.note || '',
      })),
    });
  }

  const plos = await db
    .prepare('SELECT id, code, title, description, assessment_level, evidence, group_id, aggregation_rule, is_required, status, sort_order FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order, code')
    .all(curr.id);

  const rawMappings = await db
    .prepare(
      `SELECT m.*, p.code AS plo_code, cl.code AS clo_code, cl.source_clo_id AS clo_source_id, cl.course_version_id AS clo_course_version_id
       FROM plo_clo_mappings m
       JOIN curriculum_plos p ON p.id = m.plo_id
       JOIN course_clos cl ON cl.id = m.clo_id
       WHERE m.curriculum_id = ? AND m.curriculum_version_id IS NULL`
    )
    .all(curr.id);

  const subByCourse = new Map(subjectsSnap.map((s) => [s.course_id, s]));
  const cloLookupCache = new Map();
  const resolvedMappings = [];
  for (const m of rawMappings) {
    const sub = subByCourse.get(m.course_id);
    if (!sub) continue;
    const pinnedCvId = sub.course_version_id || m.course_version_id || null;
    let resolvedCloId = m.clo_id;
    if (pinnedCvId && m.clo_course_version_id !== pinnedCvId) {
      if (!cloLookupCache.has(pinnedCvId)) {
        const verClos = await db.prepare('SELECT id, source_clo_id, code FROM course_clos WHERE course_version_id = ?').all(pinnedCvId);
        cloLookupCache.set(pinnedCvId, verClos);
      }
      const verClos = cloLookupCache.get(pinnedCvId);
      const foundClo =
        verClos.find((vc) => vc.source_clo_id && vc.source_clo_id === m.clo_id) ||
        verClos.find((vc) => String(vc.code || '').toUpperCase() === String(m.clo_code || '').toUpperCase());
      if (foundClo) resolvedCloId = foundClo.id;
    }
    resolvedMappings.push({
      id: m.id,
      plo_id: m.plo_id,
      plo_code: m.plo_code,
      course_id: m.course_id,
      course_code: sub.course_code,
      course_version_id: pinnedCvId,
      clo_id: resolvedCloId,
      clo_code: m.clo_code,
      mapping_level: m.mapping_level,
      contribution_weight: m.contribution_weight !== null && m.contribution_weight !== undefined ? Number(m.contribution_weight) : null,
      evidence: m.evidence || '',
      assessment_method: m.assessment_method || '',
    });
  }

  return {
    schema_version: '2.1',
    captured_at: nowIso(),
    version_label: versionLabel || curr.version || 'v2026.1',
    curriculum: {
      id: curr.id,
      code: curr.code,
      title: curr.title,
      description: curr.description || '',
      effective_date: curr.effective_date || null,
      department_id: curr.department_id || null,
      program_type: curr.program_type || 'INSTRUCTOR_LED',
      delivery_mode: curr.delivery_mode || 'HYBRID',
      standard_duration_months: Number(curr.standard_duration_months || 6),
      standard_duration_text: curr.standard_duration_text || '6 tháng',
      target_audience: curr.target_audience || '',
      entry_requirements: curr.entry_requirements || '',
    },
    program_type: curr.program_type || 'INSTRUCTOR_LED',
    delivery_mode: curr.delivery_mode || 'HYBRID',
    standard_duration_months: Number(curr.standard_duration_months || 6),
    standard_duration_text: curr.standard_duration_text || '6 tháng',
    target_audience: curr.target_audience || '',
    entry_requirements: curr.entry_requirements || '',
    final_tuition_fee: calc.totals.final_tuition_fee,
    auto_tuition_fee: calc.totals.auto_tuition_fee,
    is_tuition_overridden: calc.totals.is_tuition_overridden,
    total_periods: calc.totals.total_periods,
    total_hours: calc.totals.total_hours,
    graduation_criteria: safeJson(curr.graduation_criteria_json, {}),
    stages: calc.stages,
    service_fees: calc.service_fees,
    prerequisite_warnings: calc.prerequisite_warnings,
    subjects: subjectsSnap,
    plos,
    plo_clo_mappings: resolvedMappings,
  };
}

/** Tạo phiên bản nháp mới từ Khung chương trình đã ban hành mà không làm biến đổi Snapshot cũ. */
export async function createCurriculumDraftFromPublished(db, curr, user, { note = '', versionLabel = null } = {}) {
  const eff = getEffectiveCurriculumLifecycle(curr);
  if (!['PUBLISHED', 'DEPRECATED'].includes(eff)) {
    fail(422, 'INVALID_LIFECYCLE_TRANSITION', 'Chỉ có thể tạo phiên bản nháp mới từ Khung chương trình đã ban hành hoặc ngừng áp dụng.');
  }
  const now = nowIso();
  const nextVer = versionLabel || nextVersionLabel(curr.version || 'v2026.1');
  let baseVer = curr.published_version_id
    ? await db.prepare('SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ?').get(curr.published_version_id, curr.id)
    : null;
  if (!baseVer) {
    baseVer = await db.prepare("SELECT * FROM curriculum_versions WHERE curriculum_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1").get(curr.id);
  }

  await tx(db, async () => {
    // Nếu dữ liệu cũ ở trạng thái PUBLISHED nhưng chưa từng có dòng snapshot, tự chụp trước khi chuyển về nháp
    if (!baseVer && eff === 'PUBLISHED') {
      const hasSub = await db.prepare('SELECT 1 FROM curriculum_subjects WHERE curriculum_id = ? LIMIT 1').get(curr.id);
      if (hasSub) {
        const snap = await buildCurriculumSnapshotPayload(db, curr, { versionLabel: curr.version || 'v1.0', strictCourseVersions: false });
        const snapId = `kver_${crypto.randomBytes(5).toString('hex')}`;
        const maxNum = (await db.prepare('SELECT COALESCE(MAX(version_number), 0) m FROM curriculum_versions WHERE curriculum_id = ?').get(curr.id)).m;
        await db.prepare(
          `INSERT INTO curriculum_versions (id, curriculum_id, version_number, version_label, status, snapshot_json, changelog_note, published_by, published_by_name, published_at)
           VALUES (?, ?, ?, ?, 'PUBLISHED', ?, 'Chụp bản lưu tự động trước khi mở nháp mới', ?, ?, ?)`
        ).run(snapId, curr.id, maxNum + 1, curr.version || `v${maxNum + 1}.0`, JSON.stringify(snap), user.id, user.full_name, now);
        baseVer = await db.prepare('SELECT * FROM curriculum_versions WHERE id = ?').get(snapId);
      }
    }

    await db.prepare(
      `UPDATE curricula SET
         lifecycle_status = 'DRAFT',
         status = 'DRAFT',
         version = ?,
         published_version_id = COALESCE(published_version_id, ?),
         draft_source_version_id = ?,
         updated_at = ?
       WHERE id = ?`
    ).run(nextVer, baseVer?.id || null, baseVer?.id || null, now, curr.id);

    await logCurriculumAudit(db, curr.id, 'STARTED_NEW_VERSION_DRAFT', {
      new_version: nextVer,
      source_version_id: baseVer?.id || null,
      note,
    }, user);
  });

  return {
    id: curr.id,
    lifecycle_status: 'DRAFT',
    status: 'DRAFT',
    version: nextVer,
    published_version_id: baseVer?.id || curr.published_version_id || null,
    draft_source_version_id: baseVer?.id || null,
  };
}

/** Điều phối toàn bộ vòng đời DRAFT -> PENDING_APPROVAL -> PUBLISHED -> DEPRECATED. */
export async function transitionCurriculumLifecycle(db, curr, user, { action, note = '', versionLabel = null, courseVersionOverrides = {} }) {
  const eff = getEffectiveCurriculumLifecycle(curr);
  const now = nowIso();

  if (action === 'SUBMIT_REVIEW') {
    if (eff !== 'DRAFT') {
      fail(422, 'INVALID_LIFECYCLE_TRANSITION', 'Chỉ Khung chương trình ở trạng thái Nháp mới có thể gửi duyệt.');
    }
    const calc = await computeCurriculumStructureAndTotals(db, curr.id);
    if (calc.subjects.length === 0) {
      fail(422, 'CURRICULUM_EMPTY', 'Khung chương trình cần có ít nhất 1 môn học trước khi gửi duyệt.');
    }
    await tx(db, async () => {
      await db.prepare("UPDATE curricula SET lifecycle_status = 'PENDING_APPROVAL', status = 'DRAFT', updated_at = ? WHERE id = ?")
        .run(now, curr.id);
      await logCurriculumAudit(db, curr.id, 'SUBMITTED_FOR_REVIEW', { note }, user);
    });
    return { id: curr.id, lifecycle_status: 'PENDING_APPROVAL', status: 'DRAFT', prerequisite_warnings: calc.prerequisite_warnings };
  }

  if (action === 'RETURN_DRAFT') {
    if (eff !== 'PENDING_APPROVAL') {
      fail(422, 'INVALID_LIFECYCLE_TRANSITION', 'Chỉ Khung chương trình đang chờ duyệt mới có thể trả về biên soạn.');
    }
    await tx(db, async () => {
      await db.prepare("UPDATE curricula SET lifecycle_status = 'DRAFT', status = 'DRAFT', updated_at = ? WHERE id = ?")
        .run(now, curr.id);
      await logCurriculumAudit(db, curr.id, 'RETURNED_TO_DRAFT', { note }, user);
    });
    return { id: curr.id, lifecycle_status: 'DRAFT', status: 'DRAFT' };
  }

  if (action === 'START_NEW_VERSION') {
    return await createCurriculumDraftFromPublished(db, curr, user, { note, versionLabel });
  }

  if (action === 'DEPRECATE') {
    if (eff !== 'PUBLISHED') {
      fail(422, 'INVALID_LIFECYCLE_TRANSITION', 'Chỉ Khung chương trình đang ban hành mới có thể ngừng áp dụng.');
    }
    await tx(db, async () => {
      await db.prepare("UPDATE curricula SET lifecycle_status = 'DEPRECATED', status = 'ARCHIVED', updated_at = ? WHERE id = ?")
        .run(now, curr.id);
      await logCurriculumAudit(db, curr.id, 'DEPRECATED', { note }, user);
    });
    return { id: curr.id, lifecycle_status: 'DEPRECATED', status: 'ARCHIVED' };
  }

  // APPROVE_PUBLISH
  if (eff !== 'PENDING_APPROVAL') {
    fail(
      422,
      'APPROVAL_REQUIRED_BEFORE_PUBLISH',
      'Khung chương trình phải qua bước Gửi duyệt (PENDING_APPROVAL) trước khi phê duyệt ban hành chính thức.'
    );
  }
  requireApprovePermission(user, curr.department_id);

  const maxNum = (await db.prepare('SELECT COALESCE(MAX(version_number), 0) m FROM curriculum_versions WHERE curriculum_id = ?').get(curr.id)).m;
  const nextNum = maxNum + 1;
  const verLabel = versionLabel || curr.version || `v2026.${nextNum}`;
  const snapshot = await buildCurriculumSnapshotPayload(db, curr, {
    versionLabel: verLabel,
    courseVersionOverrides,
    strictCourseVersions: true,
  });

  const verId = `kver_${crypto.randomBytes(5).toString('hex')}`;
  await tx(db, async () => {
    await db.prepare(
      `INSERT INTO curriculum_versions (id, curriculum_id, version_number, version_label, status, snapshot_json, changelog_note, published_by, published_by_name, published_at)
       VALUES (?, ?, ?, ?, 'PUBLISHED', ?, ?, ?, ?, ?)`
    ).run(verId, curr.id, nextNum, verLabel, JSON.stringify(snapshot), note || `Ban hành ${verLabel}`, user.id, user.full_name, now);

    // Đóng băng PLO & Ma trận PLO-CLO gắn đúng curriculum_version_id + course_version_id bất biến
    const draftToFrozenPlo = new Map();
    const frozenPlos = [];
    for (const p of snapshot.plos || []) {
      const frozenPloId = `plo_${crypto.randomBytes(6).toString('hex')}`;
      draftToFrozenPlo.set(p.id, frozenPloId);
      await db
        .prepare(
          `INSERT INTO curriculum_plos (id, curriculum_id, curriculum_version_id, source_plo_id, code, title, description, assessment_level, evidence, group_id, aggregation_rule, is_required, status, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          frozenPloId,
          curr.id,
          verId,
          p.id,
          p.code,
          p.title || p.code,
          p.description,
          p.assessment_level || '',
          p.evidence || '',
          p.group_id || null,
          p.aggregation_rule || null,
          p.is_required ?? null,
          p.status || 'ACTIVE',
          Number(p.sort_order || 10),
          now,
          now
        );
      frozenPlos.push({ ...p, id: frozenPloId, source_plo_id: p.id });
    }

    const frozenMappings = [];
    const seenPairs = new Set();
    for (const m of snapshot.plo_clo_mappings || []) {
      const fPloId = draftToFrozenPlo.get(m.plo_id);
      if (!fPloId || !m.clo_id) continue;
      const key = `${fPloId}:${m.clo_id}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      const mapId = `pcm_${crypto.randomBytes(6).toString('hex')}`;
      await db
        .prepare(
          `INSERT INTO plo_clo_mappings (id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id, mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          mapId,
          curr.id,
          verId,
          fPloId,
          m.course_id,
          m.course_version_id || null,
          m.clo_id,
          m.mapping_level,
          m.contribution_weight,
          m.evidence || '',
          m.assessment_method || '',
          now,
          now
        );
      frozenMappings.push({ ...m, id: mapId, plo_id: fPloId, curriculum_version_id: verId });
    }

    if (frozenPlos.length > 0 || frozenMappings.length > 0) {
      snapshot.plos = frozenPlos;
      snapshot.plo_clo_mappings = frozenMappings;
      await db.prepare('UPDATE curriculum_versions SET snapshot_json = ? WHERE id = ?').run(JSON.stringify(snapshot), verId);
    }

    await db.prepare(
      `UPDATE curricula SET
         lifecycle_status = 'PUBLISHED',
         status = 'ACTIVE',
         version = ?,
         auto_tuition_fee = ?,
         final_tuition_fee = ?,
         published_version_id = ?,
         draft_source_version_id = NULL,
         effective_date = COALESCE(effective_date, ?),
         updated_at = ?
       WHERE id = ?`
    ).run(verLabel, snapshot.auto_tuition_fee, snapshot.final_tuition_fee, verId, vnDate(), now, curr.id);

    await logCurriculumAudit(db, curr.id, 'PUBLISHED_VERSION', {
      version_id: verId,
      version_number: nextNum,
      version_label: verLabel,
      subjects_pinned: snapshot.subjects.length,
      note,
    }, user);
  });

  return {
    id: curr.id,
    lifecycle_status: 'PUBLISHED',
    status: 'ACTIVE',
    version_id: verId,
    version_number: nextNum,
    version_label: verLabel,
    snapshot,
  };
}

/** Đọc phiên bản Snapshot Khung chương trình đã ghim vào Lớp khóa học. */
export async function getPinnedCurriculumSnapshot(db, cohort) {
  if (!cohort?.curriculum_version_id) return null;
  const ver = await db
    .prepare('SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ?')
    .get(cohort.curriculum_version_id, cohort.curriculum_id);
  if (!ver) return null;
  const snap = safeJson(ver.snapshot_json, null);
  if (!snap || typeof snap !== 'object') return null;
  return { versionRow: ver, snapshot: snap };
}

async function isHolidayDate(db, dateStr, campusId = null) {
  const mmdd = dateStr.slice(5);
  const rows = await db.prepare('SELECT * FROM academic_holidays WHERE campus_id IS NULL OR campus_id = ?').all(campusId || '');
  return rows.some((h) => {
    if (h.start_date <= dateStr && dateStr <= h.end_date) return true;
    if (h.is_recurring_yearly) {
      const startMd = String(h.start_date || '').slice(5);
      const endMd = String(h.end_date || '').slice(5);
      if (startMd && endMd && startMd <= mmdd && mmdd <= endMd) return true;
    }
    return false;
  });
}

export async function resolveRelativeAssignmentDueDates(_db, _classId) {
  // Không tự động gán hạn nộp / xuất bản bài tập khi công bố TKB;
  // giảng viên chủ động cấu hình lịch làm bài tập và giao bài trên từng lớp môn học.
  return 0;
}

/**
 * Dịch vụ thống nhất duy nhất khởi tạo Lớp khóa học & sinh Lớp môn học từ Snapshot Khung chương trình đã ban hành.
 * Dùng chung cho POST /cohorts, POST /cohorts/:id/generate-classes và POST /training/cohorts/initialize.
 * Tuyệt đối không tự ý phát hành hộ course_versions; toàn bộ quá trình nằm trong 1 transaction nguyên tử.
 */
export async function initializeOrGenerateCohortClasses(db, user, options) {
  const {
    mode = 'CREATE_COHORT_ONLY',
    existingCohort = null,
    curriculumId = null,
    curriculumVersionId = null,
    body = {},
    syncCohortRoster,
  } = options;

  const isCreateMode = ['CREATE_COHORT_ONLY', 'CREATE_COHORT_WITH_CLASSES', 'CREATE_AND_INITIALIZE'].includes(mode);
  const shouldGenerateClasses = ['CREATE_COHORT_WITH_CLASSES', 'CREATE_AND_INITIALIZE', 'GENERATE_MISSING_CLASSES'].includes(mode);
  const isWizardRichMode = mode === 'CREATE_AND_INITIALIZE';

  let curr;
  let targetCurrVer;
  let cohortRow = existingCohort;

  if (isCreateMode) {
    curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(curriculumId);
    if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');

    // Quy tắc cứng: Chỉ Khung chương trình ĐÃ BAN HÀNH (PUBLISHED & ACTIVE) mới được mở lớp mới!
    const eff = getEffectiveCurriculumLifecycle(curr);
    if (curr.status !== 'ACTIVE' || eff !== 'PUBLISHED') {
      fail(422, 'CURRICULUM_NOT_PUBLISHED', 'Chỉ Khung chương trình ở trạng thái "Đã ban hành" mới được mở lớp khóa học.');
    }

    if (curriculumVersionId) {
      targetCurrVer = await db
        .prepare("SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ? AND status = 'PUBLISHED'")
        .get(curriculumVersionId, curr.id);
      if (!targetCurrVer) {
        fail(422, 'CURRICULUM_VERSION_NOT_FOUND', 'Phiên bản Khung chương trình được chọn không tồn tại hoặc chưa ban hành.');
      }
    } else if (curr.published_version_id) {
      targetCurrVer = await db
        .prepare("SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ? AND status = 'PUBLISHED'")
        .get(curr.published_version_id, curr.id);
    }
    if (!targetCurrVer) {
      targetCurrVer = await db
        .prepare("SELECT * FROM curriculum_versions WHERE curriculum_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1")
        .get(curr.id);
    }
    if (!targetCurrVer) {
      fail(422, 'CURRICULUM_VERSION_MISSING', 'Khung chương trình chưa có Snapshot phiên bản chính thức. Vui lòng ban hành lại để tạo Snapshot.');
    }
  } else {
    if (!cohortRow) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy lớp khóa học.');
    curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(cohortRow.curriculum_id);
    if (!curr) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình gốc của lớp khóa học.');

    const pinVerId = curriculumVersionId || cohortRow.curriculum_version_id;
    if (!pinVerId) {
      fail(422, 'COHORT_VERSION_NOT_PINNED', 'Lớp khóa học dữ liệu cũ chưa gắn phiên bản Khung chương trình. Vui lòng rà soát & backfill phiên bản trước khi sinh lớp.');
    }
    targetCurrVer = await db
      .prepare("SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ?")
      .get(pinVerId, curr.id);
    if (!targetCurrVer || targetCurrVer.status !== 'PUBLISHED') {
      fail(422, 'CURRICULUM_VERSION_NOT_PUBLISHED', 'Phiên bản Khung chương trình đã gắn không hợp lệ hoặc chưa ở trạng thái ban hành.');
    }
  }

  const snapshot = safeJson(targetCurrVer.snapshot_json, null);
  const snapSubjects = Array.isArray(snapshot?.subjects) ? snapshot.subjects : [];
  if (shouldGenerateClasses && snapSubjects.length === 0) {
    fail(422, 'CURRICULUM_EMPTY', 'Snapshot phiên bản Khung chương trình không có môn học nào để sinh lớp.');
  }

  // Validate dữ liệu đầu vào trước khi mở transaction
  let cohortCode = cohortRow?.code;
  let cohortTitle = cohortRow?.title;
  let cohortStart = cohortRow?.start_date || null;
  let cohortEnd = cohortRow?.end_date || null;
  let cohortMaxStudents = cohortRow?.max_students || 35;
  let cohortDelivery = cohortRow?.delivery_mode || 'HYBRID';
  let cohortSemester = cohortRow?.semester || 'Đợt 1';
  let cohortYear = cohortRow?.academic_year || `${new Date().getUTCFullYear()}`;
  let cohortLocation = cohortRow?.location_note || '';
  let cohortDeptId = cohortRow?.department_id || curr.department_id || user.department_id || 'khoi_5';
  let cohortStatus = cohortRow?.status || 'ACTIVE';
  let coordId = cohortRow?.coordinator_id || user.id;
  let coordName = cohortRow?.coordinator_name || user.full_name;

  if (isCreateMode) {
    cohortCode = text(body, 'code', { required: true, max: 40, label: 'mã lớp khóa học' }).toUpperCase();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/.test(cohortCode)) {
      fail(422, 'VALIDATION_ERROR', 'Mã lớp khóa học chỉ gồm chữ, số, dấu chấm, gạch ngang.');
    }
    if (await db.prepare('SELECT 1 FROM program_cohorts WHERE UPPER(code) = ?').get(cohortCode)) {
      fail(409, 'COHORT_CODE_EXISTS', `Mã lớp khóa học "${cohortCode}" đã tồn tại.`);
    }
    cohortTitle = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên lớp khóa học' });
    cohortStart = dateField(body, 'start_date', { label: 'ngày khai giảng' }) || (isWizardRichMode ? vnDate() : null);
    cohortEnd = dateField(body, 'end_date', { label: 'ngày kết thúc' }) || null;
    if (cohortStart && cohortEnd && cohortEnd < cohortStart) {
      fail(422, 'INVALID_DATE_RANGE', 'Ngày kết thúc phải sau hoặc bằng ngày khai giảng.');
    }
    cohortMaxStudents = intField(body, 'max_students', { min: 1, max: 2000, label: 'sĩ số tối đa' }) || (isWizardRichMode ? 35 : null);
    cohortDelivery = oneOf(body, 'delivery_mode', ['OFFLINE', 'ONLINE', 'HYBRID'], { fallback: snapshot?.delivery_mode || curr.delivery_mode || 'HYBRID', label: 'hình thức' });
    cohortSemester = text(body, 'semester', { max: 64, label: 'học kỳ' }) || text(body, 'intake_term', { max: 64, label: 'đợt tuyển sinh' }) || 'Đợt 1';
    cohortYear = text(body, 'academic_year', { max: 64, label: 'niên khóa' }) || `${new Date().getUTCFullYear()}`;
    cohortLocation = text(body, 'location_note', { max: 300, label: 'địa điểm' }) || '';
    cohortDeptId = body.department_id || curr.department_id || user.department_id || 'khoi_5';
    cohortStatus = oneOf(body, 'status', ['DRAFT', 'ACTIVE'], { fallback: 'ACTIVE', label: 'trạng thái' });

    if (body.coordinator_id) {
      const coord = await db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(body.coordinator_id);
      if (coord) {
        coordId = coord.id;
        coordName = coord.full_name;
      }
    }
  }

  const defaultCampusRow = body.campus_id
    ? null
    : await db.prepare('SELECT id FROM campuses WHERE is_active = 1 ORDER BY code, id LIMIT 1').get();
  const campusId = body.campus_id || defaultCampusRow?.id || null;
  const defaultClassroomId = body.classroom_id || null;
  const publishScheduleNow = Boolean(body.publish_schedule);

  const cohortId = isCreateMode ? `coh_${crypto.randomBytes(5).toString('hex')}` : cohortRow.id;
  const tuitionSnapshot = Number(snapshot?.final_tuition_fee ?? curr.final_tuition_fee ?? 0);
  const now = nowIso();

  const createdClasses = [];
  const skippedClasses = [];
  let syncSummary = { classes_synced: 0, added: 0, reactivated: 0, dropped: 0 };
  let totalDraftSessions = 0;
  let totalDraftAssignments = 0;
  let resolvedAssignments = 0;

  await tx(db, async () => {
    if (isCreateMode) {
      await db.prepare(
        `INSERT INTO program_cohorts (
           id, curriculum_id, curriculum_version_id, curriculum_version_number, curriculum_version_label,
           version_pin_status, tuition_fee_snapshot,
           code, title, academic_year, semester, start_date, end_date, delivery_mode, location_note,
           coordinator_id, coordinator_name, max_students, department_id, status, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'PINNED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        cohortId,
        curr.id,
        targetCurrVer.id,
        targetCurrVer.version_number,
        targetCurrVer.version_label,
        tuitionSnapshot,
        cohortCode,
        cohortTitle,
        cohortYear,
        cohortSemester,
        cohortStart,
        cohortEnd,
        cohortDelivery,
        cohortLocation,
        coordId,
        coordName,
        cohortMaxStudents,
        cohortDeptId,
        cohortStatus,
        user.id,
        now,
        now
      );

      await logCohortAudit(db, cohortId, 'COHORT_CREATED', null, {
        curriculum_id: curr.id,
        curriculum_version_id: targetCurrVer.id,
        curriculum_version_label: targetCurrVer.version_label,
        tuition_fee_snapshot: tuitionSnapshot,
      }, user);

      await snapshotCohortOutcomeConfig(db, cohortId, curr.id, targetCurrVer.id, snapshot, user.id, now);
    }

    if (shouldGenerateClasses) {
      const qs = body.quick_schedule && typeof body.quick_schedule === 'object' ? body.quick_schedule : null;
      const anchorStartDate = cohortStart || vnDate();
      let rollingCursorMs = Date.parse(`${anchorStartDate}T12:00:00+07:00`);

      for (const s of snapSubjects) {
        if (!isCreateMode) {
          const already = await db
            .prepare("SELECT id FROM subject_classes WHERE cohort_id = ? AND course_id = ? AND status NOT IN ('ARCHIVED','CANCELLED')")
            .get(cohortId, s.course_id);
          if (already) {
            skippedClasses.push({ course_id: s.course_id, course_code: s.course_code || s.code, reason: 'ALREADY_LINKED' });
            continue;
          }
        }

        const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(s.course_id);
        if (!crs) {
          fail(422, 'SUBJECT_COURSE_MISSING', `Môn học "${s.course_code || s.course_id}" trong Snapshot không còn tồn tại trong hệ thống.`);
        }

        // Bắt buộc dùng đúng course_version_id đã ghim trong Snapshot (tuyệt đối không tự ý phát hành hộ)
        const pinnedCvId = s.course_version_id || null;
        let resolvedCv = pinnedCvId
          ? await db.prepare("SELECT * FROM course_versions WHERE id = ? AND course_id = ? AND status = 'PUBLISHED'").get(pinnedCvId, crs.id)
          : null;
        if (!resolvedCv && !pinnedCvId) {
          resolvedCv = await db
            .prepare("SELECT * FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1")
            .get(crs.id);
        }
        if (!resolvedCv) {
          fail(
            422,
            'SUBJECT_VERSION_NOT_PUBLISHED',
            `Môn học "${crs.code} – ${crs.title}" chưa có phiên bản chính thức đã phát hành. Giao dịch đã được hoàn tác an toàn.`
          );
        }

        const courseSnapObj = safeJson(resolvedCv.snapshot_json, {});
        const assessComps = Array.isArray(s.assessment_components) && s.assessment_components.length
          ? s.assessment_components
          : (Array.isArray(courseSnapObj.assessment_components) && courseSnapObj.assessment_components.length
              ? courseSnapObj.assessment_components
              : await db.prepare('SELECT code, title, weight_pct, source_type, is_mandatory FROM course_assessment_components WHERE course_id = ? ORDER BY sort_order').all(crs.id));

        const clsCfg = body?.class_configs && typeof body.class_configs === 'object' ? (body.class_configs[crs.id] || {}) : {};
        const instrId = clsCfg.instructor_id || body?.instructor_overrides?.[crs.id] || s.instructor_id || crs.instructor_id;
        const instrRow = instrId ? await db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(instrId) : null;
        const reqRoomType = ROOM_TYPES.includes(clsCfg.required_room_type) ? clsCfg.required_room_type : (s.required_room_type || crs.required_room_type || 'THEORY_ROOM');
        const taIds = Array.isArray(clsCfg.ta_ids) ? clsCfg.ta_ids.filter(Boolean) : [];
        const taRows = (await mapAsync(taIds, async (tid) => await db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(tid))).filter(Boolean);

        let clsCode = `${cohortCode.slice(0, 14)}-${(s.course_code || crs.code).slice(0, 14)}`.toUpperCase();
        if (await db.prepare('SELECT 1 FROM subject_classes WHERE UPPER(code) = ?').get(clsCode)) {
          clsCode = `${clsCode}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`.slice(0, 40);
        }
        const clsId = `sc_${crypto.randomBytes(5).toString('hex')}`;
        const plannedPeriods = Number(s.planned_periods ?? s.periods ?? 30);
        const initialClassStatus = isCreateMode && cohortStatus === 'DRAFT' ? 'DRAFT' : 'ACTIVE';

        await db.prepare(
          `INSERT INTO subject_classes (
             id, course_id, cohort_id, class_origin, course_version_id, course_version_number,
             curriculum_version_id, version_pin_status, required_room_type, assessment_components_json, planned_periods,
             code, title, subject, description, instructor_name, ta_names_json,
             schedule_text, room, student_count, start_date, end_date, max_students, delivery_mode, status,
             department_id, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, 'COHORT_LINKED', ?, ?, ?, 'PINNED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          clsId,
          crs.id,
          cohortId,
          resolvedCv.id,
          resolvedCv.version_number,
          targetCurrVer.id,
          reqRoomType,
          JSON.stringify(assessComps),
          plannedPeriods,
          clsCode,
          `${crs.title} – ${cohortCode}`,
          crs.subject || crs.title,
          `Lớp môn học thuộc ${cohortTitle}`,
          instrRow?.full_name || crs.instructor_name || '',
          JSON.stringify(taRows.map((t) => t.full_name)),
          isWizardRichMode ? '' : (cohortSemester || ''),
          isWizardRichMode ? '' : (cohortLocation || ''),
          cohortStart,
          cohortEnd,
          cohortMaxStudents,
          cohortDelivery,
          initialClassStatus,
          cohortDeptId || crs.department_id,
          user.id,
          now,
          now
        );

        if (instrRow) {
          await db.prepare(
            `INSERT INTO teaching_staff_assignments (id, subject_class_id, user_id, staff_role, permissions_json, is_active, assigned_by, created_at, updated_at)
             VALUES (?, ?, ?, 'PRIMARY_INSTRUCTOR', '{"can_manage_materials":true,"can_take_attendance":true}', 1, ?, ?, ?)`
          ).run(crypto.randomUUID(), clsId, instrRow.id, user.id, now, now);
        }
        for (const ta of taRows) {
          await db.prepare(
            `INSERT INTO teaching_staff_assignments (id, subject_class_id, user_id, staff_role, permissions_json, is_active, assigned_by, created_at, updated_at)
             VALUES (?, ?, ?, 'TEACHING_ASSISTANT', '{"can_manage_materials":true,"can_take_attendance":true}', 1, ?, ?, ?) ON CONFLICT DO NOTHING`
          ).run(crypto.randomUUID(), clsId, ta.id, user.id, now, now);
        }

        const inheritedRes = await inheritCourseTemplatesToClass(
          db,
          {
            id: clsId,
            course_id: crs.id,
            cohort_id: cohortId,
            course_version_id: resolvedCv.id,
            start_date: cohortStart,
            end_date: cohortEnd,
          },
          user,
          { courseSnapshot: courseSnapObj }
        );
        totalDraftAssignments += Number(inheritedRes?.assignments_inherited || 0);

        if (isWizardRichMode) {

          let plans = Array.isArray(s.session_plans) && s.session_plans.length
            ? s.session_plans
            : await getEffectiveSessionPlan(db, crs.id, curr.id);
          if (!plans.length && Array.isArray(courseSnapObj.session_plan) && courseSnapObj.session_plan.length) {
            plans = courseSnapObj.session_plan.map((sp) => ({
              ...sp,
              lesson_ids: safeJson(sp.lesson_ids_json, sp.lesson_ids || []),
            }));
          }
          if (!plans.length && Array.isArray(courseSnapObj.lessons) && courseSnapObj.lessons.length) {
            const minsPerPeriod = Math.max(15, Number(courseSnapObj.course?.minutes_per_period || s.minutes_per_period || 45));
            plans = courseSnapObj.lessons.map((l, idx) => {
              const dur = Math.max(minsPerPeriod, Number(l.duration_minutes || minsPerPeriod * 2));
              return {
                session_order: idx + 1,
                title: `Buổi ${idx + 1}: ${l.title}`,
                duration_minutes: dur,
                periods_count: Math.max(1, Math.round((dur / minsPerPeriod) * 10) / 10),
                delivery_mode: reqRoomType === 'ONLINE' ? 'ONLINE' : 'OFFLINE',
                required_room_type: reqRoomType,
                lesson_ids: [l.id],
                note: crs.title,
              };
            });
          }

          const effQs = clsCfg.quick_schedule && typeof clsCfg.quick_schedule === 'object' ? clsCfg.quick_schedule : qs;
          const startTime = effQs?.start_time ? timeField(effQs, 'start_time', { label: 'giờ bắt đầu' }) : '18:30';
          const endTime = effQs?.end_time ? timeField(effQs, 'end_time', { label: 'giờ kết thúc' }) : '20:00';
          const schedMode = effQs?.recurrence_mode === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY';
          const weekdays = Array.isArray(effQs?.weekdays) && effQs.weekdays.length ? effQs.weekdays.map(Number) : [1, 3, 5];
          const monthDays = Array.isArray(effQs?.month_days) && effQs.month_days.length ? effQs.month_days.map(Number) : [5, 15, 25];

          const matchedRoom = (clsCfg.classroom_id || defaultClassroomId)
            ? await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(clsCfg.classroom_id || defaultClassroomId)
            : await db.prepare('SELECT * FROM classrooms WHERE campus_id = ? AND room_type = ? AND capacity >= ? ORDER BY capacity ASC LIMIT 1')
                .get(campusId, reqRoomType, cohortMaxStudents || 35);

          for (const plan of plans) {
            let pickedDateStr = anchorStartDate;
            if (effQs && effQs.enabled !== false) {
              for (let guard = 0; guard < 500; guard++) {
                const d = new Date(rollingCursorMs);
                const dStr = vnDate(d);
                const wd = d.getUTCDay();
                const dom = Number(dStr.slice(8, 10));
                const matchesPattern = schedMode === 'MONTHLY' ? monthDays.includes(dom) : weekdays.includes(wd);
                rollingCursorMs += 86400000;
                if (matchesPattern && !await isHolidayDate(db, dStr, campusId)) {
                  pickedDateStr = dStr;
                  break;
                }
              }
            } else {
              pickedDateStr = vnDate(new Date(rollingCursorMs));
              rollingCursorMs += 7 * 86400000;
            }

            const sesId = `ses_${crypto.randomBytes(5).toString('hex')}`;
            const schedState = effQs && effQs.enabled !== false
              ? (publishScheduleNow ? 'PUBLISHED' : 'DRAFT')
              : 'UNSCHEDULED';

            const planLessonIds = Array.isArray(plan.lesson_ids) ? plan.lesson_ids : safeJson(plan.lesson_ids_json, []);
            await insertClassSession(db, {
              session_id: sesId,
              subject_class_id: clsId,
              subject_class_code: clsCode,
              subject_title: `${crs.title} – ${cohortCode}`,
              session_title: plan.title,
              scheduled_start_at: vnDateTime(pickedDateStr, startTime),
              scheduled_end_at: vnDateTime(pickedDateStr, endTime),
              instructor_id: instrRow?.id || '',
              instructor_name: instrRow?.full_name || '',
              room_or_link: matchedRoom?.name || '',
              delivery_mode: plan.delivery_mode || cohortDelivery,
              teaching_content: plan.note || crs.title,
              created_by: user.id,
            });

            await db.prepare(
              `UPDATE sessions SET
                 campus_id = ?, classroom_id = ?, schedule_state = ?, planned_periods = ?,
                 actual_instructor_id = ?, actual_instructor_name = ?, hour_category = ?
               WHERE session_id = ?`
            ).run(
              campusId,
              matchedRoom?.id || null,
              schedState,
              Number(plan.periods_count || 2),
              instrRow?.id || null,
              instrRow?.full_name || '',
              reqRoomType === 'COMPUTER_LAB' ? 'PRACTICE' : reqRoomType === 'ONLINE' ? 'ONLINE' : 'THEORY',
              sesId
            );

            for (const [lIdx, lid] of planLessonIds.entries()) {
              if (await db.prepare('SELECT 1 FROM lessons WHERE id = ?').get(lid)) {
                await db.prepare('INSERT INTO session_lessons (session_id, lesson_id, sort_order) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
                  .run(sesId, lid, (lIdx + 1) * 10);
              }
            }
            totalDraftSessions++;
          }

          if (publishScheduleNow) {
            resolvedAssignments += await resolveRelativeAssignmentDueDates(db, clsId);
          }
        }

        createdClasses.push({
          id: clsId,
          code: clsCode,
          course_id: crs.id,
          course_title: crs.title,
          course_version_id: resolvedCv.id,
          course_version_number: resolvedCv.version_number,
          curriculum_version_id: targetCurrVer.id,
        });
      }
    }

    if (isWizardRichMode && Array.isArray(body.student_identifiers) && body.student_identifiers.length > 0) {
      for (const raw of body.student_identifiers) {
        const key = String(raw).trim();
        if (!key) continue;
        const st = await db.prepare('SELECT * FROM users WHERE id = ? OR UPPER(code) = UPPER(?) OR LOWER(email) = LOWER(?)').get(key, key, key);
        if (st && JSON.parse(st.roles_json || '[]').includes('STUDENT')) {
          await db.prepare(
            `INSERT INTO cohort_enrollments (id, cohort_id, student_id, status, enrolled_at, note, updated_by)
             VALUES (?, ?, ?, 'ACTIVE', ?, 'Ghi danh khi khởi tạo khóa học', ?) ON CONFLICT DO NOTHING`
          ).run(crypto.randomUUID(), cohortId, st.id, now, user.id);
        }
      }
    }

    if (shouldGenerateClasses && typeof syncCohortRoster === 'function') {
      syncSummary = await syncCohortRoster(db, cohortId, user);
    }

    if (!isCreateMode && shouldGenerateClasses) {
      await logCohortAudit(db, cohortId, 'CLASSES_GENERATED', null, {
        created_count: createdClasses.length,
        curriculum_version_id: targetCurrVer.id,
        sync: syncSummary,
      }, user);
    } else if (isWizardRichMode) {
      await logCohortAudit(db, cohortId, 'COHORT_WIZARD_INITIALIZED', null, {
        curriculum_version_id: targetCurrVer.id,
        classes: createdClasses.length,
        sessions: totalDraftSessions,
        assignments: totalDraftAssignments,
        published: publishScheduleNow,
      }, user);
    }
  });

  return {
    cohort_id: cohortId,
    code: cohortCode,
    title: cohortTitle,
    curriculum_id: curr.id,
    curriculum_version_id: targetCurrVer.id,
    curriculum_version_number: targetCurrVer.version_number,
    curriculum_version_label: targetCurrVer.version_label,
    tuition_fee_snapshot: tuitionSnapshot,
    classes: createdClasses,
    skipped: skippedClasses,
    sync_summary: syncSummary,
    sessions_created: totalDraftSessions,
    assignments_copied: totalDraftAssignments,
    assignments_due_resolved: resolvedAssignments,
    schedule_published: publishScheduleNow,
  };
}

/** Rà soát dữ liệu Lớp khóa học / Lớp môn học thiếu phiên bản Snapshot và đề xuất backfill an toàn theo bằng chứng lịch sử. */
export async function inspectLegacyVersioning(db, user) {
  const deptWhereCoh = isAdmin(user) ? '1=1' : (user.department_id ? 'pc.department_id = ?' : '1=0');
  const deptParamsCoh = isAdmin(user) ? [] : (user.department_id ? [user.department_id] : []);
  const cohorts = await db
    .prepare(
      `SELECT pc.*, c.code AS curriculum_code, c.title AS curriculum_title
       FROM program_cohorts pc
       LEFT JOIN curricula c ON c.id = pc.curriculum_id
       WHERE ${deptWhereCoh}
         AND (pc.curriculum_version_id IS NULL OR pc.version_pin_status IN ('LEGACY_NEEDS_REVIEW', 'BACKFILLED'))
       ORDER BY pc.created_at DESC`
    )
    .all(...deptParamsCoh);

  const cohortsReport = [];
  for (const ch of cohorts) {
    const publishedVers = await db
      .prepare("SELECT id, version_number, version_label, published_at FROM curriculum_versions WHERE curriculum_id = ? AND status = 'PUBLISHED' ORDER BY version_number ASC")
      .all(ch.curriculum_id);
    const createdBefore = publishedVers.filter((v) => !v.published_at || !ch.created_at || v.published_at <= ch.created_at);
    cohortsReport.push({
      id: ch.id,
      code: ch.code,
      title: ch.title,
      curriculum_id: ch.curriculum_id,
      curriculum_code: ch.curriculum_code,
      curriculum_version_id: ch.curriculum_version_id || null,
      version_pin_status: ch.version_pin_status || (ch.curriculum_version_id ? 'BACKFILLED' : 'LEGACY_NEEDS_REVIEW'),
      created_at: ch.created_at,
      candidate_versions: publishedVers,
      exact_safe_candidate_id: !ch.curriculum_version_id && createdBefore.length === 1 ? createdBefore[0].id : null,
    });
  }

  const deptWhereCls = isAdmin(user) ? '1=1' : (user.department_id ? 'sc.department_id = ?' : '1=0');
  const deptParamsCls = isAdmin(user) ? [] : (user.department_id ? [user.department_id] : []);
  const classes = await db
    .prepare(
      `SELECT sc.*, c.code AS course_code, c.title AS course_title
       FROM subject_classes sc
       LEFT JOIN courses c ON c.id = sc.course_id
       WHERE ${deptWhereCls}
         AND sc.course_id IS NOT NULL
         AND (sc.course_version_id IS NULL OR (sc.cohort_id IS NOT NULL AND sc.curriculum_version_id IS NULL) OR sc.version_pin_status IN ('LEGACY_NEEDS_REVIEW', 'LEGACY_LIVE_STUDIO', 'BACKFILLED'))
       ORDER BY sc.created_at DESC`
    )
    .all(...deptParamsCls);

  const classesReport = [];
  for (const sc of classes) {
    const courseVers = await db
      .prepare("SELECT id, version_number, version_label, published_at FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED' ORDER BY version_number ASC")
      .all(sc.course_id);
    const createdBefore = courseVers.filter((v) => !v.published_at || !sc.created_at || v.published_at <= sc.created_at);
    classesReport.push({
      id: sc.id,
      code: sc.code,
      title: sc.title,
      cohort_id: sc.cohort_id || null,
      course_id: sc.course_id,
      course_code: sc.course_code,
      course_version_id: sc.course_version_id || null,
      curriculum_version_id: sc.curriculum_version_id || null,
      version_pin_status: sc.version_pin_status || (!sc.course_version_id ? 'LEGACY_NEEDS_REVIEW' : 'PINNED'),
      created_at: sc.created_at,
      candidate_versions: courseVers,
      exact_safe_candidate_id: !sc.course_version_id && createdBefore.length === 1 && sc.version_pin_status !== 'LEGACY_LIVE_STUDIO' ? createdBefore[0].id : null,
    });
  }

  return {
    summary: {
      cohorts_needs_review: cohortsReport.filter((x) => x.version_pin_status === 'LEGACY_NEEDS_REVIEW').length,
      cohorts_backfilled: cohortsReport.filter((x) => x.version_pin_status === 'BACKFILLED').length,
      classes_needs_review: classesReport.filter((x) => x.version_pin_status === 'LEGACY_NEEDS_REVIEW').length,
      classes_live_studio: classesReport.filter((x) => x.version_pin_status === 'LEGACY_LIVE_STUDIO').length,
      classes_backfilled: classesReport.filter((x) => x.version_pin_status === 'BACKFILLED').length,
    },
    cohorts: cohortsReport,
    classes: classesReport,
  };
}

/** Backfill phiên bản an toàn kèm nhật ký: chỉ tự động gán nếu có đúng 1 bằng chứng phiên bản lịch sử trước thời điểm tạo, còn lại yêu cầu xác nhận thủ công. */
export async function backfillLegacyVersioning(db, user, body = {}) {
  const mode = body.mode === 'MANUAL' ? 'MANUAL' : 'SAFE_EXACT_ONLY';
  const updatedCohorts = [];
  const updatedClasses = [];
  const skippedNeedsReview = [];
  const now = nowIso();

  await tx(db, async () => {
    if (mode === 'SAFE_EXACT_ONLY') {
      const report = await inspectLegacyVersioning(db, user);
      for (const ch of report.cohorts) {
        if (ch.version_pin_status !== 'LEGACY_NEEDS_REVIEW') continue;
        if (!ch.exact_safe_candidate_id) {
          skippedNeedsReview.push({ entity_type: 'COHORT', id: ch.id, code: ch.code, reason: 'AMBIGUOUS_OR_NO_PRIOR_VERSION' });
          continue;
        }
        const ver = await db.prepare('SELECT id, version_number, version_label FROM curriculum_versions WHERE id = ?').get(ch.exact_safe_candidate_id);
        await db.prepare(
          `UPDATE program_cohorts SET curriculum_version_id = ?, curriculum_version_number = ?, curriculum_version_label = ?, version_pin_status = 'BACKFILLED', updated_at = ?
           WHERE id = ?`
        ).run(ver.id, ver.version_number, ver.version_label, now, ch.id);
        await logCohortAudit(db, ch.id, 'CURRICULUM_VERSION_BACKFILLED', null, {
          curriculum_version_id: ver.id,
          version_label: ver.version_label,
          evidence: 'single_prior_published_version',
        }, user);
        updatedCohorts.push(ch.id);
      }

      for (const cls of report.classes) {
        if (cls.version_pin_status !== 'LEGACY_NEEDS_REVIEW') continue;
        if (!cls.exact_safe_candidate_id) {
          skippedNeedsReview.push({ entity_type: 'CLASS', id: cls.id, code: cls.code, reason: 'AMBIGUOUS_OR_NO_PRIOR_VERSION' });
          continue;
        }
        const cv = await db.prepare('SELECT id, version_number FROM course_versions WHERE id = ?').get(cls.exact_safe_candidate_id);
        await db.prepare(
          `UPDATE subject_classes SET course_version_id = ?, course_version_number = ?, version_pin_status = 'BACKFILLED', updated_at = ?
           WHERE id = ?`
        ).run(cv.id, cv.version_number, now, cls.id);
        await db.prepare(
          `INSERT INTO class_version_upgrade_logs (id, subject_class_id, from_version_id, to_version_id, upgrade_reason, upgraded_by, upgraded_by_name, upgraded_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`
        ).run(crypto.randomUUID(), cls.id, cv.id, 'Backfill an toàn từ duy nhất phiên bản lịch sử trước ngày mở lớp', user.id, user.full_name, now);
        updatedClasses.push(cls.id);
      }
      return;
    }

    const resolutions = Array.isArray(body.resolutions) ? body.resolutions : [];
    for (const r of resolutions) {
      const targetId = String(r?.id || '');
      const verId = String(r?.version_id || '');
      if (!targetId || !verId) continue;
      if (r.entity_type === 'COHORT') {
        const ch = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(targetId);
        if (!ch) fail(404, 'COHORT_NOT_FOUND', `Không tìm thấy lớp khóa học (${targetId}).`);
        requireApprovePermission(user, ch.department_id);
        const ver = await db.prepare("SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ? AND status = 'PUBLISHED'").get(verId, ch.curriculum_id);
        if (!ver) fail(422, 'CURRICULUM_VERSION_NOT_FOUND', 'Phiên bản Khung chương trình không khớp hoặc chưa ban hành.');
        await db.prepare(
          `UPDATE program_cohorts SET curriculum_version_id = ?, curriculum_version_number = ?, curriculum_version_label = ?, version_pin_status = 'BACKFILLED', updated_at = ?
           WHERE id = ?`
        ).run(ver.id, ver.version_number, ver.version_label, now, ch.id);
        await logCohortAudit(db, ch.id, 'CURRICULUM_VERSION_BACKFILLED', null, {
          curriculum_version_id: ver.id,
          version_label: ver.version_label,
          note: r.note || 'Đối soát thủ công bởi quản trị/giáo vụ',
        }, user);
        updatedCohorts.push(ch.id);
      } else if (r.entity_type === 'CLASS') {
        const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(targetId);
        if (!cls || !cls.course_id) fail(404, 'CLASS_NOT_FOUND', `Không tìm thấy lớp môn học hợp lệ (${targetId}).`);
        requireApprovePermission(user, cls.department_id);
        const cv = await db.prepare("SELECT * FROM course_versions WHERE id = ? AND course_id = ? AND status = 'PUBLISHED'").get(verId, cls.course_id);
        if (!cv) fail(422, 'VERSION_NOT_FOUND', 'Phiên bản môn học không khớp hoặc chưa ban hành.');
        await db.prepare(
          `UPDATE subject_classes SET course_version_id = ?, course_version_number = ?, version_pin_status = 'BACKFILLED', updated_at = ?
           WHERE id = ?`
        ).run(cv.id, cv.version_number, now, cls.id);
        await db.prepare(
          `INSERT INTO class_version_upgrade_logs (id, subject_class_id, from_version_id, to_version_id, upgrade_reason, upgraded_by, upgraded_by_name, upgraded_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`
        ).run(crypto.randomUUID(), cls.id, cv.id, r.note || 'Backfill thủ công sau rà soát dữ liệu cũ', user.id, user.full_name, now);
        updatedClasses.push(cls.id);
      }
    }
  });

  return {
    mode,
    updated_cohorts: updatedCohorts,
    updated_classes: updatedClasses,
    skipped_needs_review: skippedNeedsReview,
  };
}

// =========================================================================
// PHASE 2 — DỊCH VỤ VÒNG ĐỜI MÔN HỌC & SNAPSHOT PHIÊN BẢN BẤT BIẾN
// =========================================================================

/** Tạo bản nháp mới cho Môn học từ phiên bản đang ban hành (giữ nguyên các course_versions cũ). */
export async function createCourseDraftFromPublished(db, course, user, { versionLabel = null } = {}) {
  const now = nowIso();
  const nextLabel = versionLabel || nextVersionLabel(course.version_code || 'v2026.1');
  let baseVerId = course.published_version_id || null;
  if (!baseVerId) {
    const latest = await db
      .prepare("SELECT id FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1")
      .get(course.id);
    baseVerId = latest?.id || null;
  }

  await tx(db, async () => {
    if (!baseVerId && getEffectiveCourseLifecycle(course) === 'PUBLISHED') {
      const snap = await buildCourseSnapshotPayload(db, course.id);
      const verId = `cver_${crypto.randomBytes(5).toString('hex')}`;
      const maxVer = (await db.prepare('SELECT COALESCE(MAX(version_number), 0) m FROM course_versions WHERE course_id = ?').get(course.id)).m;
      await db
        .prepare(
          `INSERT INTO course_versions (id, course_id, version_number, version_label, status, snapshot_json, changelog_note, published_by, published_by_name, published_at)
           VALUES (?, ?, ?, ?, 'PUBLISHED', ?, 'Chụp bản lưu tự động trước khi mở nháp mới', ?, ?, ?)`
        )
        .run(verId, course.id, maxVer + 1, course.version_code || 'v2026.1', JSON.stringify(snap), user?.id || null, user?.full_name || 'Hệ thống', now);
      await freezeCourseClosSnapshot(db, course.id, verId, now);
      baseVerId = verId;
    }

    await db
      .prepare(
        `UPDATE courses SET
           lifecycle_status = 'DRAFT',
           status = 'DRAFT',
           version_code = ?,
           published_version_id = COALESCE(published_version_id, ?),
           draft_source_version_id = ?,
           updated_at = ?
         WHERE id = ?`
      )
      .run(nextLabel, baseVerId, baseVerId, now, course.id);
  });

  return {
    id: course.id,
    lifecycle_status: 'DRAFT',
    status: 'DRAFT',
    version_code: nextLabel,
    published_version_id: baseVerId,
    draft_source_version_id: baseVerId,
  };
}

/** Hợp nhất xuất bản snapshot phiên bản môn học bất biến + đóng băng `course_clos`. */
export async function publishCourseVersionSnapshot(db, course, user, {
  versionLabel = null,
  changelogNote = '',
  idPrefix = 'cver_',
  strictPublishedLessons = false,
  updateLifecycle = true,
  requireOfficialAssets = false,
} = {}) {
  if (getEffectiveCourseLifecycle(course) === 'DEPRECATED') {
    fail(409, 'COURSE_DEPRECATED', 'Không thể phát hành phiên bản vì Môn học đã ngừng áp dụng.');
  }
  if (requireOfficialAssets) {
    await assertCourseAssetsOfficialForPublish(db, course.id);
  }
  const comps = await db.prepare('SELECT weight_pct FROM course_assessment_components WHERE course_id = ?').all(course.id);
  if (comps.length > 0) {
    const sum = comps.reduce((s, c) => s + Number(c.weight_pct || 0), 0);
    if (Math.abs(sum - 100) >= 0.01) {
      fail(422, 'ASSESSMENT_WEIGHT_INVALID', `Tổng trọng số đầu điểm phải bằng 100% trước khi ban hành (hiện tại ${sum}%).`);
    }
  }

  const snap = await buildCourseSnapshotPayload(db, course.id);
  if (strictPublishedLessons && (!snap || !Array.isArray(snap.lessons) || snap.lessons.length === 0)) {
    fail(422, 'NO_PUBLISHED_LESSONS', 'Cần ít nhất 1 chương và 1 bài học đã xuất bản trước khi phát hành phiên bản môn học (Snapshot).');
  }

  const now = nowIso();
  const maxVer = (await db.prepare('SELECT COALESCE(MAX(version_number), 0) m FROM course_versions WHERE course_id = ?').get(course.id)).m;
  const nextNum = maxVer + 1;
  const verLabel = versionLabel || course.version_code || `v2026.${nextNum}`;
  const note = changelogNote || `Ban hành ${verLabel}`;
  const verId = `${idPrefix}${crypto.randomBytes(6).toString('hex')}`;

  let frozenClos = [];
  await tx(db, async () => {
    await db
      .prepare(
        `INSERT INTO course_versions (id, course_id, version_number, version_label, status, snapshot_json, changelog_note, published_by, published_by_name, published_at)
         VALUES (?, ?, ?, ?, 'PUBLISHED', ?, ?, ?, ?, ?)`
      )
      .run(verId, course.id, nextNum, verLabel, JSON.stringify(snap || {}), note, user.id, user.full_name || 'Hệ thống', now);

    frozenClos = await freezeCourseClosSnapshot(db, course.id, verId, now);
    if (snap && frozenClos.length > 0) {
      const frozenClosPayload = frozenClos.map((c) => ({
        id: c.id,
        source_clo_id: c.source_clo_id,
        code: c.code,
        title: c.title,
        description: c.description,
        bloom_level: c.bloom_level,
        assessment_level: c.assessment_level,
        evidence: c.evidence,
        group_id: c.group_id || null,
        eval_method: c.eval_method || null,
        pass_threshold_pct: c.pass_threshold_pct ?? null,
        is_required: c.is_required ?? null,
        status: c.status || 'ACTIVE',
        sort_order: c.sort_order,
      }));
      const enrichedSnap = {
        ...snap,
        course: { ...snap.course, clos: frozenClosPayload },
        clos: frozenClosPayload,
      };
      await db.prepare('UPDATE course_versions SET snapshot_json = ? WHERE id = ?').run(JSON.stringify(enrichedSnap), verId);
    }

    if (updateLifecycle) {
      await db
        .prepare("UPDATE courses SET lifecycle_status = 'PUBLISHED', status = 'PUBLISHED', version_code = ?, published_version_id = ?, updated_at = ? WHERE id = ?")
        .run(verLabel, verId, now, course.id);
    } else {
      await db
        .prepare('UPDATE courses SET published_version_id = ?, updated_at = ? WHERE id = ?')
        .run(verId, now, course.id);
    }
  });

  return {
    id: verId,
    course_id: course.id,
    version_id: verId,
    version_number: nextNum,
    version_label: verLabel,
    changelog_note: note,
    published_by_name: user.full_name || 'Hệ thống',
    published_at: now,
    lifecycle_status: updateLifecycle ? 'PUBLISHED' : getEffectiveCourseLifecycle(course),
    lessons_count: Array.isArray(snap?.lessons) ? snap.lessons.length : 0,
    chapters_count: Array.isArray(snap?.chapters) ? snap.chapters.length : 0,
    topics_count: Array.isArray(snap?.topics) ? snap.topics.length : 0,
    clos_count: frozenClos.length,
  };
}

/**
 * Xây dựng bản chụp cấu hình Chuẩn đầu ra cho một Khóa học (`cohort_outcome_configs`)
 * từ `curriculum_version_id` (hoặc live curriculum), bảo đảm khóa học đang chạy cô lập khỏi thay đổi sau này.
 */
export async function buildCohortOutcomeConfigPayload(db, curriculumId, curriculumVersionId = null, preloadedSnapshot = null) {
  let snapshot = preloadedSnapshot;
  let versionId = curriculumVersionId;
  if (!snapshot && versionId) {
    const ver = await db
      .prepare('SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ?')
      .get(versionId, curriculumId);
    if (ver) snapshot = safeJson(ver.snapshot_json, null);
  }
  if (!versionId) {
    const latestVer = await db
      .prepare("SELECT * FROM curriculum_versions WHERE curriculum_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1")
      .get(curriculumId);
    if (latestVer) {
      versionId = latestVer.id;
      snapshot = safeJson(latestVer.snapshot_json, snapshot);
    }
  }

  let programRows = versionId
    ? await db
        .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id = ? ORDER BY sort_order, code')
        .all(curriculumId, versionId)
    : [];
  if (programRows.length === 0 && Array.isArray(snapshot?.plos) && snapshot.plos.length > 0) {
    programRows = snapshot.plos;
  }
  if (programRows.length === 0) {
    programRows = await db
      .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order, code')
      .all(curriculumId);
  }

  let rawMappings = versionId
    ? await db
        .prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id = ?')
        .all(curriculumId, versionId)
    : [];
  if (rawMappings.length === 0 && Array.isArray(snapshot?.plo_clo_mappings) && snapshot.plo_clo_mappings.length > 0) {
    rawMappings = snapshot.plo_clo_mappings;
  }
  if (rawMappings.length === 0) {
    rawMappings = await db
      .prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL')
      .all(curriculumId);
  }

  const snapSubjects = Array.isArray(snapshot?.subjects) && snapshot.subjects.length > 0
    ? snapshot.subjects
    : await db
        .prepare(
          `SELECT cs.course_id, c.code AS course_code, c.title AS course_title, cs.is_mandatory, c.published_version_id AS course_version_id
           FROM curriculum_subjects cs JOIN courses c ON c.id = cs.course_id
           WHERE cs.curriculum_id = ? ORDER BY cs.sort_order, c.title`
        )
        .all(curriculumId);

  const subjectOutcomes = [];
  const assessmentLinks = [];
  const seenAssessmentLink = new Set();
  const cloAliasToCanonical = new Map();

  for (const s of snapSubjects) {
    let clos = s.course_version_id
      ? await db.prepare('SELECT * FROM course_clos WHERE course_version_id = ? ORDER BY sort_order, code').all(s.course_version_id)
      : [];
    let resolvedCourseVerId = clos.length > 0 ? s.course_version_id : null;
    if (clos.length === 0) {
      clos = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(s.course_id);
    }

    // Ánh xạ toàn bộ CLO mọi phiên bản của môn học về ID chuẩn (source_clo_id || id) để liên kết từ các snapshot khác phiên bản không bị gãy
    const allCourseClos = await db.prepare('SELECT id, source_clo_id FROM course_clos WHERE course_id = ?').all(s.course_id);
    for (const anyClo of allCourseClos) {
      cloAliasToCanonical.set(anyClo.id, anyClo.source_clo_id || anyClo.id);
    }

    const cloIdsForLinks = [...new Set([...clos.map((cl) => cl.id), ...clos.map((cl) => cl.source_clo_id).filter(Boolean)])];
    let rawOal = [];
    if (cloIdsForLinks.length > 0) {
      const ph = cloIdsForLinks.map(() => '?').join(',');
      rawOal = await db
        .prepare(`SELECT * FROM outcome_assessment_links WHERE outcome_id IN (${ph})`)
        .all(...cloIdsForLinks);
    }

    const sourceIdByDraft = new Map();
    for (const cl of clos) {
      const canonicalId = cl.source_clo_id || cl.id;
      cloAliasToCanonical.set(cl.id, canonicalId);
      if (cl.source_clo_id) cloAliasToCanonical.set(cl.source_clo_id, canonicalId);
      sourceIdByDraft.set(cl.id, canonicalId);
      subjectOutcomes.push({
        id: canonicalId,
        snapshot_id: cl.id,
        source_clo_id: cl.source_clo_id || null,
        course_id: s.course_id,
        course_code: s.course_code || s.code || '',
        course_title: s.course_title || s.title || '',
        course_version_id: resolvedCourseVerId,
        is_course_mandatory: Boolean(s.is_mandatory ?? true),
        code: cl.code,
        title: cl.title || cl.code,
        name: cl.title && cl.title !== cl.code ? cl.title : (cl.description || cl.code),
        description: cl.description || '',
        group_id: cl.group_id || null,
        eval_method: cl.eval_method || null,
        pass_threshold_pct: cl.pass_threshold_pct !== null && cl.pass_threshold_pct !== undefined ? Number(cl.pass_threshold_pct) : null,
        is_required: cl.is_required === null || cl.is_required === undefined ? null : Boolean(cl.is_required),
        status: cl.status || 'ACTIVE',
        sort_order: Number(cl.sort_order || 10),
        is_legacy_unconfigured: !cl.eval_method,
      });
    }

    for (const lnk of rawOal) {
      const canonicalOutcomeId = cloAliasToCanonical.get(lnk.outcome_id) || lnk.outcome_id;
      const k = `${canonicalOutcomeId}:${lnk.source_type}:${lnk.source_id}`;
      if (seenAssessmentLink.has(k)) continue;
      seenAssessmentLink.add(k);
      assessmentLinks.push({
        outcome_id: canonicalOutcomeId,
        course_id: s.course_id,
        source_type: lnk.source_type,
        source_id: lnk.source_id,
      });
    }
  }

  const ploAliasToCanonical = new Map();
  const programOutcomes = programRows.map((p) => {
    const canonicalId = p.source_plo_id || p.id;
    ploAliasToCanonical.set(p.id, canonicalId);
    if (p.source_plo_id) ploAliasToCanonical.set(p.source_plo_id, canonicalId);
    return {
      id: canonicalId,
      snapshot_id: p.id,
      source_plo_id: p.source_plo_id || null,
      curriculum_id: curriculumId,
      code: p.code,
      title: p.title || p.code,
      name: p.title && p.title !== p.code ? p.title : (p.description || p.code),
      description: p.description || '',
      group_id: p.group_id || null,
      aggregation_rule: p.aggregation_rule || null,
      is_required: p.is_required === null || p.is_required === undefined ? null : Boolean(p.is_required),
      status: p.status || 'ACTIVE',
      sort_order: Number(p.sort_order || 10),
      is_legacy_unconfigured: !p.aggregation_rule,
    };
  });

  const programSubjectLinks = [];
  const seenPs = new Set();
  for (const m of rawMappings) {
    const pId = ploAliasToCanonical.get(m.plo_id) || m.plo_id;
    const cId = cloAliasToCanonical.get(m.clo_id) || m.clo_id;
    if (!pId || !cId) continue;
    const key = `${pId}:${cId}`;
    if (seenPs.has(key)) continue;
    seenPs.add(key);
    programSubjectLinks.push({
      program_outcome_id: pId,
      course_id: m.course_id,
      subject_outcome_id: cId,
    });
  }

  return {
    source_curriculum_version_id: versionId || null,
    program_outcomes: programOutcomes,
    subject_outcomes: subjectOutcomes,
    program_subject_links: programSubjectLinks,
    assessment_links: assessmentLinks,
  };
}

/** Lưu hoặc cập nhật bản cấu hình Chuẩn đầu ra gắn riêng cho Khóa học (`cohort_outcome_configs`). */
export async function snapshotCohortOutcomeConfig(db, cohortId, curriculumId, curriculumVersionId = null, preloadedSnapshot = null, actorId = null, now = nowIso()) {
  const payload = await buildCohortOutcomeConfigPayload(db, curriculumId, curriculumVersionId, preloadedSnapshot);
  const existing = await db.prepare('SELECT id FROM cohort_outcome_configs WHERE cohort_id = ?').get(cohortId);
  if (existing) {
    await db.prepare(
      `UPDATE cohort_outcome_configs
       SET source_curriculum_version_id = ?, program_outcomes_json = ?, subject_outcomes_json = ?,
           program_subject_links_json = ?, assessment_links_json = ?, synced_at = ?, synced_by = ?, updated_at = ?
       WHERE cohort_id = ?`
    ).run(
      payload.source_curriculum_version_id,
      JSON.stringify(payload.program_outcomes),
      JSON.stringify(payload.subject_outcomes),
      JSON.stringify(payload.program_subject_links),
      JSON.stringify(payload.assessment_links),
      now,
      actorId,
      now,
      cohortId
    );
  } else {
    await db.prepare(
      `INSERT INTO cohort_outcome_configs (
         id, cohort_id, source_curriculum_version_id, program_outcomes_json, subject_outcomes_json,
         program_subject_links_json, assessment_links_json, synced_at, synced_by, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `coc_${crypto.randomBytes(5).toString('hex')}`,
      cohortId,
      payload.source_curriculum_version_id,
      JSON.stringify(payload.program_outcomes),
      JSON.stringify(payload.subject_outcomes),
      JSON.stringify(payload.program_subject_links),
      JSON.stringify(payload.assessment_links),
      now,
      actorId,
      now
    );
  }
  return payload;
}
