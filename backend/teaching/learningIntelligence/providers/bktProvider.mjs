/**
 * Learning Intelligence — Bayesian Knowledge Tracing (BKT) Provider (Node.js ESM).
 *
 * Công thức BKT mở rộng chống bão hòa trần:
 *  - Tham số: P(L0)=p_init, P(T)=p_learn, P(G)=p_guess, P(S)=p_slip,
 *             p_forget (suy giảm nhẹ), max_prior (trần tiên nghiệm), learn_on_incorrect_scale (giảm tốc P(T) khi sai)
 *  - Giới hạn tiên nghiệm: P_prior = min(max_prior, P(L_{t-1}))
 *  - Cập nhật hậu nghiệm Bayes theo quan sát Y_t ∈ {0, 1}:
 *      Y_t = 1: P(L_t | Y_t=1) = P_prior*(1 - S) / [ P_prior*(1 - S) + (1 - P_prior)*G ]
 *      Y_t = 0: P(L_t | Y_t=0) = P_prior*S / [ P_prior*S + (1 - P_prior)*(1 - G) ]
 *  - Chuyển trạng thái tiếp thu kiến thức:
 *      P_eff(T) = (Y_t === 1) ? P(T) : P(T) * learn_on_incorrect_scale
 *      P(L_t) = P(L_t | Y_t)*(1 - p_forget) + (1 - P(L_t | Y_t)) * P_eff(T)
 *  - Chỉ số chẩn đoán phụ: P(correct_{t+1}) = P(L_t)*(1 - S) + (1 - P(L_t))*G
 *
 * Lưu ý minh bạch học thuật:
 *  - Bộ tham số mặc định (0.20, 0.06, 0.25, 0.15, p_forget=0.03, max_prior=0.95, learn_on_incorrect_scale=0.25)
 *    được hiệu chỉnh hợp lý cho trắc nghiệm 4 lựa chọn (chưa hiệu chỉnh thực nghiệm từ dữ liệu riêng).
 *  - Các model chỉ truyền bộ 4 tham số cổ điển {p_init, p_learn, p_guess, p_slip} vẫn giữ nguyên hành vi 4-tuple chuẩn.
 *  - Chỉ nhận minh chứng `BINARY` hợp lệ (`ELIGIBLE`, `MAPPED`, `GRADED`, `is_correct ∈ {0,1}`).
 *  - Khi `eligible_count === 0`, luôn trả `metric_value = null` (`NO_EVIDENCE` / `INSUFFICIENT_DATA`).
 */

import { fail } from '../../http.mjs';
import { clamp01, evaluateMasteryBand, round4, validateCommonCompatibility } from './baseProvider.mjs';

export const DEFAULT_BKT_PARAMS = Object.freeze({
  p_init: 0.2,
  p_learn: 0.06,
  p_guess: 0.25,
  p_slip: 0.15,
  p_forget: 0.03,
  max_prior: 0.95,
  learn_on_incorrect_scale: 0.25,
});

function hasExplicitClassicFourTupleOnly(src) {
  return Boolean(
    src &&
      (src.p_init !== undefined || src.p_learn !== undefined || src.p_guess !== undefined || src.p_slip !== undefined) &&
      src.p_forget === undefined &&
      src.max_prior === undefined &&
      src.learn_on_incorrect_scale === undefined
  );
}

