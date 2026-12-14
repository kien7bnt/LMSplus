/**
 * Learning Intelligence Phase 5 — Rule-based Recommendation Engine,
 * Diagnostic Entry Check & Adaptive Practice Engine.
 *
 * Nguyên tắc kiến trúc & bảo mật bất biến:
 *  - Generic Core: đọc toàn bộ nhóm kỹ năng, chiều phân loại (dimensions), chính sách
 *    từ Effective Configuration Snapshot của lớp — KHÔNG hard-code TOEIC hay Part 1–7.
 *  - Exam Security Tuyệt đối: CHỈ lấy câu hỏi từ `TEACHING_BANK` ở trạng thái `OFFICIAL`,
 *    tự chấm được (`isAutoGradableSpec`), không nằm trong `EXAM_BANK`, `class_exams` hay `exam_paper_set_questions`.
 *  - Zero Gradebook / Outcomes Mutation: Không chạm `gradebook_entries`, `course_clos`, `curriculum_plos`.
 *  - Zero ML Jargon cho Học viên: mọi nhãn lý do hiển thị bằng ngôn ngữ sư phạm thuần Việt.
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, tx } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { outline } from '../courses.mjs';
import { getClassContentVersionKey } from '../masterSchema.mjs';
import { getClassCourseSnapshot } from '../studio.mjs';
import {
  gradeQuestionResponse,
  hydrateQuestionMedia,
  normalizeQuestionSpec,
  publicCorrectAnswer,
  stripQuestionForStudent,
} from '../quizEngine.mjs';
import { pinClassLiConfigSnapshot, resolveEffectiveLiConfig } from './configResolver.mjs';
import { buildQuestionLiSnapshot } from './knowledgeMappingService.mjs';
import { getStudentMasteryView, sanitizeMasteryViewForStudent } from './aggregationService.mjs';
import { collectPracticeSessionInteraction, isQuestionResponseEmpty } from './interactionCollector.mjs';

const DIFFICULTY_FALLBACK_ORDER = ['MEDIUM', 'EASY', 'HARD', 'VERY_HARD'];

function clampInt(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeDimMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === null || v === '') continue;
    out[String(k)] = String(v);
  }
  return out;
}

export function isAutoGradableSpec(spec) {
  if (!spec || typeof spec !== 'object') return false;
  const qType = String(spec.question_type || '').toUpperCase();
  if (qType === 'QUESTION_GROUP') {
    const children = Array.isArray(spec.child_questions) ? spec.child_questions : [];
    return children.length > 0 && children.every((cq) => isAutoGradableSpec(cq));
  }
  if (qType === 'SHORT_ANSWER') {
    const ak = spec.answer_key || {};
    if (ak.manual_review === true) return false;
    const accepted = Array.isArray(ak.accepted_texts) ? ak.accepted_texts.filter(Boolean) : [];
    const keywords = Array.isArray(ak.keywords) ? ak.keywords.filter(Boolean) : [];
    return accepted.length > 0 || keywords.length > 0;
  }
  return [
    'SINGLE_CHOICE',
    'MULTIPLE_CHOICE',
    'TRUE_FALSE',
    'FILL_BLANK',
    'ORDERING',
    'MATCHING',
  ].includes(qType);
}

function mapBankRowToPracticeSpec(row, liSnapshot = null) {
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
      points: Number(row.points ?? 1) || 1,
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
      ...(liSnapshot ? { li_snapshot: liSnapshot } : {}),
    },
    'Câu hỏi luyện tập'
  );
}

async function requireStudentClassAccess(db, user, classId, { requireActive = false } = {}) {
  const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
  if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
  if (['DRAFT', 'CANCELLED', 'ARCHIVED'].includes(cls.status)) {
    fail(403, 'CLASS_NOT_AVAILABLE', 'Lớp môn học hiện không mở cho học viên.');
  }
  const statusesSql = requireActive ? "e.status = 'ACTIVE'" : "e.status IN ('ACTIVE', 'COMPLETED')";
  const enrollment = await db
    .prepare(`SELECT * FROM class_enrollments e WHERE e.subject_class_id = ? AND e.student_id = ? AND ${statusesSql}`)
    .get(cls.id, user.id);
  if (!enrollment) {
    fail(403, 'CLASS_ACCESS_DENIED', 'Bạn chưa được ghi danh hoặc không còn quyền thao tác trên lớp học này.');
  }
  return { cls, enrollment };
}

async function resolveEnabledStudentLiConfig(db, scope, cls, { silent = false } = {}) {
  const eff = await resolveEffectiveLiConfig(db, {
    deploymentKey: scope.deploymentKey,
    tenantKey: scope.tenantKey,
    courseId: cls.course_id,
    classId: cls.id,
  });
  if (!eff.enabled || !eff.profile || !eff.profile_version || !eff.taxonomy) {
    if (silent) {
      return {
        enabled: false,
        eff,
        disabledPayload: {
          enabled: false,
          student_view_enabled: false,
          diagnostic_enabled: false,
          recommendations_enabled: false,
          disabled_reason: eff.disabled_reason || 'LEARNING_INTELLIGENCE_DISABLED',
        },
      };
    }
    fail(403, 'LEARNING_INTELLIGENCE_DISABLED', eff.disable_message || 'Tính năng Học tập thông minh chưa được bật cho lớp này.');
  }
  const studentVisible = Boolean(eff.student_visibility_enabled ?? eff.enable_student_view);
  if (!studentVisible) {
    if (silent) {
      return {
        enabled: false,
        eff,
        disabledPayload: {
          enabled: false,
          student_view_enabled: false,
          diagnostic_enabled: false,
          recommendations_enabled: false,
          disabled_reason: 'STUDENT_VIEW_DISABLED',
        },
      };
    }
    fail(403, 'STUDENT_VIEW_DISABLED', 'Chức năng xem phân tích và luyện tập thông minh chưa được bật cho học viên.');
  }
  return { enabled: true, eff, disabledPayload: null };
}

function selectTargetDifficultyOrder(masteryLevelCode, dataStatus, sessionKind) {
  if (sessionKind === 'DIAGNOSTIC' || dataStatus === 'NO_EVIDENCE') {
    return ['MEDIUM', 'EASY', 'HARD', 'VERY_HARD'];
  }
  if (masteryLevelCode === 'NOT_MASTERED') {
    return ['EASY', 'MEDIUM', 'HARD', 'VERY_HARD'];
  }
  if (masteryLevelCode === 'DEVELOPING' || dataStatus === 'INSUFFICIENT_EVIDENCE') {
    return ['MEDIUM', 'EASY', 'HARD', 'VERY_HARD'];
  }
  if (masteryLevelCode === 'BASIC') {
    return ['MEDIUM', 'HARD', 'EASY', 'VERY_HARD'];
  }
  if (masteryLevelCode === 'PROFICIENT' || masteryLevelCode === 'ADVANCED') {
    return ['HARD', 'VERY_HARD', 'MEDIUM', 'EASY'];
  }
  return DIFFICULTY_FALLBACK_ORDER;
}

/**
 * Nạp kho câu hỏi AN TOÀN dùng cho Diagnostic & Adaptive Practice:
 *  - BẮT BUỘC `TEACHING_BANK` + `OFFICIAL` + thuộc môn của lớp
 *  - LOẠI TRỪ tuyệt đối mọi câu thuộc `EXAM_BANK`, `class_exams` (đang mở/nháp/đã đóng), `exam_paper_set_questions`
 *  - LOẠI TRỪ câu tự luận chấm tay (`isAutoGradableSpec === false`)
 *  - Gắn ánh xạ KC khớp với `enabledKcSet` và lịch sử lộ đáp án / từng làm của chính học viên
 */
