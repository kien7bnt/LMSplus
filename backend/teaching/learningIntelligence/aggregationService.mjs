/**
 * Learning Intelligence — Multi-Axis Mastery Aggregation & Phase 4 Analytics Service (§22, Phase 4).
 *
 * Nguyên tắc bắt buộc:
 *  - Không bao giờ biến kiến thức chưa có minh chứng (`NO_EVIDENCE`, `metric_value === null`) thành `0` hay `0%`.
 *  - Phân biệt rõ 5 trạng thái dữ liệu (`NO_EVIDENCE`, `INSUFFICIENT_EVIDENCE`, `EVALUATED`, `PENDING`, `STALE`).
 *  - Phân biệt rõ 3 chỉ số đo lường: `OBSERVED_SCORE`, `MASTERY_PROBABILITY`, `PREDICTED_CORRECTNESS`.
 *  - Hỗ trợ đọc theo phạm vi lớp (`CLASS`) hoặc toàn hồ sơ (`PROFILE`) và bộ lọc thời gian (`from`, `to`)
 *    hoàn toàn read-only trong bộ nhớ — KHÔNG ghi đè bảng trạng thái đã lưu.
 *  - Không bao giờ để lộ dữ liệu đáp án, tham số nội bộ hay thuật ngữ ML ra cổng học viên.
 */

import { fail } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { resolveEffectiveLiConfig } from './configResolver.mjs';
import { evaluateMasteryBand, resolveBandCode, round4 } from './providers/baseProvider.mjs';
import { routeModelForConfig } from './modelRouter.mjs';
import { getModelVersionById } from './modelRegistryService.mjs';
import { getProvider } from './providerRegistry.mjs';
import {
  computeDimensionStatsFromInteractions,
  ensureStudentModelMaterialized,
  loadProfileMetadata,
} from './masteryEngine.mjs';

export function resolveCalibrationStatus(modelVersion) {
  if (!modelVersion) return 'UNCALIBRATED_PRIOR';
  if (modelVersion.provider_code === 'EVIDENCE' || modelVersion.output_metric_type === 'OBSERVED_SCORE') {
    return 'DIRECT_OBSERVATION';
  }
  return Boolean(modelVersion.is_calibrated) ? 'CALIBRATED' : 'UNCALIBRATED_PRIOR';
}

export function resolveKcDataStatus({
  eligibleCount = 0,
  minConfident = 3,
  computationStatus = 'UP_TO_DATE',
  hasPendingForKc = false,
  isStaleStudent = false,
} = {}) {
  const elig = Number(eligibleCount || 0);
  const threshold = Math.max(1, Number(minConfident || 3));
  if (isStaleStudent && elig > 0) return 'STALE';
  if (elig <= 0) {
    if (hasPendingForKc || (computationStatus === 'PENDING' && hasPendingForKc)) return 'PENDING';
    return 'NO_EVIDENCE';
  }
  if (elig < threshold) return 'INSUFFICIENT_EVIDENCE';
  return 'EVALUATED';
}

function normalizeDateBound(raw, isEnd = false) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return isEnd ? `${s}T23:59:59.999Z` : `${s}T00:00:00.000Z`;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    fail(422, 'INVALID_DATE_FILTER', 'Giá trị lọc thời gian không hợp lệ.');
  }
  return d.toISOString();
}

function getEffectiveModelPolicyThresholds(masteryPolicy = {}) {
  const minPrelim = Math.max(1, Number(masteryPolicy?.min_evidence_preliminary ?? 1));
  const minConfident = Math.max(
    minPrelim,
    Number(masteryPolicy?.min_evidence_confident ?? masteryPolicy?.min_evidence_count ?? 3)
  );
  return { minPrelim, minConfident };
}

function summarizeComputationForStudent({
  modelVersionId,
  providerCode,
  smsRow,
  jobsForStudent = [],
  classInteractions = null,
  profileInteractions = [],
}) {
  const isDktModel = providerCode === 'DKT' || providerCode === 'EXTERNAL';
  const relevantJobs = (jobsForStudent || []).filter((j) => {
    const seq = String(j.sequence_key || '');
    if (!seq.includes(':dkt:')) return true;
    return isDktModel && seq.endsWith(`:dkt:${modelVersionId}`);
  });

  const activeJobs = relevantJobs.filter((j) => ['PENDING', 'RETRY_WAIT', 'LEASED'].includes(j.status));
  const deadLetterJobs = relevantJobs.filter((j) => j.status === 'DEAD_LETTER');

  const sourceInteractions = classInteractions !== null ? classInteractions : profileInteractions;
  const ungradedByKc = new Map();
  const interactionKcSet = new Set();
  let ungradedCount = 0;
  let unmappedCount = 0;
  let gradedMappedEligibleCount = 0;
  let latestEligibleInteraction = null;

  for (const inter of sourceInteractions) {
    if (Number(inter.is_effective_revision) !== 1) continue;
    if (inter.primary_kc_stable_key) {
      interactionKcSet.add(inter.primary_kc_stable_key);
    }
    if (inter.mapping_status === 'UNMAPPED') {
      unmappedCount += 1;
    }
    if (inter.grading_status === 'UNGRADED') {
      ungradedCount += 1;
      if (inter.primary_kc_stable_key) {
        ungradedByKc.set(inter.primary_kc_stable_key, (ungradedByKc.get(inter.primary_kc_stable_key) || 0) + 1);
      }
    }
    if (
      inter.mapping_status === 'MAPPED' &&
      inter.policy_eligibility === 'ELIGIBLE' &&
      inter.grading_status === 'GRADED'
    ) {
      gradedMappedEligibleCount += 1;
      if (
        !latestEligibleInteraction ||
        String(inter.occurred_at || '') > String(latestEligibleInteraction.occurred_at || '') ||
        (String(inter.occurred_at || '') === String(latestEligibleInteraction.occurred_at || '') &&
          String(inter.id || '') > String(latestEligibleInteraction.id || ''))
      ) {
        latestEligibleInteraction = inter;
      }
    }
  }

  const pendingJobKcSet = new Set();
  let pendingHasGenericReplay = false;
  const interactionById = new Map(profileInteractions.map((r) => [r.id, r]));
  for (const job of activeJobs) {
    if (job.interaction_id && interactionById.has(job.interaction_id)) {
      const target = interactionById.get(job.interaction_id);
      if (target?.primary_kc_stable_key) pendingJobKcSet.add(target.primary_kc_stable_key);
      else pendingHasGenericReplay = true;
    } else {
      pendingHasGenericReplay = true;
    }
  }

  const needsReplay = Number(smsRow?.needs_replay || 0) === 1;
  const cursorLags =
    Boolean(smsRow) &&
    Boolean(latestEligibleInteraction) &&
    smsRow.last_occurred_at &&
    String(latestEligibleInteraction.occurred_at || '') > String(smsRow.last_occurred_at || '');

  let computationStatus = 'UP_TO_DATE';
  if (activeJobs.length > 0 || (ungradedCount > 0 && gradedMappedEligibleCount === 0)) {
    computationStatus = 'PENDING';
  } else if (needsReplay || deadLetterJobs.length > 0 || cursorLags) {
    computationStatus = 'STALE';
  } else if (ungradedCount > 0) {
    // Đang có bài tự luận chờ chấm làm một phần kiến thức ở trạng thái Chờ xử lý
    computationStatus = 'PENDING';
  }

  return {
    computation_status: computationStatus,
    pending_jobs_count: activeJobs.length,
    dead_letter_jobs_count: deadLetterJobs.length,
    ungraded_interactions_count: ungradedCount,
    unmapped_interactions_count: unmappedCount,
    needs_replay: needsReplay,
    ungraded_by_kc: ungradedByKc,
    pending_job_kc_set: pendingJobKcSet,
    pending_has_generic_replay: pendingHasGenericReplay,
    interaction_kc_set: interactionKcSet,
  };
}

export function aggregateKcRecords(records = [], aggregationPolicy = {}, masteryPolicy = {}, context = {}) {
  const totalKcs = records.length;
  const compStatus = context?.computationStatus || 'UP_TO_DATE';

  if (totalKcs === 0) {
    return {
      metric_type: null,
      metric_value: null,
      observed_score_ratio: null,
      prediction_status: 'NO_EVIDENCE',
      data_status: compStatus === 'PENDING' ? 'PENDING' : 'NO_EVIDENCE',
      mastery_level_code: 'INSUFFICIENT_DATA',
      preliminary_level_code: null,
      total_kcs: 0,
      assessed_kcs: 0,
      confident_kcs: 0,
      insufficient_kcs: 0,
      no_evidence_kcs: 0,
      coverage_pct: 0,
      eligible_evidence_count: 0,
      correct_evidence_count: 0,
    };
  }

  const metricTypes = new Set(records.map((r) => r.metric_type).filter(Boolean));
  if (metricTypes.size > 1 && !aggregationPolicy?.allow_cross_metric_merge) {
    fail(422, 'CROSS_METRIC_MERGE_FORBIDDEN', 'Không thể tổng hợp trực tiếp các chỉ số khác bản chất đo lường.');
  }
  const metricType = [...metricTypes][0] || 'MASTERY_PROBABILITY';

  const assessed = records.filter(
    (r) => r.metric_value !== null && r.metric_value !== undefined && Number(r.eligible_evidence_count || 0) > 0
  );
  const confident = assessed.filter((r) => r.prediction_status === 'CONFIDENT');
  const pendingKcsCount = records.filter((r) => r.data_status === 'PENDING').length;
  const staleKcsCount = records.filter((r) => r.data_status === 'STALE').length;
  const totalEvidence = records.reduce((s, r) => s + Number(r.eligible_evidence_count || 0), 0);
  const totalCorrect = records.reduce((s, r) => s + Number(r.correct_evidence_count || 0), 0);

  if (assessed.length === 0) {
    const emptyDataStatus =
      pendingKcsCount > 0 || compStatus === 'PENDING'
        ? 'PENDING'
        : compStatus === 'STALE'
          ? 'STALE'
          : 'NO_EVIDENCE';
    return {
      metric_type: metricType,
      metric_value: null,
      observed_score_ratio: null,
      prediction_status: 'NO_EVIDENCE',
      data_status: emptyDataStatus,
      mastery_level_code: 'INSUFFICIENT_DATA',
      preliminary_level_code: null,
      total_kcs: totalKcs,
      assessed_kcs: 0,
      confident_kcs: 0,
      insufficient_kcs: 0,
      no_evidence_kcs: totalKcs,
      coverage_pct: 0,
      eligible_evidence_count: 0,
      correct_evidence_count: 0,
    };
  }

  const rule = String(aggregationPolicy?.rule || 'KC_EQUAL_MEAN').toUpperCase();
  const pool =
    rule === 'CONFIDENT_ONLY_WEIGHTED_MEAN' && confident.length > 0 ? confident : assessed;

  let weightSum = 0;
  let weightedSum = 0;
  for (const r of pool) {
    const n = Math.max(1, Number(r.eligible_evidence_count || 1));
    let w = n;
    if (rule === 'LOG_EVIDENCE_WEIGHTED_MEAN') w = Math.log1p(n);
    else if (rule === 'KC_EQUAL_MEAN' || rule === 'EQUAL_KC_MEAN') w = 1;
    weightSum += w;
    weightedSum += w * Number(r.metric_value);
  }

  const val = weightSum > 0 ? round4(weightedSum / weightSum) : null;
  const levels =
    masteryPolicy?.levels_by_metric?.[metricType] ||
    (Array.isArray(masteryPolicy?.levels) && masteryPolicy.levels.length > 0 ? masteryPolicy.levels : undefined);
  const bandCode = val !== null ? resolveBandCode(val, levels) : null;
  const isConfident = confident.length > 0;
  const observedRatio = totalEvidence > 0 ? round4(totalCorrect / totalEvidence) : null;

  let aggDataStatus = isConfident ? 'EVALUATED' : 'INSUFFICIENT_EVIDENCE';
  if (compStatus === 'STALE' || staleKcsCount > 0) {
    aggDataStatus = 'STALE';
  }

  return {
    metric_type: metricType,
    metric_value: val,
    observed_score_ratio: observedRatio,
    prediction_status: isConfident ? 'CONFIDENT' : 'PRELIMINARY',
    data_status: aggDataStatus,
    mastery_level_code: isConfident ? bandCode : 'INSUFFICIENT_DATA',
    preliminary_level_code: bandCode,
    total_kcs: totalKcs,
    assessed_kcs: assessed.length,
    confident_kcs: confident.length,
    insufficient_kcs: Math.max(0, assessed.length - confident.length),
    no_evidence_kcs: Math.max(0, totalKcs - assessed.length),
    coverage_pct: Math.round((assessed.length / totalKcs) * 1000) / 10,
    eligible_evidence_count: totalEvidence,
    correct_evidence_count: totalCorrect,
  };
}

