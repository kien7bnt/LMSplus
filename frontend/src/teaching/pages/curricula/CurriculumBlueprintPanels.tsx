import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CurriculumItem,
  CurriculumServiceFeeItem,
  CurriculumStageItem,
  CurriculumStructureSubject,
  DeliveryMode,
  RoomType,
  SessionPlanItem,
  masterApi,
  teachingApi,
} from '../../api';
import {
  Badge,
  Btn,
  Card,
  CodeChip,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  SearchInput,
  SegmentedControl,
  SummaryRailLayout,
  Tabs,
  ToggleOptionCard,
  Tone,
  UiSelect,
  WizardSheetModal,
  errMsg,
  fmtDateTime,
  fmtDecimal,
  fmtMoney,
  fmtMoneyNumber,
  label,
  normalizeViText,
  todayVn,
  useAsync,
  useToast,
} from '../../ui';
import { IconBolt, IconCalendar, IconCheck, IconEdit, IconLink, IconPlus, IconRocket, IconSearch, IconSortOrder, IconTrash, IconX } from '../../components/Icons';
import { MultiSearchSelect, SearchableSelect, SelectOption } from '../../components/SearchableSelect';

const STAGE_TYPE_LABELS: Record<'PHASE' | 'SEMESTER' | 'CUSTOM', string> = {
  PHASE: 'Giai đoạn',
  SEMESTER: 'Học kỳ',
  CUSTOM: 'Tùy chỉnh',
};

const STAGE_TYPE_OPTIONS = [
  { value: 'PHASE', label: 'Giai đoạn' },
  { value: 'SEMESTER', label: 'Học kỳ' },
  { value: 'CUSTOM', label: 'Tùy chỉnh' },
];