export async function loadSafePracticeQuestionPool(db, scope, cls, eff, studentId) {
  const enabledKcKeys = Array.isArray(eff.enabled_kc_stable_keys) ? eff.enabled_kc_stable_keys : [];
  const enabledKcSet = new Set(enabledKcKeys);
  const kcList = Array.isArray(eff.taxonomy?.components) ? eff.taxonomy.components : [];
  const kcById = new Map(kcList.map((k) => [k.id, k]));
  const kcByKey = new Map(kcList.map((k) => [k.stable_key, k]));

  // SQL filter cứng chống rò rỉ câu thi
  const safeRows = await db
    .prepare(
      `SELECT qb.*
       FROM question_bank_items qb
       WHERE qb.course_id = ?
         AND qb.deleted_at IS NULL
         AND COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'TEACHING_BANK'
         AND COALESCE(qb.workflow_status, 'OFFICIAL') = 'OFFICIAL'
         AND NOT EXISTS (
           SELECT 1 FROM class_exam_questions ceq
           JOIN class_exams ce ON ce.id = ceq.exam_id
           WHERE ceq.bank_question_id = qb.id
             AND (ce.subject_class_id = ? OR ce.course_id = ?)
             AND COALESCE(ce.status, 'PUBLISHED') NOT IN ('CANCELLED', 'ARCHIVED')
         )
         AND NOT EXISTS (
           SELECT 1 FROM exam_paper_set_questions psq
           WHERE psq.bank_question_id = qb.id
         )
       ORDER BY qb.updated_at DESC, qb.id ASC`
    )
    .all(cls.course_id, cls.id, cls.course_id);

  if (safeRows.length === 0) return [];

  const qIds = safeRows.map((r) => r.id);
  const mapRows = await db
    .prepare(
      `SELECT * FROM knowledge_mappings
       WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
         AND confirmation_status = 'CONFIRMED'
         AND target_type IN ('QUESTION', 'QUESTION_CHILD')`
    )
    .all(scope.deploymentKey, scope.tenantKey, cls.course_id, eff.profile_version.id);

  const parentMapByQId = new Map();
  const childMapsByQId = new Map();
  for (const m of mapRows) {
    if (m.target_type === 'QUESTION') {
      parentMapByQId.set(m.target_id, m);
    } else if (m.target_type === 'QUESTION_CHILD') {
      const arr = childMapsByQId.get(m.target_id) || [];
      arr.push(m);
      childMapsByQId.set(m.target_id, arr);
    }
  }

  // Lịch sử đã làm & đã lộ đáp án của học viên với từng bank_question_id
  const historyRows = await db
    .prepare(
      `SELECT bank_question_id,
              COUNT(*) AS total_cnt,
              MAX(CASE WHEN answer_revealed = 1 THEN 1 ELSE 0 END) AS any_revealed,
              MAX(CASE WHEN is_correct = 1 THEN 1 ELSE 0 END) AS any_correct,
              MAX(occurred_at) AS last_occurred_at
       FROM learning_interactions
       WHERE deployment_key = ? AND tenant_key = ? AND student_id = ?
         AND bank_question_id IS NOT NULL AND is_effective_revision = 1
       GROUP BY bank_question_id`
    )
    .all(scope.deploymentKey, scope.tenantKey, studentId);

  const practiceRevealedRows = await db
    .prepare(
      `SELECT apsi.bank_question_id,
              COUNT(*) AS practice_cnt,
              MAX(CASE WHEN apsi.answer_revealed = 1 THEN 1 ELSE 0 END) AS any_revealed
       FROM adaptive_practice_session_items apsi
       JOIN adaptive_practice_sessions aps ON aps.id = apsi.session_id
       WHERE aps.deployment_key = ? AND aps.tenant_key = ? AND aps.student_id = ?
         AND apsi.status IN ('SUBMITTED', 'SKIPPED')
       GROUP BY apsi.bank_question_id`
    )
    .all(scope.deploymentKey, scope.tenantKey, studentId);

  const histMap = new Map();
  for (const h of historyRows) {
    histMap.set(h.bank_question_id, {
      seenCount: Number(h.total_cnt || 0),
      everRevealed: Number(h.any_revealed || 0) === 1,
      everCorrect: Number(h.any_correct || 0) === 1,
      lastOccurredAt: h.last_occurred_at || null,
    });
  }
  for (const p of practiceRevealedRows) {
    const cur = histMap.get(p.bank_question_id) || { seenCount: 0, everRevealed: false, everCorrect: false, lastOccurredAt: null };
    cur.seenCount += Number(p.practice_cnt || 0);
    if (Number(p.any_revealed || 0) === 1) cur.everRevealed = true;
    histMap.set(p.bank_question_id, cur);
  }

  const pool = [];
  for (const row of safeRows) {
    let spec;
    try {
      const liSnap = await buildQuestionLiSnapshot(db, scope, row, eff);
      spec = mapBankRowToPracticeSpec(row, liSnap);
    } catch {
      continue;
    }
    if (!isAutoGradableSpec(spec)) continue;

    const pMap = parentMapByQId.get(row.id) || null;
    const cMaps = childMapsByQId.get(row.id) || [];
    const parentDims = normalizeDimMap(safeJson(pMap?.dimensions_json, {}));
    const matchedKeys = new Set();
    const matchedDimsList = [{ ...parentDims }];

    let primaryKcId = pMap?.primary_kc_id || null;
    let primaryKcStableKey = pMap?.primary_kc_stable_key || null;

    if (primaryKcStableKey && (enabledKcSet.size === 0 || enabledKcSet.has(primaryKcStableKey))) {
      matchedKeys.add(primaryKcStableKey);
    }
    if (spec.question_type === 'QUESTION_GROUP' && Array.isArray(spec.child_questions)) {
      for (const cm of cMaps) {
        const cKey = cm.primary_kc_stable_key;
        if (cKey && (enabledKcSet.size === 0 || enabledKcSet.has(cKey))) {
          matchedKeys.add(cKey);
          if (!primaryKcStableKey) {
            primaryKcStableKey = cKey;
            primaryKcId = cm.primary_kc_id || null;
          }
        }
        matchedDimsList.push({ ...parentDims, ...normalizeDimMap(safeJson(cm.dimensions_json, {})) });
      }
    }

    if (matchedKeys.size === 0) continue;
    const primaryKcObj = (primaryKcStableKey ? kcByKey.get(primaryKcStableKey) : null) || (primaryKcId ? kcById.get(primaryKcId) : null);
    const mergedDims = matchedDimsList.reduce((acc, d) => ({ ...acc, ...d }), {});
    const hist = histMap.get(row.id) || { seenCount: 0, everRevealed: false, everCorrect: false, lastOccurredAt: null };

    pool.push({
      row,
      spec,
      primaryKcId: primaryKcObj?.id || primaryKcId || null,
      primaryKcStableKey: primaryKcObj?.stable_key || primaryKcStableKey || Array.from(matchedKeys)[0],
      kcKeys: matchedKeys,
      dimensions: mergedDims,
      dimensionsVariants: matchedDimsList,
      difficulty: String(row.difficulty || spec.difficulty || 'MEDIUM').toUpperCase(),
      history: hist,
    });
  }

  return pool;
}

function poolItemMatchesDimension(item, dimKey, dimValue) {
  if (!dimKey || !dimValue) return true;
  if (item.dimensions?.[dimKey] === dimValue) return true;
  return (item.dimensionsVariants || []).some((d) => d[dimKey] === dimValue);
}

function buildDiagnosticProgressMetrics(masteryView) {
  const kcs = masteryView?.knowledge_items || [];
  const totalKcs = kcs.length;
  const noEvidenceCount = kcs.filter((k) => (k.data_status || 'NO_EVIDENCE') === 'NO_EVIDENCE').length;
  return {
    totalKcs,
    noEvidenceCount,
    noEvidenceRatio: totalKcs > 0 ? noEvidenceCount / totalKcs : 1,
  };
}

function prioritizeKnowledgeComponents(kcItems, prereqEdges, questionCountByKc) {
  const byKcId = new Map(kcItems.map((k) => [k.kc_id, k]));
  const weakOrDevelopingKcIds = new Set(
    kcItems
      .filter(
        (k) =>
          (k.data_status === 'EVALUATED' && ['NOT_MASTERED', 'DEVELOPING'].includes(k.mastery_level_code)) ||
          (k.data_status === 'INSUFFICIENT_EVIDENCE' && ['NOT_MASTERED', 'DEVELOPING'].includes(k.preliminary_level_code))
      )
      .map((k) => k.kc_id)
  );

  // from_kc_id --(PREREQUISITE)--> to_kc_id: if to_kc is weak/developing and from_kc is NOT proficient/advanced -> boost from_kc
  const prereqBoostTargets = new Map();
  for (const edge of prereqEdges) {
    if (edge.relation_type !== 'PREREQUISITE' || !edge.to_kc_id) continue;
    if (!weakOrDevelopingKcIds.has(edge.to_kc_id)) continue;
    const fromKc = byKcId.get(edge.from_kc_id);
    const toKc = byKcId.get(edge.to_kc_id);
    if (!fromKc || !toKc) continue;
    const fromMastered = fromKc.data_status === 'EVALUATED' && ['PROFICIENT', 'ADVANCED'].includes(fromKc.mastery_level_code);
    if (fromMastered) continue;
    const arr = prereqBoostTargets.get(fromKc.kc_id) || [];
    arr.push(toKc.kc_name);
    prereqBoostTargets.set(fromKc.kc_id, arr);
  }

  const areas = [];
  for (const kc of kcItems) {
    const qCount = questionCountByKc.get(kc.kc_stable_key) || 0;
    const ds = kc.data_status || 'NO_EVIDENCE';
    const level = kc.mastery_level_code || 'INSUFFICIENT_DATA';
    const val = kc.metric_value !== null && kc.metric_value !== undefined ? Number(kc.metric_value) : null;
    const prereqFor = prereqBoostTargets.get(kc.kc_id) || [];

    const isWeak = ds === 'EVALUATED' && ['NOT_MASTERED', 'DEVELOPING', 'BASIC'].includes(level);
    const isInsufficient = ds === 'INSUFFICIENT_EVIDENCE';
    const isUnassessed = ds === 'NO_EVIDENCE' || ds === 'PENDING' || ds === 'STALE';

    if (prereqFor.length === 0 && !isWeak && !isInsufficient && !isUnassessed) continue;

    let priorityScore = 0;
    let reasonCode = 'UNASSESSED_KC';
    let reasonLabel = 'Chưa có bài làm ghi nhận ở chủ điểm này';

    if (level === 'NOT_MASTERED') {
      priorityScore = 90 + (val !== null ? (1 - val) * 10 : 5);
      reasonCode = 'WEAK_KC';
      reasonLabel = 'Cần củng cố dựa trên kết quả làm bài';
    } else if (level === 'DEVELOPING') {
      priorityScore = 78 + (val !== null ? (1 - val) * 10 : 4);
      reasonCode = 'DEVELOPING_KC';
      reasonLabel = 'Đang tiến bộ, nên luyện tập thêm để đạt vững';
    } else if (level === 'BASIC') {
      priorityScore = 62 + (val !== null ? (1 - val) * 8 : 3);
      reasonCode = 'REINFORCE_KC';
      reasonLabel = 'Mức cơ bản, có thể luyện nâng cao';
    } else if (isInsufficient) {
      priorityScore = 55;
      reasonCode = 'INSUFFICIENT_EVIDENCE';
      reasonLabel = 'Cần làm thêm câu hỏi để đánh giá đầy đủ';
    } else {
      priorityScore = 45;
      reasonCode = 'NO_EVIDENCE';
      reasonLabel = 'Chưa có bài làm ghi nhận ở chủ điểm này';
    }

    if (prereqFor.length > 0) {
      priorityScore += 40;
      reasonCode = 'PREREQUISITE_GAP';
      reasonLabel = `Kiến thức nền tảng cần nắm vững trước cho ${prereqFor.slice(0, 2).join(', ')}`;
    }

    areas.push({
      kc_id: kc.kc_id,
      kc_stable_key: kc.kc_stable_key,
      kc_name: kc.kc_name,
      group_stable_key: kc.group_stable_key,
      group_name: kc.group_name,
      data_status: ds,
      mastery_level_code: level,
      metric_value: val,
      eligible_evidence_count: Number(kc.eligible_evidence_count || 0),
      remaining_evidence_needed: Number(kc.remaining_evidence_needed || 0),
      priority_score: Math.round(priorityScore * 10) / 10,
      reason_code: reasonCode,
      reason_label: reasonLabel,
      available_question_count: qCount,
      prerequisite_for: prereqFor,
    });
  }

  areas.sort((a, b) => b.priority_score - a.priority_score || a.kc_name.localeCompare(b.kc_name, 'vi'));
  return areas;
}

