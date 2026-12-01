import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Dashboard, DashboardCalendarSession, SessionSummary } from '../api';
import { EmptyState, fmtDate, fmtTime } from '../ui';
import { IconCalendar, IconChart, IconCheck, IconChevronRight, NavIcon } from './Icons';

const DAY_NAMES = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function toYmdLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildCalendarCells(year: number, monthIndex: number): Array<{ date: string; day: number; inMonth: boolean }> {
  const firstDay = new Date(year, monthIndex, 1);
  // 0 (Mon) .. 6 (Sun)
  const startOffset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - startOffset);
  const cells: Array<{ date: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    cells.push({
      date: toYmdLocal(d),
      day: d.getDate(),
      inMonth: d.getMonth() === monthIndex,
    });
  }
  return cells;
}

function formatViDateLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

export const AzureWelcomeHero: React.FC<{
  greetingName: string;
  headline: string;
  departmentLabel: string;
  periodLabel: string;
  hoursLabel: string;
}> = ({ greetingName, headline, departmentLabel, periodLabel, hoursLabel }) => (
  <section className="azure-hero-banner" aria-label="Chào mừng và tổng quan điều hành">
    <div className="azure-hero-banner__copy">
      <span className="azure-hero-banner__eyebrow">Xin chào, {greetingName}</span>
      <h2 className="azure-hero-banner__headline">{headline}</h2>
      <div className="azure-hero-banner__meta">
        <span className="azure-hero-banner__meta-item">
          <IconCalendar size={14} />
          {periodLabel}
        </span>
        <span className="azure-hero-banner__meta-item">
          <IconChart size={14} />
          {hoursLabel}
        </span>
        <span className="azure-hero-banner__meta-item">
          <NavIcon name="departments" size={14} />
          {departmentLabel}
        </span>
      </div>
    </div>

    <div className="azure-hero-banner__art" aria-hidden="true">
      <svg width="118" height="90" viewBox="0 0 118 90" fill="none">
        <rect x="14" y="14" width="90" height="62" rx="14" fill="var(--bg-surface)" stroke="var(--hero-surface-border, #DCEBF9)" strokeWidth="1.5" />
        <rect x="26" y="26" width="38" height="8" rx="4" fill="var(--accent-azure, #0EA5E9)" opacity="0.28" />
        <rect x="26" y="40" width="24" height="24" rx="8" fill="var(--brand-tint)" />
        <path d="M33 52l4 4 8-8" stroke="var(--brand-ink, #026AA7)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="58" y="42" width="32" height="6" rx="3" fill="var(--border-strong)" opacity="0.7" />
        <rect x="58" y="54" width="22" height="6" rx="3" fill="var(--accent-azure, #0EA5E9)" opacity="0.65" />
        <circle cx="96" cy="24" r="9" fill="var(--brand-tint)" stroke="var(--accent-azure, #0EA5E9)" strokeWidth="1.5" />
        <path d="M96 20v4l2.5 2" stroke="var(--brand-ink, #026AA7)" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </div>
  </section>
);

