import React, { useMemo, useState } from 'react';
import { ClassOrigin, ClassStatus, ClassSummary, CohortSummary, Course, DeliveryMode, masterApi, teachingApi } from '../../api';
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

export const ClassFormModal: React.FC<{
  initial?: ClassSummary;
  defaultCourseId?: string;
  canPickInstructor: boolean;
  onClose: () => void;
  onSaved: (cls: ClassSummary) => void;
}> = ({ initial, defaultCourseId, canPickInstructor, onClose, onSaved }) => {
  const toast = useToast();
  const [courseId, setCourseId] = useState(initial?.course?.id || defaultCourseId || '');
  const [code, setCode] = useState(initial?.code || '');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(initial?.delivery_mode || 'HYBRID');
  const [title, setTitle] = useState(initial?.title || '');
  const [classOrigin, setClassOrigin] = useState<ClassOrigin>(
    initial?.class_origin || (initial ? (initial.cohort_id || initial.cohort?.id ? 'COHORT_LINKED' : 'STANDALONE') : 'COHORT_LINKED')
  );
  const [cohortId, setCohortId] = useState(initial?.cohort_id || initial?.cohort?.id || '');
  const [standaloneReason, setStandaloneReason] = useState(initial?.standalone_reason || '');
  const [instructorId, setInstructorId] = useState(
    initial?.staff.find((s) => s.staff_role === 'PRIMARY_INSTRUCTOR')?.id || ''
  );
  const [startDate, setStartDate] = useState(initial?.start_date || '');
  const [endDate, setEndDate] = useState(initial?.end_date || '');
  const [maxStudents, setMaxStudents] = useState(initial?.max_students ? String(initial.max_students) : '');
  const [room, setRoom] = useState(initial?.room || '');
  const [scheduleText, setScheduleText] = useState(initial?.schedule_text || '');
  const [status, setStatus] = useState<ClassStatus>(initial?.status || 'DRAFT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const coursesReq = useAsync(() => teachingApi.courses({ page_size: 100 }), []);
  const cohortsReq = useAsync(
    () => masterApi.listCohorts({ page_size: 100 }).catch(() => ({ items: [] as CohortSummary[] })),
    []
  );
  const instructorsReq = useAsync(
    () => (canPickInstructor ? teachingApi.users('INSTRUCTOR') : Promise.resolve({ items: [] })),
    [canPickInstructor]
  );

  const availableCourses: Course[] = useMemo(
    () =>
      (coursesReq.data?.items || []).filter(
        (c) => (c.status !== 'ARCHIVED' && c.status !== 'INACTIVE') || c.id === initial?.course?.id
      ),
    [coursesReq.data?.items, initial?.course?.id]
  );
  const availableCohorts: CohortSummary[] = cohortsReq.data?.items || [];

  const courseOptions = useMemo<SelectOption[]>(
    () =>
      availableCourses.map((c) => ({
        value: c.id,
        code: c.code,
        label: `${c.title} (${label('course', c.status)})`,
      })),
    [availableCourses]
  );

  const cohortOptions = useMemo<SelectOption[]>(
    () =>
      availableCohorts.map((ch) => ({
        value: ch.id,
        code: ch.code,
        label: `${ch.title} (${label('cohort', ch.status)})`,
      })),
    [availableCohorts]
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

  const handleSelectCourse = (nextCourseId: string) => {
    setCourseId(nextCourseId);
    const found = availableCourses.find((c) => c.id === nextCourseId);
    if (!initial && found) {
      const linkedCohort = availableCohorts.find((ch) => ch.id === cohortId);
      if (!code.trim()) {
        setCode(linkedCohort ? `${linkedCohort.code}-${found.code}` : found.code);
      }
      if (!title.trim()) {
        setTitle(linkedCohort ? `${found.title} — ${linkedCohort.code}` : found.title);
      }
      if (!instructorId && found.instructor_id) {
        setInstructorId(found.instructor_id);
      }
    }
  };

  const handleSelectCohort = (nextCohortId: string) => {
    setCohortId(nextCohortId);
    const ch = availableCohorts.find((item) => item.id === nextCohortId);
    const crs = availableCourses.find((c) => c.id === courseId);
    if (!initial && ch) {
      if (!startDate && ch.start_date) setStartDate(ch.start_date);
      if (!endDate && ch.end_date) setEndDate(ch.end_date);
      if (crs) {
        if (!code.trim() || code.trim() === crs.code) setCode(`${ch.code}-${crs.code}`);
        if (!title.trim() || title.trim() === crs.title) setTitle(`${crs.title} — ${ch.code}`);
      }
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!courseId) {
      setError('Vui lòng chọn môn học thuộc khung chương trình.');
      return;
    }
    if (!code.trim() || !title.trim()) {
      setError('Vui lòng nhập mã lớp môn học và tên lớp môn học.');
      return;
    }
    if (classOrigin === 'COHORT_LINKED' && !cohortId) {
      setError('Lớp môn học mặc định phải chọn một Lớp khóa học. Nếu tạo lớp ngắn hạn/chuyên đề mở, vui lòng chuyển sang "Lớp môn độc lập".');
      return;
    }
    if (!initial && canPickInstructor && !instructorId && (instructorsReq.data?.items.length || 0) > 0) {
      setError('Vui lòng chọn giảng viên phụ trách.');
      return;
    }
    setBusy(true);
    try {
      const selectedCourse = availableCourses.find((c) => c.id === courseId);
      const payload: Record<string, unknown> & { class_origin?: ClassOrigin; standalone_reason?: string } = {
        course_id: courseId || null,
        code: code.trim().toUpperCase(),
        delivery_mode: deliveryMode,
        title: title.trim(),
        subject: initial?.subject || selectedCourse?.subject || '',
        class_origin: classOrigin,
        cohort_id: classOrigin === 'COHORT_LINKED' ? cohortId : null,
        standalone_reason: classOrigin === 'STANDALONE' ? standaloneReason.trim() : '',
        start_date: startDate || null,
        end_date: endDate || null,
        max_students: maxStudents.trim() ? Number(maxStudents) : null,
        room: room.trim(),
        schedule_text: scheduleText.trim(),
        status: initial ? status : 'DRAFT',
      };
      if (canPickInstructor && instructorId) {
        payload.instructor_id = instructorId;
      }
      const saved = initial ? await teachingApi.updateClass(initial.id, payload) : await teachingApi.createClass(payload);
      toast({
        tone: 'success',
        title: initial ? 'Đã cập nhật thông tin lớp môn học' : 'Đã tạo lớp môn học (Bản nháp)',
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
      title={initial ? `Chỉnh sửa lớp môn học — ${initial.code}` : 'Tạo lớp môn học mới'}
      onClose={onClose}
      width={660}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="class-list-form" loading={busy}>
            {initial ? 'Lưu thay đổi' : 'Tạo lớp môn học'}
          </Btn>
        </>
      }
    >
      <form id="class-list-form" onSubmit={submit} className="t-form-grid">
        <Field label="Môn học thuộc khung chương trình" required wide asDiv>
          <SearchableSelect
            value={courseId}
            onChange={handleSelectCourse}
            options={courseOptions}
            placeholder="Chọn môn học..."
            searchPlaceholder="Tìm theo mã hoặc tên môn..."
            emptyText="Chưa có môn học khả dụng"
            ariaLabel="Môn học thuộc khung chương trình"
          />
        </Field>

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

        <div className="t-field t-field--wide">
          <span className="t-field__label">Phân loại nguồn lớp môn *</span>
          <div className="bento-segmented" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={classOrigin === 'COHORT_LINKED'}
              className={`bento-seg-btn ${classOrigin === 'COHORT_LINKED' ? 'is-active' : ''}`}
              style={{ minHeight: 44 }}
              onClick={() => setClassOrigin('COHORT_LINKED')}
            >
              Thuộc Lớp khóa (Mặc định)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={classOrigin === 'STANDALONE'}
              className={`bento-seg-btn ${classOrigin === 'STANDALONE' ? 'is-active' : ''}`}
              style={{ minHeight: 44 }}
              onClick={() => {
                setClassOrigin('STANDALONE');
                setCohortId('');
              }}
            >
              Lớp môn độc lập
            </button>
          </div>
          <span className="t-field__hint">
            {classOrigin === 'COHORT_LINKED'
              ? 'Lớp môn kế thừa mẫu bài tập/kiểm tra từ môn học và đồng bộ danh sách học viên theo Lớp khóa.'
              : 'Dùng cho khóa ngắn hạn, chuyên đề tự do hoặc lớp mở không thuộc khóa niên chế.'}
          </span>
        </div>

        {classOrigin === 'COHORT_LINKED' ? (
          <Field
            label="Lớp khóa học liên kết"
            required
            wide
            asDiv
            hint="Bắt buộc chọn Lớp khóa học để đồng bộ khung chương trình và học viên."
          >
            <SearchableSelect
              value={cohortId}
              onChange={handleSelectCohort}
              options={cohortOptions}
              placeholder="Chọn Lớp khóa học..."
              searchPlaceholder="Tìm theo mã hoặc tên khóa học..."
              emptyText="Chưa có Lớp khóa học khả dụng"
              ariaLabel="Lớp khóa học liên kết"
            />
          </Field>
        ) : (
          <Field
            label="Lý do / Mục đích mở lớp độc lập"
            wide
            hint="Ví dụ: Khóa chuyên đề kỹ năng ngắn hạn HK1 2026"
          >
            <input
              className="t-input"
              value={standaloneReason}
              maxLength={500}
              onChange={(e) => setStandaloneReason(e.target.value)}
              placeholder="Khóa ngắn hạn, chuyên đề hoặc lớp mở…"
            />
          </Field>
        )}

        {canPickInstructor && (
          <Field label="Giảng viên phụ trách" required={!initial} wide asDiv>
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

        {initial ? (
          <Field label="Trạng thái" wide asDiv>
            <SearchableSelect
              value={status}
              onChange={(val) => setStatus(val as ClassStatus)}
              options={STATUS_FORM_OPTIONS}
              searchable={false}
              ariaLabel="Trạng thái lớp môn học"
            />
          </Field>
        ) : (
          <Field
            label="Trạng thái"
            wide
            hint="Lớp môn học tạo mới luôn ở trạng thái Bản nháp; sau khi hoàn tất lịch và danh sách học viên có thể chuyển sang Đang học."
          >
            <input className="t-input" value="Bản nháp" disabled />
          </Field>
        )}

        {error && (
          <p className="t-field__error t-field--wide" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
};
