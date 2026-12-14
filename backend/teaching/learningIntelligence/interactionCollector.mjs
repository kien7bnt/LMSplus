/**
 * Learning Intelligence — Universal Learning Interaction Collector & Evidence Policy Processor.
 *
 * Hỗ trợ thu thập chuẩn hóa từ 4 nguồn hiện hữu của LMS+:
 *  1. VIDEO_QUIZ (`submitVideoMarkerAnswer` trong studio.mjs)
 *  2. LESSON_QUIZ (`submitStandaloneQuizBlock` trong studio.mjs)
 *  3. EXAM (`finalizeExamAttempt`, `/exam-attempts/:id/grade`, `/appeals/:id/review`)
 *  4. ASSIGNMENT (`upsertStudentAssignmentSubmission`, `/assignment-submissions/:id/grade`)
 *
 * Bảo đảm các bất biến:
 *  - Nếu môn học / lớp học chưa bật Learning Intelligence -> thoát ngay (<1ms), 0 bản ghi sinh ra.
 *  - Câu hỏi chùm (`QUESTION_GROUP`) luôn tách thành N bản ghi theo từng câu con (`bundle_id` + `child_question_id`),
 *    tuyệt đối KHÔNG ghi thêm kết quả tổng của câu cha.
 *  - Không bao giờ tin kết quả đúng/sai từ client; đọc từ grader backend.
 *  - `SHORT_ANSWER` chưa chấm (`PENDING_REVIEW`) -> `UNGRADED`, `is_correct = NULL`, `EXCLUDED_UNGRADED`.
 *  - Câu bỏ trống -> `SKIPPED`, `is_correct = NULL` (trừ khi Evidence Policy quy định kỳ thi tính sai).
 *  - Chấm lại / phúc khảo -> ghi nhận revision mới append-only, liên kết `root_interaction_id`,
 *    đánh dấu bản cũ `SUPERSEDED` và phát outbox job `REVISION_INVALIDATION`.
 */

import crypto from 'node:crypto';
import { nowIso } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { resolveLiScope, resolveTenantKey } from './scopeContext.mjs';
import { pinClassLiConfigSnapshot, resolveEffectiveLiConfig } from './configResolver.mjs';
import { drainStudentOutboxSafely, enqueueOutboxJob } from './outboxService.mjs';

export function isQuestionResponseEmpty(questionType, rawResp = {}, normResp = {}) {
  const t = String(questionType || '').toUpperCase();
  if (t === 'SINGLE_CHOICE' || t === 'TRUE_FALSE') {
    const sel = String(normResp?.selected_option_id ?? rawResp?.selected_option_id ?? rawResp?.option_id ?? '').trim();
    const hasBool = typeof rawResp?.boolean_answer === 'boolean' || typeof rawResp?.value === 'boolean';
    return !sel && !hasBool;
  }
  if (t === 'MULTIPLE_CHOICE') {
    const list = Array.isArray(normResp?.selected_option_ids)
      ? normResp.selected_option_ids
      : Array.isArray(rawResp?.selected_option_ids)
        ? rawResp.selected_option_ids
        : [];
    return list.filter((x) => String(x || '').trim() !== '').length === 0;
  }
  if (t === 'FILL_BLANK') {
    const blanks = Array.isArray(normResp?.blank_answers)
      ? normResp.blank_answers
      : Array.isArray(rawResp?.blank_answers)
        ? rawResp.blank_answers
        : null;
    if (blanks) return blanks.every((s) => String(s || '').trim() === '');
    return String(normResp?.text ?? rawResp?.text ?? rawResp?.text_answer ?? '').trim() === '';
  }
  if (t === 'ORDERING') {
    const items = Array.isArray(normResp?.ordered_items)
      ? normResp.ordered_items
      : Array.isArray(rawResp?.ordered_items)
        ? rawResp.ordered_items
        : [];
    const txt = String(normResp?.text ?? rawResp?.text ?? '').trim();
    return items.length === 0 && !txt;
  }
  if (t === 'MATCHING') {
    const pairs = Array.isArray(normResp?.pairs)
      ? normResp.pairs
      : Array.isArray(rawResp?.pairs)
        ? rawResp.pairs
        : [];
    return pairs.length === 0;
  }
  if (t === 'SHORT_ANSWER') {
    return String(normResp?.text ?? rawResp?.text ?? rawResp?.text_answer ?? '').trim() === '';
  }
  return false;
}

