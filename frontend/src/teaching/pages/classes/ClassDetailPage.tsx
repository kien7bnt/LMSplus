import React, { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import { masterApi, teachingApi } from '../../api';
import { ActionMenu, Btn, Badge, Card, CodeChip, EmptyState, ErrorState, Field, Loading, Modal, PageHeader, SegmentedControl, StatCard, Tabs, Tone, displayClassTitle, errMsg, fmtDate, fmtDateTime, fmtPct, label, useAsync, useToast, UiSelect } from '../../ui';
import { IconEdit, IconHistory } from '../../components/Icons';
import { SessionRow } from '../../components/SessionRow';
import { EditClassModal } from './ClassFormModal';
import { ClassLeaveRequestsPanel } from '../schedule/LeaveRequestsPage';
import { ForumWorkspace } from '../shared/ForumPanel';
import { CourseContentSection, StudentsTab } from './ClassRosterAndContentTabs';
import { AttendanceAndResultsTab, ScheduleTab, TeachingLogTab } from './ClassScheduleAndLogTabs';
import { ClassAssignmentsTab, ClassExamsTab, ClassGradebookTab } from './ClassAssessmentTabs';
import { ClassOutcomesTab } from './ClassOutcomesTab';

type ClassTab =
  | 'overview'
  | 'students'
  | 'content'
  | 'schedule'
  | 'attendance'
  | 'exams'
  | 'assignments'
  | 'gradebook'
  | 'outcomes'
  | 'results'
  | 'log'
  | 'leave'
  | 'forum';

type ClassTopTab = 'overview_schedule' | 'content' | 'roster_attendance' | 'assessments_grades' | 'forum';

const CLASS_TAB_LABELS: Record<ClassTab, string> = {
  overview: 'Tổng quan lớp',
  students: 'Học viên',
  content: 'Nội dung',
  schedule: 'Lịch học',
  attendance: 'Điểm danh',
  exams: 'Kiểm tra',
  assignments: 'Bài tập',
  gradebook: 'Bảng điểm',
  outcomes: 'Chuẩn đầu ra',
  results: 'Kết quả',
  log: 'Nhật ký',
  leave: 'Đơn nghỉ',
  forum: 'Diễn đàn',
};

function resolveClassTopTab(tab: ClassTab): ClassTopTab {
  if (tab === 'overview' || tab === 'schedule') return 'overview_schedule';
  if (tab === 'content') return 'content';
  if (tab === 'students' || tab === 'attendance' || tab === 'log' || tab === 'leave') return 'roster_attendance';
  if (tab === 'exams' || tab === 'assignments' || tab === 'gradebook' || tab === 'results' || tab === 'outcomes') return 'assessments_grades';
  return 'forum';
}


// ------------------------------------------------------------------ Main ClassDetailPage

export const ClassDetailPage: React.FC = () => {
  const { classId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const activeTab = ((sp.get('tab') as ClassTab) || 'overview');
  const [editing, setEditing] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [targetVersionId, setTargetVersionId] = useState('');
  const [upgradeReason, setUpgradeReason] = useState('');
  const [upgradeConfirmed, setUpgradeConfirmed] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [openingClass, setOpeningClass] = useState(false);

  const meReq = useAsync(() => teachingApi.me(), []);
  const clsReq = useAsync(() => teachingApi.klass(classId), [classId]);
  useBreadcrumbTrail(
    clsReq.data
      ? [
          { label: `Lớp ${clsReq.data.code}`, to: `/teaching/classes/${classId}` },
          { label: CLASS_TAB_LABELS[activeTab] || 'Tổng quan lớp' },
        ]
      : []
  );
  const versionsReq = useAsync(
    () => (upgradeOpen && clsReq.data?.course?.id ? masterApi.listCourseVersions(clsReq.data.course.id) : Promise.resolve(null)),
    [upgradeOpen, clsReq.data?.course?.id]
  );

  if (clsReq.loading) return <Loading label="Đang tải lớp học…" rows={5} />;
  if (clsReq.error || !clsReq.data) return <ErrorState error={clsReq.error} onRetry={clsReq.reload} />;

  const cls = clsReq.data;
  const isDraft = cls.status === 'DRAFT';

  const handleOpenClass = async () => {
    setOpeningClass(true);
    try {
      await teachingApi.updateClass(cls.id, { status: 'ACTIVE' });
      toast({
        tone: 'success',
        title: 'Đã chuyển lớp sang trạng thái Đang học',
        detail: 'Giảng viên đã có thể điểm danh, giao bài tập, mở bài kiểm tra và điều hành giảng dạy.',
      });
      clsReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể mở lớp', detail: errMsg(ex) });
    } finally {
      setOpeningClass(false);
    }
  };
  const setTab = (t: string) => {
    const next = new URLSearchParams(sp);
    if (t === 'overview') next.delete('tab');
    else next.set('tab', t);
    setSp(next, { replace: true });
  };

  const handleUpgradeSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetVersionId || !upgradeConfirmed) return;
    setUpgrading(true);
    try {
      const res = await masterApi.upgradeClassVersion(cls.id, {
        target_version_id: targetVersionId,
        upgrade_reason: upgradeReason.trim() || 'Nâng cấp giáo trình theo phê duyệt đào tạo',
        confirmed: true,
      });
      toast({
        tone: 'success',
        title: `Đã nâng cấp lớp sang Snapshot ${res.version_label}`,
        detail: 'Hành động đã được ghi nhật ký kiểm toán; tiến độ học tập cũ được bảo lưu riêng theo phiên bản.',
      });
      setUpgradeOpen(false);
      setTargetVersionId('');
      setUpgradeReason('');
      setUpgradeConfirmed(false);
      clsReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không nâng cấp được phiên bản', detail: errMsg(ex) });
    } finally {
      setUpgrading(false);
    }
  };

  const topTab = resolveClassTopTab(activeTab);

  const setTopTab = (next: ClassTopTab) => {
    if (next === 'overview_schedule') setTab('overview');
    else if (next === 'content') setTab('content');
    else if (next === 'roster_attendance') setTab('students');
    else if (next === 'assessments_grades') setTab('exams');
    else setTab('forum');
  };

  const overflowActions = [
    ...(cls.capabilities.can_manage_class
      ? [
          {
            id: 'edit-class',
            label: 'Chỉnh sửa thông tin lớp',
            icon: <IconEdit size={15} />,
            onClick: () => setEditing(true),
          },
        ]
      : []),
    ...(cls.capabilities.can_manage_class && cls.course
      ? [
          {
            id: 'upgrade-version',
            label: 'Nâng cấp phiên bản giáo trình',
            icon: <IconHistory size={15} />,
            onClick: () => setUpgradeOpen(true),
          },
        ]
      : []),
  ];

  return (
    <div className="t-page">
      <PageHeader
        title={displayClassTitle(cls)}
        subtitle={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px 10px', flexWrap: 'wrap' }}>
            <CodeChip>{cls.code}</CodeChip>
            <Badge kind="class" value={cls.status} />
            {cls.course_version && (
              <Tone tone="info">{cls.course_version.version_label}</Tone>
            )}
          </span>
        }
        actions={
          <>
            {isDraft ? (
              cls.capabilities.can_manage_class && (
                <Btn variant="primary" loading={openingClass} onClick={handleOpenClass}>
                  Mở lớp học
                </Btn>
              )
            ) : (
              cls.capabilities.can_take_attendance && (
                <Link className="t-btn t-btn--primary" to={`/teaching/classes/${cls.id}/attendance`}>
                  Điểm danh nhanh
                </Link>
              )
            )}
            <ActionMenu items={overflowActions} />
          </>
        }
      />

      {isDraft && (
        <div className="t-notice" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <span>
            <strong>Lớp môn học đang ở trạng thái Nháp:</strong> Chưa thể điểm danh, giao bài tập, mở bài kiểm tra hay xác nhận nhật ký giảng dạy. Hãy chuyển sang trạng thái <strong>Đang học</strong> để bắt đầu điều hành lớp.
          </span>
          {cls.capabilities.can_manage_class && (
            <Btn small variant="primary" loading={openingClass} onClick={handleOpenClass}>
              Mở lớp học
            </Btn>
          )}
        </div>
      )}

      <div className="t-stats">
        <StatCard
          label="Học viên đang học"
          value={cls.max_students ? `${cls.student_count}/${cls.max_students}` : cls.student_count}
          hint="Xem danh sách tại mục Học viên"
        />
        <StatCard
          label="Tiến độ buổi học"
          value={`${cls.sessions_done}/${cls.sessions_total}`}
          tone={cls.sessions_unmarked > 0 ? 'warning' : 'default'}
          hint={cls.sessions_unmarked > 0 ? `${cls.sessions_unmarked} buổi chưa điểm danh` : 'Tất cả buổi đã qua đều đã điểm danh'}
        />
        <StatCard
          label="Tỷ lệ chuyên cần"
          value={fmtPct(cls.attendance_rate)}
          tone={cls.attendance_rate !== null && cls.attendance_rate < 80 ? 'warning' : 'success'}
        />
        <StatCard
          label="Hoàn thành bài học"
          value={cls.progress ? fmtPct(cls.progress.avg_completion_pct) : '—'}
          hint={cls.course ? cls.course.title : 'Chưa gắn khóa học'}
        />
      </div>

      <Tabs
        active={topTab}
        onChange={(id) => setTopTab(id as ClassTopTab)}
        tabs={[
          { id: 'overview_schedule', label: 'Tổng quan & Lịch dạy', badge: cls.sessions_total },
          { id: 'content', label: 'Nội dung bài học' },
          {
            id: 'roster_attendance',
            label: 'Học viên & Chuyên cần',
            badge: (cls.sessions_unmarked + cls.logs_unconfirmed.length) || cls.student_count,
          },
          { id: 'assessments_grades', label: 'Kiểm tra & Điểm số' },
          { id: 'forum', label: 'Diễn đàn' },
        ]}
      />

      {topTab === 'overview_schedule' && (
        <div>
          <SegmentedControl
            ariaLabel="Chọn chế độ tổng quan hoặc lịch học"
            value={activeTab === 'schedule' ? 'schedule' : 'overview'}
            onChange={setTab}
            options={[
              { value: 'overview', label: 'Thông tin tổng quan' },
              { value: 'schedule', label: 'Lịch học & Buổi học', count: cls.sessions_total },
            ]}
          />
        </div>
      )}

      {topTab === 'roster_attendance' && (
        <div>
          <SegmentedControl
            ariaLabel="Chọn mục học viên hoặc chuyên cần"
            value={activeTab === 'attendance' || activeTab === 'log' || activeTab === 'leave' ? activeTab : 'students'}
            onChange={setTab}
            options={[
              { value: 'students', label: 'Học viên', count: cls.student_count },
              { value: 'attendance', label: 'Điểm danh', count: cls.sessions_unmarked || undefined },
              { value: 'log', label: 'Nhật ký giảng dạy', count: cls.logs_unconfirmed.length || undefined },
              { value: 'leave', label: 'Đơn xin nghỉ' },
            ]}
          />
        </div>
      )}

      {topTab === 'assessments_grades' && (
        <div>
          <SegmentedControl
            ariaLabel="Chọn mục kiểm tra hoặc bảng điểm"
            value={
              activeTab === 'assignments' || activeTab === 'gradebook' || activeTab === 'results' || activeTab === 'outcomes'
                ? activeTab
                : 'exams'
            }
            onChange={setTab}
            options={[
              { value: 'exams', label: 'Kiểm tra' },
              { value: 'assignments', label: 'Bài tập' },
              { value: 'gradebook', label: 'Bảng điểm' },
              { value: 'results', label: 'Kết quả tổng hợp' },
              { value: 'outcomes', label: 'Chuẩn đầu ra' },
            ]}
          />
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="t-grid-2">
          <Card title="Thông tin tổ chức lớp">
            <dl className="t-dl">
              <dt>Mã lớp</dt>
              <dd style={{ fontWeight: 600 }} className="tabular-nums">{cls.code}</dd>
              <dt>Lớp khóa học</dt>
              <dd>
                {cls.cohort ? (
                  <Link className="t-row-link" to={`/teaching/cohorts/${cls.cohort.id}`}>
                    {cls.cohort.code} — {cls.cohort.title}
                  </Link>
                ) : (
                  <span>
                    Chưa gắn Khóa học (dữ liệu cũ)
                    {cls.standalone_reason ? ` — ${cls.standalone_reason}` : ''}
                  </span>
                )}
              </dd>
              <dt>Môn học & Giáo trình</dt>
              <dd>
                {cls.course ? (
                  <Link className="t-row-link" to={`/teaching/courses/${cls.course.id}`}>{cls.course.title}</Link>
                ) : (
                  'Chưa liên kết'
                )}
              </dd>
              <dt>Hình thức đào tạo</dt>
              <dd>{label('delivery', cls.delivery_mode)}</dd>
              <dt>Phòng học</dt>
              <dd>{cls.room ? <span>{cls.room}</span> : <span className="t-muted">Chưa xếp phòng</span>}</dd>
              <dt>Lịch học</dt>
              <dd style={{ overflowWrap: 'break-word' }}>
                {cls.schedule_text ? <span>{cls.schedule_text}</span> : <span className="t-muted">Chưa xếp lịch</span>}
              </dd>
              <dt>Phiên bản áp dụng</dt>
              <dd>
                {cls.course_version ? (
                  <Tone tone="info">{cls.course_version.version_label} (#{cls.course_version.version_number})</Tone>
                ) : (
                  'Theo bản phát hành mới nhất'
                )}
              </dd>
              <dt>Thời gian mở lớp</dt>
              <dd className="tabular-nums">
                {fmtDate(cls.start_date)} – {fmtDate(cls.end_date)}
              </dd>
              <dt>Giảng dạy</dt>
              <dd>
                {cls.staff.map((s) => `${s.full_name} (${label('staffRole', s.staff_role)})`).join(', ') || '—'}
              </dd>
            </dl>
            {cls.description && (
              <p style={{ marginTop: 16, marginBottom: 0, color: 'var(--text-secondary)', fontSize: 14 }}>
                {cls.description}
              </p>
            )}
          </Card>

          <Card
            title="Việc cần xử lý & Buổi học sắp tới"
            actions={
              cls.sessions_total > 0 ? (
                <Btn small variant="ghost" onClick={() => setTab('schedule')}>
                  Xem lịch ({cls.sessions_total}) →
                </Btn>
              ) : undefined
            }
          >
            {cls.sessions_need_attendance.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <strong style={{ fontSize: 13.5, display: 'block', marginBottom: 8 }}>
                  Buổi học chưa điểm danh ({cls.sessions_need_attendance.length})
                </strong>
                {cls.sessions_need_attendance.slice(0, 4).map((s) => (
                  <SessionRow key={s.id} s={s} showClass={false} showDate />
                ))}
              </div>
            )}
            {cls.logs_unconfirmed.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                  <strong style={{ fontSize: 13.5 }}>
                    Nhật ký chưa xác nhận ({cls.logs_unconfirmed.length})
                  </strong>
                  <Btn small variant="ghost" onClick={() => setTab('log')}>
                    Mở nhật ký →
                  </Btn>
                </div>
                {cls.logs_unconfirmed.slice(0, 3).map((s) => (
                  <SessionRow
                    key={`log-${s.id}`}
                    s={s}
                    showClass={false}
                    showDate
                    actions={
                      <Btn small variant="secondary" onClick={() => setTab('log')}>
                        Xác nhận sổ
                      </Btn>
                    }
                  />
                ))}
              </div>
            )}
            {cls.upcoming_sessions.length > 0 ? (
              <div>
                <strong style={{ fontSize: 13.5, display: 'block', marginBottom: 8 }}>
                  Buổi học sắp diễn ra ({cls.upcoming_sessions.length})
                </strong>
                {cls.upcoming_sessions.slice(0, 4).map((s) => (
                  <SessionRow key={s.id} s={s} showClass={false} showDate />
                ))}
              </div>
            ) : (
              cls.sessions_need_attendance.length === 0 &&
              cls.logs_unconfirmed.length === 0 && (
                <EmptyState
                  title="Không có công việc tồn đọng"
                  text="Lớp đã hoàn tất điểm danh, xác nhận nhật ký và chưa có lịch buổi mới."
                />
              )
            )}
          </Card>
        </div>
      )}

      {activeTab === 'students' && <StudentsTab cls={cls} onChanged={clsReq.reload} />}
      {activeTab === 'content' && <CourseContentSection cls={cls} onOpenEditClass={() => setEditing(true)} mode="content" />}
      {activeTab === 'schedule' && <ScheduleTab cls={cls} onChanged={clsReq.reload} />}
      {activeTab === 'attendance' && <AttendanceAndResultsTab cls={cls} mode="attendance" />}
      {activeTab === 'exams' && <ClassExamsTab cls={cls} />}
      {activeTab === 'assignments' && <ClassAssignmentsTab cls={cls} onOpenEditClass={() => setEditing(true)} />}
      {activeTab === 'gradebook' && <ClassGradebookTab cls={cls} />}
      {activeTab === 'outcomes' && <ClassOutcomesTab cls={cls} />}
      {activeTab === 'results' && <AttendanceAndResultsTab cls={cls} mode="results" />}
      {activeTab === 'log' && <TeachingLogTab cls={cls} onChanged={clsReq.reload} />}
      {activeTab === 'leave' && <ClassLeaveRequestsPanel classId={cls.id} />}
      {activeTab === 'forum' && <ForumWorkspace mode="class" targetId={cls.id} />}

      {upgradeOpen && (
        <Modal
          title="Nâng cấp phiên bản Snapshot giáo trình cho lớp"
          onClose={() => setUpgradeOpen(false)}
          width={620}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setUpgradeOpen(false)} disabled={upgrading}>Hủy</Btn>
              <Btn
                variant="primary"
                type="submit"
                form="upgrade-snapshot-form"
                loading={upgrading}
                disabled={!targetVersionId || !upgradeConfirmed || !upgradeReason.trim()}
              >
                Xác nhận nâng cấp
              </Btn>
            </>
          }
        >
          <div className="m-semantic-notice" data-tone="warning" style={{ marginBottom: 14 }}>
            <div>
              <strong>Kiểm soát nâng cấp Snapshot:</strong> Lớp hiện đang ghim{' '}
              <strong>{cls.course_version?.version_label || 'bản chưa ghim'}</strong>. Tiến độ xem video & bài làm ở phiên bản cũ sẽ được cô lập theo khóa phiên bản cũ để tránh sai lệch lịch sử.
            </div>
          </div>
          {versionsReq.loading && <Loading rows={2} />}
          {versionsReq.error && <ErrorState error={versionsReq.error} onRetry={versionsReq.reload} />}
          {versionsReq.data && (
            <form id="upgrade-snapshot-form" className="t-form-grid" onSubmit={handleUpgradeSnapshot}>
              <Field label="Chọn Snapshot đích" required wide>
                <UiSelect className="t-input" required value={targetVersionId} onChange={(e) => setTargetVersionId(e.target.value)}>
                  <option value="">-- Chọn phiên bản Snapshot --</option>
                  {versionsReq.data.items.map((v) => (
                    <option key={v.id} value={v.id} disabled={v.id === cls.course_version_id}>
                      {v.version_label} (#{v.version_number}) - {fmtDate(v.published_at)} {v.id === cls.course_version_id ? '(Đang dùng)' : ''}
                    </option>
                  ))}
                </UiSelect>
              </Field>
              <Field label="Lý do nâng cấp (ghi Audit Log)" required wide>
                <input
                  className="t-input"
                  required
                  value={upgradeReason}
                  onChange={(e) => setUpgradeReason(e.target.value)}
                  placeholder="VD: Bổ sung chương ôn tập chuẩn bị thi giữa kỳ"
                />
              </Field>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32 }}>
                  <input type="checkbox" checked={upgradeConfirmed} onChange={(e) => setUpgradeConfirmed(e.target.checked)} />
                  Tôi hiểu thay đổi này chuyển lớp sang Snapshot mới và tách biệt tiến độ theo phiên bản.
                </label>
              </div>
            </form>
          )}
        </Modal>
      )}

      {editing && (
        <EditClassModal
          initial={cls}
          canPickInstructor={Boolean(meReq.data?.can_pick_instructor)}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            clsReq.reload();
          }}
        />
      )}
    </div>
  );
};

