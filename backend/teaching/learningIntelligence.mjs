/**
 * LMSPLUS Learning Intelligence (TOEIC 2 kỹ năng: Listening & Reading).
 *
 * Phạm vi nghiêm ngặt:
 *  - Chỉ phân tích các môn/lớp TOEIC Listening & Reading (TOE101 / TOE102 hoặc metadata toeic_skill = LISTENING | READING).
 *  - KHÔNG tính các môn Speaking/Writing/giao tiếp bổ trợ (như SKL101) vào điểm ước lượng /990.
 *  - Điểm quy đổi /495 và /990 là điểm ƯỚC LƯỢNG THAM KHẢO NỘI BỘ từ kết quả luyện tập & kiểm tra trên LMS,
 *    không phải điểm thi TOEIC ETS chính thức.
 */

import { fail } from './http.mjs';
import { isAdmin, isStaff, isHeadOfDepartment, isInstructor, safeJson, userTenantId } from './scope.mjs';

const VALID_TARGETS = new Set([550, 600, 650, 700, 750, 800, 850, 900]);

const PART_META = {
  1: { part: 1, skill: 'LISTENING', label: 'Part 1', title: 'Mô tả tranh (Photographs)', official_count: 6, base_target_700: 0.80, lesson_codes: ['B03', 'B04'] },
  2: { part: 2, skill: 'LISTENING', label: 'Part 2', title: 'Hỏi – đáp (Question-Response)', official_count: 25, base_target_700: 0.74, lesson_codes: ['B05', 'B06'] },
  3: { part: 3, skill: 'LISTENING', label: 'Part 3', title: 'Hội thoại ngắn (Conversations)', official_count: 39, base_target_700: 0.68, lesson_codes: ['B07', 'B08'] },
  4: { part: 4, skill: 'LISTENING', label: 'Part 4', title: 'Bài nói ngắn (Short Talks)', official_count: 30, base_target_700: 0.68, lesson_codes: ['B09', 'B10'] },
  5: { part: 5, skill: 'READING', label: 'Part 5', title: 'Hoàn thành câu (Incomplete Sentences)', official_count: 30, base_target_700: 0.72, lesson_codes: ['B05', 'B06'] },
  6: { part: 6, skill: 'READING', label: 'Part 6', title: 'Hoàn thành đoạn văn (Text Completion)', official_count: 16, base_target_700: 0.68, lesson_codes: ['B07', 'B08'] },
  7: { part: 7, skill: 'READING', label: 'Part 7', title: 'Đọc hiểu văn bản (Reading Comprehension)', official_count: 54, base_target_700: 0.65, lesson_codes: ['B09', 'B10', 'B11'] },
};

const SKILL_DISCLAIMER =
  'Điểm /495 và /990 là ước lượng tham khảo nội bộ dựa trên độ chính xác các bài luyện tập và kiểm tra trong LMS, không phải điểm thi TOEIC ETS chính thức.';

function normalizeTargetScore(raw) {
  const n = Number(raw);
  if (VALID_TARGETS.has(n)) return n;
  return 700;
}

