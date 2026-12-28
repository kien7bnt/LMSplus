/**
 * LMSPLUS Phase 3 — Asset Core dùng chung, Phân tách Teaching Bank / Exam Bank,
 * Liên kết N:N nhiều bài học (Link Use / Independent Copy / Co-author),
 * Workflow Engine đa cấp có cấu hình (DRAFT -> REVIEW -> APPROVED -> OFFICIAL),
 * và Ma trận Đề thi Exam Bank.
 */

import crypto from 'node:crypto';
import path from 'node:path';
import { fail, intField, isoDateTimeField, nowIso, oneOf, pageParams, text, tx } from './http.mjs';
import { validateUploadMagicBytes } from '../common/security.mjs';
import { createStorageAdapter } from '../storage/adapter.mjs';
import {
  canApproveDepartmentAcademic,
  canEditCourseDraft,
  canManageCourse,
  canViewCourse,
  courseScopeSql,
  DEFAULT_TENANT_ID,
  hasRbacPermission,
  isAdmin,
  isHeadOfDepartment,
  isStaff,
  safeJson,
  sameDept,
  sameTenant,
  userDepartmentIds,
  userTenantId,
} from './scope.mjs';
import { resolveLessonTreeIds } from './masterSchema.mjs';
import { normalizeQuestionSpec, hydrateQuestionMedia, QuizValidationError } from './quizEngine.mjs';
import { getSourceOutcomeIdsMap, syncSourceOutcomeLinks } from './outcomeLinks.mjs';

export const BANK_SCOPES = ['TEACHING_BANK', 'EXAM_BANK'];
export const ASSET_KINDS = [
  'RESOURCE', 'VIDEO', 'PDF', 'FILE', 'LINK',
  'PRACTICE_QUESTION', 'EXAM_QUESTION', 'ASSIGNMENT', 'QUIZ',
  'EXAM_MATRIX', 'EXAM_PAPER_SET',
];
export const WORKFLOW_STATUSES = ['DRAFT', 'REVIEW', 'APPROVED', 'OFFICIAL', 'REJECTED', 'ARCHIVED'];
export const SHARE_MODES = ['LINK_USE', 'INDEPENDENT_COPY', 'CO_AUTHOR'];
export const PERMISSION_ROLES = ['OWNER', 'CO_AUTHOR', 'CONTRIBUTOR', 'CONSUMER', 'APPROVER'];
export const RESOURCE_ROLES = ['PRIMARY', 'LEARNING_MATERIAL', 'REFERENCE', 'PRACTICE', 'ASSIGNMENT', 'ASSESSMENT'];
export const BLOOM_LEVELS = ['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE'];
export const QUESTION_DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD', 'VERY_HARD'];

const ASSET_ALLOWED_EXT = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
  csv: 'text/csv',
  zip: 'application/zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  mp4: 'video/mp4',
  webm: 'video/webm',
};
const MAX_ASSET_UPLOAD_BYTES = 25 * 1024 * 1024;

export async function resolveWorkflowConfig(
  db,
  { bankScope = 'TEACHING_BANK', assetKind = 'ALL', departmentId = null, tenantId = DEFAULT_TENANT_ID } = {}
) {
  const effTenant = tenantId || DEFAULT_TENANT_ID;
  const rows = await db
    .prepare(
      `SELECT * FROM workflow_configs
       WHERE bank_scope = ? AND is_active = 1
         AND (asset_kind = ? OR asset_kind = 'ALL')
         AND (department_id = ? OR department_id IS NULL)
         AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') IN (?, '${DEFAULT_TENANT_ID}')
       ORDER BY
         CASE WHEN COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ? THEN 0 ELSE 1 END ASC,
         CASE WHEN department_id IS NOT NULL THEN 0 ELSE 1 END ASC,
         CASE WHEN asset_kind <> 'ALL' THEN 0 ELSE 1 END ASC,
         updated_at DESC
       LIMIT 1`
    )
    .all(bankScope, assetKind, departmentId || '', effTenant, effTenant);
  if (rows[0]) {
    return {
      ...rows[0],
      required_levels: Number(rows[0].required_levels || 1),
      level_roles: safeJson(rows[0].level_roles_json, []),
      require_official_release: Number(rows[0].require_official_release ?? 1) === 1,
      enforce_official_for_exam: Number(rows[0].enforce_official_for_exam ?? 1) === 1,
      allow_self_approve: Number(rows[0].allow_self_approve ?? 0) === 1,
    };
  }
  return {
    id: bankScope === 'EXAM_BANK' ? 'wf_exam_strict' : 'wf_teaching_default',
    code: bankScope === 'EXAM_BANK' ? 'WF_EXAM_STRICT' : 'WF_TEACHING_DEFAULT',
    name: bankScope === 'EXAM_BANK' ? 'Quy trình Kho Đề thi' : 'Quy trình Học liệu',
    bank_scope: bankScope,
    asset_kind: 'ALL',
    required_levels: bankScope === 'EXAM_BANK' ? 2 : 1,
    level_roles: [
      { level: 1, label: 'Trưởng bộ môn / Trưởng đơn vị duyệt chuyên môn', roles: ['HEAD_OF_UNIT', 'HEAD_OF_DEPARTMENT', 'ACADEMIC_STAFF', 'ADMIN', 'SUPER_ADMIN'] },
      ...(bankScope === 'EXAM_BANK' ? [{ level: 2, label: 'Phòng Đào tạo / Khảo thí duyệt', roles: ['HEAD_OF_UNIT', 'ACADEMIC_STAFF', 'ADMIN', 'SUPER_ADMIN'] }] : []),
    ],
    require_official_release: true,
    enforce_official_for_exam: bankScope === 'EXAM_BANK',
    allow_self_approve: false,
  };
}

export async function assertOfficialExamAssetIfRequired(
  db,
  { bankScope = 'TEACHING_BANK', assetKind = 'EXAM_QUESTION', workflowStatus = 'DRAFT', departmentId = null, label = 'Học liệu Kho Đề thi' } = {}
) {
  if (bankScope !== 'EXAM_BANK') return;
  const wf = await resolveWorkflowConfig(db, {
    bankScope: 'EXAM_BANK',
    assetKind,
    departmentId,
  });
  if (wf.enforce_official_for_exam && workflowStatus !== 'OFFICIAL') {
    const code =
      assetKind === 'EXAM_PAPER_SET'
        ? 'EXAM_PAPER_SET_NOT_OFFICIAL'
        : assetKind === 'EXAM_MATRIX'
          ? 'EXAM_BLUEPRINT_NOT_OFFICIAL'
          : assetKind === 'ASSIGNMENT'
            ? 'EXAM_ASSIGNMENT_NOT_OFFICIAL'
            : 'EXAM_QUESTION_NOT_OFFICIAL';
    fail(
      422,
      code,
      `${label} đang ở trạng thái "${workflowStatus || 'DRAFT'}", chưa được công bố CHÍNH THỨC (OFFICIAL) nên không thể đưa vào đề thi / lớp học.`
    );
  }
}

export async function assertOfficialExamQuestionIfRequired(db, qbRow) {
  if (!qbRow) return;
  const scope = qbRow.bank_scope || 'TEACHING_BANK';
  if (scope !== 'EXAM_BANK') return;
  const course = qbRow.course_id ? await db.prepare('SELECT department_id FROM courses WHERE id = ?').get(qbRow.course_id) : null;
  await assertOfficialExamAssetIfRequired(db, {
    bankScope: scope,
    assetKind: 'EXAM_QUESTION',
    workflowStatus: qbRow.workflow_status || 'DRAFT',
    departmentId: course?.department_id || null,
    label: 'Câu hỏi thuộc Kho Đề thi',
  });
}

