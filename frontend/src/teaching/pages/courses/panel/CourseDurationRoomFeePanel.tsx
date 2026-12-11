import React, { useEffect, useState } from 'react';
import { CourseTrainingProfile, RoomType, masterApi } from '../../../api';
import { MultiSearchSelect } from '../../../components/SearchableSelect';
import { Btn, Card, Field, errMsg, label, useToast } from '../../../ui';

const ROOM_OPTIONS: RoomType[] = ['THEORY_ROOM', 'COMPUTER_LAB', 'ONLINE'];

const formatVndInput = (val: number): string => {
  if (!Number.isFinite(val) || val <= 0) return '';
  return String(Math.round(val)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseVndInput = (raw: string): number => {
  const digits = raw.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

export const CourseDurationRoomFeePanel: React.FC<{
  courseId: string;
  profile: CourseTrainingProfile;
  isDraftEditable: boolean;
  onSaved: () => void;
}> = ({ courseId, profile, isDraftEditable, onSaved }) => {
  const toast = useToast();
  const [tuitionFee, setTuitionFee] = useState(0);
  const [theoryPeriods, setTheoryPeriods] = useState(15);
  const [practicePeriods, setPracticePeriods] = useState(15);
  const [selfStudyPeriods, setSelfStudyPeriods] = useState(15);
  const [minsPerPeriod, setMinsPerPeriod] = useState(45);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>(['THEORY_ROOM']);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const c = profile.course;
    setTuitionFee(c.reference_tuition_fee || 0);
    setTheoryPeriods(c.theory_periods ?? 15);
    setPracticePeriods(c.practice_periods ?? 15);
    setSelfStudyPeriods(c.self_study_periods ?? 15);
    setMinsPerPeriod(c.minutes_per_period || 45);
    setRoomTypes(
      Array.isArray(c.required_room_types) && c.required_room_types.length > 0
        ? c.required_room_types
        : [c.required_room_type || 'THEORY_ROOM']
    );
  }, [profile]);

  const totalAllPeriods = Number(theoryPeriods || 0) + Number(practicePeriods || 0) + Number(selfStudyPeriods || 0);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanRoomTypes: RoomType[] = roomTypes.length > 0 ? roomTypes : ['THEORY_ROOM'];
      const c = profile.course;
      const r = await masterApi.saveCourseTrainingProfile(courseId, {
        reference_tuition_fee: tuitionFee,
        theory_periods: theoryPeriods,
        practice_periods: practicePeriods,
        self_study_periods: selfStudyPeriods,
        minutes_per_period: minsPerPeriod,
        required_room_type: cleanRoomTypes[0],
        required_room_types: cleanRoomTypes,
        grading_scale: c.grading_scale || 10,
        pass_score: c.pass_score ?? 5,
        exam_conditions: c.exam_conditions || {},
      });
      toast({
        tone: 'success',
        title: 'Đã lưu thông tin đào tạo môn học',
        detail: `Phiên bản hiện tại: ${r.version_code} (${label('lifecycleStatus', r.lifecycle_status)})`,
      });
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu thông tin đào tạo', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title="Thông tin thời lượng, loại phòng học"
      actions={
        isDraftEditable && (
          <Btn small variant="primary" loading={saving} onClick={saveProfile}>
            Lưu thông tin
          </Btn>
        )
      }
    >
      <form onSubmit={saveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div className="t-form-grid">
          <Field label="Học phí tham khảo (VNĐ)" hint="Dùng để tính tổng học phí mặc định của Khung chương trình">
            <input
              className="t-input tabular-nums"
              type="text"
              inputMode="numeric"
              value={formatVndInput(tuitionFee)}
              onChange={(e) => setTuitionFee(parseVndInput(e.target.value))}
              placeholder="VD: 1.500.000"
              disabled={!isDraftEditable}
            />
          </Field>
          <Field label="Số phút / 1 tiết chuẩn" hint={`Tổng quy đổi toàn môn: ${totalAllPeriods} tiết`}>
            <input
              className="t-input tabular-nums"
              type="number"
              min={15}
              max={120}
              value={minsPerPeriod}
              onChange={(e) => setMinsPerPeriod(Number(e.target.value))}
              disabled={!isDraftEditable}
            />
          </Field>
          <Field label="Số tiết Lý thuyết">
            <input
              className="t-input tabular-nums"
              type="number"
              min={0}
              max={500}
              value={theoryPeriods}
              onChange={(e) => setTheoryPeriods(Number(e.target.value))}
              disabled={!isDraftEditable}
            />
          </Field>
          <Field label="Số tiết Thực hành">
            <input
              className="t-input tabular-nums"
              type="number"
              min={0}
              max={500}
              value={practicePeriods}
              onChange={(e) => setPracticePeriods(Number(e.target.value))}
              disabled={!isDraftEditable}
            />
          </Field>
          <Field label="Số tiết Tự học">
            <input
              className="t-input tabular-nums"
              type="number"
              min={0}
              max={500}
              value={selfStudyPeriods}
              onChange={(e) => setSelfStudyPeriods(Number(e.target.value))}
              disabled={!isDraftEditable}
            />
          </Field>
          <Field label="Loại phòng học yêu cầu" hint="Có thể chọn nhiều loại phòng học phù hợp" asDiv>
            <MultiSearchSelect
              values={roomTypes}
              onChange={(vals) => setRoomTypes(vals as RoomType[])}
              options={ROOM_OPTIONS.map((rt) => ({ value: rt, label: label('roomType', rt) }))}
              searchable={false}
              placeholder="Chọn loại phòng học yêu cầu"
              disabled={!isDraftEditable}
              ariaLabel="Loại phòng học yêu cầu"
            />
          </Field>
        </div>
      </form>
    </Card>
  );
};
