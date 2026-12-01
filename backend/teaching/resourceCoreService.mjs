/**
 * LMSPLUS Phase 3 — Asset Core dùng chung, Phân tách Teaching Bank / Exam Bank,
 * Liên kết N:N nhiều bài học (Link Use / Independent Copy / Co-author),
 * Workflow Engine đa cấp có cấu hình (DRAFT -> REVIEW -> APPROVED -> OFFICIAL),
 * và Ma trận Đề thi Exam Bank.
 */

import crypto from 'node:crypto';
import path from 'node:path';
import { fail, intField, nowIso, oneOf, pageParams, text, tx } from './http.mjs';
import { validateUploadMagicBytes } from '../common/security.mjs';
import { createStorageAdapter } from '../storage/adapter.mjs';
import {
  canApproveDepartmentAcademic,
  canEditCourseDraft,
  canManageCourse,
  canViewCourse,
  courseScopeSql,
  isAdmin,
  isHeadOfDepartment,
  isStaff,
  safeJson,
  sameDept,
  userDepartmentIds,
} from './scope.mjs';
import { resolveLessonTreeIds } from './masterSchema.mjs';
import { normalizeQuestionSpec, QuizValidationError } from './quizEngine.mjs';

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
const MAX_ASSET_UPLOAD_BYTES = 15 * 1024 * 1024;

