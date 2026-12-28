import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CurriculumServiceFeeItem,
  CurriculumStageItem,
  CurriculumStructureSubject,
  DeliveryMode,
  masterApi,
} from '../../../api';
import {
  Badge,
  Btn,
  Card,
  ErrorState,
  Field,
  Loading,
  MandatoryMark,
  NumberInput,
  Tabs,
  UiSelect,
  errMsg,
  fmtDecimal,
  fmtMoney,
  fmtMoneyNumber,
  label,
  useAsync,
  useToast,
} from '../../../ui';
import { IconCheck, IconPlus, IconTrash } from '../../../components/Icons';
import { formatVndInput, parseVndInput } from './shared';

export type CurriculumOverviewSubTab = 'general' | 'tuition' | 'graduation';

const OVERVIEW_SUB_TABS: Array<{ id: CurriculumOverviewSubTab; label: string }> = [
  { id: 'general', label: 'Thông tin chung' },
  { id: 'tuition', label: 'Dịch vụ & Học phí' },
  { id: 'graduation', label: 'Điều kiện tốt nghiệp' },
];

export const CurriculumOverviewTab: React.FC<{
  curriculumId: string;
  activeSubTab: CurriculumOverviewSubTab;
  onSubTabChange: (next: CurriculumOverviewSubTab) => void;
  onChanged: () => void;
}> = ({ curriculumId, activeSubTab, onSubTabChange, onChanged }) => {
  const toast = useToast();
  const req = useAsync(() => masterApi.getCurriculumBlueprint(curriculumId), [curriculumId]);

  const [programType, setProgramType] = useState<'INSTRUCTOR_LED' | 'SELF_PACED'>('INSTRUCTOR_LED');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('HYBRID');
  const [durationMonths, setDurationMonths] = useState(6);
  const [durationText, setDurationText] = useState('6 tháng');
  const [targetAudience, setTargetAudience] = useState('');
  const [entryReq, setEntryReq] = useState('');
  const [isOverridden, setIsOverridden] = useState(false);
  const [manualTuition, setManualTuition] = useState(0);

  const [passAllMandatory, setPassAllMandatory] = useState(true);
  const [minElectives, setMinElectives] = useState(0);
  const [minAvgScore, setMinAvgScore] = useState(5);
  const [minAttendancePct, setMinAttendancePct] = useState(80);
  const [requireMandatoryOutcomes, setRequireMandatoryOutcomes] = useState(false);
  const [extraReqsText, setExtraReqsText] = useState('');
  const [certCode, setCertCode] = useState('CERT-STD-2026');

  const [fees, setFees] = useState<CurriculumServiceFeeItem[]>([]);
  const [stages, setStages] = useState<Array<{ id?: string; code: string; title: string; stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM' }>>([]);
  const [subjects, setSubjects] = useState<CurriculumStructureSubject[]>([]);
  const [busy, setBusy] = useState(false);

  const currOutcomesReq = useAsync(
    () => (activeSubTab === 'graduation' ? masterApi.listCurriculumOutcomes(curriculumId) : Promise.resolve(null)),
    [curriculumId, activeSubTab]
  );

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
  }, [req.data]);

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
          extra_requirements: extraReqsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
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

  const runLifecycle = async (action: 'SUBMIT_REVIEW' | 'APPROVE_PUBLISH') => {
    setBusy(true);
    try {
      const r = await masterApi.transitionCurriculumLifecycle(curriculumId, { action });
      toast({
        tone: 'success',
        title: `Trạng thái Khung chương trình: ${label('curriculumLifecycleStatus', r.lifecycle_status)}`,
        detail: r.version_label || r.version,
      });
      req.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể chuyển trạng thái khung', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  if (req.loading && !req.data) return <Loading rows={5} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  const data = req.data;
  const effLifecycle = data.curriculum.lifecycle_status || 'DRAFT';
  const canOperateLifecycle = data.capabilities.can_manage;
  const canApprove = data.capabilities.can_approve ?? canOperateLifecycle;
  const canManage = canOperateLifecycle && effLifecycle === 'DRAFT';
  const effectiveTuition = isOverridden ? manualTuition : data.totals.auto_tuition_fee;

  return (
    <form onSubmit={saveOverviewAndGraduation}>
      <div className="curr-overview-layout">
        <Tabs
          orientation="vertical"
          active={activeSubTab}
          onChange={(v) => onSubTabChange(v as CurriculumOverviewSubTab)}
          tabs={OVERVIEW_SUB_TABS}
        />

        <div className="t-subpanel-content">
          {activeSubTab === 'general' && (
            <Card title="Thông tin chung & Đối tượng đầu vào">
              <div className="t-form-grid">
                <Field label="Loại khung chương trình">
                  <UiSelect
                    className="t-input"
                    value={programType}
                    onChange={(e) => setProgramType(e.target.value as 'INSTRUCTOR_LED' | 'SELF_PACED')}
                    disabled={!canManage}
                  >
                    <option value="INSTRUCTOR_LED">Có lớp &amp; Có giảng viên hướng dẫn</option>
                    <option value="SELF_PACED">Tự học trực tuyến (Self-paced)</option>
                  </UiSelect>
                </Field>
                <Field label="Hình thức tổ chức">
                  <UiSelect
                    className="t-input"
                    value={deliveryMode}
                    onChange={(e) => setDeliveryMode(e.target.value as DeliveryMode)}
                    disabled={!canManage}
                  >
                    <option value="OFFLINE">Trực tiếp tại cơ sở</option>
                    <option value="ONLINE">Trực tuyến 100%</option>
                    <option value="HYBRID">Kết hợp (Hybrid)</option>
                  </UiSelect>
                </Field>
                <Field label="Số tháng đào tạo chuẩn">
                  <NumberInput
                    className="t-input tabular-nums"
                    step="0.5"
                    min={0.5}
                    max={60}
                    value={durationMonths}
                    onChange={(e) => setDurationMonths(Number(e.target.value))}
                    disabled={!canManage}
                  />
                </Field>
                <Field label="Nhãn thời gian đào tạo chuẩn">
                  <input
                    className="t-input"
                    value={durationText}
                    onChange={(e) => setDurationText(e.target.value)}
                    disabled={!canManage}
                    placeholder="VD: 6 tháng (3 buổi/tuần)"
                  />
                </Field>
                <Field label="Đối tượng đầu vào" wide>
                  <input
                    className="t-input"
                    value={targetAudience}
                    onChange={(e) => setTargetAudience(e.target.value)}
                    disabled={!canManage}
                    placeholder="VD: Sinh viên năm 1-4, người đi làm trái ngành..."
                  />
                </Field>
                <Field label="Điều kiện đầu vào" wide>
                  <textarea
                    className="t-input"
                    rows={2}
                    value={entryReq}
                    onChange={(e) => setEntryReq(e.target.value)}
                    disabled={!canManage}
                    placeholder="VD: Vượt qua bài kiểm tra tư duy logic đầu vào hoặc có máy tính cá nhân..."
                  />
                </Field>
              </div>
            </Card>
          )}

          {activeSubTab === 'tuition' && (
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
                    Chưa có môn học nào trong khung chương trình. Hãy thêm môn học ở tab Lộ trình giai đoạn để tự động tổng hợp học phí.
                  </p>
                ) : (
                  <div className="t-table-wrap">
                    <table
                      className="t-table t-course-table t-sub-compact"
                      style={{ tableLayout: 'fixed', width: '100%', minWidth: 780 }}
                    >
                      <colgroup>
                        <col style={{ width: '7%' }} />
                        <col style={{ width: '15%' }} />
                        <col style={{ width: '32%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '9%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '17%' }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th className="t-num-col">STT</th>
                          <th className="t-code-col">Mã môn</th>
                          <th>Tên môn học</th>
                          <th className="center">Bắt buộc</th>
                          <th className="t-num-col">Số tiết</th>
                          <th className="t-num-col">Số giờ (h)</th>
                          <th className="t-num-col">Học phí môn (VNĐ)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {subjects.map((s, idx) => {
                          const stageInfo = s.stage_id ? stages.find((st) => st.id === s.stage_id) : null;
                          return (
                            <tr key={s.id || s.course_id}>
                              <td className="t-num-col tabular-nums t-muted">{idx + 1}</td>
                              <td className="t-code-col">
                                <Link
                                  to={`/teaching/courses/${s.course_id}`}
                                  style={{ fontWeight: 600, color: 'var(--brand-primary)', textDecoration: 'none' }}
                                >
                                  {s.course_code}
                                </Link>
                              </td>
                              <td>
                                <div className="trn-cell-stack">
                                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{s.course_title}</div>
                                  {(stageInfo || s.course_department_name) && (
                                    <div className="t-small t-muted">
                                      {[stageInfo ? `${stageInfo.code} · ${stageInfo.title}` : null, s.course_department_name]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="center" style={{ fontSize: 13 }}>
                                <MandatoryMark value={s.is_mandatory} />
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
                      type="button"
                      onClick={() =>
                        setFees([
                          ...fees,
                          {
                            code: `PHI-${fees.length + 1}`,
                            title: 'Phí học liệu & tài khoản Lab',
                            amount: 300000,
                            is_mandatory: true,
                          },
                        ])
                      }
                      icon={<IconPlus size={14} />}
                    >
                      Thêm khoản phí dịch vụ
                    </Btn>
                  )
                }
              >
                {fees.length === 0 ? (
                  <p className="t-sub">Chưa có phí dịch vụ kèm theo (VD: Phí học liệu, phí đồng phục, lệ phí cấp chứng chỉ).</p>
                ) : (
                  <div className="t-table-wrap" style={{ marginBottom: 16 }}>
                    <table
                      className="t-table t-course-table t-sub-compact"
                      style={{ tableLayout: 'fixed', width: '100%', minWidth: 680 }}
                    >
                      <colgroup>
                        <col style={{ width: '16%' }} />
                        <col style={{ width: canManage ? '38%' : '46%' }} />
                        <col style={{ width: '22%' }} />
                        <col style={{ width: '16%' }} />
                        {canManage && <col style={{ width: '8%' }} />}
                      </colgroup>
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
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        minHeight: 32,
                        cursor: canManage ? 'pointer' : 'default',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isOverridden}
                        onChange={(e) => setIsOverridden(e.target.checked)}
                        disabled={!canManage}
                      />
                      <span>
                        Chỉnh sửa học phí trọn gói thủ công (thay cho tổng tự động {fmtMoney(data.totals.auto_tuition_fee)})
                      </span>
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

          {activeSubTab === 'graduation' && (
            <Card title="Điều kiện tốt nghiệp & Mẫu chứng nhận hoàn thành">
              <div className="t-form-grid">
                <Field label="Môn bắt buộc">
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
                    <input
                      type="checkbox"
                      checked={passAllMandatory}
                      onChange={(e) => setPassAllMandatory(e.target.checked)}
                      disabled={!canManage}
                    />
                    <span>Phải đạt 100% các môn học bắt buộc trong khung</span>
                  </label>
                </Field>
                <Field label="Số môn tự chọn tối thiểu cần đạt">
                  <NumberInput
                    className="t-input tabular-nums"
                    min={0}
                    max={20}
                    value={minElectives}
                    onChange={(e) => setMinElectives(Number(e.target.value))}
                    disabled={!canManage}
                  />
                </Field>
                <Field label="Điểm trung bình tích lũy tối thiểu (thang 10)">
                  <NumberInput
                    className="t-input tabular-nums"
                    step="0.1"
                    min={0}
                    max={10}
                    value={minAvgScore}
                    onChange={(e) => setMinAvgScore(Number(e.target.value))}
                    disabled={!canManage}
                  />
                </Field>
                <Field label="Chuyên cần tối thiểu toàn khóa (%)">
                  <NumberInput
                    className="t-input tabular-nums"
                    min={0}
                    max={100}
                    value={minAttendancePct}
                    onChange={(e) => setMinAttendancePct(Number(e.target.value))}
                    disabled={!canManage}
                  />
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
                  <UiSelect
                    className="t-input"
                    value={certCode}
                    onChange={(e) => setCertCode(e.target.value)}
                    disabled={!canManage}
                  >
                    {data.certificate_templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.code}>
                        {tpl.code} - {tpl.title} ({tpl.issuer_name})
                      </option>
                    ))}
                  </UiSelect>
                </Field>
                <Field label="Điều kiện bổ sung (mỗi dòng 1 điều kiện — VD: Đạt dự án cuối khóa)" wide>
                  <textarea
                    className="t-input"
                    rows={3}
                    value={extraReqsText}
                    onChange={(e) => setExtraReqsText(e.target.value)}
                    disabled={!canManage}
                    placeholder="VD: Bảo vệ thành công đồ án tốt nghiệp Fullstack >= 7.0"
                  />
                </Field>
              </div>
            </Card>
          )}
        </div>

        <aside className="trn-summary-rail" aria-label="Tóm tắt Khung chương trình">
          <div className="trn-summary-rail__head">
            <h3 className="trn-summary-rail__title">Tóm tắt Khung CT</h3>
            <Badge kind="curriculumLifecycleStatus" value={data.curriculum.lifecycle_status} />
          </div>

          <dl className="trn-summary-rail__list">
            <div className="trn-summary-rail__row">
              <dt className="trn-summary-rail__label">Phiên bản</dt>
              <dd className="trn-summary-rail__val">{data.curriculum.version || 'v1.0'}</dd>
            </div>
            <div className="trn-summary-rail__row">
              <dt className="trn-summary-rail__label">Loại CT</dt>
              <dd className="trn-summary-rail__val">{label('programType', programType)}</dd>
            </div>
            <div className="trn-summary-rail__row">
              <dt className="trn-summary-rail__label">Hình thức</dt>
              <dd className="trn-summary-rail__val">{label('delivery', deliveryMode)}</dd>
            </div>
            <div className="trn-summary-rail__row">
              <dt className="trn-summary-rail__label">Tổng thời lượng</dt>
              <dd className="trn-summary-rail__val">
                {data.totals.total_periods} tiết
                <span className="trn-summary-rail__hint">
                  {data.totals.total_hours} giờ ({data.totals.mandatory_count} BB · {data.totals.elective_count} TC)
                </span>
              </dd>
            </div>
            <div className="trn-summary-rail__row">
              <dt className="trn-summary-rail__label">Học phí áp dụng</dt>
              <dd className="trn-summary-rail__val">
                {fmtMoney(effectiveTuition)}
                <span className="trn-summary-rail__hint">
                  Môn {fmtMoney(data.totals.subjects_tuition)} + DV {fmtMoney(data.totals.services_tuition)}
                </span>
              </dd>
            </div>
          </dl>

          {(canManage ||
            (canOperateLifecycle && effLifecycle === 'DRAFT') ||
            (canApprove && effLifecycle === 'PENDING_APPROVAL')) && (
            <div className="trn-summary-rail__actions">
              {canManage && (
                <Btn id="curr-blueprint-overview-submit" type="submit" variant="primary" loading={busy}>
                  Lưu cấu hình Khung CT
                </Btn>
              )}
              {canOperateLifecycle && effLifecycle === 'DRAFT' ? (
                <Btn type="button" variant="secondary" loading={busy} onClick={() => runLifecycle('SUBMIT_REVIEW')}>
                  Gửi duyệt ban hành
                </Btn>
              ) : canApprove && effLifecycle === 'PENDING_APPROVAL' ? (
                <Btn type="button" variant="primary" loading={busy} onClick={() => runLifecycle('APPROVE_PUBLISH')}>
                  <IconCheck size={15} /> Ban hành chính thức
                </Btn>
              ) : null}
            </div>
          )}
        </aside>
      </div>
    </form>
  );
};