function formatDimensionsForItem(rawDims, dimensionsSchema = []) {
  const dimsObj = typeof rawDims === 'string' ? safeJson(rawDims, {}) : (rawDims || {});
  if (!dimsObj || typeof dimsObj !== 'object' || Array.isArray(dimsObj)) return [];
  const out = [];
  for (const [k, v] of Object.entries(dimsObj)) {
    if (!k || v === null || v === undefined || v === '') continue;
    const valStr = String(v);
    const schema = (dimensionsSchema || []).find((d) => d.key === k);
    const opt = (schema?.values || schema?.options || []).find((o) => String(o.code ?? o.value) === valStr);
    out.push({
      key: k,
      label: schema?.label || k,
      value_code: valStr,
      value_label: opt?.label || valStr,
    });
  }
  return out;
}

function buildProgressTimelineInMemory({
  interactions = [],
  meta,
  scopedKeys,
  aggPolicy,
  masteryPolicy,
  modelVersion,
  studentId,
  scope,
}) {
  const graded = interactions.filter(
    (inter) =>
      Number(inter.is_effective_revision) === 1 &&
      inter.mapping_status === 'MAPPED' &&
      inter.policy_eligibility === 'ELIGIBLE' &&
      inter.grading_status === 'GRADED' &&
      inter.primary_kc_stable_key &&
      scopedKeys.includes(inter.primary_kc_stable_key)
  );
  if (graded.length === 0) return [];

  // Timeline dùng provider in-process (EVIDENCE nếu model hiện tại đo OBSERVED_SCORE, ngược lại BKT)
  // để tránh N HTTP calls khi dựng chuỗi ngày trên máy chủ LMS+.
  const timelineProviderCode = modelVersion?.provider_code === 'EVIDENCE' ? 'EVIDENCE' : 'BKT';
  const timelineProvider = getProvider(timelineProviderCode);
  const timelineModel =
    timelineProviderCode === modelVersion?.provider_code
      ? modelVersion
      : {
          id: `timeline_${timelineProviderCode.toLowerCase()}`,
          provider_code: timelineProviderCode,
          output_metric_type: timelineProvider.output_metric_type,
          is_calibrated: false,
          parameters: {},
          supported_kc_stable_keys: [],
        };

  const buckets = new Map();
  for (const inter of graded) {
    const rawTs = String(inter.occurred_at || inter.recorded_at || '');
    const day = /^\d{4}-\d{2}-\d{2}/.test(rawTs) ? rawTs.slice(0, 10) : new Date(rawTs || Date.now()).toISOString().slice(0, 10);
    if (!buckets.has(day)) buckets.set(day, []);
    buckets.get(day).push(inter);
  }

  const orderedDays = [...buckets.keys()].sort();
  let runningState = timelineProvider.initStudentState({ modelVersion: timelineModel, studentId, scope });
  let cumulativeInteractions = 0;
  let cumulativeCorrect = 0;
  const profileGroups = Array.isArray(aggPolicy?.groups) ? aggPolicy.groups : [];
  const points = [];

  for (const day of orderedDays) {
    const dayItems = buckets.get(day) || [];
    const upd = timelineProvider.updateStateFromInteractions({
      currentState: runningState,
      interactions: dayItems,
      modelVersion: timelineModel,
      profileVersion: meta.profileVersion,
      kcGroupByStableKey: meta.kcGroupByStableKey,
      studentId,
      scope,
    });
    runningState = upd.state;

    let dailyCorrect = 0;
    for (const item of dayItems) {
      if (Number(item.is_correct) === 1) dailyCorrect += 1;
    }
    cumulativeInteractions += dayItems.length;
    cumulativeCorrect += dailyCorrect;

    const preds = timelineProvider.predict({
      state: runningState,
      profileVersion: meta.profileVersion,
      modelVersion: timelineModel,
      targetKcStableKeys: scopedKeys,
      kcGroupByStableKey: meta.kcGroupByStableKey,
    });
    const records = scopedKeys.map((k) => preds[k]).filter(Boolean);
    const agg = aggregateKcRecords(records, aggPolicy, masteryPolicy);

    const byProfileGroup = {};
    for (const pg of profileGroups) {
      const prefixes = Array.isArray(pg.stable_key_prefixes) ? pg.stable_key_prefixes : [];
      const matched = records.filter((r) => prefixes.some((pf) => r.kc_stable_key.startsWith(pf)));
      const pgAgg = aggregateKcRecords(matched, aggPolicy, masteryPolicy);
      byProfileGroup[pg.code] = {
        code: pg.code,
        label: pg.label,
        metric_type: pgAgg.metric_type,
        metric_value: pgAgg.metric_value,
        assessed_kcs: pgAgg.assessed_kcs,
        total_kcs: pgAgg.total_kcs,
      };
    }

    points.push({
      date: day,
      daily_interactions: dayItems.length,
      daily_correct: dailyCorrect,
      daily_observed_ratio: dayItems.length > 0 ? round4(dailyCorrect / dayItems.length) : null,
      cumulative_interactions: cumulativeInteractions,
      cumulative_correct: cumulativeCorrect,
      cumulative_observed_ratio: cumulativeInteractions > 0 ? round4(cumulativeCorrect / cumulativeInteractions) : null,
      overall_metric_type: agg.metric_type,
      overall_metric_value: agg.metric_value,
      assessed_kcs: agg.assessed_kcs,
      confident_kcs: agg.confident_kcs,
      by_profile_group: byProfileGroup,
    });
  }

  return points;
}

