#!/usr/bin/env node
/**
 * Reset toàn bộ dữ liệu cũ và nạp bộ dữ liệu mới English Plus — Lớp mục tiêu 700 điểm TOEIC.
 *
 * Nguồn dữ liệu: scripts/toeic700/source_data.json (trích xuất từ 2 tệp Excel người dùng cung cấp:
 *   - English_Plus_TOEIC_Rieng.xlsx
 *   - TOEIC_CD03_Ngan_hang_cau_hoi_2_de.xlsx
 * )
 *
 * Chạy local (SQLite):
 *   node scripts/reset-and-seed-toeic700.mjs
 *
 * Chạy trên PostgreSQL (phải truyền rõ --confirm-wipe để tránh xóa nhầm Production):
 *   DATABASE_URL="..." node scripts/reset-and-seed-toeic700.mjs --confirm-wipe
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDbClient } from '../backend/db/client.mjs';
import { hashPasswordScrypt } from '../backend/common/security.mjs';
import { DEFAULT_SHORT_TERM_SETTINGS, DEFAULT_TENANT_ID } from '../backend/organization/tenantSchema.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_PATH = path.join(__dirname, 'toeic700', 'source_data.json');
const DEMO_PASSWORD = process.env.TOEIC_DEMO_PASSWORD || 'Demo@123456';
const CONFIRM_WIPE = process.argv.includes('--confirm-wipe');

const KEEP_TABLES = new Set([
  'rbac_roles',
  'rbac_role_permissions',
  'schema_migrations',
  'workflow_configs',
  'app_meta',
]);

const SEED_MARKERS = [
  ['teaching_seed_v1', new Date().toISOString()],
  ['studio_seed_v1', new Date().toISOString()],
  ['virtual_classroom_seed_v1', new Date().toISOString()],
  ['master_lms_seed_v1', '1'],
  ['exam_templates_starter_v1', '1'],
  ['training_lifecycle_seed_v1', '1'],
  ['toeic700_dataset_v1', new Date().toISOString()],
];

// Deterministic PRNG (Mulberry32) so student profiles & grades are 100% reproducible.
function makeRng(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function slugId(prefix, raw) {
  return `${prefix}_${String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
}

function parseVnDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

function addDaysIsoDate(baseDateStr, offsetDays) {
  const ms = Date.parse(`${baseDateStr}T12:00:00Z`) + offsetDays * 86400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function mapDifficulty(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('rất khó') || s.includes('very_hard')) return 'VERY_HARD';
  if (s.includes('khó') || s.includes('hard')) return 'HARD';
  if (s.includes('dễ') || s.includes('easy')) return 'EASY';
  return 'MEDIUM';
}

function mapRoomType(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('lab') || s.includes('máy tính') || s.includes('thực hành')) return 'COMPUTER_LAB';
  if (s.includes('online') || s.includes('trực tuyến')) return 'ONLINE';
  return 'THEORY_ROOM';
}

function cleanText(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function buildOptions(row) {
  const opts = [];
  for (const key of ['A', 'B', 'C', 'D']) {
    const val = cleanText(row[key]);
    if (val) opts.push({ id: `opt_${key.toLowerCase()}`, label: key, text: val });
  }
  return opts;
}

function correctOptId(ansRaw) {
  const k = cleanText(ansRaw).toUpperCase().replace(/[^A-D]/g, '').slice(0, 1);
  return k ? `opt_${k.toLowerCase()}` : 'opt_a';
}

function parsePartNumber(rawPart, courseCode) {
  const m = String(rawPart ?? '').match(/([1-7])/);
  if (m) return Number(m[1]);
  if (courseCode === 'TOE101') return null; // Foundation Listening
  if (courseCode === 'TOE102') return null; // Foundation Reading
  return null;
}

function skillFromCourseOrPart(courseCode, part) {
  if (part >= 1 && part <= 4) return 'LISTENING';
  if (part >= 5 && part <= 7) return 'READING';
  if (courseCode === 'TOE101') return 'LISTENING';
  if (courseCode === 'TOE102') return 'READING';
  return null;
}

function toeicTarget700Text(s) {
  return cleanText(s)
    .replace(/mục tiêu\s*550\+/gi, 'mục tiêu 700+')
    .replace(/mục tiêu chương trình\s*550\+/gi, 'mục tiêu chương trình 700+')
    .replace(/550\+/g, '700+');
}

const DEAD_YOUTUBE_IDS = new Set([
  'VLCu-v6JByo', 'ajyQpLYSMeQ', '9d7eT6iPBF8', 'CHrLoq1wCM4',
  '1VE_n5Ip6c0', 'AGHinY-1yBM', 'InM9WvAmTU0', '93Qxv1hsqws',
]);

function extractYouTubeId(raw) {
  const m = cleanText(raw).match(/(?:ytimg\.com\/vi\/|youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

function isSafeExternalUrl(raw) {
  const s = cleanText(raw);
  if (!s) return false;
  if (/chatgpt\.com\/library/i.test(s)) return false; // Private auth-gated links cannot play in LMS
  return /^https?:\/\/.+/i.test(s);
}

// 8 realistic TOEIC 700+ students with distinct strengths/weaknesses across Parts 1–7.
const STUDENT_PROFILES = [
  {
    id: 'stu_hv001',
    code: 'HV001',
    email: 'toeic.hv01@example.com',
    fullName: 'Nguyễn Minh Anh',
    // Target ~670–695: strong Listening (P1/P2/P4), weaker P3 inference & P7 multi-passage!
    partAcc: { 1: 0.85, 2: 0.78, 3: 0.62, 4: 0.74, 5: 0.70, 6: 0.66, 7: 0.56 },
    de02Delta: 0.04,
    lessonDoneL: 9,
    lessonDoneR: 7,
    absentLessonsL: ['B07'], // Part 3 inference
    absentLessonsR: ['B10', 'B11'], // Part 7 passages
  },
  {
    id: 'stu_hv002',
    code: 'HV002',
    email: 'toeic.hv02@example.com',
    fullName: 'Trần Gia Huy',
    // Above target ~760–790
    partAcc: { 1: 0.90, 2: 0.82, 3: 0.78, 4: 0.76, 5: 0.78, 6: 0.74, 7: 0.71 },
    de02Delta: 0.03,
    lessonDoneL: 11,
    lessonDoneR: 10,
    absentLessonsL: [],
    absentLessonsR: [],
  },
  {
    id: 'stu_hv003',
    code: 'HV003',
    email: 'toeic.hv03@example.com',
    fullName: 'Lê Thu Trang',
    // ~610–630: grammar P5–P6 & P2 responses need focus
    partAcc: { 1: 0.80, 2: 0.60, 3: 0.68, 4: 0.65, 5: 0.54, 6: 0.52, 7: 0.64 },
    de02Delta: 0.02,
    lessonDoneL: 8,
    lessonDoneR: 6,
    absentLessonsL: ['B05'],
    absentLessonsR: ['B05', 'B07'],
  },
  {
    id: 'stu_hv004',
    code: 'HV004',
    email: 'toeic.hv04@example.com',
    fullName: 'Phạm Đức Anh',
    // ~530–560: foundation needed across L & R
    partAcc: { 1: 0.72, 2: 0.56, 3: 0.50, 4: 0.52, 5: 0.54, 6: 0.50, 7: 0.48 },
    de02Delta: 0.03,
    lessonDoneL: 6,
    lessonDoneR: 5,
    absentLessonsL: ['B03', 'B07'],
    absentLessonsR: ['B04', 'B09'],
  },
  {
    id: 'stu_hv005',
    code: 'HV005',
    email: 'toeic.hv05@example.com',
    fullName: 'Vũ Ngọc Linh',
    // ~720–745: solidly past 700
    partAcc: { 1: 0.88, 2: 0.78, 3: 0.72, 4: 0.70, 5: 0.76, 6: 0.72, 7: 0.68 },
    de02Delta: 0.04,
    lessonDoneL: 10,
    lessonDoneR: 10,
    absentLessonsL: [],
    absentLessonsR: ['B08'],
  },
  {
    id: 'stu_hv006',
    code: 'HV006',
    email: 'toeic.hv06@example.com',
    fullName: 'Đỗ Hoàng Nam',
    // ~655–680: close to target
    partAcc: { 1: 0.82, 2: 0.72, 3: 0.66, 4: 0.64, 5: 0.68, 6: 0.65, 7: 0.62 },
    de02Delta: 0.03,
    lessonDoneL: 9,
    lessonDoneR: 8,
    absentLessonsL: ['B09'],
    absentLessonsR: [],
  },
  {
    id: 'stu_hv007',
    code: 'HV007',
    email: 'toeic.hv07@example.com',
    fullName: 'Bùi Khánh Vy',
    // ~820–855: top student
    partAcc: { 1: 0.94, 2: 0.88, 3: 0.84, 4: 0.82, 5: 0.86, 6: 0.82, 7: 0.80 },
    de02Delta: 0.02,
    lessonDoneL: 12,
    lessonDoneR: 12,
    absentLessonsL: [],
    absentLessonsR: [],
  },
  {
    id: 'stu_hv008',
    code: 'HV008',
    email: 'toeic.hv08@example.com',
    fullName: 'Hoàng Quốc Bảo',
    // ~475–510: high risk, frequent absences
    partAcc: { 1: 0.64, 2: 0.50, 3: 0.44, 4: 0.46, 5: 0.48, 6: 0.45, 7: 0.40 },
    de02Delta: -0.02,
    lessonDoneL: 4,
    lessonDoneR: 3,
    absentLessonsL: ['B04', 'B06', 'B08', 'B10'],
    absentLessonsR: ['B03', 'B06', 'B09', 'B11'],
  },
];

async function wipeAllData(db) {
  if (db.isPg) {
    if (!CONFIRM_WIPE) {
      throw new Error('Phát hiện PostgreSQL! Vui lòng truyền thêm --confirm-wipe để xác nhận xóa toàn bộ dữ liệu cũ.');
    }
    const tables = await db
      .prepare(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`)
      .all();
    const toClear = tables.map((r) => r.tablename).filter((t) => !KEEP_TABLES.has(t));
    if (toClear.length > 0) {
      const quoted = toClear.map((t) => `"${t}"`).join(', ');
      await db.exec(`TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE`);
    }
    console.log(`[wipe] PG truncated ${toClear.length} tables.`);
    return;
  }

  const tables = await db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all();
  const toClear = tables.map((r) => r.name).filter((t) => !KEEP_TABLES.has(t));
  await db.exec('PRAGMA foreign_keys = OFF;');
  try {
    for (const t of toClear) {
      await db.exec(`DELETE FROM "${t}";`);
    }
  } finally {
    await db.exec('PRAGMA foreign_keys = ON;');
  }
  console.log(`[wipe] SQLite cleared ${toClear.length} tables (preserved ${[...KEEP_TABLES].join(', ')}).`);
}

async function main() {
  if (!fs.existsSync(SOURCE_PATH)) {
    throw new Error(`Không tìm thấy ${SOURCE_PATH}`);
  }
  const source = JSON.parse(fs.readFileSync(SOURCE_PATH, 'utf8'));
  const rieng = source.rieng;
  const cd03 = source.cd03;

  const db = createDbClient();
  const now = new Date().toISOString();
  const todayStr = now.slice(0, 10);
  const passwordHash = hashPasswordScrypt(DEMO_PASSWORD);

  console.log(`[seed] DB mode: ${db.isPg ? 'postgres' : 'sqlite'}`);
  await wipeAllData(db);

  // Ensure seed markers stay set so old elementary Toán 5 / Tiếng Việt 5 never re-seeds
  for (const [k, v] of SEED_MARKERS) {
    await db
      .prepare(`INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`)
      .run(k, v);
  }

  // 1. Tenant: English Plus — TOEIC 700+
  await db
    .prepare(
      `INSERT INTO tenants (
         id, code, name, short_name, center_type, contact_email, contact_phone, address,
         timezone, settings_json, max_active_students, is_active, created_at, updated_at
       ) VALUES (?, 'ENGPLUS', 'Trung tâm Anh ngữ English Plus — TOEIC 700+', 'English Plus', 'SHORT_TERM',
                 'daotao@englishplus.edu.vn', '028-3888-7000', 'Cơ sở Chính — Phòng P101–P104 & Lab 01–03',
                 'Asia/Ho_Chi_Minh', ?, 2000, 1, ?, ?)`
    )
    .run(DEFAULT_TENANT_ID, JSON.stringify({ ...DEFAULT_SHORT_TERM_SETTINGS, target_toeic_score: 700 }), now, now);

  // 2. Admin + Root Org + 4 Departments
  const adminId = 'usr_admin_engplus';
  await db
    .prepare(
      `INSERT INTO users (
         id, tenant_id, code, email, full_name, password_hash, roles_json,
         department_id, assigned_course_ids_json, enrolled_subject_class_ids_json,
         token_version, is_active, failed_login_count, locked_until
       ) VALUES (?, ?, 'AD00001', 'admin@lmsplus.edu.vn', 'Quản trị Hệ thống English Plus', ?, '["ADMIN"]', NULL, '[]', '[]', 1, 1, 0, NULL)`
    )
    .run(adminId, DEFAULT_TENANT_ID, passwordHash);
  await db
    .prepare(
      `INSERT INTO user_tenant_memberships (id, user_id, tenant_id, roles_json, is_primary, is_active, created_at, updated_at)
       VALUES (?, ?, ?, '["ADMIN"]', 1, 1, ?, ?)`
    )
    .run('utm_admin', adminId, DEFAULT_TENANT_ID, now, now);

  const rootOrgId = 'dept_engplus_root';
  await db
    .prepare(
      `INSERT INTO departments (id, tenant_id, code, name, parent_id, org_type, head_user_id, description, is_active, created_at, updated_at)
       VALUES (?, ?, 'ENGPLUS', 'Trung tâm Anh ngữ English Plus', NULL, 'CENTER', ?, 'Trung tâm đào tạo tiếng Anh và luyện thi TOEIC mục tiêu 700+.', 1, ?, ?)`
    )
    .run(rootOrgId, DEFAULT_TENANT_ID, adminId, now, now);

  const deptIdByCode = new Map();
  for (const row of rieng['Don vi']) {
    const code = cleanText(row['Mã đơn vị']);
    const id = slugId('dept', code);
    deptIdByCode.set(code, id);
    await db
      .prepare(
        `INSERT INTO departments (id, tenant_id, code, name, parent_id, org_type, head_user_id, description, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'DEPARTMENT', NULL, ?, 1, ?, ?)`
      )
      .run(id, DEFAULT_TENANT_ID, code, cleanText(row['Tên đơn vị']), rootOrgId, cleanText(row['Mô tả']), now, now);
  }

  // 3. 12 Staff from Excel
  const userIdByCode = new Map([['AD00001', adminId]]);
  const userNameByCode = new Map([['AD00001', 'Quản trị Hệ thống English Plus']]);
  for (const row of rieng['Nhan su']) {
    const code = cleanText(row['Mã nhân sự']);
    const id = slugId('usr', code);
    const fullName = cleanText(row['Họ tên']);
    const email = cleanText(row['Email']).toLowerCase();
    const deptCode = cleanText(row['Đơn vị']);
    const deptId = deptIdByCode.get(deptCode) || rootOrgId;
    const isHod = cleanText(row['Vai trò']).toLowerCase().includes('trưởng');
    const roles = isHod ? ['HEAD_OF_DEPARTMENT', 'INSTRUCTOR'] : ['INSTRUCTOR'];
    userIdByCode.set(code, id);
    userNameByCode.set(code, fullName);

    await db
      .prepare(
        `INSERT INTO users (
           id, tenant_id, code, email, full_name, password_hash, roles_json,
           department_id, assigned_course_ids_json, enrolled_subject_class_ids_json,
           token_version, is_active, failed_login_count, locked_until
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', 1, 1, 0, NULL)`
      )
      .run(id, DEFAULT_TENANT_ID, code, email, fullName, passwordHash, JSON.stringify(roles), deptId);

    await db
      .prepare(
        `INSERT INTO user_tenant_memberships (id, user_id, tenant_id, roles_json, is_primary, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, 1, ?, ?)`
      )
      .run(`utm_${id}`, id, DEFAULT_TENANT_ID, JSON.stringify(roles), now, now);

    await db
      .prepare(
        `INSERT INTO department_memberships (id, user_id, department_id, membership_type, position_title, position_code, effective_from, is_active, assigned_by, created_at, updated_at)
         VALUES (?, ?, ?, 'PRIMARY', ?, ?, '2026-09-01', 1, ?, ?, ?)`
      )
      .run(
        `dm_${id}_${deptCode.toLowerCase()}`,
        id,
        deptId,
        isHod ? 'Trưởng bộ môn' : 'Giảng viên',
        isHod ? 'HOD' : 'INSTRUCTOR',
        adminId,
        now,
        now
      );
  }

  for (const row of rieng['Don vi']) {
    const deptCode = cleanText(row['Mã đơn vị']);
    const headCode = cleanText(row['Mã trưởng bộ môn']);
    if (deptIdByCode.has(deptCode) && userIdByCode.has(headCode)) {
      await db
        .prepare(`UPDATE departments SET head_user_id = ? WHERE id = ?`)
        .run(userIdByCode.get(headCode), deptIdByCode.get(deptCode));
    }
  }

  // 4. 8 Demo Students
  for (const stu of STUDENT_PROFILES) {
    userIdByCode.set(stu.code, stu.id);
    userNameByCode.set(stu.code, stu.fullName);
    await db
      .prepare(
        `INSERT INTO users (
           id, tenant_id, code, email, full_name, password_hash, roles_json,
           department_id, assigned_course_ids_json, enrolled_subject_class_ids_json,
           token_version, is_active, failed_login_count, locked_until
         ) VALUES (?, ?, ?, ?, ?, ?, '["STUDENT"]', ?, '[]', '[]', 1, 1, 0, NULL)`
      )
      .run(stu.id, DEFAULT_TENANT_ID, stu.code, stu.email, stu.fullName, passwordHash, deptIdByCode.get('BM-TOEIC') || rootOrgId);
    await db
      .prepare(
        `INSERT INTO user_tenant_memberships (id, user_id, tenant_id, roles_json, is_primary, is_active, created_at, updated_at)
         VALUES (?, ?, ?, '["STUDENT"]', 1, 1, ?, ?)`
      )
      .run(`utm_${stu.id}`, stu.id, DEFAULT_TENANT_ID, now, now);
  }

  // 5. Campus, 7 Classrooms, 3 Shift Presets
  const campusId = 'cmp_engplus_main';
  await db
    .prepare(
      `INSERT INTO campuses (id, tenant_id, code, name, address, open_time, close_time, travel_buffers_json, is_active, created_at)
       VALUES (?, ?, 'CS-ENGPLUS', 'Cơ sở Chính — English Plus', 'Số 12 Nguyễn Thị Minh Khai, TP.HCM', '07:30', '21:30', '{}', 1, ?)`
    )
    .run(campusId, DEFAULT_TENANT_ID, now);

  const roomIdByCode = new Map();
  for (const row of rieng['Phong hoc']) {
    const code = cleanText(row['Mã phòng']);
    const id = slugId('room', code);
    roomIdByCode.set(code, id);
    await db
      .prepare(
        `INSERT INTO classrooms (id, tenant_id, campus_id, code, name, floor, room_type, capacity, equipment_note, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        id,
        DEFAULT_TENANT_ID,
        campusId,
        code,
        cleanText(row['Tên']),
        code.startsWith('LAB') ? 'Tầng 2' : 'Tầng 1',
        mapRoomType(row['Loại']),
        Number(row['Sức chứa'] || 30),
        cleanText(row['Loại']),
        now
      );
  }

  for (let i = 0; i < rieng['Tiet hoc'].length; i++) {
    const row = rieng['Tiet hoc'][i];
    const code = cleanText(row['Mã tiết']);
    await db
      .prepare(
        `INSERT INTO shift_presets (id, tenant_id, code, title, start_time, end_time, periods_count, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        slugId('shift', code),
        DEFAULT_TENANT_ID,
        code,
        `Tiết ${code} (${cleanText(row['Bắt đầu'])}–${cleanText(row['Kết thúc'])})`,
        cleanText(row['Bắt đầu']),
        cleanText(row['Kết thúc']),
        (i + 1) * 10
      );
  }

  // 6. Curriculum CT-TOEIC-2026 (Target 700+ TOEIC)
  const currRow = rieng['Khung chuong trinh'][0];
  const currCode = cleanText(currRow['Mã khung']);
  const currId = 'curr_ct_toeic_2026';
  const currDeptId = deptIdByCode.get(cleanText(currRow['Đơn vị'])) || rootOrgId;
  await db
    .prepare(
      `INSERT INTO curricula (
         id, tenant_id, code, title, description, version, effective_date, department_id, status,
         created_by, created_at, updated_at, program_type, delivery_mode,
         standard_duration_months, standard_duration_text, target_audience, entry_requirements,
         auto_tuition_fee, final_tuition_fee, is_tuition_overridden, graduation_criteria_json,
         lifecycle_status, program_outcome_seq_counter
       ) VALUES (?, ?, ?, 'Luyện thi TOEIC mục tiêu 700+', ?, '2.0', ?, ?, 'ACTIVE',
                 ?, ?, ?, 'INSTRUCTOR_LED', 'HYBRID', 5, '5 tháng',
                 'Sinh viên, người đi làm cần đạt mục tiêu 700+ TOEIC Listening & Reading.',
                 'Có nền tảng tiếng Anh cơ bản (~450–500 TOEIC đầu vào).',
                 7500000, 7500000, 0, ?, 'PUBLISHED', 5)`
    )
    .run(
      currId,
      DEFAULT_TENANT_ID,
      currCode,
      'Chương trình đào tạo English Plus hướng tới mục tiêu 700 điểm TOEIC (Listening & Reading), tích hợp phân tích học tập Learning Intelligence theo từng Part 1–7.',
      parseVnDate(currRow['Ngày hiệu lực']) || '2026-12-07',
      currDeptId,
      adminId,
      now,
      now,
      JSON.stringify({
        pass_all_mandatory: true,
        min_electives_passed: 0,
        min_avg_score: 7,
        min_attendance_pct: 80,
        target_toeic_score: 700,
        extra_requirements: ['Hoàn thành tối thiểu 2 đề luyện tổng hợp Listening & Reading (DE01, DE02).'],
        certificate_template_code: 'CERT-TOEIC-700',
      })
    );

  const currVersionId = 'cv_curr_toeic_v2';
  await db
    .prepare(
      `INSERT INTO curriculum_versions (id, curriculum_id, version_number, version_label, snapshot_json, changelog_note, published_by, published_by_name, published_at, status)
       VALUES (?, ?, 2, 'v2.0 — Mục tiêu 700+', ?, 'Cập nhật mục tiêu đầu ra TOEIC 700+ và tích hợp ngân hàng CD03 (DE01 & DE02).', ?, 'Quản trị Hệ thống English Plus', ?, 'PUBLISHED')`
    )
    .run(currVersionId, currId, JSON.stringify({ code: currCode, target_score: 700 }), adminId, now);
  await db
    .prepare(`UPDATE curricula SET published_version_id = ? WHERE id = ?`)
    .run(currVersionId, currId);

  const stageIdByCode = new Map();
  for (let i = 0; i < rieng['Giai doan'].length; i++) {
    const row = rieng['Giai doan'][i];
    const code = cleanText(row['Mã giai đoạn']);
    const id = slugId('stg', code);
    stageIdByCode.set(code, id);
    await db
      .prepare(
        `INSERT INTO curriculum_stages (id, curriculum_id, code, title, stage_type, sort_order, created_at)
         VALUES (?, ?, ?, ?, 'PHASE', ?, ?)`
      )
      .run(id, currId, code, cleanText(row['Tên']), (i + 1) * 10, now);
  }

  const ploIdByCode = new Map();
  for (let i = 0; i < rieng['PLO'].length; i++) {
    const row = rieng['PLO'][i];
    const code = cleanText(row['Mã PLO']);
    const id = slugId('plo', code);
    ploIdByCode.set(code, id);
    await db
      .prepare(
        `INSERT INTO curriculum_plos (id, curriculum_id, curriculum_version_id, code, title, description, assessment_level, evidence, sort_order, created_at, updated_at, aggregation_rule, is_required, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ALL', 1, 'ACTIVE')`
      )
      .run(
        id,
        currId,
        currVersionId,
        code,
        toeicTarget700Text(row['Tên']),
        toeicTarget700Text(row['Mô tả']),
        cleanText(row['Mức độ'] || 'Đạt chuẩn 700+'),
        toeicTarget700Text(row['Minh chứng']),
        (i + 1) * 10,
        now,
        now
      );
  }

  // 7. 3 Courses (SKL101, TOE101, TOE102)
  const courseIdByCode = new Map();
  const courseTitleByCode = new Map();
  const courseVersionIdByCode = new Map();
  for (const row of rieng['Mon hoc']) {
    const code = cleanText(row['Mã môn']);
    const id = slugId('crs', code);
    const title = cleanText(row['Tên môn']);
    courseIdByCode.set(code, id);
    courseTitleByCode.set(code, title);
    const deptCode = cleanText(row['Đơn vị quản lý']);
    const deptId = deptIdByCode.get(deptCode) || rootOrgId;
    const deptName = rieng['Don vi'].find((d) => cleanText(d['Mã đơn vị']) === deptCode)?.['Tên đơn vị'] || deptCode;
    const gvCode = cleanText(row['GV chính']);
    const coGvCode = cleanText(row['GV phối hợp']);
    const gvId = userIdByCode.get(gvCode) || adminId;
    const gvName = userNameByCode.get(gvCode) || 'Giảng viên';
    const coIds = userIdByCode.has(coGvCode) ? [userIdByCode.get(coGvCode)] : [];

    await db
      .prepare(
        `INSERT INTO courses (
           id, tenant_id, code, title, instructor_id, instructor_name, department_id, department_name,
           chapters_count, lessons_count, progress_pct, enrollment_policy, enrollment_status,
           is_assigned_to_student, updated_at, description, subject, objectives, target_audience,
           prerequisites, intro, status, created_by, created_at, co_instructor_ids_json,
           reference_tuition_fee, theory_periods, practice_periods, self_study_periods,
           minutes_per_period, required_room_type, grading_scale, pass_score,
           exam_conditions_json, lifecycle_status, version_code, outcome_seq_counter
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 'ASSIGNED_ONLY', 'NOT_ENROLLED', 0, ?, ?, ?, ?, ?, ?, ?, 'PUBLISHED', ?, ?, ?, ?, ?, ?, ?, 45, ?, 10, 5, ?, 'PUBLISHED', 'v2026.2', 5)`
      )
      .run(
        id,
        DEFAULT_TENANT_ID,
        code,
        title,
        gvId,
        gvName,
        deptId,
        cleanText(deptName),
        now,
        toeicTarget700Text(row['Mô tả mục tiêu']),
        code === 'TOE101' ? 'TOEIC Listening' : code === 'TOE102' ? 'TOEIC Reading' : 'English Skills',
        toeicTarget700Text(row['Chuẩn đầu ra chung']),
        toeicTarget700Text(row['Đối tượng']),
        cleanText(row['Tiên quyết']) === 'Không có' ? '' : cleanText(row['Tiên quyết']),
        code === 'TOE101'
          ? 'Môn Listening thuộc chương trình TOEIC mục tiêu 700+ (Part 1–4). Được phân tích tự động trong Learning Intelligence.'
          : code === 'TOE102'
            ? 'Môn Reading thuộc chương trình TOEIC mục tiêu 700+ (Part 5–7). Được phân tích tự động trong Learning Intelligence.'
            : 'Môn bổ trợ phản xạ Nghe – Nói nền tảng (không tính vào điểm TOEIC 2 kỹ năng L&R).',
        adminId,
        now,
        JSON.stringify(coIds),
        Number(row['Học phí VNĐ'] || 2500000),
        Number(row['LT'] || 15),
        Number(row['TH'] || 30),
        Number(row['Tự học'] || 15),
        mapRoomType(row['Loại phòng']),
        JSON.stringify({ min_attendance_pct: 80, require_all_mandatory_assignments: true, target_toeic_score: 700 })
      );

    // Assign course to instructor's assigned_course_ids_json
    const currentAssigned = await db.prepare('SELECT assigned_course_ids_json FROM users WHERE id = ?').get(gvId);
    const assignedArr = JSON.parse(currentAssigned?.assigned_course_ids_json || '[]');
    if (!assignedArr.includes(id)) {
      assignedArr.push(id);
      await db.prepare('UPDATE users SET assigned_course_ids_json = ? WHERE id = ?').run(JSON.stringify(assignedArr), gvId);
    }

    const cvId = `cv_${code.toLowerCase()}_v2`;
    courseVersionIdByCode.set(code, cvId);
    await db
      .prepare(
        `INSERT INTO course_versions (id, course_id, version_number, version_label, status, snapshot_json, changelog_note, published_by, published_by_name, published_at)
         VALUES (?, ?, 2, 'v2026.2 (TOEIC 700+)', 'PUBLISHED', '{}', 'Phiên bản TOEIC 700+ tích hợp CD03 DE01/DE02.', ?, 'Quản trị Hệ thống English Plus', ?)`
      )
      .run(cvId, id, adminId, now);
    await db.prepare('UPDATE courses SET published_version_id = ? WHERE id = ?').run(cvId, id);
  }

  for (let i = 0; i < rieng['Mon trong khung'].length; i++) {
    const row = rieng['Mon trong khung'][i];
    const courseCode = cleanText(row['Mã môn']);
    const stageCode = cleanText(row['Giai doan']);
    const isMand = cleanText(row['Phân loại']).toLowerCase().includes('bắt buộc') ? 1 : 0;
    const mRow = rieng['Mon hoc'].find((m) => cleanText(m['Mã môn']) === courseCode);
    const totalP = Number(mRow?.['Tổng tiết'] || 60);
    await db
      .prepare(
        `INSERT INTO curriculum_subjects (id, curriculum_id, course_id, semester_order, sort_order, planned_periods, planned_hours, is_mandatory, note, created_at, stage_id, prerequisite_course_ids_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `cs_${courseCode.toLowerCase()}`,
        currId,
        courseIdByCode.get(courseCode),
        stageCode === 'GD1' ? 1 : 2,
        (i + 1) * 10,
        totalP,
        Math.round(totalP * 0.75 * 10) / 10,
        isMand,
        cleanText(row['Phân loại']),
        now,
        stageIdByCode.get(stageCode) || null,
        courseCode === 'SKL101' ? '[]' : JSON.stringify([courseIdByCode.get('SKL101')])
      );
  }

  // CLOs & CLO–PLO mappings
  const cloIdByKey = new Map();
  for (let i = 0; i < rieng['CLO'].length; i++) {
    const row = rieng['CLO'][i];
    const courseCode = cleanText(row['Mã môn']);
    const cloCode = cleanText(row['Mã CLO (tham chiếu)']);
    const id = `clo_${courseCode.toLowerCase()}_${cloCode.toLowerCase()}`;
    cloIdByKey.set(`${courseCode}:${cloCode}`, id);
    const isScore = cleanText(row['Phương thức đánh giá']).toLowerCase().includes('điểm') || cleanText(row['Phương thức đánh giá']).toLowerCase().includes('score');
    await db
      .prepare(
        `INSERT INTO course_clos (id, course_id, course_version_id, code, title, description, bloom_level, assessment_level, evidence, sort_order, created_at, updated_at, eval_method, pass_threshold_pct, is_required, status)
         VALUES (?, ?, ?, ?, ?, ?, 'APPLY', ?, ?, ?, ?, ?, ?, ?, 1, 'ACTIVE')`
      )
      .run(
        id,
        courseIdByCode.get(courseCode),
        courseVersionIdByCode.get(courseCode),
        cloCode,
        toeicTarget700Text(row['Tên chuẩn đầu ra']),
        toeicTarget700Text(row['Mô tả chi tiết'] || row['Tên chuẩn đầu ra']),
        cleanText(row['Nhóm chuẩn đầu ra'] || 'Chuẩn 700+'),
        cleanText(row['Phương thức đánh giá'] || 'SCORE'),
        (i + 1) * 10,
        now,
        now,
        isScore ? 'SCORE' : 'INSTRUCTOR',
        Number(row['Ngưỡng đạt (%)'] || 70)
      );
  }

  for (let i = 0; i < rieng['Lien ket CLO PLO'].length; i++) {
    const row = rieng['Lien ket CLO PLO'][i];
    const courseCode = cleanText(row['Mã môn']);
    const cloCode = cleanText(row['CLO']);
    const ploCode = cleanText(row['PLO']);
    const cloId = cloIdByKey.get(`${courseCode}:${cloCode}`);
    const ploId = ploIdByCode.get(ploCode);
    if (!cloId || !ploId) continue;
    await db
      .prepare(
        `INSERT INTO plo_clo_mappings (id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id, mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'AUTO', ?, ?)`
      )
      .run(
        `pcm_${i + 1}`,
        currId,
        currVersionId,
        ploId,
        courseIdByCode.get(courseCode),
        courseVersionIdByCode.get(courseCode),
        cloId,
        cleanText(row['Mức'] || 'M'),
        cleanText(row['Minh chứng'] || 'Bài kiểm tra & luyện tập'),
        now,
        now
      );
  }

  // 8. Topics, Chapters, Lessons, Lesson Blocks, Wiki, Resources, Assignments
  const topicIdByKey = new Map();
  const chapterIdByKey = new Map();
  const chapterTopicByKey = new Map();
  const lessonIdByKey = new Map();
  const lessonMetaById = new Map();

  for (let i = 0; i < rieng['Chu de Chuong'].length; i++) {
    const row = rieng['Chu de Chuong'][i];
    const courseCode = cleanText(row['Mã môn']);
    const itemCode = cleanText(row['Mã mục']);
    const level = cleanText(row['Cấp']);
    const courseId = courseIdByCode.get(courseCode);
    if (level.toLowerCase().includes('chủ đề')) {
      const id = `top_${courseCode.toLowerCase()}_${itemCode.toLowerCase()}`;
      topicIdByKey.set(`${courseCode}:${itemCode}`, id);
      await db
        .prepare(
          `INSERT INTO course_topics (id, course_id, code, title, description, sort_order, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'PUBLISHED', ?, ?)`
        )
        .run(id, courseId, itemCode, cleanText(row['Tên']), `${courseCode} — ${cleanText(row['Tên'])}`, (i + 1) * 10, now, now);
    } else {
      const parentCode = cleanText(row['Mã cha']);
      const topicId = topicIdByKey.get(`${courseCode}:${parentCode}`) || null;
      const id = `ch_${courseCode.toLowerCase()}_${itemCode.toLowerCase()}`;
      chapterIdByKey.set(`${courseCode}:${itemCode}`, id);
      chapterTopicByKey.set(`${courseCode}:${itemCode}`, topicId);
      await db
        .prepare(
          `INSERT INTO chapters (id, subject_class_id, code, title, progress_pct, course_id, description, sort_order, status, updated_at, topic_id)
           VALUES (?, ?, ?, ?, 0, ?, ?, ?, 'PUBLISHED', ?, ?)`
        )
        .run(id, courseId, itemCode, cleanText(row['Tên']), courseId, `${courseCode} — ${cleanText(row['Tên'])}`, (i + 1) * 10, now, topicId);
    }
  }

  // Ensure CD03 topic & chapter exist for TOE101 & TOE102 (from CD03 Excel)
  for (const cCode of ['TOE101', 'TOE102']) {
    const courseId = courseIdByCode.get(cCode);
    const tKey = `${cCode}:CD03`;
    if (!topicIdByKey.has(tKey)) {
      const tId = `top_${cCode.toLowerCase()}_cd03`;
      topicIdByKey.set(tKey, tId);
      await db
        .prepare(`INSERT INTO course_topics (id, course_id, code, title, description, sort_order, status, created_at, updated_at) VALUES (?, ?, 'CD03', 'Luyện đề tổng hợp TOEIC', 'Ngân hàng đề luyện tổng hợp DE01 & DE02 theo cấu trúc TOEIC chuẩn.', 90, 'PUBLISHED', ?, ?)`)
        .run(tId, courseId, now, now);
    }
    const chKey = `${cCode}:CH06`;
    if (!chapterIdByKey.has(chKey)) {
      const chId = `ch_${cCode.toLowerCase()}_ch06`;
      chapterIdByKey.set(chKey, chId);
      chapterTopicByKey.set(chKey, topicIdByKey.get(tKey));
      await db
        .prepare(`INSERT INTO chapters (id, subject_class_id, code, title, progress_pct, course_id, description, sort_order, status, updated_at, topic_id) VALUES (?, ?, 'CH06', 'Đề luyện tổng hợp CD03 (DE01 & DE02)', 0, ?, '2 bộ đề đầy đủ 100 câu Listening + 100 câu Reading.', 90, 'PUBLISHED', ?, ?)`)
        .run(chId, courseId, courseId, now, topicIdByKey.get(tKey));
    }
  }

  // Lessons
  const lessonCfgMap = new Map();
  for (const cfg of rieng['Cau hinh bai hoc'] || []) {
    lessonCfgMap.set(`${cleanText(cfg['Mã môn'])}:${cleanText(cfg['Bài'])}`, cfg);
  }
  const lessonCountByCourse = new Map();
  for (let i = 0; i < rieng['Bai hoc'].length; i++) {
    const row = rieng['Bai hoc'][i];
    const courseCode = cleanText(row['Mã môn']);
    const chCode = cleanText(row['Chương']);
    const bCode = cleanText(row['Bài']);
    const id = `les_${courseCode.toLowerCase()}_${bCode.toLowerCase()}`;
    const chId = chapterIdByKey.get(`${courseCode}:${chCode}`);
    if (!chId) continue;
    const cfg = lessonCfgMap.get(`${courseCode}:${bCode}`);
    const durMin = Number(cfg?.['Phút'] || Number(row['Tổng tiết'] || 2) * 45);
    lessonIdByKey.set(`${courseCode}:${bCode}`, id);
    lessonMetaById.set(id, { courseCode, bCode, chCode, chId, topicId: chapterTopicByKey.get(`${courseCode}:${chCode}`) || null, title: cleanText(row['Tên bài']) });
    lessonCountByCourse.set(courseCode, (lessonCountByCourse.get(courseCode) || 0) + 1);

    await db
      .prepare(
        `INSERT INTO lessons (
           id, chapter_id, code, title, duration_minutes, status, unlock_condition_text,
           required_video_pct, require_quick_check, last_video_position_sec, total_video_seconds,
           quick_check_passed, working_draft_revision, published_version, description, objectives,
           sort_order, publish_status, published_at, updated_at, completion_rule,
           min_video_watch_pct, require_video_quizzes, theory_periods, practice_periods, self_study_periods
         ) VALUES (?, ?, ?, ?, ?, 'IN_PROGRESS', NULL, 75, 0, 0, ?, 0, 1, 1, ?, ?, ?, 'PUBLISHED', ?, ?, 'VIEW_ONLY', 75, 0, ?, ?, ?)`
      )
      .run(
        id,
        chId,
        bCode,
        cleanText(row['Tên bài']),
        durMin,
        Math.max(300, durMin * 45),
        cleanText(row['Nội dung tóm tắt']),
        cleanText(cfg?.['Mục tiêu'] || row['Nội dung tóm tắt']),
        (i + 1) * 10,
        now,
        now,
        Number(row['LT'] || 1),
        Number(row['TH'] || 1),
        Number(row['Tự học'] || 0)
      );
  }

  for (const [cCode, cId] of courseIdByCode.entries()) {
    const chCount = [...chapterIdByKey.keys()].filter((k) => k.startsWith(`${cCode}:`)).length;
    const lCount = lessonCountByCourse.get(cCode) || 0;
    await db
      .prepare('UPDATE courses SET chapters_count = ?, lessons_count = ? WHERE id = ?')
      .run(chCount, lCount, cId);
  }

  // Lesson blocks from Noi dung block (mapped cleanly to schema v1.2)
  const blocksByLesson = new Map();
  for (const row of rieng['Noi dung block'] || []) {
    const key = `${cleanText(row['Mã môn'])}:${cleanText(row['Bài'])}`;
    if (!blocksByLesson.has(key)) blocksByLesson.set(key, []);
    blocksByLesson.get(key).push(row);
  }
  let blockSeq = 1;
  for (const [key, list] of blocksByLesson.entries()) {
    const lessonId = lessonIdByKey.get(key);
    if (!lessonId) continue;
    list.sort((a, b) => Number(a['Thứ tự'] || 0) - Number(b['Thứ tự'] || 0));
    let sortOrder = 1;
    for (const row of list) {
      const rawType = cleanText(row['Loại block']);
      const title = cleanText(row['Tiêu đề']);
      const text = cleanText(row['Nội dung']);
      const url = cleanText(row['URL']);
      let blockType = 'paragraph';
      let content = { text: text || title };
      if (rawType === 'Tiêu đề mục') {
        blockType = 'heading';
        content = { level: 2, text: title || text };
      } else if (rawType === 'Đoạn văn bản') {
        if (/mục tiêu|lưu ý|tóm tắt|mẹo/i.test(title)) {
          blockType = 'callout';
          content = { variant: /mục tiêu/i.test(title) ? 'learning_objective' : 'note', title, text: text || title };
        } else {
          blockType = 'paragraph';
          content = { text: title ? `**${title}**\n${text}` : text };
        }
      } else if (rawType === 'Liên kết ngoài' && isSafeExternalUrl(url)) {
        blockType = 'link';
        content = { url, title: title || url, description: text };
      } else if (rawType === 'Video & Quiz' && isSafeExternalUrl(url) && /youtu/i.test(url)) {
        const vid = extractYouTubeId(url);
        if (vid && DEAD_YOUTUBE_IDS.has(vid)) {
          blockType = 'callout';
          content = {
            variant: 'note',
            title: title || 'Video bài giảng tham khảo (chờ cập nhật liên kết)',
            text: `${text ? `${text}\n` : ''}Liên kết YouTube cũ trong tệp giáo trình không còn khả dụng. Giảng viên vui lòng cập nhật video thay thế.`,
          };
        } else {
          blockType = 'youtube';
          content = { url, title: title || 'Video bài giảng tham khảo', caption: text };
        }
      } else if (rawType === 'Hình ảnh' && isSafeExternalUrl(url)) {
        const vid = extractYouTubeId(url);
        if (vid && DEAD_YOUTUBE_IDS.has(vid)) {
          continue;
        }
        blockType = 'image';
        content = { url, alt: title || 'Minh họa bài học', caption: text };
      } else {
        blockType = 'callout';
        content = { variant: 'exam_tip', title: title || rawType, text: text || cleanText(row['Ghi chú']) };
      }
      await db
        .prepare(`INSERT INTO lesson_blocks (id, lesson_id, schema_version, block_type, sort_order, status, content_json) VALUES (?, ?, '1.2', ?, ?, 'ACTIVE', ?)`)
        .run(`blk_${blockSeq++}`, lessonId, blockType, sortOrder++, JSON.stringify(content));
    }
  }

  // Seed TOEIC glossary terms into wiki_terms (also ensures server startup recognizes seeded dataset)
  const toeicWikiTerms = [
    {
      id: 'wt_toeic_paraphrase',
      canonical_name: 'Paraphrase (Diễn đạt tương đương)',
      aliases: ['Synonyms', 'Restatement'],
      subject_context: 'TOEIC Listening & Reading (TOE101 / TOE102)',
      short_definition: 'Kỹ thuật diễn đạt lại cùng một ý bằng từ vựng hoặc cấu trúc khác — chìa khóa xử lý câu hỏi đúng trong Part 3, 4 và Part 7.',
      formula_or_example: 'Audio: "postpone the meeting" → Đáp án: "reschedule the appointment".',
    },
    {
      id: 'wt_toeic_distractor',
      canonical_name: 'Distractor (Bẫy nhiễu TOEIC)',
      aliases: ['Trap Answer', 'Similar Sound'],
      subject_context: 'TOEIC Listening & Reading (TOE101 / TOE102)',
      short_definition: 'Phương án lặp lại đúng từ khóa hoặc âm tương tự nhưng sai nghĩa/sai thời gian/sai người thực hiện hành động.',
      formula_or_example: 'Part 2 hay dùng bẫy lặp từ: "When does the train leave?" → loại câu chứa từ "train" nhưng trả lời sai dạng.',
    },
    {
      id: 'wt_toeic_inference',
      canonical_name: 'Inference (Suy luận từ ngữ cảnh)',
      aliases: ['Implied Meaning', 'Reading Between the Lines'],
      subject_context: 'TOEIC Listening & Reading (TOE101 / TOE102)',
      short_definition: 'Câu hỏi không nêu trực tiếp đáp án mà yêu cầu ghép nhiều manh mối về vai trò người nói, mục đích văn bản hoặc hành động tiếp theo.',
      formula_or_example: 'Dấu hiệu câu hỏi: "What is implied about...?", "What will the woman probably do next?".',
    },
    {
      id: 'wt_toeic_wordform',
      canonical_name: 'Word Form (Từ loại trong Part 5–6)',
      aliases: ['Parts of Speech', 'POS'],
      subject_context: 'TOEIC Reading (TOE102)',
      short_definition: 'Xác định chỗ trống cần danh từ, động từ, tính từ hay trạng từ dựa vào hậu tố và cấu trúc đứng trước/sau khoảng trống.',
      formula_or_example: 'Sau mạo từ + tính từ → danh từ (e.g., "a thorough review").',
    },
    {
      id: 'wt_toeic_skimming',
      canonical_name: 'Skimming & Scanning (Đọc lướt & Quét ý)',
      aliases: ['Fast Reading'],
      subject_context: 'TOEIC Reading (TOE102)',
      short_definition: 'Skimming nắm ý chính/mục đích toàn văn bản; Scanning định vị nhanh tên riêng, ngày tháng, con số và điều khoản trong Part 7.',
      formula_or_example: 'Đọc câu hỏi trước → quét từ khóa cố định (tên, ngày, giá tiền) → đối chiếu đoạn liên kết.',
    },
  ];
  for (const wt of toeicWikiTerms) {
    await db
      .prepare(
        `INSERT INTO wiki_terms (id, canonical_name, aliases_json, subject_context, short_definition, formula_or_example, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(wt.id, wt.canonical_name, JSON.stringify(wt.aliases), wt.subject_context, wt.short_definition, wt.formula_or_example, now);
  }

  // Wiki pages
  let wikiSeq = 1;
  for (const row of rieng['Wiki'] || []) {
    const courseCode = cleanText(row['Mã môn']);
    const bCode = cleanText(row['Bài']);
    const courseId = courseIdByCode.get(courseCode);
    const lessonId = lessonIdByKey.get(`${courseCode}:${bCode}`) || null;
    const meta = lessonId ? lessonMetaById.get(lessonId) : null;
    if (!courseId) continue;
    const title = cleanText(row['Tiêu đề']);
    const slug = `${courseCode.toLowerCase()}-${bCode.toLowerCase()}-${wikiSeq}`;
    await db
      .prepare(
        `INSERT INTO course_wiki_pages (id, course_id, topic_id, chapter_id, lesson_id, slug, title, summary, content_markdown, tags_json, related_page_ids_json, status, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'PUBLISHED', ?, ?, ?, ?)`
      )
      .run(
        `wiki_${wikiSeq++}`,
        courseId,
        meta?.topicId || null,
        meta?.chId || null,
        lessonId,
        slug,
        title,
        cleanText(row['Tóm tắt']),
        cleanText(row['Nội dung Markdown'] || row['Tóm tắt']),
        JSON.stringify(cleanText(row['Từ khóa']).split(/[,;]/).map((s) => s.trim()).filter(Boolean)),
        adminId,
        adminId,
        now,
        now
      );
  }

  // Learning resources
  let resSeq = 1;
  for (const row of rieng['Tai lieu'] || []) {
    const courseCode = cleanText(row['Mã môn']);
    const bCode = cleanText(row['Bài']);
    const courseId = courseIdByCode.get(courseCode);
    const lessonId = lessonIdByKey.get(`${courseCode}:${bCode}`) || null;
    const meta = lessonId ? lessonMetaById.get(lessonId) : null;
    if (!courseId) continue;
    const url = isSafeExternalUrl(row['URL tài liệu']) ? cleanText(row['URL tài liệu']) : `https://englishplus.edu.vn/resources/${cleanText(row['Mã tài liệu']).toLowerCase()}`;
    await db
      .prepare(
        `INSERT INTO learning_resources (id, course_id, class_id, title, description, visibility, resource_type, storage_provider, storage_key, status, processing_status, created_by, created_at, updated_at, topic_id, chapter_id, lesson_id, usage_type, tags_json, bank_scope, workflow_status, current_version)
         VALUES (?, ?, NULL, ?, ?, 'ENROLLED', 'LINK', 'EXTERNAL_URL', ?, 'READY', 'READY', ?, ?, ?, ?, ?, ?, 'MANDATORY', ?, 'TEACHING_BANK', 'OFFICIAL', 1)`
      )
      .run(
        `res_${resSeq++}`,
        courseId,
        cleanText(row['Tên']),
        cleanText(row['Nội dung']),
        url,
        adminId,
        now,
        now,
        meta?.topicId || null,
        meta?.chId || null,
        lessonId,
        JSON.stringify([courseCode, bCode, 'TOEIC'])
      );
  }

  // Assignment bank items
  let asgnSeq = 1;
  for (const row of rieng['Bai tap'] || []) {
    const courseCode = cleanText(row['Mã môn']);
    const bCode = cleanText(row['Bài']);
    const courseId = courseIdByCode.get(courseCode);
    const lessonId = lessonIdByKey.get(`${courseCode}:${bCode}`) || null;
    const meta = lessonId ? lessonMetaById.get(lessonId) : null;
    if (!courseId) continue;
    await db
      .prepare(
        `INSERT INTO assignment_bank_items (id, course_id, topic_id, chapter_id, lesson_id, title, description, instructions, submission_type, max_score, max_attempts, allow_resubmit, rubric_json, attachments_json, tags_json, status, created_by, created_at, updated_at, relative_due_days, is_mandatory, bank_scope, workflow_status, current_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'MIXED', ?, ?, 1, '[]', '[]', ?, 'ACTIVE', ?, ?, ?, ?, 1, 'TEACHING_BANK', 'OFFICIAL', 1)`
      )
      .run(
        `asg_${asgnSeq++}`,
        courseId,
        meta?.topicId || null,
        meta?.chId || null,
        lessonId,
        cleanText(row['Tên']),
        cleanText(row['Yêu cầu']),
        cleanText(row['Yêu cầu']),
        Number(row['Điểm tối đa'] || 10),
        Number(row['Số lần nộp'] || 2),
        JSON.stringify([courseCode, bCode, 'TOEIC']),
        adminId,
        now,
        now,
        Number(row['Hạn nộp ngày'] || 7)
      );
  }

  // 9. Build TOEIC skill lookup from TOEIC Ky nang sheet
  const skillByQCode = new Map();
  for (const row of rieng['TOEIC Ky nang'] || []) {
    const qc = cleanText(row['Mã câu hỏi']);
    if (!qc) continue;
    skillByQCode.set(qc, {
      skillCode: cleanText(row['Mã kỹ năng']),
      part: parsePartNumber(row['Part'], cleanText(row['Mã môn'])),
      skillName: cleanText(row['Tên kỹ năng']),
    });
  }

  // 10. Question Bank: ALL RIENG (singles + groups) AND ALL CD03 (singles + groups)
  const qBankByCode = new Map(); // bank code -> { id, courseCode, questionType, spec, part, skill, skillCode }

  const insertBankItem = async ({
    id, code, courseCode, topicId, chapterId, lessonId, questionType, prompt,
    options, answerKey, points, explanation, difficulty, tags, childQuestions, metadata, bankScope,
  }) => {
    const courseId = courseIdByCode.get(courseCode);
    if (!courseId) return null;
    await db
      .prepare(
        `INSERT INTO question_bank_items (
           id, course_id, subject, question_type, prompt, options_json, answer_key_json,
           points, explanation, correct_feedback, wrong_feedback, difficulty, tags_json,
           created_by, created_at, updated_at, deleted_at, topic_id, chapter_id, lesson_id,
           bank_scope, workflow_status, bloom_level, current_version, usage_count,
           response_count, correct_count, actual_difficulty, child_questions_json, metadata_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 'OFFICIAL', 'APPLY', 1, 0, 0, 0, NULL, ?, ?)`
      )
      .run(
        id,
        courseId,
        courseCode === 'TOE101' ? 'TOEIC Listening' : courseCode === 'TOE102' ? 'TOEIC Reading' : 'English Skills',
        questionType,
        prompt,
        JSON.stringify(options || []),
        JSON.stringify(answerKey || {}),
        Number(points || 1),
        explanation || '',
        difficulty || 'MEDIUM',
        JSON.stringify(tags || []),
        adminId,
        now,
        now,
        topicId || null,
        chapterId || null,
        lessonId || null,
        bankScope || 'EXAM_BANK',
        JSON.stringify(childQuestions || []),
        JSON.stringify(metadata || {})
      );

    const spec = {
      id,
      code,
      question_type: questionType,
      prompt,
      options: options || [],
      answer_key: answerKey || {},
      points: Number(points || 1),
      explanation: explanation || '',
      difficulty: difficulty || 'MEDIUM',
      tags: tags || [],
      metadata: metadata || {},
      ...(Array.isArray(childQuestions) && childQuestions.length > 0 ? { child_questions: childQuestions } : {}),
    };
    const rec = {
      id,
      code,
      courseCode,
      questionType,
      spec,
      part: metadata?.toeic_part ?? null,
      skill: metadata?.toeic_skill ?? null,
      skillCode: metadata?.toeic_skill_code ?? null,
      lessonCode: metadata?.lesson_code ?? null,
    };
    qBankByCode.set(code, rec);
    return rec;
  };

  // 10a. RIENG singles
  for (const row of rieng['Ngan hang cau hoi'] || []) {
    const code = cleanText(row['Mã câu']);
    const courseCode = cleanText(row['Mã môn']);
    const chCode = cleanText(row['Chương']);
    const bCode = cleanText(row['Bài']);
    const lessonId = lessonIdByKey.get(`${courseCode}:${bCode}`) || null;
    const meta = lessonId ? lessonMetaById.get(lessonId) : null;
    const skillInfo = skillByQCode.get(code) || {};
    const isEssay = cleanText(row['Loại']).toLowerCase().includes('tự luận');
    const context = cleanText(row['Ngữ liệu']);
    const qText = cleanText(row['Câu hỏi']);
    const prompt = context ? `${context}\n\n${qText}` : qText;
    const part = skillInfo.part ?? (courseCode === 'TOE101' ? null : courseCode === 'TOE102' ? null : null);
    const skill = skillFromCourseOrPart(courseCode, part);
    const tags = ['TOEIC', courseCode, bCode];
    if (part) tags.push(`PART-${part}`);
    if (skillInfo.skillCode) tags.push(skillInfo.skillCode);

    await insertBankItem({
      id: slugId('qb', code),
      code,
      courseCode,
      topicId: meta?.topicId || null,
      chapterId: chapterIdByKey.get(`${courseCode}:${chCode}`) || meta?.chId || null,
      lessonId,
      questionType: isEssay ? 'SHORT_ANSWER' : 'SINGLE_CHOICE',
      prompt,
      options: isEssay ? [] : buildOptions(row),
      answerKey: isEssay ? { sample_answer: cleanText(row['Hướng dẫn chấm']) } : { correct_option_id: correctOptId(row['Đáp án']) },
      points: Number(row['Điểm'] || 1),
      explanation: cleanText(row['Hướng dẫn chấm']),
      difficulty: mapDifficulty(row['Độ khó']),
      tags,
      childQuestions: [],
      metadata: {
        source: 'RIENG',
        toeic_skill: skill,
        toeic_part: part,
        toeic_skill_code: skillInfo.skillCode || null,
        toeic_skill_name: skillInfo.skillName || null,
        lesson_code: bCode,
      },
      bankScope: 'EXAM_BANK',
    });
  }

  // 10b. RIENG groups (Chum cau hoi + Cau hoi con)
  const riengChildrenByGroup = new Map();
  for (const row of rieng['Cau hoi con'] || []) {
    const gCode = cleanText(row['Mã chùm']);
    if (!riengChildrenByGroup.has(gCode)) riengChildrenByGroup.set(gCode, []);
    riengChildrenByGroup.get(gCode).push(row);
  }
  for (const row of rieng['Chum cau hoi'] || []) {
    const gCode = cleanText(row['Mã chùm']);
    const courseCode = cleanText(row['Mã môn']);
    const bCode = cleanText(row['Bài']);
    const lessonId = lessonIdByKey.get(`${courseCode}:${bCode}`) || null;
    const meta = lessonId ? lessonMetaById.get(lessonId) : null;
    const part = parsePartNumber(row['Part'], courseCode);
    const skill = skillFromCourseOrPart(courseCode, part);
    const rawChildren = (riengChildrenByGroup.get(gCode) || []).sort((a, b) => Number(a['Thứ tự'] || 0) - Number(b['Thứ tự'] || 0));
    const childQuestions = rawChildren.map((ch) => ({
      id: slugId('qc', ch['Mã câu con']),
      code: cleanText(ch['Mã câu con']),
      question_type: 'SINGLE_CHOICE',
      prompt: cleanText(ch['Câu hỏi']),
      options: buildOptions(ch),
      answer_key: { correct_option_id: correctOptId(ch['Đáp án']) },
      points: Number(ch['Điểm'] || 1),
      explanation: cleanText(ch['Giải thích']),
      toeic_part: part,
      toeic_skill: skill,
    }));
    const transcript = cleanText(row['Ngữ liệu / transcript (GV)']);
    const audioNote = skill === 'LISTENING' ? '\n[Ghi chú audio nội bộ: Chờ tải tệp MP3 lên thư viện LMS]' : '';
    const tags = ['TOEIC', courseCode, bCode, 'GROUP'];
    if (part) tags.push(`PART-${part}`);

    await insertBankItem({
      id: slugId('qb', gCode),
      code: gCode,
      courseCode,
      topicId: meta?.topicId || null,
      chapterId: meta?.chId || null,
      lessonId,
      questionType: 'QUESTION_GROUP',
      prompt: `${transcript}${audioNote}`,
      options: [],
      answerKey: { group_title: `Part ${part || ''} · ${cleanText(row['Loại ngữ liệu'])}`.trim(), child_questions: childQuestions },
      points: Math.max(1, childQuestions.reduce((s, c) => s + Number(c.points || 1), 0)),
      explanation: cleanText(row['Ghi chú']),
      difficulty: 'MEDIUM',
      tags,
      childQuestions,
      metadata: {
        source: 'RIENG',
        toeic_skill: skill,
        toeic_part: part,
        lesson_code: bCode,
        media_pending: skill === 'LISTENING',
      },
      bankScope: 'TEACHING_BANK',
    });
  }

  // 10c. CD03 singles (122 items: Part 1, 2, 5 across DE01 & DE02)
  for (const row of cd03['Cau don'] || []) {
    const code = cleanText(row['Mã câu']);
    const courseCode = cleanText(row['Mã môn']);
    const examTag = cleanText(row['Mã đề']);
    const part = parsePartNumber(row['Part'], courseCode);
    const skill = skillFromCourseOrPart(courseCode, part);
    const transcript = cleanText(row['Ngữ liệu câu đơn (GV)']);
    const qPrompt = cleanText(row['Câu hỏi (GV)']);
    const audioNote = skill === 'LISTENING' ? '\n[Audio luyện nghe nội bộ — chờ tải tệp MP3 lên LMS]' : '';
    const prompt = transcript ? `${transcript}${audioNote}\n\n${qPrompt}` : `${qPrompt}${audioNote}`;
    const tags = ['TOEIC', 'CD03', examTag, courseCode];
    if (part) tags.push(`PART-${part}`);

    await insertBankItem({
      id: slugId('qb', code),
      code,
      courseCode,
      topicId: topicIdByKey.get(`${courseCode}:CD03`) || null,
      chapterId: chapterIdByKey.get(`${courseCode}:CH06`) || null,
      lessonId: null,
      questionType: 'SINGLE_CHOICE',
      prompt,
      options: buildOptions(row),
      answerKey: { correct_option_id: correctOptId(row['Đáp án']) },
      points: Number(row['Điểm thô'] || 1),
      explanation: cleanText(row['Giải thích']),
      difficulty: mapDifficulty(row['Độ khó gợi ý']),
      tags,
      childQuestions: [],
      metadata: {
        source: 'CD03',
        exam_code: examTag,
        order_in_exam: Number(row['STT'] || 0),
        toeic_skill: skill,
        toeic_part: part,
        media_pending: skill === 'LISTENING',
      },
      bankScope: 'EXAM_BANK',
    });
  }

  // 10d. CD03 groups (84 groups, 278 children: Part 3, 4, 6, 7 across DE01 & DE02)
  const cd03ChildrenByGroup = new Map();
  for (const row of cd03['Cau hoi con'] || []) {
    const gCode = cleanText(row['Mã chùm']);
    if (!cd03ChildrenByGroup.has(gCode)) cd03ChildrenByGroup.set(gCode, []);
    cd03ChildrenByGroup.get(gCode).push(row);
  }
  for (const row of cd03['Chum cau hoi'] || []) {
    const gCode = cleanText(row['Mã chùm']);
    const courseCode = cleanText(row['Mã môn']);
    const examTag = cleanText(row['Mã đề']);
    const part = parsePartNumber(row['Part'], courseCode);
    const skill = skillFromCourseOrPart(courseCode, part);
    const rawChildren = (cd03ChildrenByGroup.get(gCode) || []).sort((a, b) => Number(a['STT'] || 0) - Number(b['STT'] || 0));
    const childQuestions = rawChildren.map((ch) => ({
      id: slugId('qc', ch['Mã câu']),
      code: cleanText(ch['Mã câu']),
      order_in_exam: Number(ch['STT'] || 0),
      question_type: 'SINGLE_CHOICE',
      prompt: cleanText(ch['Câu hỏi (GV)']),
      options: buildOptions(ch),
      answer_key: { correct_option_id: correctOptId(ch['Đáp án']) },
      points: Number(ch['Điểm thô'] || 1),
      explanation: cleanText(ch['Giải thích']),
      toeic_part: part,
      toeic_skill: skill,
    }));
    const passage = cleanText(row['Ngữ liệu / transcript (GV)']);
    const tableTxt = cleanText(row['Nội dung bảng']);
    const audioNote = skill === 'LISTENING' ? '\n[Audio luyện nghe nội bộ — chờ tải tệp MP3 lên LMS]' : '';
    const prompt = `${passage}${tableTxt ? `\n\n${tableTxt}` : ''}${audioNote}`;
    const tags = ['TOEIC', 'CD03', examTag, courseCode, 'GROUP'];
    if (part) tags.push(`PART-${part}`);

    await insertBankItem({
      id: slugId('qb', gCode),
      code: gCode,
      courseCode,
      topicId: topicIdByKey.get(`${courseCode}:CD03`) || null,
      chapterId: chapterIdByKey.get(`${courseCode}:CH06`) || null,
      lessonId: null,
      questionType: 'QUESTION_GROUP',
      prompt,
      options: [],
      answerKey: {
        group_title: `Part ${part} (${examTag}, câu ${row['Câu đầu']}–${row['Câu cuối']})`,
        child_questions: childQuestions,
      },
      points: Math.max(1, childQuestions.reduce((s, c) => s + Number(c.points || 1), 0)),
      explanation: '',
      difficulty: part === 7 || part === 3 ? 'HARD' : 'MEDIUM',
      tags,
      childQuestions,
      metadata: {
        source: 'CD03',
        exam_code: examTag,
        order_in_exam: Number(row['Câu đầu'] || 0),
        toeic_skill: skill,
        toeic_part: part,
        media_pending: skill === 'LISTENING',
      },
      bankScope: 'EXAM_BANK',
    });
  }

  // 11. Cohort K26-TOEIC01 + 3 Subject Classes
  const cohortId = 'coh_k26_toeic01';
  const cohortRow = rieng['Khoa hoc'][0];
  await db
    .prepare(
      `INSERT INTO program_cohorts (
         id, tenant_id, curriculum_id, code, title, academic_year, semester,
         start_date, end_date, delivery_mode, location_note, coordinator_id, coordinator_name,
         max_students, department_id, status, created_by, created_at, updated_at,
         curriculum_version_id, curriculum_version_number, curriculum_version_label,
         version_pin_status, tuition_fee_snapshot
       ) VALUES (?, ?, ?, ?, 'Luyện thi TOEIC mục tiêu 700+ – Khóa 12/2026', '2026-2027', 'HK1',
                 ?, ?, 'HYBRID', 'Cơ sở Chính — LAB02 & P103', ?, ?, 30, ?, 'ACTIVE', ?, ?, ?,
                 ?, 2, 'v2.0 — Mục tiêu 700+', 'PINNED', 7500000)`
    )
    .run(
      cohortId,
      DEFAULT_TENANT_ID,
      currId,
      cleanText(cohortRow['Mã khóa']),
      addDaysIsoDate(todayStr, -45),
      addDaysIsoDate(todayStr, 95),
      userIdByCode.get('ENG-TBM04') || adminId,
      userNameByCode.get('ENG-TBM04') || 'Phạm Quốc Huy',
      currDeptId,
      adminId,
      now,
      now,
      currVersionId
    );

  for (const stu of STUDENT_PROFILES) {
    await db
      .prepare(
        `INSERT INTO cohort_enrollments (id, cohort_id, student_id, status, enrolled_at, note, updated_by)
         VALUES (?, ?, ?, 'ACTIVE', ?, 'Học viên lớp mục tiêu TOEIC 700+', ?)`
      )
      .run(`ce_${stu.id}`, cohortId, stu.id, addDaysIsoDate(todayStr, -45) + 'T08:00:00Z', adminId);
  }

  const classIdByCode = new Map();
  const classIdByCourse = new Map();
  for (const row of rieng['Lop mon hoc']) {
    const classCode = cleanText(row['Mã lớp']);
    const courseCode = cleanText(row['Mã môn']);
    const id = slugId('sc', classCode);
    classIdByCode.set(classCode, id);
    classIdByCourse.set(courseCode, id);
    const gvCode = cleanText(row['GV chính']);
    const gvId = userIdByCode.get(gvCode) || adminId;
    const gvName = userNameByCode.get(gvCode) || 'Giảng viên';
    const roomCode = cleanText(row['Phòng']);
    const deptCode = courseCode === 'SKL101' ? 'BM-SKILL' : 'BM-TOEIC';

    await db
      .prepare(
        `INSERT INTO subject_classes (
           id, tenant_id, course_id, code, title, subject, description, instructor_name,
           ta_names_json, schedule_text, room, student_count, start_date, end_date,
           max_students, delivery_mode, status, department_id, created_by, created_at, updated_at,
           cohort_id, course_version_id, course_version_number, curriculum_version_id,
           version_pin_status, required_room_type, assessment_components_json, planned_periods, class_origin
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, 30, 'HYBRID', 'ACTIVE', ?, ?, ?, ?, ?, ?, 2, ?, 'PINNED', ?, '[]', ?, 'COHORT')`
      )
      .run(
        id,
        DEFAULT_TENANT_ID,
        courseIdByCode.get(courseCode),
        classCode,
        cleanText(row['Tên lớp']),
        courseCode === 'TOE101' ? 'TOEIC Listening' : courseCode === 'TOE102' ? 'TOEIC Reading' : 'English Skills',
        courseCode === 'TOE101'
          ? 'Lớp TOEIC Listening mục tiêu 700+ (Part 1–4). Dữ liệu kết nối Learning Intelligence.'
          : courseCode === 'TOE102'
            ? 'Lớp TOEIC Reading mục tiêu 700+ (Part 5–7). Dữ liệu kết nối Learning Intelligence.'
            : 'Lớp nền tảng Nghe – Nói bổ trợ (SKL101).',
        gvName,
        `${cleanText(row['Ngày trong tuần'])} • ${cleanText(row['Giờ bắt đầu'])}–${cleanText(row['Giờ kết thúc'])}`,
        roomCode,
        STUDENT_PROFILES.length,
        addDaysIsoDate(todayStr, -45),
        addDaysIsoDate(todayStr, 95),
        deptIdByCode.get(deptCode) || rootOrgId,
        adminId,
        now,
        now,
        cohortId,
        courseVersionIdByCode.get(courseCode),
        currVersionId,
        courseCode === 'TOE102' ? 'THEORY_ROOM' : 'COMPUTER_LAB',
        courseCode === 'SKL101' ? 60 : 108
      );

    await db
      .prepare(
        `INSERT INTO teaching_staff_assignments (id, subject_class_id, user_id, staff_role, permissions_json, is_active, assigned_by, created_at, updated_at)
         VALUES (?, ?, ?, 'PRIMARY_INSTRUCTOR', '{"can_manage_materials":true,"can_take_attendance":true}', 1, ?, ?, ?)`
      )
      .run(`tsa_${id}_${gvId}`, id, gvId, adminId, now, now);

    for (const stu of STUDENT_PROFILES) {
      await db
        .prepare(
          `INSERT INTO class_enrollments (id, subject_class_id, student_id, enrollment_source, status, enrolled_at, updated_by)
           VALUES (?, ?, ?, 'COHORT_SYNCED', 'ACTIVE', ?, ?)`
        )
        .run(`enr_${id}_${stu.id}`, id, stu.id, addDaysIsoDate(todayStr, -45) + 'T08:00:00Z', adminId);
    }
  }

  for (const stu of STUDENT_PROFILES) {
    const classIds = [...classIdByCourse.values()];
    await db
      .prepare(`UPDATE users SET enrolled_subject_class_ids_json = ? WHERE id = ?`)
      .run(JSON.stringify(classIds), stu.id);
  }

  // 12. 63 Sessions (shifted around today so ~60% of TOE101/TOE102 are past with attendance)
  const sessionsByCourse = new Map([['SKL101', []], ['TOE101', []], ['TOE102', []]]);
  for (const row of rieng['Lich hoc']) {
    const cCode = cleanText(row['Mã môn']);
    if (!sessionsByCourse.has(cCode)) sessionsByCourse.set(cCode, []);
    sessionsByCourse.get(cCode).push(row);
  }

  const buoiNameMap = new Map();
  for (const row of rieng['Buoi hoc']) {
    buoiNameMap.set(cleanText(row['Mã buổi']), cleanText(row['Tên buổi']));
  }

  let sesCount = 0;
  for (const [cCode, rows] of sessionsByCourse.entries()) {
    const classId = classIdByCourse.get(cCode);
    const classCode = cleanText(rows[0]?.['Mã lớp']);
    const title = courseTitleByCode.get(cCode) || cCode;
    // Place ~60% in the past (spacing 2–3 days apart) so Learning Intelligence has real attendance history!
    const pastTarget = cCode === 'SKL101' ? rows.length : Math.floor(rows.length * 0.62);

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const sesCode = cleanText(row['Mã buổi']);
      const sesId = slugId('ses', sesCode);
      const bCode = cleanText(row['Bài']);
      const lessonId = lessonIdByKey.get(`${cCode}:${bCode}`) || null;
      const roomCode = cleanText(row['Phòng']);
      const gvCode = cleanText(row['GV']);
      const gvId = userIdByCode.get(gvCode) || adminId;
      const gvName = userNameByCode.get(gvCode) || 'Giảng viên';

      const offsetDays = i < pastTarget ? -(pastTarget - i) * 2 - 1 : (i - pastTarget) * 2 + 2;
      const dateStr = addDaysIsoDate(todayStr, offsetDays);
      const startTime = cleanText(row['Bắt đầu']) || '18:30';
      const endTime = cleanText(row['Kết thúc']) || '20:45';
      const startIso = `${dateStr}T${startTime}:00+07:00`;
      const endIso = `${dateStr}T${endTime}:00+07:00`;
      const deadlineIso = `${addDaysIsoDate(dateStr, 1)}T${endTime}:00+07:00`;
      const isPast = offsetDays < 0;
      const sesTitle = buoiNameMap.get(sesCode) || `${cCode} — ${bCode}`;

      await db
        .prepare(
          `INSERT INTO sessions (
             session_id, subject_class_id, subject_class_code, subject_title, session_title,
             scheduled_start_at, scheduled_end_at, confirmation_deadline_at, actual_start_at, actual_end_at,
             scheduled_instructor_id, scheduled_instructor_name, actual_instructor_name,
             is_substitute_teaching, ta_names_json, confirmation_status, confirmed_at,
             is_late_confirmation, reminder_sent_count, lessons_delivery_json, room_or_link,
             session_status, created_by, created_at, delivery_mode, teaching_content,
             campus_id, classroom_id, schedule_state, planned_periods, actual_periods,
             hour_category, session_kind
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', ?, ?, 0, 0, ?, ?, ?, ?, ?, 'HYBRID', ?, ?, ?, 'PUBLISHED', ?, ?, 'THEORY', 'REGULAR')`
        )
        .run(
          sesId,
          classId,
          classCode,
          title,
          sesTitle,
          startIso,
          endIso,
          deadlineIso,
          isPast ? startIso : startIso,
          isPast ? endIso : endIso,
          gvId,
          gvName,
          gvName,
          isPast ? 'CONFIRMED' : 'PENDING',
          isPast ? endIso : null,
          JSON.stringify(lessonId ? [{ lesson_id: lessonId, code: bCode, title: lessonMetaById.get(lessonId)?.title || bCode }] : []),
          roomCode,
          isPast ? 'COMPLETED' : 'SCHEDULED',
          adminId,
          now,
          sesTitle,
          campusId,
          roomIdByCode.get(roomCode) || null,
          Number(row['Tổng tiết'] || 3),
          isPast ? Number(row['Tổng tiết'] || 3) : null
        );
      sesCount++;

      if (lessonId) {
        await db
          .prepare(`INSERT INTO session_lessons (session_id, lesson_id, sort_order) VALUES (?, ?, 1) ON CONFLICT DO NOTHING`)
          .run(sesId, lessonId);
      }

      if (isPast) {
        for (const stu of STUDENT_PROFILES) {
          const absentSet = cCode === 'TOE101' ? stu.absentLessonsL : cCode === 'TOE102' ? stu.absentLessonsR : [];
          let status = 'PRESENT';
          if (absentSet.includes(bCode)) {
            status = stu.code === 'HV008' ? 'UNEXCUSED_ABSENCE' : 'EXCUSED_ABSENCE';
            if (stu.code === 'HV001' && bCode === 'B11') status = 'UNEXCUSED_ABSENCE';
          } else if (makeRng(`${sesId}:${stu.id}`)() < 0.06) {
            status = 'LATE';
          }
          await db
            .prepare(
              `INSERT INTO attendance_records (id, subject_class_id, class_session_id, student_id, attendance_status, check_in_method, check_in_at, note, recorded_by, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, 'MANUAL', ?, ?, ?, ?, ?)`
            )
            .run(
              `att_${sesId}_${stu.id}`,
              classId,
              sesId,
              stu.id,
              status,
              status === 'PRESENT' || status === 'LATE' ? startIso : null,
              status === 'PRESENT' ? 'Có mặt đầy đủ' : status === 'LATE' ? 'Vào muộn 10 phút' : 'Cần tự ôn bù bài học trên LMS',
              gvId,
              endIso,
              endIso
            );
        }
      }
    }
  }

  // 13. Lesson Progress for all 8 students on TOE101 & TOE102 (plus SKL101)
  for (const stu of STUDENT_PROFILES) {
    for (const [cCode, doneCount] of [['TOE101', stu.lessonDoneL], ['TOE102', stu.lessonDoneR], ['SKL101', 4]]) {
      const classId = classIdByCourse.get(cCode);
      const lessonsForCourse = [...lessonMetaById.entries()]
        .filter(([, m]) => m.courseCode === cCode)
        .sort((a, b) => a[1].bCode.localeCompare(b[1].bCode));
      for (let i = 0; i < Math.min(doneCount + 1, lessonsForCourse.length); i++) {
        const [lessonId, m] = lessonsForCourse[i];
        const completed = i < doneCount;
        await db
          .prepare(
            `INSERT INTO lesson_progress (id, student_id, subject_class_id, chapter_id, lesson_id, content_version_key, status, started_at, last_accessed_at, completed_at)
             VALUES (?, ?, ?, ?, ?, 'v2', ?, ?, ?, ?)`
          )
          .run(
            `lp_${stu.id}_${lessonId}`,
            stu.id,
            classId,
            m.chId,
            lessonId,
            completed ? 'COMPLETED' : 'IN_PROGRESS',
            addDaysIsoDate(todayStr, -40 + i * 2) + 'T18:30:00Z',
            addDaysIsoDate(todayStr, -39 + i * 2) + 'T20:45:00Z',
            completed ? addDaysIsoDate(todayStr, -39 + i * 2) + 'T20:45:00Z' : null
          );
      }
    }
  }

  // 14. Exams: ALL 5 RIENG exams + ALL 4 CD03 full tests (DE01 & DE02 L/R)
  const examMetaByCode = new Map();

  const createExamWithQuestions = async ({ examCode, courseCode, title, description, timeLimitMin, passScorePct, qRecs, scopeType = 'COURSE' }) => {
    const classId = classIdByCourse.get(courseCode);
    const courseId = courseIdByCode.get(courseCode);
    const examId = slugId('ex', examCode);
    await db
      .prepare(
        `INSERT INTO class_exams (
           id, subject_class_id, course_id, scope_type, topic_id, chapter_id, lesson_id,
           title, description, time_limit_minutes, max_attempts, shuffle_questions,
           scoring_policy, pass_score_pct, status, created_by, created_at, updated_at,
           is_randomized_pool, shuffle_options
         ) VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, 3, 0, 'HIGHEST', ?, 'PUBLISHED', ?, ?, ?, 0, 0)`
      )
      .run(examId, classId, courseId, scopeType, title, description, timeLimitMin, passScorePct, adminId, now, now);

    const attached = [];
    for (let i = 0; i < qRecs.length; i++) {
      const rec = qRecs[i];
      const eqId = `eq_${examId}_${i + 1}`;
      await db
        .prepare(
          `INSERT INTO class_exam_questions (id, exam_id, bank_question_id, question_snapshot_json, points, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(eqId, examId, rec.id, JSON.stringify(rec.spec), Number(rec.spec.points || 1), i + 1);
      attached.push({ eqId, rec });
    }
    examMetaByCode.set(examCode, { examId, examCode, courseCode, classId, title, attached });
    return examId;
  };

  // 14a. RIENG 5 exams
  const riengMatrixByExam = new Map();
  for (const row of rieng['Ma tran de'] || []) {
    const ec = cleanText(row['Mã kiểm tra']);
    if (!riengMatrixByExam.has(ec)) riengMatrixByExam.set(ec, []);
    riengMatrixByExam.get(ec).push(cleanText(row['Mã câu hỏi']));
  }
  for (const row of rieng['Bai kiem tra'] || []) {
    const ec = cleanText(row['Mã kiểm tra']);
    const cCode = cleanText(row['Mã môn']);
    const qCodes = riengMatrixByExam.get(ec) || [];
    const seenIds = new Set();
    const qRecs = [];
    for (const qc of qCodes) {
      let rec = qBankByCode.get(qc);
      if (!rec && /-Q\d+$/i.test(qc)) {
        rec = qBankByCode.get(qc.replace(/-Q\d+$/i, ''));
      }
      if (rec && !seenIds.has(rec.id)) {
        seenIds.add(rec.id);
        qRecs.push(rec);
      }
    }
    await createExamWithQuestions({
      examCode: ec,
      courseCode: cCode,
      title: cleanText(row['Tên']),
      description: `Bài kiểm tra ${cCode} (${ec}) — ${qRecs.length} câu hỏi, thời gian ${row['Phút']} phút.`,
      timeLimitMin: Number(row['Phút'] || 30),
      passScorePct: cCode === 'SKL101' ? 50 : 65,
      qRecs,
      scopeType: 'COURSE',
    });
  }

  // 14b. CD03 4 full tests (DE01 & DE02, 100 questions each via singles + groups!)
  const cd03OrderedRefsByExam = new Map();
  for (const row of cd03['Ma tran de'] || []) {
    const ec = cleanText(row['Mã kiểm tra']);
    if (!cd03OrderedRefsByExam.has(ec)) cd03OrderedRefsByExam.set(ec, []);
    const gCode = cleanText(row['Mã chùm']);
    const qCode = cleanText(row['Mã câu']);
    const refCode = gCode || qCode;
    const arr = cd03OrderedRefsByExam.get(ec);
    if (!arr.some((x) => x.refCode === refCode)) {
      arr.push({ refCode, order: Number(row['STT trong đề'] || 0) });
    }
  }
  for (const row of cd03['Bai kiem tra'] || []) {
    const ec = cleanText(row['Mã kiểm tra']);
    const cCode = cleanText(row['Mã môn']);
    const refs = (cd03OrderedRefsByExam.get(ec) || []).sort((a, b) => a.order - b.order);
    const qRecs = refs.map((r) => qBankByCode.get(r.refCode)).filter(Boolean);
    await createExamWithQuestions({
      examCode: ec,
      courseCode: cCode,
      title: cleanText(row['Tên']),
      description: `${cleanText(row['Tên'])} — Cấu trúc 100 câu TOEIC chuẩn (mục tiêu lớp 700+). Lưu ý: Điểm quy đổi /495 và /990 là ước lượng tham khảo nội bộ, không phải điểm ETS chính thức.`,
      timeLimitMin: Number(row['Phút'] || 45),
      passScorePct: 68,
      qRecs,
      scopeType: 'TOPIC',
    });
  }

  // 15. Seed realistic graded exam attempts for ALL 8 students (so Learning Intelligence shines!)
  const qbStats = new Map(); // bank_question_id -> { resp, corr }
  const bumpQb = (bankId, isCorr) => {
    if (!bankId) return;
    const cur = qbStats.get(bankId) || { resp: 0, corr: 0 };
    cur.resp += 1;
    cur.corr += isCorr ? 1 : 0;
    qbStats.set(bankId, cur);
  };

  const attemptSchedule = [
    { examCode: 'TOE101-KT01', daysAgo: 28, delta: -0.05 },
    { examCode: 'TOE102-KT01', daysAgo: 26, delta: -0.05 },
    { examCode: 'TOE101-CD03-DE01', daysAgo: 14, delta: -0.02 },
    { examCode: 'TOE102-CD03-DE01', daysAgo: 12, delta: -0.02 },
    { examCode: 'TOE101-CD03-DE02', daysAgo: 3, delta: 'de02' },
    { examCode: 'TOE102-CD03-DE02', daysAgo: 2, delta: 'de02' },
  ];

  let attemptSeq = 1;
  for (const stu of STUDENT_PROFILES) {
    for (const item of attemptSchedule) {
      const ex = examMetaByCode.get(item.examCode);
      if (!ex) continue;
      const rng = makeRng(`${stu.id}:${item.examCode}`);
      const delta = item.delta === 'de02' ? stu.de02Delta : item.delta;

      const answers = {};
      const itemGrades = {};
      let autoScore = 0;
      let maxScore = 0;

      for (const { eqId, rec } of ex.attached) {
        const spec = rec.spec;
        const pts = Number(spec.points || 1);
        maxScore += pts;
        const part = rec.part || (rec.courseCode === 'TOE101' ? 2 : 5);
        const targetP = Math.max(0.25, Math.min(0.96, (stu.partAcc[part] ?? 0.65) + delta));

        if (rec.questionType === 'QUESTION_GROUP') {
          const children = spec.child_questions || [];
          const childAns = {};
          const childGrades = {};
          let gEarned = 0;
          let gCorrect = 0;
          for (const cq of children) {
            const cCorrect = rng() < targetP;
            const cPts = Number(cq.points || 1);
            const rightOpt = cq.answer_key?.correct_option_id || 'opt_a';
            const picked = cCorrect ? rightOpt : (cq.options || []).find((o) => o.id !== rightOpt)?.id || 'opt_b';
            childAns[cq.id] = { selected_option_id: picked };
            childGrades[cq.id] = {
              question_id: cq.id,
              question_type: 'SINGLE_CHOICE',
              grading_status: 'GRADED',
              is_correct: cCorrect,
              earned_points: cCorrect ? cPts : 0,
              max_points: cPts,
            };
            if (cCorrect) {
              gEarned += cPts;
              gCorrect += 1;
            }
          }
          autoScore += gEarned;
          answers[eqId] = { children: childAns };
          itemGrades[eqId] = {
            question_id: eqId,
            bank_question_id: rec.id,
            question_type: 'QUESTION_GROUP',
            grading_status: 'GRADED',
            is_correct: gCorrect === children.length,
            earned_points: gEarned,
            max_points: pts,
            normalized_response: { children: childAns, child_grades: childGrades },
          };
          bumpQb(rec.id, gCorrect >= Math.ceil(children.length * 0.7));
        } else if (rec.questionType === 'SINGLE_CHOICE') {
          const isCorrect = rng() < targetP;
          const rightOpt = spec.answer_key?.correct_option_id || 'opt_a';
          const picked = isCorrect ? rightOpt : (spec.options || []).find((o) => o.id !== rightOpt)?.id || 'opt_b';
          autoScore += isCorrect ? pts : 0;
          answers[eqId] = { selected_option_id: picked };
          itemGrades[eqId] = {
            question_id: eqId,
            bank_question_id: rec.id,
            question_type: 'SINGLE_CHOICE',
            grading_status: 'GRADED',
            is_correct: isCorrect,
            earned_points: isCorrect ? pts : 0,
            max_points: pts,
            normalized_response: { selected_option_id: picked },
          };
          bumpQb(rec.id, isCorrect);
        }
      }

      const submittedAt = addDaysIsoDate(todayStr, -item.daysAgo) + 'T20:15:00Z';
      const startedAt = addDaysIsoDate(todayStr, -item.daysAgo) + 'T19:00:00Z';
      const attId = `att_ex_${attemptSeq++}`;
      await db
        .prepare(
          `INSERT INTO class_exam_attempts (
             id, exam_id, subject_class_id, student_id, content_version_key, attempt_number,
             question_order_json, answers_json, item_grades_json, auto_score, manual_score,
             total_score, max_score, grading_status, teacher_feedback, graded_by, started_at,
             submitted_at, graded_at
           ) VALUES (?, ?, ?, ?, 'v2', 1, ?, ?, ?, ?, 0, ?, ?, 'AUTO_GRADED', ?, ?, ?, ?, ?)`
        )
        .run(
          attId,
          ex.examId,
          ex.classId,
          stu.id,
          JSON.stringify(ex.attached.map((x) => x.eqId)),
          JSON.stringify(answers),
          JSON.stringify(itemGrades),
          autoScore,
          autoScore,
          maxScore,
          `Kết quả tự động (${autoScore}/${maxScore} câu đúng). Xem chi tiết theo Part trong mục Phân tích học tập.`,
          adminId,
          startedAt,
          submittedAt,
          submittedAt
        );

      const scale10 = maxScore > 0 ? Math.round((autoScore / maxScore) * 1000) / 100 : 0;
      await db
        .prepare(
          `INSERT INTO class_gradebook_entries (id, subject_class_id, student_id, source_type, source_id, title, score, max_score, weight, graded_by, updated_at)
           VALUES (?, ?, ?, 'EXAM', ?, ?, ?, 10, 1, ?, ?)`
        )
        .run(`gb_${attId}`, ex.classId, stu.id, ex.examId, ex.title, scale10, adminId, submittedAt);
    }
  }

  for (const [bankId, st] of qbStats.entries()) {
    const actual = st.resp > 0 ? Math.round((st.corr / st.resp) * 10000) / 10000 : null;
    await db
      .prepare(`UPDATE question_bank_items SET response_count = ?, correct_count = ?, actual_difficulty = ?, last_calibrated_at = ? WHERE id = ?`)
      .run(st.resp, st.corr, actual, now, bankId);
  }

  console.log('\n=== TOEIC 700+ RESET & SEED HOÀN TẤT ===');
  const counts = {};
  for (const t of [
    'tenants','departments','users','campuses','classrooms','shift_presets',
    'curricula','curriculum_plos','course_clos','plo_clo_mappings',
    'courses','course_topics','chapters','lessons','lesson_blocks',
    'course_wiki_pages','learning_resources','assignment_bank_items',
    'question_bank_items','program_cohorts','subject_classes','sessions',
    'attendance_records','lesson_progress','class_exams','class_exam_questions','class_exam_attempts'
  ]) {
    counts[t] = (await db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get())?.n ?? 0;
  }
  console.table(counts);
  console.log('Exams created:', [...examMetaByCode.values()].map((e) => `${e.examCode} (${e.attached.length} items)`).join(', '));
  console.log(`Login password for all accounts: ${DEMO_PASSWORD}`);
  console.log('Admin: admin@lmsplus.edu.vn | Instructor L: eng.hungtq@example.com | Instructor R: eng.maibn@example.com');
  console.log('Featured Student: toeic.hv01@example.com (Nguyễn Minh Anh, ~680 mục tiêu 700)');
  if (db.close) await db.close();
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
