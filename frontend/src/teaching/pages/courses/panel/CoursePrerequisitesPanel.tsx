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
      <p className="t-sub" style={{ marginTop: 0 }}>
        Chọn các môn học viên bắt buộc phải hoàn thành trước khi học môn này. Khi xếp vào Khung chương trình, hệ thống sẽ tự động cảnh báo nếu môn tiên quyết thiếu hoặc xếp sau môn này.
      </p>
      {profile.candidate_courses.length === 0 ? (
        <EmptyState title="Chưa có môn học khác trong hệ thống để chọn làm tiên quyết" />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
          {profile.candidate_courses.map((cand) => {
            const checked = prereqIds.includes(cand.id);
            return (
              <label
                key={cand.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '10px 12px',
                  minHeight: 36,
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${checked ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
                  backgroundColor: checked ? 'var(--brand-tint)' : 'var(--bg-surface)',
                  cursor: isDraftEditable ? 'pointer' : 'default',
                }}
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
                  <strong style={{ display: 'block', fontSize: 13 }}>{cand.code} — {cand.title}</strong>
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
