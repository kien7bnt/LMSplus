import React, { useMemo, useState } from 'react';
import { ClassStatus, ClassSummary, DeliveryMode, teachingApi } from '../../api';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import { Btn, Field, Loading, Modal, errMsg, label, useAsync, useToast } from '../../ui';

const ALL_STATUSES: ClassStatus[] = ['DRAFT', 'UPCOMING', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'ARCHIVED'];

const DELIVERY_MODE_OPTIONS: SelectOption[] = [
  { value: 'HYBRID', label: 'Kết hợp (Hybrid)' },
  { value: 'OFFLINE', label: 'Trực tiếp' },
  { value: 'ONLINE', label: 'Trực tuyến' },
];

const STATUS_FORM_OPTIONS: SelectOption[] = ALL_STATUSES.map((s) => ({
  value: s,
  label: label('class', s),
}));

export const EditClassModal: React.FC<{
  initial: ClassSummary;
  canPickInstructor: boolean;
  onClose: () => void;
  onSaved: (cls: ClassSummary) => void;
}> = ({ initial, canPickInstructor, onClose, onSaved }) => {
  const toast = useToast();
  const [code, setCode] = useState(initial.code || '');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(initial.delivery_mode || 'HYBRID');
  const [title, setTitle] = useState(initial.title || '');
  const [instructorId, setInstructorId] = useState(
    initial.staff.find((s) => s.staff_role === 'PRIMARY_INSTRUCTOR')?.id || ''
  );
  const [startDate, setStartDate] = useState(initial.start_date || '');
  const [endDate, setEndDate] = useState(initial.end_date || '');
  const [maxStudents, setMaxStudents] = useState(initial.max_students ? String(initial.max_students) : '');
  const [room, setRoom] = useState(initial.room || '');
  const [scheduleText, setScheduleText] = useState(initial.schedule_text || '');
  const [status, setStatus] = useState<ClassStatus>(initial.status || 'DRAFT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const instructorsReq = useAsync(
    () => (canPickInstructor ? teachingApi.users('INSTRUCTOR') : Promise.resolve({ items: [] })),
    [canPickInstructor]
  );

  const instructorOptions = useMemo<SelectOption[]>(
    () =>
      (instructorsReq.data?.items || []).map((u) => ({
        value: u.id,
        code: u.code,
        label: u.department_name ? `${u.full_name} - ${u.department_name}` : u.full_name,
      })),
    [instructorsReq.data?.items]
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim() || !title.trim()) {
      setError('Vui lòng nhập mã lớp môn học và tên lớp môn học.');
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        code: code.trim().toUpperCase(),
        delivery_mode: deliveryMode,
        title: title.trim(),
        start_date: startDate || null,
        end_date: endDate || null,
        max_students: maxStudents.trim() ? Number(maxStudents) : null,
        room: room.trim(),
        schedule_text: scheduleText.trim(),
        status,
      };
      if (canPickInstructor && instructorId) {
        payload.instructor_id = instructorId;
      }
      const saved = await teachingApi.updateClass(initial.id, payload);
      toast({
        tone: 'success',
        title: 'Đã cập nhật thông tin lớp môn học',
        detail: title.trim(),
      });
      onSaved(saved);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Chỉnh sửa lớp môn học — ${initial.code}`}
      onClose={onClose}
      width={660}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="class-list-form" loading={busy}>
            Lưu thay đổi
          </Btn>
        </>
      }
    >
      <form id="class-list-form" onSubmit={submit} className="t-form-grid">
        <div className="m-semantic-notice t-field--wide" data-tone="info" style={{ padding: 12 }}>
          <div>
            <strong>Khóa học:</strong>{' '}
            {initial.cohort ? `${initial.cohort.code} — ${initial.cohort.title}` : 'Dữ liệu cũ chưa gắn khóa'}
            <br />
            <strong>Môn học:</strong>{' '}
            {initial.course ? `${initial.course.code} — ${initial.course.title}` : 'Chưa gắn môn học'}
          </div>
        </div>

        <Field label="Mã lớp môn học" required>
          <input
            className="t-input"
            value={code}
            maxLength={40}
            required
            onChange={(e) => setCode(e.target.value)}
            placeholder="VD: K26-WEB101-A"
          />
        </Field>

        <Field label="Hình thức đào tạo" asDiv>
          <SearchableSelect
            value={deliveryMode}
            onChange={(val) => setDeliveryMode(val as DeliveryMode)}
            options={DELIVERY_MODE_OPTIONS}
            searchable={false}
            ariaLabel="Hình thức đào tạo"
          />
        </Field>

        <Field label="Tên lớp môn học" required wide>
          <input
            className="t-input"
            value={title}
            maxLength={200}
            required
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Lập trình Frontend cơ bản — K26"
          />
        </Field>

        {canPickInstructor && (
          <Field label="Giảng viên phụ trách" wide asDiv>
            {instructorsReq.loading && !instructorsReq.data ? (
              <Loading rows={1} />
            ) : (
              <SearchableSelect
                value={instructorId}
                onChange={setInstructorId}
                options={instructorOptions}
                placeholder="Chọn giảng viên..."
                searchPlaceholder="Tìm theo mã, họ tên hoặc đơn vị..."
                emptyText="Chưa có giảng viên khả dụng"
                ariaLabel="Giảng viên phụ trách"
              />
            )}
          </Field>
        )}

        <Field label="Ngày bắt đầu">
          <input
            className="t-input tabular-nums"
            type="date"
            value={startDate || ''}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </Field>

        <Field label="Ngày kết thúc">
          <input
            className="t-input tabular-nums"
            type="date"
            value={endDate || ''}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </Field>

        <Field label="Sĩ số tối đa">
          <input
            className="t-input tabular-nums"
            type="number"
            min={1}
            max={1000}
            value={maxStudents}
            placeholder="VD: 35"
            onChange={(e) => setMaxStudents(e.target.value)}
          />
        </Field>

        <Field label="Phòng học / Link">
          <input
            className="t-input"
            value={room}
            maxLength={200}
            onChange={(e) => setRoom(e.target.value)}
            placeholder="VD: P.302 hoặc Google Meet"
          />
        </Field>

        <Field label="Lịch học dự kiến" wide>
          <input
            className="t-input"
            value={scheduleText}
            maxLength={300}
            onChange={(e) => setScheduleText(e.target.value)}
            placeholder="VD: Thứ 2 - 4 - 6 (18:30 - 20:30)"
          />
        </Field>

        <Field label="Trạng thái" wide asDiv>
          <SearchableSelect
            value={status}
            onChange={(val) => setStatus(val as ClassStatus)}
            options={STATUS_FORM_OPTIONS}
            searchable={false}
            ariaLabel="Trạng thái lớp môn học"
          />
        </Field>

        {error && (
          <p className="t-field__error t-field--wide" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
};