const formatVndInput = (val: number): string => {
  if (!Number.isFinite(val) || val <= 0) return '';
  return String(Math.round(val)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseVndInput = (raw: string): number => {
  const digits = raw.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

const WEEKDAY_LABELS = [
  { v: 1, l: 'T2' },
  { v: 2, l: 'T3' },
  { v: 3, l: 'T4' },
  { v: 4, l: 'T5' },
  { v: 5, l: 'T6' },
  { v: 6, l: 'T7' },
  { v: 0, l: 'CN' },
];

// ============================================================================
// 1.2 KHUNG CHƯƠNG TRÌNH — HỌC PHÍ, GIAI ĐOẠN, CHIA BUỔI, TỐT NGHIỆP & BAN HÀNH
// ============================================================================

export const CurriculumBlueprintWorkspace: React.FC<{
  curriculumId: string;
  section: 'overview' | 'structure' | 'sessions' | 'lifecycle';
  onChanged: () => void;
  defaultCourseId?: string;
  onOpenAddSubject?: (stageId?: string) => void;
  onEditSubjectItem?: (subjectId: string) => void;
  onRemoveSubjectItem?: (subjectId: string, title: string) => void;
  onOpenSessionsForCourse?: (courseId: string) => void;
}> = ({
  curriculumId,
  section,
  onChanged,
  defaultCourseId,
  onOpenAddSubject,
  onEditSubjectItem,
  onRemoveSubjectItem,
  onOpenSessionsForCourse,
}) => {
  const toast = useToast();
  const req = useAsync(() => masterApi.getCurriculumBlueprint(curriculumId), [curriculumId]);
  const [overviewSubTab, setOverviewSubTab] = useState<'general' | 'tuition' | 'graduation'>('general');

  const [programType, setProgramType] = useState<'INSTRUCTOR_LED' | 'SELF_PACED'>('INSTRUCTOR_LED');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('HYBRID');
  const [durationMonths, setDurationMonths] = useState(6);
  const [durationText, setDurationText] = useState('6 tháng');
  const [targetAudience, setTargetAudience] = useState('');
  const [entryReq, setEntryReq] = useState('');
  const [isOverridden, setIsOverridden] = useState(false);
  const [manualTuition, setManualTuition] = useState(0);

  // Điều kiện tốt nghiệp (1.2.5)
  const [passAllMandatory, setPassAllMandatory] = useState(true);
  const [minElectives, setMinElectives] = useState(0);
  const [minAvgScore, setMinAvgScore] = useState(5);
  const [minAttendancePct, setMinAttendancePct] = useState(80);
  const [requireMandatoryOutcomes, setRequireMandatoryOutcomes] = useState(false);
  const [extraReqsText, setExtraReqsText] = useState('');
  const [certCode, setCertCode] = useState('CERT-STD-2026');

  const currOutcomesReq = useAsync(
    () => (section === 'overview' && overviewSubTab === 'graduation' ? masterApi.listCurriculumOutcomes(curriculumId) : Promise.resolve(null)),
    [curriculumId, section, overviewSubTab]
  );

  const [fees, setFees] = useState<CurriculumServiceFeeItem[]>([]);
  const [stages, setStages] = useState<Array<{ id?: string; code: string; title: string; stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM' }>>([]);
  const [subjects, setSubjects] = useState<CurriculumStructureSubject[]>([]);

  const [addingStage, setAddingStage] = useState(false);
  const [newStageDraft, setNewStageDraft] = useState<{ code: string; title: string; stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM' }>({
    code: '',
    title: '',
    stage_type: 'PHASE',
  });
  const [editingStageIdx, setEditingStageIdx] = useState<number | null>(null);
  const [editingStageDraft, setEditingStageDraft] = useState<{ id?: string; code: string; title: string; stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM' } | null>(null);
  const [reorderMode, setReorderMode] = useState(false);
  const [prereqModal, setPrereqModal] = useState<{
    subjectId: string;
    courseId: string;
    courseCode: string;
    courseTitle: string;
    selectedIds: string[];
  } | null>(null);

  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [coursePlans, setCoursePlans] = useState<SessionPlanItem[]>([]);
  const [sessionModal, setSessionModal] = useState<{
    mode: 'create' | 'edit';
    index: number | null;
    title: string;
    periods_count: number;
    lesson_ids: string[];
    note: string;
  } | null>(null);
  const selectedCourseTreeReq = useAsync(
    () => (section === 'sessions' && selectedCourseId ? masterApi.getCourseTree(selectedCourseId) : Promise.resolve(null)),
    [section, selectedCourseId]
  );

  const [fromVerId, setFromVerId] = useState('');
  const [toVerId, setToVerId] = useState('CURRENT');
  const cmpReq = useAsync(
    () => (section === 'lifecycle' ? masterApi.compareCurriculumVersions(curriculumId, { from_id: fromVerId || undefined, to_id: toVerId }) : Promise.resolve(null)),
    [curriculumId, section, fromVerId, toVerId]
  );

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!req.data) return;
    const c = req.data.curriculum;
    setProgramType(c.program_type || 'INSTRUCTOR_LED');
    setDeliveryMode(c.delivery_mode || 'HYBRID');
    setDurationMonths(c.standard_duration_months || 6);
    setDurationText(c.standard_duration_text || '6 tháng');
    setTargetAudience(c.target_audience || '');
    setEntryReq(c.entry_requirements || '');
    setIsOverridden(Boolean(c.is_tuition_overridden));
    setManualTuition(c.final_tuition_fee || req.data.totals.auto_tuition_fee || 0);

    const g = c.graduation_criteria || {
      pass_all_mandatory: true,
      min_electives_passed: 0,
      min_avg_score: 5,
      min_attendance_pct: 80,
      extra_requirements: [],
      certificate_template_code: 'CERT-STD-2026',
    };
    setPassAllMandatory(g.pass_all_mandatory ?? true);
    setMinElectives(g.min_electives_passed ?? 0);
    setMinAvgScore(g.min_avg_score ?? 5);
    setMinAttendancePct(g.min_attendance_pct ?? 80);
    setRequireMandatoryOutcomes(Boolean(g.require_mandatory_outcomes ?? false));
    setExtraReqsText((g.extra_requirements || []).join('\n'));
    setCertCode(g.certificate_template_code || 'CERT-STD-2026');

    setFees(req.data.service_fees || []);
    setStages(
      (req.data.stages || []).map((st: CurriculumStageItem) => ({
        id: st.id,
        code: st.code,
        title: st.title,
        stage_type: st.stage_type,
      }))
    );
    setSubjects(req.data.subjects || []);

    const firstCourseId = selectedCourseId || req.data.subjects[0]?.course_id || '';
    setSelectedCourseId(firstCourseId);
    if (firstCourseId) {
      setCoursePlans(req.data.session_plans_by_course?.[firstCourseId] || []);
    }
  }, [req.data]);

  useEffect(() => {
    if (defaultCourseId) {
      setSelectedCourseId(defaultCourseId);
    }
  }, [defaultCourseId]);

  useEffect(() => {
    if (req.data && selectedCourseId) {
      setCoursePlans(req.data.session_plans_by_course?.[selectedCourseId] || []);
    }
  }, [selectedCourseId, req.data]);

  if (req.loading && !req.data) return <Loading rows={5} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  const data = req.data;
  const effLifecycle = data.curriculum.lifecycle_status || 'DRAFT';
  const canOperateLifecycle = data.capabilities.can_manage;
  const canApprove = data.capabilities.can_approve ?? canOperateLifecycle;
  const canManage = canOperateLifecycle && effLifecycle === 'DRAFT';

  const saveOverviewAndGraduation = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await masterApi.saveCurriculumServiceFees(curriculumId, fees);
      await masterApi.saveCurriculumBlueprint(curriculumId, {
        program_type: programType,
        delivery_mode: deliveryMode,
        standard_duration_months: durationMonths,
        standard_duration_text: durationText,
        target_audience: targetAudience,
        entry_requirements: entryReq,
        is_tuition_overridden: isOverridden,
        final_tuition_fee: manualTuition,
        graduation_criteria: {
          pass_all_mandatory: passAllMandatory,
          min_electives_passed: minElectives,
          min_avg_score: minAvgScore,
          min_attendance_pct: minAttendancePct,
          require_mandatory_outcomes: requireMandatoryOutcomes,
          extra_requirements: extraReqsText.split('\n').map((s) => s.trim()).filter(Boolean),
          certificate_template_code: certCode,
        },
      });
      toast({ tone: 'success', title: 'Đã lưu thông tin khung, học phí & điều kiện tốt nghiệp' });
      req.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu cấu hình khung', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const persistStagesList = async (nextStages: Array<{ id?: string; code: string; title: string; stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM' }>, successTitle: string) => {
    setBusy(true);
    try {
      await masterApi.saveCurriculumStages(curriculumId, nextStages);
      toast({ tone: 'success', title: successTitle });
      setAddingStage(false);
      setEditingStageIdx(null);
      setEditingStageDraft(null);
      req.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu nhóm / giai đoạn', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const persistStructureSubjects = async (nextSubjects: CurriculumStructureSubject[], successTitle: string) => {
    setBusy(true);
    try {
      await masterApi.saveCurriculumStructure(
        curriculumId,
        nextSubjects.map((sub, idx) => ({
          id: sub.id,
          stage_id: sub.stage_id || null,
          semester_order: sub.semester_order || 1,
          sort_order: (idx + 1) * 10,
          planned_periods: sub.planned_periods,
          is_mandatory: sub.is_mandatory,
          prerequisite_course_ids: sub.prerequisite_course_ids || [],
          note: sub.note,
        }))
      );
      toast({ tone: 'success', title: successTitle });
      setReorderMode(false);
      setPrereqModal(null);
      req.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu cấu trúc môn học', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const autoSplitCourseInCurriculum = async () => {
    if (!selectedCourseId) return;
    setBusy(true);
    try {
      const r = await masterApi.autoGenerateCurriculumSessionPlan(curriculumId, selectedCourseId);
      setCoursePlans(r.items);
      toast({ tone: 'success', title: `Đã chia tự động ${r.items.length} buổi (1 buổi = 1 bài học)` });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể chia buổi tự động', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const saveCoursePlansInCurriculum = async () => {
    if (!selectedCourseId) return;
    setBusy(true);
    try {
      const r = await masterApi.saveCurriculumSessionPlan(curriculumId, selectedCourseId, coursePlans);
      setCoursePlans(r.items);
      toast({ tone: 'success', title: 'Đã lưu phân bổ buổi học trong Khung chương trình' });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu chia buổi', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const runLifecycle = async (action: 'SUBMIT_REVIEW' | 'APPROVE_PUBLISH' | 'RETURN_DRAFT' | 'DEPRECATE' | 'START_NEW_VERSION') => {
    setBusy(true);
    try {
      const r = await masterApi.transitionCurriculumLifecycle(curriculumId, { action });
      toast({
        tone: 'success',
        title: `Trạng thái Khung chương trình: ${label('curriculumLifecycleStatus', r.lifecycle_status)}`,
        detail: r.version_label || r.version,
      });
      req.reload();
      cmpReq.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể chuyển trạng thái khung', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  if (section === 'overview') {
    const effectiveTuition = isOverridden ? manualTuition : data.totals.auto_tuition_fee;
    const overviewSubmitBtnId = 'curr-blueprint-overview-submit';
    return (
      <form onSubmit={saveOverviewAndGraduation}>
        <SummaryRailLayout
          railTitle="Tóm tắt Khung chương trình"
          railBadge={<Badge kind="curriculumLifecycleStatus" value={data.curriculum.lifecycle_status} />}
          metrics={[
            { label: 'Phiên bản', value: data.curriculum.version || 'v1.0' },
            { label: 'Loại chương trình', value: label('programType', programType) },
            { label: 'Hình thức', value: label('delivery', deliveryMode) },
            {
              label: 'Tổng thời lượng',
              value: `${data.totals.total_periods} tiết`,
              hint: `${data.totals.total_hours} giờ (${data.totals.mandatory_count} bắt buộc · ${data.totals.elective_count} tự chọn)`,
            },
            {
              label: 'Học phí áp dụng',
              value: fmtMoney(effectiveTuition),
              hint: `Môn ${fmtMoney(data.totals.subjects_tuition)} + Dịch vụ ${fmtMoney(data.totals.services_tuition)}`,
            },
          ]}
          primaryAction={
            canManage ? (
              <Btn id={overviewSubmitBtnId} type="submit" variant="primary" loading={busy}>
                Lưu cấu hình Khung CT
              </Btn>
            ) : undefined
          }
          secondaryAction={
            canOperateLifecycle && effLifecycle === 'DRAFT' ? (
              <Btn variant="secondary" loading={busy} onClick={() => runLifecycle('SUBMIT_REVIEW')}>
                Gửi duyệt ban hành
              </Btn>
            ) : canApprove && effLifecycle === 'PENDING_APPROVAL' ? (
              <Btn variant="primary" loading={busy} onClick={() => runLifecycle('APPROVE_PUBLISH')}>
                <IconCheck size={15} /> Ban hành chính thức
              </Btn>
            ) : undefined
          }
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <SegmentedControl
              ariaLabel="Mục cấu hình tổng quan khung"
              value={overviewSubTab}
              onChange={setOverviewSubTab}
              options={[
                { value: 'general', label: 'Thông tin chung & Đầu vào' },
                { value: 'tuition', label: 'Dịch vụ & Học phí', count: fees.length },
                { value: 'graduation', label: 'Điều kiện tốt nghiệp' },
              ]}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

        {/* 1.2.1 Thông tin chung */}
        {overviewSubTab === 'general' && (
          <Card title="Thông tin chung & Đối tượng đầu vào">
            <div className="t-form-grid">
              <Field label="Loại khung chương trình">
                <UiSelect className="t-input" value={programType} onChange={(e) => setProgramType(e.target.value as 'INSTRUCTOR_LED' | 'SELF_PACED')} disabled={!canManage}>
                  <option value="INSTRUCTOR_LED">Có lớp & Có giảng viên hướng dẫn</option>
                  <option value="SELF_PACED">Tự học trực tuyến (Self-paced)</option>
                </UiSelect>
              </Field>
              <Field label="Hình thức tổ chức">
                <UiSelect className="t-input" value={deliveryMode} onChange={(e) => setDeliveryMode(e.target.value as DeliveryMode)} disabled={!canManage}>
                  <option value="OFFLINE">Trực tiếp tại cơ sở</option>
                  <option value="ONLINE">Trực tuyến 100%</option>
                  <option value="HYBRID">Kết hợp (Hybrid)</option>
                </UiSelect>
              </Field>
              <Field label="Số tháng đào tạo chuẩn">
                <input className="t-input tabular-nums" type="number" step="0.5" min={0.5} max={60} value={durationMonths} onChange={(e) => setDurationMonths(Number(e.target.value))} disabled={!canManage} />
              </Field>
              <Field label="Nhãn thời gian đào tạo chuẩn">
                <input className="t-input" value={durationText} onChange={(e) => setDurationText(e.target.value)} disabled={!canManage} placeholder="VD: 6 tháng (3 buổi/tuần)" />
              </Field>
              <Field label="Đối tượng đầu vào" wide>
                <input className="t-input" value={targetAudience} onChange={(e) => setTargetAudience(e.target.value)} disabled={!canManage} placeholder="VD: Sinh viên năm 1-4, người đi làm trái ngành..." />
              </Field>
              <Field label="Điều kiện đầu vào" wide>
                <textarea className="t-input" rows={2} value={entryReq} onChange={(e) => setEntryReq(e.target.value)} disabled={!canManage} placeholder="VD: Vượt qua bài kiểm tra tư duy logic đầu vào hoặc có máy tính cá nhân..." />
              </Field>
            </div>
          </Card>
        )}

        {/* 1.2.2 Danh sách môn học & Học phí + Dịch vụ kèm theo */}
        {overviewSubTab === 'tuition' && (
          <>
            <Card
              title="Học phí theo danh sách môn học"
              actions={
                <span className="t-small t-muted tabular-nums">
                  {subjects.length} môn ({data.totals.mandatory_count} bắt buộc) · Tổng cộng:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>{fmtMoney(data.totals.subjects_tuition)}</strong>
                </span>
              }
            >
              {subjects.length === 0 ? (
                <p className="t-sub">
                  Chưa có môn học nào trong khung chương trình. Hãy thêm môn học ở tab Cấu trúc &amp; Môn học để tự động tổng hợp học phí.
                </p>
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th className="t-num-col" style={{ width: 56 }}>STT</th>
                        <th className="t-code-col" style={{ width: 130 }}>Mã môn</th>
                        <th>Tên môn học</th>
                        <th style={{ width: 140 }}>Tính vào tổng</th>
                        <th className="t-num-col" style={{ width: 96 }}>Số tiết</th>
                        <th className="t-num-col" style={{ width: 96 }}>Số giờ (h)</th>
                        <th className="t-num-col" style={{ width: 180 }}>Học phí môn (VNĐ)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {subjects.map((s, idx) => {
                        const stageInfo = s.stage_id ? stages.find((st) => st.id === s.stage_id) : null;
                        return (
                          <tr key={s.id || s.course_id}>
                            <td className="t-num-col tabular-nums t-muted">{idx + 1}</td>
                            <td className="t-code-col">
                              <Link to={`/teaching/courses/${s.course_id}`} style={{ fontWeight: 600, color: 'var(--brand-primary)', textDecoration: 'none' }}>
                                {s.course_code}
                              </Link>
                            </td>
                            <td>
                              <div className="trn-cell-stack">
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{s.course_title}</div>
                                {(stageInfo || s.course_department_name) && (
                                  <div className="t-small t-muted">
                                    {[stageInfo ? `${stageInfo.code} · ${stageInfo.title}` : null, s.course_department_name].filter(Boolean).join(' · ')}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td>
                              <Tone tone={s.is_mandatory ? 'info' : 'neutral'}>
                                {s.is_mandatory ? 'Bắt buộc' : 'Tự chọn'}
                              </Tone>
                            </td>
                            <td className="t-num-col tabular-nums">{s.effective_periods}</td>
                            <td className="t-num-col tabular-nums">{fmtDecimal(s.effective_hours, 1)}</td>
                            <td className="t-num-col tabular-nums" style={{ fontWeight: s.is_mandatory ? 700 : 500 }}>
                              <div>{fmtMoneyNumber(s.reference_tuition_fee || 0)}</div>
                              {!s.is_mandatory && <div className="t-small t-muted">Không cộng tổng chuẩn</div>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: 'var(--bg-surface-subtle)' }}>
                        <td colSpan={6} style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                          Tổng học phí các môn bắt buộc ({data.totals.mandatory_count} môn)
                        </td>
                        <td className="t-num-col tabular-nums" style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: 15 }}>
                          {fmtMoneyNumber(data.totals.subjects_tuition)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Card>

            <Card
              title="Dịch vụ kèm theo & Học phí trọn gói"
            actions={
              canManage && (
                <Btn
                  small
                  onClick={() =>
                    setFees([
                      ...fees,
                      { code: `PHI-${fees.length + 1}`, title: 'Phí học liệu & tài khoản Lab', amount: 300000, is_mandatory: true },
                    ])
                  }
                 icon={<IconPlus size={14} />}>
                  Thêm khoản phí dịch vụ
                </Btn>
              )
            }
          >
            {fees.length === 0 ? (
              <p className="t-sub">Chưa có phí dịch vụ kèm theo (VD: Phí học liệu, phí đồng phục, lệ phí cấp chứng chỉ).</p>
            ) : (
              <div className="t-table-wrap" style={{ marginBottom: 16 }}>
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Mã phí</th>
                      <th>Khoản phí / Dịch vụ</th>
                      <th className="num">Mức phí (VNĐ)</th>
                      <th>Gộp học phí</th>
                      {canManage && <th className="t-actions-col">Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {fees.map((f, idx) => (
                      <tr key={idx}>
                        <td style={{ width: 120 }}>
                          <input
                            className="t-input tabular-nums"
                            aria-label={`Mã phí ${idx + 1}`}
                            value={f.code}
                            disabled={!canManage}
                            onChange={(e) => {
                              const next = [...fees];
                              next[idx] = { ...f, code: e.target.value.toUpperCase() };
                              setFees(next);
                            }}
                          />
                        </td>
                        <td>
                          <input
                            className="t-input"
                            aria-label={`Tên dịch vụ ${idx + 1}`}
                            value={f.title}
                            disabled={!canManage}
                            onChange={(e) => {
                              const next = [...fees];
                              next[idx] = { ...f, title: e.target.value };
                              setFees(next);
                            }}
                          />
                        </td>
                        <td className="num" style={{ width: 180 }}>
                          <input
                            className="t-input tabular-nums"
                            type="text"
                            inputMode="numeric"
                            style={{ textAlign: 'right' }}
                            aria-label={`Số tiền phí ${idx + 1}`}
                            value={formatVndInput(f.amount)}
                            placeholder="0"
                            disabled={!canManage}
                            onChange={(e) => {
                              const next = [...fees];
                              next[idx] = { ...f, amount: parseVndInput(e.target.value) };
                              setFees(next);
                            }}
                          />
                        </td>
                        <td>
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
                            <input
                              type="checkbox"
                              checked={f.is_mandatory}
                              disabled={!canManage}
                              onChange={(e) => {
                                const next = [...fees];
                                next[idx] = { ...f, is_mandatory: e.target.checked };
                                setFees(next);
                              }}
                            />
                            <span>{f.is_mandatory ? 'Bắt buộc' : 'Tùy chọn'}</span>
                          </label>
                        </td>
                        {canManage && (
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--danger"
                                onClick={() => setFees(fees.filter((_, i) => i !== idx))}
                                aria-label={`Xóa khoản phí ${f.title || idx + 1}`}
                                title="Xóa khoản phí"
                              >
                                <IconTrash size={15} />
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

            <div className="t-form-grid">
              <Field label="Chế độ tính học phí toàn khung">
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: canManage ? 'pointer' : 'default' }}>
                  <input type="checkbox" checked={isOverridden} onChange={(e) => setIsOverridden(e.target.checked)} disabled={!canManage} />
                  <span>Chỉnh sửa học phí trọn gói thủ công (thay cho tổng tự động {fmtMoney(data.totals.auto_tuition_fee)})</span>
                </label>
              </Field>
              {isOverridden && (
                <Field label="Học phí áp dụng sau điều chỉnh (VNĐ)">
                  <input
                    className="t-input tabular-nums"
                    type="text"
                    inputMode="numeric"
                    value={formatVndInput(manualTuition)}
                    placeholder="VD: 5.000.000"
                    onChange={(e) => setManualTuition(parseVndInput(e.target.value))}
                    disabled={!canManage}
                  />
                </Field>
              )}
            </div>
          </Card>
          </>
        )}

        {/* 1.2.5 Điều kiện tốt nghiệp & Mẫu chứng chỉ */}
        {overviewSubTab === 'graduation' && (
          <Card title="Điều kiện tốt nghiệp & Mẫu chứng nhận hoàn thành">
            <div className="t-form-grid">
              <Field label="Môn bắt buộc">
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
                  <input type="checkbox" checked={passAllMandatory} onChange={(e) => setPassAllMandatory(e.target.checked)} disabled={!canManage} />
                  <span>Phải đạt 100% các môn học bắt buộc trong khung</span>
                </label>
              </Field>
              <Field label="Số môn tự chọn tối thiểu cần đạt">
                <input className="t-input tabular-nums" type="number" min={0} max={20} value={minElectives} onChange={(e) => setMinElectives(Number(e.target.value))} disabled={!canManage} />
              </Field>
              <Field label="Điểm trung bình tích lũy tối thiểu (thang 10)">
                <input className="t-input tabular-nums" type="number" step="0.1" min={0} max={10} value={minAvgScore} onChange={(e) => setMinAvgScore(Number(e.target.value))} disabled={!canManage} />
              </Field>
              <Field label="Chuyên cần tối thiểu toàn khóa (%)">
                <input className="t-input tabular-nums" type="number" min={0} max={100} value={minAttendancePct} onChange={(e) => setMinAttendancePct(Number(e.target.value))} disabled={!canManage} />
              </Field>
              {(() => {
                const reqOutcomesCount = (currOutcomesReq.data?.program_outcomes || []).filter(
                  (o) => o.status === 'ACTIVE' && o.is_required === true
                ).length;
                const noOutcomesConfigured = currOutcomesReq.data !== null && reqOutcomesCount === 0;
                return (
                  <Field label="Điều kiện chuẩn đầu ra chương trình" wide>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 14,
                        cursor: !canManage || noOutcomesConfigured ? 'not-allowed' : 'pointer',
                        opacity: noOutcomesConfigured ? 0.65 : 1,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={requireMandatoryOutcomes}
                        disabled={!canManage || (noOutcomesConfigured && !requireMandatoryOutcomes)}
                        onChange={(e) => setRequireMandatoryOutcomes(e.target.checked)}
                      />
                      <span>Yêu cầu đạt tất cả chuẩn đầu ra bắt buộc để xét hoàn thành khóa học</span>
                    </label>
                    {noOutcomesConfigured && (
                      <div className="t-sub" style={{ margin: '4px 0 0' }}>
                        Khung chương trình chưa khai báo chuẩn đầu ra bắt buộc nên chưa thể bật điều kiện này.
                      </div>
                    )}
                  </Field>
                );
              })()}
              <Field label="Mẫu chứng nhận / chứng chỉ hoàn thành (Biểu mẫu)" wide>
                <UiSelect className="t-input" value={certCode} onChange={(e) => setCertCode(e.target.value)} disabled={!canManage}>
                  {data.certificate_templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.code}>{tpl.code} - {tpl.title} ({tpl.issuer_name})</option>
                  ))}
                </UiSelect>
              </Field>
              <Field label="Điều kiện bổ sung (mỗi dòng 1 điều kiện — VD: Đạt dự án cuối khóa)" wide>
                <textarea className="t-input" rows={3} value={extraReqsText} onChange={(e) => setExtraReqsText(e.target.value)} disabled={!canManage} placeholder="VD: Bảo vệ thành công đồ án tốt nghiệp Fullstack >= 7.0" />
              </Field>
            </div>
          </Card>
        )}

          </div>
        </SummaryRailLayout>
      </form>
    );
  }

  if (section === 'structure') {
    const courseById = new Map(subjects.map((sub) => [sub.course_id, sub]));
    const stageIdSet = new Set(stages.map((st) => st.id).filter(Boolean) as string[]);

    const handleAddStageSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newStageDraft.title.trim()) return;
      const stageCode = (newStageDraft.code.trim() || `GD${stages.length + 1}`).toUpperCase();
      await persistStagesList(
        [...stages, { code: stageCode, title: newStageDraft.title.trim(), stage_type: newStageDraft.stage_type }],
        'Đã thêm nhóm / giai đoạn mới'
      );
    };

    const handleEditStageSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (editingStageIdx === null || !editingStageDraft || !editingStageDraft.title.trim()) return;
      const next = [...stages];
      next[editingStageIdx] = {
        ...editingStageDraft,
        code: (editingStageDraft.code.trim() || `GD${editingStageIdx + 1}`).toUpperCase(),
        title: editingStageDraft.title.trim(),
      };
      await persistStagesList(next, 'Đã cập nhật nhóm / giai đoạn');
    };

    const handleDeleteStage = async (idx: number) => {
      const next = stages.filter((_, i) => i !== idx);
      await persistStagesList(next, 'Đã xóa nhóm / giai đoạn');
    };

    const renderSubjectTimelineCard = (sub: CurriculumStructureSubject, globalIdx: number, showConnectorBelow: boolean) => {
      const prereqList = (sub.prerequisite_course_ids || [])
        .map((pid) => courseById.get(pid))
        .filter(Boolean) as CurriculumStructureSubject[];
      const otherCount = subjects.length - 1;
      const sessionPlanCount = data.session_plans_by_course?.[sub.course_id]?.length || 0;

      return (
        <div key={sub.id} className="trn-timeline-item-wrap">
          <div className="trn-timeline-card">
            <div className="trn-timeline-card__left">
              <span className="trn-timeline-card__order" title={`Thứ tự học #${globalIdx + 1}`}>
                #{globalIdx + 1}
              </span>
              <ContentTypeSymbol kind="course" size="md" />
              <div className="trn-timeline-card__main">
                <div className="trn-timeline-card__title-row">
                  <CodeChip>{sub.course_code}</CodeChip>
                  <Link className="trn-timeline-card__title" to={`/teaching/courses/${sub.course_id}`}>
                    {sub.course_title}
                  </Link>
                  <Tone tone={sub.is_mandatory ? 'info' : 'neutral'}>
                    {sub.is_mandatory ? 'Bắt buộc' : 'Tự chọn'}
                  </Tone>
                </div>

                <div className="trn-timeline-card__meta">
                  <span>{sub.effective_periods || sub.planned_periods} tiết ({sub.effective_hours} giờ)</span>
                  <span>·</span>
                  <span>{sub.instructor_name || 'Chưa phân công GV'}</span>
                  {sub.course_department_name && (
                    <>
                      <span>·</span>
                      <span>{sub.course_department_name}</span>
                    </>
                  )}
                  <span>·</span>
                  <span>{sessionPlanCount > 0 ? `${sessionPlanCount} buổi đã chia` : 'Chia buổi mặc định'}</span>
                </div>

                {(prereqList.length > 0 || sub.note) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                    {prereqList.length > 0 && (
                      <>
                        <span className="t-muted t-small">Tiên quyết:</span>
                        {prereqList.map((p) => (
                          <CodeChip key={p.course_id}>{p.course_code}</CodeChip>
                        ))}
                      </>
                    )}
                    {sub.note && <span className="t-muted t-small">· Ghi chú: {sub.note}</span>}
                  </div>
                )}
              </div>
            </div>

            <div className="trn-timeline-card__actions">
              {canManage && reorderMode ? (
                <>
                  <Btn
                    small
                    variant="secondary"
                    disabled={globalIdx === 0}
                    aria-label={`Chuyển môn ${sub.course_code} lên`}
                    onClick={() => {
                      const next = [...subjects];
                      [next[globalIdx - 1], next[globalIdx]] = [next[globalIdx], next[globalIdx - 1]];
                      setSubjects(next);
                    }}
                  >
                    ↑ Lên
                  </Btn>
                  <Btn
                    small
                    variant="secondary"
                    disabled={globalIdx === subjects.length - 1}
                    aria-label={`Chuyển môn ${sub.course_code} xuống`}
                    onClick={() => {
                      const next = [...subjects];
                      [next[globalIdx], next[globalIdx + 1]] = [next[globalIdx + 1], next[globalIdx]];
                      setSubjects(next);
                    }}
                  >
                    ↓ Xuống
                  </Btn>
                </>
              ) : (
                <>
                  {onOpenSessionsForCourse && (
                    <Btn
                      small
                      variant="ghost"
                      title="Chia buổi học cho môn này"
                      onClick={() => onOpenSessionsForCourse(sub.course_id)}
                    >
                      <IconCalendar size={14} /> Chia buổi
                    </Btn>
                  )}
                  {canManage && (
                    <>
                      <Btn
                        small
                        variant="ghost"
                        disabled={otherCount <= 0}
                        title={otherCount <= 0 ? 'Cần ít nhất 2 môn để gắn tiên quyết' : 'Gán / sửa môn tiên quyết'}
                        onClick={() =>
                          setPrereqModal({
                            subjectId: sub.id,
                            courseId: sub.course_id,
                            courseCode: sub.course_code,
                            courseTitle: sub.course_title,
                            selectedIds: sub.prerequisite_course_ids || [],
                          })
                        }
                      >
                        <IconLink size={14} /> Tiên quyết
                      </Btn>
                      {onEditSubjectItem && (
                        <button
                          type="button"
                          className="t-icon-action"
                          aria-label={`Sửa môn ${sub.course_title}`}
                          title="Sửa thông tin môn trong khung"
                          onClick={() => onEditSubjectItem(sub.id)}
                        >
                          <IconEdit size={15} />
                        </button>
                      )}
                      {onRemoveSubjectItem && (
                        <button
                          type="button"
                          className="t-icon-action t-icon-action--danger"
                          aria-label={`Gỡ môn ${sub.course_title}`}
                          title="Gỡ môn khỏi khung"
                          onClick={() => onRemoveSubjectItem(sub.id, sub.course_title)}
                        >
                          <IconTrash size={15} />
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
          {showConnectorBelow && <div className="trn-timeline-connector" aria-hidden="true" />}
        </div>
      );
    };

    const ungroupedSubjects = subjects.filter((s) => !s.stage_id || !stageIdSet.has(s.stage_id));

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {data.prerequisite_warnings.length > 0 && (
          <div className="m-semantic-notice" data-tone="warning" role="alert">
            <div>
              <strong>Cảnh báo thứ tự môn tiên quyết trong Khung ({data.prerequisite_warnings.length}):</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                {data.prerequisite_warnings.map((w, i) => (
                  <li key={i}>{w.message}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* Action Toolbar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            padding: '12px 16px',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15 }}>Trục lộ trình học tập</strong>
            <span className="t-muted t-small tabular-nums">
              {stages.length} giai đoạn · {subjects.length} môn học · {data.totals.total_periods} tiết
            </span>
          </div>

          {canManage && (
            <div className="t-actions">
              {reorderMode ? (
                <>
                  <Btn
                    small
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setSubjects(data.subjects || []);
                      setReorderMode(false);
                    }}
                  >
                    Hủy
                  </Btn>
                  <Btn
                    small
                    variant="primary"
                    loading={busy}
                    onClick={() => persistStructureSubjects(subjects, 'Đã lưu thứ tự môn học trong khung')}
                  >
                    Lưu thứ tự
                  </Btn>
                </>
              ) : (
                <>
                  {subjects.length > 1 && (
                    <Btn small variant="secondary" onClick={() => setReorderMode(true)}>
                      <IconSortOrder size={15} /> Sắp xếp thứ tự
                    </Btn>
                  )}
                  <Btn
                    small
                    variant="secondary"
                    icon={<IconPlus size={14} />}
                    onClick={() => {
                      setEditingStageIdx(null);
                      setEditingStageDraft(null);
                      setNewStageDraft({
                        code: `GD${stages.length + 1}`,
                        title: '',
                        stage_type: 'PHASE',
                      });
                      setAddingStage(true);
                    }}
                  >
                    Thêm giai đoạn
                  </Btn>
                  {onOpenAddSubject && (
                    <Btn small variant="primary" icon={<IconPlus size={14} />} onClick={() => onOpenAddSubject(stages[0]?.id)}>
                      Chọn môn từ kho
                    </Btn>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {reorderMode && (
          <div className="t-notice">
            Đang ở chế độ <strong>Sắp xếp thứ tự</strong>: dùng nút <strong>↑ Lên / ↓ Xuống</strong> trên từng thẻ môn học, sau đó bấm <strong>Lưu thứ tự</strong>.
          </div>
        )}

        {canManage && addingStage && (
          <form
            onSubmit={handleAddStageSubmit}
            style={{
              padding: 18,
              borderRadius: 'var(--radius-lg)',
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--brand-primary)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <strong style={{ fontSize: 14.5 }}>Thêm nhóm / giai đoạn mới</strong>
            <div className="t-form-grid">
              <Field label="Mã giai đoạn" required>
                <input
                  className="t-input tabular-nums"
                  value={newStageDraft.code}
                  maxLength={24}
                  onChange={(e) => setNewStageDraft((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                  placeholder="VD: GD1, HK1..."
                  required
                />
              </Field>
              <Field label="Loại nhóm / giai đoạn" asDiv>
                <SearchableSelect
                  value={newStageDraft.stage_type}
                  onChange={(val) => setNewStageDraft((p) => ({ ...p, stage_type: val as 'SEMESTER' | 'PHASE' | 'CUSTOM' }))}
                  options={STAGE_TYPE_OPTIONS}
                  searchable={false}
                  ariaLabel="Loại giai đoạn mới"
                />
              </Field>
              <Field label="Tên nhóm / giai đoạn" required wide>
                <input
                  className="t-input"
                  value={newStageDraft.title}
                  maxLength={120}
                  autoFocus
                  onChange={(e) => setNewStageDraft((p) => ({ ...p, title: e.target.value }))}
                  placeholder="VD: Giai đoạn 1 — Kiến thức nền tảng"
                  required
                />
              </Field>
            </div>
            <div className="t-actions">
              <Btn type="submit" small variant="primary" loading={busy} disabled={!newStageDraft.title.trim()}>
                Lưu giai đoạn
              </Btn>
              <Btn type="button" small variant="ghost" disabled={busy} onClick={() => setAddingStage(false)}>
                Hủy
              </Btn>
            </div>
          </form>
        )}

        {stages.length === 0 && subjects.length === 0 ? (
          <Card>
            <EmptyState
              title="Lộ trình chưa có giai đoạn hoặc môn học"
              text="Hãy tạo giai đoạn học tập và chọn các môn học từ kho để hình thành lộ trình đào tạo."
              action={
                canManage && onOpenAddSubject ? (
                  <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => onOpenAddSubject()}>
                    Chọn môn từ kho
                  </Btn>
                ) : undefined
              }
            />
          </Card>
        ) : (
          <div className="trn-timeline">
            {stages.map((st, idx) => {
              const summary = data.stages.find((x) => x.id === st.id);
              const stageSubjects = subjects.filter((s) => s.stage_id === st.id);
              const isEditingThis = editingStageIdx === idx && editingStageDraft !== null;

              return (
                <section key={st.id || idx} className="trn-stage-group" aria-label={st.title}>
                  {isEditingThis && editingStageDraft ? (
                    <form onSubmit={handleEditStageSubmit} className="trn-stage-group__head" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                      <div className="t-form-grid">
                        <Field label="Mã giai đoạn">
                          <input
                            className="t-input tabular-nums"
                            value={editingStageDraft.code}
                            maxLength={24}
                            onChange={(e) => setEditingStageDraft({ ...editingStageDraft, code: e.target.value.toUpperCase() })}
                            required
                          />
                        </Field>
                        <Field label="Loại" asDiv>
                          <SearchableSelect
                            value={editingStageDraft.stage_type}
                            onChange={(val) => setEditingStageDraft({ ...editingStageDraft, stage_type: val as 'SEMESTER' | 'PHASE' | 'CUSTOM' })}
                            options={STAGE_TYPE_OPTIONS}
                            searchable={false}
                            ariaLabel="Loại giai đoạn"
                          />
                        </Field>
                        <Field label="Tên giai đoạn" wide>
                          <input
                            className="t-input"
                            value={editingStageDraft.title}
                            maxLength={120}
                            autoFocus
                            onChange={(e) => setEditingStageDraft({ ...editingStageDraft, title: e.target.value })}
                            required
                          />
                        </Field>
                      </div>
                      <div className="t-actions">
                        <Btn type="submit" small variant="primary" loading={busy} disabled={!editingStageDraft.title.trim()}>
                          Lưu
                        </Btn>
                        <Btn
                          type="button"
                          small
                          variant="ghost"
                          disabled={busy}
                          onClick={() => {
                            setEditingStageIdx(null);
                            setEditingStageDraft(null);
                          }}
                        >
                          Hủy
                        </Btn>
                      </div>
                    </form>
                  ) : (
                    <div className="trn-stage-group__head">
                      <div className="trn-stage-group__title-wrap">
                        <CodeChip>{st.code}</CodeChip>
                        <h3 className="trn-stage-group__title">{st.title}</h3>
                        <Tone tone="neutral">{STAGE_TYPE_LABELS[st.stage_type] || st.stage_type}</Tone>
                        <span className="t-muted t-small tabular-nums">
                          {summary
                            ? `${summary.subjects_count} môn · ${summary.total_periods} tiết (${summary.total_hours} giờ)`
                            : `${stageSubjects.length} môn`}
                        </span>
                      </div>

                      {canManage && !reorderMode && (
                        <div className="t-actions">
                          {onOpenAddSubject && st.id && (
                            <Btn small variant="secondary" icon={<IconPlus size={14} />} onClick={() => onOpenAddSubject(st.id)}>
                              Thêm môn
                            </Btn>
                          )}
                          <button
                            type="button"
                            className="t-icon-action"
                            aria-label={`Sửa giai đoạn ${st.title}`}
                            title="Sửa giai đoạn"
                            onClick={() => {
                              setAddingStage(false);
                              setEditingStageIdx(idx);
                              setEditingStageDraft({ ...st });
                            }}
                          >
                            <IconEdit size={15} />
                          </button>
                          <button
                            type="button"
                            className="t-icon-action t-icon-action--danger"
                            aria-label={`Xóa giai đoạn ${st.title}`}
                            title="Xóa giai đoạn"
                            disabled={busy}
                            onClick={() => handleDeleteStage(idx)}
                          >
                            <IconTrash size={15} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="trn-stage-group__body">
                    {stageSubjects.length === 0 ? (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, padding: '6px 0' }}>
                        <span className="t-muted t-small">Chưa có môn học nào trong giai đoạn này.</span>
                        {canManage && onOpenAddSubject && st.id && (
                          <Btn small variant="ghost" icon={<IconPlus size={14} />} onClick={() => onOpenAddSubject(st.id)}>
                            Thêm môn vào giai đoạn này
                          </Btn>
                        )}
                      </div>
                    ) : (
                      stageSubjects.map((sub, sIdx) => {
                        const globalIdx = subjects.findIndex((x) => x.id === sub.id);
                        return renderSubjectTimelineCard(sub, globalIdx >= 0 ? globalIdx : sIdx, sIdx < stageSubjects.length - 1);
                      })
                    )}
                  </div>
                </section>
              );
            })}

            {ungroupedSubjects.length > 0 && (
              <section className="trn-stage-group" aria-label="Môn học chưa phân giai đoạn">
                <div className="trn-stage-group__head">
                  <div className="trn-stage-group__title-wrap">
                    <h3 className="trn-stage-group__title">Môn học chưa phân giai đoạn</h3>
                    <span className="t-muted t-small tabular-nums">{ungroupedSubjects.length} môn</span>
                  </div>
                  {canManage && !reorderMode && onOpenAddSubject && (
                    <Btn small variant="secondary" icon={<IconPlus size={14} />} onClick={() => onOpenAddSubject('')}>
                      Thêm môn
                    </Btn>
                  )}
                </div>
                <div className="trn-stage-group__body">
                  {ungroupedSubjects.map((sub, sIdx) => {
                    const globalIdx = subjects.findIndex((x) => x.id === sub.id);
                    return renderSubjectTimelineCard(sub, globalIdx >= 0 ? globalIdx : sIdx, sIdx < ungroupedSubjects.length - 1);
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {prereqModal && (
          <Modal
            title={`Chọn môn tiên quyết — ${prereqModal.courseCode}`}
            onClose={() => setPrereqModal(null)}
            width={560}
            footer={
              <>
                <Btn variant="ghost" disabled={busy} onClick={() => setPrereqModal(null)}>
                  Hủy
                </Btn>
                <Btn
                  variant="primary"
                  loading={busy}
                  onClick={() => {
                    const next = subjects.map((s) =>
                      s.id === prereqModal.subjectId ? { ...s, prerequisite_course_ids: prereqModal.selectedIds } : s
                    );
                    setSubjects(next);
                    persistStructureSubjects(next, 'Đã cập nhật môn tiên quyết trong khung');
                  }}
                >
                  Lưu môn tiên quyết
                </Btn>
              </>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="t-sub" style={{ margin: 0 }}>
                Chọn các môn học trong khung bắt buộc phải hoàn thành trước khi học <strong>{prereqModal.courseCode} — {prereqModal.courseTitle}</strong>.
              </p>
              <Field label="Môn tiên quyết trong khung" asDiv>
                <MultiSearchSelect
                  values={prereqModal.selectedIds}
                  onChange={(vals) => setPrereqModal((prev) => (prev ? { ...prev, selectedIds: vals } : null))}
                  options={subjects
                    .filter((other) => other.course_id !== prereqModal.courseId)
                    .map((other) => ({
                      value: other.course_id,
                      code: other.course_code,
                      label: other.course_title,
                    }))}
                  placeholder="Chọn các môn tiên quyết..."
                  searchPlaceholder="Tìm môn tiên quyết theo mã hoặc tên..."
                  emptyText="Không có môn học khác phù hợp trong khung"
                  ariaLabel="Chọn môn tiên quyết trong khung"
                />
              </Field>
            </div>
          </Modal>
        )}
      </div>
    );
  }

  if (section === 'sessions') {
    const selectedSubject = subjects.find((s) => s.course_id === selectedCourseId) || null;
    const theoryPeriods = Number(selectedSubject?.theory_periods ?? 0);
    const practicePeriods = Number(selectedSubject?.practice_periods ?? 0);
    const selfStudyPeriods = Number(selectedSubject?.self_study_periods ?? 0);
    const minsPerPeriod = Math.max(15, Number(selectedSubject?.minutes_per_period || 45));
    const plannedTotal = Number(
      selectedSubject?.effective_periods ??
        selectedSubject?.planned_periods ??
        (theoryPeriods + practicePeriods)
    );
    const allocatedPeriods = Math.round(coursePlans.reduce((sum, sp) => sum + Number(sp.periods_count || 0), 0) * 10) / 10;
    const allocatedMinutes = coursePlans.reduce((sum, sp) => sum + Number(sp.duration_minutes || 0), 0);
    const diffPeriods = Math.round((allocatedPeriods - plannedTotal) * 10) / 10;

    const courseLessonCatalog: Array<{ id: string; code: string; title: string; chapter_title: string; duration_minutes: number }> = [];
    let chapterSeq = 0;
    for (const tp of selectedCourseTreeReq.data?.topics || []) {
      for (const ch of tp.chapters || []) {
        chapterSeq += 1;
        (ch.lessons || []).forEach((l, li) => {
          courseLessonCatalog.push({
            id: l.id,
            code: `Bài ${chapterSeq}.${li + 1}`,
            title: l.title,
            chapter_title: ch.title,
            duration_minutes: Number(l.duration_minutes || 0),
          });
        });
      }
    }

    const openCreateSessionModal = () => {
      const remaining = Math.max(0.5, Math.round((plannedTotal - allocatedPeriods) * 10) / 10);
      const defaultPeriods = plannedTotal > allocatedPeriods ? Math.min(remaining, 3) : 2;
      setSessionModal({
        mode: 'create',
        index: null,
        title: `Buổi ${coursePlans.length + 1}`,
        periods_count: defaultPeriods,
        lesson_ids: [],
        note: '',
      });
    };

    const openEditSessionModal = (sp: SessionPlanItem, idx: number) => {
      setSessionModal({
        mode: 'edit',
        index: idx,
        title: sp.title || '',
        periods_count: Number(sp.periods_count || 1),
        lesson_ids: Array.isArray(sp.lesson_ids) ? [...sp.lesson_ids] : [],
        note: sp.note || '',
      });
    };

    const submitSessionModal = (e: React.FormEvent) => {
      e.preventDefault();
      if (!sessionModal) return;
      const cleanTitle = sessionModal.title.trim();
      const periods = Number(sessionModal.periods_count);
      if (!cleanTitle) {
        toast({ tone: 'error', title: 'Vui lòng nhập nội dung buổi học' });
        return;
      }
      if (!Number.isFinite(periods) || periods < 0.5) {
        toast({ tone: 'error', title: 'Số tiết phải lớn hơn hoặc bằng 0.5' });
        return;
      }
      const durationMinutes = Math.round(periods * minsPerPeriod);
      const resolvedLessons = sessionModal.lesson_ids.map((lid) => {
        const fromCatalog = courseLessonCatalog.find((l) => l.id === lid);
        if (fromCatalog) {
          return {
            id: fromCatalog.id,
            title: fromCatalog.title,
            duration_minutes: fromCatalog.duration_minutes,
            chapter_title: fromCatalog.chapter_title,
          };
        }
        const existing = sessionModal.index !== null ? coursePlans[sessionModal.index]?.lessons?.find((l) => l.id === lid) : null;
        return existing || { id: lid, title: lid, duration_minutes: 0, chapter_title: '' };
      });

      if (sessionModal.mode === 'create') {
        const newItem: SessionPlanItem = {
          id: `sp_manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          session_order: coursePlans.length + 1,
          title: cleanTitle,
          periods_count: periods,
          duration_minutes: durationMinutes,
          delivery_mode: deliveryMode,
          required_room_type: selectedSubject?.required_room_type || 'THEORY_ROOM',
          lesson_ids: [...sessionModal.lesson_ids],
          lessons: resolvedLessons,
          note: sessionModal.note.trim(),
        };
        setCoursePlans([...coursePlans, newItem]);
        toast({ tone: 'info', title: 'Đã thêm buổi học thủ công', detail: 'Nhấn "Lưu chia buổi" để lưu thay đổi vào khung chương trình.' });
      } else if (sessionModal.index !== null && coursePlans[sessionModal.index]) {
        const next = [...coursePlans];
        next[sessionModal.index] = {
          ...next[sessionModal.index],
          title: cleanTitle,
          periods_count: periods,
          duration_minutes: durationMinutes,
          lesson_ids: [...sessionModal.lesson_ids],
          lessons: resolvedLessons,
          note: sessionModal.note.trim(),
        };
        setCoursePlans(next);
        toast({ tone: 'info', title: `Đã cập nhật Buổi ${sessionModal.index + 1}`, detail: 'Nhấn "Lưu chia buổi" để lưu thay đổi vào khung chương trình.' });
      }
      setSessionModal(null);
    };

    return (
      <>
      <Card
        title="Chia buổi học theo từng môn trong Khung (Mặc định 1 buổi = 1 bài học)"
        actions={
          canManage && selectedCourseId && (
            <div className="t-actions">
              <Btn small onClick={openCreateSessionModal}><IconPlus size={14} /> Tạo buổi thủ công</Btn>
              <Btn small loading={busy} onClick={autoSplitCourseInCurriculum}><IconBolt size={14} /> Chia sẵn 1 buổi = 1 bài</Btn>
              <Btn small variant="primary" loading={busy} onClick={saveCoursePlansInCurriculum}>Lưu chia buổi</Btn>
            </div>
          )
        }
      >
        {subjects.length === 0 ? (
          <EmptyState title="Khung chương trình chưa có môn học nào để chia buổi" />
        ) : (
          <>
            <div className="t-toolbar" style={{ marginBottom: 16 }}>
              <Field label="Chọn môn học trong khung">
                <UiSelect className="t-input" value={selectedCourseId} onChange={(e) => setSelectedCourseId(e.target.value)}>
                  {subjects.map((s) => (
                    <option key={s.course_id} value={s.course_id}>{s.course_code} - {s.course_title}</option>
                  ))}
                </UiSelect>
              </Field>
            </div>

            {selectedSubject && (
              <div className="t-stats" style={{ marginBottom: 16 }}>
                <div className="t-stat">
                  <span className="t-stat__label">Lý thuyết dự kiến</span>
                  <strong className="t-stat__value tabular-nums">{theoryPeriods} tiết</strong>
                  <span className="t-stat__hint tabular-nums">{Math.round(((theoryPeriods * minsPerPeriod) / 60) * 10) / 10} giờ ({minsPerPeriod} phút/tiết)</span>
                </div>
                <div className="t-stat">
                  <span className="t-stat__label">Thực hành dự kiến</span>
                  <strong className="t-stat__value tabular-nums">{practicePeriods} tiết</strong>
                  <span className="t-stat__hint tabular-nums">{Math.round(((practicePeriods * minsPerPeriod) / 60) * 10) / 10} giờ</span>
                </div>
                <div className="t-stat">
                  <span className="t-stat__label">Tổng tiết dự kiến của môn</span>
                  <strong className="t-stat__value tabular-nums">{plannedTotal} tiết</strong>
                  <span className="t-stat__hint tabular-nums">
                    LT {theoryPeriods} + TH {practicePeriods}
                    {selfStudyPeriods > 0 ? ` · Tự học ${selfStudyPeriods}` : ''}
                  </span>
                </div>
                <div className="t-stat">
                  <span className="t-stat__label">Thực tế đã chia / Dự kiến</span>
                  <strong className="t-stat__value tabular-nums">{allocatedPeriods} / {plannedTotal} tiết</strong>
                  <span className="t-stat__hint" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="tabular-nums">{coursePlans.length} buổi · {allocatedMinutes} phút</span>
                    {coursePlans.length > 0 && (
                      <Tone tone={diffPeriods === 0 ? 'success' : 'warning'}>
                        {diffPeriods === 0
                          ? 'Khớp dự kiến'
                          : diffPeriods < 0
                            ? `Thiếu ${Math.abs(diffPeriods)} tiết`
                            : `Vượt ${diffPeriods} tiết`}
                      </Tone>
                    )}
                  </span>
                </div>
              </div>
            )}

            {coursePlans.length === 0 ? (
              <EmptyState
                title="Môn học này chưa có cấu hình chia buổi riêng trong khung"
                text="Nhấn 'Tạo buổi thủ công' để tự chia buổi học hoặc 'Chia sẵn 1 buổi = 1 bài' để sinh tự động từ đề cương môn học."
              />
            ) : (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th style={{ width: 96 }}>Buổi</th>
                      <th>Nội dung buổi học</th>
                      <th className="num" style={{ width: 110 }}>Số tiết</th>
                      <th className="num" style={{ width: 140 }}>Thời lượng (phút)</th>
                      <th>Bài học liên kết</th>
                      {canManage && <th className="t-actions-col">Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {coursePlans.map((sp, idx) => (
                      <tr key={sp.id || idx}>
                        <td className="tabular-nums" style={{ fontWeight: 600 }}>Buổi {idx + 1}</td>
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{sp.title}</div>
                          {sp.note && <div className="t-small t-muted">{sp.note}</div>}
                        </td>
                        <td className="num tabular-nums">{sp.periods_count}</td>
                        <td className="num tabular-nums">{sp.duration_minutes}</td>
                        <td>
                          {(sp.lessons || []).length > 0 ? (
                            sp.lessons.map((l) => l.title).join(' + ')
                          ) : (sp.lesson_ids || []).length > 0 ? (
                            `${sp.lesson_ids.length} bài học`
                          ) : (
                            <span className="t-muted">—</span>
                          )}
                        </td>
                        {canManage && (
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
                              <button
                                type="button"
                                className="t-icon-action"
                                onClick={() => openEditSessionModal(sp, idx)}
                                aria-label={`Sửa buổi ${idx + 1}: ${sp.title}`}
                                title="Chỉnh sửa buổi học"
                              >
                                <IconEdit size={15} />
                              </button>
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--danger"
                                onClick={() => setCoursePlans(coursePlans.filter((_, i) => i !== idx))}
                                aria-label={`Xóa buổi ${idx + 1}: ${sp.title}`}
                                title="Xóa buổi học"
                              >
                                <IconTrash size={15} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2}>
                        <strong>Tổng cộng ({coursePlans.length} buổi)</strong>
                      </td>
                      <td className="num tabular-nums">
                        <strong>{allocatedPeriods} / {plannedTotal} tiết</strong>
                      </td>
                      <td className="num tabular-nums">
                        <strong>{allocatedMinutes} phút</strong>
                      </td>
                      <td colSpan={canManage ? 2 : 1}>
                        <Tone tone={diffPeriods === 0 ? 'success' : 'warning'}>
                          {diffPeriods === 0
                            ? 'Khớp tổng số tiết dự kiến'
                            : diffPeriods < 0
                              ? `Còn thiếu ${Math.abs(diffPeriods)} tiết so với dự kiến`
                              : `Vượt ${diffPeriods} tiết so với dự kiến`}
                        </Tone>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </>
        )}
      </Card>

      {sessionModal && (
        <Modal
          title={sessionModal.mode === 'create' ? 'Tạo buổi học thủ công' : `Chỉnh sửa Buổi ${(sessionModal.index ?? 0) + 1}`}
          onClose={() => setSessionModal(null)}
          width={560}
        >
          <form onSubmit={submitSessionModal} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Field label="Nội dung buổi học" required>
              <input
                className="t-input"
                value={sessionModal.title}
                onChange={(e) => setSessionModal((prev) => (prev ? { ...prev, title: e.target.value } : null))}
                placeholder="VD: Buổi 1 — Tổng quan HTML5 & thực hành tạo trang"
                maxLength={200}
                autoFocus
                required
              />
            </Field>
            <div className="t-form-grid">
              <Field label="Số tiết" required>
                <input
                  className="t-input tabular-nums"
                  type="number"
                  step="0.5"
                  min={0.5}
                  max={20}
                  value={sessionModal.periods_count}
                  onChange={(e) =>
                    setSessionModal((prev) =>
                      prev ? { ...prev, periods_count: Number(e.target.value) } : null
                    )
                  }
                  required
                />
              </Field>
              <Field label="Thời lượng quy đổi">
                <div
                  className="t-input tabular-nums"
                  style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-surface-subtle)', color: 'var(--text-secondary)' }}
                >
                  {Math.round((Number(sessionModal.periods_count) || 0) * minsPerPeriod)} phút ({minsPerPeriod} phút/tiết)
                </div>
              </Field>
            </div>
            <Field label="Bài học liên kết (tùy chọn)">
              <MultiSearchSelect
                values={sessionModal.lesson_ids}
                onChange={(vals) => setSessionModal((prev) => (prev ? { ...prev, lesson_ids: vals } : null))}
                options={courseLessonCatalog.map((l) => ({
                  value: l.id,
                  code: l.code,
                  label: l.title,
                  sublabel: l.chapter_title,
                }))}
                placeholder={courseLessonCatalog.length > 0 ? 'Chọn một hoặc nhiều bài học gắn vào buổi...' : 'Môn học chưa có bài học trong đề cương'}
              />
            </Field>
            <Field label="Ghi chú buổi học (tùy chọn)">
              <textarea
                className="t-input"
                rows={2}
                value={sessionModal.note}
                onChange={(e) => setSessionModal((prev) => (prev ? { ...prev, note: e.target.value } : null))}
                placeholder="VD: Thực hành tại phòng máy, chuẩn bị sẵn môi trường VS Code..."
                maxLength={500}
              />
            </Field>
            <div className="t-modal-foot">
              <Btn type="button" variant="ghost" onClick={() => setSessionModal(null)}>
                Hủy
              </Btn>
              <Btn type="submit" variant="primary">
                {sessionModal.mode === 'create' ? 'Thêm buổi học' : 'Lưu thay đổi'}
              </Btn>
            </div>
          </form>
        </Modal>
      )}
      </>
    );
  }

  // section === 'lifecycle'
  const lc = data.curriculum.lifecycle_status;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <Card
        title="Phiên bản & Ban hành Khung chương trình (Chỉ Khung Đã ban hành mới mở được lớp)"
        actions={<Badge kind="curriculumLifecycleStatus" value={lc} />}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <strong className="tabular-nums">Phiên bản hiện tại: {data.curriculum.version}</strong>
            <p className="t-sub" style={{ margin: '4px 0 0' }}>
              Khi sửa Khung đã ban hành, hệ thống tạo phiên bản mới: các khóa đang học giữ nguyên bản cũ, khóa mở mới áp dụng bản mới.
            </p>
          </div>
          {canOperateLifecycle && (
            <div className="t-actions">
              {lc === 'DRAFT' && (
                <Btn variant="primary" loading={busy} onClick={() => runLifecycle('SUBMIT_REVIEW')}>
                  Gửi duyệt ban hành
                </Btn>
              )}
              {canApprove && lc === 'PENDING_APPROVAL' && (
                <Btn variant="primary" loading={busy} onClick={() => runLifecycle('APPROVE_PUBLISH')}>
                  <IconCheck size={15} /> Ban hành chính thức ({data.curriculum.version})
                </Btn>
              )}
              {canApprove && lc === 'PENDING_APPROVAL' && (
                <Btn loading={busy} onClick={() => runLifecycle('RETURN_DRAFT')}>
                  Trả về biên soạn
                </Btn>
              )}
              {lc === 'PUBLISHED' && (
                <>
                  <Btn variant="secondary" loading={busy} onClick={() => runLifecycle('START_NEW_VERSION')} icon={<IconPlus size={16} />}>
                    Mở phiên bản nháp mới
                  </Btn>
                  {canApprove && (
                    <Btn variant="danger" loading={busy} onClick={() => runLifecycle('DEPRECATE')}>
                      Ngừng áp dụng
                    </Btn>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </Card>

      <Card title="So sánh hai phiên bản Khung chương trình">
        <div className="t-toolbar" style={{ marginBottom: 16 }}>
          <Field label="Phiên bản trước">
            <UiSelect className="t-input" value={fromVerId} onChange={(e) => setFromVerId(e.target.value)}>
              <option value="">-- Bản ban hành gần nhất --</option>
              {data.versions.map((v) => (
                <option key={v.id} value={v.id}>{v.version_label} ({fmtDateTime(v.published_at)})</option>
              ))}
            </UiSelect>
          </Field>
          <Field label="Đối chiếu với">
            <UiSelect className="t-input" value={toVerId} onChange={(e) => setToVerId(e.target.value)}>
              <option value="CURRENT">Bản hiện tại ({data.curriculum.version})</option>
              {data.versions.map((v) => (
                <option key={v.id} value={v.id}>{v.version_label}</option>
              ))}
            </UiSelect>
          </Field>
        </div>

        {!cmpReq.data?.diff ? (
          <p className="t-sub">Cần ít nhất 1 phiên bản đã ban hành để đối chiếu thay đổi.</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)' }}>
              <strong>Môn học thêm / bớt / sửa</strong>
              <p className="t-sub tabular-nums" style={{ margin: '6px 0 0' }}>
                + Thêm: <strong>{cmpReq.data.diff.subjects_added.length}</strong> · − Bớt: <strong>{cmpReq.data.diff.subjects_removed.length}</strong> · ✎ Đổi tiết: <strong>{cmpReq.data.diff.subjects_changed.length}</strong>
              </p>
            </div>
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)' }}>
              <strong>Tổng thời lượng</strong>
              <p className="t-sub tabular-nums" style={{ margin: '6px 0 0' }}>
                {cmpReq.data.diff.periods_before} tiết → <strong>{cmpReq.data.diff.periods_after} tiết</strong>
              </p>
            </div>
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-subtle)', border: '1px solid var(--border-subtle)' }}>
              <strong>Học phí & Tốt nghiệp</strong>
              <p className="t-sub tabular-nums" style={{ margin: '6px 0 0' }}>
                {fmtMoney(cmpReq.data.diff.tuition_before)} → <strong>{fmtMoney(cmpReq.data.diff.tuition_after)}</strong>
                {cmpReq.data.diff.graduation_changed ? ' · Có đổi chuẩn tốt nghiệp' : ''}
              </p>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};

// ============================================================================
// 1.3.1 WIZARD KHỞI TẠO KHÓA HỌC 4 BƯỚC TỪ KHUNG CHƯƠNG TRÌNH ĐÃ BAN HÀNH
// ============================================================================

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
  const effectiveCurrVerId =
    publishedVersions.some((v) => v.id === curriculumVersionId)
      ? curriculumVersionId
      : (bpReq.data?.curriculum?.published_version_id || publishedVersions[0]?.id || '');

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
    effectiveCurrId &&
      !bpReq.loading &&
      !hasEmptySubjects &&
      code.trim().length >= 2 &&
      title.trim().length >= 2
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
              month_days: monthDaysText.split(',').map((n) => Number(n.trim())).filter((n) => n >= 1 && n <= 31),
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
    >
      {err && (
        <div className="m-semantic-notice" data-tone="warning" role="alert">
          {err}
        </div>
      )}

      {publishedCurricula.length === 0 && !curriculaReq.loading ? (
        <div className="trn-doc-card">
          <EmptyState
            title="Chưa có Khung chương trình Đã ban hành"
            text="Chỉ Khung chương trình ở trạng thái 'Đã ban hành' mới được mở khóa học. Vui lòng ban hành Khung chương trình trước."
          />
        </div>
      ) : (
        <>
          {step === 0 && (
            <div className="trn-doc-card">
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
                  <input
                    className="t-input tabular-nums"
                    type="number"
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
            </div>
          )}

          {step === 1 && (
            <div className="trn-doc-card">
              <div>
                <strong style={{ fontSize: 16 }}>Phân công Giảng viên &amp; Loại phòng cho từng Lớp môn</strong>
                <p className="t-sub" style={{ margin: '4px 0 0' }}>
                  Hệ thống tự động sinh {bpReq.data?.subjects.length || 0} lớp môn học kèm Snapshot học liệu, bài tập và đầu điểm từ {selectedCurr?.code || 'Khung chương trình'}.
                </p>
              </div>
              {bpReq.loading ? (
                <Loading rows={4} />
              ) : !bpReq.data || bpReq.data.subjects.length === 0 ? (
                <EmptyState title="Khung chương trình chưa có môn học" text="Khung chương trình này chưa khai báo môn học thành phần." />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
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
                            <td><strong>{s.course_title}</strong></td>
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
            </div>
          )}

          {step === 2 && (
            <div className="trn-doc-card">
              <div>
                <strong style={{ fontSize: 16 }}>Ghi danh Học viên vào Khóa học</strong>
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
                      <EmptyState title="Không tìm thấy học viên" text="Thử từ khóa khác hoặc nhập mã số/email ở khung bên cạnh." icon={<IconSearch size={18} />} />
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
                                <span className="t-muted t-small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
                              {u.code ? `${u.code} · ` : ''}{u.full_name}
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
            </div>
          )}

          {step === 3 && (
            <div className="trn-doc-card">
              <div>
                <strong style={{ fontSize: 16 }}>Cấu hình Lịch học &amp; Công bố Thời khóa biểu</strong>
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
                        <input className="t-input tabular-nums" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
                      </Field>
                      <Field label="Giờ kết thúc ca học">
                        <input className="t-input tabular-nums" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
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
                  <strong>Tóm tắt khởi tạo:</strong> {code.trim().toUpperCase()} — {title.trim()} ·{' '}
                  {bpReq.data?.subjects.length || 0} lớp môn · {selectedStudentIds.length} học viên chọn sẵn
                </div>
                <Tone tone="info">Khởi tạo 1 lần</Tone>
              </div>
            </div>
          )}
        </>
      )}
    </WizardSheetModal>
  );
};
