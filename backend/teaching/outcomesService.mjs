/**
 * LMSPLUS Phase 2 — Chuẩn hóa Chuẩn đầu ra (CLO, PLO), Ma trận PLO–CLO theo phiên bản & Báo cáo độ phủ.
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, text, tx } from './http.mjs';
import { getSourceOutcomeIdsMap, syncSourceOutcomeLinks, VALID_ASSESSMENT_SOURCE_TYPES } from './outcomeLinks.mjs';
import {
  canApproveDepartmentAcademic,
  canEditCourseDraft,
  canManageCourse,
  canViewCourse,
  classRole,
  DEFAULT_TENANT_ID,
  hasOutcomePermission,
  isAdmin,
  isHeadOfDepartment,
  isInstructor,
  isStaff,
  requireOutcomePermission,
  safeJson,
  sameDept,
  sameTenant,
  userTenantId,
} from './scope.mjs';
import {
  assertCourseEditable,
  assertCurriculumEditable,
  buildCohortOutcomeConfigPayload,
  createCourseDraftFromPublished,
  getEffectiveCourseLifecycle,
  getEffectiveCurriculumLifecycle,
  requireApprovePermission,
  snapshotCohortOutcomeConfig,
  syncCourseClosFromArray,
} from './curriculumLifecycleService.mjs';

const VALID_BLOOM_LEVELS = ['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE'];
const VALID_MAPPING_LEVELS = ['I', 'R', 'M'];
const VALID_EVAL_METHODS = ['SCORE', 'INSTRUCTOR'];
const VALID_AGG_RULES = ['ALL', 'ANY'];
const VALID_OUTCOME_STATUSES = ['ACTIVE', 'INACTIVE'];

function formatShortTermCode(num) {
  return `CĐR${String(Math.max(1, Number(num || 1))).padStart(2, '0')}`;
}

/** Sinh mã CĐRxx tăng dần ổn định theo môn học (không tái sử dụng số cũ sau khi xóa hoặc sắp xếp lại). */
export async function nextCourseOutcomeCode(db, courseId) {
  const crs = await db.prepare('SELECT id, outcome_seq_counter FROM courses WHERE id = ?').get(courseId);
  const existing = await db.prepare('SELECT code FROM course_clos WHERE course_id = ?').all(courseId);
  const used = new Set(existing.map((r) => String(r.code || '').toUpperCase()));
  let seq = Math.max(Number(crs?.outcome_seq_counter || 0), existing.length);
  for (const r of existing) {
    const m = String(r.code || '').match(/(\d+)$/);
    if (m) seq = Math.max(seq, Number(m[1]));
  }
  seq += 1;
  let candidate = formatShortTermCode(seq);
  while (used.has(candidate.toUpperCase())) {
    seq += 1;
    candidate = formatShortTermCode(seq);
  }
  await db.prepare('UPDATE courses SET outcome_seq_counter = ? WHERE id = ?').run(seq, courseId);
  return { code: candidate, seq };
}

/** Sinh mã CĐRxx tăng dần ổn định theo khung chương trình. */
export async function nextProgramOutcomeCode(db, curriculumId) {
  const curr = await db.prepare('SELECT id, program_outcome_seq_counter FROM curricula WHERE id = ?').get(curriculumId);
  const existing = await db.prepare('SELECT code FROM curriculum_plos WHERE curriculum_id = ?').all(curriculumId);
  const used = new Set(existing.map((r) => String(r.code || '').toUpperCase()));
  let seq = Math.max(Number(curr?.program_outcome_seq_counter || 0), existing.length);
  for (const r of existing) {
    const m = String(r.code || '').match(/(\d+)$/);
    if (m) seq = Math.max(seq, Number(m[1]));
  }
  seq += 1;
  let candidate = formatShortTermCode(seq);
  while (used.has(candidate.toUpperCase())) {
    seq += 1;
    candidate = formatShortTermCode(seq);
  }
  await db.prepare('UPDATE curricula SET program_outcome_seq_counter = ? WHERE id = ?').run(seq, curriculumId);
  return { code: candidate, seq };
}

export async function listOutcomeGroups(db, { includeInactive = false, tenantId = DEFAULT_TENANT_ID } = {}) {
  const activeFilter = includeInactive ? '' : 'AND is_active = 1 ';
  const rows = await db
    .prepare(`SELECT * FROM outcome_groups WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? ${activeFilter}ORDER BY sort_order ASC, name ASC`)
    .all(tenantId);
  const finalRows = (rows.length > 0 || tenantId === DEFAULT_TENANT_ID)
    ? rows
    : await db
        .prepare(`SELECT * FROM outcome_groups WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? ${activeFilter}ORDER BY sort_order ASC, name ASC`)
        .all(DEFAULT_TENANT_ID);
  return finalRows.map((g) => ({
    ...g,
    is_active: Boolean(g.is_active),
  }));
}

/** Kiểm tra tình trạng sử dụng & khả năng xóa cứng của chuẩn đầu ra môn học. */
export async function inspectCourseOutcomeUsage(db, outcome) {
  const canonicalId = outcome.source_clo_id || outcome.id;
  const candidateIds = [...new Set([outcome.id, canonicalId].filter(Boolean))];
  const ph = candidateIds.map(() => '?').join(',');

  const linkedCurricula = await db
    .prepare(
      `SELECT DISTINCT cu.id, cu.code, cu.title, cu.lifecycle_status, cp.id AS program_outcome_id, cp.code AS program_outcome_code, cp.title AS program_outcome_title
       FROM plo_clo_mappings m
       JOIN curricula cu ON cu.id = m.curriculum_id
       JOIN curriculum_plos cp ON cp.id = m.plo_id
       WHERE m.clo_id IN (${ph})`
    )
    .all(...candidateIds);

  const cohortRows = await db
    .prepare(
      `SELECT coc.cohort_id, coc.subject_outcomes_json, pc.code AS cohort_code, pc.title AS cohort_title, pc.status AS cohort_status
       FROM cohort_outcome_configs coc
       JOIN program_cohorts pc ON pc.id = coc.cohort_id`
    )
    .all();
  const usedInCohorts = [];
  for (const cr of cohortRows) {
    const subjList = safeJson(cr.subject_outcomes_json, []);
    if (subjList.some((o) => candidateIds.includes(o.id) || candidateIds.includes(o.snapshot_id))) {
      usedInCohorts.push({
        cohort_id: cr.cohort_id,
        cohort_code: cr.cohort_code,
        cohort_title: cr.cohort_title,
        cohort_status: cr.cohort_status,
      });
    }
  }

  const evalCount = Number(
    (await db.prepare(`SELECT COUNT(*) n FROM student_course_outcome_results WHERE outcome_id IN (${ph})`).get(...candidateIds))?.n || 0
  );

  const snapRows = await db
    .prepare('SELECT id, course_version_id FROM course_clos WHERE source_clo_id = ?')
    .all(outcome.id);

  let deleteBlockReason = null;
  if (evalCount > 0) {
    deleteBlockReason = `Chuẩn đầu ra đã phát sinh ${evalCount} kết quả đánh giá của học viên.`;
  } else if (usedInCohorts.length > 0) {
    deleteBlockReason = `Chuẩn đầu ra đang được sử dụng trong khóa học (${usedInCohorts.map((c) => c.cohort_code).join(', ')}).`;
  } else if (snapRows.length > 0) {
    deleteBlockReason = 'Chuẩn đầu ra đã được đóng băng trong phiên bản môn học đã ban hành.';
  } else if (linkedCurricula.length > 0) {
    deleteBlockReason = `Chuẩn đầu ra đang liên kết với khung chương trình (${[...new Set(linkedCurricula.map((c) => c.code))].join(', ')}).`;
  }

  return {
    outcome_id: outcome.id,
    linked_curricula: linkedCurricula,
    used_in_cohorts: usedInCohorts,
    evaluation_results_count: evalCount,
    frozen_snapshots_count: snapRows.length,
    can_hard_delete: !deleteBlockReason,
    delete_block_reason: deleteBlockReason,
  };
}

