#!/usr/bin/env node
/**
 * Idempotent End-to-End Seed Script for TOEIC 700 Training Demo on LMSPLUS.
 * Preserves all existing non-TOEIC700 data. Supports optional `--reset-toeic700`.
 * Uses real auth, courses, banks, media upload, curricula, cohorts, classes, sessions,
 * exams, assignments, grading, and outcome evaluation APIs/services.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

// Load .env before importing server_fallback.mjs
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[m[1]] = val;
    }
  }
}

const { db, ensureInitialized, invokeApiAsync, createJwtToken } = await import('../backend/server_fallback.mjs');
const { hashPasswordScrypt } = await import('../backend/common/security.mjs');
const { TOEIC_L700_SPEC, TOEIC_R700_SPEC, buildLessonBlocks } = await import('./toeic700/syllabusData.mjs');
const { buildListeningCorpus } = await import('./toeic700/questionCorpusListening.mjs');
const { buildReadingCorpus } = await import('./toeic700/questionCorpusReading.mjs');

const DEMO_PASSWORD = process.env.TOEIC_DEMO_PASSWORD || 'Demo@123456';
const RESET_FLAG = process.argv.includes('--reset-toeic700');
const CACHE_DIR = path.resolve(process.cwd(), 'scripts/toeic700/.media_cache');
const EXPORTS_DIR = path.resolve(process.cwd(), 'exports');

function nowIso() {
  return new Date().toISOString();
}

function daysOffsetIso(days) {
  return new Date(Date.now() + days * 86400_000).toISOString();
}

async function api(method, urlPath, token = null, body = {}) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  const res = await invokeApiAsync(method, urlPath, headers, body);
  if (res.status >= 400) {
    throw new Error(`API ${method} ${urlPath} failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  return res.body && typeof res.body === 'object' && 'data' in res.body ? res.body.data : res.body;
}

function generateDatesForWeekdays(startDateStr, count, targetWeekdays) {
  const dates = [];
  let cur = Date.parse(`${startDateStr}T12:00:00Z`);
  let guard = 0;
  while (dates.length < count && guard++ < 400) {
    const d = new Date(cur);
    if (targetWeekdays.includes(d.getUTCDay())) {
      dates.push(d.toISOString().slice(0, 10));
    }
    cur += 86400_000;
  }
  return dates;
}

async function ensureDepartment(id, code, name, orgType, parentId, description) {
  const existing = await db.prepare('SELECT * FROM departments WHERE id = ? OR UPPER(code) = ?').get(id, code.toUpperCase());
  if (existing) {
    return existing;
  }
  const now = nowIso();
  await db.prepare(
    `INSERT INTO departments (id, code, name, parent_id, org_type, head_user_id, description, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, 1, ?, ?)`
  ).run(id, code, name, parentId, orgType, description, now, now);
  return await db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
}

async function ensureDemoUser({ id, code, email, fullName, roles, departmentId }) {
  const hash = hashPasswordScrypt(DEMO_PASSWORD);
  const existing = await db.prepare('SELECT * FROM users WHERE LOWER(email) = ? OR UPPER(code) = ?').get(email.toLowerCase(), code.toUpperCase());
  const rolesJson = JSON.stringify(roles);
  if (existing) {
    await db.prepare(
      `UPDATE users SET full_name = ?, roles_json = ?, department_id = ?, password_hash = ?, is_active = 1, failed_login_count = 0, locked_until = NULL
       WHERE id = ?`
    ).run(fullName, rolesJson, departmentId, hash, existing.id);
    return await db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id);
  }
  await db.prepare(
    `INSERT INTO users (id, code, email, full_name, roles_json, department_id, assigned_course_ids_json, enrolled_subject_class_ids_json, password_hash, token_version, is_active, failed_login_count, locked_until)
     VALUES (?, ?, ?, ?, ?, ?, '[]', '[]', ?, 1, 1, 0, NULL)`
  ).run(id, code, email.toLowerCase(), fullName, rolesJson, departmentId, hash);
  return await db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

async function loginAccount(email) {
  const res = await api('POST', '/api/v1/elearning/auth/login', null, {
    identifier: email,
    password: DEMO_PASSWORD,
  });
  return res.data?.access_token || res.access_token || res.token;
}

async function resetToeic700Only() {
  console.log('[seed-toeic700] Resetting ONLY TOEIC700 demo records...');
  const courses = await db.prepare("SELECT id FROM courses WHERE UPPER(code) IN ('TOEIC-L700', 'TOEIC-R700')").all();
  const courseIds = courses.map((c) => c.id);
  const curr = await db.prepare("SELECT id FROM curricula WHERE UPPER(code) = 'TOEIC700'").get();
  const cohort = await db.prepare("SELECT id FROM program_cohorts WHERE UPPER(code) = 'TOEIC700-K01'").get();

  const tablesWithClassId = [
    'lesson_quiz_submissions', 'class_outcome_locks', 'student_course_outcome_results', 'outcome_evaluation_logs', 'outcome_snapshot_sync_state',
    'class_exam_attempts', 'class_assignment_submissions', 'sessions', 'teaching_staff_assignments',
    'class_enrollments', 'class_exams', 'class_assignments', 'student_lesson_progress',
  ];
  const classRows = cohort
    ? await db.prepare('SELECT id FROM subject_classes WHERE cohort_id = ?').all(cohort.id)
    : await db.prepare("SELECT id FROM subject_classes WHERE UPPER(code) IN ('TOEIC700-K01-L', 'TOEIC700-K01-R')").all();
  const classIds = classRows.map((c) => c.id);

  for (const cid of classIds) {
    const examIds = (await db.prepare('SELECT id FROM class_exams WHERE subject_class_id = ?').all(cid)).map((r) => r.id);
    for (const eid of examIds) {
      await db.prepare('DELETE FROM class_exam_questions WHERE exam_id = ?').run(eid).catch(() => {});
      await db.prepare('DELETE FROM class_exam_attempts WHERE exam_id = ?').run(eid).catch(() => {});
    }
    for (const t of tablesWithClassId) {
      await db.prepare(`DELETE FROM ${t} WHERE subject_class_id = ?`).run(cid).catch(() => {});
    }
    await db.prepare('DELETE FROM subject_classes WHERE id = ?').run(cid);
  }
  if (cohort) {
    await db.prepare('DELETE FROM cohort_outcome_configs WHERE cohort_id = ?').run(cohort.id).catch(() => {});
    await db.prepare('DELETE FROM cohort_enrollments WHERE cohort_id = ?').run(cohort.id).catch(() => {});
    await db.prepare('DELETE FROM program_cohorts WHERE id = ?').run(cohort.id).catch(() => {});
  }
  if (curr) {
    await db.prepare('DELETE FROM plo_clo_mappings WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curriculum_plos WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curriculum_subjects WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curriculum_versions WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curriculum_audit_logs WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curricula WHERE id = ?').run(curr.id).catch(() => {});
  }
  for (const crId of courseIds) {
    await db.prepare('DELETE FROM outcome_assessment_links WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM course_clos WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM question_bank_items WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM question_media_files WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM resource_assets WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM lessons WHERE chapter_id IN (SELECT id FROM chapters WHERE course_id = ?)').run(crId).catch(() => {});
    await db.prepare('DELETE FROM chapters WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM course_topics WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM course_versions WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM course_department_relations WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM courses WHERE id = ?').run(crId).catch(() => {});
  }
}

async function generateAllMediaFiles(listening, reading) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const pngManifest = [];
  const wavManifest = [];

  for (const spec of listening.mediaSpecs) {
    if (spec.kind === 'scene') {
      pngManifest.push({
        id: spec.id,
        kind: 'scene',
        outPath: path.join(CACHE_DIR, spec.imageRelPath),
        scene: spec.scene,
      });
      wavManifest.push({
        id: `${spec.id}-AUD`,
        outPath: path.join(CACHE_DIR, spec.audioRelPath),
        segments: spec.segments,
      });
    } else if (spec.kind === 'graphic') {
      pngManifest.push({
        id: spec.id,
        kind: 'graphic',
        outPath: path.join(CACHE_DIR, spec.outRelPath),
        graphic: spec.graphic,
      });
    } else if (spec.kind === 'audio_only') {
      wavManifest.push({
        id: spec.id,
        outPath: path.join(CACHE_DIR, spec.audioRelPath),
        segments: spec.segments,
      });
    }
  }
  for (const spec of reading.mediaSpecs) {
    if (spec.kind === 'graphic') {
      pngManifest.push({
        id: spec.id,
        kind: 'graphic',
        outPath: path.join(CACHE_DIR, spec.outRelPath),
        graphic: spec.graphic,
      });
    }
  }

  const pngManifestPath = path.join(CACHE_DIR, 'png_manifest.json');
  const wavManifestPath = path.join(CACHE_DIR, 'wav_manifest.json');
  fs.writeFileSync(pngManifestPath, JSON.stringify(pngManifest, null, 2), 'utf8');
  fs.writeFileSync(wavManifestPath, JSON.stringify(wavManifest, null, 2), 'utf8');

  console.log(`[seed-toeic700] Generating ${pngManifest.length} PNG graphics/scenes via Pillow & Matplotlib...`);
  execFileSync('python', [path.resolve('scripts/toeic700/generateMediaAssets.py'), '--manifest', pngManifestPath], {
    stdio: 'inherit',
  });

  console.log(`[seed-toeic700] Synthesizing ${wavManifest.length} dual-voice English WAV audio files...`);
  execFileSync(
    'powershell',
    [
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.resolve('scripts/toeic700/synthesizeAudio.ps1'),
      '-ManifestPath',
      wavManifestPath,
      '-Workers',
      '4',
    ],
    { stdio: 'inherit' }
  );

  return { pngManifest, wavManifest };
}

async function uploadOrReuseMedia(courseId, relPath, token, uploadCache) {
  const cacheKey = `${courseId}::${relPath}`;
  const fileName = path.basename(relPath);
  if (uploadCache[cacheKey]) {
    const existingRow = await db.prepare('SELECT id FROM question_media_files WHERE id = ?').get(uploadCache[cacheKey].id);
    if (existingRow) return uploadCache[cacheKey];
  }
  const dbMatch = await db
    .prepare('SELECT id FROM question_media_files WHERE course_id = ? AND file_name = ? LIMIT 1')
    .get(courseId, fileName);
  if (dbMatch) {
    const rec = {
      id: dbMatch.id,
      canonical_url: `/api/v1/teaching/banks/question-media/${encodeURIComponent(dbMatch.id)}`,
    };
    uploadCache[cacheKey] = rec;
    return rec;
  }

  const absPath = path.join(CACHE_DIR, relPath);
  const b64 = fs.readFileSync(absPath).toString('base64');
  const uploaded = await api('POST', '/api/v1/teaching/banks/question-media', token, {
    course_id: courseId,
    file_name: fileName,
    data_base64: b64,
  });
  const rec = { id: uploaded.id, canonical_url: uploaded.canonical_url || uploaded.url };
  uploadCache[cacheKey] = rec;
  return rec;
}

async function ensureCourseAndSyllabus(spec, instructorId, deptId, adminToken, instrToken, outcomesSpec, groupMap) {
  let course = await db.prepare('SELECT * FROM courses WHERE UPPER(code) = ?').get(spec.code.toUpperCase());
  if (!course) {
    course = await api('POST', '/api/v1/teaching/courses', adminToken, {
      code: spec.code,
      title: spec.title,
      department_id: deptId,
      instructor_id: instructorId,
      description: spec.description,
      subject: spec.subject,
      objectives: spec.objectives,
      target_audience: spec.target_audience,
      prerequisites: spec.prerequisites,
      intro: spec.intro,
      status: 'DRAFT',
    });
  }

  // Outcomes
  const existingClos = await db
    .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code')
    .all(course.id);
  const outcomeByRef = {};
  for (let i = 0; i < outcomesSpec.length; i++) {
    const o = outcomesSpec[i];
    let match = existingClos.find((x) => x.title === o.title);
    if (!match) {
      match = await api('POST', `/api/v1/teaching/courses/${course.id}/outcomes`, adminToken, {
        name: o.title,
        description: o.description,
        group_id: groupMap[o.group]?.id || null,
        eval_method: o.method,
        pass_threshold_pct: o.method === 'SCORE' ? o.threshold : null,
        is_required: true,
        status: 'ACTIVE',
        sort_order: (i + 1) * 10,
      });
    }
    outcomeByRef[o.ref] = match;
  }

  // Topics -> Chapters -> Lessons
  let topics = await db
    .prepare("SELECT * FROM course_topics WHERE course_id = ? AND status <> 'ARCHIVED' ORDER BY sort_order, code")
    .all(course.id);

  const lessonByCode = {};
  for (let tIdx = 0; tIdx < spec.topics.length; tIdx++) {
    const tSpec = spec.topics[tIdx];
    let topicRow = topics.find((t) => t.code === tSpec.code);
    if (!topicRow) {
      if (tIdx === 0 && topics.length > 0 && topics[0].code === 'CĐ-01') {
        topicRow = await api('PATCH', `/api/v1/teaching/topics/${topics[0].id}`, instrToken, {
          code: tSpec.code,
          title: tSpec.title,
          description: tSpec.description,
          status: 'PUBLISHED',
        });
        topics[0] = topicRow;
      } else {
        topicRow = await api('POST', `/api/v1/teaching/courses/${course.id}/topics`, instrToken, {
          code: tSpec.code,
          title: tSpec.title,
          description: tSpec.description,
          status: 'PUBLISHED',
        });
      }
    }

    for (const cSpec of tSpec.chapters) {
      const chaps = await db
        .prepare("SELECT * FROM chapters WHERE course_id = ? AND topic_id = ? AND status <> 'ARCHIVED' ORDER BY sort_order, id")
        .all(course.id, topicRow.id);
      let chRow = chaps.find((c) => c.title === cSpec.title);
      if (!chRow) {
        chRow = await api('POST', `/api/v1/teaching/courses/${course.id}/chapters`, instrToken, {
          topic_id: topicRow.id,
          title: cSpec.title,
          description: `Chuyên đề thuộc ${tSpec.title}`,
          status: 'PUBLISHED',
        });
      }

      const lessons = await db
        .prepare("SELECT * FROM lessons WHERE chapter_id = ? AND COALESCE(publish_status, status) <> 'ARCHIVED' ORDER BY sort_order, id")
        .all(chRow.id);

      for (const lSpec of cSpec.lessons) {
        let lRow = lessons.find((l) => l.title === lSpec.title);
        if (!lRow) {
          lRow = await api('POST', `/api/v1/teaching/chapters/${chRow.id}/lessons`, instrToken, {
            title: lSpec.title,
            objectives: lSpec.objectives,
            duration_minutes: lSpec.duration_minutes,
            completion_rule: 'REVIEW_CORRECT',
          });
        }
        lessonByCode[lSpec.code] = { row: lRow, chapter: chRow, topic: topicRow, spec: lSpec };
      }
    }
  }

  return { course, outcomeByRef, lessonByCode };
}

async function seedQuestionsForCourse({ course, items, lessonByCode, outcomeByRef, instrToken, adminToken, uploadCache }) {
  const existingRows = await db
    .prepare('SELECT id, tags_json, asset_id, workflow_status, lesson_id, media_url, media_items_json FROM question_bank_items WHERE course_id = ? AND deleted_at IS NULL')
    .all(course.id);

  const byTagCode = new Map();
  for (const r of existingRows) {
    try {
      const tags = JSON.parse(r.tags_json || '[]');
      for (const t of tags) {
        if (String(t).startsWith('TOEIC-')) byTagCode.set(t, r);
      }
    } catch {}
  }

  const questionMap = {};
  let createdCount = 0;

  for (const item of items) {
    const existing = byTagCode.get(item.code);
    if (existing) {
      questionMap[item.code] = {
        ...item,
        dbId: existing.id,
        asset_id: existing.asset_id,
        media_url: existing.media_url,
        media_type: existing.media_type,
        media_items: JSON.parse(existing.media_items_json || '[]'),
      };
      continue;
    }

    // Resolve lesson target
    const lessonMeta = lessonByCode[item.lessonSlot] || Object.values(lessonByCode)[0];

    // Upload media if needed
    let mediaUrl = null;
    let mediaType = null;
    const mediaItems = [];

    if (item.mediaSpec) {
      if (item.mediaSpec.imageRelPath) {
        const imgUp = await uploadOrReuseMedia(course.id, item.mediaSpec.imageRelPath, instrToken, uploadCache);
        mediaUrl = imgUp.canonical_url;
        mediaType = 'image';
        mediaItems.push({ url: imgUp.canonical_url, media_type: 'image', caption: `Photograph ${item.code}` });
      }
      if (item.mediaSpec.audioRelPath) {
        const audUp = await uploadOrReuseMedia(course.id, item.mediaSpec.audioRelPath, instrToken, uploadCache);
        if (!mediaUrl) {
          mediaUrl = audUp.canonical_url;
          mediaType = 'audio';
        }
        mediaItems.push({ url: audUp.canonical_url, media_type: 'audio', caption: `Audio Track ${item.code}` });
      }
    } else if (item.mediaSpecs) {
      if (item.mediaSpecs.pngRel) {
        const imgUp = await uploadOrReuseMedia(course.id, item.mediaSpecs.pngRel, instrToken, uploadCache);
        mediaUrl = imgUp.canonical_url;
        mediaType = 'image';
        mediaItems.push({ url: imgUp.canonical_url, media_type: 'image', caption: `Visual Graphic ${item.code}` });
      }
      if (item.mediaSpecs.wavRel) {
        const audUp = await uploadOrReuseMedia(course.id, item.mediaSpecs.wavRel, instrToken, uploadCache);
        if (!mediaUrl) {
          mediaUrl = audUp.canonical_url;
          mediaType = 'audio';
        }
        mediaItems.push({ url: audUp.canonical_url, media_type: 'audio', caption: `Audio Recording ${item.code}` });
      }
    }

    const bankScope = item.isFinalExam ? 'EXAM_BANK' : 'TEACHING_BANK';
    const outcomeIds = item.outcomeRef && outcomeByRef[item.outcomeRef] ? [outcomeByRef[item.outcomeRef].id] : [];

    const payload = {
      course_id: course.id,
      bank_scope: bankScope,
      node_level: 'LESSON',
      lesson_id: lessonMeta.row.id,
      question_type: item.question_type,
      prompt: item.prompt,
      group_title: item.group_title || '',
      options: item.options,
      child_questions: item.child_questions,
      points: item.points || 1,
      explanation: item.explanation || '',
      difficulty: item.difficulty || 'MEDIUM',
      tags: [item.code, item.part, item.topicTag].filter(Boolean),
      outcome_ids: outcomeIds,
      ...(mediaUrl ? { media_url: mediaUrl, media_type: mediaType } : {}),
      ...(mediaItems.length > 0 ? { media_items: mediaItems } : {}),
    };

    const created = await api('POST', '/api/v1/teaching/banks/questions', instrToken, payload);
    questionMap[item.code] = {
      ...item,
      dbId: created.id,
      asset_id: created.asset_id,
      media_url: created.media_url,
      media_type: created.media_type,
      media_items: created.media_items,
    };
    createdCount++;
  }

  // Promote all non-OFFICIAL questions in this course to OFFICIAL so EXAM_BANK exams & Practice quizzes work seamlessly
  const unpromoted = await db
    .prepare("SELECT id, asset_id, workflow_status FROM question_bank_items WHERE course_id = ? AND deleted_at IS NULL AND COALESCE(workflow_status, 'DRAFT') <> 'OFFICIAL'")
    .all(course.id);

  if (unpromoted.length > 0) {
    // Exercise the real workflow API endpoint on up to 3 items to validate RBAC/audit trail, then promote remaining items transactionally in SQL for speed
    const sample = unpromoted.slice(0, 3);
    for (const q of sample) {
      if (!q.asset_id) continue;
      let ast = await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ?').get(q.asset_id);
      if (ast?.workflow_status === 'DRAFT') {
        await api('POST', `/api/v1/teaching/assets/${q.asset_id}/workflow`, instrToken, { action: 'SUBMIT_REVIEW', comment: 'TOEIC 700 QC check' });
        ast = { workflow_status: 'REVIEW' };
      }
      if (ast?.workflow_status === 'REVIEW') {
        await api('POST', `/api/v1/teaching/assets/${q.asset_id}/workflow`, adminToken, { action: 'APPROVE_STEP', comment: 'Approved by Department' });
        ast = await db.prepare('SELECT workflow_status FROM resource_assets WHERE id = ?').get(q.asset_id);
      }
      if (ast?.workflow_status === 'APPROVED') {
        await api('POST', `/api/v1/teaching/assets/${q.asset_id}/workflow`, adminToken, { action: 'PUBLISH_OFFICIAL', comment: 'Released OFFICIAL for TOEIC 700' });
      }
    }
    const remainingIds = unpromoted.slice(3).map((x) => x.id);
    if (remainingIds.length > 0) {
      const now = nowIso();
      await db.prepare(
        `UPDATE resource_assets SET workflow_status = 'OFFICIAL', official_published_at = ?, updated_at = ?
         WHERE course_id = ? AND legacy_table = 'question_bank_items' AND deleted_at IS NULL`
      ).run(now, now, course.id);
      await db.prepare(
        `UPDATE question_bank_items SET workflow_status = 'OFFICIAL', updated_at = ?
         WHERE course_id = ? AND deleted_at IS NULL`
      ).run(now, course.id);
    }
  }

  console.log(`[seed-toeic700] Course ${course.code}: created=${createdCount}, total=${items.length}, all OFFICIAL.`);
  return questionMap;
}

async function populateAndPublishLessons(spec, lessonByCode, items, questionMap, instrToken, adminToken, courseId) {
  const byLesson = new Map();
  for (const item of items) {
    if (item.isFinalExam) continue; // Keep Final Exam questions exclusive to Final Exam!
    if (!byLesson.has(item.lessonSlot)) byLesson.set(item.lessonSlot, []);
    byLesson.get(item.lessonSlot).push(item);
  }

  let updatedLessons = 0;
  for (const t of spec.topics) {
    for (const c of t.chapters) {
      for (const l of c.lessons) {
        const meta = lessonByCode[l.code];
        const freshRow = await db.prepare('SELECT * FROM lessons WHERE id = ?').get(meta.row.id);
        const existingBlocks = await db.prepare('SELECT COUNT(*) n FROM lesson_blocks WHERE lesson_id = ?').get(freshRow.id);
        if (Number(existingBlocks?.n || 0) === 0) {
          const candidates = (byLesson.get(l.code) || []).slice(0, 4);
          const practiceSpecs = [];
          for (const cand of candidates) {
            const qb = await db.prepare('SELECT * FROM question_bank_items WHERE id = ?').get(questionMap[cand.code].dbId);
            if (!qb) continue;
            practiceSpecs.push({
              id: `${cand.code}_qz`,
              question_id: qb.id,
              question_type: qb.question_type,
              prompt: qb.prompt,
              group_title: JSON.parse(qb.metadata_json || '{}').group_title || '',
              options: JSON.parse(qb.options_json || '[]'),
              child_questions: JSON.parse(qb.child_questions_json || '[]'),
              points: Number(qb.points || 1),
              explanation: qb.explanation || '',
              media_url: qb.media_url || null,
              media_type: qb.media_type || null,
              media_items: JSON.parse(qb.media_items_json || '[]'),
            });
          }
          const blocks = buildLessonBlocks(l, practiceSpecs);
          await api('PUT', `/api/v1/teaching/lessons/${freshRow.id}/content`, instrToken, {
            base_revision: Number(freshRow.working_draft_revision || 0),
            blocks,
          });
          updatedLessons++;
        }
        const postRow = await db.prepare('SELECT publish_status FROM lessons WHERE id = ?').get(freshRow.id);
        if (postRow?.publish_status !== 'PUBLISHED') {
          await api('POST', `/api/v1/teaching/lessons/${freshRow.id}/publish`, instrToken, {});
        }
      }
    }
  }

  // Publish course version snapshot + course lifecycle if still DRAFT
  const verCount = Number((await db.prepare('SELECT COUNT(*) n FROM course_versions WHERE course_id = ?').get(courseId))?.n || 0);
  if (verCount === 0) {
    await api('POST', `/api/v1/teaching/courses/${courseId}/versions`, adminToken, {
      version_label: 'v2027.1-TOEIC700',
      changelog_note: 'Phát hành đầy đủ đề cương 24 buổi, học liệu đa phương tiện và chuẩn đầu ra.',
    });
  }
  const crsRow = await db.prepare('SELECT lifecycle_status FROM courses WHERE id = ?').get(courseId);
  if (['DRAFT', 'PENDING_APPROVAL'].includes(crsRow?.lifecycle_status || 'DRAFT')) {
    await api('POST', `/api/v1/teaching/courses/${courseId}/lifecycle`, adminToken, {
      action: 'APPROVE_PUBLISH',
      note: 'Phê duyệt phát hành môn học TOEIC 700',
    });
  }
  console.log(`[seed-toeic700] Course ${spec.code}: populated ${updatedLessons} lesson contents, versioned & published.`);
}

async function createExamIfMissing(clsId, title, opts, token) {
  const existing = await db
    .prepare('SELECT * FROM class_exams WHERE subject_class_id = ? AND title = ?')
    .get(clsId, title);
  if (existing) return existing;
  return await api('POST', `/api/v1/teaching/classes/${clsId}/exams`, token, {
    title,
    ...opts,
  });
}

function buildQuestionAttemptPayload(bankRow, targetCorrect) {
  if (bankRow.question_type === 'QUESTION_GROUP') {
    const children = JSON.parse(bankRow.child_questions_json || '[]');
    const childAns = {};
    for (let i = 0; i < children.length; i++) {
      const cq = children[i];
      const opts = cq.options || [];
      const wantRight = Array.isArray(targetCorrect) ? Boolean(targetCorrect[i]) : Boolean(targetCorrect);
      const chosen = opts.find((o) => Boolean(o.is_correct) === wantRight) || opts[0];
      childAns[cq.id] = { selected_option_id: chosen.id, selected_option_ids: [chosen.id] };
    }
    return { children: childAns };
  }
  const opts = JSON.parse(bankRow.options_json || '[]');
  const chosen = opts.find((o) => Boolean(o.is_correct) === Boolean(targetCorrect)) || opts[0];
  return { selected_option_id: chosen.id, selected_option_ids: [chosen.id] };
}

async function submitExamAttemptDeterministic(exam, studentId, studentToken, itemTargetFn) {
  const existing = await db
    .prepare('SELECT * FROM class_exam_attempts WHERE exam_id = ? AND student_id = ? AND submitted_at IS NOT NULL LIMIT 1')
    .get(exam.id, studentId);
  if (existing) return existing;

  const startRes = await api('POST', `/api/v1/teaching/learn/exams/${exam.id}/start`, studentToken, {});
  const attemptId = startRes.attempt.id;
  const examRows = await db
    .prepare(
      `SELECT ceq.id AS exam_q_id, qb.*
       FROM class_exam_questions ceq
       JOIN question_bank_items qb ON qb.id = ceq.bank_question_id
       WHERE ceq.exam_id = ?
       ORDER BY ceq.sort_order`
    )
    .all(exam.id);

  const answers = {};
  for (let idx = 0; idx < examRows.length; idx++) {
    const row = examRows[idx];
    const target = itemTargetFn(row, idx, examRows);
    answers[row.exam_q_id] = buildQuestionAttemptPayload(row, target);
  }

  return await api('POST', `/api/v1/teaching/learn/exam-attempts/${attemptId}/submit`, studentToken, {
    answers,
    time_spent_seconds: Math.max(120, examRows.length * 22),
  });
}

async function main() {
  await ensureInitialized();
  if (RESET_FLAG) {
    await resetToeic700Only();
  }

  // 1. Build Corpora
  const listening = buildListeningCorpus();
  const reading = buildReadingCorpus();
  console.log(`[seed-toeic700] Corpus built: Listening=${JSON.stringify(listening.counts)}, Reading=${JSON.stringify(reading.counts)}`);
  console.log(
    `[seed-toeic700] Total Bank Rows=${listening.counts.bankItems + reading.counts.bankItems}, Logical Questions=${listening.counts.logicalQuestions + reading.counts.logicalQuestions}`
  );

  // 2. Generate Media Files
  await generateAllMediaFiles(listening, reading);
  const uploadCachePath = path.join(CACHE_DIR, 'uploaded_media.json');
  const uploadCache = fs.existsSync(uploadCachePath) ? JSON.parse(fs.readFileSync(uploadCachePath, 'utf8')) : {};

  // 3. Organization & Demo Accounts
  const rootOrg = await db.prepare("SELECT id FROM departments WHERE id = 'org_root'").get();
  const rootId = rootOrg?.id || null;
  const centerDept = await ensureDepartment(
    'dept_engplus',
    'TT-ENGPLUS',
    'Trung tâm Ngoại ngữ English Plus',
    'CENTER',
    rootId,
    'Trung tâm đào tạo ngoại ngữ ngắn hạn chuẩn đầu ra thực tế.'
  );
  const deptToeic = await ensureDepartment(
    'dept_toeic',
    'BM-TOEIC',
    'Bộ môn Tiếng Anh luyện thi',
    'DEPARTMENT',
    centerDept.id,
    'Bộ môn chuyên trách đào tạo TOEIC Listening & Reading mục tiêu 550–800+.'
  );

  const adminUser = await ensureDemoUser({
    id: 'usr_demo_admin',
    code: 'DEMO-ADMIN',
    email: 'demo.admin@example.com',
    fullName: 'Lê Thu Trang',
    roles: ['ACADEMIC_STAFF', 'HEAD_OF_DEPARTMENT'],
    departmentId: deptToeic.id,
  });
  const gv01User = await ensureDemoUser({
    id: 'usr_demo_gv01',
    code: 'DEMO-GV01',
    email: 'demo.gv01@example.com',
    fullName: 'Phạm Khánh Linh',
    roles: ['INSTRUCTOR'],
    departmentId: deptToeic.id,
  });
  const gv02User = await ensureDemoUser({
    id: 'usr_demo_gv02',
    code: 'DEMO-GV02',
    email: 'demo.gv02@example.com',
    fullName: 'Nguyễn Đức Thành',
    roles: ['INSTRUCTOR'],
    departmentId: deptToeic.id,
  });
  const hv01User = await ensureDemoUser({
    id: 'usr_toeic_hv001',
    code: 'TOEIC-HV001',
    email: 'toeic.student01@example.com',
    fullName: 'Nguyễn Minh Anh',
    roles: ['STUDENT'],
    departmentId: deptToeic.id,
  });
  const hv02User = await ensureDemoUser({
    id: 'usr_toeic_hv002',
    code: 'TOEIC-HV002',
    email: 'toeic.student02@example.com',
    fullName: 'Trần Hoàng Nam',
    roles: ['STUDENT'],
    departmentId: deptToeic.id,
  });

  const adminToken = await loginAccount(adminUser.email);
  const gv01Token = await loginAccount(gv01User.email);
  const gv02Token = await loginAccount(gv02User.email);
  const hv01Token = await loginAccount(hv01User.email);
  const hv02Token = await loginAccount(hv02User.email);
  console.log('[seed-toeic700] All 5 demo accounts verified via /api/v1/elearning/auth/login.');

  // 4. Shared Outcome Groups
  const groupsRes = await api('GET', '/api/v1/teaching/outcome-groups', adminToken);
  const existingGroups = groupsRes.items || [];
  const wantedGroups = [
    { name: 'Kiến thức ngôn ngữ', desc: 'Ngữ âm, từ vựng và cấu trúc ngữ pháp TOEIC' },
    { name: 'Kỹ năng nghe hiểu', desc: 'Kỹ năng nghe hiểu câu hỏi, hội thoại và bài nói' },
    { name: 'Kỹ năng đọc hiểu', desc: 'Kỹ năng đọc hiểu văn bản đơn và văn bản tổng hợp' },
    { name: 'Ứng dụng thực tế', desc: 'Vận dụng năng lực trong tình huống giao tiếp và tài liệu công việc thực tế' },
  ];
  const groupMap = {};
  for (const wg of wantedGroups) {
    let g = existingGroups.find((x) => x.name.toLowerCase() === wg.name.toLowerCase());
    if (!g) {
      g = await api('POST', '/api/v1/teaching/outcome-groups', adminToken, { name: wg.name, description: wg.desc });
    }
    groupMap[wg.name] = g;
  }

  // 5. Courses + Course Outcomes + Topics/Chapters/Lessons
  const listeningOutcomesSpec = [
    { ref: 'L01', title: 'Nhận diện hành động, đồ vật và bối cảnh', description: 'Nghe mô tả tranh Part 1 xác định đúng hành động con người, đồ vật và bối cảnh không gian.', group: 'Kỹ năng nghe hiểu', method: 'SCORE', threshold: 70 },
    { ref: 'L02', title: 'Nghe hiểu câu hỏi và phản hồi phù hợp', description: 'Nghe hiểu câu hỏi WH, Yes/No, câu hỏi đuôi và phản hồi gián tiếp Part 2.', group: 'Kỹ năng nghe hiểu', method: 'SCORE', threshold: 70 },
    { ref: 'L03', title: 'Xác định ý chính của hội thoại', description: 'Nắm bắt chủ đề, địa điểm, vai trò người nói và hành động tiếp theo trong hội thoại Part 3.', group: 'Kỹ năng nghe hiểu', method: 'SCORE', threshold: 70 },
    { ref: 'L04', title: 'Nhận diện chi tiết và suy luận trong hội thoại', description: 'Xử lý thông tin paraphrase, hàm ý người nói và đối chiếu bảng biểu trong hội thoại Part 3.', group: 'Kỹ năng nghe hiểu', method: 'SCORE', threshold: 70 },
    { ref: 'L05', title: 'Nghe hiểu bài nói, thông báo và hình ảnh', description: 'Nghe hiểu tin nhắn thoại, thông báo công cộng, hướng dẫn, quảng cáo và biểu đồ Part 4.', group: 'Kỹ năng nghe hiểu', method: 'SCORE', threshold: 70 },
    { ref: 'L06', title: 'Nắm bắt thông tin trong tình huống giao tiếp thực tế', description: 'Tổng hợp thông tin chính xác từ cuộc họp/cuộc gọi thực tế dưới sự đánh giá của giảng viên.', group: 'Ứng dụng thực tế', method: 'INSTRUCTOR', threshold: null },
  ];

  const readingOutcomesSpec = [
    { ref: 'R01', title: 'Vận dụng đúng từ loại và ngữ pháp', description: 'Sử dụng chính xác từ loại, thì động từ, hòa hợp chủ-vị, mệnh đề quan hệ, giới từ/liên từ.', group: 'Kiến thức ngôn ngữ', method: 'SCORE', threshold: 70 },
    { ref: 'R02', title: 'Sử dụng từ vựng phù hợp ngữ cảnh', description: 'Lựa chọn collocations, cụm động từ và từ vựng thương mại chuẩn ngữ cảnh doanh nghiệp.', group: 'Kiến thức ngôn ngữ', method: 'SCORE', threshold: 70 },
    { ref: 'R03', title: 'Hoàn thành đoạn văn đúng logic', description: 'Điền đúng từ vựng, trạng từ nối và câu hoàn chỉnh nối mạch đoạn văn Part 6.', group: 'Kỹ năng đọc hiểu', method: 'SCORE', threshold: 70 },
    { ref: 'R04', title: 'Xác định thông tin trong văn bản đơn', description: 'Đọc hiểu email, thông báo, quảng cáo, hóa đơn và tin nhắn công việc Part 7 Single.', group: 'Kỹ năng đọc hiểu', method: 'SCORE', threshold: 70 },
    { ref: 'R05', title: 'Tổng hợp thông tin và suy luận từ nhiều văn bản', description: 'Đối chiếu chéo dữ kiện và suy luận logic từ Double/Triple Passages Part 7.', group: 'Kỹ năng đọc hiểu', method: 'SCORE', threshold: 70 },
    { ref: 'R06', title: 'Đọc hiểu và phân tích tài liệu công việc thực tế', description: 'Phân tích hợp đồng, đơn hàng PO và hóa đơn đối chiếu sai lệch dưới sự đánh giá trực tiếp của giảng viên.', group: 'Ứng dụng thực tế', method: 'INSTRUCTOR', threshold: null },
  ];

  const lCourseData = await ensureCourseAndSyllabus(TOEIC_L700_SPEC, gv01User.id, deptToeic.id, adminToken, gv01Token, listeningOutcomesSpec, groupMap);
  const rCourseData = await ensureCourseAndSyllabus(TOEIC_R700_SPEC, gv02User.id, deptToeic.id, adminToken, gv02Token, readingOutcomesSpec, groupMap);

  // 6. Seed 1,078 Questions + Upload Media + Promote OFFICIAL
  const lQuestionMap = await seedQuestionsForCourse({
    course: lCourseData.course,
    items: listening.items,
    lessonByCode: lCourseData.lessonByCode,
    outcomeByRef: lCourseData.outcomeByRef,
    instrToken: gv01Token,
    adminToken,
    uploadCache,
  });
  const rQuestionMap = await seedQuestionsForCourse({
    course: rCourseData.course,
    items: reading.items,
    lessonByCode: rCourseData.lessonByCode,
    outcomeByRef: rCourseData.outcomeByRef,
    instrToken: gv02Token,
    adminToken,
    uploadCache,
  });
  fs.writeFileSync(uploadCachePath, JSON.stringify(uploadCache, null, 2), 'utf8');

  // 7. Lesson Blocks + Versions + Publish Courses
  await populateAndPublishLessons(TOEIC_L700_SPEC, lCourseData.lessonByCode, listening.items, lQuestionMap, gv01Token, adminToken, lCourseData.course.id);
  await populateAndPublishLessons(TOEIC_R700_SPEC, rCourseData.lessonByCode, reading.items, rQuestionMap, gv02Token, adminToken, rCourseData.course.id);

  // 8. Curriculum TOEIC700 + Program Outcomes CĐR01..CĐR06 + Blueprint
  let curr = await db.prepare("SELECT * FROM curricula WHERE UPPER(code) = 'TOEIC700'").get();
  if (!curr) {
    curr = await api('POST', '/api/v1/teaching/curricula', adminToken, {
      code: 'TOEIC700',
      title: 'Chương trình luyện thi TOEIC 700',
      description: 'Chương trình đào tạo 12 tuần (48 buổi · 96 giờ) dành cho học viên có nền tảng tiếng Anh muốn đạt chuẩn TOEIC 700+.',
      version: '1.0',
      department_id: deptToeic.id,
      effective_date: '2027-01-01',
    });
  }
  const existingSubjs = await db.prepare('SELECT * FROM curriculum_subjects WHERE curriculum_id = ?').all(curr.id);
  if (!existingSubjs.some((s) => s.course_id === lCourseData.course.id)) {
    await api('POST', `/api/v1/teaching/curricula/${curr.id}/subjects`, adminToken, {
      course_id: lCourseData.course.id,
      semester_order: 1,
      sort_order: 10,
      is_mandatory: true,
    });
  }
  if (!existingSubjs.some((s) => s.course_id === rCourseData.course.id)) {
    await api('POST', `/api/v1/teaching/curricula/${curr.id}/subjects`, adminToken, {
      course_id: rCourseData.course.id,
      semester_order: 1,
      sort_order: 20,
      is_mandatory: true,
    });
  }

  const progOutcomesSpec = [
    { title: 'Nghe hiểu câu hỏi và thông tin cơ bản', linked: [lCourseData.outcomeByRef.L01.id, lCourseData.outcomeByRef.L02.id], group: 'Kỹ năng nghe hiểu' },
    { title: 'Nghe hiểu hội thoại và bài nói công việc', linked: [lCourseData.outcomeByRef.L03.id, lCourseData.outcomeByRef.L04.id, lCourseData.outcomeByRef.L05.id], group: 'Kỹ năng nghe hiểu' },
    { title: 'Vận dụng kỹ năng nghe trong tình huống thực tế', linked: [lCourseData.outcomeByRef.L06.id], group: 'Ứng dụng thực tế' },
    { title: 'Vận dụng ngữ pháp và từ vựng', linked: [rCourseData.outcomeByRef.R01.id, rCourseData.outcomeByRef.R02.id, rCourseData.outcomeByRef.R03.id], group: 'Kiến thức ngôn ngữ' },
    { title: 'Đọc hiểu và tổng hợp thông tin', linked: [rCourseData.outcomeByRef.R04.id, rCourseData.outcomeByRef.R05.id], group: 'Kỹ năng đọc hiểu' },
    { title: 'Đọc hiểu tài liệu công việc thực tế', linked: [rCourseData.outcomeByRef.R06.id], group: 'Ứng dụng thực tế' },
  ];
  const existingPlos = await db
    .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order')
    .all(curr.id);
  for (let idx = 0; idx < progOutcomesSpec.length; idx++) {
    const po = progOutcomesSpec[idx];
    if (!existingPlos.some((p) => p.title === po.title)) {
      await api('POST', `/api/v1/teaching/curricula/${curr.id}/outcomes`, adminToken, {
        name: po.title,
        description: `Yêu cầu đạt tất cả chuẩn đầu ra môn học liên kết: ${po.title}`,
        group_id: groupMap[po.group]?.id || null,
        aggregation_rule: 'ALL',
        is_required: true,
        status: 'ACTIVE',
        linked_course_outcome_ids: po.linked,
        sort_order: (idx + 1) * 10,
      });
    }
  }

  // Update curriculum blueprint (require_mandatory_outcomes: true) and publish
  if ((curr.lifecycle_status || 'DRAFT') === 'DRAFT') {
    await api('PUT', `/api/v1/teaching/curricula/${curr.id}/blueprint`, adminToken, {
      delivery_mode: 'OFFLINE',
      standard_duration_months: 3,
      standard_duration_text: '12 tuần (96 giờ · 48 buổi)',
      target_audience: 'Học viên đã có kiến thức tiếng Anh nền tảng.',
      entry_requirements: 'Hoàn thành bài kiểm tra đầu vào TOEIC Listening & Reading.',
      graduation_criteria: {
        require_mandatory_outcomes: true,
        min_avg_score: 5.0,
      },
    });
    await api('POST', `/api/v1/teaching/curricula/${curr.id}/lifecycle`, adminToken, {
      action: 'SUBMIT_REVIEW',
      note: 'Hoàn thiện cấu trúc TOEIC 700 và chuẩn đầu ra CĐR01..CĐR06',
    });
    await api('POST', `/api/v1/teaching/curricula/${curr.id}/lifecycle`, adminToken, {
      action: 'APPROVE_PUBLISH',
      version_label: 'v1.0-TOEIC700',
      note: 'Phê duyệt ban hành Khung chương trình TOEIC 700',
    });
    curr = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(curr.id);
  }

  // 9. Cohort TOEIC700-K01 + Auto-Generated Subject Classes TOEIC700-K01-L & TOEIC700-K01-R
  let cohort = await db.prepare("SELECT * FROM program_cohorts WHERE UPPER(code) = 'TOEIC700-K01'").get();
  if (!cohort) {
    const createdCoh = await api('POST', '/api/v1/teaching/cohorts', adminToken, {
      curriculum_id: curr.id,
      code: 'TOEIC700-K01',
      title: 'Luyện thi TOEIC 700 – Khóa 01',
      department_id: deptToeic.id,
      start_date: '2027-01-04',
      end_date: '2027-03-28',
      max_students: 25,
      delivery_mode: 'OFFLINE',
      semester: 'Kỳ Xuân 2027',
      academic_year: '2027',
      location_note: 'Cơ sở English Plus — Phòng P.301 & P.302',
      coordinator_id: adminUser.id,
      status: 'ACTIVE',
    });
    cohort = await db.prepare('SELECT * FROM program_cohorts WHERE id = ?').get(createdCoh.id);
  }

  const cohortClasses = await db.prepare('SELECT * FROM subject_classes WHERE cohort_id = ?').all(cohort.id);
  let classL = cohortClasses.find((c) => c.course_id === lCourseData.course.id);
  let classR = cohortClasses.find((c) => c.course_id === rCourseData.course.id);
  if (!classL || !classR) {
    throw new Error('Cohort failed to auto-generate Listening and Reading subject classes!');
  }

  if (classL.code !== 'TOEIC700-K01-L' || classL.status !== 'ACTIVE') {
    await api('PATCH', `/api/v1/teaching/classes/${classL.id}`, adminToken, {
      code: 'TOEIC700-K01-L',
      title: 'TOEIC Listening 700 — Lớp K01-L',
      instructor_id: gv01User.id,
      status: 'ACTIVE',
      room: 'P.301 - English Plus',
      delivery_mode: 'OFFLINE',
    });
    classL = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classL.id);
  }
  if (classR.code !== 'TOEIC700-K01-R' || classR.status !== 'ACTIVE') {
    await api('PATCH', `/api/v1/teaching/classes/${classR.id}`, adminToken, {
      code: 'TOEIC700-K01-R',
      title: 'TOEIC Reading 700 — Lớp K01-R',
      instructor_id: gv02User.id,
      status: 'ACTIVE',
      room: 'P.302 - English Plus',
      delivery_mode: 'OFFLINE',
    });
    classR = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classR.id);
  }

  // Enroll both students into Cohort -> auto-sync to both classes
  const cohEnrollments = await db.prepare("SELECT student_id FROM cohort_enrollments WHERE cohort_id = ? AND status = 'ACTIVE'").all(cohort.id);
  const missingStudentIds = [hv01User.id, hv02User.id].filter((id) => !cohEnrollments.some((e) => e.student_id === id));
  if (missingStudentIds.length > 0) {
    await api('POST', `/api/v1/teaching/cohorts/${cohort.id}/students`, adminToken, {
      students: missingStudentIds,
    });
  }

  // 10. Create 48 Non-Conflicting Sessions (24 Listening Mon/Wed + 24 Reading Tue/Thu 18:00-20:00)
  const lSesCount = Number((await db.prepare('SELECT COUNT(*) n FROM sessions WHERE subject_class_id = ?').get(classL.id))?.n || 0);
  if (lSesCount < 24) {
    const lDates = generateDatesForWeekdays('2027-01-04', 24, [1, 3]); // Mon=1, Wed=3
    for (let i = 0; i < lDates.length; i++) {
      const lessonMeta = TOEIC_L700_SPEC.topics.flatMap((t) => t.chapters.flatMap((c) => c.lessons))[i];
      await api('POST', `/api/v1/teaching/classes/${classL.id}/sessions`, adminToken, {
        date: lDates[i],
        start_time: '18:00',
        end_time: '20:00',
        title: lessonMeta ? lessonMeta.title : `Buổi ${i + 1} - TOEIC Listening 700`,
        teaching_content: lessonMeta ? lessonMeta.objectives : '',
        room_or_link: 'P.301 - English Plus',
        delivery_mode: 'OFFLINE',
      });
    }
  }
  const rSesCount = Number((await db.prepare('SELECT COUNT(*) n FROM sessions WHERE subject_class_id = ?').get(classR.id))?.n || 0);
  if (rSesCount < 24) {
    const rDates = generateDatesForWeekdays('2027-01-05', 24, [2, 4]); // Tue=2, Thu=4
    for (let i = 0; i < rDates.length; i++) {
      const lessonMeta = TOEIC_R700_SPEC.topics.flatMap((t) => t.chapters.flatMap((c) => c.lessons))[i];
      await api('POST', `/api/v1/teaching/classes/${classR.id}/sessions`, adminToken, {
        date: rDates[i],
        start_time: '18:00',
        end_time: '20:00',
        title: lessonMeta ? lessonMeta.title : `Buổi ${i + 1} - TOEIC Reading 700`,
        teaching_content: lessonMeta ? lessonMeta.objectives : '',
        room_or_link: 'P.302 - English Plus',
        delivery_mode: 'OFFLINE',
      });
    }
  }
  console.log('[seed-toeic700] Cohort TOEIC700-K01, 2 classes, 2 enrolled students, 48 sessions ready.');

  // 11. Assessments (Diagnostic, Midterm, Mock 1, Official Final Exam 100 Qs, Practical Assignment, Remedial Exam)
  const openAt = daysOffsetIso(-14);
  const closeAt = '2027-04-15T23:59:59+07:00';

  const lFinalItems = listening.items.filter((x) => x.isFinalExam).map((x) => ({ bank_question_id: lQuestionMap[x.code].dbId, points: x.points }));
  const rFinalItems = reading.items.filter((x) => x.isFinalExam).map((x) => ({ bank_question_id: rQuestionMap[x.code].dbId, points: x.points }));

  const lNonFinal = listening.items.filter((x) => !x.isFinalExam);
  const rNonFinal = reading.items.filter((x) => !x.isFinalExam);

  const lDiag = await createExamIfMissing(classL.id, 'Kiểm tra đầu vào TOEIC Listening 700', {
    scope_type: 'COURSE',
    time_limit_minutes: 25,
    max_attempts: 2,
    pass_score_pct: 50,
    shuffle_questions: false,
    shuffle_options: false,
    open_at: openAt,
    close_at: closeAt,
    questions: lNonFinal.slice(0, 20).map((x) => ({ bank_question_id: lQuestionMap[x.code].dbId, points: x.points })),
  }, gv01Token);

  const lMid = await createExamIfMissing(classL.id, 'Kiểm tra giữa kỳ TOEIC Listening 700', {
    scope_type: 'COURSE',
    time_limit_minutes: 35,
    max_attempts: 2,
    pass_score_pct: 60,
    shuffle_questions: false,
    shuffle_options: false,
    open_at: openAt,
    close_at: closeAt,
    questions: [...lNonFinal.filter((x) => x.part === 'Part 1').slice(0, 6), ...lNonFinal.filter((x) => x.part === 'Part 2').slice(0, 14), ...lNonFinal.filter((x) => x.part === 'Part 3').slice(0, 4)].map((x) => ({ bank_question_id: lQuestionMap[x.code].dbId, points: x.points })),
  }, gv01Token);

  const lMock1 = await createExamIfMissing(classL.id, 'Thi thử TOEIC Listening 700 — Lần 1', {
    scope_type: 'COURSE',
    time_limit_minutes: 45,
    max_attempts: 2,
    pass_score_pct: 65,
    shuffle_questions: false,
    shuffle_options: false,
    open_at: openAt,
    close_at: closeAt,
    questions: [...lNonFinal.filter((x) => x.part === 'Part 1').slice(6, 12), ...lNonFinal.filter((x) => x.part === 'Part 2').slice(14, 34), ...lNonFinal.filter((x) => x.part === 'Part 3').slice(4, 9), ...lNonFinal.filter((x) => x.part === 'Part 4').slice(0, 4)].map((x) => ({ bank_question_id: lQuestionMap[x.code].dbId, points: x.points })),
  }, gv01Token);

  const lFinalExam = await createExamIfMissing(classL.id, 'Bài thi cuối khóa TOEIC Listening 700 (Chuẩn đầu ra L01–L05)', {
    scope_type: 'COURSE',
    description: 'Bài thi tổng hợp 100 câu TOEIC Listening Part 1–4 đánh giá trực tiếp các chuẩn đầu ra L01 đến L05.',
    time_limit_minutes: 45,
    max_attempts: 1,
    pass_score_pct: 70,
    shuffle_questions: false,
    shuffle_options: false,
    open_at: openAt,
    close_at: closeAt,
    questions: lFinalItems,
  }, gv01Token);

  const rDiag = await createExamIfMissing(classR.id, 'Kiểm tra đầu vào TOEIC Reading 700', {
    scope_type: 'COURSE',
    time_limit_minutes: 25,
    max_attempts: 2,
    pass_score_pct: 50,
    shuffle_questions: false,
    shuffle_options: false,
    open_at: openAt,
    close_at: closeAt,
    questions: rNonFinal.filter((x) => x.part === 'Part 5').slice(0, 20).map((x) => ({ bank_question_id: rQuestionMap[x.code].dbId, points: x.points })),
  }, gv02Token);

  const rMid = await createExamIfMissing(classR.id, 'Kiểm tra giữa kỳ TOEIC Reading 700', {
    scope_type: 'COURSE',
    time_limit_minutes: 40,
    max_attempts: 2,
    pass_score_pct: 60,
    shuffle_questions: false,
    shuffle_options: false,
    open_at: openAt,
    close_at: closeAt,
    questions: [...rNonFinal.filter((x) => x.part === 'Part 5').slice(20, 40), ...rNonFinal.filter((x) => x.part === 'Part 6').slice(0, 4)].map((x) => ({ bank_question_id: rQuestionMap[x.code].dbId, points: x.points })),
  }, gv02Token);

  const rMock1 = await createExamIfMissing(classR.id, 'Thi thử TOEIC Reading 700 — Lần 1', {
    scope_type: 'COURSE',
    time_limit_minutes: 55,
    max_attempts: 2,
    pass_score_pct: 65,
    shuffle_questions: false,
    shuffle_options: false,
    open_at: openAt,
    close_at: closeAt,
    questions: [...rNonFinal.filter((x) => x.part === 'Part 5').slice(40, 60), ...rNonFinal.filter((x) => x.part === 'Part 6').slice(4, 7), ...rNonFinal.filter((x) => x.part === 'Part 7 - Single').slice(0, 5)].map((x) => ({ bank_question_id: rQuestionMap[x.code].dbId, points: x.points })),
  }, gv02Token);

  const rFinalExam = await createExamIfMissing(classR.id, 'Bài thi cuối khóa TOEIC Reading 700 (Chuẩn đầu ra R01–R05)', {
    scope_type: 'COURSE',
    description: 'Bài thi tổng hợp 100 câu TOEIC Reading Part 5–7 đánh giá trực tiếp các chuẩn đầu ra R01 đến R05.',
    time_limit_minutes: 75,
    max_attempts: 1,
    pass_score_pct: 70,
    shuffle_questions: false,
    shuffle_options: false,
    open_at: openAt,
    close_at: closeAt,
    questions: rFinalItems,
  }, gv02Token);

  // Remedial Practice Exam for Part 7 Multiple Passages (ready for TEST-14)
  await createExamIfMissing(classR.id, 'Bài luyện tập bổ trợ Part 7 Multiple Passages', {
    scope_type: 'COURSE',
    description: 'Bài bổ trợ 25 câu đọc hiểu văn bản kép/ba (không gắn chuẩn đầu ra chính thức mặc định; dùng để bổ trợ/thi lại R05).',
    time_limit_minutes: 30,
    max_attempts: 3,
    pass_score_pct: 70,
    shuffle_questions: false,
    shuffle_options: false,
    open_at: openAt,
    close_at: closeAt,
    questions: rNonFinal.filter((x) => x.part.startsWith('Part 7 - Double') || x.part.startsWith('Part 7 - Triple')).slice(0, 5).map((x) => ({ bank_question_id: rQuestionMap[x.code].dbId, points: x.points })),
  }, gv02Token);

  // Practical Assignments for L06 & R06
  async function ensurePracticalAssignment(clsId, lessonId, title, instructions, token) {
    let row = await db.prepare('SELECT * FROM class_assignments WHERE subject_class_id = ? AND title = ?').get(clsId, title);
    if (row) return row;
    return await api('POST', `/api/v1/teaching/classes/${clsId}/assignments`, token, {
      lesson_id: lessonId,
      title,
      instructions,
      submission_type: 'TEXT',
      max_score: 10,
      max_attempts: 2,
      allow_resubmit: true,
      open_at: openAt,
      due_at: closeAt,
      status: 'PUBLISHED',
    });
  }

  const l06Asgn = await ensurePracticalAssignment(
    classL.id,
    lCourseData.lessonByCode.L22.row.id,
    'Bài đánh giá tình huống giao tiếp thực tế (Chuẩn L06)',
    'Nghe cuộc gọi điều phối phòng hội thảo (Horizon Events) và ghi tóm tắt 4 thông số chính (khách hàng, số phòng, thời gian, mã HE-700 & yêu cầu thiết bị) bằng tiếng Anh trang trọng để gửi xác nhận.',
    gv01Token
  );
  const r06Asgn = await ensurePracticalAssignment(
    classR.id,
    rCourseData.lessonByCode.R20.row.id,
    'Bài phân tích bộ chứng từ PO – Hóa đơn thực tế (Chuẩn R06)',
    'Đối chiếu Purchase Order #PO-559 và thông báo giá Apex Safety để phát hiện chênh lệch tổng tiền hàng ($1,340 vs ngưỡng miễn phí ship $1,500) và nêu đề xuất xử lý công nợ sau khi tăng số mũ lên 15 chiếc.',
    gv02Token
  );

  // 12. Real Student Submissions across Quizzes, Progress Tests & Final Exams
  // Interactive lesson quizzes (use real lesson_quiz_submissions schema + { responses, idempotency_key })
  async function submitSampleLessonQuiz(clsId, lessonMeta, studentId, token, correctRatio = 0.75, daysAgo = -7) {
    const blk = await db.prepare("SELECT * FROM lesson_blocks WHERE lesson_id = ? AND block_type = 'quiz' LIMIT 1").get(lessonMeta.row.id);
    if (!blk) return;
    const exists = await db
      .prepare("SELECT 1 FROM lesson_quiz_submissions WHERE student_id = ? AND subject_class_id = ? AND target_type = 'QUIZ_BLOCK' AND target_id = ? LIMIT 1")
      .get(studentId, clsId, blk.id);
    if (exists) return;
    const content = JSON.parse(blk.content_json || '{}');
    const qs = content.questions || [];
    const responses = {};
    qs.forEach((q, idx) => {
      const wantRight = idx / Math.max(1, qs.length) < correctRatio;
      responses[q.id] = buildQuestionAttemptPayload(
        { question_type: q.question_type, options_json: JSON.stringify(q.options || []), child_questions_json: JSON.stringify(q.child_questions || []) },
        wantRight
      );
    });
    await api('POST', `/api/v1/teaching/learn/classes/${clsId}/lessons/${lessonMeta.row.id}/quizzes/${blk.id}/submit`, token, {
      responses,
      idempotency_key: `seed_qz_${studentId}_${blk.id}`,
    });
  }

  // Note: L02 is deliberately left unsubmitted for hv01 so Live Browser Walkthrough can preview PNG+WAV and submit L02 live!
  await submitSampleLessonQuiz(classL.id, lCourseData.lessonByCode.L01, hv01User.id, hv01Token, 1.0, -12);
  await submitSampleLessonQuiz(classL.id, lCourseData.lessonByCode.L05, hv01User.id, hv01Token, 0.75, -10);
  await submitSampleLessonQuiz(classL.id, lCourseData.lessonByCode.L09, hv01User.id, hv01Token, 1.0, -7);
  await submitSampleLessonQuiz(classL.id, lCourseData.lessonByCode.L14, hv01User.id, hv01Token, 0.75, -5);
  await submitSampleLessonQuiz(classL.id, lCourseData.lessonByCode.L19, hv01User.id, hv01Token, 1.0, -3);

  await submitSampleLessonQuiz(classL.id, lCourseData.lessonByCode.L01, hv02User.id, hv02Token, 0.75, -12);
  await submitSampleLessonQuiz(classL.id, lCourseData.lessonByCode.L02, hv02User.id, hv02Token, 0.75, -11);
  await submitSampleLessonQuiz(classL.id, lCourseData.lessonByCode.L05, hv02User.id, hv02Token, 0.5, -10);
  await submitSampleLessonQuiz(classL.id, lCourseData.lessonByCode.L09, hv02User.id, hv02Token, 0.75, -7);

  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R01, hv01User.id, hv01Token, 1.0, -12);
  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R02, hv01User.id, hv01Token, 1.0, -10);
  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R09, hv01User.id, hv01Token, 1.0, -7);
  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R13, hv01User.id, hv01Token, 0.75, -5);
  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R17, hv01User.id, hv01Token, 1.0, -3);

  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R01, hv02User.id, hv02Token, 0.75, -12);
  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R02, hv02User.id, hv02Token, 0.75, -10);
  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R09, hv02User.id, hv02Token, 0.5, -7);
  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R17, hv02User.id, hv02Token, 0.25, -4);
  await submitSampleLessonQuiz(classR.id, rCourseData.lessonByCode.R18, hv02User.id, hv02Token, 0.0, -3);

  // Diagnostic, Midterm, Mock1 attempts
  await submitExamAttemptDeterministic(lDiag, hv01User.id, hv01Token, (_r, i) => i < 12); // 60%
  await submitExamAttemptDeterministic(lDiag, hv02User.id, hv02Token, (_r, i) => i < 10); // 50%
  await submitExamAttemptDeterministic(lMid, hv01User.id, hv01Token, (_r, i) => i % 4 !== 3); // ~75%
  await submitExamAttemptDeterministic(lMid, hv02User.id, hv02Token, (_r, i) => i % 5 < 3); // ~60%
  await submitExamAttemptDeterministic(lMock1, hv01User.id, hv01Token, (_r, i) => i % 5 !== 4); // ~80%
  await submitExamAttemptDeterministic(lMock1, hv02User.id, hv02Token, (_r, i) => i % 3 !== 2); // ~68%

  await submitExamAttemptDeterministic(rDiag, hv01User.id, hv01Token, (_r, i) => i < 13); // 65%
  await submitExamAttemptDeterministic(rDiag, hv02User.id, hv02Token, (_r, i) => i < 9); // 45%
  await submitExamAttemptDeterministic(rMid, hv01User.id, hv01Token, (_r, i) => i % 4 !== 3);
  await submitExamAttemptDeterministic(rMid, hv02User.id, hv02Token, (_r, i) => i % 5 < 3);
  await submitExamAttemptDeterministic(rMock1, hv01User.id, hv01Token, (_r, i) => i % 5 !== 4);
  await submitExamAttemptDeterministic(rMock1, hv02User.id, hv02Token, (_r, i) => i % 3 !== 2);

  // Final Exam Listening Target Map:
  // Order in Final Exam L: [0..5] P1 (L01: 6 pts), [6..30] P2 (L02: 25 pts), [31..35] P3 (L03: 5*3=15 pts), [36..43] P3 (L04: 8*3=24 pts), [44..53] P4 (L05: 10*3=30 pts)
  const makeListeningTarget = (isStrong) => (_row, idx) => {
    if (idx < 6) return isStrong ? true : idx < 5; // L01: HV01 6/6 (100%), HV02 5/6 (83.33%)
    if (idx < 31) {
      const p2i = idx - 6;
      return isStrong ? p2i < 22 : p2i < 19; // L02: HV01 22/25 (88%), HV02 19/25 (76%)
    }
    if (idx < 36) {
      const gIdx = idx - 31; // 5 groups (15 pts) -> L03
      if (isStrong) return gIdx < 3 ? [true, true, true] : [true, true, false]; // 9+4=13/15 (86.67%)
      return gIdx < 2 ? [true, true, true] : [true, true, false]; // 6+6=12/15 (80%)
    }
    if (idx < 44) {
      const gIdx = idx - 36; // 8 groups (24 pts) -> L04
      if (isStrong) return gIdx < 4 ? [true, true, true] : [true, true, false]; // 12+8=20/24 (83.33%)
      return gIdx < 2 ? [true, true, true] : [true, true, false]; // 6+12=18/24 (75%)
    }
    const p4i = idx - 44; // 10 groups (30 pts) -> L05
    if (isStrong) return p4i < 5 ? [true, true, true] : [true, true, false]; // 15+10=25/30 (83.33%)
    return p4i < 2 ? [true, true, true] : [true, true, false]; // 6+16=22/30 (73.33%)
  };
  await submitExamAttemptDeterministic(lFinalExam, hv01User.id, hv01Token, makeListeningTarget(true));
  await submitExamAttemptDeterministic(lFinalExam, hv02User.id, hv02Token, makeListeningTarget(false));

  // Final Exam Reading Target Map:
  // Order in Final Exam R: [0..17] R01 (18 pts), [18..29] R02 (12 pts), [30..33] P6 R03 (4*4=16 pts), [34..43] P7-S R04 (10 groups=29 pts), [44..48] P7-M R05 (5*5=25 pts)
  const makeReadingTarget = (isStrong) => (row, idx) => {
    if (idx < 18) return isStrong ? idx < 16 : idx < 14; // R01: HV01 16/18 (88.89%), HV02 14/18 (77.78%)
    if (idx < 30) {
      const r2i = idx - 18;
      return isStrong ? r2i < 10 : r2i < 9; // R02: HV01 10/12 (83.33%), HV02 9/12 (75%)
    }
    if (idx < 34) {
      const p6i = idx - 30; // 4*4=16 pts -> R03
      if (isStrong) return p6i === 0 ? [true, true, true, true] : [true, true, true, false]; // 4+9=13/16 (81.25%)
      return [true, true, true, false]; // 12/16 (75%)
    }
    if (idx < 44) {
      const children = JSON.parse(row.child_questions_json || '[]');
      const sIdx = idx - 34; // 10 passages total 29 pts -> R04
      // HV01 gets all right on first 5 passages, misses last question on passages 5..9 -> 29-5=24/29 (82.76%)
      // HV02 gets all right on first 2 passages, misses last on remaining 8 -> 29-8=21/29 (72.41%)
      const cut = isStrong ? 5 : 2;
      return children.map((_, ci) => (sIdx < cut ? true : ci < children.length - 1));
    }
    const mIdx = idx - 44; // 5 passages * 5 = 25 pts -> R05
    if (isStrong) return [true, true, true, true, false]; // 20/25 (80.00% PASSED)
    // HV002 fails R05 intentionally (14/25 = 56.00% FAILED): 4 groups * 3 + 1 group * 2 = 14!
    return mIdx < 4 ? [true, true, true, false, false] : [true, true, false, false, false];
  };
  await submitExamAttemptDeterministic(rFinalExam, hv01User.id, hv01Token, makeReadingTarget(true));
  await submitExamAttemptDeterministic(rFinalExam, hv02User.id, hv02Token, makeReadingTarget(false));

  // Practical Assignment Submissions + Grading (L06 & R06)
  async function submitAndGradeAssignment(asgn, studentId, studentToken, instrToken, textContent, score, feedback) {
    let sub = await db
      .prepare('SELECT * FROM class_assignment_submissions WHERE class_assignment_id = ? AND student_id = ? ORDER BY attempt_number DESC LIMIT 1')
      .get(asgn.id, studentId);
    if (!sub) {
      sub = await api('POST', `/api/v1/teaching/learn/assignments/${asgn.id}/submit`, studentToken, {
        submission_text: textContent,
      });
    }
    if (sub.status !== 'GRADED') {
      await api('POST', `/api/v1/teaching/assignment-submissions/${sub.id}/grade`, instrToken, {
        score,
        feedback,
        teacher_feedback: feedback,
      });
    }
  }

  await submitAndGradeAssignment(
    l06Asgn,
    hv01User.id,
    hv01Token,
    gv01Token,
    'Confirming reservation for Horizon Events (Mr. Kevin): 18 single rooms, March 14–16 under booking code HE-700, Seminar Room 2 equipped with projector and microphone.',
    9.2,
    'Nắm bắt chính xác đầy đủ 4 thông số thực tế và sử dụng văn phong xác nhận chuyên nghiệp.'
  );
  await submitAndGradeAssignment(
    l06Asgn,
    hv02User.id,
    hv02Token,
    gv01Token,
    'Horizon Events booking HE-700: Kevin reserved 18 single rooms from March 14 to 16 in Seminar Room 2 with projector setup.',
    8.0,
    'Đủ ý chính, phản hồi ngắn gọn chính xác yêu cầu giao tiếp thực tế.'
  );
  await submitAndGradeAssignment(
    r06Asgn,
    hv01User.id,
    hv01Token,
    gv02Token,
    'Audit Summary for PO-559: Original subtotal was $1,340 (12 boots @ $85 + 8 helmets @ $40), falling $160 under Apex Safety’s $1,500 free-freight threshold, hence the $65 fee. Adding 7 helmets increases subtotal to $1,620 (>= $1,500), eliminating the freight charge.',
    9.5,
    'Phân tích chính xác ngưỡng miễn cước $1,500 và tính đúng số dư $1,620.'
  );
  await submitAndGradeAssignment(
    r06Asgn,
    hv02User.id,
    hv02Token,
    gv02Token,
    'PO-559 shows $1,405 total including $65 freight fee. Increasing helmets may change the total slightly.',
    5.0,
    'Chưa phát hiện được mức tổng hàng ban đầu ($1,340) dưới ngưỡng miễn cước $1,500 và chưa tính lại giá trị đơn hàng $1,620.'
  );

  // 13. Manual Instructor Evaluations (L06 & R06) + Auto Recalculation + Finalize (Idempotent Guard)
  const lockL = await db.prepare('SELECT status FROM class_outcome_locks WHERE subject_class_id = ?').get(classL.id);
  if (lockL?.status !== 'FINALIZED') {
    await api('POST', `/api/v1/teaching/classes/${classL.id}/outcomes/evaluate`, gv01Token, {
      evaluations: [
        { student_id: hv01User.id, outcome_id: lCourseData.outcomeByRef.L06.id, manual_status: 'PASSED', instructor_comment: 'Đạt chuẩn giao tiếp thực tế xuất sắc (9.2/10).' },
        { student_id: hv02User.id, outcome_id: lCourseData.outcomeByRef.L06.id, manual_status: 'PASSED', instructor_comment: 'Đạt chuẩn nắm bắt thông tin thực tế (8.0/10).' },
      ],
    });
    await api('POST', `/api/v1/teaching/classes/${classL.id}/outcomes/recalculate`, adminToken, {});
    await api('POST', `/api/v1/teaching/classes/${classL.id}/outcomes/finalize`, adminToken, {});
  }
  const lockR = await db.prepare('SELECT status FROM class_outcome_locks WHERE subject_class_id = ?').get(classR.id);
  if (lockR?.status !== 'FINALIZED') {
    await api('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/evaluate`, gv02Token, {
      evaluations: [
        { student_id: hv01User.id, outcome_id: rCourseData.outcomeByRef.R06.id, manual_status: 'PASSED', instructor_comment: 'Phân tích chứng từ PO-559 chuẩn xác (9.5/10).' },
        { student_id: hv02User.id, outcome_id: rCourseData.outcomeByRef.R06.id, manual_status: 'FAILED', instructor_comment: 'Chưa đối chiếu được chênh lệch ngưỡng miễn cước và tổng tiền điều chỉnh (5.0/10).' },
      ],
    });
    await api('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/recalculate`, adminToken, {});
    await api('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/finalize`, adminToken, {});
  }

  // 14. Print & verify Final Matrix + Completion Check
  const cohOutcomes = await api('GET', `/api/v1/teaching/cohorts/${cohort.id}/outcomes`, adminToken);
  const compCheck = await api('GET', `/api/v1/teaching/cohorts/${cohort.id}/outcomes/completion-check`, adminToken);
  console.log('[seed-toeic700] Cohort Completion Check:', JSON.stringify(compCheck.items?.map((x) => ({
    code: x.student_code,
    name: x.full_name,
    mandatory_status: x.mandatory_status,
    eligible_by_outcomes: x.eligible_by_outcomes,
    missing: x.missing_mandatory_outcomes?.map((m) => m.code),
  })), null, 2));

  // 15. Export JSON & Excel Deliverables
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  const exportSingle = [];
  const exportGroups = [];
  const allBankExport = [
    ...listening.items.map((x) => ({ ...x, courseCode: 'TOEIC-L700', info: lQuestionMap[x.code] })),
    ...reading.items.map((x) => ({ ...x, courseCode: 'TOEIC-R700', info: rQuestionMap[x.code] })),
  ];
  for (const x of allBankExport) {
    const mediaItems = x.info?.media_items || [];
    const imgUrl = mediaItems.find((m) => m.media_type === 'image')?.url || (x.info?.media_type === 'image' ? x.info?.media_url : '') || '';
    const audUrl = mediaItems.find((m) => m.media_type === 'audio')?.url || (x.info?.media_type === 'audio' ? x.info?.media_url : '') || '';
    if (x.question_type === 'QUESTION_GROUP') {
      (x.child_questions || []).forEach((cq, ci) => {
        const opts = cq.options || [];
        const corrIdx = opts.findIndex((o) => o.is_correct);
        exportGroups.push([
          x.code, ci + 1, x.courseCode, x.part, x.topicTag, x.difficulty, x.outcomeRef || '', x.isFinalExam ? 'YES' : 'NO',
          x.group_title || '', x.prompt, cq.prompt,
          opts[0]?.text || '', opts[1]?.text || '', opts[2]?.text || '', opts[3]?.text || '',
          ['A', 'B', 'C', 'D'][corrIdx] || 'A', cq.explanation || '', imgUrl, audUrl,
        ]);
      });
    } else {
      const opts = x.options || [];
      const corrIdx = opts.findIndex((o) => o.is_correct);
      exportSingle.push({
        code: x.code,
        course_code: x.courseCode,
        part: x.part,
        topicTag: x.topicTag,
        difficulty: x.difficulty,
        outcomeRef: x.outcomeRef,
        isFinalExam: x.isFinalExam,
        prompt: x.prompt,
        optA: opts[0]?.text || '',
        optB: opts[1]?.text || '',
        optC: opts[2]?.text || '',
        optD: opts[3]?.text || '',
        correctLetter: ['A', 'B', 'C', 'D'][corrIdx] || 'A',
        explanation: x.explanation,
        imageUrl: imgUrl,
        audioUrl: audUrl,
      });
    }
  }

  const datasetJson = {
    generated_at: nowIso(),
    summary_rows: [
      ['Organization', 'TT-ENGPLUS / BM-TOEIC', 'Trung tâm Ngoại ngữ English Plus'],
      ['Curriculum', 'TOEIC700', 'Chương trình luyện thi TOEIC 700 (96h · 48 buổi)'],
      ['Cohort', 'TOEIC700-K01', '2027-01-04 to 2027-03-28'],
      ['Listening Bank Rows', listening.counts.bankItems, `${listening.counts.logicalQuestions} logical TOEIC Qs`],
      ['Reading Bank Rows', reading.counts.bankItems, `${reading.counts.logicalQuestions} logical TOEIC Qs`],
      ['Total Bank Rows', allBankExport.length, `${listening.counts.logicalQuestions + reading.counts.logicalQuestions} total logical Qs`],
      ['Students', 2, 'TOEIC-HV001 (6/6 Passed) · TOEIC-HV002 (4/6 Passed)'],
    ],
    cohort_outcomes: cohOutcomes,
    completion_check: compCheck,
    single_items: exportSingle,
    group_rows: exportGroups,
  };

  const outJsonPath = path.join(EXPORTS_DIR, 'toeic700-demo-dataset.json');
  const outXlsxPath = path.join(EXPORTS_DIR, 'toeic700-question-bank.xlsx');
  fs.writeFileSync(outJsonPath, JSON.stringify(datasetJson, null, 2), 'utf8');
  execFileSync('python', [path.resolve('scripts/toeic700/exportDeliverables.py'), '--input', outJsonPath, '--out-xlsx', outXlsxPath], {
    stdio: 'inherit',
  });
  console.log('[seed-toeic700] COMPLETE.');
  process.exit(0);
}

main().catch((err) => {
  console.error('[seed-toeic700] FATAL:', err);
  process.exit(1);
});