async function resolveItemMapping(db, scope, cfg, { bankQuestionId, childQuestionId = null, specSnapshot = null }) {
  const snapshotMatchesProfile =
    specSnapshot?.li_snapshot &&
    specSnapshot.li_snapshot.profile_version_id === cfg.profile_version.id;

  if (snapshotMatchesProfile) {
    const snap = specSnapshot.li_snapshot;
    if (childQuestionId && snap.children && snap.children[childQuestionId]) {
      const ch = snap.children[childQuestionId];
      return {
        mappingStatus: ch.primary_kc_id ? 'MAPPED' : 'UNMAPPED',
        primaryKcId: ch.primary_kc_id || null,
        primaryKcStableKey: ch.primary_kc_stable_key || null,
        relatedKcIds: Array.isArray(ch.related_kc_ids) ? ch.related_kc_ids : [],
        mappingVersion: ch.mapping_version || snap.mapping_version || 1,
        mappingSnapshot: ch,
        dimensions: { ...(snap.dimensions || {}), ...(ch.dimensions || {}) },
        questionVersion: snap.question_version || null,
        difficulty: ch.difficulty || snap.difficulty || null,
        bloomLevel: ch.bloom_level || snap.bloom_level || null,
      };
    }
    if (!childQuestionId && snap.primary_kc_id) {
      return {
        mappingStatus: 'MAPPED',
        primaryKcId: snap.primary_kc_id,
        primaryKcStableKey: snap.primary_kc_stable_key || null,
        relatedKcIds: Array.isArray(snap.related_kc_ids) ? snap.related_kc_ids : [],
        mappingVersion: snap.mapping_version || 1,
        mappingSnapshot: snap,
        dimensions: snap.dimensions || {},
        questionVersion: snap.question_version || null,
        difficulty: snap.difficulty || null,
        bloomLevel: snap.bloom_level || null,
      };
    }
  }

  let difficulty = specSnapshot?.difficulty || specSnapshot?.li_snapshot?.difficulty || null;
  let bloomLevel = specSnapshot?.bloom_level || specSnapshot?.li_snapshot?.bloom_level || null;
  let questionVersion = specSnapshot?.question_version || specSnapshot?.li_snapshot?.question_version || null;

  if (bankQuestionId) {
    const qbRow = await db
      .prepare('SELECT id, difficulty, bloom_level, current_version FROM question_bank_items WHERE id = ?')
      .get(bankQuestionId);
    if (qbRow) {
      difficulty = difficulty || qbRow.difficulty || null;
      bloomLevel = bloomLevel || qbRow.bloom_level || null;
      questionVersion = questionVersion || Number(qbRow.current_version || 1);
    }

    const parentMapRow = await db
      .prepare(
        `SELECT * FROM knowledge_mappings
         WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
           AND target_type = 'QUESTION' AND target_id = ? AND confirmation_status = 'CONFIRMED'`
      )
      .get(scope.deploymentKey, scope.tenantKey, cfg.context.course_id, cfg.profile_version.id, bankQuestionId);
    const parentDims = safeJson(parentMapRow?.dimensions_json, {});

    if (childQuestionId) {
      const childMapRow = await db
        .prepare(
          `SELECT * FROM knowledge_mappings
           WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
             AND target_type = 'QUESTION_CHILD' AND target_id = ? AND child_question_id = ? AND confirmation_status = 'CONFIRMED'`
        )
        .get(scope.deploymentKey, scope.tenantKey, cfg.context.course_id, cfg.profile_version.id, bankQuestionId, childQuestionId);
      if (childMapRow) {
        return {
          mappingStatus: 'MAPPED',
          primaryKcId: childMapRow.primary_kc_id,
          primaryKcStableKey: childMapRow.primary_kc_stable_key,
          relatedKcIds: safeJson(childMapRow.related_kc_ids_json, []),
          mappingVersion: Number(childMapRow.mapping_version || 1),
          mappingSnapshot: { map_id: childMapRow.id, confirmation_status: childMapRow.confirmation_status },
          dimensions: { ...parentDims, ...safeJson(childMapRow.dimensions_json, {}) },
          questionVersion,
          difficulty,
          bloomLevel,
        };
      }
      if (parentMapRow) {
        return {
          mappingStatus: 'MAPPED',
          primaryKcId: parentMapRow.primary_kc_id,
          primaryKcStableKey: parentMapRow.primary_kc_stable_key,
          relatedKcIds: safeJson(parentMapRow.related_kc_ids_json, []),
          mappingVersion: Number(parentMapRow.mapping_version || 1),
          mappingSnapshot: { map_id: parentMapRow.id, inherited_from_parent: true },
          dimensions: parentDims,
          questionVersion,
          difficulty,
          bloomLevel,
        };
      }
    } else if (parentMapRow) {
      return {
        mappingStatus: 'MAPPED',
        primaryKcId: parentMapRow.primary_kc_id,
        primaryKcStableKey: parentMapRow.primary_kc_stable_key,
        relatedKcIds: safeJson(parentMapRow.related_kc_ids_json, []),
        mappingVersion: Number(parentMapRow.mapping_version || 1),
        mappingSnapshot: { map_id: parentMapRow.id, confirmation_status: parentMapRow.confirmation_status },
        dimensions: parentDims,
        questionVersion,
        difficulty,
        bloomLevel,
      };
    }
  }

  return {
    mappingStatus: 'UNMAPPED',
    primaryKcId: null,
    primaryKcStableKey: null,
    relatedKcIds: [],
    mappingVersion: null,
    mappingSnapshot: {},
    dimensions: specSnapshot?.li_snapshot?.dimensions || {},
    questionVersion,
    difficulty,
    bloomLevel,
  };
}

