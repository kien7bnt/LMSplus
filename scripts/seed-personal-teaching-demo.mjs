#!/usr/bin/env node
/**
 * LMSPLUS — Opt-in Personal Teaching Demo Seed (`scripts/seed-personal-teaching-demo.mjs`)
 * KHÔNG tự chạy trên production. Chỉ dùng để kiểm thử / trải nghiệm trên DB dev hoặc DB tạm.
 *
 * Cách chạy (an toàn trên bản sao SQLite tạm):
 *   LMSPLUS_DB_CLIENT=sqlite LMSPLUS_DB_PATH=/tmp/demo.sqlite node scripts/seed-personal-teaching-demo.mjs
 */

import crypto from 'node:crypto';
import { createDbClient } from '../backend/db/client.mjs';
import { hashPasswordScrypt, isProductionRuntime } from '../backend/common/security.mjs';
import { ensurePersonalTeachingSchema } from '../backend/personal/schema.mjs';
import { ensurePersonalWorkspace, orgWorkspaceIdForTenant } from '../backend/personal/workspaces.mjs';
import { DEFAULT_TENANT_ID } from '../backend/teaching/scope.mjs';

if (isProductionRuntime() && !process.argv.includes('--allow-production')) {
  console.error('[seed-personal-demo] Từ chối chạy trên NODE_ENV=production. Truyền --allow-production nếu thực sự chủ đích.');
  process.exit(1);
}

const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo@123456';
const relIso = (dayOffset, hour = 19, min = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, min, 0, 0);
  return d.toISOString();
};
const rid = (prefix) => `${prefix}_${crypto.randomBytes(5).toString('hex')}`;

const LESSON_DEFS = [
  { key: 'toeic-p1', title: 'TOEIC Part 1 – Photographs', subject: 'TOEIC Listening', topic: 'Part 1', level: 'Beginner', skill: 'TOEIC Part 1', dur: 35, fav: 1 },
  { key: 'toeic-p2', title: 'TOEIC Part 2 – Question Response', subject: 'TOEIC Listening', topic: 'Part 2', level: 'Beginner', skill: 'TOEIC Part 2', dur: 40, fav: 1 },
  { key: 'toeic-p3', title: 'TOEIC Part 3 – Conversations', subject: 'TOEIC Listening', topic: 'Part 3', level: 'Intermediate', skill: 'TOEIC Part 3', dur: 50, fav: 1 },
  { key: 'toeic-p4', title: 'TOEIC Part 4 – Talks', subject: 'TOEIC Listening', topic: 'Part 4', level: 'Intermediate', skill: 'TOEIC Part 4', dur: 45, fav: 0 },
  { key: 'toeic-p5-wf', title: 'TOEIC Part 5 – Word Formation', subject: 'TOEIC Reading', topic: 'Part 5', level: 'Intermediate', skill: 'Word Formation', dur: 40, fav: 1 },
  { key: 'toeic-p5-tense', title: 'TOEIC Part 5 – Tenses', subject: 'TOEIC Reading', topic: 'Part 5', level: 'Intermediate', skill: 'Verb Tenses', dur: 40, fav: 0 },
  { key: 'toeic-p6', title: 'TOEIC Part 6 – Text Completion', subject: 'TOEIC Reading', topic: 'Part 6', level: 'Intermediate', skill: 'TOEIC Part 6', dur: 45, fav: 0 },
  { key: 'toeic-p7', title: 'TOEIC Part 7 – Reading Comprehension', subject: 'TOEIC Reading', topic: 'Part 7', level: 'Upper-Intermediate', skill: 'TOEIC Part 7', dur: 60, fav: 1 },
  { key: 'gram-ps', title: 'Present Simple', subject: 'English Grammar', topic: 'Tenses', level: 'Beginner', skill: 'Present Simple', dur: 30, fav: 0 },
  { key: 'gram-pp', title: 'Present Perfect', subject: 'English Grammar', topic: 'Tenses', level: 'Intermediate', skill: 'Present Perfect', dur: 35, fav: 0 },
  { key: 'gram-pv', title: 'Passive Voice', subject: 'English Grammar', topic: 'Voice', level: 'Intermediate', skill: 'Passive Voice', dur: 40, fav: 0 },
  { key: 'gram-cond', title: 'Conditional Sentences', subject: 'English Grammar', topic: 'Clauses', level: 'Intermediate', skill: 'Conditionals', dur: 45, fav: 0 },
  { key: 'fe-html', title: 'HTML cơ bản', subject: 'Lập trình Frontend cơ bản', topic: 'HTML', level: 'Beginner', skill: 'HTML Semantics', dur: 45, fav: 0 },
  { key: 'fe-css', title: 'CSS Flexbox', subject: 'Lập trình Frontend cơ bản', topic: 'CSS', level: 'Beginner', skill: 'CSS Flexbox', dur: 50, fav: 1 },
  { key: 'fe-js', title: 'JavaScript Variables', subject: 'Lập trình Frontend cơ bản', topic: 'JavaScript', level: 'Beginner', skill: 'JS Variables', dur: 45, fav: 0 },
];

