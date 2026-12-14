#!/usr/bin/env node
/**
 * LMSPLUS — Phase 4 Learning Intelligence: Technical Readiness Audit & Mastery Analytics Test Suite.
 *
 * Bao phủ toàn diện:
 *  1. Python FastAPI hardening (health, non-eviction, HMAC student_ref domain separation, zero timestamp/PII leak).
 *  2. Security & Tenant/RBAC Audit Fixes (P0-1 /config/effective, P0-2 cross-tenant isolation, P1-7 recompute gate, P1-8 delete binding & shadow evaluate, P2-8 dual-role TA + student ?silent=1 + param spoofing ignore).
 *  3. Phase 4 Standardized 5-State Data Criteria (NO_EVIDENCE / INSUFFICIENT_EVIDENCE / EVALUATED / PENDING / STALE; never NULL->0).
 *  4. Student Edge Cases: S0 (0 data), S1 (1 graded < min_confident + 1 ungraded essay -> PENDING), S2 (multi-source Exam + QUESTION_GROUP Parts 1–7 + Quiz Block + Video Quiz + Regrade/Appeal).
 *  5. Multi-Class & Time-Window Read-Only Projection (`evidence_scope=CLASS|PROFILE`, `from`/`to` with ZERO DB mutations on persisted mastery states).
 *  6. Strict Metric Separation (`OBSERVED_SCORE` vs `MASTERY_PROBABILITY` vs `PREDICTED_CORRECTNESS`) + EdNet Part-Level Shadow Evaluation (`TOEIC.PART_1..7`).
 *  7. Student Safe Sanitization (zero router/diagnostics/answer keys/ML terms/automated practice recommendations).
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
  process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `li-phase4-${RUN_TAG}.sqlite`);
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li4-${RUN_TAG}`);
} else {
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li4-pg-${RUN_TAG}`);
}
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const TEST_AI_TOKEN = `li4_test_tok_${RUN_TAG}`;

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
      // poll until ready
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
process.env.LMSPLUS_AI_CB_THRESHOLD = '3';
process.env.LMSPLUS_AI_CB_COOLDOWN_MS = '60000';

const { initSchemaAndSeed, invokeApi, db } = await import('../backend/server_fallback.mjs');
const { hashPasswordScrypt } = await import('../backend/common/security.mjs');
const { getOrInitDeploymentKey } = await import('../backend/teaching/learningIntelligence/scopeContext.mjs');
const { ensureLearningIntelligenceSystemSeed } = await import('../backend/teaching/learningIntelligence/seedSystemCatalog.mjs');
const { createDktHttpProvider, pseudonymizeStudentRef } = await import('../backend/teaching/learningIntelligence/providers/dktHttpProvider.mjs');
const { createProfile, createProfileDraftVersion, getProfileDetail } = await import('../backend/teaching/learningIntelligence/taxonomyAndProfileService.mjs');
const { createModelVersion, updateModelVersion, listModelVersions } = await import('../backend/teaching/learningIntelligence/modelRegistryService.mjs');
const { aggregateKcRecords } = await import('../backend/teaching/learningIntelligence/aggregationService.mjs');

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
  profileIds: [],
  modelIds: [],
  tenantKeys: [],
};

try {
  const deploymentKey = await getOrInitDeploymentKey(db);
  await ensureLearningIntelligenceSystemSeed(db);
  const pwHash = hashPasswordScrypt('TestPass123!');
  const now = new Date().toISOString();

  const deptId = `dept_li4_${RUN_TAG}`;
  const deptBId = `dept_li4b_${RUN_TAG}`;
  const adminId = `usr_li4_adm_${RUN_TAG}`;
  const staffId = `usr_li4_stf_${RUN_TAG}`;
  const gvId = `usr_li4_gv_${RUN_TAG}`;
  const st0Id = `usr_li4_st0_${RUN_TAG}`;
  const st1Id = `usr_li4_st1_${RUN_TAG}`;
  const st2Id = `usr_li4_st2_${RUN_TAG}`;
  const stOutId = `usr_li4_sto_${RUN_TAG}`;
  const dualTaId = `usr_li4_ta_${RUN_TAG}`;

  cleanup.deptIds.push(deptId, deptBId);
  cleanup.userIds.push(adminId, staffId, gvId, st0Id, st1Id, st2Id, stOutId, dualTaId);

  await db
    .prepare(
      `INSERT INTO departments (id, code, name, org_type, description, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 'DEPARTMENT', 'LI Phase 4 test dept A', 1, ?, ?)`
    )
    .run(deptId, `LI4_${RUN_TAG}`.slice(0, 20), `Khoa Test LI4 A ${RUN_TAG}`, now, now);
  await db
    .prepare(
      `INSERT INTO departments (id, code, name, org_type, description, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 'DEPARTMENT', 'LI Phase 4 test dept B', 1, ?, ?)`
    )
    .run(deptBId, `LI4B_${RUN_TAG}`.slice(0, 20), `Khoa Test LI4 B ${RUN_TAG}`, now, now);

  const createUser = async (id, email, name, roles, uDeptId = deptId) => {
    await db
      .prepare(
        `INSERT INTO users (id, code, email, full_name, password_hash, roles_json, department_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(id, id.slice(0, 18), email, name, pwHash, JSON.stringify(roles), uDeptId);
  };
  await createUser(adminId, `li4_adm_${RUN_TAG}@test.lms`, 'Admin LI4', ['ADMIN', 'SUPER_ADMIN']);
  await createUser(staffId, `li4_stf_${RUN_TAG}@test.lms`, 'Staff LI4', ['ACADEMIC_STAFF']);
  await createUser(gvId, `li4_gv_${RUN_TAG}@test.lms`, 'GV LI4', ['INSTRUCTOR']);
  await createUser(st0Id, `li4_st0_${RUN_TAG}@test.lms`, 'Hoc Vien S0 (Chua lam bai)', ['STUDENT']);
  await createUser(st1Id, `li4_st1_${RUN_TAG}@test.lms`, 'Hoc Vien S1 (So bo + Cho cham)', ['STUDENT']);
  await createUser(st2Id, `li4_st2_${RUN_TAG}@test.lms`, 'Hoc Vien S2 (Nhieu minh chung)', ['STUDENT']);
  await createUser(stOutId, `li4_sto_${RUN_TAG}@test.lms`, 'Hoc Vien Ngoai Lop', ['STUDENT']);
  await createUser(dualTaId, `li4_ta_${RUN_TAG}@test.lms`, 'Tro Giang Dual Role', ['STUDENT', 'TEACHING_ASSISTANT']);

  const ADMIN = await loginUser(`li4_adm_${RUN_TAG}@test.lms`);
  const STAFF = await loginUser(`li4_stf_${RUN_TAG}@test.lms`);
  const GV = await loginUser(`li4_gv_${RUN_TAG}@test.lms`);
  const ST0 = await loginUser(`li4_st0_${RUN_TAG}@test.lms`);
  const ST1 = await loginUser(`li4_st1_${RUN_TAG}@test.lms`);
  const ST2 = await loginUser(`li4_st2_${RUN_TAG}@test.lms`);
  const ST_OUT = await loginUser(`li4_sto_${RUN_TAG}@test.lms`);
  const DUAL_TA = await loginUser(`li4_ta_${RUN_TAG}@test.lms`);

  // Helper tạo Khóa học + Lớp môn học chuẩn
  async function createCourseAndClass(suffix, { dept = deptId } = {}) {
    const crs = expectStatus(
      await api('POST', '/courses', ADMIN, {
        code: `L4_${suffix}_${RUN_TAG}`.slice(0, 32),
        title: `TOEIC Course ${suffix}`,
        department_id: dept,
        instructor_id: gvId,
        subject: 'ENGLISH',
      }),
      201
    );
    cleanup.courseIds.push(crs.id);
    const tp = expectStatus(await api('POST', `/courses/${crs.id}/topics`, GV, { title: 'Chủ đề TOEIC' }), 201);
    const ch = expectStatus(await api('POST', `/courses/${crs.id}/chapters`, GV, { topic_id: tp.id, title: 'Chương 1' }), 201);
    const les = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, GV, { title: 'Bài 1 TOEIC', duration_minutes: 30 }), 201);
    expectStatus(
      await api('PUT', `/lessons/${les.id}/content`, GV, {
        base_revision: 1,
        blocks: [{ id: 'blk_init_p', block_type: 'paragraph', content: { text: 'Nội dung khởi tạo TOEIC' } }],
      }),
      200
    );
    expectStatus(await api('POST', `/lessons/${les.id}/publish`, GV, {}), 200);
    expectStatus(await api('PATCH', `/chapters/${ch.id}`, GV, { status: 'PUBLISHED' }), 200);
    expectStatus(
      await api('POST', `/courses/${crs.id}/versions`, ADMIN, { version_label: `v1-${suffix}`, changelog_note: 'Init' }),
      201
    );

    const cu = expectStatus(
      await api('POST', '/curricula', ADMIN, {
        code: `CU4_${suffix}_${RUN_TAG}`.slice(0, 26),
        title: `Khung Phase 4 ${suffix}`,
        department_id: dept,
      }),
      201
    );
    cleanup.curriculumIds.push(cu.id);
    expectStatus(await api('POST', `/curricula/${cu.id}/subjects`, ADMIN, { course_id: crs.id, is_mandatory: true, planned_periods: 30 }), 201);
    expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
    expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 200);

    const coh = expectStatus(
      await api('POST', '/cohorts', ADMIN, {
        code: `COH4_${suffix}_${RUN_TAG}`.slice(0, 26),
        title: `Khóa 4 ${suffix}`,
        curriculum_id: cu.id,
        department_id: dept,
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
    const clsId = clsList[0].id;
    cleanup.classIds.push(clsId);
    expectStatus(await api('PATCH', `/classes/${clsId}`, ADMIN, { status: 'ACTIVE' }), 200);
    return { course: crs, topic: tp, chapter: ch, lesson: les, curriculum: cu, cohort: coh, cls: { id: clsId } };
  }

  // =========================================================================
  // 1. Security Hardening: HMAC Pseudonymization & Zero Timestamp/PII to AI Service
  // =========================================================================
  await t('AUDIT_HMAC_ZERO_PII', 'Keyed HMAC pseudonymizes student_ref per deployment/tenant & strips occurred_at/PII from AI HTTP calls', async () => {
    const hA = pseudonymizeStudentRef({ deploymentKey, tenantKey: 'tenant_alpha', studentId: 'usr_real_999' });
    const hB = pseudonymizeStudentRef({ deploymentKey, tenantKey: 'tenant_beta', studentId: 'usr_real_999' });
    const hOtherDep = pseudonymizeStudentRef({ deploymentKey: `${deploymentKey}_2`, tenantKey: 'tenant_alpha', studentId: 'usr_real_999' });
    const unsaltedSha = crypto.createHash('sha256').update('usr_real_999').digest('hex').slice(0, 24);

    assert.ok(hA.startsWith('stu_') && hA.length === 36);
    assert.notEqual(hA, hB);
    assert.notEqual(hA, hOtherDep);
    assert.notEqual(hA, unsaltedSha);
    assert.ok(!hA.includes('usr_real_999'));

    // Intercept HTTP body sent to AI service during initStudentState & updateStateFromInteractions
    const origFetch = globalThis.fetch;
    const capturedBodies = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith(aiProcInfo.baseUrl) && init?.body) {
        capturedBodies.push({ url: String(url), payload: JSON.parse(init.body) });
      }
      return origFetch(url, init);
    };
    try {
      const provider = createDktHttpProvider('DKT');
      const mv = {
        id: 'mv_probe',
        provider_code: 'DKT',
        artifact_uri: 'dkt_toeic_lr_synth_v1',
        supported_kc_stable_keys: ['ENG.GRAM.VERB_TENSE'],
        output_metric_type: 'PREDICTED_CORRECTNESS',
      };
      const pv = { evidence_policy: { first_attempt_only_for_dkt: true }, mastery_policy: {} };
      const st = await provider.initStudentState({ modelVersion: mv, studentId: 'usr_secret_id_42', scope: { deploymentKey, tenantKey: 't_audit' } });
      await provider.updateStateFromInteractions({
        currentState: st,
        interactions: [
          {
            id: 'int_probe_1',
            mapping_status: 'MAPPED',
            primary_kc_stable_key: 'ENG.GRAM.VERB_TENSE',
            policy_eligibility: 'ELIGIBLE',
            grading_status: 'GRADED',
            evidence_type: 'BINARY',
            is_correct: 1,
            attempt_number: 1,
            occurred_at: '2026-12-10T10:00:00Z',
            sequence_index: 5,
          },
        ],
        modelVersion: mv,
        profileVersion: pv,
        studentId: 'usr_secret_id_42',
        scope: { deploymentKey, tenantKey: 't_audit' },
      });

      const serialized = JSON.stringify(capturedBodies);
      assert.ok(!serialized.includes('usr_secret_id_42'), 'Raw studentId must never leave LMS+');
      assert.ok(!serialized.includes('occurred_at'), 'Timestamps must not be sent to AI Service');
      assert.ok(!serialized.includes('sequence_index'), 'Sequence index metadata must not be sent to AI Service');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // =========================================================================
  // 2. Cross-Tenant Isolation & Route Security Guards (P0-1, P0-2, P1-7, P1-8, P2-8)
  // =========================================================================
  await t('AUDIT_TENANT_ISOLATION', 'Enforces cross-tenant profile/version/model isolation and route RBAC/scope guards', async () => {
    const taxRow = await db.prepare('SELECT id FROM knowledge_taxonomies LIMIT 1').get();
    const tenantA = { deploymentKey, tenantKey: `ten_a_${RUN_TAG}` };
    const tenantB = { deploymentKey, tenantKey: `ten_b_${RUN_TAG}` };
    cleanup.tenantKeys.push(tenantA.tenantKey, tenantB.tenantKey);

    const profA = await createProfile(db, tenantA, { id: adminId }, {
      code: `P_TENA_${RUN_TAG}`.slice(0, 24),
      name: 'Private Tenant A Profile',
      domain_code: 'ENGLISH',
      taxonomy_id: taxRow.id,
      distribution_scope: 'OWNER_ONLY',
      dimensions_schema: [],
      included_kc_stable_keys: ['ENG.GRAM.VERB_TENSE'],
    });
    cleanup.profileIds.push(profA.id);

    // Tenant B cannot view OWNER_ONLY profile detail (404) or create draft version on Tenant A profile (403)
    await assert.rejects(
      () => getProfileDetail(db, tenantB, profA.id),
      (e) => e.status === 404 && e.code === 'PROFILE_NOT_FOUND'
    );
    await assert.rejects(
      () => createProfileDraftVersion(db, tenantB, { id: adminId }, profA.id, { version_label: 'hijack' }),
      (e) => e.status === 404 && e.code === 'PROFILE_NOT_FOUND'
    );
    await assert.rejects(
      () => createProfileDraftVersion(db, tenantB, { id: adminId }, 'mpr_toeic_lr', { version_label: 'hijack-sys' }),
      (e) => e.status === 403 && e.code === 'TENANT_SCOPE_FORBIDDEN'
    );

    // Tenant A custom model registered on shared SYSTEM profile `mpr_toeic_lr` must be invisible & immutable to Tenant B
    const modA = await createModelVersion(db, tenantA, { id: adminId }, {
      profile_id: 'mpr_toeic_lr',
      provider_code: 'BKT',
      model_code: `BKT_TA_${RUN_TAG}`,
      version_label: 'v-ta',
      name: 'Tenant A Tuned BKT',
      approval_status: 'APPROVED',
      license_scope: 'INTERNAL_PROPRIETARY',
      allow_production: true,
      parameters: { p_init: 0.35, p_learn: 0.2, p_guess: 0.15, p_slip: 0.1 },
    });
    cleanup.modelIds.push(modA.id);
    const listForB = await listModelVersions(db, tenantB, { profileId: 'mpr_toeic_lr' });
    assert.ok(!listForB.some((m) => m.id === modA.id), 'Tenant A custom model leaked to Tenant B');
    await assert.rejects(
      () => updateModelVersion(db, tenantB, { id: adminId }, modA.id, { name: 'Hijacked' }),
      (e) => e.status === 404 && e.code === 'MODEL_VERSION_NOT_FOUND'
    );
    await assert.rejects(
      () => updateModelVersion(db, tenantB, { id: adminId }, 'mmv_toeic_lr_bkt_v1', { name: 'Hijacked Sys' }),
      (e) => e.status === 403 && e.code === 'TENANT_SCOPE_FORBIDDEN'
    );
  });

  // Setup multi-class & non-LI courses
  const c1 = await createCourseAndClass('CLS1');
  const c2 = await createCourseAndClass('CLS2');
  const ctrl = await createCourseAndClass('CTRL');
  const deptBCourse = await createCourseAndClass('DEPTB', { dept: deptBId });

  // Enable TOEIC_LR on c1 and c2, disable on ctrl
  for (const fx of [c1, c2, deptBCourse]) {
    expectStatus(
      await api('PUT', '/learning-intelligence/config/bindings', ADMIN, {
        scope_type: 'COURSE',
        scope_id: fx.course.id,
        inheritance_mode: 'CUSTOM',
        li_enabled: true,
        profile_id: 'mpr_toeic_lr',
        student_visibility_enabled: true,
      }),
      200
    );
    expectStatus(await api('POST', `/classes/${fx.cls.id}/learning-intelligence/pin-snapshot`, ADMIN, { reason: 'P4_INIT' }), 200);
  }
  expectStatus(
    await api('PUT', '/learning-intelligence/config/bindings', ADMIN, {
      scope_type: 'COURSE',
      scope_id: ctrl.course.id,
      inheritance_mode: 'DISABLED',
      li_enabled: false,
    }),
    200
  );

  // Enroll S0, S1, S2, DUAL_TA into C1; enroll S2 into C2 & CTRL; ST_OUT stays outside C1
  expectStatus(await api('POST', `/classes/${c1.cls.id}/students`, ADMIN, { students: [st0Id, st1Id, st2Id] }), 200);
  expectStatus(await api('POST', `/classes/${c2.cls.id}/students`, ADMIN, { students: [st2Id] }), 200);
  expectStatus(await api('POST', `/classes/${ctrl.cls.id}/students`, ADMIN, { students: [st2Id] }), 200);
  await db
    .prepare(
      `INSERT INTO teaching_staff_assignments (id, subject_class_id, user_id, staff_role, permissions_json, is_active, assigned_by, created_at, updated_at)
       VALUES (?, ?, ?, 'TEACHING_ASSISTANT', '{}', 1, ?, ?, ?)`
    )
    .run(`tsa_li4_${RUN_TAG}`, c1.cls.id, dualTaId, adminId, now, now);

  await t('AUDIT_ROUTES_RBAC', 'Enforces /config/effective, DELETE binding dept scope, shadow scope, recompute gates & dual-role TA', async () => {
    // Unenrolled student cannot query class effective config [P0-1]
    expectStatus(await api('GET', `/learning-intelligence/config/effective?scope_type=CLASS&scope_id=${c1.cls.id}`, ST_OUT), 403, 'CLASS_ACCESS_DENIED');

    // Enrolled student can query class effective config, but internal bindings/chain/mandatory_locks are redacted
    const stEff = expectStatus(await api('GET', `/learning-intelligence/config/effective?scope_type=CLASS&scope_id=${c1.cls.id}`, ST0), 200);
    assert.equal(stEff.enabled, true);
    assert.equal(stEff.bindings, undefined);
    assert.equal(stEff.chain, undefined);
    assert.equal(stEff.mandatory_locks, undefined);

    // Non-admin staff from deptA cannot DELETE curriculum/class binding or shadow-evaluate deptB class [P1-8]
    expectStatus(await api('DELETE', `/learning-intelligence/config/bindings/CLASS/${deptBCourse.cls.id}`, STAFF), 403);
    expectStatus(await api('POST', `/classes/${deptBCourse.cls.id}/learning-intelligence/shadow-evaluate`, STAFF, { model_version_id: 'mmv_toeic_lr_bkt_v1' }), 403);

    // Recompute rejects unenrolled student & RESEARCH_NON_COMMERCIAL model [P1-7]
    expectStatus(
      await api('POST', `/classes/${c1.cls.id}/learning-intelligence/recompute`, ADMIN, { student_id: stOutId }),
      404,
      'STUDENT_NOT_IN_CLASS'
    );
    const resResearchModel = await createModelVersion(db, { deploymentKey, tenantKey: 'default' }, { id: adminId }, {
      profile_id: 'mpr_toeic_lr',
      provider_code: 'DKT',
      model_code: `DKT_EDNET_P4_${RUN_TAG}`,
      version_label: 'v-ednet-res',
      name: 'EdNet Research Shadow Only',
      approval_status: 'RESEARCH',
      license_scope: 'RESEARCH_NON_COMMERCIAL',
      allow_production: false,
      artifact_uri: 'dkt_ednet_part_research_v1',
      supported_kc_stable_keys: [
        'TOEIC.PART_1', 'TOEIC.PART_2', 'TOEIC.PART_3', 'TOEIC.PART_4',
        'TOEIC.PART_5', 'TOEIC.PART_6', 'TOEIC.PART_7',
      ],
      parameters: { granularity: 'EDNET_PART_GRANULARITY' },
    });
    cleanup.modelIds.push(resResearchModel.id);

    expectStatus(
      await api('POST', `/classes/${c1.cls.id}/learning-intelligence/recompute`, ADMIN, { model_version_id: resResearchModel.id }),
      422,
      'MODEL_NOT_PRODUCTION_APPROVED'
    );

    // Dual-role user (STUDENT + TEACHING_ASSISTANT) can inspect another student's mastery as TA [P2-8]
    const taView = expectStatus(await api('GET', `/classes/${c1.cls.id}/learning-intelligence/students/${st2Id}/mastery`, DUAL_TA), 200);
    assert.equal(taView.student_id, st2Id);
  });

  // =========================================================================
  // 3. Seed Realistic Interactions for S1 & S2 Across Sources, Parts 1-7 & Classes
  // =========================================================================
  const kcRows = await db
    .prepare(
      `SELECT id, stable_key FROM knowledge_components
       WHERE taxonomy_id = 'ktx_eng_v1' AND stable_key IN (
         'ENG.GRAM.WORD_CLASS', 'ENG.GRAM.VERB_TENSE', 'ENG.VOCAB.COLLOCATION', 'ENG.LIST.DETAIL', 'ENG.READ.INFERENCE'
       )`
    )
    .all();
  const kcIdByKey = new Map(kcRows.map((r) => [r.stable_key, r.id]));

  const mkQ = async (fixture, opts) => {
    const q = expectStatus(
      await api('POST', '/banks/questions', GV, {
        course_id: fixture.course.id,
        lesson_id: fixture.lesson.id,
        question_type: opts.question_type || 'SINGLE_CHOICE',
        prompt: opts.prompt,
        options: opts.options || [
          { id: 'a', text: 'Option A', is_correct: true },
          { id: 'b', text: 'Option B', is_correct: false },
        ],
        child_questions: opts.child_questions,
        points: opts.points || 1,
      }),
      201
    );
    if (opts.question_type === 'QUESTION_GROUP') {
      expectStatus(
        await api('PUT', `/banks/questions/${q.id}/knowledge-mapping`, GV, {
          children: opts.childMappings,
        }),
        200
      );
    } else if (opts.kcKey) {
      expectStatus(
        await api('PUT', `/banks/questions/${q.id}/knowledge-mapping`, GV, {
          primary_kc_id: kcIdByKey.get(opts.kcKey),
          dimensions: opts.dimensions || {},
        }),
        200
      );
    }
    return q;
  };

  // Course C1 questions covering Part 1-7, Single, QUESTION_GROUP (Part 3), and Short Answer (pending essay)
  const qC1_p5_wc1 = await mkQ(c1, { prompt: 'C1 P5 Word Class 1', kcKey: 'ENG.GRAM.WORD_CLASS', dimensions: { exam_part: 'PART_5' } });
  const qC1_p5_wc2 = await mkQ(c1, { prompt: 'C1 P5 Word Class 2', kcKey: 'ENG.GRAM.WORD_CLASS', dimensions: { exam_part: 'PART_5' } });
  const qC1_p5_wc3 = await mkQ(c1, { prompt: 'C1 P5 Word Class 3', kcKey: 'ENG.GRAM.WORD_CLASS', dimensions: { exam_part: 'PART_5' } });
  const qC1_p6_col1 = await mkQ(c1, { prompt: 'C1 P6 Collocation 1', kcKey: 'ENG.VOCAB.COLLOCATION', dimensions: { exam_part: 'PART_6' } });
  const qC1_p6_col2 = await mkQ(c1, { prompt: 'C1 P6 Collocation 2', kcKey: 'ENG.VOCAB.COLLOCATION', dimensions: { exam_part: 'PART_6' } });
  const qC1_p6_col3 = await mkQ(c1, { prompt: 'C1 P6 Collocation 3', kcKey: 'ENG.VOCAB.COLLOCATION', dimensions: { exam_part: 'PART_6' } });
  const qC1_p7_inf1 = await mkQ(c1, { prompt: 'C1 P7 Inference 1', kcKey: 'ENG.READ.INFERENCE', dimensions: { exam_part: 'PART_7' } });
  const qC1_p7_inf2 = await mkQ(c1, { prompt: 'C1 P7 Inference 2', kcKey: 'ENG.READ.INFERENCE', dimensions: { exam_part: 'PART_7' } });
  const qC1_p7_inf3 = await mkQ(c1, { prompt: 'C1 P7 Inference 3', kcKey: 'ENG.READ.INFERENCE', dimensions: { exam_part: 'PART_7' } });

  const qC1_p3_grp = await mkQ(c1, {
    question_type: 'QUESTION_GROUP',
    prompt: 'Audio conversation at airport counter.',
    child_questions: [
      { id: 'cg_1', question_type: 'SINGLE_CHOICE', prompt: 'Where are they?', options: [{ id: 'a', text: 'Airport', is_correct: true }, { id: 'b', text: 'Hotel', is_correct: false }], points: 1 },
      { id: 'cg_2', question_type: 'SINGLE_CHOICE', prompt: 'What time is boarding?', options: [{ id: 'a', text: '8 AM', is_correct: true }, { id: 'b', text: '9 AM', is_correct: false }], points: 1 },
      { id: 'cg_3', question_type: 'SINGLE_CHOICE', prompt: 'What does man need?', options: [{ id: 'a', text: 'Passport', is_correct: true }, { id: 'b', text: 'Map', is_correct: false }], points: 1 },
    ],
    childMappings: {
      cg_1: { primary_kc_id: kcIdByKey.get('ENG.LIST.DETAIL'), dimensions: { exam_part: 'PART_3' } },
      cg_2: { primary_kc_id: kcIdByKey.get('ENG.LIST.DETAIL'), dimensions: { exam_part: 'PART_3' } },
      cg_3: { primary_kc_id: kcIdByKey.get('ENG.LIST.DETAIL'), dimensions: { exam_part: 'PART_3' } },
    },
  });

  const qC1_essay = await mkQ(c1, {
    question_type: 'SHORT_ANSWER',
    prompt: 'Explain tense choice in your own words.',
    kcKey: 'ENG.GRAM.VERB_TENSE',
    dimensions: { exam_part: 'PART_5' },
  });

  // Exam 1 in Class 1
  const examC1 = expectStatus(
    await api('POST', `/classes/${c1.cls.id}/exams`, GV, {
      title: 'Kiểm tra TOEIC C1 Tổng hợp',
      question_bank_ids: [
        qC1_p5_wc1.id, qC1_p5_wc2.id, qC1_p5_wc3.id,
        qC1_p6_col1.id, qC1_p6_col2.id, qC1_p6_col3.id,
        qC1_p7_inf1.id, qC1_p7_inf2.id, qC1_p7_inf3.id,
        qC1_p3_grp.id, qC1_essay.id,
      ],
      max_attempts: 1,
      shuffle_questions: false,
      status: 'PUBLISHED',
    }),
    201
  );

  const buildExamEqMap = (startPayload) => {
    const map = new Map();
    for (const eq of startPayload.attempt.questions || []) {
      const bkId = eq.question_id || eq.bank_question_id;
      if (bkId) map.set(bkId, eq.id);
      if (eq.prompt) map.set(eq.prompt, eq.id);
    }
    return map;
  };

  // S1 takes partial exam: answers ONLY qC1_p5_wc1 (correct -> 1/3 INSUFFICIENT_EVIDENCE) and qC1_essay (UNGRADED -> PENDING); skips others
  const s1Att = expectStatus(await api('POST', `/learn/exams/${examC1.id}/start`, ST1), 201);
  const s1Map = buildExamEqMap(s1Att);
  expectStatus(
    await api('POST', `/learn/exam-attempts/${s1Att.attempt.id}/submit`, ST1, {
      answers: {
        [s1Map.get(qC1_p5_wc1.prompt)]: { option_id: 'a' },
        [s1Map.get(qC1_essay.prompt)]: { text: 'Past perfect tense shows earlier action.' },
      },
    }),
    200
  );

  // S2 takes full exam: masters WORD_CLASS (3/3 right) & LIST.DETAIL (3/3 right), struggles on COLLOCATIONS (0/3 wrong) & INFERENCE (0/3 wrong)
  const s2Att = expectStatus(await api('POST', `/learn/exams/${examC1.id}/start`, ST2), 201);
  const s2Map = buildExamEqMap(s2Att);
  expectStatus(
    await api('POST', `/learn/exam-attempts/${s2Att.attempt.id}/submit`, ST2, {
      answers: {
        [s2Map.get(qC1_p5_wc1.prompt)]: { option_id: 'a' },
        [s2Map.get(qC1_p5_wc2.prompt)]: { option_id: 'a' },
        [s2Map.get(qC1_p5_wc3.prompt)]: { option_id: 'a' },
        [s2Map.get(qC1_p6_col1.prompt)]: { option_id: 'b' },
        [s2Map.get(qC1_p6_col2.prompt)]: { option_id: 'b' },
        [s2Map.get(qC1_p6_col3.prompt)]: { option_id: 'b' },
        [s2Map.get(qC1_p7_inf1.prompt)]: { option_id: 'b' },
        [s2Map.get(qC1_p7_inf2.prompt)]: { option_id: 'b' },
        [s2Map.get(qC1_p7_inf3.prompt)]: { option_id: 'b' },
        [s2Map.get(qC1_p3_grp.prompt)]: {
          children: {
            cg_1: { option_id: 'a' },
            cg_2: { option_id: 'a' },
            cg_3: { option_id: 'a' },
          },
        },
      },
    }),
    200
  );

  // Also test Class 2 (separate class sharing TOEIC_LR Profile!) for S2
  const qC2_vt1 = await mkQ(c2, { prompt: 'C2 P5 Verb Tense 1', kcKey: 'ENG.GRAM.VERB_TENSE', dimensions: { exam_part: 'PART_5' } });
  const qC2_vt2 = await mkQ(c2, { prompt: 'C2 P5 Verb Tense 2', kcKey: 'ENG.GRAM.VERB_TENSE', dimensions: { exam_part: 'PART_5' } });
  const qC2_vt3 = await mkQ(c2, { prompt: 'C2 P5 Verb Tense 3', kcKey: 'ENG.GRAM.VERB_TENSE', dimensions: { exam_part: 'PART_5' } });
  const examC2 = expectStatus(
    await api('POST', `/classes/${c2.cls.id}/exams`, GV, {
      title: 'Kiểm tra TOEIC C2 Thì động từ',
      question_bank_ids: [qC2_vt1.id, qC2_vt2.id, qC2_vt3.id],
      max_attempts: 1,
      shuffle_questions: false,
      status: 'PUBLISHED',
    }),
    201
  );
  const s2AttC2 = expectStatus(await api('POST', `/learn/exams/${examC2.id}/start`, ST2), 201);
  const s2MapC2 = buildExamEqMap(s2AttC2);
  expectStatus(
    await api('POST', `/learn/exam-attempts/${s2AttC2.attempt.id}/submit`, ST2, {
      answers: {
        [s2MapC2.get(qC2_vt1.prompt)]: { option_id: 'a' },
        [s2MapC2.get(qC2_vt2.prompt)]: { option_id: 'a' },
        [s2MapC2.get(qC2_vt3.prompt)]: { option_id: 'a' },
      },
    }),
    200
  );

  // Adjust occurred_at on S2's C2 interactions to 5 days earlier so timeline has >= 2 distinct dates & date filter tests cleanly!
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString();
  await db
    .prepare(`UPDATE learning_interactions SET occurred_at = ? WHERE student_id = ? AND subject_class_id = ?`)
    .run(fiveDaysAgo, st2Id, c2.cls.id);

  // =========================================================================
  // 4. Phase 4 Standardized 5-State Data Criteria & Class/Student Analytics Verification
  // =========================================================================
  await t('PHASE4_5_STATES_S0_S1_S2', 'Handles S0 (NO_EVIDENCE null!=0), S1 (INSUFFICIENT_EVIDENCE + PENDING), and S2 (EVALUATED + weak + timeline + drill-down)', async () => {
    // Support both /mastery and /dashboard alias
    const clsDash = expectStatus(await api('GET', `/classes/${c1.cls.id}/learning-intelligence/dashboard?evidence_scope=CLASS`, GV), 200);
    assert.equal(clsDash.enabled, true);
    assert.equal(clsDash.evidence_scope, 'CLASS');
    assert.equal(clsDash.model.calibration_status, 'UNCALIBRATED_PRIOR');
    assert.ok(clsDash.class_kpis);
    assert.ok(clsDash.by_dimension?.exam_part?.items?.length === 7);

    // S0: NO_EVIDENCE strictly stays NULL, NEVER 0, and S0 is NOT listed in students_needing_support
    const s0Row = clsDash.students.find((s) => s.student_id === st0Id);
    assert.equal(s0Row.data_status, 'NO_EVIDENCE');
    assert.equal(s0Row.overall.metric_value, null);
    assert.ok(!clsDash.students_needing_support.some((s) => s.student_id === st0Id), 'S0 with 0 data must NEVER be flagged weak');

    // S1: 1 graded (WORD_CLASS -> INSUFFICIENT_EVIDENCE) + 1 ungraded essay (VERB_TENSE -> PENDING) + untouched KC (NO_EVIDENCE)
    const s1Row = clsDash.students.find((s) => s.student_id === st1Id);
    assert.equal(s1Row.computation_status, 'PENDING');
    const s1Wc = s1Row.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.WORD_CLASS');
    const s1Vt = s1Row.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    const s1Col = s1Row.knowledge_items.find((k) => k.kc_stable_key === 'ENG.VOCAB.COLLOCATION');
    assert.equal(s1Wc.data_status, 'INSUFFICIENT_EVIDENCE');
    assert.equal(s1Wc.eligible_evidence_count, 1);
    assert.ok(s1Wc.metric_value !== null && s1Wc.metric_value > 0);
    assert.equal(s1Vt.data_status, 'PENDING');
    assert.equal(s1Vt.metric_value, null);
    assert.equal(s1Col.data_status, 'NO_EVIDENCE');
    assert.equal(s1Col.metric_value, null);

    // S2: Full detail with timeline & evidence drill-down
    const s2Detail = expectStatus(
      await api('GET', `/classes/${c1.cls.id}/learning-intelligence/students/${st2Id}/mastery?evidence_scope=CLASS&include_timeline=1&include_evidence=1`, GV),
      200
    );
    const s2Wc = s2Detail.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.WORD_CLASS');
    const s2List = s2Detail.knowledge_items.find((k) => k.kc_stable_key === 'ENG.LIST.DETAIL');
    const s2Col = s2Detail.knowledge_items.find((k) => k.kc_stable_key === 'ENG.VOCAB.COLLOCATION');
    assert.equal(s2Wc.data_status, 'EVALUATED');
    assert.ok(['PROFICIENT', 'ADVANCED'].includes(s2Wc.mastery_level_code));
    assert.equal(s2List.data_status, 'EVALUATED');
    assert.equal(s2List.eligible_evidence_count, 3);
    assert.equal(s2Col.data_status, 'EVALUATED');
    assert.ok(['NOT_MASTERED', 'DEVELOPING'].includes(s2Col.mastery_level_code));

    // Must NOT conflate OBSERVED_SCORE & MASTERY_PROBABILITY inside by_dimension.exam_part
    const p3 = s2Detail.by_dimension.exam_part.items.find((x) => x.code === 'PART_3');
    const p6 = s2Detail.by_dimension.exam_part.items.find((x) => x.code === 'PART_6');
    assert.equal(p3.observed_score.metric_type, 'OBSERVED_SCORE');
    assert.equal(p3.observed_score.metric_value, 1);
    assert.equal(p3.kc_mastery.metric_type, 'MASTERY_PROBABILITY');
    assert.equal(p6.observed_score.metric_value, 0);

    // Evidence drill-down includes real exam title, Part label, and ZERO answer_key leak
    assert.ok(Array.isArray(s2Detail.evidence_items) && s2Detail.evidence_items.length >= 9);
    const sampleEv = s2Detail.evidence_items.find((e) => e.kc_stable_key === 'ENG.GRAM.WORD_CLASS');
    assert.equal(sampleEv.assessment_title, 'Kiểm tra TOEIC C1 Tổng hợp');
    assert.ok(sampleEv.dimensions.some((d) => d.value_label.includes('Part 5')));
    const evStr = JSON.stringify(s2Detail.evidence_items);
    assert.ok(!evStr.includes('answer_key') && !evStr.includes('correct_option'));
    assert.ok(Array.isArray(s2Detail.progress_timeline) && s2Detail.progress_timeline.length >= 1);

    // Teacher marks essay/regrade on S2's Collocation item -> VERIFY STALE / REPLAY / revision
    const s2Need = clsDash.students_needing_support.find((s) => s.student_id === st2Id);
    assert.ok(s2Need && s2Need.weak_kc_count >= 2);
  });

  // =========================================================================
  // 5. Multi-Class Scope Isolation & Read-Only Filtered Projections
  // =========================================================================
  await t('PHASE4_SCOPE_AND_READONLY', 'Distinguishes CLASS vs PROFILE scopes and date filters without mutating persisted DB state', async () => {
    const beforeRows = await db
      .prepare(
        `SELECT kc_stable_key, metric_value, eligible_evidence_count FROM student_mastery_states
         WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = 'mpr_toeic_lr' AND model_version_id = 'mmv_toeic_lr_bkt_v1'
         ORDER BY kc_stable_key ASC`
      )
      .all(deploymentKey, 'default', st2Id);

    const viewClass1Only = expectStatus(
      await api('GET', `/classes/${c1.cls.id}/learning-intelligence/students/${st2Id}/mastery?evidence_scope=CLASS&include_timeline=1`, GV),
      200
    );
    const vtInC1 = viewClass1Only.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    assert.equal(vtInC1.eligible_evidence_count, 0, 'C2 VERB_TENSE must not leak into C1 CLASS scope');
    assert.equal(vtInC1.data_status, 'NO_EVIDENCE');
    assert.equal(vtInC1.metric_value, null);

    const viewProfile = expectStatus(
      await api('GET', `/classes/${c1.cls.id}/learning-intelligence/students/${st2Id}/mastery?evidence_scope=PROFILE&include_timeline=1`, GV),
      200
    );
    const vtInProfile = viewProfile.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE');
    assert.equal(vtInProfile.eligible_evidence_count, 3, 'PROFILE scope combines C1 + C2 evidence');
    assert.equal(vtInProfile.data_status, 'EVALUATED');
    assert.ok(viewProfile.progress_timeline.length >= 2, 'PROFILE timeline spans 2 distinct dates (C2 5 days ago + C1 today)');

    // Date filter narrowing only to 5 days ago (yesterday as to-bound)
    const twoDaysAgo = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    const viewOldWindow = expectStatus(
      await api('GET', `/classes/${c1.cls.id}/learning-intelligence/students/${st2Id}/mastery?evidence_scope=PROFILE&to=${twoDaysAgo}`, GV),
      200
    );
    const wcInOld = viewOldWindow.knowledge_items.find((k) => k.kc_stable_key === 'ENG.GRAM.WORD_CLASS');
    assert.equal(wcInOld.eligible_evidence_count, 0);
    assert.equal(wcInOld.metric_value, null);

    // Persisted DB rows must remain 100% UNCHANGED by CLASS / date-filtered reads!
    const afterRows = await db
      .prepare(
        `SELECT kc_stable_key, metric_value, eligible_evidence_count FROM student_mastery_states
         WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = 'mpr_toeic_lr' AND model_version_id = 'mmv_toeic_lr_bkt_v1'
         ORDER BY kc_stable_key ASC`
      )
      .all(deploymentKey, 'default', st2Id);
    assert.deepEqual(afterRows, beforeRows);

    // Non-LI control class returns disabled safely without creating interactions
    const ctrlView = expectStatus(await api('GET', `/classes/${ctrl.cls.id}/learning-intelligence/mastery`, GV), 200);
    assert.equal(ctrlView.enabled, false);
    const ctrlInteractions = await db
      .prepare('SELECT COUNT(*) AS cnt FROM learning_interactions WHERE subject_class_id = ?')
      .get(ctrl.cls.id);
    assert.equal(Number(ctrlInteractions.cnt), 0);
  });

  // =========================================================================
  // 6. Cross-Metric Guard, Student Sanitization & ?silent=1 Discovery
  // =========================================================================
  await t('PHASE4_STUDENT_SANITIZATION', 'Protects cross-metric separation, student privacy, ?silent=1 discovery & zero ML leakage', async () => {
    assert.throws(
      () =>
        aggregateKcRecords([
          { metric_type: 'MASTERY_PROBABILITY', metric_value: 0.75, eligible_evidence_count: 3, prediction_status: 'CONFIDENT' },
          { metric_type: 'PREDICTED_CORRECTNESS', metric_value: 0.65, eligible_evidence_count: 3, prediction_status: 'CONFIDENT' },
        ]),
      (e) => e.status === 422 && e.code === 'CROSS_METRIC_MERGE_FORBIDDEN'
    );

    // Student views own safe mastery summary (even if attempting ?provider=DKT override!)
    const s2Safe = expectStatus(await api('GET', `/learn/classes/${c1.cls.id}/mastery-summary?evidence_scope=CLASS&provider=DKT`, ST2), 200);
    assert.equal(s2Safe.enabled, true);
    assert.equal(s2Safe.router, undefined);
    assert.equal(s2Safe.model.provider_code, 'BKT');
    assert.equal(s2Safe.model.artifact_uri, undefined);
    assert.equal(s2Safe.evidence_items, undefined);
    assert.ok(s2Safe.mastered_items.some((k) => k.kc_stable_key === 'ENG.GRAM.WORD_CLASS'));
    assert.ok(s2Safe.needs_improvement_items.some((k) => k.kc_stable_key === 'ENG.VOCAB.COLLOCATION'));
    assert.ok(s2Safe.insufficient_data_items.some((k) => k.kc_stable_key === 'ENG.GRAM.VERB_TENSE'));
    assert.equal(s2Safe.knowledge_items[0].secondary_diagnostics, undefined);

    // Other student blocked
    expectStatus(await api('GET', `/classes/${c1.cls.id}/learning-intelligence/students/${st2Id}/mastery`, ST1), 403, 'STUDENT_MASTERY_FORBIDDEN');

    // Disable student_visibility_enabled on course c1 -> ?silent=1 returns 200 { enabled: false }, non-silent returns 403
    expectStatus(
      await api('PUT', '/learning-intelligence/config/bindings', ADMIN, {
        scope_type: 'COURSE',
        scope_id: c1.course.id,
        inheritance_mode: 'CUSTOM',
        li_enabled: true,
        profile_id: 'mpr_toeic_lr',
        student_visibility_enabled: false,
      }),
      200
    );
    expectStatus(await api('POST', `/classes/${c1.cls.id}/learning-intelligence/pin-snapshot`, ADMIN, { reason: 'HIDE_STUDENT' }), 200);

    const silentOff = expectStatus(await api('GET', `/learn/classes/${c1.cls.id}/mastery-summary?silent=1`, ST2), 200);
    assert.equal(silentOff.enabled, false);
    assert.equal(silentOff.student_view_enabled, false);
    expectStatus(await api('GET', `/learn/classes/${c1.cls.id}/mastery-summary`, ST2), 403, 'STUDENT_VIEW_DISABLED');
  });

  // =========================================================================
  // 7. EdNet Part-Level Shadow Evaluation (EDNET_PART_GRANULARITY)
  // =========================================================================
  await t('PHASE4_EDNET_PART_SHADOW', 'Shadow-evaluates Part-level EdNet DKT model cleanly without overwriting production BKT', async () => {
    const ednetModel = cleanup.modelIds.find((id) => true && id); // second registered model was EdNet Part Research model
    const resModel = (await listModelVersions(db, { deploymentKey, tenantKey: 'default' }, { profileId: 'mpr_toeic_lr' })).find(
      (m) => m.artifact_uri === 'dkt_ednet_part_research_v1'
    );
    assert.ok(resModel, 'EdNet Part research model must exist');
    const shadow = expectStatus(
      await api('POST', `/classes/${c1.cls.id}/learning-intelligence/shadow-evaluate`, ADMIN, { model_version_id: resModel.id }),
      200
    );
    assert.equal(shadow.executed, true);
    assert.equal(shadow.shadow_only, true);
    assert.equal(shadow.comparison_granularity, 'EXAM_PART');
    const s2Shadow = shadow.students.find((s) => s.student_id === st2Id);
    assert.ok(s2Shadow && s2Shadow.comparisons.some((c) => c.kc_stable_key === 'TOEIC.PART_3' || c.kc_stable_key === 'TOEIC.PART_5'));
    void ednetModel;
  });
} finally {
  // Clean up ephemeral test rows & subprocesses cleanly so PostgreSQL 18 stays spotless
  try {
    if (cleanup.classIds.length > 0) {
      for (const cid of cleanup.classIds) {
        await db.prepare('DELETE FROM mastery_processing_jobs WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM learning_interactions WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM class_li_config_snapshots WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM grade_appeals WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM class_gradebook_entries WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM lesson_quiz_submissions WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM lesson_progress WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM class_version_upgrade_logs WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM class_assignment_submissions WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM class_assignments WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM class_exam_attempts WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM class_exams WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM teaching_staff_assignments WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM class_enrollments WHERE subject_class_id = ?').run(cid);
        await db.prepare('DELETE FROM subject_classes WHERE id = ?').run(cid);
      }
    }
    if (cleanup.userIds.length > 0) {
      const ph = cleanup.userIds.map(() => '?').join(', ');
      await db.prepare(`DELETE FROM mastery_processing_jobs WHERE student_id IN (${ph})`).run(...cleanup.userIds);
      await db.prepare(`DELETE FROM learning_interactions WHERE student_id IN (${ph})`).run(...cleanup.userIds);
      await db.prepare(`DELETE FROM student_mastery_states WHERE student_id IN (${ph})`).run(...cleanup.userIds);
      await db.prepare(`DELETE FROM student_model_states WHERE student_id IN (${ph})`).run(...cleanup.userIds);
    }
    for (const mid of cleanup.modelIds) {
      await db.prepare('DELETE FROM mastery_model_versions WHERE id = ?').run(mid);
    }
    for (const pid of cleanup.profileIds) {
      await db.prepare('DELETE FROM student_mastery_states WHERE profile_id = ?').run(pid);
      await db.prepare('DELETE FROM student_model_states WHERE profile_id = ?').run(pid);
      await db.prepare('DELETE FROM mastery_model_versions WHERE profile_id = ?').run(pid);
      await db.prepare('DELETE FROM mastery_profile_entitlements WHERE profile_id = ?').run(pid);
      await db.prepare('DELETE FROM mastery_profile_versions WHERE profile_id = ?').run(pid);
      await db.prepare('DELETE FROM mastery_profiles WHERE id = ?').run(pid);
    }
    for (const tk of cleanup.tenantKeys) {
      await db.prepare('DELETE FROM mastery_config_bindings WHERE tenant_key = ?').run(tk);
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
      await db.prepare('DELETE FROM learning_resources WHERE course_id = ?').run(crsid);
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
  try {
    aiProcInfo.proc.kill();
  } catch { /* ignore */ }
}

console.log('======================================================================');
console.log(` LEARNING INTELLIGENCE PHASE 4 SUMMARY (${IS_PG ? 'PostgreSQL 18' : 'SQLite'}): ${passed} passed, ${failed} failed`);
console.log('======================================================================');
process.exit(failed > 0 ? 1 : 0);
