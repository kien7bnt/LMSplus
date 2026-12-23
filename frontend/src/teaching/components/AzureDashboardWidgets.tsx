import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApexOptions } from 'apexcharts';
import { Dashboard, DashboardCalendarSession, SessionSummary } from '../api';
import { EmptyState, CodeChip, SegmentedControl, fmtDate, fmtTime } from '../ui';
import { ApexChart, getChartPalette } from './ApexChart';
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
  eyebrow: string;
  headline: string;
  departmentLabel: string;
  periodLabel: string;
  hoursLabel: string;
}> = ({ eyebrow, headline, departmentLabel, periodLabel, hoursLabel }) => (
  <section className="azure-hero-banner" aria-label="Tổng quan điều hành">
    <div className="azure-hero-banner__copy">
      <span className="azure-hero-banner__eyebrow">{eyebrow}</span>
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
        <rect x="14" y="14" width="90" height="62" rx="14" fill="var(--bg-surface)" stroke="var(--hero-surface-border)" strokeWidth="1.5" />
        <rect x="26" y="26" width="38" height="8" rx="4" fill="var(--accent-azure)" opacity="0.28" />
        <rect x="26" y="40" width="24" height="24" rx="8" fill="var(--brand-tint)" />
        <path d="M33 52l4 4 8-8" stroke="var(--brand-ink)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="58" y="42" width="32" height="6" rx="3" fill="var(--border-strong)" opacity="0.7" />
        <rect x="58" y="54" width="22" height="6" rx="3" fill="var(--accent-azure)" opacity="0.65" />
        <circle cx="96" cy="24" r="9" fill="var(--brand-tint)" stroke="var(--accent-azure)" strokeWidth="1.5" />
        <path d="M96 20v4l2.5 2" stroke="var(--brand-ink)" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </div>
  </section>
);