const STUDENT_NAMES = [
  'Phạm Minh Anh', 'Nguyễn Gia Huy', 'Trần Khánh Linh', 'Lê Quốc Bảo', 'Hoàng Thảo Vy',
  'Đặng Đức Anh', 'Bùi Phương Nhi', 'Vũ Tuấn Kiệt', 'Đỗ Ngọc Hân', 'Phan Minh Quân',
  'Ngô Bảo Trâm', 'Dương Hải Nam', 'Hồ Thu Trang', 'Lý Gia Bảo', 'Võ Nhật Minh',
  'Đinh Thanh Hà', 'Mai Trọng Nghĩa', 'Trương Mỹ Duyên', 'Chu Hoàng Long', 'Tạ Kim Ngân',
];

const db = createDbClient();
await ensurePersonalTeachingSchema(db);
const now = new Date().toISOString();
const pwHash = hashPasswordScrypt(DEMO_PASSWORD);

async function upsertUser({ id, code, fullName, email, role, tenantId = null }) {
  const existing = await db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email);
  if (existing) return existing.id;
  await db
    .prepare(
      `INSERT INTO users (id, code, email, full_name, password_hash, roles_json, department_id, assigned_course_ids_json, enrolled_subject_class_ids_json, is_active, tenant_id)
       VALUES (?, ?, ?, ?, ?, ?, NULL, '[]', '[]', 1, ?)`
    )
    .run(id, code, email, fullName, pwHash, JSON.stringify([role]), tenantId || DEFAULT_TENANT_ID);
  return id;
}

// Check if default tenant exists so Nguyễn Thu Hà can be a multi-workspace teacher
const defaultTenant = await db.prepare('SELECT id FROM tenants WHERE id = ? LIMIT 1').get(DEFAULT_TENANT_ID).catch(() => null);

// 1. Teachers (Nguyễn Thu Hà: Personal + Org if tenant exists; Trần Minh Tuấn: Personal only)
const haId = await upsertUser({
  id: 'pt_demo_teacher_ha',
  code: 'GVPT01',
  fullName: 'Nguyễn Thu Hà',
  email: 'ha.personal@lmsplus.edu.vn',
  role: 'INSTRUCTOR',
  tenantId: defaultTenant ? DEFAULT_TENANT_ID : null,
});
const tuanId = await upsertUser({
  id: 'pt_demo_teacher_tuan',
  code: 'GVPT02',
  fullName: 'Trần Minh Tuấn',
  email: 'tuan.personal@lmsplus.edu.vn',
  role: 'INSTRUCTOR',
  tenantId: null,
});

const haWs = await ensurePersonalWorkspace(db, { id: haId, full_name: 'Nguyễn Thu Hà', email: 'ha.personal@lmsplus.edu.vn' }, { name: 'Cá nhân — Nguyễn Thu Hà' });
const tuanWs = await ensurePersonalWorkspace(db, { id: tuanId, full_name: 'Trần Minh Tuấn', email: 'tuan.personal@lmsplus.edu.vn' }, { name: 'Cá nhân — Trần Minh Tuấn' });

