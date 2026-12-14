#!/usr/bin/env node
/**
 * LMSPLUS — Phase 2 Learning Intelligence: Baseline Mastery Prediction Test Suite.
 * Bao phủ: BKT Bayes math, Evidence scoring, Uncalibrated transparency, NO_EVIDENCE/PRELIMINARY/CONFIDENT,
 * ModelRouter + License Gate + Fallback, Multi-Axis Aggregation without 0%-for-NULL bias,
 * Replay khi chấm lại/phúc khảo/backfill, Deferred Outbox FIFO & Retry, Longitudinal Continuity,
 * Cross-Profile Isolation, RBAC/Data Scope Security & Non-English Extensibility (Programming Fundamentals).
 *
 * Hỗ trợ cả SQLite (isolated temp DB) và PostgreSQL 18 (`LMSPLUS_DB_CLIENT=postgres`).
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });

const IS_PG = (process.env.LMSPLUS_DB_CLIENT || '').toLowerCase() === 'postgres';
const RUN_TAG = `${process.pid}_${crypto.randomBytes(2).toString('hex')}`;

if (!IS_PG) {
  process.env.LMSPLUS_DB_CLIENT = 'sqlite';
  process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `li-phase2-${RUN_TAG}.sqlite`);
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li2-${RUN_TAG}`);
} else {
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li2-pg-${RUN_TAG}`);
}
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const { initSchemaAndSeed, invokeApi, db } = await import('../backend/server_fallback.mjs');
const { hashPasswordScrypt } = await import('../backend/common/security.mjs');
const { ensureLearningIntelligenceSystemSeed } = await import('../backend/teaching/learningIntelligence/seedSystemCatalog.mjs');
const { getOrInitDeploymentKey } = await import('../backend/teaching/learningIntelligence/scopeContext.mjs');
const { createBktProvider, validateBktParameters } = await import('../backend/teaching/learningIntelligence/providers/bktProvider.mjs');
const { createEvidenceProvider } = await import('../backend/teaching/learningIntelligence/providers/evidenceProvider.mjs');
const { aggregateKcRecords } = await import('../backend/teaching/learningIntelligence/aggregationService.mjs');
const { routeModelForConfig } = await import('../backend/teaching/learningIntelligence/modelRouter.mjs');
const { leaseAndProcessOutboxJobs } = await import('../backend/teaching/learningIntelligence/outboxService.mjs');
const { rebuildStudentProfileMastery } = await import('../backend/teaching/learningIntelligence/masteryEngine.mjs');

await initSchemaAndSeed();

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
  assert.equal(
    res.status,
    code,
    `expected ${code}, got ${res.status} (${JSON.stringify(res.body)})`
  );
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
  profileIds: [],
  taxonomyIds: [],
  modelIds: [],
};

try {
  const deploymentKey = await getOrInitDeploymentKey(db);
  await ensureLearningIntelligenceSystemSeed(db);
  const pwHash = hashPasswordScrypt('TestPass123!');
  const now = new Date().toISOString();

  const deptId = `dept_li2_${RUN_TAG}`;
  const adminId = `usr_li2_adm_${RUN_TAG}`;
  const staffId = `usr_li2_stf_${RUN_TAG}`;
  const gvId = `usr_li2_gv_${RUN_TAG}`;
  const gvOtherId = `usr_li2_gv2_${RUN_TAG}`;
  const st1Id = `usr_li2_st1_${RUN_TAG}`;
  const st2Id = `usr_li2_st2_${RUN_TAG}`;
  cleanup.deptIds.push(deptId);
  cleanup.userIds.push(adminId, staffId, gvId, gvOtherId, st1Id, st2Id);

  await db.prepare(
    `INSERT INTO departments (id, code, name, org_type, description, is_active, created_at, updated_at)
     VALUES (?, ?, ?, 'DEPARTMENT', 'LI Phase 2 test dept', 1, ?, ?)`
  ).run(deptId, `LI2_${RUN_TAG}`.slice(0, 20), `Khoa Test LI2 ${RUN_TAG}`, now, now);

  const createUser = async (id, email, name, roles) => {
    await db.prepare(
      `INSERT INTO users (id, code, email, full_name, password_hash, roles_json, department_id, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(id, id.slice(0, 18), email, name, pwHash, JSON.stringify(roles), deptId);
  };
  await createUser(adminId, `li2_adm_${RUN_TAG}@test.lms`, 'Admin LI2', ['ADMIN', 'SUPER_ADMIN']);
  await createUser(staffId, `li2_stf_${RUN_TAG}@test.lms`, 'Staff LI2', ['ACADEMIC_STAFF']);
  await createUser(gvId, `li2_gv_${RUN_TAG}@test.lms`, 'GV LI2', ['INSTRUCTOR']);
  await createUser(gvOtherId, `li2_gv2_${RUN_TAG}@test.lms`, 'GV Khac LI2', ['INSTRUCTOR']);
  await createUser(st1Id, `li2_st1_${RUN_TAG}@test.lms`, 'Hoc Vien 1', ['STUDENT']);
  await createUser(st2Id, `li2_st2_${RUN_TAG}@test.lms`, 'Hoc Vien 2', ['STUDENT']);

  const ADMIN = await loginUser(`li2_adm_${RUN_TAG}@test.lms`);
  const STAFF = await loginUser(`li2_stf_${RUN_TAG}@test.lms`);
  const GV = await loginUser(`li2_gv_${RUN_TAG}@test.lms`);
  const GV_OTHER = await loginUser(`li2_gv2_${RUN_TAG}@test.lms`);
  const ST1 = await loginUser(`li2_st1_${RUN_TAG}@test.lms`);
  const ST2 = await loginUser(`li2_st2_${RUN_TAG}@test.lms`);

  async function setupCourseFixture(suffix, { title, subject } = {}) {
    const c = expectStatus(await api('POST', '/courses', ADMIN, {
      code: `L2_${suffix}_${RUN_TAG}`.slice(0, 32),
      title: title || `Course ${suffix}`,
      department_id: deptId,
      instructor_id: gvId,
      subject: subject || 'ENGLISH',
    }), 201);
    cleanup.courseIds.push(c.id);
    const tp = expectStatus(await api('POST', `/courses/${c.id}/topics`, GV, { title: 'Chủ đề 1' }), 201);
    const ch = expectStatus(await api('POST', `/courses/${c.id}/chapters`, GV, { topic_id: tp.id, title: 'Chương 1' }), 201);
    const les = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, GV, { title: 'Bài 1', duration_minutes: 30 }), 201);
    return { course: c, topic: tp, chapter: ch, lesson: les };
  }

  async function createPackagedCohortClass(suffix, courseFixture) {
    const cu = expectStatus(await api('POST', '/curricula', STAFF, {
      code: `C2P_${suffix}_${RUN_TAG}`.slice(0, 26),
      title: `Khung Phase 2 ${suffix}`,
      department_id: deptId,
    }), 201);
    cleanup.curriculumIds.push(cu.id);
    expectStatus(await api('POST', `/curricula/${cu.id}/subjects`, STAFF, {
      course_id: courseFixture.course.id,
      is_mandatory: true,
      planned_periods: 30,
    }), 201);
    expectStatus(await api('PATCH', `/chapters/${courseFixture.chapter.id}`, GV, { status: 'PUBLISHED' }), 200);
    expectStatus(await api('POST', `/courses/${courseFixture.course.id}/versions`, ADMIN, {
      version_label: `v-${suffix}`,
      changelog_note: 'Publish for Phase 2 test',
    }), 201);
    expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
    expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 200);
    const ch = expectStatus(await api('POST', '/cohorts', STAFF, {
      code: `CH2_${suffix}_${RUN_TAG}`.slice(0, 26),
      title: `Khóa ${suffix}`,
      curriculum_id: cu.id,
      department_id: deptId,
      start_date: '2026-06-01',
      end_date: '2026-09-01',
    }), 201);
    cleanup.cohortIds.push(ch.id);
    let clsList = ch.classes || [];
    if (clsList.length === 0) {
      const gen = expectStatus(await api('POST', `/cohorts/${ch.id}/generate-classes`, STAFF, {}), 200);
      clsList = gen.classes || [];
    }
    const clsId = clsList[0]?.id;
    assert.ok(clsId, `Cohort ${ch.id} must create packaged class`);
    cleanup.classIds.push(clsId);
    expectStatus(await api('PATCH', `/classes/${clsId}`, ADMIN, { status: 'ACTIVE' }), 200);
    return clsId;
  }

  // =========================================================================
  // 1. Unit Tests: BKT Formulas, Evidence Provider, NO_EVIDENCE vs 0%, Bounds
  // =========================================================================
  await t('UNIT_BKT_EVIDENCE', 'BKT textbook Bayes math, order sensitivity, NO_EVIDENCE vs PRELIMINARY vs CONFIDENT vs real 0%, & param validation', async () => {
    const bkt = createBktProvider();
    const ev = createEvidenceProvider();
    const profileVersion = {
      mastery_policy: { min_evidence_preliminary: 1, min_evidence_confident: 3 },
    };
    const mvBkt = {
      id: 'mmv_unit_bkt',
      is_calibrated: false,
      parameters: { p_init: 0.25, p_learn: 0.15, p_guess: 0.2, p_slip: 0.1, is_calibrated: false },
    };
    const mkInt = (seq, isCorrect, extra = {}) => ({
      id: `i_${seq}`,
      mapping_status: 'MAPPED',
      policy_eligibility: 'ELIGIBLE',
      grading_status: 'GRADED',
      evidence_type: 'BINARY',
      primary_kc_id: 'kc_u1',
      primary_kc_stable_key: 'ENG.GRAM.VERB_TENSE',
      is_correct: isCorrect,
      earned_points: isCorrect ? 1 : 0,
      max_points: 1,
      ...extra,
    });

    // 1a. Identifiability constraint check (guess + slip >= 1.0 must throw 422)
    assert.throws(
      () => validateBktParameters({ p_init: 0.25, p_learn: 0.15, p_guess: 0.6, p_slip: 0.4 }),
      (e) => e.status === 422 && e.code === 'BKT_INVALID_PARAMETERS'
    );

    // 1b. Zero evidence -> NO_EVIDENCE, metric_value === null (NEVER 0%!)
    const emptyState = bkt.initStudentState({ modelVersion: mvBkt });
    const pred0 = bkt.predict({ state: emptyState, profileVersion, modelVersion: mvBkt, targetKcStableKeys: ['ENG.GRAM.VERB_TENSE'] });
    assert.equal(pred0['ENG.GRAM.VERB_TENSE'].metric_value, null);
    assert.equal(pred0['ENG.GRAM.VERB_TENSE'].prediction_status, 'NO_EVIDENCE');
    assert.equal(pred0['ENG.GRAM.VERB_TENSE'].mastery_level_code, 'INSUFFICIENT_DATA');
    assert.equal(pred0['ENG.GRAM.VERB_TENSE'].secondary_diagnostics.is_calibrated, false);

    // 1c. Exact manual verification of 1st correct observation [1]
    // pPrev = 0.25, post = (0.25*0.9)/(0.25*0.9 + 0.75*0.2) = 0.225/0.375 = 0.6 -> pNext = 0.6 + 0.4*0.15 = 0.66
    const st1 = bkt.rebuildStateFromHistory({ interactions: [mkInt(1, 1)], modelVersion: mvBkt });
    const pred1 = bkt.predict({ state: st1.state, profileVersion, modelVersion: mvBkt });
    assert.equal(pred1['ENG.GRAM.VERB_TENSE'].metric_value, 0.66);
    assert.equal(pred1['ENG.GRAM.VERB_TENSE'].prediction_status, 'PRELIMINARY');
    assert.equal(pred1['ENG.GRAM.VERB_TENSE'].mastery_level_code, 'INSUFFICIENT_DATA');
    assert.equal(pred1['ENG.GRAM.VERB_TENSE'].preliminary_level_code, 'BASIC');
    // Companion diagnostic P(correct_{t+1}) = 0.66*0.9 + 0.34*0.2 = 0.662
    assert.equal(pred1['ENG.GRAM.VERB_TENSE'].secondary_diagnostics.predicted_next_correctness, 0.662);

    // 1d. 3 consecutive correct -> CONFIDENT ADVANCED
    const st3 = bkt.rebuildStateFromHistory({ interactions: [mkInt(1, 1), mkInt(2, 1), mkInt(3, 1)], modelVersion: mvBkt });
    const pred3 = bkt.predict({ state: st3.state, profileVersion, modelVersion: mvBkt });
    assert.equal(pred3['ENG.GRAM.VERB_TENSE'].prediction_status, 'CONFIDENT');
    assert.ok(pred3['ENG.GRAM.VERB_TENSE'].metric_value > 0.9, `Expected >0.9 after [1,1,1], got ${pred3['ENG.GRAM.VERB_TENSE'].metric_value}`);
    assert.equal(pred3['ENG.GRAM.VERB_TENSE'].mastery_level_code, 'ADVANCED');

    // 1e. Markov order sensitivity: [1, 1, 0] !== [0, 1, 1]
    const st110 = bkt.rebuildStateFromHistory({ interactions: [mkInt(1, 1), mkInt(2, 1), mkInt(3, 0)], modelVersion: mvBkt });
    const st011 = bkt.rebuildStateFromHistory({ interactions: [mkInt(1, 0), mkInt(2, 1), mkInt(3, 1)], modelVersion: mvBkt });
    const p110 = bkt.predict({ state: st110.state, profileVersion, modelVersion: mvBkt })['ENG.GRAM.VERB_TENSE'].metric_value;
    const p011 = bkt.predict({ state: st011.state, profileVersion, modelVersion: mvBkt })['ENG.GRAM.VERB_TENSE'].metric_value;
    assert.ok(p011 > p110, `Expected recency [0,1,1]=${p011} > [1,1,0]=${p110}`);

    // 1f. Real 0% score vs unassessed: EvidenceProvider on [0, 0, 0] -> metric_value === 0 (CONFIDENT NOT_MASTERED), NOT null!
    const evZero = ev.rebuildStateFromHistory({ interactions: [mkInt(1, 0), mkInt(2, 0), mkInt(3, 0)], modelVersion: { id: 'mv_ev' } });
    const predEvZero = ev.predict({ state: evZero.state, profileVersion })['ENG.GRAM.VERB_TENSE'];
    assert.equal(predEvZero.metric_value, 0);
    assert.equal(predEvZero.prediction_status, 'CONFIDENT');
    assert.equal(predEvZero.mastery_level_code, 'NOT_MASTERED');

    // 1g. EvidenceProvider supports partial SCORE without binarizing, BKT strictly skips SCORE & SKIPPED & UNGRADED
    const mixedInts = [
      mkInt(1, 1, { evidence_type: 'BINARY', earned_points: 1, max_points: 1 }),
      mkInt(2, null, { evidence_type: 'SCORE', is_correct: 0, earned_points: 7, max_points: 10 }),
      mkInt(3, null, { policy_eligibility: 'EXCLUDED_SKIPPED', grading_status: 'GRADED', response_status: 'SKIPPED' }),
      mkInt(4, null, { policy_eligibility: 'EXCLUDED_UNGRADED', grading_status: 'UNGRADED' }),
    ];
    const bktMixed = bkt.rebuildStateFromHistory({ interactions: mixedInts, modelVersion: mvBkt });
    assert.equal(bktMixed.eligible_count, 1, 'BKT must consume only the 1 BINARY ELIGIBLE interaction');
    const evMixed = ev.rebuildStateFromHistory({ interactions: mixedInts, modelVersion: { id: 'mv_ev' } });
    assert.equal(evMixed.eligible_count, 2, 'EvidenceProvider consumes both BINARY and SCORE');
    const predEvMixed = ev.predict({ state: evMixed.state, profileVersion })['ENG.GRAM.VERB_TENSE'];
    assert.equal(predEvMixed.metric_value, Math.round((8 / 11) * 10000) / 10000);

    // 1h. Recalibrated DEFAULT_BKT_PARAMS prevents ceiling lock-in at 99.9% & wrong-net-increase paradox
    const mvDefault = { id: 'mmv_unit_recalibrated', is_calibrated: false };
    const st6Right = bkt.rebuildStateFromHistory({
      interactions: [mkInt(1, 1), mkInt(2, 1), mkInt(3, 1), mkInt(4, 1), mkInt(5, 1), mkInt(6, 1)],
      modelVersion: mvDefault,
    });
    const st6Right1Wrong = bkt.rebuildStateFromHistory({
      interactions: [mkInt(1, 1), mkInt(2, 1), mkInt(3, 1), mkInt(4, 1), mkInt(5, 1), mkInt(6, 1), mkInt(7, 0)],
      modelVersion: mvDefault,
    });
    const pAt6 = bkt.predict({ state: st6Right.state, profileVersion, modelVersion: mvDefault })['ENG.GRAM.VERB_TENSE'].metric_value;
    const pAfterWrong = bkt.predict({ state: st6Right1Wrong.state, profileVersion, modelVersion: mvDefault })['ENG.GRAM.VERB_TENSE'].metric_value;
    assert.ok(pAt6 > 0.9 && pAt6 <= 0.96, `Recalibrated ceiling should sit <=0.96, got ${pAt6}`);
    assert.ok(pAt6 - pAfterWrong > 0.15, `Wrong answer from ceiling must drop >15% (got ${pAt6} -> ${pAfterWrong})`);

    // [1, 1] -> add [0, 1] (50% in session) must NOT exceed prior mastery
    const stBefore2 = bkt.rebuildStateFromHistory({ interactions: [mkInt(1, 1), mkInt(2, 1)], modelVersion: mvDefault });
    const stAfterWrongRight = bkt.rebuildStateFromHistory({
      interactions: [mkInt(1, 1), mkInt(2, 1), mkInt(3, 0), mkInt(4, 1)],
      modelVersion: mvDefault,
    });
    const pBefore2 = bkt.predict({ state: stBefore2.state, profileVersion, modelVersion: mvDefault })['ENG.GRAM.VERB_TENSE'].metric_value;
    const pAfterWR = bkt.predict({ state: stAfterWrongRight.state, profileVersion, modelVersion: mvDefault })['ENG.GRAM.VERB_TENSE'].metric_value;
    assert.ok(pAfterWR <= pBefore2, `Expected 1/2 session NOT to inflate mastery (${pBefore2} -> ${pAfterWR})`);

    // Default aggregation rule without explicit rule defaults to KC_EQUAL_MEAN
    const eqDefault = aggregateKcRecords([
      { metric_type: 'MASTERY_PROBABILITY', metric_value: 0.9, prediction_status: 'CONFIDENT', eligible_evidence_count: 10 },
      { metric_type: 'MASTERY_PROBABILITY', metric_value: 0.3, prediction_status: 'PRELIMINARY', eligible_evidence_count: 1 },
    ]);
    assert.equal(eqDefault.metric_value, 0.6);
  });

  // =========================================================================
  // 2. Model Registry License Gate, ModelRouter Fallback & State Isolation
  // =========================================================================
  await t('ROUTER_FALLBACK_LICENSE', 'License gate blocks non-commercial prod, DKT unavailable triggers fallback to BKT, zero state sharing', async () => {
    // 2a. Degenerate BKT params rejected at API boundary
    expectStatus(await api('POST', '/learning-intelligence/models', ADMIN, {
      profile_id: 'mpr_toeic_lr',
      provider_code: 'BKT',
      model_code: `BAD_BKT_${RUN_TAG}`,
      name: 'Invalid BKT',
      parameters: { p_init: 0.25, p_learn: 0.15, p_guess: 0.55, p_slip: 0.5 },
    }), 422, 'BKT_INVALID_PARAMETERS');

    // 2b. RESEARCH_NON_COMMERCIAL (EdNet) blocked from allow_production = true
    expectStatus(await api('POST', '/learning-intelligence/models', ADMIN, {
      profile_id: 'mpr_toeic_lr',
      provider_code: 'DKT',
      model_code: `EDNET_DKT_${RUN_TAG}`,
      name: 'EdNet Research DKT',
      license_scope: 'RESEARCH_NON_COMMERCIAL',
      approval_status: 'APPROVED',
      allow_production: true,
      artifact_uri: 'research://ednet-dkt-test.pt',
    }), 422, 'LICENSE_BLOCKS_PRODUCTION');

    // Allowed in RESEARCH mode with allow_production = false
    const resDkt = expectStatus(await api('POST', '/learning-intelligence/models', ADMIN, {
      profile_id: 'mpr_toeic_lr',
      provider_code: 'DKT',
      model_code: `EDNET_RES_${RUN_TAG}`,
      name: 'EdNet Research Shadow DKT',
      license_scope: 'RESEARCH_NON_COMMERCIAL',
      approval_status: 'RESEARCH',
      allow_production: false,
      artifact_uri: 'research://ednet-dkt-shadow.pt',
    }), 201);
    cleanup.modelIds.push(resDkt.id);

    // 2c. Approved COMMERCIAL DKT model still triggers fallback to BKT when AI Service offline
    const commDkt = expectStatus(await api('POST', '/learning-intelligence/models', ADMIN, {
      profile_id: 'mpr_toeic_lr',
      provider_code: 'DKT',
      model_code: `COMM_DKT_${RUN_TAG}`,
      name: 'DKT Bridge Test',
      license_scope: 'COMMERCIAL_APPROVED',
      approval_status: 'APPROVED',
      allow_production: true,
      artifact_uri: 'models://toeic-dkt-v1.pt',
    }), 201);
    cleanup.modelIds.push(commDkt.id);

    const preview = expectStatus(await api('POST', '/learning-intelligence/models/route-preview', ADMIN, {
      profile_id: 'mpr_toeic_lr',
      preferred_provider_code: 'DKT',
    }), 200);
    assert.equal(preview.compatible_model_found, true);
    assert.equal(preview.selected.provider_code, 'BKT');
    assert.equal(preview.fallback_used, true);
    assert.ok(preview.routing_trace.some((r) => r.provider_code === 'DKT' && !r.accepted));
  });

  // =========================================================================
  // 3. Multi-Axis Aggregation Without Null-as-Zero Bias & Cross-Metric Guard
  // =========================================================================
  await t('AGGREGATION_NO_ZERO_BIAS', 'Excludes NO_EVIDENCE from denominators, supports weighted aggregation, and blocks cross-metric merge', async () => {
    const agg = aggregateKcRecords([
      { metric_type: 'MASTERY_PROBABILITY', metric_value: 0.9, prediction_status: 'CONFIDENT', eligible_evidence_count: 5, correct_evidence_count: 5 },
      { metric_type: 'MASTERY_PROBABILITY', metric_value: 0.3, prediction_status: 'PRELIMINARY', eligible_evidence_count: 1, correct_evidence_count: 0 },
      { metric_type: 'MASTERY_PROBABILITY', metric_value: null, prediction_status: 'NO_EVIDENCE', eligible_evidence_count: 0, correct_evidence_count: 0 },
      { metric_type: 'MASTERY_PROBABILITY', metric_value: null, prediction_status: 'NO_EVIDENCE', eligible_evidence_count: 0, correct_evidence_count: 0 },
    ], { rule: 'EVIDENCE_WEIGHTED_MEAN' });

    // Only 2 assessed KCs out of 4; weighted mean = (5*0.9 + 1*0.3)/6 = 0.8 (NOT (0.9+0.3)/4 = 0.3!)
    assert.equal(agg.assessed_kcs, 2);
    assert.equal(agg.total_kcs, 4);
    assert.equal(agg.coverage_pct, 50);
    assert.equal(agg.metric_value, 0.8);
    assert.equal(agg.mastery_level_code, 'PROFICIENT');

    // Cross-metric merge forbidden
    assert.throws(
      () =>
        aggregateKcRecords([
          { metric_type: 'MASTERY_PROBABILITY', metric_value: 0.8, prediction_status: 'CONFIDENT', eligible_evidence_count: 3 },
          { metric_type: 'OBSERVED_SCORE', metric_value: 0.7, prediction_status: 'CONFIDENT', eligible_evidence_count: 3 },
        ]),
      (e) => e.status === 422 && e.code === 'CROSS_METRIC_MERGE_FORBIDDEN'
    );
  });

  // =========================================================================
  // 4. End-to-End 4 Sources + QUESTION_GROUP + Replay on Backfill/Regrade/Appeal + Deferred Outbox
  // =========================================================================
  const engCourseA = await setupCourseFixture('ENGA', { title: 'TOEIC 450+ Nền tảng', subject: 'ENGLISH' });
  const engCourseB = await setupCourseFixture('ENGB', { title: 'TOEIC 650+ Tăng tốc', subject: 'ENGLISH' });
  const commCourseC = await setupCourseFixture('COMMC', { title: 'Tiếng Anh Giao tiếp (Profile riêng)', subject: 'ENGLISH' });

  // Enable TOEIC_LR on Course A and Course B
  for (const fx of [engCourseA, engCourseB]) {
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', STAFF, {
      scope_type: 'COURSE',
      scope_id: fx.course.id,
      li_enabled: true,
      inheritance_mode: 'CUSTOM',
      profile_id: 'mpr_toeic_lr',
      evidence_sources: ['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT'],
      enable_student_view: true,
    }), 200);
  }

  const taxDetail = expectStatus(await api('GET', '/learning-intelligence/taxonomies/ktx_eng_v1', ADMIN), 200);
  const kcTense = taxDetail.components.find((c) => c.stable_key === 'ENG.GRAM.VERB_TENSE');
  const kcDetailRead = taxDetail.components.find((c) => c.stable_key === 'ENG.READ.DETAIL');
  const kcInferRead = taxDetail.components.find((c) => c.stable_key === 'ENG.READ.INFERENCE');
  const kcVocabCtx = taxDetail.components.find((c) => c.stable_key === 'ENG.VOCAB.CONTEXT');

  let clsAId = '';
  let clsBId = '';
  let clsCId = '';

  await t('END_TO_END_REPLAY_OUTBOX', 'E2E 4 sources, QUESTION_GROUP children, SKIPPED/UNGRADED ignore, Backfill+Regrade+Appeal replay & deferred Outbox', async () => {
    const qTense1 = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: engCourseA.course.id,
      lesson_id: engCourseA.lesson.id,
      question_type: 'SINGLE_CHOICE',
      prompt: 'By next month, the team ___ the deployment.',
      options: [{ id: 'a', text: 'will have completed', is_correct: true }, { id: 'b', text: 'complete', is_correct: false }],
      points: 1,
    }), 201);
    expectStatus(await api('PUT', `/banks/questions/${qTense1.id}/knowledge-mapping`, GV, {
      primary_kc_id: kcTense.id,
      dimensions: { exam_part: 'PART_5' },
    }), 200);

    const qGroup = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: engCourseA.course.id,
      lesson_id: engCourseA.lesson.id,
      question_type: 'QUESTION_GROUP',
      prompt: 'Đọc thông báo nội bộ sau và trả lời 3 câu hỏi:',
      child_questions: [
        { id: 'c1', question_type: 'SINGLE_CHOICE', prompt: 'Detail 1?', options: [{ id: 'a', text: 'A', is_correct: true }, { id: 'b', text: 'B', is_correct: false }], points: 1 },
        { id: 'c2', question_type: 'SINGLE_CHOICE', prompt: 'Detail 2?', options: [{ id: 'a', text: 'A', is_correct: true }, { id: 'b', text: 'B', is_correct: false }], points: 1 },
        { id: 'c3', question_type: 'SINGLE_CHOICE', prompt: 'Infer 3?', options: [{ id: 'a', text: 'A', is_correct: true }, { id: 'b', text: 'B', is_correct: false }], points: 1 },
      ],
    }), 201);
    expectStatus(await api('PUT', `/banks/questions/${qGroup.id}/knowledge-mapping`, GV, {
      children: {
        c1: { primary_kc_id: kcDetailRead.id, dimensions: { exam_part: 'PART_7' } },
        c2: { primary_kc_id: kcDetailRead.id, dimensions: { exam_part: 'PART_7' } },
        c3: { primary_kc_id: kcInferRead.id, dimensions: { exam_part: 'PART_7' } },
      },
    }), 200);

    const qSkipped = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: engCourseA.course.id,
      lesson_id: engCourseA.lesson.id,
      question_type: 'SINGLE_CHOICE',
      prompt: 'The revised policy ___ immediate approval.',
      options: [{ id: 'a', text: 'requires', is_correct: true }, { id: 'b', text: 'require', is_correct: false }],
      points: 1,
    }), 201);
    expectStatus(await api('PUT', `/banks/questions/${qSkipped.id}/knowledge-mapping`, GV, {
      primary_kc_id: kcVocabCtx.id,
      dimensions: { exam_part: 'PART_5' },
    }), 200);

    const qEssayUnmapped = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: engCourseA.course.id,
      lesson_id: engCourseA.lesson.id,
      question_type: 'SHORT_ANSWER',
      prompt: 'Viết 1 câu sử dụng thì tương lai hoàn thành.',
      answer_key: { manual_review: true },
      points: 2,
    }), 201);

    // Setup Lesson Video + Quiz Block + Publish
    expectStatus(await api('PUT', `/lessons/${engCourseA.lesson.id}/content`, GV, {
      base_revision: 1,
      blocks: [
        { id: 'v1', block_type: 'video', content: { source_type: 'YOUTUBE', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration_seconds: 120 } },
        {
          id: 'qb1',
          block_type: 'quiz',
          content: {
            title: 'Quiz 1',
            max_attempts: 2,
            questions: [
              { id: 'qz1', question_id: qTense1.id, question_type: 'SINGLE_CHOICE', prompt: qTense1.prompt, options: [{ id: 'a', text: 'will have completed', is_correct: true }, { id: 'b', text: 'complete', is_correct: false }], points: 1 },
            ],
          },
        },
      ],
    }), 200);
    expectStatus(await api('PUT', `/lessons/${engCourseA.lesson.id}/video-markers`, GV, {
      markers: [{ id: 'mk1', block_id: 'v1', timestamp_sec: 10, behavior: 'PAUSE_AND_ASK', max_attempts: 1, question_id: qTense1.id }],
    }), 200);
    expectStatus(await api('POST', `/lessons/${engCourseA.lesson.id}/publish`, GV, {}), 200);

    clsAId = await createPackagedCohortClass('ENGA', engCourseA);
    expectStatus(await api('POST', `/classes/${clsAId}/students`, ADMIN, { students: [st1Id, st2Id] }), 200);

    // Source 1: Video Marker (1st correct on kcTense)
    expectStatus(await api('POST', `/learn/classes/${clsAId}/lessons/${engCourseA.lesson.id}/video-markers/mk1/submit`, ST1, {
      idempotency_key: `p2_vm_${RUN_TAG}`,
      response: { option_id: 'a' },
    }), 200);

    // Source 2: Quiz Block (2nd correct on kcTense)
    expectStatus(await api('POST', `/learn/classes/${clsAId}/lessons/${engCourseA.lesson.id}/quizzes/qb1/submit`, ST1, {
      idempotency_key: `p2_qb_${RUN_TAG}`,
      responses: { qz1: { option_id: 'a' } },
    }), 200);

    // Source 3: Assignment (3rd correct on kcTense -> CONFIDENT!)
    const asg = expectStatus(await api('POST', `/classes/${clsAId}/assignments`, GV, {
      title: 'Bài tập Ngữ pháp 1',
      submission_type: 'ONLINE_DIRECT',
      max_score: 1,
      status: 'PUBLISHED',
      open_at: '2020-01-01T00:00:00.000Z',
      attachments: [{ kind: 'BANK_QUESTION', bank_question_id: qTense1.id, points: 1 }],
    }), 201);
    expectStatus(await api('POST', `/learn/assignments/${asg.id}/submit`, ST1, {
      answers: { [qTense1.id]: { option_id: 'a' } },
    }), 200);

    // Check ST1 Mastery NOW (before Exam): ENG.GRAM.VERB_TENSE should have 3/3 -> CONFIDENT PROFICIENT (recalibrated MCQ4)!
    const mBeforeExam = expectStatus(await api('GET', `/learn/classes/${clsAId}/mastery-summary`, ST1), 200);
    assert.equal(mBeforeExam.model.provider_code, 'BKT');
    assert.equal(mBeforeExam.model.is_calibrated, false);
    const tenseRow1 = mBeforeExam.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    assert.equal(tenseRow1.eligible_evidence_count, 3);
    assert.equal(tenseRow1.correct_evidence_count, 3);
    assert.equal(tenseRow1.prediction_status, 'CONFIDENT');
    assert.equal(tenseRow1.mastery_level_code, 'PROFICIENT');

    // Source 4: Exam (qGroup: c1=1, c2=1, c3=0 | qSkipped omitted -> SKIPPED | qEssayUnmapped -> UNGRADED/UNMAPPED)
    const exam = expectStatus(await api('POST', `/classes/${clsAId}/exams`, GV, {
      title: 'Kiểm tra Tổng hợp Phase 2',
      question_bank_ids: [qGroup.id, qSkipped.id, qEssayUnmapped.id],
      max_attempts: 1,
      shuffle_questions: false,
      status: 'PUBLISHED',
    }), 201);
    const startEx = expectStatus(await api('POST', `/learn/exams/${exam.id}/start`, ST1, {}), 201);
    const eqGroup = startEx.attempt.questions.find((q) => q.question_type === 'QUESTION_GROUP');
    const eqEssay = startEx.attempt.questions.find((q) => q.question_type === 'SHORT_ANSWER');

    expectStatus(await api('POST', `/learn/exam-attempts/${startEx.attempt.id}/submit`, ST1, {
      answers: {
        [eqGroup.id]: { children: { c1: { option_id: 'a' }, c2: { option_id: 'a' }, c3: { option_id: 'b' } } },
        [eqEssay.id]: { text: 'By 2030 I will have graduated.' },
      },
    }), 200);

    const mAfterExam = expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/students/${st1Id}/mastery`, GV), 200);
    const detRow = mAfterExam.knowledge_items.find((k) => k.kc_stable_key === 'ENG.READ.DETAIL');
    const infRow = mAfterExam.knowledge_items.find((k) => k.kc_stable_key === 'ENG.READ.INFERENCE');
    const vocRow = mAfterExam.knowledge_items.find((k) => k.kc_stable_key === 'ENG.VOCAB.CONTEXT');
    assert.equal(detRow.eligible_evidence_count, 2);
    assert.equal(detRow.prediction_status, 'PRELIMINARY');
    assert.equal(infRow.eligible_evidence_count, 1);
    assert.equal(infRow.correct_evidence_count, 0);
    assert.equal(vocRow.eligible_evidence_count, 0, 'SKIPPED exam item must NOT enter BKT');
    assert.equal(vocRow.metric_value, null, 'SKIPPED KC must remain metric_value = null');
    // Unmapped/ungraded essay did not touch ENG.GRAM.VERB_TENSE (still 3)
    assert.equal(mAfterExam.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE').eligible_evidence_count, 3);

    // Map qEssayUnmapped -> Backfill -> Manual Grade 2/2 -> Grade Appeal 0.5/2 (incorrect)!
    expectStatus(await api('PUT', `/banks/questions/${qEssayUnmapped.id}/knowledge-mapping`, GV, {
      primary_kc_id: kcTense.id,
      dimensions: { exam_part: 'PART_6' },
    }), 200);
    expectStatus(await api('POST', `/courses/${engCourseA.course.id}/learning-intelligence/backfill-unmapped`, STAFF, {}), 200);
    // Backfill of UNGRADED item MUST remain UNGRADED (count still 3)
    const mAfterBackfill = expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/students/${st1Id}/mastery`, GV), 200);
    assert.equal(mAfterBackfill.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE').eligible_evidence_count, 3);

    // Manual grade essay = 2/2 (correct) -> count becomes 4
    expectStatus(await api('POST', `/exam-attempts/${startEx.attempt.id}/grade`, GV, {
      item_scores: { [eqEssay.id]: { earned_points: 2 } },
    }), 200);
    const mAfterGrade = expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/students/${st1Id}/mastery`, GV), 200);
    const tenseAfterGrade = mAfterGrade.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    assert.equal(tenseAfterGrade.eligible_evidence_count, 4);
    assert.equal(tenseAfterGrade.correct_evidence_count, 4);

    // Grade Appeal reduces essay to 0.5/2 (is_correct = 0) -> Replay MUST replace revision 3 with revision 4 (count STILL 4, NOT 5!)
    const appeal = expectStatus(await api('POST', '/learn/appeals', ST1, {
      subject_class_id: clsAId,
      target_type: 'EXAM',
      target_id: exam.id,
      submission_or_attempt_id: startEx.attempt.id,
      requested_score: 2,
      reason: 'Kiểm tra lại điểm viết',
    }), 201);
    expectStatus(await api('POST', `/appeals/${appeal.id}/review`, GV, {
      decision: 'APPROVED',
      item_grades: { [eqEssay.id]: { earned_points: 0.5 } },
      final_score: 2.5,
      resolution_note: 'Giảm xuống 0.5',
    }), 200);

    const mAfterAppeal = expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/students/${st1Id}/mastery`, GV), 200);
    const tenseAfterAppeal = mAfterAppeal.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    assert.equal(tenseAfterAppeal.eligible_evidence_count, 4, 'Replay must keep net evidence = 4, not double-count revised attempt');
    assert.equal(tenseAfterAppeal.correct_evidence_count, 3, 'Revised attempt must flip 4th evidence from correct to incorrect');

    // Compare against fresh EvidenceProvider on ?provider=EVIDENCE
    const mEvidence = expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/students/${st1Id}/mastery?provider=EVIDENCE`, GV), 200);
    assert.equal(mEvidence.model.provider_code, 'EVIDENCE');
    const evTense = mEvidence.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    // Points: 1 + 1 + 1 + 0.5 out of 1 + 1 + 1 + 2 = 3.5 / 5 = 0.70!
    assert.equal(evTense.metric_value, 0.7);
    assert.equal(evTense.mastery_level_code, 'BASIC');

    // Verify dynamic dimension stats (PART_5, PART_6, PART_7) without mixing metrics
    const part6 = mEvidence.by_dimension.exam_part.items.find((x) => x.code === 'PART_6');
    assert.equal(part6.observed_score.eligible_evidence_count, 1);
    assert.equal(part6.observed_score.metric_value, 0.25);

    // Deferred Outbox FIFO + Retry -> DeadLetter -> Manual Retry -> Complete check
    process.env.LMSPLUS_LI_DEFER_OUTBOX = '1';
    try {
      const qDefer = expectStatus(await api('POST', '/banks/questions', GV, {
        course_id: engCourseA.course.id,
        lesson_id: engCourseA.lesson.id,
        question_type: 'SINGLE_CHOICE',
        prompt: 'Deferred test question?',
        options: [{ id: 'a', text: 'Right', is_correct: true }, { id: 'b', text: 'Wrong', is_correct: false }],
        points: 1,
      }), 201);
      expectStatus(await api('PUT', `/banks/questions/${qDefer.id}/knowledge-mapping`, GV, { primary_kc_id: kcTense.id }), 200);
      const asg2 = expectStatus(await api('POST', `/classes/${clsAId}/assignments`, GV, {
        title: 'Bài tập Hàng đợi Deferred',
        submission_type: 'ONLINE_DIRECT',
        max_score: 1,
        status: 'PUBLISHED',
        open_at: '2020-01-01T00:00:00.000Z',
        attachments: [{ kind: 'BANK_QUESTION', bank_question_id: qDefer.id, points: 1 }],
      }), 201);
      expectStatus(await api('POST', `/learn/assignments/${asg2.id}/submit`, ST1, {
        answers: { [qDefer.id]: { option_id: 'a' } },
      }), 200);

      const pendingRow = await db.prepare(
        `SELECT * FROM mastery_processing_jobs WHERE student_id = ? AND profile_id = 'mpr_toeic_lr' AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1`
      ).get(st1Id);
      assert.ok(pendingRow, 'With LMSPLUS_LI_DEFER_OUTBOX=1, outbox job stays PENDING');

      const seqKey = pendingRow.sequence_key;
      const scopeObj = { deploymentKey, tenantKey: 'default' };
      // Simulate failure up to max_attempts -> DEAD_LETTER
      for (let k = 0; k < 5; k += 1) {
        await db.prepare('UPDATE mastery_processing_jobs SET next_run_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', pendingRow.id);
        await leaseAndProcessOutboxJobs(db, scopeObj, { sequenceKey: seqKey, simulateFailureIds: [pendingRow.id] });
      }
      const deadRow = await db.prepare('SELECT status FROM mastery_processing_jobs WHERE id = ?').get(pendingRow.id);
      assert.equal(deadRow.status, 'DEAD_LETTER');

      // Retry & Process cleanly -> updates ST1 count from 4 -> 5!
      expectStatus(await api('POST', `/learning-intelligence/jobs/${pendingRow.id}/retry`, ADMIN, {}), 200);
      await leaseAndProcessOutboxJobs(db, scopeObj, { sequenceKey: seqKey });
      const doneRow = await db.prepare('SELECT status FROM mastery_processing_jobs WHERE id = ?').get(pendingRow.id);
      assert.equal(doneRow.status, 'COMPLETED');

      const mFinal = expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/students/${st1Id}/mastery`, GV), 200);
      assert.equal(mFinal.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE').eligible_evidence_count, 5);
    } finally {
      delete process.env.LMSPLUS_LI_DEFER_OUTBOX;
    }
  });

  // =========================================================================
  // 5. Longitudinal Continuity, Cross-Profile Isolation, Security & Extensibility
  // =========================================================================
  await t('CONTINUITY_ISOLATION_SECURITY_EXTENSIBILITY', 'Longitudinal continuity, cross-profile isolation, RBAC scope checks & Non-English Programming profile', async () => {
    // 5a. Longitudinal Continuity: ST1 enters Course B (TOEIC 650+) using same TOEIC_LR profile -> carries forward 5 evidences, while class_scoped_evidence = 0!
    expectStatus(await api('PUT', `/lessons/${engCourseB.lesson.id}/content`, GV, {
      base_revision: 1,
      blocks: [{ id: 'txt_b', block_type: 'paragraph', content: { text: 'TOEIC 650+ bài 1' } }],
    }), 200);
    expectStatus(await api('POST', `/lessons/${engCourseB.lesson.id}/publish`, GV, {}), 200);
    clsBId = await createPackagedCohortClass('ENGB', engCourseB);
    expectStatus(await api('POST', `/classes/${clsBId}/students`, ADMIN, { students: [st1Id] }), 200);
    const mCourseB = expectStatus(await api('GET', `/classes/${clsBId}/learning-intelligence/students/${st1Id}/mastery`, GV), 200);
    const bTense = mCourseB.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    assert.equal(bTense.eligible_evidence_count, 5, 'Longitudinal mastery must carry across TOEIC 450+ -> TOEIC 650+');
    assert.equal(bTense.class_scoped_evidence, null, 'Class B must have no local class_scoped_evidence yet');

    // 5b. Cross-Profile Isolation: Create separate profile ENG_COMM on SAME ENG_CORE taxonomy!
    const commProf = expectStatus(await api('POST', '/learning-intelligence/profiles', ADMIN, {
      code: `ENG_COMM_${RUN_TAG}`.slice(0, 24),
      domain_code: 'ENGLISH',
      name: 'Tiếng Anh Giao tiếp (Isolated Profile)',
      taxonomy_id: 'ktx_eng_v1',
      included_kc_stable_keys: ['ENG.GRAM.VERB_TENSE', 'ENG.LIST.MAIN_IDEA'],
    }), 201);
    cleanup.profileIds.push(commProf.id);
    const commDetail = expectStatus(await api('GET', `/learning-intelligence/profiles/${commProf.id}`, ADMIN), 200);
    expectStatus(await api('POST', `/learning-intelligence/profile-versions/${commDetail.versions[0].id}/publish`, ADMIN, {}), 200);
    expectStatus(await api('PUT', `/learning-intelligence/profiles/${commProf.id}/entitlements`, ADMIN, { status: 'GRANTED' }), 200);
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', STAFF, {
      scope_type: 'COURSE',
      scope_id: commCourseC.course.id,
      li_enabled: true,
      inheritance_mode: 'CUSTOM',
      profile_id: commProf.id,
    }), 200);
    expectStatus(await api('PUT', `/lessons/${commCourseC.lesson.id}/content`, GV, {
      base_revision: 1,
      blocks: [{ id: 'txt_c', block_type: 'paragraph', content: { text: 'Giao tiếp bài 1' } }],
    }), 200);
    expectStatus(await api('POST', `/lessons/${commCourseC.lesson.id}/publish`, GV, {}), 200);
    clsCId = await createPackagedCohortClass('COMMC', commCourseC);
    expectStatus(await api('POST', `/classes/${clsCId}/students`, ADMIN, { students: [st1Id] }), 200);

    const mComm = expectStatus(await api('GET', `/classes/${clsCId}/learning-intelligence/students/${st1Id}/mastery`, GV), 200);
    const commTense = mComm.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    assert.equal(commTense.eligible_evidence_count, 0, 'Cross-profile MUST isolate predictions even on shared ENG_CORE taxonomy');
    assert.equal(commTense.metric_value, null);

    // 5c. Class Overview Aggregation & Recompute endpoint
    const clsOverview = expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/mastery`, GV), 200);
    assert.equal(clsOverview.student_count, 2);
    const st1Sum = clsOverview.students.find((s) => s.student_id === st1Id);
    const st2Sum = clsOverview.students.find((s) => s.student_id === st2Id);
    assert.ok(st1Sum.overall.assessed_kcs >= 3);
    assert.equal(st2Sum.overall.assessed_kcs, 0);
    assert.equal(st2Sum.overall.metric_value, null);

    const recomputeRes = expectStatus(await api('POST', `/classes/${clsAId}/learning-intelligence/recompute`, GV, { student_id: st1Id }), 200);
    assert.equal(recomputeRes.recomputed_students, 1);

    // 5d. Security & RBAC checks
    // Student 1 cannot view Student 2
    expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/students/${st2Id}/mastery`, ST1), 403);
    // Unassigned instructor cannot view Class A mastery
    expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/mastery`, GV_OTHER), 403);
    expectStatus(await api('GET', `/classes/${clsAId}/learning-intelligence/students/${st1Id}/mastery`, GV_OTHER), 403);
    // Spoofed tenant_key rejected 403
    expectStatus(await api('GET', `/learn/classes/${clsAId}/mastery-summary?tenant_key=other`, ST1), 403);

    // Turning off student_visibility_enabled blocks ST1 student portal mastery summary (403)
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', STAFF, {
      scope_type: 'CLASS',
      scope_id: clsAId,
      li_enabled: true,
      inheritance_mode: 'CUSTOM',
      profile_id: 'mpr_toeic_lr',
      enable_student_view: false,
    }), 200);
    await api('POST', `/classes/${clsAId}/learning-intelligence/pin-snapshot`, STAFF, { reason: 'DISABLE_STUDENT_VIEW' });
    expectStatus(await api('GET', `/learn/classes/${clsAId}/mastery-summary`, ST1), 403, 'STUDENT_VIEW_DISABLED');

    // 5e. Non-English Extensibility: Programming Fundamentals (auto-seeded BKT+EVIDENCE on publish + quiz mastery update + eval_mode dimension)
    const progTax = expectStatus(await api('POST', '/learning-intelligence/taxonomies', ADMIN, {
      code: `PG_T2_${RUN_TAG}`.slice(0, 24),
      domain_code: 'PROGRAMMING',
      name: 'Nền tảng Lập trình Phase 2',
    }), 201);
    cleanup.taxonomyIds.push(progTax.id);
    for (const [c, n] of [['VARS', 'Biến'], ['TYPES', 'Kiểu dữ liệu'], ['CONDS', 'Câu lệnh điều kiện'], ['LOOPS', 'Vòng lặp']]) {
      await api('POST', `/learning-intelligence/taxonomies/${progTax.id}/components`, ADMIN, { code: c, name: n, kc_type: 'SKILL' });
    }
    expectStatus(await api('POST', `/learning-intelligence/taxonomies/${progTax.id}/publish`, ADMIN, {}), 200);
    const progTaxDet = expectStatus(await api('GET', `/learning-intelligence/taxonomies/${progTax.id}`, ADMIN), 200);
    const kcLoop = progTaxDet.components.find((c) => c.code === 'LOOPS');

    const progProf = expectStatus(await api('POST', '/learning-intelligence/profiles', ADMIN, {
      code: `PG_P2_${RUN_TAG}`.slice(0, 24),
      domain_code: 'PROGRAMMING',
      name: 'Lập trình Căn bản (Non-English Fixture)',
      taxonomy_id: progTax.id,
      included_kc_stable_keys: progTaxDet.components.map((c) => c.stable_key),
      dimensions_schema: [
        { key: 'eval_mode', label: 'Hình thức đánh giá', values: [{ code: 'THEORY', label: 'Lý thuyết' }, { code: 'CODE_TRACE', label: 'Đọc hiểu code' }] },
      ],
    }), 201);
    cleanup.profileIds.push(progProf.id);
    const progProfDet = expectStatus(await api('GET', `/learning-intelligence/profiles/${progProf.id}`, ADMIN), 200);
    expectStatus(await api('POST', `/learning-intelligence/profile-versions/${progProfDet.versions[0].id}/publish`, ADMIN, {}), 200);
    expectStatus(await api('PUT', `/learning-intelligence/profiles/${progProf.id}/entitlements`, ADMIN, { status: 'GRANTED' }), 200);

    // Confirm auto-provisioned BKT & EVIDENCE models exist for non-English profile!
    const progModels = expectStatus(await api('GET', `/learning-intelligence/models?profile_id=${progProf.id}`, ADMIN), 200);
    assert.ok(progModels.items.some((m) => m.provider_code === 'BKT' && m.allow_production), 'Non-English profile auto-receives BKT model on publish');

    const progCourse = await setupCourseFixture('PRG2', { title: 'Python Cơ bản', subject: 'IT' });
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', STAFF, {
      scope_type: 'COURSE',
      scope_id: progCourse.course.id,
      li_enabled: true,
      inheritance_mode: 'CUSTOM',
      profile_id: progProf.id,
    }), 200);
    const progQ = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: progCourse.course.id,
      lesson_id: progCourse.lesson.id,
      question_type: 'SINGLE_CHOICE',
      prompt: 'Vòng lặp nào duyệt qua iterable trong Python?',
      options: [{ id: 'a', text: 'for', is_correct: true }, { id: 'b', text: 'switch', is_correct: false }],
      points: 1,
    }), 201);
    expectStatus(await api('PUT', `/banks/questions/${progQ.id}/knowledge-mapping`, GV, {
      primary_kc_id: kcLoop.id,
      dimensions: { eval_mode: 'CODE_TRACE' },
    }), 200);
    expectStatus(await api('PUT', `/lessons/${progCourse.lesson.id}/content`, GV, {
      base_revision: 1,
      blocks: [{
        id: 'pq_blk',
        block_type: 'quiz',
        content: { title: 'Quiz Python', questions: [{ id: 'pq1', question_id: progQ.id, question_type: 'SINGLE_CHOICE', prompt: progQ.prompt, options: [{ id: 'a', text: 'for', is_correct: true }, { id: 'b', text: 'switch', is_correct: false }], points: 1 }] },
      }],
    }), 200);
    expectStatus(await api('POST', `/lessons/${progCourse.lesson.id}/publish`, GV, {}), 200);
    const progClsId = await createPackagedCohortClass('PRG2', progCourse);
    expectStatus(await api('POST', `/classes/${progClsId}/students`, ADMIN, { students: [st2Id] }), 200);
    expectStatus(await api('POST', `/learn/classes/${progClsId}/lessons/${progCourse.lesson.id}/quizzes/pq_blk/submit`, ST2, {
      responses: { pq1: { option_id: 'a' } },
    }), 200);

    const progMastery = expectStatus(await api('GET', `/learn/classes/${progClsId}/mastery-summary`, ST2), 200);
    assert.equal(progMastery.model.provider_code, 'BKT');
    const loopItem = progMastery.knowledge_items.find((k) => k.kc_stable_key === kcLoop.stable_key);
    assert.equal(loopItem.eligible_evidence_count, 1);
    assert.equal(loopItem.metric_value, 0.4781);
    assert.equal(progMastery.by_dimension.eval_mode.items.find((x) => x.code === 'CODE_TRACE').observed_score.metric_value, 1);
  });
} finally {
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
    for (const mid of cleanup.modelIds) {
      await db.prepare('DELETE FROM student_mastery_states WHERE model_version_id = ?').run(mid);
      await db.prepare('DELETE FROM student_model_states WHERE model_version_id = ?').run(mid);
      await db.prepare('DELETE FROM mastery_model_versions WHERE id = ?').run(mid);
    }
    for (const uId of cleanup.userIds) {
      await db.prepare('DELETE FROM student_mastery_states WHERE student_id = ?').run(uId);
      await db.prepare('DELETE FROM student_model_states WHERE student_id = ?').run(uId);
    }
    for (const pid of cleanup.profileIds) {
      await db.prepare('DELETE FROM mastery_model_versions WHERE profile_id = ?').run(pid);
      await db.prepare('DELETE FROM mastery_profile_entitlements WHERE profile_id = ?').run(pid);
      await db.prepare('DELETE FROM mastery_profile_versions WHERE profile_id = ?').run(pid);
      await db.prepare('DELETE FROM mastery_profiles WHERE id = ?').run(pid);
    }
    for (const txId of cleanup.taxonomyIds) {
      await db.prepare('DELETE FROM knowledge_relations WHERE taxonomy_id = ?').run(txId);
      await db.prepare('DELETE FROM knowledge_components WHERE taxonomy_id = ?').run(txId);
      await db.prepare('DELETE FROM knowledge_taxonomies WHERE id = ?').run(txId);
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
console.log(` LEARNING INTELLIGENCE PHASE 2 SUMMARY: ${passed} passed, ${failed} failed`);
console.log('======================================================================');
process.exit(failed > 0 ? 1 : 0);
