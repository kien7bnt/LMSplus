#!/usr/bin/env node
/**
 * LMSPLUS — PHASE 2 ACADEMIC MODEL, ORGANIZATION, CLO/PLO & MATRIX TEST SUITE
 * Kiểm thử 4 hạng mục bắt buộc Phase 2 (§4.7 – §4.10):
 *  - §4.7 Phiên bản Môn học, CLO chuẩn hóa & vòng đời bất biến
 *  - §4.8 Cây nội dung 3 cấp cố định (Topic -> Chapter -> Lesson) & di chuyển Chapter giữa Topic
 *  - §4.9 Chuẩn đầu ra Chương trình (PLO), Ma trận PLO–CLO theo phiên bản & Báo cáo độ phủ
 *  - §4.10 Cơ cấu Khoa -> Bộ môn, Nhân sự kiêm nhiệm (tách chức danh khỏi RBAC) & Chủ quản/Chuyển giao môn học
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `phase2-academic-org-${process.pid}.sqlite`);
process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-p2-${process.pid}`);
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
    `expected HTTP ${status}, got ${r.status}: ${JSON.stringify(r.body).slice(0, 500)}`
  );
  if (errCode) {
    const actualCode = r.body?.detail?.code || r.body?.code || r.body?.error?.code;
    assert.equal(actualCode, errCode, `expected code ${errCode}, got ${actualCode} (${JSON.stringify(r.body)})`);
  }
  return r.body?.data;
};

const ADMIN = await login('admin@lmsplus.edu.vn');
let rootOrgId = '';
let facCnttId = '';
let deptKtpmId = '';
let deptHtttId = '';
let gvUserId = '';
let GV_HEADERS = null;
let hodUserId = '';
let HOD_HEADERS = null;
let courseId = '';
let courseV1Id = '';
let courseV2Id = '';
let topic1Id = '';
let topic2Id = '';
let chapter1Id = '';
let lesson1Id = '';
let currId = '';
let plo1Id = '';
let plo2Id = '';
let plo3Id = '';
let currV1Id = '';

console.log('======================================================================');
console.log(' LMSPLUS — PHASE 2 ACADEMIC, ORGANIZATION, CLO/PLO & MATRIX SUITE');
console.log('======================================================================');

// §4.10A — Phân cấp Tổ chức Tổ chức gốc -> Khoa -> Bộ môn + chống chu trình & phân cấp sai
await t('P2-10-ORG-HIERARCHY', 'Cấu trúc Tổ chức -> Khoa -> Bộ môn; chặn bộ môn con của bộ môn và chặn chu trình', async () => {
  const root = expectStatus(await api('POST', '/departments', ADMIN, {
    code: 'ORG-P2-ACAD',
    name: 'Học viện Đào tạo Công nghệ',
    org_type: 'ORGANIZATION',
  }), 201);
  rootOrgId = root.id;

  const fac = expectStatus(await api('POST', '/departments', ADMIN, {
    code: 'FAC-P2-CNTT',
    name: 'Khoa Công nghệ Thông tin',
    org_type: 'FACULTY',
    parent_id: rootOrgId,
  }), 201);
  facCnttId = fac.id;

  const d1 = expectStatus(await api('POST', '/departments', ADMIN, {
    code: 'DEPT-P2-KTPM',
    name: 'Bộ môn Kỹ thuật Phần mềm',
    org_type: 'DEPARTMENT',
    parent_id: facCnttId,
  }), 201);
  deptKtpmId = d1.id;

  const d2 = expectStatus(await api('POST', '/departments', ADMIN, {
    code: 'DEPT-P2-HTTT',
    name: 'Bộ môn Hệ thống Thông tin',
    org_type: 'DEPARTMENT',
    parent_id: facCnttId,
  }), 201);
  deptHtttId = d2.id;

  // Chặn bộ môn trực thuộc bộ môn khác
  expectStatus(await api('POST', '/departments', ADMIN, {
    code: 'DEPT-INVALID',
    name: 'Bộ môn sai cấp',
    org_type: 'DEPARTMENT',
    parent_id: deptKtpmId,
  }), 422, 'INVALID_ORG_HIERARCHY');

  // Chặn bộ môn mồ côi (không có parent)
  expectStatus(await api('POST', '/departments', ADMIN, {
    code: 'DEPT-ORPHAN',
    name: 'Bộ môn mồ côi',
    org_type: 'DEPARTMENT',
    parent_id: null,
  }), 422, 'INVALID_ORG_HIERARCHY');

  // Chặn Khoa trực thuộc Bộ môn
  expectStatus(await api('POST', '/departments', ADMIN, {
    code: 'FAC-INVALID',
    name: 'Khoa sai cấp',
    org_type: 'FACULTY',
    parent_id: deptKtpmId,
  }), 422, 'INVALID_ORG_HIERARCHY');

  // Chặn chu trình: gán con làm cha của chính đơn vị cha
  expectStatus(await api('PATCH', `/departments/${facCnttId}`, ADMIN, {
    parent_id: deptKtpmId,
  }), 422, 'DEPARTMENT_CYCLE');

  // Kiểm tra summary của Khoa liệt kê cả Bộ môn con
  const facSummary = expectStatus(await api('GET', `/departments/${facCnttId}/summary`, ADMIN), 200);
  assert.ok(facSummary.children.some((c) => c.id === deptKtpmId), 'Khoa phải trả về danh sách Bộ môn trực thuộc');
});

// §4.10B — Đa đơn vị công tác (PRIMARY + CONCURRENT) & Tách Chức danh khỏi RBAC
await t('P2-10-MULTI-DEPT-RBAC', 'Nhân sự nhiều bộ môn (PRIMARY + CONCURRENT), ràng buộc 1 PRIMARY và tách Chức danh khỏi RBAC', async () => {
  const gv = expectStatus(await api('POST', '/users', ADMIN, {
    code: 'GV-P2-01',
    email: 'gv.p2@lmsplus.edu.vn',
    full_name: 'ThS. Nguyễn Văn Kiêm Nhiệm',
    roles: ['INSTRUCTOR'],
    department_id: deptKtpmId,
    password: 'Password@2026!',
    position_title: 'Phó bộ môn KTPM',
  }), 201);
  gvUserId = gv.id;

  const hod = expectStatus(await api('POST', '/users', ADMIN, {
    code: 'HOD-P2-01',
    email: 'hod.p2@lmsplus.edu.vn',
    full_name: 'TS. Trần Thị Trưởng Bộ Môn',
    roles: ['HEAD_OF_DEPARTMENT'],
    department_id: deptKtpmId,
    password: 'Password@2026!',
    position_title: 'Trưởng bộ môn KTPM',
  }), 201);
  hodUserId = hod.id;

  // Gán gv và hod kiêm nhiệm tại DEPT-P2-HTTT với position_title "Trưởng bộ môn kiêm nhiệm"
  expectStatus(await api('POST', `/departments/${deptHtttId}/memberships`, ADMIN, {
    user_id: gvUserId,
    membership_type: 'CONCURRENT',
    position_title: 'Trưởng bộ môn kiêm nhiệm HTTT',
  }), 201);

  expectStatus(await api('POST', `/departments/${deptHtttId}/memberships`, ADMIN, {
    user_id: hodUserId,
    membership_type: 'CONCURRENT',
    position_title: 'Phụ trách chuyên môn HTTT',
  }), 201);

  // Chặn gán 2 đơn vị PRIMARY cùng lúc
  expectStatus(await api('PUT', `/users/${gvUserId}/memberships`, ADMIN, {
    items: [
      { department_id: deptKtpmId, membership_type: 'PRIMARY', position_title: 'GV cơ hữu' },
      { department_id: deptHtttId, membership_type: 'PRIMARY', position_title: 'GV chính 2' },
    ],
  }), 422, 'MULTIPLE_PRIMARY_DEPARTMENTS');

  GV_HEADERS = await login('gv.p2@lmsplus.edu.vn', 'Password@2026!');
  HOD_HEADERS = await login('hod.p2@lmsplus.edu.vn', 'Password@2026!');

  // Kiểm tra /me trả về đầy đủ department_ids & memberships
  const gvMe = expectStatus(await api('GET', '/me', GV_HEADERS), 200);
  assert.ok(gvMe.user.department_ids.includes(deptKtpmId));
  assert.ok(gvMe.user.department_ids.includes(deptHtttId));
  assert.equal(gvMe.user.memberships.length, 2);

  // Chức danh "Trưởng bộ môn kiêm nhiệm" KHÔNG tự cấp quyền RBAC tạo bộ môn hay quản trị
  expectStatus(await api('POST', '/departments', GV_HEADERS, {
    code: 'DEPT-HACK',
    name: 'Hack Dept',
    org_type: 'DEPARTMENT',
    parent_id: facCnttId,
  }), 403);
  expectStatus(await api('POST', `/departments/${deptHtttId}/memberships`, GV_HEADERS, {
    user_id: hodUserId,
    membership_type: 'CONCURRENT',
  }), 403);

  // HOD xem được summary của cả đơn vị chính (KTPM) và đơn vị kiêm nhiệm (HTTT), nhưng bị chặn ở đơn vị ngoài (khoi_5)
  const sumHttt = expectStatus(await api('GET', `/departments/${deptHtttId}/summary`, HOD_HEADERS), 200);
  assert.ok(sumHttt.members.some((m) => m.id === gvUserId && m.position_title === 'Trưởng bộ môn kiêm nhiệm HTTT'));
  expectStatus(await api('GET', '/departments/khoi_5/summary', HOD_HEADERS), 403);
});

// §4.10C — Chủ quản Môn học (OWNER duy nhất, CO_TEACHING, CONSUMER) & Chuyển giao có Audit
await t('P2-10-COURSE-OWNERSHIP', 'Chủ quản môn học duy nhất, phối hợp CO_TEACHING/CONSUMER và quy trình chuyển giao có phê duyệt', async () => {
  const created = expectStatus(await api('POST', '/courses', ADMIN, {
    code: 'CRS-P2-ARCH',
    title: 'Kiến trúc Hệ thống Phân tán',
    subject: 'Công nghệ phần mềm',
    department_id: deptKtpmId,
    instructor_id: gvUserId,
    description: 'Môn học kiểm thử Phase 2',
  }), 201);
  courseId = created.id;
  assert.equal(created.lifecycle_status, 'DRAFT');

  const own1 = expectStatus(await api('GET', `/courses/${courseId}/ownership`, ADMIN), 200);
  assert.equal(own1.owner_department_id, deptKtpmId);
  assert.equal(own1.relations.filter((r) => r.relation_type === 'OWNER').length, 1);

  // Chặn gán chính đơn vị OWNER vào collaborators
  expectStatus(await api('PUT', `/courses/${courseId}/collaborators`, ADMIN, {
    relations: [{ department_id: deptKtpmId, relation_type: 'CO_TEACHING' }],
  }), 422, 'OWNER_ALREADY_ASSIGNED');

  // Gán HTTT làm CO_TEACHING và khoi_5 làm CONSUMER
  const collab = expectStatus(await api('PUT', `/courses/${courseId}/collaborators`, ADMIN, {
    relations: [
      { department_id: deptHtttId, relation_type: 'CO_TEACHING', note: 'Cùng giảng dạy thực hành' },
      { department_id: 'khoi_5', relation_type: 'CONSUMER', note: 'Khối 5 tham khảo sử dụng' },
    ],
  }), 200);
  assert.equal(collab.relations.filter((r) => r.relation_type === 'OWNER').length, 1);
  assert.equal(collab.relations.filter((r) => r.relation_type === 'CO_TEACHING').length, 1);
  assert.equal(collab.relations.filter((r) => r.relation_type === 'CONSUMER').length, 1);

  // HOD đề xuất chuyển giao chủ quản sang HTTT (chờ phê duyệt, giữ KTPM làm CO_TEACHING)
  const trReq = expectStatus(await api('POST', `/courses/${courseId}/ownership-transfer`, HOD_HEADERS, {
    to_department_id: deptHtttId,
    effective_date: '2026-09-15',
    keep_previous_as_co_teaching: true,
    reason: 'Chuyển môn về Bộ môn Hệ thống Thông tin phụ trách chính',
    require_approval: true,
  }), 201);
  assert.equal(trReq.status, 'PENDING');

  // Nhân sự không phải Admin không thể tự phê duyệt chuyển giao
  expectStatus(await api('POST', `/courses/${courseId}/ownership-transfers/${trReq.id}/decision`, HOD_HEADERS, { decision: 'APPROVE' }), 403);

  // Admin phê duyệt chuyển giao
  const decided = expectStatus(await api('POST', `/courses/${courseId}/ownership-transfers/${trReq.id}/decision`, ADMIN, { decision: 'APPROVE' }), 200);
  assert.equal(decided.status, 'COMPLETED');

  // Kiểm tra trùng phê duyệt bị chặn 409
  expectStatus(await api('POST', `/courses/${courseId}/ownership-transfers/${trReq.id}/decision`, ADMIN, { decision: 'APPROVE' }), 409, 'TRANSFER_ALREADY_PROCESSED');

  // Sau chuyển giao: chỉ duy nhất HTTT là OWNER, KTPM trở thành CO_TEACHING
  const own2 = expectStatus(await api('GET', `/courses/${courseId}/ownership`, ADMIN), 200);
  assert.equal(own2.owner_department_id, deptHtttId);
  assert.equal(own2.relations.filter((r) => r.relation_type === 'OWNER').length, 1);
  assert.ok(own2.relations.some((r) => r.department_id === deptKtpmId && r.relation_type === 'CO_TEACHING'));
});

// §4.8 — Cây nội dung 3 cấp cố định Topic -> Chapter -> Lesson & chuyển topic_id
await t('P2-8-CONTENT-TREE-3LVL', 'Cây nội dung 3 cấp cố định (Topic -> Chapter -> Lesson), chặn lồng cấp 4 và di chuyển Chapter sang Topic mới', async () => {
  const tp1 = expectStatus(await api('POST', `/courses/${courseId}/topics`, GV_HEADERS, { code: 'CD1', title: 'Chủ đề 1: Nền tảng phân tán' }), 201);
  const tp2 = expectStatus(await api('POST', `/courses/${courseId}/topics`, GV_HEADERS, { code: 'CD2', title: 'Chủ đề 2: Chịu lỗi & Đồng thuận' }), 201);
  topic1Id = tp1.id;
  topic2Id = tp2.id;

  // Chặn Topic con của Topic
  expectStatus(await api('POST', `/courses/${courseId}/topics`, GV_HEADERS, { title: 'Sub-topic', parent_topic_id: topic1Id }), 422, 'TREE_DEPTH_LIMIT_EXCEEDED');

  const ch1 = expectStatus(await api('POST', `/courses/${courseId}/chapters`, GV_HEADERS, { title: 'Chương 1: Giao thức RPC', topic_id: topic1Id }), 201);
  chapter1Id = ch1.id;
  assert.equal(ch1.topic_id, topic1Id);

  // Chặn Chương con của Chương
  expectStatus(await api('POST', `/courses/${courseId}/chapters`, GV_HEADERS, { title: 'Sub-chapter', parent_chapter_id: chapter1Id }), 422, 'TREE_DEPTH_LIMIT_EXCEEDED');

  const ls1 = expectStatus(await api('POST', `/chapters/${chapter1Id}/lessons`, GV_HEADERS, { title: 'Bài 1: gRPC & Protobuf', duration_minutes: 45 }), 201);
  lesson1Id = ls1.id;

  // Chặn Bài học con của Bài học
  expectStatus(await api('POST', `/chapters/${chapter1Id}/lessons`, GV_HEADERS, { title: 'Sub-lesson', parent_lesson_id: lesson1Id }), 422, 'TREE_DEPTH_LIMIT_EXCEEDED');

  // Chuyển chapter1 sang topic2 bằng PATCH /chapters/:id
  const moved = expectStatus(await api('PATCH', `/chapters/${chapter1Id}`, GV_HEADERS, { topic_id: topic2Id }), 200);
  assert.equal(moved.topic_id, topic2Id);

  // Lưu nội dung bài học và xuất bản bài học để sẵn sàng ban hành phiên bản v1 của môn học
  const lessonDetail = expectStatus(await api('GET', `/lessons/${lesson1Id}`, GV_HEADERS), 200);
  expectStatus(await api('PUT', `/lessons/${lesson1Id}/content`, GV_HEADERS, {
    base_revision: lessonDetail.revision,
    blocks: [{ block_type: 'paragraph', content: { text: 'Giao thức gRPC truyền tải dữ liệu nhị phân hiệu năng cao qua HTTP/2.' } }],
  }), 200);
  expectStatus(await api('POST', `/lessons/${lesson1Id}/publish`, GV_HEADERS, { change_note: 'Phát hành lần đầu' }), 200);
});

// §4.7 — Chuẩn đầu ra CLO chuẩn hóa, Khóa chỉnh sửa theo vòng đời & Bất biến phiên bản Môn học
await t('P2-7-COURSE-VERSION-CLO', 'Lưu CLO chuẩn hóa, khóa sửa khi PENDING/PUBLISHED, bất biến Snapshot & clone-to-draft', async () => {
  expectStatus(await api('PUT', `/courses/${courseId}/training-profile`, GV_HEADERS, {
    reference_tuition_fee: 1500000,
    theory_periods: 30,
    practice_periods: 15,
    self_study_periods: 15,
    minutes_per_period: 50,
    clos: [
      { code: 'CLO1', title: 'Giao tiếp dịch vụ', description: 'Thiết kế được giao thức RPC giữa các microservice', bloom_level: 'APPLY', assessment_level: 'Bài tập Lab', evidence: 'Đạt >= 70% Lab 1' },
      { code: 'CLO2', title: 'Độ tin cậy hệ thống', description: 'Phân tích được thuật toán đồng thuận Raft', bloom_level: 'ANALYZE', assessment_level: 'Thi cuối kỳ', evidence: 'Điểm câu Raft >= 60%' },
    ],
  }), 200);

  // Gửi duyệt môn học -> PENDING_APPROVAL khóa chỉnh sửa toàn bộ nội dung & hồ sơ
  expectStatus(await api('POST', `/courses/${courseId}/lifecycle`, GV_HEADERS, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('PATCH', `/courses/${courseId}`, GV_HEADERS, { title: 'Sửa khi chờ duyệt' }), 409, 'COURSE_PENDING_APPROVAL');
  expectStatus(await api('POST', `/courses/${courseId}/clos`, GV_HEADERS, { code: 'CLO9', description: 'Chặn' }), 409, 'COURSE_PENDING_APPROVAL');
  expectStatus(await api('POST', `/courses/${courseId}/chapters`, GV_HEADERS, { title: 'Chặn chương' }), 409, 'COURSE_PENDING_APPROVAL');
  expectStatus(await api('PATCH', `/lessons/${lesson1Id}`, GV_HEADERS, { title: 'Chặn bài' }), 409, 'COURSE_PENDING_APPROVAL');

  // GV với position_title "Trưởng bộ môn kiêm nhiệm" không có RBAC HOD -> 403 khi tự APPROVE_PUBLISH
  expectStatus(await api('POST', `/courses/${courseId}/lifecycle`, GV_HEADERS, { action: 'APPROVE_PUBLISH' }), 403);

  // HOD hoặc Admin phê duyệt ban hành v1.0
  const pubV1 = expectStatus(await api('POST', `/courses/${courseId}/lifecycle`, HOD_HEADERS, { action: 'APPROVE_PUBLISH', version_label: 'v1.0' }), 200);
  assert.equal(pubV1.lifecycle_status, 'PUBLISHED');
  assert.equal(pubV1.clos_count, 2);
  courseV1Id = pubV1.version_id;

  // Khi PUBLISHED: không cho sửa trực tiếp thông số, CLO nháp hay CLO snapshot
  expectStatus(await api('PATCH', `/courses/${courseId}`, HOD_HEADERS, { title: 'Sửa lén v1' }), 409, 'COURSE_PUBLISHED_READONLY');
  expectStatus(await api('POST', `/courses/${courseId}/clos`, GV_HEADERS, { code: 'CLO3', description: 'Thêm lén' }), 409, 'COURSE_PUBLISHED_READONLY');
  expectStatus(await api('PUT', `/courses/${courseId}/assessment-components`, GV_HEADERS, {
    components: [{ code: 'ALL', title: 'Tất cả', weight_pct: 100, source_type: 'EXAM', is_mandatory: true }],
  }), 409, 'COURSE_PUBLISHED_READONLY');

  const v1ClosRes = expectStatus(await api('GET', `/courses/${courseId}/clos?version_id=${courseV1Id}`, GV_HEADERS), 200);
  assert.equal(v1ClosRes.items.length, 2);
  expectStatus(await api('PATCH', `/clos/${v1ClosRes.items[0].id}`, ADMIN, { description: 'Sửa bản snapshot' }), 409, 'VERSION_SNAPSHOT_IMMUTABLE');

  // Mở phiên bản nháp mới v2 -> thêm CLO3 -> xuất bản v2 -> v1 vẫn giữ nguyên 2 CLO
  const draftV2 = expectStatus(await api('POST', `/courses/${courseId}/lifecycle`, GV_HEADERS, { action: 'START_NEW_VERSION' }), 200);
  assert.equal(draftV2.lifecycle_status, 'DRAFT');

  expectStatus(await api('POST', `/courses/${courseId}/clos`, GV_HEADERS, {
    code: 'CLO3',
    description: 'Triển khai được cụm dịch vụ tự phục hồi',
    bloom_level: 'CREATE',
  }), 201);
  expectStatus(await api('POST', `/courses/${courseId}/lifecycle`, GV_HEADERS, { action: 'SUBMIT_REVIEW' }), 200);
  const pubV2 = expectStatus(await api('POST', `/courses/${courseId}/lifecycle`, HOD_HEADERS, { action: 'APPROVE_PUBLISH', version_label: 'v2.0' }), 200);
  courseV2Id = pubV2.version_id;
  assert.equal(pubV2.clos_count, 3);

  const checkV1After = expectStatus(await api('GET', `/courses/${courseId}/clos?version_id=${courseV1Id}`, GV_HEADERS), 200);
  assert.equal(checkV1After.items.length, 2, 'Snapshot v1 không được bị đột biến khi xuất bản v2');

  // Khôi phục snapshot v1 về bản nháp -> phải mở bản nháp + nạp lại 2 CLO gốc
  expectStatus(await api('POST', `/courses/${courseId}/lifecycle`, GV_HEADERS, { action: 'START_NEW_VERSION' }), 200);
  expectStatus(await api('POST', `/courses/${courseId}/versions/${courseV1Id}/clone-to-draft`, GV_HEADERS), 200);
  const draftClosAfterClone = expectStatus(await api('GET', `/courses/${courseId}/clos`, GV_HEADERS), 200);
  assert.equal(draftClosAfterClone.items.length, 2, 'clone-to-draft phải khôi phục lại đúng 2 CLO của snapshot v1');
});

// §4.9 — Chuẩn đầu ra Chương trình (PLO), Ma trận PLO–CLO theo phiên bản & Báo cáo độ phủ
await t('P2-9-PLO-CLO-MATRIX-COVERAGE', 'PLO CRUD, Ma trận I/R/M theo phiên bản, đóng băng snapshot v1 và báo cáo độ phủ/khoảng trống', async () => {
  const curr = expectStatus(await api('POST', '/curricula', ADMIN, {
    code: 'KCT-P2-MATRIX',
    title: 'Chương trình Kỹ sư Hệ thống Phân tán',
    department_id: deptHtttId,
  }), 201);
  currId = curr.id;

  expectStatus(await api('POST', `/curricula/${currId}/subjects`, ADMIN, {
    course_id: courseId,
    semester_order: 1,
    planned_periods: 45,
    is_mandatory: true,
  }), 201);

  const p1 = expectStatus(await api('POST', `/curricula/${currId}/plos`, ADMIN, {
    code: 'PLO1',
    title: 'Kiến trúc & Giao thức',
    description: 'Thiết kế và vận hành được kiến trúc phân tán quy mô lớn',
    assessment_level: 'Cấp chương trình',
  }), 201);
  const p2 = expectStatus(await api('POST', `/curricula/${currId}/plos`, ADMIN, {
    code: 'PLO2',
    title: 'Đảm bảo tin cậy',
    description: 'Phân tích và kiểm chứng được tính chịu lỗi của hệ thống',
  }), 201);
  const p3 = expectStatus(await api('POST', `/curricula/${currId}/plos`, ADMIN, {
    code: 'PLO3',
    title: 'An toàn thông tin',
    description: 'Áp dụng chuẩn mã hóa và kiểm soát truy cập liên dịch vụ',
  }), 201);
  plo1Id = p1.id;
  plo2Id = p2.id;
  plo3Id = p3.id;

  // Chặn trùng mã PLO
  expectStatus(await api('POST', `/curricula/${currId}/plos`, ADMIN, { code: 'PLO1', description: 'Trùng mã' }), 409, 'DUPLICATE');

  const matrixInit = expectStatus(await api('GET', `/curricula/${currId}/plo-clo-matrix`, ADMIN), 200);
  const subjectV2 = matrixInit.subjects.find((s) => s.course_id === courseId);
  assert.equal(subjectV2.course_version_id, courseV2Id, 'Bản nháp khung CT phải gắn tới version PUBLISHED mới nhất (v2.0) của môn');
  assert.equal(subjectV2.clos.length, 3);
  const clo1 = subjectV2.clos.find((c) => c.code === 'CLO1');
  const clo2 = subjectV2.clos.find((c) => c.code === 'CLO2');

  // Chặn ánh xạ CLO của môn không thuộc khung
  const externalClo = await db.prepare('SELECT id FROM course_clos WHERE course_id <> ? LIMIT 1').get(courseId);
  if (externalClo) {
    expectStatus(await api('PUT', `/curricula/${currId}/plo-clo-matrix`, ADMIN, {
      mappings: [{ plo_id: plo1Id, clo_id: externalClo.id, mapping_level: 'I' }],
    }), 422, 'COURSE_NOT_IN_CURRICULUM');
  }

  // Lưu ma trận: PLO1 <- CLO1 (I), PLO1 <- CLO2 (M), PLO2 <- CLO2 (R), để trống PLO3 và để trống CLO3
  expectStatus(await api('PUT', `/curricula/${currId}/plo-clo-matrix`, ADMIN, {
    mappings: [
      { plo_id: plo1Id, clo_id: clo1.id, course_version_id: courseV2Id, mapping_level: 'I', contribution_weight: 40, assessment_method: 'Bài Lab 1' },
      { plo_id: plo1Id, clo_id: clo2.id, course_version_id: courseV2Id, mapping_level: 'M', contribution_weight: 60, assessment_method: 'Dự án cuối môn' },
      { plo_id: plo2Id, clo_id: clo2.id, course_version_id: courseV2Id, mapping_level: 'R', contribution_weight: 50 },
    ],
  }), 200);

  // Kiểm tra báo cáo độ phủ bản nháp
  const covDraft = expectStatus(await api('GET', `/curricula/${currId}/plo-clo-coverage`, ADMIN), 200);
  assert.equal(covDraft.summary.total_plos, 3);
  assert.equal(covDraft.summary.covered_plos, 2);
  assert.equal(covDraft.summary.uncovered_plos, 1);
  assert.equal(covDraft.summary.mastered_plos, 1);
  assert.equal(covDraft.summary.total_clos, 3);
  assert.equal(covDraft.summary.mapped_clos, 2);
  assert.equal(covDraft.summary.unlinked_clos, 1);
  assert.deepEqual(covDraft.uncovered_plos.map((p) => p.code), ['PLO3']);
  assert.deepEqual(covDraft.plos_without_mastered.map((p) => p.code).sort(), ['PLO2', 'PLO3']);
  assert.deepEqual(covDraft.unlinked_clos.map((c) => c.code), ['CLO3']);

  // Gửi duyệt & Ban hành Khung CT v1.0 -> đóng băng PLO & ma trận vào snapshot v1
  expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
  const pubCurr = expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v2026.1' }), 200);
  currV1Id = pubCurr.version_id;
  assert.equal(pubCurr.snapshot.plos.length, 3);
  assert.equal(pubCurr.snapshot.plo_clo_mappings.length, 3);

  // Chặn sửa PLO & Ma trận trên khung đã PUBLISHED
  expectStatus(await api('POST', `/curricula/${currId}/plos`, ADMIN, { code: 'PLO4', description: 'Thêm lén' }), 409, 'CURRICULUM_PUBLISHED_READONLY');
  expectStatus(await api('PUT', `/curricula/${currId}/plo-clo-matrix`, ADMIN, { mappings: [] }), 409, 'CURRICULUM_PUBLISHED_READONLY');

  // Mở phiên bản v2 cho Khung CT, xóa PLO3 và cập nhật ma trận -> Snapshot v1 phải giữ nguyên 3 PLO & 3 mapping
  expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, ADMIN, { action: 'START_NEW_VERSION' }), 200);
  const v2Plos = expectStatus(await api('GET', `/curricula/${currId}/plos`, ADMIN), 200);
  const draftPlo3 = v2Plos.items.find((p) => p.code === 'PLO3');
  assert.ok(draftPlo3, 'Bản nháp v2 phải nhân bản đủ 3 PLO');
  expectStatus(await api('DELETE', `/plos/${draftPlo3.id}`, ADMIN), 200);

  const v1MatrixFrozen = expectStatus(await api('GET', `/curricula/${currId}/plo-clo-matrix?version_id=${currV1Id}`, ADMIN), 200);
  assert.equal(v1MatrixFrozen.is_editable, false);
  assert.equal(v1MatrixFrozen.plos.length, 3, 'Snapshot PLO của v1 không bị ảnh hưởng khi xóa PLO3 ở v2');
  assert.equal(v1MatrixFrozen.mappings.length, 3, 'Snapshot Ma trận của v1 phải giữ nguyên 3 ánh xạ');
});

await t('P2-11-MULTI-INSTRUCTOR', 'Nhiều giảng viên đồng biên soạn & đứng lớp: RBAC scope, tìm kiếm & bảo vệ quyền xóa', async () => {
  const gvCo = expectStatus(await api('POST', '/users', ADMIN, {
    code: 'GV-CO-P2',
    email: 'gv.co.p2@lmsplus.edu.vn',
    full_name: 'TS. Phạm Đồng Biên Soạn',
    roles: ['INSTRUCTOR'],
    department_id: 'khoi_5',
    password: 'Password@2026!',
  }), 201);
  const gvCls = expectStatus(await api('POST', '/users', ADMIN, {
    code: 'GV-CLS-P2',
    email: 'gv.cls.p2@lmsplus.edu.vn',
    full_name: 'ThS. Lê Đứng Lớp',
    roles: ['INSTRUCTOR'],
    department_id: deptKtpmId,
    password: 'Password@2026!',
  }), 201);
  const GV_CO = await login('gv.co.p2@lmsplus.edu.vn', 'Password@2026!');
  const GV_CLS = await login('gv.cls.p2@lmsplus.edu.vn', 'Password@2026!');

  // Trưởng bộ môn có quyền chọn GV trong bộ môn mình quản lý
  const hodMe = expectStatus(await api('GET', '/me', HOD_HEADERS), 200);
  assert.equal(hodMe.can_pick_instructor, true);
  const hodUsers = expectStatus(await api('GET', '/users?role=INSTRUCTOR', HOD_HEADERS), 200);
  assert.ok(hodUsers.items.some((u) => u.id === gvUserId));
  assert.ok(hodUsers.items.some((u) => u.id === gvCls.id));
  assert.ok(!hodUsers.items.some((u) => u.id === gvCo.id));

  // Tạo môn học với 2 giảng viên biên soạn (gvUserId chính + gvCo phụ)
  const teamCourse = expectStatus(await api('POST', '/courses', ADMIN, {
    code: 'CRS-P2-TEAM',
    title: 'Môn học Đồng giảng dạy',
    department_id: deptKtpmId,
    author_instructor_ids: [gvUserId, gvCo.id],
    status: 'DRAFT',
  }), 201);
  assert.deepEqual(teamCourse.author_instructor_ids, [gvUserId, gvCo.id]);

  // GV đồng biên soạn (khác khoa) vẫn thấy môn ở danh sách & cây ngân hàng, xem chi tiết, sửa đề cương/nội dung
  const coList = expectStatus(await api('GET', '/courses', GV_CO), 200);
  assert.ok(coList.items.some((c) => c.id === teamCourse.id));
  const coBankTree = expectStatus(await api('GET', '/banks/tree', GV_CO), 200);
  assert.ok(coBankTree.courses.some((c) => c.id === teamCourse.id));

  const coDetail = expectStatus(await api('GET', `/courses/${teamCourse.id}`, GV_CO), 200);
  assert.equal(coDetail.capabilities.can_manage, true);
  assert.equal(coDetail.capabilities.can_delete, false);

  const chCo = expectStatus(await api('POST', `/courses/${teamCourse.id}/chapters`, GV_CO, { title: 'Chương 1 (Đồng biên soạn)' }), 201);
  const lsCo = expectStatus(await api('POST', `/chapters/${chCo.id}/lessons`, GV_CO, { title: 'Bài 1', duration_minutes: 30 }), 201);
  expectStatus(await api('PATCH', `/courses/${teamCourse.id}`, GV_CO, { description: 'Cập nhật bởi đồng giảng viên' }), 200);
  const qCo = expectStatus(await api('POST', '/banks/questions', GV_CO, {
    course_id: teamCourse.id,
    lesson_id: lsCo.id,
    bank_scope: 'TEACHING_BANK',
    question_type: 'TRUE_FALSE',
    prompt: 'Câu hỏi kiểm thử đồng biên soạn',
    answer_key: { boolean_answer: true },
    difficulty: 'MEDIUM',
  }), 201);
  if (qCo?.asset_id) {
    expectStatus(await api('POST', `/assets/${qCo.asset_id}/workflow`, GV_CO, { action: 'SUBMIT_REVIEW', comment: 'Gửi duyệt' }), 200);
    expectStatus(await api('POST', `/assets/${qCo.asset_id}/workflow`, ADMIN, { action: 'APPROVE_STEP', comment: 'Duyệt' }), 200);
    expectStatus(await api('POST', `/assets/${qCo.asset_id}/workflow`, ADMIN, { action: 'PUBLISH_OFFICIAL', comment: 'Chính thức' }), 200);
  }

  // Đồng biên soạn không được thay đổi danh sách author hoặc xóa môn của GV chính
  expectStatus(await api('PATCH', `/courses/${teamCourse.id}`, GV_CO, { author_instructor_ids: [gvCo.id] }), 403, 'COURSE_MANAGE_FORBIDDEN');
  expectStatus(await api('DELETE', `/courses/${teamCourse.id}`, GV_CO), 403, 'COURSE_DELETE_FORBIDDEN');

  // Xuất bản môn & tạo lớp giao cho GV_CLS đứng lớp (GV lớp thấy môn và xuất hiện trong teaching_instructors)
  const lsCoDetail = expectStatus(await api('GET', `/lessons/${lsCo.id}`, GV_CO), 200);
  expectStatus(await api('PUT', `/lessons/${lsCo.id}/content`, GV_CO, {
    base_revision: lsCoDetail.revision,
    blocks: [{ block_type: 'paragraph', content: { text: 'Nội dung bài 1 do giảng viên đồng biên soạn soạn thảo.' } }],
  }), 200);
  expectStatus(await api('POST', `/lessons/${lsCo.id}/publish`, GV_CO), 200);
  expectStatus(await api('POST', `/courses/${teamCourse.id}/status`, GV_CO, { status: 'PUBLISHED' }), 200);
  const teamCls = expectStatus(await api('POST', '/classes', ADMIN, {
    code: 'CLS-TEAM-01',
    title: 'Lớp đồng giảng dạy',
    course_id: teamCourse.id,
    instructor_id: gvCls.id,
    start_date: '2026-10-01',
    end_date: '2026-12-30',
    class_origin: 'STANDALONE',
    standalone_reason: 'Lớp kiểm thử giảng viên đứng lớp',
    max_students: 35,
  }), 201);
  expectStatus(await api('POST', `/classes/${teamCls.id}/staff`, ADMIN, { user_id: gvCo.id, staff_role: 'CO_INSTRUCTOR' }), 201);

  const byClsInstr = expectStatus(await api('GET', `/courses?instructor_id=${gvCls.id}`, ADMIN), 200);
  const hit = byClsInstr.items.find((c) => c.id === teamCourse.id);
  assert.ok(hit, 'Lọc theo GV đứng lớp phải tìm thấy môn học');
  assert.ok(hit.teaching_instructors.some((u) => u.id === gvCls.id));
  assert.ok(hit.teaching_instructors.some((u) => u.id === gvCo.id));

  const clsView = expectStatus(await api('GET', `/courses/${teamCourse.id}`, GV_CLS), 200);
  assert.equal(clsView.capabilities.can_manage, false);
});

await db.close();
fs.rmSync(process.env.LMSPLUS_DB_PATH, { force: true });
fs.rmSync(process.env.LMSPLUS_UPLOADS_DIR, { recursive: true, force: true });

console.log('----------------------------------------------------------------------');
console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
if (failed > 0) process.exit(1);
