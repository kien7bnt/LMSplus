#!/usr/bin/env node
/**
 * LMSPLUS — PHASE 4 DELIVERY, TIMETABLE SCOPE, TEACHING HOURS & AZURE DASHBOARD REGRESSION SUITE
 * Kiểm thử các hạng mục Phase 4:
 *  - [P4-01] Khóa lỗ hổng department_id = null ở teachingHours & hỗ trợ nhân sự kiêm nhiệm CONCURRENT đa bộ môn
 *  - [P4-02] Khóa Data Scope theo department cho timetable slot-hints / move / generate-recurrence & timesheets/:id
 *  - [P4-03] Xác minh GET /dashboard trả số liệu thực từ DB (delivery_mode_distribution, course_student_distribution, calendar_sessions, teaching_hours_summary)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `phase4-ops-${process.pid}.sqlite`);
process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-p4-${process.pid}`);
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const { initSchemaAndSeed, invokeApi, invokeApiAsync, db } = await import('../backend/server_fallback.mjs');
const { appCache } = await import('../backend/common/cache.mjs');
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
const todayYmd = new Date().toISOString().slice(0, 10);
const currentMonth = todayYmd.slice(0, 7);

let deptAId = '';
let deptBId = '';
let staffNull = null;
let staffAOnly = null;
let staffAId = '';
let gvAId = '';
let gvBId = '';
let gvA = null;
let classAId = '';
let classBId = '';
let courseAId = '';
let sesAId = '';
let sesBId = '';

console.log('======================================================================');
console.log(' LMSPLUS — PHASE 4 DELIVERY, SCOPE, HOURS & AZURE DASHBOARD SUITE');
console.log('======================================================================');

{
  const root = expectStatus(await api('POST', '/departments', ADMIN, { code: 'ORG-P4', name: 'Hệ thống P4', org_type: 'ORGANIZATION' }), 201);
  const fac = expectStatus(await api('POST', '/departments', ADMIN, { code: 'FAC-P4', name: 'Khoa Công nghệ P4', org_type: 'FACULTY', parent_id: root.id }), 201);
  const dA = expectStatus(await api('POST', '/departments', ADMIN, { code: 'DEPT-P4-A', name: 'Bộ môn Phần mềm P4', org_type: 'DEPARTMENT', parent_id: fac.id }), 201);
  const dB = expectStatus(await api('POST', '/departments', ADMIN, { code: 'DEPT-P4-B', name: 'Bộ môn Mạng P4', org_type: 'DEPARTMENT', parent_id: fac.id }), 201);
  deptAId = dA.id;
  deptBId = dB.id;

  const mkUser = async (code, email, name, roles, department_id) => {
    const u = expectStatus(await api('POST', '/users', ADMIN, {
      code, email, full_name: name, roles, department_id, password: 'Password@2026!',
    }), 201);
    return u.id;
  };

  gvAId = await mkUser('GV-P4-A', 'gv.a.p4@lmsplus.edu.vn', 'ThS. Giảng viên A P4', ['INSTRUCTOR'], deptAId);
  gvBId = await mkUser('GV-P4-B', 'gv.b.p4@lmsplus.edu.vn', 'ThS. Giảng viên B P4', ['INSTRUCTOR'], deptBId);
  await mkUser('STF-P4-NULL', 'staff.null.p4@lmsplus.edu.vn', 'Giáo vụ Chưa gán đơn vị', ['ACADEMIC_STAFF'], null);
  staffAId = await mkUser('STF-P4-A', 'staff.a.p4@lmsplus.edu.vn', 'Giáo vụ Bộ môn A', ['ACADEMIC_STAFF'], deptAId);

  gvA = await login('gv.a.p4@lmsplus.edu.vn', 'Password@2026!');
  staffNull = await login('staff.null.p4@lmsplus.edu.vn', 'Password@2026!');
  staffAOnly = await login('staff.a.p4@lmsplus.edu.vn', 'Password@2026!');

  const publishCourse = async (code, title, deptId, instrId) => {
    const c = expectStatus(await api('POST', '/courses', ADMIN, {
      code, title, subject: 'CNTT', department_id: deptId, instructor_id: instrId,
    }), 201);
    const t1 = expectStatus(await api('POST', `/courses/${c.id}/topics`, ADMIN, { code: 'CD1', title: 'Chủ đề 1' }), 201);
    const ch1 = expectStatus(await api('POST', `/courses/${c.id}/chapters`, ADMIN, { title: 'Chương 1', topic_id: t1.id }), 201);
    await expectStatus(await api('POST', `/chapters/${ch1.id}/lessons`, ADMIN, { title: 'Bài 1', duration_minutes: 30 }), 201);
    expectStatus(await api('POST', `/courses/${c.id}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
    expectStatus(await api('POST', `/courses/${c.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v1.0' }), 200);
    return c.id;
  };

  courseAId = await publishCourse('P4-CRS-A', 'Kiến trúc Phần mềm P4', deptAId, gvAId);
  const courseBId = await publishCourse('P4-CRS-B', 'Quản trị Mạng P4', deptBId, gvBId);

  const mkCurrCohortClass = async (currCode, cohCode, crsId, deptId, instrId, deliveryMode = 'OFFLINE') => {
    const curr = expectStatus(await api('POST', '/curricula', ADMIN, { code: currCode, title: `Khung ${currCode}`, department_id: deptId }), 201);
    expectStatus(await api('POST', `/curricula/${curr.id}/subjects`, ADMIN, { course_id: crsId, planned_periods: 30 }), 201);
    expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
    expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v1.0' }), 200);
    const coh = expectStatus(await api('POST', '/cohorts', ADMIN, {
      curriculum_id: curr.id,
      code: cohCode,
      title: `Khóa ${cohCode}`,
      delivery_mode: deliveryMode,
      start_date: todayYmd,
      end_date: '2027-03-30',
      status: 'ACTIVE',
      class_configs: { [crsId]: { instructor_id: instrId } },
    }), 201);
    assert.equal(coh.classes.length, 1);
    return { currId: curr.id, classId: coh.classes[0].id };
  };

  const setupA = await mkCurrCohortClass('KCT-P4-A', 'COH-P4-A', courseAId, deptAId, gvAId, 'OFFLINE');
  const setupB = await mkCurrCohortClass('KCT-P4-B', 'COH-P4-B', courseBId, deptBId, gvBId, 'OFFLINE');
  classAId = setupA.classId;
  classBId = setupB.classId;

  const sA = expectStatus(await api('POST', `/classes/${classAId}/sessions`, ADMIN, {
    title: 'Buổi 1 Phần mềm A',
    date: todayYmd,
    start_time: '08:00',
    end_time: '09:30',
    delivery_mode: 'OFFLINE',
    room_or_link: 'Phòng P401',
    instructor_id: gvAId,
  }), 201);
  sesAId = sA.created_ids?.[0] || sA.sessions?.[0]?.id || sA.id;

  const sB = expectStatus(await api('POST', `/classes/${classBId}/sessions`, ADMIN, {
    title: 'Buổi 1 Mạng B',
    date: todayYmd,
    start_time: '13:30',
    end_time: '15:00',
    delivery_mode: 'OFFLINE',
    room_or_link: 'Phòng P402',
    instructor_id: gvBId,
  }), 201);
  sesBId = sB.created_ids?.[0] || sB.sessions?.[0]?.id || sB.id;
}

await t('P4-01-HOURS-NULL-DEPT-AND-CONCURRENT', 'Chặn Staff null department_id ở teaching-hours & hỗ trợ nhân sự kiêm nhiệm CONCURRENT', async () => {
  // Staff chưa gán department_id bị chặn tuyệt đối (không còn bypass !user.department_id)
  expectStatus(await api('PATCH', `/teaching-hours/sessions/${sesAId}/record`, staffNull, {
    actual_periods: 2,
    note: 'Bypass attempt',
  }), 403);

  // Staff chỉ thuộc DEPT-P4-A bị chặn sửa giờ dạy của lớp thuộc DEPT-P4-B
  expectStatus(await api('PATCH', `/teaching-hours/sessions/${sesBId}/record`, staffAOnly, {
    actual_periods: 2,
    note: 'Cross-dept attempt',
  }), 403);

  // Nhưng được sửa lớp thuộc DEPT-P4-A
  expectStatus(await api('PATCH', `/teaching-hours/sessions/${sesAId}/record`, staffAOnly, {
    actual_periods: 3,
    teaching_note: 'Cập nhật thực tế đúng đơn vị',
  }), 200);

  // Cấp kiêm nhiệm CONCURRENT tại DEPT-P4-B -> đăng nhập lại -> được phép xem analytics & sửa lớp DEPT-P4-B
  expectStatus(await api('POST', `/departments/${deptBId}/memberships`, ADMIN, {
    user_id: staffAId,
    membership_type: 'CONCURRENT',
    position_title: 'Giáo vụ kiêm nhiệm Bộ môn B',
  }), 201);

  const staffConcurrent = await login('staff.a.p4@lmsplus.edu.vn', 'Password@2026!');
  expectStatus(await api('PATCH', `/teaching-hours/sessions/${sesBId}/record`, staffConcurrent, {
    actual_periods: 2,
    teaching_note: 'Cập nhật qua đơn vị kiêm nhiệm CONCURRENT',
  }), 200);

  const analytics = expectStatus(await api('GET', `/teaching-hours/analytics?period_month=${currentMonth}&include_future=true`, staffConcurrent), 200);
  const returnedInstrs = new Set((analytics.by_instructor || []).map((x) => x.instructor_id));
  assert.ok(returnedInstrs.has(gvAId) && returnedInstrs.has(gvBId), 'Giáo vụ kiêm nhiệm phải xem được thống kê của cả 2 bộ môn');
});

await t('P4-02-TIMETABLE-DEPT-SCOPE', 'Siết Data Scope cho timetable/slot-hints, sessions/:id/move, generate-recurrence và timesheets/:id', async () => {
  const staffNoB = await login('staff.null.p4@lmsplus.edu.vn', 'Password@2026!');
  // Tạo 1 giáo vụ mới CHỈ thuộc DEPT-P4-A để test chặn DEPT-P4-B
  await api('POST', '/users', ADMIN, {
    code: 'STF-P4-ONLY-A',
    email: 'staff.only.a.p4@lmsplus.edu.vn',
    full_name: 'Giáo vụ Riêng A',
    roles: ['ACADEMIC_STAFF'],
    department_id: deptAId,
    password: 'Password@2026!',
  });
  const onlyA = await login('staff.only.a.p4@lmsplus.edu.vn', 'Password@2026!');

  // Chặn Staff null department
  expectStatus(await api('POST', '/timetable/slot-hints', staffNoB, {
    subject_class_id: classAId,
    date: todayYmd,
  }), 403, 'DEPARTMENT_SCOPE_REQUIRED');

  // Chặn Giáo vụ A trên classB / sesB
  expectStatus(await api('POST', '/timetable/slot-hints', onlyA, {
    subject_class_id: classBId,
    date: todayYmd,
  }), 403, 'OUT_OF_SCOPE');

  expectStatus(await api('POST', `/timetable/sessions/${sesBId}/move`, onlyA, {
    date: todayYmd,
    start_time: '15:30',
    end_time: '17:00',
  }), 403, 'OUT_OF_SCOPE');

  expectStatus(await api('POST', '/timetable/generate-recurrence', onlyA, {
    subject_class_id: classBId,
    start_date: todayYmd,
    end_date: '2027-01-15',
    weekdays: [2],
    start_time: '08:00',
    end_time: '09:30',
  }), 403, 'OUT_OF_SCOPE');

  // Cho phép trên chính lớp thuộc đơn vị mình (DEPT-P4-A)
  const hintsOk = expectStatus(await api('POST', '/timetable/slot-hints', onlyA, {
    subject_class_id: classAId,
    date: todayYmd,
  }), 200);
  assert.ok(Array.isArray(hintsOk.slots), 'slot-hints trong đúng đơn vị phải trả danh sách slots');

  // Kiểm tra schema chuẩn của /timetable/audit & đồng nhất đếm xung đột với /timetable/publish (all_scoped)
  const auditA0 = expectStatus(await api('GET', `/timetable/audit?class_id=${classAId}`, onlyA), 200);
  assert.equal(auditA0.checked_classes, 1, 'Phải trả về checked_classes rõ ràng');
  assert.equal(typeof auditA0.classes[0].planned_periods, 'number', 'Phải trả về planned_periods dạng số');
  assert.equal(typeof auditA0.classes[0].unscheduled_sessions, 'number', 'Phải trả về unscheduled_sessions dạng số');

  // Tạo tạm 1 ngày nghỉ đúng ngày buổi học của classAId qua API để kiểm tra conflicts dạng phẳng & khớp tổng đếm khi Publish
  const sesADate = String((await db.prepare('SELECT scheduled_start_at FROM sessions WHERE session_id = ?').get(sesAId)).scheduled_start_at).slice(0, 10);
  const tmpHol = expectStatus(await api('POST', '/facilities/holidays', ADMIN, { title: 'Nghỉ kiểm thử xung đột TKB', start_date: sesADate, end_date: sesADate }), 201);
  try {
    const auditAConflict = expectStatus(await api('GET', `/timetable/audit?class_id=${classAId}`, onlyA), 200);
    assert.ok(auditAConflict.total_conflicts >= 1, 'Phải phát hiện ít nhất 1 xung đột ngày nghỉ');
    assert.ok(auditAConflict.classes[0].conflicts[0]?.date && auditAConflict.classes[0].conflicts[0]?.message, 'Mỗi phần tử conflicts phải có date và message rõ ràng');

    const auditAllAdmin = expectStatus(await api('GET', '/timetable/audit', ADMIN), 200);
    assert.equal(auditAllAdmin.checked_classes, auditAllAdmin.classes.length);
    const pubRaw = await api('POST', '/timetable/publish', ADMIN, { all_scoped: true });
    assert.equal(pubRaw.status, 422);
    assert.equal(pubRaw.body?.detail?.code, 'TIMETABLE_HAS_CONFLICTS');
    assert.ok(pubRaw.body?.detail?.message?.includes(`Còn ${auditAllAdmin.total_conflicts} xung đột`), 'Tổng xung đột giữa audit và publish phải khớp nhau 100%');
    assert.equal(pubRaw.body?.detail?.audit?.checked_classes, auditAllAdmin.checked_classes);
  } finally {
    await api('DELETE', `/facilities/holidays/${tmpHol.id}`, ADMIN);
  }

  // Chặn đọc timesheet ID thuộc đơn vị khác
  await db.prepare(
    "UPDATE sessions SET confirmation_status = 'CONFIRMED' WHERE session_id = ?"
  ).run(sesBId);
  const genB = expectStatus(await api('POST', '/teaching-hours/timesheets/generate', ADMIN, {
    period_month: currentMonth,
    instructor_id: gvBId,
  }), 201);
  const sheetB = genB.items?.[0];
  assert.ok(sheetB?.id, 'Tạo bảng giờ giảng cho GV B');
  expectStatus(await api('GET', `/teaching-hours/timesheets/${sheetB.id}`, onlyA), 403, 'OUT_OF_SCOPE');
});

await t('P4-03-DASHBOARD-REAL-ANALYTICS', 'GET /dashboard trả về số liệu thật cho Azure Executive Charts & Calendar', async () => {
  const dashBefore = expectStatus(await api('GET', '/dashboard', gvA), 200);
  assert.ok(dashBefore.delivery_mode_distribution && typeof dashBefore.delivery_mode_distribution.OFFLINE === 'number', 'Phải có delivery_mode_distribution');
  assert.ok(Array.isArray(dashBefore.course_student_distribution), 'Phải có course_student_distribution');
  assert.ok(Array.isArray(dashBefore.calendar_sessions), 'Phải có calendar_sessions');
  assert.ok(dashBefore.teaching_hours_summary && dashBefore.teaching_hours_summary.period_month === currentMonth, 'Phải có teaching_hours_summary tháng hiện tại');

  const onlineBefore = Number(dashBefore.delivery_mode_distribution.ONLINE || 0);
  assert.ok(
    dashBefore.calendar_sessions.some((s) => s.id === sesAId && s.session_date === todayYmd),
    'Buổi học hôm nay phải xuất hiện trong calendar_sessions thật'
  );

  // Mở thêm 1 Khóa ONLINE qua Khung CT và 1 buổi học trong kỳ -> Dashboard phải phản ánh ngay lập tức
  const currOnl = expectStatus(await api('POST', '/curricula', ADMIN, { code: 'KCT-P4-ONL', title: 'Khung Online P4', department_id: deptAId }), 201);
  expectStatus(await api('POST', `/curricula/${currOnl.id}/subjects`, ADMIN, { course_id: courseAId, planned_periods: 30 }), 201);
  expectStatus(await api('POST', `/curricula/${currOnl.id}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/curricula/${currOnl.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v1.0' }), 200);
  const cohOnline = expectStatus(await api('POST', '/cohorts', ADMIN, {
    curriculum_id: currOnl.id, code: 'COH-P4-ONL', title: 'Khóa Online Azure P4',
    delivery_mode: 'ONLINE', start_date: todayYmd, end_date: '2027-03-30', status: 'ACTIVE',
    class_configs: { [courseAId]: { instructor_id: gvAId } },
  }), 201);
  const clsOnline = cohOnline.classes[0];
  const sesOnl = expectStatus(await api('POST', `/classes/${clsOnline.id}/sessions`, ADMIN, {
    title: 'Buổi Online Live Azure',
    date: todayYmd,
    start_time: '19:00',
    end_time: '20:30',
    delivery_mode: 'ONLINE',
    room_or_link: 'https://teams.microsoft.com/l/meetup-join/p4-test',
    instructor_id: gvAId,
  }), 201);
  const sesOnlId = sesOnl.created_ids?.[0] || sesOnl.sessions?.[0]?.id || sesOnl.id;

  const dashAfter = expectStatus(await api('GET', '/dashboard', gvA), 200);
  assert.equal(dashAfter.delivery_mode_distribution.ONLINE, onlineBefore + 1, 'Tăng 1 lớp ONLINE thực tế trong Donut chart');
  assert.ok(
    dashAfter.calendar_sessions.some((s) => s.id === sesOnlId && s.delivery_mode === 'ONLINE'),
    'Buổi ONLINE mới tạo phải xuất hiện ngay trong lịch công tác'
  );
  assert.ok(
    dashAfter.course_student_distribution.some((item) => item.class_id === clsOnline.id && item.total_sessions >= 1),
    'Lớp mới tạo phải xuất hiện trong biểu đồ quy mô'
  );
});

await t('P4-04-DEPT-STAFF-EXCLUDE-STUDENTS', 'Nhân sự Khoa/Bộ môn loại trừ Học viên thuần túy, chặn gán Học viên làm nhân sự & làm mới cache tức thời', async () => {
  const deptList = expectStatus(await api('GET', '/departments', ADMIN), 200);
  const khoi5 = (deptList.items || []).find((d) => d.id === 'khoi_5');
  assert.ok(khoi5, 'Phải có đơn vị khoi_5 trong seed');
  assert.equal(khoi5.members_count, 4, `khoi_5 chỉ có 4 nhân sự thực tế (không cộng 27 học viên thành 31), nhận được ${khoi5.members_count}`);
  assert.ok(khoi5.active_classes_count >= 2, `khoi_5 phải có >= 2 lớp đang hoạt động, nhận được ${khoi5.active_classes_count}`);
  assert.ok(deptList.summary && typeof deptList.summary.total_unique_staff === 'number', 'GET /departments phải trả summary.total_unique_staff');

  const khoi5Summary = expectStatus(await api('GET', '/departments/khoi_5/summary', ADMIN), 200);
  assert.equal(khoi5Summary.members.length, 4, 'GET /departments/khoi_5/summary chỉ liệt kê 4 nhân sự');
  assert.ok(
    khoi5Summary.members.every((m) => Array.isArray(m.roles) && m.roles.some((r) => r !== 'STUDENT')),
    'Danh sách nhân sự đơn vị không được chứa tài khoản chỉ có vai trò STUDENT'
  );
  assert.ok((khoi5Summary.department?.active_classes_count ?? 0) >= 2, 'Summary bộ môn phải trả active_classes_count chính xác');

  const seededStudentId = '22222222-2222-2222-2222-222222222222';
  expectStatus(await api('POST', `/departments/${deptAId}/memberships`, ADMIN, {
    user_id: seededStudentId,
    membership_type: 'CONCURRENT',
    position_title: 'Thử gán học viên',
  }), 422, 'STUDENT_NOT_DEPARTMENT_STAFF');

  expectStatus(await api('PUT', `/users/${seededStudentId}/memberships`, ADMIN, {
    items: [{ department_id: deptAId, membership_type: 'PRIMARY' }],
  }), 422, 'STUDENT_NOT_DEPARTMENT_STAFF');

  expectStatus(await api('PATCH', `/departments/${deptAId}`, ADMIN, {
    head_user_id: seededStudentId,
  }), 422, 'INVALID_DEPARTMENT_HEAD');

  const beforeList = expectStatus(await api('GET', '/departments', ADMIN), 200);
  const deptABefore = beforeList.items.find((d) => d.id === deptAId);
  const countBefore = Number(deptABefore?.members_count || 0);

  // Tạo tài khoản Học viên thuần túy gắn department_id = deptAId -> KHÔNG tăng members_count & KHÔNG tạo membership
  const stuCreated = expectStatus(await api('POST', '/users', ADMIN, {
    code: 'HS-P4-TEST',
    email: 'hs.p4.excl@lmsplus.edu.vn',
    full_name: 'Học viên kiểm thử loại trừ',
    roles: ['STUDENT'],
    department_id: deptAId,
    password: 'Password@2026!',
  }), 201);
  const stuDm = await db.prepare('SELECT id FROM department_memberships WHERE user_id = ? AND is_active = 1').get(stuCreated.id);
  assert.equal(stuDm, undefined, 'Không tạo department_memberships cho Học viên thuần túy');

  const afterStuList = expectStatus(await api('GET', '/departments', ADMIN), 200);
  assert.equal(afterStuList.items.find((d) => d.id === deptAId)?.members_count, countBefore, 'Tạo STUDENT không làm tăng nhân sự đơn vị');

  // Tạo và vô hiệu hóa 1 Giảng viên thật trong deptAId -> members_count tăng 1 rồi giảm 1 ngay lập tức
  const gvCreated = expectStatus(await api('POST', '/users', ADMIN, {
    code: 'GV-P4-CACHE',
    email: 'gv.p4.cache@lmsplus.edu.vn',
    full_name: 'Giảng viên kiểm thử cache',
    roles: ['INSTRUCTOR'],
    department_id: deptAId,
    password: 'Password@2026!',
  }), 201);
  const afterGvCreate = expectStatus(await api('GET', '/departments', ADMIN), 200);
  assert.equal(afterGvCreate.items.find((d) => d.id === deptAId)?.members_count, countBefore + 1, 'Tạo INSTRUCTOR tăng members_count ngay lập tức');

  expectStatus(await api('DELETE', `/users/${gvCreated.id}`, ADMIN), 200);
  const afterGvDelete = expectStatus(await api('GET', '/departments', ADMIN), 200);
  assert.equal(afterGvDelete.items.find((d) => d.id === deptAId)?.members_count, countBefore, 'Vô hiệu hóa INSTRUCTOR giảm members_count ngay lập tức');

  // Edge cases: roles_json dạng khoảng trắng / rỗng / vai trò ngoài cán bộ & giáo viên (ví dụ GUEST) KHÔNG được tính là nhân sự
  const edgeUsers = [
    { id: 'usr_edge_ws_student', code: 'EDGE-STU', email: 'edge.stu@lmsplus.edu.vn', roles: '[ "STUDENT" ]' },
    { id: 'usr_edge_empty', code: 'EDGE-EMPTY', email: 'edge.empty@lmsplus.edu.vn', roles: '[]' },
    { id: 'usr_edge_guest', code: 'EDGE-GUEST', email: 'edge.guest@lmsplus.edu.vn', roles: '["GUEST"]' },
  ];
  for (const eu of edgeUsers) {
    await db
      .prepare(
        `INSERT INTO users (id, code, email, full_name, password_hash, roles_json, department_id, is_active, token_version)
         VALUES (?, ?, ?, ?, 'hash', ?, ?, 1, 1)`
      )
      .run(eu.id, eu.code, eu.email, eu.code, eu.roles, deptAId);
    await db
      .prepare(
        `INSERT INTO department_memberships (id, user_id, department_id, membership_type, position_title, effective_from, is_active, created_at, updated_at)
         VALUES (?, ?, ?, 'PRIMARY', '', '2026-09-01', 1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')`
      )
      .run(`dm_${eu.id}`, eu.id, deptAId);
  }
  appCache.invalidatePrefix(db, 'departments');

  const afterEdgeList = expectStatus(await api('GET', '/departments', ADMIN), 200);
  assert.equal(
    afterEdgeList.items.find((d) => d.id === deptAId)?.members_count,
    countBefore,
    'roles_json khoảng trắng [ "STUDENT" ], rỗng [] hoặc GUEST không làm tăng members_count'
  );
  const edgeSummary = expectStatus(await api('GET', `/departments/${deptAId}/summary`, ADMIN), 200);
  const edgeMemberships = expectStatus(await api('GET', `/departments/${deptAId}/memberships`, ADMIN), 200);
  for (const eu of edgeUsers) {
    assert.equal(edgeSummary.members.some((m) => m.id === eu.id), false, `${eu.id} không xuất hiện trong /summary`);
    assert.equal(edgeMemberships.items.some((m) => m.user_id === eu.id), false, `${eu.id} không xuất hiện trong /memberships`);
  }

  // Kiểm tra migration 018 & 016 cho PostgreSQL 18 hợp lệ và idempotent
  const mig018Path = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'database', 'migrations', '018_department_personnel_only_up.sql');
  const mig016Path = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'database', 'migrations', '016_phase2_org_academic_plo_clo_up.sql');
  const mig018Sql = fs.readFileSync(mig018Path, 'utf8');
  const mig016Sql = fs.readFileSync(mig016Path, 'utf8');
  assert.match(mig018Sql, /\bBEGIN;/);
  assert.match(mig018Sql, /UPDATE\s+department_memberships[\s\S]*SET\s+is_active\s*=\s*0/i);
  assert.match(mig018Sql, /ON CONFLICT\s*\(id\)\s*DO NOTHING/i);
  assert.match(mig018Sql, /\bCOMMIT;/);
  assert.match(mig016Sql, /"ACADEMIC_STAFF"%'[\s\S]*"INSTRUCTOR"%'/);
});

await t('P4-05-DEPT-STATS-POSITIONS-AND-DELETE-ALL-TYPES', 'Thống kê 6 chỉ số Cơ cấu Đơn vị, chức vụ nhân sự không gồm học sinh & quyền Admin xóa mọi loại đơn vị', async () => {
  const listRes = expectStatus(await api('GET', '/departments', ADMIN), 200);
  assert.equal(listRes.capabilities?.can_delete, true);
  const khoi5 = (listRes.items || []).find((d) => d.id === 'khoi_5');
  assert.ok(khoi5, 'Phải có đơn vị khoi_5');
  assert.ok((khoi5.cohorts_count ?? 0) >= 1, `khoi_5 phải có >= 1 khóa học, nhận ${khoi5.cohorts_count}`);
  assert.ok((khoi5.active_classes_count ?? 0) >= 2, `khoi_5 phải có >= 2 lớp hoạt động, nhận ${khoi5.active_classes_count}`);
  assert.ok((khoi5.courses_count ?? 0) >= 2, `khoi_5 phải có >= 2 môn học, nhận ${khoi5.courses_count}`);
  assert.ok((khoi5.curricula_count ?? 0) >= 1, `khoi_5 phải có >= 1 khung chương trình, nhận ${khoi5.curricula_count}`);
  assert.ok((khoi5.instructors_count ?? 0) >= 1, `khoi_5 phải có >= 1 giảng viên, nhận ${khoi5.instructors_count}`);
  assert.ok((khoi5.students_count ?? 0) >= 1, `khoi_5 phải có >= 1 học sinh, nhận ${khoi5.students_count}`);

  const khoi5Sum = expectStatus(await api('GET', '/departments/khoi_5/summary', ADMIN), 200);
  assert.ok((khoi5Sum.department?.cohorts_count ?? 0) >= 1);
  assert.ok((khoi5Sum.department?.curricula_count ?? 0) >= 1);
  assert.ok((khoi5Sum.department?.instructors_count ?? 0) >= 1);
  assert.ok((khoi5Sum.department?.students_count ?? 0) >= 1);
  assert.ok(Array.isArray(khoi5Sum.personnel_positions) && khoi5Sum.personnel_positions.length > 0, 'Summary phải trả danh sách chức vụ nhân sự');
  const posSum = khoi5Sum.personnel_positions.reduce((acc, p) => acc + Number(p.count || 0), 0);
  assert.equal(posSum, khoi5Sum.members.length, 'Tổng số nhân sự theo chức vụ phải khớp members (không gồm học sinh)');
  assert.ok(
    khoi5Sum.personnel_positions.every((p) => !/học sinh|học viên/i.test(p.title)),
    'Danh sách chức vụ nhân sự không được chứa học sinh'
  );

  // Tài khoản không phải Admin bị chặn xóa đơn vị
  expectStatus(await api('DELETE', `/departments/${deptAId}`, staffAOnly), 403, 'FORBIDDEN');
  expectStatus(await api('DELETE', `/departments/${deptAId}`, gvA), 403, 'FORBIDDEN');

  // Admin xóa được đủ 4 loại đơn vị (CENTER, DEPARTMENT, FACULTY, ORGANIZATION)
  for (const orgType of ['CENTER', 'FACULTY', 'ORGANIZATION']) {
    const tmp = expectStatus(await api('POST', '/departments', ADMIN, {
      code: `DEL-${orgType}`,
      name: `Đơn vị thử xóa ${orgType}`,
      org_type: orgType,
    }), 201);
    const del = expectStatus(await api('DELETE', `/departments/${tmp.id}`, ADMIN), 200);
    assert.equal(del.deleted_id, tmp.id);
  }

  // Admin xóa DEPARTMENT đang có môn học, khung chương trình, khóa học, lớp học & nhân sự mà không mất dữ liệu học tập hay lỗi FK
  const delDeptA = expectStatus(await api('DELETE', `/departments/${deptAId}`, ADMIN), 200);
  assert.equal(delDeptA.deleted_id, deptAId);
  const courseAAfter = await db.prepare('SELECT id, department_id, department_name FROM courses WHERE id = ?').get(courseAId);
  assert.ok(courseAAfter, 'Môn học không bị xóa mất khi xóa đơn vị');
  assert.equal(courseAAfter.department_id, '', 'courses.department_id được gỡ liên kết thành chuỗi rỗng an toàn');
  const staffAfter = await db.prepare('SELECT id, department_id FROM users WHERE id = ?').get(staffAId);
  assert.ok(staffAfter, 'Tài khoản nhân sự vẫn được giữ lại');
  assert.equal(staffAfter.department_id, deptBId, 'Nhân sự còn đơn vị kiêm nhiệm được nâng lên đơn vị chính mới');
  const gvAAfter = await db.prepare('SELECT id, department_id FROM users WHERE id = ?').get(gvAId);
  assert.ok(gvAAfter, 'Tài khoản giảng viên chỉ thuộc đơn vị bị xóa vẫn được giữ lại');
  assert.equal(gvAAfter.department_id, null, 'users.department_id được đặt về NULL khi không còn đơn vị khác');
});

await db.close();
fs.rmSync(process.env.LMSPLUS_DB_PATH, { force: true });
fs.rmSync(process.env.LMSPLUS_UPLOADS_DIR, { recursive: true, force: true });

console.log('----------------------------------------------------------------------');
console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
if (failed > 0) process.exit(1);
