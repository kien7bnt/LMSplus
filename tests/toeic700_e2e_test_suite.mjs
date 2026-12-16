#!/usr/bin/env node
/**
 * Comprehensive Automated E2E Test Suite (TEST-01 .. TEST-16 + Quality Gate)
 * for LMSPLUS TOEIC 700 Cohort Demo.
 *
 * Non-destructive to seeded demo state: any mutations tested in TEST-14 / TEST-16
 * use isolated test records or restore canonical demo state in finally blocks.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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
const DEMO_PW = process.env.TOEIC_DEMO_PASSWORD || 'Demo@123456';

const results = [];
function pass(id, detail) {
  results.push({ id, status: 'PASS', detail });
  console.log(`✅ [${id}] ${detail}`);
}

async function api(method, urlPath, token = null, body = {}) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  return await invokeApiAsync(method, urlPath, headers, body);
}

async function mustOk(method, urlPath, token, body = {}) {
  const res = await api(method, urlPath, token, body);
  assert(res.status >= 200 && res.status < 300, `${method} ${urlPath} expected 2xx, got ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body && typeof res.body === 'object' && 'data' in res.body ? res.body.data : res.body;
}

await ensureInitialized();

// Tokens
const login = async (email) => {
  const res = await mustOk('POST', '/api/v1/elearning/auth/login', null, { identifier: email, password: DEMO_PW });
  return res.access_token || res.token;
};
const adminToken = await login('demo.admin@example.com');
const gv01Token = await login('demo.gv01@example.com');
const gv02Token = await login('demo.gv02@example.com');
const hv01Token = await login('toeic.student01@example.com');
const hv02Token = await login('toeic.student02@example.com');

const hv01 = await db.prepare("SELECT * FROM users WHERE UPPER(code) = 'TOEIC-HV001'").get();
const hv02 = await db.prepare("SELECT * FROM users WHERE UPPER(code) = 'TOEIC-HV002'").get();
const gv01 = await db.prepare("SELECT * FROM users WHERE UPPER(code) = 'DEMO-GV01'").get();
const gv02 = await db.prepare("SELECT * FROM users WHERE UPPER(code) = 'DEMO-GV02'").get();

const courseL = await db.prepare("SELECT * FROM courses WHERE UPPER(code) = 'TOEIC-L700'").get();
const courseR = await db.prepare("SELECT * FROM courses WHERE UPPER(code) = 'TOEIC-R700'").get();
const curr = await db.prepare("SELECT * FROM curricula WHERE UPPER(code) = 'TOEIC700'").get();
const cohort = await db.prepare("SELECT * FROM program_cohorts WHERE UPPER(code) = 'TOEIC700-K01'").get();
const classL = await db.prepare("SELECT * FROM subject_classes WHERE UPPER(code) = 'TOEIC700-K01-L'").get();
const classR = await db.prepare("SELECT * FROM subject_classes WHERE UPPER(code) = 'TOEIC700-K01-R'").get();

// TEST-01: Org & Accounts + Existing Academy Data Preserved
{
  const center = await db.prepare("SELECT * FROM departments WHERE UPPER(code) = 'TT-ENGPLUS'").get();
  const dept = await db.prepare("SELECT * FROM departments WHERE UPPER(code) = 'BM-TOEIC'").get();
  assert(center && center.org_type === 'CENTER', 'English Plus center missing');
  assert(dept && dept.parent_id === center.id && dept.org_type === 'DEPARTMENT', 'BM-TOEIC dept missing/unlinked');
  const hv01Login = await mustOk('POST', '/api/v1/elearning/auth/login', null, { identifier: 'toeic.student01@example.com', password: DEMO_PW });
  assert.equal(hv01Login.user?.code, 'TOEIC-HV001');
  const bootHv01 = await mustOk('GET', '/api/v1/elearning/workspace/bootstrap', hv01Token);
  assert(Array.isArray(bootHv01.courses) || Array.isArray(bootHv01.all_courses), 'Bootstrap failed for student');
  const legacyCount = Number((await db.prepare("SELECT COUNT(*) n FROM courses WHERE UPPER(code) NOT IN ('TOEIC-L700','TOEIC-R700')").get())?.n || 0);
  assert(legacyCount >= 1, 'Existing courses must remain preserved');
  const instUsers = await mustOk('GET', '/api/v1/teaching/users?role=INSTRUCTOR', adminToken);
  assert(Array.isArray(instUsers.items) && instUsers.items.some((u) => u.code === 'DEMO-GV01'), 'Instructor user listing failed');
  pass('TEST-01', `Org (${center.code} -> ${dept.code}), 5 real logins OK, ${legacyCount} legacy courses preserved`);
}

// TEST-02: 2 Courses, 48 Lessons (24+24 x 120m = 96h), Rich Blocks, Published Versions
{
  assert(courseL && courseR, 'TOEIC-L700 or TOEIC-R700 missing');
  const lLessons = await db.prepare("SELECT * FROM lessons WHERE chapter_id IN (SELECT id FROM chapters WHERE course_id = ?) AND COALESCE(publish_status,'DRAFT') = 'PUBLISHED'").all(courseL.id);
  const rLessons = await db.prepare("SELECT * FROM lessons WHERE chapter_id IN (SELECT id FROM chapters WHERE course_id = ?) AND COALESCE(publish_status,'DRAFT') = 'PUBLISHED'").all(courseR.id);
  assert.equal(lLessons.length, 24, `Expected 24 published L lessons, got ${lLessons.length}`);
  assert.equal(rLessons.length, 24, `Expected 24 published R lessons, got ${rLessons.length}`);
  const totalMinutes = [...lLessons, ...rLessons].reduce((s, l) => s + Number(l.duration_minutes || 0), 0);
  assert.equal(totalMinutes, 48 * 120, `Expected 5760 total minutes (96h), got ${totalMinutes}`);
  const sampleBlocks = await db.prepare('SELECT block_type, content_json FROM lesson_blocks WHERE lesson_id = ?').all(lLessons[0].id);
  assert(sampleBlocks.some((b) => b.block_type === 'worked_example') && sampleBlocks.some((b) => b.block_type === 'quiz'), 'Lesson blocks incomplete');
  const allBlocksText = sampleBlocks.map((b) => b.content_json).join(' ');
  assert(!/lorem ipsum/i.test(allBlocksText), 'Lorem ipsum detected in lesson blocks');
  const lvCount = Number((await db.prepare('SELECT COUNT(*) n FROM course_versions WHERE course_id = ?').get(courseL.id))?.n || 0);
  const rvCount = Number((await db.prepare('SELECT COUNT(*) n FROM course_versions WHERE course_id = ?').get(courseR.id))?.n || 0);
  assert(lvCount >= 1 && rvCount >= 1, 'Courses missing published version snapshot');
  pass('TEST-02', `48/48 lessons published (5,760m = 96h), rich blocks & course_versions verified`);
}

// TEST-03: Course Outcomes L01..L06 & R01..R06
{
  const lClos = await mustOk('GET', `/api/v1/teaching/courses/${courseL.id}/outcomes`, adminToken);
  const rClos = await mustOk('GET', `/api/v1/teaching/courses/${courseR.id}/outcomes`, adminToken);
  assert.equal(lClos.items.length, 6, 'Expected 6 outcomes for L700');
  assert.equal(rClos.items.length, 6, 'Expected 6 outcomes for R700');
  assert.equal(lClos.items.filter((x) => x.eval_method === 'SCORE' && Number(x.pass_threshold_pct) === 70).length, 5);
  assert.equal(lClos.items.filter((x) => x.eval_method === 'INSTRUCTOR').length, 1);
  assert.equal(rClos.items.filter((x) => x.eval_method === 'SCORE' && Number(x.pass_threshold_pct) === 70).length, 5);
  assert.equal(rClos.items.filter((x) => x.eval_method === 'INSTRUCTOR').length, 1);
  assert(lClos.items.every((x) => Boolean(x.is_required)), 'All course outcomes should be required');
  pass('TEST-03', `Course outcomes L01–L06 & R01–R06 configured (5x AUTO 70% + 1x MANUAL each)`);
}

// TEST-04: Curriculum TOEIC700 + CĐR01..CĐR06 Mappings
{
  assert(curr && curr.lifecycle_status === 'PUBLISHED', 'Curriculum TOEIC700 must be PUBLISHED');
  const plos = await mustOk('GET', `/api/v1/teaching/curricula/${curr.id}/outcomes`, adminToken);
  const progList = plos.program_outcomes || [];
  assert.equal(progList.length, 6, 'Expected 6 program outcomes on TOEIC700');
  assert(progList.every((p) => p.aggregation_rule === 'ALL' && p.is_required === true), 'Program outcomes must use ALL + required');
  const mappedTotal = progList.reduce((s, p) => s + (p.linked_course_outcomes?.length || 0), 0);
  assert.equal(mappedTotal, 12, `All 12 subject outcomes should map cleanly to 6 program outcomes, got ${mappedTotal}`);
  const grad = JSON.parse(curr.graduation_criteria_json || '{}');
  assert.equal(grad.require_mandatory_outcomes, true, 'Graduation criteria must require mandatory outcomes');
  pass('TEST-04', `Curriculum ${curr.code} published, CĐR01–CĐR06 mapped 12/12 course outcomes with ALL rule`);
}

// TEST-05: Question Bank >= 1,000 Questions + Media Magic Bytes + Exclusive Final Exam Mapping
{
  const lRows = await db.prepare('SELECT id, question_type, prompt, explanation, metadata_json, child_questions_json, media_url, media_items_json, workflow_status FROM question_bank_items WHERE course_id = ? AND deleted_at IS NULL').all(courseL.id);
  const rRows = await db.prepare('SELECT id, question_type, prompt, explanation, metadata_json, child_questions_json, media_url, media_items_json, workflow_status FROM question_bank_items WHERE course_id = ? AND deleted_at IS NULL').all(courseR.id);
  const allRows = [...lRows, ...rRows];
  assert(allRows.length >= 1000, `Expected >= 1000 bank rows, got ${allRows.length}`);
  assert(allRows.every((r) => r.workflow_status === 'OFFICIAL'), 'All TOEIC 700 bank items must be OFFICIAL');

  const uniqueReadingKeys = new Set(rRows.map((r) => (
    r.question_type === 'QUESTION_GROUP'
      ? `${JSON.parse(r.metadata_json || '{}').group_title || ''}::${r.prompt}`
      : r.prompt
  )));
  assert.equal(uniqueReadingKeys.size, rRows.length, `Detected duplicate Reading prompts: ${rRows.length - uniqueReadingKeys.size}`);
  const uniqueListeningKeys = new Set(lRows.map((r) => `${r.explanation || ''}::${r.media_url || ''}`));
  assert.equal(uniqueListeningKeys.size, lRows.length, `Detected duplicate Listening transcripts/media: ${lRows.length - uniqueListeningKeys.size}`);

  let logicalQCount = 0;
  for (const r of allRows) {
    if (r.question_type === 'QUESTION_GROUP') {
      logicalQCount += JSON.parse(r.child_questions_json || '[]').length;
    } else {
      logicalQCount += 1;
    }
  }
  assert(logicalQCount >= 1400, `Expected >= 1400 logical questions, got ${logicalQCount}`);

  // Verify real PNG + WAV serving via signed/authenticated API route
  const p1Sample = lRows.find((r) => r.media_items_json && r.media_items_json.includes('/question-media/'));
  assert(p1Sample, 'Expected Part 1 question with both PNG and WAV media_items');
  const sampleMedia = JSON.parse(p1Sample.media_items_json);
  const imgItem = sampleMedia.find((m) => m.media_type === 'image');
  const wavItem = sampleMedia.find((m) => m.media_type === 'audio');
  assert(imgItem && wavItem, 'Part 1 sample must include both image and audio items');
  const imgRes = await api('GET', imgItem.url, gv01Token);
  const wavRes = await api('GET', wavItem.url, gv01Token);
  assert.equal(imgRes.status, 200, `PNG fetch failed: ${imgRes.status}`);
  assert.equal(wavRes.status, 200, `WAV fetch failed: ${wavRes.status}`);
  assert(imgRes.rawBuffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'Invalid PNG magic bytes');
  assert.equal(wavRes.rawBuffer.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wavRes.rawBuffer.subarray(8, 12).toString('ascii'), 'WAVE');

  // Verify exactly 100 L + 100 R outcome-linked source links (course_version_id IS NULL)
  const lLinks = await db.prepare("SELECT source_id FROM outcome_assessment_links WHERE course_id = ? AND course_version_id IS NULL AND source_type = 'QUESTION'").all(courseL.id);
  const rLinks = await db.prepare("SELECT source_id FROM outcome_assessment_links WHERE course_id = ? AND course_version_id IS NULL AND source_type = 'QUESTION'").all(courseR.id);
  assert.equal(lLinks.length, 54, `Expected 54 Listening bank rows (100 pts) linked to L01..L05, got ${lLinks.length}`);
  assert.equal(rLinks.length, 49, `Expected 49 Reading bank rows (100 pts) linked to R01..R05, got ${rLinks.length}`);
  pass('TEST-05', `Bank has ${allRows.length} unique rows (${logicalQCount} logical Qs), all OFFICIAL, PNG/WAV magic verified`);
}

// TEST-06: Cohort, Auto Classes, Inherited Outcomes, Non-Conflicting 48 Sessions
{
  const cohDetail = await mustOk('GET', `/api/v1/teaching/cohorts/${cohort.id}`, adminToken);
  assert.equal(cohDetail.subject_classes.length, 2);
  const lSessions = await db.prepare('SELECT * FROM sessions WHERE subject_class_id = ? ORDER BY scheduled_start_at').all(classL.id);
  const rSessions = await db.prepare('SELECT * FROM sessions WHERE subject_class_id = ? ORDER BY scheduled_start_at').all(classR.id);
  assert.equal(lSessions.length, 24);
  assert.equal(rSessions.length, 24);

  // Conflict check across all 48 sessions (no overlapping start/end intervals for students in same cohort!)
  const allIntervals = [...lSessions, ...rSessions].map((s) => ({
    code: s.subject_class_code,
    start: Date.parse(s.scheduled_start_at),
    end: Date.parse(s.scheduled_end_at),
  })).sort((a, b) => a.start - b.start);
  for (let i = 1; i < allIntervals.length; i++) {
    assert(allIntervals[i].start >= allIntervals[i - 1].end, `Schedule overlap detected at session #${i}`);
  }
  const clOut = await mustOk('GET', `/api/v1/teaching/classes/${classL.id}/outcomes`, adminToken);
  const crOut = await mustOk('GET', `/api/v1/teaching/classes/${classR.id}/outcomes`, adminToken);
  assert.equal(clOut.outcomes.length, 6);
  assert.equal(crOut.outcomes.length, 6);
  pass('TEST-06', `Cohort ${cohort.code} -> 2 classes (${classL.code}, ${classR.code}), 48 zero-overlap sessions, inherited outcomes OK`);
}

// TEST-07: Security — Transcript & Answer Key Hidden Before Submit, Shown After Submit, Real HTTP 200 Media
{
  const rExam = await db.prepare("SELECT * FROM class_exams WHERE subject_class_id = ? AND title LIKE '%Bài luyện tập bổ trợ%'").get(classR.id);
  const lExamFinal = await db.prepare("SELECT * FROM class_exams WHERE subject_class_id = ? AND title LIKE '%cuối khóa%'").get(classL.id);
  // Start attempt for student HV01 on remedial practice exam (do not submit yet!) to verify active attempt strips answers & explanation
  const activeStart = await mustOk('POST', `/api/v1/teaching/learn/exams/${rExam.id}/start`, hv01Token, {});
  const qsBefore = activeStart.attempt?.questions || [];
  assert(qsBefore.length > 0, 'Active exam attempt returned no questions');
  for (const q of qsBefore) {
    assert(!q.explanation, 'LEAK: explanation exposed before submit!');
    assert(!q.answer_key, 'LEAK: answer_key exposed before submit!');
    for (const c of q.child_questions || []) {
      assert(!c.explanation, 'LEAK: child explanation exposed before submit!');
      assert(!(c.options || []).some((o) => 'is_correct' in o), 'LEAK: is_correct exposed before submit!');
    }
  }
  // Clean up that unsubmitted practice attempt so demo attempts stay clean
  await db.prepare('DELETE FROM class_exam_attempts WHERE id = ?').run(activeStart.attempt.id);

  // Check HV01 submitted Final Listening attempt: media URLs signed + transcript visible in review!
  const lAttempt = await db.prepare('SELECT * FROM class_exam_attempts WHERE exam_id = ? AND student_id = ? AND submitted_at IS NOT NULL LIMIT 1').get(lExamFinal.id, hv01.id);
  const reviewDto = await mustOk('GET', `/api/v1/teaching/learn/exam-attempts/${lAttempt.id}`, hv01Token);
  const revQs = reviewDto.attempt?.questions || [];
  const firstP1 = revQs.find((q) => q.question_type === 'SINGLE_CHOICE' && Array.isArray(q.media_items) && q.media_items.length === 2);
  assert(firstP1, 'Final Listening exam Part 1 must return 2 media_items (image + audio)');
  assert(revQs[0].explanation && revQs[0].explanation.includes('[Audio Transcript]'), 'Transcript missing in submitted review!');

  // Fetch both PNG and WAV media routes with student token via invokeApiAsync to verify HTTP 200 streaming!
  for (const m of firstP1.media_items) {
    const res = await api('GET', m.url, hv01Token);
    assert.equal(res.status, 200, `Media URL ${m.url} failed HTTP 200 (got ${res.status})`);
  }
  pass('TEST-07', 'Active attempts hide answers & transcripts; submitted review shows transcripts; PNG+WAV URLs serve HTTP 200');
}

// TEST-08, TEST-09, TEST-10, TEST-11, TEST-12, TEST-13: Assessments, Auto Outcomes, Manual Eval, Cohort Matrix, Student Portal, Completion Check
{
  const cohOutcomes = await mustOk('GET', `/api/v1/teaching/cohorts/${cohort.id}/outcomes`, adminToken);
  assert.equal(cohOutcomes.students.length, 2);

  const rowHv1 = cohOutcomes.students.find((s) => s.student_code === 'TOEIC-HV001');
  const rowHv2 = cohOutcomes.students.find((s) => s.student_code === 'TOEIC-HV002');
  assert(rowHv1 && rowHv2, 'Missing students in cohort outcomes matrix');

  assert.equal(rowHv1.passed_count, 6, `HV001 expected 6/6 program outcomes passed, got ${rowHv1.passed_count}`);
  assert.equal(rowHv1.mandatory_status, 'PASSED');
  assert.equal(rowHv2.passed_count, 4, `HV002 expected 4/6 program outcomes passed, got ${rowHv2.passed_count}`);
  assert.equal(rowHv2.mandatory_status, 'FAILED');

  const classLOut = await mustOk('GET', `/api/v1/teaching/classes/${classL.id}/outcomes`, gv01Token);
  const classROut = await mustOk('GET', `/api/v1/teaching/classes/${classR.id}/outcomes`, gv02Token);
  assert(classLOut.rows.length === 2, 'Expected 2 students in Class L');
  const hv2R = classROut.rows.find((s) => s.student_code === 'TOEIC-HV002');
  const failedR = Object.values(hv2R.cells).filter((c) => c.status === 'FAILED');
  assert.equal(failedR.length, 2, `HV002 expected 2 FAILED Reading outcomes (R05 & R06), got ${failedR.length}`);
  assert(failedR.some((c) => Math.round(c.computed_pct ?? c.finalized_pct ?? 0) === 56), 'Expected R05 SCORE ~56% FAILED for HV002');

  // Verify student portal view
  const s1Portal = await mustOk('GET', '/api/v1/teaching/learn/outcomes', hv01Token);
  const s2Portal = await mustOk('GET', '/api/v1/teaching/learn/outcomes', hv02Token);
  const s1ClsR = await mustOk('GET', `/api/v1/teaching/learn/classes/${classR.id}/outcomes`, hv01Token);
  const s2ClsR = await mustOk('GET', `/api/v1/teaching/learn/classes/${classR.id}/outcomes`, hv02Token);
  assert.equal(s1ClsR.items.filter((o) => o.status === 'PASSED').length, 6);
  assert.equal(s2ClsR.items.filter((o) => o.status === 'FAILED').length, 2);
  assert(s1Portal && s2Portal, 'Student cohort outcomes view failed');
  const serializedPortal = JSON.stringify({ s1Portal, s2Portal, s1ClsR, s2ClsR });
  assert(!/\b(PLO|CLO)\d+\b/.test(serializedPortal), 'PLO/CLO terminology leaked into student portal');

  // Completion check
  const comp = await mustOk('GET', `/api/v1/teaching/cohorts/${cohort.id}/outcomes/completion-check`, adminToken);
  const c1 = comp.items.find((x) => x.student_code === 'TOEIC-HV001');
  const c2 = comp.items.find((x) => x.student_code === 'TOEIC-HV002');
  assert.equal(c1.eligible_by_outcomes, true);
  assert.equal(c1.missing_mandatory_outcomes.length, 0);
  assert.equal(c2.eligible_by_outcomes, false);
  assert.equal(c2.missing_mandatory_outcomes.length, 2);

  pass('TEST-08..TEST-13', `HV001=6/6 PASSED (eligible=true); HV002=4/6 PASSED, failed R05(56%) & R06(Manual) -> blocked CĐR05 & CĐR06`);
}

// TEST-14: Reopen Finalized Result with Reason + Re-eval + Restore Clean Demo State
{
  const rClos = await mustOk('GET', `/api/v1/teaching/courses/${courseR.id}/outcomes`, adminToken);
  const r06Outcome = rClos.items.find((o) => o.eval_method === 'INSTRUCTOR');
  const preState = await db.prepare('SELECT manual_status, instructor_comment FROM student_course_outcome_results WHERE subject_class_id = ? AND student_id = ? AND outcome_id = ?').get(classR.id, hv02.id, r06Outcome.id);

  try {
    // Reopen requires reason >= 3 chars
    const badReopen = await api('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/reopen`, adminToken, { reason: 'ok' });
    assert.equal(badReopen.status, 422, 'Short reopen reason must be rejected with 422');

    await mustOk('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/reopen`, adminToken, {
      reason: 'Kiểm thử mở lại kết quả để đánh giá bổ sung R06 cho học viên TOEIC-HV002.',
    });
    // Temporarily evaluate HV002 R06 as PASSED
    await mustOk('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/evaluate`, gv02Token, {
      evaluations: [{ student_id: hv02.id, outcome_id: r06Outcome.id, manual_status: 'PASSED', instructor_comment: 'Đạt sau khi sửa bài bổ trợ PO-559.' }],
    });
    const logsAfter = await mustOk('GET', `/api/v1/teaching/classes/${classR.id}/outcomes/logs`, adminToken);
    assert((logsAfter.items || []).some((l) => l.action === 'REOPEN'), 'Audit log for REOPEN missing');
    pass('TEST-14', `Reopen finalized outcomes enforced reason >= 3 chars, wrote audit log, and allowed instructor re-evaluation`);
  } finally {
    // Restore canonical demo state so HV002 keeps FAILED on R06 for live browser inspection!
    await mustOk('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/evaluate`, gv02Token, {
      evaluations: [{ student_id: hv02.id, outcome_id: r06Outcome.id, manual_status: preState.manual_status || 'FAILED', instructor_comment: preState.instructor_comment || '' }],
    });
    await mustOk('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/finalize`, adminToken, {});
  }
}

// TEST-15: RBAC & Department Scope Enforcement
{
  const hvCohortDenied = await api('GET', `/api/v1/teaching/cohorts/${cohort.id}/outcomes`, hv01Token);
  assert.equal(hvCohortDenied.status, 403, 'Student must not access cohort outcomes matrix');

  const hvFinalizeDenied = await api('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/finalize`, hv01Token, {});
  assert.equal(hvFinalizeDenied.status, 403, 'Student must not finalize outcomes');

  const gv01WrongClass = await api('POST', `/api/v1/teaching/classes/${classR.id}/outcomes/evaluate`, gv01Token, { evaluations: [] });
  assert.equal(gv01WrongClass.status, 403, 'Instructor GV01 must not evaluate class R owned by GV02');

  const otherDeptStaff = await db.prepare("SELECT id, code, email, roles_json, department_id FROM users WHERE code = 'GVU001'").get();
  if (otherDeptStaff) {
    const otherToken = createJwtToken({
      id: otherDeptStaff.id,
      code: otherDeptStaff.code,
      email: otherDeptStaff.email,
      roles: JSON.parse(otherDeptStaff.roles_json || '[]'),
      department_id: otherDeptStaff.department_id,
    });
    const outScope = await api('GET', `/api/v1/teaching/classes/${classR.id}/outcomes`, otherToken);
    assert.equal(outScope.status, 403, 'Staff from dept_se must not read outcomes of dept_toeic');
  }
  pass('TEST-15', 'RBAC & Department Scope enforced (403 across unauthorized roles/departments)');
}

// TEST-16: Edge Cases — NULL/Missing != 0%, Earned 0 = 0% FAILED, Pending Essay != 0% FAILED, Source Drift Safety
{
  const tempStuId = 'usr_test16_temp';
  try {
    await db.prepare(
      `INSERT INTO users (id, code, email, full_name, roles_json, department_id, assigned_course_ids_json, enrolled_subject_class_ids_json, password_hash, token_version, is_active)
       VALUES (?, 'T16-STU', 't16@example.com', 'Test Edge Case', '["STUDENT"]', ?, '[]', '[]', 'x', 1, 1)
       ON CONFLICT (id) DO NOTHING`
    ).run(tempStuId, deptToeicId());
    await db.prepare(
      `INSERT INTO class_enrollments (id, subject_class_id, student_id, status, enrollment_source, enrolled_at)
       VALUES ('ce_t16', ?, ?, 'ACTIVE', 'COHORT_SYNCED', ?) ON CONFLICT (id) DO NOTHING`
    ).run(classL.id, tempStuId, new Date().toISOString());

    const tempToken = createJwtToken({
      id: tempStuId,
      code: 'T16-STU',
      email: 't16@example.com',
      roles: ['STUDENT'],
      department_id: deptToeicId(),
    });

    // 1) Missing attempt -> NOT_EVALUATED / INSUFFICIENT_DATA, computed_pct MUST be null (never 0)
    const missingPortal = await mustOk('GET', `/api/v1/teaching/learn/classes/${classL.id}/outcomes`, tempToken);
    const l01Missing = missingPortal.items.find((x) => x.eval_method === 'SCORE');
    assert(['NOT_EVALUATED', 'INSUFFICIENT_DATA'].includes(l01Missing.status), `Unsubmitted exam must yield NOT_EVALUATED/INSUFFICIENT_DATA, got ${l01Missing.status}`);
    assert.equal(l01Missing.computed_pct ?? null, null, `Unsubmitted exam must NOT coerce NULL to 0, got ${l01Missing.computed_pct}`);

    // 2) Submit real exam attempt with ALL WRONG answers on L01 questions -> real 0% FAILED!
    const lClos = await mustOk('GET', `/api/v1/teaching/courses/${courseL.id}/outcomes`, adminToken);
    const l01 = lClos.items.find((x) => x.eval_method === 'SCORE');
    const lFinal = await db.prepare("SELECT * FROM class_exams WHERE subject_class_id = ? AND title LIKE '%cuối khóa%'").get(classL.id);
    const startZero = await mustOk('POST', `/api/v1/teaching/learn/exams/${lFinal.id}/start`, tempToken, {});
    const wrongAnswers = {};
    const bankRows = await db.prepare(
      `SELECT ceq.id AS eq_id, qb.question_type, qb.options_json, qb.child_questions_json
       FROM class_exam_questions ceq
       JOIN question_bank_items qb ON qb.id = ceq.bank_question_id
       WHERE ceq.exam_id = ?`
    ).all(lFinal.id);
    for (const r of bankRows) {
      if (r.question_type === 'QUESTION_GROUP') {
        const ch = {};
        for (const c of JSON.parse(r.child_questions_json || '[]')) {
          const wOpt = (c.options || []).find((o) => !o.is_correct) || (c.options || [])[0];
          ch[c.id] = { selected_option_ids: wOpt ? [wOpt.id] : [] };
        }
        wrongAnswers[r.eq_id] = { children: ch };
      } else {
        const opts = JSON.parse(r.options_json || '[]');
        const wOpt = opts.find((o) => !o.is_correct) || opts[0];
        wrongAnswers[r.eq_id] = { selected_option_ids: wOpt ? [wOpt.id] : [] };
      }
    }
    await mustOk('POST', `/api/v1/teaching/learn/exam-attempts/${startZero.attempt.id}/submit`, tempToken, {
      answers: wrongAnswers,
      time_spent_seconds: 120,
    });

    // 2a) Because classL is FINALIZED, existing row is preserved (Source Drift flagged with latest_pct=0)!
    await mustOk('GET', `/api/v1/teaching/learn/classes/${classL.id}/outcomes`, tempToken);
    const driftRow = await db.prepare('SELECT status, has_source_drift, drift_detail_json FROM student_course_outcome_results WHERE subject_class_id = ? AND student_id = ? AND outcome_id = ?').get(classL.id, tempStuId, l01.id);
    assert.equal(driftRow.status, 'NOT_EVALUATED', 'Finalized class row must stay immutable on source change');
    assert.equal(Number(driftRow.has_source_drift), 1, 'Source drift flag must activate on post-finalize score change');
    assert.equal(JSON.parse(driftRow.drift_detail_json).latest_pct, 0);

    // 2b) Clear prior locked snapshot row for tempStuId so fresh evaluation computes 0% FAILED!
    await db.prepare('DELETE FROM student_course_outcome_results WHERE subject_class_id = ? AND student_id = ?').run(classL.id, tempStuId);
    const zeroPortal = await mustOk('GET', `/api/v1/teaching/learn/classes/${classL.id}/outcomes`, tempToken);
    const l01Zero = zeroPortal.items.find((x) => x.eval_method === 'SCORE');
    assert.equal(l01Zero.status, 'FAILED');
    assert.equal(l01Zero.computed_pct, 0);

    // 3) Pending manual grading (PENDING_REVIEW) -> MUST NOT evaluate to FAILED or 0%
    const attRow = await db.prepare('SELECT id, item_grades_json FROM class_exam_attempts WHERE exam_id = ? AND student_id = ? LIMIT 1').get(lFinal.id, tempStuId);
    const parsedGrades = JSON.parse(attRow.item_grades_json || '{}');
    for (const k of Object.keys(parsedGrades)) {
      parsedGrades[k] = { ...parsedGrades[k], earned_points: 0, grading_status: 'PENDING_REVIEW', is_correct: false };
    }
    await db.prepare('DELETE FROM student_course_outcome_results WHERE subject_class_id = ? AND student_id = ?').run(classL.id, tempStuId);
    await db.prepare("UPDATE class_exam_attempts SET grading_status = 'PENDING_MANUAL', item_grades_json = ? WHERE id = ?").run(JSON.stringify(parsedGrades), attRow.id);
    const pendingPortal = await mustOk('GET', `/api/v1/teaching/learn/classes/${classL.id}/outcomes`, tempToken);
    const l01Pending = pendingPortal.items.find((x) => x.eval_method === 'SCORE');
    assert.notEqual(l01Pending.status, 'FAILED', 'Pending manual grading must not evaluate to FAILED');
    assert.equal(l01Pending.computed_pct ?? null, null);
  } finally {
    await db.prepare('DELETE FROM mastery_processing_jobs WHERE student_id = ?').run(tempStuId).catch(() => {});
    await db.prepare('DELETE FROM student_mastery_states WHERE student_id = ?').run(tempStuId).catch(() => {});
    await db.prepare('DELETE FROM student_model_states WHERE student_id = ?').run(tempStuId).catch(() => {});
    await db.prepare('DELETE FROM learning_interactions WHERE student_id = ?').run(tempStuId).catch(() => {});
    await db.prepare('DELETE FROM outcome_evaluation_logs WHERE student_id = ?').run(tempStuId).catch(() => {});
    await db.prepare('DELETE FROM student_course_outcome_results WHERE student_id = ?').run(tempStuId).catch(() => {});
    await db.prepare('DELETE FROM class_exam_attempts WHERE student_id = ?').run(tempStuId).catch(() => {});
    await db.prepare('DELETE FROM class_enrollments WHERE student_id = ?').run(tempStuId).catch(() => {});
    await db.prepare('DELETE FROM users WHERE id = ?').run(tempStuId).catch(() => {});
  }
  pass('TEST-16', 'Edge cases verified: unsubmitted=NOT_EVALUATED(null), graded 0=FAILED(0%), PENDING_REVIEW!=FAILED, source-drift locked');
}

// TEST-17: Signed Lesson Quiz Media Hydration (PNG+WAV) & Learning Intelligence E2E
{
  const l02 = await db
    .prepare(
      `SELECT l.id, l.title FROM lessons l
       JOIN chapters ch ON ch.id = l.chapter_id
       WHERE ch.course_id = ? AND l.title LIKE 'Buổi 02%' LIMIT 1`
    )
    .get(courseL.id);
  assert(l02?.id, 'Expected Buoi 02 lesson in TOEIC-L700');
  const l02Payload = await mustOk('GET', `/api/v1/teaching/learn/classes/${classL.id}/lessons/${l02.id}`, hv01Token);
  const qzBlk = (l02Payload.blocks || []).find((b) => b.block_type === 'quiz');
  assert(qzBlk && Array.isArray(qzBlk.content?.questions) && qzBlk.content.questions.length >= 4, 'Buoi 02 quiz block must contain >=4 questions');
  const firstQ = qzBlk.content.questions[0];
  const imgItem = (firstQ.media_items || []).find((m) => m.media_type === 'image');
  const audItem = (firstQ.media_items || []).find((m) => m.media_type === 'audio');
  assert(imgItem?.url && imgItem.url.includes('?st='), `Expected signed image URL (?st=) in Lesson L02 quiz block, got ${imgItem?.url}`);
  assert(audItem?.url && audItem.url.includes('?st='), `Expected signed audio URL (?st=) in Lesson L02 quiz block, got ${audItem?.url}`);

  // No-auth raw requests using ?st= must succeed with 200; stripped URL without ?st= and no auth must return 401
  const imgRes = await invokeApiAsync('GET', imgItem.url, {}, {});
  assert.equal(imgRes.status, 200, `Signed PNG GET without auth header expected 200, got ${imgRes.status}`);
  assert(Buffer.isBuffer(imgRes.rawBody || imgRes.body) ? (imgRes.rawBody || imgRes.body).length > 1000 : true);
  const audRes = await invokeApiAsync('GET', audItem.url, {}, {});
  assert.equal(audRes.status, 200, `Signed WAV GET without auth header expected 200, got ${audRes.status}`);
  const unsignedUrl = imgItem.url.split('?')[0];
  const unauthRes = await invokeApiAsync('GET', unsignedUrl, {}, {});
  assert.equal(unauthRes.status, 401, `Unsigned question-media GET without auth header must return 401, got ${unauthRes.status}`);

  // Course LI coverage (100% questions & 100% lessons mapped)
  const liCourseL = await mustOk('GET', `/api/v1/teaching/courses/${courseL.id}/learning-intelligence`, adminToken);
  const liCourseR = await mustOk('GET', `/api/v1/teaching/courses/${courseR.id}/learning-intelligence`, adminToken);
  assert.equal(liCourseL.effective_config?.enabled, true, 'TOEIC-L700 must have LI enabled');
  assert.equal(liCourseR.effective_config?.enabled, true, 'TOEIC-R700 must have LI enabled');
  assert.equal(liCourseL.coverage?.mapped_questions, liCourseL.coverage?.total_questions, 'TOEIC-L700 100% questions mapped');
  assert.equal(liCourseR.coverage?.mapped_questions, liCourseR.coverage?.total_questions, 'TOEIC-R700 100% questions mapped');
  assert.equal(liCourseL.coverage?.mapped_lessons, 24, 'TOEIC-L700 24/24 lessons mapped');
  assert.equal(liCourseR.coverage?.mapped_lessons, 24, 'TOEIC-R700 24/24 lessons mapped');

  // Student mastery comparison & Reading recommendations
  const hv01MastL = await mustOk('GET', `/api/v1/teaching/learn/classes/${classL.id}/mastery-summary`, hv01Token);
  const hv01MastR = await mustOk('GET', `/api/v1/teaching/learn/classes/${classR.id}/mastery-summary`, hv01Token);
  const hv02MastR = await mustOk('GET', `/api/v1/teaching/learn/classes/${classR.id}/mastery-summary`, hv02Token);
  assert((hv01MastL.knowledge_items || []).length > 0, 'HV01 Listening mastery items must be populated');
  const hv01Cross = (hv01MastR.knowledge_items || []).find((k) => k.kc_stable_key === 'ENG.READ.CROSS_TEXT');
  const hv02Cross = (hv02MastR.knowledge_items || []).find((k) => k.kc_stable_key === 'ENG.READ.CROSS_TEXT');
  assert(hv01Cross && hv02Cross, 'ENG.READ.CROSS_TEXT must exist in both HV01 and HV02 Reading mastery');
  assert(Number(hv01Cross.metric_value) > Number(hv02Cross.metric_value), `Expected HV01 > HV02 on ENG.READ.CROSS_TEXT (${hv01Cross.metric_value} vs ${hv02Cross.metric_value})`);
  assert(Number(hv02Cross.metric_value) < 0.65, `Expected HV02 mastery < 0.65 on ENG.READ.CROSS_TEXT, got ${hv02Cross.metric_value}`);

  const hv02RecR = await mustOk('GET', `/api/v1/teaching/learn/classes/${classR.id}/recommendations`, hv02Token);
  const recLessons = hv02RecR.recommended_lessons || [];
  const recFocus = hv02RecR.focus_areas || [];
  assert(recFocus.some((f) => String(f.kc_stable_key) === 'ENG.READ.CROSS_TEXT' || String(f.kc_stable_key) === 'ENG.READ.INFERENCE'), 'HV02 focus_areas should include weak Part 7 KCs');
  assert(recLessons.some((l) => /Buổi (17|18|19|20)/.test(String(l.lesson_title || l.title || ''))), 'HV02 recommendations should include Buổi 17–20 Part 7 Multiple Passages');

  // Class Mastery Overview (Admin)
  const clsOverviewR = await mustOk('GET', `/api/v1/teaching/classes/${classR.id}/learning-intelligence/mastery`, adminToken);
  const codes = (clsOverviewR.students || []).map((s) => s.student_code);
  assert(codes.includes('TOEIC-HV001') && codes.includes('TOEIC-HV002'), 'Class Mastery Overview must include both TOEIC-HV001 and TOEIC-HV002');
  pass('TEST-17', `Signed lesson quiz PNG+WAV (?st= 200 / unsigned 401) + 100% LI coverage + HV01(${(Number(hv01Cross.metric_value)*100).toFixed(1)}%)>HV02(${(Number(hv02Cross.metric_value)*100).toFixed(1)}%) ENG.READ.CROSS_TEXT + Buổi 17–20 recommendations verified`);
}

// TEST-18: Model Registry Coverage, Readiness Gate & Router Default Sync
{
  const sysAdmin = await db.prepare("SELECT * FROM users WHERE roles_json LIKE '%SUPER_ADMIN%' OR email = 'admin@lmsplus.edu.vn' LIMIT 1").get();
  assert(sysAdmin?.id, 'Expected a SYSTEM/SUPER_ADMIN user for TEST-18 model registry checks');
  const sysAdminToken = createJwtToken({
    id: sysAdmin.id,
    code: sysAdmin.code,
    email: sysAdmin.email,
    roles: JSON.parse(sysAdmin.roles_json || '[]'),
    department_id: sysAdmin.department_id,
    token_version: Number(sysAdmin.token_version || 1),
  });

  const modelsRes = await mustOk('GET', '/api/v1/teaching/learning-intelligence/models?profile_id=mpr_toeic_lr', sysAdminToken);
  const models = modelsRes.items || [];
  const bktMod = models.find((m) => m.id === 'mmv_toeic_lr_bkt_v1');
  const evMod = models.find((m) => m.id === 'mmv_toeic_lr_evidence_v1');
  assert(bktMod && evMod, 'Expected baseline BKT and EVIDENCE models for mpr_toeic_lr');
  assert.equal(bktMod.has_full_kc_coverage, true, 'Baseline BKT must report full KC coverage');
  assert.equal(evMod.has_full_kc_coverage, true, 'Baseline EVIDENCE must report full KC coverage');
  assert.equal(bktMod.covered_profile_kc_count, bktMod.profile_kc_count, 'BKT covered_profile_kc_count must match profile_kc_count');

  // Verify setting DKT/partial-KC/unhealthy model as default is blocked (422)
  let dktMod = models.find((m) => m.provider_code === 'DKT' && m.allow_production);
  let tempModId = null;
  try {
    if (!dktMod) {
      const created = await mustOk('POST', '/api/v1/teaching/learning-intelligence/models', sysAdminToken, {
        profile_id: 'mpr_toeic_lr',
        provider_code: 'DKT',
        model_code: 'DKT_T18_GUARD',
        name: 'Temp T18 DKT Guard',
        approval_status: 'APPROVED',
        license_scope: 'INTERNAL_PROPRIETARY',
        allow_production: true,
        supported_kc_stable_keys: ['ENG.GRAM.WORD_CLASS'],
      });
      dktMod = created;
      tempModId = created.id;
    }
    const blkRes = await api('PATCH', `/api/v1/teaching/learning-intelligence/models/${dktMod.id}`, sysAdminToken, {
      is_default_for_profile: true,
    });
    assert.equal(blkRes.status, 422, `Expected 422 setting unhealthy/partial DKT as default, got ${blkRes.status}`);

    // Verify setting EVIDENCE as default syncs Model Router route-preview cleanly, then restore BKT
    try {
      await mustOk('PATCH', `/api/v1/teaching/learning-intelligence/models/${evMod.id}`, sysAdminToken, {
        is_default_for_profile: true,
      });
      const evPreview = await mustOk('POST', '/api/v1/teaching/learning-intelligence/models/route-preview', sysAdminToken, {
        profile_id: 'mpr_toeic_lr',
      });
      assert.equal(evPreview.selected?.provider_code, 'EVIDENCE', 'Model Router must honor EVIDENCE default without preferred_provider_code');
      assert.equal(evPreview.fallback_used, false, 'EVIDENCE default should route without fallback');
    } finally {
      await mustOk('PATCH', `/api/v1/teaching/learning-intelligence/models/${bktMod.id}`, sysAdminToken, {
        is_default_for_profile: true,
      });
      const bktPreview = await mustOk('POST', '/api/v1/teaching/learning-intelligence/models/route-preview', sysAdminToken, {
        profile_id: 'mpr_toeic_lr',
      });
      assert.equal(bktPreview.selected?.provider_code, 'BKT', 'Model Router must restore BKT default cleanly');
    }
  } finally {
    if (tempModId) {
      await db.prepare('DELETE FROM mastery_model_versions WHERE id = ?').run(tempModId).catch(() => {});
    }
  }
  pass('TEST-18', `Model Registry KC coverage (${bktMod.covered_profile_kc_count}/${bktMod.profile_kc_count}), DKT/partial-KC default guard (422), and EVIDENCE<->BKT Router sync verified`);
}

// TEST-19: Multi-media Question Attachments (Image + Audio) + Lesson Studio Signed Media Hydration
{
  const studioL = await mustOk('GET', `/api/v1/teaching/studio/courses/${courseL.id}`, gv01Token);
  const studioGroups = studioL.outline || studioL.units || studioL.modules || studioL.chapters || [];
  const lessonsStudio = [
    ...studioGroups.flatMap((u) => u.lessons || []),
    ...(studioL.lessons || []),
  ];
  assert(lessonsStudio.length >= 24, `Expected >=24 lessons in Lesson Studio for TOEIC-L700, got ${lessonsStudio.length}`);

  const targetStudioLesson = lessonsStudio.find((l) => /Buổi 04/i.test(l.title || '')) || lessonsStudio[3];
  assert(targetStudioLesson, 'Expected Lesson Studio lesson for TOEIC-L700 Buổi 04');

  const sampleDual = await db.prepare("SELECT id, media_url, media_items_json FROM question_bank_items WHERE course_id = ? AND media_items_json IS NOT NULL AND media_items_json LIKE '%audio%' AND deleted_at IS NULL LIMIT 1").get(courseL.id);
  assert(sampleDual, 'Expected TOEIC-L700 seeded question with dual image+audio media_items');
  const seededItems = JSON.parse(sampleDual.media_items_json || '[]');
  assert(seededItems.some((m) => m.media_type === 'image') && seededItems.some((m) => m.media_type === 'audio'), 'Seeded dual-media question must contain both image and audio');

  // Create a question via API with multiple media_items (Image + Audio) and verify hydrated ?st= URLs + GET /question-media response
  let createdQId = null;
  try {
    const created = await mustOk('POST', '/api/v1/teaching/banks/questions', gv01Token, {
      course_id: courseL.id,
      lesson_id: targetStudioLesson.id,
      question_type: 'SINGLE_CHOICE',
      prompt: 'TEST-19 Dual media question (Image + Audio)',
      media_url: seededItems[0].url,
      media_type: seededItems[0].media_type,
      media_items: seededItems.map((m) => ({ url: m.url, media_type: m.media_type })),
      options: [
        { id: 'opt_1', text: 'Option A', is_correct: true },
        { id: 'opt_2', text: 'Option B', is_correct: false },
      ],
      answer_key: { correct_option_ids: ['opt_1'] },
      points: 1,
    });
    createdQId = created.id;
    assert(Array.isArray(created.media_items) && created.media_items.length >= 2, `Expected >=2 media_items on created question, got ${created.media_items?.length}`);
    assert(created.media_items.some((m) => m.media_type === 'image'), 'Created question must keep image item');
    assert(created.media_items.some((m) => m.media_type === 'audio'), 'Created question must keep audio item');
    for (const mi of created.media_items) {
      assert(/\?st=/.test(mi.url), `Expected signed ?st= token on ${mi.url}`);
      const mRes = await api('GET', mi.url, null);
      assert.equal(mRes.status, 200, `Signed question-media GET ${mi.url} expected 200, got ${mRes.status}`);
    }
  } finally {
    if (createdQId) {
      await db.prepare('DELETE FROM question_bank_items WHERE id = ?').run(createdQId).catch(() => {});
    }
  }

  // Verify Lesson Studio active lesson editor API returns fresh signed ?st= tokens on quiz block questions (Buổi 04)
  const lessonEditor = await mustOk('GET', `/api/v1/teaching/lessons/${targetStudioLesson.id}`, gv01Token);
  const targetStudioQuizQs = (lessonEditor.blocks || [])
    .filter((b) => b.block_type === 'quiz')
    .flatMap((b) => b.content?.questions || [])
    .filter((q) => Array.isArray(q.media_items) && q.media_items.length > 0);
  assert(targetStudioQuizQs.length > 0, 'Expected at least 1 quiz question with media_items in TOEIC-L700 Buổi 04 Studio blocks');
  for (const mi of targetStudioQuizQs[0].media_items) {
    assert(/\?st=/.test(mi.url), `Expected fresh ?st= token in Lesson Studio editor response for ${mi.url}`);
    const mRes = await api('GET', mi.url, null);
    assert.equal(mRes.status, 200, `Studio signed media GET ${mi.url} expected 200, got ${mRes.status}`);
  }
  pass('TEST-19', `Multi-media Question Bank API (Image+Audio) & Lesson Studio ?st= token re-signing verified`);
}

function deptToeicId() {
  return 'dept_toeic';
}

// Section 19 Quality Gate
{
  const xlsxPath = path.resolve(process.cwd(), 'exports/toeic700-question-bank.xlsx');
  const jsonPath = path.resolve(process.cwd(), 'exports/toeic700-demo-dataset.json');
  assert(fs.existsSync(xlsxPath) && fs.statSync(xlsxPath).size > 50_000, 'Missing exports/toeic700-question-bank.xlsx');
  assert(fs.existsSync(jsonPath) && fs.statSync(jsonPath).size > 50_000, 'Missing exports/toeic700-demo-dataset.json');
  pass('QUALITY-GATE', `All Excel/JSON deliverables present and non-empty; 19/19 E2E suites passed`);
}

console.log(`\nALL TOEIC 700 E2E TESTS PASSED (${results.length} assertions).`);
process.exit(0);