export const AzureKpiStrip: React.FC<{
  data: Dashboard;
  pendingLeavesCount: number;
  studentAlertPct: number;
  onOpenPending: () => void;
}> = ({ data, pendingLeavesCount, studentAlertPct, onOpenPending }) => {
  const hoursSummary = data.teaching_hours_summary;
  const hoursValue = hoursSummary ? `${hoursSummary.actual_hours}h` : `${data.counts.sessions_today}`;
  const hoursSubPill = hoursSummary ? `${hoursSummary.planned_periods} tiết` : 'hôm nay';
  const totalPending =
    data.sessions_need_attendance.length + data.logs_unconfirmed.length + pendingLeavesCount;

  return (
    <div className="azure-kpi-grid" aria-label="Chỉ số điều hành cốt lõi">
      <Link className="azure-kpi-card" to="/teaching/classes">
        <div className="azure-kpi-card__top">
          <span className="edu-symbol edu-symbol--sky" aria-hidden="true">
            <NavIcon name="classes" size={20} />
          </span>
          <span className="azure-kpi-card__pill azure-kpi-card__pill--info">
            {data.counts.courses} môn
          </span>
        </div>
        <div>
          <div className="azure-kpi-card__label">Lớp học phụ trách</div>
          <div className="azure-kpi-card__value">{data.counts.classes}</div>
        </div>
      </Link>

      <Link className="azure-kpi-card" to="/teaching/courses">
        <div className="azure-kpi-card__top">
          <span className="edu-symbol edu-symbol--info" aria-hidden="true">
            <NavIcon name="accounts" size={20} />
          </span>
          <span className="azure-kpi-card__pill azure-kpi-card__pill--success">
            {studentAlertPct}% đạt
          </span>
        </div>
        <div>
          <div className="azure-kpi-card__label">Học viên ghi danh</div>
          <div className="azure-kpi-card__value">{data.counts.students}</div>
        </div>
      </Link>

      <Link className="azure-kpi-card" to="/teaching/hours">
        <div className="azure-kpi-card__top">
          <span className="edu-symbol edu-symbol--warning" aria-hidden="true">
            <NavIcon name="hours" size={20} />
          </span>
          <span className="azure-kpi-card__pill azure-kpi-card__pill--warning">
            {hoursSubPill}
          </span>
        </div>
        <div>
          <div className="azure-kpi-card__label">Giờ giảng tháng</div>
          <div className="azure-kpi-card__value">{hoursValue}</div>
        </div>
      </Link>

      <button
        type="button"
        className="azure-kpi-card"
        style={{ textAlign: 'left', cursor: 'pointer' }}
        onClick={onOpenPending}
      >
        <div className="azure-kpi-card__top">
          <span
            className={`edu-symbol ${totalPending > 0 ? 'edu-symbol--warning' : 'edu-symbol--success'}`}
            aria-hidden="true"
          >
            <IconCheck size={20} />
          </span>
          <span
            className={`azure-kpi-card__pill ${
              totalPending > 0 ? 'azure-kpi-card__pill--danger' : 'azure-kpi-card__pill--success'
            }`}
          >
            {pendingLeavesCount > 0 ? `${pendingLeavesCount} đơn` : totalPending > 0 ? 'Cần duyệt' : 'Ổn định'}
          </span>
        </div>
        <div>
          <div className="azure-kpi-card__label">Đầu việc chờ xử lý</div>
          <div className="azure-kpi-card__value">{totalPending}</div>
        </div>
      </button>
    </div>
  );
};