async function loadEvidenceDrillDown(
  db,
  scope,
  {
    studentId,
    profileId,
    classId = null,
    evidenceScope = 'PROFILE',
    fromIso = null,
    toIso = null,
    kcFilter = null,
    dimensionValue = null,
    meta,
    limit = 100,
  }
) {
  let sql = `SELECT id, subject_class_id, source_type, assessment_id, attempt_id, attempt_number,
                    question_id, child_question_id, bundle_id, primary_kc_id, primary_kc_stable_key,
                    dimensions_json, evidence_type, response_status, grading_status, mapping_status,
                    policy_eligibility, is_correct, earned_points, max_points, answer_revealed,
                    hint_count, grading_revision, supersedes_interaction_id, data_origin,
                    occurred_at, recorded_at
             FROM learning_interactions
             WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ?
               AND is_effective_revision = 1`;
  const params = [scope.deploymentKey, scope.tenantKey, studentId, profileId];

  if (evidenceScope === 'CLASS' && classId) {
    sql += ' AND subject_class_id = ?';
    params.push(classId);
  }
  if (fromIso) {
    sql += ' AND occurred_at >= ?';
    params.push(fromIso);
  }
  if (toIso) {
    sql += ' AND occurred_at <= ?';
    params.push(toIso);
  }
  if (kcFilter) {
    sql += ' AND primary_kc_stable_key = ?';
    params.push(kcFilter);
  }
  sql += ' ORDER BY occurred_at DESC, recorded_at DESC, id DESC LIMIT ?';
  params.push(Math.min(200, Math.max(10, Number(limit) || 100)));

  let rows = await db.prepare(sql).all(...params);
  if (dimensionValue) {
    const dimTarget = String(dimensionValue).trim();
    rows = rows.filter((r) => {
      const dims = safeJson(r.dimensions_json, {});
      return Object.values(dims).some((v) => String(v) === dimTarget);
    });
  }

  const examIds = [...new Set(rows.filter((r) => r.source_type === 'EXAM' && r.assessment_id).map((r) => r.assessment_id))];
  const assignIds = [...new Set(rows.filter((r) => r.source_type === 'ASSIGNMENT' && r.assessment_id).map((r) => r.assessment_id))];
  const blockIds = [...new Set(rows.filter((r) => r.source_type === 'LESSON_QUIZ' && r.assessment_id).map((r) => r.assessment_id))];

  const titleByExamId = new Map();
  if (examIds.length > 0) {
    const ph = examIds.map(() => '?').join(', ');
    const exRows = await db.prepare(`SELECT id, title FROM class_exams WHERE id IN (${ph})`).all(...examIds);
    for (const r of exRows) titleByExamId.set(r.id, r.title);
  }

  const titleByAssignId = new Map();
  if (assignIds.length > 0) {
    const ph = assignIds.map(() => '?').join(', ');
    const asRows = await db.prepare(`SELECT id, title FROM class_assignments WHERE id IN (${ph})`).all(...assignIds);
    for (const r of asRows) titleByAssignId.set(r.id, r.title);
  }

  const titleByBlockId = new Map();
  if (blockIds.length > 0) {
    const ph = blockIds.map(() => '?').join(', ');
    const blkRows = await db
      .prepare(
        `SELECT lb.id, lb.content_json, l.title AS lesson_title
         FROM lesson_blocks lb
         LEFT JOIN lessons l ON l.id = lb.lesson_id
         WHERE lb.id IN (${ph})`
      )
      .all(...blockIds);
    for (const r of blkRows) {
      const c = safeJson(r.content_json, {});
      titleByBlockId.set(r.id, c?.title || r.lesson_title || 'Bài kiểm tra nhanh trong bài học');
    }
  }

  const dimensionsSchema = meta?.profileVersion?.dimensions_schema || [];
  return rows.map((r) => {
    const kcRow = r.primary_kc_stable_key ? meta.kcByStableKey.get(r.primary_kc_stable_key) : null;
    const dims = formatDimensionsForItem(r.dimensions_json, dimensionsSchema);
    let assessmentTitle = null;
    if (r.source_type === 'EXAM') assessmentTitle = titleByExamId.get(r.assessment_id) || 'Bài kiểm tra định kỳ';
    else if (r.source_type === 'ASSIGNMENT') assessmentTitle = titleByAssignId.get(r.assessment_id) || 'Bài tập được giao';
    else if (r.source_type === 'LESSON_QUIZ') assessmentTitle = titleByBlockId.get(r.assessment_id) || 'Câu hỏi trong bài học';
    else if (r.source_type === 'VIDEO_QUIZ') assessmentTitle = 'Câu hỏi tương tác trong video';
    else assessmentTitle = 'Hoạt động luyện tập';

    return {
      interaction_id: r.id,
      subject_class_id: r.subject_class_id,
      occurred_at: r.occurred_at,
      recorded_at: r.recorded_at,
      source_type: r.source_type,
      assessment_id: r.assessment_id,
      assessment_title: assessmentTitle,
      attempt_id: r.attempt_id,
      attempt_number: Number(r.attempt_number || 1),
      question_id: r.question_id,
      child_question_id: r.child_question_id || null,
      bundle_id: r.bundle_id || null,
      kc_stable_key: r.primary_kc_stable_key || null,
      kc_code: kcRow?.code || null,
      kc_name: kcRow ? kcRow.display_name || kcRow.name : null,
      dimensions: dims,
      evidence_type: r.evidence_type,
      response_status: r.response_status,
      grading_status: r.grading_status,
      mapping_status: r.mapping_status,
      policy_eligibility: r.policy_eligibility,
      is_correct: r.is_correct === null || r.is_correct === undefined ? null : Number(r.is_correct),
      earned_points: r.earned_points === null || r.earned_points === undefined ? null : Number(r.earned_points),
      max_points: r.max_points === null || r.max_points === undefined ? null : Number(r.max_points),
      answer_revealed: Boolean(Number(r.answer_revealed || 0) === 1),
      hint_count: Number(r.hint_count || 0),
      grading_revision: Number(r.grading_revision || 1),
      supersedes_interaction_id: r.supersedes_interaction_id || null,
      data_origin: r.data_origin || 'LIVE_SUBMISSION',
    };
  });
}

async function computeProjectedStudentMastery({
  provider,
  modelVersion,
  meta,
  scope,
  studentId,
  filteredInteractions,
  scopedKeys,
}) {
  const rebuilt = await provider.rebuildStateFromHistory({
    interactions: filteredInteractions,
    modelVersion,
    profileVersion: meta.profileVersion,
    kcGroupByStableKey: meta.kcGroupByStableKey,
    studentId,
    scope,
  });
  const preds = await provider.predict({
    state: rebuilt.state,
    profileVersion: meta.profileVersion,
    modelVersion,
    targetKcStableKeys: scopedKeys,
    kcGroupByStableKey: meta.kcGroupByStableKey,
  });
  const dimStats = computeDimensionStatsFromInteractions(filteredInteractions);
  const lastInter = filteredInteractions.length > 0 ? filteredInteractions[filteredInteractions.length - 1] : null;
  return {
    predictions: preds || {},
    dimStats: dimStats || {},
    lastOccurredAt: lastInter?.occurred_at || null,
  };
}

function buildStudentMetricsPayload({
  studentId,
  classId,
  courseId,
  effectiveConfig,
  meta,
  modelVersion,
  routingInfo,
  scopedKeys,
  persistedKcRowsMap,
  projectedPredictions = null,
  projectedDimStats = null,
  smsRow,
  compSummary,
  classScopedMap,
  evidenceScope,
  fromIso,
  toIso,
  lastUpdatedAt,
  timeline = undefined,
  evidenceItems = undefined,
}) {
  const aggPolicy = meta.profileVersion.aggregation_policy || {};
  const masteryPolicy = meta.profileVersion.mastery_policy || {};
  const { minConfident } = getEffectiveModelPolicyThresholds(masteryPolicy);
  const calibrationStatus = resolveCalibrationStatus(modelVersion);
  const isStaleStudent = compSummary.computation_status === 'STALE';

  const knowledgeItems = scopedKeys
    .map((kcKey) => {
      const kcRow = meta.kcByStableKey.get(kcKey);
      if (!kcRow) return null;

      const proj = projectedPredictions ? projectedPredictions[kcKey] : null;
      const saved = projectedPredictions ? null : persistedKcRowsMap.get(kcKey);

      const eligCount = Number((proj ? proj.eligible_evidence_count : saved?.eligible_evidence_count) || 0);
      const corrCount = Number((proj ? proj.correct_evidence_count : saved?.correct_evidence_count) || 0);
      const totalCount = Number((proj ? proj.total_interactions_count : saved?.total_interactions_count) || 0);
      const metricValRaw = proj ? proj.metric_value : saved?.metric_value;
      const metricValue =
        eligCount > 0 && metricValRaw !== undefined && metricValRaw !== null ? Number(metricValRaw) : null;
      const predStatus = proj?.prediction_status || saved?.prediction_status || 'NO_EVIDENCE';
      const ungradedForKc = compSummary.ungraded_by_kc.get(kcKey) || 0;
      const hasPendingJobForKc =
        compSummary.pending_job_kc_set.has(kcKey) ||
        (compSummary.pending_has_generic_replay && compSummary.interaction_kc_set.has(kcKey));

      const dataStatus = resolveKcDataStatus({
        eligibleCount: eligCount,
        minConfident,
        computationStatus: compSummary.computation_status,
        hasPendingForKc: ungradedForKc > 0 || hasPendingJobForKc,
        isStaleStudent,
      });

      const obsRaw = proj ? proj.observed_score_ratio : saved?.observed_score_ratio;
      const observedScoreRatio =
        eligCount > 0 && obsRaw !== undefined && obsRaw !== null
          ? Number(obsRaw)
          : eligCount > 0
            ? round4(corrCount / eligCount)
            : null;

      const groupKey = meta.kcGroupByStableKey.get(kcKey) || null;
      const groupRow = groupKey ? meta.kcByStableKey.get(groupKey) : null;

      return {
        kc_id: kcRow.id,
        kc_stable_key: kcKey,
        kc_code: kcRow.code,
        kc_name: kcRow.display_name || kcRow.name,
        group_stable_key: groupKey,
        group_name: groupRow ? groupRow.display_name || groupRow.name : null,
        metric_type: proj?.metric_type || saved?.metric_type || modelVersion.output_metric_type,
        metric_value: metricValue,
        observed_score_ratio: observedScoreRatio,
        prediction_status: predStatus,
        data_status: dataStatus,
        computation_status: compSummary.computation_status,
        mastery_level_code: proj?.mastery_level_code || saved?.mastery_level_code || 'INSUFFICIENT_DATA',
        preliminary_level_code: proj?.preliminary_level_code || saved?.preliminary_level_code || null,
        eligible_evidence_count: eligCount,
        correct_evidence_count: corrCount,
        total_interactions_count: totalCount,
        ungraded_count: ungradedForKc,
        min_evidence_confident: minConfident,
        model_version_id: modelVersion.id,
        is_calibrated: Boolean(modelVersion.is_calibrated),
        calibration_status: calibrationStatus,
        secondary_diagnostics: proj
          ? proj.secondary_diagnostics || { is_calibrated: Boolean(modelVersion.is_calibrated) }
          : saved
            ? safeJson(saved.secondary_diagnostics_json, {})
            : { is_calibrated: Boolean(modelVersion.is_calibrated) },
        updated_at: saved?.updated_at || smsRow?.updated_at || lastUpdatedAt || null,
        last_occurred_at: proj?.last_occurred_at || saved?.last_occurred_at || null,
        class_scoped_evidence: classScopedMap.get(kcKey) || null,
      };
    })
    .filter(Boolean);

  const overall = aggregateKcRecords(knowledgeItems, aggPolicy, masteryPolicy, {
    computationStatus: compSummary.computation_status,
  });

  const byTaxGroupMap = new Map();
  for (const item of knowledgeItems) {
    const gk = item.group_stable_key || '__UNGROUPED__';
    if (!byTaxGroupMap.has(gk)) {
      byTaxGroupMap.set(gk, { code: gk, label: item.group_name || 'Chung', items: [] });
    }
    byTaxGroupMap.get(gk).items.push(item);
  }
  const byTaxonomyGroup = [...byTaxGroupMap.values()].map((g) => ({
    code: g.code,
    label: g.label,
    ...aggregateKcRecords(g.items, aggPolicy, masteryPolicy, {
      computationStatus: compSummary.computation_status,
    }),
  }));

  const profileGroups = Array.isArray(aggPolicy.groups) ? aggPolicy.groups : [];
  const byProfileGroup = profileGroups.map((pg) => {
    const prefixes = Array.isArray(pg.stable_key_prefixes) ? pg.stable_key_prefixes : [];
    const matched = knowledgeItems.filter((item) => prefixes.some((pf) => item.kc_stable_key.startsWith(pf)));
    return {
      code: pg.code,
      label: pg.label,
      ...aggregateKcRecords(matched, aggPolicy, masteryPolicy, {
        computationStatus: compSummary.computation_status,
      }),
    };
  });

  const dimStats = projectedDimStats || (smsRow ? safeJson(smsRow.dimension_stats_json, {}) : {});
  const byDimension = {};
  for (const dim of meta.profileVersion.dimensions_schema || []) {
    const values = dim.values || dim.options || [];
    const bucketStats = dimStats[dim.key] || {};
    byDimension[dim.key] = {
      key: dim.key,
      label: dim.label,
      items: values.map((opt) => {
        const code = opt.code ?? opt.value ?? opt.label;
        const raw = bucketStats[code] || {
          total_count: 0,
          eligible_count: 0,
          correct_count: 0,
          earned_points_sum: 0,
          max_points_sum: 0,
          kc_stable_keys: [],
        };
        const eligDim = Number(raw.eligible_count || 0);
        const obsVal =
          eligDim > 0 && Number(raw.max_points_sum || 0) > 0
            ? round4(Number(raw.earned_points_sum || 0) / Number(raw.max_points_sum))
            : null;
        const obsBand = evaluateMasteryBand(obsVal, eligDim, masteryPolicy, 'OBSERVED_SCORE');
        const obsDataStatus = resolveKcDataStatus({
          eligibleCount: eligDim,
          minConfident,
          computationStatus: compSummary.computation_status,
          hasPendingForKc:
            (Number(raw.total_count || 0) > 0 && eligDim === 0) ||
            (compSummary.pending_jobs_count > 0 && compSummary.pending_has_generic_replay),
          isStaleStudent,
        });
        const touchedKcs = knowledgeItems.filter((it) => (raw.kc_stable_keys || []).includes(it.kc_stable_key));
        const kcAgg =
          touchedKcs.length > 0
            ? aggregateKcRecords(touchedKcs, aggPolicy, masteryPolicy, {
                computationStatus: compSummary.computation_status,
              })
            : null;
        return {
          code,
          label: opt.label,
          group: opt.group || null,
          observed_score: {
            metric_type: 'OBSERVED_SCORE',
            metric_value: obsBand.metric_value,
            prediction_status: obsBand.prediction_status,
            data_status: obsDataStatus,
            mastery_level_code: obsBand.mastery_level_code,
            preliminary_level_code: obsBand.preliminary_level_code,
            eligible_evidence_count: eligDim,
            correct_evidence_count: Number(raw.correct_count || 0),
            earned_points_sum: round4(Number(raw.earned_points_sum || 0)),
            max_points_sum: round4(Number(raw.max_points_sum || 0)),
          },
          kc_mastery: kcAgg,
        };
      }),
    };
  }

  return {
    enabled: true,
    student_id: studentId,
    evidence_scope: evidenceScope,
    filters: { from: fromIso, to: toIso },
    computation_status: compSummary.computation_status,
    computation_details: {
      pending_jobs_count: compSummary.pending_jobs_count,
      dead_letter_jobs_count: compSummary.dead_letter_jobs_count,
      ungraded_interactions_count: compSummary.ungraded_interactions_count,
      unmapped_interactions_count: compSummary.unmapped_interactions_count,
      needs_replay: compSummary.needs_replay,
    },
    data_status: overall.data_status,
    scope: {
      deployment_key: effectiveConfig._scope_deployment_key || null,
      tenant_key: effectiveConfig._scope_tenant_key || null,
      profile_id: meta.profile.id,
      profile_code: meta.profile.code,
      profile_name: meta.profile.name,
      profile_version_id: meta.profileVersion.id,
      profile_version_label: meta.profileVersion.version_label,
      taxonomy_id: meta.profileVersion.taxonomy_id,
      class_id: classId,
      course_id: courseId,
    },
    model: {
      id: modelVersion.id,
      provider_code: modelVersion.provider_code,
      model_code: modelVersion.model_code,
      version_label: modelVersion.version_label,
      name: modelVersion.name,
      metric_type: modelVersion.output_metric_type,
      is_calibrated: Boolean(modelVersion.is_calibrated),
      calibration_status: calibrationStatus,
      calibration_note: modelVersion.parameters?.calibration_note || null,
      approval_status: modelVersion.approval_status,
      license_scope: modelVersion.license_scope,
      min_evidence_confident: minConfident,
    },
    router: routingInfo,
    display_config: meta.profileVersion.display_config,
    overall,
    by_taxonomy_group: byTaxonomyGroup,
    by_profile_group: byProfileGroup,
    by_dimension: byDimension,
    knowledge_items: knowledgeItems,
    ...(timeline !== undefined ? { progress_timeline: timeline } : {}),
    ...(evidenceItems !== undefined ? { evidence_items: evidenceItems } : {}),
    updated_at: smsRow?.updated_at || lastUpdatedAt || null,
    last_replayed_at: smsRow?.last_replayed_at || null,
  };
}

