/**
 * Chi tiết Khung chương trình (Curriculum Detail) & quản lý lộ trình môn học theo chuẩn Trenning × EduDigital.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import {
  Course,
  CurriculumDetail,
  CurriculumSubjectItem,
  masterApi,
  teachingApi,
} from '../../api';
import {
  ActionMenu,
  Badge,
  Btn,
  Card,
  CodeChip,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
  SegmentedControl,
  Tabs,
  TwoPanePickerModal,
  ConfirmDialog,
  errMsg,
  fmtDate,
  fmtDateTime,
  useAsync,
  useToast,
} from '../../ui';
import { CohortInitializeWizardModal, CurriculumBlueprintWorkspace } from './CurriculumBlueprintPanels';
import { CurriculumFormModal } from './CurriculumFormModal';
import { CurriculumOutcomesPanel } from './CurriculumOutcomesPanel';
import { IconEdit, IconEye, IconPlus, IconRocket } from '../../components/Icons';
import { SearchableSelect, SelectOption } from '../../components/SearchableSelect';

type TopTab = 'roadmap' | 'overview' | 'plo-matrix' | 'governance';
type RoadmapSub = 'timeline' | 'sessions';
type GovernanceSub = 'cohorts' | 'lifecycle' | 'audit';

const TOP_TAB_LABELS: Record<TopTab, string> = {
  roadmap: 'Lộ trình & Môn học',
  overview: 'Tổng quan & Học phí',
  'plo-matrix': 'Chuẩn đầu ra',
  governance: 'Khóa áp dụng & Phiên bản',
};

function resolveCurriculumTab(raw: string | null): {
  topTab: TopTab;
  roadmapSub: RoadmapSub;
  govSub: GovernanceSub;
} {
  if (raw === 'overview') return { topTab: 'overview', roadmapSub: 'timeline', govSub: 'cohorts' };
  if (raw === 'plo-matrix' || raw === 'outcomes') return { topTab: 'plo-matrix', roadmapSub: 'timeline', govSub: 'cohorts' };
  if (raw === 'sessions') return { topTab: 'roadmap', roadmapSub: 'sessions', govSub: 'cohorts' };
  if (raw === 'cohorts') return { topTab: 'governance', roadmapSub: 'timeline', govSub: 'cohorts' };
  if (raw === 'lifecycle') return { topTab: 'governance', roadmapSub: 'timeline', govSub: 'lifecycle' };
  if (raw === 'audit') return { topTab: 'governance', roadmapSub: 'timeline', govSub: 'audit' };
  return { topTab: 'roadmap', roadmapSub: 'timeline', govSub: 'cohorts' };
}

export const CurriculumDetailPage: React.FC = () => {
  const { curriculumId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });

  const detail = useAsync(() => masterApi.getCurriculum(curriculumId), [curriculumId]);
  const rawTab = sp.get('tab');
  const { topTab, roadmapSub: urlRoadmapSub, govSub: urlGovSub } = resolveCurriculumTab(rawTab);
  const [localRoadmapSub, setLocalRoadmapSub] = useState<RoadmapSub>(urlRoadmapSub);
  const [localGovSub, setLocalGovSub] = useState<GovernanceSub>(urlGovSub);
  const [sessionsDefaultCourseId, setSessionsDefaultCourseId] = useState<string>('');

  useEffect(() => {
    setLocalRoadmapSub(urlRoadmapSub);
  }, [urlRoadmapSub]);

  useEffect(() => {
    setLocalGovSub(urlGovSub);
  }, [urlGovSub]);

  const roadmapSub = rawTab === 'sessions' ? 'sessions' : localRoadmapSub;
  const govSub = rawTab === 'lifecycle' ? 'lifecycle' : rawTab === 'audit' ? 'audit' : rawTab === 'cohorts' ? 'cohorts' : localGovSub;

  useBreadcrumbTrail(
    detail.data
      ? [
          { label: detail.data.code, to: `/teaching/curricula/${curriculumId}` },
          { label: TOP_TAB_LABELS[topTab] },
        ]
      : []
  );

  const setTopTab = (nextTab: TopTab) => {
    const next = new URLSearchParams(sp);
    if (nextTab === 'roadmap') next.delete('tab');
    else if (nextTab === 'governance') next.set('tab', govSub);
    else next.set('tab', nextTab);
    setSp(next, { replace: true });
  };

  const [editingInfo, setEditingInfo] = useState(false);
  const [addingSubjectStageId, setAddingSubjectStageId] = useState<string | null>(null);
  const [editingSubject, setEditingSubject] = useState<CurriculumSubjectItem | null>(null);
  const [openingWizard, setOpeningWizard] = useState(false);
  const [removingItem, setRemovingItem] = useState<{ id: string; title: string } | null>(null);
  const [creatingDraft, setCreatingDraft] = useState(false);

  if (detail.loading) return <div className="t-page"><Loading rows={6} /></div>;
  if (detail.error) return <div className="t-page"><ErrorState error={detail.error} onRetry={detail.reload} /></div>;
  const c = detail.data!;
  const effLifecycle = c.lifecycle_status || (c.status === 'ACTIVE' ? 'PUBLISHED' : c.status === 'ARCHIVED' ? 'DEPRECATED' : 'DRAFT');
  const isEditable = effLifecycle === 'DRAFT';
  const canEdit = c.capabilities.can_manage && isEditable;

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
  ];

  return (
    <div className="t-page">
      <PageHeader
        title={
          <span className="t-title-inline">
            {c.title}
            <Badge kind="curriculumLifecycleStatus" value={effLifecycle} />
            <CodeChip>{c.code}</CodeChip>
            <span className="t-version-pill tabular-nums">{c.version || 'v2026.1'}</span>
          </span>
        }
        subtitle={`Quản lý lộ trình học tập · ${c.subjects.length} môn học · ${c.cohorts.length} khóa học đang áp dụng`}
        actions={
          <>
            {canEdit && (
              <Btn variant="primary" onClick={() => setAddingSubjectStageId('')} icon={<IconPlus size={16} />} title="Chọn môn học vào khung chương trình">
                Thêm môn
              </Btn>
            )}
            {c.capabilities.can_manage && effLifecycle === 'PUBLISHED' && (
              <Btn variant="primary" onClick={() => setOpeningWizard(true)} icon={<IconRocket size={15} />} title="Mở lớp khóa học từ khung chương trình này">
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
                ? 'Khung chương trình đang chờ phê duyệt ban hành (tạm khóa chỉnh sửa).'
                : effLifecycle === 'PUBLISHED'
                  ? 'Khung chương trình đã ban hành bất biến (bảo vệ snapshot của các lớp khóa học).'
                  : 'Khung chương trình đã ngừng áp dụng.'}
            </strong>{' '}
            {effLifecycle === 'PUBLISHED' && 'Khi cần cập nhật chương trình, vui lòng mở phiên bản nháp mới thay vì sửa trực tiếp.'}
            {effLifecycle === 'PENDING_APPROVAL' && 'Người có thẩm quyền có thể phê duyệt ban hành hoặc trả về bản nháp trong mục "Khóa áp dụng & Phiên bản".'}
          </div>
        </div>
      )}

      <Tabs
        active={topTab}
        onChange={(id) => setTopTab(id as TopTab)}
        tabs={[
          { id: 'roadmap', label: 'Lộ trình & Môn học', badge: c.subjects.length },
          { id: 'overview', label: 'Tổng quan & Học phí' },
          { id: 'plo-matrix', label: 'Chuẩn đầu ra' },
          { id: 'governance', label: 'Khóa áp dụng & Phiên bản', badge: c.cohorts.length },
        ]}
      />

      {topTab === 'roadmap' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <SegmentedControl
              ariaLabel="Chế độ xây dựng lộ trình"
              value={roadmapSub}
              onChange={(next) => {
                setLocalRoadmapSub(next);
                const p = new URLSearchParams(sp);
                if (next === 'sessions') p.set('tab', 'sessions');
                else p.delete('tab');
                setSp(p, { replace: true });
              }}
              options={[
                { value: 'timeline', label: 'Trục lộ trình & Giai đoạn', count: c.subjects.length },
                { value: 'sessions', label: 'Chia buổi học theo môn' },
              ]}
            />
          </div>

          {roadmapSub === 'timeline' ? (
            <CurriculumBlueprintWorkspace
              curriculumId={c.id}
              section="structure"
              onChanged={detail.reload}
              onOpenAddSubject={(stageId) => setAddingSubjectStageId(stageId || '')}
              onEditSubjectItem={(subjectId) => {
                const found = c.subjects.find((s) => s.id === subjectId);
                if (found) setEditingSubject(found);
              }}
              onRemoveSubjectItem={(subjectId, title) => setRemovingItem({ id: subjectId, title })}
              onOpenSessionsForCourse={(courseId) => {
                setSessionsDefaultCourseId(courseId);
                setLocalRoadmapSub('sessions');
                const p = new URLSearchParams(sp);
                p.set('tab', 'sessions');
                setSp(p, { replace: true });
              }}
            />
          ) : (
            <CurriculumBlueprintWorkspace
              curriculumId={c.id}
              section="sessions"
              defaultCourseId={sessionsDefaultCourseId}
              onChanged={detail.reload}
            />
          )}
        </div>
      )}

      {topTab === 'overview' && (
        <CurriculumBlueprintWorkspace
          curriculumId={c.id}
          section="overview"
          onChanged={detail.reload}
        />
      )}

      {topTab === 'plo-matrix' && (
        <CurriculumOutcomesPanel curriculumId={c.id} onChanged={detail.reload} />
      )}

      {topTab === 'governance' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <SegmentedControl
              ariaLabel="Chế độ quản trị khung chương trình"
              value={govSub}
              onChange={(next) => {
                setLocalGovSub(next);
                const p = new URLSearchParams(sp);
                p.set('tab', next);
                setSp(p, { replace: true });
              }}
              options={[
                { value: 'cohorts', label: 'Khóa học áp dụng', count: c.cohorts.length },
                { value: 'lifecycle', label: 'Phiên bản & Ban hành' },
                { value: 'audit', label: 'Lịch sử thay đổi', count: c.audit_logs.length },
              ]}
            />
          </div>

          {govSub === 'cohorts' && (
            <Card
              title="Các Khóa học đang áp dụng khung chương trình này"
              actions={<Link className="t-btn t-btn--secondary t-btn--small" to="/teaching/cohorts">Quản lý khóa học</Link>}
            >
              {c.cohorts.length === 0 ? (
                <EmptyState title="Chưa có khóa học nào" text="Tạo một khóa học mới từ mục Khóa học và chọn khung chương trình này." />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th className="t-code-col">Mã khóa</th>
                        <th>Tên khóa học</th>
                        <th>Niên khóa / Kỳ</th>
                        <th className="t-num-col">Học viên</th>
                        <th className="t-num-col">Số môn</th>
                        <th>Trạng thái</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.cohorts.map((ch) => (
                        <tr key={ch.id}>
                          <td className="t-code-col">{ch.code}</td>
                          <td><Link to={`/teaching/cohorts/${ch.id}`} className="t-row-link"><strong>{ch.title}</strong></Link></td>
                          <td className="tabular-nums">{[ch.academic_year, ch.semester].filter(Boolean).join(' · ') || '—'}</td>
                          <td className="t-num-col tabular-nums">{ch.active_students_count}</td>
                          <td className="t-num-col tabular-nums">{ch.subject_classes_count}</td>
                          <td><Badge kind="cohort" value={ch.status} /></td>
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
                              <Link
                                to={`/teaching/cohorts/${ch.id}`}
                                className="t-icon-action"
                                aria-label={`Xem chi tiết khóa học ${ch.title}`}
                                title="Xem chi tiết khóa học"
                              >
                                <IconEye size={15} />
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {govSub === 'lifecycle' && (
            <CurriculumBlueprintWorkspace
              curriculumId={c.id}
              section="lifecycle"
              onChanged={detail.reload}
            />
          )}

          {govSub === 'audit' && (
            <Card title="Nhật ký chỉnh sửa khung chương trình">
              {c.audit_logs.length === 0 ? (
                <EmptyState title="Chưa có nhật ký thay đổi" />
              ) : (
                <ul className="t-list">
                  {c.audit_logs.map((log) => (
                    <li key={log.id} className="t-list-item">
                      <div>
                        <strong>{log.action}</strong>
                        <div className="t-muted t-small">Thực hiện bởi {log.actor_name} · {fmtDateTime(log.created_at)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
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

      {addingSubjectStageId !== null && (
        <BatchAddSubjectsModal
          curriculum={c}
          defaultStageId={addingSubjectStageId}
          onClose={() => setAddingSubjectStageId(null)}
          onAdded={(count) => {
            setAddingSubjectStageId(null);
            push(`Đã gắn ${count} môn học vào khung chương trình`, '', 'success');
            detail.reload();
          }}
        />
      )}

      {editingSubject && (
        <EditSubjectModal
          curriculum={c}
          editingSubject={editingSubject}
          onClose={() => setEditingSubject(null)}
          onSaved={() => {
            setEditingSubject(null);
            push('Đã cập nhật môn học trong khung chương trình', '', 'success');
            detail.reload();
          }}
        />
      )}

      {removingItem && (
        <ConfirmDialog
          title="Gỡ môn học khỏi khung chương trình?"
          message={
            <>
              Môn <strong>{removingItem.title}</strong> sẽ bị gỡ khỏi khung chương trình. Các lớp môn học đang học hiện tại vẫn giữ nguyên nếu đã khởi tạo.
            </>
          }
          confirmLabel="Gỡ khỏi khung"
          danger
          onCancel={() => setRemovingItem(null)}
          onConfirm={async () => {
            await masterApi.removeCurriculumSubject(c.id, removingItem.id);
            setRemovingItem(null);
            push('Đã gỡ môn học', '', 'info');
            detail.reload();
          }}
        />
      )}
    </div>
  );
};

const BatchAddSubjectsModal: React.FC<{
  curriculum: CurriculumDetail;
  defaultStageId?: string;
  onClose: () => void;
  onAdded: (count: number) => void;
}> = ({ curriculum, defaultStageId = '', onClose, onAdded }) => {
  const toast = useToast();
  const coursesReq = useAsync(() => teachingApi.courses({ page_size: 100 }), []);
  const bpReq = useAsync(() => masterApi.getCurriculumBlueprint(curriculum.id), [curriculum.id]);
  const stageList = useMemo(() => bpReq.data?.stages || curriculum.stages || [], [bpReq.data?.stages, curriculum.stages]);

  const existingIds = useMemo(() => new Set(curriculum.subjects.map((s) => s.course_id)), [curriculum.subjects]);
  const availableCourses = useMemo(
    () => (coursesReq.data?.items || []).filter((c: Course) => !existingIds.has(c.id)),
    [coursesReq.data, existingIds]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [stageId, setStageId] = useState(defaultStageId);
  const [isMandatory, setIsMandatory] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!stageId && stageList.length > 0 && defaultStageId === '') {
      setStageId(stageList[0].id);
    }
  }, [stageId, stageList, defaultStageId]);

  const pickerItems = useMemo(
    () =>
      availableCourses.map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        subtitle: c.department_name || 'Chưa phân đơn vị',
        meta: `${c.lessons_count} bài học`,
      })),
    [availableCourses]
  );

  const stageOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Chưa gắn nhóm / giai đoạn' },
      ...stageList.map((st) => ({ value: st.id, code: st.code, label: st.title })),
    ],
    [stageList]
  );

  const handleConfirm = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    try {
      const stageIdx = stageList.findIndex((st) => st.id === stageId);
      const derivedSemester = stageIdx >= 0 ? Math.min(12, stageIdx + 1) : 1;

      for (const cid of selectedIds) {
        let periods = 30;
        let mins = 45;
        try {
          const prof = await masterApi.getCourseTrainingProfile(cid);
          mins = Math.max(15, Number(prof.course.minutes_per_period || 45));
          const classPeriods = Number(prof.course.theory_periods || 0) + Number(prof.course.practice_periods || 0);
          periods = classPeriods > 0 ? classPeriods : Number(prof.course.total_periods || 30);
        } catch {
          // fallback defaults
        }
        const hours = Math.round(((periods * mins) / 60) * 10) / 10;
        await masterApi.addCurriculumSubject(curriculum.id, {
          course_id: cid,
          stage_id: stageId || null,
          semester_order: derivedSemester,
          planned_periods: periods,
          planned_hours: hours,
          is_mandatory: isMandatory,
        });
      }
      onAdded(selectedIds.length);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể thêm môn vào khung', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  if (coursesReq.loading && !coursesReq.data) {
    return (
      <Modal title="Chọn môn học vào khung chương trình" onClose={onClose} width={760}>
        <Loading rows={4} />
      </Modal>
    );
  }

  if (!coursesReq.loading && availableCourses.length === 0) {
    return (
      <Modal title="Chọn môn học vào khung chương trình" onClose={onClose} width={520}>
        <EmptyState title="Không còn môn học khả dụng" text="Tất cả môn học hiện có đã nằm trong khung chương trình này." />
      </Modal>
    );
  }

  return (
    <TwoPanePickerModal
      title="Chọn môn học từ kho vào Khung chương trình"
      items={pickerItems}
      selectedIds={selectedIds}
      onChangeSelectedIds={setSelectedIds}
      onClose={onClose}
      onConfirm={handleConfirm}
      confirmLabel="Thêm vào khung"
      layout="row"
      searchPlaceholder="Tìm theo mã hoặc tên môn học..."
      emptyText="Không có môn học khớp với từ khóa."
      busy={busy}
      extraControls={
        <div className="t-form-grid">
          <Field label="Gán vào Nhóm / Giai đoạn" asDiv>
            <SearchableSelect
              value={stageId}
              onChange={setStageId}
              options={stageOptions}
              searchable={stageList.length > 5}
              placeholder="Chọn giai đoạn..."
              ariaLabel="Nhóm / Giai đoạn"
            />
          </Field>
          <Field label="Tính chất môn học" asDiv>
            <SegmentedControl
              ariaLabel="Tính chất môn học"
              value={isMandatory ? '1' : '0'}
              onChange={(v) => setIsMandatory(v === '1')}
              options={[
                { value: '1', label: 'Bắt buộc' },
                { value: '0', label: 'Tự chọn' },
              ]}
            />
          </Field>
        </div>
      }
    />
  );
};

const EditSubjectModal: React.FC<{
  curriculum: CurriculumDetail;
  editingSubject: CurriculumSubjectItem;
  onClose: () => void;
  onSaved: () => void;
}> = ({ curriculum, editingSubject, onClose, onSaved }) => {
  const bpReq = useAsync(() => masterApi.getCurriculumBlueprint(curriculum.id), [curriculum.id]);
  const stageList = useMemo(() => bpReq.data?.stages || curriculum.stages || [], [bpReq.data?.stages, curriculum.stages]);

  const [stageId, setStageId] = useState<string>(editingSubject.stage_id || '');
  const [plannedPeriods, setPlannedPeriods] = useState(editingSubject.planned_periods ?? 30);
  const [minutesPerPeriod, setMinutesPerPeriod] = useState(45);
  const [isMandatory, setIsMandatory] = useState(editingSubject.is_mandatory);
  const [note, setNote] = useState(editingSubject.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    masterApi
      .getCourseTrainingProfile(editingSubject.course_id)
      .then((res) => {
        if (cancelled) return;
        const mins = Number(res.course.minutes_per_period || 45);
        setMinutesPerPeriod(mins > 0 ? mins : 45);
      })
      .catch(() => {
        if (!cancelled) setMinutesPerPeriod(45);
      });
    return () => {
      cancelled = true;
    };
  }, [editingSubject.course_id]);

  const computedHours = useMemo(
    () => Math.round(((Math.max(0, Number(plannedPeriods) || 0) * Math.max(1, minutesPerPeriod)) / 60) * 10) / 10,
    [plannedPeriods, minutesPerPeriod]
  );

  const stageOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Chưa gắn nhóm / giai đoạn' },
      ...stageList.map((st) => ({ value: st.id, code: st.code, label: st.title })),
    ],
    [stageList]
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const stageIdx = stageList.findIndex((st) => st.id === stageId);
    const derivedSemester = stageIdx >= 0 ? Math.min(12, stageIdx + 1) : (editingSubject.semester_order || 1);
    try {
      await masterApi.updateCurriculumSubject(curriculum.id, editingSubject.id, {
        stage_id: stageId || null,
        semester_order: derivedSemester,
        planned_periods: Number(plannedPeriods) || 30,
        planned_hours: computedHours,
        is_mandatory: isMandatory,
        note: note.trim(),
      });
      onSaved();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Chỉnh sửa môn học trong khung chương trình"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="curr-edit-subj" loading={busy}>
            Lưu thay đổi
          </Btn>
        </>
      }
    >
      <form id="curr-edit-subj" className="t-form-grid" onSubmit={submit}>
        <Field label="Môn học" wide>
          <input
            className="t-input"
            value={`${editingSubject.course_code} — ${editingSubject.course_title}`}
            readOnly
            disabled
          />
        </Field>
        <Field label="Nhóm / Giai đoạn" asDiv>
          <SearchableSelect
            value={stageId}
            onChange={(val) => setStageId(val)}
            options={stageOptions}
            searchable={stageList.length > 5}
            placeholder="Chọn nhóm / giai đoạn..."
            ariaLabel="Nhóm / Giai đoạn"
          />
        </Field>
        <Field label="Loại môn học" asDiv>
          <SegmentedControl
            ariaLabel="Loại môn học"
            value={isMandatory ? '1' : '0'}
            onChange={(v) => setIsMandatory(v === '1')}
            options={[
              { value: '1', label: 'Bắt buộc' },
              { value: '0', label: 'Tự chọn' },
            ]}
          />
        </Field>
        <Field label="Số tiết dự kiến" hint={`${minutesPerPeriod} phút/tiết`}>
          <input
            type="number"
            min={1}
            max={500}
            className="t-input tabular-nums"
            value={plannedPeriods}
            onChange={(e) => setPlannedPeriods(Number(e.target.value))}
          />
        </Field>
        <Field label="Số giờ học (tự quy đổi)">
          <input
            type="text"
            className="t-input tabular-nums"
            value={`${computedHours} giờ`}
            readOnly
            disabled
            aria-label="Số giờ học (chỉ xem)"
          />
        </Field>
        <Field label="Ghi chú" wide>
          <input className="t-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};
