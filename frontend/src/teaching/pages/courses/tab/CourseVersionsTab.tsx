import React, { useState } from 'react';
import { CourseDetail, masterApi } from '../../../api';
import { IconRestore } from '../../../components/Icons';
import { Btn, Card, ConfirmDialog, EmptyState, ErrorState, Field, Loading, errMsg, fmtDateTime, useAsync, useToast } from '../../../ui';
import { CourseLifecycleAndDiffPanel } from '../panel/CourseTrainingPanels';

export const CourseVersionsTab: React.FC<{ course: CourseDetail; onCourseChanged: () => void }> = ({ course, onCourseChanged }) => {
  const toast = useToast();
  const canManage = course.capabilities.can_manage;
  const req = useAsync(() => masterApi.listCourseVersions(course.id), [course.id]);
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [cloneTarget, setCloneTarget] = useState<{ id: string; label: string } | null>(null);

  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishing(true);
    try {
      const created = await masterApi.publishCourseVersion(course.id, {
        version_label: label.trim() || undefined,
        changelog_note: note.trim() || undefined,
      });
      setLabel('');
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
      <CourseLifecycleAndDiffPanel course={course} onChanged={() => { req.reload(); onCourseChanged(); }} />
      <div className="m-semantic-notice" data-tone={req.data.has_unpublished_snapshot_changes ? 'warning' : 'info'}>
        <div>
          <strong>Quy tắc phiên bản Snapshot bất biến:</strong> Mọi lớp học đang mở được ghim vào một bản Snapshot cụ thể. Khi bạn chỉnh sửa bài giảng ở bản nháp hiện tại, lớp đang chạy <strong>không bị tự động thay đổi</strong>; học viên chỉ nhận phiên bản mới cho các lớp mở sau hoặc khi được nâng cấp có kiểm soát.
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
              <input className="t-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="VD: v2.0 — Học kỳ Spring 2027" />
            </Field>
            <Field label="Ghi chú thay đổi (Changelog)">
              <input className="t-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Mô tả nội dung cập nhật..." />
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
          <EmptyState title="Chưa có bản Snapshot nào" text="Hãy xuất bản phiên bản Snapshot đầu tiên (v1) để các lớp học có thể ghim nội dung ổn định." />
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Phiên bản</th>
                  <th>Ghi chú thay đổi</th>
                  <th>Ngày xuất bản</th>
                  <th>Người xuất bản</th>
                  <th className="num">Số lớp đang ghim</th>
                  {canManage && <th className="actions">Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <strong className="tabular-nums">{v.version_label}</strong>
                      <span className="t-sub tabular-nums">#{v.version_number}</span>
                    </td>
                    <td>{v.changelog_note || <span className="t-sub">Không có ghi chú</span>}</td>
                    <td className="tabular-nums">{fmtDateTime(v.published_at)}</td>
                    <td>{v.published_by_name || '—'}</td>
                    <td className="num tabular-nums">{v.classes_using?.length ?? 0}</td>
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
