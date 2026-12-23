import React, { useMemo, useState } from 'react';
import { Course, CurriculumItem, DeliveryMode, masterApi, teachingApi } from '../../api';
import {
  Btn,
  CodeChip,
  ContentTypeSymbol,
  EmptyState,
  Field,
  Loading,
  SearchInput,
  ToggleOptionCard,
  Tone,
  WizardSheetModal,
  errMsg,
  label,
  normalizeViText,
  useAsync,
  useToast,
} from '../../ui';
import { IconCheck, IconPlus, IconTrash, IconX } from '../../components/Icons';
import { SearchableSelect } from '../../components/SearchableSelect';

interface DraftStage {
  tempId: string;
  code: string;
  title: string;
  stage_type: 'PHASE' | 'SEMESTER' | 'CUSTOM';
}

interface DraftSubject {
  course: Course;
  stageTempId: string;
  is_mandatory: boolean;
}

const WIZARD_STEPS = [
  { id: 'overview', title: 'Tổng quan lộ trình' },
  { id: 'content', title: 'Giai đoạn & Môn học' },
  { id: 'completion', title: 'Điều kiện tốt nghiệp' },
];

export const CurriculumCreateWizardModal: React.FC<{
  onClose: () => void;
  onSaved: (created: CurriculumItem) => void;
}> = ({ onClose, onSaved }) => {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Step 1: Overview
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [version, setVersion] = useState('1.0');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [programType, setProgramType] = useState<'INSTRUCTOR_LED' | 'SELF_PACED'>('INSTRUCTOR_LED');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('HYBRID');
  const [durationMonths, setDurationMonths] = useState(6);
  const [description, setDescription] = useState('');

  // Step 2: Stages & Courses
  const [stages, setStages] = useState<DraftStage[]>([
    { tempId: 'st-1', code: 'GD1', title: 'Giai đoạn 1 — Kiến thức nền tảng', stage_type: 'PHASE' },
  ]);
  const [newStageTitle, setNewStageTitle] = useState('');
  const [selectedSubjects, setSelectedSubjects] = useState<DraftSubject[]>([]);
  const [courseQuery, setCourseQuery] = useState('');

  // Step 3: Graduation criteria (Toggle cards)
  const [passAllMandatory, setPassAllMandatory] = useState(true);
  const [enforceThresholds, setEnforceThresholds] = useState(true);
  const [minAvgScore, setMinAvgScore] = useState(5);
  const [minAttendancePct, setMinAttendancePct] = useState(80);
  const [requireElectives, setRequireElectives] = useState(false);
  const [minElectives, setMinElectives] = useState(1);

  const coursesReq = useAsync(() => teachingApi.courses({ page_size: 100 }), []);
  const allCourses = coursesReq.data?.items || [];

  const selectedCourseIds = useMemo(
    () => new Set(selectedSubjects.map((s) => s.course.id)),
    [selectedSubjects]
  );

  const filteredCourses = useMemo(() => {
    const q = normalizeViText(courseQuery);
    if (!q) return allCourses;
    const tokens = q.split(/\s+/).filter(Boolean);
    return allCourses.filter((c) => {
      const hay = normalizeViText(`${c.code} ${c.title} ${c.department_name || ''}`);
      return tokens.every((tk) => hay.includes(tk));
    });
  }, [allCourses, courseQuery]);

  const addDraftStage = () => {
    const clean = newStageTitle.trim();
    if (!clean) return;
    const nextIdx = stages.length + 1;
    setStages((prev) => [
      ...prev,
      {
        tempId: `st-${Date.now()}-${nextIdx}`,
        code: `GD${nextIdx}`,
        title: clean,
        stage_type: 'PHASE',
      },
    ]);
    setNewStageTitle('');
  };

  const toggleSelectCourse = (course: Course) => {
    if (selectedCourseIds.has(course.id)) {
      setSelectedSubjects((prev) => prev.filter((s) => s.course.id !== course.id));
    } else {
      setSelectedSubjects((prev) => [
        ...prev,
        {
          course,
          stageTempId: stages[0]?.tempId || '',
          is_mandatory: true,
        },
      ]);
    }
  };

  const canAdvanceStep0 = code.trim().length >= 2 && title.trim().length >= 2;

  const handleFinish = async () => {
    if (!canAdvanceStep0) {
      setStep(0);
      setErr('Vui lòng nhập đầy đủ Mã khung chương trình và Tên khung chương trình.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const created = await masterApi.createCurriculum({
        code: code.trim().toUpperCase(),
        title: title.trim(),
        version: version.trim() || '1.0',
        effective_date: effectiveDate || undefined,
        description: description.trim(),
      });

      await masterApi.saveCurriculumBlueprint(created.id, {
        program_type: programType,
        delivery_mode: deliveryMode,
        standard_duration_months: durationMonths,
        standard_duration_text: `${durationMonths} tháng`,
        graduation_criteria: {
          pass_all_mandatory: passAllMandatory,
          min_electives_passed: requireElectives ? minElectives : 0,
          min_avg_score: enforceThresholds ? minAvgScore : 0,
          min_attendance_pct: enforceThresholds ? minAttendancePct : 0,
          require_mandatory_outcomes: false,
          extra_requirements: [],
          certificate_template_code: 'CERT-STD-2026',
        },
      });

      const stageIdByTemp = new Map<string, string>();
      if (stages.length > 0) {
        await masterApi.saveCurriculumStages(
          created.id,
          stages.map((st) => ({
            code: st.code,
            title: st.title,
            stage_type: st.stage_type,
          }))
        );
        const bp = await masterApi.getCurriculumBlueprint(created.id);
        for (const draftSt of stages) {
          const matched = (bp.stages || []).find((realSt) => realSt.code === draftSt.code);
          if (matched) stageIdByTemp.set(draftSt.tempId, matched.id);
        }
      }

      for (let i = 0; i < selectedSubjects.length; i += 1) {
        const sub = selectedSubjects[i];
        const stageIdx = stages.findIndex((st) => st.tempId === sub.stageTempId);
        const realStageId = sub.stageTempId ? stageIdByTemp.get(sub.stageTempId) || null : null;
        await masterApi.addCurriculumSubject(created.id, {
          course_id: sub.course.id,
          stage_id: realStageId,
          semester_order: stageIdx >= 0 ? Math.min(12, stageIdx + 1) : 1,
          planned_periods: 30,
          planned_hours: 22.5,
          is_mandatory: sub.is_mandatory,
        });
      }

      onSaved(created);
    } catch (ex) {
      const msg = errMsg(ex);
      setErr(msg);
      toast({ tone: 'error', title: 'Không thể khởi tạo khung chương trình', detail: msg });
      setBusy(false);
    }
  };

  const handleNext = () => {
    setErr(null);
    if (step === 0) {
      if (!canAdvanceStep0) {
        setErr('Vui lòng nhập Mã khung chương trình và Tên khung chương trình.');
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

  return (
    <WizardSheetModal
      title="Tạo khung chương trình"
      stepIndex={step}
      steps={WIZARD_STEPS}
      onClose={onClose}
      onBack={step > 0 ? () => setStep((s) => Math.max(0, s - 1)) : undefined}
      onStepSelect={(idx) => setStep(idx)}
      onNext={handleNext}
      onQuickFinish={() => void handleFinish()}
      quickFinishLabel="Tạo nhanh"
      quickFinishDisabled={!canAdvanceStep0}
      nextDisabled={step === 0 && !canAdvanceStep0}
      nextLabel={step === WIZARD_STEPS.length - 1 ? 'Tạo khung chương trình' : 'Tiếp tục'}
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
            <Field label="Tên khung chương trình" required wide>
              <input
                className="t-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Khung chương trình Tiếng Anh Giao tiếp Chuẩn B1"
                maxLength={200}
                autoFocus
              />
            </Field>

            <Field label="Mã khung chương trình" required>
              <input
                className="t-input tabular-nums"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="VD: CT-ENG-B1-2026"
                maxLength={40}
              />
            </Field>

            <Field label="Phiên bản">
              <input
                className="t-input tabular-nums"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="VD: 2026.1"
                aria-label="Phiên bản"
                maxLength={32}
              />
            </Field>

            <Field label="Thời lượng đào tạo (tháng)">
              <input
                type="number"
                min={0.5}
                max={60}
                step={0.5}
                className="t-input tabular-nums"
                value={durationMonths}
                onChange={(e) => setDurationMonths(Number(e.target.value) || 1)}
                aria-label="Số tháng đào tạo"
              />
            </Field>

            <Field label="Ngày hiệu lực">
              <input
                type="date"
                className="t-input tabular-nums"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                aria-label="Ngày hiệu lực"
              />
            </Field>

            <Field label="Loại chương trình" asDiv>
              <SearchableSelect
                value={programType}
                onChange={(v) => setProgramType(v as 'INSTRUCTOR_LED' | 'SELF_PACED')}
                searchable={false}
                options={[
                  { value: 'INSTRUCTOR_LED', label: 'Có lớp & Giảng viên' },
                  { value: 'SELF_PACED', label: 'Tự học trực tuyến' },
                ]}
                ariaLabel="Loại chương trình"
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
                ariaLabel="Hình thức tổ chức"
              />
            </Field>

            <Field label="Mô tả mục tiêu & đối tượng học viên" wide>
              <textarea
                className="t-input"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mô tả ngắn gọn lộ trình học tập, đối tượng phù hợp và kết quả đầu ra..."
                maxLength={2000}
              />
              <span className="t-muted t-small tabular-nums" style={{ textAlign: 'right' }}>
                {description.length}/2000
              </span>
            </Field>
          </div>
        </div>
      )}

      {step === 1 && (
        <>
          {/* Persistent Step 1 Summary Header (Trenning Pattern) */}
          <div className="trn-doc-card" style={{ padding: '16px 20px', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <ContentTypeSymbol kind="curriculum" size="sm" />
                <CodeChip>{code || 'CHƯA CÓ MÃ'}</CodeChip>
                <strong style={{ fontSize: 16 }}>{title || 'Khung chương trình mới'}</strong>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Tone tone="info">{label('programType', programType)}</Tone>
                <Tone tone="neutral">{label('delivery', deliveryMode)}</Tone>
                <span className="t-muted t-small tabular-nums">{durationMonths} tháng</span>
              </div>
            </div>
            {description && <p className="t-sub" style={{ margin: 0 }}>{description}</p>}
          </div>

          {/* Stage Builder Strip */}
          <div className="trn-doc-card" style={{ padding: 18, gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong style={{ fontSize: 14.5 }}>1. Nhóm / Giai đoạn học tập</strong>
                <div className="t-muted t-small">Chia lộ trình thành các học kỳ hoặc chặng học (tùy chọn).</div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="t-input"
                  style={{ width: 240 }}
                  value={newStageTitle}
                  onChange={(e) => setNewStageTitle(e.target.value)}
                  placeholder="Tên giai đoạn mới (VD: Chuyên ngành)..."
                  maxLength={120}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addDraftStage();
                    }
                  }}
                />
                <Btn small variant="secondary" icon={<IconPlus size={14} />} onClick={addDraftStage} disabled={!newStageTitle.trim()}>
                  Thêm giai đoạn
                </Btn>
              </div>
            </div>

            {stages.length > 0 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {stages.map((st, idx) => (
                  <span key={st.tempId} className="trn-filter-chip" style={{ paddingRight: 6 }}>
                    <strong className="tabular-nums">{st.code}</strong> · {st.title}
                    {stages.length > 1 && (
                      <button
                        type="button"
                        className="trn-filter-chip__remove"
                        aria-label={`Xóa giai đoạn ${st.title}`}
                        onClick={() => {
                          const remaining = stages.filter((_, i) => i !== idx);
                          setStages(remaining);
                          setSelectedSubjects((prev) =>
                            prev.map((s) =>
                              s.stageTempId === st.tempId ? { ...s, stageTempId: remaining[0]?.tempId || '' } : s
                            )
                          );
                        }}
                      >
                        <IconX size={12} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Two-Pane Course Library Selector */}
          <div className="trn-doc-card" style={{ padding: 18 }}>
            <strong style={{ fontSize: 14.5 }}>2. Chọn Môn học vào Lộ trình ({selectedSubjects.length} môn đã chọn)</strong>
            {coursesReq.loading ? (
              <Loading rows={3} />
            ) : (
              <div className="trn-picker-split">
                <div className="trn-picker-left">
                  <SearchInput
                    value={courseQuery}
                    onChange={setCourseQuery}
                    placeholder="Tìm môn học theo mã hoặc tên..."
                    label="Tìm môn học trong kho"
                  />
                  <div className="trn-picker-scroll">
                    {filteredCourses.length === 0 ? (
                      <EmptyState title="Không tìm thấy môn học" text="Bạn có thể tạo khung trước rồi thêm môn học sau." />
                    ) : (
                      filteredCourses.map((c) => {
                        const isSel = selectedCourseIds.has(c.id);
                        return (
                          <div key={c.id} className={`trn-picker-row${isSel ? ' is-selected' : ''}`}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                              <ContentTypeSymbol kind="course" size="sm" />
                              <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <CodeChip>{c.code}</CodeChip>
                                  <strong style={{ fontSize: 13.5 }}>{c.title}</strong>
                                </div>
                                <div className="t-muted t-small">
                                  {c.department_name || 'Chưa phân đơn vị'} · {c.lessons_count} bài học
                                </div>
                              </div>
                            </div>
                            <Btn small variant={isSel ? 'secondary' : 'primary'} onClick={() => toggleSelectCourse(c)}>
                              {isSel ? (
                                <>
                                  <IconCheck size={13} /> Đã thêm
                                </>
                              ) : (
                                <>
                                  <IconPlus size={13} /> Thêm
                                </>
                              )}
                            </Btn>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <aside className="trn-picker-right" aria-label="Danh sách môn trong lộ trình">
                  <div className="trn-picker-right__head">
                    <span className="tabular-nums">Đã chọn ({selectedSubjects.length})</span>
                    {selectedSubjects.length > 0 && (
                      <button type="button" className="trn-filter-reset" onClick={() => setSelectedSubjects([])}>
                        Xóa hết
                      </button>
                    )}
                  </div>
                  {selectedSubjects.length === 0 ? (
                    <div className="t-muted t-small" style={{ padding: '24px 8px', textAlign: 'center' }}>
                      Chọn môn học từ cột bên trái (có thể bỏ qua và gắn sau).
                    </div>
                  ) : (
                    <div className="trn-picker-selected-list">
                      {selectedSubjects.map((item, idx) => (
                        <div
                          key={item.course.id}
                          style={{
                            padding: 10,
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border-subtle)',
                            background: 'var(--bg-surface)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span style={{ fontSize: 13, fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              #{idx + 1} · {item.course.code} — {item.course.title}
                            </span>
                            <button
                              type="button"
                              className="t-icon-btn"
                              aria-label={`Gỡ ${item.course.title}`}
                              onClick={() => toggleSelectCourse(item.course)}
                            >
                              <IconTrash size={14} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            {stages.length > 0 && (
                              <SearchableSelect
                                size="sm"
                                searchable={false}
                                className="t-flex-1"
                                value={item.stageTempId}
                                ariaLabel={`Giai đoạn của ${item.course.title}`}
                                options={stages.map((st) => ({
                                  value: st.tempId,
                                  code: st.code,
                                  label: st.title,
                                }))}
                                onChange={(val) => {
                                  setSelectedSubjects((prev) =>
                                    prev.map((s) => (s.course.id === item.course.id ? { ...s, stageTempId: val } : s))
                                  );
                                }}
                              />
                            )}
                            <button
                              type="button"
                              className="t-btn t-btn--small t-btn--secondary"
                              onClick={() =>
                                setSelectedSubjects((prev) =>
                                  prev.map((s) =>
                                    s.course.id === item.course.id ? { ...s, is_mandatory: !s.is_mandatory } : s
                                  )
                                )
                              }
                            >
                              {item.is_mandatory ? 'Bắt buộc' : 'Tự chọn'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </aside>
              </div>
            )}
          </div>
        </>
      )}

      {step === 2 && (
        <div className="trn-doc-card">
          <div>
            <strong style={{ fontSize: 16 }}>Điều kiện tốt nghiệp & Hoàn thành lộ trình</strong>
            <p className="t-sub" style={{ margin: '4px 0 0' }}>
              Bật các tiêu chí xét hoàn thành Khung chương trình và cấu hình ngưỡng đạt cho từng mục.
            </p>
          </div>

          <div className="trn-toggle-list">
            <ToggleOptionCard
              icon={<ContentTypeSymbol kind="curriculum" size="sm" />}
              title="Hoàn thành 100% môn học bắt buộc"
              description="Học viên phải hoàn thành đạt chuẩn toàn bộ các môn bắt buộc trong các giai đoạn."
              badge={<Tone tone={passAllMandatory ? 'success' : 'muted'}>{passAllMandatory ? 'Đang bật' : 'Tắt'}</Tone>}
              checked={passAllMandatory}
              onChange={setPassAllMandatory}
            />

            <ToggleOptionCard
              icon={<ContentTypeSymbol kind="quiz" size="sm" />}
              title="Ngưỡng điểm trung bình & chuyên cần tối thiểu"
              description="Áp dụng ngưỡng điểm tổng kết và tỷ lệ tham dự lớp tối thiểu để đủ điều kiện xét tốt nghiệp."
              badge={
                enforceThresholds ? (
                  <CodeChip>{`TB ≥ ${minAvgScore} · CC ≥ ${minAttendancePct}%`}</CodeChip>
                ) : (
                  <Tone tone="muted">Không giới hạn</Tone>
                )
              }
              checked={enforceThresholds}
              onChange={setEnforceThresholds}
            >
              <div className="t-form-grid">
                <Field label="Điểm trung bình tối thiểu (thang 10)">
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={10}
                    className="t-input tabular-nums"
                    value={minAvgScore}
                    onChange={(e) => setMinAvgScore(Number(e.target.value) || 0)}
                  />
                </Field>
                <Field label="Chuyên cần tối thiểu (%)">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className="t-input tabular-nums"
                    value={minAttendancePct}
                    onChange={(e) => setMinAttendancePct(Number(e.target.value) || 0)}
                  />
                </Field>
              </div>
            </ToggleOptionCard>

            <ToggleOptionCard
              icon={<ContentTypeSymbol kind="course" size="sm" />}
              title="Yêu cầu tích lũy môn học tự chọn"
              description="Yêu cầu học viên hoàn thành tối thiểu một số môn tự chọn bên cạnh các môn cốt lõi."
              badge={
                requireElectives ? (
                  <CodeChip>{`Tối thiểu ${minElectives} môn`}</CodeChip>
                ) : (
                  <Tone tone="muted">Không bắt buộc</Tone>
                )
              }
              checked={requireElectives}
              onChange={setRequireElectives}
            >
              <Field label="Số môn tự chọn tối thiểu">
                <input
                  type="number"
                  min={1}
                  max={20}
                  className="t-input tabular-nums"
                  value={minElectives}
                  onChange={(e) => setMinElectives(Math.max(1, Number(e.target.value) || 1))}
                />
              </Field>
            </ToggleOptionCard>
          </div>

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
            <div>
              <strong>Tóm tắt khởi tạo:</strong>{' '}
              <span className="tabular-nums">
                {code.toUpperCase()} — {title} · {stages.length} giai đoạn · {selectedSubjects.length} môn học
              </span>
            </div>
            <Tone tone="info">Trạng thái ban đầu: Bản nháp</Tone>
          </div>
        </div>
      )}
    </WizardSheetModal>
  );
};
