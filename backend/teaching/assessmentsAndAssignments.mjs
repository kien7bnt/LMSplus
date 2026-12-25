/**
 * Đánh giá theo Lớp môn học (Không gian Kiểm tra, Bài tập tách biệt & Sổ điểm):
 * - Bài kiểm tra theo lớp (class_exams, class_exam_questions, class_exam_attempts)
 * - Bài tập giao theo lớp (class_assignments, class_assignment_submissions)
 * - Tự chấm câu hỏi khách quan & chấm thủ công tự luận/bài tập
 * - Sổ điểm tổng hợp theo từng lớp môn học (class_gradebook_entries)
 */

import crypto from 'node:crypto';
import path from 'node:path';
import { fail, nowIso, text, intField, oneOf, isoDateTimeField, tx, compareVietnameseName , mapAsync} from './http.mjs';
import { sanitizeExternalHttpUrl, validateUploadMagicBytes } from '../common/security.mjs';
import { createStorageAdapter } from '../storage/adapter.mjs';
import { isAdmin, isStaff, isHeadOfDepartment, sameDept, canApproveDepartmentAcademic, canEditCourseDraft, canManageCourse, canViewCourse, safeJson } from './scope.mjs';
import {
  assertOfficialExamAssetIfRequired,
  assertOfficialExamQuestionIfRequired,
  sampleAntiCollisionSubset,
  seededShuffle,
  selectOfficialQuestionsForBlueprint,
  syncLegacyToAssetCore,
} from './resourceCoreService.mjs';
import { getSourceOutcomeIdsMap, syncSourceOutcomeLinks } from './outcomeLinks.mjs';
import { recalculateOutcomesOnGradeChange } from './outcomeEvaluator.mjs';

const STUDENT_UPLOAD_MIME_MAP = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function normalizeRubricArray(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList.slice(0, 20).map((item, idx) => {
    if (!item || typeof item !== 'object') {
      fail(422, 'INVALID_RUBRIC', 'Tiêu chí Rubric không hợp lệ.');
    }
    const criterion = String(item.criterion || item.title || '').trim();
    if (!criterion || criterion.length > 200) {
      fail(422, 'INVALID_RUBRIC', `Tiêu chí Rubric #${idx + 1} cần có tên (tối đa 200 ký tự).`);
    }
    const maxPoints = Number(item.max_points ?? item.points ?? 1);
    if (Number.isNaN(maxPoints) || maxPoints <= 0 || maxPoints > 1000) {
      fail(422, 'INVALID_RUBRIC', `Điểm tối đa của tiêu chí "${criterion}" không hợp lệ.`);
    }
    const idRaw = String(item.id || `crit_${idx + 1}`).trim();
    const id = /^[A-Za-z0-9_-]{1,64}$/.test(idRaw) ? idRaw : `crit_${idx + 1}`;
    const description = String(item.description || '').trim().slice(0, 500);
    return {
      id,
      criterion,
      description,
      max_points: Math.round(maxPoints * 100) / 100,
    };
  });
}

function normalizeRubricScores(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList.slice(0, 20).map((item, idx) => {
    if (!item || typeof item !== 'object') {
      fail(422, 'INVALID_RUBRIC_SCORE', 'Dữ liệu điểm theo Rubric không hợp lệ.');
    }
    const criterion = String(item.criterion || item.title || `Tiêu chí ${idx + 1}`).trim().slice(0, 200);
    const maxPoints = Number(item.max_points ?? 10);
    const points = Number(item.points ?? 0);
    if (Number.isNaN(points) || Number.isNaN(maxPoints) || points < 0 || points > maxPoints) {
      fail(422, 'INVALID_RUBRIC_SCORE', `Điểm cho tiêu chí "${criterion}" phải nằm trong khoảng 0 - ${maxPoints}.`);
    }
    return {
      criterion_id: String(item.criterion_id || item.id || `crit_${idx + 1}`).slice(0, 64),
      criterion,
      max_points: Math.round(maxPoints * 100) / 100,
      points: Math.round(points * 100) / 100,
      comment: String(item.comment || '').trim().slice(0, 500),
    };
  });
}

const ALLOWED_SUBMISSION_TYPES = ['ONLINE_DIRECT', 'TEXT', 'FILE', 'LINK', 'MIXED'];

function hasQuestionAnswerValue(resp) {
  if (!resp || typeof resp !== 'object') return false;
  if (typeof resp.selected_option_id === 'string' && resp.selected_option_id.trim() !== '') return true;
  if (typeof resp.option_id === 'string' && resp.option_id.trim() !== '') return true;
  if (Array.isArray(resp.selected_option_ids) && resp.selected_option_ids.length > 0) return true;
  if (Array.isArray(resp.option_ids) && resp.option_ids.length > 0) return true;
  if (typeof resp.boolean_answer === 'boolean' || typeof resp.value === 'boolean') return true;
  if (typeof resp.text === 'string' && resp.text.trim() !== '') return true;
  if (Array.isArray(resp.blanks) && resp.blanks.some((b) => typeof b === 'string' && b.trim() !== '')) return true;
  if (Array.isArray(resp.blank_answers) && resp.blank_answers.some((b) => typeof b === 'string' && b.trim() !== '')) return true;
  if (Array.isArray(resp.ordered_ids) && resp.ordered_ids.length > 0) return true;
  if (Array.isArray(resp.pairs) && resp.pairs.length > 0) return true;
  if (resp.children && typeof resp.children === 'object' && !Array.isArray(resp.children)) {
    return Object.values(resp.children).some((c) => hasQuestionAnswerValue(c));
  }
  return false;
}

function sanitizeSingleQuestionAnswer(v, allowChildren = true) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const item = {};
  if (typeof v.selected_option_id === 'string') item.selected_option_id = v.selected_option_id.trim().slice(0, 80);
  if (typeof v.option_id === 'string') item.option_id = v.option_id.trim().slice(0, 80);
  if (Array.isArray(v.selected_option_ids)) {
    item.selected_option_ids = v.selected_option_ids.slice(0, 30).map((x) => String(x).trim().slice(0, 80)).filter(Boolean);
  }
  if (Array.isArray(v.option_ids)) {
    item.option_ids = v.option_ids.slice(0, 30).map((x) => String(x).trim().slice(0, 80)).filter(Boolean);
  }
  if (typeof v.boolean_answer === 'boolean') item.boolean_answer = v.boolean_answer;
  if (typeof v.value === 'boolean') item.value = v.value;
  if (typeof v.text === 'string') item.text = v.text.slice(0, 10000);
  if (Array.isArray(v.blanks)) {
    item.blanks = v.blanks.slice(0, 30).map((x) => String(x ?? '').slice(0, 500));
  }
  if (Array.isArray(v.blank_answers)) {
    item.blank_answers = v.blank_answers.slice(0, 30).map((x) => String(x ?? '').slice(0, 500));
  }
  if (Array.isArray(v.ordered_ids)) {
    item.ordered_ids = v.ordered_ids.slice(0, 40).map((x) => String(x).trim().slice(0, 80)).filter(Boolean);
  }
  if (Array.isArray(v.pairs)) {
    item.pairs = v.pairs
      .slice(0, 30)
      .filter((p) => p && typeof p === 'object')
      .map((p) => ({
        left_id: String(p.left_id || '').trim().slice(0, 80),
        right_id: String(p.right_id || '').trim().slice(0, 80),
      }))
      .filter((p) => p.left_id && p.right_id);
  }
  if (allowChildren && v.children && typeof v.children === 'object' && !Array.isArray(v.children)) {
    const cleanChildren = {};
    for (const [ck, cv] of Object.entries(v.children).slice(0, 30)) {
      const cleanCk = String(ck || '').trim().slice(0, 80);
      if (!cleanCk) continue;
      const sanitizedChild = sanitizeSingleQuestionAnswer(cv, false);
      if (sanitizedChild) cleanChildren[cleanCk] = sanitizedChild;
    }
    if (Object.keys(cleanChildren).length > 0) item.children = cleanChildren;
  }
  return Object.keys(item).length > 0 ? item : null;
}

function sanitizeAssignmentAnswers(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw).slice(0, 100)) {
    const cleanKey = String(k || '').trim().slice(0, 80);
    if (!cleanKey) continue;
    const item = sanitizeSingleQuestionAnswer(v, true);
    if (item) out[cleanKey] = item;
  }
  return out;
}

function sanitizeAttachmentArray(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList.slice(0, 30).map((item, idx) => {
    if (typeof item === 'string') {
      const chk = sanitizeExternalHttpUrl(item, { allowRelative: true });
      if (!chk.ok) fail(422, 'INVALID_ATTACHMENT_URL', chk.message);
      return chk.url;
    }
    if (item && typeof item === 'object') {
      if (item.kind === 'INLINE_QUESTION') {
        try {
          const spec = normalizeQuestionSpec(item, `Câu hỏi #${idx + 1}`);
          const rawId = String(item.id || `iq_${idx + 1}`).trim();
          const cleanId = /^[A-Za-z0-9_-]{1,80}$/.test(rawId) ? rawId : `iq_${idx + 1}`;
          return {
            kind: 'INLINE_QUESTION',
            id: cleanId,
            prompt: spec.prompt,
            question_type: spec.question_type,
            points: Number(spec.points || 1),
            options: spec.options,
            answer_key: spec.answer_key,
            explanation: spec.explanation || '',
            correct_feedback: spec.correct_feedback || '',
            wrong_feedback: spec.wrong_feedback || '',
            ...(spec.media_url ? { media_url: spec.media_url, media_type: spec.media_type } : {}),
            ...(Array.isArray(spec.media_items) && spec.media_items.length > 0 ? { media_items: spec.media_items } : {}),
            ...(Array.isArray(spec.child_questions) && spec.child_questions.length > 0 ? { child_questions: spec.child_questions } : {}),
            ...(spec.answer_key?.group_title ? { group_title: spec.answer_key.group_title } : {}),
            ...(spec.difficulty ? { difficulty: spec.difficulty } : {}),
            ...(spec.bloom_level ? { bloom_level: spec.bloom_level } : {}),
            ...(spec.question_version ? { question_version: spec.question_version } : {}),
          };
        } catch (err) {
          if (err instanceof QuizValidationError) fail(400, 'INVALID_QUESTION', err.message);
          throw err;
        }
      }
      const next = { ...item };
      if (next.url !== undefined && next.url !== null && String(next.url).trim() !== '') {
        const chk = sanitizeExternalHttpUrl(String(next.url), { allowRelative: true });
        if (!chk.ok) fail(422, 'INVALID_ATTACHMENT_URL', chk.message);
        next.url = chk.url;
      }
      return next;
    }
    return item;
  });
}

function stripQuestionKeysFromAttachment(att) {
  if (!att || typeof att !== 'object') return att;
  if (att.kind !== 'INLINE_QUESTION' && att.kind !== 'BANK_QUESTION') return att;
  const stripped = stripQuestionForStudent(att, { revealAnswer: false, revealExplanation: false }) || {};
  return {
    ...stripped,
    kind: att.kind,
    ...(att.id ? { id: att.id } : {}),
    ...(att.bank_question_id ? { bank_question_id: att.bank_question_id } : {}),
  };
}

async function resolveAssignmentQuestionSpecs(db, rawAttachments) {
  const list = Array.isArray(rawAttachments) ? rawAttachments : [];
  const bankIds = Array.from(
    new Set(
      list
        .filter((x) => x && typeof x === 'object' && x.kind === 'BANK_QUESTION' && x.bank_question_id)
        .map((x) => String(x.bank_question_id))
    )
  );
  const bankMap = new Map();
  if (bankIds.length > 0) {
    const ph = bankIds.map(() => '?').join(',');
    const rows = await db
      .prepare(`SELECT * FROM question_bank_items WHERE id IN (${ph}) AND deleted_at IS NULL`)
      .all(...bankIds);
    for (const r of rows) bankMap.set(r.id, r);
  }

  const out = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    if (item.kind === 'BANK_QUESTION' && item.bank_question_id) {
      const bId = String(item.bank_question_id);
      const row = bankMap.get(bId);
      if (row) {
        const spec = mapBankRowToSpec(row, item.points !== undefined ? Number(item.points) : undefined);
        out.push({ id: bId, kind: 'BANK_QUESTION', bank_question_id: bId, spec });
      } else {
        out.push({
          id: bId,
          kind: 'BANK_QUESTION',
          bank_question_id: bId,
          spec: {
            id: bId,
            question_type: item.question_type || 'SHORT_ANSWER',
            prompt: String(item.prompt || `Câu hỏi ${i + 1}`),
            options: Array.isArray(item.options) ? item.options : [],
            answer_key: {},
            points: Number(item.points || 1),
          },
        });
      }
    } else if (item.kind === 'INLINE_QUESTION') {
      const qId = String(item.id || `iq_${i + 1}`);
      out.push({
        id: qId,
        kind: 'INLINE_QUESTION',
        bank_question_id: null,
        spec: {
          id: qId,
          question_type: item.question_type || 'SINGLE_CHOICE',
          prompt: String(item.prompt || ''),
          options: Array.isArray(item.options) ? item.options : [],
          answer_key: item.answer_key && typeof item.answer_key === 'object' ? item.answer_key : {},
          points: Number(item.points || 1),
          explanation: item.explanation || '',
          correct_feedback: item.correct_feedback || '',
          wrong_feedback: item.wrong_feedback || '',
          ...(item.media_url ? { media_url: item.media_url, media_type: item.media_type } : {}),
          ...(Array.isArray(item.media_items) && item.media_items.length > 0 ? { media_items: item.media_items } : {}),
          ...(Array.isArray(item.child_questions) && item.child_questions.length > 0 ? { child_questions: item.child_questions } : {}),
          ...(item.group_title ? { group_title: item.group_title } : {}),
          ...(item.difficulty ? { difficulty: item.difficulty } : {}),
          ...(item.bloom_level ? { bloom_level: item.bloom_level } : {}),
          ...(item.question_version ? { question_version: item.question_version } : {}),
        },
      });
    }
  }
  return out;
}

function hydrateAssignmentSubmissionDto(row, { revealAnswers = false } = {}) {
  if (!row) return null;
  const rawGrades = safeJson(row.item_grades_json, []);
  const itemGrades = Array.isArray(rawGrades)
    ? rawGrades.map((g) => {
        if (!g || typeof g !== 'object') return g;
        if (revealAnswers) return g;
        const { correct_answer: _ca, explanation: _ex, ...safeRest } = g;
        return safeRest;
      })
    : [];
  return {
    ...row,
    attachments: safeJson(row.attachments_json, []),
    rubric_scores: safeJson(row.rubric_scores_json, []),
    answers: safeJson(row.answers_json, {}),
    item_grades: itemGrades,
    auto_score: row.auto_score !== null && row.auto_score !== undefined ? Number(row.auto_score) : null,
  };
}
import { requireClassAccess, getClass } from './classes.mjs';
import { getClassContentVersionKey, resolveLessonTreeIds } from './masterSchema.mjs';
import {
  normalizeQuestionSpec,
  stripQuestionForStudent,
  hydrateQuestionMedia,
  publicCorrectAnswer,
  gradeQuestionResponse,
  QuizValidationError,
} from './quizEngine.mjs';

async function requireStaffViewClass(db, user, classId) {
  const ctx = await requireClassAccess(db, user, classId);
  if (!ctx.caps.can_view_roster) {
    fail(403, 'CLASS_VIEW_FORBIDDEN', 'Bạn không có quyền xem dữ liệu đánh giá của lớp môn học này.');
  }
  return ctx;
}

async function requireStaffManageClass(db, user, classId) {
  const ctx = await requireClassAccess(db, user, classId);
  if (!ctx.caps.can_manage_class) {
    fail(403, 'CLASS_MANAGE_FORBIDDEN', 'Bạn không có quyền tạo, chỉnh sửa hoặc chấm điểm trong lớp môn học này.');
  }
  return ctx;
}

async function requireStudentInClass(db, user, classId) {
  const cls = await getClass(db, classId);
  if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
  const enrolled = await db
    .prepare("SELECT * FROM class_enrollments WHERE subject_class_id = ? AND student_id = ? AND status = 'ACTIVE'")
    .get(cls.id, user.id);
  if (!enrolled) {
    fail(403, 'NOT_ENROLLED', 'Bạn chưa ghi danh hoạt động trong lớp môn học này.');
  }
  return cls;
}

async function validateScopeLinks(db, courseId, scopeType, body = {}) {
  const lessonId = text(body, 'lesson_id', { max: 80, label: 'bài học' }) || null;
  let chapterId = text(body, 'chapter_id', { max: 80, label: 'chương học' }) || null;
  let topicId = text(body, 'topic_id', { max: 80, label: 'chủ đề' }) || null;

  if (lessonId) {
    const tree = await resolveLessonTreeIds(db, lessonId);
    if (!tree || tree.course.id !== courseId) {
      fail(400, 'INVALID_LESSON_SCOPE', 'Bài học được chọn không thuộc môn học của lớp này.');
    }
    chapterId = tree.chapter.id;
    topicId = tree.topic?.id || topicId;
  } else if (chapterId) {
    const ch = await db.prepare('SELECT id, course_id, topic_id FROM chapters WHERE id = ?').get(chapterId);
    if (!ch || ch.course_id !== courseId) {
      fail(400, 'INVALID_CHAPTER_SCOPE', 'Chương học được chọn không thuộc môn học của lớp này.');
    }
    topicId = ch.topic_id || topicId;
  } else if (topicId) {
    const tp = await db.prepare('SELECT id, course_id FROM course_topics WHERE id = ?').get(topicId);
    if (!tp || tp.course_id !== courseId) {
      fail(400, 'INVALID_TOPIC_SCOPE', 'Chủ đề được chọn không thuộc môn học của lớp này.');
    }
  }

  return { scope_type: scopeType, topic_id: topicId, chapter_id: chapterId, lesson_id: lessonId };
}

function computePolicyScore(submittedAttempts, policy = 'HIGHEST') {
  if (!submittedAttempts || submittedAttempts.length === 0) return null;
  const scores = submittedAttempts.map((a) => Number(a.total_score || 0));
  if (policy === 'LATEST') {
    const sorted = [...submittedAttempts].sort((a, b) => Number(b.attempt_number) - Number(a.attempt_number));
    return Number(sorted[0].total_score || 0);
  }
  if (policy === 'AVERAGE') {
    const avg = scores.reduce((sum, s) => sum + s, 0) / scores.length;
    return Math.round(avg * 100) / 100;
  }
  return Math.max(...scores);
}

async function syncGradebookEntry(db, { classId, studentId, sourceType, sourceId, title, score, maxScore, gradedBy }) {
  const now = nowIso();
  await db.prepare(
    `INSERT INTO class_gradebook_entries
       (id, subject_class_id, student_id, source_type, source_id, title, score, max_score, weight, graded_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(subject_class_id, student_id, source_type, source_id) DO UPDATE SET
       title = excluded.title,
       score = excluded.score,
       max_score = excluded.max_score,
       graded_by = excluded.graded_by,
       updated_at = excluded.updated_at`
  ).run(crypto.randomUUID(), classId, studentId, sourceType, sourceId, title, score, maxScore, gradedBy || null, now);
  await recalculateOutcomesOnGradeChange(db, classId, studentId, gradedBy ? { id: gradedBy } : null);
}

async function syncExamGradebookForStudent(db, exam, studentId, gradedBy = null) {
  const attempts = await db
    .prepare(
      `SELECT * FROM class_exam_attempts
       WHERE exam_id = ? AND student_id = ? AND submitted_at IS NOT NULL
       ORDER BY attempt_number ASC`
    )
    .all(exam.id, studentId);
  if (attempts.length === 0) return;
  const effectiveScore = computePolicyScore(attempts, exam.scoring_policy || 'HIGHEST');
  const maxScore = Number(attempts[0].max_score || 0) || 10;
  await syncGradebookEntry(db, {
    classId: exam.subject_class_id,
    studentId,
    sourceType: 'EXAM',
    sourceId: exam.id,
    title: exam.title,
    score: effectiveScore,
    maxScore,
    gradedBy,
  });
}