export async function resolveWorkflowConfig(db, { bankScope = 'TEACHING_BANK', assetKind = 'ALL', departmentId = null } = {}) {
  const rows = await db
    .prepare(
      `SELECT * FROM workflow_configs
       WHERE bank_scope = ? AND is_active = 1
         AND (asset_kind = ? OR asset_kind = 'ALL')
         AND (department_id = ? OR department_id IS NULL)
       ORDER BY
         CASE WHEN department_id IS NOT NULL THEN 0 ELSE 1 END ASC,
         CASE WHEN asset_kind <> 'ALL' THEN 0 ELSE 1 END ASC,
         updated_at DESC
       LIMIT 1`
    )
    .all(bankScope, assetKind, departmentId || '');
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
      { level: 1, label: 'Trưởng bộ môn duyệt chuyên môn', roles: ['HEAD_OF_DEPARTMENT', 'ACADEMIC_STAFF', 'ADMIN', 'SUPER_ADMIN'] },
      ...(bankScope === 'EXAM_BANK' ? [{ level: 2, label: 'Phòng Đào tạo / Khảo thí duyệt', roles: ['ACADEMIC_STAFF', 'ADMIN', 'SUPER_ADMIN'] }] : []),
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

export async function selectOfficialQuestionsForBlueprint(db, bp, course) {
  const wf = await resolveWorkflowConfig(db, {
    bankScope: 'EXAM_BANK',
    assetKind: 'EXAM_QUESTION',
    departmentId: course?.department_id || null,
  });
  const onlyOfficial = wf.enforce_official_for_exam;
  const rules = safeJson(bp.rules_json, []);
  const poolRows = await db
    .prepare(
      `SELECT * FROM question_bank_items
       WHERE course_id = ? AND bank_scope = 'EXAM_BANK' AND deleted_at IS NULL
         ${onlyOfficial ? "AND workflow_status = 'OFFICIAL'" : ''}`
    )
    .all(course.id);

  const usedIds = new Set();
  const selected = [];
  const gaps = [];

  for (let idx = 0; idx < rules.length; idx++) {
    const r = rules[idx];
    const candidates = poolRows.filter((q) => {
      if (usedIds.has(q.id)) return false;
      if (r.clo_id && q.clo_id !== r.clo_id) return false;
      if (r.difficulty && q.difficulty !== r.difficulty) return false;
      return true;
    });
    if (candidates.length < Number(r.question_count || 1)) {
      gaps.push({
        rule_index: idx + 1,
        required: Number(r.question_count || 1),
        available_official: candidates.length,
        clo_id: r.clo_id || null,
        difficulty: r.difficulty || null,
      });
    }
    for (const q of candidates.slice(0, Number(r.question_count || 1))) {
      usedIds.add(q.id);
      selected.push({
        row: q,
        id: q.id,
        prompt: q.prompt,
        question_type: q.question_type,
        difficulty: q.difficulty,
        bloom_level: q.bloom_level || null,
        clo_id: q.clo_id || null,
        workflow_status: q.workflow_status,
        points: Number(r.points_per_question || q.points || 1),
      });
    }
  }

  if (gaps.length > 0) {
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
    questions: selected,
  };
}

export async function loadLessonLinkedBundle(db, { courseId, lessonId, classId = null, onlyOfficial = false } = {}) {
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
      lessonAssignments = (await db
        .prepare(
          `SELECT id, title, submission_type, max_score, due_at, status, is_mandatory
           FROM class_assignments
           WHERE subject_class_id = ? AND lesson_id = ? AND status IN ('PUBLISHED', 'CLOSED')
           ORDER BY created_at ASC`
        )
        .all(classId, lessonId))
        .map((a) => ({
          id: a.id,
          title: a.title,
          submission_type: a.submission_type,
          max_score: Number(a.max_score || 10),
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
           WHERE subject_class_id = ? AND lesson_id = ? AND status IN ('PUBLISHED', 'CLOSED')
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
          `SELECT ab.id, ab.title, ab.submission_type, ab.max_score, ab.relative_due_days, ab.is_mandatory,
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
  if (!deptId && courseId) {
    const crs = await db.prepare('SELECT department_id FROM courses WHERE id = ?').get(courseId);
    deptId = crs?.department_id || null;
  }
  const wf = await resolveWorkflowConfig(db, { bankScope, assetKind, departmentId: deptId });
  const initialStatus = workflowStatus || 'DRAFT';

  if (!existing) {
    const assetId = `ast_${crypto.randomBytes(6).toString('hex')}`;
    const verId = `av_${assetId}_v1`;
    const prefix = assetKind === 'ASSIGNMENT' ? 'AB' : assetKind.includes('QUESTION') ? 'QB' : 'RES';
    const assetCode = `${prefix}-${String(legacyId).slice(-6).toUpperCase()}`;

    await db
      .prepare(
        `INSERT INTO resource_assets (
           id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
           legacy_table, legacy_id, title, description, clo_id, bloom_level, difficulty, tags_json,
           current_version_number, latest_version_id, official_version_id, workflow_status, workflow_config_id,
           current_approval_level, required_approval_levels, created_by, official_published_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        assetId, assetCode, bankScope, assetKind, courseId, deptId, user?.id || null,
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

    if (legacyTable === 'question_bank_items' || legacyTable === 'assignment_bank_items' || legacyTable === 'learning_resources') {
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

async function syncAssetToLegacyRecord(db, asset, now) {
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

async function computeAssetCapabilities(db, user, asset, wfConfig) {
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

  const canApproveStep = status === 'REVIEW' && curLevel < reqLevels && inApproveScope && matchesLevelRole && !blockedSelfApprove;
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
        question_type: qb.question_type,
        prompt: qb.prompt,
        options: safeJson(qb.options_json, []),
        answer_key: safeJson(qb.answer_key_json, {}),
        points: Number(qb.points || 1),
        explanation: qb.explanation || '',
        difficulty: qb.difficulty || 'MEDIUM',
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
  } else if (versions[0]?.content_snapshot_json) {
    legacyData = safeJson(versions[0].content_snapshot_json, null);
  }

  return {
    ...asset,
    tags: safeJson(asset.tags_json, []),
    tags_json: undefined,
    course: course || null,
    clo: clo || null,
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

export function registerResourceCoreAndWorkflowRoutes(route, { uploadsDir, storage } = {}) {
  const store = storage || createStorageAdapter({ baseDir: uploadsDir });

  // =========================================================================
  // 1. WORKFLOW CONFIGS (Dùng chung Teaching Bank & Exam Bank)
  // =========================================================================

  route('GET', '/workflow/configs', async ({ db }) => {
    const rows = await db
      .prepare('SELECT * FROM workflow_configs WHERE is_active = 1 ORDER BY bank_scope ASC, asset_kind ASC')
      .all();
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
    if (!isAdmin(user) && !isStaff(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên hoặc Phòng Đào tạo mới được cấu hình quy trình duyệt học liệu.');
    }
    const cfg = await db.prepare('SELECT * FROM workflow_configs WHERE id = ?').get(params.id);
    if (!cfg) fail(404, 'WORKFLOW_CONFIG_NOT_FOUND', 'Không tìm thấy cấu hình quy trình duyệt.');

    const requiredLevels = 'required_levels' in body ? intField(body, 'required_levels', { min: 1, max: 3, required: true, label: 'số cấp phê duyệt' }) : Number(cfg.required_levels);
    const requireOfficial = 'require_official_release' in body ? (body.require_official_release ? 1 : 0) : Number(cfg.require_official_release ?? 1);
    const enforceOfficialForExam = 'enforce_official_for_exam' in body ? (body.enforce_official_for_exam ? 1 : 0) : Number(cfg.enforce_official_for_exam ?? 1);
    const allowSelfApprove = 'allow_self_approve' in body ? (body.allow_self_approve ? 1 : 0) : Number(cfg.allow_self_approve ?? 0);
    const levelRoles = Array.isArray(body.level_roles) ? JSON.stringify(body.level_roles.slice(0, 3)) : cfg.level_roles_json;
    const name = 'name' in body ? text(body, 'name', { required: true, min: 3, max: 160, label: 'tên cấu hình' }) : cfg.name;
    const now = nowIso();

    await db
      .prepare(
        `UPDATE workflow_configs
         SET name = ?, required_levels = ?, level_roles_json = ?, require_official_release = ?,
             enforce_official_for_exam = ?, allow_self_approve = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(name, requiredLevels, levelRoles, requireOfficial, enforceOfficialForExam, allowSelfApprove, user.id, now, cfg.id);

    const updated = await db.prepare('SELECT * FROM workflow_configs WHERE id = ?').get(cfg.id);
    return {
      ...updated,
      level_roles: safeJson(updated.level_roles_json, []),
      require_official_release: Number(updated.require_official_release ?? 1) === 1,
      enforce_official_for_exam: Number(updated.enforce_official_for_exam ?? 1) === 1,
      allow_self_approve: Number(updated.allow_self_approve ?? 0) === 1,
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

    const where = ['ra.deleted_at IS NULL'];
    const params = [];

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
        workflow_status: r.workflow_status,
        current_approval_level: Number(r.current_approval_level || 0),
        required_approval_levels: Number(r.required_approval_levels || 1),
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

    const deptId = (body.department_id ? String(body.department_id).trim() : null) || course?.department_id || userDepartmentIds(user)[0] || null;
    const cloId = body.clo_id ? text(body, 'clo_id', { max: 64, label: 'CLO' }) : null;
    if (cloId) {
      const clo = await db.prepare('SELECT id, course_id FROM course_clos WHERE id = ?').get(cloId);
      if (!clo || (courseId && clo.course_id !== courseId)) {
        fail(422, 'INVALID_CLO_REFERENCE', 'Chuẩn đầu ra CLO không tồn tại hoặc không thuộc môn học này.');
      }
    }
    const bloomLevel = null;
    const difficulty = body.difficulty ? oneOf(body, 'difficulty', QUESTION_DIFFICULTIES, { required: true, label: 'độ khó' }) : 'MEDIUM';
    const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12) : [];

    const wf = await resolveWorkflowConfig(db, { bankScope, assetKind, departmentId: deptId });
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
        await db
          .prepare(
            `INSERT INTO question_bank_items (
               id, course_id, lesson_id, subject, question_type, prompt, options_json, answer_key_json,
               points, explanation, correct_feedback, wrong_feedback, difficulty, tags_json,
               bank_scope, asset_id, workflow_status, clo_id, bloom_level, current_version,
               created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, 1, ?, ?, ?)`
          )
          .run(
            legacyId, courseId, firstLessonId, course?.subject || '', spec.question_type, spec.prompt,
            JSON.stringify(spec.options || []), JSON.stringify(spec.answer_key || {}),
            spec.points, spec.explanation || '', spec.correct_feedback || '', spec.wrong_feedback || '',
            difficulty, JSON.stringify(tags), bankScope, assetId, cloId, bloomLevel, user.id, now, now
          );
        snapshot = { ...spec, difficulty, clo_id: cloId, bloom_level: bloomLevel, tags };
      } else if (assetKind === 'ASSIGNMENT') {
        title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên bài tập' });
        const instructions = text(body, 'instructions', { required: true, max: 10000, label: 'hướng dẫn làm bài' });
        const submissionType = oneOf(body, 'submission_type', ['ONLINE_DIRECT', 'TEXT', 'FILE', 'LINK', 'MIXED'], { fallback: 'MIXED', label: 'hình thức nộp' });
        const maxScore = Number.isFinite(Number(body.max_score)) ? Math.max(1, Math.min(1000, Number(body.max_score))) : 10;
        const maxAttempts = intField(body, 'max_attempts', { min: 1, max: 20, label: 'số lần nộp tối đa' }) ?? 3;
        const allowResubmit = body.allow_resubmit === false ? 0 : 1;
        const relDays = body.relative_due_days === undefined || body.relative_due_days === null || body.relative_due_days === ''
          ? null
          : Math.max(0, Math.min(90, Math.round(Number(body.relative_due_days))));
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
               submission_type, max_score, max_attempts, allow_resubmit, relative_due_days, is_mandatory,
               rubric_json, attachments_json, tags_json, status, bank_scope, asset_id, workflow_status, clo_id,
               current_version, created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, 'DRAFT', ?, 1, ?, ?, ?)`
          ).run(
            legacyId, courseId, topicId, chapterId, firstLessonId, title, description, instructions,
            submissionType, maxScore, maxAttempts, allowResubmit, relDays, isMandatory,
            JSON.stringify(rubric), JSON.stringify(attachments), JSON.stringify(tags), bankScope, assetId, cloId,
            user.id, now, now
          );
        }
        snapshot = { title, description, instructions, submission_type: submissionType, max_score: maxScore, max_attempts: maxAttempts, allow_resubmit: body.allow_resubmit !== false, rubric, tags };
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
          if (buf.length > MAX_ASSET_UPLOAD_BYTES) fail(413, 'FILE_TOO_LARGE', 'Tệp vượt quá giới hạn 15 MB.');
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
           id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
           legacy_table, legacy_id, title, description, clo_id, bloom_level, difficulty, tags_json,
           current_version_number, latest_version_id, official_version_id, workflow_status, workflow_config_id,
           current_approval_level, required_approval_levels, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, 'DRAFT', ?, 0, ?, ?, ?, ?)`
      ).run(
        assetId, assetCode, bankScope, assetKind, courseId, deptId, user.id,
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
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id });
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
    const bloomLevel = null;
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
    });

    const refreshed = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
    return await hydrateAssetDetail(db, user, refreshed);
  });

  // Tạo phiên bản mới (dùng cho chỉnh sửa tài nguyên đã duyệt/chính thức hoặc Co-author bump version)
  route('POST', '/assets/:id/versions', async ({ db, user, body, params }) => {
    const asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!asset) fail(404, 'ASSET_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id });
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
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id });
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
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id });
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
                 bank_scope, asset_id, workflow_status, clo_id, bloom_level, current_version, created_by, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, 1, ?, ?, ?)`
            ).run(
              newLegacyId, targetCourse?.id || qb.course_id, resolvedTargetLesson?.topic?.id || null, resolvedTargetLesson?.chapter?.id || null,
              resolvedTargetLesson?.lesson?.id || null, targetCourse?.subject || qb.subject, qb.question_type, qb.prompt,
              qb.options_json, qb.answer_key_json, qb.points, qb.explanation, qb.correct_feedback, qb.wrong_feedback,
              qb.difficulty, qb.tags_json, asset.bank_scope, newAssetId, null, qb.bloom_level, user.id, now, now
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
        await db.prepare(
          `INSERT INTO resource_assets (
             id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
             legacy_table, legacy_id, source_asset_id, source_version_id, title, description,
             clo_id, bloom_level, difficulty, tags_json, current_version_number, latest_version_id, official_version_id,
             workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
             created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 1, ?, NULL, 'DRAFT', ?, 0, ?, ?, ?, ?)`
        ).run(
          newAssetId, newCode, asset.bank_scope, asset.asset_kind, targetCourse?.id || asset.course_id, copyDeptId, user.id,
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
          const u = await db.prepare('SELECT id FROM users WHERE id = ?').get(subjId);
          if (!u) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng được chia sẻ.');
        } else {
          const d = await db.prepare('SELECT id FROM departments WHERE id = ?').get(subjId);
          if (!d) fail(404, 'DEPARTMENT_NOT_FOUND', 'Không tìm thấy đơn vị được chia sẻ.');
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
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id });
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
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id });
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
    const wf = await resolveWorkflowConfig(db, { bankScope: asset.bank_scope, assetKind: asset.asset_kind, departmentId: asset.department_id });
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
    });

    log('INFO', `[workflow] asset=${asset.id} ${fromStatus} -> ${toStatus} (${action}) by ${user.id}`);
    const refreshed = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
    return await hydrateAssetDetail(db, user, refreshed);
  });

  // =========================================================================
  // 5. EXAM BANK — MA TRẬN ĐỀ THI & SINH THỬ TỪ CÂU HỎI OFFICIAL (§4.11)
  // =========================================================================

  route('GET', '/exam-bank/blueprints', async ({ db, user, url }) => {
    const courseId = (url.searchParams.get('course_id') || '').trim();
    const where = ['bp.deleted_at IS NULL'];
    const params = [];
    if (courseId) {
      where.push('bp.course_id = ?');
      params.push(courseId);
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

    const cloRows = await db.prepare('SELECT id, code, title FROM course_clos WHERE course_version_id IS NULL').all();
    const cloMap = new Map(cloRows.map((c) => [c.id, c]));

    return {
      items: rows.map((r) => {
        const rules = safeJson(r.rules_json, []).map((rule) => ({
          ...rule,
          clo_code: rule.clo_id ? cloMap.get(rule.clo_id)?.code || '' : '',
        }));
        return {
          ...r,
          workflow_status: r.asset_workflow_status || r.workflow_status || 'DRAFT',
          rules,
          rules_json: undefined,
        };
      }),
    };
  });

  route('POST', '/exam-bank/blueprints', async ({ db, user, body }) => {
    const courseId = text(body, 'course_id', { required: true, max: 64, label: 'môn học' });
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canEditCourseDraft(db, user, course)) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền tạo ma trận đề thi cho môn học này.');
    }

    const title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên ma trận đề' });
    const code = (body.code ? text(body, 'code', { max: 40 }) : `MT-${crypto.randomBytes(3).toString('hex')}`).toUpperCase();
    const description = text(body, 'description', { max: 1000, label: 'mô tả' }) || '';
    const durationMinutes = intField(body, 'duration_minutes', { min: 5, max: 300, fallback: 45, label: 'thời lượng (phút)' });
    const rawRules = Array.isArray(body.rules) ? body.rules : [];
    if (rawRules.length === 0) fail(422, 'VALIDATION_ERROR', 'Ma trận đề thi phải có ít nhất 1 dòng phân bổ CLO / Độ khó.');

    const rules = rawRules.map((r) => ({
      clo_id: r.clo_id ? String(r.clo_id).trim() : null,
      bloom_level: null,
      difficulty: r.difficulty && QUESTION_DIFFICULTIES.includes(r.difficulty) ? r.difficulty : null,
      question_count: Math.max(1, Math.min(100, Math.round(Number(r.question_count || 1)))),
      points_per_question: Math.max(0.25, Math.min(100, Number(r.points_per_question || 1))),
    }));
    const totalQuestions = rules.reduce((s, r) => s + r.question_count, 0);
    const totalPoints = Math.round(rules.reduce((s, r) => s + r.question_count * r.points_per_question, 0) * 100) / 100;

    const wf = await resolveWorkflowConfig(db, { bankScope: 'EXAM_BANK', assetKind: 'EXAM_MATRIX', departmentId: course.department_id });
    const bpId = `bp_${crypto.randomBytes(5).toString('hex')}`;
    const assetId = `ast_${bpId}`;
    const verId = `av_${assetId}_v1`;
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO resource_assets (
           id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
           legacy_table, legacy_id, title, description, tags_json, current_version_number, latest_version_id,
           workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
           created_by, created_at, updated_at
         ) VALUES (?, ?, 'EXAM_BANK', 'EXAM_MATRIX', ?, ?, ?, 'exam_blueprints', ?, ?, ?, '["Ma trận đề"]', 1, ?, 'DRAFT', ?, 0, ?, ?, ?, ?)`
      ).run(assetId, code, course.id, course.department_id || null, user.id, bpId, title, description, verId, wf.id, wf.required_levels, user.id, now, now);

      await db.prepare(
        `INSERT INTO resource_asset_versions (
           id, asset_id, version_number, version_label, content_snapshot_json, change_note,
           workflow_status, created_by, created_by_name, created_at
         ) VALUES (?, ?, 1, 'v1', ?, 'Khởi tạo ma trận đề thi', 'DRAFT', ?, ?, ?)`
      ).run(verId, assetId, JSON.stringify({ code, title, duration_minutes: durationMinutes, rules }), user.id, user.full_name || '', now);

      await db.prepare(
        `INSERT INTO exam_blueprints (
           id, asset_id, course_id, code, title, description, duration_minutes, total_questions, total_points,
           rules_json, workflow_status, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`
      ).run(bpId, assetId, course.id, code, title, description, durationMinutes, totalQuestions, totalPoints, JSON.stringify(rules), user.id, now, now);

      await db.prepare(
        `INSERT INTO resource_permissions (
           id, asset_id, subject_type, subject_id, permission_role, share_mode, granted_by, is_active, created_at, updated_at
         ) VALUES (?, ?, 'USER', ?, 'OWNER', 'LINK_USE', ?, 1, ?, ?)`
      ).run(`rp_${crypto.randomBytes(5).toString('hex')}`, assetId, user.id, user.id, now, now);
    });

    const created = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ?').get(bpId);
    return [201, { ...created, rules: safeJson(created.rules_json, []), rules_json: undefined }];
  });

  route('POST', '/exam-bank/blueprints/:id/preview-generate', async ({ db, user, params }) => {
    const bp = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!bp) fail(404, 'BLUEPRINT_NOT_FOUND', 'Không tìm thấy ma trận đề thi.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(bp.course_id);
    if (!course || !await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền truy cập ma trận đề thi này.');

    const res = await selectOfficialQuestionsForBlueprint(db, bp, course);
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
    const wf = await resolveWorkflowConfig(db, {
      bankScope,
      assetKind: 'EXAM_PAPER_SET',
      departmentId: course.department_id,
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
           id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
           legacy_table, legacy_id, title, description, tags_json, current_version_number, latest_version_id,
           workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
           created_by, created_at, updated_at
         ) VALUES (?, ?, ?, 'EXAM_PAPER_SET', ?, ?, ?, 'exam_paper_sets', ?, ?, ?, '["Bộ đề kiểm tra"]', 1, ?, 'DRAFT', ?, 0, ?, ?, ?, ?)`
      ).run(
        assetId, code, bankScope, course.id, course.department_id || null, user.id,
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
          question_type: it.row.question_type,
          prompt: it.row.prompt,
          options: safeJson(it.row.options_json, []),
          answer_key: safeJson(it.row.answer_key_json, {}),
          points: Number(it.points || it.row.points || 1),
          explanation: it.row.explanation || '',
          difficulty: it.row.difficulty || 'MEDIUM',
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

    const where = ['ps.deleted_at IS NULL'];
    const params = [];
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
                ra.current_approval_level, ra.required_approval_levels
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
    if (!isAdmin(user) && (!course || !await canEditCourseDraft(db, user, course)) && ps.created_by !== user.id) {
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
}
