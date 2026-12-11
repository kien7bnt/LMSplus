/**
 * LMSPLUS — Engine Đánh giá, Tổng hợp, Chốt & Truy xuất Chuẩn đầu ra (Đào tạo ngắn hạn).
 *
 * Nguyên tắc cốt lõi:
 *  - Chỉ sử dụng học liệu thực tế đã triển khai tại lớp môn học (PUBLISHED / CLOSED).
 *  - Phân biệt rõ 0 điểm vs chưa có điểm / chờ chấm (không quy điểm chưa chấm thành 0).
 *  - Chống cộng trùng giữa bài kiểm tra/bài tập với câu hỏi bên trong, và giữa đầu điểm với thành phần con.
 *  - Kết quả đã chốt bất biến; phát hiện Source Drift thay vì tự động ghi đè.
 *  - Đa lớp cùng môn hoặc thiếu môn tự chọn theo quy tắc ALL -> INSUFFICIENT_DATA + cảnh báo rõ ràng.
 */

import crypto from 'node:crypto';
import { compareVietnameseName, fail, nowIso, oneOf, text, tx } from './http.mjs';
import {
  classRole,
  hasOutcomePermission,
  isAdmin,
  isHeadOfDepartment,
  isInstructor,
  isStaff,
  isStudent,
  requireOutcomePermission,
  safeJson,
  sameDept,
} from './scope.mjs';

const VALID_OUTCOME_RESULTS = ['NOT_EVALUATED', 'INSUFFICIENT_DATA', 'PASSED', 'FAILED'];
const VALID_MANUAL_STATUSES = ['NOT_EVALUATED', 'PASSED', 'FAILED'];

