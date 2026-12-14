/**
 * Learning Intelligence — Mastery Engine & Deterministic Markov Replay (Phase 2).
 *
 * Trách nhiệm:
 *  - Duy trì `student_model_states` & `student_mastery_states` tách biệt hoàn toàn theo `(profile_id, model_version_id)`.
 *  - Cập nhật tăng tiến O(1) khi tương tác đến đúng thứ tự thời gian (`grading_revision === 1`).
 *  - Tự động kích hoạt Replay xác định toàn bộ lịch sử `learning_interactions WHERE is_effective_revision = 1`
 *    khi phát hiện chấm lại, phúc khảo, backfill ánh xạ, hoặc tương tác đến muộn không theo thứ tự.
 *  - Không bao giờ copy trạng thái ẩn giữa các `model_version_id` khác nhau.
 */

import crypto from 'node:crypto';
import { fail, nowIso, tx } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { getProvider } from './providerRegistry.mjs';
import { ensureBaselineModelsForProfile, getModelVersionById, parseModelVersionRow } from './modelRegistryService.mjs';
import { resolveAllActiveBaselineModels } from './modelRouter.mjs';

function cursorOfInteraction(inter) {
  if (!inter) return null;
  return {
    occurred_at: String(inter.occurred_at || ''),
    sequence_index: Number(inter.sequence_index || 0),
    recorded_at: String(inter.recorded_at || ''),
    id: String(inter.id || ''),
  };
}

function compareInteractionCursor(a, b) {
  const ca = cursorOfInteraction(a);
  const cb = cursorOfInteraction(b);
  if (!ca || !cb) return 0;
  if (ca.occurred_at !== cb.occurred_at) return ca.occurred_at < cb.occurred_at ? -1 : 1;
  if (ca.sequence_index !== cb.sequence_index) return ca.sequence_index - cb.sequence_index;
  if (ca.recorded_at !== cb.recorded_at) return ca.recorded_at < cb.recorded_at ? -1 : 1;
  if (ca.id !== cb.id) return ca.id < cb.id ? -1 : 1;
  return 0;
}

function appendProcessedCursor(state, inter, priorIds = []) {
  const nextIds = [...new Set([...(Array.isArray(priorIds) ? priorIds : []), inter?.id].filter(Boolean))].slice(-1000);
  return {
    ...(state || {}),
    processed_ids: nextIds,
    cursor: cursorOfInteraction(inter),
  };
}

export async function loadProfileMetadata(db, scope, profileId, profileVersionId = null) {
  const prof = await db
    .prepare('SELECT * FROM mastery_profiles WHERE id = ? AND deployment_key = ?')
    .get(profileId, scope.deploymentKey);
  if (!prof) return null;

  const targetVerId = profileVersionId || prof.published_version_id || prof.latest_version_id;
  const ver = targetVerId
    ? await db.prepare('SELECT * FROM mastery_profile_versions WHERE id = ? AND profile_id = ?').get(targetVerId, prof.id)
    : null;
  if (!ver) return null;

  const tax = await db.prepare('SELECT * FROM knowledge_taxonomies WHERE id = ?').get(ver.taxonomy_id);
  const kcRows = await db
    .prepare('SELECT * FROM knowledge_components WHERE taxonomy_id = ? ORDER BY level_depth ASC, sort_order ASC, code ASC')
    .all(ver.taxonomy_id);

  const kcById = new Map();
  const kcByStableKey = new Map();
  for (const r of kcRows) {
    kcById.set(r.id, r);
    kcByStableKey.set(r.stable_key, r);
  }

  const kcGroupByStableKey = new Map();
  for (const r of kcRows) {
    let cur = r;
    let guard = 0;
    while (cur && cur.parent_id && guard < 12) {
      cur = kcById.get(cur.parent_id);
      guard += 1;
      if (cur && cur.kc_kind === 'GROUP') {
        kcGroupByStableKey.set(r.stable_key, cur.stable_key);
        break;
      }
    }
  }

  const includedKeysRaw = safeJson(ver.included_kc_stable_keys_json, []);
  const allActiveAssessable = kcRows.filter((k) => Number(k.is_assessable) === 1 && k.status === 'ACTIVE');
  const assessableKeys =
    Array.isArray(includedKeysRaw) && includedKeysRaw.length > 0
      ? includedKeysRaw.filter((sk) => {
          const row = kcByStableKey.get(sk);
          return row && Number(row.is_assessable) === 1 && row.status === 'ACTIVE';
        })
      : allActiveAssessable.map((k) => k.stable_key);

  const profileVersion = {
    id: ver.id,
    profile_id: ver.profile_id,
    version_number: Number(ver.version_number || 1),
    version_label: ver.version_label,
    status: ver.status,
    taxonomy_id: ver.taxonomy_id,
    included_kc_stable_keys: assessableKeys,
    dimensions_schema: safeJson(ver.dimensions_schema_json, []),
    evidence_policy: safeJson(ver.evidence_policy_json, {}),
    mastery_policy: safeJson(ver.mastery_policy_json, {}),
    aggregation_policy: safeJson(ver.aggregation_policy_json, {}),
    recommendation_policy: safeJson(ver.recommendation_policy_json, {}),
    display_config: safeJson(ver.display_config_json, {}),
    compatible_providers: safeJson(ver.compatible_providers_json, ['EVIDENCE', 'BKT']),
    default_provider_code: ver.default_provider_code || 'BKT',
  };

  return {
    profile: prof,
    profileVersion,
    taxonomy: tax,
    kcRows,
    kcById,
    kcByStableKey,
    kcGroupByStableKey,
    assessableKeys,
  };
}

