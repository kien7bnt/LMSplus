import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  LiEvidenceScope,
  LiMasteryLevelCode,
  LiProgressTimelinePoint,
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
  ProgressMeter,
  StatCard,
  Tone,
  UiSelect,
  errMsg,
  fmtDateTime,
  label,
  useAsync,
  useToast,
} from '../../ui';

function pctText(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `${Math.round(Number(val) * 1000) / 10}%`;
}

function pctNumber(val: number | null | undefined): number {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return 0;
  return Math.min(100, Math.max(0, Math.round(Number(val) * 1000) / 10));
}

function friendlyLevelTone(code?: LiMasteryLevelCode | null): 'success' | 'info' | 'warning' | 'danger' | 'muted' {
  if (code === 'ADVANCED' || code === 'PROFICIENT') return 'success';
  if (code === 'BASIC') return 'info';
  if (code === 'DEVELOPING') return 'warning';
  if (code === 'NOT_MASTERED') return 'danger';
  return 'muted';
}

function friendlyStatTone(code?: LiMasteryLevelCode | null): 'default' | 'success' | 'warning' | 'danger' {
  if (code === 'ADVANCED' || code === 'PROFICIENT') return 'success';
  if (code === 'DEVELOPING') return 'warning';
  if (code === 'NOT_MASTERED') return 'danger';
  return 'default';
}

function friendlyMasteryName(code?: LiMasteryLevelCode | null): string {
  if (code === 'ADVANCED') return 'Vững vàng';
  if (code === 'PROFICIENT') return 'Thành thạo';
  if (code === 'BASIC') return 'Đạt cơ bản';
  if (code === 'DEVELOPING') return 'Đang tiến bộ';
  if (code === 'NOT_MASTERED') return 'Cần củng cố';
  return 'Chưa đủ dữ liệu';
}

const StudentTimelineChart: React.FC<{ points: LiProgressTimelinePoint[] }> = ({ points }) => {
  if (!points || points.length === 0) {
    return (
      <EmptyState
        title="Chưa có biểu đồ tiến bộ theo thời gian"
        text="Hoàn thành các bài tập, câu hỏi trong bài học hoặc bài kiểm tra để theo dõi sự tiến bộ qua từng ngày."
      />
    );
  }

  const width = 700;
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

  const masteryPts = points
    .map((p, idx) => (p.overall_metric_value !== null ? { x: xForIdx(idx), y: yForVal(p.overall_metric_value), d: p.date } : null))
    .filter(Boolean) as Array<{ x: number; y: number; d: string }>;
  const accuracyPts = points
    .map((p, idx) => (p.cumulative_observed_ratio !== null ? { x: xForIdx(idx), y: yForVal(p.cumulative_observed_ratio), d: p.date } : null))
    .filter(Boolean) as Array<{ x: number; y: number; d: string }>;

  const masteryPath = masteryPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const accuracyPath = accuracyPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-secondary)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 3, background: 'var(--accent-primary)', borderRadius: 2, display: 'inline-block' }} />
          Mức độ nắm vững kiến thức
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 2, borderTop: '2px dashed var(--accent-learning)', display: 'inline-block' }} />
          Tỷ lệ trả lời đúng tích lũy
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Biểu đồ tiến bộ học tập cá nhân theo thời gian"
        style={{
          width: '100%',
          height: 'auto',
          display: 'block',
          background: 'var(--bg-surface-subtle)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-subtle)',
        }}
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

        {accuracyPts.length >= 2 && (
          <path d={accuracyPath} fill="none" stroke="var(--accent-learning)" strokeWidth="2" strokeDasharray="5 4" />
        )}
        {masteryPts.length >= 2 && (
          <path d={masteryPath} fill="none" stroke="var(--accent-primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}

        {accuracyPts.map((p) => (
          <circle key={`a-${p.d}`} cx={p.x} cy={p.y} r={3.5} fill="var(--accent-learning)" />
        ))}
        {masteryPts.map((p) => (
          <circle key={`m-${p.d}`} cx={p.x} cy={p.y} r={4.5} fill="var(--accent-primary)" stroke="var(--bg-surface)" strokeWidth="1.5" />
        ))}

        {points.map((p, idx) => {
          const step = Math.max(1, Math.ceil(points.length / 6));
          if (idx !== 0 && idx !== points.length - 1 && idx % step !== 0) return null;
          return (
            <text key={`x-${p.date}`} x={xForIdx(idx)} y={height - 10} textAnchor="middle" fontSize="11" fill="var(--text-muted)">
              {p.date.slice(5)}
            </text>
          );
        })}
      </svg>
    </div>
  );
};