function evaluateEvidencePolicy({
  sourceType,
  acceptedSources,
  evidencePolicy,
  mappingStatus,
  rawGradeStatus,
  rawIsCorrect,
  earnedPoints,
  maxPoints,
  isSkipped,
  answerRevealed,
  attemptNumber,
  hintCount = 0,
}) {
  if (rawGradeStatus === 'PENDING_REVIEW' || rawGradeStatus === 'PENDING_MANUAL') {
    return {
      responseStatus: isSkipped ? 'SKIPPED' : 'ANSWERED',
      gradingStatus: 'UNGRADED',
      policyEligibility: 'EXCLUDED_UNGRADED',
      isCorrect: null,
      earnedPoints: null,
    };
  }
  if (isSkipped) {
    const treatOmittedWrong = Boolean(evidencePolicy?.treat_exam_omitted_as_incorrect) && sourceType === 'EXAM';
    return {
      responseStatus: 'SKIPPED',
      gradingStatus: 'GRADED',
      policyEligibility: treatOmittedWrong ? (mappingStatus === 'UNMAPPED' ? 'EXCLUDED_UNMAPPED' : 'ELIGIBLE') : 'EXCLUDED_SKIPPED',
      isCorrect: treatOmittedWrong ? 0 : null,
      earnedPoints: treatOmittedWrong ? 0 : null,
    };
  }
  const isCorrectNum = rawIsCorrect ? 1 : 0;
  if (!acceptedSources.includes(sourceType)) {
    return { responseStatus: 'ANSWERED', gradingStatus: 'GRADED', policyEligibility: 'EXCLUDED_SOURCE', isCorrect: isCorrectNum, earnedPoints };
  }
  if (answerRevealed && evidencePolicy?.exclude_after_answer_revealed !== false) {
    return { responseStatus: 'ANSWERED', gradingStatus: 'GRADED', policyEligibility: 'EXCLUDED_REVEALED', isCorrect: isCorrectNum, earnedPoints };
  }
  if (Number(hintCount || 0) > 0 && evidencePolicy?.exclude_with_hint !== false) {
    return { responseStatus: 'ANSWERED', gradingStatus: 'GRADED', policyEligibility: 'EXCLUDED_HINT', isCorrect: isCorrectNum, earnedPoints };
  }
  if (Number(attemptNumber || 1) > 1 && evidencePolicy?.exclude_retries === true) {
    return { responseStatus: 'ANSWERED', gradingStatus: 'GRADED', policyEligibility: 'EXCLUDED_RETRY', isCorrect: isCorrectNum, earnedPoints };
  }
  if (mappingStatus === 'UNMAPPED') {
    return { responseStatus: 'ANSWERED', gradingStatus: 'GRADED', policyEligibility: 'EXCLUDED_UNMAPPED', isCorrect: isCorrectNum, earnedPoints };
  }
  return { responseStatus: 'ANSWERED', gradingStatus: 'GRADED', policyEligibility: 'ELIGIBLE', isCorrect: isCorrectNum, earnedPoints };
}

