#!/usr/bin/env node
/**
 * LMSPLUS — MULTI-TENANT TRAINING CENTERS TEST SUITE
 * Kiểm thử cô lập dữ liệu & vận hành độc lập cho nhiều trung tâm đào tạo ngắn hạn:
 *  - [MT-01] Tương thích ngược với dữ liệu gốc (ten_default) & danh sách trung tâm
 *  - [MT-02] Khởi tạo trung tâm mới kèm Quản trị viên trung tâm (1-step provisioning)
 *  - [MT-03] Trùng mã code hợp lệ giữa các trung tâm khác nhau (courses, departments, curricula, cohorts, classes, users)
 *  - [MT-04] Cô lập dữ liệu tuyệt đối giữa Alpha và Beta (list & direct ID 403 TENANT_ACCESS_DENIED)
 *  - [MT-05] Cấu hình vận hành ngắn hạn độc lập (điểm danh, hạn mức học viên, workflow, RBAC)
 *  - [MT-06] Chống giả mạo X-Tenant-Id, chuyển trung tâm của Super Admin & cấp/thu hồi nhân sự kiêm nhiệm đa trung tâm
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.LMSPLUS_DB_PATH = path.join(TMP_DIR, `multi-tenant-${process.pid}.sqlite`);
process.env.LMSPLUS_UPLOADS_DIR = path.join(TMP_DIR, `uploads-mt-${process.pid}`);
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const { initSchemaAndSeed, invokeApi, invokeApiAsync } = await import('../backend/server_fallback.mjs');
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

console.log('======================================================================');
console.log(' LMSPLUS — MULTI-TENANT SHORT-TERM TRAINING CENTERS TEST SUITE');
console.log('======================================================================');

const SUPER_ADMIN = await login('admin@lmsplus.edu.vn');
let alphaTenantId = '';
let betaTenantId = '';
let ALPHA_ADMIN = {};
let BETA_ADMIN = {};
let alphaCourseId = '';
let betaCourseId = '';
let alphaDeptId = '';
let betaDeptId = '';
let alphaClassId = '';

await t('MT-01', 'Backward compatibility: default seed tenant & SUPER_ADMIN /me', async () => {
  const me = expectStatus(await api('GET', '/me', SUPER_ADMIN), 200);
  assert.equal(me.user.tenant_id, 'ten_default');
  assert.equal(me.tenant.code, 'DEFAULT');
  assert.equal(me.tenant.short_name, 'LMSPLUS');

  const cur = expectStatus(await api('GET', '/tenants/current', SUPER_ADMIN), 200);
  assert.equal(cur.tenant.id, 'ten_default');
  assert.equal(cur.capabilities.can_create, true);
});

await t('MT-02', '1-step provisioning creates Alpha & Beta centers with isolated admins and defaults', async () => {
  const resA = expectStatus(
    await api('POST', '/tenants', SUPER_ADMIN, {
      code: 'ALPHA_IT',
      name: 'Trung tâm Tin học Alpha',
      short_name: 'Alpha IT',
      center_type: 'IT_BOOTCAMP',
      max_active_students: 2,
      settings: {
        default_minutes_per_period: 50,
        late_counts_as_present: false,
        attendance_warning_pct: 90,
      },
      admin_user: {
        full_name: 'Admin Alpha',
        email: 'alpha.admin@lmsplus.edu.vn',
        code: 'AD_ALPHA',
        password: 'Password123!',
      },
    }),
    201
  );
  alphaTenantId = resA.tenant.id;
  assert.ok(alphaTenantId);
  assert.equal(resA.tenant.code, 'ALPHA_IT');
  assert.equal(resA.admin_user.email, 'alpha.admin@lmsplus.edu.vn');

  const resB = expectStatus(
    await api('POST', '/tenants', SUPER_ADMIN, {
      code: 'BETA_ENG',
      name: 'Trung tâm Ngoại ngữ Beta',
      short_name: 'Beta Eng',
      center_type: 'LANGUAGE',
      max_active_students: 50,
      settings: {
        late_counts_as_present: true,
        attendance_warning_pct: 75,
      },
      admin_user: {
        full_name: 'Admin Beta',
        email: 'beta.admin@lmsplus.edu.vn',
        code: 'AD_BETA',
        password: 'Password123!',
      },
    }),
    201
  );
  betaTenantId = resB.tenant.id;
  assert.ok(betaTenantId);
  assert.notEqual(alphaTenantId, betaTenantId);

  ALPHA_ADMIN = await login('alpha.admin@lmsplus.edu.vn', 'Password123!');
  BETA_ADMIN = await login('beta.admin@lmsplus.edu.vn', 'Password123!');

  const meA = expectStatus(await api('GET', '/me', ALPHA_ADMIN), 200);
  assert.equal(meA.user.tenant_id, alphaTenantId);
  assert.equal(meA.attendance_policy.late_counts_as_present, false);
  assert.equal(meA.attendance_policy.warning_threshold_pct, 90);

  const meB = expectStatus(await api('GET', '/me', BETA_ADMIN), 200);
  assert.equal(meB.user.tenant_id, betaTenantId);
  assert.equal(meB.attendance_policy.late_counts_as_present, true);
  assert.equal(meB.attendance_policy.warning_threshold_pct, 75);
});

await t('MT-03', 'Duplicate codes are allowed across different centers but blocked within the same center', async () => {
  const deptA = expectStatus(
    await api('POST', '/departments', ALPHA_ADMIN, { code: 'DEPT_CORE', name: 'Khoa Lập trình Alpha', org_type: 'FACULTY' }),
    201
  );
  alphaDeptId = deptA.id;
  const deptB = expectStatus(
    await api('POST', '/departments', BETA_ADMIN, { code: 'DEPT_CORE', name: 'Khoa Tiếng Anh Beta', org_type: 'FACULTY' }),
    201
  );
  betaDeptId = deptB.id;

  // Duplicate inside same center must 409
  expectStatus(
    await api('POST', '/departments', ALPHA_ADMIN, { code: 'DEPT_CORE', name: 'Trùng mã trong Alpha', org_type: 'FACULTY' }),
    409,
    'DUPLICATE'
  );

  // Create isolated instructors with identical code GV01 across both centers
  const instrA = expectStatus(
    await api('POST', '/users', ALPHA_ADMIN, {
      code: 'GV01',
      full_name: 'Giảng viên Alpha',
      email: 'gv1.alpha@lmsplus.edu.vn',
      password: 'Password123!',
      roles: ['INSTRUCTOR'],
      department_id: alphaDeptId,
    }),
    201
  );
  const instrB = expectStatus(
    await api('POST', '/users', BETA_ADMIN, {
      code: 'GV01',
      full_name: 'Giảng viên Beta',
      email: 'gv1.beta@lmsplus.edu.vn',
      password: 'Password123!',
      roles: ['INSTRUCTOR'],
      department_id: betaDeptId,
    }),
    201
  );

  // Courses with identical code SHARED101 across both centers
  const crsA = expectStatus(
    await api('POST', '/courses', ALPHA_ADMIN, {
      code: 'SHARED101',
      title: 'Lập trình Python cấp tốc',
      department_id: alphaDeptId,
      instructor_id: instrA.id,
      subject: 'CNTT',
    }),
    201
  );
  alphaCourseId = crsA.id;
  const crsB = expectStatus(
    await api('POST', '/courses', BETA_ADMIN, {
      code: 'SHARED101',
      title: 'IELTS cấp tốc',
      department_id: betaDeptId,
      instructor_id: instrB.id,
      subject: 'Ngoại ngữ',
    }),
    201
  );
  betaCourseId = crsB.id;
  assert.notEqual(alphaCourseId, betaCourseId);

  expectStatus(
    await api('POST', '/courses', ALPHA_ADMIN, {
      code: 'SHARED101',
      title: 'Trùng mã môn Alpha',
      department_id: alphaDeptId,
      instructor_id: instrA.id,
    }),
    409,
    'COURSE_CODE_EXISTS'
  );

  const publishCourseSnapshot = async (courseId, headers) => {
    const tp = expectStatus(await api('POST', `/courses/${courseId}/topics`, headers, { code: 'TP1', title: 'Chủ đề 1' }), 201);
    const ch = expectStatus(await api('POST', `/courses/${courseId}/chapters`, headers, { title: 'Chương 1', topic_id: tp.id }), 201);
    const ls = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, headers, { title: 'Bài 1', duration_minutes: 45 }), 201);
    expectStatus(
      await api('PUT', `/lessons/${ls.id}/content`, headers, {
        base_revision: ls.working_draft_revision ?? 1,
        blocks: [{ id: `blk_${ls.id}`, block_type: 'paragraph', sort_order: 1, content: { text: 'Nội dung bài học chuẩn.' } }],
      }),
      200
    );
    expectStatus(await api('POST', `/lessons/${ls.id}/publish`, headers, {}), 200);
    expectStatus(await api('POST', `/courses/${courseId}/versions`, headers, { version_label: 'v1.0' }), 201);
  };
  await publishCourseSnapshot(alphaCourseId, ALPHA_ADMIN);
  await publishCourseSnapshot(betaCourseId, BETA_ADMIN);

  // Curricula + Cohorts + Classes with same codes in Alpha & Beta
  const curA = expectStatus(await api('POST', '/curricula', ALPHA_ADMIN, { code: 'CT_SHORT', title: 'Khung ngắn hạn Alpha', department_id: alphaDeptId }), 201);
  const curB = expectStatus(await api('POST', '/curricula', BETA_ADMIN, { code: 'CT_SHORT', title: 'Khung ngắn hạn Beta', department_id: betaDeptId }), 201);
  assert.notEqual(curA.id, curB.id);

  expectStatus(await api('POST', `/curricula/${curA.id}/subjects`, ALPHA_ADMIN, { course_id: alphaCourseId }), 201);
  expectStatus(await api('POST', `/curricula/${curB.id}/subjects`, BETA_ADMIN, { course_id: betaCourseId }), 201);
  expectStatus(await api('POST', `/curricula/${curA.id}/lifecycle`, ALPHA_ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/curricula/${curB.id}/lifecycle`, BETA_ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/curricula/${curA.id}/lifecycle`, ALPHA_ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v1.0' }), 200);
  expectStatus(await api('POST', `/curricula/${curB.id}/lifecycle`, BETA_ADMIN, { action: 'APPROVE_PUBLISH', version_label: 'v1.0' }), 200);

  const cohA = expectStatus(await api('POST', '/cohorts', ALPHA_ADMIN, { code: 'K2026', title: 'Khóa K2026 Alpha', curriculum_id: curA.id, department_id: alphaDeptId, status: 'ACTIVE', instructor_overrides: { [alphaCourseId]: instrA.id } }), 201);
  const cohB = expectStatus(await api('POST', '/cohorts', BETA_ADMIN, { code: 'K2026', title: 'Khóa K2026 Beta', curriculum_id: curB.id, department_id: betaDeptId, status: 'ACTIVE', instructor_overrides: { [betaCourseId]: instrB.id } }), 201);
  assert.notEqual(cohA.id, cohB.id);

  expectStatus(await api('POST', `/cohorts/${cohA.id}/generate-classes`, ALPHA_ADMIN, { instructor_overrides: { [alphaCourseId]: instrA.id } }), 201);
  expectStatus(await api('POST', `/cohorts/${cohB.id}/generate-classes`, BETA_ADMIN, { instructor_overrides: { [betaCourseId]: instrB.id } }), 201);
  const clsA = expectStatus(await api('GET', `/classes?course_id=${alphaCourseId}`, ALPHA_ADMIN), 200).items[0];
  const clsB = expectStatus(await api('GET', `/classes?course_id=${betaCourseId}`, BETA_ADMIN), 200).items[0];
  assert.ok(clsA && clsB, 'Cohorts in both centers must generate classes');
  alphaClassId = clsA.id;
  assert.notEqual(clsA.id, clsB.id);
  assert.equal(clsA.code, clsB.code, 'Generated class codes in Alpha & Beta match safely inside separate tenants');
});

await t('MT-04', 'Strict cross-tenant isolation on listings and direct record access', async () => {
  const coursesA = expectStatus(await api('GET', '/courses', ALPHA_ADMIN), 200).items;
  const coursesB = expectStatus(await api('GET', '/courses', BETA_ADMIN), 200).items;
  assert.equal(coursesA.some((c) => c.id === betaCourseId), false);
  assert.equal(coursesB.some((c) => c.id === alphaCourseId), false);
  assert.equal(coursesA.some((c) => c.id === alphaCourseId), true);
  assert.equal(coursesB.some((c) => c.id === betaCourseId), true);

  const classesB = expectStatus(await api('GET', '/classes', BETA_ADMIN), 200).items;
  assert.equal(classesB.some((c) => c.id === alphaClassId), false);

  const deptsB = expectStatus(await api('GET', '/departments', BETA_ADMIN), 200).items;
  assert.equal(deptsB.some((d) => d.id === alphaDeptId), false);

  // Direct ID reads/mutations across tenant boundary fail closed with 403
  const crsDenied = await api('GET', `/courses/${alphaCourseId}`, BETA_ADMIN);
  assert.equal(crsDenied.status, 403);
  const clsDenied = await api('GET', `/classes/${alphaClassId}`, BETA_ADMIN);
  assert.equal(clsDenied.status, 403);
  expectStatus(await api('GET', `/departments/${alphaDeptId}/summary`, BETA_ADMIN), 403, 'TENANT_ACCESS_DENIED');
  expectStatus(await api('PATCH', `/departments/${alphaDeptId}`, BETA_ADMIN, { name: 'Hack' }), 403, 'TENANT_ACCESS_DENIED');
});

await t('MT-05', 'Independent student cap, workflow config & RBAC roles per center', async () => {
  // Alpha max_active_students = 2
  expectStatus(
    await api('POST', '/users', ALPHA_ADMIN, {
      code: 'HV001',
      full_name: 'Học viên Alpha 1',
      email: 'hv1.alpha@lmsplus.edu.vn',
      password: 'Password123!',
      roles: ['STUDENT'],
    }),
    201
  );
  expectStatus(
    await api('POST', '/users', ALPHA_ADMIN, {
      code: 'HV002',
      full_name: 'Học viên Alpha 2',
      email: 'hv2.alpha@lmsplus.edu.vn',
      password: 'Password123!',
      roles: ['STUDENT'],
    }),
    201
  );
  expectStatus(
    await api('POST', '/users', ALPHA_ADMIN, {
      code: 'HV003',
      full_name: 'Học viên Alpha 3',
      email: 'hv3.alpha@lmsplus.edu.vn',
      password: 'Password123!',
      roles: ['STUDENT'],
    }),
    422,
    'TENANT_STUDENT_QUOTA_EXCEEDED'
  );

  // Beta can still create student with code HV001 (higher cap & separate tenant)
  expectStatus(
    await api('POST', '/users', BETA_ADMIN, {
      code: 'HV001',
      full_name: 'Học viên Beta 1',
      email: 'hv1.beta@lmsplus.edu.vn',
      password: 'Password123!',
      roles: ['STUDENT'],
    }),
    201
  );

  // Center-specific workflow config override without mutating default/other centers
  const wfAlphaList = expectStatus(await api('GET', '/workflow/configs', ALPHA_ADMIN), 200).items;
  const teachingWf = wfAlphaList.find((w) => w.code === 'WF_TEACHING_DEFAULT');
  assert.ok(teachingWf);
  const updatedWf = expectStatus(
    await api('PUT', `/workflow/configs/${teachingWf.id}`, ALPHA_ADMIN, { required_levels: 2 }),
    200
  );
  assert.equal(updatedWf.required_levels, 2);

  const wfBetaList = expectStatus(await api('GET', '/workflow/configs', BETA_ADMIN), 200).items;
  const betaTeachingWf = wfBetaList.find((w) => w.code === 'WF_TEACHING_DEFAULT');
  assert.equal(betaTeachingWf.required_levels, 1);

  // Center-specific RBAC role creation
  const roleA = expectStatus(
    await api('POST', '/rbac/roles', ALPHA_ADMIN, {
      name: 'Cố vấn học tập Alpha',
      base_role_key: 'TEACHING_ASSISTANT',
      permissions: ['courses.view'],
    }),
    201
  );
  assert.equal(roleA.role.name, 'Cố vấn học tập Alpha');
  const rolesB = expectStatus(await api('GET', '/rbac/roles', BETA_ADMIN), 200).roles;
  assert.equal(rolesB.some((r) => r.name === 'Cố vấn học tập Alpha'), false);
});

await t('MT-06', 'Tenant header spoofing blocked; SUPER_ADMIN switching & multi-center staff assignment work', async () => {
  // Single-tenant admin cannot switch to another tenant via header
  expectStatus(
    await api('GET', '/courses', { ...BETA_ADMIN, 'x-tenant-id': alphaTenantId }),
    403,
    'TENANT_ACCESS_DENIED'
  );

  // SUPER_ADMIN can switch cleanly between Alpha and Beta
  const saAlphaCourses = expectStatus(
    await api('GET', '/courses', { ...SUPER_ADMIN, 'x-tenant-id': alphaTenantId }),
    200
  ).items;
  assert.equal(saAlphaCourses.some((c) => c.id === alphaCourseId), true);
  assert.equal(saAlphaCourses.some((c) => c.id === betaCourseId), false);

  const saBetaCourses = expectStatus(
    await api('GET', '/courses', { ...SUPER_ADMIN, 'x-tenant-id': betaTenantId }),
    200
  ).items;
  assert.equal(saBetaCourses.some((c) => c.id === betaCourseId), true);
  assert.equal(saBetaCourses.some((c) => c.id === alphaCourseId), false);

  // Assign default tenant instructor as concurrent instructor in Alpha
  const defaultInstructors = expectStatus(await api('GET', '/users?role=INSTRUCTOR', SUPER_ADMIN), 200).items;
  const instr = defaultInstructors[0];
  assert.ok(instr);

  const assigned = expectStatus(
    await api('POST', `/tenants/${alphaTenantId}/members`, SUPER_ADMIN, {
      user_id: instr.id,
      roles: ['INSTRUCTOR'],
    }),
    201
  );
  assert.equal(assigned.user_id, instr.id);

  const INSTR_HDRS = await login(instr.email);
  const instrAlphaMe = expectStatus(
    await api('GET', '/me', { ...INSTR_HDRS, 'x-tenant-id': alphaTenantId }),
    200
  );
  assert.equal(instrAlphaMe.user.tenant_id, alphaTenantId);
  assert.ok(instrAlphaMe.available_tenants.some((x) => x.id === alphaTenantId));

  // Revoke membership -> immediate 403 TENANT_ACCESS_DENIED on Alpha header
  expectStatus(await api('DELETE', `/tenants/${alphaTenantId}/members/${instr.id}`, SUPER_ADMIN), 200);
  expectStatus(
    await api('GET', '/me', { ...INSTR_HDRS, 'x-tenant-id': alphaTenantId }),
    403,
    'TENANT_ACCESS_DENIED'
  );
});

console.log('======================================================================');
console.log(` MULTI-TENANT TEST SUMMARY: ${passed} passed, ${failed} failed`);
console.log('======================================================================');
if (failed > 0) process.exit(1);