export const StudentMasteryPanel: React.FC<{ classId: string }> = ({ classId }) => {
  const navigate = useNavigate();
  const toast = useToast();
  const [evidenceScope, setEvidenceScope] = useState<LiEvidenceScope>('CLASS');
  const [groupFilter, setGroupFilter] = useState('');
  const [presetWindow, setPresetWindow] = useState<'ALL' | '7D' | '30D' | 'CUSTOM'>('ALL');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [practiceGroup, setPracticeGroup] = useState('');
  const [practiceDimPair, setPracticeDimPair] = useState('');
  const [practiceCount, setPracticeCount] = useState<number>(10);
  const [launching, setLaunching] = useState(false);

  const { fromDate, toDate } = useMemo(() => {
    if (presetWindow === 'CUSTOM') {
      return { fromDate: customFrom || undefined, toDate: customTo || undefined };
    }
    if (presetWindow === '7D' || presetWindow === '30D') {
      const days = presetWindow === '7D' ? 7 : 30;
      const d = new Date(Date.now() - days * 86400000);
      return { fromDate: d.toISOString().slice(0, 10), toDate: undefined };
    }
    return { fromDate: undefined, toDate: undefined };
  }, [presetWindow, customFrom, customTo]);

  const summaryReq = useAsync(
    () =>
      masterApi.getLearnClassMasterySummary(classId, {
        silent: true,
        evidence_scope: evidenceScope,
        from: fromDate,
        to: toDate,
        include_timeline: true,
      }),
    [classId, evidenceScope, fromDate, toDate]
  );

  const recReq = useAsync(
    () =>
      masterApi.getLearnClassRecommendations(classId, {
        evidence_scope: evidenceScope,
        silent: true,
      }),
    [classId, evidenceScope]
  );

  const d = summaryReq.data;
  const rec = recReq.data;

  const launchSession = async (payload: {
    session_kind: 'DIAGNOSTIC' | 'PRACTICE';
    target_kc_stable_keys?: string[];
    group_stable_key?: string | null;
    dimension_key?: string | null;
    dimension_value?: string | null;
    question_count?: number;
    title?: string;
    abandon_active?: boolean;
  }) => {
    setLaunching(true);
    try {
      const session = await masterApi.createLearnPracticeSession(classId, payload);
      navigate(`/learn/classes/${classId}/practice/${session.id}`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể bắt đầu phiên làm bài', detail: errMsg(ex) });
    } finally {
      setLaunching(false);
    }
  };

  const filterByGroup = <T extends { group_stable_key?: string | null }>(items: T[] = []) => {
    if (!groupFilter) return items;
    return items.filter((it) => it.group_stable_key === groupFilter);
  };

  if (summaryReq.loading && !d) return <Loading label="Đang tải tổng quan năng lực học tập…" rows={5} />;
  if (summaryReq.error) return <ErrorState error={summaryReq.error} onRetry={summaryReq.reload} />;

  if (!d || !d.enabled) {
    return (
      <Card>
        <EmptyState
          title="Chưa bật theo dõi năng lực chi tiết cho lớp học này"
          text="Bạn vẫn có thể xem điểm số, chuyên cần và chuẩn đầu ra tại các mục tương ứng."
        />
      </Card>
    );
  }

  const overall = d.overall;
  const mastered = filterByGroup(d.mastered_items || []);
  const needsImprovement = filterByGroup(d.needs_improvement_items || []);
  const insufficient = filterByGroup(d.insufficient_data_items || []);
  const taxGroups = (d.by_taxonomy_group || []).filter((g) => !groupFilter || g.code === groupFilter);
  const profileGroups = d.by_profile_group || [];
  const dimensions = Object.values(d.by_dimension || {});
  const pendingCount = Number(d.computation_details?.ungraded_interactions_count || 0);
  const availByKc = rec?.availability_by_kc || {};
  const canPractice = Boolean(rec?.enabled && rec?.recommendations_enabled && (rec?.available_safe_questions_count || 0) > 0);
  const diagInfo = rec?.diagnostic;
  const dimOptions = (rec?.dimensions_schema || []).flatMap((dim) =>
    (dim.values || dim.options || []).map((v) => ({
      dimKey: dim.key,
      dimLabel: dim.label,
      code: String(v.code || v.value || ''),
      label: v.label,
    }))
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Kiểm tra năng lực đầu vào (Diagnostic Entry Check) */}
      {rec?.enabled && rec.diagnostic_enabled && diagInfo && ['RECOMMENDED', 'IN_PROGRESS', 'OPTIONAL'].includes(diagInfo.status) && (
        <div className="m-semantic-notice" data-tone={diagInfo.status === 'IN_PROGRESS' ? 'warning' : 'info'}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <div>
              <strong>
                {diagInfo.status === 'IN_PROGRESS'
                  ? 'Bạn đang làm dở bài kiểm tra năng lực đầu vào'
                  : diagInfo.status === 'RECOMMENDED'
                    ? 'Đề xuất làm bài kiểm tra năng lực đầu vào'
                    : 'Kiểm tra đánh giá đầu vào (Tùy chọn)'}
              </strong>
              <div className="t-sub" style={{ margin: '2px 0 0' }}>
                Bài kiểm tra ngắn ({diagInfo.recommended_question_count} câu hỏi chính thức) giúp hệ thống nắm bắt nhanh các chủ điểm bạn đã vững hoặc cần ôn tập thêm.
              </div>
            </div>
            <Btn
              small
              variant="primary"
              disabled={launching}
              onClick={() => {
                if (diagInfo.status === 'IN_PROGRESS' && diagInfo.active_session_id) {
                  navigate(`/learn/classes/${classId}/practice/${diagInfo.active_session_id}`);
                } else {
                  launchSession({
                    session_kind: 'DIAGNOSTIC',
                    question_count: diagInfo.recommended_question_count || 10,
                  });
                }
              }}
            >
              {diagInfo.status === 'IN_PROGRESS' ? 'Tiếp tục bài kiểm tra' : 'Bắt đầu kiểm tra đầu vào'}
            </Btn>
          </div>
        </div>
      )}

      {/* Phiên luyện tập đang làm dở */}
      {rec?.active_session && rec.active_session.session_kind === 'PRACTICE' && rec.active_session.status === 'IN_PROGRESS' && (
        <div className="m-semantic-notice" data-tone="info">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <div>
              <strong>Phiên luyện tập đang thực hiện: {rec.active_session.title}</strong>
              <div className="t-sub tabular-nums" style={{ margin: '2px 0 0' }}>
                Đã trả lời {rec.active_session.answered_items}/{rec.active_session.total_items} câu
              </div>
            </div>
            <Btn
              small
              variant="primary"
              onClick={() => navigate(`/learn/classes/${classId}/practice/${rec.active_session!.id}`)}
            >
              Tiếp tục luyện tập
            </Btn>
          </div>
        </div>
      )}

      {/* Bộ lọc đơn giản cho học viên */}
      <Card>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12,
            alignItems: 'end',
          }}
        >
          <Field label="Phạm vi kết quả">
            <UiSelect
              className="t-input"
              value={evidenceScope}
              onChange={(e) => setEvidenceScope(e.target.value as LiEvidenceScope)}
            >
              <option value="CLASS">Trong lớp học này</option>
              <option value="PROFILE">Toàn bộ quá trình học (cùng chương trình)</option>
            </UiSelect>
          </Field>

          <Field label="Nhóm kỹ năng">
            <UiSelect className="t-input" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
              <option value="">Tất cả nhóm kỹ năng</option>
              {(d.by_taxonomy_group || []).map((g) => (
                <option key={g.code} value={g.code}>
                  {g.label}
                </option>
              ))}
            </UiSelect>
          </Field>

          <Field label="Khoảng thời gian">
            <UiSelect
              className="t-input"
              value={presetWindow}
              onChange={(e) => setPresetWindow(e.target.value as 'ALL' | '7D' | '30D' | 'CUSTOM')}
            >
              <option value="ALL">Toàn bộ thời gian</option>
              <option value="7D">7 ngày gần nhất</option>
              <option value="30D">30 ngày gần nhất</option>
              <option value="CUSTOM">Tùy chọn ngày</option>
            </UiSelect>
          </Field>

          {presetWindow === 'CUSTOM' && (
            <>
              <Field label="Từ ngày">
                <input
                  type="date"
                  className="t-input tabular-nums"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
              </Field>
              <Field label="Đến ngày">
                <input
                  type="date"
                  className="t-input tabular-nums"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </Field>
            </>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Btn
              small
              variant="ghost"
              onClick={() => {
                setEvidenceScope('CLASS');
                setGroupFilter('');
                setPresetWindow('ALL');
                setCustomFrom('');
                setCustomTo('');
              }}
            >
              Đặt lại
            </Btn>
          </div>
        </div>
      </Card>

      {/* 1. Tổng quan năng lực */}
      <Card
        title="Tổng quan năng lực của bạn"
        actions={
          d.updated_at ? (
            <span className="t-sub tabular-nums" style={{ margin: 0 }}>
              Cập nhật: {fmtDateTime(d.updated_at)}
            </span>
          ) : undefined
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {pendingCount > 0 && (
            <div className="m-semantic-notice" data-tone="info">
              <div className="tabular-nums">
                Bạn đang có <strong>{pendingCount}</strong> câu hỏi tự luận hoặc bài tập chờ giảng viên chấm điểm; các nội dung này sẽ được cập nhật sau khi có điểm chính thức.
              </div>
            </div>
          )}

          <div className="t-stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
            <StatCard
              label="Mức độ nắm vững tổng quan"
              value={overall?.metric_value !== null && overall?.metric_value !== undefined ? pctText(overall.metric_value) : 'Chưa có bài làm'}
              tone={friendlyStatTone(overall?.mastery_level_code === 'INSUFFICIENT_DATA' ? overall?.preliminary_level_code : overall?.mastery_level_code)}
              hint={
                overall?.metric_value !== null && overall?.metric_value !== undefined
                  ? friendlyMasteryName(overall.mastery_level_code === 'INSUFFICIENT_DATA' ? overall.preliminary_level_code : overall.mastery_level_code)
                  : 'Hãy hoàn thành các hoạt động học tập để bắt đầu ghi nhận'
              }
            />
            <StatCard
              label="Kiến thức đã đánh giá"
              value={`${overall?.confident_kcs ?? 0}/${overall?.total_kcs ?? 0}`}
              tone="default"
              hint={`${overall?.insufficient_kcs ?? 0} kiến thức đang tích lũy thêm minh chứng`}
            />
            <StatCard
              label="Tỷ lệ làm đúng thực tế"
              value={overall?.observed_score_ratio !== null && overall?.observed_score_ratio !== undefined ? pctText(overall.observed_score_ratio) : '—'}
              tone="success"
              hint={`${overall?.correct_evidence_count ?? 0}/${overall?.eligible_evidence_count ?? 0} câu trả lời hợp lệ`}
            />
          </div>
        </div>
      </Card>

      {/* 2. Tiến độ theo từng nhóm kỹ năng & Phần thi */}
      <div className="t-grid-2">
        <Card title="Tiến độ theo từng nhóm kỹ năng">
          {profileGroups.length === 0 && taxGroups.length === 0 ? (
            <EmptyState title="Chưa có dữ liệu nhóm kỹ năng" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {[...profileGroups, ...taxGroups].map((g, idx) => (
                <div
                  key={`${g.code}-${idx}`}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{g.label}</strong>
                    {g.metric_value !== null ? (
                      <Tone tone={friendlyLevelTone(g.mastery_level_code === 'INSUFFICIENT_DATA' ? g.preliminary_level_code : g.mastery_level_code)}>
                        <span className="tabular-nums">{pctText(g.metric_value)}</span> · {friendlyMasteryName(g.mastery_level_code === 'INSUFFICIENT_DATA' ? g.preliminary_level_code : g.mastery_level_code)}
                      </Tone>
                    ) : (
                      <Tone tone="muted">{label('liDataStatus', g.data_status || 'NO_EVIDENCE')}</Tone>
                    )}
                  </div>
                  {g.metric_value !== null ? (
                    <ProgressMeter value={pctNumber(g.metric_value)} total={100} label={`Tiến độ ${g.label}`} />
                  ) : null}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-secondary)' }} className="tabular-nums">
                    <span>Kiến thức có dữ liệu: {g.assessed_kcs}/{g.total_kcs}</span>
                    <span>
                      Làm đúng: {g.eligible_evidence_count > 0 ? `${g.correct_evidence_count}/${g.eligible_evidence_count} (${pctText(g.observed_score_ratio)})` : 'Chưa có bài làm'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Kết quả theo phần thi / hình thức đánh giá">
          {dimensions.length === 0 ? (
            <EmptyState title="Chưa có dữ liệu phân tích theo phần thi" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {dimensions.flatMap((dim) =>
                dim.items.map((it) => {
                  const hasObs = it.observed_score.eligible_evidence_count > 0;
                  return (
                    <div
                      key={`${dim.key}-${it.code}`}
                      style={{
                        padding: '10px 14px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 14 }}>{it.label}</strong>
                        <div className="t-sub tabular-nums" style={{ margin: 0 }}>
                          {hasObs
                            ? `Đúng ${it.observed_score.correct_evidence_count}/${it.observed_score.eligible_evidence_count} câu thực tế`
                            : 'Chưa có bài làm ghi nhận'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }} className="tabular-nums">
                        {hasObs ? (
                          <Tone tone={friendlyLevelTone(it.observed_score.mastery_level_code === 'INSUFFICIENT_DATA' ? it.observed_score.preliminary_level_code : it.observed_score.mastery_level_code)}>
                            Đúng {pctText(it.observed_score.metric_value)}
                          </Tone>
                        ) : (
                          <Tone tone="muted">Chưa có bài làm</Tone>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </Card>
      </div>

      {/* 3. Biểu đồ tiến bộ */}
      <Card title="Biểu đồ tiến bộ theo thời gian">
        <StudentTimelineChart points={d.progress_timeline || []} />
      </Card>

      {/* 4 & 5. Nhóm kiến thức đã thành thạo & Cần cải thiện */}
      <div className="t-grid-2">
        <Card
          title={`Kiến thức đã thành thạo (${mastered.length})`}
          actions={<Tone tone="success">Đạt mức vững</Tone>}
        >
          {mastered.length === 0 ? (
            <EmptyState
              title="Chưa có kiến thức đạt mức thành thạo"
              text="Các kiến thức bạn đạt kết quả ổn định trên ngưỡng đánh giá sẽ hiển thị tại đây."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {mastered.map((kc) => (
                <div
                  key={kc.kc_stable_key}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 14 }}>{kc.kc_name}</strong>
                    <div className="t-sub tabular-nums" style={{ margin: 0 }}>
                      {kc.group_name ? `${kc.group_name} · ` : ''}
                      Đúng {kc.correct_evidence_count}/{kc.eligible_evidence_count} câu
                    </div>
                  </div>
                  <Tone tone="success">
                    <span className="tabular-nums">{pctText(kc.metric_value)}</span> · {friendlyMasteryName(kc.mastery_level_code)}
                  </Tone>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title={`Kiến thức cần cải thiện (${needsImprovement.length})`}
          actions={<Tone tone="warning">Cần ôn tập thêm</Tone>}
        >
          {needsImprovement.length === 0 ? (
            <EmptyState
              title="Chưa ghi nhận kiến thức cần cải thiện"
              text="Hiện tại không có kiến thức nào đã đánh giá nằm dưới mức thành thạo."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {needsImprovement.map((kc) => (
                <div
                  key={kc.kc_stable_key}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 14 }}>{kc.kc_name}</strong>
                    <div className="t-sub tabular-nums" style={{ margin: 0 }}>
                      {kc.group_name ? `${kc.group_name} · ` : ''}
                      Đúng {kc.correct_evidence_count}/{kc.eligible_evidence_count} câu thực tế
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Tone tone={friendlyLevelTone(kc.mastery_level_code)}>
                      <span className="tabular-nums">{pctText(kc.metric_value)}</span> · {friendlyMasteryName(kc.mastery_level_code)}
                    </Tone>
                    {canPractice && (availByKc[kc.kc_stable_key] || 0) > 0 && (
                      <Btn
                        small
                        disabled={launching}
                        onClick={() =>
                          launchSession({
                            session_kind: 'PRACTICE',
                            target_kc_stable_keys: [kc.kc_stable_key],
                            question_count: Math.min(5, availByKc[kc.kc_stable_key] || 5),
                            abandon_active: true,
                          })
                        }
                      >
                        Luyện tập
                      </Btn>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* 6. Những kiến thức chưa đủ dữ liệu đánh giá */}
      <Card
        title={`Kiến thức chưa đủ dữ liệu đánh giá (${insufficient.length})`}
        actions={<span className="t-sub" style={{ margin: 0 }}>Chưa kết luận đạt hoặc yếu khi chưa đủ số câu hỏi tối thiểu</span>}
      >
        {insufficient.length === 0 ? (
          <EmptyState
            title="Tất cả kiến thức đã có đủ dữ liệu đánh giá"
            text="Bạn đã hoàn thành đủ số lượng câu hỏi cho toàn bộ kiến thức trong phạm vi này."
          />
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
              gap: 12,
            }}
          >
            {insufficient.map((kc) => {
              const ds = kc.data_status || 'NO_EVIDENCE';
              const minReq = kc.min_evidence_confident ?? 3;
              const qAvail = availByKc[kc.kc_stable_key] || 0;
              return (
                <div
                  key={kc.kc_stable_key}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 14 }}>{kc.kc_name}</strong>
                    <Badge kind="liDataStatus" value={ds} />
                  </div>
                  <div className="t-sub tabular-nums" style={{ margin: 0 }}>
                    {kc.group_name ? `${kc.group_name} · ` : ''}
                    {ds === 'INSUFFICIENT_EVIDENCE'
                      ? `Đang tích lũy: ${kc.eligible_evidence_count}/${minReq} câu (mức sơ bộ ${pctText(kc.metric_value)})`
                      : ds === 'PENDING'
                        ? 'Đang chờ chấm điểm bài làm của bạn'
                        : `Chưa có bài làm ghi nhận (cần ít nhất ${minReq} câu)`}
                  </div>
                  {canPractice && qAvail > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <Btn
                        small
                        disabled={launching}
                        onClick={() =>
                          launchSession({
                            session_kind: 'PRACTICE',
                            target_kc_stable_keys: [kc.kc_stable_key],
                            question_count: Math.min(5, qAvail),
                            abandon_active: true,
                          })
                        }
                      >
                        Luyện tập thêm (<span className="tabular-nums">{qAvail}</span> câu)
                      </Btn>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 7. Gợi ý bài học & Luyện tập cá nhân hóa */}
      {rec?.enabled && rec.recommendations_enabled && (
        <div className="t-grid-2" style={{ alignItems: 'start' }}>
          <Card title="Bài học được gợi ý cho bạn">
            {!rec.recommended_lessons || rec.recommended_lessons.length === 0 ? (
              <EmptyState
                title="Chưa có bài học gợi ý phù hợp"
                text="Các bài giảng liên kết với chủ điểm bạn cần củng cố sẽ xuất hiện tại đây."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {rec.recommended_lessons.map((les) => (
                  <div
                    key={les.lesson_id}
                    style={{
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface-subtle)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: '1 1 220px' }}>
                      <strong style={{ fontSize: 14 }}>{les.title}</strong>
                      <div className="t-sub tabular-nums" style={{ margin: '2px 0' }}>
                        {les.chapter_title ? `${les.chapter_title} · ` : ''}
                        {les.duration_minutes > 0 ? `${les.duration_minutes} phút · ` : ''}
                        {les.progress_status === 'COMPLETED'
                          ? 'Đã hoàn thành'
                          : les.progress_status === 'IN_PROGRESS'
                            ? 'Đang học'
                            : 'Chưa học'}
                      </div>
                      <div className="t-small" style={{ color: 'var(--text-secondary)' }}>
                        {les.reason_label}
                        {les.target_kcs.length > 0 && ` · Chủ điểm: ${les.target_kcs.map((k) => k.kc_name).join(', ')}`}
                      </div>
                    </div>
                    <Link className="t-btn t-btn--small t-btn--primary" to={`/learn/classes/${classId}/lessons/${les.lesson_id}`}>
                      {les.progress_status === 'COMPLETED' ? 'Ôn lại' : 'Mở bài học'}
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            title="Luyện tập cá nhân hóa"
            actions={
              canPractice ? (
                <span className="t-sub tabular-nums" style={{ margin: 0 }}>
                  {rec.available_safe_questions_count} câu hỏi sẵn sàng
                </span>
              ) : undefined
            }
          >
            {!canPractice ? (
              <EmptyState
                title="Chưa có câu hỏi luyện tập sẵn sàng"
                text="Giảng viên cần xuất bản câu hỏi trong kho giảng dạy và gắn chủ điểm kiến thức để mở luyện tập."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {(rec.recommended_drills || []).slice(0, 4).map((drill) => (
                  <div
                    key={drill.drill_key}
                    style={{
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: '1 1 220px' }}>
                      <strong style={{ fontSize: 14 }}>{drill.title}</strong>
                      <div className="t-sub tabular-nums" style={{ margin: '2px 0' }}>
                        {drill.subtitle} · {drill.recommended_question_count} câu
                      </div>
                      <div className="t-small" style={{ color: 'var(--text-secondary)' }}>
                        {drill.reason_label}
                      </div>
                    </div>
                    <Btn
                      small
                      variant="primary"
                      disabled={launching}
                      onClick={() =>
                        launchSession({
                          session_kind: 'PRACTICE',
                          target_kc_stable_keys: drill.target_kc_stable_keys,
                          group_stable_key: drill.group_stable_key,
                          dimension_key: drill.dimension_key,
                          dimension_value: drill.dimension_value,
                          question_count: drill.recommended_question_count,
                          title: drill.title,
                          abandon_active: true,
                        })
                      }
                    >
                      Bắt đầu luyện tập
                    </Btn>
                  </div>
                ))}

                {/* Tạo bài luyện tập tùy chọn theo nhóm kỹ năng / hình thức / số câu */}
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <strong style={{ fontSize: 13 }}>Tự chọn nội dung luyện tập</strong>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                      gap: 10,
                      alignItems: 'end',
                    }}
                  >
                    <Field label="Nhóm kỹ năng">
                      <UiSelect
                        className="t-input"
                        value={practiceGroup}
                        onChange={(e) => setPracticeGroup(e.target.value)}
                      >
                        <option value="">Tất cả nhóm</option>
                        {(d.by_taxonomy_group || []).map((g) => (
                          <option key={g.code} value={g.code}>
                            {g.label}
                          </option>
                        ))}
                      </UiSelect>
                    </Field>

                    {dimOptions.length > 0 && (
                      <Field label="Phần / Hình thức">
                        <UiSelect
                          className="t-input"
                          value={practiceDimPair}
                          onChange={(e) => setPracticeDimPair(e.target.value)}
                        >
                          <option value="">Tất cả</option>
                          {dimOptions.map((opt) => (
                            <option key={`${opt.dimKey}:${opt.code}`} value={`${opt.dimKey}:::${opt.code}`}>
                              {opt.label}
                            </option>
                          ))}
                        </UiSelect>
                      </Field>
                    )}

                    <Field label="Số câu hỏi">
                      <UiSelect
                        className="t-input tabular-nums"
                        value={String(practiceCount)}
                        onChange={(e) => setPracticeCount(Number(e.target.value) || 10)}
                      >
                        <option value="5">5 câu</option>
                        <option value="10">10 câu</option>
                        <option value="15">15 câu</option>
                      </UiSelect>
                    </Field>

                    <Btn
                      small
                      variant="primary"
                      disabled={launching}
                      onClick={() => {
                        const [dKey, dVal] = practiceDimPair ? practiceDimPair.split(':::') : ['', ''];
                        launchSession({
                          session_kind: 'PRACTICE',
                          group_stable_key: practiceGroup || null,
                          dimension_key: dKey || null,
                          dimension_value: dVal || null,
                          question_count: practiceCount,
                          abandon_active: true,
                        });
                      }}
                    >
                      Bắt đầu ngay
                    </Btn>
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 8. Lịch sử các phiên kiểm tra đầu vào & luyện tập */}
      {rec?.recent_sessions && rec.recent_sessions.length > 0 && (
        <Card title="Lịch sử luyện tập & kiểm tra đầu vào" padded={false}>
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Tên phiên</th>
                  <th>Loại</th>
                  <th>Trạng thái</th>
                  <th style={{ textAlign: 'right' }}>Số câu đúng</th>
                  <th style={{ textAlign: 'right' }}>Thời gian</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {rec.recent_sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.title}</strong>
                    </td>
                    <td>
                      <Badge kind="liPracticeSessionKind" value={s.session_kind} />
                    </td>
                    <td>
                      <Badge kind="liPracticeSessionStatus" value={s.status} />
                    </td>
                    <td className="tabular-nums" style={{ textAlign: 'right' }}>
                      {s.correct_items}/{s.total_items}
                      {s.accuracy_pct !== null ? ` (${s.accuracy_pct}%)` : ''}
                    </td>
                    <td className="tabular-nums" style={{ textAlign: 'right' }}>
                      {fmtDateTime(s.completed_at || s.started_at)}
                    </td>
                    <td>
                      <Link className="t-btn t-btn--small t-btn--ghost" to={`/learn/classes/${classId}/practice/${s.id}`}>
                        {s.status === 'IN_PROGRESS' ? 'Tiếp tục' : 'Xem lại'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};
