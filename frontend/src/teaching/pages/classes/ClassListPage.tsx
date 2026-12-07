import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ClassOrigin, ClassStatus, ClassSummary, CohortSummary, Course, DeliveryMode, masterApi, teachingApi } from '../../api';
import { IconEdit, IconEye, IconTrash, IconPlus } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import {
  Badge, Btn, ConfirmDialog, EmptyState, ErrorState, Field, Loading, Modal, PageHeader, Pagination, SearchInput, Tone,
  displayClassTitle, errMsg, fmtDate, fmtDateTime, fmtPct, label, useAsync, useDebounced, useToast,
} from '../../ui';

type ViewMode = 'card' | 'table';

const ALL_STATUSES: ClassStatus[] = ['DRAFT', 'UPCOMING', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'ARCHIVED'];

const DELIVERY_MODE_OPTIONS: SelectOption[] = [
  { value: 'HYBRID', label: 'Kết hợp (Hybrid)' },
  { value: 'OFFLINE', label: 'Trực tiếp' },
  { value: 'ONLINE', label: 'Trực tuyến' },
];

const CLASS_ORIGIN_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Mọi loại lớp môn' },
  { value: 'COHORT_LINKED', label: 'Thuộc Lớp khóa' },
  { value: 'STANDALONE', label: 'Lớp môn độc lập' },
];

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'Tất cả trạng thái' },
  ...ALL_STATUSES.map((s) => ({ value: s, label: label('class', s) })),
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
        label: `${u.full_name} (${u.email})`,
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
        title: initial ? 'Đã cập nhật thông tin lớp môn học' : 'Đã tạo lớp môn học (Nháp)',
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
              Lớp môn độc lập (STANDALONE)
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
                searchPlaceholder="Tìm theo mã, họ tên hoặc email..."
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
            asDiv
            hint="Lớp môn học tạo mới luôn ở trạng thái Nháp; sau khi hoàn tất lịch và danh sách học viên có thể chuyển sang Đang học."
          >
            <div style={{ display: 'flex', alignItems: 'center', minHeight: 44 }}>
              <Badge kind="class" value="DRAFT" />
            </div>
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

