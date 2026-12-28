/**
 * LMSPLUS Personal Teaching — Students, Groups, Direct Assignments & Student Personal Portal
 * (`backend/personal/studentsAndGroups.mjs`)
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, text, tx } from '../teaching/http.mjs';
import { safeJson } from '../teaching/scope.mjs';
import { ensurePersonalTeachingSchema } from './schema.mjs';
import { resolveActiveWorkspace } from './workspaces.mjs';

function studentDto(row, stats = {}) {
  return {
    id: row.id,
    workspace_id: row.workspace_id,
    teacher_id: row.teacher_id,
    student_id: row.student_id || null,
    display_name: row.display_name,
    email: row.email || '',
    phone: row.phone || '',
    tags: safeJson(row.tags_json, []),
    private_notes: row.private_notes || '',
    status: row.status || 'ACTIVE',
    sessions_count: Number(stats.sessions_count || 0),
    avg_accuracy_pct: stats.avg_accuracy_pct ?? null,
    groups_count: Number(stats.groups_count || 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function registerPersonalStudentRoutes(route) {
  // ---------------- Personal Students ----------------
  route('GET', '/personal/students', async ({ req, db, user, url }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const tag = (url.searchParams.get('tag') || '').trim().toLowerCase();
    const status = (url.searchParams.get('status') || 'ACTIVE').toUpperCase();

    const rows = await db
      .prepare(
        `SELECT * FROM teacher_student_relationships
         WHERE workspace_id = ? AND status = ?
         ORDER BY LOWER(display_name)`
      )
      .all(workspace.id, status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE');

    const groupCounts = new Map();
    const gmRows = await db
      .prepare(
        `SELECT gm.relationship_id, COUNT(DISTINCT gm.group_id) AS cnt
         FROM student_group_members gm
         JOIN student_groups g ON g.id = gm.group_id
         WHERE g.workspace_id = ? AND gm.relationship_id IS NOT NULL
         GROUP BY gm.relationship_id`
      )
      .all(workspace.id);
    for (const r of gmRows) groupCounts.set(r.relationship_id, Number(r.cnt || 0));

    const userIds = rows.map((r) => r.student_id).filter(Boolean);
    const sesCountMap = new Map();
    const accMap = new Map();
    if (userIds.length > 0) {
      const ph = userIds.map(() => '?').join(',');
      const sesRows = await db
        .prepare(
          `SELECT sp.user_id, COUNT(DISTINCT sp.session_id) AS cnt
           FROM session_participants sp
           JOIN sessions s ON s.session_id = sp.session_id
           WHERE s.workspace_id = ? AND sp.user_id IN (${ph}) AND sp.status = 'APPROVED'
           GROUP BY sp.user_id`
        )
        .all(workspace.id, ...userIds);
      for (const r of sesRows) sesCountMap.set(r.user_id, Number(r.cnt || 0));

      const accRows = await db
        .prepare(
          `SELECT user_id, COUNT(*) AS total, SUM(CASE WHEN is_correct = 1 THEN 1 ELSE 0 END) AS correct
           FROM learning_activities
           WHERE workspace_id = ? AND user_id IN (${ph}) AND is_correct IS NOT NULL
           GROUP BY user_id`
        )
        .all(workspace.id, ...userIds);
      for (const r of accRows) {
        if (Number(r.total || 0) > 0) {
          accMap.set(r.user_id, Math.round((Number(r.correct || 0) / Number(r.total)) * 100));
        }
      }
    }

    let items = rows.map((r) =>
      studentDto(r, {
        groups_count: groupCounts.get(r.id) || 0,
        sessions_count: r.student_id ? (sesCountMap.get(r.student_id) || 0) : 0,
        avg_accuracy_pct: r.student_id ? (accMap.get(r.student_id) ?? null) : null,
      })
    );
    if (tag) items = items.filter((i) => i.tags.some((t) => String(t).toLowerCase().includes(tag)));
    if (q) items = items.filter((i) => `${i.display_name} ${i.email} ${i.phone} ${i.tags.join(' ')}`.toLowerCase().includes(q));

    return { items, total: items.length };
  });

  route('POST', '/personal/students', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const displayName = text(body, 'display_name', { required: true, max: 120, label: 'họ tên học viên' });
    const email = body.email ? String(body.email).trim().toLowerCase() : '';
    const phone = body.phone ? String(body.phone).trim() : '';
    const tags = Array.isArray(body.tags) ? body.tags.map((x) => String(x).trim()).filter(Boolean).slice(0, 20) : [];
    const notes = body.private_notes ? String(body.private_notes) : '';

    // Auto-link existing account by verified exact email (never by display name!)
    let studentId = body.student_id ? String(body.student_id).trim() : null;
    if (!studentId && email) {
      const matched = await db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
      if (matched) studentId = matched.id;
    }

    const id = `tsr_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await db
      .prepare(
        `INSERT INTO teacher_student_relationships (id, workspace_id, teacher_id, student_id, display_name, email, phone, tags_json, private_notes, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
      )
      .run(id, workspace.id, user.id, studentId, displayName, email || null, phone || null, JSON.stringify(tags), notes, now, now);

    const row = await db.prepare('SELECT * FROM teacher_student_relationships WHERE id = ?').get(id);
    return [201, { student: studentDto(row) }];
  });

  route('POST', '/personal/students/import', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const list = Array.isArray(body?.items) ? body.items : [];
    const now = nowIso();
    let created = 0;
    await tx(db, async () => {
      for (const raw of list.slice(0, 200)) {
        const displayName = String(raw?.display_name || raw?.name || '').trim();
        if (!displayName) continue;
        const email = raw?.email ? String(raw.email).trim().toLowerCase() : '';
        const phone = raw?.phone ? String(raw.phone).trim() : '';
        const matched = email ? await db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email) : null;
        await db
          .prepare(
            `INSERT INTO teacher_student_relationships (id, workspace_id, teacher_id, student_id, display_name, email, phone, tags_json, private_notes, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, '[]', '', 'ACTIVE', ?, ?)`
          )
          .run(`tsr_${crypto.randomBytes(5).toString('hex')}`, workspace.id, user.id, matched?.id || null, displayName, email || null, phone || null, now, now);
        created++;
      }
    });
    return [201, { imported_count: created }];
  });

  route('GET', '/personal/students/:id', async ({ req, db, user, params }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const rel = await db.prepare('SELECT * FROM teacher_student_relationships WHERE id = ? AND workspace_id = ?').get(params.id, workspace.id);
    if (!rel) fail(404, 'STUDENT_NOT_FOUND', 'Không tìm thấy học viên.');

    const uid = rel.student_id;
    const [sessions, assignments, activities, groups] = await Promise.all([
      uid
        ? db
            .prepare(
              `SELECT s.session_id, s.session_title, s.lifecycle_status, s.audience_type, s.scheduled_start_at, s.actual_start_at, sp.attendance_status
               FROM session_participants sp
               JOIN sessions s ON s.session_id = sp.session_id
               WHERE s.workspace_id = ? AND sp.user_id = ?
               ORDER BY COALESCE(s.actual_start_at, s.scheduled_start_at, s.created_at) DESC
               LIMIT 50`
            )
            .all(workspace.id, uid)
        : Promise.resolve([]),
      db
        .prepare(
          `SELECT * FROM direct_assignments
           WHERE workspace_id = ? AND ((target_type = 'STUDENT' AND target_id = ?) OR (target_type = 'STUDENT' AND target_id = ?))
           ORDER BY created_at DESC`
        )
        .all(workspace.id, rel.id, uid || '__none__'),
      uid
        ? db
            .prepare(
              `SELECT * FROM learning_activities
               WHERE workspace_id = ? AND user_id = ?
               ORDER BY occurred_at DESC LIMIT 100`
            )
            .all(workspace.id, uid)
        : Promise.resolve([]),
      db
        .prepare(
          `SELECT g.id, g.name FROM student_group_members gm
           JOIN student_groups g ON g.id = gm.group_id
           WHERE g.workspace_id = ? AND (gm.relationship_id = ? OR gm.user_id = ?)`
        )
        .all(workspace.id, rel.id, uid || '__none__'),
    ]);

    const skillBuckets = new Map();
    for (const a of activities) {
      if (a.is_correct === null || a.is_correct === undefined) continue;
      const skill = a.skill_tag || a.topic_tag || 'Tổng hợp';
      const b = skillBuckets.get(skill) || { skill, total: 0, correct: 0 };
      b.total++;
      if (Number(a.is_correct) === 1) b.correct++;
      skillBuckets.set(skill, b);
    }
    const skills = [...skillBuckets.values()].map((b) => ({
      ...b,
      accuracy_pct: b.total > 0 ? Math.round((b.correct / b.total) * 100) : null,
      sufficiency: b.total >= 10 ? 'SUFFICIENT' : (b.total >= 1 ? 'LOW_DATA' : 'NO_DATA'),
    }));

    return {
      student: studentDto(rel, { sessions_count: sessions.length, groups_count: groups.length }),
      sessions,
      assignments,
      skills,
      groups,
      recent_activities: activities.slice(0, 30),
    };
  });

  route('PATCH', '/personal/students/:id', async ({ req, db, user, params, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const rel = await db.prepare('SELECT * FROM teacher_student_relationships WHERE id = ? AND workspace_id = ?').get(params.id, workspace.id);
    if (!rel) fail(404, 'STUDENT_NOT_FOUND', 'Không tìm thấy học viên.');
    const displayName = body.display_name !== undefined ? text(body, 'display_name', { required: true, max: 120, label: 'họ tên' }) : rel.display_name;
    const email = body.email !== undefined ? (String(body.email || '').trim().toLowerCase() || null) : rel.email;
    const phone = body.phone !== undefined ? (String(body.phone || '').trim() || null) : rel.phone;
    const tags = body.tags !== undefined ? JSON.stringify((Array.isArray(body.tags) ? body.tags : []).map(String).filter(Boolean).slice(0, 20)) : (rel.tags_json || '[]');
    const notes = body.private_notes !== undefined ? String(body.private_notes || '') : (rel.private_notes || '');
    const status = body.status !== undefined ? oneOf(body, 'status', ['ACTIVE', 'ARCHIVED'], { fallback: rel.status, label: 'trạng thái' }) : rel.status;
    await db
      .prepare('UPDATE teacher_student_relationships SET display_name = ?, email = ?, phone = ?, tags_json = ?, private_notes = ?, status = ?, updated_at = ? WHERE id = ?')
      .run(displayName, email, phone, tags, notes, status, nowIso(), rel.id);
    return { student: studentDto(await db.prepare('SELECT * FROM teacher_student_relationships WHERE id = ?').get(rel.id)) };
  });

  // ---------------- Student Groups ----------------
  route('GET', '/personal/groups', async ({ req, db, user }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const rows = await db
      .prepare(
        `SELECT g.*,
                (SELECT COUNT(*) FROM student_group_members gm WHERE gm.group_id = g.id) AS members_count,
                (SELECT COUNT(*) FROM sessions s WHERE s.student_group_id = g.id AND s.lifecycle_status <> 'CANCELLED') AS sessions_count
         FROM student_groups g
         WHERE g.workspace_id = ? AND g.status = 'ACTIVE'
         ORDER BY LOWER(g.name)`
      )
      .all(workspace.id);
    return {
      items: rows.map((g) => ({
        ...g,
        tags: safeJson(g.tags_json, []),
        members_count: Number(g.members_count || 0),
        sessions_count: Number(g.sessions_count || 0),
      })),
    };
  });

  route('POST', '/personal/groups', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const name = text(body, 'name', { required: true, max: 140, label: 'tên nhóm' });
    const desc = text(body, 'description', { max: 500, label: 'mô tả' }) || '';
    const tags = Array.isArray(body.tags) ? body.tags.map(String).filter(Boolean).slice(0, 15) : [];
    const id = `grp_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await db
      .prepare(
        `INSERT INTO student_groups (id, workspace_id, name, description, avatar_color, tags_json, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`
      )
      .run(id, workspace.id, name, desc, body.avatar_color || null, JSON.stringify(tags), user.id, now, now);
    return [201, { group: await db.prepare('SELECT * FROM student_groups WHERE id = ?').get(id) }];
  });

  route('GET', '/personal/groups/:id', async ({ req, db, user, params }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const group = await db.prepare('SELECT * FROM student_groups WHERE id = ? AND workspace_id = ?').get(params.id, workspace.id);
    if (!group) fail(404, 'GROUP_NOT_FOUND', 'Không tìm thấy nhóm học viên.');
    const [members, sessions, assignments] = await Promise.all([
      db.prepare('SELECT * FROM student_group_members WHERE group_id = ? ORDER BY LOWER(display_name)').all(group.id),
      db
        .prepare('SELECT session_id, session_title, lifecycle_status, scheduled_start_at, actual_start_at, duration_minutes, join_code FROM sessions WHERE student_group_id = ? ORDER BY COALESCE(actual_start_at, scheduled_start_at, created_at) DESC')
        .all(group.id),
      db
        .prepare("SELECT * FROM direct_assignments WHERE workspace_id = ? AND target_type = 'GROUP' AND target_id = ? ORDER BY created_at DESC")
        .all(workspace.id, group.id),
    ]);
    return { group: { ...group, tags: safeJson(group.tags_json, []) }, members, sessions, assignments };
  });

  route('POST', '/personal/groups/:id/members', async ({ req, db, user, params, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const group = await db.prepare('SELECT * FROM student_groups WHERE id = ? AND workspace_id = ?').get(params.id, workspace.id);
    if (!group) fail(404, 'GROUP_NOT_FOUND', 'Không tìm thấy nhóm học viên.');
    const relId = body.relationship_id ? String(body.relationship_id).trim() : null;
    let displayName = body.display_name ? String(body.display_name).trim() : '';
    let email = body.email ? String(body.email).trim().toLowerCase() : null;
    let userId = body.user_id ? String(body.user_id).trim() : null;
    if (relId) {
      const rel = await db.prepare('SELECT * FROM teacher_student_relationships WHERE id = ? AND workspace_id = ?').get(relId, workspace.id);
      if (!rel) fail(404, 'STUDENT_NOT_FOUND', 'Không tìm thấy học viên.');
      displayName = displayName || rel.display_name;
      email = email || rel.email;
      userId = userId || rel.student_id;
    }
    if (!displayName) fail(422, 'VALIDATION_ERROR', 'Vui lòng nhập tên thành viên.');
    const memberKey = relId ? `r:${relId}` : (userId ? `u:${userId}` : `e:${email || crypto.randomBytes(4).toString('hex')}`);
    const id = `gm_${crypto.randomBytes(5).toString('hex')}`;
    await db
      .prepare(
        `INSERT INTO student_group_members (id, group_id, relationship_id, user_id, member_key, display_name, email, joined_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (group_id, member_key) DO NOTHING`
      )
      .run(id, group.id, relId, userId, memberKey, displayName, email, nowIso());
    return [201, { members: await db.prepare('SELECT * FROM student_group_members WHERE group_id = ? ORDER BY LOWER(display_name)').all(group.id) }];
  });

  route('DELETE', '/personal/groups/:id/members/:memberId', async ({ req, db, user, params }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const group = await db.prepare('SELECT id FROM student_groups WHERE id = ? AND workspace_id = ?').get(params.id, workspace.id);
    if (!group) fail(404, 'GROUP_NOT_FOUND', 'Không tìm thấy nhóm.');
    await db.prepare('DELETE FROM student_group_members WHERE id = ? AND group_id = ?').run(params.memberId, group.id);
    return { deleted_id: params.memberId };
  });

  // ---------------- Direct Assignments (Lesson / Task outside official class) ----------------
  route('POST', '/personal/assignments', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const targetType = oneOf(body, 'target_type', ['STUDENT', 'GROUP', 'SESSION'], { required: true, label: 'đối tượng giao bài' });
    const targetId = text(body, 'target_id', { required: true, max: 120, label: 'ID đối tượng' });
    const lessonId = body.lesson_id ? String(body.lesson_id).trim() : null;
    let verNum = null;
    let title = body.title ? String(body.title).trim() : '';
    if (lessonId) {
      const l = await db.prepare('SELECT title, published_version FROM lessons WHERE id = ?').get(lessonId);
      if (l) {
        if (!title) title = l.title;
        verNum = Number(l.published_version || 0) || null;
      }
    }
    if (!title) fail(422, 'VALIDATION_ERROR', 'Vui lòng nhập tiêu đề bài giao.');
    const accessPolicy = oneOf(body, 'access_policy', ['SESSION_ONLY', 'AFTER_SESSION', 'UNTIL_DATE', 'UNTIL_REVOKED'], { fallback: 'UNTIL_REVOKED', label: 'quyền truy cập' });
    const id = `da_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await db
      .prepare(
        `INSERT INTO direct_assignments (id, workspace_id, teacher_id, target_type, target_id, lesson_id, lesson_version_number, title, instructions, due_at, access_policy, access_until, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
      )
      .run(id, workspace.id, user.id, targetType, targetId, lessonId, verNum, title, String(body.instructions || ''), body.due_at || null, accessPolicy, body.access_until || null, now, now);
    return [201, await db.prepare('SELECT * FROM direct_assignments WHERE id = ?').get(id)];
  });

  // ---------------- Student Personal Learning Hub (/learn/personal) ----------------
  route('GET', '/learn/personal/overview', async ({ db, user }) => {
    await ensurePersonalTeachingSchema(db);
    const [sessions, directItems] = await Promise.all([
      db
        .prepare(
          `SELECT s.session_id, s.session_title, s.lifecycle_status, s.audience_type, s.delivery_mode,
                  s.scheduled_start_at, s.actual_start_at, s.actual_end_at, s.join_code, s.meeting_url,
                  s.actual_instructor_name, s.scheduled_instructor_name, s.post_session_access,
                  sp.status AS participant_status, sp.attendance_status,
                  (SELECT COUNT(*) FROM session_content_items sci WHERE sci.session_id = s.session_id AND sci.visibility_status <> 'HIDDEN') AS open_items_count
           FROM session_participants sp
           JOIN sessions s ON s.session_id = sp.session_id
           WHERE sp.user_id = ? AND s.context_type = 'STANDALONE'
           ORDER BY CASE s.lifecycle_status WHEN 'LIVE' THEN 0 WHEN 'SCHEDULED' THEN 1 WHEN 'UNSCHEDULED' THEN 2 ELSE 3 END,
                    COALESCE(s.actual_start_at, s.scheduled_start_at, s.created_at) DESC
           LIMIT 50`
        )
        .all(user.id),
      db
        .prepare(
          `SELECT da.*, u.full_name AS teacher_name, l.title AS lesson_title, l.duration_minutes
           FROM direct_assignments da
           LEFT JOIN users u ON u.id = da.teacher_id
           LEFT JOIN lessons l ON l.id = da.lesson_id
           WHERE da.status = 'ACTIVE'
             AND (
               (da.target_type = 'STUDENT' AND (da.target_id = ? OR da.target_id IN (SELECT id FROM teacher_student_relationships WHERE student_id = ?)))
               OR (da.target_type = 'GROUP' AND da.target_id IN (SELECT group_id FROM student_group_members WHERE user_id = ?))
             )
           ORDER BY da.created_at DESC
           LIMIT 50`
        )
        .all(user.id, user.id, user.id),
    ]);
    return {
      live_sessions: sessions.filter((s) => s.lifecycle_status === 'LIVE'),
      upcoming_sessions: sessions.filter((s) => s.lifecycle_status === 'SCHEDULED' || s.lifecycle_status === 'UNSCHEDULED'),
      past_sessions: sessions.filter((s) => s.lifecycle_status === 'COMPLETED'),
      direct_assignments: directItems,
    };
  });
}