export const AzureKpiStrip: React.FC<{
  data: Dashboard;
  pendingLeavesCount: number;
  academicPendingCount?: number;
  studentAlertPct: number;
  onOpenPending: () => void;
  onOpenAlerts?: () => void;
}> = ({ data, pendingLeavesCount, academicPendingCount = 0, studentAlertPct, onOpenPending, onOpenAlerts }) => {
  const hoursSummary = data.teaching_hours_summary;
  const hoursValue = hoursSummary ? `${hoursSummary.actual_hours}h` : `${data.counts.sessions_today}`;
  const hoursSubPill = hoursSummary ? `${hoursSummary.planned_periods} tiết` : 'hôm nay';
  const totalPending =
    data.sessions_need_attendance.length +
    data.logs_unconfirmed.length +
    pendingLeavesCount +
    academicPendingCount;

  const classSub =
    data.today_sessions.length > 0
      ? `${data.today_sessions.length} buổi học hôm nay`
      : data.upcoming_sessions.length > 0
        ? `${data.upcoming_sessions.length} buổi học sắp tới`
        : 'Chưa có lịch sắp tới';

  const studentSub =
    data.low_attendance.length > 0
      ? `${data.low_attendance.length} học viên dưới ngưỡng chuyên cần`
      : 'Tất cả đạt ngưỡng chuyên cần';

  const hoursSub = hoursSummary
    ? `${hoursSummary.confirmed_sessions}/${hoursSummary.total_sessions} buổi đã xác nhận sổ`
    : 'Theo dõi khối lượng giảng dạy';

  const pendingSub =
    totalPending > 0
      ? `${data.sessions_need_attendance.length} điểm danh · ${data.logs_unconfirmed.length} nhật ký · ${pendingLeavesCount + academicPendingCount} duyệt`
      : 'Không có đầu việc tồn đọng';

  return (
    <div className="azure-kpi-grid" aria-label="Chỉ số điều hành cốt lõi">
      <Link className="azure-kpi-card" to="/teaching/classes">
        <div className="azure-kpi-card__top">
          <span className="edu-symbol edu-symbol--sky" aria-hidden="true">
            <NavIcon name="classes" size={20} />
          </span>
          <span className="azure-kpi-card__pill azure-kpi-card__pill--info tabular-nums">
            {data.counts.courses} môn
          </span>
        </div>
        <div>
          <div className="azure-kpi-card__label">Lớp học phụ trách</div>
          <div className="azure-kpi-card__value">{data.counts.classes}</div>
          <div className="azure-kpi-card__sub tabular-nums">{classSub}</div>
        </div>
      </Link>

      {data.low_attendance.length > 0 && onOpenAlerts ? (
        <button
          type="button"
          className="azure-kpi-card"
          style={{ textAlign: 'left', cursor: 'pointer' }}
          onClick={onOpenAlerts}
        >
          <div className="azure-kpi-card__top">
            <span className="edu-symbol edu-symbol--violet" aria-hidden="true">
              <NavIcon name="accounts" size={20} />
            </span>
            <span className="azure-kpi-card__pill azure-kpi-card__pill--warning tabular-nums">
              {studentAlertPct}% đạt
            </span>
          </div>
          <div>
            <div className="azure-kpi-card__label">Học viên theo học</div>
            <div className="azure-kpi-card__value">{data.counts.students}</div>
            <div className="azure-kpi-card__sub tabular-nums">{studentSub}</div>
          </div>
        </button>
      ) : (
        <Link className="azure-kpi-card" to="/teaching/classes">
          <div className="azure-kpi-card__top">
            <span className="edu-symbol edu-symbol--violet" aria-hidden="true">
              <NavIcon name="accounts" size={20} />
            </span>
            <span className="azure-kpi-card__pill azure-kpi-card__pill--success tabular-nums">
              {studentAlertPct}% đạt
            </span>
          </div>
          <div>
            <div className="azure-kpi-card__label">Học viên theo học</div>
            <div className="azure-kpi-card__value">{data.counts.students}</div>
            <div className="azure-kpi-card__sub tabular-nums">{studentSub}</div>
          </div>
        </Link>
      )}

      <Link className="azure-kpi-card" to="/teaching/hours">
        <div className="azure-kpi-card__top">
          <span className="edu-symbol edu-symbol--warning" aria-hidden="true">
            <NavIcon name="hours" size={20} />
          </span>
          <span className="azure-kpi-card__pill azure-kpi-card__pill--warning tabular-nums">
            {hoursSubPill}
          </span>
        </div>
        <div>
          <div className="azure-kpi-card__label">Giờ giảng trong tháng</div>
          <div className="azure-kpi-card__value">{hoursValue}</div>
          <div className="azure-kpi-card__sub tabular-nums">{hoursSub}</div>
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
            className={`azure-kpi-card__pill tabular-nums ${
              totalPending > 0 ? 'azure-kpi-card__pill--danger' : 'azure-kpi-card__pill--success'
            }`}
          >
            {totalPending > 0 ? 'Cần xử lý' : 'Ổn định'}
          </span>
        </div>
        <div>
          <div className="azure-kpi-card__label">Đầu việc chờ xử lý</div>
          <div className="azure-kpi-card__value">{totalPending}</div>
          <div className="azure-kpi-card__sub tabular-nums">{pendingSub}</div>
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
      { key: 'OFFLINE', label: 'Trực tiếp tại lớp', value: Number(dist.OFFLINE || 0), color: 'var(--chart-1)' },
      { key: 'ONLINE', label: 'Học trực tuyến', value: Number(dist.ONLINE || 0), color: 'var(--chart-2)' },
      { key: 'HYBRID', label: 'Kết hợp (Hybrid)', value: Number(dist.HYBRID || 0), color: 'var(--chart-3)' },
    ];
    const sum = raw.reduce((acc, s) => acc + s.value, 0);
    return { items: raw, total: sum > 0 ? sum : data.counts.classes, sum };
  }, [dist, data.counts.classes]);

  const hasData = slices.sum > 0;
  const totalForPct = Math.max(1, slices.sum);

  const legendRows = useMemo(
    () =>
      slices.items.map((item) => ({
        ...item,
        pct: hasData ? Math.round((item.value / totalForPct) * 100) : 0,
      })),
    [slices.items, hasData, totalForPct]
  );

  const donutOptions = useMemo<ApexOptions>(() => {
    const p = getChartPalette();
    return {
      chart: { type: 'donut' },
      labels: slices.items.map((s) => s.label),
      colors: [p.chart1, p.chart2, p.chart3],
      stroke: { width: 2, colors: [p.surface] },
      dataLabels: { enabled: false },
      legend: { show: false },
      plotOptions: {
        pie: {
          donut: {
            size: '68%',
            labels: {
              show: true,
              name: {
                show: true,
                fontSize: '11px',
                fontWeight: 500,
                color: p.textMuted,
                offsetY: -2,
              },
              value: {
                show: true,
                fontSize: '20px',
                fontWeight: 800,
                color: p.textPrimary,
                offsetY: 4,
                formatter: () => String(slices.total),
              },
              total: {
                show: true,
                showAlways: true,
                label: 'Lớp học',
                fontSize: '11px',
                color: p.textMuted,
                formatter: () => String(slices.total),
              },
            },
          },
        },
      },
      tooltip: {
        y: {
          formatter: (val: number) => `${val} lớp (${hasData ? Math.round((val / totalForPct) * 100) : 0}%)`,
        },
      },
    };
  }, [slices.items, slices.total, hasData, totalForPct]);

  const donutSeries = useMemo(
    () => (hasData ? slices.items.map((s) => s.value) : [1]),
    [slices.items, hasData]
  );

  const hoursSummary = data.teaching_hours_summary;
  const monthLogPct =
    hoursSummary && hoursSummary.total_sessions > 0
      ? Math.round((hoursSummary.confirmed_sessions / hoursSummary.total_sessions) * 100)
      : 100;

  return (
    <section className="azure-panel" aria-label="Phân bố hình thức tổ chức lớp">
      <div className="azure-panel__head">
        <div>
          <h3 className="azure-panel__title">Hình thức tổ chức lớp</h3>
          <p className="azure-panel__sub">Phân bổ theo dữ liệu lớp học thực tế</p>
        </div>
        <Link className="bento-pill-action" to="/teaching/classes">Xem lớp →</Link>
      </div>

      <div className="azure-donut-wrap azure-donut-wrap--split">
        <div style={{ width: 164, flexShrink: 0 }}>
          <ApexChart
            type="donut"
            series={donutSeries}
            options={
              hasData
                ? donutOptions
                : {
                    ...donutOptions,
                    colors: [getChartPalette().borderSubtle],
                    labels: ['Chưa có lớp'],
                    tooltip: { enabled: false },
                  }
            }
            height={164}
            ariaLabel="Biểu đồ hình thức giảng dạy"
          />
        </div>

        <div className="azure-legend-list">
          {legendRows.map((seg) => (
            <div key={seg.key} className="azure-legend-row">
              <div className="azure-legend-row__left">
                <span className="azure-legend-row__dot" style={{ backgroundColor: seg.color }} aria-hidden="true" />
                <span>{seg.label}</span>
              </div>
              <div className="azure-legend-row__right">
                <span className="azure-legend-row__val">{seg.value}</span>
                <span className="azure-legend-row__pct">{seg.pct}%</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="azure-panel__foot tabular-nums">
        <span>
          Sổ đầu bài tháng:{' '}
          <strong>
            {hoursSummary
              ? `${hoursSummary.confirmed_sessions}/${hoursSummary.total_sessions} buổi (${monthLogPct}%)`
              : 'Đang đồng bộ'}
          </strong>
        </span>
        {typeof data.assignments_to_grade === 'number' && data.assignments_to_grade > 0 ? (
          <Link className="t-row-link" to="/teaching/classes">
            {data.assignments_to_grade} bài tập chờ chấm →
          </Link>
        ) : (
          <Link className="t-row-link" to="/teaching/hours">
            Xem giờ giảng →
          </Link>
        )}
      </div>
    </section>
  );
};

export const CourseBarCard: React.FC<{
  data: Dashboard;
}> = ({ data }) => {
  const navigate = useNavigate();
  const [metric, setMetric] = useState<'students' | 'progress' | 'sessions'>('students');
  const rows = data.course_student_distribution || [];
  const topRows = useMemo(() => rows.slice(0, 6), [rows]);

  const seriesData = useMemo(
    () =>
      topRows.map((r) => {
        if (metric === 'students') return r.active_students;
        if (metric === 'progress') {
          return r.total_sessions > 0 ? Math.round((r.confirmed_sessions / r.total_sessions) * 100) : 0;
        }
        return r.total_sessions;
      }),
    [topRows, metric]
  );

  const maxDataVal = useMemo(() => {
    if (metric === 'progress') return 100;
    const peak = Math.max(0, ...seriesData);
    return peak > 0 ? Math.ceil(peak * 1.25) : 4;
  }, [metric, seriesData]);

  const chartOptions = useMemo<ApexOptions>(() => {
    const p = getChartPalette();
    const seriesColor = metric === 'progress' ? p.chart2 : metric === 'sessions' ? p.chart3 : p.chart1;
    const colWidth = topRows.length <= 2 ? '26%' : topRows.length <= 4 ? '34%' : '46%';
    return {
      chart: {
        type: 'bar',
        events: {
          dataPointSelection: (_evt, _ctx, config) => {
            const idx = config?.dataPointIndex;
            const target = typeof idx === 'number' ? topRows[idx] : undefined;
            if (target?.class_id) navigate(`/teaching/classes/${target.class_id}`);
          },
        },
      },
      colors: [seriesColor],
      plotOptions: {
        bar: {
          horizontal: false,
          columnWidth: colWidth,
          borderRadius: 7,
          borderRadiusApplication: 'end',
          dataLabels: { position: 'top' },
          colors: {
            backgroundBarColors: [p.surfaceSubtle],
            backgroundBarOpacity: 1,
            backgroundBarRadius: 7,
          },
        },
      },
      dataLabels: {
        enabled: true,
        offsetY: -22,
        style: {
          fontSize: '12px',
          fontWeight: 700,
          colors: [p.textPrimary],
        },
        formatter: (val: number) =>
          metric === 'students' ? `${val} HV` : metric === 'progress' ? `${val}%` : `${val} buổi`,
      },
      grid: {
        borderColor: p.borderSubtle,
        strokeDashArray: 3,
        xaxis: { lines: { show: false } },
        yaxis: { lines: { show: true } },
        padding: { top: 12, right: 8, bottom: 0, left: 4 },
      },
      xaxis: {
        categories: topRows.map((r) => r.class_code || (r.course_title || r.class_title).slice(0, 14)),
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: {
          style: { colors: p.textSecondary, fontSize: '12px', fontWeight: 600 },
        },
      },
      yaxis: {
        min: 0,
        max: maxDataVal,
        tickAmount: 4,
        labels: {
          style: { colors: p.textMuted, fontSize: '11px' },
          formatter: (val: number) => (metric === 'progress' ? `${Math.round(val)}%` : `${Math.round(val)}`),
        },
      },
      states: {
        hover: { filter: { type: 'darken', value: 0.9 } },
        active: { filter: { type: 'darken', value: 0.85 } },
      },
      tooltip: {
        y: {
          title: { formatter: () => '' },
          formatter: (val: number, opts?: { dataPointIndex?: number }) => {
            const r = topRows[opts?.dataPointIndex ?? -1];
            const name = r ? r.course_title || r.class_title : '';
            if (metric === 'students') return `${name}: ${val} học viên`;
            if (metric === 'progress') {
              return r
                ? `${name}: ${val}% (${r.confirmed_sessions}/${r.total_sessions} buổi)`
                : `${val}%`;
            }
            return `${name}: ${val} buổi học`;
          },
        },
      },
    };
  }, [topRows, metric, maxDataVal, navigate]);

  const series = useMemo(
    () => [
      {
        name:
          metric === 'students' ? 'Học viên' : metric === 'progress' ? 'Tiến độ sổ (%)' : 'Buổi học',
        data: seriesData,
      },
    ],
    [metric, seriesData]
  );

  const chartHeight = 230;

  return (
    <section className="azure-panel" aria-label="Quy mô lớp học theo học phần">
      <div className="azure-panel__head">
        <div>
          <h3 className="azure-panel__title">Quy mô theo lớp học phần</h3>
          <p className="azure-panel__sub">
            {metric === 'students'
              ? 'Sĩ số đang theo học (Top\u00A06 · nhấn cột để mở lớp)'
              : metric === 'progress'
                ? 'Tỷ lệ xác nhận sổ đầu bài theo lớp'
                : 'Tổng số buổi học đã lên lịch'}
          </p>
        </div>

        <SegmentedControl
          size="sm"
          ariaLabel="Chỉ số biểu đồ cột"
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'students', label: 'Học viên' },
            { value: 'progress', label: 'Tiến độ sổ' },
            { value: 'sessions', label: 'Buổi học' },
          ]}
        />
      </div>

      {topRows.length === 0 ? (
        <EmptyState title="Chưa có dữ liệu lớp học trong phạm vi" />
      ) : (
        <>
          <ApexChart
            type="bar"
            series={series}
            options={chartOptions}
            height={chartHeight}
            ariaLabel="Biểu đồ quy mô lớp học theo học phần"
          />

          <div className="azure-panel__foot tabular-nums">
            <span>Hiển thị {topRows.length} / {rows.length} lớp học phần</span>
            <Link className="t-row-link" to="/teaching/classes">
              Xem toàn bộ lớp →
            </Link>
          </div>
        </>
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
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span className="azure-kpi-card__pill azure-kpi-card__pill--info">{agendaItems.length} lịch</span>
            <Link className="t-btn t-btn--small t-btn--ghost" to="/teaching/schedule">
              Lịch tuần →
            </Link>
          </div>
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
                  ? 'var(--accent-azure)'
                  : 'var(--status-warning)';
              return (
                <Link key={item.id} className="azure-agenda-card" to={`/teaching/classes/${item.class_id}`}>
                  <div className="azure-agenda-card__top">
                    <span className="azure-agenda-card__dept">
                      <span className="azure-legend-row__dot" style={{ backgroundColor: dotColor }} aria-hidden="true" />
                      <CodeChip>{item.class_code}</CodeChip>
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