function validateParamTuple(raw, contextLabel = 'BKT') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const isClassicFourTuple = hasExplicitClassicFourTupleOnly(src);
  const pInit = Number(src.p_init ?? DEFAULT_BKT_PARAMS.p_init);
  const pLearn = Number(src.p_learn ?? DEFAULT_BKT_PARAMS.p_learn);
  const pGuess = Number(src.p_guess ?? DEFAULT_BKT_PARAMS.p_guess);
  const pSlip = Number(src.p_slip ?? DEFAULT_BKT_PARAMS.p_slip);
  const pForget = Number(src.p_forget ?? (isClassicFourTuple ? 0 : DEFAULT_BKT_PARAMS.p_forget));
  const maxPrior = Number(src.max_prior ?? (isClassicFourTuple ? 1 : DEFAULT_BKT_PARAMS.max_prior));
  const learnOnIncorrectScale = Number(
    src.learn_on_incorrect_scale ?? (isClassicFourTuple ? 1 : DEFAULT_BKT_PARAMS.learn_on_incorrect_scale)
  );

  const checkOpenProb = (val, field) => {
    if (!Number.isFinite(val) || val < 0.001 || val > 0.999) {
      fail(422, 'BKT_INVALID_PARAMETERS', `Tham số ${field} (${contextLabel}) phải nằm trong khoảng 0.001 đến 0.999.`);
    }
  };
  checkOpenProb(pInit, 'p_init');
  if (!Number.isFinite(pLearn) || pLearn < 0 || pLearn > 0.999) {
    fail(422, 'BKT_INVALID_PARAMETERS', `Tham số p_learn (${contextLabel}) phải nằm trong khoảng 0 đến 0.999.`);
  }
  checkOpenProb(pGuess, 'p_guess');
  checkOpenProb(pSlip, 'p_slip');
  if (pGuess + pSlip >= 1) {
    fail(
      422,
      'BKT_INVALID_PARAMETERS',
      `Ràng buộc nhận dạng BKT không hợp lệ (${contextLabel}): p_guess + p_slip phải nhỏ hơn 1.0.`
    );
  }
  if (!Number.isFinite(pForget) || pForget < 0 || pForget > 0.5) {
    fail(422, 'BKT_INVALID_PARAMETERS', `Tham số p_forget (${contextLabel}) phải nằm trong khoảng 0 đến 0.5.`);
  }
  if (!Number.isFinite(maxPrior) || maxPrior < 0.5 || maxPrior > 1.0) {
    fail(422, 'BKT_INVALID_PARAMETERS', `Tham số max_prior (${contextLabel}) phải nằm trong khoảng 0.5 đến 1.0.`);
  }
  if (!Number.isFinite(learnOnIncorrectScale) || learnOnIncorrectScale < 0 || learnOnIncorrectScale > 1.0) {
    fail(
      422,
      'BKT_INVALID_PARAMETERS',
      `Tham số learn_on_incorrect_scale (${contextLabel}) phải nằm trong khoảng 0 đến 1.0.`
    );
  }
  return {
    p_init: pInit,
    p_learn: pLearn,
    p_guess: pGuess,
    p_slip: pSlip,
    p_forget: pForget,
    max_prior: maxPrior,
    learn_on_incorrect_scale: learnOnIncorrectScale,
  };
}

export function validateBktParameters(rawParams = {}) {
  const src = rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams) ? rawParams : {};
  const base = validateParamTuple(src, 'mặc định');

  const groupOverrides = {};
  if (src.group_overrides && typeof src.group_overrides === 'object' && !Array.isArray(src.group_overrides)) {
    for (const [gk, gv] of Object.entries(src.group_overrides)) {
      if (!gk) continue;
      groupOverrides[String(gk)] = validateParamTuple({ ...base, ...(gv || {}) }, `nhóm ${gk}`);
    }
  }
  const kcOverrides = {};
  if (src.kc_overrides && typeof src.kc_overrides === 'object' && !Array.isArray(src.kc_overrides)) {
    for (const [kk, kv] of Object.entries(src.kc_overrides)) {
      if (!kk) continue;
      kcOverrides[String(kk)] = validateParamTuple({ ...base, ...(kv || {}) }, `kiến thức ${kk}`);
    }
  }

  return {
    ...base,
    group_overrides: groupOverrides,
    kc_overrides: kcOverrides,
    is_calibrated: Boolean(src.is_calibrated),
    parameter_origin: src.is_calibrated
      ? (src.parameter_origin || 'CALIBRATED')
      : (src.parameter_origin || 'RECALIBRATED_MCQ4_DEFAULT'),
    calibration_note:
      typeof src.calibration_note === 'string' && src.calibration_note.trim()
        ? src.calibration_note.trim()
        : 'Tham số BKT khởi tạo hiệu chỉnh cho trắc nghiệm 4 lựa chọn (chưa hiệu chỉnh thực nghiệm trên dữ liệu thật).',
  };
}

export function resolveKcBktParams(modelParams, kcStableKey, groupStableKey = null) {
  const safe = modelParams && typeof modelParams === 'object' ? modelParams : DEFAULT_BKT_PARAMS;
  let picked = safe;
  if (kcStableKey && safe.kc_overrides?.[kcStableKey]) {
    picked = { ...safe, ...safe.kc_overrides[kcStableKey] };
  } else if (groupStableKey && safe.group_overrides?.[groupStableKey]) {
    picked = { ...safe, ...safe.group_overrides[groupStableKey] };
  }
  const isClassicFourTuple = hasExplicitClassicFourTupleOnly(picked);
  return {
    p_init: Number(picked.p_init ?? DEFAULT_BKT_PARAMS.p_init),
    p_learn: Number(picked.p_learn ?? DEFAULT_BKT_PARAMS.p_learn),
    p_guess: Number(picked.p_guess ?? DEFAULT_BKT_PARAMS.p_guess),
    p_slip: Number(picked.p_slip ?? DEFAULT_BKT_PARAMS.p_slip),
    p_forget: Number(picked.p_forget ?? (isClassicFourTuple ? 0 : DEFAULT_BKT_PARAMS.p_forget)),
    max_prior: Number(picked.max_prior ?? (isClassicFourTuple ? 1 : DEFAULT_BKT_PARAMS.max_prior)),
    learn_on_incorrect_scale: Number(
      picked.learn_on_incorrect_scale ?? (isClassicFourTuple ? 1 : DEFAULT_BKT_PARAMS.learn_on_incorrect_scale)
    ),
  };
}