// Also enroll Hà into org workspace member if default tenant exists
if (defaultTenant) {
  const orgWsId = orgWorkspaceIdForTenant(DEFAULT_TENANT_ID);
  await db
    .prepare(
      `INSERT INTO workspace_members (id, workspace_id, user_id, member_role, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 'TEACHER', 1, ?, ?)
       ON CONFLICT (workspace_id, user_id) DO NOTHING`
    )
    .run(rid('wm'), orgWsId, haId, now, now);
}

// 2. Folder structure & 15 standalone lessons
const folderDefs = [
  { id: 'pt_fld_toeic_l', name: 'TOEIC Listening' },
  { id: 'pt_fld_toeic_r', name: 'TOEIC Reading' },
  { id: 'pt_fld_grammar', name: 'English Grammar' },
  { id: 'pt_fld_fe', name: 'Frontend cơ bản' },
];
for (const f of folderDefs) {
  await db
    .prepare(
      `INSERT INTO lesson_folders (id, workspace_id, parent_id, name, sort_order, created_at, updated_at)
       VALUES (?, ?, NULL, ?, 10, ?, ?)
       ON CONFLICT (id) DO NOTHING`
    )
    .run(f.id, haWs.id, f.name, now, now);
}
const folderBySubject = {
  'TOEIC Listening': 'pt_fld_toeic_l',
  'TOEIC Reading': 'pt_fld_toeic_r',
  'English Grammar': 'pt_fld_grammar',
  'Lập trình Frontend cơ bản': 'pt_fld_fe',
};