async function upsertOrAppendRevision(db, entry) {
  const now = nowIso();
  if (entry.mode === 'REGRADE') {
    const existing = entry.childQuestionId
      ? await db
          .prepare(
            `SELECT * FROM learning_interactions
             WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND source_type = ?
               AND attempt_id = ? AND question_id = ? AND child_question_id = ? AND is_effective_revision = 1`
          )
          .get(
            entry.scope.deploymentKey,
            entry.scope.tenantKey,
            entry.studentId,
            entry.sourceType,
            entry.attemptId,
            entry.questionId,
            entry.childQuestionId
          )
      : await db
          .prepare(
            `SELECT * FROM learning_interactions
             WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND source_type = ?
               AND attempt_id = ? AND question_id = ? AND child_question_id IS NULL AND is_effective_revision = 1`
          )
          .get(entry.scope.deploymentKey, entry.scope.tenantKey, entry.studentId, entry.sourceType, entry.attemptId, entry.questionId);

    if (existing) {
      const sameOutcome =
        existing.grading_status === entry.gradingStatus &&
        existing.policy_eligibility === entry.policyEligibility &&
        (existing.primary_kc_id || null) === (entry.mapping?.primaryKcId || null) &&
        (existing.is_correct === null ? null : Number(existing.is_correct)) === entry.isCorrect &&
        (existing.earned_points === null ? null : Number(existing.earned_points)) === entry.earnedPoints;
      if (sameOutcome) return { action: 'UNCHANGED', interaction_id: existing.id };

      const newId = `li_${crypto.randomBytes(6).toString('hex')}`;
      const nextRev = Number(existing.grading_revision || 1) + 1;
      const idemKey = `${entry.scope.deploymentKey}:${entry.scope.tenantKey}:${entry.sourceType}:${entry.attemptId}:${entry.itemKey}:rev${nextRev}`;

      await db
        .prepare(
          `UPDATE learning_interactions
           SET is_effective_revision = 0, grading_status = 'SUPERSEDED', superseded_by_interaction_id = ?
           WHERE id = ?`
        )
        .run(newId, existing.id);

      await insertInteractionRow(db, {
        ...entry,
        id: newId,
        idempotencyKey: idemKey,
        rootInteractionId: existing.root_interaction_id,
        supersedesInteractionId: existing.id,
        gradingRevision: nextRev,
        recordedAt: now,
      });

      await enqueueOutboxJob(db, {
        deploymentKey: entry.scope.deploymentKey,
        tenantKey: entry.scope.tenantKey,
        idempotencyKey: `job:${idemKey}`,
        jobType: 'REVISION_INVALIDATION',
        sequenceKey: `${entry.scope.deploymentKey}:${entry.scope.tenantKey}:${entry.studentId}:${entry.cfg.profile.id}`,
        studentId: entry.studentId,
        subjectClassId: entry.subjectClassId,
        profileId: entry.cfg.profile.id,
        profileVersionId: entry.cfg.profile_version.id,
        interactionId: newId,
        payload: {
          root_interaction_id: existing.root_interaction_id,
          previous_interaction_id: existing.id,
          new_interaction_id: newId,
          grading_revision: nextRev,
          reason: entry.revisionReason || 'REGRADE',
        },
      });
      return { action: 'REVISED', interaction_id: newId, grading_revision: nextRev };
    }
  }

  const idemKey = `${entry.scope.deploymentKey}:${entry.scope.tenantKey}:${entry.sourceType}:${entry.attemptId}:${entry.itemKey}:rev1`;
  const existingRev1 = await db.prepare('SELECT id FROM learning_interactions WHERE idempotency_key = ?').get(idemKey);
  if (existingRev1) return { action: 'DEDUPLICATED', interaction_id: existingRev1.id };

  const id = `li_${crypto.randomBytes(6).toString('hex')}`;
  await insertInteractionRow(db, {
    ...entry,
    id,
    idempotencyKey: idemKey,
    rootInteractionId: id,
    supersedesInteractionId: null,
    gradingRevision: 1,
    recordedAt: now,
  });

  await enqueueOutboxJob(db, {
    deploymentKey: entry.scope.deploymentKey,
    tenantKey: entry.scope.tenantKey,
    idempotencyKey: `job:${idemKey}`,
    jobType: 'INTERACTION_CAPTURED',
    sequenceKey: `${entry.scope.deploymentKey}:${entry.scope.tenantKey}:${entry.studentId}:${entry.cfg.profile.id}`,
    studentId: entry.studentId,
    subjectClassId: entry.subjectClassId,
    profileId: entry.cfg.profile.id,
    profileVersionId: entry.cfg.profile_version.id,
    interactionId: id,
    payload: { interaction_id: id, source_type: entry.sourceType, mapping_status: entry.mapping.mappingStatus },
  });
  return { action: 'INSERTED', interaction_id: id, grading_revision: 1 };
}

async function insertInteractionRow(db, row) {
  await db
    .prepare(
      `INSERT INTO learning_interactions (
         id, schema_version, deployment_key, tenant_key, idempotency_key,
         root_interaction_id, supersedes_interaction_id, superseded_by_interaction_id,
         grading_revision, is_effective_revision, revision_reason,
         student_id, department_id, cohort_id, curriculum_id, curriculum_version_id,
         course_id, course_version_id, subject_class_id, class_config_snapshot_id,
         profile_id, profile_version_id, taxonomy_id,
         source_type, assessment_id, attempt_id, attempt_number, question_id, bank_question_id,
         question_version, bundle_id, child_question_id, content_snapshot_id,
         mapping_status, primary_kc_id, primary_kc_stable_key, related_kc_ids_json, mapping_version, mapping_snapshot_json,
         dimensions_json, evidence_type, response_status, grading_status, policy_eligibility,
         is_correct, earned_points, max_points, rubric_results_json,
         difficulty, bloom_level, response_time_ms, answer_revealed, hint_count,
         sequence_index, sequence_source, data_origin, occurred_at, recorded_at
       ) VALUES (?, 1, ?, ?, ?, ?, ?, NULL, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (idempotency_key) DO NOTHING`
    )
    .run(
      row.id,
      row.scope.deploymentKey,
      row.scope.tenantKey,
      row.idempotencyKey,
      row.rootInteractionId,
      row.supersedesInteractionId,
      row.gradingRevision,
      row.revisionReason || '',
      row.studentId,
      row.departmentId || null,
      row.cfg.context.cohort_id || null,
      row.cfg.context.curriculum_id || null,
      row.curriculumVersionId || null,
      row.cfg.context.course_id,
      row.courseVersionId || null,
      row.subjectClassId || null,
      row.classConfigSnapshotId || null,
      row.cfg.profile.id,
      row.cfg.profile_version.id,
      row.cfg.taxonomy.id,
      row.sourceType,
      row.assessmentId,
      row.attemptId,
      Number(row.attemptNumber || 1),
      row.questionId,
      row.bankQuestionId || null,
      row.mapping.questionVersion,
      row.bundleId || null,
      row.childQuestionId || null,
      row.contentSnapshotId || null,
      row.mapping.mappingStatus,
      row.mapping.primaryKcId,
      row.mapping.primaryKcStableKey,
      JSON.stringify(row.mapping.relatedKcIds || []),
      row.mapping.mappingVersion,
      JSON.stringify(row.mapping.mappingSnapshot || {}),
      JSON.stringify(row.mapping.dimensions || {}),
      row.evidenceType || 'BINARY',
      row.responseStatus,
      row.gradingStatus,
      row.policyEligibility,
      row.isCorrect,
      row.earnedPoints,
      row.maxPoints,
      row.rubricResults ? JSON.stringify(row.rubricResults) : null,
      row.mapping.difficulty,
      row.mapping.bloomLevel,
      row.responseTimeMs ?? null,
      row.answerRevealed ? 1 : 0,
      row.hintCount ?? null,
      row.sequenceIndex ?? null,
      row.sequenceSource || 'REALTIME_SUBMIT',
      row.dataOrigin || 'LIVE',
      row.occurredAt,
      row.recordedAt
    );
}

