#!/usr/bin/env node
/**
 * LMSPLUS — Comprehensive Test Suite cho Chuẩn đầu ra Đào tạo ngắn hạn (§19).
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
  process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `outcomes-${RUN_TAG}.sqlite`);
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-outcomes-${RUN_TAG}`);
} else {
  process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-outcomes-pg-${RUN_TAG}`);
}
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const { initSchemaAndSeed, invokeApi, db } = await import('../backend/server_fallback.mjs');
const { hashPasswordScrypt } = await import('../backend/common/security.mjs');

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
    `expected ${status}, got ${r.status} (${JSON.stringify(r.body).slice(0, 320)})`
  );
  if (code) assert.equal(r.body.detail?.code, code);
  return r.body.data;
};

const loginUser = async (identifier, password = '123456') => {
  const r = await invokeApi('POST', '/api/v1/elearning/auth/login', {}, { identifier, password });
  assert.equal(r.status, 200, `login failed for ${identifier}: ${JSON.stringify(r.body)}`);
  return { authorization: `Bearer ${r.body.data.access_token}` };
};

// Track created entities to cleanup safely on PostgreSQL 18 live DB
const cleanup = {
  cohortIds: [],
  curriculumIds: [],
  courseIds: [],
  groupIds: [],
  deptIds: [],
  userIds: [],
  classIds: [],
};

try {
  // Setup isolated test department, users, courses, curriculum, cohort for deterministic testing on SQLite AND PG18
  const pwHash = hashPasswordScrypt('TestPass123!');
  const now = new Date().toISOString();

  const deptId = `dept_out_${RUN_TAG}`;
  const adminId = `usr_adm_${RUN_TAG}`;
  const staffId = `usr_stf_${RUN_TAG}`;
  const gv1Id = `usr_gv1_${RUN_TAG}`;
  const gv2Id = `usr_gv2_${RUN_TAG}`;
  const st1Id = `usr_st1_${RUN_TAG}`;
  const st2Id = `usr_st2_${RUN_TAG}`;
  const st3Id = `usr_st3_${RUN_TAG}`;
  const st4Id = `usr_st4_${RUN_TAG}`;

  await db.prepare(
    `INSERT INTO departments (id, code, name, org_type, description, is_active, created_at, updated_at)
     VALUES (?, ?, 'Khoa Đào tạo Ngắn hạn Outcomes Test', 'DEPARTMENT', 'Outcomes test dept', 1, ?, ?)`
  ).run(deptId, `D-OUT-${RUN_TAG}`, now, now);
  cleanup.deptIds.push(deptId);

  const insertTestUser = async (id, code, email, fullName, roles, userDept) => {
    await db.prepare(
      `INSERT INTO users (id, code, email, full_name, password_hash, roles_json, department_id, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(id, code, email, fullName, pwHash, JSON.stringify(roles), userDept);
    cleanup.userIds.push(id);
  };

  await insertTestUser(adminId, `ADM_${RUN_TAG}`, `adm_${RUN_TAG}@test.lms`, 'Admin Outcomes', ['ADMIN', 'SUPER_ADMIN'], null);
  await insertTestUser(staffId, `STF_${RUN_TAG}`, `stf_${RUN_TAG}@test.lms`, 'Cán bộ Đào tạo Outcomes', ['ACADEMIC_STAFF'], deptId);
  await insertTestUser(gv1Id, `GV1_${RUN_TAG}`, `gv1_${RUN_TAG}@test.lms`, 'Giảng viên Một', ['INSTRUCTOR'], deptId);
  await insertTestUser(gv2Id, `GV2_${RUN_TAG}`, `gv2_${RUN_TAG}@test.lms`, 'Giảng viên Hai', ['INSTRUCTOR'], deptId);
  await insertTestUser(st1Id, `HV1_${RUN_TAG}`, `hv1_${RUN_TAG}@test.lms`, 'Nguyễn Minh Anh', ['STUDENT'], null);
  await insertTestUser(st2Id, `HV2_${RUN_TAG}`, `hv2_${RUN_TAG}@test.lms`, 'Trần Hoàng Nam', ['STUDENT'], null);
  await insertTestUser(st3Id, `HV3_${RUN_TAG}`, `hv3_${RUN_TAG}@test.lms`, 'Lê Thu Hà', ['STUDENT'], null);
  await insertTestUser(st4Id, `HV4_${RUN_TAG}`, `hv4_${RUN_TAG}@test.lms`, 'Phạm Đức Huy', ['STUDENT'], null);

  const ADMIN = await loginUser(`adm_${RUN_TAG}@test.lms`, 'TestPass123!');
  const STAFF = await loginUser(`stf_${RUN_TAG}@test.lms`, 'TestPass123!');
  const GV1 = await loginUser(`gv1_${RUN_TAG}@test.lms`, 'TestPass123!');
  const GV2 = await loginUser(`gv2_${RUN_TAG}@test.lms`, 'TestPass123!');
  const ST1 = await loginUser(`hv1_${RUN_TAG}@test.lms`, 'TestPass123!');
  const ST2 = await loginUser(`hv2_${RUN_TAG}@test.lms`, 'TestPass123!');
  const ST3 = await loginUser(`hv3_${RUN_TAG}@test.lms`, 'TestPass123!');
  const ST4 = await loginUser(`hv4_${RUN_TAG}@test.lms`, 'TestPass123!');

  console.log('======================================================================');
  console.log(` LMSPLUS — SHORT-TERM OUTCOMES TEST SUITE (${IS_PG ? 'PostgreSQL 18' : 'SQLite'})`);
  console.log('======================================================================');

  // Create Courses GRA101 (Draft -> Outcomes -> Questions/Assignments/Components -> Publish) & COM101 & EXT999 (outside curriculum)
  const c1 = expectStatus(await api('POST', '/courses', STAFF, {
    code: `GRA-${RUN_TAG}`,
    title: 'English Grammar Basic',
    subject: 'Tiếng Anh',
    department_id: deptId,
    instructor_id: gv1Id,
    status: 'DRAFT',
  }), 201);
  cleanup.courseIds.push(c1.id);

  const c2 = expectStatus(await api('POST', '/courses', STAFF, {
    code: `COM-${RUN_TAG}`,
    title: 'Communication Basic',
    subject: 'Tiếng Anh',
    department_id: deptId,
    instructor_id: gv1Id,
    status: 'DRAFT',
  }), 201);
  cleanup.courseIds.push(c2.id);

  const cOutside = expectStatus(await api('POST', '/courses', STAFF, {
    code: `EXT-${RUN_TAG}`,
    title: 'Môn ngoài khung',
    subject: 'Khác',
    department_id: deptId,
    instructor_id: gv2Id,
    status: 'DRAFT',
  }), 201);
  cleanup.courseIds.push(cOutside.id);

  // Add Chapter + Lesson to GRA & COM
  const addChapterLesson = async (courseId, titlePrefix) => {
    const ch = expectStatus(await api('POST', `/courses/${courseId}/chapters`, STAFF, { title: `${titlePrefix} Ch1` }), 201);
    const l = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, STAFF, { title: `${titlePrefix} Bài 1`, status: 'PUBLISHED' }), 201);
    return { chapterId: ch.id, lessonId: l.id };
  };
  const g1Tree = await addChapterLesson(c1.id, 'GRA');
  const g2Tree = await addChapterLesson(c2.id, 'COM');

  // ------------------------------------------------------------------ 19.1 Khai báo, Nhóm, Sao chép, Sắp xếp, Liên kết & Xóa an toàn
  let customGrpId = null;
  await t('19.1', 'CRUD danh mục nhóm chuẩn đầu ra và chặn xóa khi đang dùng', async () => {
    const grpList = expectStatus(await api('GET', '/outcome-groups', STAFF), 200);
    assert.ok(grpList.items.length >= 4, 'Starter groups seeded');
    const createdGrp = expectStatus(await api('POST', '/outcome-groups', STAFF, { name: 'Kỹ năng số Test' }), 201);
    customGrpId = createdGrp.id;
    cleanup.groupIds.push(createdGrp.id);
    const updGrp = expectStatus(await api('PATCH', `/outcome-groups/${createdGrp.id}`, STAFF, { name: 'Kỹ năng số 2026' }), 200);
    assert.equal(updGrp.name, 'Kỹ năng số 2026');
  });

  let graO1, graO2, graO3, graO4Dup, comO1, outO1;
  await t('19.1', 'Tạo chuẩn đầu ra môn học: kiểm tra ngưỡng 0–100, sinh mã CĐR ổn định, reorder & duplicate không đổi mã', async () => {
    // Reject invalid threshold > 100 or < 0
    expectStatus(await api('POST', `/courses/${c1.id}/outcomes`, STAFF, {
      name: 'Invalid threshold',
      eval_method: 'SCORE',
      pass_threshold_pct: 120,
    }), 422, 'INVALID_THRESHOLD');
    expectStatus(await api('POST', `/courses/${c1.id}/outcomes`, STAFF, {
      name: 'Invalid negative threshold',
      eval_method: 'SCORE',
      pass_threshold_pct: -5,
    }), 422, 'INVALID_THRESHOLD');

    // Create 3 outcomes (O1 SCORE omit threshold -> default 70; O2 SCORE 60%; O3 INSTRUCTOR)
    graO1 = expectStatus(await api('POST', `/courses/${c1.id}/outcomes`, STAFF, {
      name: 'Sử dụng đúng các thì cơ bản',
      eval_method: 'SCORE',
      group_id: customGrpId,
    }), 201);
    assert.equal(graO1.code, 'CĐR01');
    assert.equal(graO1.pass_threshold_pct, 70);
    assert.equal(graO1.is_required, true);

    graO2 = expectStatus(await api('POST', `/courses/${c1.id}/outcomes`, STAFF, {
      name: 'Viết câu & giải quyết bài kiểm tra tổng hợp',
      eval_method: 'SCORE',
      pass_threshold_pct: 60,
    }), 201);
    assert.equal(graO2.code, 'CĐR02');

    graO3 = expectStatus(await api('POST', `/courses/${c1.id}/outcomes`, STAFF, {
      name: 'Viết đoạn văn ngắn thực hành',
      eval_method: 'INSTRUCTOR',
      is_required: false,
    }), 201);
    assert.equal(graO3.code, 'CĐR03');
    assert.equal(graO3.pass_threshold_pct, null);
    assert.equal(graO3.is_required, false);

    // Block deleting group used by graO1
    expectStatus(await api('DELETE', `/outcome-groups/${customGrpId}`, STAFF), 409, 'OUTCOME_GROUP_IN_USE');

    // Reorder [O3, O1, O2] -> codes MUST stay CĐR03, CĐR01, CĐR02!
    const reordered = expectStatus(await api('PUT', `/courses/${c1.id}/outcomes/reorder`, STAFF, {
      ordered_ids: [graO3.id, graO1.id, graO2.id],
    }), 200);
    assert.equal(reordered.items[0].id, graO3.id);
    assert.equal(reordered.items[0].code, 'CĐR03');
    assert.equal(reordered.items[1].code, 'CĐR01');

    // Restore logical order [O1, O2, O3]
    await api('PUT', `/courses/${c1.id}/outcomes/reorder`, STAFF, { ordered_ids: [graO1.id, graO2.id, graO3.id] });

    // Duplicate graO2 -> gets CĐR04; delete CĐR04; create another -> gets CĐR05 (never collides!)
    graO4Dup = expectStatus(await api('POST', `/outcomes/${graO2.id}/duplicate`, STAFF, {}), 201);
    assert.equal(graO4Dup.code, 'CĐR04');
    expectStatus(await api('DELETE', `/outcomes/${graO4Dup.id}`, STAFF), 200);
    const graO5Temp = expectStatus(await api('POST', `/courses/${c1.id}/outcomes`, STAFF, {
      name: 'Chuẩn tạm để kiểm bộ đếm',
      eval_method: 'INSTRUCTOR',
      is_required: false,
    }), 201);
    assert.equal(graO5Temp.code, 'CĐR05');
    expectStatus(await api('DELETE', `/outcomes/${graO5Temp.id}`, STAFF), 200);

    comO1 = expectStatus(await api('POST', `/courses/${c2.id}/outcomes`, STAFF, {
      name: 'Nghe hiểu hội thoại cơ bản',
      eval_method: 'SCORE',
      pass_threshold_pct: 70,
    }), 201);
    assert.equal(comO1.code, 'CĐR01');

    outO1 = expectStatus(await api('POST', `/courses/${cOutside.id}/outcomes`, STAFF, {
      name: 'Chuẩn ngoài khung',
      eval_method: 'SCORE',
      pass_threshold_pct: 70,
    }), 201);
  });

  // Create Curriculum + add GRA101 (mandatory) & COM101 (elective)
  const curr = expectStatus(await api('POST', '/curricula', STAFF, {
    code: `CURR-${RUN_TAG}`,
    title: 'Tiếng Anh giao tiếp ngắn hạn',
    department_id: deptId,
  }), 201);
  cleanup.curriculumIds.push(curr.id);

  await api('POST', `/curricula/${curr.id}/subjects`, STAFF, { course_id: c1.id, semester_order: 1, planned_periods: 30, is_mandatory: true });
  await api('POST', `/curricula/${curr.id}/subjects`, STAFF, { course_id: c2.id, semester_order: 1, planned_periods: 15, is_mandatory: false });

  // Configure Bank Questions, Assignment Bank, Components on GRA101 BEFORE publishing course
  let q1, q2, ab1, compExam;
  await t('19.1/6', 'Liên kết nguồn đánh giá (Câu hỏi, Bài tập, Đầu điểm) qua outcome_assessment_links + mirror clo_id', async () => {
    q1 = expectStatus(await api('POST', '/banks/questions', STAFF, {
      course_id: c1.id,
      lesson_id: g1Tree.lessonId,
      node_level: 'LESSON',
      bank_scope: 'TEACHING_BANK',
      question_type: 'SINGLE_CHOICE',
      prompt: 'Chọn thì đúng cho thói quen hằng ngày',
      points: 4,
      options: [{ id: 'A', text: 'Present Simple', is_correct: true }, { id: 'B', text: 'Future Perfect', is_correct: false }],
      outcome_ids: [graO1.id],
    }), 201);
    assert.deepEqual(q1.outcome_ids, [graO1.id]);

    // Check legacy clo_id mirror
    const q1Db = await db.prepare('SELECT clo_id FROM question_bank_items WHERE id = ?').get(q1.id);
    assert.equal(q1Db.clo_id, graO1.id);

    q2 = expectStatus(await api('POST', '/banks/questions', STAFF, {
      course_id: c1.id,
      lesson_id: g1Tree.lessonId,
      node_level: 'LESSON',
      bank_scope: 'TEACHING_BANK',
      question_type: 'SINGLE_CHOICE',
      prompt: 'Chia động từ quá khứ đơn',
      points: 6,
      options: [{ id: 'A', text: 'went', is_correct: true }, { id: 'B', text: 'go', is_correct: false }],
    }), 201);

    ab1 = expectStatus(await api('POST', '/banks/assignments', STAFF, {
      course_id: c1.id,
      lesson_id: g1Tree.lessonId,
      node_level: 'LESSON',
      title: 'Bài tập viết câu',
      instructions: 'Hoàn thành bài tập viết câu',
      submission_type: 'TEXT',
      max_score: 30,
      outcome_ids: [graO2.id],
    }), 201);
    assert.deepEqual(ab1.outcome_ids, [graO2.id]);

    // Save Course Assessment Components preserving ID and linking to outcome
    const compRes = expectStatus(await api('PUT', `/courses/${c1.id}/assessment-components`, STAFF, {
      items: [
        { code: 'BT', title: 'Đầu điểm Bài tập', weight_pct: 40, source_type: 'ASSIGNMENT', is_mandatory: true },
        { code: 'KT', title: 'Đầu điểm Kiểm tra', weight_pct: 60, source_type: 'EXAM', is_mandatory: true, outcome_ids: [graO2.id] },
      ],
    }), 200);
    compExam = compRes.items.find((x) => x.code === 'KT');
    assert.ok(compExam?.id);
    assert.deepEqual(compExam.outcome_ids, [graO2.id]);
  });

  // Program Outcomes + graduation check validation
  let po1, po2;
  await t('19.1/11', 'Khai báo CĐR chương trình, chặn liên kết môn ngoài khung và validate điều kiện hoàn thành', async () => {
    // Reject turning on require_mandatory_outcomes before program outcomes exist
    expectStatus(await api('PUT', `/curricula/${curr.id}/blueprint`, STAFF, {
      graduation_criteria: { require_mandatory_outcomes: true },
    }), 422, 'OUTCOMES_REQUIRED_FOR_CRITERIA');

    // Reject linking outcome outside curriculum
    expectStatus(await api('POST', `/curricula/${curr.id}/outcomes`, STAFF, {
      name: 'Invalid link outside curriculum',
      aggregation_rule: 'ALL',
      linked_course_outcome_ids: [outO1.id],
    }), 422, 'COURSE_NOT_IN_CURRICULUM');

    po1 = expectStatus(await api('POST', `/curricula/${curr.id}/outcomes`, STAFF, {
      name: 'Sử dụng ngữ pháp & viết câu cơ bản',
      aggregation_rule: 'ALL',
      is_required: true,
      linked_course_outcome_ids: [graO1.id, graO2.id],
    }), 201);
    assert.equal(po1.code, 'CĐR01');

    po2 = expectStatus(await api('POST', `/curricula/${curr.id}/outcomes`, STAFF, {
      name: 'Kỹ năng giao tiếp hoặc viết đoạn văn',
      aggregation_rule: 'ANY',
      is_required: true,
      linked_course_outcome_ids: [graO3.id, comO1.id],
    }), 201);
    assert.equal(po2.code, 'CĐR02');

    // Now turning on require_mandatory_outcomes succeeds!
    expectStatus(await api('PUT', `/curricula/${curr.id}/blueprint`, STAFF, {
      graduation_criteria: { require_mandatory_outcomes: true },
    }), 200);
    const bpGet = expectStatus(await api('GET', `/curricula/${curr.id}/blueprint`, STAFF), 200);
    assert.equal(bpGet.curriculum.graduation_criteria.require_mandatory_outcomes, true);
  });

  // Publish c1, c2, and curriculum
  const publishCourse = async (cid) => {
    expectStatus(await api('POST', `/courses/${cid}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
    return expectStatus(await api('POST', `/courses/${cid}/lifecycle`, STAFF, { action: 'APPROVE_PUBLISH' }), 200);
  };
  await publishCourse(c1.id);
  await publishCourse(c2.id);
  expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
  const currPub = expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, STAFF, { action: 'APPROVE_PUBLISH' }), 200);

  // ------------------------------------------------------------------ 19.2 Kế thừa & cô lập phiên bản khi tạo Khóa học
  let cohort, graClass, comClass;
  await t('19.2', 'Tạo khóa học kế thừa đầy đủ chuẩn đầu ra & cô lập khi sửa khung chương trình mới', async () => {
    cohort = expectStatus(await api('POST', '/cohorts', STAFF, {
      curriculum_id: curr.id,
      curriculum_version_id: currPub.version_id,
      code: `COH-${RUN_TAG}`,
      title: 'Khóa Anh văn K01',
      status: 'DRAFT',
      start_date: '2026-09-01',
      end_date: '2026-12-30',
    }), 201);
    cleanup.cohortIds.push(cohort.id);
    for (const sc of cohort.classes || []) cleanup.classIds.push(sc.id);

    graClass = cohort.classes.find((sc) => sc.course_id === c1.id);
    comClass = cohort.classes.find((sc) => sc.course_id === c2.id);
    assert.ok(graClass && comClass, 'Cohort automatically created classes for both subjects');

    // Enroll 4 students into cohort (auto syncs into classes!)
    expectStatus(await api('POST', `/cohorts/${cohort.id}/students`, STAFF, {
      students: [st1Id, st2Id, st3Id, st4Id],
    }), 200);
    // Activate classes first so assignments/exams can run
    expectStatus(await api('PATCH', `/classes/${graClass.id}`, STAFF, { status: 'ACTIVE' }), 200);
    expectStatus(await api('PATCH', `/classes/${comClass.id}`, STAFF, { status: 'ACTIVE' }), 200);

    // Start new draft version on Curriculum & add a 3rd program outcome PO3 -> verify cohort snapshot unaffected!
    expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, STAFF, { action: 'START_NEW_VERSION' }), 200);
    expectStatus(await api('POST', `/curricula/${curr.id}/outcomes`, STAFF, {
      name: 'CĐR mới ở phiên bản tương lai',
      aggregation_rule: 'ALL',
    }), 201);

    const cohOutReport = expectStatus(await api('GET', `/cohorts/${cohort.id}/outcomes`, STAFF), 200);
    assert.equal(cohOutReport.program_outcomes.length, 2, 'Cohort keeps only original 2 outcomes despite v2 edit');

    // Publish v2 of curriculum -> before cohort starts (still DRAFT & no evals yet), sync-preview sees the 1 added outcome!
    expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
    expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, STAFF, { action: 'APPROVE_PUBLISH' }), 200);
    const syncPrev = expectStatus(await api('GET', `/cohorts/${cohort.id}/outcomes/sync-preview`, STAFF), 200);
    assert.equal(syncPrev.can_sync, true);
    assert.equal(syncPrev.diff.program_outcomes_added.length, 1);

    // Block deleting draft graO1 now because it's frozen in snapshots & cohort config!
    expectStatus(await api('POST', `/courses/${c1.id}/lifecycle`, STAFF, { action: 'START_NEW_VERSION' }), 200);
    const usage = expectStatus(await api('GET', `/outcomes/${graO1.id}/usages`, STAFF), 200);
    assert.equal(usage.can_hard_delete, false);
    expectStatus(await api('DELETE', `/outcomes/${graO1.id}`, STAFF), 409, 'OUTCOME_IN_USE');

    // Activate cohort -> sync MUST now block with 409 COHORT_OUTCOME_SYNC_BLOCKED
    expectStatus(await api('PATCH', `/cohorts/${cohort.id}`, STAFF, { status: 'ACTIVE' }), 200);
    expectStatus(await api('POST', `/cohorts/${cohort.id}/outcomes/sync-from-curriculum`, STAFF, { confirmed: true }), 409, 'COHORT_OUTCOME_SYNC_BLOCKED');
  });

  // ------------------------------------------------------------------ 19.3 Auto-Evaluation Engine, 0 vs Missing, De-duplication & Re-attempts
  let examDoubleCount, examCom, classAsg1, classExamSeparate, st2SubId;
  await t('19.3', 'Tính tự động: phân biệt 0 điểm vs chưa làm/chờ chấm, chưa đủ dữ liệu, chống cộng trùng câu hỏi/đầu điểm & thi lại', async () => {
    // 1) Create Exam1 having BOTH q1 (linked to graO1!) AND q2 (unlinked), link whole Exam1 to graO1 (tests Question->Exam dedup) AND graO2 (tests Exam->Component partial dedup keeping sibling ExamSeparate!)
    examDoubleCount = expectStatus(await api('POST', `/classes/${graClass.id}/exams`, GV1, {
      title: 'Kiểm tra Thì & Câu (De-dup test)',
      time_limit_minutes: 30,
      max_attempts: 2,
      scoring_policy: 'HIGHEST',
      status: 'PUBLISHED',
      bank_question_ids: [q1.id, q2.id],
      outcome_ids: [graO1.id, graO2.id],
    }), 201);

    // 2) Create Class Assignment from ab1 (30 pts, linked to graO2) AND Class Exam2 separate (6 pts, matched by compExam COMPONENT on graO2!) -> tests keeping sibling non-overlapping component items!
    classAsg1 = expectStatus(await api('POST', `/classes/${graClass.id}/assignments`, GV1, {
      assignment_bank_item_id: ab1.id,
      title: 'Bài tập thực hành #1',
      instructions: 'Làm bài tập',
      submission_type: 'TEXT',
      max_score: 30,
      open_at: new Date(Date.now() - 3600000).toISOString(),
      status: 'PUBLISHED',
    }), 201);

    classExamSeparate = expectStatus(await api('POST', `/classes/${graClass.id}/exams`, GV1, {
      title: 'Kiểm tra tổng hợp component',
      time_limit_minutes: 30,
      max_attempts: 2,
      scoring_policy: 'HIGHEST',
      status: 'PUBLISHED',
      bank_question_ids: [q2.id], // 6 points max
    }), 201);

    // --- Test ST1: Scores Q1 (4/4) & misses Q2 (0/6) on Exam1 (=4/10), scores 24/30 on Asg1, 6/6 on ExamSeparate
    // graO1 = 4/4 = 100% PASSED (prioritizing Q1 without double counting whole Exam1 4/10);
    // graO2 = (24 + 4 + 6) / (30 + 10 + 6) = 34 / 46 = 73.91% PASSED (deduping Exam1 out of compExam while keeping ExamSeparate)!
    const att1 = expectStatus(await api('POST', `/learn/exams/${examDoubleCount.id}/start`, ST1), 201);
    const q1ExQId = att1.attempt.questions.find((q) => q.prompt.includes('thói quen'))?.id;
    const q2ExQId = att1.attempt.questions.find((q) => q.prompt.includes('quá khứ'))?.id;
    expectStatus(await api('POST', `/learn/exam-attempts/${att1.attempt.id}/submit`, ST1, {
      answers: {
        [q1ExQId]: { selected_option_id: 'A' }, // right: 4 pts
        [q2ExQId]: { selected_option_id: 'B' }, // wrong: 0 pts (so total exam is 4/10!)
      },
    }), 200);
    // Also test ST1 re-attempt scoring 0 on Q1 on 2nd attempt -> HIGHEST policy keeps attempt 1 (4/4 = 100%), NEVER adds 4+0!
    const att1Try2 = expectStatus(await api('POST', `/learn/exams/${examDoubleCount.id}/start`, ST1), 201);
    const q1T2Id = att1Try2.attempt.questions.find((q) => q.prompt.includes('thói quen'))?.id;
    const q2T2Id = att1Try2.attempt.questions.find((q) => q.prompt.includes('quá khứ'))?.id;
    expectStatus(await api('POST', `/learn/exam-attempts/${att1Try2.attempt.id}/submit`, ST1, {
      answers: { [q1T2Id]: { selected_option_id: 'B' }, [q2T2Id]: { selected_option_id: 'B' } },
    }), 200);

    // Submit & grade Asg1 for ST1 (24/30) -> before ExamSeparate, ST1 graO2 MUST be INSUFFICIENT_DATA with provisional (24+4)/(30+10) = 70%!
    const st1Sub = expectStatus(await api('POST', `/learn/assignments/${classAsg1.id}/submit`, ST1, { submission_text: 'Bài viết câu tốt' }), 200);
    expectStatus(await api('POST', `/assignment-submissions/${st1Sub.id}/grade`, GV1, { status: 'GRADED', score: 24 }), 200);

    let midRes = expectStatus(await api('GET', `/classes/${graClass.id}/outcomes`, GV1), 200);
    const st1RowMid = midRes.rows.find((r) => r.student_id === st1Id);
    assert.equal(st1RowMid.cells[graO1.id].status, 'PASSED', 'De-dup: Q1 4/4 prioritized over full exam 4/10');
    assert.equal(st1RowMid.cells[graO1.id].computed_pct, 100);
    assert.match(st1RowMid.cells[graO1.id].config_warning || '', /tránh cộng trùng/i);
    assert.equal(st1RowMid.cells[graO2.id].status, 'INSUFFICIENT_DATA', 'Missing ExamSeparate -> INSUFFICIENT_DATA');
    assert.equal(st1RowMid.cells[graO2.id].computed_pct, 70, 'Provisional pct = 70%');
    assert.match(st1RowMid.cells[graO2.id].config_warning || '', /giữ lại 1 bài còn lại/i);

    // Now ST1 completes ExamSeparate (6/6) -> total graO2 = (24+4+6)/(30+10+6) = 73.91% -> PASSED!
    const attSep = expectStatus(await api('POST', `/learn/exams/${classExamSeparate.id}/start`, ST1), 201);
    const sepQId = attSep.attempt.questions[0].id;
    expectStatus(await api('POST', `/learn/exam-attempts/${attSep.attempt.id}/submit`, ST1, {
      answers: { [sepQId]: { selected_option_id: 'A' } },
    }), 200);

    // --- Test ST2: 0 points on Asg1 (graded!) + 0 on Exam1 + 0 on ExamSeparate -> FAILED with 0% (NOT missing!)
    const st2Sub = expectStatus(await api('POST', `/learn/assignments/${classAsg1.id}/submit`, ST2, { submission_text: 'Sai hoàn toàn' }), 200);
    st2SubId = st2Sub.id;
    expectStatus(await api('POST', `/assignment-submissions/${st2Sub.id}/grade`, GV1, { status: 'GRADED', score: 0 }), 200);
    const att2Ex1 = expectStatus(await api('POST', `/learn/exams/${examDoubleCount.id}/start`, ST2), 201);
    expectStatus(await api('POST', `/learn/exam-attempts/${att2Ex1.attempt.id}/submit`, ST2, {
      answers: {
        [att2Ex1.attempt.questions[0].id]: { selected_option_id: 'B' },
        [att2Ex1.attempt.questions[1].id]: { selected_option_id: 'B' },
      },
    }), 200);
    const att2Sep = expectStatus(await api('POST', `/learn/exams/${classExamSeparate.id}/start`, ST2), 201);
    expectStatus(await api('POST', `/learn/exam-attempts/${att2Sep.attempt.id}/submit`, ST2, {
      answers: { [att2Sep.attempt.questions[0].id]: { selected_option_id: 'B' } }, // 0/6
    }), 200);

    // --- Test ST3: Submitted Asg1 (status SUBMITTED, NOT GRADED yet!) & hasn't taken exams -> NOT_EVALUATED (never 0!)
    expectStatus(await api('POST', `/learn/assignments/${classAsg1.id}/submit`, ST3, { submission_text: 'Chờ giảng viên chấm' }), 200);

    // Check ST4: Not submitted anything -> NOT_EVALUATED
    // Verify idempotency: call recalculate 3x cleanly
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/recalculate`, GV1), 200);
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/recalculate`, GV1), 200);
    const clsAfter = expectStatus(await api('GET', `/classes/${graClass.id}/outcomes`, GV1), 200);

    const rSt1 = clsAfter.rows.find((r) => r.student_id === st1Id);
    const rSt2 = clsAfter.rows.find((r) => r.student_id === st2Id);
    const rSt3 = clsAfter.rows.find((r) => r.student_id === st3Id);
    const rSt4 = clsAfter.rows.find((r) => r.student_id === st4Id);

    assert.equal(rSt1.cells[graO2.id].status, 'PASSED');
    assert.equal(rSt1.cells[graO2.id].computed_pct, 73.91);
    assert.equal(rSt2.cells[graO2.id].status, 'FAILED');
    assert.equal(rSt2.cells[graO2.id].computed_pct, 0, 'Graded 0 points MUST compute 0% FAILED, not NOT_EVALUATED');
    assert.equal(rSt3.cells[graO2.id].status, 'NOT_EVALUATED', 'Submitted ungraded work stays NOT_EVALUATED (never 0)');
    assert.equal(rSt4.cells[graO2.id].status, 'NOT_EVALUATED');
  });

  // ------------------------------------------------------------------ 19.4 Đánh giá thủ công, Hàng loạt, Chốt, Source Drift & Mở lại
  await t('19.4', 'Đánh giá thủ công trực tiếp, hàng loạt không ghi đè ngoài ý muốn, chốt bất biến, drift alert & mở lại', async () => {
    // Reject manual override on SCORE outcome
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/evaluate`, GV1, {
      student_id: st1Id,
      outcome_id: graO1.id,
      manual_status: 'FAILED',
    }), 422, 'CANNOT_MANUALLY_OVERRIDE_AUTO_OUTCOME');

    // Manual single evaluate ST1 -> PASSED with comment
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/evaluate`, GV1, {
      student_id: st1Id,
      outcome_id: graO3.id,
      manual_status: 'PASSED',
      instructor_comment: 'Viết mạch lạc, đúng ngữ pháp',
    }), 200);

    // Bulk evaluate [st1, st2, st3] -> FAILED WITHOUT overwrite_existing -> ST1 MUST keep PASSED!
    const bulk1 = expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/evaluate`, GV1, {
      student_ids: [st1Id, st2Id, st3Id],
      outcome_id: graO3.id,
      manual_status: 'FAILED',
      overwrite_existing: false,
    }), 200);
    assert.equal(bulk1.skipped_existing_count, 1, 'ST1 skipped when overwrite_existing = false');
    assert.equal(bulk1.updated_count, 2);

    // Finalize outcomes by STAFF (note GV1 lacks outcomes.finalize!)
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/finalize`, GV1), 403, 'OUTCOME_PERMISSION_DENIED');
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/finalize`, STAFF), 200);

    // Reject manual edit after finalize
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/evaluate`, GV1, {
      student_id: st2Id,
      outcome_id: graO3.id,
      manual_status: 'PASSED',
    }), 409, 'OUTCOMES_FINALIZED');

    // Modify source score for ST2 on Asg1 AFTER finalization (from 0 -> 30) -> must keep finalized FAILED (0%) AND set has_source_drift = true!
    expectStatus(await api('POST', `/assignment-submissions/${st2SubId}/grade`, GV1, { status: 'GRADED', score: 30 }), 200);

    const driftRes = expectStatus(await api('GET', `/classes/${graClass.id}/outcomes`, GV1), 200);
    const driftedCell = driftRes.rows.find((r) => r.student_id === st2Id).cells[graO2.id];
    assert.equal(driftedCell.status, 'FAILED', 'Finalized result MUST NOT auto-overwrite on late grade change');
    assert.equal(driftedCell.computed_pct, 0);
    assert.equal(driftedCell.is_finalized, true);
    assert.equal(driftedCell.has_source_drift, true);
    assert.equal(driftedCell.drift_detail?.latest_pct, 65.22);
    assert.equal(driftedCell.drift_detail?.latest_status, 'PASSED');

    // Reopen with mandatory reason -> updates live score cleanly (30/46 = 65.22% >= 60% -> PASSED) & records REOPEN log!
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/reopen`, STAFF, { reason: '' }), 422);
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/reopen`, STAFF, { reason: 'Phúc khảo bài tập thành công' }), 200);

    const reopenedRes = expectStatus(await api('GET', `/classes/${graClass.id}/outcomes`, STAFF), 200);
    const updatedSt2Cell = reopenedRes.rows.find((r) => r.student_id === st2Id).cells[graO2.id];
    assert.equal(updatedSt2Cell.status, 'PASSED');
    assert.equal(updatedSt2Cell.computed_pct, 65.22);
    assert.equal(updatedSt2Cell.has_source_drift, false);

    const logs = expectStatus(await api('GET', `/classes/${graClass.id}/outcomes/logs`, STAFF), 200);
    assert.ok(logs.items.some((l) => l.action === 'FINALIZE'));
    assert.ok(logs.items.some((l) => l.action === 'REOPEN' && l.reason.includes('Phúc khảo')));
  });

  // ------------------------------------------------------------------ 19.5 Tổng hợp Khóa học, Ngoại lệ & Cổng học viên
  await t('19.5', 'Tổng hợp ALL vs ANY, phân biệt mẫu số thống kê, điều kiện hoàn thành & portal học viên', async () => {
    // Pass ST1 on graO1 (PASSED) & graO2 (PASSED) -> PO1 (ALL) MUST BE PASSED!
    // ST1 on graO3 (PASSED) & comO1 (NOT_EVALUATED) -> PO2 (ANY: graO3 OR comO1) MUST BE PASSED!
    // ST2 on graO1 (FAILED - 0/4 on q1) & graO2 (PASSED) -> PO1 (ALL) MUST BE FAILED (có >= 1 CĐR chưa đạt)!
    // ST3 completes ExamSeparate only -> graO2 INSUFFICIENT_DATA & graO1 NOT_EVALUATED => PO1 (ALL) = INSUFFICIENT_DATA!
    // Remove ST3 from COM101 class enrollment -> ST3 on PO2 (ANY) with graO3=FAILED & COM101 missing -> INSUFFICIENT_DATA with missing course warning!
    const att3Sep = expectStatus(await api('POST', `/learn/exams/${classExamSeparate.id}/start`, ST3), 201);
    expectStatus(await api('POST', `/learn/exam-attempts/${att3Sep.attempt.id}/submit`, ST3, {
      answers: { [att3Sep.attempt.questions[0].id]: { selected_option_id: 'A' } },
    }), 200);
    await db.prepare("UPDATE class_enrollments SET status = 'DROPPED' WHERE subject_class_id = ? AND student_id = ?").run(comClass.id, st3Id);

    const report = expectStatus(await api('GET', `/cohorts/${cohort.id}/outcomes`, STAFF), 200);
    const st1Mat = report.students.find((s) => s.student_id === st1Id);
    const st2Mat = report.students.find((s) => s.student_id === st2Id);
    const st3Mat = report.students.find((s) => s.student_id === st3Id);
    const st4Mat = report.students.find((s) => s.student_id === st4Id);

    assert.equal(st1Mat.cells[po1.id].status, 'PASSED', 'ALL: graO1 + graO2 both PASSED => PO1 PASSED');
    assert.equal(st1Mat.cells[po2.id].status, 'PASSED', 'ANY: graO3 PASSED => PO2 PASSED even though COM101 not evaluated');
    assert.equal(st1Mat.mandatory_status, 'PASSED');

    assert.equal(st2Mat.cells[po1.id].status, 'FAILED', 'ALL: graO1 FAILED + graO2 PASSED => PO1 FAILED');
    assert.equal(st3Mat.cells[po1.id].status, 'INSUFFICIENT_DATA', 'ALL: graO2 INSUFFICIENT_DATA + graO1 NOT_EVALUATED => INSUFFICIENT_DATA');
    assert.equal(st3Mat.cells[po2.id].status, 'INSUFFICIENT_DATA', 'Missing elective COM101 under ANY when GRA03 FAILED => INSUFFICIENT_DATA');
    assert.match(st3Mat.cells[po2.id].warning || '', /chưa tham gia lớp môn/i);
    assert.equal(st4Mat.cells[po1.id].status, 'NOT_EVALUATED');

    // Check dual denominator stats (PO1: ST1 PASSED, ST2 FAILED => 1 passed / 4 total = 25%, evaluated=2 => 50% evaluated!)
    const po1Stat = report.program_outcome_stats.find((s) => s.id === po1.id);
    assert.equal(po1Stat.passed_count, 1);
    assert.equal(po1Stat.total_students, 4);
    assert.equal(po1Stat.fully_evaluated_students, 2);
    assert.equal(po1Stat.pass_rate_all_pct, 25);
    assert.equal(po1Stat.pass_rate_evaluated_pct, 50);

    // Check Completion Eligibility API (§11)
    const elig = expectStatus(await api('GET', `/cohorts/${cohort.id}/outcomes/completion-check`, STAFF), 200);
    const e1 = elig.items.find((x) => x.student_id === st1Id);
    const e2 = elig.items.find((x) => x.student_id === st2Id);
    assert.equal(e1.eligible_by_outcomes, true);
    assert.equal(e1.all_mandatory_outcomes_passed, true);
    assert.equal(e1.missing_mandatory_outcomes.length, 0);
    assert.equal(e2.eligible_by_outcomes, false);
    assert.equal(e2.all_mandatory_outcomes_passed, false);
    assert.ok(e2.missing_mandatory_outcomes.length === 2);

    // Check Multi-Active Class Conflict (§17 / Adjustment §4): create a 2nd ACTIVE class for GRA in same cohort and enroll ST1
    const dupClsId = `sc_dup_${RUN_TAG}`;
    await db.prepare(
      `INSERT INTO subject_classes (id, course_id, cohort_id, class_origin, code, title, subject, instructor_name, student_count, status, department_id, created_at, updated_at)
       VALUES (?, ?, ?, 'COHORT_LINKED', ?, 'GRA Class Duplicate Conflict', 'Tiếng Anh', 'GV', 1, 'ACTIVE', ?, ?, ?)`
    ).run(dupClsId, c1.id, cohort.id, `DUP-${RUN_TAG}`, deptId, now, now);
    cleanup.classIds.push(dupClsId);
    await db.prepare(
      `INSERT INTO class_enrollments (id, subject_class_id, student_id, status, enrollment_source, enrolled_at)
       VALUES (?, ?, ?, 'ACTIVE', 'COHORT_SYNCED', ?)`
    ).run(`ce_dup_${RUN_TAG}`, dupClsId, st1Id, now);

    const conflictClsRes = expectStatus(await api('GET', `/classes/${graClass.id}/outcomes`, STAFF), 200);
    assert.equal(conflictClsRes.has_multi_class_conflicts, true);
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/finalize`, STAFF), 422, 'MULTIPLE_ACTIVE_CLASSES_CONFLICT');
    // Clean up duplicate class enrollment to keep cohort clean for next assertions
    await db.prepare('DELETE FROM class_enrollments WHERE subject_class_id = ?').run(dupClsId);

    // Student Web/App view (§12)
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/recalculate`, GV1), 200);
    const learnCoh = expectStatus(await api('GET', '/learn/outcomes', ST1), 200);
    assert.equal(learnCoh.items.length, 1);
    assert.equal(learnCoh.items[0].passed_count, 2);
    assert.equal(learnCoh.items[0].total_outcomes, 2);

    const learnCls = expectStatus(await api('GET', `/learn/classes/${graClass.id}/outcomes`, ST2), 200);
    assert.equal(learnCls.has_outcomes, true);
    assert.ok(learnCls.items.some((i) => i.code === 'CĐR01' && i.related_activities.length > 0), 'Student sees incomplete linked activity');
  });

  // ------------------------------------------------------------------ 19.6 Phân quyền, Data Scope & Dữ liệu cũ
  await t('19.6', 'Phân quyền RBAC thống nhất, cách ly phạm vi & bảo toàn dữ liệu cũ chưa cấu hình', async () => {
    // Outside-class GV2 cannot view or evaluate GV1's class outcomes
    expectStatus(await api('GET', `/classes/${graClass.id}/outcomes`, GV2), 403, 'CLASS_ACCESS_DENIED');
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/evaluate`, GV2, {
      student_id: st1Id,
      outcome_id: graO3.id,
      manual_status: 'PASSED',
    }), 403, 'OUTCOME_EVALUATE_FORBIDDEN');

    // Student ST1 cannot view instructor matrix or another student's cohort outcomes
    expectStatus(await api('GET', `/classes/${graClass.id}/outcomes`, ST1), 403, 'CLASS_ACCESS_DENIED');
    expectStatus(await api('GET', `/cohorts/${cohort.id}/outcomes`, ST1), 403, 'OUT_OF_SCOPE');

    // Legacy historical row (eval_method=NULL, pass_threshold_pct=NULL) must stay NULL -> flagged is_legacy_unconfigured
    const legacyCloId = `clo_leg_${RUN_TAG}`;
    await db.prepare(
      `INSERT INTO course_clos (id, course_id, course_version_id, code, title, description, sort_order, created_at, updated_at)
       VALUES (?, ?, NULL, 'CLO99', 'Dữ liệu cũ trước khi nâng cấp', 'Dữ liệu lịch sử', 90, ?, ?)`
    ).run(legacyCloId, cOutside.id, now, now);
    const outRes = expectStatus(await api('GET', `/courses/${cOutside.id}/outcomes`, STAFF), 200);
    const legacyDto = outRes.items.find((x) => x.id === legacyCloId);
    assert.ok(legacyDto);
    assert.equal(legacyDto.eval_method, null);
    assert.equal(legacyDto.pass_threshold_pct, null);
    assert.equal(legacyDto.is_legacy_unconfigured, true);

    // Dynamic RBAC permission enforcement: revoke outcomes.finalize from ACADEMIC_STAFF temporarily -> 403 -> restore -> 200!
    const rbacRes = expectStatus(await api('GET', '/rbac/roles', ADMIN), 200);
    const staffRole = rbacRes.roles.find((r) => r.key === 'ACADEMIC_STAFF');
    const origStaffPerms = [...staffRole.permissions];
    const withoutFinalize = origStaffPerms.filter((p) => p !== 'outcomes.finalize');
    await api('PUT', '/rbac/roles/ACADEMIC_STAFF/permissions', ADMIN, { permissions: withoutFinalize });

    const STAFF_UPDATED = await loginUser(`stf_${RUN_TAG}@test.lms`, 'TestPass123!');
    expectStatus(await api('POST', `/classes/${graClass.id}/outcomes/finalize`, STAFF_UPDATED), 403, 'OUTCOME_PERMISSION_DENIED');

    // Restore ACADEMIC_STAFF permissions cleanly
    await api('PUT', '/rbac/roles/ACADEMIC_STAFF/permissions', ADMIN, { permissions: origStaffPerms });
  });
} finally {
  // Cleanup ALL isolated test entities (critical for PG18 live DB!)
  try {
    for (const cid of cleanup.cohortIds) {
      await db.prepare('DELETE FROM outcome_evaluation_logs WHERE cohort_id = ?').run(cid);
      await db.prepare('DELETE FROM student_course_outcome_results WHERE cohort_id = ?').run(cid);
      await db.prepare('DELETE FROM cohort_outcome_configs WHERE cohort_id = ?').run(cid);
      await db.prepare('DELETE FROM program_cohorts WHERE id = ?').run(cid);
    }
    for (const scId of cleanup.classIds) {
      await db.prepare('DELETE FROM class_outcome_locks WHERE subject_class_id = ?').run(scId);
      await db.prepare('DELETE FROM subject_classes WHERE id = ?').run(scId);
    }
    for (const cuId of cleanup.curriculumIds) {
      await db.prepare('DELETE FROM curricula WHERE id = ?').run(cuId);
    }
    for (const cId of cleanup.courseIds) {
      await db.prepare('DELETE FROM outcome_assessment_links WHERE course_id = ?').run(cId);
      await db.prepare('DELETE FROM courses WHERE id = ?').run(cId);
    }
    for (const gId of cleanup.groupIds) {
      await db.prepare('DELETE FROM outcome_groups WHERE id = ?').run(gId);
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
console.log(` SUMMARY: ${passed} passed, ${failed} failed`);
console.log('======================================================================');
process.exit(failed > 0 ? 1 : 0);