async function loadPublishedLessonsWithProgress(db, scope, cls, studentId, eff) {
  let lessonsList = [];
  const snapCtx = await getClassCourseSnapshot(db, cls);
  if (snapCtx && Array.isArray(snapCtx.snapshot?.chapters) && Array.isArray(snapCtx.snapshot?.lessons)) {
    const chMap = new Map(snapCtx.snapshot.chapters.map((ch) => [ch.id, ch]));
    lessonsList = snapCtx.snapshot.lessons.map((l) => ({
      lesson_id: l.id,
      title: l.title,
      duration_minutes: Number(l.duration_minutes || 0),
      chapter_id: l.chapter_id,
      chapter_title: chMap.get(l.chapter_id)?.title || '',
      sort_order: Number(l.sort_order || 0),
    }));
  } else {
    const course = await db.prepare('SELECT id, status FROM courses WHERE id = ?').get(cls.course_id);
    if (course && course.status === 'PUBLISHED') {
      const chapters = await outline(db, cls.course_id, { publishedOnly: true });
      for (const ch of chapters) {
        for (const l of ch.lessons || []) {
          lessonsList.push({
            lesson_id: l.id,
            title: l.title,
            duration_minutes: Number(l.duration_minutes || 0),
            chapter_id: ch.id,
            chapter_title: ch.title || '',
            sort_order: Number(l.sort_order || 0),
          });
        }
      }
    }
  }
  if (lessonsList.length === 0) return [];

  const verKey = getClassContentVersionKey(cls);
  const progRows = await db
    .prepare(
      'SELECT lesson_id, status FROM lesson_progress WHERE student_id = ? AND subject_class_id = ? AND content_version_key = ?'
    )
    .all(studentId, cls.id, verKey);
  const progMap = new Map(progRows.map((r) => [r.lesson_id, r.status]));

  const lessonMaps = await db
    .prepare(
      `SELECT target_id, primary_kc_id, primary_kc_stable_key, related_kc_ids_json, related_kc_stable_keys_json
       FROM knowledge_mappings
       WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
         AND target_type = 'LESSON' AND confirmation_status = 'CONFIRMED'`
    )
    .all(scope.deploymentKey, scope.tenantKey, cls.course_id, eff.profile_version.id);

  const kcList = Array.isArray(eff.taxonomy?.components) ? eff.taxonomy.components : [];
  const kcById = new Map(kcList.map((k) => [k.id, k]));
  const mapByLessonId = new Map(lessonMaps.map((m) => [m.target_id, m]));

  return lessonsList.map((l) => {
    const km = mapByLessonId.get(l.lesson_id);
    const kcKeys = [];
    if (km?.primary_kc_stable_key) kcKeys.push(km.primary_kc_stable_key);
    const relKeys = safeJson(km?.related_kc_stable_keys_json, []);
    if (Array.isArray(relKeys)) {
      for (const rk of relKeys) if (rk && !kcKeys.includes(rk)) kcKeys.push(rk);
    } else {
      const relIds = safeJson(km?.related_kc_ids_json, []);
      if (Array.isArray(relIds)) {
        for (const rid of relIds) {
          const obj = kcById.get(rid);
          if (obj?.stable_key && !kcKeys.includes(obj.stable_key)) kcKeys.push(obj.stable_key);
        }
      }
    }
    return {
      ...l,
      progress_status: progMap.get(l.lesson_id) || 'NOT_STARTED',
      kc_stable_keys: kcKeys,
    };
  });
}

function buildRecommendedLessons(lessons, focusAreas, kcNameByKey, maxLessons = 5) {
  const focusByKey = new Map(focusAreas.map((f) => [f.kc_stable_key, f]));
  const scored = [];
  for (const les of lessons) {
    if (!les.kc_stable_keys || les.kc_stable_keys.length === 0) continue;
    let bestScore = 0;
    const matchedFocus = [];
    for (const k of les.kc_stable_keys) {
      const fa = focusByKey.get(k);
      if (fa) {
        matchedFocus.push(fa);
        if (fa.priority_score > bestScore) bestScore = fa.priority_score;
      }
    }
    if (matchedFocus.length === 0) continue;

    // Ưu tiên bài chưa hoàn thành (+25), rồi đang học (+12), đã hoàn thành (+0 để có thể ôn lại khi cần)
    const statusBoost = les.progress_status === 'COMPLETED' ? 0 : les.progress_status === 'IN_PROGRESS' ? 12 : 25;
    const totalScore = Math.round((bestScore + statusBoost + Math.min(8, matchedFocus.length * 2)) * 10) / 10;

    matchedFocus.sort((a, b) => b.priority_score - a.priority_score);
    const topFocus = matchedFocus[0];
    scored.push({
      lesson_id: les.lesson_id,
      title: les.title,
      chapter_title: les.chapter_title,
      duration_minutes: les.duration_minutes,
      progress_status: les.progress_status,
      priority_score: totalScore,
      target_kcs: les.kc_stable_keys.map((k) => ({
        kc_stable_key: k,
        kc_name: kcNameByKey.get(k) || k,
      })),
      reason_label:
        les.progress_status === 'COMPLETED'
          ? `Ôn tập lại: ${topFocus.reason_label}`
          : topFocus.reason_label,
    });
  }

  scored.sort((a, b) => b.priority_score - a.priority_score || a.title.localeCompare(b.title, 'vi'));
  return scored.slice(0, maxLessons);
}

