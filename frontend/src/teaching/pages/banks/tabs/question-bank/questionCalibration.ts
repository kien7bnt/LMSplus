import type { QuestionDifficulty } from '../../../../api';

export type CalibrationTone = 'neutral' | 'info' | 'success' | 'warning';
export type CalibrationFitDirection = 'INSUFFICIENT' | 'FIT' | 'EASIER' | 'HARDER';

/** Ngưỡng số lượt làm bài tối thiểu để đưa vào đợt đánh giá định cỡ câu hỏi */
export const MIN_CALIBRATION_REVIEW_RESPONSES = 50;

export interface QuestionCalibrationAssessment {
  responseCount: number;
  correctCount: number;
  correctRatePct: number | null;
  initialDifficultyLabel: string;
  observedLevelLabel: string | null;
  shortAssessment: string;
  fullAssessment: string;
  tone: CalibrationTone;
  isEligibleForReview: boolean;
  fitDirection: CalibrationFitDirection;
  shouldChange: boolean;
  recommendedDifficulty: QuestionDifficulty | null;
  recommendedDifficultyLabel: string | null;
  changeVerdict: string;
}

const INITIAL_DIFFICULTY_LABELS: Record<QuestionDifficulty, string> = {
  EASY: 'Dễ',
  MEDIUM: 'Trung bình',
  HARD: 'Khó',
  VERY_HARD: 'Rất khó',
};