export function sanitizeMasteryViewForStudent(view) {
  if (!view || !view.enabled) return view;
  const cleanKnowledgeItems = (view.knowledge_items || []).map((item) => {
    const {
      secondary_diagnostics: _omitDiag,
      class_scoped_evidence: _omitClsSc,
      ...rest
    } = item;
    return {
      ...rest,
      remaining_evidence_needed: Math.max(
        0,
        Number(item.min_evidence_confident || 3) - Number(item.eligible_evidence_count || 0)
      ),
    };
  });

  const masteredItems = cleanKnowledgeItems.filter(
    (it) => it.data_status === 'EVALUATED' && ['PROFICIENT', 'ADVANCED'].includes(it.mastery_level_code)
  );
  const needsImprovementItems = cleanKnowledgeItems.filter(
    (it) =>
      it.data_status === 'EVALUATED' && ['NOT_MASTERED', 'DEVELOPING', 'BASIC'].includes(it.mastery_level_code)
  );
  const insufficientDataItems = cleanKnowledgeItems.filter((it) =>
    ['NO_EVIDENCE', 'INSUFFICIENT_EVIDENCE', 'PENDING', 'STALE'].includes(it.data_status)
  );

  return {
    enabled: true,
    student_view_enabled: true,
    student_id: view.student_id,
    evidence_scope: view.evidence_scope || 'PROFILE',
    filters: view.filters || { from: null, to: null },
    computation_status: view.computation_status || 'UP_TO_DATE',
    computation_details: {
      ungraded_interactions_count: view.computation_details?.ungraded_interactions_count || 0,
    },
    data_status: view.data_status || view.overall?.data_status || 'NO_EVIDENCE',
    scope: {
      profile_id: view.scope?.profile_id,
      profile_code: view.scope?.profile_code,
      profile_name: view.scope?.profile_name,
      profile_version_id: view.scope?.profile_version_id,
      profile_version_label: view.scope?.profile_version_label,
      class_id: view.scope?.class_id || null,
      course_id: view.scope?.course_id || null,
    },
    // Giữ tối thiểu các trường cần thiết cho khả năng tương thích API hiện hành; ẩn routing/artifact/parameters nội bộ
    model: view.model
      ? {
          id: view.model.id,
          version_label: view.model.version_label,
          provider_code: view.model.provider_code,
          metric_type: view.model.metric_type,
          is_calibrated: view.model.is_calibrated,
          calibration_status: view.model.calibration_status,
          min_evidence_confident: view.model.min_evidence_confident,
        }
      : null,
    display_config: view.display_config || {},
    overall: view.overall,
    by_taxonomy_group: view.by_taxonomy_group || [],
    by_profile_group: view.by_profile_group || [],
    by_dimension: view.by_dimension || {},
    knowledge_items: cleanKnowledgeItems,
    mastered_items: masteredItems,
    needs_improvement_items: needsImprovementItems,
    insufficient_data_items: insufficientDataItems,
    ...(view.progress_timeline !== undefined ? { progress_timeline: view.progress_timeline } : {}),
    updated_at: view.updated_at || null,
  };
}