function applyOneInteractionToDimensionStats(stats, inter) {
  if (!inter || inter.mapping_status !== 'MAPPED') return stats;
  const dims = typeof inter.dimensions_json === 'string' ? safeJson(inter.dimensions_json, {}) : (inter.dimensions_json || {});
  if (!dims || typeof dims !== 'object' || Array.isArray(dims)) return stats;

  const next = { ...(stats || {}) };
  const isEligible =
    inter.policy_eligibility === 'ELIGIBLE' &&
    inter.grading_status === 'GRADED' &&
    (inter.evidence_type === 'BINARY' || inter.evidence_type === 'SCORE');

  for (const [dimKey, dimValRaw] of Object.entries(dims)) {
    if (!dimKey || dimValRaw === null || dimValRaw === undefined || dimValRaw === '') continue;
    const dimVal = String(dimValRaw);
    const dimMap = { ...(next[dimKey] || {}) };
    const bucket = dimMap[dimVal]
      ? { ...dimMap[dimVal], kc_stable_keys: [...(dimMap[dimVal].kc_stable_keys || [])] }
      : { total_count: 0, eligible_count: 0, correct_count: 0, earned_points_sum: 0, max_points_sum: 0, kc_stable_keys: [] };

    bucket.total_count += 1;
    if (isEligible) {
      let maxPts = Number(inter.max_points);
      let earnedPts = inter.earned_points !== null && inter.earned_points !== undefined ? Number(inter.earned_points) : NaN;
      if (!Number.isFinite(maxPts) || maxPts <= 0) {
        maxPts = 1;
        earnedPts = Number(inter.is_correct) === 1 ? 1 : 0;
      } else if (!Number.isFinite(earnedPts)) {
        earnedPts = Number(inter.is_correct) === 1 ? maxPts : 0;
      }
      earnedPts = Math.max(0, Math.min(maxPts, earnedPts));
      const isPass = inter.is_correct !== null && inter.is_correct !== undefined ? Number(inter.is_correct) === 1 : earnedPts >= maxPts * 0.5;

      bucket.eligible_count += 1;
      bucket.correct_count += isPass ? 1 : 0;
      bucket.earned_points_sum += earnedPts;
      bucket.max_points_sum += maxPts;
      if (inter.primary_kc_stable_key && !bucket.kc_stable_keys.includes(inter.primary_kc_stable_key)) {
        bucket.kc_stable_keys.push(inter.primary_kc_stable_key);
      }
    }
    dimMap[dimVal] = bucket;
    next[dimKey] = dimMap;
  }
  return next;
}