function roundTo5(val, maxScore = 495) {
  const minScore = maxScore === 990 ? 10 : 5;
  return Math.max(minScore, Math.min(maxScore, Math.round(val / 5) * 5));
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Kiểm tra xem khóa học / lớp học có thuộc phạm vi TOEIC 2 kỹ năng (Listening & Reading) hay không.
 * Loại trừ tường minh SKL101 / Speaking / Writing.
 */
function detectToeicLrSkill(courseRow, classRow = null) {
  const code = String(courseRow?.code || classRow?.code || '').toUpperCase();
  const title = String(courseRow?.title || classRow?.title || '').toUpperCase();
  const subject = String(courseRow?.subject || classRow?.subject || '').toUpperCase();
  const combined = `${code} ${title} ${subject}`;
  if (code.startsWith('SKL') || combined.includes('SPEAKING') || combined.includes('WRITING')) {
    return null;
  }
  if (code.startsWith('TOE101') || (combined.includes('TOEIC') && combined.includes('LISTENING'))) {
    return 'LISTENING';
  }
  if (code.startsWith('TOE102') || (combined.includes('TOEIC') && combined.includes('READING'))) {
    return 'READING';
  }
  return null;
}

/**
 * Đường cong quy đổi tham khảo nội bộ từ số câu đúng ước tính /100 sang thang TOEIC 5–495.
 * Reading thường chặt hơn Listening ~15–25 điểm ở vùng 60–80 câu đúng.
 */
function estimateSectionScaled(correctPer100, skill) {
  if (correctPer100 === null || correctPer100 === undefined || Number.isNaN(correctPer100)) {
    return null;
  }
  const c = clamp(Number(correctPer100), 0, 100);
  const knotsL = [
    [0, 5], [15, 45], [30, 105], [45, 195], [55, 255], [65, 325],
    [72, 370], [80, 415], [86, 445], [92, 475], [100, 495],
  ];
  const knotsR = [
    [0, 5], [15, 35], [30, 90], [45, 175], [55, 235], [65, 305],
    [72, 345], [80, 385], [86, 415], [92, 455], [100, 495],
  ];
  const knots = skill === 'LISTENING' ? knotsL : knotsR;
  for (let i = 1; i < knots.length; i++) {
    const [x0, y0] = knots[i - 1];
    const [x1, y1] = knots[i];
    if (c <= x1) {
      const t = (c - x0) / Math.max(1, x1 - x0);
      return roundTo5(y0 + t * (y1 - y0));
    }
  }
  return 495;
}

function intervalMargin(sampleCount) {
  if (sampleCount >= 140) return 20;
  if (sampleCount >= 60) return 30;
  if (sampleCount >= 20) return 40;
  if (sampleCount >= 1) return 55;
  return null;
}

function confidenceLabel(sampleCount) {
  if (sampleCount >= 20) return { key: 'HIGH', label: 'Đủ dữ liệu' };
  if (sampleCount >= 6) return { key: 'MEDIUM', label: 'Cần thêm mẫu' };
  if (sampleCount >= 1) return { key: 'LOW', label: 'Mẫu ít' };
  return { key: 'NONE', label: 'Chưa có dữ liệu' };
}

function targetAccuracyForPart(part, targetScore) {
  const meta = PART_META[part];
  if (!meta) return 0.7;
  // Linear shift around 700 target: ±50 pts ≈ ±0.05 accuracy
  const shift = (targetScore - 700) / 1000;
  return clamp(Math.round((meta.base_target_700 + shift) * 100) / 100, 0.45, 0.92);
}

function overallStatus(estimatedTotal, targetScore) {
  if (estimatedTotal === null) return { key: 'NO_DATA', label: 'Chưa đủ dữ liệu' };
  const gap = estimatedTotal - targetScore;
  if (gap >= 0) return { key: 'ON_TARGET', label: 'Đạt mục tiêu' };
  if (gap >= -60) return { key: 'CLOSE', label: 'Đang bám sát' };
  return { key: 'PRIORITY', label: 'Ưu tiên củng cố' };
}

function inferPartFromLessonCode(skill, lessonCode) {
  const code = String(lessonCode || '').toUpperCase();
  for (const meta of Object.values(PART_META)) {
    if (meta.skill === skill && meta.lesson_codes.includes(code)) {
      return meta.part;
    }
  }
  return null;
}

function inferPartFromSpec(spec, defaultSkill) {
  const metaPart = Number(spec?.metadata?.toeic_part);
  if (metaPart >= 1 && metaPart <= 7) return metaPart;
  const tags = Array.isArray(spec?.tags) ? spec.tags : [];
  for (const tag of tags) {
    const m = String(tag).toUpperCase().match(/PART[-_ ]?([1-7])/);
    if (m) return Number(m[1]);
  }
  const title = String(spec?.answer_key?.group_title || spec?.prompt || '');
  const mTitle = title.match(/Part\s*([1-7])/i);
  if (mTitle) return Number(mTitle[1]);
  return defaultSkill === 'LISTENING' ? 2 : 5;
}

const DEFAULT_SKILL_MODE_VALUES = new Set(['LISTENING', 'READING', 'BOTH']);

function settingsMetaKey(tenantId) {
  return `li_settings:${tenantId || 'ten_default'}`;
}

async function loadTenantLiSettings(db, tenantId) {
  const row = await db.prepare('SELECT value FROM app_meta WHERE key = ?').get(settingsMetaKey(tenantId));
  if (row && row.value) {
    const parsed = safeJson(row.value, null);
    if (parsed && typeof parsed === 'object') {
      const courses = Array.isArray(parsed.courses)
        ? parsed.courses
            .filter((c) => c && c.course_id && DEFAULT_SKILL_MODE_VALUES.has(String(c.skill_mode || '').toUpperCase()))
            .map((c) => ({ course_id: String(c.course_id), skill_mode: String(c.skill_mode).toUpperCase() }))
        : [];
      return {
        is_custom: true,
        enabled: parsed.enabled !== false,
        default_target_score: normalizeTargetScore(parsed.default_target_score ?? 700),
        courses,
        updated_at: parsed.updated_at || null,
        updated_by: parsed.updated_by || null,
      };
    }
  }
  return {
    is_custom: false,
    enabled: true,
    default_target_score: 700,
    courses: [],
    updated_at: null,
    updated_by: null,
  };
}

function resolveConfiguredSkillMode(settings, courseRow, classRow = null) {
  if (!settings?.enabled) return null;
  if (settings.is_custom) {
    const cid = courseRow?.id || classRow?.course_id || null;
    if (!cid) return null;
    const found = settings.courses.find((c) => c.course_id === cid);
    return found ? found.skill_mode : null;
  }
  return detectToeicLrSkill(courseRow, classRow);
}

function canInspectOtherStudent(user) {
  return isAdmin(user) || isStaff(user) || isHeadOfDepartment(user) || isInstructor(user);
}

async function computeStudentReport(db, { studentId, tenantId, targetScore, settings = null }) {
  const liSettings = settings || (await loadTenantLiSettings(db, tenantId));
  const student = await db
    .prepare(`SELECT id, code, email, full_name, department_id, tenant_id FROM users WHERE id = ? AND tenant_id = ?`)
    .get(studentId, tenantId);
  if (!student) {
    fail(404, 'STUDENT_NOT_FOUND', 'Không tìm thấy học viên trong trung tâm hiện tại.');
  }

  if (!liSettings.enabled) {
    return {
      eligible: false,
      disabled_by_admin: true,
      target_score: targetScore,
      student: { id: student.id, code: student.code, full_name: student.full_name, email: student.email },
      scope_notice: 'Quản trị viên đã tạm tắt tính năng Learning Intelligence cho trung tâm này.',
      disclaimer: SKILL_DISCLAIMER,
      is_reference_estimate: true,
      excluded_classes: [],
      summary: null,
      skills: null,
      parts: [],
      strengths: [],
      weaknesses: [],
      attendance: null,
      recommendations: [],
      attempts: [],
    };
  }

  // Load enrolled active classes joined with course info
  const enrollments = await db
    .prepare(
      `SELECT sc.id AS class_id, sc.code AS class_code, sc.title AS class_title, sc.subject AS class_subject,
              sc.course_id AS raw_course_id, sc.instructor_name, c.id AS course_id, c.code AS course_code,
              c.title AS course_title, c.subject AS course_subject, c.lessons_count
       FROM class_enrollments ce
       JOIN subject_classes sc ON sc.id = ce.subject_class_id
       LEFT JOIN courses c ON c.id = sc.course_id
       WHERE ce.student_id = ? AND ce.status = 'ACTIVE' AND sc.tenant_id = ?
       ORDER BY c.code`
    )
    .all(studentId, tenantId);

  const toeicClasses = [];
  const excludedClasses = [];
  for (const row of enrollments) {
    const skill = resolveConfiguredSkillMode(
      liSettings,
      { id: row.course_id || row.raw_course_id, code: row.course_code, title: row.course_title, subject: row.course_subject },
      { course_id: row.raw_course_id, code: row.class_code, title: row.class_title, subject: row.class_subject }
    );
    if (skill) {
      toeicClasses.push({ ...row, skill });
    } else {
      excludedClasses.push({ class_id: row.class_id, class_code: row.class_code, title: row.class_title });
    }
  }

  if (toeicClasses.length === 0) {
    return {
      eligible: false,
      target_score: targetScore,
      student: { id: student.id, code: student.code, full_name: student.full_name, email: student.email },
      scope_notice: 'Học viên chưa ghi danh khóa học nào được quản trị viên gắn Learning Intelligence.',
      disclaimer: SKILL_DISCLAIMER,
      is_reference_estimate: true,
      excluded_classes: excludedClasses,
      summary: null,
      skills: null,
      parts: [],
      strengths: [],
      weaknesses: [],
      attendance: null,
      recommendations: [],
      attempts: [],
    };
  }

  const classIds = toeicClasses.map((c) => c.class_id);
  const classSkillMap = new Map(toeicClasses.map((c) => [c.class_id, c.skill]));
  const ph = classIds.map(() => '?').join(',');

  // Load exams + exam questions for these classes
  const exams = await db
    .prepare(
      `SELECT id, subject_class_id, course_id, title, description, time_limit_minutes, pass_score_pct, status
       FROM class_exams
       WHERE subject_class_id IN (${ph}) AND status = 'PUBLISHED'
       ORDER BY created_at`
    )
    .all(...classIds);
  const examMap = new Map(exams.map((e) => [e.id, e]));

  const eqRows = exams.length
    ? await db
        .prepare(
          `SELECT id, exam_id, bank_question_id, question_snapshot_json, points
           FROM class_exam_questions
           WHERE exam_id IN (${exams.map(() => '?').join(',')})`
        )
        .all(...exams.map((e) => e.id))
    : [];
  const eqById = new Map(eqRows.map((r) => [r.id, { ...r, spec: safeJson(r.question_snapshot_json, {}) }]));

  // Load graded attempts
  const attemptRows = await db
    .prepare(
      `SELECT id, exam_id, subject_class_id, item_grades_json, auto_score, manual_score,
              total_score, max_score, grading_status, submitted_at, started_at
       FROM class_exam_attempts
       WHERE student_id = ? AND subject_class_id IN (${ph})
         AND grading_status IN ('AUTO_GRADED', 'GRADED', 'PENDING_MANUAL')
       ORDER BY COALESCE(submitted_at, started_at) ASC`
    )
    .all(studentId, ...classIds);

  // Aggregate accuracy per Part (1..7) & per Skill
  const partStats = {};
  for (let p = 1; p <= 7; p++) {
    partStats[p] = { correct: 0, total: 0, recent_correct: 0, recent_total: 0 };
  }
  const skillRaw = {
    LISTENING: { correct: 0, total: 0, latest_exam_correct: null, latest_exam_total: null },
    READING: { correct: 0, total: 0, latest_exam_correct: null, latest_exam_total: null },
  };

  const attemptSummaries = [];
  const attemptedExamIds = new Set();

  for (const att of attemptRows) {
    const skill = classSkillMap.get(att.subject_class_id) || 'LISTENING';
    const exam = examMap.get(att.exam_id);
    attemptedExamIds.add(att.exam_id);
    const grades = safeJson(att.item_grades_json, {});

    let attCorrect = 0;
    let attTotal = 0;
    const attPartMap = {};

    for (const [eqId, grade] of Object.entries(grades || {})) {
      if (!grade || typeof grade !== 'object') continue;
      const eq = eqById.get(eqId);
      const spec = eq?.spec || {};
      const part = inferPartFromSpec(spec, skill);

      if (grade.question_type === 'QUESTION_GROUP' && grade.normalized_response?.child_grades) {
        const childrenSpec = Array.isArray(spec.child_questions) ? spec.child_questions : [];
        const childSpecMap = new Map(childrenSpec.map((c) => [c.id, c]));
        for (const [cid, cg] of Object.entries(grade.normalized_response.child_grades)) {
          if (!cg || cg.grading_status === 'PENDING_REVIEW') continue;
          const cs = childSpecMap.get(cid);
          const cPart = Number(cs?.toeic_part) >= 1 && Number(cs?.toeic_part) <= 7 ? Number(cs.toeic_part) : part;
          const ok = Boolean(cg.is_correct);
          partStats[cPart].total += 1;
          if (ok) partStats[cPart].correct += 1;
          skillRaw[PART_META[cPart].skill].total += 1;
          if (ok) skillRaw[PART_META[cPart].skill].correct += 1;
          attTotal += 1;
          if (ok) attCorrect += 1;
          attPartMap[cPart] = attPartMap[cPart] || { correct: 0, total: 0 };
          attPartMap[cPart].total += 1;
          if (ok) attPartMap[cPart].correct += 1;
        }
      } else if (grade.grading_status !== 'PENDING_REVIEW') {
        const ok = Boolean(grade.is_correct);
        partStats[part].total += 1;
        if (ok) partStats[part].correct += 1;
        skillRaw[PART_META[part].skill].total += 1;
        if (ok) skillRaw[PART_META[part].skill].correct += 1;
        attTotal += 1;
        if (ok) attCorrect += 1;
        attPartMap[part] = attPartMap[part] || { correct: 0, total: 0 };
        attPartMap[part].total += 1;
        if (ok) attPartMap[part].correct += 1;
      }
    }

    const rawSkill = classSkillMap.get(att.subject_class_id) || 'LISTENING';
    const inferDominantSkill = () => {
      if (rawSkill === 'LISTENING' || rawSkill === 'READING') return rawSkill;
      let lCnt = 0;
      let rCnt = 0;
      for (const [pStr, st] of Object.entries(attPartMap)) {
        const pn = Number(pStr);
        if (pn >= 1 && pn <= 4) lCnt += st.total;
        else rCnt += st.total;
      }
      return rCnt > lCnt ? 'READING' : 'LISTENING';
    };
    const effectiveSkill = inferDominantSkill();
    const scorePct = attTotal > 0 ? Math.round((attCorrect / attTotal) * 1000) / 10 : Number(att.max_score) > 0 ? Math.round((Number(att.total_score) / Number(att.max_score)) * 1000) / 10 : 0;
    const estPer100 = Math.round(scorePct);
    const estSectionScore = estimateSectionScaled(estPer100, effectiveSkill);
    if (attTotal >= 50 && skillRaw[effectiveSkill]) {
      skillRaw[effectiveSkill].latest_exam_correct = attCorrect;
      skillRaw[effectiveSkill].latest_exam_total = attTotal;
    }

    attemptSummaries.push({
      attempt_id: att.id,
      exam_id: att.exam_id,
      class_id: att.subject_class_id,
      exam_title: exam?.title || att.exam_id,
      skill: effectiveSkill,
      submitted_at: att.submitted_at || att.started_at,
      correct_count: attCorrect,
      total_count: attTotal,
      score_pct: scorePct,
      estimated_section_score: estSectionScore,
      is_full_test: attTotal >= 90,
    });
  }

  // Compute weighted /100 accuracy from Parts (falls back to raw section accuracy if a part is missing)
  const buildSkillScore = (skill) => {
    const partsForSkill = Object.values(PART_META).filter((m) => m.skill === skill);
    let weightedSum = 0;
    let weightUsed = 0;
    for (const m of partsForSkill) {
      const st = partStats[m.part];
      if (st.total > 0) {
        weightedSum += (st.correct / st.total) * m.official_count;
        weightUsed += m.official_count;
      }
    }
    const raw = skillRaw[skill];
    const acc = weightUsed > 0 ? weightedSum / weightUsed : raw.total > 0 ? raw.correct / raw.total : null;
    const estCorrectPer100 = acc !== null ? Math.round(acc * 100) : null;
    const scaled = estimateSectionScaled(estCorrectPer100, skill);
    const margin = intervalMargin(raw.total);
    return {
      skill,
      label: skill === 'LISTENING' ? 'Listening' : 'Reading',
      raw_correct: raw.correct,
      raw_total: raw.total,
      accuracy_pct: acc !== null ? Math.round(acc * 1000) / 10 : null,
      estimated_correct_per_100: estCorrectPer100,
      estimated_score: scaled,
      range_low: scaled !== null && margin !== null ? roundTo5(scaled - margin) : null,
      range_high: scaled !== null && margin !== null ? roundTo5(scaled + margin) : null,
      confidence: confidenceLabel(raw.total),
      latest_full_correct: raw.latest_exam_correct,
      latest_full_total: raw.latest_exam_total,
    };
  };

  const listening = buildSkillScore('LISTENING');
  const reading = buildSkillScore('READING');
  const hasBoth = listening.estimated_score !== null && reading.estimated_score !== null;
  const estTotal = hasBoth
    ? listening.estimated_score + reading.estimated_score
    : listening.estimated_score !== null
      ? listening.estimated_score * 2
      : reading.estimated_score !== null
        ? reading.estimated_score * 2
        : null;
  const totalLow = hasBoth
    ? listening.range_low + reading.range_low
    : estTotal !== null
      ? Math.max(10, estTotal - 70)
      : null;
  const totalHigh = hasBoth
    ? listening.range_high + reading.range_high
    : estTotal !== null
      ? Math.min(990, estTotal + 70)
      : null;
  const status = overallStatus(estTotal, targetScore);

  // Load lessons & progress for TOE101 & TOE102
  const courseIds = [...new Set(toeicClasses.map((c) => c.course_id).filter(Boolean))];
  const lessonsRows = courseIds.length
    ? await db
        .prepare(
          `SELECT l.id, l.code, l.title, l.chapter_id, ch.course_id, c.code AS course_code
           FROM lessons l
           JOIN chapters ch ON ch.id = l.chapter_id
           JOIN courses c ON c.id = ch.course_id
           WHERE ch.course_id IN (${courseIds.map(() => '?').join(',')})
           ORDER BY c.code, l.sort_order`
        )
        .all(...courseIds)
    : [];
  const lessonByCourseAndCode = new Map();
  const classByCourseCode = new Map(toeicClasses.map((c) => [c.course_code, c.class_id]));
  for (const lr of lessonsRows) {
    lessonByCourseAndCode.set(`${lr.course_code}:${lr.code.toUpperCase()}`, {
      ...lr,
      class_id: classByCourseCode.get(lr.course_code) || null,
    });
  }

  const progressRows = await db
    .prepare(
      `SELECT lesson_id, subject_class_id, status, completed_at
       FROM lesson_progress
       WHERE student_id = ? AND subject_class_id IN (${ph})`
    )
    .all(studentId, ...classIds);
  const completedLessonIds = new Set(progressRows.filter((p) => p.status === 'COMPLETED').map((p) => p.lesson_id));
  const totalLessons = lessonsRows.length;
  const completedLessons = lessonsRows.filter((l) => completedLessonIds.has(l.id)).length;

  // Load attendance & sessions linked to TOEIC lessons
  const attRows = await db
    .prepare(
      `SELECT ar.attendance_status, ar.class_session_id, ar.subject_class_id,
              s.session_title, s.scheduled_start_at, s.lessons_delivery_json
       FROM attendance_records ar
       JOIN sessions s ON s.session_id = ar.class_session_id
       WHERE ar.student_id = ? AND ar.subject_class_id IN (${ph})
       ORDER BY s.scheduled_start_at DESC`
    )
    .all(studentId, ...classIds);

  let presentCount = 0;
  let lateCount = 0;
  let excusedCount = 0;
  let unexcusedCount = 0;
  const missedSessions = [];
  const missedPartsSet = new Set();

  for (const ar of attRows) {
    if (ar.attendance_status === 'PRESENT') presentCount++;
    else if (ar.attendance_status === 'LATE') lateCount++;
    else if (ar.attendance_status === 'EXCUSED_ABSENCE') excusedCount++;
    else if (ar.attendance_status === 'UNEXCUSED_ABSENCE') unexcusedCount++;

    if (ar.attendance_status === 'EXCUSED_ABSENCE' || ar.attendance_status === 'UNEXCUSED_ABSENCE') {
      const skill = classSkillMap.get(ar.subject_class_id) || 'LISTENING';
      const deliv = safeJson(ar.lessons_delivery_json, []);
      const firstLesson = Array.isArray(deliv) && deliv.length > 0 ? deliv[0] : null;
      const part = firstLesson ? inferPartFromLessonCode(skill, firstLesson.code) : null;
      if (part) missedPartsSet.add(part);
      missedSessions.push({
        session_id: ar.class_session_id,
        class_id: ar.subject_class_id,
        skill,
        title: ar.session_title,
        date: ar.scheduled_start_at,
        status: ar.attendance_status,
        lesson_id: firstLesson?.lesson_id || null,
        lesson_code: firstLesson?.code || null,
        lesson_title: firstLesson?.title || null,
        related_part: part,
      });
    }
  }

  const totalSessions = attRows.length;
  const attendedCount = presentCount + lateCount;
  const attendancePct = totalSessions > 0 ? Math.round((attendedCount / totalSessions) * 1000) / 10 : null;

  // Build Part 1..7 breakdown
  const parts = Object.values(PART_META).map((m) => {
    const st = partStats[m.part];
    const acc = st.total > 0 ? st.correct / st.total : null;
    const accPct = acc !== null ? Math.round(acc * 1000) / 10 : null;
    const targetAcc = targetAccuracyForPart(m.part, targetScore);
    const targetPct = Math.round(targetAcc * 100);
    const gapPts = accPct !== null ? Math.round((accPct - targetPct) * 10) / 10 : null;
    let partStatus = 'NO_DATA';
    if (acc !== null) {
      if (acc >= targetAcc + 0.05) partStatus = 'STRONG';
      else if (acc >= targetAcc - 0.05) partStatus = 'ON_TRACK';
      else partStatus = 'NEEDS_WORK';
    }
    const courseCode = m.skill === 'LISTENING' ? 'TOE101' : 'TOE102';
    const relatedLessons = m.lesson_codes
      .map((lc) => lessonByCourseAndCode.get(`${courseCode}:${lc}`))
      .filter(Boolean)
      .map((l) => ({
        lesson_id: l.id,
        class_id: l.class_id,
        code: l.code,
        title: l.title,
        completed: completedLessonIds.has(l.id),
      }));

    return {
      part: m.part,
      label: m.label,
      title: m.title,
      skill: m.skill,
      official_count: m.official_count,
      correct: st.correct,
      total: st.total,
      accuracy_pct: accPct,
      target_pct: targetPct,
      gap_pct: gapPts,
      status: partStatus,
      confidence: confidenceLabel(st.total),
      missed_related_session: missedPartsSet.has(m.part),
      related_lessons: relatedLessons,
    };
  });

  const testedParts = parts.filter((p) => p.total > 0);
  const strengths = [...testedParts]
    .filter((p) => p.status === 'STRONG' || (p.gap_pct !== null && p.gap_pct >= 0))
    .sort((a, b) => (b.gap_pct ?? -999) - (a.gap_pct ?? -999))
    .slice(0, 3);
  const weaknesses = [...testedParts]
    .filter((p) => p.status === 'NEEDS_WORK' || (p.gap_pct !== null && p.gap_pct < 0))
    .sort((a, b) => (a.gap_pct ?? 999) - (b.gap_pct ?? 999))
    .slice(0, 4);

  // Personalized Practice Recommendations
  const recommendations = [];
  for (const wk of weaknesses) {
    const lesson = wk.related_lessons.find((l) => !l.completed) || wk.related_lessons[0];
    const missNote = wk.missed_related_session
      ? ' Có buổi học liên quan bạn đã vắng mặt — nên học bù bài này trước.'
      : '';
    recommendations.push({
      id: `rec_part_${wk.part}`,
      priority: recommendations.length + 1,
      type: 'PART_DRILL',
      part: wk.part,
      skill: wk.skill,
      title: `Ưu tiên củng cố ${wk.label}: ${wk.title}`,
      reason: `Hiện đạt ${wk.accuracy_pct}% (${wk.correct}/${wk.total} câu), thấp hơn mục tiêu ${targetScore} là ${Math.abs(wk.gap_pct)} điểm %.${missNote}`,
      action_label: lesson ? `Ôn bài ${lesson.code}` : 'Vào luyện đề',
      action_to: lesson && lesson.class_id ? `/learn/classes/${lesson.class_id}/lessons/${lesson.lesson_id}` : '/learn/exams',
    });
  }

  // Recommend unattempted practice exams (KT02 / DE01 / DE02)
  const unattemptedExams = exams.filter((e) => !attemptedExamIds.has(e.id));
  for (const ex of unattemptedExams.slice(0, 2)) {
    const sk = classSkillMap.get(ex.subject_class_id) || 'LISTENING';
    recommendations.push({
      id: `rec_exam_${ex.id}`,
      priority: recommendations.length + 1,
      type: 'EXAM_PRACTICE',
      part: null,
      skill: sk,
      title: `Làm bài luyện chưa thực hiện: ${ex.title}`,
      reason: `Bổ sung thêm dữ liệu thực tế (${ex.time_limit_minutes} phút) để tăng độ tin cậy cho ước lượng điểm ${sk === 'LISTENING' ? 'Listening' : 'Reading'}.`,
      action_label: 'Bắt đầu làm bài',
      action_to: `/learn/exams/${ex.id}/take`,
    });
  }

  if (recommendations.length === 0 && estTotal !== null && estTotal >= targetScore) {
    recommendations.push({
      id: 'rec_maintain',
      priority: 1,
      type: 'MAINTENANCE',
      part: null,
      skill: 'LISTENING',
      title: `Duy trì phong độ vượt mục tiêu ${targetScore}`,
      reason: `Điểm ước lượng hiện đạt ${estTotal}/990. Nên luyện luân phiên đề tổng hợp Đề 01 và Đề 02 để giữ phản xạ thời gian thực.`,
      action_label: 'Mở danh sách bài kiểm tra',
      action_to: '/learn/exams',
    });
  }

  // Sort attempts newest first for UI table, keep chronological for trend
  const attemptsTrend = [...attemptSummaries].sort((a, b) => String(a.submitted_at).localeCompare(String(b.submitted_at)));

  return {
    eligible: true,
    target_score: targetScore,
    is_reference_estimate: true,
    disclaimer: SKILL_DISCLAIMER,
    scope_notice: 'Chỉ phân tích các lớp TOEIC 2 kỹ năng (Listening — TOE101 & Reading — TOE102).',
    student: { id: student.id, code: student.code, full_name: student.full_name, email: student.email },
    classes: toeicClasses.map((c) => ({
      class_id: c.class_id,
      class_code: c.class_code,
      title: c.class_title,
      skill: c.skill,
      instructor_name: c.instructor_name,
    })),
    excluded_classes: excludedClasses,
    summary: {
      estimated_total: estTotal,
      range_low: totalLow,
      range_high: totalHigh,
      target_score: targetScore,
      gap_to_target: estTotal !== null ? estTotal - targetScore : null,
      status_key: status.key,
      status_label: status.label,
      total_questions_graded: listening.raw_total + reading.raw_total,
      total_attempts: attemptSummaries.length,
    },
    skills: {
      LISTENING: listening,
      READING: reading,
    },
    parts,
    strengths,
    weaknesses,
    attendance: {
      total_sessions: totalSessions,
      present_count: presentCount,
      late_count: lateCount,
      excused_count: excusedCount,
      unexcused_count: unexcusedCount,
      attendance_pct: attendancePct,
      lessons_completed: completedLessons,
      lessons_total: totalLessons,
      lessons_pct: totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 1000) / 10 : 0,
      missed_sessions: missedSessions.slice(0, 6),
    },
    recommendations: recommendations.slice(0, 6),
    attempts: attemptsTrend,
  };
}

