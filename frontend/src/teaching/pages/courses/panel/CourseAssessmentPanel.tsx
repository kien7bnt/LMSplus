import React, { useEffect, useState } from 'react';
import {
  AssessmentComponentItem,
  AssessmentSourceType,
  CourseTrainingProfile,
  RoomType,
  masterApi,
} from '../../../api';
import { IconCheck, IconEdit, IconPlus, IconTrash, IconX } from '../../../components/Icons';
import { formatOutcomeCode, formatOutcomeLabel } from '../../../components/OutcomeHelpers';
import { SearchableSelect } from '../../../components/SearchableSelect';
import { Btn, Card, ConfirmDialog, Field, Tone, UiSelect, errMsg, label, useAsync, useToast } from '../../../ui';

const GRADING_SCALE_OPTIONS = [
  { value: '10', label: 'Thang 10' },
  { value: '4', label: 'Thang 4' },
  { value: '100', label: 'Thang 100' },
];
const SOURCE_OPTIONS: AssessmentSourceType[] = ['ATTENDANCE', 'ASSIGNMENT', 'EXAM', 'EXAM_MATRIX', 'MANUAL'];

const DEFAULT_COMPONENTS: AssessmentComponentItem[] = [
  { code: 'CC', title: 'Chuyên cần', weight_pct: 10, source_type: 'ATTENDANCE', is_mandatory: true },
  { code: 'BT', title: 'Bài tập thực hành', weight_pct: 30, source_type: 'ASSIGNMENT', is_mandatory: true },
  { code: 'GK', title: 'Kiểm tra giữa môn', weight_pct: 20, source_type: 'EXAM', is_mandatory: true },
  { code: 'CK', title: 'Dự án / Thi cuối môn', weight_pct: 40, source_type: 'EXAM_MATRIX', is_mandatory: true },
];