async function prepareClassContext(db, user, cls) {
  const scope = await resolveLiScope(db, user);
  let cfg = await resolveEffectiveLiConfig(db, {
    deploymentKey: scope.deploymentKey,
    tenantKey: scope.tenantKey,
    courseId: cls.course_id,
    classId: cls.id,
  });
  if (!cfg.enabled || !cfg.profile || !cfg.profile_version || !cfg.taxonomy) {
    return { scope, cfg, enabled: false };
  }
  let snapshotId = cfg.class_snapshot?.id || null;
  if (!snapshotId && cls.id) {
    const pinned = await pinClassLiConfigSnapshot(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      classId: cls.id,
      actorId: user?.id || null,
      reason: 'AUTO_PIN_ON_INTERACTION',
    });
    snapshotId = pinned?.id || null;
    cfg = await resolveEffectiveLiConfig(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      courseId: cls.course_id,
      classId: cls.id,
    });
  }
  return { scope, cfg, snapshotId, enabled: Boolean(cfg.enabled) };
}

function checkPreviousAnswerRevealed(prevSubs = [], questionKey = null) {
  for (const s of prevSubs) {
    const fb = safeJson(s.feedback_json, {});
    if (fb.correct_answer) return true;
    if (questionKey && Array.isArray(fb.items)) {
      const hit = fb.items.find((it) => it.question_id === questionKey && it.correct_answer);
      if (hit) return true;
    }
  }
  return false;
}

