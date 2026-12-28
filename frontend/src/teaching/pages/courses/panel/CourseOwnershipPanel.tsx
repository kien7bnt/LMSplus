/**
 * Panel Quản lý Đơn vị Chủ quản, Khoa/Bộ môn Phối hợp (CO_TEACHING / CONSUMER)
 * và Quy trình Chuyển giao Chủ quản Môn học (Phase 2 §4.10).
 */
import React, { useMemo, useState } from 'react';
import { masterApi, teachingApi } from '../../../api';
import { Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  Tone,
  errMsg,
  fmtDate,
  useAsync,
  useToast, UiSelect } from '../../../ui';
import { IconPlus, IconTrash } from '../../../components/Icons';

const RELATION_LABEL: Record<'OWNER' | 'CO_TEACHING' | 'CONSUMER', string> = {
  OWNER: 'Chủ quản môn học',
  CO_TEACHING: 'Phối hợp giảng dạy',
  CONSUMER: 'Đơn vị sử dụng',
};

const RELATION_TONE: Record<'OWNER' | 'CO_TEACHING' | 'CONSUMER', 'success' | 'info' | 'muted'> = {
  OWNER: 'success',
  CO_TEACHING: 'info',
  CONSUMER: 'muted',
};

const TRANSFER_STATUS_LABEL: Record<'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED', string> = {
  PENDING: 'Chờ phê duyệt',
  APPROVED: 'Đã phê duyệt',
  REJECTED: 'Đã từ chối',
  COMPLETED: 'Đã hoàn tất',
};

const TRANSFER_STATUS_TONE: Record<'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED', 'warning' | 'success' | 'danger' | 'info'> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  COMPLETED: 'success',
};