export const CourseAssessmentPanel: React.FC<{
  courseId: string;
  profile: CourseTrainingProfile;
  isDraftEditable: boolean;
  onSaved: () => void;
}> = ({ courseId, profile, isDraftEditable, onSaved }) => {
  const toast = useToast();
  const courseOutcomesReq = useAsync(() => masterApi.listCourseOutcomes(courseId, { include_inactive: false }), [courseId]);

  const [gradingScale, setGradingScale] = useState(10);
  const [passScore, setPassScore] = useState(5);
  const [enableAttendanceCond, setEnableAttendanceCond] = useState(true);
  const [minAttendancePct, setMinAttendancePct] = useState(70);
  const [requireMandatoryAsg, setRequireMandatoryAsg] = useState(true);
  const [minAssignmentPct, setMinAssignmentPct] = useState(100);
  const [examExtraNote, setExamExtraNote] = useState('');
  const [components, setComponents] = useState<AssessmentComponentItem[]>([]);
  const [saving, setSaving] = useState(false);

  const [editingRowIdx, setEditingRowIdx] = useState<number | null>(null);
  const [rowBackup, setRowBackup] = useState<AssessmentComponentItem | null>(null);
  const [isNewRow, setIsNewRow] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ idx: number; item: AssessmentComponentItem } | null>(null);

  const [editingConditions, setEditingConditions] = useState(false);
  const [editingScale, setEditingScale] = useState(false);

  const syncFromProfile = (p: CourseTrainingProfile) => {
    const c = p.course;
    setGradingScale(c.grading_scale || 10);
    setPassScore(c.pass_score ?? 5);
    const attPct = c.exam_conditions?.min_attendance_pct ?? 70;
    setEnableAttendanceCond(attPct > 0);
    setMinAttendancePct(attPct > 0 ? attPct : 70);
    setRequireMandatoryAsg(c.exam_conditions?.require_all_mandatory_assignments ?? true);
    setMinAssignmentPct(c.exam_conditions?.min_assignment_pct ?? 100);
    setExamExtraNote(c.exam_conditions?.extra_note || '');
    setComponents(p.assessment_components.length > 0 ? p.assessment_components : DEFAULT_COMPONENTS);
  };

  useEffect(() => {
    syncFromProfile(profile);
    setEditingRowIdx(null);
    setRowBackup(null);
    setIsNewRow(false);
    setEditingConditions(false);
    setEditingScale(false);
  }, [profile]);

  useEffect(() => {
    if (!isDraftEditable) {
      setEditingRowIdx(null);
      setRowBackup(null);
      setIsNewRow(false);
      setEditingConditions(false);
      setEditingScale(false);
    }
  }, [isDraftEditable]);

  const outcomes = courseOutcomesReq.data?.items || [];
  const scoreOutcomes = outcomes.filter((o) => o.eval_method === 'SCORE');
  const hasOutcomes = outcomes.length > 0;
  const weightSum = Math.round(components.reduce((s, x) => s + Number(x.weight_pct || 0), 0) * 100) / 100;

  const buildProfilePayload = () => {
    const c = profile.course;
    const cleanRoomTypes: RoomType[] =
      Array.isArray(c.required_room_types) && c.required_room_types.length > 0
        ? c.required_room_types
        : [c.required_room_type || 'THEORY_ROOM'];
    return {
      reference_tuition_fee: c.reference_tuition_fee || 0,
      theory_periods: c.theory_periods ?? 15,
      practice_periods: c.practice_periods ?? 15,
      self_study_periods: c.self_study_periods ?? 15,
      minutes_per_period: c.minutes_per_period || 45,
      required_room_type: cleanRoomTypes[0],
      required_room_types: cleanRoomTypes,
      grading_scale: gradingScale,
      pass_score: passScore,
      exam_conditions: {
        min_attendance_pct: enableAttendanceCond ? minAttendancePct : 0,
        require_all_mandatory_assignments: requireMandatoryAsg,
        min_assignment_pct: requireMandatoryAsg ? minAssignmentPct : 0,
        extra_note: examExtraNote,
      },
    };
  };

  const persistComponents = async (
    nextItems: AssessmentComponentItem[],
    successTitle: string,
    pendingTitle: string
  ) => {
    const nextSum = Math.round(nextItems.reduce((s, x) => s + Number(x.weight_pct || 0), 0) * 100) / 100;
    if (Math.abs(nextSum - 100) >= 0.01) {
      toast({
        tone: 'info',
        title: pendingTitle,
        detail: `Tổng trọng số hiện là ${nextSum}%. Điều chỉnh các đầu điểm về đúng 100% để hệ thống tự động lưu.`,
      });
      return true;
    }

    setSaving(true);
    try {
      await masterApi.saveCourseAssessmentComponents(courseId, nextItems);
      toast({ tone: 'success', title: successTitle });
      onSaved();
      return true;
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu đầu điểm đánh giá', detail: errMsg(ex) });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveProfileOnly = async (section: 'conditions' | 'scale') => {
    setSaving(true);
    try {
      await masterApi.saveCourseTrainingProfile(courseId, buildProfilePayload());
      toast({
        tone: 'success',
        title: section === 'conditions' ? 'Đã lưu điều kiện dự thi' : 'Đã lưu điểm đạt môn & thang điểm',
      });
      if (section === 'conditions') setEditingConditions(false);
      if (section === 'scale') setEditingScale(false);
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu cấu hình đánh giá', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  const cancelConditions = () => {
    const c = profile.course;
    const attPct = c.exam_conditions?.min_attendance_pct ?? 70;
    setEnableAttendanceCond(attPct > 0);
    setMinAttendancePct(attPct > 0 ? attPct : 70);
    setRequireMandatoryAsg(c.exam_conditions?.require_all_mandatory_assignments ?? true);
    setMinAssignmentPct(c.exam_conditions?.min_assignment_pct ?? 100);
    setExamExtraNote(c.exam_conditions?.extra_note || '');
    setEditingConditions(false);
  };

  const cancelScale = () => {
    const c = profile.course;
    setGradingScale(c.grading_scale || 10);
    setPassScore(c.pass_score ?? 5);
    setEditingScale(false);
  };

  const startEditRow = (idx: number) => {
    setRowBackup({ ...components[idx], outcome_ids: [...(components[idx].outcome_ids || [])] });
    setEditingRowIdx(idx);
    setIsNewRow(false);
  };

  const finishEditRow = async () => {
    if (editingRowIdx === null) return;
    const current = components[editingRowIdx];
    const title = String(current?.title || '').trim();
    const weight = Number(current?.weight_pct || 0);
    if (!title) {
      toast({ tone: 'error', title: 'Thiếu tên đầu điểm', detail: 'Vui lòng nhập tên đầu điểm trước khi lưu.' });
      return;
    }
    if (Number.isNaN(weight) || weight <= 0 || weight > 100) {
      toast({ tone: 'error', title: 'Trọng số không hợp lệ', detail: 'Trọng số phải lớn hơn 0% và tối đa 100%.' });
      return;
    }

    const nextItems = components.map((item, i) =>
      i === editingRowIdx ? { ...item, title, code: String(item.code || `D${i + 1}`).trim().toUpperCase(), weight_pct: weight } : item
    );
    const adding = isNewRow;
    setComponents(nextItems);
    const ok = await persistComponents(
      nextItems,
      adding ? 'Đã thêm đầu điểm mới' : 'Đã cập nhật đầu điểm',
      adding ? 'Đã thêm tạm đầu điểm' : 'Đã cập nhật tạm đầu điểm'
    );
    if (ok) {
      setEditingRowIdx(null);
      setRowBackup(null);
      setIsNewRow(false);
    }
  };

  const cancelEditRow = () => {
    if (editingRowIdx === null) return;
    if (isNewRow) {
      setComponents((prev) => prev.filter((_, i) => i !== editingRowIdx));
    } else if (rowBackup) {
      setComponents((prev) => prev.map((item, i) => (i === editingRowIdx ? rowBackup : item)));
    }
    setEditingRowIdx(null);
    setRowBackup(null);
    setIsNewRow(false);
  };

  const handleAddRow = () => {
    const nextIdx = components.length;
    setComponents([
      ...components,
      {
        code: `D${nextIdx + 1}`,
        title: 'Đầu điểm mới',
        weight_pct: 10,
        source_type: 'MANUAL',
        is_mandatory: true,
      },
    ]);
    setRowBackup(null);
    setEditingRowIdx(nextIdx);
    setIsNewRow(true);
  };

  const handleDeleteRow = async (idx: number) => {
    if (components.length <= 1 || saving) return;
    const prevItems = components;
    const nextItems = components.filter((_, i) => i !== idx);
    setComponents(nextItems);
    if (editingRowIdx === idx) {
      setEditingRowIdx(null);
      setRowBackup(null);
      setIsNewRow(false);
    } else if (editingRowIdx !== null && editingRowIdx > idx) {
      setEditingRowIdx(editingRowIdx - 1);
    }
    const ok = await persistComponents(nextItems, 'Đã xóa đầu điểm', 'Đã xóa tạm đầu điểm');
    if (!ok) {
      setComponents(prevItems);
    }
  };

  const confirmDeleteRow = async () => {
    if (!deleteTarget) return;
    const { idx } = deleteTarget;
    setDeleteTarget(null);
    await handleDeleteRow(idx);
  };

  return (
    <>
    <Card>
      <div className="t-course-info-card">
        {/* Mục 1: Đầu điểm & Trọng số đánh giá */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <div className="t-info-section__head">
            <h3 className="t-info-section__title">Đầu điểm &amp; Trọng số đánh giá (Tổng bắt buộc = 100%)</h3>
            <div className="t-actions">
              <Tone tone={Math.abs(weightSum - 100) < 0.01 ? 'success' : 'danger'}>
                Tổng trọng số: {weightSum}%
              </Tone>
              {isDraftEditable && (
                <Btn small variant="primary" disabled={saving} onClick={handleAddRow} icon={<IconPlus size={14} />}>
                  Thêm đầu điểm
                </Btn>
              )}
            </div>
          </div>

          <div className="t-table-card t-table-wrap">
            <table
              className="t-table t-sub-compact"
              style={{ tableLayout: 'fixed', width: '100%', minWidth: hasOutcomes ? 960 : 780 }}
            >
              <colgroup>
                <col style={{ width: '9%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '9%' }} />
                <col style={{ width: '17%' }} />
                {hasOutcomes && <col style={{ width: '20%' }} />}
                {isDraftEditable && <col style={{ width: '14%' }} />}
              </colgroup>
              <thead>
                <tr>
                  <th>Mã</th>
                  <th>Tên đầu điểm</th>
                  <th className="num">Trọng số (%)</th>
                  <th className="center">Bắt buộc</th>
                  <th>Nguồn lấy điểm</th>
                  {hasOutcomes && <th>Chuẩn đầu ra đánh giá</th>}
                  {isDraftEditable && <th className="t-actions-col">Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {components.map((comp, idx) => {
                  const isEditingRow = isDraftEditable && editingRowIdx === idx;
                  const linkedOutcomes = scoreOutcomes.filter((o) => (comp.outcome_ids || []).includes(o.id));
                  return (
                    <tr key={idx}>
                      <td style={{ fontSize: 13 }}>
                        {isEditingRow ? (
                          <input
                            className="t-input tabular-nums"
                            style={{ fontSize: 13 }}
                            aria-label={`Mã đầu điểm ${idx + 1}`}
                            value={comp.code}
                            onChange={(e) => {
                              const next = [...components];
                              next[idx] = { ...comp, code: e.target.value.toUpperCase() };
                              setComponents(next);
                            }}
                          />
                        ) : (
                          <span className="t-code-plain tabular-nums" style={{ fontSize: 13 }}>
                            {comp.code || '—'}
                          </span>
                        )}
                      </td>
                      <td style={{ fontSize: 13 }}>
                        {isEditingRow ? (
                          <input
                            className="t-input"
                            style={{ fontSize: 13 }}
                            aria-label={`Tên đầu điểm ${idx + 1}`}
                            value={comp.title}
                            onChange={(e) => {
                              const next = [...components];
                              next[idx] = { ...comp, title: e.target.value };
                              setComponents(next);
                            }}
                          />
                        ) : (
                          <span>{comp.title || '—'}</span>
                        )}
                      </td>
                      <td className="num" style={{ fontSize: 13 }}>
                        {isEditingRow ? (
                          <input
                            className="t-input tabular-nums"
                            style={{ fontSize: 13, textAlign: 'right' }}
                            type="number"
                            min={1}
                            max={100}
                            aria-label={`Trọng số đầu điểm ${idx + 1}`}
                            value={comp.weight_pct}
                            onChange={(e) => {
                              const next = [...components];
                              next[idx] = { ...comp, weight_pct: Number(e.target.value) };
                              setComponents(next);
                            }}
                          />
                        ) : (
                          <span className="tabular-nums">{comp.weight_pct}</span>
                        )}
                      </td>
                      <td className="center" style={{ fontSize: 13 }}>
                        {isEditingRow ? (
                          <input
                            type="checkbox"
                            aria-label={`Đầu điểm bắt buộc ${idx + 1}`}
                            checked={comp.is_mandatory}
                            onChange={(e) => {
                              const next = [...components];
                              next[idx] = { ...comp, is_mandatory: e.target.checked };
                              setComponents(next);
                            }}
                          />
                        ) : comp.is_mandatory ? (
                          <span
                            aria-label="Bắt buộc"
                            title="Bắt buộc"
                            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--status-success)' }}
                          >
                            <IconCheck size={15} />
                          </span>
                        ) : (
                          <span className="t-sub" style={{ margin: 0, fontSize: 11 }}>—</span>
                        )}
                      </td>
                      <td style={{ fontSize: 13 }}>
                        {isEditingRow ? (
                          <UiSelect
                            className="t-input"
                            style={{ fontSize: 13 }}
                            aria-label={`Nguồn điểm ${idx + 1}`}
                            value={comp.source_type}
                            onChange={(e) => {
                              const next = [...components];
                              next[idx] = { ...comp, source_type: e.target.value as AssessmentSourceType };
                              setComponents(next);
                            }}
                          >
                            {SOURCE_OPTIONS.map((st) => (
                              <option key={st} value={st}>{label('assessmentSource', st)}</option>
                            ))}
                          </UiSelect>
                        ) : (
                          <span>{label('assessmentSource', comp.source_type)}</span>
                        )}
                      </td>
                      {hasOutcomes && (
                        <td style={{ fontSize: 13 }}>
                          {comp.source_type === 'ATTENDANCE' ? (
                            <span className="t-sub" style={{ margin: 0, fontSize: 11 }}>
                              Không áp dụng (chuyên cần)
                            </span>
                          ) : isEditingRow ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                              {scoreOutcomes.map((o) => {
                                const selected = (comp.outcome_ids || []).includes(o.id);
                                return (
                                  <label
                                    key={o.id}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      fontSize: 12,
                                      padding: '2px 6px',
                                      borderRadius: 'var(--radius-sm)',
                                      border: '1px solid var(--border-subtle)',
                                      background: selected ? 'var(--bg-surface-subtle)' : 'transparent',
                                      cursor: 'pointer',
                                    }}
                                    title={formatOutcomeLabel(o.name)}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={selected}
                                      onChange={(e) => {
                                        const next = [...components];
                                        const prevIds = comp.outcome_ids || [];
                                        next[idx] = {
                                          ...comp,
                                          outcome_ids: e.target.checked
                                            ? [...prevIds, o.id]
                                            : prevIds.filter((x) => x !== o.id),
                                        };
                                        setComponents(next);
                                      }}
                                    />
                                    <span className="tabular-nums">{formatOutcomeCode(o.code)}</span>
                                  </label>
                                );
                              })}
                            </div>
                          ) : linkedOutcomes.length > 0 ? (
                            <span
                              className="tabular-nums"
                              style={{ fontSize: 13 }}
                              title={linkedOutcomes.map((o) => `${formatOutcomeCode(o.code)}: ${formatOutcomeLabel(o.name)}`).join('\n')}
                            >
                              {linkedOutcomes.map((o) => formatOutcomeCode(o.code)).join(', ')}
                            </span>
                          ) : (
                            <span className="t-sub" style={{ margin: 0, fontSize: 11 }}>
                              Chưa gắn chuẩn đầu ra
                            </span>
                          )}
                        </td>
                      )}
                      {isDraftEditable && (
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            {isEditingRow ? (
                              <>
                                <button
                                  type="button"
                                  className="t-icon-action t-icon-action--success"
                                  disabled={saving}
                                  onClick={finishEditRow}
                                  title="Lưu dòng"
                                  aria-label={`Lưu đầu điểm ${comp.title || idx + 1}`}
                                >
                                  <IconCheck size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="t-icon-action"
                                  disabled={saving}
                                  onClick={cancelEditRow}
                                  title="Hủy sửa"
                                  aria-label={`Hủy sửa đầu điểm ${comp.title || idx + 1}`}
                                >
                                  <IconX size={15} />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="t-icon-action"
                                disabled={saving}
                                onClick={() => startEditRow(idx)}
                                title="Chỉnh sửa đầu điểm"
                                aria-label={`Chỉnh sửa đầu điểm ${comp.title || idx + 1}`}
                              >
                                <IconEdit size={15} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              disabled={components.length <= 1 || saving}
                              onClick={() => setDeleteTarget({ idx, item: comp })}
                              title={components.length <= 1 ? 'Cần giữ ít nhất 1 đầu điểm' : 'Xóa đầu điểm'}
                              aria-label={`Xóa đầu điểm ${comp.title || idx + 1}`}
                            >
                              <IconTrash size={15} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Mục 2: Điều kiện dự thi */}
        <div className="t-info-section">
          <div className="t-info-section__head">
            <h3 className="t-info-section__title">Điều kiện dự thi</h3>
            {isDraftEditable && (
              editingConditions ? (
                <div className="t-actions">
                  <Btn small variant="ghost" disabled={saving} onClick={cancelConditions}>
                    Hủy
                  </Btn>
                  <Btn small variant="primary" loading={saving} onClick={() => saveProfileOnly('conditions')}>
                    Lưu điều kiện
                  </Btn>
                </div>
              ) : (
                <Btn small variant="secondary" icon={<IconEdit size={14} />} onClick={() => setEditingConditions(true)}>
                  Sửa điều kiện
                </Btn>
              )
            )}
          </div>

          {editingConditions ? (
            <div className="t-course-panel-body">
              <div className="t-course-tile-grid t-course-tile-grid--2">
                <div className={`t-course-tile t-course-tile--between${enableAttendanceCond ? ' is-active' : ''}`}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, cursor: 'pointer', flex: 1 }}>
                    <input
                      type="checkbox"
                      checked={enableAttendanceCond}
                      onChange={(e) => setEnableAttendanceCond(e.target.checked)}
                    />
                    <span className="t-course-tile__title">Chuyên cần tối thiểu dự thi</span>
                  </label>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <input
                      className="t-input tabular-nums"
                      style={{ width: 84, textAlign: 'right' }}
                      type="number"
                      min={0}
                      max={100}
                      aria-label="Phần trăm chuyên cần tối thiểu dự thi"
                      value={minAttendancePct}
                      disabled={!enableAttendanceCond}
                      onChange={(e) => setMinAttendancePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                    />
                    <span className="t-sub" style={{ margin: 0, fontWeight: 600 }}>%</span>
                  </div>
                </div>

                <div className={`t-course-tile t-course-tile--between${requireMandatoryAsg ? ' is-active' : ''}`}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, cursor: 'pointer', flex: 1 }}>
                    <input
                      type="checkbox"
                      checked={requireMandatoryAsg}
                      onChange={(e) => setRequireMandatoryAsg(e.target.checked)}
                    />
                    <span className="t-course-tile__title">Điều kiện % nộp bài tập bắt buộc</span>
                  </label>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <input
                      className="t-input tabular-nums"
                      style={{ width: 84, textAlign: 'right' }}
                      type="number"
                      min={0}
                      max={100}
                      aria-label="Phần trăm nộp bài tập bắt buộc"
                      value={minAssignmentPct}
                      disabled={!requireMandatoryAsg}
                      onChange={(e) => setMinAssignmentPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                    />
                    <span className="t-sub" style={{ margin: 0, fontWeight: 600 }}>%</span>
                  </div>
                </div>
              </div>

              <Field label="Điều kiện dự thi bổ sung" wide>
                <input
                  className="t-input"
                  value={examExtraNote}
                  onChange={(e) => setExamExtraNote(e.target.value)}
                  placeholder="VD: Không vi phạm quy chế phòng Lab, hoàn thành đồ án giữa kỳ..."
                />
              </Field>
            </div>
          ) : (
            <div className="t-info-grid t-info-grid--3">
              <div className="t-info-item">
                <span className="t-info-item__label">Chuyên cần tối thiểu dự thi</span>
                <span className="t-info-item__value t-info-item__value--slot tabular-nums">
                  {enableAttendanceCond ? `${minAttendancePct}%` : <span className="t-sub">Không yêu cầu</span>}
                </span>
              </div>

              <div className="t-info-item">
                <span className="t-info-item__label">Điều kiện % nộp bài tập bắt buộc</span>
                <span className="t-info-item__value t-info-item__value--slot tabular-nums">
                  {requireMandatoryAsg ? `${minAssignmentPct}%` : <span className="t-sub">Không yêu cầu</span>}
                </span>
              </div>

              <div className="t-info-item">
                <span className="t-info-item__label">Điều kiện dự thi bổ sung</span>
                <span className="t-info-item__value t-info-item__value--prose">
                  {examExtraNote.trim() || <span className="t-sub">Không có</span>}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Mục 3: Điểm đạt môn & Thang điểm */}
        <div className="t-info-section">
          <div className="t-info-section__head">
            <h3 className="t-info-section__title">Điểm đạt môn &amp; Thang điểm</h3>
            {isDraftEditable && (
              editingScale ? (
                <div className="t-actions">
                  <Btn small variant="ghost" disabled={saving} onClick={cancelScale}>
                    Hủy
                  </Btn>
                  <Btn small variant="primary" loading={saving} onClick={() => saveProfileOnly('scale')}>
                    Lưu thang điểm
                  </Btn>
                </div>
              ) : (
                <Btn small variant="secondary" icon={<IconEdit size={14} />} onClick={() => setEditingScale(true)}>
                  Sửa thang điểm
                </Btn>
              )
            )}
          </div>

          {editingScale ? (
            <div className="t-form-grid">
              <Field label="Điểm đạt môn" hint={`Giá trị hợp lệ từ 0 đến ${gradingScale}`}>
                <input
                  className="t-input tabular-nums"
                  type="number"
                  step="0.1"
                  min={0}
                  max={gradingScale}
                  aria-label="Điểm đạt môn"
                  value={passScore}
                  onChange={(e) => setPassScore(Number(e.target.value))}
                />
              </Field>
              <Field label="Thang điểm áp dụng" asDiv>
                <SearchableSelect
                  value={String(gradingScale)}
                  onChange={(val) => setGradingScale(Number(val) || 10)}
                  options={GRADING_SCALE_OPTIONS}
                  searchable={false}
                  ariaLabel="Thang điểm môn học"
                />
              </Field>
            </div>
          ) : (
            <div className="t-info-grid">
              <div className="t-info-item">
                <span className="t-info-item__label">Điểm đạt môn</span>
                <span className="t-info-item__value t-info-item__value--slot tabular-nums">
                  {passScore} / {gradingScale}
                </span>
              </div>
              <div className="t-info-item">
                <span className="t-info-item__label">Thang điểm áp dụng</span>
                <span className="t-info-item__value t-info-item__value--slot tabular-nums">
                  Thang {gradingScale}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>

    {deleteTarget && (
      <ConfirmDialog
        title={`Xóa đầu điểm ${deleteTarget.item.code || `#${deleteTarget.idx + 1}`}?`}
        message={`Đầu điểm "${deleteTarget.item.title || deleteTarget.item.code || `#${deleteTarget.idx + 1}`}" (${deleteTarget.item.weight_pct}%) sẽ bị xóa khỏi cấu hình đánh giá môn học.`}
        confirmLabel={saving ? 'Đang xóa…' : 'Xóa đầu điểm'}
        danger
        onConfirm={confirmDeleteRow}
        onCancel={() => !saving && setDeleteTarget(null)}
      />
    )}
    </>
  );
};