export function registerLearningIntelligenceRoutes(route) {
  /**
   * GET /api/v1/teaching/learning-intelligence/access
   * - Quyết định hiển thị mục menu "Phân tích học tập" (Learning Intelligence):
   *   - Admin / Super Admin: luôn hiển thị (kèm quyền cài đặt).
   *   - Khi tắt toàn trung tâm: ẩn với học viên, giảng viên, giáo vụ, trưởng bộ môn.
   *   - Giáo vụ / Trưởng bộ môn: hiển thị nếu có ít nhất 1 khóa học đang gắn tính năng.
   *   - Giảng viên / Trợ giảng: chỉ hiển thị nếu đang dạy/phụ trách khóa học/lớp có tính năng đó.
   *   - Học viên: chỉ hiển thị nếu đang ghi danh lớp thuộc khóa học có tính năng đó.
   */
  route('GET', '/learning-intelligence/access', async ({ db, user }) => {
    const tenantId = userTenantId(user);
    const settings = await loadTenantLiSettings(db, tenantId);
    const adminUser = isAdmin(user);

    if (adminUser) {
      return {
        visible: true,
        can_manage_settings: true,
        enabled: settings.enabled,
        course_count: settings.is_custom ? settings.courses.length : null,
        reason: 'ADMIN',
      };
    }

    if (!settings.enabled) {
      return {
        visible: false,
        can_manage_settings: false,
        enabled: false,
        course_count: 0,
        reason: 'DISABLED_BY_ADMIN',
      };
    }

    // Lấy toàn bộ khóa học đang được gắn Learning Intelligence trong tenant
    const courseRows = await db
      .prepare('SELECT id, code, title, subject, instructor_id, co_instructor_ids_json FROM courses WHERE tenant_id = ?')
      .all(tenantId);
    const attachedCourses = courseRows.filter((c) => Boolean(resolveConfiguredSkillMode(settings, c, null)));
    const attachedCourseIds = new Set(attachedCourses.map((c) => c.id));

    if (attachedCourses.length === 0) {
      return {
        visible: false,
        can_manage_settings: false,
        enabled: true,
        course_count: 0,
        reason: 'NO_ATTACHED_COURSES',
      };
    }

    if (isStaff(user) || isHeadOfDepartment(user)) {
      return {
        visible: true,
        can_manage_settings: false,
        enabled: true,
        course_count: attachedCourses.length,
        reason: 'GOVERNANCE',
      };
    }

    // Kiểm tra giảng viên / trợ giảng dạy khóa học hoặc lớp học có gắn tính năng
    let matchedCount = 0;
    const matchedCourseIds = new Set();

    if (isInstructor(user) || (user.roles || []).includes('TEACHING_ASSISTANT')) {
      for (const c of attachedCourses) {
        const coIds = safeJson(c.co_instructor_ids_json, []);
        if (c.instructor_id === user.id || (Array.isArray(coIds) && coIds.includes(user.id))) {
          matchedCourseIds.add(c.id);
        }
      }
      const staffClasses = await db
        .prepare(
          `SELECT DISTINCT sc.course_id
           FROM teaching_staff_assignments tsa
           JOIN subject_classes sc ON sc.id = tsa.subject_class_id
           WHERE tsa.user_id = ? AND tsa.is_active = 1 AND sc.tenant_id = ? AND sc.status = 'ACTIVE'`
        )
        .all(user.id, tenantId);
      for (const row of staffClasses) {
        if (row.course_id && attachedCourseIds.has(row.course_id)) matchedCourseIds.add(row.course_id);
      }
      const sesClasses = await db
        .prepare(
          `SELECT DISTINCT sc.course_id
           FROM sessions s
           JOIN subject_classes sc ON sc.id = s.subject_class_id
           WHERE s.scheduled_instructor_id = ? AND sc.tenant_id = ? AND sc.status = 'ACTIVE'`
        )
        .all(user.id, tenantId);
      for (const row of sesClasses) {
        if (row.course_id && attachedCourseIds.has(row.course_id)) matchedCourseIds.add(row.course_id);
      }
      matchedCount = matchedCourseIds.size;
      if (matchedCount > 0) {
        return {
          visible: true,
          can_manage_settings: false,
          enabled: true,
          course_count: matchedCount,
          reason: 'INSTRUCTOR_COURSE_MATCH',
        };
      }
    }

    // Kiểm tra học viên đang ghi danh lớp thuộc khóa học có gắn tính năng
    const enrolledClasses = await db
      .prepare(
        `SELECT DISTINCT sc.course_id
         FROM class_enrollments ce
         JOIN subject_classes sc ON sc.id = ce.subject_class_id
         WHERE ce.student_id = ? AND ce.status = 'ACTIVE' AND sc.tenant_id = ?`
      )
      .all(user.id, tenantId);
    for (const row of enrolledClasses) {
      if (row.course_id && attachedCourseIds.has(row.course_id)) matchedCourseIds.add(row.course_id);
    }
    matchedCount = matchedCourseIds.size;

    return {
      visible: matchedCount > 0,
      can_manage_settings: false,
      enabled: true,
      course_count: matchedCount,
      reason: matchedCount > 0 ? 'STUDENT_COURSE_MATCH' : 'NO_MATCHING_COURSE',
    };
  });

  /**
   * GET /api/v1/teaching/learning-intelligence/settings
   * - Chỉ Admin / Super Admin xem & quản lý danh sách khóa học gắn Learning Intelligence.
   */
  route('GET', '/learning-intelligence/settings', async ({ db, user }) => {
    if (!isAdmin(user)) {
      fail(403, 'LI_SETTINGS_FORBIDDEN', 'Chỉ Quản trị viên hệ thống mới có quyền xem/chỉnh cấu hình Learning Intelligence.');
    }
    const tenantId = userTenantId(user);
    const settings = await loadTenantLiSettings(db, tenantId);
    const courseRows = await db
      .prepare(
        `SELECT c.id, c.code, c.title, c.subject, c.status, c.lessons_count,
                (SELECT COUNT(*) FROM subject_classes sc WHERE sc.course_id = c.id AND sc.tenant_id = ? AND sc.status = 'ACTIVE') AS active_classes_count
         FROM courses c
         WHERE c.tenant_id = ?
         ORDER BY c.code`
      )
      .all(tenantId, tenantId);

    const configuredMap = new Map(settings.courses.map((c) => [c.course_id, c.skill_mode]));
    const availableCourses = courseRows.map((c) => {
      const autoSkill = detectToeicLrSkill(c, null);
      const selectedMode = settings.is_custom ? configuredMap.get(c.id) || null : autoSkill;
      return {
        course_id: c.id,
        code: c.code,
        title: c.title,
        subject: c.subject || '',
        status: c.status,
        lessons_count: Number(c.lessons_count || 0),
        active_classes_count: Number(c.active_classes_count || 0),
        attached: Boolean(selectedMode),
        skill_mode: selectedMode || autoSkill || 'BOTH',
      };
    });

    return {
      enabled: settings.enabled,
      default_target_score: settings.default_target_score,
      is_custom: settings.is_custom,
      updated_at: settings.updated_at,
      updated_by: settings.updated_by,
      courses: availableCourses.filter((c) => c.attached).map((c) => ({ course_id: c.course_id, skill_mode: c.skill_mode })),
      available_courses: availableCourses,
    };
  });

  /**
   * PUT /api/v1/teaching/learning-intelligence/settings
   * - Chỉ Admin / Super Admin được phép bật/tắt và gắn/gỡ Learning Intelligence cho từng khóa học.
   */
  route('PUT', '/learning-intelligence/settings', async ({ db, user, body }) => {
    if (!isAdmin(user)) {
      fail(403, 'LI_SETTINGS_FORBIDDEN', 'Chỉ Quản trị viên hệ thống mới có quyền cập nhật cấu hình Learning Intelligence.');
    }
    const tenantId = userTenantId(user);
    const enabled = body?.enabled !== false;
    const defaultTarget = normalizeTargetScore(body?.default_target_score ?? 700);
    const rawCourses = Array.isArray(body?.courses) ? body.courses : [];

    const validCourseRows = await db
      .prepare('SELECT id FROM courses WHERE tenant_id = ?')
      .all(tenantId);
    const validIds = new Set(validCourseRows.map((r) => r.id));

    const seen = new Set();
    const cleanedCourses = [];
    for (const item of rawCourses) {
      const courseId = String(item?.course_id || '').trim();
      const skillMode = String(item?.skill_mode || 'BOTH').trim().toUpperCase();
      if (!courseId || !validIds.has(courseId)) {
        fail(422, 'INVALID_COURSE_ID', `Khóa học "${courseId}" không tồn tại trong trung tâm hiện tại.`);
      }
      if (!DEFAULT_SKILL_MODE_VALUES.has(skillMode)) {
        fail(422, 'INVALID_SKILL_MODE', `Chế độ kỹ năng "${skillMode}" không hợp lệ (LISTENING, READING hoặc BOTH).`);
      }
      if (seen.has(courseId)) continue;
      seen.add(courseId);
      cleanedCourses.push({ course_id: courseId, skill_mode: skillMode });
    }

    const now = new Date().toISOString();
    const payload = {
      enabled,
      default_target_score: defaultTarget,
      courses: cleanedCourses,
      updated_at: now,
      updated_by: user.full_name || user.email || user.id,
    };
    await db
      .prepare(
        `INSERT INTO app_meta (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`
      )
      .run(settingsMetaKey(tenantId), JSON.stringify(payload));

    return {
      is_custom: true,
      ...payload,
    };
  });

  /**
   * GET /api/v1/teaching/learning-intelligence/me
   * - Học viên xem báo cáo cá nhân TOEIC L&R.
   * - Giảng viên/Admin có thể truyền ?student_id=... để xem chi tiết từng học viên.
   */
  route('GET', '/learning-intelligence/me', async ({ db, user, query }) => {
    const tenantId = userTenantId(user);
    const settings = await loadTenantLiSettings(db, tenantId);
    const targetScore = query.get('target_score') ? normalizeTargetScore(query.get('target_score')) : settings.default_target_score;
    const requestedStudentId = String(query.get('student_id') || '').trim();
    const studentId = requestedStudentId && canInspectOtherStudent(user) ? requestedStudentId : user.id;
    return await computeStudentReport(db, { studentId, tenantId, targetScore, settings });
  });

  /**
   * GET /api/v1/teaching/learning-intelligence/overview
   * - Dành cho Giảng viên / Trưởng bộ môn / Giáo vụ / Admin.
   * - Tổng quan cả lớp TOEIC L&R: điểm trung bình ước lượng vs mục tiêu, Part yếu nhất của lớp,
   *   và danh sách học viên xếp theo mức độ cần ưu tiên củng cố.
   */
  route('GET', '/learning-intelligence/overview', async ({ db, user, query }) => {
    if (!canInspectOtherStudent(user)) {
      fail(403, 'LI_OVERVIEW_FORBIDDEN', 'Bạn không có quyền xem tổng quan Learning Intelligence của lớp.');
    }
    const tenantId = userTenantId(user);
    const settings = await loadTenantLiSettings(db, tenantId);
    const targetScore = query.get('target_score') ? normalizeTargetScore(query.get('target_score')) : settings.default_target_score;

    if (!settings.enabled) {
      return {
        eligible: false,
        disabled_by_admin: true,
        target_score: targetScore,
        is_reference_estimate: true,
        disclaimer: SKILL_DISCLAIMER,
        scope_notice: 'Quản trị viên đã tạm tắt tính năng Learning Intelligence cho trung tâm này.',
        kpis: null,
        parts_summary: [],
        students: [],
      };
    }

    const allClasses = await db
      .prepare(
        `SELECT sc.id AS class_id, sc.code AS class_code, sc.title AS class_title, sc.subject AS class_subject,
                sc.course_id AS raw_course_id, sc.instructor_name, c.id AS course_id, c.code AS course_code,
                c.title AS course_title, c.subject AS course_subject
         FROM subject_classes sc
         LEFT JOIN courses c ON c.id = sc.course_id
         WHERE sc.tenant_id = ? AND sc.status = 'ACTIVE'
         ORDER BY c.code`
      )
      .all(tenantId);

    const toeicClasses = allClasses
      .map((r) => ({
        ...r,
        skill: resolveConfiguredSkillMode(
          settings,
          { id: r.course_id || r.raw_course_id, code: r.course_code, title: r.course_title, subject: r.course_subject },
          { course_id: r.raw_course_id, code: r.class_code, title: r.class_title, subject: r.class_subject }
        ),
      }))
      .filter((r) => Boolean(r.skill));

    if (toeicClasses.length === 0) {
      return {
        eligible: false,
        target_score: targetScore,
        is_reference_estimate: true,
        disclaimer: SKILL_DISCLAIMER,
        scope_notice: 'Chưa có khóa học nào được gắn tính năng Learning Intelligence. Quản trị viên có thể bật trong Cài đặt Learning Intelligence.',
        kpis: null,
        parts_summary: [],
        students: [],
      };
    }

    const classIds = toeicClasses.map((c) => c.class_id);
    const ph = classIds.map(() => '?').join(',');
    const studentRows = await db
      .prepare(
        `SELECT DISTINCT u.id, u.code, u.full_name, u.email
         FROM class_enrollments ce
         JOIN users u ON u.id = ce.student_id
         WHERE ce.subject_class_id IN (${ph}) AND ce.status = 'ACTIVE' AND u.tenant_id = ?
         ORDER BY u.code`
      )
      .all(...classIds, tenantId);

    const reports = [];
    for (const s of studentRows) {
      const rep = await computeStudentReport(db, { studentId: s.id, tenantId, targetScore, settings });
      if (rep.eligible) reports.push(rep);
    }

    const scored = reports.filter((r) => r.summary?.estimated_total !== null);
    const scoredL = reports.filter((r) => r.skills?.LISTENING?.estimated_score !== null && r.skills?.LISTENING?.estimated_score !== undefined);
    const scoredR = reports.filter((r) => r.skills?.READING?.estimated_score !== null && r.skills?.READING?.estimated_score !== undefined);
    const avgTotal = scored.length > 0 ? roundTo5(scored.reduce((acc, r) => acc + r.summary.estimated_total, 0) / scored.length, 990) : null;
    const avgL = scoredL.length > 0 ? roundTo5(scoredL.reduce((acc, r) => acc + r.skills.LISTENING.estimated_score, 0) / scoredL.length) : null;
    const avgR = scoredR.length > 0 ? roundTo5(scoredR.reduce((acc, r) => acc + r.skills.READING.estimated_score, 0) / scoredR.length) : null;
    const onTargetCount = scored.filter((r) => r.summary.estimated_total >= targetScore).length;
    const priorityCount = scored.filter((r) => r.summary.status_key === 'PRIORITY').length;

    const partsSummary = Object.values(PART_META).map((m) => {
      let correct = 0;
      let total = 0;
      let belowCount = 0;
      for (const rep of reports) {
        const p = rep.parts.find((x) => x.part === m.part);
        if (p && p.total > 0) {
          correct += p.correct;
          total += p.total;
          if (p.status === 'NEEDS_WORK') belowCount += 1;
        }
      }
      const accPct = total > 0 ? Math.round((correct / total) * 1000) / 10 : null;
      const targetPct = Math.round(targetAccuracyForPart(m.part, targetScore) * 100);
      return {
        part: m.part,
        label: m.label,
        title: m.title,
        skill: m.skill,
        correct,
        total,
        accuracy_pct: accPct,
        target_pct: targetPct,
        students_needing_work: belowCount,
      };
    });

    const students = reports
      .map((r) => ({
        id: r.student.id,
        code: r.student.code,
        full_name: r.student.full_name,
        email: r.student.email,
        estimated_total: r.summary.estimated_total,
        listening_score: r.skills.LISTENING.estimated_score,
        reading_score: r.skills.READING.estimated_score,
        gap_to_target: r.summary.gap_to_target,
        status_key: r.summary.status_key,
        status_label: r.summary.status_label,
        attendance_pct: r.attendance.attendance_pct,
        lessons_pct: r.attendance.lessons_pct,
        weakest_parts: r.weaknesses.slice(0, 2).map((w) => w.label),
      }))
      .sort((a, b) => (a.estimated_total ?? 9999) - (b.estimated_total ?? 9999));

    return {
      eligible: true,
      target_score: targetScore,
      is_reference_estimate: true,
      disclaimer: SKILL_DISCLAIMER,
      scope_notice: `Đang phân tích ${toeicClasses.length} lớp thuộc các khóa học được gắn Learning Intelligence (${toeicClasses.map((c) => c.course_code || c.class_code).join(', ')}).`,
      classes: toeicClasses.map((c) => ({
        class_id: c.class_id,
        class_code: c.class_code,
        title: c.class_title,
        skill: c.skill,
      })),
      kpis: {
        student_count: students.length,
        avg_total: avgTotal,
        avg_listening: avgL,
        avg_reading: avgR,
        on_target_count: onTargetCount,
        priority_count: priorityCount,
      },
      parts_summary: partsSummary,
      students,
    };
  });
}
