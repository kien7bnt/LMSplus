/**
 * Seed dữ liệu mẫu chuyên sâu & idempotent cho phân hệ Learning Intelligence:
 * Khóa đào tạo: TOEIC Listening & Reading 550+ (`TOEIC550`)
 *
 * Bảo toàn 100% dữ liệu học viện hiện có (BE202, ENG301, GENAI102, PY101, WEB201 & 24 users).
 * Chỉ dọn dẹp theo phạm vi `TOEIC550` / `CT-TOEIC550` / `K26-TOEIC550` / `krel_demo_t550_%` / `DKT_*_DEMO` trước khi nạp lại.
 *
 * Chạy được trên cả PostgreSQL 18 và SQLite:
 *   $env:LMSPLUS_DB_CLIENT='postgres'; node scripts/seed-learning-intelligence-demo.mjs
 *   $env:LMSPLUS_DB_CLIENT='sqlite'; node scripts/seed-learning-intelligence-demo.mjs
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

process.env.LMSPLUS_SKIP_DEMO_SEED = '1';
process.env.LMSPLUS_DISABLE_OEMBED = '1';
if (!process.env.LMSPLUS_DB_CLIENT) {
  process.env.LMSPLUS_DB_CLIENT = 'sqlite';
}

// Đảm bảo nạp .env nếu chưa có biến môi trường PG khi chạy từ CLI
const envPath = path.join(REPO_ROOT, '.env');
if (fs.existsSync(envPath)) {
  const rawEnv = fs.readFileSync(envPath, 'utf8');
  for (const line of rawEnv.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

const { initSchemaAndSeed, invokeApi, db } = await import('../backend/server_fallback.mjs');
const { hashPasswordScrypt } = await import('../backend/common/security.mjs');
const { getOrInitDeploymentKey } = await import('../backend/teaching/learningIntelligence/scopeContext.mjs');
const { ensureLearningIntelligenceSystemSeed } = await import('../backend/teaching/learningIntelligence/seedSystemCatalog.mjs');
const { resolveEffectiveLiConfig } = await import('../backend/teaching/learningIntelligence/configResolver.mjs');
const { loadSafePracticeQuestionPool } = await import('../backend/teaching/learningIntelligence/recommendationEngine.mjs');
const { shadowEvaluateClassModel } = await import('../backend/teaching/learningIntelligence/aggregationService.mjs');
const { rebuildStudentProfileMastery } = await import('../backend/teaching/learningIntelligence/masteryEngine.mjs');

const COURSE_CODE = 'TOEIC550';
const CURRICULUM_CODE = 'CT-TOEIC550';
const COHORT_CODE = 'K26-TOEIC550';
const DEMO_VIDEO_URL = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';

const TOKEN_CACHE = new Map();

function expectStatus(res, expected, context = '') {
  assert.equal(
    res.status,
    expected,
    `${context ? `[${context}] ` : ''}Expected HTTP ${expected}, got ${res.status}: ${JSON.stringify(res.body)}`
  );
  return res.body?.data !== undefined ? res.body.data : res.body;
}

const api = async (method, urlPath, headers = {}, body = undefined) =>
  invokeApi(method, urlPath.startsWith('/api/') ? urlPath : `/api/v1/teaching${urlPath}`, headers, body);

async function loginAs(email) {
  if (TOKEN_CACHE.has(email)) return TOKEN_CACHE.get(email);
  const res = await invokeApi('POST', '/api/v1/elearning/auth/login', {}, { identifier: email, password: '123456' });
  expectStatus(res, 200, `login ${email}`);
  const hdr = { authorization: `Bearer ${res.body.data.access_token}` };
  TOKEN_CACHE.set(email, hdr);
  return hdr;
}

function daysAgoIso(daysAgo, hourUtc = 10, minute = 0) {
  const d = new Date(Date.now() - daysAgo * 86400 * 1000);
  d.setUTCHours(hourUtc, minute, 0, 0);
  return d.toISOString();
}

async function ensureAcademyPersonas(now) {
  const passHash = hashPasswordScrypt('123456');

  // Bảo đảm các đơn vị cơ bản tồn tại nếu chạy trên SQLite chưa chạy seed-academy
  const requiredDepts = [
    { id: 'org_root', code: 'LMSPLUS', name: 'Học viện Công nghệ & Kỹ năng Số LMSPLUS', org_type: 'ORGANIZATION', parent_id: null, desc: 'Đơn vị chủ quản toàn Học viện LMSPLUS.' },
    { id: 'dept_se', code: 'KHOA-CNPM', name: 'Khoa Kỹ thuật Phần mềm', org_type: 'FACULTY', parent_id: 'org_root', desc: 'Đào tạo Frontend, Backend, Kiến trúc Phần mềm & DevOps.' },
    { id: 'dept_skill', code: 'TT-NNSO', name: 'Trung tâm Ngoại ngữ & Kỹ năng Nghề', org_type: 'CENTER', parent_id: 'org_root', desc: 'Đào tạo Tiếng Anh CNTT, Giao tiếp Kỹ thuật & Chuẩn đầu ra nghề nghiệp.' },
  ];
  for (const d of requiredDepts) {
    const exists = await db.prepare('SELECT id FROM departments WHERE id = ? OR code = ?').get(d.id, d.code);
    if (!exists) {
      await db
        .prepare(
          `INSERT INTO departments (id, code, name, org_type, parent_id, head_user_id, description, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?, 1, ?, ?)`
        )
        .run(d.id, d.code, d.name, d.org_type, d.parent_id, d.desc, now, now);
    }
  }

  const requiredUsers = [
    { id: '99999999-9999-9999-9999-999999999999', code: 'AD00001', email: 'admin@lmsplus.edu.vn', full_name: 'Quản trị Hệ thống', roles: ['SUPER_ADMIN', 'ADMIN'], dept: 'org_root' },
    { id: '44444444-4444-4444-4444-444444444444', code: 'GVU001', email: 'giaovu@lmsplus.edu.vn', full_name: 'Cô Nguyễn Thu Trang', roles: ['ACADEMIC_STAFF'], dept: 'dept_se' },
    { id: 'gv_ngoc', code: 'GV1003', email: 'baongoc.gv@lmsplus.edu.vn', full_name: 'Cô Trần Bảo Ngọc', roles: ['HEAD_OF_DEPARTMENT', 'INSTRUCTOR'], dept: 'dept_skill' },
    { id: '11111111-1111-1111-1111-111111111111', code: 'GV1001', email: 'thuha.gv@lmsplus.edu.vn', full_name: 'Cô Lê Thu Hà', roles: ['HEAD_OF_DEPARTMENT', 'INSTRUCTOR'], dept: 'dept_se' },
    { id: '33333333-3333-3333-3333-333333333333', code: 'TG1001', email: 'minhquan.tg@lmsplus.edu.vn', full_name: 'Thầy Phạm Minh Quân', roles: ['TEACHING_ASSISTANT'], dept: 'dept_se' },
    { id: '22222222-2222-2222-2222-222222222222', code: 'HV2601', email: 'minhanh.hs@lmsplus.edu.vn', full_name: 'Nguyễn Minh Anh', roles: ['STUDENT'], dept: 'dept_se' },
    { id: 'stu_hv2615', code: 'HV2615', email: 'thanhlam.hv@lmsplus.edu.vn', full_name: 'Trần Thanh Lâm', roles: ['STUDENT'], dept: 'dept_skill' },
    { id: 'stu_hv2616', code: 'HV2616', email: 'yennnhi.hv@lmsplus.edu.vn', full_name: 'Phạm Yến Nhi', roles: ['STUDENT'], dept: 'dept_skill' },
    { id: 'stu_hv2602', code: 'HV2602', email: 'giabao.hv@lmsplus.edu.vn', full_name: 'Trần Gia Bảo', roles: ['STUDENT'], dept: 'dept_se' },
    { id: 'stu_hv2603', code: 'HV2603', email: 'ngochan.hv@lmsplus.edu.vn', full_name: 'Lê Ngọc Hân', roles: ['STUDENT'], dept: 'dept_se' },
    { id: 'stu_hv2604', code: 'HV2604', email: 'anhkhoa.hv@lmsplus.edu.vn', full_name: 'Phạm Anh Khoa', roles: ['STUDENT'], dept: 'dept_se' },
  ];

  const byEmail = {};
  for (const u of requiredUsers) {
    let row = await db.prepare('SELECT id, code, email, full_name, department_id FROM users WHERE email = ?').get(u.email);
    if (!row) {
      await db
        .prepare(
          `INSERT INTO users (id, code, email, full_name, password_hash, roles_json, department_id, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
           ON CONFLICT DO NOTHING`
        )
        .run(u.id, u.code, u.email, u.full_name, passHash, JSON.stringify(u.roles), u.dept, now);
      row = await db.prepare('SELECT id, code, email, full_name, department_id FROM users WHERE email = ?').get(u.email);
    }
    assert.ok(row?.id, `Missing required user ${u.email}`);
    byEmail[u.email] = row;
  }

  // Gắn kiêm nhiệm CONCURRENT vào TT-NNSO cho Giáo vụ + Đồng GV + Trợ giảng để thao tác trực tiếp qua Quick-Login
  const secondaryTargets = [
    { id: 'dm_demo_giaovu_skill', user: byEmail['giaovu@lmsplus.edu.vn'], title: 'Giáo vụ phụ trách TT Ngoại ngữ' },
    { id: 'dm_demo_thuha_skill', user: byEmail['thuha.gv@lmsplus.edu.vn'], title: 'Giảng viên thỉnh giảng TT Ngoại ngữ' },
    { id: 'dm_demo_minhquan_skill', user: byEmail['minhquan.tg@lmsplus.edu.vn'], title: 'Trợ giảng hỗ trợ TT Ngoại ngữ' },
  ];
  for (const s of secondaryTargets) {
    const existing = await db
      .prepare('SELECT id FROM department_memberships WHERE user_id = ? AND department_id = ?')
      .get(s.user.id, 'dept_skill');
    if (!existing) {
      await db
        .prepare(
          `INSERT INTO department_memberships (
             id, user_id, department_id, membership_type, position_title, effective_from, is_active, created_at, updated_at
           ) VALUES (?, ?, 'dept_skill', 'CONCURRENT', ?, '2026-09-01', 1, ?, ?)`
        )
        .run(s.id, s.user.id, s.title, now, now);
    } else {
      await db
        .prepare('UPDATE department_memberships SET is_active = 1, updated_at = ? WHERE id = ?')
        .run(now, existing.id);
    }
  }

  return byEmail;
}

async function cleanupPreviousDemoData(deploymentKey) {
  const oldCourses = await db.prepare('SELECT id FROM courses WHERE code = ?').all(COURSE_CODE);
  const oldCurricula = await db.prepare('SELECT id FROM curricula WHERE code = ?').all(CURRICULUM_CODE);
  const oldCohorts = await db.prepare('SELECT id FROM program_cohorts WHERE code = ?').all(COHORT_CODE);

  const courseIds = oldCourses.map((r) => r.id);
  const currIds = oldCurricula.map((r) => r.id);
  const cohortIds = oldCohorts.map((r) => r.id);

  let classIds = [];
  if (courseIds.length > 0 || cohortIds.length > 0) {
    const rows = await db
      .prepare('SELECT id FROM subject_classes WHERE course_id IN (' + (courseIds.length ? courseIds.map(() => '?').join(',') : "''") + ') OR cohort_id IN (' + (cohortIds.length ? cohortIds.map(() => '?').join(',') : "''") + ')')
      .all(...courseIds, ...cohortIds);
    classIds = [...new Set(rows.map((r) => r.id))];
  }

  // Xóa dữ liệu Learning Intelligence theo phạm vi TOEIC550
  await db.prepare("DELETE FROM knowledge_relations WHERE id LIKE 'krel_demo_t550_%'").run();

  for (const cid of courseIds) {
    await db.prepare('DELETE FROM adaptive_practice_sessions WHERE course_id = ?').run(cid);
    await db.prepare('DELETE FROM mastery_processing_jobs WHERE deployment_key = ? AND student_id IN (SELECT DISTINCT student_id FROM learning_interactions WHERE course_id = ?)').run(deploymentKey, cid);
    await db.prepare('DELETE FROM learning_interactions WHERE course_id = ?').run(cid);
    await db.prepare('DELETE FROM mastery_config_bindings WHERE scope_type = \'COURSE\' AND scope_id = ?').run(cid);
    await db.prepare('DELETE FROM knowledge_mappings WHERE course_id = ?').run(cid);
    await db.prepare('DELETE FROM exam_paper_sets WHERE course_id = ?').run(cid);
  }
  for (const clsId of classIds) {
    await db.prepare('DELETE FROM student_mastery_states WHERE last_subject_class_id = ?').run(clsId);
    await db.prepare('DELETE FROM adaptive_practice_sessions WHERE subject_class_id = ?').run(clsId);
    await db.prepare('DELETE FROM class_li_config_snapshots WHERE subject_class_id = ?').run(clsId);
    await db.prepare('DELETE FROM mastery_config_bindings WHERE scope_type = \'CLASS\' AND scope_id = ?').run(clsId);
    await db.prepare('DELETE FROM class_exams WHERE subject_class_id = ?').run(clsId);
    await db.prepare('DELETE FROM class_assignments WHERE subject_class_id = ?').run(clsId);
    await db.prepare('DELETE FROM subject_classes WHERE id = ?').run(clsId);
  }
  for (const cohId of cohortIds) {
    await db.prepare('DELETE FROM program_cohorts WHERE id = ?').run(cohId);
  }
  for (const cuId of currIds) {
    await db.prepare('DELETE FROM mastery_config_bindings WHERE scope_type = \'CURRICULUM\' AND scope_id = ?').run(cuId);
    await db.prepare('DELETE FROM curricula WHERE id = ?').run(cuId);
  }
  for (const cid of courseIds) {
    await db.prepare('DELETE FROM outcome_assessment_links WHERE course_id = ?').run(cid);
    await db.prepare('DELETE FROM course_clos WHERE course_id = ?').run(cid);
    await db.prepare('DELETE FROM assignment_bank_items WHERE course_id = ?').run(cid);
    await db.prepare('DELETE FROM question_bank_items WHERE course_id = ?').run(cid);
    await db.prepare('DELETE FROM resource_assets WHERE course_id = ?').run(cid);
    await db.prepare('DELETE FROM courses WHERE id = ?').run(cid);
  }

  // Xóa 2 mô hình Shadow DKT demo cũ (nếu có) và dọn student_model_states / student_mastery_states của các học viên mẫu nếu không còn tương tác nào khác
  await db
    .prepare("DELETE FROM mastery_model_versions WHERE model_code IN ('DKT_TOEIC_SYNTH_DEMO', 'DKT_EDNET_PART_DEMO')")
    .run();
  const demoStudentEmails = [
    'minhanh.hs@lmsplus.edu.vn',
    'thanhlam.hv@lmsplus.edu.vn',
    'yennnhi.hv@lmsplus.edu.vn',
    'giabao.hv@lmsplus.edu.vn',
    'ngochan.hv@lmsplus.edu.vn',
    'anhkhoa.hv@lmsplus.edu.vn',
  ];
  for (const em of demoStudentEmails) {
    const u = await db.prepare('SELECT id FROM users WHERE email = ?').get(em);
    if (!u) continue;
    const rem = await db
      .prepare("SELECT COUNT(*) AS n FROM learning_interactions WHERE student_id = ? AND profile_id = 'mpr_toeic_lr'")
      .get(u.id);
    if (Number(rem?.n || 0) === 0) {
      await db.prepare("DELETE FROM student_mastery_states WHERE student_id = ? AND profile_id = 'mpr_toeic_lr'").run(u.id);
      await db.prepare("DELETE FROM student_model_states WHERE student_id = ? AND profile_id = 'mpr_toeic_lr'").run(u.id);
    }
  }
}

async function main() {
  console.log(`\n=== BẮT ĐẦU KHỞI TẠO DỮ LIỆU MẪU LEARNING INTELLIGENCE (${process.env.LMSPLUS_DB_CLIENT.toUpperCase()}) ===`);
  await initSchemaAndSeed(false);
  const deploymentKey = await getOrInitDeploymentKey(db);
  await ensureLearningIntelligenceSystemSeed(db);
  const now = new Date().toISOString();

  // 1. Bảo đảm tài khoản học viện & quyền TT-NNSO
  const users = await ensureAcademyPersonas(now);

  // 2. Dọn sạch dữ liệu cũ của riêng TOEIC550 (idempotent)
  await cleanupPreviousDemoData(deploymentKey);

  // Đăng nhập các vai trò thực tế
  const ADMIN = await loginAs('admin@lmsplus.edu.vn');
  const GIAOVU = await loginAs('giaovu@lmsplus.edu.vn');
  const GV_NGOC = await loginAs('baongoc.gv@lmsplus.edu.vn');
  const GV_THUHA = await loginAs('thuha.gv@lmsplus.edu.vn');
  const ST_MINHANH = await loginAs('minhanh.hs@lmsplus.edu.vn');
  const ST_THANHLAM = await loginAs('thanhlam.hv@lmsplus.edu.vn');
  const ST_YENNHI = await loginAs('yennnhi.hv@lmsplus.edu.vn');
  const ST_GIABAO = await loginAs('giabao.hv@lmsplus.edu.vn');
  const ST_ANHKHOA = await loginAs('anhkhoa.hv@lmsplus.edu.vn');

  const gvNgocUser = users['baongoc.gv@lmsplus.edu.vn'];
  const thuHaUser = users['thuha.gv@lmsplus.edu.vn'];
  const minhQuanUser = users['minhquan.tg@lmsplus.edu.vn'];
  const minhAnhUser = users['minhanh.hs@lmsplus.edu.vn'];
  const thanhLamUser = users['thanhlam.hv@lmsplus.edu.vn'];
  const yenNhiUser = users['yennnhi.hv@lmsplus.edu.vn'];
  const giaBaoUser = users['giabao.hv@lmsplus.edu.vn'];
  const ngocHanUser = users['ngochan.hv@lmsplus.edu.vn'];
  const anhKhoaUser = users['anhkhoa.hv@lmsplus.edu.vn'];

  // 3. Đăng ký 2 mô hình DKT nghiên cứu/shadow minh họa Commercial License Gate
  const dktSynth = expectStatus(
    await api('POST', '/learning-intelligence/models', ADMIN, {
      provider_code: 'DKT',
      model_code: 'DKT_TOEIC_SYNTH_DEMO',
      version_label: '1.0-demo',
      name: 'DKT TOEIC Synthetic Research v1.0',
      description: 'Mô hình DKT PyTorch LSTM huấn luyện trên dữ liệu tổng hợp (Research / Shadow mode).',
      profile_id: 'mpr_toeic_lr',
      compatible_profile_version_ids: ['mpv_toeic_lr_v1'],
      supported_kc_stable_keys: [
        'ENG.GRAM.WORD_CLASS',
        'ENG.GRAM.SENTENCE_STRUCT',
        'ENG.GRAM.VERB_TENSE',
        'ENG.GRAM.SV_AGREEMENT',
        'ENG.VOCAB.CONTEXT',
        'ENG.VOCAB.COLLOCATION',
        'ENG.VOCAB.WORD_FORM',
        'ENG.LIST.KEYWORD',
        'ENG.LIST.DIRECT_RESPONSE',
        'ENG.LIST.DETAIL',
        'ENG.READ.MAIN_IDEA',
        'ENG.READ.INFERENCE',
      ],
      supported_evidence_types: ['BINARY'],
      output_metric_type: 'PREDICTED_CORRECTNESS',
      approval_status: 'RESEARCH',
      license_scope: 'INTERNAL_PROPRIETARY',
      allow_production: false,
      artifact_uri: 'dkt://dkt_toeic_lr_synth_v1',
      parameters: { artifact_id: 'dkt_toeic_lr_synth_v1' },
      evaluation_summary: { dataset: 'SYNTHETIC_DEMO', auc: 0.781, rmse: 0.412, note: 'Shadow/Research benchmark only' },
    }),
    201,
    'create DKT_TOEIC_SYNTH_DEMO'
  );

  const dktEdnet = expectStatus(
    await api('POST', '/learning-intelligence/models', ADMIN, {
      provider_code: 'DKT',
      model_code: 'DKT_EDNET_PART_DEMO',
      version_label: '1.0-ednet',
      name: 'DKT EdNet Part-Level Benchmark (Phi thương mại)',
      description: 'Mô hình tham chiếu mức Part trên tập dữ liệu học thuật EdNet KT1 (chặn Production bởi License Gate).',
      profile_id: 'mpr_toeic_lr',
      compatible_profile_version_ids: ['mpv_toeic_lr_v1'],
      supported_kc_stable_keys: ['ENG.LIST.KEYWORD', 'ENG.LIST.DIRECT_RESPONSE', 'ENG.READ.MAIN_IDEA', 'ENG.READ.INFERENCE'],
      supported_evidence_types: ['BINARY'],
      output_metric_type: 'PREDICTED_CORRECTNESS',
      approval_status: 'RESEARCH',
      license_scope: 'RESEARCH_NON_COMMERCIAL',
      allow_production: false,
      artifact_uri: 'dkt://dkt_ednet_part_research_v1',
      parameters: { artifact_id: 'dkt_ednet_part_research_v1' },
      evaluation_summary: { dataset: 'EDNET_KT1_SUBSET', auc: 0.742, rmse: 0.435, license_warning: 'Non-commercial dataset — blocked in production' },
    }),
    201,
    'create DKT_EDNET_PART_DEMO'
  );

  // 4. Tạo môn học TOEIC550 trong TT-NNSO với Trần Bảo Ngọc + Đồng GV Lê Thu Hà
  const course = expectStatus(
    await api('POST', '/courses', ADMIN, {
      code: COURSE_CODE,
      title: 'Luyện thi TOEIC Listening & Reading 550+',
      department_id: 'dept_skill',
      instructor_id: gvNgocUser.id,
      author_instructor_ids: [gvNgocUser.id, thuHaUser.id],
      subject: 'ENGLISH',
      description:
        'Khóa luyện thi TOEIC L&R mục tiêu 550+ tích hợp đầy đủ phân hệ Learning Intelligence: theo dõi thành thạo 12 chủ điểm kiến thức, phân tích Part 1–7, chẩn đoán đầu vào và luyện tập thích ứng.',
      objectives: 'Củng cố Ngữ pháp – Từ vựng trọng tâm Part 5–6, luyện phản xạ Nghe Part 1–4 và kỹ năng Đọc hiểu suy luận Part 7.',
      target_audience: 'Học viên nền tảng 350–450 hướng tới chuẩn đầu ra 550+ TOEIC L&R',
      prerequisites: 'Đã hoàn thành tiếng Anh nền tảng A2 hoặc tương đương',
    }),
    201,
    'create TOEIC550'
  );

  // Tải danh mục KC tiếng Anh
  const tax = expectStatus(await api('GET', '/learning-intelligence/taxonomies/ktx_eng_v1', ADMIN), 200, 'load ktx_eng_v1');
  const kcByKey = Object.fromEntries((tax.components || []).map((k) => [k.stable_key, k]));
  const DEMO_KC_KEYS = [
    'ENG.GRAM.WORD_CLASS',
    'ENG.GRAM.SENTENCE_STRUCT',
    'ENG.GRAM.VERB_TENSE',
    'ENG.GRAM.SV_AGREEMENT',
    'ENG.VOCAB.CONTEXT',
    'ENG.VOCAB.COLLOCATION',
    'ENG.VOCAB.WORD_FORM',
    'ENG.LIST.KEYWORD',
    'ENG.LIST.DIRECT_RESPONSE',
    'ENG.LIST.DETAIL',
    'ENG.READ.MAIN_IDEA',
    'ENG.READ.INFERENCE',
  ];
  for (const key of DEMO_KC_KEYS) {
    assert.ok(kcByKey[key]?.id, `KC ${key} must exist in ktx_eng_v1`);
  }

  // 5. Tạo 4 Chuẩn đầu ra (CĐR01–CĐR04) + PREREQUISITE & SUPPORTS_OUTCOME
  const cdr1 = expectStatus(
    await api('POST', `/courses/${course.id}/outcomes`, GV_NGOC, {
      name: 'Vận dụng chính xác từ loại, thì động từ và cấu trúc câu Part 5',
      description: 'Nhận diện và điền đúng từ loại, hòa hợp chủ vị và thì động từ trong câu đơn/câu ghép TOEIC Part 5.',
      eval_method: 'SCORE',
      pass_threshold_pct: 70,
      is_required: true,
    }),
    201,
    'CDR01'
  );
  const cdr2 = expectStatus(
    await api('POST', `/courses/${course.id}/outcomes`, GV_NGOC, {
      name: 'Sử dụng từ vựng học thuật, collocation và cấu tạo từ theo ngữ cảnh',
      description: 'Hiểu nghĩa từ vựng công sở và kết hợp từ tự nhiên trong Part 5–6.',
      eval_method: 'SCORE',
      pass_threshold_pct: 70,
      is_required: true,
    }),
    201,
    'CDR02'
  );
  const cdr3 = expectStatus(
    await api('POST', `/courses/${course.id}/outcomes`, GV_NGOC, {
      name: 'Nghe hiểu từ khóa, hỏi đáp ngắn và hội thoại/bài nói Part 1–4',
      description: 'Nắm bắt ý chính, phản hồi gián tiếp và thông tin chi tiết trong hội thoại/thông báo ngắn.',
      eval_method: 'SCORE',
      pass_threshold_pct: 70,
      is_required: true,
    }),
    201,
    'CDR03'
  );
  const cdr4 = expectStatus(
    await api('POST', `/courses/${course.id}/outcomes`, GV_NGOC, {
      name: 'Đọc lướt, tìm ý chính và suy luận đoạn văn đôi Part 6–7',
      description: 'Phân tích email, thông báo nội bộ và tổng hợp suy luận hợp lý từ ngữ cảnh.',
      eval_method: 'SCORE',
      pass_threshold_pct: 65,
      is_required: true,
    }),
    201,
    'CDR04'
  );

  // Chèn đồ thị quan hệ PREREQUISITE & SUPPORTS_OUTCOME (ID cố định krel_demo_t550_* để luôn sạch khi chạy lại)
  const relSpecs = [
    ['krel_demo_t550_p1', 'ENG.GRAM.WORD_CLASS', 'PREREQUISITE', 'ENG.GRAM.SENTENCE_STRUCT', null, 1.0],
    ['krel_demo_t550_p2', 'ENG.GRAM.WORD_CLASS', 'PREREQUISITE', 'ENG.VOCAB.WORD_FORM', null, 1.0],
    ['krel_demo_t550_p3', 'ENG.LIST.KEYWORD', 'PREREQUISITE', 'ENG.LIST.DETAIL', null, 1.0],
    ['krel_demo_t550_p4', 'ENG.READ.MAIN_IDEA', 'PREREQUISITE', 'ENG.READ.INFERENCE', null, 1.0],
    ['krel_demo_t550_o1', 'ENG.GRAM.WORD_CLASS', 'SUPPORTS_OUTCOME', null, cdr1.id, 1.0],
    ['krel_demo_t550_o2', 'ENG.GRAM.VERB_TENSE', 'SUPPORTS_OUTCOME', null, cdr1.id, 1.0],
    ['krel_demo_t550_o3', 'ENG.VOCAB.COLLOCATION', 'SUPPORTS_OUTCOME', null, cdr2.id, 1.0],
    ['krel_demo_t550_o4', 'ENG.LIST.DETAIL', 'SUPPORTS_OUTCOME', null, cdr3.id, 1.0],
    ['krel_demo_t550_o5', 'ENG.READ.INFERENCE', 'SUPPORTS_OUTCOME', null, cdr4.id, 1.0],
  ];
  for (const [id, fromKey, type, toKey, outcomeId, weight] of relSpecs) {
    await db
      .prepare(
        `INSERT INTO knowledge_relations (id, taxonomy_id, from_kc_id, relation_type, to_kc_id, target_outcome_id, weight, metadata_json, created_at)
         VALUES (?, 'ktx_eng_v1', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, kcByKey[fromKey].id, type, toKey ? kcByKey[toKey].id : null, outcomeId, weight, '{}', now);
  }

  // 6. Cấu trúc Topic -> Chapters -> 6 Lessons (cập nhật content + Video Markers + Quiz Blocks sau khi tạo Bank Questions)
  const topic1 = expectStatus(await api('POST', `/courses/${course.id}/topics`, GV_NGOC, { title: 'Nền tảng TOEIC Listening & Reading 550+' }), 201, 'topic1');
  const ch1 = expectStatus(await api('POST', `/courses/${course.id}/chapters`, GV_NGOC, { topic_id: topic1.id, title: 'Phần 1: Ngữ pháp & Từ vựng trọng tâm (Part 5–6)' }), 201, 'ch1');
  const ch2 = expectStatus(await api('POST', `/courses/${course.id}/chapters`, GV_NGOC, { topic_id: topic1.id, title: 'Phần 2: Kỹ năng Nghe phản xạ (Part 1–4)' }), 201, 'ch2');
  const ch3 = expectStatus(await api('POST', `/courses/${course.id}/chapters`, GV_NGOC, { topic_id: topic1.id, title: 'Phần 3: Chiến lược Đọc hiểu & Suy luận (Part 6–7)' }), 201, 'ch3');

  const les1 = expectStatus(await api('POST', `/chapters/${ch1.id}/lessons`, GV_NGOC, { title: 'Bài 1: Từ loại & Cấu tạo từ (Part 5)', duration_minutes: 30, completion_rule: 'VIDEO_AND_QUIZ', min_video_watch_pct: 50 }), 201, 'les1');
  const les2 = expectStatus(await api('POST', `/chapters/${ch1.id}/lessons`, GV_NGOC, { title: 'Bài 2: Thì động từ, Hòa hợp chủ vị & Cấu trúc câu', duration_minutes: 35 }), 201, 'les2');
  const les3 = expectStatus(await api('POST', `/chapters/${ch1.id}/lessons`, GV_NGOC, { title: 'Bài 3: Từ vựng theo ngữ cảnh & Collocation công sở', duration_minutes: 30 }), 201, 'les3');
  const les4 = expectStatus(await api('POST', `/chapters/${ch2.id}/lessons`, GV_NGOC, { title: 'Bài 4: Nghe tranh Part 1 & Hỏi-Đáp trực tiếp Part 2', duration_minutes: 35, completion_rule: 'VIDEO_AND_QUIZ', min_video_watch_pct: 50 }), 201, 'les4');
  const les5 = expectStatus(await api('POST', `/chapters/${ch2.id}/lessons`, GV_NGOC, { title: 'Bài 5: Hội thoại Part 3 & Bài nói Part 4 — Bắt từ khóa & Chi tiết', duration_minutes: 40 }), 201, 'les5');
  const les6 = expectStatus(await api('POST', `/chapters/${ch3.id}/lessons`, GV_NGOC, { title: 'Bài 6: Đọc hiểu ý chính & Suy luận đoạn văn đôi Part 7', duration_minutes: 45 }), 201, 'les6');

  // Bật Learning Intelligence ở cấp COURSE trước khi ánh xạ câu hỏi và bài học
  expectStatus(
    await api('PUT', '/learning-intelligence/config/bindings', ADMIN, {
      scope_type: 'COURSE',
      scope_id: course.id,
      inheritance_mode: 'CUSTOM',
      li_enabled: true,
      profile_id: 'mpr_toeic_lr',
      kc_scope_ids: DEMO_KC_KEYS,
      evidence_sources: ['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT', 'DIAGNOSTIC', 'ADAPTIVE_PRACTICE'],
      placement_enabled: true,
      recommendation_enabled: true,
      student_visibility_enabled: true,
    }),
    200,
    'enable LI at COURSE TOEIC550'
  );

  // Ánh xạ KC cho cả 6 bài học để Recommendation Engine gợi ý trực tiếp bài học phù hợp
  const lessonMappings = [
    [les1.id, 'ENG.GRAM.WORD_CLASS', ['ENG.VOCAB.WORD_FORM'], 'PART_5'],
    [les2.id, 'ENG.GRAM.VERB_TENSE', ['ENG.GRAM.SENTENCE_STRUCT', 'ENG.GRAM.SV_AGREEMENT'], 'PART_5'],
    [les3.id, 'ENG.VOCAB.COLLOCATION', ['ENG.VOCAB.CONTEXT'], 'PART_6'],
    [les4.id, 'ENG.LIST.DIRECT_RESPONSE', ['ENG.LIST.KEYWORD'], 'PART_2'],
    [les5.id, 'ENG.LIST.DETAIL', ['ENG.LIST.KEYWORD'], 'PART_3'],
    [les6.id, 'ENG.READ.INFERENCE', ['ENG.READ.MAIN_IDEA'], 'PART_7'],
  ];
  for (const [lessonId, primaryKey, relKeys, part] of lessonMappings) {
    expectStatus(
      await api('PUT', `/lessons/${lessonId}/knowledge-mapping`, GV_NGOC, {
        profile_version_id: 'mpv_toeic_lr_v1',
        primary_kc_id: kcByKey[primaryKey].id,
        related_kc_ids: relKeys.map((k) => kcByKey[k].id),
        dimensions: { exam_part: part },
      }),
      200,
      `map lesson ${lessonId}`
    );
  }

  // 7. Tạo Ngân hàng câu hỏi đa dạng (28 câu hỏi: đủ 8 loại câu hỏi, Part 1–7, đã map + chưa map + EXAM_BANK + DRAFT)
  const createdQuestions = [];
  async function createQuestion(spec) {
    const {
      lessonId = les1.id,
      bankScope = 'TEACHING_BANK',
      workflowStatus = 'OFFICIAL',
      difficulty = 'MEDIUM',
      bloomLevel = 'APPLY',
      questionType = 'SINGLE_CHOICE',
      prompt,
      explanation = 'Đáp án chuẩn theo ngữ cảnh TOEIC L&R.',
      options,
      answer_key,
      matching_data,
      child_questions,
      points,
      kcKey = null,
      relatedKcKeys = [],
      examPart = 'PART_5',
      childKcs = null,
    } = spec;

    const payload = {
      course_id: course.id,
      lesson_id: bankScope === 'EXAM_BANK' ? undefined : lessonId,
      is_independent: bankScope === 'EXAM_BANK',
      bank_scope: bankScope,
      difficulty,
      bloom_level: bloomLevel,
      question_type: questionType,
      prompt,
      explanation,
      points: points ?? (questionType === 'QUESTION_GROUP' ? child_questions.length : 1),
      ...(options ? { options } : {}),
      ...(answer_key ? { answer_key } : {}),
      ...(matching_data ? { matching_data } : {}),
      ...(child_questions ? { child_questions } : {}),
    };

    const row = expectStatus(await api('POST', '/banks/questions', GV_NGOC, payload), 201, `createQ ${prompt.slice(0, 32)}`);
    if (workflowStatus && workflowStatus !== 'DRAFT') {
      await db.prepare('UPDATE question_bank_items SET workflow_status = ? WHERE id = ?').run(workflowStatus, row.id);
      await db
        .prepare("UPDATE resource_assets SET workflow_status = ? WHERE legacy_table = 'question_bank_items' AND legacy_id = ?")
        .run(workflowStatus, row.id);
    }
    if (kcKey) {
      expectStatus(
        await api('PUT', `/banks/questions/${row.id}/knowledge-mapping`, GV_NGOC, {
          profile_version_id: 'mpv_toeic_lr_v1',
          primary_kc_id: kcByKey[kcKey].id,
          related_kc_ids: relatedKcKeys.map((k) => kcByKey[k].id),
          dimensions: examPart ? { exam_part: examPart } : {},
          ...(childKcs ? { children: childKcs } : {}),
        }),
        200,
        `mapQ ${row.id}`
      );
    }
    const wrapped = { ...row, _meta: spec };
    createdQuestions.push(wrapped);
    return wrapped;
  }

  // --- Nhóm Ngữ pháp (Part 5): 7 câu TEACHING_BANK ---
  const qGramWC1 = await createQuestion({
    lessonId: les1.id,
    difficulty: 'EASY',
    bloomLevel: 'REMEMBER',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 5] Ms. Lin ____ reviewed the quarterly budget before submitting it to the board.',
    explanation: 'Cần trạng từ "thoroughly" để bổ nghĩa cho động từ "reviewed".',
    options: [
      { id: 'a', text: 'thorough', is_correct: false },
      { id: 'b', text: 'thoroughly', is_correct: true },
      { id: 'c', text: 'thoroughness', is_correct: false },
      { id: 'd', text: 'more thorough', is_correct: false },
    ],
    kcKey: 'ENG.GRAM.WORD_CLASS',
    relatedKcKeys: ['ENG.VOCAB.WORD_FORM'],
    examPart: 'PART_5',
  });

  const qGramWC2 = await createQuestion({
    lessonId: les1.id,
    difficulty: 'MEDIUM',
    bloomLevel: 'APPLY',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 5] All safety ____ must be worn while operating machinery in Assembly Hall B.',
    explanation: 'Sau tính từ "safety" cần danh từ số ít/không đếm được "equipment".',
    options: [
      { id: 'a', text: 'equip', is_correct: false },
      { id: 'b', text: 'equipped', is_correct: false },
      { id: 'c', text: 'equipment', is_correct: true },
      { id: 'd', text: 'equipping', is_correct: false },
    ],
    kcKey: 'ENG.GRAM.WORD_CLASS',
    examPart: 'PART_5',
  });

  const qGramStruct1 = await createQuestion({
    lessonId: les2.id,
    difficulty: 'MEDIUM',
    questionType: 'ORDERING',
    prompt: '[Part 5 · Sắp xếp câu] Sắp xếp các cụm từ sau thành câu thông báo hoàn chỉnh: {The marketing team submitted the campaign proposal yesterday}',
    explanation: 'Cấu trúc S + V + O + trạng ngữ thời gian.',
    answer_key: {
      ordering_items: ['The marketing team', 'submitted', 'the campaign proposal', 'yesterday'],
      correct_sentence: 'The marketing team submitted the campaign proposal yesterday',
    },
    kcKey: 'ENG.GRAM.SENTENCE_STRUCT',
    examPart: 'PART_5',
  });

  const qGramStruct2 = await createQuestion({
    lessonId: les2.id,
    difficulty: 'HARD',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 5] ____ the heavy rain delayed outbound flights, the conference began right on schedule.',
    explanation: 'Cần liên từ chỉ sự nhượng bộ đứng trước mệnh đề: "Although".',
    options: [
      { id: 'a', text: 'Despite', is_correct: false },
      { id: 'b', text: 'Although', is_correct: true },
      { id: 'c', text: 'Because of', is_correct: false },
      { id: 'd', text: 'Unless', is_correct: false },
    ],
    kcKey: 'ENG.GRAM.SENTENCE_STRUCT',
    examPart: 'PART_5',
  });

  const qGramTense1 = await createQuestion({
    lessonId: les2.id,
    difficulty: 'EASY',
    questionType: 'FILL_BLANK',
    prompt: '[Part 5 · Điền khuyết] Since joining Orion Logistics in 2021, Mr. Sato [has managed] three regional warehouses.',
    explanation: 'Dấu hiệu "Since + mốc thời gian" dùng thì hiện tại hoàn thành.',
    answer_key: { blanks: [{ index: 1, acceptable_answers: ['has managed'] }] },
    kcKey: 'ENG.GRAM.VERB_TENSE',
    examPart: 'PART_5',
  });

  const qGramTense2 = await createQuestion({
    lessonId: les2.id,
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 5] By the time the auditors arrive tomorrow morning, the accounting staff ____ the ledger.',
    explanation: 'Cấu trúc "By the time + Hiện tại đơn, Tương lai hoàn thành".',
    options: [
      { id: 'a', text: 'will have finalized', is_correct: true },
      { id: 'b', text: 'finalized', is_correct: false },
      { id: 'c', text: 'is finalizing', is_correct: false },
      { id: 'd', text: 'has been finalized', is_correct: false },
    ],
    kcKey: 'ENG.GRAM.VERB_TENSE',
    examPart: 'PART_5',
  });

  const qGramSV = await createQuestion({
    lessonId: les2.id,
    difficulty: 'MEDIUM',
    questionType: 'MULTIPLE_CHOICE',
    prompt: '[Part 5 · Nhiều lựa chọn] Chọn TẤT CẢ động từ chia đúng cho chủ ngữ: "The number of applicants ____"',
    explanation: '"The number of + N số nhiều" đi với động từ chia số ít.',
    options: [
      { id: 'a', text: 'has increased sharply', is_correct: true },
      { id: 'b', text: 'exceeds our target', is_correct: true },
      { id: 'c', text: 'have increased sharply', is_correct: false },
      { id: 'd', text: 'were higher than expected', is_correct: false },
    ],
    kcKey: 'ENG.GRAM.SV_AGREEMENT',
    examPart: 'PART_5',
  });

  // --- Nhóm Từ vựng (Part 5 & 6): 6 câu TEACHING_BANK ---
  const qVocabContext1 = await createQuestion({
    lessonId: les3.id,
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 5] Due to rising shipping costs, our supplier will ____ its wholesale pricing next month.',
    explanation: '"revise pricing" = điều chỉnh bảng giá phù hợp ngữ cảnh kinh doanh.',
    options: [
      { id: 'a', text: 'revise', is_correct: true },
      { id: 'b', text: 'attend', is_correct: false },
      { id: 'c', text: 'reside', is_correct: false },
      { id: 'd', text: 'complain', is_correct: false },
    ],
    kcKey: 'ENG.VOCAB.CONTEXT',
    examPart: 'PART_5',
  });

  const qVocabContext2 = await createQuestion({
    lessonId: les3.id,
    difficulty: 'HARD',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 6] Guests wishing to extend their hotel stay should notify the front desk ____ noon on checkout day.',
    explanation: '"prior to + mốc thời gian" = trước mốc thời gian nào đó.',
    options: [
      { id: 'a', text: 'prior to', is_correct: true },
      { id: 'b', text: 'instead of', is_correct: false },
      { id: 'c', text: 'in spite', is_correct: false },
      { id: 'd', text: 'except that', is_correct: false },
    ],
    kcKey: 'ENG.VOCAB.CONTEXT',
    examPart: 'PART_6',
  });

  const qVocabColloc1 = await createQuestion({
    lessonId: les3.id,
    difficulty: 'MEDIUM',
    questionType: 'MATCHING',
    prompt: '[Part 5–6 · Ghép đôi Collocation] Ghép động từ công sở với danh từ kết hợp tự nhiên tương ứng:',
    explanation: 'conduct a survey, meet a deadline, make a reservation.',
    matching_data: {
      left_items: [
        { id: 'L1', text: 'conduct' },
        { id: 'L2', text: 'meet' },
        { id: 'L3', text: 'make' },
      ],
      right_items: [
        { id: 'R1', text: 'a customer survey' },
        { id: 'R2', text: 'a tight deadline' },
        { id: 'R3', text: 'a hotel reservation' },
      ],
      correct_pairs: [
        { left_id: 'L1', right_id: 'R1' },
        { left_id: 'L2', right_id: 'R2' },
        { left_id: 'L3', right_id: 'R3' },
      ],
    },
    kcKey: 'ENG.VOCAB.COLLOCATION',
    examPart: 'PART_5',
  });

  const qVocabColloc2 = await createQuestion({
    lessonId: les3.id,
    difficulty: 'HARD',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 6] Our branch manager thanked everyone for their commitment to ____ high quality standards.',
    explanation: 'Cụm từ cố định: "maintain quality standards".',
    options: [
      { id: 'a', text: 'maintaining', is_correct: true },
      { id: 'b', text: 'winning', is_correct: false },
      { id: 'c', text: 'spending', is_correct: false },
      { id: 'd', text: 'staying', is_correct: false },
    ],
    kcKey: 'ENG.VOCAB.COLLOCATION',
    examPart: 'PART_6',
  });

  const qVocabForm1 = await createQuestion({
    lessonId: les1.id,
    difficulty: 'EASY',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 5] Customer ____ ratings rose by 18% after the live-chat support desk launched.',
    explanation: 'Cụm danh từ ghép "Customer satisfaction ratings".',
    options: [
      { id: 'a', text: 'satisfy', is_correct: false },
      { id: 'b', text: 'satisfactory', is_correct: false },
      { id: 'c', text: 'satisfaction', is_correct: true },
      { id: 'd', text: 'satisfied', is_correct: false },
    ],
    kcKey: 'ENG.VOCAB.WORD_FORM',
    relatedKcKeys: ['ENG.GRAM.WORD_CLASS'],
    examPart: 'PART_5',
  });

  const qVocabForm2 = await createQuestion({
    lessonId: les1.id,
    difficulty: 'MEDIUM',
    questionType: 'TRUE_FALSE',
    prompt: '[Kiểm tra nhanh] Trong cụm "an experienced financial advisor", từ "financial" đóng vai trò tính từ bổ nghĩa cho danh từ "advisor".',
    explanation: 'Đuôi -al trong "financial" là tính từ bổ nghĩa trực tiếp cho "advisor".',
    answer_key: { boolean_answer: true },
    kcKey: 'ENG.VOCAB.WORD_FORM',
    examPart: 'PART_5',
  });

  // --- Nhóm Listening (Part 1–4): 5 câu TEACHING_BANK (bao gồm QUESTION_GROUP) ---
  const qListKeyword1 = await createQuestion({
    lessonId: les4.id,
    difficulty: 'EASY',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 1 · Photographs · Transcript luyện] Mô tả bức ảnh văn phòng: hai kỹ sư đang đứng cạnh máy in 3D và trao đổi bản vẽ kỹ thuật.',
    explanation: 'Chú ý động từ hành động đang tiếp diễn và danh từ trọng tâm: "examining a blueprint beside the printer".',
    options: [
      { id: 'a', text: 'They are examining a document next to some equipment.', is_correct: true },
      { id: 'b', text: 'They are packing boxes into a delivery truck.', is_correct: false },
      { id: 'c', text: 'They are seated alone in an empty cafeteria.', is_correct: false },
      { id: 'd', text: 'They are sweeping the outdoor parking area.', is_correct: false },
    ],
    kcKey: 'ENG.LIST.KEYWORD',
    examPart: 'PART_1',
  });

  const qListKeyword2 = await createQuestion({
    lessonId: les4.id,
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 4 · Talk · Transcript] "Attention passengers on Flight VN214 to Da Nang: boarding has moved from Gate 12 to Gate 18 due to maintenance." Câu nào đúng?',
    explanation: 'Từ khóa "moved from Gate 12 to Gate 18".',
    options: [
      { id: 'a', text: 'Cửa khởi hành được đổi sang Gate 18.', is_correct: true },
      { id: 'b', text: 'Chuyến bay bị hủy hoàn toàn.', is_correct: false },
      { id: 'c', text: 'Chuyến bay khởi hành sớm hơn 2 tiếng.', is_correct: false },
    ],
    kcKey: 'ENG.LIST.KEYWORD',
    examPart: 'PART_4',
  });

  const qListDirect1 = await createQuestion({
    lessonId: les4.id,
    difficulty: 'EASY',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 2 · Question–Response] Nghe câu hỏi: "When is the quarterly inventory check scheduled?" Chọn phản hồi tự nhiên nhất:',
    explanation: 'Câu hỏi "When" cần câu trả lời chứa mốc thời gian cụ thể.',
    options: [
      { id: 'a', text: 'Next Wednesday afternoon, right after lunch.', is_correct: true },
      { id: 'b', text: 'Yes, the warehouse is on the second floor.', is_correct: false },
      { id: 'c', text: 'Because we ordered extra supplies.', is_correct: false },
    ],
    kcKey: 'ENG.LIST.DIRECT_RESPONSE',
    examPart: 'PART_2',
  });

  const qListDirect2 = await createQuestion({
    lessonId: les4.id,
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 2 · Question–Response] Nghe câu hỏi: "Could you forward me the updated client contract before 4 p.m.?"',
    explanation: 'Phản hồi gián tiếp lịch sự xác nhận hành động sẽ thực hiện ngay.',
    options: [
      { id: 'a', text: 'Sure, I will send it right after this call.', is_correct: true },
      { id: 'b', text: 'At the downtown convention center.', is_correct: false },
      { id: 'c', text: 'About forty-five pages long.', is_correct: false },
    ],
    kcKey: 'ENG.LIST.DIRECT_RESPONSE',
    examPart: 'PART_2',
  });

  const qListPart3Group = await createQuestion({
    lessonId: les5.id,
    difficulty: 'MEDIUM',
    questionType: 'QUESTION_GROUP',
    prompt:
      '[Part 3 · Hội thoại mẫu]\nNam: "Hi Mai, did the audio supplier confirm delivery for Friday\'s workshop?"\nNữ: "Not yet — their truck broke down near Hai Phong, so we may need to rent backup speakers from SoundPro downtown."\nNam: "Okay, let\'s reserve SoundPro before 3 p.m. so we stay on schedule."',
    explanation: 'Tách từng câu con cho Kỹ năng bắt từ khóa và Hiểu thông tin chi tiết.',
    child_questions: [
      {
        id: 't550_p3_c1',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Hai người đang chuẩn bị cho sự kiện nào?',
        points: 1,
        options: [
          { id: 'o1', text: 'Một buổi hội thảo vào thứ Sáu', is_correct: true },
          { id: 'o2', text: 'Lễ khai trương nhà máy mới', is_correct: false },
        ],
      },
      {
        id: 't550_p3_c2',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Vì sao họ cân nhắc thuê thiết bị từ SoundPro?',
        points: 1,
        options: [
          { id: 'o1', text: 'Xe giao hàng của nhà cung cấp cũ gặp sự cố', is_correct: true },
          { id: 'o2', text: 'Hội trường muốn đổi sang hệ thống ánh sáng mới', is_correct: false },
        ],
      },
    ],
    kcKey: 'ENG.LIST.DETAIL',
    examPart: 'PART_3',
    childKcs: [
      { child_question_id: 't550_p3_c1', primary_kc_id: kcByKey['ENG.LIST.KEYWORD'].id, dimensions: { exam_part: 'PART_3' } },
      { child_question_id: 't550_p3_c2', primary_kc_id: kcByKey['ENG.LIST.DETAIL'].id, dimensions: { exam_part: 'PART_3' } },
    ],
  });

  // --- Nhóm Reading (Part 6–7): 4 câu TEACHING_BANK (bao gồm QUESTION_GROUP + 1 SHORT_ANSWER) ---
  const qReadMain1 = await createQuestion({
    lessonId: les6.id,
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 7 · Notice] "Effective October 1, employee shuttle buses will depart from East Gate every 20 minutes during peak hours instead of 30 minutes." Mục đích chính của thông báo là gì?',
    explanation: 'Thông báo thay đổi tần suất xe đưa đón nhân viên.',
    options: [
      { id: 'a', text: 'Thông báo điều chỉnh lịch chạy xe đưa đón nhân viên', is_correct: true },
      { id: 'b', text: 'Tạm dừng tuyến xe buýt phía Đông', is_correct: false },
      { id: 'c', text: 'Yêu cầu nhân viên đăng ký thẻ gửi xe máy', is_correct: false },
    ],
    kcKey: 'ENG.READ.MAIN_IDEA',
    examPart: 'PART_7',
  });

  const qReadPart7Group = await createQuestion({
    lessonId: les6.id,
    difficulty: 'HARD',
    questionType: 'QUESTION_GROUP',
    prompt:
      '[Part 7 · Email nội bộ]\n"From: Operations Director\nTo: All Branch Supervisors\nDue to upcoming solar panel installation on Roof B, electrical power in Warehouse 2 will be offline on Saturday from 8:00 AM to 1:00 PM. Cold-storage shipments arriving that morning must be routed directly to Warehouse 1."',
    explanation: 'Câu con 1 kiểm tra ý chính (MAIN_IDEA), câu con 2 kiểm tra suy luận nghiệp vụ (INFERENCE).',
    child_questions: [
      {
        id: 't550_p7_c1',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Email được gửi nhằm mục đích chính nào?',
        points: 1,
        options: [
          { id: 'o1', text: 'Cảnh báo lịch cắt điện bảo trì và điều hướng hàng lạnh', is_correct: true },
          { id: 'o2', text: 'Thông báo tuyển thêm giám sát viên kho', is_correct: false },
        ],
      },
      {
        id: 't550_p7_c2',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Điều gì có thể suy luận về Kho 1 vào sáng thứ Bảy?',
        points: 1,
        options: [
          { id: 'o1', text: 'Kho 1 vẫn có điện bình thường để bảo quản hàng lạnh', is_correct: true },
          { id: 'o2', text: 'Kho 1 cũng bị ngắt điện cùng lúc với Kho 2', is_correct: false },
        ],
      },
      {
        id: 't550_p7_c3',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Từ 2:00 PM thứ Bảy, tình trạng Kho 2 dự kiến thế nào?',
        points: 1,
        options: [
          { id: 'o1', text: 'Hoạt động cấp điện trở lại bình thường', is_correct: true },
          { id: 'o2', text: 'Đóng cửa cả tuần sau đó', is_correct: false },
        ],
      },
    ],
    kcKey: 'ENG.READ.INFERENCE',
    examPart: 'PART_7',
    childKcs: [
      { child_question_id: 't550_p7_c1', primary_kc_id: kcByKey['ENG.READ.MAIN_IDEA'].id, dimensions: { exam_part: 'PART_7' } },
      { child_question_id: 't550_p7_c2', primary_kc_id: kcByKey['ENG.READ.INFERENCE'].id, dimensions: { exam_part: 'PART_7' } },
      { child_question_id: 't550_p7_c3', primary_kc_id: kcByKey['ENG.READ.INFERENCE'].id, dimensions: { exam_part: 'PART_7' } },
    ],
  });

  const qReadInference1 = await createQuestion({
    lessonId: les6.id,
    difficulty: 'VERY_HARD',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Part 7 · Suy luận] Một ứng viên viết email cảm ơn sau buổi phỏng vấn và nhắc lại kinh nghiệm tối ưu chi phí vận tải 15% ở công ty cũ. Nhà tuyển dụng có thể suy luận gì?',
    explanation: 'Ứng viên muốn nhấn mạnh năng lực thực tiễn đóng góp trực tiếp vào mục tiêu tiết kiệm chi phí của vị trí.',
    options: [
      { id: 'a', text: 'Ứng viên có thành tích định lượng rõ ràng trong lĩnh vực vận hành/logistics', is_correct: true },
      { id: 'b', text: 'Ứng viên đang xin rút hồ sơ ứng tuyển', is_correct: false },
      { id: 'c', text: 'Ứng viên chưa từng làm việc trong doanh nghiệp', is_correct: false },
    ],
    kcKey: 'ENG.READ.INFERENCE',
    examPart: 'PART_7',
  });

  // Câu tự luận SHORT_ANSWER (chấm tay bởi GV cho bài tập về nhà — loại trừ khỏi Adaptive Practice tự động)
  const qEssayManual = await createQuestion({
    lessonId: les6.id,
    difficulty: 'HARD',
    questionType: 'SHORT_ANSWER',
    prompt: '[Tự luận ngắn · Chấm tay] Viết 2–3 câu tiếng Anh tóm tắt lý do phải chuyển lô hàng lạnh sang Warehouse 1 và khung giờ khôi phục điện tại Warehouse 2.',
    explanation: 'Giảng viên chấm theo mức độ đầy đủ ý (Warehouse 1, 8:00 AM–1:00 PM) và ngữ pháp.',
    answer_key: {
      manual_review: true,
      sample_answer: 'Warehouse 2 will have a power outage on Saturday from 8 AM to 1 PM for solar installation, so cold-storage shipments must go to Warehouse 1.',
    },
    points: 4,
    kcKey: 'ENG.READ.MAIN_IDEA',
    examPart: 'PART_7',
  });

  // --- 2 câu OFFICIAL cố tình CHƯA ÁNH XẠ (UNMAPPED) để GV thấy tỷ lệ phủ chưa 100% & thực hành gán nhanh ---
  await createQuestion({
    lessonId: les3.id,
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Chưa gắn KC #1 · Part 5] All reimbursement claims must be accompanied by original receipts.',
    options: [
      { id: 'a', text: 'accompanied by', is_correct: true },
      { id: 'b', text: 'accompany with', is_correct: false },
    ],
    kcKey: null,
  });
  await createQuestion({
    lessonId: les5.id,
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Chưa gắn KC #2 · Part 4] The speaker advises attendees to pick up name badges at Desk B before entering Hall 1.',
    options: [
      { id: 'a', text: 'Nhận thẻ tên tại quầy B trước khi vào hội trường', is_correct: true },
      { id: 'b', text: 'Nộp lệ phí giữ xe tại cổng chính', is_correct: false },
    ],
    kcKey: null,
  });

  // --- 1 câu DRAFT (không lọt vào Adaptive Practice & không tính ngân hàng chính thức) ---
  await createQuestion({
    lessonId: les1.id,
    workflowStatus: 'DRAFT',
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Nháp giảng viên] Câu hỏi đang biên soạn chưa duyệt xuất bản.',
    options: [
      { id: 'a', text: 'Đáp án A', is_correct: true },
      { id: 'b', text: 'Đáp án B', is_correct: false },
    ],
    kcKey: 'ENG.GRAM.WORD_CLASS',
    examPart: 'PART_5',
  });

  // --- 4 câu EXAM_BANK OFFICIAL dành riêng cho Đề thi (kiểm chứng Anti-leak Adaptive Practice) ---
  const qExam1 = await createQuestion({
    bankScope: 'EXAM_BANK',
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Đề thi Part 5] Neither the branch director nor the regional managers ____ available for the Friday briefing.',
    options: [
      { id: 'a', text: 'were', is_correct: true },
      { id: 'b', text: 'was', is_correct: false },
      { id: 'c', text: 'has been', is_correct: false },
    ],
    kcKey: 'ENG.GRAM.SV_AGREEMENT',
    examPart: 'PART_5',
  });
  const qExam2 = await createQuestion({
    bankScope: 'EXAM_BANK',
    difficulty: 'HARD',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Đề thi Part 6] Please ensure that all travel itineraries are ____ to Ms. Choi prior to departure.',
    options: [
      { id: 'a', text: 'forwarded', is_correct: true },
      { id: 'b', text: 'attended', is_correct: false },
      { id: 'c', text: 'installed', is_correct: false },
    ],
    kcKey: 'ENG.VOCAB.CONTEXT',
    examPart: 'PART_6',
  });
  const qExam3 = await createQuestion({
    bankScope: 'EXAM_BANK',
    difficulty: 'MEDIUM',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Đề thi Part 2] Nghe: "Where should we store the extra brochures?" Chọn phản hồi đúng:',
    options: [
      { id: 'a', text: 'In the supply cabinet near reception.', is_correct: true },
      { id: 'b', text: 'About two hundred copies.', is_correct: false },
    ],
    kcKey: 'ENG.LIST.DIRECT_RESPONSE',
    examPart: 'PART_2',
  });
  const qExam4 = await createQuestion({
    bankScope: 'EXAM_BANK',
    difficulty: 'HARD',
    questionType: 'SINGLE_CHOICE',
    prompt: '[Đề thi Part 7] Nếu hợp đồng ghi "payment due within 15 business days of invoice date", khách hàng phải thanh toán khi nào?',
    options: [
      { id: 'a', text: 'Trong vòng 15 ngày làm việc kể từ ngày xuất hóa đơn', is_correct: true },
      { id: 'b', text: 'Ngay khi nhận hàng không cần hóa đơn', is_correct: false },
    ],
    kcKey: 'ENG.READ.INFERENCE',
    examPart: 'PART_7',
  });
  const qExamPart3Group = await createQuestion({
    bankScope: 'EXAM_BANK',
    difficulty: 'MEDIUM',
    questionType: 'QUESTION_GROUP',
    prompt:
      '[Đề thi Part 3 · Hội thoại] Nam: "Can we ship the spare printer cartridges to the Danang branch today?" Nữ: "Only via express courier before 2 PM; otherwise they will arrive Thursday."',
    explanation: 'Câu con 1 kiểm tra từ khóa, câu con 2 kiểm tra chi tiết điều kiện giao hàng.',
    child_questions: [
      {
        id: 'ex_p3_c1',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Hai người đang sắp xếp giao vật tư gì?',
        points: 1,
        options: [
          { id: 'o1', text: 'Hộp mực máy in dự phòng', is_correct: true },
          { id: 'o2', text: 'Màn hình máy tính mới', is_correct: false },
        ],
      },
      {
        id: 'ex_p3_c2',
        question_type: 'SINGLE_CHOICE',
        prompt: 'Điều kiện để hàng tới trong ngày là gì?',
        points: 1,
        options: [
          { id: 'o1', text: 'Gửi chuyển phát nhanh trước 2 giờ chiều', is_correct: true },
          { id: 'o2', text: 'Chờ đến thứ Năm tuần sau', is_correct: false },
        ],
      },
    ],
    kcKey: 'ENG.LIST.DETAIL',
    examPart: 'PART_3',
    childKcs: [
      { child_question_id: 'ex_p3_c1', primary_kc_id: kcByKey['ENG.LIST.KEYWORD'].id, dimensions: { exam_part: 'PART_3' } },
      { child_question_id: 'ex_p3_c2', primary_kc_id: kcByKey['ENG.LIST.DETAIL'].id, dimensions: { exam_part: 'PART_3' } },
    ],
  });

  // 8. Gắn nội dung bài học (Quiz Block + Video Marker) và Publish toàn bộ bài học + Chương + Phiên bản v1
  const lessonContentSpecs = [
    {
      les: les1,
      blocks: [
        { id: 'blk_t550_l1_txt', block_type: 'paragraph', content: { text: 'Bài 1 giúp bạn phân biệt nhanh 4 từ loại cốt lõi (Danh từ, Động từ, Tính từ, Trạng từ) qua hậu tố thường gặp trong TOEIC Part 5.' } },
        { id: 'blk_t550_l1_vid', block_type: 'video', content: { source_type: 'YOUTUBE', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration_seconds: 180, title: 'Video bài giảng: Chiến lược nhận diện Từ loại Part 5' } },
        {
          id: 'blk_t550_l1_quiz',
          block_type: 'quiz',
          content: {
            quiz_kind: 'QUICK_CHECK',
            title: 'Quiz nhanh: Từ loại & Cấu tạo từ',
            max_attempts: 3,
            show_answer_after_submit: true,
            questions: [
              { id: qGramWC1.id, question_id: qGramWC1.id, question_type: 'SINGLE_CHOICE', prompt: qGramWC1.prompt, options: qGramWC1.options, points: 1 },
              { id: qVocabForm1.id, question_id: qVocabForm1.id, question_type: 'SINGLE_CHOICE', prompt: qVocabForm1.prompt, options: qVocabForm1.options, points: 1 },
              { id: qVocabForm2.id, question_id: qVocabForm2.id, question_type: 'TRUE_FALSE', prompt: qVocabForm2.prompt, answer_key: qVocabForm2.answer_key, points: 1 },
            ],
          },
        },
      ],
      markers: [
        { id: 'mkr_t550_l1_1', block_id: 'blk_t550_l1_vid', timestamp_sec: 45, behavior: 'PAUSE_AND_ASK', max_attempts: 2, show_answer_after_submit: true, question_id: qGramWC2.id },
      ],
    },
    {
      les: les2,
      blocks: [
        { id: 'blk_t550_l2_txt', block_type: 'paragraph', content: { text: 'Ôn tập mốc thì (Since, By the time) và nguyên tắc hòa hợp chủ-vị với cụm danh từ dài trong Part 5.' } },
        {
          id: 'blk_t550_l2_quiz',
          block_type: 'quiz',
          content: {
            quiz_kind: 'POST_LESSON',
            title: 'Quiz cuối bài: Thì động từ & Cấu trúc câu',
            max_attempts: 3,
            show_answer_after_submit: true,
            questions: [
              { id: qGramTense1.id, question_id: qGramTense1.id, question_type: 'FILL_BLANK', prompt: qGramTense1.prompt, answer_key: qGramTense1.answer_key, points: 1 },
              { id: qGramTense2.id, question_id: qGramTense2.id, question_type: 'SINGLE_CHOICE', prompt: qGramTense2.prompt, options: qGramTense2.options, points: 1 },
              { id: qGramStruct2.id, question_id: qGramStruct2.id, question_type: 'SINGLE_CHOICE', prompt: qGramStruct2.prompt, options: qGramStruct2.options, points: 1 },
            ],
          },
        },
      ],
      markers: [],
    },
    {
      les: les3,
      blocks: [
        { id: 'blk_t550_l3_txt', block_type: 'paragraph', content: { text: 'Ghi nhớ cụm kết hợp từ (Collocation) phổ biến trong thư tín thương mại Part 5–6.' } },
        {
          id: 'blk_t550_l3_quiz',
          block_type: 'quiz',
          content: {
            quiz_kind: 'QUICK_CHECK',
            title: 'Quiz: Từ vựng theo ngữ cảnh & Collocation',
            max_attempts: 3,
            show_answer_after_submit: true,
            questions: [
              { id: qVocabContext1.id, question_id: qVocabContext1.id, question_type: 'SINGLE_CHOICE', prompt: qVocabContext1.prompt, options: qVocabContext1.options, points: 1 },
              { id: qVocabColloc2.id, question_id: qVocabColloc2.id, question_type: 'SINGLE_CHOICE', prompt: qVocabColloc2.prompt, options: qVocabColloc2.options, points: 1 },
            ],
          },
        },
      ],
      markers: [],
    },
    {
      les: les4,
      blocks: [
        { id: 'blk_t550_l4_txt', block_type: 'paragraph', content: { text: 'Kỹ thuật loại trừ bẫy đồng âm ở Part 1–2 và bắt từ khóa định hướng trong câu hỏi Who/When/Where.' } },
        { id: 'blk_t550_l4_vid', block_type: 'video', content: { source_type: 'YOUTUBE', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration_seconds: 160, title: 'Video minh họa: Phản xạ nhanh Part 1 & Part 2' } },
        {
          id: 'blk_t550_l4_quiz',
          block_type: 'quiz',
          content: {
            quiz_kind: 'QUICK_CHECK',
            title: 'Quiz phản xạ Nghe Part 1–2',
            max_attempts: 3,
            show_answer_after_submit: true,
            questions: [
              { id: qListKeyword1.id, question_id: qListKeyword1.id, question_type: 'SINGLE_CHOICE', prompt: qListKeyword1.prompt, options: qListKeyword1.options, points: 1 },
              { id: qListDirect2.id, question_id: qListDirect2.id, question_type: 'SINGLE_CHOICE', prompt: qListDirect2.prompt, options: qListDirect2.options, points: 1 },
            ],
          },
        },
      ],
      markers: [
        { id: 'mkr_t550_l4_1', block_id: 'blk_t550_l4_vid', timestamp_sec: 40, behavior: 'PAUSE_AND_ASK', max_attempts: 2, show_answer_after_submit: true, question_id: qListDirect1.id },
      ],
    },
    {
      les: les5,
      blocks: [
        { id: 'blk_t550_l5_txt', block_type: 'paragraph', content: { text: 'Luyện nghe hội thoại 2–3 người (Part 3) và thông báo đơn (Part 4): đọc trước câu hỏi và đối chiếu thông tin chi tiết.' } },
        {
          id: 'blk_t550_l5_quiz',
          block_type: 'quiz',
          content: {
            quiz_kind: 'POST_LESSON',
            title: 'Quiz: Hội thoại Part 3 & Thông báo Part 4',
            max_attempts: 3,
            show_answer_after_submit: true,
            questions: [
              { id: qListKeyword2.id, question_id: qListKeyword2.id, question_type: 'SINGLE_CHOICE', prompt: qListKeyword2.prompt, options: qListKeyword2.options, points: 1 },
              { id: qListPart3Group.id, question_id: qListPart3Group.id, question_type: 'QUESTION_GROUP', prompt: qListPart3Group.prompt, child_questions: qListPart3Group.child_questions, points: 2 },
            ],
          },
        },
      ],
      markers: [],
    },
    {
      les: les6,
      blocks: [
        { id: 'blk_t550_l6_txt', block_type: 'paragraph', content: { text: 'Phương pháp Skimming & Scanning cho Part 7: tách câu hỏi tìm ý chính khỏi câu hỏi suy luận hàm ý.' } },
        {
          id: 'blk_t550_l6_quiz',
          block_type: 'quiz',
          content: {
            quiz_kind: 'POST_LESSON',
            title: 'Quiz: Đọc hiểu & Suy luận Part 7',
            max_attempts: 3,
            show_answer_after_submit: true,
            questions: [
              { id: qReadMain1.id, question_id: qReadMain1.id, question_type: 'SINGLE_CHOICE', prompt: qReadMain1.prompt, options: qReadMain1.options, points: 1 },
              { id: qReadPart7Group.id, question_id: qReadPart7Group.id, question_type: 'QUESTION_GROUP', prompt: qReadPart7Group.prompt, child_questions: qReadPart7Group.child_questions, points: 3 },
            ],
          },
        },
      ],
      markers: [],
    },
  ];

  for (const spec of lessonContentSpecs) {
    expectStatus(
      await api('PUT', `/lessons/${spec.les.id}/content`, GV_NGOC, {
        base_revision: 1,
        blocks: spec.blocks,
      }),
      200,
      `content ${spec.les.id}`
    );
    if (spec.markers.length > 0) {
      expectStatus(
        await api('PUT', `/lessons/${spec.les.id}/video-markers`, GV_NGOC, {
          markers: spec.markers,
        }),
        200,
        `markers ${spec.les.id}`
      );
    }
    expectStatus(await api('POST', `/lessons/${spec.les.id}/publish`, GV_NGOC, {}), 200, `publish ${spec.les.id}`);
  }
  expectStatus(await api('PATCH', `/chapters/${ch1.id}`, GV_NGOC, { status: 'PUBLISHED' }), 200);
  expectStatus(await api('PATCH', `/chapters/${ch2.id}`, GV_NGOC, { status: 'PUBLISHED' }), 200);
  expectStatus(await api('PATCH', `/chapters/${ch3.id}`, GV_NGOC, { status: 'PUBLISHED' }), 200);
  expectStatus(
    await api('POST', `/courses/${course.id}/versions`, ADMIN, {
      version_label: 'v1',
      changelog_note: 'Phát hành phiên bản TOEIC550 chuẩn Learning Intelligence',
    }),
    201,
    'publish course version'
  );

  // 9. Tạo Khung chương trình CT-TOEIC550 -> Đợt K26-TOEIC550 -> Lớp K26-TOEIC550-TOEIC550
  const curriculum = expectStatus(
    await api('POST', '/curricula', ADMIN, {
      code: CURRICULUM_CODE,
      title: 'Khung chương trình TOEIC Chuẩn Đầu Ra 550+',
      department_id: 'dept_skill',
      description: 'Chương trình luyện thi TOEIC L&R tích hợp theo dõi thành thạo đa kỹ năng.',
    }),
    201,
    'create CT-TOEIC550'
  );
  expectStatus(
    await api('POST', `/curricula/${curriculum.id}/subjects`, ADMIN, {
      course_id: course.id,
      is_mandatory: true,
      planned_periods: 48,
    }),
    201
  );
  expectStatus(await api('POST', `/curricula/${curriculum.id}/lifecycle`, ADMIN, { action: 'SUBMIT_REVIEW' }), 200);
  expectStatus(await api('POST', `/curricula/${curriculum.id}/lifecycle`, ADMIN, { action: 'APPROVE_PUBLISH' }), 200);

  const cohort = expectStatus(
    await api('POST', '/cohorts', ADMIN, {
      code: COHORT_CODE,
      title: 'Khóa K26 — TOEIC 550+ Tăng tốc (Thí điểm Learning Intelligence)',
      curriculum_id: curriculum.id,
      department_id: 'dept_skill',
      start_date: '2026-12-01',
      end_date: '2027-02-28',
    }),
    201,
    'create K26-TOEIC550'
  );
  let clsList = cohort.classes || [];
  if (clsList.length === 0) {
    const gen = expectStatus(await api('POST', `/cohorts/${cohort.id}/generate-classes`, ADMIN, {}), 200);
    clsList = gen.classes || [];
  }
  const cls = clsList[0];
  assert.ok(cls?.id, 'Class K26-TOEIC550-TOEIC550 must be generated');

  expectStatus(await api('PATCH', `/classes/${cls.id}`, ADMIN, { status: 'ACTIVE' }), 200, 'activate class');

  // Phân công Cô Lê Thu Hà (CO_INSTRUCTOR) & Thầy Phạm Minh Quân (TEACHING_ASSISTANT) cho Quick-Login
  expectStatus(
    await api('POST', `/classes/${cls.id}/staff`, ADMIN, {
      user_id: thuHaUser.id,
      staff_role: 'CO_INSTRUCTOR',
      permissions: { can_manage_materials: true, can_take_attendance: true },
    }),
    201,
    'assign thuha CO_INSTRUCTOR'
  );
  expectStatus(
    await api('POST', `/classes/${cls.id}/staff`, ADMIN, {
      user_id: minhQuanUser.id,
      staff_role: 'TEACHING_ASSISTANT',
      permissions: { can_manage_materials: false, can_take_attendance: true },
    }),
    201,
    'assign minhquan TEACHING_ASSISTANT'
  );

  // Ghi danh 6 học viên vào lớp
  expectStatus(
    await api('POST', `/classes/${cls.id}/students`, ADMIN, {
      students: [
        minhAnhUser.id,
        thanhLamUser.id,
        yenNhiUser.id,
        giaBaoUser.id,
        ngocHanUser.id,
        anhKhoaUser.id,
      ],
    }),
    200,
    'enroll 6 students'
  );

  // Pin snapshot cấu hình LI cho lớp
  expectStatus(
    await api('POST', `/classes/${cls.id}/learning-intelligence/pin-snapshot`, ADMIN, {
      reason: 'Khởi tạo lớp TOEIC550 với hồ sơ mpr_toeic_lr v1.0',
    }),
    200,
    'pin LI snapshot'
  );

  // 10. Tạo Bộ đề & Đề kiểm tra giữa kỳ + 2 Bài tập (1 trắc nghiệm tự chấm, 1 có tự luận chấm tay)
  const paperSet = expectStatus(
    await api('POST', '/exam-bank/paper-sets', ADMIN, {
      course_id: course.id,
      code: 'EPS-TOEIC550-01',
      title: 'Bộ đề kiểm tra năng lực TOEIC giữa kỳ 01',
      questions: [
        { bank_question_id: qExam1.id },
        { bank_question_id: qExam2.id },
        { bank_question_id: qExam3.id },
        { bank_question_id: qExam4.id },
        { bank_question_id: qExamPart3Group.id },
      ],
    }),
    201,
    'create paperSet'
  );
  await db.prepare("UPDATE exam_paper_sets SET workflow_status = 'OFFICIAL' WHERE id = ?").run(paperSet.id);
  await db
    .prepare("UPDATE resource_assets SET workflow_status = 'OFFICIAL' WHERE legacy_table = 'exam_paper_sets' AND legacy_id = ?")
    .run(paperSet.id);

  const midtermExam = expectStatus(
    await api('POST', `/classes/${cls.id}/exams`, GV_THUHA, {
      title: 'Kiểm tra giữa kỳ — Đánh giá kỹ năng Part 2, 3, 5, 6, 7',
      scope_type: 'COURSE',
      paper_set_id: paperSet.id,
      duration_minutes: 30,
      max_attempts: 2,
      status: 'PUBLISHED',
    }),
    201,
    'create midterm exam'
  );

  const assignOpenIso = daysAgoIso(10, 8);
  const assignDueIso = daysAgoIso(-14, 23);

  const assignAuto = expectStatus(
    await api('POST', `/classes/${cls.id}/assignments`, GV_THUHA, {
      title: 'Bài tập tuần 1: Tổng hợp Từ loại, Sắp xếp câu & Ghép đôi Collocation',
      instructions: 'Hoàn thành trực tiếp các câu hỏi trắc nghiệm, sắp xếp câu và ghép đôi bên dưới.',
      submission_type: 'MIXED',
      max_score: 6,
      max_attempts: 3,
      allow_resubmit: true,
      open_at: assignOpenIso,
      due_at: assignDueIso,
      status: 'PUBLISHED',
      attachments: [
        { kind: 'BANK_QUESTION', id: qGramWC1.id, bank_question_id: qGramWC1.id, question_id: qGramWC1.id, question_type: qGramWC1.question_type, prompt: qGramWC1.prompt, options: qGramWC1.options, points: 1 },
        { kind: 'BANK_QUESTION', id: qGramStruct1.id, bank_question_id: qGramStruct1.id, question_id: qGramStruct1.id, question_type: qGramStruct1.question_type, prompt: qGramStruct1.prompt, answer_key: qGramStruct1.answer_key, points: 1 },
        { kind: 'BANK_QUESTION', id: qVocabColloc1.id, bank_question_id: qVocabColloc1.id, question_id: qVocabColloc1.id, question_type: qVocabColloc1.question_type, prompt: qVocabColloc1.prompt, matching_data: qVocabColloc1.matching_data, points: 2 },
        { kind: 'BANK_QUESTION', id: qGramSV.id, bank_question_id: qGramSV.id, question_id: qGramSV.id, question_type: qGramSV.question_type, prompt: qGramSV.prompt, options: qGramSV.options, points: 2 },
      ],
    }),
    201,
    'create assignAuto'
  );

  const assignEssay = expectStatus(
    await api('POST', `/classes/${cls.id}/assignments`, GV_THUHA, {
      title: 'Bài tập tuần 2: Đọc hiểu & Tóm tắt tình huống kho lạnh (Part 7)',
      instructions: 'Hoàn thành câu trắc nghiệm và viết đoạn ngắn tóm tắt email nội bộ.',
      submission_type: 'MIXED',
      max_score: 5,
      max_attempts: 2,
      allow_resubmit: true,
      open_at: assignOpenIso,
      due_at: assignDueIso,
      status: 'PUBLISHED',
      attachments: [
        { kind: 'BANK_QUESTION', id: qReadInference1.id, bank_question_id: qReadInference1.id, question_id: qReadInference1.id, question_type: qReadInference1.question_type, prompt: qReadInference1.prompt, options: qReadInference1.options, points: 1 },
        { kind: 'BANK_QUESTION', id: qEssayManual.id, bank_question_id: qEssayManual.id, question_id: qEssayManual.id, question_type: qEssayManual.question_type, prompt: qEssayManual.prompt, answer_key: qEssayManual.answer_key, points: 4 },
      ],
    }),
    201,
    'create assignEssay'
  );

  // 11. Mô phỏng lịch sử tương tác thật đa nguồn & đa mốc thời gian cho 5/6 học viên (Ngọc Hân giữ 0 tương tác = Cold-start!)
  const studentClassOverview = expectStatus(await api('GET', `/learn/classes/${cls.id}`, ST_MINHANH), 200, 'learn class overview');
  const rt = {};
  for (const ch of studentClassOverview.chapters || []) {
    for (const l of ch.lessons || []) {
      const m = String(l.title || '').match(/^Bài\s+(\d+)/);
      if (!m) continue;
      const detail = expectStatus(await api('GET', `/learn/classes/${cls.id}/lessons/${l.id}`, ST_MINHANH), 200, `learn lesson ${l.id}`);
      const quizBlk = (detail.blocks || []).find((b) => b.block_type === 'quiz');
      const vidMkr = (detail.video_markers || detail.markers || [])[0] || null;
      const quizQIdByBankId = {};
      for (const qq of quizBlk?.content?.questions || []) {
        const bk = qq.question_id || qq.bank_question_id || qq.id;
        if (bk && qq.id) quizQIdByBankId[bk] = qq.id;
      }
      rt[Number(m[1])] = {
        lessonId: l.id,
        quizBlockId: quizBlk?.id || null,
        markerId: vidMkr?.id || null,
        quizQIdByBankId,
      };
    }
  }
  assert.ok(rt[1]?.quizBlockId && rt[1]?.markerId && rt[2]?.quizBlockId && rt[3]?.quizBlockId && rt[4]?.quizBlockId && rt[4]?.markerId && rt[5]?.quizBlockId && rt[6]?.quizBlockId, `Runtime lesson/block/marker resolution incomplete: ${JSON.stringify(rt)}`);

  const examQRows = await db.prepare('SELECT id, bank_question_id FROM class_exam_questions WHERE exam_id = ?').all(midtermExam.id);
  const examQIdByBankId = Object.fromEntries(examQRows.filter((r) => r.bank_question_id).map((r) => [r.bank_question_id, r.id]));

  async function backdateAssessmentInteractions(assessmentId, studentId, daysAgo, hour = 10) {
    const iso = daysAgoIso(daysAgo, hour);
    await db
      .prepare('UPDATE learning_interactions SET occurred_at = ?, recorded_at = ? WHERE assessment_id = ? AND student_id = ?')
      .run(iso, iso, assessmentId, studentId);
  }

  function remapQuizResponses(lessonRt, rawAnswers) {
    const out = {};
    for (const [k, v] of Object.entries(rawAnswers || {})) {
      const qid = lessonRt?.quizQIdByBankId?.[k] || k;
      out[qid] = v;
    }
    return out;
  }

  async function submitQuizBlockAndBackdate(hdr, studentId, lessonNum, rawAnswers, daysAgo) {
    const lessonRt = rt[lessonNum];
    const responses = remapQuizResponses(lessonRt, rawAnswers);
    const r = expectStatus(
      await api('POST', `/learn/classes/${cls.id}/lessons/${lessonRt.lessonId}/quizzes/${lessonRt.quizBlockId}/submit`, hdr, {
        responses,
        idempotency_key: `seed_${studentId}_${lessonRt.quizBlockId}`,
      }),
      200,
      `quiz ${lessonRt.quizBlockId} for ${studentId}`
    );
    await backdateAssessmentInteractions(lessonRt.quizBlockId, studentId, daysAgo, 9);
    return r;
  }

  async function submitVideoMarkerAndBackdate(hdr, studentId, lessonNum, response, daysAgo) {
    const lessonRt = rt[lessonNum];
    const r = expectStatus(
      await api('POST', `/learn/classes/${cls.id}/lessons/${lessonRt.lessonId}/video-markers/${lessonRt.markerId}/submit`, hdr, {
        response,
        idempotency_key: `seed_${studentId}_${lessonRt.markerId}`,
      }),
      200,
      `marker ${lessonRt.markerId} for ${studentId}`
    );
    await backdateAssessmentInteractions(lessonRt.markerId, studentId, daysAgo, 11);
    return r;
  }

  async function submitExamAndBackdate(hdr, studentId, rawAnswersByBankId, daysAgo, hour = 15) {
    const started = expectStatus(await api('POST', `/learn/exams/${midtermExam.id}/start`, hdr, {}), 201, `start exam ${studentId}`);
    const attemptId = started.attempt?.id || started.id;
    const mappedAnswers = {};
    for (const [bankId, val] of Object.entries(rawAnswersByBankId || {})) {
      mappedAnswers[examQIdByBankId[bankId] || bankId] = val;
    }
    const submitted = expectStatus(
      await api('POST', `/learn/exam-attempts/${attemptId}/submit`, hdr, { answers: mappedAnswers }),
      200,
      `submit exam ${studentId}`
    );
    await backdateAssessmentInteractions(midtermExam.id, studentId, daysAgo, hour);
    return submitted;
  }

  // ---- Persona A: Nguyễn Minh Anh (HV2601 — Quick-Login Học viên) ----
  // Vững Grammar (WORD_CLASS, VERB_TENSE, SV_AGREEMENT), khá VOCAB.WORD_FORM, yếu LIST.DETAIL & READ.INFERENCE, chưa học VOCAB.COLLOCATION -> Phiên Diagnostic + Adaptive Practice COMPLETED + tiến bộ 4 ngày!
  await submitQuizBlockAndBackdate(ST_MINHANH, minhAnhUser.id, 1, {
    [qGramWC1.id]: { selected_option_id: 'b' }, // đúng WORD_CLASS
    [qVocabForm1.id]: { selected_option_id: 'c' }, // đúng WORD_FORM
    [qVocabForm2.id]: { selected_option_id: 'true' }, // đúng WORD_FORM
  }, 7);
  await submitVideoMarkerAndBackdate(ST_MINHANH, minhAnhUser.id, 1, { selected_option_id: 'c' }, 7); // đúng WORD_CLASS

  await submitQuizBlockAndBackdate(ST_MINHANH, minhAnhUser.id, 2, {
    [qGramTense1.id]: { blank_answers: ['has managed'], text: 'has managed' }, // đúng VERB_TENSE
    [qGramTense2.id]: { selected_option_id: 'a' }, // đúng VERB_TENSE
    [qGramStruct2.id]: { selected_option_id: 'b' }, // đúng SENTENCE_STRUCT
  }, 4);

  await submitQuizBlockAndBackdate(ST_MINHANH, minhAnhUser.id, 4, {
    [qListKeyword1.id]: { selected_option_id: 'a' }, // đúng LIST.KEYWORD
    [qListDirect2.id]: { selected_option_id: 'b' }, // sai LIST.DIRECT_RESPONSE
  }, 4);
  await submitVideoMarkerAndBackdate(ST_MINHANH, minhAnhUser.id, 4, { selected_option_id: 'a' }, 4); // đúng LIST.DIRECT_RESPONSE

  await submitQuizBlockAndBackdate(ST_MINHANH, minhAnhUser.id, 5, {
    [qListKeyword2.id]: { selected_option_id: 'a' }, // đúng LIST.KEYWORD
    [qListPart3Group.id]: {
      children: {
        t550_p3_c1: { selected_option_id: 'o1' }, // đúng LIST.KEYWORD
        t550_p3_c2: { selected_option_id: 'o2' }, // sai LIST.DETAIL
      },
    },
  }, 2);

  // Minh Anh hoàn thành Bài tập tuần 1 (đa dạng câu hỏi: SINGLE_CHOICE, ORDERING, MATCHING, MULTIPLE_CHOICE)
  expectStatus(
    await api('POST', `/learn/assignments/${assignAuto.id}/submit`, ST_MINHANH, {
      answers: {
        [qGramWC1.id]: { selected_option_id: 'b' },
        [qGramStruct1.id]: { ordered_items: qGramStruct1._meta.answer_key.ordering_items, text: qGramStruct1._meta.answer_key.correct_sentence },
        [qVocabColloc1.id]: { pairs: qVocabColloc1._meta.matching_data.correct_pairs },
        [qGramSV.id]: { selected_option_ids: ['a', 'b'] },
      },
    }),
    200,
    'Minh Anh assignAuto'
  );
  await backdateAssessmentInteractions(assignAuto.id, minhAnhUser.id, 3, 13);

  await submitExamAndBackdate(ST_MINHANH, minhAnhUser.id, {
    [qExam1.id]: { selected_option_id: 'a' }, // đúng SV_AGREEMENT
    [qExam2.id]: { selected_option_id: 'a' }, // đúng VOCAB.CONTEXT
    [qExam3.id]: { selected_option_id: 'a' }, // đúng LIST.DIRECT_RESPONSE
    [qExam4.id]: { selected_option_id: 'b' }, // sai READ.INFERENCE
    [qExamPart3Group.id]: {
      children: {
        ex_p3_c1: { selected_option_id: 'o1' }, // đúng LIST.KEYWORD
        ex_p3_c2: { selected_option_id: 'o2' }, // sai LIST.DETAIL
      },
    },
  }, 2);

  // Minh Anh hoàn thành 1 bài tập có tự luận (giáo viên chấm tay câu tự luận + auto câu trắc nghiệm)
  const maEssaySub = expectStatus(
    await api('POST', `/learn/assignments/${assignEssay.id}/submit`, ST_MINHANH, {
      answers: {
        [qReadInference1.id]: { selected_option_id: 'b' }, // sai READ.INFERENCE
        [qEssayManual.id]: { text: 'Warehouse 2 will be offline on Saturday morning, so cold shipments must be routed to Warehouse 1.' },
      },
    }),
    200,
    'Minh Anh assignEssay'
  );
  const maEssaySubId = maEssaySub.id || maEssaySub.submission?.id;
  assert.ok(maEssaySubId, 'Minh Anh essay submission ID must be returned');
  expectStatus(
    await api('POST', `/assignment-submissions/${maEssaySubId}/grade`, GV_THUHA, {
      score: 4,
      teacher_feedback: 'Tóm tắt rõ ý Warehouse 1 và khung giờ cắt điện.',
      item_grades: { [qEssayManual.id]: { earned_points: 4, is_correct: true, feedback: 'Đúng đầy đủ thông tin.' } },
    }),
    200,
    'grade Minh Anh essay'
  );
  await backdateAssessmentInteractions(assignEssay.id, minhAnhUser.id, 1, 14);

  function buildPracticeResponseForQuestion(q, preferCorrect = true) {
    if (!q) return { selected_option_id: 'opt_a' };
    if (q.question_type === 'SINGLE_CHOICE' && q.options?.length) {
      const opt = q.options.find((o) => Boolean(o.is_correct) === preferCorrect) || q.options[0];
      return { selected_option_id: opt.id };
    }
    if (q.question_type === 'MULTIPLE_CHOICE' && q.options?.length) {
      const picked = preferCorrect
        ? q.options.filter((o) => o.is_correct).map((o) => o.id)
        : [q.options.find((o) => !o.is_correct)?.id || q.options[0].id];
      return { selected_option_ids: picked };
    }
    if (q.question_type === 'TRUE_FALSE') {
      const expectedBool = q._meta?.answer_key?.boolean_answer !== false;
      const val = preferCorrect ? expectedBool : !expectedBool;
      return { selected_option_id: val ? 'true' : 'false' };
    }
    if (q.question_type === 'FILL_BLANK') {
      const ans = preferCorrect ? (q._meta?.answer_key?.blanks?.[0]?.acceptable_answers?.[0] || 'has managed') : 'wrong_blank';
      return { blank_answers: [ans], text: ans };
    }
    if (q.question_type === 'ORDERING') {
      const items = q._meta?.answer_key?.ordering_items || [];
      return preferCorrect
        ? { ordered_items: items, text: q._meta?.answer_key?.correct_sentence || items.join(' ') }
        : { ordered_items: [...items].reverse(), text: [...items].reverse().join(' ') };
    }
    if (q.question_type === 'MATCHING') {
      const pairs = q._meta?.matching_data?.correct_pairs || [];
      return { pairs: preferCorrect ? pairs : pairs.slice(0, 1) };
    }
    if (q.question_type === 'QUESTION_GROUP' && Array.isArray(q.child_questions)) {
      const children = {};
      for (const cq of q.child_questions) {
        const opt = cq.options?.find((o) => Boolean(o.is_correct) === preferCorrect) || cq.options?.[0];
        children[cq.id] = { selected_option_id: opt?.id || 'o1' };
      }
      return { children };
    }
    return { selected_option_id: 'a' };
  }

  // Minh Anh hoàn thành 1 phiên Kiểm tra đầu vào (DIAGNOSTIC) + 1 phiên Luyện tập thích ứng (PRACTICE) gần nhất hôm nay
  const diagMa = expectStatus(
    await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST_MINHANH, {
      session_kind: 'DIAGNOSTIC',
      question_count: 5,
    }),
    201,
    'Minh Anh DIAGNOSTIC'
  );
  const diagItemRows = await db
    .prepare('SELECT id, bank_question_id, primary_kc_stable_key FROM adaptive_practice_session_items WHERE session_id = ?')
    .all(diagMa.id);
  const diagBankByItemId = Object.fromEntries(diagItemRows.map((r) => [r.id, r]));
  for (const item of diagMa.items || []) {
    const dbItem = diagBankByItemId[item.id] || item;
    const q = createdQuestions.find((x) => x.id === dbItem.bank_question_id);
    const shouldRight = !String(dbItem.primary_kc_stable_key || '').includes('DETAIL') && !String(dbItem.primary_kc_stable_key || '').includes('INFERENCE');
    const response = buildPracticeResponseForQuestion(q, shouldRight);
    expectStatus(
      await api('POST', `/learn/practice-sessions/${diagMa.id}/submit`, ST_MINHANH, {
        item_id: item.id,
        response,
        response_time_ms: 8200,
      }),
      200,
      `submit diag item ${item.id}`
    );
  }
  expectStatus(await api('POST', `/learn/practice-sessions/${diagMa.id}/complete`, ST_MINHANH, {}), 200, 'complete Minh Anh DIAGNOSTIC');
  await backdateAssessmentInteractions(diagMa.id, minhAnhUser.id, 5, 16);

  const pracMa = expectStatus(
    await api('POST', `/learn/classes/${cls.id}/practice-sessions`, ST_MINHANH, {
      session_kind: 'PRACTICE',
      target_kc_stable_keys: ['ENG.GRAM.WORD_CLASS'],
      question_count: 3,
    }),
    201,
    'Minh Anh PRACTICE'
  );
  const pracItemRows = await db
    .prepare('SELECT id, bank_question_id FROM adaptive_practice_session_items WHERE session_id = ?')
    .all(pracMa.id);
  const pracBankByItemId = Object.fromEntries(pracItemRows.map((r) => [r.id, r]));
  for (const item of pracMa.items || []) {
    const dbItem = pracBankByItemId[item.id] || item;
    const q = createdQuestions.find((x) => x.id === dbItem.bank_question_id);
    const response = buildPracticeResponseForQuestion(q, true);
    expectStatus(
      await api('POST', `/learn/practice-sessions/${pracMa.id}/submit`, ST_MINHANH, {
        item_id: item.id,
        response,
        response_time_ms: 6500,
      }),
      200,
      `submit prac item ${item.id}`
    );
  }
  expectStatus(await api('POST', `/learn/practice-sessions/${pracMa.id}/complete`, ST_MINHANH, {}), 200, 'complete Minh Anh PRACTICE');

  // ---- Persona B: Trần Thanh Lâm (HV2615 — Yếu tiên quyết ENG.GRAM.WORD_CLASS) ----
  await submitQuizBlockAndBackdate(ST_THANHLAM, thanhLamUser.id, 1, {
    [qGramWC1.id]: { selected_option_id: 'a' }, // sai WORD_CLASS
    [qVocabForm1.id]: { selected_option_id: 'b' }, // sai WORD_FORM
    [qVocabForm2.id]: { selected_option_id: 'false' }, // sai WORD_FORM
  }, 6);
  await submitVideoMarkerAndBackdate(ST_THANHLAM, thanhLamUser.id, 1, { selected_option_id: 'a' }, 6); // sai WORD_CLASS
  await submitQuizBlockAndBackdate(ST_THANHLAM, thanhLamUser.id, 2, {
    [qGramTense1.id]: { blank_answers: ['managed'], text: 'managed' }, // sai VERB_TENSE
    [qGramTense2.id]: { selected_option_id: 'b' }, // sai VERB_TENSE
    [qGramStruct2.id]: { selected_option_id: 'a' }, // sai SENTENCE_STRUCT (đích của PREREQUISITE WORD_CLASS!)
  }, 3);
  await submitExamAndBackdate(ST_THANHLAM, thanhLamUser.id, {
    [qExam1.id]: { selected_option_id: 'b' },
    [qExam2.id]: { selected_option_id: 'b' },
    [qExam3.id]: { selected_option_id: 'a' },
    [qExam4.id]: { selected_option_id: 'b' },
    [qExamPart3Group.id]: { children: { ex_p3_c1: { selected_option_id: 'o1' }, ex_p3_c2: { selected_option_id: 'o2' } } },
  }, 1);

  // ---- Persona C: Phạm Yến Nhi (HV2616 — Học viên thành thạo cao) ----
  await submitQuizBlockAndBackdate(ST_YENNHI, yenNhiUser.id, 1, {
    [qGramWC1.id]: { selected_option_id: 'b' },
    [qVocabForm1.id]: { selected_option_id: 'c' },
    [qVocabForm2.id]: { selected_option_id: 'true' },
  }, 6);
  await submitVideoMarkerAndBackdate(ST_YENNHI, yenNhiUser.id, 1, { selected_option_id: 'c' }, 6);
  await submitQuizBlockAndBackdate(ST_YENNHI, yenNhiUser.id, 3, {
    [qVocabContext1.id]: { selected_option_id: 'a' },
    [qVocabColloc2.id]: { selected_option_id: 'a' },
  }, 4);
  await submitQuizBlockAndBackdate(ST_YENNHI, yenNhiUser.id, 6, {
    [qReadMain1.id]: { selected_option_id: 'a' },
    [qReadPart7Group.id]: {
      children: {
        t550_p7_c1: { selected_option_id: 'o1' },
        t550_p7_c2: { selected_option_id: 'o1' },
        t550_p7_c3: { selected_option_id: 'o1' },
      },
    },
  }, 2);
  await submitExamAndBackdate(ST_YENNHI, yenNhiUser.id, {
    [qExam1.id]: { selected_option_id: 'a' },
    [qExam2.id]: { selected_option_id: 'a' },
    [qExam3.id]: { selected_option_id: 'a' },
    [qExam4.id]: { selected_option_id: 'a' },
    [qExamPart3Group.id]: { children: { ex_p3_c1: { selected_option_id: 'o1' }, ex_p3_c2: { selected_option_id: 'o1' } } },
  }, 1);

  // ---- Persona D: Trần Gia Bảo (HV2602 — Ít minh chứng + SKIPPED + UNGRADED + answer_revealed retry) ----
  await submitExamAndBackdate(ST_GIABAO, giaBaoUser.id, {
    [qExam1.id]: { selected_option_id: 'a' }, // đúng
    [qExam2.id]: {}, // bỏ trống -> EXCLUDED_SKIPPED
  }, 3);
  // Gia Bảo nộp bài tập tự luận nhưng CHƯA ĐƯỢC CHẤM (EXCLUDED_UNGRADED)
  expectStatus(
    await api('POST', `/learn/assignments/${assignEssay.id}/submit`, ST_GIABAO, {
      answers: {
        [qReadInference1.id]: { selected_option_id: 'a' },
        [qEssayManual.id]: { text: 'Warehouse 2 loses power on Saturday morning.' },
      },
    }),
    200,
    'Gia Bao assignEssay'
  );
  await backdateAssessmentInteractions(assignEssay.id, giaBaoUser.id, 1, 16);

  // Gia Bảo làm Quiz bài 1 lần 1 đạt 2/3 (đủ điều kiện lộ đáp án) rồi làm lại lần 2 -> lượt 2 ghi nhận answer_revealed = 1 (EXCLUDED_REVEALED)
  await submitQuizBlockAndBackdate(ST_GIABAO, giaBaoUser.id, 1, {
    [qGramWC1.id]: { selected_option_id: 'b' },
    [qVocabForm1.id]: { selected_option_id: 'c' },
    [qVocabForm2.id]: { selected_option_id: 'false' },
  }, 2);
  expectStatus(
    await api('POST', `/learn/classes/${cls.id}/lessons/${rt[1].lessonId}/quizzes/${rt[1].quizBlockId}/submit`, ST_GIABAO, {
      responses: remapQuizResponses(rt[1], {
        [qGramWC1.id]: { selected_option_id: 'b' },
        [qVocabForm1.id]: { selected_option_id: 'c' },
        [qVocabForm2.id]: { selected_option_id: 'true' },
      }),
      idempotency_key: `seed_${giaBaoUser.id}_${rt[1].quizBlockId}_retry`,
    }),
    200,
    'Gia Bao quiz retry after reveal'
  );

  // ---- Persona E: Lê Ngọc Hân (HV2603 — 0 tương tác = Cold-start / NO_EVIDENCE) ----
  // Cố ý không nộp bất kỳ tương tác nào để kiểm chứng giao diện Chẩn đoán đầu vào & Trạng thái Chưa có dữ liệu.

  // ---- Persona F: Phạm Anh Khoa (HV2604 — Cần hỗ trợ Nghe & Từ vựng + chưa đạt CĐR bắt buộc) ----
  await submitQuizBlockAndBackdate(ST_ANHKHOA, anhKhoaUser.id, 3, {
    [qVocabContext1.id]: { selected_option_id: 'b' }, // sai
    [qVocabColloc2.id]: { selected_option_id: 'b' }, // sai
  }, 5);
  await submitQuizBlockAndBackdate(ST_ANHKHOA, anhKhoaUser.id, 4, {
    [qListKeyword1.id]: { selected_option_id: 'b' }, // sai
    [qListDirect2.id]: { selected_option_id: 'b' }, // sai
  }, 3);
  await submitVideoMarkerAndBackdate(ST_ANHKHOA, anhKhoaUser.id, 4, { selected_option_id: 'b' }, 3); // sai
  await submitExamAndBackdate(ST_ANHKHOA, anhKhoaUser.id, {
    [qExam1.id]: { selected_option_id: 'a' },
    [qExam2.id]: { selected_option_id: 'b' },
    [qExam3.id]: { selected_option_id: 'b' },
    [qExam4.id]: { selected_option_id: 'b' },
    [qExamPart3Group.id]: { children: { ex_p3_c1: { selected_option_id: 'o2' }, ex_p3_c2: { selected_option_id: 'o2' } } },
  }, 1);

  // 12. Đồng bộ lại toàn bộ Model State & Student Mastery State cho lớp K26-TOEIC550-TOEIC550
  const recomputeRes = expectStatus(
    await api('POST', `/classes/${cls.id}/learning-intelligence/recompute`, ADMIN, {}),
    200,
    'recompute class mastery'
  );

  // Kiểm chứng lại an toàn kho đề & Shadow Eval
  const effCfg = await resolveEffectiveLiConfig(db, { deploymentKey, tenantKey: 'default', courseId: course.id, classId: cls.id });
  const safePool = await loadSafePracticeQuestionPool(db, { deploymentKey, tenantKey: 'default' }, cls, effCfg, minhAnhUser.id);
  const poolIds = new Set(safePool.map((p) => p.row.id));
  assert.ok(!poolIds.has(qExam1.id), 'EXAM_BANK question must NEVER enter adaptive practice pool');
  assert.ok(!poolIds.has(qEssayManual.id), 'Manual essay question must NEVER enter auto practice pool');

  let shadowCmp = null;
  try {
    shadowCmp = await shadowEvaluateClassModel(
      db,
      { deploymentKey, tenantKey: 'default' },
      { classId: cls.id, modelVersionId: dktSynth.id }
    );
  } catch (err) {
    shadowCmp = { summary: { note: `Shadow DKT skipped (${err?.code || err?.message})` } };
  }

  const countRow = await db.prepare('SELECT COUNT(*) AS n FROM learning_interactions WHERE course_id = ?').get(course.id);
  const qMapRow = await db
    .prepare(
      `SELECT COUNT(*) AS mapped
       FROM knowledge_mappings km
       JOIN question_bank_items qb ON qb.id = km.target_id
       WHERE km.course_id = ? AND km.target_type = 'QUESTION' AND qb.bank_scope = 'TEACHING_BANK' AND qb.deleted_at IS NULL`
    )
    .get(course.id);
  const qTotalRow = await db
    .prepare("SELECT COUNT(*) AS total FROM question_bank_items WHERE course_id = ? AND deleted_at IS NULL AND bank_scope = 'TEACHING_BANK'")
    .get(course.id);

  console.log('\n✅ KHỞI TẠO DỮ LIỆU MẪU TOEIC550 THÀNH CÔNG!');
  console.log(
    JSON.stringify(
      {
        engine: process.env.LMSPLUS_DB_CLIENT,
        course: { id: course.id, code: course.code, title: course.title },
        curriculum: { id: curriculum.id, code: curriculum.code },
        cohort: { id: cohort.id, code: cohort.code },
        class: { id: cls.id, code: cls.code, title: cls.title },
        outcomes_count: 4,
        lessons_count: 6,
        questions_created: createdQuestions.length,
        teaching_questions_mapped: `${qMapRow.mapped}/${qTotalRow.total} (2 câu cố tình để Chưa gắn KC, 4 câu EXAM_BANK riêng, 1 câu DRAFT riêng)`,
        safe_adaptive_pool_count: safePool.length,
        learning_interactions_count: Number(countRow?.n || 0),
        recomputed_students: recomputeRes.recomputed_students,
        shadow_models: [
          { code: dktSynth.model_code, id: dktSynth.id, status: dktSynth.approval_status },
          { code: dktEdnet.model_code, id: dktEdnet.id, license_scope: dktEdnet.license_scope, allow_production: dktEdnet.allow_production },
        ],
        shadow_eval_summary: shadowCmp?.summary || null,
        teacher_mastery_url: `/teaching/classes/${cls.id}?tab=mastery`,
        student_mastery_url: `/learn/classes/${cls.id}?tab=mastery`,
      },
      null,
      2
    )
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\n❌ LỖI KHI KHỞI TẠO DỮ LIỆU MẪU:', err);
    process.exit(1);
  });
