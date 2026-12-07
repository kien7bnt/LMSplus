import React, { useMemo, useState } from 'react';
import {
  ClassStatus,
  CohortDetail,
  CohortStatus,
  CohortSummary,
  CurriculumItem,
  DeliveryMode,
  masterApi,
  teachingApi,
} from '../../api';
import {
  Badge,
  Btn,
  EmptyState,
  Field,
  Loading,
  Modal,
  Tabs,
  errMsg,
  fmtDate,
  useAsync,
  useToast,
} from '../../ui';
import { IconCheck } from '../../components/Icons';
import { MultiSearchSelect, SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import {
  CLASS_STATUS_OPTIONS,
  COHORT_STATUS_LABELS,
  DELIVERY_MODE_OPTIONS,
  getCohortTransitionState,
} from './cohortHelpers';

export const CreateCohortModal: React.FC<{ onClose: () => void; onCreated: (c: CohortSummary) => void }> = ({
  onClose,
  onCreated,
}) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const curricula = useAsync(() => masterApi.listCurricula({ status: 'PUBLISHED', page_size: 100 }), []);
  const [curriculumId, setCurriculumId] = useState('');
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [semester, setSemester] = useState('HK1');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('HYBRID');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [maxStudents, setMaxStudents] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const items: CurriculumItem[] = (curricula.data?.items || []).filter(
    (curr) => curr.status === 'ACTIVE' && (curr.lifecycle_status || 'PUBLISHED') === 'PUBLISHED'
  );

  const curriculumSelectOptions = useMemo<SelectOption[]>(
    () =>
      items.map((curr) => ({
        value: curr.id,
        code: curr.code,
        label: `${curr.title} (${curr.version})`,
      })),
    [items]
  );

  const selectedCurriculumId = curriculumId || items[0]?.id || '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCurriculumId) {
      setErr('Cần có ít nhất 1 Khung chương trình ở trạng thái "Đã ban hành" trước khi mở khóa học.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const created = await masterApi.createCohort({
        curriculum_id: selectedCurriculumId,
        code: code.trim(),
        title: title.trim(),
        academic_year: academicYear.trim(),
        semester: semester.trim(),
        delivery_mode: deliveryMode,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        max_students: maxStudents ? Number(maxStudents) : undefined,
        status: 'DRAFT',
      });
      onCreated(created);
    } catch (ex) {
      setErr(errMsg(ex));
      push('Không thể tạo khóa học', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo khóa học mới"
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="cohort-create-form" loading={busy} disabled={items.length === 0}>
            Tạo khóa học
          </Btn>
        </>
      }
    >
      {curricula.loading && <Loading rows={2} />}
      {!curricula.loading && items.length === 0 ? (
        <EmptyState title="Chưa có Khung chương trình Đã ban hành" text="Chỉ Khung chương trình ở trạng thái Đã ban hành mới được mở khóa học." />
      ) : (
        <form id="cohort-create-form" className="t-form-grid" onSubmit={submit}>
          <Field label="Khung chương trình đã ban hành" required wide asDiv>
            <SearchableSelect
              value={selectedCurriculumId}
              onChange={setCurriculumId}
              options={curriculumSelectOptions}
              placeholder="Chọn khung chương trình..."
              searchPlaceholder="Tìm theo mã hoặc tên khung..."
              ariaLabel="Khung chương trình đã ban hành"
            />
          </Field>
          <Field label="Mã khóa học" required>
            <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="VD: K26-TOAN5-A" />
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
          <Field label="Tên khóa học" required wide>
            <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Nhập tên khóa học..." />
          </Field>
          <Field label="Niên khóa">
            <input className="t-input" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="VD: 2026-2027" />
          </Field>
          <Field label="Giai đoạn / Học kỳ">
            <input className="t-input" value={semester} onChange={(e) => setSemester(e.target.value)} placeholder="VD: HK1, Đợt 1..." />
          </Field>
          <Field label="Ngày bắt đầu">
            <input type="date" className="t-input tabular-nums" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="Ngày kết thúc">
            <input type="date" className="t-input tabular-nums" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
          <Field label="Sĩ số tối đa">
            <input type="number" min={1} max={1000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="VD: 35" />
          </Field>
          <Field label="Trạng thái ban đầu">
            <input className="t-input" value="Bản nháp" disabled />
          </Field>
          {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
        </form>
      )}
    </Modal>
  );
};

export const EditCohortModal: React.FC<{
  cohort: CohortSummary;
  onClose: () => void;
  onSaved: () => void;
}> = ({ cohort, onClose, onSaved }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const [title, setTitle] = useState(cohort.title);
  const [academicYear, setAcademicYear] = useState(cohort.academic_year || '');
  const [semester, setSemester] = useState(cohort.semester || '');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(cohort.delivery_mode || 'HYBRID');
  const [startDate, setStartDate] = useState(cohort.start_date || '');
  const [endDate, setEndDate] = useState(cohort.end_date || '');
  const [maxStudents, setMaxStudents] = useState(cohort.max_students ? String(cohort.max_students) : '');
  const [editStatus, setEditStatus] = useState<CohortStatus>(cohort.status);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const transition = getCohortTransitionState(cohort.status, startDate || null, endDate || null);

  const manualStatusOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [{ value: cohort.status, label: `${COHORT_STATUS_LABELS[cohort.status]} (giữ nguyên)` }];
    if (cohort.status !== 'ARCHIVED') {
      opts.push({ value: 'ARCHIVED', label: 'Đã lưu trữ' });
    } else {
      opts.push({ value: 'DRAFT', label: 'Khôi phục về Bản nháp' });
    }
    return opts;
  }, [cohort.status]);

  const persistCohort = async (overrideStatus?: CohortStatus) => {
    setBusy(true);
    setErr(null);
    const nextStatus = overrideStatus ?? editStatus;
    try {
      await masterApi.updateCohort(cohort.id, {
        title: title.trim(),
        academic_year: academicYear.trim(),
        semester: semester.trim(),
        delivery_mode: deliveryMode,
        start_date: startDate || null,
        end_date: endDate || null,
        max_students: maxStudents ? Number(maxStudents) : null,
        status: nextStatus,
      });
      push(
        overrideStatus === 'ACTIVE'
          ? 'Đã chuyển khóa học sang Đang đào tạo'
          : overrideStatus === 'COMPLETED'
            ? 'Đã chuyển khóa học sang Hoàn thành'
            : 'Đã cập nhật thông tin khóa học',
        '',
        'success'
      );
      onSaved();
    } catch (ex) {
      setErr(errMsg(ex));
      push('Không cập nhật được khóa học', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Chỉnh sửa khóa học — ${cohort.code}`}
      onClose={onClose}
      width={620}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="cohort-edit-form" loading={busy}>
            Lưu thay đổi
          </Btn>
        </>
      }
    >
      <form
        id="cohort-edit-form"
        className="t-form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          persistCohort();
        }}
      >
        <Field label="Tên khóa học" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Nhập tên khóa học..." />
        </Field>
        <Field label="Niên khóa">
          <input className="t-input" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="VD: 2026-2027" />
        </Field>
        <Field label="Giai đoạn / Học kỳ">
          <input className="t-input" value={semester} onChange={(e) => setSemester(e.target.value)} placeholder="VD: HK1" />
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
        <Field label="Sĩ số tối đa">
          <input type="number" min={1} max={2000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="Không giới hạn" />
        </Field>
        <Field label="Ngày bắt đầu">
          <input type="date" className="t-input tabular-nums" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Ngày kết thúc">
          <input type="date" className="t-input tabular-nums" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        <Field label="Trạng thái / Lưu trữ" wide asDiv>
          <SearchableSelect
            value={editStatus}
            onChange={(val) => setEditStatus(val as CohortStatus)}
            options={manualStatusOptions}
            searchable={false}
            ariaLabel="Trạng thái khóa học"
          />
        </Field>

        {(cohort.status === 'DRAFT' || cohort.status === 'ACTIVE') && (
          <div className="t-field t-field--wide">
            <div
              className="m-semantic-notice"
              data-tone={
                (cohort.status === 'DRAFT' && transition.canStart) || (cohort.status === 'ACTIVE' && transition.canComplete)
                  ? 'info'
                  : 'warning'
              }
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <strong>Chuyển trạng thái theo lịch đào tạo</strong>
                <span className="t-small">
                  {cohort.status === 'DRAFT'
                    ? transition.canStart
                      ? `Đã đến ngày bắt đầu (${fmtDate(startDate)}) — có thể chuyển sang Đang đào tạo.`
                      : transition.startBlockedReason
                    : transition.canComplete
                      ? `Đã kết thúc khóa học (${fmtDate(endDate)}) — có thể chuyển sang Hoàn thành.`
                      : transition.completeBlockedReason}
                </span>
              </div>
              {cohort.status === 'DRAFT' ? (
                <Btn
                  type="button"
                  small
                  variant="primary"
                  loading={busy}
                  disabled={!transition.canStart}
                  onClick={() => persistCohort('ACTIVE')}
                >
                  <IconCheck size={14} /> Chuyển sang Đang đào tạo
                </Btn>
              ) : (
                <Btn
                  type="button"
                  small
                  variant="primary"
                  loading={busy}
                  disabled={!transition.canComplete}
                  onClick={() => persistCohort('COMPLETED')}
                >
                  <IconCheck size={14} /> Chuyển sang Hoàn thành
                </Btn>
              )}
            </div>
          </div>
        )}

        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};

export const AddCohortStudentsModal: React.FC<{
  cohort: CohortDetail;
  onClose: () => void;
  onAdded: () => void;
}> = ({ cohort, onClose, onAdded }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const [mode, setMode] = useState<'list' | 'import'>('list');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [importText, setImportText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const studentsReq = useAsync(() => teachingApi.users('STUDENT'), []);

  const activeStudentIds = useMemo(
    () => new Set(cohort.students.filter((s) => s.status === 'ACTIVE').map((s) => s.student_id)),
    [cohort.students]
  );

  const studentOptions = useMemo<SelectOption[]>(() => {
    const rows = studentsReq.data?.items || [];
    return rows
      .filter((u) => !activeStudentIds.has(u.id))
      .map((u) => ({
        value: u.id,
        code: u.code,
        label: `${u.full_name} (${u.email})`,
      }));
  }, [studentsReq.data?.items, activeStudentIds]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (mode === 'list') {
      if (selectedIds.length === 0) {
        setErr('Vui lòng chọn ít nhất 1 học viên từ danh sách.');
        return;
      }
      setBusy(true);
      try {
        const res = await masterApi.addCohortStudents(cohort.id, selectedIds, true);
        push(
          'Đã thêm học viên vào khóa học',
          `Thêm ${res.added.length}, kích hoạt lại ${res.reactivated.length}, đã có ${res.already_enrolled.length}.`,
          'success'
        );
        onAdded();
      } catch (ex) {
        setErr(errMsg(ex));
        push('Không thêm được học viên', errMsg(ex), 'error');
        setBusy(false);
      }
      return;
    }

    if (!importText.trim()) {
      setErr('Vui lòng nhập ít nhất 1 mã học viên hoặc email.');
      return;
    }
    setBusy(true);
    try {
      const res = await masterApi.importCohortStudents(cohort.id, importText, true);
      push(
        'Đã nhập danh sách học viên vào khóa',
        `Thêm ${res.added.length}, kích hoạt lại ${res.reactivated.length}, đã có ${res.already_enrolled.length}, không tìm thấy ${res.not_found.length}.`,
        'success'
      );
      onAdded();
    } catch (ex) {
      setErr(errMsg(ex));
      push('Lỗi nhập danh sách', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Thêm học viên vào khóa học"
      onClose={onClose}
      width={600}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn
            variant="primary"
            type="submit"
            form="cohort-add-students-form"
            loading={busy}
            disabled={mode === 'list' ? selectedIds.length === 0 : !importText.trim()}
          >
            {mode === 'list' && selectedIds.length > 0 ? `Thêm ${selectedIds.length} học viên` : 'Thêm vào khóa'}
          </Btn>
        </>
      }
    >
      <form id="cohort-add-students-form" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="m-semantic-notice">
          Học viên được thêm vào đây sẽ tự động cập nhật dùng chung cho tất cả Lớp môn học trực thuộc khóa <strong>{cohort.code}</strong>.
        </div>

        <Tabs
          active={mode}
          onChange={(id) => {
            setMode(id as 'list' | 'import');
            setErr(null);
          }}
          tabs={[
            { id: 'list', label: 'Chọn từ danh sách học viên', badge: selectedIds.length || undefined },
            { id: 'import', label: 'Nhập mã / email hàng loạt' },
          ]}
        />

        {mode === 'list' ? (
          studentsReq.loading && !studentsReq.data ? (
            <Loading rows={2} />
          ) : (
            <Field
              label="Danh sách học viên trong hệ thống"
              required
              asDiv
              hint={
                studentOptions.length > 0
                  ? `Còn ${studentOptions.length} học viên chưa tham gia khóa học này. Có thể tìm theo mã HV, họ tên hoặc email.`
                  : 'Tất cả học viên trong phạm vi đều đã tham gia khóa học này.'
              }
            >
              <MultiSearchSelect
                values={selectedIds}
                onChange={setSelectedIds}
                options={studentOptions}
                placeholder="Chọn học viên từ danh sách..."
                searchPlaceholder="Tìm theo mã HV, họ tên hoặc email..."
                emptyText="Không có học viên phù hợp"
                ariaLabel="Chọn học viên từ danh sách"
              />
            </Field>
          )
        ) : (
          <Field label="Danh sách mã học viên hoặc email (cách nhau bởi xuống dòng hoặc dấu phẩy)" required>
            <textarea
              className="t-input"
              rows={6}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'HV001\nHV002\nstudent3@example.com'}
              required
            />
          </Field>
        )}

        {err && <p className="t-field__error" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};

export const CreateCohortClassModal: React.FC<{
  cohort: CohortDetail;
  onClose: () => void;
  onCreated: () => void;
}> = ({ cohort, onClose, onCreated }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const instructorsReq = useAsync(() => teachingApi.users('INSTRUCTOR'), []);

  const firstSubject = cohort.curriculum_subjects[0] || null;
  const [courseId, setCourseId] = useState(firstSubject?.course_id || '');
  const [code, setCode] = useState(firstSubject ? `${cohort.code}-${firstSubject.course_code}` : `${cohort.code}-L1`);
  const [title, setTitle] = useState(firstSubject ? `${firstSubject.course_title} — ${cohort.code}` : '');
  const [instructorId, setInstructorId] = useState(firstSubject?.instructor_id || '');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(cohort.delivery_mode || 'HYBRID');
  const [startDate, setStartDate] = useState(cohort.start_date || '');
  const [endDate, setEndDate] = useState(cohort.end_date || '');
  const [maxStudents, setMaxStudents] = useState(cohort.max_students ? String(cohort.max_students) : '');
  const [room, setRoom] = useState('');
  const [scheduleText, setScheduleText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const subjectOptions = useMemo<SelectOption[]>(
    () =>
      cohort.curriculum_subjects.map((cs) => {
        const stageText = cs.stage_title
          ? (cs.stage_code ? `${cs.stage_code} · ${cs.stage_title}` : cs.stage_title)
          : `HK ${cs.semester_order}`;
        return {
          value: cs.course_id,
          code: cs.course_code,
          label: `${cs.course_title} (${stageText})`,
        };
      }),
    [cohort.curriculum_subjects]
  );

  const instructorOptions = useMemo<SelectOption[]>(
    () =>
      (instructorsReq.data?.items || []).map((ins) => ({
        value: ins.id,
        code: ins.code,
        label: `${ins.full_name} (${ins.email})`,
      })),
    [instructorsReq.data?.items]
  );

  const selectedSubject = cohort.curriculum_subjects.find((s) => s.course_id === courseId) || null;
  const resolvedInstructorId = instructorId || instructorOptions[0]?.value || '';

  const handleSelectCourse = (nextCourseId: string) => {
    setCourseId(nextCourseId);
    const sub = cohort.curriculum_subjects.find((s) => s.course_id === nextCourseId);
    if (sub) {
      setCode(`${cohort.code}-${sub.course_code}`);
      setTitle(`${sub.course_title} — ${cohort.code}`);
      if (sub.instructor_id) setInstructorId(sub.instructor_id);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId) {
      setErr('Vui lòng chọn môn học trong khung chương trình.');
      return;
    }
    if (!resolvedInstructorId) {
      setErr('Vui lòng chọn giảng viên phụ trách.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await teachingApi.createClass({
        course_id: courseId,
        course_version_id: selectedSubject?.course_version_id || undefined,
        class_origin: 'COHORT_LINKED',
        cohort_id: cohort.id,
        code: code.trim().toUpperCase(),
        title: title.trim(),
        instructor_id: resolvedInstructorId,
        delivery_mode: deliveryMode,
        start_date: startDate || null,
        end_date: endDate || null,
        max_students: maxStudents.trim() ? Number(maxStudents) : null,
        room: room.trim(),
        schedule_text: scheduleText.trim(),
        status: 'DRAFT',
      });
      push('Đã tạo lớp môn học (Bản nháp)', title.trim(), 'success');
      onCreated();
    } catch (ex) {
      setErr(errMsg(ex));
      push('Không thể tạo lớp môn học', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Tạo lớp môn học — ${cohort.code}`}
      onClose={onClose}
      width={620}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn
            variant="primary"
            type="submit"
            form="cohort-create-class-form"
            loading={busy}
            disabled={cohort.curriculum_subjects.length === 0}
          >
            Tạo lớp môn học
          </Btn>
        </>
      }
    >
      {cohort.curriculum_subjects.length === 0 ? (
        <EmptyState
          title="Khung chương trình chưa có môn học"
          text="Cần có ít nhất 1 môn học trong khung chương trình trước khi tạo lớp môn học cho khóa."
        />
      ) : (
        <form id="cohort-create-class-form" className="t-form-grid" onSubmit={submit}>
          <Field label="Môn học thuộc khung chương trình" required wide asDiv>
            <SearchableSelect
              value={courseId}
              onChange={handleSelectCourse}
              options={subjectOptions}
              placeholder="Chọn môn học..."
              searchPlaceholder="Tìm theo mã hoặc tên môn..."
              ariaLabel="Môn học thuộc khung chương trình"
            />
          </Field>
          <Field label="Mã lớp môn học" required>
            <input
              className="t-input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              maxLength={40}
              placeholder="VD: K26-TOAN5-A"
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
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
              placeholder="Nhập tên lớp môn học..."
            />
          </Field>
          <Field label="Giảng viên phụ trách" required wide asDiv>
            {instructorsReq.loading && !instructorsReq.data ? (
              <Loading rows={1} />
            ) : (
              <SearchableSelect
                value={resolvedInstructorId}
                onChange={setInstructorId}
                options={instructorOptions}
                placeholder="Chọn giảng viên..."
                searchPlaceholder="Tìm theo mã, họ tên hoặc email..."
                emptyText="Chưa có giảng viên khả dụng"
                ariaLabel="Giảng viên phụ trách"
              />
            )}
          </Field>
          <Field label="Ngày bắt đầu">
            <input type="date" className="t-input tabular-nums" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="Ngày kết thúc">
            <input type="date" className="t-input tabular-nums" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
          <Field label="Sĩ số tối đa">
            <input type="number" min={1} max={1000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="VD: 35" />
          </Field>
          <Field label="Phòng học / Link">
            <input className="t-input" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="VD: P.302 hoặc Google Meet" />
          </Field>
          <Field label="Lịch học dự kiến" wide>
            <input className="t-input" value={scheduleText} onChange={(e) => setScheduleText(e.target.value)} placeholder="VD: Thứ 2 - 4 - 6 (18:30 - 20:30)" />
          </Field>
          <Field
            label="Trạng thái ban đầu"
            wide
            asDiv
            hint="Lớp môn học tạo mới luôn ở trạng thái Bản nháp và tự động đồng bộ danh sách học viên của khóa."
          >
            <div style={{ display: 'flex', alignItems: 'center', minHeight: 44 }}>
              <Badge kind="class" value="DRAFT" />
            </div>
          </Field>
          {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
        </form>
      )}
    </Modal>
  );
};

export const EditCohortSubjectClassModal: React.FC<{
  cohort: CohortDetail;
  subjectClass: CohortDetail['subject_classes'][number];
  onClose: () => void;
  onSaved: () => void;
}> = ({ cohort, subjectClass, onClose, onSaved }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });
  const instructorsReq = useAsync(() => teachingApi.users('INSTRUCTOR'), []);

  const [code, setCode] = useState(subjectClass.code || '');
  const [title, setTitle] = useState(subjectClass.title || '');
  const [instructorId, setInstructorId] = useState(subjectClass.instructor_id || '');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(subjectClass.delivery_mode || cohort.delivery_mode || 'HYBRID');
  const [startDate, setStartDate] = useState(subjectClass.start_date || '');
  const [endDate, setEndDate] = useState(subjectClass.end_date || '');
  const [maxStudents, setMaxStudents] = useState(subjectClass.max_students ? String(subjectClass.max_students) : '');
  const [room, setRoom] = useState(subjectClass.room || '');
  const [scheduleText, setScheduleText] = useState(subjectClass.schedule_text || '');
  const [status, setStatus] = useState<ClassStatus>(subjectClass.status || 'DRAFT');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const instructorOptions = useMemo<SelectOption[]>(
    () =>
      (instructorsReq.data?.items || []).map((ins) => ({
        value: ins.id,
        code: ins.code,
        label: `${ins.full_name} (${ins.email})`,
      })),
    [instructorsReq.data?.items]
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await teachingApi.updateClass(subjectClass.id, {
        code: code.trim().toUpperCase(),
        title: title.trim(),
        ...(instructorId ? { instructor_id: instructorId } : {}),
        delivery_mode: deliveryMode,
        start_date: startDate || null,
        end_date: endDate || null,
        max_students: maxStudents.trim() ? Number(maxStudents) : null,
        room: room.trim(),
        schedule_text: scheduleText.trim(),
        status,
      });
      push('Đã cập nhật lớp môn học', title.trim(), 'success');
      onSaved();
    } catch (ex) {
      setErr(errMsg(ex));
      push('Không thể cập nhật lớp môn học', errMsg(ex), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Chỉnh sửa lớp môn học — ${subjectClass.code}`}
      onClose={onClose}
      width={620}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="cohort-edit-class-form" loading={busy}>
            Lưu thay đổi
          </Btn>
        </>
      }
    >
      <form id="cohort-edit-class-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Mã lớp môn học" required>
          <input
            className="t-input"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            maxLength={40}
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
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={200}
          />
        </Field>
        <Field label="Giảng viên phụ trách" wide asDiv>
          {instructorsReq.loading && !instructorsReq.data ? (
            <Loading rows={1} />
          ) : (
            <SearchableSelect
              value={instructorId}
              onChange={setInstructorId}
              options={instructorOptions}
              placeholder={subjectClass.instructor_name || 'Chọn giảng viên...'}
              searchPlaceholder="Tìm theo mã, họ tên hoặc email..."
              emptyText="Chưa có giảng viên khả dụng"
              ariaLabel="Giảng viên phụ trách"
            />
          )}
        </Field>
        <Field label="Ngày bắt đầu">
          <input type="date" className="t-input tabular-nums" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Ngày kết thúc">
          <input type="date" className="t-input tabular-nums" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        <Field label="Sĩ số tối đa">
          <input type="number" min={1} max={1000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="VD: 35" />
        </Field>
        <Field label="Phòng học / Link">
          <input className="t-input" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="VD: P.302 hoặc Google Meet" />
        </Field>
        <Field label="Lịch học dự kiến" wide>
          <input className="t-input" value={scheduleText} onChange={(e) => setScheduleText(e.target.value)} placeholder="VD: Thứ 2 - 4 - 6 (18:30 - 20:30)" />
        </Field>
        <Field
          label="Trạng thái lớp môn học"
          wide
          asDiv
          hint="Chuyển sang trạng thái Đang học để kích hoạt điểm danh, giao bài tập, bài kiểm tra và điều hành giảng dạy."
        >
          <SearchableSelect
            value={status}
            onChange={(val) => setStatus(val as ClassStatus)}
            options={CLASS_STATUS_OPTIONS}
            searchable={false}
            ariaLabel="Trạng thái lớp môn học"
          />
        </Field>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};
