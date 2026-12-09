/**
 * LMSPLUS — Shared M:N Assessment Source <-> Course Outcome Linking Helper (`outcome_assessment_links`).
 * Nguồn sự thật duy nhất (single source of truth) cho liên kết câu hỏi, bài tập, bài kiểm tra & đầu điểm.
 */

import crypto from 'node:crypto';
import { fail, nowIso } from './http.mjs';

export const VALID_ASSESSMENT_SOURCE_TYPES = ['QUESTION', 'ASSIGNMENT', 'EXAM', 'COMPONENT', 'CLASS_ASSIGNMENT', 'CLASS_EXAM'];

/** Ghi đồng bộ danh sách chuẩn đầu ra cho 1 học liệu nguồn vào `outcome_assessment_links` + mirror `clo_id` một chiều. */
export async function syncSourceOutcomeLinks(db, { courseId, sourceType, sourceId, outcomeIds, actorId = null }) {
  if (!VALID_ASSESSMENT_SOURCE_TYPES.includes(sourceType)) {
    fail(422, 'INVALID_SOURCE_TYPE', `Loại nguồn đánh giá "${sourceType}" không hợp lệ.`);
  }
  const cleanIds = [...new Set((Array.isArray(outcomeIds) ? outcomeIds : []).map((x) => String(x || '').trim()).filter(Boolean))];
  const resolvedOutcomeIds = [];
  for (const rawId of cleanIds) {
    const row = await db
      .prepare('SELECT id, course_id, course_version_id, source_clo_id FROM course_clos WHERE id = ? OR (source_clo_id = ? AND course_version_id IS NULL)')
      .get(rawId, rawId);
    if (!row || (courseId && row.course_id !== courseId)) {
      fail(422, 'INVALID_OUTCOME_REFERENCE', `Chuẩn đầu ra (${rawId}) không tồn tại hoặc không thuộc môn học này.`);
    }
    const draftTarget = row.source_clo_id || row.id;
    if (!resolvedOutcomeIds.includes(draftTarget)) {
      resolvedOutcomeIds.push(draftTarget);
    }
  }

  let targetCourseId = courseId;
  if (!targetCourseId && resolvedOutcomeIds.length > 0) {
    const r = await db.prepare('SELECT course_id FROM course_clos WHERE id = ?').get(resolvedOutcomeIds[0]);
    targetCourseId = r?.course_id || null;
  }

  const now = nowIso();
  if (targetCourseId) {
    await db
      .prepare('DELETE FROM outcome_assessment_links WHERE course_id = ? AND course_version_id IS NULL AND source_type = ? AND source_id = ?')
      .run(targetCourseId, sourceType, sourceId);
  } else {
    await db
      .prepare('DELETE FROM outcome_assessment_links WHERE course_version_id IS NULL AND source_type = ? AND source_id = ?')
      .run(sourceType, sourceId);
  }

  for (const oid of resolvedOutcomeIds) {
    const row = await db.prepare('SELECT course_id FROM course_clos WHERE id = ?').get(oid);
    if (!row) continue;
    await db
      .prepare(
        `INSERT INTO outcome_assessment_links (id, course_id, course_version_id, outcome_id, source_type, source_id, created_by, created_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
      )
      .run(`oal_${crypto.randomBytes(6).toString('hex')}`, row.course_id, oid, sourceType, sourceId, actorId || null, now);
  }

  const primaryMirrorId = resolvedOutcomeIds[0] || null;
  if (sourceType === 'QUESTION') {
    await db.prepare('UPDATE question_bank_items SET clo_id = ? WHERE id = ?').run(primaryMirrorId, sourceId);
    await db.prepare("UPDATE resource_assets SET clo_id = ? WHERE legacy_table = 'question_bank_items' AND legacy_id = ?").run(primaryMirrorId, sourceId);
  } else if (sourceType === 'ASSIGNMENT') {
    await db.prepare('UPDATE assignment_bank_items SET clo_id = ? WHERE id = ?').run(primaryMirrorId, sourceId);
    await db.prepare("UPDATE resource_assets SET clo_id = ? WHERE legacy_table = 'assignment_bank_items' AND legacy_id = ?").run(primaryMirrorId, sourceId);
  }

  return resolvedOutcomeIds;
}

/** Truy vấn hàng loạt chuẩn đầu ra đang liên kết cho danh sách học liệu (tránh N+1 query). */
export async function getSourceOutcomeIdsMap(db, sourceType, sourceIds = []) {
  const ids = [...new Set((Array.isArray(sourceIds) ? sourceIds : []).filter(Boolean))];
  const map = new Map();
  if (ids.length === 0) return map;
  const ph = ids.map(() => '?').join(',');
  const rows = await db
    .prepare(
      `SELECT l.source_id, l.outcome_id, c.code, c.title, c.description, c.eval_method, c.status
       FROM outcome_assessment_links l
       JOIN course_clos c ON c.id = l.outcome_id
       WHERE l.source_type = ? AND l.source_id IN (${ph}) AND l.course_version_id IS NULL
       ORDER BY c.sort_order ASC, c.code ASC`
    )
    .all(sourceType, ...ids);
  for (const r of rows) {
    const arr = map.get(r.source_id) || [];
    const name = r.title && r.title !== r.code ? r.title : (r.description || r.code);
    arr.push({ id: r.outcome_id, code: r.code, title: r.title || r.code, name, eval_method: r.eval_method || null, status: r.status || 'ACTIVE' });
    map.set(r.source_id, arr);
  }
  return map;
}