function round2(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function makeUuid(prefix = 'res') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

/** Tải cấu hình Chuẩn đầu ra hiệu lực cho một Lớp môn học (ưu tiên `cohort_outcome_configs`). */
export async function resolveClassOutcomesContext(db, cls) {
  const lock = await db.prepare('SELECT * FROM class_outcome_locks WHERE subject_class_id = ?').get(cls.id);
  const effectiveLock = lock || { subject_class_id: cls.id, status: 'OPEN', finalized_at: null, finalized_by_name: null, reopen_reason: '' };

  if (cls.cohort_id) {
    const cfg = await db.prepare('SELECT * FROM cohort_outcome_configs WHERE cohort_id = ?').get(cls.cohort_id);
    if (cfg) {
      const allSub = safeJson(cfg.subject_outcomes_json, []);
      const allLinks = safeJson(cfg.assessment_links_json, []);
      const outcomes = allSub.filter((o) => o.course_id === cls.course_id);
      const baseLinks = allLinks.filter((l) => l.course_id === cls.course_id);

      // Gộp thêm liên kết học liệu cấp lớp (CLASS_EXAM / CLASS_ASSIGNMENT) phát sinh trong quá trình giảng dạy
      const aliasMap = new Map();
      for (const o of outcomes) {
        aliasMap.set(o.id, o.id);
        if (o.snapshot_id) aliasMap.set(o.snapshot_id, o.id);
        if (o.source_clo_id) aliasMap.set(o.source_clo_id, o.id);
      }
      const clsExamIds = (await db.prepare('SELECT id FROM class_exams WHERE subject_class_id = ?').all(cls.id)).map((r) => r.id);
      const clsAssignIds = (await db.prepare('SELECT id FROM class_assignments WHERE subject_class_id = ?').all(cls.id)).map((r) => r.id);
      const liveClassSourceIds = [...clsExamIds, ...clsAssignIds];
      const merged = [...baseLinks];
      const seen = new Set(merged.map((l) => `${l.outcome_id}:${l.source_type}:${l.source_id}`));
      if (liveClassSourceIds.length > 0 && outcomes.length > 0) {
        const liveClassLinks = await db
          .prepare(
            `SELECT outcome_id, course_id, source_type, source_id
             FROM outcome_assessment_links
             WHERE source_type IN ('CLASS_EXAM', 'CLASS_ASSIGNMENT')
               AND source_id IN (${liveClassSourceIds.map(() => '?').join(',')})`
          )
          .all(...liveClassSourceIds);
        for (const l of liveClassLinks) {
          const canonId = aliasMap.get(l.outcome_id);
          if (!canonId) continue;
          const key = `${canonId}:${l.source_type}:${l.source_id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push({
            outcome_id: canonId,
            course_id: cls.course_id,
            source_type: l.source_type,
            source_id: l.source_id,
          });
        }
      }

      return {
        has_outcomes: outcomes.length > 0,
        source: 'COHORT_SNAPSHOT',
        cohort_config: cfg,
        outcomes,
        assessment_links: merged,
        lock: effectiveLock,
      };
    }
  }

  // Fallback tương thích dữ liệu cũ chưa có cohort_outcome_configs hoặc lớp độc lập
  let rawClos = [];
  if (cls.course_id) {
    if (cls.course_version_id) {
      rawClos = await db
        .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id = ? ORDER BY sort_order ASC, code ASC')
        .all(cls.course_id, cls.course_version_id);
    }
    if (rawClos.length === 0) {
      rawClos = await db
        .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order ASC, code ASC')
        .all(cls.course_id);
    }
  }

  const allCloIds = [...new Set(rawClos.flatMap((c) => [c.id, c.source_clo_id]).filter(Boolean))];
  const rawLinks = allCloIds.length > 0
    ? await db.prepare(`SELECT * FROM outcome_assessment_links WHERE outcome_id IN (${allCloIds.map(() => '?').join(',')})`).all(...allCloIds)
    : [];

  const aliasToCanonical = new Map();
  const outcomes = rawClos.map((c) => {
    const canonicalId = c.source_clo_id || c.id;
    aliasToCanonical.set(c.id, canonicalId);
    if (c.source_clo_id) aliasToCanonical.set(c.source_clo_id, canonicalId);
    const displayName = c.title && c.title !== c.code ? c.title : (c.description || c.code);
    return {
      id: canonicalId,
      snapshot_id: c.id,
      source_clo_id: c.source_clo_id || null,
      course_id: c.course_id,
      code: c.code,
      title: c.title || c.code,
      name: displayName,
      description: c.description || '',
      group_id: c.group_id || null,
      eval_method: c.eval_method || null,
      pass_threshold_pct: c.pass_threshold_pct !== null && c.pass_threshold_pct !== undefined ? Number(c.pass_threshold_pct) : null,
      is_required: c.is_required === null || c.is_required === undefined ? null : Boolean(c.is_required),
      status: c.status || 'ACTIVE',
      sort_order: Number(c.sort_order || 10),
      is_legacy_unconfigured: !c.eval_method,
    };
  });

  const seenLink = new Set();
  const assessmentLinks = [];
  for (const l of rawLinks) {
    const cid = aliasToCanonical.get(l.outcome_id) || l.outcome_id;
    const k = `${cid}:${l.source_type}:${l.source_id}`;
    if (seenLink.has(k)) continue;
    seenLink.add(k);
    assessmentLinks.push({
      outcome_id: cid,
      course_id: cls.course_id,
      source_type: l.source_type,
      source_id: l.source_id,
    });
  }

  return {
    has_outcomes: outcomes.length > 0,
    source: cls.course_version_id ? 'COURSE_VERSION_FALLBACK' : 'LIVE_DRAFT_FALLBACK',
    cohort_config: null,
    outcomes,
    assessment_links: assessmentLinks,
    lock: effectiveLock,
  };
}

/** Kiểm tra học viên bị trùng >= 2 lớp môn đang ACTIVE cho cùng môn trong 1 khóa học. */
export async function detectMultiActiveClassConflicts(db, cohortId, courseId, studentIds = null) {
  if (!cohortId || !courseId) return new Map();
  const rows = await db
    .prepare(
      `SELECT ce.student_id, sc.id AS class_id, sc.code AS class_code
       FROM class_enrollments ce
       JOIN subject_classes sc ON sc.id = ce.subject_class_id
       WHERE sc.cohort_id = ? AND sc.course_id = ? AND sc.status NOT IN ('ARCHIVED', 'CANCELLED')
         AND ce.status = 'ACTIVE'`
    )
    .all(cohortId, courseId);
  const byStudent = new Map();
  for (const r of rows) {
    if (studentIds && !studentIds.includes(r.student_id)) continue;
    const arr = byStudent.get(r.student_id) || [];
    arr.push({ class_id: r.class_id, class_code: r.class_code });
    byStudent.set(r.student_id, arr);
  }
  const conflicts = new Map();
  for (const [sid, list] of byStudent.entries()) {
    if (list.length > 1) conflicts.set(sid, list);
  }
  return conflicts;
}

/** Chọn tập lượt thi chính thức theo `scoring_policy` (`HIGHEST`, `LATEST`, `AVERAGE`). */
function pickOfficialExamAttempts(submittedAttempts, policy = 'HIGHEST') {
  if (!submittedAttempts || submittedAttempts.length === 0) return [];
  if (policy === 'LATEST') {
    const sorted = [...submittedAttempts].sort((a, b) => Number(b.attempt_number || 0) - Number(a.attempt_number || 0));
    return [sorted[0]];
  }
  if (policy === 'AVERAGE') {
    return submittedAttempts;
  }
  // HIGHEST
  const sorted = [...submittedAttempts].sort(
    (a, b) => Number(b.total_score || 0) - Number(a.total_score || 0) || Number(b.attempt_number || 0) - Number(a.attempt_number || 0)
  );
  return [sorted[0]];
}

/**
 * Đánh giá điểm tự động cho 1 học viên & 1 chuẩn đầu ra `SCORE`.
 * Áp dụng đầy đủ: phân biệt 0 điểm với chưa chấm, chỉ lấy bài triển khai ở lớp,
 * chống cộng trùng câu hỏi <-> bài kiểm tra/bài tập <-> đầu điểm môn học.
 */
function computeAutoScoreOutcomeForStudent({
  outcome,
  links,
  studentId,
  deployedExams,
  examQuestionsByExamId,
  examAttemptsByExamStudent,
  deployedAssignments,
  assignSubsByAssignStudent,
  gradebookByTypeIdStudent,
  courseComponents,
  multiClassConflict,
}) {
  if (multiClassConflict && multiClassConflict.length > 1) {
    return {
      status: 'INSUFFICIENT_DATA',
      computed_pct: null,
      earned_points: null,
      max_points: null,
      breakdown: [],
      config_warning: `Học viên đang tham gia đồng thời ${multiClassConflict.length} lớp môn học này (${multiClassConflict.map((c) => c.class_code).join(', ')}). Chưa xác định kết quả chính thức.`,
    };
  }

  if (outcome.is_legacy_unconfigured || !outcome.eval_method) {
    return {
      status: 'NOT_EVALUATED',
      computed_pct: null,
      earned_points: null,
      max_points: null,
      breakdown: [],
      config_warning: 'Chuẩn đầu ra cũ chưa cấu hình phương thức và ngưỡng đạt.',
    };
  }

  if (!links || links.length === 0) {
    return {
      status: 'NOT_EVALUATED',
      computed_pct: null,
      earned_points: null,
      max_points: null,
      breakdown: [],
      config_warning: 'Chưa liên kết nguồn đánh giá tự động.',
    };
  }

  const directBankQuestionIds = new Set(links.filter((l) => l.source_type === 'QUESTION').map((l) => l.source_id));
  const directExamIds = new Set(links.filter((l) => l.source_type === 'CLASS_EXAM').map((l) => l.source_id));
  const templateExamIds = new Set(links.filter((l) => l.source_type === 'EXAM').map((l) => l.source_id));
  const directAssignIds = new Set(links.filter((l) => l.source_type === 'CLASS_ASSIGNMENT').map((l) => l.source_id));
  const bankAssignIds = new Set(links.filter((l) => l.source_type === 'ASSIGNMENT').map((l) => l.source_id));
  const linkedCompIds = new Set(links.filter((l) => l.source_type === 'COMPONENT').map((l) => l.source_id));

  for (const ex of deployedExams) {
    if (ex.source_template_id && templateExamIds.has(ex.source_template_id)) {
      directExamIds.add(ex.id);
    }
  }
  for (const asg of deployedAssignments) {
    if (asg.assignment_bank_item_id && bankAssignIds.has(asg.assignment_bank_item_id)) {
      directAssignIds.add(asg.id);
    }
  }

  const units = [];
  const warnings = [];
  const coveredExamIdsByQuestions = new Set();
  const coveredAssignIdsByQuestions = new Set();
  const countedExamIds = new Set();
  const countedAssignIds = new Set();

  // 1. Câu hỏi ngân hàng được gắn trực tiếp trong các bài kiểm tra đã triển khai
  if (directBankQuestionIds.size > 0) {
    for (const ex of deployedExams) {
      const qs = (examQuestionsByExamId.get(ex.id) || []).filter(
        (q) => q.bank_question_id && directBankQuestionIds.has(q.bank_question_id)
      );
      if (qs.length === 0) continue;
      coveredExamIdsByQuestions.add(ex.id);

      const attempts = examAttemptsByExamStudent.get(`${ex.id}:${studentId}`) || [];
      const officialAttempts = pickOfficialExamAttempts(attempts, ex.scoring_policy || 'HIGHEST');

      for (const q of qs) {
        const spec = safeJson(q.question_snapshot_json, {});
        const maxPts = Number(q.points ?? spec.points ?? 1);
        if (maxPts <= 0) {
          warnings.push(`Câu hỏi trong "${ex.title}" có điểm tối đa không hợp lệ (<= 0).`);
          continue;
        }
        if (officialAttempts.length === 0) {
          units.push({
            source_type: 'QUESTION',
            source_id: q.bank_question_id,
            parent_title: ex.title,
            title: String(spec.prompt || 'Câu hỏi kiểm tra').slice(0, 90),
            earned_points: null,
            max_points: maxPts,
            score_state: 'MISSING',
          });
          continue;
        }
        // Với randomized pool: tìm lượt thi có câu hỏi này trong item_grades hoặc all if non-pool
        const matchingAttempts = ex.is_randomized_pool
          ? officialAttempts.filter((a) => safeJson(a.item_grades_json, {})[q.id] !== undefined)
          : officialAttempts;
        if (matchingAttempts.length === 0) {
          if (ex.is_randomized_pool) {
            // Học viên làm đề ngẫu nhiên không rút trúng câu này -> không coi là 0 điểm nếu đề không giao câu này
            continue;
          }
        }
        const checkPool = matchingAttempts.length > 0 ? matchingAttempts : officialAttempts;
        let allGraded = true;
        const earnedVals = [];
        for (const att of checkPool) {
          const ig = safeJson(att.item_grades_json, {})[q.id];
          if (!ig || ig.grading_status !== 'GRADED') {
            allGraded = false;
            break;
          }
          earnedVals.push(Number(ig.earned_points || 0));
        }
        units.push({
          source_type: 'QUESTION',
          source_id: q.bank_question_id,
          parent_title: ex.title,
          title: String(spec.prompt || 'Câu hỏi kiểm tra').slice(0, 90),
          earned_points: allGraded && earnedVals.length > 0
            ? round2(earnedVals.reduce((s, v) => s + v, 0) / earnedVals.length)
            : null,
          max_points: maxPts,
          score_state: allGraded && earnedVals.length > 0 ? 'GRADED' : 'PENDING_GRADE',
        });
      }
    }

    // Câu hỏi gắn trong Bài tập lớp (attachments KIND = BANK_QUESTION)
    for (const asg of deployedAssignments) {
      const atts = safeJson(asg.attachments_json, []);
      const bankAtts = atts.filter(
        (att) => att && typeof att === 'object' && att.kind === 'BANK_QUESTION' && att.bank_question_id && directBankQuestionIds.has(att.bank_question_id)
      );
      if (bankAtts.length === 0) continue;
      coveredAssignIdsByQuestions.add(asg.id);
      const subs = assignSubsByAssignStudent.get(`${asg.id}:${studentId}`) || [];
      const latestSub = subs.find((s) => s.status === 'GRADED') || null;
      const hasSubmitted = subs.length > 0;
      const itemGrades = latestSub ? safeJson(latestSub.item_grades_json, {}) : {};
      for (const att of bankAtts) {
        const maxPts = Number(att.points || 1);
        if (maxPts <= 0) continue;
        const key = att.id || att.bank_question_id;
        const ig = itemGrades[key] || itemGrades[att.bank_question_id];
        if (latestSub && ig && ig.grading_status === 'GRADED') {
          units.push({
            source_type: 'QUESTION',
            source_id: att.bank_question_id,
            parent_title: asg.title,
            title: String(att.prompt || 'Câu hỏi bài tập').slice(0, 90),
            earned_points: round2(Number(ig.earned_points || 0)),
            max_points: maxPts,
            score_state: 'GRADED',
          });
        } else {
          units.push({
            source_type: 'QUESTION',
            source_id: att.bank_question_id,
            parent_title: asg.title,
            title: String(att.prompt || 'Câu hỏi bài tập').slice(0, 90),
            earned_points: null,
            max_points: maxPts,
            score_state: hasSubmitted ? 'PENDING_GRADE' : 'MISSING',
          });
        }
      }
    }
  }

  // 2. Bài kiểm tra trực tiếp (tránh cộng trùng nếu câu hỏi trong bài đã được tính trực tiếp cho CĐR này)
  for (const exId of directExamIds) {
    const ex = deployedExams.find((e) => e.id === exId);
    if (!ex) continue;
    if (coveredExamIdsByQuestions.has(ex.id)) {
      warnings.push(`Đã ưu tiên tính theo các câu hỏi gắn trực tiếp trong "${ex.title}" để tránh cộng trùng.`);
      continue;
    }
    countedExamIds.add(ex.id);
    const qList = examQuestionsByExamId.get(ex.id) || [];
    const fallbackExamMax = round2(qList.reduce((s, q) => s + Number(q.points || 0), 0));
    const attempts = examAttemptsByExamStudent.get(`${ex.id}:${studentId}`) || [];
    const officialAttempts = pickOfficialExamAttempts(attempts, ex.scoring_policy || 'HIGHEST');
    const gb = gradebookByTypeIdStudent.get(`EXAM:${ex.id}:${studentId}`);

    if (officialAttempts.length > 0) {
      const hasPending = officialAttempts.some((a) => a.grading_status === 'PENDING_MANUAL');
      const maxPts = Number(officialAttempts[0].max_score || fallbackExamMax || 0);
      if (maxPts <= 0) {
        warnings.push(`Bài kiểm tra "${ex.title}" có điểm tối đa không hợp lệ (<= 0).`);
        continue;
      }
      if (hasPending) {
        units.push({
          source_type: 'CLASS_EXAM',
          source_id: ex.id,
          title: ex.title,
          earned_points: null,
          max_points: maxPts,
          score_state: 'PENDING_GRADE',
        });
      } else {
        const avgTotal = round2(officialAttempts.reduce((s, a) => s + Number(a.total_score || 0), 0) / officialAttempts.length);
        units.push({
          source_type: 'CLASS_EXAM',
          source_id: ex.id,
          title: ex.title,
          earned_points: avgTotal,
          max_points: maxPts,
          score_state: 'GRADED',
        });
      }
    } else if (gb && Number(gb.max_score || 0) > 0) {
      units.push({
        source_type: 'CLASS_EXAM',
        source_id: ex.id,
        title: ex.title,
        earned_points: round2(Number(gb.score || 0)),
        max_points: round2(Number(gb.max_score)),
        score_state: 'GRADED',
      });
    } else if (fallbackExamMax > 0) {
      units.push({
        source_type: 'CLASS_EXAM',
        source_id: ex.id,
        title: ex.title,
        earned_points: null,
        max_points: fallbackExamMax,
        score_state: 'MISSING',
      });
    }
  }

  // 3. Bài tập trực tiếp
  for (const asgId of directAssignIds) {
    const asg = deployedAssignments.find((a) => a.id === asgId);
    if (!asg) continue;
    if (coveredAssignIdsByQuestions.has(asg.id)) {
      warnings.push(`Đã ưu tiên tính theo các câu hỏi gắn trực tiếp trong bài tập "${asg.title}" để tránh cộng trùng.`);
      continue;
    }
    countedAssignIds.add(asg.id);
    const maxPts = Number(asg.max_score || 0);
    if (maxPts <= 0) {
      warnings.push(`Bài tập "${asg.title}" có điểm tối đa không hợp lệ (<= 0).`);
      continue;
    }
    const subs = assignSubsByAssignStudent.get(`${asg.id}:${studentId}`) || [];
    const gradedSub = subs.find((s) => s.status === 'GRADED') || null;
    const gb = gradebookByTypeIdStudent.get(`ASSIGNMENT:${asg.id}:${studentId}`);
    if (gradedSub && gradedSub.score !== null && gradedSub.score !== undefined) {
      units.push({
        source_type: 'CLASS_ASSIGNMENT',
        source_id: asg.id,
        title: asg.title,
        earned_points: round2(Number(gradedSub.score)),
        max_points: maxPts,
        score_state: 'GRADED',
      });
    } else if (gb && Number(gb.max_score || 0) > 0) {
      units.push({
        source_type: 'CLASS_ASSIGNMENT',
        source_id: asg.id,
        title: asg.title,
        earned_points: round2(Number(gb.score || 0)),
        max_points: round2(Number(gb.max_score)),
        score_state: 'GRADED',
      });
    } else {
      units.push({
        source_type: 'CLASS_ASSIGNMENT',
        source_id: asg.id,
        title: asg.title,
        earned_points: null,
        max_points: maxPts,
        score_state: subs.length > 0 ? 'PENDING_GRADE' : 'MISSING',
      });
    }
  }

  // 4. Đầu điểm môn học (COMPONENT) — giữ nguyên phần nguồn không trùng lặp, không loại bỏ cả đầu điểm nếu chỉ trùng 1 phần
  for (const compId of linkedCompIds) {
    const comp = courseComponents.find((c) => c.id === compId || c.code === compId);
    if (!comp) continue;
    if (comp.source_type === 'ATTENDANCE') {
      warnings.push(`Đầu điểm "${comp.title}" dựa trên chuyên cần nên không tự động dùng làm điểm đánh giá chuẩn đầu ra.`);
      continue;
    }
    const cfg = safeJson(comp.source_config_json, comp.source_config || {});
    if (comp.source_type === 'EXAM' || comp.source_type === 'EXAM_MATRIX') {
      const targetIds = Array.isArray(cfg.exam_ids) ? cfg.exam_ids : (cfg.exam_id ? [cfg.exam_id] : null);
      const compExams = targetIds
        ? deployedExams.filter((e) => targetIds.includes(e.id) || targetIds.includes(e.source_template_id))
        : deployedExams;
      const nonOverlapping = compExams.filter((e) => !countedExamIds.has(e.id) && !coveredExamIdsByQuestions.has(e.id));
      if (nonOverlapping.length < compExams.length) {
        warnings.push(`Đã loại trừ phần bài kiểm tra đã liên kết trực tiếp khỏi đầu điểm "${comp.title}" (giữ lại ${nonOverlapping.length} bài còn lại).`);
      }
      for (const ex of nonOverlapping) {
        countedExamIds.add(ex.id);
        const qList = examQuestionsByExamId.get(ex.id) || [];
        const fallbackMax = round2(qList.reduce((s, q) => s + Number(q.points || 0), 0));
        const attempts = examAttemptsByExamStudent.get(`${ex.id}:${studentId}`) || [];
        const official = pickOfficialExamAttempts(attempts, ex.scoring_policy || 'HIGHEST');
        const gb = gradebookByTypeIdStudent.get(`EXAM:${ex.id}:${studentId}`);
        if (official.length > 0 && !official.some((a) => a.grading_status === 'PENDING_MANUAL')) {
          const maxPts = Number(official[0].max_score || fallbackMax || 0);
          if (maxPts > 0) {
            units.push({
              source_type: 'COMPONENT',
              source_id: comp.id,
              title: `${comp.title}: ${ex.title}`,
              earned_points: round2(official.reduce((s, a) => s + Number(a.total_score || 0), 0) / official.length),
              max_points: maxPts,
              score_state: 'GRADED',
            });
          }
        } else if (gb && Number(gb.max_score || 0) > 0) {
          units.push({
            source_type: 'COMPONENT',
            source_id: comp.id,
            title: `${comp.title}: ${ex.title}`,
            earned_points: round2(Number(gb.score || 0)),
            max_points: round2(Number(gb.max_score)),
            score_state: 'GRADED',
          });
        } else if (fallbackMax > 0) {
          units.push({
            source_type: 'COMPONENT',
            source_id: comp.id,
            title: `${comp.title}: ${ex.title}`,
            earned_points: null,
            max_points: fallbackMax,
            score_state: official.length > 0 ? 'PENDING_GRADE' : 'MISSING',
          });
        }
      }
      continue;
    }

    if (comp.source_type === 'ASSIGNMENT') {
      const targetIds = Array.isArray(cfg.assignment_ids) ? cfg.assignment_ids : (cfg.assignment_id ? [cfg.assignment_id] : null);
      const compAssigns = targetIds
        ? deployedAssignments.filter((a) => targetIds.includes(a.id) || targetIds.includes(a.assignment_bank_item_id))
        : deployedAssignments;
      const nonOverlapping = compAssigns.filter((a) => !countedAssignIds.has(a.id) && !coveredAssignIdsByQuestions.has(a.id));
      if (nonOverlapping.length < compAssigns.length) {
        warnings.push(`Đã loại trừ phần bài tập đã liên kết trực tiếp khỏi đầu điểm "${comp.title}" (giữ lại ${nonOverlapping.length} bài còn lại).`);
      }
      for (const asg of nonOverlapping) {
        countedAssignIds.add(asg.id);
        const maxPts = Number(asg.max_score || 0);
        if (maxPts <= 0) continue;
        const subs = assignSubsByAssignStudent.get(`${asg.id}:${studentId}`) || [];
        const gradedSub = subs.find((s) => s.status === 'GRADED') || null;
        if (gradedSub && gradedSub.score !== null && gradedSub.score !== undefined) {
          units.push({
            source_type: 'COMPONENT',
            source_id: comp.id,
            title: `${comp.title}: ${asg.title}`,
            earned_points: round2(Number(gradedSub.score)),
            max_points: maxPts,
            score_state: 'GRADED',
          });
        } else {
          units.push({
            source_type: 'COMPONENT',
            source_id: comp.id,
            title: `${comp.title}: ${asg.title}`,
            earned_points: null,
            max_points: maxPts,
            score_state: subs.length > 0 ? 'PENDING_GRADE' : 'MISSING',
          });
        }
      }
      continue;
    }

    // Đầu điểm MANUAL trong sổ điểm (chỉ dùng nếu tồn tại điểm hợp lệ, cảnh báo nếu có nguồn con khác gắn trùng nhưng không tách được)
    const manualGb =
      gradebookByTypeIdStudent.get(`MANUAL:${comp.id}:${studentId}`) ||
      gradebookByTypeIdStudent.get(`MANUAL:${comp.code}:${studentId}`);
    if (countedExamIds.size > 0 || countedAssignIds.size > 0 || coveredExamIdsByQuestions.size > 0) {
      warnings.push(`Đầu điểm tổng hợp "${comp.title}" đang gắn cùng các nguồn đánh giá chi tiết nhưng không tách được phần trùng lặp. Vui lòng chọn nguồn đánh giá phù hợp.`);
      return {
        status: 'INSUFFICIENT_DATA',
        computed_pct: null,
        earned_points: null,
        max_points: null,
        breakdown: units,
        config_warning: warnings.join(' '),
      };
    }
    if (manualGb && Number(manualGb.max_score || 0) > 0) {
      units.push({
        source_type: 'COMPONENT',
        source_id: comp.id,
        title: comp.title,
        earned_points: round2(Number(manualGb.score || 0)),
        max_points: round2(Number(manualGb.max_score)),
        score_state: 'GRADED',
      });
    } else {
      warnings.push(`Đầu điểm "${comp.title}" chưa có dữ liệu điểm hợp lệ trong lớp môn học.`);
    }
  }

  const validUnits = units.filter((u) => Number(u.max_points || 0) > 0);
  if (validUnits.length === 0) {
    return {
      status: warnings.length > 0 ? 'INSUFFICIENT_DATA' : 'NOT_EVALUATED',
      computed_pct: null,
      earned_points: null,
      max_points: null,
      breakdown: units,
      config_warning: warnings[0] || 'Chưa có hoạt động đánh giá thực tế được triển khai cho học viên trong lớp.',
    };
  }

  const gradedUnits = validUnits.filter((u) => u.score_state === 'GRADED' && u.earned_points !== null);
  if (gradedUnits.length === 0) {
    return {
      status: 'NOT_EVALUATED',
      computed_pct: null,
      earned_points: null,
      max_points: null,
      breakdown: validUnits,
      config_warning: warnings.length > 0 ? warnings.join(' ') : null,
    };
  }

  const earnedSum = round2(gradedUnits.reduce((s, u) => s + Number(u.earned_points || 0), 0));
  const maxGradedSum = round2(gradedUnits.reduce((s, u) => s + Number(u.max_points || 0), 0));
  const computedPct = maxGradedSum > 0 ? round2((earnedSum / maxGradedSum) * 100) : null;

  if (gradedUnits.length < validUnits.length) {
    return {
      status: 'INSUFFICIENT_DATA',
      computed_pct: computedPct,
      earned_points: earnedSum,
      max_points: maxGradedSum,
      breakdown: validUnits,
      config_warning: warnings.length > 0 ? warnings.join(' ') : null,
    };
  }

  const threshold = Number(outcome.pass_threshold_pct ?? 70);
  const status = computedPct !== null && computedPct >= threshold ? 'PASSED' : 'FAILED';
  return {
    status,
    computed_pct: computedPct,
    earned_points: earnedSum,
    max_points: maxGradedSum,
    breakdown: validUnits,
    config_warning: warnings.length > 0 ? warnings.join(' ') : null,
  };
}

/** Tính toán và lưu (idempotent) kết quả chuẩn đầu ra cho 1 hoặc toàn bộ học viên của lớp môn học. */
export async function evaluateAndSyncClassOutcomes(db, cls, { studentIds = null, actor = null, reason = '' } = {}) {
  const ctx = await resolveClassOutcomesContext(db, cls);
  if (!ctx.has_outcomes) {
    return { ctx, conflictMap: new Map(), results: [] };
  }

  const enrolledRows = await db
    .prepare(
      `SELECT ce.student_id
       FROM class_enrollments ce
       WHERE ce.subject_class_id = ? AND ce.status = 'ACTIVE'`
    )
    .all(cls.id);
  const targetStudentIds = studentIds
    ? [...new Set(studentIds.filter(Boolean))]
    : enrolledRows.map((r) => r.student_id);

  if (targetStudentIds.length === 0) {
    return { ctx, conflictMap: new Map(), results: [] };
  }

  const conflictMap = await detectMultiActiveClassConflicts(db, cls.cohort_id, cls.course_id, targetStudentIds);

  const [deployedExams, deployedAssignments, gradebookRows, existingRows, courseComps] = await Promise.all([
    db.prepare("SELECT * FROM class_exams WHERE subject_class_id = ? AND status IN ('PUBLISHED', 'CLOSED')").all(cls.id),
    db.prepare("SELECT * FROM class_assignments WHERE subject_class_id = ? AND status IN ('PUBLISHED', 'CLOSED')").all(cls.id),
    db.prepare('SELECT * FROM class_gradebook_entries WHERE subject_class_id = ?').all(cls.id),
    db.prepare('SELECT * FROM student_course_outcome_results WHERE subject_class_id = ?').all(cls.id),
    cls.course_id
      ? db.prepare('SELECT * FROM course_assessment_components WHERE course_id = ? ORDER BY sort_order ASC, id ASC').all(cls.course_id)
      : Promise.resolve([]),
  ]);

  const examIds = deployedExams.map((e) => e.id);
  const examQRows = examIds.length > 0
    ? await db.prepare(`SELECT * FROM class_exam_questions WHERE exam_id IN (${examIds.map(() => '?').join(',')}) ORDER BY sort_order, id`).all(...examIds)
    : [];
  const examQuestionsByExamId = new Map();
  for (const eq of examQRows) {
    const arr = examQuestionsByExamId.get(eq.exam_id) || [];
    arr.push(eq);
    examQuestionsByExamId.set(eq.exam_id, arr);
  }

  const examAttempts = examIds.length > 0
    ? await db
        .prepare(`SELECT * FROM class_exam_attempts WHERE exam_id IN (${examIds.map(() => '?').join(',')}) AND submitted_at IS NOT NULL ORDER BY attempt_number ASC`)
        .all(...examIds)
    : [];
  const examAttemptsByExamStudent = new Map();
  for (const a of examAttempts) {
    const k = `${a.exam_id}:${a.student_id}`;
    const arr = examAttemptsByExamStudent.get(k) || [];
    arr.push(a);
    examAttemptsByExamStudent.set(k, arr);
  }

  const assignIds = deployedAssignments.map((a) => a.id);
  const assignSubs = assignIds.length > 0
    ? await db
        .prepare(`SELECT * FROM class_assignment_submissions WHERE class_assignment_id IN (${assignIds.map(() => '?').join(',')}) AND status <> 'DRAFT' ORDER BY attempt_number DESC, updated_at DESC`)
        .all(...assignIds)
    : [];
  const assignSubsByAssignStudent = new Map();
  for (const s of assignSubs) {
    const k = `${s.class_assignment_id}:${s.student_id}`;
    const arr = assignSubsByAssignStudent.get(k) || [];
    arr.push(s);
    assignSubsByAssignStudent.set(k, arr);
  }

  const gradebookByTypeIdStudent = new Map();
  for (const g of gradebookRows) {
    gradebookByTypeIdStudent.set(`${g.source_type}:${g.source_id}:${g.student_id}`, g);
  }

  const existingMap = new Map(existingRows.map((r) => [`${r.student_id}:${r.outcome_id}`, r]));
  const isClassLocked = ctx.lock.status === 'FINALIZED';
  const now = nowIso();

  for (const sid of targetStudentIds) {
    const multiConflict = conflictMap.get(sid) || null;
    for (const outcome of ctx.outcomes) {
      if ((outcome.status || 'ACTIVE') === 'INACTIVE' && !existingMap.has(`${sid}:${outcome.id}`)) {
        continue;
      }
      const existing = existingMap.get(`${sid}:${outcome.id}`) || null;
      const evalMethod = outcome.eval_method || 'INSTRUCTOR';
      const isReq = outcome.is_required === false ? 0 : 1;
      const links = ctx.assessment_links.filter((l) => l.outcome_id === outcome.id);

      if (evalMethod === 'SCORE' || outcome.is_legacy_unconfigured) {
        const calc = computeAutoScoreOutcomeForStudent({
          outcome,
          links,
          studentId: sid,
          deployedExams,
          examQuestionsByExamId,
          examAttemptsByExamStudent,
          deployedAssignments,
          assignSubsByAssignStudent,
          gradebookByTypeIdStudent,
          courseComponents: courseComps,
          multiClassConflict: multiConflict,
        });

        const rowIsFinalized = Boolean(existing?.is_finalized) || isClassLocked;
        if (existing && rowIsFinalized) {
          // Bất biến kết quả đã chốt -> chỉ cập nhật cờ Source Drift nếu khác kết quả chốt
          const finStatus = existing.finalized_status || existing.status;
          const finPct = existing.finalized_pct !== null && existing.finalized_pct !== undefined ? Number(existing.finalized_pct) : null;
          const drifted = calc.status !== finStatus || calc.computed_pct !== finPct;
          const driftJson = drifted
            ? JSON.stringify({
                finalized_status: finStatus,
                finalized_pct: finPct,
                latest_status: calc.status,
                latest_pct: calc.computed_pct,
                detected_at: now,
                reason: 'Điểm học liệu nguồn đã thay đổi sau khi chốt kết quả chuẩn đầu ra.',
              })
            : null;
          if (Boolean(existing.has_source_drift) !== drifted || (driftJson && existing.drift_detail_json !== driftJson)) {
            await db
              .prepare(
                `UPDATE student_course_outcome_results
                 SET has_source_drift = ?, drift_detail_json = ?, breakdown_json = ?, updated_at = ?
                 WHERE id = ?`
              )
              .run(drifted ? 1 : 0, driftJson, JSON.stringify(calc.breakdown || []), now, existing.id);
          }
          continue;
        }

        if (existing) {
          const changed =
            existing.status !== calc.status ||
            (existing.computed_pct ?? null) !== (calc.computed_pct ?? null) ||
            (existing.config_warning || null) !== (calc.config_warning || null);
          if (changed) {
            await db
              .prepare(
                `UPDATE student_course_outcome_results
                 SET cohort_id = ?, eval_method = ?, pass_threshold_pct = ?, is_required = ?,
                     status = ?, computed_pct = ?, earned_points = ?, max_points = ?,
                     breakdown_json = ?, config_warning = ?, updated_at = ?
                 WHERE id = ?`
              )
              .run(
                cls.cohort_id || null,
                evalMethod,
                outcome.pass_threshold_pct ?? null,
                isReq,
                calc.status,
                calc.computed_pct,
                calc.earned_points,
                calc.max_points,
                JSON.stringify(calc.breakdown || []),
                calc.config_warning || null,
                now,
                existing.id
              );
            if (existing.status !== calc.status || (existing.computed_pct ?? null) !== (calc.computed_pct ?? null)) {
              await db
                .prepare(
                  `INSERT INTO outcome_evaluation_logs (
                     id, subject_class_id, cohort_id, student_id, outcome_id, action,
                     previous_status, new_status, previous_pct, new_pct, reason, actor_id, actor_name, created_at
                   ) VALUES (?, ?, ?, ?, ?, 'AUTO_RECALCULATE', ?, ?, ?, ?, ?, ?, ?, ?)`
                )
                .run(
                  makeUuid('oel'),
                  cls.id,
                  cls.cohort_id || null,
                  sid,
                  outcome.id,
                  existing.status,
                  calc.status,
                  existing.computed_pct ?? null,
                  calc.computed_pct ?? null,
                  reason || 'Cập nhật tự động theo điểm học tập',
                  actor?.id || null,
                  actor?.full_name || 'Hệ thống tự động',
                  now
                );
            }
          }
        } else {
          await db
            .prepare(
              `INSERT INTO student_course_outcome_results (
                 id, subject_class_id, cohort_id, course_id, student_id, outcome_id,
                 eval_method, pass_threshold_pct, is_required, status, computed_pct, earned_points, max_points,
                 manual_status, instructor_comment, evidence_url, evidence_name, breakdown_json, config_warning,
                 is_finalized, finalized_status, finalized_pct, has_source_drift, drift_detail_json,
                 evaluated_by, evaluated_by_name, evaluated_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '', '', '', ?, ?, 0, NULL, NULL, 0, NULL, NULL, NULL, ?, ?)`
            )
            .run(
              makeUuid('scor'),
              cls.id,
              cls.cohort_id || null,
              cls.course_id,
              sid,
              outcome.id,
              evalMethod,
              outcome.pass_threshold_pct ?? null,
              isReq,
              calc.status,
              calc.computed_pct,
              calc.earned_points,
              calc.max_points,
              JSON.stringify(calc.breakdown || []),
              calc.config_warning || null,
              calc.status !== 'NOT_EVALUATED' ? now : null,
              now
            );
        }
      } else {
        // INSTRUCTOR — giữ nguyên nhận xét/trạng thái giảng viên nếu đã có, chỉ khởi tạo dòng rỗng khi chưa tồn tại
        const manualWarn = multiConflict && multiConflict.length > 1
          ? `Học viên đang tham gia đồng thời ${multiConflict.length} lớp môn này.`
          : null;
        if (!existing) {
          await db
            .prepare(
              `INSERT INTO student_course_outcome_results (
                 id, subject_class_id, cohort_id, course_id, student_id, outcome_id,
                 eval_method, pass_threshold_pct, is_required, status, computed_pct, earned_points, max_points,
                 manual_status, instructor_comment, evidence_url, evidence_name, breakdown_json, config_warning,
                 is_finalized, finalized_status, finalized_pct, has_source_drift, drift_detail_json,
                 evaluated_by, evaluated_by_name, evaluated_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, 'INSTRUCTOR', NULL, ?, ?, NULL, NULL, NULL, 'NOT_EVALUATED', '', '', '', '[]', ?, ?, NULL, NULL, 0, NULL, NULL, NULL, NULL, ?)`
            )
            .run(
              makeUuid('scor'),
              cls.id,
              cls.cohort_id || null,
              cls.course_id,
              sid,
              outcome.id,
              isReq,
              manualWarn ? 'INSUFFICIENT_DATA' : 'NOT_EVALUATED',
              manualWarn,
              isClassLocked ? 1 : 0,
              now
            );
        } else if (!existing.is_finalized) {
          if (manualWarn && existing.config_warning !== manualWarn) {
            await db.prepare('UPDATE student_course_outcome_results SET status = ?, config_warning = ?, updated_at = ? WHERE id = ?')
              .run('INSUFFICIENT_DATA', manualWarn, now, existing.id);
          } else if (!manualWarn && (existing.config_warning || existing.status !== (existing.manual_status || 'NOT_EVALUATED'))) {
            // Khôi phục lại kết quả đánh giá thủ công gốc sau khi hết xung đột đa lớp
            await db.prepare('UPDATE student_course_outcome_results SET status = ?, config_warning = NULL, updated_at = ? WHERE id = ?')
              .run(existing.manual_status || 'NOT_EVALUATED', now, existing.id);
          }
        }
      }
    }
  }

  const updatedRows = await db.prepare('SELECT * FROM student_course_outcome_results WHERE subject_class_id = ?').all(cls.id);
  return { ctx, conflictMap, results: updatedRows };
}

/** Hook tự động cập nhật kết quả chuẩn đầu ra ngay khi điểm số bài tập / bài thi / phúc khảo thay đổi. */
export async function recalculateOutcomesOnGradeChange(db, classId, studentId, actor = null) {
  if (!classId || !studentId) return;
  const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
  if (!cls || !cls.course_id) return;
  await evaluateAndSyncClassOutcomes(db, cls, {
    studentIds: [studentId],
    actor,
    reason: 'Cập nhật tự động khi điểm đánh giá thay đổi',
  });
}

/** Tổng hợp chuẩn đầu ra tại Khóa học từ lớp môn học (hỗ trợ Đạt tất cả / Đạt ít nhất một / Thiếu môn tự chọn / Đa lớp xung đột). */
export async function computeCohortOutcomesSummaryAndMatrix(db, cohort, { targetStudentIds = null } = {}) {
  const cfgRow = await db.prepare('SELECT * FROM cohort_outcome_configs WHERE cohort_id = ?').get(cohort.id);
  let programOutcomes = [];
  let subjectOutcomes = [];
  let links = [];

  if (cfgRow) {
    programOutcomes = safeJson(cfgRow.program_outcomes_json, []);
    subjectOutcomes = safeJson(cfgRow.subject_outcomes_json, []);
    links = safeJson(cfgRow.program_subject_links_json, []);
  } else {
    // Fallback Khóa học cũ: đọc curriculum_version snapshot
    const verId = cohort.curriculum_version_id || null;
    const rawPlos = verId
      ? await db.prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id = ? ORDER BY sort_order, code').all(cohort.curriculum_id, verId)
      : await db.prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order, code').all(cohort.curriculum_id);
    const rawMaps = verId
      ? await db.prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id = ?').all(cohort.curriculum_id, verId)
      : await db.prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL').all(cohort.curriculum_id);
    const subRows = await db
      .prepare('SELECT cs.course_id, c.code AS course_code, c.title AS course_title, cs.is_mandatory FROM curriculum_subjects cs JOIN courses c ON c.id = cs.course_id WHERE cs.curriculum_id = ? ORDER BY cs.sort_order')
      .all(cohort.curriculum_id);
    const subMap = new Map(subRows.map((s) => [s.course_id, s]));
    const closAll = subRows.length > 0
      ? await db.prepare(`SELECT * FROM course_clos WHERE course_id IN (${subRows.map(() => '?').join(',')}) AND course_version_id IS NULL ORDER BY sort_order, code`).all(...subRows.map((s) => s.course_id))
      : [];
    subjectOutcomes = closAll.map((cl) => ({
      id: cl.source_clo_id || cl.id,
      snapshot_id: cl.id,
      course_id: cl.course_id,
      course_code: subMap.get(cl.course_id)?.course_code || '',
      course_title: subMap.get(cl.course_id)?.course_title || '',
      code: cl.code,
      title: cl.title || cl.code,
      name: cl.title && cl.title !== cl.code ? cl.title : (cl.description || cl.code),
      eval_method: cl.eval_method || null,
      pass_threshold_pct: cl.pass_threshold_pct ?? null,
      is_required: cl.is_required === null ? null : Boolean(cl.is_required),
      status: cl.status || 'ACTIVE',
      is_legacy_unconfigured: !cl.eval_method,
    }));
    programOutcomes = rawPlos.map((p) => ({
      id: p.source_plo_id || p.id,
      snapshot_id: p.id,
      code: p.code,
      title: p.title || p.code,
      name: p.title && p.title !== p.code ? p.title : (p.description || p.code),
      aggregation_rule: p.aggregation_rule || null,
      is_required: p.is_required === null ? null : Boolean(p.is_required),
      status: p.status || 'ACTIVE',
      is_legacy_unconfigured: !p.aggregation_rule,
    }));
    const cloLookup = new Map(closAll.map((c) => [c.id, c.source_clo_id || c.id]));
    const ploLookup = new Map(rawPlos.map((p) => [p.id, p.source_plo_id || p.id]));
    links = rawMaps.map((m) => ({
      program_outcome_id: ploLookup.get(m.plo_id) || m.plo_id,
      course_id: m.course_id,
      subject_outcome_id: cloLookup.get(m.clo_id) || m.clo_id,
    }));
  }

  const activeProgOutcomes = programOutcomes.filter((p) => (p.status || 'ACTIVE') === 'ACTIVE');
  const classes = await db
    .prepare("SELECT * FROM subject_classes WHERE cohort_id = ? AND status NOT IN ('ARCHIVED', 'CANCELLED')")
    .all(cohort.id);

  // Bảo đảm dữ liệu đánh giá tự động của các lớp thuộc khóa đã được đồng bộ mới nhất
  for (const cls of classes) {
    if (subjectOutcomes.some((o) => o.course_id === cls.course_id)) {
      await evaluateAndSyncClassOutcomes(db, cls, { studentIds: targetStudentIds });
    }
  }

  const students = (await db
    .prepare(
      `SELECT ce.student_id, ce.status, ce.enrolled_at, u.code AS student_code, u.full_name, u.email
       FROM cohort_enrollments ce
       JOIN users u ON u.id = ce.student_id
       WHERE ce.cohort_id = ? AND ce.status = 'ACTIVE'`
    )
    .all(cohort.id))
    .sort((a, b) => compareVietnameseName(a.full_name, b.full_name));

  const classEnrollRows = classes.length > 0
    ? await db
        .prepare(
          `SELECT ce.subject_class_id, ce.student_id, sc.course_id, sc.code AS class_code
           FROM class_enrollments ce
           JOIN subject_classes sc ON sc.id = ce.subject_class_id
           WHERE ce.subject_class_id IN (${classes.map(() => '?').join(',')}) AND ce.status = 'ACTIVE'`
        )
        .all(...classes.map((c) => c.id))
    : [];

  const activeClassesByStudentCourse = new Map();
  for (const er of classEnrollRows) {
    const k = `${er.student_id}:${er.course_id}`;
    const arr = activeClassesByStudentCourse.get(k) || [];
    arr.push({ class_id: er.subject_class_id, class_code: er.class_code });
    activeClassesByStudentCourse.set(k, arr);
  }

  const resultRows = classes.length > 0
    ? await db
        .prepare(`SELECT * FROM student_course_outcome_results WHERE subject_class_id IN (${classes.map(() => '?').join(',')})`)
        .all(...classes.map((c) => c.id))
    : [];
  const resultByClassStudentOutcome = new Map(
    resultRows.map((r) => [`${r.subject_class_id}:${r.student_id}:${r.outcome_id}`, r])
  );

  const subOutcomeMap = new Map(subjectOutcomes.map((s) => [s.id, s]));
  const curr = await db.prepare('SELECT graduation_criteria_json FROM curricula WHERE id = ?').get(cohort.curriculum_id);
  let gradCriteria = safeJson(curr?.graduation_criteria_json, {});
  if (cohort.curriculum_version_id) {
    const ver = await db.prepare('SELECT snapshot_json FROM curriculum_versions WHERE id = ?').get(cohort.curriculum_version_id);
    const snap = safeJson(ver?.snapshot_json, null);
    if (snap?.graduation_criteria) gradCriteria = snap.graduation_criteria;
  }

  const studentMatrix = [];
  const poAggStats = new Map(activeProgOutcomes.map((po) => [po.id, { passed: 0, failed: 0, insufficient: 0, not_evaluated: 0 }]));

  for (const st of students) {
    const cells = {};
    let passedCount = 0;
    let mandatoryFailedCount = 0;
    let mandatoryInsufficientCount = 0;
    let mandatoryNotEvalCount = 0;
    const missingMandatory = [];

    for (const po of activeProgOutcomes) {
      const poLinks = links.filter((l) => l.program_outcome_id === po.id);
      const linkedSubs = poLinks.map((l) => subOutcomeMap.get(l.subject_outcome_id)).filter(Boolean);
      const rule = po.aggregation_rule || null;
      let poStatus = 'NOT_EVALUATED';
      let poWarning = null;
      const evidenceItems = [];

      if (po.is_legacy_unconfigured || !rule) {
        poStatus = 'INSUFFICIENT_DATA';
        poWarning = 'Chuẩn đầu ra chương trình cũ chưa cấu hình điều kiện đạt.';
      } else if (linkedSubs.length === 0) {
        poStatus = 'INSUFFICIENT_DATA';
        poWarning = 'Chưa liên kết chuẩn đầu ra môn học làm căn cứ tổng hợp.';
      } else {
        const subStatuses = [];
        for (const subOut of linkedSubs) {
          const enrolledClsList = activeClassesByStudentCourse.get(`${st.student_id}:${subOut.course_id}`) || [];
          if (enrolledClsList.length > 1) {
            subStatuses.push('INSUFFICIENT_DATA');
            poWarning = `Xung đột đa lớp môn ${subOut.course_code} (${enrolledClsList.map((c) => c.class_code).join(', ')}).`;
            evidenceItems.push({
              course_id: subOut.course_id,
              course_code: subOut.course_code,
              course_title: subOut.course_title,
              subject_outcome_id: subOut.id,
              subject_outcome_code: subOut.code,
              subject_outcome_name: subOut.name,
              status: 'INSUFFICIENT_DATA',
              warning: poWarning,
            });
            continue;
          }
          if (enrolledClsList.length === 0) {
            subStatuses.push('MISSING_COURSE');
            const w = `Học viên chưa tham gia lớp môn ${subOut.course_code} liên quan đến chuẩn đầu ra này.`;
            if (!poWarning) poWarning = w;
            evidenceItems.push({
              course_id: subOut.course_id,
              course_code: subOut.course_code,
              course_title: subOut.course_title,
              subject_outcome_id: subOut.id,
              subject_outcome_code: subOut.code,
              subject_outcome_name: subOut.name,
              status: 'INSUFFICIENT_DATA',
              warning: w,
            });
            continue;
          }

          const singleCls = enrolledClsList[0];
          const resRow = resultByClassStudentOutcome.get(`${singleCls.class_id}:${st.student_id}:${subOut.id}`);
          const effStatus = resRow
            ? (resRow.is_finalized ? (resRow.finalized_status || resRow.status) : resRow.status)
            : 'NOT_EVALUATED';
          const effPct = resRow
            ? (resRow.is_finalized ? resRow.finalized_pct : resRow.computed_pct)
            : null;
          subStatuses.push(effStatus);
          evidenceItems.push({
            class_id: singleCls.class_id,
            subject_class_id: singleCls.class_id,
            class_code: singleCls.class_code,
            course_id: subOut.course_id,
            course_code: subOut.course_code,
            course_title: subOut.course_title,
            subject_outcome_id: subOut.id,
            subject_outcome_code: subOut.code,
            subject_outcome_name: subOut.name,
            eval_method: subOut.eval_method,
            status: effStatus,
            computed_pct: effPct,
            instructor_comment: resRow?.instructor_comment || '',
            evidence_url: resRow?.evidence_url || '',
            breakdown: resRow ? safeJson(resRow.breakdown_json, []) : [],
            is_finalized: Boolean(resRow?.is_finalized),
            has_source_drift: Boolean(resRow?.has_source_drift),
          });
        }

        if (rule === 'ALL') {
          if (subStatuses.includes('FAILED')) {
            poStatus = 'FAILED';
          } else if (subStatuses.every((s) => s === 'PASSED')) {
            poStatus = 'PASSED';
          } else if (subStatuses.every((s) => s === 'NOT_EVALUATED' || s === 'MISSING_COURSE')) {
            poStatus = subStatuses.includes('MISSING_COURSE') ? 'INSUFFICIENT_DATA' : 'NOT_EVALUATED';
          } else {
            poStatus = 'INSUFFICIENT_DATA';
          }
        } else {
          // ANY
          if (subStatuses.includes('PASSED')) {
            poStatus = 'PASSED';
          } else if (subStatuses.every((s) => s === 'FAILED')) {
            poStatus = 'FAILED';
          } else if (subStatuses.every((s) => s === 'NOT_EVALUATED')) {
            poStatus = 'NOT_EVALUATED';
          } else {
            poStatus = 'INSUFFICIENT_DATA';
          }
        }
      }

      const agg = poAggStats.get(po.id);
      if (poStatus === 'PASSED') {
        passedCount++;
        agg.passed++;
      } else if (poStatus === 'FAILED') {
        agg.failed++;
        if (po.is_required) {
          mandatoryFailedCount++;
          missingMandatory.push({ id: po.id, code: po.code, name: po.name, status: 'FAILED' });
        }
      } else if (poStatus === 'INSUFFICIENT_DATA') {
        agg.insufficient++;
        if (po.is_required) {
          mandatoryInsufficientCount++;
          missingMandatory.push({ id: po.id, code: po.code, name: po.name, status: 'INSUFFICIENT_DATA' });
        }
      } else {
        agg.not_evaluated++;
        if (po.is_required) {
          mandatoryNotEvalCount++;
          missingMandatory.push({ id: po.id, code: po.code, name: po.name, status: 'NOT_EVALUATED' });
        }
      }

      cells[po.id] = {
        program_outcome_id: po.id,
        status: poStatus,
        warning: poWarning,
        evidence_items: evidenceItems,
      };
    }

    const reqPos = activeProgOutcomes.filter((p) => p.is_required === true);
    const hasLegacyUnconfiguredPo = activeProgOutcomes.some((p) => p.is_legacy_unconfigured || p.is_required === null);
    let mandatoryOverall = 'NOT_EVALUATED';
    if (activeProgOutcomes.length === 0) {
      mandatoryOverall = 'NOT_EVALUATED';
    } else if (reqPos.length === 0) {
      if (hasLegacyUnconfiguredPo) {
        const allStatuses = activeProgOutcomes.map((po) => cells[po.id]?.status || 'NOT_EVALUATED');
        if (allStatuses.includes('FAILED')) mandatoryOverall = 'FAILED';
        else if (allStatuses.every((s) => s === 'PASSED')) mandatoryOverall = 'PASSED';
        else if (allStatuses.every((s) => s === 'NOT_EVALUATED')) mandatoryOverall = 'NOT_EVALUATED';
        else mandatoryOverall = 'INSUFFICIENT_DATA';
      } else {
        mandatoryOverall = 'PASSED';
      }
    } else if (mandatoryFailedCount > 0) {
      mandatoryOverall = 'FAILED';
    } else if (mandatoryInsufficientCount === 0 && mandatoryNotEvalCount === 0) {
      mandatoryOverall = 'PASSED';
    } else if (mandatoryNotEvalCount === reqPos.length) {
      mandatoryOverall = 'NOT_EVALUATED';
    } else {
      mandatoryOverall = 'INSUFFICIENT_DATA';
    }

    studentMatrix.push({
      student_id: st.student_id,
      student_code: st.student_code,
      full_name: st.full_name,
      email: st.email,
      cells,
      passed_count: passedCount,
      total_outcomes: activeProgOutcomes.length,
      mandatory_status: mandatoryOverall,
      missing_mandatory_outcomes: missingMandatory,
    });
  }

  const totalStudents = students.length;
  const programOutcomeStats = activeProgOutcomes.map((po) => {
    const a = poAggStats.get(po.id);
    const fullyEvaluated = a.passed + a.failed;
    return {
      id: po.id,
      code: po.code,
      name: po.name,
      aggregation_rule: po.aggregation_rule || null,
      is_required: po.is_required,
      is_legacy_unconfigured: Boolean(po.is_legacy_unconfigured),
      passed_count: a.passed,
      failed_count: a.failed,
      insufficient_count: a.insufficient,
      not_evaluated_count: a.not_evaluated,
      total_students: totalStudents,
      fully_evaluated_students: fullyEvaluated,
      pass_rate_all_pct: totalStudents > 0 ? round2((a.passed / totalStudents) * 100) : 0,
      pass_rate_evaluated_pct: fullyEvaluated > 0 ? round2((a.passed / fullyEvaluated) * 100) : null,
      linked_course_outcomes_count: links.filter((l) => l.program_outcome_id === po.id).length,
    };
  });

  // Thống kê theo từng môn học trong khóa
  const courseStatsMap = new Map();
  for (const so of subjectOutcomes.filter((s) => (s.status || 'ACTIVE') === 'ACTIVE')) {
    const entry = courseStatsMap.get(so.course_id) || {
      course_id: so.course_id,
      course_code: so.course_code,
      course_title: so.course_title,
      outcomes_count: 0,
      total_cells: 0,
      passed_cells: 0,
      evaluated_cells: 0,
    };
    entry.outcomes_count++;
    const matchingClasses = classes.filter((c) => c.course_id === so.course_id);
    for (const st of students) {
      entry.total_cells++;
      const clsMatch = matchingClasses[0];
      const res = clsMatch ? resultByClassStudentOutcome.get(`${clsMatch.id}:${st.student_id}:${so.id}`) : null;
      const eff = res ? (res.is_finalized ? (res.finalized_status || res.status) : res.status) : 'NOT_EVALUATED';
      if (eff === 'PASSED') {
        entry.passed_cells++;
        entry.evaluated_cells++;
      } else if (eff === 'FAILED') {
        entry.evaluated_cells++;
      }
    }
    courseStatsMap.set(so.course_id, entry);
  }

  const passedAllReq = studentMatrix.filter((s) => s.mandatory_status === 'PASSED').length;
  const failedReq = studentMatrix.filter((s) => s.mandatory_status === 'FAILED').length;
  const notFullReq = studentMatrix.filter((s) => s.mandatory_status === 'INSUFFICIENT_DATA' || s.mandatory_status === 'NOT_EVALUATED').length;

  return {
    has_outcomes: activeProgOutcomes.length > 0 || subjectOutcomes.length > 0,
    cohort_id: cohort.id,
    require_mandatory_outcomes: Boolean(gradCriteria?.require_mandatory_outcomes ?? false),
    config_synced_at: cfgRow?.synced_at || null,
    summary: {
      total_students: totalStudents,
      total_program_outcomes: activeProgOutcomes.length,
      required_program_outcomes: activeProgOutcomes.filter((p) => p.is_required === true).length,
      students_passed_mandatory: passedAllReq,
      students_failed_mandatory: failedReq,
      students_pending_mandatory: notFullReq,
      pass_rate_all_pct: totalStudents > 0 ? round2((passedAllReq / totalStudents) * 100) : 0,
      pass_rate_evaluated_pct: (passedAllReq + failedReq) > 0 ? round2((passedAllReq / (passedAllReq + failedReq)) * 100) : null,
    },
    program_outcomes: activeProgOutcomes,
    program_outcome_stats: programOutcomeStats,
    course_stats: [...courseStatsMap.values()].map((c) => ({
      ...c,
      pass_rate_all_pct: c.total_cells > 0 ? round2((c.passed_cells / c.total_cells) * 100) : 0,
      pass_rate_evaluated_pct: c.evaluated_cells > 0 ? round2((c.passed_cells / c.evaluated_cells) * 100) : null,
    })),
    students: studentMatrix,
  };
}

/** Kiểm tra điều kiện hoàn thành chuẩn đầu ra cho 1 hoặc tất cả học viên trong Khóa học (§11). */
export async function computeCohortCompletionEligibility(db, cohort, studentId = null) {
  const report = await computeCohortOutcomesSummaryAndMatrix(db, cohort);
  const filtered = studentId ? report.students.filter((s) => s.student_id === studentId) : report.students;
  return {
    cohort_id: cohort.id,
    require_mandatory_outcomes: report.require_mandatory_outcomes,
    items: filtered.map((s) => {
      const passedMandatory = s.mandatory_status === 'PASSED' || !report.has_outcomes;
      return {
        student_id: s.student_id,
        student_code: s.student_code,
        full_name: s.full_name,
        require_mandatory_outcomes: report.require_mandatory_outcomes,
        eligible_by_outcomes: report.require_mandatory_outcomes ? passedMandatory : true,
        all_mandatory_outcomes_passed: passedMandatory,
        mandatory_status: s.mandatory_status,
        missing_mandatory_outcomes: s.missing_mandatory_outcomes,
      };
    }),
  };
}

export function registerOutcomeEvaluatorRoutes(route) {
  // =========================================================================
  // 1. ĐÁNH GIÁ & CHỐT KẾT QUẢ TẠI LỚP MÔN HỌC (§9 & §13)
  // =========================================================================

  route('GET', '/classes/:id/outcomes', async ({ db, user, params, url }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const role = await classRole(db, user, cls);
    if (!role || role === 'STUDENT') {
      fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không có quyền xem bảng chuẩn đầu ra của lớp môn học này.');
    }

    const { ctx, conflictMap, results } = await evaluateAndSyncClassOutcomes(db, cls);
    const activeOutcomes = ctx.outcomes.filter((o) => (o.status || 'ACTIVE') === 'ACTIVE' || results.some((r) => r.outcome_id === o.id));

    const students = (await db
      .prepare(
        `SELECT u.id AS student_id, u.code AS student_code, u.full_name, u.email
         FROM class_enrollments ce
         JOIN users u ON u.id = ce.student_id
         WHERE ce.subject_class_id = ? AND ce.status = 'ACTIVE'`
      )
      .all(cls.id))
      .sort((a, b) => compareVietnameseName(a.full_name, b.full_name));

    const resMap = new Map(results.map((r) => [`${r.student_id}:${r.outcome_id}`, r]));
    const filterStatus = (url.searchParams.get('status') || '').trim().toUpperCase();
    const filterOutcomeId = (url.searchParams.get('outcome_id') || '').trim();
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();

    const rows = [];
    let passedAllMandCount = 0;
    let failedMandCount = 0;
    let insufficientCount = 0;
    let driftTotalCount = 0;

    const perOutcomeStats = new Map(activeOutcomes.map((o) => [o.id, { passed: 0, failed: 0, insufficient: 0, not_evaluated: 0 }]));

    for (const st of students) {
      const cells = {};
      let mandFailed = 0;
      let mandInsuff = 0;
      let mandNotEval = 0;
      const reqList = activeOutcomes.filter((o) => o.is_required === true && (o.status || 'ACTIVE') === 'ACTIVE');

      for (const o of activeOutcomes) {
        const r = resMap.get(`${st.student_id}:${o.id}`);
        const effStatus = r ? (r.is_finalized ? (r.finalized_status || r.status) : r.status) : 'NOT_EVALUATED';
        const effPct = r ? (r.is_finalized ? r.finalized_pct : r.computed_pct) : null;
        if (r?.has_source_drift) driftTotalCount++;

        const stat = perOutcomeStats.get(o.id);
        if (stat) {
          if (effStatus === 'PASSED') stat.passed++;
          else if (effStatus === 'FAILED') stat.failed++;
          else if (effStatus === 'INSUFFICIENT_DATA') stat.insufficient++;
          else stat.not_evaluated++;
        }
        if (o.is_required === true && (o.status || 'ACTIVE') === 'ACTIVE') {
          if (effStatus === 'FAILED') mandFailed++;
          else if (effStatus === 'INSUFFICIENT_DATA') mandInsuff++;
          else if (effStatus === 'NOT_EVALUATED') mandNotEval++;
        }

        cells[o.id] = {
          outcome_id: o.id,
          eval_method: o.eval_method || null,
          status: effStatus,
          computed_pct: effPct !== null && effPct !== undefined ? Number(effPct) : null,
          earned_points: r?.earned_points !== null && r?.earned_points !== undefined ? Number(r.earned_points) : null,
          max_points: r?.max_points !== null && r?.max_points !== undefined ? Number(r.max_points) : null,
          manual_status: r?.manual_status || null,
          instructor_comment: r?.instructor_comment || '',
          evidence_url: r?.evidence_url || '',
          evidence_name: r?.evidence_name || '',
          breakdown: r ? safeJson(r.breakdown_json, []) : [],
          config_warning: r?.config_warning || null,
          is_finalized: Boolean(r?.is_finalized),
          has_source_drift: Boolean(r?.has_source_drift),
          drift_detail: r?.drift_detail_json ? safeJson(r.drift_detail_json, null) : null,
          evaluated_by_name: r?.evaluated_by_name || null,
          evaluated_at: r?.evaluated_at || null,
        };
      }

      const hasLegacyUnconfiguredCo = activeOutcomes.some((o) => o.is_legacy_unconfigured || o.is_required === null);
      let studentResult = 'NOT_EVALUATED';
      if (activeOutcomes.length === 0) {
        studentResult = 'NOT_EVALUATED';
      } else if (reqList.length === 0) {
        if (hasLegacyUnconfiguredCo) {
          const allStatuses = activeOutcomes.map((o) => cells[o.id]?.status || 'NOT_EVALUATED');
          if (allStatuses.includes('FAILED')) {
            studentResult = 'FAILED';
            failedMandCount++;
          } else if (allStatuses.every((s) => s === 'PASSED')) {
            studentResult = 'PASSED';
            passedAllMandCount++;
          } else if (allStatuses.every((s) => s === 'NOT_EVALUATED')) {
            studentResult = 'NOT_EVALUATED';
            insufficientCount++;
          } else {
            studentResult = 'INSUFFICIENT_DATA';
            insufficientCount++;
          }
        } else {
          studentResult = 'PASSED';
          passedAllMandCount++;
        }
      } else if (mandFailed > 0) {
        studentResult = 'FAILED';
        failedMandCount++;
      } else if (mandInsuff === 0 && mandNotEval === 0) {
        studentResult = 'PASSED';
        passedAllMandCount++;
      } else {
        studentResult = mandNotEval === reqList.length ? 'NOT_EVALUATED' : 'INSUFFICIENT_DATA';
        insufficientCount++;
      }

      if (q && !st.student_code.toLowerCase().includes(q) && !st.full_name.toLowerCase().includes(q)) continue;
      if (filterOutcomeId && cells[filterOutcomeId]) {
        if (filterStatus && cells[filterOutcomeId].status !== filterStatus) continue;
      } else if (filterStatus && studentResult !== filterStatus) {
        continue;
      }

      rows.push({
        student_id: st.student_id,
        student_code: st.student_code,
        full_name: st.full_name,
        email: st.email,
        overall_status: studentResult,
        multi_class_conflict: conflictMap.get(st.student_id) || null,
        cells,
      });
    }

    const canEvaluate = hasOutcomePermission(user, 'outcomes.evaluate') && (role !== 'TEACHING_ASSISTANT');
    const canFinalize = hasOutcomePermission(user, 'outcomes.finalize') && (role !== 'TEACHING_ASSISTANT');

    return {
      class_id: cls.id,
      class_code: cls.code,
      has_outcomes: ctx.has_outcomes,
      source: ctx.source,
      lock: ctx.lock,
      has_multi_class_conflicts: conflictMap.size > 0,
      drift_count: driftTotalCount,
      capabilities: {
        can_evaluate: canEvaluate && ctx.lock.status !== 'FINALIZED',
        can_finalize: canFinalize && ctx.lock.status !== 'FINALIZED',
        can_reopen: canFinalize && ctx.lock.status === 'FINALIZED',
      },
      summary: {
        total_students: students.length,
        total_outcomes: activeOutcomes.length,
        passed_all_mandatory: passedAllMandCount,
        failed_mandatory: failedMandCount,
        insufficient_or_pending: insufficientCount,
        outcome_pass_rates: activeOutcomes.map((o) => {
          const s = perOutcomeStats.get(o.id);
          return {
            outcome_id: o.id,
            code: o.code,
            name: o.name,
            passed: s.passed,
            failed: s.failed,
            insufficient: s.insufficient,
            not_evaluated: s.not_evaluated,
            pass_rate_all_pct: students.length > 0 ? round2((s.passed / students.length) * 100) : 0,
            pass_rate_evaluated_pct: (s.passed + s.failed) > 0 ? round2((s.passed / (s.passed + s.failed)) * 100) : null,
          };
        }),
      },
      outcomes: activeOutcomes,
      rows,
    };
  });

  route('POST', '/classes/:id/outcomes/recalculate', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.evaluate');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const role = await classRole(db, user, cls);
    if (!role || ['STUDENT', 'TEACHING_ASSISTANT'].includes(role)) {
      fail(403, 'OUTCOME_EVALUATE_FORBIDDEN', 'Bạn không có quyền tính toán lại chuẩn đầu ra cho lớp môn học này.');
    }
    let out = null;
    await tx(db, async () => {
      out = await evaluateAndSyncClassOutcomes(db, cls, {
        actor: user,
        reason: 'Tính toán lại kết quả chuẩn đầu ra theo điểm học tập',
      });
    });
    return { class_id: cls.id, recalculated_rows: out.results.length, lock: out.ctx.lock };
  });

  route('POST', '/classes/:id/outcomes/evaluate', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.evaluate');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const role = await classRole(db, user, cls);
    if (!role || ['STUDENT', 'TEACHING_ASSISTANT'].includes(role)) {
      fail(403, 'OUTCOME_EVALUATE_FORBIDDEN', 'Bạn không có quyền đánh giá chuẩn đầu ra ngoài lớp được phân công.');
    }
    const ctx = await resolveClassOutcomesContext(db, cls);
    if (ctx.lock.status === 'FINALIZED') {
      fail(409, 'OUTCOMES_FINALIZED', 'Kết quả chuẩn đầu ra của lớp đã được chốt. Vui lòng mở lại trước khi chỉnh sửa.');
    }

    let items = [];
    const overwriteExisting = body?.overwrite_existing === true;
    const isBulkMode = Array.isArray(body?.student_ids) && body?.outcome_id;
    if (isBulkMode) {
      const manualStatus = oneOf(body, 'manual_status', VALID_MANUAL_STATUSES, { required: true, label: 'kết quả đánh giá' });
      const comment = text(body, 'instructor_comment', { max: 1000, label: 'nhận xét' }) || '';
      for (const sid of body.student_ids) {
        items.push({
          student_id: String(sid),
          outcome_id: String(body.outcome_id),
          manual_status: manualStatus,
          instructor_comment: comment,
          evidence_url: text(body, 'evidence_url', { max: 500 }) || '',
          evidence_name: text(body, 'evidence_name', { max: 200 }) || '',
        });
      }
    } else if (Array.isArray(body?.evaluations)) {
      items = body.evaluations;
    } else if (body?.student_id && body?.outcome_id) {
      items = [body];
    } else {
      fail(422, 'VALIDATION_ERROR', 'Thiếu danh sách đánh giá chuẩn đầu ra.');
    }

    const outById = new Map(ctx.outcomes.map((o) => [o.id, o]));
    const activeStudentSet = new Set(
      (await db.prepare("SELECT student_id FROM class_enrollments WHERE subject_class_id = ? AND status = 'ACTIVE'").all(cls.id)).map((r) => r.student_id)
    );

    const now = nowIso();
    let updatedCount = 0;
    let skippedExistingCount = 0;

    await tx(db, async () => {
      for (const ev of items) {
        const sid = String(ev?.student_id || '').trim();
        const oid = String(ev?.outcome_id || '').trim();
        if (!activeStudentSet.has(sid)) {
          fail(422, 'STUDENT_NOT_IN_CLASS', `Học viên (${sid}) không thuộc lớp môn học này.`);
        }
        const outcome = outById.get(oid);
        if (!outcome) fail(404, 'OUTCOME_NOT_FOUND', `Chuẩn đầu ra (${oid}) không thuộc lớp môn học này.`);
        if (outcome.eval_method !== 'INSTRUCTOR') {
          fail(422, 'CANNOT_MANUALLY_OVERRIDE_AUTO_OUTCOME', `Chuẩn đầu ra "${outcome.code}" đánh giá theo kết quả học tập nên không thể sửa thủ công trực tiếp.`);
        }

        const nextStatus = oneOf(ev, 'manual_status', VALID_MANUAL_STATUSES, { required: true, label: 'trạng thái đánh giá' });
        const comment = 'instructor_comment' in (ev || {}) ? String(ev.instructor_comment || '').trim().slice(0, 1000) : null;
        const evidenceUrl = 'evidence_url' in (ev || {}) ? String(ev.evidence_url || '').trim().slice(0, 500) : null;
        const evidenceName = 'evidence_name' in (ev || {}) ? String(ev.evidence_name || '').trim().slice(0, 200) : null;

        const existing = await db
          .prepare('SELECT * FROM student_course_outcome_results WHERE subject_class_id = ? AND student_id = ? AND outcome_id = ?')
          .get(cls.id, sid, oid);

        if (existing?.is_finalized) {
          fail(409, 'OUTCOMES_FINALIZED', 'Kết quả chuẩn đầu ra của học viên này đã được chốt.');
        }

        if (isBulkMode && existing && existing.status !== 'NOT_EVALUATED' && !overwriteExisting) {
          skippedExistingCount++;
          continue;
        }

        const prevStatus = existing?.status || 'NOT_EVALUATED';
        if (existing) {
          await db
            .prepare(
              `UPDATE student_course_outcome_results
               SET status = ?, manual_status = ?,
                   instructor_comment = COALESCE(?, instructor_comment),
                   evidence_url = COALESCE(?, evidence_url),
                   evidence_name = COALESCE(?, evidence_name),
                   evaluated_by = ?, evaluated_by_name = ?, evaluated_at = ?, updated_at = ?
               WHERE id = ?`
            )
            .run(nextStatus, nextStatus, comment, evidenceUrl, evidenceName, user.id, user.full_name || '', now, now, existing.id);
        } else {
          await db
            .prepare(
              `INSERT INTO student_course_outcome_results (
                 id, subject_class_id, cohort_id, course_id, student_id, outcome_id,
                 eval_method, pass_threshold_pct, is_required, status, computed_pct, earned_points, max_points,
                 manual_status, instructor_comment, evidence_url, evidence_name, breakdown_json, config_warning,
                 is_finalized, finalized_status, finalized_pct, has_source_drift, drift_detail_json,
                 evaluated_by, evaluated_by_name, evaluated_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, 'INSTRUCTOR', NULL, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, '[]', NULL, 0, NULL, NULL, 0, NULL, ?, ?, ?, ?)`
            )
            .run(
              makeUuid('scor'), cls.id, cls.cohort_id || null, cls.course_id, sid, oid,
              outcome.is_required === false ? 0 : 1, nextStatus, nextStatus,
              comment || '', evidenceUrl || '', evidenceName || '', user.id, user.full_name || '', now, now
            );
        }

        updatedCount++;
        if (prevStatus !== nextStatus || comment) {
          await db
            .prepare(
              `INSERT INTO outcome_evaluation_logs (
                 id, subject_class_id, cohort_id, student_id, outcome_id, action,
                 previous_status, new_status, previous_pct, new_pct, reason, actor_id, actor_name, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`
            )
            .run(
              makeUuid('oel'), cls.id, cls.cohort_id || null, sid, oid,
              isBulkMode ? 'BULK_MANUAL_EVALUATE' : 'MANUAL_EVALUATE',
              prevStatus, nextStatus, comment || (isBulkMode ? 'Đánh giá hàng loạt' : 'Giảng viên đánh giá trực tiếp'),
              user.id, user.full_name || '', now
            );
        }
      }
    });

    return { class_id: cls.id, updated_count: updatedCount, skipped_existing_count: skippedExistingCount };
  });

  route('POST', '/classes/:id/outcomes/finalize', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.finalize');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const role = await classRole(db, user, cls);
    if (!role || ['STUDENT', 'TEACHING_ASSISTANT'].includes(role)) {
      fail(403, 'OUTCOME_FINALIZE_FORBIDDEN', 'Bạn không có quyền chốt kết quả chuẩn đầu ra của lớp này.');
    }

    const { ctx, conflictMap, results } = await evaluateAndSyncClassOutcomes(db, cls, {
      actor: user,
      reason: 'Tính lại trước khi chốt kết quả chuẩn đầu ra',
    });
    if (!ctx.has_outcomes) {
      fail(422, 'NO_OUTCOMES_CONFIGURED', 'Lớp môn học chưa khai báo chuẩn đầu ra.');
    }
    if (conflictMap.size > 0) {
      fail(
        422,
        'MULTIPLE_ACTIVE_CLASSES_CONFLICT',
        `Phát hiện ${conflictMap.size} học viên đang ghi danh đồng thời nhiều lớp cùng môn trong khóa học. Vui lòng xử lý ghi danh trước khi chốt.`
      );
    }

    const now = nowIso();
    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO class_outcome_locks (subject_class_id, status, finalized_at, finalized_by, finalized_by_name, reopen_reason, updated_at)
           VALUES (?, 'FINALIZED', ?, ?, ?, '', ?)
           ON CONFLICT (subject_class_id) DO UPDATE SET
             status = 'FINALIZED', finalized_at = excluded.finalized_at,
             finalized_by = excluded.finalized_by, finalized_by_name = excluded.finalized_by_name, updated_at = excluded.updated_at`
        )
        .run(cls.id, now, user.id, user.full_name || '', now);

      for (const r of results) {
        await db
          .prepare(
            `UPDATE student_course_outcome_results
             SET is_finalized = 1, finalized_status = status, finalized_pct = computed_pct,
                 has_source_drift = 0, drift_detail_json = NULL, updated_at = ?
             WHERE id = ?`
          )
          .run(now, r.id);

        await db
          .prepare(
            `INSERT INTO outcome_evaluation_logs (
               id, subject_class_id, cohort_id, student_id, outcome_id, action,
               previous_status, new_status, previous_pct, new_pct, reason, actor_id, actor_name, created_at
             ) VALUES (?, ?, ?, ?, ?, 'FINALIZE', ?, ?, ?, ?, 'Chốt kết quả chuẩn đầu ra lớp môn học', ?, ?, ?)`
          )
          .run(makeUuid('oel'), cls.id, cls.cohort_id || null, r.student_id, r.outcome_id, r.status, r.status, r.computed_pct ?? null, r.computed_pct ?? null, user.id, user.full_name || '', now);
      }
    });

    return { class_id: cls.id, status: 'FINALIZED', finalized_at: now, finalized_count: results.length };
  });

  route('POST', '/classes/:id/outcomes/reopen', async ({ db, user, body, params }) => {
    requireOutcomePermission(user, 'outcomes.finalize');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const role = await classRole(db, user, cls);
    if (!role || ['STUDENT', 'TEACHING_ASSISTANT'].includes(role)) {
      fail(403, 'OUTCOME_REOPEN_FORBIDDEN', 'Bạn không có quyền mở lại kết quả chuẩn đầu ra đã chốt.');
    }
    const reason = text(body, 'reason', { required: true, min: 3, max: 500, label: 'lý do mở lại kết quả' });
    const now = nowIso();
    const existingRows = await db.prepare('SELECT * FROM student_course_outcome_results WHERE subject_class_id = ?').all(cls.id);

    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO class_outcome_locks (subject_class_id, status, finalized_at, finalized_by, finalized_by_name, reopen_reason, updated_at)
           VALUES (?, 'OPEN', NULL, NULL, NULL, ?, ?)
           ON CONFLICT (subject_class_id) DO UPDATE SET
             status = 'OPEN', reopen_reason = excluded.reopen_reason, updated_at = excluded.updated_at`
        )
        .run(cls.id, reason, now);

      for (const r of existingRows) {
        await db
          .prepare('UPDATE student_course_outcome_results SET is_finalized = 0, has_source_drift = 0, drift_detail_json = NULL, updated_at = ? WHERE id = ?')
          .run(now, r.id);
        await db
          .prepare(
            `INSERT INTO outcome_evaluation_logs (
               id, subject_class_id, cohort_id, student_id, outcome_id, action,
               previous_status, new_status, previous_pct, new_pct, reason, actor_id, actor_name, created_at
             ) VALUES (?, ?, ?, ?, ?, 'REOPEN', ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(makeUuid('oel'), cls.id, cls.cohort_id || null, r.student_id, r.outcome_id, r.finalized_status || r.status, r.status, r.finalized_pct ?? null, r.computed_pct ?? null, reason, user.id, user.full_name || '', now);
      }

      if (body?.recalculate_immediately !== false) {
        await evaluateAndSyncClassOutcomes(db, cls, { actor: user, reason: `Mở lại bảng kết quả: ${reason}` });
      }
    });

    return { class_id: cls.id, status: 'OPEN', reopen_reason: reason };
  });

  route('GET', '/classes/:id/outcomes/logs', async ({ db, user, params, url }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const role = await classRole(db, user, cls);
    if (!role || role === 'STUDENT') fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không có quyền xem lịch sử đánh giá chuẩn đầu ra.');
    const studentId = (url.searchParams.get('student_id') || '').trim();
    const outcomeId = (url.searchParams.get('outcome_id') || '').trim();
    const where = ['l.subject_class_id = ?'];
    const p = [cls.id];
    if (studentId) { where.push('l.student_id = ?'); p.push(studentId); }
    if (outcomeId) { where.push('l.outcome_id = ?'); p.push(outcomeId); }
    const rows = await db
      .prepare(
        `SELECT l.*, u.code AS student_code, u.full_name AS student_name
         FROM outcome_evaluation_logs l
         LEFT JOIN users u ON u.id = l.student_id
         WHERE ${where.join(' AND ')}
         ORDER BY l.created_at DESC
         LIMIT 200`
      )
      .all(...p);
    return { class_id: cls.id, items: rows };
  });

  // =========================================================================
  // 2. TỔNG HỢP, TRUY XUẤT & ĐIỀU KIỆN HOÀN THÀNH TẠI KHÓA HỌC (§10 & §11)
  // =========================================================================

  route('GET', '/cohorts/:id/outcomes', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy khóa học.');
    if (!isAdmin(user) && !sameDept(user, cohort.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền truy cập dữ liệu chuẩn đầu ra của khóa học ngoài đơn vị phụ trách.');
    }
    return await computeCohortOutcomesSummaryAndMatrix(db, cohort);
  });

  route('GET', '/cohorts/:id/outcomes/students/:studentId', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy khóa học.');
    if (!isAdmin(user) && !sameDept(user, cohort.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền xem chi tiết học viên ngoài đơn vị phụ trách.');
    }
    const report = await computeCohortOutcomesSummaryAndMatrix(db, cohort);
    const stRow = report.students.find((s) => s.student_id === params.studentId);
    if (!stRow) fail(404, 'STUDENT_NOT_IN_COHORT', 'Không tìm thấy học viên trong khóa học này.');
    return {
      cohort: { id: cohort.id, code: cohort.code, title: cohort.title },
      program_outcomes: report.program_outcomes,
      student: stRow,
    };
  });

  route('GET', '/cohorts/:id/outcomes/completion-check', async ({ db, user, params, url }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(params.id);
    if (!cohort) fail(404, 'COHORT_NOT_FOUND', 'Không tìm thấy khóa học.');
    if (!isAdmin(user) && !sameDept(user, cohort.department_id)) {
      fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền kiểm tra điều kiện chuẩn đầu ra của khóa học ngoài đơn vị phụ trách.');
    }
    const studentId = (url.searchParams.get('student_id') || '').trim() || null;
    return await computeCohortCompletionEligibility(db, cohort, studentId);
  });

  // =========================================================================
  // 3. GIAO DIỆN HỌC VIÊN WEB/APP (§12 — KHÓA HỌC CỦA TÔI & MÔN HỌC CỦA TÔI)
  // =========================================================================

  route('GET', '/learn/outcomes', async ({ db, user }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const cohorts = await db
      .prepare(
        `SELECT pc.*
         FROM cohort_enrollments ce
         JOIN program_cohorts pc ON pc.id = ce.cohort_id
         WHERE ce.student_id = ? AND ce.status = 'ACTIVE'
         ORDER BY pc.created_at DESC`
      )
      .all(user.id);

    const items = [];
    for (const coh of cohorts) {
      const report = await computeCohortOutcomesSummaryAndMatrix(db, coh, { targetStudentIds: [user.id] });
      if (!report.has_outcomes) continue;
      const myRow = report.students.find((s) => s.student_id === user.id);
      if (!myRow) continue;
      const total = report.program_outcomes.length;
      const passed = myRow.passed_count;
      items.push({
        cohort_id: coh.id,
        cohort_code: coh.code,
        cohort_title: coh.title,
        passed_count: passed,
        total_outcomes: total,
        completion_pct: total > 0 ? round2((passed / total) * 100) : 0,
        mandatory_status: myRow.mandatory_status,
        missing_mandatory_outcomes: myRow.missing_mandatory_outcomes,
        outcomes: report.program_outcomes.map((po) => {
          const cell = myRow.cells[po.id];
          return {
            id: po.id,
            code: po.code,
            name: po.name,
            is_required: po.is_required,
            status: cell?.status || 'NOT_EVALUATED',
          };
        }),
      });
    }
    return { items };
  });

  route('GET', '/learn/classes/:id/outcomes', async ({ db, user, params }) => {
    requireOutcomePermission(user, 'outcomes.view');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const enrolled = await db
      .prepare("SELECT 1 FROM class_enrollments WHERE subject_class_id = ? AND student_id = ? AND status = 'ACTIVE'")
      .get(cls.id, user.id);
    if (!enrolled && !isAdmin(user)) {
      fail(403, 'NOT_ENROLLED', 'Bạn chưa tham gia lớp môn học này.');
    }

    const { ctx, results } = await evaluateAndSyncClassOutcomes(db, cls, { studentIds: [user.id] });
    const activeOutcomes = ctx.outcomes.filter((o) => (o.status || 'ACTIVE') === 'ACTIVE');
    if (activeOutcomes.length === 0) {
      return { class_id: cls.id, has_outcomes: false, passed_count: 0, total_outcomes: 0, items: [] };
    }

    // Lấy danh sách bài tập/bài thi đang mở để gợi ý học viên hoàn thành các nguồn còn thiếu
    const openAssigns = await db
      .prepare("SELECT id, assignment_bank_item_id, title, due_at FROM class_assignments WHERE subject_class_id = ? AND status = 'PUBLISHED'")
      .all(cls.id);
    const openExams = await db
      .prepare("SELECT id, source_template_id, title, close_at FROM class_exams WHERE subject_class_id = ? AND status = 'PUBLISHED'")
      .all(cls.id);

    const resMap = new Map(results.filter((r) => r.student_id === user.id).map((r) => [r.outcome_id, r]));
    let passedCount = 0;
    const items = activeOutcomes.map((o) => {
      const r = resMap.get(o.id);
      const effStatus = r ? (r.is_finalized ? (r.finalized_status || r.status) : r.status) : 'NOT_EVALUATED';
      const effPct = r ? (r.is_finalized ? r.finalized_pct : r.computed_pct) : null;
      if (effStatus === 'PASSED') passedCount++;

      // Gợi ý các bài đánh giá đang mở liên kết tới chuẩn đầu ra này (không lộ cấu hình quản trị nội bộ)
      const outcomeLinks = ctx.assessment_links.filter((l) => l.outcome_id === o.id);
      const relatedActivities = [];
      const seenAct = new Set();
      for (const lnk of outcomeLinks) {
        if (lnk.source_type === 'CLASS_ASSIGNMENT' || lnk.source_type === 'ASSIGNMENT') {
          for (const a of openAssigns) {
            if ((lnk.source_type === 'CLASS_ASSIGNMENT' && a.id === lnk.source_id) || (lnk.source_type === 'ASSIGNMENT' && a.assignment_bank_item_id === lnk.source_id)) {
              if (!seenAct.has(`A:${a.id}`)) {
                seenAct.add(`A:${a.id}`);
                relatedActivities.push({ type: 'ASSIGNMENT', id: a.id, title: a.title, link: `/learn/classes/${cls.id}?tab=assignments` });
              }
            }
          }
        } else if (lnk.source_type === 'CLASS_EXAM' || lnk.source_type === 'EXAM') {
          for (const ex of openExams) {
            if ((lnk.source_type === 'CLASS_EXAM' && ex.id === lnk.source_id) || (lnk.source_type === 'EXAM' && ex.source_template_id === lnk.source_id)) {
              if (!seenAct.has(`E:${ex.id}`)) {
                seenAct.add(`E:${ex.id}`);
                relatedActivities.push({ type: 'EXAM', id: ex.id, title: ex.title, link: `/learn/exams` });
              }
            }
          }
        }
      }

      return {
        id: o.id,
        code: o.code,
        name: o.name,
        eval_method: o.eval_method,
        pass_threshold_pct: o.pass_threshold_pct,
        is_required: o.is_required,
        status: effStatus,
        computed_pct: effPct !== null && effPct !== undefined ? Number(effPct) : null,
        instructor_comment: r?.instructor_comment || '',
        related_activities: effStatus === 'PASSED' ? [] : relatedActivities,
      };
    });

    return {
      class_id: cls.id,
      class_code: cls.code,
      course_title: cls.title,
      has_outcomes: true,
      passed_count: passedCount,
      total_outcomes: items.length,
      completion_pct: items.length > 0 ? round2((passedCount / items.length) * 100) : 0,
      items,
    };
  });
}
