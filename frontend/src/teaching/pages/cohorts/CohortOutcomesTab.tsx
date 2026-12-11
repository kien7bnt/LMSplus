import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CohortDetail,
  CohortOutcomeSyncPreview,
  CohortOutcomesReportData,
  masterApi,
} from '../../api';
import { OutcomeStatusPill, formatOutcomeCode, formatOutcomeLabel } from '../../components/OutcomeHelpers';
import { IconEye } from '../../components/Icons';
import {
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  Modal,
  SearchInput,
  StatCard,
  Tone,
  UiSelect,
  errMsg,
  fmtDateTime,
  fmtPct,
  useAsync,
  useToast,
} from '../../ui';

export const CohortOutcomesTab: React.FC<{
  cohort: CohortDetail;
  onChanged?: () => void;
}> = ({ cohort, onChanged }) => {
  const toast = useToast();
  const [viewMode, setViewMode] = useState<'overview' | 'students'>('overview');
  const [search, setSearch] = useState('');
  const [mandFilter, setMandFilter] = useState('');

  const req = useAsync(() => masterApi.getCohortOutcomesReport(cohort.id), [cohort.id]);
  const [traceStudentId, setTraceStudentId] = useState<string | null>(null);
  const [inspectPoId, setInspectPoId] = useState<string | null>(null);

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncPreview, setSyncPreview] = useState<CohortOutcomeSyncPreview | null>(null);
  const [loadingSyncPreview, setLoadingSyncPreview] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const data = req.data;
  const students = data?.students || [];
  const programOutcomes = data?.program_outcomes || [];

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (mandFilter && s.mandatory_status !== mandFilter) return false;
      if (!q) return true;
      return s.student_code.toLowerCase().includes(q) || s.full_name.toLowerCase().includes(q);
    });
  }, [students, search, mandFilter]);

  const tracedStudent = useMemo(
    () => (traceStudentId ? students.find((s) => s.student_id === traceStudentId) || null : null),
    [students, traceStudentId]
  );
  const inspectedPo = useMemo(
    () => (inspectPoId ? programOutcomes.find((p) => p.id === inspectPoId) || null : null),
    [programOutcomes, inspectPoId]
  );

  const openSyncPreviewModal = async () => {
    setSyncModalOpen(true);
    setLoadingSyncPreview(true);
    setSyncPreview(null);
    try {
      const p = await masterApi.getCohortOutcomeSyncPreview(cohort.id);
      setSyncPreview(p);
    } catch (err) {
      toast({ tone: 'error', title: 'Không kiểm tra được chênh lệch', detail: errMsg(err) });
      setSyncModalOpen(false);
    } finally {
      setLoadingSyncPreview(false);
    }
  };

  const confirmSyncFromCurriculum = async () => {
    setSyncing(true);
    try {
      await masterApi.syncCohortOutcomesFromCurriculum(cohort.id);
      toast({ tone: 'success', title: 'Đã cập nhật cấu hình chuẩn đầu ra từ khung chương trình' });
      setSyncModalOpen(false);
      req.reload();
      onChanged?.();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể đồng bộ chuẩn đầu ra', detail: errMsg(err) });
    } finally {
      setSyncing(false);
    }
  };

  if (req.loading && !data) return <Loading label="Đang tổng hợp kết quả chuẩn đầu ra khóa học…" rows={5} />;
  if (req.error || !data) return <ErrorState error={req.error} onRetry={req.reload} />;

  if (!data.has_outcomes) {
    return (
      <Card
        title="Chuẩn đầu ra khóa học"
        actions={
          cohort.capabilities.can_manage && (
            <Btn small onClick={openSyncPreviewModal}>Cập nhật từ khung chương trình</Btn>
          )
        }
      >
        <EmptyState
          title="Khóa học chưa sử dụng chuẩn đầu ra"
          text="Khung chương trình của khóa này chưa khai báo chuẩn đầu ra; hoạt động đào tạo và xét tiến độ vận hành bình thường."
        />
      </Card>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Thanh chuyển chế độ xem & đồng bộ */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div className="bento-segmented" role="tablist" aria-label="Chế độ xem chuẩn đầu ra khóa học">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'overview'}
            className={`bento-seg-btn ${viewMode === 'overview' ? 'is-active' : ''}`}
            onClick={() => setViewMode('overview')}
          >
            Tổng quan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'students'}
            className={`bento-seg-btn ${viewMode === 'students' ? 'is-active' : ''}`}
            onClick={() => setViewMode('students')}
          >
            Kết quả học viên ({students.length})
          </button>
        </div>

        <div className="t-actions" style={{ alignItems: 'center' }}>
          {data.config_synced_at && (
            <span className="t-sub tabular-nums" style={{ margin: 0 }}>
              Kế thừa lúc {fmtDateTime(data.config_synced_at)}
            </span>
          )}
          {cohort.capabilities.can_manage && (
            <Btn small onClick={openSyncPreviewModal}>
              Cập nhật từ khung chương trình
            </Btn>
          )}
        </div>
      </div>

      {/* Tổng quan (§10.2 & §10.5) */}
      <div className="t-stats">
        <StatCard label="Tổng số học viên" value={data.summary.total_students} />
        <StatCard label="Chuẩn đầu ra chương trình" value={data.summary.total_program_outcomes} hint={`${data.summary.required_program_outcomes} chuẩn bắt buộc`} />
        <StatCard
          label="Đạt đủ chuẩn bắt buộc"
          value={data.summary.students_passed_mandatory}
          tone="success"
          hint={
            data.summary.total_students > 0
              ? `${fmtPct(data.summary.pass_rate_all_pct)} tổng HV${data.summary.pass_rate_evaluated_pct !== null ? ` · ${fmtPct(data.summary.pass_rate_evaluated_pct)} trên số đã đánh giá đủ` : ''}`
              : undefined
          }
        />
        <StatCard
          label="Chưa đạt / Chưa đánh giá đủ"
          value={data.summary.students_failed_mandatory + data.summary.students_pending_mandatory}
          tone={data.summary.students_failed_mandatory > 0 ? 'warning' : 'default'}
          hint={`${data.summary.students_failed_mandatory} chưa đạt · ${data.summary.students_pending_mandatory} chưa đủ dữ liệu`}
        />
      </div>

      {data.require_mandatory_outcomes && (
        <div className="m-semantic-notice" data-tone="info">
          <strong>Điều kiện hoàn thành khóa học:</strong> Đang bật yêu cầu học viên phải đạt toàn bộ chuẩn đầu ra chương trình được đánh dấu bắt buộc.
        </div>
      )}

      {viewMode === 'overview' && (
        <>
          <Card title="Tỷ lệ đáp ứng từng chuẩn đầu ra chương trình (nhấn dòng để xem danh sách học viên)" padded={false}>
            {data.program_outcome_stats.length === 0 ? (
              <div style={{ padding: 24 }}>
                <EmptyState title="Chưa có chuẩn đầu ra chương trình" />
              </div>
            ) : (
              <div className="t-table-wrap">
                <table className="t-table t-table--outcomes t-sub-compact">
                  <thead>
                    <tr>
                      <th style={{ width: 68 }}>Mã</th>
                      <th style={{ minWidth: 165 }}>Chuẩn đầu ra chương trình</th>
                      <th style={{ width: 92 }}>Quy tắc</th>
                      <th className="num" style={{ width: 78 }}>Đạt / Tổng</th>
                      <th className="num" style={{ width: 64 }}>Chưa đạt</th>
                      <th className="num" style={{ width: 82 }}>Chưa đủ / Chấm</th>
                      <th className="num" style={{ width: 76 }}>Tỷ lệ (Tổng)</th>
                      <th className="num" style={{ width: 108 }}>Tỷ lệ (Đã đánh giá)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.program_outcome_stats.map((po) => (
                      <tr
                        key={po.id}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setInspectPoId(po.id)}
                      >
                        <td><span className="t-code-plain tabular-nums">{formatOutcomeCode(po.code)}</span></td>
                        <td>
                          <strong>{formatOutcomeLabel(po.name)}</strong>
                          {po.is_required === true && <span className="t-sub" style={{ margin: '0 0 0 6px' }}>(Bắt buộc)</span>}
                          {po.is_legacy_unconfigured && (
                            <div style={{ marginTop: 2 }}><Tone tone="warning">Chưa cấu hình quy tắc</Tone></div>
                          )}
                        </td>
                        <td>{po.aggregation_rule === 'ALL' ? 'Đạt tất cả' : po.aggregation_rule === 'ANY' ? 'Đạt ít nhất một' : '—'}</td>
                        <td className="num tabular-nums"><strong>{po.passed_count}/{po.total_students}</strong></td>
                        <td className="num tabular-nums">{po.failed_count}</td>
                        <td className="num tabular-nums">{po.insufficient_count + po.not_evaluated_count}</td>
                        <td className="num tabular-nums">{fmtPct(po.pass_rate_all_pct)}</td>
                        <td className="num tabular-nums">
                          {po.pass_rate_evaluated_pct !== null
                            ? `${fmtPct(po.pass_rate_evaluated_pct)} (${po.passed_count}/${po.fully_evaluated_students})`
                            : 'Chưa có HV đánh giá đủ'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {data.course_stats.length > 0 && (
            <Card title="Tỷ lệ đạt chuẩn đầu ra theo từng môn học" padded={false}>
              <div className="t-table-wrap">
                <table className="t-table t-table--outcomes t-sub-compact">
                  <thead>
                    <tr>
                      <th>Môn học</th>
                      <th className="num" style={{ width: 88 }}>Số chuẩn đầu ra</th>
                      <th className="num" style={{ width: 104 }}>Lượt đạt / Tổng</th>
                      <th className="num" style={{ width: 96 }}>Tỷ lệ (Tổng)</th>
                      <th className="num" style={{ width: 120 }}>Tỷ lệ (Đánh giá đủ)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.course_stats.map((cs) => (
                      <tr key={cs.course_id}>
                        <td>
                          <span className="t-code-plain tabular-nums">{cs.course_code}</span>{' '}
                          <Link to={`/teaching/courses/${cs.course_id}`} className="t-row-link">
                            <strong>{cs.course_title}</strong>
                          </Link>
                        </td>
                        <td className="num tabular-nums">{cs.outcomes_count}</td>
                        <td className="num tabular-nums">{cs.passed_cells}/{cs.total_cells}</td>
                        <td className="num tabular-nums">{fmtPct(cs.pass_rate_all_pct)}</td>
                        <td className="num tabular-nums">
                          {cs.pass_rate_evaluated_pct !== null
                            ? `${fmtPct(cs.pass_rate_evaluated_pct)} (${cs.passed_cells}/${cs.evaluated_cells})`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      {viewMode === 'students' && (
        <Card title="Bảng tổng hợp kết quả chuẩn đầu ra theo học viên" padded={false}>
          <div style={{ padding: '12px 16px', display: 'flex', gap: 10, flexWrap: 'wrap', borderBottom: '1px solid var(--border-subtle)' }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <SearchInput value={search} onChange={setSearch} placeholder="Tìm theo mã hoặc họ tên học viên…" />
            </div>
            <UiSelect className="t-input" style={{ width: 200 }} value={mandFilter} onChange={(e) => setMandFilter(e.target.value)}>
              <option value="">Tất cả trạng thái</option>
              <option value="PASSED">Đạt bắt buộc</option>
              <option value="FAILED">Chưa đạt bắt buộc</option>
              <option value="INSUFFICIENT_DATA">Chưa đủ dữ liệu</option>
              <option value="NOT_EVALUATED">Chưa đánh giá</option>
            </UiSelect>
          </div>

          {filteredStudents.length === 0 ? (
            <div style={{ padding: 24 }}>
              <EmptyState title="Không có học viên phù hợp" />
            </div>
          ) : (
            <div className="t-table-wrap t-table-wrap--sticky">
              <table className="t-table t-table--outcomes t-sub-compact">
                <thead>
                  <tr>
                    <th className="t-sticky-col">Mã HV</th>
                    <th className="t-sticky-col-2">Học viên</th>
                    {programOutcomes.map((po) => (
                      <th
                        key={po.id}
                        style={{ minWidth: 84, maxWidth: 106 }}
                        title={`${formatOutcomeCode(po.code)}: ${formatOutcomeLabel(po.name)}`}
                      >
                        <span className="tabular-nums">{formatOutcomeCode(po.code)}{po.is_required ? ' *' : ''}</span>
                        <div style={{ fontWeight: 400, fontSize: 11, textTransform: 'none', color: 'var(--text-secondary)', maxWidth: 98, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {formatOutcomeLabel(po.name)}
                        </div>
                      </th>
                    ))}
                    <th className="num" style={{ width: 54 }}>Đạt</th>
                    <th style={{ width: 92 }}>Bắt buộc</th>
                    <th className="t-actions-col">Truy xuất</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.map((st) => (
                    <tr key={st.student_id}>
                      <td className="t-sticky-col">
                        <span className="t-code-plain tabular-nums">{st.student_code}</span>
                      </td>
                      <td className="t-sticky-col-2">
                        <strong
                          style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          title={st.full_name}
                        >
                          {st.full_name}
                        </strong>
                        {st.missing_mandatory_outcomes.length > 0 && (
                          <div className="t-sub" style={{ margin: '2px 0 0', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            Thiếu: {st.missing_mandatory_outcomes.map((m) => formatOutcomeCode(m.code)).join(', ')}
                          </div>
                        )}
                      </td>
                      {programOutcomes.map((po) => {
                        const cell = st.cells[po.id];
                        return (
                          <td key={po.id}>
                            <OutcomeStatusPill status={cell?.status || 'NOT_EVALUATED'} />
                          </td>
                        );
                      })}
                      <td className="num tabular-nums">
                        <strong>{st.passed_count}/{st.total_outcomes}</strong>
                      </td>
                      <td>
                        <OutcomeStatusPill status={st.mandatory_status} />
                      </td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => setTraceStudentId(st.student_id)}
                            aria-label={`Truy xuất chuẩn đầu ra của ${st.full_name}`}
                            title="Truy xuất căn cứ đánh giá"
                          >
                            <IconEye size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Modal truy xuất căn cứ đánh giá từng học viên (§10.4) */}
      {tracedStudent && (
        <Modal
          title={`Truy xuất chuẩn đầu ra — ${tracedStudent.full_name} (${tracedStudent.student_code})`}
          onClose={() => setTraceStudentId(null)}
          width={760}
          footer={<Btn variant="primary" onClick={() => setTraceStudentId(null)}>Đóng</Btn>}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span className="tabular-nums">
                Đạt tổng cộng <strong>{tracedStudent.passed_count}/{tracedStudent.total_outcomes}</strong> chuẩn đầu ra chương trình
              </span>
              <OutcomeStatusPill status={tracedStudent.mandatory_status} />
            </div>

            {tracedStudent.missing_mandatory_outcomes.length > 0 && (
              <div className="m-semantic-notice" data-tone="warning">
                <strong>Chuẩn đầu ra bắt buộc chưa hoàn thành:</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {tracedStudent.missing_mandatory_outcomes.map((m) => (
                    <li key={m.id}>{formatOutcomeCode(m.code)} — {formatOutcomeLabel(m.name)}</li>
                  ))}
                </ul>
              </div>
            )}

            {programOutcomes.map((po) => {
              const cell = tracedStudent.cells[po.id];
              return (
                <div
                  key={po.id}
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <span className="t-code-plain tabular-nums">{formatOutcomeCode(po.code)}</span>{' '}
                      <strong>{formatOutcomeLabel(po.name)}</strong>
                      <span className="t-sub" style={{ margin: '0 0 0 8px' }}>
                        ({po.aggregation_rule === 'ALL' ? 'Đạt tất cả' : 'Đạt ít nhất một'})
                      </span>
                    </div>
                    <OutcomeStatusPill status={cell?.status || 'NOT_EVALUATED'} />
                  </div>

                  {cell?.warning && (
                    <div className="t-sub" style={{ margin: '6px 0 0', color: 'var(--status-warning)' }}>
                      {cell.warning}
                    </div>
                  )}

                  {(cell?.evidence_items || []).length > 0 && (
                    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {cell.evidence_items.map((ev, idx) => (
                        <div
                          key={idx}
                          style={{
                            padding: '8px 10px',
                            background: 'var(--bg-surface-subtle)',
                            borderRadius: 'var(--radius-sm)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div>
                            <div style={{ fontSize: 13 }}>
                              <strong>{ev.course_code}.{formatOutcomeCode(ev.subject_outcome_code)}</strong> — {formatOutcomeLabel(ev.subject_outcome_name)}
                              {ev.class_code && ev.class_id && (
                                <Link to={`/teaching/classes/${ev.class_id}?tab=outcomes`} className="t-row-link" style={{ marginLeft: 8, fontSize: 12 }}>
                                  Lớp {ev.class_code}
                                </Link>
                              )}
                            </div>
                            {ev.instructor_comment && (
                              <div className="t-sub" style={{ margin: '2px 0 0' }}>Nhận xét: {ev.instructor_comment}</div>
                            )}
                            {ev.warning && (
                              <div className="t-sub" style={{ margin: '2px 0 0', color: 'var(--status-warning)' }}>{ev.warning}</div>
                            )}
                          </div>
                          <OutcomeStatusPill status={ev.status} pct={ev.eval_method === 'SCORE' ? ev.computed_pct : null} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Modal>
      )}

      {/* Modal danh sách học viên theo 1 chuẩn đầu ra (§10.2) */}
      {inspectedPo && (
        <Modal
          title={`${formatOutcomeCode(inspectedPo.code)} — ${formatOutcomeLabel(inspectedPo.name)}`}
          onClose={() => setInspectPoId(null)}
          width={640}
          footer={<Btn variant="primary" onClick={() => setInspectPoId(null)}>Đóng</Btn>}
        >
          <div className="t-table-wrap" style={{ maxHeight: 380 }}>
            <table className="t-table t-sub-compact">
              <thead>
                <tr>
                  <th>Mã HV</th>
                  <th>Học viên</th>
                  <th>Kết quả</th>
                </tr>
              </thead>
              <tbody>
                {students.map((st) => (
                  <tr key={st.student_id}>
                    <td><span className="t-code-plain tabular-nums">{st.student_code}</span></td>
                    <td>{st.full_name}</td>
                    <td><OutcomeStatusPill status={st.cells[inspectedPo.id]?.status || 'NOT_EVALUATED'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {/* Modal xem trước & đồng bộ từ khung chương trình (§8.3) */}
      {syncModalOpen && (
        <Modal
          title="Cập nhật cấu hình chuẩn đầu ra từ khung chương trình"
          onClose={() => setSyncModalOpen(false)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setSyncModalOpen(false)} disabled={syncing}>Đóng</Btn>
              {syncPreview?.can_sync && (
                <Btn variant="primary" loading={syncing} onClick={confirmSyncFromCurriculum}>
                  Xác nhận đồng bộ
                </Btn>
              )}
            </>
          }
        >
          {loadingSyncPreview ? (
            <Loading label="Đang kiểm tra thay đổi…" rows={3} />
          ) : !syncPreview ? null : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {!syncPreview.can_sync && syncPreview.block_reason && (
                <div className="m-semantic-notice" data-tone="warning">
                  {syncPreview.block_reason}
                </div>
              )}
              <dl className="t-dl">
                <dt>CĐR chương trình thêm mới</dt>
                <dd>{syncPreview.diff.program_outcomes_added.length}</dd>
                <dt>CĐR chương trình bị gỡ</dt>
                <dd>{syncPreview.diff.program_outcomes_removed.length}</dd>
                <dt>CĐR môn học thêm mới</dt>
                <dd>{syncPreview.diff.subject_outcomes_added.length}</dd>
                <dt>Liên kết tổng hợp</dt>
                <dd className="tabular-nums">{syncPreview.diff.links_before} → {syncPreview.diff.links_after}</dd>
              </dl>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
};
