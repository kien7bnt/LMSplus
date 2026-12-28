/**
 * LMSPLUS Personal Teaching — Flexible Sessions, Content Builder, Teaching Room & Join by Code/QR
 * (`backend/personal/sessions.mjs`)
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, text, tx } from '../teaching/http.mjs';
import { safeJson } from '../teaching/scope.mjs';
import { gradeQuestionResponse } from '../teaching/quizEngine.mjs';
import { ensurePersonalTeachingSchema } from './schema.mjs';
import { listUserWorkspaces, requireWorkspaceAccess, resolveActiveWorkspace } from './workspaces.mjs';
import { getLessonSnapshotBlocks } from './lessons.mjs';

const VALID_LIFECYCLE = ['DRAFT', 'UNSCHEDULED', 'SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED'];
const ALLOWED_TRANSITIONS = {
  DRAFT: ['UNSCHEDULED', 'SCHEDULED', 'LIVE', 'CANCELLED'],
  UNSCHEDULED: ['SCHEDULED', 'LIVE', 'CANCELLED'],
  SCHEDULED: ['UNSCHEDULED', 'LIVE', 'CANCELLED'],
  LIVE: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: ['DRAFT', 'UNSCHEDULED'],
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeJoinCode(len = 6) {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
}

async function generateUniqueJoinCode(db) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = makeJoinCode(6);
    const exists = await db
      .prepare("SELECT 1 FROM sessions WHERE UPPER(join_code) = ? AND COALESCE(lifecycle_status, '') NOT IN ('COMPLETED', 'CANCELLED')")
      .get(code);
    if (!exists) return code;
  }
  return makeJoinCode(8);
}

function stripAnswersFromBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  return blocks.map((b) => {
    const content = b?.content && typeof b.content === 'object' ? { ...b.content } : {};
    if (b.block_type === 'quiz' || b.block_type === 'review_question' || b.block_type === 'inline_mcq') {
      if (Array.isArray(content.questions)) {
        content.questions = content.questions.map((q) => {
          if (!q || typeof q !== 'object') return q;
          const cleanQ = { ...q };
          delete cleanQ.answer_key;
          delete cleanQ.correct_feedback;
          delete cleanQ.wrong_feedback;
          delete cleanQ.explanation;
          if (Array.isArray(cleanQ.options)) {
            cleanQ.options = cleanQ.options.map((opt) => {
              if (!opt || typeof opt !== 'object') return opt;
              const o = { ...opt };
              delete o.is_correct;
              return o;
            });
          }
          return cleanQ;
        });
      }
      if (Array.isArray(content.options)) {
        content.options = content.options.map((opt) => {
          if (!opt || typeof opt !== 'object') return opt;
          const o = { ...opt };
          delete o.is_correct;
          return o;
        });
      }
      delete content.answer_key;
      delete content.correct_index;
      delete content.correct_option_id;
    }
    return { ...b, content };
  });
}

function sessionDto(row, extra = {}) {
  return {
    id: row.session_id,
    session_id: row.session_id,
    workspace_id: row.workspace_id || null,
    owner_user_id: row.owner_user_id || null,
    context_type: row.context_type || (row.subject_class_id ? 'CLASS' : 'STANDALONE'),
    audience_type: row.audience_type || 'GROUP',
    lifecycle_status: row.lifecycle_status || row.session_status || 'UNSCHEDULED',
    subject_class_id: row.subject_class_id || null,
    student_group_id: row.student_group_id || null,
    group_name: extra.group_name || row.group_name || null,
    title: row.session_title,
    session_title: row.session_title,
    delivery_mode: row.delivery_mode || 'ONLINE',
    room_or_link: row.room_or_link || '',
    meeting_url: row.meeting_url || '',
    scheduled_start_at: row.scheduled_start_at || null,
    scheduled_end_at: row.scheduled_end_at || null,
    actual_start_at: row.actual_start_at || null,
    actual_end_at: row.actual_end_at || null,
    duration_minutes: Number(row.duration_minutes || 60),
    join_code: row.join_code || null,
    join_policy: row.join_policy || 'CODE_REQUIRED',
    allow_guest: Number(row.allow_guest ?? 1) === 1,
    is_locked: Number(row.is_locked ?? 0) === 1,
    post_session_access: row.post_session_access || 'AFTER_SESSION',
    post_session_access_until: row.post_session_access_until || null,
    active_content_item_id: row.active_content_item_id || null,
    notes: row.notes || '',
    source_session_id: row.source_session_id || null,
    instructor_name: row.actual_instructor_name || row.scheduled_instructor_name || '',
    items_count: Number(extra.items_count ?? row.items_count ?? 0),
    completed_items_count: Number(extra.completed_items_count ?? row.completed_items_count ?? 0),
    participants_count: Number(extra.participants_count ?? row.participants_count ?? 0),
    online_count: Number(extra.online_count ?? row.online_count ?? 0),
    planned_duration_minutes: Number(extra.planned_duration_minutes ?? row.planned_duration_minutes ?? row.duration_minutes ?? 0),
    created_at: row.created_at || null,
  };
}

async function requireStandaloneSessionAccess(db, user, sessionId, { requireManage = false } = {}) {
  await ensurePersonalTeachingSchema(db);
  const s = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(sessionId);
  if (!s) fail(404, 'SESSION_NOT_FOUND', 'Không tìm thấy buổi học.');
  if (s.workspace_id) {
    const ctx = await requireWorkspaceAccess(db, user, s.workspace_id, { requireManage });
    return { session: s, workspace: ctx.workspace, memberRole: ctx.memberRole };
  }
  if (s.owner_user_id && String(s.owner_user_id) === String(user.id)) {
    return { session: s, workspace: null, memberRole: 'OWNER' };
  }
  fail(403, 'SESSION_ACCESS_DENIED', 'Bạn không có quyền truy cập buổi học này.');
}

async function loadSessionContentItems(db, sessionId, { includeBlocks = false, stripAnswers = false } = {}) {
  const rows = await db
    .prepare(
      `SELECT sci.*, l.title AS lesson_live_title, l.published_version AS lesson_latest_version, l.thumbnail_url AS lesson_thumbnail
       FROM session_content_items sci
       LEFT JOIN lessons l ON l.id = sci.lesson_id
       WHERE sci.session_id = ?
       ORDER BY sci.sort_order, sci.created_at, sci.id`
    )
    .all(sessionId);
  const items = [];
  for (const r of rows) {
    let blocks = [];
    if (includeBlocks && r.lesson_id) {
      if (r.custom_blocks_override_json) {
        blocks = safeJson(r.custom_blocks_override_json, []);
      } else {
        blocks = await getLessonSnapshotBlocks(db, r.lesson_id, r.lesson_version_number);
      }
      if (stripAnswers) blocks = stripAnswersFromBlocks(blocks);
    }
    const rawContent = safeJson(r.content_json, {});
    const safeContent = stripAnswers ? stripAnswersFromBlocks([{ block_type: 'quiz', content: rawContent }])[0].content : rawContent;
    items.push({
      id: r.id,
      session_id: r.session_id,
      item_type: r.item_type,
      lesson_id: r.lesson_id || null,
      lesson_version_number: r.lesson_version_number || null,
      lesson_latest_version: r.lesson_latest_version ? Number(r.lesson_latest_version) : null,
      lesson_thumbnail: r.lesson_thumbnail || '',
      title: r.title,
      duration_minutes: Number(r.duration_minutes || 15),
      sort_order: Number(r.sort_order || 10),
      teaching_status: r.teaching_status || 'PENDING',
      visibility_status: r.visibility_status || 'HIDDEN',
      teacher_note: stripAnswers ? undefined : (r.teacher_note || ''),
      content: safeContent,
      moved_from_session_id: r.moved_from_session_id || null,
      ...(includeBlocks ? { blocks } : {}),
      created_at: r.created_at,
      updated_at: r.updated_at,
    });
  }
  return items;
}

function canLearnerViewContentAfterEnd(session) {
  const policy = session.post_session_access || 'AFTER_SESSION';
  if (policy === 'SESSION_ONLY') return false;
  if (policy === 'UNTIL_DATE' && session.post_session_access_until) {
    return Date.parse(session.post_session_access_until) >= Date.now();
  }
  return true;
}

export async function createFlexibleSessionCore(db, { workspace, user, body = {} }) {
  const mode = String(body.mode || body.lifecycle_status || 'UNSCHEDULED').toUpperCase();
  const validMode = VALID_LIFECYCLE.includes(mode) ? mode : 'UNSCHEDULED';
  const now = nowIso();

  // Optional idempotency guard against double click
  const idemKey = body.idempotency_key ? String(body.idempotency_key).trim() : '';
  if (idemKey) {
    const existing = await db
      .prepare('SELECT response_json FROM api_idempotency_keys WHERE idempotency_key = ? AND user_id = ?')
      .get(idemKey, user.id);
    if (existing?.response_json) {
      return { session: safeJson(existing.response_json, null), deduplicated: true };
    }
  }

  const defaultTitle =
    validMode === 'LIVE'
      ? `Buổi dạy nhanh · ${new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`
      : `Buổi học mới`;
  const title = (body.title && String(body.title).trim()) || defaultTitle;
  const audienceType = ['INDIVIDUAL', 'GROUP', 'WORKSHOP'].includes(String(body.audience_type || '').toUpperCase())
    ? String(body.audience_type).toUpperCase()
    : 'GROUP';
  const deliveryMode = ['OFFLINE', 'ONLINE', 'HYBRID'].includes(String(body.delivery_mode || '').toUpperCase())
    ? String(body.delivery_mode).toUpperCase()
    : 'ONLINE';
  const joinPolicy = ['INVITE_ONLY', 'CODE_REQUIRED', 'REQUEST_APPROVAL', 'OPEN'].includes(String(body.join_policy || '').toUpperCase())
    ? String(body.join_policy).toUpperCase()
    : 'CODE_REQUIRED';
  const allowGuest = body.allow_guest !== undefined ? (body.allow_guest ? 1 : 0) : 1;
  const postAccess = ['SESSION_ONLY', 'AFTER_SESSION', 'UNTIL_DATE', 'UNTIL_REVOKED'].includes(String(body.post_session_access || '').toUpperCase())
    ? String(body.post_session_access).toUpperCase()
    : 'AFTER_SESSION';
  const durationMinutes = Math.max(5, Math.min(600, Number(body.duration_minutes || 60) || 60));

  let scheduledStart = null;
  let scheduledEnd = null;
  if (body.scheduled_start_at) {
    scheduledStart = String(body.scheduled_start_at).trim();
    if (body.scheduled_end_at) {
      scheduledEnd = String(body.scheduled_end_at).trim();
    } else if (!Number.isNaN(Date.parse(scheduledStart))) {
      scheduledEnd = new Date(Date.parse(scheduledStart) + durationMinutes * 60000).toISOString();
    }
  }
  const finalStatus = validMode === 'SCHEDULED' && !scheduledStart ? 'UNSCHEDULED' : validMode;
  const actualStart = finalStatus === 'LIVE' ? now : null;
  const groupId = body.student_group_id ? String(body.student_group_id).trim() : null;
  const meetingUrl = body.meeting_url ? String(body.meeting_url).trim() : '';
  const roomOrLink = body.room_or_link ? String(body.room_or_link).trim() : meetingUrl;
  const notes = body.notes ? String(body.notes).trim() : '';

  const sessionId = `ses_p_${crypto.randomBytes(6).toString('hex')}`;
  const joinCode = await generateUniqueJoinCode(db);

  await tx(db, async () => {
    await db
      .prepare(
        `INSERT INTO sessions (
           session_id, subject_class_id, subject_class_code, subject_title, session_title,
           scheduled_start_at, scheduled_end_at, confirmation_deadline_at, actual_start_at, actual_end_at,
           scheduled_instructor_id, scheduled_instructor_name, actual_instructor_name,
           is_substitute_teaching, ta_names_json, confirmation_status,
           room_or_link, session_status, delivery_mode, teaching_content,
           live_status, live_started_at, created_by, created_at,
           workspace_id, owner_user_id, context_type, audience_type, lifecycle_status,
           student_group_id, join_code, join_policy, allow_guest, is_locked,
           post_session_access, post_session_access_until, duration_minutes,
           meeting_url, notes, source_session_id
         ) VALUES (
           ?, NULL, '', '', ?,
           ?, ?, NULL, ?, NULL,
           ?, ?, ?,
           0, '[]', 'CONFIRMED',
           ?, ?, ?, '',
           ?, ?, ?, ?,
           ?, ?, 'STANDALONE', ?, ?,
           ?, ?, ?, ?, 0,
           ?, ?, ?,
           ?, ?, ?
         )`
      )
      .run(
        sessionId, title,
        scheduledStart, scheduledEnd, actualStart,
        user.id, user.full_name || '', user.full_name || '',
        roomOrLink, finalStatus === 'CANCELLED' ? 'CANCELLED' : (finalStatus === 'COMPLETED' ? 'COMPLETED' : 'SCHEDULED'), deliveryMode,
        finalStatus === 'LIVE' ? 'LIVE' : (finalStatus === 'COMPLETED' ? 'ENDED' : 'NOT_STARTED'), actualStart, user.id, now,
        workspace.id, user.id, audienceType, finalStatus,
        groupId, joinCode, joinPolicy, allowGuest,
        postAccess, body.post_session_access_until || null, durationMinutes,
        meetingUrl, notes, body.source_session_id || null
      );

    // Add initial lesson(s) if provided
    const lessonIds = Array.isArray(body.lesson_ids)
      ? body.lesson_ids.filter(Boolean)
      : (body.lesson_id ? [body.lesson_id] : []);
    let sort = 10;
    for (const lid of lessonIds) {
      const l = await db.prepare('SELECT id, title, duration_minutes, published_version FROM lessons WHERE id = ?').get(String(lid));
      if (!l) continue;
      const itemId = `sci_${crypto.randomBytes(5).toString('hex')}`;
      await db
        .prepare(
          `INSERT INTO session_content_items (
             id, session_id, item_type, lesson_id, lesson_version_number, title, duration_minutes, sort_order,
             teaching_status, visibility_status, created_by, created_at, updated_at
           ) VALUES (?, ?, 'LESSON', ?, ?, ?, ?, ?, 'PENDING', 'HIDDEN', ?, ?, ?)`
        )
        .run(itemId, sessionId, l.id, Number(l.published_version || 0) || null, l.title, Number(l.duration_minutes || 20), sort, user.id, now, now);
      await db.prepare('UPDATE lessons SET usage_count = COALESCE(usage_count, 0) + 1 WHERE id = ?').run(l.id);
      if (sort === 10) {
        await db.prepare('UPDATE sessions SET active_content_item_id = ? WHERE session_id = ?').run(itemId, sessionId);
      }
      sort += 10;
    }

    // Add explicit students / group members
    if (groupId) {
      const members = await db.prepare('SELECT * FROM student_group_members WHERE group_id = ?').all(groupId);
      for (const m of members) {
        const pKey = m.user_id ? `u:${m.user_id}` : `m:${m.id}`;
        await db
          .prepare(
            `INSERT INTO session_participants (
               id, session_id, user_id, guest_id, participant_key, display_name,
               participant_role, join_method, status, attendance_status, is_online, created_at, updated_at
             ) VALUES (?, ?, ?, NULL, ?, ?, 'STUDENT', 'INVITE', 'APPROVED', 'NOT_MARKED', 0, ?, ?)
             ON CONFLICT (session_id, participant_key) DO NOTHING`
          )
          .run(`sp_${crypto.randomBytes(5).toString('hex')}`, sessionId, m.user_id || null, pKey, m.display_name, now, now);
      }
    }
    if (Array.isArray(body.student_ids)) {
      for (const sid of body.student_ids) {
        const u = await db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(String(sid));
        if (!u) continue;
        await db
          .prepare(
            `INSERT INTO session_participants (
               id, session_id, user_id, guest_id, participant_key, display_name,
               participant_role, join_method, status, attendance_status, is_online, created_at, updated_at
             ) VALUES (?, ?, ?, NULL, ?, ?, 'STUDENT', 'INVITE', 'APPROVED', 'NOT_MARKED', 0, ?, ?)
             ON CONFLICT (session_id, participant_key) DO NOTHING`
          )
          .run(`sp_${crypto.randomBytes(5).toString('hex')}`, sessionId, u.id, `u:${u.id}`, u.full_name || 'Học viên', now, now);
      }
    }
    if (idemKey) {
      const createdRow = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(sessionId);
      await db
        .prepare('INSERT INTO api_idempotency_keys (idempotency_key, user_id, endpoint, response_json, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
        .run(idemKey, user.id, 'POST /personal/sessions', JSON.stringify(sessionDto(createdRow)), now);
    }
  });

  const row = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(sessionId);
  return { session: sessionDto(row, { items_count: (Array.isArray(body.lesson_ids) ? body.lesson_ids.length : (body.lesson_id ? 1 : 0)) }), deduplicated: false };
}

export function registerPersonalSessionRoutes(route) {
  // List flexible sessions
  route('GET', '/personal/sessions', async ({ req, db, user, url }) => {
    const allWorkspaces = url.searchParams.get('all_workspaces') === '1';
    const statusFilter = (url.searchParams.get('lifecycle_status') || '').trim().toUpperCase();
    const audienceFilter = (url.searchParams.get('audience_type') || '').trim().toUpperCase();
    const groupFilter = (url.searchParams.get('group_id') || '').trim();
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const from = (url.searchParams.get('from') || '').trim();
    const to = (url.searchParams.get('to') || '').trim();

    let rows = [];
    if (allWorkspaces) {
      const wsList = await listUserWorkspaces(db, user);
      const wsIds = wsList.map((w) => w.id);
      if (wsIds.length === 0) return { items: [] };
      const ph = wsIds.map(() => '?').join(',');
      rows = await db
        .prepare(
          `SELECT s.*, g.name AS group_name,
                  (SELECT COUNT(*) FROM session_content_items sci WHERE sci.session_id = s.session_id) AS items_count,
                  (SELECT COUNT(*) FROM session_content_items sci WHERE sci.session_id = s.session_id AND sci.teaching_status = 'COMPLETED') AS completed_items_count,
                  (SELECT COALESCE(SUM(sci.duration_minutes), s.duration_minutes) FROM session_content_items sci WHERE sci.session_id = s.session_id) AS planned_duration_minutes,
                  (SELECT COUNT(*) FROM session_participants sp WHERE sp.session_id = s.session_id AND sp.status = 'APPROVED' AND sp.participant_role IN ('STUDENT','GUEST')) AS participants_count,
                  (SELECT COUNT(*) FROM session_participants sp WHERE sp.session_id = s.session_id AND sp.is_online = 1 AND sp.status = 'APPROVED') AS online_count
           FROM sessions s
           LEFT JOIN student_groups g ON g.id = s.student_group_id
           WHERE s.context_type = 'STANDALONE' AND s.workspace_id IN (${ph})
           ORDER BY COALESCE(s.actual_start_at, s.scheduled_start_at, s.created_at) DESC`
        )
        .all(...wsIds);
    } else {
      const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
      rows = await db
        .prepare(
          `SELECT s.*, g.name AS group_name,
                  (SELECT COUNT(*) FROM session_content_items sci WHERE sci.session_id = s.session_id) AS items_count,
                  (SELECT COUNT(*) FROM session_content_items sci WHERE sci.session_id = s.session_id AND sci.teaching_status = 'COMPLETED') AS completed_items_count,
                  (SELECT COALESCE(SUM(sci.duration_minutes), s.duration_minutes) FROM session_content_items sci WHERE sci.session_id = s.session_id) AS planned_duration_minutes,
                  (SELECT COUNT(*) FROM session_participants sp WHERE sp.session_id = s.session_id AND sp.status = 'APPROVED' AND sp.participant_role IN ('STUDENT','GUEST')) AS participants_count,
                  (SELECT COUNT(*) FROM session_participants sp WHERE sp.session_id = s.session_id AND sp.is_online = 1 AND sp.status = 'APPROVED') AS online_count
           FROM sessions s
           LEFT JOIN student_groups g ON g.id = s.student_group_id
           WHERE s.context_type = 'STANDALONE' AND s.workspace_id = ?
           ORDER BY COALESCE(s.actual_start_at, s.scheduled_start_at, s.created_at) DESC`
        )
        .all(workspace.id);
    }

    let items = rows.map((r) => sessionDto(r));
    if (statusFilter && VALID_LIFECYCLE.includes(statusFilter)) items = items.filter((i) => i.lifecycle_status === statusFilter);
    if (audienceFilter) items = items.filter((i) => i.audience_type === audienceFilter);
    if (groupFilter) items = items.filter((i) => i.student_group_id === groupFilter);
    if (from) items = items.filter((i) => i.scheduled_start_at && i.scheduled_start_at.slice(0, 10) >= from);
    if (to) items = items.filter((i) => i.scheduled_start_at && i.scheduled_start_at.slice(0, 10) <= to);
    if (q) items = items.filter((i) => `${i.title} ${i.join_code || ''} ${i.group_name || ''}`.toLowerCase().includes(q));

    return { items, total: items.length };
  });

  // Quick instant live session (0 required fields)
  route('POST', '/personal/sessions/instant', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const { session, deduplicated } = await createFlexibleSessionCore(db, {
      workspace,
      user,
      body: { ...(body || {}), mode: 'LIVE' },
    });
    return [deduplicated ? 200 : 201, { session, deduplicated }];
  });

  route('POST', '/personal/sessions', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const { session, deduplicated } = await createFlexibleSessionCore(db, { workspace, user, body: body || {} });
    return [deduplicated ? 200 : 201, { session, deduplicated }];
  });

  // Teaching Room full snapshot (teacher)
  route('GET', '/personal/sessions/:id', async ({ db, user, params }) => {
    const { session, memberRole } = await requireStandaloneSessionAccess(db, user, params.id);
    const [contentItems, participants, notes, progressRows, group] = await Promise.all([
      loadSessionContentItems(db, session.session_id, { includeBlocks: true, stripAnswers: false }),
      db
        .prepare(
          `SELECT * FROM session_participants
           WHERE session_id = ?
           ORDER BY CASE status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 ELSE 2 END, display_name`
        )
        .all(session.session_id),
      db
        .prepare('SELECT * FROM session_notes WHERE session_id = ? ORDER BY created_at DESC')
        .all(session.session_id),
      db
        .prepare('SELECT * FROM session_content_progress WHERE session_id = ? ORDER BY updated_at DESC')
        .all(session.session_id),
      session.student_group_id ? db.prepare('SELECT id, name FROM student_groups WHERE id = ?').get(session.student_group_id) : Promise.resolve(null),
    ]);
    return {
      session: sessionDto(session, {
        group_name: group?.name || null,
        items_count: contentItems.length,
        completed_items_count: contentItems.filter((i) => i.teaching_status === 'COMPLETED').length,
        planned_duration_minutes: contentItems.reduce((s, i) => s + Number(i.duration_minutes || 0), 0),
        participants_count: participants.filter((p) => p.status === 'APPROVED').length,
        online_count: participants.filter((p) => p.status === 'APPROVED' && Number(p.is_online) === 1).length,
      }),
      content_items: contentItems,
      participants: participants.map((p) => ({ ...p, is_online: Number(p.is_online) === 1 })),
      notes,
      progress: progressRows,
      capabilities: { can_manage: ['OWNER', 'ADMIN', 'TEACHER'].includes(memberRole) },
    };
  });

  route('PATCH', '/personal/sessions/:id', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const title = body.title !== undefined ? text(body, 'title', { required: true, max: 200, label: 'tên buổi học' }) : session.session_title;
    const audienceType = body.audience_type !== undefined
      ? oneOf(body, 'audience_type', ['INDIVIDUAL', 'GROUP', 'WORKSHOP'], { fallback: session.audience_type || 'GROUP', label: 'đối tượng' })
      : (session.audience_type || 'GROUP');
    const deliveryMode = body.delivery_mode !== undefined
      ? oneOf(body, 'delivery_mode', ['OFFLINE', 'ONLINE', 'HYBRID'], { fallback: session.delivery_mode || 'ONLINE', label: 'hình thức' })
      : (session.delivery_mode || 'ONLINE');
    const joinPolicy = body.join_policy !== undefined
      ? oneOf(body, 'join_policy', ['INVITE_ONLY', 'CODE_REQUIRED', 'REQUEST_APPROVAL', 'OPEN'], { fallback: session.join_policy || 'CODE_REQUIRED', label: 'chính sách tham gia' })
      : (session.join_policy || 'CODE_REQUIRED');
    const allowGuest = body.allow_guest !== undefined ? (body.allow_guest ? 1 : 0) : Number(session.allow_guest ?? 1);
    const isLocked = body.is_locked !== undefined ? (body.is_locked ? 1 : 0) : Number(session.is_locked ?? 0);
    const postAccess = body.post_session_access !== undefined
      ? oneOf(body, 'post_session_access', ['SESSION_ONLY', 'AFTER_SESSION', 'UNTIL_DATE', 'UNTIL_REVOKED'], { fallback: session.post_session_access || 'AFTER_SESSION', label: 'quyền xem lại' })
      : (session.post_session_access || 'AFTER_SESSION');
    const postUntil = body.post_session_access_until !== undefined ? (body.post_session_access_until || null) : (session.post_session_access_until || null);
    const duration = body.duration_minutes !== undefined ? Math.max(5, Math.min(600, Number(body.duration_minutes) || 60)) : Number(session.duration_minutes || 60);
    const meetingUrl = body.meeting_url !== undefined ? String(body.meeting_url || '').trim() : (session.meeting_url || '');
    const roomOrLink = body.room_or_link !== undefined ? String(body.room_or_link || '').trim() : (session.room_or_link || meetingUrl);
    const notes = body.notes !== undefined ? String(body.notes || '').trim() : (session.notes || '');
    let scheduledStart = body.scheduled_start_at !== undefined ? (body.scheduled_start_at || null) : (session.scheduled_start_at || null);
    let scheduledEnd = body.scheduled_end_at !== undefined ? (body.scheduled_end_at || null) : (session.scheduled_end_at || null);
    if (scheduledStart && !scheduledEnd && !Number.isNaN(Date.parse(scheduledStart))) {
      scheduledEnd = new Date(Date.parse(scheduledStart) + duration * 60000).toISOString();
    }
    const nextCode = body.regenerate_join_code ? await generateUniqueJoinCode(db) : session.join_code;

    // Auto switch UNSCHEDULED <-> SCHEDULED only when changing schedule explicitly without breaking LIVE/COMPLETED
    let nextStatus = session.lifecycle_status || 'UNSCHEDULED';
    if (body.scheduled_start_at !== undefined && ['UNSCHEDULED', 'DRAFT', 'SCHEDULED'].includes(nextStatus)) {
      nextStatus = scheduledStart ? 'SCHEDULED' : 'UNSCHEDULED';
    }

    await db
      .prepare(
        `UPDATE sessions SET
           session_title = ?, audience_type = ?, delivery_mode = ?, join_policy = ?, allow_guest = ?,
           is_locked = ?, post_session_access = ?, post_session_access_until = ?, duration_minutes = ?,
           meeting_url = ?, room_or_link = ?, notes = ?, scheduled_start_at = ?, scheduled_end_at = ?,
           join_code = ?, lifecycle_status = ?
         WHERE session_id = ?`
      )
      .run(title, audienceType, deliveryMode, joinPolicy, allowGuest, isLocked, postAccess, postUntil, duration, meetingUrl, roomOrLink, notes, scheduledStart, scheduledEnd, nextCode, nextStatus, session.session_id);

    const updated = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(session.session_id);
    return { session: sessionDto(updated) };
  });

  // Strict state transition endpoint
  route('POST', '/personal/sessions/:id/transition', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const current = session.lifecycle_status || 'UNSCHEDULED';
    const target = oneOf(body, 'target_status', VALID_LIFECYCLE, { required: true, label: 'trạng thái đích' });
    if (current === target) return { session: sessionDto(session) };
    if (!ALLOWED_TRANSITIONS[current]?.includes(target)) {
      fail(409, 'INVALID_SESSION_TRANSITION', `Không thể chuyển buổi học từ "${current}" sang "${target}".`);
    }
    const now = nowIso();
    let actualStart = session.actual_start_at || null;
    let actualEnd = session.actual_end_at || null;
    let scheduledStart = body.scheduled_start_at !== undefined ? (body.scheduled_start_at || null) : (session.scheduled_start_at || null);
    let scheduledEnd = body.scheduled_end_at !== undefined ? (body.scheduled_end_at || null) : (session.scheduled_end_at || null);
    if (target === 'LIVE' && !actualStart) actualStart = now;
    if (target === 'COMPLETED') actualEnd = now;
    if (target === 'UNSCHEDULED') {
      scheduledStart = null;
      scheduledEnd = null;
    }
    if (target === 'SCHEDULED' && !scheduledStart) {
      fail(422, 'SCHEDULE_TIME_REQUIRED', 'Vui lòng chọn ngày giờ bắt đầu khi lên lịch buổi học.');
    }
    const liveStatus = target === 'LIVE' ? 'LIVE' : (target === 'COMPLETED' ? 'ENDED' : (session.live_status || 'NOT_STARTED'));
    const sessionStatus = target === 'CANCELLED' ? 'CANCELLED' : (target === 'COMPLETED' ? 'COMPLETED' : 'SCHEDULED');

    await db
      .prepare(
        `UPDATE sessions SET
           lifecycle_status = ?, session_status = ?, live_status = ?,
           actual_start_at = ?, actual_end_at = ?, live_started_at = ?, live_ended_at = ?,
           scheduled_start_at = ?, scheduled_end_at = ?
         WHERE session_id = ?`
      )
      .run(target, sessionStatus, liveStatus, actualStart, actualEnd, actualStart, actualEnd, scheduledStart, scheduledEnd, session.session_id);

    const updated = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(session.session_id);
    const unfinished = target === 'COMPLETED'
      ? await db
          .prepare("SELECT id, title, item_type, teaching_status, duration_minutes FROM session_content_items WHERE session_id = ? AND teaching_status IN ('PENDING','IN_PROGRESS','DEFERRED') ORDER BY sort_order")
          .all(session.session_id)
      : [];
    return { session: sessionDto(updated), unfinished_items: unfinished };
  });

  // Clone session plan (never copies results/attendance/old join code!)
  route('POST', '/personal/sessions/:id/clone', async ({ db, user, params, body }) => {
    const { session, workspace } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const copyItems = body?.copy_items !== false;
    const copyStudents = Boolean(body?.copy_students);
    const copyNotes = Boolean(body?.copy_notes);
    const created = await createFlexibleSessionCore(db, {
      workspace,
      user,
      body: {
        title: body?.title || `${session.session_title} (Bản sao)`,
        mode: body?.scheduled_start_at ? 'SCHEDULED' : 'UNSCHEDULED',
        scheduled_start_at: body?.scheduled_start_at || null,
        duration_minutes: session.duration_minutes || 60,
        audience_type: session.audience_type,
        delivery_mode: session.delivery_mode,
        join_policy: session.join_policy,
        allow_guest: Number(session.allow_guest ?? 1) === 1,
        notes: copyNotes ? (session.notes || '') : '',
        source_session_id: session.session_id,
      },
    });
    const newId = created.session.session_id;
    const now = nowIso();
    if (copyItems) {
      const items = await db.prepare('SELECT * FROM session_content_items WHERE session_id = ? ORDER BY sort_order').all(session.session_id);
      for (const it of items) {
        await db
          .prepare(
            `INSERT INTO session_content_items (
               id, session_id, item_type, lesson_id, lesson_version_number, title, duration_minutes, sort_order,
               teaching_status, visibility_status, teacher_note, content_json, created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 'HIDDEN', ?, ?, ?, ?, ?)`
          )
          .run(`sci_${crypto.randomBytes(5).toString('hex')}`, newId, it.item_type, it.lesson_id, it.lesson_version_number, it.title, it.duration_minutes, it.sort_order, copyNotes ? it.teacher_note : '', it.content_json || '{}', user.id, now, now);
      }
    }
    if (copyStudents) {
      const parts = await db.prepare("SELECT * FROM session_participants WHERE session_id = ? AND status = 'APPROVED' AND participant_role = 'STUDENT'").all(session.session_id);
      for (const p of parts) {
        await db
          .prepare(
            `INSERT INTO session_participants (
               id, session_id, user_id, guest_id, participant_key, display_name,
               participant_role, join_method, status, attendance_status, is_online, created_at, updated_at
             ) VALUES (?, ?, ?, NULL, ?, ?, 'STUDENT', 'INVITE', 'APPROVED', 'NOT_MARKED', 0, ?, ?)
             ON CONFLICT (session_id, participant_key) DO NOTHING`
          )
          .run(`sp_${crypto.randomBytes(5).toString('hex')}`, newId, p.user_id, p.participant_key, p.display_name, now, now);
      }
    }
    return [201, { session: created.session }];
  });

  // ---------------- Session Content Builder ----------------
  route('POST', '/personal/sessions/:id/items', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const maxRow = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM session_content_items WHERE session_id = ?').get(session.session_id);
    let sort = Number(maxRow?.m || 0) + 10;
    const now = nowIso();
    const added = [];

    const incoming = Array.isArray(body?.items) ? body.items : [body];
    await tx(db, async () => {
      for (const raw of incoming) {
        if (!raw || typeof raw !== 'object') continue;
        const lessonId = raw.lesson_id ? String(raw.lesson_id).trim() : null;
        let itemType = raw.item_type ? String(raw.item_type).toUpperCase() : (lessonId ? 'LESSON' : 'ACTIVITY');
        if (!['LESSON', 'QUIZ', 'ASSIGNMENT', 'EXAM', 'VIDEO', 'DOCUMENT', 'LINK', 'NOTE', 'ACTIVITY'].includes(itemType)) {
          itemType = 'ACTIVITY';
        }
        let title = raw.title ? String(raw.title).trim() : '';
        let duration = Math.max(1, Math.min(300, Number(raw.duration_minutes || 15) || 15));
        let versionNumber = null;

        if (lessonId) {
          const l = await db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
          if (!l) fail(404, 'LESSON_NOT_FOUND', 'Không tìm thấy bài giảng.');
          if (!title) title = l.title;
          if (!raw.duration_minutes) duration = Number(l.duration_minutes || 20);
          versionNumber = Number(l.published_version || 0) || null;
          await db.prepare('UPDATE lessons SET usage_count = COALESCE(usage_count, 0) + 1 WHERE id = ?').run(l.id);
        }
        if (!title) title = 'Hoạt động giảng dạy';

        const id = `sci_${crypto.randomBytes(5).toString('hex')}`;
        await db
          .prepare(
            `INSERT INTO session_content_items (
               id, session_id, item_type, lesson_id, lesson_version_number, title, duration_minutes, sort_order,
               teaching_status, visibility_status, teacher_note, content_json, created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?, ?)`
          )
          .run(id, session.session_id, itemType, lessonId, versionNumber, title, duration, sort, raw.visibility_status === 'OPEN' ? 'OPEN' : 'HIDDEN', String(raw.teacher_note || ''), JSON.stringify(raw.content || {}), user.id, now, now);
        added.push(id);
        sort += 10;
      }
      if (!session.active_content_item_id && added[0]) {
        await db.prepare('UPDATE sessions SET active_content_item_id = ? WHERE session_id = ?').run(added[0], session.session_id);
      }
    });

    const items = await loadSessionContentItems(db, session.session_id, { includeBlocks: false });
    return [201, { added_ids: added, items }];
  });

  route('PUT', '/personal/sessions/:id/items/reorder', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const orderedIds = Array.isArray(body?.item_ids) ? body.item_ids.map(String) : [];
    const now = nowIso();
    await tx(db, async () => {
      for (let i = 0; i < orderedIds.length; i++) {
        await db
          .prepare('UPDATE session_content_items SET sort_order = ?, updated_at = ? WHERE id = ? AND session_id = ?')
          .run((i + 1) * 10, now, orderedIds[i], session.session_id);
      }
    });
    return { items: await loadSessionContentItems(db, session.session_id, { includeBlocks: false }) };
  });

  route('PATCH', '/personal/sessions/:id/items/:itemId', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const item = await db.prepare('SELECT * FROM session_content_items WHERE id = ? AND session_id = ?').get(params.itemId, session.session_id);
    if (!item) fail(404, 'ITEM_NOT_FOUND', 'Không tìm thấy nội dung trong buổi học.');
    const title = body.title !== undefined ? text(body, 'title', { required: true, max: 200, label: 'tiêu đề' }) : item.title;
    const duration = body.duration_minutes !== undefined ? Math.max(1, Math.min(300, Number(body.duration_minutes) || 15)) : Number(item.duration_minutes || 15);
    const tStatus = body.teaching_status !== undefined
      ? oneOf(body, 'teaching_status', ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED', 'DEFERRED'], { fallback: item.teaching_status, label: 'trạng thái giảng dạy' })
      : item.teaching_status;
    const vStatus = body.visibility_status !== undefined
      ? oneOf(body, 'visibility_status', ['HIDDEN', 'OPEN', 'CLOSED'], { fallback: item.visibility_status, label: 'trạng thái hiển thị' })
      : item.visibility_status;
    const note = body.teacher_note !== undefined ? String(body.teacher_note || '') : (item.teacher_note || '');
    const contentJson = body.content !== undefined ? JSON.stringify(body.content || {}) : (item.content_json || '{}');

    await db
      .prepare(
        `UPDATE session_content_items
         SET title = ?, duration_minutes = ?, teaching_status = ?, visibility_status = ?, teacher_note = ?, content_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(title, duration, tStatus, vStatus, note, contentJson, nowIso(), item.id);
    return { item: await db.prepare('SELECT * FROM session_content_items WHERE id = ?').get(item.id) };
  });

  route('DELETE', '/personal/sessions/:id/items/:itemId', async ({ db, user, params }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const used = await db.prepare('SELECT COUNT(*) AS n FROM session_content_progress WHERE content_item_id = ?').get(params.itemId);
    if (Number(used?.n || 0) > 0) {
      fail(409, 'ITEM_HAS_RESULTS', 'Không thể xóa nội dung đã phát sinh kết quả học tập. Hãy ẩn hoặc đánh dấu bỏ qua.');
    }
    await db.prepare('DELETE FROM session_content_items WHERE id = ? AND session_id = ?').run(params.itemId, session.session_id);
    return { deleted_id: params.itemId };
  });

  route('POST', '/personal/sessions/:id/active-item', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const itemId = body?.content_item_id ? String(body.content_item_id).trim() : null;
    if (itemId) {
      const exists = await db.prepare('SELECT id FROM session_content_items WHERE id = ? AND session_id = ?').get(itemId, session.session_id);
      if (!exists) fail(404, 'ITEM_NOT_FOUND', 'Không tìm thấy nội dung.');
      await db.prepare("UPDATE session_content_items SET teaching_status = 'IN_PROGRESS', updated_at = ? WHERE id = ? AND teaching_status = 'PENDING'").run(nowIso(), itemId);
    }
    await db.prepare('UPDATE sessions SET active_content_item_id = ? WHERE session_id = ?').run(itemId, session.session_id);
    return { active_content_item_id: itemId };
  });

  // Carry-over unfinished items (idempotent!)
  route('POST', '/personal/sessions/:id/carry-over', async ({ db, user, params, body }) => {
    const { session, workspace } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const itemIds = Array.isArray(body?.item_ids) ? body.item_ids.map(String) : [];
    if (itemIds.length === 0) fail(422, 'NO_ITEMS', 'Vui lòng chọn ít nhất một nội dung cần chuyển.');
    let targetSessionId = body?.target_session_id ? String(body.target_session_id).trim() : null;

    if (!targetSessionId) {
      const created = await createFlexibleSessionCore(db, {
        workspace,
        user,
        body: {
          title: body?.new_session_title || `Tiếp theo: ${session.session_title}`,
          mode: body?.scheduled_start_at ? 'SCHEDULED' : 'UNSCHEDULED',
          scheduled_start_at: body?.scheduled_start_at || null,
          student_group_id: session.student_group_id || null,
          audience_type: session.audience_type,
          source_session_id: session.session_id,
        },
      });
      targetSessionId = created.session.session_id;
    } else {
      await requireStandaloneSessionAccess(db, user, targetSessionId, { requireManage: true });
    }

    const now = nowIso();
    let moved = 0;
    let skipped = 0;
    await tx(db, async () => {
      const maxSortRow = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM session_content_items WHERE session_id = ?').get(targetSessionId);
      let sort = Number(maxSortRow?.m || 0) + 10;
      for (const iid of itemIds) {
        const src = await db.prepare('SELECT * FROM session_content_items WHERE id = ? AND session_id = ?').get(iid, session.session_id);
        if (!src) continue;
        // Idempotency: prevent duplicate carry-over of same lesson/title from same source session
        const dup = await db
          .prepare(
            `SELECT 1 FROM session_content_items
             WHERE session_id = ? AND moved_from_session_id = ? AND COALESCE(lesson_id, title) = ?`
          )
          .get(targetSessionId, session.session_id, src.lesson_id || src.title);
        if (dup) { skipped++; continue; }
        await db
          .prepare(
            `INSERT INTO session_content_items (
               id, session_id, item_type, lesson_id, lesson_version_number, title, duration_minutes, sort_order,
               teaching_status, visibility_status, teacher_note, content_json, moved_from_session_id, created_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 'HIDDEN', ?, ?, ?, ?, ?, ?)`
          )
          .run(`sci_${crypto.randomBytes(5).toString('hex')}`, targetSessionId, src.item_type, src.lesson_id, src.lesson_version_number, src.title, src.duration_minutes, sort, src.teacher_note || '', src.content_json || '{}', session.session_id, user.id, now, now);
        await db.prepare("UPDATE session_content_items SET teaching_status = 'DEFERRED', updated_at = ? WHERE id = ?").run(now, src.id);
        sort += 10;
        moved++;
      }
    });

    return { target_session_id: targetSessionId, moved_count: moved, skipped_count: skipped };
  });

  // ---------------- Participants & Attendance ----------------
  route('POST', '/personal/sessions/:id/participants', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const displayName = text(body, 'display_name', { required: true, max: 120, label: 'tên học viên' });
    const userId = body.user_id ? String(body.user_id).trim() : null;
    const pKey = userId ? `u:${userId}` : `d:${crypto.randomBytes(4).toString('hex')}`;
    const now = nowIso();
    const id = `sp_${crypto.randomBytes(5).toString('hex')}`;
    await db
      .prepare(
        `INSERT INTO session_participants (
           id, session_id, user_id, guest_id, participant_key, display_name,
           participant_role, join_method, status, attendance_status, is_online, created_at, updated_at
         ) VALUES (?, ?, ?, NULL, ?, ?, 'STUDENT', 'DIRECT', 'APPROVED', 'NOT_MARKED', 0, ?, ?)
         ON CONFLICT (session_id, participant_key) DO NOTHING`
      )
      .run(id, session.session_id, userId, pKey, displayName, now, now);
    return [201, { id, display_name: displayName }];
  });

  route('PATCH', '/personal/sessions/:id/participants/:pid', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const p = await db.prepare('SELECT * FROM session_participants WHERE id = ? AND session_id = ?').get(params.pid, session.session_id);
    if (!p) fail(404, 'PARTICIPANT_NOT_FOUND', 'Không tìm thấy học viên trong buổi học.');
    const status = body.status !== undefined
      ? oneOf(body, 'status', ['PENDING', 'APPROVED', 'REJECTED', 'REMOVED', 'LEFT'], { fallback: p.status, label: 'trạng thái' })
      : p.status;
    const attendance = body.attendance_status !== undefined
      ? oneOf(body, 'attendance_status', ['NOT_MARKED', 'PRESENT', 'LATE', 'ABSENT', 'EXCUSED'], { fallback: p.attendance_status, label: 'điểm danh' })
      : p.attendance_status;
    const linkedUserId = body.linked_user_id !== undefined ? (body.linked_user_id || null) : (p.linked_user_id || null);
    await db
      .prepare('UPDATE session_participants SET status = ?, attendance_status = ?, linked_user_id = ?, is_online = CASE WHEN ? IN (\'REJECTED\',\'REMOVED\',\'LEFT\') THEN 0 ELSE is_online END, updated_at = ? WHERE id = ?')
      .run(status, attendance, linkedUserId, status, nowIso(), p.id);
    return { participant: await db.prepare('SELECT * FROM session_participants WHERE id = ?').get(p.id) };
  });

  route('POST', '/personal/sessions/:id/notes', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const bodyText = text(body, 'body', { required: true, max: 4000, label: 'nội dung ghi chú' });
    const noteType = oneOf(body, 'note_type', ['PRIVATE_TEACHER', 'SHARED_SUMMARY'], { fallback: 'PRIVATE_TEACHER', label: 'loại ghi chú' });
    const studentId = body.student_id ? String(body.student_id).trim() : null;
    const id = `sn_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await db
      .prepare('INSERT INTO session_notes (id, session_id, author_id, student_id, note_type, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, session.session_id, user.id, studentId, noteType, bodyText, now, now);
    return [201, await db.prepare('SELECT * FROM session_notes WHERE id = ?').get(id)];
  });

  route('POST', '/personal/sessions/:id/invitations', async ({ db, user, params, body }) => {
    const { session } = await requireStandaloneSessionAccess(db, user, params.id, { requireManage: true });
    const token = crypto.randomBytes(12).toString('base64url');
    const id = `sinv_${crypto.randomBytes(5).toString('hex')}`;
    await db
      .prepare('INSERT INTO session_invitations (id, session_id, invite_token, target_email, target_user_id, status, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, \'ACTIVE\', ?, ?, ?)')
      .run(id, session.session_id, token, body.email || null, body.user_id || null, body.expires_at || null, user.id, nowIso());
    return [201, { id, invite_token: token, join_code: session.join_code, join_path: `/join/${session.join_code}?invite=${token}` }];
  });

  // ---------------- Join by Code / QR / Guest (handled cleanly via public/optional-auth route helper) ----------------
  route('GET', '/sessions/join/:code', async ({ db, params }) => {
    await ensurePersonalTeachingSchema(db);
    const code = String(params.code || '').trim().toUpperCase();
    const s = await db.prepare('SELECT * FROM sessions WHERE UPPER(join_code) = ? ORDER BY created_at DESC LIMIT 1').get(code);
    if (!s) fail(404, 'SESSION_NOT_FOUND', 'Không tìm thấy buổi học với mã này.');
    return {
      session_id: s.session_id,
      title: s.session_title,
      instructor_name: s.actual_instructor_name || s.scheduled_instructor_name || 'Giáo viên',
      lifecycle_status: s.lifecycle_status || 'UNSCHEDULED',
      join_policy: s.join_policy || 'CODE_REQUIRED',
      allow_guest: Number(s.allow_guest ?? 1) === 1,
      is_locked: Number(s.is_locked ?? 0) === 1,
      scheduled_start_at: s.scheduled_start_at || null,
      delivery_mode: s.delivery_mode || 'ONLINE',
    };
  });

  route('POST', '/sessions/join/:code', async ({ db, user, params, body }) => {
    await ensurePersonalTeachingSchema(db);
    const code = String(params.code || '').trim().toUpperCase();
    const s = await db.prepare('SELECT * FROM sessions WHERE UPPER(join_code) = ? ORDER BY created_at DESC LIMIT 1').get(code);
    if (!s) fail(404, 'SESSION_NOT_FOUND', 'Không tìm thấy buổi học với mã này.');
    if (['CANCELLED'].includes(s.lifecycle_status)) fail(410, 'SESSION_CANCELLED', 'Buổi học này đã bị hủy.');
    if (Number(s.is_locked ?? 0) === 1) fail(423, 'SESSION_LOCKED', 'Buổi học đã khóa nhận học viên mới.');

    const inviteToken = body?.invite_token ? String(body.invite_token).trim() : '';
    let hasInvite = false;
    if (inviteToken) {
      const inv = await db.prepare("SELECT * FROM session_invitations WHERE session_id = ? AND invite_token = ? AND status = 'ACTIVE'").get(s.session_id, inviteToken);
      if (inv) hasInvite = true;
    }

    const isAuthed = Boolean(user?.id);
    if (!isAuthed && Number(s.allow_guest ?? 1) !== 1) {
      fail(401, 'LOGIN_REQUIRED', 'Buổi học yêu cầu đăng nhập tài khoản để tham gia.');
    }
    const policy = s.join_policy || 'CODE_REQUIRED';
    if (policy === 'INVITE_ONLY' && !hasInvite) {
      const alreadyInvited = isAuthed && await db.prepare('SELECT 1 FROM session_participants WHERE session_id = ? AND user_id = ?').get(s.session_id, user.id);
      if (!alreadyInvited) fail(403, 'INVITE_REQUIRED', 'Buổi học này chỉ dành cho người được mời.');
    }

    const guestId = !isAuthed ? (body?.guest_id ? String(body.guest_id).trim() : `gst_${crypto.randomBytes(6).toString('hex')}`) : null;
    const displayName = isAuthed ? (user.full_name || user.email || 'Học viên') : text(body, 'display_name', { required: true, max: 100, label: 'tên hiển thị' });
    const participantKey = isAuthed ? `u:${user.id}` : `g:${guestId}`;
    const joinMethod = body?.join_method && ['CODE', 'QR', 'LINK', 'INVITE'].includes(String(body.join_method).toUpperCase())
      ? String(body.join_method).toUpperCase()
      : (hasInvite ? 'INVITE' : 'CODE');
    const initialStatus = policy === 'REQUEST_APPROVAL' && !hasInvite ? 'PENDING' : 'APPROVED';
    const now = nowIso();

    const existing = await db.prepare('SELECT * FROM session_participants WHERE session_id = ? AND participant_key = ?').get(s.session_id, participantKey);
    let participantId = existing?.id;
    if (existing) {
      const nextStatus = existing.status === 'REJECTED' || existing.status === 'REMOVED' ? existing.status : (existing.status === 'APPROVED' ? 'APPROVED' : initialStatus);
      await db
        .prepare('UPDATE session_participants SET display_name = ?, status = ?, is_online = ?, last_seen_at = ?, updated_at = ? WHERE id = ?')
        .run(displayName, nextStatus, nextStatus === 'APPROVED' ? 1 : 0, now, now, existing.id);
    } else {
      participantId = `sp_${crypto.randomBytes(5).toString('hex')}`;
      await db
        .prepare(
          `INSERT INTO session_participants (
             id, session_id, user_id, guest_id, participant_key, display_name,
             participant_role, join_method, status, attendance_status, is_online, joined_at, last_seen_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'NOT_MARKED', ?, ?, ?, ?, ?)`
        )
        .run(participantId, s.session_id, isAuthed ? user.id : null, guestId, participantKey, displayName, isAuthed ? 'STUDENT' : 'GUEST', joinMethod, initialStatus, initialStatus === 'APPROVED' ? 1 : 0, now, now, now, now);
    }

    const pRow = await db.prepare('SELECT * FROM session_participants WHERE id = ?').get(participantId);
    return {
      session_id: s.session_id,
      title: s.session_title,
      guest_id: guestId,
      participant_key: participantKey,
      participant_status: pRow.status,
      lifecycle_status: s.lifecycle_status,
      join_code: s.join_code,
    };
  });

  // Safe student/guest live view (never exposes answers or teacher private notes!)
  route('GET', '/personal/sessions/:id/live-view', async ({ req, db, user, params, url }) => {
    await ensurePersonalTeachingSchema(db);
    const s = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(params.id);
    if (!s) fail(404, 'SESSION_NOT_FOUND', 'Không tìm thấy buổi học.');
    const guestId = String(req?.headers?.['x-guest-id'] || url.searchParams.get('guest_id') || '').trim();
    const participantKey = user?.id ? `u:${user.id}` : (guestId ? `g:${guestId}` : '');
    if (!participantKey) fail(401, 'UNAUTHORIZED', 'Vui lòng tham gia buổi học trước.');

    const participant = await db.prepare('SELECT * FROM session_participants WHERE session_id = ? AND participant_key = ?').get(s.session_id, participantKey);
    if (!participant || participant.status !== 'APPROVED') {
      return {
        session: {
          session_id: s.session_id,
          title: s.session_title,
          lifecycle_status: s.lifecycle_status,
          participant_status: participant?.status || 'NONE',
        },
        content_items: [],
        shared_notes: [],
        my_progress: [],
      };
    }

    // Update heartbeat online
    await db.prepare('UPDATE session_participants SET is_online = 1, last_seen_at = ? WHERE id = ?').run(nowIso(), participant.id);

    const allItems = await loadSessionContentItems(db, s.session_id, { includeBlocks: true, stripAnswers: true });
    const allowPost = s.lifecycle_status === 'COMPLETED' && canLearnerViewContentAfterEnd(s);
    const visibleItems = allItems.filter((it) => it.visibility_status === 'OPEN' || (allowPost && it.visibility_status !== 'HIDDEN'));
    const [sharedNotes, myProgress] = await Promise.all([
      db.prepare("SELECT id, body, created_at FROM session_notes WHERE session_id = ? AND note_type = 'SHARED_SUMMARY' ORDER BY created_at DESC").all(s.session_id),
      db.prepare('SELECT * FROM session_content_progress WHERE session_id = ? AND participant_key = ? ORDER BY updated_at DESC').all(s.session_id, participantKey),
    ]);

    return {
      session: {
        session_id: s.session_id,
        title: s.session_title,
        instructor_name: s.actual_instructor_name || s.scheduled_instructor_name || 'Giáo viên',
        lifecycle_status: s.lifecycle_status,
        active_content_item_id: s.active_content_item_id,
        meeting_url: s.meeting_url || '',
        participant_status: participant.status,
      },
      content_items: visibleItems,
      shared_notes: sharedNotes,
      my_progress: myProgress,
    };
  });

  // Submit quiz / lesson activity inside a flexible session (never overwrites other sessions!)
  route('POST', '/personal/sessions/:id/items/:itemId/submit', async ({ req, db, user, params, body }) => {
    await ensurePersonalTeachingSchema(db);
    const s = await db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(params.id);
    if (!s) fail(404, 'SESSION_NOT_FOUND', 'Không tìm thấy buổi học.');
    const item = await db.prepare('SELECT * FROM session_content_items WHERE id = ? AND session_id = ?').get(params.itemId, s.session_id);
    if (!item) fail(404, 'ITEM_NOT_FOUND', 'Không tìm thấy nội dung.');
    const guestId = String(req?.headers?.['x-guest-id'] || body?.guest_id || '').trim();
    const participantKey = user?.id ? `u:${user.id}` : (guestId ? `g:${guestId}` : '');
    if (!participantKey) fail(401, 'UNAUTHORIZED', 'Vui lòng tham gia buổi học trước.');
    const participant = await db.prepare('SELECT * FROM session_participants WHERE session_id = ? AND participant_key = ? AND status = \'APPROVED\'').get(s.session_id, participantKey);
    if (!participant) fail(403, 'NOT_A_PARTICIPANT', 'Bạn chưa được duyệt tham gia buổi học này.');

    // Grade against authoritative lesson blocks (never client-supplied answers!)
    const blocks = item.lesson_id ? await getLessonSnapshotBlocks(db, item.lesson_id, item.lesson_version_number) : [];
    const answers = body?.answers && typeof body.answers === 'object' ? body.answers : {};
    let correctCount = 0;
    let totalCount = 0;
    let score = 0;
    let maxScore = 0;
    const now = nowIso();
    const skillRows = [];

    for (const b of blocks) {
      if (!['quiz', 'review_question', 'inline_mcq'].includes(b.block_type)) continue;
      const content = b.content || {};
      const qList = Array.isArray(content.questions) ? content.questions : [];
      for (let qi = 0; qi < qList.length; qi++) {
        const q = qList[qi];
        const qId = q.id || `${b.id}_${qi}`;
        const userAns = answers[qId] ?? answers[b.id];
        if (userAns === undefined) continue;
        totalCount++;
        const pts = Number(q.points || 1);
        maxScore += pts;
        const normalizedResp =
          userAns && typeof userAns === 'object' && !Array.isArray(userAns)
            ? userAns
            : Array.isArray(userAns)
              ? { selected_option_ids: userAns }
              : typeof userAns === 'boolean'
                ? { boolean_answer: userAns }
                : { selected_option_id: String(userAns ?? '').trim(), text: String(userAns ?? '').trim() };
        const normalizedQ =
          typeof q.answer_key === 'string'
            ? { ...q, answer_key: { correct_option_ids: [q.answer_key] } }
            : q;
        let isCorrect = false;
        try {
          const graded = gradeQuestionResponse(normalizedQ, normalizedResp);
          isCorrect = Boolean(graded?.is_correct);
        } catch {
          if (Array.isArray(q.options)) {
            const correctOpt = q.options.find((o) => o && o.is_correct);
            const pickedId = normalizedResp.selected_option_id ?? String(userAns ?? '');
            isCorrect = Boolean(correctOpt && String(pickedId) === String(correctOpt.id));
          }
        }
        if (isCorrect) { correctCount++; score += pts; }
        skillRows.push({ qId, isCorrect, pts, skill: (Array.isArray(q.tags) && q.tags[0]) || body?.skill_tag || null });
      }
    }

    const attemptRow = await db
      .prepare('SELECT COALESCE(MAX(attempt_number), 0) AS m FROM session_content_progress WHERE session_id = ? AND content_item_id = ? AND participant_key = ?')
      .get(s.session_id, item.id, participantKey);
    const attemptNumber = Number(attemptRow?.m || 0) + 1;
    const progId = `scp_${crypto.randomBytes(5).toString('hex')}`;
    const timeSpent = Math.max(0, Number(body?.time_spent_sec || 0) || 0);
    const lessonMeta = item.lesson_id ? await db.prepare('SELECT subject_label, topic_label, skills_json FROM lessons WHERE id = ?').get(item.lesson_id) : null;
    const defaultSkill = lessonMeta ? (safeJson(lessonMeta.skills_json, [])[0] || lessonMeta.topic_label || lessonMeta.subject_label || null) : null;

    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO session_content_progress (
             id, session_id, content_item_id, lesson_id, lesson_version_number, participant_key, user_id, guest_id,
             status, score, max_score, correct_count, total_count, answers_json, time_spent_sec, attempt_number,
             started_at, completed_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          progId, s.session_id, item.id, item.lesson_id, item.lesson_version_number, participantKey,
          user?.id || null, guestId || null,
          totalCount > 0 ? score : null, totalCount > 0 ? maxScore : null,
          correctCount, totalCount, JSON.stringify(answers), timeSpent, attemptNumber,
          now, now, now
        );

      // Record granular Learning Intelligence evidence (independent of class_id / course_id!)
      if (skillRows.length > 0) {
        for (const sr of skillRows) {
          await db
            .prepare(
              `INSERT INTO learning_activities (
                 id, idempotency_key, workspace_id, session_id, content_item_id, subject_class_id,
                 lesson_id, lesson_version_number, student_group_id, user_id, guest_id, participant_key,
                 subject_tag, skill_tag, topic_tag, activity_type, question_ref, is_correct, score, max_score,
                 time_spent_sec, metadata_json, occurred_at
               ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUIZ_ANSWER', ?, ?, ?, ?, ?, '{}', ?)`
            )
            .run(
              `la_${crypto.randomBytes(6).toString('hex')}`,
              `${progId}:${sr.qId}`,
              s.workspace_id, s.session_id, item.id,
              item.lesson_id, item.lesson_version_number, s.student_group_id || null,
              user?.id || null, guestId || null, participantKey,
              lessonMeta?.subject_label || null, sr.skill || defaultSkill, lessonMeta?.topic_label || null,
              sr.qId, sr.isCorrect ? 1 : 0, sr.isCorrect ? sr.pts : 0, sr.pts,
              Math.round(timeSpent / Math.max(1, skillRows.length)), now
            );
        }
      } else {
        await db
          .prepare(
            `INSERT INTO learning_activities (
               id, idempotency_key, workspace_id, session_id, content_item_id, subject_class_id,
               lesson_id, lesson_version_number, student_group_id, user_id, guest_id, participant_key,
               subject_tag, skill_tag, topic_tag, activity_type, question_ref, is_correct, score, max_score,
               time_spent_sec, metadata_json, occurred_at
             ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'LESSON_COMPLETE', NULL, NULL, NULL, NULL, ?, '{}', ?)`
          )
          .run(
            `la_${crypto.randomBytes(6).toString('hex')}`,
            `${progId}:complete`,
            s.workspace_id, s.session_id, item.id,
            item.lesson_id, item.lesson_version_number, s.student_group_id || null,
            user?.id || null, guestId || null, participantKey,
            lessonMeta?.subject_label || null, defaultSkill, lessonMeta?.topic_label || null,
            timeSpent, now
          );
      }
    });

    return {
      progress_id: progId,
      attempt_number: attemptNumber,
      score: totalCount > 0 ? score : null,
      max_score: totalCount > 0 ? maxScore : null,
      correct_count: correctCount,
      total_count: totalCount,
    };
  });

  route('POST', '/personal/sessions/:id/leave', async ({ req, db, user, params, body }) => {
    await ensurePersonalTeachingSchema(db);
    const guestId = String(req?.headers?.['x-guest-id'] || body?.guest_id || '').trim();
    const participantKey = user?.id ? `u:${user.id}` : (guestId ? `g:${guestId}` : '');
    if (!participantKey) return { ok: true };
    const now = nowIso();
    await db
      .prepare('UPDATE session_participants SET is_online = 0, left_at = ?, updated_at = ? WHERE session_id = ? AND participant_key = ?')
      .run(now, now, params.id, participantKey);
    return { ok: true };
  });
}
