export const STAGE_TYPE_LABELS: Record<'PHASE' | 'SEMESTER' | 'CUSTOM', string> = {
  PHASE: 'Giai đoạn',
  SEMESTER: 'Học kỳ',
  CUSTOM: 'Tùy chỉnh',
};

export const STAGE_TYPE_OPTIONS = [
  { value: 'PHASE', label: 'Giai đoạn' },
  { value: 'SEMESTER', label: 'Học kỳ' },
  { value: 'CUSTOM', label: 'Tùy chỉnh' },
];

export const formatVndInput = (val: number): string => {
  if (!Number.isFinite(val) || val <= 0) return '';
  return String(Math.round(val)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

export const parseVndInput = (raw: string): number => {
  const digits = raw.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};
