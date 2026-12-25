/**
 * LMSPLUS Master LMS — 3 Ngân hàng Học liệu Đồng bộ theo Cây nội dung 4 cấp:
 *   1. Ngân hàng Câu hỏi (question_bank_items)
 *   2. Ngân hàng Bài tập (assignment_bank_items)
 *   3. Ngân hàng Tài nguyên / Video / PDF / File (learning_resources)
 *
 * Quy tắc cứng bắt buộc:
 *  - Cây thư mục của cả 3 ngân hàng tự động sinh từ: Môn học -> Chủ đề -> Chương -> Bài.
 *  - CHỈ cho phép tạo / import trực tiếp vào nút lá Bài (lesson_id) -> nếu thiếu trả về HTTP 400 LEAF_LESSON_REQUIRED.
 *  - Xem ở cấp Môn học / Chủ đề / Chương sẽ tự động tổng hợp toàn bộ mục thuộc nhánh con qua SQL JOIN ổn định.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fail, pageParams, nowIso, text, intField, oneOf, isoDateTimeField, tx , mapAsync} from './http.mjs';
import { validateUploadMagicBytes } from '../common/security.mjs';
import { createStorageAdapter } from '../storage/adapter.mjs';
import { getSourceOutcomeIdsMap, syncSourceOutcomeLinks } from './outcomeLinks.mjs';

const MAX_BANK_UPLOAD_BYTES = 15 * 1024 * 1024;
const BANK_ALLOWED_EXT = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
  csv: 'text/csv',
  zip: 'application/zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  mp4: 'video/mp4',
  webm: 'video/webm',
};
import { canApproveDepartmentAcademic, canEditCourseDraft, canViewCourse, courseScopeSql, isAdmin, safeJson } from './scope.mjs';
import { resolveLessonTreeIds } from './masterSchema.mjs';
import { buildCourseTree } from './contentTreeAndSnapshots.mjs';
import { normalizeQuestionSpec, hydrateQuestionMedia, signQuestionMediaUrl, QuizValidationError } from './quizEngine.mjs';
import {
  BANK_SCOPES,
  BLOOM_LEVELS,
  QUESTION_DIFFICULTIES,
  computeAssetCapabilities,
  resolveWorkflowConfig,
  syncAssetToLegacyRecord,
  syncLegacyToAssetCore,
} from './resourceCoreService.mjs';
import { isStaff, isHeadOfDepartment } from './scope.mjs';

function parseBloomLevelInput(rawVal, { strict = true, fallback = null } = {}) {
  if (rawVal === undefined) return fallback;
  if (rawVal === null || rawVal === '') return null;
  const norm = String(rawVal).trim().toUpperCase();
  if (!norm) return null;
  if (BLOOM_LEVELS.includes(norm)) return norm;
  if (strict) fail(422, 'VALIDATION_ERROR', 'Mức độ nhận thức (bloom_level) không hợp lệ.');
  return fallback;
}

const QUESTION_MEDIA_ALLOWED_EXT = {
  png: { mime: 'image/png', type: 'image' },
  jpg: { mime: 'image/jpeg', type: 'image' },
  jpeg: { mime: 'image/jpeg', type: 'image' },
  gif: { mime: 'image/gif', type: 'image' },
  webp: { mime: 'image/webp', type: 'image' },
  mp3: { mime: 'audio/mpeg', type: 'audio' },
  wav: { mime: 'audio/wav', type: 'audio' },
  ogg: { mime: 'audio/ogg', type: 'audio' },
  m4a: { mime: 'audio/mp4', type: 'audio' },
  mp4: { mime: 'video/mp4', type: 'video' },
  webm: { mime: 'video/webm', type: 'video' },
};

async function assertLeafLessonTarget(db, user, body, expectedCourseId = null, { allowIndependent = false } = {}) {
  const isIndependent = allowIndependent && (body?.is_independent === true || body?.bank_scope === 'EXAM_BANK') && !body?.lesson_id;
  if (isIndependent) {
    const courseId = typeof body?.course_id === 'string' ? body.course_id.trim() : expectedCourseId || '';
    if (!courseId) fail(400, 'COURSE_REQUIRED', 'Vui lòng chọn Môn học cho học liệu / câu hỏi thi.');
    const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canEditCourseDraft(db, user, course)) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền biên tập ngân hàng cho môn học này.');
    }
    let chapter = null;
    let topic = null;
    const chapterId = typeof body?.chapter_id === 'string' ? body.chapter_id.trim() : '';
    const topicId = typeof body?.topic_id === 'string' ? body.topic_id.trim() : '';
    if (chapterId) {
      chapter = await db.prepare('SELECT * FROM chapters WHERE id = ? AND course_id = ?').get(chapterId, course.id);
      if (chapter?.topic_id) {
        topic = await db.prepare('SELECT * FROM course_topics WHERE id = ? AND course_id = ?').get(chapter.topic_id, course.id);
      }
    }
    if (!topic && topicId) {
      topic = await db.prepare('SELECT * FROM course_topics WHERE id = ? AND course_id = ?').get(topicId, course.id);
    }
    return { course, topic, chapter, lesson: null };
  }
  if (body?.node_level && body.node_level !== 'LESSON') {
    fail(
      400,
      'LEAF_LESSON_REQUIRED',
      'Chỉ được phép tạo hoặc nhập mới ở cấp Bài học (nút lá cuối cùng). Không thể tạo trực tiếp tại cấp Môn học, Chủ đề hay Chương.'
    );
  }
  const lessonId = typeof body?.lesson_id === 'string' ? body.lesson_id.trim() : '';
  if (!lessonId) {
    fail(
      400,
      'LEAF_LESSON_REQUIRED',
      'Vui lòng chọn Bài học đích (nút lá cuối cùng) trước khi thêm vào ngân hàng.'
    );
  }
  const resolved = await resolveLessonTreeIds(db, lessonId);
  if (!resolved || !resolved.course) {
    fail(404, 'LESSON_NOT_FOUND', 'Không tìm thấy bài học lá tương ứng trong cây nội dung.');
  }
  if (expectedCourseId && resolved.course.id !== expectedCourseId) {
    fail(422, 'LESSON_COURSE_MISMATCH', 'Bài học được chọn không thuộc môn học đang thao tác.');
  }
  if (!await canEditCourseDraft(db, user, resolved.course)) {
    fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền biên tập ngân hàng cho môn học này.');
  }
  return resolved;
}

function normalizeTextForSimilarity(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/\$+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeTextSimilarity(rawA, rawB) {
  const a = normalizeTextForSimilarity(rawA);
  const b = normalizeTextForSimilarity(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const wordsA = new Set(a.split(' ').filter((w) => w.length >= 2));
  const wordsB = new Set(b.split(' ').filter((w) => w.length >= 2));
  let interWords = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) interWords++;
  }
  const unionWords = new Set([...wordsA, ...wordsB]).size;
  const jaccardWords = unionWords > 0 ? interWords / unionWords : 0;

  const trigrams = (str) => {
    const s = `  ${str}  `;
    const set = new Set();
    for (let i = 0; i <= s.length - 3; i++) set.add(s.slice(i, i + 3));
    return set;
  };
  const triA = trigrams(a);
  const triB = trigrams(b);
  let interTri = 0;
  for (const t of triA) {
    if (triB.has(t)) interTri++;
  }
  const cosineTri = triA.size > 0 && triB.size > 0 ? interTri / Math.sqrt(triA.size * triB.size) : 0;
  return Math.min(1, Math.round((0.6 * jaccardWords + 0.4 * cosineTri) * 1000) / 1000);
}

async function assertLegacyItemEditable(db, row) {
  let wfStatus = row?.workflow_status || 'DRAFT';
  if (row?.asset_id) {
    const asset = await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(row.asset_id);
    if (asset?.workflow_status) wfStatus = asset.workflow_status;
  }
  if (['REVIEW', 'APPROVED', 'OFFICIAL'].includes(wfStatus)) {
    fail(
      409,
      'ASSET_LOCKED_CREATE_NEW_VERSION',
      `Học liệu đang ở trạng thái "${wfStatus}", không thể sửa trực tiếp. Hãy mở phiên bản nháp mới trong Quy trình học liệu.`
    );
  }
}

async function resolveCourseFilterScope(db, user, url) {
  const scope = courseScopeSql(user);
  const courses = await db
    .prepare(`SELECT c.id, c.code, c.title, c.subject, c.status FROM courses c WHERE ${scope.sql} AND c.status <> 'ARCHIVED' ORDER BY c.title`)
    .all(...scope.params);
  const courseId = url.searchParams.get('course_id');
  if (courseId) {
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    if (!crs) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canViewCourse(db, user, crs)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền truy cập ngân hàng môn học này.');
    return { allowedCourses: [crs], selectedCourse: crs };
  }
  return { allowedCourses: courses, selectedCourse: null };
}

function buildBankScopeWhere(alias, url, allowedCourseIds) {
  const where = [`${alias}.deleted_at IS NULL`];
  const params = [];

  const courseId = url.searchParams.get('course_id');
  const topicId = url.searchParams.get('topic_id');
  const chapterId = url.searchParams.get('chapter_id');
  const lessonId = url.searchParams.get('lesson_id');

  if (courseId) {
    where.push(`${alias}.course_id = ?`);
    params.push(courseId);
  } else if (allowedCourseIds.length) {
    where.push(`${alias}.course_id IN (${allowedCourseIds.map(() => '?').join(',')})`);
    params.push(...allowedCourseIds);
  } else {
    where.push('1 = 0');
  }

  // Lọc theo nhánh cây qua quan hệ JOIN trực tiếp l -> ch -> t (nếu đã gắn lesson_id)
  if (lessonId) {
    where.push(`${alias}.lesson_id = ?`);
    params.push(lessonId);
  } else if (chapterId) {
    where.push(`(ch.id = ? OR ${alias}.chapter_id = ?)`);
    params.push(chapterId, chapterId);
  } else if (topicId) {
    where.push(`(ch.topic_id = ? OR ${alias}.topic_id = ?)`);
    params.push(topicId, topicId);
  }
  return { where, params };
}

export function registerBankRoutes(route, { uploadsDir, storage, jwtSecret } = {}) {
  const store = storage || createStorageAdapter({ baseDir: uploadsDir });

  // ---------- 0. Upload & Streaming Media Câu hỏi (Ảnh / Audio / Video cho Câu hỏi chùm & Phương án)
  route('POST', '/banks/question-media', async ({ db, user, body }) => {
    const courseId = typeof body?.course_id === 'string' && body.course_id.trim() ? body.course_id.trim() : null;
    if (courseId) {
      const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
      if (!course) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
      if (!await canEditCourseDraft(db, user, course)) {
        fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền tải tệp đính kèm cho môn học này.');
      }
    } else if (!isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user) && !(user.roles || []).includes('INSTRUCTOR') && !(user.roles || []).includes('TEACHING_ASSISTANT')) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền tải tệp đính kèm câu hỏi.');
    }

    const fileName = text(body, 'file_name', { required: true, max: 200, label: 'tên tệp' });
    const rawData = typeof body?.data_base64 === 'string' ? body.data_base64.trim() : '';
    if (!rawData) fail(422, 'VALIDATION_ERROR', 'Vui lòng gửi dữ liệu tệp đính kèm.');
    const ext = path.extname(fileName).slice(1).toLowerCase();
    const extMeta = QUESTION_MEDIA_ALLOWED_EXT[ext];
    if (!extMeta) {
      fail(
        422,
        'FILE_TYPE_NOT_ALLOWED',
        `Định dạng .${ext || '?'} không hỗ trợ. Cho phép: ${Object.keys(QUESTION_MEDIA_ALLOWED_EXT).join(', ')}.`
      );
    }

    const cleanBase64 = rawData.includes(',') ? rawData.split(',').pop() : rawData;
    const buf = Buffer.from(cleanBase64, 'base64');
    if (buf.length === 0) fail(422, 'VALIDATION_ERROR', 'Tệp tải lên rỗng.');
    if (buf.length > MAX_BANK_UPLOAD_BYTES) fail(413, 'FILE_TOO_LARGE', 'Tệp đính kèm vượt quá giới hạn 15 MB.');
    const magic = validateUploadMagicBytes(buf, ext);
    if (!magic.ok) fail(422, 'INVALID_FILE_CONTENT', magic.message);

    const mediaId = `qm_${crypto.randomBytes(6).toString('hex')}`;
    const safeName = fileName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
    const category = extMeta.type === 'video' ? 'videos' : extMeta.type === 'image' ? 'images' : 'attachments';
    const storageKey = store.buildKey(category, courseId || 'question_media', `${mediaId}.${ext}`);
    const stored = await store.putBuffer(storageKey, buf, extMeta.mime);
    const now = nowIso();

    await db.prepare(
      `INSERT INTO question_media_files (
         id, course_id, owner_user_id, media_type, file_name, mime_type, file_size_bytes,
         storage_provider, storage_key, checksum_sha256, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      mediaId, courseId, user.id, extMeta.type, safeName, extMeta.mime, stored.sizeBytes,
      stored.storageProvider, stored.storageKey, stored.checksumSha256, now
    );

    const canonicalUrl = `/api/v1/teaching/banks/question-media/${encodeURIComponent(mediaId)}`;
    return [201, {
      id: mediaId,
      media_type: extMeta.type,
      file_name: safeName,
      mime_type: extMeta.mime,
      file_size_bytes: stored.sizeBytes,
      canonical_url: canonicalUrl,
      url: signQuestionMediaUrl(jwtSecret, mediaId, user.id),
    }];
  });

  route('GET', '/banks/question-media/:mediaId', async ({ req, db, user, params, res, raw }) => {
    const row = await db.prepare('SELECT * FROM question_media_files WHERE id = ?').get(params.mediaId);
    if (!row) fail(404, 'MEDIA_NOT_FOUND', 'Không tìm thấy tệp phương tiện câu hỏi.');
    if (row.course_id && row.owner_user_id !== user.id) {
      const course = await db.prepare('SELECT * FROM courses WHERE id = ?').get(row.course_id);
      const canView = course ? await canViewCourse(db, user, course) : false;
      if (!canView) {
        const enrolled = await db.prepare(
          `SELECT 1 FROM class_enrollments ce
           JOIN subject_classes sc ON sc.id = ce.subject_class_id
           WHERE ce.student_id = ? AND sc.course_id = ? AND ce.status = 'ACTIVE'
           LIMIT 1`
        ).get(user.id, row.course_id);
        if (!enrolled) fail(403, 'RESOURCE_ACCESS_DENIED', 'Bạn không có quyền truy cập phương tiện câu hỏi này.');
      }
    }
    const provider = row.storage_provider || 'LOCAL_DISK';
    const stat = await store.statObject(row.storage_key, provider);
    if (!stat.exists) fail(404, 'FILE_MISSING', 'Không tìm thấy tệp phương tiện trên máy chủ.');

    const total = stat.size;
    const contentType = row.mime_type || 'application/octet-stream';
    if (req && req.method === 'HEAD') {
      raw(200, { 'Content-Type': contentType, 'Accept-Ranges': 'bytes', 'Content-Length': String(total), 'X-Content-Type-Options': 'nosniff' }, '');
      return;
    }
    const rangeHeader = req && req.headers ? req.headers['range'] : undefined;
    if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const m = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
      if (!m) {
        raw(416, { 'Content-Range': `bytes */${total}` }, '');
        return;
      }
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : Math.min(start + 2 * 1024 * 1024 - 1, total - 1);
      if (!m[1] && m[2]) {
        const suffixLen = parseInt(m[2], 10);
        start = Math.max(0, total - suffixLen);
        end = total - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start >= total || start > end) {
        raw(416, { 'Content-Range': `bytes */${total}` }, '');
        return;
      }
      end = Math.min(end, total - 1);
      await store.streamObjectToResponse({
        res,
        raw,
        status: 206,
        headers: {
          'Content-Type': contentType,
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': String(end - start + 1),
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
        },
        storageKey: row.storage_key,
        storageProvider: provider,
        start,
        end,
        size: total,
      });
      return;
    }
    await store.streamObjectToResponse({
      res,
      raw,
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(total),
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
      storageKey: row.storage_key,
      storageProvider: provider,
      size: total,
    });
  });
  // ---------- 1. Cây thư mục dùng chung cho cả 2 Kho (100% động từ Cây nội dung)
  route('GET', '/banks/tree', async ({ db, user, url }) => {
    const { allowedCourses } = await resolveCourseFilterScope(db, user, url);
    const rawScope = (url.searchParams.get('bank_scope') || '').trim();
    const bankScope = BANK_SCOPES.includes(rawScope) ? rawScope : null;
    const scopeSql = bankScope ? "AND COALESCE(bank_scope, 'TEACHING_BANK') = ?" : '';

    const tree = await mapAsync(allowedCourses, async (c) => {
      const topics = await buildCourseTree(db, c.id, { bankScope });
      const qParams = bankScope ? [c.id, bankScope] : [c.id];
      const qAll = Number((await db.prepare(`SELECT COUNT(*) n FROM question_bank_items WHERE course_id = ? ${scopeSql} AND deleted_at IS NULL`).get(...qParams))?.n || 0);
      const qOfficial = Number((await db.prepare(`SELECT COUNT(*) n FROM question_bank_items WHERE course_id = ? ${scopeSql} AND COALESCE(workflow_status, 'OFFICIAL') = 'OFFICIAL' AND deleted_at IS NULL`).get(...qParams))?.n || 0);
      const aAll = Number((await db.prepare(`SELECT COUNT(*) n FROM assignment_bank_items WHERE course_id = ? ${scopeSql} AND deleted_at IS NULL`).get(...qParams))?.n || 0);
      const rAll = Number((await db.prepare(`SELECT COUNT(*) n FROM learning_resources WHERE course_id = ? AND class_id IS NULL ${scopeSql} AND deleted_at IS NULL`).get(...qParams))?.n || 0);
      let paperSetsCount = 0;
      let blueprintsCount = 0;
      let examTemplatesCount = 0;
      try {
        paperSetsCount = Number((await db.prepare('SELECT COUNT(*) n FROM exam_paper_sets WHERE course_id = ? AND deleted_at IS NULL').get(c.id))?.n || 0);
        const bpSql = bankScope
          ? "SELECT COUNT(*) n FROM exam_blueprints WHERE course_id = ? AND COALESCE(bank_scope, 'EXAM_BANK') = ? AND deleted_at IS NULL"
          : 'SELECT COUNT(*) n FROM exam_blueprints WHERE course_id = ? AND deleted_at IS NULL';
        blueprintsCount = Number((await db.prepare(bpSql).get(...(bankScope ? [c.id, bankScope] : [c.id])))?.n || 0);
        const cetSql = bankScope
          ? "SELECT COUNT(*) n FROM course_exam_templates WHERE course_id = ? AND COALESCE(status, 'ACTIVE') <> 'ARCHIVED' AND deleted_at IS NULL AND COALESCE(bank_scope, 'EXAM_BANK') = ?"
          : "SELECT COUNT(*) n FROM course_exam_templates WHERE course_id = ? AND COALESCE(status, 'ACTIVE') <> 'ARCHIVED' AND deleted_at IS NULL";
        examTemplatesCount = Number((await db.prepare(cetSql).get(...(bankScope ? [c.id, bankScope] : [c.id])))?.n || 0);
      } catch { /* optional tables before migration */ }

      return {
        id: c.id,
        code: c.code,
        title: c.title,
        subject: c.subject || '',
        questions_count: qAll,
        official_questions_count: qOfficial,
        draft_questions_count: Math.max(0, qAll - qOfficial),
        assignments_count: aAll,
        resources_count: rAll,
        paper_sets_count: paperSetsCount,
        blueprints_count: blueprintsCount,
        exam_templates_count: examTemplatesCount,
        can_edit: await canEditCourseDraft(db, user, c),
        topics,
      };
    });
    return { bank_scope: bankScope || 'ALL', courses: tree };
  });

  // ---------- 2. NGÂN HÀNG CÂU HỎI (TEACHING BANK / EXAM BANK)
  route('GET', '/banks/questions', async ({ db, user, url }) => {
    const { allowedCourses } = await resolveCourseFilterScope(db, user, url);
    const { page, size, offset } = pageParams(url, 30, 200);
    const { where, params } = buildBankScopeWhere('qb', url, allowedCourses.map((c) => c.id));
    const bankScope = (url.searchParams.get('bank_scope') || 'TEACHING_BANK').trim();
    if (bankScope !== 'ALL') {
      const validScope = BANK_SCOPES.includes(bankScope) ? bankScope : 'TEACHING_BANK';
      where.push("COALESCE(qb.bank_scope, 'TEACHING_BANK') = ?");
      params.push(validScope);
    }
    const q = (url.searchParams.get('q') || '').trim();
    if (q) {
      where.push("(LOWER(qb.prompt) LIKE LOWER(?) OR LOWER(qb.tags_json) LIKE LOWER(?) OR LOWER(COALESCE(ra.asset_code, '')) LIKE LOWER(?))");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    // Bảo lưu mệnh đề scope + tìm kiếm trước các bộ lọc trạng thái/loại/độ khó để tính thanh thống kê
    const statsWhere = [...where];
    const statsParams = [...params];

    const wfStatus = (url.searchParams.get('workflow_status') || '').trim();
    if (wfStatus) {
      where.push("COALESCE(ra.workflow_status, qb.workflow_status, 'OFFICIAL') = ?");
      params.push(wfStatus);
    } else if (['1', 'true'].includes((url.searchParams.get('only_official') || '').toLowerCase())) {
      where.push("COALESCE(ra.workflow_status, qb.workflow_status, 'OFFICIAL') = 'OFFICIAL'");
    }
    const calStatus = (url.searchParams.get('calibration_status') || '').trim().toLowerCase();
    if (calStatus === 'calibrated') {
      where.push('COALESCE(qb.response_count, 0) > 0');
    } else if (calStatus === 'uncalibrated') {
      where.push('COALESCE(qb.response_count, 0) = 0');
    }
    const minResponsesRaw = Number(url.searchParams.get('min_responses'));
    if (Number.isFinite(minResponsesRaw) && minResponsesRaw > 0) {
      where.push('COALESCE(qb.response_count, 0) >= ?');
      params.push(Math.floor(minResponsesRaw));
    }
    const outcomeFilter = (url.searchParams.get('outcome_id') || url.searchParams.get('clo_id') || '').trim();
    if (outcomeFilter) {
      where.push("(qb.clo_id = ? OR EXISTS (SELECT 1 FROM outcome_assessment_links oal WHERE oal.source_type = 'QUESTION' AND oal.source_id = qb.id AND oal.outcome_id = ?))");
      params.push(outcomeFilter, outcomeFilter);
    }
    const qType = url.searchParams.get('question_type');
    if (qType) { where.push('qb.question_type = ?'); params.push(qType); }
    const diff = url.searchParams.get('difficulty');
    if (diff) { where.push('qb.difficulty = ?'); params.push(diff); }

    const joins = `
      FROM question_bank_items qb
      LEFT JOIN courses c ON c.id = qb.course_id
      LEFT JOIN lessons l ON l.id = qb.lesson_id
      LEFT JOIN chapters ch ON ch.id = COALESCE(l.chapter_id, qb.chapter_id)
      LEFT JOIN course_topics t ON t.id = COALESCE(ch.topic_id, qb.topic_id)
      LEFT JOIN course_clos clo ON clo.id = qb.clo_id
      LEFT JOIN resource_assets ra ON ra.id = qb.asset_id
    `;
    const whereSql = where.join(' AND ');
    const statsWhereSql = statsWhere.join(' AND ');
    const [totalRow, statsRow, rows] = await Promise.all([
      db.prepare(`SELECT COUNT(*) n ${joins} WHERE ${whereSql}`).get(...params),
      db.prepare(
        `SELECT COUNT(*) AS total_count,
                SUM(CASE WHEN qb.question_type <> 'SHORT_ANSWER' THEN 1 ELSE 0 END) AS mcq_count,
                SUM(CASE WHEN qb.question_type = 'SHORT_ANSWER' THEN 1 ELSE 0 END) AS essay_count,
                SUM(CASE WHEN COALESCE(qb.difficulty, 'MEDIUM') = 'EASY' THEN 1 ELSE 0 END) AS easy_count,
                SUM(CASE WHEN COALESCE(qb.difficulty, 'MEDIUM') = 'MEDIUM' THEN 1 ELSE 0 END) AS medium_count,
                SUM(CASE WHEN qb.difficulty = 'HARD' THEN 1 ELSE 0 END) AS hard_count,
                SUM(CASE WHEN qb.difficulty = 'VERY_HARD' THEN 1 ELSE 0 END) AS very_hard_count,
                SUM(CASE WHEN COALESCE(ra.workflow_status, qb.workflow_status, 'OFFICIAL') = 'OFFICIAL' THEN 1 ELSE 0 END) AS official_count,
                SUM(CASE WHEN COALESCE(ra.workflow_status, qb.workflow_status, 'OFFICIAL') = 'APPROVED' THEN 1 ELSE 0 END) AS approved_count,
                SUM(CASE WHEN COALESCE(ra.workflow_status, qb.workflow_status, 'OFFICIAL') = 'REVIEW' THEN 1 ELSE 0 END) AS review_count,
                SUM(CASE WHEN COALESCE(ra.workflow_status, qb.workflow_status, 'OFFICIAL') = 'DRAFT' THEN 1 ELSE 0 END) AS draft_count
         ${joins} WHERE ${statsWhereSql}`
      ).get(...statsParams),
      db
        .prepare(
          `SELECT qb.*, c.code AS course_code, c.title AS course_title,
                  t.id AS resolved_topic_id, t.title AS topic_title,
                  ch.id AS resolved_chapter_id, ch.title AS chapter_title,
                  l.title AS lesson_title,
                  clo.code AS clo_code,
                  ra.asset_code AS asset_code,
                  ra.workflow_status AS asset_workflow_status,
                  ra.current_version_number AS asset_version_number,
                  (SELECT COUNT(*) FROM lesson_resource_links lrl WHERE lrl.asset_id = qb.asset_id AND lrl.is_active = 1) AS links_count
           ${joins} WHERE ${whereSql} ORDER BY qb.updated_at DESC LIMIT ? OFFSET ?`
        )
        .all(...params, size, offset),
    ]);
    const total = Number(totalRow?.n || 0);
    const qbOutcomesMap = await getSourceOutcomeIdsMap(db, 'QUESTION', rows.map((r) => r.id));

    return {
      items: rows.map((r) => {
        const ak = safeJson(r.answer_key_json, {});
        const meta = safeJson(r.metadata_json, {});
        const linkedOutcomes = qbOutcomesMap.get(r.id) || [];
        const dto = {
          id: r.id,
          asset_code: r.asset_code || '',
          course_id: r.course_id,
          course_code: r.course_code || '',
          course_title: r.course_title || '',
          topic_id: r.resolved_topic_id || r.topic_id || null,
          topic_title: r.topic_title || '',
          chapter_id: r.resolved_chapter_id || r.chapter_id || null,
          chapter_title: r.chapter_title || '',
          lesson_id: r.lesson_id || null,
          lesson_title: r.lesson_title || '',
          subject: r.subject || '',
          question_type: r.question_type,
          prompt: r.prompt,
          options: safeJson(r.options_json, []),
          answer_key: ak,
          points: Number(r.points || 1),
          explanation: r.explanation || '',
          correct_feedback: r.correct_feedback || '',
          wrong_feedback: r.wrong_feedback || '',
          difficulty: r.difficulty || 'MEDIUM',
          tags: safeJson(r.tags_json, []),
          media_url: r.media_url || null,
          media_type: r.media_type || (r.media_url ? 'image' : 'text'),
          media_items: safeJson(r.media_items_json, []),
          child_questions: safeJson(r.child_questions_json, []),
          group_title: meta?.group_title || ak?.group_title || '',
          bank_scope: r.bank_scope || 'TEACHING_BANK',
          asset_id: r.asset_id || null,
          workflow_status: r.asset_workflow_status || r.workflow_status || 'OFFICIAL',
          clo_id: r.clo_id || null,
          clo_code: r.clo_code || '',
          outcomes: linkedOutcomes,
          outcome_ids: linkedOutcomes.map((o) => o.id),
          bloom_level: r.bloom_level || null,
          current_version: Number(r.asset_version_number || r.current_version || 1),
          links_count: Number(r.links_count || (r.lesson_id ? 1 : 0)),
          usage_count: Number(r.usage_count || 0),
          response_count: Number(r.response_count || 0),
          correct_count: Number(r.correct_count || 0),
          actual_difficulty: r.actual_difficulty !== null && r.actual_difficulty !== undefined ? Number(r.actual_difficulty) : null,
          last_calibrated_at: r.last_calibrated_at || null,
          created_at: r.created_at || r.updated_at,
          updated_at: r.updated_at,
        };
        return hydrateQuestionMedia(dto, jwtSecret, user.id);
      }),
      page,
      page_size: size,
      total,
      stats: {
        total_count: Number(statsRow?.total_count || 0),
        mcq_count: Number(statsRow?.mcq_count || 0),
        essay_count: Number(statsRow?.essay_count || 0),
        easy_count: Number(statsRow?.easy_count || 0),
        medium_count: Number(statsRow?.medium_count || 0),
        hard_count: Number(statsRow?.hard_count || 0),
        very_hard_count: Number(statsRow?.very_hard_count || 0),
        official_count: Number(statsRow?.official_count || 0),
        approved_count: Number(statsRow?.approved_count || 0),
        review_count: Number(statsRow?.review_count || 0),
        draft_count: Number(statsRow?.draft_count || 0),
      },
    };
  });

  route('POST', '/banks/questions', async ({ db, user, body }) => {
    const bankScope = oneOf(body, 'bank_scope', BANK_SCOPES, { fallback: 'TEACHING_BANK', label: 'phạm vi ngân hàng' });
    const { lesson, chapter, topic, course } = await assertLeafLessonTarget(db, user, body, body.course_id || null, {
      allowIndependent: true,
    });
    const id = `qb_${crypto.randomBytes(5).toString('hex')}`;
    let spec;
    try {
      spec = normalizeQuestionSpec({ ...body, id: body?.id || id }, 'Câu hỏi ngân hàng');
    } catch (err) {
      if (err instanceof QuizValidationError) fail(422, 'INVALID_QUIZ_SPEC', err.message);
      throw err;
    }
    const difficulty = oneOf(body, 'difficulty', QUESTION_DIFFICULTIES, { fallback: 'MEDIUM', label: 'độ khó' });
    const cloId = body?.clo_id ? text(body, 'clo_id', { max: 64, label: 'CLO' }) : null;
    if (cloId) {
      const clo = await db.prepare('SELECT id FROM course_clos WHERE id = ? AND course_id = ?').get(cloId, course.id);
      if (!clo) fail(422, 'INVALID_CLO_REFERENCE', 'Chuẩn đầu ra CLO không thuộc môn học này.');
    }
    const bloomLevel = parseBloomLevelInput(body?.bloom_level, { strict: true, fallback: null });
    const workflowStatus = 'DRAFT';
    const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12) : [];
    const now = nowIso();

    let assetId = null;
    const groupTitle = spec.answer_key?.group_title || '';
    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO question_bank_items (
           id, course_id, topic_id, chapter_id, lesson_id, subject, question_type, prompt, options_json, answer_key_json,
           points, explanation, correct_feedback, wrong_feedback, difficulty, tags_json,
           media_url, media_type, media_items_json, child_questions_json, metadata_json,
           bank_scope, workflow_status, clo_id, bloom_level, current_version, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      ).run(
        id, course.id, topic?.id || null, chapter?.id || null, lesson?.id || null, course.subject || '',
        spec.question_type, spec.prompt, JSON.stringify(spec.options || []), JSON.stringify(spec.answer_key || {}),
        spec.points, spec.explanation || '', spec.correct_feedback || '', spec.wrong_feedback || '',
        difficulty, JSON.stringify(tags),
        spec.media_url || null, spec.media_type || null, JSON.stringify(spec.media_items || []),
        JSON.stringify(spec.child_questions || []), JSON.stringify({ group_title: groupTitle }),
        bankScope, workflowStatus, cloId, bloomLevel, user.id, now, now
      );
      assetId = await syncLegacyToAssetCore(db, user, {
        legacyTable: 'question_bank_items',
        legacyId: id,
        bankScope,
        assetKind: bankScope === 'EXAM_BANK' ? 'EXAM_QUESTION' : 'PRACTICE_QUESTION',
        courseId: course.id,
        departmentId: course.department_id,
        title: (groupTitle || spec.prompt).slice(0, 180),
        description: spec.explanation || '',
        cloId,
        bloomLevel,
        difficulty,
        tags,
        contentSnapshot: { ...spec, difficulty, clo_id: cloId, bloom_level: bloomLevel, tags },
        workflowStatus,
        lessonId: lesson?.id || null,
        resourceRole: bankScope === 'EXAM_BANK' ? 'ASSESSMENT' : 'PRACTICE',
      });
      const inputOutcomeIds = Array.isArray(body?.outcome_ids)
        ? body.outcome_ids
        : (cloId ? [cloId] : []);
      if (inputOutcomeIds.length > 0) {
        await syncSourceOutcomeLinks(db, {
          courseId: course.id,
          sourceType: 'QUESTION',
          sourceId: id,
          outcomeIds: inputOutcomeIds,
          actorId: user.id,
        });
      }
    });
    const qbOutcomes = (await getSourceOutcomeIdsMap(db, 'QUESTION', [id])).get(id) || [];
    return [201, hydrateQuestionMedia({
      ...spec, id, course_id: course.id, topic_id: topic?.id || null, chapter_id: chapter?.id || null, lesson_id: lesson?.id || null,
      group_title: groupTitle, difficulty, tags, bank_scope: bankScope, asset_id: assetId, workflow_status: workflowStatus,
      outcomes: qbOutcomes, outcome_ids: qbOutcomes.map((o) => o.id),
      clo_id: cloId, bloom_level: bloomLevel, current_version: 1, updated_at: now,
    }, jwtSecret, user.id)];
  });

  route('PATCH', '/banks/questions/:id', async ({ db, user, body, params }) => {
    const row = await db.prepare('SELECT * FROM question_bank_items WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!row) fail(404, 'QUESTION_NOT_FOUND', 'Không tìm thấy câu hỏi.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(row.course_id);
    if (!await canEditCourseDraft(db, user, crs)) fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền sửa câu hỏi này.');
    await assertLegacyItemEditable(db, row);

    let lessonId = row.lesson_id;
    let chapterId = row.chapter_id;
    let topicId = row.topic_id;
    if ('lesson_id' in body && body.lesson_id !== row.lesson_id && body.lesson_id) {
      const target = await assertLeafLessonTarget(db, user, { lesson_id: body.lesson_id, node_level: body.node_level }, crs.id);
      lessonId = target.lesson.id;
      chapterId = target.chapter.id;
      topicId = target.topic?.id || null;
    }

    const merged = {
      id: row.id,
      question_type: body.question_type || row.question_type,
      prompt: body.prompt !== undefined ? body.prompt : row.prompt,
      options: body.options !== undefined ? body.options : safeJson(row.options_json, []),
      answer_key: body.answer_key !== undefined ? body.answer_key : safeJson(row.answer_key_json, {}),
      points: body.points !== undefined ? body.points : row.points,
      explanation: body.explanation !== undefined ? body.explanation : row.explanation,
      correct_feedback: body.correct_feedback !== undefined ? body.correct_feedback : row.correct_feedback,
      wrong_feedback: body.wrong_feedback !== undefined ? body.wrong_feedback : row.wrong_feedback,
      media_url: body.media_url !== undefined ? body.media_url : row.media_url,
      media_type: body.media_type !== undefined ? body.media_type : row.media_type,
      media_items: body.media_items !== undefined ? body.media_items : safeJson(row.media_items_json, []),
      child_questions: body.child_questions !== undefined ? body.child_questions : safeJson(row.child_questions_json, []),
      group_title: body.group_title ?? body.title ?? safeJson(row.metadata_json, {}).group_title,
    };
    let spec;
    try {
      spec = normalizeQuestionSpec(merged, 'Câu hỏi ngân hàng');
    } catch (err) {
      if (err instanceof QuizValidationError) fail(422, 'INVALID_QUIZ_SPEC', err.message);
      throw err;
    }
    const difficulty = 'difficulty' in body ? oneOf(body, 'difficulty', QUESTION_DIFFICULTIES, { required: true }) : row.difficulty;
    const cloId = 'clo_id' in body ? (body.clo_id ? String(body.clo_id).trim() : null) : row.clo_id;
    const bloomLevel = 'bloom_level' in body
      ? parseBloomLevelInput(body.bloom_level, { strict: true, fallback: null })
      : (row.bloom_level || null);
    const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12) : safeJson(row.tags_json, []);
    const groupTitle = spec.answer_key?.group_title || '';
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare(
        `UPDATE question_bank_items SET topic_id = ?, chapter_id = ?, lesson_id = ?, question_type = ?, prompt = ?,
           options_json = ?, answer_key_json = ?, points = ?, explanation = ?, correct_feedback = ?, wrong_feedback = ?,
           media_url = ?, media_type = ?, media_items_json = ?, child_questions_json = ?, metadata_json = ?,
           difficulty = ?, clo_id = ?, bloom_level = ?, tags_json = ?, updated_at = ? WHERE id = ?`
      ).run(
        topicId, chapterId, lessonId, spec.question_type, spec.prompt,
        JSON.stringify(spec.options || []), JSON.stringify(spec.answer_key || {}), spec.points,
        spec.explanation || '', spec.correct_feedback || '', spec.wrong_feedback || '',
        spec.media_url || null, spec.media_type || null, JSON.stringify(spec.media_items || []),
        JSON.stringify(spec.child_questions || []), JSON.stringify({ group_title: groupTitle }),
        difficulty, cloId, bloomLevel, JSON.stringify(tags), now, row.id
      );
      await syncLegacyToAssetCore(db, user, {
        legacyTable: 'question_bank_items',
        legacyId: row.id,
        bankScope: row.bank_scope || 'TEACHING_BANK',
        assetKind: row.bank_scope === 'EXAM_BANK' ? 'EXAM_QUESTION' : 'PRACTICE_QUESTION',
        courseId: row.course_id,
        title: (groupTitle || spec.prompt).slice(0, 180),
        description: spec.explanation || '',
        cloId,
        bloomLevel,
        difficulty,
        tags,
        contentSnapshot: { ...spec, difficulty, clo_id: cloId, bloom_level: bloomLevel, tags },
      });
      if ('outcome_ids' in body || 'clo_id' in body) {
        const nextIds = Array.isArray(body.outcome_ids) ? body.outcome_ids : (cloId ? [cloId] : []);
        await syncSourceOutcomeLinks(db, {
          courseId: row.course_id,
          sourceType: 'QUESTION',
          sourceId: row.id,
          outcomeIds: nextIds,
          actorId: user.id,
        });
      }
    });
    const updatedOutcomes = (await getSourceOutcomeIdsMap(db, 'QUESTION', [row.id])).get(row.id) || [];
    return hydrateQuestionMedia({
      ...spec, id: row.id, lesson_id: lessonId, chapter_id: chapterId, topic_id: topicId,
      group_title: groupTitle, difficulty, clo_id: updatedOutcomes[0]?.id || cloId, bloom_level: bloomLevel, tags,
      outcomes: updatedOutcomes, outcome_ids: updatedOutcomes.map((o) => o.id),
      bank_scope: row.bank_scope || 'TEACHING_BANK', asset_id: row.asset_id || null,
      workflow_status: row.workflow_status || 'OFFICIAL', updated_at: now,
    }, jwtSecret, user.id);
  });

  route('POST', '/banks/questions/import', async ({ db, user, body }) => {
    const bankScope = oneOf(body, 'bank_scope', BANK_SCOPES, { fallback: 'TEACHING_BANK', label: 'phạm vi ngân hàng' });
    const { lesson, chapter, topic, course } = await assertLeafLessonTarget(db, user, body, body.course_id || null, {
      allowIndependent: true,
    });
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length || items.length > 200) fail(422, 'VALIDATION_ERROR', 'Cần gửi từ 1 đến 200 câu hỏi để import.');
    const workflowStatus = 'DRAFT';
    const now = nowIso();
    const createdIds = [];
    await tx(db, async () => {
      for (const [idx, raw] of (items).entries()) {
        const id = `qb_${crypto.randomBytes(5).toString('hex')}`;
        let spec;
        try {
          spec = normalizeQuestionSpec({ ...raw, id: raw?.id || id }, `Câu hỏi #${idx + 1}`);
        } catch (err) {
          if (err instanceof QuizValidationError) fail(422, 'INVALID_QUIZ_SPEC', err.message);
          throw err;
        }
        const diff = QUESTION_DIFFICULTIES.includes(raw.difficulty) ? raw.difficulty : 'MEDIUM';
        const cloId = raw.clo_id ? String(raw.clo_id).trim() : (body.clo_id ? String(body.clo_id).trim() : null);
        const itemTopicId = raw.topic_id ? String(raw.topic_id).trim() : (topic?.id || null);
        const itemChapterId = raw.chapter_id ? String(raw.chapter_id).trim() : (chapter?.id || null);
        const bloom = parseBloomLevelInput(raw.bloom_level ?? body.bloom_level, { strict: false, fallback: null });
        const tags = Array.isArray(raw.tags) ? raw.tags.slice(0, 12) : [];
        const groupTitle = spec.answer_key?.group_title || '';
        await db.prepare(
          `INSERT INTO question_bank_items (
             id, course_id, topic_id, chapter_id, lesson_id, subject, question_type, prompt, options_json, answer_key_json,
             points, explanation, correct_feedback, wrong_feedback, difficulty, tags_json,
             media_url, media_type, media_items_json, child_questions_json, metadata_json,
             bank_scope, workflow_status, clo_id, bloom_level, current_version, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        ).run(
          id, course.id, itemTopicId, itemChapterId, lesson?.id || null, course.subject || '',
          spec.question_type, spec.prompt, JSON.stringify(spec.options || []), JSON.stringify(spec.answer_key || {}),
          spec.points, spec.explanation || '', spec.correct_feedback || '', spec.wrong_feedback || '',
          diff, JSON.stringify(tags),
          spec.media_url || null, spec.media_type || null, JSON.stringify(spec.media_items || []),
          JSON.stringify(spec.child_questions || []), JSON.stringify({ group_title: groupTitle }),
          bankScope, workflowStatus, cloId, bloom, user.id, now, now
        );
        await syncLegacyToAssetCore(db, user, {
          legacyTable: 'question_bank_items',
          legacyId: id,
          bankScope,
          assetKind: bankScope === 'EXAM_BANK' ? 'EXAM_QUESTION' : 'PRACTICE_QUESTION',
          courseId: course.id,
          departmentId: course.department_id,
          title: (groupTitle || spec.prompt).slice(0, 180),
          description: spec.explanation || '',
          cloId,
          bloomLevel: bloom,
          difficulty: diff,
          tags,
          contentSnapshot: { ...spec, difficulty: diff, clo_id: cloId, bloom_level: bloom, tags },
          workflowStatus,
          lessonId: lesson?.id || null,
          resourceRole: bankScope === 'EXAM_BANK' ? 'ASSESSMENT' : 'PRACTICE',
        });
        createdIds.push(id);
      }
    });
    return [201, { imported_count: createdIds.length, lesson_id: lesson?.id || null, bank_scope: bankScope, ids: createdIds }];
  });

  // Quét trùng lặp câu hỏi theo ngữ nghĩa/từ khóa (không phụ thuộc AI ngoài)
  route('POST', '/banks/questions/check-duplicates', async ({ db, user, body }) => {
    const prompt = text(body, 'prompt', { required: true, min: 3, max: 3000, label: 'nội dung câu hỏi' });
    const rawThreshold = Number(body?.threshold ?? 0.65);
    const threshold = Number.isFinite(rawThreshold) ? Math.max(0.4, Math.min(0.95, rawThreshold)) : 0.65;
    const excludeId = body?.exclude_id ? String(body.exclude_id).trim() : null;
    const courseId = body?.course_id ? String(body.course_id).trim() : null;
    const bankScope = body?.bank_scope && BANK_SCOPES.includes(body.bank_scope) ? body.bank_scope : 'ALL';

    const scope = courseScopeSql(user, 'c');
    const where = ['qb.deleted_at IS NULL', `(${scope.sql})`];
    const params = [...scope.params];
    if (courseId) {
      const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
      if (!crs) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
      if (!await canViewCourse(db, user, crs)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền truy cập môn học này.');
      where.push('qb.course_id = ?');
      params.push(courseId);
    }
    if (bankScope !== 'ALL') {
      where.push("COALESCE(qb.bank_scope, 'TEACHING_BANK') = ?");
      params.push(bankScope);
    }
    if (excludeId) {
      where.push('qb.id <> ?');
      params.push(excludeId);
    }

    const candidates = await db
      .prepare(
        `SELECT qb.id, qb.course_id, qb.prompt, qb.question_type, qb.difficulty, qb.bank_scope,
                qb.asset_id, qb.workflow_status, c.code AS course_code, c.title AS course_title,
                ra.asset_code, ra.workflow_status AS asset_workflow_status
         FROM question_bank_items qb
         JOIN courses c ON c.id = qb.course_id
         LEFT JOIN resource_assets ra ON ra.id = qb.asset_id
         WHERE ${where.join(' AND ')}
         ORDER BY qb.updated_at DESC
         LIMIT 600`
      )
      .all(...params);

    const matches = [];
    for (const row of candidates) {
      const sim = computeTextSimilarity(prompt, row.prompt);
      if (sim >= threshold) {
        const pct = Math.round(sim * 100);
        const verdict = pct >= 90 ? 'TRÙNG KHỚP' : pct >= 80 ? 'RẤT GIỐNG' : 'TƯƠNG ĐỒNG';
        matches.push({
          matched_question_id: row.id,
          asset_id: row.asset_id || null,
          asset_code: row.asset_code || row.id,
          course_id: row.course_id,
          course_code: row.course_code || '',
          course_title: row.course_title || '',
          bank_scope: row.bank_scope || 'TEACHING_BANK',
          question_type: row.question_type,
          difficulty: row.difficulty || 'MEDIUM',
          workflow_status: row.asset_workflow_status || row.workflow_status || 'DRAFT',
          matched_prompt: row.prompt,
          similarity_pct: pct,
          verdict,
        });
      }
    }
    matches.sort((a, b) => b.similarity_pct - a.similarity_pct);
    const topMatches = matches.slice(0, 15);
    return {
      has_duplicates: topMatches.length > 0,
      threshold_pct: Math.round(threshold * 100),
      total_scanned: candidates.length,
      recommendation:
        topMatches.length > 0
          ? `Phát hiện ${topMatches.length} câu hỏi có độ tương đồng từ ${Math.round(threshold * 100)}% trở lên. Hãy kiểm tra trước khi lưu mới để tránh trùng kho.`
          : 'Không phát hiện câu hỏi trùng lặp trong phạm vi kiểm tra.',
      matches: topMatches,
    };
  });

  // Thao tác hàng loạt cho nhiều câu hỏi (xóa, đổi độ khó, gửi thẩm định, phê duyệt, chuyển chương/mục)
  route('POST', '/banks/questions/bulk-action', async ({ db, user, body }) => {
    const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.map((x) => String(x).trim()).filter(Boolean))].slice(0, 100) : [];
    if (!ids.length) fail(422, 'VALIDATION_ERROR', 'Vui lòng chọn ít nhất 1 câu hỏi.');
    const action = oneOf(body, 'action', ['delete', 'set_difficulty', 'submit_review', 'approve', 'move_curriculum'], { required: true, label: 'thao tác hàng loạt' });
    const difficulty = action === 'set_difficulty'
      ? oneOf(body, 'difficulty', QUESTION_DIFFICULTIES, { required: true, label: 'độ khó' })
      : null;
    const targetTopicInput = typeof body?.topic_id === 'string' && body.topic_id.trim() ? body.topic_id.trim() : null;
    const targetChapterInput = typeof body?.chapter_id === 'string' && body.chapter_id.trim() ? body.chapter_id.trim() : null;
    const targetLessonInput = typeof body?.lesson_id === 'string' && body.lesson_id.trim() ? body.lesson_id.trim() : null;

    const now = nowIso();
    let affected = 0;
    const skipped = [];

    await tx(db, async () => {
      for (const qid of ids) {
        const row = await db.prepare('SELECT * FROM question_bank_items WHERE id = ? AND deleted_at IS NULL').get(qid);
        if (!row) {
          skipped.push({ id: qid, reason: 'Không tìm thấy câu hỏi.' });
          continue;
        }
        const crs = row.course_id ? await db.prepare('SELECT * FROM courses WHERE id = ?').get(row.course_id) : null;
        let asset = null;
        if (row.asset_id) {
          asset = await db.prepare('SELECT * FROM resource_assets WHERE id = ? AND deleted_at IS NULL').get(row.asset_id);
        }
        const wfStatus = asset?.workflow_status || row.workflow_status || 'DRAFT';

        if (action === 'approve') {
          if (!['REVIEW', 'APPROVED'].includes(wfStatus)) {
            skipped.push({
              id: qid,
              reason: wfStatus === 'OFFICIAL'
                ? 'Câu hỏi đã ở trạng thái Chính thức.'
                : 'Chỉ câu hỏi đã gửi duyệt mới có thể phê duyệt hàng loạt.',
            });
            continue;
          }
          if (asset) {
            const wf = await resolveWorkflowConfig(db, {
              bankScope: asset.bank_scope,
              assetKind: asset.asset_kind,
              departmentId: asset.department_id,
            });
            const caps = await computeAssetCapabilities(db, user, asset, wf);
            const curLevel = Number(asset.current_approval_level || 0);
            const reqLevels = Number(wf.required_levels || asset.required_approval_levels || 1);

            let wfAction = 'APPROVE_STEP';
            let toStatus = wfStatus;
            let nextLevel = curLevel;
            let logComment = 'Phê duyệt hàng loạt';

            if (wfStatus === 'REVIEW') {
              if (!caps.can_approve_step) {
                skipped.push({ id: qid, reason: 'Bạn không có quyền phê duyệt câu hỏi này (hoặc không được tự duyệt).' });
                continue;
              }
              nextLevel = curLevel + 1;
              toStatus = nextLevel >= reqLevels
                ? (wf.require_official_release ? 'APPROVED' : 'OFFICIAL')
                : 'REVIEW';
            } else {
              if (!caps.can_publish_official) {
                skipped.push({ id: qid, reason: 'Bạn không có quyền công bố Chính thức cho câu hỏi này.' });
                continue;
              }
              wfAction = 'PUBLISH_OFFICIAL';
              toStatus = 'OFFICIAL';
              nextLevel = reqLevels;
              logComment = 'Công bố Chính thức hàng loạt';
            }

            await db.prepare(
              `UPDATE resource_assets
               SET workflow_status = ?, workflow_config_id = ?, current_approval_level = ?, required_approval_levels = ?,
                   approved_by = CASE WHEN ? = 'APPROVED' THEN ? ELSE approved_by END,
                   approved_at = CASE WHEN ? = 'APPROVED' THEN ? ELSE approved_at END,
                   official_published_by = CASE WHEN ? = 'OFFICIAL' THEN ? ELSE official_published_by END,
                   official_published_at = CASE WHEN ? = 'OFFICIAL' THEN ? ELSE official_published_at END,
                   official_version_id = CASE WHEN ? = 'OFFICIAL' THEN latest_version_id ELSE official_version_id END,
                   updated_at = ?
               WHERE id = ?`
            ).run(
              toStatus, wf.id, nextLevel, reqLevels,
              toStatus, user.id,
              toStatus, now,
              toStatus, user.id,
              toStatus, now,
              toStatus,
              now, asset.id
            );

            if (asset.latest_version_id) {
              await db.prepare('UPDATE resource_asset_versions SET workflow_status = ? WHERE id = ?').run(toStatus, asset.latest_version_id);
            }

            await db.prepare(
              `INSERT INTO resource_workflow_logs (
                 id, asset_id, asset_version_number, from_status, to_status, action, approval_level,
                 comment, actor_id, actor_name, actor_roles_json, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              `rwl_${crypto.randomBytes(5).toString('hex')}`,
              asset.id,
              Number(asset.current_version_number || 1),
              wfStatus,
              toStatus,
              wfAction,
              nextLevel,
              logComment,
              user.id,
              user.full_name || '',
              JSON.stringify(user.roles || []),
              now
            );

            const updated = await db.prepare('SELECT * FROM resource_assets WHERE id = ?').get(asset.id);
            await syncAssetToLegacyRecord(db, updated, now);
            affected++;
            continue;
          }

          if (!isAdmin(user) && !canApproveDepartmentAcademic(user, crs?.department_id || null)) {
            skipped.push({ id: qid, reason: 'Bạn không có quyền phê duyệt câu hỏi này.' });
            continue;
          }
          const nextLegacyStatus = wfStatus === 'REVIEW' ? 'APPROVED' : 'OFFICIAL';
          await db.prepare('UPDATE question_bank_items SET workflow_status = ?, updated_at = ? WHERE id = ?').run(nextLegacyStatus, now, qid);
          affected++;
          continue;
        }

        if (!crs || !await canEditCourseDraft(db, user, crs)) {
          skipped.push({ id: qid, reason: 'Không có quyền biên tập môn học này.' });
          continue;
        }
        if (action === 'move_curriculum') {
          if (['REVIEW', 'APPROVED', 'OFFICIAL'].includes(wfStatus) && !isAdmin(user)) {
            skipped.push({ id: qid, reason: `Câu hỏi đang ở trạng thái ${wfStatus}, chỉ Quản trị viên mới được phân loại lại vị trí đề cương.` });
            continue;
          }
          let resolvedLessonId = null;
          let resolvedChapterId = null;
          let resolvedTopicId = null;
          if (targetLessonInput) {
            const target = await resolveLessonTreeIds(db, targetLessonInput);
            if (!target || target.course?.id !== row.course_id) {
              skipped.push({ id: qid, reason: 'Bài học đích không thuộc môn học của câu hỏi.' });
              continue;
            }
            resolvedLessonId = target.lesson.id;
            resolvedChapterId = target.chapter.id;
            resolvedTopicId = target.topic?.id || null;
          } else if (targetChapterInput) {
            const ch = await db.prepare('SELECT * FROM chapters WHERE id = ? AND course_id = ?').get(targetChapterInput, row.course_id);
            if (!ch) {
              skipped.push({ id: qid, reason: 'Chương đích không thuộc môn học của câu hỏi.' });
              continue;
            }
            resolvedChapterId = ch.id;
            resolvedTopicId = ch.topic_id || null;
          } else if (targetTopicInput) {
            const tp = await db.prepare('SELECT * FROM course_topics WHERE id = ? AND course_id = ?').get(targetTopicInput, row.course_id);
            if (!tp) {
              skipped.push({ id: qid, reason: 'Chủ đề đích không thuộc môn học của câu hỏi.' });
              continue;
            }
            resolvedTopicId = tp.id;
          }

          await db.prepare(
            'UPDATE question_bank_items SET topic_id = ?, chapter_id = ?, lesson_id = ?, updated_at = ? WHERE id = ?'
          ).run(resolvedTopicId, resolvedChapterId, resolvedLessonId, now, qid);
          if (row.asset_id) {
            await db.prepare('UPDATE resource_assets SET updated_at = ? WHERE id = ?').run(now, row.asset_id);
          }
          affected++;
          continue;
        }

        if (['REVIEW', 'APPROVED', 'OFFICIAL'].includes(wfStatus)) {
          skipped.push({ id: qid, reason: `Câu hỏi đang ở trạng thái ${wfStatus}, không thể sửa/xóa hàng loạt.` });
          continue;
        }

        if (action === 'delete') {
          await db.prepare('UPDATE question_bank_items SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, qid);
          if (row.asset_id) {
            await db.prepare('UPDATE resource_assets SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.asset_id);
            await db.prepare('UPDATE lesson_resource_links SET is_active = 0 WHERE asset_id = ?').run(row.asset_id);
          }
          affected++;
        } else if (action === 'set_difficulty') {
          await db.prepare('UPDATE question_bank_items SET difficulty = ?, updated_at = ? WHERE id = ?').run(difficulty, now, qid);
          if (row.asset_id) {
            await db.prepare('UPDATE resource_assets SET difficulty = ?, updated_at = ? WHERE id = ?').run(difficulty, now, row.asset_id);
          }
          affected++;
        } else if (action === 'submit_review') {
          await db.prepare("UPDATE question_bank_items SET workflow_status = 'REVIEW', updated_at = ? WHERE id = ?").run(now, qid);
          if (row.asset_id) {
            await db.prepare("UPDATE resource_assets SET workflow_status = 'REVIEW', submitted_at = ?, updated_at = ? WHERE id = ?").run(now, now, row.asset_id);
            await db.prepare(
              `INSERT INTO resource_workflow_logs (
                 id, asset_id, asset_version_number, from_status, to_status, action, approval_level,
                 comment, actor_id, actor_name, actor_roles_json, created_at
               ) VALUES (?, ?, ?, ?, 'REVIEW', 'SUBMIT_REVIEW', 0, 'Gửi thẩm định hàng loạt', ?, ?, ?, ?)`
            ).run(
              `rwl_${crypto.randomBytes(5).toString('hex')}`,
              row.asset_id,
              Number(asset?.current_version_number || row.current_version || 1),
              wfStatus,
              user.id,
              user.full_name || '',
              JSON.stringify(user.roles || []),
              now
            );
          }
          affected++;
        }
      }
    });

    return { action, affected_count: affected, skipped };
  });

  route('GET', '/banks/questions/export', async ({ db, user, url }) => {
    const { allowedCourses } = await resolveCourseFilterScope(db, user, url);
    const { where, params } = buildBankScopeWhere('qb', url, allowedCourses.map((c) => c.id));
    const rows = await db
      .prepare(`SELECT qb.* FROM question_bank_items qb LEFT JOIN lessons l ON l.id = qb.lesson_id LEFT JOIN chapters ch ON ch.id = COALESCE(l.chapter_id, qb.chapter_id) WHERE ${where.join(' AND ')} ORDER BY qb.created_at`)
      .all(...params);
    return {
      exported_at: nowIso(),
      total: rows.length,
      items: rows.map((r) => ({
        lesson_id: r.lesson_id,
        question_type: r.question_type,
        prompt: r.prompt,
        options: safeJson(r.options_json, []),
        answer_key: safeJson(r.answer_key_json, {}),
        points: Number(r.points || 1),
        difficulty: r.difficulty,
        explanation: r.explanation || '',
        tags: safeJson(r.tags_json, []),
        media_url: r.media_url || null,
        media_type: r.media_type || null,
        media_items: safeJson(r.media_items_json, []),
        child_questions: safeJson(r.child_questions_json, []),
        group_title: safeJson(r.metadata_json, {})?.group_title || '',
      })),
    };
  });

  route('DELETE', '/banks/questions/:id', async ({ db, user, params }) => {
    const row = await db.prepare('SELECT * FROM question_bank_items WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!row) fail(404, 'QUESTION_NOT_FOUND', 'Không tìm thấy câu hỏi.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(row.course_id);
    if (!await canEditCourseDraft(db, user, crs)) fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền xóa câu hỏi này.');
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('UPDATE question_bank_items SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);
      if (row.asset_id) {
        await db.prepare('UPDATE resource_assets SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.asset_id);
        await db.prepare('UPDATE lesson_resource_links SET is_active = 0 WHERE asset_id = ?').run(row.asset_id);
      }
    });
    return { deleted_id: row.id };
  });

  // ---------- 3. NGÂN HÀNG BÀI TẬP (ASSIGNMENT BANK)
  route('GET', '/banks/assignments', async ({ db, user, url }) => {
    const { allowedCourses } = await resolveCourseFilterScope(db, user, url);
    const { page, size, offset } = pageParams(url, 30, 200);
    const { where, params } = buildBankScopeWhere('ab', url, allowedCourses.map((c) => c.id));
    const bankScope = (url.searchParams.get('bank_scope') || 'ALL').trim();
    if (bankScope !== 'ALL' && BANK_SCOPES.includes(bankScope)) {
      where.push("COALESCE(ab.bank_scope, 'TEACHING_BANK') = ?");
      params.push(bankScope);
    }
    const wfStatus = (url.searchParams.get('workflow_status') || '').trim();
    if (wfStatus) {
      where.push("COALESCE(ra.workflow_status, ab.workflow_status, 'OFFICIAL') = ?");
      params.push(wfStatus);
    } else if (['1', 'true'].includes((url.searchParams.get('only_official') || '').toLowerCase())) {
      where.push("COALESCE(ra.workflow_status, ab.workflow_status, 'OFFICIAL') = 'OFFICIAL'");
    }
    const q = (url.searchParams.get('q') || '').trim();
    if (q) { where.push("(LOWER(ab.title) LIKE LOWER(?) OR LOWER(ab.description) LIKE LOWER(?))"); params.push(`%${q}%`, `%${q}%`); }

    const joins = `
      FROM assignment_bank_items ab
      LEFT JOIN courses c ON c.id = ab.course_id
      LEFT JOIN lessons l ON l.id = ab.lesson_id
      LEFT JOIN chapters ch ON ch.id = COALESCE(l.chapter_id, ab.chapter_id)
      LEFT JOIN course_topics t ON t.id = COALESCE(ch.topic_id, ab.topic_id)
      LEFT JOIN resource_assets ra ON ra.id = ab.asset_id
    `;
    const whereSql = where.join(' AND ');
    const total = (await db.prepare(`SELECT COUNT(*) n ${joins} WHERE ${whereSql}`).get(...params)).n;
    const rows = await db
      .prepare(
        `SELECT ab.*, c.code AS course_code, c.title AS course_title,
                t.id AS resolved_topic_id, t.title AS topic_title,
                ch.id AS resolved_chapter_id, ch.title AS chapter_title,
                l.title AS lesson_title,
                ra.workflow_status AS asset_workflow_status,
                ra.current_version_number AS asset_version_number,
                (SELECT COUNT(*) FROM lesson_resource_links lrl WHERE lrl.asset_id = ab.asset_id AND lrl.is_active = 1) AS links_count
         ${joins} WHERE ${whereSql} ORDER BY ab.updated_at DESC LIMIT ? OFFSET ?`
      )
      .all(...params, size, offset);

    const abOutcomesMap = await getSourceOutcomeIdsMap(db, 'ASSIGNMENT', rows.map((r) => r.id));
    return {
      items: rows.map((r) => {
        const linkedOutcomes = abOutcomesMap.get(r.id) || [];
        const attachments = safeJson(r.attachments_json, []);
        const questionCount = Array.isArray(attachments)
          ? attachments.filter((att) => att && typeof att === 'object' && (att.kind === 'BANK_QUESTION' || att.kind === 'INLINE_ESSAY' || 'bank_question_id' in att || 'prompt' in att)).length
          : 0;
        return {
          ...r,
          topic_id: r.resolved_topic_id || r.topic_id || null,
          chapter_id: r.resolved_chapter_id || r.chapter_id || null,
          allow_resubmit: Boolean(r.allow_resubmit),
          is_mandatory: r.is_mandatory === undefined || r.is_mandatory === null ? true : Boolean(r.is_mandatory),
          rubric: safeJson(r.rubric_json, []),
          attachments,
          question_count: questionCount,
          tags: safeJson(r.tags_json, []),
          bank_scope: r.bank_scope || 'TEACHING_BANK',
          asset_id: r.asset_id || null,
          workflow_status: r.asset_workflow_status || r.workflow_status || 'OFFICIAL',
          current_version: Number(r.asset_version_number || r.current_version || 1),
          links_count: Number(r.links_count || 1),
          outcomes: linkedOutcomes,
          outcome_ids: linkedOutcomes.map((o) => o.id),
        };
      }),
      page,
      page_size: size,
      total,
    };
  });

  route('GET', '/banks/assignments/:id', async ({ db, user, params }) => {
    const r = await db
      .prepare(
        `SELECT ab.*, c.code AS course_code, c.title AS course_title,
                t.id AS resolved_topic_id, t.title AS topic_title,
                ch.id AS resolved_chapter_id, ch.title AS chapter_title,
                l.title AS lesson_title,
                ra.workflow_status AS asset_workflow_status,
                ra.current_version_number AS asset_version_number,
                (SELECT COUNT(*) FROM lesson_resource_links lrl WHERE lrl.asset_id = ab.asset_id AND lrl.is_active = 1) AS links_count
         FROM assignment_bank_items ab
         LEFT JOIN courses c ON c.id = ab.course_id
         LEFT JOIN lessons l ON l.id = ab.lesson_id
         LEFT JOIN chapters ch ON ch.id = COALESCE(l.chapter_id, ab.chapter_id)
         LEFT JOIN course_topics t ON t.id = COALESCE(ch.topic_id, ab.topic_id)
         LEFT JOIN resource_assets ra ON ra.id = ab.asset_id
         WHERE ab.id = ? AND ab.deleted_at IS NULL`
      )
      .get(params.id);
    if (!r) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập trong ngân hàng.');
    const crs = r.course_id ? await db.prepare('SELECT * FROM courses WHERE id = ?').get(r.course_id) : null;
    if (!crs || !await canViewCourse(db, user, crs)) {
      fail(403, 'BANK_VIEW_FORBIDDEN', 'Bạn không có quyền xem bài tập này.');
    }

    const attachments = safeJson(r.attachments_json, []);
    const questionAttachments = Array.isArray(attachments)
      ? attachments.filter((att) => att && typeof att === 'object' && (att.kind === 'BANK_QUESTION' || att.kind === 'INLINE_ESSAY' || 'bank_question_id' in att || 'prompt' in att))
      : [];
    const bankQIds = [...new Set(
      questionAttachments
        .filter((att) => att.kind !== 'INLINE_ESSAY')
        .map((att) => String(att.bank_question_id || '').trim())
        .filter(Boolean)
    )];
    const liveQMap = new Map();
    if (bankQIds.length > 0) {
      const placeholders = bankQIds.map(() => '?').join(',');
      const qRows = await db
        .prepare(
          `SELECT qb.*, ra.workflow_status AS asset_workflow_status, ra.current_version_number AS asset_version_number
           FROM question_bank_items qb
           LEFT JOIN resource_assets ra ON ra.id = qb.asset_id
           WHERE qb.id IN (${placeholders}) AND qb.deleted_at IS NULL`
        )
        .all(...bankQIds);
      for (const qr of qRows) {
        const ak = safeJson(qr.answer_key_json, {});
        const meta = safeJson(qr.metadata_json, {});
        const dto = {
          id: qr.id,
          course_id: qr.course_id,
          topic_id: qr.topic_id || null,
          chapter_id: qr.chapter_id || null,
          lesson_id: qr.lesson_id || null,
          subject: qr.subject || '',
          question_type: qr.question_type,
          prompt: qr.prompt,
          options: safeJson(qr.options_json, []),
          answer_key: ak,
          points: Number(qr.points || 1),
          explanation: qr.explanation || '',
          correct_feedback: qr.correct_feedback || '',
          wrong_feedback: qr.wrong_feedback || '',
          difficulty: qr.difficulty || 'MEDIUM',
          tags: safeJson(qr.tags_json, []),
          media_url: qr.media_url || null,
          media_type: qr.media_type || (qr.media_url ? 'image' : 'text'),
          media_items: safeJson(qr.media_items_json, []),
          child_questions: safeJson(qr.child_questions_json, []),
          group_title: meta?.group_title || ak?.group_title || '',
          bank_scope: qr.bank_scope || 'TEACHING_BANK',
          asset_id: qr.asset_id || null,
          workflow_status: qr.asset_workflow_status || qr.workflow_status || 'OFFICIAL',
          current_version: Number(qr.asset_version_number || qr.current_version || 1),
          created_at: qr.created_at || qr.updated_at,
          updated_at: qr.updated_at,
        };
        liveQMap.set(qr.id, hydrateQuestionMedia(dto, jwtSecret, user.id));
      }
    }

    const hydratedQuestions = questionAttachments.map((att, idx) => {
      const qid = String(att.bank_question_id || '').trim();
      const live = qid ? liveQMap.get(qid) : null;
      if (live) {
        return {
          ...live,
          points: Number(att.points ?? live.points ?? 1),
        };
      }
      const isInlineEssay = att.kind === 'INLINE_ESSAY';
      const sampleAns = typeof att.sample_answer === 'string' && att.sample_answer.trim() ? att.sample_answer.trim() : '';
      return {
        id: qid || `att_${idx + 1}`,
        course_id: r.course_id,
        topic_id: r.resolved_topic_id || r.topic_id || null,
        chapter_id: r.resolved_chapter_id || r.chapter_id || null,
        lesson_id: r.lesson_id || null,
        subject: '',
        question_type: att.question_type || (isInlineEssay ? 'SHORT_ANSWER' : 'SINGLE_CHOICE'),
        prompt: String(att.prompt || ''),
        options: Array.isArray(att.options) ? att.options : [],
        answer_key: sampleAns ? { sample_answer: sampleAns } : {},
        points: Number(att.points || 1),
        explanation: '',
        difficulty: att.difficulty || 'MEDIUM',
        tags: [],
        bank_scope: r.bank_scope || 'TEACHING_BANK',
        workflow_status: r.asset_workflow_status || r.workflow_status || 'OFFICIAL',
        current_version: 1,
        updated_at: r.updated_at,
      };
    });

    const linkedOutcomes = (await getSourceOutcomeIdsMap(db, 'ASSIGNMENT', [r.id])).get(r.id) || [];
    return {
      ...r,
      topic_id: r.resolved_topic_id || r.topic_id || null,
      chapter_id: r.resolved_chapter_id || r.chapter_id || null,
      allow_resubmit: Boolean(r.allow_resubmit),
      is_mandatory: r.is_mandatory === undefined || r.is_mandatory === null ? true : Boolean(r.is_mandatory),
      rubric: safeJson(r.rubric_json, []),
      attachments,
      question_count: hydratedQuestions.length,
      questions: hydratedQuestions,
      tags: safeJson(r.tags_json, []),
      bank_scope: r.bank_scope || 'TEACHING_BANK',
      asset_id: r.asset_id || null,
      workflow_status: r.asset_workflow_status || r.workflow_status || 'OFFICIAL',
      current_version: Number(r.asset_version_number || r.current_version || 1),
      links_count: Number(r.links_count || 1),
      outcomes: linkedOutcomes,
      outcome_ids: linkedOutcomes.map((o) => o.id),
    };
  });

  route('POST', '/banks/assignments', async ({ db, user, body }) => {
    const bankScope = oneOf(body, 'bank_scope', BANK_SCOPES, { fallback: 'TEACHING_BANK', label: 'phạm vi ngân hàng' });
    const { lesson, chapter, topic, course } = await assertLeafLessonTarget(db, user, body, body.course_id || null, {
      allowIndependent: true,
    });
    const title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên bài tập' });
    const description = text(body, 'description', { max: 2000, label: 'mô tả' }) || '';
    const instructions = text(body, 'instructions', { required: true, max: 10000, label: 'hướng dẫn làm bài' });
    const submissionType = oneOf(body, 'submission_type', ['ONLINE_DIRECT', 'TEXT', 'FILE', 'LINK', 'MIXED'], { fallback: 'MIXED', label: 'hình thức nộp' });
    const maxScore = Number.isFinite(Number(body.max_score)) ? Math.max(1, Math.min(1000, Number(body.max_score))) : 10;
    const maxAttempts = intField(body, 'max_attempts', { min: 1, max: 20, label: 'số lần nộp tối đa' }) ?? 3;
    const allowResubmit = body.allow_resubmit === false ? 0 : 1;
    const dueAt = isoDateTimeField(body, 'due_at', { label: 'hạn nộp' });
    const relDays = dueAt
      ? null
      : (body.relative_due_days === undefined || body.relative_due_days === null || body.relative_due_days === ''
        ? null
        : Math.max(0, Math.min(90, Math.round(Number(body.relative_due_days)))));
    const isMandatory = body.is_mandatory === false ? 0 : 1;
    const workflowStatus = 'DRAFT';
    const rubric = Array.isArray(body.rubric) ? body.rubric.slice(0, 20) : [];
    const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 100) : [];
    const attachedQs = attachments.filter(
      (att) => att && typeof att === 'object' && (att.kind === 'BANK_QUESTION' || att.kind === 'INLINE_ESSAY' || 'bank_question_id' in att || 'prompt' in att)
    );
    if (attachedQs.length > 0) {
      const qTotal = Math.round(attachedQs.reduce((sum, q) => sum + (Number(q.points) || 0), 0) * 100) / 100;
      if (Math.abs(qTotal - maxScore) > 0.01) {
        fail(
          422,
          'ASSIGNMENT_SCORE_MISMATCH',
          `Tổng điểm các câu hỏi (${qTotal} điểm) phải bằng Điểm tối đa của bài tập (${maxScore} điểm).`
        );
      }
    }
    const tags = Array.isArray(body.tags) ? body.tags.slice(0, 12) : [];
    const id = `ab_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();

    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO assignment_bank_items (
           id, course_id, topic_id, chapter_id, lesson_id, title, description, instructions,
           submission_type, max_score, max_attempts, allow_resubmit, due_at, relative_due_days, is_mandatory,
           rubric_json, attachments_json, tags_json, status, bank_scope, workflow_status, current_version,
           created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, 1, ?, ?, ?)`
      ).run(
        id, course.id, topic?.id || null, chapter?.id || null, lesson?.id || null, title, description, instructions,
        submissionType, maxScore, maxAttempts, allowResubmit, dueAt, relDays, isMandatory,
        JSON.stringify(rubric), JSON.stringify(attachments), JSON.stringify(tags), bankScope, workflowStatus,
        user.id, now, now
      );
      await syncLegacyToAssetCore(db, user, {
        legacyTable: 'assignment_bank_items',
        legacyId: id,
        bankScope,
        assetKind: 'ASSIGNMENT',
        courseId: course.id,
        departmentId: course.department_id,
        title,
        description,
        tags,
        contentSnapshot: { title, description, instructions, submission_type: submissionType, max_score: maxScore, due_at: dueAt, rubric },
        workflowStatus,
        lessonId: lesson?.id || null,
        resourceRole: 'ASSIGNMENT',
        usageType: isMandatory ? 'MANDATORY' : 'REFERENCE',
      });
      const inputOutcomeIds = Array.isArray(body?.outcome_ids)
        ? body.outcome_ids
        : (body?.clo_id ? [body.clo_id] : []);
      if (inputOutcomeIds.length > 0) {
        await syncSourceOutcomeLinks(db, {
          courseId: course.id,
          sourceType: 'ASSIGNMENT',
          sourceId: id,
          outcomeIds: inputOutcomeIds,
          actorId: user.id,
        });
      }
    });
    const abCreated = await db.prepare('SELECT * FROM assignment_bank_items WHERE id = ?').get(id);
    const abOuts = (await getSourceOutcomeIdsMap(db, 'ASSIGNMENT', [id])).get(id) || [];
    return [201, { ...abCreated, outcomes: abOuts, outcome_ids: abOuts.map((o) => o.id) }];
  });

  route('POST', '/banks/assignments/import', async ({ db, user, body }) => {
    const bankScope = oneOf(body, 'bank_scope', BANK_SCOPES, { fallback: 'TEACHING_BANK', label: 'phạm vi ngân hàng' });
    const { lesson, chapter, topic, course } = await assertLeafLessonTarget(db, user, body, body.course_id || null, {
      allowIndependent: true,
    });
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length || items.length > 100) fail(422, 'VALIDATION_ERROR', 'Cần gửi từ 1 đến 100 bài tập.');
    const workflowStatus = 'DRAFT';
    const now = nowIso();
    const createdIds = [];
    await tx(db, async () => {
      for (const raw of items) {
        const title = text(raw, 'title', { required: true, min: 3, max: 200, label: 'tên bài tập' });
        const description = String(raw.description || '').slice(0, 2000);
        const instructions = text(raw, 'instructions', { required: true, max: 10000, label: 'hướng dẫn' });
        const submissionType = ['ONLINE_DIRECT', 'TEXT', 'FILE', 'LINK', 'MIXED'].includes(raw.submission_type) ? raw.submission_type : 'MIXED';
        const maxScore = Number(raw.max_score || 10);
        const dueAt = isoDateTimeField(raw, 'due_at', { label: 'hạn nộp' });
        const rubric = Array.isArray(raw.rubric) ? raw.rubric : [];
        const tags = Array.isArray(raw.tags) ? raw.tags : [];
        const id = `ab_${crypto.randomBytes(5).toString('hex')}`;
        await db.prepare(
          `INSERT INTO assignment_bank_items (
             id, course_id, topic_id, chapter_id, lesson_id, title, description, instructions,
             submission_type, max_score, max_attempts, allow_resubmit, due_at, rubric_json, attachments_json, tags_json, status,
             bank_scope, workflow_status, current_version, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, 'ACTIVE', ?, ?, 1, ?, ?, ?)`
        ).run(
          id, course.id, topic?.id || null, chapter?.id || null, lesson?.id || null, title,
          description, instructions,
          submissionType,
          maxScore, Number(raw.max_attempts || 3), raw.allow_resubmit === false ? 0 : 1,
          dueAt, JSON.stringify(rubric), JSON.stringify(tags),
          bankScope, workflowStatus,
          user.id, now, now
        );
        await syncLegacyToAssetCore(db, user, {
          legacyTable: 'assignment_bank_items',
          legacyId: id,
          bankScope,
          assetKind: 'ASSIGNMENT',
          courseId: course.id,
          departmentId: course.department_id,
          title,
          description,
          tags,
          contentSnapshot: { title, description, instructions, submission_type: submissionType, max_score: maxScore, rubric },
          workflowStatus,
          lessonId: lesson?.id || null,
          resourceRole: 'ASSIGNMENT',
          usageType: 'MANDATORY',
        });
        createdIds.push(id);
      }
    });
    return [201, { imported_count: createdIds.length, lesson_id: lesson?.id || null, bank_scope: bankScope, ids: createdIds }];
  });

  route('PATCH', '/banks/assignments/:id', async ({ db, user, body, params }) => {
    const row = await db.prepare('SELECT * FROM assignment_bank_items WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!row) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập mẫu.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(row.course_id);
    if (!await canEditCourseDraft(db, user, crs)) fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền sửa bài tập này.');
    await assertLegacyItemEditable(db, row);

    let lessonId = row.lesson_id;
    let chapterId = row.chapter_id;
    let topicId = row.topic_id;
    if ('lesson_id' in body && body.lesson_id !== row.lesson_id) {
      const target = await assertLeafLessonTarget(db, user, { lesson_id: body.lesson_id, node_level: body.node_level }, crs.id);
      lessonId = target.lesson.id;
      chapterId = target.chapter.id;
      topicId = target.topic?.id || null;
    }
    const f = { topic_id: topicId, chapter_id: chapterId, lesson_id: lessonId };
    if ('title' in body) f.title = text(body, 'title', { required: true, min: 3, max: 200, label: 'tên bài tập' });
    if ('description' in body) f.description = text(body, 'description', { max: 2000, label: 'mô tả' }) || '';
    if ('instructions' in body) f.instructions = text(body, 'instructions', { required: true, max: 10000, label: 'hướng dẫn' });
    if ('submission_type' in body) f.submission_type = oneOf(body, 'submission_type', ['ONLINE_DIRECT', 'TEXT', 'FILE', 'LINK', 'MIXED'], { required: true });
    if ('max_score' in body) f.max_score = Number(body.max_score) || 10;
    if ('max_attempts' in body) f.max_attempts = intField(body, 'max_attempts', { min: 1, max: 20, required: true });
    if ('allow_resubmit' in body) f.allow_resubmit = body.allow_resubmit ? 1 : 0;
    if ('due_at' in body) {
      f.due_at = isoDateTimeField(body, 'due_at', { label: 'hạn nộp' });
      if (f.due_at && !('relative_due_days' in body)) {
        f.relative_due_days = null;
      }
    }
    if ('relative_due_days' in body) {
      f.relative_due_days = body.relative_due_days === undefined || body.relative_due_days === null || body.relative_due_days === ''
        ? null
        : Math.max(0, Math.min(90, Math.round(Number(body.relative_due_days))));
    }
    if ('is_mandatory' in body) f.is_mandatory = body.is_mandatory ? 1 : 0;
    if (Array.isArray(body.attachments)) {
      const nextAtts = body.attachments.slice(0, 100);
      const effectiveMaxScore = 'max_score' in f ? f.max_score : Number(row.max_score || 10);
      const attachedQs = nextAtts.filter(
        (att) => att && typeof att === 'object' && (att.kind === 'BANK_QUESTION' || att.kind === 'INLINE_ESSAY' || 'bank_question_id' in att || 'prompt' in att)
      );
      if (attachedQs.length > 0) {
        const qTotal = Math.round(attachedQs.reduce((sum, q) => sum + (Number(q.points) || 0), 0) * 100) / 100;
        if (Math.abs(qTotal - effectiveMaxScore) > 0.01) {
          fail(
            422,
            'ASSIGNMENT_SCORE_MISMATCH',
            `Tổng điểm các câu hỏi (${qTotal} điểm) phải bằng Điểm tối đa của bài tập (${effectiveMaxScore} điểm).`
          );
        }
      }
      f.attachments_json = JSON.stringify(nextAtts);
    }
    if (Array.isArray(body.tags)) f.tags_json = JSON.stringify(body.tags.slice(0, 12));
    const keys = Object.keys(f);
    await db.prepare(`UPDATE assignment_bank_items SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .run(...keys.map((k) => f[k]), nowIso(), row.id);
    if ('outcome_ids' in body || 'clo_id' in body) {
      const nextIds = Array.isArray(body.outcome_ids) ? body.outcome_ids : (body.clo_id ? [body.clo_id] : []);
      await syncSourceOutcomeLinks(db, {
        courseId: row.course_id,
        sourceType: 'ASSIGNMENT',
        sourceId: row.id,
        outcomeIds: nextIds,
        actorId: user.id,
      });
    }
    const updatedAb = await db.prepare('SELECT * FROM assignment_bank_items WHERE id = ?').get(row.id);
    await syncLegacyToAssetCore(db, user, {
      legacyTable: 'assignment_bank_items',
      legacyId: row.id,
      bankScope: row.bank_scope || 'TEACHING_BANK',
      assetKind: 'ASSIGNMENT',
      courseId: row.course_id,
      cloId: updatedAb.clo_id || null,
      title: updatedAb.title,
      description: updatedAb.description || '',
      tags: safeJson(updatedAb.tags_json, []),
      contentSnapshot: {
        title: updatedAb.title,
        description: updatedAb.description || '',
        instructions: updatedAb.instructions,
        submission_type: updatedAb.submission_type,
        max_score: updatedAb.max_score,
        due_at: updatedAb.due_at || null,
        rubric: safeJson(updatedAb.rubric_json, []),
      },
    });
    const abOuts = (await getSourceOutcomeIdsMap(db, 'ASSIGNMENT', [row.id])).get(row.id) || [];
    return { ...updatedAb, outcomes: abOuts, outcome_ids: abOuts.map((o) => o.id) };
  });

  route('DELETE', '/banks/assignments/:id', async ({ db, user, params }) => {
    const row = await db.prepare('SELECT * FROM assignment_bank_items WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!row) fail(404, 'ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài tập mẫu.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(row.course_id);
    if (!await canEditCourseDraft(db, user, crs)) fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền xóa bài tập này.');
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('UPDATE assignment_bank_items SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);
      if (row.asset_id) {
        await db.prepare('UPDATE resource_assets SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.asset_id);
        await db.prepare('UPDATE lesson_resource_links SET is_active = 0 WHERE asset_id = ?').run(row.asset_id);
      }
    });
    return { deleted_id: row.id };
  });

  // ---------- 4. NGÂN HÀNG TÀI NGUYÊN (LEARNING RESOURCES & MULTI-LESSON LINKS)
  route('GET', '/banks/resources', async ({ db, user, url }) => {
    const { allowedCourses } = await resolveCourseFilterScope(db, user, url);
    const allowedIds = allowedCourses.map((c) => c.id);
    const { page, size, offset } = pageParams(url, 30, 200);
    const courseId = url.searchParams.get('course_id');
    const topicId = url.searchParams.get('topic_id');
    const chapterId = url.searchParams.get('chapter_id');
    const lessonId = url.searchParams.get('lesson_id');

    const where = ['r.deleted_at IS NULL', 'r.class_id IS NULL'];
    const params = [];

    if (lessonId) {
      where.push(`(r.lesson_id = ? OR EXISTS (SELECT 1 FROM lesson_resource_links lrl WHERE lrl.asset_id = r.asset_id AND lrl.lesson_id = ? AND lrl.is_active = 1))`);
      params.push(lessonId, lessonId);
    } else if (chapterId) {
      where.push(`(ch.id = ? OR r.chapter_id = ? OR EXISTS (SELECT 1 FROM lesson_resource_links lrl JOIN lessons ll ON ll.id = lrl.lesson_id WHERE lrl.asset_id = r.asset_id AND lrl.is_active = 1 AND ll.chapter_id = ?))`);
      params.push(chapterId, chapterId, chapterId);
    } else if (topicId) {
      where.push(`(ch.topic_id = ? OR r.topic_id = ? OR EXISTS (SELECT 1 FROM lesson_resource_links lrl JOIN lessons ll ON ll.id = lrl.lesson_id JOIN chapters lc ON lc.id = ll.chapter_id WHERE lrl.asset_id = r.asset_id AND lrl.is_active = 1 AND lc.topic_id = ?))`);
      params.push(topicId, topicId, topicId);
    } else if (courseId) {
      where.push(`(r.course_id = ? OR EXISTS (SELECT 1 FROM lesson_resource_links lrl WHERE lrl.asset_id = r.asset_id AND lrl.course_id = ? AND lrl.is_active = 1))`);
      params.push(courseId, courseId);
    } else if (allowedIds.length) {
      const ph = allowedIds.map(() => '?').join(',');
      where.push(`(r.course_id IN (${ph}) OR EXISTS (SELECT 1 FROM lesson_resource_links lrl WHERE lrl.asset_id = r.asset_id AND lrl.course_id IN (${ph}) AND lrl.is_active = 1))`);
      params.push(...allowedIds, ...allowedIds);
    } else {
      where.push('1 = 0');
    }

    const rType = url.searchParams.get('resource_type');
    if (rType) { where.push('r.resource_type = ?'); params.push(rType); }
    const wfStatus = (url.searchParams.get('workflow_status') || '').trim();
    if (wfStatus) { where.push("COALESCE(r.workflow_status, 'OFFICIAL') = ?"); params.push(wfStatus); }
    const q = (url.searchParams.get('q') || '').trim();
    if (q) { where.push("(LOWER(r.title) LIKE LOWER(?) OR LOWER(r.description) LIKE LOWER(?))"); params.push(`%${q}%`, `%${q}%`); }

    const joins = `
      FROM learning_resources r
      LEFT JOIN courses c ON c.id = r.course_id
      LEFT JOIN lessons l ON l.id = r.lesson_id
      LEFT JOIN chapters ch ON ch.id = COALESCE(l.chapter_id, r.chapter_id)
      LEFT JOIN course_topics t ON t.id = COALESCE(ch.topic_id, r.topic_id)
      LEFT JOIN resource_assets ra ON ra.id = r.asset_id
    `;
    const whereSql = where.join(' AND ');
    const total = (await db.prepare(`SELECT COUNT(*) n ${joins} WHERE ${whereSql}`).get(...params)).n;
    const rows = await db
      .prepare(
        `SELECT r.*, c.code AS course_code, c.title AS course_title,
                t.id AS resolved_topic_id, t.title AS topic_title,
                ch.id AS resolved_chapter_id, ch.title AS chapter_title,
                l.title AS lesson_title,
                ra.workflow_status AS asset_workflow_status,
                ra.current_version_number AS asset_version_number,
                (SELECT COUNT(*) FROM lesson_resource_links lrl WHERE lrl.asset_id = r.asset_id AND lrl.is_active = 1) AS links_count
         ${joins} WHERE ${whereSql} ORDER BY r.updated_at DESC LIMIT ? OFFSET ?`
      )
      .all(...params, size, offset);

    return {
      items: rows.map((r) => ({
        id: r.id,
        course_id: r.course_id,
        course_code: r.course_code || '',
        course_title: r.course_title || '',
        topic_id: r.resolved_topic_id || r.topic_id || null,
        topic_title: r.topic_title || '',
        chapter_id: r.resolved_chapter_id || r.chapter_id || null,
        chapter_title: r.chapter_title || '',
        lesson_id: r.lesson_id || null,
        lesson_title: r.lesson_title || '',
        title: r.title,
        description: r.description || '',
        resource_type: r.resource_type,
        storage_provider: r.storage_provider,
        url: r.storage_provider === 'EXTERNAL_URL' ? r.storage_key : null,
        file_name: r.file_name || null,
        mime_type: r.mime_type || null,
        file_size_bytes: r.file_size_bytes || null,
        duration_seconds: r.duration_seconds || null,
        visibility: r.visibility || 'ENROLLED',
        usage_type: r.usage_type || 'MANDATORY',
        tags: safeJson(r.tags_json, []),
        bank_scope: r.bank_scope || 'TEACHING_BANK',
        asset_id: r.asset_id || null,
        workflow_status: r.asset_workflow_status || r.workflow_status || 'OFFICIAL',
        current_version: Number(r.asset_version_number || r.current_version || 1),
        links_count: Number(r.links_count || (r.lesson_id ? 1 : 0)),
        updated_at: r.updated_at,
      })),
      page,
      page_size: size,
      total,
    };
  });

  route('POST', '/banks/resources', async ({ db, user, body }) => {
    const { lesson, chapter, topic, course } = await assertLeafLessonTarget(db, user, body, body.course_id || null, {
      allowIndependent: true,
    });
    const title = text(body, 'title', { required: true, min: 2, max: 200, label: 'tên tài nguyên' });
    const description = text(body, 'description', { max: 2000, label: 'mô tả' }) || '';
    const visibility = oneOf(body, 'visibility', ['ENROLLED', 'INSTRUCTOR_ONLY'], { fallback: 'ENROLLED', label: 'quyền xem' });
    const usageType = oneOf(body, 'usage_type', ['MANDATORY', 'REFERENCE'], { fallback: 'MANDATORY', label: 'phân loại tài liệu' });
    const workflowStatus = 'DRAFT';
    const tags = Array.isArray(body?.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12) : [];
    const hasFile = typeof body?.data_base64 === 'string' && body.data_base64.trim().length > 0;
    const id = `res_${crypto.randomBytes(6).toString('hex')}`;
    const now = nowIso();

    if (hasFile) {
      if (!uploadsDir) fail(500, 'STORAGE_NOT_CONFIGURED', 'Máy chủ chưa cấu hình thư mục lưu trữ tệp.');
      const fileName = text(body, 'file_name', { required: true, max: 200, label: 'tên tệp' });
      const ext = path.extname(fileName).slice(1).toLowerCase();
      if (!BANK_ALLOWED_EXT[ext]) {
        fail(422, 'FILE_TYPE_NOT_ALLOWED', `Định dạng .${ext || '?'} không được hỗ trợ. Cho phép: ${Object.keys(BANK_ALLOWED_EXT).join(', ')}.`);
      }
      const cleanBase64 = body.data_base64.includes(',') ? body.data_base64.split(',').pop() : body.data_base64;
      const buf = Buffer.from(cleanBase64, 'base64');
      if (buf.length === 0) fail(422, 'VALIDATION_ERROR', 'Tệp tải lên rỗng.');
      if (buf.length > MAX_BANK_UPLOAD_BYTES) fail(413, 'FILE_TOO_LARGE', 'Tệp vượt quá giới hạn 15 MB.');
      const magic = validateUploadMagicBytes(buf, ext);
      if (!magic.ok) fail(422, 'INVALID_FILE_CONTENT', magic.message);

      const fallbackType = ext === 'pdf' ? 'PDF' : ['mp4', 'webm'].includes(ext) ? 'VIDEO' : 'FILE';
      const resourceType = oneOf(body, 'resource_type', ['PDF', 'VIDEO', 'FILE'], { fallback: fallbackType, label: 'loại tài nguyên' });
      const category = resourceType === 'VIDEO' ? 'videos' : resourceType === 'PDF' ? 'pdfs' : 'documents';
      const storageKey = store.buildKey(category, course.id, `${id}.${ext}`);
      const stored = await store.putBuffer(storageKey, buf, BANK_ALLOWED_EXT[ext]);
      const safeName = fileName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');

      let assetId = null;
      await tx(db, async () => {
        await db.prepare(
          `INSERT INTO learning_resources (
             id, course_id, topic_id, chapter_id, lesson_id, title, description, visibility, usage_type, tags_json,
             resource_type, storage_provider, storage_key, file_name, mime_type, file_size_bytes,
             checksum_sha256, status, processing_status, bank_scope, workflow_status, current_version, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'READY', 'READY', 'TEACHING_BANK', ?, 1, ?, ?, ?)`
        ).run(
          id, course.id, topic?.id || null, chapter?.id || null, lesson?.id || null, title, description, visibility, usageType, JSON.stringify(tags),
          resourceType, stored.storageProvider, stored.storageKey, safeName, BANK_ALLOWED_EXT[ext], stored.sizeBytes, stored.checksumSha256, workflowStatus, user.id, now, now
        );
        assetId = await syncLegacyToAssetCore(db, user, {
          legacyTable: 'learning_resources',
          legacyId: id,
          bankScope: 'TEACHING_BANK',
          assetKind: resourceType,
          courseId: course.id,
          departmentId: course.department_id,
          title,
          description,
          tags,
          contentSnapshot: { resource_type: resourceType, file_name: safeName, file_size_bytes: stored.sizeBytes, usage_type: usageType },
          workflowStatus,
          lessonId: lesson?.id || null,
          resourceRole: 'LEARNING_MATERIAL',
          usageType,
        });
      });
      return [201, {
        id,
        course_id: course.id,
        topic_id: topic?.id || null,
        chapter_id: chapter?.id || null,
        lesson_id: lesson?.id || null,
        title,
        resource_type: resourceType,
        usage_type: usageType,
        tags,
        storage_provider: stored.storageProvider,
        file_name: safeName,
        file_size_bytes: stored.sizeBytes,
        url: null,
        asset_id: assetId,
        workflow_status: workflowStatus,
      }];
    }

    const resourceType = oneOf(body, 'resource_type', ['LINK', 'VIDEO', 'PDF', 'FILE'], { fallback: 'LINK', label: 'loại tài nguyên' });
    const rawUrl = text(body, 'url', { required: true, max: 2048, label: 'đường dẫn tài nguyên' });
    let u;
    try {
      u = new URL(rawUrl);
    } catch {
      fail(422, 'VALIDATION_ERROR', 'Đường dẫn tài nguyên không hợp lệ.');
    }
    if (!['http:', 'https:'].includes(u.protocol)) fail(422, 'VALIDATION_ERROR', 'Chỉ hỗ trợ đường dẫn http/https.');
    let assetId = null;
    await tx(db, async () => {
      await db.prepare(
        `INSERT INTO learning_resources (
           id, course_id, topic_id, chapter_id, lesson_id, title, description, visibility, usage_type, tags_json,
           resource_type, storage_provider, storage_key, status, processing_status,
           bank_scope, workflow_status, current_version, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EXTERNAL_URL', ?, 'READY', 'READY', 'TEACHING_BANK', ?, 1, ?, ?, ?)`
      ).run(id, course.id, topic?.id || null, chapter?.id || null, lesson?.id || null, title, description, visibility, usageType, JSON.stringify(tags), resourceType, u.toString(), workflowStatus, user.id, now, now);
      assetId = await syncLegacyToAssetCore(db, user, {
        legacyTable: 'learning_resources',
        legacyId: id,
        bankScope: 'TEACHING_BANK',
        assetKind: resourceType,
        courseId: course.id,
        departmentId: course.department_id,
        title,
        description,
        tags,
        contentSnapshot: { resource_type: resourceType, url: u.toString(), usage_type: usageType },
        workflowStatus,
        lessonId: lesson?.id || null,
        resourceRole: 'LEARNING_MATERIAL',
        usageType,
      });
    });
    return [201, {
      id, course_id: course.id, topic_id: topic?.id || null, chapter_id: chapter?.id || null, lesson_id: lesson?.id || null,
      title, resource_type: resourceType, usage_type: usageType, tags, storage_provider: 'EXTERNAL_URL', url: u.toString(),
      asset_id: assetId, workflow_status: workflowStatus,
    }];
  });

  route('PATCH', '/banks/resources/:id', async ({ db, user, body, params }) => {
    const row = await db.prepare('SELECT * FROM learning_resources WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!row) fail(404, 'RESOURCE_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(row.course_id);
    if (!await canEditCourseDraft(db, user, crs)) fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền sửa tài nguyên này.');
    await assertLegacyItemEditable(db, row);
    let lessonId = row.lesson_id;
    let chapterId = row.chapter_id;
    let topicId = row.topic_id;
    if ('lesson_id' in body && body.lesson_id !== row.lesson_id) {
      const target = await assertLeafLessonTarget(db, user, { lesson_id: body.lesson_id, node_level: body.node_level }, crs.id);
      lessonId = target.lesson.id;
      chapterId = target.chapter.id;
      topicId = target.topic?.id || null;
    }
    const f = { topic_id: topicId, chapter_id: chapterId, lesson_id: lessonId };
    if ('title' in body) f.title = text(body, 'title', { required: true, min: 2, max: 200, label: 'tên tài nguyên' });
    if ('description' in body) f.description = text(body, 'description', { max: 2000, label: 'mô tả' }) || '';
    if ('visibility' in body) f.visibility = oneOf(body, 'visibility', ['ENROLLED', 'INSTRUCTOR_ONLY'], { required: true });
    if ('usage_type' in body) f.usage_type = oneOf(body, 'usage_type', ['MANDATORY', 'REFERENCE'], { required: true, label: 'phân loại tài liệu' });
    if (Array.isArray(body.tags)) f.tags_json = JSON.stringify(body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12));
    if ('resource_type' in body && row.storage_provider === 'EXTERNAL_URL') {
      f.resource_type = oneOf(body, 'resource_type', ['LINK', 'VIDEO', 'PDF', 'FILE'], { required: true, label: 'loại tài nguyên' });
    }
    if ('url' in body && row.storage_provider === 'EXTERNAL_URL') {
      const rawUrl = text(body, 'url', { required: true, max: 2048, label: 'đường dẫn tài nguyên' });
      let u;
      try {
        u = new URL(rawUrl);
      } catch {
        fail(422, 'VALIDATION_ERROR', 'Đường dẫn tài nguyên không hợp lệ.');
      }
      if (!['http:', 'https:'].includes(u.protocol)) fail(422, 'VALIDATION_ERROR', 'Chỉ hỗ trợ đường dẫn http/https.');
      f.storage_key = u.toString();
    }
    const keys = Object.keys(f);
    await db.prepare(`UPDATE learning_resources SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .run(...keys.map((k) => f[k]), nowIso(), row.id);
    const updatedRes = await db.prepare('SELECT * FROM learning_resources WHERE id = ?').get(row.id);
    await syncLegacyToAssetCore(db, user, {
      legacyTable: 'learning_resources',
      legacyId: row.id,
      bankScope: row.bank_scope || 'TEACHING_BANK',
      assetKind: updatedRes.resource_type,
      courseId: row.course_id,
      title: updatedRes.title,
      description: updatedRes.description || '',
      tags: safeJson(updatedRes.tags_json, []),
      contentSnapshot: {
        resource_type: updatedRes.resource_type,
        url: updatedRes.storage_provider === 'EXTERNAL_URL' ? updatedRes.storage_key : null,
        file_name: updatedRes.file_name || null,
        usage_type: updatedRes.usage_type,
      },
    });
    return { id: row.id, ...f };
  });

  route('DELETE', '/banks/resources/:id', async ({ db, user, params }) => {
    const row = await db.prepare('SELECT * FROM learning_resources WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!row) fail(404, 'RESOURCE_NOT_FOUND', 'Không tìm thấy tài nguyên.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(row.course_id);
    if (!await canEditCourseDraft(db, user, crs)) fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền xóa tài nguyên.');
    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('UPDATE learning_resources SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);
      if (row.asset_id) {
        await db.prepare('UPDATE resource_assets SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.asset_id);
        await db.prepare('UPDATE lesson_resource_links SET is_active = 0 WHERE asset_id = ?').run(row.asset_id);
      }
    });
    return { deleted_id: row.id };
  });

  // =========================================================================
  // 4. NGÂN HÀNG BÀI KIỂM TRA (Course Exam Templates Bank)
  // =========================================================================

  route('GET', '/banks/exam-templates', async ({ db, user, url }) => {
    const { allowedCourses } = await resolveCourseFilterScope(db, user, url);
    const { page, size, offset } = pageParams(url, 30, 200);
    if (!allowedCourses.length) {
      return { items: [], page, page_size: size, total: 0 };
    }
    const allowedMap = new Map(allowedCourses.map((c) => [c.id, c]));
    const { where, params } = buildBankScopeWhere('cet', url, allowedCourses.map((c) => c.id));
    where.push("COALESCE(cet.status, 'ACTIVE') <> 'ARCHIVED'");
    const bankScope = (url.searchParams.get('bank_scope') || 'ALL').trim().toUpperCase();
    if (bankScope !== 'ALL' && BANK_SCOPES.includes(bankScope)) {
      where.push("COALESCE(cet.bank_scope, 'EXAM_BANK') = ?");
      params.push(bankScope);
    }
    const scopeType = (url.searchParams.get('scope_type') || '').trim().toUpperCase();
    if (scopeType && ['COURSE', 'TOPIC', 'CHAPTER', 'LESSON'].includes(scopeType)) {
      where.push('cet.scope_type = ?');
      params.push(scopeType);
    }
    const workflowStatus = (url.searchParams.get('workflow_status') || '').trim().toUpperCase();
    if (workflowStatus && ['DRAFT', 'REVIEW', 'APPROVED', 'OFFICIAL', 'REJECTED'].includes(workflowStatus)) {
      where.push("COALESCE(cet_ra.workflow_status, cet.workflow_status, 'DRAFT') = ?");
      params.push(workflowStatus);
    }
    const q = (url.searchParams.get('q') || '').trim();
    if (q) {
      where.push('(LOWER(cet.title) LIKE LOWER(?) OR LOWER(cet.description) LIKE LOWER(?))');
      params.push(`%${q}%`, `%${q}%`);
    }

    const joins = `
      FROM course_exam_templates cet
      LEFT JOIN resource_assets cet_ra ON cet_ra.id = cet.asset_id
      LEFT JOIN courses c ON c.id = cet.course_id
      LEFT JOIN lessons l ON l.id = cet.lesson_id
      LEFT JOIN chapters ch ON ch.id = COALESCE(l.chapter_id, cet.chapter_id)
      LEFT JOIN course_topics t ON t.id = COALESCE(ch.topic_id, cet.topic_id)
      LEFT JOIN exam_paper_sets ps ON ps.id = cet.paper_set_id AND ps.deleted_at IS NULL
      LEFT JOIN resource_assets ps_ra ON ps_ra.id = ps.asset_id
      LEFT JOIN exam_blueprints bp ON bp.id = cet.blueprint_id AND bp.deleted_at IS NULL
      LEFT JOIN resource_assets bp_ra ON bp_ra.id = bp.asset_id
    `;
    const whereSql = where.join(' AND ');
    const total = Number((await db.prepare(`SELECT COUNT(*) n ${joins} WHERE ${whereSql}`).get(...params))?.n || 0);
    const rows = await db
      .prepare(
        `SELECT cet.*, c.code AS course_code, c.title AS course_title, c.department_id AS course_department_id,
                cet_ra.workflow_status AS asset_workflow_status,
                t.id AS resolved_topic_id, t.title AS topic_title,
                ch.id AS resolved_chapter_id, ch.title AS chapter_title,
                l.title AS lesson_title,
                ps.code AS paper_set_code, ps.title AS paper_set_title, ps.asset_id AS paper_set_asset_id,
                ps.total_questions AS paper_set_total_questions, ps.total_points AS paper_set_total_points,
                COALESCE(ps_ra.workflow_status, ps.workflow_status) AS paper_set_status,
                bp.code AS blueprint_code, bp.title AS blueprint_title, bp.asset_id AS blueprint_asset_id,
                bp.total_questions AS blueprint_total_questions, bp.total_points AS blueprint_total_points,
                COALESCE(bp_ra.workflow_status, bp.workflow_status) AS blueprint_status
         ${joins}
         WHERE ${whereSql}
         ORDER BY cet.sort_order ASC, cet.updated_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, size, offset);

    const allDirectQIds = new Set();
    for (const r of rows) {
      if (!r.paper_set_id && !r.blueprint_id) {
        const qIds = safeJson(r.question_ids_json, []);
        if (Array.isArray(qIds)) qIds.forEach((id) => allDirectQIds.add(String(id)));
      }
    }
    const qPointsMap = new Map();
    if (allDirectQIds.size > 0) {
      const idList = Array.from(allDirectQIds);
      const qPtsRows = await db
        .prepare(`SELECT id, points FROM question_bank_items WHERE id IN (${idList.map(() => '?').join(',')})`)
        .all(...idList);
      for (const qr of qPtsRows) qPointsMap.set(String(qr.id), Number(qr.points || 0));
    }

    const canEditCache = new Map();
    const items = [];
    for (const r of rows) {
      let canEdit = canEditCache.get(r.course_id);
      if (canEdit === undefined) {
        const courseObj = allowedMap.get(r.course_id) || await db.prepare('SELECT * FROM courses WHERE id = ?').get(r.course_id);
        canEdit = courseObj ? await canEditCourseDraft(db, user, courseObj) : false;
        canEditCache.set(r.course_id, canEdit);
      }
      let assetId = r.asset_id || null;
      if (!assetId) {
        try {
          assetId = await syncLegacyToAssetCore(db, user, {
            legacyTable: 'course_exam_templates',
            legacyId: r.id,
            bankScope: r.bank_scope || 'EXAM_BANK',
            assetKind: 'QUIZ',
            courseId: r.course_id,
            departmentId: r.course_department_id || null,
            title: r.title,
            description: r.description || '',
            workflowStatus: r.workflow_status || 'DRAFT',
            lessonId: r.lesson_id || null,
            resourceRole: 'ASSESSMENT',
            usageType: r.is_mandatory ? 'MANDATORY' : 'OPTIONAL',
          });
        } catch {
          assetId = null;
        }
      }
      const qIds = safeJson(r.question_ids_json, []);
      const questionsCount = r.paper_set_id
        ? Number(r.paper_set_total_questions || 0)
        : r.blueprint_id
          ? Number(r.blueprint_total_questions || 0)
          : Array.isArray(qIds) ? qIds.length : 0;
      const totalPoints = r.paper_set_id
        ? Number(r.paper_set_total_points || 0)
        : r.blueprint_id
          ? Number(r.blueprint_total_points || 0)
          : Array.isArray(qIds)
            ? Math.round(qIds.reduce((sum, id) => sum + (qPointsMap.get(String(id)) ?? 0), 0) * 100) / 100
            : 0;
      const canApprove = Boolean(isAdmin(user) || canApproveDepartmentAcademic(user, r.course_department_id || null));
      items.push({
        ...r,
        asset_id: assetId,
        topic_id: r.resolved_topic_id || r.topic_id || null,
        chapter_id: r.resolved_chapter_id || r.chapter_id || null,
        bank_scope: r.bank_scope || 'EXAM_BANK',
        shuffle_questions: Boolean(r.shuffle_questions),
        is_mandatory: Boolean(r.is_mandatory),
        question_ids: qIds,
        question_ids_json: undefined,
        questions_count: questionsCount,
        total_points: totalPoints,
        workflow_status: r.asset_workflow_status || r.workflow_status || 'DRAFT',
        can_edit: Boolean(canEdit),
        can_approve: canApprove,
      });
    }

    return { items, page, page_size: size, total };
  });
}
