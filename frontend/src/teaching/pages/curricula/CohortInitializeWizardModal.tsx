import React, { useMemo, useState } from 'react';
import {
  CurriculumItem,
  DeliveryMode,
  RoomType,
  masterApi,
  teachingApi,
} from '../../api';
import {
  Btn,
  CodeChip,
  EmptyState,
  Field,
  Loading,
  NumberInput,
  SearchInput,
  SegmentedControl,
  ToggleOptionCard,
  Tone,
  WizardSheetModal,
  errMsg,
  fmtDateTime,
  fmtMoney,
  normalizeViText,
  todayVn,
  useAsync,
  useToast,
} from '../../ui';
import { IconCalendar, IconCheck, IconRocket, IconSearch, IconX } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';

const WEEKDAY_LABELS = [
  { v: 1, l: 'T2' },
  { v: 2, l: 'T3' },
  { v: 3, l: 'T4' },
  { v: 4, l: 'T5' },
  { v: 5, l: 'T6' },
  { v: 6, l: 'T7' },
  { v: 0, l: 'CN' },
];

const COHORT_WIZARD_STEPS = [
  { id: 'overview', title: 'Khung CT & Thông tin' },
  { id: 'classes', title: 'Phân công GV & Phòng' },
  { id: 'learners', title: 'Ghi danh Học viên' },
  { id: 'completion', title: 'Lịch học & Công bố' },
];