export async function assertCourseAssetsOfficialForPublish(db, courseId) {
  const unofficial = [];
  const seen = new Set();
  const pushItem = (kind, id, title, workflowStatus) => {
    const key = `${kind}:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    unofficial.push({ kind, id, title: title || id, workflow_status: workflowStatus || 'DRAFT' });
  };

  try {
    const linkedRows = await db
      .prepare(
        `SELECT ra.id, ra.asset_kind, ra.title, ra.workflow_status
         FROM lesson_resource_links lrl
         JOIN resource_assets ra ON ra.id = lrl.asset_id
         WHERE lrl.course_id = ? AND lrl.is_active = 1 AND ra.deleted_at IS NULL
           AND ra.workflow_status <> 'OFFICIAL'`
      )
      .all(courseId);
    for (const r of linkedRows) pushItem(r.asset_kind || 'ASSET', r.id, r.title, r.workflow_status);
  } catch { /* ignore */ }

  try {
    const abRows = await db
      .prepare(
        `SELECT ab.id, ab.title, COALESCE(ra.workflow_status, ab.workflow_status, 'OFFICIAL') AS wf_status
         FROM assignment_bank_items ab
         LEFT JOIN resource_assets ra ON ra.id = ab.asset_id
         WHERE ab.course_id = ? AND ab.deleted_at IS NULL
           AND COALESCE(ra.workflow_status, ab.workflow_status, 'OFFICIAL') <> 'OFFICIAL'`
      )
      .all(courseId);
    for (const r of abRows) pushItem('ASSIGNMENT', r.id, r.title, r.wf_status);
  } catch { /* ignore */ }

  try {
    const lrRows = await db
      .prepare(
        `SELECT lr.id, lr.title, COALESCE(ra.workflow_status, lr.workflow_status, 'OFFICIAL') AS wf_status
         FROM learning_resources lr
         LEFT JOIN resource_assets ra ON ra.id = lr.asset_id
         WHERE lr.course_id = ? AND lr.class_id IS NULL AND lr.lesson_id IS NOT NULL AND lr.deleted_at IS NULL
           AND COALESCE(ra.workflow_status, lr.workflow_status, 'OFFICIAL') <> 'OFFICIAL'`
      )
      .all(courseId);
    for (const r of lrRows) pushItem('RESOURCE', r.id, r.title, r.wf_status);
  } catch { /* ignore */ }

  try {
    const tplRows = await db
      .prepare(
        `SELECT cet.id, cet.title, cet.paper_set_id, cet.blueprint_id, cet.question_ids_json,
                ps.workflow_status AS ps_wf, ps.title AS ps_title,
                bp.workflow_status AS bp_wf, bp.title AS bp_title
         FROM course_exam_templates cet
         LEFT JOIN exam_paper_sets ps ON ps.id = cet.paper_set_id AND ps.deleted_at IS NULL
         LEFT JOIN exam_blueprints bp ON bp.id = cet.blueprint_id AND bp.deleted_at IS NULL
         WHERE cet.course_id = ? AND cet.status = 'ACTIVE' AND cet.deleted_at IS NULL`
      )
      .all(courseId);
    for (const t of tplRows) {
      if (t.paper_set_id && t.ps_wf && t.ps_wf !== 'OFFICIAL') {
        pushItem('EXAM_PAPER_SET', t.paper_set_id, t.ps_title || t.title, t.ps_wf);
      }
      if (t.blueprint_id && t.bp_wf && t.bp_wf !== 'OFFICIAL') {
        pushItem('EXAM_MATRIX', t.blueprint_id, t.bp_title || t.title, t.bp_wf);
      }
      const qIds = safeJson(t.question_ids_json, []);
      if (Array.isArray(qIds) && qIds.length > 0) {
        const ph = qIds.map(() => '?').join(',');
        const nonOfficialQs = await db
          .prepare(
            `SELECT qb.id, qb.prompt, COALESCE(ra.workflow_status, qb.workflow_status, 'OFFICIAL') AS wf_status
             FROM question_bank_items qb
             LEFT JOIN resource_assets ra ON ra.id = qb.asset_id
             WHERE qb.id IN (${ph}) AND qb.deleted_at IS NULL
               AND COALESCE(ra.workflow_status, qb.workflow_status, 'OFFICIAL') <> 'OFFICIAL'`
          )
          .all(...qIds);
        for (const q of nonOfficialQs) pushItem('QUESTION', q.id, String(q.prompt || '').slice(0, 120), q.wf_status);
      }
    }
  } catch { /* ignore */ }

  if (unofficial.length > 0) {
    fail(
      422,
      'COURSE_HAS_UNOFFICIAL_ASSETS',
      `Không thể ban hành môn học vì còn ${unofficial.length} học liệu / bài tập / bộ đề đang ở trạng thái Nháp hoặc chưa Công bố chính thức (OFFICIAL). Vui lòng duyệt và công bố Chính thức trước khi ban hành.`,
      { unofficial_assets: unofficial }
    );
  }
}

export function getQuestionFormat(questionType) {
  return String(questionType || '').toUpperCase() === 'SHORT_ANSWER' ? 'ESSAY' : 'OBJECTIVE';
}

export function seededShuffle(list, seedStr) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const hash = crypto.createHash('sha256').update(`${seedStr}:${i}`).digest();
    const num = hash.readUInt32BE(0);
    const j = num % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function sampleAntiCollisionSubset(poolIds, count, existingSets = [], maxOverlap = 0.5, seedPrefix = 'pool') {
  const k = Math.min(Math.max(1, count), poolIds.length);
  if (k >= poolIds.length || existingSets.length === 0) {
    return {
      ids: seededShuffle(poolIds, `${seedPrefix}:0`).slice(0, k),
      maxOverlapObserved: existingSets.length > 0 ? 1 : 0,
      satisfied: existingSets.length === 0 || maxOverlap >= 1,
    };
  }
  let bestIds = null;
  let bestMaxOverlap = Number.POSITIVE_INFINITY;
  for (let attempt = 0; attempt < 100; attempt++) {
    const picked = seededShuffle(poolIds, `${seedPrefix}:${attempt}`).slice(0, k);
    const pickedSet = new Set(picked);
    let maxSeen = 0;
    for (const prevSet of existingSets) {
      let common = 0;
      for (const id of pickedSet) {
        if (prevSet.has(id)) common++;
      }
      const ratio = common / k;
      if (ratio > maxSeen) maxSeen = ratio;
    }
    if (maxSeen <= maxOverlap) {
      return { ids: picked, maxOverlapObserved: maxSeen, satisfied: true };
    }
    if (maxSeen < bestMaxOverlap) {
      bestMaxOverlap = maxSeen;
      bestIds = picked;
    }
  }
  return {
    ids: bestIds || seededShuffle(poolIds, `${seedPrefix}:fallback`).slice(0, k),
    maxOverlapObserved: bestMaxOverlap,
    satisfied: false,
  };
}

const QUESTION_TYPE_LABELS = {
  SINGLE_CHOICE: 'Trắc nghiệm',
  MULTIPLE_CHOICE: 'Trắc nghiệm nhiều đáp án',
  TRUE_FALSE: 'Đúng / Sai',
  FILL_BLANK: 'Điền khuyết',
  SHORT_ANSWER: 'Tự luận',
  ORDERING: 'Sắp xếp từ / câu',
  MATCHING: 'Ghép đôi',
  QUESTION_GROUP: 'Câu hỏi chùm',
};

const DIFFICULTY_LABELS_VI = {
  EASY: 'Dễ',
  MEDIUM: 'Trung bình',
  HARD: 'Khó',
  VERY_HARD: 'Rất khó',
};

export function compileMatrixConfigToRules(matrixConfig) {
  if (!matrixConfig || typeof matrixConfig !== 'object') {
    return [];
  }

  // Hỗ trợ định dạng Wizard 4 bước (Mục / Phần -> Chương -> Lát cắt Loại × Độ khó × Điểm)
  if (Array.isArray(matrixConfig.sections) && matrixConfig.sections.length > 0) {
    const rules = [];
    for (const sec of matrixConfig.sections) {
      if (!sec || typeof sec !== 'object') continue;
      const secName = String(sec.name || '').trim();
      const targetPoints = Math.max(0, Number(sec.target_points || 0));
      const autoMcq = sec.auto_distribute_mcq !== false;
      const chapters = Array.isArray(sec.chapters) ? sec.chapters : [];

      let essayFixedPoints = 0;
      let mcqCount = 0;
      for (const ch of chapters) {
        const slices = Array.isArray(ch?.slices) ? ch.slices : [];
        for (const sl of slices) {
          const cnt = Math.max(0, Math.round(Number(sl?.selected_count || 0)));
          if (cnt <= 0) continue;
          const fmt = sl?.question_format === 'ESSAY' || getQuestionFormat(sl?.question_type) === 'ESSAY' ? 'ESSAY' : 'OBJECTIVE';
          const defScore = Math.max(0.05, Number(sl?.default_score || (fmt === 'ESSAY' ? 1.0 : 0.25)));
          if (fmt === 'ESSAY') essayFixedPoints += cnt * defScore;
          else mcqCount += cnt;
        }
      }
      const remainingForMcq = Math.max(0, targetPoints - essayFixedPoints);
      const autoMcqPoint = autoMcq && mcqCount > 0 ? Math.max(0.05, Math.round((remainingForMcq / mcqCount) * 100) / 100) : null;

      for (const ch of chapters) {
        if (!ch || typeof ch !== 'object') continue;
        const rawChapterId = ch.chapter_id ? String(ch.chapter_id).trim() : null;
        const isGeneral = rawChapterId === '__GENERAL__';
        const chapterId = rawChapterId && !isGeneral ? rawChapterId : null;
        const topicId = ch.topic_id ? String(ch.topic_id).trim() : null;
        const chName = String(ch.chapter_name || 'Nội dung chung môn học').trim();
        const slices = Array.isArray(ch.slices) ? ch.slices : [];

        for (const sl of slices) {
          const cnt = Math.max(0, Math.round(Number(sl?.selected_count || 0)));
          if (cnt <= 0) continue;
          const fmt = sl?.question_format === 'ESSAY' || getQuestionFormat(sl?.question_type) === 'ESSAY' ? 'ESSAY' : 'OBJECTIVE';
          const defScore = Math.max(0.05, Number(sl?.default_score || (fmt === 'ESSAY' ? 1.0 : 0.25)));
          const effPts = fmt === 'OBJECTIVE' && autoMcqPoint !== null ? autoMcqPoint : defScore;
          const diff = QUESTION_DIFFICULTIES.includes(sl?.difficulty) ? sl.difficulty : null;

          rules.push({
            section_name: secName,
            topic_id: isGeneral ? null : topicId,
            chapter_id: chapterId,
            general_only: isGeneral ? true : undefined,
            clo_id: null,
            row_label: secName ? `${secName} --- ${chName}` : chName,
            bloom_level: null,
            difficulty: diff,
            question_type: sl?.question_type ? String(sl.question_type).trim() : null,
            question_format: fmt,
            default_score: Math.round(defScore * 100) / 100,
            question_count: Math.min(100, cnt),
            points_per_question: Math.min(100, Math.max(0.05, Math.round(effPts * 100) / 100)),
          });
        }
      }
    }
    return rules;
  }

  if (!Array.isArray(matrixConfig.rows)) {
    return [];
  }
  const pointsPerCell = matrixConfig.points_per_cell && typeof matrixConfig.points_per_cell === 'object'
    ? matrixConfig.points_per_cell
    : {};
  const rules = [];
  for (const row of matrixConfig.rows) {
    if (!row || typeof row !== 'object') continue;
    const topicId = row.topic_id ? String(row.topic_id).trim() : null;
    const chapterId = row.chapter_id ? String(row.chapter_id).trim() : null;
    const cloId = row.clo_id ? String(row.clo_id).trim() : null;
    const rowLabel = String(row.label || row.title || '').trim();
    const cells = row.cells && typeof row.cells === 'object' ? row.cells : {};

    for (const diff of QUESTION_DIFFICULTIES) {
      const diffCell = cells[diff] && typeof cells[diff] === 'object' ? cells[diff] : {};
      for (const fmt of ['OBJECTIVE', 'ESSAY']) {
        const count = Math.round(Number(diffCell[fmt] || 0));
        if (count > 0) {
          const defaultPts = fmt === 'ESSAY' ? 1.0 : 0.25;
          const cfgPts = Number(pointsPerCell?.[diff]?.[fmt] ?? row?.points?.[diff]?.[fmt] ?? defaultPts);
          const pts = Number.isFinite(cfgPts) && cfgPts > 0 ? Math.round(cfgPts * 100) / 100 : defaultPts;
          rules.push({
            topic_id: topicId,
            chapter_id: chapterId,
            clo_id: cloId,
            row_label: rowLabel,
            bloom_level: null,
            difficulty: diff,
            question_format: fmt,
            question_count: Math.min(100, count),
            points_per_question: Math.min(100, Math.max(0.05, pts)),
          });
        }
      }
    }
  }
  return rules;
}

export async function selectOfficialQuestionsForBlueprint(db, bp, course, { dryRun = false, bankScope } = {}) {
  const effScope = bankScope || bp?.bank_scope || 'EXAM_BANK';
  const isExamVault = effScope === 'EXAM_BANK';
  const wf = await resolveWorkflowConfig(db, {
    bankScope: effScope,
    assetKind: isExamVault ? 'EXAM_QUESTION' : 'PRACTICE_QUESTION',
    departmentId: course?.department_id || null,
  });
  const onlyOfficial = isExamVault && wf.enforce_official_for_exam;
  const rules = safeJson(bp.rules_json, []);
  const rawPool = await db
    .prepare(
      `SELECT qb.*,
              l.chapter_id AS lesson_chapter_id,
              ch.topic_id AS chapter_topic_id,
              ra.workflow_status AS asset_workflow_status
       FROM question_bank_items qb
       LEFT JOIN lessons l ON l.id = qb.lesson_id
       LEFT JOIN chapters ch ON ch.id = COALESCE(l.chapter_id, qb.chapter_id)
       LEFT JOIN resource_assets ra ON ra.id = qb.asset_id
       WHERE qb.course_id = ? AND COALESCE(qb.bank_scope, 'TEACHING_BANK') = ? AND qb.deleted_at IS NULL
         ${onlyOfficial ? "AND COALESCE(ra.workflow_status, qb.workflow_status, 'DRAFT') = 'OFFICIAL'" : ''}`
    )
    .all(course.id, effScope);

  const poolRows = rawPool
    .map((q) => ({
      ...q,
      resolved_chapter_id: q.lesson_chapter_id || q.chapter_id || null,
      resolved_topic_id: q.chapter_topic_id || q.topic_id || null,
      question_format: getQuestionFormat(q.question_type),
      _rand: crypto.randomInt(0, 10000),
    }))
    .sort((a, b) => Number(a.usage_count || 0) - Number(b.usage_count || 0) || a._rand - b._rand);

  const usedIds = new Set();
  const selected = [];
  const gaps = [];

  for (let idx = 0; idx < rules.length; idx++) {
    const r = rules[idx];
    const reqFmt = r.question_format ? String(r.question_format).toUpperCase() : null;
    const needed = Math.max(1, Number(r.question_count || 1));
    const candidates = poolRows.filter((q) => {
      if (usedIds.has(q.id)) return false;
      if (r.clo_id && q.clo_id !== r.clo_id) return false;
      if (r.general_only) {
        if (q.resolved_chapter_id) return false;
      } else if (r.chapter_id && q.resolved_chapter_id !== r.chapter_id) {
        return false;
      } else if (!r.chapter_id && r.topic_id && q.resolved_topic_id !== r.topic_id) {
        return false;
      }
      if (r.difficulty && q.difficulty !== r.difficulty) return false;
      if (r.question_type && q.question_type !== r.question_type) return false;
      if (reqFmt && q.question_format !== reqFmt) return false;
      return true;
    });
    if (candidates.length < needed) {
      gaps.push({
        rule_index: idx + 1,
        row_label: r.row_label || '',
        required: needed,
        available_official: candidates.length,
        clo_id: r.clo_id || null,
        topic_id: r.topic_id || null,
        chapter_id: r.chapter_id || null,
        difficulty: r.difficulty || null,
        question_format: reqFmt,
      });
    }
    for (const q of candidates.slice(0, needed)) {
      usedIds.add(q.id);
      selected.push({
        row: q,
        id: q.id,
        prompt: q.prompt,
        question_type: q.question_type,
        question_format: q.question_format,
        difficulty: q.difficulty,
        bloom_level: q.bloom_level || null,
        clo_id: q.clo_id || null,
        topic_id: q.resolved_topic_id || null,
        chapter_id: q.resolved_chapter_id || null,
        workflow_status: q.asset_workflow_status || q.workflow_status,
        points: Number(r.points_per_question || q.points || 1),
      });
    }
  }

  if (gaps.length > 0 && !dryRun) {
    fail(
      422,
      'INSUFFICIENT_OFFICIAL_QUESTIONS',
      `Kho Đề thi chưa đủ câu hỏi đạt trạng thái CHÍNH THỨC (OFFICIAL) theo ma trận (${gaps.length} tiêu chí thiếu câu hỏi). Lưu ý: câu hỏi ở trạng thái Đã duyệt (APPROVED) nhưng chưa Công bố chính thức không được dùng cho đề thi.`,
      { gaps, selected_preview: selected.map(({ row: _r, ...rest }) => rest) }
    );
  }

  return {
    blueprint_id: bp.id,
    title: bp.title,
    enforced_official_only: onlyOfficial,
    total_selected: selected.length,
    total_points: Math.round(selected.reduce((s, q) => s + q.points, 0) * 100) / 100,
    gaps,
    questions: selected,
  };
}

export async function loadLessonLinkedBundle(db, { courseId, lessonId, classId = null, onlyOfficial = false, forLearner = false } = {}) {
  let linkedAssets = [];
  try {
    const linkRows = await db
      .prepare(
        `SELECT lrl.id AS link_id, lrl.resource_role, lrl.usage_type, lrl.sort_order, lrl.share_mode,
                ra.id AS asset_id, ra.asset_code, ra.bank_scope, ra.asset_kind, ra.title, ra.description,
                ra.workflow_status, ra.current_version_number, ra.legacy_table, ra.legacy_id,
                lr.id AS lr_id, lr.resource_type, lr.storage_provider, lr.storage_key, lr.file_name,
                ab.id AS ab_id, ab.submission_type, ab.max_score,
                qb.id AS qb_id, qb.question_type, qb.difficulty, qb.points,
                ps.id AS ps_id, ps.code AS ps_code, ps.total_questions, ps.total_points, ps.duration_minutes
         FROM lesson_resource_links lrl
         JOIN resource_assets ra ON ra.id = lrl.asset_id
         LEFT JOIN learning_resources lr ON ra.legacy_table = 'learning_resources' AND lr.id = ra.legacy_id AND lr.deleted_at IS NULL
         LEFT JOIN assignment_bank_items ab ON ra.legacy_table = 'assignment_bank_items' AND ab.id = ra.legacy_id AND ab.deleted_at IS NULL
         LEFT JOIN question_bank_items qb ON ra.legacy_table = 'question_bank_items' AND qb.id = ra.legacy_id AND qb.deleted_at IS NULL
         LEFT JOIN exam_paper_sets ps ON ra.legacy_table = 'exam_paper_sets' AND ps.id = ra.legacy_id AND ps.deleted_at IS NULL
         WHERE lrl.lesson_id = ? AND lrl.is_active = 1 AND ra.deleted_at IS NULL
           ${onlyOfficial ? "AND ra.workflow_status = 'OFFICIAL'" : ''}
           ${forLearner ? "AND COALESCE(ra.legacy_table, '') NOT IN ('question_bank_items', 'assignment_bank_items', 'exam_paper_sets')" : ''}
         ORDER BY lrl.sort_order ASC, lrl.linked_at ASC`
      )
      .all(lessonId);
    linkedAssets = linkRows.map((r) => ({
      link_id: r.link_id,
      asset_id: r.asset_id,
      asset_code: r.asset_code,
      bank_scope: r.bank_scope,
      asset_kind: r.asset_kind,
      resource_role: r.resource_role,
      usage_type: r.usage_type,
      title: r.title,
      description: r.description || '',
      workflow_status: r.workflow_status,
      version_number: Number(r.current_version_number || 1),
      legacy_table: r.legacy_table || null,
      legacy_id: r.legacy_id || null,
      resource_id: r.lr_id || null,
      resource_type: r.resource_type || null,
      url: r.storage_provider === 'EXTERNAL_URL' ? r.storage_key : null,
      file_name: r.file_name || null,
      assignment_bank_item_id: r.ab_id || null,
      submission_type: r.submission_type || null,
      max_score: r.max_score != null ? Number(r.max_score) : null,
      question_id: r.qb_id || null,
      question_type: r.question_type || null,
      difficulty: r.difficulty || null,
      points: r.points != null ? Number(r.points) : null,
      paper_set_id: r.ps_id || null,
      paper_set_code: r.ps_code || null,
      total_questions: r.total_questions != null ? Number(r.total_questions) : null,
      total_points: r.total_points != null ? Number(r.total_points) : null,
      duration_minutes: r.duration_minutes != null ? Number(r.duration_minutes) : null,
    }));
  } catch {
    linkedAssets = [];
  }

  let lessonAssignments = [];
  let lessonExams = [];
  if (classId) {
    try {
      const nowMs = Date.now();
      lessonAssignments = (await db
        .prepare(
          `SELECT id, assignment_bank_item_id, title, submission_type, max_score, open_at, due_at, status, is_mandatory
           FROM class_assignments
           WHERE subject_class_id = ? AND lesson_id = ? ${forLearner ? "AND status IN ('PUBLISHED', 'CLOSED')" : "AND status IN ('DRAFT', 'PUBLISHED', 'CLOSED')"}
           ORDER BY created_at ASC`
        )
        .all(classId, lessonId))
        .filter((a) => !forLearner || (Boolean(a.open_at) && !Number.isNaN(Date.parse(a.open_at)) && Date.parse(a.open_at) <= nowMs))
        .map((a) => ({
          id: a.id,
          assignment_bank_item_id: a.assignment_bank_item_id || null,
          title: a.title,
          submission_type: a.submission_type,
          max_score: Number(a.max_score || 10),
          open_at: a.open_at || null,
          due_at: a.due_at || null,
          status: a.status,
          is_mandatory: Boolean(a.is_mandatory ?? 1),
        }));
    } catch { lessonAssignments = []; }
    try {
      lessonExams = (await db
        .prepare(
          `SELECT id, title, time_limit_minutes, max_attempts, pass_score_pct, open_at, close_at, status,
                  (SELECT COUNT(*) FROM class_exam_questions q WHERE q.exam_id = class_exams.id) AS question_count
           FROM class_exams
           WHERE subject_class_id = ? AND lesson_id = ? ${forLearner ? "AND status IN ('PUBLISHED', 'CLOSED')" : "AND status IN ('DRAFT', 'PUBLISHED', 'CLOSED')"}
           ORDER BY created_at ASC`
        )
        .all(classId, lessonId))
        .map((e) => ({
          id: e.id,
          title: e.title,
          time_limit_minutes: Number(e.time_limit_minutes || 20),
          max_attempts: Number(e.max_attempts || 1),
          pass_score_pct: Number(e.pass_score_pct ?? 50),
          open_at: e.open_at || null,
          close_at: e.close_at || null,
          status: e.status,
          question_count: Number(e.question_count || 0),
        }));
    } catch { lessonExams = []; }
  } else if (courseId) {
    try {
      lessonAssignments = (await db
        .prepare(
          `SELECT ab.id, ab.title, ab.submission_type, ab.max_score, ab.due_at, ab.relative_due_days, ab.is_mandatory,
                  COALESCE(ra.workflow_status, ab.workflow_status, 'OFFICIAL') AS workflow_status
           FROM assignment_bank_items ab
           LEFT JOIN resource_assets ra ON ra.id = ab.asset_id
           WHERE ab.course_id = ? AND ab.lesson_id = ? AND ab.deleted_at IS NULL
             ${onlyOfficial ? "AND COALESCE(ra.workflow_status, ab.workflow_status, 'OFFICIAL') = 'OFFICIAL'" : ''}
           ORDER BY ab.created_at ASC`
        )
        .all(courseId, lessonId))
        .map((a) => ({
          id: a.id,
          title: a.title,
          submission_type: a.submission_type,
          max_score: Number(a.max_score || 10),
          due_at: a.due_at || null,
          relative_due_days: a.relative_due_days ?? null,
          is_mandatory: Boolean(a.is_mandatory ?? 1),
          workflow_status: a.workflow_status,
        }));
    } catch { lessonAssignments = []; }
    try {
      lessonExams = (await db
        .prepare(
          `SELECT cet.id, cet.title, cet.time_limit_minutes, cet.max_attempts, cet.pass_score_pct, cet.is_mandatory,
                  cet.paper_set_id, cet.blueprint_id, ps.code AS paper_set_code, ps.workflow_status AS paper_set_status,
                  bp.code AS blueprint_code, bp.workflow_status AS blueprint_status
           FROM course_exam_templates cet
           LEFT JOIN exam_paper_sets ps ON ps.id = cet.paper_set_id AND ps.deleted_at IS NULL
           LEFT JOIN exam_blueprints bp ON bp.id = cet.blueprint_id AND bp.deleted_at IS NULL
           WHERE cet.course_id = ? AND cet.lesson_id = ? AND cet.status = 'ACTIVE' AND cet.deleted_at IS NULL
           ORDER BY cet.sort_order ASC, cet.created_at ASC`
        )
        .all(courseId, lessonId))
        .map((e) => ({
          id: e.id,
          title: e.title,
          time_limit_minutes: Number(e.time_limit_minutes || 30),
          max_attempts: Number(e.max_attempts || 1),
          pass_score_pct: Number(e.pass_score_pct ?? 50),
          is_mandatory: Boolean(e.is_mandatory ?? 1),
          paper_set_id: e.paper_set_id || null,
          paper_set_code: e.paper_set_code || null,
          paper_set_status: e.paper_set_status || null,
          blueprint_id: e.blueprint_id || null,
          blueprint_code: e.blueprint_code || null,
          blueprint_status: e.blueprint_status || null,
        }));
    } catch { lessonExams = []; }
  }

  return { linked_assets: linkedAssets, lesson_assignments: lessonAssignments, lesson_exams: lessonExams };
}

export async function syncLegacyToAssetCore(
  db,
  user,
  {
    legacyTable,
    legacyId,
    bankScope = 'TEACHING_BANK',
    assetKind = 'RESOURCE',
    courseId = null,
    departmentId = null,
    title,
    description = '',
    cloId = null,
    bloomLevel = null,
    difficulty = null,
    tags = [],
    contentSnapshot = {},
    workflowStatus = null,
    lessonId = null,
    resourceRole = 'LEARNING_MATERIAL',
    usageType = 'MANDATORY',
  }
) {
  const existing = await db
    .prepare('SELECT * FROM resource_assets WHERE legacy_table = ? AND legacy_id = ?')
    .get(legacyTable, legacyId);
  const now = nowIso();
  let deptId = departmentId;
  let resolvedTenantId = user ? userTenantId(user) : DEFAULT_TENANT_ID;
  if (courseId) {
    const crs = await db.prepare('SELECT department_id, tenant_id FROM courses WHERE id = ?').get(courseId);
    if (!deptId) deptId = crs?.department_id || null;
    if (crs?.tenant_id) resolvedTenantId = crs.tenant_id;
  }
  const wf = await resolveWorkflowConfig(db, { bankScope, assetKind, departmentId: deptId, tenantId: resolvedTenantId });
  const initialStatus = workflowStatus || 'DRAFT';

  if (!existing) {
    const assetId = `ast_${crypto.randomBytes(6).toString('hex')}`;
    const verId = `av_${assetId}_v1`;
    const prefix = assetKind === 'QUIZ' ? 'EX' : assetKind === 'ASSIGNMENT' ? 'AB' : assetKind.includes('QUESTION') ? 'QB' : 'RES';
    const assetCode = `${prefix}-${String(legacyId).slice(-6).toUpperCase()}`;

    await db
      .prepare(
        `INSERT INTO resource_assets (
           id, tenant_id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
           legacy_table, legacy_id, title, description, clo_id, bloom_level, difficulty, tags_json,
           current_version_number, latest_version_id, official_version_id, workflow_status, workflow_config_id,
           current_approval_level, required_approval_levels, created_by, official_published_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        assetId, resolvedTenantId, assetCode, bankScope, assetKind, courseId, deptId, user?.id || null,
        legacyTable, legacyId, String(title || '').slice(0, 180) || assetCode, description || '',
        cloId || null, bloomLevel || null, difficulty || null, JSON.stringify(tags || []),
        verId, initialStatus === 'OFFICIAL' ? verId : null, initialStatus, wf.id,
        initialStatus === 'OFFICIAL' ? wf.required_levels : 0, wf.required_levels,
        user?.id || null, initialStatus === 'OFFICIAL' ? now : null, now, now
      );

    await db
      .prepare(
        `INSERT INTO resource_asset_versions (
           id, asset_id, version_number, version_label, content_snapshot_json, change_note,
           workflow_status, created_by, created_by_name, created_at
         ) VALUES (?, ?, 1, 'v1', ?, 'Khởi tạo phiên bản v1', ?, ?, ?, ?)`
      )
      .run(verId, assetId, JSON.stringify(contentSnapshot || {}), initialStatus, user?.id || null, user?.full_name || '', now);

    if (user?.id) {
      await db
        .prepare(
          `INSERT INTO resource_permissions (
             id, asset_id, subject_type, subject_id, permission_role, share_mode, granted_by, is_active, created_at, updated_at
           ) VALUES (?, ?, 'USER', ?, 'OWNER', 'LINK_USE', ?, 1, ?, ?) ON CONFLICT DO NOTHING`
        )
        .run(`rp_${crypto.randomBytes(5).toString('hex')}`, assetId, user.id, user.id, now, now);
    }

    if (
      legacyTable === 'question_bank_items' ||
      legacyTable === 'assignment_bank_items' ||
      legacyTable === 'learning_resources' ||
      legacyTable === 'course_exam_templates'
    ) {
      await db.prepare(`UPDATE ${legacyTable} SET asset_id = ?, bank_scope = ?, workflow_status = ? WHERE id = ?`)
        .run(assetId, bankScope, initialStatus, legacyId);
    }

    if (lessonId && courseId) {
      await db
        .prepare(
          `INSERT INTO lesson_resource_links (
             id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role, usage_type,
             sort_order, linked_by, linked_by_name, linked_at, is_active
           ) VALUES (?, ?, ?, ?, ?, 'LINK_USE', ?, ?, 10, ?, ?, ?, 1) ON CONFLICT DO NOTHING`
        )
        .run(`lrl_${crypto.randomBytes(5).toString('hex')}`, assetId, verId, courseId, lessonId, resourceRole, usageType, user?.id || null, user?.full_name || '', now);
    }
    return assetId;
  }

  await db
    .prepare(
      `UPDATE resource_assets
       SET title = ?, description = ?, clo_id = ?, bloom_level = ?, difficulty = ?, tags_json = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      String(title || existing.title).slice(0, 180),
      description ?? existing.description,
      cloId !== undefined ? cloId : existing.clo_id,
      bloomLevel !== undefined ? bloomLevel : existing.bloom_level,
      difficulty !== undefined ? difficulty : existing.difficulty,
      JSON.stringify(tags || safeJson(existing.tags_json, [])),
      now,
      existing.id
    );
  if (existing.latest_version_id && contentSnapshot && Object.keys(contentSnapshot).length > 0) {
    await db.prepare('UPDATE resource_asset_versions SET content_snapshot_json = ? WHERE id = ?')
      .run(JSON.stringify(contentSnapshot), existing.latest_version_id);
  }
  return existing.id;
}

export async function syncAssetToLegacyRecord(db, asset, now) {
  if (!asset.legacy_table || !asset.legacy_id) return;
  if (asset.legacy_table === 'question_bank_items') {
    await db
      .prepare(
        `UPDATE question_bank_items
         SET workflow_status = ?, current_version = ?, clo_id = COALESCE(?, clo_id),
             bloom_level = COALESCE(?, bloom_level), tags_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(asset.workflow_status, asset.current_version_number, asset.clo_id || null, asset.bloom_level || null, asset.tags_json || '[]', now, asset.legacy_id);
  } else if (asset.legacy_table === 'assignment_bank_items') {
    await db
      .prepare('UPDATE assignment_bank_items SET workflow_status = ?, current_version = ?, clo_id = COALESCE(?, clo_id), tags_json = ?, updated_at = ? WHERE id = ?')
      .run(asset.workflow_status, asset.current_version_number, asset.clo_id || null, asset.tags_json || '[]', now, asset.legacy_id);
  } else if (asset.legacy_table === 'learning_resources') {
    await db
      .prepare('UPDATE learning_resources SET workflow_status = ?, current_version = ?, title = ?, description = ?, tags_json = ?, updated_at = ? WHERE id = ?')
      .run(asset.workflow_status, asset.current_version_number, asset.title, asset.description || '', asset.tags_json || '[]', now, asset.legacy_id);
  } else if (asset.legacy_table === 'exam_blueprints') {
    await db
      .prepare('UPDATE exam_blueprints SET workflow_status = ?, title = ?, description = ?, updated_at = ? WHERE id = ?')
      .run(asset.workflow_status, asset.title, asset.description || '', now, asset.legacy_id);
  } else if (asset.legacy_table === 'exam_paper_sets') {
    await db
      .prepare('UPDATE exam_paper_sets SET workflow_status = ?, title = ?, description = ?, updated_at = ? WHERE id = ?')
      .run(asset.workflow_status, asset.title, asset.description || '', now, asset.legacy_id);
  } else if (asset.legacy_table === 'course_exam_templates') {
    await db
      .prepare(
        `UPDATE course_exam_templates
         SET workflow_status = ?,
             title = ?,
             description = ?,
             approved_at = CASE WHEN ? = 'OFFICIAL' THEN COALESCE(approved_at, ?) ELSE approved_at END,
             updated_at = ?
         WHERE id = ?`
      )
      .run(asset.workflow_status, asset.title, asset.description || '', asset.workflow_status, now, now, asset.legacy_id);
  }
}

async function isDeptOrAncestorAcademic(db, user, deptId) {
  if (!deptId) return false;
  if (!isStaff(user) && !isHeadOfDepartment(user)) return false;
  const uDepts = new Set(userDepartmentIds(user));
  if (uDepts.size === 0) return false;
  if (uDepts.has(String(deptId))) return true;
  let curId = String(deptId);
  for (let depth = 0; depth < 8; depth++) {
    const row = await db.prepare('SELECT parent_id FROM departments WHERE id = ?').get(curId);
    if (!row?.parent_id) break;
    if (uDepts.has(String(row.parent_id))) return true;
    curId = String(row.parent_id);
  }
  return false;
}

async function listUserHierarchyDeptIds(db, user) {
  const base = userDepartmentIds(user);
  if (base.length === 0 || (!isStaff(user) && !isHeadOfDepartment(user))) return base;
  const seen = new Set(base);
  let frontier = [...base];
  for (let depth = 0; depth < 8 && frontier.length > 0; depth++) {
    const ph = frontier.map(() => '?').join(',');
    const children = await db.prepare(`SELECT id FROM departments WHERE parent_id IN (${ph})`).all(...frontier);
    const next = [];
    for (const c of children) {
      if (c.id && !seen.has(c.id)) {
        seen.add(c.id);
        next.push(c.id);
      }
    }
    frontier = next;
  }
  return [...seen];
}

async function getUserExplicitAssetRoles(db, user, assetId) {
  const depts = userDepartmentIds(user);
  const rows = await db
    .prepare('SELECT * FROM resource_permissions WHERE asset_id = ? AND is_active = 1')
    .all(assetId);
  const matched = new Set();
  for (const r of rows) {
    if (r.subject_type === 'USER' && r.subject_id === user.id) matched.add(r.permission_role);
    if (r.subject_type === 'DEPARTMENT' && depts.includes(r.subject_id)) matched.add(r.permission_role);
  }
  return matched;
}