function buildRecommendedDrills(focusAreas, masteryView, pool, defaultPracticeSize = 10) {
  const drills = [];
  const seenKeys = new Set();

  // 1. Bài luyện tổng hợp theo các chủ điểm ưu tiên hàng đầu
  const multiTargets = focusAreas.filter((f) => f.available_question_count > 0).slice(0, 4);
  if (multiTargets.length > 1) {
    const targetSet = new Set(multiTargets.map((f) => f.kc_stable_key));
    const countAvail = pool.filter((item) => Array.from(item.kcKeys).some((k) => targetSet.has(k))).length;
    if (countAvail > 0) {
      drills.push({
        drill_key: 'FOCUS_MIX',
        title: 'Luyện tập tổng hợp các chủ điểm ưu tiên',
        subtitle: multiTargets.map((t) => t.kc_name).slice(0, 3).join(' · '),
        reason_label: multiTargets[0].reason_label,
        target_kc_stable_keys: Array.from(targetSet),
        group_stable_key: null,
        dimension_key: null,
        dimension_value: null,
        recommended_question_count: Math.min(defaultPracticeSize, countAvail),
        available_question_count: countAvail,
      });
    }
  }

  // 2. Từng chủ điểm cụ thể có câu hỏi sẵn sàng
  for (const fa of focusAreas) {
    if (drills.length >= 6) break;
    if (fa.available_question_count <= 0) continue;
    if (seenKeys.has(fa.kc_stable_key)) continue;
    seenKeys.add(fa.kc_stable_key);
    drills.push({
      drill_key: `KC:${fa.kc_stable_key}`,
      title: `Luyện tập: ${fa.kc_name}`,
      subtitle: fa.group_name || 'Chủ điểm kiến thức',
      reason_label: fa.reason_label,
      target_kc_stable_keys: [fa.kc_stable_key],
      group_stable_key: fa.group_stable_key || null,
      dimension_key: null,
      dimension_value: null,
      recommended_question_count: Math.min(Math.max(3, Math.min(defaultPracticeSize, 8)), fa.available_question_count),
      available_question_count: fa.available_question_count,
    });
  }

  // 3. Gợi ý theo chiều phân loại (ví dụ Part yếu nếu Profile có khai báo dimensions)
  const dimBuckets = Object.values(masteryView?.by_dimension || {});
  for (const dimGroup of dimBuckets) {
    const dimKey = dimGroup.key || dimGroup.dimension_key;
    const dimItems = dimGroup.items || dimGroup.values || [];
    for (const valItem of dimItems) {
      if (drills.length >= 8) break;
      const obs = valItem.observed_score || valItem;
      const ratio = obs.observed_score_ratio ?? obs.metric_value ?? null;
      const ds = obs.data_status || 'NO_EVIDENCE';
      const needsWork =
        ds === 'INSUFFICIENT_EVIDENCE' ||
        (ds === 'EVALUATED' && ratio !== null && Number(ratio) < 0.7);
      if (!needsWork || !dimKey) continue;
      const availForDim = pool.filter((it) => poolItemMatchesDimension(it, dimKey, valItem.code)).length;
      if (availForDim <= 0) continue;
      drills.push({
        drill_key: `DIM:${dimKey}:${valItem.code}`,
        title: `Luyện tập ${valItem.label}`,
        subtitle: dimGroup.label,
        reason_label:
          ds === 'INSUFFICIENT_EVIDENCE'
            ? 'Bổ sung thêm bài làm để đánh giá đầy đủ hơn'
            : 'Tỷ lệ đúng ở phần này đang cần cải thiện',
        target_kc_stable_keys: [],
        group_stable_key: null,
        dimension_key: dimKey,
        dimension_value: valItem.code,
        recommended_question_count: Math.min(defaultPracticeSize, availForDim),
        available_question_count: availForDim,
      });
    }
  }

  return drills;
}

function parseSessionSummaryRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    session_kind: row.session_kind,
    status: row.status,
    title: row.title,
    target_kc_stable_keys: safeJson(row.target_kc_stable_keys_json, []),
    target_dimension: safeJson(row.target_dimension_json, {}),
    difficulty_strategy: row.difficulty_strategy || 'TARGET_ZONE',
    total_items: Number(row.total_items || 0),
    answered_items: Number(row.answered_items || 0),
    correct_items: Number(row.correct_items || 0),
    earned_points: Number(row.earned_points || 0),
    max_points: Number(row.max_points || 0),
    accuracy_pct:
      Number(row.answered_items || 0) > 0
        ? Math.round((Number(row.correct_items || 0) / Number(row.answered_items || 1)) * 1000) / 10
        : null,
    started_at: row.started_at,
    completed_at: row.completed_at || null,
    updated_at: row.updated_at,
  };
}

function serializeSessionItemForStudent(itemRow, sessionKind, { jwtSecret = null, studentId = null } = {}) {
  const rawSpec = safeJson(itemRow.question_snapshot_json, {});
  const isFinalItem = itemRow.status === 'SUBMITTED' || itemRow.status === 'SKIPPED';
  const shouldRevealAnswer = sessionKind === 'PRACTICE' && itemRow.status === 'SUBMITTED' && Number(itemRow.answer_revealed || 0) === 1;
  const shouldRevealExplanation = shouldRevealAnswer;

  const stripped = stripQuestionForStudent(rawSpec, {
    revealAnswer: shouldRevealAnswer,
    revealExplanation: shouldRevealExplanation,
  });
  const hydrated = hydrateQuestionMedia(stripped, jwtSecret, studentId);
  const savedGrade = isFinalItem && itemRow.grade_json ? safeJson(itemRow.grade_json, null) : null;
  const savedResp = isFinalItem && itemRow.response_json ? safeJson(itemRow.response_json, null) : null;

  let studentGrade = null;
  if (savedGrade) {
    studentGrade = {
      is_correct: savedGrade.is_correct === null || savedGrade.is_correct === undefined ? null : Boolean(savedGrade.is_correct),
      grading_status: savedGrade.grading_status || 'GRADED',
      earned_points: Number(savedGrade.earned_points || 0),
      max_points: Number(savedGrade.max_points || itemRow.max_points || 1),
      feedback: sessionKind === 'PRACTICE' ? (savedGrade.feedback || '') : 'Đã ghi nhận câu trả lời.',
      ...(shouldRevealAnswer ? { correct_answer: publicCorrectAnswer(rawSpec) } : {}),
      ...(shouldRevealExplanation && rawSpec.explanation ? { explanation: rawSpec.explanation } : {}),
    };
  }

  return {
    id: itemRow.id,
    item_order: Number(itemRow.item_order || 1),
    question_type: itemRow.question_type,
    primary_kc_stable_key: itemRow.primary_kc_stable_key || null,
    dimensions: safeJson(itemRow.dimensions_json, {}),
    selection_reason: itemRow.selection_reason || '',
    status: itemRow.status,
    max_points: Number(itemRow.max_points || 1),
    is_correct:
      itemRow.is_correct === null || itemRow.is_correct === undefined ? null : Number(itemRow.is_correct) === 1,
    earned_points:
      itemRow.earned_points === null || itemRow.earned_points === undefined ? null : Number(itemRow.earned_points),
    answer_revealed: Number(itemRow.answer_revealed || 0) === 1,
    response_time_ms:
      itemRow.response_time_ms === null || itemRow.response_time_ms === undefined ? null : Number(itemRow.response_time_ms),
    submitted_at: itemRow.submitted_at || null,
    question: hydrated,
    response: savedResp,
    grade: studentGrade,
  };
}

async function serializePracticeSessionForStudent(db, sessionRow, eff, { jwtSecret = null } = {}) {
  const itemRows = await db
    .prepare('SELECT * FROM adaptive_practice_session_items WHERE session_id = ? ORDER BY item_order ASC')
    .all(sessionRow.id);
  const kcList = Array.isArray(eff?.taxonomy?.components) ? eff.taxonomy.components : [];
  const kcNameByKey = new Map(kcList.map((k) => [k.stable_key, k.display_name || k.name]));
  const items = itemRows.map((row) => ({
    ...serializeSessionItemForStudent(row, sessionRow.session_kind, {
      jwtSecret,
      studentId: sessionRow.student_id,
    }),
    primary_kc_name: row.primary_kc_stable_key ? (kcNameByKey.get(row.primary_kc_stable_key) || row.primary_kc_stable_key) : null,
  }));

  const summary = parseSessionSummaryRow(sessionRow);
  return {
    ...summary,
    class_id: sessionRow.subject_class_id,
    course_id: sessionRow.course_id,
    profile_id: sessionRow.profile_id,
    profile_code: eff?.profile?.code || null,
    profile_name: eff?.profile?.name || null,
    dimensions_schema: eff?.profile_version?.dimensions_schema || [],
    result_summary: safeJson(sessionRow.result_summary_json, {}),
    items,
  };
}