function formatPct(pct: number): string {
  const rounded = Math.round(pct * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function getObservedLevelLabel(pct: number): string {
  if (pct >= 85) return 'Rất dễ';
  if (pct >= 70) return 'Dễ';
  if (pct >= 45) return 'Trung bình';
  if (pct >= 25) return 'Khó';
  return 'Rất khó';
}

function getObservedDifficultyBucket(pct: number): QuestionDifficulty {
  if (pct >= 70) return 'EASY';
  if (pct >= 45) return 'MEDIUM';
  if (pct >= 25) return 'HARD';
  return 'VERY_HARD';
}

/**
 * Đánh giá định cỡ câu hỏi dựa trên số lượt làm và tỷ lệ đúng thực tế.
 * Chỉ phục vụ hiển thị tham khảo và đánh giá, tuyệt đối không thay đổi nhãn độ khó ban đầu.
 */
export function evaluateQuestionCalibration(params: {
  difficulty?: QuestionDifficulty | string | null;
  responseCount?: number | null;
  correctCount?: number | null;
  actualDifficulty?: number | null;
}): QuestionCalibrationAssessment {
  const rawDiff = (params.difficulty || 'MEDIUM') as QuestionDifficulty;
  const initialDifficulty: QuestionDifficulty =
    rawDiff in INITIAL_DIFFICULTY_LABELS ? rawDiff : 'MEDIUM';
  const initialDifficultyLabel = INITIAL_DIFFICULTY_LABELS[initialDifficulty];

  const responseCount = Math.max(0, Number(params.responseCount || 0));
  const correctCount = Math.max(0, Number(params.correctCount || 0));
  const isEligibleForReview = responseCount >= MIN_CALIBRATION_REVIEW_RESPONSES;

  let correctRatePct: number | null = null;
  if (responseCount > 0) {
    if (params.actualDifficulty !== null && params.actualDifficulty !== undefined && !Number.isNaN(Number(params.actualDifficulty))) {
      correctRatePct = Math.round(Number(params.actualDifficulty) * 1000) / 10;
    } else {
      correctRatePct = Math.round((correctCount / responseCount) * 1000) / 10;
    }
  }

  if (responseCount === 0 || correctRatePct === null) {
    return {
      responseCount: 0,
      correctCount: 0,
      correctRatePct: null,
      initialDifficultyLabel,
      observedLevelLabel: null,
      shortAssessment: 'Chưa có dữ liệu',
      fullAssessment: `Chưa ghi nhận lượt làm bài thực tế. Nhãn độ khó ban đầu (${initialDifficultyLabel}) vẫn được giữ nguyên.`,
      tone: 'neutral',
      isEligibleForReview: false,
      fitDirection: 'INSUFFICIENT',
      shouldChange: false,
      recommendedDifficulty: null,
      recommendedDifficultyLabel: null,
      changeVerdict: 'Chưa đủ dữ liệu',
    };
  }

  const pctStr = formatPct(correctRatePct);
  const observedLevelLabel = getObservedLevelLabel(correctRatePct);

  if (responseCount < 5) {
    return {
      responseCount,
      correctCount,
      correctRatePct,
      initialDifficultyLabel,
      observedLevelLabel,
      shortAssessment: 'Cần thêm lượt',
      fullAssessment: `Mới có ${responseCount} lượt làm bài (tỷ lệ đúng ${pctStr}%, mức tham khảo: ${observedLevelLabel}). Cỡ mẫu còn ít để kết luận ổn định; giữ nguyên nhãn độ khó ban đầu (${initialDifficultyLabel}).`,
      tone: 'info',
      isEligibleForReview: false,
      fitDirection: 'INSUFFICIENT',
      shouldChange: false,
      recommendedDifficulty: null,
      recommendedDifficultyLabel: null,
      changeVerdict: 'Chưa đủ dữ liệu',
    };
  }

  // So sánh tỷ lệ đúng thực tế với dải tham chiếu của nhãn độ khó ban đầu (không chuyển nhãn)
  let fitDirection: 'FIT' | 'EASIER' | 'HARDER' = 'FIT';
  if (initialDifficulty === 'EASY') {
    if (correctRatePct < 70) fitDirection = 'HARDER';
  } else if (initialDifficulty === 'MEDIUM') {
    if (correctRatePct >= 75) fitDirection = 'EASIER';
    else if (correctRatePct < 45) fitDirection = 'HARDER';
  } else if (initialDifficulty === 'HARD') {
    if (correctRatePct >= 55) fitDirection = 'EASIER';
    else if (correctRatePct < 20) fitDirection = 'HARDER';
  } else if (initialDifficulty === 'VERY_HARD') {
    if (correctRatePct >= 35) fitDirection = 'EASIER';
  }

  if (fitDirection === 'FIT') {
    return {
      responseCount,
      correctCount,
      correctRatePct,
      initialDifficultyLabel,
      observedLevelLabel,
      shortAssessment: 'Phù hợp nhãn gốc',
      fullAssessment: `Qua ${responseCount} lượt làm bài với tỷ lệ đúng ${pctStr}% (mức thực tế: ${observedLevelLabel}), câu hỏi phù hợp với nhãn độ khó ban đầu (${initialDifficultyLabel}).`,
      tone: 'success',
      isEligibleForReview,
      fitDirection: 'FIT',
      shouldChange: false,
      recommendedDifficulty: null,
      recommendedDifficultyLabel: null,
      changeVerdict: 'Không cần đổi',
    };
  }

  const bucket = getObservedDifficultyBucket(correctRatePct);
  const recommendedDifficulty = bucket !== initialDifficulty ? bucket : null;
  const recommendedDifficultyLabel = recommendedDifficulty
    ? INITIAL_DIFFICULTY_LABELS[recommendedDifficulty]
    : null;

  if (fitDirection === 'EASIER') {
    return {
      responseCount,
      correctCount,
      correctRatePct,
      initialDifficultyLabel,
      observedLevelLabel,
      shortAssessment: 'Thực tế dễ hơn',
      fullAssessment: `Qua ${responseCount} lượt làm bài, tỷ lệ đúng đạt ${pctStr}% (mức thực tế: ${observedLevelLabel}) — dễ hơn so với nhãn độ khó ban đầu (${initialDifficultyLabel}). Đề xuất rà soát phương án nhiễu nếu cần; hệ thống không tự chuyển đổi nhãn ban đầu.`,
      tone: 'warning',
      isEligibleForReview,
      fitDirection: 'EASIER',
      shouldChange: true,
      recommendedDifficulty,
      recommendedDifficultyLabel,
      changeVerdict: recommendedDifficultyLabel
        ? `Nên hạ → ${recommendedDifficultyLabel}`
        : 'Nên xem xét hạ mức',
    };
  }

  return {
    responseCount,
    correctCount,
    correctRatePct,
    initialDifficultyLabel,
    observedLevelLabel,
    shortAssessment: 'Thực tế khó hơn',
    fullAssessment: `Qua ${responseCount} lượt làm bài, tỷ lệ đúng chỉ đạt ${pctStr}% (mức thực tế: ${observedLevelLabel}) — khó hơn so với nhãn độ khó ban đầu (${initialDifficultyLabel}). Đề xuất kiểm tra lại độ rõ đề bài/đáp án; hệ thống không tự chuyển đổi nhãn ban đầu.`,
    tone: 'warning',
    isEligibleForReview,
    fitDirection: 'HARDER',
    shouldChange: true,
    recommendedDifficulty,
    recommendedDifficultyLabel,
    changeVerdict: recommendedDifficultyLabel
      ? `Nên tăng → ${recommendedDifficultyLabel}`
      : 'Nên xem xét tăng mức',
  };
}