export const ClassListPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || '');
  const dq = useDebounced(q);
  const status = sp.get('status') || '';
  const courseId = sp.get('course_id') || '';
  const classOriginFilter = (sp.get('class_origin') as ClassOrigin | '') || '';
  const focusAssessment = sp.get('focus') === 'assessment';
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const [creating, setCreating] = useState(sp.get('new') === '1');
  const [editing, setEditing] = useState<ClassSummary | null>(null);
  const [deleting, setDeleting] = useState<ClassSummary | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = window.localStorage.getItem('lmsplus:classes-view');
      return saved === 'card' ? 'card' : 'table';
    } catch {
      return 'table';
    }
  });

  const [pageSize, setPageSize] = useState(12);
  const meReq = useAsync(() => teachingApi.me(), []);
  const coursesReq = useAsync(() => teachingApi.courses({ page_size: 100 }), []);
  const listReq = useAsync(
    () =>
      teachingApi.classes({
        q: dq || undefined,
        status: status || undefined,
        course_id: courseId || undefined,
        class_origin: classOriginFilter || undefined,
        page,
        page_size: pageSize,
      }),
    [dq, status, courseId, classOriginFilter, page, pageSize]
  );

  const changeViewMode = (next: ViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem('lmsplus:classes-view', next);
    } catch { /* ignore */ }
  };

  const updateParam = (key: string, val: string) => {
    const next = new URLSearchParams(sp);
    if (val) next.set(key, val);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setSp(next, { replace: true });
  };

  const courseFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Tất cả môn học' },
      ...(coursesReq.data?.items || []).map((c) => ({ value: c.id, code: c.code, label: c.title })),
    ],
    [coursesReq.data?.items]
  );

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    try {
      await teachingApi.deleteClass(deleting.id);
      toast({ tone: 'success', title: 'Đã xóa lớp môn học', detail: `${deleting.code} · ${deleting.title}` });
      setDeleting(null);
      listReq.reload();
    } catch (e) {
      toast({ tone: 'error', title: 'Không thể xóa lớp môn học', detail: errMsg(e) });
    }
  };

  const hasFilters = Boolean(q || status || courseId || classOriginFilter);

  return (
    <div className="t-page">
      <PageHeader
        title={focusAssessment ? 'Kiểm tra, Bài tập & Bảng điểm' : 'Quản lý lớp môn học'}
        actions={
          <div className="t-actions">
            <div className="t-view-switch" role="group" aria-label="Chế độ hiển thị danh sách lớp môn học">
              <button
                type="button"
                className={`t-view-switch__btn${viewMode === 'card' ? ' is-active' : ''}`}
                onClick={() => changeViewMode('card')}
                aria-pressed={viewMode === 'card'}
                title="Hiển thị dạng thẻ"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
                <span>Thẻ</span>
              </button>
              <button
                type="button"
                className={`t-view-switch__btn${viewMode === 'table' ? ' is-active' : ''}`}
                onClick={() => changeViewMode('table')}
                aria-pressed={viewMode === 'table'}
                title="Hiển thị dạng bảng"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M3 10h18M9 10v10" />
                </svg>
                <span>Bảng</span>
              </button>
            </div>
            {!focusAssessment && meReq.data?.can_create_class && (
              <button type="button" className="t-btn t-btn--primary" onClick={() => setCreating(true)}>
                <IconPlus size={16} /> Tạo lớp môn học
              </button>
            )}
          </div>
        }
      />

      <div className="t-course-toolbar">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            updateParam('q', v);
          }}
          placeholder="Tìm theo mã lớp, tên lớp, môn học…"
          label="Tìm kiếm theo mã lớp, tên lớp hoặc môn học"
        />
        <SearchableSelect
          value={courseId}
          onChange={(val) => updateParam('course_id', val)}
          options={courseFilterOptions}
          placeholder="Môn học"
          searchPlaceholder="Tìm môn học theo mã hoặc tên..."
          ariaLabel="Lọc theo môn học"
        />
        <SearchableSelect
          value={classOriginFilter}
          onChange={(val) => updateParam('class_origin', val)}
          options={CLASS_ORIGIN_FILTER_OPTIONS}
          searchable={false}
          placeholder="Loại lớp môn"
          ariaLabel="Lọc theo nguồn lớp môn"
        />
        <SearchableSelect
          value={status}
          onChange={(val) => updateParam('status', val)}
          options={STATUS_FILTER_OPTIONS}
          searchable={false}
          placeholder="Trạng thái"
          ariaLabel="Lọc theo trạng thái lớp"
        />
      </div>

      {listReq.loading && !listReq.data && <Loading rows={4} />}
      {listReq.error && <ErrorState error={listReq.error} onRetry={listReq.reload} />}
      {!listReq.loading && !listReq.error && listReq.data && (
        <>
          {listReq.data.items.length === 0 ? (
            <EmptyState
              title={hasFilters ? 'Không có lớp môn học phù hợp bộ lọc' : 'Chưa có lớp môn học nào'}
              text={hasFilters ? 'Thử đổi từ khóa hoặc điều chỉnh các bộ lọc phía trên.' : 'Tạo lớp môn học đầu tiên để bắt đầu quản lý buổi học và điểm danh.'}
              action={
                !focusAssessment && meReq.data?.can_create_class && !hasFilters ? (
                  <button type="button" className="t-btn t-btn--primary" onClick={() => setCreating(true)}>
                    <IconPlus size={16} /> Tạo lớp môn học
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              {viewMode === 'card' ? (
                <div className="t-grid-3" aria-busy={listReq.loading}>
                  {listReq.data.items.map((cls) => {
                    const primary = cls.staff.find((s) => s.staff_role === 'PRIMARY_INSTRUCTOR');
                    const fullTitle = displayClassTitle(cls);
                    const canManage = cls.capabilities ? cls.capabilities.can_manage_class : Boolean(meReq.data?.can_create_class);
                    const canAttend = cls.capabilities ? cls.capabilities.can_take_attendance : true;
                    const isUnused = cls.status === 'DRAFT' || (cls.student_count === 0 && cls.sessions_total === 0);
                    const canDelete = canManage && isUnused;
                    const dateRange = [cls.start_date ? fmtDate(cls.start_date) : '', cls.end_date ? fmtDate(cls.end_date) : '']
                      .filter(Boolean)
                      .join(' – ');
                    return (
                      <article key={cls.id} className="t-course-card t-course-card--framed">
                        <Link to={`/teaching/classes/${cls.id}`} className="t-course-card__main">
                          <div className="t-course-card__top-row">
                            <div className="t-course-card__badges">
                              <span className="t-code-pill">{cls.code}</span>
                              <Badge kind="classOrigin" value={cls.class_origin || (cls.cohort_id ? 'COHORT_LINKED' : 'STANDALONE')} />
                            </div>
                            <Badge kind="class" value={cls.status} />
                          </div>

                          <h3 className="t-course-card__title">{fullTitle}</h3>

                          <div className="t-course-card__info">
                            <div className="t-course-card__info-row">
                              <span className="t-course-card__info-label">Môn học:</span>
                              <span className="t-course-card__info-val">{cls.course?.title || 'Chưa gắn môn học'}</span>
                            </div>
                            <div className="t-course-card__info-row">
                              <span className="t-course-card__info-label">Giảng viên:</span>
                              <span className="t-course-card__info-val">{primary?.full_name || 'Chưa phân công'}</span>
                            </div>
                            <div className="t-course-card__info-row">
                              <span className="t-course-card__info-label">Hình thức:</span>
                              <span className="t-course-card__info-val">
                                {label('delivery', cls.delivery_mode)}
                                {cls.room ? ` · ${cls.room}` : ''}
                              </span>
                            </div>
                            {dateRange && (
                              <div className="t-course-card__info-row tabular-nums">
                                <span className="t-course-card__info-label">Thời gian:</span>
                                <span className="t-course-card__info-val">{dateRange}</span>
                              </div>
                            )}
                          </div>

                          <div className="t-course-card__metrics tabular-nums">
                            <span><strong>{cls.student_count}{cls.max_students ? `/${cls.max_students}` : ''}</strong> học viên</span>
                            <span><strong>{cls.sessions_done}/{cls.sessions_total}</strong> buổi</span>
                            <span><strong>{fmtPct(cls.attendance_rate)}</strong> chuyên cần</span>
                          </div>
                        </Link>

                        <div className="t-course-card__footer">
                          {focusAssessment ? (
                            <div className="t-actions" style={{ gap: 6 }}>
                              <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/classes/${cls.id}?tab=exams`}>Kiểm tra</Link>
                              <Link className="t-btn t-btn--small" to={`/teaching/classes/${cls.id}?tab=gradebook`}>Bảng điểm</Link>
                            </div>
                          ) : (
                            <span className="t-sub tabular-nums">
                              {cls.next_session ? `Buổi tới: ${fmtDateTime(cls.next_session.scheduled_start_at)}` : (cls.sessions_unmarked > 0 ? `${cls.sessions_unmarked} chưa điểm danh` : 'Sẵn sàng vận hành')}
                            </span>
                          )}
                          <div className="t-course-row-actions">
                            {!focusAssessment && canAttend && (
                              <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/classes/${cls.id}/attendance`}>
                                Điểm danh
                              </Link>
                            )}
                            <button
                              type="button"
                              className="t-icon-action"
                              disabled={!canManage}
                              onClick={() => setEditing(cls)}
                              aria-label={`Chỉnh sửa lớp ${cls.code}`}
                              title={canManage ? 'Chỉnh sửa lớp môn học' : 'Bạn không có quyền chỉnh sửa lớp này'}
                            >
                              <IconEdit size={16} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              disabled={!canDelete}
                              onClick={() => setDeleting(cls)}
                              aria-label={`Xóa lớp ${cls.code}`}
                              title={
                                !canManage
                                  ? 'Bạn không có quyền xóa lớp này'
                                  : !isUnused
                                    ? 'Không thể xóa lớp môn học đã có học viên hoặc buổi học'
                                    : 'Xóa lớp môn học chưa sử dụng'
                              }
                            >
                              <IconTrash size={16} />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="t-card t-card--flush t-table-wrap" aria-busy={listReq.loading}>
                  <table className="t-table t-course-table t-sub-compact">
                    <thead>
                      <tr>
                        <th>Mã lớp</th>
                        <th>Tên lớp môn học</th>
                        <th>Môn học liên kết</th>
                        <th>Giảng dạy &amp; Hình thức</th>
                        <th className="t-num-col">Học viên</th>
                        <th className="t-num-col">Buổi học</th>
                        <th className="t-num-col">Chuyên cần</th>
                        <th>Trạng thái</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {listReq.data.items.map((cls) => {
                        const primary = cls.staff.find((s) => s.staff_role === 'PRIMARY_INSTRUCTOR');
                        const fullTitle = displayClassTitle(cls);
                        const canManage = cls.capabilities ? cls.capabilities.can_manage_class : Boolean(meReq.data?.can_create_class);
                        const canAttend = cls.capabilities ? cls.capabilities.can_take_attendance : true;
                        const isUnused = cls.status === 'DRAFT' || (cls.student_count === 0 && cls.sessions_total === 0);
                        const canDelete = canManage && isUnused;
                        const dateRange = [cls.start_date ? fmtDate(cls.start_date) : '', cls.end_date ? fmtDate(cls.end_date) : '']
                          .filter(Boolean)
                          .join(' – ');
                        return (
                          <tr key={cls.id}>
                            <td>
                              <span className="t-code-plain tabular-nums">{cls.code}</span>
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Link to={`/teaching/classes/${cls.id}`} className="t-course-table__link">
                                  <strong>{fullTitle}</strong>
                                </Link>
                                <Badge kind="classOrigin" value={cls.class_origin || (cls.cohort_id ? 'COHORT_LINKED' : 'STANDALONE')} />
                              </div>
                              {dateRange && <div className="t-sub t-nowrap tabular-nums">{dateRange}</div>}
                              {cls.next_session && (
                                <div className="t-sub t-nowrap tabular-nums">
                                  Buổi tới: {fmtDateTime(cls.next_session.scheduled_start_at)}
                                </div>
                              )}
                            </td>
                            <td>
                              {cls.course ? (
                                <Link className="t-course-table__link" to={`/teaching/courses/${cls.course.id}`}>
                                  {cls.course.title}
                                </Link>
                              ) : (
                                <span className="t-muted t-small">Chưa gắn môn học</span>
                              )}
                            </td>
                            <td>
                              <div style={{ fontWeight: 600 }}>{primary?.full_name || '—'}</div>
                              <div className="t-sub">
                                {label('delivery', cls.delivery_mode)}
                                {cls.room ? (
                                  <>
                                    {' · '}
                                    <span className="t-nowrap">{cls.room}</span>
                                  </>
                                ) : ''}
                              </div>
                            </td>
                            <td className="t-num-col tabular-nums">
                              <strong>
                                {cls.student_count}
                                {cls.max_students ? `/${cls.max_students}` : ''}
                              </strong>
                            </td>
                            <td className="t-num-col tabular-nums">
                              <div className="t-cell-metric" style={{ alignItems: 'flex-end' }}>
                                <strong>{cls.sessions_done}/{cls.sessions_total}</strong>
                                {cls.sessions_unmarked > 0 && (
                                  <Tone tone="warning">{cls.sessions_unmarked} chưa điểm danh</Tone>
                                )}
                              </div>
                            </td>
                            <td className="t-num-col tabular-nums">
                              <strong>{fmtPct(cls.attendance_rate)}</strong>
                            </td>
                            <td>
                              <Badge kind="class" value={cls.status} />
                            </td>
                            <td className="t-actions-col">
                              <div className="t-course-row-actions">
                                {focusAssessment ? (
                                  <>
                                    <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/classes/${cls.id}?tab=exams`}>
                                      Kiểm tra
                                    </Link>
                                    <Link className="t-btn t-btn--small" to={`/teaching/classes/${cls.id}?tab=assignments`}>
                                      Bài tập
                                    </Link>
                                    <Link className="t-btn t-btn--small" to={`/teaching/classes/${cls.id}?tab=gradebook`}>
                                      Bảng điểm
                                    </Link>
                                  </>
                                ) : (
                                  <>
                                    {canAttend && (
                                      <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/classes/${cls.id}/attendance`}>
                                        Điểm danh
                                      </Link>
                                    )}
                                    <Link
                                      className="t-icon-action"
                                      to={`/teaching/classes/${cls.id}`}
                                      aria-label={`Xem chi tiết lớp ${cls.code}`}
                                      title="Mở chi tiết lớp"
                                    >
                                      <IconEye size={16} />
                                    </Link>
                                    <button
                                      type="button"
                                      className="t-icon-action"
                                      disabled={!canManage}
                                      onClick={() => setEditing(cls)}
                                      aria-label={`Chỉnh sửa lớp ${cls.code}`}
                                      title={canManage ? 'Chỉnh sửa lớp môn học' : 'Bạn không có quyền chỉnh sửa lớp này'}
                                    >
                                      <IconEdit size={16} />
                                    </button>
                                    <button
                                      type="button"
                                      className="t-icon-action t-icon-action--danger"
                                      disabled={!canDelete}
                                      onClick={() => setDeleting(cls)}
                                      aria-label={`Xóa lớp ${cls.code}`}
                                      title={
                                        !canManage
                                          ? 'Bạn không có quyền xóa lớp này'
                                          : !isUnused
                                            ? 'Không thể xóa lớp môn học đã có học viên hoặc buổi học'
                                            : 'Xóa lớp môn học chưa sử dụng'
                                      }
                                    >
                                      <IconTrash size={16} />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <Pagination
                page={listReq.data.page}
                pageSize={listReq.data.page_size}
                total={listReq.data.total}
                itemLabel="lớp môn học"
                alwaysShow
                onChange={(p) => updateParam('page', String(p))}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  updateParam('page', '1');
                }}
              />
            </>
          )}
        </>
      )}

      {(creating || editing) && (
        <ClassFormModal
          initial={editing || undefined}
          defaultCourseId={courseId || undefined}
          canPickInstructor={Boolean(meReq.data?.can_pick_instructor)}
          onClose={() => {
            setCreating(false);
            setEditing(null);
            if (sp.get('new')) updateParam('new', '');
          }}
          onSaved={(saved) => {
            const wasCreating = creating;
            setCreating(false);
            setEditing(null);
            if (wasCreating) navigate(`/teaching/classes/${saved.id}`);
            else listReq.reload();
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Xác nhận xóa lớp môn học"
          message={`Bạn có chắc muốn xóa lớp môn học "${deleting.code} — ${deleting.title}"? Chỉ các lớp ở trạng thái Nháp hoặc chưa sử dụng mới được xóa và thao tác này không thể hoàn tác.`}
          confirmLabel="Xóa lớp"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={handleConfirmDelete}
        />
      )}
    </div>
  );
};