export const DeliveryDonutCard: React.FC<{
  data: Dashboard;
}> = ({ data }) => {
  const dist = data.delivery_mode_distribution || {};
  const slices = useMemo(() => {
    const raw = [
      { key: 'OFFLINE', label: 'Trực tiếp tại lớp', value: Number(dist.OFFLINE || 0), color: '#0EA5E9' },
      { key: 'ONLINE', label: 'Học trực tuyến', value: Number(dist.ONLINE || 0), color: '#14B8A6' },
      { key: 'HYBRID', label: 'Kết hợp (Hybrid)', value: Number(dist.HYBRID || 0), color: '#F59E0B' },
    ];
    const sum = raw.reduce((acc, s) => acc + s.value, 0);
    return { items: raw, total: sum > 0 ? sum : data.counts.classes };
  }, [dist, data.counts.classes]);

  const radius = 62;
  const circumference = 2 * Math.PI * radius;

  const arcSegments = useMemo(() => {
    const total = Math.max(1, slices.items.reduce((acc, s) => acc + s.value, 0));
    let offsetAcc = 0;
    return slices.items.map((item) => {
      const length = (item.value / total) * circumference;
      const seg = {
        ...item,
        dashArray: `${length} ${circumference}`,
        dashOffset: -offsetAcc,
        pct: Math.round((item.value / total) * 100),
      };
      offsetAcc += length;
      return seg;
    });
  }, [slices.items, circumference]);

  const hasData = slices.items.some((s) => s.value > 0);

  return (
    <section className="azure-panel" aria-label="Phân bố hình thức tổ chức lớp">
      <div className="azure-panel__head">
        <div>
          <h3 className="azure-panel__title">Hình thức tổ chức lớp</h3>
          <p className="azure-panel__sub">Phân bổ theo dữ liệu lớp học thực tế</p>
        </div>
        <Link className="bento-pill-action" to="/teaching/classes">Xem lớp</Link>
      </div>

      <div className="azure-donut-wrap">
        <div className="azure-donut-svg-box">
          <svg width="172" height="172" viewBox="0 0 172 172" role="img" aria-label="Biểu đồ hình thức giảng dạy">
            <circle
              cx="86"
              cy="86"
              r={radius}
              fill="none"
              stroke="var(--bg-surface-subtle)"
              strokeWidth="20"
            />
            {hasData &&
              arcSegments.map((seg) =>
                seg.value > 0 ? (
                  <circle
                    key={seg.key}
                    cx="86"
                    cy="86"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="20"
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    transform="rotate(-90 86 86)"
                  />
                ) : null
              )}
          </svg>
          <div className="azure-donut-center">
            <span className="azure-donut-center__label">Lớp học</span>
            <strong className="azure-donut-center__num">{slices.total}</strong>
          </div>
        </div>

        <div className="azure-legend-list">
          {arcSegments.map((seg) => (
            <div key={seg.key} className="azure-legend-row">
              <div className="azure-legend-row__left">
                <span className="azure-legend-row__dot" style={{ backgroundColor: seg.color }} aria-hidden="true" />
                <span>{seg.label}</span>
              </div>
              <div className="azure-legend-row__right">
                <span className="azure-legend-row__val">{seg.value}</span>
                <span className="azure-legend-row__pct">{hasData ? `${seg.pct}%` : '0%'}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export const CourseBarCard: React.FC<{
  data: Dashboard;
}> = ({ data }) => {
  const [metric, setMetric] = useState<'students' | 'sessions'>('students');
  const rows = data.course_student_distribution || [];

  const maxVal = useMemo(() => {
    const vals = rows.map((r) => (metric === 'students' ? r.active_students : r.total_sessions));
    return Math.max(1, ...vals);
  }, [rows, metric]);

  return (
    <section className="azure-panel" aria-label="Quy mô lớp học theo học phần">
      <div className="azure-panel__head">
        <div>
          <h3 className="azure-panel__title">Quy mô theo lớp học phần</h3>
          <p className="azure-panel__sub">
            {metric === 'students' ? 'Số học viên đang theo học (Top 6)' : 'Tổng số buổi học đã lên lịch'}
          </p>
        </div>

        <div className="bento-segmented" role="tablist" aria-label="Chỉ số biểu đồ cột">
          <button
            type="button"
            role="tab"
            aria-selected={metric === 'students'}
            className={`bento-seg-btn ${metric === 'students' ? 'is-active' : ''}`}
            onClick={() => setMetric('students')}
          >
            Học viên
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={metric === 'sessions'}
            className={`bento-seg-btn ${metric === 'sessions' ? 'is-active' : ''}`}
            onClick={() => setMetric('sessions')}
          >
            Buổi học
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="Chưa có dữ liệu lớp học trong phạm vi" />
      ) : (
        <div className="azure-bars-list">
          {rows.map((r) => {
            const val = metric === 'students' ? r.active_students : r.total_sessions;
            const widthPct = Math.max(val > 0 ? 6 : 0, Math.round((val / maxVal) * 100));
            const insideLabel = widthPct >= 18;
            return (
              <Link
                key={r.class_id}
                to={`/teaching/classes/${r.class_id}`}
                className="azure-bar-row"
                title={`${r.class_code} · ${r.course_title} (${val})`}
              >
                <span className="azure-bar-row__label">
                  {r.class_code ? `${r.class_code} · ${r.course_title || r.class_title}` : r.course_title}
                </span>
                <div className="azure-bar-row__track">
                  <div className="azure-bar-row__fill" style={{ width: `${widthPct}%` }}>
                    {insideLabel ? val : ''}
                  </div>
                  {!insideLabel && <span className="azure-bar-row__ext-val">{val}</span>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
};

export const WorkCalendarRail: React.FC<{
  calendarSessions: DashboardCalendarSession[];
  fallbackTodaySessions: SessionSummary[];
}> = ({ calendarSessions, fallbackTodaySessions }) => {
  const now = new Date();
  const todayStr = toYmdLocal(now);

  const [cursor, setCursor] = useState<{ year: number; month: number }>({
    year: now.getFullYear(),
    month: now.getMonth(),
  });
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  const cells = useMemo(() => buildCalendarCells(cursor.year, cursor.month), [cursor.year, cursor.month]);

  const dateHasSession = useMemo(() => {
    const map = new Set<string>();
    for (const s of calendarSessions) {
      if (s.session_date) map.add(s.session_date);
    }
    for (const s of fallbackTodaySessions) {
      const ymd = String(s.start_at || '').slice(0, 10);
      if (ymd) map.add(ymd);
    }
    return map;
  }, [calendarSessions, fallbackTodaySessions]);

  const agendaItems = useMemo(() => {
    const fromCal = calendarSessions.filter((s) => s.session_date === selectedDate);
    if (fromCal.length > 0 || selectedDate !== todayStr) return fromCal;
    return fallbackTodaySessions.map((s) => ({
      id: s.id,
      class_id: s.class_id,
      class_code: s.class_code,
      class_title: s.class_title || s.class_code,
      course_title: s.class_title || s.class_code,
      title: s.title,
      session_date: String(s.start_at || '').slice(0, 10),
      start_at: s.start_at,
      end_at: s.end_at,
      delivery_mode: s.delivery_mode || 'OFFLINE',
      room_or_link: s.virtual_room?.room_title || s.room_or_link || '',
      session_status: s.session_status,
      confirmation_status: s.confirmation_status,
      instructor_name: '',
    }));
  }, [calendarSessions, fallbackTodaySessions, selectedDate, todayStr]);

  const stepMonth = (delta: number) => {
    setCursor((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const resetToday = () => {
    const d = new Date();
    setCursor({ year: d.getFullYear(), month: d.getMonth() });
    setSelectedDate(toYmdLocal(d));
  };

  return (
    <aside className="azure-dash-rail" aria-label="Lịch công tác và hoạt động theo ngày">
      <section className="azure-panel">
        <div className="azure-cal-header">
          <div>
            <h3 className="azure-panel__title">Lịch công tác</h3>
            <p className="azure-panel__sub">{fmtDate(selectedDate)}</p>
          </div>
          <button type="button" className="azure-cal-todaybtn" onClick={resetToday}>
            Hôm nay
          </button>
        </div>

        <div className="azure-cal-monthbar">
          <button
            type="button"
            className="azure-cal-navbtn"
            aria-label="Tháng trước"
            onClick={() => stepMonth(-1)}
          >
            <span style={{ display: 'inline-flex', transform: 'rotate(180deg)' }}>
              <IconChevronRight size={16} />
            </span>
          </button>
          <span className="azure-cal-monthbar__label">
            Tháng {String(cursor.month + 1).padStart(2, '0')}/{cursor.year}
          </span>
          <button
            type="button"
            className="azure-cal-navbtn"
            aria-label="Tháng sau"
            onClick={() => stepMonth(1)}
          >
            <IconChevronRight size={16} />
          </button>
        </div>

        <div className="azure-cal-grid" role="grid" aria-label="Lịch tháng">
          {DAY_NAMES.map((dn) => (
            <div key={dn} className="azure-cal-weekday" role="columnheader">
              {dn}
            </div>
          ))}
          {cells.map((cell) => {
            const isSelected = cell.date === selectedDate;
            const isToday = cell.date === todayStr;
            const hasEvents = dateHasSession.has(cell.date);
            return (
              <button
                key={cell.date}
                type="button"
                aria-label={`Ngày ${formatViDateLabel(cell.date)}${hasEvents ? ', có lịch dạy' : ''}`}
                aria-pressed={isSelected}
                className={`azure-cal-day${!cell.inMonth ? ' is-muted' : ''}${isSelected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}`}
                onClick={() => {
                  setSelectedDate(cell.date);
                  if (!cell.inMonth) {
                    const [yy, mm] = cell.date.split('-').map(Number);
                    if (yy && mm) setCursor({ year: yy, month: mm - 1 });
                  }
                }}
              >
                <span>{cell.day}</span>
                {hasEvents && <span className="azure-cal-day__dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </section>

      <section className="azure-panel" aria-label="Danh sách buổi học theo ngày đã chọn">
        <div className="azure-panel__head">
          <div>
            <h3 className="azure-panel__title">
              {selectedDate === todayStr ? 'Lịch hôm nay' : `Lịch ngày ${formatViDateLabel(selectedDate)}`}
            </h3>
          </div>
          <span className="azure-kpi-card__pill azure-kpi-card__pill--info">{agendaItems.length} lịch</span>
        </div>

        {agendaItems.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <EmptyState title="Không có buổi học nào trong ngày này" />
            <Link className="bento-pill-action" style={{ justifyContent: 'center' }} to="/teaching/timetable">
              Xem thời khóa biểu tổng thể
            </Link>
          </div>
        ) : (
          <div className="azure-agenda-list">
            {agendaItems.slice(0, 6).map((item) => {
              const isConfirmed =
                item.confirmation_status === 'CONFIRMED' || item.confirmation_status === 'CONFIRMED_LATE';
              const dotColor = isConfirmed
                ? 'var(--status-success)'
                : item.delivery_mode === 'ONLINE'
                  ? 'var(--accent-azure, #0EA5E9)'
                  : 'var(--status-warning)';
              return (
                <Link key={item.id} className="azure-agenda-card" to={`/teaching/classes/${item.class_id}`}>
                  <div className="azure-agenda-card__top">
                    <span className="azure-agenda-card__dept">
                      <span className="azure-legend-row__dot" style={{ backgroundColor: dotColor }} aria-hidden="true" />
                      {item.class_code}
                    </span>
                    <span className="azure-agenda-card__time">
                      {fmtTime(item.start_at)} – {fmtTime(item.end_at)}
                    </span>
                  </div>
                  <div className="azure-agenda-card__title">{item.title}</div>
                  <div className="azure-agenda-card__foot">
                    <span>{item.room_or_link || (item.delivery_mode === 'ONLINE' ? 'Lớp trực tuyến' : 'Phòng học')}</span>
                    <span>{isConfirmed ? 'Đã xác nhận' : item.delivery_mode === 'ONLINE' ? 'Trực tuyến' : 'Sắp diễn ra'}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );
};
