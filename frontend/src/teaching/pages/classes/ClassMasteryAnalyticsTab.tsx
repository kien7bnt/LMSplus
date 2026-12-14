import React, { useMemo, useState } from 'react';
import {
  ClassDetail,
  LiDataStatus,
  LiEvidenceScope,
  LiMasteryKcState,
  LiMasteryLevelCode,
  LiModelVersionItem,
  LiProgressTimelinePoint,
  LiShadowEvaluateResult,
  masterApi,
} from '../../api';
import {
  Badge,
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  SearchInput,
  StatCard,
  Tabs,
  Tone,
  UiSelect,
  errMsg,
  fmtDateTime,
  label,
  useAsync,
  useToast,
} from '../../ui';

type SubTab = 'heatmap' | 'breakdown' | 'support';

function pctLabel(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `${Math.round(Number(val) * 1000) / 10}%`;
}

function formatKcBadge(kcName?: string | null, groupName?: string | null, fallbackCode?: string | null): string {
  if (kcName && kcName.trim()) return kcName.trim();
  if (groupName && groupName.trim()) return groupName.trim();
  return (fallbackCode || 'Kiến thức').replace(/_/g, ' ');
}

function levelTone(levelCode?: LiMasteryLevelCode | null): 'success' | 'info' | 'warning' | 'danger' | 'muted' {
  if (levelCode === 'ADVANCED' || levelCode === 'PROFICIENT') return 'success';
  if (levelCode === 'BASIC') return 'info';
  if (levelCode === 'DEVELOPING') return 'warning';
  if (levelCode === 'NOT_MASTERED') return 'danger';
  return 'muted';
}

function heatCellStyle(cell: LiMasteryKcState): React.CSSProperties {
  const status = cell.data_status || 'NO_EVIDENCE';
  if (status === 'NO_EVIDENCE') {
    return {
      background: 'var(--bg-surface-subtle)',
      color: 'var(--text-muted)',
      border: '1px solid var(--border-subtle)',
    };
  }
  if (status === 'PENDING') {
    return {
      background: 'color-mix(in srgb, var(--status-info) 10%, var(--bg-surface))',
      color: 'var(--status-info)',
      border: '1px dashed var(--status-info)',
    };
  }
  if (status === 'STALE') {
    return {
      background: 'color-mix(in srgb, var(--status-warning) 12%, var(--bg-surface))',
      color: 'var(--status-warning)',
      border: '1px dashed var(--status-warning)',
    };
  }
  const effectiveBand = status === 'INSUFFICIENT_EVIDENCE' ? cell.preliminary_level_code : cell.mastery_level_code;
  const toneVar =
    effectiveBand === 'ADVANCED' || effectiveBand === 'PROFICIENT'
      ? 'var(--status-success)'
      : effectiveBand === 'BASIC'
        ? 'var(--status-info)'
        : effectiveBand === 'DEVELOPING'
          ? 'var(--status-warning)'
          : 'var(--status-danger)';
  const isPrelim = status === 'INSUFFICIENT_EVIDENCE';
  return {
    background: `color-mix(in srgb, ${toneVar} ${isPrelim ? '8%' : '14%'}, var(--bg-surface))`,
    color: 'var(--text-primary)',
    border: isPrelim ? `1px dashed ${toneVar}` : `1px solid color-mix(in srgb, ${toneVar} 38%, var(--border-subtle))`,
  };
}

const ProgressTimelineSvg: React.FC<{ points: LiProgressTimelinePoint[]; metricLabel: string }> = ({
  points,
  metricLabel,
}) => {
  if (!points || points.length === 0) {
    return (
      <EmptyState
        title="Chưa có chuỗi tiến bộ theo thời gian"
        text="Biểu đồ tiến bộ sẽ tự động hình thành khi học viên có ít nhất 1 hoạt động đã chấm điểm hợp lệ."
      />
    );
  }

  const width = 680;
  const height = 210;
  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const count = points.length;
  const xForIdx = (idx: number) => (count === 1 ? padL + innerW / 2 : padL + (idx / (count - 1)) * innerW);
  const yForVal = (v: number) => padT + innerH * (1 - Math.min(1, Math.max(0, v)));

  const modelPts = points
    .map((p, idx) => (p.overall_metric_value !== null ? { idx, x: xForIdx(idx), y: yForVal(p.overall_metric_value), v: p.overall_metric_value, d: p.date } : null))
    .filter(Boolean) as Array<{ idx: number; x: number; y: number; v: number; d: string }>;
  const obsPts = points
    .map((p, idx) => (p.cumulative_observed_ratio !== null ? { idx, x: xForIdx(idx), y: yForVal(p.cumulative_observed_ratio), v: p.cumulative_observed_ratio, d: p.date } : null))
    .filter(Boolean) as Array<{ idx: number; x: number; y: number; v: number; d: string }>;

  const modelPath = modelPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const obsPath = obsPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-secondary)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 3, background: 'var(--accent-primary)', borderRadius: 2, display: 'inline-block' }} />
          {metricLabel}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 2, borderTop: '2px dashed var(--accent-learning)', display: 'inline-block' }} />
          Tỷ lệ làm đúng tích lũy
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Biểu đồ tiến bộ năng lực theo thời gian"
        style={{ width: '100%', height: 'auto', display: 'block', background: 'var(--bg-surface-subtle)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
          const y = yForVal(tick);
          return (
            <g key={tick}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--border-subtle)" strokeWidth="1" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)">
                {Math.round(tick * 100)}%
              </text>
            </g>
          );
        })}

        {obsPts.length >= 2 && (
          <path d={obsPath} fill="none" stroke="var(--accent-learning)" strokeWidth="2" strokeDasharray="5 4" />
        )}
        {modelPts.length >= 2 && (
          <path d={modelPath} fill="none" stroke="var(--accent-primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}

        {obsPts.map((p) => (
          <circle key={`o-${p.d}`} cx={p.x} cy={p.y} r={3.5} fill="var(--accent-learning)" />
        ))}
        {modelPts.map((p) => (
          <circle key={`m-${p.d}`} cx={p.x} cy={p.y} r={4.5} fill="var(--accent-primary)" stroke="var(--bg-surface)" strokeWidth="1.5" />
        ))}

        {points.map((p, idx) => {
          const step = Math.max(1, Math.ceil(points.length / 6));
          if (idx !== 0 && idx !== points.length - 1 && idx % step !== 0) return null;
          return (
            <text key={`lbl-${p.date}`} x={xForIdx(idx)} y={height - 10} textAnchor="middle" fontSize="11" fill="var(--text-muted)">
              {p.date.slice(5)}
            </text>
          );
        })}
      </svg>
    </div>
  );
};