export function computeDimensionStatsFromInteractions(interactions = []) {
  let stats = {};
  for (const inter of interactions) {
    stats = applyOneInteractionToDimensionStats(stats, inter);
  }
  return stats;
}

async function persistModelAndMasteryRows(
  db,
  scope,
  {
    studentId,
    meta,
    modelVersion,
    state,
    dimensionStats,
    predictions,
    targetPredictionKeys,
    processedCountDelta = 0,
    eligibleCountDelta = 0,
    totalProcessedCount = null,
    totalEligibleCount = null,
    lastInteractionId = null,
    lastOccurredAt = null,
    isReplay = false,
  }
) {
  const now = nowIso();
  const smsId = `sms_${crypto.randomBytes(6).toString('hex')}`;

  await tx(db, async () => {
    const existingSms = await db
      .prepare(
        `SELECT id, processed_interactions_count, eligible_interactions_count, last_interaction_id, last_occurred_at, last_replayed_at
         FROM student_model_states
         WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND model_version_id = ?`
      )
      .get(scope.deploymentKey, scope.tenantKey, studentId, meta.profile.id, modelVersion.id);

    const nextProcessed =
      totalProcessedCount !== null
        ? totalProcessedCount
        : Number(existingSms?.processed_interactions_count || 0) + processedCountDelta;
    const nextEligible =
      totalEligibleCount !== null
        ? totalEligibleCount
        : Number(existingSms?.eligible_interactions_count || 0) + eligibleCountDelta;

    await db
      .prepare(
        `INSERT INTO student_model_states (
           id, deployment_key, tenant_key, student_id, profile_id, profile_version_id, taxonomy_id,
           provider_code, model_version_id, state_json, dimension_stats_json,
           processed_interactions_count, eligible_interactions_count, last_interaction_id, last_occurred_at,
           needs_replay, last_replayed_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
         ON CONFLICT (deployment_key, tenant_key, student_id, profile_id, model_version_id) DO UPDATE SET
           profile_version_id = excluded.profile_version_id,
           state_json = excluded.state_json,
           dimension_stats_json = excluded.dimension_stats_json,
           processed_interactions_count = excluded.processed_interactions_count,
           eligible_interactions_count = excluded.eligible_interactions_count,
           last_interaction_id = COALESCE(excluded.last_interaction_id, student_model_states.last_interaction_id),
           last_occurred_at = COALESCE(excluded.last_occurred_at, student_model_states.last_occurred_at),
           needs_replay = 0,
           last_replayed_at = COALESCE(excluded.last_replayed_at, student_model_states.last_replayed_at),
           updated_at = excluded.updated_at`
      )
      .run(
        existingSms?.id || smsId,
        scope.deploymentKey,
        scope.tenantKey,
        studentId,
        meta.profile.id,
        meta.profileVersion.id,
        meta.profileVersion.taxonomy_id,
        modelVersion.provider_code,
        modelVersion.id,
        JSON.stringify(state || {}),
        JSON.stringify(dimensionStats || {}),
        nextProcessed,
        nextEligible,
        lastInteractionId || existingSms?.last_interaction_id || null,
        lastOccurredAt || existingSms?.last_occurred_at || null,
        isReplay ? now : (existingSms?.last_replayed_at || now),
        now,
        now
      );

    for (const kcKey of targetPredictionKeys) {
      const pred = predictions[kcKey];
      if (!pred) continue;
      const kcRow = meta.kcByStableKey.get(kcKey);
      const kcId = kcRow?.id || pred.kc_id;
      if (!kcId) continue;

      const smastId = `smast_${crypto.randomBytes(6).toString('hex')}`;
      await db
        .prepare(
          `INSERT INTO student_mastery_states (
             id, deployment_key, tenant_key, student_id, profile_id, profile_version_id, taxonomy_id,
             kc_id, kc_stable_key, provider_code, model_version_id, metric_type, metric_value,
             prediction_status, mastery_level_code, preliminary_level_code,
             eligible_evidence_count, correct_evidence_count, total_interactions_count,
             observed_score_ratio, secondary_diagnostics_json,
             last_interaction_id, last_subject_class_id, last_occurred_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (deployment_key, tenant_key, student_id, profile_id, model_version_id, kc_stable_key) DO UPDATE SET
             profile_version_id = excluded.profile_version_id,
             kc_id = excluded.kc_id,
             metric_type = excluded.metric_type,
             metric_value = excluded.metric_value,
             prediction_status = excluded.prediction_status,
             mastery_level_code = excluded.mastery_level_code,
             preliminary_level_code = excluded.preliminary_level_code,
             eligible_evidence_count = excluded.eligible_evidence_count,
             correct_evidence_count = excluded.correct_evidence_count,
             total_interactions_count = excluded.total_interactions_count,
             observed_score_ratio = excluded.observed_score_ratio,
             secondary_diagnostics_json = excluded.secondary_diagnostics_json,
             last_interaction_id = excluded.last_interaction_id,
             last_subject_class_id = excluded.last_subject_class_id,
             last_occurred_at = excluded.last_occurred_at,
             updated_at = excluded.updated_at`
        )
        .run(
          smastId,
          scope.deploymentKey,
          scope.tenantKey,
          studentId,
          meta.profile.id,
          meta.profileVersion.id,
          meta.profileVersion.taxonomy_id,
          kcId,
          kcKey,
          modelVersion.provider_code,
          modelVersion.id,
          pred.metric_type,
          pred.metric_value,
          pred.prediction_status,
          pred.mastery_level_code,
          pred.preliminary_level_code || null,
          Number(pred.eligible_evidence_count || 0),
          Number(pred.correct_evidence_count || 0),
          Number(pred.total_interactions_count || 0),
          pred.observed_score_ratio,
          JSON.stringify(pred.secondary_diagnostics || {}),
          pred.last_interaction_id || null,
          pred.last_subject_class_id || null,
          pred.last_occurred_at || null,
          now
        );
    }

    if (isReplay) {
      if (targetPredictionKeys.length > 0) {
        const keepPh = targetPredictionKeys.map(() => '?').join(', ');
        await db
          .prepare(
            `DELETE FROM student_mastery_states
             WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND model_version_id = ?
               AND kc_stable_key NOT IN (${keepPh})`
          )
          .run(scope.deploymentKey, scope.tenantKey, studentId, meta.profile.id, modelVersion.id, ...targetPredictionKeys);
      } else {
        await db
          .prepare(
            `DELETE FROM student_mastery_states
             WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND model_version_id = ?`
          )
          .run(scope.deploymentKey, scope.tenantKey, studentId, meta.profile.id, modelVersion.id);
      }
    }
  });
}