export async function getStudentMasteryView(
  db,
  scope,
  {
    studentId,
    classId = null,
    courseId = null,
    curriculumId = null,
    profileId = null,
    providerCode = null,
    modelVersionId = null,
    evidenceScope = null,
    from = null,
    to = null,
    includeTimeline = false,
    includeEvidence = false,
    kcFilter = null,
    dimensionValue = null,
  }
) {
  const normalizedScope =
    evidenceScope && String(evidenceScope).toUpperCase() === 'CLASS' && classId ? 'CLASS' : 'PROFILE';
  const fromIso = normalizeDateBound(from, false);
  const toIso = normalizeDateBound(to, true);
  if (fromIso && toIso && fromIso > toIso) {
    fail(422, 'INVALID_DATE_RANGE', 'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.');
  }

  let effectiveConfig = null;
  if (classId || courseId) {
    effectiveConfig = await resolveEffectiveLiConfig(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      curriculumId,
      courseId,
      classId,
    });
    if (!effectiveConfig.enabled || !effectiveConfig.profile || !effectiveConfig.profile_version) {
      return {
        enabled: false,
        disabled_reason: effectiveConfig.disabled_reason || 'LEARNING_INTELLIGENCE_DISABLED',
        effective_config: effectiveConfig,
      };
    }
  } else if (profileId) {
    const meta = await loadProfileMetadata(db, scope, profileId, null);
    if (!meta) fail(404, 'PROFILE_NOT_FOUND', 'Không tìm thấy Hồ sơ đánh giá.');
    effectiveConfig = {
      enabled: true,
      profile: meta.profile,
      profile_version: meta.profileVersion,
      taxonomy: meta.taxonomy,
      enabled_kc_stable_keys: meta.assessableKeys,
    };
  } else {
    fail(422, 'CONTEXT_REQUIRED', 'Cần xác định lớp học, môn học hoặc hồ sơ đánh giá.');
  }

  effectiveConfig._scope_deployment_key = scope.deploymentKey;
  effectiveConfig._scope_tenant_key = scope.tenantKey;

  const routeRes = await routeModelForConfig(db, scope, effectiveConfig, {
    preferredProviderCode: providerCode,
    targetModelVersionId: modelVersionId,
  });
  if (!routeRes?.selected?.model_version) {
    fail(404, 'NO_COMPATIBLE_MODEL', 'Không tìm thấy mô hình dự đoán tương thích đang hoạt động.');
  }

  let { selected, fallback_used, fallback_reason, requested_provider_code, routing_trace } = routeRes;
  let modelVersion = selected.model_version;
  const meta = await loadProfileMetadata(db, scope, effectiveConfig.profile.id, effectiveConfig.profile_version.id);
  const useReadOnlyProjection = normalizedScope === 'CLASS' || Boolean(fromIso) || Boolean(toIso);

  if (!useReadOnlyProjection) {
    try {
      await ensureStudentModelMaterialized(db, scope, {
        studentId,
        profileId: effectiveConfig.profile.id,
        profileVersionId: effectiveConfig.profile_version.id,
        modelVersionId: modelVersion.id,
      });
    } catch (err) {
      if (['DKT', 'EXTERNAL'].includes(modelVersion.provider_code)) {
        const fallbackRoute = await routeModelForConfig(db, scope, effectiveConfig, { preferredProviderCode: 'BKT' });
        if (!fallbackRoute?.selected?.model_version) throw err;
        selected = fallbackRoute.selected;
        modelVersion = selected.model_version;
        fallback_used = true;
        fallback_reason = err?.code || 'AI_SERVICE_UNREACHABLE';
        routing_trace = [
          ...(routing_trace || []),
          {
            model_id: routeRes.selected.model_version.id,
            provider_code: routeRes.selected.provider_code,
            accepted: false,
            reason: err?.code || 'AI_SERVICE_UNREACHABLE',
          },
          ...(fallbackRoute.routing_trace || []),
        ];
        await ensureStudentModelMaterialized(db, scope, {
          studentId,
          profileId: effectiveConfig.profile.id,
          profileVersionId: effectiveConfig.profile_version.id,
          modelVersionId: modelVersion.id,
        });
      } else {
        throw err;
      }
    }
  }

  const smsRow = await db
    .prepare(
      `SELECT * FROM student_model_states
       WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND model_version_id = ?`
    )
    .get(scope.deploymentKey, scope.tenantKey, studentId, effectiveConfig.profile.id, modelVersion.id);

  const kcStateRows = useReadOnlyProjection
    ? []
    : await db
        .prepare(
          `SELECT * FROM student_mastery_states
           WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND model_version_id = ?`
        )
        .all(scope.deploymentKey, scope.tenantKey, studentId, effectiveConfig.profile.id, modelVersion.id);
  const persistedKcRowsMap = new Map(kcStateRows.map((r) => [r.kc_stable_key, r]));

  const profileInteractions = await db
    .prepare(
      `SELECT * FROM learning_interactions
       WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND is_effective_revision = 1
       ORDER BY occurred_at ASC, COALESCE(sequence_index, 0) ASC, recorded_at ASC, id ASC`
    )
    .all(scope.deploymentKey, scope.tenantKey, studentId, effectiveConfig.profile.id);

  const jobsForStudent = await db
    .prepare(
      `SELECT id, sequence_key, interaction_id, status
       FROM mastery_processing_jobs
       WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ?
         AND status IN ('PENDING', 'RETRY_WAIT', 'LEASED', 'DEAD_LETTER')`
    )
    .all(scope.deploymentKey, scope.tenantKey, studentId, effectiveConfig.profile.id);

  const filteredInteractions = profileInteractions.filter((inter) => {
    if (normalizedScope === 'CLASS' && classId && inter.subject_class_id !== classId) return false;
    if (fromIso && String(inter.occurred_at || '') < fromIso) return false;
    if (toIso && String(inter.occurred_at || '') > toIso) return false;
    return true;
  });

  const scopedKeys =
    Array.isArray(effectiveConfig.enabled_kc_stable_keys) && effectiveConfig.enabled_kc_stable_keys.length > 0
      ? effectiveConfig.enabled_kc_stable_keys
      : meta.assessableKeys;

  let projectedPredictions = null;
  let projectedDimStats = null;
  let lastUpdatedAt = smsRow?.updated_at || null;
  if (useReadOnlyProjection) {
    let activeProvider = getProvider(modelVersion.provider_code);
    try {
      const proj = await computeProjectedStudentMastery({
        provider: activeProvider,
        modelVersion,
        meta,
        scope,
        studentId,
        filteredInteractions,
        scopedKeys,
      });
      projectedPredictions = proj.predictions;
      projectedDimStats = proj.dimStats;
      lastUpdatedAt = proj.lastOccurredAt || lastUpdatedAt;
    } catch (err) {
      if (['DKT', 'EXTERNAL'].includes(modelVersion.provider_code)) {
        const fallbackRoute = await routeModelForConfig(db, scope, effectiveConfig, { preferredProviderCode: 'BKT' });
        if (!fallbackRoute?.selected?.model_version) throw err;
        selected = fallbackRoute.selected;
        modelVersion = selected.model_version;
        fallback_used = true;
        fallback_reason = err?.code || 'AI_SERVICE_UNREACHABLE';
        routing_trace = [
          ...(routing_trace || []),
          {
            model_id: routeRes.selected.model_version.id,
            provider_code: routeRes.selected.provider_code,
            accepted: false,
            reason: err?.code || 'AI_SERVICE_UNREACHABLE',
          },
          ...(fallbackRoute.routing_trace || []),
        ];
        activeProvider = getProvider(modelVersion.provider_code);
        const proj = await computeProjectedStudentMastery({
          provider: activeProvider,
          modelVersion,
          meta,
          scope,
          studentId,
          filteredInteractions,
          scopedKeys,
        });
        projectedPredictions = proj.predictions;
        projectedDimStats = proj.dimStats;
        lastUpdatedAt = proj.lastOccurredAt || lastUpdatedAt;
      } else {
        throw err;
      }
    }
  }

  const classScopedMap = new Map();
  if (classId) {
    for (const inter of profileInteractions) {
      if (inter.subject_class_id !== classId || inter.mapping_status !== 'MAPPED' || !inter.primary_kc_stable_key) continue;
      if (fromIso && String(inter.occurred_at || '') < fromIso) continue;
      if (toIso && String(inter.occurred_at || '') > toIso) continue;
      const cur = classScopedMap.get(inter.primary_kc_stable_key) || {
        total_interactions_count: 0,
        eligible_evidence_count: 0,
        correct_evidence_count: 0,
      };
      cur.total_interactions_count += 1;
      if (inter.policy_eligibility === 'ELIGIBLE' && inter.grading_status === 'GRADED') {
        cur.eligible_evidence_count += 1;
        if (Number(inter.is_correct) === 1) cur.correct_evidence_count += 1;
      }
      classScopedMap.set(inter.primary_kc_stable_key, cur);
    }
  }

  const compSummary = summarizeComputationForStudent({
    modelVersionId: modelVersion.id,
    providerCode: modelVersion.provider_code,
    smsRow,
    jobsForStudent,
    classInteractions: useReadOnlyProjection ? filteredInteractions : null,
    profileInteractions,
  });

  const timeline = includeTimeline
    ? buildProgressTimelineInMemory({
        interactions: filteredInteractions,
        meta,
        scopedKeys,
        aggPolicy: meta.profileVersion.aggregation_policy || {},
        masteryPolicy: meta.profileVersion.mastery_policy || {},
        modelVersion,
        studentId,
        scope,
      })
    : undefined;

  const evidenceItems = includeEvidence
    ? await loadEvidenceDrillDown(db, scope, {
        studentId,
        profileId: effectiveConfig.profile.id,
        classId,
        evidenceScope: normalizedScope,
        fromIso,
        toIso,
        kcFilter,
        dimensionValue,
        meta,
      })
    : undefined;

  return buildStudentMetricsPayload({
    studentId,
    classId,
    courseId,
    effectiveConfig,
    meta,
    modelVersion,
    routingInfo: {
      requested_provider_code,
      selected_provider_code: modelVersion.provider_code,
      fallback_used,
      fallback_reason,
      routing_trace,
    },
    scopedKeys,
    persistedKcRowsMap,
    projectedPredictions,
    projectedDimStats,
    smsRow,
    compSummary,
    classScopedMap,
    evidenceScope: normalizedScope,
    fromIso,
    toIso,
    lastUpdatedAt,
    timeline,
    evidenceItems,
  });
}

