#!/usr/bin/env node
/**
 * LMSPLUS — EDUMATE BANKS, 2D MATRIX, VARIANTS & ANTI-COLLISION TEST SUITE
 * Kiểm thử toàn bộ tính năng nâng cấp từ EduMate:
 *  1. Cây thư mục 2 Kho tách biệt (TEACHING_BANK vs EXAM_BANK) + lọc calibration_status
 *  2. Quét trùng lặp câu hỏi (check-duplicates) + Thao tác hàng loạt (bulk-action + khóa bản OFFICIAL)
 *  3. Thống kê tồn kho Kho Thi (GET /exam-bank/inventory) theo 4 mức độ x 2 hình thức x Chủ đề/Chương/CLO
 *  4. Ma trận đề thi 2D (validate, create, update, preview-generate chính xác từng ô)
 *  5. Sinh nhiều Mã đề (chặn 422 khi DRAFT, cho phép khi OFFICIAL, đảo câu & đảo phương án A/B/C/D) + Mô phỏng Overlap
 *  6. Kỳ thi lớp chế độ Question Pool chống trùng + đảo đáp án + F5 idempotent + Tự động cập nhật Định cỡ câu hỏi sau chấm
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `edumate-suite-${process.pid}.sqlite`);
process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-edumate-${process.pid}`);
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

let deptId = '';
let deptOtherId = '';
let gvId = '';
let gvOtherId = '';
let stu1Id = '';
let stu2Id = '';
let GV = null;
let HOD = null;
let STAFF = null;
let STU1 = null;
let STU2 = null;

{
  const fac = expectStatus(await api('POST', '/departments', ADMIN, { code: 'FAC-EDM', name: 'Khoa Khảo thí EduMate', org_type: 'FACULTY' }), 201);
  const d1 = expectStatus(await api('POST', '/departments', ADMIN, { code: 'BM-EDM1', name: 'Bộ môn Toán Ứng dụng', org_type: 'DEPARTMENT', parent_id: fac.id }), 201);
  const d2 = expectStatus(await api('POST', '/departments', ADMIN, { code: 'BM-EDM2', name: 'Bộ môn Vật lý Riêng', org_type: 'DEPARTMENT', parent_id: fac.id }), 201);
  deptId = d1.id;
  deptOtherId = d2.id;

  const mkUser = async (code, full_name, roles, department_id) => {
    return expectStatus(await api('POST', '/users', ADMIN, {
      code,
      full_name,
      email: `${code.toLowerCase()}@lmsplus.edu.vn`,
      roles,
      department_id,
      password: 'PasswordEdm#2026',
    }), 201);
  };

  gvId = (await mkUser('GV-EDM', 'Giảng viên EduMate', ['INSTRUCTOR'], deptId)).id;
  gvOtherId = (await mkUser('GV-EDM2', 'Giảng viên Vật lý', ['INSTRUCTOR'], deptOtherId)).id;
  await mkUser('HOD-EDM', 'Trưởng bộ môn EduMate', ['HEAD_OF_DEPARTMENT'], deptId);
  await mkUser('STF-EDM', 'Phòng Khảo thí EduMate', ['ACADEMIC_STAFF'], deptId);
  stu1Id = (await mkUser('HS-EDM1', 'Học viên Một', ['STUDENT'], deptId)).id;
  stu2Id = (await mkUser('HS-EDM2', 'Học viên Hai', ['STUDENT'], deptId)).id;

  GV = await login('GV-EDM', 'PasswordEdm#2026');
  HOD = await login('HOD-EDM', 'PasswordEdm#2026');
  STAFF = await login('STF-EDM', 'PasswordEdm#2026');
  STU1 = await login('HS-EDM1', 'PasswordEdm#2026');
  STU2 = await login('HS-EDM2', 'PasswordEdm#2026');
}

const approveAssetToOfficial = async (assetId) => {
  expectStatus(await api('POST', `/assets/${assetId}/workflow`, GV, { action: 'SUBMIT_REVIEW' }), 200);
  const step1 = expectStatus(await api('POST', `/assets/${assetId}/workflow`, HOD, { action: 'APPROVE_STEP', comment: 'Đạt chuyên môn' }), 200);
  let curStatus = step1.workflow_status;
  if (curStatus === 'REVIEW') {
    const step2 = expectStatus(await api('POST', `/assets/${assetId}/workflow`, STAFF, { action: 'APPROVE_STEP', comment: 'Đạt khảo thí' }), 200);
    curStatus = step2.workflow_status;
  }
  if (curStatus === 'APPROVED') {
    const pub = expectStatus(await api('POST', `/assets/${assetId}/workflow`, STAFF, { action: 'PUBLISH_OFFICIAL', comment: 'Công bố Chính thức' }), 200);
    curStatus = pub.workflow_status;
  }
  assert.equal(curStatus, 'OFFICIAL', `Asset ${assetId} failed to reach OFFICIAL (got ${curStatus})`);
};

let courseId = '';
let topic1Id = '';
let chapter1Id = '';
let lesson1Id = '';
let clo1Id = '';
let otherCourseId = '';

const examMcqOfficialIds = [];
let examEssayOfficialId = '';
let examDraftId = '';
let examDraftAssetId = '';
let teachingQuestionId = '';
let teachingQuestionAssetId = '';
let blueprintId = '';
let paperSetId = '';
let classId = '';

console.log('\n=== EDUMATE BANKS, 2D MATRIX, VARIANTS & ANTI-COLLISION TEST SUITE ===');

await t('EDM-01', 'Tạo Môn học, Cây 4 cấp, CLO và tách biệt 2 Kho trong /banks/tree', async () => {
  const crs = expectStatus(await api('POST', '/courses', STAFF, {
    code: 'TOAN-EDM',
    title: 'Toán Rời Rạc (EduMate Standard)',
    subject: 'Toán học',
    department_id: deptId,
    instructor_id: gvId,
  }), 201);
  courseId = crs.id;

  const otherCrs = expectStatus(await api('POST', '/courses', ADMIN, {
    code: 'LY-OTHER',
    title: 'Vật lý Độc lập',
    subject: 'Vật lý',
    department_id: deptOtherId,
    instructor_id: gvOtherId,
  }), 201);
  otherCourseId = otherCrs.id;

  const tp = expectStatus(await api('POST', `/courses/${courseId}/topics`, GV, { code: 'CD1', title: 'Chủ đề 1: Logic & Tập hợp' }), 201);
  topic1Id = tp.id;
  const ch = expectStatus(await api('POST', `/courses/${courseId}/chapters`, GV, { topic_id: topic1Id, code: 'C1', title: 'Chương 1: Mệnh đề' }), 201);
  chapter1Id = ch.id;
  const ls = expectStatus(await api('POST', `/chapters/${chapter1Id}/lessons`, GV, { code: 'B1', title: 'Bài 1: Bảng chân trị', duration_minutes: 30 }), 201);
  lesson1Id = ls.id;

  const clo1 = expectStatus(await api('POST', `/courses/${courseId}/clos`, GV, { code: 'CLO1', title: 'Hiểu mệnh đề logic', description: 'Phân tích mệnh đề và phép toán logic' }), 201);
  clo1Id = clo1.id;

  // 1 câu thuộc TEACHING_BANK gắn lesson
  const tq = expectStatus(await api('POST', '/banks/questions', GV, {
    bank_scope: 'TEACHING_BANK',
    course_id: courseId,
    lesson_id: lesson1Id,
    node_level: 'LESSON',
    question_type: 'SINGLE_CHOICE',
    prompt: 'Phép hội của hai mệnh đề đúng khi nào?',
    options: [
      { id: 'a', text: 'Cả hai cùng đúng', is_correct: true },
      { id: 'b', text: 'Cả hai cùng sai', is_correct: false },
    ],
    difficulty: 'EASY',
    points: 1,
  }), 201);
  teachingQuestionId = tq.id;
  teachingQuestionAssetId = tq.asset_id;

  // Import 6 câu Trắc nghiệm + 1 câu Tự luận vào EXAM_BANK (gắn topic1/chapter1/clo1) + 1 câu nháp ở EXAM_BANK
  const mcqPrompts = [
    { prompt: 'Phủ định của mệnh đề P ∧ Q tương đương với biểu thức nào theo luật De Morgan?', diff: 'EASY' },
    { prompt: 'Số phần tử của tập lũy thừa của một tập hợp có 4 phần tử bằng bao nhiêu?', diff: 'EASY' },
    { prompt: 'Mệnh đề kéo theo P → Q chỉ sai trong trường hợp nào sau đây?', diff: 'MEDIUM' },
    { prompt: 'Đồ thị vô hướng liên thông có chu trình Euler khi và chỉ khi nào?', diff: 'MEDIUM' },
    { prompt: 'Số lượng hoán vị của 5 phần tử phân biệt là giá trị nào dưới đây?', diff: 'EASY' },
    { prompt: 'Cho đồ thị phẳng liên thông có 6 đỉnh và 9 cạnh, số miền là bao nhiêu?', diff: 'HARD' },
  ];

  const imp = expectStatus(await api('POST', '/banks/questions/import', GV, {
    bank_scope: 'EXAM_BANK',
    course_id: courseId,
    topic_id: topic1Id,
    chapter_id: chapter1Id,
    clo_id: clo1Id,
    items: mcqPrompts.map((m, idx) => ({
      question_type: 'SINGLE_CHOICE',
      prompt: m.prompt,
      options: [
        { id: 'opt_1', text: `Đáp án đúng #${idx + 1}`, is_correct: true },
        { id: 'opt_2', text: `Phương án nhiễu A #${idx + 1}`, is_correct: false },
        { id: 'opt_3', text: `Phương án nhiễu B #${idx + 1}`, is_correct: false },
        { id: 'opt_4', text: `Phương án nhiễu C #${idx + 1}`, is_correct: false },
      ],
      difficulty: m.diff,
      points: 1,
      explanation: `Giải thích chuẩn #${idx + 1}`,
    })),
  }), 201);
  assert.equal(imp.imported_count, 6);

  const listExamQs = expectStatus(await api('GET', `/banks/questions?bank_scope=EXAM_BANK&course_id=${courseId}`, GV), 200);
  assert.equal(listExamQs.items.length, 6);
  for (const row of listExamQs.items) {
    examMcqOfficialIds.push(row.id);
    await approveAssetToOfficial(row.asset_id);
  }

  // Thêm 1 câu tự luận OFFICIAL ở mức HARD
  const essay = expectStatus(await api('POST', '/banks/questions', GV, {
    bank_scope: 'EXAM_BANK',
    course_id: courseId,
    topic_id: topic1Id,
    chapter_id: chapter1Id,
    clo_id: clo1Id,
    question_type: 'SHORT_ANSWER',
    prompt: 'Chứng minh công thức Euler V - E + F = 2 bằng quy nạp.',
    answer_key: { sample_answer: 'Quy nạp theo số cạnh E...', manual_review: true },
    difficulty: 'HARD',
    points: 2,
  }), 201);
  examEssayOfficialId = essay.id;
  await approveAssetToOfficial(essay.asset_id);

  // Thêm 1 câu nháp ở EXAM_BANK (không duyệt lên OFFICIAL) + 1 câu ở môn khác ngoài quyền GV
  const draftEx = expectStatus(await api('POST', '/banks/questions', GV, {
    bank_scope: 'EXAM_BANK',
    course_id: courseId,
    topic_id: topic1Id,
    chapter_id: chapter1Id,
    question_type: 'TRUE_FALSE',
    prompt: 'Mọi đồ thị đầy đủ K_n với n >= 3 đều có chu trình Hamilton.',
    answer_key: { boolean_answer: true },
    difficulty: 'MEDIUM',
  }), 201);
  examDraftId = draftEx.id;
  examDraftAssetId = draftEx.asset_id;

  expectStatus(await api('POST', '/banks/questions', ADMIN, {
    bank_scope: 'EXAM_BANK',
    course_id: otherCourseId,
    question_type: 'TRUE_FALSE',
    prompt: 'Mọi đồ thị đầy đủ K_n với n >= 3 đều có chu trình Hamilton.',
    answer_key: { boolean_answer: true },
    difficulty: 'EASY',
  }), 201);

  const tTree = expectStatus(await api('GET', `/banks/tree?bank_scope=TEACHING_BANK&course_id=${courseId}`, GV), 200);
  const eTree = expectStatus(await api('GET', `/banks/tree?bank_scope=EXAM_BANK&course_id=${courseId}`, GV), 200);
  assert.equal(tTree.courses[0].questions_count, 1, 'TEACHING_BANK must count 1 teaching question');
  assert.equal(eTree.courses[0].questions_count, 8, 'EXAM_BANK must count 8 exam questions');
  assert.equal(eTree.courses[0].official_questions_count, 7);
});

await t('EDM-02', 'Quét trùng lặp câu hỏi & chặn rò rỉ scope môn học khác', async () => {
  const scan = expectStatus(await api('POST', '/banks/questions/check-duplicates', GV, {
    prompt: 'Phép hội của hai mệnh đề đúng khi nào vậy?',
    bank_scope: 'ALL',
    threshold: 0.65,
  }), 200);
  assert.equal(scan.has_duplicates, true);
  assert.ok(scan.matches.some((m) => m.matched_question_id === teachingQuestionId && m.similarity_pct >= 75));

  // GV thuộc deptId không được nhìn thấy câu hỏi trùng nằm ở otherCourseId (deptOtherId)
  const crossScan = expectStatus(await api('POST', '/banks/questions/check-duplicates', GV, {
    prompt: 'Mọi đồ thị đầy đủ K_n với n >= 3 đều có chu trình Hamilton.',
    bank_scope: 'EXAM_BANK',
    threshold: 0.65,
  }), 200);
  assert.ok(crossScan.matches.every((m) => m.course_id === courseId), 'Must not leak questions from unauthorized course');
});

await t('EDM-03', 'Thao tác hàng loạt (bulk-action) đổi độ khó và bỏ qua câu OFFICIAL', async () => {
  const res = expectStatus(await api('POST', '/banks/questions/bulk-action', GV, {
    ids: [examDraftId, examMcqOfficialIds[0]],
    action: 'set_difficulty',
    difficulty: 'VERY_HARD',
  }), 200);
  assert.equal(res.affected_count, 1, 'Only DRAFT question should be modified');
  assert.equal(res.skipped.length, 1, 'OFFICIAL question must be skipped');

  const checkDraft = expectStatus(await api('GET', `/banks/questions?bank_scope=EXAM_BANK&course_id=${courseId}&difficulty=VERY_HARD`, GV), 200);
  assert.ok(checkDraft.items.some((x) => x.id === examDraftId));
});

await t('EDM-04', 'Thống kê tồn kho Kho Đề thi (inventory) & Kiểm tra Ma trận 2D (validate + create + patch + preview)', async () => {
  const inv = expectStatus(await api('GET', `/exam-bank/inventory?course_id=${courseId}`, GV), 200);
  assert.equal(inv.total_official, 7);
  assert.equal(inv.official_grid.EASY.OBJECTIVE, 3);
  assert.equal(inv.official_grid.MEDIUM.OBJECTIVE, 2);
  assert.equal(inv.official_grid.HARD.OBJECTIVE, 1);
  assert.equal(inv.official_grid.HARD.ESSAY, 1);

  // Kiểm tra trường hợp thiếu câu OFFICIAL (đòi 5 câu EASY OBJECTIVE nhưng chỉ có 3)
  const invalidRes = expectStatus(await api('POST', '/exam-bank/blueprints/validate', GV, {
    course_id: courseId,
    matrix_config: {
      row_mode: 'TOPIC_CHAPTER',
      scale_points: 10,
      points_per_cell: {
        EASY: { OBJECTIVE: 1, ESSAY: 2 },
        MEDIUM: { OBJECTIVE: 1, ESSAY: 2 },
        HARD: { OBJECTIVE: 2, ESSAY: 2 },
        VERY_HARD: { OBJECTIVE: 2, ESSAY: 3 },
      },
      rows: [
        {
          id: `ch_${chapter1Id}`,
          label: 'Chương 1: Mệnh đề',
          topic_id: topic1Id,
          chapter_id: chapter1Id,
          cells: {
            EASY: { OBJECTIVE: 5, ESSAY: 0 },
            MEDIUM: { OBJECTIVE: 1, ESSAY: 0 },
            HARD: { OBJECTIVE: 0, ESSAY: 0 },
            VERY_HARD: { OBJECTIVE: 0, ESSAY: 0 },
          },
        },
      ],
    },
  }), 200);
  assert.equal(invalidRes.is_valid, false);
  assert.ok(invalidRes.cell_shortages.length >= 1);

  // Ma trận hợp lệ: 2 EASY KQ (2đ) + 2 MEDIUM KQ (2đ) + 1 HARD KQ (2đ) + 1 HARD TL (4đ) = 6 câu, 10 điểm
  const validMatrixCfg = {
    row_mode: 'TOPIC_CHAPTER',
    scale_points: 10,
    ratios: { EASY: 30, MEDIUM: 30, HARD: 40, VERY_HARD: 0 },
    points_per_cell: {
      EASY: { OBJECTIVE: 1, ESSAY: 2 },
      MEDIUM: { OBJECTIVE: 1, ESSAY: 2 },
      HARD: { OBJECTIVE: 2, ESSAY: 4 },
      VERY_HARD: { OBJECTIVE: 2, ESSAY: 4 },
    },
    rows: [
      {
        id: `ch_${chapter1Id}`,
        label: 'Chương 1: Mệnh đề',
        topic_id: topic1Id,
        chapter_id: chapter1Id,
        cells: {
          EASY: { OBJECTIVE: 2, ESSAY: 0 },
          MEDIUM: { OBJECTIVE: 2, ESSAY: 0 },
          HARD: { OBJECTIVE: 1, ESSAY: 1 },
          VERY_HARD: { OBJECTIVE: 0, ESSAY: 0 },
        },
      },
    ],
  };

  const validRes = expectStatus(await api('POST', '/exam-bank/blueprints/validate', GV, {
    course_id: courseId,
    matrix_config: validMatrixCfg,
  }), 200);
  assert.equal(validRes.is_valid, true);
  assert.equal(validRes.total_questions, 6);
  assert.equal(validRes.total_points, 10);

  const createdBp = expectStatus(await api('POST', '/exam-bank/blueprints', GV, {
    course_id: courseId,
    code: 'MT-EDM-2D',
    title: 'Ma trận 2D Chuẩn EduMate',
    duration_minutes: 45,
    matrix_config: validMatrixCfg,
  }), 201);
  blueprintId = createdBp.id;
  assert.equal(createdBp.total_questions, 6);
  assert.equal(createdBp.total_points, 10);
  assert.equal(createdBp.matrix_config.row_mode, 'TOPIC_CHAPTER');

  // Sửa tiêu đề ma trận khi còn DRAFT
  const patchedBp = expectStatus(await api('PATCH', `/exam-bank/blueprints/${blueprintId}`, GV, {
    title: 'Ma trận 2D Chuẩn EduMate v2',
  }), 200);
  assert.equal(patchedBp.title, 'Ma trận 2D Chuẩn EduMate v2');

  // Preview generate phải chọn đúng 6 câu OFFICIAL khớp 4 mức độ & định dạng
  const preview = expectStatus(await api('POST', `/exam-bank/blueprints/${blueprintId}/preview-generate`, GV, {}), 200);
  assert.equal(preview.total_selected, 6);
  assert.equal(preview.total_points, 10);
  assert.ok(preview.questions.some((q) => q.id === examEssayOfficialId));
});

await t('EDM-05', 'Tạo Bộ đề từ Ma trận, chặn sinh mã đề khi DRAFT, duyệt OFFICIAL → sinh 4 mã đề & mô phỏng Overlap', async () => {
  await approveAssetToOfficial(`ast_${blueprintId}`);

  const ps = expectStatus(await api('POST', `/exam-bank/blueprints/${blueprintId}/create-paper-set`, GV, {
    code: 'BD-EDM-01',
    title: 'Bộ đề chuẩn EduMate',
  }), 201);
  paperSetId = ps.id;
  assert.equal(ps.total_questions, 6);
  assert.equal(ps.workflow_status, 'DRAFT');

  // Chặn sinh mã đề khi Bộ đề chưa OFFICIAL
  expectStatus(await api('POST', `/exam-bank/paper-sets/${paperSetId}/variants/generate`, GV, {
    variant_count: 4,
    code_prefix: '10',
  }), 422, 'EXAM_PAPER_SET_NOT_OFFICIAL');

  // Duyệt Bộ đề lên OFFICIAL
  await approveAssetToOfficial(ps.asset_id);

  // Sinh 4 mã đề bốc ngẫu nhiên 4/6 câu, đảo câu & đảo đáp án
  const genVar = expectStatus(await api('POST', `/exam-bank/paper-sets/${paperSetId}/variants/generate`, GV, {
    variant_count: 4,
    code_prefix: '10',
    shuffle_questions: true,
    shuffle_options: true,
    questions_per_variant: 4,
    max_overlap: 0.75,
  }), 201);
  assert.equal(genVar.items.length, 4);
  assert.deepEqual(genVar.items.map((v) => v.variant_code), ['101', '102', '103', '104']);

  const v1 = genVar.items[0];
  assert.equal(v1.question_order.length, 4);
  assert.ok(Object.keys(v1.option_shuffles).length >= 1, 'MCQ questions must record option_shuffles');

  // Xem chi tiết mã đề 101: đáp án đúng phải khớp đúng nhãn A/B/C/D sau khi đảo
  const vDetail = expectStatus(await api('GET', `/exam-bank/paper-sets/${paperSetId}/variants/${v1.id}`, GV), 200);
  assert.equal(vDetail.variant_code, '101');
  assert.equal(vDetail.questions.length, 4);
  for (const q of vDetail.questions) {
    if (q.options.length > 0) {
      assert.ok(q.correct_labels.length >= 1);
      const corrOpt = q.options.find((o) => o.label === q.correct_labels[0]);
      assert.ok(corrOpt && corrOpt.is_correct === true, 'Shuffled option label must match is_correct');
    }
  }

  // Mô phỏng chống trùng lặp 6 học viên, mỗi người 4 câu từ pool 6 câu
  const sim = expectStatus(await api('POST', `/exam-bank/paper-sets/${paperSetId}/simulate-overlap`, GV, {
    student_count: 6,
    questions_per_instance: 4,
    max_question_overlap: 0.75,
  }), 200);
  assert.equal(sim.pool_size, 6);
  assert.equal(sim.pairwise_matrix.length, 6);
  assert.ok(sim.max_overlap_observed <= 0.75, `Expected max overlap <= 0.75, got ${sim.max_overlap_observed}`);
});

await t('EDM-06', 'Kỳ thi lớp chế độ Question Pool chống trùng + đảo đáp án + chấm chính xác + tự cập nhật Định cỡ câu hỏi', async () => {
  const cls = expectStatus(await api('POST', '/classes', STAFF, {
    course_id: courseId,
    class_origin: 'STANDALONE',
    standalone_reason: 'Lớp chuyên đề khảo thí EduMate',
    code: 'CLS-EDM-01',
    title: 'Lớp chuyên đề Toán Rời Rạc',
    delivery_mode: 'ONLINE',
    instructor_id: gvId,
  }), 201);
  classId = cls.id;

  expectStatus(await api('POST', `/classes/${classId}/students`, STAFF, {
    students: ['HS-EDM1', 'HS-EDM2'],
    enrollment_source: 'ACADEMIC_ASSIGNED',
  }), 200);

  // Mở kỳ thi lấy từ 6 câu Trắc nghiệm OFFICIAL: mỗi học viên bốc ngẫu nhiên 3 câu, max overlap <= 34% (tức <= 1/3 câu trùng), đảo đáp án
  const ex = expectStatus(await api('POST', `/classes/${classId}/exams`, GV, {
    title: 'Kiểm tra Pool Chống trùng Đề',
    time_limit_minutes: 30,
    max_attempts: 2,
    pass_score_pct: 50,
    shuffle_questions: true,
    shuffle_options: true,
    is_randomized_pool: true,
    questions_per_attempt: 3,
    max_question_overlap: 0.34,
    bank_question_ids: examMcqOfficialIds,
    status: 'PUBLISHED',
  }), 201);
  assert.equal(ex.is_randomized_pool, true);
  assert.equal(ex.questions_per_attempt, 3);
  assert.equal(ex.shuffle_options, true);

  // Học viên 1 bắt đầu thi
  const s1Start = expectStatus(await api('POST', `/learn/exams/${ex.id}/start`, STU1, {}), 201);
  assert.equal(s1Start.attempt.questions.length, 3);
  const s1QIds = s1Start.attempt.questions.map((q) => q.bank_question_id);

  // F5 tải lại lượt thi phải giữ nguyên đúng tập câu hỏi & thứ tự đáp án
  const s1Reload = expectStatus(await api('GET', `/learn/exam-attempts/${s1Start.attempt.id}`, STU1), 200);
  assert.deepEqual(s1Reload.attempt.questions.map((q) => q.bank_question_id), s1QIds);
  assert.deepEqual(
    s1Reload.attempt.questions[0].options.map((o) => o.id),
    s1Start.attempt.questions[0].options.map((o) => o.id)
  );

  // Học viên 2 bắt đầu thi -> phải nhận 3 câu khác với độ trùng <= 1 câu (<= 34%)
  const s2Start = expectStatus(await api('POST', `/learn/exams/${ex.id}/start`, STU2, {}), 201);
  assert.equal(s2Start.attempt.questions.length, 3);
  const s2QIds = s2Start.attempt.questions.map((q) => q.bank_question_id);
  const commonCount = s1QIds.filter((id) => s2QIds.includes(id)).length;
  assert.ok(commonCount <= 1, `Expected <= 1 overlapping question out of 3 (<=34%), got ${commonCount}`);

  // HV1 chọn đúng 'opt_1' (tìm theo ID chứ không theo vị trí A/B/C/D vì đáp án đã bị đảo)
  const s1Answers = {};
  for (const q of s1Start.attempt.questions) {
    assert.ok(q.options.every((o) => !('is_correct' in o)), 'Must NEVER leak is_correct before submit');
    const opt1 = q.options.find((o) => o.id === 'opt_1');
    assert.ok(opt1, 'Shuffled options must preserve original option id');
    s1Answers[q.id] = { selected_option_id: opt1.id };
  }
  const s1Submit = expectStatus(await api('POST', `/learn/exam-attempts/${s1Start.attempt.id}/submit`, STU1, { answers: s1Answers }), 200);
  assert.equal(s1Submit.attempt.total_score, 3);
  assert.equal(s1Submit.attempt.max_score, 3);
  assert.equal(s1Submit.attempt.passed, true);

  // HV2 chọn sai 'opt_2' ở tất cả 3 câu
  const s2Answers = {};
  for (const q of s2Start.attempt.questions) {
    s2Answers[q.id] = { selected_option_id: 'opt_2' };
  }
  const s2Submit = expectStatus(await api('POST', `/learn/exam-attempts/${s2Start.attempt.id}/submit`, STU2, { answers: s2Answers }), 200);
  assert.equal(s2Submit.attempt.total_score, 0);

  // Kiểm tra danh sách câu hỏi đã tự động cập nhật chỉ số định cỡ (calibration_status=calibrated)
  const calibratedList = expectStatus(await api('GET', `/banks/questions?bank_scope=EXAM_BANK&course_id=${courseId}&calibration_status=calibrated`, GV), 200);
  assert.ok(calibratedList.items.length >= 5, 'Submitted questions must automatically become calibrated');
  const qFromS1 = calibratedList.items.find((x) => s1QIds.includes(x.id) && !s2QIds.includes(x.id));
  if (qFromS1) {
    assert.equal(qFromS1.response_count, 1);
    assert.equal(qFromS1.correct_count, 1);
    assert.equal(qFromS1.actual_difficulty, 1);
  }
  assert.ok(calibratedList.items.every((x) => x.usage_count >= 1), 'usage_count must be tracked');
});

await t('EDM-07', 'Thống kê thanh stats, Chuyển chương/mục (move_curriculum), chapter_slices & Ma trận Wizard 4 bước', async () => {
  // 1. Kiểm tra GET /banks/questions trả về stats tổng hợp chuẩn xác
  const listRes = expectStatus(await api('GET', `/banks/questions?bank_scope=EXAM_BANK&course_id=${courseId}`, GV), 200);
  assert.ok(listRes.stats && typeof listRes.stats === 'object', 'stats object must be present');
  assert.equal(listRes.stats.total_count, listRes.total);
  assert.ok(listRes.stats.mcq_count >= 6);
  assert.ok(listRes.stats.essay_count >= 1);
  assert.ok(listRes.stats.official_count >= 7);

  // 2. Tạo chủ đề 2, chương 2 + câu hỏi nháp và chuyển chương/mục sang topic2Id / chapter2Id
  const tp2 = expectStatus(await api('POST', `/courses/${courseId}/topics`, GV, { code: 'CD2', title: 'Chủ đề 2: Quan hệ & Đồ thị' }), 201);
  const topic2Id = tp2.id;
  const ch2 = expectStatus(await api('POST', `/courses/${courseId}/chapters`, GV, { topic_id: topic2Id, code: 'C2', title: 'Chương 2: Đồ thị căn bản' }), 201);
  const chapter2Id = ch2.id;

  const extraDraft = expectStatus(await api('POST', '/banks/questions', GV, {
    bank_scope: 'EXAM_BANK',
    course_id: courseId,
    topic_id: topic1Id,
    chapter_id: chapter1Id,
    question_type: 'SINGLE_CHOICE',
    difficulty: 'EASY',
    prompt: 'Câu hỏi nháp cần chuyển sang Chương 2.',
    options: [
      { id: 'o1', text: 'Đáp án A', is_correct: true },
      { id: 'o2', text: 'Đáp án B', is_correct: false },
    ],
  }), 201);

  const moveRes = expectStatus(await api('POST', '/banks/questions/bulk-action', GV, {
    ids: [extraDraft.id],
    action: 'move_curriculum',
    topic_id: topic2Id,
    chapter_id: chapter2Id,
  }), 200);
  assert.equal(moveRes.affected_count, 1);

  const ch2Check = expectStatus(await api('GET', `/banks/questions?bank_scope=EXAM_BANK&course_id=${courseId}&chapter_id=${chapter2Id}`, GV), 200);
  assert.ok(ch2Check.items.some((x) => x.id === extraDraft.id), 'Moved question must appear under chapter2');

  // 3. Kiểm tra GET /exam-bank/inventory trả về chapter_slices & total_unofficial
  const inv2 = expectStatus(await api('GET', `/exam-bank/inventory?course_id=${courseId}`, GV), 200);
  assert.ok(Array.isArray(inv2.chapter_slices) && inv2.chapter_slices.length >= 2);
  assert.ok(inv2.total_unofficial >= 1);
  const ch1SliceGroup = inv2.chapter_slices.find((c) => c.chapter_id === chapter1Id);
  assert.ok(ch1SliceGroup && ch1SliceGroup.slices.length >= 3, 'Chapter 1 must have difficulty/type slices');

  // 4. Kiểm tra validate + create + create-paper-set từ định dạng Wizard 4 bước (SECTIONS_SLICES)
  const easyMcqSlice = ch1SliceGroup.slices.find((s) => s.difficulty === 'EASY' && s.question_format === 'OBJECTIVE');
  const medMcqSlice = ch1SliceGroup.slices.find((s) => s.difficulty === 'MEDIUM' && s.question_format === 'OBJECTIVE');
  const hardEssaySlice = ch1SliceGroup.slices.find((s) => s.difficulty === 'HARD' && s.question_format === 'ESSAY');
  assert.ok(easyMcqSlice && medMcqSlice && hardEssaySlice, 'Expected EASY/MEDIUM MCQ and HARD ESSAY slices');

  const wizardMatrixConfig = {
    mode: 'SECTIONS_SLICES',
    scale_points: 10,
    matrix_type: 'mixed',
    material_policy: 'Sinh viên không được sử dụng tài liệu',
    notes: 'Ma trận kiểm thử Wizard 4 bước',
    auto_distribute_mcq: true,
    sections: [
      {
        id: 'sec_1',
        name: 'Phần I: Trắc nghiệm',
        target_points: 6,
        auto_distribute_mcq: true,
        chapters: [
          {
            id: 'wch_1',
            chapter_id: chapter1Id,
            chapter_name: 'Chương 1: Mệnh đề',
            topic_id: topic1Id,
            slices: [
              { ...easyMcqSlice, selected_count: 2 },
              { ...medMcqSlice, selected_count: 1 },
            ],
          },
        ],
      },
      {
        id: 'sec_2',
        name: 'Phần II: Tự luận',
        target_points: 4,
        auto_distribute_mcq: false,
        chapters: [
          {
            id: 'wch_2',
            chapter_id: chapter1Id,
            chapter_name: 'Chương 1: Mệnh đề',
            topic_id: topic1Id,
            slices: [
              { ...hardEssaySlice, selected_count: 1 },
            ],
          },
        ],
      },
    ],
  };

  const wVal = expectStatus(await api('POST', '/exam-bank/blueprints/validate', GV, {
    course_id: courseId,
    title: 'Ma trận Wizard 4 bước',
    duration_minutes: 60,
    matrix_config: wizardMatrixConfig,
  }), 200);
  assert.equal(wVal.is_valid, true);
  assert.equal(wVal.total_questions, 4);

  const wBp = expectStatus(await api('POST', '/exam-bank/blueprints', GV, {
    course_id: courseId,
    code: 'MT-WIZARD-04',
    title: 'Ma trận Wizard 4 bước',
    duration_minutes: 60,
    matrix_config: wizardMatrixConfig,
  }), 201);
  assert.equal(wBp.total_questions, 4);
  assert.equal(wBp.matrix_config.mode, 'SECTIONS_SLICES');

  await approveAssetToOfficial(`ast_${wBp.id}`);
  const wPs = expectStatus(await api('POST', `/exam-bank/blueprints/${wBp.id}/create-paper-set`, GV, {
    code: 'BD-WIZARD-01',
    title: 'Bộ đề từ Ma trận Wizard 4 bước',
  }), 201);
  assert.equal(wPs.total_questions, 4);
});

await t('EDM-08', 'Ngân hàng bài kiểm tra: phân tách 2 Kho, lọc Đề cương & RBAC scope', async () => {
  const GV2 = await login('gv-edm2@lmsplus.edu.vn', 'PasswordEdm#2026');

  const teachingTpl = expectStatus(
    await api('POST', `/courses/${courseId}/exam-templates`, GV, {
      title: 'Bài kiểm tra nhanh Bài 1 (Kho Giảng dạy)',
      description: 'Kiểm tra kiến thức nền tảng bảng chân trị',
      bank_scope: 'TEACHING_BANK',
      scope_type: 'LESSON',
      lesson_id: lesson1Id,
      question_ids: [teachingQuestionId],
      time_limit_minutes: 15,
      max_attempts: 3,
      scoring_policy: 'HIGHEST',
      pass_score_pct: 60,
    }),
    201
  );
  assert.equal(teachingTpl.bank_scope, 'TEACHING_BANK');
  assert.equal(teachingTpl.topic_id, topic1Id);
  assert.equal(teachingTpl.chapter_id, chapter1Id);
  assert.equal(teachingTpl.lesson_id, lesson1Id);

  const examTpl = expectStatus(
    await api('POST', `/courses/${courseId}/exam-templates`, GV, {
      title: 'Đề kiểm tra giữa kỳ chuẩn (Kho Khảo thí)',
      description: 'Dùng Bộ đề chuẩn để kế thừa vào lớp môn học',
      bank_scope: 'EXAM_BANK',
      scope_type: 'COURSE',
      paper_set_id: paperSetId,
      time_limit_minutes: 60,
      max_attempts: 1,
      scoring_policy: 'HIGHEST',
      pass_score_pct: 50,
    }),
    201
  );
  assert.equal(examTpl.bank_scope, 'EXAM_BANK');

  const teachingList = expectStatus(await api('GET', `/banks/exam-templates?bank_scope=TEACHING_BANK&course_id=${courseId}&lesson_id=${lesson1Id}`, GV), 200);
  assert.ok(teachingList.items.some((i) => i.id === teachingTpl.id));
  assert.ok(!teachingList.items.some((i) => i.id === examTpl.id));

  const examList = expectStatus(await api('GET', `/banks/exam-templates?bank_scope=EXAM_BANK&course_id=${courseId}`, GV), 200);
  assert.ok(examList.items.some((i) => i.id === examTpl.id));
  assert.ok(!examList.items.some((i) => i.id === teachingTpl.id));
  const examRow = examList.items.find((i) => i.id === examTpl.id);
  assert.equal(examRow.paper_set_id, paperSetId);
  assert.equal(examRow.can_edit, true);

  const treeTeach = expectStatus(await api('GET', '/banks/tree?bank_scope=TEACHING_BANK', GV), 200);
  const treeTeachCourse = treeTeach.courses.find((c) => c.id === courseId);
  assert.ok(treeTeachCourse && Number(treeTeachCourse.exam_templates_count) >= 1);

  const treeExam = expectStatus(await api('GET', '/banks/tree?bank_scope=EXAM_BANK', GV), 200);
  const treeExamCourse = treeExam.courses.find((c) => c.id === courseId);
  assert.ok(treeExamCourse && Number(treeExamCourse.exam_templates_count) >= 1);

  const otherForbidden = await api('GET', `/banks/exam-templates?course_id=${courseId}`, GV2);
  assert.ok(otherForbidden.status === 403 || (otherForbidden.status === 200 && otherForbidden.body.data.items.length === 0));

  const patched = expectStatus(
    await api('PATCH', `/courses/${courseId}/exam-templates/${teachingTpl.id}`, GV, {
      title: 'Bài kiểm tra nhanh Bài 1 (Đã cập nhật)',
      time_limit_minutes: 20,
    }),
    200
  );
  assert.equal(patched.title, 'Bài kiểm tra nhanh Bài 1 (Đã cập nhật)');
  assert.equal(patched.time_limit_minutes, 20);

  expectStatus(await api('DELETE', `/courses/${courseId}/exam-templates/${teachingTpl.id}`, GV), 200);
  const afterDelete = expectStatus(await api('GET', `/banks/exam-templates?bank_scope=TEACHING_BANK&course_id=${courseId}`, GV), 200);
  assert.ok(!afterDelete.items.some((i) => i.id === teachingTpl.id));
});

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
