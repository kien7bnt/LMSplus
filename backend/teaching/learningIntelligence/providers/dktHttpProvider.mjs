/**
 * Learning Intelligence — External / PyTorch DKT HTTP Provider (Phase 3).
 *
 * Kết nối qua HTTP nội bộ tới Python FastAPI `ai-service/` (`/internal/v1/*`) với:
 *  - Timeout ngắn có kiểm soát (`AbortSignal.timeout(1500)` mặc định).
 *  - Header xác thực nội bộ `X-LMS-Internal-Token` (tuyệt đối không gửi PII học viên).
 *  - Circuit Breaker tự động mở khi `ai-service` ngưng/quá tải để fallback mượt về BKT.
 *  - Hỗ trợ `checkHealth()`, `listRemoteArtifacts()`, `initStudentState()`,
 *    `updateStateFromInteractions()`, `rebuildStateFromHistory()` và `predict()`.
 */

import crypto from 'node:crypto';
import { fail } from '../../http.mjs';
import { clamp01, evaluateMasteryBand, round4, validateCommonCompatibility } from './baseProvider.mjs';

const circuitState = {
  consecutiveFailures: 0,
  openUntilMs: 0,
};

export function resetDktCircuitBreaker() {
  circuitState.consecutiveFailures = 0;
  circuitState.openUntilMs = 0;
}

function getAiServiceConfig() {
  const baseUrl = String(process.env.LMSPLUS_AI_SERVICE_URL || '').trim().replace(/\/+$/, '');
  const internalToken = String(process.env.LMSPLUS_AI_INTERNAL_TOKEN || '').trim();
  const timeoutMs = Math.max(250, Math.min(15000, Number(process.env.LMSPLUS_AI_TIMEOUT_MS || 1500) || 1500));
  const cbThreshold = Math.max(1, Number(process.env.LMSPLUS_AI_CB_THRESHOLD || 3) || 3);
  const cbCooldownMs = Math.max(500, Number(process.env.LMSPLUS_AI_CB_COOLDOWN_MS || 10000) || 10000);
  return { baseUrl, internalToken, timeoutMs, cbThreshold, cbCooldownMs };
}

function isCircuitOpen() {
  if (circuitState.openUntilMs <= 0) return false;
  if (Date.now() >= circuitState.openUntilMs) {
    // Half-open probe allowed once cooldown expires
    circuitState.openUntilMs = 0;
    circuitState.consecutiveFailures = 0;
    return false;
  }
  return true;
}

function recordCircuitSuccess() {
  circuitState.consecutiveFailures = 0;
  circuitState.openUntilMs = 0;
}

function recordCircuitFailure(cfg) {
  circuitState.consecutiveFailures += 1;
  if (circuitState.consecutiveFailures >= cfg.cbThreshold) {
    circuitState.openUntilMs = Date.now() + cfg.cbCooldownMs;
  }
}