async function emitQuestionOrGroupItem(db, ctx, item) {
  const {
    scope,
    cfg,
    snapshotId,
    cls,
    studentId,
    sourceType,
    assessmentId,
    attemptId,
    attemptNumber,
    spec,
    bankQuestionId,
    questionId,
    gradeResult,
    rawResponse,
    answerRevealed,
    contentSnapshotId,
    sequenceIndex,
    sequenceSource,
    responseTimeMs = null,
    occurredAt,
    mode,
    revisionReason,
  } = item;

  const evidencePolicy = cfg.profile_version.evidence_policy || {};
  const profileAccepted = Array.isArray(evidencePolicy.accepted_source_types) && evidencePolicy.accepted_source_types.length > 0
    ? evidencePolicy.accepted_source_types
    : ['LESSON_QUIZ', 'VIDEO_QUIZ', 'ASSIGNMENT', 'EXAM', 'DIAGNOSTIC', 'ADAPTIVE_PRACTICE'];
  const rawSources = Array.isArray(cfg.evidence_sources) && cfg.evidence_sources.length > 0
    ? cfg.evidence_sources
    : profileAccepted;
  const effSourceSet = new Set(rawSources);
  const hasExplicitPhase5Sources = rawSources.includes('DIAGNOSTIC') || rawSources.includes('ADAPTIVE_PRACTICE');
  if (!hasExplicitPhase5Sources) {
    if (cfg.enable_diagnostic !== false && profileAccepted.includes('DIAGNOSTIC')) {
      effSourceSet.add('DIAGNOSTIC');
    }
    if (cfg.enable_recommendations !== false && profileAccepted.includes('ADAPTIVE_PRACTICE')) {
      effSourceSet.add('ADAPTIVE_PRACTICE');
    }
  }
  if (!profileAccepted.includes(sourceType)) effSourceSet.delete(sourceType);
  if (sourceType === 'DIAGNOSTIC' && cfg.enable_diagnostic === false) effSourceSet.delete('DIAGNOSTIC');
  if (sourceType === 'ADAPTIVE_PRACTICE' && cfg.enable_recommendations === false) effSourceSet.delete('ADAPTIVE_PRACTICE');
  const acceptedSources = Array.from(effSourceSet);

  if (spec.question_type === 'QUESTION_GROUP' && Array.isArray(spec.child_questions) && spec.child_questions.length > 0) {
    const childResponses = rawResponse?.children && typeof rawResponse.children === 'object' ? rawResponse.children : {};
    const childGrades = gradeResult?.normalized_response?.child_grades || {};
    const results = [];
    for (let ci = 0; ci < spec.child_questions.length; ci += 1) {
      const cq = spec.child_questions[ci];
      const cg = childGrades[cq.id] || {
        is_correct: false,
        grading_status: 'GRADED',
        earned_points: 0,
        max_points: Number(cq.points || 1),
        normalized_response: {},
      };
      const cRawResp = childResponses[cq.id] || {};
      const isSkipped = isQuestionResponseEmpty(cq.question_type, cRawResp, cg.normalized_response);
      const mapping = await resolveItemMapping(db, scope, cfg, {
        bankQuestionId,
        childQuestionId: cq.id,
        specSnapshot: { ...spec, difficulty: cq.difficulty || spec.difficulty, bloom_level: cq.bloom_level || spec.bloom_level },
      });
      const policy = evaluateEvidencePolicy({
        sourceType,
        acceptedSources,
        evidencePolicy,
        mappingStatus: mapping.mappingStatus,
        rawGradeStatus: cg.grading_status,
        rawIsCorrect: cg.is_correct,
        earnedPoints: Number(cg.earned_points || 0),
        maxPoints: Number(cg.max_points ?? cq.points ?? 1),
        isSkipped,
        answerRevealed,
        attemptNumber,
      });
      const res = await upsertOrAppendRevision(db, {
        scope,
        cfg,
        mode,
        revisionReason,
        studentId,
        departmentId: cls.department_id,
        curriculumVersionId: cls.curriculum_version_id,
        courseVersionId: cls.course_version_id,
        subjectClassId: cls.id,
        classConfigSnapshotId: snapshotId,
        sourceType,
        assessmentId,
        attemptId,
        attemptNumber,
        questionId,
        bankQuestionId,
        bundleId: questionId,
        childQuestionId: cq.id,
        itemKey: `${questionId}:${cq.id}`,
        contentSnapshotId,
        mapping,
        evidenceType: 'BINARY',
        responseStatus: policy.responseStatus,
        gradingStatus: policy.gradingStatus,
        policyEligibility: policy.policyEligibility,
        isCorrect: policy.isCorrect,
        earnedPoints: policy.earnedPoints,
        maxPoints: Number(cg.max_points ?? cq.points ?? 1),
        answerRevealed,
        responseTimeMs:
          responseTimeMs !== null && Number.isFinite(Number(responseTimeMs))
            ? Math.max(0, Math.round(Number(responseTimeMs)))
            : null,
        sequenceIndex: sequenceIndex !== null ? sequenceIndex * 100 + (ci + 1) : null,
        sequenceSource,
        occurredAt,
      });
      results.push(res);
    }
    return results;
  }

  const isSkipped = isQuestionResponseEmpty(spec.question_type, rawResponse, gradeResult?.normalized_response);
  const mapping = await resolveItemMapping(db, scope, cfg, {
    bankQuestionId,
    childQuestionId: null,
    specSnapshot: spec,
  });
  const policy = evaluateEvidencePolicy({
    sourceType,
    acceptedSources,
    evidencePolicy,
    mappingStatus: mapping.mappingStatus,
    rawGradeStatus: gradeResult?.grading_status,
    rawIsCorrect: gradeResult?.is_correct,
    earnedPoints: Number(gradeResult?.earned_points || 0),
    maxPoints: Number(gradeResult?.max_points ?? spec.points ?? 1),
    isSkipped,
    answerRevealed,
    attemptNumber,
  });
  return [
    await upsertOrAppendRevision(db, {
      scope,
      cfg,
      mode,
      revisionReason,
      studentId,
      departmentId: cls.department_id,
      curriculumVersionId: cls.curriculum_version_id,
      courseVersionId: cls.course_version_id,
      subjectClassId: cls.id,
      classConfigSnapshotId: snapshotId,
      sourceType,
      assessmentId,
      attemptId,
      attemptNumber,
      questionId,
      bankQuestionId,
      bundleId: null,
      childQuestionId: null,
      itemKey: questionId,
      contentSnapshotId,
      mapping,
      evidenceType: 'BINARY',
      responseStatus: policy.responseStatus,
      gradingStatus: policy.gradingStatus,
      policyEligibility: policy.policyEligibility,
      isCorrect: policy.isCorrect,
      earnedPoints: policy.earnedPoints,
      maxPoints: Number(gradeResult?.max_points ?? spec.points ?? 1),
      answerRevealed,
      responseTimeMs:
        responseTimeMs !== null && Number.isFinite(Number(responseTimeMs))
          ? Math.max(0, Math.round(Number(responseTimeMs)))
          : null,
      sequenceIndex,
      sequenceSource,
      occurredAt,
    }),
  ];
}

export async function collectVideoMarkerInteraction(db, { user, cls, lesson, marker, grade, rawResponse, prevSubs, submissionId, verKey, attemptNumber, occurredAt }) {
  const ctx = await prepareClassContext(db, user, cls);
  if (!ctx.enabled || !marker?.question) return { skipped: true };
  const out = await emitQuestionOrGroupItem(db, ctx, {
    ...ctx,
    cls,
    studentId: user.id,
    sourceType: 'VIDEO_QUIZ',
    assessmentId: marker.id,
    attemptId: submissionId,
    attemptNumber,
    spec: marker.question,
    bankQuestionId: marker.question_id || marker.question.question_id || null,
    questionId: marker.question.id || marker.id,
    gradeResult: grade,
    rawResponse: rawResponse || {},
    answerRevealed: checkPreviousAnswerRevealed(prevSubs),
    contentSnapshotId: verKey,
    sequenceIndex: null,
    sequenceSource: 'REALTIME_SUBMIT',
    occurredAt: occurredAt || nowIso(),
    mode: 'INITIAL',
    revisionReason: '',
  });
  await drainStudentOutboxSafely(db, ctx.scope, { studentId: user.id, profileId: ctx.cfg?.profile?.id });
  return out;
}

