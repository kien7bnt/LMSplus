/**
 * Chi tiết Khung chương trình (Curriculum Detail) & quản lý lộ trình môn học theo chuẩn Trenning × EduDigital.
 */
import React, { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import { masterApi } from '../../api';
import {
  ActionMenu,
  Badge,
  Btn,
  ConfirmDialog,
  ErrorState,
  Loading,
  PageHeader,
  Tabs,
  errMsg,
  useAsync,
  useToast,
} from '../../ui';
import { CohortInitializeWizardModal } from './CohortInitializeWizardModal';
import { CurriculumFormModal } from './CurriculumFormModal';
import { CurriculumAuditTab } from './tab/CurriculumAuditTab';
import { CurriculumCohortsTab } from './tab/CurriculumCohortsTab';
import { CurriculumLifecycleTab } from './tab/CurriculumLifecycleTab';
import { CurriculumOutcomesTab } from './tab/CurriculumOutcomesTab';
import { CurriculumOverviewSubTab, CurriculumOverviewTab } from './tab/CurriculumOverviewTab';
import { CurriculumRoadmapTab } from './tab/CurriculumRoadmapTab';
import { CurriculumSessionsTab } from './tab/CurriculumSessionsTab';
import { IconEdit, IconPlus, IconRocket, IconTrash } from '../../components/Icons';

type TopTab = 'overview' | 'outcomes' | 'roadmap' | 'sessions' | 'cohorts' | 'lifecycle' | 'audit';

const TOP_TAB_LABELS: Record<TopTab, string> = {
  overview: 'Tổng quan',
  outcomes: 'Chuẩn đầu ra',
  roadmap: 'Lộ trình giai đoạn',
  sessions: 'Chia buổi học',
  cohorts: 'Khóa học áp dụng',
  lifecycle: 'Phiên bản & Ban hành',
  audit: 'Lịch sử thay đổi',
};

const OVERVIEW_SUB_LABELS: Record<CurriculumOverviewSubTab, string> = {
  general: 'Thông tin chung',
  tuition: 'Dịch vụ & Học phí',
  graduation: 'Điều kiện tốt nghiệp',
};

const CURRICULUM_TABS: Array<{ id: TopTab; label: string }> = [
  { id: 'overview', label: TOP_TAB_LABELS.overview },
  { id: 'outcomes', label: TOP_TAB_LABELS.outcomes },
  { id: 'roadmap', label: TOP_TAB_LABELS.roadmap },
  { id: 'sessions', label: TOP_TAB_LABELS.sessions },
  { id: 'cohorts', label: TOP_TAB_LABELS.cohorts },
  { id: 'lifecycle', label: TOP_TAB_LABELS.lifecycle },
  { id: 'audit', label: TOP_TAB_LABELS.audit },
];

function resolveCurriculumTab(raw: string | null): TopTab {
  if (raw === 'outcomes' || raw === 'plo-matrix') return 'outcomes';
  if (raw === 'roadmap' || raw === 'structure') return 'roadmap';
  if (raw === 'sessions') return 'sessions';
  if (raw === 'cohorts') return 'cohorts';
  if (raw === 'lifecycle') return 'lifecycle';
  if (raw === 'audit') return 'audit';
  return 'overview';
}

function resolveOverviewSubTab(raw: string | null): CurriculumOverviewSubTab {
  if (raw === 'tuition' || raw === 'graduation') return raw;
  return 'general';
}

export const CurriculumDetailPage: React.FC = () => {
  const { curriculumId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });

  const detail = useAsync(() => masterApi.getCurriculum(curriculumId), [curriculumId]);
  const topTab = resolveCurriculumTab(sp.get('tab'));
  const overviewSubTab = resolveOverviewSubTab(sp.get('sub'));
  const [sessionsDefaultCourseId, setSessionsDefaultCourseId] = useState<string>('');

  useBreadcrumbTrail(
    (() => {
      if (!detail.data) return [];
      const base = [{ label: detail.data.code, to: `/teaching/curricula/${curriculumId}` }];
      if (topTab === 'overview' && overviewSubTab !== 'general') {
        return [
          ...base,
          { label: TOP_TAB_LABELS.overview, to: `/teaching/curricula/${curriculumId}?tab=overview` },
          { label: OVERVIEW_SUB_LABELS[overviewSubTab] },
        ];
      }
      return [...base, { label: TOP_TAB_LABELS[topTab] }];
    })()
  );

  const setTopTab = (nextTab: TopTab) => {
    const next = new URLSearchParams(sp);
    if (nextTab === 'overview') next.delete('tab');
    else next.set('tab', nextTab);
    if (nextTab !== 'overview') next.delete('sub');
    setSp(next, { replace: true });
  };

  const setOverviewSubTab = (nextSub: CurriculumOverviewSubTab) => {
    const next = new URLSearchParams(sp);
    next.set('tab', 'overview');
    if (nextSub === 'general') next.delete('sub');
    else next.set('sub', nextSub);
    setSp(next, { replace: true });
  };

  const [editingInfo, setEditingInfo] = useState(false);
  const [openingWizard, setOpeningWizard] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [creatingDraft, setCreatingDraft] = useState(false);

  if (detail.loading) return <div className="t-page"><Loading rows={6} /></div>;
  if (detail.error) return <div className="t-page"><ErrorState error={detail.error} onRetry={detail.reload} /></div>;
  const c = detail.data!;
  const effLifecycle = c.lifecycle_status || (c.status === 'ACTIVE' ? 'PUBLISHED' : c.status === 'ARCHIVED' ? 'DEPRECATED' : 'DRAFT');
  const isEditable = effLifecycle === 'DRAFT';
  const canEdit = c.capabilities.can_manage && isEditable;
  const canDelete = c.capabilities.can_manage && isEditable && c.cohorts.length === 0;
  const durationLabel = c.standard_duration_text?.trim() || '—';

  const handleStartNewDraft = async () => {
    setCreatingDraft(true);
    try {
      const r = await masterApi.transitionCurriculumLifecycle(c.id, { action: 'START_NEW_VERSION' });
      push(
        'Đã tạo phiên bản nháp mới',
        `Phiên bản ${r.version || ''} sẵn sàng chỉnh sửa; các khóa cũ giữ nguyên snapshot đã ban hành.`,
        'success'
      );
      detail.reload();
    } catch (ex) {
      push('Không thể tạo phiên bản nháp', errMsg(ex), 'error');
    } finally {
      setCreatingDraft(false);
    }
  };

  const overflowActions = [
    ...(canEdit
      ? [
          {
            id: 'edit-info',
            label: 'Sửa tên & mô tả khung',
            icon: <IconEdit size={15} />,
            onClick: () => setEditingInfo(true),
          },
        ]
      : []),
    ...(c.capabilities.can_manage && effLifecycle === 'PUBLISHED'
      ? [
          {
            id: 'new-version',
            label: creatingDraft ? 'Đang mở bản nháp...' : 'Mở phiên bản nháp mới',
            icon: <IconPlus size={15} />,
            disabled: creatingDraft,
            onClick: handleStartNewDraft,
          },
        ]
      : []),
    ...(c.capabilities.can_manage
      ? [
          {
            id: 'delete-curriculum',
            label: 'Xóa khung chương trình',
            icon: <IconTrash size={15} />,
            tone: 'danger' as const,
            disabled: !canDelete,
            title: canDelete
              ? 'Xóa khung chương trình'
              : !isEditable
                ? 'Chỉ xóa được ở trạng thái Bản nháp'
                : 'Không thể xóa khung đang được khóa học sử dụng',
            onClick: () => setDeleteOpen(true),
          },
        ]
      : []),
  ];

  return (
    <div className="t-page">
      <PageHeader
        title={c.title}
        subtitle={
          <span className="t-course-hero__meta">
            <span>{c.code}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Thời lượng đào tạo: {durationLabel}</span>
            <span aria-hidden="true">·</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Badge kind="curriculumLifecycleStatus" value={effLifecycle} />
            </span>
          </span>
        }
        actions={
          <>
            {c.capabilities.can_manage && effLifecycle === 'PUBLISHED' && (
              <Btn
                variant="primary"
                onClick={() => setOpeningWizard(true)}
                icon={<IconRocket size={15} />}
                title="Mở lớp khóa học từ khung chương trình này"
              >
                Mở khóa học
              </Btn>
            )}
            <ActionMenu items={overflowActions} />
          </>
        }
      />

      {!isEditable && (
        <div className="m-semantic-notice" data-tone={effLifecycle === 'PENDING_APPROVAL' ? 'warning' : 'info'} role="status">
          <div>
            <strong>
              {effLifecycle === 'PENDING_APPROVAL'
                ? 'Khung chương trình có thể chỉnh sửa và ban hành trực tiếp theo quyền biên tập.'
                : effLifecycle === 'PUBLISHED'
                  ? 'Khung chương trình đã ban hành bất biến (bảo vệ snapshot của các lớp khóa học).'
                  : 'Khung chương trình đã ngừng áp dụng.'}
            </strong>{' '}
            {effLifecycle === 'PUBLISHED' && 'Khi cần cập nhật chương trình, vui lòng mở phiên bản nháp mới thay vì sửa trực tiếp.'}
            {effLifecycle === 'PENDING_APPROVAL' && 'Người có thẩm quyền có thể phê duyệt ban hành hoặc trả về bản nháp trong tab "Phiên bản & Ban hành".'}
          </div>
        </div>
      )}

      <Tabs
        active={topTab}
        onChange={(id) => setTopTab(id as TopTab)}
        tabs={CURRICULUM_TABS}
      />

      {topTab === 'overview' && (
        <CurriculumOverviewTab
          curriculumId={c.id}
          activeSubTab={overviewSubTab}
          onSubTabChange={setOverviewSubTab}
          onChanged={detail.reload}
        />
      )}

      {topTab === 'outcomes' && (
        <CurriculumOutcomesTab curriculumId={c.id} onChanged={detail.reload} />
      )}

      {topTab === 'roadmap' && (
        <CurriculumRoadmapTab
          curriculum={c}
          onChanged={detail.reload}
          onOpenSessionsForCourse={(courseId) => {
            setSessionsDefaultCourseId(courseId);
            const next = new URLSearchParams(sp);
            next.set('tab', 'sessions');
            next.delete('sub');
            setSp(next, { replace: true });
          }}
        />
      )}

      {topTab === 'sessions' && (
        <CurriculumSessionsTab
          curriculumId={c.id}
          defaultCourseId={sessionsDefaultCourseId}
          onChanged={detail.reload}
        />
      )}

      {topTab === 'cohorts' && (
        <CurriculumCohortsTab cohorts={c.cohorts} />
      )}

      {topTab === 'lifecycle' && (
        <CurriculumLifecycleTab curriculumId={c.id} onChanged={detail.reload} />
      )}

      {topTab === 'audit' && (
        <CurriculumAuditTab auditLogs={c.audit_logs} />
      )}

      {editingInfo && (
        <CurriculumFormModal
          curr={c}
          onClose={() => setEditingInfo(false)}
          onSaved={() => {
            setEditingInfo(false);
            push('Đã cập nhật khung chương trình', '', 'success');
            detail.reload();
          }}
        />
      )}

      {openingWizard && (
        <CohortInitializeWizardModal
          defaultCurriculumId={c.id}
          onClose={() => setOpeningWizard(false)}
          onInitialized={() => {
            setOpeningWizard(false);
            detail.reload();
          }}
        />
      )}

      {deleteOpen && (
        <ConfirmDialog
          title={`Xóa khung chương trình "${c.title}"?`}
          message="Khung chương trình chưa gắn khóa học nào sẽ bị xóa vĩnh viễn."
          confirmLabel="Xóa khung CT"
          danger
          onCancel={() => setDeleteOpen(false)}
          onConfirm={async () => {
            try {
              await masterApi.deleteCurriculum(c.id);
              setDeleteOpen(false);
              push('Đã xóa khung chương trình', `${c.code} · ${c.title}`, 'info');
              navigate('/teaching/curricula');
            } catch (ex) {
              setDeleteOpen(false);
              push('Không xóa được khung chương trình', errMsg(ex), 'error');
            }
          }}
        />
      )}
    </div>
  );
};
