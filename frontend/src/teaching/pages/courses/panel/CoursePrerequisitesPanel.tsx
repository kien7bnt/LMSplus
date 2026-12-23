import React, { useEffect, useState } from 'react';
import { CourseTrainingProfile, masterApi } from '../../../api';
import { Btn, Card, EmptyState, errMsg, label, useToast } from '../../../ui';

export const CoursePrerequisitesPanel: React.FC<{
  courseId: string;
  profile: CourseTrainingProfile;
  isDraftEditable: boolean;
  onSaved: () => void;
}> = ({ courseId, profile, isDraftEditable, onSaved }) => {
  const toast = useToast();
  const [prereqIds, setPrereqIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPrereqIds(profile.prerequisites.map((p) => p.prerequisite_course_id));
  }, [profile]);

  const savePrereqs = async () => {
    setSaving(true);
    try {
      await masterApi.saveCoursePrerequisites(courseId, prereqIds);
      toast({ tone: 'success', title: 'Đã cập nhật môn tiên quyết' });
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu môn tiên quyết', detail: errMsg(ex) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title="Môn tiên quyết (Kiểm tra tự động chống vòng lặp phụ thuộc)"
      actions={
        isDraftEditable && (
          <Btn small variant="primary" loading={saving} onClick={savePrereqs}>
            Lưu môn tiên quyết
          </Btn>
        )
      }
    >
      {profile.candidate_courses.length === 0 ? (
        <EmptyState title="Chưa có môn học khác trong hệ thống để chọn làm tiên quyết" />
      ) : (
        <div className="t-course-tile-grid">
          {profile.candidate_courses.map((cand) => {
            const checked = prereqIds.includes(cand.id);
            return (
              <label
                key={cand.id}
                className={`t-course-tile${checked ? ' is-active' : ''}${isDraftEditable ? ' is-clickable' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!isDraftEditable}
                  onChange={(e) =>
                    setPrereqIds((prev) => (e.target.checked ? [...prev, cand.id] : prev.filter((x) => x !== cand.id)))
                  }
                />
                <div style={{ minWidth: 0 }}>
                  <strong className="t-course-tile__title tabular-nums">{cand.code} - {cand.title}</strong>
                  <span className="t-sub" style={{ margin: 0 }}>{label('lifecycleStatus', cand.lifecycle_status)}</span>
                </div>
              </label>
            );
          })}
        </div>
      )}
    </Card>
  );
};
