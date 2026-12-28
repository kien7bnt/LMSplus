#!/usr/bin/env node
/**
 * LMSPLUS Personal Teaching — End-to-End Integration & Acceptance Test Suite (TC01–TC12)
 * Chạy trên bản sao SQLite TẠM (tuyệt đối KHÔNG chạm DB live/production).
 *
 * Usage: node tests/personal_teaching_test_suite.mjs
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIVE_DB = path.join(ROOT, 'database', 'lmsplus_elearning.sqlite');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lmsplus-pt-test-'));
const TMP_DB = path.join(TMP_DIR, 'test.sqlite');
const PORT = 18765 + Math.floor(Math.random() * 500);
const BASE_URL = `http://127.0.0.1:${PORT}`;

if (fs.existsSync(LIVE_DB)) {
  fs.copyFileSync(LIVE_DB, TMP_DB);
} else {
  console.error('Missing base SQLite DB:', LIVE_DB);
  process.exit(1);
}

const cleanEnv = {
  ...process.env,
  NODE_ENV: 'development',
  LMSPLUS_DB_CLIENT: 'sqlite',
  LMSPLUS_DB_PATH: TMP_DB,
  BACKEND_PORT: String(PORT),
  JWT_SECRET: 'test-only-personal-teaching-secret-0123456789abcdef',
};
delete cleanEnv.DATABASE_URL;
delete cleanEnv.PGHOST;
delete cleanEnv.PGDATABASE;
delete cleanEnv.PGUSER;
delete cleanEnv.PGPASSWORD;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function api(method, urlPath, { token, workspaceId, tenantId, guestId, body } = {}) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (workspaceId) headers['X-Workspace-Id'] = workspaceId;
  if (tenantId) headers['X-Tenant-Id'] = tenantId;
  if (guestId) headers['X-Guest-Id'] = guestId;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body: json, data: json?.data !== undefined ? json.data : json };
}

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/health`);
      if (r.ok) return;
    } catch { /* retrying */ }
    await sleep(250);
  }
  throw new Error(`Server did not boot on port ${PORT} within ${timeoutMs}ms`);
}

let serverProc = null;
const results = [];

async function test(id, name, fn) {
  try {
    await fn();
    results.push({ id, name, status: 'PASS' });
    console.log(`  PASS  ${id} — ${name}`);
  } catch (err) {
    results.push({ id, name, status: 'FAIL', error: err.message });
    console.error(`  FAIL  ${id} — ${name}: ${err.message}`);
  }
}

