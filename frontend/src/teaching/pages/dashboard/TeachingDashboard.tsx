import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { SessionSummary, learningIntelligenceApi, masterApi, teachingApi } from '../../api';
import {
  Badge,
  Btn,
  Card,
  CodeChip,
  EmptyState,
  ErrorState,
  Loading,
  ProgressMeter,
  SearchInput,
  SegmentedControl,
  errMsg,
  fmtDate,
  fmtDateTime,
  fmtPct,
  fmtTime,
  normalizeViText,
  useAsync,
  useToast,
} from '../../ui';
import { attendanceLink } from '../../components/SessionRow';
import {
  AzureKpiStrip,
  CourseBarCard,
  DeliveryDonutCard,
  WorkCalendarRail,
} from '../../components/AzureDashboardWidgets';
import { IconCalendar, IconCheck, IconClock, IconEye, NavIcon } from '../../components/Icons';

type DashView = 'overview' | 'pending' | 'alerts';
type FeedTab = 'today' | 'attendance' | 'logs' | 'upcoming';
type PendingFilter = 'all' | 'attendance' | 'logs' | 'leaves' | 'academic';

const IconMapPinSmall: React.FC = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const IconUserCircleSmall: React.FC = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <circle cx="12" cy="10" r="3" />
    <path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662" />
  </svg>
);

function deliveryModeLabel(mode?: string | null): string {
  if (mode === 'ONLINE') return 'Trực tuyến';
  if (mode === 'HYBRID') return 'Kết hợp';
  return 'Trực tiếp';
}

const DashSessionList: React.FC<{
  items: SessionSummary[];
  mode: FeedTab;
  showDate?: boolean;
  confirmingId?: string | null;
  onConfirmLog?: (sessionId: string, title: string) => void;
}> = ({ items, mode, showDate = false, confirmingId, onConfirmLog }) => (
  <div className="trn-session-list" role="list">
    {items.map((s) => {
      const isUnconfirmedLog =
        s.confirmation_status !== 'CONFIRMED' && s.confirmation_status !== 'CONFIRMED_LATE';
      const roomText = s.virtual_room
        ? s.virtual_room.room_title
        : s.room_or_link || 'Chưa có phòng học';

      return (
        <article key={s.id} className="trn-session-row" role="listitem">
          <div className="trn-session-row__time">
            <strong>
              {fmtTime(s.start_at)} – {fmtTime(s.end_at)}
            </strong>
            <span className="trn-session-row__date">
              <IconCalendar size={13} />
              <span>{showDate || mode !== 'today' ? fmtDate(s.start_at) : 'Hôm nay'}</span>
            </span>
          </div>

          <div className="trn-session-row__main">
            <div className="trn-session-row__title-line">
              <CodeChip>{s.class_code}</CodeChip>
              <Link className="trn-session-row__link" to={`/teaching/classes/${s.class_id}`}>
                {s.title}
              </Link>
            </div>
            <div className="trn-session-row__meta">
              <span className="trn-session-row__meta-item">
                <IconMapPinSmall />
                <span>{roomText}</span>
              </span>
              {s.instructor_name && (
                <span className="trn-session-row__meta-item">
                  <IconUserCircleSmall />
                  <span>GV: {s.instructor_name}</span>
                </span>
              )}
              {s.marked_count > 0 && (
                <span className="trn-session-row__meta-item tabular-nums">
                  {s.marked_count} đã điểm danh
                </span>
              )}
            </div>
          </div>

          <div className="trn-session-row__right">
            {s.delivery_mode && (
              <span className={`trn-delivery-pill trn-delivery-pill--${s.delivery_mode.toLowerCase()}`}>
                <span className="trn-delivery-pill__dot" aria-hidden="true" />
                {deliveryModeLabel(s.delivery_mode)}
              </span>
            )}

            {mode === 'logs' ? (
              <div className="trn-session-row__status-slot">
                <Badge kind="log" value={s.confirmation_status} />
              </div>
            ) : mode !== 'upcoming' ? (
              <div className="trn-session-row__status-slot">
                <Badge kind="attendanceState" value={s.attendance_state} />
              </div>
            ) : null}

            <div className="trn-session-row__cta-group">
              {mode === 'logs' ? (
                <>
                  {isUnconfirmedLog && onConfirmLog && (
                    <Btn
                      small
                      variant="primary"
                      loading={confirmingId === s.id}
                      onClick={() => onConfirmLog(s.id, `${s.class_code} · ${s.title}`)}
                    >
                      <IconCheck size={14} /> Xác nhận sổ
                    </Btn>
                  )}
                  <Link
                    className="trn-session-row__trailing-link"
                    to={`/teaching/classes/${s.class_id}?tab=log`}
                  >
                    Sổ lớp →
                  </Link>
                </>
              ) : mode === 'upcoming' ? (
                <Link
                  className="trn-session-row__trailing-link"
                  to={`/teaching/classes/${s.class_id}`}
                >
                  Mở lớp →
                </Link>
              ) : (
                s.session_status !== 'CANCELLED' &&
                s.attendance_state !== 'NOT_STARTED' && (
                  <Link
                    className={`t-btn t-btn--small ${
                      s.attendance_state === 'NEEDS_ATTENDANCE'
                        ? 't-btn--primary'
                        : 't-btn--secondary'
                    }`}
                    to={attendanceLink(s)}
                  >
                    {s.attendance_state === 'NEEDS_ATTENDANCE' ? (
                      <>
                        <IconCheck size={14} /> Điểm danh
                      </>
                    ) : (
                      'Xem sổ'
                    )}
                  </Link>
                )
              )}
            </div>
          </div>
        </article>
      );
    })}
  </div>
);

