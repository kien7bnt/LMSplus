#!/usr/bin/env node
/**
 * LMSPLUS — PHASE 3 RESOURCE BANKS, ASSET CORE, SHARING MODES & WORKFLOW ENGINE TEST SUITE
 * Kiểm thử 3 hạng mục bắt buộc Phase 3 (§4.11 – §4.13):
 *  - §4.11 Phân tách TEACHING_BANK vs EXAM_BANK trên cùng Asset Core, CLO/Bloom & Ma trận đề thi
 *  - §4.12 Tài nguyên độc lập (không ép lesson_id), phiên bản hóa, liên kết N:N nhiều bài học & 3 chế độ chia sẻ
 *  - §4.13 Workflow Engine đa cấp có cấu hình (DRAFT -> REVIEW -> APPROVED -> OFFICIAL), tách biệt APPROVED != OFFICIAL
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `phase3-banks-wf-${process.pid}.sqlite`);
process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-p3-${process.pid}`);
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
    `expected HTTP ${status}, got ${r.status}: ${JSON.stringify(r.body).slice(0, 600)}`
  );
  if (errCode) {
    const actualCode = r.body?.detail?.code || r.body?.code || r.body?.error?.code;
    assert.equal(actualCode, errCode, `expected code ${errCode}, got ${actualCode} (${JSON.stringify(r.body)})`);
  }
  return r.body?.data;
};

const ADMIN = await login('admin@lmsplus.edu.vn');

let rootDeptId = '';
let facId = '';
let deptAId = '';
let deptBId = '';

let gvAId = '';
let gvBId = '';
let gvCId = '';
let hodId = '';
let staffId = '';

let GV_A = null;
let GV_B = null;
let GV_C = null;
let HOD_A = null;
let STAFF = null;
let STAFF_SIBLING_B = null;

let course1Id = '';
let lesson1Id = '';
let course2Id = '';
let lesson2Id = '';
let clo1Id = '';
let examClassId = '';

let sharedAssetId = '';
let link2Id = '';

console.log('======================================================================');
console.log(' LMSPLUS — PHASE 3 RESOURCE BANKS, ASSET CORE & WORKFLOW ENGINE SUITE');
console.log('======================================================================');

// Khởi tạo ngữ cảnh Tổ chức, Nhân sự, 2 Môn học độc lập & 1 Lớp môn học dùng để kiểm thử khảo thí
{
  const root = expectStatus(await api('POST', '/departments', ADMIN, { code: 'ORG-P3', name: 'Hệ thống Đào tạo P3', org_type: 'ORGANIZATION' }), 201);
  rootDeptId = root.id;
  const fac = expectStatus(await api('POST', '/departments', ADMIN, { code: 'FAC-P3', name: 'Khoa Khoa học Cơ bản P3', org_type: 'FACULTY', parent_id: rootDeptId }), 201);
  facId = fac.id;
  const dA = expectStatus(await api('POST', '/departments', ADMIN, { code: 'DEPT-P3-A', name: 'Bộ môn Toán ứng dụng P3', org_type: 'DEPARTMENT', parent_id: facId }), 201);
  deptAId = dA.id;
  const dB = expectStatus(await api('POST', '/departments', ADMIN, { code: 'DEPT-P3-B', name: 'Bộ môn Tin học ứng dụng P3', org_type: 'DEPARTMENT', parent_id: facId }), 201);
  deptBId = dB.id;

  const mkUser = async (code, email, name, roles, department_id) => {
    const u = expectStatus(await api('POST', '/users', ADMIN, {
      code, email, full_name: name, roles, department_id, password: 'Password@2026!',
    }), 201);
    return u.id;
  };

  gvAId = await mkUser('GV-P3-A', 'gv.a.p3@lmsplus.edu.vn', 'ThS. Giảng viên A', ['INSTRUCTOR'], deptAId);
  gvBId = await mkUser('GV-P3-B', 'gv.b.p3@lmsplus.edu.vn', 'ThS. Giảng viên B', ['INSTRUCTOR'], deptBId);
  gvCId = await mkUser('GV-P3-C', 'gv.c.p3@lmsplus.edu.vn', 'ThS. Đồng tác giả C', ['INSTRUCTOR'], deptBId);
  hodId = await mkUser('HOD-P3-A', 'hod.a.p3@lmsplus.edu.vn', 'PGS. Trưởng bộ môn A', ['HEAD_OF_DEPARTMENT'], deptAId);
  staffId = await mkUser('STF-P3-1', 'staff.p3@lmsplus.edu.vn', 'Chuyên viên Đào tạo P3', ['ACADEMIC_STAFF'], rootDeptId);
  await mkUser('STF-P3-B', 'staff.b.p3@lmsplus.edu.vn', 'Giáo vụ Bộ môn B (Ngoài phạm vi A)', ['ACADEMIC_STAFF'], deptBId);

  GV_A = await login('gv.a.p3@lmsplus.edu.vn', 'Password@2026!');
  GV_B = await login('gv.b.p3@lmsplus.edu.vn', 'Password@2026!');
  GV_C = await login('gv.c.p3@lmsplus.edu.vn', 'Password@2026!');
  HOD_A = await login('hod.a.p3@lmsplus.edu.vn', 'Password@2026!');
  STAFF = await login('staff.p3@lmsplus.edu.vn', 'Password@2026!');
  STAFF_SIBLING_B = await login('staff.b.p3@lmsplus.edu.vn', 'Password@2026!');

  const c1 = expectStatus(await api('POST', '/courses', ADMIN, {
    code: 'P3-TOAN-UD',
    title: 'Toán Ứng Dụng P3',
    subject: 'Toán',
    department_id: deptAId,
    instructor_id: gvAId,
  }), 201);
  course1Id = c1.id;
  const t1 = expectStatus(await api('POST', `/courses/${course1Id}/topics`, ADMIN, { code: 'CD1', title: 'Chủ đề 1' }), 201);
  const ch1 = expectStatus(await api('POST', `/courses/${course1Id}/chapters`, ADMIN, { title: 'Chương 1 P3', topic_id: t1.id }), 201);
  const ls1 = expectStatus(await api('POST', `/chapters/${ch1.id}/lessons`, ADMIN, { title: 'Bài 1 Độc Lập P3', duration_minutes: 30 }), 201);
  lesson1Id = ls1.id;

  const clo1 = expectStatus(await api('POST', `/courses/${course1Id}/clos`, ADMIN, {
    code: 'CLO1', title: 'Vận dụng giải phương trình', description: 'Giải được bài toán thực tế', bloom_level: 'APPLY',
  }), 201);
  clo1Id = clo1.id;

  const c2 = expectStatus(await api('POST', '/courses', ADMIN, {
    code: 'P3-TIN-UD',
    title: 'Tin Học Ứng Dụng P3',
    subject: 'Tin học',
    department_id: deptBId,
    instructor_id: gvBId,
  }), 201);
  course2Id = c2.id;
  const t2 = expectStatus(await api('POST', `/courses/${course2Id}/topics`, ADMIN, { code: 'CD1', title: 'Chủ đề Tin 1' }), 201);
  const ch2 = expectStatus(await api('POST', `/courses/${course2Id}/chapters`, ADMIN, { title: 'Chương 1 Tin P3', topic_id: t2.id }), 201);
  const ls2 = expectStatus(await api('POST', `/chapters/${ch2.id}/lessons`, ADMIN, { title: 'Bài 1 Thuật Toán P3', duration_minutes: 30 }), 201);
  lesson2Id = ls2.id;

  // Mở lớp môn học để kiểm tra điều kiện OFFICIAL khi đưa câu hỏi vào đề thi thật
  await api('POST', `/courses/${course1Id}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' });
  await api('POST', `/courses/${course1Id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v1.0' });
  const cls = expectStatus(await api('POST', '/classes', ADMIN, {
    code: 'LOP-P3-EXAM-01',
    title: 'Lớp Kiểm thử Khảo thí P3',
    course_id: course1Id,
    class_origin: 'STANDALONE',
    standalone_reason: 'Kiểm thử Ngân hàng câu hỏi P3',
    instructor_id: gvAId,
    delivery_mode: 'HYBRID',
  }), 201);
  examClassId = cls.id;
}

await t('P3-01-SCOPE-SEPARATION', 'Tách biệt Teaching Bank vs Exam Bank & tương thích ngược LEAF_LESSON_REQUIRED', async () => {
  // Legacy POST /banks/questions & /banks/resources KHÔNG truyền is_independent hay EXAM_BANK -> vẫn giữ nguyên 400 LEAF_LESSON_REQUIRED
  expectStatus(await api('POST', '/banks/questions', GV_A, {
    course_id: course1Id,
    question_type: 'TRUE_FALSE',
    prompt: 'Câu hỏi legacy thiếu lesson_id',
    answer_key: { boolean_answer: true },
  }), 400, 'LEAF_LESSON_REQUIRED');

  expectStatus(await api('POST', '/banks/resources', GV_A, {
    course_id: course1Id,
    title: 'Tài nguyên legacy thiếu lesson_id',
    resource_type: 'LINK',
    url: 'https://example.org/legacy-fail',
  }), 400, 'LEAF_LESSON_REQUIRED');

  // Exam Bank chặn đưa loại tài nguyên dạy học thường (RESOURCE) vào EXAM_BANK
  expectStatus(await api('POST', '/assets', GV_A, {
    bank_scope: 'EXAM_BANK',
    asset_kind: 'RESOURCE',
    course_id: course1Id,
    title: 'Tài liệu đọc thêm đưa nhầm kho đề thi',
    url: 'https://example.org/wrong-bank',
  }), 422, 'BANK_SCOPE_MISMATCH');

  // Tạo câu hỏi Teaching Bank gắn lesson1 và câu hỏi Exam Bank độc lập
  const tbQ = expectStatus(await api('POST', '/banks/questions', GV_A, {
    course_id: course1Id,
    lesson_id: lesson1Id,
    bank_scope: 'TEACHING_BANK',
    question_type: 'TRUE_FALSE',
    prompt: 'Câu hỏi luyện tập Teaching Bank P3',
    answer_key: { boolean_answer: true },
  }), 201);
  assert.equal(tbQ.bank_scope, 'TEACHING_BANK');

  const exQ = expectStatus(await api('POST', '/banks/questions', GV_A, {
    course_id: course1Id,
    bank_scope: 'EXAM_BANK',
    question_type: 'TRUE_FALSE',
    prompt: 'Câu hỏi thi Exam Bank P3 tách biệt',
    clo_id: clo1Id,
    bloom_level: 'APPLY',
    answer_key: { boolean_answer: true },
  }), 201);
  assert.equal(exQ.bank_scope, 'EXAM_BANK');
  assert.equal(exQ.workflow_status, 'DRAFT');

  const tbList = expectStatus(await api('GET', `/banks/questions?course_id=${course1Id}&bank_scope=TEACHING_BANK`, GV_A), 200);
  assert.ok(
    tbList.items.some((x) => x.id === tbQ.id),
    `tbQ.id=${tbQ.id} missing from tbList=${JSON.stringify(tbList.items.map((i) => ({ id: i.id, bank_scope: i.bank_scope, wf: i.workflow_status })))}`
  );
  assert.ok(!tbList.items.some((x) => x.id === exQ.id), 'Teaching Bank không được trộn câu hỏi của Exam Bank');

  const exList = expectStatus(await api('GET', `/banks/questions?course_id=${course1Id}&bank_scope=EXAM_BANK`, GV_A), 200);
  assert.ok(exList.items.some((x) => x.id === exQ.id));
  assert.ok(!exList.items.some((x) => x.id === tbQ.id), 'Exam Bank không được trộn câu hỏi luyện tập Teaching Bank');
});

await t('P3-02-INDEPENDENT-ASSET-AND-MULTILINK', 'Tài nguyên độc lập (lesson_id=NULL), liên kết nhiều bài học & gỡ không xóa gốc', async () => {
  // Tạo tài nguyên độc lập qua Asset Core không cần lesson_id
  const created = expectStatus(await api('POST', '/assets', ADMIN, {
    bank_scope: 'TEACHING_BANK',
    asset_kind: 'RESOURCE',
    course_id: course1Id,
    title: 'Giáo trình Tham chiếu Độc lập v1',
    description: 'Dùng chung cho nhiều môn học',
    url: 'https://example.org/shared-guide',
    tags: ['Độc lập', 'Dùng chung'],
  }), 201);
  sharedAssetId = created.id;
  assert.equal(created.workflow_status, 'DRAFT');
  assert.equal(created.current_version_number, 1);
  assert.equal(created.links_count, 0);

  // Liên kết cùng 1 asset vào Lesson 1 (Toán) & Lesson 2 (Tin) với role/usage khác nhau
  const linked = expectStatus(await api('POST', `/assets/${sharedAssetId}/links`, ADMIN, {
    links: [
      { lesson_id: lesson1Id, resource_role: 'PRIMARY', usage_type: 'MANDATORY', sort_order: 1 },
      { lesson_id: lesson2Id, resource_role: 'REFERENCE', usage_type: 'REFERENCE', sort_order: 5 },
    ],
  }), 200);
  assert.equal(linked.links_count, 2);
  const link2 = linked.lesson_links.find((l) => l.lesson_id === lesson2Id);
  assert.ok(link2, 'Phải liên kết thành công sang Bài 2 của môn Tin');
  link2Id = link2.id;

  // GET /banks/resources?lesson_id=lesson2Id phải hiển thị tài nguyên dùng chung này
  const resInLesson2 = expectStatus(await api('GET', `/banks/resources?lesson_id=${lesson2Id}`, GV_B), 200);
  assert.ok(resInLesson2.items.some((r) => r.asset_id === sharedAssetId), 'Bài 2 phải thấy học liệu được liên kết dùng chung');

  // Cập nhật tiêu đề asset gốc -> liên kết vẫn giữ cùng 1 source asset
  const patched = expectStatus(await api('PATCH', `/assets/${sharedAssetId}`, ADMIN, {
    title: 'Giáo trình Tham chiếu Độc lập (Đã hiệu chỉnh)',
  }), 200);
  assert.equal(patched.title, 'Giáo trình Tham chiếu Độc lập (Đã hiệu chỉnh)');

  // Gỡ liên kết ở Bài 2 -> KHÔNG xóa bản gốc, Bài 1 vẫn giữ liên kết
  expectStatus(await api('DELETE', `/assets/${sharedAssetId}/links/${link2Id}`, ADMIN), 200);
  const afterUnlink = expectStatus(await api('GET', `/assets/${sharedAssetId}`, ADMIN), 200);
  assert.equal(afterUnlink.links_count, 1, 'Phải giữ nguyên 1 liên kết còn lại sau khi gỡ ở Bài 2');

  const resAfterInLesson2 = expectStatus(await api('GET', `/banks/resources?lesson_id=${lesson2Id}`, GV_B), 200);
  assert.ok(!resAfterInLesson2.items.some((r) => r.asset_id === sharedAssetId), 'Bài 2 không còn thấy sau khi gỡ');
});

await t('P3-03-THREE-SHARE-MODES', '3 chế độ chia sẻ: LINK_USE (CONSUMER chỉ đọc/gắn), INDEPENDENT_COPY (độc lập), CO_AUTHOR (bump v2)', async () => {
  // Chuyển owner của sharedAsset sang gvA hoặc gvA tự tạo 1 asset riêng
  const ownedAsset = expectStatus(await api('POST', '/assets', GV_A, {
    bank_scope: 'TEACHING_BANK',
    asset_kind: 'RESOURCE',
    course_id: course1Id,
    title: 'Tài liệu Gốc của GV A',
    url: 'https://example.org/gva-doc',
  }), 201);
  const astId = ownedAsset.id;

  // Chế độ 1: LINK_USE (CONSUMER) cho GV B
  expectStatus(await api('POST', `/assets/${astId}/share`, GV_A, {
    share_mode: 'LINK_USE',
    target_user_id: gvBId,
  }), 200);

  // GV B xem và gắn link vào bài của mình OK, nhưng KHÔNG được sửa nội dung gốc (403)
  const gvBView = expectStatus(await api('GET', `/assets/${astId}`, GV_B), 200);
  assert.equal(gvBView.capabilities.can_view, true);
  assert.equal(gvBView.capabilities.can_link, true);
  assert.equal(gvBView.capabilities.can_edit, false);
  expectStatus(await api('PATCH', `/assets/${astId}`, GV_B, { title: 'Sửa lén của GV B' }), 403, 'ASSET_EDIT_FORBIDDEN');

  expectStatus(await api('POST', `/assets/${astId}/links`, GV_B, {
    lesson_id: lesson2Id,
    resource_role: 'REFERENCE',
    usage_type: 'REFERENCE',
  }), 200);

  // Chế độ 2: INDEPENDENT_COPY -> GV B nhân bản độc lập
  const copyRes = expectStatus(await api('POST', `/assets/${astId}/share`, GV_B, {
    share_mode: 'INDEPENDENT_COPY',
    title: 'Tài liệu Bản sao Độc lập của GV B',
    target_course_id: course2Id,
    target_lesson_id: lesson2Id,
  }), 201);
  const copied = copyRes.copied_asset;
  assert.equal(copied.source_asset_id, astId);
  assert.equal(copied.owner_user_id, gvBId);
  assert.equal(copied.workflow_status, 'DRAFT');

  // Đổi tên bản sao không làm đổi tên bản gốc
  expectStatus(await api('PATCH', `/assets/${copied.id}`, GV_B, { title: 'Bản sao chỉnh sửa riêng' }), 200);
  const origCheck = expectStatus(await api('GET', `/assets/${astId}`, GV_A), 200);
  assert.equal(origCheck.title, 'Tài liệu Gốc của GV A');

  // Chế độ 3: CO_AUTHOR -> Mời GV C đồng biên soạn; đưa bản gốc qua duyệt tới OFFICIAL (v1), sau đó GV C mở v2 (Draft)
  expectStatus(await api('POST', `/assets/${astId}/share`, GV_A, {
    share_mode: 'CO_AUTHOR',
    target_user_id: gvCId,
    permission_role: 'CO_AUTHOR',
  }), 200);

  expectStatus(await api('POST', `/assets/${astId}/workflow`, GV_A, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/assets/${astId}/workflow`, HOD_A, { action: 'APPROVE_STEP', comment: 'Đạt chuẩn giảng dạy' }), 200);
  const officialV1 = expectStatus(await api('POST', `/assets/${astId}/workflow`, HOD_A, { action: 'PUBLISH_OFFICIAL' }), 200);
  assert.equal(officialV1.workflow_status, 'OFFICIAL');
  const v1Id = officialV1.official_version_id;
  assert.ok(v1Id, 'Phải gắn official_version_id cho bản v1');

  // Không được sửa trực tiếp khi đã OFFICIAL -> 409 ASSET_LOCKED_CREATE_NEW_VERSION
  expectStatus(await api('PATCH', `/assets/${astId}`, GV_C, { title: 'Sửa trực tiếp bản Official' }), 409, 'ASSET_LOCKED_CREATE_NEW_VERSION');

  // Đồng tác giả GV C mở phiên bản v2 -> v2 ở trạng thái DRAFT, nhưng official_version_id vẫn là v1!
  const v2Asset = expectStatus(await api('POST', `/assets/${astId}/versions`, GV_C, {
    change_note: 'GV C bổ sung ví dụ minh họa v2',
  }), 201);
  assert.equal(v2Asset.current_version_number, 2);
  assert.equal(v2Asset.workflow_status, 'DRAFT');
  assert.equal(v2Asset.official_version_id, v1Id, 'Phiên bản chính thức cũ phải được giữ nguyên trong lúc sửa v2');
});

await t('P3-04-WORKFLOW-APPROVED-NOT-OFFICIAL', 'Workflow Exam Bank 2 cấp: chặn tự duyệt, trả sửa bắt buộc lý do, APPROVED != OFFICIAL khi ra đề thi', async () => {
  // GV A tạo câu hỏi Exam Bank mới (mặc định DRAFT, quy trình WF_EXAM_STRICT 2 cấp)
  const examAsset = expectStatus(await api('POST', '/assets', GV_A, {
    bank_scope: 'EXAM_BANK',
    asset_kind: 'EXAM_QUESTION',
    course_id: course1Id,
    clo_id: clo1Id,
    bloom_level: 'APPLY',
    difficulty: 'HARD',
    question_type: 'SINGLE_CHOICE',
    prompt: 'Nghiệm dương của phương trình $x^2 - 9 = 0$ là bao nhiêu?',
    options: [
      { id: 'A', text: '3', is_correct: true },
      { id: 'B', text: '9', is_correct: false },
    ],
    points: 2,
  }), 201);
  assert.equal(examAsset.workflow_status, 'DRAFT');
  assert.equal(examAsset.required_approval_levels, 2);
  const legacyQId = examAsset.legacy_id;

  // Tạo Ma trận đề thi yêu cầu 1 câu CLO1 + APPLY + HARD
  const bp = expectStatus(await api('POST', '/exam-bank/blueprints', GV_A, {
    course_id: course1Id,
    code: 'MT-P3-TEST',
    title: 'Ma trận Kiểm thử P3',
    duration_minutes: 30,
    rules: [{ clo_id: clo1Id, bloom_level: 'APPLY', difficulty: 'HARD', question_count: 1, points_per_question: 2 }],
  }), 201);

  // Gửi duyệt -> REVIEW
  expectStatus(await api('POST', `/assets/${examAsset.id}/workflow`, GV_A, { action: 'SUBMIT_REVIEW' }), 200);

  // Chặn tác giả tự duyệt (allow_self_approve = false)
  expectStatus(await api('POST', `/assets/${examAsset.id}/workflow`, GV_A, { action: 'APPROVE_STEP' }), 403, 'WORKFLOW_APPROVE_FORBIDDEN');

  // Trả sửa bắt buộc có nhận xét/lý do (>= 3 ký tự)
  expectStatus(await api('POST', `/assets/${examAsset.id}/workflow`, HOD_A, { action: 'RETURN_REVISION', comment: '' }), 422, 'COMMENT_REQUIRED');
  const returned = expectStatus(await api('POST', `/assets/${examAsset.id}/workflow`, HOD_A, {
    action: 'RETURN_REVISION',
    comment: 'Cần bổ sung đơn vị và làm rõ đề bài hơn.',
  }), 200);
  assert.equal(returned.workflow_status, 'DRAFT');
  assert.ok(returned.workflow_logs.some((l) => l.action === 'RETURN_REVISION' && l.comment.includes('làm rõ đề bài')));

  // Gửi duyệt lại -> Duyệt cấp 1 (HOD) -> vẫn là REVIEW (1/2) -> Duyệt cấp 2 (Academic Staff) -> APPROVED (2/2)
  expectStatus(await api('POST', `/assets/${examAsset.id}/workflow`, GV_A, { action: 'SUBMIT_REVIEW' }), 200);
  const lv1 = expectStatus(await api('POST', `/assets/${examAsset.id}/workflow`, HOD_A, { action: 'APPROVE_STEP', comment: 'Cấp bộ môn đồng ý' }), 200);
  assert.equal(lv1.workflow_status, 'REVIEW');
  assert.equal(lv1.current_approval_level, 1);

  // Chặn giáo vụ bộ môn khác (DEPT-P3-B) xem/duyệt câu hỏi của Bộ môn A
  expectStatus(await api('POST', `/assets/${examAsset.id}/workflow`, STAFF_SIBLING_B, { action: 'APPROVE_STEP' }), 403, 'ASSET_ACCESS_DENIED');

  const lv2 = expectStatus(await api('POST', `/assets/${examAsset.id}/workflow`, STAFF, { action: 'APPROVE_STEP', comment: 'Phòng Đào tạo đồng ý chuyên môn' }), 200);
  assert.equal(lv2.workflow_status, 'APPROVED');
  assert.equal(lv2.current_approval_level, 2);

  // TẠI TRẠNG THÁI APPROVED (chưa PUBLISH_OFFICIAL): phải bị CHẶN khi gắn đề thi lớp & sinh đề ma trận!
  expectStatus(await api('POST', `/classes/${examClassId}/exams`, GV_A, {
    title: 'Đề thi thử dùng nhầm câu APPROVED',
    time_limit_minutes: 30,
    bank_question_ids: [legacyQId],
  }), 422, 'EXAM_QUESTION_NOT_OFFICIAL');

  expectStatus(await api('POST', `/exam-bank/blueprints/${bp.id}/preview-generate`, GV_A, {}), 422, 'INSUFFICIENT_OFFICIAL_QUESTIONS');

  // Thực hiện bước PUBLISH_OFFICIAL riêng biệt -> chuyển sang OFFICIAL -> mở khóa đề thi & ma trận!
  const official = expectStatus(await api('POST', `/assets/${examAsset.id}/workflow`, STAFF, {
    action: 'PUBLISH_OFFICIAL',
    comment: 'Niêm phong đưa vào kho đề thi chính thức',
  }), 200);
  assert.equal(official.workflow_status, 'OFFICIAL');

  const previewOk = expectStatus(await api('POST', `/exam-bank/blueprints/${bp.id}/preview-generate`, GV_A, {}), 200);
  assert.equal(previewOk.total_selected, 1);
  assert.equal(previewOk.questions[0].id, legacyQId);
  assert.equal(previewOk.questions[0].workflow_status, 'OFFICIAL');

  const classExamOk = expectStatus(await api('POST', `/classes/${examClassId}/exams`, GV_A, {
    title: 'Đề thi chính thức dùng câu OFFICIAL',
    time_limit_minutes: 30,
    bank_question_ids: [legacyQId],
  }), 201);
  assert.equal(classExamOk.question_count, 1);
});

await t('P3-05-WORKFLOW-CONFIG-ENGINE', 'Thay đổi cấu hình Workflow (số cấp & bỏ qua bước Official riêng) áp dụng ngay theo cấu hình', async () => {
  expectStatus(await api('PUT', '/workflow/configs/wf_teaching_default', GV_A, { required_levels: 2 }), 403, 'FORBIDDEN');

  // Cấu hình Teaching Bank 2 cấp duyệt và tự động thành OFFICIAL sau khi duyệt đủ 2 cấp (require_official_release = false)
  const updatedCfg = expectStatus(await api('PUT', '/workflow/configs/wf_teaching_default', STAFF, {
    required_levels: 2,
    require_official_release: false,
  }), 200);
  assert.equal(updatedCfg.required_levels, 2);
  assert.equal(updatedCfg.require_official_release, false);

  const ast = expectStatus(await api('POST', '/assets', GV_A, {
    bank_scope: 'TEACHING_BANK',
    asset_kind: 'RESOURCE',
    course_id: course1Id,
    title: 'Học liệu kiểm thử Workflow 2 cấp tự Official',
    url: 'https://example.org/cfg-test',
  }), 201);
  assert.equal(ast.required_approval_levels, 2);

  expectStatus(await api('POST', `/assets/${ast.id}/workflow`, GV_A, { action: 'SUBMIT_REVIEW' }), 200);
  const s1 = expectStatus(await api('POST', `/assets/${ast.id}/workflow`, HOD_A, { action: 'APPROVE_STEP' }), 200);
  assert.equal(s1.workflow_status, 'REVIEW');
  const s2 = expectStatus(await api('POST', `/assets/${ast.id}/workflow`, STAFF, { action: 'APPROVE_STEP' }), 200);
  assert.equal(s2.workflow_status, 'OFFICIAL', 'Khi tắt require_official_release, duyệt đủ cấp cuối phải chuyển thẳng OFFICIAL');

  // Khôi phục mặc định 1 cấp + tách bước Official
  expectStatus(await api('PUT', '/workflow/configs/wf_teaching_default', STAFF, {
    required_levels: 1,
    require_official_release: true,
  }), 200);
});

await t('P3-06-SEEDED-EXAM-BLUEPRINT', 'Kiểm tra dữ liệu mẫu Exam Bank (qb_exam_toan5_1..3 & bp_toan5_gk): sinh đề chỉ lấy OFFICIAL, bỏ qua APPROVED', async () => {
  const list = expectStatus(await api('GET', '/assets?bank_scope=EXAM_BANK&asset_kind=EXAM_QUESTION&course_id=crs_toan5', ADMIN), 200);
  const codes = new Set(list.items.map((x) => x.asset_code));
  assert.equal(codes.size, list.items.length, 'Mã asset_code của các câu hỏi thi mẫu phải phân biệt rõ ràng');
  assert.ok(list.items.every((x) => x.current_approval_level === 2), 'Câu hỏi mẫu APPROVED/OFFICIAL phải đạt 2/2 cấp thẩm định');

  const gen = expectStatus(await api('POST', '/exam-bank/blueprints/bp_toan5_gk/preview-generate', ADMIN, {}), 200);
  assert.equal(gen.total_selected, 2);
  assert.ok(gen.questions.every((q) => q.workflow_status === 'OFFICIAL'), 'Mọi câu hỏi được rút trích từ kho đề thi phải đạt OFFICIAL');
  assert.ok(!gen.questions.some((q) => q.id === 'qb_exam_toan5_3_approved'), 'Câu qb_exam_toan5_3_approved đang ở APPROVED chưa Official không được phép lọt vào đề');
});

await t('P3-07-SINGLE-DIFFICULTY-SCALE', 'Thang đo câu hỏi thống nhất 4 mức (Dễ, Trung bình, Khó, Rất khó), không dùng Bloom trên câu hỏi/ma trận', async () => {
  // 1. POST /banks/questions chấp nhận VERY_HARD và bỏ bloom_level về null
  const qBankVeryHard = expectStatus(await api('POST', '/banks/questions', GV_A, {
    course_id: course1Id,
    lesson_id: lesson1Id,
    bank_scope: 'TEACHING_BANK',
    question_type: 'TRUE_FALSE',
    difficulty: 'VERY_HARD',
    bloom_level: 'CREATE',
    prompt: 'Câu hỏi rất khó trong Ngân hàng giảng dạy',
    answer_key: { boolean_answer: true },
  }), 201);
  assert.equal(qBankVeryHard.difficulty, 'VERY_HARD');
  assert.equal(qBankVeryHard.bloom_level, null);

  // 2. Từ chối độ khó không hợp lệ (HTTP 422)
  expectStatus(await api('POST', '/banks/questions', GV_A, {
    course_id: course1Id,
    lesson_id: lesson1Id,
    bank_scope: 'TEACHING_BANK',
    question_type: 'TRUE_FALSE',
    difficulty: 'EXTREME',
    prompt: 'Câu hỏi độ khó sai',
    answer_key: { boolean_answer: true },
  }), 422);

  // 3. POST /assets + Ma trận đề thi + preview-generate với VERY_HARD (không cần Bloom)
  const vhAsset = expectStatus(await api('POST', '/assets', GV_A, {
    bank_scope: 'EXAM_BANK',
    asset_kind: 'EXAM_QUESTION',
    course_id: course1Id,
    clo_id: clo1Id,
    difficulty: 'VERY_HARD',
    bloom_level: 'EVALUATE',
    question_type: 'TRUE_FALSE',
    prompt: 'Câu hỏi thi Rất khó kiểm thử thang 4 mức',
    answer_key: { boolean_answer: false },
    points: 3,
  }), 201);
  assert.equal(vhAsset.difficulty, 'VERY_HARD');
  assert.equal(vhAsset.bloom_level, null);

  expectStatus(await api('POST', `/assets/${vhAsset.id}/workflow`, GV_A, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/assets/${vhAsset.id}/workflow`, HOD_A, { action: 'APPROVE_STEP', comment: 'Đạt chuẩn chuyên môn' }), 200);
  expectStatus(await api('POST', `/assets/${vhAsset.id}/workflow`, STAFF, { action: 'APPROVE_STEP', comment: 'Phòng khảo thí duyệt' }), 200);
  expectStatus(await api('POST', `/assets/${vhAsset.id}/workflow`, STAFF, { action: 'PUBLISH_OFFICIAL', comment: 'Công bố chính thức' }), 200);

  const vhBp = expectStatus(await api('POST', '/exam-bank/blueprints', GV_A, {
    course_id: course1Id,
    code: 'MT-P3-VH',
    title: 'Ma trận 4 mức độ khó (Rất khó)',
    duration_minutes: 20,
    rules: [{ clo_id: clo1Id, difficulty: 'VERY_HARD', question_count: 1, points_per_question: 3 }],
  }), 201);
  assert.equal(vhBp.rules[0].bloom_level, null);
  assert.equal(vhBp.rules[0].difficulty, 'VERY_HARD');

  const vhGen = expectStatus(await api('POST', `/exam-bank/blueprints/${vhBp.id}/preview-generate`, GV_A, {}), 200);
  assert.equal(vhGen.total_selected, 1);
  assert.equal(vhGen.questions[0].difficulty, 'VERY_HARD');
  assert.equal(vhGen.questions[0].bloom_level, null);
});

await db.close();
fs.rmSync(process.env.LMSPLUS_DB_PATH, { force: true });
fs.rmSync(process.env.LMSPLUS_UPLOADS_DIR, { recursive: true, force: true });

console.log('----------------------------------------------------------------------');
console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
if (failed > 0) process.exit(1);