export function applyBktStep(pPrev, isCorrect, params) {
  const maxPrior = params.max_prior !== undefined ? clamp01(Number(params.max_prior)) : 1;
  const pForget = params.p_forget !== undefined ? clamp01(Number(params.p_forget)) : 0;
  const incorrectScale = params.learn_on_incorrect_scale !== undefined ? clamp01(Number(params.learn_on_incorrect_scale)) : 1;
  const prior = Math.min(maxPrior, clamp01(pPrev));
  const { p_learn: pLearn, p_guess: pGuess, p_slip: pSlip } = params;

  let posterior;
  if (Number(isCorrect) === 1) {
    const num = prior * (1 - pSlip);
    const den = num + (1 - prior) * pGuess;
    posterior = den > 0 ? num / den : prior;
  } else {
    const num = prior * pSlip;
    const den = num + (1 - prior) * (1 - pGuess);
    posterior = den > 0 ? num / den : prior;
  }

  const effLearn = Number(isCorrect) === 1 ? pLearn : pLearn * incorrectScale;
  const pKnown = clamp01(posterior * (1 - pForget) + (1 - posterior) * effLearn);
  const predictedNextCorrectness = clamp01(pKnown * (1 - pSlip) + (1 - pKnown) * pGuess);
  return {
    posterior: clamp01(posterior),
    p_known: pKnown,
    predicted_next_correctness: predictedNextCorrectness,
  };
}

