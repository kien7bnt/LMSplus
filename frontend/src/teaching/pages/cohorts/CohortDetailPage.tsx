/**
 * Cấp 2 — Chi tiết Khóa học (Program Cohort Detail) và đồng bộ quân số xuống các Lớp môn học (Cấp 3) giữ nguyên học viên học bù/học lại.
 */
import React, { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import {
  CohortDetail,
  CohortStudentProgressRow,
  masterApi,
  saveBlob,
  teachingApi,
} from '../../api';
import {
  ActionMenu,
  Badge,
  Btn,
  Card,
  CodeChip,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  MandatoryMark,
  Modal,
  PageHeader,
  ProgressMeter,
  SegmentedControl,
  StatCard,
  Tabs,
  UiSelect,
  errMsg,
  fmtDate,
  fmtDateTime,
  fmtDecimal,
  useAsync,
  useToast,
} from '../../ui';
import { IconArrowRight, IconBan, IconCheck, IconEdit, IconEye, IconPlus, IconRocket } from '../../components/Icons';
import { CohortOutcomesTab } from './CohortOutcomesTab';
import { getCohortTransitionState } from './cohortHelpers';
import {
  AddCohortStudentsModal,
  EditCohortModal,
  EditCohortSubjectClassModal,
} from './CohortModals';

type CohortTopTab = 'learners' | 'classes_staff' | 'schedule' | 'program' | 'insights';

const COHORT_TAB_LABELS: Record<string, string> = {
  students: 'Học viên',
  curriculum: 'Khung chương trình',
  outcomes: 'Chuẩn đầu ra',
  classes: 'Lớp môn học',
  instructors: 'Giảng viên',
  schedule: 'Lịch học',
  progress: 'Tiến độ',
  statistics: 'Thống kê',
  audit: 'Nhật ký',
};

function resolveCohortTopTab(raw: string): CohortTopTab {
  if (raw === 'progress' || raw === 'students') return 'learners';
  if (raw === 'classes' || raw === 'instructors') return 'classes_staff';
  if (raw === 'schedule') return 'schedule';
  if (raw === 'curriculum' || raw === 'outcomes') return 'program';
  if (raw === 'statistics' || raw === 'audit') return 'insights';
  return 'learners';
}

export const CohortDetailPage: React.FC = () => {
  const { cohortId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const detail = useAsync(() => masterApi.getCohort(cohortId), [cohortId]);
  const allCohorts = useAsync(() => masterApi.listCohorts({ page_size: 100 }), []);
  const tab = sp.get('tab') || 'students';
  useBreadcrumbTrail(
    detail.data
      ? [
          { label: detail.data.code, to: `/teaching/cohorts/${cohortId}` },
          { label: COHORT_TAB_LABELS[tab] || 'Học viên' },
        ]
      : []
  );
  const setTab = (nextTab: string) => {
    const next = new URLSearchParams(sp);
    if (nextTab === 'students') next.delete('tab');
    else next.set('tab', nextTab);
    setSp(next, { replace: true });
  };
  const [busyAction, setBusyAction] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<CohortDetail['subject_classes'][number] | null>(null);
  const [openingClass, setOpeningClass] = useState<CohortDetail['subject_classes'][number] | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<CohortStudentProgressRow | null>(null);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [transferTarget, setTransferTarget] = useState<CohortStudentProgressRow | null>(null);
  const [targetCohortId, setTargetCohortId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [editingCohort, setEditingCohort] = useState(false);

  if (detail.loading) return <div className="t-page"><Loading rows={6} /></div>;
  if (detail.error) return <div className="t-page"><ErrorState error={detail.error} onRetry={detail.reload} /></div>;
  const c: CohortDetail = detail.data!;

  const otherCohorts = (allCohorts.data?.items || []).filter((x) => x.id !== c.id);
  const transition = getCohortTransitionState(c.status, c.start_date, c.end_date);

  const handleTransitionStatus = async (nextStatus: 'ACTIVE' | 'COMPLETED') => {
    setBusyAction(true);
    try {
      await masterApi.updateCohort(c.id, { status: nextStatus });
      push(
        nextStatus === 'ACTIVE' ? 'Đã chuyển khóa học sang Đang đào tạo' : 'Đã chuyển khóa học sang Hoàn thành',
        '',
        'success'
      );
      detail.reload();
    } catch (ex) {
      push('Không chuyển được trạng thái khóa học', errMsg(ex), 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const file = await masterApi.exportCohortStudents(c.id);
      saveBlob(file);
    } catch (ex) {
      push('Không thể xuất CSV', errMsg(ex), 'error');
    }
  };

  const handleSyncMissingClasses = async () => {
    setBusyAction(true);
    try {
      const res = await masterApi.generateCohortClasses(c.id);
      push(
        'Đã đồng bộ lớp môn học theo Khung chương trình',
        res.created.length > 0
          ? `Đã tạo thêm ${res.created.length} lớp môn học còn thiếu từ khung.`
          : 'Khóa học đã có đủ toàn bộ lớp môn học tương ứng với Khung chương trình.',
        'success'
      );
      detail.reload();
    } catch (ex) {
      push('Không thể đồng bộ lớp môn học', errMsg(ex), 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const navItems: Array<{ id: string; label: string; count?: number }> = [
    { id: 'students', label: 'Học viên', count: c.students.length },
    { id: 'curriculum', label: 'Khung chương trình', count: c.curriculum_subjects.length },
    { id: 'outcomes', label: 'Chuẩn đầu ra' },
    { id: 'classes', label: 'Lớp môn học', count: c.subject_classes.length },
    { id: 'instructors', label: 'Giảng viên', count: c.instructors.length },
    { id: 'schedule', label: 'Lịch học', count: c.schedule.length },
    { id: 'progress', label: 'Tiến độ', count: c.progress.length },
    { id: 'statistics', label: 'Thống kê' },
    { id: 'audit', label: 'Nhật ký', count: c.audit_logs.length },
  ];

  const topTab = resolveCohortTopTab(tab);

  const setTopTab = (nextTop: CohortTopTab) => {
    if (nextTop === 'learners') setTab('students');
    else if (nextTop === 'classes_staff') setTab('classes');
    else if (nextTop === 'schedule') setTab('schedule');
    else if (nextTop === 'program') setTab('curriculum');
    else setTab('statistics');
  };

  return (
    <div className="t-page">
      <PageHeader
        title={
          <span className="t-title-inline">
            {c.title}
            <Badge kind="cohort" value={c.status} />
            <CodeChip>{c.code}</CodeChip>
          </span>
        }
        subtitle={`Khung: ${c.curriculum?.title || '—'}${c.curriculum_version_label || c.pinned_curriculum_version?.version_label ? ` (${c.curriculum_version_label || c.pinned_curriculum_version?.version_label})` : ''} · ${c.academic_year || ''} · ${c.semester || ''} · Sĩ số thực ${c.statistics.distinct_active_students} học viên`}
        actions={
          c.capabilities.can_manage ? (
            <>
              <Btn
                variant={c.status === 'DRAFT' || c.status === 'ACTIVE' ? 'secondary' : 'primary'}
                onClick={() => setImportOpen(true)}
                icon={<IconPlus size={15} />}
              >
                Thêm học viên
              </Btn>
              {c.status === 'DRAFT' && (
                <Btn
                  variant="primary"
                  loading={busyAction}
                  disabled={!transition.canStart}
                  title={transition.startBlockedReason || 'Chuyển khóa học sang trạng thái Đang đào tạo'}
                  onClick={() => handleTransitionStatus('ACTIVE')}
                >
                  <IconCheck size={15} /> Bắt đầu đào tạo
                </Btn>
              )}
              {c.status === 'ACTIVE' && (
                <Btn
                  variant="primary"
                  loading={busyAction}
                  disabled={!transition.canComplete}
                  title={transition.completeBlockedReason || 'Chuyển khóa học sang trạng thái Hoàn thành'}
                  onClick={() => handleTransitionStatus('COMPLETED')}
                >
                  <IconCheck size={15} /> Hoàn thành khóa
                </Btn>
              )}
              <ActionMenu
                items={[
                  {
                    id: 'edit-cohort',
                    label: 'Cập nhật thông tin khóa',
                    icon: <IconEdit size={15} />,
                    onClick: () => setEditingCohort(true),
                  },
                ]}
              />
            </>
          ) : undefined
        }
      />

      <Tabs
        active={topTab}
        onChange={(id) => setTopTab(id as CohortTopTab)}
        tabs={[
          { id: 'learners', label: 'Học viên & Tiến độ', badge: c.students.length },
          { id: 'classes_staff', label: 'Lớp môn & Giảng viên', badge: c.subject_classes.length },
          { id: 'schedule', label: 'Lịch học', badge: c.schedule.length },
          { id: 'program', label: 'Khung CT & Chuẩn đầu ra', badge: c.curriculum_subjects.length },
          { id: 'insights', label: 'Thống kê & Nhật ký' },
        ]}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {topTab === 'learners' && (
          <SegmentedControl
            ariaLabel="Chế độ xem học viên"
            value={tab === 'progress' ? 'progress' : 'students'}
            onChange={setTab}
            options={[
              { value: 'students', label: 'Danh sách học viên', count: c.students.length },
              { value: 'progress', label: 'Tiến độ học tập', count: c.progress.length },
            ]}
          />
        )}
        {topTab === 'classes_staff' && (
          <SegmentedControl
            ariaLabel="Chế độ xem lớp môn hoặc giảng viên"
            value={tab === 'instructors' ? 'instructors' : 'classes'}
            onChange={setTab}
            options={[
              { value: 'classes', label: 'Lớp môn học', count: c.subject_classes.length },
              { value: 'instructors', label: 'Đội ngũ giảng viên', count: c.instructors.length },
            ]}
          />
        )}
        {topTab === 'program' && (
          <SegmentedControl
            ariaLabel="Chế độ xem khung chương trình hoặc chuẩn đầu ra"
            value={tab === 'outcomes' ? 'outcomes' : 'curriculum'}
            onChange={setTab}
            options={[
              { value: 'curriculum', label: 'Môn học trong khung', count: c.curriculum_subjects.length },
              { value: 'outcomes', label: 'Chuẩn đầu ra' },
            ]}
          />
        )}
        {topTab === 'insights' && (
          <SegmentedControl
            ariaLabel="Chế độ xem thống kê hoặc nhật ký"
            value={tab === 'audit' ? 'audit' : 'statistics'}
            onChange={setTab}
            options={[
              { value: 'statistics', label: 'Thống kê tổng hợp' },
              { value: 'audit', label: 'Nhật ký vận hành', count: c.audit_logs.length },
            ]}
          />
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
          {tab === 'students' && (
            <Card
              title="Danh sách học viên cấp khóa học"
              actions={
                <div className="t-actions">
                  <Btn small onClick={handleExportCsv}>Xuất CSV</Btn>
                  {c.capabilities.can_manage && (
                    <Btn small variant="primary" onClick={() => setImportOpen(true)} icon={<IconPlus size={14} />}>Thêm học viên</Btn>
                  )}
                </div>
              }
            >
              <div className="m-semantic-notice" style={{ marginBottom: 16 }}>
                {c.statistics.no_double_counting_note}
              </div>
              {c.students.length === 0 ? (
                <EmptyState
                  title="Chưa có học viên nào trong khóa học"
                  text="Chọn từ danh sách học viên hoặc import mã học viên / email tại đây — các Lớp môn học trực thuộc sẽ tự động dùng chung danh sách này."
                  action={
                    c.capabilities.can_manage ? (
                      <Btn variant="primary" onClick={() => setImportOpen(true)} icon={<IconPlus size={16} />}>Thêm học viên</Btn>
                    ) : undefined
                  }
                />
              ) : (
                <div className="t-table-wrap">
                  <table
                    className="t-table t-course-table t-sub-compact"
                    style={{ tableLayout: 'fixed', width: '100%', minWidth: 960 }}
                  >
                    <colgroup>
                      <col style={{ width: '11%' }} />
                      <col style={{ width: '24%' }} />
                      <col style={{ width: '13%' }} />
                      <col style={{ width: '13%' }} />
                      <col style={{ width: '18%' }} />
                      <col style={{ width: '11%' }} />
                      <col style={{ width: '10%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="t-code-col">Mã HV</th>
                        <th>Học viên</th>
                        <th>Trạng thái</th>
                        <th className="t-num-col">Chuyên cần (%)</th>
                        <th>Tiến độ tổng</th>
                        <th className="t-date-col">Ngày vào</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.students.map((s) => (
                        <tr key={s.student_id}>
                          <td className="t-code-col">{s.code}</td>
                          <td>
                            <div className="trn-cell-stack">
                              <strong>{s.full_name}</strong>
                              <div className="t-sub" style={{ margin: 0, overflowWrap: 'anywhere' }}>{s.email}</div>
                            </div>
                          </td>
                          <td><Badge kind="cohortStudent" value={s.status} /></td>
                          <td className="t-num-col tabular-nums">{s.attendance_rate !== null ? fmtDecimal(s.attendance_rate, 1) : '—'}</td>
                          <td style={{ minWidth: 112 }}><ProgressMeter value={s.completed_lessons} total={Math.max(1, s.total_lessons)} /></td>
                          <td className="t-date-col">{fmtDate(s.enrolled_at)}</td>
                          <td className="t-actions-col">
                            {c.capabilities.can_manage && s.status === 'ACTIVE' && (
                              <div className="t-course-row-actions">
                                <button
                                  type="button"
                                  className="t-icon-action t-icon-action--primary"
                                  onClick={() => { setTransferTarget(s); setTargetCohortId(otherCohorts[0]?.id || ''); }}
                                  aria-label={`Chuyển khóa học cho ${s.full_name}`}
                                  title="Chuyển khóa học"
                                >
                                  <IconArrowRight size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="t-icon-action t-icon-action--danger"
                                  onClick={() => setWithdrawTarget(s)}
                                  aria-label={`Rút ${s.full_name} khỏi khóa`}
                                  title="Rút học viên khỏi khóa"
                                >
                                  <IconBan size={15} />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'curriculum' && (
            <Card
              title="Môn học thuộc Khung chương trình (Snapshot đã ghim)"
              actions={
                c.pinned_curriculum_version ? (
                  <span className="edu-code">
                    Phiên bản {c.pinned_curriculum_version.version_label}
                  </span>
                ) : (
                  <span className="t-badge t-badge--warning">Dữ liệu cũ chưa ghim snapshot</span>
                )
              }
              padded={false}
            >
              {c.curriculum_subjects.length === 0 ? (
                <div style={{ padding: 24 }}>
                  <EmptyState title="Khung chương trình chưa có môn học" />
                </div>
              ) : (
                <div className="t-table-wrap">
                  <table
                    className="t-table t-course-table t-sub-compact"
                    style={{ tableLayout: 'fixed', width: '100%', minWidth: 1080 }}
                  >
                    <colgroup>
                      <col style={{ width: '14%' }} />
                      <col style={{ width: '10%' }} />
                      <col style={{ width: '22%' }} />
                      <col style={{ width: '7%' }} />
                      <col style={{ width: '8%' }} />
                      <col style={{ width: '12%' }} />
                      <col style={{ width: '11%' }} />
                      <col style={{ width: '8%' }} />
                      <col style={{ width: '8%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>Giai đoạn / Học kỳ</th>
                        <th className="t-code-col">Mã môn</th>
                        <th>Tên môn</th>
                        <th className="t-num-col">Số tiết</th>
                        <th className="t-num-col">Số giờ (h)</th>
                        <th>Phiên bản</th>
                        <th>Trạng thái</th>
                        <th className="center">Bắt buộc</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.curriculum_subjects.map((cs) => {
                        const stageText = cs.stage_title
                          ? (cs.stage_code ? `${cs.stage_code} · ${cs.stage_title}` : cs.stage_title)
                          : `Học kỳ ${cs.semester_order}`;
                        const verText =
                          cs.course_version_label ||
                          cs.course_version_code ||
                          (cs.course_version_number ? `v${cs.course_version_number}.0` : null) ||
                          (cs.latest_version_number ? `v${cs.latest_version_number}.0` : 'v2026.1');
                        return (
                          <tr key={cs.id}>
                            <td>
                              <strong>{stageText}</strong>
                            </td>
                            <td className="t-code-col">{cs.course_code}</td>
                            <td>
                              <Link to={`/teaching/courses/${cs.course_id}`} className="t-course-table__link">
                                <strong>{cs.course_title}</strong>
                              </Link>
                            </td>
                            <td className="t-num-col tabular-nums">{cs.planned_periods}</td>
                            <td className="t-num-col tabular-nums">{fmtDecimal(cs.planned_hours, 1)}</td>
                            <td>
                              <span className="t-version-pill tabular-nums">{verText}</span>
                            </td>
                            <td>
                              {cs.course_status ? <Badge kind="course" value={cs.course_status} /> : '—'}
                            </td>
                            <td className="center" style={{ fontSize: 13 }}>
                              <MandatoryMark value={cs.is_mandatory} />
                            </td>
                            <td className="t-actions-col">
                              <div className="t-course-row-actions">
                                <Link
                                  to={`/teaching/courses/${cs.course_id}`}
                                  className="t-icon-action"
                                  aria-label={`Xem chi tiết môn ${cs.course_title}`}
                                  title="Xem chi tiết môn học"
                                >
                                  <IconEye size={15} />
                                </Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'outcomes' && <CohortOutcomesTab cohort={c} onChanged={detail.reload} />}

          {tab === 'classes' && (
            <Card
              title={`Lớp môn học theo Khung chương trình (${c.subject_classes.length}/${c.curriculum_subjects.length} môn)`}
              actions={
                c.capabilities.can_manage && c.subject_classes.length < c.curriculum_subjects.length ? (
                  <Btn
                    small
                    variant="primary"
                    loading={busyAction}
                    onClick={handleSyncMissingClasses}
                    icon={<IconPlus size={14} />}
                    title={`Sinh đủ ${c.curriculum_subjects.length} lớp môn học từ Khung chương trình`}
                  >
                    Đồng bộ lớp môn ({c.curriculum_subjects.length})
                  </Btn>
                ) : undefined
              }
            >
              <div className="m-semantic-notice" style={{ marginBottom: 16 }}>
                Mỗi môn học được đóng gói trong Khung chương trình tương ứng với đúng 1 lớp môn học của khóa (không tạo lẻ hoặc xóa bớt từng lớp).
              </div>
              {c.subject_classes.length === 0 ? (
                <EmptyState
                  title="Chưa đồng bộ lớp môn học nào từ Khung chương trình"
                  text="Khóa học này chưa có lớp môn đồng bộ từ khung chương trình. Nhấn nút bên dưới để khởi tạo đủ lớp môn theo khung."
                  action={
                    c.capabilities.can_manage && c.curriculum_subjects.length > 0 ? (
                      <Btn
                        variant="primary"
                        loading={busyAction}
                        onClick={handleSyncMissingClasses}
                        icon={<IconPlus size={16} />}
                        title={`Sinh đủ ${c.curriculum_subjects.length} lớp môn học từ Khung chương trình`}
                      >
                        Đồng bộ lớp môn ({c.curriculum_subjects.length})
                      </Btn>
                    ) : undefined
                  }
                />
              ) : (
                <div className="t-table-wrap">
                  <table
                    className="t-table t-course-table t-table--outcomes t-sub-compact"
                    style={{ tableLayout: 'fixed', width: '100%', minWidth: 940 }}
                  >
                    <colgroup>
                      <col style={{ width: '13%' }} />
                      <col style={{ width: '31%' }} />
                      <col style={{ width: '14%' }} />
                      <col style={{ width: '18%' }} />
                      <col style={{ width: '14%' }} />
                      <col style={{ width: '10%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="t-code-col">Mã lớp</th>
                        <th>Môn học &amp; Lớp môn</th>
                        <th>Phiên bản</th>
                        <th className="t-date-col">Thời gian</th>
                        <th>Trạng thái</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.subject_classes.map((sc) => {
                        const isDraft = sc.status === 'DRAFT';
                        return (
                          <tr key={sc.id}>
                            <td className="t-code-col">{sc.code}</td>
                            <td>
                              <div className="trn-cell-stack">
                                <Link to={`/teaching/classes/${sc.id}`} className="t-row-link"><strong>{sc.title}</strong></Link>
                                <div className="t-muted t-small">{sc.course_code} · GV: {sc.instructor_name}</div>
                              </div>
                            </td>
                            <td>
                              <div className="trn-cell-stack">
                                <span className="tabular-nums">{sc.pinned_version_label}</span>
                                {sc.has_newer_version && <div className="t-small t-muted">Đã có bản v{sc.latest_version_number}.0 mới hơn</div>}
                              </div>
                            </td>
                            <td className="t-date-col">
                              {sc.start_date || sc.end_date ? (
                                <div className="trn-cell-dates">
                                  {sc.start_date && <span>{fmtDate(sc.start_date)}</span>}
                                  {sc.end_date && <span className="t-muted t-small">{fmtDate(sc.end_date)}</span>}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td><Badge kind="class" value={sc.status} /></td>
                            <td className="t-actions-col">
                              <div className="t-course-row-actions">
                                <Link
                                  to={`/teaching/classes/${sc.id}`}
                                  className="t-icon-action"
                                  title="Xem chi tiết lớp môn học"
                                  aria-label={`Xem chi tiết lớp ${sc.code}`}
                                >
                                  <IconEye size={15} />
                                </Link>
                                {c.capabilities.can_manage && (
                                  <>
                                    <button
                                      type="button"
                                      className="t-icon-action"
                                      title="Sửa lớp môn học"
                                      aria-label={`Sửa lớp ${sc.code}`}
                                      onClick={() => setEditingClass(sc)}
                                    >
                                      <IconEdit size={15} />
                                    </button>
                                    {isDraft && (
                                      <button
                                        type="button"
                                        className="t-icon-action t-icon-action--primary"
                                        title="Mở lớp (chuyển sang Đang học)"
                                        aria-label={`Mở lớp ${sc.code}`}
                                        onClick={() => setOpeningClass(sc)}
                                      >
                                        <IconRocket size={15} />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'instructors' && (
            <Card title="Đội ngũ giảng viên giảng dạy trong khóa">
              {c.instructors.length === 0 ? (
                <EmptyState title="Chưa phân công giảng viên" />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Họ tên giảng viên</th>
                        <th>Email</th>
                        <th>Vai trò</th>
                        <th>Các lớp môn phụ trách</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(c.instructors || []).map((ins) => {
                        const codes = Array.isArray(ins.class_codes)
                          ? ins.class_codes
                          : (ins as { class_code?: string }).class_code
                            ? [(ins as { class_code?: string }).class_code!]
                            : [];
                        return (
                          <tr key={`${ins.id}-${ins.staff_role}`}>
                            <td><strong>{ins.full_name}</strong></td>
                            <td>{ins.email}</td>
                            <td><Badge kind="staffRole" value={ins.staff_role} /></td>
                            <td>{codes.length > 0 ? codes.join(', ') : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'schedule' && (
            <Card title="Lịch học hợp nhất của toàn bộ Lớp môn học trong khóa">
              {c.schedule.length === 0 ? (
                <EmptyState title="Chưa có buổi học nào được lên lịch" />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th className="t-date-col">Thời gian</th>
                        <th className="t-code-col">Mã lớp</th>
                        <th>Buổi học</th>
                        <th>Hình thức</th>
                        <th>Phòng / Link</th>
                        <th>Trạng thái</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.schedule.map((ses) => (
                        <tr key={ses.id}>
                          <td className="t-date-col">{fmtDateTime(ses.start_at)}</td>
                          <td className="t-code-col"><Link to={`/teaching/classes/${ses.class_id}`} className="t-row-link">{ses.class_code}</Link></td>
                          <td>{ses.title}</td>
                          <td><Badge kind="delivery" value={ses.delivery_mode} /></td>
                          <td>{ses.room_or_link || '—'}</td>
                          <td><Badge kind="sessionStatus" value={ses.session_status} /></td>
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
                              <Link
                                to={`/teaching/classes/${ses.class_id}`}
                                className="t-icon-action"
                                aria-label={`Xem lớp ${ses.class_code}`}
                                title="Xem chi tiết lớp môn học"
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

          {tab === 'progress' && (
            <Card title="Tiến độ học tập từng học viên trên toàn Khóa">
              {c.progress.length === 0 ? (
                <EmptyState title="Chưa có học viên đang theo học" />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th className="t-code-col">Mã HV</th>
                        <th>Học viên</th>
                        <th className="t-num-col">Bài đã hoàn thành</th>
                        <th>Tỷ lệ hoàn thành</th>
                        <th className="t-num-col">Chuyên cần (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.progress.map((p) => (
                        <tr key={p.student_id}>
                          <td className="t-code-col">{p.code}</td>
                          <td><strong>{p.full_name}</strong></td>
                          <td className="t-num-col tabular-nums">{p.completed_lessons}/{p.total_lessons}</td>
                          <td><ProgressMeter value={p.completion_pct} /></td>
                          <td className="t-num-col tabular-nums">{p.attendance_rate !== null ? fmtDecimal(p.attendance_rate, 1) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'statistics' && (
            <div className="t-stats">
              <StatCard label="Sĩ số thực tế" value={c.statistics.distinct_active_students} hint="Không đếm trùng giữa các lớp môn" tone="success" />
              <StatCard label="Đã đồng bộ xuống lớp môn" value={c.statistics.distinct_synced_to_classes} />
              <StatCard label="Học bù / Bổ sung riêng" value={c.statistics.distinct_extra_subject_students} tone="warning" />
              <StatCard label="Lớp môn học trực thuộc" value={c.statistics.subject_classes_count} />
              <StatCard label="Hoàn thành trung bình" value={`${c.statistics.avg_completion_pct}%`} />
              <StatCard label="Đã chuyển / rút" value={`${c.statistics.transferred_count} chuyển · ${c.statistics.withdrawn_count} rút`} />
            </div>
          )}

          {tab === 'audit' && (
            <Card title="Nhật ký vận hành khóa học">
              {c.audit_logs.length === 0 ? (
                <EmptyState title="Chưa có nhật ký thao tác" />
              ) : (
                <ul className="t-list">
                  {c.audit_logs.map((l) => (
                    <li key={l.id} className="t-list-item">
                      <div>
                        <strong>{l.action}</strong>
                        <div className="t-muted t-small">{l.actor_name} · {fmtDateTime(l.created_at)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      </div>

      {importOpen && (
        <AddCohortStudentsModal
          cohort={c}
          onClose={() => setImportOpen(false)}
          onAdded={() => {
            setImportOpen(false);
            detail.reload();
          }}
        />
      )}

      {withdrawTarget && (
        <Modal
          title={`Rút học viên ${withdrawTarget.full_name} khỏi khóa`}
          onClose={() => setWithdrawTarget(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setWithdrawTarget(null)} disabled={busyAction}>Hủy</Btn>
              <Btn
                variant="danger"
                loading={busyAction}
                onClick={async () => {
                  setBusyAction(true);
                  try {
                    await masterApi.withdrawCohortStudent(c.id, withdrawTarget.student_id, withdrawReason);
                    push('Đã rút học viên khỏi khóa', 'Các lớp môn học trực thuộc khóa đã tự động cập nhật.', 'info');
                    setWithdrawTarget(null);
                    setWithdrawReason('');
                    detail.reload();
                  } catch (ex) {
                    push('Thao tác thất bại', errMsg(ex), 'error');
                  } finally {
                    setBusyAction(false);
                  }
                }}
              >
                Xác nhận rút học viên
              </Btn>
            </>
          }
        >
          <p>Các lớp môn học dùng chung danh sách từ khóa sẽ tự động chuyển trạng thái học viên sang Rút khỏi lớp (không xóa lịch sử điểm danh hay tiến độ cũ). Ghi danh học bù/bổ sung riêng vẫn được giữ nguyên.</p>
          <Field label="Lý do rút khỏi khóa" wide>
            <input className="t-input" value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} maxLength={300} placeholder="Nhập lý do rút học viên..." />
          </Field>
        </Modal>
      )}

      {transferTarget && (
        <Modal
          title={`Chuyển ${transferTarget.full_name} sang khóa học khác`}
          onClose={() => setTransferTarget(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setTransferTarget(null)} disabled={busyAction}>Hủy</Btn>
              <Btn
                variant="primary"
                loading={busyAction}
                disabled={!targetCohortId}
                onClick={async () => {
                  setBusyAction(true);
                  try {
                    await masterApi.transferCohortStudent(c.id, transferTarget.student_id, targetCohortId, transferReason);
                    push('Đã chuyển khóa học', '', 'success');
                    setTransferTarget(null);
                    setTransferReason('');
                    detail.reload();
                  } catch (ex) {
                    push('Chuyển khóa thất bại', errMsg(ex), 'error');
                  } finally {
                    setBusyAction(false);
                  }
                }}
              >
                Xác nhận chuyển khóa
              </Btn>
            </>
          }
        >
          {otherCohorts.length === 0 ? (
            <EmptyState title="Không có khóa học đích khác" text="Vui lòng tạo ít nhất một khóa học khác trước khi chuyển." />
          ) : (
            <div className="t-form-grid">
              <Field label="Chọn khóa học đích" required wide>
                <UiSelect className="t-input" value={targetCohortId} onChange={(e) => setTargetCohortId(e.target.value)}>
                  {otherCohorts.map((o) => (
                    <option key={o.id} value={o.id}>{o.code} - {o.title}</option>
                  ))}
                </UiSelect>
              </Field>
              <Field label="Lý do chuyển khóa" wide>
                <input className="t-input" value={transferReason} onChange={(e) => setTransferReason(e.target.value)} maxLength={300} placeholder="Nhập lý do chuyển khóa..." />
              </Field>
            </div>
          )}
        </Modal>
      )}

      {editingCohort && (
        <EditCohortModal
          cohort={c}
          onClose={() => setEditingCohort(false)}
          onSaved={() => {
            setEditingCohort(false);
            detail.reload();
          }}
        />
      )}

      {editingClass && (
        <EditCohortSubjectClassModal
          cohort={c}
          subjectClass={editingClass}
          onClose={() => setEditingClass(null)}
          onSaved={() => {
            setEditingClass(null);
            detail.reload();
          }}
        />
      )}

      {openingClass && (
        <ConfirmDialog
          title={`Mở lớp môn học ${openingClass.code}?`}
          message={`Lớp "${openingClass.title}" sẽ chuyển từ trạng thái Nháp sang Đang học và đồng bộ danh sách học viên của khóa ${c.code}.`}
          confirmLabel="Mở lớp"
          onCancel={() => setOpeningClass(null)}
          onConfirm={async () => {
            try {
              await teachingApi.updateClass(openingClass.id, { status: 'ACTIVE' });
              push('Đã mở lớp môn học', openingClass.title, 'success');
              setOpeningClass(null);
              detail.reload();
            } catch (ex) {
              push('Không thể mở lớp môn học', errMsg(ex), 'error');
            }
          }}
        />
      )}
    </div>
  );
};
