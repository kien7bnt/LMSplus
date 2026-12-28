import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApexOptions } from 'apexcharts';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import { LearnLesson, WikiPageItem, learningIntelligenceApi, masterApi, saveBlob, teachingApi } from '../../api';
import { personalApi } from '../../../personal/api';
import { BlockList } from '../../BlockRenderer';
import { ApexChart, getChartPalette } from '../../components/ApexChart';
import {
  Badge, Btn, Card, CodeChip, ContentTypeSymbol, EmptyState, ErrorState, Loading, Modal, PageHeader, ProgressMeter, SearchInput, SegmentedControl, StatCard, Tabs, Tone, ViewModeToggle,
  displayClassTitle, errMsg, fmtDate, fmtDateTime, fmtDecimal, fmtPct, fmtScore, fmtTime, fmtWeekday, label, normalizeViText, useAsync, useToast,
} from '../../ui';
import { StudentAssignmentsPage, StudentExamsPage } from './StudentAssessmentPages';
import { StudentLeaveRequestsPage } from '../schedule/LeaveRequestsPage';
import { StudentWikiPanel } from '../shared/WikiPanel';
import { ForumWorkspace } from '../shared/ForumPanel';
import { WikiAnnotatedText, WikiReaderProvider } from '../../WikiText';
import { IconBookOpen, IconCalendar, IconCheck } from '../../components/Icons';
import { OutcomeStatusPill, formatOutcomeLabel } from '../../components/OutcomeHelpers';

// ------------------------------------------------------------------ /learn — Trang chủ học viên

function formatRelativeVi(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return fmtDate(iso);
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return 'Hôm qua';
  if (diffDay < 7) return `${diffDay} ngày trước`;
  return fmtDate(iso);
}

function formatDueLabelVi(iso: string | null | undefined, kind: 'due' | 'session'): string {
  if (!iso) return kind === 'due' ? 'Đang mở' : 'Đang cập nhật';
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return fmtDate(iso);
  const now = new Date();
  const diffMs = target.getTime() - now.getTime();
  if (kind === 'session') {
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
    const dayDiff = Math.round((startTarget - startToday) / 86400000);
    if (dayDiff === 0) return `Hôm nay · ${fmtTime(iso)}`;
    if (dayDiff === 1) return `Ngày mai · ${fmtTime(iso)}`;
    return `${fmtTime(iso)} · ${fmtDate(iso)}`;
  }
  if (diffMs < 0) return 'Đã quá hạn';
  const diffHours = Math.ceil(diffMs / 3600000);
  if (diffHours < 24) return `Còn ${diffHours} giờ`;
  const diffDays = Math.ceil(diffMs / 86400000);
  return `Còn ${diffDays} ngày`;
}

