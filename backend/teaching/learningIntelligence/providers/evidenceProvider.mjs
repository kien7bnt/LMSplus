/**
 * Learning Intelligence — Evidence-Based Scoring Provider (Node.js ESM).
 *
 * Tính trực tiếp chỉ số quan sát (`OBSERVED_SCORE`) = Tổng điểm đạt / Tổng điểm tối đa
 * trên các tương tác hợp lệ (`ELIGIBLE`, `MAPPED`, `GRADED`, hỗ trợ `BINARY` và `SCORE`).
 * Không gán 0% cho kiến thức chưa có minh chứng (`eligible_count = 0 => metric_value = null`).
 */

import { evaluateMasteryBand, round4, validateCommonCompatibility } from './baseProvider.mjs';

export function createEvidenceProvider() {
  return {
    provider_code: 'EVIDENCE',
    output_metric_type: 'OBSERVED_SCORE',

    getProviderInfo() {
      return {
        provider_code: 'EVIDENCE',
        name: 'Tổng hợp minh chứng trực tiếp (Evidence-based Scoring)',
        description:
          'Tính tỷ lệ điểm đạt được trên điểm tối đa từ các nguồn bài tập, quiz và bài kiểm tra hợp lệ.',
        runtime: 'NODE_ESM_LOCAL',
        output_metric_type: 'OBSERVED_SCORE',
        supports_incremental: true,
        supports_replay: true,
      };
    },

    getSupportedEvidenceTypes() {
      return ['BINARY', 'SCORE'];
    },

    async checkHealth() {
      return {
        healthy: true,
        provider_code: 'EVIDENCE',
        mode: 'IN_PROCESS',
        latency_ms: 0,
      };
    },

    validateCompatibility({ profileVersion, taxonomy, modelVersion }) {
      return validateCommonCompatibility({ provider: this, profileVersion, taxonomy, modelVersion });
    },

    initStudentState({ modelVersion } = {}) {
      return {
        provider_code: 'EVIDENCE',
        model_version_id: modelVersion?.id || null,
        kc_states: {},
      };
    },

    updateStateFromInteractions({ currentState, interactions = [], modelVersion }) {
      const nextState = {
        provider_code: 'EVIDENCE',
        model_version_id: modelVersion?.id || currentState?.model_version_id || null,
        kc_states: { ...(currentState?.kc_states || {}) },
      };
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
          eligible_count: 0,
          correct_count: 0,
          total_count: 0,
          earned_points_sum: 0,
          max_points_sum: 0,
          last_interaction_id: null,
          last_subject_class_id: null,
          last_occurred_at: null,
        };
        const updated = { ...prev, kc_id: inter.primary_kc_id || prev.kc_id, total_count: Number(prev.total_count || 0) + 1 };

        const isEligible =
          inter.policy_eligibility === 'ELIGIBLE' &&
          inter.grading_status === 'GRADED' &&
          (inter.evidence_type === 'BINARY' || inter.evidence_type === 'SCORE');

        if (isEligible) {
          let maxPts = Number(inter.max_points);
          let earnedPts =
            inter.earned_points !== null && inter.earned_points !== undefined ? Number(inter.earned_points) : NaN;
          if (!Number.isFinite(maxPts) || maxPts <= 0) {
            maxPts = 1;
            earnedPts = Number(inter.is_correct) === 1 ? 1 : 0;
          } else if (!Number.isFinite(earnedPts)) {
            earnedPts = Number(inter.is_correct) === 1 ? maxPts : 0;
          }
          earnedPts = Math.max(0, Math.min(maxPts, earnedPts));
          const isPass = inter.is_correct !== null && inter.is_correct !== undefined ? Number(inter.is_correct) === 1 : earnedPts >= maxPts * 0.5;

          updated.eligible_count = Number(updated.eligible_count || 0) + 1;
          updated.correct_count = Number(updated.correct_count || 0) + (isPass ? 1 : 0);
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

    predict({ state, profileVersion, targetKcStableKeys = null }) {
      const masteryPolicy = profileVersion?.mastery_policy || {};
      const keys = targetKcStableKeys || Object.keys(state?.kc_states || {});
      const predictions = {};

      for (const kcKey of keys) {
        const entry = state?.kc_states?.[kcKey] || null;
        const elig = Number(entry?.eligible_count || 0);
        const total = Number(entry?.total_count || 0);
        const correct = Number(entry?.correct_count || 0);
        const maxSum = Number(entry?.max_points_sum || 0);
        const earnedSum = Number(entry?.earned_points_sum || 0);
        const rawScore = elig > 0 ? (maxSum > 0 ? earnedSum / maxSum : correct / elig) : null;
        const band = evaluateMasteryBand(rawScore, elig, masteryPolicy, 'OBSERVED_SCORE');

        predictions[kcKey] = {
          kc_stable_key: kcKey,
          kc_id: entry?.kc_id || null,
          metric_type: 'OBSERVED_SCORE',
          metric_value: band.metric_value,
          prediction_status: band.prediction_status,
          mastery_level_code: band.mastery_level_code,
          preliminary_level_code: band.preliminary_level_code,
          eligible_evidence_count: elig,
          correct_evidence_count: correct,
          total_interactions_count: total,
          observed_score_ratio: rawScore !== null ? round4(rawScore) : null,
          secondary_diagnostics: {
            earned_points_sum: Math.round(earnedSum * 1000) / 1000,
            max_points_sum: Math.round(maxSum * 1000) / 1000,
            is_calibrated: true,
            parameter_origin: 'DIRECT_OBSERVATION',
          },
          last_interaction_id: entry?.last_interaction_id || null,
          last_subject_class_id: entry?.last_subject_class_id || null,
          last_occurred_at: entry?.last_occurred_at || null,
        };
      }
      return predictions;
    },

    rebuildStateFromHistory({ interactions = [], modelVersion }) {
      const init = this.initStudentState({ modelVersion });
      return this.updateStateFromInteractions({ currentState: init, interactions, modelVersion });
    },
  };
}