const lessonIds = {};
for (let i = 0; i < LESSON_DEFS.length; i++) {
  const def = LESSON_DEFS[i];
  const lid = `pt_les_${def.key.replace(/-/g, '_')}`;
  lessonIds[def.key] = lid;
  const ownerId = i >= 12 ? tuanId : haId;
  const wsId = i >= 12 ? tuanWs.id : haWs.id;
  const folderId = i >= 12 ? null : folderBySubject[def.subject];
  const code = `PT-${String(i + 1).padStart(2, '0')}`;

  const exists = await db.prepare('SELECT id FROM lessons WHERE id = ?').get(lid);
  if (exists) continue;

  await db
    .prepare(
      `INSERT INTO lessons (id, chapter_id, code, title, description, objectives, duration_minutes, status, publish_status, working_draft_revision, published_version, published_at, updated_at,
        workspace_id, owner_user_id, is_standalone, folder_id, subject_label, topic_label, level_label, skills_json, tags_json, instructor_notes, is_favorite, usage_count)
       VALUES (?, NULL, ?, ?, ?, ?, ?, 'UNLOCKED', 'PUBLISHED', 1, 1, ?, ?,
        ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    )
    .run(
      lid, code, def.title,
      `Bài giảng độc lập chuyên đề ${def.skill} dành cho giảng dạy cá nhân & nhóm nhỏ.`,
      `Nắm vững trọng tâm và vận dụng được ${def.skill} trong bài tập thực hành.`,
      def.dur, now, now,
      wsId, ownerId, folderId, def.subject, def.topic, def.level,
      JSON.stringify([def.skill]), JSON.stringify([def.topic, def.level]),
      `Lưu ý: nhấn mạnh các lỗi sai phổ biến của ${def.skill}.`, def.fav
    );

  const blocks = [
    {
      id: `${lid}_b1`,
      type: 'heading',
      content: { level: 2, text: def.title },
    },
    {
      id: `${lid}_b2`,
      type: 'paragraph',
      content: { text: `Mục tiêu bài học: hiểu rõ nguyên tắc cốt lõi của ${def.skill} và thực hành qua câu hỏi ngắn ngay trong buổi học.` },
    },
    {
      id: `${lid}_b3`,
      type: 'quiz',
      content: {
        title: `Câu hỏi nhanh — ${def.skill}`,
        questions: [
          {
            id: `${lid}_q1`,
            prompt: `[${def.skill}] Chọn đáp án phù hợp nhất để hoàn thành yêu cầu luyện tập.`,
            question_type: 'SINGLE_CHOICE',
            options: [
              { id: 'a', text: 'Phương án A (chính xác)', is_correct: true },
              { id: 'b', text: 'Phương án B', is_correct: false },
              { id: 'c', text: 'Phương án C', is_correct: false },
              { id: 'd', text: 'Phương án D', is_correct: false },
            ],
            answer_key: { correct_option_ids: ['a'] },
          },
        ],
      },
    },
  ];
  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const b = blocks[bIdx];
    await db
      .prepare(
        `INSERT INTO lesson_blocks (id, lesson_id, schema_version, block_type, sort_order, status, content_json)
         VALUES (?, ?, '1.0', ?, ?, 'ACTIVE', ?)`
      )
      .run(b.id, lid, b.type, (bIdx + 1) * 10, JSON.stringify(b.content));
  }
  await db
    .prepare(
      `INSERT INTO lesson_versions (id, lesson_id, version_number, blocks_snapshot_json, published_by, published_at, change_note)
       VALUES (?, ?, 1, ?, ?, ?, ?)
       ON CONFLICT (lesson_id, version_number) DO NOTHING`
    )
    .run(`pt_lv_${def.key.replace(/-/g, '_')}_v1`, lid, JSON.stringify(blocks), ownerId, now, 'Phiên bản demo ban đầu');
}

// 3. 20 Students + Teacher-Student Relationships
const studentUserIds = [];
const relIds = [];
for (let i = 0; i < STUDENT_NAMES.length; i++) {
  const num = String(i + 1).padStart(2, '0');
  const sid = await upsertUser({
    id: `pt_demo_stu_${num}`,
    code: `HVPT${num}`,
    fullName: STUDENT_NAMES[i],
    email: `pt.hv${num}@lmsplus.edu.vn`,
    role: 'STUDENT',
    tenantId: null,
  });
  studentUserIds.push(sid);
  const relId = `pt_rel_${num}`;
  relIds.push(relId);
  await db
    .prepare(
      `INSERT INTO teacher_student_relationships (id, workspace_id, teacher_id, student_id, display_name, email, phone, tags_json, private_notes, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
       ON CONFLICT (id) DO NOTHING`
    )
    .run(
      relId, haWs.id, haId, sid, STUDENT_NAMES[i], `pt.hv${num}@lmsplus.edu.vn`, `0900000${num}`,
      JSON.stringify([i < 10 ? 'TOEIC' : 'Grammar']),
      i % 4 === 0 ? 'Cần luyện thêm phần nghe hội thoại nhanh.' : '',
      now, now
    );
}

// 4. 4 Student Groups
const groupDefs = [
  { id: 'pt_grp_found', name: 'TOEIC Foundation', desc: 'Nhóm xây nền nghe - đọc TOEIC mục tiêu 450+', slice: [0, 5], wsId: haWs.id, owner: haId },
  { id: 'pt_grp_650', name: 'TOEIC Target 650+', desc: 'Nhóm luyện đề TOEIC mục tiêu 650+', slice: [5, 10], wsId: haWs.id, owner: haId },
  { id: 'pt_grp_gram', name: 'English Grammar Basic', desc: 'Nhóm củng cố ngữ pháp cơ bản', slice: [10, 15], wsId: haWs.id, owner: haId },
  { id: 'pt_grp_fe', name: 'Frontend Beginner', desc: 'Nhóm HTML/CSS/JS nhập môn', slice: [15, 20], wsId: tuanWs.id, owner: tuanId },
];
for (const g of groupDefs) {
  await db
    .prepare(
      `INSERT INTO student_groups (id, workspace_id, name, description, tags_json, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, '[]', 'ACTIVE', ?, ?, ?)
       ON CONFLICT (id) DO NOTHING`
    )
    .run(g.id, g.wsId, g.name, g.desc, g.owner, now, now);
  for (let i = g.slice[0]; i < g.slice[1]; i++) {
    const uid = studentUserIds[i];
    await db
      .prepare(
        `INSERT INTO student_group_members (id, group_id, relationship_id, user_id, member_key, display_name, email, joined_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (group_id, member_key) DO NOTHING`
      )
      .run(rid('sgm'), g.id, g.wsId === haWs.id ? relIds[i] : null, uid, `u:${uid}`, STUDENT_NAMES[i], `pt.hv${String(i + 1).padStart(2, '0')}@lmsplus.edu.vn`, now);
  }
}

// 5. Flexible Sessions (all statuses & audiences, multiple lessons, unfinished items)
const sessionDefs = [
  { id: 'pt_ses_unsched', ws: haWs.id, owner: haId, title: 'Buổi chuẩn bị: Ngữ pháp & Part 6', state: 'UNSCHEDULED', audience: 'GROUP', group: 'pt_grp_650', code: 'UNSCH1', start: null, end: null, lessons: ['toeic-p5-wf', 'toeic-p6'] },
  { id: 'pt_ses_sched_1', ws: haWs.id, owner: haId, title: 'TOEIC Reading – Part 5 (Nhóm 650+)', state: 'SCHEDULED', audience: 'GROUP', group: 'pt_grp_650', code: 'SCH650', start: relIso(1, 19, 0), end: relIso(1, 20, 30), lessons: ['toeic-p5-wf', 'toeic-p5-tense'] },
  { id: 'pt_ses_sched_1on1', ws: haWs.id, owner: haId, title: 'Kèm 1-1: Phạm Minh Anh (Listening Part 3)', state: 'SCHEDULED', audience: 'INDIVIDUAL', group: null, code: 'ONE001', start: relIso(2, 18, 30), end: relIso(2, 19, 30), lessons: ['toeic-p3'] },
  { id: 'pt_ses_live', ws: haWs.id, owner: haId, title: 'Workshop: Chiến lược TOEIC Listening', state: 'LIVE', audience: 'WORKSHOP', group: 'pt_grp_found', code: 'LIVE77', start: relIso(0, 19, 0), end: relIso(0, 20, 30), lessons: ['toeic-p1', 'toeic-p2', 'toeic-p3'] },
  { id: 'pt_ses_done', ws: haWs.id, owner: haId, title: 'Đã học: Word Formation & Tenses', state: 'COMPLETED', audience: 'GROUP', group: 'pt_grp_650', code: 'DONE12', start: relIso(-3, 19, 0), end: relIso(-3, 20, 30), lessons: ['toeic-p5-wf', 'toeic-p5-tense', 'toeic-p7'] },
  { id: 'pt_ses_fe', ws: tuanWs.id, owner: tuanId, title: 'Frontend Buổi 1: HTML & CSS Flexbox', state: 'SCHEDULED', audience: 'GROUP', group: 'pt_grp_fe', code: 'FE101A', start: relIso(1, 20, 0), end: relIso(1, 21, 30), lessons: ['fe-html', 'fe-css'] },
];

for (const s of sessionDefs) {
  const exists = await db.prepare('SELECT session_id FROM sessions WHERE session_id = ?').get(s.id);
  if (exists) continue;
  const ownerName = s.owner === haId ? 'Nguyễn Thu Hà' : 'Trần Minh Tuấn';
  await db
    .prepare(
      `INSERT INTO sessions (session_id, subject_class_id, subject_class_code, subject_title, session_title, delivery_mode, room_or_link, scheduled_start_at, scheduled_end_at, actual_start_at, actual_end_at, scheduled_instructor_id, scheduled_instructor_name, actual_instructor_name, confirmation_status, session_status,
        workspace_id, owner_user_id, context_type, audience_type, lifecycle_status, student_group_id, join_code, join_policy, allow_guest, is_locked, duration_minutes, notes, created_at)
       VALUES (?, NULL, '', '', ?, 'ONLINE', 'Google Meet', ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?,
        ?, ?, 'STANDALONE', ?, ?, ?, ?, 'CODE_REQUIRED', 1, 0, 90, ?, ?)`
    )
    .run(
      s.id, s.title, s.start, s.end,
      s.state === 'LIVE' || s.state === 'COMPLETED' ? (s.start || now) : null,
      s.state === 'COMPLETED' ? (s.end || now) : null,
      s.owner, ownerName, ownerName,
      s.state === 'COMPLETED' ? 'CONFIRMED' : (s.state === 'LIVE' ? 'IN_PROGRESS' : 'SCHEDULED'),
      s.ws, s.owner, s.audience, s.state, s.group, s.code,
      'Dữ liệu demo Personal Teaching Mode', now
    );

  for (let i = 0; i < s.lessons.length; i++) {
    const lKey = s.lessons[i];
    const lid = lessonIds[lKey];
    const lDef = LESSON_DEFS.find((d) => d.key === lKey);
    const tStatus = s.state === 'COMPLETED' && i < 2 ? 'COMPLETED' : (s.state === 'LIVE' && i === 0 ? 'IN_PROGRESS' : 'PENDING');
    await db
      .prepare(
        `INSERT INTO session_content_items (id, session_id, item_type, lesson_id, lesson_version_number, title, duration_minutes, sort_order, teaching_status, visibility_status, created_by, created_at, updated_at)
         VALUES (?, ?, 'LESSON', ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(`${s.id}_ci_${i + 1}`, s.id, lid, lDef.title, lDef.dur, (i + 1) * 10, tStatus, s.state === 'LIVE' || s.state === 'COMPLETED' ? 'OPEN' : 'HIDDEN', s.owner, now, now);
    await db.prepare('UPDATE lessons SET usage_count = COALESCE(usage_count, 0) + 1 WHERE id = ?').run(lid);
  }
}

// 6. Seed realistic learning_activities for Learning Intelligence (no class_id!)
const skillsPool = [
  { key: 'toeic-p5-wf', skill: 'Word Formation', accuracy: 0.45, count: 16 },
  { key: 'toeic-p3', skill: 'TOEIC Part 3', accuracy: 0.55, count: 14 },
  { key: 'toeic-p5-tense', skill: 'Verb Tenses', accuracy: 0.85, count: 14 },
];
for (const sp of skillsPool) {
  for (let i = 0; i < sp.count; i++) {
    const idem = `pt_demo_la_${sp.key}_${i}`;
    const stuId = studentUserIds[i % 5];
    const isCorrect = i / sp.count < sp.accuracy ? 1 : 0;
    await db
      .prepare(
        `INSERT INTO learning_activities (id, idempotency_key, workspace_id, session_id, content_item_id, subject_class_id, lesson_id, lesson_version_number, student_group_id, user_id, guest_id, participant_key, subject_tag, skill_tag, topic_tag, activity_type, question_ref, is_correct, score, max_score, time_spent_sec, metadata_json, occurred_at)
         VALUES (?, ?, ?, 'pt_ses_done', NULL, NULL, ?, 1, 'pt_grp_650', ?, NULL, ?, 'TOEIC', ?, ?, 'QUIZ_ANSWER', ?, ?, ?, 1, ?, '{}', ?)
         ON CONFLICT (idempotency_key) DO NOTHING`
      )
      .run(
        rid('la'), idem, haWs.id, lessonIds[sp.key], stuId, `u:${stuId}`,
        sp.skill, sp.skill, `q_${i + 1}`, isCorrect, isCorrect, 18 + (i % 20), relIso(-3, 19, 10 + i)
      );
  }
}

console.log('[seed-personal-demo] Hoàn tất seed dữ liệu mẫu Personal Teaching:');
console.log(`  - GV 1 (Personal + Org): ha.personal@lmsplus.edu.vn / ${DEMO_PASSWORD}`);
console.log(`  - GV 2 (Personal only):  tuan.personal@lmsplus.edu.vn / ${DEMO_PASSWORD}`);
console.log(`  - ${LESSON_DEFS.length} bài giảng độc lập, ${STUDENT_NAMES.length} học viên, ${groupDefs.length} nhóm, ${sessionDefs.length} buổi học.`);
console.log('  - Mã tham gia buổi LIVE: LIVE77');
process.exit(0);