async function pushNotification(db, userId, type, title, bodyText, linkUrl) {
  await db.prepare(
    `INSERT INTO teaching_notifications (id, user_id, notification_type, title, body, link_url, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(crypto.randomUUID(), userId, type, title, bodyText || '', linkUrl || '', nowIso());
}

function mapBankRowToSpec(row, overridePoints) {
  const opts = safeJson(row.options_json, []);
  const key = safeJson(row.answer_key_json, {});
  const mediaItems = safeJson(row.media_items_json, []);
  const childQs = safeJson(row.child_questions_json, []);
  const meta = safeJson(row.metadata_json, {});
  return normalizeQuestionSpec(
    {
      question_id: row.id,
      question_type: row.question_type,
      prompt: row.prompt,
      options: opts,
      answer_key: key,
      points: overridePoints ?? row.points ?? 1,
      explanation: row.explanation || '',
      correct_feedback: row.correct_feedback || '',
      wrong_feedback: row.wrong_feedback || '',
      media_url: row.media_url || null,
      media_type: row.media_type || null,
      media_items: Array.isArray(mediaItems) ? mediaItems : [],
      child_questions: Array.isArray(childQs) ? childQs : [],
      group_title: meta?.group_title || key?.group_title || '',
      difficulty: row.difficulty || 'MEDIUM',
      bloom_level: row.bloom_level || null,
      question_version: Number(row.current_version || 1),
    },
    'Câu hỏi từ ngân hàng'
  );
}

async function resolveExamQuestionsInput(db, courseId, body) {
  const out = [];
  const bankIds = Array.isArray(body?.question_bank_ids)
    ? body.question_bank_ids
    : Array.isArray(body?.bank_question_ids)
      ? body.bank_question_ids
      : [];
  for (const qId of bankIds) {
    const cleanId = String(qId || '').trim();
    if (!cleanId) continue;
    const row = await db
      .prepare('SELECT * FROM question_bank_items WHERE id = ? AND deleted_at IS NULL')
      .get(cleanId);
    if (!row) fail(404, 'BANK_QUESTION_NOT_FOUND', `Không tìm thấy câu hỏi ngân hàng "${cleanId}".`);
    if (row.course_id && courseId && row.course_id !== courseId) {
      fail(400, 'BANK_QUESTION_WRONG_COURSE', 'Câu hỏi ngân hàng không thuộc môn học của lớp này.');
    }
    await assertOfficialExamQuestionIfRequired(db, row);
    try {
      const spec = mapBankRowToSpec(row);
      out.push({ bank_question_id: row.id, spec, points: Number(spec.points || 1) });
    } catch (err) {
      if (err instanceof QuizValidationError) fail(400, 'INVALID_QUESTION', err.message);
      throw err;
    }
  }

  const inlineList = Array.isArray(body?.questions) ? body.questions : [];
  for (let i = 0; i < inlineList.length; i++) {
    const raw = inlineList[i];
    if (!raw || typeof raw !== 'object') continue;
    if (raw.bank_question_id && !raw.prompt) {
      const row = await db
        .prepare('SELECT * FROM question_bank_items WHERE id = ? AND deleted_at IS NULL')
        .get(String(raw.bank_question_id));
      if (!row) fail(404, 'BANK_QUESTION_NOT_FOUND', `Không tìm thấy câu hỏi ngân hàng "${raw.bank_question_id}".`);
      if (row.course_id && courseId && row.course_id !== courseId) {
        fail(400, 'BANK_QUESTION_WRONG_COURSE', 'Câu hỏi ngân hàng không thuộc môn học của lớp này.');
      }
      await assertOfficialExamQuestionIfRequired(db, row);
      const spec = mapBankRowToSpec(row, raw.points !== undefined ? Number(raw.points) : undefined);
      out.push({ bank_question_id: row.id, spec, points: Number(spec.points || 1) });
    } else {
      const refBankId = raw.bank_question_id || raw.question_id || null;
      if (refBankId) {
        const refRow = await db
          .prepare('SELECT * FROM question_bank_items WHERE id = ? AND deleted_at IS NULL')
          .get(String(refBankId));
        if (refRow) {
          await assertOfficialExamQuestionIfRequired(db, refRow);
        }
      }
      try {
        const spec = normalizeQuestionSpec(
          raw,
          `Câu hỏi #${i + 1}`
        );
        out.push({
          bank_question_id: refBankId,
          spec,
          points: Number(spec.points || 1),
        });
      } catch (err) {
        if (err instanceof QuizValidationError) fail(400, 'INVALID_QUESTION', err.message);
        throw err;
      }
    }
  }
  return out;
}

async function hydrateExamDto(db, exam) {
  const qs = await db
    .prepare('SELECT * FROM class_exam_questions WHERE exam_id = ? ORDER BY sort_order, id')
    .all(exam.id);
  const totalPoints = qs.reduce((sum, q) => sum + Number(q.points || 0), 0);
  const attemptAgg = await db
    .prepare(
      `SELECT
         COUNT(*) AS attempt_count,
         SUM(CASE WHEN grading_status = 'PENDING_MANUAL' THEN 1 ELSE 0 END) AS pending_manual_count,
         SUM(CASE WHEN submitted_at IS NOT NULL THEN 1 ELSE 0 END) AS submitted_count
       FROM class_exam_attempts WHERE exam_id = ?`
    )
    .get(exam.id);
  const topic = exam.topic_id ? await db.prepare('SELECT id, title FROM course_topics WHERE id = ?').get(exam.topic_id) : null;
  const chapter = exam.chapter_id ? await db.prepare('SELECT id, title FROM chapters WHERE id = ?').get(exam.chapter_id) : null;
  const lesson = exam.lesson_id ? await db.prepare('SELECT id, title FROM lessons WHERE id = ?').get(exam.lesson_id) : null;
  let paperSet = null;
  if (exam.paper_set_id) {
    try {
      paperSet = await db.prepare('SELECT id, code, title, workflow_status FROM exam_paper_sets WHERE id = ?').get(exam.paper_set_id);
    } catch { paperSet = null; }
  }

  return {
    id: exam.id,
    class_id: exam.subject_class_id,
    course_id: exam.course_id,
    source_template_id: exam.source_template_id || null,
    paper_set_id: exam.paper_set_id || null,
    paper_set_code: paperSet?.code || null,
    paper_set_title: paperSet?.title || null,
    blueprint_id: exam.blueprint_id || null,
    scope_type: exam.scope_type,
    topic_id: exam.topic_id || null,
    topic_title: topic?.title || null,
    chapter_id: exam.chapter_id || null,
    chapter_title: chapter?.title || null,
    lesson_id: exam.lesson_id || null,
    lesson_title: lesson?.title || null,
    title: exam.title,
    description: exam.description || '',
    time_limit_minutes: Number(exam.time_limit_minutes || 20),
    max_attempts: Number(exam.max_attempts || 1),
    shuffle_questions: Boolean(exam.shuffle_questions),
    shuffle_options: exam.shuffle_options === undefined || exam.shuffle_options === null ? true : Boolean(exam.shuffle_options),
    is_randomized_pool: Boolean(exam.is_randomized_pool),
    questions_per_attempt: exam.questions_per_attempt !== null && exam.questions_per_attempt !== undefined ? Number(exam.questions_per_attempt) : null,
    max_question_overlap: Number(exam.max_question_overlap ?? 0.5),
    scoring_policy: exam.scoring_policy || 'HIGHEST',
    pass_score_pct: Number(exam.pass_score_pct ?? 50),
    open_at: exam.open_at || null,
    close_at: exam.close_at || null,
    status: exam.status,
    question_count: qs.length,
    total_points: Math.round(totalPoints * 100) / 100,
    attempt_count: Number(attemptAgg?.attempt_count || 0),
    submitted_count: Number(attemptAgg?.submitted_count || 0),
    pending_manual_count: Number(attemptAgg?.pending_manual_count || 0),
    created_by: exam.created_by,
    created_at: exam.created_at,
    updated_at: exam.updated_at,
    ...await (async () => {
      const outs = (await getSourceOutcomeIdsMap(db, 'CLASS_EXAM', [exam.id])).get(exam.id) || [];
      return { outcomes: outs, outcome_ids: outs.map((o) => o.id) };
    })(),
  };
}

async function hydrateAssignmentDto(db, a) {
  const agg = await db
    .prepare(
      `SELECT
         COUNT(DISTINCT student_id) AS students_touched,
         SUM(CASE WHEN status = 'SUBMITTED' THEN 1 ELSE 0 END) AS pending_grade_count,
         SUM(CASE WHEN status = 'GRADED' THEN 1 ELSE 0 END) AS graded_count,
         SUM(CASE WHEN status IN ('SUBMITTED','GRADED','RETURNED') THEN 1 ELSE 0 END) AS submissions_total
       FROM class_assignment_submissions WHERE class_assignment_id = ?`
    )
    .get(a.id);
  const topic = a.topic_id ? await db.prepare('SELECT id, title FROM course_topics WHERE id = ?').get(a.topic_id) : null;
  const chapter = a.chapter_id ? await db.prepare('SELECT id, title FROM chapters WHERE id = ?').get(a.chapter_id) : null;
  const lesson = a.lesson_id ? await db.prepare('SELECT id, title FROM lessons WHERE id = ?').get(a.lesson_id) : null;

  const rawAttachments = safeJson(a.attachments_json, []);
  const questionCount = rawAttachments.filter(
    (x) => x && typeof x === 'object' && (x.kind === 'BANK_QUESTION' || x.kind === 'INLINE_QUESTION')
  ).length;

  return {
    id: a.id,
    class_id: a.subject_class_id,
    course_id: a.course_id,
    assignment_bank_item_id: a.assignment_bank_item_id || null,
    topic_id: a.topic_id || null,
    topic_title: topic?.title || null,
    chapter_id: a.chapter_id || null,
    chapter_title: chapter?.title || null,
    lesson_id: a.lesson_id || null,
    lesson_title: lesson?.title || null,
    title: a.title,
    instructions: a.instructions,
    submission_type: a.submission_type,
    max_score: Number(a.max_score || 10),
    max_attempts: Number(a.max_attempts || 3),
    allow_resubmit: Boolean(a.allow_resubmit),
    open_at: a.open_at || null,
    due_at: a.due_at || null,
    rubric: safeJson(a.rubric_json, []),
    attachments: rawAttachments,
    question_count: questionCount,
    status: a.status,
    students_touched: Number(agg?.students_touched || 0),
    submissions_total: Number(agg?.submissions_total || 0),
    pending_grade_count: Number(agg?.pending_grade_count || 0),
    graded_count: Number(agg?.graded_count || 0),
    created_by: a.created_by,
    created_at: a.created_at,
    updated_at: a.updated_at,
    ...await (async () => {
      const outs = (await getSourceOutcomeIdsMap(db, 'CLASS_ASSIGNMENT', [a.id])).get(a.id) || [];
      return { outcomes: outs, outcome_ids: outs.map((o) => o.id) };
    })(),
  };
}

async function finalizeExamAttempt(db, exam, attempt, rawAnswersOverride = null) {
  const answers = rawAnswersOverride && typeof rawAnswersOverride === 'object'
    ? { ...safeJson(attempt.answers_json, {}), ...rawAnswersOverride }
    : safeJson(attempt.answers_json, {});

  const qRows = await db
    .prepare('SELECT * FROM class_exam_questions WHERE exam_id = ? ORDER BY sort_order, id')
    .all(exam.id);
  const attemptOrder = safeJson(attempt.question_order_json, []);
  const byQId = new Map(qRows.map((q) => [q.id, q]));
  const orderedQRows = Array.isArray(attemptOrder) && attemptOrder.length > 0
    ? attemptOrder.map((id) => byQId.get(id)).filter(Boolean)
    : qRows;
  const gradingRows = orderedQRows.length > 0 ? orderedQRows : qRows;

  let autoScore = 0;
  let maxScore = 0;
  let hasManual = false;
  const itemGrades = {};
  const now = nowIso();

  for (const row of gradingRows) {
    const spec = safeJson(row.question_snapshot_json, {});
    const pts = Number(row.points ?? spec.points ?? 1);
    spec.points = pts;
    maxScore += pts;

    const studentResp = answers[row.id] ?? answers[spec.id] ?? {};
    const graded = gradeQuestionResponse(spec, studentResp);
    const needsManual = graded.grading_status === 'PENDING_REVIEW';

    if (needsManual) {
      hasManual = true;
      itemGrades[row.id] = {
        question_id: row.id,
        question_type: spec.question_type,
        grading_status: 'PENDING_REVIEW',
        is_correct: false,
        earned_points: 0,
        max_points: pts,
        feedback: 'Đã ghi nhận bài làm tự luận. Chờ giảng viên chấm điểm.',
        normalized_response: graded.normalized_response,
      };
    } else {
      autoScore += Number(graded.earned_points || 0);
      itemGrades[row.id] = {
        question_id: row.id,
        question_type: spec.question_type,
        grading_status: 'GRADED',
        is_correct: Boolean(graded.is_correct),
        earned_points: Number(graded.earned_points || 0),
        max_points: pts,
        feedback: graded.feedback,
        normalized_response: graded.normalized_response,
      };
      if (row.bank_question_id) {
        try {
          const qbRow = await db
            .prepare('SELECT response_count, correct_count FROM question_bank_items WHERE id = ? AND deleted_at IS NULL')
            .get(row.bank_question_id);
          if (qbRow) {
            const newResp = Number(qbRow.response_count || 0) + 1;
            const newCorr = Number(qbRow.correct_count || 0) + (graded.is_correct ? 1 : 0);
            const newActual = Math.round((newCorr / newResp) * 10000) / 10000;
            await db
              .prepare(
                `UPDATE question_bank_items
                 SET response_count = ?, correct_count = ?, actual_difficulty = ?, last_calibrated_at = ?
                 WHERE id = ?`
              )
              .run(newResp, newCorr, newActual, now, row.bank_question_id);
          }
        } catch { /* ignore telemetry errors */ }
      }
    }
  }

  autoScore = Math.round(autoScore * 100) / 100;
  maxScore = Math.round(maxScore * 100) / 100;
  const gradingStatus = hasManual ? 'PENDING_MANUAL' : 'AUTO_GRADED';

  await db.prepare(
    `UPDATE class_exam_attempts
     SET answers_json = ?, item_grades_json = ?, auto_score = ?, manual_score = 0,
         total_score = ?, max_score = ?, grading_status = ?, submitted_at = ?,
         graded_at = CASE WHEN ? = 'AUTO_GRADED' THEN ? ELSE graded_at END
     WHERE id = ?`
  ).run(
    JSON.stringify(answers),
    JSON.stringify(itemGrades),
    autoScore,
    autoScore,
    maxScore,
    gradingStatus,
    now,
    gradingStatus,
    now,
    attempt.id
  );

  await syncExamGradebookForStudent(db, exam, attempt.student_id, null);
  if (gradingStatus === 'AUTO_GRADED') {
    await pushNotification(
      db,
      attempt.student_id,
      'EXAM_AUTO_GRADED',
      `Kết quả bài kiểm tra: ${exam.title}`,
      `Hệ thống đã tự động chấm bài kiểm tra của bạn: ${autoScore}/${maxScore} điểm.`,
      `/learn/exams/${exam.id}/take?attemptId=${attempt.id}`
    );
  }
  const finalAttemptRow = await db.prepare('SELECT * FROM class_exam_attempts WHERE id = ?').get(attempt.id);
  return finalAttemptRow;
}

function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function checkAttemptWindowExpired(exam, attempt) {
  const limitMin = Number(exam.time_limit_minutes || 20);
  if (!limitMin || limitMin <= 0) return false;
  const startedMs = Date.parse(attempt.started_at);
  if (Number.isNaN(startedMs)) return false;
  return Date.now() > startedMs + limitMin * 60000 + 15000;
}

function studentAttemptDto(attempt, exam, qRows, revealAnswers = false, jwtSecret = null) {
  const order = safeJson(attempt.question_order_json, []);
  const optionShuffles = safeJson(attempt.option_shuffles_json, {});
  const byId = new Map(qRows.map((q) => [q.id, q]));
  const orderedRows = order.length > 0 ? order.map((id) => byId.get(id)).filter(Boolean) : qRows;
  const answers = safeJson(attempt.answers_json, {});
  const itemGrades = safeJson(attempt.item_grades_json, {});
  const submitted = Boolean(attempt.submitted_at);

  let autoMaxScore = 0;
  let manualMaxScore = 0;

  const questions = orderedRows.map((r) => {
    const spec = safeJson(r.question_snapshot_json, {});
    const pts = Number(r.points ?? spec.points ?? 1);
    const gItem = itemGrades[r.id] || null;
    const hasEssayChild =
      spec.question_type === 'QUESTION_GROUP' &&
      Array.isArray(spec.child_questions) &&
      spec.child_questions.some((cq) => cq?.question_type === 'SHORT_ANSWER' && cq?.answer_key?.manual_review !== false);
    const isAutoGradedItem = (!['SHORT_ANSWER'].includes(spec.question_type) && !hasEssayChild) || gItem?.grading_status === 'GRADED';
    if (
      gItem?.grading_status === 'PENDING_REVIEW' ||
      (!submitted && ((spec.question_type === 'SHORT_ANSWER' && spec.answer_key?.manual_review !== false) || hasEssayChild))
    ) {
      manualMaxScore += pts;
    } else {
      autoMaxScore += pts;
    }
    const stripped = stripQuestionForStudent(
      { ...spec, id: r.id, points: pts },
      {
        revealAnswer: submitted && (revealAnswers || (isAutoGradedItem && gItem?.grading_status === 'GRADED')),
        revealExplanation: submitted,
      }
    );
    const st = hydrateQuestionMedia(stripped, jwtSecret, attempt.student_id);
    const optOrder = Array.isArray(optionShuffles[r.id]) ? optionShuffles[r.id] : null;
    if (optOrder && Array.isArray(st.options) && st.options.length > 1) {
      const optMap = new Map(st.options.map((o) => [o.id, o]));
      const reordered = optOrder.map((oid) => optMap.get(oid)).filter(Boolean);
      for (const o of st.options) {
        if (!optOrder.includes(o.id)) reordered.push(o);
      }
      st.options = reordered;
    }
    return {
      ...st,
      bank_question_id: r.bank_question_id || null,
      response: answers[r.id] || null,
      grade: submitted ? gItem : null,
    };
  });

  autoMaxScore = Math.round(autoMaxScore * 100) / 100;
  manualMaxScore = Math.round(manualMaxScore * 100) / 100;
  const maxScoreNum = Number(attempt.max_score || 0);
  const totalScoreNum = Number(attempt.total_score || 0);
  const passPct = Number(exam.pass_score_pct ?? 50);
  const pctScore = maxScoreNum > 0 ? Math.round((totalScoreNum / maxScoreNum) * 1000) / 10 : null;
  const passed =
    submitted && attempt.grading_status !== 'PENDING_MANUAL' && pctScore !== null
      ? pctScore >= passPct
      : null;

  const limitSec = Number(exam.time_limit_minutes || 20) * 60;
  const startedMs = Date.parse(attempt.started_at);
  const remainingSec = !submitted && !Number.isNaN(startedMs)
    ? Math.max(0, Math.round((startedMs + limitSec * 1000 - Date.now()) / 1000))
    : 0;

  return {
    id: attempt.id,
    exam_id: attempt.exam_id,
    class_id: attempt.subject_class_id,
    attempt_number: attempt.attempt_number,
    grading_status: attempt.grading_status,
    auto_score: Number(attempt.auto_score || 0),
    auto_max_score: autoMaxScore,
    manual_score: Number(attempt.manual_score || 0),
    manual_max_score: manualMaxScore,
    total_score: totalScoreNum,
    max_score: maxScoreNum,
    pass_score_pct: passPct,
    passed,
    teacher_feedback: attempt.teacher_feedback || '',
    started_at: attempt.started_at,
    submitted_at: attempt.submitted_at || null,
    graded_at: attempt.graded_at || null,
    remaining_seconds: remainingSec,
    questions,
  };
}

