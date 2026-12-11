import React, { useMemo, useState } from 'react';
import {
  ClassDetail,
  ClassOutcomeCell,
  ClassOutcomesData,
  OutcomeResultStatus,
  masterApi,
} from '../../api';
import { OutcomeStatusPill, formatOutcomeCode, formatOutcomeLabel, outcomeStatusText } from '../../components/OutcomeHelpers';
import {
  Btn,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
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
  useUnsavedWarning,
} from '../../ui';

type ManualChoice = 'NOT_EVALUATED' | 'PASSED' | 'FAILED';

export const ClassOutcomesTab: React.FC<{ cls: ClassDetail }> = ({ cls }) => {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('');

  const req = useAsync(
    () => masterApi.getClassOutcomes(cls.id, { q: search.trim() || undefined, status: statusFilter || undefined, outcome_id: outcomeFilter || undefined }),
    [cls.id, search, statusFilter, outcomeFilter]
  );

  // Inline dirty drafts cho các cột đánh giá thủ công: `${studentId}:${outcomeId}` -> ManualChoice
  const [pendingManual, setPendingManual] = useState<Record<string, ManualChoice>>({});
  const [savingInline, setSavingInline] = useState(false);
  const [recalcBusy, setRecalcBusy] = useState(false);

  useUnsavedWarning(Object.keys(pendingManual).length > 0);

  // Chọn học viên để đánh giá hàng loạt (§9.4)
  const [selectedStudents, setSelectedStudents] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkOutcomeId, setBulkOutcomeId] = useState('');
  const [bulkStatus, setBulkStatus] = useState<ManualChoice>('PASSED');
  const [bulkComment, setBulkComment] = useState('');
  const [bulkOverwrite, setBulkOverwrite] = useState(false);
  const [bulkOverwriteConfirmed, setBulkOverwriteConfirmed] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Chi tiết 1 ô đánh giá (§9.6)
  const [cellModal, setCellModal] = useState<{
    studentId: string;
    studentName: string;
    studentCode: string;
    outcome: ClassOutcomesData['outcomes'][number];
    cell: ClassOutcomeCell;
  } | null>(null);
  const [editComment, setEditComment] = useState('');
  const [editEvidenceUrl, setEditEvidenceUrl] = useState('');
  const [editEvidenceName, setEditEvidenceName] = useState('');
  const [editManualStatus, setEditManualStatus] = useState<ManualChoice>('NOT_EVALUATED');
  const [savingCell, setSavingCell] = useState(false);

  const cellLogsReq = useAsync(
    () => (cellModal ? masterApi.listClassOutcomeLogs(cls.id, { student_id: cellModal.studentId, outcome_id: cellModal.outcome.id }) : Promise.resolve(null)),
    [cls.id, cellModal?.studentId, cellModal?.outcome?.id]
  );

  // Chốt, Mở lại & Lịch sử toàn lớp (§13)
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [lockBusy, setLockBusy] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const classLogsReq = useAsync(() => (logsOpen ? masterApi.listClassOutcomeLogs(cls.id) : Promise.resolve(null)), [cls.id, logsOpen]);

  const data = req.data;
  const outcomes = data?.outcomes || [];
  const rows = data?.rows || [];
  const manualOutcomes = useMemo(() => outcomes.filter((o) => o.eval_method === 'INSTRUCTOR' && o.status === 'ACTIVE'), [outcomes]);
  const caps = data?.capabilities || { can_evaluate: false, can_finalize: false, can_reopen: false };

  const pendingCount = Object.keys(pendingManual).length;

  const saveInlineEvaluations = async () => {
    const entries = Object.entries(pendingManual);
    if (entries.length === 0) return;
    setSavingInline(true);
    try {
      const evaluations = entries.map(([key, manual_status]) => {
        const idx = key.indexOf(':');
        return {
          student_id: key.slice(0, idx),
          outcome_id: key.slice(idx + 1),
          manual_status,
        };
      });
      await masterApi.evaluateClassOutcomes(cls.id, { evaluations });
      setPendingManual({});
      toast({ tone: 'success', title: `Đã lưu ${evaluations.length} đánh giá chuẩn đầu ra` });
      req.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không lưu được đánh giá', detail: errMsg(err) });
    } finally {
      setSavingInline(false);
    }
  };

  const handleRecalculate = async () => {
    setRecalcBusy(true);
    try {
      await masterApi.recalculateClassOutcomes(cls.id);
      toast({ tone: 'success', title: 'Đã tính toán lại kết quả chuẩn đầu ra từ điểm học tập' });
      req.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể tính toán lại', detail: errMsg(err) });
    } finally {
      setRecalcBusy(false);
    }
  };

  const openBulkModal = () => {
    setBulkOutcomeId(manualOutcomes[0]?.id || '');
    setBulkStatus('PASSED');
    setBulkComment('');
    setBulkOverwrite(false);
    setBulkOverwriteConfirmed(false);
    setBulkOpen(true);
  };

  const submitBulk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkOutcomeId || selectedStudents.size === 0) return;
    if (bulkOverwrite && !bulkOverwriteConfirmed) {
      toast({ tone: 'info', title: 'Vui lòng tick xác nhận ghi đè kết quả đã có' });
      return;
    }
    setBulkBusy(true);
    try {
      const r = await masterApi.evaluateClassOutcomes(cls.id, {
        student_ids: [...selectedStudents],
        outcome_id: bulkOutcomeId,
        manual_status: bulkStatus,
        instructor_comment: bulkComment.trim(),
        overwrite_existing: bulkOverwrite,
      });
      toast({
        tone: 'success',
        title: `Đã cập nhật ${r.updated_count} học viên`,
        detail: r.skipped_existing_count > 0 ? `Bỏ qua ${r.skipped_existing_count} học viên đã được đánh giá trước đó.` : undefined,
      });
      setBulkOpen(false);
      setSelectedStudents(new Set());
      req.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể đánh giá hàng loạt', detail: errMsg(err) });
    } finally {
      setBulkBusy(false);
    }
  };

  const openCellDetail = (
    row: ClassOutcomesData['rows'][number],
    outcome: ClassOutcomesData['outcomes'][number],
    cell: ClassOutcomeCell
  ) => {
    setCellModal({
      studentId: row.student_id,
      studentName: row.full_name,
      studentCode: row.student_code,
      outcome,
      cell,
    });
    setEditComment(cell.instructor_comment || '');
    setEditEvidenceUrl(cell.evidence_url || '');
    setEditEvidenceName(cell.evidence_name || '');
    setEditManualStatus((cell.manual_status || cell.status || 'NOT_EVALUATED') as ManualChoice);
  };

  const saveCellDetail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cellModal) return;
    setSavingCell(true);
    try {
      await masterApi.evaluateClassOutcomes(cls.id, {
        student_id: cellModal.studentId,
        outcome_id: cellModal.outcome.id,
        manual_status: editManualStatus,
        instructor_comment: editComment.trim(),
        evidence_url: editEvidenceUrl.trim(),
        evidence_name: editEvidenceName.trim(),
      });
      toast({ tone: 'success', title: `Đã cập nhật đánh giá ${cellModal.outcome.code} cho ${cellModal.studentName}` });
      setCellModal(null);
      req.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể lưu chi tiết đánh giá', detail: errMsg(err) });
    } finally {
      setSavingCell(false);
    }
  };

  const handleFinalize = async () => {
    setLockBusy(true);
    try {
      await masterApi.finalizeClassOutcomes(cls.id);
      toast({ tone: 'success', title: 'Đã chốt kết quả chuẩn đầu ra của lớp môn học' });
      setFinalizeOpen(false);
      setPendingManual({});
      req.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể chốt kết quả', detail: errMsg(err) });
    } finally {
      setLockBusy(false);
    }
  };

  const handleReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reopenReason.trim().length < 3) return;
    setLockBusy(true);
    try {
      await masterApi.reopenClassOutcomes(cls.id, reopenReason.trim());
      toast({ tone: 'success', title: 'Đã mở lại bảng đánh giá chuẩn đầu ra' });
      setReopenOpen(false);
      setReopenReason('');
      req.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể mở lại kết quả', detail: errMsg(err) });
    } finally {
      setLockBusy(false);
    }
  };

  const toggleStudentSelection = (sid: string) => {
    setSelectedStudents((prev) => {
      const next = new Set(prev);
      if (next.has(sid)) next.delete(sid);
      else next.add(sid);
      return next;
    });
  };

  const toggleAllVisibleStudents = (checked: boolean) => {
    if (checked) setSelectedStudents(new Set(rows.map((r) => r.student_id)));
    else setSelectedStudents(new Set());
  };

  if (req.loading && !data) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-busy="true">
        <div className="t-stats">
          <div className="t-stat"><Loading rows={2} /></div>
          <div className="t-stat"><Loading rows={2} /></div>
          <div className="t-stat"><Loading rows={2} /></div>
          <div className="t-stat"><Loading rows={2} /></div>
        </div>
        <Card title="Bảng đánh giá chuẩn đầu ra học viên">
          <Loading label="Đang tải bảng đánh giá chuẩn đầu ra…" rows={4} />
        </Card>
      </div>
    );
  }
  if (req.error || !data) return <ErrorState error={req.error} onRetry={req.reload} />;

  if (!data.has_outcomes) {
    return (
      <Card title="Chuẩn đầu ra môn học">
        <EmptyState
          title="Môn học chưa khai báo chuẩn đầu ra"
          text="Môn học này không cấu hình chuẩn đầu ra; hoạt động giảng dạy, điểm danh và bảng điểm vẫn vận hành bình thường."
        />
      </Card>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Tổng quan lớp (§9.2) */}
      <div className="t-stats">
        <StatCard label="Tổng số học viên" value={data.summary.total_students} />
        <StatCard label="Số chuẩn đầu ra môn" value={data.summary.total_outcomes} />
        <StatCard label="Đạt đủ chuẩn bắt buộc" value={data.summary.passed_all_mandatory} tone="success" />
        <StatCard label="Chưa đạt / Chưa đủ dữ liệu" value={data.summary.failed_mandatory + data.summary.insufficient_or_pending} tone={data.summary.failed_mandatory > 0 ? 'warning' : 'default'} />
      </div>

      {/* Cảnh báo chốt / chênh lệch nguồn / xung đột đa lớp */}
      {data.lock.status === 'FINALIZED' && (
        <div className="m-semantic-notice" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span>
            <strong>Bảng kết quả đã chốt</strong>
            {data.lock.finalized_by_name ? ` bởi ${data.lock.finalized_by_name}` : ''}
            {data.lock.finalized_at ? ` lúc ${fmtDateTime(data.lock.finalized_at)}` : ''}. Các thay đổi điểm sẽ không tự ghi đè.
          </span>
          {caps.can_reopen && (
            <Btn small onClick={() => setReopenOpen(true)}>Mở lại để điều chỉnh</Btn>
          )}
        </div>
      )}

      {data.drift_count > 0 && (
        <div className="m-semantic-notice" data-tone="warning" role="alert">
          <strong>Cảnh báo chênh lệch dữ liệu ({data.drift_count} ô):</strong> Điểm học liệu nguồn đã thay đổi sau thời điểm chốt kết quả. Nhấn vào ô có nhãn "Lệch nguồn" để xem chênh lệch hoặc mở lại bảng kết quả để cập nhật.
        </div>
      )}

      {data.has_multi_class_conflicts && (
        <div className="m-semantic-notice" data-tone="warning" role="alert">
          <strong>Cảnh báo ghi danh đa lớp:</strong> Có học viên đang ghi danh đồng thời nhiều lớp cùng môn trong khóa học nên chưa thể xác định kết quả chính thức hoặc chốt bảng điểm.
        </div>
      )}

      {/* Tỷ lệ đạt từng chuẩn đầu ra (§9.2) */}
      <Card title="Tỷ lệ đạt theo từng chuẩn đầu ra">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
          {data.summary.outcome_pass_rates.map((r) => (
            <div
              key={r.outcome_id}
              style={{
                padding: '10px 12px',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-surface)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="t-code-plain tabular-nums">{formatOutcomeCode(r.code)}</span>
                <strong className="tabular-nums">{fmtPct(r.pass_rate_all_pct)}</strong>
              </div>
              <div style={{ fontSize: 13, marginTop: 4, fontWeight: 500 }}>{formatOutcomeLabel(r.name)}</div>
              <div className="t-sub tabular-nums" style={{ margin: '4px 0 0' }}>
                Đạt: {r.passed}/{data.summary.total_students} HV
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Bảng đánh giá trực tiếp (§9.3) */}
      <Card
        title="Bảng đánh giá chuẩn đầu ra học viên"
        actions={
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            <Btn small onClick={() => setLogsOpen(true)}>Lịch sử</Btn>
            {caps.can_evaluate && (
              <>
                <Btn small loading={recalcBusy} onClick={handleRecalculate}>
                  Tính lại từ điểm
                </Btn>
                {manualOutcomes.length > 0 && selectedStudents.size > 0 && (
                  <Btn small onClick={openBulkModal}>
                    Đánh giá hàng loạt ({selectedStudents.size})
                  </Btn>
                )}
                {pendingCount > 0 && (
                  <Btn small variant="primary" loading={savingInline} onClick={saveInlineEvaluations}>
                    Lưu đánh giá ({pendingCount})
                  </Btn>
                )}
              </>
            )}
            {caps.can_finalize && (
              <Btn small variant="primary" onClick={() => setFinalizeOpen(true)}>
                Chốt kết quả
              </Btn>
            )}
          </div>
        }
        padded={false}
      >
        <div style={{ padding: '12px 16px', display: 'flex', gap: 10, flexWrap: 'wrap', borderBottom: '1px solid var(--border-subtle)' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <SearchInput value={search} onChange={setSearch} placeholder="Tìm theo mã hoặc tên học viên…" />
          </div>
          <UiSelect className="t-input" style={{ width: 200 }} value={outcomeFilter} onChange={(e) => setOutcomeFilter(e.target.value)}>
            <option value="">Tất cả chuẩn đầu ra</option>
            {outcomes.map((o) => (
              <option key={o.id} value={o.id}>{formatOutcomeCode(o.code)} — {formatOutcomeLabel(o.name)}</option>
            ))}
          </UiSelect>
          <UiSelect className="t-input" style={{ width: 190 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Tất cả trạng thái</option>
            <option value="PASSED">Đạt</option>
            <option value="FAILED">Chưa đạt</option>
            <option value="INSUFFICIENT_DATA">Chưa đủ dữ liệu</option>
            <option value="NOT_EVALUATED">Chưa đánh giá</option>
          </UiSelect>
        </div>

        {rows.length === 0 ? (
          <div style={{ padding: 24 }}>
            <EmptyState title="Không tìm thấy học viên phù hợp" text="Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái." />
          </div>
        ) : (
          <div className="t-table-wrap t-table-wrap--sticky">
            <table className={`t-table t-table--outcomes t-sub-compact${caps.can_evaluate && manualOutcomes.length > 0 ? ' t-table--with-check' : ''}`}>
              <thead>
                <tr>
                  {caps.can_evaluate && manualOutcomes.length > 0 && (
                    <th className="t-sticky-check">
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả học viên"
                        checked={rows.length > 0 && selectedStudents.size === rows.length}
                        onChange={(e) => toggleAllVisibleStudents(e.target.checked)}
                      />
                    </th>
                  )}
                  <th className="t-sticky-col">Mã HV</th>
                  <th className="t-sticky-col-2">Họ tên học viên</th>
                  {outcomes.map((o) => (
                    <th key={o.id} style={{ minWidth: 145 }} title={`${formatOutcomeCode(o.code)}: ${formatOutcomeLabel(o.name)}`}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span className="tabular-nums">{formatOutcomeCode(o.code)} {o.is_required ? '*' : ''}</span>
                        <span style={{ fontWeight: 400, fontSize: 11, textTransform: 'none', color: 'var(--text-secondary)', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {formatOutcomeLabel(o.name)}
                        </span>
                      </div>
                    </th>
                  ))}
                  <th style={{ minWidth: 130 }}>Kết quả bắt buộc</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.student_id}>
                    {caps.can_evaluate && manualOutcomes.length > 0 && (
                      <td className="t-sticky-check">
                        <input
                          type="checkbox"
                          aria-label={`Chọn ${row.full_name}`}
                          checked={selectedStudents.has(row.student_id)}
                          onChange={() => toggleStudentSelection(row.student_id)}
                        />
                      </td>
                    )}
                    <td className="t-sticky-col">
                      <span className="t-code-plain tabular-nums">{row.student_code}</span>
                    </td>
                    <td className="t-sticky-col-2">
                      <strong
                        style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        title={row.full_name}
                      >
                        {row.full_name}
                      </strong>
                      {row.multi_class_conflict && (
                        <div className="t-sub" style={{ color: 'var(--status-danger)', margin: '2px 0 0' }}>
                          Trùng đa lớp: {row.multi_class_conflict.map((c) => c.class_code).join(', ')}
                        </div>
                      )}
                    </td>
                    {outcomes.map((o) => {
                      const cell = row.cells[o.id];
                      const pendingKey = `${row.student_id}:${o.id}`;
                      const draftChoice = pendingManual[pendingKey];
                      const currentManualVal = (draftChoice || cell?.manual_status || cell?.status || 'NOT_EVALUATED') as ManualChoice;

                      return (
                        <td key={o.id}>
                          {o.eval_method === 'INSTRUCTOR' && caps.can_evaluate && !cell?.is_finalized ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <select
                                className="t-input t-input--sm"
                                style={{
                                  minWidth: 120,
                                  borderColor: draftChoice ? 'var(--brand-primary)' : undefined,
                                }}
                                aria-label={`Đánh giá ${o.code} cho ${row.full_name}`}
                                value={currentManualVal === 'PASSED' || currentManualVal === 'FAILED' ? currentManualVal : 'NOT_EVALUATED'}
                                onChange={(e) => {
                                  const nextVal = e.target.value as ManualChoice;
                                  setPendingManual((prev) => ({ ...prev, [pendingKey]: nextVal }));
                                }}
                              >
                                <option value="NOT_EVALUATED">Chưa đánh giá</option>
                                <option value="PASSED">Đạt</option>
                                <option value="FAILED">Chưa đạt</option>
                              </select>
                              <Btn small variant="ghost" onClick={() => openCellDetail(row, o, cell)} title="Nhận xét / Minh chứng">
                                Ghi chú
                              </Btn>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openCellDetail(row, o, cell)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: 0,
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                              title="Nhấn để xem căn cứ / chi tiết đánh giá"
                            >
                              <OutcomeStatusPill
                                status={cell?.status || 'NOT_EVALUATED'}
                                pct={o.eval_method === 'SCORE' ? cell?.computed_pct : null}
                                drift={cell?.has_source_drift}
                              />
                              {cell?.config_warning && (
                                <div className="t-sub" style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--status-warning)' }}>
                                  Có cảnh báo cấu hình
                                </div>
                              )}
                            </button>
                          )}
                        </td>
                      );
                    })}
                    <td>
                      <OutcomeStatusPill status={row.overall_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Modal Đánh giá hàng loạt (§9.4) */}
      {bulkOpen && (
        <Modal
          title={`Đánh giá hàng loạt (${selectedStudents.size} học viên)`}
          onClose={() => setBulkOpen(false)}
          width={520}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setBulkOpen(false)} disabled={bulkBusy}>Hủy</Btn>
              <Btn type="submit" form="bulk-eval-form" variant="primary" loading={bulkBusy}>
                Áp dụng &amp; Lưu
              </Btn>
            </>
          }
        >
          <form id="bulk-eval-form" onSubmit={submitBulk} className="t-form-stack">
            <Field label="Chọn chuẩn đầu ra đánh giá thủ công *">
              <UiSelect className="t-input" value={bulkOutcomeId} onChange={(e) => setBulkOutcomeId(e.target.value)}>
                {manualOutcomes.map((o) => (
                  <option key={o.id} value={o.id}>{formatOutcomeCode(o.code)} — {formatOutcomeLabel(o.name)}</option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Kết quả áp dụng *">
              <UiSelect className="t-input" value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value as ManualChoice)}>
                <option value="PASSED">Đạt</option>
                <option value="FAILED">Chưa đạt</option>
              </UiSelect>
            </Field>
            <Field label="Nhận xét chung (tùy chọn)">
              <textarea
                className="t-input"
                rows={2}
                value={bulkComment}
                onChange={(e) => setBulkComment(e.target.value)}
                placeholder="Ghi chú chung áp dụng cho nhóm học viên…"
              />
            </Field>
            <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={bulkOverwrite}
                  onChange={(e) => {
                    setBulkOverwrite(e.target.checked);
                    if (!e.target.checked) setBulkOverwriteConfirmed(false);
                  }}
                />
                <span>Ghi đè lên kết quả đã đánh giá trước đó</span>
              </label>
              {bulkOverwrite && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: 'var(--status-danger)' }}>
                  <input
                    type="checkbox"
                    checked={bulkOverwriteConfirmed}
                    onChange={(e) => setBulkOverwriteConfirmed(e.target.checked)}
                  />
                  <span>Xác nhận ghi đè kết quả hiện tại của những học viên đã chấm</span>
                </label>
              )}
            </div>
          </form>
        </Modal>
      )}

      {/* Modal Chi tiết ô đánh giá (§9.6) */}
      {cellModal && (
        <Modal
          title={`${cellModal.outcome.code} — ${cellModal.studentName} (${cellModal.studentCode})`}
          onClose={() => setCellModal(null)}
          width={620}
          footer={
            cellModal.outcome.eval_method === 'INSTRUCTOR' && caps.can_evaluate && !cellModal.cell?.is_finalized ? (
              <>
                <Btn variant="ghost" onClick={() => setCellModal(null)} disabled={savingCell}>Đóng</Btn>
                <Btn type="submit" form="cell-manual-form" variant="primary" loading={savingCell}>Lưu đánh giá</Btn>
              </>
            ) : (
              <Btn variant="primary" onClick={() => setCellModal(null)}>Đóng</Btn>
            )
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong>{cellModal.outcome.name}</strong>
                {cellModal.outcome.eval_method === 'SCORE' && (
                  <div className="t-sub tabular-nums" style={{ margin: '2px 0 0' }}>
                    Ngưỡng đạt: {cellModal.outcome.pass_threshold_pct ?? 70}%
                  </div>
                )}
              </div>
              <OutcomeStatusPill
                status={cellModal.cell?.status}
                pct={cellModal.outcome.eval_method === 'SCORE' ? cellModal.cell?.computed_pct : null}
                drift={cellModal.cell?.has_source_drift}
              />
            </div>

            {cellModal.cell?.config_warning && (
              <div className="m-semantic-notice" data-tone="warning">
                {cellModal.cell.config_warning}
              </div>
            )}

            {cellModal.cell?.has_source_drift && cellModal.cell.drift_detail && (
              <div className="m-semantic-notice" data-tone="warning">
                <strong>Phát hiện chênh lệch sau khi chốt:</strong> Kết quả đã chốt là{' '}
                <strong>{cellModal.cell.drift_detail.finalized_pct !== null ? `${cellModal.cell.drift_detail.finalized_pct}% — ` : ''}{outcomeStatusText(cellModal.cell.drift_detail.finalized_status)}</strong>, nhưng dữ liệu điểm nguồn mới nhất tính ra{' '}
                <strong>{cellModal.cell.drift_detail.latest_pct !== null ? `${cellModal.cell.drift_detail.latest_pct}% — ` : ''}{outcomeStatusText(cellModal.cell.drift_detail.latest_status)}</strong>.
              </div>
            )}

            {cellModal.outcome.eval_method === 'SCORE' ? (
              cellModal.cell?.breakdown?.length > 0 ? (
                <div className="t-table-wrap">
                  <table className="t-table t-sub-compact">
                    <thead>
                      <tr>
                        <th>Nguồn đánh giá</th>
                        <th className="num">Điểm đạt</th>
                        <th className="num">Điểm tối đa</th>
                        <th>Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cellModal.cell.breakdown.map((b, i) => (
                        <tr key={i}>
                          <td>
                            <div style={{ fontWeight: 500 }}>{b.title}</div>
                            {b.parent_title && <div className="t-sub" style={{ margin: 0 }}>{b.parent_title}</div>}
                          </td>
                          <td className="num tabular-nums">{b.earned_points !== null ? b.earned_points : '—'}</td>
                          <td className="num tabular-nums">{b.max_points}</td>
                          <td>
                            {b.score_state === 'GRADED' ? (
                              <Tone tone="success">Đã có điểm</Tone>
                            ) : b.score_state === 'PENDING_GRADE' ? (
                              <Tone tone="warning">Chờ chấm</Tone>
                            ) : (
                              <Tone tone="muted">Chưa làm bài</Tone>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="t-sub">Chưa có dữ liệu điểm thành phần trong lớp môn học này.</p>
              )
            ) : (
              <form id="cell-manual-form" onSubmit={saveCellDetail} className="t-form-stack">
                {caps.can_evaluate && !cellModal.cell?.is_finalized ? (
                  <>
                    <Field label="Kết quả">
                      <UiSelect
                        className="t-input"
                        value={editManualStatus}
                        onChange={(e) => setEditManualStatus(e.target.value as ManualChoice)}
                      >
                        <option value="NOT_EVALUATED">Chưa đánh giá</option>
                        <option value="PASSED">Đạt</option>
                        <option value="FAILED">Chưa đạt</option>
                      </UiSelect>
                    </Field>
                    <Field label="Nhận xét của giảng viên (tùy chọn)">
                      <textarea
                        className="t-input"
                        rows={2}
                        value={editComment}
                        onChange={(e) => setEditComment(e.target.value)}
                      />
                    </Field>
                    <Field label="Đường dẫn minh chứng (tùy chọn)">
                      <input
                        className="t-input"
                        value={editEvidenceUrl}
                        onChange={(e) => setEditEvidenceUrl(e.target.value)}
                        placeholder="https://…"
                      />
                    </Field>
                  </>
                ) : (
                  <dl className="t-dl">
                    <dt>Người đánh giá</dt>
                    <dd>{cellModal.cell?.evaluated_by_name || '—'}</dd>
                    <dt>Thời gian</dt>
                    <dd className="tabular-nums">{cellModal.cell?.evaluated_at ? fmtDateTime(cellModal.cell.evaluated_at) : '—'}</dd>
                    <dt>Nhận xét</dt>
                    <dd>{cellModal.cell?.instructor_comment || '—'}</dd>
                    <dt>Minh chứng</dt>
                    <dd>{cellModal.cell?.evidence_url || '—'}</dd>
                  </dl>
                )}
              </form>
            )}

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
              <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>Lịch sử cập nhật gần đây</strong>
              {cellLogsReq.loading ? (
                <p className="t-sub">Đang tải…</p>
              ) : (cellLogsReq.data?.items || []).length === 0 ? (
                <p className="t-sub">Chưa ghi nhận thay đổi.</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
                  {(cellLogsReq.data?.items || []).slice(0, 8).map((lg) => (
                    <li key={lg.id} style={{ marginBottom: 4 }}>
                      <span className="tabular-nums">{fmtDateTime(lg.created_at)}</span> ·{' '}
                      <strong>{lg.actor_name || 'Hệ thống'}</strong>: {lg.previous_status ? outcomeStatusText(lg.previous_status) : '—'} → <strong>{outcomeStatusText(lg.new_status)}</strong>
                      {lg.reason ? ` (${lg.reason})` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Xác nhận Chốt kết quả (§13) */}
      {finalizeOpen && (
        <ConfirmDialog
          title="Chốt kết quả chuẩn đầu ra lớp môn học?"
          message="Sau khi chốt, giảng viên không thể chỉnh sửa trực tiếp và hệ thống sẽ không tự động ghi đè kết quả dù điểm thay đổi (chỉ cảnh báo chênh lệch nếu phát sinh)."
          confirmLabel={lockBusy ? 'Đang chốt…' : 'Xác nhận chốt kết quả'}
          onConfirm={handleFinalize}
          onCancel={() => setFinalizeOpen(false)}
        />
      )}

      {/* Modal Mở lại bảng kết quả (§13) */}
      {reopenOpen && (
        <Modal
          title="Mở lại bảng kết quả chuẩn đầu ra"
          onClose={() => setReopenOpen(false)}
          width={480}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setReopenOpen(false)} disabled={lockBusy}>Hủy</Btn>
              <Btn type="submit" form="reopen-outcomes-form" variant="primary" loading={lockBusy} disabled={reopenReason.trim().length < 3}>
                Xác nhận mở lại
              </Btn>
            </>
          }
        >
          <form id="reopen-outcomes-form" onSubmit={handleReopen} className="t-form-stack">
            <Field label="Lý do mở lại kết quả *" required>
              <textarea
                className="t-input"
                rows={3}
                required
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="VD: Điều chỉnh lại điểm bài kiểm tra sau phúc khảo của học viên…"
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* Modal Lịch sử toàn lớp */}
      {logsOpen && (
        <Modal
          title="Lịch sử đánh giá & chốt kết quả chuẩn đầu ra"
          onClose={() => setLogsOpen(false)}
          width={720}
          footer={<Btn variant="primary" onClick={() => setLogsOpen(false)}>Đóng</Btn>}
        >
          {classLogsReq.loading ? (
            <Loading label="Đang tải nhật ký…" rows={4} />
          ) : (classLogsReq.data?.items || []).length === 0 ? (
            <EmptyState title="Chưa có lịch sử chỉnh sửa" text="Các thao tác đánh giá thủ công, tự động cập nhật, chốt và mở lại sẽ được lưu tại đây." />
          ) : (
            <div className="t-table-wrap" style={{ maxHeight: 380 }}>
              <table className="t-table t-sub-compact">
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Học viên</th>
                    <th>Thay đổi</th>
                    <th>Người thực hiện</th>
                    <th>Lý do / Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {(classLogsReq.data?.items || []).map((lg) => (
                    <tr key={lg.id}>
                      <td className="tabular-nums t-nowrap">{fmtDateTime(lg.created_at)}</td>
                      <td>{lg.student_name || lg.student_code || lg.student_id}</td>
                      <td>{lg.previous_status ? outcomeStatusText(lg.previous_status) : '—'} → <strong>{outcomeStatusText(lg.new_status)}</strong></td>
                      <td>{lg.actor_name || 'Hệ thống'}</td>
                      <td>{lg.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
};
