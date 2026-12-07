#!/usr/bin/env node
/**
 * LMSPLUS — PHASE 1 CURRICULUM LIFECYCLE, IMMUTABLE SNAPSHOT & COHORT PINNING TEST SUITE
 * Kiểm thử 10 yêu cầu bắt buộc của Phase 1 (Vòng đời CT, Snapshot bất biến, Khởi tạo khóa/lớp thống nhất & Backfill an toàn).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `phase1-versioning-${process.pid}.sqlite`);
process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-phase1-${process.pid}`);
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

const login = async (identifier) => {
  const r = await invokeApi('POST', '/api/v1/elearning/auth/login', {}, { identifier, password: '123456' });
  assert.equal(r.status, 200, `login ${identifier} failed`);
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

const staffUser = await db.prepare("SELECT * FROM users WHERE roles_json LIKE '%\"ACADEMIC_STAFF\"%' LIMIT 1").get();
const ADMIN = await login('admin@lmsplus.edu.vn');
const STAFF = await login(staffUser ? staffUser.email : 'admin@lmsplus.edu.vn');
const GV = await login('thuha.gv@lmsplus.edu.vn');
const gvRow = await db.prepare("SELECT id FROM users WHERE email = 'thuha.gv@lmsplus.edu.vn'").get();
const hs1 = await db.prepare("SELECT id FROM users WHERE code = 'HS50101'").get();

console.log('======================================================================');
console.log(' LMSPLUS — PHASE 1 LIFECYCLE, SNAPSHOT & LEGACY VERSIONING SUITE');
console.log('======================================================================');

let courseAId = '';
let courseAV1Id = '';
let courseAV2Id = '';
let draftOnlyCourseId = '';
let currId = '';
let currSubjAId = '';
let currVer1Id = '';
let cohort1Id = '';

// Chuẩn bị 2 môn học: Môn A đã xuất bản v1, Môn B chưa từng xuất bản course_versions
await t('P1-SETUP', 'Chuẩn bị môn học có phiên bản PUBLISHED (Môn A) và môn chưa xuất bản (Môn B)', async () => {
  const crsA = expectStatus(await api('POST', '/courses', ADMIN, {
    code: 'P1-MODA',
    title: 'Môn A Chuẩn Snapshot',
    instructor_id: gvRow.id,
    department_id: 'khoi_5',
  }), 201);
  courseAId = crsA.id;

  expectStatus(await api('PUT', `/courses/${courseAId}/training-profile`, ADMIN, {
    minutes_per_period: 60,
    reference_tuition_fee: 2000000,
    outcomes: ['CLO-1 Phân tích hệ thống'],
  }), 200);
  expectStatus(await api('PUT', `/courses/${courseAId}/assessment-components`, ADMIN, {
    items: [
      { code: 'CC', title: 'Chuyên cần', weight_pct: 20, source_type: 'ATTENDANCE' },
      { code: 'CK', title: 'Cuối khóa', weight_pct: 80, source_type: 'EXAM' },
    ],
  }), 200);

  const ch = expectStatus(await api('POST', `/courses/${courseAId}/chapters`, ADMIN, { title: 'Chương 1 Môn A' }), 201);
  const les = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, ADMIN, { title: 'Bài 1 Môn A' }), 201);
  const rev = (await db.prepare('SELECT working_draft_revision FROM lessons WHERE id = ?').get(les.id)).working_draft_revision;
  expectStatus(await api('PUT', `/lessons/${les.id}/content`, ADMIN, {
    base_revision: rev,
    blocks: [{ id: 'b_p1_1', block_type: 'paragraph', sort_order: 1, content: { text: 'Nội dung Môn A V1' } }],
  }), 200);
  expectStatus(await api('POST', `/lessons/${les.id}/publish`, ADMIN, {}), 200);

  // Giảng viên thường không được tự duyệt xuất bản phiên bản chính thức course_versions -> 403
  expectStatus(await api('POST', `/courses/${courseAId}/versions`, GV, { version_label: 'v1.0-bypass' }), 403);

  const pubA = expectStatus(await api('POST', `/courses/${courseAId}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v2026.1' }), 200);
  courseAV1Id = pubA.version_id;
  assert.ok(courseAV1Id, 'Phải có course_version_id sau khi ban hành');

  const crsB = expectStatus(await api('POST', '/courses', ADMIN, {
    code: 'P1-UNPUB',
    title: 'Môn B Chưa Xuất Bản',
    instructor_id: gvRow.id,
    department_id: 'khoi_5',
  }), 201);
  draftOnlyCourseId = crsB.id;
});

// Case 1 & 2 & 3 & 4: DRAFT -> PENDING_APPROVAL -> PUBLISHED lifecycle strict checks
await t('P1-1-4-LIFECYCLE', 'Khung mới là DRAFT; chặn mở lớp khi DRAFT/PENDING_APPROVAL; khóa sửa khi PENDING_APPROVAL; cấm nhảy cóc APPROVE từ DRAFT hay PATCH status ACTIVE', async () => {
  const created = expectStatus(await api('POST', '/curricula', STAFF, {
    code: 'KCT-P1-01',
    title: 'Khung CT Kiểm thử Phase 1',
    department_id: 'khoi_5',
    status: 'ACTIVE', // phải bị ép về DRAFT
  }), 201);
  currId = created.id;
  assert.equal(created.status, 'DRAFT');
  assert.equal(created.lifecycle_status, 'DRAFT');
  assert.equal(created.is_editable, true);

  // Cấm dùng PATCH /curricula/:id để chuyển status = ACTIVE
  expectStatus(await api('PATCH', `/curricula/${currId}`, ADMIN, { status: 'ACTIVE' }), 422, 'LIFECYCLE_BYPASS_FORBIDDEN');

  // Mở lớp khi DRAFT -> 422 CURRICULUM_NOT_PUBLISHED
  expectStatus(await api('POST', '/cohorts', ADMIN, { curriculum_id: currId, code: 'COH-BLK-DRAFT', title: 'Chặn DRAFT' }), 422, 'CURRICULUM_NOT_PUBLISHED');
  expectStatus(await api('POST', '/training/cohorts/initialize', ADMIN, { curriculum_id: currId, code: 'WIZ-BLK-DRAFT', title: 'Chặn Wizard DRAFT' }), 422, 'CURRICULUM_NOT_PUBLISHED');

  // Thêm Môn A vào khung (10 tiết * 60 phút/tiết = 10 giờ, không phải *45)
  const subA = expectStatus(await api('POST', `/curricula/${currId}/subjects`, ADMIN, {
    course_id: courseAId,
    semester_order: 1,
    planned_periods: 10,
    is_mandatory: true,
  }), 201);
  currSubjAId = subA.id;
  assert.equal(subA.planned_hours, 10);

  // Kiểm tra PUT /structure tôn trọng minutes_per_period=60 của Môn A
  const structRes = expectStatus(await api('PUT', `/curricula/${currId}/structure`, ADMIN, {
    items: [{ id: currSubjAId, semester_order: 1, sort_order: 10, planned_periods: 12, is_mandatory: true, prerequisite_course_ids: [] }],
  }), 200);
  assert.equal(structRes.totals.total_hours, 12, '12 tiết x 60 phút phải ra đúng 12 giờ');

  // Không được APPROVE_PUBLISH trực tiếp từ DRAFT -> 422 APPROVAL_REQUIRED_BEFORE_PUBLISH
  expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 422, 'APPROVAL_REQUIRED_BEFORE_PUBLISH');

  // Gửi duyệt -> PENDING_APPROVAL -> Khóa toàn bộ API sửa
  const pending = expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
  assert.equal(pending.lifecycle_status, 'PENDING_APPROVAL');

  expectStatus(await api('PATCH', `/curricula/${currId}`, ADMIN, { title: 'Sửa lén khi chờ duyệt' }), 409, 'CURRICULUM_PENDING_APPROVAL');
  expectStatus(await api('POST', `/curricula/${currId}/subjects`, ADMIN, { course_id: draftOnlyCourseId }), 409, 'CURRICULUM_PENDING_APPROVAL');
  expectStatus(await api('PUT', `/curricula/${currId}/stages`, ADMIN, { items: [{ code: 'GD1', title: 'GĐ1' }] }), 409, 'CURRICULUM_PENDING_APPROVAL');
  expectStatus(await api('PUT', `/curricula/${currId}/service-fees`, ADMIN, { items: [{ code: 'F1', title: 'Phí', amount: 1000 }] }), 409, 'CURRICULUM_PENDING_APPROVAL');
  expectStatus(await api('PUT', `/curricula/${currId}/blueprint`, ADMIN, { target_audience: 'Học sinh' }), 409, 'CURRICULUM_PENDING_APPROVAL');
  expectStatus(await api('PUT', `/curricula/${currId}/session-plans/${courseAId}`, ADMIN, { items: [{ title: 'B1', duration_minutes: 60 }] }), 409, 'CURRICULUM_PENDING_APPROVAL');

  // Mở lớp khi PENDING_APPROVAL -> 422 CURRICULUM_NOT_PUBLISHED
  expectStatus(await api('POST', '/cohorts', ADMIN, { curriculum_id: currId, code: 'COH-BLK-PEND', title: 'Chặn PENDING' }), 422, 'CURRICULUM_NOT_PUBLISHED');

  // Trả về nháp để thêm Môn B chưa xuất bản -> chặn ban hành 422 SUBJECT_VERSION_NOT_PUBLISHED
  expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, ADMIN, { action: 'RETURN_DRAFT' }), 200);
  const subB = expectStatus(await api('POST', `/curricula/${currId}/subjects`, ADMIN, { course_id: draftOnlyCourseId, planned_periods: 8 }), 201);
  expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 422, 'SUBJECT_VERSION_NOT_PUBLISHED');

  // Trả về nháp, gỡ Môn B, gửi duyệt lại và ban hành chính thức v2026.1
  expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, ADMIN, { action: 'RETURN_DRAFT' }), 200);
  expectStatus(await api('DELETE', `/curricula/${currId}/subjects/${subB.id}`, ADMIN), 200);
  expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
  const pubRes = expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, ADMIN, {
    action: 'APPROVE_PUBLISH',
    version_label: 'v2026.1',
  }), 200);
  assert.equal(pubRes.lifecycle_status, 'PUBLISHED');
  currVer1Id = pubRes.version_id;
  assert.ok(pubRes.snapshot.subjects[0].course_version_id === courseAV1Id, 'Snapshot phải ghim chính xác course_version_id v1 của Môn A');
  assert.equal(pubRes.snapshot.curriculum.code, 'KCT-P1-01');
  assert.equal(pubRes.snapshot.subjects[0].assessment_components.length, 2);
});

// Case 5: Khung đã PUBLISHED không cho sửa trực tiếp bất kỳ API nào
await t('P1-5-PUBLISHED-READONLY', 'Khung chương trình PUBLISHED khóa cứng mọi API sửa trực tiếp', async () => {
  expectStatus(await api('PATCH', `/curricula/${currId}`, ADMIN, { title: 'Ghi đè trực tiếp' }), 409, 'CURRICULUM_PUBLISHED_READONLY');
  expectStatus(await api('POST', `/curricula/${currId}/subjects`, ADMIN, { course_id: draftOnlyCourseId }), 409, 'CURRICULUM_PUBLISHED_READONLY');
  expectStatus(await api('PATCH', `/curricula/${currId}/subjects/${currSubjAId}`, ADMIN, { planned_periods: 99 }), 409, 'CURRICULUM_PUBLISHED_READONLY');
  expectStatus(await api('DELETE', `/curricula/${currId}/subjects/${currSubjAId}`, ADMIN), 409, 'CURRICULUM_PUBLISHED_READONLY');
  expectStatus(await api('PUT', `/curricula/${currId}/stages`, ADMIN, { items: [{ code: 'S1', title: 'S1' }] }), 409, 'CURRICULUM_PUBLISHED_READONLY');
  expectStatus(await api('PUT', `/curricula/${currId}/structure`, ADMIN, { items: [{ id: currSubjAId, planned_periods: 99 }] }), 409, 'CURRICULUM_PUBLISHED_READONLY');
  expectStatus(await api('PUT', `/curricula/${currId}/service-fees`, ADMIN, { items: [] }), 409, 'CURRICULUM_PUBLISHED_READONLY');
  expectStatus(await api('PUT', `/curricula/${currId}/blueprint`, ADMIN, { final_tuition_fee: 1000, fork_new_version: false }), 409, 'CURRICULUM_PUBLISHED_READONLY');
  expectStatus(await api('PUT', `/curricula/${currId}/session-plans/${courseAId}`, ADMIN, { items: [] }), 409, 'CURRICULUM_PUBLISHED_READONLY');
});

// Case 6 & 7: Mở Lớp khóa học ghim v1 -> Xuất bản Môn A v2 + Mở nháp Khung v2 -> Cohort 1 vẫn đọc và sinh lớp theo Snapshot v1 bất biến
await t('P1-6-7-SNAPSHOT-ISOLATION', 'Mở khóa v1 -> Môn học lên v2 & Khung mở nháp v2 không ảnh hưởng Cohort 1 và Snapshot v1', async () => {
  const coh1 = expectStatus(await api('POST', '/cohorts', ADMIN, {
    curriculum_id: currId,
    code: 'KCT-P1-K01',
    title: 'Khóa K01 chạy Snapshot v2026.1',
    status: 'ACTIVE',
  }), 201);
  cohort1Id = coh1.id;
  assert.equal(coh1.curriculum_version_id, currVer1Id);
  assert.equal(coh1.version_pin_status, 'PINNED');
  assert.equal(coh1.tuition_fee_snapshot, 2000000);

  // Xuất bản phiên bản Môn A v2 và tăng học phí Môn A lên 5,000,000đ
  expectStatus(await api('POST', `/courses/${courseAId}/lifecycle`, ADMIN, { action: 'START_NEW_VERSION' }), 200);
  expectStatus(await api('PUT', `/courses/${courseAId}/training-profile`, ADMIN, {
    reference_tuition_fee: 5000000,
    minutes_per_period: 60,
  }), 200);
  const pubA2 = expectStatus(await api('POST', `/courses/${courseAId}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v2026.2' }), 200);
  courseAV2Id = pubA2.version_id;
  assert.notEqual(courseAV2Id, courseAV1Id);

  // Mở phiên bản nháp Khung v2 & thay đổi cấu trúc/học phí
  const draftV2 = expectStatus(await api('POST', `/curricula/${currId}/lifecycle`, ADMIN, { action: 'START_NEW_VERSION' }), 200);
  assert.equal(draftV2.lifecycle_status, 'DRAFT');
  expectStatus(await api('PUT', `/curricula/${currId}/structure`, ADMIN, {
    items: [{ id: currSubjAId, semester_order: 2, sort_order: 10, planned_periods: 30, is_mandatory: true, prerequisite_course_ids: [] }],
  }), 200);

  // Khung đang là DRAFT v2 nên không cho mở lớp khóa mới
  expectStatus(await api('POST', '/cohorts', ADMIN, {
    curriculum_id: currId,
    code: 'COH-BLK-V2DRAFT',
    title: 'Khóa mới bị chặn khi v2 đang DRAFT',
  }), 422, 'CURRICULUM_NOT_PUBLISHED');

  // Nhưng Cohort K01 đã mở từ v2026.1 vẫn đọc và có sẵn lớp môn theo ĐÚNG Snapshot v2026.1 (12 tiết, 2tr, Môn A v1)!
  const coh1DetailBefore = expectStatus(await api('GET', `/cohorts/${cohort1Id}`, ADMIN), 200);
  assert.equal(coh1DetailBefore.pinned_curriculum_version.version_label, 'v2026.1');
  assert.equal(coh1DetailBefore.curriculum_subjects[0].planned_periods, 12, 'Cohort K01 phải đọc đúng 12 tiết từ snapshot v1, không bị nhảy 30 tiết của nháp v2');
  assert.equal(coh1DetailBefore.curriculum_subjects[0].course_version_id, courseAV1Id);
  assert.equal(coh1DetailBefore.subject_classes.length, 1, 'Tạo khóa có 1 môn phải tự sinh đủ 1 lớp môn tương ứng!');
  assert.equal(coh1DetailBefore.subject_classes[0].course_version_id, courseAV1Id, 'Lớp sinh từ Cohort K01 phải ghim đúng Môn A v1 từ Snapshot v1, không lấy v2 mới nhất!');

  const gen1 = expectStatus(await api('POST', `/cohorts/${cohort1Id}/generate-classes`, ADMIN, {}), 201);
  assert.equal(gen1.created.length, 0);
  assert.equal(gen1.skipped.length, 1);
  const clsDetail1 = expectStatus(await api('GET', `/classes/${coh1DetailBefore.subject_classes[0].id}`, ADMIN), 200);
  assert.equal(clsDetail1.course_version_id, courseAV1Id);
  assert.equal(coh1DetailBefore.outcomes?.source, 'PINNED_SNAPSHOT', 'Cohort phải trả về chuẩn đầu ra gắn snapshot đã ghim');

  // Kiểm tra Khóa học mẫu coh_k5_5a1 & Blueprint khung ct trả đầy đủ Chuẩn đầu ra (PLO, CLO, Ma trận I/R/M)
  const seededCoh = expectStatus(await api('GET', '/cohorts/coh_k5_5a1', ADMIN), 200);
  assert.equal(seededCoh.outcomes?.plos?.length, 3, 'Khóa coh_k5_5a1 phải hiển thị đủ 3 PLO từ Khung CT');
  assert.equal(seededCoh.outcomes?.summary?.total_clos, 5, 'Khóa coh_k5_5a1 phải phân giải đủ 5 CLO của Toán 5 & Tiếng Việt 5');
  assert.equal(seededCoh.outcomes?.mappings?.length, 5, 'Khóa coh_k5_5a1 phải có đủ 5 ánh xạ PLO-CLO');
  assert.equal(seededCoh.outcomes?.summary?.coverage_pct, 100);
  const currBp = expectStatus(await api('GET', '/curricula/curr_tieuhoc_k5/blueprint', ADMIN), 200);
  assert.equal(currBp.plos?.length, 3, 'Blueprint Khung CT phải trả danh sách PLO để xem trước khi tạo Khóa');
});

// Case 8: Transaction rollback khi thiếu course_version đã phát hành trong lúc mở lớp (không tự INSERT PUBLISHED)
await t('P1-8-TX-ROLLBACK', 'Không tự phát hành hộ course_versions khi khởi tạo khóa học; lỗi giữa transaction tự rollback hoàn toàn', async () => {
  // Tạo 1 Khung snapshot v2 có Môn A (ok), nhưng cố tình gắn Môn B chưa xuất bản vào snapshot (hoặc kiểm tra lỗi thiếu course_version trong snapshot) -> verify rollback
  const beforeCohorts = (await db.prepare('SELECT COUNT(*) n FROM program_cohorts').get()).n;
  const beforeClasses = (await db.prepare('SELECT COUNT(*) n FROM subject_classes').get()).n;
  const beforeCourseVers = (await db.prepare('SELECT COUNT(*) n FROM course_versions').get()).n;

  // Tạo Khung CT test có snapshot chứa Môn B chưa có published course_version (giả lập dữ liệu cũ chuyển sang v1)
  const currRb = expectStatus(await api('POST', '/curricula', ADMIN, { code: 'KCT-RB-01', title: 'Khung Test Rollback' }), 201);
  expectStatus(await api('POST', `/curricula/${currRb.id}/subjects`, ADMIN, { course_id: courseAId, planned_periods: 10 }), 201);
  expectStatus(await api('POST', `/curricula/${currRb.id}/subjects`, ADMIN, { course_id: draftOnlyCourseId, planned_periods: 10 }), 201);
  expectStatus(await api('POST', `/curricula/${currRb.id}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
  // Bước PUBLISH tự nó đã chặn vì Môn B chưa phát hành -> kiểm tra DB không có bất kỳ course_versions mới nào bị tự ý INSERT!
  expectStatus(await api('POST', `/curricula/${currRb.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 422, 'SUBJECT_VERSION_NOT_PUBLISHED');

  // Tiếp tục kiểm tra rollback khi 1 snapshot có Môn A (tạo lớp #1 trong tx) + Môn B không có version (lỗi ở lớp #2): lớp #1 và cohort phải bị rollback 100%
  await db.prepare("UPDATE curricula SET lifecycle_status = 'PUBLISHED', status = 'ACTIVE' WHERE id = ?").run(currRb.id);
  const brokenVerId = 'kver_broken_rb';
  await db.prepare(
    `INSERT INTO curriculum_versions (id, curriculum_id, version_number, version_label, status, snapshot_json, changelog_note, published_at)
     VALUES (?, ?, 1, 'v1.0-broken', 'PUBLISHED', ?, 'Test atomicity rollback', ?)`
  ).run(
    brokenVerId,
    currRb.id,
    JSON.stringify({
      version_label: 'v1.0-broken',
      final_tuition_fee: 1000000,
      subjects: [
        { course_id: courseAId, course_code: 'P1-MODA', course_title: 'Môn A', course_version_id: courseAV1Id, planned_periods: 10 },
        { course_id: draftOnlyCourseId, course_code: 'P1-UNPUB', course_title: 'Môn B', course_version_id: null, planned_periods: 10 },
      ],
    }),
    new Date().toISOString()
  );

  const wizFail = await api('POST', '/training/cohorts/initialize', ADMIN, {
    curriculum_id: currRb.id,
    curriculum_version_id: brokenVerId,
    code: 'COH-RB-FAIL',
    title: 'Khóa phải Rollback toàn phần',
  });
  assert.equal(wizFail.status, 422);

  const afterCohorts = (await db.prepare('SELECT COUNT(*) n FROM program_cohorts').get()).n;
  const afterClasses = (await db.prepare('SELECT COUNT(*) n FROM subject_classes').get()).n;
  const afterCourseVers = (await db.prepare('SELECT COUNT(*) n FROM course_versions').get()).n;
  assert.equal(afterCohorts, beforeCohorts, 'Cohort dở dang phải bị rollback sạch');
  assert.equal(afterClasses, beforeClasses, 'Lớp môn thứ nhất tạo trước lỗi phải bị rollback sạch');
  assert.equal(afterCourseVers, beforeCourseVers, 'Tuyệt đối không tự ý INSERT course_versions PUBLISHED');
});

// Case 9 & 10: Nâng cấp phiên bản có kiểm soát + Kiểm toán & Backfill an toàn dữ liệu cũ
await t('P1-9-10-UPGRADE-LEGACY', 'Nâng cấp phiên bản lớp có log & Audit/Backfill an toàn lớp cũ không đoán bừa bản mới nhất', async () => {
  // Nâng cấp lớp K01 của Cohort K01 từ Môn A v1 lên Môn A v2
  const cohDetail = expectStatus(await api('GET', `/cohorts/${cohort1Id}`, ADMIN), 200);
  const clsId = cohDetail.subject_classes[0].id;
  const upg = expectStatus(await api('POST', `/classes/${clsId}/upgrade-version`, ADMIN, {
    target_version_id: courseAV2Id,
    upgrade_reason: 'Nâng cấp lên bản Môn A v2 đã duyệt',
    confirmed: true,
  }), 200);
  assert.equal(upg.course_version_id, courseAV2Id);

  // Tạo dữ liệu cũ thiếu curriculum_version_id (mơ hồ khi có >= 2 bản phát hành) và lớp cũ không rõ version
  await db.prepare(
    `INSERT INTO program_cohorts (id, curriculum_id, curriculum_version_id, version_pin_status, code, title, department_id, status, created_at, updated_at)
     VALUES ('coh_legacy_ambig', 'curr_tieuhoc_k5', NULL, 'LEGACY_NEEDS_REVIEW', 'OLD-K5-AMBIG', 'Khóa cũ chưa gắn version', 'khoi_5', 'ACTIVE', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
  ).run();
  await db.prepare(
    `INSERT INTO subject_classes (id, course_id, cohort_id, course_version_id, version_pin_status, code, title, status, department_id, created_at, updated_at)
     VALUES ('sc_legacy_noref', ?, 'coh_legacy_ambig', NULL, 'LEGACY_NEEDS_REVIEW', 'OLD-CLS-NOREF', 'Lớp cũ thiếu course_version', 'ACTIVE', 'khoi_5', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
  ).run(courseAId);

  const audit = expectStatus(await api('GET', '/curricula/legacy-audit', ADMIN), 200);
  assert.ok(audit.summary.cohorts_needs_review >= 1);
  assert.ok(audit.summary.classes_needs_review >= 1);

  // Chạy SAFE_EXACT_ONLY: do các bản phát hành diễn ra SAU created_at 2026-01-01 -> KHÔNG được tự ý gán bừa bản mới nhất!
  const safeRes = expectStatus(await api('POST', '/curricula/legacy-backfill', ADMIN, { mode: 'SAFE_EXACT_ONLY' }), 200);
  assert.equal(safeRes.updated_cohorts.includes('coh_legacy_ambig'), false, 'Không có bằng chứng trước created_at -> cấm gán bừa!');
  assert.equal(safeRes.updated_classes.includes('sc_legacy_noref'), false, 'Không có bằng chứng trước created_at -> cấm gán bừa!');
  assert.ok(safeRes.skipped_needs_review.some((x) => x.id === 'coh_legacy_ambig'));

  // Cố sinh lớp trực tiếp từ cohort cũ chưa ghim snapshot -> chặn 422 COHORT_VERSION_NOT_PINNED
  expectStatus(await api('POST', '/cohorts/coh_legacy_ambig/generate-classes', ADMIN, {}), 422, 'COHORT_VERSION_NOT_PINNED');

  // Backfill thủ công có audit log -> gắn đúng version lịch sử -> generate-classes hoạt động lại an toàn
  const manualRes = expectStatus(await api('POST', '/curricula/legacy-backfill', ADMIN, {
    mode: 'MANUAL',
    resolutions: [
      { entity_type: 'COHORT', id: 'coh_legacy_ambig', version_id: 'cver_k5_v1', note: 'Khớp biên bản mở lớp K5' },
      { entity_type: 'CLASS', id: 'sc_legacy_noref', version_id: courseAV1Id, note: 'Đối soát giáo án cũ Môn A v1' },
    ],
  }), 200);
  assert.ok(manualRes.updated_cohorts.includes('coh_legacy_ambig'));
  assert.ok(manualRes.updated_classes.includes('sc_legacy_noref'));

  const backfilledCoh = await db.prepare('SELECT version_pin_status, curriculum_version_id FROM program_cohorts WHERE id = ?').get('coh_legacy_ambig');
  assert.equal(backfilledCoh.version_pin_status, 'BACKFILLED');
  assert.equal(backfilledCoh.curriculum_version_id, 'cver_k5_v1');

  // Bảo toàn lớp sc_toan5_5a1 được gắn cờ LEGACY_LIVE_STUDIO
  const studioCls = await db.prepare("SELECT version_pin_status, course_version_id FROM subject_classes WHERE id = 'sc_toan5_5a1'").get();
  assert.equal(studioCls.version_pin_status, 'LEGACY_LIVE_STUDIO');
  assert.equal(studioCls.course_version_id, null);
});

await db.close();
fs.rmSync(process.env.LMSPLUS_DB_PATH, { force: true });
fs.rmSync(process.env.LMSPLUS_UPLOADS_DIR, { recursive: true, force: true });

console.log('----------------------------------------------------------------------');
console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
if (failed > 0) process.exit(1);
