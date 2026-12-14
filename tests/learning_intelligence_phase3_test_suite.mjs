#!/usr/bin/env node
/**
 * LMSPLUS — Phase 3 Learning Intelligence: DKT Research & Independent Python AI Service Suite.
 *
 * Bao phủ:
 *  1. Python FastAPI AI Service health, model artifacts discovery (`dkt_toeic_lr_synth_v1`, `dkt_ednet_part_research_v1`).
 *  2. EdNet CC-BY-NC-4.0 License Gate (`RESEARCH_NON_COMMERCIAL` chặn production 422) & Shadow Evaluation song song BKT vs DKT.
 *  3. Không gọi DKT đồng bộ trong hot-path nộp bài (`DKT_SYNC` outbox bất đồng bộ), incremental `/state/update` vs replay `/state/replay` khi phúc khảo, cô lập trạng thái giữa các phiên bản DKT.
 *  4. Resilience khi Python AI Service sập / timeout -> Circuit Breaker & fallback tự động về BKT, bài làm học viên vẫn lưu bình thường.
 *  5. Bảo mật PII (chỉ gửi mã ẩn danh & cặp KC/is_correct) & phân quyền RBAC.
 *
 * Chạy được trên cả SQLite (isolated temp DB) và PostgreSQL 18 (`LMSPLUS_DB_CLIENT=postgres`).
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const AI_SERVICE_DIR = path.join(REPO_ROOT, 'ai-service');
const TMP_DIR = path.join(__dirname, '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });

const IS_PG = (process.env.LMSPLUS_DB_CLIENT || '').toLowerCase() === 'postgres';
const RUN_TAG = `${process.pid}_${crypto.randomBytes(2).toString('hex')}`;

if (!IS_PG) {
  process.env.LMSPLUS_DB_CLIENT = 'sqlite';
  process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `li-phase3-${RUN_TAG}.sqlite`);
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li3-${RUN_TAG}`);
} else {
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li3-pg-${RUN_TAG}`);
}
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const TEST_AI_TOKEN = `li3_test_tok_${RUN_TAG}`;

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function startAiServiceSubprocess() {
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const proc = spawn(
    'python',
    ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(port), '--log-level', 'warning'],
    {
      cwd: AI_SERVICE_DIR,
      env: {
        ...process.env,
        LMSPLUS_AI_INTERNAL_TOKEN: TEST_AI_TOKEN,
        PYTHONUNBUFFERED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  let stderrBuf = '';
  proc.stderr?.on('data', (d) => {
    stderrBuf += d.toString();
  });

  const deadline = Date.now() + 20_000;
  let ready = false;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Python AI Service exited prematurely (${proc.exitCode}): ${stderrBuf}`);
    }
    try {
      const r = await fetch(`${baseUrl}/internal/v1/health`, {
        headers: { 'x-lms-internal-token': TEST_AI_TOKEN },
        signal: AbortSignal.timeout(1000),
      });
      if (r.ok) {
        ready = true;
        break;
      }
    } catch {
      // keep polling until deadline
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!ready) {
    proc.kill('SIGKILL');
    throw new Error(`Python AI Service failed to respond within 20s: ${stderrBuf}`);
  }
  return { proc, port, baseUrl };
}

const aiProcInfo = await startAiServiceSubprocess();
process.env.LMSPLUS_AI_SERVICE_URL = aiProcInfo.baseUrl;
process.env.LMSPLUS_AI_INTERNAL_TOKEN = TEST_AI_TOKEN;
process.env.LMSPLUS_AI_TIMEOUT_MS = '3000';
process.env.LMSPLUS_AI_CB_THRESHOLD = '2';
process.env.LMSPLUS_AI_CB_COOLDOWN_MS = '60000';

const { initSchemaAndSeed, invokeApi, db } = await import('../backend/server_fallback.mjs');
const { hashPasswordScrypt } = await import('../backend/common/security.mjs');
const { ensureLearningIntelligenceSystemSeed } = await import('../backend/teaching/learningIntelligence/seedSystemCatalog.mjs');
const { resetDktCircuitBreaker } = await import('../backend/teaching/learningIntelligence/providers/dktHttpProvider.mjs');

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
  modelIds: [],
};

try {
  await ensureLearningIntelligenceSystemSeed(db);
  resetDktCircuitBreaker();

  const pwHash = hashPasswordScrypt('TestPass123!');
  const now = new Date().toISOString();
  const deptId = `dept_li3_${RUN_TAG}`;
  const adminId = `usr_li3_adm_${RUN_TAG}`;
  const staffId = `usr_li3_stf_${RUN_TAG}`;
  const gvId = `usr_li3_gv_${RUN_TAG}`;
  const st1Id = `usr_li3_st1_${RUN_TAG}`;
  cleanup.deptIds.push(deptId);
  cleanup.userIds.push(adminId, staffId, gvId, st1Id);

  await db
    .prepare(
      `INSERT INTO departments (id, code, name, org_type, description, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 'DEPARTMENT', 'Phase 3 DKT test dept', 1, ?, ?)`
    )
    .run(deptId, `L3_${RUN_TAG}`.slice(0, 20), `Khoa Phase 3 ${RUN_TAG}`, now, now);

  const createUser = async (id, email, name, roles) => {
    await db
      .prepare(
        `INSERT INTO users (id, code, email, full_name, password_hash, roles_json, department_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(id, id.slice(0, 20).toUpperCase(), email, name, pwHash, JSON.stringify(roles), deptId);
  };
  await createUser(adminId, `li3_adm_${RUN_TAG}@test.lms`, 'Admin Phase 3', ['ADMIN']);
  await createUser(staffId, `li3_stf_${RUN_TAG}@test.lms`, 'Staff Phase 3', ['ACADEMIC_STAFF']);
  await createUser(gvId, `li3_gv_${RUN_TAG}@test.lms`, 'GV Phase 3', ['INSTRUCTOR']);
  await createUser(st1Id, `li3_st1_${RUN_TAG}@test.lms`, 'Nguyễn Minh Quân', ['STUDENT']);

  const ADMIN = await loginUser(`li3_adm_${RUN_TAG}@test.lms`);
  const STAFF = await loginUser(`li3_stf_${RUN_TAG}@test.lms`);
  const GV = await loginUser(`li3_gv_${RUN_TAG}@test.lms`);
  const ST1 = await loginUser(`li3_st1_${RUN_TAG}@test.lms`);

  // Setup English Course + Topic/Chapter/Lesson + Questions + Class Cohort
  const c = expectStatus(
    await api('POST', '/courses', ADMIN, {
      code: `L3_ENG_${RUN_TAG}`.slice(0, 24),
      title: 'TOEIC L&R AI Phase 3 Course',
      department_id: deptId,
      instructor_id: gvId,
      subject: 'ENGLISH',
    }),
    201
  );
  cleanup.courseIds.push(c.id);
  const tp = expectStatus(await api('POST', `/courses/${c.id}/topics`, GV, { title: 'Chủ đề 1' }), 201);
  const ch = expectStatus(await api('POST', `/courses/${c.id}/chapters`, GV, { topic_id: tp.id, title: 'Chương 1' }), 201);
  const les = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, GV, { title: 'Bài 1', duration_minutes: 30 }), 201);

  expectStatus(
    await api('PUT', '/learning-intelligence/config/bindings', STAFF, {
      scope_type: 'COURSE',
      scope_id: c.id,
      li_enabled: true,
      inheritance_mode: 'CUSTOM',
      profile_id: 'mpr_toeic_lr',
      evidence_sources: ['LESSON_QUIZ', 'EXAM', 'ASSIGNMENT'],
      enable_student_view: true,
    }),
    200
  );

  const taxDetail = expectStatus(await api('GET', '/learning-intelligence/taxonomies/ktx_eng_v1', ADMIN), 200);
  const kcTense = taxDetail.components.find((k) => k.stable_key === 'ENG.GRAM.VERB_TENSE');
  const kcVocab = taxDetail.components.find((k) => k.stable_key === 'ENG.VOCAB.CONTEXT');
  assert.ok(kcTense && kcVocab);

  const q1 = expectStatus(
    await api('POST', '/banks/questions', GV, {
      course_id: c.id,
      lesson_id: les.id,
      question_type: 'SINGLE_CHOICE',
      prompt: 'By tomorrow, the students ___ all lessons.',
      options: [{ id: 'a', text: 'will have reviewed', is_correct: true }, { id: 'b', text: 'review', is_correct: false }],
      points: 1,
    }),
    201
  );
  expectStatus(await api('PUT', `/banks/questions/${q1.id}/knowledge-mapping`, GV, { primary_kc_id: kcTense.id, dimensions: { exam_part: 'PART_5' } }), 200);

  const q2 = expectStatus(
    await api('POST', '/banks/questions', GV, {
      course_id: c.id,
      lesson_id: les.id,
      question_type: 'SINGLE_CHOICE',
      prompt: 'The manager appreciated the team ___ proposal.',
      options: [{ id: 'a', text: 'comprehensive', is_correct: true }, { id: 'b', text: 'comprehend', is_correct: false }],
      points: 1,
    }),
    201
  );
  expectStatus(await api('PUT', `/banks/questions/${q2.id}/knowledge-mapping`, GV, { primary_kc_id: kcVocab.id, dimensions: { exam_part: 'PART_6' } }), 200);

  expectStatus(
    await api('PUT', `/lessons/${les.id}/content`, GV, {
      base_revision: 1,
      blocks: [
        {
          id: 'qz_p3',
          block_type: 'quiz',
          content: {
            title: 'Quiz Phase 3',
            max_attempts: 3,
            questions: [
              { id: 'item1', question_id: q1.id, question_type: 'SINGLE_CHOICE', prompt: q1.prompt, options: q1.options, points: 1 },
            ],
          },
        },
      ],
    }),
    200
  );
  expectStatus(await api('POST', `/lessons/${les.id}/publish`, GV, {}), 200);

  const cu = expectStatus(
    await api('POST', '/curricula', STAFF, {
      code: `CU3_${RUN_TAG}`.slice(0, 26),
      title: 'Khung CT Phase 3',
      department_id: deptId,
    }),
    201
  );
  cleanup.curriculumIds.push(cu.id);
  expectStatus(await api('POST', `/curricula/${cu.id}/subjects`, STAFF, { course_id: c.id, is_mandatory: true, planned_periods: 30 }), 201);
  expectStatus(await api('PATCH', `/chapters/${ch.id}`, GV, { status: 'PUBLISHED' }), 200);
  expectStatus(await api('POST', `/courses/${c.id}/versions`, ADMIN, { version_label: 'v1-p3', changelog_note: 'Publish' }), 201);
  expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 200);
  const coh = expectStatus(
    await api('POST', '/cohorts', STAFF, {
      code: `CH3_${RUN_TAG}`.slice(0, 26),
      title: 'Khóa Phase 3',
      curriculum_id: cu.id,
      department_id: deptId,
      start_date: '2026-06-01',
      end_date: '2026-09-01',
    }),
    201
  );
  cleanup.cohortIds.push(coh.id);
  const clsId = coh.classes?.[0]?.id;
  assert.ok(clsId);
  cleanup.classIds.push(clsId);
  expectStatus(await api('PATCH', `/classes/${clsId}`, ADMIN, { status: 'ACTIVE' }), 200);
  expectStatus(await api('POST', `/classes/${clsId}/students`, ADMIN, { students: [st1Id] }), 200);

  // =========================================================================
  // 1. AI Service Health & Artifact Discovery + Security Checks
  // =========================================================================
  await t('AI_HEALTH_AND_ARTIFACTS', 'Providers report DKT online via Python FastAPI + discovers versioned artifacts + RBAC checks', async () => {
    const provs = expectStatus(await api('GET', '/learning-intelligence/providers', ADMIN), 200);
    const dktProv = provs.items.find((p) => p.provider_code === 'DKT');
    assert.ok(dktProv);
    assert.equal(dktProv.health.healthy, true);
    assert.equal(dktProv.health.mode, 'EXTERNAL_AI_SERVICE');
    assert.ok(dktProv.health.pytorch_version);
    assert.ok(dktProv.health.loaded_models_count >= 2);

    const arts = expectStatus(await api('GET', '/learning-intelligence/ai-service/artifacts', ADMIN), 200);
    assert.equal(arts.connected, true);
    assert.ok(arts.items.some((a) => a.artifact_id === 'dkt_toeic_lr_synth_v1' && a.weights_loaded));
    assert.ok(arts.items.some((a) => a.artifact_id === 'dkt_ednet_part_research_v1' && a.license_scope === 'RESEARCH_NON_COMMERCIAL'));

    // Student blocked 403 + spoofed tenant_key blocked 403
    expectStatus(await api('GET', '/learning-intelligence/ai-service/artifacts', ST1), 403);
    expectStatus(await api('GET', '/learning-intelligence/providers?tenant_key=other', ADMIN), 403);
  });

  // =========================================================================
  // 2. EdNet CC-BY-NC-4.0 License Gate & Shadow Mode Evaluation
  // =========================================================================
  let dktSynthModel = null;
  let dktEdnetResearchModel = null;
  await t('EDNET_LICENSE_GATE_AND_SHADOW', 'EdNet RESEARCH_NON_COMMERCIAL blocked from prod & evaluated safely in Shadow Mode vs BKT', async () => {
    // Reject allow_production = true on EdNet license
    expectStatus(
      await api('POST', '/learning-intelligence/models', ADMIN, {
        profile_id: 'mpr_toeic_lr',
        provider_code: 'DKT',
        model_code: `EDNET3_BLK_${RUN_TAG}`,
        name: 'EdNet Research Blocked Prod',
        license_scope: 'RESEARCH_NON_COMMERCIAL',
        approval_status: 'APPROVED',
        allow_production: true,
        artifact_uri: 'dkt_ednet_part_research_v1',
      }),
      422,
      'LICENSE_BLOCKS_PRODUCTION'
    );

    // Register EdNet Research model cleanly in RESEARCH mode
    dktEdnetResearchModel = expectStatus(
      await api('POST', '/learning-intelligence/models', ADMIN, {
        profile_id: 'mpr_toeic_lr',
        provider_code: 'DKT',
        model_code: `EDNET3_RES_${RUN_TAG}`,
        name: 'EdNet Research Part Model',
        license_scope: 'RESEARCH_NON_COMMERCIAL',
        approval_status: 'RESEARCH',
        allow_production: false,
        artifact_uri: 'dkt_ednet_part_research_v1',
      }),
      201
    );
    cleanup.modelIds.push(dktEdnetResearchModel.id);

    // Register 44-KC TOEIC_LR Synthetic Validation DKT initially in RESEARCH mode for Shadow test
    dktSynthModel = expectStatus(
      await api('POST', '/learning-intelligence/models', ADMIN, {
        profile_id: 'mpr_toeic_lr',
        provider_code: 'DKT',
        model_code: `DKT_SYNTH3_${RUN_TAG}`,
        name: 'DKT TOEIC 44-KC Candidate',
        license_scope: 'INTERNAL_PROPRIETARY',
        approval_status: 'RESEARCH',
        allow_production: false,
        artifact_uri: 'dkt_toeic_lr_synth_v1',
      }),
      201
    );
    cleanup.modelIds.push(dktSynthModel.id);

    // Route-preview MUST NOT pick RESEARCH DKT models for production; must fallback to BKT
    const prev = expectStatus(
      await api('POST', '/learning-intelligence/models/route-preview', ADMIN, {
        profile_id: 'mpr_toeic_lr',
        preferred_provider_code: 'DKT',
      }),
      200
    );
    assert.equal(prev.selected.provider_code, 'BKT');
    assert.equal(prev.fallback_used, true);

    // Submit 1st interaction via Quiz Block (runs BKT inline; DKT RESEARCH is untouched)
    expectStatus(
      await api('POST', `/learn/classes/${clsId}/lessons/${les.id}/quizzes/qz_p3/submit`, ST1, {
        idempotency_key: `p3_qz1_${RUN_TAG}`,
        responses: { item1: { option_id: 'a' } },
      }),
      200
    );

    // Shadow evaluate DKT candidate vs BKT on Class
    const shadow = expectStatus(
      await api('POST', `/classes/${clsId}/learning-intelligence/shadow-evaluate`, ADMIN, {
        model_version_id: dktSynthModel.id,
      }),
      200
    );
    assert.equal(shadow.executed, true);
    assert.equal(shadow.shadow_only, true);
    assert.ok(shadow.summary.comparable_kc_pairs >= 1);
    const stShadow = shadow.students.find((s) => s.student_id === st1Id);
    assert.equal(stShadow.bkt_overall.metric_type, 'MASTERY_PROBABILITY');
    assert.equal(stShadow.shadow_overall.metric_type, 'PREDICTED_CORRECTNESS');
    const cmp = stShadow.comparisons.find((x) => x.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    assert.ok(cmp && typeof cmp.delta === 'number');

    // Student forbidden from shadow-evaluate
    expectStatus(
      await api('POST', `/classes/${clsId}/learning-intelligence/shadow-evaluate`, ST1, { model_version_id: dktSynthModel.id }),
      403
    );
  });

  // =========================================================================
  // 3. Non-Blocking Hot Path + Outbox DKT Sync + Regrade Replay + Cross-Version Isolation
  // =========================================================================
  let exam = null;
  let examAttemptId = null;
  let eq1Id = null;
  let dktModelV2 = null;

  await t('NON_BLOCKING_OUTBOX_REPLAY_ISOLATION', 'Hot-path skips DKT HTTP, Outbox runs /state/update + appeal triggers /state/replay, zero v1->v2 hidden state share', async () => {
    // Approve DKT Synth candidate for production testing
    expectStatus(
      await api('PATCH', `/learning-intelligence/models/${dktSynthModel.id}`, ADMIN, {
        approval_status: 'APPROVED',
        allow_production: true,
      }),
      200
    );

    exam = expectStatus(
      await api('POST', `/classes/${clsId}/exams`, GV, {
        title: 'Kiểm tra Phase 3 DKT',
        question_bank_ids: [q1.id, q2.id],
        max_attempts: 1,
        shuffle_questions: false,
        status: 'PUBLISHED',
      }),
      201
    );
    const startEx = expectStatus(await api('POST', `/learn/exams/${exam.id}/start`, ST1, {}), 201);
    examAttemptId = startEx.attempt.id;
    eq1Id = startEx.attempt.questions.find((q) => q.bank_question_id === q1.id)?.id;
    const eq2Id = startEx.attempt.questions.find((q) => q.bank_question_id === q2.id)?.id;

    // Submit Exam -> BKT updates immediately, while DKT_SYNC jobs are queued PENDING in outbox (NOT called synchronously!)
    expectStatus(
      await api('POST', `/learn/exam-attempts/${examAttemptId}/submit`, ST1, {
        answers: {
          [eq1Id]: { option_id: 'a' },
          [eq2Id]: { option_id: 'b' }, // incorrect on vocab
        },
      }),
      200
    );

    const pendingDktJobs = await db
      .prepare(
        `SELECT * FROM mastery_processing_jobs
         WHERE student_id = ? AND profile_id = 'mpr_toeic_lr' AND payload_json LIKE '%DKT_ASYNC%' AND status = 'PENDING'`
      )
      .all(st1Id);
    assert.ok(pendingDktJobs.length >= 1, 'Expected non-blocking DKT_ASYNC job queued PENDING on student submission');

    // Run background Outbox Worker (`inlineHotPath: false`) -> calls Python AI Service
    const procRes = expectStatus(await api('POST', '/learning-intelligence/jobs/process', ADMIN, { batch_size: 25 }), 200);
    assert.ok(procRes.processed_count >= pendingDktJobs.length);

    const dktView1 = expectStatus(await api('GET', `/classes/${clsId}/learning-intelligence/students/${st1Id}/mastery?provider=DKT`, GV), 200);
    assert.equal(dktView1.model.provider_code, 'DKT');
    assert.equal(dktView1.router.fallback_used, false);
    const tenseDkt = dktView1.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    const unassessedDkt = dktView1.knowledge_items.find((k) => k.kc_stable_key === 'ENG.READ.DETAIL');
    assert.equal(tenseDkt.metric_type, 'PREDICTED_CORRECTNESS');
    assert.equal(tenseDkt.eligible_evidence_count, 2);
    assert.ok(tenseDkt.metric_value > 0 && tenseDkt.metric_value < 1);
    assert.equal(unassessedDkt.metric_value, null, 'Unassessed KC must remain null even under DKT');
    assert.equal(unassessedDkt.prediction_status, 'NO_EVIDENCE');

    // Appeal flips eq1Id from correct (1) -> incorrect (0) -> Outbox REPLAY recalculates cleanly!
    const appeal = expectStatus(
      await api('POST', '/learn/appeals', ST1, {
        subject_class_id: clsId,
        target_type: 'EXAM',
        target_id: exam.id,
        submission_or_attempt_id: examAttemptId,
        requested_score: 0,
        reason: 'Kiểm tra replay DKT khi phúc khảo',
      }),
      201
    );
    expectStatus(
      await api('POST', `/appeals/${appeal.id}/review`, GV, {
        decision: 'APPROVED',
        item_grades: { [eq1Id]: { earned_points: 0 } },
        final_score: 0,
        resolution_note: 'Chấm lại câu 1 thành 0',
      }),
      200
    );
    // Drain replay jobs if any remained queued for DKT
    await api('POST', '/learning-intelligence/jobs/process', ADMIN, { batch_size: 25 });

    const dktAfterAppeal = expectStatus(await api('GET', `/classes/${clsId}/learning-intelligence/students/${st1Id}/mastery?provider=DKT`, GV), 200);
    const tenseAfter = dktAfterAppeal.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    assert.equal(tenseAfter.eligible_evidence_count, 2, 'Replay must NOT double-count appeal revision');
    assert.equal(tenseAfter.correct_evidence_count, 1);
    assert.notEqual(tenseAfter.metric_value, tenseDkt.metric_value, 'LSTM prediction should shift after 2nd answer flipped to wrong');

    // Cross-Version State Isolation: Create DKT v2 and compute separately -> zero state copy from v1
    dktModelV2 = expectStatus(
      await api('POST', '/learning-intelligence/models', ADMIN, {
        profile_id: 'mpr_toeic_lr',
        provider_code: 'DKT',
        model_code: `DKT_SYNTH3_${RUN_TAG}`,
        version_label: '2.0',
        name: 'DKT TOEIC Candidate v2',
        license_scope: 'INTERNAL_PROPRIETARY',
        approval_status: 'APPROVED',
        allow_production: true,
        artifact_uri: 'dkt_toeic_lr_synth_v1',
      }),
      201
    );
    cleanup.modelIds.push(dktModelV2.id);

    const smsV1 = await db
      .prepare('SELECT id, state_json FROM student_model_states WHERE student_id = ? AND model_version_id = ?')
      .get(st1Id, dktSynthModel.id);
    const smsV2Before = await db
      .prepare('SELECT id FROM student_model_states WHERE student_id = ? AND model_version_id = ?')
      .get(st1Id, dktModelV2.id);
    assert.ok(smsV1);
    assert.equal(smsV2Before, undefined, 'New DKT v2 MUST NOT inherit hidden state row from DKT v1');

    expectStatus(
      await api('POST', `/classes/${clsId}/learning-intelligence/recompute`, ADMIN, {
        student_id: st1Id,
        model_version_id: dktModelV2.id,
        reason: 'BUILD_DKT_V2_CLEAN',
      }),
      200
    );
    const smsV2After = await db
      .prepare('SELECT id, processed_interactions_count FROM student_model_states WHERE student_id = ? AND model_version_id = ?')
      .get(st1Id, dktModelV2.id);
    assert.ok(smsV2After && smsV2After.id !== smsV1.id);
  });

  // =========================================================================
  // 4. Outage Resilience, Circuit Breaker & Automatic Fallback to BKT
  // =========================================================================
  await t('OUTAGE_CIRCUIT_BREAKER_FALLBACK', 'Killing AI Service triggers Circuit Breaker + automatic BKT fallback without breaking submissions or analytics', async () => {
    resetDktCircuitBreaker();

    // 1. Student submits Assignment while AI Service looks online -> BKT updates to 3 immediately & DKT_ASYNC job queues PENDING
    const asgOutage = expectStatus(
      await api('POST', `/classes/${clsId}/assignments`, GV, {
        title: 'Bài tập Trước Khi Ngắt AI',
        submission_type: 'ONLINE_DIRECT',
        max_score: 1,
        status: 'PUBLISHED',
        open_at: '2020-01-01T00:00:00.000Z',
        attachments: [{ kind: 'BANK_QUESTION', bank_question_id: q1.id, points: 1 }],
      }),
      201
    );
    expectStatus(
      await api('POST', `/learn/assignments/${asgOutage.id}/submit`, ST1, {
        answers: { [q1.id]: { option_id: 'a' } },
      }),
      200
    );

    // 2. Now kill Python uvicorn subprocess -> AI Service goes OFFLINE before worker runs!
    aiProcInfo.proc.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 400));

    // 3. Even while AI Service is DEAD, new student submissions STILL succeed 200 OK & update BKT to 4!
    const asgDuringDead = expectStatus(
      await api('POST', `/classes/${clsId}/assignments`, GV, {
        title: 'Bài tập Khi AI Đã Sập',
        submission_type: 'ONLINE_DIRECT',
        max_score: 1,
        status: 'PUBLISHED',
        open_at: '2020-01-01T00:00:00.000Z',
        attachments: [{ kind: 'BANK_QUESTION', bank_question_id: q1.id, points: 1 }],
      }),
      201
    );
    expectStatus(
      await api('POST', `/learn/assignments/${asgDuringDead.id}/submit`, ST1, {
        answers: { [q1.id]: { option_id: 'a' } },
      }),
      200
    );

    // 4. Health check fails gracefully -> mastery read falls back seamlessly to BKT
    const provs = expectStatus(await api('GET', '/learning-intelligence/providers', ADMIN), 200);
    const dktProv = provs.items.find((p) => p.provider_code === 'DKT');
    assert.equal(dktProv.health.healthy, false);

    const masteryOutage = expectStatus(
      await api('GET', `/classes/${clsId}/learning-intelligence/students/${st1Id}/mastery?provider=DKT`, GV),
      200
    );
    assert.equal(masteryOutage.model.provider_code, 'BKT');
    assert.equal(masteryOutage.router.fallback_used, true);
    assert.equal(
      masteryOutage.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE').eligible_evidence_count,
      4
    );

    // 5. Worker processes queued DKT_ASYNC job while AI Service is down -> RETRY_WAIT (failed_count >= 1), zero 500 errors
    const jobDrain = expectStatus(await api('POST', '/learning-intelligence/jobs/process', ADMIN, { batch_size: 25 }), 200);
    assert.ok(jobDrain.failed_count >= 1);

    // 6. Circuit Breaker trips open after consecutive failures
    await api('GET', '/learning-intelligence/ai-service/artifacts', ADMIN);
    const artsDuringCb = expectStatus(await api('GET', '/learning-intelligence/ai-service/artifacts', ADMIN), 200);
    assert.equal(artsDuringCb.connected, false);
    assert.ok(['AI_SERVICE_CIRCUIT_OPEN', 'AI_SERVICE_UNREACHABLE'].includes(artsDuringCb.reason));
  });
} finally {
  try {
    if (aiProcInfo?.proc && aiProcInfo.proc.exitCode === null) {
      aiProcInfo.proc.kill('SIGKILL');
    }
  } catch { /* ignore */ }
  delete process.env.LMSPLUS_AI_SERVICE_URL;
  delete process.env.LMSPLUS_AI_INTERNAL_TOKEN;
  delete process.env.LMSPLUS_AI_TIMEOUT_MS;
  delete process.env.LMSPLUS_AI_CB_THRESHOLD;
  delete process.env.LMSPLUS_AI_CB_COOLDOWN_MS;
  resetDktCircuitBreaker();

  try {
    for (const clsId of cleanup.classIds) {
      await db.prepare('DELETE FROM mastery_processing_jobs WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM learning_interactions WHERE subject_class_id = ?').run(clsId);
      await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'CLASS' AND scope_id = ?").run(clsId);
      await db.prepare('DELETE FROM class_li_config_snapshots WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM grade_appeals WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM class_gradebook_entries WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM lesson_quiz_submissions WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM lesson_progress WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM class_version_upgrade_logs WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM class_assignment_submissions WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM class_assignments WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM class_exam_attempts WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM class_exams WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM teaching_staff_assignments WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM class_enrollments WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM subject_classes WHERE id = ?').run(clsId);
    }
    for (const cohortId of cleanup.cohortIds) {
      await db.prepare('DELETE FROM cohort_enrollments WHERE cohort_id = ?').run(cohortId);
      await db.prepare('DELETE FROM program_cohorts WHERE id = ?').run(cohortId);
    }
    for (const cuId of cleanup.curriculumIds) {
      await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'CURRICULUM' AND scope_id = ?").run(cuId);
      await db.prepare('DELETE FROM curriculum_subjects WHERE curriculum_id = ?').run(cuId);
      await db.prepare('DELETE FROM curriculum_versions WHERE curriculum_id = ?').run(cuId);
      await db.prepare('DELETE FROM curricula WHERE id = ?').run(cuId);
    }
    for (const cid of cleanup.courseIds) {
      await db.prepare('DELETE FROM learning_interactions WHERE course_id = ?').run(cid);
      await db.prepare('DELETE FROM knowledge_mappings WHERE course_id = ?').run(cid);
      await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'COURSE' AND scope_id = ?").run(cid);
      await db.prepare('DELETE FROM exam_paper_sets WHERE course_id = ?').run(cid);
      await db.prepare('DELETE FROM resource_assets WHERE course_id = ?').run(cid);
      await db.prepare('DELETE FROM question_bank_items WHERE course_id = ?').run(cid);
      await db.prepare('DELETE FROM learning_resources WHERE course_id = ?').run(cid);
      await db.prepare('DELETE FROM course_versions WHERE course_id = ?').run(cid);
      await db.prepare('DELETE FROM chapters WHERE course_id = ?').run(cid);
      await db.prepare('DELETE FROM course_topics WHERE course_id = ?').run(cid);
      await db.prepare('DELETE FROM courses WHERE id = ?').run(cid);
    }
    for (const uId of cleanup.userIds) {
      await db.prepare('DELETE FROM mastery_processing_jobs WHERE student_id = ?').run(uId);
      await db.prepare('DELETE FROM student_mastery_states WHERE student_id = ?').run(uId);
      await db.prepare('DELETE FROM student_model_states WHERE student_id = ?').run(uId);
    }
    for (const mid of cleanup.modelIds) {
      await db.prepare('DELETE FROM student_mastery_states WHERE model_version_id = ?').run(mid);
      await db.prepare('DELETE FROM student_model_states WHERE model_version_id = ?').run(mid);
      await db.prepare('DELETE FROM mastery_model_versions WHERE id = ?').run(mid);
    }
    for (const dId of cleanup.deptIds) {
      await db.prepare('DELETE FROM departments WHERE id = ?').run(dId);
    }
    for (const uId of cleanup.userIds) {
      await db.prepare('DELETE FROM users WHERE id = ?').run(uId);
    }
  } catch (cleanErr) {
    console.error('[WARN] Cleanup partial error:', cleanErr.message);
  }
  await db.close();
  if (!IS_PG) {
    try { fs.unlinkSync(process.env.LMSPLUS_DB_PATH); } catch { /* ignore */ }
  }
}

console.log('======================================================================');
console.log(` LEARNING INTELLIGENCE PHASE 3 SUMMARY: ${passed} passed, ${failed} failed`);
console.log('======================================================================');
process.exit(failed > 0 ? 1 : 0);