/**
 * Tái dựng toàn bộ trạng thái BKT / Evidence từ lịch sử `learning_interactions` hiệu lực
 * theo đúng thứ tự thời gian (`occurred_at ASC, COALESCE(sequence_index, 0) ASC, recorded_at ASC, id ASC`).
 */
export async function rebuildStudentProfileMastery(
  db,
  scope,
  { studentId, profileId, profileVersionId = null, modelVersionId = null, inlineHotPath = false }
) {
  const meta = await loadProfileMetadata(db, scope, profileId, profileVersionId);
  if (!meta) return { rebuilt_models: 0, deferred_external_models: [] };

  await ensureBaselineModelsForProfile(db, scope, profileId);

  let targetModels = [];
  if (modelVersionId) {
    const mv = await getModelVersionById(db, scope, modelVersionId);
    const prov = getProvider(mv.provider_code);
    const isExt = prov.getProviderInfo().runtime === 'EXTERNAL_HTTP_SERVICE';
    if (!inlineHotPath || !isExt) {
      const health = await prov.checkHealth();
      if (!health.healthy) {
        fail(503, health.reason || 'AI_SERVICE_UNREACHABLE', 'Dịch vụ AI tạm thời không khả dụng để tái dựng mô hình.');
      }
    }
    targetModels = [{ provider: prov, model_version: mv }];
  } else {
    const effMock = {
      profile: meta.profile,
      profile_version: meta.profileVersion,
      taxonomy: meta.taxonomy,
    };
    const resolved = await resolveAllActiveBaselineModels(db, scope, effMock);
    targetModels = resolved.models;
  }

  if (targetModels.length === 0) return { rebuilt_models: 0, deferred_external_models: [] };

  const interactions = await db
    .prepare(
      `SELECT * FROM learning_interactions
       WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND is_effective_revision = 1
       ORDER BY occurred_at ASC, COALESCE(sequence_index, 0) ASC, recorded_at ASC, id ASC`
    )
    .all(scope.deploymentKey, scope.tenantKey, studentId, profileId);

  const dimensionStats = computeDimensionStatsFromInteractions(interactions);
  const lastInter = interactions[interactions.length - 1] || null;
  const deferredExternalModels = [];
  let rebuiltCount = 0;

  for (const entry of targetModels) {
    const { provider, model_version: modelVersion } = entry;
    const isExtHttp = provider.getProviderInfo().runtime === 'EXTERNAL_HTTP_SERVICE';
    if (inlineHotPath && isExtHttp) {
      const now = nowIso();
      await db
        .prepare(
          `INSERT INTO student_model_states (
             id, deployment_key, tenant_key, student_id, profile_id, profile_version_id, taxonomy_id,
             provider_code, model_version_id, state_json, dimension_stats_json,
             processed_interactions_count, eligible_interactions_count, last_interaction_id, last_occurred_at,
             needs_replay, last_replayed_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', '{}', 0, 0, NULL, NULL, 1, NULL, ?, ?)
           ON CONFLICT (deployment_key, tenant_key, student_id, profile_id, model_version_id) DO UPDATE SET
             needs_replay = 1,
             updated_at = excluded.updated_at`
        )
        .run(
          `sms_${crypto.randomBytes(6).toString('hex')}`,
          scope.deploymentKey,
          scope.tenantKey,
          studentId,
          meta.profile.id,
          meta.profileVersion.id,
          meta.profileVersion.taxonomy_id,
          modelVersion.provider_code,
          modelVersion.id,
          now,
          now
        );
      deferredExternalModels.push({ model_version_id: modelVersion.id, mode: 'REPLAY' });
      continue;
    }

    const rebuilt = await provider.rebuildStateFromHistory({
      interactions,
      modelVersion,
      profileVersion: meta.profileVersion,
      kcGroupByStableKey: meta.kcGroupByStableKey,
      studentId,
      scope,
    });
    const trackedState = {
      ...(rebuilt.state || {}),
      processed_ids: interactions.slice(-1000).map((i) => i.id),
      cursor: cursorOfInteraction(lastInter),
    };
    const allKeys = [...new Set([...meta.assessableKeys, ...Object.keys(trackedState.kc_states || {})])];
    const predictions = await provider.predict({
      state: trackedState,
      profileVersion: meta.profileVersion,
      modelVersion,
      targetKcStableKeys: allKeys,
      kcGroupByStableKey: meta.kcGroupByStableKey,
    });

    await persistModelAndMasteryRows(db, scope, {
      studentId,
      meta,
      modelVersion,
      state: trackedState,
      dimensionStats,
      predictions,
      targetPredictionKeys: allKeys,
      totalProcessedCount: rebuilt.processed_count,
      totalEligibleCount: rebuilt.eligible_count,
      lastInteractionId: lastInter?.id || null,
      lastOccurredAt: lastInter?.occurred_at || null,
      isReplay: true,
    });
    rebuiltCount += 1;
  }

  return {
    rebuilt_models: rebuiltCount,
    interactions_replayed: interactions.length,
    deferred_external_models: deferredExternalModels,
  };
}

