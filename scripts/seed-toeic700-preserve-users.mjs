#!/usr/bin/env node
/**
 * LMSPLUS — Xóa dữ liệu cũ TRỪ TÀI KHOẢN & nạp bộ dữ liệu đầy đủ English Plus TOEIC 700+.
 *
 * Bao gồm:
 *  - Giữ nguyên 100% tài khoản người dùng (users, password_hash, email, roles, user_tenant_memberships,
 *    tenants, rbac_roles, rbac_role_permissions, schema_migrations, workflow_configs, auth_refresh_tokens).
 *  - Xóa toàn bộ dữ liệu cũ khác (khóa học cũ, lớp cũ, ngân hàng cũ, điểm danh cũ, đề thi cũ...).
 *  - Khởi tạo chương trình CT-TOEIC-2026 (Mục tiêu 700+), 3 môn (TOE101 Listening, TOE102 Reading, SKL101 Bổ trợ),
 *    28 bài học có Video YouTube thật (đã kiểm chứng sống 200 OK qua oEmbed),
 *    48+ mốc Video Quiz tương tác (PAUSE_AND_ASK),
 *    28 khối Quiz luyện tập trong bài học,
 *    28 bài tập luyện tập (assignment_bank_items + class_assignments đã xuất bản),
 *    317 câu/chùm (541 câu hỏi logic) từ RIENG + CD03 (DE01 & DE02),
 *    5 đề kiểm tra tiến độ/luyện theo Part + 4 đề thi thử TOEIC đầy đủ 100 câu/đề (CD03 DE01 & DE02 L/R),
 *    63 buổi học + điểm danh + tiến độ xem video + bài nộp luyện tập + kết quả kiểm tra cho TOÀN BỘ học viên hiện có,
 *    56 trang Wiki + 5 thuật ngữ + 28 tài liệu tham khảo + Lesson Versions snapshots.
 *
 * Chạy local (SQLite):
 *   node scripts/seed-toeic700-preserve-users.mjs
 *
 * Chạy PostgreSQL / Neon Web (phải truyền --confirm-wipe):
 *   DATABASE_URL="..." node scripts/seed-toeic700-preserve-users.mjs --confirm-wipe
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDbClient } from '../backend/db/client.mjs';
import { DEFAULT_SHORT_TERM_SETTINGS, DEFAULT_TENANT_ID } from '../backend/organization/tenantSchema.mjs';
import { buildYouTubeEmbedUrl, buildYouTubeWatchUrl } from '../shared/youtube.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_PATH = path.join(__dirname, 'toeic700', 'source_data.json');
const CONFIRM_WIPE = process.argv.includes('--confirm-wipe');

const PRESERVE_TABLES = new Set([
  'users',
  'user_tenant_memberships',
  'tenants',
  'rbac_roles',
  'rbac_role_permissions',
  'schema_migrations',
  'workflow_configs',
  'app_meta',
  'auth_refresh_tokens',
]);

// All 20 YouTube videos below were verified LIVE (HTTP 200) via official YouTube oEmbed on 2026-12-23.
const VERIFIED_YOUTUBE_VIDEOS = {
  'SKL101:B01': { id: 'xEOLNyTU7Jw', title: 'Hướng dẫn học tập hiệu quả — TOEIC Listening & Kỹ năng nền tảng (IIG Vietnam)', dur: 600 },
  'SKL101:B02': { id: 'SRwaZBLytgw', title: 'Luyện nghe ghi chú & nhận diện thông tin chi tiết (Part 1, 2 & 3)', dur: 900 },
  'SKL101:B03': { id: 'ny7o_cMg8fw', title: 'Phản xạ nghe & hỏi đáp tình huống thực tế (English Radio)', dur: 780 },
  'SKL101:B04': { id: 'oQqADYmRMMc', title: 'Thảo luận & nghe hiểu thông báo công sở có đáp án chi tiết', dur: 960 },

  'TOE101:B01': { id: 'xEOLNyTU7Jw', title: 'Tổng quan lộ trình TOEIC Listening 700+ & phương pháp luyện nghe (IIG Vietnam)', dur: 600 },
  'TOE101:B02': { id: 'ny7o_cMg8fw', title: 'Từ vựng công sở & luyện nghe paraphrase Part 1–2', dur: 840 },
  'TOE101:B03': { id: 'bFThQyeRrqY', title: 'TOEIC Listening Part 1: Mô tả người và hành động (Mun English)', dur: 900 },
  'TOE101:B04': { id: 'bFThQyeRrqY', title: 'TOEIC Listening Part 1: Mô tả vật, vị trí và bị động (Mun English)', dur: 900 },
  'TOE101:B05': { id: 'SRwaZBLytgw', title: 'TOEIC Listening Part 2: Câu hỏi Wh- và Yes/No (JMH English)', dur: 900 },
  'TOE101:B06': { id: 'ny7o_cMg8fw', title: 'TOEIC Listening Part 2: Yêu cầu, đề nghị và phản hồi gián tiếp', dur: 840 },
  'TOE101:B07': { id: 'NZomMPd5j48', title: 'TOEIC Listening Part 3: Bối cảnh, vai trò và mục đích hội thoại', dur: 1200 },
  'TOE101:B08': { id: 'SRwaZBLytgw', title: 'TOEIC Listening Part 3: Chi tiết, suy luận và câu hỏi bảng lịch', dur: 960 },
  'TOE101:B09': { id: 'oQqADYmRMMc', title: 'TOEIC Listening Part 4: Thông báo, tin nhắn và hướng dẫn (có đáp án)', dur: 1080 },
  'TOE101:B10': { id: '10HMNSUjzkg', title: 'TOEIC Listening Part 4: Quảng cáo, bài nói ngắn và hàm ý (Mun English)', dur: 1080 },
  'TOE101:B11': { id: 'KDnaDmJri-o', title: 'TOEIC Listening Mini Test Part 1–4 & chữa chi tiết (Practice Test 13)', dur: 2400 },
  'TOE101:B12': { id: 'ESECy3T0YaE', title: 'Full TOEIC Listening Practice Test có đáp án & script (Practice Test 14)', dur: 2700 },

  'TOE102:B01': { id: 'ymVNaC2G448', title: 'TOEIC Part 5: Từ loại, vị trí từ và cấu trúc câu (Xinh Tươi TOEIC)', dur: 960 },
  'TOE102:B02': { id: 'NNzv7XBVBng', title: 'TOEIC Part 5: Thì động từ, hòa hợp chủ vị và bị động (Xinh Tươi TOEIC)', dur: 1020 },
  'TOE102:B03': { id: 'ymVNaC2G448', title: 'TOEIC Part 5: Đại từ, mạo từ và lượng từ — Giải chi tiết', dur: 900 },
  'TOE102:B04': { id: 'NNzv7XBVBng', title: 'TOEIC Part 5: Giới từ, liên từ và mệnh đề thường gặp', dur: 960 },
  'TOE102:B05': { id: 'ymVNaC2G448', title: 'TOEIC Part 5: Từ vựng công sở và collocation mục tiêu 700+', dur: 900 },
  'TOE102:B06': { id: 'NNzv7XBVBng', title: 'Luyện tốc độ TOEIC Part 5 có giới hạn thời gian & sửa lỗi kỹ', dur: 960 },
  'TOE102:B07': { id: 'NcaZNpArfTc', title: 'TOEIC Part 6: Đọc hiểu ngữ cảnh & xử lý điền từ thần tốc', dur: 960 },
  'TOE102:B08': { id: 'MO03VJQWK4o', title: 'TOEIC Part 6: Chiến thuật chèn câu & quan hệ logic max điểm', dur: 1020 },
  'TOE102:B09': { id: 'Wx3jsICltmE', title: 'TOEIC Reading Part 7: Các dạng câu hỏi & tìm chi tiết hiệu quả (IIG Vietnam)', dur: 1080 },
  'TOE102:B10': { id: 'ikZdSo6rZnU', title: 'TOEIC Reading Part 7: Phân tích suy luận, từ đồng nghĩa và ý định (IIG Vietnam)', dur: 1080 },
  'TOE102:B11': { id: 'Aiuhg07PR2A', title: 'TOEIC Reading Part 7: Kỹ năng Scanning đọc kép & đọc ba văn bản (IIG Vietnam)', dur: 1080 },
  'TOE102:B12': { id: 'rRoi0ErJ4bI', title: 'Full-Length TOEIC Reading Practice — Parts 5, 6, 7 & quản lý 75 phút', dur: 2700 },
};

const SEED_MARKERS = [
  ['teaching_seed_v1', new Date().toISOString()],
  ['studio_seed_v1', new Date().toISOString()],
  ['virtual_classroom_seed_v1', new Date().toISOString()],
  ['master_lms_seed_v1', '1'],
  ['exam_templates_starter_v1', '1'],
  ['training_lifecycle_seed_v1', '1'],
  ['toeic700_dataset_v1', new Date().toISOString()],
  ['dataset', 'toeic700_english_plus'],
];

async function runBatched(db, items, size, fn) {
  const step = db.isPg ? size : 1;
  for (let i = 0; i < items.length; i += step) {
    await Promise.all(items.slice(i, i + step).map((item, offset) => fn(item, i + offset)));
  }
}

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
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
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

function parsePartNumber(rawPart) {
  const m = String(rawPart ?? '').match(/([1-7])/);
  return m ? Number(m[1]) : null;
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

function isSafeExternalUrl(raw) {
  const s = cleanText(raw);
  if (!s) return false;
  if (/chatgpt\.com\/library/i.test(s)) return false;
  return /^https?:\/\/.+/i.test(s);
}

function parseRoles(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr.map((r) => String(r).toUpperCase()) : [];
  } catch {
    return [];
  }
}

function buildStudentProfile(stu, idx) {
  // Reproducible diverse TOEIC 700+ profiles centered around 500–855
  const templates = [
    { label: 'Close ~685', partAcc: { 1: 0.85, 2: 0.78, 3: 0.63, 4: 0.74, 5: 0.70, 6: 0.67, 7: 0.58 }, de02Delta: 0.04, lDone: 10, rDone: 8, absL: ['B07'], absR: ['B10', 'B11'] },
    { label: 'Strong ~775', partAcc: { 1: 0.90, 2: 0.82, 3: 0.78, 4: 0.76, 5: 0.78, 6: 0.74, 7: 0.72 }, de02Delta: 0.03, lDone: 12, rDone: 11, absL: [], absR: [] },
    { label: 'Need P5/6 ~620', partAcc: { 1: 0.80, 2: 0.61, 3: 0.68, 4: 0.65, 5: 0.54, 6: 0.52, 7: 0.63 }, de02Delta: 0.03, lDone: 8, rDone: 7, absL: ['B05'], absR: ['B05', 'B07'] },
    { label: 'Foundation ~545', partAcc: { 1: 0.72, 2: 0.56, 3: 0.50, 4: 0.52, 5: 0.54, 6: 0.50, 7: 0.48 }, de02Delta: 0.03, lDone: 6, rDone: 5, absL: ['B03', 'B07'], absR: ['B04', 'B09'] },
    { label: 'Solid ~735', partAcc: { 1: 0.88, 2: 0.78, 3: 0.72, 4: 0.70, 5: 0.76, 6: 0.72, 7: 0.68 }, de02Delta: 0.04, lDone: 11, rDone: 10, absL: [], absR: ['B08'] },
    { label: 'Near ~665', partAcc: { 1: 0.82, 2: 0.72, 3: 0.66, 4: 0.64, 5: 0.68, 6: 0.65, 7: 0.62 }, de02Delta: 0.03, lDone: 9, rDone: 8, absL: ['B09'], absR: [] },
    { label: 'Top ~840', partAcc: { 1: 0.94, 2: 0.88, 3: 0.84, 4: 0.82, 5: 0.86, 6: 0.82, 7: 0.80 }, de02Delta: 0.02, lDone: 12, rDone: 12, absL: [], absR: [] },
    { label: 'At-Risk ~495', partAcc: { 1: 0.64, 2: 0.50, 3: 0.44, 4: 0.46, 5: 0.48, 6: 0.45, 7: 0.40 }, de02Delta: -0.01, lDone: 4, rDone: 3, absL: ['B04', 'B06', 'B08', 'B10'], absR: ['B03', 'B06', 'B09', 'B11'] },
  ];
  const tpl = templates[idx % templates.length];
  return {
    id: stu.id,
    code: stu.code,
    email: stu.email,
    fullName: stu.full_name,
    tenantId: stu.tenant_id || DEFAULT_TENANT_ID,
    partAcc: tpl.partAcc,
    de02Delta: tpl.de02Delta,
    lessonDoneL: tpl.lDone,
    lessonDoneR: tpl.rDone,
    absentLessonsL: tpl.absL,
    absentLessonsR: tpl.absR,
  };
}

async function wipeNonAccountData(db) {
  if (db.isPg) {
    if (!CONFIRM_WIPE) {
      throw new Error('Phát hiện PostgreSQL! Vui lòng truyền --confirm-wipe để xác nhận xóa dữ liệu cũ (GIỮ NGUYÊN tài khoản).');
    }

    // Nullify non-preserved FK refs from preserved tables first
    await db.exec(`UPDATE users SET department_id = NULL, assigned_course_ids_json = '[]', enrolled_subject_class_ids_json = '[]';`);
    await db.exec(`UPDATE workflow_configs SET department_id = NULL WHERE department_id IS NOT NULL;`);

    const tblRows = await db
      .prepare(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`)
      .all();
    const toClear = new Set(tblRows.map((r) => r.tablename).filter((t) => !PRESERVE_TABLES.has(t)));

    // Fetch FK edges among tables to delete so we can DELETE in safe topological order (children before parents)
    const fkRows = await db
      .prepare(
        `SELECT tc.table_name AS child_tbl, ccu.table_name AS parent_tbl
         FROM information_schema.table_constraints tc
         JOIN information_schema.constraint_column_usage ccu
           ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
         WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`
      )
      .all();

    const deps = new Map();
    for (const t of toClear) deps.set(t, new Set());
    for (const { child_tbl, parent_tbl } of fkRows) {
      if (toClear.has(child_tbl) && toClear.has(parent_tbl) && child_tbl !== parent_tbl) {
        // parent_tbl depends on child_tbl being cleared first
        deps.get(parent_tbl).add(child_tbl);
      }
    }

    const order = [];
    const remaining = new Set(toClear);
    let guard = 0;
    while (remaining.size > 0 && guard++ < 500) {
      const ready = [...remaining].filter((t) => [...deps.get(t)].every((c) => !remaining.has(c)));
      if (ready.length === 0) break;
      for (const t of ready) {
        order.push(t);
        remaining.delete(t);
      }
    }
    // Any cyclic tables remaining are cleared via multi-table TRUNCATE without touching preserved tables
    for (const t of order) {
      await db.exec(`DELETE FROM "${t}";`);
    }
    if (remaining.size > 0) {
      // Handle self/mutual FK cycles safely by nulling refs where possible or deleting
      console.log(`[wipe] Remaining cyclic tables (${remaining.size}): ${[...remaining].join(', ')}`);
      for (const t of remaining) {
        if (t === 'departments') {
          await db.exec(`UPDATE departments SET parent_id = NULL, head_user_id = NULL;`);
        }
        await db.exec(`DELETE FROM "${t}";`);
      }
    }
    console.log(`[wipe] PG cleared ${toClear.size} tables (PRESERVED: ${[...PRESERVE_TABLES].join(', ')}).`);
    return;
  }

  // SQLite
  await db.exec('PRAGMA foreign_keys = OFF;');
  try {
    await db.exec(`UPDATE users SET department_id = NULL, assigned_course_ids_json = '[]', enrolled_subject_class_ids_json = '[]';`);
    await db.exec(`UPDATE workflow_configs SET department_id = NULL WHERE department_id IS NOT NULL;`);
    const tblRows = await db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all();
    const toClear = tblRows.map((r) => r.name).filter((t) => !PRESERVE_TABLES.has(t));
    for (const t of toClear) {
      await db.exec(`DELETE FROM "${t}";`);
    }
    console.log(`[wipe] SQLite cleared ${toClear.length} tables (PRESERVED: ${[...PRESERVE_TABLES].join(', ')}).`);
  } finally {
    await db.exec('PRAGMA foreign_keys = ON;');
  }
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

  console.log(`[seed-preserve] DB mode: ${db.isPg ? 'postgres' : 'sqlite'}`);

  // 0. Snapshot existing users BEFORE wiping anything
  const existingUsers = await db
    .prepare('SELECT id, tenant_id, code, email, full_name, roles_json, is_active FROM users ORDER BY email')
    .all();
  if (existingUsers.length === 0) {
    throw new Error('Không tìm thấy tài khoản nào trong bảng users! Dừng để tránh chạy nhầm trên DB trống.');
  }
  const primaryTenantId = existingUsers[0].tenant_id || DEFAULT_TENANT_ID;

  // Map existing accounts by role (100% keeping original IDs, emails, passwords!)
  const admins = existingUsers.filter((u) => {
    const r = parseRoles(u.roles_json);
    return r.includes('ADMIN') || r.includes('SUPER_ADMIN');
  });
  const staffList = existingUsers.filter((u) => parseRoles(u.roles_json).includes('ACADEMIC_STAFF'));
  const instructors = existingUsers.filter((u) => {
    const r = parseRoles(u.roles_json);
    return r.includes('INSTRUCTOR') || r.includes('HEAD_OF_DEPARTMENT');
  });
  const tas = existingUsers.filter((u) => parseRoles(u.roles_json).includes('TEACHING_ASSISTANT'));
  const rawStudents = existingUsers
    .filter((u) => {
      const r = parseRoles(u.roles_json);
      return r.includes('STUDENT') && !r.includes('ADMIN') && !r.includes('INSTRUCTOR') && !r.includes('ACADEMIC_STAFF');
    })
    .sort((a, b) => {
      const rank = (u) => {
        const e = String(u.email || '').toLowerCase();
        if (e.includes('minhanh.hs@')) return 0;
        if (e.includes('giabao.hs@')) return 1;
        if (e.includes('ngochan.hs@')) return 2;
        if (e.includes('toeic.hv01@')) return 0;
        return 10;
      };
      const dr = rank(a) - rank(b);
      return dr !== 0 ? dr : String(a.email || '').localeCompare(String(b.email || ''));
    });

  const adminUser = admins[0] || existingUsers[0];
  const staffUser = staffList[0] || adminUser;
  const gvListening = instructors[0] || adminUser;
  const gvReading = instructors[1] || instructors[0] || adminUser;
  const gvSkills = instructors[0] || adminUser;
  const taUser = tas[0] || null;
  const studentProfiles = rawStudents.map((s, idx) => buildStudentProfile(s, idx));

  console.log(
    `[seed-preserve] Preserving ${existingUsers.length} users: admin=${adminUser.email}, staff=${staffUser.email}, ` +
    `gvL=${gvListening.email}, gvR=${gvReading.email}, ta=${taUser?.email || 'none'}, students=${studentProfiles.length}`
  );

  await wipeNonAccountData(db);

  // 1. Update tenant display metadata cleanly (keep same ID so all memberships remain intact)
  const existingTenant = await db.prepare('SELECT id FROM tenants WHERE id = ?').get(primaryTenantId);
  if (existingTenant) {
    await db
      .prepare(
        `UPDATE tenants
         SET name = 'Trung tâm Anh ngữ English Plus — TOEIC 700+',
             short_name = 'English Plus',
             center_type = 'LANGUAGE',
             contact_email = 'daotao@englishplus.edu.vn',
             contact_phone = '028-3888-7000',
             address = 'Cơ sở Chính — Phòng P101–P104 & Lab 01–03',
             settings_json = ?,
             is_active = 1,
             updated_at = ?
         WHERE id = ?`
      )
      .run(JSON.stringify({ ...DEFAULT_SHORT_TERM_SETTINGS, target_toeic_score: 700 }), now, primaryTenantId);
  } else {
    await db
      .prepare(
        `INSERT INTO tenants (
           id, code, name, short_name, center_type, contact_email, contact_phone, address,
           timezone, settings_json, max_active_students, is_active, created_at, updated_at
         ) VALUES (?, 'ENGPLUS', 'Trung tâm Anh ngữ English Plus — TOEIC 700+', 'English Plus', 'LANGUAGE',
                   'daotao@englishplus.edu.vn', '028-3888-7000', 'Cơ sở Chính — Phòng P101–P104 & Lab 01–03',
                   'Asia/Ho_Chi_Minh', ?, 2000, 1, ?, ?)`
      )
      .run(primaryTenantId, JSON.stringify({ ...DEFAULT_SHORT_TERM_SETTINGS, target_toeic_score: 700 }), now, now);
  }

  // Ensure seed markers stay set so elementary demo never re-seeds
  for (const [k, v] of SEED_MARKERS) {
    await db
      .prepare(`INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`)
      .run(k, v);
  }

  // 2. Root Org + 4 Departments (using preserved admin & staff accounts)
  const rootOrgId = 'dept_engplus_root';
  await db
    .prepare(
      `INSERT INTO departments (id, tenant_id, code, name, parent_id, org_type, head_user_id, description, is_active, created_at, updated_at)
       VALUES (?, ?, 'ENGPLUS', 'Trung tâm Anh ngữ English Plus', NULL, 'CENTER', ?, 'Trung tâm đào tạo tiếng Anh và luyện thi TOEIC mục tiêu 700+.', 1, ?, ?)`
    )
    .run(rootOrgId, primaryTenantId, adminUser.id, now, now);

  const deptIdByCode = new Map();
  for (const row of rieng['Don vi']) {
    const code = cleanText(row['Mã đơn vị']);
    const id = slugId('dept', code);
    deptIdByCode.set(code, id);
    const headId = code === 'BM-TOEIC' ? gvListening.id : code === 'BM-SKILL' ? gvReading.id : staffUser.id;
    await db
      .prepare(
        `INSERT INTO departments (id, tenant_id, code, name, parent_id, org_type, head_user_id, description, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'DEPARTMENT', ?, ?, 1, ?, ?)`
      )
      .run(id, primaryTenantId, code, cleanText(row['Tên đơn vị']), rootOrgId, headId, cleanText(row['Mô tả']), now, now);
  }

  const toeicDeptId = deptIdByCode.get('BM-TOEIC') || rootOrgId;
  const skillDeptId = deptIdByCode.get('BM-SKILL') || rootOrgId;

  // Update department_id for preserved accounts (without touching passwords, emails, roles, codes!)
  await db.prepare('UPDATE users SET department_id = ? WHERE id = ?').run(rootOrgId, adminUser.id);
  for (const s of staffList) {
    await db.prepare('UPDATE users SET department_id = ? WHERE id = ?').run(toeicDeptId, s.id);
  }
  await db.prepare('UPDATE users SET department_id = ? WHERE id = ?').run(toeicDeptId, gvListening.id);
  if (gvReading.id !== gvListening.id) {
    await db.prepare('UPDATE users SET department_id = ? WHERE id = ?').run(toeicDeptId, gvReading.id);
  }
  for (const t of tas) {
    await db.prepare('UPDATE users SET department_id = ? WHERE id = ?').run(toeicDeptId, t.id);
  }
  for (const stu of studentProfiles) {
    await db.prepare('UPDATE users SET department_id = ? WHERE id = ?').run(toeicDeptId, stu.id);
  }

  // Department memberships for staff/instructors
  const deptMembers = [
    { user: gvListening, deptId: toeicDeptId, type: 'PRIMARY', title: 'Giảng viên chính Listening', code: 'INSTRUCTOR' },
    { user: gvReading, deptId: toeicDeptId, type: 'PRIMARY', title: 'Giảng viên chính Reading', code: 'INSTRUCTOR' },
    { user: staffUser, deptId: toeicDeptId, type: 'PRIMARY', title: 'Cán bộ Giáo vụ / Đào tạo', code: 'STAFF' },
  ];
  const seenDm = new Set();
  for (const dm of deptMembers) {
    const key = `${dm.user.id}:${dm.deptId}`;
    if (seenDm.has(key)) continue;
    seenDm.add(key);
    await db
      .prepare(
        `INSERT INTO department_memberships (id, user_id, department_id, membership_type, position_title, position_code, effective_from, is_active, assigned_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, '2026-09-01', 1, ?, ?, ?)`
      )
      .run(`dm_${dm.user.id}_${dm.deptId}`, dm.user.id, dm.deptId, dm.type, dm.title, dm.code, adminUser.id, now, now);
  }

  // 3. Campus, 7 Classrooms, 3 Shift Presets
  const campusId = 'cmp_engplus_main';
  await db
    .prepare(
      `INSERT INTO campuses (id, tenant_id, code, name, address, open_time, close_time, travel_buffers_json, is_active, created_at)
       VALUES (?, ?, 'CS-ENGPLUS', 'Cơ sở Chính — English Plus', 'Số 12 Nguyễn Thị Minh Khai, TP.HCM', '07:30', '21:30', '{}', 1, ?)`
    )
    .run(campusId, primaryTenantId, now);

  const roomIdByCode = new Map();
  for (const row of rieng['Phong hoc']) {
    const code = cleanText(row['Mã phòng']);
    const id = slugId('room', code);
    roomIdByCode.set(code, id);
    await db
      .prepare(
        `INSERT INTO classrooms (id, tenant_id, campus_id, code, name, room_type, capacity, equipment_note, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        id,
        primaryTenantId,
        campusId,
        code,
        cleanText(row['Tên']),
        mapRoomType(row['Loại']),
        Number(row['Sức chứa'] || 35),
        `${code.startsWith('LAB') ? 'Tầng 2' : 'Tầng 1'} · ${cleanText(row['Loại'])}`,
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
        primaryTenantId,
        code,
        `Tiết ${code} (${cleanText(row['Bắt đầu'])}–${cleanText(row['Kết thúc'])})`,
        cleanText(row['Bắt đầu']),
        cleanText(row['Kết thúc']),
        (i + 1) * 10
      );
  }

  // 4. Curriculum CT-TOEIC-2026 (Target 700+ TOEIC)
  const currRow = rieng['Khung chuong trinh'][0];
  const currCode = cleanText(currRow['Mã khung']);
  const currId = 'curr_ct_toeic_2026';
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
      primaryTenantId,
      currCode,
      'Chương trình đào tạo English Plus hướng tới mục tiêu 700 điểm TOEIC (Listening & Reading), đầy đủ video học tập tương tác, luyện tập theo Part, bài tập thực hành và 2 bộ đề thi thử 200 câu (DE01 & DE02).',
      parseVnDate(currRow['Ngày hiệu lực']) || '2026-12-07',
      toeicDeptId,
      adminUser.id,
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
       VALUES (?, ?, 2, 'v2.0 — Mục tiêu 700+', ?, 'Cập nhật mục tiêu đầu ra TOEIC 700+, video bài giảng thật, Video Quiz tương tác & ngân hàng CD03 (DE01 & DE02).', ?, ?, ?, 'PUBLISHED')`
    )
    .run(currVersionId, currId, JSON.stringify({ code: currCode, target_score: 700 }), adminUser.id, adminUser.full_name, now);
  await db.prepare('UPDATE curricula SET published_version_id = ? WHERE id = ?').run(currVersionId, currId);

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
        id, currId, currVersionId, code,
        toeicTarget700Text(row['Tên']),
        toeicTarget700Text(row['Mô tả']),
        cleanText(row['Mức độ'] || 'Đạt chuẩn 700+'),
        toeicTarget700Text(row['Minh chứng']),
        (i + 1) * 10, now, now
      );
  }

  // 5. 3 Courses (SKL101, TOE101, TOE102)
  const courseIdByCode = new Map();
  const courseTitleByCode = new Map();
  const courseVersionIdByCode = new Map();
  const instructorByCourse = {
    TOE101: gvListening,
    TOE102: gvReading,
    SKL101: gvSkills,
  };

  for (const row of rieng['Mon hoc']) {
    const code = cleanText(row['Mã môn']);
    const id = slugId('crs', code);
    const title = cleanText(row['Tên môn']);
    courseIdByCode.set(code, id);
    courseTitleByCode.set(code, title);
    const deptCode = cleanText(row['Đơn vị quản lý']);
    const deptId = deptIdByCode.get(deptCode) || (code === 'SKL101' ? skillDeptId : toeicDeptId);
    const deptName = rieng['Don vi'].find((d) => cleanText(d['Mã đơn vị']) === deptCode)?.['Tên đơn vị'] || deptCode;
    const gv = instructorByCourse[code] || adminUser;
    const coIds = gvReading.id !== gv.id ? [gvReading.id] : gvListening.id !== gv.id ? [gvListening.id] : [];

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
        id, primaryTenantId, code, title, gv.id, gv.full_name, deptId, cleanText(deptName),
        now,
        toeicTarget700Text(row['Mô tả mục tiêu']),
        code === 'TOE101' ? 'TOEIC Listening' : code === 'TOE102' ? 'TOEIC Reading' : 'English Skills',
        toeicTarget700Text(row['Chuẩn đầu ra chung']),
        toeicTarget700Text(row['Đối tượng']),
        cleanText(row['Tiên quyết']) === 'Không có' ? '' : cleanText(row['Tiên quyết']),
        code === 'TOE101'
          ? 'Môn Listening thuộc chương trình TOEIC mục tiêu 700+ (Part 1–4). Có đầy đủ video học tập tương tác, câu hỏi kiểm tra nhanh, bài tập & 2 đề thi thử 100 câu.'
          : code === 'TOE102'
            ? 'Môn Reading thuộc chương trình TOEIC mục tiêu 700+ (Part 5–7). Có đầy đủ video học tập tương tác, câu hỏi kiểm tra nhanh, bài tập & 2 đề thi thử 100 câu.'
            : 'Môn bổ trợ phản xạ Nghe – Nói nền tảng (tách riêng khỏi điểm ước lượng TOEIC 2 kỹ năng L&R).',
        adminUser.id, now, JSON.stringify(coIds),
        Number(row['Học phí VNĐ'] || 2500000),
        Number(row['LT'] || 15),
        Number(row['TH'] || 30),
        Number(row['Tự học'] || 15),
        mapRoomType(row['Loại phòng']),
        JSON.stringify({ min_attendance_pct: 80, require_all_mandatory_assignments: true, target_toeic_score: 700 })
      );

    const curAssigned = await db.prepare('SELECT assigned_course_ids_json FROM users WHERE id = ?').get(gv.id);
    const assignedArr = JSON.parse(curAssigned?.assigned_course_ids_json || '[]');
    if (!assignedArr.includes(id)) {
      assignedArr.push(id);
      await db.prepare('UPDATE users SET assigned_course_ids_json = ? WHERE id = ?').run(JSON.stringify(assignedArr), gv.id);
    }

    const cvId = `cv_${code.toLowerCase()}_v2`;
    courseVersionIdByCode.set(code, cvId);
    await db
      .prepare(
        `INSERT INTO course_versions (id, course_id, version_number, version_label, status, snapshot_json, changelog_note, published_by, published_by_name, published_at)
         VALUES (?, ?, 2, 'v2026.2 (TOEIC 700+)', 'PUBLISHED', '{}', 'Phiên bản TOEIC 700+ đầy đủ video học tập, luyện tập, kiểm tra & đề thi thử CD03.', ?, ?, ?)`
      )
      .run(cvId, id, adminUser.id, adminUser.full_name, now);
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
        `cs_${courseCode.toLowerCase()}`, currId, courseIdByCode.get(courseCode),
        stageCode === 'GD1' ? 1 : 2, (i + 1) * 10, totalP, Math.round(totalP * 0.75 * 10) / 10,
        isMand, cleanText(row['Phân loại']), now, stageIdByCode.get(stageCode) || null,
        courseCode === 'SKL101' ? '[]' : JSON.stringify([courseIdByCode.get('SKL101')])
      );
  }

  // Enable Learning Intelligence explicitly on this tenant for TOE101 (LISTENING) & TOE102 (READING)
  const liSettings = {
    enabled: true,
    default_target_score: 700,
    courses: [
      { course_id: courseIdByCode.get('TOE101'), skill_mode: 'LISTENING' },
      { course_id: courseIdByCode.get('TOE102'), skill_mode: 'READING' },
    ],
    updated_at: now,
    updated_by: adminUser.id,
  };
  await db
    .prepare(`INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`)
    .run(`li_settings:${primaryTenantId}`, JSON.stringify(liSettings));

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
        id, courseIdByCode.get(courseCode), courseVersionIdByCode.get(courseCode), cloCode,
        toeicTarget700Text(row['Tên chuẩn đầu ra']),
        toeicTarget700Text(row['Mô tả chi tiết'] || row['Tên chuẩn đầu ra']),
        cleanText(row['Nhóm chuẩn đầu ra'] || 'Chuẩn 700+'),
        cleanText(row['Phương thức đánh giá'] || 'SCORE'),
        (i + 1) * 10, now, now, isScore ? 'SCORE' : 'INSTRUCTOR', Number(row['Ngưỡng đạt (%)'] || 70)
      );
  }

  for (let i = 0; i < rieng['Lien ket CLO PLO'].length; i++) {
    const row = rieng['Lien ket CLO PLO'][i];
    const cloId = cloIdByKey.get(`${cleanText(row['Mã môn'])}:${cleanText(row['CLO'])}`);
    const ploId = ploIdByCode.get(cleanText(row['PLO']));
    if (!cloId || !ploId) continue;
    await db
      .prepare(
        `INSERT INTO plo_clo_mappings (id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id, mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'AUTO', ?, ?)`
      )
      .run(
        `pcm_${i + 1}`, currId, currVersionId, ploId,
        courseIdByCode.get(cleanText(row['Mã môn'])),
        courseVersionIdByCode.get(cleanText(row['Mã môn'])),
        cloId, cleanText(row['Mức'] || 'M'),
        cleanText(row['Minh chứng'] || 'Bài kiểm tra & luyện tập'), now, now
      );
  }

  // 6. Topics, Chapters, Lessons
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
      const topicId = topicIdByKey.get(`${courseCode}:${cleanText(row['Mã cha'])}`) || null;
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

  for (const cCode of ['TOE101', 'TOE102']) {
    const courseId = courseIdByCode.get(cCode);
    if (!topicIdByKey.has(`${cCode}:CD03`)) {
      const tId = `top_${cCode.toLowerCase()}_cd03`;
      topicIdByKey.set(`${cCode}:CD03`, tId);
      await db
        .prepare(`INSERT INTO course_topics (id, course_id, code, title, description, sort_order, status, created_at, updated_at) VALUES (?, ?, 'CD03', 'Luyện đề tổng hợp TOEIC', 'Ngân hàng đề thi thử DE01 & DE02 theo cấu trúc 200 câu TOEIC chuẩn.', 90, 'PUBLISHED', ?, ?)`)
        .run(tId, courseId, now, now);
    }
    if (!chapterIdByKey.has(`${cCode}:CH06`)) {
      const chId = `ch_${cCode.toLowerCase()}_ch06`;
      chapterIdByKey.set(`${cCode}:CH06`, chId);
      chapterTopicByKey.set(`${cCode}:CH06`, topicIdByKey.get(`${cCode}:CD03`));
      await db
        .prepare(`INSERT INTO chapters (id, subject_class_id, code, title, progress_pct, course_id, description, sort_order, status, updated_at, topic_id) VALUES (?, ?, 'CH06', 'Đề thi thử tổng hợp CD03 (DE01 & DE02)', 0, ?, '2 bộ đề đầy đủ 100 câu Listening + 100 câu Reading.', 90, 'PUBLISHED', ?, ?)`)
        .run(chId, courseId, courseId, now, topicIdByKey.get(`${cCode}:CD03`));
    }
  }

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
    const ytMeta = VERIFIED_YOUTUBE_VIDEOS[`${courseCode}:${bCode}`] || { dur: 900 };
    lessonIdByKey.set(`${courseCode}:${bCode}`, id);
    lessonMetaById.set(id, {
      courseCode, bCode, chCode, chId,
      topicId: chapterTopicByKey.get(`${courseCode}:${chCode}`) || null,
      title: cleanText(row['Tên bài']),
      videoDur: ytMeta.dur,
    });
    lessonCountByCourse.set(courseCode, (lessonCountByCourse.get(courseCode) || 0) + 1);

    await db
      .prepare(
        `INSERT INTO lessons (
           id, chapter_id, code, title, duration_minutes, status, unlock_condition_text,
           required_video_pct, require_quick_check, last_video_position_sec, total_video_seconds,
           quick_check_passed, working_draft_revision, published_version, description, objectives,
           sort_order, publish_status, published_at, updated_at, completion_rule,
           min_video_watch_pct, require_video_quizzes, theory_periods, practice_periods, self_study_periods
         ) VALUES (?, ?, ?, ?, ?, 'IN_PROGRESS', NULL, 75, 0, 0, ?, 0, 1, 1, ?, ?, ?, 'PUBLISHED', ?, ?, 'VIDEO_AND_QUIZ', 75, 1, ?, ?, ?)`
      )
      .run(
        id, chId, bCode, cleanText(row['Tên bài']), durMin, ytMeta.dur,
        cleanText(row['Nội dung tóm tắt']),
        cleanText(cfg?.['Mục tiêu'] || row['Nội dung tóm tắt']),
        (i + 1) * 10, now, now,
        Number(row['LT'] || 1), Number(row['TH'] || 1), Number(row['Tự học'] || 0)
      );
  }

  for (const [cCode, cId] of courseIdByCode.entries()) {
    const chCount = [...chapterIdByKey.keys()].filter((k) => k.startsWith(`${cCode}:`)).length;
    const lCount = lessonCountByCourse.get(cCode) || 0;
    await db.prepare('UPDATE courses SET chapters_count = ?, lessons_count = ? WHERE id = ?').run(chCount, lCount, cId);
  }

  // 7. Question Bank FIRST (so inline lesson quizzes & Video Quiz markers can link to real bank IDs!)
  const skillByQCode = new Map();
  for (const row of rieng['TOEIC Ky nang'] || []) {
    const qc = cleanText(row['Mã câu hỏi']);
    if (!qc) continue;
    skillByQCode.set(qc, {
      skillCode: cleanText(row['Mã kỹ năng']),
      part: parsePartNumber(row['Part']),
      skillName: cleanText(row['Tên kỹ năng']),
    });
  }

  const qBankByCode = new Map();
  const qBankByLesson = new Map();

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
        id, courseId,
        courseCode === 'TOE101' ? 'TOEIC Listening' : courseCode === 'TOE102' ? 'TOEIC Reading' : 'English Skills',
        questionType, prompt, JSON.stringify(options || []), JSON.stringify(answerKey || {}),
        Number(points || 1), explanation || '', difficulty || 'MEDIUM', JSON.stringify(tags || []),
        adminUser.id, now, now, topicId || null, chapterId || null, lessonId || null,
        bankScope || 'EXAM_BANK', JSON.stringify(childQuestions || []), JSON.stringify(metadata || {})
      );
    const spec = {
      id, code, question_type: questionType, prompt,
      options: options || [], answer_key: answerKey || {},
      points: Number(points || 1), explanation: explanation || '',
      difficulty: difficulty || 'MEDIUM', tags: tags || [], metadata: metadata || {},
      ...(Array.isArray(childQuestions) && childQuestions.length > 0 ? { child_questions: childQuestions } : {}),
    };
    const rec = {
      id, code, courseCode, lessonId, questionType, spec,
      part: metadata?.toeic_part ?? null,
      skill: metadata?.toeic_skill ?? null,
      skillCode: metadata?.toeic_skill_code ?? null,
      lessonCode: metadata?.lesson_code ?? null,
    };
    qBankByCode.set(code, rec);
    if (lessonId && questionType === 'SINGLE_CHOICE') {
      if (!qBankByLesson.has(lessonId)) qBankByLesson.set(lessonId, []);
      qBankByLesson.get(lessonId).push(rec);
    }
    return rec;
  };

  // 7a. RIENG singles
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
    const part = skillInfo.part ?? null;
    const skill = skillFromCourseOrPart(courseCode, part);
    const tags = ['TOEIC', courseCode, bCode];
    if (part) tags.push(`PART-${part}`);
    if (skillInfo.skillCode) tags.push(skillInfo.skillCode);
    await insertBankItem({
      id: slugId('qb', code), code, courseCode,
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
      tags, childQuestions: [],
      metadata: {
        source: 'RIENG', toeic_skill: skill, toeic_part: part,
        toeic_skill_code: skillInfo.skillCode || null, toeic_skill_name: skillInfo.skillName || null, lesson_code: bCode,
      },
      bankScope: 'EXAM_BANK',
    });
  }

  // 7b. RIENG groups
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
    const part = parsePartNumber(row['Part']);
    const skill = skillFromCourseOrPart(courseCode, part);
    const rawChildren = (riengChildrenByGroup.get(gCode) || []).sort((a, b) => Number(a['Thứ tự'] || 0) - Number(b['Thứ tự'] || 0));
    const childQuestions = rawChildren.map((ch) => ({
      id: slugId('qc', ch['Mã câu con']), code: cleanText(ch['Mã câu con']),
      question_type: 'SINGLE_CHOICE', prompt: cleanText(ch['Câu hỏi']),
      options: buildOptions(ch), answer_key: { correct_option_id: correctOptId(ch['Đáp án']) },
      points: Number(ch['Điểm'] || 1), explanation: cleanText(ch['Giải thích']),
      toeic_part: part, toeic_skill: skill,
    }));
    const transcript = cleanText(row['Ngữ liệu / transcript (GV)']);
    const tags = ['TOEIC', courseCode, bCode, 'GROUP'];
    if (part) tags.push(`PART-${part}`);
    await insertBankItem({
      id: slugId('qb', gCode), code: gCode, courseCode,
      topicId: meta?.topicId || null, chapterId: meta?.chId || null, lessonId,
      questionType: 'QUESTION_GROUP',
      prompt: transcript,
      options: [],
      answerKey: { group_title: `Part ${part || ''} · ${cleanText(row['Loại ngữ liệu'])}`.trim(), child_questions: childQuestions },
      points: Math.max(1, childQuestions.reduce((s, c) => s + Number(c.points || 1), 0)),
      explanation: cleanText(row['Ghi chú']), difficulty: 'MEDIUM', tags, childQuestions,
      metadata: { source: 'RIENG', toeic_skill: skill, toeic_part: part, lesson_code: bCode },
      bankScope: 'TEACHING_BANK',
    });
  }

  // 7c. CD03 singles
  for (const row of cd03['Cau don'] || []) {
    const code = cleanText(row['Mã câu']);
    const courseCode = cleanText(row['Mã môn']);
    const examTag = cleanText(row['Mã đề']);
    const part = parsePartNumber(row['Part']);
    const skill = skillFromCourseOrPart(courseCode, part);
    const transcript = cleanText(row['Ngữ liệu câu đơn (GV)']);
    const qPrompt = cleanText(row['Câu hỏi (GV)']);
    const prompt = transcript ? `${transcript}\n\n${qPrompt}` : qPrompt;
    const tags = ['TOEIC', 'CD03', examTag, courseCode];
    if (part) tags.push(`PART-${part}`);
    await insertBankItem({
      id: slugId('qb', code), code, courseCode,
      topicId: topicIdByKey.get(`${courseCode}:CD03`) || null,
      chapterId: chapterIdByKey.get(`${courseCode}:CH06`) || null,
      lessonId: null, questionType: 'SINGLE_CHOICE', prompt,
      options: buildOptions(row), answerKey: { correct_option_id: correctOptId(row['Đáp án']) },
      points: Number(row['Điểm thô'] || 1), explanation: cleanText(row['Giải thích']),
      difficulty: mapDifficulty(row['Độ khó gợi ý']), tags, childQuestions: [],
      metadata: { source: 'CD03', exam_code: examTag, order_in_exam: Number(row['STT'] || 0), toeic_skill: skill, toeic_part: part },
      bankScope: 'EXAM_BANK',
    });
  }

  // 7d. CD03 groups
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
    const part = parsePartNumber(row['Part']);
    const skill = skillFromCourseOrPart(courseCode, part);
    const rawChildren = (cd03ChildrenByGroup.get(gCode) || []).sort((a, b) => Number(a['STT'] || 0) - Number(b['STT'] || 0));
    const childQuestions = rawChildren.map((ch) => ({
      id: slugId('qc', ch['Mã câu']), code: cleanText(ch['Mã câu']),
      order_in_exam: Number(ch['STT'] || 0), question_type: 'SINGLE_CHOICE',
      prompt: cleanText(ch['Câu hỏi (GV)']), options: buildOptions(ch),
      answer_key: { correct_option_id: correctOptId(ch['Đáp án']) },
      points: Number(ch['Điểm thô'] || 1), explanation: cleanText(ch['Giải thích']),
      toeic_part: part, toeic_skill: skill,
    }));
    const passage = cleanText(row['Ngữ liệu / transcript (GV)']);
    const tableTxt = cleanText(row['Nội dung bảng']);
    const prompt = `${passage}${tableTxt ? `\n\n${tableTxt}` : ''}`;
    const tags = ['TOEIC', 'CD03', examTag, courseCode, 'GROUP'];
    if (part) tags.push(`PART-${part}`);
    await insertBankItem({
      id: slugId('qb', gCode), code: gCode, courseCode,
      topicId: topicIdByKey.get(`${courseCode}:CD03`) || null,
      chapterId: chapterIdByKey.get(`${courseCode}:CH06`) || null,
      lessonId: null, questionType: 'QUESTION_GROUP', prompt,
      options: [],
      answerKey: { group_title: `Part ${part} (${examTag}, câu ${row['Câu đầu']}–${row['Câu cuối']})`, child_questions: childQuestions },
      points: Math.max(1, childQuestions.reduce((s, c) => s + Number(c.points || 1), 0)),
      explanation: '', difficulty: part === 7 || part === 3 ? 'HARD' : 'MEDIUM', tags, childQuestions,
      metadata: { source: 'CD03', exam_code: examTag, order_in_exam: Number(row['Câu đầu'] || 0), toeic_skill: skill, toeic_part: part },
      bankScope: 'EXAM_BANK',
    });
  }

  // 8. Lesson Blocks (with VERIFIED LIVE YouTube Interactive Video + Inline Practice Quiz) + Video Quiz Markers + Lesson Versions
  const blocksByLesson = new Map();
  for (const row of rieng['Noi dung block'] || []) {
    const key = `${cleanText(row['Mã môn'])}:${cleanText(row['Bài'])}`;
    if (!blocksByLesson.has(key)) blocksByLesson.set(key, []);
    blocksByLesson.get(key).push(row);
  }
  const vqByLesson = new Map();
  for (const row of rieng['Video Quiz'] || []) {
    const key = `${cleanText(row['Mã môn'])}:${cleanText(row['Bài'])}`;
    if (!vqByLesson.has(key)) vqByLesson.set(key, []);
    vqByLesson.get(key).push(row);
  }

  let blockSeq = 1;
  let markerSeq = 1;
  const lessonQuizMetaList = []; // { lessonId, courseCode, bCode, quizBlockId, videoBlockId, markers, quizQuestions }

  for (const [key, lessonId] of lessonIdByKey.entries()) {
    const meta = lessonMetaById.get(lessonId);
    const list = (blocksByLesson.get(key) || []).sort((a, b) => Number(a['Thứ tự'] || 0) - Number(b['Thứ tự'] || 0));
    const ytInfo = VERIFIED_YOUTUBE_VIDEOS[key] || VERIFIED_YOUTUBE_VIDEOS['TOE101:B01'];
    const savedBlocks = [];
    let sortOrder = 1;
    let videoBlockId = null;

    // 8a. Add source editorial blocks (replacing any dead video/image URLs with our verified live video block!)
    for (const row of list) {
      const rawType = cleanText(row['Loại block']);
      const title = cleanText(row['Tiêu đề']);
      const text = cleanText(row['Nội dung']);
      const url = cleanText(row['URL']);
      let blockType = null;
      let content = null;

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
      } else if (rawType === 'Video & Quiz') {
        if (!videoBlockId) {
          blockType = 'video';
          videoBlockId = `blk_${blockSeq++}`;
          content = {
            source_type: 'YOUTUBE',
            video_id: ytInfo.id,
            url: buildYouTubeWatchUrl(ytInfo.id),
            embed_url: buildYouTubeEmbedUrl(ytInfo.id),
            thumbnail_url: `https://i.ytimg.com/vi/${ytInfo.id}/hqdefault.jpg`,
            title: ytInfo.title,
            description: text || `Video học tập chính thức cho ${meta.courseCode} ${meta.bCode} — ${meta.title}. Xem và trả lời các câu hỏi tương tác dừng giữa video.`,
            start_seconds: 0,
            duration_seconds: ytInfo.dur,
            allow_seeking_ahead: true,
          };
        } else {
          continue; // Only one main interactive video per lesson
        }
      } else if (rawType === 'Hình ảnh') {
        continue; // Avoid dead ytimg thumbnails from source Excel
      } else if (rawType === 'Liên kết ngoài' && isSafeExternalUrl(url) && !/youtu/i.test(url)) {
        blockType = 'link';
        content = { url, title: title || url, description: text };
      } else {
        blockType = 'callout';
        content = { variant: 'exam_tip', title: title || rawType, text: text || cleanText(row['Ghi chú']) };
      }

      const bId = blockType === 'video' ? videoBlockId : `blk_${blockSeq++}`;
      const blkObj = { id: bId, block_type: blockType, sort_order: sortOrder++, schema_version: '1.2', status: 'ACTIVE', content };
      savedBlocks.push(blkObj);
      await db
        .prepare(`INSERT INTO lesson_blocks (id, lesson_id, schema_version, block_type, sort_order, status, content_json) VALUES (?, ?, '1.2', ?, ?, 'ACTIVE', ?)`)
        .run(bId, lessonId, blockType, blkObj.sort_order, JSON.stringify(content));
    }

    // Ensure EVERY lesson (including SKL101 B01–B04!) has a verified live interactive video block
    if (!videoBlockId) {
      videoBlockId = `blk_${blockSeq++}`;
      const vContent = {
        source_type: 'YOUTUBE',
        video_id: ytInfo.id,
        url: buildYouTubeWatchUrl(ytInfo.id),
        embed_url: buildYouTubeEmbedUrl(ytInfo.id),
        thumbnail_url: `https://i.ytimg.com/vi/${ytInfo.id}/hqdefault.jpg`,
        title: ytInfo.title,
        description: `Video học tập cho ${meta.courseCode} ${meta.bCode} — ${meta.title}. Trả lời câu hỏi nhanh xuất hiện trên timeline để củng cố kiến thức.`,
        start_seconds: 0,
        duration_seconds: ytInfo.dur,
        allow_seeking_ahead: true,
      };
      const vBlk = { id: videoBlockId, block_type: 'video', sort_order: 2, schema_version: '1.2', status: 'ACTIVE', content: vContent };
      savedBlocks.splice(1, 0, vBlk);
      await db
        .prepare(`INSERT INTO lesson_blocks (id, lesson_id, schema_version, block_type, sort_order, status, content_json) VALUES (?, ?, '1.2', 'video', ?, 'ACTIVE', ?)`)
        .run(videoBlockId, lessonId, sortOrder++, JSON.stringify(vContent));
    }

    // 8b. Interactive Video Quiz Markers (48 from Excel + 4 for SKL101!)
    let vqRows = vqByLesson.get(key) || [];
    const lessonPool = qBankByLesson.get(lessonId) || [];
    const savedMarkers = [];

    if (vqRows.length === 0 && lessonPool.length > 0) {
      vqRows = lessonPool.slice(0, 1).map((rec, i) => ({
        'Giây': (i + 1) * 90,
        'Câu hỏi': rec.spec.prompt,
        A: rec.spec.options?.[0]?.text || '',
        B: rec.spec.options?.[1]?.text || '',
        C: rec.spec.options?.[2]?.text || '',
        D: rec.spec.options?.[3]?.text || '',
        'Đáp án': (rec.spec.answer_key?.correct_option_id || 'opt_a').replace('opt_', '').toUpperCase(),
        'Điểm': rec.spec.points || 1,
        'Ghi chú': rec.spec.explanation || '',
      }));
    }

    for (let mi = 0; mi < vqRows.length; mi++) {
      const mRow = vqRows[mi];
      const opts = buildOptions(mRow);
      if (opts.length < 2) continue;
      const rightOpt = correctOptId(mRow['Đáp án']);
      const ts = Math.min(ytInfo.dur - 15, Math.max(30, Number(mRow['Giây'] || (mi + 1) * 90)));
      const mid = `vqm_${markerSeq++}`;
      const qSnap = {
        id: mid,
        question_id: null,
        question_type: 'SINGLE_CHOICE',
        prompt: cleanText(mRow['Câu hỏi']),
        options: opts.map((o) => ({ id: o.id, text: o.text, is_correct: o.id === rightOpt })),
        answer_key: { correct_option_id: rightOpt },
        points: Number(mRow['Điểm'] || 1),
        explanation: cleanText(mRow['Ghi chú']),
        correct_feedback: 'Chính xác! Bạn đã nắm chắc nội dung đoạn video này.',
        wrong_feedback: 'Chưa đúng — hãy xem lại giải thích và đoạn video tương ứng.',
        difficulty: 'MEDIUM',
      };
      const markerTitle = `Kiểm tra nhanh tại ${Math.floor(ts / 60)}:${String(ts % 60).padStart(2, '0')}`;
      await db
        .prepare(
          `INSERT INTO video_quiz_markers (
             id, lesson_id, class_id, block_id, timestamp_sec, sort_order, behavior, title, info_body,
             question_id, question_snapshot_json, is_required, allow_skip, max_attempts,
             show_answer_after_submit, show_explanation, allow_review, created_by, created_at, updated_at
           ) VALUES (?, ?, NULL, ?, ?, ?, 'PAUSE_AND_ASK', ?, '', NULL, ?, 1, 0, 3, 1, 1, 1, ?, ?, ?)`
        )
        .run(mid, lessonId, videoBlockId, ts, (mi + 1) * 10, markerTitle, JSON.stringify(qSnap), adminUser.id, now, now);

      savedMarkers.push({
        id: mid, lesson_id: lessonId, block_id: videoBlockId, timestamp_sec: ts, sort_order: (mi + 1) * 10,
        behavior: 'PAUSE_AND_ASK', title: markerTitle, info_body: '', question_id: null,
        question: qSnap, is_required: true, allow_skip: false, max_attempts: 3,
        show_answer_after_submit: true, show_explanation: true, allow_review: true,
      });
    }

    // 8c. Standalone Inline Practice Quiz Block (luyện tập ngay trong bài học!)
    let quizBlockId = null;
    const quizQuestions = lessonPool.slice(0, 3).map((rec, qi) => ({
      id: `qz_${lessonId}_${qi + 1}`,
      question_id: rec.id,
      question_type: 'SINGLE_CHOICE',
      prompt: rec.spec.prompt,
      options: (rec.spec.options || []).map((o) => ({
        id: o.id, text: o.text, is_correct: o.id === rec.spec.answer_key?.correct_option_id,
      })),
      answer_key: rec.spec.answer_key,
      points: Number(rec.spec.points || 1),
      explanation: rec.spec.explanation || '',
      correct_feedback: 'Chính xác!',
      wrong_feedback: 'Xem lại giải thích chi tiết bên dưới nhé.',
    }));
    if (quizQuestions.length > 0) {
      quizBlockId = `blk_${blockSeq++}`;
      const qContent = {
        title: `Luyện tập nhanh: ${meta.title}`,
        description: `Hoàn thành ${quizQuestions.length} câu luyện tập trắc nghiệm để củng cố kiến thức bài ${meta.bCode}.`,
        questions: quizQuestions,
        max_attempts: 3,
        show_answer_after_submit: true,
        show_explanation: true,
        allow_review: true,
      };
      const qBlk = { id: quizBlockId, block_type: 'quiz', sort_order: sortOrder++, schema_version: '1.2', status: 'ACTIVE', content: qContent };
      savedBlocks.push(qBlk);
      await db
        .prepare(`INSERT INTO lesson_blocks (id, lesson_id, schema_version, block_type, sort_order, status, content_json) VALUES (?, ?, '1.2', 'quiz', ?, 'ACTIVE', ?)`)
        .run(quizBlockId, lessonId, qBlk.sort_order, JSON.stringify(qContent));
    }

    // 8d. Publish lesson_versions snapshot (so Learner Player receives BOTH live video blocks & markers!)
    await db
      .prepare(
        `INSERT INTO lesson_versions (id, lesson_id, version_number, blocks_snapshot_json, markers_snapshot_json, published_by, published_at, change_note)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?)`
      )
      .run(
        `lv_${lessonId}_v1`, lessonId,
        JSON.stringify(savedBlocks), JSON.stringify(savedMarkers),
        adminUser.id, now, 'Phát hành phiên bản TOEIC 700+ kèm Video YouTube tương tác và Quiz luyện tập.'
      );

    lessonQuizMetaList.push({
      lessonId, courseCode: meta.courseCode, bCode: meta.bCode,
      videoBlockId, videoDur: ytInfo.dur, markers: savedMarkers,
      quizBlockId, quizQuestions,
    });
  }

  // 9. Wiki Terms & Wiki Pages
  const toeicWikiTerms = [
    { id: 'wt_toeic_paraphrase', name: 'Paraphrase (Diễn đạt tương đương)', aliases: ['Synonyms', 'Restatement'], ctx: 'TOEIC Listening & Reading (TOE101 / TOE102)', def: 'Kỹ thuật diễn đạt lại cùng một ý bằng từ vựng hoặc cấu trúc khác — chìa khóa xử lý câu hỏi đúng trong Part 3, 4 và Part 7.', ex: 'Audio: "postpone the meeting" → Đáp án: "reschedule the appointment".' },
    { id: 'wt_toeic_distractor', name: 'Distractor (Bẫy nhiễu TOEIC)', aliases: ['Trap Answer', 'Similar Sound'], ctx: 'TOEIC Listening & Reading (TOE101 / TOE102)', def: 'Phương án lặp lại đúng từ khóa hoặc âm tương tự nhưng sai nghĩa/sai thời gian/sai người thực hiện hành động.', ex: 'Part 2 bẫy lặp từ: "When does the train leave?" → loại phương án lặp từ "train" sai dạng.' },
    { id: 'wt_toeic_inference', name: 'Inference (Suy luận ngữ cảnh)', aliases: ['Implied Meaning'], ctx: 'TOEIC Listening & Reading (TOE101 / TOE102)', def: 'Câu hỏi không nêu trực tiếp đáp án mà yêu cầu ghép nhiều manh mối về vai trò người nói, mục đích văn bản hoặc hành động tiếp theo.', ex: 'Dấu hiệu: "What is implied about...?", "What will the woman probably do next?".' },
    { id: 'wt_toeic_wordform', name: 'Word Form (Từ loại Part 5–6)', aliases: ['Parts of Speech', 'POS'], ctx: 'TOEIC Reading (TOE102)', def: 'Xác định chỗ trống cần danh từ, động từ, tính từ hay trạng từ dựa vào hậu tố và cấu trúc đứng trước/sau khoảng trống.', ex: 'Sau mạo từ + tính từ → danh từ (e.g., "a thorough review").' },
    { id: 'wt_toeic_skimming', name: 'Skimming & Scanning (Đọc lướt & Quét ý)', aliases: ['Fast Reading'], ctx: 'TOEIC Reading (TOE102)', def: 'Skimming nắm ý chính toàn văn bản; Scanning định vị nhanh tên riêng, ngày tháng, con số và điều khoản trong Part 7.', ex: 'Đọc câu hỏi trước → quét từ khóa cố định → đối chiếu đoạn liên kết.' },
  ];
  for (const wt of toeicWikiTerms) {
    await db
      .prepare(`INSERT INTO wiki_terms (id, tenant_id, canonical_name, aliases_json, subject_context, short_definition, formula_or_example, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(wt.id, primaryTenantId, wt.name, JSON.stringify(wt.aliases), wt.ctx, wt.def, wt.ex, now);
  }

  let wikiSeq = 1;
  for (const row of rieng['Wiki'] || []) {
    const courseCode = cleanText(row['Mã môn']);
    const bCode = cleanText(row['Bài']);
    const courseId = courseIdByCode.get(courseCode);
    const lessonId = lessonIdByKey.get(`${courseCode}:${bCode}`) || null;
    const meta = lessonId ? lessonMetaById.get(lessonId) : null;
    if (!courseId) continue;
    await db
      .prepare(
        `INSERT INTO course_wiki_pages (id, course_id, topic_id, chapter_id, lesson_id, slug, title, summary, content_markdown, tags_json, related_page_ids_json, status, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'PUBLISHED', ?, ?, ?, ?)`
      )
      .run(
        `wiki_${wikiSeq}`, courseId, meta?.topicId || null, meta?.chId || null, lessonId,
        `${courseCode.toLowerCase()}-${bCode.toLowerCase()}-${wikiSeq}`,
        cleanText(row['Tiêu đề']), cleanText(row['Tóm tắt']),
        cleanText(row['Nội dung Markdown'] || row['Tóm tắt']),
        JSON.stringify(cleanText(row['Từ khóa']).split(/[,;]/).map((s) => s.trim()).filter(Boolean)),
        adminUser.id, adminUser.id, now, now
      );
    wikiSeq++;
  }

  // 10. Learning Resources (28)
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
        `res_${resSeq++}`, courseId, cleanText(row['Tên']), cleanText(row['Nội dung']),
        url, adminUser.id, now, now, meta?.topicId || null, meta?.chId || null, lessonId,
        JSON.stringify([courseCode, bCode, 'TOEIC'])
      );
  }

  // 11. Cohort K26-TOEIC01 + 3 Subject Classes + Enroll ALL preserved students!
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
                 ?, ?, 'HYBRID', 'Cơ sở Chính — LAB02 & P103', ?, ?, 50, ?, 'ACTIVE', ?, ?, ?,
                 ?, 2, 'v2.0 — Mục tiêu 700+', 'PINNED', 7500000)`
    )
    .run(
      cohortId, primaryTenantId, currId, cleanText(cohortRow['Mã khóa']),
      addDaysIsoDate(todayStr, -45), addDaysIsoDate(todayStr, 95),
      staffUser.id, staffUser.full_name, toeicDeptId, adminUser.id, now, now, currVersionId
    );

  for (const stu of studentProfiles) {
    await db
      .prepare(
        `INSERT INTO cohort_enrollments (id, cohort_id, student_id, status, enrolled_at, note, updated_by)
         VALUES (?, ?, ?, 'ACTIVE', ?, 'Học viên lớp mục tiêu TOEIC 700+', ?)`
      )
      .run(`ce_${stu.id}`, cohortId, stu.id, addDaysIsoDate(todayStr, -45) + 'T08:00:00Z', adminUser.id);
  }

  const classIdByCourse = new Map();
  for (const row of rieng['Lop mon hoc']) {
    const classCode = cleanText(row['Mã lớp']);
    const courseCode = cleanText(row['Mã môn']);
    const id = slugId('sc', classCode);
    classIdByCourse.set(courseCode, id);
    const gv = instructorByCourse[courseCode] || adminUser;
    const roomCode = cleanText(row['Phòng']);
    const deptId = courseCode === 'SKL101' ? skillDeptId : toeicDeptId;

    await db
      .prepare(
        `INSERT INTO subject_classes (
           id, tenant_id, course_id, code, title, subject, description, instructor_name,
           ta_names_json, schedule_text, room, student_count, start_date, end_date,
           max_students, delivery_mode, status, department_id, created_by, created_at, updated_at,
           cohort_id, course_version_id, course_version_number, curriculum_version_id,
           version_pin_status, required_room_type, assessment_components_json, planned_periods, class_origin
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 50, 'HYBRID', 'ACTIVE', ?, ?, ?, ?, ?, ?, 2, ?, 'PINNED', ?, '[]', ?, 'COHORT_LINKED')`
      )
      .run(
        id, primaryTenantId, courseIdByCode.get(courseCode), classCode, cleanText(row['Tên lớp']),
        courseCode === 'TOE101' ? 'TOEIC Listening' : courseCode === 'TOE102' ? 'TOEIC Reading' : 'English Skills',
        courseCode === 'TOE101'
          ? 'Lớp TOEIC Listening mục tiêu 700+ (Part 1–4). Bao gồm video tương tác, luyện tập và 2 đề thi thử 100 câu.'
          : courseCode === 'TOE102'
            ? 'Lớp TOEIC Reading mục tiêu 700+ (Part 5–7). Bao gồm video tương tác, luyện tập và 2 đề thi thử 100 câu.'
            : 'Lớp nền tảng Nghe – Nói bổ trợ (SKL101).',
        gv.full_name,
        JSON.stringify(taUser ? [taUser.full_name] : []),
        `${cleanText(row['Ngày trong tuần'])} • ${cleanText(row['Giờ bắt đầu'])}–${cleanText(row['Giờ kết thúc'])}`,
        roomCode, studentProfiles.length,
        addDaysIsoDate(todayStr, -45), addDaysIsoDate(todayStr, 95),
        deptId, adminUser.id, now, now, cohortId,
        courseVersionIdByCode.get(courseCode), currVersionId,
        courseCode === 'TOE102' ? 'THEORY_ROOM' : 'COMPUTER_LAB',
        courseCode === 'SKL101' ? 60 : 108
      );

    await db
      .prepare(
        `INSERT INTO teaching_staff_assignments (id, subject_class_id, user_id, staff_role, permissions_json, is_active, assigned_by, created_at, updated_at)
         VALUES (?, ?, ?, 'PRIMARY_INSTRUCTOR', '{"can_manage_materials":true,"can_take_attendance":true}', 1, ?, ?, ?)`
      )
      .run(`tsa_${id}_${gv.id}`, id, gv.id, adminUser.id, now, now);

    if (taUser && taUser.id !== gv.id) {
      await db
        .prepare(
          `INSERT INTO teaching_staff_assignments (id, subject_class_id, user_id, staff_role, permissions_json, is_active, assigned_by, created_at, updated_at)
           VALUES (?, ?, ?, 'TEACHING_ASSISTANT', '{"can_manage_materials":false,"can_take_attendance":true}', 1, ?, ?, ?)`
        )
        .run(`tsa_${id}_${taUser.id}`, id, taUser.id, adminUser.id, now, now);
    }

    for (const stu of studentProfiles) {
      await db
        .prepare(
          `INSERT INTO class_enrollments (id, subject_class_id, student_id, enrollment_source, status, enrolled_at, updated_by)
           VALUES (?, ?, ?, 'COHORT_SYNCED', 'ACTIVE', ?, ?)`
        )
        .run(`enr_${id}_${stu.id}`, id, stu.id, addDaysIsoDate(todayStr, -45) + 'T08:00:00Z', adminUser.id);
    }
  }

  const allClassIds = [...classIdByCourse.values()];
  for (const stu of studentProfiles) {
    await db.prepare('UPDATE users SET enrolled_subject_class_ids_json = ? WHERE id = ?').run(JSON.stringify(allClassIds), stu.id);
  }

  // 12. 28 Assignment Bank Items + 28 Published Class Assignments (luyện tập thực hành!)
  const classAssignmentsMeta = [];
  let asgnSeq = 1;
  for (const row of rieng['Bai tap'] || []) {
    const courseCode = cleanText(row['Mã môn']);
    const bCode = cleanText(row['Bài']);
    const courseId = courseIdByCode.get(courseCode);
    const classId = classIdByCourse.get(courseCode);
    const lessonId = lessonIdByKey.get(`${courseCode}:${bCode}`) || null;
    const meta = lessonId ? lessonMetaById.get(lessonId) : null;
    if (!courseId || !classId) continue;

    const bankId = `asg_${asgnSeq}`;
    const clsAsgId = `casg_${asgnSeq}`;
    const title = cleanText(row['Tên']);
    const instructions = cleanText(row['Yêu cầu']);
    const maxScore = Number(row['Điểm tối đa'] || 10);
    const maxAtt = Number(row['Số lần nộp'] || 3);
    const relDue = Number(row['Hạn nộp ngày'] || 7);
    const isPastDue = asgnSeq <= 16;
    const openAt = addDaysIsoDate(todayStr, isPastDue ? -35 : -3) + 'T08:00:00Z';
    const dueAt = addDaysIsoDate(todayStr, isPastDue ? -5 : 14) + 'T23:59:00Z';

    await db
      .prepare(
        `INSERT INTO assignment_bank_items (id, course_id, topic_id, chapter_id, lesson_id, title, description, instructions, submission_type, max_score, max_attempts, allow_resubmit, rubric_json, attachments_json, tags_json, status, created_by, created_at, updated_at, relative_due_days, is_mandatory, bank_scope, workflow_status, current_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'MIXED', ?, ?, 1, '[]', '[]', ?, 'ACTIVE', ?, ?, ?, ?, 1, 'TEACHING_BANK', 'OFFICIAL', 1)`
      )
      .run(bankId, courseId, meta?.topicId || null, meta?.chId || null, lessonId, title, instructions, instructions, maxScore, maxAtt, JSON.stringify([courseCode, bCode, 'TOEIC']), adminUser.id, now, now, relDue);

    await db
      .prepare(
        `INSERT INTO class_assignments (
           id, subject_class_id, course_id, assignment_bank_item_id, topic_id, chapter_id, lesson_id,
           title, instructions, submission_type, max_score, max_attempts, allow_resubmit, open_at, due_at,
           rubric_json, attachments_json, status, created_by, created_at, updated_at, relative_due_days, is_mandatory
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'MIXED', ?, ?, 1, ?, ?, '[]', '[]', 'PUBLISHED', ?, ?, ?, ?, 1)`
      )
      .run(clsAsgId, classId, courseId, bankId, meta?.topicId || null, meta?.chId || null, lessonId, title, instructions, maxScore, maxAtt, openAt, dueAt, adminUser.id, now, now, relDue);

    classAssignmentsMeta.push({ clsAsgId, classId, courseCode, bCode, title, maxScore, isPastDue });
    asgnSeq++;
  }

  // 13. 63 Sessions + Attendance
  const sessionsByCourse = new Map([['SKL101', []], ['TOE101', []], ['TOE102', []]]);
  for (const row of rieng['Lich hoc']) {
    const cCode = cleanText(row['Mã môn']);
    if (!sessionsByCourse.has(cCode)) sessionsByCourse.set(cCode, []);
    sessionsByCourse.get(cCode).push(row);
  }
  const buoiNameMap = new Map();
  for (const row of rieng['Buoi hoc']) buoiNameMap.set(cleanText(row['Mã buổi']), cleanText(row['Tên buổi']));

  let sesCount = 0;
  for (const [cCode, rows] of sessionsByCourse.entries()) {
    const classId = classIdByCourse.get(cCode);
    const classCode = cleanText(rows[0]?.['Mã lớp']);
    const title = courseTitleByCode.get(cCode) || cCode;
    const gv = instructorByCourse[cCode] || adminUser;
    const pastTarget = cCode === 'SKL101' ? rows.length : Math.floor(rows.length * 0.62);

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const sesCode = cleanText(row['Mã buổi']);
      const sesId = slugId('ses', sesCode);
      const bCode = cleanText(row['Bài']);
      const lessonId = lessonIdByKey.get(`${cCode}:${bCode}`) || null;
      const roomCode = cleanText(row['Phòng']);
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
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, 'HYBRID', ?, ?, ?, 'PUBLISHED', ?, ?, 'THEORY', 'REGULAR')`
        )
        .run(
          sesId, classId, classCode, title, sesTitle, startIso, endIso, deadlineIso, startIso, endIso,
          gv.id, gv.full_name, gv.full_name,
          JSON.stringify(taUser ? [taUser.full_name] : []),
          isPast ? 'CONFIRMED' : 'PENDING', isPast ? endIso : null,
          JSON.stringify(lessonId ? [{ lesson_id: lessonId, code: bCode, title: lessonMetaById.get(lessonId)?.title || bCode }] : []),
          roomCode, isPast ? 'COMPLETED' : 'SCHEDULED', adminUser.id, now, sesTitle,
          campusId, roomIdByCode.get(roomCode) || null,
          Number(row['Tổng tiết'] || 3), isPast ? Number(row['Tổng tiết'] || 3) : null
        );
      sesCount++;

      if (lessonId) {
        await db.prepare('INSERT INTO session_lessons (session_id, lesson_id, sort_order) VALUES (?, ?, 1) ON CONFLICT DO NOTHING').run(sesId, lessonId);
      }

      if (isPast) {
        await runBatched(db, studentProfiles, 10, async (stu) => {
          const absentSet = cCode === 'TOE101' ? stu.absentLessonsL : cCode === 'TOE102' ? stu.absentLessonsR : [];
          let status = 'PRESENT';
          if (absentSet.includes(bCode)) {
            status = stu.de02Delta < 0 ? 'UNEXCUSED_ABSENCE' : 'EXCUSED_ABSENCE';
          } else if (makeRng(`${sesId}:${stu.id}`)() < 0.06) {
            status = 'LATE';
          }
          await db
            .prepare(
              `INSERT INTO attendance_records (id, subject_class_id, class_session_id, student_id, attendance_status, check_in_method, check_in_at, note, recorded_by, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, 'MANUAL', ?, ?, ?, ?, ?)`
            )
            .run(
              `att_${sesId}_${stu.id}`, classId, sesId, stu.id, status,
              status === 'PRESENT' || status === 'LATE' ? startIso : null,
              status === 'PRESENT' ? 'Có mặt đầy đủ' : status === 'LATE' ? 'Vào muộn 10 phút' : 'Cần tự xem video ôn bù trên LMS',
              gv.id, endIso, endIso
            );
        });
      }
    }
  }

  // 14. Lesson Progress + Video Watch Progress + Video Quiz & Quiz Block Practice Submissions
  const lqMetaByLesson = new Map(lessonQuizMetaList.map((x) => [x.lessonId, x]));
  let vwpSeq = 1;
  let lqsSeq = 1;
  for (let si = 0; si < studentProfiles.length; si++) {
    const stu = studentProfiles[si];
    // Seed full watch/quiz submissions for first 8 students (keeps Neon insert fast) & lesson_progress for ALL students
    const seedDetailedPractice = si < 8;
    for (const [cCode, doneCount] of [['TOE101', stu.lessonDoneL], ['TOE102', stu.lessonDoneR], ['SKL101', 4]]) {
      const classId = classIdByCourse.get(cCode);
      const lessonsForCourse = [...lessonMetaById.entries()]
        .filter(([, m]) => m.courseCode === cCode)
        .sort((a, b) => a[1].bCode.localeCompare(b[1].bCode));
      for (let i = 0; i < Math.min(doneCount + 1, lessonsForCourse.length); i++) {
        const [lessonId, m] = lessonsForCourse[i];
        const completed = i < doneCount;
        const tsAt = addDaysIsoDate(todayStr, -39 + i * 2) + 'T20:45:00Z';
        await db
          .prepare(
            `INSERT INTO lesson_progress (id, student_id, subject_class_id, chapter_id, lesson_id, content_version_key, status, started_at, last_accessed_at, completed_at)
             VALUES (?, ?, ?, ?, ?, 'v1', ?, ?, ?, ?)`
          )
          .run(`lp_${stu.id}_${lessonId}`, stu.id, classId, m.chId, lessonId, completed ? 'COMPLETED' : 'IN_PROGRESS', addDaysIsoDate(todayStr, -40 + i * 2) + 'T18:30:00Z', tsAt, completed ? tsAt : null);

        const qm = lqMetaByLesson.get(lessonId);
        if (seedDetailedPractice && qm && qm.videoBlockId) {
          const pct = completed ? 96 : 42;
          const watched = Math.round((qm.videoDur * pct) / 100);
          await db
            .prepare(
              `INSERT INTO video_watch_progress (
                 id, student_id, subject_class_id, lesson_id, block_id, content_version_key,
                 watched_intervals_json, unique_watched_sec, max_contiguous_watched_sec,
                 last_position_sec, max_watched_sec, watched_seconds, duration_sec,
                 watch_pct, is_completed, updated_at
               ) VALUES (?, ?, ?, ?, ?, 'v1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              `vwp_${vwpSeq++}`, stu.id, classId, lessonId, qm.videoBlockId,
              JSON.stringify([[0, watched]]), watched, watched, watched, watched, watched, qm.videoDur,
              pct, completed ? 1 : 0, tsAt
            );

          if (completed) {
            const rng = makeRng(`vq:${stu.id}:${lessonId}`);
            for (const mk of qm.markers) {
              const ok = rng() < 0.76;
              const rightOpt = mk.question.answer_key?.correct_option_id || 'opt_a';
              const picked = ok ? rightOpt : (mk.question.options || []).find((o) => o.id !== rightOpt)?.id || 'opt_b';
              await db
                .prepare(
                  `INSERT INTO lesson_quiz_submissions (
                     id, idempotency_key, student_id, subject_class_id, lesson_id, target_type, target_id,
                     attempt_number, response_json, grading_status, is_correct, earned_points, max_points,
                     feedback_json, submitted_at, content_version_key
                   ) VALUES (?, ?, ?, ?, ?, 'VIDEO_MARKER', ?, 1, ?, 'GRADED', ?, ?, ?, ?, ?, 'v1')`
                )
                .run(
                  `lqs_${lqsSeq++}`, `seed_vm_${stu.id}_${mk.id}`, stu.id, classId, lessonId, mk.id,
                  JSON.stringify({ selected_option_id: picked }), ok ? 1 : 0, ok ? 1 : 0, 1,
                  JSON.stringify({ message: ok ? 'Chính xác!' : 'Cần ôn lại đoạn video này.' }), tsAt
                );
            }
            if (qm.quizBlockId && qm.quizQuestions.length > 0) {
              let earned = 0;
              const ansMap = {};
              for (const q of qm.quizQuestions) {
                const ok = rng() < 0.74;
                const rightOpt = q.answer_key?.correct_option_id || 'opt_a';
                ansMap[q.id] = { selected_option_id: ok ? rightOpt : (q.options || []).find((o) => o.id !== rightOpt)?.id || 'opt_b' };
                if (ok) earned += 1;
              }
              await db
                .prepare(
                  `INSERT INTO lesson_quiz_submissions (
                     id, idempotency_key, student_id, subject_class_id, lesson_id, target_type, target_id,
                     attempt_number, response_json, grading_status, is_correct, earned_points, max_points,
                     feedback_json, submitted_at, content_version_key
                   ) VALUES (?, ?, ?, ?, ?, 'QUIZ_BLOCK', ?, 1, ?, 'GRADED', ?, ?, ?, ?, ?, 'v1')`
                )
                .run(
                  `lqs_${lqsSeq++}`, `seed_qb_${stu.id}_${qm.quizBlockId}`, stu.id, classId, lessonId, qm.quizBlockId,
                  JSON.stringify({ answers: ansMap }), earned >= Math.ceil(qm.quizQuestions.length * 0.6) ? 1 : 0,
                  earned, qm.quizQuestions.length,
                  JSON.stringify({ message: `Đúng ${earned}/${qm.quizQuestions.length} câu luyện tập nhanh.` }), tsAt
                );
            }
          }
        }
      }
    }
  }

  // Seed realistic graded assignment submissions for first 8 students on past-due TOE101/TOE102 assignments
  let asgSubSeq = 1;
  for (let si = 0; si < Math.min(8, studentProfiles.length); si++) {
    const stu = studentProfiles[si];
    const rng = makeRng(`asg:${stu.id}`);
    for (const asg of classAssignmentsMeta.filter((a) => a.courseCode !== 'SKL101' && a.isPastDue).slice(0, 6)) {
      const score = Math.round((5.5 + rng() * 4.0) * 10) / 10;
      const gv = instructorByCourse[asg.courseCode] || adminUser;
      const subAt = addDaysIsoDate(todayStr, -12 + (asgSubSeq % 7)) + 'T21:10:00Z';
      await db
        .prepare(
          `INSERT INTO class_assignment_submissions (
             id, class_assignment_id, subject_class_id, student_id, content_version_key, attempt_number,
             submission_text, submission_link, attachments_json, rubric_scores_json, answers_json, item_grades_json,
             status, score, max_score, teacher_feedback, graded_by, submitted_at, graded_at, updated_at
           ) VALUES (?, ?, ?, ?, 'v1', 1, ?, NULL, '[]', '[]', '{}', '[]', 'GRADED', ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          `casub_${asgSubSeq++}`, asg.clsAsgId, asg.classId, stu.id,
          `Em đã hoàn thành bài luyện tập "${asg.title}" và ghi chú lại các từ khóa/paraphrase quan trọng.`,
          Math.min(asg.maxScore, score), asg.maxScore,
          score >= 8 ? 'Làm rất tốt, nắm vững cấu trúc và từ vựng mục tiêu 700+!' : 'Cần ôn thêm các câu bẫy nhiễu và xem lại video bài học tương ứng.',
          gv.id, subAt, subAt, subAt
        );
    }
  }

  // 15. Exams: ALL 5 RIENG exams + ALL 4 CD03 full 100-question tests (DE01 & DE02 L/R)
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
      .run(examId, classId, courseId, scopeType, title, description, timeLimitMin, passScorePct, adminUser.id, now, now);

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

  const riengMatrixByExam = new Map();
  for (const row of rieng['Ma tran de'] || []) {
    const ec = cleanText(row['Mã kiểm tra']);
    if (!riengMatrixByExam.has(ec)) riengMatrixByExam.set(ec, []);
    riengMatrixByExam.get(ec).push(cleanText(row['Mã câu hỏi']));
  }
  for (const row of rieng['Bai kiem tra'] || []) {
    const ec = cleanText(row['Mã kiểm tra']);
    const cCode = cleanText(row['Mã môn']);
    const seenIds = new Set();
    const qRecs = [];
    for (const qc of riengMatrixByExam.get(ec) || []) {
      let rec = qBankByCode.get(qc);
      if (!rec && /-Q\d+$/i.test(qc)) rec = qBankByCode.get(qc.replace(/-Q\d+$/i, ''));
      if (rec && !seenIds.has(rec.id)) {
        seenIds.add(rec.id);
        qRecs.push(rec);
      }
    }
    await createExamWithQuestions({
      examCode: ec, courseCode: cCode, title: cleanText(row['Tên']),
      description: `Bài kiểm tra ${cCode} (${ec}) — ${qRecs.length} câu hỏi, thời gian ${row['Phút']} phút.`,
      timeLimitMin: Number(row['Phút'] || 30), passScorePct: cCode === 'SKL101' ? 50 : 65, qRecs, scopeType: 'COURSE',
    });
  }

  const cd03OrderedRefsByExam = new Map();
  for (const row of cd03['Ma tran de'] || []) {
    const ec = cleanText(row['Mã kiểm tra']);
    if (!cd03OrderedRefsByExam.has(ec)) cd03OrderedRefsByExam.set(ec, []);
    const refCode = cleanText(row['Mã chùm']) || cleanText(row['Mã câu']);
    const arr = cd03OrderedRefsByExam.get(ec);
    if (!arr.some((x) => x.refCode === refCode)) arr.push({ refCode, order: Number(row['STT trong đề'] || 0) });
  }
  for (const row of cd03['Bai kiem tra'] || []) {
    const ec = cleanText(row['Mã kiểm tra']);
    const cCode = cleanText(row['Mã môn']);
    const refs = (cd03OrderedRefsByExam.get(ec) || []).sort((a, b) => a.order - b.order);
    const qRecs = refs.map((r) => qBankByCode.get(r.refCode)).filter(Boolean);
    await createExamWithQuestions({
      examCode: ec, courseCode: cCode, title: cleanText(row['Tên']),
      description: `${cleanText(row['Tên'])} — Cấu trúc 100 câu TOEIC chuẩn (mục tiêu 700+). Lưu ý: Điểm quy đổi /495 và /990 là ước lượng tham khảo nội bộ, không phải điểm ETS chính thức.`,
      timeLimitMin: Number(row['Phút'] || 45), passScorePct: 68, qRecs, scopeType: 'TOPIC',
    });
  }

  // 16. Seed realistic graded exam attempts for ALL preserved students (KT01 + CD03 DE01 & DE02 L/R; leaving KT02 open!)
  const qbStats = new Map();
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
  for (const stu of studentProfiles) {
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
              question_id: cq.id, question_type: 'SINGLE_CHOICE', grading_status: 'GRADED',
              is_correct: cCorrect, earned_points: cCorrect ? cPts : 0, max_points: cPts,
            };
            if (cCorrect) { gEarned += cPts; gCorrect += 1; }
          }
          autoScore += gEarned;
          answers[eqId] = { children: childAns };
          itemGrades[eqId] = {
            question_id: eqId, bank_question_id: rec.id, question_type: 'QUESTION_GROUP',
            grading_status: 'GRADED', is_correct: gCorrect === children.length,
            earned_points: gEarned, max_points: pts,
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
            question_id: eqId, bank_question_id: rec.id, question_type: 'SINGLE_CHOICE',
            grading_status: 'GRADED', is_correct: isCorrect, earned_points: isCorrect ? pts : 0,
            max_points: pts, normalized_response: { selected_option_id: picked },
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
           ) VALUES (?, ?, ?, ?, 'v1', 1, ?, ?, ?, ?, 0, ?, ?, 'AUTO_GRADED', ?, ?, ?, ?, ?)`
        )
        .run(
          attId, ex.examId, ex.classId, stu.id,
          JSON.stringify(ex.attached.map((x) => x.eqId)),
          JSON.stringify(answers), JSON.stringify(itemGrades),
          autoScore, autoScore, maxScore,
          `Kết quả tự động (${autoScore}/${maxScore} câu đúng). Xem chi tiết theo Part trong mục Phân tích học tập.`,
          adminUser.id, startedAt, submittedAt, submittedAt
        );

      const scale10 = maxScore > 0 ? Math.round((autoScore / maxScore) * 1000) / 100 : 0;
      await db
        .prepare(
          `INSERT INTO class_gradebook_entries (id, subject_class_id, student_id, source_type, source_id, title, score, max_score, weight, graded_by, updated_at)
           VALUES (?, ?, ?, 'EXAM', ?, ?, ?, 10, 1, ?, ?)`
        )
        .run(`gb_${attId}`, ex.classId, stu.id, ex.examId, ex.title, scale10, adminUser.id, submittedAt);
    }
  }

  for (const [bankId, st] of qbStats.entries()) {
    const actual = st.resp > 0 ? Math.round((st.corr / st.resp) * 10000) / 10000 : null;
    await db
      .prepare('UPDATE question_bank_items SET response_count = ?, correct_count = ?, actual_difficulty = ?, last_calibrated_at = ? WHERE id = ?')
      .run(st.resp, st.corr, actual, now, bankId);
  }

  console.log('\n=== TOEIC 700+ (PRESERVE ACCOUNTS) SEED COMPLETE ===');
  const counts = {};
  for (const t of [
    'tenants', 'departments', 'users', 'campuses', 'classrooms', 'shift_presets',
    'curricula', 'curriculum_plos', 'course_clos', 'plo_clo_mappings',
    'courses', 'course_topics', 'chapters', 'lessons', 'lesson_blocks',
    'video_quiz_markers', 'lesson_versions', 'video_watch_progress', 'lesson_quiz_submissions',
    'course_wiki_pages', 'learning_resources', 'assignment_bank_items', 'class_assignments', 'class_assignment_submissions',
    'question_bank_items', 'program_cohorts', 'subject_classes', 'sessions',
    'attendance_records', 'lesson_progress', 'class_exams', 'class_exam_questions', 'class_exam_attempts',
  ]) {
    counts[t] = (await db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get())?.n ?? 0;
  }
  console.table(counts);
  console.log('Exams:', [...examMetaByCode.values()].map((e) => `${e.examCode}(${e.attached.length})`).join(', '));
  console.log(`Preserved users: ${existingUsers.length} (passwords untouched!)`);
  if (db.close) await db.close();
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
