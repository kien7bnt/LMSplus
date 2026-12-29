import React, { useEffect, useState } from 'react';
import { CourseDetail, CourseTrainingProfile, RoomType, masterApi } from '../../../api';
import { IconPencil } from '../../../components/Icons';
import { MultiSearchSelect } from '../../../components/SearchableSelect';
import { Btn, Card, ErrorState, Loading, errMsg, fmtMoney, label, useToast, NumberInput } from '../../../ui';

const ROOM_OPTIONS: RoomType[] = ['THEORY_ROOM', 'COMPUTER_LAB', 'ONLINE'];

const formatVndInput = (val: number): string => {
  if (!Number.isFinite(val) || val <= 0) return '';
  return String(Math.round(val)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseVndInput = (raw: string): number => {
  const digits = raw.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

export const CourseGeneralInfoPanel: React.FC<{
  course: CourseDetail;
  profile: CourseTrainingProfile | null;
  profileLoading: boolean;
  profileError: unknown;
  onRetryProfile: () => void;
  isDraftEditable: boolean;
  onSaved: () => void;
  onEditCourse?: () => void;
}> = ({
  course: c,
  profile,
  profileLoading,
  profileError,
  onRetryProfile,
  isDraftEditable,
  onSaved,
  onEditCourse,
}) => {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [tuitionFee, setTuitionFee] = useState(0);
  const [theoryPeriods, setTheoryPeriods] = useState(15);
  const [practicePeriods, setPracticePeriods] = useState(15);
  const [selfStudyPeriods, setSelfStudyPeriods] = useState(15);
  const [minsPerPeriod, setMinsPerPeriod] = useState(45);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>(['THEORY_ROOM']);
  const [saving, setSaving] = useState(false);

  const syncFromProfile = (p: CourseTrainingProfile) => {
    const pc = p.course;
    setTuitionFee(pc.reference_tuition_fee || 0);
    setTheoryPeriods(pc.theory_periods ?? 15);
    setPracticePeriods(pc.practice_periods ?? 15);
    setSelfStudyPeriods(pc.self_study_periods ?? 15);
    setMinsPerPeriod(pc.minutes_per_period || 45);
    setRoomTypes(
      Array.isArray(pc.required_room_types) && pc.required_room_types.length > 0
        ? pc.required_room_types
        : [pc.required_room_type || 'THEORY_ROOM']
    );
  };

  useEffect(() => {
    if (profile) syncFromProfile(profile);
  }, [profile]);

  useEffect(() => {
    if (!isDraftEditable && editing) {
      setEditing(false);
    }
  }, [isDraftEditable, editing]);

  const totalAllPeriods =
    Number(theoryPeriods || 0) + Number(practicePeriods || 0) + Number(selfStudyPeriods || 0);

  const handleCancel = () => {
    if (profile) syncFromProfile(profile);
    setEditing(false);
  };

  const saveProfile = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      const cleanRoomTypes: RoomType[] = roomTypes.length > 0 ? roomTypes : ['THEORY_ROOM'];
      const pc = profile.course;
      const r = await masterApi.saveCourseTrainingProfile(c.id, {
        reference_tuition_fee: tuitionFee,
        theory_periods: theoryPeriods,
        practice_periods: practicePeriods,
        self_study_periods: selfStudyPeriods,
        minutes_per_period: minsPerPeriod,
        required_room_type: cleanRoomTypes[0],
        required_room_types: cleanRoomTypes,
        grading_scale: pc.grading_scale || 10,
        pass_score: pc.pass_score ?? 5,
        exam_conditions: pc.exam_conditions || {},
      });
      toast({
        tone: 'success',
        title: 'Đã lưu thông tin thời lượng, phòng học & học phí',
        detail: `Phiên bản hiện tại: ${r.version_code} (${label('lifecycleStatus', r.lifecycle_status)})`,
      });
      setEditing(false);
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu thông tin đào tạo', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  const authorInstructors =
    Array.isArray(c.author_instructors) && c.author_instructors.length > 0
      ? c.author_instructors.filter((u) => u?.full_name)
      : c.instructor_name
        ? [{ id: c.instructor_id, code: '', full_name: c.instructor_name }]
        : [];
  const authorIdSet = new Set(authorInstructors.map((u) => u.id).filter(Boolean));
  const extraTeachingInstructors = (Array.isArray(c.teaching_instructors) ? c.teaching_instructors : []).filter(
    (u) => u?.full_name && (!u.id || !authorIdSet.has(u.id))
  );
  const coTeachingDepts = Array.isArray(c.department_relations)
    ? c.department_relations
        .filter((r) => r.relation_type === 'CO_TEACHING')
        .map((r) => r.department_name || r.department_code)
        .filter(Boolean)
    : [];
  const teachingList =
    Array.isArray(c.teaching_instructors) && c.teaching_instructors.length > 0
      ? c.teaching_instructors
      : extraTeachingInstructors;

  const roomTypeSummary =
    roomTypes.length > 0
      ? roomTypes.map((rt) => label('roomType', rt)).join(', ')
      : 'Chưa cập nhật';

  return (
    <Card
      title="Thông tin chung"
      actions={
        isDraftEditable && onEditCourse ? (
          <Btn small variant="ghost" icon={<IconPencil size={14} />} onClick={onEditCourse}>
            Sửa thông tin môn học
          </Btn>
        ) : undefined
      }
    >
      <div className="t-course-info-card">
        <div className="t-info-grid">
          <div className="t-info-item">
            <span className="t-info-item__label">Mã môn học</span>
            <span className="t-info-item__value tabular-nums">{c.code}</span>
          </div>

          <div className="t-info-item">
            <span className="t-info-item__label">Đội ngũ giảng viên biên soạn</span>
            <span className="t-info-item__value">
              {authorInstructors.length > 0 ? (
                authorInstructors
                  .map((u, idx) => `${u.full_name}${idx === 0 && authorInstructors.length > 1 ? ' (Chính)' : ''}`)
                  .join(', ')
              ) : c.instructor_name ? (
                c.instructor_name
              ) : (
                <span className="t-sub">Chưa cập nhật</span>
              )}
            </span>
          </div>

          <div className="t-info-item">
            <span className="t-info-item__label">Khoa / Đơn vị chủ quản</span>
            <span className="t-info-item__value">
              {c.department_name || <span className="t-sub">Chưa phân đơn vị</span>}
            </span>
          </div>

          <div className="t-info-item">
            <span className="t-info-item__label">Đơn vị phối hợp</span>
            <span className="t-info-item__value">
              {coTeachingDepts.length > 0 ? (
                coTeachingDepts.join(', ')
              ) : (
                <span className="t-sub">Chưa có</span>
              )}
            </span>
          </div>

          {teachingList.length > 0 && (
            <div className="t-info-item t-info-item--full">
              <span className="t-info-item__label">Giảng viên đứng lớp</span>
              <span className="t-info-item__value">
                {teachingList
                  .map((u) => u.full_name)
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </div>
          )}

          <div className="t-info-item">
            <span className="t-info-item__label">Đối tượng học</span>
            <span className="t-info-item__value t-info-item__value--prose">
              {c.target_audience || <span className="t-sub">Chưa cập nhật</span>}
            </span>
          </div>

          <div className="t-info-item">
            <span className="t-info-item__label">Mô tả / Mục tiêu học tập</span>
            <span className="t-info-item__value t-info-item__value--prose">
              {c.description || <span className="t-sub">Chưa cập nhật</span>}
            </span>
          </div>
        </div>

        <div className="t-info-section">
          <div className="t-info-section__head">
            <h3 className="t-info-section__title">Thời lượng, loại phòng học &amp; học phí</h3>
            {profile && isDraftEditable && (
              editing ? (
                <div className="t-actions">
                  <Btn small variant="ghost" disabled={saving} onClick={handleCancel}>
                    Hủy
                  </Btn>
                  <Btn small variant="primary" loading={saving} onClick={() => saveProfile()}>
                    Lưu thông tin
                  </Btn>
                </div>
              ) : (
                <Btn small variant="ghost" icon={<IconPencil size={14} />} onClick={() => setEditing(true)}>
                  Sửa thông tin
                </Btn>
              )
            )}
          </div>

          {profileLoading && !profile ? (
            <Loading rows={2} />
          ) : profileError || !profile ? (
            <ErrorState error={profileError} onRetry={onRetryProfile} />
          ) : editing ? (
            <form onSubmit={saveProfile} className="t-info-grid t-info-grid--3">
              <label className="t-info-item">
                <span className="t-info-item__label">Số tiết Lý thuyết</span>
                <NumberInput
                  className="t-input tabular-nums"
                  min={0}
                  max={500}
                  value={theoryPeriods}
                  onChange={(e) => setTheoryPeriods(Number(e.target.value))}
                />
              </label>

              <label className="t-info-item">
                <span className="t-info-item__label">Số tiết Thực hành</span>
                <NumberInput
                  className="t-input tabular-nums"
                  min={0}
                  max={500}
                  value={practicePeriods}
                  onChange={(e) => setPracticePeriods(Number(e.target.value))}
                />
              </label>

              <label className="t-info-item">
                <span className="t-info-item__label">Số tiết Tự học</span>
                <NumberInput
                  className="t-input tabular-nums"
                  min={0}
                  max={500}
                  value={selfStudyPeriods}
                  onChange={(e) => setSelfStudyPeriods(Number(e.target.value))}
                />
              </label>

              <label className="t-info-item">
                <span className="t-info-item__label">Số phút / 1 tiết chuẩn (Tổng {totalAllPeriods} tiết)</span>
                <NumberInput
                  className="t-input tabular-nums"
                  min={15}
                  max={120}
                  value={minsPerPeriod}
                  onChange={(e) => setMinsPerPeriod(Number(e.target.value))}
                />
              </label>

              <label className="t-info-item">
                <span className="t-info-item__label">Học phí tham khảo (VNĐ)</span>
                <input
                  className="t-input tabular-nums"
                  type="text"
                  inputMode="numeric"
                  value={formatVndInput(tuitionFee)}
                  onChange={(e) => setTuitionFee(parseVndInput(e.target.value))}
                  placeholder="VD: 1.500.000"
                />
              </label>

              <div className="t-info-item">
                <span className="t-info-item__label">Loại phòng học yêu cầu</span>
                <MultiSearchSelect
                  values={roomTypes}
                  onChange={(vals) => setRoomTypes(vals as RoomType[])}
                  options={ROOM_OPTIONS.map((rt) => ({ value: rt, label: label('roomType', rt) }))}
                  searchable={false}
                  placeholder="Chọn loại phòng học"
                  ariaLabel="Loại phòng học yêu cầu"
                />
              </div>
            </form>
          ) : (
            <div className="t-info-grid t-info-grid--3">
              <div className="t-info-item">
                <span className="t-info-item__label">Số tiết Lý thuyết</span>
                <span className="t-info-item__value t-info-item__value--slot tabular-nums">
                  {theoryPeriods} tiết
                </span>
              </div>

              <div className="t-info-item">
                <span className="t-info-item__label">Số tiết Thực hành</span>
                <span className="t-info-item__value t-info-item__value--slot tabular-nums">
                  {practicePeriods} tiết
                </span>
              </div>

              <div className="t-info-item">
                <span className="t-info-item__label">Số tiết Tự học</span>
                <span className="t-info-item__value t-info-item__value--slot tabular-nums">
                  {selfStudyPeriods} tiết
                </span>
              </div>

              <div className="t-info-item">
                <span className="t-info-item__label">Số phút / 1 tiết chuẩn</span>
                <span className="t-info-item__value t-info-item__value--slot tabular-nums">
                  {minsPerPeriod} phút · Tổng {totalAllPeriods} tiết
                </span>
              </div>

              <div className="t-info-item">
                <span className="t-info-item__label">Học phí tham khảo (VNĐ)</span>
                <span className="t-info-item__value t-info-item__value--slot tabular-nums">
                  {tuitionFee > 0 ? fmtMoney(tuitionFee) : <span className="t-sub">Chưa cập nhật</span>}
                </span>
              </div>

              <div className="t-info-item">
                <span className="t-info-item__label">Loại phòng học yêu cầu</span>
                <span className="t-info-item__value t-info-item__value--slot">
                  {roomTypeSummary}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
};
