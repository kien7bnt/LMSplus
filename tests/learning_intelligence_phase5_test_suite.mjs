#!/usr/bin/env node
/**
 * LMSPLUS — Phase 5 Learning Intelligence: Personalized Recommendations,
 * Diagnostic Entry Check & Adaptive Practice Test Suite.
 *
 * Bao phủ toàn diện:
 *  1. Migration 033 Dual-Engine Parity (SQLite & PG18 down/up idempotency).
 *  2. Exam & Answer Security Filter (strictly TEACHING_BANK + OFFICIAL + auto-gradable;
 *     excludes EXAM_BANK, class_exams, exam_paper_set_questions, DRAFT, manual SHORT_ANSWER;
 *     zero answer_key/is_correct/li_snapshot leak prior to submission).
 *  3. Diagnostic Entry Check & Cold Start (DIAGNOSTIC source_type, QUESTION_GROUP children,
 *     SKIPPED -> NULL / EXCLUDED_SKIPPED, no reveal in DIAGNOSTIC, 409 on retake).
 *  4. Rule-based Prerequisite Focus & Lesson Recommendations (PREREQUISITE_GAP boost,
 *     uncompleted lesson boost, zero ML jargon).
 *  5. Adaptive Practice Flow, Reveal Policy & Zero Gradebook/Outcomes Mutation
 *     (409 on duplicate submit, answer reveal on PRACTICE, before/after mastery delta,
 *      repeat revealed question -> answer_revealed=1 / EXCLUDED_REVEALED).
 *  6. Tenant/Student Isolation, Kill-Switch & AI Service Outage Fallback.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const TMP_DIR = path.join(__dirname, '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });

const IS_PG = (process.env.LMSPLUS_DB_CLIENT || '').toLowerCase() === 'postgres';
const RUN_TAG = `${process.pid}_${crypto.randomBytes(2).toString('hex')}`;

if (!IS_PG) {
  process.env.LMSPLUS_DB_CLIENT = 'sqlite';
  process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `li-phase5-${RUN_TAG}.sqlite`);
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li5-${RUN_TAG}`);
} else {
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li5-pg-${RUN_TAG}`);
}
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const { initSchemaAndSeed, invokeApi, db } = await import('../backend/server_fallback.mjs');
const { hashPasswordScrypt } = await import('../backend/common/security.mjs');
const { getOrInitDeploymentKey } = await import('../backend/teaching/learningIntelligence/scopeContext.mjs');
const { ensureLearningIntelligenceSystemSeed } = await import('../backend/teaching/learningIntelligence/seedSystemCatalog.mjs');
const { loadSafePracticeQuestionPool } = await import('../backend/teaching/learningIntelligence/recommendationEngine.mjs');
const { resolveEffectiveLiConfig } = await import('../backend/teaching/learningIntelligence/configResolver.mjs');

await initSchemaAndSeed(!IS_PG);

let passed = 0;
let failed = 0;
async function t(tag, name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] [${tag}] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] [${tag}] ${name}:`, err);
  }
}

function expectStatus(res, code, containsCode = '') {
  assert.equal(res.status, code, `expected ${code}, got ${res.status} (${JSON.stringify(res.body)})`);
  if (containsCode) {
    assert.ok(JSON.stringify(res.body).includes(containsCode), `expected body containing ${containsCode}, got ${JSON.stringify(res.body)}`);
  }
  return res.body?.data !== undefined ? res.body.data : res.body;
}

const api = async (method, p, headers = {}, body = undefined) =>
  invokeApi(method, p.startsWith('/api/') ? p : `/api/v1/teaching${p}`, headers, body);

const loginUser = async (identifier) => {
  const r = await invokeApi('POST', '/api/v1/elearning/auth/login', {}, { identifier, password: 'TestPass123!' });
  assert.equal(r.status, 200, `login failed for ${identifier}: ${JSON.stringify(r.body)}`);
  return { authorization: `Bearer ${r.body.data.access_token}` };
};

const cleanup = {
  deptIds: [],
  userIds: [],
  courseIds: [],
  curriculumIds: [],
  cohortIds: [],
  classIds: [],
  relationIds: [],
  sessionIds: [],
};

try {
  const deploymentKey = await getOrInitDeploymentKey(db);
  await ensureLearningIntelligenceSystemSeed(db);
  const pwHash = hashPasswordScrypt('TestPass123!');
  const now = new Date().toISOString();

  const deptId = `dept_li5_${RUN_TAG}`;
  const adminId = `usr_li5_adm_${RUN_TAG}`;
  const gvId = `usr_li5_gv_${RUN_TAG}`;
  const st1Id = `usr_li5_st1_${RUN_TAG}`;
  const st2Id = `usr_li5_st2_${RUN_TAG}`;
  const stOutId = `usr_li5_sto_${RUN_TAG}`;
  cleanup.deptIds.push(deptId);
  cleanup.userIds.push(adminId, gvId, st1Id, st2Id, stOutId);

  await db
    .prepare(
      `INSERT INTO departments (id, code, name, org_type, description, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 'DEPARTMENT', 'LI Phase 5 test dept', 1, ?, ?)`
    )
    .run(deptId, `LI5_${RUN_TAG}`.slice(0, 20), `Khoa Test LI5 ${RUN_TAG}`, now, now);

  const createUser = async (id, email, name, roles) => {
    await db
      .prepare(
        `INSERT INTO users (id, code, email, full_name, password_hash, roles_json, department_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(id, id.slice(0, 18), email, name, pwHash, JSON.stringify(roles), deptId);
  };
  await createUser(adminId, `li5_adm_${RUN_TAG}@test.lms`, 'Admin LI5', ['ADMIN', 'SUPER_ADMIN']);
  await createUser(gvId, `li5_gv_${RUN_TAG}@test.lms`, 'GV LI5', ['INSTRUCTOR']);
  await createUser(st1Id, `li5_st1_${RUN_TAG}@test.lms`, 'Hoc Vien ST1', ['STUDENT']);
  await createUser(st2Id, `li5_st2_${RUN_TAG}@test.lms`, 'Hoc Vien ST2', ['STUDENT']);
  await createUser(stOutId, `li5_sto_${RUN_TAG}@test.lms`, 'Hoc Vien Ngoai Lop', ['STUDENT']);

  const ADMIN = await loginUser(`li5_adm_${RUN_TAG}@test.lms`);
  const GV = await loginUser(`li5_gv_${RUN_TAG}@test.lms`);
  const ST1 = await loginUser(`li5_st1_${RUN_TAG}@test.lms`);
  const ST2 = await loginUser(`li5_st2_${RUN_TAG}@test.lms`);
  const ST_OUT = await loginUser(`li5_sto_${RUN_TAG}@test.lms`);

  // =========================================================================
  // 1. Migration 033 Parity (SQLite & PostgreSQL 18 down/up)
  // =========================================================================
  await t('PHASE5_MIGRATION_033_PARITY', 'Verifies adaptive_practice_sessions & items schema and PG18 down/up idempotency', async () => {
    if (IS_PG) {
      const existingRows = await db.prepare('SELECT COUNT(*) AS cnt FROM adaptive_practice_sessions').get();
      if (Number(existingRows?.cnt || 0) === 0) {
        const downSql = fs.readFileSync(
          path.join(REPO_ROOT, 'database/migrations/033_learning_intelligence_phase5_adaptive_practice_down.sql'),
          'utf8'
        );
        const upSql = fs.readFileSync(
          path.join(REPO_ROOT, 'database/migrations/033_learning_intelligence_phase5_adaptive_practice_up.sql'),
          'utf8'
        );
        await db.exec(downSql);
        await db.exec(upSql);
        await db.exec(upSql);
      }
      const migRow = await db.prepare("SELECT id FROM schema_migrations WHERE id = '033_learning_intelligence_phase5_adaptive_practice'").get();
      assert.ok(migRow, '033 migration record must exist');
    }
    const cntSess = await db.prepare('SELECT COUNT(*) AS cnt FROM adaptive_practice_sessions').get();
    const cntItem = await db.prepare('SELECT COUNT(*) AS cnt FROM adaptive_practice_session_items').get();
    assert.ok(cntSess && cntItem);
  });

  // Setup Course, Curriculum, Cohort, Class & Lessons
  const crs = expectStatus(
    await api('POST', '/courses', ADMIN, {
      code: `L5_${RUN_TAG}`.slice(0, 30),
      title: `TOEIC Adaptive Course ${RUN_TAG}`,
      department_id: deptId,
      instructor_id: gvId,
      subject: 'ENGLISH',
    }),
    201
  );
  cleanup.courseIds.push(crs.id);

  const tp = expectStatus(await api('POST', `/courses/${crs.id}/topics`, GV, { title: 'Chủ đề Ngữ pháp & Từ vựng' }), 201);
  const ch = expectStatus(await api('POST', `/courses/${crs.id}/chapters`, GV, { topic_id: tp.id, title: 'Chương 1' }), 201);
  const les1 = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, GV, { title: 'Bài 1 — Từ loại nền tảng', duration_minutes: 25 }), 201);
  const les2 = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, GV, { title: 'Bài 2 — Cấu trúc câu nâng cao', duration_minutes: 30 }), 201);
  for (const les of [les1, les2]) {
    expectStatus(
      await api('PUT', `/lessons/${les.id}/content`, GV, {
        base_revision: 1,
        blocks: [{ id: `blk_${les.id}`, block_type: 'paragraph', content: { text: `Nội dung ${les.title}` } }],
      }),
      200
    );
    expectStatus(await api('POST', `/lessons/${les.id}/publish`, GV, {}), 200);
  }
  expectStatus(await api('PATCH', `/chapters/${ch.id}`, GV, { status: 'PUBLISHED' }), 200);
  expectStatus(await api('POST', `/courses/${crs.id}/versions`, ADMIN, { version_label: 'v1', changelog_note: 'Phase 5 init' }), 201);

  expectStatus(
    await api('PUT', '/learning-intelligence/config/bindings', ADMIN, {
      scope_type: 'COURSE',
      scope_id: crs.id,
      inheritance_mode: 'CUSTOM',
      li_enabled: true,
      profile_id: 'mpr_toeic_lr',
      kc_scope_ids: ['ENG.GRAM.WORD_CLASS', 'ENG.GRAM.SENTENCE_STRUCT', 'ENG.VOCAB.COLLOCATION', 'ENG.LIST.DETAIL', 'ENG.READ.INFERENCE'],
      evidence_sources: ['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT', 'DIAGNOSTIC', 'ADAPTIVE_PRACTICE'],
      placement_enabled: true,
      recommendation_enabled: true,
      student_visibility_enabled: true,
    }),
    200
  );

  const cu = expectStatus(
    await api('POST', '/curricula', ADMIN, {
      code: `CU5_${RUN_TAG}`.slice(0, 26),
      title: `Khung Phase 5 ${RUN_TAG}`,
      department_id: deptId,
    }),
    201
  );
  cleanup.curriculumIds.push(cu.id);
  expectStatus(await api('POST', `/curricula/${cu.id}/subjects`, ADMIN, { course_id: crs.id, is_mandatory: true, planned_periods: 30 }), 201);
  expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 200);

  const coh = expectStatus(
    await api('POST', '/cohorts', ADMIN, {
      code: `COH5_${RUN_TAG}`.slice(0, 26),
      title: `Khóa Phase 5 ${RUN_TAG}`,
      curriculum_id: cu.id,
      department_id: deptId,
      start_date: '2026-06-01',
      end_date: '2026-09-01',
    }),
    201
  );
  cleanup.cohortIds.push(coh.id);
  let clsList = coh.classes || [];
  if (clsList.length === 0) {
    const gen = expectStatus(await api('POST', `/cohorts/${coh.id}/generate-classes`, ADMIN, {}), 200);
    clsList = gen.classes || [];
  }
  const cls = clsList[0];
  assert.ok(cls?.id, 'Class must be provisioned');
  cleanup.classIds.push(cls.id);
  expectStatus(await api('PATCH', `/classes/${cls.id}`, ADMIN, { status: 'ACTIVE' }), 200);
  expectStatus(await api('POST', `/classes/${cls.id}/students`, ADMIN, { students: [st1Id, st2Id] }), 200);
  expectStatus(await api('POST', `/classes/${cls.id}/learning-intelligence/pin-snapshot`, ADMIN, { reason: 'P5_PIN' }), 200);

  // Create questions in TEACHING_BANK & EXAM_BANK + active class_exam + exam_paper_set
  const tax = expectStatus(await api('GET', '/learning-intelligence/taxonomies/ktx_eng_v1', ADMIN), 200);
  const kcByKey = Object.fromEntries(tax.components.map((k) => [k.stable_key, k]));

  const createBankQ = async ({ prompt, bank_scope = 'TEACHING_BANK', workflow_status = 'OFFICIAL', difficulty = 'MEDIUM', question_type = 'SINGLE_CHOICE', options, answer_key, child_questions, kcKey, childKcs, examPart = 'PART_5', explanation = 'Giải thích chuẩn.' }) => {
    const created = expectStatus(
      await api('POST', '/banks/questions', GV, {
        course_id: crs.id,
        lesson_id: les1.id,
        bank_scope,
        workflow_status,
        difficulty,
        question_type,
        prompt,
        explanation,
        points: question_type === 'QUESTION_GROUP' ? 2 : 1,
        options:
          options ||
          (question_type === 'SINGLE_CHOICE'
            ? [
                { id: 'opt_a', text: 'Đáp án A đúng', is_correct: true },
                { id: 'opt_b', text: 'Đáp án B sai', is_correct: false },
              ]
            : undefined),
        answer_key,
        child_questions,
      }),
      201
    );
    if (workflow_status && workflow_status !== 'DRAFT') {
      await db.prepare('UPDATE question_bank_items SET workflow_status = ? WHERE id = ?').run(workflow_status, created.id);
      await db
        .prepare("UPDATE resource_assets SET workflow_status = ? WHERE legacy_table = 'question_bank_items' AND legacy_id = ?")
        .run(workflow_status, created.id);
    }
    if (kcKey) {
      expectStatus(
        await api('PUT', `/banks/questions/${created.id}/knowledge-mapping`, GV, {
          profile_version_id: 'mpv_toeic_lr_v1',
          primary_kc_id: kcByKey[kcKey].id,
          dimensions: examPart ? { exam_part: examPart } : {},
          ...(childKcs ? { children: childKcs } : {}),
        }),
        200
      );
    }
    return created;
  };

  // Safe OFFICIAL TEACHING_BANK questions
  const qSafe1 = await createBankQ({
    prompt: '[SAFE-1] Chọn từ loại đúng hoàn thành câu: The team ____ reviewed the proposal.',
    difficulty: 'EASY',
    kcKey: 'ENG.GRAM.WORD_CLASS',
    examPart: 'PART_5',
    explanation: 'Cần trạng từ bổ nghĩa cho động từ reviewed.',
  });
  const qSafe2 = await createBankQ({
    prompt: '[SAFE-2] Chọn giới từ đúng trong ngữ cảnh câu: We agree ____ the schedule.',
    difficulty: 'MEDIUM',
    kcKey: 'ENG.GRAM.WORD_CLASS',
    examPart: 'PART_5',
  });
  const qSafe3 = await createBankQ({
    prompt: '[SAFE-3] Hoàn thiện cụm kết hợp từ: ____ a decision before Friday.',
    difficulty: 'MEDIUM',
    kcKey: 'ENG.VOCAB.COLLOCATION',
    examPart: 'PART_6',
  });
  const qSafe4 = await createBankQ({
    prompt: '[SAFE-4] Xác định cấu trúc mệnh đề chính trong câu điều kiện.',
    difficulty: 'HARD',
    kcKey: 'ENG.GRAM.SENTENCE_STRUCT',
    examPart: 'PART_5',
  });
  const qSafe5Group = await createBankQ({
    prompt: '[SAFE-5-GROUP] Đoạn hội thoại về lịch họp ngày thứ Năm.',
    question_type: 'QUESTION_GROUP',
    difficulty: 'MEDIUM',
    child_questions: [
      {
        id: 'cg_q1',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Người nói đang bàn về chủ đề gì?',
        points: 1,
        options: [
          { id: 'o1', text: 'Dời lịch họp', is_correct: true },
          { id: 'o2', text: 'Tuyển dụng nhân sự', is_correct: false },
        ],
      },
      {
        id: 'cg_q2',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Kết luận cuối cùng là gì?',
        points: 1,
        options: [
          { id: 'o1', text: 'Họp lúc 14:00', is_correct: true },
          { id: 'o2', text: 'Hủy cuộc họp', is_correct: false },
        ],
      },
    ],
    kcKey: 'ENG.LIST.DETAIL',
    childKcs: [
      { child_question_id: 'cg_q1', primary_kc_id: kcByKey['ENG.LIST.DETAIL'].id, dimensions: { exam_part: 'PART_3' } },
      { child_question_id: 'cg_q2', primary_kc_id: kcByKey['ENG.READ.INFERENCE'].id, dimensions: { exam_part: 'PART_3' } },
    ],
    examPart: 'PART_3',
  });

  // Unsafe questions that MUST NEVER be leaked or selected
  const qDraft = await createBankQ({
    prompt: '[UNSAFE-DRAFT] Câu hỏi nháp chưa công bố.',
    workflow_status: 'DRAFT',
    kcKey: 'ENG.GRAM.WORD_CLASS',
  });
  const qManualEssay = await createBankQ({
    prompt: '[UNSAFE-ESSAY] Viết đoạn văn phân tích tự luận chấm tay.',
    question_type: 'SHORT_ANSWER',
    answer_key: { manual_review: true, sample_answer: 'Bài mẫu bí mật' },
    kcKey: 'ENG.GRAM.WORD_CLASS',
  });
  const qExamBank = await createBankQ({
    prompt: '[UNSAFE-EXAM-BANK] Câu hỏi mật chỉ thuộc Kho đề thi.',
    bank_scope: 'EXAM_BANK',
    workflow_status: 'OFFICIAL',
    kcKey: 'ENG.GRAM.WORD_CLASS',
  });
  const qInClassExam = await createBankQ({
    prompt: '[UNSAFE-ACTIVE-EXAM] Câu hỏi Kho giảng dạy nhưng đang nằm trong Đề thi lớp.',
    bank_scope: 'TEACHING_BANK',
    workflow_status: 'OFFICIAL',
    kcKey: 'ENG.GRAM.WORD_CLASS',
  });
  const qInPaperSet = await createBankQ({
    prompt: '[UNSAFE-PAPER-SET] Câu hỏi đã đóng gói vào Bộ đề thi.',
    bank_scope: 'TEACHING_BANK',
    workflow_status: 'OFFICIAL',
    kcKey: 'ENG.GRAM.WORD_CLASS',
  });

  // Attach qInClassExam to a class_exam of cls and qInPaperSet to exam_paper_set_questions
  const examRow = expectStatus(
    await api('POST', `/classes/${cls.id}/exams`, GV, {
      title: 'Bài kiểm tra bảo mật Phase 5',
      scope_type: 'COURSE',
      question_bank_ids: [qExamBank.id],
      status: 'PUBLISHED',
    }),
    201
  );
  await db
    .prepare('INSERT INTO class_exam_questions (id, exam_id, bank_question_id, question_snapshot_json, points, sort_order) VALUES (?, ?, ?, ?, 1, 99)')
    .run(`ceq_p5_${RUN_TAG}`, examRow.id, qInClassExam.id, '{}');

  const psetId = `eps_p5_${RUN_TAG}`;
  await db
    .prepare(
      `INSERT INTO exam_paper_sets (id, bank_scope, course_id, code, title, workflow_status, created_by, created_at, updated_at)
       VALUES (?, 'EXAM_BANK', ?, ?, 'Bộ đề bảo mật', 'OFFICIAL', ?, ?, ?)`
    )
    .run(psetId, crs.id, `EPS5_${RUN_TAG}`.slice(0, 20), gvId, now, now);
  await db
    .prepare('INSERT INTO exam_paper_set_questions (id, paper_set_id, bank_question_id, points, sort_order) VALUES (?, ?, ?, 1, 1)')
    .run(`epsq_p5_${RUN_TAG}`, psetId, qInPaperSet.id);

  // =========================================================================
  // 2. Exam & Answer Security Filter
  // =========================================================================
  await t('PHASE5_EXAM_SECURITY_FILTER', 'Excludes EXAM_BANK, active class_exams, paper_sets, DRAFT, manual essay & hides answer_key pre-submit', async () => {
    const eff = await resolveEffectiveLiConfig(db, { deploymentKey, tenantKey: 'default', courseId: crs.id, classId: cls.id });
    const pool = await loadSafePracticeQuestionPool(db, { deploymentKey, tenantKey: 'default' }, cls, eff, st1Id);
    const poolIds = new Set(pool.map((p) => p.row.id));

    assert.ok(poolIds.has(qSafe1.id));
    assert.ok(poolIds.has(qSafe2.id));
    assert.ok(poolIds.has(qSafe3.id));
    assert.ok(poolIds.has(qSafe4.id));
    assert.ok(poolIds.has(qSafe5Group.id));

    assert.equal(poolIds.has(qDraft.id), false, 'DRAFT question must be excluded');
    assert.equal(poolIds.has(qManualEssay.id), false, 'Manual essay must be excluded');
    assert.equal(poolIds.has(qExamBank.id), false, 'EXAM_BANK question must be excluded');
    assert.equal(poolIds.has(qInClassExam.id), false, 'Question inside class_exams must be excluded');
    assert.equal(poolIds.has(qInPaperSet.id), false, 'Question inside exam_paper_set_questions must be excluded');
  });

  // =========================================================================
  // 3. Diagnostic Entry Check & Cold Start
  // =========================================================================
  await t('PHASE5_DIAGNOSTIC_COLD_START', 'Recommends, resumes, collects DIAGNOSTIC (incl. QUESTION_GROUP & SKIPPED) without revealing answers', async () => {
    const recInit = expectStatus(await api('GET', `/learn/classes/${cls.id}/recommendations?evidence_scope=CLASS`, ST1), 200);
    assert.equal(recInit.diagnostic.status, 'RECOMMENDED');
    assert.equal(recInit.available_safe_questions_count, 5);

    const diag = expectStatus(
      await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST1, {
        session_kind: 'DIAGNOSTIC',
        question_count: 5,
      }),
      201
    );
    cleanup.sessionIds.push(diag.id);
    assert.equal(diag.session_kind, 'DIAGNOSTIC');
    assert.equal(diag.total_items, 5);

    // Pre-submission payloads MUST NOT leak answer keys or feedbacks or li_snapshot
    for (const it of diag.items) {
      assert.equal(it.status, 'PENDING');
      assert.equal(it.grade, null);
      assert.equal(it.question.answer_key, undefined);
      assert.equal(it.question.li_snapshot, undefined);
      assert.equal(it.question.correct_feedback, undefined);
      assert.equal(it.question.wrong_feedback, undefined);
      for (const opt of it.question.options || []) {
        assert.equal(opt.is_correct, undefined);
      }
      for (const cq of it.question.child_questions || []) {
        for (const copt of cq.options || []) {
          assert.equal(copt.is_correct, undefined);
        }
      }
    }

    // Resuming returns HTTP 200 with exact same session id
    const resumed = expectStatus(
      await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST1, { session_kind: 'DIAGNOSTIC' }),
      200
    );
    assert.equal(resumed.id, diag.id);

    // Submit answers: group question -> all correct, one skipped, rest answered correctly
    const batchAnswers = {};
    for (let i = 0; i < diag.items.length; i += 1) {
      const it = diag.items[i];
      if (it.question_type === 'QUESTION_GROUP') {
        const chAns = {};
        for (const cq of it.question.child_questions || []) {
          chAns[cq.id] = { selected_option_id: 'o1' };
        }
        batchAnswers[it.id] = { response: { children: chAns }, response_time_ms: 4200 };
      } else if (i === diag.items.length - 1) {
        batchAnswers[it.id] = { response: {}, skip: true, response_time_ms: 900 };
      } else {
        batchAnswers[it.id] = { response: { selected_option_id: 'opt_a' }, response_time_ms: 2100 };
      }
    }

    const subRes = expectStatus(
      await api('POST', `/learn/practice-sessions/${diag.id}/submit`, ST1, {
        answers: batchAnswers,
        finish: true,
      }),
      200
    );
    assert.equal(subRes.session.status, 'COMPLETED');
    // DIAGNOSTIC MUST NEVER reveal answers even after completion
    for (const it of subRes.session.items) {
      assert.equal(it.answer_revealed, false);
      if (it.grade) {
        assert.equal(it.grade.correct_answer, undefined);
      }
    }

    // Attempting a second diagnostic returns 409 DIAGNOSTIC_ALREADY_COMPLETED
    expectStatus(
      await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST1, { session_kind: 'DIAGNOSTIC' }),
      409,
      'DIAGNOSTIC_ALREADY_COMPLETED'
    );

    // Verify learning_interactions collected DIAGNOSTIC + QUESTION_GROUP children + SKIPPED (is_correct NULL)
    const liRows = await db
      .prepare("SELECT * FROM learning_interactions WHERE assessment_id = ? AND source_type = 'DIAGNOSTIC'")
      .all(diag.id);
    assert.ok(liRows.length >= 6, `Expected >= 6 DIAGNOSTIC interactions (4 single + 2 children), got ${liRows.length}`);
    const skippedRow = liRows.find((r) => r.response_status === 'SKIPPED');
    assert.ok(skippedRow, 'Skipped diagnostic item must be recorded with SKIPPED');
    assert.equal(skippedRow.policy_eligibility, 'EXCLUDED_SKIPPED');
    assert.equal(skippedRow.is_correct, null, 'Skipped question must NEVER become 0');

    // Student mastery updated by BKT
    const st1Summary = expectStatus(await api('GET', `/learn/classes/${cls.id}/mastery-summary`, ST1), 200);
    assert.ok(st1Summary.overall.eligible_evidence_count >= 4);
  });

  // =========================================================================
  // 4. Prerequisite & Lesson Recommendations + Zero ML Jargon
  // =========================================================================
  await t('PHASE5_PREREQUISITE_AND_LESSON_RECOMMENDATIONS', 'Boosts unmastered prerequisite KCs & ranks uncompleted mapped lessons without ML jargon', async () => {
    const relId = `krel_p5_${RUN_TAG}`;
    cleanup.relationIds.push(relId);
    // ENG.GRAM.WORD_CLASS --(PREREQUISITE)--> ENG.GRAM.SENTENCE_STRUCT
    await db
      .prepare(
        `INSERT INTO knowledge_relations (id, taxonomy_id, from_kc_id, relation_type, to_kc_id, target_outcome_id, weight, metadata_json, created_at)
         VALUES (?, 'ktx_eng_v1', ?, 'PREREQUISITE', ?, NULL, 1.0, '{}', ?)`
      )
      .run(relId, kcByKey['ENG.GRAM.WORD_CLASS'].id, kcByKey['ENG.GRAM.SENTENCE_STRUCT'].id, now);

    // Map les1 (uncompleted) -> ENG.GRAM.WORD_CLASS, les2 (completed by ST2) -> ENG.GRAM.SENTENCE_STRUCT
    expectStatus(
      await api('PUT', `/lessons/${les1.id}/knowledge-mapping`, GV, {
        profile_version_id: 'mpv_toeic_lr_v1',
        primary_kc_id: kcByKey['ENG.GRAM.WORD_CLASS'].id,
      }),
      200
    );
    expectStatus(
      await api('PUT', `/lessons/${les2.id}/knowledge-mapping`, GV, {
        profile_version_id: 'mpv_toeic_lr_v1',
        primary_kc_id: kcByKey['ENG.GRAM.SENTENCE_STRUCT'].id,
      }),
      200
    );
    expectStatus(await api('POST', `/learn/classes/${cls.id}/lessons/${les2.id}/complete`, ST2, {}), 200);

    // Give ST2 weak interaction evidence on ENG.GRAM.SENTENCE_STRUCT (via a quick 1-question practice wrong answer!)
    const seedWrong = expectStatus(
      await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST2, {
        session_kind: 'PRACTICE',
        target_kc_stable_keys: ['ENG.GRAM.SENTENCE_STRUCT'],
        question_count: 1,
      }),
      201
    );
    cleanup.sessionIds.push(seedWrong.id);
    expectStatus(
      await api('POST', `/learn/practice-sessions/${seedWrong.id}/submit`, ST2, {
        item_id: seedWrong.items[0].id,
        response: { selected_option_id: 'opt_b' }, // wrong answer
        finish: true,
      }),
      200
    );

    const recSt2 = expectStatus(await api('GET', `/learn/classes/${cls.id}/recommendations`, ST2), 200);
    const wordClassArea = recSt2.focus_areas.find((f) => f.kc_stable_key === 'ENG.GRAM.WORD_CLASS');
    assert.ok(wordClassArea, 'Prerequisite KC ENG.GRAM.WORD_CLASS should be in focus_areas');
    assert.equal(wordClassArea.reason_code, 'PREREQUISITE_GAP');
    assert.ok(wordClassArea.priority_score >= 85, `Expected boosted priority >= 85, got ${wordClassArea.priority_score}`);
    assert.ok(recSt2.recommended_lessons.length >= 1);
    assert.equal(recSt2.recommended_lessons[0].lesson_id, les1.id, 'Uncompleted prerequisite lesson should rank #1');

    // Verify ZERO ML jargon leaks in student recommendations
    const recJson = JSON.stringify({
      focus_areas: recSt2.focus_areas,
      recommended_lessons: recSt2.recommended_lessons,
      recommended_drills: recSt2.recommended_drills,
    });
    for (const forbidden of ['Bayesian', 'BKT', 'DKT', 'LSTM', 'Hidden State', 'Log Loss', 'Brier', 'ECE', 'AUC']) {
      assert.equal(recJson.includes(forbidden), false, `Forbidden ML term "${forbidden}" found in student recommendations!`);
    }
  });

  // =========================================================================
  // 5. Adaptive Practice, Reveal Policy & Zero Gradebook/Outcomes Mutation
  // =========================================================================
  await t('PHASE5_ADAPTIVE_PRACTICE_AND_REVEAL_POLICY', 'Runs PRACTICE flow, prevents duplicate submit, checks mastery delta, keeps gradebook/outcomes untouched & marks repeated revealed items EXCLUDED_REVEALED', async () => {
    const beforeGb = await db.prepare('SELECT COUNT(*) AS cnt FROM class_gradebook_entries WHERE subject_class_id = ?').get(cls.id);
    const beforeOut = await db.prepare('SELECT COUNT(*) AS cnt FROM student_course_outcome_results WHERE subject_class_id = ?').get(cls.id);

    const sess = expectStatus(
      await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST1, {
        session_kind: 'PRACTICE',
        target_kc_stable_keys: ['ENG.GRAM.WORD_CLASS'],
        dimension_key: 'exam_part',
        dimension_value: 'PART_5',
        question_count: 2,
        abandon_active: true,
      }),
      201
    );
    cleanup.sessionIds.push(sess.id);
    assert.equal(sess.session_kind, 'PRACTICE');
    assert.equal(sess.total_items, 2);

    // Submit item 1
    const sub1 = expectStatus(
      await api('POST', `/learn/practice-sessions/${sess.id}/submit`, ST1, {
        item_id: sess.items[0].id,
        response: { selected_option_id: 'opt_a' },
        response_time_ms: 1750,
      }),
      200
    );
    const doneIt1 = sub1.submitted_items[0];
    assert.equal(doneIt1.status, 'SUBMITTED');
    assert.equal(doneIt1.is_correct, true);
    assert.equal(doneIt1.answer_revealed, true);
    assert.ok(doneIt1.grade?.correct_answer?.correct_option_ids?.includes('opt_a'));

    // Duplicate submit on same item rejected cleanly
    expectStatus(
      await api('POST', `/learn/practice-sessions/${sess.id}/submit`, ST1, {
        item_id: sess.items[0].id,
        response: { selected_option_id: 'opt_a' },
      }),
      409,
      'ITEM_ALREADY_SUBMITTED'
    );

    // Submit item 2 and finish
    const sub2 = expectStatus(
      await api('POST', `/learn/practice-sessions/${sess.id}/submit`, ST1, {
        item_id: sess.items[1].id,
        response: { selected_option_id: 'opt_a' },
        response_time_ms: 1450,
        finish: true,
      }),
      200
    );
    assert.equal(sub2.session.status, 'COMPLETED');
    assert.ok(Array.isArray(sub2.session.result_summary?.kc_changes));
    assert.ok(sub2.session.result_summary.kc_changes.some((c) => c.kc_stable_key === 'ENG.GRAM.WORD_CLASS'));

    // Gradebook and Outcomes MUST remain untouched!
    const afterGb = await db.prepare('SELECT COUNT(*) AS cnt FROM class_gradebook_entries WHERE subject_class_id = ?').get(cls.id);
    const afterOut = await db.prepare('SELECT COUNT(*) AS cnt FROM student_course_outcome_results WHERE subject_class_id = ?').get(cls.id);
    assert.equal(afterGb.cnt, beforeGb.cnt, 'Gradebook must NEVER be mutated by practice sessions');
    assert.equal(afterOut.cnt, beforeOut.cnt, 'Outcomes must NEVER be mutated by practice sessions');

    // Start a follow-up practice session with those same already-revealed PART_5 WORD_CLASS questions
    const repeatSess = expectStatus(
      await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST1, {
        session_kind: 'PRACTICE',
        target_kc_stable_keys: ['ENG.GRAM.WORD_CLASS'],
        dimension_key: 'exam_part',
        dimension_value: 'PART_5',
        question_count: 1,
        abandon_active: true,
      }),
      201
    );
    cleanup.sessionIds.push(repeatSess.id);
    expectStatus(
      await api('POST', `/learn/practice-sessions/${repeatSess.id}/submit`, ST1, {
        item_id: repeatSess.items[0].id,
        response: { selected_option_id: 'opt_a' },
        finish: true,
      }),
      200
    );

    const repLiRow = await db
      .prepare('SELECT answer_revealed, policy_eligibility FROM learning_interactions WHERE assessment_id = ? LIMIT 1')
      .get(repeatSess.id);
    assert.ok(repLiRow, 'Follow-up practice interaction must be recorded');
    assert.equal(Number(repLiRow.answer_revealed), 1);
    assert.equal(repLiRow.policy_eligibility, 'EXCLUDED_REVEALED');
  });

  // =========================================================================
  // 6. Isolation, Kill-Switch & AI Service Outage Fallback
  // =========================================================================
  await t('PHASE5_ISOLATION_KILLSWITCH_AND_OUTAGE', 'Enforces session ownership, feature toggles, kill-switch and AI outage fallback', async () => {
    const ownSess = expectStatus(
      await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST1, {
        session_kind: 'PRACTICE',
        question_count: 1,
        abandon_active: true,
      }),
      201
    );
    cleanup.sessionIds.push(ownSess.id);

    // Other student cannot read, submit or complete
    expectStatus(await api('GET', `/learn/practice-sessions/${ownSess.id}`, ST2), 403, 'PRACTICE_SESSION_FORBIDDEN');
    expectStatus(
      await api('POST', `/learn/practice-sessions/${ownSess.id}/submit`, ST2, { item_id: ownSess.items[0].id, response: { selected_option_id: 'opt_a' } }),
      403,
      'PRACTICE_SESSION_FORBIDDEN'
    );
    expectStatus(await api('POST', `/learn/practice-sessions/${ownSess.id}/complete`, ST2, { action: 'COMPLETE' }), 403, 'PRACTICE_SESSION_FORBIDDEN');

    // Unenrolled student blocked from recommendations and sessions
    expectStatus(await api('GET', `/learn/classes/${cls.id}/recommendations`, ST_OUT), 403, 'CLASS_ACCESS_DENIED');
    expectStatus(await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST_OUT, { session_kind: 'PRACTICE' }), 403, 'CLASS_ACCESS_DENIED');

    // AI Outage Fallback: point LMSPLUS_AI_SERVICE_URL to closed port, practice submit STILL succeeds via Node BKT!
    const oldAiUrl = process.env.LMSPLUS_AI_SERVICE_URL;
    process.env.LMSPLUS_AI_SERVICE_URL = 'http://127.0.0.1:19999';
    try {
      const outageSubmit = expectStatus(
        await api('POST', `/learn/practice-sessions/${ownSess.id}/submit`, ST1, {
          item_id: ownSess.items[0].id,
          response: { selected_option_id: 'opt_a' },
          finish: true,
        }),
        200
      );
      assert.equal(outageSubmit.session.status, 'COMPLETED');
    } finally {
      if (oldAiUrl === undefined) delete process.env.LMSPLUS_AI_SERVICE_URL;
      else process.env.LMSPLUS_AI_SERVICE_URL = oldAiUrl;
    }

    // Disable enable_recommendations -> starting or submitting practice returns 403 PRACTICE_DISABLED
    expectStatus(
      await api('PUT', '/learning-intelligence/config/bindings', ADMIN, {
        scope_type: 'CLASS',
        scope_id: cls.id,
        inheritance_mode: 'CUSTOM',
        li_enabled: true,
        profile_id: 'mpr_toeic_lr',
        placement_enabled: false,
        recommendation_enabled: false,
        student_visibility_enabled: true,
      }),
      200
    );
    expectStatus(await api('POST', `/classes/${cls.id}/learning-intelligence/pin-snapshot`, ADMIN, { reason: 'DISABLE_P5' }), 200);
    expectStatus(
      await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST1, { session_kind: 'PRACTICE' }),
      403,
      'PRACTICE_DISABLED'
    );
  });
} finally {
  try {
    for (const rid of cleanup.relationIds) {
      await db.prepare('DELETE FROM knowledge_relations WHERE id = ?').run(rid);
    }
    for (const cid of cleanup.classIds) {
      const sessRows = await db.prepare('SELECT id FROM adaptive_practice_sessions WHERE subject_class_id = ?').all(cid);
      for (const s of sessRows) {
        await db.prepare('DELETE FROM adaptive_practice_session_items WHERE session_id = ?').run(s.id);
      }
      await db.prepare('DELETE FROM adaptive_practice_sessions WHERE subject_class_id = ?').run(cid);
      await db.prepare('DELETE FROM mastery_processing_jobs WHERE subject_class_id = ?').run(cid);
      await db.prepare('DELETE FROM learning_interactions WHERE subject_class_id = ?').run(cid);
      await db.prepare('DELETE FROM class_li_config_snapshots WHERE subject_class_id = ?').run(cid);
      await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'CLASS' AND scope_id = ?").run(cid);
      await db.prepare('DELETE FROM lesson_progress WHERE subject_class_id = ?').run(cid);
      await db.prepare('DELETE FROM class_version_upgrade_logs WHERE subject_class_id = ?').run(cid);
      await db.prepare('DELETE FROM class_exam_attempts WHERE subject_class_id = ?').run(cid);
      await db.prepare('DELETE FROM class_exams WHERE subject_class_id = ?').run(cid);
      await db.prepare('DELETE FROM teaching_staff_assignments WHERE subject_class_id = ?').run(cid);
      await db.prepare('DELETE FROM class_enrollments WHERE subject_class_id = ?').run(cid);
      await db.prepare('DELETE FROM subject_classes WHERE id = ?').run(cid);
    }
    if (cleanup.userIds.length > 0) {
      const ph = cleanup.userIds.map(() => '?').join(', ');
      await db.prepare(`DELETE FROM adaptive_practice_sessions WHERE student_id IN (${ph})`).run(...cleanup.userIds);
      await db.prepare(`DELETE FROM mastery_processing_jobs WHERE student_id IN (${ph})`).run(...cleanup.userIds);
      await db.prepare(`DELETE FROM learning_interactions WHERE student_id IN (${ph})`).run(...cleanup.userIds);
      await db.prepare(`DELETE FROM student_mastery_states WHERE student_id IN (${ph})`).run(...cleanup.userIds);
      await db.prepare(`DELETE FROM student_model_states WHERE student_id IN (${ph})`).run(...cleanup.userIds);
    }
    for (const cid of cleanup.cohortIds) {
      await db.prepare('DELETE FROM cohort_enrollments WHERE cohort_id = ?').run(cid);
      await db.prepare('DELETE FROM program_cohorts WHERE id = ?').run(cid);
    }
    for (const cuid of cleanup.curriculumIds) {
      await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'CURRICULUM' AND scope_id = ?").run(cuid);
      await db.prepare('DELETE FROM curriculum_subjects WHERE curriculum_id = ?').run(cuid);
      await db.prepare('DELETE FROM curriculum_versions WHERE curriculum_id = ?').run(cuid);
      await db.prepare('DELETE FROM curricula WHERE id = ?').run(cuid);
    }
    for (const crsid of cleanup.courseIds) {
      await db.prepare('DELETE FROM learning_interactions WHERE course_id = ?').run(crsid);
      await db.prepare('DELETE FROM knowledge_mappings WHERE course_id = ?').run(crsid);
      await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'COURSE' AND scope_id = ?").run(crsid);
      await db.prepare('DELETE FROM exam_paper_sets WHERE course_id = ?').run(crsid);
      await db.prepare('DELETE FROM resource_assets WHERE course_id = ?').run(crsid);
      await db.prepare('DELETE FROM question_bank_items WHERE course_id = ?').run(crsid);
      await db.prepare('DELETE FROM course_versions WHERE course_id = ?').run(crsid);
      await db.prepare('DELETE FROM chapters WHERE course_id = ?').run(crsid);
      await db.prepare('DELETE FROM course_topics WHERE course_id = ?').run(crsid);
      await db.prepare('DELETE FROM courses WHERE id = ?').run(crsid);
    }
    for (const uid of cleanup.userIds) {
      await db.prepare('DELETE FROM users WHERE id = ?').run(uid);
    }
    for (const did of cleanup.deptIds) {
      await db.prepare('DELETE FROM departments WHERE id = ?').run(did);
    }
  } catch (cleanErr) {
    console.warn('[WARN] Cleanup incomplete:', cleanErr?.message || cleanErr);
  }
}

console.log('======================================================================');
console.log(` LEARNING INTELLIGENCE PHASE 5 SUMMARY (${IS_PG ? 'PostgreSQL 18' : 'SQLite'}): ${passed} passed, ${failed} failed`);
console.log('======================================================================');
process.exit(failed > 0 ? 1 : 0);