export async function computeAssetCapabilities(db, user, asset, wfConfig) {
  if (!sameTenant(user, asset)) {
    return {
      explicit_roles: [],
      can_view: false,
      can_edit: false,
      can_create_version: false,
      can_link: false,
      can_copy: false,
      can_manage_permissions: false,
      can_delete: false,
      can_submit_review: false,
      can_approve_step: false,
      can_return_revision: false,
      can_publish_official: false,
      next_approval_level: null,
      next_approval_label: null,
    };
  }
  const explicitRoles = await getUserExplicitAssetRoles(db, user, asset.id);
  const course = asset.course_id ? await db.prepare('SELECT * FROM courses WHERE id = ?').get(asset.course_id) : null;
  const deptId = asset.department_id || course?.department_id || null;
  const admin = isAdmin(user);
  const inHierarchyAcademic = await isDeptOrAncestorAcademic(db, user, deptId);
  const isOwner = admin || asset.owner_user_id === user.id || explicitRoles.has('OWNER') || (course && canManageCourse(db, user, course));
  const isCoAuthor = explicitRoles.has('CO_AUTHOR') || explicitRoles.has('CONTRIBUTOR');
  const isCourseEditor = course ? await canEditCourseDraft(db, user, course) : false;
  const canView =
    isOwner ||
    isCoAuthor ||
    explicitRoles.has('CONSUMER') ||
    explicitRoles.has('APPROVER') ||
    inHierarchyAcademic ||
    (course ? await canViewCourse(db, user, course) : sameDept(user, asset.department_id));

  const status = asset.workflow_status || 'DRAFT';
  const canAuthor = isOwner || isCoAuthor || isCourseEditor;
  const canEdit = canAuthor && ['DRAFT', 'REJECTED'].includes(status);

  const curLevel = Number(asset.current_approval_level || 0);
  const reqLevels = Number(wfConfig?.required_levels || asset.required_approval_levels || 1);
  const levelDefs = Array.isArray(wfConfig?.level_roles) ? wfConfig.level_roles : [];
  const nextDef = levelDefs.find((d) => Number(d.level) === curLevel + 1) || levelDefs[levelDefs.length - 1] || null;
  const userRoles = Array.isArray(user.roles) ? user.roles : [];
  const matchesLevelRole = !nextDef || !Array.isArray(nextDef.roles) || nextDef.roles.some((r) => userRoles.includes(r));
  let isConcurrentTeachingOnly = false;
  if (!admin && !isStaff(user) && isHeadOfDepartment(user) && deptId) {
    try {
      const mem = await db
        .prepare('SELECT membership_type, position_code FROM department_memberships WHERE user_id = ? AND department_id = ? AND is_active = 1 LIMIT 1')
        .get(user.id, deptId);
      const posCode = String(mem?.position_code || '').toUpperCase();
      if (mem && mem.membership_type === 'CONCURRENT' && ['INSTRUCTOR', 'LECTURER', 'TA', 'TEACHING_ASSISTANT'].includes(posCode)) {
        isConcurrentTeachingOnly = true;
      }
    } catch { /* ignore */ }
  }
  const inApproveScope =
    admin ||
    explicitRoles.has('APPROVER') ||
    (!isConcurrentTeachingOnly && (canApproveDepartmentAcademic(user, deptId) || inHierarchyAcademic));
  const blockedSelfApprove = !wfConfig?.allow_self_approve && asset.created_by === user.id && !admin;

  const canApproveStep = status === 'REVIEW' && inApproveScope && (curLevel >= reqLevels || matchesLevelRole) && !blockedSelfApprove;
  const canReturnRevision = ['REVIEW', 'APPROVED'].includes(status) && (admin || explicitRoles.has('APPROVER') || (!isConcurrentTeachingOnly && (canApproveDepartmentAcademic(user, deptId) || inHierarchyAcademic)));
  const canPublishOfficial =
    status === 'APPROVED' &&
    (admin || explicitRoles.has('APPROVER') || (!isConcurrentTeachingOnly && (isStaff(user) || isHeadOfDepartment(user)))) &&
    (admin || explicitRoles.has('APPROVER') || (!isConcurrentTeachingOnly && (sameDept(user, deptId) || inHierarchyAcademic))) &&
    !blockedSelfApprove;

  return {
    explicit_roles: Array.from(explicitRoles),
    can_view: Boolean(canView),
    can_edit: Boolean(canEdit),
    can_create_version: Boolean(canAuthor && ['APPROVED', 'OFFICIAL', 'REVIEW'].includes(status)),
    can_link: Boolean(canView),
    can_copy: Boolean(canView),
    can_manage_permissions: Boolean(isOwner),
    can_delete: Boolean(isOwner),
    can_submit_review: Boolean(canAuthor && ['DRAFT', 'REJECTED'].includes(status)),
    can_approve_step: Boolean(canApproveStep),
    can_return_revision: Boolean(canReturnRevision),
    can_publish_official: Boolean(canPublishOfficial),
    next_approval_level: status === 'REVIEW' ? curLevel + 1 : null,
    next_approval_label: status === 'REVIEW' ? (nextDef?.label || `Cấp duyệt ${curLevel + 1}`) : null,
  };
}

async function hydrateAssetDetail(db, user, asset) {
  const wf = await resolveWorkflowConfig(db, {
    bankScope: asset.bank_scope,
    assetKind: asset.asset_kind,
    departmentId: asset.department_id,
    tenantId: asset.tenant_id || userTenantId(user),
  });
  const [versions, links, permissions, logs, caps, course, clo] = await Promise.all([
    db.prepare('SELECT * FROM resource_asset_versions WHERE asset_id = ? ORDER BY version_number DESC').all(asset.id),
    db
      .prepare(
        `SELECT lrl.*, c.code AS course_code, c.title AS course_title,
                ch.title AS chapter_title, l.title AS lesson_title, av.version_label
         FROM lesson_resource_links lrl
         JOIN courses c ON c.id = lrl.course_id
         JOIN lessons l ON l.id = lrl.lesson_id
         LEFT JOIN chapters ch ON ch.id = l.chapter_id
         LEFT JOIN resource_asset_versions av ON av.id = lrl.asset_version_id
         WHERE lrl.asset_id = ? AND lrl.is_active = 1
         ORDER BY lrl.sort_order ASC, lrl.linked_at DESC`
      )
      .all(asset.id),
    db
      .prepare(
        `SELECT rp.*,
                CASE WHEN rp.subject_type = 'USER' THEN u.full_name ELSE d.name END AS subject_name,
                CASE WHEN rp.subject_type = 'USER' THEN u.code ELSE d.code END AS subject_code
         FROM resource_permissions rp
         LEFT JOIN users u ON rp.subject_type = 'USER' AND u.id = rp.subject_id
         LEFT JOIN departments d ON rp.subject_type = 'DEPARTMENT' AND d.id = rp.subject_id
         WHERE rp.asset_id = ? AND rp.is_active = 1
         ORDER BY CASE WHEN rp.permission_role = 'OWNER' THEN 0 ELSE 1 END, rp.created_at ASC`
      )
      .all(asset.id),
    db.prepare('SELECT * FROM resource_workflow_logs WHERE asset_id = ? ORDER BY created_at DESC').all(asset.id),
    computeAssetCapabilities(db, user, asset, wf),
    asset.course_id ? db.prepare('SELECT id, code, title, department_id FROM courses WHERE id = ?').get(asset.course_id) : Promise.resolve(null),
    asset.clo_id ? db.prepare('SELECT id, code, title, description FROM course_clos WHERE id = ?').get(asset.clo_id) : Promise.resolve(null),
  ]);

  let legacyData = null;
  if (asset.legacy_table === 'question_bank_items' && asset.legacy_id) {
    const qb = await db.prepare('SELECT * FROM question_bank_items WHERE id = ?').get(asset.legacy_id);
    if (qb) {
      legacyData = {
        question_id: qb.id,
        question_type: qb.question_type,
        prompt: qb.prompt,
        options: safeJson(qb.options_json, []),
        answer_key: safeJson(qb.answer_key_json, {}),
        points: Number(qb.points || 1),
        explanation: qb.explanation || '',
        difficulty: qb.difficulty || 'MEDIUM',
        topic_id: qb.topic_id || null,
        chapter_id: qb.chapter_id || null,
        lesson_id: qb.lesson_id || null,
        usage_count: Number(qb.usage_count || 0),
        response_count: Number(qb.response_count || 0),
        correct_count: Number(qb.correct_count || 0),
        actual_difficulty: qb.actual_difficulty !== null && qb.actual_difficulty !== undefined ? Number(qb.actual_difficulty) : null,
        last_calibrated_at: qb.last_calibrated_at || null,
      };
    }
  } else if (asset.legacy_table === 'assignment_bank_items' && asset.legacy_id) {
    const ab = await db.prepare('SELECT * FROM assignment_bank_items WHERE id = ?').get(asset.legacy_id);
    if (ab) {
      legacyData = {
        instructions: ab.instructions,
        submission_type: ab.submission_type,
        max_score: Number(ab.max_score || 10),
        max_attempts: Number(ab.max_attempts || 3),
        due_at: ab.due_at || null,
        relative_due_days: ab.relative_due_days ?? null,
        rubric: safeJson(ab.rubric_json, []),
      };
    }
  } else if (asset.legacy_table === 'learning_resources' && asset.legacy_id) {
    const lr = await db.prepare('SELECT * FROM learning_resources WHERE id = ?').get(asset.legacy_id);
    if (lr) {
      legacyData = {
        resource_type: lr.resource_type,
        storage_provider: lr.storage_provider,
        url: lr.storage_provider === 'EXTERNAL_URL' ? lr.storage_key : null,
        file_name: lr.file_name || null,
        file_size_bytes: lr.file_size_bytes || null,
        visibility: lr.visibility || 'ENROLLED',
        usage_type: lr.usage_type || 'MANDATORY',
      };
    }
  } else if (asset.legacy_table === 'exam_paper_sets' && asset.legacy_id) {
    const ps = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ?').get(asset.legacy_id);
    if (ps) {
      const psQuestions = await db
        .prepare(
          `SELECT psq.*, qb.prompt, qb.question_type, qb.difficulty
           FROM exam_paper_set_questions psq
           LEFT JOIN question_bank_items qb ON qb.id = psq.bank_question_id
           WHERE psq.paper_set_id = ?
           ORDER BY psq.sort_order, psq.id`
        )
        .all(ps.id);
      legacyData = {
        paper_set_id: ps.id,
        code: ps.code,
        duration_minutes: Number(ps.duration_minutes || 45),
        pass_score_pct: Number(ps.pass_score_pct ?? 50),
        total_questions: Number(ps.total_questions || psQuestions.length),
        total_points: Number(ps.total_points || 0),
        questions: psQuestions.map((q) => ({
          bank_question_id: q.bank_question_id,
          prompt: q.prompt || safeJson(q.question_snapshot_json, {}).prompt || '',
          question_type: q.question_type || safeJson(q.question_snapshot_json, {}).question_type || 'SINGLE_CHOICE',
          difficulty: q.difficulty || safeJson(q.question_snapshot_json, {}).difficulty || 'MEDIUM',
          points: Number(q.points || 1),
        })),
      };
    }
  } else if (asset.legacy_table === 'course_exam_templates' && asset.legacy_id) {
    const cet = await db
      .prepare(
        `SELECT cet.*, ps.title AS paper_set_title, ps.total_questions AS paper_set_total_questions,
                bp.title AS blueprint_title, bp.total_questions AS blueprint_total_questions
         FROM course_exam_templates cet
         LEFT JOIN exam_paper_sets ps ON ps.id = cet.paper_set_id AND ps.deleted_at IS NULL
         LEFT JOIN exam_blueprints bp ON bp.id = cet.blueprint_id AND bp.deleted_at IS NULL
         WHERE cet.id = ?`
      )
      .get(asset.legacy_id);
    if (cet) {
      const qIds = safeJson(cet.question_ids_json, []);
      const totalQ = cet.paper_set_id
        ? Number(cet.paper_set_total_questions || 0)
        : cet.blueprint_id
          ? Number(cet.blueprint_total_questions || 0)
          : Array.isArray(qIds) ? qIds.length : 0;
      legacyData = {
        template_id: cet.id,
        scope_type: cet.scope_type,
        source_title: cet.paper_set_id
          ? (cet.paper_set_title || 'Bộ đề chuẩn')
          : cet.blueprint_id
            ? (cet.blueprint_title || 'Ma trận sinh đề')
            : 'Câu hỏi từ ngân hàng',
        time_limit_minutes: Number(cet.time_limit_minutes || 30),
        max_attempts: Number(cet.max_attempts || 1),
        pass_score_pct: Number(cet.pass_score_pct ?? 50),
        is_mandatory: Boolean(cet.is_mandatory),
        total_questions: totalQ,
      };
    }
  } else if (versions[0]?.content_snapshot_json) {
    legacyData = safeJson(versions[0].content_snapshot_json, null);
  }

  let linkedOutcomes = [];
  if (asset.legacy_table === 'question_bank_items' && asset.legacy_id) {
    linkedOutcomes = (await getSourceOutcomeIdsMap(db, 'QUESTION', [asset.legacy_id])).get(asset.legacy_id) || [];
  } else if (asset.legacy_table === 'assignment_bank_items' && asset.legacy_id) {
    linkedOutcomes = (await getSourceOutcomeIdsMap(db, 'ASSIGNMENT', [asset.legacy_id])).get(asset.legacy_id) || [];
  } else if (asset.legacy_table === 'course_exam_templates' && asset.legacy_id) {
    linkedOutcomes = (await getSourceOutcomeIdsMap(db, 'EXAM', [asset.legacy_id])).get(asset.legacy_id) || [];
  }

  return {
    ...asset,
    workflow_config_id: wf.id,
    required_approval_levels: Number(wf.required_levels || asset.required_approval_levels || 1),
    tags: safeJson(asset.tags_json, []),
    tags_json: undefined,
    course: course || null,
    clo: clo || null,
    outcomes: linkedOutcomes,
    outcome_ids: linkedOutcomes.map((o) => o.id),
    workflow_config: wf,
    capabilities: caps,
    versions: versions.map((v) => ({ ...v, content_snapshot: safeJson(v.content_snapshot_json, {}), content_snapshot_json: undefined })),
    lesson_links: links,
    links_count: links.length,
    permissions,
    workflow_logs: logs.map((l) => ({ ...l, actor_roles: safeJson(l.actor_roles_json, []), actor_roles_json: undefined })),
    content: legacyData,
  };
}