/**
 * Xử lý 1 tương tác vừa thu thập: chạy tăng tiến O(1) nếu đến đúng thứ tự và `grading_revision === 1`;
 * tự động fallback sang Replay toàn bộ lịch sử nếu có hiệu chỉnh, backfill hoặc đến muộn.
 */
export async function processInteractionForStudent(
  db,
  scope,
  {
    studentId,
    profileId,
    profileVersionId = null,
    interactionId,
    forceReplay = false,
    inlineHotPath = false,
    targetModelVersionId = null,
  }
) {
  if (forceReplay || !interactionId) {
    return await rebuildStudentProfileMastery(db, scope, {
      studentId,
      profileId,
      profileVersionId,
      modelVersionId: targetModelVersionId,
    });
  }

  const inter = await db.prepare('SELECT * FROM learning_interactions WHERE id = ?').get(interactionId);
  if (!inter || Number(inter.is_effective_revision) !== 1 || Number(inter.grading_revision || 1) > 1) {
    return await rebuildStudentProfileMastery(db, scope, {
      studentId,
      profileId,
      profileVersionId,
      modelVersionId: targetModelVersionId,
    });
  }

  const meta = await loadProfileMetadata(db, scope, profileId, profileVersionId || inter.profile_version_id);
  if (!meta) return { processed_models: 0, deferred_external_models: [] };

  await ensureBaselineModelsForProfile(db, scope, profileId);
  let models = [];
  if (targetModelVersionId) {
    const mv = await getModelVersionById(db, scope, targetModelVersionId);
    const prov = getProvider(mv.provider_code);
    const health = await prov.checkHealth();
    if (!health.healthy) {
      fail(503, health.reason || 'AI_SERVICE_UNREACHABLE', 'Dịch vụ AI tạm thời không khả dụng, tác vụ đồng bộ sẽ thử lại tự động.');
    }
    models = [{ provider: prov, model_version: mv }];
  } else {
    const effMock = {
      profile: meta.profile,
      profile_version: meta.profileVersion,
      taxonomy: meta.taxonomy,
    };
    const resolved = await resolveAllActiveBaselineModels(db, scope, effMock);
    models = resolved.models;
  }
  if (models.length === 0) return { processed_models: 0, deferred_external_models: [] };

  let anyRebuilt = false;
  let processedModelsCount = 0;
  const deferredExternalModels = [];

  for (const entry of models) {
    const { provider, model_version: modelVersion } = entry;
    const isExternalHttp = provider.getProviderInfo().runtime === 'EXTERNAL_HTTP_SERVICE';

    // Tuyệt đối KHÔNG gọi DKT HTTP đồng bộ trong luồng nộp bài của học viên:
    // upsert needs_replay = 1 và trả danh sách để Outbox tạo job bất đồng bộ.
    if (inlineHotPath && isExternalHttp) {
      const now = nowIso();
      await db
        .prepare(
          `INSERT INTO student_model_states (
             id, deployment_key, tenant_key, student_id, profile_id, profile_version_id, taxonomy_id,
             provider_code, model_version_id, state_json, dimension_stats_json,
             processed_interactions_count, eligible_interactions_count, last_interaction_id, last_occurred_at,
             needs_replay, last_replayed_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', '{}', 0, 0, NULL, NULL, 1, NULL, ?, ?)
           ON CONFLICT (deployment_key, tenant_key, student_id, profile_id, model_version_id) DO UPDATE SET
             needs_replay = 1,
             updated_at = excluded.updated_at`
        )
        .run(
          `sms_${crypto.randomBytes(6).toString('hex')}`,
          scope.deploymentKey,
          scope.tenantKey,
          studentId,
          meta.profile.id,
          meta.profileVersion.id,
          meta.profileVersion.taxonomy_id,
          modelVersion.provider_code,
          modelVersion.id,
          now,
          now
        );
      deferredExternalModels.push({ model_version_id: modelVersion.id, interaction_id: inter.id });
      continue;
    }

    const stateRow = await db
      .prepare(
        `SELECT * FROM student_model_states
         WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND model_version_id = ?`
      )
      .get(scope.deploymentKey, scope.tenantKey, studentId, profileId, modelVersion.id);

    const parsedSavedState = stateRow ? safeJson(stateRow.state_json, null) : null;
    if (
      stateRow &&
      Number(stateRow.needs_replay) === 0 &&
      Array.isArray(parsedSavedState?.processed_ids) &&
      parsedSavedState.processed_ids.includes(inter.id)
    ) {
      // Idempotent guard: interaction was already absorbed (e.g. batch replay from multi-question submit)
      continue;
    }

    const canIncremental =
      stateRow &&
      parsedSavedState &&
      Number(stateRow.needs_replay) === 0 &&
      (parsedSavedState.cursor
        ? compareInteractionCursor(inter, parsedSavedState.cursor) > 0
        : (!stateRow.last_occurred_at || String(inter.occurred_at) > String(stateRow.last_occurred_at)));

    if (!canIncremental) {
      await rebuildStudentProfileMastery(db, scope, {
        studentId,
        profileId,
        profileVersionId: meta.profileVersion.id,
        modelVersionId: modelVersion.id,
      });
      anyRebuilt = true;
      processedModelsCount += 1;
      continue;
    }

    const curState = parsedSavedState;
    const curDims = safeJson(stateRow.dimension_stats_json, {});
    const upd = await provider.updateStateFromInteractions({
      currentState: curState,
      interactions: [inter],
      modelVersion,
      profileVersion: meta.profileVersion,
      kcGroupByStableKey: meta.kcGroupByStableKey,
      studentId,
      scope,
    });
    const nextStateTracked = appendProcessedCursor(upd.state, inter, curState.processed_ids);
    const nextDims = applyOneInteractionToDimensionStats(curDims, inter);

    const touchedKeys =
      inter.mapping_status === 'MAPPED' && inter.primary_kc_stable_key ? [inter.primary_kc_stable_key] : [];
    const predictions =
      touchedKeys.length > 0
        ? await provider.predict({
            state: nextStateTracked,
            profileVersion: meta.profileVersion,
            modelVersion,
            targetKcStableKeys: touchedKeys,
            kcGroupByStableKey: meta.kcGroupByStableKey,
          })
        : {};

    await persistModelAndMasteryRows(db, scope, {
      studentId,
      meta,
      modelVersion,
      state: nextStateTracked,
      dimensionStats: nextDims,
      predictions,
      targetPredictionKeys: touchedKeys,
      processedCountDelta: upd.processed_count,
      eligibleCountDelta: upd.eligible_count,
      lastInteractionId: inter.id,
      lastOccurredAt: inter.occurred_at,
      isReplay: false,
    });
    processedModelsCount += 1;
  }

  return {
    processed_models: processedModelsCount,
    triggered_replay: anyRebuilt,
    deferred_external_models: deferredExternalModels,
  };
}

