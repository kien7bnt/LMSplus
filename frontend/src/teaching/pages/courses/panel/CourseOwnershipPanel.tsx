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
import { IconPlus } from '../../../components/Icons';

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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              padding: 16,
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-surface-subtle)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <span className="t-sub" style={{ margin: '0 0 4px', display: 'block' }}>Đơn vị chủ quản hiện hành</span>
              <strong style={{ fontSize: 16 }}>
                {own.owner?.department_code && <span className="edu-code" style={{ marginRight: 8 }}>{own.owner.department_code}</span>}
                {own.owner_department_name || 'Chưa gán đơn vị chủ quản'}
              </strong>
            </div>
            <Tone tone="success">Đơn vị chủ quản</Tone>
          </div>

          {own.relations.filter((r) => r.relation_type !== 'OWNER').length === 0 ? (
            <p className="t-sub" style={{ margin: 0 }}>
              Chưa có Đơn vị nào khác được cấp quyền phối hợp giảng dạy hoặc sử dụng môn học này.
            </p>
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Mã ĐV</th>
                    <th>Đơn vị</th>
                    <th>Vai trò đơn vị</th>
                    <th>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {own.relations.map((rel) => (
                    <tr key={rel.id}>
                      <td><span className="t-code-plain tabular-nums">{rel.department_code || '—'}</span></td>
                      <td><strong>{rel.department_name || 'Đơn vị chuyên môn'}</strong></td>
                      <td><Tone tone={RELATION_TONE[rel.relation_type]}>{RELATION_LABEL[rel.relation_type]}</Tone></td>
                      <td>{rel.note || <span className="t-sub">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {own.transfers.length > 0 && (
            <div>
              <h4 style={{ margin: '0 0 8px' }}>Lịch sử &amp; Yêu cầu chuyển giao chủ quản</h4>
              <div className="t-list">
                {own.transfers.map((tr) => (
                  <div key={tr.id} className="t-list-item">
                    <div style={{ minWidth: 0 }}>
                      <div>
                        <strong>{tr.from_department_name || 'Chưa gán'}</strong>
                        <span style={{ margin: '0 8px' }}>→</span>
                        <strong>{tr.to_department_name}</strong>
                      </div>
                      <div className="t-sub" style={{ marginTop: 4 }}>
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
          width={680}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setCollabOpen(false)} disabled={savingCollab}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="course-collab-form" loading={savingCollab}>Lưu phân quyền</Btn>
            </>
          }
        >
          <form id="course-collab-form" onSubmit={saveCollaborators} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p className="t-sub" style={{ margin: 0 }}>
              <strong>Phối hợp giảng dạy:</strong> được xem, mở lớp và tham gia soạn thảo giáo trình bản nháp. <strong>Đơn vị sử dụng:</strong> được xem đề cương và dùng môn học vào lớp/khung chương trình của đơn vị mình.
            </p>
            {collabRows.length === 0 ? (
              <EmptyState title="Chưa thêm đơn vị liên kết" text="Nhấn nút bên dưới để gán Đơn vị phối hợp hoặc sử dụng." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {collabRows.map((row, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(200px, 1.4fr) minmax(170px, 1fr) minmax(120px, 1fr) auto',
                      gap: 8,
                      alignItems: 'center',
                    }}
                  >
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
                    <Btn small variant="ghost" onClick={() => setCollabRows(collabRows.filter((_, i) => i !== idx))}>
                      Xóa
                    </Btn>
                  </div>
                ))}
              </div>
            )}
            <div>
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
               icon={<IconPlus size={14} />}>
                Thêm Đơn vị
              </Btn>
            </div>
          </form>
        </Modal>
      )}

      {transferOpen && (
        <Modal
          title="Chuyển giao quyền chủ quản môn học"
          onClose={() => setTransferOpen(false)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setTransferOpen(false)} disabled={savingTransfer}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="course-transfer-form" loading={savingTransfer}>
                {requireApproval ? 'Gửi đề xuất chuyển giao' : 'Chuyển giao ngay'}
              </Btn>
            </>
          }
        >
          <form id="course-transfer-form" className="t-form-grid" onSubmit={submitTransfer}>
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
            <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
                <input type="checkbox" checked={keepCoTeaching} onChange={(e) => setKeepCoTeaching(e.target.checked)} />
                <span>Giữ đơn vị chủ quản cũ ở vai trò Phối hợp giảng dạy</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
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
