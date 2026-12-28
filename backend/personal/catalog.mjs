/**
 * LMSPLUS Personal Teaching — Personal Subjects/Courses & Personal Classes (`backend/personal/catalog.mjs`)
 * Cho phép giáo viên độc lập tự tạo Môn học (`courses`) và Lớp học (`subject_classes`)
 * trực tiếp trong không gian cá nhân, KHÔNG cần trung tâm, khoa, bộ môn, chương trình hay khóa học.
 */

import crypto from 'node:crypto';
import { fail, nowIso, text, tx } from '../teaching/http.mjs';
import { ensurePersonalTeachingSchema } from './schema.mjs';
import { requireWorkspaceAccess, resolveActiveWorkspace } from './workspaces.mjs';
import { createFlexibleSessionCore } from './sessions.mjs';

function makeCode(prefix) {
  return `${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export function registerPersonalCatalogRoutes(route) {
  // ---------------- PERSONAL SUBJECTS / COURSES ----------------
  route('GET', '/personal/courses', async ({ req, db, user, url }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const includeArchived = url.searchParams.get('archived') === '1';

    const where = ['c.workspace_id = ?'];
    const params = [workspace.id];
    if (!includeArchived) where.push('c.archived_at IS NULL');
    if (q) {
      where.push('(LOWER(c.title) LIKE ? OR LOWER(c.code) LIKE ? OR LOWER(COALESCE(c.subject, \'\')) LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const rows = await db
      .prepare(
        `SELECT c.*,
                (SELECT COUNT(*) FROM subject_classes sc WHERE sc.course_id = c.id AND sc.workspace_id = c.workspace_id) AS classes_count,
                (SELECT COUNT(*) FROM lessons l WHERE l.workspace_id = c.workspace_id AND l.archived_at IS NULL AND LOWER(COALESCE(l.subject_label, '')) = LOWER(COALESCE(NULLIF(c.subject, ''), c.title))) AS lessons_count
         FROM courses c
         WHERE ${where.join(' AND ')}
         ORDER BY c.updated_at DESC, LOWER(c.title) ASC`
      )
      .all(...params);

    const items = rows.map((r) => ({
      id: r.id,
      workspace_id: r.workspace_id,
      code: r.code,
      title: r.title,
      subject: r.subject || '',
      description: r.description || '',
      objectives: r.objectives || '',
      status: r.archived_at ? 'ARCHIVED' : (r.status || 'ACTIVE'),
      classes_count: Number(r.classes_count || 0),
      lessons_count: Number(r.lessons_count || 0),
      theory_periods: Number(r.theory_periods || 0),
      practice_periods: Number(r.practice_periods || 0),
      updated_at: r.updated_at,
    }));

    return { items, total: items.length };
  });

  route('POST', '/personal/courses', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const title = text(body, 'title', { required: true, max: 200, label: 'tên môn học' });
    const code = (text(body, 'code', { max: 40, label: 'mã môn' }) || makeCode('MON')).toUpperCase();
    const subject = text(body, 'subject', { max: 120, label: 'lĩnh vực / nhóm môn' }) || title;
    const description = text(body, 'description', { max: 2000, label: 'mô tả' }) || '';
    const objectives = text(body, 'objectives', { max: 2000, label: 'mục tiêu' }) || '';
    const theoryPeriods = Math.max(0, Number(body.theory_periods || 0) || 0);
    const practicePeriods = Math.max(0, Number(body.practice_periods || 0) || 0);
    const id = `crs_p_${crypto.randomBytes(6).toString('hex')}`;
    const now = nowIso();

    await db
      .prepare(
        `INSERT INTO courses (
           id, code, title, instructor_id, instructor_name, department_id, department_name,
           chapters_count, lessons_count, progress_pct, enrollment_policy, enrollment_status,
           is_assigned_to_student, updated_at, description, subject, objectives, status,
           created_by, created_at, theory_periods, practice_periods, tenant_id,
           workspace_id, owner_user_id
         ) VALUES (?, ?, ?, ?, ?, '', '', 0, 0, 0, 'ASSIGNED_ONLY', 'APPROVED', 0, ?, ?, ?, ?, 'PUBLISHED', ?, ?, ?, ?, '', ?, ?)`
      )
      .run(
        id, code, title, user.id, user.full_name || user.email || 'Giáo viên',
        now, description, subject, objectives,
        user.id, now, theoryPeriods, practicePeriods,
        workspace.id, user.id
      );

    const row = await db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
    return [201, { course: row }];
  });

  route('PATCH', '/personal/courses/:id', async ({ req, db, user, params, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const row = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!row) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (row.workspace_id !== workspace.id) {
      fail(403, 'FORBIDDEN', 'Bạn không có quyền chỉnh sửa môn học này.');
    }
    const title = body.title !== undefined ? text(body, 'title', { required: true, max: 200, label: 'tên môn học' }) : row.title;
    const code = body.code !== undefined ? (text(body, 'code', { required: true, max: 40, label: 'mã môn' })).toUpperCase() : row.code;
    const subject = body.subject !== undefined ? (text(body, 'subject', { max: 120, label: 'nhóm môn' }) || '') : (row.subject || '');
    const description = body.description !== undefined ? (text(body, 'description', { max: 2000, label: 'mô tả' }) || '') : (row.description || '');
    const objectives = body.objectives !== undefined ? (text(body, 'objectives', { max: 2000, label: 'mục tiêu' }) || '') : (row.objectives || '');
    const now = nowIso();
    const archivedAt = body.archived === true ? now : (body.archived === false ? null : row.archived_at);
    const theoryPeriods = body.theory_periods !== undefined ? Math.max(0, Number(body.theory_periods || 0) || 0) : Number(row.theory_periods || 0);
    const practicePeriods = body.practice_periods !== undefined ? Math.max(0, Number(body.practice_periods || 0) || 0) : Number(row.practice_periods || 0);

    await db
      .prepare(
        `UPDATE courses
         SET title = ?, code = ?, subject = ?, description = ?, objectives = ?,
             theory_periods = ?, practice_periods = ?, archived_at = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`
      )
      .run(title, code, subject, description, objectives, theoryPeriods, practicePeriods, archivedAt, now, row.id, workspace.id);

    const updated = await db.prepare('SELECT * FROM courses WHERE id = ?').get(row.id);
    return { course: updated };
  });

  route('DELETE', '/personal/courses/:id', async ({ req, db, user, params }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const row = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.id);
    if (!row) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (row.workspace_id !== workspace.id) {
      fail(403, 'FORBIDDEN', 'Bạn không có quyền xóa môn học này.');
    }
    const clsCnt = await db.prepare('SELECT COUNT(*) AS c FROM subject_classes WHERE course_id = ? AND workspace_id = ?').get(row.id, workspace.id);
    if (Number(clsCnt?.c || 0) > 0) {
      const now = nowIso();
      await db.prepare('UPDATE courses SET archived_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);
      return { archived_id: row.id, message: 'Môn học đã có lớp gắn kèm nên được chuyển sang lưu trữ.' };
    }
    await db.prepare('DELETE FROM courses WHERE id = ? AND workspace_id = ?').run(row.id, workspace.id);
    return { deleted_id: row.id };
  });

  // ---------------- PERSONAL CLASSES ----------------
  route('GET', '/personal/classes', async ({ req, db, user, url }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const courseId = String(url.searchParams.get('course_id') || '').trim();
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();

    const where = ['sc.workspace_id = ?'];
    const params = [workspace.id];
    if (courseId) { where.push('sc.course_id = ?'); params.push(courseId); }
    if (q) {
      where.push('(LOWER(sc.title) LIKE ? OR LOWER(sc.code) LIKE ? OR LOWER(COALESCE(sc.subject, \'\')) LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const rows = await db
      .prepare(
        `SELECT sc.*,
                c.title AS course_title,
                c.code AS course_code,
                (SELECT COUNT(*) FROM student_group_members sgm WHERE sgm.group_id = sc.student_group_id) AS group_members_count,
                (SELECT COUNT(*) FROM sessions s WHERE s.subject_class_id = sc.id OR (sc.student_group_id IS NOT NULL AND s.student_group_id = sc.student_group_id)) AS sessions_count
         FROM subject_classes sc
         LEFT JOIN courses c ON c.id = sc.course_id
         WHERE ${where.join(' AND ')}
         ORDER BY sc.updated_at DESC, LOWER(sc.title) ASC`
      )
      .all(...params);

    const items = rows.map((r) => ({
      id: r.id,
      workspace_id: r.workspace_id,
      course_id: r.course_id || null,
      course_title: r.course_title || null,
      course_code: r.course_code || null,
      student_group_id: r.student_group_id || null,
      code: r.code,
      title: r.title,
      subject: r.subject || '',
      description: r.description || '',
      schedule_text: r.schedule_text || '',
      room: r.room || '',
      delivery_mode: r.delivery_mode || 'ONLINE',
      max_students: r.max_students !== null && r.max_students !== undefined ? Number(r.max_students) : null,
      student_count: Math.max(Number(r.student_count || 0), Number(r.group_members_count || 0)),
      sessions_count: Number(r.sessions_count || 0),
      start_date: r.start_date || null,
      end_date: r.end_date || null,
      status: r.status || 'OPEN',
      updated_at: r.updated_at,
    }));

    return { items, total: items.length };
  });

  route('POST', '/personal/classes', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const title = text(body, 'title', { required: true, max: 200, label: 'tên lớp học' });
    const code = (text(body, 'code', { max: 40, label: 'mã lớp' }) || makeCode('LOP')).toUpperCase();
    const description = text(body, 'description', { max: 2000, label: 'mô tả' }) || '';
    const scheduleText = text(body, 'schedule_text', { max: 200, label: 'lịch học dự kiến' }) || '';
    const room = text(body, 'room', { max: 200, label: 'phòng / link học' }) || '';
    const deliveryMode = ['OFFLINE', 'ONLINE', 'HYBRID'].includes(String(body.delivery_mode || '').toUpperCase())
      ? String(body.delivery_mode).toUpperCase()
      : 'ONLINE';
    const maxStudents = body.max_students !== undefined && body.max_students !== '' && body.max_students !== null
      ? Math.max(1, Number(body.max_students) || 30)
      : null;
    const startDate = body.start_date ? String(body.start_date).trim() : null;
    const endDate = body.end_date ? String(body.end_date).trim() : null;

    let courseId = body.course_id ? String(body.course_id).trim() : null;
    let subjectLabel = text(body, 'subject', { max: 120, label: 'môn học' }) || '';
    if (courseId) {
      const course = await db.prepare('SELECT id, title, subject, workspace_id FROM courses WHERE id = ?').get(courseId);
      if (!course || course.workspace_id !== workspace.id) {
        fail(403, 'COURSE_ACCESS_DENIED', 'Môn học không thuộc không gian cá nhân của bạn.');
      }
      if (!subjectLabel) subjectLabel = course.subject || course.title;
    }

    const classId = `cls_p_${crypto.randomBytes(6).toString('hex')}`;
    const groupId = `grp_c_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();

    await tx(db, async () => {
      // Backing student_group lets every class hold account students AND offline/invited students cleanly
      await db
        .prepare(
          `INSERT INTO student_groups (id, workspace_id, name, description, tags_json, status, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, '[]', 'ACTIVE', ?, ?, ?)`
        )
        .run(groupId, workspace.id, title, `Danh sách học viên lớp ${code}`, user.id, now, now);

      await db
        .prepare(
          `INSERT INTO subject_classes (
             id, course_id, code, title, subject, description, instructor_name, ta_names_json,
             schedule_text, room, student_count, start_date, end_date, max_students, delivery_mode,
             status, department_id, created_by, created_at, updated_at, class_origin, standalone_reason,
             tenant_id, workspace_id, owner_user_id, student_group_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, 0, ?, ?, ?, ?, 'ACTIVE', NULL, ?, ?, ?, 'PERSONAL_INDEPENDENT', 'Lớp giảng dạy cá nhân', '', ?, ?, ?)`
        )
        .run(
          classId, courseId, code, title, subjectLabel, description,
          user.full_name || user.email || 'Giáo viên',
          scheduleText, room, startDate, endDate, maxStudents, deliveryMode,
          user.id, now, now,
          workspace.id, user.id, groupId
        );
    });

    const row = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
    return [201, { class_item: row }];
  });

  route('GET', '/personal/classes/:id', async ({ req, db, user, params }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp học.');
    if (cls.workspace_id !== workspace.id) {
      fail(403, 'FORBIDDEN', 'Bạn không có quyền truy cập lớp học này.');
    }
    const [course, members, sessions] = await Promise.all([
      cls.course_id ? db.prepare('SELECT id, code, title, subject FROM courses WHERE id = ?').get(cls.course_id) : Promise.resolve(null),
      cls.student_group_id
        ? db.prepare('SELECT * FROM student_group_members WHERE group_id = ? ORDER BY joined_at DESC').all(cls.student_group_id)
        : Promise.resolve([]),
      db
        .prepare(
          `SELECT session_id, session_title, lifecycle_status, scheduled_start_at, actual_start_at, duration_minutes, join_code
           FROM sessions
           WHERE workspace_id = ? AND (subject_class_id = ? OR (? IS NOT NULL AND student_group_id = ?))
           ORDER BY COALESCE(actual_start_at, scheduled_start_at, created_at) DESC`
        )
        .all(workspace.id, cls.id, cls.student_group_id || null, cls.student_group_id || null),
    ]);
    return {
      class_item: {
        ...cls,
        course_title: course?.title || null,
        course_code: course?.code || null,
        student_count: members.length,
      },
      course,
      members,
      sessions,
    };
  });

  route('PATCH', '/personal/classes/:id', async ({ req, db, user, params, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp học.');
    if (cls.workspace_id !== workspace.id) {
      fail(403, 'FORBIDDEN', 'Bạn không có quyền sửa lớp học này.');
    }
    const title = body.title !== undefined ? text(body, 'title', { required: true, max: 200, label: 'tên lớp học' }) : cls.title;
    const code = body.code !== undefined ? (text(body, 'code', { required: true, max: 40, label: 'mã lớp' })).toUpperCase() : cls.code;
    const description = body.description !== undefined ? (text(body, 'description', { max: 2000, label: 'mô tả' }) || '') : (cls.description || '');
    const scheduleText = body.schedule_text !== undefined ? (text(body, 'schedule_text', { max: 200, label: 'lịch học' }) || '') : (cls.schedule_text || '');
    const room = body.room !== undefined ? (text(body, 'room', { max: 200, label: 'phòng / link' }) || '') : (cls.room || '');
    const status = body.status !== undefined && ['DRAFT', 'UPCOMING', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'ARCHIVED'].includes(String(body.status).toUpperCase())
      ? String(body.status).toUpperCase()
      : (cls.status || 'ACTIVE');
    const courseId = body.course_id !== undefined ? (body.course_id ? String(body.course_id).trim() : null) : cls.course_id;
    const maxStudents = body.max_students !== undefined
      ? (body.max_students === '' || body.max_students === null ? null : Math.max(1, Number(body.max_students) || 30))
      : cls.max_students;
    const now = nowIso();

    if (courseId) {
      const course = await db.prepare('SELECT workspace_id FROM courses WHERE id = ?').get(courseId);
      if (!course || course.workspace_id !== workspace.id) {
        fail(403, 'COURSE_ACCESS_DENIED', 'Môn học không thuộc không gian cá nhân của bạn.');
      }
    }

    await db
      .prepare(
        `UPDATE subject_classes
         SET title = ?, code = ?, course_id = ?, description = ?, schedule_text = ?,
             room = ?, max_students = ?, status = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`
      )
      .run(title, code, courseId, description, scheduleText, room, maxStudents, status, now, cls.id, workspace.id);
    if (cls.student_group_id && body.title !== undefined) {
      await db.prepare('UPDATE student_groups SET name = ?, updated_at = ? WHERE id = ?').run(title, now, cls.student_group_id);
    }

    return { class_item: await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(cls.id) };
  });

  route('DELETE', '/personal/classes/:id', async ({ req, db, user, params }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp học.');
    if (cls.workspace_id !== workspace.id) {
      fail(403, 'FORBIDDEN', 'Bạn không có quyền xóa lớp học này.');
    }
    const sesCnt = await db.prepare('SELECT COUNT(*) AS c FROM sessions WHERE subject_class_id = ?').get(cls.id);
    if (Number(sesCnt?.c || 0) > 0) {
      await db.prepare("UPDATE subject_classes SET status = 'ARCHIVED', updated_at = ? WHERE id = ?").run(nowIso(), cls.id);
      return { archived_id: cls.id, message: 'Lớp đã có buổi học nên được chuyển sang lưu trữ.' };
    }
    await db.prepare('DELETE FROM subject_classes WHERE id = ? AND workspace_id = ?').run(cls.id, workspace.id);
    return { deleted_id: cls.id };
  });

  route('POST', '/personal/classes/:id/students', async ({ req, db, user, params, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls || cls.workspace_id !== workspace.id) fail(403, 'FORBIDDEN', 'Không có quyền thao tác lớp học này.');
    let groupId = cls.student_group_id;
    const now = nowIso();
    if (!groupId) {
      groupId = `grp_c_${crypto.randomBytes(5).toString('hex')}`;
      await db
        .prepare("INSERT INTO student_groups (id, workspace_id, name, description, tags_json, status, created_by, created_at, updated_at) VALUES (?, ?, ?, '', '[]', 'ACTIVE', ?, ?, ?)")
        .run(groupId, workspace.id, cls.title, user.id, now, now);
      await db.prepare('UPDATE subject_classes SET student_group_id = ? WHERE id = ?').run(groupId, cls.id);
    }

    let relId = body.relationship_id ? String(body.relationship_id).trim() : null;
    let displayName = text(body, 'display_name', { max: 160, label: 'tên học viên' }) || '';
    let email = text(body, 'email', { max: 160, label: 'email' }) || null;
    let linkedUserId = null;

    if (relId) {
      const rel = await db.prepare('SELECT * FROM teacher_student_relationships WHERE id = ? AND workspace_id = ?').get(relId, workspace.id);
      if (!rel) fail(404, 'STUDENT_NOT_FOUND', 'Không tìm thấy học viên.');
      displayName = rel.display_name;
      email = rel.email;
      linkedUserId = rel.student_id || null;
    } else if (!displayName) {
      fail(400, 'NAME_REQUIRED', 'Vui lòng nhập tên học viên.');
    } else {
      relId = `tsr_${crypto.randomBytes(5).toString('hex')}`;
      await db
        .prepare(
          `INSERT INTO teacher_student_relationships (id, workspace_id, teacher_id, student_id, display_name, email, phone, tags_json, private_notes, status, created_at, updated_at)
           VALUES (?, ?, ?, NULL, ?, ?, NULL, '[]', '', 'ACTIVE', ?, ?)`
        )
        .run(relId, workspace.id, user.id, displayName, email, now, now);
    }

    const memberKey = linkedUserId ? `u:${linkedUserId}` : `r:${relId}`;
    await db
      .prepare(
        `INSERT INTO student_group_members (id, group_id, relationship_id, user_id, member_key, display_name, email, joined_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (group_id, member_key) DO NOTHING`
      )
      .run(`sgm_${crypto.randomBytes(5).toString('hex')}`, groupId, relId, linkedUserId, memberKey, displayName, email, now);

    const cnt = await db.prepare('SELECT COUNT(*) AS c FROM student_group_members WHERE group_id = ?').get(groupId);
    await db.prepare('UPDATE subject_classes SET student_count = ?, updated_at = ? WHERE id = ?').run(Number(cnt?.c || 0), now, cls.id);
    const members = await db.prepare('SELECT * FROM student_group_members WHERE group_id = ? ORDER BY joined_at DESC').all(groupId);
    return [201, { members, student_count: members.length }];
  });

  route('DELETE', '/personal/classes/:id/students/:memberId', async ({ req, db, user, params }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls || cls.workspace_id !== workspace.id) fail(403, 'FORBIDDEN', 'Không có quyền thao tác lớp học này.');
    if (cls.student_group_id) {
      await db.prepare('DELETE FROM student_group_members WHERE id = ? AND group_id = ?').run(params.memberId, cls.student_group_id);
      const cnt = await db.prepare('SELECT COUNT(*) AS c FROM student_group_members WHERE group_id = ?').get(cls.student_group_id);
      await db.prepare('UPDATE subject_classes SET student_count = ?, updated_at = ? WHERE id = ?').run(Number(cnt?.c || 0), nowIso(), cls.id);
    }
    return { deleted_id: params.memberId };
  });

  route('POST', '/personal/classes/:id/sessions', async ({ req, db, user, params, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.id);
    if (!cls || cls.workspace_id !== workspace.id) fail(403, 'FORBIDDEN', 'Không có quyền mở buổi cho lớp học này.');
    const { session } = await createFlexibleSessionCore(db, {
      workspace,
      user,
      body: {
        ...body,
        title: body?.title || `Buổi học: ${cls.title}`,
        audience_type: 'GROUP',
        student_group_id: cls.student_group_id || null,
        subject_class_id: cls.id,
        mode: body?.mode || 'LIVE',
      },
    });
    // Link subject_class_id onto session row so class history stays attached
    await db.prepare('UPDATE sessions SET subject_class_id = ?, subject_class_code = ?, subject_title = ? WHERE session_id = ?')
      .run(cls.id, cls.code || '', cls.subject || cls.title || '', session.session_id);
    return [201, { session: { ...session, subject_class_id: cls.id } }];
  });
}
