import React, { useEffect, useState } from 'react';
import {
  AssessmentComponentItem,
  AssessmentSourceType,
  CourseTrainingProfile,
  RoomType,
  masterApi,
} from '../../../api';
import { IconPlus } from '../../../components/Icons';
import { formatOutcomeCode, formatOutcomeLabel } from '../../../components/OutcomeHelpers';
import { SearchableSelect } from '../../../components/SearchableSelect';
import { Btn, Card, Field, Tone, UiSelect, errMsg, label, useAsync, useToast } from '../../../ui';

const GRADING_SCALE_OPTIONS = [
  { value: '10', label: 'Thang 10' },
  { value: '4', label: 'Thang 4' },
  { value: '100', label: 'Thang 100' },
];
const SOURCE_OPTIONS: AssessmentSourceType[] = ['ATTENDANCE', 'ASSIGNMENT', 'EXAM', 'EXAM_MATRIX', 'MANUAL'];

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

  useEffect(() => {
    const c = profile.course;
    setGradingScale(c.grading_scale || 10);
    setPassScore(c.pass_score ?? 5);
    const attPct = c.exam_conditions?.min_attendance_pct ?? 70;
    setEnableAttendanceCond(attPct > 0);
    setMinAttendancePct(attPct > 0 ? attPct : 70);
    setRequireMandatoryAsg(c.exam_conditions?.require_all_mandatory_assignments ?? true);
    setMinAssignmentPct(c.exam_conditions?.min_assignment_pct ?? 100);
    setExamExtraNote(c.exam_conditions?.extra_note || '');
    setComponents(
      profile.assessment_components.length > 0
        ? profile.assessment_components
        : [
          { code: 'CC', title: 'Chuyên cần', weight_pct: 10, source_type: 'ATTENDANCE', is_mandatory: true },
          { code: 'BT', title: 'Bài tập thực hành', weight_pct: 30, source_type: 'ASSIGNMENT', is_mandatory: true },
          { code: 'GK', title: 'Kiểm tra giữa môn', weight_pct: 20, source_type: 'EXAM', is_mandatory: true },
          { code: 'CK', title: 'Dự án / Thi cuối môn', weight_pct: 40, source_type: 'EXAM_MATRIX', is_mandatory: true },
        ]
    );
  }, [profile]);

  const weightSum = Math.round(components.reduce((s, x) => s + Number(x.weight_pct || 0), 0) * 100) / 100;

  const saveAssessment = async () => {
    setSaving(true);
    try {
      const c = profile.course;
      const cleanRoomTypes: RoomType[] =
        Array.isArray(c.required_room_types) && c.required_room_types.length > 0
          ? c.required_room_types
          : [c.required_room_type || 'THEORY_ROOM'];
      await masterApi.saveCourseTrainingProfile(courseId, {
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
      });
      await masterApi.saveCourseAssessmentComponents(courseId, components);
      toast({ tone: 'success', title: 'Đã lưu thang điểm & cấu trúc đầu điểm (100%)' });
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Lỗi trọng số đánh giá', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <Card
        title="Đầu điểm & Trọng số đánh giá (Tổng bắt buộc = 100%)"
        actions={
          <div className="t-actions">
            <Tone tone={Math.abs(weightSum - 100) < 0.01 ? 'success' : 'danger'}>
              Tổng trọng số: {weightSum}%
            </Tone>
            {isDraftEditable && (
              <>
                <Btn
                  small
                  onClick={() =>
                    setComponents([
                      ...components,
                      { code: `D${components.length + 1}`, title: 'Đầu điểm mới', weight_pct: 10, source_type: 'MANUAL', is_mandatory: true },
                    ])
                  }
                  icon={<IconPlus size={14} />}
                >
                  Thêm đầu điểm
                </Btn>
                <Btn small variant="primary" loading={saving} onClick={saveAssessment}>
                  Lưu cấu hình đánh giá
                </Btn>
              </>
            )}
          </div>
        }
        padded={false}
      >
        <div className="t-table-wrap">
          <table className="t-table">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Tên đầu điểm</th>
                <th className="num">Trọng số (%)</th>
                <th>Nguồn lấy điểm</th>
                <th>Bắt buộc</th>
                {(courseOutcomesReq.data?.items || []).length > 0 && <th>Chuẩn đầu ra đánh giá</th>}
                {isDraftEditable && <th className="actions">Thao tác</th>}
              </tr>
            </thead>
            <tbody>
              {components.map((comp, idx) => (
                <tr key={idx}>
                  <td style={{ width: 96 }}>
                    <input
                      className="t-input tabular-nums"
                      aria-label={`Mã đầu điểm ${idx + 1}`}
                      value={comp.code}
                      disabled={!isDraftEditable}
                      onChange={(e) => {
                        const next = [...components];
                        next[idx] = { ...comp, code: e.target.value.toUpperCase() };
                        setComponents(next);
                      }}
                    />
                  </td>
                  <td>
                    <input
                      className="t-input"
                      aria-label={`Tên đầu điểm ${idx + 1}`}
                      value={comp.title}
                      disabled={!isDraftEditable}
                      onChange={(e) => {
                        const next = [...components];
                        next[idx] = { ...comp, title: e.target.value };
                        setComponents(next);
                      }}
                    />
                  </td>
                  <td className="num" style={{ width: 130 }}>
                    <input
                      className="t-input tabular-nums"
                      type="number"
                      min={1}
                      max={100}
                      aria-label={`Trọng số đầu điểm ${idx + 1}`}
                      value={comp.weight_pct}
                      disabled={!isDraftEditable}
                      onChange={(e) => {
                        const next = [...components];
                        next[idx] = { ...comp, weight_pct: Number(e.target.value) };
                        setComponents(next);
                      }}
                    />
                  </td>
                  <td>
                    <UiSelect
                      className="t-input"
                      aria-label={`Nguồn điểm ${idx + 1}`}
                      value={comp.source_type}
                      disabled={!isDraftEditable}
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
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Đầu điểm bắt buộc ${idx + 1}`}
                      checked={comp.is_mandatory}
                      disabled={!isDraftEditable}
                      onChange={(e) => {
                        const next = [...components];
                        next[idx] = { ...comp, is_mandatory: e.target.checked };
                        setComponents(next);
                      }}
                    />
                  </td>
                  {(courseOutcomesReq.data?.items || []).length > 0 && (
                    <td style={{ minWidth: 200 }}>
                      {comp.source_type === 'ATTENDANCE' ? (
                        <span className="t-sub" style={{ margin: 0 }}>Không áp dụng (chuyên cần)</span>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {(courseOutcomesReq.data?.items || []).filter((o) => o.eval_method === 'SCORE').map((o) => {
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
                                  cursor: isDraftEditable ? 'pointer' : 'default',
                                }}
                                title={formatOutcomeLabel(o.name)}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  disabled={!isDraftEditable}
                                  onChange={(e) => {
                                    const next = [...components];
                                    const prevIds = comp.outcome_ids || [];
                                    next[idx] = {
                                      ...comp,
                                      outcome_ids: e.target.checked ? [...prevIds, o.id] : prevIds.filter((x) => x !== o.id),
                                    };
                                    setComponents(next);
                                  }}
                                />
                                <span className="tabular-nums">{formatOutcomeCode(o.code)}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  )}
                  {isDraftEditable && (
                    <td className="actions">
                      <Btn small variant="ghost" disabled={components.length <= 1} onClick={() => setComponents(components.filter((_, i) => i !== idx))}>
                        Xóa
                      </Btn>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        title="Điều kiện dự thi"
        actions={
          isDraftEditable && (
            <Btn small variant="primary" loading={saving} onClick={saveAssessment}>
              Lưu điều kiện dự thi
            </Btn>
          )
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '12px 16px',
                minHeight: 56,
                borderRadius: 'var(--radius-md)',
                border: `1px solid ${enableAttendanceCond ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
                backgroundColor: enableAttendanceCond ? 'var(--brand-tint)' : 'var(--bg-surface)',
              }}
            >
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, cursor: isDraftEditable ? 'pointer' : 'default', flex: 1 }}>
                <input
                  type="checkbox"
                  checked={enableAttendanceCond}
                  disabled={!isDraftEditable}
                  onChange={(e) => setEnableAttendanceCond(e.target.checked)}
                />
                <span style={{ fontWeight: 500, fontSize: 14 }}>Chuyên cần tối thiểu dự thi</span>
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
                  disabled={!isDraftEditable || !enableAttendanceCond}
                  onChange={(e) => setMinAttendancePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                />
                <span className="t-sub" style={{ margin: 0, fontWeight: 600 }}>%</span>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '12px 16px',
                minHeight: 56,
                borderRadius: 'var(--radius-md)',
                border: `1px solid ${requireMandatoryAsg ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
                backgroundColor: requireMandatoryAsg ? 'var(--brand-tint)' : 'var(--bg-surface)',
              }}
            >
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, cursor: isDraftEditable ? 'pointer' : 'default', flex: 1 }}>
                <input
                  type="checkbox"
                  checked={requireMandatoryAsg}
                  disabled={!isDraftEditable}
                  onChange={(e) => setRequireMandatoryAsg(e.target.checked)}
                />
                <span style={{ fontWeight: 500, fontSize: 14 }}>Điều kiện % nộp bài tập bắt buộc</span>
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
                  disabled={!isDraftEditable || !requireMandatoryAsg}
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
              disabled={!isDraftEditable}
              placeholder="VD: Không vi phạm quy chế phòng Lab, hoàn thành đồ án giữa kỳ..."
            />
          </Field>
        </div>
      </Card>

      <Card
        title="Điểm đạt môn & Thang điểm"
        actions={
          isDraftEditable && (
            <Btn small variant="primary" loading={saving} onClick={saveAssessment}>
              Lưu thang điểm
            </Btn>
          )
        }
      >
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
              disabled={!isDraftEditable}
            />
          </Field>
          <Field label="Thang điểm áp dụng" asDiv>
            <SearchableSelect
              value={String(gradingScale)}
              onChange={(val) => setGradingScale(Number(val) || 10)}
              options={GRADING_SCALE_OPTIONS}
              searchable={false}
              disabled={!isDraftEditable}
              ariaLabel="Thang điểm môn học"
            />
          </Field>
        </div>
      </Card>
    </div>
  );
};