/**
 * Đảm bảo model được chọn đã có state đồng bộ trước khi đọc dashboard / API phân tích.
 */
export async function ensureStudentModelMaterialized(
  db,
  scope,
  { studentId, profileId, profileVersionId = null, modelVersionId }
) {
  const row = await db
    .prepare(
      `SELECT id, needs_replay FROM student_model_states
       WHERE deployment_key = ? AND tenant_key = ? AND student_id = ? AND profile_id = ? AND model_version_id = ?`
    )
    .get(scope.deploymentKey, scope.tenantKey, studentId, profileId, modelVersionId);
  if (!row || Number(row.needs_replay) === 1) {
    await rebuildStudentProfileMastery(db, scope, {
      studentId,
      profileId,
      profileVersionId,
      modelVersionId,
    });
  }
}

export async function markProfileStudentsNeedsReplay(db, scope, { profileId, studentId = null }) {
  const now = nowIso();
  if (studentId) {
    await db
      .prepare(
        `UPDATE student_model_states
         SET needs_replay = 1, updated_at = ?
         WHERE deployment_key = ? AND tenant_key = ? AND profile_id = ? AND student_id = ?`
      )
      .run(now, scope.deploymentKey, scope.tenantKey, profileId, studentId);
  } else {
    await db
      .prepare(
        `UPDATE student_model_states
         SET needs_replay = 1, updated_at = ?
         WHERE deployment_key = ? AND tenant_key = ? AND profile_id = ?`
      )
      .run(now, scope.deploymentKey, scope.tenantKey, profileId);
  }
}
