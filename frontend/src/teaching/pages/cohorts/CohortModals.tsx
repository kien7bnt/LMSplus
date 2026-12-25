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
  ErrorState,
  Field,
  Loading,
  Modal,
  PickerCandidateItem,
  SegmentedControl,
  Tabs,
  TwoPanePickerModal,
  errMsg,
  fmtDate,
  useAsync,
  useToast,
  NumberInput,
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
  const selectedCurr = items.find((curr) => curr.id === selectedCurriculumId) || null;
  const bpReq = useAsync(
    () => (selectedCurriculumId ? masterApi.getCurriculumBlueprint(selectedCurriculumId) : Promise.resolve(null)),
    [selectedCurriculumId]
  );
  const currSubjects = bpReq.data?.subjects || [];
  const hasEmptySubjects = Boolean(selectedCurriculumId && !bpReq.loading && currSubjects.length === 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCurriculumId) {
      setErr('Cần có ít nhất 1 Khung chương trình ở trạng thái "Đã ban hành" trước khi mở khóa học.');
      return;
    }
    if (hasEmptySubjects) {
      setErr('Khung chương trình được chọn chưa có môn học nào để sinh lớp.');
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
          <Btn variant="primary" type="submit" form="cohort-create-form" loading={busy} disabled={items.length === 0 || hasEmptySubjects || bpReq.loading}>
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
          <div className="t-field t-field--wide">
            <div
              className="m-semantic-notice"
              data-tone={hasEmptySubjects ? 'warning' : 'info'}
              style={{ padding: 12 }}
            >
              {bpReq.loading ? (
                <span>Đang tải danh sách môn học của khung chương trình…</span>
              ) : currSubjects.length === 0 ? (
                <span>
                  Khung chương trình <strong>{selectedCurr?.code}</strong> chưa có môn học nào. Hãy đóng gói ít nhất 1 môn học vào khung trước khi tạo khóa.
                </span>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
                  <strong>
                    Đóng gói 1-1 theo Khung: tự động tạo {currSubjects.length} lớp môn học tương ứng
                  </strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {currSubjects.map((s) => (
                      <span key={s.id} className="t-code-plain" style={{ fontSize: 12 }}>
                        {s.course_code} · {s.course_title}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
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
            <NumberInput min={1} max={1000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="VD: 35" />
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
          <NumberInput min={1} max={2000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="Không giới hạn" />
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

function generateTempPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export const AddCohortStudentsModal: React.FC<{
  cohort: CohortDetail;
  onClose: () => void;
  onAdded: () => void;
}> = ({ cohort, onClose, onAdded }) => {
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const canCreateStudent = cohort.capabilities.can_create_student !== false;
  const [mode, setMode] = useState<'list' | 'import' | 'create'>('list');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [importText, setImportText] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const studentsReq = useAsync(() => teachingApi.users('STUDENT'), []);

  const activeStudentIds = useMemo(
    () => new Set(cohort.students.filter((s) => s.status === 'ACTIVE').map((s) => s.student_id)),
    [cohort.students]
  );

  const studentOptions = useMemo<PickerCandidateItem[]>(() => {
    const rows = studentsReq.data?.items || [];
    return rows
      .filter((u) => !activeStudentIds.has(u.id))
      .map((u) => ({
        id: u.id,
        code: u.code,
        title: u.full_name,
        subtitle: u.email,
      }));
  }, [studentsReq.data?.items, activeStudentIds]);

  const handleConfirmPicker = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await masterApi.addCohortStudents(cohort.id, selectedIds, true);
      push(
        'Đã thêm học viên vào khóa học',
        `Thêm ${res.added.length}, kích hoạt lại ${res.reactivated.length}, đã có ${res.already_enrolled.length}.`,
        'success'
      );
      onAdded();
    } catch (ex) {
      const msg = errMsg(ex);
      setErr(msg);
      push('Không thêm được học viên', msg, 'error');
      setBusy(false);
    }
  };

  const submitImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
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

  const submitCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!newFullName.trim() || !newEmail.trim() || !newPassword) {
      setErr('Vui lòng điền đầy đủ Họ tên, Email và Mật khẩu ban đầu.');
      return;
    }
    setBusy(true);
    try {
      const res = await masterApi.createAndEnrollCohortStudent(cohort.id, {
        full_name: newFullName.trim(),
        email: newEmail.trim(),
        code: newCode.trim() || undefined,
        password: newPassword,
      });
      const synced = res.sync_summary?.classes_synced ?? 0;
      push(
        'Đã tạo và ghi danh học viên mới',
        `${res.student.code} · ${res.student.full_name}${synced > 0 ? ` — đã đồng bộ ${synced} lớp môn học.` : '.'}`,
        'success'
      );
      onAdded();
    } catch (ex) {
      const msg = errMsg(ex);
      setErr(msg);
      push('Không tạo được học viên mới', msg, 'error');
      setBusy(false);
    }
  };

  const modeSwitcher = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="m-semantic-notice">
        {cohort.status === 'ACTIVE' ? (
          <>Khóa học <strong>{cohort.code}</strong> đã khai giảng và đang đào tạo. Học viên mới thêm sẽ tự động đồng bộ vào tất cả Lớp môn học trực thuộc (không ảnh hưởng dữ liệu điểm danh hoặc học bù/học lại hiện có).</>
        ) : (
          <>Học viên được thêm vào đây sẽ tự động cập nhật dùng chung cho tất cả Lớp môn học trực thuộc khóa <strong>{cohort.code}</strong>.</>
        )}
      </div>
      <div>
        <SegmentedControl
          ariaLabel="Phương thức thêm học viên"
          value={mode}
          onChange={(id) => {
            setMode(id as 'list' | 'import' | 'create');
            setErr(null);
          }}
          options={[
            { value: 'list', label: 'Chọn từ danh sách', count: selectedIds.length },
            { value: 'import', label: 'Nhập mã / email' },
            ...(canCreateStudent ? [{ value: 'create', label: 'Tạo học viên mới' }] : []),
          ]}
        />
      </div>
      {err && <p className="t-field__error" role="alert">{err}</p>}
    </div>
  );

  if (mode === 'list') {
    if (studentsReq.loading && !studentsReq.data) {
      return (
        <Modal title="Ghi danh học viên vào khóa học" onClose={onClose} width={720}>
          {modeSwitcher}
          <Loading rows={4} />
        </Modal>
      );
    }
    if (studentsReq.error) {
      return (
        <Modal title="Ghi danh học viên vào khóa học" onClose={onClose} width={720}>
          {modeSwitcher}
          <ErrorState error={studentsReq.error} onRetry={studentsReq.reload} />
        </Modal>
      );
    }
    return (
      <TwoPanePickerModal
        title="Ghi danh học viên vào khóa học"
        items={studentOptions}
        selectedIds={selectedIds}
        onChangeSelectedIds={setSelectedIds}
        onClose={onClose}
        onConfirm={handleConfirmPicker}
        confirmLabel="Thêm vào khóa"
        layout="card"
        searchPlaceholder="Tìm học viên theo mã HV, họ tên hoặc email..."
        emptyText={
          canCreateStudent
            ? 'Chưa có học viên khả dụng. Chuyển sang mục "Tạo học viên mới" ở trên để tạo tài khoản và ghi danh ngay.'
            : 'Tất cả học viên khả dụng đều đã tham gia khóa học này hoặc không khớp từ khóa.'
        }
        busy={busy}
        topNotice={modeSwitcher}
        width={900}
      />
    );
  }

  if (mode === 'create') {
    return (
      <Modal
        title="Tạo học viên mới & ghi danh vào khóa"
        onClose={onClose}
        width={640}
        footer={
          <>
            <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
            <Btn
              variant="primary"
              type="submit"
              form="cohort-create-student-form"
              loading={busy}
              disabled={!newFullName.trim() || !newEmail.trim() || !newPassword}
            >
              Tạo &amp; thêm vào khóa
            </Btn>
          </>
        }
      >
        <form id="cohort-create-student-form" onSubmit={submitCreateStudent} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {modeSwitcher}
          <div className="t-form-grid">
            <Field label="Họ và tên" required>
              <input
                className="t-input"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                placeholder="VD: Nguyễn Văn An"
                minLength={2}
                maxLength={160}
                required
              />
            </Field>
            <Field label="Mã học viên" hint="Để trống để hệ thống tự sinh (VD: HV1A2B3C).">
              <input
                className="t-input"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="VD: HV2027001"
                maxLength={40}
              />
            </Field>
            <Field label="Email đăng nhập" required wide>
              <input
                type="email"
                className="t-input"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="hocvien@example.com"
                maxLength={180}
                required
              />
            </Field>
            <Field label="Mật khẩu ban đầu" required wide hint="Tối thiểu 8 ký tự trên môi trường thực tế (tối thiểu 6 ký tự trên local).">
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  className="t-input"
                  style={{ flex: '1 1 220px' }}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Nhập mật khẩu ban đầu..."
                  minLength={6}
                  autoComplete="new-password"
                  required
                />
                <Btn
                  small
                  variant="secondary"
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? 'Ẩn' : 'Hiện'}
                </Btn>
                <Btn
                  small
                  variant="secondary"
                  type="button"
                  onClick={() => {
                    setNewPassword(generateTempPassword());
                    setShowPassword(true);
                  }}
                >
                  Tạo ngẫu nhiên
                </Btn>
              </div>
            </Field>
          </div>
        </form>
      </Modal>
    );
  }

  return (
    <Modal
      title="Nhập danh sách học viên hàng loạt"
      onClose={onClose}
      width={620}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn
            variant="primary"
            type="submit"
            form="cohort-add-students-form"
            loading={busy}
            disabled={!importText.trim()}
          >
            Nhập danh sách vào khóa
          </Btn>
        </>
      }
    >
      <form id="cohort-add-students-form" onSubmit={submitImport} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {modeSwitcher}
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
      </form>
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
          <NumberInput min={1} max={1000} className="t-input tabular-nums" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="VD: 35" />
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