try {
  serverProc = spawn(process.execPath, [path.join(ROOT, 'backend', 'server_fallback.mjs')], {
    env: cleanEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderrBuf = '';
  serverProc.stderr.on('data', (d) => { stderrBuf += d.toString(); });
  await waitForServer();
  console.log(`\nRunning Personal Teaching Suite on isolated SQLite copy (port ${PORT})\n`);

  let teacherToken = '';
  let teacherWsId = '';
  let teacher2Token = '';
  let teacher2WsId = '';
  let lessonId = '';
  let liveSessionId = '';
  let liveJoinCode = '';
  let unschedSessionId = '';
  let reusedSessionIds = [];
  let guestId = '';

  // TC01 — Independent teacher registration (no center needed)
  await test('TC01', 'Giáo viên độc lập đăng ký, tự khởi tạo PERSONAL workspace & vào dashboard', async () => {
    const reg = await api('POST', '/api/v1/elearning/auth/register', {
      body: {
        full_name: 'Cô Hoa Test',
        email: 'cohoa.test@example.com',
        password: 'StrongPassword@123',
        account_type: 'PERSONAL_TEACHER',
      },
    });
    assert.equal(reg.status, 201, `Expected 201 got ${reg.status}: ${JSON.stringify(reg.body)}`);
    const payload = reg.body?.data || reg.body;
    teacherToken = payload.access_token;
    assert.ok(teacherToken, 'Missing access_token');
    assert.ok(payload.user?.roles?.includes('PERSONAL_TEACHER'), `Expected PERSONAL_TEACHER role, got ${JSON.stringify(payload.user?.roles)}`);

    const wsRes = await api('GET', '/api/v1/teaching/workspaces', { token: teacherToken });
    assert.equal(wsRes.status, 200);
    const personal = (wsRes.data.items || []).find((w) => w.workspace_type === 'PERSONAL');
    assert.ok(personal, 'Personal workspace should be auto-created');
    teacherWsId = personal.id;

    // Activating twice must be idempotent (no duplicate workspace)
    await api('POST', '/api/v1/teaching/workspaces/personal/activate', { token: teacherToken, body: {} });
    const wsRes2 = await api('GET', '/api/v1/teaching/workspaces', { token: teacherToken });
    const personals = (wsRes2.data.items || []).filter((w) => w.workspace_type === 'PERSONAL');
    assert.equal(personals.length, 1, 'Duplicate personal workspace created!');

    const dash = await api('GET', '/api/v1/teaching/personal/dashboard', { token: teacherToken, workspaceId: teacherWsId });
    assert.equal(dash.status, 200);
    assert.equal(dash.data.workspace.workspace_type, 'PERSONAL');
  });

  // TC02 — Standalone lesson without course_id / chapter_id
  await test('TC02', 'Tạo bài giảng độc lập không cần course_id / chapter_id & lưu block quiz', async () => {
    const create = await api('POST', '/api/v1/teaching/personal/lessons', {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { title: 'TOEIC Part 5 – Word Formation Test', subject_label: 'TOEIC Reading', skills: ['Word Formation'], duration_minutes: 30 },
    });
    assert.equal(create.status, 201, JSON.stringify(create.body));
    lessonId = create.data.id;
    assert.ok(lessonId);
    assert.equal(create.data.chapter_id, null);

    const saveBlocks = await api('PUT', `/api/v1/teaching/personal/lessons/${lessonId}/blocks`, {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: {
        blocks: [
          { id: 'b1', block_type: 'heading', content: { level: 2, text: 'Word Formation' } },
          {
            id: 'b2',
            block_type: 'quiz',
            content: {
              title: 'Quick Check',
              questions: [
                {
                  id: 'q1',
                  stem: 'She made a quick ___ .',
                  prompt: 'She made a quick ___ .',
                  question_type: 'SINGLE_CHOICE',
                  options: [
                    { id: 'a', text: 'decision', is_correct: true },
                    { id: 'b', text: 'decide', is_correct: false },
                  ],
                  answer_key: { correct_option_ids: ['a'] },
                },
              ],
            },
          },
        ],
      },
    });
    assert.equal(saveBlocks.status, 200, JSON.stringify(saveBlocks.body));
    const savedQuiz = (saveBlocks.data.blocks || []).find((b) => b.block_type === 'quiz');
    assert.ok(savedQuiz, `No quiz block saved! blocks=${JSON.stringify(saveBlocks.data.blocks)}`);

    const pub = await api('POST', `/api/v1/teaching/personal/lessons/${lessonId}/publish`, {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { change_note: 'Bản gốc v1' },
    });
    assert.equal(pub.status, 200, JSON.stringify(pub.body));
    assert.equal(pub.data.version.version_number, 1);
  });

  // TC03 — Instant LIVE session (0 required fields, idempotent)
  await test('TC03', 'Mở buổi ngay không cần lớp/khóa/học viên/bài giảng & chống trùng double click', async () => {
    const idem = `idem_tc03_${Date.now()}`;
    const r1 = await api('POST', '/api/v1/teaching/personal/sessions/instant', {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { idempotency_key: idem },
    });
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
    assert.equal(r1.data.session.lifecycle_status, 'LIVE');
    assert.ok(r1.data.session.join_code, 'Missing join_code');
    liveSessionId = r1.data.session.session_id;
    liveJoinCode = r1.data.session.join_code;

    const r2 = await api('POST', '/api/v1/teaching/personal/sessions/instant', {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { idempotency_key: idem },
    });
    assert.equal(r2.data.session.session_id, liveSessionId, 'Idempotency failed: created duplicate session');
  });

  // TC04 — Unscheduled session with 3 lessons & NULL schedule timestamps
  await test('TC04', 'Tạo buổi chưa xếp lịch với 3 bài giảng và không dùng ngày giờ giả', async () => {
    const l2 = await api('POST', '/api/v1/teaching/personal/lessons', { token: teacherToken, workspaceId: teacherWsId, body: { title: 'Bài phụ 2' } });
    const l3 = await api('POST', '/api/v1/teaching/personal/lessons', { token: teacherToken, workspaceId: teacherWsId, body: { title: 'Bài phụ 3' } });
    const res = await api('POST', '/api/v1/teaching/personal/sessions', {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { title: 'Buổi chuẩn bị chưa xếp lịch', mode: 'UNSCHEDULED', lesson_ids: [lessonId, l2.data.id, l3.data.id] },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.data.session.lifecycle_status, 'UNSCHEDULED');
    assert.equal(res.data.session.scheduled_start_at, null, 'Should not store fake scheduled_start_at');
    assert.equal(res.data.session.items_count, 3);
    unschedSessionId = res.data.session.session_id;
  });

  // TC05 — Reuse 1 lesson across 5 sessions without cloning original lesson
  await test('TC05', 'Tái sử dụng 1 bài giảng cho 5 buổi khác nhau không tạo bản sao bài gốc', async () => {
    for (let i = 0; i < 5; i++) {
      const s = await api('POST', '/api/v1/teaching/personal/sessions', {
        token: teacherToken,
        workspaceId: teacherWsId,
        body: { title: `Buổi tái sử dụng ${i + 1}`, mode: 'UNSCHEDULED', lesson_ids: [lessonId] },
      });
      assert.equal(s.status, 201);
      reusedSessionIds.push(s.data.session.session_id);
    }
    const list = await api('GET', '/api/v1/teaching/personal/lessons?q=Word%20Formation%20Test', { token: teacherToken, workspaceId: teacherWsId });
    assert.equal(list.data.items.length, 1, 'Should not duplicate original lesson');
    const detail = await api('GET', `/api/v1/teaching/personal/lessons/${lessonId}`, { token: teacherToken, workspaceId: teacherWsId });
    assert.ok(detail.data.usage_history.length >= 6, `Expected >=6 usages, got ${detail.data.usage_history.length}`);
  });

  // TC06 — Add lesson & activity during LIVE session
  let liveLessonItemId = '';
  await test('TC06', 'Thêm bài giảng và hoạt động tự do khi buổi đang diễn ra (LIVE)', async () => {
    const add = await api('POST', `/api/v1/teaching/personal/sessions/${liveSessionId}/items`, {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: {
        items: [
          { lesson_id: lessonId, item_type: 'LESSON', visibility_status: 'OPEN' },
          { item_type: 'ACTIVITY', title: 'Chữa bài nhanh', duration_minutes: 10 },
        ],
      },
    });
    assert.equal(add.status, 201, JSON.stringify(add.body));
    assert.equal(add.data.added_ids.length, 2);
    liveLessonItemId = add.data.added_ids[0];
    await api('PATCH', `/api/v1/teaching/personal/sessions/${liveSessionId}/items/${liveLessonItemId}`, {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { visibility_status: 'OPEN' },
    });
    await api('POST', `/api/v1/teaching/personal/sessions/${liveSessionId}/active-item`, {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { content_item_id: liveLessonItemId },
    });
  });

  // TC11 — Guest QR join + answer stripping + graded submission
  await test('TC11', 'Học viên khách tham gia bằng mã, không lộ đáp án & lưu kết quả riêng', async () => {
    const preview = await api('GET', `/api/v1/teaching/sessions/join/${liveJoinCode}`);
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.data.allow_guest, true);

    const join = await api('POST', `/api/v1/teaching/sessions/join/${liveJoinCode}`, {
      body: { display_name: 'Khách QR Minh', join_method: 'QR' },
    });
    assert.equal(join.status, 200, JSON.stringify(join.body));
    guestId = join.data.guest_id;
    assert.ok(guestId, 'Expected server-assigned guest_id');

    const lv = await api('GET', `/api/v1/teaching/personal/sessions/${liveSessionId}/live-view?guest_id=${encodeURIComponent(guestId)}`, { guestId });
    assert.equal(lv.status, 200, JSON.stringify(lv.body));
    const serialized = JSON.stringify(lv.data);
    assert.ok(!serialized.includes('"is_correct"'), 'SECURITY FAIL: answer flag leaked to guest!');
    assert.ok(!serialized.includes('"answer_key"'), 'SECURITY FAIL: answer_key leaked to guest!');

    const submit = await api('POST', `/api/v1/teaching/personal/sessions/${liveSessionId}/items/${liveLessonItemId}/submit`, {
      guestId,
      body: { guest_id: guestId, answers: { q1: 'a' }, time_spent_sec: 12 },
    });
    assert.equal(submit.status, 200, JSON.stringify(submit.body));
    assert.equal(submit.data.correct_count, 1, `Submit response: ${JSON.stringify(submit.data)}`);
    assert.equal(submit.data.total_count, 1, `Submit response: ${JSON.stringify(submit.data)}`);
  });

  // TC10 — Learning Intelligence from standalone session (no class_id)
  await test('TC10', 'Learning Intelligence ghi nhận hoạt động từ buổi tự do không thuộc lớp', async () => {
    const li = await api('GET', '/api/v1/teaching/personal/intelligence/overview', { token: teacherToken, workspaceId: teacherWsId });
    assert.equal(li.status, 200, JSON.stringify(li.body));
    assert.ok(li.data.summary.total_activities >= 1, 'Expected >=1 learning activity recorded');
    assert.ok(li.data.summary.scored_attempts >= 1, 'Expected >=1 scored attempt');
    assert.equal(li.data.summary.sufficiency.key, 'VERY_LOW', 'Should honestly label 1 attempt as VERY_LOW');
  });

  // TC07 — End session + idempotent carry-over of unfinished items
  await test('TC07', 'Kết thúc buổi & chuyển nội dung chưa hoàn thành idempotent, bảo toàn buổi cũ', async () => {
    const detail = await api('GET', `/api/v1/teaching/personal/sessions/${liveSessionId}`, { token: teacherToken, workspaceId: teacherWsId });
    const firstId = detail.data.content_items[0].id;
    const secondId = detail.data.content_items[1].id;
    await api('PATCH', `/api/v1/teaching/personal/sessions/${liveSessionId}/items/${firstId}`, {
      token: teacherToken, workspaceId: teacherWsId, body: { teaching_status: 'COMPLETED' },
    });

    const end = await api('POST', `/api/v1/teaching/personal/sessions/${liveSessionId}/transition`, {
      token: teacherToken, workspaceId: teacherWsId, body: { target_status: 'COMPLETED' },
    });
    assert.equal(end.status, 200, JSON.stringify(end.body));
    assert.equal(end.data.session.lifecycle_status, 'COMPLETED');
    assert.ok(end.data.unfinished_items.some((x) => x.id === secondId));

    const co1 = await api('POST', `/api/v1/teaching/personal/sessions/${liveSessionId}/carry-over`, {
      token: teacherToken, workspaceId: teacherWsId,
      body: { item_ids: [secondId], target_session_id: unschedSessionId },
    });
    assert.equal(co1.status, 200, JSON.stringify(co1.body));
    assert.equal(co1.data.moved_count, 1);

    // Repeating same carry-over must NOT duplicate item
    const co2 = await api('POST', `/api/v1/teaching/personal/sessions/${liveSessionId}/carry-over`, {
      token: teacherToken, workspaceId: teacherWsId,
      body: { item_ids: [secondId], target_session_id: unschedSessionId },
    });
    assert.equal(co2.data.moved_count, 0, 'Duplicate carry-over must skip already moved item');
    assert.equal(co2.data.skipped_count, 1);
  });

  // TC08 — Version pinning: editing lesson after completed session keeps old session at v1
  await test('TC08', 'Sửa bài giảng sau buổi học không làm thay đổi phiên bản đã ghim ở buổi cũ', async () => {
    await api('PUT', `/api/v1/teaching/personal/lessons/${lessonId}/blocks`, {
      token: teacherToken, workspaceId: teacherWsId,
      body: { blocks: [{ id: 'b1', block_type: 'heading', content: { level: 2, text: 'Word Formation UPDATED v2' } }] },
    });
    const pub2 = await api('POST', `/api/v1/teaching/personal/lessons/${lessonId}/publish`, {
      token: teacherToken, workspaceId: teacherWsId, body: { change_note: 'Update v2' },
    });
    assert.equal(pub2.data.version.version_number, 2);

    const oldSession = await api('GET', `/api/v1/teaching/personal/sessions/${liveSessionId}`, { token: teacherToken, workspaceId: teacherWsId });
    const pinned = oldSession.data.content_items.find((i) => i.lesson_id === lessonId);
    assert.equal(pinned.lesson_version_number, 1, 'Old session must remain pinned at v1');
  });

  // TC09 — Multi-workspace anti-IDOR isolation
  await test('TC09', 'Chống truy cập chéo workspace (anti-IDOR) giữa 2 giáo viên', async () => {
    const reg2 = await api('POST', '/api/v1/elearning/auth/register', {
      body: { full_name: 'Thầy Nam Test', email: 'thaynam.test@example.com', password: 'StrongPassword@123', account_type: 'PERSONAL_TEACHER' },
    });
    assert.equal(reg2.status, 201);
    const p2 = reg2.body?.data || reg2.body;
    teacher2Token = p2.access_token;
    const ws2 = await api('GET', '/api/v1/teaching/workspaces', { token: teacher2Token });
    teacher2WsId = ws2.data.items.find((w) => w.workspace_type === 'PERSONAL').id;
    assert.notEqual(teacher2WsId, teacherWsId);

    const crossLesson = await api('GET', `/api/v1/teaching/personal/lessons/${lessonId}`, { token: teacher2Token, workspaceId: teacher2WsId });
    assert.equal(crossLesson.status, 403, `Expected 403 cross-workspace lesson read, got ${crossLesson.status}`);

    const crossSession = await api('GET', `/api/v1/teaching/personal/sessions/${liveSessionId}`, { token: teacher2Token, workspaceId: teacher2WsId });
    assert.equal(crossSession.status, 403, `Expected 403 cross-workspace session read, got ${crossSession.status}`);

    const crossWs = await api('GET', '/api/v1/teaching/personal/lessons', { token: teacher2Token, workspaceId: teacherWsId });
    assert.equal(crossWs.status, 403, `Expected 403 spoofing X-Workspace-Id, got ${crossWs.status}`);
  });

  // TC12 — Regression check on existing organization endpoints
  await test('TC12', 'Hồi quy: API hệ thống trung tâm cũ vẫn hoạt động bình thường', async () => {
    const health = await api('GET', '/health');
    assert.equal(health.status, 200);
    // Unauthenticated access to org endpoints must still return 401
    const unauth = await api('GET', '/api/v1/teaching/courses');
    assert.equal(unauth.status, 401, `Expected 401 unauthenticated /courses, got ${unauth.status}`);
    // Personal teacher can read own groups & students cleanly
    const grp = await api('POST', '/api/v1/teaching/personal/groups', { token: teacherToken, workspaceId: teacherWsId, body: { name: 'Nhóm TOEIC Test' } });
    assert.equal(grp.status, 201);
    const stu = await api('POST', '/api/v1/teaching/personal/students', { token: teacherToken, workspaceId: teacherWsId, body: { display_name: 'Học viên Demo 1' } });
    assert.equal(stu.status, 201);
  });

  // TC13 — Independent teacher isolation & custom Subjects/Classes CRUD
  await test('TC13', 'Giáo viên độc lập chỉ thấy không gian riêng, tự tạo môn & lớp, chống IDOR', async () => {
    const wsRes = await api('GET', '/api/v1/teaching/workspaces', { token: teacherToken });
    assert.equal(wsRes.status, 200);
    assert.equal(wsRes.data.is_personal_teacher, true, 'Expected is_personal_teacher=true');
    assert.equal(wsRes.data.items.length, 1, `Standalone teacher must ONLY see 1 personal workspace, got ${JSON.stringify(wsRes.data.items)}`);
    assert.equal(wsRes.data.items[0].workspace_type, 'PERSONAL');

    // Create custom subject/course without department or center
    const crs = await api('POST', '/api/v1/teaching/personal/courses', {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { title: 'Toán 12 Luyện Thi', subject: 'Toán học', theory_periods: 20, practice_periods: 25 },
    });
    assert.equal(crs.status, 201, JSON.stringify(crs.body));
    const courseId = crs.data.course.id;

    // Create custom class linked to subject
    const cls = await api('POST', '/api/v1/teaching/personal/classes', {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { title: 'Lớp Toán 12 Tối T3-T5', course_id: courseId, schedule_text: 'T3, T5 · 19:00', delivery_mode: 'ONLINE' },
    });
    assert.equal(cls.status, 201, JSON.stringify(cls.body));
    const classId = cls.data.class_item.id;

    // Add student into class & launch LIVE session attached to class
    const addStu = await api('POST', `/api/v1/teaching/personal/classes/${classId}/students`, {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { display_name: 'Học viên Lớp Riêng' },
    });
    assert.equal(addStu.status, 201, JSON.stringify(addStu.body));
    assert.equal(addStu.data.student_count, 1);

    const launch = await api('POST', `/api/v1/teaching/personal/classes/${classId}/sessions`, {
      token: teacherToken,
      workspaceId: teacherWsId,
      body: { mode: 'LIVE' },
    });
    assert.equal(launch.status, 201, JSON.stringify(launch.body));
    assert.equal(launch.data.session.subject_class_id, classId);
    assert.equal(launch.data.session.lifecycle_status, 'LIVE');

    // Cross-teacher IDOR must return 403
    const crossCls = await api('GET', `/api/v1/teaching/personal/classes/${classId}`, { token: teacher2Token, workspaceId: teacher2WsId });
    assert.equal(crossCls.status, 403);
    const crossCrs = await api('DELETE', `/api/v1/teaching/personal/courses/${courseId}`, { token: teacher2Token, workspaceId: teacher2WsId });
    assert.equal(crossCrs.status, 403);
  });

  // TC14 — Users CANNOT self-grant personal teaching workspace
  await test('TC14', 'Chặn người dùng tự kích hoạt quyền dạy cá nhân cho bản thân (403)', async () => {
    const stuReg = await api('POST', '/api/v1/elearning/auth/register', {
      body: { full_name: 'Học Viên Thuần', email: 'hv.thuan.test@example.com', password: 'StrongPassword@123', account_type: 'STUDENT' },
    });
    assert.equal(stuReg.status, 201);
    const stuToken = (stuReg.body?.data || stuReg.body).access_token;

    const act = await api('POST', '/api/v1/teaching/workspaces/personal/activate', { token: stuToken, body: {} });
    assert.equal(act.status, 403, `Expected 403 self-activation denied, got ${act.status}: ${JSON.stringify(act.body)}`);

    const wsAfter = await api('GET', '/api/v1/teaching/workspaces', { token: stuToken });
    const hasPersonal = (wsAfter.data.items || []).some((w) => w.workspace_type === 'PERSONAL');
    assert.equal(hasPersonal, false, 'Student must NOT gain a personal workspace');

    const tryLesson = await api('POST', '/api/v1/teaching/personal/lessons', {
      token: stuToken,
      body: { title: 'Bài hack tự tạo' },
    });
    assert.equal(tryLesson.status, 403, `Student must NOT create personal lessons, got ${tryLesson.status}`);
  });

  const failed = results.filter((r) => r.status === 'FAIL');
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} PASS, ${failed.length} FAIL\n`);
  if (failed.length > 0) {
    console.error('Server stderr tail:\n', stderrBuf.slice(-1500));
    process.exitCode = 1;
  }
} finally {
  if (serverProc && !serverProc.killed) serverProc.kill('SIGTERM');
  await sleep(300);
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