export async function collectQuizBlockInteractions(db, { user, cls, lesson, block, questionResults, responsesMap, prevSubs, submissionId, verKey, attemptNumber, occurredAt }) {
  const ctx = await prepareClassContext(db, user, cls);
  if (!ctx.enabled) return { skipped: true };
  const results = [];
  for (let i = 0; i < questionResults.length; i += 1) {
    const { q, g } = questionResults[i];
    const res = await emitQuestionOrGroupItem(db, ctx, {
      ...ctx,
      cls,
      studentId: user.id,
      sourceType: 'LESSON_QUIZ',
      assessmentId: block.id,
      attemptId: submissionId,
      attemptNumber,
      spec: q,
      bankQuestionId: q.question_id || null,
      questionId: q.id,
      gradeResult: g,
      rawResponse: responsesMap[q.id] || {},
      answerRevealed: checkPreviousAnswerRevealed(prevSubs, q.id),
      contentSnapshotId: verKey,
      sequenceIndex: i + 1,
      sequenceSource: 'QUIZ_ITEM_ORDER',
      occurredAt: occurredAt || nowIso(),
      mode: 'INITIAL',
      revisionReason: '',
    });
    results.push(...res);
  }
  await drainStudentOutboxSafely(db, ctx.scope, { studentId: user.id, profileId: ctx.cfg?.profile?.id });
  return results;
}

async function resolveClassTenantUser(db, studentId, cls) {
  let tenantKey = null;
  if (cls?.id) {
    const snap = await db
      .prepare('SELECT tenant_key FROM class_li_config_snapshots WHERE subject_class_id = ? AND is_active = 1 LIMIT 1')
      .get(cls.id);
    if (snap?.tenant_key) tenantKey = snap.tenant_key;
  }
  return { id: studentId, tenant_key: tenantKey || resolveTenantKey(null) };
}

export async function collectExamAttemptInteractions(db, { cls, exam, attempt, qRows, itemGrades, answers, mode = 'INITIAL', revisionReason = '' }) {
  const studentUser = await resolveClassTenantUser(db, attempt.student_id, cls);
  const ctx = await prepareClassContext(db, studentUser, cls);
  if (!ctx.enabled) return { skipped: true };

  // Kiểm tra liệu đáp án bài thi có từng được công bố cho học viên từ lượt làm trước hay không
  const priorAtts = await db
    .prepare(
      `SELECT id, grading_status FROM class_exam_attempts
       WHERE exam_id = ? AND student_id = ? AND attempt_number < ? AND submitted_at IS NOT NULL`
    )
    .all(exam.id, attempt.student_id, Number(attempt.attempt_number || 1));
  const priorAnswerRevealed =
    Number(exam.max_attempts || 1) > 1 &&
    priorAtts.some((pa) => pa.grading_status !== 'IN_PROGRESS');

  const occurredAt = attempt.submitted_at || nowIso();
  const results = [];
  for (let i = 0; i < qRows.length; i += 1) {
    const qRow = qRows[i];
    const spec = safeJson(qRow.question_snapshot_json, {});
    const g = itemGrades[qRow.id];
    if (!g) continue;
    const rawResp = answers[qRow.id] ?? answers[spec.id] ?? {};
    const res = await emitQuestionOrGroupItem(db, ctx, {
      ...ctx,
      cls,
      studentId: attempt.student_id,
      sourceType: 'EXAM',
      assessmentId: exam.id,
      attemptId: attempt.id,
      attemptNumber: Number(attempt.attempt_number || 1),
      spec: { ...spec, points: Number(qRow.points ?? spec.points ?? 1) },
      bankQuestionId: qRow.bank_question_id || spec.question_id || null,
      questionId: qRow.id,
      gradeResult: g,
      rawResponse: rawResp,
      answerRevealed: priorAnswerRevealed,
      contentSnapshotId: attempt.content_version_key || null,
      sequenceIndex: i + 1,
      sequenceSource: 'EXAM_QUESTION_ORDER',
      occurredAt,
      mode,
      revisionReason,
    });
    results.push(...res);
  }
  await drainStudentOutboxSafely(db, ctx.scope, { studentId: attempt.student_id, profileId: ctx.cfg?.profile?.id });
  return results;
}