export async function getClassMasteryOverview(
  db,
  scope,
  { classId, providerCode = null, modelVersionId = null, evidenceScope = null, from = null, to = null }
) {
  const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
  if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');

  const normalizedScope = evidenceScope && String(evidenceScope).toUpperCase() === 'CLASS' ? 'CLASS' : 'PROFILE';
  const fromIso = normalizeDateBound(from, false);
  const toIso = normalizeDateBound(to, true);
  if (fromIso && toIso && fromIso > toIso) {
    fail(422, 'INVALID_DATE_RANGE', 'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.');
  }

  const effectiveConfig = await resolveEffectiveLiConfig(db, {
    deploymentKey: scope.deploymentKey,
    tenantKey: scope.tenantKey,
    courseId: cls.course_id,
    classId: cls.id,
  });
  if (!effectiveConfig.enabled || !effectiveConfig.profile || !effectiveConfig.profile_version) {
    return {
      enabled: false,
      disabled_reason: effectiveConfig.disabled_reason || 'LEARNING_INTELLIGENCE_DISABLED',
      class_id: cls.id,
    };
  }
  effectiveConfig._scope_deployment_key = scope.deploymentKey;
  effectiveConfig._scope_tenant_key = scope.tenantKey;

  const routeRes = await routeModelForConfig(db, scope, effectiveConfig, {
    preferredProviderCode: providerCode,
    targetModelVersionId: modelVersionId,
  });
  if (!routeRes?.selected?.model_version) {
    fail(404, 'NO_COMPATIBLE_MODEL', 'Không tìm thấy mô hình dự đoán tương thích đang hoạt động.');
  }

  let { selected, fallback_used, fallback_reason, requested_provider_code, routing_trace } = routeRes;
  let modelVersion = selected.model_version;
  const meta = await loadProfileMetadata(db, scope, effectiveConfig.profile.id, effectiveConfig.profile_version.id);
  const scopedKeys =
    Array.isArray(effectiveConfig.enabled_kc_stable_keys) && effectiveConfig.enabled_kc_stable_keys.length > 0
      ? effectiveConfig.enabled_kc_stable_keys
      : meta.assessableKeys;
  const useReadOnlyProjection = normalizedScope === 'CLASS' || Boolean(fromIso) || Boolean(toIso);

  const enrollments = await db
    .prepare(
      `SELECT ce.student_id, u.code AS student_code, u.full_name, u.email
       FROM class_enrollments ce
       JOIN users u ON u.id = ce.student_id
       WHERE ce.subject_class_id = ? AND ce.status IN ('ACTIVE', 'COMPLETED')
       ORDER BY u.full_name ASC`
    )
    .all(cls.id);

  const studentIds = enrollments.map((e) => e.student_id);

  // Batch-load dữ liệu tương tác & processing jobs cho cả lớp (tránh N+1 query)
  const allInteractionsByStudent = new Map();
  const allJobsByStudent = new Map();
  if (studentIds.length > 0) {
    const ph = studentIds.map(() => '?').join(', ');
    const interRows = await db
      .prepare(
        `SELECT * FROM learning_interactions
         WHERE deployment_key = ? AND tenant_key = ? AND profile_id = ?
           AND student_id IN (${ph}) AND is_effective_revision = 1
         ORDER BY occurred_at ASC, COALESCE(sequence_index, 0) ASC, recorded_at ASC, id ASC`
      )
      .all(scope.deploymentKey, scope.tenantKey, effectiveConfig.profile.id, ...studentIds);
    for (const r of interRows) {
      if (!allInteractionsByStudent.has(r.student_id)) allInteractionsByStudent.set(r.student_id, []);
      allInteractionsByStudent.get(r.student_id).push(r);
    }

    const jobRows = await db
      .prepare(
        `SELECT id, student_id, sequence_key, interaction_id, status
         FROM mastery_processing_jobs
         WHERE deployment_key = ? AND tenant_key = ? AND profile_id = ?
           AND student_id IN (${ph}) AND status IN ('PENDING', 'RETRY_WAIT', 'LEASED', 'DEAD_LETTER')`
      )
      .all(scope.deploymentKey, scope.tenantKey, effectiveConfig.profile.id, ...studentIds);
    for (const j of jobRows) {
      if (!allJobsByStudent.has(j.student_id)) allJobsByStudent.set(j.student_id, []);
      allJobsByStudent.get(j.student_id).push(j);
    }
  }

  // Bảo đảm toàn lớp dùng CÙNG 1 model (nếu DKT lỗi với bất kỳ HV nào -> fallback TOÀN BỘ LỚP về BKT)
  const projectedByStudent = new Map();
  const runClassModelPass = async () => {
    if (!useReadOnlyProjection) {
      for (const en of enrollments) {
        await ensureStudentModelMaterialized(db, scope, {
          studentId: en.student_id,
          profileId: effectiveConfig.profile.id,
          profileVersionId: effectiveConfig.profile_version.id,
          modelVersionId: modelVersion.id,
        });
      }
      return;
    }
    const provider = getProvider(modelVersion.provider_code);
    for (const en of enrollments) {
      const profileRows = allInteractionsByStudent.get(en.student_id) || [];
      const filteredRows = profileRows.filter((inter) => {
        if (normalizedScope === 'CLASS' && inter.subject_class_id !== cls.id) return false;
        if (fromIso && String(inter.occurred_at || '') < fromIso) return false;
        if (toIso && String(inter.occurred_at || '') > toIso) return false;
        return true;
      });
      const proj = await computeProjectedStudentMastery({
        provider,
        modelVersion,
        meta,
        scope,
        studentId: en.student_id,
        filteredInteractions: filteredRows,
        scopedKeys,
      });
      projectedByStudent.set(en.student_id, proj);
    }
  };

  try {
    await runClassModelPass();
  } catch (err) {
    if (['DKT', 'EXTERNAL'].includes(modelVersion.provider_code)) {
      const fallbackRoute = await routeModelForConfig(db, scope, effectiveConfig, { preferredProviderCode: 'BKT' });
      if (!fallbackRoute?.selected?.model_version) throw err;
      selected = fallbackRoute.selected;
      modelVersion = selected.model_version;
      fallback_used = true;
      fallback_reason = err?.code || 'AI_SERVICE_UNREACHABLE';
      routing_trace = [
        ...(routing_trace || []),
        {
          model_id: routeRes.selected.model_version.id,
          provider_code: routeRes.selected.provider_code,
          accepted: false,
          reason: err?.code || 'AI_SERVICE_UNREACHABLE',
        },
        ...(fallbackRoute.routing_trace || []),
      ];
      projectedByStudent.clear();
      await runClassModelPass();
    } else {
      throw err;
    }
  }

  // Batch load persisted model states & kc states cho model thống nhất của lớp
  const smsByStudent = new Map();
  const persistedKcByStudent = new Map();
  if (studentIds.length > 0) {
    const ph = studentIds.map(() => '?').join(', ');
    const smsRows = await db
      .prepare(
        `SELECT * FROM student_model_states
         WHERE deployment_key = ? AND tenant_key = ? AND profile_id = ? AND model_version_id = ?
           AND student_id IN (${ph})`
      )
      .all(scope.deploymentKey, scope.tenantKey, effectiveConfig.profile.id, modelVersion.id, ...studentIds);
    for (const s of smsRows) smsByStudent.set(s.student_id, s);

    if (!useReadOnlyProjection) {
      const kcRows = await db
        .prepare(
          `SELECT * FROM student_mastery_states
           WHERE deployment_key = ? AND tenant_key = ? AND profile_id = ? AND model_version_id = ?
             AND student_id IN (${ph})`
        )
        .all(scope.deploymentKey, scope.tenantKey, effectiveConfig.profile.id, modelVersion.id, ...studentIds);
      for (const kr of kcRows) {
        if (!persistedKcByStudent.has(kr.student_id)) persistedKcByStudent.set(kr.student_id, new Map());
        persistedKcByStudent.get(kr.student_id).set(kr.kc_stable_key, kr);
      }
    }
  }

  const routingInfo = {
    requested_provider_code,
    selected_provider_code: modelVersion.provider_code,
    fallback_used,
    fallback_reason,
    routing_trace,
  };

  const aggPolicy = meta.profileVersion.aggregation_policy || {};
  const masteryPolicy = meta.profileVersion.mastery_policy || {};
  const { minConfident } = getEffectiveModelPolicyThresholds(masteryPolicy);
  const calibrationStatus = resolveCalibrationStatus(modelVersion);

  const studentViews = [];
  for (const en of enrollments) {
    const profileInteractions = allInteractionsByStudent.get(en.student_id) || [];
    const filteredInteractions = profileInteractions.filter((inter) => {
      if (normalizedScope === 'CLASS' && inter.subject_class_id !== cls.id) return false;
      if (fromIso && String(inter.occurred_at || '') < fromIso) return false;
      if (toIso && String(inter.occurred_at || '') > toIso) return false;
      return true;
    });

    const classScopedMap = new Map();
    for (const inter of profileInteractions) {
      if (inter.subject_class_id !== cls.id || inter.mapping_status !== 'MAPPED' || !inter.primary_kc_stable_key) continue;
      if (fromIso && String(inter.occurred_at || '') < fromIso) continue;
      if (toIso && String(inter.occurred_at || '') > toIso) continue;
      const cur = classScopedMap.get(inter.primary_kc_stable_key) || {
        total_interactions_count: 0,
        eligible_evidence_count: 0,
        correct_evidence_count: 0,
      };
      cur.total_interactions_count += 1;
      if (inter.policy_eligibility === 'ELIGIBLE' && inter.grading_status === 'GRADED') {
        cur.eligible_evidence_count += 1;
        if (Number(inter.is_correct) === 1) cur.correct_evidence_count += 1;
      }
      classScopedMap.set(inter.primary_kc_stable_key, cur);
    }

    const smsRow = smsByStudent.get(en.student_id) || null;
    const proj = projectedByStudent.get(en.student_id) || null;
    const compSummary = summarizeComputationForStudent({
      modelVersionId: modelVersion.id,
      providerCode: modelVersion.provider_code,
      smsRow,
      jobsForStudent: allJobsByStudent.get(en.student_id) || [],
      classInteractions: useReadOnlyProjection ? filteredInteractions : null,
      profileInteractions,
    });

    const view = buildStudentMetricsPayload({
      studentId: en.student_id,
      classId: cls.id,
      courseId: cls.course_id,
      effectiveConfig,
      meta,
      modelVersion,
      routingInfo,
      scopedKeys,
      persistedKcRowsMap: persistedKcByStudent.get(en.student_id) || new Map(),
      projectedPredictions: proj?.predictions || null,
      projectedDimStats: proj?.dimStats || null,
      smsRow,
      compSummary,
      classScopedMap,
      evidenceScope: normalizedScope,
      fromIso,
      toIso,
      lastUpdatedAt: proj?.lastOccurredAt || smsRow?.updated_at || null,
    });

    const weakKcs = view.knowledge_items.filter(
      (it) =>
        it.eligible_evidence_count > 0 &&
        (['NOT_MASTERED', 'DEVELOPING'].includes(it.mastery_level_code) ||
          ['NOT_MASTERED', 'DEVELOPING'].includes(it.preliminary_level_code))
    );
    const masteredKcs = view.knowledge_items.filter(
      (it) => it.data_status === 'EVALUATED' && ['PROFICIENT', 'ADVANCED'].includes(it.mastery_level_code)
    );

    studentViews.push({
      student_id: en.student_id,
      student_code: en.student_code,
      full_name: en.full_name,
      overall: view.overall,
      data_status: view.data_status,
      computation_status: view.computation_status,
      computation_details: view.computation_details,
      updated_at: view.updated_at,
      by_profile_group: view.by_profile_group,
      by_taxonomy_group: view.by_taxonomy_group,
      by_dimension: view.by_dimension,
      weak_kcs: weakKcs,
      weak_kc_count: weakKcs.length,
      mastered_kc_count: masteredKcs.length,
      knowledge_items: view.knowledge_items.map(
        ({ secondary_diagnostics: _omit, class_scoped_evidence: _omitCls, ...cell }) => cell
      ),
    });
  }

  // Tổng hợp từng KC trên toàn lớp
  const kcSummaryMap = new Map();
  for (const kcKey of scopedKeys) {
    const kcRow = meta.kcByStableKey.get(kcKey);
    if (!kcRow) continue;
    const groupKey = meta.kcGroupByStableKey.get(kcKey) || null;
    const groupRow = groupKey ? meta.kcByStableKey.get(groupKey) : null;
    kcSummaryMap.set(kcKey, {
      kc_id: kcRow.id,
      kc_stable_key: kcKey,
      kc_code: kcRow.code,
      kc_name: kcRow.display_name || kcRow.name,
      group_stable_key: groupKey,
      group_name: groupRow ? groupRow.display_name || groupRow.name : null,
      metric_type: modelVersion.output_metric_type,
      total_students: enrollments.length,
      assessed_students: 0,
      evaluated_students: 0,
      insufficient_students: 0,
      no_evidence_students: 0,
      mastered_students: 0,
      weak_students: 0,
      sum_metric_value: 0,
      eligible_evidence_count: 0,
      correct_evidence_count: 0,
      level_counts: {
        INSUFFICIENT_DATA: 0,
        NOT_MASTERED: 0,
        DEVELOPING: 0,
        BASIC: 0,
        PROFICIENT: 0,
        ADVANCED: 0,
      },
    });
  }

  for (const sv of studentViews) {
    for (const item of sv.knowledge_items || []) {
      const acc = kcSummaryMap.get(item.kc_stable_key);
      if (!acc) continue;
      acc.level_counts[item.mastery_level_code] = (acc.level_counts[item.mastery_level_code] || 0) + 1;
      acc.eligible_evidence_count += Number(item.eligible_evidence_count || 0);
      acc.correct_evidence_count += Number(item.correct_evidence_count || 0);

      if (item.metric_value !== null && item.eligible_evidence_count > 0) {
        acc.assessed_students += 1;
        acc.sum_metric_value += Number(item.metric_value);
        if (item.data_status === 'EVALUATED' || item.prediction_status === 'CONFIDENT') {
          acc.evaluated_students += 1;
          if (['PROFICIENT', 'ADVANCED'].includes(item.mastery_level_code)) acc.mastered_students += 1;
          if (['NOT_MASTERED', 'DEVELOPING'].includes(item.mastery_level_code)) acc.weak_students += 1;
        } else {
          acc.insufficient_students += 1;
          if (['NOT_MASTERED', 'DEVELOPING'].includes(item.preliminary_level_code)) acc.weak_students += 1;
        }
      } else {
        acc.no_evidence_students += 1;
      }
    }
  }

  const kcSummaries = [...kcSummaryMap.values()].map((k) => ({
    ...k,
    mean_metric_value: k.assessed_students > 0 ? round4(k.sum_metric_value / k.assessed_students) : null,
    observed_score_ratio:
      k.eligible_evidence_count > 0 ? round4(k.correct_evidence_count / k.eligible_evidence_count) : null,
    mastered_rate_pct:
      k.assessed_students > 0 ? Math.round((k.mastered_students / k.assessed_students) * 1000) / 10 : null,
    weak_rate_pct:
      k.assessed_students > 0 ? Math.round((k.weak_students / k.assessed_students) * 1000) / 10 : null,
    data_status:
      k.evaluated_students > 0 ? 'EVALUATED' : k.assessed_students > 0 ? 'INSUFFICIENT_EVIDENCE' : 'NO_EVIDENCE',
  }));

  // Tổng hợp theo Nhóm danh mục & Nhóm Hồ sơ trên toàn lớp
  const classTaxMap = new Map();
  for (const ks of kcSummaries) {
    const gk = ks.group_stable_key || '__UNGROUPED__';
    if (!classTaxMap.has(gk)) classTaxMap.set(gk, { code: gk, label: ks.group_name || 'Chung', items: [] });
    classTaxMap.get(gk).items.push({
      kc_stable_key: ks.kc_stable_key,
      metric_type: ks.metric_type,
      metric_value: ks.mean_metric_value,
      prediction_status: ks.evaluated_students > 0 ? 'CONFIDENT' : ks.assessed_students > 0 ? 'PRELIMINARY' : 'NO_EVIDENCE',
      data_status: ks.data_status,
      eligible_evidence_count: ks.eligible_evidence_count,
      correct_evidence_count: ks.correct_evidence_count,
    });
  }
  const classByTaxonomyGroup = [...classTaxMap.values()].map((g) => ({
    code: g.code,
    label: g.label,
    ...aggregateKcRecords(g.items, aggPolicy, masteryPolicy),
  }));

  const profileGroups = Array.isArray(aggPolicy.groups) ? aggPolicy.groups : [];
  const flatKcSummariesAsRecords = kcSummaries.map((ks) => ({
    kc_stable_key: ks.kc_stable_key,
    metric_type: ks.metric_type,
    metric_value: ks.mean_metric_value,
    prediction_status: ks.evaluated_students > 0 ? 'CONFIDENT' : ks.assessed_students > 0 ? 'PRELIMINARY' : 'NO_EVIDENCE',
    data_status: ks.data_status,
    eligible_evidence_count: ks.eligible_evidence_count,
    correct_evidence_count: ks.correct_evidence_count,
  }));
  const classByProfileGroup = profileGroups.map((pg) => {
    const prefixes = Array.isArray(pg.stable_key_prefixes) ? pg.stable_key_prefixes : [];
    const matched = flatKcSummariesAsRecords.filter((it) => prefixes.some((pf) => it.kc_stable_key.startsWith(pf)));
    return {
      code: pg.code,
      label: pg.label,
      ...aggregateKcRecords(matched, aggPolicy, masteryPolicy),
    };
  });

  // Tổng hợp theo chiều phân loại (ví dụ TOEIC Part 1–7) tách riêng OBSERVED_SCORE vs KC_MASTERY
  const classByDimension = {};
  for (const dim of meta.profileVersion.dimensions_schema || []) {
    const values = dim.values || dim.options || [];
    classByDimension[dim.key] = {
      key: dim.key,
      label: dim.label,
      items: values.map((opt) => {
        const code = opt.code ?? opt.value ?? opt.label;
        let eligSum = 0;
        let corrSum = 0;
        let earnedSum = 0;
        let maxSum = 0;
        let studentTouchCount = 0;
        const touchedKcRecords = [];

        for (const sv of studentViews) {
          const dimItem = sv.by_dimension?.[dim.key]?.items?.find((x) => x.code === code);
          if (!dimItem) continue;
          const obs = dimItem.observed_score;
          if (Number(obs?.eligible_evidence_count || 0) > 0) {
            studentTouchCount += 1;
            eligSum += Number(obs.eligible_evidence_count || 0);
            corrSum += Number(obs.correct_evidence_count || 0);
            earnedSum += Number(obs.earned_points_sum || 0);
            maxSum += Number(obs.max_points_sum || 0);
          }
          if (dimItem.kc_mastery && dimItem.kc_mastery.metric_value !== null) {
            touchedKcRecords.push(dimItem.kc_mastery);
          }
        }

        const obsVal = eligSum > 0 && maxSum > 0 ? round4(earnedSum / maxSum) : null;
        const obsBand = evaluateMasteryBand(obsVal, eligSum, masteryPolicy, 'OBSERVED_SCORE');
        const kcAgg = touchedKcRecords.length > 0 ? aggregateKcRecords(touchedKcRecords, aggPolicy, masteryPolicy) : null;

        return {
          code,
          label: opt.label,
          group: opt.group || null,
          assessed_students: studentTouchCount,
          observed_score: {
            metric_type: 'OBSERVED_SCORE',
            metric_value: obsBand.metric_value,
            prediction_status: obsBand.prediction_status,
            data_status:
              eligSum <= 0 ? 'NO_EVIDENCE' : eligSum < minConfident ? 'INSUFFICIENT_EVIDENCE' : 'EVALUATED',
            mastery_level_code: obsBand.mastery_level_code,
            preliminary_level_code: obsBand.preliminary_level_code,
            eligible_evidence_count: eligSum,
            correct_evidence_count: corrSum,
          },
          kc_mastery: kcAgg,
        };
      }),
    };
  }

  // KPI & Học viên cần hỗ trợ (KHÔNG gắn nhãn yếu cho học viên chưa có dữ liệu)
  const assessedStudentsList = studentViews.filter((s) => s.overall.metric_value !== null);
  const evaluatedStudentsCount = studentViews.filter((s) => s.data_status === 'EVALUATED').length;
  const insufficientStudentsCount = studentViews.filter((s) => s.data_status === 'INSUFFICIENT_EVIDENCE').length;
  const noEvidenceStudentsCount = studentViews.filter(
    (s) => s.data_status === 'NO_EVIDENCE' || s.data_status === 'PENDING'
  ).length;
  const classMeanMetricValue =
    assessedStudentsList.length > 0
      ? round4(
          assessedStudentsList.reduce((sum, s) => sum + Number(s.overall.metric_value || 0), 0) /
            assessedStudentsList.length
        )
      : null;
  const avgKcCoveragePct =
    studentViews.length > 0
      ? Math.round(
          (studentViews.reduce((sum, s) => sum + Number(s.overall.coverage_pct || 0), 0) / studentViews.length) * 10
        ) / 10
      : 0;
  const totalEligibleEvidence = studentViews.reduce((sum, s) => sum + Number(s.overall.eligible_evidence_count || 0), 0);

  const studentsNeedingSupport = studentViews
    .filter(
      (sv) =>
        sv.weak_kc_count > 0 ||
        (sv.overall.metric_value !== null && Number(sv.overall.metric_value) < 0.6)
    )
    .sort((a, b) => {
      if (b.weak_kc_count !== a.weak_kc_count) return b.weak_kc_count - a.weak_kc_count;
      return Number(a.overall.metric_value ?? 1) - Number(b.overall.metric_value ?? 1);
    })
    .map((sv) => ({
      student_id: sv.student_id,
      student_code: sv.student_code,
      full_name: sv.full_name,
      overall: sv.overall,
      data_status: sv.data_status,
      computation_status: sv.computation_status,
      weak_kc_count: sv.weak_kc_count,
      weak_kcs: sv.weak_kcs.map((k) => ({
        kc_stable_key: k.kc_stable_key,
        kc_code: k.kc_code,
        kc_name: k.kc_name,
        metric_value: k.metric_value,
        data_status: k.data_status,
        mastery_level_code: k.mastery_level_code,
        preliminary_level_code: k.preliminary_level_code,
        eligible_evidence_count: k.eligible_evidence_count,
      })),
    }));

  let pendingStudents = 0;
  let staleStudents = 0;
  let pendingJobsCount = 0;
  let deadLetterJobsCount = 0;
  let ungradedInteractionsCount = 0;
  let unmappedInteractionsCount = 0;
  let classLatestUpdatedAt = null;
  for (const sv of studentViews) {
    if (sv.computation_status === 'PENDING') pendingStudents += 1;
    else if (sv.computation_status === 'STALE') staleStudents += 1;
    pendingJobsCount += Number(sv.computation_details?.pending_jobs_count || 0);
    deadLetterJobsCount += Number(sv.computation_details?.dead_letter_jobs_count || 0);
    ungradedInteractionsCount += Number(sv.computation_details?.ungraded_interactions_count || 0);
    unmappedInteractionsCount += Number(sv.computation_details?.unmapped_interactions_count || 0);
    if (sv.updated_at && (!classLatestUpdatedAt || String(sv.updated_at) > String(classLatestUpdatedAt))) {
      classLatestUpdatedAt = sv.updated_at;
    }
  }

  const classComputationStatus = staleStudents > 0 ? 'STALE' : pendingStudents > 0 ? 'PENDING' : 'UP_TO_DATE';

  return {
    enabled: true,
    class_id: cls.id,
    class_code: cls.code,
    class_title: cls.title,
    student_count: enrollments.length,
    evidence_scope: normalizedScope,
    filters: { from: fromIso, to: toIso },
    updated_at: classLatestUpdatedAt,
    computation_status: classComputationStatus,
    computation_summary: {
      up_to_date_students: Math.max(0, enrollments.length - pendingStudents - staleStudents),
      pending_students: pendingStudents,
      stale_students: staleStudents,
      pending_jobs_count: pendingJobsCount,
      dead_letter_jobs_count: deadLetterJobsCount,
      ungraded_interactions_count: ungradedInteractionsCount,
      unmapped_interactions_count: unmappedInteractionsCount,
    },
    profile: effectiveConfig.profile,
    profile_version: effectiveConfig.profile_version,
    model: {
      id: modelVersion.id,
      provider_code: modelVersion.provider_code,
      model_code: modelVersion.model_code,
      version_label: modelVersion.version_label,
      name: modelVersion.name,
      metric_type: modelVersion.output_metric_type,
      is_calibrated: Boolean(modelVersion.is_calibrated),
      calibration_status: calibrationStatus,
      calibration_note: modelVersion.parameters?.calibration_note || null,
      approval_status: modelVersion.approval_status,
      license_scope: modelVersion.license_scope,
      min_evidence_confident: minConfident,
    },
    router: routingInfo,
    class_kpis: {
      total_students: enrollments.length,
      evaluated_students: evaluatedStudentsCount,
      insufficient_evidence_students: insufficientStudentsCount,
      no_evidence_students: noEvidenceStudentsCount,
      pending_or_stale_students: pendingStudents + staleStudents,
      class_mean_metric_value: classMeanMetricValue,
      metric_type: modelVersion.output_metric_type,
      avg_kc_coverage_pct: avgKcCoveragePct,
      need_support_count: studentsNeedingSupport.length,
      total_eligible_evidence: totalEligibleEvidence,
    },
    by_taxonomy_group: classByTaxonomyGroup,
    by_profile_group: classByProfileGroup,
    by_dimension: classByDimension,
    kc_summaries: kcSummaries,
    students_needing_support: studentsNeedingSupport,
    students: studentViews.map((sv) => ({
      student_id: sv.student_id,
      student_code: sv.student_code,
      full_name: sv.full_name,
      overall: sv.overall,
      data_status: sv.data_status,
      computation_status: sv.computation_status,
      updated_at: sv.updated_at,
      weak_kc_count: sv.weak_kc_count,
      mastered_kc_count: sv.mastered_kc_count,
      by_profile_group: sv.by_profile_group,
      knowledge_items: sv.knowledge_items,
    })),
  };
}

