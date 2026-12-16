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
const { ensureLearningIntelligenceSystemSeed } = await import('../backend/teaching/learningIntelligence/seedSystemCatalog.mjs');
const { getOrInitDeploymentKey } = await import('../backend/teaching/learningIntelligence/scopeContext.mjs');
const { collectExamAttemptInteractions } = await import('../backend/teaching/learningIntelligence/interactionCollector.mjs');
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
    'student_mastery_states', 'class_li_config_snapshots', 'adaptive_practice_sessions',
    'lesson_quiz_submissions', 'class_outcome_locks', 'student_course_outcome_results', 'outcome_evaluation_logs', 'outcome_snapshot_sync_state',
    'class_exam_attempts', 'class_assignment_submissions', 'sessions', 'teaching_staff_assignments',
    'class_enrollments', 'class_exams', 'class_assignments', 'student_lesson_progress',
  ];
  const classRows = cohort
    ? await db.prepare('SELECT id FROM subject_classes WHERE cohort_id = ?').all(cohort.id)
    : await db.prepare("SELECT id FROM subject_classes WHERE UPPER(code) IN ('TOEIC700-K01-L', 'TOEIC700-K01-R')").all();
  const classIds = classRows.map((c) => c.id);

  await db.prepare("DELETE FROM knowledge_relations WHERE id LIKE 'krel_t700_o_%'").run().catch(() => {});

  for (const cid of classIds) {
    const examIds = (await db.prepare('SELECT id FROM class_exams WHERE subject_class_id = ?').all(cid)).map((r) => r.id);
    for (const eid of examIds) {
      await db.prepare('DELETE FROM class_exam_questions WHERE exam_id = ?').run(eid).catch(() => {});
      await db.prepare('DELETE FROM class_exam_attempts WHERE exam_id = ?').run(eid).catch(() => {});
    }
    await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'CLASS' AND scope_id = ?").run(cid).catch(() => {});
    await db.prepare('DELETE FROM student_mastery_states WHERE last_subject_class_id = ?').run(cid).catch(() => {});
    for (const t of tablesWithClassId) {
      if (t === 'student_mastery_states') continue;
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
    await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'CURRICULUM' AND scope_id = ?").run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM plo_clo_mappings WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curriculum_plos WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curriculum_subjects WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curriculum_versions WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curriculum_audit_logs WHERE curriculum_id = ?').run(curr.id).catch(() => {});
    await db.prepare('DELETE FROM curricula WHERE id = ?').run(curr.id).catch(() => {});
  }
  for (const crId of courseIds) {
    await db.prepare('DELETE FROM adaptive_practice_sessions WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM learning_interactions WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare('DELETE FROM knowledge_mappings WHERE course_id = ?').run(crId).catch(() => {});
    await db.prepare("DELETE FROM mastery_config_bindings WHERE scope_type = 'COURSE' AND scope_id = ?").run(crId).catch(() => {});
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
  for (const sid of ['usr_toeic_hv01', 'usr_toeic_hv02']) {
    const rem = await db.prepare('SELECT COUNT(*) AS n FROM learning_interactions WHERE student_id = ?').get(sid).catch(() => ({ n: 0 }));
    if (Number(rem?.n || 0) === 0) {
      await db.prepare('DELETE FROM student_mastery_states WHERE student_id = ?').run(sid).catch(() => {});
      await db.prepare('DELETE FROM student_model_states WHERE student_id = ?').run(sid).catch(() => {});
    }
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
  const deploymentKey = await getOrInitDeploymentKey(db);
  await ensureLearningIntelligenceSystemSeed(db);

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

  // 11b. Enable Learning Intelligence for TOEIC 700 + 100% Question/Lesson Knowledge Mappings + Pin Class Snapshots
  const LI_LISTENING_KC_KEYS = [
    'ENG.LIST.KEYWORD', 'ENG.LIST.PHONETIC_WORD', 'ENG.LIST.MAIN_IDEA', 'ENG.LIST.DETAIL',
    'ENG.LIST.QUESTION_INTENT', 'ENG.LIST.DIRECT_RESPONSE', 'ENG.LIST.INDIRECT_RESPONSE',
    'ENG.LIST.INFERENCE', 'ENG.LIST.SPEAKER_PURPOSE', 'ENG.LIST.COMM_CONTEXT',
    'ENG.LIST.MULTI_SPEAKER', 'ENG.LIST.INFO_LINKING',
  ];
  const LI_READING_KC_KEYS = [
    'ENG.GRAM.WORD_CLASS', 'ENG.GRAM.SENTENCE_STRUCT', 'ENG.GRAM.VERB_TENSE', 'ENG.GRAM.SV_AGREEMENT',
    'ENG.GRAM.VOICE_PASSIVE', 'ENG.GRAM.PRONOUN', 'ENG.GRAM.PREPOSITION', 'ENG.GRAM.CONJUNCTION',
    'ENG.GRAM.REL_CLAUSE', 'ENG.GRAM.ADV_CLAUSE', 'ENG.GRAM.CONDITIONAL', 'ENG.GRAM.COMPARISON',
    'ENG.GRAM.INFINITIVE_GERUND', 'ENG.GRAM.MODAL_VERB',
    'ENG.VOCAB.BASIC', 'ENG.VOCAB.TOPIC', 'ENG.VOCAB.CONTEXT', 'ENG.VOCAB.COLLOCATION',
    'ENG.VOCAB.WORD_FORM', 'ENG.VOCAB.SYNONYM', 'ENG.VOCAB.PHRASAL_VERB',
    'ENG.READ.MAIN_IDEA', 'ENG.READ.DETAIL', 'ENG.READ.SKIMMING', 'ENG.READ.SCANNING',
    'ENG.READ.INFERENCE', 'ENG.READ.VOCAB_IN_CONTEXT', 'ENG.READ.TEXT_PURPOSE',
    'ENG.READ.SENTENCE_COHESION', 'ENG.READ.PARAGRAPH_COHESION', 'ENG.READ.CROSS_TEXT',
  ];
  const LI_ALL_KC_KEYS = [...LI_LISTENING_KC_KEYS, ...LI_READING_KC_KEYS];
  const LI_EVIDENCE_SOURCES = ['LESSON_QUIZ', 'VIDEO_QUIZ', 'EXAM', 'ASSIGNMENT', 'DIAGNOSTIC', 'ADAPTIVE_PRACTICE'];

  await api('PUT', '/api/v1/teaching/learning-intelligence/config/bindings', adminToken, {
    scope_type: 'CURRICULUM',
    scope_id: curr.id,
    inheritance_mode: 'CUSTOM',
    li_enabled: true,
    profile_id: 'mpr_toeic_lr',
    kc_scope_ids: LI_ALL_KC_KEYS,
    evidence_sources: LI_EVIDENCE_SOURCES,
    placement_enabled: true,
    recommendation_enabled: true,
    student_visibility_enabled: true,
  });
  await api('PUT', '/api/v1/teaching/learning-intelligence/config/bindings', adminToken, {
    scope_type: 'COURSE',
    scope_id: lCourseData.course.id,
    inheritance_mode: 'CUSTOM',
    li_enabled: true,
    profile_id: 'mpr_toeic_lr',
    kc_scope_ids: LI_LISTENING_KC_KEYS,
    evidence_sources: LI_EVIDENCE_SOURCES,
    placement_enabled: true,
    recommendation_enabled: true,
    student_visibility_enabled: true,
  });
  await api('PUT', '/api/v1/teaching/learning-intelligence/config/bindings', adminToken, {
    scope_type: 'COURSE',
    scope_id: rCourseData.course.id,
    inheritance_mode: 'CUSTOM',
    li_enabled: true,
    profile_id: 'mpr_toeic_lr',
    kc_scope_ids: LI_READING_KC_KEYS,
    evidence_sources: LI_EVIDENCE_SOURCES,
    placement_enabled: true,
    recommendation_enabled: true,
    student_visibility_enabled: true,
  });

  // Map 48 Lessons + 1,078 Questions (+ all child questions) in chunks of <=350 items
  const LISTENING_LESSON_KC = {
    L01: ['ENG.LIST.COMM_CONTEXT', ['ENG.LIST.KEYWORD'], 'PART_1'],
    L02: ['ENG.LIST.KEYWORD', ['ENG.LIST.PHONETIC_WORD'], 'PART_1'],
    L03: ['ENG.LIST.KEYWORD', ['ENG.LIST.COMM_CONTEXT'], 'PART_1'],
    L04: ['ENG.LIST.PHONETIC_WORD', ['ENG.LIST.KEYWORD'], 'PART_1'],
    L05: ['ENG.LIST.QUESTION_INTENT', ['ENG.LIST.DIRECT_RESPONSE'], 'PART_2'],
    L06: ['ENG.LIST.DIRECT_RESPONSE', ['ENG.LIST.QUESTION_INTENT'], 'PART_2'],
    L07: ['ENG.LIST.INDIRECT_RESPONSE', ['ENG.LIST.INFERENCE'], 'PART_2'],
    L08: ['ENG.LIST.INDIRECT_RESPONSE', ['ENG.LIST.PHONETIC_WORD'], 'PART_2'],
    L09: ['ENG.LIST.MULTI_SPEAKER', ['ENG.LIST.MAIN_IDEA'], 'PART_3'],
    L10: ['ENG.LIST.DETAIL', ['ENG.LIST.KEYWORD'], 'PART_3'],
    L11: ['ENG.LIST.INFERENCE', ['ENG.LIST.COMM_CONTEXT'], 'PART_3'],
    L12: ['ENG.LIST.INFO_LINKING', ['ENG.LIST.DETAIL'], 'PART_3'],
    L13: ['ENG.LIST.MULTI_SPEAKER', ['ENG.LIST.INFO_LINKING'], 'PART_3'],
    L14: ['ENG.LIST.SPEAKER_PURPOSE', ['ENG.LIST.MAIN_IDEA'], 'PART_4'],
    L15: ['ENG.LIST.MAIN_IDEA', ['ENG.LIST.DETAIL'], 'PART_4'],
    L16: ['ENG.LIST.DETAIL', ['ENG.LIST.SPEAKER_PURPOSE'], 'PART_4'],
    L17: ['ENG.LIST.INFERENCE', ['ENG.LIST.COMM_CONTEXT'], 'PART_4'],
    L18: ['ENG.LIST.INFO_LINKING', ['ENG.LIST.DETAIL'], 'PART_4'],
    L19: ['ENG.LIST.INFO_LINKING', ['ENG.LIST.KEYWORD'], 'PART_1'],
    L20: ['ENG.LIST.INDIRECT_RESPONSE', ['ENG.LIST.DIRECT_RESPONSE'], 'PART_2'],
    L21: ['ENG.LIST.INFERENCE', ['ENG.LIST.MULTI_SPEAKER'], 'PART_3'],
    L22: ['ENG.LIST.SPEAKER_PURPOSE', ['ENG.LIST.INFO_LINKING'], 'PART_4'],
    L23: ['ENG.LIST.DETAIL', ['ENG.LIST.INFERENCE'], 'PART_3'],
    L24: ['ENG.LIST.COMM_CONTEXT', ['ENG.LIST.MAIN_IDEA'], 'PART_4'],
  };
  const READING_LESSON_KC = {
    R01: ['ENG.READ.SKIMMING', ['ENG.GRAM.SENTENCE_STRUCT'], 'PART_5'],
    R02: ['ENG.GRAM.WORD_CLASS', ['ENG.VOCAB.WORD_FORM'], 'PART_5'],
    R03: ['ENG.GRAM.VERB_TENSE', ['ENG.GRAM.VOICE_PASSIVE'], 'PART_5'],
    R04: ['ENG.GRAM.SV_AGREEMENT', ['ENG.GRAM.PRONOUN'], 'PART_5'],
    R05: ['ENG.GRAM.PREPOSITION', ['ENG.GRAM.CONJUNCTION'], 'PART_5'],
    R06: ['ENG.GRAM.REL_CLAUSE', ['ENG.GRAM.ADV_CLAUSE'], 'PART_5'],
    R07: ['ENG.GRAM.CONDITIONAL', ['ENG.GRAM.SENTENCE_STRUCT'], 'PART_5'],
    R08: ['ENG.VOCAB.COLLOCATION', ['ENG.VOCAB.CONTEXT'], 'PART_5'],
    R09: ['ENG.READ.PARAGRAPH_COHESION', ['ENG.GRAM.WORD_CLASS'], 'PART_6'],
    R10: ['ENG.VOCAB.CONTEXT', ['ENG.READ.VOCAB_IN_CONTEXT'], 'PART_6'],
    R11: ['ENG.READ.SENTENCE_COHESION', ['ENG.READ.PARAGRAPH_COHESION'], 'PART_6'],
    R12: ['ENG.READ.PARAGRAPH_COHESION', ['ENG.READ.SENTENCE_COHESION'], 'PART_6'],
    R13: ['ENG.READ.TEXT_PURPOSE', ['ENG.READ.MAIN_IDEA'], 'PART_7'],
    R14: ['ENG.READ.DETAIL', ['ENG.READ.SCANNING'], 'PART_7'],
    R15: ['ENG.READ.VOCAB_IN_CONTEXT', ['ENG.READ.DETAIL'], 'PART_7'],
    R16: ['ENG.READ.INFERENCE', ['ENG.READ.TEXT_PURPOSE'], 'PART_7'],
    R17: ['ENG.READ.CROSS_TEXT', ['ENG.READ.DETAIL'], 'PART_7'],
    R18: ['ENG.READ.CROSS_TEXT', ['ENG.READ.INFERENCE'], 'PART_7'],
    R19: ['ENG.READ.CROSS_TEXT', ['ENG.READ.MAIN_IDEA'], 'PART_7'],
    R20: ['ENG.READ.CROSS_TEXT', ['ENG.READ.INFERENCE', 'ENG.READ.DETAIL'], 'PART_7'],
    R21: ['ENG.VOCAB.PHRASAL_VERB', ['ENG.VOCAB.COLLOCATION'], 'PART_5'],
    R22: ['ENG.READ.SENTENCE_COHESION', ['ENG.VOCAB.SYNONYM'], 'PART_6'],
    R23: ['ENG.READ.INFERENCE', ['ENG.READ.CROSS_TEXT'], 'PART_7'],
    R24: ['ENG.READ.MAIN_IDEA', ['ENG.READ.CROSS_TEXT'], 'PART_7'],
  };

  function resolveListeningItemMapping(item, idx) {
    if (item.part === 'Part 1') {
      return { examPart: 'PART_1', primary: 'ENG.LIST.KEYWORD', related: ['ENG.LIST.PHONETIC_WORD'] };
    }
    if (item.part === 'Part 2') {
      const p2Keys = ['ENG.LIST.QUESTION_INTENT', 'ENG.LIST.DIRECT_RESPONSE', 'ENG.LIST.INDIRECT_RESPONSE', 'ENG.LIST.PHONETIC_WORD'];
      const pk = p2Keys[idx % p2Keys.length];
      return { examPart: 'PART_2', primary: pk, related: ['ENG.LIST.COMM_CONTEXT'] };
    }
    if (item.part === 'Part 3') {
      const hasGraphic = Boolean(item.mediaSpecs?.pngRel);
      const children = (item.child_questions || []).map((cq, ci) => ({
        child_question_id: cq.id,
        primary_kc_stable_key: ci === 0 ? 'ENG.LIST.MAIN_IDEA' : ci === 1 ? 'ENG.LIST.DETAIL' : hasGraphic ? 'ENG.LIST.INFO_LINKING' : 'ENG.LIST.INFERENCE',
      }));
      return {
        examPart: 'PART_3',
        primary: hasGraphic ? 'ENG.LIST.INFO_LINKING' : 'ENG.LIST.MULTI_SPEAKER',
        related: ['ENG.LIST.DETAIL'],
        children,
      };
    }
    const hasGraphic = Boolean(item.mediaSpecs?.pngRel);
    const children = (item.child_questions || []).map((cq, ci) => ({
      child_question_id: cq.id,
      primary_kc_stable_key: ci === 0 ? 'ENG.LIST.MAIN_IDEA' : ci === 1 ? 'ENG.LIST.DETAIL' : hasGraphic ? 'ENG.LIST.INFO_LINKING' : 'ENG.LIST.SPEAKER_PURPOSE',
    }));
    return {
      examPart: 'PART_4',
      primary: hasGraphic ? 'ENG.LIST.INFO_LINKING' : 'ENG.LIST.SPEAKER_PURPOSE',
      related: ['ENG.LIST.MAIN_IDEA'],
      children,
    };
  }

  function resolveReadingItemMapping(item) {
    if (item.part === 'Part 5') {
      const tag = String(item.topicTag || '').toLowerCase();
      let primary = 'ENG.GRAM.WORD_CLASS';
      let related = ['ENG.GRAM.SENTENCE_STRUCT'];
      if (tag.includes('word form')) { primary = 'ENG.GRAM.WORD_CLASS'; related = ['ENG.VOCAB.WORD_FORM']; }
      else if (tag.includes('pronoun') || tag.includes('determiner')) { primary = 'ENG.GRAM.PRONOUN'; }
      else if (tag.includes('verb tense')) { primary = 'ENG.GRAM.VERB_TENSE'; }
      else if (tag.includes('s-v agreement')) { primary = 'ENG.GRAM.SV_AGREEMENT'; }
      else if (tag.includes('passive')) { primary = 'ENG.GRAM.VOICE_PASSIVE'; }
      else if (tag.includes('prep')) { primary = 'ENG.GRAM.PREPOSITION'; }
      else if (tag.includes('conjunction')) { primary = 'ENG.GRAM.CONJUNCTION'; }
      else if (tag.includes('relative')) { primary = 'ENG.GRAM.REL_CLAUSE'; }
      else if (tag.includes('conditional')) { primary = 'ENG.GRAM.CONDITIONAL'; }
      else if (tag.includes('gerund') || tag.includes('participle') || tag.includes('subjunctive')) { primary = 'ENG.GRAM.INFINITIVE_GERUND'; }
      else if (tag.includes('collocation')) { primary = 'ENG.VOCAB.COLLOCATION'; related = ['ENG.VOCAB.CONTEXT']; }
      else if (tag.includes('phrasal')) { primary = 'ENG.VOCAB.PHRASAL_VERB'; related = ['ENG.VOCAB.CONTEXT']; }
      else if (tag.includes('synonym')) { primary = 'ENG.VOCAB.SYNONYM'; related = ['ENG.VOCAB.CONTEXT']; }
      else if (tag.includes('word choice') || tag.includes('vocab') || tag.includes('topic')) { primary = 'ENG.VOCAB.CONTEXT'; related = ['ENG.VOCAB.COLLOCATION']; }
      return { examPart: 'PART_5', primary, related };
    }
    if (item.part === 'Part 6') {
      const p6ChildKeys = ['ENG.GRAM.WORD_CLASS', 'ENG.VOCAB.CONTEXT', 'ENG.READ.SENTENCE_COHESION', 'ENG.READ.PARAGRAPH_COHESION'];
      const children = (item.child_questions || []).map((cq, ci) => ({
        child_question_id: cq.id,
        primary_kc_stable_key: p6ChildKeys[ci % p6ChildKeys.length],
      }));
      return { examPart: 'PART_6', primary: 'ENG.READ.PARAGRAPH_COHESION', related: ['ENG.READ.SENTENCE_COHESION'], children };
    }
    const isMulti = String(item.part || '').includes('Double') || String(item.part || '').includes('Triple');
    const p7SingleKeys = ['ENG.READ.TEXT_PURPOSE', 'ENG.READ.DETAIL', 'ENG.READ.VOCAB_IN_CONTEXT', 'ENG.READ.INFERENCE'];
    const p7MultiKeys = ['ENG.READ.CROSS_TEXT', 'ENG.READ.DETAIL', 'ENG.READ.CROSS_TEXT', 'ENG.READ.INFERENCE', 'ENG.READ.CROSS_TEXT'];
    const seq = isMulti ? p7MultiKeys : p7SingleKeys;
    const children = (item.child_questions || []).map((cq, ci) => ({
      child_question_id: cq.id,
      primary_kc_stable_key: seq[ci % seq.length],
    }));
    return {
      examPart: 'PART_7',
      primary: isMulti ? 'ENG.READ.CROSS_TEXT' : 'ENG.READ.DETAIL',
      related: isMulti ? ['ENG.READ.INFERENCE'] : ['ENG.READ.MAIN_IDEA'],
      children,
    };
  }

  async function importCourseMappingsChunked(courseId, payloadItems, label) {
    for (let i = 0; i < payloadItems.length; i += 350) {
      const chunk = payloadItems.slice(i, i + 350);
      const res = await api('POST', `/api/v1/teaching/courses/${courseId}/knowledge-mappings/import`, adminToken, { items: chunk });
      if (Number(res?.skipped_count || 0) > 0) {
        throw new Error(`[seed-toeic700] LI Mapping ${label} chunk ${i} skipped ${res.skipped_count}: ${JSON.stringify(res.errors || [])}`);
      }
    }
    const cfg = await api('GET', `/api/v1/teaching/courses/${courseId}/learning-intelligence`, adminToken);
    console.log(`[seed-toeic700] LI Mapping ${label}:`, JSON.stringify(cfg.coverage));
  }

  const lMappingItems = [];
  for (const [lCode, [pk, rk, ep]] of Object.entries(LISTENING_LESSON_KC)) {
    const lMeta = lCourseData.lessonByCode[lCode];
    if (lMeta?.row?.id) {
      lMappingItems.push({
        target_type: 'LESSON',
        target_id: lMeta.row.id,
        primary_kc_stable_key: pk,
        related_kc_stable_keys: rk,
        dimensions: { exam_part: ep },
      });
    }
  }
  listening.items.forEach((item, idx) => {
    const dbId = lQuestionMap[item.code]?.dbId;
    if (!dbId) return;
    const m = resolveListeningItemMapping(item, idx);
    lMappingItems.push({
      target_type: 'QUESTION',
      target_id: dbId,
      primary_kc_stable_key: m.primary,
      related_kc_stable_keys: m.related,
      dimensions: { exam_part: m.examPart },
    });
    for (const ch of m.children || []) {
      lMappingItems.push({
        target_type: 'QUESTION_CHILD',
        target_id: dbId,
        child_question_id: ch.child_question_id,
        primary_kc_stable_key: ch.primary_kc_stable_key,
        dimensions: { exam_part: m.examPart },
      });
    }
  });
  await importCourseMappingsChunked(lCourseData.course.id, lMappingItems, 'TOEIC-L700');

  const rMappingItems = [];
  for (const [rCode, [pk, rk, ep]] of Object.entries(READING_LESSON_KC)) {
    const rMeta = rCourseData.lessonByCode[rCode];
    if (rMeta?.row?.id) {
      rMappingItems.push({
        target_type: 'LESSON',
        target_id: rMeta.row.id,
        primary_kc_stable_key: pk,
        related_kc_stable_keys: rk,
        dimensions: { exam_part: ep },
      });
    }
  }
  reading.items.forEach((item) => {
    const dbId = rQuestionMap[item.code]?.dbId;
    if (!dbId) return;
    const m = resolveReadingItemMapping(item);
    rMappingItems.push({
      target_type: 'QUESTION',
      target_id: dbId,
      primary_kc_stable_key: m.primary,
      related_kc_stable_keys: m.related,
      dimensions: { exam_part: m.examPart },
    });
    for (const ch of m.children || []) {
      rMappingItems.push({
        target_type: 'QUESTION_CHILD',
        target_id: dbId,
        child_question_id: ch.child_question_id,
        primary_kc_stable_key: ch.primary_kc_stable_key,
        dimensions: { exam_part: m.examPart },
      });
    }
  });
  await importCourseMappingsChunked(rCourseData.course.id, rMappingItems, 'TOEIC-R700');

  // Link Knowledge Components to Course Outcomes (SUPPORTS_OUTCOME)
  const kcRowsEng = await db.prepare("SELECT id, stable_key FROM knowledge_components WHERE taxonomy_id = 'ktx_eng_v1'").all();
  const kcIdByKey = Object.fromEntries(kcRowsEng.map((r) => [r.stable_key, r.id]));
  const outcomeSupportPairs = [
    ['ENG.LIST.KEYWORD', lCourseData.outcomeByRef.L01.id],
    ['ENG.LIST.PHONETIC_WORD', lCourseData.outcomeByRef.L01.id],
    ['ENG.LIST.QUESTION_INTENT', lCourseData.outcomeByRef.L02.id],
    ['ENG.LIST.DIRECT_RESPONSE', lCourseData.outcomeByRef.L02.id],
    ['ENG.LIST.INDIRECT_RESPONSE', lCourseData.outcomeByRef.L02.id],
    ['ENG.LIST.MAIN_IDEA', lCourseData.outcomeByRef.L03.id],
    ['ENG.LIST.MULTI_SPEAKER', lCourseData.outcomeByRef.L03.id],
    ['ENG.LIST.DETAIL', lCourseData.outcomeByRef.L04.id],
    ['ENG.LIST.INFERENCE', lCourseData.outcomeByRef.L04.id],
    ['ENG.LIST.SPEAKER_PURPOSE', lCourseData.outcomeByRef.L05.id],
    ['ENG.LIST.INFO_LINKING', lCourseData.outcomeByRef.L05.id],
    ['ENG.GRAM.WORD_CLASS', rCourseData.outcomeByRef.R01.id],
    ['ENG.GRAM.VERB_TENSE', rCourseData.outcomeByRef.R01.id],
    ['ENG.GRAM.SV_AGREEMENT', rCourseData.outcomeByRef.R01.id],
    ['ENG.VOCAB.COLLOCATION', rCourseData.outcomeByRef.R02.id],
    ['ENG.VOCAB.CONTEXT', rCourseData.outcomeByRef.R02.id],
    ['ENG.READ.PARAGRAPH_COHESION', rCourseData.outcomeByRef.R03.id],
    ['ENG.READ.SENTENCE_COHESION', rCourseData.outcomeByRef.R03.id],
    ['ENG.READ.DETAIL', rCourseData.outcomeByRef.R04.id],
    ['ENG.READ.TEXT_PURPOSE', rCourseData.outcomeByRef.R04.id],
    ['ENG.READ.CROSS_TEXT', rCourseData.outcomeByRef.R05.id],
    ['ENG.READ.INFERENCE', rCourseData.outcomeByRef.R05.id],
  ];
  for (let i = 0; i < outcomeSupportPairs.length; i++) {
    const [kcKey, outcomeId] = outcomeSupportPairs[i];
    const fromKcId = kcIdByKey[kcKey];
    if (!fromKcId || !outcomeId) continue;
    await db
      .prepare(
        `INSERT INTO knowledge_relations (id, taxonomy_id, from_kc_id, relation_type, to_kc_id, target_outcome_id, weight, metadata_json, created_at)
         VALUES (?, 'ktx_eng_v1', ?, 'SUPPORTS_OUTCOME', NULL, ?, 1, '{}', ?)
         ON CONFLICT DO NOTHING`
      )
      .run(`krel_t700_o_${i + 1}`, fromKcId, outcomeId, nowIso());
  }

  // Pin LI Configuration Snapshots on both Subject Classes before generating interactions
  await api('POST', `/api/v1/teaching/classes/${classL.id}/learning-intelligence/pin-snapshot`, adminToken, {
    reason: 'Khóa cấu hình Học tập thông minh TOEIC Listening 700 (mpr_toeic_lr v1.0)',
  });
  await api('POST', `/api/v1/teaching/classes/${classR.id}/learning-intelligence/pin-snapshot`, adminToken, {
    reason: 'Khóa cấu hình Học tập thông minh TOEIC Reading 700 (mpr_toeic_lr v1.0)',
  });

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
    const ts = daysOffsetIso(daysAgo);
    await db
      .prepare('UPDATE learning_interactions SET occurred_at = ?, recorded_at = ? WHERE assessment_id = ? AND student_id = ?')
      .run(ts, ts, blk.id, studentId);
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

  // Backfill any previously submitted TOEIC700 exams into learning_interactions (idempotent) + backdate stage timestamps
  async function backfillExamInteractions(clsRow, exam, studentId, daysAgo) {
    const existingLi = await db
      .prepare('SELECT COUNT(*) AS n FROM learning_interactions WHERE assessment_id = ? AND student_id = ?')
      .get(exam.id, studentId);
    if (Number(existingLi?.n || 0) === 0) {
      const attempt = await db
        .prepare('SELECT * FROM class_exam_attempts WHERE exam_id = ? AND student_id = ? AND submitted_at IS NOT NULL ORDER BY attempt_number DESC LIMIT 1')
        .get(exam.id, studentId);
      if (attempt) {
        const qRows = await db
          .prepare('SELECT * FROM class_exam_questions WHERE exam_id = ? ORDER BY sort_order')
          .all(exam.id);
        const rawAnswers = JSON.parse(attempt.answers_json || '{}');
        const itemGrades = JSON.parse(attempt.item_grades_json || '{}');
        await collectExamAttemptInteractions(db, {
          cls: clsRow,
          exam,
          attempt,
          qRows,
          itemGrades,
          answers: rawAnswers,
        });
      }
    }
    const ts = daysOffsetIso(daysAgo);
    await db
      .prepare('UPDATE learning_interactions SET occurred_at = ?, recorded_at = ? WHERE assessment_id = ? AND student_id = ?')
      .run(ts, ts, exam.id, studentId);
  }

  for (const [clsRow, exam, daysAgo] of [
    [classL, lDiag, -14], [classL, lMid, -9], [classL, lMock1, -4], [classL, lFinalExam, -1],
    [classR, rDiag, -14], [classR, rMid, -9], [classR, rMock1, -4], [classR, rFinalExam, -1],
  ]) {
    await backfillExamInteractions(clsRow, exam, hv01User.id, daysAgo);
    await backfillExamInteractions(clsRow, exam, hv02User.id, daysAgo);
  }

  // 13b. Adaptive Practice Sessions (DIAGNOSTIC & PRACTICE) + Recompute Mastery States
  async function ensureAdaptiveSession(clsId, studentId, token, sessionKind, targetKcKeys, questionCount, isCorrectFn, daysAgo) {
    const existing = await db
      .prepare('SELECT id FROM adaptive_practice_sessions WHERE subject_class_id = ? AND student_id = ? AND session_kind = ? LIMIT 1')
      .get(clsId, studentId, sessionKind);
    if (existing) return existing;
    const sess = await api('POST', `/api/v1/teaching/learn/classes/${clsId}/practice-sessions`, token, {
      session_kind: sessionKind,
      ...(targetKcKeys ? { target_kc_stable_keys: targetKcKeys } : {}),
      question_count: questionCount,
    });
    const sessItemRows = await db
      .prepare('SELECT id, bank_question_id, primary_kc_stable_key FROM adaptive_practice_session_items WHERE session_id = ?')
      .all(sess.id);
    const metaByItemId = Object.fromEntries(sessItemRows.map((r) => [r.id, r]));
    for (let idx = 0; idx < (sess.items || []).length; idx++) {
      const it = sess.items[idx];
      const meta = metaByItemId[it.id] || it;
      const bankRow = meta.bank_question_id
        ? await db.prepare('SELECT * FROM question_bank_items WHERE id = ?').get(meta.bank_question_id)
        : null;
      const wantRight = isCorrectFn(meta, idx);
      const response = bankRow
        ? buildQuestionAttemptPayload(bankRow, wantRight)
        : { selected_option_id: it.options?.[wantRight ? 0 : 1]?.id || 'a' };
      await api('POST', `/api/v1/teaching/learn/practice-sessions/${sess.id}/submit`, token, {
        item_id: it.id,
        response,
        response_time_ms: 9500,
      });
    }
    await api('POST', `/api/v1/teaching/learn/practice-sessions/${sess.id}/complete`, token, { action: 'COMPLETE' });
    const ts = daysOffsetIso(daysAgo);
    await db
      .prepare('UPDATE learning_interactions SET occurred_at = ?, recorded_at = ? WHERE assessment_id = ? AND student_id = ?')
      .run(ts, ts, sess.id, studentId);
    return sess;
  }

  await ensureAdaptiveSession(classL.id, hv01User.id, hv01Token, 'DIAGNOSTIC', null, 6, () => true, -13);
  await ensureAdaptiveSession(classL.id, hv02User.id, hv02Token, 'DIAGNOSTIC', null, 6, (_m, i) => i % 3 !== 2, -13);
  await ensureAdaptiveSession(classL.id, hv01User.id, hv01Token, 'PRACTICE', ['ENG.LIST.DETAIL', 'ENG.LIST.INFERENCE'], 4, () => true, -2);
  await ensureAdaptiveSession(classL.id, hv02User.id, hv02Token, 'PRACTICE', ['ENG.LIST.INFERENCE'], 4, (_m, i) => i < 2, -2);

  await ensureAdaptiveSession(classR.id, hv01User.id, hv01Token, 'DIAGNOSTIC', null, 6, () => true, -13);
  await ensureAdaptiveSession(
    classR.id,
    hv02User.id,
    hv02Token,
    'DIAGNOSTIC',
    null,
    6,
    (m) => !String(m.primary_kc_stable_key || '').includes('CROSS_TEXT') && !String(m.primary_kc_stable_key || '').includes('INFERENCE'),
    -13
  );
  await ensureAdaptiveSession(classR.id, hv01User.id, hv01Token, 'PRACTICE', ['ENG.READ.CROSS_TEXT'], 4, () => true, -2);
  await ensureAdaptiveSession(classR.id, hv02User.id, hv02Token, 'PRACTICE', ['ENG.READ.CROSS_TEXT', 'ENG.READ.INFERENCE'], 5, () => false, -2);

  // Recompute Learning Intelligence Mastery States on both TOEIC 700 classes
  const recL = await api('POST', `/api/v1/teaching/classes/${classL.id}/learning-intelligence/recompute`, adminToken, {});
  const recR = await api('POST', `/api/v1/teaching/classes/${classR.id}/learning-intelligence/recompute`, adminToken, {});
  console.log('[seed-toeic700] LI Recompute Listening:', JSON.stringify(recL), 'Reading:', JSON.stringify(recR));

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