export const TeachingDashboard: React.FC = () => {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => teachingApi.dashboard(), []);
  const me = useAsync(() => teachingApi.me(), []);
  const pendingLeaves = useAsync(() => masterApi.listStaffLeaveRequests({ status: 'PENDING' }), []);
  const liAccessReq = useAsync(() => learningIntelligenceApi.access().catch(() => ({ visible: false })), []);
  const deptSummary = useAsync(
    () => (me.data?.user?.department_id ? teachingApi.getDepartmentSummary(me.data.user.department_id) : Promise.resolve(null)),
    [me.data?.user?.department_id]
  );

  const [sp, setSp] = useSearchParams();
  const rawView = sp.get('view');
  const view: DashView = rawView === 'pending' || rawView === 'alerts' ? rawView : 'overview';
  const setView = (nextView: DashView) => {
    const next = new URLSearchParams(sp);
    if (nextView === 'overview') next.delete('view');
    else next.set('view', nextView);
    setSp(next, { replace: true });
  };

  const [feedTab, setFeedTab] = useState<FeedTab>('today');
  const [expandedFeed, setExpandedFeed] = useState(false);
  const [pendingFilter, setPendingFilter] = useState<PendingFilter>('all');
  const [alertQuery, setAlertQuery] = useState('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [batchConfirming, setBatchConfirming] = useState(false);
  const [reviewingLeaveId, setReviewingLeaveId] = useState<string | null>(null);
  const autoTabAppliedRef = useRef(false);

  useEffect(() => {
    if (!data || autoTabAppliedRef.current) return;
    autoTabAppliedRef.current = true;
    if (data.today_sessions.length > 0) return;
    if (data.sessions_need_attendance.length > 0) {
      setFeedTab('attendance');
    } else if (data.logs_unconfirmed.length > 0) {
      setFeedTab('logs');
    } else if (data.upcoming_sessions.length > 0) {
      setFeedTab('upcoming');
    }
  }, [data]);

  const roles = me.data?.user?.roles || [];
  const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
  const isUnitHead = roles.includes('HEAD_OF_UNIT');
  const isHod = roles.includes('HEAD_OF_DEPARTMENT');
  const isStaff = roles.includes('ACADEMIC_STAFF');
  const roleHeaderLabel = isAdmin
    ? 'Tổng quan Quản trị & Đào tạo'
    : isUnitHead
      ? 'Tổng quan Trưởng đơn vị'
      : isHod
        ? 'Tổng quan Trưởng bộ môn'
        : isStaff
          ? 'Tổng quan Giáo vụ đào tạo'
          : 'Tổng quan Giảng dạy';

  const leaveItems = pendingLeaves.data?.items || [];
  const pendingLeavesCount = leaveItems.length || data?.leave_requests_pending || 0;
  const academicPendingSyllabi = deptSummary.data?.pending_syllabus_courses || [];
  const academicPendingCurricula = deptSummary.data?.pending_curricula || [];
  const academicPendingCount =
    isHod || isStaff ? academicPendingSyllabi.length + academicPendingCurricula.length : 0;

  const todayDone = data
    ? Math.max(
        0,
        data.today_sessions.length -
          data.sessions_need_attendance.filter((s) => data.today_sessions.some((t) => t.id === s.id)).length
      )
    : 0;
  const todayTotal = data?.today_sessions.length || 0;
  const unconfirmedCount = data?.logs_unconfirmed.length || 0;
  const studentAlertPct =
    data && data.counts.students > 0
      ? Math.max(0, Math.round(((data.counts.students - data.low_attendance.length) / data.counts.students) * 100))
      : 100;
  const totalPending =
    (data?.sessions_need_attendance.length || 0) +
    unconfirmedCount +
    pendingLeavesCount +
    academicPendingCount;

  const periodLabel = `Tháng ${String(new Date().getMonth() + 1).padStart(2, '0')}/${new Date().getFullYear()}`;
  const departmentLabel =
    deptSummary.data?.department?.name || (isAdmin ? 'Toàn hệ thống đào tạo' : 'Không gian giảng dạy');

  const handleConfirmLog = async (sessionId: string, labelTitle: string) => {
    setConfirmingId(sessionId);
    try {
      await teachingApi.confirmLog(sessionId);
      toast({ tone: 'success', title: 'Đã xác nhận nhật ký giảng dạy', detail: labelTitle });
      reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể xác nhận sổ đầu bài', detail: errMsg(err) });
    } finally {
      setConfirmingId(null);
    }
  };

  const handleConfirmAllLogs = async () => {
    const queue = data?.logs_unconfirmed || [];
    if (queue.length === 0) return;
    setBatchConfirming(true);
    let okCount = 0;
    let firstErr: unknown = null;
    try {
      for (const s of queue) {
        try {
          await teachingApi.confirmLog(s.id);
          okCount += 1;
        } catch (err) {
          if (!firstErr) firstErr = err;
        }
      }
      if (okCount > 0) {
        toast({
          tone: firstErr ? 'info' : 'success',
          title: `Đã xác nhận ${okCount}/${queue.length} nhật ký giảng dạy`,
          detail: firstErr ? errMsg(firstErr) : undefined,
        });
        reload();
      } else if (firstErr) {
        toast({ tone: 'error', title: 'Không thể xác nhận sổ đầu bài', detail: errMsg(firstErr) });
      }
    } finally {
      setBatchConfirming(false);
    }
  };

  const handleReviewLeave = async (
    id: string | number,
    decision: 'APPROVED' | 'REJECTED',
    studentName: string
  ) => {
    const key = String(id);
    setReviewingLeaveId(key);
    try {
      await masterApi.reviewLeaveRequest(id, { decision });
      toast({
        tone: decision === 'APPROVED' ? 'success' : 'info',
        title: decision === 'APPROVED' ? `Đã duyệt đơn nghỉ của ${studentName}` : `Đã từ chối đơn nghỉ của ${studentName}`,
      });
      pendingLeaves.reload();
      reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể xử lý đơn xin nghỉ', detail: errMsg(err) });
    } finally {
      setReviewingLeaveId(null);
    }
  };

  const activeFeedItems = useMemo(() => {
    if (!data) return [];
    if (feedTab === 'today') return data.today_sessions;
    if (feedTab === 'attendance') return data.sessions_need_attendance;
    if (feedTab === 'logs') return data.logs_unconfirmed;
    return data.upcoming_sessions;
  }, [data, feedTab]);

  const visibleFeedItems = expandedFeed ? activeFeedItems : activeFeedItems.slice(0, 4);

  const filteredAlerts = useMemo(() => {
    const rows = data?.low_attendance || [];
    const q = normalizeViText(alertQuery);
    if (!q) return rows;
    return rows.filter((s) =>
      normalizeViText(`${s.full_name} ${s.code} ${s.class_code}`).includes(q)
    );
  }, [data?.low_attendance, alertQuery]);

  const priorityHeadline = useMemo(() => {
    if (!data) return '';
    if (todayTotal > 0) {
      return `Hôm nay có ${todayTotal} buổi học (${todayDone}/${todayTotal} đã điểm danh)`;
    }
    if (totalPending > 0) {
      return `Bạn đang có ${totalPending} đầu việc cần hoàn tất`;
    }
    if (data.low_attendance.length > 0) {
      return `Có ${data.low_attendance.length} học viên cần lưu ý chuyên cần`;
    }
    return '';
  }, [data, todayTotal, todayDone, totalPending]);

  return (
    <div className="t-page bento-page">
      <div className="trn-dash-head">
        <div className="trn-dash-head__copy">
          <h1 className="trn-dash-head__title">{roleHeaderLabel}</h1>
          <div className="trn-dash-meta">
            {me.data?.user?.full_name && (
              <span className="trn-dash-meta__item">
                <strong>{me.data.user.full_name}</strong>
              </span>
            )}
            <span className="trn-dash-meta__item">
              <NavIcon name="departments" size={14} />
              <span>{departmentLabel}</span>
            </span>
            <span className="trn-dash-meta__item tabular-nums">
              <IconCalendar size={14} />
              <span>{periodLabel}</span>
            </span>
          </div>
        </div>

        <div className="bento-context__right">
          {liAccessReq.data?.visible && (
            <Link className="t-btn t-btn--small t-btn--secondary" to="/teaching/intelligence">
              Phân tích học tập
            </Link>
          )}
          <SegmentedControl
            size="sm"
            ariaLabel="Chế độ xem tổng quan"
            value={view}
            onChange={setView}
            options={[
              { value: 'overview', label: 'Tổng quan' },
              {
                value: 'pending',
                label: 'Chờ xử lý',
                count: totalPending,
              },
              {
                value: 'alerts',
                label: 'Cảnh báo',
                count: data?.low_attendance.length || 0,
              },
            ]}
          />
        </div>
      </div>

      {loading && !data && <Loading rows={4} />}
      {error && <ErrorState error={error} onRetry={reload} />}

      {data && view === 'overview' && (
        <div className="azure-dash-grid">
          <div className="azure-dash-main">
            {priorityHeadline && totalPending > 0 && (
              <section className="trn-dash-priority" aria-label="Việc cần chú ý hôm nay">
                <div className="trn-dash-priority__copy">
                  <span className="edu-symbol edu-symbol--primary" aria-hidden="true">
                    <IconClock size={18} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <p className="trn-dash-priority__title">{priorityHeadline}</p>
                    <p className="trn-dash-priority__sub tabular-nums">
                      {data.sessions_need_attendance.length} buổi chờ điểm danh · {unconfirmedCount} nhật ký chưa xác nhận ·{' '}
                      {pendingLeavesCount} đơn xin nghỉ phép
                      {academicPendingCount > 0 ? ` · ${academicPendingCount} duyệt học thuật` : ''}
                    </p>
                  </div>
                </div>
                <div className="trn-dash-priority__actions">
                  {totalPending > 0 && (
                    <Btn small variant="primary" onClick={() => setView('pending')}>
                      Xử lý ngay ({totalPending}) →
                    </Btn>
                  )}
                  {data.low_attendance.length > 0 && (
                    <Btn small variant="secondary" onClick={() => setView('alerts')}>
                      Cảnh báo ({data.low_attendance.length})
                    </Btn>
                  )}
                </div>
              </section>
            )}

            <AzureKpiStrip
              data={data}
              pendingLeavesCount={pendingLeavesCount}
              academicPendingCount={academicPendingCount}
              studentAlertPct={studentAlertPct}
              onOpenPending={() => setView('pending')}
              onOpenAlerts={data.low_attendance.length > 0 ? () => setView('alerts') : undefined}
            />

            <section className="bento-card trn-session-card" aria-label="Hoạt động giảng dạy & Sổ đầu bài">
              <div className="bento-card__head trn-session-card__head">
                <SegmentedControl
                  size="sm"
                  ariaLabel="Chọn danh sách buổi dạy"
                  value={feedTab}
                  onChange={(next) => {
                    setFeedTab(next);
                    setExpandedFeed(false);
                  }}
                  options={[
                    { value: 'today', label: 'Hôm nay', count: data.today_sessions.length },
                    { value: 'attendance', label: 'Điểm danh', count: data.sessions_need_attendance.length },
                    { value: 'logs', label: 'Nhật ký', count: data.logs_unconfirmed.length },
                    { value: 'upcoming', label: 'Sắp tới', count: data.upcoming_sessions.length },
                  ]}
                />
                <div className="trn-session-card__head-actions">
                  {feedTab === 'logs' && data.logs_unconfirmed.length > 1 && (
                    <Btn small variant="primary" loading={batchConfirming} onClick={handleConfirmAllLogs}>
                      <IconCheck size={14} /> Xác nhận tất cả ({data.logs_unconfirmed.length})
                    </Btn>
                  )}
                  <Link className="trn-session-row__trailing-link" to="/teaching/schedule">
                    Xem lịch dạy →
                  </Link>
                </div>
              </div>

              {activeFeedItems.length === 0 ? (
                <div className="trn-session-card__empty">
                  <EmptyState
                    title={
                      feedTab === 'today'
                        ? 'Hôm nay không có buổi dạy'
                        : feedTab === 'attendance'
                          ? 'Không có buổi đang chờ điểm danh'
                          : feedTab === 'logs'
                            ? 'Tất cả nhật ký giảng dạy đã được xác nhận'
                            : 'Chưa có lịch dạy sắp tới'
                    }
                  />
                </div>
              ) : (
                <DashSessionList
                  items={visibleFeedItems}
                  mode={feedTab}
                  confirmingId={confirmingId}
                  onConfirmLog={handleConfirmLog}
                />
              )}

              {activeFeedItems.length > 4 && (
                <div className="azure-panel__foot trn-session-card__foot">
                  <span className="tabular-nums">
                    Đang hiển thị {visibleFeedItems.length} / {activeFeedItems.length} buổi
                  </span>
                  <button
                    type="button"
                    className="t-btn t-btn--small t-btn--ghost"
                    onClick={() => setExpandedFeed((v) => !v)}
                  >
                    {expandedFeed ? 'Thu gọn' : `Xem thêm ${activeFeedItems.length - 4} buổi`}
                  </button>
                </div>
              )}
            </section>

            <div className="azure-analytics-grid" style={{ gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 1fr)' }}>
              <CourseBarCard data={data} />
              <DeliveryDonutCard data={data} />
            </div>

            {deptSummary.data && (isHod || isStaff) && academicPendingCount > 0 && (
              <section className="bento-card" aria-label="Duyệt học thuật trong bộ môn">
                <div className="bento-card__head">
                  <div>
                    <h2>Phê duyệt học thuật: {deptSummary.data.department.name}</h2>
                    <span className="bento-muted tabular-nums">
                      {academicPendingSyllabi.length} đề cương · {academicPendingCurricula.length} khung CT chờ duyệt
                    </span>
                  </div>
                  <Link className="bento-pill-action" to="/teaching/courses">
                    Mở danh sách môn →
                  </Link>
                </div>
                <div className="bento-row-list">
                  {academicPendingSyllabi.slice(0, 4).map((crs) => (
                    <div key={crs.id} className="bento-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <CodeChip>{crs.code}</CodeChip>
                          <strong>{crs.title}</strong>
                        </div>
                        <span className="t-sub">
                          Giảng viên: {crs.instructor_name} · Trạng thái: {crs.syllabus_status || crs.status}
                        </span>
                      </div>
                      <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/courses/${crs.id}`}>
                        {isHod ? 'Xem & Duyệt' : 'Chi tiết'}
                      </Link>
                    </div>
                  ))}
                  {academicPendingCurricula.slice(0, 3).map((cur) => (
                    <div key={cur.id} className="bento-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <CodeChip>{cur.code}</CodeChip>
                          <strong>Khung CT: {cur.title}</strong>
                        </div>
                        <span className="t-sub">Năm học: {cur.academic_year || '—'} · Chờ phê duyệt</span>
                      </div>
                      <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/curricula/${cur.id}`}>
                        Xem khung CT
                      </Link>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          <WorkCalendarRail
            calendarSessions={data.calendar_sessions || []}
            fallbackTodaySessions={data.today_sessions}
          />
        </div>
      )}

      {data && view === 'pending' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <SegmentedControl
              size="sm"
              ariaLabel="Lọc đầu việc chờ xử lý"
              value={pendingFilter}
              onChange={setPendingFilter}
              options={[
                { value: 'all', label: 'Tất cả', count: totalPending },
                { value: 'attendance', label: 'Điểm danh', count: data.sessions_need_attendance.length },
                { value: 'logs', label: 'Nhật ký', count: data.logs_unconfirmed.length },
                { value: 'leaves', label: 'Đơn xin nghỉ', count: leaveItems.length },
                ...(isHod || isStaff
                  ? [{ value: 'academic' as PendingFilter, label: 'Duyệt học thuật', count: academicPendingCount }]
                  : []),
              ]}
            />

            {data.logs_unconfirmed.length > 1 && (pendingFilter === 'all' || pendingFilter === 'logs') && (
              <Btn small variant="primary" loading={batchConfirming} onClick={handleConfirmAllLogs}>
                <IconCheck size={14} /> Xác nhận tất cả nhật ký ({data.logs_unconfirmed.length})
              </Btn>
            )}
          </div>

          {totalPending === 0 ? (
            <Card>
              <EmptyState
                title="Không còn đầu việc nào tồn đọng"
                text="Tất cả buổi điểm danh, nhật ký giảng dạy và đơn xin nghỉ trong phạm vi của bạn đều đã được xử lý."
              />
            </Card>
          ) : (
            <>
              {(pendingFilter === 'all' || pendingFilter === 'attendance') &&
                data.sessions_need_attendance.length > 0 && (
                  <Card padded={false} title={`Buổi học chờ điểm danh (${data.sessions_need_attendance.length})`}>
                    <DashSessionList items={data.sessions_need_attendance} mode="attendance" showDate />
                  </Card>
                )}

              {(pendingFilter === 'all' || pendingFilter === 'logs') &&
                data.logs_unconfirmed.length > 0 && (
                  <Card
                    padded={false}
                    title={`Nhật ký giảng dạy chưa xác nhận (${data.logs_unconfirmed.length})`}
                    actions={
                      data.logs_unconfirmed.length > 1 ? (
                        <Btn small variant="secondary" loading={batchConfirming} onClick={handleConfirmAllLogs}>
                          Xác nhận tất cả
                        </Btn>
                      ) : undefined
                    }
                  >
                    <DashSessionList
                      items={data.logs_unconfirmed}
                      mode="logs"
                      showDate
                      confirmingId={confirmingId}
                      onConfirmLog={handleConfirmLog}
                    />
                  </Card>
                )}

              {(pendingFilter === 'all' || pendingFilter === 'leaves') &&
                (leaveItems.length > 0 || pendingFilter === 'leaves') && (
                  <Card
                    title={`Đơn xin nghỉ phép chờ duyệt (${leaveItems.length})`}
                    actions={
                      <Link className="t-btn t-btn--small t-btn--ghost" to="/teaching/leave-requests">
                        Mở trang Đơn nghỉ →
                      </Link>
                    }
                  >
                    {pendingLeaves.loading ? (
                      <Loading rows={2} />
                    ) : leaveItems.length === 0 ? (
                      <EmptyState title="Không có đơn xin nghỉ chờ duyệt" />
                    ) : (
                      <div className="bento-row-list">
                        {leaveItems.map((reqItem) => {
                          const key = String(reqItem.id);
                          const busy = reviewingLeaveId === key;
                          return (
                            <div key={key} className="bento-row">
                              <div style={{ minWidth: 0, flex: '1 1 280px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <CodeChip>{reqItem.class_code}</CodeChip>
                                  <strong>{reqItem.student_name}</strong>
                                </div>
                                <span className="t-sub">
                                  {reqItem.session_title ? `${reqItem.session_title} · ` : ''}
                                  {reqItem.scheduled_start_at ? `${fmtDateTime(reqItem.scheduled_start_at)} · ` : ''}
                                  {reqItem.reason}
                                </span>
                              </div>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Btn
                                  small
                                  variant="primary"
                                  disabled={busy}
                                  loading={busy}
                                  onClick={() => handleReviewLeave(reqItem.id, 'APPROVED', reqItem.student_name || 'học viên')}
                                >
                                  Duyệt
                                </Btn>
                                <Btn
                                  small
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => handleReviewLeave(reqItem.id, 'REJECTED', reqItem.student_name || 'học viên')}
                                >
                                  Từ chối
                                </Btn>
                                <Link className="t-btn t-btn--small t-btn--ghost" to={`/teaching/classes/${reqItem.class_id}?tab=leave`}>
                                  Chi tiết
                                </Link>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>
                )}

              {(isHod || isStaff) &&
                (pendingFilter === 'all' || pendingFilter === 'academic') &&
                academicPendingCount > 0 && (
                  <Card title={`Đề cương & Khung chương trình chờ duyệt (${academicPendingCount})`}>
                    <div className="bento-row-list">
                      {academicPendingSyllabi.map((crs) => (
                        <div key={crs.id} className="bento-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <CodeChip>{crs.code}</CodeChip>
                              <strong>{crs.title}</strong>
                            </div>
                            <span className="t-sub">
                              Giảng viên: {crs.instructor_name} · {crs.syllabus_status || crs.status}
                            </span>
                          </div>
                          <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/courses/${crs.id}`}>
                            Xem &amp; Duyệt
                          </Link>
                        </div>
                      ))}
                      {academicPendingCurricula.map((cur) => (
                        <div key={cur.id} className="bento-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <CodeChip>{cur.code}</CodeChip>
                              <strong>Khung CT: {cur.title}</strong>
                            </div>
                            <span className="t-sub">Năm học: {cur.academic_year || '—'}</span>
                          </div>
                          <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/curricula/${cur.id}`}>
                            Xem khung CT
                          </Link>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}
            </>
          )}
        </div>
      )}

      {data && view === 'alerts' && (
        <Card
          title={`Học viên có tỷ lệ chuyên cần dưới ngưỡng (${filteredAlerts.length})`}
          actions={
            data.low_attendance.length > 0 ? (
              <div style={{ width: 'min(280px, 100%)' }}>
                <SearchInput
                  value={alertQuery}
                  onChange={setAlertQuery}
                  placeholder="Tìm học viên, mã SV, lớp..."
                  label="Tìm học viên cảnh báo chuyên cần"
                />
              </div>
            ) : undefined
          }
        >
          <p className="t-sub" style={{ marginTop: -8, marginBottom: 12 }}>
            Ngưỡng cảnh báo hiện tại: dưới {data.attendance_policy.warning_threshold_pct}%.
          </p>
          {data.low_attendance.length === 0 ? (
            <EmptyState title="Không có học viên cần lưu ý" text="Tất cả học viên đều đạt tỷ lệ chuyên cần an toàn." />
          ) : filteredAlerts.length === 0 ? (
            <EmptyState
              title="Không tìm thấy học viên phù hợp"
              action={
                <Btn small variant="secondary" onClick={() => setAlertQuery('')}>
                  Đặt lại tìm kiếm
                </Btn>
              }
            />
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th className="t-code-col">Mã HV</th>
                    <th>Học viên</th>
                    <th className="t-code-col">Mã lớp</th>
                    <th style={{ minWidth: 180 }}>Mức chuyên cần</th>
                    <th className="t-num-col">Tỷ lệ (%)</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAlerts.map((s) => {
                    const pct = Math.max(0, Math.min(100, Math.round(s.rate)));
                    return (
                      <tr key={`${s.class_id}-${s.student_id}`}>
                        <td className="t-code-col">{s.code}</td>
                        <td><strong>{s.full_name}</strong></td>
                        <td className="t-code-col">
                          <Link className="t-row-link" to={`/teaching/classes/${s.class_id}?tab=results`}>
                            {s.class_code}
                          </Link>
                        </td>
                        <td>
                          <ProgressMeter value={pct} total={100} label={`Chuyên cần ${s.full_name}`} />
                        </td>
                        <td className="t-num-col tabular-nums" style={{ color: 'var(--status-danger)', fontWeight: 700 }}>
                          {Number(s.rate).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                        </td>
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            <Link
                              className="t-icon-action"
                              to={`/teaching/classes/${s.class_id}?tab=results`}
                              aria-label={`Xem chi tiết chuyên cần ${s.full_name}`}
                              title="Xem chi tiết chuyên cần"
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
    </div>
  );
};
