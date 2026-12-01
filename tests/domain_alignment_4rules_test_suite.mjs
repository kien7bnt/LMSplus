#!/usr/bin/env node
/**
 * LMSPLUS — DOMAIN ALIGNMENT 4 RULES END-TO-END TEST SUITE
 * Kiểm thử 4 quy tắc kiến trúc đã xác nhận:
 *  1. Môn học ↔ Khoa (N–N: 1 OWNER + N CO_TEACHING, chọn nhiều Khoa ngay khi tạo môn)
 *  2. Bộ đề kiểm tra (exam_paper_sets) + Mẫu bài kiểm tra cấp môn (course_exam_templates) + Kế thừa tự động sang Lớp môn
 *  3. Hai kho học liệu (TEACHING_BANK mặc định DRAFT + chặn xuất bản môn khi còn DRAFT; EXAM_BANK chỉ OFFICIAL mới được mở đề/giao bài đánh giá)
 *  4. Lớp môn mặc định COHORT_LINKED (yêu cầu cohort_id) vs STANDALONE (lớp ngắn hạn/chuyên đề độc lập)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `domain-alignment-4rules-${process.pid}.sqlite`);
process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-4rules-${process.pid}`);
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const { initSchemaAndSeed, invokeApi, invokeApiAsync, db } = await import('../backend/server_fallback.mjs');
await initSchemaAndSeed(true);

let passed = 0;
let failed = 0;

async function t(code, name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  [PASS] [${code}] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] [${code}] ${name}: ${err.message}`);
    if (err.stack) console.error(err.stack.split('\n').slice(1, 5).join('\n'));
  }
}

const login = async (identifier, password = '123456') => {
  const r = await invokeApi('POST', '/api/v1/elearning/auth/login', {}, { identifier, password });
  assert.equal(r.status, 200, `login ${identifier} failed: ${JSON.stringify(r.body)}`);
  return { authorization: `Bearer ${r.body.data.access_token}` };
};

const api = async (method, url, headers, body) => await invokeApiAsync(method, `/api/v1/teaching${url}`, headers, body);
const expectStatus = (r, status, errCode) => {
  assert.equal(
    r.status,
    status,
    `expected HTTP ${status}, got ${r.status}: ${JSON.stringify(r.body).slice(0, 700)}`
  );
  if (errCode) {
    const actualCode = r.body?.detail?.code || r.body?.code || r.body?.error?.code;
    assert.equal(actualCode, errCode, `expected code ${errCode}, got ${actualCode} (${JSON.stringify(r.body)})`);
  }
  return r.body?.data;
};

const ADMIN = await login('admin@lmsplus.edu.vn');

// Setup clean org hierarchy & users
let facId = '';
let deptAId = '';
let deptBId = '';
let deptCId = '';
let deptDId = '';

let gvAId = '';
let gvBId = '';
let gvDId = '';
let staffAId = '';
let hodAId = '';
let studentId = '';

let STAFF_A = null;
let GV_A = null;
let GV_B = null;
let HOD_A = null;
let STU = null;

{
  const root = expectStatus(await api('POST', '/departments', ADMIN, { code: 'UNI-4R', name: 'ĐH Kiến trúc 4R', org_type: 'ORGANIZATION' }), 201);
  const fac = expectStatus(await api('POST', '/departments', ADMIN, { code: 'FAC-4R', name: 'Khoa CNTT 4R', org_type: 'FACULTY', parent_id: root.id }), 201);
  facId = fac.id;
  const dA = expectStatus(await api('POST', '/departments', ADMIN, { code: 'BM-A-4R', name: 'Bộ môn Phần mềm', org_type: 'DEPARTMENT', parent_id: facId }), 201);
  const dB = expectStatus(await api('POST', '/departments', ADMIN, { code: 'BM-B-4R', name: 'Bộ môn Dữ liệu', org_type: 'DEPARTMENT', parent_id: facId }), 201);
  const dC = expectStatus(await api('POST', '/departments', ADMIN, { code: 'BM-C-4R', name: 'Bộ môn An toàn thông tin', org_type: 'DEPARTMENT', parent_id: facId }), 201);
  const dD = expectStatus(await api('POST', '/departments', ADMIN, { code: 'BM-D-4R', name: 'Bộ môn Ngoại ngữ (Độc lập)', org_type: 'DEPARTMENT', parent_id: facId }), 201);
  deptAId = dA.id;
  deptBId = dB.id;
  deptCId = dC.id;
  deptDId = dD.id;

  const mkUser = async (code, full_name, roles, department_id) => {
    const u = expectStatus(await api('POST', '/users', ADMIN, {
      code,
      full_name,
      email: `${code.toLowerCase()}@lmsplus.edu.vn`,
      roles,
      department_id,
      password: 'Password4R#2026',
    }), 201);
    return u;
  };

  gvAId = (await mkUser('GV4R-A', 'Giảng viên A 4R', ['INSTRUCTOR'], deptAId)).id;
  gvBId = (await mkUser('GV4R-B', 'Giảng viên B 4R', ['INSTRUCTOR'], deptBId)).id;
  gvDId = (await mkUser('GV4R-D', 'Giảng viên D 4R', ['INSTRUCTOR'], deptDId)).id;
  staffAId = (await mkUser('STF4R-A', 'Giáo vụ A 4R', ['ACADEMIC_STAFF'], deptAId)).id;
  hodAId = (await mkUser('HOD4R-A', 'Trưởng khoa A 4R', ['HEAD_OF_DEPARTMENT'], deptAId)).id;
  const stu = await mkUser('HS4R-01', 'Học viên 4R 01', ['STUDENT'], deptAId);
  studentId = stu.id;

  STAFF_A = await login('STF4R-A', 'Password4R#2026');
  GV_A = await login('GV4R-A', 'Password4R#2026');
  GV_B = await login('GV4R-B', 'Password4R#2026');
  HOD_A = await login('HOD4R-A', 'Password4R#2026');
  STU = await login('HS4R-01', 'Password4R#2026');
}

async function promoteToOfficial(assetId, submitHeaders = GV_B, approveHeaders = HOD_A, publishHeaders = ADMIN) {
  expectStatus(await api('POST', `/assets/${assetId}/workflow`, submitHeaders, { action: 'SUBMIT_REVIEW' }), 200);
  const st1 = expectStatus(await api('POST', `/assets/${assetId}/workflow`, approveHeaders, { action: 'APPROVE_STEP' }), 200);
  if (st1.workflow_status === 'REVIEW') {
    expectStatus(await api('POST', `/assets/${assetId}/workflow`, publishHeaders, { action: 'APPROVE_STEP' }), 200);
  }
  const pub = expectStatus(await api('POST', `/assets/${assetId}/workflow`, publishHeaders, { action: 'PUBLISH_OFFICIAL' }), 200);
  assert.equal(pub.workflow_status, 'OFFICIAL');
  return pub;
}

// =========================================================================
// RULE 1: MÔN HỌC <-> KHOA N-N (1 OWNER + N CO_TEACHING) & MULTI-DEPT SCOPE
// =========================================================================
let multiDeptCourseId = '';
let topic1Id = '';
let chapter1Id = '';
let lesson1Id = '';

await t('RULE1-COURSE-MULTI-DEPT', 'Tạo Môn học chọn 1 Khoa chủ quản + N Khoa phối hợp, hỗ trợ giảng viên phối hợp & scope Khung CT đa khoa', async () => {
  // Tạo môn học với OWNER = deptA, CO_TEACHING = [deptB, deptC], chọn GV từ Khoa phối hợp deptB ngay lúc tạo!
  const created = expectStatus(await api('POST', '/courses', STAFF_A, {
    code: 'SE-MULTI-101',
    title: 'Kỹ thuật Phần mềm Liên khoa',
    department_id: deptAId,
    co_teaching_department_ids: [deptBId, deptCId],
    instructor_id: gvBId,
    status: 'DRAFT',
  }), 201);
  multiDeptCourseId = created.id;
  assert.equal(created.owner_department_id, deptAId);
  assert.deepEqual([...(created.co_teaching_department_ids || [])].sort(), [deptBId, deptCId].sort());
  const relTypes = new Set((created.department_relations || []).map((r) => `${r.department_id}:${r.relation_type}`));
  assert.ok(relTypes.has(`${deptAId}:OWNER`));
  assert.ok(relTypes.has(`${deptBId}:CO_TEACHING`));
  assert.ok(relTypes.has(`${deptCId}:CO_TEACHING`));

  // Cập nhật chỉ còn deptB phối hợp
  const updated = expectStatus(await api('PATCH', `/courses/${multiDeptCourseId}`, STAFF_A, {
    co_teaching_department_ids: [deptBId],
  }), 200);
  assert.deepEqual(updated.co_teaching_department_ids, [deptBId]);

  // STAFF_A mở lớp STANDALONE: được phép phân công gvB (thuộc khoa phối hợp deptB), từ chối gvD (thuộc deptD không liên quan -> 403)
  expectStatus(await api('POST', '/classes', STAFF_A, {
    code: 'CLS-REJECT-D',
    title: 'Lớp sai khoa GV D',
    course_id: multiDeptCourseId,
    class_origin: 'STANDALONE',
    standalone_reason: 'Test scope GV',
    instructor_id: gvDId,
  }), 403, 'OUT_OF_SCOPE');

  const clsCo = expectStatus(await api('POST', '/classes', STAFF_A, {
    code: 'CLS-CO-B',
    title: 'Lớp GV phối hợp khoa B',
    course_id: multiDeptCourseId,
    class_origin: 'STANDALONE',
    standalone_reason: 'Lớp chuyên đề liên khoa',
    instructor_id: gvBId,
    status: 'ACTIVE',
  }), 201);
  assert.equal(clsCo.class_origin, 'STANDALONE');

  // Cấp kiêm nhiệm deptD cho staffA -> staffA phải thấy Khung CT của deptD qua GET /curricula
  const currD = expectStatus(await api('POST', '/curricula', ADMIN, {
    code: 'CURR-D-4R',
    title: 'Khung Ngoại ngữ Dept D',
    department_id: deptDId,
  }), 201);
  const beforeList = expectStatus(await api('GET', '/curricula?page_size=100', STAFF_A), 200);
  assert.ok(!beforeList.items.some((x) => x.id === currD.id));

  expectStatus(await api('PUT', `/users/${staffAId}/memberships`, ADMIN, {
    items: [
      { department_id: deptAId, membership_type: 'PRIMARY', position_title: 'Giáo vụ chính' },
      { department_id: deptDId, membership_type: 'CONCURRENT', position_title: 'Giáo vụ kiêm nhiệm' },
    ],
  }), 200);
  const STAFF_A_REFRESH = await login('STF4R-A', 'Password4R#2026');
  const afterList = expectStatus(await api('GET', '/curricula?page_size=100', STAFF_A_REFRESH), 200);
  assert.ok(afterList.items.some((x) => x.id === currD.id), 'Nhân sự kiêm nhiệm đa khoa phải thấy Khung CT của cả các khoa kiêm nhiệm');
  STAFF_A = STAFF_A_REFRESH;
});

// Chuẩn bị cấu trúc Chủ đề -> Chương -> Bài học cho SE-MULTI-101
{
  const t1 = expectStatus(await api('POST', `/courses/${multiDeptCourseId}/topics`, ADMIN, { code: 'TP1', title: 'Chủ đề 1: Nền tảng' }), 201);
  topic1Id = t1.id;
  const ch1 = expectStatus(await api('POST', `/courses/${multiDeptCourseId}/chapters`, ADMIN, { title: 'Chương 1: Kiến trúc', topic_id: topic1Id }), 201);
  chapter1Id = ch1.id;
  const ls1 = expectStatus(await api('POST', `/chapters/${chapter1Id}/lessons`, ADMIN, { title: 'Bài 1: Domain Driven Design', duration_minutes: 45 }), 201);
  lesson1Id = ls1.id;

  const rev = (await db.prepare('SELECT working_draft_revision FROM lessons WHERE id = ?').get(lesson1Id)).working_draft_revision;
  expectStatus(await api('PUT', `/lessons/${lesson1Id}/content`, ADMIN, {
    base_revision: rev,
    blocks: [{ id: 'blk_r_1', block_type: 'paragraph', sort_order: 1, content: { text: 'Nội dung bài học DDD chuẩn.' } }],
  }), 200);
  expectStatus(await api('POST', `/lessons/${lesson1Id}/publish`, ADMIN, {}), 200);
}

// =========================================================================
// RULE 3: KHO GIẢNG DẠY & KHO THI — WORKFLOW CHẶT CHẼ + PUBLISH GATE + LOCK
// =========================================================================
let teachingDraftResAssetId = '';
let officialExamQ1Id = '';
let officialExamQ2Id = '';
let officialPaperSetId = '';
let officialExamAsgId = '';
let officialTeachingAsgId = '';
let standaloneClassForExamId = '';

await t('RULE3-DUAL-BANKS-GATES', 'Teaching Bank mặc định DRAFT + gắn bài đang soạn + Publish Gate 422 + Lock sửa khi qua DRAFT + Exam Bank OFFICIAL Gate', async () => {
  // 1. Teaching Bank mặc định DRAFT cho question, assignment, resource & import (GV_B thuộc Khoa phối hợp & phụ trách môn học)
  const tbQ = expectStatus(await api('POST', '/banks/questions', GV_B, {
    course_id: multiDeptCourseId,
    lesson_id: lesson1Id,
    bank_scope: 'TEACHING_BANK',
    question_type: 'TRUE_FALSE',
    difficulty: 'EASY',
    prompt: 'Câu hỏi luyện tập mặc định Bản nháp',
    answer_key: { boolean_answer: true },
  }), 201);
  assert.equal(tbQ.workflow_status, 'DRAFT');

  const tbImp = expectStatus(await api('POST', '/banks/questions/import', GV_B, {
    lesson_id: lesson1Id,
    node_level: 'LESSON',
    items: [{ question_type: 'TRUE_FALSE', difficulty: 'MEDIUM', prompt: 'Import câu hỏi mặc định DRAFT', answer_key: { boolean_answer: false } }],
  }), 201);
  assert.equal(tbImp.imported_count, 1);

  const tbRes = expectStatus(await api('POST', '/banks/resources', GV_B, {
    lesson_id: lesson1Id,
    title: 'Slide bài giảng DDD (Bản nháp)',
    url: 'https://example.org/ddd-slides.pdf',
    usage_type: 'MANDATORY',
  }), 201);
  assert.equal(tbRes.workflow_status, 'DRAFT');
  teachingDraftResAssetId = tbRes.asset_id;

  const tbAsg = expectStatus(await api('POST', '/banks/assignments', GV_B, {
    lesson_id: lesson1Id,
    title: 'Bài tập thực hành Bài 1',
    instructions: 'Phân tích Bounded Context của hệ thống LMS.',
    max_score: 10,
    relative_due_days: 3,
  }), 201);
  assert.equal(tbAsg.workflow_status, 'DRAFT');

  // Cho phép gắn tài nguyên Nháp vào bài học đang soạn (POST /assets/:id/links)
  const indepDraftRes = expectStatus(await api('POST', '/assets', GV_B, {
    bank_scope: 'TEACHING_BANK',
    asset_kind: 'RESOURCE',
    course_id: multiDeptCourseId,
    title: 'Tài liệu bổ trợ Nháp gắn vào bài đang soạn',
    url: 'https://example.org/draft-handbook',
  }), 201);
  assert.equal(indepDraftRes.workflow_status, 'DRAFT');
  expectStatus(await api('POST', `/assets/${indepDraftRes.id}/links`, GV_B, {
    lesson_id: lesson1Id,
    resource_role: 'REFERENCE',
    usage_type: 'REFERENCE',
  }), 200);

  // Chặn ban hành môn học khi còn học liệu DRAFT (cả POST /status -> PUBLISHED & lifecycle APPROVE_PUBLISH)
  expectStatus(
    await api('POST', `/courses/${multiDeptCourseId}/status`, ADMIN, { status: 'PUBLISHED' }),
    422,
    'COURSE_HAS_UNOFFICIAL_ASSETS'
  );
  expectStatus(await api('POST', `/courses/${multiDeptCourseId}/lifecycle`, GV_B, { action: 'SUBMIT_REVIEW' }), 200);
  const blockedLifecycleRaw = await api('POST', `/courses/${multiDeptCourseId}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v2026.1' });
  expectStatus(blockedLifecycleRaw, 422, 'COURSE_HAS_UNOFFICIAL_ASSETS');
  assert.ok(Array.isArray(blockedLifecycleRaw.body?.detail?.unofficial_assets) && blockedLifecycleRaw.body.detail.unofficial_assets.length >= 3);

  // Khóa sửa trực tiếp PATCH /banks/* ngay khi tài nguyên rời khỏi DRAFT
  expectStatus(await api('POST', `/assets/${tbAsg.asset_id}/workflow`, GV_B, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(
    await api('PATCH', `/banks/assignments/${tbAsg.id}`, GV_B, { title: 'Sửa trái phép khi đang REVIEW' }),
    409,
    'ASSET_LOCKED_CREATE_NEW_VERSION'
  );

  // Duyệt Chính thức toàn bộ học liệu gắn vào môn học (tbQ, tbImp, tbRes, tbAsg, indepDraftRes)
  const tbQuestionsList = expectStatus(await api('GET', `/banks/questions?course_id=${multiDeptCourseId}&bank_scope=TEACHING_BANK`, GV_B), 200);
  for (const qItem of tbQuestionsList.items) {
    if (qItem.asset_id && qItem.workflow_status !== 'OFFICIAL') {
      await promoteToOfficial(qItem.asset_id);
    }
  }
  await promoteToOfficial(teachingDraftResAssetId);
  expectStatus(await api('POST', `/assets/${tbAsg.asset_id}/workflow`, HOD_A, { action: 'APPROVE_STEP' }), 200);
  expectStatus(await api('POST', `/assets/${tbAsg.asset_id}/workflow`, ADMIN, { action: 'PUBLISH_OFFICIAL' }), 200);
  officialTeachingAsgId = tbAsg.id;
  await promoteToOfficial(indepDraftRes.id);

  // Công bố môn học phải THÀNH CÔNG sau khi mọi học liệu gắn kèm đã OFFICIAL!
  const pubCrs = expectStatus(await api('POST', `/courses/${multiDeptCourseId}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v2026.1' }), 200);
  assert.equal(pubCrs.lifecycle_status, 'PUBLISHED');

  // 2. EXAM_BANK: hỗ trợ ASSIGNMENT & kiểm soát nghiêm ngặt OFFICIAL + chặn bypass bank_question_id + prompt
  const exAsg = expectStatus(await api('POST', '/banks/assignments', GV_B, {
    course_id: multiDeptCourseId,
    bank_scope: 'EXAM_BANK',
    title: 'Bài tập lớn Đánh giá cuối kỳ',
    instructions: 'Thiết kế hệ thống phân tán và nộp báo cáo.',
    submission_type: 'MIXED',
    max_score: 20,
  }), 201);
  assert.equal(exAsg.bank_scope, 'EXAM_BANK');
  assert.equal(exAsg.workflow_status, 'DRAFT');

  const exAsg2 = expectStatus(await api('POST', '/assets', GV_B, {
    bank_scope: 'EXAM_BANK',
    asset_kind: 'ASSIGNMENT',
    course_id: multiDeptCourseId,
    title: 'Đồ án giữa kỳ Kho Thi',
    instructions: 'Trình bày kiến trúc Microservices.',
    max_score: 15,
  }), 201);
  assert.equal(exAsg2.bank_scope, 'EXAM_BANK');
  assert.equal(exAsg2.asset_kind, 'ASSIGNMENT');
  assert.equal(exAsg2.workflow_status, 'DRAFT');

  // Tạo 2 câu hỏi Exam Bank: q1 để DRAFT/APPROVED kiểm tra chặn, sau đó đưa q1 & q2 lên OFFICIAL
  const q1 = expectStatus(await api('POST', '/banks/questions', GV_B, {
    course_id: multiDeptCourseId,
    bank_scope: 'EXAM_BANK',
    question_type: 'TRUE_FALSE',
    difficulty: 'HARD',
    prompt: 'Câu hỏi thi 1 chuẩn Exam Bank',
    points: 1,
    answer_key: { boolean_answer: true },
  }), 201);
  officialExamQ1Id = q1.id;

  const q2 = expectStatus(await api('POST', '/banks/questions', GV_B, {
    course_id: multiDeptCourseId,
    bank_scope: 'EXAM_BANK',
    question_type: 'SINGLE_CHOICE',
    difficulty: 'VERY_HARD',
    prompt: 'Câu hỏi thi 2 mức Rất khó',
    points: 2,
    options: [
      { id: 'A', text: 'Đáp án đúng', is_correct: true },
      { id: 'B', text: 'Đáp án sai', is_correct: false },
    ],
  }), 201);
  officialExamQ2Id = q2.id;

  // Mở 1 lớp STANDALONE trống để kiểm tra các lệnh bị từ chối khi tài nguyên Kho Thi chưa OFFICIAL
  const clsGate = expectStatus(await api('POST', '/classes', ADMIN, {
    code: 'CLS-GATE-4R',
    title: 'Lớp kiểm thử cổng Kho Thi',
    course_id: multiDeptCourseId,
    class_origin: 'STANDALONE',
    standalone_reason: 'Kiểm thử Rule 3 Exam Gate',
    instructor_id: gvAId,
  }), 201);
  standaloneClassForExamId = clsGate.id;

  // Chặn giao bài tập Kho Thi khi đang DRAFT
  expectStatus(await api('POST', `/classes/${standaloneClassForExamId}/assignments`, ADMIN, {
    assignment_bank_item_id: exAsg.id,
    status: 'PUBLISHED',
  }), 422, 'EXAM_ASSIGNMENT_NOT_OFFICIAL');

  // Duyệt q1 qua 2 cấp tới APPROVED (chưa OFFICIAL) -> vẫn bị chặn cả bank_question_ids lẫn bypass inline { bank_question_id, prompt }!
  expectStatus(await api('POST', `/assets/${q1.asset_id}/workflow`, GV_B, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/assets/${q1.asset_id}/workflow`, HOD_A, { action: 'APPROVE_STEP' }), 200);
  const q1Approved = expectStatus(await api('POST', `/assets/${q1.asset_id}/workflow`, ADMIN, { action: 'APPROVE_STEP' }), 200);
  assert.equal(q1Approved.workflow_status, 'APPROVED');

  expectStatus(await api('POST', `/classes/${standaloneClassForExamId}/exams`, ADMIN, {
    title: 'Đề bị chặn vì câu mới APPROVED',
    bank_question_ids: [q1.id],
    status: 'PUBLISHED',
  }), 422, 'EXAM_QUESTION_NOT_OFFICIAL');

  expectStatus(await api('POST', `/classes/${standaloneClassForExamId}/exams`, ADMIN, {
    title: 'Đề cố tình bypass bằng prompt + bank_question_id',
    questions: [{ bank_question_id: q1.id, question_type: 'TRUE_FALSE', prompt: 'Lách luật', points: 5 }],
    status: 'PUBLISHED',
  }), 422, 'EXAM_QUESTION_NOT_OFFICIAL');

  // Công bố OFFICIAL cho q1, q2, exAsg -> sau đó sử dụng phải THÀNH CÔNG
  expectStatus(await api('POST', `/assets/${q1.asset_id}/workflow`, ADMIN, { action: 'PUBLISH_OFFICIAL' }), 200);
  await promoteToOfficial(q2.asset_id);
  await promoteToOfficial(exAsg.asset_id);
  officialExamAsgId = exAsg.id;

  const okAsg = expectStatus(await api('POST', `/classes/${standaloneClassForExamId}/assignments`, ADMIN, {
    assignment_bank_item_id: officialExamAsgId,
    status: 'PUBLISHED',
  }), 201);
  assert.equal(okAsg.assignment_bank_item_id, officialExamAsgId);
});

// =========================================================================
// RULE 2 & RULE 4: PAPER SETS, COURSE TEMPLATES, AUTO-INHERITANCE, LESSON BUNDLE & STANDALONE VS COHORT_LINKED
// =========================================================================
await t('RULE4-CLASS-ORIGIN', 'Lớp môn mặc định COHORT_LINKED (yêu cầu cohort_id), hỗ trợ STANDALONE & lọc GET /classes?class_origin=', async () => {
  // Mặc định thiếu cohort_id -> 422 COHORT_REQUIRED_FOR_LINKED_CLASS
  expectStatus(await api('POST', '/classes', ADMIN, {
    code: 'CLS-NO-COHORT',
    title: 'Lớp thiếu cohort_id mặc định',
    course_id: multiDeptCourseId,
    instructor_id: gvAId,
  }), 422, 'COHORT_REQUIRED_FOR_LINKED_CLASS');

  // Standalone với lý do rõ ràng -> 201, cohort_id = null, class_origin = STANDALONE
  const st = expectStatus(await api('POST', '/classes', ADMIN, {
    code: 'CLS-STD-ONLY',
    title: 'Lớp chuyên đề Ngắn hạn',
    course_id: multiDeptCourseId,
    class_origin: 'STANDALONE',
    standalone_reason: 'Chuyên đề thực chiến cuối tuần',
    instructor_id: gvAId,
  }), 201);
  assert.equal(st.class_origin, 'STANDALONE');
  assert.equal(st.cohort_id, null);
  assert.equal(st.standalone_reason, 'Chuyên đề thực chiến cuối tuần');

  const filteredStandalone = expectStatus(await api('GET', `/classes?course_id=${multiDeptCourseId}&class_origin=STANDALONE`, ADMIN), 200);
  assert.ok(filteredStandalone.items.some((c) => c.id === st.id));
  assert.ok(filteredStandalone.items.every((c) => c.class_origin === 'STANDALONE'));
});

await t('RULE2-PAPER-SETS-TEMPLATES-INHERITANCE', 'Tạo Bộ đề & Mẫu kiểm tra cấp môn -> Tự kế thừa sang Lớp môn & Cohort + Hiển thị trong Studio/Student', async () => {
  // 1. Tạo Bộ đề kiểm tra với custom points = 3.5 (khác với qb.points = 1)
  const psDraft = expectStatus(await api('POST', '/exam-bank/paper-sets', GV_B, {
    course_id: multiDeptCourseId,
    code: 'PS-4R-01',
    title: 'Bộ đề chuẩn DDD 01',
    duration_minutes: 60,
    pass_score_pct: 65,
    questions: [
      { bank_question_id: officialExamQ1Id, points: 3.5 },
      { bank_question_id: officialExamQ2Id, points: 6.5 },
    ],
  }), 201);
  assert.equal(psDraft.workflow_status, 'DRAFT');
  assert.equal(psDraft.total_questions, 2);
  assert.equal(psDraft.total_points, 10);
  officialPaperSetId = psDraft.id;

  // Chặn dùng Bộ đề chưa OFFICIAL để mở kỳ thi lớp
  expectStatus(await api('POST', `/classes/${standaloneClassForExamId}/exams`, ADMIN, {
    title: 'Đề thi dùng Bộ đề DRAFT',
    paper_set_id: officialPaperSetId,
    status: 'PUBLISHED',
  }), 422, 'EXAM_PAPER_SET_NOT_OFFICIAL');

  // Tạo Ma trận đề -> Blueprint -> Sinh Bộ đề từ Blueprint
  const bp = expectStatus(await api('POST', '/exam-bank/blueprints', GV_B, {
    course_id: multiDeptCourseId,
    code: 'BP-4R-01',
    title: 'Ma trận chuẩn DDD',
    duration_minutes: 30,
    rules: [{ difficulty: 'HARD', question_count: 1, points_per_question: 4 }],
  }), 201);
  const psFromBp = expectStatus(await api('POST', `/exam-bank/blueprints/${bp.id}/create-paper-set`, GV_B, {
    title: 'Bộ đề sinh từ Ma trận BP-4R-01',
  }), 201);
  assert.equal(psFromBp.workflow_status, 'DRAFT');
  assert.equal(psFromBp.total_questions, 1);

  // Duyệt OFFICIAL cho psDraft
  await promoteToOfficial(psDraft.asset_id);

  // 2. Tạo 2 Mẫu bài kiểm tra cấp môn học: 1 cấp COURSE gắn Bộ đề PS-4R-01, 1 cấp LESSON gắn câu hỏi OFFICIAL
  const tplCourse = expectStatus(await api('POST', `/courses/${multiDeptCourseId}/exam-templates`, ADMIN, {
    title: 'Kiểm tra tổng kết chuẩn (Bộ đề PS-4R-01)',
    scope_type: 'COURSE',
    paper_set_id: officialPaperSetId,
    time_limit_minutes: 60,
    max_attempts: 2,
    pass_score_pct: 65,
  }), 201);
  const tplLesson = expectStatus(await api('POST', `/courses/${multiDeptCourseId}/exam-templates`, ADMIN, {
    title: 'Quiz cuối Bài 1 DDD (Chuẩn môn)',
    scope_type: 'LESSON',
    lesson_id: lesson1Id,
    question_ids: [officialExamQ1Id],
    time_limit_minutes: 15,
    max_attempts: 3,
    pass_score_pct: 50,
  }), 201);
  assert.ok(tplCourse.id && tplLesson.id);

  // 3. Tạo Lớp môn mới (STANDALONE) -> PHẢI TỰ KẾ THỪA 2 mẫu đề kiểm tra & các bài tập OFFICIAL ở trạng thái DRAFT
  const autoCls = expectStatus(await api('POST', '/classes', ADMIN, {
    code: 'CLS-AUTO-4R',
    title: 'Lớp tự kế thừa mẫu môn học',
    course_id: multiDeptCourseId,
    class_origin: 'STANDALONE',
    standalone_reason: 'Kiểm thử tự kế thừa mẫu',
    instructor_id: gvAId,
    status: 'ACTIVE',
  }), 201);

  const inheritedExams = expectStatus(await api('GET', `/classes/${autoCls.id}/exams`, ADMIN), 200);
  const courseExam = inheritedExams.items.find((e) => e.source_template_id === tplCourse.id);
  const lessonExam = inheritedExams.items.find((e) => e.source_template_id === tplLesson.id);
  assert.ok(courseExam, 'Lớp mới phải tự kế thừa mẫu bài kiểm tra cấp Môn');
  assert.ok(lessonExam, 'Lớp mới phải tự kế thừa mẫu bài kiểm tra cấp Bài học');
  assert.equal(courseExam.status, 'DRAFT', 'Mẫu kế thừa mặc định ở trạng thái DRAFT để lớp cấu hình lịch mở/đóng');
  assert.equal(courseExam.paper_set_id, officialPaperSetId);
  assert.equal(courseExam.total_points, 10, 'Phải bảo toàn điểm từng câu set_points (3.5 + 6.5 = 10), không bị qb.points (1 + 2) ghi đè!');

  const inheritedAsgs = expectStatus(await api('GET', `/classes/${autoCls.id}/assignments`, ADMIN), 200);
  const lessonAsg = inheritedAsgs.items.find((a) => a.assignment_bank_item_id === officialTeachingAsgId);
  assert.ok(lessonAsg, 'Lớp mới phải tự kế thừa bài tập OFFICIAL của môn học');
  assert.equal(lessonAsg.status, 'DRAFT');

  // Đồng bộ lại phải idempotent (0 tạo trùng)
  const resync = expectStatus(await api('POST', `/classes/${autoCls.id}/sync-templates`, ADMIN, {}), 200);
  assert.equal(resync.exams_inherited, 0);
  assert.equal(resync.assignments_inherited, 0);

  // Lớp cấu hình lịch mở/đóng & xuất bản bài kiểm tra + bài tập gắn bài học
  const pubLessonExam = expectStatus(await api('PATCH', `/exams/${lessonExam.id}`, ADMIN, {
    open_at: '2026-01-01T00:00:00Z',
    close_at: '2027-12-31T23:59:59Z',
    status: 'PUBLISHED',
  }), 200);
  assert.equal(pubLessonExam.status, 'PUBLISHED');

  const pubLessonAsg = expectStatus(await api('PATCH', `/assignments/${lessonAsg.id}`, ADMIN, {
    due_at: '2027-12-31T23:59:59Z',
    status: 'PUBLISHED',
  }), 200);
  assert.equal(pubLessonAsg.status, 'PUBLISHED');

  // 4. Tạo Khung CT (PUBLISHED) + Lớp khóa học -> Sinh lớp môn từ Cohort cũng tự kế thừa + class_origin = COHORT_LINKED
  const curr = expectStatus(await api('POST', '/curricula', ADMIN, {
    code: 'CURR-AUTO-4R',
    title: 'Khung CT Kiểm thử Auto Inherit',
    department_id: deptAId,
  }), 201);
  expectStatus(await api('POST', `/curricula/${curr.id}/subjects`, ADMIN, {
    course_id: multiDeptCourseId,
    is_mandatory: true,
    planned_periods: 30,
  }), 201);
  expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v2026.1' }), 200);

  const coh = expectStatus(await api('POST', '/cohorts', ADMIN, {
    curriculum_id: curr.id,
    code: 'COH-AUTO-4R',
    title: 'Khóa K2026 Kiểm thử Kế thừa',
    status: 'ACTIVE',
    start_date: '2026-09-01',
    end_date: '2027-06-01',
    instructor_overrides: { [multiDeptCourseId]: gvAId },
  }), 201);
  expectStatus(await api('POST', `/cohorts/${coh.id}/generate-classes`, ADMIN, {
    instructor_overrides: { [multiDeptCourseId]: gvAId },
  }), 201);
  const cohClasses = expectStatus(await api('GET', `/classes?course_id=${multiDeptCourseId}&class_origin=COHORT_LINKED`, ADMIN), 200);
  const cohCls = cohClasses.items.find((c) => c.cohort_id === coh.id);
  assert.ok(cohCls, 'Cohort phải sinh lớp môn có class_origin = COHORT_LINKED');
  assert.equal(cohCls.class_origin, 'COHORT_LINKED');
  const cohClsExams = expectStatus(await api('GET', `/classes/${cohCls.id}/exams`, ADMIN), 200);
  assert.ok(cohClsExams.items.some((e) => e.source_template_id === tplCourse.id), 'Lớp sinh từ Cohort phải tự kế thừa mẫu đề kiểm tra');

  // 5. Ghi danh học viên vào autoCls & kiểm tra linked_assets + lesson_assignments + lesson_exams trên 3 bề mặt (Mode A, Mode B, Student Player)
  expectStatus(await api('POST', `/classes/${autoCls.id}/students`, ADMIN, { students: [studentId] }), 200);

  const modeA = expectStatus(await api('GET', `/lessons/${lesson1Id}`, GV_B), 200);
  assert.ok(Array.isArray(modeA.linked_assets) && modeA.linked_assets.length >= 1, 'Mode A Studio phải hiển thị linked_assets');

  const modeB = expectStatus(await api('GET', `/studio/classes/${autoCls.id}/lessons/${lesson1Id}`, GV_A), 200);
  assert.ok(Array.isArray(modeB.linked_assets) && modeB.linked_assets.length >= 1, 'Mode B Studio phải hiển thị linked_assets');
  assert.ok(modeB.lesson_assignments.some((a) => a.id === lessonAsg.id), 'Mode B Studio phải hiển thị lesson_assignments');
  assert.ok(modeB.lesson_exams.some((e) => e.id === lessonExam.id), 'Mode B Studio phải hiển thị lesson_exams');

  const stuLesson = expectStatus(await api('GET', `/learn/classes/${autoCls.id}/lessons/${lesson1Id}`, STU), 200);
  assert.ok(Array.isArray(stuLesson.linked_assets) && stuLesson.linked_assets.length >= 1, 'Student Lesson Player phải hiển thị linked_assets');
  assert.ok(stuLesson.lesson_assignments.some((a) => a.id === lessonAsg.id), 'Student Lesson Player phải hiển thị bài tập của bài học');
  assert.ok(stuLesson.lesson_exams.some((e) => e.id === lessonExam.id), 'Student Lesson Player phải hiển thị bài kiểm tra của bài học');
});

console.log('----------------------------------------------------------------------');
console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
if (failed > 0) process.exit(1);