export function registerResourceCoreAndWorkflowRoutes(route, { uploadsDir, storage, jwtSecret } = {}) {
  const store = storage || createStorageAdapter({ baseDir: uploadsDir });

  // =========================================================================
  // 1. WORKFLOW CONFIGS (Dùng chung Teaching Bank & Exam Bank)
  // =========================================================================

  route('GET', '/workflow/configs', async ({ db, user }) => {
    const tenantId = userTenantId(user);
    const allRows = await db
      .prepare(
        `SELECT * FROM workflow_configs
         WHERE is_active = 1 AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') IN (?, '${DEFAULT_TENANT_ID}')
         ORDER BY bank_scope ASC, asset_kind ASC`
      )
      .all(tenantId);
    const byKey = new Map();
    for (const r of allRows) {
      const k = `${r.bank_scope}::${r.asset_kind}::${r.department_id || ''}`;
      const isOwn = (r.tenant_id || DEFAULT_TENANT_ID) === tenantId;
      if (!byKey.has(k) || isOwn) byKey.set(k, r);
    }
    const rows = Array.from(byKey.values());
    return {
      items: rows.map((r) => ({
        ...r,
        level_roles: safeJson(r.level_roles_json, []),
        require_official_release: Number(r.require_official_release ?? 1) === 1,
        enforce_official_for_exam: Number(r.enforce_official_for_exam ?? 1) === 1,
        allow_self_approve: Number(r.allow_self_approve ?? 0) === 1,
      })),
    };
  });

  route('PUT', '/workflow/configs/:id', async ({ db, user, body, params }) => {
    if (!hasRbacPermission(user, 'banks.workflow.config', isAdmin(user) || isStaff(user))) {
      fail(403, 'FORBIDDEN', 'Tài khoản của bạn chưa được cấp quyền cấu hình quy trình duyệt học liệu.');
    }
    const tenantId = userTenantId(user);
    const cfg = await db.prepare('SELECT * FROM workflow_configs WHERE id = ?').get(params.id);
    if (!cfg) fail(404, 'WORKFLOW_CONFIG_NOT_FOUND', 'Không tìm thấy cấu hình quy trình duyệt.');
    const cfgTenantId = cfg.tenant_id || DEFAULT_TENANT_ID;
    if (cfgTenantId !== tenantId && cfgTenantId !== DEFAULT_TENANT_ID) {
      fail(403, 'TENANT_ACCESS_DENIED', 'Cấu hình quy trình duyệt thuộc trung tâm đào tạo khác.');
    }

    const requiredLevels = 'required_levels' in body ? intField(body, 'required_levels', { min: 1, max: 3, required: true, label: 'số cấp phê duyệt' }) : Number(cfg.required_levels);
    const requireOfficial = 'require_official_release' in body ? (body.require_official_release ? 1 : 0) : Number(cfg.require_official_release ?? 1);
    const enforceOfficialForExam = 'enforce_official_for_exam' in body ? (body.enforce_official_for_exam ? 1 : 0) : Number(cfg.enforce_official_for_exam ?? 1);
    const allowSelfApprove = 'allow_self_approve' in body ? (body.allow_self_approve ? 1 : 0) : Number(cfg.allow_self_approve ?? 0);
    const levelRoles = Array.isArray(body.level_roles) ? JSON.stringify(body.level_roles.slice(0, 3)) : cfg.level_roles_json;
    const name = 'name' in body ? text(body, 'name', { required: true, min: 3, max: 160, label: 'tên cấu hình' }) : cfg.name;
    const now = nowIso();

    let targetCfgId = cfg.id;
    if (cfgTenantId !== tenantId) {
      const existingTenantCfg = await db
        .prepare(
          `SELECT id FROM workflow_configs
           WHERE bank_scope = ? AND asset_kind = ? AND COALESCE(department_id, '') = COALESCE(?, '')
             AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`
        )
        .get(cfg.bank_scope, cfg.asset_kind, cfg.department_id, tenantId);
      if (existingTenantCfg) {
        targetCfgId = existingTenantCfg.id;
      } else {
        targetCfgId = `wfc_${crypto.randomBytes(5).toString('hex')}`;
        await db
          .prepare(
            `INSERT INTO workflow_configs (
               id, tenant_id, code, name, bank_scope, asset_kind, department_id, required_levels, level_roles_json,
               require_official_release, enforce_official_for_exam, allow_self_approve, is_active, updated_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
          )
          .run(
            targetCfgId, tenantId, `${cfg.code}_${tenantId.slice(-4).toUpperCase()}`, name, cfg.bank_scope, cfg.asset_kind, cfg.department_id,
            requiredLevels, levelRoles, requireOfficial, enforceOfficialForExam, allowSelfApprove, user.id, now, now
          );
      }
    }

    await db
      .prepare(
        `UPDATE workflow_configs
         SET name = ?, required_levels = ?, level_roles_json = ?, require_official_release = ?,
             enforce_official_for_exam = ?, allow_self_approve = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(name, requiredLevels, levelRoles, requireOfficial, enforceOfficialForExam, allowSelfApprove, user.id, now, targetCfgId);

    const updated = await db.prepare('SELECT * FROM workflow_configs WHERE id = ?').get(targetCfgId);

    // Đồng bộ ngay cấu hình quy trình mới sang các học liệu hiện hành chưa lưu trữ (không hạ cấp học liệu đã Chính thức).
    let syncedCount = 0;
    const candidateWhere = [
      'deleted_at IS NULL',
      `COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`,
      "workflow_status IN ('DRAFT', 'REJECTED', 'REVIEW', 'APPROVED')",
      'bank_scope = ?',
    ];
    const candidateParams = [tenantId, updated.bank_scope];
    if (updated.asset_kind && updated.asset_kind !== 'ALL') {
      candidateWhere.push('asset_kind = ?');
      candidateParams.push(updated.asset_kind);
    }
    const candidates = await db
      .prepare(`SELECT * FROM resource_assets WHERE ${candidateWhere.join(' AND ')}`)
      .all(...candidateParams);

    const requireOfficialBool = Number(updated.require_official_release ?? 1) === 1;
    await tx(db, async () => {
      for (const asset of candidates) {
        const effectiveWf = await resolveWorkflowConfig(db, {
          bankScope: asset.bank_scope,
          assetKind: asset.asset_kind,
          departmentId: asset.department_id,
          tenantId,
        });
        if (effectiveWf.id !== updated.id) continue;

        const fromStatus = asset.workflow_status || 'DRAFT';
        const curLevel = Number(asset.current_approval_level || 0);
        let toStatus = fromStatus;
        let nextLevel = curLevel;
        if (fromStatus === 'REVIEW' && curLevel >= requiredLevels) {
          toStatus = requireOfficialBool ? 'APPROVED' : 'OFFICIAL';
          nextLevel = requiredLevels;
        } else if (fromStatus === 'APPROVED' && !requireOfficialBool) {
          toStatus = 'OFFICIAL';
          nextLevel = requiredLevels;
        }

        const statusChanged = toStatus !== fromStatus;
        const metaChanged =
          asset.workflow_config_id !== updated.id ||
          Number(asset.required_approval_levels || 1) !== requiredLevels;
        if (!statusChanged && !metaChanged) continue;

        await db
          .prepare(
            `UPDATE resource_assets
             SET workflow_status = ?, workflow_config_id = ?, current_approval_level = ?, required_approval_levels = ?,
                 approved_by = CASE WHEN ? = 'APPROVED' THEN COALESCE(approved_by, ?) ELSE approved_by END,
                 approved_at = CASE WHEN ? = 'APPROVED' THEN COALESCE(approved_at, ?) ELSE approved_at END,
                 official_published_by = CASE WHEN ? = 'OFFICIAL' THEN COALESCE(official_published_by, ?) ELSE official_published_by END,
                 official_published_at = CASE WHEN ? = 'OFFICIAL' THEN COALESCE(official_published_at, ?) ELSE official_published_at END,
                 official_version_id = CASE WHEN ? = 'OFFICIAL' THEN COALESCE(official_version_id, latest_version_id) ELSE official_version_id END,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(
            toStatus, updated.id, nextLevel, requiredLevels,
            toStatus, user.id,
            toStatus, now,
            toStatus, user.id,
            toStatus, now,
            toStatus,
            now, asset.id
          );

        if (statusChanged) {
          if (asset.latest_version_id) {
            await db.prepare('UPDATE resource_asset_versions SET workflow_status = ? WHERE id = ?').run(toStatus, asset.latest_version_id);
          }
          await db
            .prepare(
              `INSERT INTO resource_workflow_logs (
                 id, asset_id, asset_version_number, from_status, to_status, action, approval_level,
                 comment, actor_id, actor_name, actor_roles_json, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              `rwl_${crypto.randomBytes(5).toString('hex')}`,
              asset.id,
              Number(asset.current_version_number || 1),
              fromStatus,
              toStatus,
              'CONFIG_SYNC',
              nextLevel,
              `Tự động đồng bộ theo cấu hình quy trình "${updated.name}".`,
              user.id,
              user.full_name || '',
              JSON.stringify(user.roles || []),
              now
            );
          const updatedAsset = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
          await syncAssetToLegacyRecord(db, updatedAsset, now);
        }
        syncedCount += 1;
      }
    });

    return {
      ...updated,
      level_roles: safeJson(updated.level_roles_json, []),
      require_official_release: requireOfficialBool,
      enforce_official_for_exam: Number(updated.enforce_official_for_exam ?? 1) === 1,
      allow_self_approve: Number(updated.allow_self_approve ?? 0) === 1,
      synced_assets_count: syncedCount,
    };
  });

  // =========================================================================
  // 2. ASSET CORE ĐỘC LẬP (Resource / Question / Assignment / Matrix)
  // =========================================================================

  route('GET', '/assets', async ({ db, user, url }) => {
    const { page, size, offset } = pageParams(url, 30, 200);
    const bankScope = (url.searchParams.get('bank_scope') || '').trim();
    const assetKind = (url.searchParams.get('asset_kind') || '').trim();
    const statusFilter = (url.searchParams.get('workflow_status') || '').trim();
    const courseId = (url.searchParams.get('course_id') || '').trim();
    const lessonId = (url.searchParams.get('lesson_id') || '').trim();
    const cloId = (url.searchParams.get('clo_id') || '').trim();
    const bloomLevel = (url.searchParams.get('bloom_level') || '').trim();
    const difficulty = (url.searchParams.get('difficulty') || '').trim();
    const onlyOfficial = ['1', 'true'].includes((url.searchParams.get('only_official') || '').toLowerCase());
    const q = (url.searchParams.get('q') || '').trim();

    const tenantId = userTenantId(user);
    const where = ['ra.deleted_at IS NULL', `COALESCE(ra.tenant_id, '${DEFAULT_TENANT_ID}') = ?`];
    const params = [tenantId];

    if (bankScope && BANK_SCOPES.includes(bankScope)) {
      where.push('ra.bank_scope = ?');
      params.push(bankScope);
    }
    if (assetKind) {
      where.push('ra.asset_kind = ?');
      params.push(assetKind);
    }
    if (statusFilter && WORKFLOW_STATUSES.includes(statusFilter)) {
      where.push('ra.workflow_status = ?');
      params.push(statusFilter);
    } else if (onlyOfficial) {
      where.push("ra.workflow_status = 'OFFICIAL'");
    }
    if (courseId) {
      where.push('ra.course_id = ?');
      params.push(courseId);
    }
    if (cloId) {
      where.push('ra.clo_id = ?');
      params.push(cloId);
    }
    if (bloomLevel && BLOOM_LEVELS.includes(bloomLevel)) {
      where.push('ra.bloom_level = ?');
      params.push(bloomLevel);
    }
    if (difficulty && QUESTION_DIFFICULTIES.includes(difficulty)) {
      where.push('ra.difficulty = ?');
      params.push(difficulty);
    }
    if (lessonId) {
      where.push('EXISTS (SELECT 1 FROM lesson_resource_links lrl WHERE lrl.asset_id = ra.id AND lrl.lesson_id = ? AND lrl.is_active = 1)');
      params.push(lessonId);
    }
    if (q) {
      where.push('(LOWER(ra.title) LIKE LOWER(?) OR LOWER(ra.description) LIKE LOWER(?) OR LOWER(ra.asset_code) LIKE LOWER(?) OR LOWER(ra.tags_json) LIKE LOWER(?))');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }

    if (!isAdmin(user)) {
      const scope = courseScopeSql(user, 'c');
      const depts = await listUserHierarchyDeptIds(db, user);
      const deptPh = depts.length ? depts.map(() => '?').join(',') : "''";
      where.push(`(
        ra.owner_user_id = ?
        OR EXISTS (
          SELECT 1 FROM resource_permissions rp
          WHERE rp.asset_id = ra.id AND rp.is_active = 1
            AND ((rp.subject_type = 'USER' AND rp.subject_id = ?) ${depts.length ? `OR (rp.subject_type = 'DEPARTMENT' AND rp.subject_id IN (${deptPh}))` : ''})
        )
        OR (ra.course_id IS NOT NULL AND (${scope.sql}))
        ${depts.length ? `OR ra.department_id IN (${deptPh})` : ''}
      )`);
      params.push(user.id, user.id, ...depts, ...scope.params, ...depts);
    }

    const whereSql = where.join(' AND ');
    const joins = `
      FROM resource_assets ra
      LEFT JOIN courses c ON c.id = ra.course_id
      LEFT JOIN course_clos clo ON clo.id = ra.clo_id
      LEFT JOIN users ou ON ou.id = ra.owner_user_id
    `;
    const total = (await db.prepare(`SELECT COUNT(DISTINCT ra.id) AS n ${joins} WHERE ${whereSql}`).get(...params)).n;
    const rows = await db
      .prepare(
        `SELECT ra.*, c.code AS course_code, c.title AS course_title,
                clo.code AS clo_code, clo.description AS clo_description,
                ou.full_name AS owner_name,
                (SELECT COUNT(*) FROM lesson_resource_links lrl WHERE lrl.asset_id = ra.id AND lrl.is_active = 1) AS links_count
         ${joins}
         WHERE ${whereSql}
         ORDER BY ra.updated_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, size, offset);

    const items = [];
    for (const r of rows) {
      const wf = await resolveWorkflowConfig(db, { bankScope: r.bank_scope, assetKind: r.asset_kind, departmentId: r.department_id });
      const caps = await computeAssetCapabilities(db, user, r, wf);
      items.push({
        id: r.id,
        asset_code: r.asset_code,
        bank_scope: r.bank_scope,
        asset_kind: r.asset_kind,
        course_id: r.course_id,
        course_code: r.course_code || '',
        course_title: r.course_title || '',
        department_id: r.department_id,
        owner_user_id: r.owner_user_id,
        owner_name: r.owner_name || '',
        legacy_table: r.legacy_table,
        legacy_id: r.legacy_id,
        source_asset_id: r.source_asset_id,
        title: r.title,
        description: r.description || '',
        clo_id: r.clo_id,
        clo_code: r.clo_code || '',
        bloom_level: r.bloom_level || null,
        difficulty: r.difficulty || null,
        tags: safeJson(r.tags_json, []),
        current_version_number: Number(r.current_version_number || 1),
        latest_version_id: r.latest_version_id,
        official_version_id: r.official_version_id,
        workflow_config_id: wf.id,
        workflow_status: r.workflow_status,
        current_approval_level: Number(r.current_approval_level || 0),
        required_approval_levels: Number(wf.required_levels || r.required_approval_levels || 1),
        links_count: Number(r.links_count || 0),
        capabilities: caps,
        updated_at: r.updated_at,
      });
    }

    return { items, page, page_size: size, total };
  });

  route('POST', '/assets', async ({ db, user, body }) => {
    const bankScope = oneOf(body, 'bank_scope', BANK_SCOPES, { fallback: 'TEACHING_BANK', label: 'phạm vi ngân hàng' });
    const defaultKind = bankScope === 'EXAM_BANK' ? 'EXAM_QUESTION' : 'RESOURCE';
    const assetKind = oneOf(body, 'asset_kind', ASSET_KINDS, { fallback: defaultKind, label: 'loại học liệu' });

    if (bankScope === 'EXAM_BANK' && !['EXAM_QUESTION', 'EXAM_MATRIX', 'EXAM_PAPER_SET', 'ASSIGNMENT', 'QUIZ'].includes(assetKind)) {
      fail(422, 'BANK_SCOPE_MISMATCH', 'Kho Đề thi (EXAM_BANK) chỉ tiếp nhận Câu hỏi thi, Ma trận đề, Bộ đề hoặc Bài tập đánh giá.');
    }

    const courseId = body.course_id ? text(body, 'course_id', { max: 64, label: 'môn học' }) : null;
    let course = null;
    if (courseId) {
      course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
      if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
      if (!await canEditCourseDraft(db, user, course)) {
        fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền biên tập học liệu cho môn học này.');
      }
    } else if (!isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user)) {
      const depts = userDepartmentIds(user);
      if (depts.length === 0) fail(403, 'BANK_EDIT_FORBIDDEN', 'Tài khoản cần thuộc một Khoa/Bộ môn hoặc chọn môn học được phân công.');
    }

    const assetTenantId = course?.tenant_id || userTenantId(user);
    const deptId = (body.department_id ? String(body.department_id).trim() : null) || course?.department_id || userDepartmentIds(user)[0] || null;
    if (body.department_id && deptId) {
      const deptRow = await db.prepare('SELECT id, tenant_id FROM departments WHERE id = ?').get(deptId);
      if (!deptRow || (deptRow.tenant_id || DEFAULT_TENANT_ID) !== assetTenantId) {
        fail(403, 'TENANT_ACCESS_DENIED', 'Đơn vị thuộc trung tâm đào tạo khác.');
      }
    }
    const cloId = body.clo_id ? text(body, 'clo_id', { max: 64, label: 'CLO' }) : null;
    if (cloId) {
      const clo = await db.prepare('SELECT id, course_id FROM course_clos WHERE id = ?').get(cloId);
      if (!clo || (courseId && clo.course_id !== courseId)) {
        fail(422, 'INVALID_CLO_REFERENCE', 'Chuẩn đầu ra CLO không tồn tại hoặc không thuộc môn học này.');
      }
    }
    const rawBloom = typeof body.bloom_level === 'string' ? body.bloom_level.trim().toUpperCase() : '';
    if (rawBloom && !BLOOM_LEVELS.includes(rawBloom)) {
      fail(422, 'VALIDATION_ERROR', 'Mức độ nhận thức (bloom_level) không hợp lệ.');
    }
    const bloomLevel = rawBloom || null;
    const difficulty = body.difficulty ? oneOf(body, 'difficulty', QUESTION_DIFFICULTIES, { required: true, label: 'độ khó' }) : 'MEDIUM';
    const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12) : [];

    const wf = await resolveWorkflowConfig(db, { bankScope, assetKind, departmentId: deptId, tenantId: assetTenantId });
    const now = nowIso();
    const assetId = `ast_${crypto.randomBytes(6).toString('hex')}`;
    const verId = `av_${assetId}_v1`;
    const assetCode = (body.asset_code ? text(body, 'asset_code', { max: 40 }) : `${bankScope === 'EXAM_BANK' ? 'EX' : 'TB'}-${crypto.randomBytes(3).toString('hex')}`).toUpperCase();

    let title = '';
    let description = text(body, 'description', { max: 2000, label: 'mô tả' }) || '';
    let legacyTable = null;
    let legacyId = null;
    let snapshot = {};

    await tx(db, async () => {
      if (assetKind === 'PRACTICE_QUESTION' || assetKind === 'EXAM_QUESTION') {
        let spec;
        try {
          spec = normalizeQuestionSpec(body, assetKind === 'EXAM_QUESTION' ? 'Câu hỏi thi' : 'Câu hỏi ngân hàng');
        } catch (err) {
          if (err instanceof QuizValidationError) fail(422, 'INVALID_QUIZ_SPEC', err.message);
          throw err;
        }
        title = text(body, 'title', { max: 200 }) || spec.prompt.slice(0, 180);
        legacyTable = 'question_bank_items';
        legacyId = `qb_${crypto.randomBytes(5).toString('hex')}`;
        const firstLessonId = Array.isArray(body.lesson_links) && body.lesson_links[0]?.lesson_id ? body.lesson_links[0].lesson_id : (body.lesson_id || null);
        let qTopicId = body.topic_id ? String(body.topic_id).trim() : null;
        let qChapterId = body.chapter_id ? String(body.chapter_id).trim() : null;
        if (firstLessonId) {
          const resolved = await resolveLessonTreeIds(db, String(firstLessonId));
          qTopicId = resolved?.topic?.id || qTopicId;
          qChapterId = resolved?.chapter?.id || qChapterId;
        } else if (qChapterId && !qTopicId) {
          const chRow = await db.prepare('SELECT topic_id FROM chapters WHERE id = ?').get(qChapterId);
          qTopicId = chRow?.topic_id || null;
        }
        const groupTitle = spec.answer_key?.group_title || '';
        await db
          .prepare(
            `INSERT INTO question_bank_items (
               id, course_id, topic_id, chapter_id, lesson_id, subject, question_type, prompt, options_json, answer_key_json,
               points, explanation, correct_feedback, wrong_feedback, difficulty, tags_json,
               media_url, media_type, media_items_json, child_questions_json, metadata_json,
               bank_scope, asset_id, workflow_status, clo_id, bloom_level, current_version,
               created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, 1, ?, ?, ?)`
          )
          .run(
            legacyId, courseId, qTopicId, qChapterId, firstLessonId, course?.subject || '', spec.question_type, spec.prompt,
            JSON.stringify(spec.options || []), JSON.stringify(spec.answer_key || {}),
            spec.points, spec.explanation || '', spec.correct_feedback || '', spec.wrong_feedback || '',
            difficulty, JSON.stringify(tags),
            spec.media_url || null, spec.media_type || null, JSON.stringify(spec.media_items || []),
            JSON.stringify(spec.child_questions || []), JSON.stringify({ group_title: groupTitle }),
            bankScope, assetId, cloId, bloomLevel, user.id, now, now
          );
        snapshot = { ...spec, group_title: groupTitle, difficulty, clo_id: cloId, topic_id: qTopicId, chapter_id: qChapterId, bloom_level: bloomLevel, tags };
      } else if (assetKind === 'ASSIGNMENT') {
        title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên bài tập' });
        const instructions = text(body, 'instructions', { required: true, max: 10000, label: 'hướng dẫn làm bài' });
        const submissionType = oneOf(body, 'submission_type', ['ONLINE_DIRECT', 'TEXT', 'FILE', 'LINK', 'MIXED'], { fallback: 'MIXED', label: 'hình thức nộp' });
        const maxScore = Number.isFinite(Number(body.max_score)) ? Math.max(1, Math.min(1000, Number(body.max_score))) : 10;
        const maxAttempts = intField(body, 'max_attempts', { min: 1, max: 20, label: 'số lần nộp tối đa' }) ?? 3;
        const allowResubmit = body.allow_resubmit === false ? 0 : 1;
        const dueAt = isoDateTimeField(body, 'due_at', { label: 'hạn nộp' });
        const relDays = dueAt
          ? null
          : (body.relative_due_days === undefined || body.relative_due_days === null || body.relative_due_days === ''
            ? null
            : Math.max(0, Math.min(90, Math.round(Number(body.relative_due_days)))));
        const isMandatory = body.is_mandatory === false ? 0 : 1;
        const rubric = Array.isArray(body.rubric) ? body.rubric.slice(0, 20) : [];
        const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 20) : [];
        const firstLessonId = Array.isArray(body.lesson_links) && body.lesson_links[0]?.lesson_id ? body.lesson_links[0].lesson_id : (body.lesson_id || null);
        if (courseId) {
          let topicId = null;
          let chapterId = null;
          if (firstLessonId) {
            const resolved = await resolveLessonTreeIds(db, String(firstLessonId));
            topicId = resolved?.topic?.id || null;
            chapterId = resolved?.chapter?.id || null;
          }
          legacyTable = 'assignment_bank_items';
          legacyId = `ab_${crypto.randomBytes(5).toString('hex')}`;
          await db.prepare(
            `INSERT INTO assignment_bank_items (
               id, course_id, topic_id, chapter_id, lesson_id, title, description, instructions,
               submission_type, max_score, max_attempts, allow_resubmit, due_at, relative_due_days, is_mandatory,
               rubric_json, attachments_json, tags_json, status, bank_scope, asset_id, workflow_status, clo_id,
               current_version, created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, 'DRAFT', ?, 1, ?, ?, ?)`
          ).run(
            legacyId, courseId, topicId, chapterId, firstLessonId, title, description, instructions,
            submissionType, maxScore, maxAttempts, allowResubmit, dueAt, relDays, isMandatory,
            JSON.stringify(rubric), JSON.stringify(attachments), JSON.stringify(tags), bankScope, assetId, cloId,
            user.id, now, now
          );
        }
        snapshot = { title, description, instructions, submission_type: submissionType, max_score: maxScore, max_attempts: maxAttempts, allow_resubmit: body.allow_resubmit !== false, due_at: dueAt, rubric, tags };
      } else {
        title = text(body, 'title', { required: true, min: 2, max: 200, label: 'tên tài nguyên' });
        const visibility = oneOf(body, 'visibility', ['ENROLLED', 'INSTRUCTOR_ONLY'], { fallback: 'ENROLLED', label: 'quyền xem' });
        const usageType = oneOf(body, 'usage_type', ['MANDATORY', 'REFERENCE'], { fallback: 'MANDATORY', label: 'phân loại' });
        const hasFile = typeof body.data_base64 === 'string' && body.data_base64.trim().length > 0;
        legacyTable = 'learning_resources';
        legacyId = `res_${crypto.randomBytes(6).toString('hex')}`;
        const firstLessonId = Array.isArray(body.lesson_links) && body.lesson_links[0]?.lesson_id ? body.lesson_links[0].lesson_id : (body.lesson_id || null);

        if (hasFile) {
          if (!uploadsDir) fail(500, 'STORAGE_NOT_CONFIGURED', 'Máy chủ chưa cấu hình lưu trữ tệp.');
          const fileName = text(body, 'file_name', { required: true, max: 200, label: 'tên tệp' });
          const ext = path.extname(fileName).slice(1).toLowerCase();
          if (!ASSET_ALLOWED_EXT[ext]) fail(422, 'FILE_TYPE_NOT_ALLOWED', `Định dạng .${ext || '?'} không được hỗ trợ.`);
          const cleanB64 = body.data_base64.includes(',') ? body.data_base64.split(',').pop() : body.data_base64;
          const buf = Buffer.from(cleanB64, 'base64');
          if (!buf.length) fail(422, 'VALIDATION_ERROR', 'Tệp tải lên rỗng.');
          if (buf.length > MAX_ASSET_UPLOAD_BYTES) fail(413, 'FILE_TOO_LARGE', 'Tệp vượt quá giới hạn 25 MB.');
          const magic = validateUploadMagicBytes(buf, ext);
          if (!magic.ok) fail(422, 'INVALID_FILE_CONTENT', magic.message);
          const inferred = ext === 'pdf' ? 'PDF' : ['mp4', 'webm'].includes(ext) ? 'VIDEO' : 'FILE';
          const resType = ['LINK', 'VIDEO', 'PDF', 'FILE'].includes(assetKind) ? assetKind : inferred;
          const storageKey = store.buildKey(resType === 'VIDEO' ? 'videos' : resType === 'PDF' ? 'pdfs' : 'documents', courseId || 'shared', `${legacyId}.${ext}`);
          const stored = await store.putBuffer(storageKey, buf, ASSET_ALLOWED_EXT[ext]);
          const safeName = fileName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');

          await db.prepare(
            `INSERT INTO learning_resources (
               id, course_id, lesson_id, title, description, visibility, usage_type, tags_json,
               resource_type, storage_provider, storage_key, file_name, mime_type, file_size_bytes, checksum_sha256,
               status, processing_status, bank_scope, asset_id, workflow_status, current_version, created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'READY', 'READY', ?, ?, 'DRAFT', 1, ?, ?, ?)`
          ).run(
            legacyId, courseId, firstLessonId, title, description, visibility, usageType, JSON.stringify(tags),
            resType, stored.storageProvider, stored.storageKey, safeName, ASSET_ALLOWED_EXT[ext], stored.sizeBytes,
            stored.checksumSha256, bankScope, assetId, user.id, now, now
          );
          snapshot = { resource_type: resType, storage_provider: stored.storageProvider, file_name: safeName, file_size_bytes: stored.sizeBytes, visibility, usage_type: usageType };
        } else {
          const rawUrl = text(body, 'url', { required: true, max: 2048, label: 'đường dẫn tài nguyên' });
          let u;
          try { u = new URL(rawUrl); } catch { fail(422, 'VALIDATION_ERROR', 'Đường dẫn tài nguyên không hợp lệ.'); }
          if (!['http:', 'https:'].includes(u.protocol)) fail(422, 'VALIDATION_ERROR', 'Chỉ hỗ trợ liên kết http/https.');
          const resType = ['LINK', 'VIDEO', 'PDF', 'FILE'].includes(assetKind) ? assetKind : 'LINK';
          await db.prepare(
            `INSERT INTO learning_resources (
               id, course_id, lesson_id, title, description, visibility, usage_type, tags_json,
               resource_type, storage_provider, storage_key, status, processing_status,
               bank_scope, asset_id, workflow_status, current_version, created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'EXTERNAL_URL', ?, 'READY', 'READY', ?, ?, 'DRAFT', 1, ?, ?, ?)`
          ).run(
            legacyId, courseId, firstLessonId, title, description, visibility, usageType, JSON.stringify(tags),
            resType, u.toString(), bankScope, assetId, user.id, now, now
          );
          snapshot = { resource_type: resType, storage_provider: 'EXTERNAL_URL', url: u.toString(), visibility, usage_type: usageType };
        }
      }

      await db.prepare(
        `INSERT INTO resource_assets (
           id, tenant_id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
           legacy_table, legacy_id, title, description, clo_id, bloom_level, difficulty, tags_json,
           current_version_number, latest_version_id, official_version_id, workflow_status, workflow_config_id,
           current_approval_level, required_approval_levels, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, 'DRAFT', ?, 0, ?, ?, ?, ?)`
      ).run(
        assetId, assetTenantId, assetCode, bankScope, assetKind, courseId, deptId, user.id,
        legacyTable, legacyId, title, description, cloId, bloomLevel, difficulty, JSON.stringify(tags),
        verId, wf.id, wf.required_levels, user.id, now, now
      );

      await db.prepare(
        `INSERT INTO resource_asset_versions (
           id, asset_id, version_number, version_label, content_snapshot_json, change_note,
           workflow_status, created_by, created_by_name, created_at
         ) VALUES (?, ?, 1, 'v1', ?, 'Khởi tạo học liệu mới (Bản nháp)', 'DRAFT', ?, ?, ?)`
      ).run(verId, assetId, JSON.stringify(snapshot), user.id, user.full_name || '', now);

      await db.prepare(
        `INSERT INTO resource_permissions (
           id, asset_id, subject_type, subject_id, permission_role, share_mode, granted_by, is_active, created_at, updated_at
         ) VALUES (?, ?, 'USER', ?, 'OWNER', 'LINK_USE', ?, 1, ?, ?)`
      ).run(`rp_${crypto.randomBytes(5).toString('hex')}`, assetId, user.id, user.id, now, now);

      await db.prepare(
        `INSERT INTO resource_workflow_logs (
           id, asset_id, asset_version_number, from_status, to_status, action, approval_level, comment,
           actor_id, actor_name, actor_roles_json, created_at
         ) VALUES (?, ?, 1, 'NEW', 'DRAFT', 'CREATE', 0, 'Khởi tạo học liệu mới', ?, ?, ?, ?)`
      ).run(`rwl_${crypto.randomBytes(5).toString('hex')}`, assetId, user.id, user.full_name || '', JSON.stringify(user.roles || []), now);

      const initialLinks = Array.isArray(body.lesson_links) ? body.lesson_links : (body.lesson_id ? [{ lesson_id: body.lesson_id }] : []);
      for (const lnk of initialLinks) {
        if (!lnk?.lesson_id) continue;
        const resolved = await resolveLessonTreeIds(db, String(lnk.lesson_id));
        if (!resolved?.course || !await canEditCourseDraft(db, user, resolved.course)) {
          fail(403, 'LINK_TARGET_FORBIDDEN', `Không có quyền gắn tài nguyên vào bài học "${lnk.lesson_id}".`);
        }
        await db.prepare(
          `INSERT INTO lesson_resource_links (
             id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role, usage_type,
             sort_order, linked_by, linked_by_name, linked_at, is_active
           ) VALUES (?, ?, ?, ?, ?, 'LINK_USE', ?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING`
        ).run(
          `lrl_${crypto.randomBytes(5).toString('hex')}`,
          assetId,
          verId,
          resolved.course.id,
          resolved.lesson.id,
          oneOf(lnk, 'resource_role', RESOURCE_ROLES, { fallback: 'LEARNING_MATERIAL' }),
          oneOf(lnk, 'usage_type', ['MANDATORY', 'REFERENCE'], { fallback: 'MANDATORY' }),
          Number.isFinite(Number(lnk.sort_order)) ? Number(lnk.sort_order) : 10,
          user.id,
          user.full_name || '',
          now
        );
      }

      const assetOutcomeIds = Array.isArray(body.outcome_ids) ? body.outcome_ids : (cloId ? [cloId] : []);
      if (assetOutcomeIds.length > 0 && (legacyTable === 'question_bank_items' || legacyTable === 'assignment_bank_items') && legacyId) {
        await syncSourceOutcomeLinks(db, {
          courseId,
          sourceType: legacyTable === 'question_bank_items' ? 'QUESTION' : 'ASSIGNMENT',
          sourceId: legacyId,
          outcomeIds: assetOutcomeIds,
          actorId: user.id,
        });
      }
    });

    const created = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(assetId);
    return [201, await hydrateAssetDetail(db, user, created)];
  });

  route('GET', '/assets/:id', async ({ db, user, params }) => {
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!asset) fail(404, 'ASSET_NOT_FOUND', 'Không tìm thấy tài nguyên học liệu.');
    const detail = await hydrateAssetDetail(db, user, asset);
    if (!detail.capabilities.can_view) fail(403, 'ASSET_ACCESS_DENIED', 'Bạn không có quyền truy cập tài nguyên này.');
    return detail;
  });

  route('PATCH', '/assets/:id', async ({ db, user, body, params }) => {
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!asset) fail(404, 'ASSET_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    if (!sameTenant(user, asset)) fail(403, 'TENANT_ACCESS_DENIED', 'Tài nguyên thuộc trung tâm đào tạo khác.');
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id, tenantId: asset.tenant_id || userTenantId(user) });
    const caps = await computeAssetCapabilities(db, user, asset, wf);
    if (!caps.can_edit) {
      if (['REVIEW', 'APPROVED', 'OFFICIAL'].includes(asset.workflow_status)) {
        fail(409, 'ASSET_LOCKED_CREATE_NEW_VERSION', `Tài nguyên đang ở trạng thái "${asset.workflow_status}", không thể sửa trực tiếp. Hãy tạo phiên bản nháp mới.`);
      }
      fail(403, 'ASSET_EDIT_FORBIDDEN', 'Bạn không có quyền chỉnh sửa tài nguyên này.');
    }

    const title = 'title' in body ? text(body, 'title', { required: true, min: 2, max: 200, label: 'tiêu đề' }) : asset.title;
    const description = 'description' in body ? text(body, 'description', { max: 2000, label: 'mô tả' }) : asset.description;
    const cloId = 'clo_id' in body ? (body.clo_id ? String(body.clo_id).trim() : null) : asset.clo_id;
    let bloomLevel = asset.bloom_level || null;
    if ('bloom_level' in body) {
      const rawBloom = typeof body.bloom_level === 'string' ? body.bloom_level.trim().toUpperCase() : '';
      if (rawBloom && !BLOOM_LEVELS.includes(rawBloom)) {
        fail(422, 'VALIDATION_ERROR', 'Mức độ nhận thức (bloom_level) không hợp lệ.');
      }
      bloomLevel = rawBloom || null;
    }
    const difficulty = 'difficulty' in body ? oneOf(body, 'difficulty', QUESTION_DIFFICULTIES, { required: true }) : asset.difficulty;
    const tagsJson = Array.isArray(body.tags) ? JSON.stringify(body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)) : asset.tags_json;
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare(
        `UPDATE resource_assets
         SET title = ?, description = ?, clo_id = ?, bloom_level = ?, difficulty = ?, tags_json = ?, updated_at = ?
         WHERE id = ?`
      ).run(title, description, cloId, bloomLevel, difficulty, tagsJson, now, asset.id);

      const updated = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
      await syncAssetToLegacyRecord(db, updated, now);
      if (('outcome_ids' in body || 'clo_id' in body) && (updated.legacy_table === 'question_bank_items' || updated.legacy_table === 'assignment_bank_items') && updated.legacy_id) {
        const nextIds = Array.isArray(body.outcome_ids) ? body.outcome_ids : (cloId ? [cloId] : []);
        await syncSourceOutcomeLinks(db, {
          courseId: updated.course_id,
          sourceType: updated.legacy_table === 'question_bank_items' ? 'QUESTION' : 'ASSIGNMENT',
          sourceId: updated.legacy_id,
          outcomeIds: nextIds,
          actorId: user.id,
        });
      }
    });

    const refreshed = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
    return await hydrateAssetDetail(db, user, refreshed);
  });

  // Tạo phiên bản mới (dùng cho chỉnh sửa tài nguyên đã duyệt/chính thức hoặc Co-author bump version)
  route('POST', '/assets/:id/versions', async ({ db, user, body, params }) => {
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!asset) fail(404, 'ASSET_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    if (!sameTenant(user, asset)) fail(403, 'TENANT_ACCESS_DENIED', 'Tài nguyên thuộc trung tâm đào tạo khác.');
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id, tenantId: asset.tenant_id || userTenantId(user) });
    const caps = await computeAssetCapabilities(db, user, asset, wf);
    if (!caps.can_create_version && !caps.can_edit) {
      fail(403, 'ASSET_VERSION_FORBIDDEN', 'Bạn không có quyền tạo phiên bản mới cho tài nguyên này.');
    }

    const changeNote = text(body || {}, 'change_note', { max: 500, label: 'ghi chú phiên bản' }) || 'Mở phiên bản chỉnh sửa mới';
    const nextNum = Number(asset.current_version_number || 1) + 1;
    const verId = `av_${asset.id}_v${nextNum}`;
    const prevVer = asset.latest_version_id
      ? await db.prepare('SELECT * FROM resource_asset_versions WHERE id = ?').get(asset.latest_version_id)
      : null;
    const snapshot = body?.content_snapshot && typeof body.content_snapshot === 'object'
      ? body.content_snapshot
      : safeJson(prevVer?.content_snapshot_json, {});
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO resource_asset_versions (
           id, asset_id, version_number, version_label, content_snapshot_json, change_note,
           workflow_status, created_by, created_by_name, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`
      ).run(verId, asset.id, nextNum, `v${nextNum}`, JSON.stringify(snapshot), changeNote, user.id, user.full_name || '', now);

      await db.prepare(
        `UPDATE resource_assets
         SET current_version_number = ?, latest_version_id = ?, workflow_status = 'DRAFT',
             current_approval_level = 0, updated_at = ?
         WHERE id = ?`
      ).run(nextNum, verId, now, asset.id);

      const updated = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
      await syncAssetToLegacyRecord(db, updated, now);

      await db.prepare(
        `INSERT INTO resource_workflow_logs (
           id, asset_id, asset_version_number, from_status, to_status, action, approval_level, comment,
           actor_id, actor_name, actor_roles_json, created_at
         ) VALUES (?, ?, ?, ?, 'DRAFT', 'NEW_VERSION', 0, ?, ?, ?, ?, ?)`
      ).run(`rwl_${crypto.randomBytes(5).toString('hex')}`, asset.id, nextNum, asset.workflow_status, changeNote, user.id, user.full_name || '', JSON.stringify(user.roles || []), now);
    });

    const refreshed = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
    return [201, await hydrateAssetDetail(db, user, refreshed)];
  });

  // =========================================================================
  // 3. LIÊN KẾT N:N NHIỀU BÀI HỌC & 3 CHẾ ĐỘ CHIA SẺ (§4.12)
  // =========================================================================

  route('POST', '/assets/:id/links', async ({ db, user, body, params }) => {
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!asset) fail(404, 'ASSET_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    if (!sameTenant(user, asset)) fail(403, 'TENANT_ACCESS_DENIED', 'Tài nguyên thuộc trung tâm đào tạo khác.');
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id, tenantId: asset.tenant_id || userTenantId(user) });
    const caps = await computeAssetCapabilities(db, user, asset, wf);
    if (!caps.can_link) fail(403, 'ASSET_LINK_FORBIDDEN', 'Bạn không có quyền sử dụng tài nguyên này để liên kết.');

    const rawLinks = Array.isArray(body.links)
      ? body.links
      : Array.isArray(body.lesson_ids)
        ? body.lesson_ids.map((lid) => ({ lesson_id: lid, resource_role: body.resource_role, usage_type: body.usage_type, sort_order: body.sort_order }))
        : body.lesson_id
          ? [{ lesson_id: body.lesson_id, resource_role: body.resource_role, usage_type: body.usage_type, sort_order: body.sort_order, asset_version_id: body.asset_version_id }]
          : [];
    if (rawLinks.length === 0) fail(422, 'VALIDATION_ERROR', 'Cần chọn ít nhất một Bài học để liên kết tài nguyên.');

    const now = nowIso();
    await tx(db, async () => {
      for (const item of rawLinks) {
        const lid = text(item || {}, 'lesson_id', { required: true, max: 64, label: 'bài học' });
        const resolved = await resolveLessonTreeIds(db, lid);
        if (!resolved?.course) fail(404, 'LESSON_NOT_FOUND', `Không tìm thấy bài học (${lid}).`);
        if (!await canEditCourseDraft(db, user, resolved.course)) {
          fail(403, 'BANK_EDIT_FORBIDDEN', `Bạn không có quyền gắn tài nguyên vào bài học thuộc môn "${resolved.course.title}".`);
        }
        const verId = item.asset_version_id || asset.official_version_id || asset.latest_version_id || null;
        const role = oneOf(item || {}, 'resource_role', RESOURCE_ROLES, { fallback: 'LEARNING_MATERIAL', label: 'vai trò tài nguyên' });
        const usage = oneOf(item || {}, 'usage_type', ['MANDATORY', 'REFERENCE'], { fallback: 'MANDATORY', label: 'loại bắt buộc/tham khảo' });
        const sortOrder = Number.isFinite(Number(item?.sort_order)) ? Number(item.sort_order) : 10;

        const existingLink = await db
          .prepare('SELECT id FROM lesson_resource_links WHERE asset_id = ? AND lesson_id = ? AND is_active = 1')
          .get(asset.id, resolved.lesson.id);
        if (existingLink) {
          await db
            .prepare(
              `UPDATE lesson_resource_links
               SET asset_version_id = ?, resource_role = ?, usage_type = ?, sort_order = ?,
                   linked_by = ?, linked_by_name = ?, linked_at = ?
               WHERE id = ?`
            )
            .run(verId, role, usage, sortOrder, user.id, user.full_name || '', now, existingLink.id);
        } else {
          await db
            .prepare(
              `INSERT INTO lesson_resource_links (
                 id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role,
                 usage_type, sort_order, linked_by, linked_by_name, linked_at, is_active
               ) VALUES (?, ?, ?, ?, ?, 'LINK_USE', ?, ?, ?, ?, ?, ?, 1)`
            )
            .run(`lrl_${crypto.randomBytes(5).toString('hex')}`, asset.id, verId, resolved.course.id, resolved.lesson.id, role, usage, sortOrder, user.id, user.full_name || '', now);
        }
      }
    });

    const refreshed = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
    return await hydrateAssetDetail(db, user, refreshed);
  });

  route('DELETE', '/assets/:id/links/:linkId', async ({ db, user, params }) => {
    const link = await db
      .prepare('SELECT * FROM lesson_resource_links WHERE id = ? AND asset_id = ? AND is_active = 1')
      .get(params.linkId, params.id);
    if (!link) fail(404, 'LINK_NOT_FOUND', 'Không tìm thấy liên kết tài nguyên – bài học.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(link.course_id);
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(params.id);
    if (!isAdmin(user) && !(course && await canEditCourseDraft(db, user, course)) && asset?.owner_user_id !== user.id) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền gỡ liên kết tài nguyên khỏi bài học này.');
    }
    await db.prepare('UPDATE lesson_resource_links SET is_active = 0 WHERE id = ?').run(link.id);
    return { unlinked_id: link.id, asset_id: params.id };
  });

  // 3 chế độ chia sẻ: LINK_USE / INDEPENDENT_COPY / CO_AUTHOR
  route('POST', '/assets/:id/share', async ({ db, user, body, params }) => {
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!asset) fail(404, 'ASSET_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    if (!sameTenant(user, asset)) fail(403, 'TENANT_ACCESS_DENIED', 'Tài nguyên thuộc trung tâm đào tạo khác.');
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id, tenantId: asset.tenant_id || userTenantId(user) });
    const caps = await computeAssetCapabilities(db, user, asset, wf);
    if (!caps.can_view) fail(403, 'ASSET_ACCESS_DENIED', 'Bạn không có quyền thao tác với tài nguyên này.');

    const shareMode = oneOf(body, 'share_mode', SHARE_MODES, { required: true, label: 'chế độ chia sẻ' });
    const now = nowIso();

    if (shareMode === 'INDEPENDENT_COPY') {
      const targetCourseId = body.target_course_id ? text(body, 'target_course_id', { max: 64 }) : asset.course_id;
      let targetCourse = null;
      if (targetCourseId) {
        targetCourse = await db.prepare('SELECT * FROM courses WHERE id = ?').get(targetCourseId);
        if (!targetCourse) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học đích.');
        if (!await canEditCourseDraft(db, user, targetCourse)) {
          fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền tạo bản sao vào môn học đích này.');
        }
      }
      const targetLessonId = body.target_lesson_id ? text(body, 'target_lesson_id', { max: 64 }) : null;
      let resolvedTargetLesson = null;
      if (targetLessonId) {
        resolvedTargetLesson = await resolveLessonTreeIds(db, targetLessonId);
        if (!resolvedTargetLesson?.course) fail(404, 'LESSON_NOT_FOUND', 'Không tìm thấy bài học đích.');
      }

      const newAssetId = `ast_${crypto.randomBytes(6).toString('hex')}`;
      const newVerId = `av_${newAssetId}_v1`;
      const newCode = `${asset.asset_code}-COPY`;
      const srcVer = asset.latest_version_id
        ? await db.prepare('SELECT * FROM resource_asset_versions WHERE id = ?').get(asset.latest_version_id)
        : null;
      let newLegacyTable = null;
      let newLegacyId = null;

      await tx(db, async () => {
        if (asset.legacy_table === 'question_bank_items' && asset.legacy_id) {
          const qb = await db.prepare('SELECT * FROM question_bank_items WHERE id = ?').get(asset.legacy_id);
          if (qb) {
            newLegacyTable = 'question_bank_items';
            newLegacyId = `qb_${crypto.randomBytes(5).toString('hex')}`;
            await db.prepare(
              `INSERT INTO question_bank_items (
                 id, course_id, topic_id, chapter_id, lesson_id, subject, question_type, prompt, options_json, answer_key_json,
                 points, explanation, correct_feedback, wrong_feedback, difficulty, tags_json,
                 media_url, media_type, media_items_json, child_questions_json, metadata_json,
                 bank_scope, asset_id, workflow_status, clo_id, bloom_level, current_version, created_by, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, 1, ?, ?, ?)`
            ).run(
              newLegacyId, targetCourse?.id || qb.course_id, resolvedTargetLesson?.topic?.id || null, resolvedTargetLesson?.chapter?.id || null,
              resolvedTargetLesson?.lesson?.id || null, targetCourse?.subject || qb.subject, qb.question_type, qb.prompt,
              qb.options_json, qb.answer_key_json, qb.points, qb.explanation, qb.correct_feedback, qb.wrong_feedback,
              qb.difficulty, qb.tags_json,
              qb.media_url || null, qb.media_type || null, qb.media_items_json || '[]',
              qb.child_questions_json || '[]', qb.metadata_json || '{}',
              asset.bank_scope, newAssetId, null, qb.bloom_level, user.id, now, now
            );
          }
        } else if (asset.legacy_table === 'learning_resources' && asset.legacy_id) {
          const lr = await db.prepare('SELECT * FROM learning_resources WHERE id = ?').get(asset.legacy_id);
          if (lr) {
            newLegacyTable = 'learning_resources';
            newLegacyId = `res_${crypto.randomBytes(6).toString('hex')}`;
            await db.prepare(
              `INSERT INTO learning_resources (
                 id, course_id, topic_id, chapter_id, lesson_id, title, description, visibility, usage_type, tags_json,
                 resource_type, storage_provider, storage_key, file_name, mime_type, file_size_bytes, checksum_sha256,
                 status, processing_status, bank_scope, asset_id, workflow_status, current_version, created_by, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'READY', 'READY', ?, ?, 'DRAFT', 1, ?, ?, ?)`
            ).run(
              newLegacyId, targetCourse?.id || lr.course_id, resolvedTargetLesson?.topic?.id || null, resolvedTargetLesson?.chapter?.id || null,
              resolvedTargetLesson?.lesson?.id || null, `${lr.title} (Bản sao)`, lr.description, lr.visibility, lr.usage_type, lr.tags_json,
              lr.resource_type, lr.storage_provider, lr.storage_key, lr.file_name, lr.mime_type, lr.file_size_bytes, lr.checksum_sha256,
              asset.bank_scope, newAssetId, user.id, now, now
            );
          }
        }

        const copyTitle = text(body, 'title', { max: 200 }) || `${asset.title} (Bản sao độc lập)`;
        const copyDeptId = targetCourse?.department_id || userDepartmentIds(user)[0] || asset.department_id || null;
        const copyTenantId = targetCourse?.tenant_id || userTenantId(user);
        await db.prepare(
          `INSERT INTO resource_assets (
             id, tenant_id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
             legacy_table, legacy_id, source_asset_id, source_version_id, title, description,
             clo_id, bloom_level, difficulty, tags_json, current_version_number, latest_version_id, official_version_id,
             workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
             created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 1, ?, NULL, 'DRAFT', ?, 0, ?, ?, ?, ?)`
        ).run(
          newAssetId, copyTenantId, newCode, asset.bank_scope, asset.asset_kind, targetCourse?.id || asset.course_id, copyDeptId, user.id,
          newLegacyTable, newLegacyId, asset.id, asset.latest_version_id || null, copyTitle, asset.description || '',
          asset.bloom_level || null, asset.difficulty || null, asset.tags_json || '[]',
          newVerId, wf.id, wf.required_levels, user.id, now, now
        );

        await db.prepare(
          `INSERT INTO resource_asset_versions (
             id, asset_id, version_number, version_label, content_snapshot_json, change_note,
             workflow_status, created_by, created_by_name, created_at
           ) VALUES (?, ?, 1, 'v1', ?, ?, 'DRAFT', ?, ?, ?)`
        ).run(newVerId, newAssetId, srcVer?.content_snapshot_json || '{}', `Sao chép độc lập từ ${asset.asset_code}`, user.id, user.full_name || '', now);

        await db.prepare(
          `INSERT INTO resource_permissions (
             id, asset_id, subject_type, subject_id, permission_role, share_mode, granted_by, is_active, created_at, updated_at
           ) VALUES (?, ?, 'USER', ?, 'OWNER', 'INDEPENDENT_COPY', ?, 1, ?, ?)`
        ).run(`rp_${crypto.randomBytes(5).toString('hex')}`, newAssetId, user.id, user.id, now, now);

        if (resolvedTargetLesson) {
          await db.prepare(
            `INSERT INTO lesson_resource_links (
               id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role,
               usage_type, sort_order, linked_by, linked_by_name, linked_at, is_active
             ) VALUES (?, ?, ?, ?, ?, 'INDEPENDENT_COPY', 'LEARNING_MATERIAL', 'MANDATORY', 10, ?, ?, ?, 1)`
          ).run(`lrl_${crypto.randomBytes(5).toString('hex')}`, newAssetId, newVerId, resolvedTargetLesson.course.id, resolvedTargetLesson.lesson.id, user.id, user.full_name || '', now);
        }
      });

      const copied = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(newAssetId);
      return [201, { share_mode: 'INDEPENDENT_COPY', copied_asset: await hydrateAssetDetail(db, user, copied) }];
    }

    // LINK_USE hoặc CO_AUTHOR cần quyền quản lý quyền trên asset
    if (!caps.can_manage_permissions && shareMode === 'CO_AUTHOR') {
      fail(403, 'PERMISSION_DENIED', 'Chỉ Chủ sở hữu tài nguyên hoặc Quản trị viên mới được mời đồng biên soạn (Co-author).');
    }
    if (!caps.can_manage_permissions && shareMode === 'LINK_USE' && (body.target_user_id || body.target_department_id)) {
      fail(403, 'PERMISSION_DENIED', 'Chỉ Chủ sở hữu tài nguyên hoặc Quản trị viên mới được chia sẻ quyền sử dụng cho đơn vị/người dùng khác.');
    }

    const subjType = body.target_department_id ? 'DEPARTMENT' : 'USER';
    const subjId = text(body, body.target_department_id ? 'target_department_id' : 'target_user_id', {
      required: !(Array.isArray(body.target_lesson_ids) && body.target_lesson_ids.length > 0),
      max: 64,
      label: 'đối tượng chia sẻ',
    });
    const role = shareMode === 'CO_AUTHOR'
      ? oneOf(body, 'permission_role', ['CO_AUTHOR', 'CONTRIBUTOR', 'APPROVER'], { fallback: 'CO_AUTHOR' })
      : 'CONSUMER';

    await tx(db, async () => {
      if (subjId) {
        if (subjType === 'USER') {
          const u = await db.prepare('SELECT id, tenant_id FROM users WHERE id = ?').get(subjId);
          if (!u || !sameTenant(user, u)) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng được chia sẻ trong trung tâm.');
        } else {
          const d = await db.prepare('SELECT id, tenant_id FROM departments WHERE id = ?').get(subjId);
          if (!d || !sameTenant(user, d)) fail(404, 'DEPARTMENT_NOT_FOUND', 'Không tìm thấy đơn vị được chia sẻ trong trung tâm.');
        }
        await db.prepare(
          `INSERT INTO resource_permissions (
             id, asset_id, subject_type, subject_id, permission_role, share_mode, granted_by, is_active, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT DO NOTHING`
        ).run(`rp_${crypto.randomBytes(5).toString('hex')}`, asset.id, subjType, subjId, role, shareMode, user.id, now, now);
      }

      if (shareMode === 'LINK_USE' && Array.isArray(body.target_lesson_ids)) {
        for (const lid of body.target_lesson_ids) {
          const resolved = await resolveLessonTreeIds(db, String(lid));
          if (!resolved?.course) fail(404, 'LESSON_NOT_FOUND', `Không tìm thấy bài học (${lid}).`);
          await db.prepare(
            `INSERT INTO lesson_resource_links (
               id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role,
               usage_type, sort_order, linked_by, linked_by_name, linked_at, is_active
             ) VALUES (?, ?, ?, ?, ?, 'LINK_USE', 'REFERENCE', 'REFERENCE', 20, ?, ?, ?, 1) ON CONFLICT DO NOTHING`
          ).run(`lrl_${crypto.randomBytes(5).toString('hex')}`, asset.id, asset.official_version_id || asset.latest_version_id, resolved.course.id, resolved.lesson.id, user.id, user.full_name || '', now);
        }
      }
    });

    const refreshed = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
    return { share_mode: shareMode, asset: await hydrateAssetDetail(db, user, refreshed) };
  });

  route('PUT', '/assets/:id/permissions', async ({ db, user, body, params }) => {
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!asset) fail(404, 'ASSET_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    if (!sameTenant(user, asset)) fail(403, 'TENANT_ACCESS_DENIED', 'Tài nguyên thuộc trung tâm đào tạo khác.');
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id, tenantId: asset.tenant_id || userTenantId(user) });
    const caps = await computeAssetCapabilities(db, user, asset, wf);
    if (!caps.can_manage_permissions) {
      fail(403, 'PERMISSION_DENIED', 'Chỉ Chủ sở hữu tài nguyên hoặc Quản trị viên mới được phân quyền.');
    }

    const items = Array.isArray(body.permissions) ? body.permissions : [];
    const normalized = [];
    let ownerCount = 0;
    for (const p of items) {
      const sType = oneOf(p || {}, 'subject_type', ['USER', 'DEPARTMENT'], { fallback: 'USER' });
      const sId = text(p || {}, 'subject_id', { required: true, max: 64, label: 'đối tượng quyền' });
      const pRole = oneOf(p || {}, 'permission_role', PERMISSION_ROLES, { required: true, label: 'vai trò quyền' });
      const sMode = oneOf(p || {}, 'share_mode', SHARE_MODES, { fallback: pRole === 'CO_AUTHOR' ? 'CO_AUTHOR' : 'LINK_USE' });
      if (pRole === 'OWNER') ownerCount++;
      normalized.push({ subject_type: sType, subject_id: sId, permission_role: pRole, share_mode: sMode });
    }
    if (ownerCount === 0 && asset.owner_user_id) {
      normalized.unshift({ subject_type: 'USER', subject_id: asset.owner_user_id, permission_role: 'OWNER', share_mode: 'LINK_USE' });
    }

    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('UPDATE resource_permissions SET is_active = 0, updated_at = ? WHERE asset_id = ? AND is_active = 1').run(now, asset.id);
      for (const p of normalized) {
        await db.prepare(
          `INSERT INTO resource_permissions (
             id, asset_id, subject_type, subject_id, permission_role, share_mode, granted_by, is_active, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT DO NOTHING`
        ).run(`rp_${crypto.randomBytes(5).toString('hex')}`, asset.id, p.subject_type, p.subject_id, p.permission_role, p.share_mode, user.id, now, now);
      }
    });

    const refreshed = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
    return await hydrateAssetDetail(db, user, refreshed);
  });

  route('DELETE', '/assets/:id', async ({ db, user, params }) => {
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!asset) fail(404, 'ASSET_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    if (!sameTenant(user, asset)) fail(403, 'TENANT_ACCESS_DENIED', 'Tài nguyên thuộc trung tâm đào tạo khác.');
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id, tenantId: asset.tenant_id || userTenantId(user) });
    const caps = await computeAssetCapabilities(db, user, asset, wf);
    if (!caps.can_delete) fail(403, 'ASSET_DELETE_FORBIDDEN', 'Bạn không có quyền xóa tài nguyên này.');
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('UPDATE resource_assets SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, asset.id);
      await db.prepare('UPDATE lesson_resource_links SET is_active = 0 WHERE asset_id = ?').run(asset.id);
      if (asset.legacy_table && asset.legacy_id && ['question_bank_items', 'assignment_bank_items', 'learning_resources', 'exam_blueprints', 'exam_paper_sets'].includes(asset.legacy_table)) {
        await db.prepare(`UPDATE ${asset.legacy_table} SET deleted_at = ?, updated_at = ? WHERE id = ?`).run(now, now, asset.legacy_id);
      }
    });
    return { deleted_id: asset.id };
  });

  // =========================================================================
  // 4. WORKFLOW ENGINE THỐNG NHẤT: DRAFT -> REVIEW -> APPROVED -> OFFICIAL (§4.13)
  // =========================================================================

  route('POST', '/assets/:id/workflow', async ({ db, user, body, params, log }) => {
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!asset) fail(404, 'ASSET_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    if (!sameTenant(user, asset)) fail(403, 'TENANT_ACCESS_DENIED', 'Tài nguyên thuộc trung tâm đào tạo khác.');
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id, tenantId: asset.tenant_id || userTenantId(user) });
    const caps = await computeAssetCapabilities(db, user, asset, wf);
    if (!caps.can_view) fail(403, 'ASSET_ACCESS_DENIED', 'Bạn không có quyền truy cập tài nguyên này.');

    const action = oneOf(body, 'action', ['SUBMIT_REVIEW', 'APPROVE_STEP', 'PUBLISH_OFFICIAL', 'RETURN_REVISION', 'ARCHIVE'], {
      required: true,
      label: 'hành động phê duyệt',
    });
    const comment = text(body || {}, 'comment', { max: 1000, label: 'nhận xét / lý do' }) || '';
    const fromStatus = asset.workflow_status || 'DRAFT';
    const curLevel = Number(asset.current_approval_level || 0);
    const reqLevels = Number(wf.required_levels || asset.required_approval_levels || 1);
    const now = nowIso();

    let toStatus = fromStatus;
    let nextLevel = curLevel;

    if (action === 'SUBMIT_REVIEW') {
      if (!caps.can_submit_review) {
        fail(409, 'INVALID_WORKFLOW_TRANSITION', `Chỉ bản nháp hoặc bản bị trả sửa mới có thể gửi duyệt (hiện tại: ${fromStatus}).`);
      }
      toStatus = 'REVIEW';
      nextLevel = 0;
    } else if (action === 'APPROVE_STEP') {
      if (fromStatus !== 'REVIEW') {
        fail(409, 'INVALID_WORKFLOW_TRANSITION', `Tài nguyên phải ở trạng thái Chờ duyệt (REVIEW) mới được duyệt cấp tiếp theo (hiện tại: ${fromStatus}).`);
      }
      if (!caps.can_approve_step) {
        fail(403, 'WORKFLOW_APPROVE_FORBIDDEN', 'Bạn không có quyền phê duyệt bước này (hoặc không được tự duyệt tài nguyên mình tạo).');
      }
      nextLevel = curLevel + 1;
      if (nextLevel >= reqLevels) {
        // Quan trọng §4.13: APPROVED không đồng nghĩa OFFICIAL khi require_official_release bật!
        toStatus = wf.require_official_release ? 'APPROVED' : 'OFFICIAL';
      } else {
        toStatus = 'REVIEW';
      }
    } else if (action === 'PUBLISH_OFFICIAL') {
      if (fromStatus !== 'APPROVED') {
        fail(422, 'APPROVAL_REQUIRED_BEFORE_OFFICIAL', `Tài nguyên phải đạt trạng thái Đã phê duyệt chuyên môn (APPROVED) trước khi công bố Chính thức (hiện tại: ${fromStatus}).`);
      }
      if (!caps.can_publish_official) {
        fail(403, 'WORKFLOW_OFFICIAL_FORBIDDEN', 'Bạn không có quyền niêm phong / công bố Chính thức (OFFICIAL).');
      }
      toStatus = 'OFFICIAL';
      nextLevel = reqLevels;
    } else if (action === 'RETURN_REVISION') {
      if (!['REVIEW', 'APPROVED'].includes(fromStatus)) {
        fail(409, 'INVALID_WORKFLOW_TRANSITION', `Không thể trả sửa từ trạng thái ${fromStatus}.`);
      }
      if (!caps.can_return_revision) {
        fail(403, 'WORKFLOW_RETURN_FORBIDDEN', 'Bạn không có quyền trả lại chỉnh sửa học liệu này.');
      }
      if (comment.trim().length < 3) {
        fail(422, 'COMMENT_REQUIRED', 'Vui lòng nhập rõ lý do / yêu cầu chỉnh sửa khi trả lại bản nháp.');
      }
      toStatus = 'DRAFT';
      nextLevel = 0;
    } else if (action === 'ARCHIVE') {
      if (!caps.can_delete) fail(403, 'FORBIDDEN', 'Bạn không có quyền lưu trữ tài nguyên.');
      toStatus = 'ARCHIVED';
    }

    await tx(db, async () => {
      await db.prepare(
        `UPDATE resource_assets
         SET workflow_status = ?, workflow_config_id = ?, current_approval_level = ?, required_approval_levels = ?,
             submitted_at = CASE WHEN ? = 'SUBMIT_REVIEW' THEN ? ELSE submitted_at END,
             approved_by = CASE WHEN ? = 'APPROVED' THEN ? ELSE approved_by END,
             approved_at = CASE WHEN ? = 'APPROVED' THEN ? ELSE approved_at END,
             official_published_by = CASE WHEN ? = 'OFFICIAL' THEN ? ELSE official_published_by END,
             official_published_at = CASE WHEN ? = 'OFFICIAL' THEN ? ELSE official_published_at END,
             official_version_id = CASE WHEN ? = 'OFFICIAL' THEN latest_version_id ELSE official_version_id END,
             updated_at = ?
         WHERE id = ?`
      ).run(
        toStatus, wf.id, nextLevel, reqLevels,
        action, now,
        toStatus, user.id,
        toStatus, now,
        toStatus, user.id,
        toStatus, now,
        toStatus,
        now, asset.id
      );

      if (asset.latest_version_id) {
        await db.prepare('UPDATE resource_asset_versions SET workflow_status = ? WHERE id = ?').run(toStatus, asset.latest_version_id);
      }

      await db.prepare(
        `INSERT INTO resource_workflow_logs (
           id, asset_id, asset_version_number, from_status, to_status, action, approval_level,
           comment, actor_id, actor_name, actor_roles_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `rwl_${crypto.randomBytes(5).toString('hex')}`,
        asset.id,
        Number(asset.current_version_number || 1),
        fromStatus,
        toStatus,
        action,
        nextLevel,
        comment,
        user.id,
        user.full_name || '',
        JSON.stringify(user.roles || []),
        now
      );

      const updated = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
      await syncAssetToLegacyRecord(db, updated, now);
      if (('outcome_ids' in body || 'clo_id' in body) && (updated.legacy_table === 'question_bank_items' || updated.legacy_table === 'assignment_bank_items') && updated.legacy_id) {
        const nextIds = Array.isArray(body.outcome_ids) ? body.outcome_ids : (cloId ? [cloId] : []);
        await syncSourceOutcomeLinks(db, {
          courseId: updated.course_id,
          sourceType: updated.legacy_table === 'question_bank_items' ? 'QUESTION' : 'ASSIGNMENT',
          sourceId: updated.legacy_id,
          outcomeIds: nextIds,
          actorId: user.id,
        });
      }
    });

    log('INFO', `[workflow] asset=${asset.id} ${fromStatus} -> ${toStatus} (${action}) by ${user.id}`);
    const refreshed = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
    return await hydrateAssetDetail(db, user, refreshed);
  });

  // =========================================================================
  // 5. EXAM BANK — TỒN KHO, MA TRẬN ĐỀ THI 2D & SINH THỬ TỪ CÂU HỎI OFFICIAL
  // =========================================================================

  function createEmptyGrid() {
    return {
      EASY: { OBJECTIVE: 0, ESSAY: 0, TOTAL: 0 },
      MEDIUM: { OBJECTIVE: 0, ESSAY: 0, TOTAL: 0 },
      HARD: { OBJECTIVE: 0, ESSAY: 0, TOTAL: 0 },
      VERY_HARD: { OBJECTIVE: 0, ESSAY: 0, TOTAL: 0 },
    };
  }

  function addQuestionToGrid(grid, difficulty, format) {
    const d = QUESTION_DIFFICULTIES.includes(difficulty) ? difficulty : 'MEDIUM';
    const f = format === 'ESSAY' ? 'ESSAY' : 'OBJECTIVE';
    grid[d][f] += 1;
    grid[d].TOTAL += 1;
  }

  route('GET', '/exam-bank/inventory', async ({ db, user, url }) => {
    const courseId = (url.searchParams.get('course_id') || '').trim();
    const rawScope = (url.searchParams.get('bank_scope') || 'EXAM_BANK').trim().toUpperCase();
    const bankScope = BANK_SCOPES.includes(rawScope) ? rawScope : 'EXAM_BANK';
    const isExamVault = bankScope === 'EXAM_BANK';
    if (!courseId) fail(422, 'COURSE_REQUIRED', 'Vui lòng chọn môn học để thống kê tồn kho.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền truy cập môn học này.');

    const [topics, chapters, clos, qRows] = await Promise.all([
      db.prepare("SELECT id, code, title, sort_order FROM course_topics WHERE course_id = ? AND status <> 'ARCHIVED' ORDER BY sort_order, code, id").all(courseId),
      db.prepare("SELECT id, topic_id, code, title, sort_order FROM chapters WHERE course_id = ? AND status <> 'ARCHIVED' ORDER BY sort_order, code, id").all(courseId),
      db.prepare('SELECT id, code, title, sort_order FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code, id').all(courseId),
      db.prepare(
        `SELECT qb.id, qb.question_type, qb.difficulty, qb.points, qb.clo_id, qb.topic_id, qb.chapter_id,
                l.chapter_id AS lesson_chapter_id, ch.topic_id AS chapter_topic_id,
                COALESCE(ra.workflow_status, qb.workflow_status, 'DRAFT') AS eff_status
         FROM question_bank_items qb
         LEFT JOIN lessons l ON l.id = qb.lesson_id
         LEFT JOIN chapters ch ON ch.id = COALESCE(l.chapter_id, qb.chapter_id)
         LEFT JOIN resource_assets ra ON ra.id = qb.asset_id
         WHERE qb.course_id = ? AND COALESCE(qb.bank_scope, 'TEACHING_BANK') = ? AND qb.deleted_at IS NULL`
      ).all(courseId, bankScope),
    ]);

    const totalOfficialGrid = createEmptyGrid();
    const totalAllGrid = createEmptyGrid();
    const topicOfficialGrids = new Map(topics.map((t) => [t.id, createEmptyGrid()]));
    const chapterOfficialGrids = new Map(chapters.map((c) => [c.id, createEmptyGrid()]));
    const cloOfficialGrids = new Map(clos.map((c) => [c.id, createEmptyGrid()]));
    const chapterSliceBuckets = new Map();

    const addQuestionToSliceBucket = (bucketKey, q, fmt, diff) => {
      let sliceMap = chapterSliceBuckets.get(bucketKey);
      if (!sliceMap) {
        sliceMap = new Map();
        chapterSliceBuckets.set(bucketKey, sliceMap);
      }
      const score = Math.max(0.05, Math.round(Number(q.points || (fmt === 'ESSAY' ? 1.0 : 0.25)) * 100) / 100);
      const qType = q.question_type || 'SINGLE_CHOICE';
      const sliceKey = `${qType}__${diff}__${score}`;
      let entry = sliceMap.get(sliceKey);
      if (!entry) {
        entry = {
          slice_key: sliceKey,
          question_type: qType,
          type_label: QUESTION_TYPE_LABELS[qType] || qType,
          question_format: fmt,
          difficulty: diff,
          difficulty_label: DIFFICULTY_LABELS_VI[diff] || diff,
          default_score: score,
          available_count: 0,
          question_ids: [],
          unit_label: 'Câu',
        };
        sliceMap.set(sliceKey, entry);
      }
      entry.available_count += 1;
      entry.question_ids.push(q.id);
    };

    let totalOfficial = 0;
    for (const q of qRows) {
      const fmt = getQuestionFormat(q.question_type);
      const diff = QUESTION_DIFFICULTIES.includes(q.difficulty) ? q.difficulty : 'MEDIUM';
      addQuestionToGrid(totalAllGrid, diff, fmt);
      const isOfficial = q.eff_status === 'OFFICIAL';
      if (isOfficial) totalOfficial += 1;
      if (isOfficial || !isExamVault) {
        addQuestionToGrid(totalOfficialGrid, diff, fmt);
        const effCh = q.lesson_chapter_id || q.chapter_id || null;
        const effTp = q.chapter_topic_id || q.topic_id || null;
        if (effCh && chapterOfficialGrids.has(effCh)) addQuestionToGrid(chapterOfficialGrids.get(effCh), diff, fmt);
        if (effTp && topicOfficialGrids.has(effTp)) addQuestionToGrid(topicOfficialGrids.get(effTp), diff, fmt);
        if (q.clo_id && cloOfficialGrids.has(q.clo_id)) addQuestionToGrid(cloOfficialGrids.get(q.clo_id), diff, fmt);
        addQuestionToSliceBucket(effCh || '__GENERAL__', q, fmt, diff);
      }
    }

    const topicMapById = new Map(topics.map((t) => [t.id, t]));
    const formatSlicesList = (bucketKey) => {
      const sliceMap = chapterSliceBuckets.get(bucketKey);
      if (!sliceMap) return [];
      const diffOrder = { EASY: 1, MEDIUM: 2, HARD: 3, VERY_HARD: 4 };
      return [...sliceMap.values()].sort((a, b) =>
        a.type_label.localeCompare(b.type_label, 'vi') ||
        (diffOrder[a.difficulty] || 9) - (diffOrder[b.difficulty] || 9) ||
        a.default_score - b.default_score
      );
    };
    const chapterSlices = chapters.map((ch) => {
      const tp = ch.topic_id ? topicMapById.get(ch.topic_id) : null;
      const slices = formatSlicesList(ch.id);
      return {
        chapter_id: ch.id,
        chapter_code: ch.code || '',
        chapter_name: ch.title,
        topic_id: ch.topic_id || null,
        topic_title: tp?.title || '',
        total_questions: slices.reduce((s, sl) => s + sl.available_count, 0),
        slices,
      };
    });
    const generalSlices = formatSlicesList('__GENERAL__');
    if (generalSlices.length > 0 || chapterSlices.length === 0) {
      chapterSlices.push({
        chapter_id: '__GENERAL__',
        chapter_code: 'GENERAL',
        chapter_name: 'Nội dung chung môn học',
        topic_id: null,
        topic_title: '',
        total_questions: generalSlices.reduce((s, sl) => s + sl.available_count, 0),
        slices: generalSlices,
      });
    }

    const sumGrid = (g) => QUESTION_DIFFICULTIES.reduce((s, d) => s + g[d].TOTAL, 0);
    const chByTopic = new Map();
    for (const ch of chapters) {
      const tid = ch.topic_id || '';
      const arr = chByTopic.get(tid) || [];
      const g = chapterOfficialGrids.get(ch.id) || createEmptyGrid();
      arr.push({
        id: ch.id,
        code: ch.code,
        title: ch.title,
        total_official: sumGrid(g),
        official_grid: g,
      });
      chByTopic.set(tid, arr);
    }

    return {
      course_id: course.id,
      course_code: course.code,
      course_title: course.title,
      total_all: qRows.length,
      total_official: totalOfficial,
      total_unofficial: Math.max(0, qRows.length - totalOfficial),
      official_grid: totalOfficialGrid,
      all_grid: totalAllGrid,
      chapter_slices: chapterSlices,
      topics: topics.map((t) => {
        const g = topicOfficialGrids.get(t.id) || createEmptyGrid();
        return {
          id: t.id,
          code: t.code,
          title: t.title,
          total_official: sumGrid(g),
          official_grid: g,
          chapters: chByTopic.get(t.id) || [],
        };
      }),
      clos: clos.map((c) => {
        const g = cloOfficialGrids.get(c.id) || createEmptyGrid();
        return {
          id: c.id,
          code: c.code,
          title: c.title || c.code,
          total_official: sumGrid(g),
          official_grid: g,
        };
      }),
    };
  });

  function normalizeBlueprintRulesInput(body) {
    const matrixConfig = body?.matrix_config && typeof body.matrix_config === 'object' ? body.matrix_config : null;
    const compiled = matrixConfig ? compileMatrixConfigToRules(matrixConfig) : [];
    const rawRules = compiled.length > 0 ? compiled : (Array.isArray(body?.rules) ? body.rules : []);
    return {
      matrixConfig: matrixConfig || {},
      rules: rawRules.map((r) => ({
        section_name: r.section_name ? String(r.section_name).trim().slice(0, 120) : undefined,
        topic_id: r.topic_id ? String(r.topic_id).trim() : null,
        chapter_id: r.chapter_id ? String(r.chapter_id).trim() : null,
        general_only: r.general_only ? true : undefined,
        clo_id: r.clo_id ? String(r.clo_id).trim() : null,
        row_label: r.row_label ? String(r.row_label).trim().slice(0, 160) : '',
        bloom_level: null,
        difficulty: r.difficulty && QUESTION_DIFFICULTIES.includes(r.difficulty) ? r.difficulty : null,
        question_type: r.question_type ? String(r.question_type).trim() : null,
        question_format: r.question_format && ['OBJECTIVE', 'ESSAY'].includes(String(r.question_format).toUpperCase())
          ? String(r.question_format).toUpperCase()
          : null,
        default_score: r.default_score !== undefined ? Math.max(0.05, Math.min(100, Math.round(Number(r.default_score) * 100) / 100)) : undefined,
        question_count: Math.max(1, Math.min(100, Math.round(Number(r.question_count || 1)))),
        points_per_question: Math.max(0.05, Math.min(100, Math.round(Number(r.points_per_question || 1) * 100) / 100)),
      })),
    };
  }

  route('POST', '/exam-bank/blueprints/validate', async ({ db, user, body }) => {
    const courseId = text(body, 'course_id', { required: true, max: 64, label: 'môn học' });
    const rawScope = String(body?.bank_scope || 'EXAM_BANK').trim().toUpperCase();
    const bankScope = BANK_SCOPES.includes(rawScope) ? rawScope : 'EXAM_BANK';
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền kiểm tra ma trận môn học này.');

    const { matrixConfig, rules } = normalizeBlueprintRulesInput(body);
    const errors = [];
    const warnings = [];
    if (rules.length === 0) {
      errors.push('Ma trận chưa có ô nào có số câu hỏi > 0.');
    }

    const totalQuestions = rules.reduce((s, r) => s + r.question_count, 0);
    const totalPoints = Math.round(rules.reduce((s, r) => s + r.question_count * r.points_per_question, 0) * 100) / 100;
    const scalePoints = Number(matrixConfig?.scale_points || 10);
    if (rules.length > 0 && Math.abs(totalPoints - scalePoints) > 0.05) {
      warnings.push(`Tổng điểm hiện tại là ${totalPoints}đ, khác thang điểm mục tiêu ${scalePoints}đ.`);
    }

    if (matrixConfig?.ratios && typeof matrixConfig.ratios === 'object') {
      const ratioSum = QUESTION_DIFFICULTIES.reduce((s, d) => s + Number(matrixConfig.ratios[d] || 0), 0);
      if (ratioSum > 0 && Math.abs(ratioSum - 100) > 0.1) {
        warnings.push(`Tổng tỉ lệ % mục tiêu theo độ khó hiện là ${ratioSum}% (chuẩn là 100%).`);
      }
    }

    const sim = rules.length > 0
      ? await selectOfficialQuestionsForBlueprint(
          db,
          { id: 'preview_validate', bank_scope: bankScope, title: body?.title || 'Kiểm tra ma trận', rules_json: JSON.stringify(rules) },
          course,
          { dryRun: true, bankScope }
        )
      : { gaps: [], enforced_official_only: bankScope === 'EXAM_BANK' };

    for (const g of sim.gaps) {
      const diffLabel = g.difficulty || 'Mọi độ khó';
      const fmtLabel = g.question_format === 'ESSAY' ? 'Tự luận' : g.question_format === 'OBJECTIVE' ? 'Khách quan' : 'Mọi dạng';
      const prefix = g.row_label ? `[${g.row_label}] ` : `Tiêu chí #${g.rule_index} `;
      const statusText = bankScope === 'EXAM_BANK' ? 'Chính thức' : 'trong Kho giảng dạy';
      errors.push(`${prefix}${diffLabel} · ${fmtLabel}: cần ${g.required} câu ${statusText} nhưng kho mới có ${g.available_official} câu.`);
    }

    const distDifficulty = { EASY: { count: 0, points: 0 }, MEDIUM: { count: 0, points: 0 }, HARD: { count: 0, points: 0 }, VERY_HARD: { count: 0, points: 0 } };
    const distFormat = { OBJECTIVE: { count: 0, points: 0 }, ESSAY: { count: 0, points: 0 } };
    for (const r of rules) {
      const pts = Math.round(r.question_count * r.points_per_question * 100) / 100;
      if (r.difficulty && distDifficulty[r.difficulty]) {
        distDifficulty[r.difficulty].count += r.question_count;
        distDifficulty[r.difficulty].points = Math.round((distDifficulty[r.difficulty].points + pts) * 100) / 100;
      }
      const fmt = r.question_format === 'ESSAY' ? 'ESSAY' : 'OBJECTIVE';
      distFormat[fmt].count += r.question_count;
      distFormat[fmt].points = Math.round((distFormat[fmt].points + pts) * 100) / 100;
    }

    return {
      is_valid: errors.length === 0,
      total_questions: totalQuestions,
      total_points: totalPoints,
      scale_points: scalePoints,
      enforced_official_only: sim.enforced_official_only,
      distribution_by_difficulty: distDifficulty,
      distribution_by_format: distFormat,
      cell_shortages: sim.gaps,
      errors,
      warnings,
    };
  });

  route('GET', '/exam-bank/blueprints', async ({ db, user, url }) => {
    const courseId = (url.searchParams.get('course_id') || '').trim();
    const rawScope = (url.searchParams.get('bank_scope') || '').trim().toUpperCase();
    const tenantId = userTenantId(user);
    const where = ['bp.deleted_at IS NULL', `COALESCE(c.tenant_id, '${DEFAULT_TENANT_ID}') = ?`];
    const params = [tenantId];
    if (courseId) {
      where.push('bp.course_id = ?');
      params.push(courseId);
    }
    if (rawScope && BANK_SCOPES.includes(rawScope)) {
      where.push("COALESCE(bp.bank_scope, 'EXAM_BANK') = ?");
      params.push(rawScope);
    }
    if (!isAdmin(user)) {
      const scope = courseScopeSql(user, 'c');
      where.push(`(${scope.sql})`);
      params.push(...scope.params);
    }
    const rows = await db
      .prepare(
        `SELECT bp.*, c.code AS course_code, c.title AS course_title,
                ra.workflow_status AS asset_workflow_status, ra.current_approval_level, ra.required_approval_levels
         FROM exam_blueprints bp
         JOIN courses c ON c.id = bp.course_id
         LEFT JOIN resource_assets ra ON ra.id = bp.asset_id
         WHERE ${where.join(' AND ')}
         ORDER BY bp.updated_at DESC`
      )
      .all(...params);

    const [cloRows, topicRows, chapterRows] = await Promise.all([
      db.prepare('SELECT id, code, title FROM course_clos WHERE course_version_id IS NULL').all(),
      db.prepare('SELECT id, code, title FROM course_topics').all(),
      db.prepare('SELECT id, code, title FROM chapters').all(),
    ]);
    const cloMap = new Map(cloRows.map((c) => [c.id, c]));
    const topicMap = new Map(topicRows.map((t) => [t.id, t]));
    const chapterMap = new Map(chapterRows.map((ch) => [ch.id, ch]));

    return {
      items: rows.map((r) => {
        const rules = safeJson(r.rules_json, []).map((rule) => ({
          ...rule,
          clo_code: rule.clo_id ? cloMap.get(rule.clo_id)?.code || '' : '',
          topic_title: rule.topic_id ? topicMap.get(rule.topic_id)?.title || '' : '',
          chapter_title: rule.chapter_id ? chapterMap.get(rule.chapter_id)?.title || '' : '',
        }));
        return {
          ...r,
          bank_scope: r.bank_scope || 'EXAM_BANK',
          workflow_status: r.asset_workflow_status || r.workflow_status || 'DRAFT',
          rules,
          matrix_config: safeJson(r.matrix_config_json, {}),
          rules_json: undefined,
          matrix_config_json: undefined,
        };
      }),
    };
  });

  route('POST', '/exam-bank/blueprints', async ({ db, user, body }) => {
    const courseId = text(body, 'course_id', { required: true, max: 64, label: 'môn học' });
    const rawScope = String(body?.bank_scope || 'EXAM_BANK').trim().toUpperCase();
    const bankScope = BANK_SCOPES.includes(rawScope) ? rawScope : 'EXAM_BANK';
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canEditCourseDraft(db, user, course)) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền tạo ma trận cho môn học này.');
    }

    const title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên ma trận' });
    const code = (body.code ? text(body, 'code', { max: 40 }) : `MT-${crypto.randomBytes(3).toString('hex')}`).toUpperCase();
    const description = text(body, 'description', { max: 1000, label: 'mô tả' }) || '';
    const durationMinutes = intField(body, 'duration_minutes', { min: 5, max: 300, fallback: 45, label: 'thời lượng (phút)' });
    const { matrixConfig, rules } = normalizeBlueprintRulesInput(body);
    if (rules.length === 0) fail(422, 'VALIDATION_ERROR', 'Ma trận phải có ít nhất 1 dòng phân bổ câu hỏi.');

    const totalQuestions = rules.reduce((s, r) => s + r.question_count, 0);
    const totalPoints = Math.round(rules.reduce((s, r) => s + r.question_count * r.points_per_question, 0) * 100) / 100;

    const bpTenantId = course.tenant_id || userTenantId(user);
    const wf = await resolveWorkflowConfig(db, { bankScope, assetKind: 'EXAM_MATRIX', departmentId: course.department_id, tenantId: bpTenantId });
    const bpId = `bp_${crypto.randomBytes(5).toString('hex')}`;
    const assetId = `ast_${bpId}`;
    const verId = `av_${assetId}_v1`;
    const now = nowIso();
    const tagJson = bankScope === 'TEACHING_BANK' ? '["Ma trận kiểm tra"]' : '["Ma trận đề thi"]';

    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO resource_assets (
           id, tenant_id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
           legacy_table, legacy_id, title, description, tags_json, current_version_number, latest_version_id,
           workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
           created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'EXAM_MATRIX', ?, ?, ?, 'exam_blueprints', ?, ?, ?, ?, 1, ?, 'DRAFT', ?, 0, ?, ?, ?, ?)`
      ).run(assetId, bpTenantId, code, bankScope, course.id, course.department_id || null, user.id, bpId, title, description, tagJson, verId, wf.id, wf.required_levels, user.id, now, now);

      await db.prepare(
        `INSERT INTO resource_asset_versions (
           id, asset_id, version_number, version_label, content_snapshot_json, change_note,
           workflow_status, created_by, created_by_name, created_at
         ) VALUES (?, ?, 1, 'v1', ?, ?, 'DRAFT', ?, ?, ?)`
      ).run(
        verId,
        assetId,
        JSON.stringify({ code, title, bank_scope: bankScope, duration_minutes: durationMinutes, rules, matrix_config: matrixConfig }),
        bankScope === 'TEACHING_BANK' ? 'Khởi tạo ma trận kiểm tra' : 'Khởi tạo ma trận đề thi',
        user.id,
        user.full_name || '',
        now
      );

      await db.prepare(
        `INSERT INTO exam_blueprints (
           id, asset_id, course_id, bank_scope, code, title, description, duration_minutes, total_questions, total_points,
           rules_json, matrix_config_json, workflow_status, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`
      ).run(bpId, assetId, course.id, bankScope, code, title, description, durationMinutes, totalQuestions, totalPoints, JSON.stringify(rules), JSON.stringify(matrixConfig), user.id, now, now);

      await db.prepare(
        `INSERT INTO resource_permissions (
           id, asset_id, subject_type, subject_id, permission_role, share_mode, granted_by, is_active, created_at, updated_at
         ) VALUES (?, ?, 'USER', ?, 'OWNER', 'LINK_USE', ?, 1, ?, ?)`
      ).run(`rp_${crypto.randomBytes(5).toString('hex')}`, assetId, user.id, user.id, now, now);
    });

    const created = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ?').get(bpId);
    return [201, {
      ...created,
      bank_scope: created.bank_scope || bankScope,
      rules: safeJson(created.rules_json, []),
      matrix_config: safeJson(created.matrix_config_json, {}),
      rules_json: undefined,
      matrix_config_json: undefined,
    }];
  });

  route('PATCH', '/exam-bank/blueprints/:id', async ({ db, user, body, params }) => {
    const bp = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!bp) fail(404, 'BLUEPRINT_NOT_FOUND', 'Không tìm thấy ma trận đề thi.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(bp.course_id);
    if (!course || !await canEditCourseDraft(db, user, course)) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền sửa ma trận đề thi này.');
    }
    const asset = bp.asset_id ? await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(bp.asset_id) : null;
    const wfStatus = asset?.workflow_status || bp.workflow_status || 'DRAFT';
    if (['REVIEW', 'APPROVED', 'OFFICIAL'].includes(wfStatus)) {
      fail(409, 'ASSET_LOCKED_CREATE_NEW_VERSION', `Ma trận đang ở trạng thái "${wfStatus}", không thể sửa trực tiếp.`);
    }

    const title = body?.title !== undefined ? text(body, 'title', { required: true, min: 3, max: 200, label: 'tên ma trận' }) : bp.title;
    const description = body?.description !== undefined ? text(body, 'description', { max: 1000, label: 'mô tả' }) : bp.description;
    const durationMinutes = body?.duration_minutes !== undefined
      ? intField(body, 'duration_minutes', { min: 5, max: 300, label: 'thời lượng (phút)' })
      : Number(bp.duration_minutes || 45);
    const hasRulesInput = body?.matrix_config !== undefined || body?.rules !== undefined;
    const parsed = hasRulesInput
      ? normalizeBlueprintRulesInput(body)
      : { matrixConfig: safeJson(bp.matrix_config_json, {}), rules: safeJson(bp.rules_json, []) };
    if (parsed.rules.length === 0) fail(422, 'VALIDATION_ERROR', 'Ma trận đề thi phải có ít nhất 1 ô/dòng câu hỏi.');

    const totalQuestions = parsed.rules.reduce((s, r) => s + Number(r.question_count || 1), 0);
    const totalPoints = Math.round(parsed.rules.reduce((s, r) => s + Number(r.question_count || 1) * Number(r.points_per_question || 1), 0) * 100) / 100;
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare(
        `UPDATE exam_blueprints
         SET title = ?, description = ?, duration_minutes = ?, total_questions = ?, total_points = ?,
             rules_json = ?, matrix_config_json = ?, updated_at = ?
         WHERE id = ?`
      ).run(title, description, durationMinutes, totalQuestions, totalPoints, JSON.stringify(parsed.rules), JSON.stringify(parsed.matrixConfig), now, bp.id);

      if (asset) {
        await db.prepare('UPDATE resource_assets SET title = ?, description = ?, updated_at = ? WHERE id = ?')
          .run(title, description, now, asset.id);
        if (asset.latest_version_id) {
          await db.prepare('UPDATE resource_asset_versions SET content_snapshot_json = ? WHERE id = ?')
            .run(JSON.stringify({ code: bp.code, title, duration_minutes: durationMinutes, rules: parsed.rules, matrix_config: parsed.matrixConfig }), asset.latest_version_id);
        }
      }
    });

    const updated = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ?').get(bp.id);
    return {
      ...updated,
      rules: safeJson(updated.rules_json, []),
      matrix_config: safeJson(updated.matrix_config_json, {}),
      rules_json: undefined,
      matrix_config_json: undefined,
    };
  });

  route('DELETE', '/exam-bank/blueprints/:id', async ({ db, user, params }) => {
    const bp = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!bp) fail(404, 'BLUEPRINT_NOT_FOUND', 'Không tìm thấy ma trận đề thi.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(bp.course_id);
    if (!course || !sameTenant(user, course)) {
      fail(403, 'TENANT_ACCESS_DENIED', 'Ma trận đề thi thuộc trung tâm đào tạo khác.');
    }
    if (!isAdmin(user) && !await canEditCourseDraft(db, user, course) && bp.created_by !== user.id) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền xóa ma trận đề thi này.');
    }
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('UPDATE exam_blueprints SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, bp.id);
      if (bp.asset_id) {
        await db.prepare('UPDATE resource_assets SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, bp.asset_id);
      }
    });
    return { deleted_id: bp.id };
  });

  route('POST', '/exam-bank/blueprints/:id/preview-generate', async ({ db, user, params }) => {
    const bp = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!bp) fail(404, 'BLUEPRINT_NOT_FOUND', 'Không tìm thấy ma trận.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(bp.course_id);
    if (!course || !await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền truy cập ma trận này.');

    const res = await selectOfficialQuestionsForBlueprint(db, bp, course, { bankScope: bp.bank_scope || 'EXAM_BANK' });
    return {
      blueprint_id: res.blueprint_id,
      title: res.title,
      enforced_official_only: res.enforced_official_only,
      total_selected: res.total_selected,
      total_points: res.total_points,
      questions: res.questions.map(({ row: _r, ...q }) => q),
    };
  });

  // =========================================================================
  // 6. EXAM BANK — BỘ ĐỀ KIỂM TRA (EXAM_PAPER_SET) & PHÊ DUYỆT ĐA CẤP
  // =========================================================================

  async function createPaperSetRecord(db, user, {
    course,
    bankScope = 'EXAM_BANK',
    blueprintId = null,
    code,
    title,
    description = '',
    durationMinutes = 45,
    passScorePct = 50,
    shuffleQuestions = true,
    items = [],
  }) {
    const psTenantId = course.tenant_id || userTenantId(user);
    const wf = await resolveWorkflowConfig(db, {
      bankScope,
      assetKind: 'EXAM_PAPER_SET',
      departmentId: course.department_id,
      tenantId: psTenantId,
    });
    const psId = `ps_${crypto.randomBytes(5).toString('hex')}`;
    const assetId = `ast_${psId}`;
    const verId = `av_${assetId}_v1`;
    const now = nowIso();
    const totalQuestions = items.length;
    const totalPoints = Math.round(items.reduce((s, it) => s + Number(it.points || 1), 0) * 100) / 100;

    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO resource_assets (
           id, tenant_id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
           legacy_table, legacy_id, title, description, tags_json, current_version_number, latest_version_id,
           workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
           created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'EXAM_PAPER_SET', ?, ?, ?, 'exam_paper_sets', ?, ?, ?, '["Bộ đề kiểm tra"]', 1, ?, 'DRAFT', ?, 0, ?, ?, ?, ?)`
      ).run(
        assetId, psTenantId, code, bankScope, course.id, course.department_id || null, user.id,
        psId, title, description, verId, wf.id, wf.required_levels, user.id, now, now
      );

      await db.prepare(
        `INSERT INTO resource_asset_versions (
           id, asset_id, version_number, version_label, content_snapshot_json, change_note,
           workflow_status, created_by, created_by_name, created_at
         ) VALUES (?, ?, 1, 'v1', ?, 'Khởi tạo Bộ đề kiểm tra', 'DRAFT', ?, ?, ?)`
      ).run(
        verId,
        assetId,
        JSON.stringify({ code, title, duration_minutes: durationMinutes, pass_score_pct: passScorePct, total_questions: totalQuestions, total_points: totalPoints }),
        user.id,
        user.full_name || '',
        now
      );

      await db.prepare(
        `INSERT INTO exam_paper_sets (
           id, asset_id, course_id, bank_scope, blueprint_id, code, title, description,
           duration_minutes, pass_score_pct, shuffle_questions, total_questions, total_points,
           workflow_status, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`
      ).run(
        psId, assetId, course.id, bankScope, blueprintId, code, title, description,
        durationMinutes, passScorePct, shuffleQuestions ? 1 : 0, totalQuestions, totalPoints,
        user.id, now, now
      );

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const snap = {
          id: it.row.id,
          question_id: it.row.id,
          question_type: it.row.question_type,
          prompt: it.row.prompt,
          options: safeJson(it.row.options_json, []),
          answer_key: safeJson(it.row.answer_key_json, {}),
          points: Number(it.points || it.row.points || 1),
          explanation: it.row.explanation || '',
          correct_feedback: it.row.correct_feedback || '',
          wrong_feedback: it.row.wrong_feedback || '',
          difficulty: it.row.difficulty || 'MEDIUM',
          bloom_level: it.row.bloom_level || null,
          question_version: Number(it.row.current_version || 1),
          child_questions: safeJson(it.row.child_questions_json, []),
        };
        await db.prepare(
          `INSERT INTO exam_paper_set_questions (
             id, paper_set_id, bank_question_id, question_snapshot_json, points, sort_order
           ) VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          `psq_${crypto.randomBytes(5).toString('hex')}`,
          psId,
          it.row.id,
          JSON.stringify(snap),
          snap.points,
          (i + 1) * 10
        );
      }

      await db.prepare(
        `INSERT INTO resource_permissions (
           id, asset_id, subject_type, subject_id, permission_role, share_mode, granted_by, is_active, created_at, updated_at
         ) VALUES (?, ?, 'USER', ?, 'OWNER', 'LINK_USE', ?, 1, ?, ?)`
      ).run(`rp_${crypto.randomBytes(5).toString('hex')}`, assetId, user.id, user.id, now, now);

      await db.prepare(
        `INSERT INTO resource_workflow_logs (
           id, asset_id, asset_version_number, from_status, to_status, action, approval_level, comment,
           actor_id, actor_name, actor_roles_json, created_at
         ) VALUES (?, ?, 1, 'NEW', 'DRAFT', 'CREATE', 0, 'Khởi tạo Bộ đề kiểm tra mới', ?, ?, ?, ?)`
      ).run(`rwl_${crypto.randomBytes(5).toString('hex')}`, assetId, user.id, user.full_name || '', JSON.stringify(user.roles || []), now);
    });

    return await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ?').get(psId);
  }

  route('GET', '/exam-bank/paper-sets', async ({ db, user, url }) => {
    const courseId = (url.searchParams.get('course_id') || '').trim();
    const bankScope = (url.searchParams.get('bank_scope') || '').trim();
    const wfStatus = (url.searchParams.get('workflow_status') || '').trim();
    const onlyOfficial = ['1', 'true'].includes((url.searchParams.get('only_official') || '').toLowerCase());

    const tenantId = userTenantId(user);
    const where = ['ps.deleted_at IS NULL', `COALESCE(c.tenant_id, '${DEFAULT_TENANT_ID}') = ?`];
    const params = [tenantId];
    if (courseId) { where.push('ps.course_id = ?'); params.push(courseId); }
    if (bankScope && BANK_SCOPES.includes(bankScope)) { where.push('ps.bank_scope = ?'); params.push(bankScope); }
    if (wfStatus && WORKFLOW_STATUSES.includes(wfStatus)) {
      where.push("COALESCE(ra.workflow_status, ps.workflow_status) = ?");
      params.push(wfStatus);
    } else if (onlyOfficial) {
      where.push("COALESCE(ra.workflow_status, ps.workflow_status) = 'OFFICIAL'");
    }
    if (!isAdmin(user)) {
      const scope = courseScopeSql(user, 'c');
      where.push(`(${scope.sql})`);
      params.push(...scope.params);
    }

    const rows = await db
      .prepare(
        `SELECT ps.*, c.code AS course_code, c.title AS course_title,
                bp.code AS blueprint_code, bp.title AS blueprint_title,
                ra.workflow_status AS asset_workflow_status,
                ra.current_approval_level, ra.required_approval_levels,
                (SELECT COUNT(*) FROM exam_paper_variants epv WHERE epv.paper_set_id = ps.id) AS variants_count
         FROM exam_paper_sets ps
         JOIN courses c ON c.id = ps.course_id
         LEFT JOIN exam_blueprints bp ON bp.id = ps.blueprint_id
         LEFT JOIN resource_assets ra ON ra.id = ps.asset_id
         WHERE ${where.join(' AND ')}
         ORDER BY ps.updated_at DESC`
      )
      .all(...params);

    return {
      items: rows.map((r) => ({
        ...r,
        shuffle_questions: Boolean(r.shuffle_questions),
        workflow_status: r.asset_workflow_status || r.workflow_status || 'DRAFT',
        current_approval_level: Number(r.current_approval_level || 0),
        required_approval_levels: Number(r.required_approval_levels || 2),
        variants_count: Number(r.variants_count || 0),
      })),
    };
  });

  route('GET', '/exam-bank/paper-sets/:id', async ({ db, user, params }) => {
    const ps = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!ps) fail(404, 'PAPER_SET_NOT_FOUND', 'Không tìm thấy Bộ đề kiểm tra.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(ps.course_id);
    if (!course || !await canViewCourse(db, user, course)) {
      fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền truy cập Bộ đề kiểm tra này.');
    }
    const asset = ps.asset_id ? await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(ps.asset_id) : null;
    const qs = await db
      .prepare(
        `SELECT psq.*, qb.prompt, qb.question_type, qb.difficulty, qb.clo_id, qb.workflow_status AS q_wf_status
         FROM exam_paper_set_questions psq
         LEFT JOIN question_bank_items qb ON qb.id = psq.bank_question_id
         WHERE psq.paper_set_id = ?
         ORDER BY psq.sort_order, psq.id`
      )
      .all(ps.id);
    return {
      ...ps,
      shuffle_questions: Boolean(ps.shuffle_questions),
      workflow_status: asset?.workflow_status || ps.workflow_status || 'DRAFT',
      current_approval_level: Number(asset?.current_approval_level || 0),
      required_approval_levels: Number(asset?.required_approval_levels || 2),
      questions: qs.map((q) => ({
        id: q.id,
        bank_question_id: q.bank_question_id,
        prompt: q.prompt || safeJson(q.question_snapshot_json, {}).prompt || '',
        question_type: q.question_type || safeJson(q.question_snapshot_json, {}).question_type || 'SINGLE_CHOICE',
        difficulty: q.difficulty || safeJson(q.question_snapshot_json, {}).difficulty || 'MEDIUM',
        points: Number(q.points || 1),
        sort_order: Number(q.sort_order || 10),
      })),
    };
  });

  route('POST', '/exam-bank/paper-sets', async ({ db, user, body }) => {
    const courseId = text(body, 'course_id', { required: true, max: 64, label: 'môn học' });
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canEditCourseDraft(db, user, course)) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền tạo Bộ đề kiểm tra cho môn học này.');
    }

    const bankScope = oneOf(body, 'bank_scope', BANK_SCOPES, { fallback: 'EXAM_BANK', label: 'phạm vi kho' });
    const title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên bộ đề kiểm tra' });
    const code = (body.code ? text(body, 'code', { max: 40 }) : `BD-${crypto.randomBytes(3).toString('hex')}`).toUpperCase();
    const description = text(body, 'description', { max: 1000, label: 'mô tả' }) || '';
    const blueprintId = body.blueprint_id ? text(body, 'blueprint_id', { max: 64 }) : null;
    const durationMinutes = intField(body, 'duration_minutes', { min: 5, max: 300, fallback: 45, label: 'thời lượng (phút)' });
    const passScorePct = body.pass_score_pct !== undefined ? Math.min(100, Math.max(0, Number(body.pass_score_pct))) : 50;
    const shuffleQuestions = body.shuffle_questions === undefined ? true : Boolean(body.shuffle_questions);

    let items = [];
    const customQuestionList = Array.isArray(body.questions)
      ? body.questions
          .map((q) => (q && typeof q === 'object' ? { id: String(q.bank_question_id || q.id || '').trim(), points: q.points } : null))
          .filter((x) => x && x.id)
      : [];
    const rawIds = customQuestionList.length > 0
      ? customQuestionList.map((x) => x.id)
      : (Array.isArray(body.bank_question_ids) ? body.bank_question_ids.map(String).filter(Boolean) : []);
    const qIds = [...new Set(rawIds)];
    const customPointsById = new Map(customQuestionList.map((x) => [x.id, x.points]));
    if (qIds.length > 0) {
      const ph = qIds.map(() => '?').join(',');
      const qRows = await db
        .prepare(`SELECT * FROM question_bank_items WHERE id IN (${ph}) AND deleted_at IS NULL`)
        .all(...qIds);
      const qMap = new Map(qRows.map((r) => [r.id, r]));
      for (const qid of qIds) {
        const row = qMap.get(qid);
        if (!row) fail(404, 'BANK_QUESTION_NOT_FOUND', `Không tìm thấy câu hỏi "${qid}".`);
        if (row.course_id && row.course_id !== course.id) {
          fail(422, 'BANK_QUESTION_WRONG_COURSE', 'Câu hỏi không thuộc môn học của Bộ đề.');
        }
        if (bankScope === 'EXAM_BANK') {
          if ((row.bank_scope || 'TEACHING_BANK') !== 'EXAM_BANK') {
            fail(422, 'EXAM_BANK_REQUIRED', `Câu hỏi "${row.id}" thuộc Kho Giảng dạy, không thể ghép vào Bộ đề Kho Thi.`);
          }
          await assertOfficialExamQuestionIfRequired(db, row);
        }
        const customPts = customPointsById.get(qid);
        const pts = customPts !== undefined && customPts !== null && !Number.isNaN(Number(customPts)) && Number(customPts) > 0
          ? Number(customPts)
          : Number(row.points || 1);
        items.push({ row, points: pts });
      }
    } else if (blueprintId) {
      const bp = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(blueprintId);
      if (!bp || bp.course_id !== course.id) fail(404, 'BLUEPRINT_NOT_FOUND', 'Không tìm thấy ma trận đề thi của môn học này.');
      await assertOfficialExamAssetIfRequired(db, {
        bankScope: 'EXAM_BANK',
        assetKind: 'EXAM_MATRIX',
        workflowStatus: bp.workflow_status,
        departmentId: course.department_id,
        label: 'Ma trận đề thi',
      });
      const gen = await selectOfficialQuestionsForBlueprint(db, bp, course);
      items = gen.questions.map((g) => ({ row: g.row, points: g.points }));
    } else {
      fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn câu hỏi Chính thức hoặc Ma trận đề để đóng gói Bộ đề kiểm tra.');
    }

    const created = await createPaperSetRecord(db, user, {
      course,
      bankScope,
      blueprintId,
      code,
      title,
      description,
      durationMinutes,
      passScorePct,
      shuffleQuestions,
      items,
    });
    return [201, created];
  });

  route('POST', '/exam-bank/blueprints/:id/create-paper-set', async ({ db, user, body, params }) => {
    const bp = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!bp) fail(404, 'BLUEPRINT_NOT_FOUND', 'Không tìm thấy ma trận đề thi.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(bp.course_id);
    if (!course || !await canEditCourseDraft(db, user, course)) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền tạo Bộ đề từ ma trận này.');
    }
    const gen = await selectOfficialQuestionsForBlueprint(db, bp, course);
    const code = (body?.code ? text(body, 'code', { max: 40 }) : `BD-${bp.code}-${crypto.randomBytes(2).toString('hex')}`).toUpperCase().slice(0, 40);
    const title = text(body || {}, 'title', { max: 200 }) || `Bộ đề từ ${bp.title}`;
    const description = text(body || {}, 'description', { max: 1000 }) || bp.description || '';
    const created = await createPaperSetRecord(db, user, {
      course,
      bankScope: 'EXAM_BANK',
      blueprintId: bp.id,
      code,
      title,
      description,
      durationMinutes: Number(bp.duration_minutes || 45),
      passScorePct: body?.pass_score_pct !== undefined ? Number(body.pass_score_pct) : 50,
      shuffleQuestions: body?.shuffle_questions === undefined ? true : Boolean(body.shuffle_questions),
      items: gen.questions.map((g) => ({ row: g.row, points: g.points })),
    });
    return [201, created];
  });

  route('DELETE', '/exam-bank/paper-sets/:id', async ({ db, user, params }) => {
    const ps = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!ps) fail(404, 'PAPER_SET_NOT_FOUND', 'Không tìm thấy Bộ đề kiểm tra.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(ps.course_id);
    if (!course || !sameTenant(user, course)) {
      fail(403, 'TENANT_ACCESS_DENIED', 'Bộ đề kiểm tra thuộc trung tâm đào tạo khác.');
    }
    if (!isAdmin(user) && !await canEditCourseDraft(db, user, course) && ps.created_by !== user.id) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền xóa Bộ đề kiểm tra này.');
    }
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('UPDATE exam_paper_sets SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, ps.id);
      if (ps.asset_id) {
        await db.prepare('UPDATE resource_assets SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, ps.asset_id);
      }
    });
    return { deleted_id: ps.id };
  });

  // =========================================================================
  // 7. SINH MÃ ĐỀ THI (VARIANTS) & MÔ PHỎNG CHỐNG TRÙNG ĐỀ (ANTI-COLLISION)
  // =========================================================================

  route('GET', '/exam-bank/paper-sets/:id/variants', async ({ db, user, params }) => {
    const ps = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!ps) fail(404, 'PAPER_SET_NOT_FOUND', 'Không tìm thấy Bộ đề kiểm tra.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(ps.course_id);
    if (!course || !await canViewCourse(db, user, course)) {
      fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền truy cập Bộ đề kiểm tra này.');
    }
    const rows = await db
      .prepare('SELECT * FROM exam_paper_variants WHERE paper_set_id = ? ORDER BY variant_code ASC')
      .all(ps.id);
    return {
      paper_set_id: ps.id,
      items: rows.map((v) => ({
        id: v.id,
        paper_set_id: v.paper_set_id,
        variant_code: v.variant_code,
        seed: v.seed,
        question_order: safeJson(v.question_order_json, []),
        option_shuffles: safeJson(v.option_shuffles_json, {}),
        total_questions: Number(v.total_questions || 0),
        total_points: Number(v.total_points || 0),
        created_at: v.created_at,
      })),
    };
  });

  route('GET', '/exam-bank/paper-sets/:id/variants/:variantId', async ({ db, user, params }) => {
    const ps = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!ps) fail(404, 'PAPER_SET_NOT_FOUND', 'Không tìm thấy Bộ đề kiểm tra.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(ps.course_id);
    if (!course || !await canViewCourse(db, user, course)) {
      fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền truy cập mã đề này.');
    }
    const variant = await db
      .prepare('SELECT * FROM exam_paper_variants WHERE id = ? AND paper_set_id = ?')
      .get(params.variantId, ps.id);
    if (!variant) fail(404, 'VARIANT_NOT_FOUND', 'Không tìm thấy mã đề thi.');

    const psQs = await db
      .prepare(
        `SELECT psq.*, qb.prompt, qb.question_type, qb.difficulty, qb.options_json, qb.answer_key_json, qb.explanation,
                qb.media_url, qb.media_type, qb.media_items_json, qb.child_questions_json, qb.metadata_json
         FROM exam_paper_set_questions psq
         LEFT JOIN question_bank_items qb ON qb.id = psq.bank_question_id
         WHERE psq.paper_set_id = ?
         ORDER BY psq.sort_order, psq.id`
      )
      .all(ps.id);
    const byQId = new Map(psQs.map((q) => [q.bank_question_id, q]));
    const order = safeJson(variant.question_order_json, []);
    const shuffles = safeJson(variant.option_shuffles_json, {});

    const questions = order.map((qid, idx) => {
      const row = byQId.get(qid);
      const snap = row ? safeJson(row.question_snapshot_json, {}) : {};
      const qType = row?.question_type || snap.question_type || 'SINGLE_CHOICE';
      const prompt = row?.prompt || snap.prompt || '';
      const rawOpts = row?.options_json ? safeJson(row.options_json, []) : (Array.isArray(snap.options) ? snap.options : []);
      const ak = row?.answer_key_json ? safeJson(row.answer_key_json, {}) : (snap.answer_key || {});
      const childQs = row?.child_questions_json ? safeJson(row.child_questions_json, []) : (Array.isArray(snap.child_questions) ? snap.child_questions : []);
      const mediaUrl = row?.media_url || snap.media_url || null;
      const mediaType = row?.media_type || snap.media_type || null;
      const optOrder = Array.isArray(shuffles[qid]) ? shuffles[qid] : null;
      let orderedOpts = rawOpts;
      if (optOrder && optOrder.length === rawOpts.length) {
        const optMap = new Map(rawOpts.map((o) => [o.id, o]));
        const reordered = optOrder.map((oid) => optMap.get(oid)).filter(Boolean);
        if (reordered.length === rawOpts.length) orderedOpts = reordered;
      }
      const labeledOpts = orderedOpts.map((o, oIdx) => ({
        id: o.id,
        label: String.fromCharCode(65 + oIdx),
        text: o.text,
        is_correct: Boolean(o.is_correct),
        ...(o.media_url ? { media_url: o.media_url, media_type: o.media_type } : {}),
      }));
      const correctLabels = labeledOpts.filter((o) => o.is_correct).map((o) => o.label);
      return hydrateQuestionMedia({
        order_no: idx + 1,
        bank_question_id: qid,
        question_type: qType,
        difficulty: row?.difficulty || snap.difficulty || 'MEDIUM',
        points: Number(row?.points || snap.points || 1),
        prompt,
        media_url: mediaUrl,
        media_type: mediaType,
        answer_key: ak,
        child_questions: childQs,
        options: labeledOpts,
        correct_labels: correctLabels,
        explanation: row?.explanation || snap.explanation || '',
      }, jwtSecret, user.id);
    });

    return {
      id: variant.id,
      paper_set_id: ps.id,
      paper_set_code: ps.code,
      paper_set_title: ps.title,
      course_code: course.code,
      course_title: course.title,
      duration_minutes: Number(ps.duration_minutes || 45),
      variant_code: variant.variant_code,
      total_questions: Number(variant.total_questions || questions.length),
      total_points: Number(variant.total_points || 0),
      option_shuffles: shuffles,
      questions,
    };
  });

  route('POST', '/exam-bank/paper-sets/:id/variants/generate', async ({ db, user, body, params }) => {
    const ps = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!ps) fail(404, 'PAPER_SET_NOT_FOUND', 'Không tìm thấy Bộ đề kiểm tra.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(ps.course_id);
    if (!course || !await canEditCourseDraft(db, user, course)) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền sinh mã đề cho Bộ đề này.');
    }

    const asset = ps.asset_id ? await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ?').get(ps.asset_id) : null;
    await assertOfficialExamAssetIfRequired(db, {
      bankScope: ps.bank_scope || 'EXAM_BANK',
      assetKind: 'EXAM_PAPER_SET',
      workflowStatus: asset?.workflow_status || ps.workflow_status || 'DRAFT',
      departmentId: course.department_id || null,
      label: `Bộ đề "${ps.title}"`,
    });

    const psQs = await db
      .prepare(
        `SELECT psq.*, qb.question_type, qb.options_json
         FROM exam_paper_set_questions psq
         LEFT JOIN question_bank_items qb ON qb.id = psq.bank_question_id
         WHERE psq.paper_set_id = ?
         ORDER BY psq.sort_order, psq.id`
      )
      .all(ps.id);
    if (psQs.length === 0) {
      fail(422, 'PAPER_SET_EMPTY', 'Bộ đề chưa có câu hỏi để sinh mã đề.');
    }

    const variantCount = intField(body || {}, 'variant_count', { min: 1, max: 20, fallback: 4, label: 'số lượng mã đề' });
    const codePrefix = (typeof body?.code_prefix === 'string' ? body.code_prefix.trim() : '10').replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || '10';
    const shuffleQuestions = body?.shuffle_questions === undefined ? true : Boolean(body.shuffle_questions);
    const shuffleOptions = body?.shuffle_options === undefined ? true : Boolean(body.shuffle_options);
    const maxOverlap = body?.max_overlap !== undefined ? Math.max(0.1, Math.min(1, Number(body.max_overlap) || 0.5)) : 0.5;
    const rawPerVariant = body?.questions_per_variant;
    const questionsPerVariant = rawPerVariant !== undefined && rawPerVariant !== null && rawPerVariant !== ''
      ? Math.max(1, Math.min(psQs.length, Math.round(Number(rawPerVariant))))
      : psQs.length;

    const allQIds = psQs.map((q) => q.bank_question_id);
    const qMetaById = new Map(
      psQs.map((q) => {
        const snap = safeJson(q.question_snapshot_json, {});
        const opts = q.options_json ? safeJson(q.options_json, []) : (Array.isArray(snap.options) ? snap.options : []);
        return [
          q.bank_question_id,
          {
            points: Number(q.points || snap.points || 1),
            question_type: q.question_type || snap.question_type || 'SINGLE_CHOICE',
            options: opts,
          },
        ];
      })
    );

    const existingSets = [];
    const createdVariants = [];
    const usedQSet = new Set();
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare('DELETE FROM exam_paper_variants WHERE paper_set_id = ?').run(ps.id);
      for (let i = 1; i <= variantCount; i++) {
        const variantCode = `${codePrefix}${i}`;
        const seed = `${ps.id}_${variantCode}`;
        let qOrder;
        if (questionsPerVariant < allQIds.length) {
          const picked = sampleAntiCollisionSubset(allQIds, questionsPerVariant, existingSets, maxOverlap, seed);
          existingSets.push(new Set(picked.ids));
          qOrder = shuffleQuestions ? seededShuffle(picked.ids, `${seed}_order`) : picked.ids;
        } else {
          qOrder = shuffleQuestions ? seededShuffle(allQIds, `${seed}_order`) : [...allQIds];
        }

        const optionShuffles = {};
        let totalPoints = 0;
        for (const qid of qOrder) {
          usedQSet.add(qid);
          const meta = qMetaById.get(qid);
          totalPoints += Number(meta?.points || 1);
          if (shuffleOptions && meta && ['SINGLE_CHOICE', 'MULTIPLE_CHOICE'].includes(meta.question_type) && meta.options.length > 1) {
            optionShuffles[qid] = seededShuffle(meta.options.map((o) => o.id), `${seed}_opt_${qid}`);
          }
        }
        totalPoints = Math.round(totalPoints * 100) / 100;
        const vid = `epv_${crypto.randomBytes(5).toString('hex')}`;
        await db.prepare(
          `INSERT INTO exam_paper_variants (
             id, paper_set_id, variant_code, seed, question_order_json, option_shuffles_json,
             total_questions, total_points, created_by, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(vid, ps.id, variantCode, seed, JSON.stringify(qOrder), JSON.stringify(optionShuffles), qOrder.length, totalPoints, user.id, now);

        createdVariants.push({
          id: vid,
          paper_set_id: ps.id,
          variant_code: variantCode,
          seed,
          question_order: qOrder,
          option_shuffles: optionShuffles,
          total_questions: qOrder.length,
          total_points: totalPoints,
          created_at: now,
        });
      }

      for (const qid of usedQSet) {
        await db.prepare('UPDATE question_bank_items SET usage_count = COALESCE(usage_count, 0) + 1 WHERE id = ?').run(qid);
      }
    });

    return [201, { paper_set_id: ps.id, items: createdVariants }];
  });

  route('POST', '/exam-bank/paper-sets/:id/simulate-overlap', async ({ db, user, body, params }) => {
    const ps = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!ps) fail(404, 'PAPER_SET_NOT_FOUND', 'Không tìm thấy Bộ đề kiểm tra.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(ps.course_id);
    if (!course || !await canViewCourse(db, user, course)) {
      fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền truy cập Bộ đề kiểm tra này.');
    }
    const psQs = await db
      .prepare('SELECT bank_question_id FROM exam_paper_set_questions WHERE paper_set_id = ? ORDER BY sort_order, id')
      .all(ps.id);
    if (psQs.length < 2) fail(422, 'POOL_TOO_SMALL', 'Bộ đề cần tối thiểu 2 câu hỏi để mô phỏng chống trùng lặp.');

    const poolIds = psQs.map((q) => q.bank_question_id);
    const studentCount = intField(body || {}, 'student_count', { min: 2, max: 60, fallback: 10, label: 'số học viên mô phỏng' });
    const k = body?.questions_per_instance !== undefined
      ? Math.max(1, Math.min(poolIds.length, Math.round(Number(body.questions_per_instance))))
      : Math.max(1, Math.floor(poolIds.length * 0.6));
    const maxOverlap = body?.max_question_overlap !== undefined
      ? Math.max(0.1, Math.min(1, Number(body.max_question_overlap) || 0.5))
      : 0.5;

    const pickedSets = [];
    for (let i = 0; i < studentCount; i++) {
      const res = sampleAntiCollisionSubset(poolIds, k, pickedSets, maxOverlap, `sim_${ps.id}_${i}_${Date.now()}`);
      pickedSets.push(new Set(res.ids));
    }

    let maxObs = 0;
    let sumObs = 0;
    let pairCount = 0;
    let withinCount = 0;
    const displayLimit = Math.min(studentCount, 20);
    const matrix = Array.from({ length: displayLimit }, () => Array(displayLimit).fill(100));

    for (let i = 0; i < studentCount; i++) {
      for (let j = i + 1; j < studentCount; j++) {
        let common = 0;
        for (const id of pickedSets[i]) {
          if (pickedSets[j].has(id)) common++;
        }
        const ratio = common / k;
        const pct = Math.round(ratio * 1000) / 10;
        if (ratio > maxObs) maxObs = ratio;
        sumObs += ratio;
        pairCount += 1;
        if (ratio <= maxOverlap + 1e-6) withinCount += 1;
        if (i < displayLimit && j < displayLimit) {
          matrix[i][j] = pct;
          matrix[j][i] = pct;
        }
      }
    }

    return {
      paper_set_id: ps.id,
      pool_size: poolIds.length,
      questions_per_instance: k,
      student_count: studentCount,
      max_question_overlap: maxOverlap,
      max_overlap_observed: Math.round(maxObs * 1000) / 1000,
      average_overlap_observed: pairCount > 0 ? Math.round((sumObs / pairCount) * 1000) / 1000 : 0,
      within_threshold_pairs: withinCount,
      total_pairs: pairCount,
      feasible_rate_pct: pairCount > 0 ? Math.round((withinCount / pairCount) * 1000) / 10 : 100,
      display_count: displayLimit,
      pairwise_matrix: matrix,
    };
  });
}