export function registerAssessmentAndAssignmentRoutes(route, { storage, jwtSecret } = {}) {
  const store = storage || createStorageAdapter();
  // =========================================================================
  // 1. BÀI KIỂM TRA THEO LỚP MÔN HỌC (STAFF / INSTRUCTOR)
  // =========================================================================

  route('GET', '/classes/:id/exams', async ({ db, user, params }) => {
    const { cls } = await requireStaffViewClass(db, user, params.id);
    const rows = await db
      .prepare('SELECT * FROM class_exams WHERE subject_class_id = ? ORDER BY created_at DESC')
      .all(cls.id);
    return { items: await mapAsync(rows, async (r) => await hydrateExamDto(db, r)) };
  });

  route('POST', '/classes/:id/exams', async ({ db, user, body, params }) => {
    const { cls } = await requireStaffManageClass(db, user, params.id);
    if (cls.status === 'DRAFT') {
      fail(409, 'CLASS_IS_DRAFT', 'Lớp môn học đang ở trạng thái Nháp. Vui lòng chuyển sang trạng thái Đang học để tạo và giao bài kiểm tra.');
    }
    if (!cls.course_id) fail(400, 'CLASS_NO_COURSE', 'Lớp môn học chưa liên kết môn học.');

    const title = text(body, 'title', { required: true, max: 200, label: 'tên bài kiểm tra' });
    const description = text(body, 'description', { max: 2000, label: 'mô tả' });
    const scopeType = oneOf(body, 'scope_type', ['COURSE', 'TOPIC', 'CHAPTER', 'LESSON'], { fallback: 'CHAPTER', label: 'phạm vi' });
    const scopeLinks = await validateScopeLinks(db, cls.course_id, scopeType, body);
    const paperSetId = body?.paper_set_id ? text(body, 'paper_set_id', { max: 80, label: 'bộ đề kiểm tra' }) : null;
    const blueprintId = !paperSetId && body?.blueprint_id ? text(body, 'blueprint_id', { max: 80, label: 'ma trận đề' }) : null;
    let psRow = null;
    let bpRow = null;
    let resolvedQuestions = [];
    if (paperSetId) {
      psRow = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(paperSetId);
      if (!psRow) fail(404, 'PAPER_SET_NOT_FOUND', 'Không tìm thấy Bộ đề kiểm tra.');
      if (psRow.course_id !== cls.course_id) fail(400, 'PAPER_SET_WRONG_COURSE', 'Bộ đề kiểm tra không thuộc môn học của lớp này.');
      const crs = await db.prepare('SELECT department_id FROM courses WHERE id = ?').get(cls.course_id);
      const psAsset = psRow.asset_id ? await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ?').get(psRow.asset_id) : null;
      await assertOfficialExamAssetIfRequired(db, {
        bankScope: psRow.bank_scope || 'EXAM_BANK',
        assetKind: 'EXAM_PAPER_SET',
        workflowStatus: psAsset?.workflow_status || psRow.workflow_status || 'DRAFT',
        departmentId: crs?.department_id || null,
        label: `Bộ đề "${psRow.title}"`,
      });
      const psQs = await db
        .prepare(
          `SELECT qb.*, psq.bank_question_id, psq.points AS set_points, psq.sort_order AS set_sort_order
           FROM exam_paper_set_questions psq
           JOIN question_bank_items qb ON qb.id = psq.bank_question_id
           WHERE psq.paper_set_id = ? AND qb.deleted_at IS NULL
           ORDER BY psq.sort_order, psq.id`
        )
        .all(psRow.id);
      for (const qRow of psQs) {
        await assertOfficialExamQuestionIfRequired(db, qRow);
        const setPts = Number(qRow.set_points ?? qRow.points ?? 1);
        const spec = mapBankRowToSpec(qRow, setPts);
        resolvedQuestions.push({ bank_question_id: qRow.bank_question_id, spec, points: setPts });
      }
    } else if (blueprintId) {
      bpRow = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(blueprintId);
      if (!bpRow) fail(404, 'BLUEPRINT_NOT_FOUND', 'Không tìm thấy Ma trận đề thi.');
      if (bpRow.course_id !== cls.course_id) fail(400, 'BLUEPRINT_WRONG_COURSE', 'Ma trận đề thi không thuộc môn học của lớp này.');
      const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(cls.course_id);
      const bpAsset = bpRow.asset_id ? await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ?').get(bpRow.asset_id) : null;
      await assertOfficialExamAssetIfRequired(db, {
        bankScope: 'EXAM_BANK',
        assetKind: 'EXAM_MATRIX',
        workflowStatus: bpAsset?.workflow_status || bpRow.workflow_status || 'DRAFT',
        departmentId: crs?.department_id || null,
        label: `Ma trận đề "${bpRow.title}"`,
      });
      const gen = await selectOfficialQuestionsForBlueprint(db, bpRow, crs);
      resolvedQuestions = [];
      for (const g of gen.questions) {
        resolvedQuestions.push({
          bank_question_id: g.id,
          spec: mapBankRowToSpec(g.row, g.points),
          points: g.points,
        });
      }
    } else {
      resolvedQuestions = await resolveExamQuestionsInput(db, cls.course_id, body);
    }

    const timeLimitMinutes = intField(body, 'time_limit_minutes', {
      min: 1,
      max: 300,
      fallback: Number(psRow?.duration_minutes || bpRow?.duration_minutes || 20),
      label: 'thời gian làm bài (phút)',
    });
    const maxAttempts = intField(body, 'max_attempts', { min: 1, max: 20, fallback: 1, label: 'số lượt làm tối đa' });
    const shuffleQuestions = body?.shuffle_questions === undefined ? (psRow ? Number(psRow.shuffle_questions ?? 1) : 1) : body.shuffle_questions ? 1 : 0;
    const shuffleOptions = body?.shuffle_options === undefined ? 1 : body.shuffle_options ? 1 : 0;
    const isRandomizedPool = body?.is_randomized_pool ? 1 : 0;
    const rawPoolCount = body?.questions_per_attempt;
    const questionsPerAttempt = isRandomizedPool && rawPoolCount !== undefined && rawPoolCount !== null && rawPoolCount !== ''
      ? Math.max(1, Math.min(Math.max(1, resolvedQuestions.length), Math.round(Number(rawPoolCount))))
      : null;
    const maxQuestionOverlap = body?.max_question_overlap !== undefined
      ? Math.max(0.1, Math.min(1, Number(body.max_question_overlap) || 0.5))
      : 0.5;
    const scoringPolicy = oneOf(body, 'scoring_policy', ['HIGHEST', 'LATEST', 'AVERAGE'], { fallback: 'HIGHEST', label: 'cách tính điểm' });
    const passScorePct = body?.pass_score_pct !== undefined ? Math.min(100, Math.max(0, Number(body.pass_score_pct))) : Number(psRow?.pass_score_pct ?? 50);
    if (Number.isNaN(passScorePct)) fail(400, 'INVALID_PASS_SCORE', 'Điểm đạt (%) không hợp lệ.');
    const status = oneOf(body, 'status', ['DRAFT', 'PUBLISHED', 'CLOSED'], { fallback: 'PUBLISHED', label: 'trạng thái' });
    const openAt = text(body, 'open_at', { max: 40, label: 'thời điểm mở' }) || null;
    const closeAt = text(body, 'close_at', { max: 40, label: 'thời điểm đóng' }) || null;

    if (status === 'PUBLISHED' && resolvedQuestions.length === 0) {
      fail(400, 'EXAM_QUESTIONS_REQUIRED', 'Bài kiểm tra phát hành cần ít nhất 1 câu hỏi (chọn từ Bộ đề, Ma trận, Ngân hàng hoặc nhập trực tiếp).');
    }

    const id = `ex_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO class_exams
           (id, subject_class_id, course_id, paper_set_id, blueprint_id, scope_type, topic_id, chapter_id, lesson_id,
            title, description, time_limit_minutes, max_attempts, shuffle_questions, shuffle_options,
            is_randomized_pool, questions_per_attempt, max_question_overlap,
            scoring_policy, pass_score_pct, open_at, close_at, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        cls.id,
        cls.course_id,
        psRow?.id || null,
        bpRow?.id || psRow?.blueprint_id || null,
        scopeLinks.scope_type,
        scopeLinks.topic_id,
        scopeLinks.chapter_id,
        scopeLinks.lesson_id,
        title,
        description,
        timeLimitMinutes,
        maxAttempts,
        shuffleQuestions,
        shuffleOptions,
        isRandomizedPool,
        questionsPerAttempt,
        maxQuestionOverlap,
        scoringPolicy,
        passScorePct,
        openAt,
        closeAt,
        status,
        user.id,
        now,
        now
      );

      for (const [idx, item] of (resolvedQuestions).entries()) {
        await db.prepare(
          `INSERT INTO class_exam_questions (id, exam_id, bank_question_id, question_snapshot_json, points, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          `exq_${crypto.randomBytes(5).toString('hex')}`,
          id,
          item.bank_question_id || null,
          JSON.stringify(item.spec),
          item.points,
          (idx + 1) * 10
        );
        if (item.bank_question_id) {
          await db.prepare('UPDATE question_bank_items SET usage_count = COALESCE(usage_count, 0) + 1 WHERE id = ?').run(item.bank_question_id);
        }
      }
      if (Array.isArray(body?.outcome_ids) && body.outcome_ids.length > 0 && cls.course_id) {
        await syncSourceOutcomeLinks(db, {
          courseId: cls.course_id,
          sourceType: 'CLASS_EXAM',
          sourceId: id,
          outcomeIds: body.outcome_ids,
          actorId: user.id,
        });
      }
    });

    if (status === 'PUBLISHED') {
      const students = await db
        .prepare("SELECT student_id FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'")
        .all(cls.id);
      for (const s of students) {
        await pushNotification(db, s.student_id, 'NEW_EXAM', `Bài kiểm tra mới: ${title}`, `Lớp ${cls.code} vừa mở bài kiểm tra "${title}".`, '/learn/exams');
      }
    }

    const created = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(id);
    return [201, await hydrateExamDto(db, created)];
  });

  route('GET', '/exams/:examId', async ({ db, user, params }) => {
    const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(params.examId);
    if (!exam) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra.');
    await requireStaffViewClass(db, user, exam.subject_class_id);
    const questions = (await db
      .prepare('SELECT * FROM class_exam_questions WHERE exam_id = ? ORDER BY sort_order, id')
      .all(exam.id))
      .map((q) => ({
        id: q.id,
        bank_question_id: q.bank_question_id,
        points: Number(q.points || 1),
        sort_order: Number(q.sort_order || 10),
        question: safeJson(q.question_snapshot_json, {}),
      }));
    return { ...await hydrateExamDto(db, exam), questions };
  });

  route('PATCH', '/exams/:examId', async ({ db, user, body, params }) => {
    const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(params.examId);
    if (!exam) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra.');
    const { cls } = await requireStaffManageClass(db, user, exam.subject_class_id);
    if (cls.status === 'DRAFT' && body?.status === 'PUBLISHED') {
      fail(409, 'CLASS_IS_DRAFT', 'Lớp môn học đang ở trạng thái Nháp. Vui lòng chuyển sang trạng thái Đang học để mở bài kiểm tra.');
    }

    const hasReplacingQuestions = Array.isArray(body?.question_bank_ids) || Array.isArray(body?.questions);
    const attemptCount = (await db.prepare('SELECT COUNT(*) n FROM class_exam_attempts WHERE exam_id = ?').get(exam.id)).n;
    if (hasReplacingQuestions && attemptCount > 0) {
      fail(409, 'EXAM_HAS_ATTEMPTS', 'Không thể thay đổi bộ câu hỏi sau khi đã có học viên làm bài.');
    }

    const title = body?.title !== undefined ? text(body, 'title', { required: true, max: 200, label: 'tên bài kiểm tra' }) : exam.title;
    const description = body?.description !== undefined ? text(body, 'description', { max: 2000, label: 'mô tả' }) : exam.description;
    const status = body?.status !== undefined ? oneOf(body, 'status', ['DRAFT', 'PUBLISHED', 'CLOSED'], { label: 'trạng thái' }) : exam.status;
    const scopeType = body?.scope_type !== undefined
      ? oneOf(body, 'scope_type', ['COURSE', 'TOPIC', 'CHAPTER', 'LESSON'], { label: 'phạm vi' })
      : exam.scope_type;
    const scopeLinks = (body?.scope_type !== undefined || body?.topic_id !== undefined || body?.chapter_id !== undefined || body?.lesson_id !== undefined)
      ? await validateScopeLinks(db, exam.course_id, scopeType, {
          topic_id: body?.topic_id !== undefined ? body.topic_id : exam.topic_id,
          chapter_id: body?.chapter_id !== undefined ? body.chapter_id : exam.chapter_id,
          lesson_id: body?.lesson_id !== undefined ? body.lesson_id : exam.lesson_id,
        })
      : { scope_type: exam.scope_type, topic_id: exam.topic_id, chapter_id: exam.chapter_id, lesson_id: exam.lesson_id };

    const timeLimitMinutes = body?.time_limit_minutes !== undefined
      ? intField(body, 'time_limit_minutes', { min: 1, max: 300, label: 'thời gian làm bài' })
      : exam.time_limit_minutes;
    const maxAttempts = body?.max_attempts !== undefined
      ? intField(body, 'max_attempts', { min: 1, max: 20, label: 'số lượt làm tối đa' })
      : exam.max_attempts;
    const shuffleQuestions = body?.shuffle_questions !== undefined ? (body.shuffle_questions ? 1 : 0) : exam.shuffle_questions;
    const scoringPolicy = body?.scoring_policy !== undefined
      ? oneOf(body, 'scoring_policy', ['HIGHEST', 'LATEST', 'AVERAGE'], { label: 'cách tính điểm' })
      : exam.scoring_policy;
    const passScorePct = body?.pass_score_pct !== undefined
      ? Math.min(100, Math.max(0, Number(body.pass_score_pct)))
      : Number(exam.pass_score_pct ?? 50);
    const openAt = body?.open_at !== undefined ? text(body, 'open_at', { max: 40 }) || null : exam.open_at;
    const closeAt = body?.close_at !== undefined ? text(body, 'close_at', { max: 40 }) || null : exam.close_at;

    const resolvedQuestions = hasReplacingQuestions ? await resolveExamQuestionsInput(db, exam.course_id, body) : null;
    const currentQCount = (await db.prepare('SELECT COUNT(*) n FROM class_exam_questions WHERE exam_id = ?').get(exam.id)).n;
    const targetQCount = resolvedQuestions ? resolvedQuestions.length : currentQCount;
    if (status === 'PUBLISHED' && targetQCount === 0) {
      fail(400, 'EXAM_QUESTIONS_REQUIRED', 'Bài kiểm tra phát hành cần ít nhất 1 câu hỏi.');
    }
    if (status === 'PUBLISHED' && exam.status !== 'PUBLISHED' && exam.paper_set_id) {
      const psRow = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(exam.paper_set_id);
      if (!psRow) fail(404, 'PAPER_SET_NOT_FOUND', 'Bộ đề kiểm tra gốc không còn tồn tại.');
      const crs = exam.course_id ? await db.prepare('SELECT department_id FROM courses WHERE id = ?').get(exam.course_id) : null;
      const psAsset = psRow.asset_id ? await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ?').get(psRow.asset_id) : null;
      await assertOfficialExamAssetIfRequired(db, {
        bankScope: psRow.bank_scope || 'EXAM_BANK',
        assetKind: 'EXAM_PAPER_SET',
        workflowStatus: psAsset?.workflow_status || psRow.workflow_status || 'DRAFT',
        departmentId: crs?.department_id || null,
        label: `Bộ đề "${psRow.title}"`,
      });
    }

    await tx(db, async () => {
      await db.prepare(
        `UPDATE class_exams
         SET scope_type = ?, topic_id = ?, chapter_id = ?, lesson_id = ?,
             title = ?, description = ?, time_limit_minutes = ?, max_attempts = ?,
             shuffle_questions = ?, scoring_policy = ?, pass_score_pct = ?,
             open_at = ?, close_at = ?, status = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        scopeLinks.scope_type,
        scopeLinks.topic_id,
        scopeLinks.chapter_id,
        scopeLinks.lesson_id,
        title,
        description,
        timeLimitMinutes,
        maxAttempts,
        shuffleQuestions,
        scoringPolicy,
        passScorePct,
        openAt,
        closeAt,
        status,
        nowIso(),
        exam.id
      );

      if (resolvedQuestions) {
        await db.prepare('DELETE FROM class_exam_questions WHERE exam_id = ?').run(exam.id);
        for (const [idx, item] of (resolvedQuestions).entries()) {
          await db.prepare(
            `INSERT INTO class_exam_questions (id, exam_id, bank_question_id, question_snapshot_json, points, sort_order)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(
            `exq_${crypto.randomBytes(5).toString('hex')}`,
            exam.id,
            item.bank_question_id || null,
            JSON.stringify(item.spec),
            item.points,
            (idx + 1) * 10
          );
        }
      }
      if ('outcome_ids' in (body || {}) && exam.course_id) {
        await syncSourceOutcomeLinks(db, {
          courseId: exam.course_id,
          sourceType: 'CLASS_EXAM',
          sourceId: exam.id,
          outcomeIds: Array.isArray(body.outcome_ids) ? body.outcome_ids : [],
          actorId: user.id,
        });
      }
    });

    return await hydrateExamDto(db, await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(exam.id));
  });

  route('DELETE', '/exams/:examId', async ({ db, user, params }) => {
    const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(params.examId);
    if (!exam) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra.');
    await requireStaffManageClass(db, user, exam.subject_class_id);

    await tx(db, async () => {
      await db.prepare("DELETE FROM class_gradebook_entries WHERE subject_class_id = ? AND source_type = 'EXAM' AND source_id = ?").run(
        exam.subject_class_id,
        exam.id
      );
      await db.prepare('DELETE FROM class_exams WHERE id = ?').run(exam.id);
    });
    return { deleted: true, id: exam.id };
  });

  route('GET', '/exams/:examId/attempts', async ({ db, user, params }) => {
    const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(params.examId);
    if (!exam) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra.');
    await requireStaffViewClass(db, user, exam.subject_class_id);

    const questions = (await db
      .prepare('SELECT * FROM class_exam_questions WHERE exam_id = ? ORDER BY sort_order, id')
      .all(exam.id))
      .map((q) => ({
        id: q.id,
        bank_question_id: q.bank_question_id,
        points: Number(q.points || 1),
        question: safeJson(q.question_snapshot_json, {}),
      }));

    const rows = await db
      .prepare(
        `SELECT a.*, u.code AS student_code, u.full_name AS student_name, u.email AS student_email
         FROM class_exam_attempts a
         JOIN users u ON u.id = a.student_id
         WHERE a.exam_id = ?
         ORDER BY a.submitted_at DESC, a.started_at DESC`
      )
      .all(exam.id);

    const attempts = rows.map((r) => ({
      id: r.id,
      exam_id: r.exam_id,
      student_id: r.student_id,
      student_code: r.student_code,
      student_name: r.student_name,
      student_email: r.student_email,
      content_version_key: r.content_version_key,
      attempt_number: r.attempt_number,
      grading_status: r.grading_status,
      auto_score: Number(r.auto_score || 0),
      manual_score: Number(r.manual_score || 0),
      total_score: Number(r.total_score || 0),
      max_score: Number(r.max_score || 0),
      teacher_feedback: r.teacher_feedback || '',
      answers: safeJson(r.answers_json, {}),
      item_grades: safeJson(r.item_grades_json, {}),
      started_at: r.started_at,
      submitted_at: r.submitted_at,
      graded_at: r.graded_at,
    }));

    return {
      exam: await hydrateExamDto(db, exam),
      questions,
      attempts,
    };
  });

  route('POST', '/exam-attempts/:attemptId/grade', async ({ db, user, body, params }) => {
    const attempt = await db.prepare('SELECT * FROM class_exam_attempts WHERE id = ?').get(params.attemptId);
    if (!attempt) fail(404, 'ATTEMPT_NOT_FOUND', 'Không tìm thấy lượt làm bài.');
    const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(attempt.exam_id);
    if (!exam) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra.');
    await requireStaffManageClass(db, user, exam.subject_class_id);

    if (!attempt.submitted_at) {
      fail(400, 'ATTEMPT_NOT_SUBMITTED', 'Học viên chưa nộp bài kiểm tra.');
    }

    const qRows = await db.prepare('SELECT * FROM class_exam_questions WHERE exam_id = ?').all(exam.id);
    const qById = new Map(qRows.map((q) => [q.id, q]));
    const itemGrades = { ...safeJson(attempt.item_grades_json, {}) };
    const itemScores = body?.item_scores && typeof body.item_scores === 'object' ? body.item_scores : null;

    let manualScore = Number(attempt.manual_score || 0);
    let autoScore = Number(attempt.auto_score || 0);

    if (itemScores) {
      let newAuto = 0;
      let newManual = 0;
      for (const q of qRows) {
        const current = itemGrades[q.id] || {
          question_id: q.id,
          grading_status: 'GRADED',
          earned_points: 0,
          max_points: Number(q.points || 1),
        };
        const override = itemScores[q.id];
        if (override !== undefined) {
          const val = typeof override === 'object' ? Number(override.score ?? override.earned_points ?? 0) : Number(override);
          if (Number.isNaN(val) || val < 0 || val > Number(q.points || 1)) {
            fail(400, 'INVALID_ITEM_SCORE', `Điểm câu hỏi phải từ 0 đến ${q.points}.`);
          }
          current.earned_points = Math.round(val * 100) / 100;
          current.is_correct = current.earned_points >= Number(q.points || 1);
          current.grading_status = 'GRADED';
          if (typeof override === 'object' && override.feedback !== undefined) {
            current.feedback = String(override.feedback || '').slice(0, 1000);
          }
          itemGrades[q.id] = current;
        }
        const spec = safeJson(q.question_snapshot_json, {});
        if (spec.question_type === 'SHORT_ANSWER') {
          newManual += Number(current.earned_points || 0);
        } else {
          newAuto += Number(current.earned_points || 0);
        }
      }
      autoScore = Math.round(newAuto * 100) / 100;
      manualScore = Math.round(newManual * 100) / 100;
    } else if (body?.manual_score !== undefined) {
      const m = Number(body.manual_score);
      if (Number.isNaN(m) || m < 0) fail(400, 'INVALID_SCORE', 'Điểm tự luận không hợp lệ.');
      const maxManualPool = Math.max(0, Number(attempt.max_score || 0) - autoScore);
      manualScore = Math.min(maxManualPool, Math.round(m * 100) / 100);
    }

    const totalScore = Math.min(Number(attempt.max_score || 0), Math.round((autoScore + manualScore) * 100) / 100);
    const feedback = text(body, 'teacher_feedback', { max: 2000, fallback: attempt.teacher_feedback || '', label: 'nhận xét giảng viên' });
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare(
        `UPDATE class_exam_attempts
         SET item_grades_json = ?, auto_score = ?, manual_score = ?, total_score = ?,
             grading_status = 'GRADED', teacher_feedback = ?, graded_by = ?, graded_at = ?
         WHERE id = ?`
      ).run(JSON.stringify(itemGrades), autoScore, manualScore, totalScore, feedback, user.id, now, attempt.id);

      await syncExamGradebookForStudent(db, exam, attempt.student_id, user.id);
      await pushNotification(
        db,
        attempt.student_id,
        'EXAM_GRADED',
        `Đã chấm điểm: ${exam.title}`,
        `Bạn đạt ${totalScore}/${attempt.max_score} điểm.`,
        '/learn/exams'
      );
    });

    const updated = await db.prepare('SELECT * FROM class_exam_attempts WHERE id = ?').get(attempt.id);
    return {
      ...updated,
      item_grades: safeJson(updated.item_grades_json, {}),
      answers: safeJson(updated.answers_json, {}),
    };
  });

  // =========================================================================
  // 2. BÀI KIỂM TRA HỌC VIÊN (/learn/exams...)
  // =========================================================================

  route('GET', '/learn/exams', async ({ db, user, query }) => {
    const classId = query.get('class_id');
    if (classId) await requireStudentInClass(db, user, classId);

    const enrolledClasses = await db
      .prepare(
        `SELECT sc.id, sc.code, sc.title, sc.course_id, c.title AS course_title
         FROM class_enrollments e
         JOIN subject_classes sc ON sc.id = e.subject_class_id
         LEFT JOIN courses c ON c.id = sc.course_id
         WHERE e.student_id = ? AND e.status = 'ACTIVE' AND sc.status <> 'DRAFT' ${classId ? 'AND sc.id = ?' : ''}`
      )
      .all(...(classId ? [user.id, classId] : [user.id]));

    if (enrolledClasses.length === 0) return { items: [] };
    const clsMap = new Map(enrolledClasses.map((c) => [c.id, c]));
    const placeholders = enrolledClasses.map(() => '?').join(',');
    const exams = await db
      .prepare(
        `SELECT * FROM class_exams
         WHERE subject_class_id IN (${placeholders}) AND status IN ('PUBLISHED','CLOSED')
         ORDER BY COALESCE(close_at, '9999'), created_at DESC`
      )
      .all(...enrolledClasses.map((c) => c.id));

    const nowMs = Date.now();
    const items = await mapAsync(exams, async (ex) => {
      const dto = await hydrateExamDto(db, ex);
      const clsInfo = clsMap.get(ex.subject_class_id);
      const myAttempts = await db
        .prepare(
          `SELECT id, attempt_number, grading_status, auto_score, manual_score, total_score, max_score,
                  teacher_feedback, started_at, submitted_at, graded_at
           FROM class_exam_attempts WHERE exam_id = ? AND student_id = ? ORDER BY attempt_number DESC`
        )
        .all(ex.id, user.id);

      const inProgress = myAttempts.find((a) => !a.submitted_at);
      const submitted = myAttempts.filter((a) => Boolean(a.submitted_at));
      const effectiveScore = computePolicyScore(submitted, ex.scoring_policy);
      const maxScore = submitted[0]?.max_score ?? dto.total_points;
      const pct = effectiveScore !== null && maxScore > 0 ? Math.round((effectiveScore / maxScore) * 1000) / 10 : null;
      const openOk = !ex.open_at || Date.parse(ex.open_at) <= nowMs;
      const closeOk = !ex.close_at || Date.parse(ex.close_at) >= nowMs;
      const attemptsOk = Boolean(inProgress) || myAttempts.length < Number(ex.max_attempts || 1);

      return {
        ...dto,
        class_code: clsInfo?.code || '',
        class_title: clsInfo?.title || '',
        course_title: clsInfo?.course_title || '',
        attempts_used: myAttempts.length,
        in_progress_attempt_id: inProgress?.id || null,
        effective_score: effectiveScore,
        effective_pct: pct,
        passed: pct !== null ? pct >= Number(ex.pass_score_pct ?? 50) : null,
        can_start: ex.status === 'PUBLISHED' && openOk && closeOk && attemptsOk,
        attempts: myAttempts,
      };
    });

    return { items };
  });

  route('POST', '/learn/exams/:examId/start', async ({ db, user, params }) => {
    const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(params.examId);
    if (!exam) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra.');
    const cls = await requireStudentInClass(db, user, exam.subject_class_id);

    if (exam.status !== 'PUBLISHED') {
      fail(400, 'EXAM_NOT_OPEN', 'Bài kiểm tra hiện không mở để làm bài.');
    }
    const nowMs = Date.now();
    if (exam.open_at && Date.parse(exam.open_at) > nowMs) {
      fail(400, 'EXAM_NOT_STARTED_YET', 'Chưa đến thời gian mở bài kiểm tra.');
    }
    if (exam.close_at && Date.parse(exam.close_at) < nowMs) {
      fail(400, 'EXAM_WINDOW_CLOSED', 'Đã hết thời gian mở bài kiểm tra.');
    }

    const qRows = await db
      .prepare('SELECT * FROM class_exam_questions WHERE exam_id = ? ORDER BY sort_order, id')
      .all(exam.id);
    if (qRows.length === 0) {
      fail(400, 'EXAM_EMPTY', 'Bài kiểm tra chưa có câu hỏi.');
    }

    const existingAttempts = await db
      .prepare('SELECT * FROM class_exam_attempts WHERE exam_id = ? AND student_id = ? ORDER BY attempt_number ASC')
      .all(exam.id, user.id);

    let inProgress = existingAttempts.find((a) => a.grading_status === 'IN_PROGRESS' && !a.submitted_at);
    if (inProgress) {
      if (checkAttemptWindowExpired(exam, inProgress)) {
        await finalizeExamAttempt(db, exam, inProgress);
        inProgress = null;
      } else {
        return {
          exam: await hydrateExamDto(db, exam),
          attempt: studentAttemptDto(inProgress, exam, qRows, false, jwtSecret),
        };
      }
    }

    const currentCount = (await db
      .prepare('SELECT COUNT(*) n FROM class_exam_attempts WHERE exam_id = ? AND student_id = ?')
      .get(exam.id, user.id)).n;
    if (currentCount >= Number(exam.max_attempts || 1)) {
      fail(409, 'MAX_ATTEMPTS_REACHED', `Bạn đã dùng hết ${exam.max_attempts} lượt làm bài kiểm tra này.`);
    }

    let orderedIds;
    const isPool = Number(exam.is_randomized_pool || 0) === 1
      && Number(exam.questions_per_attempt || 0) > 0
      && Number(exam.questions_per_attempt) < qRows.length;
    if (isPool) {
      const priorRows = await db
        .prepare('SELECT question_order_json FROM class_exam_attempts WHERE exam_id = ?')
        .all(exam.id);
      const existingSets = priorRows
        .map((r) => new Set(safeJson(r.question_order_json, [])))
        .filter((s) => s.size > 0);
      const picked = sampleAntiCollisionSubset(
        qRows.map((q) => q.id),
        Number(exam.questions_per_attempt),
        existingSets,
        Number(exam.max_question_overlap ?? 0.5),
        `${exam.id}_${user.id}_${currentCount + 1}`
      );
      orderedIds = exam.shuffle_questions ? shuffleArray(picked.ids) : picked.ids;
    } else {
      orderedIds = exam.shuffle_questions ? shuffleArray(qRows.map((q) => q.id)) : qRows.map((q) => q.id);
    }

    const rowById = new Map(qRows.map((q) => [q.id, q]));
    const pickedRows = orderedIds.map((id) => rowById.get(id)).filter(Boolean);
    const maxScore = Math.round(pickedRows.reduce((sum, q) => sum + Number(q.points || 1), 0) * 100) / 100;
    const attemptId = `att_${crypto.randomBytes(5).toString('hex')}`;
    const optionShuffles = {};
    if (Number(exam.shuffle_options ?? 1) === 1) {
      for (const qRow of pickedRows) {
        const spec = safeJson(qRow.question_snapshot_json, {});
        if (['SINGLE_CHOICE', 'MULTIPLE_CHOICE'].includes(spec.question_type) && Array.isArray(spec.options) && spec.options.length > 1) {
          optionShuffles[qRow.id] = seededShuffle(spec.options.map((o) => o.id), `${attemptId}_${qRow.id}`);
        }
      }
    }
    const verKey = getClassContentVersionKey(cls);
    const now = nowIso();

    await db.prepare(
      `INSERT INTO class_exam_attempts
         (id, exam_id, subject_class_id, student_id, content_version_key, attempt_number,
          question_order_json, option_shuffles_json, answers_json, item_grades_json, auto_score, manual_score,
          total_score, max_score, grading_status, started_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', '{}', 0, 0, 0, ?, 'IN_PROGRESS', ?)`
    ).run(attemptId, exam.id, cls.id, user.id, verKey, currentCount + 1, JSON.stringify(orderedIds), JSON.stringify(optionShuffles), maxScore, now);

    const created = await db.prepare('SELECT * FROM class_exam_attempts WHERE id = ?').get(attemptId);
    return [
      201,
      {
        exam: await hydrateExamDto(db, exam),
        attempt: studentAttemptDto(created, exam, qRows, false, jwtSecret),
      },
    ];
  });

  route('GET', '/learn/exam-attempts/:attemptId', async ({ db, user, params }) => {
    let attempt = await db.prepare('SELECT * FROM class_exam_attempts WHERE id = ?').get(params.attemptId);
    if (!attempt) fail(404, 'ATTEMPT_NOT_FOUND', 'Không tìm thấy lượt làm bài.');
    if (attempt.student_id !== user.id) fail(403, 'ATTEMPT_FORBIDDEN', 'Bạn không có quyền truy cập lượt làm bài này.');
    const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(attempt.exam_id);
    if (!exam) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra.');
    await requireStudentInClass(db, user, exam.subject_class_id);

    if (!attempt.submitted_at && attempt.grading_status === 'IN_PROGRESS' && checkAttemptWindowExpired(exam, attempt)) {
      attempt = await tx(db, async () => await finalizeExamAttempt(db, exam, attempt));
    }
    const qRows = await db
      .prepare('SELECT * FROM class_exam_questions WHERE exam_id = ? ORDER BY sort_order, id')
      .all(exam.id);
    const reveal = Boolean(attempt.submitted_at) && (attempt.grading_status !== 'PENDING_MANUAL' || exam.status === 'CLOSED');
    return {
      exam: await hydrateExamDto(db, exam),
      attempt: studentAttemptDto(attempt, exam, qRows, reveal, jwtSecret),
    };
  });

  route('PUT', '/learn/exam-attempts/:attemptId/save', async ({ db, user, body, params }) => {
    const attempt = await db.prepare('SELECT * FROM class_exam_attempts WHERE id = ?').get(params.attemptId);
    if (!attempt) fail(404, 'ATTEMPT_NOT_FOUND', 'Không tìm thấy lượt làm bài.');
    if (attempt.student_id !== user.id) fail(403, 'ATTEMPT_FORBIDDEN', 'Bạn không có quyền truy cập lượt làm bài này.');
    if (attempt.submitted_at || attempt.grading_status !== 'IN_PROGRESS') {
      fail(409, 'ATTEMPT_ALREADY_SUBMITTED', 'Lượt làm bài đã được nộp.');
    }

    const incoming = body?.answers && typeof body.answers === 'object' ? body.answers : {};
    const merged = { ...safeJson(attempt.answers_json, {}), ...incoming };
    await db.prepare('UPDATE class_exam_attempts SET answers_json = ? WHERE id = ?').run(JSON.stringify(merged), attempt.id);
    return { attempt_id: attempt.id, saved_at: nowIso(), answers_count: Object.keys(merged).length };
  });

  route('POST', '/learn/exam-attempts/:attemptId/submit', async ({ db, user, body, params }) => {
    const attempt = await db.prepare('SELECT * FROM class_exam_attempts WHERE id = ?').get(params.attemptId);
    if (!attempt) fail(404, 'ATTEMPT_NOT_FOUND', 'Không tìm thấy lượt làm bài.');
    if (attempt.student_id !== user.id) fail(403, 'ATTEMPT_FORBIDDEN', 'Bạn không có quyền nộp lượt làm bài này.');

    const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(attempt.exam_id);
    if (!exam) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra.');
    await requireStudentInClass(db, user, exam.subject_class_id);

    const qRows = await db
      .prepare('SELECT * FROM class_exam_questions WHERE exam_id = ? ORDER BY sort_order, id')
      .all(exam.id);

    if (attempt.submitted_at && attempt.grading_status !== 'IN_PROGRESS') {
      const reveal = attempt.grading_status !== 'PENDING_MANUAL' || exam.status === 'CLOSED';
      return { exam: await hydrateExamDto(db, exam), attempt: studentAttemptDto(attempt, exam, qRows, reveal, jwtSecret) };
    }

    const finalAttempt = await tx(db, async () => await finalizeExamAttempt(db, exam, attempt, body?.answers || null));
    const reveal = finalAttempt.grading_status !== 'PENDING_MANUAL' || exam.status === 'CLOSED';
    return {
      exam: await hydrateExamDto(db, exam),
      attempt: studentAttemptDto(finalAttempt, exam, qRows, reveal, jwtSecret),
    };
  });

  // =========================================================================
  // 3. BÀI TẬP GIAO THEO LỚP (STAFF / INSTRUCTOR)
  // =========================================================================

  route('GET', '/classes/:id/assignments', async ({ db, user, params }) => {
    const { cls } = await requireStaffViewClass(db, user, params.id);
    const rows = await db
      .prepare('SELECT * FROM class_assignments WHERE subject_class_id = ? ORDER BY COALESCE(due_at, \'9999\'), created_at DESC')
      .all(cls.id);
    return { items: await mapAsync(rows, async (r) => await hydrateAssignmentDto(db, r)) };
  });

  route('POST', '/classes/:id/assignments', async ({ db, user, body, params }) => {
    const { cls } = await requireStaffManageClass(db, user, params.id);
    if (cls.status === 'DRAFT') {
      fail(409, 'CLASS_IS_DRAFT', 'Lớp môn học đang ở trạng thái Nháp. Vui lòng chuyển sang trạng thái Đang học để giao bài tập.');
    }
    if (!cls.course_id) fail(400, 'CLASS_NO_COURSE', 'Lớp môn học chưa liên kết môn học.');

    let bankItem = null;
    const bankItemId = text(body, 'assignment_bank_item_id', { max: 80, label: 'bài tập ngân hàng' }) || null;
    if (bankItemId) {
      bankItem = await db
        .prepare('SELECT * FROM assignment_bank_items WHERE id = ? AND deleted_at IS NULL')
        .get(bankItemId);
      if (!bankItem) fail(404, 'BANK_ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập mẫu trong Ngân hàng.');
      if (bankItem.course_id !== cls.course_id) {
        fail(400, 'BANK_ASSIGNMENT_WRONG_COURSE', 'Bài tập ngân hàng không thuộc môn học của lớp này.');
      }
      if ((bankItem.bank_scope || 'TEACHING_BANK') === 'EXAM_BANK') {
        const abAsset = bankItem.asset_id ? await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ?').get(bankItem.asset_id) : null;
        const crs = await db.prepare('SELECT department_id FROM courses WHERE id = ?').get(cls.course_id);
        await assertOfficialExamAssetIfRequired(db, {
          bankScope: 'EXAM_BANK',
          assetKind: 'ASSIGNMENT',
          workflowStatus: abAsset?.workflow_status || bankItem.workflow_status || 'DRAFT',
          departmentId: crs?.department_id || null,
          label: `Bài tập đánh giá "${bankItem.title}"`,
        });
      }
    }

    const title = body?.title !== undefined
      ? text(body, 'title', { required: true, max: 200, label: 'tiêu đề bài tập' })
      : bankItem?.title || fail(400, 'TITLE_REQUIRED', 'Vui lòng nhập tiêu đề bài tập.');
    const attachments = sanitizeAttachmentArray(
      Array.isArray(body?.attachments)
        ? body.attachments
        : bankItem ? safeJson(bankItem.attachments_json, []) : []
    );
    const questionItemCount = attachments.filter(
      (x) => x && typeof x === 'object' && (x.kind === 'BANK_QUESTION' || x.kind === 'INLINE_QUESTION')
    ).length;

    let instructions = body?.instructions !== undefined
      ? text(body, 'instructions', { max: 8000, label: 'hướng dẫn làm bài' })
      : bankItem?.instructions || '';
    if (!instructions && questionItemCount > 0) {
      instructions = `Hoàn thành ${questionItemCount} câu hỏi thực hành trực tiếp bên dưới và bấm Nộp bài để xem kết quả.`;
    }
    if (!instructions) fail(400, 'INSTRUCTIONS_REQUIRED', 'Vui lòng nhập hướng dẫn làm bài tập.');

    const submissionType = body?.submission_type !== undefined
      ? oneOf(body, 'submission_type', ALLOWED_SUBMISSION_TYPES, { label: 'hình thức nộp' })
      : bankItem?.submission_type || 'MIXED';
    const maxScore = body?.max_score !== undefined ? Number(body.max_score) : Number(bankItem?.max_score ?? 10);
    if (Number.isNaN(maxScore) || maxScore <= 0 || maxScore > 1000) {
      fail(400, 'INVALID_MAX_SCORE', 'Thang điểm tối đa không hợp lệ.');
    }
    const maxAttempts = body?.max_attempts !== undefined
      ? intField(body, 'max_attempts', { min: 1, max: 20, label: 'số lần nộp tối đa' })
      : Number(bankItem?.max_attempts ?? 3);
    const allowResubmit = body?.allow_resubmit !== undefined
      ? (body.allow_resubmit ? 1 : 0)
      : bankItem ? Number(bankItem.allow_resubmit) : 1;
    const openAt = body?.open_at !== undefined
      ? isoDateTimeField(body, 'open_at', { label: 'thời gian bắt đầu làm bài' })
      : null;
    const dueAt = body?.due_at !== undefined
      ? isoDateTimeField(body, 'due_at', { label: 'hạn nộp' })
      : (bankItem?.due_at || null);
    if (openAt && dueAt && !Number.isNaN(Date.parse(openAt)) && !Number.isNaN(Date.parse(dueAt)) && Date.parse(dueAt) <= Date.parse(openAt)) {
      fail(422, 'INVALID_SCHEDULE', 'Hạn nộp bài phải sau thời gian bắt đầu làm bài.');
    }
    const status = oneOf(body, 'status', ['DRAFT', 'PUBLISHED', 'CLOSED'], { fallback: 'PUBLISHED', label: 'trạng thái' });
    const rubric = body?.rubric !== undefined
      ? normalizeRubricArray(body.rubric)
      : bankItem ? normalizeRubricArray(safeJson(bankItem.rubric_json, [])) : [];

    const scopeLinks = await validateScopeLinks(db, cls.course_id, 'LESSON', {
      lesson_id: body?.lesson_id ?? bankItem?.lesson_id,
      chapter_id: body?.chapter_id ?? bankItem?.chapter_id,
      topic_id: body?.topic_id ?? bankItem?.topic_id,
    });

    const id = `ca_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await db.prepare(
      `INSERT INTO class_assignments
         (id, subject_class_id, course_id, assignment_bank_item_id, topic_id, chapter_id, lesson_id,
          title, instructions, submission_type, max_score, max_attempts, allow_resubmit, open_at, due_at,
          rubric_json, attachments_json, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      cls.id,
      cls.course_id,
      bankItem?.id || null,
      scopeLinks.topic_id,
      scopeLinks.chapter_id,
      scopeLinks.lesson_id,
      title,
      instructions,
      submissionType,
      maxScore,
      maxAttempts,
      allowResubmit,
      openAt,
      dueAt,
      JSON.stringify(rubric),
      JSON.stringify(attachments),
      status,
      user.id,
      now,
      now
    );

    const isOpenNow = Boolean(openAt) && !Number.isNaN(Date.parse(openAt)) && Date.parse(openAt) <= Date.now();
    if (status === 'PUBLISHED' && isOpenNow) {
      const students = await db
        .prepare("SELECT student_id FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'")
        .all(cls.id);
      for (const s of students) {
        await pushNotification(db, s.student_id, 'NEW_ASSIGNMENT', `Bài tập mới: ${title}`, `Lớp ${cls.code} vừa giao bài tập "${title}".`, '/learn/assignments');
      }
    }

    const created = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(id);
    if (Array.isArray(body?.outcome_ids) && body.outcome_ids.length > 0 && cls.course_id) {
      await syncSourceOutcomeLinks(db, {
        courseId: cls.course_id,
        sourceType: 'CLASS_ASSIGNMENT',
        sourceId: id,
        outcomeIds: body.outcome_ids,
        actorId: user.id,
      });
    }
    return [201, await hydrateAssignmentDto(db, created)];
  });

  route('PATCH', '/assignments/:assignmentId', async ({ db, user, body, params }) => {
    const a = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(params.assignmentId);
    if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
    const { cls } = await requireStaffManageClass(db, user, a.subject_class_id);
    if (cls.status === 'DRAFT' && body?.status === 'PUBLISHED') {
      fail(409, 'CLASS_IS_DRAFT', 'Lớp môn học đang ở trạng thái Nháp. Vui lòng chuyển sang trạng thái Đang học để mở giao bài tập.');
    }

    const title = body?.title !== undefined ? text(body, 'title', { required: true, max: 200 }) : a.title;
    const instructions = body?.instructions !== undefined ? text(body, 'instructions', { required: true, max: 8000 }) : a.instructions;
    const submissionType = body?.submission_type !== undefined
      ? oneOf(body, 'submission_type', ALLOWED_SUBMISSION_TYPES)
      : a.submission_type;
    const maxScore = body?.max_score !== undefined ? Number(body.max_score) : Number(a.max_score || 10);
    if (Number.isNaN(maxScore) || maxScore <= 0 || maxScore > 1000) fail(400, 'INVALID_MAX_SCORE', 'Thang điểm không hợp lệ.');
    const maxAttempts = body?.max_attempts !== undefined ? intField(body, 'max_attempts', { min: 1, max: 20 }) : a.max_attempts;
    const allowResubmit = body?.allow_resubmit !== undefined ? (body.allow_resubmit ? 1 : 0) : a.allow_resubmit;
    const openAt = body?.open_at !== undefined ? isoDateTimeField(body, 'open_at', { label: 'thời gian bắt đầu làm bài' }) : (a.open_at || null);
    const dueAt = body?.due_at !== undefined ? isoDateTimeField(body, 'due_at', { label: 'hạn nộp' }) : a.due_at;
    if (openAt && dueAt && !Number.isNaN(Date.parse(openAt)) && !Number.isNaN(Date.parse(dueAt)) && Date.parse(dueAt) <= Date.parse(openAt)) {
      fail(422, 'INVALID_SCHEDULE', 'Hạn nộp bài phải sau thời gian bắt đầu làm bài.');
    }
    const status = body?.status !== undefined ? oneOf(body, 'status', ['DRAFT', 'PUBLISHED', 'CLOSED']) : a.status;
    const rubric = body?.rubric !== undefined ? normalizeRubricArray(body.rubric) : safeJson(a.rubric_json, []);
    const attachments = sanitizeAttachmentArray(Array.isArray(body?.attachments) ? body.attachments : safeJson(a.attachments_json, []));

    await db.prepare(
      `UPDATE class_assignments
       SET title = ?, instructions = ?, submission_type = ?, max_score = ?, max_attempts = ?,
           allow_resubmit = ?, open_at = ?, due_at = ?, rubric_json = ?, attachments_json = ?, status = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      title,
      instructions,
      submissionType,
      maxScore,
      maxAttempts,
      allowResubmit,
      openAt,
      dueAt,
      JSON.stringify(rubric),
      JSON.stringify(attachments),
      status,
      nowIso(),
      a.id
    );
    if ('outcome_ids' in (body || {}) && cls.course_id) {
      await syncSourceOutcomeLinks(db, {
        courseId: cls.course_id,
        sourceType: 'CLASS_ASSIGNMENT',
        sourceId: a.id,
        outcomeIds: Array.isArray(body.outcome_ids) ? body.outcome_ids : [],
        actorId: user.id,
      });
    }

    return await hydrateAssignmentDto(db, await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(a.id));
  });

  route('DELETE', '/assignments/:assignmentId', async ({ db, user, params }) => {
    const a = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(params.assignmentId);
    if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
    await requireStaffManageClass(db, user, a.subject_class_id);

    await tx(db, async () => {
      await db.prepare("DELETE FROM class_gradebook_entries WHERE subject_class_id = ? AND source_type = 'ASSIGNMENT' AND source_id = ?").run(
        a.subject_class_id,
        a.id
      );
      await db.prepare('DELETE FROM class_assignments WHERE id = ?').run(a.id);
    });
    return { deleted: true, id: a.id };
  });

  route('GET', '/assignments/:assignmentId/submissions', async ({ db, user, params }) => {
    const a = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(params.assignmentId);
    if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
    await requireStaffViewClass(db, user, a.subject_class_id);

    const roster = (await db
      .prepare(
        `SELECT e.student_id, u.code AS student_code, u.full_name AS student_name, u.email AS student_email
         FROM class_enrollments e JOIN users u ON u.id = e.student_id
         WHERE e.subject_class_id = ? AND e.status = 'ACTIVE'`
      )
      .all(a.subject_class_id))
      .sort((x, y) => compareVietnameseName(x.student_name, y.student_name));

    const allSubs = await db
      .prepare(
        `SELECT s.*, u.code AS student_code, u.full_name AS student_name
         FROM class_assignment_submissions s
         JOIN users u ON u.id = s.student_id
         WHERE s.class_assignment_id = ?
         ORDER BY s.attempt_number DESC, s.updated_at DESC`
      )
      .all(a.id);

    const latestByStudent = new Map();
    for (const s of allSubs) {
      if (!latestByStudent.has(s.student_id)) {
        latestByStudent.set(s.student_id, hydrateAssignmentSubmissionDto(s, { revealAnswers: true }));
      }
    }

    const rosterStatus = roster.map((st) => {
      const latest = latestByStudent.get(st.student_id) || null;
      return {
        ...st,
        latest_status: latest?.status || 'NOT_SUBMITTED',
        latest_submission: latest,
        submissions_count: allSubs.filter((x) => x.student_id === st.student_id && x.status !== 'DRAFT').length,
      };
    });

    return {
      assignment: await hydrateAssignmentDto(db, a),
      submissions: allSubs.map((s) => hydrateAssignmentSubmissionDto(s, { revealAnswers: true })),
      roster_status: rosterStatus,
    };
  });

  route('POST', '/assignment-submissions/:subId/grade', async ({ db, user, body, params }) => {
    const sub = await db.prepare('SELECT * FROM class_assignment_submissions WHERE id = ?').get(params.subId);
    if (!sub) fail(404, 'SUBMISSION_NOT_FOUND', 'Không tìm thấy bài nộp.');
    const a = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(sub.class_assignment_id);
    if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
    await requireStaffManageClass(db, user, a.subject_class_id);

    if (sub.status === 'DRAFT') {
      fail(400, 'SUBMISSION_IS_DRAFT', 'Học viên chưa nộp chính thức bài làm này.');
    }

    const targetStatus = oneOf(body, 'status', ['GRADED', 'RETURNED'], { fallback: 'GRADED', label: 'trạng thái chấm' });
    const maxScore = Number(a.max_score || 10);
    const rubricScores = body?.rubric_scores !== undefined
      ? normalizeRubricScores(body.rubric_scores)
      : safeJson(sub.rubric_scores_json, []);
    let score = sub.score;

    if (targetStatus === 'GRADED') {
      const rawScore = body?.score !== undefined && body.score !== null
        ? Number(body.score)
        : rubricScores.length > 0
          ? rubricScores.reduce((sum, r) => sum + Number(r.points || 0), 0)
          : NaN;
      if (Number.isNaN(rawScore)) {
        fail(400, 'SCORE_REQUIRED', 'Vui lòng nhập điểm số cho bài tập.');
      }
      score = rawScore;
      if (score < 0 || score > maxScore) {
        fail(400, 'INVALID_SCORE', `Điểm phải nằm trong khoảng 0 - ${maxScore}.`);
      }
      score = Math.round(score * 100) / 100;
    }

    const feedback = text(body, 'teacher_feedback', { max: 4000, fallback: sub.teacher_feedback || '', label: 'nhận xét giảng viên' });
    const now = nowIso();

    const clsObj = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(a.subject_class_id);
    const existingItemGrades = safeJson(sub.item_grades_json, []);
    let updatedItemGrades = Array.isArray(existingItemGrades) ? existingItemGrades.map((g) => ({ ...g })) : [];
    if (body?.item_grades && typeof body.item_grades === 'object') {
      const overrideMap = Array.isArray(body.item_grades)
        ? new Map(body.item_grades.map((it) => [it?.question_id, it]))
        : new Map(Object.entries(body.item_grades));
      updatedItemGrades = updatedItemGrades.map((g) => {
        const ov = overrideMap.get(g.question_id);
        if (!ov) return g;
        const maxPts = Number(g.max_points || 1);
        const earned = ov.earned_points !== undefined
          ? Math.max(0, Math.min(maxPts, Number(ov.earned_points) || 0))
          : Number(g.earned_points || 0);
        return {
          ...g,
          grading_status: 'GRADED',
          earned_points: earned,
          is_correct: ov.is_correct !== undefined ? Boolean(ov.is_correct) : earned >= maxPts * 0.999,
          feedback: ov.feedback !== undefined ? String(ov.feedback).slice(0, 1000) : g.feedback,
        };
      });
    } else if (targetStatus === 'GRADED' && score !== null) {
      const pendingManualItems = updatedItemGrades.filter((g) => g.grading_status === 'PENDING_REVIEW');
      if (pendingManualItems.length === 1 && updatedItemGrades.length === 1) {
        const g = pendingManualItems[0];
        const ratio = maxScore > 0 ? score / maxScore : 0;
        const earned = Math.round(Number(g.max_points || 1) * ratio * 100) / 100;
        g.grading_status = 'GRADED';
        g.earned_points = earned;
        g.is_correct = ratio >= 0.5;
      } else if (pendingManualItems.length === 1) {
        const g = pendingManualItems[0];
        const otherSum = updatedItemGrades
          .filter((x) => x !== g)
          .reduce((s, x) => s + Number(x.earned_points || 0), 0);
        const qTotalMax = updatedItemGrades.reduce((s, x) => s + Number(x.max_points || 1), 0);
        const targetTotalQ = maxScore > 0 && qTotalMax > 0 ? (score / maxScore) * qTotalMax : score;
        const earned = Math.max(0, Math.min(Number(g.max_points || 1), Math.round((targetTotalQ - otherSum) * 100) / 100));
        g.grading_status = 'GRADED';
        g.earned_points = earned;
        g.is_correct = earned >= Number(g.max_points || 1) * 0.5;
      }
    }

    await tx(db, async () => {
      await db.prepare(
        `UPDATE class_assignment_submissions
         SET score = ?, status = ?, item_grades_json = ?, rubric_scores_json = ?, teacher_feedback = ?, graded_by = ?, graded_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(score, targetStatus, JSON.stringify(updatedItemGrades), JSON.stringify(rubricScores), feedback, user.id, now, now, sub.id);

      if (targetStatus === 'GRADED' && score !== null) {
        await syncGradebookEntry(db, {
          classId: a.subject_class_id,
          studentId: sub.student_id,
          sourceType: 'ASSIGNMENT',
          sourceId: a.id,
          title: a.title,
          score,
          maxScore,
          gradedBy: user.id,
        });
        await pushNotification(
          db,
          sub.student_id,
          'ASSIGNMENT_GRADED',
          `Đã chấm bài tập: ${a.title}`,
          `Điểm của bạn: ${score}/${maxScore}.`,
          '/learn/assignments'
        );
      } else if (targetStatus === 'RETURNED') {
        await pushNotification(
          db,
          sub.student_id,
          'ASSIGNMENT_RETURNED',
          `Cần hoàn thiện lại bài tập: ${a.title}`,
          feedback || 'Giảng viên yêu cầu chỉnh sửa và nộp lại bài tập.',
          '/learn/assignments'
        );
      }
    });

    const updated = await db.prepare('SELECT * FROM class_assignment_submissions WHERE id = ?').get(sub.id);
    return hydrateAssignmentSubmissionDto(updated, { revealAnswers: true });
  });

  // =========================================================================
  // 4. BÀI TẬP HỌC VIÊN (/learn/assignments...)
  // =========================================================================

  route('GET', '/learn/assignments', async ({ db, user, query }) => {
    const classId = query.get('class_id');
    if (classId) await requireStudentInClass(db, user, classId);

    const enrolledClasses = await db
      .prepare(
        `SELECT sc.id, sc.code, sc.title, sc.course_id, c.title AS course_title
         FROM class_enrollments e
         JOIN subject_classes sc ON sc.id = e.subject_class_id
         LEFT JOIN courses c ON c.id = sc.course_id
         WHERE e.student_id = ? AND e.status = 'ACTIVE' AND sc.status <> 'DRAFT' ${classId ? 'AND sc.id = ?' : ''}`
      )
      .all(...(classId ? [user.id, classId] : [user.id]));

    if (enrolledClasses.length === 0) return { items: [] };
    const clsMap = new Map(enrolledClasses.map((c) => [c.id, c]));
    const placeholders = enrolledClasses.map(() => '?').join(',');
    const rows = await db
      .prepare(
        `SELECT * FROM class_assignments
         WHERE subject_class_id IN (${placeholders}) AND status IN ('PUBLISHED','CLOSED')
         ORDER BY COALESCE(due_at, '9999'), created_at DESC`
      )
      .all(...enrolledClasses.map((c) => c.id));

    const nowMs = Date.now();
    const visibleRows = rows.filter(
      (a) => Boolean(a.open_at) && !Number.isNaN(Date.parse(a.open_at)) && Date.parse(a.open_at) <= nowMs
    );
    const items = await mapAsync(visibleRows, async (a) => {
      const dto = await hydrateAssignmentDto(db, a);
      const qSpecs = await resolveAssignmentQuestionSpecs(db, dto.attachments);
      const studentQuestions = qSpecs
        .map((q) => hydrateQuestionMedia(stripQuestionForStudent({ ...q.spec, id: q.id }, { revealAnswer: false, revealExplanation: false }), jwtSecret, user.id))
        .filter(Boolean);
      const safeAttachments = Array.isArray(dto.attachments)
        ? dto.attachments.map(stripQuestionKeysFromAttachment)
        : [];
      const clsInfo = clsMap.get(a.subject_class_id);
      const subs = (await db
        .prepare(
          `SELECT * FROM class_assignment_submissions
           WHERE class_assignment_id = ? AND student_id = ?
           ORDER BY attempt_number DESC`
        )
        .all(a.id, user.id))
        .map((s) => hydrateAssignmentSubmissionDto(s, { revealAnswers: s.status === 'GRADED' }));

      const latest = subs[0] || null;
      const submittedCount = subs.filter((s) => s.status !== 'DRAFT').length;
      const hasDraft = latest?.status === 'DRAFT';
      const canNewAttempt =
        submittedCount === 0 ||
        (Boolean(a.allow_resubmit) && submittedCount < Number(a.max_attempts || 3));
      const canSubmit = a.status === 'PUBLISHED' && (hasDraft || canNewAttempt);
      const isOverdue = Boolean(a.due_at && Date.parse(a.due_at) < nowMs && (!latest || latest.status === 'DRAFT'));

      return {
        ...dto,
        attachments: safeAttachments,
        questions: studentQuestions,
        class_code: clsInfo?.code || '',
        class_title: clsInfo?.title || '',
        course_title: clsInfo?.course_title || '',
        latest_submission: latest,
        submissions: subs,
        submitted_count: submittedCount,
        can_submit: canSubmit,
        is_overdue: isOverdue,
      };
    });

    return { items };
  });

  async function upsertStudentAssignmentSubmission(db, user, a, cls, body, targetState) {
    if (a.status !== 'PUBLISHED') {
      fail(400, 'ASSIGNMENT_NOT_OPEN', 'Bài tập hiện không còn mở để nộp bài.');
    }
    if (!a.open_at || Number.isNaN(Date.parse(a.open_at))) {
      fail(409, 'ASSIGNMENT_SCHEDULE_NOT_SET', 'Bài tập chưa được cấu hình ngày mở làm bài.');
    }
    if (Date.parse(a.open_at) > Date.now()) {
      fail(409, 'ASSIGNMENT_NOT_OPEN_YET', 'Bài tập chưa đến thời gian bắt đầu làm bài.');
    }

    const submissionText = text(body, 'submission_text', { max: 20000, label: 'nội dung bài làm' });
    const rawSubLink = text(body, 'submission_link', { max: 1000, label: 'liên kết bài làm' });
    const subLinkCheck = sanitizeExternalHttpUrl(rawSubLink);
    if (!subLinkCheck.ok) {
      fail(422, 'INVALID_SUBMISSION_LINK', subLinkCheck.message, { field: 'submission_link' });
    }
    const submissionLink = subLinkCheck.url;
    const attachments = sanitizeAttachmentArray(Array.isArray(body?.attachments) ? body.attachments : []);
    const answers = sanitizeAssignmentAnswers(body?.answers);
    const hasQuestionAnswers = Object.values(answers).some(hasQuestionAnswerValue);
    const rawAssignAttachments = safeJson(a.attachments_json, []);
    const qSpecs = await resolveAssignmentQuestionSpecs(db, rawAssignAttachments);

    if (targetState === 'SUBMITTED') {
      if (!submissionText && !submissionLink && attachments.length === 0 && !hasQuestionAnswers) {
        fail(400, 'SUBMISSION_EMPTY', 'Vui lòng nhập nội dung, trả lời câu hỏi, gắn link hoặc đính kèm tệp trước khi nộp bài.');
      }
      if (a.submission_type === 'LINK' && !submissionLink) {
        fail(400, 'SUBMISSION_LINK_REQUIRED', 'Bài tập này yêu cầu nộp qua đường dẫn (Link).');
      }
      if (a.submission_type === 'TEXT' && !submissionText && !hasQuestionAnswers) {
        fail(400, 'SUBMISSION_TEXT_REQUIRED', 'Bài tập này yêu cầu nhập câu trả lời trực tiếp.');
      }
      if (a.submission_type === 'ONLINE_DIRECT') {
        if (qSpecs.length > 0 && !hasQuestionAnswers && !submissionText) {
          fail(400, 'SUBMISSION_ANSWERS_REQUIRED', 'Vui lòng làm ít nhất 1 câu hỏi hoặc nhập phần bài làm trước khi nộp.');
        }
        if (qSpecs.length === 0 && !submissionText) {
          fail(400, 'SUBMISSION_TEXT_REQUIRED', 'Bài tập trực tiếp yêu cầu nhập nội dung bài làm trước khi nộp.');
        }
      }
    }

    const existing = await db
      .prepare(
        `SELECT * FROM class_assignment_submissions
         WHERE class_assignment_id = ? AND student_id = ?
         ORDER BY attempt_number DESC`
      )
      .all(a.id, user.id);

    const latest = existing[0] || null;
    const submittedCount = existing.filter((s) => s.status !== 'DRAFT').length;
    const verKey = getClassContentVersionKey(cls);
    const now = nowIso();

    let finalStatus = targetState;
    let itemGrades = [];
    let autoScore = null;
    let finalScore = null;
    let gradedAt = null;
    let teacherFeedback = '';

    if (targetState === 'SUBMITTED' && qSpecs.length > 0) {
      let rawEarned = 0;
      let rawMax = 0;
      let hasManualQuestion = false;
      itemGrades = qSpecs.map((q) => {
        const resp = answers[q.id] ?? (q.bank_question_id ? answers[q.bank_question_id] : undefined) ?? {};
        const graded = gradeQuestionResponse({ ...q.spec, id: q.id }, resp);
        const pts = Number(q.spec.points || 1);
        rawMax += pts;
        if (graded.grading_status === 'PENDING_REVIEW') {
          hasManualQuestion = true;
        } else {
          rawEarned += Number(graded.earned_points || 0);
        }
        return {
          question_id: q.id,
          prompt: q.spec.prompt,
          question_type: q.spec.question_type,
          grading_status: graded.grading_status,
          is_correct: Boolean(graded.is_correct),
          earned_points: Number(graded.earned_points || 0),
          max_points: pts,
          feedback: graded.feedback,
          student_response: graded.normalized_response,
          correct_answer: publicCorrectAnswer(q.spec),
          explanation: q.spec.explanation || '',
        };
      });

      const assignMax = Number(a.max_score || 10);
      autoScore =
        rawMax > 0
          ? Math.abs(rawMax - assignMax) > 0.001
            ? Math.min(assignMax, Math.round((rawEarned / rawMax) * assignMax * 100) / 100)
            : Math.min(assignMax, Math.round(rawEarned * 100) / 100)
          : 0;

      const shouldAutoFinalize =
        !hasManualQuestion &&
        (a.submission_type === 'ONLINE_DIRECT' || (!submissionLink && attachments.length === 0));
      if (shouldAutoFinalize) {
        finalStatus = 'GRADED';
        finalScore = autoScore;
        gradedAt = now;
        teacherFeedback = 'Hệ thống tự động chấm điểm và hiển thị kết quả ngay sau khi nộp bài.';
      }
    }

    const notifySubmittedOrSyncGradebook = async (savedSubId) => {
      if (finalStatus === 'GRADED' && finalScore !== null) {
        await syncGradebookEntry(db, {
          classId: cls.id,
          studentId: user.id,
          sourceType: 'ASSIGNMENT',
          sourceId: a.id,
          title: a.title,
          score: finalScore,
          maxScore: Number(a.max_score || 10),
          gradedBy: null,
        });
      }
      if (targetState === 'SUBMITTED') {
        const teachers = await db
          .prepare("SELECT user_id FROM teaching_staff_assignments WHERE subject_class_id = ? AND is_active = 1 AND staff_role IN ('PRIMARY_INSTRUCTOR','CO_INSTRUCTOR')")
          .all(cls.id);
        for (const t of teachers) {
          await pushNotification(
            db,
            t.user_id,
            'ASSIGNMENT_SUBMITTED',
            `Học viên nộp bài: ${a.title}`,
            finalStatus === 'GRADED'
              ? `${user.full_name} vừa làm bài trực tuyến trong lớp ${cls.code} (Hệ thống tự động chấm ${finalScore}/${a.max_score}).`
              : `${user.full_name} vừa nộp bài tập trong lớp ${cls.code}.`,
            `/classes/${cls.id}`
          );
        }
      }
    };

    if (latest && latest.status === 'DRAFT') {
      await db.prepare(
        `UPDATE class_assignment_submissions
         SET submission_text = ?, submission_link = ?, attachments_json = ?,
             answers_json = ?, item_grades_json = ?, auto_score = ?,
             score = ?, teacher_feedback = COALESCE(NULLIF(?, ''), teacher_feedback),
             status = ?, submitted_at = ?, graded_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        submissionText,
        submissionLink,
        JSON.stringify(attachments),
        JSON.stringify(answers),
        JSON.stringify(itemGrades),
        autoScore,
        finalScore,
        teacherFeedback,
        finalStatus,
        targetState === 'SUBMITTED' ? now : null,
        gradedAt,
        now,
        latest.id
      );
      await notifySubmittedOrSyncGradebook(latest.id);
      const updated = await db.prepare('SELECT * FROM class_assignment_submissions WHERE id = ?').get(latest.id);
      return hydrateAssignmentSubmissionDto(updated, { revealAnswers: finalStatus === 'GRADED' });
    }

    if (submittedCount > 0 && !a.allow_resubmit) {
      fail(409, 'RESUBMIT_DISABLED', 'Bài tập này không cho phép nộp lại sau khi đã nộp.');
    }
    if (submittedCount >= Number(a.max_attempts || 3)) {
      fail(409, 'MAX_ATTEMPTS_REACHED', `Bạn đã dùng hết ${a.max_attempts} lần nộp cho bài tập này.`);
    }

    const subId = `sub_${crypto.randomBytes(5).toString('hex')}`;
    const nextNum = existing.length + 1;
    await db.prepare(
      `INSERT INTO class_assignment_submissions
         (id, class_assignment_id, subject_class_id, student_id, content_version_key, attempt_number,
          submission_text, submission_link, attachments_json, answers_json, item_grades_json,
          auto_score, score, max_score, teacher_feedback, status, submitted_at, graded_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      subId,
      a.id,
      cls.id,
      user.id,
      verKey,
      nextNum,
      submissionText,
      submissionLink,
      JSON.stringify(attachments),
      JSON.stringify(answers),
      JSON.stringify(itemGrades),
      autoScore,
      finalScore,
      Number(a.max_score || 10),
      teacherFeedback || null,
      finalStatus,
      targetState === 'SUBMITTED' ? now : null,
      gradedAt,
      now
    );

    await notifySubmittedOrSyncGradebook(subId);

    const created = await db.prepare('SELECT * FROM class_assignment_submissions WHERE id = ?').get(subId);
    return hydrateAssignmentSubmissionDto(created, { revealAnswers: finalStatus === 'GRADED' });
  }

  route('PUT', '/learn/assignments/:assignmentId/draft', async ({ db, user, body, params }) => {
    const a = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(params.assignmentId);
    if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
    const cls = await requireStudentInClass(db, user, a.subject_class_id);
    return await upsertStudentAssignmentSubmission(db, user, a, cls, body, 'DRAFT');
  });

  route('POST', '/learn/assignments/:assignmentId/submit', async ({ db, user, body, params }) => {
    const a = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(params.assignmentId);
    if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
    const cls = await requireStudentInClass(db, user, a.subject_class_id);
    return await upsertStudentAssignmentSubmission(db, user, a, cls, body, 'SUBMITTED');
  });

  // =========================================================================
  // 5. SỔ ĐIỂM TỔNG HỢP THEO LỚP MÔN HỌC (GRADEBOOK)
  // =========================================================================

  route('GET', '/classes/:id/gradebook', async ({ db, user, params }) => {
    const { cls } = await requireStaffViewClass(db, user, params.id);
    const exams = await db
      .prepare('SELECT id, title, scoring_policy, max_attempts FROM class_exams WHERE subject_class_id = ? ORDER BY created_at')
      .all(cls.id);
    const assignments = await db
      .prepare('SELECT id, title, max_score FROM class_assignments WHERE subject_class_id = ? ORDER BY created_at')
      .all(cls.id);
    const roster = (await db
      .prepare(
        `SELECT e.student_id, e.enrollment_source, u.code AS student_code, u.full_name AS student_name, u.email AS student_email
         FROM class_enrollments e JOIN users u ON u.id = e.student_id
         WHERE e.subject_class_id = ? AND e.status = 'ACTIVE'`
      )
      .all(cls.id))
      .sort((a, b) => compareVietnameseName(a.student_name, b.student_name));

    const entries = await db
      .prepare('SELECT * FROM class_gradebook_entries WHERE subject_class_id = ?')
      .all(cls.id);
    const entryMap = new Map(entries.map((e) => [`${e.student_id}|${e.source_type}|${e.source_id}`, e]));

    const rows = roster.map((st) => {
      const scores = {};
      let sumPct = 0;
      let gradedItems = 0;

      for (const ex of exams) {
        const entry = entryMap.get(`${st.student_id}|EXAM|${ex.id}`);
        if (entry) {
          scores[`EXAM:${ex.id}`] = { score: Number(entry.score), max_score: Number(entry.max_score), updated_at: entry.updated_at };
          if (entry.max_score > 0) {
            sumPct += (Number(entry.score) / Number(entry.max_score)) * 10;
            gradedItems++;
          }
        }
      }
      for (const a of assignments) {
        const entry = entryMap.get(`${st.student_id}|ASSIGNMENT|${a.id}`);
        if (entry) {
          scores[`ASSIGNMENT:${a.id}`] = { score: Number(entry.score), max_score: Number(entry.max_score), updated_at: entry.updated_at };
          if (entry.max_score > 0) {
            sumPct += (Number(entry.score) / Number(entry.max_score)) * 10;
            gradedItems++;
          }
        }
      }

      return {
        ...st,
        code: st.student_code,
        full_name: st.student_name,
        scores,
        graded_count: gradedItems,
        average_scale_10: gradedItems > 0 ? Math.round((sumPct / gradedItems) * 100) / 100 : null,
      };
    });

    return {
      class_id: cls.id,
      columns: [
        ...exams.map((e) => ({ key: `EXAM:${e.id}`, source_type: 'EXAM', source_id: e.id, title: e.title })),
        ...assignments.map((a) => ({ key: `ASSIGNMENT:${a.id}`, source_type: 'ASSIGNMENT', source_id: a.id, title: a.title, max_score: a.max_score })),
      ],
      rows,
    };
  });

  route('GET', '/learn/classes/:id/grades', async ({ db, user, params }) => {
    const cls = await requireStudentInClass(db, user, params.id);
    const entries = await db
      .prepare('SELECT * FROM class_gradebook_entries WHERE subject_class_id = ? AND student_id = ? ORDER BY updated_at DESC')
      .all(cls.id, user.id);

    const examAttempts = await db
      .prepare(
        `SELECT a.*, e.title AS exam_title, e.scoring_policy
         FROM class_exam_attempts a
         JOIN class_exams e ON e.id = a.exam_id
         WHERE a.subject_class_id = ? AND a.student_id = ? AND a.submitted_at IS NOT NULL
         ORDER BY a.submitted_at DESC`
      )
      .all(cls.id, user.id);

    const assignmentSubs = await db
      .prepare(
        `SELECT s.*, a.title AS assignment_title
         FROM class_assignment_submissions s
         JOIN class_assignments a ON a.id = s.class_assignment_id
         WHERE s.subject_class_id = ? AND s.student_id = ? AND s.status <> 'DRAFT'
         ORDER BY s.updated_at DESC`
      )
      .all(cls.id, user.id);

    const gradedEntries = entries.filter((e) => Number(e.max_score || 0) > 0);
    const avg10 = gradedEntries.length > 0
      ? Math.round(
          (gradedEntries.reduce((sum, e) => sum + (Number(e.score) / Number(e.max_score)) * 10, 0) / gradedEntries.length) * 100
        ) / 100
      : null;

    return {
      class_id: cls.id,
      average_scale_10: avg10,
      gradebook_entries: entries,
      exam_attempts: examAttempts,
      assignment_submissions: assignmentSubs.map((s) =>
        hydrateAssignmentSubmissionDto(s, { revealAnswers: s.status === 'GRADED' })
      ),
    };
  });

  // =========================================================================
  // 6. TẢI LÊN & TẢI XUỐNG TỆP BÀI TẬP HỌC VIÊN (STORAGE ADAPTER + RBAC)
  // =========================================================================

  route('POST', '/learn/assignments/:assignmentId/upload', async ({ db, user, body, params }) => {
    const a = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(params.assignmentId);
    if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
    await requireStudentInClass(db, user, a.subject_class_id);
    if (a.status !== 'PUBLISHED') {
      fail(400, 'ASSIGNMENT_NOT_OPEN', 'Bài tập hiện không còn mở để nộp tệp.');
    }
    if (!['FILE', 'MIXED'].includes(a.submission_type)) {
      fail(400, 'FILE_UPLOAD_NOT_ALLOWED', 'Bài tập này không hỗ trợ hình thức nộp bằng tệp.');
    }

    const rawName = text(body, 'file_name', { required: true, max: 180, label: 'tên tệp bài làm' });
    const ext = path.extname(rawName).replace('.', '').toLowerCase();
    if (!ext || !STUDENT_UPLOAD_MIME_MAP[ext]) {
      fail(422, 'INVALID_FILE_TYPE', 'Chỉ hỗ trợ tệp PDF, Office (doc/docx/xls/xlsx/ppt/pptx), TXT, CSV, ZIP hoặc ảnh (PNG/JPG/WEBP).');
    }

    const b64 = String(body?.content_base64 || '').trim();
    if (!b64) fail(400, 'EMPTY_FILE', 'Nội dung tệp tải lên đang trống.');
    const stripped = b64.includes(',') ? b64.split(',').pop() || '' : b64;
    const buffer = Buffer.from(stripped, 'base64');
    if (buffer.length === 0) fail(400, 'EMPTY_FILE', 'Không đọc được nội dung tệp.');
    if (buffer.length > 15 * 1024 * 1024) {
      fail(413, 'FILE_TOO_LARGE', 'Kích thước tệp bài nộp tối đa là 15 MB.');
    }

    const magic = validateUploadMagicBytes(buffer, ext);
    if (!magic.ok) {
      fail(422, 'INVALID_FILE_MAGIC', magic.message || 'Nội dung tệp không khớp phần mở rộng.');
    }

    const safeFileName = `${user.id}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const storageKey = store.buildKey('assignments', a.id, safeFileName);
    const mimeType = STUDENT_UPLOAD_MIME_MAP[ext];
    const stored = await store.putBuffer(storageKey, buffer, mimeType);

    return [
      201,
      {
        title: rawName,
        name: rawName,
        file_name: rawName,
        mime_type: mimeType,
        size_bytes: stored.sizeBytes,
        checksum_sha256: stored.checksumSha256,
        storage_provider: stored.storageProvider,
        storage_key: stored.storageKey,
        url: `/api/v1/teaching/assignment-files/${encodeURIComponent(a.id)}/${encodeURIComponent(safeFileName)}`,
      },
    ];
  });

  route('GET', '/assignment-files/:assignmentId/:fileName', async ({ db, user, params, res, raw }) => {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(params.assignmentId) || !/^[A-Za-z0-9._-]{1,140}$/.test(params.fileName)) {
      fail(400, 'INVALID_FILE_KEY', 'Định danh tệp bài nộp không hợp lệ.');
    }
    const a = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(params.assignmentId);
    if (!a) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
    const course = a.course_id ? await db.prepare('SELECT department_id FROM courses WHERE id = ?').get(a.course_id) : null;

    let allowed = canApproveDepartmentAcademic(user, course?.department_id || null);
    if (!allowed) {
      try {
        await requireStaffViewClass(db, user, a.subject_class_id);
        allowed = true;
      } catch {
        // Thử quyền học viên chính chủ tệp nộp trong lớp
        if (params.fileName.startsWith(`${user.id}_`)) {
          const enrolled = await db
            .prepare("SELECT 1 FROM class_enrollments WHERE subject_class_id = ? AND student_id = ? AND status = 'ACTIVE'")
            .get(a.subject_class_id, user.id);
          allowed = Boolean(enrolled);
        }
      }
    }
    if (!allowed) fail(403, 'FILE_ACCESS_DENIED', 'Bạn không có quyền tải xuống tệp bài nộp này.');

    const storageKey = store.buildKey('assignments', a.id, params.fileName);
    const stat = await store.statObject(storageKey);
    if (!stat.exists) fail(404, 'FILE_MISSING', 'Không tìm thấy tệp trên máy chủ lưu trữ.');

    const ext = path.extname(params.fileName).replace('.', '').toLowerCase();
    const mimeType = STUDENT_UPLOAD_MIME_MAP[ext] || 'application/octet-stream';
    await store.streamObjectToResponse({
      res,
      raw,
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(stat.size),
        'Content-Disposition': `attachment; filename="submission"; filename*=UTF-8''${encodeURIComponent(params.fileName)}`,
        'X-Content-Type-Options': 'nosniff',
      },
      storageKey,
      size: stat.size,
    });
  });

  // =========================================================================
  // 7. PHÚC KHẢO ĐIỂM BÀI TẬP & BÀI KIỂM TRA (GRADE APPEALS + HOD/STAFF)
  // =========================================================================

  async function resolveAppealAccess(db, user, classId) {
    const cls = await getClass(db, classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const course = cls.course_id ? await db.prepare('SELECT id, department_id FROM courses WHERE id = ?').get(cls.course_id) : null;
    if (canApproveDepartmentAcademic(user, course?.department_id || null)) {
      return { cls, course };
    }
    await requireStaffManageClass(db, user, cls.id);
    return { cls, course };
  }

  route('POST', '/learn/appeals', async ({ db, user, body }) => {
    const targetType = oneOf(body, 'target_type', ['ASSIGNMENT', 'EXAM'], { required: true, label: 'loại đầu điểm phúc khảo' });
    const refId = text(body, 'submission_or_attempt_id', { required: true, max: 80, label: 'bài làm / lượt thi' });
    const reason = text(body, 'reason', { required: true, min: 5, max: 2000, label: 'lý do phúc khảo' });

    let classId;
    let targetId;
    let targetTitle;
    let currentScore;
    let maxScore;

    if (targetType === 'ASSIGNMENT') {
      const sub = await db.prepare('SELECT * FROM class_assignment_submissions WHERE id = ?').get(refId);
      if (!sub) fail(404, 'SUBMISSION_NOT_FOUND', 'Không tìm thấy bài nộp.');
      if (sub.student_id !== user.id) fail(403, 'APPEAL_FORBIDDEN', 'Bạn chỉ được phúc khảo bài nộp của chính mình.');
      if (!['GRADED', 'RETURNED'].includes(sub.status)) {
        fail(400, 'APPEAL_NOT_GRADED', 'Bài tập chưa được chấm điểm nên chưa thể gửi đơn phúc khảo.');
      }
      const assign = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(sub.class_assignment_id);
      if (!assign) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập.');
      await requireStudentInClass(db, user, assign.subject_class_id);
      classId = assign.subject_class_id;
      targetId = assign.id;
      targetTitle = assign.title;
      currentScore = sub.score !== null && sub.score !== undefined ? Number(sub.score) : null;
      maxScore = Number(assign.max_score || 10);
    } else {
      const att = await db.prepare('SELECT * FROM class_exam_attempts WHERE id = ?').get(refId);
      if (!att) fail(404, 'ATTEMPT_NOT_FOUND', 'Không tìm thấy lượt làm bài kiểm tra.');
      if (att.student_id !== user.id) fail(403, 'APPEAL_FORBIDDEN', 'Bạn chỉ được phúc khảo bài thi của chính mình.');
      if (!att.submitted_at) {
        fail(400, 'APPEAL_NOT_SUBMITTED', 'Lượt làm bài chưa được nộp.');
      }
      const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(att.exam_id);
      if (!exam) fail(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài kiểm tra.');
      await requireStudentInClass(db, user, exam.subject_class_id);
      classId = exam.subject_class_id;
      targetId = exam.id;
      targetTitle = exam.title;
      currentScore = att.total_score !== null && att.total_score !== undefined ? Number(att.total_score) : null;
      maxScore = Number(att.max_score || 10);
    }

    let requestedScore = null;
    if (body?.requested_score !== undefined && body.requested_score !== null && body.requested_score !== '') {
      requestedScore = Number(body.requested_score);
      if (Number.isNaN(requestedScore) || requestedScore < 0 || requestedScore > maxScore) {
        fail(422, 'INVALID_SCORE', `Điểm đề nghị xem xét lại phải trong khoảng 0 - ${maxScore}.`);
      }
      requestedScore = Math.round(requestedScore * 100) / 100;
    }

    const dup = await db
      .prepare(
        `SELECT id FROM grade_appeals
         WHERE target_type = ? AND submission_or_attempt_id = ? AND student_id = ? AND status IN ('PENDING','UNDER_REVIEW')
         LIMIT 1`
      )
      .get(targetType, refId, user.id);
    if (dup) {
      fail(409, 'APPEAL_ALREADY_PENDING', 'Bạn đã có đơn phúc khảo đang chờ xử lý cho mục điểm này.');
    }

    const id = `gap_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO grade_appeals
           (id, target_type, target_id, submission_or_attempt_id, subject_class_id, student_id,
            reason, current_score, requested_score, status, resolution_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', '', ?, ?)`
      ).run(id, targetType, targetId, refId, classId, user.id, reason, currentScore, requestedScore, now, now);

      const staff = await db
        .prepare("SELECT user_id FROM teaching_staff_assignments WHERE subject_class_id = ? AND is_active = 1 AND staff_role IN ('PRIMARY_INSTRUCTOR','CO_INSTRUCTOR')")
        .all(classId);
      const deptHead = await db
        .prepare(
          `SELECT d.head_user_id FROM subject_classes sc
           JOIN courses c ON c.id = sc.course_id
           JOIN departments d ON d.id = c.department_id
           WHERE sc.id = ? AND d.head_user_id IS NOT NULL`
        )
        .get(classId);
      const recipientIds = new Set(staff.map((s) => s.user_id));
      if (deptHead?.head_user_id) recipientIds.add(deptHead.head_user_id);
      for (const rid of recipientIds) {
        await pushNotification(
          db,
          rid,
          'GRADE_APPEAL_CREATED',
          `Đơn phúc khảo mới: ${targetTitle}`,
          `${user.full_name} đề nghị xem xét lại điểm (${currentScore ?? '—'} → ${requestedScore ?? 'đánh giá lại'}).`,
          `/teaching/classes/${classId}`
        );
      }
    });

    const created = await db.prepare('SELECT * FROM grade_appeals WHERE id = ?').get(id);
    return [201, { ...created, target_title: targetTitle }];
  });

  route('GET', '/learn/appeals', async ({ db, user, query }) => {
    const classId = query.get('class_id');
    const rows = await db
      .prepare(
        `SELECT g.*, sc.code AS class_code, sc.title AS class_title,
                COALESCE(a.title, e.title, g.target_id) AS target_title
         FROM grade_appeals g
         JOIN subject_classes sc ON sc.id = g.subject_class_id
         LEFT JOIN class_assignments a ON g.target_type = 'ASSIGNMENT' AND a.id = g.target_id
         LEFT JOIN class_exams e ON g.target_type = 'EXAM' AND e.id = g.target_id
         WHERE g.student_id = ? ${classId ? 'AND g.subject_class_id = ?' : ''}
         ORDER BY g.created_at DESC`
      )
      .all(...(classId ? [user.id, classId] : [user.id]));
    return { items: rows };
  });

  route('GET', '/classes/:id/appeals', async ({ db, user, params, query }) => {
    const { cls } = await resolveAppealAccess(db, user, params.id);
    const statusFilter = query.get('status') || '';
    const rows = await db
      .prepare(
        `SELECT g.*, u.code AS student_code, u.full_name AS student_name,
                COALESCE(a.title, e.title, g.target_id) AS target_title
         FROM grade_appeals g
         JOIN users u ON u.id = g.student_id
         LEFT JOIN class_assignments a ON g.target_type = 'ASSIGNMENT' AND a.id = g.target_id
         LEFT JOIN class_exams e ON g.target_type = 'EXAM' AND e.id = g.target_id
         WHERE g.subject_class_id = ? ${statusFilter ? 'AND g.status = ?' : ''}
         ORDER BY CASE WHEN g.status = 'PENDING' THEN 0 WHEN g.status = 'UNDER_REVIEW' THEN 1 ELSE 2 END, g.created_at DESC`
      )
      .all(...(statusFilter ? [cls.id, statusFilter] : [cls.id]));
    return { items: rows };
  });

  route('POST', '/appeals/:appealId/review', async ({ db, user, body, params }) => {
    const appeal = await db.prepare('SELECT * FROM grade_appeals WHERE id = ?').get(params.appealId);
    if (!appeal) fail(404, 'APPEAL_NOT_FOUND', 'Không tìm thấy đơn phúc khảo.');
    await resolveAppealAccess(db, user, appeal.subject_class_id);

    const decision = oneOf(body, 'decision', ['UNDER_REVIEW', 'APPROVED', 'REJECTED'], {
      required: true,
      label: 'quyết định phúc khảo',
    });
    const note = text(body, 'resolution_note', { max: 2000, fallback: '', label: 'ghi chú xử lý' });
    const now = nowIso();

    let finalScore = appeal.final_score ?? null;
    if (decision === 'APPROVED') {
      const candidate = body?.final_score !== undefined && body.final_score !== null && body.final_score !== ''
        ? Number(body.final_score)
        : appeal.requested_score !== null && appeal.requested_score !== undefined
          ? Number(appeal.requested_score)
          : Number(appeal.current_score ?? 0);
      if (Number.isNaN(candidate) || candidate < 0) {
        fail(422, 'INVALID_SCORE', 'Điểm sau phúc khảo không hợp lệ.');
      }
      finalScore = Math.round(candidate * 100) / 100;
    }

    await tx(db, async () => {
      if (decision === 'APPROVED' && finalScore !== null) {
        if (appeal.target_type === 'ASSIGNMENT') {
          const assign = await db.prepare('SELECT * FROM class_assignments WHERE id = ?').get(appeal.target_id);
          const maxScore = Number(assign?.max_score || 10);
          if (finalScore > maxScore) {
            fail(422, 'INVALID_SCORE', `Điểm phúc khảo không được vượt quá thang điểm ${maxScore}.`);
          }
          const subRow = await db.prepare('SELECT * FROM class_assignment_submissions WHERE id = ?').get(appeal.submission_or_attempt_id);
          let nextItemGrades = safeJson(subRow?.item_grades_json, []);
          if (Array.isArray(nextItemGrades) && nextItemGrades.length > 0 && Array.isArray(body?.item_grades)) {
            const ovMap = new Map(body.item_grades.map((x) => [x?.question_id, x]));
            nextItemGrades = nextItemGrades.map((g) => {
              const ov = ovMap.get(g.question_id);
              if (!ov) return g;
              const maxPts = Number(g.max_points || 1);
              const earned = ov.earned_points !== undefined ? Math.max(0, Math.min(maxPts, Number(ov.earned_points) || 0)) : Number(g.earned_points || 0);
              return { ...g, grading_status: 'GRADED', earned_points: earned, is_correct: ov.is_correct !== undefined ? Boolean(ov.is_correct) : earned >= maxPts * 0.5 };
            });
          } else if (Array.isArray(nextItemGrades) && nextItemGrades.length === 1) {
            const g = nextItemGrades[0];
            const ratio = maxScore > 0 ? finalScore / maxScore : 0;
            g.grading_status = 'GRADED';
            g.earned_points = Math.round(Number(g.max_points || 1) * ratio * 100) / 100;
            g.is_correct = ratio >= 0.5;
          }
          await db.prepare(
            `UPDATE class_assignment_submissions
             SET score = ?, item_grades_json = ?, status = 'GRADED', graded_by = ?, graded_at = ?, updated_at = ?
             WHERE id = ?`
          ).run(finalScore, JSON.stringify(nextItemGrades), user.id, now, now, appeal.submission_or_attempt_id);
          if (assign) {
            await syncGradebookEntry(db, {
              classId: appeal.subject_class_id,
              studentId: appeal.student_id,
              sourceType: 'ASSIGNMENT',
              sourceId: assign.id,
              title: assign.title,
              score: finalScore,
              maxScore,
              gradedBy: user.id,
            });
          }
        } else {
          const att = await db.prepare('SELECT * FROM class_exam_attempts WHERE id = ?').get(appeal.submission_or_attempt_id);
          const exam = await db.prepare('SELECT * FROM class_exams WHERE id = ?').get(appeal.target_id);
          const maxScore = Number(att?.max_score || 10);
          if (finalScore > maxScore) {
            fail(422, 'INVALID_SCORE', `Điểm phúc khảo không được vượt quá thang điểm ${maxScore}.`);
          }
          if (att && exam) {
            const newManual = Math.max(0, Math.round((finalScore - Number(att.auto_score || 0)) * 100) / 100);
            const qRows = await db.prepare('SELECT * FROM class_exam_questions WHERE exam_id = ? ORDER BY sort_order, id').all(exam.id);
            const itemGrades = safeJson(att.item_grades_json, {});
            if (body?.item_grades && typeof body.item_grades === 'object') {
              for (const [qid, ov] of Object.entries(body.item_grades)) {
                if (!itemGrades[qid] || !ov) continue;
                const maxPts = Number(itemGrades[qid].max_points || 1);
                const earned = ov.earned_points !== undefined ? Math.max(0, Math.min(maxPts, Number(ov.earned_points) || 0)) : Number(itemGrades[qid].earned_points || 0);
                itemGrades[qid] = {
                  ...itemGrades[qid],
                  grading_status: 'GRADED',
                  earned_points: earned,
                  is_correct: ov.is_correct !== undefined ? Boolean(ov.is_correct) : earned >= maxPts * 0.5,
                };
              }
            } else {
              const manualRows = qRows.filter((qr) => safeJson(qr.question_snapshot_json, {}).question_type === 'SHORT_ANSWER');
              if (manualRows.length === 1) {
                const mq = manualRows[0];
                const curG = itemGrades[mq.id] || { question_id: mq.id, max_points: Number(mq.points || 1) };
                const maxPts = Number(curG.max_points || mq.points || 1);
                const earned = Math.min(maxPts, newManual);
                itemGrades[mq.id] = {
                  ...curG,
                  grading_status: 'GRADED',
                  earned_points: earned,
                  is_correct: earned >= maxPts * 0.5,
                };
              }
            }
            await db.prepare(
              `UPDATE class_exam_attempts
               SET item_grades_json = ?, manual_score = ?, total_score = ?, grading_status = 'GRADED', graded_by = ?, graded_at = ?
               WHERE id = ?`
            ).run(JSON.stringify(itemGrades), newManual, finalScore, user.id, now, att.id);
            await syncExamGradebookForStudent(db, exam, appeal.student_id, user.id);
          }
        }
      }

      await db.prepare(
        `UPDATE grade_appeals
         SET status = ?, final_score = ?, resolution_note = ?, reviewer_id = ?, reviewer_name = ?, reviewed_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(decision, finalScore, note, user.id, user.full_name || '', now, now, appeal.id);

      await pushNotification(
        db,
        appeal.student_id,
        'GRADE_APPEAL_REVIEWED',
        decision === 'APPROVED' ? 'Đơn phúc khảo đã được chấp thuận' : decision === 'REJECTED' ? 'Đơn phúc khảo bị từ chối' : 'Đơn phúc khảo đang được xem xét',
        note || (decision === 'APPROVED' ? `Điểm cập nhật sau phúc khảo: ${finalScore}.` : 'Giảng viên / Bộ môn đã cập nhật trạng thái đơn phúc khảo.'),
        appeal.target_type === 'ASSIGNMENT' ? '/learn/assignments' : '/learn/exams'
      );
    });

    return await db
      .prepare(
        `SELECT g.*, COALESCE(a.title, e.title, g.target_id) AS target_title
         FROM grade_appeals g
         LEFT JOIN class_assignments a ON g.target_type = 'ASSIGNMENT' AND a.id = g.target_id
         LEFT JOIN class_exams e ON g.target_type = 'EXAM' AND e.id = g.target_id
         WHERE g.id = ?`
      )
      .get(appeal.id);
  });

  // =========================================================================
  // 5. MẪU BÀI KIỂM TRA CẤP MÔN HỌC (course_exam_templates) & ĐỒNG BỘ VÀO LỚP
  // =========================================================================

  route('GET', '/courses/:id/exam-templates', async ({ db, user, url, params }) => {
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem mẫu bài kiểm tra của môn học này.');
    const lessonId = (url.searchParams.get('lesson_id') || '').trim();
    const bankScopeParam = (url.searchParams.get('bank_scope') || '').trim().toUpperCase();
    const bankScope = bankScopeParam === 'TEACHING_BANK' || bankScopeParam === 'EXAM_BANK' ? bankScopeParam : '';
    const where = ["cet.course_id = ?", "cet.status <> 'ARCHIVED'", "cet.deleted_at IS NULL"];
    const qParams = [course.id];
    if (lessonId) {
      where.push('cet.lesson_id = ?');
      qParams.push(lessonId);
    }
    if (bankScope) {
      where.push("COALESCE(cet.bank_scope, 'EXAM_BANK') = ?");
      qParams.push(bankScope);
    }
    const rows = await db
      .prepare(
        `SELECT cet.*, t.title AS topic_title, ch.title AS chapter_title, l.title AS lesson_title,
                ps.code AS paper_set_code, ps.title AS paper_set_title, ps.asset_id AS paper_set_asset_id,
                ps.total_questions AS paper_set_total_questions, ps.total_points AS paper_set_total_points,
                COALESCE(ps_ra.workflow_status, ps.workflow_status) AS paper_set_status,
                bp.code AS blueprint_code, bp.title AS blueprint_title, bp.asset_id AS blueprint_asset_id,
                bp.total_questions AS blueprint_total_questions, bp.total_points AS blueprint_total_points,
                COALESCE(bp_ra.workflow_status, bp.workflow_status) AS blueprint_status
         FROM course_exam_templates cet
         LEFT JOIN course_topics t ON t.id = cet.topic_id
         LEFT JOIN chapters ch ON ch.id = cet.chapter_id
         LEFT JOIN lessons l ON l.id = cet.lesson_id
         LEFT JOIN exam_paper_sets ps ON ps.id = cet.paper_set_id AND ps.deleted_at IS NULL
         LEFT JOIN resource_assets ps_ra ON ps_ra.id = ps.asset_id
         LEFT JOIN exam_blueprints bp ON bp.id = cet.blueprint_id AND bp.deleted_at IS NULL
         LEFT JOIN resource_assets bp_ra ON bp_ra.id = bp.asset_id
         WHERE ${where.join(' AND ')}
         ORDER BY cet.sort_order ASC, cet.created_at DESC`
      )
      .all(...qParams);
    const allDirectQIds = new Set();
    for (const r of rows) {
      if (!r.paper_set_id && !r.blueprint_id) {
        const qIds = safeJson(r.question_ids_json, []);
        if (Array.isArray(qIds)) qIds.forEach((id) => allDirectQIds.add(String(id)));
      }
    }
    const qPointsMap = new Map();
    if (allDirectQIds.size > 0) {
      const idList = Array.from(allDirectQIds);
      const qPtsRows = await db
        .prepare(`SELECT id, points FROM question_bank_items WHERE id IN (${idList.map(() => '?').join(',')})`)
        .all(...idList);
      for (const qr of qPtsRows) qPointsMap.set(String(qr.id), Number(qr.points || 0));
    }

    const tplOutMap = await getSourceOutcomeIdsMap(db, 'EXAM', rows.map((r) => r.id));
    const canApprove = Boolean(isAdmin(user) || canApproveDepartmentAcademic(user, course.department_id || null));
    return {
      items: rows.map((r) => {
        const outs = tplOutMap.get(r.id) || [];
        const qIds = safeJson(r.question_ids_json, []);
        const questionsCount = r.paper_set_id
          ? Number(r.paper_set_total_questions || 0)
          : r.blueprint_id
            ? Number(r.blueprint_total_questions || 0)
            : Array.isArray(qIds) ? qIds.length : 0;
        const totalPoints = r.paper_set_id
          ? Number(r.paper_set_total_points || 0)
          : r.blueprint_id
            ? Number(r.blueprint_total_points || 0)
            : Array.isArray(qIds)
              ? Math.round(qIds.reduce((sum, id) => sum + (qPointsMap.get(String(id)) ?? 0), 0) * 100) / 100
              : 0;
        return {
          ...r,
          bank_scope: r.bank_scope || 'EXAM_BANK',
          shuffle_questions: Boolean(r.shuffle_questions),
          is_mandatory: Boolean(r.is_mandatory),
          question_ids: qIds,
          question_ids_json: undefined,
          questions_count: questionsCount,
          total_points: totalPoints,
          workflow_status: r.workflow_status || 'DRAFT',
          can_approve: canApprove,
          outcomes: outs,
          outcome_ids: outs.map((o) => o.id),
        };
      }),
    };
  });

  route('POST', '/courses/:id/exam-templates', async ({ db, user, body, params }) => {
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canEditCourseDraft(db, user, course)) fail(403, 'CONTENT_EDIT_FORBIDDEN', 'Bạn không có quyền tạo mẫu bài kiểm tra cho môn học này.');

    const title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên mẫu bài kiểm tra' });
    const description = text(body, 'description', { max: 2000, label: 'mô tả' }) || '';
    const bankScope = oneOf(body, 'bank_scope', ['TEACHING_BANK', 'EXAM_BANK'], { fallback: 'EXAM_BANK', label: 'kho lưu trữ' });
    const defaultScopeType = body?.lesson_id ? 'LESSON' : body?.chapter_id ? 'CHAPTER' : body?.topic_id ? 'TOPIC' : 'COURSE';
    const scopeType = oneOf(body, 'scope_type', ['COURSE', 'TOPIC', 'CHAPTER', 'LESSON'], { fallback: defaultScopeType, label: 'phạm vi' });
    const scopeLinks = await validateScopeLinks(db, course.id, scopeType, body);

    const paperSetId = body?.paper_set_id ? text(body, 'paper_set_id', { max: 80 }) : null;
    const blueprintId = !paperSetId && body?.blueprint_id ? text(body, 'blueprint_id', { max: 80 }) : null;
    const questionIds = Array.isArray(body?.question_ids)
      ? body.question_ids.map(String).filter(Boolean)
      : Array.isArray(body?.bank_question_ids)
        ? body.bank_question_ids.map(String).filter(Boolean)
        : [];
    if (paperSetId) {
      const ps = await db.prepare('SELECT id, course_id FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(paperSetId);
      if (!ps || ps.course_id !== course.id) fail(404, 'PAPER_SET_NOT_FOUND', 'Bộ đề kiểm tra không tồn tại hoặc không thuộc môn học này.');
    } else if (blueprintId) {
      const bp = await db.prepare('SELECT id, course_id FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(blueprintId);
      if (!bp || bp.course_id !== course.id) fail(404, 'BLUEPRINT_NOT_FOUND', 'Ma trận đề thi không tồn tại hoặc không thuộc môn học này.');
    } else if (questionIds.length === 0) {
      fail(422, 'VALIDATION_ERROR', 'Mẫu bài kiểm tra cần gắn Bộ đề kiểm tra, Ma trận đề hoặc tối thiểu 1 câu hỏi ngân hàng.');
    }

    const timeLimitMinutes = intField(body, 'time_limit_minutes', { min: 1, max: 300, fallback: 30, label: 'thời lượng (phút)' });
    const maxAttempts = intField(body, 'max_attempts', { min: 1, max: 20, fallback: 1, label: 'số lượt làm tối đa' });
    const shuffleQuestions = body?.shuffle_questions === undefined ? 1 : body.shuffle_questions ? 1 : 0;
    const scoringPolicy = oneOf(body, 'scoring_policy', ['HIGHEST', 'LATEST', 'AVERAGE'], { fallback: 'HIGHEST', label: 'cách tính điểm' });
    const passScorePct = body?.pass_score_pct !== undefined ? Math.min(100, Math.max(0, Number(body.pass_score_pct))) : 50;
    const isMandatory = body?.is_mandatory === false ? 0 : 1;
    const sortOrder = intField(body, 'sort_order', { min: 1, max: 1000, fallback: 10 }) ?? 10;
    const id = `cet_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();

    await db.prepare(
      `INSERT INTO course_exam_templates (
         id, course_id, bank_scope, scope_type, topic_id, chapter_id, lesson_id, paper_set_id, blueprint_id, question_ids_json,
         title, description, time_limit_minutes, max_attempts, shuffle_questions, scoring_policy, pass_score_pct,
         is_mandatory, sort_order, status, workflow_status, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 'DRAFT', ?, ?, ?)`
    ).run(
      id, course.id, bankScope, scopeLinks.scope_type, scopeLinks.topic_id, scopeLinks.chapter_id, scopeLinks.lesson_id,
      paperSetId, blueprintId, JSON.stringify(questionIds),
      title, description, timeLimitMinutes, maxAttempts, shuffleQuestions, scoringPolicy, passScorePct,
      isMandatory, sortOrder, user.id, now, now
    );
    const assetId = await syncLegacyToAssetCore(db, user, {
      legacyTable: 'course_exam_templates',
      legacyId: id,
      bankScope,
      assetKind: 'QUIZ',
      courseId: course.id,
      departmentId: course.department_id || null,
      title,
      description,
      workflowStatus: 'DRAFT',
      lessonId: scopeLinks.lesson_id || null,
      resourceRole: 'ASSESSMENT',
      usageType: isMandatory ? 'MANDATORY' : 'OPTIONAL',
      contentSnapshot: {
        scope_type: scopeLinks.scope_type,
        time_limit_minutes: timeLimitMinutes,
        max_attempts: maxAttempts,
        pass_score_pct: passScorePct,
        is_mandatory: Boolean(isMandatory),
        paper_set_id: paperSetId,
        blueprint_id: blueprintId,
      },
    });
    const created = await db.prepare('SELECT * FROM course_exam_templates WHERE id = ?').get(id);
    if (Array.isArray(body?.outcome_ids) && body.outcome_ids.length > 0) {
      await syncSourceOutcomeLinks(db, {
        courseId: course.id,
        sourceType: 'EXAM',
        sourceId: id,
        outcomeIds: body.outcome_ids,
        actorId: user.id,
      });
    }
    const outs = (await getSourceOutcomeIdsMap(db, 'EXAM', [id])).get(id) || [];
    return [201, { ...created, asset_id: created.asset_id || assetId, bank_scope: created.bank_scope || bankScope, shuffle_questions: Boolean(created.shuffle_questions), is_mandatory: Boolean(created.is_mandatory), question_ids: safeJson(created.question_ids_json, []), question_ids_json: undefined, outcomes: outs, outcome_ids: outs.map((o) => o.id) }];
  });

  route('GET', '/courses/:id/exam-templates/:templateId', async ({ db, user, params }) => {
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canViewCourse(db, user, course)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem bài kiểm tra này.');
    const tpl = await db
      .prepare(
        `SELECT cet.*, t.title AS topic_title, ch.title AS chapter_title, l.title AS lesson_title,
                cet_ra.workflow_status AS asset_workflow_status,
                ps.code AS paper_set_code, ps.title AS paper_set_title, ps.asset_id AS paper_set_asset_id,
                ps.total_questions AS paper_set_total_questions, ps.total_points AS paper_set_total_points,
                COALESCE(ps_ra.workflow_status, ps.workflow_status) AS paper_set_status,
                bp.code AS blueprint_code, bp.title AS blueprint_title, bp.asset_id AS blueprint_asset_id,
                bp.total_questions AS blueprint_total_questions, bp.total_points AS blueprint_total_points,
                bp.rules_json AS blueprint_rules_json,
                COALESCE(bp_ra.workflow_status, bp.workflow_status) AS blueprint_status,
                au.full_name AS approved_by_name
         FROM course_exam_templates cet
         LEFT JOIN resource_assets cet_ra ON cet_ra.id = cet.asset_id
         LEFT JOIN course_topics t ON t.id = cet.topic_id
         LEFT JOIN chapters ch ON ch.id = cet.chapter_id
         LEFT JOIN lessons l ON l.id = cet.lesson_id
         LEFT JOIN exam_paper_sets ps ON ps.id = cet.paper_set_id AND ps.deleted_at IS NULL
         LEFT JOIN resource_assets ps_ra ON ps_ra.id = ps.asset_id
         LEFT JOIN exam_blueprints bp ON bp.id = cet.blueprint_id AND bp.deleted_at IS NULL
         LEFT JOIN resource_assets bp_ra ON bp_ra.id = bp.asset_id
         LEFT JOIN users au ON au.id = cet.approved_by
         WHERE cet.id = ? AND cet.course_id = ? AND cet.deleted_at IS NULL`
      )
      .get(params.templateId, course.id);
    if (!tpl) fail(404, 'TEMPLATE_NOT_FOUND', 'Không tìm thấy mẫu bài kiểm tra.');

    const qIds = safeJson(tpl.question_ids_json, []);
    let questions = [];
    if (tpl.paper_set_id) {
      const psRows = await db
        .prepare(
          `SELECT psq.bank_question_id AS id, psq.points, psq.question_snapshot_json,
                  qb.prompt, qb.question_type, qb.difficulty, qb.options_json, qb.answer_key_json, qb.explanation,
                  qb.metadata_json, qb.child_questions_json, qb.media_url, qb.media_type, qb.media_items_json
           FROM exam_paper_set_questions psq
           LEFT JOIN question_bank_items qb ON qb.id = psq.bank_question_id
           WHERE psq.paper_set_id = ?
           ORDER BY psq.sort_order ASC`
        )
        .all(tpl.paper_set_id);
      questions = psRows.map((row) => {
        const snap = safeJson(row.question_snapshot_json, {});
        const ak = row.answer_key_json ? safeJson(row.answer_key_json, {}) : (snap?.answer_key || {});
        const meta = safeJson(row.metadata_json, {});
        return {
          id: row.id,
          prompt: row.prompt || snap?.prompt || 'Câu hỏi',
          question_type: row.question_type || snap?.question_type || 'SINGLE_CHOICE',
          difficulty: row.difficulty || snap?.difficulty || 'MEDIUM',
          points: Number(row.points || snap?.points || 1),
          options: row.options_json ? safeJson(row.options_json, []) : (Array.isArray(snap?.options) ? snap.options : []),
          answer_key: ak,
          explanation: row.explanation || snap?.explanation || '',
          group_title: meta?.group_title || ak?.group_title || snap?.group_title || null,
          child_questions: row.child_questions_json ? safeJson(row.child_questions_json, []) : (Array.isArray(snap?.child_questions) ? snap.child_questions : []),
          media_url: row.media_url || snap?.media_url || null,
          media_type: row.media_type || snap?.media_type || null,
          media_items: row.media_items_json ? safeJson(row.media_items_json, []) : (Array.isArray(snap?.media_items) ? snap.media_items : []),
        };
      });
    } else if (Array.isArray(qIds) && qIds.length > 0) {
      const placeholders = qIds.map(() => '?').join(',');
      const qbRows = await db
        .prepare(
          `SELECT id, prompt, question_type, difficulty, points, options_json, answer_key_json, explanation,
                  metadata_json, child_questions_json, media_url, media_type, media_items_json
           FROM question_bank_items
           WHERE id IN (${placeholders}) AND deleted_at IS NULL`
        )
        .all(...qIds);
      const byId = new Map(qbRows.map((r) => [r.id, r]));
      questions = qIds.map((id) => byId.get(id)).filter(Boolean).map((row) => {
        const ak = safeJson(row.answer_key_json, {});
        const meta = safeJson(row.metadata_json, {});
        return {
          id: row.id,
          prompt: row.prompt,
          question_type: row.question_type,
          difficulty: row.difficulty,
          points: Number(row.points || 1),
          options: safeJson(row.options_json, []),
          answer_key: ak,
          explanation: row.explanation || '',
          group_title: meta?.group_title || ak?.group_title || null,
          child_questions: safeJson(row.child_questions_json, []),
          media_url: row.media_url || null,
          media_type: row.media_type || null,
          media_items: safeJson(row.media_items_json, []),
        };
      });
    }

    const outs = (await getSourceOutcomeIdsMap(db, 'EXAM', [tpl.id])).get(tpl.id) || [];
    const questionsCount = tpl.paper_set_id
      ? Number(tpl.paper_set_total_questions || questions.length || 0)
      : tpl.blueprint_id
        ? Number(tpl.blueprint_total_questions || 0)
        : questions.length || (Array.isArray(qIds) ? qIds.length : 0);

    return {
      ...tpl,
      bank_scope: tpl.bank_scope || 'EXAM_BANK',
      shuffle_questions: Boolean(tpl.shuffle_questions),
      is_mandatory: Boolean(tpl.is_mandatory),
      question_ids: qIds,
      question_ids_json: undefined,
      blueprint_rules: safeJson(tpl.blueprint_rules_json, []),
      blueprint_rules_json: undefined,
      questions_count: questionsCount,
      questions,
      asset_id: tpl.asset_id || null,
      workflow_status: tpl.asset_workflow_status || tpl.workflow_status || 'DRAFT',
      outcomes: outs,
      outcome_ids: outs.map((o) => o.id),
      can_edit: await canEditCourseDraft(db, user, course),
      can_approve: Boolean(isAdmin(user) || canApproveDepartmentAcademic(user, course.department_id || null)),
    };
  });

  route('POST', '/courses/:id/exam-templates/:templateId/approve', async ({ db, user, body, params }) => {
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    const tpl = await db
      .prepare('SELECT * FROM course_exam_templates WHERE id = ? AND course_id = ? AND deleted_at IS NULL')
      .get(params.templateId, course.id);
    if (!tpl) fail(404, 'TEMPLATE_NOT_FOUND', 'Không tìm thấy mẫu bài kiểm tra.');

    const action = oneOf(body || {}, 'action', ['SUBMIT_REVIEW', 'APPROVE', 'RETURN_DRAFT'], {
      fallback: 'APPROVE',
      label: 'hành động phê duyệt',
    });

    if (action === 'SUBMIT_REVIEW') {
      if (!await canEditCourseDraft(db, user, course)) {
        fail(403, 'CONTENT_EDIT_FORBIDDEN', 'Bạn không có quyền gửi duyệt bài kiểm tra này.');
      }
    } else if (!isAdmin(user) && !canApproveDepartmentAcademic(user, course.department_id || null)) {
      fail(403, 'APPROVE_FORBIDDEN', 'Bạn không có quyền phê duyệt bài kiểm tra này.');
    }

    const now = nowIso();
    const nextStatus = action === 'SUBMIT_REVIEW' ? 'REVIEW' : action === 'RETURN_DRAFT' ? 'DRAFT' : 'OFFICIAL';
    await db
      .prepare(
        `UPDATE course_exam_templates
         SET workflow_status = ?,
             approved_by = CASE WHEN ? = 'OFFICIAL' THEN ? ELSE NULL END,
             approved_at = CASE WHEN ? = 'OFFICIAL' THEN ? ELSE NULL END,
             updated_at = ?
         WHERE id = ?`
      )
      .run(nextStatus, nextStatus, user.id, nextStatus, now, now, tpl.id);

    if (tpl.asset_id) {
      await db
        .prepare(
          `UPDATE resource_assets
           SET workflow_status = ?,
               official_published_at = CASE WHEN ? = 'OFFICIAL' THEN COALESCE(official_published_at, ?) ELSE official_published_at END,
               updated_at = ?
           WHERE id = ?`
        )
        .run(nextStatus, nextStatus, now, now, tpl.asset_id);
    }

    const updated = await db.prepare('SELECT * FROM course_exam_templates WHERE id = ?').get(tpl.id);
    return {
      ...updated,
      bank_scope: updated.bank_scope || 'EXAM_BANK',
      shuffle_questions: Boolean(updated.shuffle_questions),
      is_mandatory: Boolean(updated.is_mandatory),
      question_ids: safeJson(updated.question_ids_json, []),
      question_ids_json: undefined,
      workflow_status: updated.workflow_status || nextStatus,
    };
  });

  route('PATCH', '/courses/:id/exam-templates/:templateId', async ({ db, user, body, params }) => {
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canEditCourseDraft(db, user, course)) fail(403, 'CONTENT_EDIT_FORBIDDEN', 'Bạn không có quyền sửa mẫu bài kiểm tra.');
    const tpl = await db.prepare('SELECT * FROM course_exam_templates WHERE id = ? AND course_id = ? AND deleted_at IS NULL').get(params.templateId, course.id);
    if (!tpl) fail(404, 'TEMPLATE_NOT_FOUND', 'Không tìm thấy mẫu bài kiểm tra.');

    const title = body?.title !== undefined ? text(body, 'title', { required: true, min: 3, max: 200 }) : tpl.title;
    const description = body?.description !== undefined ? text(body, 'description', { max: 2000 }) || '' : tpl.description;
    const timeLimitMinutes = body?.time_limit_minutes !== undefined ? intField(body, 'time_limit_minutes', { min: 1, max: 300 }) : tpl.time_limit_minutes;
    const maxAttempts = body?.max_attempts !== undefined ? intField(body, 'max_attempts', { min: 1, max: 20 }) : tpl.max_attempts;
    const shuffleQuestions = body?.shuffle_questions !== undefined ? (body.shuffle_questions ? 1 : 0) : tpl.shuffle_questions;
    const scoringPolicy = body?.scoring_policy !== undefined ? oneOf(body, 'scoring_policy', ['HIGHEST', 'LATEST', 'AVERAGE'], { fallback: tpl.scoring_policy || 'HIGHEST' }) : tpl.scoring_policy;
    const passScorePct = body?.pass_score_pct !== undefined ? Math.min(100, Math.max(0, Number(body.pass_score_pct))) : tpl.pass_score_pct;
    const isMandatory = body?.is_mandatory !== undefined ? (body.is_mandatory ? 1 : 0) : tpl.is_mandatory;

    let scopeType = tpl.scope_type;
    let topicId = tpl.topic_id;
    let chapterId = tpl.chapter_id;
    let lessonId = tpl.lesson_id;
    if (body?.scope_type !== undefined || body?.topic_id !== undefined || body?.chapter_id !== undefined || body?.lesson_id !== undefined) {
      scopeType = body?.scope_type !== undefined
        ? oneOf(body, 'scope_type', ['COURSE', 'TOPIC', 'CHAPTER', 'LESSON'], { fallback: tpl.scope_type })
        : tpl.scope_type;
      const scopeLinks = await validateScopeLinks(db, course.id, scopeType, {
        topic_id: body?.topic_id !== undefined ? body.topic_id : (scopeType === 'COURSE' ? null : tpl.topic_id),
        chapter_id: body?.chapter_id !== undefined ? body.chapter_id : (scopeType === 'COURSE' || scopeType === 'TOPIC' ? null : tpl.chapter_id),
        lesson_id: body?.lesson_id !== undefined ? body.lesson_id : (scopeType === 'LESSON' ? tpl.lesson_id : null),
      });
      scopeType = scopeLinks.scope_type;
      topicId = scopeLinks.topic_id;
      chapterId = scopeLinks.chapter_id;
      lessonId = scopeLinks.lesson_id;
    }

    let paperSetId = tpl.paper_set_id;
    let blueprintId = tpl.blueprint_id;
    let questionIdsJson = tpl.question_ids_json;
    if (body?.paper_set_id !== undefined || body?.blueprint_id !== undefined || body?.question_ids !== undefined) {
      paperSetId = body?.paper_set_id ? text(body, 'paper_set_id', { max: 80 }) : null;
      blueprintId = !paperSetId && body?.blueprint_id ? text(body, 'blueprint_id', { max: 80 }) : null;
      const nextQuestionIds = Array.isArray(body?.question_ids) ? body.question_ids.map(String).filter(Boolean) : safeJson(tpl.question_ids_json, []);
      if (paperSetId) {
        const ps = await db.prepare('SELECT id, course_id FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(paperSetId);
        if (!ps || ps.course_id !== course.id) fail(404, 'PAPER_SET_NOT_FOUND', 'Bộ đề kiểm tra không tồn tại hoặc không thuộc môn học này.');
      } else if (blueprintId) {
        const bp = await db.prepare('SELECT id, course_id FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(blueprintId);
        if (!bp || bp.course_id !== course.id) fail(404, 'BLUEPRINT_NOT_FOUND', 'Ma trận đề thi không tồn tại hoặc không thuộc môn học này.');
      } else if (nextQuestionIds.length === 0) {
        fail(422, 'VALIDATION_ERROR', 'Mẫu bài kiểm tra cần gắn Bộ đề kiểm tra, Ma trận đề hoặc tối thiểu 1 câu hỏi ngân hàng.');
      }
      questionIdsJson = paperSetId || blueprintId ? '[]' : JSON.stringify(nextQuestionIds);
    }

    await db.prepare(
      `UPDATE course_exam_templates
       SET title = ?, description = ?, scope_type = ?, topic_id = ?, chapter_id = ?, lesson_id = ?,
           paper_set_id = ?, blueprint_id = ?, question_ids_json = ?,
           time_limit_minutes = ?, max_attempts = ?, shuffle_questions = ?, scoring_policy = ?, pass_score_pct = ?, is_mandatory = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      title, description, scopeType, topicId, chapterId, lessonId,
      paperSetId, blueprintId, questionIdsJson,
      timeLimitMinutes, maxAttempts, shuffleQuestions, scoringPolicy, passScorePct, isMandatory, nowIso(), tpl.id
    );
    if ('outcome_ids' in (body || {})) {
      await syncSourceOutcomeLinks(db, {
        courseId: course.id,
        sourceType: 'EXAM',
        sourceId: tpl.id,
        outcomeIds: Array.isArray(body.outcome_ids) ? body.outcome_ids : [],
        actorId: user.id,
      });
    }
    await syncLegacyToAssetCore(db, user, {
      legacyTable: 'course_exam_templates',
      legacyId: tpl.id,
      bankScope: tpl.bank_scope || 'EXAM_BANK',
      assetKind: 'QUIZ',
      courseId: course.id,
      departmentId: course.department_id || null,
      title,
      description,
      workflowStatus: tpl.workflow_status || 'DRAFT',
      lessonId: lessonId || null,
      resourceRole: 'ASSESSMENT',
      usageType: isMandatory ? 'MANDATORY' : 'OPTIONAL',
      contentSnapshot: {
        scope_type: scopeType,
        time_limit_minutes: timeLimitMinutes,
        max_attempts: maxAttempts,
        pass_score_pct: passScorePct,
        is_mandatory: Boolean(isMandatory),
        paper_set_id: paperSetId,
        blueprint_id: blueprintId,
      },
    });
    const updated = await db.prepare('SELECT * FROM course_exam_templates WHERE id = ?').get(tpl.id);
    const outs = (await getSourceOutcomeIdsMap(db, 'EXAM', [tpl.id])).get(tpl.id) || [];
    return { ...updated, bank_scope: updated.bank_scope || 'EXAM_BANK', shuffle_questions: Boolean(updated.shuffle_questions), is_mandatory: Boolean(updated.is_mandatory), question_ids: safeJson(updated.question_ids_json, []), question_ids_json: undefined, outcomes: outs, outcome_ids: outs.map((o) => o.id) };
  });

  route('DELETE', '/courses/:id/exam-templates/:templateId', async ({ db, user, params }) => {
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!canManageCourse(db, user, course) && !await canEditCourseDraft(db, user, course)) {
      fail(403, 'CONTENT_EDIT_FORBIDDEN', 'Bạn không có quyền xóa mẫu bài kiểm tra.');
    }
    const tpl = await db.prepare('SELECT * FROM course_exam_templates WHERE id = ? AND course_id = ? AND deleted_at IS NULL').get(params.templateId, course.id);
    if (!tpl) fail(404, 'TEMPLATE_NOT_FOUND', 'Không tìm thấy mẫu bài kiểm tra.');
    await db.prepare("UPDATE course_exam_templates SET deleted_at = ?, status = 'ARCHIVED', updated_at = ? WHERE id = ?").run(nowIso(), nowIso(), tpl.id);
    return { deleted_id: tpl.id };
  });

  route('POST', '/classes/:id/sync-templates', async ({ db, user, params }) => {
    const { cls } = await requireStaffManageClass(db, user, params.id);
    if (!cls.course_id) fail(400, 'CLASS_NO_COURSE', 'Lớp môn học chưa liên kết môn học.');
    const summary = await inheritCourseTemplatesToClass(db, cls, user);
    return { class_id: cls.id, ...summary };
  });

  // Kiểm tra quyền Admin khi xóa dữ liệu nếu cần
  void isAdmin;
  void isStaff;
  void isHeadOfDepartment;
  void sameDept;
}

/** Kế thừa tự động mẫu Bài tập & Bài kiểm tra từ Môn học sang Lớp môn học ở trạng thái DRAFT (lớp chỉ cấu hình lịch mở/đóng & hạn nộp). */
export async function inheritCourseTemplatesToClass(db, cls, user, { courseSnapshot = null } = {}) {
  if (!cls?.course_id) return { assignments_inherited: 0, exams_inherited: 0, skipped_templates: 0 };
  const now = nowIso();
  let assignmentsInherited = 0;
  let examsInherited = 0;
  let skippedTemplates = 0;

  const existingAbIds = new Set(
    (await db
      .prepare('SELECT assignment_bank_item_id FROM class_assignments WHERE subject_class_id = ? AND assignment_bank_item_id IS NOT NULL')
      .all(cls.id))
      .map((r) => r.assignment_bank_item_id)
  );
  const snapAssignments = Array.isArray(courseSnapshot?.assignment_templates) && courseSnapshot.assignment_templates.length > 0
    ? courseSnapshot.assignment_templates
    : null;
  const bankAssignments = snapAssignments || await db
    .prepare(
      `SELECT ab.*
       FROM assignment_bank_items ab
       LEFT JOIN resource_assets ra ON ra.id = ab.asset_id
       WHERE ab.course_id = ? AND ab.deleted_at IS NULL
         AND COALESCE(ra.workflow_status, ab.workflow_status, 'OFFICIAL') = 'OFFICIAL'
       ORDER BY ab.created_at`
    )
    .all(cls.course_id);

  for (const ba of bankAssignments) {
    if (existingAbIds.has(ba.id)) continue;
    await db.prepare(
      `INSERT INTO class_assignments (
         id, subject_class_id, course_id, assignment_bank_item_id, topic_id, chapter_id, lesson_id,
         anchor_lesson_id, relative_due_days, is_mandatory,
         title, instructions, submission_type, max_score, max_attempts, allow_resubmit,
         due_at, attachments_json, status, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`
    ).run(
      `ca_${crypto.randomBytes(5).toString('hex')}`,
      cls.id,
      cls.course_id,
      ba.id,
      ba.topic_id || null,
      ba.chapter_id || null,
      ba.lesson_id || null,
      ba.lesson_id || null,
      null,
      ba.is_mandatory ?? 1,
      ba.title,
      ba.instructions,
      ba.submission_type || 'MIXED',
      Number(ba.max_score || 10),
      Number(ba.max_attempts || 3),
      ba.allow_resubmit ?? 1,
      ba.due_at || null,
      ba.attachments_json || '[]',
      user?.id || null,
      now,
      now
    );
    existingAbIds.add(ba.id);
    assignmentsInherited++;
  }

  let existingTplIds = new Set();
  try {
    existingTplIds = new Set(
      (await db
        .prepare('SELECT source_template_id FROM class_exams WHERE subject_class_id = ? AND source_template_id IS NOT NULL')
        .all(cls.id))
        .map((r) => r.source_template_id)
    );
  } catch { existingTplIds = new Set(); }

  const snapExams = Array.isArray(courseSnapshot?.exam_templates) && courseSnapshot.exam_templates.length > 0
    ? courseSnapshot.exam_templates
    : null;
  let examTemplates = snapExams;
  if (!examTemplates) {
    try {
      examTemplates = await db
        .prepare("SELECT * FROM course_exam_templates WHERE course_id = ? AND status = 'ACTIVE' AND deleted_at IS NULL ORDER BY sort_order, created_at")
        .all(cls.course_id);
    } catch { examTemplates = []; }
  }

  const course = examTemplates.length > 0 ? await db.prepare('SELECT * FROM courses WHERE id = ?').get(cls.course_id) : null;
  for (const tpl of examTemplates) {
    if (existingTplIds.has(tpl.id)) continue;
    let resolvedQs = [];
    let resolvedPaperSetId = tpl.paper_set_id || null;
    let resolvedBlueprintId = tpl.blueprint_id || null;

    try {
      if (resolvedPaperSetId) {
        const ps = await db.prepare('SELECT * FROM exam_paper_sets WHERE id = ? AND deleted_at IS NULL').get(resolvedPaperSetId);
        if (!ps) { skippedTemplates++; continue; }
        const psAsset = ps.asset_id ? await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ?').get(ps.asset_id) : null;
        if ((ps.bank_scope || 'EXAM_BANK') === 'EXAM_BANK' && (psAsset?.workflow_status || ps.workflow_status) !== 'OFFICIAL') {
          skippedTemplates++;
          continue;
        }
        const psQs = await db
          .prepare(
            `SELECT qb.*, psq.bank_question_id, psq.points AS set_points, psq.sort_order AS set_sort_order
             FROM exam_paper_set_questions psq
             JOIN question_bank_items qb ON qb.id = psq.bank_question_id
             WHERE psq.paper_set_id = ? AND qb.deleted_at IS NULL
             ORDER BY psq.sort_order, psq.id`
          )
          .all(ps.id);
        resolvedQs = [];
        for (const qRow of psQs) {
          const setPts = Number(qRow.set_points ?? qRow.points ?? 1);
          resolvedQs.push({
            bank_question_id: qRow.bank_question_id,
            spec: mapBankRowToSpec(qRow, setPts),
            points: setPts,
          });
        }
      } else if (resolvedBlueprintId && course) {
        const bp = await db.prepare('SELECT * FROM exam_blueprints WHERE id = ? AND deleted_at IS NULL').get(resolvedBlueprintId);
        if (!bp) { skippedTemplates++; continue; }
        const bpAsset = bp.asset_id ? await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ?').get(bp.asset_id) : null;
        if ((bpAsset?.workflow_status || bp.workflow_status) !== 'OFFICIAL') {
          skippedTemplates++;
          continue;
        }
        const gen = await selectOfficialQuestionsForBlueprint(db, bp, course);
        resolvedQs = [];
        for (const g of gen.questions) {
          resolvedQs.push({
            bank_question_id: g.id,
            spec: mapBankRowToSpec(g.row, g.points),
            points: g.points,
          });
        }
      } else {
        const qIds = safeJson(tpl.question_ids_json, []);
        if (Array.isArray(qIds) && qIds.length > 0) {
          const ph = qIds.map(() => '?').join(',');
          const qRows = await db.prepare(`SELECT * FROM question_bank_items WHERE id IN (${ph}) AND deleted_at IS NULL`).all(...qIds);
          for (const qRow of qRows) {
            await assertOfficialExamQuestionIfRequired(db, qRow);
            const spec = mapBankRowToSpec(qRow);
            resolvedQs.push({ bank_question_id: qRow.id, spec, points: Number(spec.points || 1) });
          }
        }
      }
    } catch {
      skippedTemplates++;
      continue;
    }

    if (resolvedQs.length === 0) {
      skippedTemplates++;
      continue;
    }

    const exId = `ex_${crypto.randomBytes(5).toString('hex')}`;
    await db.prepare(
      `INSERT INTO class_exams
         (id, subject_class_id, course_id, source_template_id, paper_set_id, blueprint_id,
          scope_type, topic_id, chapter_id, lesson_id, title, description,
          time_limit_minutes, max_attempts, shuffle_questions, scoring_policy, pass_score_pct,
          open_at, close_at, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'DRAFT', ?, ?, ?)`
    ).run(
      exId,
      cls.id,
      cls.course_id,
      tpl.id,
      resolvedPaperSetId,
      resolvedBlueprintId,
      tpl.scope_type || 'LESSON',
      tpl.topic_id || null,
      tpl.chapter_id || null,
      tpl.lesson_id || null,
      tpl.title,
      tpl.description || '',
      Number(tpl.time_limit_minutes || 30),
      Number(tpl.max_attempts || 1),
      tpl.shuffle_questions ? 1 : 0,
      tpl.scoring_policy || 'HIGHEST',
      Number(tpl.pass_score_pct ?? 50),
      user?.id || null,
      now,
      now
    );

    for (const [idx, item] of resolvedQs.entries()) {
      await db.prepare(
        `INSERT INTO class_exam_questions (id, exam_id, bank_question_id, question_snapshot_json, points, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        `exq_${crypto.randomBytes(5).toString('hex')}`,
        exId,
        item.bank_question_id || null,
        JSON.stringify(item.spec),
        item.points,
        (idx + 1) * 10
      );
    }
    existingTplIds.add(tpl.id);
    examsInherited++;
  }

  return { assignments_inherited: assignmentsInherited, exams_inherited: examsInherited, skipped_templates: skippedTemplates };
}