export async function collectAssignmentSubmissionInteractions(db, { cls, assignment, submission, qSpecs, itemGrades, rawAnswers, mode = 'INITIAL', revisionReason = '' }) {
  if (!Array.isArray(qSpecs) || qSpecs.length === 0) return { skipped: true };
  const studentUser = await resolveClassTenantUser(db, submission.student_id, cls);
  const ctx = await prepareClassContext(db, studentUser, cls);
  if (!ctx.enabled) return { skipped: true };

  const priorSubs = await db
    .prepare(
      `SELECT id, status FROM class_assignment_submissions
       WHERE class_assignment_id = ? AND student_id = ? AND attempt_number < ? AND status = 'GRADED'`
    )
    .all(assignment.id, submission.student_id, Number(submission.attempt_number || 1));
  const priorRevealed = priorSubs.length > 0;
  const occurredAt = submission.submitted_at || nowIso();

  const gradeByQId = new Map((itemGrades || []).map((g) => [g.question_id, g]));
  const results = [];
  for (let i = 0; i < qSpecs.length; i += 1) {
    const q = qSpecs[i];
    const g = gradeByQId.get(q.id);
    if (!g) continue;
    const normGrade = {
      is_correct: g.is_correct,
      grading_status: g.grading_status,
      earned_points: g.earned_points,
      max_points: g.max_points,
      normalized_response: g.student_response || g.normalized_response || {},
    };
    const rawResp = rawAnswers[q.id] ?? (q.bank_question_id ? rawAnswers[q.bank_question_id] : undefined) ?? {};
    const res = await emitQuestionOrGroupItem(db, ctx, {
      ...ctx,
      cls,
      studentId: submission.student_id,
      sourceType: 'ASSIGNMENT',
      assessmentId: assignment.id,
      attemptId: submission.id,
      attemptNumber: Number(submission.attempt_number || 1),
      spec: q.spec,
      bankQuestionId: q.bank_question_id || null,
      questionId: q.id,
      gradeResult: normGrade,
      rawResponse: rawResp,
      answerRevealed: priorRevealed,
      contentSnapshotId: submission.content_version_key || null,
      sequenceIndex: i + 1,
      sequenceSource: 'ASSIGNMENT_ITEM_ORDER',
      occurredAt,
      mode,
      revisionReason,
    });
    results.push(...res);
  }
  await drainStudentOutboxSafely(db, ctx.scope, { studentId: submission.student_id, profileId: ctx.cfg?.profile?.id });
  return results;
}

export async function collectPracticeSessionInteraction(
  db,
  { user, cls, session, item, spec, grade, rawResponse, priorAnswerRevealed = false, responseTimeMs = null, occurredAt = null }
) {
  const ctx = await prepareClassContext(db, user, cls);
  if (!ctx.enabled) return { skipped: true };

  const sourceType = session.session_kind === 'DIAGNOSTIC' ? 'DIAGNOSTIC' : 'ADAPTIVE_PRACTICE';
  const prevRow = item?.bank_question_id
    ? await db
        .prepare(
          `SELECT COUNT(DISTINCT attempt_id) AS cnt
           FROM learning_interactions
           WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND bank_question_id = ?
             AND is_effective_revision = 1`
        )
        .get(ctx.scope.deploymentKey, ctx.scope.tenantKey, user.id, item.bank_question_id)
    : null;
  const attemptNumber = Number(prevRow?.cnt || 0) + 1;

  const out = await emitQuestionOrGroupItem(db, ctx, {
    ...ctx,
    cls,
    studentId: user.id,
    sourceType,
    assessmentId: session.id,
    attemptId: session.id,
    attemptNumber,
    spec,
    bankQuestionId: item.bank_question_id || null,
    questionId: item.id,
    gradeResult: grade,
    rawResponse: rawResponse || {},
    answerRevealed: Boolean(priorAnswerRevealed),
    contentSnapshotId: session.profile_version_id || null,
    sequenceIndex: Number(item.item_order || 1),
    sequenceSource: 'REALTIME_SUBMIT',
    responseTimeMs,
    occurredAt: occurredAt || nowIso(),
    mode: 'INITIAL',
    revisionReason: '',
  });
  await drainStudentOutboxSafely(db, ctx.scope, { studentId: user.id, profileId: ctx.cfg?.profile?.id });
  return out;
}

export async function getCourseInteractionsSummary(db, scope, courseId) {
  const byStatus = await db
    .prepare(
      `SELECT grading_status, mapping_status, policy_eligibility, response_status, COUNT(*) AS cnt
       FROM learning_interactions
       WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND is_effective_revision = 1
       GROUP BY grading_status, mapping_status, policy_eligibility, response_status`
    )
    .all(scope.deploymentKey, scope.tenantKey, courseId);
  const revisionRows = await db
    .prepare(
      `SELECT COUNT(*) AS total_rows,
              SUM(CASE WHEN is_effective_revision = 1 THEN 1 ELSE 0 END) AS effective_rows,
              SUM(CASE WHEN grading_revision > 1 AND is_effective_revision = 1 THEN 1 ELSE 0 END) AS regraded_rows
       FROM learning_interactions
       WHERE deployment_key = ? AND tenant_key = ? AND course_id = ?`
    )
    .get(scope.deploymentKey, scope.tenantKey, courseId);
  return {
    course_id: courseId,
    total_rows: Number(revisionRows?.total_rows || 0),
    effective_rows: Number(revisionRows?.effective_rows || 0),
    regraded_rows: Number(revisionRows?.regraded_rows || 0),
    breakdown: byStatus.map((r) => ({ ...r, cnt: Number(r.cnt || 0) })),
  };
}