function parseDateTile(iso: string | null | undefined): { month: string; day: string } {
  if (!iso) return { month: 'Mở', day: '•' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { month: 'Mở', day: '•' };
  const parts = new Intl.DateTimeFormat('en-GB', {
    month: 'numeric',
    day: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).formatToParts(d);
  const m = parts.find((p) => p.type === 'month')?.value || '';
  const day = parts.find((p) => p.type === 'day')?.value || '';
  return { month: `Th${m}`, day };
}

export const StudentHomePage: React.FC = () => {
  const toast = useToast();
  const overviewReq = useAsync(() => masterApi.getStudentOverview(), []);
  const classesReq = useAsync(() => teachingApi.learnClasses(), []);
  const learnOutcomesReq = useAsync(() => masterApi.getLearnOutcomes().catch(() => ({ items: [] })), []);
  const liAccessReq = useAsync(() => learningIntelligenceApi.access().catch(() => ({ visible: false })), []);
  const personalOverviewReq = useAsync(
    () =>
      personalApi
        .studentOverview()
        .catch(() => ({ live_sessions: [], upcoming_sessions: [], past_sessions: [], direct_assignments: [] })),
    []
  );
  const [sp, setSp] = useSearchParams();
  const [code, setCode] = useState('');
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const view: 'overview' | 'classes' = sp.get('view') === 'classes' ? 'classes' : 'overview';
  const setView = (nextView: 'overview' | 'classes') => {
    const next = new URLSearchParams(sp);
    if (nextView === 'overview') next.delete('view');
    else next.set('view', nextView);
    setSp(next, { replace: true });
  };
  const [classQuery, setClassQuery] = useState('');
  const [classViewMode, setClassViewMode] = useState<'grid' | 'table'>('grid');
  const [joiningSessionId, setJoiningSessionId] = useState<string | null>(null);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const [joinResult, setJoinResult] = useState<{
    sessionTitle: string;
    join_url: string;
    provider: string;
    meeting_code: string | null;
    passcode: string | null;
    lms_join_token: string | null;
    is_sandbox_room?: boolean;
  } | null>(null);

  const handleJoinOnline = async (sessionId: string, sessionTitle: string) => {
    setJoiningSessionId(sessionId);
    try {
      const res = await teachingApi.joinVirtualRoom(sessionId);
      setJoinResult({
        sessionTitle,
        join_url: res.join_url,
        provider: res.provider,
        meeting_code: res.external_meeting_id,
        passcode: res.passcode,
        lms_join_token: res.lms_join_token,
        is_sandbox_room: Boolean(res.is_sandbox_room),
      });
      if (res.is_sandbox_room) {
        toast({
          tone: 'info',
          title: 'Phòng học đang dùng link mô phỏng (Sandbox)',
          detail: `Không tự mở ${label('virtualProvider', res.provider)} vì link Sandbox chưa nối phòng thật${res.provider === 'ZOOM' ? ' (lỗi 3.001)' : ''}.`,
        });
      } else {
        toast({
          tone: 'success',
          title: 'Đã ghi nhận tham gia lớp học trực tuyến',
          detail: `Hệ thống đã gắn mã định danh điểm danh tự động cho tài khoản của bạn.`,
        });
        if (res.join_url && typeof window !== 'undefined') {
          window.open(res.join_url, '_blank', 'noopener,noreferrer');
        }
      }
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể vào phòng trực tuyến', detail: errMsg(err) });
    } finally {
      setJoiningSessionId(null);
    }
  };

  const submitCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.replace(/\s+/g, '');
    if (trimmed.length !== 6) {
      toast({ tone: 'error', title: 'Mã điểm danh gồm 6 chữ số' });
      return;
    }
    setCheckingIn(true);
    try {
      const res = await teachingApi.checkIn(trimmed);
      setCode('');
      setCheckInOpen(false);
      toast({
        tone: 'success',
        title: res.already_checked_in ? 'Bạn đã điểm danh buổi này rồi' : `Điểm danh thành công: ${label('attendance', res.status)}`,
        detail: res.session_title,
      });
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể điểm danh', detail: errMsg(err) });
    } finally {
      setCheckingIn(false);
    }
  };

  const ov = overviewReq.data;
  const classesList = classesReq.data?.items || [];
  const filteredLearnClasses = useMemo(() => {
    const q = normalizeViText(classQuery);
    if (!q) return classesList;
    return classesList.filter((cls) =>
      normalizeViText(`${cls.code} ${cls.title} ${cls.subject || ''} ${cls.instructor_name || ''}`).includes(q)
    );
  }, [classesList, classQuery]);

  const heroTarget = useMemo(() => {
    if (ov?.continue_learning) {
      const matched = classesList.find((c) => c.id === ov.continue_learning!.class_id);
      const completedCount = Number(matched?.progress?.completed ?? 0);
      const totalCount = Number(matched?.progress?.total ?? 0);
      const pct = totalCount > 0
        ? Math.min(100, Math.max(0, Math.round((completedCount / totalCount) * 100)))
        : Math.min(100, Math.max(0, Math.round(ov.overall_progress_pct || 0)));
      const classCode = ov.continue_learning.class_code || matched?.code || matched?.subject;
      return {
        eyebrow: classCode ? `Đang học · ${classCode}` : 'Đang học',
        title: matched ? displayClassTitle(matched) : ov.continue_learning.class_title,
        subtitle: `Bài học hiện tại: ${ov.continue_learning.lesson_title}`,
        progressLabel: totalCount > 0 ? `${completedCount}/${totalCount} bài · ${pct}%` : `${pct}%`,
        pct,
        ctaLabel: 'Tiếp tục bài học',
        to: `/learn/classes/${ov.continue_learning.class_id}/lessons/${ov.continue_learning.lesson_id}`,
      };
    }
    const firstClass = classesList.find((c) => c.resume_lesson_id) || classesList[0];
    if (firstClass) {
      const completedCount = Number(firstClass.progress?.completed ?? 0);
      const totalCount = Number(firstClass.progress?.total ?? 0);
      const pct = totalCount > 0
        ? Math.min(100, Math.max(0, Math.round((completedCount / totalCount) * 100)))
        : 0;
      return {
        eyebrow: `${completedCount > 0 ? 'Đang học' : 'Môn học'} · ${firstClass.code}`,
        title: displayClassTitle(firstClass),
        subtitle: firstClass.subject ? `Chuyên đề: ${firstClass.subject}` : `Giảng viên: ${firstClass.instructor_name || 'Đang cập nhật'}`,
        progressLabel: totalCount > 0 ? `${completedCount}/${totalCount} bài · ${pct}%` : 'Chưa có bài học',
        pct,
        ctaLabel: firstClass.resume_lesson_id ? (completedCount > 0 ? 'Tiếp tục học' : 'Bắt đầu học') : 'Vào lớp học',
        to: firstClass.resume_lesson_id
          ? `/learn/classes/${firstClass.id}/lessons/${firstClass.resume_lesson_id}`
          : `/learn/classes/${firstClass.id}`,
      };
    }
    return null;
  }, [ov, classesList]);

  const upcomingItems = useMemo(() => {
    if (!ov) return [];
    const rows: Array<{
      key: string;
      title: string;
      meta: string;
      dateIso: string | null;
      sortTs: number;
      tone: 'danger' | 'warning' | 'info' | 'accent';
      to: string;
    }> = [];
    for (const ex of ov.pending_exams) {
      const ts = ex.close_at ? new Date(ex.close_at).getTime() : Number.MAX_SAFE_INTEGER - 1;
      rows.push({
        key: `exam-${ex.id}`,
        title: ex.title,
        meta: `${ex.class_code} · ${formatDueLabelVi(ex.close_at, 'due')}`,
        dateIso: ex.close_at,
        sortTs: Number.isNaN(ts) ? Number.MAX_SAFE_INTEGER : ts,
        tone: 'danger',
        to: `/learn/classes/${ex.class_id}?tab=exams`,
      });
    }
    for (const asg of ov.pending_assignments) {
      const ts = asg.due_at ? new Date(asg.due_at).getTime() : Number.MAX_SAFE_INTEGER - 1;
      rows.push({
        key: `asg-${asg.id}`,
        title: asg.title,
        meta: `${asg.class_code} · ${formatDueLabelVi(asg.due_at, 'due')}`,
        dateIso: asg.due_at,
        sortTs: Number.isNaN(ts) ? Number.MAX_SAFE_INTEGER : ts,
        tone: 'warning',
        to: `/learn/classes/${asg.class_id}?tab=assignments`,
      });
    }
    for (const s of ov.upcoming_sessions) {
      const ts = s.scheduled_start_at ? new Date(s.scheduled_start_at).getTime() : Number.MAX_SAFE_INTEGER;
      rows.push({
        key: `ses-${s.session_id}`,
        title: s.session_title,
        meta: `${s.class_code} · ${formatDueLabelVi(s.scheduled_start_at, 'session')}`,
        dateIso: s.scheduled_start_at,
        sortTs: Number.isNaN(ts) ? Number.MAX_SAFE_INTEGER : ts,
        tone: s.delivery_mode === 'ONLINE' ? 'accent' : 'info',
        to: `/learn/classes/${s.class_id}`,
      });
    }
    return rows.sort((a, b) => a.sortTs - b.sortTs).slice(0, 5);
  }, [ov]);

  const activeUpcomingCount = ov
    ? ov.pending_assignments_count + ov.pending_exams_count + ov.upcoming_sessions.length
    : 0;

  const recentActivities = useMemo(() => {
    if (!ov) return [];
    const rows: Array<{
      key: string;
      title: string;
      time: string;
      sortTs: number;
      tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
    }> = [];
    for (const g of ov.recent_grades) {
      const ts = new Date(g.updated_at).getTime() || 0;
      rows.push({
        key: `grade-${g.id}`,
        title: `Đã có điểm: ${g.title} (${g.score}/${g.max_score})`,
        time: formatRelativeVi(g.updated_at),
        sortTs: ts,
        tone: 'success',
      });
    }
    for (const f of ov.recent_forum_activity) {
      const ts = new Date(f.last_activity_at).getTime() || 0;
      rows.push({
        key: `forum-${f.id}`,
        title: `Thảo luận: ${f.title}`,
        time: formatRelativeVi(f.last_activity_at),
        sortTs: ts,
        tone: 'info',
      });
    }
    for (const n of ov.notifications?.items || []) {
      const ts = new Date(n.created_at).getTime() || 0;
      rows.push({
        key: `notif-${n.id}`,
        title: n.title,
        time: formatRelativeVi(n.created_at),
        sortTs: ts,
        tone: n.is_read ? 'neutral' : 'warning',
      });
    }
    return rows.sort((a, b) => b.sortTs - a.sortTs).slice(0, 5);
  }, [ov]);

  const progressClasses = useMemo(
    () =>
      classesList
        .filter((cls) => Number(cls.progress?.total ?? 0) > 0)
        .slice(0, 5),
    [classesList]
  );

  const studentProgressOptions = useMemo<ApexOptions>(() => {
    const p = getChartPalette();
    const colWidth = progressClasses.length <= 2 ? '32%' : '44%';
    return {
      chart: { type: 'bar' },
      colors: [p.chart2],
      plotOptions: {
        bar: {
          horizontal: false,
          columnWidth: colWidth,
          borderRadius: 6,
          borderRadiusApplication: 'end',
          dataLabels: { position: 'top' },
          colors: {
            backgroundBarColors: [p.surfaceSubtle],
            backgroundBarOpacity: 1,
            backgroundBarRadius: 6,
          },
        },
      },
      dataLabels: {
        enabled: true,
        offsetY: -20,
        style: { fontSize: '11px', fontWeight: 700, colors: [p.textPrimary] },
        formatter: (val: number) => `${Math.round(val)}%`,
      },
      grid: {
        borderColor: p.borderSubtle,
        strokeDashArray: 3,
        xaxis: { lines: { show: false } },
        yaxis: { lines: { show: true } },
        padding: { top: 10, right: 4, bottom: 0, left: 0 },
      },
      xaxis: {
        categories: progressClasses.map((cls) => cls.code || displayClassTitle(cls).slice(0, 10)),
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: { style: { colors: p.textSecondary, fontSize: '10.5px', fontWeight: 600 } },
      },
      yaxis: {
        min: 0,
        max: 100,
        tickAmount: 4,
        labels: {
          style: { colors: p.textMuted, fontSize: '10px' },
          formatter: (v: number) => `${Math.round(v)}%`,
        },
      },
      tooltip: {
        y: {
          title: { formatter: () => '' },
          formatter: (val: number, opts?: { dataPointIndex?: number }) => {
            const c = progressClasses[opts?.dataPointIndex ?? -1];
            if (!c) return `${val}%`;
            return `${displayClassTitle(c)}: ${c.progress?.completed ?? 0}/${c.progress?.total ?? 0} bài (${val}%)`;
          },
        },
      },
    };
  }, [progressClasses]);

  const studentProgressSeries = useMemo(
    () => [
      {
        name: 'Hoàn thành',
        data: progressClasses.map((cls) => {
          const total = Number(cls.progress?.total ?? 0);
          const completed = Number(cls.progress?.completed ?? 0);
          return total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
        }),
      },
    ],
    [progressClasses]
  );

  return (
    <div className="t-page bento-page">
      <div className="trn-dash-head">
        <div className="trn-dash-head__copy">
          <h1 className="trn-dash-head__title">Không gian học tập</h1>
          <div className="trn-dash-meta">
            <span className="trn-dash-meta__item tabular-nums">
              <IconBookOpen size={14} />
              <span>{classesList.length || ov?.total_classes || 0} môn đang học</span>
            </span>
            {activeUpcomingCount > 0 && (
              <span className="trn-dash-meta__item tabular-nums">
                <IconCalendar size={14} />
                <span>{activeUpcomingCount} việc sắp tới</span>
              </span>
            )}
          </div>
        </div>

        <div className="bento-context__right">
          <SegmentedControl
            size="sm"
            ariaLabel="Chế độ xem học tập"
            value={view}
            onChange={setView}
            options={[
              { value: 'overview', label: 'Tổng quan' },
              {
                value: 'classes',
                label: 'Môn học',
                count: classesReq.data?.items.length ?? ov?.total_classes,
              },
            ]}
          />

          <Link className="t-btn t-btn--secondary" to="/join">
            Tham gia bằng mã
          </Link>

          <Btn variant="secondary" onClick={() => setCheckInOpen(true)}>
            Điểm danh 6 số
          </Btn>

          {liAccessReq.data?.visible && (
            <Link className="t-btn t-btn--ghost" to="/learn/intelligence">
              Phân tích học tập
            </Link>
          )}

          {ov?.continue_learning && view === 'classes' && (
            <Link
              className="t-btn t-btn--primary"
              to={`/learn/classes/${ov.continue_learning.class_id}/lessons/${ov.continue_learning.lesson_id}`}
            >
              Tiếp tục học
            </Link>
          )}
        </div>
      </div>

      {overviewReq.loading && !ov && <Loading rows={5} />}
      {overviewReq.error && !ov && <ErrorState error={overviewReq.error} onRetry={overviewReq.reload} />}

      {ov && view === 'overview' && (
        <div className="stu-dash-grid">
          <div className="stu-dash-main">
            {/* Tiếp tục học */}
            <section aria-label="Tiếp tục học">
              <div className="stu-dash-sec-head">
                <h2 className="stu-dash-sec-title">Tiếp tục học</h2>
              </div>
              {heroTarget ? (
                <div className="stu-continue-hero">
                  <div className="stu-continue-hero__copy">
                    <span className="stu-continue-hero__eyebrow">{heroTarget.eyebrow}</span>
                    <h3 className="stu-continue-hero__title">{heroTarget.title}</h3>
                    <p className="stu-continue-hero__sub">{heroTarget.subtitle}</p>
                  </div>
                  <div className="stu-continue-hero__foot">
                    <div className="stu-continue-hero__progress">
                      <div className="stu-continue-hero__progress-meta">
                        <span>Tiến độ khóa học</span>
                        <span className="tabular-nums">{heroTarget.progressLabel}</span>
                      </div>
                      <div className="stu-continue-hero__track" role="progressbar" aria-valuenow={heroTarget.pct} aria-valuemin={0} aria-valuemax={100}>
                        <div className="stu-continue-hero__fill" style={{ width: `${heroTarget.pct}%` }} />
                      </div>
                    </div>
                    <Link className="stu-continue-hero__cta" to={heroTarget.to}>
                      <span>{heroTarget.ctaLabel}</span>
                      <span className="stu-continue-hero__play" aria-hidden="true">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      </span>
                    </Link>
                  </div>
                </div>
              ) : (
                <Card>
                  <EmptyState
                    title="Chưa có môn học nào đang theo học"
                    text="Khi được xếp vào lớp môn học, bài học gần nhất của bạn sẽ xuất hiện tại đây."
                  />
                </Card>
              )}
            </section>

            {/* Buổi học linh hoạt & bài giao trực tiếp từ giáo viên cá nhân */}
            {personalOverviewReq.data &&
              (personalOverviewReq.data.live_sessions.length > 0 ||
                personalOverviewReq.data.upcoming_sessions.length > 0 ||
                personalOverviewReq.data.direct_assignments.length > 0 ||
                personalOverviewReq.data.past_sessions.length > 0) && (
                <section aria-label="Buổi học tự do và bài giao trực tiếp">
                  <div className="stu-dash-sec-head">
                    <h2 className="stu-dash-sec-title">Buổi học linh hoạt & bài giao trực tiếp</h2>
                    <Link className="t-btn t-btn--ghost" to="/join">Nhập mã buổi</Link>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {personalOverviewReq.data.live_sessions.map((s) => (
                      <Card key={s.session_id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                          <div>
                            <div style={{ fontWeight: 700, color: 'var(--status-danger)' }}>● Đang diễn ra · {s.title}</div>
                            <div className="t-sub t-small">GV: {s.instructor_name || 'Giáo viên'}{s.join_code ? ` · Mã: ${s.join_code}` : ''}</div>
                          </div>
                          <Link className="t-btn t-btn--primary" to={s.join_code ? `/join/${s.join_code}` : '/join'}>
                            Vào buổi ngay
                          </Link>
                        </div>
                      </Card>
                    ))}
                    {personalOverviewReq.data.upcoming_sessions.slice(0, 4).map((s) => (
                      <Card key={s.session_id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                          <div>
                            <div style={{ fontWeight: 600 }}>{s.title}</div>
                            <div className="t-sub t-small tabular-nums">
                              {s.scheduled_start_at ? fmtDateTime(s.scheduled_start_at) : 'Sắp diễn ra'} · GV: {s.instructor_name || 'Giáo viên'}
                            </div>
                          </div>
                          {s.join_code && (
                            <Link className="t-btn t-btn--secondary" to={`/join/${s.join_code}`}>
                              Mở phòng
                            </Link>
                          )}
                        </div>
                      </Card>
                    ))}
                    {personalOverviewReq.data.direct_assignments.slice(0, 4).map((a) => (
                      <Card key={a.id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                          <div>
                            <div style={{ fontWeight: 600 }}>{a.title}</div>
                            <div className="t-sub t-small">
                              Giao bởi {a.teacher_name}{a.due_at ? ` · Hạn ${fmtDateTime(a.due_at)}` : ''}
                            </div>
                          </div>
                          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--brand-ink)' }}>Bài giao trực tiếp</span>
                        </div>
                      </Card>
                    ))}
                    {personalOverviewReq.data.past_sessions.slice(0, 3).map((s) => (
                      <Card key={`past-${s.session_id}`}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                          <div>
                            <div style={{ fontWeight: 500 }}>{s.title}</div>
                            <div className="t-sub t-small tabular-nums">
                              Đã học {s.actual_start_at ? fmtDate(s.actual_start_at) : ''} · GV: {s.instructor_name || 'Giáo viên'}
                            </div>
                          </div>
                          {s.join_code && (
                            <Link className="t-btn t-btn--ghost" to={`/join/${s.join_code}`}>
                              Xem lại
                            </Link>
                          )}
                        </div>
                      </Card>
                    ))}
                  </div>
                </section>
              )}

            {/* Môn học đã đăng ký */}
            <section aria-label="Môn học đã đăng ký">
              <div className="stu-dash-sec-head">
                <h2 className="stu-dash-sec-title">Môn học đã đăng ký</h2>
                {classesList.length > 0 && (
                  <Btn small variant="ghost" onClick={() => setView('classes')}>
                    Xem tất cả ({classesList.length})
                  </Btn>
                )}
              </div>
              {classesReq.loading && classesList.length === 0 ? (
                <Loading rows={3} />
              ) : classesList.length === 0 ? (
                <Card>
                  <EmptyState
                    title="Bạn chưa được xếp vào môn học nào"
                    text="Khi giáo vụ hoặc giảng viên thêm bạn vào lớp, danh sách môn học sẽ hiển thị tại đây."
                  />
                </Card>
              ) : (
                <div className="stu-enrolled-grid">
                  {classesList.slice(0, 6).map((cls, idx) => {
                    const completedCount = Number(cls.progress?.completed ?? 0);
                    const totalCount = Number(cls.progress?.total ?? 0);
                    const hasLessons = totalCount > 0;
                    const pct = hasLessons
                      ? Math.min(100, Math.max(0, Math.round((completedCount / totalCount) * 100)))
                      : 0;
                    const thumb = cls.course?.thumbnail_url || '';
                    const hasThumb = Boolean(thumb && (/^https?:\/\//i.test(thumb) || thumb.startsWith('/')));
                    const target = cls.resume_lesson_id
                      ? `/learn/classes/${cls.id}/lessons/${cls.resume_lesson_id}`
                      : `/learn/classes/${cls.id}`;
                    return (
                      <Link key={cls.id} to={target} className="stu-enrolled-card">
                        <div className="stu-enrolled-card__cover" data-variant={String(idx % 3)}>
                          {hasThumb && (
                            <img src={thumb} alt="" loading="lazy" decoding="async" />
                          )}
                          <span className="stu-enrolled-card__tag">{cls.subject || cls.code}</span>
                        </div>
                        <div className="stu-enrolled-card__body">
                          <h3 className="stu-enrolled-card__title">{displayClassTitle(cls)}</h3>
                          <span className="stu-enrolled-card__instructor">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                              <circle cx="12" cy="8" r="4" />
                              <path d="M5 20a7 7 0 0 1 14 0" />
                            </svg>
                            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {cls.instructor_name || 'Đang cập nhật'}
                            </span>
                          </span>
                          <div className="stu-enrolled-card__progress">
                            {hasLessons ? (
                              <>
                                <div className="stu-enrolled-card__track" aria-hidden="true">
                                  <div className="stu-enrolled-card__fill" style={{ width: `${pct}%` }} />
                                </div>
                                <span className="stu-enrolled-card__pct">
                                  {completedCount}/{totalCount} bài · {pct}%
                                </span>
                              </>
                            ) : (
                              <span className="t-muted t-small">Chưa có bài học</span>
                            )}
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Chuẩn đầu ra Khóa học của tôi (§12.1) */}
            {(learnOutcomesReq.data?.items || []).length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {(learnOutcomesReq.data?.items || []).map((cohOut) => (
                  <Card
                    key={cohOut.cohort_id}
                    title={`Chuẩn đầu ra khóa học: ${cohOut.cohort_title}`}
                    actions={
                      <span className="t-sub tabular-nums" style={{ margin: 0, fontWeight: 600 }}>
                        Đã đạt {cohOut.passed_count}/{cohOut.total_outcomes} ({fmtPct(cohOut.completion_pct)})
                      </span>
                    }
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <ProgressMeter value={cohOut.passed_count} total={Math.max(1, cohOut.total_outcomes)} label="Tiến độ chuẩn đầu ra" />
                      {cohOut.missing_mandatory_outcomes.length > 0 && (
                        <div className="m-semantic-notice" data-tone="warning">
                          <strong>Chuẩn đầu ra bắt buộc còn thiếu:</strong>{' '}
                          {cohOut.missing_mandatory_outcomes.map((m) => formatOutcomeLabel(m.name)).join(' · ')}
                        </div>
                      )}
                      <div className="t-outcome-inline-list">
                        {cohOut.outcomes.map((o) => (
                          <div key={o.id} className="t-outcome-inline-row">
                            <span style={{ fontSize: 13 }}>{formatOutcomeLabel(o.name)}</span>
                            <OutcomeStatusPill status={o.status} />
                          </div>
                        ))}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>

          <aside className="stu-dash-rail" aria-label="Sắp tới và hoạt động gần đây">
            {progressClasses.length > 0 && (
              <section aria-label="Tiến độ theo môn">
                <div className="stu-dash-sec-head">
                  <h2 className="stu-dash-sec-title">Tiến độ theo môn</h2>
                  <span className="stu-dash-count">{progressClasses.length} môn</span>
                </div>
                <div className="stu-activity-card" style={{ padding: '10px 12px 6px' }}>
                  <ApexChart
                    type="bar"
                    series={studentProgressSeries}
                    options={studentProgressOptions}
                    height={195}
                    ariaLabel="Biểu đồ tiến độ hoàn thành theo môn học"
                  />
                </div>
              </section>
            )}

            {/* Sắp tới */}
            <section aria-label="Sắp tới">
              <div className="stu-dash-sec-head">
                <h2 className="stu-dash-sec-title">Sắp tới</h2>
                <span className="stu-dash-count">{activeUpcomingCount} mục</span>
              </div>
              {upcomingItems.length === 0 ? (
                <div className="stu-activity-card">
                  <span className="t-muted t-small">Không có bài tập hay buổi học nào sắp tới.</span>
                </div>
              ) : (
                <div className="stu-upcoming-list">
                  {upcomingItems.map((item) => {
                    const tile = parseDateTile(item.dateIso);
                    return (
                      <Link key={item.key} to={item.to} className="stu-upcoming-card">
                        <span className="stu-date-tile" data-tone={item.tone} aria-hidden="true">
                          <span className="stu-date-tile__month">{tile.month}</span>
                          <span className="stu-date-tile__day">{tile.day}</span>
                        </span>
                        <span className="stu-upcoming-card__copy">
                          <span className="stu-upcoming-card__title" title={item.title}>{item.title}</span>
                          <span className="stu-upcoming-card__meta">{item.meta}</span>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Hoạt động gần đây */}
            <section aria-label="Hoạt động gần đây">
              <div className="stu-dash-sec-head">
                <h2 className="stu-dash-sec-title">Hoạt động gần đây</h2>
              </div>
              <div className="stu-activity-card">
                {recentActivities.length === 0 ? (
                  <span className="t-muted t-small">Chưa có hoạt động gần đây.</span>
                ) : (
                  <ul className="stu-timeline">
                    {recentActivities.map((act) => (
                      <li key={act.key} className="stu-timeline-item">
                        <span className="stu-timeline-dot" data-tone={act.tone} aria-hidden="true" />
                        <div className="stu-timeline-body">
                          <span className="stu-timeline-title">{act.title}</span>
                          <span className="stu-timeline-time">{act.time}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </aside>
        </div>
      )}

      {view === 'classes' && classesReq.loading && <Loading rows={4} />}
      {view === 'classes' && classesReq.error && <ErrorState error={classesReq.error} onRetry={classesReq.reload} />}

      {(view === 'classes' || (!ov && !classesReq.loading)) && !classesReq.loading && !classesReq.error && (
        (classesReq.data?.items.length || 0) === 0 ? (
          <Card>
            <EmptyState
              title="Bạn chưa được xếp vào môn học nào"
              text="Khi giáo vụ hoặc giảng viên thêm bạn vào môn học, giáo trình và lịch học sẽ xuất hiện tại đây."
            />
          </Card>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ flex: '1 1 240px', maxWidth: 380 }}>
                <SearchInput
                  value={classQuery}
                  onChange={setClassQuery}
                  placeholder="Tìm theo mã lớp, tên môn học, giảng viên..."
                  label="Tìm môn học đang theo học"
                />
              </div>
              <ViewModeToggle mode={classViewMode} onChange={setClassViewMode} />
            </div>

            {filteredLearnClasses.length === 0 ? (
              <Card>
                <EmptyState
                  title="Không tìm thấy môn học phù hợp"
                  action={
                    <Btn small variant="secondary" onClick={() => setClassQuery('')}>
                      Đặt lại tìm kiếm
                    </Btn>
                  }
                />
              </Card>
            ) : classViewMode === 'grid' ? (
              <div className="stu-class-grid">
                {filteredLearnClasses.map((cls) => (
                  <article key={cls.id} className="trn-entity-card edu-card-hover">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="trn-entity-card__top">
                        <div className="trn-entity-card__head-left">
                          <ContentTypeSymbol kind="course" size="md" />
                          <CodeChip>{cls.code}</CodeChip>
                          {cls.subject && <span className="t-muted t-small">· {cls.subject}</span>}
                        </div>
                        <Tone tone={cls.progress.completed > 0 ? 'info' : 'neutral'}>
                          <span className="tabular-nums">{cls.progress.completed}/{cls.progress.total} bài</span>
                        </Tone>
                      </div>

                      <div>
                        <h3 className="trn-entity-card__title">
                          <Link to={`/learn/classes/${cls.id}`} className="t-row-link">
                            {displayClassTitle(cls)}
                          </Link>
                        </h3>
                        <p className="trn-entity-card__desc" style={{ marginTop: 4 }}>
                          Giảng viên: {cls.instructor_name || 'Đang cập nhật'}
                        </p>
                      </div>

                      {cls.progress.total > 0 ? (
                        <ProgressMeter value={cls.progress.completed} total={cls.progress.total} label={`Tiến độ ${cls.title}`} />
                      ) : (
                        <span className="t-muted t-small">Giáo trình đang được giảng viên cập nhật</span>
                      )}

                      {cls.next_session && (
                        <div className="stu-next-session">
                          <div style={{ minWidth: 0, flex: '1 1 180px', display: 'flex', flexDirection: 'column', gap: 3 }}>
                            <strong style={{ fontSize: 13, lineHeight: 1.35 }}>{cls.next_session.session_title}</strong>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span className="t-muted t-small tabular-nums">{fmtDateTime(cls.next_session.scheduled_start_at)}</span>
                              {cls.next_session.virtual_room && (
                                <Badge kind="virtualProvider" value={cls.next_session.virtual_room.provider} />
                              )}
                            </div>
                          </div>
                          {cls.next_session.virtual_room && (
                            <Btn
                              small
                              variant="primary"
                              loading={joiningSessionId === cls.next_session.session_id}
                              onClick={() => handleJoinOnline(cls.next_session!.session_id, cls.next_session!.session_title)}
                            >
                              Vào lớp
                            </Btn>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="t-actions" style={{ paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
                      {cls.resume_lesson_id && (
                        <Link
                          className="t-btn t-btn--primary"
                          style={{ flex: 1 }}
                          to={`/learn/classes/${cls.id}/lessons/${cls.resume_lesson_id}`}
                        >
                          {cls.progress.completed > 0 ? 'Tiếp tục học' : 'Bắt đầu học'}
                        </Link>
                      )}
                      <Link
                        className="t-btn t-btn--secondary"
                        style={{ flex: cls.resume_lesson_id ? undefined : 1 }}
                        to={`/learn/classes/${cls.id}`}
                      >
                        Chi tiết lớp
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="t-table-card">
                <div className="t-table-wrap">
                  <table className="t-table t-sub-compact">
                    <thead>
                      <tr>
                        <th className="t-code-col">Mã lớp</th>
                        <th>Lớp &amp; Môn học</th>
                        <th>Giảng viên</th>
                        <th>Tiến độ bài học</th>
                        <th>Buổi học sắp tới</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLearnClasses.map((cls) => (
                        <tr key={cls.id}>
                          <td className="t-code-col">{cls.code}</td>
                          <td>
                            <div className="trn-cell-stack">
                              <Link to={`/learn/classes/${cls.id}`} className="t-course-table__link">
                                <strong>{displayClassTitle(cls)}</strong>
                              </Link>
                              {cls.subject && <span className="t-muted t-small">{cls.subject}</span>}
                            </div>
                          </td>
                          <td>{cls.instructor_name || 'Đang cập nhật'}</td>
                          <td style={{ minWidth: 130 }}>
                            {cls.progress.total > 0 ? (
                              <ProgressMeter value={cls.progress.completed} total={cls.progress.total} />
                            ) : (
                              <span className="t-muted t-small">Chưa có bài học</span>
                            )}
                          </td>
                          <td>
                            {cls.next_session ? (
                              <div className="trn-cell-stack">
                                <span>{cls.next_session.session_title}</span>
                                <span className="t-muted t-small tabular-nums">
                                  {fmtDateTime(cls.next_session.scheduled_start_at)}
                                </span>
                              </div>
                            ) : (
                              <span className="t-muted t-small">—</span>
                            )}
                          </td>
                          <td className="t-actions-col">
                            <div className="t-actions" style={{ justifyContent: 'flex-end' }}>
                              {cls.next_session?.virtual_room && (
                                <Btn
                                  small
                                  variant="secondary"
                                  loading={joiningSessionId === cls.next_session.session_id}
                                  onClick={() => handleJoinOnline(cls.next_session!.session_id, cls.next_session!.session_title)}
                                >
                                  Vào lớp
                                </Btn>
                              )}
                              {cls.resume_lesson_id ? (
                                <Link
                                  className="t-btn t-btn--small t-btn--primary"
                                  to={`/learn/classes/${cls.id}/lessons/${cls.resume_lesson_id}`}
                                >
                                  {cls.progress.completed > 0 ? 'Học tiếp' : 'Bắt đầu'}
                                </Link>
                              ) : (
                                <Link className="t-btn t-btn--small" to={`/learn/classes/${cls.id}`}>
                                  Chi tiết
                                </Link>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )
      )}

      {checkInOpen && (
        <Modal
          title="Điểm danh nhanh tại lớp"
          onClose={() => setCheckInOpen(false)}
          width={440}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setCheckInOpen(false)}>Đóng</Btn>
              <Btn type="submit" form="student-checkin-form" variant="primary" loading={checkingIn} disabled={code.length !== 6}>
                Xác nhận có mặt
              </Btn>
            </>
          }
        >
          <form id="student-checkin-form" onSubmit={submitCheckIn} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              Nhập mã điểm danh 6 chữ số giảng viên cung cấp trên lớp:
            </span>
            <input
              className="t-input tabular-nums"
              style={{ width: '100%', fontFamily: 'var(--font-sans)', fontSize: 22, letterSpacing: '0.2em', textAlign: 'center' }}
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              aria-label="Mã điểm danh 6 chữ số"
              autoFocus
            />
          </form>
        </Modal>
      )}

      {joinResult && (
        <Modal
          title={`Vào phòng trực tuyến: ${joinResult.sessionTitle}`}
          onClose={() => setJoinResult(null)}
          width={520}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setJoinResult(null)}>Đóng</Btn>
              {!joinResult.is_sandbox_room && (
                <a
                  href={joinResult.join_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="t-btn t-btn--primary"
                >
                  Mở phòng họp ({label('virtualProvider', joinResult.provider)})
                </a>
              )}
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {joinResult.is_sandbox_room ? (
              <div className="t-notice t-notice--warning">
                Phòng học {label('virtualProvider', joinResult.provider)} này đang dùng link mô phỏng (Sandbox) nên chưa mở được phòng họp thật
                {joinResult.provider === 'ZOOM' ? ' (sẽ báo lỗi 3.001)' : ''}. Vui lòng liên hệ giảng viên để cập nhật link phòng học thật.
              </div>
            ) : (
              <div className="t-notice">
                Hệ thống đã ghi nhận lượt tham gia của bạn và gắn mã định danh điểm danh tự động.
              </div>
            )}
            <dl className="t-dl">
              <dt>Nền tảng</dt>
              <dd><Badge kind="virtualProvider" value={joinResult.provider} /></dd>
              <dt>Mã phòng (Meeting ID)</dt>
              <dd className="tabular-nums" style={{ fontFamily: 'var(--font-sans)', fontWeight: 700 }}>{joinResult.meeting_code || '—'}</dd>
              <dt>Mật khẩu (Passcode)</dt>
              <dd className="tabular-nums" style={{ fontFamily: 'var(--font-sans)', fontWeight: 700 }}>{joinResult.passcode || 'Không yêu cầu'}</dd>
              <dt>Link tham gia</dt>
              <dd style={{ wordBreak: 'break-all' }}>
                {joinResult.is_sandbox_room ? (
                  <code style={{ fontFamily: 'var(--font-sans)', fontSize: 13 }}>{joinResult.join_url}</code>
                ) : (
                  <a href={joinResult.join_url} target="_blank" rel="noopener noreferrer" className="t-row-link">
                    {joinResult.join_url}
                  </a>
                )}
              </dd>
            </dl>
          </div>
        </Modal>
      )}
    </div>
  );
};

// ------------------------------------------------------------------ /learn/classes/:classId

type StudentClassTab = 'lessons' | 'attendance' | 'exams' | 'assignments' | 'grades' | 'outcomes' | 'leave' | 'wiki' | 'forum';
type StudentClassTopTab = 'lessons' | 'assessments' | 'grades_outcomes' | 'attendance_leave' | 'community';
const VALID_STUDENT_TABS = new Set<StudentClassTab>(['lessons', 'attendance', 'exams', 'assignments', 'grades', 'outcomes', 'leave', 'wiki', 'forum']);
const STUDENT_CLASS_TAB_LABELS: Record<StudentClassTab, string> = {
  lessons: 'Chương trình bài học',
  attendance: 'Chuyên cần',
  exams: 'Kiểm tra',
  assignments: 'Bài tập',
  grades: 'Bảng điểm',
  outcomes: 'Chuẩn đầu ra',
  leave: 'Xin nghỉ phép',
  wiki: 'Wiki',
  forum: 'Diễn đàn',
};

function resolveStudentClassTopTab(tab: StudentClassTab): StudentClassTopTab {
  if (tab === 'lessons') return 'lessons';
  if (tab === 'exams' || tab === 'assignments') return 'assessments';
  if (tab === 'grades' || tab === 'outcomes') return 'grades_outcomes';
  if (tab === 'attendance' || tab === 'leave') return 'attendance_leave';
  return 'community';
}

export const StudentClassPage: React.FC = () => {
  const { classId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const rawTab = sp.get('tab') as StudentClassTab | null;
  const tab: StudentClassTab = rawTab && VALID_STUDENT_TABS.has(rawTab) ? rawTab : 'lessons';
  const [joiningSessionId, setJoiningSessionId] = useState<string | null>(null);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);

  const detailReq = useAsync(() => teachingApi.learnClass(classId), [classId]);
  useBreadcrumbTrail(
    detailReq.data
      ? [
          { label: `Lớp ${detailReq.data.class.code}`, to: `/learn/classes/${classId}` },
          { label: STUDENT_CLASS_TAB_LABELS[tab] },
        ]
      : []
  );
  const attReq = useAsync(
    () => (tab === 'attendance' ? teachingApi.myAttendance(classId) : Promise.resolve(null)),
    [classId, tab]
  );
  const gradesReq = useAsync(
    () => (tab === 'grades' ? masterApi.getStudentClassGrades(classId) : Promise.resolve(null)),
    [classId, tab]
  );
  const classOutcomesReq = useAsync(
    () => masterApi.getLearnClassOutcomes(classId).catch(() => null),
    [classId]
  );

  if (detailReq.loading) return <div className="t-page"><Loading rows={5} /></div>;
  if (detailReq.error || !detailReq.data) return <div className="t-page"><ErrorState error={detailReq.error} onRetry={detailReq.reload} /></div>;

  const d = detailReq.data;
  const allLessons = (d.chapters || []).flatMap((ch) => ch.lessons || []);
  const nextLesson = allLessons.find((l) => l.progress_status !== 'COMPLETED') || allLessons[0] || null;

  const handleJoinClassSession = async (sessionId: string) => {
    setJoiningSessionId(sessionId);
    try {
      const res = await teachingApi.joinVirtualRoom(sessionId);
      if (res.is_sandbox_room) {
        toast({
          tone: 'info',
          title: 'Phòng học đang ở chế độ mô phỏng (Sandbox)',
          detail: `Không mở ${label('virtualProvider', res.provider)} ngoài vì đây là link thử nghiệm${res.provider === 'ZOOM' ? ' (lỗi 3.001)' : ''}. Nhờ giảng viên gắn link phòng thật để vào lớp.`,
        });
      } else {
        toast({
          tone: 'success',
          title: `Đã kết nối phòng học (${label('virtualProvider', res.provider)})`,
          detail: `Đường dẫn: ${res.join_url}`,
        });
        if (res.join_url && typeof window !== 'undefined') {
          window.open(res.join_url, '_blank', 'noopener,noreferrer');
        }
      }
      detailReq.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể tham gia phòng học', detail: errMsg(err) });
    } finally {
      setJoiningSessionId(null);
    }
  };

  return (
    <div className="t-page">
      <PageHeader
        title={displayClassTitle({ ...d.class, course: d.course })}
        subtitle={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>{d.class.schedule_text || 'Lịch học theo thông báo lớp'}</span>
            {d.class.room ? <span>· {d.class.room}</span> : null}
            {d.class.cohort ? <span>· Lớp khóa: {d.class.cohort.code}</span> : null}
            {d.class.course_version ? <Tone tone="info">{d.class.course_version.version_label}</Tone> : null}
            {d.class.enrollment_source ? <Badge kind="enrollmentSource" value={d.class.enrollment_source} /> : null}
          </span>
        }
        actions={
          nextLesson ? (
            <Link className="t-btn t-btn--primary" to={`/learn/classes/${classId}/lessons/${nextLesson.id}`}>
              {d.progress.completed > 0 ? 'Tiếp tục học' : 'Bắt đầu học'}
            </Link>
          ) : undefined
        }
      />

      {d.upcoming_sessions && d.upcoming_sessions.length > 0 && (
        <Card
          title={`Buổi học sắp tới & Phòng học trực tuyến (${d.upcoming_sessions.length})`}
          actions={
            d.upcoming_sessions.length > 2 ? (
              <Btn small variant="ghost" onClick={() => setShowAllUpcoming((v) => !v)}>
                {showAllUpcoming ? 'Thu gọn' : `Xem tất cả (${d.upcoming_sessions.length})`}
              </Btn>
            ) : undefined
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {(showAllUpcoming ? d.upcoming_sessions : d.upcoming_sessions.slice(0, 2)).map((s, si) => (
              <div
                key={s.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: '10px 0',
                  borderTop: si > 0 ? '1px solid var(--border-subtle)' : undefined,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 240px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{s.title}</strong>
                    {s.virtual_room && <Badge kind="virtualProvider" value={s.virtual_room.provider} />}
                    {s.live_status && <Badge kind="liveStatus" value={s.live_status} />}
                  </div>
                  <span className="t-sub tabular-nums">
                    {fmtWeekday(s.start_at)}, {fmtDate(s.start_at)} · {fmtTime(s.start_at)}–{fmtTime(s.end_at)}
                    {s.virtual_room?.external_meeting_id ? ` · Mã phòng: ${s.virtual_room.external_meeting_id}` : s.room_or_link ? ` · ${s.room_or_link}` : ''}
                  </span>
                </div>
                {s.virtual_room && (
                  <Btn
                    variant="primary"
                    small
                    loading={joiningSessionId === s.id}
                    onClick={() => handleJoinClassSession(s.id)}
                  >
                    Vào phòng học
                  </Btn>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {d.progress.total > 0 && (
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <div>
              <strong>Tiến độ hoàn thành khóa học</strong>
              <span className="t-sub tabular-nums">Đã hoàn thành {d.progress.completed}/{d.progress.total} bài học</span>
            </div>
            <div style={{ flex: '1 1 200px', minWidth: 0, maxWidth: 320 }}>
              <ProgressMeter value={d.progress.completed} total={d.progress.total} label="Tiến độ khóa học" />
            </div>
          </div>
        </Card>
      )}

      <Tabs
        active={resolveStudentClassTopTab(tab)}
        onChange={(nextTop) => {
          const p = new URLSearchParams(sp);
          let nextTab: StudentClassTab = 'lessons';
          if (nextTop === 'assessments') nextTab = 'exams';
          else if (nextTop === 'grades_outcomes') nextTab = 'grades';
          else if (nextTop === 'attendance_leave') nextTab = 'attendance';
          else if (nextTop === 'community') nextTab = 'wiki';
          if (nextTab === 'lessons') p.delete('tab');
          else p.set('tab', nextTab);
          setSp(p, { replace: true });
        }}
        tabs={[
          { id: 'lessons', label: 'Chương trình bài học', badge: d.progress.total || undefined },
          { id: 'assessments', label: 'Kiểm tra & Bài tập' },
          {
            id: 'grades_outcomes',
            label: 'Bảng điểm & Chuẩn đầu ra',
            badge: classOutcomesReq.data?.has_outcomes ? `${classOutcomesReq.data.passed_count}/${classOutcomesReq.data.total_outcomes}` : undefined,
          },
          { id: 'attendance_leave', label: 'Chuyên cần & Nghỉ phép' },
          { id: 'community', label: 'Wiki & Diễn đàn' },
        ]}
      />

      {resolveStudentClassTopTab(tab) === 'assessments' && (
        <div>
          <SegmentedControl
            ariaLabel="Chọn kiểm tra hoặc bài tập"
            value={tab === 'assignments' ? 'assignments' : 'exams'}
            onChange={(next) => {
              const p = new URLSearchParams(sp);
              p.set('tab', next);
              setSp(p, { replace: true });
            }}
            options={[
              { value: 'exams', label: 'Bài kiểm tra' },
              { value: 'assignments', label: 'Bài tập' },
            ]}
          />
        </div>
      )}

      {resolveStudentClassTopTab(tab) === 'grades_outcomes' && (
        <div>
          <SegmentedControl
            ariaLabel="Chọn bảng điểm hoặc chuẩn đầu ra"
            value={tab === 'outcomes' && classOutcomesReq.data?.has_outcomes ? 'outcomes' : 'grades'}
            onChange={(next) => {
              const p = new URLSearchParams(sp);
              p.set('tab', next);
              setSp(p, { replace: true });
            }}
            options={[
              { value: 'grades', label: 'Bảng điểm' },
              ...(classOutcomesReq.data?.has_outcomes ? [{ value: 'outcomes', label: 'Chuẩn đầu ra' }] : []),
            ]}
          />
        </div>
      )}

      {resolveStudentClassTopTab(tab) === 'attendance_leave' && (
        <div>
          <SegmentedControl
            ariaLabel="Chọn chuyên cần hoặc xin nghỉ phép"
            value={tab === 'leave' ? 'leave' : 'attendance'}
            onChange={(next) => {
              const p = new URLSearchParams(sp);
              p.set('tab', next);
              setSp(p, { replace: true });
            }}
            options={[
              { value: 'attendance', label: 'Chuyên cần' },
              { value: 'leave', label: 'Xin nghỉ phép' },
            ]}
          />
        </div>
      )}

      {resolveStudentClassTopTab(tab) === 'community' && (
        <div>
          <SegmentedControl
            ariaLabel="Chọn Wiki hoặc Diễn đàn"
            value={tab === 'forum' ? 'forum' : 'wiki'}
            onChange={(next) => {
              const p = new URLSearchParams(sp);
              p.set('tab', next);
              setSp(p, { replace: true });
            }}
            options={[
              { value: 'wiki', label: 'Wiki bài học' },
              { value: 'forum', label: 'Diễn đàn lớp' },
            ]}
          />
        </div>
      )}

      {tab === 'lessons' && (
        !d.content_available || d.chapters.length === 0 ? (
          <Card>
            <EmptyState
              title="Nội dung bài học đang được chuẩn bị"
              text="Giảng viên sẽ sớm xuất bản các chương và bài giảng video cho lớp học này."
            />
          </Card>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {d.chapters.map((ch, ci) => {
              const chLocked = Boolean(ch.is_locked);
              return (
                <div key={ch.id} className="t-chapter">
                  <div className="t-chapter__head">
                    <h3>Chương {ci + 1}. {ch.title.replace(/^Chương\s*\d+\s*[:.\-–]?\s*/i, '').trim() || ch.title}</h3>
                    {chLocked ? (
                      <Tone tone="neutral">Chưa mở khóa</Tone>
                    ) : (
                      <span className="t-sub tabular-nums">{ch.lessons.length} bài học</span>
                    )}
                  </div>
                  {chLocked ? (
                    <div className="t-lesson-row" style={{ color: 'var(--text-muted)' }}>
                      <span className="t-sub t-small">
                        {ch.unlock_reason || 'Hoàn thành bài hoặc buổi học trước để mở nội dung tiếp theo.'}
                      </span>
                    </div>
                  ) : (
                    ch.lessons.map((l, li) => {
                      const locked = Boolean(l.is_locked);
                      const cleanTitle = l.title.replace(/^Bài\s*\d+(?:\.\d+)?\s*[:.\-–]?\s*/i, '').trim() || l.title;
                      return (
                        <div key={l.id} className="t-lesson-row">
                          <div className="t-lesson-row__title">
                            {locked ? (
                              <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                                Bài {ci + 1}.{li + 1}. {cleanTitle}
                              </span>
                            ) : (
                              <Link to={`/learn/classes/${classId}/lessons/${l.id}`}>
                                Bài {ci + 1}.{li + 1}. {cleanTitle}
                              </Link>
                            )}
                            <span className="t-sub tabular-nums">{l.duration_minutes} phút</span>
                          </div>
                          <div className="t-lesson-row__meta">
                            {locked ? (
                              <>
                                <Tone tone="neutral">Chưa mở</Tone>
                                <Btn small variant="secondary" disabled title={l.unlock_reason || 'Hoàn thành bài trước để mở'}>
                                  Chưa mở
                                </Btn>
                              </>
                            ) : (
                              <>
                                {l.progress_status === 'COMPLETED' ? (
                                  <Tone tone="success">Đã hoàn thành</Tone>
                                ) : l.progress_status === 'IN_PROGRESS' ? (
                                  <Tone tone="info">Đang học</Tone>
                                ) : (
                                  <Tone tone="neutral">Chưa học</Tone>
                                )}
                                <Link className="t-btn t-btn--small t-btn--primary" to={`/learn/classes/${classId}/lessons/${l.id}`}>
                                  {l.progress_status === 'COMPLETED' ? 'Ôn lại' : 'Vào học'}
                                </Link>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'attendance' && (
        attReq.loading ? (
          <Loading rows={4} />
        ) : attReq.error || !attReq.data ? (
          <ErrorState error={attReq.error} onRetry={attReq.reload} />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            <div className="t-stats">
              <StatCard label="Tỷ lệ chuyên cần" value={fmtPct(attReq.data.rate)} hint={attReq.data.policy.formula_text} tone="success" />
              <StatCard label="Có mặt" value={attReq.data.counts.PRESENT || 0} />
              <StatCard label="Đi muộn" value={attReq.data.counts.LATE || 0} />
              <StatCard label="Vắng có phép / không phép" value={`${attReq.data.counts.EXCUSED_ABSENCE || 0} / ${attReq.data.counts.UNEXCUSED_ABSENCE || 0}`} />
            </div>

            <Card title="Chi tiết từng buổi học" padded={false}>
              {attReq.data.items.length === 0 ? (
                <EmptyState title="Chưa có lịch buổi học" />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Buổi học</th>
                        <th className="t-date-col">Ngày &amp; Giờ</th>
                        <th>Trạng thái điểm danh</th>
                        <th className="t-date-col">Giờ ghi nhận</th>
                        <th>Ghi chú</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attReq.data.items.map((item) => (
                        <tr key={item.session_id}>
                          <td><strong>{item.session_title}</strong></td>
                          <td className="t-date-col">{fmtWeekday(item.scheduled_start_at)}, {fmtDate(item.scheduled_start_at)} · {fmtTime(item.scheduled_start_at)}</td>
                          <td>
                            {item.session_status === 'CANCELLED' ? (
                              <Badge kind="attendanceState" value="CANCELLED" />
                            ) : item.attendance_status ? (
                              <Badge kind="attendance" value={item.attendance_status} />
                            ) : (
                              <Badge kind="attendance" value="NOT_MARKED" />
                            )}
                          </td>
                          <td className="t-date-col">{item.check_in_at ? fmtTime(item.check_in_at) : '—'}</td>
                          <td>{item.note || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )
      )}

      {tab === 'exams' && <StudentExamsPage classId={classId} />}
      {tab === 'assignments' && <StudentAssignmentsPage classId={classId} />}
      {tab === 'grades' && (
        gradesReq.loading ? (
          <Loading rows={4} />
        ) : gradesReq.error || !gradesReq.data ? (
          <ErrorState error={gradesReq.error} onRetry={gradesReq.reload} />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div className="t-stats">
              <StatCard
                label="Điểm trung bình lớp (Hệ 10)"
                value={gradesReq.data.average_scale_10 !== null ? gradesReq.data.average_scale_10.toFixed(2) : '—'}
                tone="success"
              />
              <StatCard label="Đầu điểm đã ghi nhận" value={gradesReq.data.gradebook_entries.length} />
            </div>
            <Card title="Chi tiết điểm thành phần" padded={false}>
              {gradesReq.data.gradebook_entries.length === 0 ? (
                <EmptyState title="Chưa có điểm nào được công bố" text="Điểm kiểm tra và bài tập của bạn sẽ hiển thị tại đây ngay khi có kết quả." />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Đầu điểm</th>
                        <th>Loại</th>
                        <th className="t-num-col">Điểm đạt</th>
                        <th className="t-num-col">Hệ số</th>
                        <th className="t-date-col">Cập nhật</th>
                      </tr>
                    </thead>
                    <tbody>
                      {gradesReq.data.gradebook_entries.map((entry) => (
                        <tr key={entry.id}>
                          <td><strong>{entry.title}</strong></td>
                          <td>{entry.source_type === 'EXAM' ? 'Kiểm tra' : 'Bài tập'}</td>
                          <td className="t-num-col tabular-nums"><strong>{fmtScore(entry.score)}/{fmtScore(entry.max_score)}</strong></td>
                          <td className="t-num-col tabular-nums">{fmtDecimal(entry.weight, 1)}</td>
                          <td className="t-date-col">{fmtDateTime(entry.updated_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )
      )}
      {tab === 'outcomes' && classOutcomesReq.data?.has_outcomes && (
        <Card
          title="Kết quả chuẩn đầu ra môn học"
          actions={
            <span className="t-sub tabular-nums" style={{ margin: 0, fontWeight: 600 }}>
              Đã đạt {classOutcomesReq.data.passed_count}/{classOutcomesReq.data.total_outcomes}
            </span>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <ProgressMeter
              value={classOutcomesReq.data.passed_count}
              total={Math.max(1, classOutcomesReq.data.total_outcomes)}
              label="Tiến độ chuẩn đầu ra môn học"
            />
            {classOutcomesReq.data.items.map((o) => (
              <div
                key={o.id}
                style={{
                  padding: '12px 14px',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 14 }}>{formatOutcomeLabel(o.name)}</strong>
                    {o.eval_method === 'SCORE' && o.pass_threshold_pct !== null && (
                      <span className="t-sub tabular-nums" style={{ margin: '0 0 0 8px' }}>
                        (Yêu cầu &ge; {o.pass_threshold_pct}%)
                      </span>
                    )}
                  </div>
                  <OutcomeStatusPill status={o.status} pct={o.eval_method === 'SCORE' ? o.computed_pct : null} />
                </div>
                {o.instructor_comment && (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
                    Nhận xét giảng viên: {o.instructor_comment}
                  </p>
                )}
                {o.related_activities.length > 0 && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="t-sub" style={{ margin: 0 }}>Hoạt động liên quan:</span>
                    {o.related_activities.map((act) => (
                      <Link key={act.id} to={act.link} className="t-btn t-btn--small">
                        {act.title}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
      {tab === 'leave' && <StudentLeaveRequestsPage fixedClassId={classId} />}
      {tab === 'wiki' && <StudentWikiPanel classId={classId} />}
      {tab === 'forum' && <ForumWorkspace mode="student_class" targetId={classId} />}
    </div>
  );
};

// ------------------------------------------------------------------ /learn/classes/:classId/lessons/:lessonId

export const StudentLessonPage: React.FC = () => {
  const { classId = '', lessonId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [lesson, setLesson] = useState<LearnLesson | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [completing, setCompleting] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'outline' | 'forum' | 'wiki'>('outline');
  const [outlineQuery, setOutlineQuery] = useState('');
  const [lockedNotice, setLockedNotice] = useState<string | null>(null);

  const outlineReq = useAsync(() => teachingApi.learnClass(classId), [classId]);
  const classWikiReq = useAsync(() => masterApi.listStudentClassWiki(classId), [classId]);

  useBreadcrumbTrail(
    lesson
      ? [
          { label: `Lớp ${outlineReq.data?.class.code || classId}`, to: `/learn/classes/${classId}` },
          { label: lesson.chapter.title },
          { label: lesson.title },
        ]
      : outlineReq.data
        ? [{ label: `Lớp ${outlineReq.data.class.code}`, to: `/learn/classes/${classId}` }]
        : []
  );

  const effectiveWikiPages = useMemo<WikiPageItem[]>(() => {
    const byId = new Map<string, WikiPageItem>();
    (classWikiReq.data?.items || []).forEach((w) => byId.set(w.id, w));
    (lesson?.wiki_pages || []).forEach((w) => byId.set(w.id, w));
    return Array.from(byId.values());
  }, [lesson?.wiki_pages, classWikiReq.data?.items]);

  const loadLesson = async () => {
    setLoading(true);
    setError(null);
    setAnswers({});
    try {
      const data = await teachingApi.learnLesson(classId, lessonId);
      setLesson(data);
    } catch (e) {
      const errObj = e as { status?: number; code?: string; message?: string };
      if (errObj?.code === 'LESSON_LOCKED') {
        const msg = errObj.message || 'Hoàn thành bài hoặc buổi học trước để mở nội dung tiếp theo.';
        if (lesson) {
          // Giữ nguyên màn bài học hiện tại và hiện popup thông báo
          setLockedNotice(msg);
          navigate(`/learn/classes/${classId}/lessons/${lesson.id}`, { replace: true });
        } else {
          // Truy cập trực tiếp URL bài bị khóa: đưa về trang lớp và thông báo popup/toast
          toast({ tone: 'info', title: 'Nội dung chưa mở khóa', detail: msg });
          navigate(`/learn/classes/${classId}`, { replace: true });
        }
      } else {
        setError(e);
      }
    } finally {
      setLoading(false);
    }
  };

  const tryOpenLesson = (targetId: string) => {
    // Nếu học viên vừa hoàn thành bài hiện tại, cho phép mở ngay bài kế tiếp
    if (lesson && lesson.progress_status === 'COMPLETED' && lesson.next_lesson?.id === targetId) {
      navigate(`/learn/classes/${classId}/lessons/${targetId}`);
      return;
    }
    const flatLessons = (outlineReq.data?.chapters || []).flatMap((ch) => ch.lessons || []);
    const target = flatLessons.find((x) => x.id === targetId);
    if (target?.is_locked) {
      setLockedNotice(target.unlock_reason || 'Hoàn thành bài hoặc buổi học trước để mở nội dung tiếp theo.');
      return;
    }
    navigate(`/learn/classes/${classId}/lessons/${targetId}`);
  };

  useEffect(() => {
    void loadLesson();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, lessonId]);

  const targetLessonId = lesson?.id || lessonId;
  const handleSaveVideoProgress = useCallback(
    async (payload: Parameters<typeof teachingApi.saveVideoProgress>[2]) => {
      const res = await teachingApi.saveVideoProgress(classId, targetLessonId, payload);
      setLesson((prev) => {
        if (!prev) return prev;
        const oldProg = prev.video_progress?.[payload.block_id];
        if (
          oldProg &&
          oldProg.watch_pct === res.watch_pct &&
          oldProg.unique_watched_sec === res.unique_watched_sec &&
          oldProg.watched_seconds === res.watched_seconds &&
          Math.abs(Number(oldProg.last_position_sec || 0) - Number(res.last_position_sec || 0)) < 0.5
        ) {
          return prev;
        }
        return {
          ...prev,
          video_progress: {
            ...(prev.video_progress || {}),
            [payload.block_id]: res,
          },
        };
      });
      return res;
    },
    [classId, targetLessonId]
  );

  if (loading) return <div className="t-page"><Loading label="Đang mở bài học…" rows={5} /></div>;
  if (error || !lesson) return <div className="t-page"><ErrorState error={error} onRetry={loadLesson} /></div>;

  const handleComplete = async () => {
    setCompleting(true);
    try {
      const res = await teachingApi.completeLesson(classId, lesson.id, answers);
      setLesson((prev) => (prev ? { ...prev, progress_status: 'COMPLETED' } : prev));
      outlineReq.reload();
      toast({
        tone: 'success',
        title: 'Đã hoàn thành bài học!',
        detail: res.next_lesson ? `Bài tiếp theo: ${res.next_lesson.title}` : 'Bạn đã hoàn thành bài học cuối cùng trong danh sách.',
      });
    } catch (e) {
      toast({ tone: 'error', title: 'Chưa đủ điều kiện hoàn thành', detail: errMsg(e) });
    } finally {
      setCompleting(false);
    }
  };

  const handleDownload = async (resourceId: string) => {
    try {
      const f = await teachingApi.downloadResource(resourceId);
      saveBlob(f);
    } catch (e) {
      toast({ tone: 'error', title: 'Không tải được tài liệu', detail: errMsg(e) });
    }
  };

  const visibleLinkedAssets = (lesson.linked_assets || []).filter(
    (a) => !a.question_id && !a.paper_set_id && a.legacy_table !== 'question_bank_items' && a.legacy_table !== 'exam_paper_sets' && a.legacy_table !== 'assignment_bank_items'
  );

  return (
    <div className="t-page">
      <PageHeader
        title={lesson.title}
        subtitle={
          <>
            <span className="tabular-nums">Bài {lesson.position.index}/{lesson.position.total} · {lesson.duration_minutes} phút</span>{' '}
            · {lesson.progress_status === 'COMPLETED' ? <Tone tone="success">Đã hoàn thành</Tone> : <Tone tone="info">Đang học</Tone>}
            {lesson.course_version ? <> · <Tone tone="neutral">{lesson.course_version.version_label}</Tone></> : null}
          </>
        }
        actions={
          <div className="t-actions">
            <Btn
              small
              variant="secondary"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((v) => !v)}
            >
              {drawerOpen ? 'Ẩn ngăn nội dung' : 'Hiện ngăn nội dung'}
            </Btn>
          </div>
        }
      />

      <div className={`trn-player-shell${!drawerOpen ? ' is-drawer-closed' : ''}`}>
        <div className="m-player-center m-cinema-player-stage">
          <Card>
            <WikiReaderProvider wikiPages={effectiveWikiPages}>
              {lesson.class_custom_note?.instructor_note && (
                <div className="t-callout" style={{ marginBottom: 16 }}>
                  <strong>Dặn dò từ giảng viên lớp học</strong>
                  <span style={{ whiteSpace: 'pre-wrap' }}>
                    <WikiAnnotatedText text={lesson.class_custom_note.instructor_note} wikiPages={effectiveWikiPages} />
                  </span>
                </div>
              )}

              {(lesson.class_custom_note?.custom_objectives || lesson.objectives) && (
                <div className="t-callout" style={{ marginBottom: 24 }}>
                  <strong>Mục tiêu bài học</strong>
                  <span style={{ whiteSpace: 'pre-wrap' }}>
                    <WikiAnnotatedText
                      text={[lesson.objectives, lesson.class_custom_note?.custom_objectives].filter(Boolean).join('\n\n')}
                      wikiPages={effectiveWikiPages}
                    />
                  </span>
                </div>
              )}

              {lesson.blocks.length === 0 ? (
                <EmptyState title="Bài học chưa có nội dung chi tiết" />
              ) : (
                <BlockList
                  blocks={lesson.blocks}
                  ctx={{
                    resources: lesson.resources,
                    wikiPages: effectiveWikiPages,
                    onDownload: handleDownload,
                answers,
                onAnswer: (blockId, optionId) => setAnswers((prev) => ({ ...prev, [blockId]: optionId })),
                onCheck: (blockId, optionId) => teachingApi.checkAnswer(classId, lesson.id, blockId, optionId),
                videoMarkers: lesson.video_markers,
                videoProgress: lesson.video_progress,
                quizStates: lesson.quiz_states,
                onSaveVideoProgress: handleSaveVideoProgress,
                onSubmitVideoMarker: async (markerId, payload) => {
                  const res = await teachingApi.submitVideoMarker(classId, lesson.id, markerId, payload);
                  setLesson((prev) =>
                    prev
                      ? {
                          ...prev,
                          video_markers: (prev.video_markers || []).map((m) =>
                            m.id === markerId
                              ? {
                                  ...m,
                                  learner_state: {
                                    ...m.learner_state,
                                    completed: res.can_continue,
                                    attempts_used: res.attempt_number || m.learner_state.attempts_used + 1,
                                    is_correct: res.is_correct,
                                    can_retry: res.can_retry,
                                    last_feedback: res.feedback,
                                  },
                                }
                              : m
                          ),
                        }
                      : prev
                  );
                  return res;
                },
                onSubmitQuizBlock: async (blockId, payload) => {
                  const res = await teachingApi.submitLessonQuiz(classId, lesson.id, blockId, payload);
                  setLesson((prev) =>
                    prev
                      ? {
                          ...prev,
                          quiz_states: {
                            ...(prev.quiz_states || {}),
                            [blockId]: {
                              attempts_used: res.attempt_number,
                              max_attempts: res.max_attempts,
                              can_retry: res.can_retry,
                              passed: res.passed,
                              best_score_pct: res.score_pct,
                              earned_points: res.earned_points,
                              max_points: res.max_points,
                              last_feedback: null,
                            },
                          },
                        }
                      : prev
                  );
                  return res;
                },
                onOpenAssignmentBlock: async (blockId) => {
                  const opened = await teachingApi.openLessonAssignmentBlock(classId, lesson.id, blockId);
                  navigate(`/learn/classes/${classId}?tab=assignments&assignment=${encodeURIComponent(opened.assignment_id)}`);
                },
                }}
              />
              )}
            </WikiReaderProvider>

          {(lesson.completion_rule === 'VIDEO_AND_QUIZ' ||
            Boolean(lesson.require_video_quizzes) ||
            (lesson.min_video_watch_pct || 0) > 0) &&
            lesson.progress_status !== 'COMPLETED' && (
              <div className="t-notice" style={{ marginTop: 24 }}>
                <strong>Điều kiện hoàn thành bài học:</strong>{' '}
                {(lesson.min_video_watch_pct || 0) > 0 && (
                  <span>
                    Xem tối thiểu <strong className="tabular-nums">{lesson.min_video_watch_pct}%</strong> thời lượng video bài giảng.{' '}
                  </span>
                )}
                {(lesson.require_video_quizzes || lesson.completion_rule === 'VIDEO_AND_QUIZ') && (
                  <span>Trả lời hoàn tất các mốc câu hỏi tương tác bắt buộc trên video.</span>
                )}
              </div>
            )}

          {(visibleLinkedAssets.length > 0 ||
            (lesson.lesson_assignments?.length || 0) > 0 ||
            (lesson.lesson_exams?.length || 0) > 0) && (
            <section className="t-lesson-extras" aria-label="Tài liệu bổ trợ, Bài tập và Kiểm tra của bài học">
              <h2 className="t-lesson-extras__title">Tài liệu bổ trợ, Bài tập &amp; Kiểm tra của bài học</h2>
              {visibleLinkedAssets.length > 0 && (
                <div className="t-lesson-extras__group">
                  <div className="t-small" style={{ fontWeight: 600 }}>Tài liệu bổ trợ gắn bài học</div>
                  {visibleLinkedAssets.map((a) => (
                    <div key={a.link_id} className="t-lesson-extras__row">
                      <div>
                        <strong>{a.title}</strong>
                        {a.description && <div className="t-small t-muted">{a.description}</div>}
                      </div>
                      <div className="t-lesson-extras__actions">
                        {a.usage_type && <Badge kind="resourceUsage" value={a.usage_type} />}
                        {a.url && (
                          <a className="t-btn t-btn--small" href={a.url} target="_blank" rel="noopener noreferrer">
                            Mở tài liệu
                          </a>
                        )}
                        {a.resource_id && !a.url && (
                          <Btn small onClick={() => teachingApi.downloadResource(a.resource_id!).then(saveBlob)}>
                            Tải xuống
                          </Btn>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(lesson.lesson_assignments || []).length > 0 && (
                <div className="t-lesson-extras__group">
                  <div className="t-small" style={{ fontWeight: 600 }}>Bài tập thực hành của bài học</div>
                  {(lesson.lesson_assignments || []).map((asg) => (
                    <div key={asg.id} className="t-lesson-extras__row">
                      <div>
                        <strong>{asg.title}</strong>
                        <div className="t-small t-muted tabular-nums">
                          {asg.max_score} điểm · {asg.due_at ? `Hạn nộp: ${fmtDateTime(asg.due_at)}` : 'Không giới hạn hạn nộp'}
                        </div>
                      </div>
                      <div className="t-lesson-extras__actions">
                        <Link className="t-btn t-btn--small t-btn--primary" to={`/learn/assignments?class_id=${classId}`}>
                          Làm bài tập
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(lesson.lesson_exams || []).length > 0 && (
                <div className="t-lesson-extras__group">
                  <div className="t-small" style={{ fontWeight: 600 }}>Bài kiểm tra của bài học</div>
                  {(lesson.lesson_exams || []).map((ex) => (
                    <div key={ex.id} className="t-lesson-extras__row">
                      <div>
                        <strong>{ex.title}</strong>
                        <div className="t-small t-muted tabular-nums">
                          {ex.question_count} câu · {ex.time_limit_minutes} phút · Đạt ≥ {ex.pass_score_pct}%
                        </div>
                      </div>
                      <div className="t-lesson-extras__actions">
                        <Link className="t-btn t-btn--small t-btn--primary" to={`/learn/exams?class_id=${classId}`}>
                          Vào thi / Làm bài
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <div className="t-lesson-nav" style={{ marginTop: 32 }}>
            <div>
              {lesson.prev_lesson && (
                <Btn onClick={() => navigate(`/learn/classes/${classId}/lessons/${lesson.prev_lesson!.id}`)}>
                  ‹ Bài trước
                </Btn>
              )}
            </div>
            <div className="t-actions">
              {lesson.progress_status !== 'COMPLETED' && (
                <Btn variant="primary" onClick={handleComplete} loading={completing}>
                  Hoàn thành bài học
                </Btn>
              )}
              {lesson.next_lesson && (
                <Btn
                  variant={lesson.progress_status === 'COMPLETED' ? 'primary' : 'secondary'}
                  onClick={() => tryOpenLesson(lesson.next_lesson!.id)}
                >
                  Bài tiếp theo ›
                </Btn>
              )}
            </div>
          </div>
          </Card>
        </div>

        {drawerOpen && (
          <aside className="trn-player-drawer" aria-label="Ngữ cảnh bài học">
            <SegmentedControl
              ariaLabel="Chuyển ngăn nội dung bài học"
              value={drawerTab}
              onChange={setDrawerTab}
              fullWidth
              options={[
                { value: 'outline', label: 'Mục lục' },
                { value: 'forum', label: 'Hỏi đáp' },
                { value: 'wiki', label: 'Wiki' },
              ]}
            />

            {drawerTab === 'outline' && (
              <>
                <SearchInput
                  value={outlineQuery}
                  onChange={setOutlineQuery}
                  placeholder="Tìm bài học trong lớp..."
                  label="Tìm bài học"
                />
                {outlineReq.error ? (
                  <ErrorState error={outlineReq.error} onRetry={outlineReq.reload} />
                ) : (
                  <nav className="t-learn-outline" aria-label="Danh sách bài học">
                    {(outlineReq.data?.chapters || []).map((ch, ci) => {
                      const nq = normalizeViText(outlineQuery);
                      const matchingLessons = ch.lessons.filter((l) =>
                        !nq || normalizeViText(`${ch.title} ${l.title}`).includes(nq)
                      );
                      if (matchingLessons.length === 0) return null;
                      return (
                        <div key={ch.id} className="t-learn-outline__chapter">
                          <strong className="t-learn-outline__chapter-title">
                            Chương {ci + 1}. {ch.title.replace(/^Chương\s*\d+\s*[:.\-–]?\s*/i, '').trim() || ch.title}
                          </strong>
                          {matchingLessons.map((l) => {
                            const li = ch.lessons.findIndex((x) => x.id === l.id);
                            const labelText = `${ci + 1}.${li + 1}. ${l.title.replace(/^Bài\s*\d+(?:\.\d+)?\s*[:.\-–]?\s*/i, '').trim() || l.title}`;
                            if (l.is_locked) {
                              return (
                                <button
                                  key={l.id}
                                  type="button"
                                  onClick={() => setLockedNotice(l.unlock_reason || 'Hoàn thành bài hoặc buổi học trước để mở nội dung tiếp theo.')}
                                  style={{
                                    width: '100%',
                                    textAlign: 'left',
                                    background: 'transparent',
                                    border: 'none',
                                    padding: '6px 8px',
                                    borderRadius: 'var(--radius-sm)',
                                    color: 'var(--text-muted)',
                                    fontSize: 13,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: 6,
                                  }}
                                >
                                  <span>{labelText}</span>
                                  <span style={{ fontSize: 11, fontWeight: 600 }}>Chưa mở</span>
                                </button>
                              );
                            }
                            return (
                              <Link
                                key={l.id}
                                to={`/learn/classes/${classId}/lessons/${l.id}`}
                                aria-current={l.id === lesson.id ? 'page' : undefined}
                              >
                                <span>{labelText}</span>
                                {l.progress_status === 'COMPLETED' && (
                                  <span className="t-learn-outline__check" aria-label="Đã hoàn thành">
                                    <IconCheck size={14} />
                                  </span>
                                )}
                              </Link>
                            );
                          })}
                        </div>
                      );
                    })}
                  </nav>
                )}
              </>
            )}

            {drawerTab === 'wiki' && <StudentWikiPanel classId={classId} lessonId={lesson.id} />}
            {drawerTab === 'forum' && <ForumWorkspace mode="student_class" targetId={classId} lessonIdFilter={lesson.id} compact />}
          </aside>
        )}
      </div>

      {lockedNotice && (
        <Modal
          title="Nội dung chưa mở khóa"
          onClose={() => setLockedNotice(null)}
          footer={
            <>
              <Btn variant="secondary" onClick={() => setLockedNotice(null)}>Đóng</Btn>
              {lesson.progress_status !== 'COMPLETED' && (
                <Btn
                  variant="primary"
                  loading={completing}
                  onClick={() => {
                    setLockedNotice(null);
                    void handleComplete();
                  }}
                >
                  Hoàn thành bài học
                </Btn>
              )}
            </>
          }
        >
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: 'var(--text-primary)' }}>
            {lockedNotice}
          </p>
        </Modal>
      )}
    </div>
  );
};