function enrichCourseOutcomeDto(row, groupMap, usage = null, links = []) {
  const evalMethod = row.eval_method || null;
  const threshold = row.pass_threshold_pct !== null && row.pass_threshold_pct !== undefined
    ? Number(row.pass_threshold_pct)
    : null;
  const isRequired = row.is_required === null || row.is_required === undefined ? null : Boolean(row.is_required);
  const isLegacyUnconfigured = !evalMethod || (evalMethod === 'SCORE' && threshold === null);
  const grp = row.group_id ? groupMap.get(row.group_id) : null;
  const displayName = row.title && row.title !== row.code ? row.title : (row.description || row.code);
  const warnings = [];
  if (isLegacyUnconfigured) {
    warnings.push('Dữ liệu cũ chưa cấu hình phương thức/ngưỡng đạt chuẩn đầu ra.');
  } else if (evalMethod === 'SCORE' && links.length === 0) {
    warnings.push('Chưa liên kết nguồn đánh giá tự động.');
  }

  return {
    id: row.id,
    course_id: row.course_id,
    course_version_id: row.course_version_id || null,
    source_clo_id: row.source_clo_id || null,
    code: row.code,
    title: row.title || row.code,
    name: displayName,
    description: row.description === displayName ? '' : (row.description || ''),
    full_description: row.description || displayName,
    group_id: row.group_id || null,
    group_name: grp?.name || null,
    eval_method: evalMethod,
    pass_threshold_pct: threshold,
    is_required: isRequired,
    status: row.status || 'ACTIVE',
    sort_order: Number(row.sort_order || 10),
    is_legacy_unconfigured: isLegacyUnconfigured,
    assessment_links: links,
    assessment_links_count: links.length,
    config_warnings: warnings,
    ...(usage ? {
      linked_programs_count: usage.linked_curricula.length,
      linked_curricula: usage.linked_curricula,
      used_in_cohorts: usage.used_in_cohorts,
      evaluation_results_count: usage.evaluation_results_count,
      can_hard_delete: usage.can_hard_delete,
      delete_block_reason: usage.delete_block_reason,
    } : {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export { syncSourceOutcomeLinks, getSourceOutcomeIdsMap, VALID_ASSESSMENT_SOURCE_TYPES } from './outcomeLinks.mjs';

async function resolveCourseAssessmentSourcesMap(db, courseId, classId = null) {
  const [questions, assignments, examTemplates, components] = await Promise.all([
    db.prepare('SELECT id, question_type, prompt, points, difficulty, bank_scope FROM question_bank_items WHERE course_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC').all(courseId),
    db.prepare('SELECT id, title, max_score, submission_type, bank_scope FROM assignment_bank_items WHERE course_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC').all(courseId),
    db.prepare("SELECT id, title, time_limit_minutes, scoring_policy FROM course_exam_templates WHERE course_id = ? AND deleted_at IS NULL AND status <> 'ARCHIVED' ORDER BY sort_order ASC, created_at DESC").all(courseId),
    db.prepare('SELECT id, code, title, weight_pct, source_type, is_mandatory FROM course_assessment_components WHERE course_id = ? ORDER BY sort_order ASC, id ASC').all(courseId),
  ]);
  const classExams = classId
    ? await db.prepare('SELECT id, title, status, time_limit_minutes FROM class_exams WHERE subject_class_id = ? ORDER BY created_at DESC').all(classId)
    : await db.prepare('SELECT id, title, status, time_limit_minutes, subject_class_id FROM class_exams WHERE course_id = ? ORDER BY created_at DESC LIMIT 100').all(courseId);
  const classAssignments = classId
    ? await db.prepare('SELECT id, title, status, max_score FROM class_assignments WHERE subject_class_id = ? ORDER BY created_at DESC').all(classId)
    : await db.prepare('SELECT id, title, status, max_score, subject_class_id FROM class_assignments WHERE course_id = ? ORDER BY created_at DESC LIMIT 100').all(courseId);

  const byKey = new Map();
  for (const q of questions) {
    byKey.set(`QUESTION:${q.id}`, {
      source_type: 'QUESTION',
      source_id: q.id,
      type_label: 'Câu hỏi',
      title: String(q.prompt || '').slice(0, 140),
      max_points: Number(q.points || 1),
      meta: q.question_type,
    });
  }
  for (const a of assignments) {
    byKey.set(`ASSIGNMENT:${a.id}`, {
      source_type: 'ASSIGNMENT',
      source_id: a.id,
      type_label: 'Bài tập',
      title: a.title,
      max_points: Number(a.max_score || 10),
      meta: a.submission_type,
    });
  }
  for (const ex of examTemplates) {
    byKey.set(`EXAM:${ex.id}`, {
      source_type: 'EXAM',
      source_id: ex.id,
      type_label: 'Bài kiểm tra (mẫu môn)',
      title: ex.title,
      max_points: null,
      meta: `${ex.time_limit_minutes || 30} phút`,
    });
  }
  for (const comp of components) {
    byKey.set(`COMPONENT:${comp.id}`, {
      source_type: 'COMPONENT',
      source_id: comp.id,
      type_label: 'Đầu điểm môn học',
      title: `${comp.code} — ${comp.title} (${comp.weight_pct}%)`,
      max_points: null,
      meta: comp.source_type,
      component_source_type: comp.source_type,
    });
  }
  for (const ce of classExams) {
    byKey.set(`CLASS_EXAM:${ce.id}`, {
      source_type: 'CLASS_EXAM',
      source_id: ce.id,
      type_label: 'Bài kiểm tra lớp',
      title: ce.title,
      max_points: null,
      meta: ce.status,
    });
  }
  for (const ca of classAssignments) {
    byKey.set(`CLASS_ASSIGNMENT:${ca.id}`, {
      source_type: 'CLASS_ASSIGNMENT',
      source_id: ca.id,
      type_label: 'Bài tập lớp',
      title: ca.title,
      max_points: Number(ca.max_score || 10),
      meta: ca.status,
    });
  }

  return {
    byKey,
    candidates: {
      questions: questions.map((q) => byKey.get(`QUESTION:${q.id}`)),
      assignments: assignments.map((a) => byKey.get(`ASSIGNMENT:${a.id}`)),
      exams: examTemplates.map((ex) => byKey.get(`EXAM:${ex.id}`)),
      components: components.map((c) => byKey.get(`COMPONENT:${c.id}`)),
      class_exams: classExams.map((ce) => byKey.get(`CLASS_EXAM:${ce.id}`)),
      class_assignments: classAssignments.map((ca) => byKey.get(`CLASS_ASSIGNMENT:${ca.id}`)),
    },
  };
}

/** Xem trước chênh lệch khi cập nhật cấu hình Chuẩn đầu ra từ Khung chương trình vào Khóa học (§8.3). */
export async function previewCohortOutcomeSync(db, cohort) {
  const existingCfg = await db.prepare('SELECT * FROM cohort_outcome_configs WHERE cohort_id = ?').get(cohort.id);
  const currVerId = cohort.curriculum_version_id || null;
  const currentConfig = existingCfg
    ? {
        program_outcomes: safeJson(existingCfg.program_outcomes_json, []),
        subject_outcomes: safeJson(existingCfg.subject_outcomes_json, []),
        program_subject_links: safeJson(existingCfg.program_subject_links_json, []),
        assessment_links: safeJson(existingCfg.assessment_links_json, []),
        synced_at: existingCfg.synced_at,
      }
    : await buildCohortOutcomeConfigPayload(db, cohort.curriculum_id, currVerId);

  const liveCurr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(cohort.curriculum_id);
  const targetVersionId = liveCurr?.published_version_id || currVerId || null;
  const freshConfig = await buildCohortOutcomeConfigPayload(db, cohort.curriculum_id, targetVersionId);

  const evalRowsCount = Number(
    (await db.prepare("SELECT COUNT(*) n FROM student_course_outcome_results WHERE cohort_id = ? AND (status <> 'NOT_EVALUATED' OR is_finalized = 1)").get(cohort.id))?.n || 0
  );
  const hasStarted = cohort.status !== 'DRAFT' || evalRowsCount > 0;
  let blockReason = null;
  if (evalRowsCount > 0) {
    blockReason = `Khóa học đã phát sinh ${evalRowsCount} kết quả đánh giá chuẩn đầu ra nên không thể ghi đè từ khung chương trình.`;
  } else if (cohort.status !== 'DRAFT') {
    blockReason = `Khóa học đã bắt đầu (${cohort.status}) nên cần giữ nguyên cấu hình chuẩn đầu ra đã khởi tạo.`;
  }

  const prevIds = new Set((currentConfig.program_outcomes || []).map((p) => p.id));
  const nextIds = new Set((freshConfig.program_outcomes || []).map((p) => p.id));
  const prevSubIds = new Set((currentConfig.subject_outcomes || []).map((s) => s.id));
  const nextSubIds = new Set((freshConfig.subject_outcomes || []).map((s) => s.id));

  return {
    cohort_id: cohort.id,
    can_sync: !hasStarted && !blockReason,
    block_reason: blockReason,
    target_curriculum_version_id: targetVersionId,
    diff: {
      program_outcomes_added: (freshConfig.program_outcomes || []).filter((p) => !prevIds.has(p.id)).map((p) => ({ code: p.code, name: p.name })),
      program_outcomes_removed: (currentConfig.program_outcomes || []).filter((p) => !nextIds.has(p.id)).map((p) => ({ code: p.code, name: p.name })),
      subject_outcomes_added: (freshConfig.subject_outcomes || []).filter((s) => !prevSubIds.has(s.id)).map((s) => ({ code: s.code, name: s.name, course_code: s.course_code })),
      subject_outcomes_removed: (currentConfig.subject_outcomes || []).filter((s) => !nextSubIds.has(s.id)).map((s) => ({ code: s.code, name: s.name, course_code: s.course_code })),
      links_before: (currentConfig.program_subject_links || []).length,
      links_after: (freshConfig.program_subject_links || []).length,
    },
  };
}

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

function assertCurriculumViewScope(user, curr) {
  if (!isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user) && !isInstructor(user)) {
    fail(403, 'PROGRAM_ACCESS_DENIED', 'Bạn không có quyền truy cập khung chương trình.');
  }
  if (!isAdmin(user) && !sameDept(user, curr.department_id)) {
    fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền truy cập khung chương trình ngoài đơn vị phụ trách.');
  }
}

export async function computePloCloMatrixState(db, curr, versionId = null) {
  let versionRow = null;
  if (versionId) {
    versionRow = await db
      .prepare('SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ?')
      .get(versionId, curr.id);
    if (!versionRow) fail(404, 'CURRICULUM_VERSION_NOT_FOUND', 'Không tìm thấy phiên bản khung chương trình.');
  }

  const versions = await db
    .prepare('SELECT id, version_number, version_label, status, published_at FROM curriculum_versions WHERE curriculum_id = ? ORDER BY version_number DESC')
    .all(curr.id);

  let plos = [];
  let subjects = [];
  let mappings = [];

  if (versionRow) {
    const snap = safeJson(versionRow.snapshot_json, {});
    const tablePlos = await db
      .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id = ? ORDER BY sort_order, code')
      .all(curr.id, versionRow.id);
    plos = tablePlos.length > 0 ? tablePlos : (Array.isArray(snap.plos) ? snap.plos : []);

    const tableMaps = await db
      .prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id = ?')
      .all(curr.id, versionRow.id);
    mappings = tableMaps.length > 0 ? tableMaps : (Array.isArray(snap.plo_clo_mappings) ? snap.plo_clo_mappings : []);

    const snapSubjects = Array.isArray(snap.subjects) ? snap.subjects : [];
    for (const s of snapSubjects) {
      let subjectClos = [];
      let cvHasNonEmptyClos = false;
      if (s.course_version_id) {
        subjectClos = await db
          .prepare('SELECT * FROM course_clos WHERE course_version_id = ? ORDER BY sort_order, code')
          .all(s.course_version_id);
        if (subjectClos.length === 0) {
          const cv = await db.prepare('SELECT snapshot_json FROM course_versions WHERE id = ?').get(s.course_version_id);
          const cvSnap = safeJson(cv?.snapshot_json, {});
          if (Array.isArray(cvSnap.clos) && cvSnap.clos.length > 0) {
            cvHasNonEmptyClos = true;
            subjectClos = cvSnap.clos;
          }
        }
      }
      if (subjectClos.length === 0 && !cvHasNonEmptyClos) {
        const mappedCloIdsForCourse = [...new Set(mappings.filter((m) => m.course_id === s.course_id && m.clo_id).map((m) => m.clo_id))];
        if (mappedCloIdsForCourse.length > 0 || !s.course_version_id) {
          const legacyClos = await db
            .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code')
            .all(s.course_id);
          if (legacyClos.length > 0) subjectClos = legacyClos;
        }
      }
      if (subjectClos.length === 0 && Array.isArray(s.outcomes)) {
        subjectClos = s.outcomes.map((o, i) => ({
          id: o.id || `snap_clo_${s.course_id}_${i + 1}`,
          course_id: s.course_id,
          course_version_id: s.course_version_id || null,
          code: o.code || `CLO${i + 1}`,
          title: o.title || o.code || `CLO${i + 1}`,
          description: o.description || o.text || '',
        }));
      }
      subjects.push({
        course_id: s.course_id,
        course_code: s.course_code || s.code,
        course_title: s.course_title || s.title,
        course_version_id: s.course_version_id || null,
        course_version_number: s.course_version_number || null,
        course_version_label: s.course_version_label || null,
        clos: subjectClos,
      });
    }
  } else {
    plos = await db
      .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order, code')
      .all(curr.id);

    const subRows = await db
      .prepare(
        `SELECT cs.course_id, cs.semester_order, cs.sort_order, cs.is_mandatory,
                c.code AS course_code, c.title AS course_title, c.published_version_id, c.version_code
         FROM curriculum_subjects cs
         JOIN courses c ON c.id = cs.course_id
         WHERE cs.curriculum_id = ?
         ORDER BY cs.semester_order, cs.sort_order, cs.id`
      )
      .all(curr.id);

    for (const s of subRows) {
      let targetVer = null;
      if (s.published_version_id) {
        targetVer = await db
          .prepare("SELECT id, version_number, version_label FROM course_versions WHERE id = ? AND status = 'PUBLISHED'")
          .get(s.published_version_id);
      }
      if (!targetVer) {
        targetVer = await db
          .prepare("SELECT id, version_number, version_label FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1")
          .get(s.course_id);
      }

      // Ở bản nháp khung: cho phép ghép theo CLO của phiên bản môn đã ban hành (nếu có) và/hoặc CLO nháp hiện tại
      let clos = targetVer
        ? await db.prepare('SELECT * FROM course_clos WHERE course_version_id = ? ORDER BY sort_order, code').all(targetVer.id)
        : [];
      let resolvedVer = targetVer;
      if (clos.length === 0) {
        clos = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(s.course_id);
        if (clos.length > 0 && !targetVer) resolvedVer = null;
      }
      subjects.push({
        course_id: s.course_id,
        course_code: s.course_code,
        course_title: s.course_title,
        course_version_id: resolvedVer?.id || null,
        course_version_number: resolvedVer?.version_number || null,
        course_version_label: resolvedVer?.version_label || s.version_code || null,
        clos,
      });
    }

    mappings = await db
      .prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL')
      .all(curr.id);
  }

  return { versionRow, versions, plos, subjects, mappings };
}

/** Tổng hợp chuẩn đầu ra PLO, CLO môn học, ma trận đóng góp I/R/M và báo cáo độ phủ. */
export async function buildPloCloCoverageReport(db, curr, versionId = null) {
  const { versionRow, versions, plos, subjects, mappings } = await computePloCloMatrixState(db, curr, versionId);

  const cloMeta = new Map();
  const cloMetaByCode = new Map();
  for (const s of subjects) {
    for (const cl of s.clos || []) {
      const enriched = {
        ...cl,
        course_id: s.course_id,
        course_code: s.course_code,
        course_title: s.course_title,
        course_version_id: s.course_version_id,
        course_version_label: s.course_version_label,
      };
      cloMeta.set(cl.id, enriched);
      if (cl.code) cloMetaByCode.set(`${s.course_id}:${String(cl.code).toUpperCase()}`, enriched);
    }
  }

  const levelCountsTotal = { I: 0, R: 0, M: 0 };
  const mappedCloIds = new Set();
  const ploReport = plos.map((p) => {
    const myMaps = mappings.filter((m) => m.plo_id === p.id);
    const lvlCounts = { I: 0, R: 0, M: 0 };
    const courseIds = new Set();
    let weightSum = 0;
    const items = myMaps.map((m) => {
      if (lvlCounts[m.mapping_level] !== undefined) {
        lvlCounts[m.mapping_level]++;
        levelCountsTotal[m.mapping_level]++;
      }
      const meta =
        cloMeta.get(m.clo_id) ||
        (m.clo_code ? cloMetaByCode.get(`${m.course_id}:${String(m.clo_code).toUpperCase()}`) : null);
      if (meta?.id) mappedCloIds.add(meta.id);
      if (m.clo_id) mappedCloIds.add(m.clo_id);
      courseIds.add(m.course_id);
      if (m.contribution_weight !== null && m.contribution_weight !== undefined) {
        weightSum += Number(m.contribution_weight);
      }
      return {
        id: m.id,
        clo_id: meta?.id || m.clo_id,
        clo_code: meta?.code || m.clo_code || '',
        clo_description: meta?.description || '',
        course_id: m.course_id,
        course_code: meta?.course_code || '',
        course_title: meta?.course_title || '',
        course_version_id: m.course_version_id || meta?.course_version_id || null,
        mapping_level: m.mapping_level,
        contribution_weight: m.contribution_weight !== null && m.contribution_weight !== undefined ? Number(m.contribution_weight) : null,
        evidence: m.evidence || '',
        assessment_method: m.assessment_method || '',
      };
    });

    return {
      plo_id: p.id,
      code: p.code,
      title: p.title || p.code,
      description: p.description,
      assessment_level: p.assessment_level || '',
      evidence: p.evidence || '',
      is_covered: myMaps.length > 0,
      has_mastered: lvlCounts.M > 0,
      mapped_clos_count: myMaps.length,
      courses_count: courseIds.size,
      level_counts: lvlCounts,
      total_contribution_weight: Math.round(weightSum * 100) / 100,
      mappings: items,
    };
  });

  const uncoveredPlos = ploReport.filter((p) => !p.is_covered);
  const plosWithoutMastered = ploReport.filter((p) => !p.has_mastered);

  const allClos = [];
  const courseReport = subjects.map((s) => {
    const clos = s.clos || [];
    const linked = clos.filter((c) => mappedCloIds.has(c.id));
    const unlinked = clos.filter((c) => !mappedCloIds.has(c.id));
    for (const c of clos) allClos.push({ ...c, course_id: s.course_id, course_code: s.course_code, course_title: s.course_title });
    const crsMaps = mappings.filter((m) => m.course_id === s.course_id);
    return {
      course_id: s.course_id,
      course_code: s.course_code,
      course_title: s.course_title,
      course_version_id: s.course_version_id,
      course_version_label: s.course_version_label,
      total_clos: clos.length,
      mapped_clos: linked.length,
      unlinked_clos: unlinked.length,
      mappings_count: crsMaps.length,
      unlinked_clo_items: unlinked.map((u) => ({ id: u.id, code: u.code, description: u.description })),
    };
  });

  const unlinkedClos = allClos.filter((c) => !mappedCloIds.has(c.id)).map((c) => ({
    id: c.id,
    code: c.code,
    description: c.description,
    course_id: c.course_id,
    course_code: c.course_code,
    course_title: c.course_title,
  }));

  const coveredPlosCount = ploReport.filter((p) => p.is_covered).length;
  return {
    curriculum_id: curr.id,
    scope_version_id: versionRow?.id || null,
    versionRow,
    versions,
    plos,
    subjects,
    mappings,
    summary: {
      total_plos: ploReport.length,
      covered_plos: coveredPlosCount,
      uncovered_plos: uncoveredPlos.length,
      mastered_plos: ploReport.filter((p) => p.has_mastered).length,
      coverage_pct: ploReport.length > 0 ? Math.round((coveredPlosCount / ploReport.length) * 100) : 0,
      total_clos: allClos.length,
      mapped_clos: allClos.length - unlinkedClos.length,
      unlinked_clos: unlinkedClos.length,
      total_mappings: mappings.length,
      level_counts: levelCountsTotal,
    },
    plo_report: ploReport,
    uncovered_plos: uncoveredPlos,
    plos_without_mastered: plosWithoutMastered,
    course_report: courseReport,
    unlinked_clos: unlinkedClos,
  };
}

export function registerOutcomesAndMatrixRoutes(route) {
  // =========================================================================
  // 1. CHUẨN ĐẦU RA MÔN HỌC (CLO) — THUỘC PHIÊN BẢN MÔN HỌC
  // =========================================================================

  route('GET', '/courses/:id/clos', async ({ db, user, params, url }) => {
    const course = await requireCourseRow(db, params.id);
    if (!await canViewCourse(db, user, course)) {
      fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem chuẩn đầu ra môn học này.');
    }
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    if (versionId) {
      const ver = await db.prepare('SELECT id, version_number, version_label, status, published_at FROM course_versions WHERE id = ? AND course_id = ?').get(versionId, course.id);
      if (!ver) fail(404, 'VERSION_NOT_FOUND', 'Không tìm thấy phiên bản môn học.');
      let items = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id = ? ORDER BY sort_order, code').all(course.id, ver.id);
      if (items.length === 0) {
        const verFull = await db.prepare('SELECT snapshot_json FROM course_versions WHERE id = ?').get(ver.id);
        const snap = safeJson(verFull?.snapshot_json, {});
        items = Array.isArray(snap.clos) ? snap.clos : [];
      }
      const versions = await db.prepare('SELECT id, version_number, version_label, status, published_at FROM course_versions WHERE course_id = ? ORDER BY version_number DESC').all(course.id);
      return {
        course: {
          id: course.id,
          code: course.code,
          title: course.title,
          lifecycle_status: getEffectiveCourseLifecycle(course),
          version_code: course.version_code || 'v2026.1',
          published_version_id: course.published_version_id || null,
        },
        scope_version_id: ver.id,
        version: ver,
        is_editable: false,
        items,
        versions,
      };
    }

    let items = await db
      .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code')
      .all(course.id);
    if (items.length === 0) {
      const legacy = safeJson(course.outcomes_json, []);
      if (Array.isArray(legacy) && legacy.length > 0) {
        items = await syncCourseClosFromArray(db, course.id, legacy);
      }
    }
    const versions = await db.prepare('SELECT id, version_number, version_label, status, published_at FROM course_versions WHERE course_id = ? ORDER BY version_number DESC').all(course.id);
    const eff = getEffectiveCourseLifecycle(course);

    return {
      course: {
        id: course.id,
        code: course.code,
        title: course.title,
        lifecycle_status: eff,
        version_code: course.version_code || 'v2026.1',
        published_version_id: course.published_version_id || null,
      },
      scope_version_id: null,
      version: null,
      is_editable: canManageCourse(db, user, course) && eff === 'DRAFT',
      items,
      versions,
    };
  });

  route('POST', '/courses/:id/clos', async ({ db, user, body, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền thêm chuẩn đầu ra CLO.');
    if (getEffectiveCourseLifecycle(course) === 'PUBLISHED' && body.fork_new_version === true) {
      await createCourseDraftFromPublished(db, course, user);
    } else {
      assertCourseEditable(course, 'thêm chuẩn đầu ra CLO');
    }

    const existing = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
    const code = (body.code ? text(body, 'code', { required: true, max: 32, label: 'mã CLO' }) : `CLO${existing.length + 1}`).toUpperCase();
    if (existing.some((r) => String(r.code || '').toUpperCase() === code)) {
      fail(409, 'DUPLICATE', `Mã chuẩn đầu ra "${code}" đã tồn tại trong bản nháp môn học.`);
    }
    const description = text(body, 'description', { max: 1500, label: 'mô tả CLO' }) || text(body, 'text', { required: true, max: 1500, label: 'mô tả CLO' });
    const title = text(body, 'title', { max: 160, label: 'tên CLO' }) || code;
    const bloomLevel = body.bloom_level ? oneOf(body, 'bloom_level', VALID_BLOOM_LEVELS, { required: true, label: 'mức độ nhận thức' }) : null;
    const assessmentLevel = text(body, 'assessment_level', { max: 120, label: 'mức độ đánh giá' }) || '';
    const evidence = text(body, 'evidence', { max: 500, label: 'minh chứng' }) || '';
    const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : (existing.length + 1) * 10;

    const id = `clo_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO course_clos (id, course_id, course_version_id, source_clo_id, code, title, description, bloom_level, assessment_level, evidence, sort_order, created_at, updated_at)
           VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, course.id, code, title, description, bloomLevel, assessmentLevel, evidence, sortOrder, now, now);
      const nextList = await db.prepare('SELECT code, description FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
      await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(nextList.map((x) => ({ code: x.code, text: x.description }))), now, course.id);
    });

    return [201, await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(id)];
  });

  route('PATCH', '/clos/:cloId', async ({ db, user, body, params }) => {
    const clo = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.cloId);
    if (!clo) fail(404, 'CLO_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra CLO.');
    if (clo.course_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'CLO thuộc phiên bản môn học đã phát hành là bất biến, không thể chỉnh sửa.');
    }
    const course = await requireCourseRow(db, clo.course_id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền chỉnh sửa CLO.');
    assertCourseEditable(course, 'chỉnh sửa chuẩn đầu ra CLO');

    const updates = {};
    if ('code' in body) {
      const nextCode = text(body, 'code', { required: true, max: 32, label: 'mã CLO' }).toUpperCase();
      const dup = await db
        .prepare('SELECT id FROM course_clos WHERE course_id = ? AND course_version_id IS NULL AND UPPER(code) = UPPER(?) AND id <> ?')
        .get(course.id, nextCode, clo.id);
      if (dup) fail(409, 'DUPLICATE', `Mã "${nextCode}" đã tồn tại.`);
      updates.code = nextCode;
    }
    if ('title' in body) updates.title = text(body, 'title', { max: 160, label: 'tên CLO' }) || (updates.code || clo.code);
    if ('description' in body || 'text' in body) {
      updates.description = text(body, 'description', { max: 1500, label: 'mô tả CLO' }) || text(body, 'text', { required: true, max: 1500, label: 'mô tả CLO' });
    }
    if ('bloom_level' in body) updates.bloom_level = body.bloom_level ? oneOf(body, 'bloom_level', VALID_BLOOM_LEVELS, { required: true, label: 'mức độ nhận thức' }) : null;
    if ('assessment_level' in body) updates.assessment_level = text(body, 'assessment_level', { max: 120, label: 'mức độ đánh giá' }) || '';
    if ('evidence' in body) updates.evidence = text(body, 'evidence', { max: 500, label: 'minh chứng' }) || '';
    if ('sort_order' in body && Number.isFinite(Number(body.sort_order))) updates.sort_order = Number(body.sort_order);

    const keys = Object.keys(updates);
    if (keys.length > 0) {
      const now = nowIso();
      await tx(db, async () => {
        await db
          .prepare(`UPDATE course_clos SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
          .run(...keys.map((k) => updates[k]), now, clo.id);
        const nextList = await db.prepare('SELECT code, description FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
        await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(nextList.map((x) => ({ code: x.code, text: x.description }))), now, course.id);
      });
    }
    return await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(clo.id);
  });

  route('DELETE', '/clos/:cloId', async ({ db, user, params }) => {
    const clo = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.cloId);
    if (!clo) fail(404, 'CLO_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra CLO.');
    if (clo.course_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'CLO thuộc phiên bản môn học đã phát hành là bất biến, không thể xóa.');
    }
    const course = await requireCourseRow(db, clo.course_id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền xóa CLO.');
    assertCourseEditable(course, 'xóa chuẩn đầu ra CLO');

    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('DELETE FROM plo_clo_mappings WHERE clo_id = ? AND curriculum_version_id IS NULL').run(clo.id);
      await db.prepare('DELETE FROM course_clos WHERE id = ? AND course_version_id IS NULL').run(clo.id);
      const nextList = await db.prepare('SELECT code, description FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
      await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(nextList.map((x) => ({ code: x.code, text: x.description }))), now, course.id);
    });
    return { deleted_id: clo.id };
  });

  route('PUT', '/courses/:id/clos', async ({ db, user, body, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền cập nhật danh sách CLO.');
    if (getEffectiveCourseLifecycle(course) === 'PUBLISHED' && body.fork_new_version === true) {
      await createCourseDraftFromPublished(db, course, user);
    } else {
      assertCourseEditable(course, 'cập nhật danh sách CLO');
    }
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const items = await tx(db, async () => await syncCourseClosFromArray(db, course.id, rawItems));
    return { course_id: course.id, items };
  });

  // =========================================================================
  // 2. CHUẨN ĐẦU RA CHƯƠNG TRÌNH (PLO) — THUỘC PHIÊN BẢN KHUNG CT
  // =========================================================================

  route('GET', '/curricula/:id/plos', async ({ db, user, params, url }) => {
    const curr = await requireCurriculumRow(db, params.id);
    assertCurriculumViewScope(user, curr);
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    const versions = await db
      .prepare('SELECT id, version_number, version_label, status, published_at FROM curriculum_versions WHERE curriculum_id = ? ORDER BY version_number DESC')
      .all(curr.id);

    if (versionId) {
      const ver = await db.prepare('SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ?').get(versionId, curr.id);
      if (!ver) fail(404, 'CURRICULUM_VERSION_NOT_FOUND', 'Không tìm thấy phiên bản khung chương trình.');
      let items = await db
        .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id = ? ORDER BY sort_order, code')
        .all(curr.id, ver.id);
      if (items.length === 0) {
        const snap = safeJson(ver.snapshot_json, {});
        items = Array.isArray(snap.plos) ? snap.plos : [];
      }
      return {
        curriculum: {
          id: curr.id,
          code: curr.code,
          title: curr.title,
          lifecycle_status: getEffectiveCurriculumLifecycle(curr),
          version: curr.version,
        },
        scope_version_id: ver.id,
        is_editable: false,
        items,
        versions,
      };
    }

    const items = await db
      .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order, code')
      .all(curr.id);
    const eff = getEffectiveCurriculumLifecycle(curr);
    const canManage = isAdmin(user) || ((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, curr.department_id));

    return {
      curriculum: {
        id: curr.id,
        code: curr.code,
        title: curr.title,
        lifecycle_status: eff,
        version: curr.version,
      },
      scope_version_id: null,
      is_editable: canManage && eff === 'DRAFT',
      items,
      versions,
    };
  });

  route('POST', '/curricula/:id/plos', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'thêm chuẩn đầu ra PLO');

    const existing = await db
      .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order, code')
      .all(curr.id);
    const code = (body.code ? text(body, 'code', { required: true, max: 32, label: 'mã PLO' }) : `PLO${existing.length + 1}`).toUpperCase();
    if (existing.some((r) => String(r.code || '').toUpperCase() === code)) {
      fail(409, 'DUPLICATE', `Mã chuẩn đầu ra chương trình "${code}" đã tồn tại.`);
    }
    const description = text(body, 'description', { required: true, min: 3, max: 1500, label: 'mô tả PLO' });
    const title = text(body, 'title', { max: 160, label: 'tên PLO' }) || code;
    const assessmentLevel = text(body, 'assessment_level', { max: 120, label: 'mức độ đánh giá' }) || '';
    const evidence = text(body, 'evidence', { max: 500, label: 'minh chứng' }) || '';
    const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : (existing.length + 1) * 10;
    const id = `plo_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();

    await db
      .prepare(
        `INSERT INTO curriculum_plos (id, curriculum_id, curriculum_version_id, source_plo_id, code, title, description, assessment_level, evidence, sort_order, created_at, updated_at)
         VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, curr.id, code, title, description, assessmentLevel, evidence, sortOrder, now, now);

    return [201, await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(id)];
  });

  route('PATCH', '/plos/:ploId', async ({ db, user, body, params }) => {
    const plo = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(params.ploId);
    if (!plo) fail(404, 'PLO_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra PLO.');
    if (plo.curriculum_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'PLO thuộc phiên bản Khung chương trình đã ban hành là bất biến.');
    }
    const curr = await requireCurriculumRow(db, plo.curriculum_id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'chỉnh sửa chuẩn đầu ra PLO');

    const updates = {};
    if ('code' in body) {
      const nextCode = text(body, 'code', { required: true, max: 32, label: 'mã PLO' }).toUpperCase();
      const dup = await db
        .prepare('SELECT id FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL AND UPPER(code) = UPPER(?) AND id <> ?')
        .get(curr.id, nextCode, plo.id);
      if (dup) fail(409, 'DUPLICATE', `Mã "${nextCode}" đã tồn tại trong khung chương trình.`);
      updates.code = nextCode;
    }
    if ('title' in body) updates.title = text(body, 'title', { max: 160, label: 'tên PLO' }) || (updates.code || plo.code);
    if ('description' in body) updates.description = text(body, 'description', { required: true, min: 3, max: 1500, label: 'mô tả PLO' });
    if ('assessment_level' in body) updates.assessment_level = text(body, 'assessment_level', { max: 120, label: 'mức độ đánh giá' }) || '';
    if ('evidence' in body) updates.evidence = text(body, 'evidence', { max: 500, label: 'minh chứng' }) || '';
    if ('sort_order' in body && Number.isFinite(Number(body.sort_order))) updates.sort_order = Number(body.sort_order);

    const keys = Object.keys(updates);
    if (keys.length > 0) {
      await db
        .prepare(`UPDATE curriculum_plos SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
        .run(...keys.map((k) => updates[k]), nowIso(), plo.id);
    }
    return await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(plo.id);
  });

  route('DELETE', '/plos/:ploId', async ({ db, user, params }) => {
    const plo = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(params.ploId);
    if (!plo) fail(404, 'PLO_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra PLO.');
    if (plo.curriculum_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'PLO thuộc phiên bản Khung chương trình đã ban hành là bất biến.');
    }
    const curr = await requireCurriculumRow(db, plo.curriculum_id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'xóa chuẩn đầu ra PLO');

    await tx(db, async () => {
      await db.prepare('DELETE FROM plo_clo_mappings WHERE plo_id = ? AND curriculum_version_id IS NULL').run(plo.id);
      await db.prepare('DELETE FROM curriculum_plos WHERE id = ? AND curriculum_version_id IS NULL').run(plo.id);
    });
    return { deleted_id: plo.id };
  });

  // =========================================================================
  // 3. MA TRẬN PLO – CLO THEO PHIÊN BẢN & BÁO CÁO ĐỘ PHỦ CHUẨN ĐẦU RA
  // =========================================================================

  route('GET', '/curricula/:id/plo-clo-matrix', async ({ db, user, params, url }) => {
    const curr = await requireCurriculumRow(db, params.id);
    assertCurriculumViewScope(user, curr);
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    const { versionRow, versions, plos, subjects, mappings } = await computePloCloMatrixState(db, curr, versionId);
    const eff = getEffectiveCurriculumLifecycle(curr);
    const canManage = isAdmin(user) || ((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, curr.department_id));

    return {
      curriculum: {
        id: curr.id,
        code: curr.code,
        title: curr.title,
        lifecycle_status: eff,
        version: curr.version,
      },
      scope_version_id: versionRow?.id || null,
      version: versionRow ? { id: versionRow.id, version_number: versionRow.version_number, version_label: versionRow.version_label, published_at: versionRow.published_at } : null,
      is_editable: !versionRow && canManage && eff === 'DRAFT',
      plos,
      subjects,
      mappings,
      versions,
    };
  });

  route('PUT', '/curricula/:id/plo-clo-matrix', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'cập nhật ma trận PLO–CLO');

    const rawMappings = Array.isArray(body.mappings) ? body.mappings : [];
    const draftPloIds = new Set(
      (await db.prepare('SELECT id FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL').all(curr.id)).map((r) => r.id)
    );
    const subjectCourseIds = new Set(
      (await db.prepare('SELECT course_id FROM curriculum_subjects WHERE curriculum_id = ?').all(curr.id)).map((r) => r.course_id)
    );

    const validated = [];
    const seenPairs = new Set();
    for (const m of rawMappings) {
      const ploId = text(m || {}, 'plo_id', { required: true, max: 64, label: 'PLO' });
      const cloId = text(m || {}, 'clo_id', { required: true, max: 64, label: 'CLO' });
      if (!draftPloIds.has(ploId)) {
        fail(422, 'INVALID_PLO_REFERENCE', `PLO (${ploId}) không thuộc bản nháp Khung chương trình này.`);
      }
      const cloRow = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(cloId);
      if (!cloRow) fail(404, 'CLO_NOT_FOUND', `Không tìm thấy CLO (${cloId}).`);
      if (!subjectCourseIds.has(cloRow.course_id)) {
        fail(422, 'COURSE_NOT_IN_CURRICULUM', `CLO "${cloRow.code}" thuộc môn học chưa được đưa vào Khung chương trình này.`);
      }

      let courseVersionId = m?.course_version_id ? String(m.course_version_id).trim() : (cloRow.course_version_id || null);
      if (courseVersionId) {
        const cv = await db.prepare("SELECT id, course_id, status FROM course_versions WHERE id = ? AND course_id = ?").get(courseVersionId, cloRow.course_id);
        if (!cv || cv.status !== 'PUBLISHED') {
          fail(422, 'INVALID_COURSE_VERSION_REFERENCE', `Phiên bản môn học (${courseVersionId}) không khớp hoặc chưa phát hành.`);
        }
        if (cloRow.course_version_id && cloRow.course_version_id !== cv.id) {
          fail(422, 'CLO_VERSION_MISMATCH', `CLO (${cloId}) không thuộc phiên bản môn học (${cv.id}).`);
        }
      }

      const level = oneOf(m || {}, 'mapping_level', VALID_MAPPING_LEVELS, { required: true, label: 'mức đóng góp (I/R/M)' });
      const rawWeight = m?.contribution_weight;
      let weight = null;
      if (rawWeight !== null && rawWeight !== undefined && rawWeight !== '') {
        const wNum = Number(rawWeight);
        if (Number.isNaN(wNum) || wNum < 0 || wNum > 100) {
          fail(422, 'VALIDATION_ERROR', 'Trọng số đóng góp phải trong khoảng 0–100%.');
        }
        weight = Math.round(wNum * 100) / 100;
      }

      const pairKey = `${ploId}:${cloId}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      validated.push({
        plo_id: ploId,
        course_id: cloRow.course_id,
        course_version_id: courseVersionId,
        clo_id: cloRow.id,
        mapping_level: level,
        contribution_weight: weight,
        evidence: String(m?.evidence || '').trim().slice(0, 500),
        assessment_method: String(m?.assessment_method || '').trim().slice(0, 200),
      });
    }

    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('DELETE FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL').run(curr.id);
      for (const v of validated) {
        await db
          .prepare(
            `INSERT INTO plo_clo_mappings (
               id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id,
               mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at
             ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            `pcm_${crypto.randomBytes(5).toString('hex')}`,
            curr.id,
            v.plo_id,
            v.course_id,
            v.course_version_id,
            v.clo_id,
            v.mapping_level,
            v.contribution_weight,
            v.evidence,
            v.assessment_method,
            now,
            now
          );
      }
    });

    return {
      curriculum_id: curr.id,
      mappings_count: validated.length,
      mappings: await db.prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL').all(curr.id),
    };
  });

  route('GET', '/curricula/:id/plo-clo-coverage', async ({ db, user, params, url }) => {
    const curr = await requireCurriculumRow(db, params.id);
    assertCurriculumViewScope(user, curr);
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    const report = await buildPloCloCoverageReport(db, curr, versionId);
    return {
      curriculum_id: report.curriculum_id,
      scope_version_id: report.scope_version_id,
      versions: report.versions,
      summary: report.summary,
      plo_report: report.plo_report,
      uncovered_plos: report.uncovered_plos,
      plos_without_mastered: report.plos_without_mastered,
      course_report: report.course_report,
      unlinked_clos: report.unlinked_clos,
    };
  });

  // =========================================================================
  // 4. DANH MỤC NHÓM CHUẨN ĐẦU RA (outcome_groups)
  // =========================================================================

  route('GET', '/outcome-groups', async ({ db, user, url }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const includeInactive = url.searchParams.get('include_inactive') === '1';
    return {
      items: await listOutcomeGroups(db, { includeInactive, tenantId: userTenantId(user) }),
      capabilities: { can_manage: hasOutcomePermission(user, 'outcomes.manage') && (isAdmin(user) || isStaff(user) || isHeadOfDepartment(user)) },
    };
  });

  route('POST', '/outcome-groups', async ({ db, user, body }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    if (!isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user)) {
      fail(403, 'OUTCOME_GROUP_FORBIDDEN', 'Chỉ Quản trị hoặc Cán bộ đào tạo mới được quản lý nhóm chuẩn đầu ra.');
    }
    const tenantId = userTenantId(user);
    const name = text(body, 'name', { required: true, min: 2, max: 120, label: 'tên nhóm chuẩn đầu ra' });
    const rawCode = body?.code ? text(body, 'code', { max: 40, label: 'mã nhóm' }).toUpperCase() : '';
    const code = rawCode || `GRP_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const dup = await db
      .prepare(`SELECT id FROM outcome_groups WHERE UPPER(code) = UPPER(?) AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`)
      .get(code, tenantId);
    if (dup) fail(409, 'DUPLICATE', `Mã nhóm "${code}" đã tồn tại.`);
    const description = text(body, 'description', { max: 500, label: 'mô tả' }) || '';
    const maxSort = Number(
      (await db.prepare(`SELECT COALESCE(MAX(sort_order), 0) m FROM outcome_groups WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`).get(tenantId))?.m || 0
    );
    const sortOrder = Number.isFinite(Number(body?.sort_order)) ? Number(body.sort_order) : maxSort + 10;
    const id = `ogr_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await db
      .prepare(
        `INSERT INTO outcome_groups (id, tenant_id, code, name, description, sort_order, is_active, department_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .run(id, tenantId, code, name, description, sortOrder, isAdmin(user) ? null : (user.department_id || null), now, now);
    const created = await db.prepare('SELECT * FROM outcome_groups WHERE id = ?').get(id);
    return [201, { ...created, is_active: Boolean(created.is_active) }];
  });

  route('PATCH', '/outcome-groups/:groupId', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    if (!isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user)) {
      fail(403, 'OUTCOME_GROUP_FORBIDDEN', 'Chỉ Quản trị hoặc Cán bộ đào tạo mới được sửa nhóm chuẩn đầu ra.');
    }
    const grp = await db.prepare('SELECT * FROM outcome_groups WHERE id = ?').get(params.groupId);
    if (!grp) fail(404, 'OUTCOME_GROUP_NOT_FOUND', 'Không tìm thấy nhóm chuẩn đầu ra.');
    if (!sameTenant(user, grp)) fail(403, 'TENANT_ACCESS_DENIED', 'Nhóm chuẩn đầu ra thuộc trung tâm đào tạo khác.');
    if (!isAdmin(user) && grp.department_id && !sameDept(user, grp.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền chỉnh sửa nhóm chuẩn đầu ra của đơn vị khác.');
    }
    const updates = {};
    if ('name' in body) updates.name = text(body, 'name', { required: true, min: 2, max: 120, label: 'tên nhóm' });
    if ('description' in body) updates.description = text(body, 'description', { max: 500, label: 'mô tả' }) || '';
    if ('sort_order' in body && Number.isFinite(Number(body.sort_order))) updates.sort_order = Number(body.sort_order);
    if ('is_active' in body) updates.is_active = body.is_active ? 1 : 0;
    const keys = Object.keys(updates);
    if (keys.length > 0) {
      await db
        .prepare(`UPDATE outcome_groups SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
        .run(...keys.map((k) => updates[k]), nowIso(), grp.id);
    }
    const updated = await db.prepare('SELECT * FROM outcome_groups WHERE id = ?').get(grp.id);
    return { ...updated, is_active: Boolean(updated.is_active) };
  });

  route('DELETE', '/outcome-groups/:groupId', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    if (!isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user)) {
      fail(403, 'OUTCOME_GROUP_FORBIDDEN', 'Chỉ Quản trị hoặc Cán bộ đào tạo mới được xóa nhóm chuẩn đầu ra.');
    }
    const grp = await db.prepare('SELECT * FROM outcome_groups WHERE id = ?').get(params.groupId);
    if (!grp) fail(404, 'OUTCOME_GROUP_NOT_FOUND', 'Không tìm thấy nhóm chuẩn đầu ra.');
    if (!sameTenant(user, grp)) fail(403, 'TENANT_ACCESS_DENIED', 'Nhóm chuẩn đầu ra thuộc trung tâm đào tạo khác.');
    const usedCnt = Number((await db.prepare('SELECT COUNT(*) n FROM course_clos WHERE group_id = ?').get(grp.id))?.n || 0)
      + Number((await db.prepare('SELECT COUNT(*) n FROM curriculum_plos WHERE group_id = ?').get(grp.id))?.n || 0);
    if (usedCnt > 0) {
      fail(409, 'OUTCOME_GROUP_IN_USE', 'Nhóm chuẩn đầu ra đang được sử dụng. Hãy chuyển sang trạng thái ngừng sử dụng thay vì xóa.');
    }
    await db.prepare('DELETE FROM outcome_groups WHERE id = ?').run(grp.id);
    return { deleted_id: grp.id };
  });

  // =========================================================================
  // 5. CHUẨN ĐẦU RA MÔN HỌC NGẮN HẠN & LIÊN KẾT HỌC LIỆU ĐÁNH GIÁ
  // =========================================================================

  route('GET', '/courses/:id/outcomes', async ({ db, user, params, url }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const course = await requireCourseRow(db, params.id);
    if (!await canViewCourse(db, user, course)) {
      fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem chuẩn đầu ra môn học này.');
    }
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    const includeInactive = url.searchParams.get('include_inactive') !== '0';
    const groups = await listOutcomeGroups(db, { includeInactive: true });
    const groupMap = new Map(groups.map((g) => [g.id, g]));
    const { byKey: sourcesByKey } = await resolveCourseAssessmentSourcesMap(db, course.id);

    let rows = [];
    if (versionId) {
      rows = await db
        .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id = ? ORDER BY sort_order ASC, code ASC')
        .all(course.id, versionId);
    } else {
      rows = await db
        .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order ASC, code ASC')
        .all(course.id);
    }
    if (!includeInactive) {
      rows = rows.filter((r) => (r.status || 'ACTIVE') === 'ACTIVE');
    }

    const rowIds = rows.map((r) => r.id);
    const linkRows = rowIds.length > 0
      ? await db.prepare(`SELECT * FROM outcome_assessment_links WHERE outcome_id IN (${rowIds.map(() => '?').join(',')})`).all(...rowIds)
      : [];
    const linksByOutcome = new Map();
    for (const lr of linkRows) {
      const arr = linksByOutcome.get(lr.outcome_id) || [];
      const srcMeta = sourcesByKey.get(`${lr.source_type}:${lr.source_id}`);
      arr.push({
        id: lr.id,
        source_type: lr.source_type,
        source_id: lr.source_id,
        type_label: srcMeta?.type_label || lr.source_type,
        title: srcMeta?.title || lr.source_id,
        max_points: srcMeta?.max_points ?? null,
        meta: srcMeta?.meta || '',
        missing_target: !srcMeta,
      });
      linksByOutcome.set(lr.outcome_id, arr);
    }

    const items = [];
    for (const r of rows) {
      const usage = !versionId ? await inspectCourseOutcomeUsage(db, r) : null;
      items.push(enrichCourseOutcomeDto(r, groupMap, usage, linksByOutcome.get(r.id) || []));
    }
    const eff = getEffectiveCourseLifecycle(course);
    return {
      course: {
        id: course.id,
        code: course.code,
        title: course.title,
        lifecycle_status: eff,
        version_code: course.version_code || 'v2026.1',
        published_version_id: course.published_version_id || null,
      },
      scope_version_id: versionId,
      can_manage: !versionId && hasOutcomePermission(user, 'outcomes.manage') && canManageCourse(db, user, course) && eff === 'DRAFT',
      has_outcomes_permission: hasOutcomePermission(user, 'outcomes.manage'),
      groups: groups.filter((g) => g.is_active),
      items,
    };
  });

  route('POST', '/courses/:id/outcomes', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) {
      fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền khai báo chuẩn đầu ra cho môn học này.');
    }
    if (getEffectiveCourseLifecycle(course) === 'PUBLISHED' && body?.fork_new_version === true) {
      await createCourseDraftFromPublished(db, course, user);
    } else {
      assertCourseEditable(course, 'khai báo chuẩn đầu ra môn học');
    }

    const rawCode = body?.code !== undefined && body?.code !== null ? String(body.code).trim().toUpperCase() : '';
    if (rawCode && !/^[A-Z0-9À-ỸĐ][A-Z0-9À-ỸĐ._-]{1,39}$/i.test(rawCode)) {
      fail(422, 'INVALID_CODE', 'Mã chuẩn đầu ra gồm 2–40 ký tự (chữ, số, dấu chấm, gạch dưới hoặc gạch ngang).');
    }

    const name = text(body, 'name', { max: 200, label: 'tên chuẩn đầu ra' })
      || text(body, 'title', { required: true, min: 2, max: 200, label: 'tên chuẩn đầu ra' });
    const description = text(body, 'description', { max: 1500, label: 'mô tả chi tiết' }) || '';
    const evalMethod = oneOf(body, 'eval_method', VALID_EVAL_METHODS, { required: true, label: 'phương thức đánh giá' });
    let passThresholdPct = null;
    if (evalMethod === 'SCORE') {
      const rawThresh = body?.pass_threshold_pct !== undefined && body?.pass_threshold_pct !== null && body?.pass_threshold_pct !== ''
        ? Number(body.pass_threshold_pct)
        : 70;
      if (Number.isNaN(rawThresh) || rawThresh < 0 || rawThresh > 100) {
        fail(422, 'INVALID_THRESHOLD', 'Ngưỡng đạt phải nằm trong khoảng từ 0% đến 100%.');
      }
      passThresholdPct = Math.round(rawThresh * 100) / 100;
    }
    const isRequired = body?.is_required === false ? 0 : 1;
    const status = oneOf(body, 'status', VALID_OUTCOME_STATUSES, { fallback: 'ACTIVE', label: 'trạng thái' });
    const groupId = body?.group_id ? String(body.group_id).trim() : null;
    if (groupId) {
      const grp = await db.prepare('SELECT id FROM outcome_groups WHERE id = ?').get(groupId);
      if (!grp) fail(422, 'INVALID_GROUP', 'Nhóm chuẩn đầu ra không tồn tại.');
    }

    const maxSort = Number(
      (await db.prepare('SELECT COALESCE(MAX(sort_order), 0) m FROM course_clos WHERE course_id = ? AND course_version_id IS NULL').get(course.id))?.m || 0
    );
    const sortOrder = Number.isFinite(Number(body?.sort_order)) ? Number(body.sort_order) : maxSort + 10;
    const id = `clo_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    let createdRow = null;

    await tx(db, async () => {
      let code = rawCode;
      if (code) {
        const dupCode = await db
          .prepare('SELECT id FROM course_clos WHERE course_id = ? AND course_version_id IS NULL AND UPPER(code) = UPPER(?)')
          .get(course.id, code);
        if (dupCode) {
          fail(409, 'DUPLICATE', `Mã chuẩn đầu ra "${code}" đã tồn tại trong môn học này.`);
        }
      } else {
        const gen = await nextCourseOutcomeCode(db, course.id);
        code = gen.code;
      }
      await db
        .prepare(
          `INSERT INTO course_clos (
             id, course_id, course_version_id, source_clo_id, code, title, description,
             bloom_level, assessment_level, evidence, group_id, eval_method, pass_threshold_pct, is_required, status, sort_order, created_at, updated_at
           ) VALUES (?, ?, NULL, NULL, ?, ?, ?, NULL, ?, '', ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id, course.id, code, name.slice(0, 160), description || name,
          evalMethod === 'SCORE' ? `Đạt >= ${passThresholdPct}%` : 'Giảng viên đánh giá',
          groupId, evalMethod, passThresholdPct, isRequired, status, sortOrder, now, now
        );
      const nextList = await db.prepare('SELECT code, title, description FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
      await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(nextList.map((x) => ({ code: x.code, text: x.title || x.description }))), now, course.id);
      createdRow = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(id);
    });

    const groups = await listOutcomeGroups(db, { includeInactive: true });
    return [201, enrichCourseOutcomeDto(createdRow, new Map(groups.map((g) => [g.id, g])), null, [])];
  });

  route('PATCH', '/outcomes/:outcomeId', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const row = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.outcomeId);
    if (!row) fail(404, 'OUTCOME_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra môn học.');
    if (row.course_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'Chuẩn đầu ra thuộc phiên bản môn học đã ban hành không thể sửa trực tiếp.');
    }
    const course = await requireCourseRow(db, row.course_id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền sửa chuẩn đầu ra này.');
    assertCourseEditable(course, 'chỉnh sửa chuẩn đầu ra môn học');

    const updates = {};
    if ('code' in body) {
      const nextCode = String(body.code ?? '').trim().toUpperCase();
      if (!nextCode || !/^[A-Z0-9À-ỸĐ][A-Z0-9À-ỸĐ._-]{1,39}$/i.test(nextCode)) {
        fail(422, 'INVALID_CODE', 'Mã chuẩn đầu ra gồm 2–40 ký tự (chữ, số, dấu chấm, gạch dưới hoặc gạch ngang).');
      }
      if (nextCode.toUpperCase() !== String(row.code || '').toUpperCase()) {
        const dupCode = await db
          .prepare('SELECT id FROM course_clos WHERE course_id = ? AND course_version_id IS NULL AND id != ? AND UPPER(code) = UPPER(?)')
          .get(course.id, row.id, nextCode);
        if (dupCode) {
          fail(409, 'DUPLICATE', `Mã chuẩn đầu ra "${nextCode}" đã tồn tại trong môn học này.`);
        }
        updates.code = nextCode;
      }
    }
    if ('name' in body || 'title' in body) {
      const nextName = text(body, 'name', { max: 200, label: 'tên chuẩn đầu ra' })
        || text(body, 'title', { required: true, min: 2, max: 200, label: 'tên chuẩn đầu ra' });
      updates.title = nextName.slice(0, 160);
      if (!('description' in body)) updates.description = row.description === row.title ? nextName : (row.description || nextName);
    }
    if ('description' in body) {
      updates.description = text(body, 'description', { max: 1500, label: 'mô tả' }) || (updates.title || row.title || row.code);
    }
    if ('group_id' in body) {
      const gid = body.group_id ? String(body.group_id).trim() : null;
      if (gid) {
        const grp = await db.prepare('SELECT id FROM outcome_groups WHERE id = ?').get(gid);
        if (!grp) fail(422, 'INVALID_GROUP', 'Nhóm chuẩn đầu ra không tồn tại.');
      }
      updates.group_id = gid;
    }
    const nextEval = 'eval_method' in body
      ? oneOf(body, 'eval_method', VALID_EVAL_METHODS, { required: true, label: 'phương thức đánh giá' })
      : row.eval_method;
    if ('eval_method' in body) updates.eval_method = nextEval;
    if (nextEval === 'SCORE') {
      if ('pass_threshold_pct' in body || ('eval_method' in body && row.pass_threshold_pct === null)) {
        const val = body?.pass_threshold_pct !== undefined && body?.pass_threshold_pct !== null && body?.pass_threshold_pct !== ''
          ? Number(body.pass_threshold_pct)
          : (row.pass_threshold_pct ?? 70);
        if (Number.isNaN(val) || val < 0 || val > 100) {
          fail(422, 'INVALID_THRESHOLD', 'Ngưỡng đạt phải trong khoảng từ 0% đến 100%.');
        }
        updates.pass_threshold_pct = Math.round(val * 100) / 100;
      }
      updates.assessment_level = `Đạt >= ${updates.pass_threshold_pct ?? row.pass_threshold_pct ?? 70}%`;
    } else if (nextEval === 'INSTRUCTOR') {
      updates.pass_threshold_pct = null;
      updates.assessment_level = 'Giảng viên đánh giá';
    }
    if ('is_required' in body) updates.is_required = body.is_required ? 1 : 0;
    if ('status' in body) updates.status = oneOf(body, 'status', VALID_OUTCOME_STATUSES, { required: true, label: 'trạng thái' });
    if ('sort_order' in body && Number.isFinite(Number(body.sort_order))) updates.sort_order = Number(body.sort_order);

    const keys = Object.keys(updates);
    const now = nowIso();
    if (keys.length > 0) {
      await tx(db, async () => {
        await db
          .prepare(`UPDATE course_clos SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
          .run(...keys.map((k) => updates[k]), now, row.id);
        const nextList = await db.prepare('SELECT code, title, description FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
        await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(nextList.map((x) => ({ code: x.code, text: x.title || x.description }))), now, course.id);
      });
    }
    const updated = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(row.id);
    const groups = await listOutcomeGroups(db, { includeInactive: true });
    const usage = await inspectCourseOutcomeUsage(db, updated);
    return enrichCourseOutcomeDto(updated, new Map(groups.map((g) => [g.id, g])), usage, []);
  });

  route('POST', '/outcomes/:outcomeId/duplicate', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const src = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.outcomeId);
    if (!src) fail(404, 'OUTCOME_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra môn học cần sao chép.');
    const course = await requireCourseRow(db, src.course_id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền sao chép chuẩn đầu ra môn học này.');
    assertCourseEditable(course, 'sao chép chuẩn đầu ra môn học');

    const baseTitle = src.title && src.title !== src.code ? src.title : (src.description || src.code);
    const newTitle = `${baseTitle} (Bản sao)`.slice(0, 160);
    const evalMethod = src.eval_method || 'INSTRUCTOR';
    const threshold = evalMethod === 'SCORE' ? (src.pass_threshold_pct ?? 70) : null;
    const maxSort = Number((await db.prepare('SELECT COALESCE(MAX(sort_order), 0) m FROM course_clos WHERE course_id = ? AND course_version_id IS NULL').get(course.id))?.m || 0);
    const newId = `clo_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    let created = null;

    await tx(db, async () => {
      const { code } = await nextCourseOutcomeCode(db, course.id);
      await db
        .prepare(
          `INSERT INTO course_clos (
             id, course_id, course_version_id, source_clo_id, code, title, description,
             bloom_level, assessment_level, evidence, group_id, eval_method, pass_threshold_pct, is_required, status, sort_order, created_at, updated_at
           ) VALUES (?, ?, NULL, NULL, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`
        )
        .run(
          newId, course.id, code, newTitle, src.description || newTitle,
          src.assessment_level || '', src.evidence || '', src.group_id || null,
          evalMethod, threshold, src.is_required ?? 1, maxSort + 10, now, now
        );
      if (body?.copy_links) {
        const srcLinks = await db.prepare('SELECT * FROM outcome_assessment_links WHERE outcome_id = ? AND course_version_id IS NULL').all(src.id);
        for (const lnk of srcLinks) {
          await db
            .prepare(
              `INSERT INTO outcome_assessment_links (id, course_id, course_version_id, outcome_id, source_type, source_id, created_by, created_at)
               VALUES (?, ?, NULL, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
            )
            .run(`oal_${crypto.randomBytes(6).toString('hex')}`, course.id, newId, lnk.source_type, lnk.source_id, user.id, now);
        }
      }
      created = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(newId);
    });

    const groups = await listOutcomeGroups(db, { includeInactive: true });
    return [201, enrichCourseOutcomeDto(created, new Map(groups.map((g) => [g.id, g])), null, [])];
  });

  route('PUT', '/courses/:id/outcomes/reorder', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền sắp xếp chuẩn đầu ra.');
    assertCourseEditable(course, 'sắp xếp thứ tự chuẩn đầu ra');
    const orderedIds = Array.isArray(body?.ordered_ids) ? body.ordered_ids.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const now = nowIso();
    await tx(db, async () => {
      for (const [idx, oid] of orderedIds.entries()) {
        await db
          .prepare('UPDATE course_clos SET sort_order = ?, updated_at = ? WHERE id = ? AND course_id = ? AND course_version_id IS NULL')
          .run((idx + 1) * 10, now, oid, course.id);
      }
    });
    const rows = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order ASC, code ASC').all(course.id);
    return { course_id: course.id, items: rows };
  });

  route('GET', '/outcomes/:outcomeId/usages', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const outcome = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.outcomeId);
    if (!outcome) fail(404, 'OUTCOME_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra môn học.');
    const course = await requireCourseRow(db, outcome.course_id);
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem thông tin này.');
    const usage = await inspectCourseOutcomeUsage(db, outcome);
    const links = await db.prepare('SELECT * FROM outcome_assessment_links WHERE outcome_id = ?').all(outcome.id);
    return { ...usage, assessment_links_count: links.length, assessment_links: links };
  });

  route('DELETE', '/outcomes/:outcomeId', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const outcome = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.outcomeId);
    if (!outcome) fail(404, 'OUTCOME_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra môn học.');
    if (outcome.course_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'Không thể xóa chuẩn đầu ra thuộc phiên bản môn học đã ban hành.');
    }
    const course = await requireCourseRow(db, outcome.course_id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền xóa chuẩn đầu ra này.');
    assertCourseEditable(course, 'xóa chuẩn đầu ra môn học');

    const usage = await inspectCourseOutcomeUsage(db, outcome);
    if (!usage.can_hard_delete) {
      fail(409, 'OUTCOME_IN_USE', usage.delete_block_reason);
    }

    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('DELETE FROM outcome_assessment_links WHERE outcome_id = ?').run(outcome.id);
      await db.prepare("UPDATE question_bank_items SET clo_id = NULL WHERE clo_id = ?").run(outcome.id);
      await db.prepare("UPDATE assignment_bank_items SET clo_id = NULL WHERE clo_id = ?").run(outcome.id);
      await db.prepare("UPDATE resource_assets SET clo_id = NULL WHERE clo_id = ?").run(outcome.id);
      await db.prepare('DELETE FROM course_clos WHERE id = ? AND course_version_id IS NULL').run(outcome.id);
      const nextList = await db.prepare('SELECT code, title, description FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
      await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(nextList.map((x) => ({ code: x.code, text: x.title || x.description }))), now, course.id);
    });
    return { deleted_id: outcome.id };
  });

  // Nguồn đánh giá môn học & liên kết 2 chiều
  route('GET', '/courses/:id/assessment-source-candidates', async ({ db, user, params, url }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const course = await requireCourseRow(db, params.id);
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem học liệu môn học này.');
    const classId = (url.searchParams.get('class_id') || '').trim() || null;
    const { candidates } = await resolveCourseAssessmentSourcesMap(db, course.id, classId);
    return { course_id: course.id, ...candidates };
  });

  route('GET', '/outcomes/:outcomeId/assessment-links', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const outcome = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.outcomeId);
    if (!outcome) fail(404, 'OUTCOME_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra môn học.');
    const course = await requireCourseRow(db, outcome.course_id);
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem liên kết đánh giá.');
    const { byKey } = await resolveCourseAssessmentSourcesMap(db, course.id);
    const linkRows = await db.prepare('SELECT * FROM outcome_assessment_links WHERE outcome_id = ?').all(outcome.id);
    return {
      outcome_id: outcome.id,
      items: linkRows.map((lr) => {
        const meta = byKey.get(`${lr.source_type}:${lr.source_id}`);
        return {
          id: lr.id,
          source_type: lr.source_type,
          source_id: lr.source_id,
          type_label: meta?.type_label || lr.source_type,
          title: meta?.title || lr.source_id,
          max_points: meta?.max_points ?? null,
          meta: meta?.meta || '',
        };
      }),
    };
  });

  route('PUT', '/outcomes/:outcomeId/assessment-links', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const outcome = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.outcomeId);
    if (!outcome) fail(404, 'OUTCOME_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra môn học.');
    if (outcome.course_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'Không thể sửa liên kết đánh giá của phiên bản môn học đã ban hành.');
    }
    const course = await requireCourseRow(db, outcome.course_id);
    if (!await canEditCourseDraft(db, user, course)) {
      fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền gắn nguồn đánh giá cho chuẩn đầu ra này.');
    }
    const { byKey } = await resolveCourseAssessmentSourcesMap(db, course.id);
    const rawLinks = Array.isArray(body?.links) ? body.links : [];
    const normalized = [];
    const seen = new Set();
    for (const lnk of rawLinks) {
      const st = String(lnk?.source_type || '').toUpperCase();
      const sid = String(lnk?.source_id || '').trim();
      if (!VALID_ASSESSMENT_SOURCE_TYPES.includes(st) || !sid) {
        fail(422, 'INVALID_ASSESSMENT_LINK', 'Thông tin nguồn đánh giá không hợp lệ.');
      }
      if (!byKey.has(`${st}:${sid}`)) {
        fail(422, 'ASSESSMENT_SOURCE_OUT_OF_COURSE', 'Nguồn đánh giá không tồn tại hoặc không thuộc môn học này.');
      }
      const k = `${st}:${sid}`;
      if (seen.has(k)) continue;
      seen.add(k);
      normalized.push({ source_type: st, source_id: sid });
    }

    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('DELETE FROM outcome_assessment_links WHERE outcome_id = ? AND course_version_id IS NULL').run(outcome.id);
      for (const lnk of normalized) {
        await db
          .prepare(
            `INSERT INTO outcome_assessment_links (id, course_id, course_version_id, outcome_id, source_type, source_id, created_by, created_at)
             VALUES (?, ?, NULL, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
          )
          .run(`oal_${crypto.randomBytes(6).toString('hex')}`, course.id, outcome.id, lnk.source_type, lnk.source_id, user.id, now);
      }
      // Mirror ngược lại cột clo_id cũ trên ngân hàng câu hỏi / bài tập
      await db.prepare("UPDATE question_bank_items SET clo_id = NULL WHERE clo_id = ?").run(outcome.id);
      await db.prepare("UPDATE assignment_bank_items SET clo_id = NULL WHERE clo_id = ?").run(outcome.id);
      for (const lnk of normalized) {
        if (lnk.source_type === 'QUESTION') {
          await db.prepare('UPDATE question_bank_items SET clo_id = COALESCE(clo_id, ?) WHERE id = ?').run(outcome.id, lnk.source_id);
        } else if (lnk.source_type === 'ASSIGNMENT') {
          await db.prepare('UPDATE assignment_bank_items SET clo_id = COALESCE(clo_id, ?) WHERE id = ?').run(outcome.id, lnk.source_id);
        }
      }
    });

    const refreshed = await db.prepare('SELECT * FROM outcome_assessment_links WHERE outcome_id = ?').all(outcome.id);
    return {
      outcome_id: outcome.id,
      items: refreshed.map((lr) => {
        const meta = byKey.get(`${lr.source_type}:${lr.source_id}`);
        return {
          id: lr.id,
          source_type: lr.source_type,
          source_id: lr.source_id,
          type_label: meta?.type_label || lr.source_type,
          title: meta?.title || lr.source_id,
          max_points: meta?.max_points ?? null,
        };
      }),
    };
  });

  route('GET', '/assessment-sources/:sourceType/:sourceId/outcomes', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const sourceType = String(params.sourceType || '').toUpperCase();
    if (!VALID_ASSESSMENT_SOURCE_TYPES.includes(sourceType)) {
      fail(422, 'INVALID_SOURCE_TYPE', 'Loại học liệu không hợp lệ.');
    }
    const map = await getSourceOutcomeIdsMap(db, sourceType, [params.sourceId]);
    return { source_type: sourceType, source_id: params.sourceId, outcomes: map.get(params.sourceId) || [] };
  });

  route('PUT', '/assessment-sources/:sourceType/:sourceId/outcomes', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const sourceType = String(params.sourceType || '').toUpperCase();
    if (!VALID_ASSESSMENT_SOURCE_TYPES.includes(sourceType)) {
      fail(422, 'INVALID_SOURCE_TYPE', 'Loại học liệu không hợp lệ.');
    }
    const sourceId = params.sourceId;
    let courseId = body?.course_id ? String(body.course_id).trim() : null;
    if (sourceType === 'QUESTION') {
      const q = await db.prepare('SELECT course_id FROM question_bank_items WHERE id = ? AND deleted_at IS NULL').get(sourceId);
      if (!q) fail(404, 'QUESTION_NOT_FOUND', 'Không tìm thấy câu hỏi.');
      courseId = q.course_id;
    } else if (sourceType === 'ASSIGNMENT') {
      const a = await db.prepare('SELECT course_id FROM assignment_bank_items WHERE id = ? AND deleted_at IS NULL').get(sourceId);
      if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
      courseId = a.course_id;
    } else if (sourceType === 'EXAM') {
      const ex = await db.prepare('SELECT course_id FROM course_exam_templates WHERE id = ? AND deleted_at IS NULL').get(sourceId);
      if (!ex) fail(404, 'EXAM_TEMPLATE_NOT_FOUND', 'Không tìm thấy bài kiểm tra mẫu.');
      courseId = ex.course_id;
    } else if (sourceType === 'COMPONENT') {
      const comp = await db.prepare('SELECT course_id FROM course_assessment_components WHERE id = ?').get(sourceId);
      if (!comp) fail(404, 'COMPONENT_NOT_FOUND', 'Không tìm thấy đầu điểm môn học.');
      courseId = comp.course_id;
    } else if (sourceType === 'CLASS_EXAM') {
      const ce = await db.prepare('SELECT course_id FROM class_exams WHERE id = ?').get(sourceId);
      if (!ce) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra lớp.');
      courseId = ce.course_id;
    } else if (sourceType === 'CLASS_ASSIGNMENT') {
      const ca = await db.prepare('SELECT course_id FROM class_assignments WHERE id = ?').get(sourceId);
      if (!ca) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập lớp.');
      courseId = ca.course_id;
    }
    if (courseId) {
      const course = await requireCourseRow(db, courseId);
      if (!await canEditCourseDraft(db, user, course)) {
        fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền gắn chuẩn đầu ra cho học liệu của môn học này.');
      }
    }
    const resolved = await tx(db, async () =>
      await syncSourceOutcomeLinks(db, {
        courseId,
        sourceType,
        sourceId,
        outcomeIds: body?.outcome_ids || [],
        actorId: user.id,
      })
    );
    const map = await getSourceOutcomeIdsMap(db, sourceType, [sourceId]);
    return { source_type: sourceType, source_id: sourceId, outcome_ids: resolved, outcomes: map.get(sourceId) || [] };
  });

  // =========================================================================
  // 6. CHUẨN ĐẦU RA KHUNG CHƯƠNG TRÌNH & LIÊN KẾT N:N DẠNG CHECKBOX
  // =========================================================================

  route('GET', '/curricula/:id/outcomes', async ({ db, user, params, url }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const curr = await requireCurriculumRow(db, params.id);
    assertCurriculumViewScope(user, curr);
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    const { versionRow, versions, plos, subjects, mappings } = await computePloCloMatrixState(db, curr, versionId);
    const groups = await listOutcomeGroups(db, { includeInactive: true });
    const groupMap = new Map(groups.map((g) => [g.id, g]));

    const linksByProgramOutcome = new Map();
    const courseOutcomeById = new Map();
    const courseOutcomeByCode = new Map();
    const subjectMetaByCourseId = new Map();
    const subjectOutGroups = subjects.map((s) => {
      subjectMetaByCourseId.set(s.course_id, s);
      const outcomes = (s.clos || []).map((cl) => {
        const dto = {
          id: cl.id,
          source_clo_id: cl.source_clo_id || null,
          course_id: s.course_id,
          course_code: s.course_code,
          course_title: s.course_title,
          course_version_id: s.course_version_id,
          code: cl.code,
          title: cl.title || cl.code,
          name: cl.title && cl.title !== cl.code ? cl.title : (cl.description || cl.code),
          description: cl.description || '',
          eval_method: cl.eval_method || null,
          pass_threshold_pct: cl.pass_threshold_pct !== null && cl.pass_threshold_pct !== undefined ? Number(cl.pass_threshold_pct) : null,
          is_required: cl.is_required === null || cl.is_required === undefined ? null : Boolean(cl.is_required),
          status: cl.status || 'ACTIVE',
          is_legacy_unconfigured: !cl.eval_method,
        };
        courseOutcomeById.set(cl.id, dto);
        if (cl.source_clo_id && !courseOutcomeById.has(cl.source_clo_id)) {
          courseOutcomeById.set(cl.source_clo_id, dto);
        }
        if (cl.code) {
          courseOutcomeByCode.set(`${s.course_id}:${String(cl.code).toUpperCase()}`, dto);
        }
        return dto;
      });
      return {
        course_id: s.course_id,
        course_code: s.course_code,
        course_title: s.course_title,
        course_version_id: s.course_version_id,
        course_version_label: s.course_version_label,
        outcomes,
      };
    });

    for (const m of mappings) {
      const arr = linksByProgramOutcome.get(m.plo_id) || [];
      let co = courseOutcomeById.get(m.clo_id);
      if (!co && m.clo_id) {
        const rawClo = await db.prepare('SELECT id, course_id, source_clo_id, code, title, description FROM course_clos WHERE id = ?').get(m.clo_id);
        if (rawClo) {
          co = (rawClo.source_clo_id && courseOutcomeById.get(rawClo.source_clo_id))
            || (rawClo.code && courseOutcomeByCode.get(`${rawClo.course_id}:${String(rawClo.code).toUpperCase()}`));
          if (!co) {
            const sm = subjectMetaByCourseId.get(rawClo.course_id);
            co = {
              id: m.clo_id,
              course_code: sm?.course_code || '',
              course_title: sm?.course_title || '',
              course_version_id: m.course_version_id || null,
              code: rawClo.code || '',
              name: rawClo.title && rawClo.title !== rawClo.code ? rawClo.title : (rawClo.description || rawClo.code || ''),
            };
          }
        }
      }
      const sm = subjectMetaByCourseId.get(m.course_id);
      const resolvedId = co?.id || m.clo_id;
      if (arr.some((x) => x.course_outcome_id === resolvedId)) continue;
      arr.push({
        mapping_id: m.id,
        course_id: m.course_id,
        course_version_id: m.course_version_id || co?.course_version_id || null,
        course_code: co?.course_code || sm?.course_code || '',
        course_title: co?.course_title || sm?.course_title || '',
        course_outcome_id: resolvedId,
        course_outcome_code: co?.code || m.clo_code || '',
        course_outcome_name: co?.name || '',
      });
      linksByProgramOutcome.set(m.plo_id, arr);
    }

    const eff = getEffectiveCurriculumLifecycle(curr);
    const canManage =
      !versionRow &&
      hasOutcomePermission(user, 'outcomes.manage') &&
      (isAdmin(user) || ((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, curr.department_id))) &&
      eff === 'DRAFT';

    const programOutcomes = [];
    for (const p of plos) {
      const grp = p.group_id ? groupMap.get(p.group_id) : null;
      const rule = p.aggregation_rule || null;
      const isReq = p.is_required === null || p.is_required === undefined ? null : Boolean(p.is_required);
      const isLegacy = !rule;
      const linked = linksByProgramOutcome.get(p.id) || [];
      const displayName = p.title && p.title !== p.code ? p.title : (p.description || p.code);
      const usedInCohort = versionRow
        ? false
        : Boolean(
            (await db
              .prepare('SELECT cohort_id, program_outcomes_json FROM cohort_outcome_configs')
              .all()).some((cr) => safeJson(cr.program_outcomes_json, []).some((x) => x.id === p.id || x.snapshot_id === p.id))
          );

      programOutcomes.push({
        id: p.id,
        curriculum_id: curr.id,
        curriculum_version_id: p.curriculum_version_id || null,
        source_plo_id: p.source_plo_id || null,
        code: p.code,
        title: p.title || p.code,
        name: displayName,
        description: p.description === displayName ? '' : (p.description || ''),
        group_id: p.group_id || null,
        group_name: grp?.name || null,
        aggregation_rule: rule,
        is_required: isReq,
        status: p.status || 'ACTIVE',
        sort_order: Number(p.sort_order || 10),
        is_legacy_unconfigured: isLegacy,
        linked_course_outcomes: linked,
        linked_course_outcome_ids: linked.map((l) => l.course_outcome_id),
        can_hard_delete: !versionRow && !usedInCohort,
        delete_block_reason: usedInCohort ? 'Chuẩn đầu ra chương trình đã được kế thừa sang khóa học đang triển khai.' : null,
      });
    }

    return {
      curriculum: {
        id: curr.id,
        code: curr.code,
        title: curr.title,
        lifecycle_status: eff,
        version: curr.version,
      },
      scope_version_id: versionRow?.id || null,
      versions,
      groups: groups.filter((g) => g.is_active),
      can_manage: canManage,
      program_outcomes: programOutcomes,
      subjects_with_outcomes: subjectOutGroups,
    };
  });

  route('POST', '/curricula/:id/outcomes', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'khai báo chuẩn đầu ra chương trình');

    const name = text(body, 'name', { max: 200, label: 'tên chuẩn đầu ra' })
      || text(body, 'title', { required: true, min: 2, max: 200, label: 'tên chuẩn đầu ra' });
    const description = text(body, 'description', { max: 1500, label: 'mô tả chi tiết' }) || '';
    const aggRule = oneOf(body, 'aggregation_rule', VALID_AGG_RULES, { fallback: 'ALL', label: 'điều kiện đạt' });
    const isRequired = body?.is_required === false ? 0 : 1;
    const status = oneOf(body, 'status', VALID_OUTCOME_STATUSES, { fallback: 'ACTIVE', label: 'trạng thái' });
    const groupId = body?.group_id ? String(body.group_id).trim() : null;
    if (groupId) {
      const grp = await db.prepare('SELECT id FROM outcome_groups WHERE id = ?').get(groupId);
      if (!grp) fail(422, 'INVALID_GROUP', 'Nhóm chuẩn đầu ra không tồn tại.');
    }

    const linkedCoIds = [...new Set((Array.isArray(body?.linked_course_outcome_ids) ? body.linked_course_outcome_ids : []).map((x) => String(x || '').trim()).filter(Boolean))];
    const subjectCourseIds = new Set(
      (await db.prepare('SELECT course_id FROM curriculum_subjects WHERE curriculum_id = ?').all(curr.id)).map((r) => r.course_id)
    );
    const validatedLinks = [];
    for (const coId of linkedCoIds) {
      const co = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(coId);
      if (!co) fail(404, 'COURSE_OUTCOME_NOT_FOUND', `Không tìm thấy chuẩn đầu ra môn học (${coId}).`);
      if (!subjectCourseIds.has(co.course_id)) {
        fail(422, 'COURSE_NOT_IN_CURRICULUM', `Chuẩn đầu ra "${co.code}" thuộc môn học không nằm trong khung chương trình này.`);
      }
      validatedLinks.push(co);
    }

    const maxSort = Number(
      (await db.prepare('SELECT COALESCE(MAX(sort_order), 0) m FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL').get(curr.id))?.m || 0
    );
    const sortOrder = Number.isFinite(Number(body?.sort_order)) ? Number(body.sort_order) : maxSort + 10;
    const id = `plo_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    let createdRow = null;

    await tx(db, async () => {
      const { code } = await nextProgramOutcomeCode(db, curr.id);
      await db
        .prepare(
          `INSERT INTO curriculum_plos (
             id, curriculum_id, curriculum_version_id, source_plo_id, code, title, description,
             assessment_level, evidence, group_id, aggregation_rule, is_required, status, sort_order, created_at, updated_at
           ) VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id, curr.id, code, name.slice(0, 160), description || name,
          aggRule === 'ALL' ? 'Đạt tất cả' : 'Đạt ít nhất một',
          groupId, aggRule, isRequired, status, sortOrder, now, now
        );

      for (const co of validatedLinks) {
        await db
          .prepare(
            `INSERT INTO plo_clo_mappings (
               id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id,
               mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at
             ) VALUES (?, ?, NULL, ?, ?, ?, ?, 'R', NULL, '', '', ?, ?)`
          )
          .run(`pcm_${crypto.randomBytes(5).toString('hex')}`, curr.id, id, co.course_id, co.course_version_id || null, co.id, now, now);
      }
      createdRow = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(id);
    });

    return [201, {
      ...createdRow,
      name: createdRow.title || createdRow.description,
      is_required: Boolean(createdRow.is_required),
      linked_course_outcome_ids: validatedLinks.map((c) => c.id),
    }];
  });

  route('PATCH', '/program-outcomes/:outcomeId', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const row = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(params.outcomeId);
    if (!row) fail(404, 'PROGRAM_OUTCOME_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra chương trình.');
    if (row.curriculum_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'Không thể sửa chuẩn đầu ra thuộc phiên bản khung chương trình đã ban hành.');
    }
    const curr = await requireCurriculumRow(db, row.curriculum_id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'chỉnh sửa chuẩn đầu ra chương trình');

    const updates = {};
    if ('name' in body || 'title' in body) {
      const nextName = text(body, 'name', { max: 200, label: 'tên chuẩn đầu ra' })
        || text(body, 'title', { required: true, min: 2, max: 200, label: 'tên chuẩn đầu ra' });
      updates.title = nextName.slice(0, 160);
      if (!('description' in body)) updates.description = row.description === row.title ? nextName : (row.description || nextName);
    }
    if ('description' in body) {
      updates.description = text(body, 'description', { max: 1500, label: 'mô tả chi tiết' }) || (updates.title || row.title || row.code);
    }
    if ('group_id' in body) {
      const gid = body.group_id ? String(body.group_id).trim() : null;
      if (gid && !(await db.prepare('SELECT id FROM outcome_groups WHERE id = ?').get(gid))) {
        fail(422, 'INVALID_GROUP', 'Nhóm chuẩn đầu ra không tồn tại.');
      }
      updates.group_id = gid;
    }
    if ('aggregation_rule' in body) {
      updates.aggregation_rule = oneOf(body, 'aggregation_rule', VALID_AGG_RULES, { required: true, label: 'điều kiện đạt' });
      updates.assessment_level = updates.aggregation_rule === 'ALL' ? 'Đạt tất cả' : 'Đạt ít nhất một';
    }
    if ('is_required' in body) updates.is_required = body.is_required ? 1 : 0;
    if ('status' in body) updates.status = oneOf(body, 'status', VALID_OUTCOME_STATUSES, { required: true, label: 'trạng thái' });
    if ('sort_order' in body && Number.isFinite(Number(body.sort_order))) updates.sort_order = Number(body.sort_order);

    let validatedLinks = null;
    if ('linked_course_outcome_ids' in body) {
      const linkedCoIds = [...new Set((Array.isArray(body.linked_course_outcome_ids) ? body.linked_course_outcome_ids : []).map((x) => String(x || '').trim()).filter(Boolean))];
      const subjectCourseIds = new Set(
        (await db.prepare('SELECT course_id FROM curriculum_subjects WHERE curriculum_id = ?').all(curr.id)).map((r) => r.course_id)
      );
      validatedLinks = [];
      for (const coId of linkedCoIds) {
        const co = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(coId);
        if (!co) fail(404, 'COURSE_OUTCOME_NOT_FOUND', `Không tìm thấy chuẩn đầu ra môn học (${coId}).`);
        if (!subjectCourseIds.has(co.course_id)) {
          fail(422, 'COURSE_NOT_IN_CURRICULUM', `Chuẩn đầu ra "${co.code}" thuộc môn học không nằm trong khung chương trình này.`);
        }
        validatedLinks.push(co);
      }
    }

    const now = nowIso();
    await tx(db, async () => {
      const keys = Object.keys(updates);
      if (keys.length > 0) {
        await db
          .prepare(`UPDATE curriculum_plos SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
          .run(...keys.map((k) => updates[k]), now, row.id);
      }
      if (validatedLinks !== null) {
        await db.prepare('DELETE FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL AND plo_id = ?').run(curr.id, row.id);
        for (const co of validatedLinks) {
          await db
            .prepare(
              `INSERT INTO plo_clo_mappings (
                 id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id,
                 mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at
               ) VALUES (?, ?, NULL, ?, ?, ?, ?, 'R', NULL, '', '', ?, ?)`
            )
            .run(`pcm_${crypto.randomBytes(5).toString('hex')}`, curr.id, row.id, co.course_id, co.course_version_id || null, co.id, now, now);
        }
      }
    });

    const updated = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(row.id);
    const links = await db.prepare('SELECT clo_id FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL AND plo_id = ?').all(curr.id, row.id);
    return {
      ...updated,
      name: updated.title || updated.description,
      is_required: updated.is_required === null ? null : Boolean(updated.is_required),
      linked_course_outcome_ids: links.map((l) => l.clo_id),
    };
  });

  route('PUT', '/curricula/:id/outcomes/reorder', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'sắp xếp thứ tự chuẩn đầu ra chương trình');
    const orderedIds = Array.isArray(body?.ordered_ids) ? body.ordered_ids.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const now = nowIso();
    await tx(db, async () => {
      for (const [idx, pid] of orderedIds.entries()) {
        await db
          .prepare('UPDATE curriculum_plos SET sort_order = ?, updated_at = ? WHERE id = ? AND curriculum_id = ? AND curriculum_version_id IS NULL')
          .run((idx + 1) * 10, now, pid, curr.id);
      }
    });
    return {
      curriculum_id: curr.id,
      items: await db.prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order ASC, code ASC').all(curr.id),
    };
  });

  route('DELETE', '/program-outcomes/:outcomeId', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const row = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(params.outcomeId);
    if (!row) fail(404, 'PROGRAM_OUTCOME_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra chương trình.');
    if (row.curriculum_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'Không thể xóa chuẩn đầu ra thuộc phiên bản khung chương trình đã ban hành.');
    }
    const curr = await requireCurriculumRow(db, row.curriculum_id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'xóa chuẩn đầu ra chương trình');

    const usedInCohort = (await db.prepare('SELECT cohort_id, program_outcomes_json FROM cohort_outcome_configs').all())
      .some((cr) => safeJson(cr.program_outcomes_json, []).some((x) => x.id === row.id || x.snapshot_id === row.id));
    if (usedInCohort) {
      fail(409, 'OUTCOME_IN_USE', 'Chuẩn đầu ra chương trình đã được kế thừa vào khóa học. Hãy chuyển sang trạng thái ngừng sử dụng.');
    }

    await tx(db, async () => {
      await db.prepare('DELETE FROM plo_clo_mappings WHERE plo_id = ? AND curriculum_version_id IS NULL').run(row.id);
      await db.prepare('DELETE FROM curriculum_plos WHERE id = ? AND curriculum_version_id IS NULL').run(row.id);
    });
    return { deleted_id: row.id };
  });

  // =========================================================================
  // 7. XEM TRƯỚC & ĐỒNG BỘ CẤU HÌNH CHUẨN ĐẦU RA VÀO KHÓA HỌC (§8.3)
  // =========================================================================

  route('GET', '/cohorts/:id/outcomes/sync-preview', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy khóa học.');
    if (!isAdmin(user) && !sameDept(user, cohort.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền truy cập khóa học ngoài đơn vị phụ trách.');
    }
    return await previewCohortOutcomeSync(db, cohort);
  });

  route('POST', '/cohorts/:id/outcomes/sync-from-curriculum', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.manage');
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy khóa học.');
    if (!isAdmin(user) && !((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, cohort.department_id))) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền cập nhật cấu hình chuẩn đầu ra của khóa học này.');
    }
    const preview = await previewCohortOutcomeSync(db, cohort);
    if (!preview.can_sync) {
      fail(409, 'COHORT_OUTCOME_SYNC_BLOCKED', preview.block_reason || 'Không thể đồng bộ cấu hình từ khung chương trình.');
    }
    if (body?.confirmed !== true) {
      fail(422, 'CONFIRMATION_REQUIRED', 'Vui lòng xác nhận trước khi đồng bộ cấu hình chuẩn đầu ra từ khung chương trình.');
    }
    let config = null;
    await tx(db, async () => {
      config = await snapshotCohortOutcomeConfig(
        db,
        cohort.id,
        cohort.curriculum_id,
        preview.target_curriculum_version_id,
        null,
        user.id,
        nowIso()
      );
    });
    return { cohort_id: cohort.id, synced: true, config };
  });
}
