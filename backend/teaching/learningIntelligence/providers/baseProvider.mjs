/**
 * Learning Intelligence — Base Provider Interface & Standardized Mastery Banding (§15.1, §15.3, §21).
 */

export const DEFAULT_MASTERY_LEVELS = Object.freeze([
  { code: 'NOT_MASTERED', label: 'Chưa thành thạo', max_exclusive: 0.4 },
  { code: 'DEVELOPING', label: 'Đang phát triển', max_exclusive: 0.6 },
  { code: 'BASIC', label: 'Đạt cơ bản', max_exclusive: 0.8 },
  { code: 'PROFICIENT', label: 'Thành thạo', max_exclusive: 0.9 },
  { code: 'ADVANCED', label: 'Thành thạo cao', max_exclusive: 1.01 },
]);

export function round4(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return null;
  return Math.round(Number(val) * 10000) / 10000;
}

export function clamp01(val) {
  const n = Number(val);
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function resolveBandCode(metricValue, levels = DEFAULT_MASTERY_LEVELS) {
  const sorted = Array.isArray(levels) && levels.length > 0 ? [...levels] : [...DEFAULT_MASTERY_LEVELS];
  sorted.sort((a, b) => Number(a.max_exclusive ?? 1.01) - Number(b.max_exclusive ?? 1.01));
  const v = clamp01(metricValue);
  for (const lv of sorted) {
    if (v < Number(lv.max_exclusive ?? 1.01)) {
      return lv.code;
    }
  }
  return sorted[sorted.length - 1]?.code || 'ADVANCED';
}

/**
 * Chuẩn hóa kết quả đầu ra theo chính sách Profile, phân biệt rạch ròi:
 *  - NO_EVIDENCE (`INSUFFICIENT_DATA`, `metric_value = null`, không trả 0%)
 *  - PRELIMINARY (đã có minh chứng sơ bộ nhưng chưa đủ `min_evidence_confident`)
 *  - CONFIDENT (đủ minh chứng kết luận mức thành thạo)
 */
export function evaluateMasteryBand(metricValue, eligibleCount, masteryPolicy = {}, metricType = null) {
  const n = Number(eligibleCount || 0);
  const minPrelim = Math.max(1, Number(masteryPolicy?.min_evidence_preliminary ?? 1));
  const minConfident = Math.max(
    minPrelim,
    Number(masteryPolicy?.min_evidence_confident ?? masteryPolicy?.min_evidence_count ?? 3)
  );
  const levels =
    (metricType && masteryPolicy?.levels_by_metric?.[metricType]) ||
    (Array.isArray(masteryPolicy?.levels) && masteryPolicy.levels.length > 0
      ? masteryPolicy.levels
      : DEFAULT_MASTERY_LEVELS);

  if (n <= 0 || metricValue === null || metricValue === undefined || Number.isNaN(Number(metricValue))) {
    return {
      metric_value: null,
      prediction_status: 'NO_EVIDENCE',
      mastery_level_code: 'INSUFFICIENT_DATA',
      preliminary_level_code: null,
    };
  }
  if (n < minPrelim) {
    return {
      metric_value: null,
      prediction_status: 'PRELIMINARY',
      mastery_level_code: 'INSUFFICIENT_DATA',
      preliminary_level_code: null,
    };
  }

  const clamped = round4(clamp01(metricValue));
  const band = resolveBandCode(clamped, levels);
  if (n < minConfident) {
    return {
      metric_value: clamped,
      prediction_status: 'PRELIMINARY',
      mastery_level_code: 'INSUFFICIENT_DATA',
      preliminary_level_code: band,
    };
  }

  return {
    metric_value: clamped,
    prediction_status: 'CONFIDENT',
    mastery_level_code: band,
    preliminary_level_code: band,
  };
}

export function validateCommonCompatibility({ provider, profileVersion, taxonomy, modelVersion }) {
  const reasons = [];
  if (!modelVersion) {
    return { compatible: false, reasons: ['Thiếu thông tin phiên bản mô hình.'], supported_kc_coverage_pct: 0 };
  }
  if (profileVersion?.profile_id && modelVersion.profile_id !== profileVersion.profile_id) {
    reasons.push('Mô hình không thuộc Hồ sơ đánh giá đang cấu hình.');
  }
  const targetTaxId = taxonomy?.id || profileVersion?.taxonomy_id;
  if (targetTaxId && modelVersion.taxonomy_id !== targetTaxId) {
    reasons.push('Mô hình sử dụng phiên bản Danh mục kiến thức không khớp với Hồ sơ.');
  }
  const compatVerIds = Array.isArray(modelVersion.compatible_profile_version_ids)
    ? modelVersion.compatible_profile_version_ids
    : [];
  if (compatVerIds.length > 0 && profileVersion?.id && !compatVerIds.includes(profileVersion.id)) {
    reasons.push('Phiên bản Hồ sơ hiện tại không nằm trong danh sách tương thích của mô hình.');
  }
  const allowedProviders = Array.isArray(profileVersion?.compatible_providers)
    ? profileVersion.compatible_providers
    : [];
  if (allowedProviders.length > 0 && !allowedProviders.includes(provider.provider_code)) {
    reasons.push(`Hồ sơ chưa bật khả năng tương thích với thuật toán ${provider.provider_code}.`);
  }

  const profileKeys = Array.isArray(profileVersion?.included_kc_stable_keys)
    ? profileVersion.included_kc_stable_keys
    : [];
  const supportedKeys = Array.isArray(modelVersion.supported_kc_stable_keys)
    ? modelVersion.supported_kc_stable_keys
    : [];
  let coveragePct = 100;
  if (supportedKeys.length > 0 && profileKeys.length > 0) {
    const supSet = new Set(supportedKeys);
    const covered = profileKeys.filter((k) => supSet.has(k));
    coveragePct = Math.round((covered.length / profileKeys.length) * 1000) / 10;
    if (covered.length === 0) {
      reasons.push('Mô hình không hỗ trợ bất kỳ đơn vị kiến thức nào trong phạm vi Hồ sơ.');
    }
  }

  const providerEv = new Set(provider.getSupportedEvidenceTypes());
  const modelEv = Array.isArray(modelVersion.supported_evidence_types)
    ? modelVersion.supported_evidence_types
    : ['BINARY'];
  const overlapEv = modelEv.filter((e) => providerEv.has(e));
  if (overlapEv.length === 0) {
    reasons.push('Loại minh chứng của mô hình không được Provider hỗ trợ.');
  }

  return {
    compatible: reasons.length === 0,
    reasons,
    supported_kc_coverage_pct: coveragePct,
    supported_evidence_types: overlapEv,
  };
}
