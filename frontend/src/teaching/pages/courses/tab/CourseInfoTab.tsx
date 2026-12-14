import React, { useState } from 'react';
import { CourseDetail, masterApi } from '../../../api';
import { IconPlus } from '../../../components/Icons';
import { Btn, ErrorState, Loading, Tabs, errMsg, label, useAsync, useToast } from '../../../ui';
import { CourseAssessmentPanel } from '../panel/CourseAssessmentPanel';
import { CourseDurationRoomFeePanel } from '../panel/CourseDurationRoomFeePanel';
import { CourseGeneralInfoPanel } from '../panel/CourseGeneralInfoPanel';
import { CourseLearningIntelligencePanel } from '../panel/CourseLearningIntelligencePanel';
import { CourseOutcomesPanel } from '../panel/CourseOutcomesPanel';
import { CourseOwnershipPanel } from '../panel/CourseOwnershipPanel';
import { CoursePrerequisitesPanel } from '../panel/CoursePrerequisitesPanel';

export type CourseInfoSubTab = 'general' | 'schedule_fee' | 'ownership' | 'prereq' | 'clo' | 'assessment' | 'learning_intelligence';

const INFO_SUB_TABS: Array<{ id: CourseInfoSubTab; label: string }> = [
  { id: 'general', label: 'Thông tin' },
  { id: 'schedule_fee', label: 'Thời lượng, phòng học, học phí' },
  { id: 'ownership', label: 'Đơn vị chủ quản & Phân quyền liên đơn vị' },
  { id: 'prereq', label: 'Môn tiên quyết' },
  { id: 'clo', label: 'Chuẩn đầu ra' },
  { id: 'assessment', label: 'Đánh giá & Điều kiện' },
  { id: 'learning_intelligence', label: 'Học tập thông minh' },
];

export const CourseInfoTab: React.FC<{
  course: CourseDetail;
  activeSubTab: CourseInfoSubTab;
  onSubTabChange: (tab: CourseInfoSubTab) => void;
  onChanged: () => void;
}> = ({ course, activeSubTab, onSubTabChange, onChanged }) => {
  const toast = useToast();
  const profileReq = useAsync(() => masterApi.getCourseTrainingProfile(course.id), [course.id]);
  const [openingVersion, setOpeningVersion] = useState(false);

  const handleProfileSaved = () => {
    profileReq.reload();
    onChanged();
  };

  const canManage = profileReq.data?.capabilities.can_manage ?? course.capabilities.can_manage;
  const lifecycleStatus = profileReq.data?.course.lifecycle_status || course.lifecycle_status || 'DRAFT';
  const isDraftEditable = canManage && lifecycleStatus === 'DRAFT';

  const openNewDraftVersion = async () => {
    setOpeningVersion(true);
    try {
      const r = await masterApi.transitionCourseLifecycle(course.id, { action: 'START_NEW_VERSION' });
      toast({
        tone: 'success',
        title: 'Đã mở phiên bản biên soạn mới',
        detail: `${r.version_code} (${label('lifecycleStatus', r.lifecycle_status)})`,
      });
      handleProfileSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể mở phiên bản mới', detail: errMsg(ex) });
    } finally {
      setOpeningVersion(false);
    }
  };

  const needsProfile = activeSubTab === 'schedule_fee' || activeSubTab === 'prereq' || activeSubTab === 'assessment';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {canManage && lifecycleStatus !== 'DRAFT' && (
        <div
          className="t-notice"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
        >
          <span>
            {lifecycleStatus === 'PENDING_APPROVAL'
              ? 'Phiên bản đang chờ phê duyệt ban hành — hồ sơ đào tạo và trọng số đầu điểm đang tạm khóa.'
              : lifecycleStatus === 'PUBLISHED'
                ? 'Phiên bản đã ban hành (bất biến để bảo vệ snapshot lớp học). Cần tạo phiên bản nháp mới trước khi chỉnh sửa thông số.'
                : 'Phiên bản này đã ngừng áp dụng và chỉ được phép xem lại.'}
          </span>
          {lifecycleStatus === 'PUBLISHED' && (
            <Btn small variant="primary" loading={openingVersion} onClick={openNewDraftVersion} icon={<IconPlus size={14} />}>
              Mở phiên bản biên soạn mới
            </Btn>
          )}
        </div>
      )}

      <div className="t-subpanel-layout">
        <Tabs
          orientation="vertical"
          active={activeSubTab}
          onChange={(v) => onSubTabChange(v as CourseInfoSubTab)}
          tabs={INFO_SUB_TABS}
        />

        <div className="t-subpanel-content">
          {activeSubTab === 'general' && <CourseGeneralInfoPanel course={course} />}

          {activeSubTab === 'ownership' && <CourseOwnershipPanel courseId={course.id} onChanged={handleProfileSaved} />}

          {activeSubTab === 'clo' && <CourseOutcomesPanel courseId={course.id} onChanged={handleProfileSaved} />}

          {activeSubTab === 'learning_intelligence' && (
            <CourseLearningIntelligencePanel courseId={course.id} canEdit={canManage} onChanged={handleProfileSaved} />
          )}

          {needsProfile && (
            profileReq.loading && !profileReq.data ? (
              <Loading rows={5} />
            ) : profileReq.error || !profileReq.data ? (
              <ErrorState error={profileReq.error} onRetry={profileReq.reload} />
            ) : (
              <>
                {activeSubTab === 'schedule_fee' && (
                  <CourseDurationRoomFeePanel
                    courseId={course.id}
                    profile={profileReq.data}
                    isDraftEditable={isDraftEditable}
                    onSaved={handleProfileSaved}
                  />
                )}
                {activeSubTab === 'prereq' && (
                  <CoursePrerequisitesPanel
                    courseId={course.id}
                    profile={profileReq.data}
                    isDraftEditable={isDraftEditable}
                    onSaved={handleProfileSaved}
                  />
                )}
                {activeSubTab === 'assessment' && (
                  <CourseAssessmentPanel
                    courseId={course.id}
                    profile={profileReq.data}
                    isDraftEditable={isDraftEditable}
                    onSaved={handleProfileSaved}
                  />
                )}
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
};