function selectPracticeItems({
  pool,
  sessionKind,
  questionCount,
  masteryMapByKey,
  focusMapByKey,
  targetKcKeys = [],
  groupStableKey = null,
  dimensionKey = null,
  dimensionValue = null,
  kcList = [],
}) {
  const kcGroupByKey = new Map();
  const kcById = new Map(kcList.map((k) => [k.id, k]));
  for (const k of kcList) {
    if (!k.is_assessable) continue;
    const p = k.parent_id ? kcById.get(k.parent_id) : null;
    kcGroupByKey.set(k.stable_key, p ? p.stable_key : null);
  }

  let candidates = pool.filter((it) => {
    if (dimensionKey && dimensionValue && !poolItemMatchesDimension(it, dimensionKey, dimensionValue)) {
      return false;
    }
    if (groupStableKey) {
      const matchesGroup = Array.from(it.kcKeys).some((k) => kcGroupByKey.get(k) === groupStableKey);
      if (!matchesGroup) return false;
    }
    if (targetKcKeys.length > 0) {
      const targetSet = new Set(targetKcKeys);
      const matchesKc = Array.from(it.kcKeys).some((k) => targetSet.has(k));
      if (!matchesKc) return false;
    }
    return true;
  });

  if (candidates.length === 0) return [];

  if (sessionKind === 'DIAGNOSTIC') {
    // Round-robin phủ rộng theo từng chủ điểm & nhóm kiến thức
    const buckets = new Map();
    for (const c of candidates) {
      const key = c.primaryKcStableKey || 'GENERAL';
      const arr = buckets.get(key) || [];
      arr.push(c);
      buckets.set(key, arr);
    }
    const diffRank = (d) => {
      const idx = DIFFICULTY_FALLBACK_ORDER.indexOf(d);
      return idx === -1 ? 99 : idx;
    };
    for (const arr of buckets.values()) {
      arr.sort(
        (a, b) =>
          (a.history.everRevealed ? 1 : 0) - (b.history.everRevealed ? 1 : 0) ||
          a.history.seenCount - b.history.seenCount ||
          diffRank(a.difficulty) - diffRank(b.difficulty)
      );
    }
    const keys = Array.from(buckets.keys()).sort((a, b) => {
      const ga = kcGroupByKey.get(a) || '';
      const gb = kcGroupByKey.get(b) || '';
      return ga.localeCompare(gb) || a.localeCompare(b);
    });

    const picked = [];
    let progress = true;
    while (picked.length < questionCount && progress) {
      progress = false;
      for (const k of keys) {
        const arr = buckets.get(k);
        if (!arr || arr.length === 0) continue;
        const nextItem = arr.shift();
        picked.push({
          ...nextItem,
          targetDifficulty: 'MEDIUM',
          selectionReason: 'Đánh giá mức độ nắm vững ban đầu cho chủ điểm này',
        });
        progress = true;
        if (picked.length >= questionCount) break;
      }
    }
    return picked;
  }

  // PRACTICE: chọn câu theo độ ưu tiên KC, độ khó TARGET_ZONE và tránh lặp câu đã xem đáp án
  const targetSet = new Set(targetKcKeys);
  const scored = candidates.map((c) => {
    let bestFocus = null;
    for (const k of c.kcKeys) {
      if (targetSet.size > 0 && !targetSet.has(k)) continue;
      const fa = focusMapByKey.get(k);
      if (fa && (!bestFocus || fa.priority_score > bestFocus.priority_score)) bestFocus = fa;
    }
    if (!bestFocus && c.primaryKcStableKey) {
      bestFocus = focusMapByKey.get(c.primaryKcStableKey) || null;
    }
    const kcState = masteryMapByKey.get(bestFocus?.kc_stable_key || c.primaryKcStableKey) || null;
    const diffPref = selectTargetDifficultyOrder(kcState?.mastery_level_code, kcState?.data_status, 'PRACTICE');
    const diffIdx = diffPref.indexOf(c.difficulty);
    const diffScore = diffIdx === -1 ? 0 : (4 - diffIdx) * 8;

    let noveltyScore = 0;
    if (!c.history.everRevealed && c.history.seenCount === 0) noveltyScore = 100;
    else if (!c.history.everRevealed) noveltyScore = 50 - Math.min(40, c.history.seenCount * 10);
    else noveltyScore = -80;

    const focusScore = bestFocus ? bestFocus.priority_score * 0.4 : 0;
    return {
      ...c,
      targetDifficulty: diffPref[0] || 'MEDIUM',
      selectionReason: bestFocus?.reason_label || 'Luyện tập củng cố kiến thức đã chọn',
      _score: noveltyScore + diffScore + focusScore,
    };
  });

  scored.sort((a, b) => b._score - a._score || a.row.id.localeCompare(b.row.id));

  // Rải đều nhẹ giữa các KC nếu chọn tổng hợp nhiều KC để tránh dồn 100% vào 1 KC khi còn KC yếu khác
  if (targetKcKeys.length !== 1) {
    const picked = [];
    const usedIds = new Set();
    const countsByKc = new Map();
    while (picked.length < questionCount && usedIds.size < scored.length) {
      let bestIdx = -1;
      let bestAdjScore = -Infinity;
      for (let i = 0; i < scored.length; i += 1) {
        const cand = scored[i];
        if (usedIds.has(cand.row.id)) continue;
        const alreadyInKc = countsByKc.get(cand.primaryKcStableKey) || 0;
        const adj = cand._score - alreadyInKc * 18;
        if (adj > bestAdjScore) {
          bestAdjScore = adj;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      const chosen = scored[bestIdx];
      usedIds.add(chosen.row.id);
      countsByKc.set(chosen.primaryKcStableKey, (countsByKc.get(chosen.primaryKcStableKey) || 0) + 1);
      picked.push(chosen);
    }
    return picked;
  }

  return scored.slice(0, questionCount);
}

export async function getStudentLearningRecommendations(db, scope, { user, classId, evidenceScope = 'CLASS', silent = false }) {
  const { cls } = await requireStudentClassAccess(db, user, classId, { requireActive: false });
  const cfgCheck = await resolveEnabledStudentLiConfig(db, scope, cls, { silent });
  if (!cfgCheck.enabled) return cfgCheck.disabledPayload;

  const { eff } = cfgCheck;
  const normalizedScope = String(evidenceScope || '').toUpperCase() === 'PROFILE' ? 'PROFILE' : 'CLASS';
  const rawView = await getStudentMasteryView(db, scope, {
    studentId: user.id,
    classId: cls.id,
    courseId: cls.course_id,
    evidenceScope: normalizedScope,
    includeTimeline: false,
    includeEvidence: false,
  });
  const masteryView = sanitizeMasteryViewForStudent(rawView);
  if (!masteryView?.enabled) {
    return {
      enabled: false,
      student_view_enabled: false,
      diagnostic_enabled: false,
      recommendations_enabled: false,
      disabled_reason: masteryView?.disabled_reason || 'LEARNING_INTELLIGENCE_DISABLED',
    };
  }

  const pool = await loadSafePracticeQuestionPool(db, scope, cls, eff, user.id);
  const questionCountByKc = new Map();
  for (const item of pool) {
    for (const k of item.kcKeys) {
      questionCountByKc.set(k, (questionCountByKc.get(k) || 0) + 1);
    }
  }

  const prereqEdges = await db
    .prepare("SELECT from_kc_id, to_kc_id, relation_type FROM knowledge_relations WHERE taxonomy_id = ? AND relation_type = 'PREREQUISITE'")
    .all(eff.taxonomy.id);

  const focusAreas = prioritizeKnowledgeComponents(masteryView.knowledge_items || [], prereqEdges, questionCountByKc);

  const kcList = Array.isArray(eff.taxonomy?.components) ? eff.taxonomy.components : [];
  const kcNameByKey = new Map(kcList.map((k) => [k.stable_key, k.display_name || k.name]));

  const diagnosticEnabled = eff.enable_diagnostic !== false;
  const recommendationsEnabled = eff.enable_recommendations !== false;
  const recPolicy = eff.profile_version?.recommendation_policy || {};
  const maxLessons = clampInt(recPolicy.max_recommended_lessons, 1, 12, 5);
  const defaultPracticeSize = clampInt(recPolicy.default_practice_size, 3, 20, 10);

  const sessionRows = await db
    .prepare(
      `SELECT * FROM adaptive_practice_sessions
       WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND subject_class_id = ?
       ORDER BY started_at DESC`
    )
    .all(scope.deploymentKey, scope.tenantKey, user.id, cls.id);

  const diagActive = sessionRows.find((r) => r.session_kind === 'DIAGNOSTIC' && r.status === 'IN_PROGRESS') || null;
  const diagDone =
    sessionRows.find(
      (r) =>
        r.session_kind === 'DIAGNOSTIC' &&
        r.status === 'COMPLETED' &&
        r.profile_version_id === eff.profile_version.id
    ) || null;
  const practiceActive = sessionRows.find((r) => r.session_kind === 'PRACTICE' && r.status === 'IN_PROGRESS') || null;

  const diagMetrics = buildDiagnosticProgressMetrics(masteryView);
  let diagnosticStatus = 'OPTIONAL';
  if (!diagnosticEnabled) diagnosticStatus = 'DISABLED';
  else if (diagDone) diagnosticStatus = 'COMPLETED';
  else if (diagActive) diagnosticStatus = 'IN_PROGRESS';
  else if (pool.length === 0) diagnosticStatus = 'NO_QUESTIONS';
  else if (diagMetrics.noEvidenceRatio >= 0.5) diagnosticStatus = 'RECOMMENDED';

  const lessons = recommendationsEnabled ? await loadPublishedLessonsWithProgress(db, scope, cls, user.id, eff) : [];
  const recommendedLessons = recommendationsEnabled ? buildRecommendedLessons(lessons, focusAreas, kcNameByKey, maxLessons) : [];
  const recommendedDrills = recommendationsEnabled ? buildRecommendedDrills(focusAreas, masteryView, pool, defaultPracticeSize) : [];

  const availabilityByKc = {};
  for (const [k, cnt] of questionCountByKc.entries()) availabilityByKc[k] = cnt;

  return {
    enabled: true,
    student_view_enabled: true,
    diagnostic_enabled: diagnosticEnabled,
    recommendations_enabled: recommendationsEnabled,
    class_id: cls.id,
    course_id: cls.course_id,
    profile_id: eff.profile.id,
    profile_name: eff.profile.name,
    dimensions_schema: eff.profile_version?.dimensions_schema || [],
    available_safe_questions_count: pool.length,
    availability_by_kc: availabilityByKc,
    diagnostic: {
      status: diagnosticStatus,
      active_session_id: diagActive?.id || null,
      completed_session_id: diagDone?.id || null,
      completed_at: diagDone?.completed_at || null,
      available_question_count: pool.length,
      recommended_question_count: Math.min(Math.max(5, Math.min(12, defaultPracticeSize)), pool.length),
      no_evidence_ratio: Math.round(diagMetrics.noEvidenceRatio * 1000) / 10,
    },
    active_session: parseSessionSummaryRow(practiceActive || diagActive),
    focus_areas: focusAreas,
    recommended_lessons: recommendedLessons,
    recommended_drills: recommendedDrills,
    recent_sessions: sessionRows.slice(0, 8).map(parseSessionSummaryRow),
  };
}

export async function listStudentPracticeSessions(db, scope, { user, classId, limit = 15 }) {
  const { cls } = await requireStudentClassAccess(db, user, classId, { requireActive: false });
  const rows = await db
    .prepare(
      `SELECT * FROM adaptive_practice_sessions
       WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND subject_class_id = ?
       ORDER BY started_at DESC LIMIT ?`
    )
    .all(scope.deploymentKey, scope.tenantKey, user.id, cls.id, clampInt(limit, 1, 50, 15));
  return { items: rows.map(parseSessionSummaryRow) };
}

export async function createOrResumePracticeSession(db, scope, { user, classId, body = {}, jwtSecret = null }) {
  const { cls } = await requireStudentClassAccess(db, user, classId, { requireActive: true });
  const cfgCheck = await resolveEnabledStudentLiConfig(db, scope, cls, { silent: false });
  let eff = cfgCheck.eff;

  // Tự động cố định Effective Configuration Snapshot cho lớp khi bắt đầu phiên làm bài
  if (!eff.class_snapshot?.id) {
    await pinClassLiConfigSnapshot(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      classId: cls.id,
      actorId: user.id,
      reason: 'AUTO_PIN_ON_PRACTICE',
    });
    eff = await resolveEffectiveLiConfig(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      courseId: cls.course_id,
      classId: cls.id,
    });
  }

  const sessionKind = oneOf(body, 'session_kind', ['DIAGNOSTIC', 'PRACTICE'], { fallback: 'PRACTICE', label: 'loại phiên' });
  if (sessionKind === 'DIAGNOSTIC' && eff.enable_diagnostic === false) {
    fail(403, 'DIAGNOSTIC_DISABLED', 'Chức năng kiểm tra năng lực đầu vào chưa được bật cho lớp học này.');
  }
  if (sessionKind === 'PRACTICE' && eff.enable_recommendations === false) {
    fail(403, 'PRACTICE_DISABLED', 'Chức năng luyện tập thích ứng chưa được bật cho lớp học này.');
  }

  if (sessionKind === 'DIAGNOSTIC') {
    const completedDiag = await db
      .prepare(
        `SELECT * FROM adaptive_practice_sessions
         WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND subject_class_id = ?
           AND profile_version_id = ? AND session_kind = 'DIAGNOSTIC' AND status = 'COMPLETED'
         LIMIT 1`
      )
      .get(scope.deploymentKey, scope.tenantKey, user.id, cls.id, eff.profile_version.id);
    if (completedDiag) {
      fail(409, 'DIAGNOSTIC_ALREADY_COMPLETED', 'Bạn đã hoàn thành bài kiểm tra năng lực đầu vào của lớp học này.');
    }

    const activeDiag = await db
      .prepare(
        `SELECT * FROM adaptive_practice_sessions
         WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND subject_class_id = ?
           AND session_kind = 'DIAGNOSTIC' AND status = 'IN_PROGRESS'
         ORDER BY started_at DESC LIMIT 1`
      )
      .get(scope.deploymentKey, scope.tenantKey, user.id, cls.id);
    if (activeDiag) {
      return {
        created: false,
        session: await serializePracticeSessionForStudent(db, activeDiag, eff, { jwtSecret }),
      };
    }
  } else {
    const existingPractice = await db
      .prepare(
        `SELECT * FROM adaptive_practice_sessions
         WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND subject_class_id = ?
           AND session_kind = 'PRACTICE' AND status = 'IN_PROGRESS'
         ORDER BY started_at DESC LIMIT 1`
      )
      .get(scope.deploymentKey, scope.tenantKey, user.id, cls.id);

    if (existingPractice && body?.resume_existing === true) {
      return {
        created: false,
        session: await serializePracticeSessionForStudent(db, existingPractice, eff, { jwtSecret }),
      };
    }
    if (existingPractice && body?.abandon_active) {
      await db
        .prepare("UPDATE adaptive_practice_sessions SET status = 'ABANDONED', updated_at = ? WHERE id = ?")
        .run(nowIso(), existingPractice.id);
    }
  }

  const rawView = await getStudentMasteryView(db, scope, {
    studentId: user.id,
    classId: cls.id,
    courseId: cls.course_id,
    evidenceScope: 'CLASS',
    includeTimeline: false,
    includeEvidence: false,
  });
  const masteryView = sanitizeMasteryViewForStudent(rawView);

  const pool = await loadSafePracticeQuestionPool(db, scope, cls, eff, user.id);
  const questionCountByKc = new Map();
  for (const it of pool) {
    for (const k of it.kcKeys) questionCountByKc.set(k, (questionCountByKc.get(k) || 0) + 1);
  }
  const prereqEdges = await db
    .prepare("SELECT from_kc_id, to_kc_id, relation_type FROM knowledge_relations WHERE taxonomy_id = ? AND relation_type = 'PREREQUISITE'")
    .all(eff.taxonomy.id);
  const focusAreas = prioritizeKnowledgeComponents(masteryView?.knowledge_items || [], prereqEdges, questionCountByKc);
  const focusMapByKey = new Map(focusAreas.map((f) => [f.kc_stable_key, f]));
  const masteryMapByKey = new Map((masteryView?.knowledge_items || []).map((k) => [k.kc_stable_key, k]));

  const recPolicy = eff.profile_version?.recommendation_policy || {};
  const defaultSize = clampInt(recPolicy.default_practice_size, 3, 20, 10);
  const requestedCount =
    sessionKind === 'DIAGNOSTIC'
      ? clampInt(body?.question_count, 3, 25, Math.min(12, Math.max(5, defaultSize)))
      : clampInt(body?.question_count, 1, 20, defaultSize);

  const targetKcKeys = Array.isArray(body?.target_kc_stable_keys)
    ? body.target_kc_stable_keys.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  const groupStableKey = typeof body?.group_stable_key === 'string' && body.group_stable_key.trim() ? body.group_stable_key.trim() : null;
  const dimKey = typeof body?.dimension_key === 'string' && body.dimension_key.trim() ? body.dimension_key.trim() : null;
  const dimValue = typeof body?.dimension_value === 'string' && body.dimension_value.trim() ? body.dimension_value.trim() : null;

  const selected = selectPracticeItems({
    pool,
    sessionKind,
    questionCount: requestedCount,
    masteryMapByKey,
    focusMapByKey,
    targetKcKeys,
    groupStableKey,
    dimensionKey: dimKey,
    dimensionValue: dimValue,
    kcList: eff.taxonomy?.components || [],
  });

  if (selected.length === 0) {
    fail(
      422,
      'NO_SAFE_PRACTICE_QUESTIONS',
      'Chưa có câu hỏi luyện tập chính thức nào trong kho giảng dạy phù hợp với tiêu chí đã chọn.'
    );
  }

  const kcNameByKey = new Map((eff.taxonomy?.components || []).map((k) => [k.stable_key, k.display_name || k.name]));
  let title = typeof body?.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : '';
  if (!title) {
    if (sessionKind === 'DIAGNOSTIC') {
      title = `Kiểm tra năng lực đầu vào — ${cls.title}`;
    } else if (targetKcKeys.length === 1) {
      title = `Luyện tập: ${kcNameByKey.get(targetKcKeys[0]) || targetKcKeys[0]}`;
    } else if (dimValue) {
      title = `Luyện tập chuyên đề (${dimValue})`;
    } else {
      title = `Luyện tập cá nhân hóa — ${cls.title}`;
    }
  }

  const baselineSummary = {
    overall: masteryView?.overall || null,
    kc_states: Object.fromEntries(
      (masteryView?.knowledge_items || []).map((k) => [
        k.kc_stable_key,
        {
          kc_name: k.kc_name,
          group_name: k.group_name,
          metric_value: k.metric_value ?? null,
          data_status: k.data_status || 'NO_EVIDENCE',
          mastery_level_code: k.mastery_level_code || 'INSUFFICIENT_DATA',
          eligible_evidence_count: Number(k.eligible_evidence_count || 0),
          correct_evidence_count: Number(k.correct_evidence_count || 0),
          observed_score_ratio: k.observed_score_ratio ?? null,
        },
      ])
    ),
  };

  const totalMaxPoints = selected.reduce((s, it) => s + Number(it.spec.points || 1), 0);
  const now = nowIso();
  const sessionId = `aps_${crypto.randomBytes(6).toString('hex')}`;
  const effectiveTargetKcs =
    targetKcKeys.length > 0
      ? targetKcKeys
      : Array.from(new Set(selected.map((s) => s.primaryKcStableKey).filter(Boolean)));
  const targetDim = dimKey && dimValue ? { [dimKey]: dimValue } : {};

  await tx(db, async () => {
    await db
      .prepare(
        `INSERT INTO adaptive_practice_sessions (
           id, deployment_key, tenant_key, student_id, subject_class_id, course_id,
           class_config_snapshot_id, profile_id, profile_version_id, taxonomy_id,
           session_kind, status, title, target_kc_stable_keys_json, target_dimension_json,
           difficulty_strategy, total_items, answered_items, correct_items, earned_points, max_points,
           baseline_summary_json, result_summary_json, started_at, completed_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN_PROGRESS', ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, '{}', ?, NULL, ?)`
      )
      .run(
        sessionId,
        scope.deploymentKey,
        scope.tenantKey,
        user.id,
        cls.id,
        cls.course_id,
        eff.class_snapshot?.id || null,
        eff.profile.id,
        eff.profile_version.id,
        eff.taxonomy.id,
        sessionKind,
        title,
        JSON.stringify(effectiveTargetKcs),
        JSON.stringify(targetDim),
        String(recPolicy.difficulty_strategy || 'TARGET_ZONE'),
        selected.length,
        Math.round(totalMaxPoints * 100) / 100,
        JSON.stringify(baselineSummary),
        now,
        now
      );

    for (let i = 0; i < selected.length; i += 1) {
      const it = selected[i];
      const itemId = `apsi_${crypto.randomBytes(6).toString('hex')}`;
      await db
        .prepare(
          `INSERT INTO adaptive_practice_session_items (
             id, session_id, item_order, bank_question_id, question_version, question_type, difficulty,
             primary_kc_id, primary_kc_stable_key, dimensions_json, selection_reason, target_difficulty,
             prior_answer_revealed, question_snapshot_json, status, max_points
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
        )
        .run(
          itemId,
          sessionId,
          i + 1,
          it.row.id,
          Number(it.row.current_version || 1),
          it.spec.question_type,
          it.difficulty,
          it.primaryKcId,
          it.primaryKcStableKey,
          JSON.stringify(it.dimensions || {}),
          it.selectionReason || '',
          it.targetDifficulty || 'MEDIUM',
          it.history.everRevealed ? 1 : 0,
          JSON.stringify(it.spec),
          Number(it.spec.points || 1)
        );
    }
  });

  const createdRow = await db.prepare('SELECT * FROM adaptive_practice_sessions WHERE id = ?').get(sessionId);
  return {
    created: true,
    session: await serializePracticeSessionForStudent(db, createdRow, eff, { jwtSecret }),
  };
}

async function loadOwnedSessionAndValidate(db, scope, user, sessionId, { requireActiveClass = false } = {}) {
  const sessionRow = await db.prepare('SELECT * FROM adaptive_practice_sessions WHERE id = ?').get(sessionId);
  if (!sessionRow) fail(404, 'PRACTICE_SESSION_NOT_FOUND', 'Không tìm thấy phiên luyện tập.');
  if (
    sessionRow.deployment_key !== scope.deploymentKey ||
    sessionRow.tenant_key !== scope.tenantKey ||
    sessionRow.student_id !== user.id
  ) {
    fail(403, 'PRACTICE_SESSION_FORBIDDEN', 'Bạn không có quyền truy cập phiên luyện tập này.');
  }
  const { cls } = await requireStudentClassAccess(db, user, sessionRow.subject_class_id, { requireActive: requireActiveClass });
  const cfgCheck = await resolveEnabledStudentLiConfig(db, scope, cls, { silent: false });
  return { sessionRow, cls, eff: cfgCheck.eff };
}

export async function getPracticeSessionForStudent(db, scope, { user, sessionId, jwtSecret = null }) {
  const { sessionRow, eff } = await loadOwnedSessionAndValidate(db, scope, user, sessionId, { requireActiveClass: false });
  return await serializePracticeSessionForStudent(db, sessionRow, eff, { jwtSecret });
}

async function finalizePracticeSessionRecord(db, scope, user, sessionRow, cls, eff) {
  const now = nowIso();
  const afterRaw = await getStudentMasteryView(db, scope, {
    studentId: user.id,
    classId: cls.id,
    courseId: cls.course_id,
    evidenceScope: 'CLASS',
    includeTimeline: false,
    includeEvidence: false,
  });
  const afterView = sanitizeMasteryViewForStudent(afterRaw);
  const baseline = safeJson(sessionRow.baseline_summary_json, {});
  const beforeKcMap = baseline.kc_states || {};
  const sessionItems = await db
    .prepare('SELECT primary_kc_stable_key, status, is_correct, prior_answer_revealed FROM adaptive_practice_session_items WHERE session_id = ?')
    .all(sessionRow.id);
  const touchedKeys = new Set(sessionItems.map((r) => r.primary_kc_stable_key).filter(Boolean));
  const sessionStatsByKc = new Map();
  for (const r of sessionItems) {
    const key = r.primary_kc_stable_key;
    if (!key) continue;
    const st = sessionStatsByKc.get(key) || {
      session_total_items: 0,
      session_answered_count: 0,
      session_correct_count: 0,
      session_excluded_revealed_count: 0,
    };
    st.session_total_items += 1;
    if (r.status === 'SUBMITTED') {
      st.session_answered_count += 1;
      if (Number(r.is_correct) === 1) st.session_correct_count += 1;
      if (Number(r.prior_answer_revealed) === 1) st.session_excluded_revealed_count += 1;
    }
    sessionStatsByKc.set(key, st);
  }

  const kcChanges = [];
  for (const afterKc of afterView?.knowledge_items || []) {
    const beforeKc = beforeKcMap[afterKc.kc_stable_key] || {
      metric_value: null,
      data_status: 'NO_EVIDENCE',
      mastery_level_code: 'INSUFFICIENT_DATA',
      eligible_evidence_count: 0,
      correct_evidence_count: 0,
    };
    const isTouched = touchedKeys.has(afterKc.kc_stable_key);
    const valChanged = beforeKc.metric_value !== afterKc.metric_value;
    const statusChanged = beforeKc.data_status !== afterKc.data_status;
    if (!isTouched && !valChanged && !statusChanged) continue;

    const delta =
      beforeKc.metric_value !== null && beforeKc.metric_value !== undefined && afterKc.metric_value !== null && afterKc.metric_value !== undefined
        ? Math.round((Number(afterKc.metric_value) - Number(beforeKc.metric_value)) * 1000) / 1000
        : null;
    const sessKc = sessionStatsByKc.get(afterKc.kc_stable_key) || {
      session_total_items: 0,
      session_answered_count: 0,
      session_correct_count: 0,
      session_excluded_revealed_count: 0,
    };
    kcChanges.push({
      kc_stable_key: afterKc.kc_stable_key,
      kc_name: afterKc.kc_name,
      group_name: afterKc.group_name,
      before_value: beforeKc.metric_value ?? null,
      after_value: afterKc.metric_value ?? null,
      delta,
      before_level_code: beforeKc.mastery_level_code || 'INSUFFICIENT_DATA',
      after_level_code: afterKc.mastery_level_code || 'INSUFFICIENT_DATA',
      before_data_status: beforeKc.data_status || 'NO_EVIDENCE',
      after_data_status: afterKc.data_status || 'NO_EVIDENCE',
      before_evidence_count: Number(beforeKc.eligible_evidence_count || 0),
      after_evidence_count: Number(afterKc.eligible_evidence_count || 0),
      after_correct_count: Number(afterKc.correct_evidence_count || 0),
      ...sessKc,
    });
  }

  const resultSummary = {
    overall_before: baseline.overall || null,
    overall_after: afterView?.overall || null,
    kc_changes: kcChanges,
  };

  await db
    .prepare(
      `UPDATE adaptive_practice_sessions
       SET status = 'COMPLETED', result_summary_json = ?, completed_at = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(JSON.stringify(resultSummary), now, now, sessionRow.id);
}

export async function submitPracticeSessionAnswer(db, scope, { user, sessionId, body = {}, jwtSecret = null }) {
  const { sessionRow, cls, eff } = await loadOwnedSessionAndValidate(db, scope, user, sessionId, { requireActiveClass: true });
  if (sessionRow.status !== 'IN_PROGRESS') {
    fail(409, 'SESSION_ALREADY_CLOSED', 'Phiên luyện tập này đã kết thúc.');
  }
  if (sessionRow.session_kind === 'DIAGNOSTIC' && eff.enable_diagnostic === false) {
    fail(403, 'DIAGNOSTIC_DISABLED', 'Chức năng kiểm tra năng lực đầu vào đang tạm tắt.');
  }
  if (sessionRow.session_kind === 'PRACTICE' && eff.enable_recommendations === false) {
    fail(403, 'PRACTICE_DISABLED', 'Chức năng luyện tập thích ứng đang tạm tắt.');
  }

  const existingItems = await db
    .prepare('SELECT * FROM adaptive_practice_session_items WHERE session_id = ? ORDER BY item_order ASC')
    .all(sessionRow.id);
  const itemById = new Map(existingItems.map((it) => [it.id, it]));

  const submissions = [];
  if (body?.item_id) {
    const it = itemById.get(String(body.item_id));
    if (!it) fail(404, 'SESSION_ITEM_NOT_FOUND', 'Không tìm thấy câu hỏi trong phiên luyện tập.');
    if (it.status !== 'PENDING') {
      fail(409, 'ITEM_ALREADY_SUBMITTED', 'Câu hỏi này đã được nộp trước đó.');
    }
    submissions.push({
      item: it,
      rawResponse: body.response && typeof body.response === 'object' ? body.response : {},
      skip: Boolean(body.skip),
      responseTimeMs:
        body.response_time_ms !== undefined && body.response_time_ms !== null && Number.isFinite(Number(body.response_time_ms))
          ? Math.max(0, Math.round(Number(body.response_time_ms)))
          : null,
    });
  } else if (body?.answers && typeof body.answers === 'object') {
    for (const [itemId, rawResp] of Object.entries(body.answers)) {
      const it = itemById.get(String(itemId));
      if (!it) continue;
      if (it.status !== 'PENDING') {
        fail(409, 'ITEM_ALREADY_SUBMITTED', 'Có câu hỏi đã được nộp trước đó.');
      }
      const isObj = rawResp && typeof rawResp === 'object';
      submissions.push({
        item: it,
        rawResponse: isObj ? (rawResp.response || rawResp) : {},
        skip: Boolean(isObj && rawResp.skip),
        responseTimeMs:
          isObj && rawResp.response_time_ms !== undefined && Number.isFinite(Number(rawResp.response_time_ms))
            ? Math.max(0, Math.round(Number(rawResp.response_time_ms)))
            : null,
      });
    }
  } else {
    fail(422, 'ITEM_REQUIRED', 'Vui lòng chọn câu hỏi và gửi câu trả lời.');
  }

  const now = nowIso();
  const gradedEntries = [];

  for (const sub of submissions) {
    const spec = safeJson(sub.item.question_snapshot_json, {});
    const isGroup = spec.question_type === 'QUESTION_GROUP' && Array.isArray(spec.child_questions) && spec.child_questions.length > 0;
    const isEmpty =
      sub.skip ||
      (isGroup
        ? spec.child_questions.every((cq) =>
            isQuestionResponseEmpty(cq.question_type, sub.rawResponse?.children?.[cq.id] || {}, {})
          )
        : isQuestionResponseEmpty(spec.question_type, sub.rawResponse, {}));

    if (isEmpty) {
      gradedEntries.push({
        item: sub.item,
        spec,
        rawResponse: sub.rawResponse,
        status: 'SKIPPED',
        grade: {
          is_correct: null,
          grading_status: 'GRADED',
          earned_points: 0,
          max_points: Number(spec.points || sub.item.max_points || 1),
          feedback: 'Đã bỏ qua câu hỏi này.',
          normalized_response: {},
        },
        isCorrectSql: null,
        earnedPoints: 0,
        answerRevealedSql: 0,
        responseTimeMs: sub.responseTimeMs,
      });
      continue;
    }

    const grade = gradeQuestionResponse(spec, sub.rawResponse);
    gradedEntries.push({
      item: sub.item,
      spec,
      rawResponse: sub.rawResponse,
      status: 'SUBMITTED',
      grade,
      isCorrectSql: grade.is_correct ? 1 : 0,
      earnedPoints: Number(grade.earned_points || 0),
      // CHỈ tiết lộ đáp án sau khi nộp ở phiên PRACTICE; DIAGNOSTIC giữ kín
      answerRevealedSql: sessionRow.session_kind === 'PRACTICE' ? 1 : 0,
      responseTimeMs: sub.responseTimeMs,
    });
  }

  // Ghi DB trong transaction; KHÔNG gọi Outbox/AI HTTP bên trong tx()!
  await tx(db, async () => {
    for (const g of gradedEntries) {
      await db
        .prepare(
          `UPDATE adaptive_practice_session_items
           SET status = ?, response_json = ?, grade_json = ?, is_correct = ?,
               earned_points = ?, response_time_ms = ?, answer_revealed = ?, submitted_at = ?
           WHERE id = ? AND status = 'PENDING'`
        )
        .run(
          g.status,
          JSON.stringify(g.rawResponse || {}),
          JSON.stringify(g.grade),
          g.isCorrectSql,
          g.earnedPoints,
          g.responseTimeMs,
          g.answerRevealedSql,
          now,
          g.item.id
        );
    }

    const agg = await db
      .prepare(
        `SELECT COUNT(*) AS answered_cnt,
                SUM(CASE WHEN is_correct = 1 THEN 1 ELSE 0 END) AS correct_cnt,
                SUM(COALESCE(earned_points, 0)) AS earned_sum
         FROM adaptive_practice_session_items
         WHERE session_id = ? AND status IN ('SUBMITTED', 'SKIPPED')`
      )
      .get(sessionRow.id);

    await db
      .prepare(
        `UPDATE adaptive_practice_sessions
         SET answered_items = ?, correct_items = ?, earned_points = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        Number(agg?.answered_cnt || 0),
        Number(agg?.correct_cnt || 0),
        Math.round(Number(agg?.earned_sum || 0) * 100) / 100,
        now,
        sessionRow.id
      );
  });

  // Thu thập Learning Interactions + BKT/Outbox NGOÀI transaction
  for (const g of gradedEntries) {
    await collectPracticeSessionInteraction(db, {
      user,
      cls,
      session: sessionRow,
      item: g.item,
      spec: g.spec,
      grade: g.grade,
      rawResponse: g.rawResponse,
      priorAnswerRevealed: Number(g.item.prior_answer_revealed || 0) === 1,
      responseTimeMs: g.responseTimeMs,
      occurredAt: now,
    });
  }

  let updatedSession = await db.prepare('SELECT * FROM adaptive_practice_sessions WHERE id = ?').get(sessionRow.id);
  const allHandled = Number(updatedSession.answered_items || 0) >= Number(updatedSession.total_items || 0);
  if (body?.finish === true || (allHandled && body?.auto_complete === true)) {
    await finalizePracticeSessionRecord(db, scope, user, updatedSession, cls, eff);
    updatedSession = await db.prepare('SELECT * FROM adaptive_practice_sessions WHERE id = ?').get(sessionRow.id);
  }

  const serializedSession = await serializePracticeSessionForStudent(db, updatedSession, eff, { jwtSecret });
  const submittedItemIds = new Set(gradedEntries.map((g) => g.item.id));
  const submittedItems = serializedSession.items.filter((it) => submittedItemIds.has(it.id));

  return {
    session: serializedSession,
    submitted_items: submittedItems,
  };
}

export async function completePracticeSession(db, scope, { user, sessionId, body = {}, jwtSecret = null }) {
  const { sessionRow, cls, eff } = await loadOwnedSessionAndValidate(db, scope, user, sessionId, { requireActiveClass: true });
  const action = oneOf(body, 'action', ['COMPLETE', 'ABANDON'], { fallback: 'COMPLETE', label: 'hành động' });

  if (sessionRow.status !== 'IN_PROGRESS') {
    if (action === 'COMPLETE' && sessionRow.status === 'COMPLETED') {
      return await serializePracticeSessionForStudent(db, sessionRow, eff, { jwtSecret });
    }
    fail(409, 'SESSION_ALREADY_CLOSED', 'Phiên luyện tập này đã kết thúc.');
  }

  if (action === 'ABANDON') {
    await db
      .prepare("UPDATE adaptive_practice_sessions SET status = 'ABANDONED', updated_at = ? WHERE id = ?")
      .run(nowIso(), sessionRow.id);
    const abandoned = await db.prepare('SELECT * FROM adaptive_practice_sessions WHERE id = ?').get(sessionRow.id);
    return await serializePracticeSessionForStudent(db, abandoned, eff, { jwtSecret });
  }

  if (sessionRow.session_kind === 'DIAGNOSTIC' && eff.enable_diagnostic === false) {
    fail(403, 'DIAGNOSTIC_DISABLED', 'Chức năng kiểm tra năng lực đầu vào đang tạm tắt.');
  }
  if (sessionRow.session_kind === 'PRACTICE' && eff.enable_recommendations === false) {
    fail(403, 'PRACTICE_DISABLED', 'Chức năng luyện tập thích ứng đang tạm tắt.');
  }

  await finalizePracticeSessionRecord(db, scope, user, sessionRow, cls, eff);
  const completed = await db.prepare('SELECT * FROM adaptive_practice_sessions WHERE id = ?').get(sessionRow.id);
  return await serializePracticeSessionForStudent(db, completed, eff, { jwtSecret });
}
