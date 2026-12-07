import { CohortStatus } from '../../api';
import { fmtDate, todayVn } from '../../ui';
import { SelectOption } from '../../components/SearchableSelect';

export const COHORT_STATUS_OPTIONS: SelectOption[] = [
  { value: '', label: 'Đang sử dụng (trừ lưu trữ)' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'ACTIVE', label: 'Đang đào tạo' },
  { value: 'COMPLETED', label: 'Đã hoàn thành' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ' },
  { value: 'ALL', label: 'Tất cả trạng thái' },
];

export const COHORT_SORT_OPTIONS: SelectOption[] = [
  { value: 'updated_desc', label: 'Thứ tự mới nhất' },
  { value: 'updated_asc', label: 'Thứ tự cũ nhất' },
  { value: 'title_asc', label: 'Thứ tự A → Z' },
];

export const DELIVERY_MODE_OPTIONS: SelectOption[] = [
  { value: 'HYBRID', label: 'Kết hợp (Hybrid)' },
  { value: 'OFFLINE', label: 'Trực tiếp' },
  { value: 'ONLINE', label: 'Trực tuyến' },
];

export const CLASS_STATUS_OPTIONS: SelectOption[] = [
  { value: 'DRAFT', label: 'Nháp' },
  { value: 'UPCOMING', label: 'Sắp diễn ra' },
  { value: 'ACTIVE', label: 'Đang học' },
  { value: 'COMPLETED', label: 'Đã kết thúc' },
  { value: 'CANCELLED', label: 'Đã hủy' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ' },
];

export const COHORT_STATUS_LABELS: Record<CohortStatus, string> = {
  DRAFT: 'Bản nháp',
  ACTIVE: 'Đang đào tạo',
  COMPLETED: 'Đã hoàn thành',
  ARCHIVED: 'Đã lưu trữ',
};

export function getCohortTransitionState(status: CohortStatus, startDate: string | null, endDate: string | null) {
  const today = todayVn();
  const canStart = status === 'DRAFT' && Boolean(startDate) && today >= String(startDate);
  const startBlockedReason =
    status !== 'DRAFT'
      ? ''
      : !startDate
        ? 'Cần thiết lập ngày bắt đầu trước khi chuyển sang Đang đào tạo.'
        : today < startDate
          ? `Chỉ chuyển sang Đang đào tạo khi đến ngày bắt đầu (${fmtDate(startDate)}).`
          : '';

  const canComplete = status === 'ACTIVE' && Boolean(endDate) && today >= String(endDate);
  const completeBlockedReason =
    status !== 'ACTIVE'
      ? ''
      : !endDate
        ? 'Cần thiết lập ngày kết thúc trước khi chuyển sang Hoàn thành.'
        : today < endDate
          ? `Chỉ chuyển sang Hoàn thành khi kết thúc khóa học (${fmtDate(endDate)}).`
          : '';

  return { today, canStart, startBlockedReason, canComplete, completeBlockedReason };
}