export function createBktProvider() {
  return {
    provider_code: 'BKT',
    output_metric_type: 'MASTERY_PROBABILITY',

    getProviderInfo() {
      return {
        provider_code: 'BKT',
        name: 'Bayesian Knowledge Tracing (BKT)',
        description:
          'Ước lượng xác suất thành thạo tiềm ẩn P(L_t) theo chuỗi tương tác đúng/sai. Dùng bộ tham số khởi tạo giả định khi chưa hiệu chỉnh.',
        runtime: 'NODE_ESM_LOCAL',
        output_metric_type: 'MASTERY_PROBABILITY',
        supports_incremental: true,
        supports_replay: true,
      };
    },

    getSupportedEvidenceTypes() {
      return ['BINARY'];
    },

    async checkHealth() {
      return {
        healthy: true,
        provider_code: 'BKT',
        mode: 'IN_PROCESS',
        latency_ms: 0,
      };
    },

    validateCompatibility({ profileVersion, taxonomy, modelVersion }) {
      return validateCommonCompatibility({ provider: this, profileVersion, taxonomy, modelVersion });
    },

    initStudentState({ modelVersion } = {}) {
      return {
        provider_code: 'BKT',
        model_version_id: modelVersion?.id || null,
        kc_states: {},
      };
    },

    updateStateFromInteractions({ currentState, interactions = [], modelVersion, kcGroupByStableKey = new Map() }) {
      const nextState = {
        provider_code: 'BKT',
        model_version_id: modelVersion?.id || currentState?.model_version_id || null,
        kc_states: { ...(currentState?.kc_states || {}) },
      };
      const modelParams = modelVersion?.parameters || DEFAULT_BKT_PARAMS;
      const supportedSet =
        Array.isArray(modelVersion?.supported_kc_stable_keys) && modelVersion.supported_kc_stable_keys.length > 0
          ? new Set(modelVersion.supported_kc_stable_keys)
          : null;

      let processedCount = 0;
      let eligibleCount = 0;

      for (const inter of interactions) {
        processedCount += 1;
        if (!inter || inter.mapping_status !== 'MAPPED' || !inter.primary_kc_stable_key) continue;
        const kcKey = inter.primary_kc_stable_key;
        if (supportedSet && !supportedSet.has(kcKey)) continue;

        const prev = nextState.kc_states[kcKey] || {
          kc_id: inter.primary_kc_id || null,
          kc_stable_key: kcKey,
          p_known: null,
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

        const updated = { ...prev, kc_id: inter.primary_kc_id || prev.kc_id, total_count: Number(prev.total_count || 0) + 1 };

        const isBinaryEligible =
          inter.policy_eligibility === 'ELIGIBLE' &&
          inter.grading_status === 'GRADED' &&
          inter.evidence_type === 'BINARY' &&
          (Number(inter.is_correct) === 0 || Number(inter.is_correct) === 1) &&
          inter.is_correct !== null &&
          inter.is_correct !== undefined;

        if (isBinaryEligible) {
          const groupKey = kcGroupByStableKey.get(kcKey) || null;
          const kcParams = resolveKcBktParams(modelParams, kcKey, groupKey);
          const pPrev = updated.eligible_count === 0 ? kcParams.p_init : Number(updated.p_known ?? kcParams.p_init);
          const step = applyBktStep(pPrev, Number(inter.is_correct), kcParams);
          const maxPts = Number(inter.max_points) > 0 ? Number(inter.max_points) : 1;
          const earnedPts =
            inter.earned_points !== null && inter.earned_points !== undefined
              ? Math.max(0, Number(inter.earned_points))
              : Number(inter.is_correct) === 1
                ? maxPts
                : 0;

          updated.p_known = step.p_known;
          updated.predicted_next_correctness = step.predicted_next_correctness;
          updated.eligible_count = Number(updated.eligible_count || 0) + 1;
          updated.correct_count = Number(updated.correct_count || 0) + (Number(inter.is_correct) === 1 ? 1 : 0);
          updated.earned_points_sum = Number(updated.earned_points_sum || 0) + earnedPts;
          updated.max_points_sum = Number(updated.max_points_sum || 0) + maxPts;
          updated.last_interaction_id = inter.id || updated.last_interaction_id;
          updated.last_subject_class_id = inter.subject_class_id || updated.last_subject_class_id;
          updated.last_occurred_at = inter.occurred_at || updated.last_occurred_at;
          eligibleCount += 1;
        }

        nextState.kc_states[kcKey] = updated;
      }

      return { state: nextState, processed_count: processedCount, eligible_count: eligibleCount };
    },

    predict({ state, profileVersion, modelVersion, targetKcStableKeys = null, kcGroupByStableKey = new Map() }) {
      const masteryPolicy = profileVersion?.mastery_policy || {};
      const modelParams = modelVersion?.parameters || DEFAULT_BKT_PARAMS;
      const isCalibrated = Boolean(modelVersion?.is_calibrated || modelParams?.is_calibrated);
      const keys = targetKcStableKeys || Object.keys(state?.kc_states || {});
      const predictions = {};

      for (const kcKey of keys) {
        const entry = state?.kc_states?.[kcKey] || null;
        const elig = Number(entry?.eligible_count || 0);
        const total = Number(entry?.total_count || 0);
        const correct = Number(entry?.correct_count || 0);
        const rawPKnown = elig > 0 ? entry?.p_known : null;
        const band = evaluateMasteryBand(rawPKnown, elig, masteryPolicy, 'MASTERY_PROBABILITY');
        const obsRatio =
          elig > 0
            ? Number(entry?.max_points_sum || 0) > 0
              ? round4(Number(entry.earned_points_sum || 0) / Number(entry.max_points_sum))
              : round4(correct / elig)
            : null;
        const groupKey = kcGroupByStableKey.get(kcKey) || null;
        const kcParams = resolveKcBktParams(modelParams, kcKey, groupKey);

        predictions[kcKey] = {
          kc_stable_key: kcKey,
          kc_id: entry?.kc_id || null,
          metric_type: 'MASTERY_PROBABILITY',
          metric_value: band.metric_value,
          prediction_status: band.prediction_status,
          mastery_level_code: band.mastery_level_code,
          preliminary_level_code: band.preliminary_level_code,
          eligible_evidence_count: elig,
          correct_evidence_count: correct,
          total_interactions_count: total,
          observed_score_ratio: obsRatio,
          secondary_diagnostics: {
            predicted_next_correctness: elig > 0 ? round4(entry?.predicted_next_correctness) : null,
            prior_p_init: kcParams.p_init,
            p_learn: kcParams.p_learn,
            p_guess: kcParams.p_guess,
            p_slip: kcParams.p_slip,
            is_calibrated: isCalibrated,
            parameter_origin: isCalibrated ? 'CALIBRATED' : 'ASSUMED_DEFAULT',
          },
          last_interaction_id: entry?.last_interaction_id || null,
          last_subject_class_id: entry?.last_subject_class_id || null,
          last_occurred_at: entry?.last_occurred_at || null,
        };
      }
      return predictions;
    },

    rebuildStateFromHistory({ interactions = [], modelVersion, kcGroupByStableKey }) {
      const init = this.initStudentState({ modelVersion });
      return this.updateStateFromInteractions({
        currentState: init,
        interactions,
        modelVersion,
        kcGroupByStableKey,
      });
    },
  };
}