export const CourseOwnershipPanel: React.FC<{ courseId: string; onChanged?: () => void }> = ({ courseId, onChanged }) => {
  const toast = useToast();
  const req = useAsync(async () => {
    const [own, depts] = await Promise.all([
      masterApi.getCourseOwnership(courseId),
      teachingApi.listDepartments({ active_only: 1 }),
    ]);
    return { own, departments: depts.items || [] };
  }, [courseId]);

  const [collabOpen, setCollabOpen] = useState(false);
  const [collabRows, setCollabRows] = useState<Array<{ department_id: string; relation_type: 'CO_TEACHING' | 'CONSUMER'; note: string }>>([]);
  const [savingCollab, setSavingCollab] = useState(false);

  const [transferOpen, setTransferOpen] = useState(false);
  const [toDeptId, setToDeptId] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [keepCoTeaching, setKeepCoTeaching] = useState(true);
  const [requireApproval, setRequireApproval] = useState(true);
  const [transferReason, setTransferReason] = useState('');
  const [savingTransfer, setSavingTransfer] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const deptList = req.data?.departments || [];
  const deptNameMap = useMemo(() => new Map(deptList.map((d) => [d.id, `${d.code} — ${d.name}`])), [deptList]);

  if (req.loading && !req.data) return <Loading rows={2} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  const { own } = req.data;
  const nonOwnerDepts = deptList.filter((d) => d.id !== own.owner_department_id);
  const ownerRel = own.relations.find((r) => r.relation_type === 'OWNER');
  const linkedRels = own.relations.filter((r) => r.relation_type !== 'OWNER');
  const ownerCode = own.owner?.department_code || ownerRel?.department_code || '';
  const ownerName = own.owner_department_name || ownerRel?.department_name || 'Chưa gán đơn vị chủ quản';
  const ownerNote = ownerRel?.note?.trim() || '';

  const openCollabModal = () => {
    const existing = own.relations
      .filter((r) => r.relation_type !== 'OWNER')
      .map((r) => ({
        department_id: r.department_id,
        relation_type: r.relation_type as 'CO_TEACHING' | 'CONSUMER',
        note: r.note || '',
      }));
    setCollabRows(existing);
    setCollabOpen(true);
  };

  const openTransferModal = () => {
    setToDeptId(nonOwnerDepts[0]?.id || '');
    setEffectiveDate(new Date().toISOString().slice(0, 10));
    setKeepCoTeaching(true);
    setRequireApproval(true);
    setTransferReason('');
    setTransferOpen(true);
  };

  const saveCollaborators = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCollab(true);
    try {
      const clean = collabRows.filter((r) => Boolean(r.department_id));
      await masterApi.updateCourseCollaborators(courseId, clean);
      toast({ tone: 'success', title: 'Đã cập nhật đơn vị phối hợp & sử dụng môn học' });
      setCollabOpen(false);
      req.reload();
      onChanged?.();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể cập nhật phân quyền đơn vị', detail: errMsg(ex) });
    } finally {
      setSavingCollab(false);
    }
  };

  const submitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toDeptId) return;
    setSavingTransfer(true);
    try {
      const created = await masterApi.requestCourseOwnershipTransfer(courseId, {
        to_department_id: toDeptId,
        effective_date: effectiveDate || undefined,
        keep_previous_as_co_teaching: keepCoTeaching,
        reason: transferReason.trim(),
        require_approval: requireApproval,
      });
      toast({
        tone: 'success',
        title: created.status === 'PENDING' ? 'Đã gửi yêu cầu chuyển giao chủ quản' : 'Đã chuyển giao đơn vị chủ quản môn học',
      });
      setTransferOpen(false);
      req.reload();
      onChanged?.();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể chuyển giao chủ quản', detail: errMsg(ex) });
    } finally {
      setSavingTransfer(false);
    }
  };

  const decideTransfer = async (transferId: string, decision: 'APPROVE' | 'REJECT') => {
    setDecidingId(transferId);
    try {
      await masterApi.decideCourseOwnershipTransfer(courseId, transferId, decision);
      toast({
        tone: decision === 'APPROVE' ? 'success' : 'info',
        title: decision === 'APPROVE' ? 'Đã phê duyệt chuyển giao đơn vị chủ quản' : 'Đã từ chối yêu cầu chuyển giao',
      });
      req.reload();
      onChanged?.();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể xử lý yêu cầu chuyển giao', detail: errMsg(ex) });
    } finally {
      setDecidingId(null);
    }
  };

  return (
    <>
      <Card
        title="Đơn vị chủ quản & Phân quyền liên đơn vị"
        actions={
          <div className="t-actions">
            {own.capabilities.can_manage_collaborators && (
              <Btn small variant="secondary" onClick={openCollabModal}>
                Phối hợp &amp; Sử dụng
              </Btn>
            )}
            {own.capabilities.can_transfer_ownership && nonOwnerDepts.length > 0 && (
              <Btn small onClick={openTransferModal}>
                Chuyển giao chủ quản
              </Btn>
            )}
          </div>
        }
      >
        <div className="t-course-panel-body" style={{ gap: 12 }}>
          <div className="t-own-grid">
            <section className="t-own-col t-own-col--owner" aria-label="Đơn vị chủ quản">
              <div className="t-own-head">
                <span className="t-own-label">Đơn vị chủ quản</span>
                <Tone tone="success">{RELATION_LABEL.OWNER}</Tone>
              </div>
              <div className="t-own-item">
                <div className="t-own-item__main">
                  {ownerCode && <span className="edu-code tabular-nums">{ownerCode}</span>}
                  <strong className="t-own-item__name">{ownerName}</strong>
                </div>
                {ownerNote && <span className="t-own-item__note">{ownerNote}</span>}
              </div>
            </section>

            <section className="t-own-col" aria-label="Đơn vị phối hợp và sử dụng">
              <div className="t-own-head">
                <span className="t-own-label">
                  Phối hợp &amp; sử dụng{' '}
                  <span className="tabular-nums">({linkedRels.length})</span>
                </span>
              </div>
              {linkedRels.length === 0 ? (
                <p className="t-own-empty">
                  Chưa có đơn vị nào được cấp quyền phối hợp hoặc sử dụng môn học này.
                </p>
              ) : (
                <div className="t-own-table-wrap">
                  <table className="t-own-table" style={{ tableLayout: 'fixed', width: '100%' }}>
                    <colgroup>
                      <col style={{ width: '68%' }} />
                      <col style={{ width: '32%' }} />
                    </colgroup>
                    <tbody>
                      {linkedRels.map((rel) => (
                        <tr key={rel.id}>
                          <td>
                            <div className="t-own-item">
                              <div className="t-own-item__main">
                                {rel.department_code && <span className="edu-code tabular-nums">{rel.department_code}</span>}
                                <span className="t-own-item__name" title={rel.department_name || 'Đơn vị chuyên môn'}>
                                  {rel.department_name || 'Đơn vị chuyên môn'}
                                </span>
                              </div>
                              {rel.note?.trim() && (
                                <span className="t-own-item__note" title={rel.note.trim()}>
                                  {rel.note.trim()}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="t-own-table__role">
                            <Tone tone={RELATION_TONE[rel.relation_type]}>{RELATION_LABEL[rel.relation_type]}</Tone>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {own.transfers.length > 0 && (
            <div className="t-own-transfers">
              <h4 className="t-own-label" style={{ margin: '0 0 8px' }}>
                Lịch sử &amp; yêu cầu chuyển giao chủ quản ({own.transfers.length})
              </h4>
              <div className="t-list">
                {own.transfers.map((tr) => (
                  <div key={tr.id} className="t-list-item">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13 }}>
                        <strong>{tr.from_department_name || 'Chưa gán'}</strong>
                        <span style={{ margin: '0 8px' }}>→</span>
                        <strong>{tr.to_department_name}</strong>
                      </div>
                      <div className="t-sub" style={{ marginTop: 4, fontSize: 11 }}>
                        <Tone tone={TRANSFER_STATUS_TONE[tr.status]}>{TRANSFER_STATUS_LABEL[tr.status]}</Tone>
                        {' · '}Ngày hiệu lực: {fmtDate(tr.effective_date)}
                        {tr.keep_previous_as_co_teaching ? ' · Giữ ĐV cũ làm Phối hợp giảng dạy' : ''}
                        {tr.reason ? ` · Lý do: ${tr.reason}` : ''}
                      </div>
                    </div>
                    {tr.status === 'PENDING' && own.capabilities.can_decide_transfer && (
                      <div className="t-actions">
                        <Btn
                          small
                          variant="primary"
                          loading={decidingId === tr.id}
                          onClick={() => decideTransfer(tr.id, 'APPROVE')}
                        >
                          Phê duyệt
                        </Btn>
                        <Btn
                          small
                          variant="danger"
                          loading={decidingId === tr.id}
                          onClick={() => decideTransfer(tr.id, 'REJECT')}
                        >
                          Từ chối
                        </Btn>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>

      {collabOpen && (
        <Modal
          title="Đơn vị phối hợp giảng dạy & Đơn vị sử dụng"
          onClose={() => setCollabOpen(false)}
          width={900}
          footer={
            <>
              <Btn variant="secondary" onClick={() => setCollabOpen(false)} disabled={savingCollab}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="course-collab-form" loading={savingCollab}>Lưu phân quyền</Btn>
            </>
          }
        >
          <form id="course-collab-form" className="t-own-modal" onSubmit={saveCollaborators}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
              <p className="t-own-modal__hint" style={{ flex: 1, minWidth: 0 }}>
                <strong>Phối hợp giảng dạy:</strong> được xem, mở lớp và tham gia soạn thảo giáo trình bản nháp.{' '}
                <strong>Đơn vị sử dụng:</strong> được xem đề cương và dùng môn học vào lớp/khung chương trình của đơn vị mình.
              </p>
              <Btn
                small
                variant="secondary"
                onClick={() =>
                  setCollabRows([
                    ...collabRows,
                    { department_id: nonOwnerDepts[0]?.id || '', relation_type: 'CO_TEACHING', note: '' },
                  ])
                }
                disabled={nonOwnerDepts.length === 0}
                icon={<IconPlus size={14} />}
              >
                Thêm Đơn vị
              </Btn>
            </div>
            {collabRows.length === 0 ? (
              <EmptyState title="Chưa thêm đơn vị liên kết" text="Nhấn nút Thêm Đơn vị ở góc trên bên phải để gán Đơn vị phối hợp hoặc sử dụng." />
            ) : (
              <div className="t-table-card t-table-wrap">
                <table
                  className="t-table t-course-table t-sub-compact t-own-edit-table"
                  style={{ tableLayout: 'fixed', width: '100%', minWidth: 740 }}
                >
                  <colgroup>
                    <col style={{ width: '40%' }} />
                    <col style={{ width: '24%' }} />
                    <col style={{ width: '29%' }} />
                    <col style={{ width: '7%' }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>Đơn vị</th>
                      <th>Vai trò</th>
                      <th>Ghi chú</th>
                      <th style={{ textAlign: 'center' }} aria-label="Xóa" />
                    </tr>
                  </thead>
                  <tbody>
                    {collabRows.map((row, idx) => (
                      <tr key={idx}>
                        <td>
                          <UiSelect
                            className="t-input"
                            aria-label={`Đơn vị liên kết ${idx + 1}`}
                            value={row.department_id}
                            onChange={(e) => {
                              const next = [...collabRows];
                              next[idx] = { ...row, department_id: e.target.value };
                              setCollabRows(next);
                            }}
                            required
                          >
                            <option value="">-- Chọn đơn vị --</option>
                            {nonOwnerDepts.map((d) => (
                              <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
                            ))}
                          </UiSelect>
                        </td>
                        <td>
                          <UiSelect
                            className="t-input"
                            aria-label={`Vai trò đơn vị ${idx + 1}`}
                            value={row.relation_type}
                            onChange={(e) => {
                              const next = [...collabRows];
                              next[idx] = { ...row, relation_type: e.target.value as 'CO_TEACHING' | 'CONSUMER' };
                              setCollabRows(next);
                            }}
                          >
                            <option value="CO_TEACHING">Phối hợp giảng dạy</option>
                            <option value="CONSUMER">Đơn vị sử dụng</option>
                          </UiSelect>
                        </td>
                        <td>
                          <input
                            className="t-input"
                            aria-label={`Ghi chú liên kết ${idx + 1}`}
                            placeholder="Ghi chú…"
                            value={row.note}
                            onChange={(e) => {
                              const next = [...collabRows];
                              next[idx] = { ...row, note: e.target.value };
                              setCollabRows(next);
                            }}
                          />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <Btn
                            small
                            variant="ghost"
                            aria-label={`Xóa đơn vị liên kết ${idx + 1}`}
                            title="Xóa"
                            className="t-own-edit-del"
                            onClick={() => setCollabRows(collabRows.filter((_, i) => i !== idx))}
                            icon={<IconTrash size={14} />}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </form>
        </Modal>
      )}

      {transferOpen && (
        <Modal
          title="Chuyển giao quyền chủ quản môn học"
          onClose={() => setTransferOpen(false)}
          width={660}
          footer={
            <>
              <Btn variant="secondary" onClick={() => setTransferOpen(false)} disabled={savingTransfer}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="course-transfer-form" loading={savingTransfer}>
                {requireApproval ? 'Gửi đề xuất chuyển giao' : 'Chuyển giao ngay'}
              </Btn>
            </>
          }
        >
          <form id="course-transfer-form" className="t-form-grid t-own-modal t-own-transfer-form" onSubmit={submitTransfer}>
            <Field label="Đơn vị chủ quản hiện tại" wide>
              <input
                className="t-input"
                value={own.owner_department_id ? deptNameMap.get(own.owner_department_id) || own.owner_department_name : 'Chưa gán'}
                disabled
              />
            </Field>
            <Field label="Chuyển giao sang đơn vị mới" required>
              <UiSelect className="t-input" value={toDeptId} onChange={(e) => setToDeptId(e.target.value)} required>
                {nonOwnerDepts.map((d) => (
                  <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Ngày hiệu lực">
              <input type="date" className="t-input" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
            </Field>
            <Field label="Lý do chuyển giao" wide>
              <textarea
                className="t-input"
                rows={3}
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="VD: Điều chuyển học phần về Bộ môn chuyên trách mới…"
              />
            </Field>
            <div className="t-own-checks">
              <label className="t-own-check">
                <input type="checkbox" checked={keepCoTeaching} onChange={(e) => setKeepCoTeaching(e.target.checked)} />
                <span>Giữ đơn vị chủ quản cũ ở vai trò Phối hợp giảng dạy</span>
              </label>
              <label className="t-own-check">
                <input type="checkbox" checked={requireApproval} onChange={(e) => setRequireApproval(e.target.checked)} />
                <span>Tạo phiếu chờ Ban đào tạo / Quản trị phê duyệt trước khi hiệu lực</span>
              </label>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
};
