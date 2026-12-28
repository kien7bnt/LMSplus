import React, { useState } from 'react';
import { ApiHttpError } from '../../../../api/elearningClient';
import { CourseDetail, masterApi } from '../../../api';
import { IconCheck, IconPlus, IconRestore, IconRocket } from '../../../components/Icons';
import {
  Badge,
  Btn,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  UiSelect,
  errMsg,
  fmtDateTime,
  fmtMoney,
  label,
  useAsync,
  useToast,
} from '../../../ui';

const CourseLifecycleAndDiffSection: React.FC<{ course: CourseDetail; onChanged: () => void }> = ({
  course,
  onChanged,
}) => {
  const toast = useToast();
  const profReq = useAsync(() => masterApi.getCourseTrainingProfile(course.id), [course.id]);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('CURRENT');
  const cmpReq = useAsync(
    () => masterApi.compareCourseVersions(course.id, { from_id: fromId || undefined, to_id: toId }),
    [course.id, fromId, toId]
  );

  const [busyAction, setBusyAction] = useState(false);
  const [pushModalClass, setPushModalClass] = useState<{ id: string; code: string; title: string } | null>(null);
  const [targetVerId, setTargetVerId] = useState('');
  const [pushReason, setPushReason] = useState('Cập nhật học liệu và bài tập mới từ phiên bản ban hành');
  const [pushing, setPushing] = useState(false);

  if (profReq.loading && !profReq.data) return <Loading rows={3} />;
  if (!profReq.data) return null;

  const { lifecycle_status, version_code } = profReq.data.course;
  const { can_manage, can_approve } = profReq.data.capabilities;
  const versions = profReq.data.versions || [];

  const runLifecycle = async (
    action: 'SUBMIT_REVIEW' | 'APPROVE_PUBLISH' | 'RETURN_DRAFT' | 'DEPRECATE' | 'START_NEW_VERSION'
  ) => {
    setBusyAction(true);
    try {
      const r = await masterApi.transitionCourseLifecycle(course.id, { action });
      toast({
        tone: 'success',
        title: `Đã chuyển trạng thái: ${label('lifecycleStatus', r.lifecycle_status)}`,
        detail: r.version_label || r.version_code,
      });
      profReq.reload();
      cmpReq.reload();
      onChanged();
    } catch (ex) {
      let detail = errMsg(ex);
      if (ex instanceof ApiHttpError && ex.code === 'COURSE_HAS_UNOFFICIAL_ASSETS') {
        const items = Array.isArray(ex.detail?.unofficial_assets)
          ? (ex.detail.unofficial_assets as Array<{ kind?: string; title?: string; workflow_status?: string }>)
          : [];
        if (items.length > 0) {
          detail = `${ex.message} (${items
            .slice(0, 4)
            .map((x) => `${x.title || x.kind}: ${x.workflow_status || 'DRAFT'}`)
            .join('; ')})`;
        }
      }
      toast({ tone: 'error', title: 'Không thể chuyển trạng thái', detail });
    } finally {
      setBusyAction(false);
    }
  };

  const confirmPushToClass = async () => {
    if (!pushModalClass || !targetVerId) return;
    setPushing(true);
    try {
      const r = await masterApi.upgradeClassVersion(pushModalClass.id, {
        target_version_id: targetVerId,
        upgrade_reason: pushReason,
        confirmed: true,
      });
      toast({ tone: 'success', title: `Đã đẩy phiên bản ${r.version_label} sang lớp ${pushModalClass.code}` });
      setPushModalClass(null);
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể nâng cấp phiên bản cho lớp', detail: errMsg(ex) });
    } finally {
      setPushing(false);
    }
  };

  return (
    <div className="t-course-panel-stack">
      <Card
        title="Quy trình Phiên bản & Ban hành (Đang biên soạn → Chờ duyệt → Đã ban hành → Ngừng áp dụng)"
        actions={<Badge kind="lifecycleStatus" value={lifecycle_status} />}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <strong className="tabular-nums">Mã phiên bản hiện hành: {version_code}</strong>
            <p className="t-sub" style={{ margin: '4px 0 0' }}>
              Sửa môn đã ban hành sẽ tạo phiên bản mới: lớp đang học giữ phiên bản cũ, lớp mở sau dùng phiên bản mới
              (có tùy chọn đẩy sang lớp đang học).
            </p>
          </div>
          <div className="t-actions">
            {can_manage && lifecycle_status === 'DRAFT' && (
              <Btn variant="primary" loading={busyAction} onClick={() => runLifecycle('SUBMIT_REVIEW')}>
                Gửi duyệt ban hành
              </Btn>
            )}
            {can_approve && (lifecycle_status === 'PENDING_APPROVAL' || lifecycle_status === 'DRAFT') && (
              <Btn variant="primary" loading={busyAction} onClick={() => runLifecycle('APPROVE_PUBLISH')}>
                <IconCheck size={15} /> Phê duyệt &amp; Ban hành ({version_code})
              </Btn>
            )}
            {can_approve && lifecycle_status === 'PENDING_APPROVAL' && (
              <Btn loading={busyAction} onClick={() => runLifecycle('RETURN_DRAFT')}>
                Trả về biên soạn
              </Btn>
            )}
            {can_manage && lifecycle_status === 'PUBLISHED' && (
              <Btn
                variant="secondary"
                loading={busyAction}
                onClick={() => runLifecycle('START_NEW_VERSION')}
                icon={<IconPlus size={16} />}
              >
                Mở phiên bản biên soạn mới
              </Btn>
            )}
            {can_approve && lifecycle_status === 'PUBLISHED' && (
              <Btn variant="danger" loading={busyAction} onClick={() => runLifecycle('DEPRECATE')}>
                Ngừng áp dụng
              </Btn>
            )}
          </div>
        </div>
      </Card>

      {/* So sánh 2 phiên bản */}
      <Card title="So sánh thay đổi giữa 2 phiên bản (Bài thêm/bớt/sửa · Thời lượng · Học phí · Đánh giá)">
        <div className="t-toolbar" style={{ marginBottom: 16 }}>
          <Field label="Phiên bản gốc">
            <UiSelect className="t-input" value={fromId} onChange={(e) => setFromId(e.target.value)}>
              <option value="">-- Bản trước gần nhất --</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.version_label} ({fmtDateTime(v.published_at)})
                </option>
              ))}
            </UiSelect>
          </Field>
          <Field label="Đối chiếu với">
            <UiSelect className="t-input" value={toId} onChange={(e) => setToId(e.target.value)}>
              <option value="CURRENT">Bản hiện tại ({version_code})</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.version_label}
                </option>
              ))}
            </UiSelect>
          </Field>
        </div>

        {!cmpReq.data?.diff ? (
          <p className="t-sub" style={{ margin: 0 }}>
            Cần ít nhất 1 phiên bản đã ban hành để so sánh sự khác biệt.
          </p>
        ) : (
          <div className="t-course-tile-grid t-course-tile-grid--3">
            <div className="t-course-tile t-course-tile--subtle">
              <strong className="t-course-tile__title">Bài học thay đổi</strong>
              <p className="t-sub tabular-nums" style={{ margin: 0 }}>
                + Thêm mới: <strong>{cmpReq.data.diff.lessons_added.length}</strong> · − Lược bỏ:{' '}
                <strong>{cmpReq.data.diff.lessons_removed.length}</strong> · ✎ Chỉnh sửa:{' '}
                <strong>{cmpReq.data.diff.lessons_modified.length}</strong>
              </p>
            </div>
            <div className="t-course-tile t-course-tile--subtle">
              <strong className="t-course-tile__title">Thời lượng (LT / TH / Tự học)</strong>
              <p className="t-sub tabular-nums" style={{ margin: 0 }}>
                {cmpReq.data.diff.duration_before.theory}/{cmpReq.data.diff.duration_before.practice}/
                {cmpReq.data.diff.duration_before.self_study} tiết →{' '}
                <strong>
                  {cmpReq.data.diff.duration_after.theory}/{cmpReq.data.diff.duration_after.practice}/
                  {cmpReq.data.diff.duration_after.self_study} tiết
                </strong>
              </p>
            </div>
            <div className="t-course-tile t-course-tile--subtle">
              <strong className="t-course-tile__title">Học phí tham khảo &amp; Đầu điểm</strong>
              <p className="t-sub tabular-nums" style={{ margin: 0 }}>
                {fmtMoney(cmpReq.data.diff.tuition_before)} → <strong>{fmtMoney(cmpReq.data.diff.tuition_after)}</strong>{' '}
                ({cmpReq.data.diff.assessment_after.length} đầu điểm)
              </p>
            </div>
          </div>
        )}
      </Card>

      {/* Tùy chọn đẩy phiên bản mới sang lớp đang học */}
      {can_manage && course.classes.length > 0 && versions.length > 0 && (
        <Card title="Tùy chọn đẩy phiên bản mới sang lớp đang học">
          <div className="t-table-card t-table-wrap">
            <table
              className="t-table t-course-table t-sub-compact"
              style={{ tableLayout: 'fixed', width: '100%', minWidth: 720 }}
            >
              <colgroup>
                <col style={{ width: '44%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '22%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Lớp môn học</th>
                  <th>Trạng thái</th>
                  <th className="num">Học viên</th>
                  <th className="t-actions-col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {course.classes.map((cls) => (
                  <tr key={cls.id}>
                    <td>
                      <strong>{cls.code}</strong>
                      <span className="t-sub">{cls.title}</span>
                    </td>
                    <td>
                      <Badge kind="class" value={cls.status} />
                    </td>
                    <td className="num tabular-nums">{cls.student_count}</td>
                    <td className="t-actions-col">
                      <div className="t-course-row-actions">
                        <button
                          type="button"
                          className="t-icon-action t-icon-action--primary"
                          onClick={() => {
                            setTargetVerId(versions[0]?.id || '');
                            setPushModalClass({ id: cls.id, code: cls.code, title: cls.title });
                          }}
                          aria-label={`Đẩy phiên bản mới sang lớp ${cls.code}`}
                          title="Đẩy phiên bản mới sang lớp"
                        >
                          <IconRocket size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {pushModalClass && (
        <Modal
          title={`Đẩy phiên bản môn học sang lớp ${pushModalClass.code}`}
          onClose={() => setPushModalClass(null)}
          footer={
            <>
              <Btn onClick={() => setPushModalClass(null)}>Hủy</Btn>
              <Btn variant="primary" loading={pushing} onClick={confirmPushToClass}>
                Xác nhận nâng cấp cho lớp
              </Btn>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Chọn phiên bản ban hành đích" required>
              <UiSelect className="t-input" value={targetVerId} onChange={(e) => setTargetVerId(e.target.value)}>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.version_label} - {v.changelog_note}
                  </option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Lý do nâng cấp (lưu lịch sử kiểm toán)" required>
              <input className="t-input" value={pushReason} onChange={(e) => setPushReason(e.target.value)} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
};

export const CourseVersionsTab: React.FC<{ course: CourseDetail; onCourseChanged: () => void }> = ({
  course,
  onCourseChanged,
}) => {
  const toast = useToast();
  const canManage = course.capabilities.can_manage;
  const req = useAsync(() => masterApi.listCourseVersions(course.id), [course.id]);
  const [versionLabel, setVersionLabel] = useState('');
  const [note, setNote] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [cloneTarget, setCloneTarget] = useState<{ id: string; label: string } | null>(null);

  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishing(true);
    try {
      const created = await masterApi.publishCourseVersion(course.id, {
        version_label: versionLabel.trim() || undefined,
        changelog_note: note.trim() || undefined,
      });
      setVersionLabel('');
      setNote('');
      toast({
        tone: 'success',
        title: `Đã xuất bản Snapshot ${created.version_label}`,
        detail: 'Các lớp đang hoạt động vẫn giữ nguyên bản ghim cũ cho tới khi chủ động nâng cấp.',
      });
      req.reload();
      onCourseChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không xuất bản được phiên bản', detail: errMsg(ex) });
    } finally {
      setPublishing(false);
    }
  };

  if (req.loading) return <Loading rows={4} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  const items = req.data.items;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <CourseLifecycleAndDiffSection
        course={course}
        onChanged={() => {
          req.reload();
          onCourseChanged();
        }}
      />
      <div className="m-semantic-notice" data-tone={req.data.has_unpublished_snapshot_changes ? 'warning' : 'info'}>
        <div>
          <strong>Quy tắc phiên bản Snapshot bất biến:</strong> Mọi lớp học đang mở được ghim vào một bản Snapshot cụ
          thể. Khi bạn chỉnh sửa bài giảng ở bản nháp hiện tại, lớp đang chạy{' '}
          <strong>không bị tự động thay đổi</strong>; học viên chỉ nhận phiên bản mới cho các lớp mở sau hoặc khi được
          nâng cấp có kiểm soát.
          {req.data.has_unpublished_snapshot_changes && (
            <span style={{ display: 'block', marginTop: 6, fontWeight: 600 }}>
              Lưu ý: Khóa học hiện có thay đổi mới chưa đóng gói thành bản Snapshot.
            </span>
          )}
        </div>
      </div>

      {canManage && (
        <Card title="Xuất bản Snapshot mới từ cấu trúc hiện tại">
          <form onSubmit={publish} className="t-form-grid">
            <Field label="Nhãn phiên bản (tùy chọn)" hint="Nếu để trống, hệ thống tự đặt vN theo thứ tự">
              <input
                className="t-input"
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
                placeholder="VD: v2.0 — Học kỳ Spring 2027"
              />
            </Field>
            <Field label="Ghi chú thay đổi (Changelog)">
              <input
                className="t-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Mô tả nội dung cập nhật..."
              />
            </Field>
            <div style={{ gridColumn: '1 / -1' }}>
              <Btn type="submit" variant="primary" loading={publishing}>
                Đóng gói &amp; Xuất bản Snapshot mới
              </Btn>
            </div>
          </form>
        </Card>
      )}

      <Card title="Lịch sử Snapshot đã xuất bản" padded={false}>
        {items.length === 0 ? (
          <EmptyState
            title="Chưa có bản Snapshot nào"
            text="Hãy xuất bản phiên bản Snapshot đầu tiên (v1) để các lớp học có thể ghim nội dung ổn định."
          />
        ) : (
          <div className="t-table-wrap">
            <table
              className="t-table t-course-table t-sub-compact"
              style={{ tableLayout: 'fixed', width: '100%', minWidth: 900 }}
            >
              <colgroup>
                <col style={{ width: '15%' }} />
                <col style={{ width: canManage ? '31%' : '39%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '11%' }} />
                {canManage && <col style={{ width: '10%' }} />}
              </colgroup>
              <thead>
                <tr>
                  <th className="t-code-col">Phiên bản</th>
                  <th>Ghi chú thay đổi</th>
                  <th className="t-date-col">Ngày xuất bản</th>
                  <th>Người xuất bản</th>
                  <th className="t-num-col">Lớp đang ghim</th>
                  {canManage && <th className="t-actions-col">Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((v) => (
                  <tr key={v.id}>
                    <td className="t-code-col">
                      <div className="trn-cell-stack">
                        <strong>{v.version_label}</strong>
                        <span className="t-sub tabular-nums">#{v.version_number}</span>
                      </div>
                    </td>
                    <td>{v.changelog_note || '—'}</td>
                    <td className="t-date-col">{fmtDateTime(v.published_at)}</td>
                    <td>{v.published_by_name || '—'}</td>
                    <td className="t-num-col tabular-nums">{v.classes_using?.length ?? 0}</td>
                    {canManage && (
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => setCloneTarget({ id: v.id, label: v.version_label })}
                            aria-label={`Khôi phục phiên bản ${v.version_label} về bản nháp`}
                            title="Khôi phục về bản nháp"
                          >
                            <IconRestore size={15} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {cloneTarget && (
        <ConfirmDialog
          title={`Khôi phục Snapshot ${cloneTarget.label} về bản nháp?`}
          message="Hệ thống sẽ đồng bộ cấu trúc bài học nháp hiện tại theo đúng ảnh chụp của phiên bản này (không làm thay đổi các lớp đang chạy)."
          confirmLabel="Khôi phục bản nháp"
          onCancel={() => setCloneTarget(null)}
          onConfirm={async () => {
            try {
              const r = await masterApi.cloneVersionToDraft(course.id, cloneTarget.id);
              toast({
                tone: 'success',
                title: `Đã khôi phục bản nháp từ ${cloneTarget.label}`,
                detail: `${r.restored_lessons} bài học đã được nạp lại.`,
              });
              setCloneTarget(null);
              req.reload();
              onCourseChanged();
            } catch (ex) {
              toast({ tone: 'error', title: 'Không thể khôi phục bản nháp', detail: errMsg(ex) });
            }
          }}
        />
      )}
    </div>
  );
};
