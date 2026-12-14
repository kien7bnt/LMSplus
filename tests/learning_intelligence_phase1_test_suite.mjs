#!/usr/bin/env node
/**
 * LMSPLUS — Phase 1 Learning Intelligence Acceptance & Regression Test Suite (§15).
 * Chạy được trên cả SQLite (isolated temp DB) lẫn PostgreSQL 18 (LMSPLUS_DB_CLIENT=postgres với clean up tự động).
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
  process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `li-phase1-${RUN_TAG}.sqlite`);
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li-${RUN_TAG}`);
} else {
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-li-pg-${RUN_TAG}`);
}
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const { initSchemaAndSeed, invokeApi, db } = await import('../backend/server_fallback.mjs');
const { hashPasswordScrypt } = await import('../backend/common/security.mjs');
const { ensureLearningIntelligenceSystemSeed } = await import('../backend/teaching/learningIntelligence/seedSystemCatalog.mjs');
const { gradeQuestionResponse, normalizeQuestionSpec, stripQuestionForStudent } = await import('../backend/teaching/quizEngine.mjs');
const { resolveEffectiveLiConfig } = await import('../backend/teaching/learningIntelligence/configResolver.mjs');
const { getOrInitDeploymentKey } = await import('../backend/teaching/learningIntelligence/scopeContext.mjs');

await initSchemaAndSeed(!IS_PG);

let passed = 0;
let failed = 0;
async function t(group, name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  [PASS] [${group}] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] [${group}] ${name}: ${err.stack || err.message}`);
  }
}

const T = '/api/v1/teaching';
const api = async (method, url, who, body) => await invokeApi(method, `${T}${url}`, who, body);
const expectStatus = (r, status, code) => {
  assert.equal(
    r.status,
    status,
    `expected ${status}, got ${r.status} (${JSON.stringify(r.body).slice(0, 420)})`
  );
  if (code) assert.equal(r.body.detail?.code, code);
  return r.body.data;
};

const loginUser = async (identifier, password = 'TestPass123!') => {
  const r = await invokeApi('POST', '/api/v1/elearning/auth/login', {}, { identifier, password });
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
};

try {
  const deploymentKey = await getOrInitDeploymentKey(db);
  const pwHash = hashPasswordScrypt('TestPass123!');
  const now = new Date().toISOString();

  const deptId = `dept_li_${RUN_TAG}`;
  const adminId = `usr_li_adm_${RUN_TAG}`;
  const staffId = `usr_li_stf_${RUN_TAG}`;
  const gvId = `usr_li_gv_${RUN_TAG}`;
  const st1Id = `usr_li_st1_${RUN_TAG}`;
  const st2Id = `usr_li_st2_${RUN_TAG}`;
  cleanup.deptIds.push(deptId);
  cleanup.userIds.push(adminId, staffId, gvId, st1Id, st2Id);

  await db.prepare(
    `INSERT INTO departments (id, code, name, org_type, description, is_active, created_at, updated_at)
     VALUES (?, ?, ?, 'DEPARTMENT', 'Learning Intelligence test dept', 1, ?, ?)`
  ).run(deptId, `LI_${RUN_TAG}`.slice(0, 20), `Khoa Test LI ${RUN_TAG}`, now, now);
  const createUser = async (id, email, name, roles) => {
    await db.prepare(
      `INSERT INTO users (id, code, email, full_name, password_hash, roles_json, department_id, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(id, id.slice(0, 18), email, name, pwHash, JSON.stringify(roles), deptId);
  };
  await createUser(adminId, `li_adm_${RUN_TAG}@test.lms`, 'Admin LI Test', ['ADMIN', 'SUPER_ADMIN']);
  await createUser(staffId, `li_stf_${RUN_TAG}@test.lms`, 'Staff LI Test', ['ACADEMIC_STAFF']);
  await createUser(gvId, `li_gv_${RUN_TAG}@test.lms`, 'GV LI Test', ['INSTRUCTOR']);
  await createUser(st1Id, `li_st1_${RUN_TAG}@test.lms`, 'Hoc Vien Mot', ['STUDENT']);
  await createUser(st2Id, `li_st2_${RUN_TAG}@test.lms`, 'Hoc Vien Hai', ['STUDENT']);

  const ADMIN = await loginUser(`li_adm_${RUN_TAG}@test.lms`);
  const STAFF = await loginUser(`li_stf_${RUN_TAG}@test.lms`);
  const GV = await loginUser(`li_gv_${RUN_TAG}@test.lms`);
  const ST1 = await loginUser(`li_st1_${RUN_TAG}@test.lms`);
  const ST2 = await loginUser(`li_st2_${RUN_TAG}@test.lms`);

  // Helper tạo môn học nhanh kèm 1 chủ đề, 1 chương, 1 bài học + video + quiz
  async function setupCourseFixture(suffix, { title, subject, withLessonBlock = true } = {}) {
    const c = expectStatus(await api('POST', '/courses', ADMIN, {
      code: `LI_${suffix}_${RUN_TAG}`.slice(0, 32),
      title: title || `Course ${suffix}`,
      department_id: deptId,
      instructor_id: gvId,
      subject: subject || 'ENGLISH',
    }), 201);
    cleanup.courseIds.push(c.id);
    const tp = expectStatus(await api('POST', `/courses/${c.id}/topics`, GV, { title: 'Chủ đề 1' }), 201);
    const ch = expectStatus(await api('POST', `/courses/${c.id}/chapters`, GV, { topic_id: tp.id, title: 'Chương 1' }), 201);
    const les = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, GV, { title: 'Bài 1', duration_minutes: 30 }), 201);
    return { course: c, topic: tp, chapter: ch, lesson: les, blocksEnabled: withLessonBlock };
  }

  // =========================================================================
  // 1. Seed Catalog, Versioning & Immutability
  // =========================================================================
  await t('CATALOG', 'ENG_CORE v1.0 + TOEIC_LR v1.0 seeded and idempotent on re-run', async () => {
    await ensureLearningIntelligenceSystemSeed(db);
    await ensureLearningIntelligenceSystemSeed(db);

    const taxes = expectStatus(await api('GET', '/learning-intelligence/taxonomies', ADMIN), 200);
    const engTax = taxes.items.filter((x) => x.code === 'ENG_CORE');
    assert.equal(engTax.length, 1, 'ENG_CORE must not duplicate across re-seed');
    assert.equal(engTax[0].status, 'PUBLISHED');

    const detail = expectStatus(await api('GET', `/learning-intelligence/taxonomies/${engTax[0].id}`, ADMIN), 200);
    const speakingNonAssess = detail.components.filter((k) => k.stable_key.startsWith('ENG.SPEAK.') && !k.is_assessable);
    assert.ok(speakingNonAssess.length > 0, 'Speaking extension KCs must be marked is_assessable = false');
    const assessableCount = detail.components.filter((k) => k.is_assessable).length;
    assert.ok(assessableCount >= 40, `Expected >=40 assessable English KCs, got ${assessableCount}`);

    const profs = expectStatus(await api('GET', '/learning-intelligence/profiles', ADMIN), 200);
    const toeic = profs.items.filter((x) => x.code === 'TOEIC_LR');
    assert.equal(toeic.length, 1, 'TOEIC_LR must not duplicate');
    const pDetail = expectStatus(await api('GET', `/learning-intelligence/profiles/${toeic[0].id}`, ADMIN), 200);
    assert.equal(pDetail.versions[0].status, 'PUBLISHED');
    assert.equal(pDetail.versions[0].dimensions_schema.length, 1);
    assert.equal(pDetail.versions[0].dimensions_schema[0].key, 'exam_part');
    assert.equal(pDetail.versions[0].dimensions_schema[0].values.length, 7);

    // Editing a PUBLISHED profile version must be blocked with 409 VERSION_IMMUTABLE
    expectStatus(
      await api('PUT', `/learning-intelligence/profile-versions/${pDetail.versions[0].id}`, ADMIN, {
        mastery_policy: { mastery_threshold_pct: 99 },
      }),
      409,
      'VERSION_IMMUTABLE'
    );
  });

  await t('CATALOG', 'Taxonomy cycle prevention & Profile draft/publish/deprecate lifecycle', async () => {
    const tx = expectStatus(await api('POST', '/learning-intelligence/taxonomies', ADMIN, {
      code: `TX_CYC_${RUN_TAG}`.slice(0, 24),
      domain_code: 'GENERAL',
      name: 'Test Cycle Tax',
    }), 201);
    cleanup.taxonomyIds.push(tx.id);
    const k1Tax = expectStatus(await api('POST', `/learning-intelligence/taxonomies/${tx.id}/components`, ADMIN, {
      code: 'K1',
      name: 'KC Một',
    }), 201);
    const k1 = k1Tax.components.find((c) => c.code === 'K1');
    const k2Tax = expectStatus(await api('POST', `/learning-intelligence/taxonomies/${tx.id}/components`, ADMIN, {
      code: 'K2',
      name: 'KC Hai',
      parent_id: k1.id,
    }), 201);
    const k2 = k2Tax.components.find((c) => c.code === 'K2');
    // Setting K1 parent = K2 creates cycle -> 422
    expectStatus(
      await api('PATCH', `/learning-intelligence/taxonomies/${tx.id}/components/${k1.id}`, ADMIN, { parent_id: k2.id }),
      422
    );
    expectStatus(await api('POST', `/learning-intelligence/taxonomies/${tx.id}/publish`, ADMIN, {}), 200);

    const prof = expectStatus(await api('POST', '/learning-intelligence/profiles', ADMIN, {
      code: `PR_LIF_${RUN_TAG}`.slice(0, 24),
      domain_code: 'GENERAL',
      name: 'Profile Lifecycle Test',
      taxonomy_id: tx.id,
    }), 201);
    cleanup.profileIds.push(prof.id);
    const pDetail = expectStatus(await api('GET', `/learning-intelligence/profiles/${prof.id}`, ADMIN), 200);
    const v1 = pDetail.versions[0];
    assert.equal(v1.status, 'DRAFT');
    expectStatus(await api('POST', `/learning-intelligence/profile-versions/${v1.id}/publish`, ADMIN, {}), 200);
    const v2Prof = expectStatus(await api('POST', `/learning-intelligence/profiles/${prof.id}/versions`, ADMIN, { version_label: 'v2.0-draft' }), 201);
    const v2 = v2Prof.versions[0];
    assert.equal(v2.status, 'DRAFT');
    expectStatus(await api('POST', `/learning-intelligence/profile-versions/${v1.id}/deprecate`, ADMIN, {}), 200);
  });

  // =========================================================================
  // 2. Context-Aware 5-Level ConfigResolver, Class Snapshots & Kill Switch
  // =========================================================================
  const engFixture = await setupCourseFixture('ENG', { title: 'TOEIC Intensive', subject: 'ENGLISH' });
  const controlFixture = await setupCourseFixture('CTRL', { title: 'Control Course No LI', subject: 'MATH' });
  let engClsId = '';

  async function createPackagedCohortClass(suffix, courseFixture) {
    const cu = expectStatus(await api('POST', '/curricula', STAFF, {
      code: `CUPKG_${suffix}_${RUN_TAG}`.slice(0, 26),
      title: `Khung đóng gói ${suffix}`,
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
      changelog_note: 'Publish for cohort packaging',
    }), 201);
    expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
    expectStatus(await api('POST', `/curricula/${cu.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 200);
    const ch = expectStatus(await api('POST', '/cohorts', STAFF, {
      code: `COH_${suffix}_${RUN_TAG}`.slice(0, 26),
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
    assert.ok(clsId, `Cohort ${ch.id} must create a packaged subject class`);
    cleanup.classIds.push(clsId);
    expectStatus(await api('PATCH', `/classes/${clsId}`, ADMIN, { status: 'ACTIVE' }), 200);
    return clsId;
  }

  await t('CONFIG', 'Multi-curriculum disambiguation, Cohort snapshot pinning, upgrade, emergency disable & revocation override', async () => {
    const cu1 = expectStatus(await api('POST', '/curricula', STAFF, {
      code: `CU1_${RUN_TAG}`.slice(0, 24),
      title: 'Khung TOEIC Chuyên sâu',
      department_id: deptId,
    }), 201);
    const cu2 = expectStatus(await api('POST', '/curricula', STAFF, {
      code: `CU2_${RUN_TAG}`.slice(0, 24),
      title: 'Khung Bổ trợ (LI tắt)',
      department_id: deptId,
    }), 201);
    cleanup.curriculumIds.push(cu1.id, cu2.id);

    expectStatus(await api('POST', `/curricula/${cu1.id}/subjects`, STAFF, {
      course_id: engFixture.course.id,
      is_mandatory: true,
      planned_periods: 30,
    }), 201);
    expectStatus(await api('POST', `/curricula/${cu2.id}/subjects`, STAFF, {
      course_id: engFixture.course.id,
      is_mandatory: false,
      planned_periods: 15,
    }), 201);

    // Enable TOEIC_LR on CU1, keep CU2 disabled
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', STAFF, {
      scope_type: 'CURRICULUM',
      scope_id: cu1.id,
      li_enabled: true,
      inheritance_mode: 'CUSTOM',
      profile_id: 'mpr_toeic_lr',
      evidence_sources: ['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT'],
    }), 200);
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', STAFF, {
      scope_type: 'CURRICULUM',
      scope_id: cu2.id,
      li_enabled: false,
      inheritance_mode: 'DISABLED',
    }), 200);

    // Resolving course without curriculum_id detects multi-curriculum ambiguity
    const ambig = expectStatus(await api('GET', `/learning-intelligence/config/effective?scope_type=COURSE&scope_id=${engFixture.course.id}`, STAFF), 200);
    assert.equal(ambig.disambiguation_required, true);
    assert.equal(ambig.multi_curriculum_candidates.length, 2);

    const inCu1 = expectStatus(await api('GET', `/learning-intelligence/config/effective?scope_type=COURSE&scope_id=${engFixture.course.id}&curriculum_id=${cu1.id}`, STAFF), 200);
    assert.equal(inCu1.enabled, true);
    assert.equal(inCu1.profile.code, 'TOEIC_LR');

    const inCu2 = expectStatus(await api('GET', `/learning-intelligence/config/effective?scope_type=COURSE&scope_id=${engFixture.course.id}&curriculum_id=${cu2.id}`, STAFF), 200);
    assert.equal(inCu2.enabled, false);

    // Explicitly configure course to TOEIC_LR (so standalone classes & banks inherit it)
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', STAFF, {
      scope_type: 'COURSE',
      scope_id: engFixture.course.id,
      li_enabled: true,
      inheritance_mode: 'CUSTOM',
      profile_id: 'mpr_toeic_lr',
      evidence_sources: ['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT'],
    }), 200);

    // Publish engFixture lesson & chapter so course snapshot & cohort creation succeed cleanly
    expectStatus(await api('PUT', `/lessons/${engFixture.lesson.id}/content`, GV, {
      base_revision: 1,
      blocks: [{ id: 'blk_init_p', block_type: 'paragraph', content: { text: 'Nội dung khởi tạo TOEIC' } }],
    }), 200);
    expectStatus(await api('POST', `/lessons/${engFixture.lesson.id}/publish`, GV, {}), 200);
    expectStatus(await api('PATCH', `/chapters/${engFixture.chapter.id}`, GV, { status: 'PUBLISHED' }), 200);

    // Publish CU1 & Course so we can create cohort & verify automatic class snapshot pinning
    expectStatus(await api('POST', `/courses/${engFixture.course.id}/versions`, ADMIN, { version_label: 'v1', changelog_note: 'Publish for cohort' }), 201);
    expectStatus(await api('POST', `/curricula/${cu1.id}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
    expectStatus(await api('POST', `/curricula/${cu1.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 200);
    const cohort = expectStatus(await api('POST', '/cohorts', STAFF, {
      code: `CH_${RUN_TAG}`.slice(0, 24),
      title: `Cohort LI ${RUN_TAG}`,
      curriculum_id: cu1.id,
      department_id: deptId,
      start_date: '2026-06-01',
      end_date: '2026-09-01',
    }), 201);
    cleanup.cohortIds.push(cohort.id);
    let cohortClasses = cohort.classes || [];
    if (cohortClasses.length === 0) {
      const genRes = expectStatus(await api('POST', `/cohorts/${cohort.id}/generate-classes`, STAFF, {}), 200);
      cohortClasses = genRes.classes || [];
    }
    const targetClsId = cohortClasses[0]?.id;
    assert.ok(targetClsId, 'Cohort must generate/link subject class');
    engClsId = targetClsId;
    cleanup.classIds.push(targetClsId);

    const clsSnapCfg = expectStatus(await api('GET', `/classes/${targetClsId}/learning-intelligence/snapshot`, STAFF), 200);
    assert.equal(clsSnapCfg.enabled, true);
    assert.ok(clsSnapCfg.class_snapshot?.id, 'Class LI snapshot must be auto-pinned on cohort class creation');
    assert.equal(clsSnapCfg.profile_version.id, 'mpv_toeic_lr_v1');

    // Create & publish TOEIC_LR v2 draft, verify existing class stays on v1 until upgraded!
    const v2Prof = expectStatus(await api('POST', '/learning-intelligence/profiles/mpr_toeic_lr/versions', ADMIN, { version_label: 'v1.1-test' }), 201);
    const v2Toeic = v2Prof.versions[0];
    expectStatus(await api('POST', `/learning-intelligence/profile-versions/${v2Toeic.id}/publish`, ADMIN, {}), 200);

    const stillV1 = await resolveEffectiveLiConfig(db, { deploymentKey, tenantKey: 'default', courseId: engFixture.course.id, classId: targetClsId });
    assert.equal(stillV1.profile_version.id, 'mpv_toeic_lr_v1', 'Class snapshot must isolate running class from profile upgrade');

    // Controlled upgrade moves class to new version
    const upgRes = expectStatus(await api('POST', `/classes/${targetClsId}/learning-intelligence/upgrade-snapshot`, STAFF, {
      target_profile_version_id: v2Toeic.id,
    }), 200);
    assert.equal(upgRes.snapshot.profile_version_id, v2Toeic.id);

    // Deprecate test v1.1-test & re-pin class to v1 so subsequent tests use v1 cleanly
    expectStatus(await api('POST', `/learning-intelligence/profile-versions/${v2Toeic.id}/deprecate`, ADMIN, {}), 200);
    await api('POST', `/classes/${targetClsId}/learning-intelligence/upgrade-snapshot`, ADMIN, { target_profile_version_id: 'mpv_toeic_lr_v1' });

    // Emergency kill-switch overrides EVEN pinned class!
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', ADMIN, {
      scope_type: 'SYSTEM',
      scope_id: 'GLOBAL',
      emergency_disabled: true,
    }), 200);
    const duringKill = await resolveEffectiveLiConfig(db, { deploymentKey, tenantKey: 'default', courseId: engFixture.course.id, classId: targetClsId });
    assert.equal(duringKill.enabled, false);
    assert.equal(duringKill.emergency_disabled, true);

    // Restore kill switch
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', ADMIN, {
      scope_type: 'SYSTEM',
      scope_id: 'GLOBAL',
      emergency_disabled: false,
    }), 200);

    // Revoking entitlement overrides EVEN pinned class!
    expectStatus(await api('PUT', '/learning-intelligence/profiles/mpr_toeic_lr/entitlements', ADMIN, { status: 'REVOKED' }), 200);
    const duringRevoke = await resolveEffectiveLiConfig(db, { deploymentKey, tenantKey: 'default', courseId: engFixture.course.id, classId: targetClsId });
    assert.equal(duringRevoke.enabled, false);

    // Restore entitlement & seeded mpr_toeic_lr v1 state cleanly on PG18
    expectStatus(await api('PUT', '/learning-intelligence/profiles/mpr_toeic_lr/entitlements', ADMIN, { status: 'GRANTED', is_default: true }), 200);
    await db
      .prepare(
        `UPDATE mastery_profiles
         SET status = 'PUBLISHED', latest_version_id = 'mpv_toeic_lr_v1', published_version_id = 'mpv_toeic_lr_v1'
         WHERE id = 'mpr_toeic_lr'`
      )
      .run();
    await db.prepare('DELETE FROM mastery_profile_versions WHERE id = ?').run(v2Toeic.id);
    await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'SYSTEM' AND scope_id = 'GLOBAL' AND deployment_key = ?").run(deploymentKey);
  });

  // =========================================================================
  // 3. Knowledge Mapping (Single, Group, OFFICIAL, Bulk, Clone, Snapshot) & Zero Leak
  // =========================================================================
  let qSingleId, qGroupId, qGroupChildIds = [], qOfficialId, qEssayId;
  let kcTenseId, kcVocabId, kcDetailId, kcInferId;

  await t('MAPPING', 'Single + QUESTION_GROUP + OFFICIAL + Bulk + Clone + Snapshot preservation + Zero student leak', async () => {
    const cfg = expectStatus(await api('GET', `/learning-intelligence/config/effective?scope_type=COURSE&scope_id=${engFixture.course.id}`, GV), 200);
    const kcs = cfg.taxonomy.components;
    kcTenseId = kcs.find((k) => k.stable_key === 'ENG.GRAM.VERB_TENSE').id;
    kcVocabId = kcs.find((k) => k.stable_key === 'ENG.VOCAB.CONTEXT').id;
    kcDetailId = kcs.find((k) => k.stable_key === 'ENG.LIST.DETAIL').id;
    kcInferId = kcs.find((k) => k.stable_key === 'ENG.LIST.INFERENCE').id;

    // Create Single MCQ + Essay + QUESTION_GROUP
    const q1 = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: engFixture.course.id,
      lesson_id: engFixture.lesson.id,
      question_type: 'SINGLE_CHOICE',
      difficulty: 'MEDIUM',
      bloom_level: 'APPLY',
      prompt: 'By the time she arrives, we ___ finished the report.',
      options: [
        { id: 'a', text: 'will have', is_correct: true },
        { id: 'b', text: 'has', is_correct: false },
      ],
      points: 1,
    }), 201);
    qSingleId = q1.id;
    assert.equal(q1.bloom_level, 'APPLY', 'bloom_level must no longer be forced to null');

    const qGrp = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: engFixture.course.id,
      lesson_id: engFixture.lesson.id,
      question_type: 'QUESTION_GROUP',
      group_title: 'Part 3 Conversation Audio #1',
      prompt: 'Audio transcript context about quarterly budget review.',
      child_questions: [
        {
          id: 'child_1',
          question_type: 'SINGLE_CHOICE',
          prompt: 'What is the main topic?',
          options: [{ id: 'a', text: 'Budget', is_correct: true }, { id: 'b', text: 'Travel', is_correct: false }],
          points: 1,
        },
        {
          id: 'child_2',
          question_type: 'SINGLE_CHOICE',
          prompt: 'When is the deadline?',
          options: [{ id: 'a', text: 'Friday', is_correct: true }, { id: 'b', text: 'Monday', is_correct: false }],
          points: 1,
        },
        {
          id: 'child_3',
          question_type: 'SINGLE_CHOICE',
          prompt: 'What does the woman imply?',
          options: [{ id: 'a', text: 'Need approval', is_correct: true }, { id: 'b', text: 'Already signed', is_correct: false }],
          points: 1,
        },
      ],
    }), 201);
    qGroupId = qGrp.id;
    qGroupChildIds = (qGrp.child_questions || []).map((c) => c.id);
    assert.deepEqual(qGroupChildIds, ['child_1', 'child_2', 'child_3']);

    // Invalid dimension value rejected 422
    expectStatus(await api('PUT', `/banks/questions/${qSingleId}/knowledge-mapping`, GV, {
      primary_kc_id: kcTenseId,
      dimensions: { exam_part: 'PART_99' },
    }), 422);

    // Map Single question with PART_5 + related KC
    const map1 = expectStatus(await api('PUT', `/banks/questions/${qSingleId}/knowledge-mapping`, GV, {
      primary_kc_id: kcTenseId,
      related_kc_ids: [kcVocabId],
      dimensions: { exam_part: 'PART_5' },
    }), 200);
    assert.equal(map1.parent_mapping.primary_kc_id, kcTenseId);
    assert.equal(map1.parent_mapping.dimensions.exam_part, 'PART_5');

    // Map QUESTION_GROUP per child
    const mapGrp = expectStatus(await api('PUT', `/banks/questions/${qGroupId}/knowledge-mapping`, GV, {
      children: {
        child_1: { primary_kc_id: kcDetailId, dimensions: { exam_part: 'PART_3' } },
        child_2: { primary_kc_id: kcDetailId, dimensions: { exam_part: 'PART_3' } },
        child_3: { primary_kc_id: kcInferId, dimensions: { exam_part: 'PART_3' } },
      },
    }), 200);
    assert.equal(Object.keys(mapGrp.child_mappings).length, 3);

    // Create OFFICIAL question and confirm Knowledge Mapping works WITHOUT changing prompt/status!
    const qOff = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: engFixture.course.id,
      lesson_id: engFixture.lesson.id,
      question_type: 'SINGLE_CHOICE',
      prompt: 'The marketing campaign exceeded ___ expectations.',
      options: [{ id: 'a', text: 'initial', is_correct: true }, { id: 'b', text: 'initiate', is_correct: false }],
      points: 1,
    }), 201);
    qOfficialId = qOff.id;
    expectStatus(await api('POST', `/assets/${qOff.asset_id}/workflow`, GV, { action: 'SUBMIT_REVIEW' }), 200);
    expectStatus(await api('POST', `/assets/${qOff.asset_id}/workflow`, ADMIN, { action: 'APPROVE_STEP' }), 200);
    expectStatus(await api('POST', `/assets/${qOff.asset_id}/workflow`, ADMIN, { action: 'PUBLISH_OFFICIAL' }), 200);

    // Map OFFICIAL question via bulk-knowledge-mapping
    const bulkRes = expectStatus(await api('POST', '/banks/questions/bulk-knowledge-mapping', GV, {
      course_id: engFixture.course.id,
      question_ids: [qOfficialId],
      primary_kc_id: kcVocabId,
      dimensions: { exam_part: 'PART_5' },
    }), 200);
    assert.equal(bulkRes.updated_count, 1);

    const qOffRow = await db.prepare('SELECT workflow_status, prompt FROM question_bank_items WHERE id = ?').get(qOfficialId);
    assert.equal(qOffRow.workflow_status, 'OFFICIAL');
    assert.equal(qOffRow.prompt, 'The marketing campaign exceeded ___ expectations.');

    // Filter unmapped vs mapped & summary in GET /banks/questions
    qEssayId = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: engFixture.course.id,
      lesson_id: engFixture.lesson.id,
      question_type: 'SHORT_ANSWER',
      prompt: 'Viết 2 câu tiếng Anh giới thiệu công việc của bạn.',
      answer_key: { manual_review: true },
      points: 2,
    }), 201).id;

    const unmappedList = expectStatus(await api('GET', `/banks/questions?course_id=${engFixture.course.id}&mapping_status=unmapped`, GV), 200);
    assert.ok(unmappedList.items.some((it) => it.id === qEssayId));
    assert.ok(!unmappedList.items.some((it) => it.id === qSingleId));

    // Map Lesson & Export / Import
    expectStatus(await api('PUT', `/lessons/${engFixture.lesson.id}/knowledge-mapping`, GV, { kc_ids: [kcTenseId, kcVocabId] }), 200);
    const exported = expectStatus(await api('GET', `/courses/${engFixture.course.id}/knowledge-mappings/export`, GV), 200);
    assert.ok(exported.items.length >= 4);

    // Duplicate course preserves config binding + mappings
    const dupCourse = expectStatus(await api('POST', `/courses/${engFixture.course.id}/duplicate`, ADMIN, {
      code: `LIDUP_${RUN_TAG}`.slice(0, 28),
      title: 'Cloned TOEIC',
    }), 201);
    cleanup.courseIds.push(dupCourse.id);
    const dupCfg = expectStatus(await api('GET', `/learning-intelligence/config/effective?scope_type=COURSE&scope_id=${dupCourse.id}`, ADMIN), 200);
    assert.equal(dupCfg.enabled, true);
    const dupMaps = await db.prepare('SELECT COUNT(*) AS n FROM knowledge_mappings WHERE course_id = ?').get(dupCourse.id);
    assert.ok(Number(dupMaps.n) >= 4, 'Cloned course must keep knowledge mappings');

    // normalizeQuestionSpec preserves li_snapshot, and stripQuestionForStudent strips it!
    const rowQ1 = await db.prepare('SELECT * FROM question_bank_items WHERE id = ?').get(qSingleId);
    const normWithSnap = normalizeQuestionSpec({
      ...rowQ1,
      options: JSON.parse(rowQ1.options_json),
      answer_key: JSON.parse(rowQ1.answer_key_json),
      li_snapshot: { profile_id: 'mpr_toeic_lr', primary_kc_id: kcTenseId, dimensions: { exam_part: 'PART_5' } },
    });
    assert.equal(normWithSnap.li_snapshot.primary_kc_id, kcTenseId);
    const studentSafe = stripQuestionForStudent(normWithSnap, { revealAnswer: false });
    assert.equal(studentSafe.li_snapshot, undefined, 'li_snapshot MUST NEVER leak to student DTO');
    assert.equal(studentSafe.bloom_level, undefined, 'bloom_level MUST NEVER leak to student DTO');
  });

  // =========================================================================
  // 4. Phase 0 Bugs, 4 Collection Sources, Revisions, Outbox & Control Course
  // =========================================================================
  await t('COLLECTION', 'Phase 0 bug fixes + 4 sources + QUESTION_GROUP child split + regrade revisions + Outbox + control course isolation', async () => {
    // Bug: SHORT_ANSWER manual review must NOT return is_correct: true or earned_points: maxPoints
    const saGrade = gradeQuestionResponse(
      { id: 'sa1', question_type: 'SHORT_ANSWER', answer_key: { manual_review: true }, points: 5 },
      { text: 'Bài tự luận chờ chấm' }
    );
    assert.equal(saGrade.grading_status, 'PENDING_REVIEW');
    assert.equal(saGrade.is_correct, false);
    assert.equal(saGrade.earned_points, 0);

    // Prepare published lesson with Quiz Block + Video Marker (using bank question IDs)
    const videoRes = expectStatus(await api('POST', `/courses/${engFixture.course.id}/resources`, GV, {
      title: 'TOEIC Audio/Video',
      resource_type: 'LINK',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      visibility: 'ENROLLED',
    }), 201);

    const blocksSave = expectStatus(await api('PUT', `/lessons/${engFixture.lesson.id}/content`, GV, {
      base_revision: 2,
      blocks: [
        { id: 'blk_vid_1', block_type: 'video', content: { source_type: 'YOUTUBE', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration_seconds: 120 } },
        {
          id: 'blk_quiz_1',
          block_type: 'quiz',
          content: {
            quiz_kind: 'QUICK_CHECK',
            title: 'Quiz cuối bài',
            max_attempts: 3,
            show_answer_after_submit: true,
            questions: [
              {
                id: 'qz_q1',
                question_id: qSingleId,
                question_type: 'SINGLE_CHOICE',
                prompt: 'By the time she arrives, we ___ finished the report.',
                options: [{ id: 'a', text: 'will have', is_correct: true }, { id: 'b', text: 'has', is_correct: false }],
                points: 1,
              },
              {
                id: 'qz_q2',
                question_type: 'SHORT_ANSWER',
                prompt: 'Câu tự luận trong Quiz Block',
                answer_key: { manual_review: true },
                points: 2,
              },
            ],
          },
        },
      ],
    }), 200);
    const savedQuizBlock = blocksSave.blocks.find((b) => b.id === 'blk_quiz_1');
    assert.ok(savedQuizBlock.content.questions[0].li_snapshot, 'Lesson quiz block referencing bank question must preserve li_snapshot');

    expectStatus(await api('PUT', `/lessons/${engFixture.lesson.id}/video-markers`, GV, {
      markers: [
        {
          id: 'mkr_1',
          block_id: 'blk_vid_1',
          timestamp_sec: 15,
          behavior: 'PAUSE_AND_ASK',
          max_attempts: 1,
          show_answer_after_submit: true,
          question_id: qOfficialId,
        },
      ],
    }), 200);
    expectStatus(await api('POST', `/lessons/${engFixture.lesson.id}/publish`, GV, {}), 200);

    // Publish v2 lesson snapshot & upgrade packaged cohort class to ACTIVE so students see v2 content
    assert.ok(engClsId, 'Packaged TOEIC class must exist');
    expectStatus(await api('PATCH', `/classes/${engClsId}`, ADMIN, { status: 'ACTIVE' }), 200);
    const v2CourseVer = expectStatus(await api('POST', `/courses/${engFixture.course.id}/versions`, ADMIN, { version_label: 'v2', changelog_note: 'Publish quiz & marker snapshot' }), 201);
    expectStatus(await api('POST', `/classes/${engClsId}/upgrade-version`, ADMIN, {
      confirmed: true,
      target_version_id: v2CourseVer.id,
      upgrade_reason: 'Cập nhật bài học chứa Quiz và Video Marker',
    }), 200);
    const engCls = { id: engClsId };
    expectStatus(await api('POST', `/classes/${engCls.id}/students`, ADMIN, { students: [st1Id, st2Id] }), 200);
    await api('POST', `/classes/${engCls.id}/learning-intelligence/pin-snapshot`, STAFF, { reason: 'TEST_PIN' });

    // Create Exam-Bank OFFICIAL question for Paper Set snapshot verification
    const qExamBank = expectStatus(await api('POST', '/banks/questions', GV, {
      course_id: engFixture.course.id,
      bank_scope: 'EXAM_BANK',
      is_independent: true,
      question_type: 'SINGLE_CHOICE',
      prompt: 'Exam Bank snapshot question?',
      options: [{ id: 'a', text: 'Yes', is_correct: true }, { id: 'b', text: 'No', is_correct: false }],
      points: 1,
    }), 201);
    await api('POST', `/assets/${qExamBank.asset_id}/workflow`, GV, { action: 'SUBMIT_REVIEW' });
    let examAssetStatus = 'REVIEW';
    for (let step = 0; step < 3; step += 1) {
      const aRes = await api('POST', `/assets/${qExamBank.asset_id}/workflow`, ADMIN, { action: 'APPROVE_STEP' });
      examAssetStatus = aRes.body?.data?.workflow_status || examAssetStatus;
      if (examAssetStatus === 'APPROVED' || examAssetStatus === 'OFFICIAL') break;
    }
    if (examAssetStatus !== 'OFFICIAL') {
      expectStatus(await api('POST', `/assets/${qExamBank.asset_id}/workflow`, ADMIN, { action: 'PUBLISH_OFFICIAL' }), 200);
    }
    expectStatus(await api('PUT', `/banks/questions/${qExamBank.id}/knowledge-mapping`, GV, {
      primary_kc_id: kcTenseId,
      dimensions: { exam_part: 'PART_5' },
    }), 200);

    // Create Paper Set & Exam covering: qSingleId (answered right), qGroupId (2 right + 1 wrong), qOfficialId (skipped!), qEssayId (manual pending!)
    const paperSet = expectStatus(await api('POST', '/exam-bank/paper-sets', ADMIN, {
      course_id: engFixture.course.id,
      title: 'Đề kiểm tra TOEIC Test',
      questions: [{ bank_question_id: qExamBank.id }],
    }), 201);
    const psQRow = await db.prepare('SELECT question_snapshot_json FROM exam_paper_set_questions WHERE paper_set_id = ? LIMIT 1').get(paperSet.id);
    assert.ok(JSON.parse(psQRow.question_snapshot_json).li_snapshot, 'Paper set snapshot must store li_snapshot');

    const exam = expectStatus(await api('POST', `/classes/${engCls.id}/exams`, GV, {
      title: 'Kiểm tra giữa kỳ TOEIC',
      question_bank_ids: [qSingleId, qGroupId, qOfficialId, qEssayId],
      max_attempts: 2,
      shuffle_questions: false,
      status: 'PUBLISHED',
    }), 201);

    // Create Direct Assignment with MATCHING + ORDERING + FILL_BLANK + BANK_QUESTION (Tests Phase 0 sanitizeAssignmentAnswers & stripQuestionKeysFromAttachment fixes!)
    const assign = expectStatus(await api('POST', `/classes/${engCls.id}/assignments`, GV, {
      title: 'Bài tập tổng hợp 4 dạng',
      instructions: 'Hoàn thành các câu hỏi trực tuyến.',
      submission_type: 'ONLINE_DIRECT',
      max_score: 10,
      status: 'PUBLISHED',
      open_at: '2020-01-01T00:00:00.000Z',
      attachments: [
        {
          kind: 'INLINE_QUESTION',
          id: 'iq_fill',
          question_type: 'FILL_BLANK',
          prompt: 'She [works] at a bank.',
          points: 2,
        },
        {
          kind: 'INLINE_QUESTION',
          id: 'iq_match',
          question_type: 'MATCHING',
          prompt: 'Nối từ đồng nghĩa',
          answer_key: {
            left_items: [
              { id: 'L1', text: 'Purchase' },
              { id: 'L2', text: 'Assist' },
            ],
            right_items: [
              { id: 'R1', text: 'Buy' },
              { id: 'R2', text: 'Help' },
            ],
            correct_pairs: [
              { left_id: 'L1', right_id: 'R1' },
              { left_id: 'L2', right_id: 'R2' },
            ],
          },
          points: 2,
        },
        { kind: 'BANK_QUESTION', bank_question_id: qSingleId, points: 3 },
        { kind: 'BANK_QUESTION', bank_question_id: qEssayId, points: 3 },
      ],
    }), 201);

    // ST1 starts & views lesson/exam/assignments -> verify zero li_snapshot/answer_key leak!
    const learnAssigns = expectStatus(await api('GET', '/learn/assignments', ST1), 200);
    const assignForSt = learnAssigns.items.find((x) => x.id === assign.id);
    assert.ok(assignForSt.attachments[0].blank_count === 1, 'stripQuestionKeysFromAttachment must preserve FILL_BLANK blank_count');
    assert.ok(assignForSt.attachments[1].matching_data?.left_items?.length === 2, 'must preserve MATCHING matching_data');
    assert.equal(assignForSt.attachments[2].li_snapshot, undefined, 'must NOT leak li_snapshot');
    assert.equal(assignForSt.attachments[2].answer_key, undefined, 'must NOT leak answer_key');

    // Source 1: Video Marker Submit + Deduplicate
    const vm1 = expectStatus(await api('POST', `/learn/classes/${engCls.id}/lessons/${engFixture.lesson.id}/video-markers/mkr_1/submit`, ST1, {
      idempotency_key: `vm_idem_${RUN_TAG}`,
      response: { option_id: 'a' },
    }), 200);
    assert.equal(vm1.is_correct, true);
    const vmDup = expectStatus(await api('POST', `/learn/classes/${engCls.id}/lessons/${engFixture.lesson.id}/video-markers/mkr_1/submit`, ST1, {
      idempotency_key: `vm_idem_${RUN_TAG}`,
      response: { option_id: 'a' },
    }), 200);
    assert.equal(vmDup.deduplicated, true);

    // Source 2: Quiz Block Submit -> check PENDING_REVIEW DB status for mixed quiz block
    const qbRes = expectStatus(await api('POST', `/learn/classes/${engCls.id}/lessons/${engFixture.lesson.id}/quizzes/blk_quiz_1/submit`, ST1, {
      idempotency_key: `qb_idem_${RUN_TAG}`,
      responses: {
        qz_q1: { option_id: 'a' },
        qz_q2: { text: 'My introduction essay.' },
      },
    }), 200);
    assert.equal(qbRes.grading_status, 'PENDING_REVIEW');
    assert.equal(qbRes.items[0].bank_question_id, qSingleId);
    const qbSubRow = await db.prepare('SELECT grading_status FROM lesson_quiz_submissions WHERE id = ?').get(qbRes.submission_id);
    assert.equal(qbSubRow.grading_status, 'PENDING_REVIEW', 'lesson_quiz_submissions must no longer hardcode GRADED when essay exists');

    // Source 3: Exam Attempt (qSingle right, qGroup child_1=right, child_2=right, child_3=WRONG, qOfficial=SKIPPED, qEssay=UNGRADED)
    const startEx = expectStatus(await api('POST', `/learn/exams/${exam.id}/start`, ST1, {}), 201);
    const eqs = startEx.attempt.questions;
    const eqSingle = eqs.find((q) => q.prompt.includes('will have') || q.question_id === qSingleId || q.prompt.includes('finished the report'));
    const eqGroup = eqs.find((q) => q.question_type === 'QUESTION_GROUP');
    const eqEssay = eqs.find((q) => q.question_type === 'SHORT_ANSWER');
    assert.equal(eqSingle.li_snapshot, undefined, 'Exam student DTO must never expose li_snapshot');

    const submitEx = expectStatus(await api('POST', `/learn/exam-attempts/${startEx.attempt.id}/submit`, ST1, {
      answers: {
        [eqSingle.id]: { option_id: 'a' },
        [eqGroup.id]: {
          children: {
            child_1: { option_id: 'a' },
            child_2: { option_id: 'a' },
            child_3: { option_id: 'b' }, // wrong!
          },
        },
        [eqEssay.id]: { text: 'I am an engineer working on AI.' },
        // qOfficial intentionally omitted (SKIPPED)
      },
    }), 200);
    assert.equal(submitEx.attempt.grading_status, 'PENDING_MANUAL');

    // Verify Exam Learning Interactions
    const examInts = await db.prepare(
      `SELECT * FROM learning_interactions WHERE attempt_id = ? AND source_type = 'EXAM' AND is_effective_revision = 1 ORDER BY sequence_index ASC`
    ).all(startEx.attempt.id);
    // Expected: qSingle (1) + 3 children from qGroup (NO parent duplicate!) + qOfficial (SKIPPED) + qEssay (UNGRADED/UNMAPPED) = 6 rows!
    assert.equal(examInts.length, 6, `Expected 6 exam interactions (no parent row for QUESTION_GROUP), got ${examInts.length}`);
    assert.ok(!examInts.some((r) => r.question_id === eqGroup.id && r.child_question_id === null), 'Must never record parent row for QUESTION_GROUP');
    const childInts = examInts.filter((r) => r.bundle_id === eqGroup.id);
    assert.deepEqual(childInts.map((c) => Number(c.is_correct)), [1, 1, 0]);

    const skippedRow = examInts.find((r) => r.bank_question_id === qOfficialId);
    assert.equal(skippedRow.response_status, 'SKIPPED');
    assert.equal(skippedRow.is_correct, null, 'SKIPPED question must NOT be coerced to 0 in default policy');

    const ungradedRow = examInts.find((r) => r.bank_question_id === qEssayId);
    assert.equal(ungradedRow.grading_status, 'UNGRADED');
    assert.equal(ungradedRow.mapping_status, 'UNMAPPED');
    assert.equal(ungradedRow.is_correct, null, 'UNGRADED SHORT_ANSWER must NOT be marked correct');

    // Map qEssayId NOW, then Backfill unmapped interactions -> confirm revision/update!
    expectStatus(await api('PUT', `/banks/questions/${qEssayId}/knowledge-mapping`, GV, {
      primary_kc_id: kcTenseId,
      dimensions: { exam_part: 'PART_6' },
    }), 200);
    const backfillRes = expectStatus(await api('POST', `/courses/${engFixture.course.id}/learning-intelligence/backfill-unmapped`, STAFF, {}), 200);
    assert.ok(backfillRes.backfilled_count >= 1, 'Backfill must map previously unmapped interactions cleanly');

    // Manual Teacher Regrade on exam essay -> MUST append grading_revision = 3 (after rev2 backfill) & supersede rev 2!
    expectStatus(await api('POST', `/exam-attempts/${startEx.attempt.id}/grade`, GV, {
      item_scores: { [eqEssay.id]: { earned_points: 2, feedback: 'Tốt' } },
      teacher_feedback: 'Bài viết ổn',
    }), 200);

    const essayRevs = await db.prepare(
      `SELECT * FROM learning_interactions WHERE attempt_id = ? AND bank_question_id = ? ORDER BY grading_revision ASC`
    ).all(startEx.attempt.id, qEssayId);
    assert.equal(essayRevs.length, 3, 'Rev 1 (initial) -> Rev 2 (backfill preserves chain) -> Rev 3 (manual regrade)');
    assert.equal(essayRevs[0].is_effective_revision, 0);
    assert.equal(essayRevs[0].grading_status, 'SUPERSEDED');
    assert.equal(essayRevs[1].grading_status, 'SUPERSEDED');
    assert.equal(essayRevs[1].mapping_status, 'MAPPED');
    assert.equal(essayRevs[1].superseded_by_interaction_id, essayRevs[2].id);
    assert.equal(essayRevs[2].is_effective_revision, 1);
    assert.equal(essayRevs[2].grading_status, 'GRADED');
    assert.equal(Number(essayRevs[2].is_correct), 1);

    // Grade Appeal Approved on Exam -> grading_revision = 4
    const appeal = expectStatus(await api('POST', '/learn/appeals', ST1, {
      subject_class_id: engCls.id,
      target_type: 'EXAM',
      target_id: exam.id,
      submission_or_attempt_id: startEx.attempt.id,
      requested_score: Number(submitEx.attempt.auto_score || 0) + 1,
      reason: 'Xin chấm lại tự luận',
    }), 201);
    expectStatus(await api('POST', `/appeals/${appeal.id}/review`, GV, {
      decision: 'APPROVED',
      item_grades: { [eqEssay.id]: { earned_points: 0.5 } },
      final_score: Number(submitEx.attempt.auto_score || 0) + 0.5,
      resolution_note: 'Điều chỉnh điểm phần viết',
    }), 200);
    const essayRev4 = await db.prepare(
      `SELECT * FROM learning_interactions WHERE attempt_id = ? AND bank_question_id = ? AND is_effective_revision = 1`
    ).get(startEx.attempt.id, qEssayId);
    assert.equal(Number(essayRev4.grading_revision), 4);
    assert.equal(Number(essayRev4.is_correct), 0);

    // Source 4: Assignment Submit (FILL_BLANK + MATCHING + BANK_QUESTION + ESSAY) + Manual Grade
    const asSub = expectStatus(await api('POST', `/learn/assignments/${assign.id}/submit`, ST1, {
      answers: {
        iq_fill: { blank_answers: ['works'] },
        iq_match: { pairs: [{ left_id: 'L1', right_id: 'R1' }, { left_id: 'L2', right_id: 'R2' }] },
        [qSingleId]: { option_id: 'a' },
        [qEssayId]: { text: 'Assignment essay answer' },
      },
    }), 200);
    assert.equal(Number(asSub.item_grades[0].is_correct), 1, 'FILL_BLANK answer must be preserved & graded');
    assert.equal(Number(asSub.item_grades[1].is_correct), 1, 'MATCHING pairs answer must be preserved & graded');
    const asInts = await db.prepare(`SELECT * FROM learning_interactions WHERE attempt_id = ? AND source_type = 'ASSIGNMENT' AND is_effective_revision = 1`).all(asSub.id);
    assert.equal(asInts.length, 4);

    // Outbox job processing + DEAD_LETTER retry
    const badJobId = `job_dead_${RUN_TAG}`;
    await db.prepare(
      `INSERT INTO mastery_processing_jobs (
         id, deployment_key, tenant_key, idempotency_key, job_type, sequence_key,
         status, attempt_count, max_attempts, last_error_message, payload_json, next_run_at, created_at, updated_at
       ) VALUES (?, ?, 'default', ?, 'INTERACTION_CAPTURED', ?, 'DEAD_LETTER', 5, 5, 'Simulated transient failure', '{}', ?, ?, ?)`
    ).run(badJobId, deploymentKey, `idem_${badJobId}`, `seq_${RUN_TAG}`, now, now, now);

    expectStatus(await api('POST', `/learning-intelligence/jobs/${badJobId}/retry`, ADMIN, {}), 200);
    const procRes = expectStatus(await api('POST', '/learning-intelligence/jobs/process', ADMIN, { batch_size: 50 }), 200);
    assert.ok(procRes.processed_count >= 1);
    const badAfter = await db.prepare('SELECT status FROM mastery_processing_jobs WHERE id = ?').get(badJobId);
    assert.equal(badAfter.status, 'COMPLETED');
    await db.prepare('DELETE FROM mastery_processing_jobs WHERE id = ?').run(badJobId);

    // Control course (LI disabled): zero rows generated in learning_interactions or outbox!
    expectStatus(await api('PUT', `/lessons/${controlFixture.lesson.id}/content`, GV, {
      base_revision: 1,
      blocks: [{
        id: 'ctrl_quiz',
        block_type: 'quiz',
        content: {
          title: 'Control Math Quiz',
          questions: [{ id: 'cq1', question_type: 'SINGLE_CHOICE', prompt: '1+1=?', options: [{ id: 'a', text: '2', is_correct: true }, { id: 'b', text: '3', is_correct: false }], points: 1 }],
        },
      }],
    }), 200);
    expectStatus(await api('POST', `/lessons/${controlFixture.lesson.id}/publish`, GV, {}), 200);
    const ctrlClsId = await createPackagedCohortClass('CTRL', controlFixture);
    const ctrlCls = { id: ctrlClsId };
    expectStatus(await api('POST', `/classes/${ctrlCls.id}/students`, ADMIN, { students: [st2Id] }), 200);
    expectStatus(await api('POST', `/learn/classes/${ctrlCls.id}/lessons/${controlFixture.lesson.id}/quizzes/ctrl_quiz/submit`, ST2, {
      responses: { cq1: { option_id: 'a' } },
    }), 200);
    const ctrlIntCount = await db.prepare('SELECT COUNT(*) AS n FROM learning_interactions WHERE course_id = ?').get(controlFixture.course.id);
    assert.equal(Number(ctrlIntCount.n), 0, 'Control course with LI disabled must emit 0 learning_interactions');
  });

  // =========================================================================
  // 5. Security, Tenant Spoofing, RBAC & Extensibility (Programming Domain)
  // =========================================================================
  await t('SECURITY_EXTENSIBILITY', 'Client scope spoofing blocked + RBAC dynamic check + Programming Fundamentals non-English extensibility fixture', async () => {
    // Scope spoofing rejected 403
    expectStatus(await api('GET', '/learning-intelligence/profiles?tenant_key=other_tenant', ADMIN), 403);
    expectStatus(await api('PUT', '/learning-intelligence/config/bindings', ADMIN, {
      scope_type: 'SYSTEM',
      scope_id: 'GLOBAL',
      deployment_key: 'spoofed-deploy',
    }), 403);

    // Student denied admin LI endpoints
    expectStatus(await api('GET', '/learning-intelligence/profiles', ST1), 403);
    expectStatus(await api('POST', '/learning-intelligence/jobs/process', ST1, {}), 403);

    // Dynamic RBAC check: revoke li.mapping.manage from INSTRUCTOR -> 403 -> restore
    const rbacRes = expectStatus(await api('GET', '/rbac/roles', ADMIN), 200);
    const gvRole = rbacRes.roles.find((r) => r.key === 'INSTRUCTOR');
    const origPerms = [...gvRole.permissions];
    await api('PUT', '/rbac/roles/INSTRUCTOR/permissions', ADMIN, {
      permissions: origPerms.filter((p) => p !== 'li.mapping.manage'),
    });
    const GV_REVOKED = await loginUser(`li_gv_${RUN_TAG}@test.lms`);
    expectStatus(await api('PUT', `/banks/questions/${qSingleId}/knowledge-mapping`, GV_REVOKED, {
      primary_kc_id: kcTenseId,
      dimensions: { exam_part: 'PART_5' },
    }), 403);
    await api('PUT', '/rbac/roles/INSTRUCTOR/permissions', ADMIN, { permissions: origPerms });

    // Non-English Domain Fixture: Programming Fundamentals (§14)
    const progTax = expectStatus(await api('POST', '/learning-intelligence/taxonomies', ADMIN, {
      code: `PROG_CORE_${RUN_TAG}`.slice(0, 28),
      domain_code: 'PROGRAMMING',
      name: 'Kiến thức Lập trình nền tảng',
    }), 201);
    cleanup.taxonomyIds.push(progTax.id);
    const progTaxRes = expectStatus(await api('POST', `/learning-intelligence/taxonomies/${progTax.id}/components`, ADMIN, { code: 'VAR', name: 'Biến' }), 201);
    const kcVar = progTaxRes.components.find((c) => c.code === 'VAR');
    await api('POST', `/learning-intelligence/taxonomies/${progTax.id}/components`, ADMIN, { code: 'DTYPE', name: 'Kiểu dữ liệu' });
    await api('POST', `/learning-intelligence/taxonomies/${progTax.id}/components`, ADMIN, { code: 'COND', name: 'Câu lệnh điều kiện' });
    await api('POST', `/learning-intelligence/taxonomies/${progTax.id}/components`, ADMIN, { code: 'LOOP', name: 'Vòng lặp' });
    expectStatus(await api('POST', `/learning-intelligence/taxonomies/${progTax.id}/publish`, ADMIN, {}), 200);

    const progProf = expectStatus(await api('POST', '/learning-intelligence/profiles', ADMIN, {
      code: `PROG_FUND_${RUN_TAG}`.slice(0, 28),
      domain_code: 'PROGRAMMING',
      name: 'Hồ sơ Lập trình cơ bản',
      taxonomy_id: progTax.id,
      dimensions_schema: [
        {
          key: 'eval_mode',
          label: 'Hình thức đánh giá',
          required_on_mapping: true,
          values: [
            { code: 'THEORY', label: 'Lý thuyết' },
            { code: 'CODE_TRACE', label: 'Đọc hiểu code' },
            { code: 'LIVE_CODING', label: 'Viết code' },
          ],
        },
      ],
    }), 201);
    cleanup.profileIds.push(progProf.id);
    const progDetail = expectStatus(await api('GET', `/learning-intelligence/profiles/${progProf.id}`, ADMIN), 200);
    expectStatus(await api('POST', `/learning-intelligence/profile-versions/${progDetail.versions[0].id}/publish`, ADMIN, {}), 200);
    expectStatus(await api('PUT', `/learning-intelligence/profiles/${progProf.id}/entitlements`, ADMIN, { status: 'GRANTED' }), 200);

    const progCourse = await setupCourseFixture('PROG', { title: 'Nhập môn Lập trình Python', subject: 'IT' });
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
      prompt: 'Biến trong Python được khai báo như thế nào?',
      options: [{ id: 'a', text: 'x = 10', is_correct: true }, { id: 'b', text: 'int x = 10;', is_correct: false }],
      points: 1,
    }), 201);
    const progMap = expectStatus(await api('PUT', `/banks/questions/${progQ.id}/knowledge-mapping`, GV, {
      primary_kc_id: kcVar.id,
      dimensions: { eval_mode: 'CODE_TRACE' },
    }), 200);
    assert.equal(progMap.parent_mapping.dimensions.eval_mode, 'CODE_TRACE');

    expectStatus(await api('PUT', `/lessons/${progCourse.lesson.id}/content`, GV, {
      base_revision: 1,
      blocks: [{
        id: 'prog_quiz_1',
        block_type: 'quiz',
        content: {
          title: 'Kiểm tra Biến & Kiểu dữ liệu',
          questions: [{ id: 'pq1', question_id: progQ.id, question_type: 'SINGLE_CHOICE', prompt: 'Biến trong Python được khai báo như thế nào?', options: [{ id: 'a', text: 'x = 10', is_correct: true }, { id: 'b', text: 'int x = 10;', is_correct: false }], points: 1 }],
        },
      }],
    }), 200);
    expectStatus(await api('POST', `/lessons/${progCourse.lesson.id}/publish`, GV, {}), 200);
    const progClsId = await createPackagedCohortClass('PROG', progCourse);
    const progCls = { id: progClsId };
    expectStatus(await api('POST', `/classes/${progCls.id}/students`, ADMIN, { students: [st2Id] }), 200);
    expectStatus(await api('POST', `/learn/classes/${progCls.id}/lessons/${progCourse.lesson.id}/quizzes/prog_quiz_1/submit`, ST2, {
      responses: { pq1: { option_id: 'a' } },
    }), 200);

    const progInts = await db.prepare('SELECT * FROM learning_interactions WHERE course_id = ?').all(progCourse.course.id);
    assert.equal(progInts.length, 1);
    assert.equal(progInts[0].profile_id, progProf.id);
    assert.equal(JSON.parse(progInts[0].dimensions_json).eval_mode, 'CODE_TRACE');
  });
} finally {
  try {
    for (const clsId of cleanup.classIds) {
      await db.prepare('DELETE FROM mastery_processing_jobs WHERE subject_class_id = ?').run(clsId);
      await db.prepare('DELETE FROM learning_interactions WHERE subject_class_id = ?').run(clsId);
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
      await db.prepare('DELETE FROM student_mastery_states WHERE student_id = ?').run(uId);
      await db.prepare('DELETE FROM student_model_states WHERE student_id = ?').run(uId);
    }
    for (const pid of cleanup.profileIds) {
      await db.prepare('DELETE FROM student_mastery_states WHERE profile_id = ?').run(pid);
      await db.prepare('DELETE FROM student_model_states WHERE profile_id = ?').run(pid);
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
console.log(` LEARNING INTELLIGENCE PHASE 1 SUMMARY: ${passed} passed, ${failed} failed`);
console.log('======================================================================');
process.exit(failed > 0 ? 1 : 0);
