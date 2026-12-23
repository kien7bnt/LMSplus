import React, { useEffect, useMemo, useState } from 'react';
import { ApiHttpError } from '../../../api/elearningClient';
import { Course, CourseStatus, DepartmentItem, RoomType, masterApi, teachingApi } from '../../api';
import { IconPlus, IconTrash } from '../../components/Icons';
import { MultiSearchSelect, SearchableSelect, SelectOption } from '../../components/SearchableSelect';
import {
  Btn,
  CodeChip,
  ContentTypeSymbol,
  Field,
  ToggleOptionCard,
  Tone,
  WizardSheetModal,
  errMsg,
  label,
  useToast,
} from '../../ui';

interface DraftChapter {
  tempId: string;
  title: string;
}

const COURSE_WIZARD_STEPS = [
  { id: 'overview', title: 'Tổng quan môn học' },
  { id: 'standards', title: 'Thời lượng & Tiêu chuẩn đạt' },
  { id: 'outline', title: 'Đề cương & Chương học' },
];

const ROOM_TYPE_OPTIONS: SelectOption[] = [
  { value: 'THEORY_ROOM', label: 'Phòng lý thuyết' },
  { value: 'COMPUTER_LAB', label: 'Phòng máy' },
  { value: 'ONLINE', label: 'Trực tuyến' },
];