export const CohortInitializeWizardModal: React.FC<{
  defaultCurriculumId?: string;
  onClose: () => void;
  onInitialized: (cohortId: string, title: string) => void;
}> = ({ defaultCurriculumId = '', onClose, onInitialized }) => {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const curriculaReq = useAsync(() => masterApi.listCurricula({ status: 'ACTIVE', page_size: 100 }), []);
  const facilitiesReq = useAsync(() => masterApi.getFacilitiesOverview(), []);
  const studentsReq = useAsync(() => teachingApi.users('STUDENT'), []);

  const publishedCurricula = (curriculaReq.data?.items || []).filter(
    (c: CurriculumItem) => c.status === 'ACTIVE' && (c.lifecycle_status || 'PUBLISHED') === 'PUBLISHED'
  );

  const [curriculumId, setCurriculumId] = useState(defaultCurriculumId);
  const effectiveCurrId = curriculumId || publishedCurricula[0]?.id || '';
  const bpReq = useAsync(
    () => (effectiveCurrId ? masterApi.getCurriculumBlueprint(effectiveCurrId) : Promise.resolve(null)),
    [effectiveCurrId]
  );
  const [curriculumVersionId, setCurriculumVersionId] = useState('');
  const publishedVersions = (bpReq.data?.versions || []).filter((v) => !v.status || v.status === 'PUBLISHED');
  const effectiveCurrVerId = publishedVersions.some((v) => v.id === curriculumVersionId)
    ? curriculumVersionId
    : bpReq.data?.curriculum?.published_version_id || publishedVersions[0]?.id || '';

  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [semester, setSemester] = useState('Đợt 1');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('HYBRID');
  const [startDate, setStartDate] = useState(todayVn(7));
  const [endDate, setEndDate] = useState(todayVn(180));
  const [maxStudents, setMaxStudents] = useState(30);
  const [campusId, setCampusId] = useState('');
  const effectiveCampusId = campusId || facilitiesReq.data?.campuses?.[0]?.id || '';
  const [recurrenceMode, setRecurrenceMode] = useState<'WEEKLY' | 'MONTHLY' | 'UNSCHEDULED'>('WEEKLY');
  const [weekdays, setWeekdays] = useState<number[]>([1, 3, 5]);
  const [monthDaysText, setMonthDaysText] = useState('5, 15, 25');
  const [startTime, setStartTime] = useState('18:30');
  const [endTime, setEndTime] = useState('20:30');
  const [instructorOverrides, setInstructorOverrides] = useState<Record<string, string>>({});
  const [roomTypeOverrides, setRoomTypeOverrides] = useState<Record<string, RoomType>>({});
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [learnerQuery, setLearnerQuery] = useState('');
  const [studentCodesText, setStudentCodesText] = useState('');
  const [publishNow, setPublishNow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const curriculumSelectOptions = useMemo<SelectOption[]>(
    () =>
      publishedCurricula.map((c) => ({
        value: c.id,
        code: c.code,
        label: `${c.title} (${c.version})`,
        meta: `${c.subjects_count} môn · ${fmtMoney(c.final_tuition_fee || 0)}`,
      })),
    [publishedCurricula]
  );

  const currSubjects = bpReq.data?.subjects || [];
  const hasEmptySubjects = Boolean(effectiveCurrId && !bpReq.loading && currSubjects.length === 0);

  const allStudents = studentsReq.data?.items || [];
  const selectedStudentSet = useMemo(() => new Set(selectedStudentIds), [selectedStudentIds]);
  const studentById = useMemo(() => new Map(allStudents.map((u) => [u.id, u])), [allStudents]);

  const filteredStudents = useMemo(() => {
    const q = normalizeViText(learnerQuery);
    if (!q) return allStudents;
    const tokens = q.split(/\s+/).filter(Boolean);
    return allStudents.filter((u) => {
      const hay = normalizeViText(`${u.code} ${u.full_name} ${u.email}`);
      return tokens.every((tk) => hay.includes(tk));
    });
  }, [allStudents, learnerQuery]);

  const toggleStudent = (id: string) => {
    setSelectedStudentIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllFilteredStudents = () => {
    const next = new Set(selectedStudentIds);
    for (const u of filteredStudents) next.add(u.id);
    setSelectedStudentIds(Array.from(next));
  };

  const canAdvanceStep0 = Boolean(
    effectiveCurrId && !bpReq.loading && !hasEmptySubjects && code.trim().length >= 2 && title.trim().length >= 2
  );

  const submitWizard = async () => {
    if (!effectiveCurrId) {
      setErr('Cần có ít nhất 1 Khung chương trình ở trạng thái "Đã ban hành" để mở lớp.');
      setStep(0);
      return;
    }
    if (hasEmptySubjects) {
      setErr('Khung chương trình được chọn chưa có môn học nào để sinh lớp.');
      setStep(0);
      return;
    }
    if (!code.trim() || !title.trim()) {
      setErr('Vui lòng nhập đầy đủ Mã khóa học và Tên khóa học.');
      setStep(0);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const classConfigs: Record<string, Record<string, unknown>> = {};
      for (const s of bpReq.data?.subjects || []) {
        classConfigs[s.course_id] = {
          instructor_id: instructorOverrides[s.course_id] || undefined,
          required_room_type: roomTypeOverrides[s.course_id] || s.required_room_type || 'THEORY_ROOM',
        };
      }

      const quickSchedule =
        recurrenceMode === 'UNSCHEDULED'
          ? { enabled: false }
          : {
              enabled: true,
              recurrence_mode: recurrenceMode,
              weekdays,
              month_days: monthDaysText
                .split(',')
                .map((n) => Number(n.trim()))
                .filter((n) => n >= 1 && n <= 31),
              start_time: startTime,
              end_time: endTime,
            };

      const pickedCodes = selectedStudentIds
        .map((id) => studentById.get(id)?.code)
        .filter((c): c is string => Boolean(c));
      const pastedTokens = studentCodesText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const dedupedIdentifiers: string[] = [];
      const seenKeys = new Set<string>();
      for (const tk of [...pickedCodes, ...pastedTokens]) {
        const low = tk.toLowerCase();
        if (!seenKeys.has(low)) {
          seenKeys.add(low);
          dedupedIdentifiers.push(tk);
        }
      }

      const res = await masterApi.initializeCohortWizard({
        curriculum_id: effectiveCurrId,
        curriculum_version_id: effectiveCurrVerId || undefined,
        code: code.trim(),
        title: title.trim(),
        academic_year: academicYear.trim(),
        semester: semester.trim(),
        delivery_mode: deliveryMode,
        start_date: startDate,
        end_date: endDate || undefined,
        max_students: maxStudents,
        campus_id: effectiveCampusId,
        publish_schedule: recurrenceMode !== 'UNSCHEDULED' && publishNow,
        quick_schedule: quickSchedule,
        class_configs: classConfigs,
        student_identifiers: dedupedIdentifiers,
      });

      toast({
        tone: 'success',
        title: `Đã khởi tạo Khóa học ${res.code} (${res.classes.length} lớp môn · ${res.sessions_created} buổi)`,
        detail:
          recurrenceMode !== 'UNSCHEDULED' && publishNow
            ? `Đã công bố TKB & quy đổi hạn nộp cho ${res.assignments_due_resolved} bài tập.`
            : 'Các buổi học đã sinh ở Bản nháp/Khay chờ xếp lịch để điều phối thêm trên Thời khóa biểu.',
      });
      onInitialized(res.cohort_id, res.title);
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  const handleNext = () => {
    setErr(null);
    if (step === 0) {
      if (!canAdvanceStep0) {
        setErr('Vui lòng chọn Khung chương trình Đã ban hành và nhập Mã khóa học, Tên khóa học.');
        return;
      }
      setStep(1);
      return;
    }
    if (step < COHORT_WIZARD_STEPS.length - 1) {
      setStep((s) => s + 1);
      return;
    }
    void submitWizard();
  };

  const selectedCurr = publishedCurricula.find((c) => c.id === effectiveCurrId);

  return (
    <WizardSheetModal
      title="Tạo khóa học"
      stepIndex={step}
      steps={COHORT_WIZARD_STEPS}
      onClose={onClose}
      onBack={step > 0 ? () => setStep((s) => Math.max(0, s - 1)) : undefined}
      onStepSelect={(idx) => setStep(idx)}
      onNext={handleNext}
      onQuickFinish={() => void submitWizard()}
      quickFinishLabel="Tạo nhanh"
      quickFinishDisabled={publishedCurricula.length === 0 || !canAdvanceStep0}
      nextDisabled={publishedCurricula.length === 0 || (step === 0 && !canAdvanceStep0)}
      nextLabel={step === COHORT_WIZARD_STEPS.length - 1 ? 'Tạo khóa học' : 'Tiếp tục'}
      busy={busy}
      width={960}
      flatBody
    >
      {err && (
        <div className="m-semantic-notice" data-tone="warning" role="alert">
          {err}
        </div>
      )}

      {publishedCurricula.length === 0 && !curriculaReq.loading ? (
        <EmptyState
          title="Chưa có Khung chương trình Đã ban hành"
          text="Chỉ Khung chương trình ở trạng thái 'Đã ban hành' mới được mở khóa học. Vui lòng ban hành Khung chương trình trước."
        />
      ) : (
        <>
          {step === 0 && (
            <div className="t-form-grid">
                <Field label="Tên khóa học" required wide>
                  <input
                    className="t-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="VD: Khóa Fullstack K02 — Tối 2-4-6"
                    maxLength={200}
                    autoFocus
                  />
                </Field>

                <Field label="Khung chương trình áp dụng" required wide={publishedVersions.length === 0} asDiv>
                  <SearchableSelect
                    value={effectiveCurrId}
                    onChange={(val) => {
                      setCurriculumId(val);
                      setCurriculumVersionId('');
                    }}
                    options={curriculumSelectOptions}
                    placeholder="Chọn Khung chương trình Đã ban hành..."
                    searchPlaceholder="Tìm theo mã hoặc tên khung..."
                    ariaLabel="Chọn Khung chương trình Đã ban hành"
                  />
                  {effectiveCurrId && (
                    <div
                      className="t-small"
                      style={{ color: hasEmptySubjects ? 'var(--status-warning)' : 'var(--text-secondary)' }}
                    >
                      {bpReq.loading
                        ? 'Đang kiểm tra danh sách môn học trong khung...'
                        : hasEmptySubjects
                          ? `Khung ${selectedCurr?.code || ''} chưa có môn học nào để sinh lớp.`
                          : `Đóng gói 1-1 theo Khung: tự động sinh ${currSubjects.length} lớp môn học`}
                    </div>
                  )}
                </Field>

                {publishedVersions.length > 0 && (
                  <Field label="Phiên bản Snapshot" asDiv>
                    <SearchableSelect
                      value={effectiveCurrVerId}
                      onChange={setCurriculumVersionId}
                      searchable={false}
                      options={publishedVersions.map((v) => ({
                        value: v.id,
                        code: v.version_label,
                        label: `Phiên bản #${v.version_number}`,
                        meta: `Ban hành ${fmtDateTime(v.published_at)}`,
                      }))}
                      ariaLabel="Phiên bản Snapshot áp dụng"
                    />
                  </Field>
                )}

                <Field label="Mã khóa học" required>
                  <input
                    className="t-input tabular-nums"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="VD: FS-K02-2026"
                    maxLength={40}
                    aria-label="Mã khóa học"
                  />
                </Field>

                <Field label="Sĩ số tối đa">
                  <NumberInput
                    className="t-input tabular-nums"
                    min={5}
                    max={500}
                    value={maxStudents}
                    onChange={(e) => setMaxStudents(Math.max(5, Number(e.target.value) || 30))}
                    aria-label="Sĩ số tối đa"
                  />
                </Field>

                <Field label="Niên khóa">
                  <input
                    className="t-input tabular-nums"
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    placeholder="VD: 2026-2027"
                    aria-label="Niên khóa"
                    maxLength={40}
                  />
                </Field>

                <Field label="Học kỳ / Đợt đào tạo">
                  <input
                    className="t-input"
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    placeholder="VD: Học kỳ 1, Đợt 1..."
                    aria-label="Học kỳ hoặc đợt đào tạo"
                    maxLength={60}
                  />
                </Field>

                <Field label="Ngày khai giảng">
                  <input
                    className="t-input tabular-nums"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    aria-label="Ngày khai giảng"
                  />
                </Field>

                <Field label="Ngày bế giảng dự kiến">
                  <input
                    className="t-input tabular-nums"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    aria-label="Ngày bế giảng dự kiến"
                  />
                </Field>

                <Field label="Cơ sở đào tạo" asDiv>
                  <SearchableSelect
                    value={effectiveCampusId}
                    onChange={setCampusId}
                    searchable={(facilitiesReq.data?.campuses?.length || 0) >= 6}
                    options={(facilitiesReq.data?.campuses || []).map((cp) => ({
                      value: cp.id,
                      code: cp.code,
                      label: cp.name,
                    }))}
                    placeholder="Chọn cơ sở đào tạo"
                    ariaLabel="Cơ sở đào tạo mặc định"
                  />
                </Field>

                <Field label="Hình thức tổ chức" asDiv>
                  <SearchableSelect
                    value={deliveryMode}
                    onChange={(v) => setDeliveryMode(v as DeliveryMode)}
                    searchable={false}
                    options={[
                      { value: 'HYBRID', label: 'Kết hợp (Hybrid)' },
                      { value: 'OFFLINE', label: 'Trực tiếp' },
                      { value: 'ONLINE', label: 'Trực tuyến' },
                    ]}
                    ariaLabel="Hình thức tổ chức khóa học"
                  />
                </Field>
            </div>
          )}

          {step === 1 && (
            <>
              <div>
                <strong style={{ fontSize: 15 }}>Phân công Giảng viên &amp; Loại phòng cho từng Lớp môn</strong>
                <p className="t-sub" style={{ margin: '4px 0 0' }}>
                  Hệ thống tự động sinh {bpReq.data?.subjects.length || 0} lớp môn học kèm Snapshot học liệu, bài tập và đầu điểm từ {selectedCurr?.code || 'Khung chương trình'}.
                </p>
              </div>
              {bpReq.loading ? (
                <Loading rows={4} />
              ) : !bpReq.data || bpReq.data.subjects.length === 0 ? (
                <EmptyState title="Khung chương trình chưa có môn học" text="Khung chương trình này chưa khai báo môn học thành phần." />
              ) : (
                <div className="t-table-card t-table-wrap">
                  <table
                    className="t-table t-course-table t-sub-compact"
                    style={{ tableLayout: 'fixed', width: '100%', minWidth: 740 }}
                  >
                    <colgroup>
                      <col style={{ width: '13%' }} />
                      <col style={{ width: '27%' }} />
                      <col style={{ width: '12%' }} />
                      <col style={{ width: '27%' }} />
                      <col style={{ width: '21%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="t-code-col">Mã môn</th>
                        <th>Tên môn học</th>
                        <th className="num">Buổi gợi ý</th>
                        <th>Giảng viên chính</th>
                        <th>Loại phòng yêu cầu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bpReq.data.subjects.map((s) => {
                        const planCount = bpReq.data?.session_plans_by_course?.[s.course_id]?.length || 0;
                        return (
                          <tr key={s.id}>
                            <td className="t-code-col">{s.course_code}</td>
                            <td>
                              <strong>{s.course_title}</strong>
                            </td>
                            <td className="num tabular-nums">{planCount || '—'}</td>
                            <td>
                              <SearchableSelect
                                size="sm"
                                ariaLabel={`Giảng viên cho ${s.course_code}`}
                                value={instructorOverrides[s.course_id] || ''}
                                onChange={(val) => setInstructorOverrides({ ...instructorOverrides, [s.course_id]: val })}
                                searchPlaceholder="Tìm mã hoặc tên giảng viên..."
                                options={[
                                  { value: '', label: 'Mặc định theo môn học' },
                                  ...(facilitiesReq.data?.instructors || []).map((ins) => ({
                                    value: ins.id,
                                    code: ins.code,
                                    label: ins.full_name,
                                  })),
                                ]}
                              />
                            </td>
                            <td>
                              <SearchableSelect
                                size="sm"
                                searchable={false}
                                ariaLabel={`Loại phòng cho ${s.course_code}`}
                                value={roomTypeOverrides[s.course_id] || s.required_room_type || 'THEORY_ROOM'}
                                onChange={(val) => setRoomTypeOverrides({ ...roomTypeOverrides, [s.course_id]: val as RoomType })}
                                options={[
                                  { value: 'THEORY_ROOM', label: 'Phòng lý thuyết' },
                                  { value: 'COMPUTER_LAB', label: 'Phòng máy' },
                                  { value: 'ONLINE', label: 'Trực tuyến' },
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <strong style={{ fontSize: 15 }}>Ghi danh Học viên vào Khóa học</strong>
                <p className="t-sub" style={{ margin: '4px 0 0' }}>
                  Chọn nhanh từ thẻ học viên hoặc dán danh sách mã số/email để ghi danh đồng loạt vào tất cả lớp môn.
                </p>
              </div>

              <div className="trn-picker-split">
                <div className="trn-picker-left">
                  <div className="trn-picker-toolbar">
                    <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                      <SearchInput
                        value={learnerQuery}
                        onChange={setLearnerQuery}
                        placeholder="Tìm theo họ tên, mã số, email..."
                        label="Tìm học viên để ghi danh"
                      />
                    </div>
                    {filteredStudents.length > 0 && (
                      <Btn small variant="secondary" onClick={selectAllFilteredStudents}>
                        Chọn tất cả ({filteredStudents.length})
                      </Btn>
                    )}
                  </div>

                  <div className="trn-picker-scroll">
                    {studentsReq.loading && !studentsReq.data ? (
                      <Loading rows={4} />
                    ) : filteredStudents.length === 0 ? (
                      <EmptyState
                        title="Không tìm thấy học viên"
                        text="Thử từ khóa khác hoặc nhập mã số/email ở khung bên cạnh."
                        icon={<IconSearch size={18} />}
                      />
                    ) : (
                      <div className="trn-picker-card-grid">
                        {filteredStudents.map((u) => {
                          const isSel = selectedStudentSet.has(u.id);
                          const initials = u.full_name
                            .trim()
                            .split(/\s+/)
                            .slice(-2)
                            .map((w) => w[0]?.toUpperCase() || '')
                            .join('');
                          return (
                            <button
                              key={u.id}
                              type="button"
                              className={`trn-picker-card${isSel ? ' is-selected' : ''}`}
                              aria-pressed={isSel}
                              onClick={() => toggleStudent(u.id)}
                            >
                              <span className="saas-avatar" aria-hidden="true">
                                {initials || 'HV'}
                              </span>
                              <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, paddingRight: 22 }}>
                                <strong style={{ fontSize: 13.5, lineHeight: 1.3 }}>{u.full_name}</strong>
                                {u.code && <CodeChip>{u.code}</CodeChip>}
                                <span
                                  className="t-muted t-small"
                                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                >
                                  {u.email}
                                </span>
                              </span>
                              <span className="trn-picker-card__check" aria-hidden="true">
                                {isSel && <IconCheck size={12} />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <aside className="trn-picker-right" aria-label="Học viên đã chọn">
                  <div className="trn-picker-right__head">
                    <span className="tabular-nums">Học viên đã gán ({selectedStudentIds.length})</span>
                    {selectedStudentIds.length > 0 && (
                      <button type="button" className="trn-filter-reset" onClick={() => setSelectedStudentIds([])}>
                        Xóa hết
                      </button>
                    )}
                  </div>
                  {selectedStudentIds.length === 0 ? (
                    <div className="t-muted t-small" style={{ padding: '18px 8px', textAlign: 'center' }}>
                      Chưa chọn học viên nào (có thể bổ sung sau khi mở khóa học).
                    </div>
                  ) : (
                    <div className="trn-picker-selected-list">
                      {selectedStudentIds.map((id) => {
                        const u = studentById.get(id);
                        if (!u) return null;
                        return (
                          <div key={id} className="trn-picker-selected-chip">
                            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {u.code ? `${u.code} · ` : ''}
                              {u.full_name}
                            </span>
                            <button
                              type="button"
                              className="t-icon-btn"
                              aria-label={`Bỏ chọn ${u.full_name}`}
                              onClick={() => toggleStudent(id)}
                            >
                              <IconX size={14} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <Field label="Hoặc dán mã số / email hàng loạt" hint="Phân cách bằng dấu phẩy hoặc xuống dòng">
                    <textarea
                      className="t-input"
                      rows={3}
                      value={studentCodesText}
                      onChange={(e) => setStudentCodesText(e.target.value)}
                      placeholder="VD: HS50101, HS50102..."
                    />
                  </Field>
                </aside>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div
                style={{
                  padding: '12px 16px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <CodeChip>{code.trim().toUpperCase() || 'CHƯA CÓ MÃ'}</CodeChip>
                    <strong style={{ fontSize: 15 }}>{title.trim() || 'Khóa học mới'}</strong>
                  </div>
                  <Tone tone="info">Khởi tạo 1 lần</Tone>
                </div>
                <div className="t-muted t-small tabular-nums" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {selectedCurr?.code && (
                    <>
                      <span>{selectedCurr.code}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>{bpReq.data?.subjects.length || 0} lớp môn</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedStudentIds.length} học viên chọn sẵn</span>
                </div>
              </div>

              <div>
                <strong style={{ fontSize: 15 }}>Cấu hình Lịch học &amp; Công bố Thời khóa biểu</strong>
                <p className="t-sub" style={{ margin: '4px 0 0' }}>
                  Chọn phương thức sinh buổi học tự động (tự né ngày nghỉ lễ) và quy đổi hạn nộp bài tập trước khi khởi tạo.
                </p>
              </div>

              <div className="trn-toggle-list">
                <ToggleOptionCard
                  icon={<IconCalendar size={18} />}
                  title="Tự động rải Thời khóa biểu định kỳ"
                  description="Tắt để đưa toàn bộ buổi học vào Khay chờ xếp lịch kéo thả thủ công trên Thời khóa biểu."
                  badge={
                    <Tone tone={recurrenceMode === 'UNSCHEDULED' ? 'muted' : 'info'}>
                      {recurrenceMode === 'UNSCHEDULED'
                        ? 'Khay chờ xếp lịch'
                        : recurrenceMode === 'WEEKLY'
                          ? 'Lặp theo Tuần'
                          : 'Lặp theo Tháng'}
                    </Tone>
                  }
                  checked={recurrenceMode !== 'UNSCHEDULED'}
                  onChange={(on) => setRecurrenceMode(on ? 'WEEKLY' : 'UNSCHEDULED')}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div>
                      <SegmentedControl
                        size="sm"
                        ariaLabel="Kiểu lặp lịch học"
                        value={recurrenceMode === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY'}
                        onChange={(v) => setRecurrenceMode(v)}
                        options={[
                          { value: 'WEEKLY', label: 'Lặp theo Tuần' },
                          { value: 'MONTHLY', label: 'Lặp theo Tháng' },
                        ]}
                      />
                    </div>

                    {recurrenceMode === 'WEEKLY' && (
                      <Field label="Các ngày học trong tuần">
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {WEEKDAY_LABELS.map((w) => {
                            const active = weekdays.includes(w.v);
                            return (
                              <button
                                key={w.v}
                                type="button"
                                className={`t-btn t-btn--small ${active ? 't-btn--primary' : ''}`}
                                onClick={() =>
                                  setWeekdays((prev) => (prev.includes(w.v) ? prev.filter((x) => x !== w.v) : [...prev, w.v]))
                                }
                              >
                                {w.l}
                              </button>
                            );
                          })}
                        </div>
                      </Field>
                    )}

                    {recurrenceMode === 'MONTHLY' && (
                      <Field label="Các ngày trong tháng (phân cách bằng dấu phẩy)">
                        <input
                          className="t-input tabular-nums"
                          value={monthDaysText}
                          onChange={(e) => setMonthDaysText(e.target.value)}
                          placeholder="VD: 5, 15, 25"
                        />
                      </Field>
                    )}

                    <div className="t-form-grid">
                      <Field label="Giờ bắt đầu ca học">
                        <input
                          className="t-input tabular-nums"
                          type="time"
                          value={startTime}
                          onChange={(e) => setStartTime(e.target.value)}
                        />
                      </Field>
                      <Field label="Giờ kết thúc ca học">
                        <input
                          className="t-input tabular-nums"
                          type="time"
                          value={endTime}
                          onChange={(e) => setEndTime(e.target.value)}
                        />
                      </Field>
                    </div>
                  </div>
                </ToggleOptionCard>

                <ToggleOptionCard
                  icon={<IconRocket size={18} />}
                  title="Công bố Thời khóa biểu &amp; Quy đổi hạn nộp ngay"
                  description="Tự động hiển thị lịch cho Giảng viên/Học viên và chuyển đổi hạn nộp tương đối thành ngày cụ thể."
                  disabled={recurrenceMode === 'UNSCHEDULED'}
                  badge={
                    <Tone tone={publishNow && recurrenceMode !== 'UNSCHEDULED' ? 'success' : 'muted'}>
                      {publishNow && recurrenceMode !== 'UNSCHEDULED' ? 'Công bố ngay' : 'Lưu nháp'}
                    </Tone>
                  }
                  checked={recurrenceMode !== 'UNSCHEDULED' && publishNow}
                  onChange={setPublishNow}
                />
              </div>
            </>
          )}
        </>
      )}
    </WizardSheetModal>
  );
};