function projectInteractionsToPartGranularity(interactions = []) {
  return (interactions || [])
    .map((inter) => {
      const dims = typeof inter.dimensions_json === 'string' ? safeJson(inter.dimensions_json, {}) : (inter.dimensions_json || {});
      const partCode = String(dims?.exam_part || '').trim().toUpperCase();
      if (!/^PART_[1-7]$/.test(partCode)) return null;
      return {
        ...inter,
        primary_kc_stable_key: `TOEIC.${partCode}`,
      };
    })
    .filter(Boolean);
}

/**
 * Shadow Evaluation (Phase 3 / Phase 4): so sánh song song BKT baseline với mô hình DKT nghiên cứu / ứng viên
 * (hỗ trợ cả KC-level lẫn EdNet Part-level `TOEIC.PART_1..7` khi chạy ở Shadow Mode).
 */
export async function shadowEvaluateClassModel(
  db,
  scope,
  { classId, modelVersionId }
) {
  const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
  if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');

  const eff = await resolveEffectiveLiConfig(db, {
    deploymentKey: scope.deploymentKey,
    tenantKey: scope.tenantKey,
    courseId: cls.course_id,
    classId: cls.id,
  });
  if (!eff.enabled || !eff.profile || !eff.profile_version) {
    fail(422, 'LEARNING_INTELLIGENCE_DISABLED', 'Lớp học chưa kích hoạt Học tập thông minh.');
  }

  const candidateModel = await getModelVersionById(db, scope, modelVersionId);
  if (candidateModel.profile_id !== eff.profile.id) {
    fail(422, 'MODEL_PROFILE_MISMATCH', 'Mô hình được chọn không thuộc Hồ sơ đánh giá của lớp này.');
  }

  const provider = getProvider(candidateModel.provider_code);
  const compatibility = provider.validateCompatibility({
    profileVersion: eff.profile_version,
    taxonomy: eff.taxonomy,
    modelVersion: candidateModel,
    allowPartialKcCoverage: true,
  });
  const health = await provider.checkHealth();
  if (!compatibility.compatible || !health.healthy) {
    return {
      executed: false,
      shadow_only: true,
      class_id: cls.id,
      model: candidateModel,
      compatibility,
      health,
      reason: !health.healthy ? (health.reason || 'AI_SERVICE_UNREACHABLE') : 'INCOMPATIBLE_MODEL',
      students: [],
      summary: { student_count: 0, comparable_kc_pairs: 0, mean_abs_delta: null },
    };
  }

  const meta = await loadProfileMetadata(db, scope, eff.profile.id, eff.profile_version.id);
  const aggPolicy = eff.profile_version.aggregation_policy || {};
  const masteryPolicy = eff.profile_version.mastery_policy || {};
  const supportedKeys = Array.isArray(candidateModel.supported_kc_stable_keys)
    ? candidateModel.supported_kc_stable_keys
    : [];
  const isPartLevelModel =
    candidateModel.parameters?.granularity === 'EDNET_PART_GRANULARITY' ||
    (supportedKeys.length > 0 && supportedKeys.every((k) => /^TOEIC\.PART_[1-7]$/.test(k)));

  const enrollments = await db
    .prepare(
      `SELECT ce.student_id, u.code AS student_code, u.full_name
       FROM class_enrollments ce
       JOIN users u ON u.id = ce.student_id
       WHERE ce.subject_class_id = ? AND ce.status IN ('ACTIVE', 'COMPLETED')
       ORDER BY u.full_name ASC`
    )
    .all(cls.id);

  let comparablePairs = 0;
  let absDeltaSum = 0;
  const studentRows = [];

  for (const en of enrollments) {
    const bktView = await getStudentMasteryView(db, scope, {
      studentId: en.student_id,
      classId: cls.id,
      courseId: cls.course_id,
      providerCode: 'BKT',
    });

    const rawInteractions = await db
      .prepare(
        `SELECT * FROM learning_interactions
         WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND is_effective_revision = 1
         ORDER BY occurred_at ASC, COALESCE(sequence_index, 0) ASC, recorded_at ASC, id ASC`
      )
      .all(scope.deploymentKey, scope.tenantKey, en.student_id, eff.profile.id);

    const modelInteractions = isPartLevelModel ? projectInteractionsToPartGranularity(rawInteractions) : rawInteractions;
    const rebuilt = await provider.rebuildStateFromHistory({
      interactions: modelInteractions,
      modelVersion: candidateModel,
      profileVersion: eff.profile_version,
      kcGroupByStableKey: meta.kcGroupByStableKey,
      studentId: en.student_id,
      scope,
    });
    const scopedKeys = isPartLevelModel
      ? supportedKeys
      : Array.isArray(eff.enabled_kc_stable_keys) && eff.enabled_kc_stable_keys.length > 0
        ? eff.enabled_kc_stable_keys
        : meta.assessableKeys;
    const shadowPreds = await provider.predict({
      state: rebuilt.state,
      profileVersion: eff.profile_version,
      modelVersion: candidateModel,
      targetKcStableKeys: scopedKeys,
      kcGroupByStableKey: meta.kcGroupByStableKey,
    });

    const shadowItems = scopedKeys.map((k) => shadowPreds[k] || null).filter(Boolean);
    const shadowOverall = aggregateKcRecords(shadowItems, aggPolicy, masteryPolicy);

    const comparisons = [];
    if (isPartLevelModel) {
      const partDims = bktView.by_dimension?.exam_part?.items || [];
      for (const sp of shadowItems) {
        const partCode = sp.kc_stable_key.replace(/^TOEIC\./, '');
        const dimMatch = partDims.find((d) => d.code === partCode);
        const baselineVal = dimMatch?.kc_mastery?.metric_value ?? dimMatch?.observed_score?.metric_value ?? null;
        if (baselineVal === null || sp.metric_value === null) continue;
        const delta = round4(sp.metric_value - baselineVal);
        comparablePairs += 1;
        absDeltaSum += Math.abs(delta);
        comparisons.push({
          kc_stable_key: sp.kc_stable_key,
          kc_name: dimMatch?.label || partCode,
          bkt_mastery_probability: baselineVal,
          shadow_metric_type: sp.metric_type,
          shadow_metric_value: sp.metric_value,
          raw_dkt_next_correctness: sp.secondary_diagnostics?.raw_dkt_next_correctness ?? null,
          delta,
          eligible_evidence_count: sp.eligible_evidence_count,
        });
      }
    } else {
      const bktByKc = new Map((bktView.knowledge_items || []).map((x) => [x.kc_stable_key, x]));
      for (const sp of shadowItems) {
        const bp = bktByKc.get(sp.kc_stable_key);
        if (!bp || bp.metric_value === null || sp.metric_value === null) continue;
        const delta = round4(sp.metric_value - bp.metric_value);
        comparablePairs += 1;
        absDeltaSum += Math.abs(delta);
        comparisons.push({
          kc_stable_key: sp.kc_stable_key,
          kc_name: bp.kc_name,
          bkt_mastery_probability: bp.metric_value,
          shadow_metric_type: sp.metric_type,
          shadow_metric_value: sp.metric_value,
          raw_dkt_next_correctness: sp.secondary_diagnostics?.raw_dkt_next_correctness ?? null,
          delta,
          eligible_evidence_count: sp.eligible_evidence_count,
        });
      }
    }

    studentRows.push({
      student_id: en.student_id,
      student_code: en.student_code,
      full_name: en.full_name,
      bkt_overall: bktView.overall,
      shadow_overall: shadowOverall,
      comparisons,
    });
  }

  return {
    executed: true,
    shadow_only: true,
    comparison_granularity: isPartLevelModel ? 'EXAM_PART' : 'KNOWLEDGE_COMPONENT',
    class_id: cls.id,
    class_code: cls.code,
    model: {
      id: candidateModel.id,
      name: candidateModel.name,
      provider_code: candidateModel.provider_code,
      license_scope: candidateModel.license_scope,
      allow_production: candidateModel.allow_production,
      artifact_uri: candidateModel.artifact_uri,
      output_metric_type: candidateModel.output_metric_type,
    },
    license_notice:
      candidateModel.license_scope === 'RESEARCH_NON_COMMERCIAL'
        ? 'Chế độ đánh giá song song nghiên cứu (phi thương mại) — kết quả chỉ dùng đối sánh và không hiển thị cho học viên.'
        : 'Đánh giá song song trên lớp học (Shadow Mode) — không làm thay đổi cấu hình chính thức của lớp.',
    compatibility,
    health,
    students: studentRows,
    summary: {
      student_count: enrollments.length,
      comparable_kc_pairs: comparablePairs,
      mean_abs_delta: comparablePairs > 0 ? round4(absDeltaSum / comparablePairs) : null,
    },
  };
}
