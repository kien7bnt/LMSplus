import React, { useState } from 'react';
import { masterApi } from '../../../api';
import {
  Badge,
  Btn,
  Card,
  ErrorState,
  Field,
  Loading,
  UiSelect,
  errMsg,
  fmtDateTime,
  fmtMoney,
  label,
  useAsync,
  useToast,
} from '../../../ui';
import { IconCheck, IconPlus } from '../../../components/Icons';

export const CurriculumLifecycleTab: React.FC<{
  curriculumId: string;
  onChanged: () => void;
}> = ({ curriculumId, onChanged }) => {
  const toast = useToast();
  const req = useAsync(() => masterApi.getCurriculumBlueprint(curriculumId), [curriculumId]);
  const [fromVerId, setFromVerId] = useState('');
  const [toVerId, setToVerId] = useState('CURRENT');
  const [busy, setBusy] = useState(false);

  const cmpReq = useAsync(
    () => masterApi.compareCurriculumVersions(curriculumId, { from_id: fromVerId || undefined, to_id: toVerId }),
    [curriculumId, fromVerId, toVerId]
  );

  const runLifecycle = async (
    action: 'SUBMIT_REVIEW' | 'APPROVE_PUBLISH' | 'RETURN_DRAFT' | 'DEPRECATE' | 'START_NEW_VERSION'
  ) => {
    setBusy(true);
    try {
      const r = await masterApi.transitionCurriculumLifecycle(curriculumId, { action });
      toast({
        tone: 'success',
        title: `Trạng thái Khung chương trình: ${label('curriculumLifecycleStatus', r.lifecycle_status)}`,
        detail: r.version_label || r.version,
      });
      req.reload();
      cmpReq.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể chuyển trạng thái khung', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  if (req.loading && !req.data) return <Loading rows={4} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  const data = req.data;
  const lc = data.curriculum.lifecycle_status;
  const canOperateLifecycle = data.capabilities.can_manage;
  const canApprove = data.capabilities.can_approve ?? canOperateLifecycle;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <Card
        title="Phiên bản & Ban hành Khung chương trình (Chỉ Khung Đã ban hành mới mở được lớp)"
        actions={<Badge kind="curriculumLifecycleStatus" value={lc} />}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <strong className="tabular-nums">Phiên bản hiện tại: {data.curriculum.version}</strong>
            <p className="t-sub" style={{ margin: '4px 0 0' }}>
              Khi sửa Khung đã ban hành, hệ thống tạo phiên bản mới: các khóa đang học giữ nguyên bản cũ, khóa mở mới áp dụng bản mới.
            </p>
          </div>
          {canOperateLifecycle && (
            <div className="t-actions">
              {lc === 'DRAFT' && (
                <Btn variant="primary" loading={busy} onClick={() => runLifecycle('SUBMIT_REVIEW')}>
                  Gửi duyệt ban hành
                </Btn>
              )}
              {canApprove && lc === 'PENDING_APPROVAL' && (
                <Btn variant="primary" loading={busy} onClick={() => runLifecycle('APPROVE_PUBLISH')}>
                  <IconCheck size={15} /> Ban hành chính thức ({data.curriculum.version})
                </Btn>
              )}
              {canApprove && lc === 'PENDING_APPROVAL' && (
                <Btn loading={busy} onClick={() => runLifecycle('RETURN_DRAFT')}>
                  Trả về biên soạn
                </Btn>
              )}
              {lc === 'PUBLISHED' && (
                <>
                  <Btn
                    variant="secondary"
                    loading={busy}
                    onClick={() => runLifecycle('START_NEW_VERSION')}
                    icon={<IconPlus size={16} />}
                  >
                    Mở phiên bản nháp mới
                  </Btn>
                  {canApprove && (
                    <Btn variant="danger" loading={busy} onClick={() => runLifecycle('DEPRECATE')}>
                      Ngừng áp dụng
                    </Btn>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </Card>

      <Card title="So sánh hai phiên bản Khung chương trình">
        <div className="t-toolbar" style={{ marginBottom: 16 }}>
          <Field label="Phiên bản trước">
            <UiSelect className="t-input" value={fromVerId} onChange={(e) => setFromVerId(e.target.value)}>
              <option value="">-- Bản ban hành gần nhất --</option>
              {data.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.version_label} ({fmtDateTime(v.published_at)})
                </option>
              ))}
            </UiSelect>
          </Field>
          <Field label="Đối chiếu với">
            <UiSelect className="t-input" value={toVerId} onChange={(e) => setToVerId(e.target.value)}>
              <option value="CURRENT">Bản hiện tại ({data.curriculum.version})</option>
              {data.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.version_label}
                </option>
              ))}
            </UiSelect>
          </Field>
        </div>

        {!cmpReq.data?.diff ? (
          <p className="t-sub">Cần ít nhất 1 phiên bản đã ban hành để đối chiếu thay đổi.</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)' }}>
              <strong>Môn học thêm / bớt / sửa</strong>
              <p className="t-sub tabular-nums" style={{ margin: '6px 0 0' }}>
                + Thêm: <strong>{cmpReq.data.diff.subjects_added.length}</strong> · − Bớt: <strong>{cmpReq.data.diff.subjects_removed.length}</strong> · ✎ Đổi tiết: <strong>{cmpReq.data.diff.subjects_changed.length}</strong>
              </p>
            </div>
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)' }}>
              <strong>Tổng thời lượng</strong>
              <p className="t-sub tabular-nums" style={{ margin: '6px 0 0' }}>
                {cmpReq.data.diff.periods_before} tiết → <strong>{cmpReq.data.diff.periods_after} tiết</strong>
              </p>
            </div>
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)' }}>
              <strong>Học phí &amp; Tốt nghiệp</strong>
              <p className="t-sub tabular-nums" style={{ margin: '6px 0 0' }}>
                {fmtMoney(cmpReq.data.diff.tuition_before)} → <strong>{fmtMoney(cmpReq.data.diff.tuition_after)}</strong>
                {cmpReq.data.diff.graduation_changed ? ' · Có đổi chuẩn tốt nghiệp' : ''}
              </p>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};