export const ClassMasteryAnalyticsTab: React.FC<{
  cls: ClassDetail;
  canManageLiConfig: boolean;
  canManageLiProfiles: boolean;
}> = ({ cls, canManageLiConfig, canManageLiProfiles }) => {
  const toast = useToast();
  const [subTab, setSubTab] = useState<SubTab>('heatmap');
  const [evidenceScope, setEvidenceScope] = useState<LiEvidenceScope>('CLASS');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchStudent, setSearchStudent] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [dimensionFilter, setDimensionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | LiDataStatus>('');

  const [recomputing, setRecomputing] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [drawerKcFilter, setDrawerKcFilter] = useState('');
  const [drawerDimFilter, setDrawerDimFilter] = useState('');

  // Shadow evaluate modal state
  const [shadowOpen, setShadowOpen] = useState(false);
  const [shadowModelId, setShadowModelId] = useState('');
  const [shadowBusy, setShadowBusy] = useState(false);
  const [shadowResult, setShadowResult] = useState<LiShadowEvaluateResult | null>(null);

  const overviewReq = useAsync(
    () =>
      masterApi.getClassLiMastery(cls.id, {
        evidence_scope: evidenceScope,
        from: fromDate || undefined,
        to: toDate || undefined,
      }),
    [cls.id, evidenceScope, fromDate, toDate]
  );

  const modelsReq = useAsync(
    () =>
      shadowOpen && overviewReq.data?.profile?.id
        ? masterApi.listLiModels({ profile_id: overviewReq.data.profile.id })
        : Promise.resolve<{ items: LiModelVersionItem[] } | null>(null),
    [shadowOpen, overviewReq.data?.profile?.id]
  );

  const studentDetailReq = useAsync(
    () =>
      selectedStudentId
        ? masterApi.getStudentClassLiMastery(cls.id, selectedStudentId, {
            evidence_scope: evidenceScope,
            from: fromDate || undefined,
            to: toDate || undefined,
            include_timeline: true,
            include_evidence: true,
            kc_stable_key: drawerKcFilter || undefined,
            dimension_value: drawerDimFilter || undefined,
          })
        : Promise.resolve(null),
    [cls.id, selectedStudentId, evidenceScope, fromDate, toDate, drawerKcFilter, drawerDimFilter]
  );

  const data = overviewReq.data;

  const kcSummariesFiltered = useMemo(() => {
    const all = data?.kc_summaries || [];
    let filtered = all;
    if (groupFilter) {
      filtered = filtered.filter((k) => k.group_stable_key === groupFilter);
    }
    if (statusFilter) {
      filtered = filtered.filter((k) => k.data_status === statusFilter);
    }
    return [...filtered].sort((a, b) => {
      const av = a.mean_metric_value ?? 2;
      const bv = b.mean_metric_value ?? 2;
      return av - bv;
    });
  }, [data?.kc_summaries, groupFilter, statusFilter]);

  const heatmapKcKeys = kcSummariesFiltered;

  const studentsFiltered = useMemo(() => {
    const list = data?.students || [];
    const q = searchStudent.trim().toLowerCase();
    return list.filter((st) => {
      if (q) {
        const hay = `${st.student_code} ${st.full_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (statusFilter) {
        if (st.data_status !== statusFilter) return false;
      }
      return true;
    });
  }, [data?.students, searchStudent, statusFilter]);

  const supportFiltered = useMemo(() => {
    const list = data?.students_needing_support || [];
    const q = searchStudent.trim().toLowerCase();
    if (!q) return list;
    return list.filter((st) => `${st.student_code} ${st.full_name}`.toLowerCase().includes(q));
  }, [data?.students_needing_support, searchStudent]);

  if (overviewReq.loading && !data) return <Loading label="Đang tải phân tích năng lực lớp học…" rows={5} />;
  if (overviewReq.error || !data) return <ErrorState error={overviewReq.error} onRetry={overviewReq.reload} />;

  if (!data.enabled) {
    return (
      <Card>
        <EmptyState
          title="Chưa bật Học tập thông minh cho lớp này"
          text="Môn học hoặc lớp học này đang vận hành theo luồng LMS chuẩn và không phát sinh dữ liệu phân tích năng lực."
        />
      </Card>
    );
  }

  const canRecompute = canManageLiConfig || Boolean(cls.capabilities?.can_manage_class);
  const canShadow = canManageLiProfiles || canManageLiConfig;
  const kpis = data.class_kpis;
  const metricType = kpis?.metric_type || data.model?.metric_type || 'MASTERY_PROBABILITY';
  const metricTypeLabel = label('liMetricType', metricType);
  const allDimOptions = Object.values(data.by_dimension || {}).flatMap((d) =>
    d.items.map((it) => ({ dimKey: d.key, dimLabel: d.label, code: it.code, label: it.label }))
  );

  const handleRecompute = async () => {
    setRecomputing(true);
    try {
      const res = await masterApi.recomputeClassLiMastery(cls.id, { reason: 'TEACHER_ANALYTICS_REFRESH' });
      toast({
        tone: 'success',
        title: `Đã đồng bộ lại dữ liệu năng lực (${res.recomputed_students} học viên)`,
      });
      overviewReq.reload();
      if (selectedStudentId) studentDetailReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể tính lại năng lực', detail: errMsg(ex) });
    } finally {
      setRecomputing(false);
    }
  };

  const handleRunShadow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shadowModelId) return;
    setShadowBusy(true);
    try {
      const res = await masterApi.shadowEvaluateClassLi(cls.id, shadowModelId);
      setShadowResult(res);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không chạy được đối sánh mô hình', detail: errMsg(ex) });
    } finally {
      setShadowBusy(false);
    }
  };

  const openStudentDrawer = (studentId: string, kcKey = '') => {
    setSelectedStudentId(studentId);
    setDrawerKcFilter(kcKey);
    setDrawerDimFilter('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header quản trị mô hình & hiệu chuẩn */}
      <Card
        title="Bảng điều hành & Giải thích chỉ số"
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn small onClick={overviewReq.reload} disabled={overviewReq.loading}>
              Làm mới
            </Btn>
            {canShadow && (
              <Btn
                small
                onClick={() => {
                  setShadowResult(null);
                  setShadowOpen(true);
                }}
              >
                Đối sánh mô hình
              </Btn>
            )}
            {canRecompute && (
              <Btn small variant="primary" loading={recomputing} onClick={handleRecompute}>
                Tính lại năng lực
              </Btn>
            )}
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Tone tone="info">
              {data.profile?.name || 'Hồ sơ đánh giá'} · {data.profile_version?.version_label || 'v1.0'}
            </Tone>
            <Badge kind="liMetricType" value={metricType} />
            <Badge kind="liComputationStatus" value={data.computation_status || 'UP_TO_DATE'} />
            {data.model && (
              <Badge
                kind="liCalibrationStatus"
                value={data.model.calibration_status || (data.model.is_calibrated ? 'CALIBRATED' : 'UNCALIBRATED_PRIOR')}
              />
            )}
            {data.updated_at && (
              <span className="t-sub tabular-nums" style={{ margin: 0 }}>
                Cập nhật: {fmtDateTime(data.updated_at)}
              </span>
            )}
          </div>

          {data.model && !data.model.is_calibrated && data.model.calibration_status !== 'DIRECT_OBSERVATION' && (
            <div className="m-semantic-notice" data-tone="warning">
              <div>
                <strong>Lưu ý diễn giải chỉ số ({data.model.name}):</strong> Mô hình mặc định đang sử dụng tham số khởi tạo giả định (chưa hiệu chuẩn thực nghiệm trên dữ liệu trung tâm). Chỉ số dùng để{' '}
                <strong>xếp hạng mức độ mạnh / yếu tương đối giữa các kiến thức</strong> khi học viên có tối thiểu{' '}
                <strong className="tabular-nums">{Number(data.model.min_evidence_confident ?? 3)}</strong> minh chứng hợp lệ;{' '}
                <strong>không đồng nhất với điểm thi chứng chỉ thật</strong>.
              </div>
            </div>
          )}

          {data.router?.fallback_used && (
            <div className="m-semantic-notice" data-tone="info">
              <div>
                Hệ thống đang dùng mô hình dự phòng an toàn (<strong>{data.model?.name}</strong>) để bảo đảm tính nhất quán giữa toàn bộ học viên trong lớp.
              </div>
            </div>
          )}

          {data.computation_summary &&
            (data.computation_summary.pending_students > 0 ||
              data.computation_summary.stale_students > 0 ||
              data.computation_summary.ungraded_interactions_count > 0 ||
              data.computation_summary.unmapped_interactions_count > 0) && (
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-secondary)' }}>
                {data.computation_summary.ungraded_interactions_count > 0 && (
                  <span className="tabular-nums">
                    Bài tự luận chờ chấm: <strong>{data.computation_summary.ungraded_interactions_count}</strong> (chưa tính vào kết quả)
                  </span>
                )}
                {data.computation_summary.unmapped_interactions_count > 0 && (
                  <span className="tabular-nums">
                    Câu hỏi chưa gắn kiến thức: <strong>{data.computation_summary.unmapped_interactions_count}</strong>
                  </span>
                )}
                {data.computation_summary.stale_students > 0 && (
                  <span className="tabular-nums">
                    Học viên cần tính lại: <strong>{data.computation_summary.stale_students}</strong>
                  </span>
                )}
              </div>
            )}
        </div>
      </Card>

      {/* Bộ lọc ngữ cảnh & thời gian */}
      <Card>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: 12,
            alignItems: 'end',
          }}
        >
          <Field label="Phạm vi minh chứng">
            <UiSelect
              className="t-input"
              value={evidenceScope}
              onChange={(e) => setEvidenceScope(e.target.value as LiEvidenceScope)}
            >
              <option value="CLASS">Trong lớp học này</option>
              <option value="PROFILE">Toàn hồ sơ học tập (liên lớp)</option>
            </UiSelect>
          </Field>

          <Field label="Tìm học viên">
            <SearchInput
              value={searchStudent}
              onChange={setSearchStudent}
              placeholder="Mã HV hoặc họ tên…"
              aria-label="Tìm kiếm học viên"
            />
          </Field>

          <Field label="Nhóm kỹ năng">
            <UiSelect className="t-input" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
              <option value="">Tất cả nhóm kỹ năng</option>
              {(data.by_taxonomy_group || []).map((g) => (
                <option key={g.code} value={g.code}>
                  {g.label}
                </option>
              ))}
            </UiSelect>
          </Field>

          {allDimOptions.length > 0 && (
            <Field label="Phần thi / Hình thức">
              <UiSelect className="t-input" value={dimensionFilter} onChange={(e) => setDimensionFilter(e.target.value)}>
                <option value="">Tất cả phần thi</option>
                {allDimOptions.map((opt) => (
                  <option key={`${opt.dimKey}-${opt.code}`} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </UiSelect>
            </Field>
          )}

          <Field label="Trạng thái dữ liệu">
            <UiSelect
              className="t-input"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as '' | LiDataStatus)}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="EVALUATED">Đã có kết quả đánh giá</option>
              <option value="INSUFFICIENT_EVIDENCE">Chưa đủ minh chứng</option>
              <option value="NO_EVIDENCE">Chưa có minh chứng</option>
              <option value="PENDING">Đang chờ xử lý</option>
              <option value="STALE">Dữ liệu cần cập nhật</option>
            </UiSelect>
          </Field>

          <Field label="Từ ngày">
            <input
              type="date"
              className="t-input tabular-nums"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </Field>

          <Field label="Đến ngày">
            <input
              type="date"
              className="t-input tabular-nums"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </Field>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Btn
              small
              variant="ghost"
              onClick={() => {
                setEvidenceScope('CLASS');
                setSearchStudent('');
                setGroupFilter('');
                setDimensionFilter('');
                setStatusFilter('');
                setFromDate('');
                setToDate('');
              }}
            >
              Đặt lại bộ lọc
            </Btn>
          </div>
        </div>
      </Card>

      {/* 4 KPI Tổng quan */}
      <div className="t-stats">
        <StatCard
          label="Học viên đủ dữ liệu đánh giá"
          value={`${kpis?.evaluated_students ?? 0}/${kpis?.total_students ?? 0}`}
          tone="success"
          hint={`${kpis?.insufficient_evidence_students ?? 0} sơ bộ · ${kpis?.no_evidence_students ?? 0} chưa có bài làm`}
        />
        <StatCard
          label={`Trung bình lớp (${metricTypeLabel})`}
          value={kpis?.class_mean_metric_value !== null && kpis?.class_mean_metric_value !== undefined ? pctLabel(kpis.class_mean_metric_value) : 'Chưa có dữ liệu'}
          tone="default"
          hint="Chỉ tính trên học viên đã có minh chứng hợp lệ"
        />
        <StatCard
          label="Độ bao phủ kiến thức"
          value={`${kpis?.avg_kc_coverage_pct ?? 0}%`}
          hint={`${kpis?.total_eligible_evidence ?? 0} minh chứng hợp lệ trong phạm vi đang chọn`}
        />
        <StatCard
          label="Học viên cần hỗ trợ"
          value={kpis?.need_support_count ?? 0}
          tone={(kpis?.need_support_count ?? 0) > 0 ? 'warning' : 'default'}
          hint="Không xếp nhóm học viên chưa làm bài"
        />
      </div>

      {/* Sub-navigation 3 màn hình phân tích */}
      <Tabs
        active={subTab}
        onChange={(id) => setSubTab(id as SubTab)}
        tabs={[
          { id: 'heatmap', label: 'Ma trận năng lực', badge: studentsFiltered.length },
          { id: 'breakdown', label: 'Nhóm kiến thức, KC & Phần thi', badge: kcSummariesFiltered.length },
          { id: 'support', label: 'Học viên cần hỗ trợ', badge: supportFiltered.length || undefined },
        ]}
      />

      {/* Tab 1: Ma trận năng lực (Heatmap) */}
      {subTab === 'heatmap' && (
        <Card
          title="Ma trận năng lực Học viên × Kiến thức"
          actions={<span className="t-sub" style={{ margin: 0 }}>Nhấp vào từng ô hoặc học viên để xem chi tiết & minh chứng</span>}
          padded={false}
        >
          <div
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              gap: 12,
              flexWrap: 'wrap',
              fontSize: 12,
              color: 'var(--text-secondary)',
            }}
          >
            <span><strong>Chú giải:</strong></span>
            <span><code>—</code> Chưa có minh chứng</span>
            <span>Viền nét đứt: Chưa đủ minh chứng (sơ bộ <code>số câu/ngưỡng</code>)</span>
            <Tone tone="danger">&lt; 40% Cần củng cố</Tone>
            <Tone tone="warning">40–59% Đang phát triển</Tone>
            <Tone tone="info">60–79% Đạt cơ bản</Tone>
            <Tone tone="success">&ge; 80% Thành thạo</Tone>
          </div>

          {studentsFiltered.length === 0 || heatmapKcKeys.length === 0 ? (
            <EmptyState title="Không có dữ liệu phù hợp bộ lọc" text="Thử thay đổi bộ lọc học viên hoặc phạm vi minh chứng." />
          ) : (
            <div className="t-table-wrap" style={{ overflowX: 'auto' }}>
              <table className="t-table">
                <thead>
                  <tr>
                    <th style={{ minWidth: 210, position: 'sticky', left: 0, background: 'var(--bg-surface)', zIndex: 2 }}>
                      Học viên
                    </th>
                    <th className="num" style={{ minWidth: 110 }}>Tổng hợp</th>
                    {heatmapKcKeys.map((kc) => (
                      <th key={kc.kc_stable_key} title={`${kc.group_name ? `${kc.group_name} — ` : ''}${kc.kc_name}`} style={{ minWidth: 124, maxWidth: 150, textAlign: 'center' }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'normal', lineHeight: 1.3 }}>
                          {formatKcBadge(kc.kc_name, kc.group_name, kc.kc_code)}
                        </div>
                        {kc.group_name && (
                          <div style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {kc.group_name}
                          </div>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {studentsFiltered.map((st) => {
                    const cellByKc = new Map((st.knowledge_items || []).map((it) => [it.kc_stable_key, it]));
                    return (
                      <tr key={st.student_id}>
                        <td style={{ position: 'sticky', left: 0, background: 'var(--bg-surface)', zIndex: 1 }}>
                          <button
                            type="button"
                            className="t-row-link"
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', fontWeight: 600 }}
                            onClick={() => openStudentDrawer(st.student_id)}
                          >
                            {st.full_name}
                          </button>
                          <div className="t-sub tabular-nums" style={{ margin: 0 }}>
                            {st.student_code} · <span className="t-muted">{label('liDataStatus', st.data_status || 'NO_EVIDENCE')}</span>
                          </div>
                        </td>
                        <td className="num tabular-nums">
                          {st.overall.metric_value !== null ? (
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                              <strong>{pctLabel(st.overall.metric_value)}</strong>
                              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                {st.overall.assessed_kcs}/{st.overall.total_kcs} KC
                              </span>
                            </div>
                          ) : (
                            <span className="t-muted">—</span>
                          )}
                        </td>
                        {heatmapKcKeys.map((kc) => {
                          const cell = cellByKc.get(kc.kc_stable_key);
                          if (!cell) {
                            return <td key={kc.kc_stable_key} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>—</td>;
                          }
                          const ds = cell.data_status || 'NO_EVIDENCE';
                          const minConf = cell.min_evidence_confident ?? 3;
                          return (
                            <td key={kc.kc_stable_key} style={{ padding: 6 }}>
                              <button
                                type="button"
                                onClick={() => openStudentDrawer(st.student_id, kc.kc_stable_key)}
                                title={`${st.full_name} · ${kc.kc_name}: ${label('liDataStatus', ds)} (${cell.eligible_evidence_count} minh chứng)`}
                                style={{
                                  ...heatCellStyle(cell),
                                  width: '100%',
                                  minHeight: 40,
                                  borderRadius: 'var(--radius-sm)',
                                  padding: '4px 6px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: 12,
                                }}
                                className="tabular-nums"
                              >
                                {ds === 'NO_EVIDENCE' && <span>—</span>}
                                {ds === 'PENDING' && <span>Chờ chấm</span>}
                                {ds === 'STALE' && <span>{pctLabel(cell.metric_value)} · Cũ</span>}
                                {ds === 'INSUFFICIENT_EVIDENCE' && (
                                  <>
                                    <strong>{pctLabel(cell.metric_value)}</strong>
                                    <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                                      {cell.eligible_evidence_count}/{minConf}
                                    </span>
                                  </>
                                )}
                                {ds === 'EVALUATED' && (
                                  <>
                                    <strong>{pctLabel(cell.metric_value)}</strong>
                                    <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                                      {cell.eligible_evidence_count} câu
                                    </span>
                                  </>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Tab 2: Phân tích theo Nhóm kỹ năng, KC & TOEIC Part 1-7 */}
      {subTab === 'breakdown' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <Card title="Theo nhóm kỹ năng chính & danh mục" padded={false}>
              <div className="t-table-wrap" style={{ overflowX: 'auto' }}>
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Nhóm kiến thức</th>
                      <th className="num">KC đánh giá</th>
                      <th className="num">Minh chứng</th>
                      <th className="num">Tỷ lệ đúng thực tế</th>
                      <th className="num">{metricTypeLabel}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...(data.by_profile_group || []), ...(data.by_taxonomy_group || [])].map((g, idx) => (
                      <tr key={`${g.code}-${idx}`}>
                        <td><strong>{g.label}</strong></td>
                        <td className="num tabular-nums">{g.assessed_kcs}/{g.total_kcs}</td>
                        <td className="num tabular-nums">{g.eligible_evidence_count}</td>
                        <td className="num tabular-nums">{pctLabel(g.observed_score_ratio)}</td>
                        <td className="num tabular-nums">
                          {g.metric_value !== null ? (
                            <Tone tone={levelTone(g.mastery_level_code === 'INSUFFICIENT_DATA' ? g.preliminary_level_code : g.mastery_level_code)}>
                              {pctLabel(g.metric_value)}
                            </Tone>
                          ) : (
                            <span className="t-muted">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card title="Phân tích theo chiều đánh giá (VD: TOEIC Part 1–7)" padded={false}>
              {Object.values(data.by_dimension || {}).length === 0 ? (
                <EmptyState title="Hồ sơ chưa khai báo chiều phân loại phụ" />
              ) : (
                <div className="t-table-wrap" style={{ overflowX: 'auto' }}>
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Phần thi / Hình thức</th>
                        <th className="num">Số câu</th>
                        <th className="num">Tỷ lệ đúng thực tế</th>
                        <th className="num">Năng lực KC liên quan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.values(data.by_dimension || {}).flatMap((dim) =>
                        dim.items
                          .filter((it) => !dimensionFilter || it.code === dimensionFilter)
                          .map((it) => (
                            <tr key={`${dim.key}-${it.code}`}>
                              <td>
                                <strong>{it.label}</strong>
                                {it.group && <span className="t-sub" style={{ margin: '0 0 0 6px' }}>· {it.group}</span>}
                              </td>
                              <td className="num tabular-nums">{it.observed_score.eligible_evidence_count}</td>
                              <td className="num tabular-nums">
                                {it.observed_score.metric_value !== null ? (
                                  <strong>{pctLabel(it.observed_score.metric_value)}</strong>
                                ) : (
                                  <span className="t-muted">—</span>
                                )}
                              </td>
                              <td className="num tabular-nums">
                                {it.kc_mastery && it.kc_mastery.metric_value !== null ? (
                                  <Tone tone={levelTone(it.kc_mastery.mastery_level_code === 'INSUFFICIENT_DATA' ? it.kc_mastery.preliminary_level_code : it.kc_mastery.mastery_level_code)}>
                                    {pctLabel(it.kc_mastery.metric_value)}
                                  </Tone>
                                ) : (
                                  <span className="t-muted">—</span>
                                )}
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <Card title="Chi tiết từng đơn vị kiến thức (sắp xếp từ yếu nhất)" padded={false}>
            <div className="t-table-wrap" style={{ overflowX: 'auto' }}>
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Kiến thức / Kỹ năng</th>
                    <th>Nhóm</th>
                    <th className="num">HV có dữ liệu</th>
                    <th className="num">Cần hỗ trợ</th>
                    <th className="num">Thành thạo</th>
                    <th className="num">Tỷ lệ đúng thực tế</th>
                    <th className="num">{metricTypeLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {kcSummariesFiltered.map((kc) => (
                    <tr key={kc.kc_stable_key}>
                      <td><strong>{formatKcBadge(kc.kc_name, kc.group_name, kc.kc_code)}</strong></td>
                      <td>{kc.group_name || '—'}</td>
                      <td className="num tabular-nums">{kc.assessed_students}/{kc.total_students}</td>
                      <td className="num tabular-nums">
                        {kc.weak_students > 0 ? <Tone tone="warning">{kc.weak_students}</Tone> : '0'}
                      </td>
                      <td className="num tabular-nums">
                        {kc.mastered_students > 0 ? <Tone tone="success">{kc.mastered_students}</Tone> : '0'}
                      </td>
                      <td className="num tabular-nums">{pctLabel(kc.observed_score_ratio)}</td>
                      <td className="num tabular-nums">
                        {kc.mean_metric_value !== null ? (
                          <strong>{pctLabel(kc.mean_metric_value)}</strong>
                        ) : (
                          <span className="t-muted">{label('liDataStatus', kc.data_status)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 3: Danh sách học viên cần hỗ trợ */}
      {subTab === 'support' && (
        <Card
          title="Học viên cần hỗ trợ học tập"
          actions={<span className="t-sub" style={{ margin: 0 }}>Chỉ tổng hợp từ học viên đã có minh chứng cho thấy kiến thức chưa vững</span>}
          padded={false}
        >
          {supportFiltered.length === 0 ? (
            <EmptyState
              title="Chưa ghi nhận học viên nào cần hỗ trợ khẩn cấp"
              text="Các học viên đã có minh chứng hiện chưa có đơn vị kiến thức dưới ngưỡng cần củng cố."
            />
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Học viên</th>
                    <th className="num">Tổng hợp</th>
                    <th className="num">Bao phủ KC</th>
                    <th>Kiến thức cần củng cố</th>
                    <th className="num">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {supportFiltered.map((st) => (
                    <tr key={st.student_id}>
                      <td>
                        <strong>{st.full_name}</strong>
                        <div className="t-sub tabular-nums" style={{ margin: 0 }}>{st.student_code}</div>
                      </td>
                      <td className="num tabular-nums">
                        <strong>{pctLabel(st.overall.metric_value)}</strong>
                      </td>
                      <td className="num tabular-nums">{st.overall.assessed_kcs}/{st.overall.total_kcs}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {st.weak_kcs.slice(0, 4).map((wk) => (
                            <Tone key={wk.kc_stable_key} tone={wk.mastery_level_code === 'NOT_MASTERED' ? 'danger' : 'warning'}>
                              {formatKcBadge(wk.kc_name, null, wk.kc_code)}: {pctLabel(wk.metric_value)} ({wk.eligible_evidence_count} câu)
                            </Tone>
                          ))}
                          {st.weak_kcs.length > 4 && (
                            <span className="t-sub tabular-nums" style={{ margin: 0 }}>+{st.weak_kcs.length - 4} KC khác</span>
                          )}
                        </div>
                      </td>
                      <td className="num">
                        <Btn small onClick={() => openStudentDrawer(st.student_id)}>
                          Xem chi tiết & minh chứng
                        </Btn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Slide-Over Student Detail Drawer + Progress History + Evidence Drill-Down */}
      {selectedStudentId && (
        <div
          className="em-drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedStudentId(null);
          }}
        >
          <aside className="em-drawer" style={{ width: 'min(780px, 100vw)' }} aria-label="Chi tiết năng lực học viên">
            <div className="em-drawer__head">
              <div>
                <h3 style={{ margin: 0, fontSize: 17 }}>
                  {data.students?.find((s) => s.student_id === selectedStudentId)?.full_name || 'Chi tiết học viên'}
                </h3>
                <span className="t-sub tabular-nums" style={{ margin: 0 }}>
                  {data.students?.find((s) => s.student_id === selectedStudentId)?.student_code} ·{' '}
                  {evidenceScope === 'CLASS' ? 'Phạm vi lớp hiện tại' : 'Toàn hồ sơ học tập'}
                </span>
              </div>
              <Btn small variant="ghost" onClick={() => setSelectedStudentId(null)}>
                Đóng
              </Btn>
            </div>

            <div className="em-drawer__body">
              {studentDetailReq.loading && !studentDetailReq.data ? (
                <Loading label="Đang tải hồ sơ năng lực & minh chứng…" rows={5} />
              ) : studentDetailReq.error || !studentDetailReq.data ? (
                <ErrorState error={studentDetailReq.error} onRetry={studentDetailReq.reload} />
              ) : (
                <>
                  <div className="t-stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
                    <StatCard
                      label={label('liMetricType', studentDetailReq.data.model?.metric_type || 'MASTERY_PROBABILITY')}
                      value={pctLabel(studentDetailReq.data.overall?.metric_value)}
                      tone="default"
                      hint={label('liDataStatus', studentDetailReq.data.data_status || 'NO_EVIDENCE')}
                    />
                    <StatCard
                      label="Tỷ lệ làm đúng thực tế"
                      value={pctLabel(studentDetailReq.data.overall?.observed_score_ratio)}
                      tone="success"
                      hint={`${studentDetailReq.data.overall?.correct_evidence_count ?? 0}/${studentDetailReq.data.overall?.eligible_evidence_count ?? 0} câu hợp lệ`}
                    />
                    <StatCard
                      label="Độ bao phủ kiến thức"
                      value={`${studentDetailReq.data.overall?.assessed_kcs ?? 0}/${studentDetailReq.data.overall?.total_kcs ?? 0}`}
                      hint={label('liComputationStatus', studentDetailReq.data.computation_status || 'UP_TO_DATE')}
                    />
                  </div>

                  {/* Biểu đồ tiến bộ theo thời gian */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <strong style={{ fontSize: 14 }}>Lịch sử tiến bộ theo thời gian</strong>
                    <ProgressTimelineSvg
                      points={studentDetailReq.data.progress_timeline || []}
                      metricLabel={label('liMetricType', studentDetailReq.data.model?.metric_type || 'MASTERY_PROBABILITY')}
                    />
                  </div>

                  {/* Bộ lọc chi tiết minh chứng */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14 }}>
                      Minh chứng học tập ({studentDetailReq.data.evidence_items?.length ?? 0})
                    </strong>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <UiSelect
                        className="t-input t-input--sm"
                        style={{ maxWidth: 220 }}
                        value={drawerKcFilter}
                        onChange={(e) => setDrawerKcFilter(e.target.value)}
                      >
                        <option value="">Tất cả kiến thức</option>
                        {(studentDetailReq.data.knowledge_items || []).map((kc) => (
                          <option key={kc.kc_stable_key} value={kc.kc_stable_key}>
                            {kc.kc_name}{kc.group_name ? ` (${kc.group_name})` : ''}
                          </option>
                        ))}
                      </UiSelect>
                      {allDimOptions.length > 0 && (
                        <UiSelect
                          className="t-input t-input--sm"
                          style={{ maxWidth: 180 }}
                          value={drawerDimFilter}
                          onChange={(e) => setDrawerDimFilter(e.target.value)}
                        >
                          <option value="">Tất cả phần thi</option>
                          {allDimOptions.map((o) => (
                            <option key={`d-${o.dimKey}-${o.code}`} value={o.code}>
                              {o.label}
                            </option>
                          ))}
                        </UiSelect>
                      )}
                    </div>
                  </div>

                  {!studentDetailReq.data.evidence_items?.length ? (
                    <EmptyState
                      title="Chưa có minh chứng học tập phù hợp"
                      text="Minh chứng sẽ xuất hiện khi học viên làm quiz, video tương tác, bài tập hoặc bài kiểm tra."
                    />
                  ) : (
                    <div className="t-table-wrap">
                      <table className="t-table">
                        <thead>
                          <tr>
                            <th>Thời gian</th>
                            <th>Hoạt động & Nguồn</th>
                            <th>Kiến thức & Phần thi</th>
                            <th className="num">Kết quả</th>
                            <th>Trạng thái</th>
                          </tr>
                        </thead>
                        <tbody>
                          {studentDetailReq.data.evidence_items.map((ev) => (
                            <tr key={ev.interaction_id}>
                              <td className="tabular-nums" style={{ fontSize: 12 }}>
                                {fmtDateTime(ev.occurred_at)}
                                {ev.grading_revision > 1 && (
                                  <div className="t-sub" style={{ margin: 0 }}>Lần chấm #{ev.grading_revision}</div>
                                )}
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, fontSize: 13 }}>{ev.assessment_title}</div>
                                <Badge kind="liEvidenceSource" value={ev.source_type} />
                              </td>
                              <td>
                                <div style={{ fontSize: 13 }}>
                                  {ev.kc_name || 'Chưa gắn kiến thức'}
                                </div>
                                {ev.dimensions.length > 0 && (
                                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                                    {ev.dimensions.map((d) => (
                                      <Tone key={`${ev.interaction_id}-${d.key}`} tone="neutral">{d.value_label}</Tone>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="num tabular-nums">
                                {ev.grading_status === 'GRADED' ? (
                                  <div>
                                    <Tone tone={ev.is_correct === 1 ? 'success' : 'danger'}>
                                      {ev.is_correct === 1 ? 'Đúng' : 'Sai'}
                                    </Tone>
                                    {ev.earned_points !== null && ev.max_points !== null && (
                                      <div className="t-sub tabular-nums" style={{ margin: '2px 0 0 0' }}>
                                        {ev.earned_points}/{ev.max_points}đ
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <Badge kind="liGradingStatus" value={ev.grading_status} />
                                )}
                              </td>
                              <td>
                                <Badge kind="liPolicyEligibility" value={ev.policy_eligibility} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Modal Đối sánh mô hình (Shadow Evaluation) */}
      {shadowOpen && (
        <Modal
          title="Đối sánh mô hình nghiên cứu trên dữ liệu lớp (Shadow Mode)"
          onClose={() => setShadowOpen(false)}
          width={760}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setShadowOpen(false)}>Đóng</Btn>
              <Btn
                type="submit"
                form="li-shadow-eval-form"
                variant="primary"
                loading={shadowBusy}
                disabled={!shadowModelId}
              >
                Chạy đối sánh song song
              </Btn>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="m-semantic-notice" data-tone="info">
              <div>
                Chế độ Shadow chạy mô hình ứng viên song song để tham khảo nội bộ giảng viên/quản trị —{' '}
                <strong>không thay đổi trạng thái chính thức</strong> và <strong>không hiển thị cho học viên</strong>.
              </div>
            </div>

            <form id="li-shadow-eval-form" onSubmit={handleRunShadow} style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
              <Field label="Chọn phiên bản mô hình đối sánh" wide>
                <UiSelect
                  className="t-input"
                  required
                  value={shadowModelId}
                  onChange={(e) => setShadowModelId(e.target.value)}
                >
                  <option value="">-- Chọn mô hình ứng viên --</option>
                  {(modelsReq.data?.items || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.version_label}) — {label('liProviderCode', m.provider_code)}
                    </option>
                  ))}
                </UiSelect>
              </Field>
            </form>

            {shadowResult && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="t-notice">
                  {shadowResult.license_notice || shadowResult.reason || 'Hoàn tất đối sánh'}
                </div>
                <div className="t-stats" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                  <StatCard label="Học viên so sánh" value={shadowResult.summary.student_count} />
                  <StatCard label="Cặp chỉ số khớp" value={shadowResult.summary.comparable_kc_pairs} />
                  <StatCard
                    label="Chênh lệch tuyệt đối TB"
                    value={shadowResult.summary.mean_abs_delta !== null ? pctLabel(shadowResult.summary.mean_abs_delta) : '—'}
                  />
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};