export const CourseCreateWizardModal: React.FC<{
  canPickInstructor: boolean;
  onClose: () => void;
  onSaved: (created: Course) => void;
}> = ({ canPickInstructor, onClose, onSaved }) => {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Step 1: Overview
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<'DRAFT' | 'PUBLISHED'>('DRAFT');
  const [departmentId, setDepartmentId] = useState('');
  const [coDeptIds, setCoDeptIds] = useState<string[]>([]);
  const [authorInstructorIds, setAuthorInstructorIds] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [targetAudience, setTargetAudience] = useState('');

  // Step 2: Duration & Exam Standards
  const [theoryPeriods, setTheoryPeriods] = useState(15);
  const [practicePeriods, setPracticePeriods] = useState(15);
  const [selfStudyPeriods, setSelfStudyPeriods] = useState(15);
  const [minsPerPeriod, setMinsPerPeriod] = useState(45);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>(['THEORY_ROOM']);
  const [enforceThresholds, setEnforceThresholds] = useState(true);
  const [passScore, setPassScore] = useState(5);
  const [minAttendancePct, setMinAttendancePct] = useState(70);
  const [requireMandatoryAsg, setRequireMandatoryAsg] = useState(true);

  // Step 3: Initial Chapters
  const [chapters, setChapters] = useState<DraftChapter[]>([
    { tempId: 'ch-1', title: 'Chương 1 — Giới thiệu & Kiến thức nền tảng' },
  ]);
  const [newChapterTitle, setNewChapterTitle] = useState('');

  const [depts, setDepts] = useState<DepartmentItem[]>([]);
  const [instructors, setInstructors] = useState<
    Array<{ id: string; full_name: string; code: string; department_id?: string | null; department_name?: string | null }>
  >([]);

  useEffect(() => {
    teachingApi.listDepartments().then((r) => setDepts(r.items || [])).catch(() => setDepts([]));
    if (canPickInstructor) {
      teachingApi.users('INSTRUCTOR').then((r) => setInstructors(r.items || [])).catch(() => setInstructors([]));
    }
  }, [canPickInstructor]);

  const deptOptions = useMemo<SelectOption[]>(
    () => depts.map((d) => ({ value: d.id, code: d.code, label: d.name })),
    [depts]
  );

  const coDeptOptions = useMemo<SelectOption[]>(
    () => depts.filter((d) => d.id !== departmentId).map((d) => ({ value: d.id, code: d.code, label: d.name })),
    [depts, departmentId]
  );

  const deptNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of depts) m.set(d.id, d.name);
    return m;
  }, [depts]);

  const instructorOptions = useMemo<SelectOption[]>(
    () =>
      instructors.map((u) => {
        const deptName = u.department_name || (u.department_id ? deptNameById.get(u.department_id) : '') || '';
        return {
          value: u.id,
          code: u.code,
          label: u.full_name,
          meta: deptName || undefined,
          searchText: `${u.code || ''} ${u.full_name} ${deptName}`,
        };
      }),
    [instructors, deptNameById]
  );

  const addDraftChapter = () => {
    const clean = newChapterTitle.trim();
    if (!clean) return;
    setChapters((prev) => [...prev, { tempId: `ch-${Date.now()}-${prev.length + 1}`, title: clean }]);
    setNewChapterTitle('');
  };

  const validCode = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/.test(code.trim());
  const validTitle = title.trim().length >= 3;
  const validInstructors = !canPickInstructor || authorInstructorIds.length > 0;
  const canAdvanceStep0 = validCode && validTitle && validInstructors;

  const validateStep0 = (): string | null => {
    if (!validCode) return 'Mã môn học gồm 2–40 ký tự: chữ, số, dấu chấm hoặc gạch ngang.';
    if (!validTitle) return 'Tên môn học cần tối thiểu 3 ký tự.';
    if (!validInstructors) return 'Vui lòng chọn ít nhất 1 giảng viên phụ trách biên soạn.';
    return null;
  };

  const handleFinish = async () => {
    const step0Err = validateStep0();
    if (step0Err) {
      setStep(0);
      setErr(step0Err);
      return;
    }

    setBusy(true);
    setErr(null);
    try {
      const cleanCoDepts = coDeptIds.filter((id) => id && id !== departmentId);
      const payload: Record<string, unknown> = {
        code: code.trim().toUpperCase(),
        title: title.trim(),
        description: description.trim(),
        target_audience: targetAudience.trim(),
        co_teaching_department_ids: cleanCoDepts,
        status: 'DRAFT' as CourseStatus,
      };
      if (departmentId) payload.department_id = departmentId;
      if (canPickInstructor && authorInstructorIds.length > 0) {
        payload.instructor_id = authorInstructorIds[0];
        payload.author_instructor_ids = authorInstructorIds;
      }

      const created = await teachingApi.createCourse(payload);

      const cleanRoomTypes: RoomType[] = roomTypes.length > 0 ? roomTypes : ['THEORY_ROOM'];

      await masterApi.saveCourseTrainingProfile(created.id, {
        reference_tuition_fee: 0,
        theory_periods: theoryPeriods,
        practice_periods: practicePeriods,
        self_study_periods: selfStudyPeriods,
        minutes_per_period: minsPerPeriod,
        required_room_type: cleanRoomTypes[0],
        required_room_types: cleanRoomTypes,
        grading_scale: 10,
        pass_score: enforceThresholds ? passScore : 0,
        exam_conditions: {
          min_attendance_pct: enforceThresholds ? minAttendancePct : 0,
          require_all_mandatory_assignments: requireMandatoryAsg,
          min_assignment_pct: requireMandatoryAsg ? 100 : 0,
          extra_note: '',
        },
      });

      for (const ch of chapters) {
        const cleanTitle = ch.title.trim();
        if (cleanTitle) {
          await teachingApi.createChapter(created.id, { title: cleanTitle });
        }
      }

      let finalCourse = created;
      if (status === 'PUBLISHED') {
        finalCourse = await teachingApi.setCourseStatus(created.id, 'PUBLISHED');
      }

      toast({
        tone: 'success',
        title: 'Đã tạo môn học mới',
        detail: `${finalCourse.code} · ${finalCourse.title}`,
      });
      onSaved(finalCourse);
    } catch (ex) {
      const msg = ex instanceof ApiHttpError ? ex.message : errMsg(ex);
      setErr(msg);
      toast({ tone: 'error', title: 'Không tạo được môn học', detail: msg });
      setBusy(false);
    }
  };

  const handleNext = () => {
    setErr(null);
    if (step === 0) {
      const step0Err = validateStep0();
      if (step0Err) {
        setErr(step0Err);
        return;
      }
      setStep(1);
      return;
    }
    if (step === 1) {
      setStep(2);
      return;
    }
    void handleFinish();
  };

  const selectedDeptName = departmentId ? deptNameById.get(departmentId) || '' : 'Đơn vị mặc định';
  const totalClassPeriods = Math.max(0, theoryPeriods) + Math.max(0, practicePeriods);

  return (
    <WizardSheetModal
      title="Tạo môn học"
      stepIndex={step}
      steps={COURSE_WIZARD_STEPS}
      onClose={onClose}
      onBack={step > 0 ? () => setStep((s) => Math.max(0, s - 1)) : undefined}
      onStepSelect={(idx) => setStep(idx)}
      onNext={handleNext}
      onQuickFinish={() => void handleFinish()}
      quickFinishLabel="Tạo nhanh"
      quickFinishDisabled={!canAdvanceStep0}
      nextDisabled={step === 0 && !canAdvanceStep0}
      nextLabel={step === COURSE_WIZARD_STEPS.length - 1 ? 'Tạo môn học' : 'Tiếp tục'}
      busy={busy}
    >
      {err && (
        <div className="m-semantic-notice" data-tone="warning" role="alert">
          {err}
        </div>
      )}

      {step === 0 && (
        <div className="trn-doc-card">
          <div className="t-form-grid">
            <Field label="Tên môn học" required wide>
              <input
                className="t-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Toán tư duy lớp 5 — Cơ bản"
                maxLength={200}
                autoFocus
              />
            </Field>

            <Field label="Mã môn học" required>
              <input
                className="t-input tabular-nums"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="VD: TOAN5-CB"
                maxLength={40}
                aria-label="Mã môn học"
              />
            </Field>

            <Field label="Trạng thái ban đầu" asDiv>
              <SearchableSelect
                value={status}
                onChange={(v) => setStatus(v as 'DRAFT' | 'PUBLISHED')}
                searchable={false}
                options={[
                  { value: 'DRAFT', label: 'Bản nháp' },
                  { value: 'PUBLISHED', label: 'Đã xuất bản' },
                ]}
                ariaLabel="Trạng thái ban đầu của môn học"
              />
            </Field>

            <Field label="Đơn vị quản lý" wide={!canPickInstructor} asDiv>
              <SearchableSelect
                value={departmentId}
                onChange={(val) => {
                  setDepartmentId(val);
                  setCoDeptIds((prev) => prev.filter((id) => id !== val));
                }}
                options={[{ value: '', label: 'Theo đơn vị mặc định' }, ...deptOptions]}
                placeholder="Chọn đơn vị quản lý"
                searchPlaceholder="Tìm theo mã hoặc tên đơn vị..."
                ariaLabel="Đơn vị quản lý"
              />
            </Field>

            {canPickInstructor && (
              <Field label="Giảng viên phụ trách biên soạn" required asDiv>
                <MultiSearchSelect
                  values={authorInstructorIds}
                  onChange={setAuthorInstructorIds}
                  options={instructorOptions}
                  placeholder="Chọn giảng viên phụ trách biên soạn"
                  searchPlaceholder="Tìm giảng viên theo mã, tên hoặc đơn vị..."
                  emptyText="Không tìm thấy giảng viên phù hợp"
                  ariaLabel="Giảng viên phụ trách biên soạn"
                />
              </Field>
            )}

            <Field label="Đơn vị phối hợp giảng dạy (tùy chọn)" wide asDiv>
              <MultiSearchSelect
                values={coDeptIds}
                onChange={setCoDeptIds}
                options={coDeptOptions}
                placeholder="Chọn các đơn vị phối hợp giảng dạy (tùy chọn)"
                searchPlaceholder="Tìm đơn vị phối hợp theo mã hoặc tên..."
                emptyText="Chưa có thêm đơn vị phối hợp khác"
                ariaLabel="Các đơn vị phối hợp giảng dạy"
              />
            </Field>

            <Field label="Mô tả mục tiêu & nội dung môn học" wide>
              <textarea
                className="t-input"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mô tả ngắn gọn nội dung cốt lõi và mục tiêu cần đạt của môn học..."
                maxLength={2000}
              />
              <span className="t-muted t-small tabular-nums" style={{ textAlign: 'right' }}>
                {description.length}/2000
              </span>
            </Field>

            <Field label="Đối tượng học viên (tùy chọn)" wide>
              <textarea
                className="t-input"
                rows={2}
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="VD: Học viên mới bắt đầu hoặc học sinh ôn thi nâng cao..."
                maxLength={1000}
              />
            </Field>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="trn-doc-card">
          <div>
            <strong style={{ fontSize: 16 }}>Thời lượng chuẩn &amp; Tiêu chuẩn đánh giá</strong>
            <p className="t-sub" style={{ margin: '4px 0 0' }}>
              Thiết lập định mức tiết học, loại phòng và điều kiện đạt chuẩn cho môn học.
            </p>
          </div>

          <div className="trn-form-grid-4">
            <Field label="Lý thuyết (tiết)">
              <input
                type="number"
                min={0}
                max={500}
                className="t-input tabular-nums"
                value={theoryPeriods}
                onChange={(e) => setTheoryPeriods(Math.max(0, Number(e.target.value) || 0))}
              />
            </Field>
            <Field label="Thực hành (tiết)">
              <input
                type="number"
                min={0}
                max={500}
                className="t-input tabular-nums"
                value={practicePeriods}
                onChange={(e) => setPracticePeriods(Math.max(0, Number(e.target.value) || 0))}
              />
            </Field>
            <Field label="Tự học (tiết)">
              <input
                type="number"
                min={0}
                max={500}
                className="t-input tabular-nums"
                value={selfStudyPeriods}
                onChange={(e) => setSelfStudyPeriods(Math.max(0, Number(e.target.value) || 0))}
              />
            </Field>
            <Field label="Số phút / tiết">
              <input
                type="number"
                min={15}
                max={180}
                className="t-input tabular-nums"
                value={minsPerPeriod}
                onChange={(e) => setMinsPerPeriod(Math.max(15, Number(e.target.value) || 45))}
              />
            </Field>
          </div>

          <Field label="Loại phòng học chuẩn" asDiv>
            <MultiSearchSelect
              values={roomTypes}
              onChange={(vals) => setRoomTypes(vals as RoomType[])}
              searchable={false}
              options={ROOM_TYPE_OPTIONS}
              placeholder="Chọn loại phòng học chuẩn"
              ariaLabel="Loại phòng học chuẩn"
            />
          </Field>

          <div className="trn-toggle-list">
            <ToggleOptionCard
              icon={<ContentTypeSymbol kind="quiz" size="sm" />}
              title="Ngưỡng điểm đạt & chuyên cần dự thi"
              description="Áp dụng điểm đạt tối thiểu (thang 10) và tỷ lệ chuyên cần tối thiểu để đủ điều kiện dự thi kết thúc môn."
              badge={
                enforceThresholds ? (
                  <CodeChip>{`Đạt ≥ ${passScore} · CC ≥ ${minAttendancePct}%`}</CodeChip>
                ) : (
                  <Tone tone="muted">Không giới hạn</Tone>
                )
              }
              checked={enforceThresholds}
              onChange={setEnforceThresholds}
            >
              <div className="t-form-grid">
                <Field label="Điểm đạt môn (thang 10)">
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={10}
                    className="t-input tabular-nums"
                    value={passScore}
                    onChange={(e) => setPassScore(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
                  />
                </Field>
                <Field label="Chuyên cần dự thi tối thiểu (%)">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className="t-input tabular-nums"
                    value={minAttendancePct}
                    onChange={(e) => setMinAttendancePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                  />
                </Field>
              </div>
            </ToggleOptionCard>

            <ToggleOptionCard
              icon={<ContentTypeSymbol kind="course" size="sm" />}
              title="Yêu cầu hoàn thành bài tập bắt buộc"
              description="Học viên cần nộp đủ các bài tập bắt buộc trước khi tổng kết kết quả môn học."
              badge={<Tone tone={requireMandatoryAsg ? 'success' : 'muted'}>{requireMandatoryAsg ? 'Đang bật' : 'Tắt'}</Tone>}
              checked={requireMandatoryAsg}
              onChange={setRequireMandatoryAsg}
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <>
          <div className="trn-doc-card" style={{ padding: '14px 18px', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <ContentTypeSymbol kind="course" size="sm" />
                <CodeChip>{code || 'CHƯA CÓ MÃ'}</CodeChip>
                <strong style={{ fontSize: 15.5 }}>{title || 'Môn học mới'}</strong>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="t-muted t-small">{selectedDeptName}</span>
                <Tone tone={status === 'PUBLISHED' ? 'success' : 'warning'}>{label('course', status)}</Tone>
              </div>
            </div>
            {description && <p className="t-sub" style={{ margin: 0 }}>{description}</p>}
          </div>

          <div className="trn-doc-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong style={{ fontSize: 15 }}>Khởi tạo nhanh cấu trúc Chương học ({chapters.length})</strong>
                <div className="t-muted t-small">Thêm trước các chương chính của đề cương (có thể bỏ qua và biên soạn chi tiết sau).</div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="t-input"
                  style={{ width: 260 }}
                  value={newChapterTitle}
                  onChange={(e) => setNewChapterTitle(e.target.value)}
                  placeholder="Tên chương mới (VD: Thực hành tổng hợp)..."
                  maxLength={180}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addDraftChapter();
                    }
                  }}
                />
                <Btn small variant="secondary" icon={<IconPlus size={14} />} onClick={addDraftChapter} disabled={!newChapterTitle.trim()}>
                  Thêm chương
                </Btn>
              </div>
            </div>

            {chapters.length === 0 ? (
              <div className="t-muted t-small" style={{ padding: '12px 0' }}>
                Chưa có chương nào — bạn có thể thêm ở ô phía trên hoặc biên soạn chi tiết trong Đề cương sau khi tạo môn.
              </div>
            ) : (
              <div className="t-list">
                {chapters.map((ch, idx) => (
                  <div key={ch.tempId} className="t-list-item">
                    <div>
                      <strong style={{ fontSize: 13.5 }}>
                        <span className="t-muted tabular-nums" style={{ marginRight: 8 }}>#{idx + 1}</span>
                        {ch.title}
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="t-icon-action t-icon-action--danger"
                      aria-label={`Xóa chương ${ch.title}`}
                      title="Xóa chương này"
                      onClick={() => setChapters((prev) => prev.filter((item) => item.tempId !== ch.tempId))}
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div
              style={{
                padding: 14,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-surface-subtle)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div className="tabular-nums">
                <strong>Tóm tắt khởi tạo:</strong> {code.trim().toUpperCase()} — {title.trim()} · {chapters.length} chương · {totalClassPeriods} tiết học
              </div>
              <Tone tone={status === 'PUBLISHED' ? 'success' : 'warning'}>
                Trạng thái ban đầu: {label('course', status)}
              </Tone>
            </div>
          </div>
        </>
      )}
    </WizardSheetModal>
  );
};
