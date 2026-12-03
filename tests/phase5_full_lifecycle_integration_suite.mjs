#!/usr/bin/env node
/**
 * LMSPLUS — PHASE 5 FULL LIFECYCLE E2E INTEGRATION, MIGRATION & RBAC SUITE (§4.18)
 * Kiểm thử xuyên suốt toàn bộ chuỗi nghiệp vụ:
 *  - [P5-01] Rà soát toàn bộ migration 010..018 (UP & DOWN), tương thích PostgreSQL 18 & phạm vi bảng backup/migrate
 *  - [P5-02] Chuỗi 13 bước liên thông: Môn học -> CLO -> Ban hành -> Khung CT -> PLO/Ma trận -> Ban hành -> Khóa học -> Sinh lớp môn -> Buổi học/TKB -> Điểm danh/Nhật ký -> Học viên học & thi/bài tập -> Sổ điểm -> Giờ giảng/Chốt công/Xuất Tài chính
 *  - [P5-03] RBAC, Data Scope & Bảo toàn danh sách Nhân sự Khoa/Bộ môn
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `phase5-e2e-${process.pid}.sqlite`);
process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-p5-e2e-${process.pid}`);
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
    if (err.stack) console.error(err.stack.split('\n').slice(1, 6).join('\n'));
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

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN = await login('admin@lmsplus.edu.vn');
const GV = await login('thuha.gv@lmsplus.edu.vn');
const STAFF = await login('giaovu@lmsplus.edu.vn');
const HS1 = await login('HS50101');
const gvRow = await db.prepare("SELECT id FROM users WHERE email = 'thuha.gv@lmsplus.edu.vn'").get();
const hs1Row = await db.prepare("SELECT id FROM users WHERE code = 'HS50101'").get();

console.log('======================================================================');
console.log(' LMSPLUS — PHASE 5 FULL 13-STEP E2E LIFECYCLE, MIGRATIONS & RBAC SUITE');
console.log('======================================================================');

await t('P5-01-MIGRATIONS-AND-BACKUP-DISCOVERY', 'Kiểm tra toàn bộ migration 010..018 (UP/DOWN) & đồng bộ script backup/migrate PG18', async () => {
  const migDir = path.join(ROOT_DIR, 'database', 'migrations');
  const files = fs.readdirSync(migDir);
  assert.ok(files.includes('010_postgres18_live_schema.sql'));

  const upFiles = files.filter((f) => /^(01[1-9]|0[2-9]\d|[1-9]\d{2,})_.*_up\.sql$/i.test(f)).sort();
  assert.ok(upFiles.length >= 8, `Phải có ít nhất 8 incremental UP migrations (011..018), thấy ${upFiles.length}`);

  const discoveredTables = new Set();
  for (const up of ['010_postgres18_live_schema.sql', ...upFiles]) {
    const upSql = fs.readFileSync(path.join(migDir, up), 'utf8');
    assert.match(upSql, /\bBEGIN;/, `${up} phải có BEGIN;`);
    assert.match(upSql, /\bCOMMIT;/, `${up} phải có COMMIT;`);
    assert.equal(/\bPRAGMA\b|\bAUTOINCREMENT\b|\bINSERT\s+OR\b/i.test(upSql), false, `${up} chứa cú pháp SQLite-only`);
    for (const m of upSql.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-z0-9_]+)/gi)) {
      discoveredTables.add(m[1]);
    }
    if (up !== '010_postgres18_live_schema.sql') {
      const down = up.replace(/_up\.sql$/i, '_down.sql');
      assert.ok(files.includes(down), `Thiếu migration rollback ${down}`);
      const downSql = fs.readFileSync(path.join(migDir, down), 'utf8');
      assert.match(downSql, /\bBEGIN;/, `${down} phải có BEGIN;`);
      assert.match(downSql, /\bCOMMIT;/, `${down} phải có COMMIT;`);
    }
  }

  for (const requiredTable of [
    'department_memberships',
    'course_clos',
    'curriculum_plos',
    'plo_clo_mappings',
    'resource_assets',
    'exam_blueprints',
    'rbac_role_permissions',
    'rbac_roles',
  ]) {
    assert.ok(discoveredTables.has(requiredTable), `Migration set phải chứa bảng ${requiredTable}`);
  }

  const backupScript = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'backup-restore-pg.mjs'), 'utf8');
  const migrateScript = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'migrate-sqlite-to-pg.mjs'), 'utf8');
  assert.match(backupScript, /readdirSync\(migrationsDir\)/, 'backup-restore-pg.mjs phải tự động quét migration 011+');
  assert.match(migrateScript, /01\[1-9\]/, 'migrate-sqlite-to-pg.mjs phải hỗ trợ migration 011..019+');
});

await t('P5-02-FULL-13-STEP-LIFECYCLE', 'Chuỗi liên thông 13 bước: Môn học -> CLO -> Khung CT -> PLO -> Khóa -> Lớp -> Buổi học -> Điểm danh -> Học/Thi -> Sổ điểm -> Giờ giảng & Tài chính', async () => {
  // (1) Tạo môn học DRAFT, thêm Topic -> Chapter -> Lesson (video STRICT + publish), cấu hình đánh giá 100%
  const crs = expectStatus(await api('POST', '/courses', ADMIN, {
    code: 'P5-MATH-101',
    title: 'Toán Ứng dụng Khối 5 (Phase 5 E2E)',
    instructor_id: gvRow.id,
    department_id: 'khoi_5',
  }), 201);
  assert.equal(crs.lifecycle_status || crs.status, 'DRAFT');

  expectStatus(await api('PUT', `/courses/${crs.id}/training-profile`, ADMIN, {
    minutes_per_period: 45,
    reference_tuition_fee: 1500000,
  }), 200);
  expectStatus(await api('PUT', `/courses/${crs.id}/assessment-components`, ADMIN, {
    items: [
      { code: 'CC', title: 'Chuyên cần', weight_pct: 10, source_type: 'ATTENDANCE' },
      { code: 'BT', title: 'Bài tập trực tuyến', weight_pct: 40, source_type: 'ASSIGNMENT' },
      { code: 'CK', title: 'Kiểm tra cuối khóa', weight_pct: 50, source_type: 'EXAM' },
    ],
  }), 200);

  const topic = expectStatus(await api('POST', `/courses/${crs.id}/topics`, ADMIN, { title: 'Chủ đề 1' }), 201);
  const ch = expectStatus(await api('POST', `/courses/${crs.id}/chapters`, ADMIN, { title: 'Chương 1', topic_id: topic.id }), 201);
  const les = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, ADMIN, {
    title: 'Bài 1: Khái niệm & Công thức',
    completion_rule: 'VIDEO_AND_QUIZ',
  }), 201);
  const rev = (await db.prepare('SELECT working_draft_revision FROM lessons WHERE id = ?').get(les.id)).working_draft_revision;
  expectStatus(await api('PUT', `/lessons/${les.id}/content`, ADMIN, {
    base_revision: rev,
    blocks: [
      {
        id: 'blk_p5_vid',
        block_type: 'video',
        sort_order: 1,
        content: {
          source_type: 'YOUTUBE',
          video_id: 'dQw4w9WgXcQ',
          title: 'Video bài giảng 100s',
          duration_seconds: 100,
          allow_seeking_ahead: false,
        },
      },
      {
        id: 'blk_p5_mcq',
        block_type: 'inline_mcq',
        sort_order: 2,
        content: {
          question: '1 + 1 bằng mấy?',
          options: [
            { id: 'o1', text: '2', is_correct: true },
            { id: 'o2', text: '3', is_correct: false },
          ],
        },
      },
    ],
  }), 200);
  expectStatus(await api('POST', `/lessons/${les.id}/publish`, ADMIN, {}), 200);

  // (2) Tạo CLO chuẩn hóa & gửi duyệt môn học
  const clo = expectStatus(await api('POST', `/courses/${crs.id}/clos`, ADMIN, {
    code: 'CLO1',
    title: 'Vận dụng công thức',
    description: 'Áp dụng thành thạo công thức cơ bản vào bài toán thực tế',
    bloom_level: 'APPLY',
  }), 201);
  expectStatus(await api('POST', `/courses/${crs.id}/lifecycle`, GV, { action: 'SUBMIT_REVIEW' }), 200);

  // (3) Ban hành môn học -> có course_version_id PUBLISHED
  const crsPub = expectStatus(await api('POST', `/courses/${crs.id}/lifecycle`, ADMIN, {
    action: 'APPROVE_PUBLISH',
    version_label: 'v2026.1',
  }), 200);
  assert.equal(crsPub.lifecycle_status, 'PUBLISHED');
  assert.ok(crsPub.version_id);

  // (4) Tạo khung chương trình DRAFT
  const curr = expectStatus(await api('POST', '/curricula', STAFF, {
    code: 'CT-P5-2026',
    title: 'Khung Chương trình Toán E2E Phase 5',
    department_id: 'khoi_5',
  }), 201);
  assert.equal(curr.lifecycle_status, 'DRAFT');

  // (5) Thêm môn vào khung, tạo PLO & ánh xạ PLO-CLO đạt 100% độ phủ
  expectStatus(await api('POST', `/curricula/${curr.id}/subjects`, STAFF, {
    course_id: crs.id,
    semester_order: 1,
    planned_periods: 12,
    is_mandatory: true,
  }), 201);
  const plo = expectStatus(await api('POST', `/curricula/${curr.id}/plos`, STAFF, {
    code: 'PLO1',
    title: 'Năng lực Toán học',
    description: 'Giải quyết được bài toán thực hành đúng phương pháp',
  }), 201);
  const matrixInfo = expectStatus(await api('GET', `/curricula/${curr.id}/plo-clo-matrix`, STAFF), 200);
  const pinnedClo = matrixInfo.subjects.find((s) => s.course_id === crs.id)?.clos?.find((c) => c.code === 'CLO1');
  assert.ok(pinnedClo?.id, 'Phải nạp CLO từ phiên bản môn học đã ban hành');
  expectStatus(await api('PUT', `/curricula/${curr.id}/plo-clo-matrix`, STAFF, {
    mappings: [{ plo_id: plo.id, clo_id: pinnedClo.id, course_version_id: crsPub.version_id, mapping_level: 'M', contribution_weight: 100 }],
  }), 200);
  const cov = expectStatus(await api('GET', `/curricula/${curr.id}/plo-clo-coverage`, STAFF), 200);
  assert.equal(cov.summary.covered_plos, 1);

  // (6) Gửi duyệt & ban hành khung chương trình -> snapshot bất biến
  expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, STAFF, { action: 'SUBMIT_REVIEW' }), 200);
  const currPub = expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, ADMIN, {
    action: 'APPROVE_PUBLISH',
    version_label: 'v2026.1',
  }), 200);
  assert.equal(currPub.lifecycle_status, 'PUBLISHED');

  // (7) Mở Lớp khóa học & gán học viên HS50101
  const cohort = expectStatus(await api('POST', '/cohorts', STAFF, {
    curriculum_id: curr.id,
    curriculum_version_id: currPub.version_id,
    code: 'K5-P5-E2E',
    title: 'Khóa K5 Phase 5 E2E',
    status: 'ACTIVE',
  }), 201);
  assert.equal(cohort.curriculum_version_id, currPub.version_id);
  expectStatus(await api('POST', `/cohorts/${cohort.id}/students`, STAFF, { students: [hs1Row.id] }), 200);

  // (8) Sinh Lớp môn học từ Snapshot đã ghim
  const genCls = expectStatus(await api('POST', `/cohorts/${cohort.id}/generate-classes`, STAFF, {}), 201);
  assert.equal(genCls.created.length, 1);
  assert.equal(genCls.curriculum_version_id, currPub.version_id);
  const clsId = genCls.created[0].id;
  await db
    .prepare('UPDATE class_enrollments SET enrolled_at = ? WHERE subject_class_id = ? AND student_id = ?')
    .run('2026-01-01T00:00:00Z', clsId, hs1Row.id);
  const clsDetail = expectStatus(await api('GET', `/classes/${clsId}`, STAFF), 200);
  assert.equal(clsDetail.cohort_id, cohort.id);
  assert.equal(clsDetail.course_version_id, crsPub.version_id);
  assert.equal(clsDetail.student_count, 1);

  // (9) Tạo buổi học đã kết thúc trong tháng hiện tại & công bố Thời khóa biểu
  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 3600 * 1000);
  const sessionDate = yesterday.getUTCMonth() === now.getUTCMonth()
    ? yesterday.toISOString().slice(0, 10)
    : now.toISOString().slice(0, 10);
  const periodMonth = sessionDate.slice(0, 7);
  const sesRes = expectStatus(await api('POST', `/classes/${clsId}/sessions`, STAFF, {
    title: 'Buổi 1: Toán ứng dụng',
    date: sessionDate,
    start_time: '00:05',
    end_time: '01:35',
    delivery_mode: 'OFFLINE',
    room_or_link: 'Phòng 5A1',
    instructor_id: gvRow.id,
    schedule_state: 'DRAFT',
  }), 201);
  const sessionId = sesRes.created_ids?.[0] || sesRes.sessions?.[0]?.id || sesRes.id;
  expectStatus(await api('POST', '/timetable/publish', STAFF, { class_ids: [clsId], allow_with_warnings: true }), 200);

  // (10) Điểm danh PRESENT & Xác nhận nhật ký giảng dạy
  expectStatus(await api('PUT', `/sessions/${sessionId}/attendance`, GV, {
    records: [{ student_id: hs1Row.id, status: 'PRESENT', note: 'Đủ mặt' }],
  }), 200);
  const logRes = expectStatus(await api('POST', `/sessions/${sessionId}/confirm-log`, GV, {
    note: 'Hoàn thành đúng tiến độ giảng dạy',
  }), 200);
  assert.ok(['CONFIRMED', 'CONFIRMED_LATE'].includes(logRes.confirmation_status));

  // (11) Giao bài tập ONLINE_DIRECT + bài kiểm tra tự chấm; Học viên hoàn thành video STRICT, làm bài tập & thi
  const asg = expectStatus(await api('POST', `/classes/${clsId}/assignments`, GV, {
    title: 'Bài tập trực tuyến E2E',
    submission_type: 'ONLINE_DIRECT',
    max_score: 10,
    status: 'PUBLISHED',
    attachments: [
      {
        kind: 'INLINE_QUESTION',
        id: 'p5_q1',
        question_type: 'SINGLE_CHOICE',
        prompt: '2 x 5 = ?',
        points: 10,
        options: [
          { id: 'a', text: '10', is_correct: true },
          { id: 'b', text: '12', is_correct: false },
        ],
      },
    ],
  }), 201);

  const exam = expectStatus(await api('POST', `/classes/${clsId}/exams`, GV, {
    title: 'Kiểm tra cuối khóa E2E',
    time_limit_minutes: 15,
    max_attempts: 1,
    pass_score_pct: 50,
    status: 'PUBLISHED',
    questions: [
      {
        question_type: 'TRUE_FALSE',
        prompt: '10 chia hết cho 2 là đúng hay sai?',
        points: 10,
        answer_key: { boolean_answer: true },
      },
    ],
  }), 201);

  expectStatus(await api('PUT', `/learn/classes/${clsId}/lessons/${les.id}/video-progress`, HS1, {
    block_id: 'blk_p5_vid',
    last_position_sec: 90,
    duration_sec: 100,
    playback_rate: 1,
    is_visible: true,
    segments: [{ start_sec: 0, end_sec: 90, is_visible: true }],
  }), 200);
  const doneLesson = expectStatus(await api('POST', `/learn/classes/${clsId}/lessons/${les.id}/complete`, HS1, {
    answers: { blk_p5_mcq: 'o1' },
  }), 200);
  assert.equal(doneLesson.progress_status, 'COMPLETED');

  const asgSub = expectStatus(await api('POST', `/learn/assignments/${asg.id}/submit`, HS1, {
    answers: { p5_q1: { selected_option_id: 'a' } },
  }), 200);
  assert.equal(asgSub.status, 'GRADED');
  assert.equal(asgSub.score, 10);

  const startedExam = expectStatus(await api('POST', `/learn/exams/${exam.id}/start`, HS1, {}), 201);
  const qExam = startedExam.attempt.questions[0];
  const examSub = expectStatus(await api('POST', `/learn/exam-attempts/${startedExam.attempt.id}/submit`, HS1, {
    answers: { [qExam.id]: { boolean_answer: true } },
  }), 200);
  assert.equal(examSub.attempt.grading_status, 'AUTO_GRADED');
  assert.equal(examSub.attempt.total_score, 10);

  // (12) Xác minh Sổ điểm lớp ghi nhận đầy đủ điểm bài tập & bài thi
  const gb = expectStatus(await api('GET', `/classes/${clsId}/gradebook`, GV), 200);
  const stuRow = (gb.rows || []).find((s) => s.student_id === hs1Row.id);
  assert.ok(stuRow, 'Sổ điểm phải có dòng của học viên HS50101');
  assert.equal(stuRow.scores[`ASSIGNMENT:${asg.id}`]?.score, 10);
  assert.equal(stuRow.scores[`EXAM:${exam.id}`]?.score, 10);

  // (13) Ghi nhận giờ giảng, tạo bảng công tháng, GV xác nhận -> Duyệt -> Khóa -> Xuất gói Tài chính
  expectStatus(await api('PATCH', `/teaching-hours/sessions/${sessionId}/record`, STAFF, {
    actual_periods: 2,
    teaching_note: 'Ghi nhận 2 tiết chuẩn E2E',
  }), 200);
  const tsGen = expectStatus(await api('POST', '/teaching-hours/timesheets/generate', STAFF, {
    period_month: periodMonth,
    instructor_id: gvRow.id,
  }), 201);
  const sheet = tsGen.items?.[0];
  assert.ok(sheet?.id && Number(sheet.total_periods) >= 2, 'Bảng giờ giảng phải cộng đủ số tiết đã dạy');

  const gvReviewed = expectStatus(await api('POST', `/teaching-hours/timesheets/${sheet.id}/teacher-review`, GV, {
    decision: 'CONFIRM',
    teacher_note: 'Xác nhận đủ giờ giảng E2E',
  }), 200);
  assert.equal(gvReviewed.status, 'TEACHER_CONFIRMED');

  const approvedSheet = expectStatus(await api('POST', `/teaching-hours/timesheets/${sheet.id}/approve`, STAFF, {
    review_note: 'Đã đối chiếu nhật ký & điểm danh',
  }), 200);
  assert.equal(approvedSheet.status, 'APPROVED');

  const lockedSheet = expectStatus(await api('POST', `/teaching-hours/timesheets/${sheet.id}/lock`, ADMIN, {
    finance_batch_code: 'FIN-P5-E2E',
  }), 200);
  assert.equal(lockedSheet.status, 'LOCKED');

  const finExport = expectStatus(await api('GET', `/teaching-hours/timesheets/export-finance?period_month=${periodMonth}`, ADMIN), 200);
  assert.ok(
    (finExport.items || []).some((it) => it.id === sheet.id && it.status === 'LOCKED'),
    'Gói xuất Tài chính phải bao gồm bảng giờ giảng đã khóa'
  );
});

await t('P5-03-RBAC-SCOPE-GUARDRAILS', 'Bảo vệ phân quyền JWT, chặn học viên gọi API quản trị & nhân sự Khoa/BM chỉ đếm cán bộ/giáo viên', async () => {
  const noAuth = await invokeApiAsync('GET', '/api/v1/teaching/departments', {});
  assert.equal(noAuth.status, 401);

  expectStatus(await api('GET', '/departments', HS1), 403);
  expectStatus(await api('GET', '/departments/khoi_5/summary', HS1), 403);
  expectStatus(await api('GET', '/departments/khoi_5/memberships', HS1), 403);
  expectStatus(await api('POST', '/departments', HS1, { code: 'HACK-DEPT', name: 'Hack' }), 403);
  expectStatus(await api('POST', '/courses', HS1, { code: 'HACK-CRS', title: 'Hack' }), 403);
  expectStatus(await api('GET', '/teaching-hours/timesheets', HS1), 403);

  const deptList = expectStatus(await api('GET', '/departments', ADMIN), 200);
  const khoi5 = (deptList.items || []).find((d) => d.id === 'khoi_5');
  assert.ok(khoi5 && khoi5.members_count === 4, `khoi_5 chỉ đếm 4 cán bộ & giáo viên, nhận được ${khoi5?.members_count}`);
});

await t('P5-04-RBAC-ROLES-MATRIX', 'API Vai trò & Phân quyền (/rbac/roles): kiểm tra quyền truy cập, lưu bền vững và không lộ keycode', async () => {
  expectStatus(await api('GET', '/rbac/roles', GV), 403);
  expectStatus(await api('GET', '/rbac/roles', HS1), 403);

  const staffView = expectStatus(await api('GET', '/rbac/roles', STAFF), 200);
  assert.equal(staffView.capabilities?.can_manage, false);
  assert.equal(staffView.roles?.length, 7);

  const adminView = expectStatus(await api('GET', '/rbac/roles', ADMIN), 200);
  assert.equal(adminView.capabilities?.can_manage, true);
  const taRole = adminView.roles.find((r) => r.key === 'TEACHING_ASSISTANT');
  assert.ok(taRole && taRole.name === 'Trợ giảng', 'Tên vai trò phải hiển thị tiếng Việt');

  // Giáo vụ / Học viên / Giảng viên không được cập nhật ma trận phân quyền
  expectStatus(await api('PUT', '/rbac/roles/TEACHING_ASSISTANT/permissions', STAFF, { permissions: ['courses.view'] }), 403);
  expectStatus(await api('PUT', '/rbac/roles/TEACHING_ASSISTANT/permissions', GV, { permissions: ['courses.view'] }), 403);

  // Admin cập nhật quyền cho Trợ giảng và kiểm tra lưu bền vững
  const nextPerms = Array.from(new Set([...taRole.permissions, 'banks.materials.manage']));
  const saved = expectStatus(
    await api('PUT', '/rbac/roles/TEACHING_ASSISTANT/permissions', ADMIN, { permissions: nextPerms }),
    200
  );
  assert.ok(saved.role?.permissions.includes('banks.materials.manage'));

  const reloaded = expectStatus(await api('GET', '/rbac/roles', ADMIN), 200);
  const taReloaded = reloaded.roles.find((r) => r.key === 'TEACHING_ASSISTANT');
  assert.ok(taReloaded?.permissions.includes('banks.materials.manage'), 'Quyền vừa lưu phải được đọc lại từ DB');

  // Khôi phục lại quyền ban đầu của Trợ giảng & kiểm tra khóa quyền cốt lõi trên ADMIN không lộ keycode
  expectStatus(
    await api('PUT', '/rbac/roles/TEACHING_ASSISTANT/permissions', ADMIN, { permissions: taRole.permissions }),
    200
  );
  const lockCheck = await api('PUT', '/rbac/roles/ADMIN/permissions', ADMIN, { permissions: ['courses.view'] });
  assert.equal(lockCheck.status, 422);
  const errText = JSON.stringify(lockCheck.body || {});
  assert.equal(/users\.roles\.manage|SUPER_ADMIN/.test(errText), false, `Lỗi trả về không được lộ keycode: ${errText}`);
});

await t('P5-05-RBAC-CUSTOM-ROLES', 'Vòng đời Vai trò tùy biến: tạo, sửa, gán tài khoản, đăng nhập kế thừa phạm vi & chặn xóa khi còn tài khoản', async () => {
  expectStatus(await api('POST', '/rbac/roles', STAFF, { name: 'Hack Role' }), 403);
  expectStatus(await api('POST', '/rbac/roles', GV, { name: 'Hack Role' }), 403);
  expectStatus(await api('POST', '/rbac/roles', ADMIN, { name: 'Escalation Role', base_role_key: 'SUPER_ADMIN' }), 422);

  const created = expectStatus(
    await api('POST', '/rbac/roles', ADMIN, {
      name: 'Chuyên viên Khảo thí',
      summary: 'Chịu trách nhiệm tổng hợp ngân hàng đề thi và kiểm định.',
      data_scope_label: 'Phạm vi khảo thí toàn trường',
      base_role_key: 'ACADEMIC_STAFF',
      tone: 'info',
    }),
    201
  );
  const customKey = created.role?.key;
  assert.ok(customKey && created.role?.is_custom === true && created.role?.permissions.includes('banks.exams.manage'));

  expectStatus(await api('POST', '/rbac/roles', ADMIN, { name: 'chuyên viên khảo thí' }), 409);

  const patched = expectStatus(
    await api('PATCH', `/rbac/roles/${customKey}`, ADMIN, { name: 'Chuyên viên Kiểm định', tone: 'success' }),
    200
  );
  assert.equal(patched.role?.name, 'Chuyên viên Kiểm định');

  expectStatus(await api('PATCH', '/rbac/roles/INSTRUCTOR', ADMIN, { name: 'Đổi tên hệ thống' }), 422);
  expectStatus(await api('DELETE', '/rbac/roles/INSTRUCTOR', ADMIN), 422);

  const customUser = expectStatus(
    await api('POST', '/users', ADMIN, {
      full_name: 'Trần Kiểm Định',
      email: 'kiemdinh.custom@lmsplus.edu.vn',
      roles: [customKey],
      department_id: 'khoi_5',
      password: 'Password123!',
    }),
    201
  );
  assert.deepEqual(customUser.roles, [customKey]);

  const customLogin = await invokeApi('POST', '/api/v1/elearning/auth/login', {}, {
    identifier: 'kiemdinh.custom@lmsplus.edu.vn',
    password: 'Password123!',
  });
  assert.equal(customLogin.status, 200);
  const loginUser = customLogin.body?.data?.user;
  assert.equal(loginUser?.role_labels?.[customKey], 'Chuyên viên Kiểm định');
  assert.ok(loginUser?.effective_roles?.includes('ACADEMIC_STAFF'));

  const customHeaders = { authorization: `Bearer ${customLogin.body.data.access_token}` };
  const viewByCustom = expectStatus(await api('GET', '/rbac/roles', customHeaders), 200);
  assert.ok(viewByCustom.roles.some((r) => r.key === customKey && r.user_count === 1));

  expectStatus(await api('DELETE', `/rbac/roles/${customKey}`, ADMIN), 409, 'ROLE_IN_USE');

  expectStatus(await api('PATCH', `/users/${customUser.id}`, ADMIN, { roles: ['INSTRUCTOR'] }), 200);
  expectStatus(await api('DELETE', `/rbac/roles/${customKey}`, ADMIN), 200);
  const afterDel = expectStatus(await api('GET', '/rbac/roles', ADMIN), 200);
  assert.equal(afterDel.roles.some((r) => r.key === customKey), false);
});

await db.close();
fs.rmSync(process.env.LMSPLUS_DB_PATH, { force: true });
fs.rmSync(process.env.LMSPLUS_UPLOADS_DIR, { recursive: true, force: true });

console.log('----------------------------------------------------------------------');
console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
if (failed > 0) process.exit(1);