export function resolveArtifactIdFromModel(modelVersion) {
  const raw = String(modelVersion?.artifact_uri || modelVersion?.parameters?.artifact_id || '').trim();
  if (!raw) return '';
  return raw.replace(/^(dkt|models|research):\/\//i, '').replace(/^\/+|\/+$/g, '');
}

export function pseudonymizeStudentRef({ deploymentKey = 'default', tenantKey = 'default', studentId = 'anon' } = {}) {
  const rawSecret =
    process.env.LMSPLUS_LI_PSEUDONYM_SECRET ||
    process.env.LMSPLUS_JWT_SECRET ||
    process.env.JWT_SECRET ||
    process.env.LMSPLUS_AI_INTERNAL_TOKEN ||
    'lmsplus-dev-fallback-pseudonym-key';
  const subKey = crypto.createHmac('sha256', String(rawSecret)).update('lmsplus:li:student_ref:v1').digest();
  const mac = crypto
    .createHmac('sha256', subKey)
    .update(`${String(deploymentKey || 'default')}:${String(tenantKey || 'default')}:${String(studentId || 'anon')}`)
    .digest('hex')
    .slice(0, 32);
  return `stu_${mac}`;
}

async function callAiService(path, { method = 'POST', body = undefined, timeoutMsOverride = null } = {}) {
  const cfg = getAiServiceConfig();
  if (!cfg.baseUrl) {
    fail(503, 'AI_SERVICE_NOT_CONFIGURED', 'Dịch vụ AI chưa được cấu hình địa chỉ kết nối.');
  }
  if (!cfg.internalToken) {
    fail(503, 'AI_INTERNAL_TOKEN_NOT_CONFIGURED', 'Thiếu mã xác thực nội bộ khi gọi Dịch vụ AI.');
  }
  if (isCircuitOpen()) {
    fail(503, 'AI_SERVICE_CIRCUIT_OPEN', 'Cầu nối Dịch vụ AI đang tạm ngắt mạch bảo vệ sau nhiều lỗi liên tiếp.');
  }

  const timeoutMs = timeoutMsOverride || cfg.timeoutMs;
  let resp;
  try {
    resp = await fetch(`${cfg.baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-lms-internal-token': cfg.internalToken,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    recordCircuitFailure(cfg);
    const isAbort = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    fail(
      503,
      isAbort ? 'AI_SERVICE_TIMEOUT' : 'AI_SERVICE_UNREACHABLE',
      isAbort ? 'Kết nối Dịch vụ AI vượt quá thời gian chờ.' : 'Không thể kết nối tới Dịch vụ AI.'
    );
  }

  let parsed = null;
  try {
    parsed = await resp.json();
  } catch {
    parsed = null;
  }

  if (resp.status >= 500) {
    recordCircuitFailure(cfg);
    const errCode = parsed?.detail?.code || 'AI_SERVICE_ERROR';
    const errMsg = parsed?.detail?.message || `Dịch vụ AI phản hồi lỗi (${resp.status}).`;
    fail(resp.status, errCode, errMsg);
  }

  if (!resp.ok) {
    const errCode = parsed?.detail?.code || 'AI_SERVICE_REQUEST_REJECTED';
    const errMsg = parsed?.detail?.message || `Yêu cầu tới Dịch vụ AI không thành công (${resp.status}).`;
    fail(resp.status, errCode, errMsg);
  }
  recordCircuitSuccess();
  return parsed || {};
}

export async function listRemoteAiArtifacts() {
  const cfg = getAiServiceConfig();
  if (!cfg.baseUrl) {
    return { connected: false, reason: 'AI_SERVICE_NOT_CONFIGURED', items: [] };
  }
  if (isCircuitOpen()) {
    return { connected: false, reason: 'AI_SERVICE_CIRCUIT_OPEN', items: [] };
  }
  try {
    const data = await callAiService('/internal/v1/models', { method: 'GET' });
    return {
      connected: true,
      items: Array.isArray(data.items) ? data.items : [],
      reason: null,
    };
  } catch (err) {
    return {
      connected: false,
      reason: err?.code || 'AI_SERVICE_UNREACHABLE',
      items: [],
    };
  }
}

export async function remoteValidateAiCompatibility({ artifactId, profileVersionId = null, kcKeys = [] }) {
  return await callAiService('/internal/v1/compatibility/validate', {
    method: 'POST',
    body: {
      model_version_id: artifactId,
      profile_version_id: profileVersionId,
      kc_keys: kcKeys,
    },
  });
}

function buildEligibleAiSequence(interactions = [], modelVersion = null, profileVersion = null) {
  const supportedSet =
    Array.isArray(modelVersion?.supported_kc_stable_keys) && modelVersion.supported_kc_stable_keys.length > 0
      ? new Set(modelVersion.supported_kc_stable_keys)
      : null;
  const firstAttemptOnly = profileVersion?.evidence_policy?.first_attempt_only_for_dkt !== false;

  const eligibleItems = [];
  const skippedKcs = new Set();
  for (const inter of interactions) {
    if (!inter || inter.mapping_status !== 'MAPPED' || !inter.primary_kc_stable_key) continue;
    const kcKey = inter.primary_kc_stable_key;
    if (supportedSet && !supportedSet.has(kcKey)) {
      skippedKcs.add(kcKey);
      continue;
    }
    const isRetryExcluded = firstAttemptOnly && Number(inter.attempt_number || 1) > 1;
    const isBinaryEligible =
      !isRetryExcluded &&
      inter.policy_eligibility === 'ELIGIBLE' &&
      inter.grading_status === 'GRADED' &&
      inter.evidence_type === 'BINARY' &&
      (Number(inter.is_correct) === 0 || Number(inter.is_correct) === 1) &&
      inter.is_correct !== null &&
      inter.is_correct !== undefined;

    eligibleItems.push({ inter, kcKey, isBinaryEligible });
  }
  return { eligibleItems, skippedKcs };
}

function mergeKcMetadataFromInteractions(baseKcStates = {}, items = [], aiPredictions = []) {
  const nextKcStates = {};
  for (const [k, v] of Object.entries(baseKcStates || {})) {
    nextKcStates[k] = { ...(v || {}) };
  }
  for (const { inter, kcKey, isBinaryEligible } of items) {
    const prev = nextKcStates[kcKey] || {
      kc_id: inter.primary_kc_id || null,
      kc_stable_key: kcKey,
      eligible_count: 0,
      correct_count: 0,
      total_count: 0,
      earned_points_sum: 0,
      max_points_sum: 0,
      predicted_next_correctness: null,
      last_interaction_id: null,
      last_subject_class_id: null,
      last_occurred_at: null,
    };
    const updated = {
      ...prev,
      kc_id: inter.primary_kc_id || prev.kc_id,
      total_count: Number(prev.total_count || 0) + 1,
    };
    if (isBinaryEligible) {
      const y = Number(inter.is_correct) === 1 ? 1 : 0;
      const maxPts = Number(inter.max_points) > 0 ? Number(inter.max_points) : 1;
      const earnedPts =
        inter.earned_points !== null && inter.earned_points !== undefined
          ? Math.max(0, Math.min(maxPts, Number(inter.earned_points)))
          : y * maxPts;
      updated.eligible_count = Number(prev.eligible_count || 0) + 1;
      updated.correct_count = Number(prev.correct_count || 0) + y;
      updated.earned_points_sum = Number(prev.earned_points_sum || 0) + earnedPts;
      updated.max_points_sum = Number(prev.max_points_sum || 0) + maxPts;
      updated.last_interaction_id = inter.id || prev.last_interaction_id;
      updated.last_subject_class_id = inter.subject_class_id || prev.last_subject_class_id;
      updated.last_occurred_at = inter.occurred_at || prev.last_occurred_at;
    }
    nextKcStates[kcKey] = updated;
  }

  const rawByKc = {};
  for (const p of aiPredictions || []) {
    if (!p?.kc_key) continue;
    rawByKc[p.kc_key] = p.raw_dkt_next_correctness ?? null;
    if (nextKcStates[p.kc_key]) {
      nextKcStates[p.kc_key].predicted_next_correctness = p.raw_dkt_next_correctness ?? null;
    }
  }
  return { kcStates: nextKcStates, rawPredsByKc: rawByKc };
}

export function createDktHttpProvider(providerCode = 'DKT') {
  const isDkt = providerCode === 'DKT';
  return {
    provider_code: providerCode,
    output_metric_type: isDkt ? 'PREDICTED_CORRECTNESS' : 'MASTERY_PROBABILITY',

    getProviderInfo() {
      return {
        provider_code: providerCode,
        name: isDkt ? 'Deep Knowledge Tracing (DKT — AI Service)' : 'External Model Provider',
        description: isDkt
          ? 'Mô hình học sâu PyTorch LSTM dự đoán xác suất trả lời đúng kế tiếp thông qua Dịch vụ AI tách rời.'
          : 'Cổng kết nối mô hình dự đoán bên ngoài qua HTTP nội bộ.',
        runtime: 'EXTERNAL_HTTP_SERVICE',
        output_metric_type: isDkt ? 'PREDICTED_CORRECTNESS' : 'MASTERY_PROBABILITY',
        supports_incremental: true,
        supports_replay: true,
        supports_sync_hot_path: false,
      };
    },

    getSupportedEvidenceTypes() {
      return ['BINARY'];
    },

    async checkHealth() {
      const cfg = getAiServiceConfig();
      if (!cfg.baseUrl) {
        return {
          healthy: false,
          provider_code: providerCode,
          mode: 'EXTERNAL_AI_SERVICE',
          reason: 'AI_SERVICE_NOT_CONFIGURED',
        };
      }
      if (isCircuitOpen()) {
        return {
          healthy: false,
          provider_code: providerCode,
          mode: 'EXTERNAL_AI_SERVICE',
          reason: 'AI_SERVICE_CIRCUIT_OPEN',
        };
      }
      const t0 = Date.now();
      try {
        const res = await callAiService('/internal/v1/health', { method: 'GET' });
        return {
          healthy: res.status === 'ok',
          provider_code: providerCode,
          mode: 'EXTERNAL_AI_SERVICE',
          pytorch_version: res.pytorch_version || null,
          loaded_models_count: Number(res.loaded_models_count || 0),
          latency_ms: Math.max(0, Date.now() - t0),
        };
      } catch (err) {
        return {
          healthy: false,
          provider_code: providerCode,
          mode: 'EXTERNAL_AI_SERVICE',
          reason: err?.code || 'AI_SERVICE_UNREACHABLE',
        };
      }
    },

    validateCompatibility({ profileVersion, taxonomy, modelVersion, allowPartialKcCoverage = false }) {
      const base = validateCommonCompatibility({ provider: this, profileVersion, taxonomy, modelVersion });
      const supported = Array.isArray(modelVersion?.supported_kc_stable_keys) ? modelVersion.supported_kc_stable_keys : [];
      const isPartGranularity =
        modelVersion?.parameters?.granularity === 'EDNET_PART_GRANULARITY' ||
        (supported.length > 0 && supported.every((k) => /^TOEIC\.PART_[1-7]$/.test(k)));
      const reasons = base.reasons.filter(
        (r) => !(allowPartialKcCoverage && isPartGranularity && r.includes('không hỗ trợ bất kỳ đơn vị kiến thức nào'))
      );
      if (!resolveArtifactIdFromModel(modelVersion) && isDkt) {
        reasons.push('Mô hình DKT chưa gắn đường dẫn artifact checkpoint đã huấn luyện.');
      }
      if (isDkt) {
        if (supported.length > 0 && !allowPartialKcCoverage && base.supported_kc_coverage_pct < 100) {
          reasons.push(`Mô hình DKT mới bao phủ ${base.supported_kc_coverage_pct}% kiến thức của Hồ sơ (chỉ phù hợp Shadow Mode).`);
        }
      }
      return { ...base, compatible: reasons.length === 0, reasons };
    },

    async initStudentState({ modelVersion, studentId = '', scope = null } = {}) {
      const artifactId = resolveArtifactIdFromModel(modelVersion);
      if (!artifactId) {
        fail(422, 'MISSING_ARTIFACT_URI', 'Mô hình DKT chưa có mã artifact hợp lệ.');
      }
      const res = await callAiService('/internal/v1/state/init', {
        method: 'POST',
        body: {
          model_version_id: artifactId,
          student_ref: pseudonymizeStudentRef({
            deploymentKey: scope?.deploymentKey || 'default',
            tenantKey: scope?.tenantKey || 'default',
            studentId,
          }),
        },
      });
      const rawPreds = {};
      for (const p of res.initial_predictions || []) {
        if (p?.kc_key) rawPreds[p.kc_key] = p.raw_dkt_next_correctness ?? null;
      }
      return {
        provider_code: providerCode,
        model_version_id: modelVersion?.id || null,
        artifact_id: artifactId,
        hidden_state: res.state_payload?.hidden_state || null,
        kc_states: {},
        raw_predictions: rawPreds,
      };
    },

    async updateStateFromInteractions({ currentState, interactions = [], modelVersion, profileVersion = null, studentId = '', scope = null } = {}) {
      const artifactId = resolveArtifactIdFromModel(modelVersion);
      if (!artifactId) {
        fail(422, 'MISSING_ARTIFACT_URI', 'Mô hình DKT chưa có mã artifact hợp lệ.');
      }

      // Enforce strict zero cross-model hidden-state sharing
      const matchingState =
        currentState &&
        currentState.model_version_id === modelVersion?.id &&
        currentState.artifact_id === artifactId
          ? currentState
          : null;

      const { eligibleItems } = buildEligibleAiSequence(interactions, modelVersion, profileVersion);
      const binaryInteractions = eligibleItems
        .filter((x) => x.isBinaryEligible)
        .map((x) => ({
          kc_key: x.kcKey,
          is_correct: Number(x.inter.is_correct) === 1 ? 1 : 0,
        }));

      let hiddenState = matchingState?.hidden_state || null;
      let aiPredictions = [];

      if (binaryInteractions.length > 0 || !hiddenState) {
        const res = await callAiService('/internal/v1/state/update', {
          method: 'POST',
          body: {
            model_version_id: artifactId,
            state_payload: hiddenState
              ? {
                  provider_code: providerCode,
                  artifact_id: artifactId,
                  hidden_state: hiddenState,
                  kc_counts: {},
                }
              : null,
            interactions: binaryInteractions,
          },
        });
        hiddenState = res.new_state_payload?.hidden_state || null;
        aiPredictions = res.predictions || [];
      }

      const merged = mergeKcMetadataFromInteractions(matchingState?.kc_states || {}, eligibleItems, aiPredictions);
      return {
        state: {
          provider_code: providerCode,
          model_version_id: modelVersion?.id || matchingState?.model_version_id || null,
          artifact_id: artifactId,
          hidden_state: hiddenState,
          kc_states: merged.kcStates,
          raw_predictions:
            Object.keys(merged.rawPredsByKc).length > 0
              ? merged.rawPredsByKc
              : (matchingState?.raw_predictions || {}),
        },
        processed_count: interactions.length,
        eligible_count: binaryInteractions.length,
      };
    },

    async rebuildStateFromHistory({ interactions = [], modelVersion, profileVersion = null } = {}) {
      const artifactId = resolveArtifactIdFromModel(modelVersion);
      if (!artifactId) {
        fail(422, 'MISSING_ARTIFACT_URI', 'Mô hình DKT chưa có mã artifact hợp lệ.');
      }

      const { eligibleItems } = buildEligibleAiSequence(interactions, modelVersion, profileVersion);
      const binaryInteractions = eligibleItems
        .filter((x) => x.isBinaryEligible)
        .map((x) => ({
          kc_key: x.kcKey,
          is_correct: Number(x.inter.is_correct) === 1 ? 1 : 0,
        }));

      const res = await callAiService('/internal/v1/state/replay', {
        method: 'POST',
        body: {
          model_version_id: artifactId,
          interactions_ordered: binaryInteractions,
        },
      });
      const merged = mergeKcMetadataFromInteractions({}, eligibleItems, res.predictions || []);
      return {
        state: {
          provider_code: providerCode,
          model_version_id: modelVersion?.id || null,
          artifact_id: artifactId,
          hidden_state: res.new_state_payload?.hidden_state || null,
          kc_states: merged.kcStates,
          raw_predictions: merged.rawPredsByKc,
        },
        processed_count: interactions.length,
        eligible_count: binaryInteractions.length,
      };
    },

    predict({ state, profileVersion, modelVersion, targetKcStableKeys = [] } = {}) {
      const kcStates = state?.kc_states || {};
      const rawPredictions = state?.raw_predictions || {};
      const masteryPolicy = profileVersion?.mastery_policy || {};
      const keys =
        Array.isArray(targetKcStableKeys) && targetKcStableKeys.length > 0
          ? targetKcStableKeys
          : [...new Set([...Object.keys(kcStates), ...Object.keys(rawPredictions)])];

      const result = {};
      for (const kcKey of keys) {
        const s = kcStates[kcKey] || null;
        const eligCount = Number(s?.eligible_count || 0);
        const rawProb =
          s?.predicted_next_correctness !== undefined && s?.predicted_next_correctness !== null
            ? clamp01(s.predicted_next_correctness)
            : rawPredictions[kcKey] !== undefined && rawPredictions[kcKey] !== null
              ? clamp01(rawPredictions[kcKey])
              : null;

        const band = evaluateMasteryBand(eligCount > 0 ? rawProb : null, eligCount, masteryPolicy, this.output_metric_type);
        const observedRatio =
          eligCount > 0 && Number(s?.max_points_sum || 0) > 0
            ? round4(Number(s.earned_points_sum || 0) / Number(s.max_points_sum))
            : null;

        result[kcKey] = {
          kc_id: s?.kc_id || null,
          kc_stable_key: kcKey,
          metric_type: this.output_metric_type,
          metric_value: band.metric_value,
          prediction_status: band.prediction_status,
          mastery_level_code: band.mastery_level_code,
          preliminary_level_code: band.preliminary_level_code,
          eligible_evidence_count: eligCount,
          correct_evidence_count: Number(s?.correct_count || 0),
          total_interactions_count: Number(s?.total_count || 0),
          observed_score_ratio: observedRatio,
          secondary_diagnostics: {
            raw_dkt_next_correctness: rawProb !== null ? round4(rawProb) : null,
            artifact_id: state?.artifact_id || resolveArtifactIdFromModel(modelVersion) || null,
            is_calibrated: Boolean(modelVersion?.is_calibrated),
            license_scope: modelVersion?.license_scope || null,
          },
          last_interaction_id: s?.last_interaction_id || null,
          last_subject_class_id: s?.last_subject_class_id || null,
          last_occurred_at: s?.last_occurred_at || null,
        };
      }
      return result;
    },
  };
}
