#!/usr/bin/env node
/**
 * LMSPLUS E-Learning — Reset & Seed Bộ Dữ Liệu Thật Toàn Diện (Học viện Công nghệ LMSPLUS)
 *
 * Quy trình thực thi an toàn:
 *  1. Khởi tạo SQLite mới hoàn toàn (`database/lmsplus_elearning.sqlite`) theo đúng schema + migrations 011..029.
 *  2. Khởi tạo Tổ chức Khoa/Trung tâm, Tài khoản đầy đủ vai trò (giữ 6 email Quick Login trên AuthPage), RBAC Matrix + Custom Role.
 *  3. Khởi tạo 5 Môn học (3 cấp Chủ đề -> Chương -> Bài giảng), Block Studio (text, math KaTeX, code, video + markers, quiz),
 *     CLO, Tiên quyết DAG, Đầu điểm, Wiki, Phiên bản v1->v2 & Chuyển quyền sở hữu.
 *  4. Khởi tạo Ngân hàng Học liệu & Khảo thí (2 Kho tách biệt, 8 dạng câu hỏi, Upload PNG/MP3 HMAC, Quy trình duyệt 4 bước,
 *     Ma trận đề 2D, Bộ đề & Mã đề hoán vị A/B/C, Exam Templates).
 *  5. Khởi tạo Khung Chương trình (PLO, Ma trận PLO-CLO, Học phí + Dịch vụ, Chia buổi, Ban hành) & Đóng gói 1-1 Lớp Khóa học.
 *  6. Khởi tạo Cơ sở, Phòng học, Ca học, Ngày nghỉ, Lịch bận GV, Thời khóa biểu đa mốc thời gian (quá khứ, hôm nay, sắp tới, khay chờ) & Công bố TKB.
 *  7. Vận hành thực tế: Điểm danh (thủ công + QR động), Phòng trực tuyến (Zoom, Google Meet, Microsoft Teams + Sync), Nhật ký (đúng hạn, trễ, quá 24h, dạy thay),
 *     Chốt giờ giảng 4 bước (LOCKED, TEACHER_CONFIRMED, PENDING_TEACHER), Học tập Studio Mode B, Bài tập, Đề thi, Sổ điểm, Phúc khảo, Đơn xin nghỉ, Diễn đàn & Kiểm duyệt.
 *
 * Sử dụng kết hợp với `node scripts/migrate-sqlite-to-pg.mjs --truncate --skip-backup` để đồng bộ PostgreSQL 18 local.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SQLITE_PATH = path.join(ROOT_DIR, 'database', 'lmsplus_elearning.sqlite');
const UPLOADS_DIR = path.join(ROOT_DIR, 'backend', 'uploads', 'resources');

// Bắt buộc chạy trên SQLite local, không tự nạp demo Toán 5 cũ
for (const ext of ['', '-wal', '-shm']) {
  const f = `${SQLITE_PATH}${ext}`;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
if (fs.existsSync(UPLOADS_DIR)) {
  fs.rmSync(UPLOADS_DIR, { recursive: true, force: true });
}
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

process.env.LMSPLUS_DB_CLIENT = 'sqlite';
process.env.LMSPLUS_DB_PATH = SQLITE_PATH;
process.env.LMSPLUS_UPLOADS_DIR = UPLOADS_DIR;
process.env.LMSPLUS_SKIP_DEMO_SEED = '1';
process.env.LMSPLUS_DISABLE_OEMBED = '1';

const { initSchemaAndSeed, invokeApi, invokeApiAsync, db } = await import('../backend/server_fallback.mjs');
const { hashPasswordScrypt } = await import('../backend/common/security.mjs');
const { seedDefaultWorkflowConfigs } = await import('../backend/teaching/trainingLifecycleSchema.mjs');
const { encryptJsonCredentials } = await import('../backend/teaching/virtualProviders.mjs');

await initSchemaAndSeed(false);

const PASS_HASH = hashPasswordScrypt('123456');

const expectStatus = (res, expectedStatuses, label = '') => {
  const list = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
  if (!list.includes(res.status)) {
    throw new Error(`[${label}] Expected HTTP ${list.join('/')}, got ${res.status}: ${JSON.stringify(res.body).slice(0, 600)}`);
  }
  return res.body?.data;
};

const api = async (method, url, headers, body = {}) =>
  await invokeApiAsync(method, `/api/v1/teaching${url}`, headers, body);

const eapi = async (method, url, headers, body = {}) =>
  await invokeApi(method, `/api/v1/elearning${url}`, headers, body);

const login = async (identifier, password = '123456') => {
  const r = await eapi('POST', '/auth/login', {}, { identifier, password });
  expectStatus(r, 200, `login:${identifier}`);
  return { authorization: `Bearer ${r.body.data.access_token}` };
};

const vnNowDate = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const addDays = (ymd, delta) => {
  const ms = Date.parse(`${ymd}T12:00:00Z`) + delta * 86400_000;
  return new Date(ms).toISOString().slice(0, 10);
};
const prevMonthOf = (ymd) => {
  const [y, m] = ymd.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const prevMonthDate = (prevYm, day) => `${prevYm}-${String(day).padStart(2, '0')}`;

const makeMinimalPdfBase64 = (title) => {
  const cleanTitle = title.replace(/[^\x20-\x7E]/g, '-');
  const stream = `BT /F1 14 Tf 50 750 Td (LMSPLUS Academy - ${cleanTitle}) Tj ET`;
  const pdf =
    `%PDF-1.4\n` +
    `1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n` +
    `2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n` +
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n` +
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj\n` +
    `5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n` +
    `xref\n0 6\n0000000000 65535 f \n0000000010 00000 n \n0000000060 00000 n \n0000000120 00000 n \n0000000240 00000 n \n0000000330 00000 n \n` +
    `trailer << /Size 6 /Root 1 0 R >>\nstartxref\n410\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8').toString('base64');
};

const makePngBase64 = () =>
  'data:image/png;base64,' +
  Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54,
    0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02,
    0x00, 0x01, 0xe2, 0x21, 0xbc, 0x33, 0x00, 0x00,
    0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
  ]).toString('base64');

const makeMp3Base64 = () =>
  Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x0a'), Buffer.from('LMSPLUS_ACADEMY_LISTENING_AUDIO_SAMPLE_2026')]).toString('base64');

const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
};

const pngChunk = (type, data) => {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
};

const hexRgb = (hex) => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

const makeSvgCoverDataUrl = (bg1, bg2) => {
  // Tạo ảnh bìa PNG 16:9 thật (96x54) với dải chuyển sắc mượt, hợp lệ mọi kiểm định bảo mật
  const w = 96;
  const h = 54;
  const c1 = hexRgb(bg1);
  const c2 = hexRgb(bg2);
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const rowOff = y * (1 + w * 4);
    raw[rowOff] = 0;
    for (let x = 0; x < w; x++) {
      const t = (x / (w - 1) + y / (h - 1)) / 2;
      const p = rowOff + 1 + x * 4;
      raw[p] = Math.round(c1[0] + (c2[0] - c1[0]) * t);
      raw[p + 1] = Math.round(c1[1] + (c2[1] - c1[1]) * t);
      raw[p + 2] = Math.round(c1[2] + (c2[2] - c1[2]) * t);
      raw[p + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
};

console.log('\n======================================================================');
console.log(' LMSPLUS — KHỞI TẠO BỘ DỮ LIỆU THẬT HỌC VIỆN CÔNG NGHỆ (FULL FLOWS)');
console.log('======================================================================');

const TODAY = vnNowDate();
const PREV_MONTH = prevMonthOf(TODAY);
const NOW_ISO = new Date().toISOString();

// ============================================================================
// 1. TỔ CHỨC ĐƠN VỊ, TÀI KHOẢN & CẤU HÌNH RBAC
// ============================================================================
console.log('[1/8] Tạo cơ cấu Khoa/Đơn vị, 24 tài khoản thực tế & RBAC...');

await db.prepare('DELETE FROM departments').run();
await db.prepare(
  `INSERT INTO departments (id, code, name, org_type, parent_id, head_user_id, description, is_active, created_at, updated_at)
   VALUES
     ('org_root', 'LMSPLUS', 'Học viện Công nghệ & Kỹ năng Số LMSPLUS', 'ORGANIZATION', NULL, NULL, 'Đơn vị chủ quản toàn Học viện LMSPLUS.', 1, ?, ?),
     ('dept_se', 'KHOA-CNPM', 'Khoa Kỹ thuật Phần mềm', 'FACULTY', 'org_root', NULL, 'Đào tạo Frontend, Backend, Kiến trúc Phần mềm & DevOps.', 1, ?, ?),
     ('dept_ai', 'KHOA-DLAI', 'Khoa Khoa học Dữ liệu & AI', 'FACULTY', 'org_root', NULL, 'Đào tạo Python, Data Analytics, Machine Learning & Generative AI.', 1, ?, ?),
     ('dept_skill', 'TT-NNSO', 'Trung tâm Ngoại ngữ & Kỹ năng Nghề', 'CENTER', 'org_root', NULL, 'Đào tạo Tiếng Anh CNTT, Giao tiếp Kỹ thuật & Chuẩn đầu ra nghề nghiệp.', 1, ?, ?)`
).run(NOW_ISO, NOW_ISO, NOW_ISO, NOW_ISO, NOW_ISO, NOW_ISO, NOW_ISO, NOW_ISO);

const USER_ROWS = [
  // 6 tài khoản khớp Quick Login AuthPage.tsx (mật khẩu 123456)
  { id: '99999999-9999-9999-9999-999999999999', code: 'AD00001', email: 'admin@lmsplus.edu.vn', name: 'Quản trị Hệ thống', roles: ['SUPER_ADMIN', 'ADMIN'], dept: 'org_root' },
  { id: '44444444-4444-4444-4444-444444444444', code: 'GVU001', email: 'giaovu@lmsplus.edu.vn', name: 'Cô Nguyễn Thu Trang', roles: ['ACADEMIC_STAFF'], dept: 'dept_se' },
  { id: '11111111-1111-1111-1111-111111111111', code: 'GV1001', email: 'thuha.gv@lmsplus.edu.vn', name: 'Cô Lê Thu Hà', roles: ['HEAD_OF_DEPARTMENT', 'INSTRUCTOR'], dept: 'dept_se' },
  { id: 'gv_5002', code: 'GV1002', email: 'vankhoa.gv@lmsplus.edu.vn', name: 'Thầy Đỗ Văn Khoa', roles: ['HEAD_OF_DEPARTMENT', 'INSTRUCTOR'], dept: 'dept_ai' },
  { id: '33333333-3333-3333-3333-333333333333', code: 'TG1001', email: 'minhquan.tg@lmsplus.edu.vn', name: 'Thầy Phạm Minh Quân', roles: ['TEACHING_ASSISTANT'], dept: 'dept_se' },
  { id: '22222222-2222-2222-2222-222222222222', code: 'HV2601', email: 'minhanh.hs@lmsplus.edu.vn', name: 'Nguyễn Minh Anh', roles: ['STUDENT'], dept: 'dept_se' },
  // Nhân sự mở rộng
  { id: 'gv_ngoc', code: 'GV1003', email: 'baongoc.gv@lmsplus.edu.vn', name: 'Cô Trần Bảo Ngọc', roles: ['HEAD_OF_DEPARTMENT', 'INSTRUCTOR'], dept: 'dept_skill' },
  { id: 'gv_nam', code: 'GV1004', email: 'hoangnam.gv@lmsplus.edu.vn', name: 'Thầy Vũ Hoàng Nam', roles: ['INSTRUCTOR'], dept: 'dept_se' },
  { id: 'usr_qa_exam', code: 'KT1001', email: 'khaothi@lmsplus.edu.vn', name: 'Cô Đặng Hải Yến', roles: ['ACADEMIC_STAFF'], dept: 'org_root' },
  // Học viên Fullstack K26 (HV2602..HV2608)
  { id: 'stu_hv2602', code: 'HV2602', email: 'giabao.hv@lmsplus.edu.vn', name: 'Trần Gia Bảo', roles: ['STUDENT'], dept: 'dept_se' },
  { id: 'stu_hv2603', code: 'HV2603', email: 'ngochan.hv@lmsplus.edu.vn', name: 'Lê Ngọc Hân', roles: ['STUDENT'], dept: 'dept_se' },
  { id: 'stu_hv2604', code: 'HV2604', email: 'anhkhoa.hv@lmsplus.edu.vn', name: 'Phạm Anh Khoa', roles: ['STUDENT'], dept: 'dept_se' },
  { id: 'stu_hv2605', code: 'HV2605', email: 'baongoc.hv@lmsplus.edu.vn', name: 'Vũ Bảo Ngọc', roles: ['STUDENT'], dept: 'dept_se' },
  { id: 'stu_hv2606', code: 'HV2606', email: 'minhkhang.hv@lmsplus.edu.vn', name: 'Đặng Minh Khang', roles: ['STUDENT'], dept: 'dept_se' },
  { id: 'stu_hv2607', code: 'HV2607', email: 'thaovy.hv@lmsplus.edu.vn', name: 'Bùi Thảo Vy', roles: ['STUDENT'], dept: 'dept_se' },
  { id: 'stu_hv2608', code: 'HV2608', email: 'giahuy.hv@lmsplus.edu.vn', name: 'Hoàng Gia Huy', roles: ['STUDENT'], dept: 'dept_se' },
  // Học viên Data & AI K26 (HV2609..HV2614)
  { id: 'stu_hv2609', code: 'HV2609', email: 'khanhlinh.hv@lmsplus.edu.vn', name: 'Ngô Khánh Linh', roles: ['STUDENT'], dept: 'dept_ai' },
  { id: 'stu_hv2610', code: 'HV2610', email: 'ducanh.hv@lmsplus.edu.vn', name: 'Đỗ Đức Anh', roles: ['STUDENT'], dept: 'dept_ai' },
  { id: 'stu_hv2611', code: 'HV2611', email: 'maiphuong.hv@lmsplus.edu.vn', name: 'Trịnh Mai Phương', roles: ['STUDENT'], dept: 'dept_ai' },
  { id: 'stu_hv2612', code: 'HV2612', email: 'quocbao.hv@lmsplus.edu.vn', name: 'Lý Quốc Bảo', roles: ['STUDENT'], dept: 'dept_ai' },
  { id: 'stu_hv2613', code: 'HV2613', email: 'hamy.hv@lmsplus.edu.vn', name: 'Phan Hà My', roles: ['STUDENT'], dept: 'dept_ai' },
  { id: 'stu_hv2614', code: 'HV2614', email: 'tuanminh.hv@lmsplus.edu.vn', name: 'Nguyễn Tuấn Minh', roles: ['STUDENT'], dept: 'dept_ai' },
  // Học viên tự chọn / dự thính Trung tâm Ngoại ngữ & Kỹ năng
  { id: 'stu_hv2615', code: 'HV2615', email: 'thanhlam.hv@lmsplus.edu.vn', name: 'Trần Thanh Lâm', roles: ['STUDENT'], dept: 'dept_skill' },
  { id: 'stu_hv2616', code: 'HV2616', email: 'yennnhi.hv@lmsplus.edu.vn', name: 'Phạm Yến Nhi', roles: ['STUDENT'], dept: 'dept_skill' },
];

const insUser = db.prepare(
  `INSERT INTO users (
     id, code, email, full_name, password_hash, roles_json, department_id,
     assigned_course_ids_json, enrolled_subject_class_ids_json, token_version, is_active
   ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', '[]', 1, 1)`
);
for (const u of USER_ROWS) {
  await insUser.run(u.id, u.code, u.email, u.name, PASS_HASH, JSON.stringify(u.roles), u.dept);
}
for (const [did, hid] of [
  ['org_root', '99999999-9999-9999-9999-999999999999'],
  ['dept_se', '11111111-1111-1111-1111-111111111111'],
  ['dept_ai', 'gv_5002'],
  ['dept_skill', 'gv_ngoc'],
]) {
  await db.prepare('UPDATE departments SET head_user_id = ? WHERE id = ?').run(hid, did);
}

const MEMBERSHIPS = [
  ['dm_root_ad', '99999999-9999-9999-9999-999999999999', 'org_root', 'PRIMARY', 'Giám đốc Điều hành Hệ thống', 'SYS_ADMIN'],
  ['dm_se_ha', '11111111-1111-1111-1111-111111111111', 'dept_se', 'PRIMARY', 'Trưởng khoa Kỹ thuật Phần mềm', 'DEAN'],
  ['dm_se_nam', 'gv_nam', 'dept_se', 'PRIMARY', 'Giảng viên Kiến trúc Backend', 'LECTURER'],
  ['dm_se_quan', '33333333-3333-3333-3333-333333333333', 'dept_se', 'PRIMARY', 'Trợ giảng Thực hành Lab', 'TA'],
  ['dm_ai_khoa', 'gv_5002', 'dept_ai', 'PRIMARY', 'Trưởng khoa Khoa học Dữ liệu & AI', 'DEAN'],
  ['dm_ai_ha_co', '11111111-1111-1111-1111-111111111111', 'dept_ai', 'CONCURRENT', 'Giảng viên Kiêm nhiệm Hệ thống Web', 'CO_LECTURER'],
  ['dm_sk_ngoc', 'gv_ngoc', 'dept_skill', 'PRIMARY', 'Giám đốc Trung tâm Ngoại ngữ & Kỹ năng', 'DIRECTOR'],
  ['dm_st_se', '44444444-4444-4444-4444-444444444444', 'dept_se', 'PRIMARY', 'Trưởng ban Giáo vụ & Đào tạo', 'ACADEMIC_STAFF'],
  ['dm_st_ai', '44444444-4444-4444-4444-444444444444', 'dept_ai', 'CONCURRENT', 'Phụ trách Giáo vụ Khoa Dữ liệu & AI', 'ACADEMIC_STAFF'],
  ['dm_st_sk', '44444444-4444-4444-4444-444444444444', 'dept_skill', 'CONCURRENT', 'Phụ trách Giáo vụ Trung tâm Ngoại ngữ', 'ACADEMIC_STAFF'],
  ['dm_qa_root', 'usr_qa_exam', 'org_root', 'PRIMARY', 'Chuyên viên Khảo thí & Kiểm định Đề', 'EXAM_QA'],
  ['dm_qa_se', 'usr_qa_exam', 'dept_se', 'CONCURRENT', 'Kiểm định đề Khoa CNPM', 'EXAM_QA'],
  ['dm_qa_ai', 'usr_qa_exam', 'dept_ai', 'CONCURRENT', 'Kiểm định đề Khoa DL&AI', 'EXAM_QA'],
];
for (const [id, uid, did, type, title, pcode] of MEMBERSHIPS) {
  await db.prepare(
    `INSERT INTO department_memberships (id, user_id, department_id, membership_type, position_title, position_code, effective_from, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, '2026-09-01', 1, ?, ?)`
  ).run(id, uid, did, type, title, pcode, NOW_ISO, NOW_ISO);
}

const ADMIN = await login('admin@lmsplus.edu.vn');
const STAFF = await login('giaovu@lmsplus.edu.vn');
const GV_HA = await login('thuha.gv@lmsplus.edu.vn');
const GV_KHOA = await login('vankhoa.gv@lmsplus.edu.vn');
const GV_NGOC = await login('baongoc.gv@lmsplus.edu.vn');
const GV_NAM = await login('hoangnam.gv@lmsplus.edu.vn');
const TA_QUAN = await login('minhquan.tg@lmsplus.edu.vn');
const QA_YEN = await login('khaothi@lmsplus.edu.vn');
const STU1 = await login('minhanh.hs@lmsplus.edu.vn');
const STU2 = await login('giabao.hv@lmsplus.edu.vn');
const STU3 = await login('ngochan.hv@lmsplus.edu.vn');
const STU9 = await login('khanhlinh.hv@lmsplus.edu.vn');

// Tạo 1 Custom RBAC Role + bật đủ quyền ma trận khảo thí & gán cho Đặng Hải Yến
const customRoleRes = expectStatus(await api('POST', '/rbac/roles', ADMIN, {
  name: 'Chuyên viên Khảo thí & Kiểm định',
  summary: 'Kiểm định câu hỏi, ma trận đề thi 2 chiều, công bố ngân hàng đề và giám sát chất lượng đánh giá.',
  data_scope_label: 'Khoa CNPM & Khoa Dữ liệu AI',
  base_role_key: 'ACADEMIC_STAFF',
  tone: 'info',
  permissions: [
    'org.departments.view', 'courses.view', 'banks.questions.manage',
    'banks.materials.manage', 'banks.exams.manage', 'banks.workflow.approve',
    'classes.grading.manage',
  ],
}), 201, 'createCustomRole');
const customRoleKey = customRoleRes.role.key;

// Gán thêm custom role cho usr_qa_exam nhưng giữ ACADEMIC_STAFF để mọi luồng duyệt cấp trường chạy trơn tru
await db.prepare('UPDATE users SET roles_json = ? WHERE id = ?').run(
  JSON.stringify(['ACADEMIC_STAFF', customRoleKey]),
  'usr_qa_exam'
);
// Lưu override quyền mẫu cho TEACHING_ASSISTANT để rbac_role_permissions có dữ liệu thật
expectStatus(await api('PUT', '/rbac/roles/TEACHING_ASSISTANT/permissions', ADMIN, {
  permissions: ['courses.view', 'banks.questions.manage', 'classes.attendance.mark', 'classes.grading.manage'],
}), 200, 'saveTaRbacPerms');

// Seed Workflow Configs, Certificate Templates & Virtual Providers
await seedDefaultWorkflowConfigs(db);
await db.prepare(
  `INSERT INTO certificate_templates (id, code, title, issuer_name, description, status) VALUES
   ('cert_std_2026', 'CERT-STD-2026', 'Chứng chỉ Hoàn thành Chương trình Chuẩn', 'Học viện Công nghệ LMSPLUS', 'Chứng nhận hoàn thành đầy đủ môn học bắt buộc, chuyên cần >= 80% và đạt chuẩn đầu ra.', 'ACTIVE'),
   ('cert_hon_2026', 'CERT-HON-2026', 'Chứng nhận Tốt nghiệp Loại Xuất sắc', 'Học viện Công nghệ LMSPLUS', 'Dành cho học viên đạt điểm trung bình >= 8.5 và hoàn thành dự án tốt nghiệp thực tế.', 'ACTIVE'),
   ('cert_pro_2026', 'CERT-ENG-PRO-2026', 'Chứng chỉ Kỹ sư Thực hành Công nghệ Số', 'Học viện Công nghệ LMSPLUS', 'Xác nhận năng lực dự án Fullstack / Data & AI đạt chuẩn doanh nghiệp.', 'ACTIVE')`
).run();

const provIns = db.prepare(
  `INSERT INTO virtual_provider_configs (
     provider, display_name, auth_mode, account_id, client_id, encrypted_credentials_json,
     scopes_json, capabilities_json, connection_status, last_verified_at, status_message, updated_by, updated_at
   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'system', ?) ON CONFLICT DO NOTHING`
);
await provIns.run(
  'ZOOM', 'Zoom Meetings (REST API v2 & Webhooks)', 'SERVER_TO_SERVER_OAUTH',
  'lmsplus_zoom_acct_2026', 'zoom_s2s_client_lmsplus',
  encryptJsonCredentials({ client_secret: 'zoom_s2s_secret_lmsplus_prod_key', webhook_secret_token: 'lmsplus-zoom-webhook-secret-2026', default_host_email: 'thuha.gv@lmsplus.edu.vn' }),
  JSON.stringify(['meeting:write:meeting:admin', 'meeting:read:meeting:admin', 'meeting:read:list_past_participants:admin', 'report:read:meeting:admin']),
  JSON.stringify({ create_meeting: true, update_meeting: true, delete_meeting: true, live_webhooks: true, past_meeting_report: true, auto_attendance: true }),
  'SANDBOX_READY', NOW_ISO, 'Đã cấu hình Server-to-Server OAuth & Webhook HMAC-SHA256.', NOW_ISO
);
await provIns.run(
  'GOOGLE_MEET', 'Google Meet (Google Workspace Meet REST API v2)', 'GOOGLE_WORKSPACE_OAUTH2',
  'lmsplus.edu.vn', 'lmsplus-gmeet.apps.googleusercontent.com',
  encryptJsonCredentials({ client_secret: 'gmeet_workspace_secret_2026', webhook_secret_token: 'lmsplus_gmeet_pubsub_token_2026', workspace_domain: 'lmsplus.edu.vn' }),
  JSON.stringify(['https://www.googleapis.com/auth/meetings.space.created', 'https://www.googleapis.com/auth/meetings.conference.media.readonly']),
  JSON.stringify({ create_meeting: true, conference_records: true, participant_sessions: true, auto_attendance: true }),
  'SANDBOX_READY', NOW_ISO, 'Sẵn sàng đồng bộ ConferenceRecords & ParticipantSessions trên Workspace.', NOW_ISO
);
await provIns.run(
  'EXTERNAL', 'Link phòng học bên ngoài (Thủ công)', 'MANUAL_LINK', '', '',
  encryptJsonCredentials({}), '[]',
  JSON.stringify({ create_meeting: false, live_webhooks: false, auto_attendance: false }),
  'MANUAL_ONLY', NOW_ISO, 'Dùng cho link bên thứ ba không cần đồng bộ tự động.', NOW_ISO
);
await provIns.run(
  'MICROSOFT_TEAMS',
  'Microsoft Teams (Microsoft Graph OnlineMeetings API v1.0)',
  'MICROSOFT_ENTRA_OAUTH2',
  'lmsplus-tenant-2026',
  'ms_teams_client_lmsplus_2026',
  encryptJsonCredentials({
    client_secret: 'teams_entra_secret_lmsplus_2026',
    webhook_secret_token: 'lmsplus-teams-webhook-secret-2026',
    organizer_user_id: 'thuha.gv@lmsplus.edu.vn',
  }),
  JSON.stringify(['OnlineMeetings.ReadWrite.All', 'OnlineMeetingArtifact.Read.All', 'CallRecords.Read.All']),
  JSON.stringify({ create_meeting: true, update_meeting: true, delete_meeting: true, live_webhooks: true, past_meeting_report: true, attendance_reports: true, auto_attendance: true }),
  'SANDBOX_READY', NOW_ISO,
  'Hỗ trợ tạo phòng họp Microsoft Teams, nhận Webhook vào/ra & tự động điểm danh.', NOW_ISO
);

// ============================================================================
// 2. MÔN HỌC, CÂY 3 CẤP, CLO, TIÊN QUYẾT, WIKI, CHUYỂN QUYỀN & PHIÊN BẢN
// ============================================================================
console.log('[2/8] Tạo 5 Môn học thật, Bài giảng đa phương tiện (KaTeX/Code/Video), Wiki & Ban hành v1->v2...');

// Chuẩn hóa tạo 1 môn học + cây nội dung + CLO + thông số đào tạo
async function createAndPublishCourse({
  actor,
  code,
  title,
  subject,
  department_id,
  instructor_id,
  author_instructor_ids,
  description,
  objectives,
  target_audience,
  thumbnail_url,
  trainingProfile,
  assessmentComponents,
  clos,
  topics,
  wikiTitle,
  wikiBody,
  publish = true,
  versionLabel = 'v1.0',
}) {
  const crs = expectStatus(await api('POST', '/courses', actor, {
    code,
    title,
    subject,
    department_id,
    instructor_id,
    author_instructor_ids,
    description,
    objectives,
    target_audience,
    thumbnail_url,
  }), 201, `course:${code}`);

  const createdClos = {};
  for (const cl of clos) {
    const c = expectStatus(await api('POST', `/courses/${crs.id}/clos`, actor, cl), 201, `clo:${code}:${cl.code}`);
    createdClos[cl.code] = c;
  }

  expectStatus(await api('PUT', `/courses/${crs.id}/training-profile`, actor, {
    ...trainingProfile,
    fork_new_version: false,
  }), 200, `profile:${code}`);

  if (assessmentComponents?.length) {
    expectStatus(await api('PUT', `/courses/${crs.id}/assessment-components`, actor, {
      items: assessmentComponents.map((c) => ({
        code: c.component_code || c.code,
        title: c.title,
        weight_pct: c.weight_pct,
        source_type: c.source_type || 'MANUAL',
        is_mandatory: c.is_mandatory ?? true,
      })),
    }), 200, `assess:${code}`);
  }

  const treeIds = { topics: {}, chapters: {}, lessons: [] };
  for (let ti = 0; ti < topics.length; ti++) {
    const tpDef = topics[ti];
    const tp = expectStatus(await api('POST', `/courses/${crs.id}/topics`, actor, {
      code: tpDef.code,
      title: tpDef.title,
      description: tpDef.description || '',
    }), 201, `topic:${code}:${tpDef.code}`);
    treeIds.topics[tpDef.code] = tp;

    for (let ci = 0; ci < tpDef.chapters.length; ci++) {
      const chDef = tpDef.chapters[ci];
      const ch = expectStatus(await api('POST', `/courses/${crs.id}/chapters`, actor, {
        topic_id: tp.id,
        code: chDef.code,
        title: chDef.title,
      }), 201, `chap:${code}:${chDef.code}`);
      treeIds.chapters[chDef.code] = ch;

      for (const lsDef of chDef.lessons) {
        const ls = expectStatus(await api('POST', `/chapters/${ch.id}/lessons`, actor, {
          code: lsDef.code,
          title: lsDef.title,
          duration_minutes: lsDef.duration_minutes || 45,
          completion_rule: lsDef.completion_rule || 'MANUAL',
          min_video_watch_pct: lsDef.min_video_watch_pct ?? 80,
          require_video_quizzes: lsDef.require_video_quizzes ?? true,
        }), 201, `lesson:${code}:${lsDef.code}`);

        const lsDetail = expectStatus(await api('GET', `/lessons/${ls.id}`, actor), 200, `getLesson:${ls.id}`);
        const baseRev = lsDetail.lesson?.working_draft_revision ?? lsDetail.working_draft_revision ?? 1;
        expectStatus(await api('PUT', `/lessons/${ls.id}/content`, actor, {
          base_revision: baseRev,
          blocks: lsDef.blocks,
        }), 200, `blocks:${code}:${lsDef.code}`);

        if (lsDef.videoMarkers?.length) {
          const mkRes = expectStatus(await api('PUT', `/lessons/${ls.id}/video-markers`, actor, {
            markers: lsDef.videoMarkers,
          }), 200, `markers:${code}:${lsDef.code}`);
          ls.savedMarkerId = mkRes.items?.[0]?.id || 'vm_w1_1';
        }
        expectStatus(await api('POST', `/lessons/${ls.id}/publish`, actor, {
          change_note: 'Xuất bản bài giảng chuẩn năm học 2026',
        }), 200, `pubLesson:${code}:${lsDef.code}`);

        treeIds.lessons.push({ ...ls, code: lsDef.code, title: lsDef.title, topicId: tp.id, chapterId: ch.id });
      }
    }
  }

  // Tài liệu đính kèm cấp môn học (PDF thật + Link chuẩn)
  const pdfRes = expectStatus(await api('POST', `/courses/${crs.id}/resources`, actor, {
    title: `Tài liệu hướng dẫn thực hành ${code} (PDF)`,
    resource_type: 'FILE',
    file_name: `${code.toLowerCase()}-handbook.pdf`,
    data_base64: makeMinimalPdfBase64(`${code} Practice Guide`),
    lesson_id: treeIds.lessons[0]?.id,
  }), 201, `pdfRes:${code}`);

  expectStatus(await api('POST', `/courses/${crs.id}/resources`, actor, {
    title: `Tài liệu tham khảo chính thức ${code}`,
    resource_type: 'LINK',
    url: `https://docs.lmsplus.edu.vn/courses/${code.toLowerCase()}`,
    lesson_id: treeIds.lessons[0]?.id,
  }), 201, `linkRes:${code}`);

  // Gắn Wiki môn học
  if (wikiTitle) {
    expectStatus(await api('POST', `/courses/${crs.id}/wiki`, actor, {
      title: wikiTitle,
      slug: `${code.toLowerCase()}-handbook`,
      content_markdown: wikiBody,
      tags: [subject, code],
    }), 201, `wiki:${code}`);
  }

  // Tạo kế hoạch chia buổi mặc định
  expectStatus(await api('POST', `/courses/${crs.id}/session-plan/auto-generate`, actor, {}), 200, `sessPlan:${code}`);

  let publishedVersion = null;
  if (publish) {
    expectStatus(await api('POST', `/courses/${crs.id}/lifecycle`, actor, { action: 'SUBMIT_REVIEW', note: `Trình duyệt đề cương ${code}` }), 200, `submitCrs:${code}`);
    publishedVersion = expectStatus(await api('POST', `/courses/${crs.id}/lifecycle`, ADMIN, {
      action: 'APPROVE_PUBLISH',
      version_label: versionLabel,
      changelog_note: `Ban hành chính thức môn học ${code} (${versionLabel}).`,
    }), 200, `pubCrs:${code}`);
  }

  return { course: crs, clos: createdClos, tree: treeIds, pdfResource: pdfRes, publishedVersion };
}

// 2.1 WEB201 — React & TypeScript (Có v1.0 & v2.0)
const web201 = await createAndPublishCourse({
  actor: GV_HA,
  code: 'WEB201',
  title: 'Phát triển Web Frontend với React & TypeScript',
  subject: 'Kỹ thuật Phần mềm',
  department_id: 'dept_se',
  instructor_id: '11111111-1111-1111-1111-111111111111',
  author_instructor_ids: ['11111111-1111-1111-1111-111111111111', 'gv_nam'],
  description: 'Thiết kế giao diện Web hiện đại chuẩn component với React 18, TypeScript nghiêm ngặt, quản lý state và tối ưu hiệu năng Core Web Vitals.',
  objectives: 'Xây dựng ứng dụng SPA chuẩn production, kiểm soát kiểu dữ liệu TypeScript và kết nối REST API an toàn.',
  target_audience: 'Học viên ngành Công nghệ Phần mềm & Lập trình viên Frontend.',
  thumbnail_url: makeSvgCoverDataUrl('#0F4C81', '#1E88E5', 'WEB201', 'React & TypeScript'),
  trainingProfile: {
    reference_tuition_fee: 4200000,
    theory_periods: 16,
    practice_periods: 20,
    self_study_periods: 10,
    minutes_per_period: 45,
    required_room_types: ['COMPUTER_LAB', 'THEORY_ROOM'],
    grading_scale: 10,
    pass_score: 5,
    exam_conditions: { min_attendance_pct: 80, require_all_mandatory_assignments: true },
  },
  assessmentComponents: [
    { component_code: 'CC', title: 'Chuyên cần & Thảo luận trên lớp', weight_pct: 10, is_mandatory: true },
    { component_code: 'BT', title: 'Bài tập Thực hành & Mini Project', weight_pct: 40, is_mandatory: true },
    { component_code: 'THI', title: 'Kiểm tra Tổng kết Thực hành & Lý thuyết', weight_pct: 50, is_mandatory: true },
  ],
  clos: [
    { code: 'CLO1', title: 'Kiến trúc Component & Hooks', description: 'Phân rã giao diện theo Component, nắm vững vòng đời render và React Hooks.', bloom_level: 'UNDERSTAND' },
    { code: 'CLO2', title: 'TypeScript & Tích hợp API', description: 'Định kiểu Props/State/Response chặt chẽ bằng TypeScript và xử lý bất đồng bộ an toàn.', bloom_level: 'APPLY' },
    { code: 'CLO3', title: 'Tối ưu Hiệu năng & Testing', description: 'Đo lường re-render, tối ưu bundle và hoàn thiện luồng kiểm thử nghiệp vụ.', bloom_level: 'ANALYZE' },
  ],
  topics: [
    {
      code: 'CD1',
      title: 'Chủ đề 1: Nền tảng React & TypeScript',
      chapters: [
        {
          code: 'C1',
          title: 'Chương 1: JSX, Component & Virtual DOM',
          lessons: [
            {
              code: 'B1',
              title: 'Bài 1: Tư duy Component & Thuật toán Reconciliation',
              duration_minutes: 45,
              completion_rule: 'VIDEO_AND_QUIZ',
              min_video_watch_pct: 80,
              blocks: [
                { id: 'w1_h1', block_type: 'heading', sort_order: 10, content: { level: 2, text: '1. Kiến trúc Component một chiều & Virtual DOM' } },
                { id: 'w1_p1', block_type: 'paragraph', sort_order: 20, content: { text: 'React mô hình hóa giao diện dưới dạng cây các hàm thuần (Functional Components). Khi State thay đổi, React so sánh cây Virtual DOM cũ và mới theo thuật toán Diffing độ phức tạp tuyến tính trước khi cập nhật DOM thật.' } },
                { id: 'w1_m1', block_type: 'math', sort_order: 25, content: { latex: 'T_{\\text{reconcile}}(n) = \\mathcal{O}(n)', display: true } },
                { id: 'w1_c1', block_type: 'code', sort_order: 30, content: { language: 'tsx', code: "interface CourseCardProps {\n  code: string;\n  title: string;\n  credits: number;\n}\n\nexport const CourseCard = ({ code, title, credits }: CourseCardProps) => (\n  <article className=\"card\">\n    <span>{code}</span>\n    <h3>{title}</h3>\n    <small>{credits} tín chỉ</small>\n  </article>\n);" } },
                { id: 'w1_v1', block_type: 'video', sort_order: 40, content: { source_type: 'YOUTUBE', video_id: 'TNhaISOUy6Q', title: 'Video: React Hooks & Virtual DOM trong 10 phút', duration_seconds: 120, allow_seeking_ahead: false } },
                { id: 'w1_q1', block_type: 'inline_mcq', sort_order: 50, content: { question: 'Thuật toán Reconciliation của React giả định độ phức tạp bao nhiêu để đảm bảo hiệu năng?', options: [{ id: 'a', text: 'O(n) dựa trên heuristic cùng cấp và thuộc tính key', is_correct: true }, { id: 'b', text: 'O(n^3) so sánh toàn phần mọi nút cây', is_correct: false }] } },
              ],
              videoMarkers: [
                {
                  id: 'vm_w1_1',
                  block_id: 'w1_v1',
                  timestamp_sec: 35,
                  behavior: 'PAUSE_AND_ASK',
                  question: {
                    question_type: 'SINGLE_CHOICE',
                    prompt: 'Khi render danh sách bằng .map(), thuộc tính bắt buộc giúp React theo dõi đúng phần tử là gì?',
                    options: [
                      { id: 'a', text: 'key duy nhất và ổn định theo ID', is_correct: true },
                      { id: 'b', text: 'className hoặc style', is_correct: false },
                    ],
                    points: 2,
                  },
                },
              ],
            },
            {
              code: 'B2',
              title: 'Bài 2: Quản lý State với useState, useReducer & useEffect',
              duration_minutes: 45,
              completion_rule: 'VIDEO_AND_QUIZ',
              min_video_watch_pct: 75,
              require_video_quizzes: false,
              blocks: [
                { id: 'w2_h1', block_type: 'heading', sort_order: 10, content: { level: 2, text: 'Tránh vòng lặp vô hạn trong useEffect' } },
                { id: 'w2_cal', block_type: 'callout', sort_order: 20, content: { variant: 'warning', title: 'Lưu ý Clean-up Effect', text: 'Luôn trả về hàm dọn dẹp (AbortController hoặc clearInterval) khi gọi API hoặc đăng ký event listener.' } },
                { id: 'w2_v1', block_type: 'video', sort_order: 30, content: { source_type: 'YOUTUBE', video_id: '0ZJgIjIuY7U', title: 'Hiểu đúng useEffect & Dependency Array', duration_seconds: 150, allow_seeking_ahead: true } },
              ],
            },
          ],
        },
        {
          code: 'C2',
          title: 'Chương 2: TypeScript Chuyên sâu cho Frontend',
          lessons: [
            {
              code: 'B3',
              title: 'Bài 3: Generic Types, Union Types & API Contract',
              duration_minutes: 50,
              blocks: [
                { id: 'w3_h1', block_type: 'heading', sort_order: 10, content: { level: 2, text: 'Định kiểu phản hồi API bằng Generics' } },
                { id: 'w3_c1', block_type: 'code', sort_order: 20, content: { language: 'typescript', code: "export interface PagedResponse<T> {\n  items: T[];\n  total: number;\n  page: number;\n}" } },
              ],
            },
          ],
        },
      ],
    },
    {
      code: 'CD2',
      title: 'Chủ đề 2: Kết nối API, Biểu mẫu & Hiệu năng UI',
      chapters: [
        {
          code: 'C3',
          title: 'Chương 3: Tối ưu Rendering & Kiểm thử',
          lessons: [
            {
              code: 'B4',
              title: 'Bài 4: Memoization, Code Splitting & Audit Giao diện',
              duration_minutes: 45,
              blocks: [
                { id: 'w4_p1', block_type: 'paragraph', sort_order: 10, content: { text: 'Sử dụng React.lazy kết hợp manualChunks để tách bundle hiệu quả, giữ thời gian phản hồi tương tác (INP) dưới 200ms.' } },
              ],
            },
          ],
        },
      ],
    },
  ],
  wikiTitle: 'Cẩm nang Chuẩn Code React & TypeScript LMSPLUS',
  wikiBody: '# Quy chuẩn React/TSX\n\n1. Không dùng `any` khi đã biết schema API.\n2. Đặt token màu từ `var(--bg-surface)` và `var(--text-primary)`.\n3. Độ phức tạp Reconciliation chuẩn là $O(n)$.',
  publish: true,
  versionLabel: 'v1.0',
});

// 2.2 BE202 — Node.js & PostgreSQL (tiên quyết WEB201)
const be202 = await createAndPublishCourse({
  actor: GV_NAM,
  code: 'BE202',
  title: 'Kiến trúc Backend Node.js & PostgreSQL 18',
  subject: 'Kỹ thuật Phần mềm',
  department_id: 'dept_se',
  instructor_id: 'gv_nam',
  description: 'Xây dựng REST API bất đồng bộ bằng Node.js, xác thực JWT/RBAC chuẩn bảo mật, tối ưu truy vấn PostgreSQL và Migration an toàn.',
  objectives: 'Thiết kế được CSDL quan hệ chuẩn 3NF, bảo mật endpoint và kiểm soát transaction không rò rỉ dữ liệu.',
  target_audience: 'Học viên lộ trình Fullstack Web Developer.',
  thumbnail_url: makeSvgCoverDataUrl('#14532D', '#16A34A', 'BE202', 'Node.js & PostgreSQL'),
  trainingProfile: {
    reference_tuition_fee: 4500000,
    theory_periods: 16,
    practice_periods: 20,
    self_study_periods: 10,
    minutes_per_period: 45,
    required_room_types: ['COMPUTER_LAB'],
    grading_scale: 10,
    pass_score: 5,
  },
  assessmentComponents: [
    { component_code: 'CC', title: 'Chuyên cần', weight_pct: 10, is_mandatory: true },
    { component_code: 'LAB', title: 'Đồ án API & Schema Migration', weight_pct: 40, is_mandatory: true },
    { component_code: 'FINAL', title: 'Kiểm tra Cuối học phần', weight_pct: 50, is_mandatory: true },
  ],
  clos: [
    { code: 'CLO1', title: 'Thiết kế Schema & PostgreSQL Index', description: 'Viết migration UP/DOWN an toàn, đánh composite index và phân tích EXPLAIN ANALYZE.', bloom_level: 'APPLY' },
    { code: 'CLO2', title: 'Bảo mật JWT, RBAC & Data Scope', description: 'Triển khai phân quyền theo vai trò và cô lập phạm vi dữ liệu từng đơn vị.', bloom_level: 'ANALYZE' },
    { code: 'CLO3', title: 'Transaction, Cache & Hiệu năng', description: 'Áp dụng giao dịch nguyên tử (ACID) và chiến lược vô hiệu hóa cache chính xác.', bloom_level: 'EVALUATE' },
  ],
  topics: [
    {
      code: 'CD1',
      title: 'Chủ đề 1: Cơ sở dữ liệu PostgreSQL & ACID',
      chapters: [
        {
          code: 'C1',
          title: 'Chương 1: Transaction & Composite Index',
          lessons: [
            {
              code: 'B1',
              title: 'Bài 1: Nguyên lý ACID & Truy vấn tham số hóa chống SQL Injection',
              duration_minutes: 45,
              blocks: [
                { id: 'b1_h1', block_type: 'heading', sort_order: 10, content: { level: 2, text: 'Tham số hóa câu lệnh SQL' } },
                { id: 'b1_c1', block_type: 'code', sort_order: 20, content: { language: 'sql', code: 'SELECT id, code, full_name FROM users WHERE department_id = $1 AND is_active = 1;' } },
                { id: 'b1_m1', block_type: 'math', sort_order: 30, content: { latex: 'T_{\\text{B-Tree Lookup}} = \\mathcal{O}(\\log_B N)', display: true } },
              ],
            },
          ],
        },
      ],
    },
  ],
  wikiTitle: 'Tài liệu Chuẩn SQL & Bảo mật API Node.js',
  wikiBody: '# Bảo mật API\n\nMọi truy vấn PostgreSQL đều dùng parameterized placeholder `$1, $2` và phân quyền tại tầng service.',
  publish: false,
});
expectStatus(await api('PUT', `/courses/${be202.course.id}/prerequisites`, GV_NAM, {
  prerequisite_course_ids: [web201.course.id],
  note: 'Học viên cần hoàn thành WEB201 để nắm vững kiến thức Web & API trước khi học BE202.',
}), 200, 'be202Prereq');
expectStatus(await api('POST', `/courses/${be202.course.id}/lifecycle`, GV_NAM, { action: 'SUBMIT_REVIEW' }), 200, 'subBe202');
be202.publishedVersion = expectStatus(await api('POST', `/courses/${be202.course.id}/lifecycle`, ADMIN, {
  action: 'APPROVE_PUBLISH', version_label: 'v1.0', changelog_note: 'Ban hành BE202 bản chuẩn v1.0.',
}), 200, 'pubBe202');

// 2.3 PY101 — Python & Data Analysis (Khởi tạo ở dept_se rồi Chuyển quyền sở hữu sang dept_ai để có course_ownership_transfers thật!)
const py101 = await createAndPublishCourse({
  actor: GV_HA,
  code: 'PY101',
  title: 'Lập trình Python & Phân tích Dữ liệu Ứng dụng',
  subject: 'Khoa học Dữ liệu',
  department_id: 'dept_se',
  instructor_id: '11111111-1111-1111-1111-111111111111',
  description: 'Xử lý dữ liệu bảng với Python, Pandas, chuẩn hóa thống kê mô tả và trực quan hóa báo cáo điều hành.',
  objectives: 'Thành thạo cấu trúc dữ liệu Python, làm sạch bộ dữ liệu thực tế và xây dựng dashboard phân tích.',
  target_audience: 'Học viên chuyên ngành Dữ liệu, AI và Chuyên viên Phân tích Kinh doanh.',
  thumbnail_url: makeSvgCoverDataUrl('#7C2D12', '#EA580C', 'PY101', 'Python & Data Analytics'),
  trainingProfile: {
    reference_tuition_fee: 3600000,
    theory_periods: 12,
    practice_periods: 18,
    self_study_periods: 8,
    minutes_per_period: 45,
    required_room_types: ['COMPUTER_LAB'],
    grading_scale: 10,
    pass_score: 5,
  },
  assessmentComponents: [
    { component_code: 'CC', title: 'Chuyên cần', weight_pct: 10, is_mandatory: true },
    { component_code: 'TH', title: 'Bài tập Phân tích Dữ liệu', weight_pct: 40, is_mandatory: true },
    { component_code: 'THI', title: 'Bài thi Tổng hợp', weight_pct: 50, is_mandatory: true },
  ],
  clos: [
    { code: 'CLO1', title: 'Cấu trúc dữ liệu Python chuẩn hóa', description: 'Sử dụng List/Dict/Comprehension và xử lý ngoại lệ rõ ràng.', bloom_level: 'APPLY' },
    { code: 'CLO2', title: 'Làm sạch & Thống kê với Pandas', description: 'Đọc CSV/Excel, xử lý giá trị thiếu và tổng hợp Pivot Table.', bloom_level: 'ANALYZE' },
  ],
  topics: [
    {
      code: 'CD1',
      title: 'Chủ đề 1: Python Cốt lõi & Thư viện Pandas',
      chapters: [
        {
          code: 'C1',
          title: 'Chương 1: Cấu trúc dữ liệu & Hàm thống kê',
          lessons: [
            {
              code: 'B1',
              title: 'Bài 1: Vector hóa dữ liệu với Pandas DataFrame',
              duration_minutes: 45,
              blocks: [
                { id: 'p1_c1', block_type: 'code', sort_order: 10, content: { language: 'python', code: "import pandas as pd\ndf = pd.read_csv('doanh_thu.csv')\nsummary = df.groupby('khoa')['hoc_phi'].agg(['count', 'mean', 'sum'])" } },
                { id: 'p1_m1', block_type: 'math', sort_order: 20, content: { latex: '\\sigma = \\sqrt{\\frac{1}{N} \\sum_{i=1}^{N} (x_i - \\mu)^2}', display: true } },
              ],
            },
          ],
        },
      ],
    },
  ],
  wikiTitle: 'Từ điển Hàm Pandas hay dùng',
  wikiBody: '# Pandas Cheat Sheet\n\n- `df.groupby(...).agg(...)`\n- Tính độ lệch chuẩn mẫu $\\sigma$ nhanh bằng `.std()`.',
  publish: false,
});
// Thực hiện luồng chuyển chủ quản môn PY101 từ Khoa CNPM -> Khoa Dữ liệu & AI (giữ CNPM làm khoa đồng giảng)
expectStatus(await api('POST', `/courses/${py101.course.id}/ownership-transfer`, ADMIN, {
  to_department_id: 'dept_ai',
  keep_previous_as_co_teaching: true,
  reason: 'Chuyển giao môn PY101 về đúng Khoa Khoa học Dữ liệu & AI quản lý chuyên môn chính.',
}), 201, 'transferPy101');
expectStatus(await api('PATCH', `/courses/${py101.course.id}`, ADMIN, {
  instructor_id: 'gv_5002',
}), 200, 'setPy101Instructor');
expectStatus(await api('POST', `/courses/${py101.course.id}/lifecycle`, GV_KHOA, { action: 'SUBMIT_REVIEW' }), 200, 'subPy101');
py101.publishedVersion = expectStatus(await api('POST', `/courses/${py101.course.id}/lifecycle`, ADMIN, {
  action: 'APPROVE_PUBLISH', version_label: 'v1.0', changelog_note: 'Ban hành PY101 thuộc Khoa Dữ liệu & AI.',
}), 200, 'pubPy101');

// 2.4 ENG301 — Tiếng Anh CNTT (REQUEST_APPROVAL cho phép xin đăng ký học tự chọn)
const eng301 = await createAndPublishCourse({
  actor: GV_NGOC,
  code: 'ENG301',
  title: 'Tiếng Anh Công nghệ Thông tin & Giao tiếp Kỹ thuật',
  subject: 'Ngoại ngữ Chuyên ngành',
  department_id: 'dept_skill',
  instructor_id: 'gv_ngoc',
  description: 'Đọc hiểu tài liệu kỹ thuật, viết mô tả Pull Request và thuyết trình giải pháp phần mềm bằng tiếng Anh.',
  objectives: 'Giao tiếp trôi chảy trong cuộc họp Daily Standup và trình bày tài liệu đặc tả kỹ thuật.',
  target_audience: 'Học viên các lớp Kỹ sư Phần mềm và Khoa học Dữ liệu.',
  thumbnail_url: makeSvgCoverDataUrl('#4C1D95', '#7C3AED', 'ENG301', 'Technical English'),
  trainingProfile: {
    reference_tuition_fee: 2200000,
    theory_periods: 12,
    practice_periods: 8,
    self_study_periods: 6,
    minutes_per_period: 45,
    required_room_types: ['THEORY_ROOM'],
    grading_scale: 10,
    pass_score: 5,
  },
  assessmentComponents: [
    { component_code: 'SPEAK', title: 'Thực hành Giao tiếp & Thuyết trình', weight_pct: 50, is_mandatory: true },
    { component_code: 'DOC', title: 'Đọc hiểu Tài liệu Kỹ thuật', weight_pct: 50, is_mandatory: true },
  ],
  clos: [
    { code: 'CLO1', title: 'Đọc hiểu đặc tả RFC & Tài liệu API', description: 'Tóm tắt chính xác yêu cầu kỹ thuật từ tài liệu tiếng Anh gốc.', bloom_level: 'UNDERSTAND' },
    { code: 'CLO2', title: 'Trình bày giải pháp trong Scrum Team', description: 'Thuyết trình tiến độ, vấn đề nghẽn và phản biện lịch sự bằng tiếng Anh.', bloom_level: 'APPLY' },
  ],
  topics: [
    {
      code: 'CD1',
      title: 'Chủ đề 1: Agile Communication & Technical Writing',
      chapters: [
        {
          code: 'C1',
          title: 'Chương 1: Daily Standup & Code Review Vocabulary',
          lessons: [
            {
              code: 'B1',
              title: 'Bài 1: Thuật ngữ Kỹ thuật trong Review Code & Architecture',
              duration_minutes: 45,
              blocks: [
                { id: 'e1_p1', block_type: 'paragraph', sort_order: 10, content: { text: 'Sử dụng cấu trúc phản hồi mang tính xây dựng: "Consider extracting this helper to avoid duplicate logic" hoặc "What happens when the payload is null?"' } },
              ],
            },
          ],
        },
      ],
    },
  ],
  publish: true,
  versionLabel: 'v1.0',
});
expectStatus(await eapi('PATCH', `/courses/${eng301.course.id}/enrollment-policy`, ADMIN, { enrollment_policy: 'REQUEST_APPROVAL' }), 200, 'policyEng301');

// 2.5 GENAI102 — AI Tạo sinh (SELF_ENROLL, học trực tuyến)
const genai102 = await createAndPublishCourse({
  actor: GV_KHOA,
  code: 'GENAI102',
  title: 'Ứng dụng AI Tạo sinh & Prompt Engineering',
  subject: 'Trí tuệ Nhân tạo',
  department_id: 'dept_ai',
  instructor_id: 'gv_5002',
  description: 'Thiết kế hệ thống Prompt có cấu trúc, kỹ thuật RAG cơ bản và đánh giá độ tin cậy đầu ra mô hình ngôn ngữ lớn.',
  objectives: 'Ứng dụng LLM an toàn vào quy trình phân tích dữ liệu, sinh tài liệu và tự động hóa tác vụ.',
  target_audience: 'Toàn thể học viên và nhân sự kỹ thuật.',
  thumbnail_url: makeSvgCoverDataUrl('#0E7490', '#06B6D4', 'GENAI102', 'Generative AI & Prompts'),
  trainingProfile: {
    reference_tuition_fee: 1800000,
    theory_periods: 8,
    practice_periods: 7,
    self_study_periods: 5,
    minutes_per_period: 45,
    required_room_types: ['ONLINE', 'THEORY_ROOM'],
    grading_scale: 10,
    pass_score: 5,
  },
  assessmentComponents: [
    { component_code: 'BT', title: 'Thực hành Thiết kế Prompt & RAG', weight_pct: 50, is_mandatory: true },
    { component_code: 'THI', title: 'Đánh giá Cuối khóa', weight_pct: 50, is_mandatory: true },
  ],
  clos: [
    { code: 'CLO1', title: 'Kỹ thuật Prompting & RAG', description: 'Viết prompt có ràng buộc schema JSON và kết hợp ngữ cảnh tài liệu nội bộ.', bloom_level: 'APPLY' },
    { code: 'CLO2', title: 'Đánh giá Hallucination & An toàn AI', description: 'Kiểm định độ chính xác và phòng ngừa rò rỉ dữ liệu nhạy cảm.', bloom_level: 'EVALUATE' },
  ],
  topics: [
    {
      code: 'CD1',
      title: 'Chủ đề 1: Kỹ thuật Prompt & Ngữ cảnh Dữ liệu',
      chapters: [
        {
          code: 'C1',
          title: 'Chương 1: Zero-shot, Few-shot & Chain-of-Thought',
          lessons: [
            {
              code: 'B1',
              title: 'Bài 1: Nguyên lý Embedding & Cosine Similarity trong RAG',
              duration_minutes: 45,
              blocks: [
                { id: 'g1_m1', block_type: 'math', sort_order: 10, content: { latex: '\\text{similarity}(A, B) = \\frac{A \\cdot B}{\\|A\\| \\|B\\|}', display: true } },
              ],
            },
          ],
        },
      ],
    },
  ],
  publish: true,
  versionLabel: 'v1.0',
});
expectStatus(await eapi('PATCH', `/courses/${genai102.course.id}/enrollment-policy`, ADMIN, { enrollment_policy: 'SELF_ENROLL' }), 200, 'policyGenAi');

// 3 Từ điển Wiki dùng chung
for (const [id, name, aliases, ctxName, defText, exText] of [
  ['wk_reconcile', 'Reconciliation (Virtual DOM)', ['Diffing', 'VDOM'], 'WEB201 · React Core', 'Cơ chế so sánh hai cây giao diện ảo để tìm tập biến đổi DOM thật nhỏ nhất.', 'Độ phức tạp O(n)'],
  ['wk_acid', 'ACID Transaction', ['Atomicity', 'Isolation'], 'BE202 · PostgreSQL', '4 tính chất bảo toàn toàn vẹn giao dịch CSDL: Nguyên tử, Nhất quán, Cô lập, Bền vững.', 'BEGIN ... COMMIT / ROLLBACK'],
  ['wk_cosine', 'Cosine Similarity', ['Độ tương đồng Cosin'], 'GENAI102 · RAG Vector Search', 'Đo góc giữa hai vector nhúng văn bản trong không gian nhiều chiều để truy hồi ngữ cảnh gần nhất.', '\\cos(\\theta) = \\frac{A \\cdot B}{\\|A\\|\\|B\\|}'],
]) {
  await db.prepare(
    `INSERT INTO wiki_terms (id, canonical_name, aliases_json, subject_context, short_definition, formula_or_example, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, name, JSON.stringify(aliases), ctxName, defText, exText, NOW_ISO);
}

// ============================================================================
// 3. NGÂN HÀNG HỌC LIỆU & KHẢO THÍ (8 DẠNG CÂU HỎI + QUY TRÌNH DUYỆT + MA TRẬN + MÃ ĐỀ)
// ============================================================================
console.log('[3/8] Khởi tạo Ngân hàng 8 dạng câu hỏi, Media HMAC, Workflow 4 bước, Ma trận 2D & Bộ đề hoán vị...');

async function approveAsset(assetId, submitter, lvl1Approver, lvl2Approver) {
  expectStatus(await api('POST', `/assets/${assetId}/workflow`, submitter, { action: 'SUBMIT_REVIEW', comment: 'Gửi kiểm định chuyên môn' }), 200, `wfSubmit:${assetId}`);
  const s1 = expectStatus(await api('POST', `/assets/${assetId}/workflow`, lvl1Approver, { action: 'APPROVE_STEP', comment: 'Đạt chuẩn chuyên môn & CLO' }), 200, `wfL1:${assetId}`);
  let st = s1.workflow_status;
  if (st === 'REVIEW') {
    const s2 = expectStatus(await api('POST', `/assets/${assetId}/workflow`, lvl2Approver, { action: 'APPROVE_STEP', comment: 'Đạt chuẩn Khảo thí cấp trường' }), 200, `wfL2:${assetId}`);
    st = s2.workflow_status;
  }
  if (st === 'APPROVED') {
    const pub = expectStatus(await api('POST', `/assets/${assetId}/workflow`, lvl2Approver, { action: 'PUBLISH_OFFICIAL', comment: 'Công bố Chính thức vào Kho' }), 200, `wfPub:${assetId}`);
    st = pub.workflow_status;
  }
  return st;
}

const imgUpload = expectStatus(await api('POST', '/banks/question-media', GV_HA, {
  course_id: web201.course.id,
  file_name: 'react-lifecycle-diagram.png',
  data_base64: makePngBase64(),
}), 201, 'qMediaImg');

const audioUpload = expectStatus(await api('POST', '/banks/question-media', GV_NGOC, {
  course_id: eng301.course.id,
  file_name: 'standup-dialogue-eng301.mp3',
  data_base64: makeMp3Base64(),
}), 201, 'qMediaAudio');

const webTp1 = web201.tree.topics.CD1.id;
const webCh1 = web201.tree.chapters.C1.id;
const webCh2 = web201.tree.chapters.C2.id;
const webL1 = web201.tree.lessons[0].id;
const webClo1 = web201.clos.CLO1.id;
const webClo2 = web201.clos.CLO2.id;

// 3.1 Câu hỏi KHO GIẢNG DẠY (TEACHING_BANK) cho WEB201 & PY101 (bao gồm đủ dạng tương tác ôn luyện)
const teachQDefs = [
  {
    course_id: web201.course.id, topic_id: webTp1, chapter_id: webCh1, lesson_id: webL1, node_level: 'LESSON',
    question_type: 'SINGLE_CHOICE', difficulty: 'EASY', points: 1,
    prompt: 'Hook nào trong React dùng để lưu trữ giá trị có thể thay đổi giữa các lần render mà KHÔNG kích hoạt re-render giao diện?',
    options: [
      { id: 'a', text: 'useRef', is_correct: true },
      { id: 'b', text: 'useState', is_correct: false },
      { id: 'c', text: 'useReducer', is_correct: false },
      { id: 'd', text: 'useContext', is_correct: false },
    ],
    explanation: 'useRef giữ tham chiếu .current qua suốt vòng đời component mà không làm component render lại.',
  },
  {
    course_id: web201.course.id, topic_id: webTp1, chapter_id: webCh1, lesson_id: webL1, node_level: 'LESSON',
    question_type: 'MULTIPLE_CHOICE', difficulty: 'MEDIUM', points: 2,
    prompt: 'Chọn TẤT CẢ những quy tắc bắt buộc khi sử dụng React Hooks (Rules of Hooks):',
    options: [
      { id: 'a', text: 'Chỉ gọi Hook ở cấp cao nhất (top-level), không gọi trong if/for', is_correct: true },
      { id: 'b', text: 'Chỉ gọi Hook bên trong React Function Component hoặc Custom Hook', is_correct: true },
      { id: 'c', text: 'Có thể gọi Hook sau lệnh return sớm để tối ưu hiệu năng', is_correct: false },
      { id: 'd', text: 'Có thể gọi useState bất đồng bộ bên trong setTimeout', is_correct: false },
    ],
    explanation: 'React dựa vào thứ tự gọi Hook cố định giữa các lần render nên không được đặt trong câu lệnh điều kiện hoặc vòng lặp.',
  },
  {
    course_id: web201.course.id, topic_id: webTp1, chapter_id: webCh1, lesson_id: webL1, node_level: 'LESSON',
    question_type: 'TRUE_FALSE', difficulty: 'EASY', points: 1,
    prompt: 'Trong TypeScript strict mode, kiểu `unknown` an toàn hơn `any` vì bắt buộc phải thu hẹp kiểu (type narrowing) trước khi truy cập thuộc tính.',
    answer_key: { boolean_answer: true },
    explanation: 'Khác với `any` tắt kiểm tra kiểu hoàn toàn, `unknown` yêu cầu kiểm tra bằng `typeof`, `instanceof` hoặc type guard trước khi thao tác.',
  },
  {
    course_id: web201.course.id, topic_id: webTp1, chapter_id: webCh1, lesson_id: webL1, node_level: 'LESSON',
    question_type: 'FILL_BLANK', difficulty: 'MEDIUM', points: 2,
    prompt: 'Để định nghĩa kiểu dữ liệu chỉ cho phép đọc trên mọi thuộc tính của kiểu `T` trong TypeScript, ta dùng utility type [Readonly<T>]; còn để chọn một số trường từ `T` ta dùng [Pick].',
    answer_key: {
      blanks: [
        { index: 1, acceptable_answers: ['Readonly<T>', 'Readonly'] },
        { index: 2, acceptable_answers: ['Pick', 'Pick<T, K>'] },
      ],
      case_sensitive: false,
    },
  },
];

const teachingWebQs = [];
for (const q of teachQDefs) {
  const created = expectStatus(await api('POST', '/banks/questions', GV_HA, { bank_scope: 'TEACHING_BANK', ...q }), 201, `teachQ:${q.question_type}`);
  await approveAsset(created.asset_id, GV_HA, STAFF, ADMIN);
  teachingWebQs.push(created);
}

// 3.2 Đủ 8 dạng câu hỏi trong KHO ĐỀ THI (EXAM_BANK) — WEB201 + PY101 + ENG301
const examWebQDefs = [
  {
    question_type: 'SINGLE_CHOICE', difficulty: 'EASY', clo_id: webClo1, bloom_level: 'UNDERSTAND', points: 1, chapter_id: webCh1,
    prompt: 'Khi truyền một hàm callback xuống component con đã bọc `React.memo`, hook nào giúp giữ nguyên tham chiếu hàm giữa các lần render?',
    options: [
      { id: 'a', text: 'useCallback', is_correct: true },
      { id: 'b', text: 'useLayoutEffect', is_correct: false },
      { id: 'c', text: 'useId', is_correct: false },
      { id: 'd', text: 'useTransition', is_correct: false },
    ],
  },
  {
    question_type: 'MULTIPLE_CHOICE', difficulty: 'EASY', clo_id: webClo1, bloom_level: 'UNDERSTAND', points: 1, chapter_id: webCh1,
    prompt: 'Những cơ chế nào giúp tránh lỗi "stale closure" trong React useEffect hoặc setInterval?',
    options: [
      { id: 'a', text: 'Sử dụng functional updater `setCount(prev => prev + 1)`', is_correct: true },
      { id: 'b', text: 'Khai báo đầy đủ dependency trong mảng phụ thuộc của useEffect', is_correct: true },
      { id: 'c', text: 'Bỏ trống mảng phụ thuộc `[]` để chạy một lần với state mới nhất', is_correct: false },
    ],
  },
  {
    question_type: 'TRUE_FALSE', difficulty: 'MEDIUM', clo_id: webClo2, bloom_level: 'APPLY', points: 2, chapter_id: webCh1,
    prompt: 'Đặt `index` của mảng làm thuộc tính `key` khi danh sách có thao tác thêm/xóa phần tử ở đầu mảng có thể gây lỗi sai trạng thái input ở các phần tử con.',
    answer_key: { boolean_answer: true },
  },
  {
    question_type: 'ORDERING', difficulty: 'MEDIUM', clo_id: webClo1, bloom_level: 'APPLY', points: 2, chapter_id: webCh1,
    prompt: 'Sắp xếp đúng trình tự vòng đời thực thi khi State thay đổi trong một React Functional Component:',
    media_url: imgUpload.canonical_url,
    media_type: 'image',
    answer_key: {
      ordering_items: ['Kích hoạt setState', 'Chạy lại thân hàm Component', 'Đối chiếu Virtual DOM (Diffing)', 'Cập nhật DOM thật (Commit)', 'Chạy useEffect cleanup & callback'],
      correct_sentence: 'Kích hoạt setState Chạy lại thân hàm Component Đối chiếu Virtual DOM (Diffing) Cập nhật DOM thật (Commit) Chạy useEffect cleanup & callback',
      case_sensitive: true,
    },
  },
  {
    question_type: 'MATCHING', difficulty: 'HARD', clo_id: webClo2, bloom_level: 'ANALYZE', points: 2, chapter_id: webCh2,
    prompt: 'Ghép cặp HTTP Status Code hoặc TypeScript Utility với ý nghĩa xử lý chính xác trong ứng dụng Frontend:',
    answer_key: {
      left_items: [
        { id: 'L1', text: 'HTTP 401 Unauthorized' },
        { id: 'L2', text: 'HTTP 403 Forbidden' },
        { id: 'L3', text: 'Partial<UserDto>' },
      ],
      right_items: [
        { id: 'R1', text: 'Đã đăng nhập nhưng thiếu quyền thực hiện thao tác' },
        { id: 'R2', text: 'Biến mọi thuộc tính của UserDto thành optional' },
        { id: 'R3', text: 'Token hết hạn hoặc thiếu chứng thực đăng nhập' },
      ],
      correct_pairs: [
        { left_id: 'L1', right_id: 'R3' },
        { left_id: 'L2', right_id: 'R1' },
        { left_id: 'L3', right_id: 'R2' },
      ],
    },
  },
  {
    question_type: 'FILL_BLANK', difficulty: 'HARD', clo_id: webClo2, bloom_level: 'APPLY', points: 2, chapter_id: webCh2,
    prompt: 'Khi gọi API tìm kiếm liên tục theo thao tác gõ phím, kỹ thuật [debounce] giúp trì hoãn gửi request sau khoảng nghỉ cuối; đồng thời đối tượng trình duyệt [AbortController] cho phép hủy request cũ đang chờ.',
    answer_key: {
      blanks: [
        { index: 1, acceptable_answers: ['debounce', 'debouncing'] },
        { index: 2, acceptable_answers: ['AbortController'] },
      ],
      case_sensitive: false,
    },
  },
  {
    question_type: 'SHORT_ANSWER', difficulty: 'VERY_HARD', clo_id: webClo2, bloom_level: 'EVALUATE', points: 3, chapter_id: webCh2,
    prompt: 'Phân tích nguyên nhân gây ra Waterfall Request trong ứng dụng React khi nạp trang chi tiết Khóa học (gồm Thông tin khóa, Chương mục, Tiến độ học viên) và đề xuất 2 phương án tối ưu cụ thể.',
    answer_key: {
      sample_answer: 'Nguyên nhân do fetch tuần tự trong các component lồng nhau. Giải pháp 1: gom Promise.all hoặc endpoint tổng hợp. Giải pháp 2: Prefetch/cache theo SWR hoặc React Query trước khi render cây con.',
      manual_review: true,
    },
  },
  {
    question_type: 'QUESTION_GROUP', difficulty: 'HARD', clo_id: webClo2, bloom_level: 'ANALYZE', points: 4, chapter_id: webCh2,
    group_title: 'Tình huống thực tế: Tối ưu Bảng điểm lớn với TypeScript & React',
    prompt: 'Một trang quản lý lớp học đang hiển thị 200 sinh viên × 12 cột điểm kiểm tra. Khi giảng viên nhập điểm vào 1 ô, toàn bộ 2.400 ô bị render lại gây giật khung hình.',
    child_questions: [
      {
        id: 'cg_web_1',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Hướng khắc phục ưu tiên trước hết mà không thay đổi cấu trúc dữ liệu backend là gì?',
        options: [
          { id: 'a', text: 'Tách thành Row component bọc React.memo + chỉ truyền props cần thiết cho từng dòng', is_correct: true },
          { id: 'b', text: 'Lưu toàn bộ mảng 200 dòng vào localStorage ở mỗi lần gõ phím', is_correct: false },
        ],
        points: 2,
      },
      {
        id: 'cg_web_2',
        question_type: 'FILL_BLANK',
        prompt: 'Để đảm bảo các số điểm và tỉ lệ phần trăm trên bảng thẳng hàng theo cột, thuộc tính CSS chuẩn cần dùng là [tabular-nums].',
        answer_key: { blanks: [{ index: 1, acceptable_answers: ['tabular-nums', 'font-variant-numeric: tabular-nums'] }] },
        points: 2,
      },
    ],
  },
];

const officialWebExamQs = [];
for (const q of examWebQDefs) {
  const created = expectStatus(await api('POST', '/banks/questions', GV_HA, {
    bank_scope: 'EXAM_BANK',
    course_id: web201.course.id,
    topic_id: webTp1,
    ...q,
  }), 201, `examQ:${q.question_type}`);
  await approveAsset(created.asset_id, GV_HA, ADMIN, QA_YEN);
  officialWebExamQs.push(created);
}

// Câu hỏi chùm có Audio trong ENG301 + một số câu ở các trạng thái REVIEW / REJECTED / DRAFT để kiểm thử quy trình kiểm duyệt
const qEngGroup = expectStatus(await api('POST', '/banks/questions', GV_NGOC, {
  bank_scope: 'EXAM_BANK',
  course_id: eng301.course.id,
  topic_id: eng301.tree.topics.CD1.id,
  chapter_id: eng301.tree.chapters.C1.id,
  clo_id: eng301.clos.CLO2.id,
  question_type: 'QUESTION_GROUP',
  group_title: 'Listening Comprehension: Daily Standup Meeting',
  prompt: 'Listen to the engineering standup briefing and answer the two follow-up questions:',
  media_url: audioUpload.canonical_url,
  media_type: 'audio',
  difficulty: 'MEDIUM',
  points: 4,
  child_questions: [
    {
      id: 'cg_eng_1',
      question_type: 'SINGLE_CHOICE',
      prompt: 'What blocker did the backend engineer mention?',
      options: [
        { id: 'a', text: 'Waiting for database index migration approval', is_correct: true },
        { id: 'b', text: 'Frontend CSS gradient color conflict', is_correct: false },
      ],
      points: 2,
    },
    {
      id: 'cg_eng_2',
      question_type: 'TRUE_FALSE',
      prompt: 'The team agreed to deploy the hotfix before updating unit tests.',
      answer_key: { boolean_answer: false },
      points: 2,
    },
  ],
}), 201, 'engAudioGroup');
await approveAsset(qEngGroup.asset_id, GV_NGOC, ADMIN, QA_YEN);

// Câu hỏi đang chờ duyệt L1/L2 (REVIEW), bị trả về (REJECTED) & Nháp (DRAFT)
const qReviewPending = expectStatus(await api('POST', '/banks/questions', GV_NAM, {
  bank_scope: 'EXAM_BANK',
  course_id: be202.course.id,
  topic_id: be202.tree.topics.CD1.id,
  chapter_id: be202.tree.chapters.C1.id,
  clo_id: be202.clos.CLO1.id,
  question_type: 'SINGLE_CHOICE',
  difficulty: 'MEDIUM',
  points: 2,
  prompt: 'Mức cô lập giao dịch mặc định (Default Isolation Level) trong PostgreSQL là gì?',
  options: [
    { id: 'a', text: 'Read Committed', is_correct: true },
    { id: 'b', text: 'Serializable', is_correct: false },
    { id: 'c', text: 'Read Uncommitted', is_correct: false },
  ],
}), 201, 'beQReview');
expectStatus(await api('POST', `/assets/${qReviewPending.asset_id}/workflow`, GV_NAM, { action: 'SUBMIT_REVIEW', comment: 'Kính trình Trưởng khoa duyệt bổ sung vào ngân hàng đề BE202' }), 200, 'subBeReview');

const qRejected = expectStatus(await api('POST', '/banks/questions', GV_NAM, {
  bank_scope: 'EXAM_BANK',
  course_id: be202.course.id,
  topic_id: be202.tree.topics.CD1.id,
  chapter_id: be202.tree.chapters.C1.id,
  clo_id: be202.clos.CLO2.id,
  question_type: 'SINGLE_CHOICE',
  difficulty: 'EASY',
  points: 1,
  prompt: 'JWT viết tắt của từ nào?',
  options: [{ id: 'a', text: 'JSON Web Token', is_correct: true }, { id: 'b', text: 'Java Web Transport', is_correct: false }],
}), 201, 'beQRejected');
expectStatus(await api('POST', `/assets/${qRejected.asset_id}/workflow`, GV_NAM, { action: 'SUBMIT_REVIEW' }), 200, 'subBeRej');
expectStatus(await api('POST', `/assets/${qRejected.asset_id}/workflow`, GV_HA, { action: 'RETURN_REVISION', comment: 'Câu hỏi quá đơn giản so với chuẩn CLO2, vui lòng bổ sung tình huống xác thực Refresh Token.' }), 200, 'rejBeQ');

expectStatus(await api('POST', '/banks/questions', GV_KHOA, {
  bank_scope: 'TEACHING_BANK',
  course_id: py101.course.id,
  topic_id: py101.tree.topics.CD1.id,
  chapter_id: py101.tree.chapters.C1.id,
  lesson_id: py101.tree.lessons[0].id,
  node_level: 'LESSON',
  question_type: 'SINGLE_CHOICE',
  difficulty: 'EASY',
  points: 1,
  prompt: 'Phương thức nào của Pandas DataFrame trả về thống kê count, mean, std, min, max cho các cột số?',
  options: [{ id: 'a', text: 'df.describe()', is_correct: true }, { id: 'b', text: 'df.info()', is_correct: false }],
}), 201, 'pyDraftQ');

// Tài liệu Ngân hàng (Kho dùng chung / Giảng dạy) & Bài tập mẫu ngân hàng
const bankPdf = expectStatus(await api('POST', '/banks/resources', GV_HA, {
  course_id: web201.course.id,
  topic_id: webTp1,
  chapter_id: webCh1,
  lesson_id: webL1,
  bank_scope: 'TEACHING_BANK',
  title: 'Slide tổng hợp React 18 Hooks & Reconciliation',
  resource_type: 'PDF',
  file_name: 'react18-hooks-slides.pdf',
  data_base64: makeMinimalPdfBase64('React 18 Slides'),
}), 201, 'bankPdf');
await approveAsset(bankPdf.asset_id, GV_HA, STAFF, ADMIN);

const bankAsg = expectStatus(await api('POST', '/banks/assignments', GV_HA, {
  course_id: web201.course.id,
  topic_id: webTp1,
  chapter_id: webCh1,
  lesson_id: webL1,
  bank_scope: 'TEACHING_BANK',
  title: 'Bài tập mẫu: Xây dựng Component Bộ lọc khóa học bằng TypeScript',
  description: 'Áp dụng generic type và debounce search cho danh sách khóa học.',
  instructions: 'Hoàn thiện bộ câu hỏi kiểm tra kiến thức trực tuyến trước hạn nộp.',
  submission_type: 'ONLINE_DIRECT',
  max_score: 10,
}), 201, 'bankAsg');
await approveAsset(bankAsg.asset_id, GV_HA, STAFF, ADMIN);

// Ma trận đề thi 2 chiều (MT-WEB201-GK) -> Bộ đề chuẩn (BD-WEB201-GK1) -> Sinh 3 mã đề hoán vị (101, 102, 103) -> Gắn course_exam_templates
const matrixWeb = {
  row_mode: 'TOPIC_CHAPTER',
  scale_points: 10,
  ratios: { EASY: 20, MEDIUM: 20, HARD: 40, VERY_HARD: 20 },
  points_per_cell: {
    EASY: { OBJECTIVE: 1, ESSAY: 2 },
    MEDIUM: { OBJECTIVE: 2, ESSAY: 2 },
    HARD: { OBJECTIVE: 2, ESSAY: 3 },
    VERY_HARD: { OBJECTIVE: 2, ESSAY: 3 },
  },
  rows: [
    {
      id: `ch_${webCh1}`,
      label: 'Chương 1: JSX, Component & Virtual DOM',
      topic_id: webTp1,
      chapter_id: webCh1,
      cells: { EASY: { OBJECTIVE: 2, ESSAY: 0 }, MEDIUM: { OBJECTIVE: 2, ESSAY: 0 }, HARD: { OBJECTIVE: 0, ESSAY: 0 }, VERY_HARD: { OBJECTIVE: 0, ESSAY: 0 } },
    },
    {
      id: `ch_${webCh2}`,
      label: 'Chương 2: TypeScript Chuyên sâu cho Frontend',
      topic_id: webTp1,
      chapter_id: webCh2,
      cells: { EASY: { OBJECTIVE: 0, ESSAY: 0 }, MEDIUM: { OBJECTIVE: 0, ESSAY: 0 }, HARD: { OBJECTIVE: 2, ESSAY: 0 }, VERY_HARD: { OBJECTIVE: 0, ESSAY: 1 } },
    },
  ],
};

const bpWeb = expectStatus(await api('POST', '/exam-bank/blueprints', GV_HA, {
  course_id: web201.course.id,
  code: 'MT-WEB201-GK',
  title: 'Ma trận đề Giữa kỳ React & TypeScript (Chuẩn 2D)',
  description: 'Phân bổ 7 câu (6 Trắc nghiệm + 1 Tự luận phân tích Waterfall) theo 4 mức độ nhận thức.',
  duration_minutes: 45,
  matrix_config: matrixWeb,
}), 201, 'createBpWeb');
await approveAsset(`ast_${bpWeb.id}`, GV_HA, ADMIN, QA_YEN);

const psWeb = expectStatus(await api('POST', `/exam-bank/blueprints/${bpWeb.id}/create-paper-set`, GV_HA, {
  code: 'BD-WEB201-GK1',
  title: 'Bộ đề chuẩn Giữa kỳ WEB201 — Đợt 1/2026',
  description: 'Sinh từ ma trận MT-WEB201-GK đã kiểm định chính thức.',
}), 201, 'createPaperSetWeb');
await approveAsset(psWeb.asset_id, GV_HA, ADMIN, QA_YEN);

const varWeb = expectStatus(await api('POST', `/exam-bank/paper-sets/${psWeb.id}/variants/generate`, GV_HA, {
  variant_count: 3,
  code_prefix: '10',
  shuffle_questions: true,
  shuffle_options: true,
  questions_per_variant: 6,
  max_overlap: 0.9,
}), 201, 'genVariantsWeb');

// Gắn vào Mẫu đề kiểm tra cấp môn học cho cả 2 Kho
expectStatus(await api('POST', `/courses/${web201.course.id}/exam-templates`, GV_HA, {
  bank_scope: 'TEACHING_BANK',
  scope_type: 'LESSON',
  topic_id: webTp1,
  chapter_id: webCh1,
  lesson_id: webL1,
  question_ids: teachingWebQs.map((q) => q.id),
  title: 'Kiểm tra nhanh Bài 1: Hooks & TypeScript Strict',
  description: 'Ôn tập củng cố ngay sau khi học Bài 1 (Kho Giảng dạy).',
  time_limit_minutes: 15,
  max_attempts: 3,
  scoring_policy: 'HIGHEST',
  pass_score_pct: 60,
}), 201, 'tplTeachWeb');

expectStatus(await api('POST', `/courses/${web201.course.id}/exam-templates`, GV_HA, {
  bank_scope: 'EXAM_BANK',
  scope_type: 'COURSE',
  paper_set_id: psWeb.id,
  blueprint_id: bpWeb.id,
  title: 'Đề thi Giữa kỳ Chuẩn WEB201 (Từ Bộ đề BD-WEB201-GK1)',
  description: 'Áp dụng cho toàn bộ các lớp Fullstack K26 từ Kho Đề thi.',
  time_limit_minutes: 45,
  max_attempts: 1,
  scoring_policy: 'HIGHEST',
  pass_score_pct: 50,
}), 201, 'tplExamWeb');

// ============================================================================
// 4. KHUNG CHƯƠNG TRÌNH, CHUẨN ĐẦU RA (PLO–CLO MATRIX) & ĐÓNG GÓI 1-1 KHÓA HỌC
// ============================================================================
console.log('[4/8] Xây dựng 3 Khung chương trình (PLO-CLO, Học phí, Chia buổi) & Mở Khóa học đóng gói 1-1...');

async function buildPublishedCurriculum({ actor, code, title, department_id, durationMonths, durationText, deliveryMode, targetAudience, certCode, stages, subjects, fees, plos, cloMappings }) {
  const curr = expectStatus(await api('POST', '/curricula', actor, { code, title, department_id }), 201, `curr:${code}`);

  const stageByCode = {};
  if (stages?.length) {
    const stRes = expectStatus(await api('PUT', `/curricula/${curr.id}/stages`, actor, { stages }), 200, `stages:${code}`);
    for (const s of (stRes.stages || stRes.items || [])) stageByCode[s.code] = s;
  }

  for (const s of subjects) {
    expectStatus(await api('POST', `/curricula/${curr.id}/subjects`, actor, {
      course_id: s.course_id,
      stage_id: s.stage_code ? stageByCode[s.stage_code]?.id : null,
      semester_order: s.semester_order || 1,
      planned_periods: s.planned_periods,
      is_mandatory: s.is_mandatory,
      note: s.note || '',
    }), 201, `currSubj:${code}:${s.course_id}`);
    expectStatus(await api('POST', `/curricula/${curr.id}/session-plans/${s.course_id}/auto-generate`, actor, {}), 200, `currPlan:${code}:${s.course_id}`);
  }

  if (fees?.length) {
    expectStatus(await api('PUT', `/curricula/${curr.id}/service-fees`, actor, { fees }), 200, `fees:${code}`);
  }

  expectStatus(await api('PUT', `/curricula/${curr.id}/blueprint`, actor, {
    program_type: 'INSTRUCTOR_LED',
    delivery_mode: deliveryMode || 'HYBRID',
    standard_duration_months: durationMonths,
    standard_duration_text: durationText,
    target_audience: targetAudience,
    entry_requirements: 'Có máy tính cá nhân và kiến thức tin học văn phòng cơ bản.',
    graduation_criteria: {
      pass_all_mandatory: true,
      min_electives_passed: 0,
      min_avg_score: 5.5,
      min_attendance_pct: 80,
      extra_requirements: ['Hoàn thành dự án thực hành cuối khóa đạt >= 5.5/10'],
      certificate_template_code: certCode || 'CERT-STD-2026',
    },
  }), 200, `blueprint:${code}`);

  const ploByCode = {};
  for (const p of plos) {
    const createdPlo = expectStatus(await api('POST', `/curricula/${curr.id}/plos`, actor, p), 201, `plo:${code}:${p.code}`);
    ploByCode[p.code] = createdPlo;
  }

  const matrixInfo = expectStatus(await api('GET', `/curricula/${curr.id}/plo-clo-matrix`, actor), 200, `getMatrix:${code}`);
  const mappingRows = [];
  for (const mp of cloMappings) {
    const subj = (matrixInfo.subjects || []).find((s) => s.course_id === mp.course_id);
    const clo = subj?.clos?.find((c) => c.code === mp.clo_code);
    const plo = ploByCode[mp.plo_code];
    if (plo && clo && subj?.course_version_id) {
      mappingRows.push({
        plo_id: plo.id,
        clo_id: clo.id,
        course_version_id: subj.course_version_id,
        mapping_level: mp.level || 'R',
        contribution_weight: mp.weight || 50,
      });
    }
  }
  expectStatus(await api('PUT', `/curricula/${curr.id}/plo-clo-matrix`, actor, { mappings: mappingRows }), 200, `putMatrix:${code}`);

  expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, actor, { action: 'SUBMIT_REVIEW', note: `Trình duyệt Khung chương trình ${code}` }), 200, `subCurr:${code}`);
  const pub = expectStatus(await api('POST', `/curricula/${curr.id}/lifecycle`, ADMIN, {
    action: 'APPROVE_PUBLISH',
    version_label: 'v1.0',
    changelog_note: `Ban hành chính thức Khung ${code} năm học 2026–2027.`,
  }), 200, `pubCurr:${code}`);

  return { curriculum: curr, published: pub, ploByCode };
}

// Khung 1: Kỹ sư Phát triển Web Fullstack (3 môn: WEB201, ENG301, BE202)
const currFs = await buildPublishedCurriculum({
  actor: STAFF,
  code: 'CT-FULLSTACK-2026',
  title: 'Kỹ sư Phát triển Web Fullstack (React · Node.js · PostgreSQL)',
  department_id: 'dept_se',
  durationMonths: 6,
  durationText: '6 tháng (110 tiết)',
  deliveryMode: 'HYBRID',
  targetAudience: 'Sinh viên CNTT năm 3–4, lập trình viên chuyển hướng Fullstack TypeScript.',
  certCode: 'CERT-ENG-PRO-2026',
  stages: [
    { code: 'GD1', title: 'Giai đoạn 1: Giao diện Frontend & Giao tiếp Kỹ thuật', stage_type: 'PHASE', sort_order: 10 },
    { code: 'GD2', title: 'Giai đoạn 2: Kiến trúc Backend & Cơ sở Dữ liệu', stage_type: 'PHASE', sort_order: 20 },
  ],
  subjects: [
    { course_id: web201.course.id, stage_code: 'GD1', semester_order: 1, planned_periods: 46, is_mandatory: true, note: 'Môn cốt lõi Frontend' },
    { course_id: eng301.course.id, stage_code: 'GD1', semester_order: 1, planned_periods: 20, is_mandatory: false, note: 'Môn tự chọn giao tiếp Agile' },
    { course_id: be202.course.id, stage_code: 'GD2', semester_order: 2, planned_periods: 46, is_mandatory: true, note: 'Yêu cầu đạt WEB201 trước khi triển khai dự án nối API' },
  ],
  fees: [
    { code: 'LAB-CLOUD', title: 'Phí hạ tầng Cloud Lab & Sandbox Deploy', amount: 450000, is_mandatory: true, note: 'Bao gồm DB PostgreSQL & server staging' },
    { code: 'CHUNG-NHAN', title: 'Lệ phí thẩm định đồ án & cấp chứng chỉ', amount: 250000, is_mandatory: true, note: 'Áp dụng cuối khóa' },
  ],
  plos: [
    { code: 'PLO1', title: 'Thiết kế & Xây dựng Frontend SPA Chuẩn mực', category: 'CHUYEN_MON', description: 'Làm chủ React, TypeScript và tối ưu hiệu năng trải nghiệm người dùng.' },
    { code: 'PLO2', title: 'Kiến trúc API Bảo mật & Quản trị Dữ liệu', category: 'CHUYEN_MON', description: 'Thiết kế hệ thống backend Node.js/PostgreSQL chịu tải và phân quyền chặt chẽ.' },
    { code: 'PLO3', title: 'Năng lực Đọc hiểu & Làm việc Nhóm Kỹ thuật', category: 'KY_NANG', description: 'Giao tiếp Scrum, review code và trình bày tài liệu chuyên môn.' },
    { code: 'PLO4', title: 'Tư duy Kiểm thử & Đảm bảo Chất lượng Phần mềm', category: 'THAI_DO', description: 'Chủ động rà soát biên lỗi, chống regression và bảo toàn dữ liệu.' },
  ],
  cloMappings: [
    { course_id: web201.course.id, clo_code: 'CLO1', plo_code: 'PLO1', level: 'I', weight: 40 },
    { course_id: web201.course.id, clo_code: 'CLO2', plo_code: 'PLO1', level: 'R', weight: 60 },
    { course_id: web201.course.id, clo_code: 'CLO3', plo_code: 'PLO4', level: 'M', weight: 50 },
    { course_id: be202.course.id, clo_code: 'CLO1', plo_code: 'PLO2', level: 'R', weight: 50 },
    { course_id: be202.course.id, clo_code: 'CLO2', plo_code: 'PLO2', level: 'M', weight: 50 },
    { course_id: be202.course.id, clo_code: 'CLO3', plo_code: 'PLO4', level: 'M', weight: 50 },
    { course_id: eng301.course.id, clo_code: 'CLO1', plo_code: 'PLO3', level: 'I', weight: 50 },
    { course_id: eng301.course.id, clo_code: 'CLO2', plo_code: 'PLO3', level: 'M', weight: 50 },
  ],
});

// Khung 2: Chuyên viên Phân tích Dữ liệu & AI Ứng dụng (PY101, GENAI102, ENG301)
const currAi = await buildPublishedCurriculum({
  actor: STAFF,
  code: 'CT-DATA-AI-2026',
  title: 'Chuyên viên Phân tích Dữ liệu & AI Ứng dụng',
  department_id: 'dept_ai',
  durationMonths: 4,
  durationText: '4 tháng (65 tiết)',
  deliveryMode: 'HYBRID',
  targetAudience: 'Chuyên viên phân tích nghiệp vụ, kỹ sư muốn làm chủ Python & AI Tạo sinh.',
  certCode: 'CERT-HON-2026',
  stages: [
    { code: 'GD1', title: 'Giai đoạn 1: Dữ liệu & Python Cốt lõi', stage_type: 'PHASE', sort_order: 10 },
    { code: 'GD2', title: 'Giai đoạn 2: AI Tạo sinh & Ứng dụng Thực tế', stage_type: 'PHASE', sort_order: 20 },
  ],
  subjects: [
    { course_id: py101.course.id, stage_code: 'GD1', semester_order: 1, planned_periods: 30, is_mandatory: true },
    { course_id: genai102.course.id, stage_code: 'GD2', semester_order: 2, planned_periods: 15, is_mandatory: true },
    { course_id: eng301.course.id, stage_code: 'GD2', semester_order: 2, planned_periods: 20, is_mandatory: false },
  ],
  fees: [{ code: 'GPU-TOKEN', title: 'Phí cấp hạn mức API & Môi trường Notebook Cloud', amount: 300000, is_mandatory: true }],
  plos: [
    { code: 'PLO1', title: 'Làm sạch, Phân tích & Trực quan hóa Dữ liệu Python', category: 'CHUYEN_MON', description: 'Xử lý tập dữ liệu thực tế bằng Pandas và thống kê chuẩn.' },
    { code: 'PLO2', title: 'Thiết kế Hệ thống Prompt & RAG An toàn', category: 'CHUYEN_MON', description: 'Triển khai quy trình AI Tạo sinh kiểm soát được sai lệch thông tin.' },
    { code: 'PLO3', title: 'Giao tiếp Chuyên môn Kỹ thuật', category: 'KY_NANG', description: 'Đọc hiểu tài liệu nghiên cứu và báo cáo bằng tiếng Anh chuyên ngành.' },
  ],
  cloMappings: [
    { course_id: py101.course.id, clo_code: 'CLO1', plo_code: 'PLO1', level: 'I', weight: 40 },
    { course_id: py101.course.id, clo_code: 'CLO2', plo_code: 'PLO1', level: 'M', weight: 60 },
    { course_id: genai102.course.id, clo_code: 'CLO1', plo_code: 'PLO2', level: 'R', weight: 60 },
    { course_id: genai102.course.id, clo_code: 'CLO2', plo_code: 'PLO2', level: 'M', weight: 40 },
    { course_id: eng301.course.id, clo_code: 'CLO1', plo_code: 'PLO3', level: 'R', weight: 100 },
  ],
});

// Khung 3: Bản nháp DRAFT (CT-DEVOPS-DRAFT) để minh họa khung chưa ban hành
const currDraft = expectStatus(await api('POST', '/curricula', STAFF, {
  code: 'CT-DEVOPS-DRAFT',
  title: 'Kiến trúc DevOps & CI/CD Thực chiến (Đang biên soạn)',
  department_id: 'dept_se',
  description: 'Khung chương trình dự kiến mở quý I/2027 — đang chờ ghép môn Docker/Kubernetes.',
}), 201, 'currDraft');
expectStatus(await api('POST', `/curricula/${currDraft.id}/subjects`, STAFF, {
  course_id: be202.course.id, semester_order: 1, planned_periods: 30, is_mandatory: true,
}), 201, 'currDraftSubj');

// Mở 3 Lớp Khóa học (Đóng gói 1-1 tự động sinh đủ lớp môn theo từng Khung)
const fsCohort = expectStatus(await api('POST', '/cohorts', STAFF, {
  curriculum_id: currFs.curriculum.id,
  curriculum_version_id: currFs.published.version_id,
  code: 'FS-K26-01',
  title: 'Lớp Kỹ sư Web Fullstack K26 — Ca Tối',
  academic_year: '2026–2027',
  semester: 'Học kỳ I',
  start_date: prevMonthDate(PREV_MONTH, 2),
  end_date: addDays(TODAY, 90),
  max_students: 35,
  status: 'ACTIVE',
}), 201, 'cohortFs');
assert.equal(fsCohort.classes.length, 3, 'FS-K26-01 phải sinh đủ 3 lớp môn học (1-1)');

const fsStudentIds = [
  '22222222-2222-2222-2222-222222222222', 'stu_hv2602', 'stu_hv2603', 'stu_hv2604',
  'stu_hv2605', 'stu_hv2606', 'stu_hv2607', 'stu_hv2608',
];
expectStatus(await api('POST', `/cohorts/${fsCohort.id}/students`, STAFF, { students: fsStudentIds }), 200, 'enrollFs');

const aiCohort = expectStatus(await api('POST', '/cohorts', STAFF, {
  curriculum_id: currAi.curriculum.id,
  curriculum_version_id: currAi.published.version_id,
  code: 'AI-K26-01',
  title: 'Lớp Phân tích Dữ liệu & AI K26 — Cuối tuần',
  academic_year: '2026–2027',
  semester: 'Học kỳ I',
  start_date: prevMonthDate(PREV_MONTH, 7),
  end_date: addDays(TODAY, 75),
  max_students: 30,
  status: 'ACTIVE',
}), 201, 'cohortAi');
assert.equal(aiCohort.classes.length, 3, 'AI-K26-01 phải sinh đủ 3 lớp môn học (1-1)');

const aiStudentIds = ['stu_hv2609', 'stu_hv2610', 'stu_hv2611', 'stu_hv2612', 'stu_hv2613', 'stu_hv2614'];
expectStatus(await api('POST', `/cohorts/${aiCohort.id}/students`, STAFF, { students: aiStudentIds }), 200, 'enrollAi');

// Khóa 3 ở trạng thái DRAFT dự kiến tuyển sinh (chưa có học viên -> xóa/chỉnh sửa linh hoạt)
expectStatus(await api('POST', '/cohorts', STAFF, {
  curriculum_id: currFs.curriculum.id,
  curriculum_version_id: currFs.published.version_id,
  code: 'FS-K27-DRAFT',
  title: 'Lớp Fullstack Web K27 — Dự kiến Khai giảng 01/2027',
  academic_year: '2026–2027',
  semester: 'Học kỳ II',
  start_date: addDays(TODAY, 30),
  end_date: addDays(TODAY, 180),
  max_students: 35,
  status: 'DRAFT',
}), 201, 'cohortFsDraft');

// Đặt enrolled_at về đầu tháng trước để mọi buổi điểm danh tháng 11 & 12 tính đủ sĩ số
await db.prepare("UPDATE class_enrollments SET enrolled_at = ?").run(`${prevMonthDate(PREV_MONTH, 1)}T00:00:00Z`);

const fsWebCls = fsCohort.classes.find((c) => c.course_id === web201.course.id);
const fsBeCls = fsCohort.classes.find((c) => c.course_id === be202.course.id);
const fsEngCls = fsCohort.classes.find((c) => c.course_id === eng301.course.id);
const aiPyCls = aiCohort.classes.find((c) => c.course_id === py101.course.id);
const aiGenCls = aiCohort.classes.find((c) => c.course_id === genai102.course.id);
const aiEngCls = aiCohort.classes.find((c) => c.course_id === eng301.course.id);

// Kích hoạt Đang học (ACTIVE) & Gán Giảng viên chính (PRIMARY_INSTRUCTOR) cho các lớp của FS-K26-01 & AI-K26-01
for (const [clsObj, instrId] of [
  [fsWebCls, '11111111-1111-1111-1111-111111111111'],
  [fsBeCls, 'gv_nam'],
  [fsEngCls, 'gv_ngoc'],
  [aiPyCls, 'gv_5002'],
  [aiGenCls, 'gv_5002'],
  [aiEngCls, 'gv_ngoc'],
]) {
  expectStatus(await api('PATCH', `/classes/${clsObj.id}`, STAFF, { status: 'ACTIVE' }), 200, `activate:${clsObj.code}`);
  expectStatus(await api('POST', `/classes/${clsObj.id}/staff`, STAFF, {
    user_id: instrId, staff_role: 'PRIMARY_INSTRUCTOR',
  }), [200, 201, 409], `primaryInstr:${clsObj.code}`);
}

// Gán thêm Đồng giảng viên & Trợ giảng + Nâng cấp phiên bản lớp FSK2601-WEB201 từ v1.0 -> v2.0
expectStatus(await api('POST', `/classes/${fsWebCls.id}/staff`, STAFF, {
  user_id: 'gv_nam', staff_role: 'CO_INSTRUCTOR',
}), 201, 'coInstrWeb');
expectStatus(await api('POST', `/classes/${fsWebCls.id}/staff`, STAFF, {
  user_id: '33333333-3333-3333-3333-333333333333',
  staff_role: 'TEACHING_ASSISTANT',
  permissions: { can_take_attendance: true, can_grade: true, can_manage_materials: true },
}), 201, 'taWeb');

// Ban hành WEB201 v2.0 sau khi khóa FS-K26-01 đã mở -> nâng cấp phiên bản lớp FSK2601-WEB201 từ v1.0 -> v2.0
expectStatus(await api('POST', `/courses/${web201.course.id}/versions/${web201.publishedVersion.version_id}/clone-to-draft`, GV_HA, {}), 200, 'cloneWeb201');
const webCh3Id = web201.tree.chapters.C3.id;
const les5Web = expectStatus(await api('POST', `/chapters/${webCh3Id}/lessons`, GV_HA, {
  code: 'B5',
  title: 'Bài 5: Kiểm thử Tích hợp UI & Accessibility (WCAG AA)',
  duration_minutes: 45,
}), 201, 'web201B5');
const les5Info = expectStatus(await api('GET', `/lessons/${les5Web.id}`, GV_HA), 200, 'getWebB5');
const les5Rev = les5Info.lesson?.working_draft_revision ?? les5Info.working_draft_revision ?? 1;
expectStatus(await api('PUT', `/lessons/${les5Web.id}/content`, GV_HA, {
  base_revision: les5Rev,
  blocks: [{ id: 'w5_p1', block_type: 'paragraph', sort_order: 10, content: { text: 'Kiểm tra độ tương phản chữ >= 4.5:1 và điều hướng bàn phím focus-visible chuẩn WCAG AA.' } }],
}), 200, 'blocksWebB5');
expectStatus(await api('POST', `/lessons/${les5Web.id}/publish`, GV_HA, {}), 200, 'pubWebB5');
expectStatus(await api('POST', `/courses/${web201.course.id}/lifecycle`, GV_HA, { action: 'SUBMIT_REVIEW', note: 'Bổ sung Bài 5 WCAG AA cho bản v2.0' }), 200, 'subWebV2');
const webV2Pub = expectStatus(await api('POST', `/courses/${web201.course.id}/lifecycle`, ADMIN, {
  action: 'APPROVE_PUBLISH',
  version_label: 'v2.0',
  changelog_note: 'Cập nhật thêm Bài 5 về Accessibility & Core Web Vitals.',
}), 200, 'pubWebV2');

expectStatus(await api('POST', `/classes/${fsWebCls.id}/upgrade-version`, STAFF, {
  confirmed: true,
  target_version_id: webV2Pub.version_id,
  upgrade_reason: 'Cập nhật thêm Bài 5 Accessibility & Core Web Vitals từ giáo trình WEB201 v2.0.',
}), 200, 'upgradeWebCls');

// Luồng đăng ký tự chọn REQUEST_APPROVAL & SELF_ENROLL (enrollment_requests + E-learning policy)
const stu15 = await login('thanhlam.hv@lmsplus.edu.vn');
const stu16 = await login('yennnhi.hv@lmsplus.edu.vn');
await eapi('POST', `/courses/${eng301.course.id}/enroll`, STU1, { request_note: 'Em muốn học tăng cường kỹ năng giao tiếp kỹ thuật tiếng Anh cho lớp buổi tối.' });
for (const [reqId, stId, stName, reason, status, revBy, revAt] of [
  ['enr_eng_hv2601', '22222222-2222-2222-2222-222222222222', 'Nguyễn Minh Anh', 'Em muốn học tăng cường kỹ năng giao tiếp kỹ thuật tiếng Anh cho lớp buổi tối.', 'PENDING', null, null],
  ['enr_eng_hv2615', 'stu_hv2615', 'Trần Thanh Lâm', 'Em đăng ký tự chọn bổ sung để chuẩn bị thực tập doanh nghiệp.', 'APPROVED', '44444444-4444-4444-4444-444444444444', NOW_ISO],
  ['enr_eng_hv2616', 'stu_hv2616', 'Phạm Yến Nhi', 'Đăng ký thử nghiệm lớp ENG301 khi chưa hoàn thành học phần nền.', 'REJECTED', '44444444-4444-4444-4444-444444444444', NOW_ISO],
]) {
  await db.prepare(
    `INSERT INTO enrollment_requests (id, course_id, student_id, student_name, reason, status, requested_at, reviewed_by, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(reqId, eng301.course.id, stId, stName, reason, status, NOW_ISO, revBy, revAt);
}
expectStatus(await eapi('POST', `/courses/${genai102.course.id}/enroll`, STU1, {}), 200, 'selfEnrollGenAi');

// ============================================================================
// 5. CƠ SỞ, PHÒNG HỌC, CA HỌC, NGÀY NGHỈ, LỊCH BẬN & THỜI KHÓA BIỂU ĐA MỐC
// ============================================================================
console.log('[5/8] Thiết lập Cơ sở, Phòng học, Ca học, Lịch bận GV & Xếp Thời khóa biểu thật...');

const cp1 = expectStatus(await api('POST', '/facilities/campuses', STAFF, {
  code: 'CS1-CG', name: 'Cơ sở 1 — Cầu Giấy', address: 'Số 18 Duy Tân, Cầu Giấy, Hà Nội',
  open_time: '07:30', close_time: '21:30', travel_buffers: {},
}), 201, 'cp1');
const cp2 = expectStatus(await api('POST', '/facilities/campuses', STAFF, {
  code: 'CS2-DD', name: 'Cơ sở 2 — Đống Đa', address: 'Số 45 Thái Hà, Đống Đa, Hà Nội',
  open_time: '07:30', close_time: '21:30', travel_buffers: { [cp1.id]: 30 },
}), 201, 'cp2');
await db.prepare('UPDATE campuses SET travel_buffers_json = ? WHERE id = ?').run(JSON.stringify({ [cp2.id]: 30 }), cp1.id);

const rm201 = expectStatus(await api('POST', '/facilities/classrooms', STAFF, {
  campus_id: cp1.id, code: 'P201-CG', name: 'Phòng Lý thuyết 201 – Cầu Giấy', room_type: 'THEORY_ROOM', capacity: 45, equipment_note: 'Máy chiếu 4K, bảng từ, âm thanh hội trường',
}), 201, 'rm201');
const rmLab301 = expectStatus(await api('POST', '/facilities/classrooms', STAFF, {
  campus_id: cp1.id, code: 'LAB-301', name: 'Phòng Lab Phần mềm 301 – Cầu Giấy', room_type: 'COMPUTER_LAB', capacity: 38, equipment_note: '38 Workstation Core i7 / 32GB RAM, LAN 1Gbps',
}), 201, 'rmLab301');
const rmLab302 = expectStatus(await api('POST', '/facilities/classrooms', STAFF, {
  campus_id: cp2.id, code: 'LAB-302', name: 'Phòng Lab Dữ liệu & AI 302 – Đống Đa', room_type: 'COMPUTER_LAB', capacity: 35, equipment_note: '35 PC GPU RTX, màn hình kép chuẩn code & AI',
}), 201, 'rmLab302');
const rmOnline = expectStatus(await api('POST', '/facilities/classrooms', STAFF, {
  campus_id: cp1.id, code: 'ONLINE-01', name: 'Phòng Trực tuyến Hợp nhất (Zoom / Meet / Teams)', room_type: 'ONLINE', capacity: 500, equipment_note: 'Tích hợp đồng bộ điểm danh tự động',
}), 201, 'rmOnline');

for (const sh of [
  { code: 'CA1', title: 'Ca Sáng (08:00 – 10:15)', start_time: '08:00', end_time: '10:15', periods_count: 3, sort_order: 10 },
  { code: 'CA2', title: 'Ca Chiều (14:00 – 16:15)', start_time: '14:00', end_time: '16:15', periods_count: 3, sort_order: 20 },
  { code: 'CA3', title: 'Ca Tối 1 (18:00 – 19:30)', start_time: '18:00', end_time: '19:30', periods_count: 2, sort_order: 30 },
  { code: 'CA4', title: 'Ca Tối 2 (19:45 – 21:15)', start_time: '19:45', end_time: '21:15', periods_count: 2, sort_order: 40 },
]) {
  expectStatus(await api('POST', '/facilities/shifts', STAFF, sh), 201, `shift:${sh.code}`);
}

expectStatus(await api('POST', '/facilities/holidays', STAFF, {
  title: 'Nghỉ Tết Dương lịch Học viện 2027', start_date: '2027-01-01', end_date: '2027-01-01', is_recurring_yearly: true,
}), 201, 'hol1');
expectStatus(await api('POST', '/facilities/holidays', STAFF, {
  title: 'Ngày hội Công nghệ LMSPLUS TechDay', start_date: addDays(TODAY, 14), end_date: addDays(TODAY, 14), is_recurring_yearly: false,
}), 201, 'hol2');

expectStatus(await api('POST', '/facilities/instructor-availabilities', STAFF, {
  instructor_id: '11111111-1111-1111-1111-111111111111', rule_type: 'WEEKLY', weekday: 4,
  start_time: '14:00', end_time: '16:30', status: 'BUSY', note: 'Họp Hội đồng Khoa Kỹ thuật Phần mềm',
}), 201, 'availHa');
expectStatus(await api('POST', '/facilities/instructor-availabilities', STAFF, {
  instructor_id: 'gv_5002', rule_type: 'WEEKLY', weekday: 3,
  start_time: '18:00', end_time: '21:30', status: 'BUSY', note: 'Hướng dẫn nghiên cứu khoa học nhóm AI',
}), 201, 'availKhoa');

// Helper tạo session chuẩn kèm campus_id, classroom_id, planned_periods, schedule_state & session_lessons
async function addSession(clsId, payload) {
  const res = expectStatus(await api('POST', `/classes/${clsId}/sessions`, STAFF, payload), 201, `addSess:${payload.title}`);
  const sid = res.created_ids?.[0] || res.sessions?.[0]?.id || res.id;
  const effectiveState = payload.schedule_state || payload.timetable_status || 'PUBLISHED';
  await db.prepare(
    `UPDATE sessions SET
       campus_id = ?,
       classroom_id = ?,
       shift_code = ?,
       planned_periods = ?,
       scheduled_instructor_id = COALESCE(NULLIF(?, ''), scheduled_instructor_id),
       actual_instructor_id = COALESCE(NULLIF(?, ''), actual_instructor_id),
       schedule_state = ?
     WHERE session_id = ?`
  ).run(
    payload.campus_id || null,
    effectiveState === 'UNSCHEDULED' ? null : (payload.classroom_id || null),
    payload.shift_code || null,
    Number(payload.planned_periods || 2),
    payload.instructor_id || '',
    payload.instructor_id || '',
    effectiveState,
    sid
  );
  if (Array.isArray(payload.lesson_ids)) {
    for (let i = 0; i < payload.lesson_ids.length; i++) {
      await db.prepare(
        `INSERT INTO session_lessons (session_id, lesson_id, sort_order) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`
      ).run(sid, payload.lesson_ids[i], (i + 1) * 10);
    }
  }
  return sid;
}

// 5.1 Các buổi đã dạy trong tháng trước (PREV_MONTH) cho WEB201, BE202, PY101 để tổng hợp Giờ giảng 4 bước
const novSessionsWeb = [];
for (const [d, startT, endT, title, isSub] of [
  [prevMonthDate(PREV_MONTH, 4), '18:00', '19:30', 'Buổi 1: Tư duy Component & Virtual DOM', false],
  [prevMonthDate(PREV_MONTH, 9), '18:00', '19:30', 'Buổi 2: State Management với useState & useReducer', false],
  [prevMonthDate(PREV_MONTH, 14), '18:00', '19:30', 'Buổi 3: Quản lý Side-Effects & Fetch API chuẩn', true], // Thầy Nam dạy thay Cô Hà
  [prevMonthDate(PREV_MONTH, 21), '18:00', '19:30', 'Buổi 4: TypeScript Generics & Type Guard', false],
]) {
  const sid = await addSession(fsWebCls.id, {
    title, date: d, start_time: startT, end_time: endT, delivery_mode: 'HYBRID',
    campus_id: cp1.id, classroom_id: rmLab301.id, room_or_link: 'LAB-301',
    instructor_id: '11111111-1111-1111-1111-111111111111',
    planned_periods: 2, lesson_ids: [webL1], schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
  });
  novSessionsWeb.push({ sid, isSub, d });
}

const novSessionsBe = [];
for (const [d, title] of [
  [prevMonthDate(PREV_MONTH, 11), 'Buổi 1: Kiến trúc REST API & Parameterized PostgreSQL'],
  [prevMonthDate(PREV_MONTH, 18), 'Buổi 2: Transaction ACID & Middleware RBAC'],
]) {
  const sid = await addSession(fsBeCls.id, {
    title, date: d, start_time: '19:45', end_time: '21:15', delivery_mode: 'OFFLINE',
    campus_id: cp1.id, classroom_id: rmLab301.id, room_or_link: 'LAB-301',
    instructor_id: 'gv_nam', planned_periods: 2, lesson_ids: [be202.tree.lessons[0].id],
    schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
  });
  novSessionsBe.push(sid);
}

const novSessionsPy = [];
for (const [d, title] of [
  [prevMonthDate(PREV_MONTH, 8), 'Buổi 1: Cấu trúc dữ liệu Python & Comprehension'],
  [prevMonthDate(PREV_MONTH, 15), 'Buổi 2: Pandas DataFrame & Làm sạch dữ liệu'],
]) {
  const sid = await addSession(aiPyCls.id, {
    title, date: d, start_time: '08:00', end_time: '10:15', delivery_mode: 'OFFLINE',
    campus_id: cp2.id, classroom_id: rmLab302.id, room_or_link: 'LAB-302',
    instructor_id: 'gv_5002', planned_periods: 3, lesson_ids: [py101.tree.lessons[0].id],
    schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
  });
  novSessionsPy.push(sid);
}

// 5.2 Đầu tháng hiện tại (đã qua: -5 ngày, -3 ngày, -2 ngày)
const sesDecZoomPast = await addSession(fsWebCls.id, {
  title: 'Buổi 5: Tối ưu hiệu năng & Memoization (Zoom Hybrid)',
  date: addDays(TODAY, -4), start_time: '18:00', end_time: '19:30', delivery_mode: 'ONLINE',
  campus_id: cp1.id, classroom_id: rmOnline.id, room_or_link: 'ONLINE-01',
  instructor_id: '11111111-1111-1111-1111-111111111111',
  planned_periods: 2, lesson_ids: [web201.tree.lessons[1].id], schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
});

// Buổi quá hạn >24h chưa xác nhận nhật ký để hiện cảnh báo Dashboard
const sesOverdueUnconfirmed = await addSession(fsBeCls.id, {
  title: 'Buổi 3: Index B-Tree & EXPLAIN ANALYZE trên PostgreSQL 18',
  date: addDays(TODAY, -3), start_time: '19:45', end_time: '21:15', delivery_mode: 'OFFLINE',
  campus_id: cp1.id, classroom_id: rmLab301.id, room_or_link: 'LAB-301',
  instructor_id: 'gv_nam', planned_periods: 2, lesson_ids: [be202.tree.lessons[0].id],
  schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
});

// Buổi xác nhận trễ lý do
const sesLateConfirmed = await addSession(aiPyCls.id, {
  title: 'Buổi 3: Thống kê mô tả & Biểu đồ phân tích hành vi',
  date: addDays(TODAY, -2), start_time: '14:00', end_time: '16:15', delivery_mode: 'OFFLINE',
  campus_id: cp2.id, classroom_id: rmLab302.id, room_or_link: 'LAB-302',
  instructor_id: 'gv_5002', planned_periods: 3, lesson_ids: [py101.tree.lessons[0].id],
  schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
});

// 5.3 Buổi HÔM NAY (TODAY) — 1 buổi đang/sắp mở QR động + 1 buổi Google Meet
const nowPlusMs = Date.now() + 7 * 3600_000;
const startHm = new Date(nowPlusMs - 10 * 60_000).toISOString().slice(11, 16);
const endHm = new Date(nowPlusMs + 80 * 60_000).toISOString().slice(11, 16);
const sesTodayWebQr = await addSession(fsWebCls.id, {
  title: 'Buổi 6: Thực hành Xây dựng Bảng dữ liệu & Điểm danh QR trực tiếp',
  date: TODAY, start_time: startHm, end_time: endHm, delivery_mode: 'HYBRID',
  campus_id: cp1.id, classroom_id: rmLab301.id, room_or_link: 'LAB-301',
  instructor_id: '11111111-1111-1111-1111-111111111111',
  planned_periods: 2, lesson_ids: [web201.tree.lessons[2].id], schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
});

const sesTodayMeet = await addSession(aiGenCls.id, {
  title: 'Buổi 1: Prompt Engineering & RAG Pipeline qua Google Meet',
  date: TODAY, start_time: '19:45', end_time: '21:15', delivery_mode: 'ONLINE',
  campus_id: cp1.id, classroom_id: rmOnline.id, room_or_link: 'ONLINE-01',
  instructor_id: 'gv_5002', planned_periods: 2, lesson_ids: [genai102.tree.lessons[0].id],
  schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
});

// 5.4 Các buổi TUẦN NÀY & TUẦN SAU (1 buổi có Microsoft Teams + các buổi SCHEDULED + 3 buổi UNSCHEDULED ở Khay chờ kéo thả!)
const sesFutureTeams = await addSession(fsEngCls.id, {
  title: 'Buổi 1: Technical Standup & Pull Request Review (Microsoft Teams)',
  date: addDays(TODAY, 2), start_time: '18:00', end_time: '19:30', delivery_mode: 'ONLINE',
  campus_id: cp1.id, classroom_id: rmOnline.id, room_or_link: 'ONLINE-01',
  instructor_id: 'gv_ngoc', planned_periods: 2, lesson_ids: [eng301.tree.lessons[0].id],
  schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
});

await addSession(fsWebCls.id, {
  title: 'Buổi 7: Tối ưu hiệu năng & Accessibility WCAG AA',
  date: addDays(TODAY, 4), start_time: '18:00', end_time: '19:30', delivery_mode: 'HYBRID',
  campus_id: cp1.id, classroom_id: rmLab301.id, room_or_link: 'LAB-301',
  instructor_id: '11111111-1111-1111-1111-111111111111',
  planned_periods: 2, lesson_ids: [web201.tree.lessons[3].id], schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
});

await addSession(fsBeCls.id, {
  title: 'Buổi 4: Giao dịch bất đồng bộ & Redis/In-Memory Cache',
  date: addDays(TODAY, 5), start_time: '19:45', end_time: '21:15', delivery_mode: 'OFFLINE',
  campus_id: cp1.id, classroom_id: rmLab301.id, room_or_link: 'LAB-301',
  instructor_id: 'gv_nam', planned_periods: 2, schedule_state: 'SCHEDULED', timetable_status: 'PUBLISHED',
});

// Nạp buổi chưa xếp (Khay chờ kéo thả trên bảng TKB) từ Khung CT cho AI-K26-01-ENG301 + 2 buổi Workshop cho FS-K26-01
expectStatus(await api('POST', '/timetable/seed-unscheduled', STAFF, {
  class_id: aiEngCls.id,
  campus_id: cp1.id,
}), 200, 'seedUnschedAiEng');

await addSession(fsWebCls.id, {
  title: 'Buổi 8: Workshop Code Review & Tích hợp CI/CD',
  date: addDays(TODAY, 7), start_time: '18:00', end_time: '19:30', delivery_mode: 'HYBRID',
  campus_id: cp1.id, planned_periods: 2, lesson_ids: [web201.tree.lessons[3].id],
  instructor_id: '11111111-1111-1111-1111-111111111111',
  schedule_state: 'UNSCHEDULED', timetable_status: 'DRAFT',
});
await addSession(fsBeCls.id, {
  title: 'Buổi 5: Triển khai PostgreSQL Migration & Monitoring',
  date: addDays(TODAY, 8), start_time: '19:45', end_time: '21:15', delivery_mode: 'OFFLINE',
  campus_id: cp1.id, planned_periods: 2, lesson_ids: [be202.tree.lessons[0].id],
  instructor_id: 'gv_nam',
  schedule_state: 'UNSCHEDULED', timetable_status: 'DRAFT',
});

// Đánh dấu PUBLISHED cho các buổi đã xếp
await db.prepare("UPDATE sessions SET schedule_state = 'PUBLISHED' WHERE schedule_state <> 'UNSCHEDULED'").run();

// ============================================================================
// 6. ĐIỂM DANH, QR ĐỘNG, PHÒNG HỌC TRỰC TUYẾN, NHẬT KÝ & BẢNG GIỜ GIẢNG 4 BƯỚC
// ============================================================================
console.log('[6/8] Điểm danh, QR động, Zoom/Meet/Teams Sync, Nhật ký giảng dạy & Chốt giờ giảng 4 bước...');

// Điểm danh các buổi tháng trước (WEB201, BE202, PY101)
for (const [idx, item] of novSessionsWeb.entries()) {
  const recs = fsStudentIds.map((sid, si) => ({
    student_id: sid,
    status: (si === 2 && idx === 1) ? 'LATE' : (si === 5 && idx === 2) ? 'EXCUSED_ABSENCE' : (si === 7 && idx === 3) ? 'UNEXCUSED_ABSENCE' : 'PRESENT',
    note: si === 5 && idx === 2 ? 'Có đơn xin nghỉ được duyệt' : 'Điểm danh chuẩn',
  }));
  expectStatus(await api('PUT', `/sessions/${item.sid}/attendance`, GV_HA, {
    records: recs,
    change_reason: 'Ghi nhận điểm danh chuẩn cuối buổi học',
  }), 200, `attWeb:${idx}`);
  await db.prepare('UPDATE sessions SET attendance_locked_at = ?, attendance_locked_by = ? WHERE session_id = ?')
    .run(`${item.d}T22:00:00Z`, '11111111-1111-1111-1111-111111111111', item.sid);

  if (item.isSub) {
    // Buổi dạy thay: Thầy Vũ Hoàng Nam dạy thay Cô Lê Thu Hà
    await db.prepare(
      `UPDATE sessions SET actual_instructor_id = 'gv_nam', actual_instructor_name = 'Thầy Vũ Hoàng Nam',
         is_substitute_teaching = 1, confirmation_status = 'CONFIRMED',
         confirmed_at = ?, actual_end_at = ?
       WHERE session_id = ?`
    ).run(`${item.d}T20:00:00Z`, `${item.d}T19:30:00+07:00`, item.sid);
    await db.prepare(
      `INSERT INTO teaching_log_history (id, session_id, session_code, previous_status, new_status, changed_by, changed_at, note)
       VALUES (?, ?, ?, 'AWAITING_CONFIRMATION', 'CONFIRMED', 'Thầy Vũ Hoàng Nam', ?, 'Xác nhận dạy thay đúng giờ cho Cô Lê Thu Hà')`
    ).run(crypto.randomUUID(), item.sid, item.sid, `${item.d}T20:00:00Z`);
  } else {
    expectStatus(await api('POST', `/sessions/${item.sid}/confirm-log`, GV_HA, {
      note: 'Buổi học hoàn thành đúng tiến độ giáo án.',
      late_reason: 'Cập nhật tổng hợp đầu tháng trước khi chốt bảng giờ giảng',
    }), 200, `confirmWeb:${idx}`);
    await db.prepare("UPDATE sessions SET confirmed_at = ?, confirmation_status = 'CONFIRMED', is_late_confirmation = 0, late_confirmation_reason = NULL WHERE session_id = ?")
      .run(`${item.d}T20:10:00Z`, item.sid);
  }
}

for (const [idx, sid] of novSessionsBe.entries()) {
  const recs = fsStudentIds.map((stid, si) => ({
    student_id: stid,
    status: si === 6 && idx === 1 ? 'LATE' : 'PRESENT',
    note: '',
  }));
  expectStatus(await api('PUT', `/sessions/${sid}/attendance`, GV_NAM, {
    records: recs,
    change_reason: 'Ghi nhận điểm danh cuối buổi thực hành',
  }), 200, `attBe:${idx}`);
  expectStatus(await api('POST', `/sessions/${sid}/confirm-log`, GV_NAM, {
    note: 'Đã hướng dẫn thực hành lab Node.js & PostgreSQL cho toàn bộ lớp.',
    late_reason: 'Chốt nhật ký trước kỳ tổng hợp giờ giảng',
  }), 200, `confirmBe:${idx}`);
  await db.prepare("UPDATE sessions SET confirmation_status = 'CONFIRMED', is_late_confirmation = 0, late_confirmation_reason = NULL WHERE session_id = ?").run(sid);
}

for (const [idx, sid] of novSessionsPy.entries()) {
  const recs = aiStudentIds.map((stid, si) => ({
    student_id: stid,
    status: si === 4 && idx === 1 ? 'EXCUSED_ABSENCE' : 'PRESENT',
    note: '',
  }));
  expectStatus(await api('PUT', `/sessions/${sid}/attendance`, GV_KHOA, {
    records: recs,
    change_reason: 'Ghi nhận điểm danh cuối buổi',
  }), 200, `attPy:${idx}`);
  expectStatus(await api('POST', `/sessions/${sid}/confirm-log`, GV_KHOA, {
    note: 'Hoàn thành bài thực hành phân tích dữ liệu Python.',
    late_reason: 'Xác nhận tổng hợp kỳ giảng dạy',
  }), 200, `confirmPy:${idx}`);
  await db.prepare("UPDATE sessions SET confirmation_status = 'CONFIRMED', is_late_confirmation = 0, late_confirmation_reason = NULL WHERE session_id = ?").run(sid);
}

// Buổi xác nhận trễ >24h kèm lý do (sesLateConfirmed)
expectStatus(await api('PUT', `/sessions/${sesLateConfirmed}/attendance`, GV_KHOA, {
  records: aiStudentIds.map((stid) => ({ student_id: stid, status: 'PRESENT', note: '' })),
  change_reason: 'Cập nhật sổ điểm danh sau buổi học',
}), 200, 'attPyLate');
expectStatus(await api('POST', `/sessions/${sesLateConfirmed}/confirm-log`, GV_KHOA, {
  note: 'Đã hướng dẫn xong toàn bộ bài tập trực quan hóa.',
  late_reason: 'Bận chấm đề thi cuối kỳ khoa khác nên xác nhận muộn 36 giờ.',
}), 200, 'confirmPyLate');

// Buổi hôm nay bật QR Dynamic Check-in & Minh Anh tự check-in 1 slot mẫu? Wait: học viên cần nhập mã 6 số động -> mở QR sẵn để user thấy mã ngay trên màn hình!
expectStatus(await api('POST', `/sessions/${sesTodayWebQr}/attendance/qr`, GV_HA, {
  duration_minutes: 60,
  late_threshold_minutes: 15,
}), 201, 'openQrToday');

// Phòng học Trực tuyến thật:
// 1. Zoom đã kết thúc trên sesDecZoomPast + Simulate batch participant slices + Sync + Confirm Attendance
await db.prepare('UPDATE sessions SET delivery_mode = ? WHERE session_id = ?').run('ONLINE', sesDecZoomPast);
expectStatus(await api('POST', `/sessions/${sesDecZoomPast}/virtual-room`, GV_HA, {
  creation_mode: 'AUTO_API',
  provider: 'ZOOM',
  room_title: 'WEB201 — Buổi 5: Tối ưu hiệu năng React (Zoom)',
}), 201, 'createZoomPast');
expectStatus(await api('POST', `/sessions/${sesDecZoomPast}/virtual-room/simulate-event`, GV_HA, {
  scenario: 'REALISTIC_CLASSROOM_BATCH',
}), 200, 'simZoomPast');
expectStatus(await api('POST', `/sessions/${sesDecZoomPast}/virtual-attendance/sync`, GV_HA, {}), 200, 'syncZoomPast');
expectStatus(await api('POST', `/sessions/${sesDecZoomPast}/virtual-attendance/confirm`, GV_HA, {
  resolve_unmatched_as_absent: true,
}), 200, 'confirmZoomPast');
expectStatus(await api('POST', `/sessions/${sesDecZoomPast}/confirm-log`, GV_HA, {
  note: 'Hoàn tất buổi giảng trực tuyến qua Zoom và đã đồng bộ điểm danh tự động.',
  late_reason: 'Chốt muộn do chờ tổng hợp log participant Zoom',
}), 200, 'confirmLogZoom');

// 2. Google Meet cho buổi hôm nay (AI-K26-01)
expectStatus(await api('POST', `/sessions/${sesTodayMeet}/virtual-room`, GV_KHOA, {
  mode: 'EXTERNAL_LINK',
  provider: 'GOOGLE_MEET',
  join_url: 'https://meet.google.com/lms-gena-k26',
  room_title: 'GENAI102 — Prompt Engineering & RAG (Google Meet)',
}), 201, 'createMeetToday');

// 3. Microsoft Teams sắp diễn ra (FS-K26-01 ENG301)
expectStatus(await api('POST', `/sessions/${sesFutureTeams}/virtual-room`, GV_NGOC, {
  creation_mode: 'AUTO_API',
  provider: 'MICROSOFT_TEAMS',
  room_title: 'ENG301 — Technical Standup Practice (MS Teams)',
}), 201, 'createTeamsFuture');

// Định mức giờ giảng & Sinh Bảng Tổng hợp Giờ giảng kỳ PREV_MONTH (3 trạng thái: LOCKED, TEACHER_CONFIRMED, PENDING_TEACHER)
expectStatus(await api('PUT', '/teaching-hours/quotas', ADMIN, {
  period_key: PREV_MONTH, instructor_id: '11111111-1111-1111-1111-111111111111', standard_periods: 4, standard_hours: 3, note: 'Định mức chuẩn Trưởng khoa kiêm giảng dạy',
}), 200, 'quotaHa');
expectStatus(await api('PUT', '/teaching-hours/quotas', ADMIN, {
  period_key: PREV_MONTH, instructor_id: 'gv_nam', standard_periods: 4, standard_hours: 3, note: 'Định mức giảng viên cơ hữu Khoa CNPM',
}), 200, 'quotaNam');
expectStatus(await api('PUT', '/teaching-hours/quotas', ADMIN, {
  period_key: PREV_MONTH, instructor_id: 'gv_5002', standard_periods: 4, standard_hours: 3, note: 'Định mức Trưởng khoa Dữ liệu & AI',
}), 200, 'quotaKhoa');

const genTs = expectStatus(await api('POST', '/teaching-hours/timesheets/generate', STAFF, {
  period_month: PREV_MONTH,
}), 201, 'genTimesheets');

for (const ts of (genTs.items || [])) {
  if (ts.instructor_id === '11111111-1111-1111-1111-111111111111') {
    // Quy trình 4 bước đầy đủ -> LOCKED chuyển Tài chính
    expectStatus(await api('POST', `/teaching-hours/timesheets/${ts.id}/teacher-review`, GV_HA, {
      decision: 'CONFIRM', teacher_note: 'Đã đối chiếu đủ 3 buổi dạy chính thức (buổi 3 Thầy Nam dạy thay đã trừ đúng).',
    }), 200, 'tsConfirmHa');
    expectStatus(await api('POST', `/teaching-hours/timesheets/${ts.id}/approve`, STAFF, {
      review_note: 'Khớp nhật ký giảng dạy và sổ điểm danh.',
    }), 200, 'tsApproveHa');
    expectStatus(await api('POST', `/teaching-hours/timesheets/${ts.id}/lock`, ADMIN, {
      finance_batch_code: `FIN-${PREV_MONTH.replace('-', '')}-SE01`,
    }), 200, 'tsLockHa');
  } else if (ts.instructor_id === 'gv_nam') {
    // Đã qua Bước 2 (TEACHER_CONFIRMED) -> chờ Trưởng khoa / Giáo vụ duyệt Bước 3
    expectStatus(await api('POST', `/teaching-hours/timesheets/${ts.id}/teacher-review`, GV_NAM, {
      decision: 'CONFIRM', teacher_note: 'Đã tính đủ 2 buổi BE202 + 1 buổi dạy thay WEB201.',
    }), 200, 'tsConfirmNam');
  }
  // gv_5002 giữ nguyên ở PENDING_TEACHER để giảng viên/admin test thao tác Xác nhận
}

// ============================================================================
// 7. HỌC TẬP TƯƠNG TÁC, STUDIO MODE B, BÀI TẬP, ĐỀ THI, SỔ ĐIỂM & PHÚC KHẢO
// ============================================================================
console.log('[7/8] Học tập Video/Quiz, Lesson Studio Mode B, Bài tập, Đề thi biến thể, Sổ điểm & Phúc khảo...');

// 7.1 Tùy biến giáo án riêng cho lớp FSK2601-WEB201 (Mode B)
const modeBInfo = expectStatus(await api('GET', `/studio/classes/${fsWebCls.id}/lessons/${webL1}`, GV_HA), 200, 'getModeB');
const baseBlkId = modeBInfo.inherited_blocks?.[0]?.id || null;
expectStatus(await api('PUT', `/studio/classes/${fsWebCls.id}/lessons/${webL1}/content`, GV_HA, {
  base_revision: modeBInfo.custom?.revision ?? 1,
  instructor_note: 'Lớp Ca Tối ưu tiên thực hành live coding ngay sau phần Virtual DOM.',
  custom_objectives: 'Áp dụng được React.memo và TypeScript Strict trong bài tập Mini Project.',
  custom_blocks: [
    {
      id: 'blk_mode_b_note',
      block_type: 'callout',
      sort_order: 99,
      anchor_block_id: baseBlkId,
      content: {
        variant: 'exam_tip',
        title: 'Ghi chú riêng cho lớp Ca Tối FSK2601',
        text: 'Các bạn chú ý nộp Mini Project trước 22h Chủ nhật hàng tuần; trợ giảng Minh Quân hỗ trợ debug trực tuyến lúc 21h thứ 4.',
      },
    },
  ],
}), 200, 'putModeB');
expectStatus(await api('POST', `/studio/classes/${fsWebCls.id}/lessons/${webL1}/publish`, GV_HA, {}), 200, 'pubModeB');

// 7.2 Học viên HV2601 & HV2602 hoàn thành Bài 1 & Bài 2 (Video Strict + Video Quiz + Complete)
const webL2 = web201.tree.lessons[1].id;
for (const [sIdx, stuHdr] of [STU1, STU2].entries()) {
  const stuLessonInfo = expectStatus(await api('GET', `/learn/classes/${fsWebCls.id}/lessons/${webL1}`, stuHdr), 200, `getStuL1:${sIdx}`);
  const liveMarkerId = stuLessonInfo.video_markers?.find((m) => m.behavior === 'PAUSE_AND_ASK')?.id || web201.tree.lessons[0].savedMarkerId || 'vm_w1_1';
  expectStatus(await api('PUT', `/learn/classes/${fsWebCls.id}/lessons/${webL1}/video-progress`, stuHdr, {
    block_id: 'w1_v1',
    last_position_sec: 105,
    duration_sec: 120,
    playback_rate: 1,
    is_visible: true,
    segments: [{ start_sec: 0, end_sec: 105, is_visible: true }],
  }), 200, 'vidProg');
  expectStatus(await api('POST', `/learn/classes/${fsWebCls.id}/lessons/${webL1}/video-markers/${liveMarkerId}/submit`, stuHdr, {
    response: { selected_option_id: 'a' },
  }), 200, 'vidMarkerSub');
  expectStatus(await api('POST', `/learn/classes/${fsWebCls.id}/lessons/${webL1}/complete`, stuHdr, {
    answers: { w1_q1: 'a' },
  }), 200, 'completeL1');

  if (sIdx === 0) {
    expectStatus(await api('PUT', `/learn/classes/${fsWebCls.id}/lessons/${webL2}/video-progress`, stuHdr, {
      block_id: 'w2_v1',
      last_position_sec: 130,
      duration_sec: 150,
      playback_rate: 1,
      is_visible: true,
      segments: [{ start_sec: 0, end_sec: 130, is_visible: true }],
    }), 200, 'vidProgL2');
    expectStatus(await api('POST', `/learn/classes/${fsWebCls.id}/lessons/${webL2}/complete`, stuHdr, {}), 200, 'completeL2');
  }
}

// 7.3 Giao 2 Bài tập thật cho FSK2601-WEB201 (1 tự chấm ONLINE_DIRECT + 1 MIXED tự luận chấm tay)
const asgAuto = expectStatus(await api('POST', `/classes/${fsWebCls.id}/assignments`, GV_HA, {
  title: 'Bài tập 1: Kiểm tra Kiến thức Hooks & Strict TypeScript',
  instructions: 'Trả lời 2 câu hỏi kiểm tra trực tuyến nhanh ngay trên hệ thống.',
  submission_type: 'ONLINE_DIRECT',
  max_score: 10,
  open_at: addDays(TODAY, -2) + 'T08:00:00+07:00',
  due_at: addDays(TODAY, 3) + 'T23:59:00+07:00',
  status: 'PUBLISHED',
  attachments: [
    {
      kind: 'INLINE_QUESTION', id: 'asg_q1', question_type: 'SINGLE_CHOICE',
      prompt: 'Hook nào ghi nhớ kết quả tính toán nặng dựa trên dependency array?',
      points: 5, options: [{ id: 'a', text: 'useMemo', is_correct: true }, { id: 'b', text: 'useRef', is_correct: false }],
    },
    {
      kind: 'INLINE_QUESTION', id: 'asg_q2', question_type: 'FILL_BLANK',
      prompt: 'Từ khóa TypeScript thu hẹp kiểu literal không cho mở rộng object là [as const].',
      points: 5, answer_key: { blanks: [{ index: 1, acceptable_answers: ['as const', 'const'] }] },
    },
  ],
}), 201, 'asgAuto');

const asgProject = expectStatus(await api('POST', `/classes/${fsWebCls.id}/assignments`, GV_HA, {
  title: 'Bài tập 2: Đồ án Mini — Giao diện Tra cứu Khóa học React + TypeScript',
  instructions: 'Nộp đường dẫn GitHub Pull Request kèm mô tả kỹ thuật tối ưu render và xử lý lỗi API.',
  submission_type: 'MIXED',
  max_score: 10,
  open_at: addDays(TODAY, -2) + 'T08:00:00+07:00',
  due_at: addDays(TODAY, 6) + 'T23:59:00+07:00',
  status: 'PUBLISHED',
}), 201, 'asgProject');

// Học viên nộp bài + chấm điểm (để lại 1 bài SUBMITTED chờ chấm trên UI + 1 bài đã GRADED + có Sổ điểm)
const subStu1Auto = expectStatus(await api('POST', `/learn/assignments/${asgAuto.id}/submit`, STU1, {
  answers: { asg_q1: { selected_option_id: 'a' }, asg_q2: { blank_answers: ['as const'] } },
}), 200, 'subStu1Auto');
expectStatus(await api('POST', `/learn/assignments/${asgAuto.id}/submit`, STU2, {
  answers: { asg_q1: { selected_option_id: 'a' }, asg_q2: { blank_answers: ['readonly'] } }, // sai câu 2 -> 5đ
}), 200, 'subStu2Auto');

const subStu1Proj = expectStatus(await api('POST', `/learn/assignments/${asgProject.id}/submit`, STU1, {
  submission_text: 'Em đã hoàn thành trang danh sách khóa học kèm debounce search, React.memo và phân trang API.',
  submission_link: 'https://github.com/minhanh-dev/web201-course-explorer',
}), 200, 'subStu1Proj');
expectStatus(await api('POST', `/assignment-submissions/${subStu1Proj.id}/grade`, GV_HA, {
  score: 7.5,
  teacher_feedback: 'Giao diện sạch, có debounce chuẩn; phần xử lý error state cần rõ hơn ở chỗ retry.',
}), 200, 'gradeStu1Proj');

const subStu2Proj = expectStatus(await api('POST', `/learn/assignments/${asgProject.id}/submit`, STU2, {
  submission_text: 'Em hoàn thiện full CRUD khóa học, đã deploy preview và viết test TypeScript strict.',
  submission_link: 'https://github.com/giabao-dev/web201-project',
}), 200, 'subStu2Proj');
expectStatus(await api('POST', `/assignment-submissions/${subStu2Proj.id}/grade`, GV_HA, {
  score: 7.0,
  teacher_feedback: 'Logic tốt, cần bổ sung AbortController cho search.',
}), 200, 'gradeStu2Proj');

expectStatus(await api('POST', `/learn/assignments/${asgProject.id}/submit`, STU3, {
  submission_text: 'Em gửi bài dự án Mini Project React Hooks + Filter.',
  submission_link: 'https://github.com/ngochan-dev/web201-filter',
}), 200, 'subStu3ProjPending'); // Giữ ở SUBMITTED chờ chấm!

// 7.4 Đề kiểm tra Giữa kỳ lớp FSK2601-WEB201 từ Bộ đề chuẩn Kho Đề thi (Question Pool + Shuffle + Có câu tự luận!)
const examMid = expectStatus(await api('POST', `/classes/${fsWebCls.id}/exams`, GV_HA, {
  title: 'Kiểm tra Giữa kỳ WEB201 — Phát triển Web Frontend React & TS',
  description: 'Đề thi chính thức gồm 8 dạng câu hỏi mới, chống trùng lặp và đảo phương án.',
  paper_set_id: psWeb.id,
  blueprint_id: bpWeb.id,
  time_limit_minutes: 45,
  max_attempts: 1,
  pass_score_pct: 50,
  scoring_policy: 'HIGHEST',
  is_randomized_pool: false,
  shuffle_questions: true,
  shuffle_options: true,
  open_at: addDays(TODAY, -1) + 'T08:00:00+07:00',
  close_at: addDays(TODAY, 7) + 'T23:59:00+07:00',
  status: 'PUBLISHED',
}), 201, 'examMidWeb');

// Minh Anh (HV2601) thi xong -> phần tự luận giữ ở PENDING_MANUAL cho giảng viên test hàng chờ chấm bài!
const att1Start = expectStatus(await api('POST', `/learn/exams/${examMid.id}/start`, STU1, {}), 201, 'startExam1');
const ansMap1 = {};
for (const q of att1Start.attempt.questions) {
  if (q.question_type === 'SINGLE_CHOICE' || q.question_type === 'MULTIPLE_CHOICE') {
    ansMap1[q.id] = q.question_type === 'MULTIPLE_CHOICE'
      ? { selected_option_ids: (q.options || []).slice(0, 2).map((o) => o.id) }
      : { selected_option_id: q.options?.[0]?.id };
  } else if (q.question_type === 'TRUE_FALSE') {
    ansMap1[q.id] = { boolean_answer: true };
  } else if (q.question_type === 'ORDERING') {
    ansMap1[q.id] = { ordered_items: ['Kích hoạt setState', 'Chạy lại thân hàm Component', 'Đối chiếu Virtual DOM (Diffing)', 'Cập nhật DOM thật (Commit)', 'Chạy useEffect cleanup & callback'] };
  } else if (q.question_type === 'MATCHING') {
    ansMap1[q.id] = { pairs: [{ left_id: 'L1', right_id: 'R3' }, { left_id: 'L2', right_id: 'R1' }, { left_id: 'L3', right_id: 'R2' }] };
  } else if (q.question_type === 'FILL_BLANK') {
    ansMap1[q.id] = { blank_answers: ['debounce', 'AbortController'] };
  } else if (q.question_type === 'QUESTION_GROUP') {
    ansMap1[q.id] = { children: { cg_web_1: { selected_option_id: 'a' }, cg_web_2: { blank_answers: ['tabular-nums'] } } };
  } else {
    ansMap1[q.id] = { text_answer: 'Nguyên nhân do gọi API nối tiếp sau render; khắc phục bằng Promise.all ở loader.' };
  }
}
expectStatus(await api('POST', `/learn/exam-attempts/${att1Start.attempt.id}/submit`, STU1, { answers: ansMap1 }), 200, 'submitExam1');

const att2Start = expectStatus(await api('POST', `/learn/exams/${examMid.id}/start`, STU2, {}), 201, 'startExam2');
const ansMap2 = {};
for (const q of att2Start.attempt.questions) {
  if (q.question_type === 'SHORT_ANSWER') ansMap2[q.id] = { text_answer: 'Gom fetch song song bằng Promise.all() và preload cache.' };
  else if (q.question_type === 'TRUE_FALSE') ansMap2[q.id] = { boolean_answer: true };
  else if (q.question_type === 'SINGLE_CHOICE') ansMap2[q.id] = { selected_option_id: q.options?.[0]?.id };
}
const sub2 = expectStatus(await api('POST', `/learn/exam-attempts/${att2Start.attempt.id}/submit`, STU2, { answers: ansMap2 }), 200, 'submitExam2');
// Chấm tay câu tự luận cho HV2602 để lên sổ điểm
const essayQ2 = att2Start.attempt.questions.find((q) => q.question_type === 'SHORT_ANSWER');
if (essayQ2) {
  expectStatus(await api('POST', `/exam-attempts/${sub2.attempt.id}/grade`, GV_HA, {
    item_scores: { [essayQ2.id]: 2.5 },
    teacher_feedback: 'Nêu đúng giải pháp Promise.all và caching.',
  }), 200, 'gradeEssay2');
}

// 7.5 Phúc khảo điểm (1 đơn APPROVED cho HV2602 + 1 đơn PENDING cho HV2601)
const appeal2 = expectStatus(await api('POST', '/learn/appeals', STU2, {
  target_type: 'ASSIGNMENT',
  submission_or_attempt_id: subStu2Proj.id,
  requested_score: 8.5,
  reason: 'Em đã bổ sung xử lý AbortController ở commit cuối trước hạn nộp 2 tiếng, kính nhờ Cô xem xét cộng thêm phần xử lý lỗi.',
}), 201, 'appealStu2');
expectStatus(await api('POST', `/appeals/${appeal2.id}/review`, GV_HA, {
  decision: 'APPROVED',
  final_score: 8.5,
  resolution_note: 'Đã kiểm tra lại commit GitHub hợp lệ trước deadline, nâng điểm từ 7.0 lên 8.5.',
}), 200, 'approveAppeal2');

expectStatus(await api('POST', '/learn/appeals', STU1, {
  target_type: 'ASSIGNMENT',
  submission_or_attempt_id: subStu1Proj.id,
  requested_score: 9.0,
  reason: 'Em có bổ sung component RetryErrorState theo góp ý, nhờ Cô xem xét cập nhật điểm dự án.',
}), 201, 'appealStu1Pending');

// ============================================================================
// 8. ĐƠN XIN NGHỈ PHÉP, DIỄN ĐÀN THẢO LUẬN & KIỂM DUYỆT, ĐÁNH DẤU SEED MARKER
// ============================================================================
console.log('[8/8] Tạo Đơn xin nghỉ phép, Diễn đàn thảo luận, Báo cáo vi phạm & Gắn app_meta...');

// Đơn xin nghỉ phép (PENDING, APPROVED, REJECTED)
const futureWebSes = await db.prepare("SELECT session_id FROM sessions WHERE subject_class_id = ? AND scheduled_start_at > ? ORDER BY scheduled_start_at LIMIT 1").get(fsWebCls.id, `${TODAY}T23:59:59+07:00`);
const lvPending = expectStatus(await api('POST', '/learn/leave-requests', STU1, {
  class_id: fsWebCls.id,
  session_id: futureWebSes?.session_id,
  reason_category: 'ACADEMIC_CONFLICT',
  reason: 'Em có lịch bảo vệ đồ án tốt nghiệp tại trường đại học vào tối thứ 6 tuần này.',
  makeup_class_requested: 'Em xin phép xem lại video ghi hình và làm đầy đủ bài thực hành bù.',
}), 201, 'lvPending');

const futureBeSes = await db.prepare("SELECT session_id FROM sessions WHERE subject_class_id = ? AND scheduled_start_at > ? ORDER BY scheduled_start_at LIMIT 1").get(fsBeCls.id, `${TODAY}T23:59:59+07:00`);
const lvApprove = expectStatus(await api('POST', '/learn/leave-requests', STU2, {
  class_id: fsBeCls.id,
  session_id: futureBeSes?.session_id,
  reason_category: 'SICK',
  reason: 'Em bị sốt cao có giấy khám y tế, xin phép nghỉ 1 buổi.',
  makeup_class_requested: 'Xin học bù cùng trợ giảng vào tối thứ 7.',
}), 201, 'lvApprove');
expectStatus(await api('POST', `/leave-requests/${lvApprove.id}/review`, STAFF, {
  decision: 'APPROVED', review_note: 'Đồng ý nghỉ phép có lý do y tế; đã thông báo trợ giảng hỗ trợ bù.',
}), 200, 'reviewLvApprove');

const lvReject = expectStatus(await api('POST', '/learn/leave-requests', STU9, {
  class_id: aiPyCls.id,
  reason_category: 'OTHER',
  reason: 'Xin nghỉ buổi ôn tập tổng hợp cuối tuần.',
  makeup_class_requested: '',
}), 201, 'lvReject');
expectStatus(await api('POST', `/leave-requests/${lvReject.id}/review`, GV_KHOA, {
  decision: 'REJECTED', review_note: 'Buổi ôn tập tổng hợp có phần giải đáp cấu trúc đề thi quan trọng, học viên vui lòng sắp xếp tham gia trực tuyến.',
}), 200, 'reviewLvReject');

// Diễn đàn thảo luận (Threads + Replies + Endorsed Answer + Helpful + Report + Moderate)
const forumWeb = expectStatus(await api('GET', `/classes/${fsWebCls.id}/forum`, GV_HA), 200, 'getForumWeb');
const th1 = expectStatus(await api('POST', `/forums/${forumWeb.forum.id}/threads`, STU1, {
  lesson_id: webL1,
  category: 'QA',
  title: 'Khi nào nên dùng useReducer thay vì nhiều useState trong React Form?',
  body: 'Em đang viết form cấu hình khung chương trình có hơn 10 trường phụ thuộc lẫn nhau. Nhờ Cô Hà và các bạn tư vấn giúp ạ!',
}), 201, 'th1');
const rep1 = expectStatus(await api('POST', `/forum-threads/${th1.id}/replies`, GV_HA, {
  body: 'Khi các trường có quan hệ phụ thuộc phức tạp hoặc nhiều action chuyển trạng thái cùng lúc, `useReducer` kết hợp TypeScript discriminated union sẽ giúp code gọn và dễ test unit hơn rất nhiều.',
}), 201, 'rep1');
expectStatus(await api('POST', `/forum-threads/${th1.id}/moderate`, GV_HA, { action: 'PIN' }), 200, 'pinTh1');
expectStatus(await api('POST', `/forum-replies/${rep1.id}/moderate`, GV_HA, { action: 'ENDORSE' }), 200, 'acceptRep1');
expectStatus(await api('POST', '/forum-helpful', STU2, { target_type: 'REPLY', target_id: rep1.id }), 200, 'helpfulRep1');

const th2 = expectStatus(await api('POST', `/forums/${forumWeb.forum.id}/threads`, STU2, {
  category: 'DISCUSSION',
  title: 'Chia sẻ kinh nghiệm cấu hình ESLint & Vite manualChunks không bị circular dependency',
  body: 'Mình tách `vendor-react` và `chunk-studio` riêng để tối ưu thời gian tải lần đầu xuống dưới 400ms.',
}), 201, 'th2');
expectStatus(await api('POST', '/forum-reports', STU3, {
  target_type: 'THREAD', target_id: th2.id, reason: 'Kiểm tra quy trình báo cáo nội dung cần gắn thẻ chuyên mục phù hợp.',
}), 201, 'repThread2');

// Đặt đầy đủ 6 starter marker + skip_demo_seed để backend không tự ghi đè lại bộ demo Toán 5 cũ
for (const [k, v] of [
  ['skip_demo_seed', '1'],
  ['teaching_seed_v1', NOW_ISO],
  ['studio_seed_v1', NOW_ISO],
  ['virtual_classroom_seed_v1', NOW_ISO],
  ['master_lms_seed_v1', '1'],
  ['training_lifecycle_seed_v1', '1'],
  ['exam_templates_starter_v1', '1'],
]) {
  await db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
}

// Báo cáo tổng hợp số lượng bản ghi vừa tạo
const summaryTables = [
  'departments', 'users', 'rbac_roles', 'department_memberships',
  'courses', 'course_versions', 'course_clos', 'course_prerequisites', 'course_ownership_transfers',
  'topics_cnt', 'chapters', 'lessons', 'lesson_blocks', 'learning_resources',
  'question_bank_items', 'assignment_bank_items', 'exam_blueprints', 'exam_paper_sets', 'exam_paper_variants', 'course_exam_templates',
  'resource_assets', 'resource_workflow_logs',
  'curricula', 'curriculum_plos', 'plo_clo_mappings', 'curriculum_versions', 'certificate_templates',
  'program_cohorts', 'subject_classes', 'class_version_upgrade_logs', 'enrollment_requests',
  'campuses', 'classrooms', 'shift_presets', 'academic_holidays', 'instructor_availabilities', 'sessions',
  'attendance_records', 'attendance_qr_sessions', 'virtual_meeting_rooms', 'virtual_participant_sessions',
  'teaching_log_history', 'teaching_timesheets', 'teaching_timesheet_items',
  'class_lesson_customs', 'class_lesson_blocks', 'lesson_progress', 'video_watch_progress',
  'class_assignments', 'class_assignment_submissions', 'class_exams', 'class_exam_attempts', 'class_gradebook_entries', 'grade_appeals',
  'leave_requests', 'teaching_forums', 'teaching_forum_threads', 'teaching_forum_replies', 'teaching_forum_reports', 'teaching_notifications',
];

console.log('\n--- THỐNG KÊ DỮ LIỆU ĐÃ NẠP ---');
for (const tbl of summaryTables) {
  const realTbl = tbl === 'topics_cnt' ? 'course_topics' : tbl;
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM "${realTbl}"`).get();
  console.log(`  ${realTbl.padEnd(32)}: ${r.n}`);
}
console.log('======================================================================\n');

await db.close?.();
