import React, { useMemo, useState } from 'react';
import {
  CourseOutcomeItem,
  OutcomeResultStatus,
  masterApi,
} from '../api';
import { SearchInput, Tone, useAsync } from '../ui';

const STATUS_META: Record<OutcomeResultStatus, { label: string; tone: 'success' | 'danger' | 'warning' | 'muted' }> = {
  PASSED: { label: 'Đạt', tone: 'success' },
  FAILED: { label: 'Chưa đạt', tone: 'danger' },
  INSUFFICIENT_DATA: { label: 'Chưa đủ dữ liệu', tone: 'warning' },
  NOT_EVALUATED: { label: 'Chưa đánh giá', tone: 'muted' },
};

export function outcomeStatusText(status: OutcomeResultStatus | string | null | undefined): string {
  const key = (status || 'NOT_EVALUATED') as OutcomeResultStatus;
  return STATUS_META[key]?.label || 'Chưa đánh giá';
}

/** Chuẩn hóa mã hiển thị chuẩn đầu ra (chuyển dữ liệu cũ PLO1/CLO1 -> CĐR01 trên UI). */
export function formatOutcomeCode(code: string | null | undefined): string {
  const raw = String(code || '').trim();
  if (!raw) return 'CĐR';
  const m = raw.match(/^(?:PLO|CLO|CDR|CĐR)[-_ ]*0*(\d+)(.*)$/i);
  if (m) {
    const num = m[1].padStart(2, '0');
    const suffix = (m[2] || '').trim();
    return `CĐR${num}${suffix}`;
  }
  return raw.replace(/\b(?:PLO|CLO)\b/gi, 'CĐR');
}

/** Loại bỏ từ khóa PLO/CLO cũ nếu xuất hiện trong tên/nhãn hiển thị. */
export function formatOutcomeLabel(text: string | null | undefined): string {
  return String(text || '')
    .replace(/\b(?:PLO|CLO)[-_ ]*0*(\d+)\b/gi, (_, d: string) => `CĐR${d.padStart(2, '0')}`)
    .replace(/\b(?:PLO|CLO)\b/gi, 'CĐR');
}

export const OutcomeStatusPill: React.FC<{
  status: OutcomeResultStatus | string | null | undefined;
  pct?: number | null;
  drift?: boolean;
}> = ({ status, pct, drift }) => {
  const key = (status || 'NOT_EVALUATED') as OutcomeResultStatus;
  const meta = STATUS_META[key] || STATUS_META.NOT_EVALUATED;
  const pctText = pct !== null && pct !== undefined ? `${pct}% — ` : '';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
      <Tone tone={meta.tone}>
        <span className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>{pctText}{meta.label}</span>
      </Tone>
      {drift && <Tone tone="warning">Lệch nguồn</Tone>}
    </span>
  );
};

/**
 * Trường chọn nhiều Chuẩn đầu ra môn học dùng chung cho Câu hỏi, Bài tập, Bài kiểm tra & Đầu điểm.
 * Tự động ẩn hoặc vô hiệu hóa khi môn học chưa khai báo chuẩn đầu ra (§6.2).
 */
export const OutcomeMultiSelectField: React.FC<{
  courseId: string | null | undefined;
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  disabled?: boolean;
  label?: string;
}> = ({ courseId, selectedIds, onChange, disabled = false, label = 'Chuẩn đầu ra đánh giá' }) => {
  const [search, setSearch] = useState('');
  const req = useAsync(
    () => (courseId ? masterApi.listCourseOutcomes(courseId, { include_inactive: false }) : Promise.resolve(null)),
    [courseId]
  );

  const items: CourseOutcomeItem[] = useMemo(() => {
    const raw = (req.data?.items || []).filter((o) => o.status === 'ACTIVE');
    const q = search.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((o) => o.code.toLowerCase().includes(q) || o.name.toLowerCase().includes(q));
  }, [req.data, search]);

  if (!courseId || (!req.loading && (req.data?.items || []).length === 0)) {
    return null;
  }

  const toggle = (id: string) => {
    if (disabled) return;
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  return (
    <div className="t-field">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <label style={{ fontWeight: 600, fontSize: 13 }}>{label}</label>
        <span className="t-sub tabular-nums" style={{ margin: 0 }}>
          Đã chọn {selectedIds.length} chuẩn đầu ra
        </span>
      </div>
      {req.loading ? (
        <span className="t-sub" style={{ margin: 0 }}>Đang tải danh sách chuẩn đầu ra…</span>
      ) : (
        <div
          style={{
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: 10,
            background: 'var(--bg-surface)',
          }}
        >
          {(req.data?.items || []).length > 4 && (
            <div style={{ marginBottom: 8 }}>
              <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã hoặc tên chuẩn đầu ra…" />
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 168, overflowY: 'auto' }}>
            {items.map((o) => {
              const checked = selectedIds.includes(o.id);
              return (
                <label
                  key={o.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 8px',
                    borderRadius: 'var(--radius-sm)',
                    background: checked ? 'var(--bg-surface-subtle)' : 'transparent',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    fontSize: 13,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggle(o.id)}
                  />
                  <span className="t-code-plain tabular-nums" style={{ flexShrink: 0 }}>{formatOutcomeCode(o.code)}</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {formatOutcomeLabel(o.name)}
                  </span>
                  <span className="t-sub" style={{ margin: 0, fontSize: 12, flexShrink: 0 }}>
                    {o.eval_method === 'SCORE'
                      ? `Điểm >= ${o.pass_threshold_pct ?? 70}%`
                      : o.eval_method === 'INSTRUCTOR'
                        ? 'GV đánh giá'
                        : 'Chưa cấu hình'}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
