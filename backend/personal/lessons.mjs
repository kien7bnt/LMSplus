/**
 * LMSPLUS Personal Teaching — Independent Lesson Library (`backend/personal/lessons.mjs`)
 * Tái sử dụng trực tiếp bảng `lessons`, `lesson_blocks`, `lesson_versions` và `validateBlocks`.
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, safeFilename, text, tx } from '../teaching/http.mjs';
import { safeJson } from '../teaching/scope.mjs';
import { validateBlocks, BLOCK_SCHEMA_VERSION } from '../teaching/blocks.mjs';
import { ensurePersonalTeachingSchema } from './schema.mjs';
import { resolveActiveWorkspace, requireWorkspaceAccess } from './workspaces.mjs';

function lessonDto(row, extra = {}) {
  return {
    id: row.id,
    workspace_id: row.workspace_id || null,
    owner_user_id: row.owner_user_id || null,
    chapter_id: row.chapter_id || null,
    is_standalone: Number(row.is_standalone ?? 0) === 1,
    folder_id: row.folder_id || null,
    folder_name: extra.folder_name || row.folder_name || null,
    code: row.code,
    title: row.title,
    description: row.description || '',
    objectives: row.objectives || '',
    thumbnail_url: row.thumbnail_url || '',
    subject_label: row.subject_label || '',
    topic_label: row.topic_label || '',
    level_label: row.level_label || '',
    skills: safeJson(row.skills_json, []),
    tags: safeJson(row.tags_json, []),
    instructor_notes: row.instructor_notes || '',
    duration_minutes: Number(row.duration_minutes || 45),
    publish_status: row.publish_status || 'DRAFT',
    working_draft_revision: Number(row.working_draft_revision || 1),
    published_version: Number(row.published_version || 0),
    is_favorite: Number(row.is_favorite ?? 0) === 1,
    usage_count: Number(extra.usage_count ?? row.usage_count ?? 0),
    blocks_count: Number(extra.blocks_count ?? row.blocks_count ?? 0),
    archived_at: row.archived_at || null,
    published_at: row.published_at || null,
    updated_at: row.updated_at || null,
  };
}

async function requireLessonAccess(db, user, lessonId, { requireEdit = false } = {}) {
  await ensurePersonalTeachingSchema(db);
  const lesson = await db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
  if (!lesson) fail(404, 'LESSON_NOT_FOUND', 'Không tìm thấy bài giảng.');
  if (lesson.workspace_id) {
    try {
      const ctx = await requireWorkspaceAccess(db, user, lesson.workspace_id, { requireManage: requireEdit });
      return { lesson, workspace: ctx.workspace, memberRole: ctx.memberRole };
    } catch (err) {
      // Allow shared access if lesson_shares grants VIEW/USE/EDIT
      if (!requireEdit) {
        const share = await db
          .prepare(
            `SELECT * FROM lesson_shares
             WHERE lesson_id = ? AND ((target_type = 'USER' AND target_id = ?) OR target_type = 'PUBLIC_LINK')
             LIMIT 1`
          )
          .get(lesson.id, user.id);
        if (share) return { lesson, workspace: null, memberRole: share.permission === 'EDIT' ? 'TEACHER' : 'VIEWER' };
      }
      throw err;
    }
  }
  if (lesson.owner_user_id && String(lesson.owner_user_id) === String(user.id)) {
    return { lesson, workspace: null, memberRole: 'OWNER' };
  }
  fail(403, 'LESSON_ACCESS_DENIED', 'Bạn không có quyền truy cập bài giảng này.');
}

async function loadLessonBlocks(db, lessonId) {
  const rows = await db
    .prepare('SELECT * FROM lesson_blocks WHERE lesson_id = ? ORDER BY sort_order, id')
    .all(lessonId);
  return rows.map((b) => ({
    id: b.id,
    lesson_id: b.lesson_id,
    schema_version: b.schema_version || BLOCK_SCHEMA_VERSION,
    block_type: b.block_type,
    sort_order: Number(b.sort_order || 0),
    status: b.status || 'ACTIVE',
    content: safeJson(b.content_json, {}),
  }));
}

export async function getLessonSnapshotBlocks(db, lessonId, versionNumber = null) {
  if (versionNumber && Number(versionNumber) > 0) {
    const ver = await db
      .prepare('SELECT blocks_snapshot_json FROM lesson_versions WHERE lesson_id = ? AND version_number = ?')
      .get(lessonId, Number(versionNumber));
    if (ver?.blocks_snapshot_json) {
      const parsed = safeJson(ver.blocks_snapshot_json, []);
      if (Array.isArray(parsed)) return parsed;
    }
  }
  return await loadLessonBlocks(db, lessonId);
}

export function registerPersonalLessonRoutes(route) {
  // ---------------- Folders ----------------
  route('GET', '/personal/lesson-folders', async ({ req, db, user }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const items = await db
      .prepare(
        `SELECT f.*,
                (SELECT COUNT(*) FROM lessons l WHERE l.folder_id = f.id AND l.archived_at IS NULL) AS lessons_count
         FROM lesson_folders f
         WHERE f.workspace_id = ?
         ORDER BY f.sort_order, LOWER(f.name)`
      )
      .all(workspace.id);
    return { items, workspace_id: workspace.id };
  });

  route('POST', '/personal/lesson-folders', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const name = text(body, 'name', { required: true, max: 120, label: 'tên thư mục' });
    const parentId = body.parent_id ? String(body.parent_id).trim() : null;
    if (parentId) {
      const parent = await db.prepare('SELECT id FROM lesson_folders WHERE id = ? AND workspace_id = ?').get(parentId, workspace.id);
      if (!parent) fail(404, 'FOLDER_NOT_FOUND', 'Không tìm thấy thư mục cha.');
    }
    const id = `fld_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await db
      .prepare(
        `INSERT INTO lesson_folders (id, workspace_id, parent_id, name, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, workspace.id, parentId, name, Number(body.sort_order || 10), now, now);
    return [201, await db.prepare('SELECT * FROM lesson_folders WHERE id = ?').get(id)];
  });

  route('PATCH', '/personal/lesson-folders/:id', async ({ req, db, user, params, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const folder = await db.prepare('SELECT * FROM lesson_folders WHERE id = ? AND workspace_id = ?').get(params.id, workspace.id);
    if (!folder) fail(404, 'FOLDER_NOT_FOUND', 'Không tìm thấy thư mục.');
    const name = body.name !== undefined ? text(body, 'name', { required: true, max: 120, label: 'tên thư mục' }) : folder.name;
    await db
      .prepare('UPDATE lesson_folders SET name = ?, updated_at = ? WHERE id = ?')
      .run(name, nowIso(), folder.id);
    return await db.prepare('SELECT * FROM lesson_folders WHERE id = ?').get(folder.id);
  });

  route('DELETE', '/personal/lesson-folders/:id', async ({ req, db, user, params }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const folder = await db.prepare('SELECT * FROM lesson_folders WHERE id = ? AND workspace_id = ?').get(params.id, workspace.id);
    if (!folder) fail(404, 'FOLDER_NOT_FOUND', 'Không tìm thấy thư mục.');
    await tx(db, async () => {
      await db.prepare('UPDATE lessons SET folder_id = NULL WHERE folder_id = ? AND workspace_id = ?').run(folder.id, workspace.id);
      await db.prepare('DELETE FROM lesson_folders WHERE id = ?').run(folder.id);
    });
    return { deleted_id: folder.id };
  });

  // ---------------- Collections ----------------
  route('GET', '/personal/lesson-collections', async ({ req, db, user }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const items = await db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM lesson_collection_items i WHERE i.collection_id = c.id) AS items_count
         FROM lesson_collections c WHERE c.workspace_id = ? ORDER BY LOWER(c.name)`
      )
      .all(workspace.id);
    return { items };
  });

  route('POST', '/personal/lesson-collections', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const name = text(body, 'name', { required: true, max: 150, label: 'tên bộ sưu tập' });
    const desc = text(body, 'description', { max: 500, label: 'mô tả' }) || '';
    const id = `col_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await db
      .prepare('INSERT INTO lesson_collections (id, workspace_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, workspace.id, name, desc, now, now);
    return [201, await db.prepare('SELECT * FROM lesson_collections WHERE id = ?').get(id)];
  });

  // ---------------- Independent Lessons CRUD ----------------
  route('GET', '/personal/lessons', async ({ req, db, user, url }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const folderId = (url.searchParams.get('folder_id') || '').trim();
    const subject = (url.searchParams.get('subject') || '').trim().toLowerCase();
    const topic = (url.searchParams.get('topic') || '').trim().toLowerCase();
    const level = (url.searchParams.get('level') || '').trim().toLowerCase();
    const skill = (url.searchParams.get('skill') || '').trim().toLowerCase();
    const tag = (url.searchParams.get('tag') || '').trim().toLowerCase();
    const status = (url.searchParams.get('status') || '').trim().toUpperCase();
    const favorite = url.searchParams.get('favorite') === '1';
    const archived = url.searchParams.get('archived') === '1';
    const sort = url.searchParams.get('sort') || 'updated_desc';

    const rows = await db
      .prepare(
        `SELECT l.*,
                f.name AS folder_name,
                (SELECT COUNT(*) FROM lesson_blocks lb WHERE lb.lesson_id = l.id AND lb.status <> 'ARCHIVED') AS blocks_count,
                (SELECT COUNT(*) FROM session_content_items sci WHERE sci.lesson_id = l.id) AS live_usage_count
         FROM lessons l
         LEFT JOIN lesson_folders f ON f.id = l.folder_id
         WHERE l.workspace_id = ?
         ORDER BY l.updated_at DESC, l.id DESC`
      )
      .all(workspace.id);

    let items = rows.map((r) => lessonDto(r, { usage_count: Math.max(Number(r.usage_count || 0), Number(r.live_usage_count || 0)) }));

    items = items.filter((it) => (archived ? Boolean(it.archived_at) : !it.archived_at));
    if (favorite) items = items.filter((it) => it.is_favorite);
    if (folderId === 'NONE') items = items.filter((it) => !it.folder_id);
    else if (folderId) items = items.filter((it) => it.folder_id === folderId);
    if (subject) items = items.filter((it) => it.subject_label.toLowerCase().includes(subject));
    if (topic) items = items.filter((it) => it.topic_label.toLowerCase().includes(topic));
    if (level) items = items.filter((it) => it.level_label.toLowerCase().includes(level));
    if (skill) items = items.filter((it) => it.skills.some((s) => String(s).toLowerCase().includes(skill)));
    if (tag) items = items.filter((it) => it.tags.some((t) => String(t).toLowerCase().includes(tag)));
    if (status && ['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) {
      items = items.filter((it) => it.publish_status === status);
    }
    if (q) {
      items = items.filter((it) =>
        `${it.code} ${it.title} ${it.description} ${it.subject_label} ${it.topic_label} ${it.tags.join(' ')} ${it.skills.join(' ')}`
          .toLowerCase()
          .includes(q)
      );
    }

    if (sort === 'title_asc') items.sort((a, b) => a.title.localeCompare(b.title, 'vi'));
    else if (sort === 'usage_desc') items.sort((a, b) => b.usage_count - a.usage_count);
    else if (sort === 'duration_asc') items.sort((a, b) => a.duration_minutes - b.duration_minutes);
    else items.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));

    const allSubjects = [...new Set(rows.map((r) => r.subject_label).filter(Boolean))];
    const allLevels = [...new Set(rows.map((r) => r.level_label).filter(Boolean))];
    const allSkills = [...new Set(rows.flatMap((r) => safeJson(r.skills_json, [])).filter(Boolean))];
    const allTags = [...new Set(rows.flatMap((r) => safeJson(r.tags_json, [])).filter(Boolean))];

    return {
      items,
      total: items.length,
      workspace_id: workspace.id,
      facets: { subjects: allSubjects, levels: allLevels, skills: allSkills, tags: allTags },
    };
  });

  route('POST', '/personal/lessons', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const title = text(body, 'title', { required: true, max: 200, label: 'tên bài giảng' });
    const id = `les_p_${crypto.randomBytes(6).toString('hex')}`;
    const code = (body.code ? text(body, 'code', { max: 40, label: 'mã bài' }) : `BG-${crypto.randomBytes(2).toString('hex').toUpperCase()}`).toUpperCase();
    const description = text(body, 'description', { max: 2000, label: 'mô tả' }) || '';
    const objectives = text(body, 'objectives', { max: 2000, label: 'mục tiêu' }) || '';
    const thumbnailUrl = text(body, 'thumbnail_url', { max: 500, label: 'ảnh đại diện' }) || '';
    const subjectLabel = text(body, 'subject_label', { max: 120, label: 'môn học' }) || '';
    const topicLabel = text(body, 'topic_label', { max: 120, label: 'chủ đề' }) || '';
    const levelLabel = text(body, 'level_label', { max: 80, label: 'trình độ' }) || '';
    const instructorNotes = text(body, 'instructor_notes', { max: 3000, label: 'ghi chú' }) || '';
    const duration = Math.max(5, Math.min(600, Number(body.duration_minutes || 45) || 45));
    const folderId = body.folder_id ? String(body.folder_id).trim() : null;
    if (folderId) {
      const f = await db.prepare('SELECT id FROM lesson_folders WHERE id = ? AND workspace_id = ?').get(folderId, workspace.id);
      if (!f) fail(404, 'FOLDER_NOT_FOUND', 'Không tìm thấy thư mục.');
    }
    const skills = Array.isArray(body.skills) ? body.skills.map((x) => String(x).trim()).filter(Boolean).slice(0, 20) : [];
    const tags = Array.isArray(body.tags) ? body.tags.map((x) => String(x).trim()).filter(Boolean).slice(0, 20) : [];
    const now = nowIso();

    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO lessons (
             id, chapter_id, workspace_id, owner_user_id, is_standalone, folder_id,
             code, title, description, objectives, thumbnail_url,
             subject_label, topic_label, level_label, skills_json, tags_json, instructor_notes,
             duration_minutes, status, unlock_condition_text, publish_status,
             working_draft_revision, published_version, is_favorite, usage_count, updated_at
           ) VALUES (?, NULL, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN_PROGRESS', '', 'DRAFT', 1, 0, 0, 0, ?)`
        )
        .run(
          id, workspace.id, user.id, folderId,
          code, title, description, objectives, thumbnailUrl,
          subjectLabel, topicLabel, levelLabel, JSON.stringify(skills), JSON.stringify(tags), instructorNotes,
          duration, now
        );

      if (Array.isArray(body.blocks) && body.blocks.length > 0) {
        const validated = await validateBlocks(body.blocks, { db });
        if (!validated.ok) fail(400, validated.code || 'INVALID_BLOCKS', validated.message || 'Nội dung bài học không hợp lệ.');
        const cleanBlocks = validated.blocks;
        for (let i = 0; i < cleanBlocks.length; i++) {
          const b = cleanBlocks[i];
          await db
            .prepare(
              `INSERT INTO lesson_blocks (id, lesson_id, schema_version, block_type, sort_order, status, content_json)
               VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`
            )
            .run(b.id || `blk_${crypto.randomBytes(5).toString('hex')}`, id, b.schema_version || BLOCK_SCHEMA_VERSION, b.block_type, (i + 1) * 10, JSON.stringify(b.content || {}));
        }
      }
    });

    const row = await db.prepare('SELECT * FROM lessons WHERE id = ?').get(id);
    const blocks = await loadLessonBlocks(db, id);
    return [201, { ...lessonDto(row, { blocks_count: blocks.length }), blocks }];
  });

  route('GET', '/personal/lessons/:id', async ({ db, user, params }) => {
    const { lesson, memberRole } = await requireLessonAccess(db, user, params.id);
    const [blocks, versions, usageRows, shares, folder] = await Promise.all([
      loadLessonBlocks(db, lesson.id),
      db
        .prepare('SELECT id, lesson_id, version_number, published_by, published_at, change_note FROM lesson_versions WHERE lesson_id = ? ORDER BY version_number DESC')
        .all(lesson.id),
      db
        .prepare(
          `SELECT sci.id AS content_item_id, sci.session_id, sci.lesson_version_number, sci.teaching_status,
                  s.session_title, s.lifecycle_status, s.scheduled_start_at, s.actual_start_at,
                  (SELECT COUNT(*) FROM session_content_progress scp WHERE scp.content_item_id = sci.id) AS learners_count
           FROM session_content_items sci
           JOIN sessions s ON s.session_id = sci.session_id
           WHERE sci.lesson_id = ?
           ORDER BY COALESCE(s.actual_start_at, s.scheduled_start_at, s.created_at) DESC
           LIMIT 50`
        )
        .all(lesson.id),
      db.prepare('SELECT * FROM lesson_shares WHERE lesson_id = ? ORDER BY created_at DESC').all(lesson.id),
      lesson.folder_id ? db.prepare('SELECT name FROM lesson_folders WHERE id = ?').get(lesson.folder_id) : Promise.resolve(null),
    ]);
    return {
      lesson: lessonDto(lesson, { blocks_count: blocks.length, folder_name: folder?.name || null, usage_count: Math.max(Number(lesson.usage_count || 0), usageRows.length) }),
      blocks,
      versions,
      usage_history: usageRows,
      shares,
      capabilities: {
        can_edit: ['OWNER', 'ADMIN', 'TEACHER'].includes(memberRole),
      },
    };
  });

  route('PATCH', '/personal/lessons/:id', async ({ db, user, params, body }) => {
    const { lesson } = await requireLessonAccess(db, user, params.id, { requireEdit: true });
    const title = body.title !== undefined ? text(body, 'title', { required: true, max: 200, label: 'tên bài giảng' }) : lesson.title;
    const description = body.description !== undefined ? (text(body, 'description', { max: 2000, label: 'mô tả' }) || '') : (lesson.description || '');
    const objectives = body.objectives !== undefined ? (text(body, 'objectives', { max: 2000, label: 'mục tiêu' }) || '') : (lesson.objectives || '');
    const thumbnailUrl = body.thumbnail_url !== undefined ? (text(body, 'thumbnail_url', { max: 500, label: 'ảnh' }) || '') : (lesson.thumbnail_url || '');
    const subjectLabel = body.subject_label !== undefined ? (text(body, 'subject_label', { max: 120, label: 'môn học' }) || '') : (lesson.subject_label || '');
    const topicLabel = body.topic_label !== undefined ? (text(body, 'topic_label', { max: 120, label: 'chủ đề' }) || '') : (lesson.topic_label || '');
    const levelLabel = body.level_label !== undefined ? (text(body, 'level_label', { max: 80, label: 'trình độ' }) || '') : (lesson.level_label || '');
    const instructorNotes = body.instructor_notes !== undefined ? (text(body, 'instructor_notes', { max: 3000, label: 'ghi chú' }) || '') : (lesson.instructor_notes || '');
    const duration = body.duration_minutes !== undefined ? Math.max(5, Math.min(600, Number(body.duration_minutes) || 45)) : Number(lesson.duration_minutes || 45);
    const folderId = body.folder_id !== undefined ? (body.folder_id ? String(body.folder_id).trim() : null) : (lesson.folder_id || null);
    const skills = body.skills !== undefined
      ? JSON.stringify((Array.isArray(body.skills) ? body.skills : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 20))
      : (lesson.skills_json || '[]');
    const tags = body.tags !== undefined
      ? JSON.stringify((Array.isArray(body.tags) ? body.tags : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 20))
      : (lesson.tags_json || '[]');
    const isFavorite = body.is_favorite !== undefined ? (body.is_favorite ? 1 : 0) : Number(lesson.is_favorite || 0);
    const now = nowIso();
    let archivedAt = lesson.archived_at || null;
    if (body.archived === true) archivedAt = archivedAt || now;
    if (body.archived === false) archivedAt = null;
    const publishStatus = body.archived === true ? 'ARCHIVED' : (body.archived === false && lesson.publish_status === 'ARCHIVED' ? (Number(lesson.published_version) > 0 ? 'PUBLISHED' : 'DRAFT') : lesson.publish_status);

    await db
      .prepare(
        `UPDATE lessons SET
           title = ?, description = ?, objectives = ?, thumbnail_url = ?,
           subject_label = ?, topic_label = ?, level_label = ?, instructor_notes = ?,
           duration_minutes = ?, folder_id = ?, skills_json = ?, tags_json = ?,
           is_favorite = ?, archived_at = ?, publish_status = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(title, description, objectives, thumbnailUrl, subjectLabel, topicLabel, levelLabel, instructorNotes, duration, folderId, skills, tags, isFavorite, archivedAt, publishStatus, now, lesson.id);

    const updated = await db.prepare('SELECT * FROM lessons WHERE id = ?').get(lesson.id);
    return { lesson: lessonDto(updated) };
  });

  route('PUT', '/personal/lessons/:id/blocks', async ({ db, user, params, body }) => {
    const { lesson } = await requireLessonAccess(db, user, params.id, { requireEdit: true });
    const rawBlocks = Array.isArray(body?.blocks) ? body.blocks : [];
    const validated = await validateBlocks(rawBlocks, { db });
    if (!validated.ok) fail(400, validated.code || 'INVALID_BLOCKS', validated.message || 'Nội dung bài học không hợp lệ.');
    const cleanBlocks = validated.blocks;
    const now = nowIso();
    const nextRev = Number(lesson.working_draft_revision || 1) + 1;

    await tx(db, async () => {
      await db.prepare('DELETE FROM lesson_blocks WHERE lesson_id = ?').run(lesson.id);
      for (let i = 0; i < cleanBlocks.length; i++) {
        const b = cleanBlocks[i];
        await db
          .prepare(
            `INSERT INTO lesson_blocks (id, lesson_id, schema_version, block_type, sort_order, status, content_json)
             VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`
          )
          .run(b.id || `blk_${crypto.randomBytes(5).toString('hex')}`, lesson.id, b.schema_version || BLOCK_SCHEMA_VERSION, b.block_type, (i + 1) * 10, JSON.stringify(b.content || {}));
      }
      await db
        .prepare('UPDATE lessons SET working_draft_revision = ?, updated_at = ? WHERE id = ?')
        .run(nextRev, now, lesson.id);
    });

    const blocks = await loadLessonBlocks(db, lesson.id);
    return { lesson_id: lesson.id, working_draft_revision: nextRev, blocks, updated_at: now };
  });

  route('POST', '/personal/lessons/:id/publish', async ({ db, user, params, body }) => {
    const { lesson } = await requireLessonAccess(db, user, params.id, { requireEdit: true });
    const blocks = await loadLessonBlocks(db, lesson.id);
    const note = text(body, 'change_note', { max: 500, label: 'ghi chú phiên bản' }) || 'Xuất bản phiên bản mới';
    const nextVer = Number(lesson.published_version || 0) + 1;
    const now = nowIso();
    const verId = `lver_${crypto.randomBytes(6).toString('hex')}`;

    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO lesson_versions (id, lesson_id, version_number, blocks_snapshot_json, published_by, published_at, markers_snapshot_json, change_note)
           VALUES (?, ?, ?, ?, ?, ?, '[]', ?)`
        )
        .run(verId, lesson.id, nextVer, JSON.stringify(blocks), user.full_name || user.id, now, note);
      await db
        .prepare("UPDATE lessons SET publish_status = 'PUBLISHED', published_version = ?, published_at = ?, updated_at = ? WHERE id = ?")
        .run(nextVer, now, now, lesson.id);
    });

    const updated = await db.prepare('SELECT * FROM lessons WHERE id = ?').get(lesson.id);
    return {
      lesson: lessonDto(updated, { blocks_count: blocks.length }),
      version: { id: verId, version_number: nextVer, published_at: now, change_note: note },
    };
  });

  route('POST', '/personal/lessons/:id/duplicate', async ({ db, user, params }) => {
    const { lesson } = await requireLessonAccess(db, user, params.id, { requireEdit: true });
    const blocks = await loadLessonBlocks(db, lesson.id);
    const newId = `les_p_${crypto.randomBytes(6).toString('hex')}`;
    const newCode = `BG-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const now = nowIso();

    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO lessons (
             id, chapter_id, workspace_id, owner_user_id, is_standalone, folder_id,
             code, title, description, objectives, thumbnail_url,
             subject_label, topic_label, level_label, skills_json, tags_json, instructor_notes,
             duration_minutes, status, unlock_condition_text, publish_status,
             working_draft_revision, published_version, is_favorite, usage_count, updated_at
           ) VALUES (?, NULL, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN_PROGRESS', '', 'DRAFT', 1, 0, 0, 0, ?)`
        )
        .run(
          newId, lesson.workspace_id, user.id, lesson.folder_id || null,
          newCode, `${lesson.title} (Bản sao)`, lesson.description || '', lesson.objectives || '', lesson.thumbnail_url || '',
          lesson.subject_label || '', lesson.topic_label || '', lesson.level_label || '', lesson.skills_json || '[]', lesson.tags_json || '[]', lesson.instructor_notes || '',
          Number(lesson.duration_minutes || 45), now
        );
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        await db
          .prepare(
            `INSERT INTO lesson_blocks (id, lesson_id, schema_version, block_type, sort_order, status, content_json)
             VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`
          )
          .run(`blk_${crypto.randomBytes(5).toString('hex')}`, newId, b.schema_version, b.block_type, (i + 1) * 10, JSON.stringify(b.content || {}));
      }
    });

    const created = await db.prepare('SELECT * FROM lessons WHERE id = ?').get(newId);
    return [201, { lesson: lessonDto(created, { blocks_count: blocks.length }) }];
  });

  route('POST', '/personal/lessons/:id/shares', async ({ db, user, params, body }) => {
    const { lesson } = await requireLessonAccess(db, user, params.id, { requireEdit: true });
    const targetType = oneOf(body, 'target_type', ['USER', 'WORKSPACE', 'GROUP', 'PUBLIC_LINK'], { fallback: 'PUBLIC_LINK', label: 'loại chia sẻ' });
    const permission = oneOf(body, 'permission', ['VIEW', 'USE', 'EDIT'], { fallback: 'VIEW', label: 'quyền chia sẻ' });
    const targetId = targetType === 'PUBLIC_LINK' ? crypto.randomBytes(8).toString('hex') : text(body, 'target_id', { required: true, max: 120, label: 'đối tượng' });
    const id = `lsh_${crypto.randomBytes(5).toString('hex')}`;
    await db
      .prepare('INSERT INTO lesson_shares (id, lesson_id, workspace_id, target_type, target_id, permission, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, lesson.id, lesson.workspace_id, targetType, targetId, permission, user.id, nowIso());
    return [201, await db.prepare('SELECT * FROM lesson_shares WHERE id = ?').get(id)];
  });

  route('DELETE', '/personal/lessons/:id/shares/:shareId', async ({ db, user, params }) => {
    const { lesson } = await requireLessonAccess(db, user, params.id, { requireEdit: true });
    await db.prepare('DELETE FROM lesson_shares WHERE id = ? AND lesson_id = ?').run(params.shareId, lesson.id);
    return { deleted_id: params.shareId };
  });
}
